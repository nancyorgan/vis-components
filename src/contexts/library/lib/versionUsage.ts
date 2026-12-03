import { isPublishedInstance } from "../../chartBuilder/lib/embedInstances"
import type { EmbedInstance, Visual } from "../../chartBuilder/lib/types"
import {
	visualVersionId,
	visualVersionIds,
	type DatasetVersionsRef,
} from "../../chartBuilder/lib/visualDataVersions"
import { isTemplate, isTrashed } from "../../chartBuilder/lib/visualTrash"
import {
	editorDraftUse,
	type EditorDraftRef,
	type EditorDraftUse,
} from "./editorDraftUse"

/** Who uses which stored version of a data set — what the Data tab says
 *  about a version and what guards deleting one for good.
 *
 *  Data is stored once, in the data set, and each visual holds its own list
 *  of its versions (`lib/visualDataVersions.ts` is THE rule, and this reads
 *  it, never re-derives it). A version can be held by:
 *   - a live visual (and drawn by it, or merely on its list);
 *   - a visual in the Trash (it still owns its data until purged);
 *   - the editor's open draft, as `editorDraftUse` says it counts: an
 *     unsaved draft holds the versions on its list; the draft of a saved
 *     visual that exists adds what its list names to that visual (it can be
 *     ahead of the saved row until the autosave lands); a draft of a visual
 *     that is gone holds nothing;
 *   - a published embed instance pinned to it (`versionId`; null = "latest",
 *     which draws what its visual draws and so is covered by the visual).
 *  Templates never hold data. Pure: no React, no store. */

/** What this reads of a visual. */
export type UsageVisual = Pick<
	Visual,
	"id" | "name" | "datasetId" | "dataVersionIds" | "dataVersionId" | "deletedAt" | "template"
>

export type { EditorDraftRef }

export type VersionUse<V extends UsageVisual = UsageVisual> = {
	/** Live visuals holding the version: the ones drawing it first, then by
	 *  name. The draft's saved visual counts when the draft holds it. */
	holders: V[]
	/** The holders that draw it. */
	drawers: V[]
	/** Visuals in the Trash holding it. */
	trashed: V[]
	/** Held by the editor's draft of a visual that isn't saved yet. */
	unsavedDraft: boolean
	/** Published embed instances pinned to it. */
	pinned: number
}

/** A data set as this reads it: its id and its versions. */
export type UsageDataset = DatasetVersionsRef & { id: string }

const byName = (a: UsageVisual, b: UsageVisual) =>
	a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })

/** Version id → how many published instances are pinned to it. Matched on
 *  the version id alone (ids are unique across data sets), so an instance
 *  whose visual has since moved to other data still guards the version it
 *  was published with. */
const pinnedCounts = (
	instances: Readonly<Record<string, EmbedInstance>>
): Map<string, number> => {
	const out = new Map<string, number>()
	for (const instance of Object.values(instances)) {
		if (instance.versionId === null || !isPublishedInstance(instance)) continue
		out.set(instance.versionId, (out.get(instance.versionId) ?? 0) + 1)
	}
	return out
}

/** The editor's draft with what it counts for (`editorDraftUse`, judged
 *  once over every visual); null when it counts for nothing. */
type DraftHold<V> = { use: EditorDraftUse<V>; draft: EditorDraftRef }

const draftHold = <V extends UsageVisual>(
	draft: EditorDraftRef | null,
	visuals: readonly V[]
): DraftHold<V> | null => {
	const use = draft ? editorDraftUse(draft, visuals) : null
	return draft && use ? { use, draft } : null
}

const usageOf = <V extends UsageVisual>(
	dataset: UsageDataset,
	visuals: readonly V[],
	pinned: ReadonlyMap<string, number>,
	draft: DraftHold<V> | null
): Map<string, VersionUse<V>> => {
	const holding = new Map<string, { live: Set<V>; drawing: Set<V>; trashed: Set<V> }>()
	for (const v of dataset.versions)
		holding.set(v.id, { live: new Set(), drawing: new Set(), trashed: new Set() })
	const hold = (visual: V, ids: readonly string[], drawn: string | null | undefined) => {
		for (const id of ids) {
			const entry = holding.get(id)
			if (!entry) continue
			if (isTrashed(visual)) entry.trashed.add(visual)
			else {
				entry.live.add(visual)
				if (id === drawn) entry.drawing.add(visual)
			}
		}
	}
	for (const visual of visuals) {
		if (isTemplate(visual) || visual.datasetId !== dataset.id) continue
		hold(visual, visualVersionIds(visual, dataset), visualVersionId(visual, dataset))
	}
	// The open draft (`editorDraftUse`): a saved visual's draft adds what its
	// list holds to that visual (the union with its saved row covers the
	// moments before an autosave); an unsaved draft holds its list itself.
	const draftHolds = new Set<string>()
	if (draft && draft.use.datasetId === dataset.id) {
		const { versionIds, drawnVersionId } = draft.draft
		if (draft.use.kind === "saved") hold(draft.use.visual, versionIds, drawnVersionId)
		else for (const id of versionIds) draftHolds.add(id)
	}
	const out = new Map<string, VersionUse<V>>()
	for (const [id, entry] of holding) {
		const drawers = [...entry.drawing].sort(byName)
		out.set(id, {
			holders: [
				...drawers,
				...[...entry.live].filter((v) => !entry.drawing.has(v)).sort(byName),
			],
			drawers,
			trashed: [...entry.trashed].sort(byName),
			unsavedDraft: draftHolds.has(id),
			pinned: pinned.get(id) ?? 0,
		})
	}
	return out
}

