import { UNTITLED_VISUAL_NAME } from "./nameUniqueness"
import { visualVersionId, type DatasetVersionsRef } from "./visualDataVersions"

/** The `/editor/new` search params (`routes.tsx`; read back by
 *  `VisualLoaderForNew`). */
export type NewVisualSearch = {
	templateId?: string
	datasetId?: string
	versionId?: string
	folderId?: string
	name?: string
}

/** THE one place a "start a new visualization" link is put together: the
 *  header's menu (keep the open data set, from a template) and the Data
 *  tab's data set window (New visualization, Combine with a
 *  template) all build their route here.
 *
 *  Each param is left off when unset, so the URL stays clean: `versionId`
 *  only rides along when it isn't the version a visual with no list of its
 *  own would draw anyway (`visualVersionId({}, dataset)`), and `name` only
 *  when it isn't the default the editor's reset produces. A version is
 *  never passed without its data set. Pure. */
export const newVisualSearch = ({
	templateId,
	dataset,
	versionId,
	folderId,
	name,
}: {
	/** Start from this template. */
	templateId?: string | null
	/** Bind this data set (with a template: the snap happens at once). */
	dataset?: (DatasetVersionsRef & { id: string }) | null
	/** The version of `dataset` to start on (absent = the default). */
	versionId?: string | null
	folderId?: string | null
	name?: string | null
}): NewVisualSearch => ({
	...(templateId ? { templateId } : {}),
	...(dataset ? { datasetId: dataset.id } : {}),
	...(dataset && versionId && versionId !== visualVersionId({}, dataset)
		? { versionId }
		: {}),
	...(folderId ? { folderId } : {}),
	...(name && name !== UNTITLED_VISUAL_NAME ? { name } : {}),
})
