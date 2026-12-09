import { atom, type Getter, type Setter } from "jotai"
import { useAtomCallback } from "jotai/utils"
import { useCallback } from "react"
import { deepEqual } from "../../../lib/deepEqual"
import { getStorageAdapter } from "../lib/storage/registry"
import { knownFacetPanels, resolveFacetPanels } from "../lib/resolveFacetPanels"
import { structureVisualKeys } from "../lib/savedKeyStructure"
import { UNTITLED_VISUAL_NAME } from "../lib/nameUniqueness"
import { currentDatasetViewAtom } from "./useCurrentDatasetView"
import { captureThumbnail } from "../lib/captureThumbnail"
import { DEFAULT_FACET_CONFIG } from "../lib/channelConfig"
import { foldFlowNodeTitles } from "../lib/foldFlowNodeTitles"
import type { Visual } from "../lib/types"
import {
	hydrateVisual,
	newVisualDraft,
	newVisualId,
	type VisualDraft,
} from "../lib/visualDefaults"
import { isTemplate, isTrashed } from "../lib/visualTrash"
import { getCurrentUser } from "../../../lib/currentUser"
import { editorHistoryEpochAtom } from "./editorHistory"

import {
	adoptStoredVisualAtom,
	currentAccessibilityConfigAtom,
	currentAnnotationsAtom,
	currentCaptionConfigAtom,
	currentChannelConfigsAtom,
	currentDataTableConfigAtom,
	currentDataLabelsConfigAtom,
	currentDataLabelsEncodingsAtom,
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentDrawnVersionIdAtom,
	foldersAtom,
	newVisualFolderIdAtom,
	currentDerivedVariablesAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldLevelOrderSpecsAtom,
	currentFieldOrderAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentLegendConfigAtom,
	currentMapConfigAtom,
	currentReshapeConfigAtom,
	currentTemplateIdAtom,
	currentThemeIdAtom,
	currentTooltipConfigAtom,
	currentVisualIdAtom,
	currentVisualNameAtom,
	previewVersionIdAtom,
	saveStatusAtom,
	templateRebindNoticeAtom,
	themeAtom,
	themesAtom,
	userDefaultThemeIdAtom,
	visualsAtom,
} from "./atoms"

/** The editor draft as the visual row a save writes, minus the save-time
 * bookkeeping (id, timestamps, thumbnail, saver). `folderId` and
 * `createdAtVersionId` already follow the save's rules for the row the
 * draft would update (`currentVisualIdAtom`). Shared by `useSaveVisual` and
 * the template builder (`useSaveTemplate`), so both read the identical
 * draft. */
export type DraftVisual = Omit<
	Visual,
	"id" | "createdAt" | "updatedAt" | "thumbnail" | "thumbnailAt" | "updatedBy"
>

