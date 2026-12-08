import type { Getter, Setter } from "jotai"
import { useAtomCallback } from "jotai/utils"
import { useCallback } from "react"
import { deepEqual } from "../../../lib/deepEqual"
import { describeDiff, versionKeyAliases } from "../lib/datasetCompat"
import { withFreshContentHash } from "../lib/datasetDedupe"
import { resolveDatasetView } from "../lib/resolveDatasetVersion"
import type { Dataset, DatasetVersion, Field } from "../lib/types"
import {
	fieldsOfVersion,
	normalizeVersionFields,
	sameFieldList,
	withNextFields,
} from "../lib/versionFields"
import { previewImport, runReplayStep } from "../lib/versionReplay"
import { addVisualVersionIds } from "../lib/visualDataVersions"

import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentDrawnVersionIdAtom,
	currentFieldOverridesAtom,
	datasetIndexAtom,
	getDatasetBody,
	loadedDatasetsAtom,
	mutateDatasetBodyAtom,
	previewVersionIdAtom,
} from "./atoms"
import { newDatasetVersionId } from "./useCreateNewDataset"

/** Uploading a file as a new version of the bound data set.
 *
 *  The upload is checked against the columns of the IMPORT the data set's
 *  current chain descends from (`lib/versionReplay.ts`, `previewImport`),
 *  appended as an imported version, and then every reshape and derived
 *  variable of that chain is re-done over it, one new version per step in
 *  chain order, hand-edited versions skipped — so a fresher file of the
 *  same shape snaps into the chain's functional changes, and the
 *  latest version is the fully re-applied table. The raw upload sits
 *  below it in the version list, ready to download as imported. A step the
 *  fresh data can't feed is left out, named on the last version made
 *  (`transform.skipped`) and returned to the caller. A data set holding
 *  only imports has no steps: the upload simply becomes the latest, as it
 *  always did.
 *
 *  This visual only. The chain read is the one of the version the OPEN
 *  visual draws (`currentDrawnVersionIdAtom`), not the data set's latest —
 *  each visual holds its own versions. Every version made is `scoped`, and
 *  their ids join the open visual's list (its legacy list materialized
 *  first), which then draws the last of them; no other visual, a duplicate
 *  included, sees them.
 *
 *  Stored once: an upload with no steps to re-do that is an exact copy of
 *  an import the data set already holds (same file name, same columns,
 *  identical rows) appends nothing — that version joins the visual's list
 *  (when it isn't there yet) and is drawn. */

export type ParsedImport = {
	filename: string
	fields: Field[]
	rows: Array<Record<string, string>>
	note?: string
	/** Set when the rows are another data set's version taken from the data
	 *  library (`store/addLibraryData.ts`); kept on the imported version. */
	importedFrom?: DatasetVersion["importedFrom"]
}

export type AppendImportResult =
	| {
			ok: true
			/** The raw upload's version id. */
			importedVersionId: string
			/** How many versions the replay made after it. */
			replayed: number
			/** What couldn't be re-applied (variable names, or the reshape). */
			skipped: string[]
			/** True when nothing was appended: the upload is an exact copy
			 *  of an import the data set already holds, and that version
			 *  (`importedVersionId`) was put on the visual's list instead. */
			reused?: true
	  }
	| { ok: false; error: string }

/** An import of `dataset` the upload is an exact copy of: an imported
 * version (no `editedFrom`) with the same file name, no `keyAliases`, the
 * same columns (name, type and former names, in order) and identical rows.
 * Only meaningful when the upload has no steps to re-do. Exported for
 * tests. */
export const findIdenticalImport = (
	dataset: Dataset,
	parsed: Pick<ParsedImport, "filename" | "fields" | "rows">
): DatasetVersion | undefined =>
	dataset.versions.find(
		(v) =>
			v.editedFrom === undefined &&
			v.keyAliases === undefined &&
			v.filename === parsed.filename &&
			v.rows.length === parsed.rows.length &&
			sameFieldList(fieldsOfVersion(dataset, v.id), parsed.fields) &&
			deepEqual(v.rows, parsed.rows)
	)

