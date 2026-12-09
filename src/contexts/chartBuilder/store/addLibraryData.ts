/** Taking a version from the data library into the OPEN visual — the store
 *  side of the picker's "the whole library" part (`lib/libraryImport.ts`
 *  says why it works this way).
 *
 *  - No data set bound (a fresh editor, a template-pending draft): the
 *    editor binds to the picked data set itself — nothing is copied — the
 *    way an upload into a fresh editor binds (`bindDatasetToDraft`, which
 *    also snaps a pending template), and starts on the picked version.
 *  - The bound data set's own version: it joins the visual's list
 *    (`addDataVersionsToVisual`), as the picker's first part does.
 *  - Another data set's version the bound data set already holds a copy of
 *    (`importedFrom`): that copy joins the list and is drawn — or, when the
 *    visual already holds it or a version made from it, the newest of those
 *    is drawn. Nothing is stored.
 *  - Otherwise: the version, as its view shows it, goes through the upload
 *    path (`appendImportVersion`) as a file named after the version's own
 *    file name — the same compatibility check, replay of this visual's
 *    reshape / derived variables, `scoped` versions and list update as an
 *    uploaded file — recording `importedFrom`. That stores a second copy of
 *    the rows inside the bound data set.
 *
 *  Every write is to the editor's draft atoms and (for an import) the bound
 *  data set, so it autosaves and undoes like an upload. */

import type { Getter, Setter } from "jotai"
import { useAtomCallback } from "jotai/utils"
import { useCallback } from "react"
import { restoreDatasets, trashedDatasetIds } from "../../library/lib/dataTrash"
import {
	findLibraryCopy,
	heldVersionFromCopy,
	libraryImportTable,
	type LibraryVersionRef,
} from "../lib/libraryImport"
import {
	resolveDatasetView,
	resolveDatasetViewFromMeta,
} from "../lib/resolveDatasetVersion"
import { getStorageAdapter } from "../lib/storage/registry"
import type { DatasetMeta, DatasetView } from "../lib/types"
import { visualVersionId, visualVersionIds } from "../lib/visualDataVersions"