export const assembleDraftVisual = (get: Getter): DraftVisual => {
	const visuals = get(visualsAtom)
	const currentId = get(currentVisualIdAtom)
	const datasetId = get(currentDatasetIdAtom)
	const annotationsConfig = get(currentAnnotationsAtom)
	const reshapeConfig = get(currentReshapeConfigAtom)
	const derivedVariablesConfig = get(currentDerivedVariablesAtom)
	const fieldOrder = get(currentFieldOrderAtom)
	const templateId = get(currentTemplateIdAtom)
	// The visual's own list of its data versions and the entry it draws —
	// sparse: a visual with no list (or no pick) saves none.
	const dataVersionIds = get(currentDataVersionIdsAtom)
	const dataVersionId = get(previewVersionIdAtom)
	const existing = currentId
		? visuals.find((v) => v.id === currentId)
		: undefined

	// Stamp `createdAtVersionId` once at first save with the version the
	// visual draws (its own list's — never the data set's latest, which may
	// belong to another visual; a visual that holds nothing stamps none).
	// Preserved across subsequent
	// saves so it always reflects the data shape the visual was authored
	// against, even after the dataset advances to newer versions — but
	// only while the visual stays on that data set. A visual rebound to
	// another data set has fresh version ids to draw from (changes to the
	// data no longer fork a copy and rebind, but data sets forked that
	// way — and visuals saved across the rebind — remain); carrying the
	// old pin across left it naming a version the new data set never had,
	// and an export of such a visual was refused on import. On a rebind,
	// stamp afresh against the new data set.
	const boundDatasetId = datasetId ?? null
	const createdAtVersionId =
		(existing && existing.datasetId === boundDatasetId
			? existing.createdAtVersionId
			: null) ??
		(datasetId ? get(currentDrawnVersionIdAtom) : null)

	return {
		name: get(currentVisualNameAtom).trim() || UNTITLED_VISUAL_NAME,
		// A new visual files where the header's destination pick said (a
		// folder deleted since the pick falls back to the root rather than
		// saving a dangling id); after that the library owns the folder.
		folderId: existing
			? (existing.folderId ?? null)
			: resolveNewVisualFolder(get(newVisualFolderIdAtom), get(foldersAtom)),
		datasetId: datasetId ?? null,
		createdAtVersionId,
		...(dataVersionIds && dataVersionIds.length > 0
			? { dataVersionIds: [...dataVersionIds] }
			: {}),
		...(dataVersionId ? { dataVersionId } : {}),
		fieldTypeOverrides: { ...get(currentFieldOverridesAtom) },
		encodings: { ...get(currentEncodingsAtom) },
		channelConfigs: { ...get(currentChannelConfigsAtom) },
		labelsConfig: { ...get(currentLabelsAtom) },
		legendConfig: { ...get(currentLegendConfigAtom) },
		tooltipConfig: { ...get(currentTooltipConfigAtom) },
		dataLabelsEncodings: { ...get(currentDataLabelsEncodingsAtom) },
		dataLabelsConfig: { ...get(currentDataLabelsConfigAtom) },
		themeId: get(currentThemeIdAtom) ?? undefined,
		fieldLevelOrders: { ...get(currentFieldLevelOrdersAtom) },
		fieldLevelOrderSpecs: { ...get(currentFieldLevelOrderSpecsAtom) },
		...(fieldOrder.length > 0 ? { fieldOrder: [...fieldOrder] } : {}),
		annotationsConfig: {
			rectangles: [...annotationsConfig.rectangles],
			circles: [...(annotationsConfig.circles ?? [])],
			lineSegments: [...(annotationsConfig.lineSegments ?? [])],
			texts: [...(annotationsConfig.texts ?? [])],
			images: [...(annotationsConfig.images ?? [])],
		},
		captionConfig: { ...get(currentCaptionConfigAtom) },
		dataTableConfig: { ...get(currentDataTableConfigAtom) },
		accessibilityConfig: { ...get(currentAccessibilityConfigAtom) },
		mapConfig: { ...get(currentMapConfigAtom) },
		reshapeConfig: {
			...reshapeConfig,
			idFields: [...reshapeConfig.idFields],
			meltFields: [...reshapeConfig.meltFields],
			...(reshapeConfig.extraGroups
				? {
						extraGroups: reshapeConfig.extraGroups.map((g) => ({
							...g,
							meltFields: [...g.meltFields],
						})),
					}
				: {}),
		},
		derivedVariablesConfig: {
			variables: derivedVariablesConfig.variables.map((v) => ({ ...v })),
		},
		// The template this visual was started from — what "Update
		// template" offers. Sparse: absent when there is none.
		...(templateId ? { templateId } : {}),
	}
}

/** The part of a draft autosave compares: everything the editor edits.
 * `folderId` and `createdAtVersionId` are left out — `assembleDraftVisual`
 * copies them from the stored row (or the data set index, which can land
 * after the draft), so they move without any edit in the editor. */
type ComparableDraft = Omit<DraftVisual, "folderId" | "createdAtVersionId">

const comparableDraft = ({
	folderId: _folderId,
	createdAtVersionId: _createdAtVersionId,
	...rest
}: DraftVisual): ComparableDraft => rest

/** Per visual id, the draft as it was last LOADED into the editor or last
 * SUCCESSFULLY saved — what autosave compares the live draft against, so
 * only a real change writes (`draftDiffersFromSaved`). A save advances it
 * only once the write has landed: a failed save leaves the old record, so
 * the same draft still reads as unsaved and saves again later. In-memory
 * only; the editor is the one writer. */
