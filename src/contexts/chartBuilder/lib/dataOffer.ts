/** Offering new data to the OTHER visualizations on the same data set.
 *
 *  When a visual gets new data — a hand edit (the Edit data dialog) or a new
 *  file (upload, paste, a version taken from the data library) — the new
 *  version is that visual's alone (`lib/visualDataVersions.ts`). The app then
 *  names every other visual that draws from the same data set and could take
 *  the new data, and offers it to each; nothing changes unless the user
 *  checks it. A reshape or a derived variable is never offered: it is a
 *  function of the data, made for one chart.
 *
 *  A reshape or a derived variable on the OTHER visual's chain is re-applied
 *  over the data it accepts, with the replay machinery a fresh upload uses
 *  (`lib/versionReplay.ts`). The rule, with `steps(v)` the functional
 *  transforms (reshape, pivot, derived, filter) on the `editedFrom` chain
 *  from the import root to version `v`, hand edits skipped:
 *
 *  - The new data N has a base shape `steps(N)`: none for an imported file,
 *    `steps(S)` for a hand edit of version S.
 *  - Another visual Y drawing Vy is eligible iff `steps(N)` is a prefix of
 *    `steps(Vy)` (transforms compared by content, not by id), N is an
 *    imported file whose columns are compatible with the import Vy's chain
 *    descends from (the additive upload rule) or not an import at all, and a
 *    dry run of the REMAINING steps of Vy over N's columns skips nothing.
 *  - Accepting replays those remaining steps over N, one scoped version per
 *    step, and puts N plus those versions on Y's list, Y drawing the last.
 *    With nothing remaining, Y simply gets N.
 *  - Except a Y that DELIBERATELY picked an older entry — its saved pick
 *    names an entry that isn't the last of its list, the amber "v1 of 3"
 *    ({@link picksOlderEntry}): N and the replayed versions join its list
 *    all the same, and it keeps drawing the entry it picked. A Y following
 *    its newest data (no pick, or a pick of its last entry) draws N.
 *  - A visual already holding N, or drawing data made from N, is not
 *    listed.
 *
 *  Pure: no React, no DOM, no store. The store side — showing the offer and
 *  applying it — is `store/dataOffer.ts`. */

import { deepEqual } from "../../../lib/deepEqual"
import { folderAncestors } from "../../library/lib/folderSubtree"
import { diffFields, isCompatible } from "./datasetCompat"
import type { DatasetLike } from "./datasetMeta"
import type { DerivedVariable } from "./derivedVariables"
import { publishedInstancesOf } from "./embedInstances"
import type { EmbedInstance, Folder, VersionTransform, Visual } from "./types"
import { fieldsOfVersion } from "./versionFields"
import { visualEntryName } from "./versionLabel"
import {
	describeReplayApplied,
	functionalSteps,
	importRootId,
	planReplay,
} from "./versionReplay"
import {
	visualVersionId,
	visualVersionIds,
	type DatasetVersionsRef,
	type VisualVersionRef,
} from "./visualDataVersions"
import { isTemplate, isTrashed } from "./visualTrash"

/** How the new data arrived: a file (an upload, a paste, a version taken
 *  from the data library) or a hand edit. Only what a row says depends on
 *  it; eligibility reads the new version's own chain either way. */
export type DataOfferKind = "import" | "edit"

/** One step a replay re-does: the version that made it. */
export type OfferStep = {
	id: string
	filename: string
	transform?: VersionTransform
}

/** What accepting means for one visual. */
export type OfferPlan = {
	/** The version the visual draws now. */
	drawnVersionId: string
	/** The steps of its chain to re-do over the new data, oldest first;
	 *  empty when it simply takes the new data. */
	replay: OfferStep[]
	/** What those steps re-apply, as the Add data dialog names them
	 *  ("reshape (wide → long)", "“Growth”"). */
	reapplies: string[]
	/** True when the visual deliberately picked an older entry
	 *  ({@link picksOlderEntry}): accepting adds the new data to its list
	 *  and it keeps drawing `drawnVersionId`. False when it follows its
	 *  newest data, and so draws the new data once accepted. */
	keepsPick: boolean
}