/** Per version of one data set, who uses it (see {@link VersionUse}).
 *  Every version of the data set has an entry. */
export const datasetVersionUsage = <V extends UsageVisual>(
	dataset: UsageDataset,
	visuals: readonly V[],
	instances: Readonly<Record<string, EmbedInstance>>,
	draft: EditorDraftRef | null
): Map<string, VersionUse<V>> =>
	usageOf(dataset, visuals, pinnedCounts(instances), draftHold(draft, visuals))

/** {@link datasetVersionUsage} for every data set at once (one pass over
 *  the visuals and instances), keyed by data set id. */
export const versionUsageByDataset = <V extends UsageVisual>(
	datasets: Readonly<Record<string, UsageDataset>>,
	visuals: readonly V[],
	instances: Readonly<Record<string, EmbedInstance>>,
	draft: EditorDraftRef | null
): Map<string, Map<string, VersionUse<V>>> => {
	const pinned = pinnedCounts(instances)
	const held = draftHold(draft, visuals)
	const byDataset = new Map<string, V[]>()
	for (const visual of visuals) {
		if (visual.datasetId === null) continue
		const list = byDataset.get(visual.datasetId)
		if (list) list.push(visual)
		else byDataset.set(visual.datasetId, [visual])
	}
	const out = new Map<string, Map<string, VersionUse<V>>>()
	for (const dataset of Object.values(datasets)) {
		out.set(
			dataset.id,
			usageOf(dataset, byDataset.get(dataset.id) ?? [], pinned, held)
		)
	}
	return out
}

/** Nothing holds the version: no live or trashed visual, not the editor's
 *  draft, no published instance pinned to it. */
export const isVersionUnused = (use: VersionUse | undefined): boolean =>
	use !== undefined &&
	use.holders.length === 0 &&
	use.trashed.length === 0 &&
	!use.unsavedDraft &&
	use.pinned === 0

const visualCount = (n: number) => `${n} visualization${n === 1 ? "" : "s"}`

/** Why a version can't be deleted for good, as the text shown beside the
 *  disabled Delete; null when it can. A version can go only when nothing
 *  holds it ({@link isVersionUnused}) and it isn't the data set's only
 *  version. */
export const versionDeleteBlock = (
	use: VersionUse | undefined,
	versionCount: number
): string | null => {
	if (!use) return "This version isn't stored any more."
	if (versionCount <= 1) return "It's this data set's only version."
	const live = use.holders.length
	const trashed = use.trashed.length
	if (live > 0 && trashed > 0)
		return `Held by ${visualCount(live)} and ${trashed} in the Trash.`
	if (live > 0) return `Held by ${visualCount(live)}.`
	if (trashed > 0) return `Held by ${visualCount(trashed)} in the Trash.`
	if (use.unsavedDraft) return "Held by the unsaved visualization in the editor."
	if (use.pinned > 0)
		return use.pinned === 1
			? "A published copy is pinned to it."
			: `${use.pinned} published copies are pinned to it.`
	return null
}

/** Which of `candidates` (default: every version) may be deleted for good:
 *  those nothing holds. When that would take every version, the data set's
 *  latest stays (`keptLatest`) — a data set always keeps one. */
export const deletableVersionIds = (
	dataset: DatasetVersionsRef,
	usage: ReadonlyMap<string, VersionUse>,
	candidates: readonly string[] = dataset.versions.map((v) => v.id)
): { ids: string[]; keptLatest: boolean } => {
	const asked = new Set(candidates)
	const ids = dataset.versions
		.filter((v) => asked.has(v.id) && isVersionUnused(usage.get(v.id)))
		.map((v) => v.id)
	if (ids.length < dataset.versions.length) return { ids, keptLatest: false }
	const latest = dataset.versions.some((v) => v.id === dataset.latestVersionId)
		? dataset.latestVersionId
		: dataset.versions.at(-1)?.id
	return { ids: ids.filter((id) => id !== latest), keptLatest: true }
}
