import { describe, expect, it } from "vitest"
import { EMPTY_CHANNEL_CONFIGS } from "./channelConfig"
import {
	OFFER_PUBLISHED_LATEST,
	OFFER_PUBLISHED_LATEST_KEEPS_PICK,
	OFFER_PUBLISHED_PINNED,
	OFFER_RELATION_TEXT,
	dataOfferLead,
	dataOfferRows,
	describeOfferPublish,
	describeOfferRelation,
	isStepPrefix,
	picksOlderEntry,
	planDataOffer,
	sameStep,
	type DataOfferInput,
} from "./dataOffer"
import { SYSTEM_LIGHT_THEME } from "./systemThemes"
import { labelsFromTheme } from "./themeConfig"
import {
	emptyEncodings,
	type Dataset,
	type DatasetVersion,
	type EmbedInstance,
	type Folder,
	type Visual,
} from "./types"
import {
	LONG,
	LONG_ROWS,
	REPLAY_FIXTURE_RESHAPE,
	WIDE,
	chainDataset,
	double,
} from "./versionReplay.fixtures"

/** Which other visualizations are offered new data, and what accepting
 *  means for each: the steps of the new data's chain must start the other
 *  visual's chain, a file must fit the import that chain descends from, and
 *  every remaining step must re-apply over the new data. */

/** The replay fixture's chain (v1 wide import → v2 reshape → v3 hand edit
 *  adding Notes → v4 derived Double → v5 derived Tagged, reading Notes) plus
 *  `extra` versions appended. */
const withVersions = (...extra: DatasetVersion[]): Dataset => {
	const ds = chainDataset()
	return {
		...ds,
		versions: [...ds.versions, ...extra],
		latestVersionId: extra.at(-1)?.id ?? ds.latestVersionId,
	}
}

/** A fresh wide file, imported for another visual. */
const FRESH: DatasetVersion = {
	id: "n",
	filename: "2025.csv",
	rows: [{ Year: "2025", Jan: "10", Feb: "20" }],
	createdAt: 10,
	fields: WIDE,
	scoped: true,
}

/** A hand edit of the reshaped table (v2), made for another visual. */
const EDIT_OF_V2: DatasetVersion = {
	id: "e",
	filename: "Edited data",
	rows: LONG_ROWS.map((r) => ({ ...r, sales: "9" })),
	createdAt: 10,
	editedFrom: "v2",
	fields: LONG,
	scoped: true,
}

const drawing = (id: string, list?: string[]) => ({
	dataVersionIds: list ?? [id],
	dataVersionId: id,
})

describe("sameStep / isStepPrefix", () => {
	it("compares transforms by content: variable ids and what a replay skipped don't count", () => {
		const a = { id: "a", filename: "Derived data", transform: { added: [double] } }
		const b = {
			id: "b",
			filename: "Derived data",
			transform: { added: [{ ...double, id: "dv-other" }], skipped: ["Tagged"] },
		}
		expect(sameStep(a, b)).toBe(true)
		expect(
			sameStep(a, {
				...b,
				transform: { added: [{ ...double, math: { formula: "{sales} * 3" } }] },
			})
		).toBe(false)
		// The same version is the same step, whatever it records.
		expect(sameStep(a, { ...a, transform: { removed: ["x"] } })).toBe(true)
	})

	it("is a prefix step for step, the empty list of anything", () => {
		const r = { id: "r", filename: "Reshaped data", transform: { reshape: REPLAY_FIXTURE_RESHAPE } }
		const d = { id: "d", filename: "Derived data", transform: { added: [double] } }
		expect(isStepPrefix([], [r, d])).toBe(true)
		expect(isStepPrefix([r], [r, d])).toBe(true)
		expect(isStepPrefix([d], [r, d])).toBe(false)
		expect(isStepPrefix([r, d], [r])).toBe(false)
	})
})

