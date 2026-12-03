import { describe, expect, it } from "vitest"

import type { EmbedInstance } from "../../chartBuilder/lib/types"
import {
	datasetVersionUsage,
	deletableVersionIds,
	isVersionUnused,
	versionDeleteBlock,
	versionUsageByDataset,
	type EditorDraftRef,
	type UsageDataset,
	type UsageVisual,
} from "./versionUsage"

/** v1, v2 came with the data set; v3, v4 were appended by visuals. */
const dataset = (): UsageDataset => ({
	id: "ds",
	versions: [{ id: "v1" }, { id: "v2" }, { id: "v3", scoped: true }, { id: "v4", scoped: true }],
	latestVersionId: "v4",
})

const visual = (id: string, over: Partial<UsageVisual> = {}): UsageVisual => ({
	id,
	name: id,
	datasetId: "ds",
	...over,
})

const instance = (over: Partial<EmbedInstance>): EmbedInstance => ({
	id: "ei",
	visualId: "A",
	versionId: null,
	createdAt: 1,
	lastExportedAt: 1,
	publishId: "pub",
	publishedUrls: { full: "https://x/full.html" },
	...over,
})

const names = (vs: readonly UsageVisual[]) => vs.map((v) => v.id)

describe("datasetVersionUsage", () => {
	it("a visual with a list holds its entries and draws its pick", () => {
		const usage = datasetVersionUsage(
			dataset(),
			[visual("A", { dataVersionIds: ["v1", "v3"], dataVersionId: "v1" })],
			{},
			null
		)
		expect(names(usage.get("v1")!.holders)).toEqual(["A"])
		expect(names(usage.get("v1")!.drawers)).toEqual(["A"])
		expect(names(usage.get("v3")!.holders)).toEqual(["A"])
		expect(usage.get("v3")!.drawers).toEqual([])
		expect(isVersionUnused(usage.get("v2"))).toBe(true)
		expect(isVersionUnused(usage.get("v4"))).toBe(true)
	})

	it("a legacy visual with no list holds every unscoped version and draws the last", () => {
		const usage = datasetVersionUsage(dataset(), [visual("Old")], {}, null)
		expect(names(usage.get("v1")!.holders)).toEqual(["Old"])
		expect(names(usage.get("v2")!.drawers)).toEqual(["Old"])
		expect(usage.get("v1")!.drawers).toEqual([])
		expect(isVersionUnused(usage.get("v3"))).toBe(true)
	})

	it("lists the visuals drawing a version first, then by name", () => {
		const usage = datasetVersionUsage(
			dataset(),
			[
				visual("b", { dataVersionIds: ["v1", "v3"] }),
				visual("a", { dataVersionIds: ["v1", "v3"] }),
				visual("c", { dataVersionIds: ["v3", "v1"] }),
			],
			{},
			null
		)
		expect(names(usage.get("v1")!.holders)).toEqual(["c", "a", "b"])
		expect(names(usage.get("v1")!.drawers)).toEqual(["c"])
	})

	it("counts trashed visuals apart, and never templates or other data sets", () => {
		const usage = datasetVersionUsage(
			dataset(),
			[
				visual("T", { dataVersionIds: ["v3"], deletedAt: 5 }),
				visual("Tpl", {
					dataVersionIds: ["v4"],
					template: { sourceFields: [], formatMemory: {} },
				}),
				visual("Other", { datasetId: "ds-other", dataVersionIds: ["v4"] }),
			],
			{},
			null
		)
		expect(usage.get("v3")!.holders).toEqual([])
		expect(names(usage.get("v3")!.trashed)).toEqual(["T"])
		expect(isVersionUnused(usage.get("v3"))).toBe(false)
		expect(isVersionUnused(usage.get("v4"))).toBe(true)
	})

	it("counts published instances pinned to a version, not latest or unpublished ones", () => {
		const usage = datasetVersionUsage(
			dataset(),
			[],
			{
				a: instance({ id: "a", versionId: "v3" }),
				b: instance({ id: "b", versionId: "v3" }),
				latest: instance({ id: "latest", versionId: null }),
				copied: instance({
					id: "copied",
					versionId: "v4",
					publishId: undefined,
					publishedUrls: undefined,
				}),
			},
			null
		)
		expect(usage.get("v3")!.pinned).toBe(2)
		expect(usage.get("v4")!.pinned).toBe(0)
		expect(isVersionUnused(usage.get("v4"))).toBe(true)
	})

	it("an unsaved draft on the data set holds the versions on its list", () => {
		const draft: EditorDraftRef = {
			visualId: null,
			datasetId: "ds",
			versionIds: ["v1", "v4"],
			drawnVersionId: "v4",
		}
		const usage = datasetVersionUsage(dataset(), [], {}, draft)
		expect(usage.get("v4")!.unsavedDraft).toBe(true)
		expect(usage.get("v4")!.holders).toEqual([])
		expect(isVersionUnused(usage.get("v4"))).toBe(false)
		expect(isVersionUnused(usage.get("v3"))).toBe(true)
		// A draft on another data set holds none of these.
		const elsewhere = datasetVersionUsage(dataset(), [], {}, { ...draft, datasetId: "x" })
		expect(isVersionUnused(elsewhere.get("v4"))).toBe(true)
	})

	it("a saved visual's draft adds what it holds before the autosave lands", () => {
		const saved = visual("A", { dataVersionIds: ["v1"] })
		const usage = datasetVersionUsage(dataset(), [saved], {}, {
			visualId: "A",
			datasetId: "ds",
			versionIds: ["v1", "v3"],
			drawnVersionId: "v3",
		})
		expect(names(usage.get("v3")!.holders)).toEqual(["A"])
		expect(names(usage.get("v3")!.drawers)).toEqual(["A"])
		// Still holding v1 (saved and draft), once.
		expect(names(usage.get("v1")!.holders)).toEqual(["A"])
		expect(usage.get("v3")!.unsavedDraft).toBe(false)
	})

	it("a draft of a visual that is gone holds nothing, and is no unsaved draft", () => {
		// The visual was purged; the persisted draft atoms still name it.
		const usage = datasetVersionUsage(dataset(), [visual("B", { dataVersionIds: ["v1"] })], {}, {
			visualId: "purged",
			datasetId: "ds",
			versionIds: ["v1", "v3"],
			drawnVersionId: "v3",
		})
		expect(usage.get("v3")!.unsavedDraft).toBe(false)
		expect(isVersionUnused(usage.get("v3"))).toBe(true)
		expect(names(usage.get("v1")!.holders)).toEqual(["B"])
		expect(usage.get("v1")!.unsavedDraft).toBe(false)
	})

	it("a trashed visual's draft adds what it holds to the Trash's count", () => {
		const usage = datasetVersionUsage(
			dataset(),
			[visual("T", { dataVersionIds: ["v1"], deletedAt: 5 })],
			{},
			{ visualId: "T", datasetId: "ds", versionIds: ["v1", "v4"], drawnVersionId: "v4" }
		)
		expect(names(usage.get("v4")!.trashed)).toEqual(["T"])
		expect(usage.get("v4")!.holders).toEqual([])
		expect(usage.get("v4")!.unsavedDraft).toBe(false)
	})
})

