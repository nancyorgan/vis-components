/** Offering new data to the other visualizations on the same data set — the
 *  store side of `lib/dataOffer.ts`.
 *
 *  After a visual gets new data (a hand edit, a file), call
 *  {@link offerNewDataToOtherVisuals}: it works out which other visuals
 *  could take it and, when any can, puts the offer in {@link dataOfferAtom},
 *  which the editor's one `DataOfferModal` shows. Accepting
 *  ({@link acceptDataOffer}) changes each chosen visual's saved list and
 *  pick — `dataVersionIds` / `dataVersionId`, through the lib helpers; a
 *  visual that deliberately picked an older entry keeps that pick — and
 *  nothing else in it: not `updatedAt`, not `updatedBy` (a write that
 *  changes `updatedBy` is a save; this isn't one, like a folder move), not
 *  its thumbnail, and never its embed instances, so a published copy pinned
 *  to a version stays on it. */

import type { Getter, Setter } from "jotai"
import { atom } from "jotai"
import { useAtomCallback } from "jotai/utils"
import { useCallback } from "react"
import { stringifyJsonDangerous } from "../../../lib/json"
import { withFreshContentHash } from "../lib/datasetDedupe"
import type { DatasetLike } from "../lib/datasetMeta"
import {
	dataOfferRows,
	planDataOffer,
	type DataOfferKind,
	type DataOfferRow,
	type OfferPlan,
} from "../lib/dataOffer"
import { resolveDatasetView } from "../lib/resolveDatasetVersion"
import type { Dataset, DatasetVersion, FieldType } from "../lib/types"
import { normalizeVersionFields, withNextFields } from "../lib/versionFields"
import { runReplayStep } from "../lib/versionReplay"
import {
	addVisualVersionIds,
	withVisualVersionSelection,
} from "../lib/visualDataVersions"
import { isTemplate } from "../lib/visualTrash"

import {
	currentVisualIdAtom,
	datasetIndexAtom,
	embedInstancesAtom,
	foldersAtom,
	getDatasetBody,
	liveVisualsAtom,
	loadedDatasetsAtom,
	mutateDatasetBodyAtom,
	visualsAtom,
} from "./atoms"
import { newDatasetVersionId } from "./useCreateNewDataset"

/** What a caller passes after adding data to the open visual. */
export type DataOfferRequest = {
	datasetId: string
	/** The NEW BASE data: for a file (upload, paste, a version taken from
	 *  the data library) the raw imported version — NOT the tip a replay of
	 *  the open visual's own reshape / derived variables made over it; for a
	 *  hand edit, the hand-edited version (not a filtered one on top). */
	versionId: string
	kind: DataOfferKind
	/** Optional: the version the open visual drew before the change, so an
	 *  offered visual drawing the same one reads "on the version this one
	 *  showed before". */
	fromVersionId?: string | null
}

/** The offer on screen: the request, the data set's name, and one row per
 *  visual that could take the new data. */
export type DataOffer = DataOfferRequest & {
	datasetName: string
	rows: DataOfferRow[]
}

/** The offer `DataOfferModal` shows; null = none. */
export const dataOfferAtom = atom<DataOffer | null>(null)

const datasetMetaOf = (get: Getter, id: string): DatasetLike | undefined =>
	get(datasetIndexAtom)[id] ?? get(loadedDatasetsAtom)[id]

/** After the open visual got new data: offer it to every other visual on the
 *  data set that could take it (`dataOfferRows`). Shows the offer and
 *  returns how many visuals it names; shows nothing and returns 0 when none
 *  can (or the data set isn't known). Never changes any visual — only
 *  accepting does. Never call it after a reshape or a derived variable:
 *  those are not offered. */