describe("planDataOffer — a new file", () => {
	const ds = withVersions(FRESH)

	it("re-does a visual's reshape over the file", () => {
		expect(planDataOffer(ds, "n", drawing("v2", ["v1", "v2"]))).toEqual({
			drawnVersionId: "v2",
			replay: [
				{
					id: "v2",
					filename: "Reshaped data",
					transform: { reshape: REPLAY_FIXTURE_RESHAPE },
				},
			],
			reapplies: ["reshape (wide → long)"],
			keepsPick: false,
		})
	})

	it("skips the hand edit and re-does the derived variable after it", () => {
		const plan = planDataOffer(ds, "n", drawing("v4", ["v1", "v2", "v3", "v4"]))
		expect(plan?.replay.map((s) => s.id)).toEqual(["v2", "v4"])
		expect(plan?.reapplies).toEqual(["reshape (wide → long)", "“Double”"])
	})

	it("simply hands it to a visual on a plain import, one with no list included", () => {
		expect(planDataOffer(ds, "n", drawing("v1"))).toEqual({
			drawnVersionId: "v1",
			replay: [],
			reapplies: [],
			keepsPick: false,
		})
		// A visual with no list holds the unscoped versions: here, the import.
		const plain: Dataset = {
			...chainDataset(),
			versions: [chainDataset().versions[0]!, FRESH],
			latestVersionId: "n",
		}
		expect(planDataOffer(plain, "n", {})?.drawnVersionId).toBe("v1")
	})

	it("doesn't offer it when a step can't be re-applied (a variable reading a hand-added column)", () => {
		expect(planDataOffer(ds, "n", drawing("v5", ["v1", "v2", "v3", "v4", "v5"]))).toBeNull()
	})

	it("doesn't offer a file whose columns don't fit the visual's import", () => {
		const narrow = withVersions({
			...FRESH,
			fields: WIDE.filter((f) => f.name !== "Feb"),
			rows: [{ Year: "2025", Jan: "10" }],
		})
		expect(planDataOffer(narrow, "n", drawing("v1"))).toBeNull()
		expect(planDataOffer(narrow, "n", drawing("v2", ["v1", "v2"]))).toBeNull()
	})

	it("doesn't list a visual that holds it, or draws data made from it", () => {
		expect(planDataOffer(ds, "n", drawing("v1", ["v1", "n"]))).toBeNull()
		const madeFrom = withVersions(FRESH, {
			id: "rn",
			filename: "Reshaped data",
			rows: [],
			createdAt: 11,
			editedFrom: "n",
			transform: { reshape: REPLAY_FIXTURE_RESHAPE },
			scoped: true,
		})
		// It removed "n" from its list but still draws the reshape of it.
		expect(planDataOffer(madeFrom, "n", drawing("rn", ["v1", "rn"]))).toBeNull()
	})

	it("is null for a version the data set doesn't have", () => {
		expect(planDataOffer(chainDataset(), "n", drawing("v1"))).toBeNull()
	})
})

describe("planDataOffer — a visual that picked an older version", () => {
	const ds = withVersions(FRESH)

	it("keeps the pick of an entry that isn't the last of its list", () => {
		// The amber "v1 of 2": it picked the import over its reshape.
		expect(planDataOffer(ds, "n", drawing("v1", ["v1", "v2"]))).toEqual({
			drawnVersionId: "v1",
			replay: [],
			reapplies: [],
			keepsPick: true,
		})
		// Eligibility and replay still follow the entry it draws: a pick of
		// the derived variable re-does the chain under it, and keeps it.
		const plan = planDataOffer(ds, "n", drawing("v4", ["v1", "v4", "v5"]))
		expect(plan?.replay.map((s) => s.id)).toEqual(["v2", "v4"])
		expect(plan?.keepsPick).toBe(true)
	})

	it("doesn't for a visual following its newest data", () => {
		// A pick of its last entry, no pick, a pick its list no longer holds.
		expect(planDataOffer(ds, "n", drawing("v2", ["v1", "v2"]))?.keepsPick).toBe(false)
		expect(planDataOffer(ds, "n", { dataVersionIds: ["v1", "v2"] })?.keepsPick).toBe(false)
		expect(
			planDataOffer(ds, "n", { dataVersionIds: ["v1", "v2"], dataVersionId: "v4" })
				?.keepsPick
		).toBe(false)
	})

	it("picksOlderEntry: a saved pick naming an entry other than the last", () => {
		expect(picksOlderEntry(drawing("v1", ["v1", "v2"]), ds)).toBe(true)
		expect(picksOlderEntry(drawing("v2", ["v1", "v2"]), ds)).toBe(false)
		expect(picksOlderEntry({ dataVersionIds: ["v1", "v2"] }, ds)).toBe(false)
		expect(picksOlderEntry({ dataVersionIds: ["v1", "v2"], dataVersionId: "v3" }, ds)).toBe(
			false
		)
		// No list: it holds the data set's unscoped versions (here v1–v5).
		expect(picksOlderEntry({ dataVersionId: "v1" }, ds)).toBe(true)
	})
})