/** Whether a visual DELIBERATELY picked an older entry: its saved pick is
 *  set and names an entry of its list that isn't the last — the version
 *  badge's amber "v1 of 3". A visual with no pick, a pick of its last
 *  entry, or a pick its list no longer holds draws its last entry: it
 *  follows its newest data. */
export const picksOlderEntry = (
	visual: VisualVersionRef,
	dataset: DatasetVersionsRef
): boolean => {
	const pick = visual.dataVersionId
	if (!pick) return false
	const list = visualVersionIds(visual, dataset)
	return list.includes(pick) && pick !== list.at(-1)
}

/** A transform's CONTENT: what it does, without the bookkeeping — the
 *  derived variables' ids (two visuals that made the same variable minted
 *  their own ids) and what a replay couldn't re-apply. */
const variableContent = ({ id: _id, ...rest }: DerivedVariable) => rest
const stepContent = (transform: VersionTransform | undefined) => {
	const { skipped: _skipped, added, recomputed, ...rest } = transform ?? {}
	return {
		...rest,
		...(added ? { added: added.map(variableContent) } : {}),
		...(recomputed ? { recomputed: recomputed.map(variableContent) } : {}),
	}
}

/** Whether two steps do the same thing: the same version, or transforms
 *  equal in content. */
export const sameStep = (a: OfferStep, b: OfferStep): boolean =>
	a.id === b.id || deepEqual(stepContent(a.transform), stepContent(b.transform))

/** Whether `prefix` is where `steps` starts, step for step. */
export const isStepPrefix = (
	prefix: readonly OfferStep[],
	steps: readonly OfferStep[]
): boolean =>
	prefix.length <= steps.length &&
	prefix.every((p, i) => {
		const s = steps[i]
		return s !== undefined && sameStep(p, s)
	})

/** The ids on a version's `editedFrom` chain, itself first. */
const chainIds = (
	versions: DatasetLike["versions"],
	versionId: string
): Set<string> => {
	const byId = new Map(versions.map((v) => [v.id, v]))
	const out = new Set<string>()
	let current = byId.get(versionId)
	while (current && !out.has(current.id)) {
		out.add(current.id)
		current = current.editedFrom ? byId.get(current.editedFrom) : undefined
	}
	return out
}

/** What accepting the new version `newVersionId` of `dataset` would do for
 *  a visual, or null when that visual isn't offered it (see the module
 *  note): it already holds the new data or draws data made from it, its
 *  chain doesn't start with the new data's steps, the new file's columns
 *  don't fit its import, or one of its remaining steps can't be re-applied
 *  over the new data. Reads columns and transforms only, so a data set's
 *  metadata will do. */
export const planDataOffer = (
	dataset: DatasetLike,
	newVersionId: string,
	visual: VisualVersionRef
): OfferPlan | null => {
	const versions = dataset.versions
	const fresh = versions.find((v) => v.id === newVersionId)
	if (!fresh) return null
	const drawn = visualVersionId(visual, dataset)
	if (!drawn) return null
	if (visualVersionIds(visual, dataset).includes(newVersionId)) return null
	if (chainIds(versions, drawn).has(newVersionId)) return null
	const base = functionalSteps(versions, newVersionId)
	const own = functionalSteps(versions, drawn)
	if (!isStepPrefix(base, own)) return null
	const freshFields = fieldsOfVersion(dataset, newVersionId)
	if (fresh.editedFrom === undefined) {
		// A file: checked against the import this visual's chain descends
		// from, as an upload into it would be.
		const root = importRootId(versions, drawn) ?? drawn
		if (!isCompatible(diffFields(fieldsOfVersion(dataset, root), freshFields)))
			return null
	}
	const replay = own.slice(base.length)
	const dryRun = planReplay(dataset, replay, freshFields)
	if (dryRun.steps.some((step) => step.skipped.length > 0)) return null
	return {
		drawnVersionId: drawn,
		replay: replay.map(({ id, filename, transform }) => ({
			id,
			filename,
			...(transform ? { transform } : {}),
		})),
		reapplies: describeReplayApplied(dryRun),
		keepsPick: picksOlderEntry(visual, dataset),
	}
}

