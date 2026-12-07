import { useCallback } from "react"
import { useNavigate } from "@tanstack/react-router"
import { useAtomValue } from "jotai"
import { newVisualSearch } from "../lib/newVisualSearch"
import type { ParsedUpload } from "../lib/types"
import { useBindStoredCopy } from "../store/addLibraryData"
import { datasetIndexAtom } from "../store/atoms"
import { useResetVisual, useSaveVisual } from "../store/saveVisual"
import type { StoredCopyMatch } from "../store/storedCopyOffer"
import { useCreateNewDataset } from "../store/useCreateNewDataset"

/** The Add-data prompt's "Start a new visualization": save the open
 *  visualization to the library, wipe the editor, and open a fresh one on
 *  the uploaded data.
 *
 *  - `startWithUpload(parsed, name)` stores the upload as a new data set
 *    (`useCreateNewDataset`, which still reuses a same-named data set whose
 *    whole content matches).
 *  - `startWithStoredCopy(match)` binds the stored data set the upload
 *    turned out to be a copy of, at the matching version; nothing is
 *    stored. False when that data set has gone since the offer was made
 *    (nothing is saved or wiped then).
 *
 *  Either way the data set id rides in the search params, so
 *  `VisualLoaderForNew`'s reset doesn't strip the binding just made. */
export const useStartNewVisualization = () => {
	const saveVisual = useSaveVisual()
	const resetVisual = useResetVisual()
	const createNewDataset = useCreateNewDataset()
	const bindStoredCopy = useBindStoredCopy()
	const datasetIndex = useAtomValue(datasetIndexAtom)
	const navigate = useNavigate()

	const startWithUpload = useCallback(
		async (parsed: ParsedUpload, name: string): Promise<void> => {
			// Snapshot the current visual to the library before we wipe editor
			// state, so it survives intact regardless of what happens next.
			await saveVisual()
			await resetVisual()
			const datasetId = await createNewDataset(parsed, name)
			await navigate({ to: "/editor/new", search: { datasetId } })
		},
		[saveVisual, resetVisual, createNewDataset, navigate]
	)

	const startWithStoredCopy = useCallback(
		async (match: StoredCopyMatch): Promise<boolean> => {
			const dataset = datasetIndex[match.datasetId]
			if (!dataset || !dataset.versions.some((v) => v.id === match.versionId))
				return false
			await saveVisual()
			await resetVisual()
			if (!(await bindStoredCopy(match))) return false
			await navigate({
				to: "/editor/new",
				search: newVisualSearch({ dataset, versionId: match.versionId }),
			})
			return true
		},
		[datasetIndex, saveVisual, resetVisual, bindStoredCopy, navigate]
	)

	return { startWithUpload, startWithStoredCopy }
}