describe("planDataOffer — a hand edit", () => {
	const ds = withVersions(EDIT_OF_V2)

	it("hands the edited table to a visual on the version edited", () => {
		expect(planDataOffer(ds, "e", drawing("v2", ["v1", "v2"]))).toEqual({
			drawnVersionId: "v2",
			replay: [],
			reapplies: [],
			keepsPick: false,
		})
	})

	it("re-does a visual's later steps over it", () => {
		const plan = planDataOffer(ds, "e", drawing("v4", ["v1", "v2", "v3", "v4"]))
		expect(plan?.replay.map((s) => s.id)).toEqual(["v4"])
		expect(plan?.reapplies).toEqual(["“Double”"])
	})

	it("doesn't offer long data to a visual on the wide table", () => {
		expect(planDataOffer(ds, "e", drawing("v1"))).toBeNull()
	})

	it("matches a visual whose own reshape is the same, though another version made it", () => {
		const own = withVersions(EDIT_OF_V2, {
			id: "r2",
			filename: "Reshaped data",
			rows: LONG_ROWS,
			createdAt: 11,
			editedFrom: "v1",
			transform: { reshape: { ...REPLAY_FIXTURE_RESHAPE } },
			fields: LONG,
			scoped: true,
		})
		expect(planDataOffer(own, "e", drawing("r2", ["v1", "r2"]))?.replay).toEqual([])
		const other = withVersions(EDIT_OF_V2, {
			id: "r3",
			filename: "Reshaped data",
			rows: [],
			createdAt: 11,
			editedFrom: "v1",
			transform: { reshape: { ...REPLAY_FIXTURE_RESHAPE, valueName: "amount" } },
			scoped: true,
		})
		expect(planDataOffer(other, "e", drawing("r3", ["v1", "r3"]))).toBeNull()
	})
})

const visual = (id: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name: id,
	folderId: null,
	datasetId: "ds-chain",
	createdAtVersionId: null,
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: labelsFromTheme(SYSTEM_LIGHT_THEME),
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
	...over,
})

const folder = (id: string, name: string, parentId: string | null): Folder => ({
	id,
	name,
	parentId,
	createdAt: 0,
})

const instance = (
	id: string,
	visualId: string,
	versionId: string | null,
	published = true
): EmbedInstance => ({
	id,
	visualId,
	versionId,
	createdAt: 0,
	lastExportedAt: 0,
	...(published
		? { publishId: `p-${id}`, publishedUrls: { full: `https://x/${id}` } }
		: {}),
})

