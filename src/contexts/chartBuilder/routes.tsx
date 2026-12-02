import { createRoute, rootRoute } from "../../routes/router"
import {
	VisualLoaderForExisting,
	VisualLoaderForNew,
} from "./components/VisualLoader"

export const editorNewRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/editor/new",
	component: VisualLoaderForNew,
	// `?datasetId=…` lets the Header's "New visualization → With this data set"
	// option carry the current dataset across the route change. Without it,
	// VisualLoaderForNew's reset would clear the dataset binding.
	// `?folderId=…` carries the destination folder the same menu asked for
	// (absent = root), and `?name=…` the name typed beside it (absent =
	// "Untitled"). `?versionId=…` (with `datasetId`) is the version of that
	// data set the new visual starts on — the Data tab's preview passes the
	// version it is showing; absent = the version a visual with no list of
	// its own draws.
	validateSearch: (
		search: Record<string, unknown>,
	): {
		datasetId?: string
		versionId?: string
		folderId?: string
		name?: string
		templateId?: string
	} => ({
		datasetId:
			typeof search.datasetId === "string" ? search.datasetId : undefined,
		versionId:
			typeof search.versionId === "string" && search.versionId.length > 0
				? search.versionId
				: undefined,
		// Start the new visual from this template (`applyTemplateToDraft`).
		templateId:
			typeof search.templateId === "string" ? search.templateId : undefined,
		folderId:
			typeof search.folderId === "string" && search.folderId.length > 0
				? search.folderId
				: undefined,
		name:
			typeof search.name === "string" && search.name.trim().length > 0
				? search.name
				: undefined,
	}),
})

export const editorVisualRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/editor/$visualId",
	component: VisualLoaderForExisting,
})
