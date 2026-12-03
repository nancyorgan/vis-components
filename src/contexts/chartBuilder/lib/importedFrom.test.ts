import { describe, expect, it } from "vitest"
import { dedupeDatasetStores } from "./datasetDedupe"
import { findLibraryCopy, remapImportedFrom } from "./importedFrom"
import { mergeBundleIntoLibrary } from "./libraryBundle"
import type { SeedBundle } from "./exampleSeed"
import type { Dataset } from "./types"
import { describeVersionOrigin } from "./versionTransforms"

/** `DatasetVersion.importedFrom` — where a version taken from the data
 *  library came from — through lookup, labels, dedupe and bundle import. */

const ds = (over: Partial<Dataset> & { id: string }): Dataset => ({
	name: over.id,
	fields: [{ name: "a", inferredType: "quantitative" }],
	versions: [{ id: `${over.id}-v1`, filename: "a.csv", rows: [{ a: "1" }], createdAt: 1 }],
	latestVersionId: `${over.id}-v1`,
	createdAt: 1,
	...over,
})

/** A data set whose v2 is a copy of `from`. */
const withCopy = (id: string, from: { datasetId: string; versionId: string }): Dataset =>
	ds({
		id,
		versions: [
			{ id: `${id}-v1`, filename: "a.csv", rows: [{ a: "1" }], createdAt: 1 },
			{
				id: `${id}-v2`,
				filename: "b.csv",
				rows: [{ a: "2" }],
				createdAt: 2,
				scoped: true,
				importedFrom: from,
			},
		],
		latestVersionId: `${id}-v2`,
	})

describe("findLibraryCopy", () => {
	it("finds the imported version recording the pick", () => {
		const d = withCopy("ds-a", { datasetId: "ds-b", versionId: "ds-b-v1" })
		expect(findLibraryCopy(d.versions, { datasetId: "ds-b", versionId: "ds-b-v1" })?.id).toBe(
			"ds-a-v2"
		)
		expect(findLibraryCopy(d.versions, { datasetId: "ds-b", versionId: "other" })).toBeUndefined()
		// A version made FROM the copy is not the copy.
		const edited = {
			...d,
			versions: [
				...d.versions.slice(0, 1),
				{ ...d.versions[1]!, editedFrom: "ds-a-v1" },
			],
		}
		expect(
			findLibraryCopy(edited.versions, { datasetId: "ds-b", versionId: "ds-b-v1" })
		).toBeUndefined()
	})
})

describe("describeVersionOrigin with importedFrom", () => {
	const copy = { importedFrom: { datasetId: "ds-b", versionId: "ds-b-v1" } }
	it("reads from “<name>” while the source is there", () => {
		expect(describeVersionOrigin(copy, (id) => (id === "ds-b" ? "Sales" : undefined))).toBe(
			"from “Sales”"
		)
	})
	it("reads as any import when the source is gone or no names are given", () => {
		expect(describeVersionOrigin(copy, () => undefined)).toBeNull()
		expect(describeVersionOrigin(copy)).toBeNull()
		expect(describeVersionOrigin({})).toBeNull()
	})
})

describe("remapImportedFrom", () => {
	it("repoints, drops, and keeps the same reference when nothing changes", () => {
		const d = withCopy("ds-a", { datasetId: "ds-b", versionId: "ds-b-v1" })
		expect(remapImportedFrom(d, (ref) => ref)).toBe(d)
		const moved = remapImportedFrom(d, () => ({ datasetId: "ds-c", versionId: "ds-c-v1" }))
		expect(moved.versions[1]?.importedFrom).toEqual({ datasetId: "ds-c", versionId: "ds-c-v1" })
		expect(moved.versions[0]).toBe(d.versions[0])
		const dropped = remapImportedFrom(d, () => null)
		expect(dropped.versions[1]).not.toHaveProperty("importedFrom")
	})

	it("drops a link that isn't a pair of ids", () => {
		const d = withCopy("ds-a", { datasetId: "ds-b", versionId: "ds-b-v1" })
		const broken = {
			...d,
			versions: [d.versions[0]!, { ...d.versions[1]!, importedFrom: "ds-b" as never }],
		}
		expect(remapImportedFrom(broken, (ref) => ref).versions[1]).not.toHaveProperty(
			"importedFrom"
		)
	})
})

describe("dedupeDatasetStores and importedFrom", () => {
	it("follows a source that collapsed onto its twin", () => {
		// ds-b2 is a byte-identical, later copy of ds-b: it collapses onto it.
		const b = ds({ id: "ds-b", name: "Sales", createdAt: 1 })
		const b2 = {
			...ds({ id: "ds-b2", name: "Sales", createdAt: 5 }),
			versions: [{ ...b.versions[0]!, id: "ds-b2-v1" }],
			latestVersionId: "ds-b2-v1",
		}
		const a = withCopy("ds-a", { datasetId: "ds-b2", versionId: "ds-b2-v1" })
		const out = dedupeDatasetStores({
			datasets: { [a.id]: a, [b.id]: b, [b2.id]: b2 },
			visuals: [],
			embeds: {},
		})
		expect(out.datasets["ds-b2"]).toBeUndefined()
		expect(out.datasets["ds-a"]?.versions[1]?.importedFrom).toEqual({
			datasetId: "ds-b",
			versionId: "ds-b-v1",
		})
	})
})

describe("mergeBundleIntoLibrary and importedFrom", () => {
	const bundle = (datasets: Record<string, Dataset>): SeedBundle => ({
		exportedAt: "2026-12-02T00:00:00.000Z",
		visuals: [],
		folders: [],
		datasets,
		themes: [],
		userDefaultThemeId: null,
	})
	const library = (datasets: Record<string, Dataset> = {}) => ({
		visuals: [],
		folders: [],
		datasets,
		themes: [],
		userDefaultThemeId: null,
	})
	const counter = () => {
		let n = 0
		return (prefix: string) => `${prefix}-new-${++n}`
	}

	it("keeps the link when the source came along, following a re-minted id", () => {
		const b = ds({ id: "ds-b", name: "Sales" })
		const a = withCopy("ds-a", { datasetId: "ds-b", versionId: "ds-b-v1" })
		// The recipient already has a different data set under "ds-b".
		const theirs = ds({ id: "ds-b", name: "Theirs", versions: [
			{ id: "x-v1", filename: "x.csv", rows: [{ a: "9" }], createdAt: 1 },
		], latestVersionId: "x-v1" })
		const out = mergeBundleIntoLibrary(bundle({ [a.id]: a, [b.id]: b }), library({ "ds-b": theirs }), {
			newId: counter(),
			now: 5,
		})
		const landedB = Object.values(out.datasets).find((d) => d.name === "Sales")!
		expect(landedB.id).not.toBe("ds-b")
		expect(out.datasets["ds-a"]?.versions[1]?.importedFrom).toEqual({
			datasetId: landedB.id,
			versionId: "ds-b-v1",
		})
	})

	it("drops the link when the source isn't in the bundle", () => {
		const a = withCopy("ds-a", { datasetId: "ds-b", versionId: "ds-b-v1" })
		// The recipient happens to own a "ds-b": it must not be named.
		const theirs = ds({ id: "ds-b", name: "Theirs" })
		const out = mergeBundleIntoLibrary(bundle({ [a.id]: a }), library({ "ds-b": theirs }), {
			newId: counter(),
			now: 5,
		})
		expect(out.datasets["ds-a"]?.versions[1]).not.toHaveProperty("importedFrom")
	})
})
