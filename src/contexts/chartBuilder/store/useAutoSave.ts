import { announceUsage } from "../../../lib/usageEvents"
import { useCallback, useEffect, useRef } from "react"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { useAtomValue, useSetAtom, useStore } from "jotai"
import {
	currentAccessibilityConfigAtom,
	currentAnnotationsAtom,
	currentCaptionConfigAtom,
	currentDataTableConfigAtom,
	currentDataVersionIdsAtom,
	currentChannelConfigsAtom,
	currentDataLabelsConfigAtom,
	currentDataLabelsEncodingsAtom,
	currentDatasetIdAtom,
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
	currentTooltipConfigAtom,
	currentVisualIdAtom,
	currentVisualNameAtom,
	embedInstancesAtom,
	previewVersionIdAtom,
	republishOnSaveFor,
	republishOnSaveVisualsAtom,
	saveStatusAtom,
} from "./atoms"
import { publishedInstancesOf } from "../lib/embedInstances"
import { useRepublishVisual } from "./republishVisual"
import { draftDiffersFromSaved, savedDraftsAtom, useSaveVisual } from "./saveVisual"
import { useEffectiveGeographyLevel } from "./useEffectiveGeographyLevel"

const DEBOUNCE_MS = 800

/**
 * Debounced auto-save for the editor. Watches every piece of editor state and
 * persists to the current visual (creating one the first time if none exists).
 * When a new visual is created by auto-save, the router is updated so a page
 * refresh hydrates back to the correct `/editor/$visualId` route.
 *
 * Gated on `currentDatasetIdAtom` — we won't create empty visuals just because
 * the editor mounted.
 *
 * Only a REAL change saves. For an existing visual the draft is compared
 * (`draftDiffersFromSaved`) with what was last loaded into the editor or
 * last successfully saved: opening a chart writes nothing — the loader's
 * hydration lands after this hook's mount, so a "skip the first run" guard
 * alone took it for an edit — and a change put back before the debounce, or
 * undone, saves nothing. That record moves only when a save lands, and this
 * effect re-runs when it does: an undo made while a save was in flight
 * then compares against what that save wrote and saves the undone state,
 * and a draft whose save failed still reads as changed. A NEW visual (no
 * id yet) keeps create-on-first-change.
 *
 * "Republish on every save": once the save lands, a visual THIS user has
 * flagged on THIS browser (`republishOnSaveVisualsAtom`, device-local) and
 * that has at least one published pin goes through the shared republish
 * (every published pin, coalesced by `republishStateAtom`, so overlapping
 * saves can't stack publishes). Both are read through the store at save
 * time, not watched: a publish rewrites the instances, and watching them
 * here would save → publish → save forever. Its errors stay in
 * `republishStateAtom` — they never break the save.
 *
 * Leaving the editor FLUSHES a pending save instead of dropping it with the
 * timer: a route change (the location moves before the loader re-hydrates
 * or resets the draft — and `/editor/A` → `/editor/B` keeps this hook
 * mounted), an unmount, or `pagehide` (a reload re-hydrates `/editor/$id`
 * from the stored visual, so the persisted draft atoms don't carry an
 * unsaved change across it). The flush writes at once and synchronously
 * (`useSaveVisual`'s `leaving`: no picture capture, which would await while
 * the next page replaced the draft), only for an EXISTING visual whose
 * draft the editor still holds and only if it still differs from what was
 * saved. A new visual's first save stays on the timer: the flows that leave
 * a new draft either save it themselves or start a page that creates its
 * own, so creating one on the way out would duplicate it. A flush doesn't
 * republish (the publish reads fonts from the on-screen chart, gone or
 * another visual's by then), and a save landing after the editor was left
 * neither republishes nor navigates. Browser-local writes are synchronous,
 * so the `pagehide` flush lands; in server mode it only STARTS the PUT,
 * which the browser may cancel as the page unloads.
 */
