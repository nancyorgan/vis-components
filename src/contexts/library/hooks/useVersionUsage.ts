import { useMemo } from "react"
import { atom, useAtomValue } from "jotai"
import type { DatasetMeta } from "../../chartBuilder/lib/types"
import {
	currentDatasetIdAtom,
	currentDrawnVersionIdAtom,
	currentVisualIdAtom,
	currentVisualVersionIdsAtom,
	embedInstancesAtom,
	visualsAtom,
	visualsHydratedAtom,
} from "../../chartBuilder/store/atoms"
import type { EditorDraftRef } from "../lib/editorDraftUse"
import {
	datasetVersionUsage,
	versionUsageByDataset,
	type VersionUse,
} from "../lib/versionUsage"

/** The editor's open draft, as the draft atoms hold it — persisted, so it
 *  outlives the visit to the editor. What it counts for is
 *  `editorDraftUse`'s to say (`lib/editorDraftUse.ts`): an unsaved draft is
 *  a user of its data set, a saved visual's draft only adds versions its
 *  list may hold before the autosave lands, and a draft of a visual that is
 *  gone counts for nothing. Read by version usage and the use counts. */
export const editorDraftRefAtom = atom(
	(get): EditorDraftRef => ({
		visualId: get(currentVisualIdAtom),
		datasetId: get(currentDatasetIdAtom),
		versionIds: get(currentVisualVersionIdsAtom),
		drawnVersionId: get(currentDrawnVersionIdAtom),
	})
)

/** Per version of one data set, who uses it (`lib/versionUsage.ts`):
 *  visuals live and trashed (Trash included — `visualsAtom`, not the
 *  listing atom), the editor's draft, published instances pinned to it.
 *  `ready` is false until the visuals list is authoritative (server mode
 *  fetches it): until then "nothing holds it" means nothing, and nothing
 *  may be deleted on its strength. */
export const useDatasetVersionUsage = (
	meta: DatasetMeta
): { usage: Map<string, VersionUse>; ready: boolean } => {
	const visuals = useAtomValue(visualsAtom)
	const instances = useAtomValue(embedInstancesAtom)
	const draft = useAtomValue(editorDraftRefAtom)
	const ready = useAtomValue(visualsHydratedAtom)
	const usage = useMemo(
		() => datasetVersionUsage(meta, visuals, instances, draft),
		[meta, visuals, instances, draft]
	)
	return { usage, ready }
}

/** {@link useDatasetVersionUsage} for every data set passed, keyed by data
 *  set id; null until the visuals list is authoritative. */
export const useVersionUsageByDataset = (
	datasets: Readonly<Record<string, DatasetMeta>>
): Map<string, Map<string, VersionUse>> | null => {
	const visuals = useAtomValue(visualsAtom)
	const instances = useAtomValue(embedInstancesAtom)
	const draft = useAtomValue(editorDraftRefAtom)
	const ready = useAtomValue(visualsHydratedAtom)
	return useMemo(
		() => (ready ? versionUsageByDataset(datasets, visuals, instances, draft) : null),
		[ready, datasets, visuals, instances, draft]
	)
}