export const savedDraftsAtom = atom<ReadonlyMap<string, ComparableDraft>>(
	new Map()
)

const recordSavedDraft = (set: Setter, id: string, draft: DraftVisual): void => {
	set(savedDraftsAtom, (prev) => new Map(prev).set(id, comparableDraft(draft)))
}

/** Whether the editor's draft differs from what `visualId` last loaded or
 * successfully saved. Structural (`deepEqual`), so a change put back — by
 * hand or by undo — compares equal again. No record (a visual whose first
 * save hasn't landed) reads as changed: never skip a save on a guess. */
export const draftDiffersFromSaved = (get: Getter, visualId: string): boolean => {
	const saved = get(savedDraftsAtom).get(visualId)
	if (!saved) return true
	return !deepEqual(comparableDraft(assembleDraftVisual(get)), saved)
}

/** Per visual id, the save of it that started last. A save overtaken by a
 * later save of the same visual while it captured its picture does not
 * write: the later one read the newer draft (autosave's flush on leaving
 * writes at once, mid-capture of the save before it), and writing the older
 * row after it would put the change back out. In-memory; compared by
 * identity. */
const latestSaveAtom = atom<ReadonlyMap<string, symbol>>(new Map())

export type SaveVisualOptions = {
	/** The editor is being left (autosave's flush on a route change, an
	 *  unmount or `pagehide`): write the row at once, with no thumbnail
	 *  capture — the chart is leaving the screen, and the capture's await
	 *  would let the next page reset or re-hydrate the draft atoms first —
	 *  and leave the save status to the caller. The stored picture keeps its
	 *  old stamp, so the library sees it as stale and re-renders it
	 *  off-screen. */
	leaving?: boolean
}

/**
 * Save the editor's current state as a Visual. Creates a new visual if there
 * is no current visualId; otherwise updates the matching entry in place.
 * Resolves with the visual id once the write has settled. A write that
 * lands records the draft it wrote as saved (`savedDraftsAtom`); one that
 * fails is logged and NOT recorded — the in-memory list keeps the edit and
 * the next change saves it again — and still resolves, as before.
 */
export const useSaveVisual = () => {
	return useAtomCallback(
		useCallback(async (get, set, opts: SaveVisualOptions = {}): Promise<string> => {
			const visuals = get(visualsAtom)
			const currentId = get(currentVisualIdAtom)
			// Read the whole draft BEFORE the thumbnail await, so the row
			// is the state the save was asked for.
			const draft = assembleDraftVisual(get)
			// Which draft that was: loading another visual, or starting a
			// new one, bumps the epoch.
			const epoch = get(editorHistoryEpochAtom)
			const token = Symbol("save")
			if (currentId !== null) {
				set(latestSaveAtom, (prev) => new Map(prev).set(currentId, token))
			}

			const now = Date.now()
			const user = getCurrentUser()

			const existing = currentId
				? visuals.find((v) => v.id === currentId)
				: undefined

			// Preserve the previously saved thumbnail when capture returns null —
			// autosave can fire while the chart SVG isn't in the DOM (mid-render,
			// transient state) and we don't want a failed capture to wipe a good
			// thumbnail.
			const captured = opts.leaving ? null : await captureThumbnail()
			// Overtaken by a later save of this visual (`latestSaveAtom`).
			if (currentId !== null && get(latestSaveAtom).get(currentId) !== token) {
				set(saveStatusAtom, "idle")
				return currentId
			}
			const thumbnail = captured ?? existing?.thumbnail ?? null
			// The stamp moves only with a real capture: a preserved-old thumbnail
			// keeps its old stamp, which is what lets the library spot it as
			// stale (stamp < updatedAt) and re-render it offscreen.
			const thumbnailAt = captured ? now : existing?.thumbnailAt

			const id = existing?.id ?? newVisualId()

			const visual: Visual = {
				id,
				...draft,
				thumbnail,
				thumbnailAt,
				createdAt: existing?.createdAt ?? now,
				updatedAt: now,
				// The saver, when the server names one (it re-stamps this from the
				// request anyway). Without a user the saver is unknown, so a
				// previous saver's name is dropped rather than left on a save it
				// didn't make.
				...(user ? { updatedBy: user } : {}),
			}

			// Saved keys are structured, never joined (`lib/savedKeyStructure`):
			// the draft may still hold the joined shape a draft slice restored
			// from an older build carried, so the stored copy is rewritten here
			// — same reference when the draft is already structured. The
			// rendered panels let a pre-pair grid key be resolved against the
			// data, which a storage migration can't; without the data set
			// loaded only the certain readings are taken.
			const view = get(currentDatasetViewAtom)
			const panels = knownFacetPanels(
				resolveFacetPanels(
					view,
					draft.encodings,
					draft.fieldLevelOrders ?? {},
					draft.fieldTypeOverrides,
					draft.channelConfigs.facet ?? DEFAULT_FACET_CONFIG
				)
			)
			const saved = foldFlowNodeTitles(structureVisualKeys(visual, panels))

			const nextVisuals = existing
				? visuals.map((v) => (v.id === id ? saved : v))
				: [saved, ...visuals]

			const written = set(visualsAtom, nextVisuals)
			// Name the row in the editor only while the editor still holds
			// the draft this save read. A visual opened, or a new one started,
			// while the picture was captured keeps its own identity:
			// relabelled with this id, its next autosave would overwrite
			// this visual with that other draft.
			if (get(editorHistoryEpochAtom) === epoch && get(currentVisualIdAtom) === currentId) {
				set(currentVisualIdAtom, id)
			}
			try {
				await written
				recordSavedDraft(set, id, draft)
			} catch (error) {
				// eslint-disable-next-line no-console
				console.error("[vis-components] saving the visualization failed:", error)
			}
			if (!opts.leaving) set(saveStatusAtom, "idle")
			return id
		}, [])
	)
}

