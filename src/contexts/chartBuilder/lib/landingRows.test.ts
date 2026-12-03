import { describe, expect, it } from "vitest"

import { EMPTY_CHANNEL_CONFIGS } from "./channelConfig"
import { DEFAULT_LABELS_CONFIG } from "./labelsConfig"
import { deriveLandingRows } from "./landingRows"
import type { Dataset, DatasetVersion, EmbedInstance, Visual } from "./types"
import { emptyEncodings } from "./types"

const mkVisual = (overrides: Partial<Visual>): Visual => ({
	id: "vis-1",
	name: "Kinds of Cats",
	folderId: null,
	datasetId: "ds-cats",
	createdAtVersionId: null,
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: DEFAULT_LABELS_CONFIG,
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
	...overrides,
})

const mkVersion = (overrides: Partial<DatasetVersion>): DatasetVersion => ({
	id: "dv-1",
	filename: "cats.csv",
	rows: [],
	createdAt: 1,
	...overrides,
})

const mkDataset = (overrides: Partial<Dataset>): Dataset => ({
	id: "ds-cats",
	name: "catsdata",
	fields: [],
	versions: [mkVersion({ id: "dv-1" })],
	latestVersionId: "dv-1",
	createdAt: 1,
	...overrides,
})

const mkInstance = (overrides: Partial<EmbedInstance>): EmbedInstance => ({
	id: "ei-1",
	visualId: "vis-1",
	versionId: null,
	createdAt: 10,
	lastExportedAt: 10,
	...overrides,
})

describe("deriveLandingRows", () => {
	it("emits one 'unexported' row for a Visual with no instances", () => {
		const rows = deriveLandingRows(
			[mkVisual({})],
			{},
			{ "ds-cats": mkDataset({}) }
		)
		expect(rows).toHaveLength(1)
		expect(rows[0]!.kind).toBe("unexported")
		expect(rows[0]!.pinState).toBe("unexported")
	})

	it("emits one 'instance' row per EmbedInstance of a Visual", () => {
		const rows = deriveLandingRows(
			[mkVisual({})],
			{
				a: mkInstance({ id: "a", versionId: null, createdAt: 5 }),
				b: mkInstance({ id: "b", versionId: "dv-1", createdAt: 10 }),
			},
			{ "ds-cats": mkDataset({}) }
		)
		expect(rows).toHaveLength(2)
		expect(rows.every((r) => r.kind === "instance")).toBe(true)
	})

	it("assigns pinState='live' for instances with versionId=null", () => {
		const rows = deriveLandingRows(
			[mkVisual({})],
			{ a: mkInstance({ versionId: null }) },
			{ "ds-cats": mkDataset({}) }
		)
		expect(rows[0]!.pinState).toBe("live")
		if (rows[0]!.kind === "instance") {
			expect(rows[0]!.versionLabel).toBe("latest")
		}
	})

	it("assigns pinState='pinned' and labels the version by its 1-based index", () => {
		const dataset = mkDataset({
			versions: [
				mkVersion({ id: "dv-1" }),
				mkVersion({ id: "dv-2" }),
				mkVersion({ id: "dv-3" }),
			],
			latestVersionId: "dv-3",
		})
		const rows = deriveLandingRows(
			[mkVisual({})],
			{ a: mkInstance({ versionId: "dv-2" }) },
			{ "ds-cats": dataset }
		)
		expect(rows[0]!.pinState).toBe("pinned")
		if (rows[0]!.kind === "instance") {
			expect(rows[0]!.versionLabel).toBe("v2")
		}
	})

	it("assigns pinState='dangling' when the pinned version is gone from the dataset", () => {
		const rows = deriveLandingRows(
			[mkVisual({})],
			{ a: mkInstance({ versionId: "dv-deleted" }) },
			{ "ds-cats": mkDataset({}) }
		)
		expect(rows[0]!.pinState).toBe("dangling")
		if (rows[0]!.kind === "instance") {
			expect(rows[0]!.versionLabel).toContain("deleted")
		}
	})

	it("assigns pinState='dangling' when the whole dataset is gone", () => {
		const rows = deriveLandingRows(
			[mkVisual({ datasetId: "ds-missing" })],
			{ a: mkInstance({ versionId: "dv-1" }) },
			{}
		)
		expect(rows[0]!.pinState).toBe("dangling")
	})

	it("sorts instance rows for a visual by their createdAt ascending", () => {
		const rows = deriveLandingRows(
			[mkVisual({})],
			{
				later: mkInstance({ id: "later", createdAt: 200 }),
				earlier: mkInstance({
					id: "earlier",
					versionId: "dv-1",
					createdAt: 100,
				}),
			},
			{ "ds-cats": mkDataset({}) }
		)
		expect(
			rows.map((r) => (r.kind === "instance" ? r.instance.id : null))
		).toEqual(["earlier", "later"])
	})

	it("preserves the visual order from the input list", () => {
		const rows = deriveLandingRows(
			[
				mkVisual({ id: "v-a", name: "A" }),
				mkVisual({ id: "v-b", name: "B" }),
				mkVisual({ id: "v-c", name: "C" }),
			],
			{},
			{ "ds-cats": mkDataset({}) }
		)
		expect(rows.map((r) => r.visual.id)).toEqual(["v-a", "v-b", "v-c"])
	})

	it("emits no rows for an EmbedInstance whose visual has been deleted", () => {
		const rows = deriveLandingRows(
			[mkVisual({ id: "v-present" })],
			{ orphan: mkInstance({ visualId: "v-deleted" }) },
			{ "ds-cats": mkDataset({}) }
		)
		// The orphan instance simply never gets iterated because its visual
		// isn't in the visuals list.
		expect(rows).toHaveLength(1)
		expect(rows[0]!.kind).toBe("unexported")
		expect(rows[0]!.visual.id).toBe("v-present")
	})
})