export const useAutoSave = () => {
	const saveVisual = useSaveVisual()
	const navigate = useNavigate()
	const setStatus = useSetAtom(saveStatusAtom)
	const store = useStore()
	const republish = useRepublishVisual()
	// Current value in a ref so the geography level (a hook over the live
	// atoms) is read at save time without becoming a save trigger. Synced in
	// an effect, not during render; the read is 800 ms later anyway.
	const geographyLevel = useEffectiveGeographyLevel()
	const geographyLevelRef = useRef(geographyLevel)
	useEffect(() => {
		geographyLevelRef.current = geographyLevel
	}, [geographyLevel])

	const datasetId = useAtomValue(currentDatasetIdAtom)
	const visualId = useAtomValue(currentVisualIdAtom)
	const encodings = useAtomValue(currentEncodingsAtom)
	const configs = useAtomValue(currentChannelConfigsAtom)
	const labels = useAtomValue(currentLabelsAtom)
	const legend = useAtomValue(currentLegendConfigAtom)
	const tooltip = useAtomValue(currentTooltipConfigAtom)
	const dataLabelsEncodings = useAtomValue(currentDataLabelsEncodingsAtom)
	const dataLabelsConfig = useAtomValue(currentDataLabelsConfigAtom)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	// Level reorders (drag/arrows/"Order by" pins) live on their own atoms;
	// leaving them unwatched meant a pure reorder never saved, so embeds and
	// image exports (which render the SAVED visual) kept the old order.
	const fieldLevelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const fieldLevelOrderSpecs = useAtomValue(currentFieldLevelOrderSpecsAtom)
	const fieldOrder = useAtomValue(currentFieldOrderAtom)
	const name = useAtomValue(currentVisualNameAtom)
	const annotations = useAtomValue(currentAnnotationsAtom)
	const caption = useAtomValue(currentCaptionConfigAtom)
	const dataTable = useAtomValue(currentDataTableConfigAtom)
	const accessibility = useAtomValue(currentAccessibilityConfigAtom)
	const mapConfig = useAtomValue(currentMapConfigAtom)
	const reshapeConfig = useAtomValue(currentReshapeConfigAtom)
	const derivedVariablesConfig = useAtomValue(currentDerivedVariablesAtom)
	// The visual's own list of data versions and the entry it draws are
	// saved with it: unwatched, adding, removing or picking a version only
	// reached the saved visual on the next unrelated edit.
	const dataVersionIds = useAtomValue(currentDataVersionIdsAtom)
	const dataVersionId = useAtomValue(previewVersionIdAtom)

	// Re-run when a save lands (see above). The record itself is read
	// through the store at compare time.
	const savedDraft = useAtomValue(savedDraftsAtom).get(visualId ?? "")
	// Saves started here and not yet settled: a pending "saving" status is
	// only cleared by a no-change run when none is.
	const inFlightRef = useRef(0)
	// The debounced save not yet fired: the visual it is for (null = a new
	// visual's first save) and its timer. A dependency change clears the
	// timer and the next run replaces or drops this; leaving flushes it.
	const pendingRef = useRef<{
		visualId: string | null
		timer: ReturnType<typeof setTimeout>
	} | null>(null)
	// Bumped each time the editor is left (route change or unmount): a save
	// that lands after that doesn't navigate or republish.
	const visitRef = useRef(0)

	// Skip the very first effect run — that's just the initial state at
	// mount; nothing has changed.
	const hydratedRef = useRef(false)

	useEffect(() => {
		if (!hydratedRef.current) {
			hydratedRef.current = true
			return
		}
		pendingRef.current = null
		if (!datasetId) return
		if (visualId && !draftDiffersFromSaved(store.get, visualId)) {
			// Nothing to write — and a "saving" set by a run whose timer this
			// change cancelled must not linger.
			if (inFlightRef.current === 0) setStatus("idle")
			return
		}
		setStatus("saving")
		const timer = setTimeout(async () => {
			pendingRef.current = null
			const visit = visitRef.current
			const wasNew = !visualId
			// Re-checked at fire time: the record may have moved since.
			if (visualId && !draftDiffersFromSaved(store.get, visualId)) {
				if (inFlightRef.current === 0) setStatus("idle")
				return
			}
			inFlightRef.current += 1
			let id: string
			try {
				id = await saveVisual()
			} finally {
				inFlightRef.current -= 1
			}
			if (wasNew) {
				announceUsage({ name: "visual-created" })
				// A brand-new visual can't be published yet — nothing to
				// republish. And a user who left while this first save was out
				// is not pulled back to it.
				if (visitRef.current !== visit) return
				await navigate({ to: "/editor/$visualId", params: { visualId: id } })
				return
			}
			if (visitRef.current !== visit) return
			const live =
				republishOnSaveFor(store.get(republishOnSaveVisualsAtom), id) &&
				publishedInstancesOf(store.get(embedInstancesAtom), id).length > 0
			if (live) {
				void republish(id, {
					includeZctaTopology: geographyLevelRef.current === "zcta",
				})
			}
		}, DEBOUNCE_MS)
		pendingRef.current = { visualId, timer }
		// Clears the timer only: on an unmount the entry stays for the
		// leave flush below, whichever cleanup React runs first.
		return () => clearTimeout(timer)
	}, [
		datasetId,
		visualId,
		encodings,
		configs,
		labels,
		legend,
		tooltip,
		dataLabelsEncodings,
		dataLabelsConfig,
		overrides,
		fieldLevelOrders,
		fieldLevelOrderSpecs,
		fieldOrder,
		name,
		annotations,
		caption,
		dataTable,
		accessibility,
		mapConfig,
		reshapeConfig,
		derivedVariablesConfig,
		dataVersionIds,
		dataVersionId,
		savedDraft,
		saveVisual,
		navigate,
		setStatus,
		store,
		republish,
	])

	/** The editor is being left: write the pending change now (see the
	 *  header). `pageHide` also covers a save already out but still
	 *  capturing its picture, which an unloading page never finishes; the
	 *  flush overtakes it (`useSaveVisual`). */
	const leave = useCallback(
		(pageHide: boolean) => {
			if (!pageHide) visitRef.current += 1
			const pending = pendingRef.current
			pendingRef.current = null
			if (pending) clearTimeout(pending.timer)
			// The flush leaves the status alone, and nothing else will clear
			// a "saving" set for the timer just dropped.
			setStatus("idle")
			const id = store.get(currentVisualIdAtom)
			// Still the pending visual's draft in the editor: once another
			// visual's (or a fresh one) replaced it there is nothing left to
			// write, and writing would put that draft under the wrong id.
			const owed = pending ? pending.visualId === id : pageHide && inFlightRef.current > 0
			if (!owed || id === null || !store.get(currentDatasetIdAtom)) return
			if (!draftDiffersFromSaved(store.get, id)) return
			void saveVisual({ leaving: true })
		},
		[saveVisual, setStatus, store]
	)

	// Its cleanup runs on a route change and on unmount — before the loader
	// (a parent; its effects run after this one's, and after an await)
	// re-hydrates or resets the draft atoms.
	const pathname = useRouterState({ select: (s) => s.location.pathname })
	useEffect(() => () => leave(false), [pathname, leave])

	useEffect(() => {
		const onPageHide = () => leave(true)
		window.addEventListener("pagehide", onPageHide)
		return () => window.removeEventListener("pagehide", onPageHide)
	}, [leave])
}