import { appendImportVersion } from "./appendImportVersion"
import {
	currentDatasetIdAtom,
	currentDrawnVersionIdAtom,
	currentVisualVersionIdsAtom,
	dataFoldersAtom,
	datasetIndexAtom,
	getDatasetBody,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "./atoms"
import { bindDatasetToDraft } from "./bindDatasetToDraft"
import type { StoredCopyMatch } from "./storedCopyOffer"
import { addDataVersionsToVisual } from "./visualDataVersionActions"

export type AddLibraryDataResult =
	| {
			ok: true
			/** The data set the visual is bound to afterwards. */
			datasetId: string
			/** The version that joined the visual's list: the imported copy
			 *  (the raw rows — a replay may have drawn a version made from it),
			 *  the copy reused, or the picked version itself. */
			importedVersionId: string
			/** True when nothing was stored: an existing copy (or the bound
			 *  data set's own version) joined the list, or the visual bound to
			 *  the picked data set directly. */
			reused: boolean
			/** `"imported"`: a copy was appended; `"reused"`: an existing
			 *  version joined the list; `"bound"`: no data set was bound, and
			 *  the visual now uses the picked one. */
			how: "imported" | "reused" | "bound"
			/** How many versions the upload replay made after the copy. */
			replayed: number
			/** What the replay couldn't re-apply. */
			skipped: string[]
			/** The version the visual drew before the add (null when no data
			 *  set was bound) — for the offer to other visualizations. */
			fromVersionId: string | null
	  }
	| { ok: false; error: string }

const LOAD_ERROR =
	"Couldn't load that data. Check your connection and try again."

/** One version's view: from a body in memory, else that version's rows alone
 *  (the lazy per-version read), else the whole body. Undefined when the
 *  store has no such data set. */
const loadVersionView = async (
	get: Getter,
	meta: DatasetMeta,
	versionId: string
): Promise<DatasetView | undefined> => {
	const inMemory = get(loadedDatasetsAtom)[meta.id]
	if (inMemory) return resolveDatasetView(inMemory, versionId)
	const rows = await getStorageAdapter()
		.loadDatasetVersion(meta.id, versionId)
		.catch(() => null)
	if (rows) return resolveDatasetViewFromMeta(meta, rows, versionId)
	const body = await getDatasetBody(get, meta.id)
	return body ? resolveDatasetView(body, versionId) : undefined
}

/** Start the draft just bound to `datasetId` on `versionId` — the rule
 *  `VisualLoaderForNew` applies to `?versionId=`: nothing to do when it is
 *  what a visual with no list of its own draws, the pick alone when such a
 *  visual holds it, else it joins the list and is drawn. */
const startOnVersion = (
	get: Getter,
	set: Setter,
	dataset: DatasetMeta,
	versionId: string
): void => {
	if (visualVersionId({}, dataset) === versionId) return
	if (visualVersionIds({}, dataset).includes(versionId)) {
		set(previewVersionIdAtom, versionId)
		return
	}
	addDataVersionsToVisual(get, set, [versionId], versionId)
}

/** Bind the draft to library data set `dataset` itself, started on
 *  `versionId` — nothing is copied or stored. What a pick does when no data
 *  set is bound, and what accepting "this file is already in the data
 *  library" does (`store/storedCopyOffer.ts`), whatever was bound before:
 *  like an upload into the fresh editor, the bind replaces it. */
export const bindLibraryVersionToDraft = async (
	get: Getter,
	set: Setter,
	dataset: DatasetMeta,
	versionId: string
): Promise<void> => {
	// The body is what a pending template snaps onto; a failed load binds
	// without it (no snap, the plain bind), as the new-visual loader does.
	const body = await getDatasetBody(get, dataset.id).catch(() => null)
	bindDatasetToDraft(get, set, dataset.id, body, versionId)
	startOnVersion(get, set, dataset, versionId)
}

/** Use a stored data set instead of an upload that turned out to be an
 *  exact copy of one of its versions (`store/storedCopyOffer.ts`): bind the
 *  draft to it at that version ({@link bindLibraryVersionToDraft}). Nothing
 *  is stored. A data set in the Data trash goes back to the folder it came
 *  from first: the trash only holds data sets nothing uses. False when the
 *  data set or the version has gone since the offer was made. */
export const bindStoredCopy = async (
	get: Getter,
	set: Setter,
	match: StoredCopyMatch
): Promise<boolean> => {
	const dataset = get(datasetIndexAtom)[match.datasetId]
	if (!dataset || !dataset.versions.some((v) => v.id === match.versionId)) return false
	if (trashedDatasetIds(get(dataFoldersAtom)).includes(dataset.id)) {
		void set(dataFoldersAtom, (prev) => restoreDatasets(prev, [dataset.id]).folders)
	}
	await bindLibraryVersionToDraft(get, set, dataset, match.versionId)
	return true
}

export const useBindStoredCopy = () =>
	useAtomCallback(
		useCallback(
			(get, set, match: StoredCopyMatch) => bindStoredCopy(get, set, match),
			[]
		)
	)

const reusedResult = (
	datasetId: string,
	versionId: string,
	fromVersionId: string | null
): AddLibraryDataResult => ({
	ok: true,
	datasetId,
	importedVersionId: versionId,
	reused: true,
	how: "reused",
	replayed: 0,
	skipped: [],
	fromVersionId,
})

/** Put library version `source` on the OPEN visual (see the module note). */
export const addLibraryDataToVisual = async (
	get: Getter,
	set: Setter,
	source: LibraryVersionRef
): Promise<AddLibraryDataResult> => {
	const index = get(datasetIndexAtom)
	const sourceMeta = index[source.datasetId]
	if (!sourceMeta)
		return { ok: false, error: "That data set is no longer in the data library." }
	const version = sourceMeta.versions.find((v) => v.id === source.versionId)
	if (!version) return { ok: false, error: "That version is no longer stored." }

	const boundId = get(currentDatasetIdAtom)
	const bound = boundId ? index[boundId] : undefined
	const fromVersionId = bound ? get(currentDrawnVersionIdAtom) : null

	// No data set bound: use the picked one itself.
	if (!bound) {
		await bindLibraryVersionToDraft(get, set, sourceMeta, version.id)
		return {
			ok: true,
			datasetId: sourceMeta.id,
			importedVersionId: version.id,
			reused: true,
			how: "bound",
			replayed: 0,
			skipped: [],
			fromVersionId: null,
		}
	}

	// The bound data set's own version: it simply joins the list.
	if (bound.id === sourceMeta.id) {
		const result = addDataVersionsToVisual(get, set, [version.id], version.id)
		return result.ok
			? reusedResult(bound.id, version.id, fromVersionId)
			: { ok: false, error: "That version is no longer stored." }
	}

	// A copy already stored: it (or the newest version the visual holds
	// that was made from it) joins the list and is drawn.
	const copy = findLibraryCopy(bound.versions, source)
	if (copy) {
		const drawn =
			heldVersionFromCopy(bound.versions, copy.id, get(currentVisualVersionIdsAtom)) ??
			copy.id
		addDataVersionsToVisual(get, set, [drawn], drawn)
		return reusedResult(bound.id, copy.id, fromVersionId)
	}

	// A new copy, through the upload path.
	let view: DatasetView | undefined
	try {
		view = await loadVersionView(get, sourceMeta, version.id)
	} catch {
		return { ok: false, error: LOAD_ERROR }
	}
	if (!view || view.versionId !== version.id) return { ok: false, error: LOAD_ERROR }
	// The editor moved on while the rows loaded (another visual opened):
	// don't land this data in it.
	if (get(currentDatasetIdAtom) !== bound.id)
		return {
			ok: false,
			error: "This visualization changed while the data loaded. Try again.",
		}
	const table = libraryImportTable(view)
	const result = await appendImportVersion(get, set, bound.id, {
		filename: version.filename,
		fields: table.fields,
		rows: table.rows,
		importedFrom: { datasetId: sourceMeta.id, versionId: version.id },
	})
	if (!result.ok) return result
	return {
		ok: true,
		datasetId: bound.id,
		importedVersionId: result.importedVersionId,
		reused: result.reused === true,
		how: result.reused ? "reused" : "imported",
		replayed: result.replayed,
		skipped: result.skipped,
		fromVersionId,
	}
}

/** Hook form of {@link addLibraryDataToVisual}: `add({ datasetId, versionId })`. */
export const useAddLibraryData = () =>
	useAtomCallback(
		useCallback(
			(get, set, source: LibraryVersionRef): Promise<AddLibraryDataResult> =>
				addLibraryDataToVisual(get, set, source),
			[]
		)
	)
