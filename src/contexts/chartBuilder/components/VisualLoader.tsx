import { useCallback, useEffect } from "react"
import { useParams, useNavigate, useSearch } from "@tanstack/react-router"
import { useAtomValue, useSetAtom, type Getter, type Setter } from "jotai"
import { useAtomCallback } from "jotai/utils"
import { visualVersionId, visualVersionIds } from "../lib/visualDataVersions"
import { isTemplate } from "../lib/visualTrash"
import {
	currentDatasetIdAtom,
	currentVisualNameAtom,
	datasetIndexAtom,
	datasetIndexReadyAtom,
	getDatasetBody,
	loadedDatasetsAtom,
	newVisualFolderIdAtom,
	previewVersionIdAtom,
	visualsAtom,
	visualsHydratedAtom,
} from "../store/atoms"
import { bindDatasetToDraft } from "../store/bindDatasetToDraft"
import { addDataVersionsToVisual } from "../store/visualDataVersionActions"
import {
	useApplyTemplate,
	useLoadVisual,
	useRefreshStoredVisual,
	useResetVisual,
} from "../store/saveVisual"

import { EditorLayout } from "./EditorLayout"

/** Start the fresh draft on `startVersionId` of its bound data set. A new
 * visual has no list of its own, so it draws the last version its data
 * set isn't keeping for other visuals (`lib/visualDataVersions.ts`); a
 * version past that — one a visual or the Data tab added — joins the
 * draft's list, and the draft draws it. Writes only the draft's list and
 * pick; an id that isn't a version of the bound data set is ignored. */
const startDraftOnVersion = (
	get: Getter,
	set: Setter,
	boundId: string,
	startVersionId: string
): void => {
	if (get(currentDatasetIdAtom) !== boundId) return
	const dataset = get(datasetIndexAtom)[boundId] ?? get(loadedDatasetsAtom)[boundId]
	if (!dataset?.versions.some((v) => v.id === startVersionId)) return
	// Already what a visual with no list draws: nothing to hold.
	if (visualVersionId({}, dataset) === startVersionId) return
	// Among the versions it holds without a list: the pick alone.
	if (visualVersionIds({}, dataset).includes(startVersionId)) {
		set(previewVersionIdAtom, startVersionId)
		return
	}
	addDataVersionsToVisual(get, set, [startVersionId], startVersionId)
}

export const VisualLoaderForNew = () => {
	const reset = useResetVisual()
	const applyTemplate = useApplyTemplate()
	const navigate = useNavigate()
	// Optional search params: `/editor/new?datasetId=<id>` preserves a dataset
	// binding across the route change (used by the Header's "With this data
	// set" flow); `?folderId=<id>` and `?name=…` are the destination folder
	// and name the same menu asked for; `?templateId=<id>` starts the draft
	// from a template (pending until a data set binds); `?versionId=<id>`
	// (with `datasetId`) is the version of that data set the draft starts on
	// (the Data tab's preview). After reset clears state, we re-apply them —
	// before React renders, so the undo baseline includes them.
	const { datasetId, versionId, folderId, name, templateId } = useSearch({
		from: "/editor/new",
	})
	const setDatasetId = useSetAtom(currentDatasetIdAtom)
	const setFolderId = useSetAtom(newVisualFolderIdAtom)
	const setName = useSetAtom(currentVisualNameAtom)
	// A template id can only be resolved once the visuals list has landed
	// (server mode fills it asynchronously); subscribing also mounts it.
	const hydrated = useAtomValue(visualsHydratedAtom)
	const waitForVisuals = Boolean(templateId) && !hydrated
	// A start version is judged against the data set's versions, which the
	// index must hold first (subscribing also mounts it).
	const indexReady = useAtomValue(datasetIndexReadyAtom)
	const waitForIndex = Boolean(datasetId && versionId) && !indexReady
	// The snap: load the body, then bind in ONE synchronous callback so the
	// undo baseline is the post-snap draft. `isCancelled` is read after the
	// await so an unmounted loader never binds into the next route's draft.
	// With a start version the template is matched to THAT version's columns
	// and the draft is put on it in the same call.
	const bindTemplateDataset = useAtomCallback(
		useCallback(
			async (
				get,
				set,
				id: string,
				startVersionId: string | undefined,
				isCancelled: () => boolean
			) => {
				// A failed load binds without a body: no snap, the plain bind.
				const body = await getDatasetBody(get, id).catch(() => null)
				if (isCancelled()) return
				bindDatasetToDraft(get, set, id, body, startVersionId ?? null)
				// After the bind, which starts the draft over with no list.
				if (startVersionId) startDraftOnVersion(get, set, id, startVersionId)
			},
			[]
		)
	)
	const startOnVersion = useAtomCallback(
		useCallback(
			(get, set, boundId: string, startVersionId: string) =>
				startDraftOnVersion(get, set, boundId, startVersionId),
			[]
		)
	)
	useEffect(() => {
		if (waitForVisuals || waitForIndex) return
		let cancelled = false
		;(async () => {
			await reset()
			if (cancelled) return
			if (templateId) {
				if (!applyTemplate(templateId)) {
					await navigate({ to: "/", replace: true })
					return
				}
			} else if (datasetId) setDatasetId(datasetId)
			// After applyTemplate, which resets the destination folder.
			if (folderId) setFolderId(folderId)
			if (name) setName(name.trim())
			if (templateId && datasetId)
				await bindTemplateDataset(datasetId, versionId, () => cancelled)
			else if (datasetId && versionId) startOnVersion(datasetId, versionId)
		})()
		return () => {
			cancelled = true
		}
	}, [
		waitForVisuals,
		waitForIndex,
		reset,
		applyTemplate,
		bindTemplateDataset,
		startOnVersion,
		navigate,
		templateId,
		datasetId,
		versionId,
		folderId,
		name,
		setDatasetId,
		setFolderId,
		setName,
	])
	return <EditorLayout />
}

export const VisualLoaderForExisting = () => {
	const { visualId } = useParams({ from: "/editor/$visualId" })
	const load = useLoadVisual()
	const refresh = useRefreshStoredVisual()
	const navigate = useNavigate()
	// Server mode fills the visuals list asynchronously; until it lands, the
	// list is empty and says nothing about whether `visualId` exists. Deciding
	// "not found" off that pre-hydration read sent every cold deep link to the
	// library. Subscribing here is also what mounts the visuals atom and
	// starts the fetch on a direct /editor/$visualId load.
	const hydrated = useAtomValue(visualsHydratedAtom)
	// A template is never edited in place: its id opens a NEW draft from it.
	const readIsTemplate = useAtomCallback(
		useCallback(
			(get, _set, id: string): boolean => {
				const v = get(visualsAtom).find((x) => x.id === id)
				return v ? isTemplate(v) : false
			},
			[]
		)
	)

	useEffect(() => {
		if (!hydrated) return
		let cancelled = false
		;(async () => {
			if (readIsTemplate(visualId)) {
				await navigate({
					to: "/editor/new",
					search: { templateId: visualId },
					replace: true,
				})
				return
			}
			// Open from the store's latest copy (server mode), not from a
			// list that may have been loaded long before the chart was last
			// edited elsewhere.
			await refresh(visualId)
			if (cancelled) return
			const ok = await load(visualId)
			if (!cancelled && !ok) {
				await navigate({ to: "/" })
			}
		})()
		return () => {
			cancelled = true
		}
	}, [hydrated, visualId, load, refresh, navigate, readIsTemplate])

	return <EditorLayout />
}