/** Which version an offered visual draws, relative to the change:
 *  - `"edited"`: the version the hand edit was made from;
 *  - `"same"`: the version the open visual drew before a file was added
 *    (when the caller says which that was);
 *  - `"earlier"`: any other — every version is older than the new data. */
export type OfferRelation = "edited" | "same" | "earlier"

export const OFFER_RELATION_TEXT: Record<OfferRelation, string> = {
	edited: "on the version you edited",
	same: "on the version this one showed before",
	earlier: "on an earlier version",
}

/** What a row says, in place of the relation text, for a visual that
 *  picked an older entry: `label` is the entry it keeps showing, as its
 *  version list will name it once the new data is added
 *  (`“harvest-a.csv” (1 of 3)`). */
export const offerKeepsPickText = (label: string): string =>
	`has picked an older version · the new data is added, and it keeps showing ${label}`

/** An offered visual's published copies: a "latest" link (republishing
 *  shows what the visual draws — the new data once accepted, unless it
 *  keeps an older pick) and pinned links (a pin is always respected:
 *  accepting never touches them). */
export type OfferPublishState = { latest: boolean; pinned: boolean }

export const OFFER_PUBLISHED_LATEST =
	"published · its next republish will show the new data"
/** The "latest" line for a visual that keeps an older pick: it publishes
 *  what it draws, which accepting doesn't change. */
export const OFFER_PUBLISHED_LATEST_KEEPS_PICK =
	"published · it keeps publishing the version it shows"
export const OFFER_PUBLISHED_PINNED =
	"published, pinned: the published copy will not change"

/** The publish lines of an offer row, in order (none when unpublished).
 *  `keepsPick`: the visual keeps drawing an older pick once accepted
 *  ({@link OfferPlan.keepsPick}), so a "latest" link won't show the new
 *  data. */
export const describeOfferPublish = (
	state: OfferPublishState,
	keepsPick = false
): string[] => [
	...(state.latest
		? [keepsPick ? OFFER_PUBLISHED_LATEST_KEEPS_PICK : OFFER_PUBLISHED_LATEST]
		: []),
	...(state.pinned ? [OFFER_PUBLISHED_PINNED] : []),
]

/** Where a visual sits in the library, for a row: "Marketing / Q1". */
export const OFFER_NO_FOLDER = "Not in a folder"

/** One visual the new data is offered to. */
export type DataOfferRow = {
	visualId: string
	name: string
	/** "Marketing / Q1"; empty when it isn't in a folder. */
	folderPath: string
	relation: OfferRelation
	publish: OfferPublishState
	/** What accepting re-applies over the new data (empty: it simply takes
	 *  the new data). */
	reapplies: string[]
	/** For a visual that picked an older entry ({@link picksOlderEntry}):
	 *  the entry it keeps showing once accepted, as its version list names
	 *  it — what it is, then its place in the VISUAL's list as it will be
	 *  once the new data is added (`“harvest-a.csv” (1 of 3)`). Null when
	 *  it follows its newest data. */
	keepsShowing: string | null
}

/** A row's line after its folder path: which version the visual draws
 *  relative to the change, or — for one that keeps an older pick — that
 *  it does. */
export const describeOfferRelation = (
	row: Pick<DataOfferRow, "relation" | "keepsShowing">
): string =>
	row.keepsShowing !== null
		? offerKeepsPickText(row.keepsShowing)
		: OFFER_RELATION_TEXT[row.relation]

