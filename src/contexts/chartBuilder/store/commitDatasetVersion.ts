import type { Getter, Setter } from "jotai"
import { withFreshContentHash } from "../lib/datasetDedupe"
import { renameDatasetField, renameFieldInVisual } from "../lib/renameField"
import type {
	Dataset,
	DatasetVersion,
	Field,
	VersionTransform,
	Visual,
} from "../lib/types"
import {
	fieldsOfVersion,
	normalizeVersionFields,
	renameFieldInVersions,
	withNextFields,
} from "../lib/versionFields"

import {
	currentDatasetIdAtom,
	getDatasetBody,
	loadedDatasetsAtom,
	mutateDatasetBodyAtom,
	visualsAtom,
} from "./atoms"
import { newDatasetVersionId } from "./useCreateNewDataset"
import { currentRawDatasetViewAtom } from "./useCurrentDatasetView"
import { renameFieldAcrossEditorAtoms } from "./useRenameField"
import { addNewVersionsToEditor } from "./visualDataVersionActions"

export type Rename = { from: string; to: string }

/** A change to the data, ready to be saved as a version. */
export type VersionChange = {
	/** The data set's columns after the change — the new version's own. */
	fields: Field[]
	rows: Array<Record<string, string>>
	/** The stand-in file name the version list shows ("Edited data",
	 *  "Reshaped data", "Derived data"). */
	filename: string
	/** What computed the version, when it wasn't a hand edit. */
	transform?: VersionTransform
	/** The variable renames the change carries (a changed header in the
	 *  Edit dialog, a renamed derived variable), in order; `fields` already
	 *  bears the new names. Each rewrites the open editor's atoms and every
	 *  saved visual bound to the data set, like the Fields-panel rename. */
	renames?: Rename[]
}

export type CommitResult =
	| {
			ok: true
			datasetId: string
			/** The version the change was saved as. */
			versionId: string
	  }
	| { ok: false; error: string }

/** Where a change comes from and whom it is for, when that isn't simply
 *  "the version the open visual draws, for the open visual". */
export type CommitOptions = {
	/** The version the change was made from, when it isn't the one the
	 *  editor draws: a filtered version reopened over the rows it was
	 *  filtered from, or (with `detached`) the version the library's Data
	 *  tab shows. */
	from?: { datasetId: string; versionId: string }
	/** Made for no visual — the library's Data tab edits a data set without
	 *  opening it: the version joins no visual's list, and the editor's list
	 *  is left as it is even when it happens to hold this data set. */
	detached?: boolean
}

/** Save a change to the data as a new data version — the one path every
 *  change to the data takes: the Edit dialog's hand edit, the Reshape
 *  panel's melt or pivot, a derived variable added, recomputed or removed.
 *
 *  Always an APPEND to the data set the change was made from: the change
 *  joins it as a new version marked `editedFrom` the version it was made
 *  from, and the versions before it keep the columns they had
 *  (`withNextFields`). No data set is ever forked: the version is
 *  `scoped`, so it belongs to the visual it was made in alone — its id
 *  joins the editor's list and the editor draws it — and no other visual on
 *  the data set (a duplicate included) changes. Made `detached` (the
 *  library's Data tab), it joins no visual's list; a visual takes it up
 *  through "Add from the data library".
 *
 *  The change's renames reach the open editor's atoms (when it holds this
 *  data set) and every saved visual bound to the data set, with the
 *  rewrite the Fields-panel rename applies: a rename is a property of the
 *  shared field list, and every version's own column list and stored
 *  transform follow it (`renameFieldInVersions`), so a visual that doesn't
 *  hold the new version still resolves its own versions under the new
 *  name. */
export const commitDatasetVersion = async (
	get: Getter,
	set: Setter,
	change: VersionChange,
	{ from, detached = false }: CommitOptions = {}
): Promise<CommitResult> => {
	const editorView = get(currentRawDatasetViewAtom)
	const datasetId = from?.datasetId ?? get(currentDatasetIdAtom)
	const versionId = from?.versionId ?? editorView?.versionId
	if (!datasetId || !versionId)
		return { ok: false, error: "No data set is loaded." }
	const inEditor = get(currentDatasetIdAtom) === datasetId

	let body: Dataset | null
	try {
		body = await getDatasetBody(get, datasetId)
	} catch {
		body = null
	}
	if (!body)
		return {
			ok: false,
			error:
				"Couldn't load the data set to change it. Check your connection and try again.",
		}
	const source = body.versions.find((v) => v.id === versionId)
	if (!source) return { ok: false, error: "The version shown no longer exists." }

	const renames = change.renames ?? []
	const sourceFields = fieldsOfVersion(body, source.id)
	const version: DatasetVersion = {
		id: newDatasetVersionId(),
		filename: change.filename,
		rows: change.rows,
		createdAt: Date.now(),
		editedFrom: source.id,
		...(change.transform ? { transform: change.transform } : {}),
		scoped: true,
	}

	const applied = await set(mutateDatasetBodyAtom, datasetId, (d) => {
		const moved = withNextFields(d, change.fields)
		let versions = moved.versions
		for (const { from: old, to } of renames)
			versions = renameFieldInVersions(versions, old, to)
		return withFreshContentHash(
			normalizeVersionFields({
				...moved,
				versions: [...versions, version],
				latestVersionId: version.id,
			})
		)
	})
	if (!applied)
		return {
			ok: false,
			error:
				"Couldn't load the data set to update it. Check your connection and try again.",
		}
	if (inEditor) {
		// The change belongs to the visual it was made in: its list gains
		// the version and draws it. Not when detached — that version joins
		// no visual's list.
		if (!detached) {
			const appended = get(loadedDatasetsAtom)[datasetId]
			if (appended) addNewVersionsToEditor(get, set, appended, [version.id])
		}
		applyRenamesToEditor(get, set, sourceFields, renames)
	}
	if (renames.length > 0) {
		// Every saved visual bound to this data set follows the rename, as
		// after a Fields-panel rename — whichever versions it holds.
		const renameAll = (visuals: Visual[]): Visual[] => {
			let anyChanged = false
			const next = visuals.map((v) => {
				if (v.datasetId !== datasetId) return v
				let fields = body.fields
				let out = v
				for (const { from: old, to } of renames) {
					out = renameFieldInVisual(out, fields, old, to)
					fields = renameDatasetField(fields, old, to)
				}
				if (out !== v) anyChanged = true
				return out
			})
			return anyChanged ? next : visuals
		}
		const current = get(visualsAtom)
		if (renameAll(current) !== current) set(visualsAtom, renameAll)
	}
	return { ok: true, datasetId, versionId: version.id }
}

/** Rewrite the open editor's atoms for each rename, in order, each against
 *  the field list as it stood before that rename (what decides melted vs.
 *  standard mode). */
const applyRenamesToEditor = (
	get: Getter,
	set: Setter,
	sourceFields: Field[],
	renames: Rename[]
): void => {
	let fields = sourceFields
	for (const { from, to } of renames) {
		renameFieldAcrossEditorAtoms(get, set, fields, from, to)
		fields = renameDatasetField(fields, from, to)
	}
}