describe("deriveLandingRows — publish state", () => {
	const publishFields = {
		publishId: "01234567-89ab-4cde-8f01-23456789abcd",
		publishedAt: 5000,
		publishedParts: ["full" as const],
		publishedUrls: { full: "https://embeds.example.com/e/index.html" },
	}
	const instanceRow = (rows: ReturnType<typeof deriveLandingRows>) => {
		const row = rows[0]!
		if (row.kind !== "instance") throw new Error("expected an instance row")
		return row
	}

	it("an unpublished instance carries publish: null", () => {
		const rows = deriveLandingRows(
			[mkVisual({})],
			{ a: mkInstance({ id: "a" }) },
			{ "ds-cats": mkDataset({}) }
		)
		expect(instanceRow(rows).publish).toBeNull()
	})

	it("a published 'latest' instance at the current version is not behind", () => {
		const rows = deriveLandingRows(
			[mkVisual({})],
			{
				a: mkInstance({
					id: "a",
					versionId: null,
					...publishFields,
					publishedVersionId: "dv-1",
				}),
			},
			{ "ds-cats": mkDataset({}) }
		)
		const publish = instanceRow(rows).publish
		expect(publish).not.toBeNull()
		expect(publish!.behind).toBe(false)
		expect(publish!.resolvedVersionLabel).toBe("v1")
	})

	it("a published 'latest' instance is behind once the dataset gains a version", () => {
		const rows = deriveLandingRows(
			[mkVisual({})],
			{
				a: mkInstance({
					id: "a",
					versionId: null,
					...publishFields,
					publishedVersionId: "dv-1",
				}),
			},
			{
				"ds-cats": mkDataset({
					versions: [mkVersion({ id: "dv-1" }), mkVersion({ id: "dv-2" })],
					latestVersionId: "dv-2",
				}),
			}
		)
		const publish = instanceRow(rows).publish
		expect(publish!.behind).toBe(true)
		expect(publish!.resolvedVersionLabel).toBe("v1")
	})

	it("a published PINNED instance is never 'behind'", () => {
		const rows = deriveLandingRows(
			[mkVisual({})],
			{
				a: mkInstance({
					id: "a",
					versionId: "dv-1",
					...publishFields,
					publishedVersionId: "dv-1",
				}),
			},
			{
				"ds-cats": mkDataset({
					versions: [mkVersion({ id: "dv-1" }), mkVersion({ id: "dv-2" })],
					latestVersionId: "dv-2",
				}),
			}
		)
		const row = instanceRow(rows)
		expect(row.pinState).toBe("pinned")
		expect(row.publish!.behind).toBe(false)
	})

	it("a publish whose recorded version was deleted keeps publish info, label null", () => {
		const rows = deriveLandingRows(
			[mkVisual({})],
			{
				a: mkInstance({
					id: "a",
					versionId: null,
					...publishFields,
					publishedVersionId: "dv-gone",
				}),
			},
			{ "ds-cats": mkDataset({}) }
		)
		const publish = instanceRow(rows).publish
		expect(publish).not.toBeNull()
		expect(publish!.resolvedVersionLabel).toBeNull()
		expect(publish!.behind).toBe(true)
	})
})