export const appendImportVersion = async (
	get: Getter,
	set: Setter,
	datasetId: string,
	parsed: ParsedImport
): Promise<AppendImportResult> => {
	const meta = get(datasetIndexAtom)[datasetId]
	if (!meta) return { ok: false, error: "The data set no longer exists." }
	// The open visual's list and pick when this is its data set; a visual
	// with no list of its own otherwise (the binding moves to it below).
	const inEditor = get(currentDatasetIdAtom) === datasetId
	const selection = inEditor
		? {
				dataVersionIds: get(currentDataVersionIdsAtom),
				dataVersionId: get(previewVersionIdAtom),
			}
		: {}
	const head = inEditor ? get(currentDrawnVersionIdAtom) : null
	const preview = previewImport(meta, parsed, head)
	if (!preview.compatible)
		return {
			ok: false,
			error: `Cannot add as a new version: ${describeDiff(preview.diff)}.`,
		}
	// The cell conversions a Math formula evaluates against follow the open
	// visual's type overrides, as when the variable was first saved.
	const overrides = get(currentFieldOverridesAtom)
	// Ambiguous former-name matches (a renamed field bound to its old-name
	// column while a same-named column is also present — the type tiebreak)
	// are pinned on the version so the view reads the matched column.
	const keyAliases = versionKeyAliases(preview.rootFields, parsed.fields)

	// Stored once: nothing to re-do and an exact copy already held → that
	// version joins this visual's list instead of a second copy.
	if (
		Object.keys(keyAliases).length === 0 &&
		!preview.steps.some((step) => step.transform)
	) {
		let body: Dataset | null
		try {
			body = await getDatasetBody(get, datasetId)
		} catch {
			body = null
		}
		const same = body ? findIdenticalImport(body, parsed) : undefined
		if (body && same) {
			const next = addVisualVersionIds(selection, body, [same.id], same.id)
			set(currentDatasetIdAtom, datasetId)
			set(currentDataVersionIdsAtom, next.dataVersionIds)
			set(previewVersionIdAtom, next.dataVersionId)
			return {
				ok: true,
				importedVersionId: same.id,
				replayed: 0,
				skipped: [],
				reused: true,
			}
		}
	}

	const now = Date.now()
	const imported: DatasetVersion = {
		id: newDatasetVersionId(),
		filename: parsed.filename,
		rows: parsed.rows,
		createdAt: now,
		...(parsed.note !== undefined ? { note: parsed.note } : {}),
		...(Object.keys(keyAliases).length > 0 ? { keyAliases } : {}),
		...(parsed.importedFrom ? { importedFrom: { ...parsed.importedFrom } } : {}),
		// This visual's alone (see the module note).
		scoped: true,
	}

	let replayed = 0
	let skipped: string[] = []
	let madeIds: string[] = []
	// Appending needs the FULL body — the new versions join the existing
	// ones. `mutateDatasetBodyAtom` loads it lazily and applies the change to
	// the freshest body, so nothing that landed during the await is lost.
	// The ids of the versions the replay makes, by step: the change can run
	// again on a newer copy of the data set (see `DatasetMutation`), and the
	// visual lists these ids after its first run.
	const stepIds: string[] = []
	const applied = await set(mutateDatasetBodyAtom, datasetId, (d) => {
		skipped = []
		const made: DatasetVersion[] = []
		// The import's columns are the root's plus any net-new ones; the
		// versions before it keep the columns they had.
		let ds: Dataset = withNextFields(d, preview.rawFields)
		ds = { ...ds, versions: [...ds.versions, imported], latestVersionId: imported.id }
		let prevId = imported.id
		for (const [stepIndex, step] of preview.steps.entries()) {
			if (!step.transform) continue
			// The table as the previous version shows it: renamed fields
			// remapped to their current names, as every bake reads them.
			const view = resolveDatasetView(ds, prevId)
			if (!view) break
			const result = runReplayStep(
				view,
				{ fields: view.fields, rows: view.rows },
				step.transform,
				overrides
			)
			for (const part of result.skipped) skipped.push(part.name)
			if (!result.applied) continue
			const version: DatasetVersion = {
				id: (stepIds[stepIndex] ??= newDatasetVersionId()),
				filename: step.filename,
				rows: result.table.rows,
				createdAt: now + made.length + 1,
				editedFrom: prevId,
				transform: result.applied,
				scoped: true,
			}
			ds = withNextFields(ds, result.table.fields)
			ds = { ...ds, versions: [...ds.versions, version], latestVersionId: version.id }
			made.push(version)
			prevId = version.id
		}
		const last = made.at(-1)
		if (skipped.length > 0 && last?.transform) {
			const tagged: DatasetVersion = {
				...last,
				transform: { ...last.transform, skipped: [...skipped] },
			}
			ds = {
				...ds,
				versions: ds.versions.map((v) => (v.id === last.id ? tagged : v)),
			}
		}
		replayed = made.length
		madeIds = [imported.id, ...made.map((v) => v.id)]
		return withFreshContentHash(normalizeVersionFields(ds))
	})
	if (!applied)
		return {
			ok: false,
			error:
				"Couldn't load the existing data set to update it. Check your connection and try again.",
		}
	// The visual's list gains every version made, in order, and draws the
	// last — the fully re-applied table.
	const appended = get(loadedDatasetsAtom)[datasetId]
	const next = appended
		? addVisualVersionIds(selection, appended, madeIds, "last")
		: { dataVersionIds: null, dataVersionId: null }
	set(currentDatasetIdAtom, datasetId)
	set(currentDataVersionIdsAtom, next.dataVersionIds)
	set(previewVersionIdAtom, next.dataVersionId)
	return { ok: true, importedVersionId: imported.id, replayed, skipped }
}

export const useAppendImportVersion = () =>
	useAtomCallback(
		useCallback(
			(get, set, datasetId: string, parsed: ParsedImport) =>
				appendImportVersion(get, set, datasetId, parsed),
			[]
		)
	)