export const offerNewDataToOtherVisuals = (
	get: Getter,
	set: Setter,
	request: DataOfferRequest
): number => {
	const dataset = datasetMetaOf(get, request.datasetId)
	const index = get(datasetIndexAtom)
	const rows = dataset
		? dataOfferRows({
				dataset,
				versionId: request.versionId,
				kind: request.kind,
				fromVersionId: request.fromVersionId ?? null,
				visuals: get(liveVisualsAtom),
				excludeVisualId: get(currentVisualIdAtom),
				folders: get(foldersAtom),
				embedInstances: get(embedInstancesAtom),
				datasetName: (id) => index[id]?.name,
			})
		: []
	if (!dataset || rows.length === 0) {
		set(dataOfferAtom, null)
		return 0
	}
	set(dataOfferAtom, { ...request, datasetName: dataset.name, rows })
	return rows.length
}

/** Hook form of {@link offerNewDataToOtherVisuals}: `offer(request)`. */
export const useOfferNewDataToOtherVisuals = () =>
	useAtomCallback(
		useCallback(
			(get, set, request: DataOfferRequest): number =>
				offerNewDataToOtherVisuals(get, set, request),
			[]
		)
	)

export type AcceptDataOfferResult =
	| {
			ok: true
			/** The visuals that now hold the new data — and draw it, but for
			 *  one that keeps an older pick. A chosen visual that can no
			 *  longer take it (it changed meanwhile) is left out, untouched. */
			updatedVisualIds: string[]
	  }
	| { ok: false; error: string }

/** In-memory key of a replay: the steps re-done and the type overrides they
 *  run with. Two visuals with the same key (duplicates of each other) share
 *  one set of replayed versions. Never persisted. */
const replayKey = (plan: OfferPlan, overrides: Record<string, FieldType>): string =>
	stringifyJsonDangerous([
		plan.replay.map((s) => s.id),
		Object.entries(overrides).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
	])

/** Give each chosen visual the new data: every visual in `visualIds` that
 *  can still take it (re-planned against the data set and the visuals as
 *  they are now) gets the new version on its list — preceded, when its
 *  chain has a reshape or derived variables after the new data's own
 *  steps, by those steps re-done over the new data, one scoped version per
 *  step (`editedFrom` the previous), its type overrides feeding the cell
 *  conversions as when it first saved them — and draws the last. A visual
 *  that deliberately picked an older entry (`OfferPlan.keepsPick`) gets
 *  the same entries on its list but keeps drawing the entry it picked:
 *  its `dataVersionId` stays as it was. The visual's saved record changes
 *  in `dataVersionIds` / `dataVersionId` only. The open visual and visuals
 *  not chosen are never touched. */