/**
 * Load a visual into the current editor atoms. Called when navigating to
 * /editor/$visualId or when opening a visual from the library page.
 * Template rows are refused like trashed ones (the route redirects them to
 * `/editor/new?templateId=…`, which starts a NEW visual from the template).
 */
export const useLoadVisual = () => {
	return useAtomCallback(
		useCallback(async (get, set, visualId: string) => {
			const visuals = get(visualsAtom)
			const stored = visuals.find((v) => v.id === visualId)
			// A trashed visual reads as "not found": the editor bounces to the
			// library and the in-app embed shows its missing state. Restore it
			// from the Trash to open it again.
			if (!stored || isTrashed(stored) || isTemplate(stored)) return false
			// The template-snap banner belongs to the draft it describes:
			// opening a DIFFERENT visual drops it, but the autosave redirect
			// (`/editor/new` → `/editor/$id`, same id) keeps it on screen.
			if (get(currentVisualIdAtom) !== stored.id) {
				set(templateRebindNoticeAtom, null)
			}
			hydrateDraftFromVisual(get, set, stored)
			// What was just opened is what's stored: autosave writes only
			// once the draft moves away from it.
			recordSavedDraft(set, stored.id, assembleDraftVisual(get))
			return true
		}, [])
	)
}

/**
 * Before opening an existing visual: swap the in-memory row for the
 * store's latest copy (`StorageContentAdapter.refreshVisual` — server mode
 * reads `GET /api/visuals/:id`; browser-local has nothing fresher), so a
 * chart edited elsewhere since this session's list load opens as it is now.
 * The swap writes nothing (`adoptStoredVisualAtom`). Never rejects: any
 * failure leaves the in-memory copy to open.
 */
export const useRefreshStoredVisual = () => {
	return useAtomCallback(
		useCallback(async (get, set, visualId: string): Promise<void> => {
			const adapter = getStorageAdapter()
			if (!adapter.refreshVisual) return
			const local = get(visualsAtom).find((v) => v.id === visualId)
			if (!local) return
			const fresh = await adapter.refreshVisual(local).catch(() => local)
			if (fresh === local) return
			set(adoptStoredVisualAtom, { replaces: local, visual: fresh })
		}, [])
	)
}