export type DataOfferInput = {
	dataset: DatasetLike
	/** The new data: for a file, the imported version (not a replayed tip);
	 *  for a hand edit, the hand-edited version. */
	versionId: string
	kind: DataOfferKind
	/** The version the open visual drew before a file was added. */
	fromVersionId?: string | null
	/** Every visual (trashed ones and templates are left out here). */
	visuals: readonly Visual[]
	/** The visual the data was added in — never offered its own change. */
	excludeVisualId?: string | null
	/** The visuals' folders (`foldersAtom`). */
	folders: readonly Folder[]
	embedInstances: Record<string, EmbedInstance>
	/** id → name, so a kept entry copied from another data set reads
	 *  `from “<its name>”`, as in the version badge. */
	datasetName?: (datasetId: string) => string | undefined
}

/** How the version list names the entry a visual keeps showing once it
 *  accepts: what made it, else its file name, then its place in that
 *  visual's list as it will be AFTER the new data is added — the new
 *  version plus one per re-done step join the end — so the numbers match
 *  what its badge reads afterwards (`“harvest-a.csv” (1 of 3)`). */
const keptEntryName = (
	dataset: DatasetLike,
	visual: VisualVersionRef,
	plan: OfferPlan,
	datasetName: DataOfferInput["datasetName"]
): string => {
	const versionId = plan.drawnVersionId
	const version = dataset.versions.find((v) => v.id === versionId)
	const list = visualVersionIds(visual, dataset)
	const position = list.indexOf(versionId)
	if (!version || position < 0) return versionId
	return visualEntryName(version, {
		position: position + 1,
		count: list.length + 1 + plan.replay.length,
		datasetName,
	})
}

const relationOf = (
	input: Pick<DataOfferInput, "dataset" | "versionId" | "kind" | "fromVersionId">,
	drawnVersionId: string
): OfferRelation => {
	if (input.kind === "edit") {
		const edited = input.dataset.versions.find((v) => v.id === input.versionId)?.editedFrom
		return edited !== undefined && edited === drawnVersionId ? "edited" : "earlier"
	}
	return input.fromVersionId && input.fromVersionId === drawnVersionId
		? "same"
		: "earlier"
}

/** The visuals the new data is offered to, by name: every other live,
 *  non-template visual bound to the data set — whichever version it draws —
 *  that {@link planDataOffer} finds eligible. Empty when there are none,
 *  and then nothing is shown. */
export const dataOfferRows = (input: DataOfferInput): DataOfferRow[] => {
	const rows: DataOfferRow[] = []
	for (const visual of input.visuals) {
		if (visual.datasetId !== input.dataset.id) continue
		if (visual.id === input.excludeVisualId) continue
		if (isTrashed(visual) || isTemplate(visual)) continue
		const plan = planDataOffer(input.dataset, input.versionId, visual)
		if (!plan) continue
		const published = publishedInstancesOf(input.embedInstances, visual.id)
		rows.push({
			visualId: visual.id,
			name: visual.name,
			folderPath: folderAncestors(input.folders, visual.folderId)
				.map((f) => f.name)
				.join(" / "),
			relation: relationOf(input, plan.drawnVersionId),
			publish: {
				latest: published.some((i) => i.versionId === null),
				pinned: published.some((i) => i.versionId !== null),
			},
			reapplies: plan.reapplies,
			keepsShowing: plan.keepsPick
				? keptEntryName(input.dataset, visual, plan, input.datasetName)
				: null,
		})
	}
	return rows.sort((a, b) => a.name.localeCompare(b.name))
}

/** The dialog's lead line. */
export const dataOfferLead = (count: number, datasetName: string): string =>
	count === 1
		? `1 other visualization uses data from “${datasetName}”. It stays as it is unless you check it.`
		: `${count} other visualizations use data from “${datasetName}”. They stay as they are unless you check them.`