describe("dataOfferRows", () => {
	const input = (over: Partial<DataOfferInput> = {}): DataOfferInput => ({
		dataset: withVersions(FRESH),
		versionId: "n",
		kind: "import",
		fromVersionId: "v1",
		visuals: [],
		excludeVisualId: "vs-open",
		folders: [folder("f1", "Marketing", null), folder("f2", "Q1", "f1")],
		embedInstances: {},
		...over,
	})

	it("lists every other live visual on the data set that can take it, by name", () => {
		const rows = dataOfferRows(
			input({
				visuals: [
					visual("vs-open", drawing("v1")),
					visual("vs-b", { name: "Bravo", folderId: "f2", ...drawing("v2", ["v1", "v2"]) }),
					visual("vs-a", { name: "Alpha", ...drawing("v1") }),
					visual("vs-stuck", { name: "Stuck", ...drawing("v5", ["v1", "v2", "v3", "v4", "v5"]) }),
					visual("vs-trash", { name: "Trashed", deletedAt: 5 }),
					visual("vs-template", {
						name: "Template",
						...drawing("v1"),
						template: { sourceFields: [], formatMemory: {} as never },
					}),
					visual("vs-elsewhere", { name: "Elsewhere", datasetId: "ds-other" }),
				],
			})
		)
		expect(rows).toEqual([
			{
				visualId: "vs-a",
				name: "Alpha",
				folderPath: "",
				relation: "same",
				publish: { latest: false, pinned: false },
				reapplies: [],
				keepsShowing: null,
			},
			{
				visualId: "vs-b",
				name: "Bravo",
				folderPath: "Marketing / Q1",
				relation: "earlier",
				publish: { latest: false, pinned: false },
				reapplies: ["reshape (wide → long)"],
				keepsShowing: null,
			},
		])
	})

	it("says how each visual's published copies fare: a latest link follows, a pin stays", () => {
		const rows = dataOfferRows(
			input({
				visuals: [
					visual("vs-latest", drawing("v1")),
					visual("vs-pinned", drawing("v1")),
					visual("vs-both", drawing("v1")),
					visual("vs-copied", drawing("v1")),
				],
				embedInstances: {
					a: instance("a", "vs-latest", null),
					b: instance("b", "vs-pinned", "v1"),
					c: instance("c", "vs-both", null),
					d: instance("d", "vs-both", "v1"),
					// Copied but never published: not a published copy.
					e: instance("e", "vs-copied", null, false),
				},
			})
		)
		expect(Object.fromEntries(rows.map((r) => [r.visualId, r.publish]))).toEqual({
			"vs-latest": { latest: true, pinned: false },
			"vs-pinned": { latest: false, pinned: true },
			"vs-both": { latest: true, pinned: true },
			"vs-copied": { latest: false, pinned: false },
		})
		expect(describeOfferPublish({ latest: true, pinned: true })).toEqual([
			OFFER_PUBLISHED_LATEST,
			OFFER_PUBLISHED_PINNED,
		])
		expect(describeOfferPublish({ latest: false, pinned: false })).toEqual([])
	})

	it("places a hand edit's visuals relative to the version edited", () => {
		const rows = dataOfferRows(
			input({
				dataset: withVersions(EDIT_OF_V2),
				versionId: "e",
				kind: "edit",
				fromVersionId: null,
				visuals: [
					visual("vs-on-v2", drawing("v2", ["v1", "v2"])),
					visual("vs-on-v4", drawing("v4", ["v1", "v2", "v3", "v4"])),
				],
			})
		)
		expect(rows.map((r) => [r.visualId, r.relation])).toEqual([
			["vs-on-v2", "edited"],
			["vs-on-v4", "earlier"],
		])
	})

	it("says a visual that picked an older version keeps showing it, as its list will name it", () => {
		const rows = dataOfferRows(
			input({
				visuals: [
					// The amber "v1 of 2".
					visual("vs-import", { name: "Import", ...drawing("v1", ["v1", "v2"]) }),
					// Picked the derived variable: v2 of ITS list (v4 of the data set).
					visual("vs-double", { name: "Double", ...drawing("v4", ["v1", "v4", "v5"]) }),
					// Picked its last entry: follows its newest data.
					visual("vs-follow", { name: "Follow", ...drawing("v2", ["v1", "v2"]) }),
				],
				embedInstances: {
					a: instance("a", "vs-import", null),
					b: instance("b", "vs-import", "v1"),
					c: instance("c", "vs-follow", null),
				},
			})
		)
		const byId = Object.fromEntries(rows.map((r) => [r.visualId, r]))
		// Numbered in ITS list as it will be once the new data is added:
		// 2 entries + the new file = 3.
		expect(byId["vs-import"]!.keepsShowing).toBe("“2024.csv” (1 of 3)")
		// 3 entries + the new file + its reshape and "Double" re-done = 6;
		// the quotes in the entry's name nest as single quotes.
		expect(byId["vs-double"]!.keepsShowing).toBe("“added ‘Double’” (2 of 6)")
		expect(byId["vs-follow"]!.keepsShowing).toBeNull()
		// In place of the relation text; a visual following its newest data
		// keeps the plain one.
		expect(describeOfferRelation(byId["vs-import"]!)).toBe(
			"has picked an older version · the new data is added, and it keeps showing “2024.csv” (1 of 3)"
		)
		expect(describeOfferRelation(byId["vs-follow"]!)).toBe(OFFER_RELATION_TEXT.earlier)
		// It publishes what it draws: a latest link won't show the new data.
		expect(describeOfferPublish(byId["vs-import"]!.publish, true)).toEqual([
			OFFER_PUBLISHED_LATEST_KEEPS_PICK,
			OFFER_PUBLISHED_PINNED,
		])
		expect(OFFER_PUBLISHED_LATEST_KEEPS_PICK).toBe(
			"published · it keeps publishing the version it shows"
		)
		expect(describeOfferPublish(byId["vs-follow"]!.publish, false)).toEqual([
			OFFER_PUBLISHED_LATEST,
		])
	})

	it("names a kept entry copied from another data set by that data set", () => {
		const copied: DatasetVersion = {
			id: "lib",
			filename: "2023.csv",
			rows: [{ Year: "2023", Jan: "3", Feb: "4" }],
			createdAt: 9,
			fields: WIDE,
			scoped: true,
			importedFrom: { datasetId: "ds-harvest", versionId: "h1" },
		}
		const [row] = dataOfferRows(
			input({
				dataset: withVersions(copied, FRESH),
				visuals: [visual("vs-copied", drawing("lib", ["lib", "v1"]))],
				datasetName: (id) => (id === "ds-harvest" ? "Harvest" : undefined),
			})
		)
		expect(row?.keepsShowing).toBe("“from ‘Harvest’” (1 of 3)")
	})

	it("is empty when nothing else uses the data set", () => {
		expect(dataOfferRows(input({ visuals: [visual("vs-open", drawing("v1"))] }))).toEqual([])
	})
})

describe("dataOfferLead", () => {
	it("counts the visualizations, singular and plural", () => {
		expect(dataOfferLead(1, "sales")).toBe(
			"1 other visualization uses data from “sales”. It stays as it is unless you check it."
		)
		expect(dataOfferLead(3, "sales")).toBe(
			"3 other visualizations use data from “sales”. They stay as they are unless you check them."
		)
	})
})