export const acceptDataOffer = async (
	get: Getter,
	set: Setter,
	request: DataOfferRequest,
	visualIds: readonly string[]
): Promise<AcceptDataOfferResult> => {
	const { datasetId, versionId } = request
	const chosen = new Set(visualIds)
	const exclude = get(currentVisualIdAtom)
	const candidates = get(liveVisualsAtom).filter(
		(v) =>
			chosen.has(v.id) &&
			v.id !== exclude &&
			v.datasetId === datasetId &&
			!isTemplate(v)
	)
	if (candidates.length === 0) return { ok: true, updatedVisualIds: [] }

	let body: Dataset | null
	try {
		body = await getDatasetBody(get, datasetId)
	} catch {
		body = null
	}
	if (!body)
		return {
			ok: false,
			error:
				"Couldn't load the data set to update the other visualizations. Check your connection and try again.",
		}
	const plans = new Map<string, OfferPlan>()
	for (const visual of candidates) {
		const plan = planDataOffer(body, versionId, visual)
		if (plan) plans.set(visual.id, plan)
	}
	if (plans.size === 0) return { ok: true, updatedVisualIds: [] }

	// Each visual's new entries, the new data first.
	const added = new Map<string, string[]>()
	const needsReplay = [...plans.values()].some((p) => p.replay.length > 0)
	if (!needsReplay) {
		for (const id of plans.keys()) added.set(id, [versionId])
	} else {
		let applied: boolean
		// The ids of the versions each replay makes, by replay and step. The
		// change below can run again on a newer copy of the data set (see
		// `DatasetMutation`), and the visuals are handed these ids after its
		// first run, so every run must make the same ones.
		const replayIds = new Map<string, string[]>()
		try {
			applied = await set(mutateDatasetBodyAtom, datasetId, (d) => {
				added.clear()
				const now = Date.now()
				let made = 0
				let ds: Dataset = d
				const shared = new Map<string, string[]>()
				for (const visual of candidates) {
					const plan = plans.get(visual.id)
					if (!plan) continue
					if (plan.replay.length === 0) {
						added.set(visual.id, [versionId])
						continue
					}
					const overrides = visual.fieldTypeOverrides ?? {}
					const key = replayKey(plan, overrides)
					const reuse = shared.get(key)
					if (reuse) {
						added.set(visual.id, [versionId, ...reuse])
						continue
					}
					const ids: string[] = []
					const skipped: string[] = []
					let prevId = versionId
					const stepIds = replayIds.get(key) ?? []
					replayIds.set(key, stepIds)
					for (const [stepIndex, step] of plan.replay.entries()) {
						if (!step.transform) continue
						// The table as the previous version shows it: renamed
						// fields remapped to their current names, as every bake
						// reads them.
						const view = resolveDatasetView(ds, prevId)
						if (!view) break
						const result = runReplayStep(
							view,
							{ fields: view.fields, rows: view.rows },
							step.transform,
							overrides
						)
						for (const part of result.skipped) skipped.push(part.name)
						if (!result.applied) continue
						made += 1
						const version: DatasetVersion = {
							id: (stepIds[stepIndex] ??= newDatasetVersionId()),
							filename: step.filename,
							rows: result.table.rows,
							createdAt: now + made,
							editedFrom: prevId,
							transform: result.applied,
							// The visuals that accept it list it; no other does.
							scoped: true,
						}
						ds = withNextFields(ds, result.table.fields)
						ds = {
							...ds,
							versions: [...ds.versions, version],
							latestVersionId: version.id,
						}
						ids.push(version.id)
						prevId = version.id
					}
					// The dry run skipped nothing, and which parts apply depends
					// only on the columns — but should the rows say otherwise,
					// the trail says what was left out, as after an upload.
					const lastId = ids.at(-1)
					if (skipped.length > 0 && lastId) {
						ds = {
							...ds,
							versions: ds.versions.map((v) =>
								v.id === lastId && v.transform
									? { ...v, transform: { ...v.transform, skipped: [...skipped] } }
									: v
							),
						}
					}
					shared.set(key, ids)
					added.set(visual.id, [versionId, ...ids])
				}
				return ds === d ? d : withFreshContentHash(normalizeVersionFields(ds))
			})
		} catch {
			applied = false
		}
		if (!applied)
			return {
				ok: false,
				error:
					"Couldn't load the data set to update the other visualizations. Check your connection and try again.",
			}
	}

	const dataset = get(loadedDatasetsAtom)[datasetId] ?? body
	set(visualsAtom, (prev) =>
		prev.map((v) => {
			const ids = added.get(v.id)
			const plan = plans.get(v.id)
			if (!ids || !plan) return v
			// Follows its newest data: draws the last entry. Picked an
			// older entry: keeps drawing it (it is still on the list, and
			// not the last, so the pick stays as saved).
			const draw = plan.keepsPick ? plan.drawnVersionId : "last"
			return withVisualVersionSelection(
				v,
				addVisualVersionIds(v, dataset, ids, draw)
			)
		})
	)
	return { ok: true, updatedVisualIds: [...added.keys()] }
}

/** Hook form of {@link acceptDataOffer}: `accept(request, visualIds)`. */
export const useAcceptDataOffer = () =>
	useAtomCallback(
		useCallback(
			(
				get,
				set,
				request: DataOfferRequest,
				visualIds: readonly string[]
			): Promise<AcceptDataOfferResult> =>
				acceptDataOffer(get, set, request, visualIds),
			[]
		)
	)