describe("versionUsageByDataset", () => {
	it("answers every data set in one pass, as the per-data-set call does", () => {
		const other: UsageDataset = {
			id: "ds-other",
			versions: [{ id: "o1" }, { id: "o2", scoped: true }],
			latestVersionId: "o2",
		}
		const visuals = [
			visual("A", { dataVersionIds: ["v3"] }),
			visual("B", { datasetId: "ds-other" }),
		]
		const all = versionUsageByDataset({ ds: dataset(), "ds-other": other }, visuals, {}, null)
		expect(all.get("ds")).toEqual(datasetVersionUsage(dataset(), visuals, {}, null))
		expect(names(all.get("ds-other")!.get("o1")!.holders)).toEqual(["B"])
		expect(isVersionUnused(all.get("ds-other")!.get("o2"))).toBe(true)
		// The editor's draft by the same rule.
		for (const draft of [
			{ visualId: "A", datasetId: "ds", versionIds: ["v3", "v4"], drawnVersionId: "v4" },
			{ visualId: "gone", datasetId: "ds", versionIds: ["v4"], drawnVersionId: "v4" },
			{ visualId: null, datasetId: "ds-other", versionIds: ["o2"], drawnVersionId: "o2" },
		]) {
			const both = versionUsageByDataset({ ds: dataset(), "ds-other": other }, visuals, {}, draft)
			expect(both.get("ds")).toEqual(datasetVersionUsage(dataset(), visuals, {}, draft))
			expect(both.get("ds-other")).toEqual(datasetVersionUsage(other, visuals, {}, draft))
		}
	})
})