/** Each visual keeps its own list of data versions (`visualDataVersions`):
 *  a version another visual added to the same data set is `scoped` to that
 *  visual and never reaches this one's rows. */
describe("deriveLandingRows — the visual's own list of versions", () => {
	const publishFields = {
		publishId: "01234567-89ab-4cde-8f01-23456789abcd",
		publishedAt: 5000,
		publishedParts: ["full" as const],
		publishedUrls: { full: "https://embeds.example.com/e/index.html" },
	}
	// dv-1 the data set was created with; dv-2 added by visual B; dv-3 by A.
	const shared = mkDataset({
		versions: [
			mkVersion({ id: "dv-1" }),
			mkVersion({ id: "dv-2", scoped: true }),
			mkVersion({ id: "dv-3", scoped: true }),
		],
		latestVersionId: "dv-3",
	})
	const visualA = mkVisual({ id: "vis-a", dataVersionIds: ["dv-1", "dv-3"] })
	const visualB = mkVisual({ id: "vis-b", dataVersionIds: ["dv-1", "dv-2"] })
	const instanceRowOf = (
		rows: ReturnType<typeof deriveLandingRows>,
		visualId: string
	) => {
		const row = rows.find((r) => r.visual.id === visualId)
		if (row?.kind !== "instance") throw new Error("expected an instance row")
		return row
	}

	it("a 'latest' pin at the version its visual draws is not behind, whatever another visual added", () => {
		const rows = deriveLandingRows(
			[visualB],
			{
				b: mkInstance({
					id: "b",
					visualId: "vis-b",
					versionId: null,
					...publishFields,
					publishedVersionId: "dv-2",
				}),
			},
			{ "ds-cats": shared }
		)
		const row = instanceRowOf(rows, "vis-b")
		// The data set's latest (dv-3) is visual A's, not B's.
		expect(row.publish!.behind).toBe(false)
		expect(row.publish!.resolvedVersionLabel).toBe("v2")
	})

	it("a 'latest' pin is behind once its visual draws another entry", () => {
		const rows = deriveLandingRows(
			[{ ...visualA, dataVersionId: "dv-1" }],
			{
				a: mkInstance({
					id: "a",
					visualId: "vis-a",
					versionId: null,
					...publishFields,
					publishedVersionId: "dv-3",
				}),
			},
			{ "ds-cats": shared }
		)
		expect(instanceRowOf(rows, "vis-a").publish!.behind).toBe(true)
	})

	it("a visual with no list is not behind a version another visual appended", () => {
		const rows = deriveLandingRows(
			[mkVisual({ id: "vis-old" })],
			{
				a: mkInstance({
					id: "a",
					visualId: "vis-old",
					versionId: null,
					...publishFields,
					publishedVersionId: "dv-1",
				}),
			},
			{ "ds-cats": shared }
		)
		expect(instanceRowOf(rows, "vis-old").publish!.behind).toBe(false)
	})

	it("labels a pinned version by its place in the visual's list", () => {
		const rows = deriveLandingRows(
			[visualA, visualB],
			{
				a: mkInstance({ id: "a", visualId: "vis-a", versionId: "dv-3" }),
				b: mkInstance({ id: "b", visualId: "vis-b", versionId: "dv-2" }),
			},
			{ "ds-cats": shared }
		)
		// dv-3 is the data set's third version but A's second entry.
		expect(instanceRowOf(rows, "vis-a").versionLabel).toBe("v2")
		expect(instanceRowOf(rows, "vis-b").versionLabel).toBe("v2")
	})

	it("a pin to a version the visual no longer lists, but the data set keeps, is still valid", () => {
		const rows = deriveLandingRows(
			[mkVisual({ id: "vis-a", dataVersionIds: ["dv-1"] })],
			{
				a: mkInstance({
					id: "a",
					visualId: "vis-a",
					versionId: "dv-3",
					...publishFields,
					publishedVersionId: "dv-3",
				}),
			},
			{ "ds-cats": shared }
		)
		const row = instanceRowOf(rows, "vis-a")
		expect(row.pinState).toBe("pinned")
		expect(row.versionLabel).toBe("unlisted version")
		expect(row.publish!.behind).toBe(false)
		expect(row.publish!.resolvedVersionLabel).toBeNull()
	})

	it("a pin to a version the data set no longer has is dangling", () => {
		const rows = deriveLandingRows(
			[visualA],
			{ a: mkInstance({ id: "a", visualId: "vis-a", versionId: "dv-gone" }) },
			{ "ds-cats": shared }
		)
		const row = instanceRowOf(rows, "vis-a")
		expect(row.pinState).toBe("dangling")
		expect(row.versionLabel).toContain("deleted")
	})

	/** A pinned published copy stays on its pin; when its visual draws
	 *  another version, the row states which ("Published · chart draws v2"). */
	describe("a pinned embed whose visual draws another version", () => {
		const pinnedTo = (versionId: string, visual = visualA) =>
			instanceRowOf(
				deriveLandingRows(
					[visual],
					{
						a: mkInstance({
							id: "a",
							visualId: visual.id,
							versionId,
							...publishFields,
							publishedVersionId: versionId,
						}),
					},
					{ "ds-cats": shared }
				),
				visual.id
			)

		it("labels the version the visual draws, by its place in the visual's list", () => {
			const row = pinnedTo("dv-1")
			expect(row.versionLabel).toBe("v1")
			expect(row.publish!.drawnVersionLabel).toBe("v2")
			expect(row.publish!.behind).toBe(false)
		})

		it("says nothing while the visual draws the pinned version", () => {
			expect(pinnedTo("dv-3").publish!.drawnVersionLabel).toBeNull()
			expect(pinnedTo("dv-1", { ...visualA, dataVersionId: "dv-1" }).publish!.drawnVersionLabel).toBeNull()
		})

		it("an unlisted pin still names what the visual draws; a dangling one says pin deleted instead", () => {
			const unlisted = pinnedTo("dv-2")
			expect(unlisted.versionLabel).toBe("unlisted version")
			expect(unlisted.publish!.drawnVersionLabel).toBe("v2")
			expect(pinnedTo("dv-gone").publish!.drawnVersionLabel).toBeNull()
		})

		it("never applies to a 'latest' embed", () => {
			const rows = deriveLandingRows(
				[visualA],
				{
					a: mkInstance({
						id: "a",
						visualId: "vis-a",
						versionId: null,
						...publishFields,
						publishedVersionId: "dv-1",
					}),
				},
				{ "ds-cats": shared }
			)
			const row = instanceRowOf(rows, "vis-a")
			expect(row.publish!.drawnVersionLabel).toBeNull()
			expect(row.publish!.behind).toBe(true)
		})
	})
})
