/** Changing which data versions the OPEN visual holds — the editor side of
 *  `lib/visualDataVersions.ts`.
 *
 *  Every action here writes only the editor's two draft atoms —
 *  `currentDataVersionIdsAtom` (the list) and `previewVersionIdAtom` (the
 *  pick) — so the change autosaves with the visual, undoes with Ctrl+Z,
 *  and never touches the data set or any other visual. */

import type { Getter, Setter } from "jotai"
import { useAtomCallback } from "jotai/utils"
import { useCallback } from "react"
import {
	addVisualVersionIds,
	removeVisualVersionId,
	visualVersionIds,
	type DatasetVersionsRef,
	type VisualVersionSelection,
} from "../lib/visualDataVersions"

import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentDrawnVersionIdAtom,
	datasetIndexAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "./atoms"

/** The open visual's list and pick, as the lib rule reads them. */
const editorSelection = (get: Getter) => ({
	dataVersionIds: get(currentDataVersionIdsAtom),
	dataVersionId: get(previewVersionIdAtom),
})

const applySelection = (set: Setter, next: VisualVersionSelection): void => {
	set(currentDataVersionIdsAtom, next.dataVersionIds)
	set(previewVersionIdAtom, next.dataVersionId)
}

/** The bound data set's versions: its index entry, else its body. */
const boundDataset = (get: Getter): DatasetVersionsRef | undefined => {
	const id = get(currentDatasetIdAtom)
	if (!id) return undefined
	return get(datasetIndexAtom)[id] ?? get(loadedDatasetsAtom)[id]
}

/** After versions were APPENDED to the bound data set for the open visual
 * (an upload, an edit, a reshape, a derived variable): its list — its legacy
 * list materialized first — gains `ids` in order, and it draws its new last
 * entry. Pass the data set as it is after the append. Internal to the
 * store's append paths (`appendImportVersion`, `commitDatasetVersion`). */
export const addNewVersionsToEditor = (
	get: Getter,
	set: Setter,
	dataset: DatasetVersionsRef,
	ids: readonly string[]
): void => {
	applySelection(set, addVisualVersionIds(editorSelection(get), dataset, ids, "last"))
}

export type RemoveDataVersionResult =
	| { ok: true; dataVersionIds: string[] }
	| {
			ok: false
			/** `"no-data"`: no data set is bound (or it isn't known yet).
			 *  `"absent"`: the id isn't one of the visual's entries.
			 *  `"drawn"`: it is the entry the visual draws — draw another first.
			 *  `"last"`: it is the visual's only entry (which is always the one
			 *  drawn, so `"drawn"` is what such a call reports; kept as a
			 *  guard). */
			reason: "no-data" | "absent" | "drawn" | "last"
	  }

/** Take one version off the OPEN visual's list. The data set keeps the
 * version — other visuals, duplicates included, are unaffected, and it can
 * be added back ({@link addDataVersionsToVisual}). Refuses the entry the
 * visual draws and its only entry. */
export const removeDataVersionFromVisual = (
	get: Getter,
	set: Setter,
	versionId: string
): RemoveDataVersionResult => {
	const dataset = boundDataset(get)
	if (!dataset) return { ok: false, reason: "no-data" }
	if (get(currentDrawnVersionIdAtom) === versionId)
		return { ok: false, reason: "drawn" }
	const current = editorSelection(get)
	const next = removeVisualVersionId(current, dataset, versionId)
	if (!next) {
		const listed = visualVersionIds(current, dataset).includes(versionId)
		return { ok: false, reason: listed ? "last" : "absent" }
	}
	applySelection(set, next)
	return { ok: true, dataVersionIds: next.dataVersionIds }
}

export type AddDataVersionsResult =
	| { ok: true; dataVersionIds: string[] }
	| {
			ok: false
			/** `"no-data"`: no data set is bound (or it isn't known yet).
			 *  `"unknown"`: none of the ids is a version of the bound data set. */
			reason: "no-data" | "unknown"
	  }

/** Put EXISTING versions of the bound data set on the OPEN visual's list —
 * "add from the data library", or putting a removed entry back. Each id not
 * already listed joins after the last entry, in the order given; ids that
 * aren't versions of the bound data set are ignored. Writes nothing to the
 * data set.
 *
 * `draw`: a version id to draw afterwards (one of the ids, or any entry),
 * `"last"` to draw the new last entry, omitted to keep drawing what it
 * drew. */
export const addDataVersionsToVisual = (
	get: Getter,
	set: Setter,
	versionIds: readonly string[],
	draw?: "last" | string
): AddDataVersionsResult => {
	const dataset = boundDataset(get)
	if (!dataset) return { ok: false, reason: "no-data" }
	const known = new Set(dataset.versions.map((v) => v.id))
	if (!versionIds.some((id) => known.has(id))) return { ok: false, reason: "unknown" }
	const next = addVisualVersionIds(editorSelection(get), dataset, versionIds, draw)
	applySelection(set, next)
	return { ok: true, dataVersionIds: next.dataVersionIds }
}

/** Hook form of {@link removeDataVersionFromVisual}: `remove(versionId)`. */
export const useRemoveDataVersionFromVisual = () =>
	useAtomCallback(
		useCallback(
			(get, set, versionId: string): RemoveDataVersionResult =>
				removeDataVersionFromVisual(get, set, versionId),
			[]
		)
	)

/** Hook form of {@link addDataVersionsToVisual}: `add(versionIds, draw?)`. */
export const useAddDataVersionsToVisual = () =>
	useAtomCallback(
		useCallback(
			(
				get,
				set,
				versionIds: readonly string[],
				draw?: "last" | string
			): AddDataVersionsResult => addDataVersionsToVisual(get, set, versionIds, draw),
			[]
		)
	)