describe("versionDeleteBlock", () => {
	const usage = datasetVersionUsage(
		dataset(),
		[
			visual("A", { dataVersionIds: ["v1"] }),
			visual("B", { dataVersionIds: ["v1", "v2"] }),
			visual("T", { dataVersionIds: ["v2"], deletedAt: 1 }),
		],
		{ p: instance({ versionId: "v4" }) },
		{ visualId: null, datasetId: "ds", versionIds: ["v3"], drawnVersionId: "v3" }
	)

	it("says why a held version can't go", () => {
		expect(versionDeleteBlock(usage.get("v1"), 4)).toBe("Held by 2 visualizations.")
		expect(versionDeleteBlock(usage.get("v2"), 4)).toBe(
			"Held by 1 visualization and 1 in the Trash."
		)
		expect(versionDeleteBlock(usage.get("v3"), 4)).toBe(
			"Held by the unsaved visualization in the editor."
		)
		expect(versionDeleteBlock(usage.get("v4"), 4)).toBe(
			"A published copy is pinned to it."
		)
	})

	it("keeps a data set's only version, and passes a version nothing holds", () => {
		const free = datasetVersionUsage(dataset(), [], {}, null)
		expect(versionDeleteBlock(free.get("v4"), 1)).toBe(
			"It's this data set's only version."
		)
		expect(versionDeleteBlock(free.get("v4"), 4)).toBeNull()
		expect(versionDeleteBlock(undefined, 4)).not.toBeNull()
	})

	it("names a trash-only holder", () => {
		const trashOnly = datasetVersionUsage(
			dataset(),
			[visual("T", { dataVersionIds: ["v3"], deletedAt: 1 })],
			{},
			null
		)
		expect(versionDeleteBlock(trashOnly.get("v3"), 4)).toBe(
			"Held by 1 visualization in the Trash."
		)
	})
})

describe("deletableVersionIds", () => {
	it("is the versions nothing holds, in data set order", () => {
		const usage = datasetVersionUsage(
			dataset(),
			[visual("A", { dataVersionIds: ["v2"] })],
			{},
			null
		)
		expect(deletableVersionIds(dataset(), usage)).toEqual({
			ids: ["v1", "v3", "v4"],
			keptLatest: false,
		})
		expect(deletableVersionIds(dataset(), usage, ["v4", "v2"])).toEqual({
			ids: ["v4"],
			keptLatest: false,
		})
	})

	it("keeps the latest when nothing holds any version", () => {
		const usage = datasetVersionUsage(dataset(), [], {}, null)
		expect(deletableVersionIds(dataset(), usage)).toEqual({
			ids: ["v1", "v2", "v3"],
			keptLatest: true,
		})
		const only: UsageDataset = { id: "ds", versions: [{ id: "v1" }], latestVersionId: "v1" }
		expect(
			deletableVersionIds(only, datasetVersionUsage(only, [], {}, null))
		).toEqual({ ids: [], keptLatest: true })
	})

	it("never offers a version it knows nothing about", () => {
		expect(deletableVersionIds(dataset(), new Map(), ["v1"]).ids).toEqual([])
	})
})