/** Fan a draft's design slices into their editor atoms. */
const setDraftSlices = (set: Setter, draft: VisualDraft): void => {
	set(currentEncodingsAtom, draft.encodings)
	set(currentFieldOverridesAtom, draft.fieldTypeOverrides)
	set(currentChannelConfigsAtom, draft.channelConfigs)
	set(currentLabelsAtom, draft.labelsConfig)
	set(currentLegendConfigAtom, draft.legendConfig)
	set(currentTooltipConfigAtom, draft.tooltipConfig)
	set(currentDataLabelsEncodingsAtom, draft.dataLabelsEncodings)
	set(currentDataLabelsConfigAtom, draft.dataLabelsConfig)
	set(currentFieldLevelOrdersAtom, draft.fieldLevelOrders)
	set(currentFieldLevelOrderSpecsAtom, draft.fieldLevelOrderSpecs)
	set(currentFieldOrderAtom, draft.fieldOrder)
	set(currentAnnotationsAtom, draft.annotationsConfig)
	set(currentCaptionConfigAtom, draft.captionConfig)
	set(currentDataTableConfigAtom, draft.dataTableConfig)
	set(currentAccessibilityConfigAtom, draft.accessibilityConfig)
	set(currentMapConfigAtom, draft.mapConfig)
	set(currentReshapeConfigAtom, draft.reshapeConfig)
	set(currentDerivedVariablesAtom, draft.derivedVariablesConfig)
}

/** Write a stored visual row into every editor draft atom: the default
 * merges and migrations an older row needs, its dataset binding, and its
 * template link. Bumps the undo epoch when the visual id changes. The
 * shared body of `useLoadVisual` and `applyTemplateToDraft`. */
export const hydrateDraftFromVisual = (
	get: Getter,
	set: Setter,
	stored: Visual
): void => {
	// Accept the joined-key shape a tab on an older build may still write
	// back (chart saves aren't version-checked): structure it on the way
	// in, so the editor and embed read one shape and the next save
	// persists it (`lib/savedKeyStructure`). A flow chart's retired
	// Node-titles styling folds into Data Labels the same way
	// (`lib/foldFlowNodeTitles`).
	const visual = foldFlowNodeTitles(structureVisualKeys(stored))
	// Opening a DIFFERENT visual restarts the undo stack. Re-loading the
	// same id (the route remount after autosave created a new visual)
	// keeps it, so the first edits of a new visual stay undoable.
	if (get(currentVisualIdAtom) !== visual.id) {
		set(editorHistoryEpochAtom, (n) => n + 1)
	}
	set(currentVisualIdAtom, visual.id)
	set(currentVisualNameAtom, visual.name)
	set(currentDatasetIdAtom, visual.datasetId)
	// Mirror the stored folder so a pick made for an earlier /editor/new
	// can't linger; saves of an existing visual don't read it anyway.
	set(newVisualFolderIdAtom, visual.folderId ?? null)
	// The visual's own list of data versions and the entry it draws
	// (`lib/visualDataVersions.ts`); absent → none, so a prior visual's
	// never linger.
	set(
		currentDataVersionIdsAtom,
		visual.dataVersionIds && visual.dataVersionIds.length > 0
			? [...visual.dataVersionIds]
			: null
	)
	set(previewVersionIdAtom, visual.dataVersionId ?? null)
	setDraftSlices(set, hydrateVisual(visual))
	// Theme tracking: if the visual was saved with a themeId, mirror it
	// into the editor atom so the sidebar's Theme dropdown highlights
	// the correct entry. Older visuals without a themeId leave the atom
	// at `null` (the dropdown shows no current selection).
	set(currentThemeIdAtom, visual.themeId ?? null)
	// The template this visual came from (in-memory, never persisted as a
	// draft key — the row carries it). Absent → no link, so a prior
	// visual's link never lingers.
	set(currentTemplateIdAtom, visual.templateId ?? null)
}

/**
 * Start the editor's draft over as a new, unsaved visual with no data set,
 * so prior visual state doesn't leak in. THE reset: `useResetVisual` runs it
 * on the way to /editor/new, and `usePurgeVisuals` runs it when the visual
 * the draft belongs to is deleted for good.
 */
