import { useMemo } from "react"
import { useAtomValue } from "jotai"
import type { DatasetMeta, Folder } from "../../chartBuilder/lib/types"
import {
	dataFoldersAtom,
	datasetIndexAtom,
	foldersAtom,
	visualsAtom,
} from "../../chartBuilder/store/atoms"
import {
	datasetUseCounts,
	isDataTrashFolder,
	trashedDatasetIds,
} from "../lib/dataTrash"
import { stockDatasetIds, withStockDataFolder } from "../lib/stockDataFolder"
import { editorDraftRefAtom } from "./useVersionUsage"

/** The Data tab's folders as it SHOWS them: the user's data folders plus
 *  the stock shelf (`lib/stockDataFolder.ts`), minus the trash
 *  (`lib/dataTrash.ts`). Read-only — change folders through
 *  `dataFoldersAtom`, which never holds the shelf. */
export const useDataFoldersView = (): Folder[] => {
	const dataFolders = useAtomValue(dataFoldersAtom)
	const datasets = useAtomValue(datasetIndexAtom)
	const visuals = useAtomValue(visualsAtom)
	const visualFolders = useAtomValue(foldersAtom)
	return useMemo(
		() =>
			withStockDataFolder(
				dataFolders.filter((f) => !isDataTrashFolder(f)),
				stockDatasetIds(Object.keys(datasets), visuals, visualFolders)
			),
		[dataFolders, datasets, visuals, visualFolders]
	)
}

/** The data sets the Data tab lists: every one that isn't in its trash. */
export const useListedDatasets = (): Record<string, DatasetMeta> => {
	const datasets = useAtomValue(datasetIndexAtom)
	const dataFolders = useAtomValue(dataFoldersAtom)
	return useMemo(() => {
		const trashed = new Set(trashedDatasetIds(dataFolders))
		if (trashed.size === 0) return datasets
		return Object.fromEntries(
			Object.entries(datasets).filter(([id]) => !trashed.has(id))
		)
	}, [datasets, dataFolders])
}

/** How many visualizations draw from each data set (`datasetUseCounts`:
 *  the Trash's visuals included, and the editor's draft counted once more
 *  only when it is a user on its own — an unsaved draft, `editorDraftUse`).
 *  A data set with no entry is free to trash. */
export const useDatasetUseCounts = (): ReadonlyMap<string, number> => {
	const visuals = useAtomValue(visualsAtom)
	const draft = useAtomValue(editorDraftRefAtom)
	return useMemo(() => datasetUseCounts(visuals, draft), [visuals, draft])
}
