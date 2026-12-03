import type { Folder, Visual } from "../../chartBuilder/lib/types"
import { folderByDataset, moveDatasetsToFolder } from "./dataLineage"
import { editorDraftDatasetId, type EditorDraftRef } from "./editorDraftUse"
import { stockDatasetIds } from "./stockDataFolder"

/** The Data tab's Trash. A data set moved to the trash leaves the list and
 *  the rail and waits here until it is restored or deleted for good — the
 *  same two-step delete visuals get.
 *
 *  The trash is a stored data folder with a reserved id, holding the
 *  trashed ids like any folder holds its members. That keeps trashing a
 *  data set as cheap as filing one (nothing rewrites its rows), and makes
 *  "in the trash" and "in a folder" exclusive for free: a trashed data set
 *  is in no other folder. The trash remembers the folder each one came
 *  from (`Folder.trashedFrom`), and Restore puts it back there. Nothing
 *  ever SHOWS this folder — `useDataFoldersView` leaves it out. Only a data
 *  set no visualization uses can be trashed, so a trashed data set is one
 *  nothing draws from. */
export const DATA_TRASH_FOLDER_ID = "data-trash"

export const isDataTrashFolder = (folder: Pick<Folder, "id">): boolean =>
	folder.id === DATA_TRASH_FOLDER_ID

export const trashedDatasetIds = (folders: readonly Folder[]): string[] =>
	folders.find(isDataTrashFolder)?.datasetIds ?? []

/** How many visualizations draw from each data set — the visuals' Trash
 *  included (a trashed visual still owns its data), and the editor's draft
 *  counted once more when it is a user on its own (`editorDraftUse`: an
 *  unsaved draft with a data set bound; the draft of a saved visual adds
 *  nothing, and one of a visual not in `visuals` counts for nothing). A
 *  data set with no entry is one nothing uses: the ONE test for "free to
 *  trash", read by the Data tab's Move to trash (`useDatasetUseCounts`,
 *  `useMoveDatasetsToTrash`) and by the offer a purge makes
 *  ({@link datasetsFreedByPurge}). */
export const datasetUseCounts = (
	visuals: readonly Pick<Visual, "id" | "datasetId" | "template">[],
	editorDraft: Pick<EditorDraftRef, "visualId" | "datasetId"> | null
): Map<string, number> => {
	const counts = new Map<string, number>()
	const bump = (id: string | null) => {
		if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
	}
	for (const v of visuals) bump(v.datasetId)
	bump(editorDraftDatasetId(editorDraft, visuals))
	return counts
}

/** The data sets that deleting `purgedIds` for good would leave with no
 *  visualization at all — what the Trash's purge confirmation offers to move
 *  to the Data trash too. A data set is listed only when every visual bound
 *  to it (live or trashed) is among the purged ones and the editor's draft
 *  isn't a user of it ({@link datasetUseCounts} over the visuals that
 *  remain, so a draft of a purged visual counts for nothing), when it still
 *  exists, isn't in the Data trash already, and isn't a stock data set (the
 *  app's: `stockDatasetIds`, judged on the library as it is before the
 *  purge). In the order the purged visuals name them. */
export const datasetsFreedByPurge = ({
	purgedIds,
	visuals,
	editorDraft,
	datasetIds,
	dataFolders,
	visualFolders,
}: {
	purgedIds: Iterable<string>
	visuals: readonly Pick<Visual, "id" | "datasetId" | "folderId" | "template">[]
	editorDraft: Pick<EditorDraftRef, "visualId" | "datasetId"> | null
	/** The data sets that exist. */
	datasetIds: Iterable<string>
	dataFolders: readonly Folder[]
	visualFolders: readonly Folder[]
}): string[] => {
	const purged = new Set(purgedIds)
	const candidates: string[] = []
	for (const v of visuals) {
		if (purged.has(v.id) && v.datasetId && !candidates.includes(v.datasetId))
			candidates.push(v.datasetId)
	}
	if (candidates.length === 0) return []
	const used = datasetUseCounts(
		visuals.filter((v) => !purged.has(v.id)),
		editorDraft
	)
	const existing = new Set(datasetIds)
	const trashed = new Set(trashedDatasetIds(dataFolders))
	const stock = new Set(stockDatasetIds(candidates, visuals, visualFolders))
	return candidates.filter(
		(id) => existing.has(id) && !used.has(id) && !trashed.has(id) && !stock.has(id)
	)
}

/** Move data sets to the trash, out of whatever folder they were in —
 *  which the trash notes, for {@link restoreDatasets}. */
export const trashDatasets = (
	folders: Folder[],
	datasetIds: readonly string[]
): Folder[] => {
	if (datasetIds.length === 0) return folders
	const withTrash = folders.some(isDataTrashFolder)
		? folders
		: [
				...folders,
				{
					id: DATA_TRASH_FOLDER_ID,
					name: "Trash",
					parentId: null,
					createdAt: 0,
					kind: "data" as const,
					datasetIds: [],
				},
			]
	const homes = folderByDataset(folders.filter((f) => !isDataTrashFolder(f)))
	return moveDatasetsToFolder(withTrash, datasetIds, DATA_TRASH_FOLDER_ID).map(
		(f) => {
			if (!isDataTrashFolder(f)) return f
			const trashedFrom = { ...f.trashedFrom }
			for (const id of datasetIds) {
				const home = homes.get(id)
				if (home) trashedFrom[id] = home.id
			}
			return { ...f, trashedFrom }
		}
	)
}

/** Put trashed data sets back where they were: the folder each came from,
 *  or no folder when it came from none or that folder has since been
 *  deleted. `restoredTo` says where each one landed (null = no folder) and
 *  `folderGone` lists the ones whose folder was gone, so the caller can
 *  tell the user. */
export const restoreDatasets = (
	folders: Folder[],
	datasetIds: readonly string[]
): {
	folders: Folder[]
	restoredTo: Map<string, Folder | null>
	folderGone: string[]
} => {
	const from = folders.find(isDataTrashFolder)?.trashedFrom ?? {}
	const restoredTo = new Map<string, Folder | null>()
	const folderGone: string[] = []
	let next = untrashDatasets(folders, datasetIds)
	for (const id of datasetIds) {
		const homeId = from[id]
		const home =
			homeId === undefined
				? undefined
				: folders.find((f) => f.id === homeId && !isDataTrashFolder(f))
		if (homeId !== undefined && !home) folderGone.push(id)
		restoredTo.set(id, home ?? null)
		if (home) next = moveDatasetsToFolder(next, [id], home.id)
	}
	return { folders: next, restoredTo, folderGone }
}

/** Take data sets out of the trash, into no folder, and forget where they
 *  came from — for one being deleted for good ({@link restoreDatasets}
 *  restores). */
export const untrashDatasets = (
	folders: Folder[],
	datasetIds: readonly string[]
): Folder[] => {
	const leaving = new Set(datasetIds)
	return folders.map((f) =>
		isDataTrashFolder(f) && f.datasetIds?.some((id) => leaving.has(id))
			? {
					...f,
					datasetIds: f.datasetIds.filter((id) => !leaving.has(id)),
					trashedFrom: Object.fromEntries(
						Object.entries(f.trashedFrom ?? {}).filter(
							([id]) => !leaving.has(id)
						)
					),
				}
			: f
	)
}