export const resetEditorDraft = (get: Getter, set: Setter): void => {
	const userDefaultThemeId = get(userDefaultThemeIdAtom)
	// Seed editor state from the theme the user has flagged as default in
	// the multi-theme `themesAtom`, not the legacy single-theme `themeAtom`
	// (which still holds the old system defaults and never moves when the
	// user imports / stars a custom theme). Fall back to `themeAtom` only
	// when the default theme can't be resolved — e.g., the saved id points
	// at a theme that was deleted.
	const themes = get(themesAtom)
	const legacyTheme = get(themeAtom)
	const defaultTheme =
	themes.find((t) => t.id === userDefaultThemeId) ?? legacyTheme
	// A fresh visual starts with a fresh undo stack.
	set(editorHistoryEpochAtom, (n) => n + 1)
	set(currentVisualIdAtom, null)
	set(currentVisualNameAtom, UNTITLED_VISUAL_NAME)
	setDraftSlices(set, newVisualDraft(defaultTheme))
	set(currentThemeIdAtom, userDefaultThemeId)
	set(currentDataVersionIdsAtom, null)
	set(previewVersionIdAtom, null)
	// A fresh draft holds no data set: the library's "New visualization"
	// link must land on a truly fresh editor (any post-upload flow sets
	// `currentDatasetIdAtom` again via `useCreateNewDataset`), and a purged
	// visual's draft must not keep its data set looking used.
	set(currentDatasetIdAtom, null)
	// Root unless VisualLoaderForNew re-applies a `?folderId=…` pick.
	set(newVisualFolderIdAtom, null)
	// A fresh visual has no template link and nothing to report.
	set(currentTemplateIdAtom, null)
	set(templateRebindNoticeAtom, null)
}

/**
 * Reset editor state for a new, unsaved visual ({@link resetEditorDraft}).
 * Called when navigating to /editor/new.
 */
export const useResetVisual = () => {
	return useAtomCallback(
		useCallback(async (get, set) => {
			resetEditorDraft(get, set)
		}, [])
	)
}

/** Start a NEW, unsaved draft from a template row: its design goes into
 * the draft atoms, but no visual id (the first save mints one), no data set
 * (attaching one snaps the encodings — `bindDatasetToDraft`), and
 * `currentTemplateIdAtom` names the template, which is what makes the draft
 * "pending". The destination folder starts at the root (the template's own
 * folder is not where the new visual goes); `VisualLoaderForNew` re-applies
 * a `?folderId=` / `?name=` pick afterwards. Restarts the undo stack. */
export const applyTemplateToDraft = (
	get: Getter,
	set: Setter,
	template: Visual
): void => {
	hydrateDraftFromVisual(get, set, {
		...template,
		datasetId: null,
		// A written description is prose about the chart the template was
		// saved from. Templates saved since leave it automatic
		// (`buildTemplateBody`); one saved before may still carry it, so it
		// is dropped here, where the template becomes a new chart.
		...(template.accessibilityConfig
			? { accessibilityConfig: { ...template.accessibilityConfig, description: null } }
			: {}),
	})
	set(currentVisualIdAtom, null)
	set(currentTemplateIdAtom, template.id)
	set(currentDatasetIdAtom, null)
	set(currentDataVersionIdsAtom, null)
	set(previewVersionIdAtom, null)
	set(newVisualFolderIdAtom, null)
	set(templateRebindNoticeAtom, null)
	// A fresh draft starts a fresh undo stack, like New and Open do.
	set(editorHistoryEpochAtom, (n) => n + 1)
}

/** Hook form of {@link applyTemplateToDraft}, by template id. Returns false
 * (and changes nothing) when the id isn't a live template. */
export const useApplyTemplate = () => {
	return useAtomCallback(
		useCallback((get, set, templateId: string): boolean => {
			const template = get(visualsAtom).find((v) => v.id === templateId)
			if (!template || !isTemplate(template) || isTrashed(template))
				return false
			applyTemplateToDraft(get, set, template)
			return true
		}, [])
	)
}

/** The folder a first save files under: the picked one if it still exists,
 *  else the root. Exported for tests. */
export const resolveNewVisualFolder = (
	picked: string | null,
	folders: readonly { id: string }[]
): string | null =>
	picked !== null && folders.some((f) => f.id === picked) ? picked : null
