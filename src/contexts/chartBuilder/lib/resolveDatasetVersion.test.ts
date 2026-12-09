import { describe, expect, it } from "vitest"
import {
	resolveDatasetView,
	resolveDatasetViewFromMeta,
	resolveVersionIdFromMeta,
} from "./resolveDatasetVersion"
import { datasetMetaFrom } from "./datasetMeta"
import type { Dataset, DatasetVersion, Field } from "./types"

const version = (
	id: string,
	rows: Array<Record<string, string>>
): DatasetVersion => ({ id, filename: `${id}.csv`, rows, createdAt: 0 })

const dataset = (fields: Field[], versions: DatasetVersion[]): Dataset => ({
	id: "ds-1",
	name: "test",
	fields,
	versions,
	latestVersionId: versions.at(-1)?.id ?? "none",
	createdAt: 0,
})

describe("resolveDatasetView row remapping for renamed fields", () => {
	it("returns the version's rows untouched when no field has former names", () => {
		const rows = [{ x: "1" }]
		const view = resolveDatasetView(
			dataset([{ name: "x", inferredType: "quantitative" }], [
				version("v1", rows),
			]),
			null
		)
		expect(view?.rows).toBe(rows)
	})

	it("surfaces a former-name column under the current name", () => {
		const d = dataset(
			[
				{ name: "Revenue", inferredType: "quantitative", sourceNames: ["rev"] },
				{ name: "region", inferredType: "categorical" },
			],
			[version("v1", [{ rev: "10", region: "east" }])]
		)
		const view = resolveDatasetView(d, null)
		expect(view?.rows[0]?.["Revenue"]).toBe("10")
		expect(view?.rows[0]?.["region"]).toBe("east")
	})

	it("remaps per version: old-key and new-key uploads both resolve", () => {
		const d = dataset(
			[{ name: "Revenue", inferredType: "quantitative", sourceNames: ["rev"] }],
			[
				version("v1", [{ rev: "10" }]),
				version("v2", [{ Revenue: "20" }]),
			]
		)
		expect(resolveDatasetView(d, "v1")?.rows[0]?.["Revenue"]).toBe("10")
		expect(resolveDatasetView(d, "v2")?.rows[0]?.["Revenue"]).toBe("20")
	})

	it("the current-name key wins when a row carries both", () => {
		const d = dataset(
			[{ name: "Revenue", inferredType: "quantitative", sourceNames: ["rev"] }],
			[version("v1", [{ rev: "old", Revenue: "new" }])]
		)
		expect(resolveDatasetView(d, null)?.rows[0]?.["Revenue"]).toBe("new")
	})

	it("uses the earliest present alias after repeated renames", () => {
		const d = dataset(
			[{ name: "C", inferredType: "quantitative", sourceNames: ["A", "B"] }],
			[version("v1", [{ B: "b-val" }])]
		)
		expect(resolveDatasetView(d, null)?.rows[0]?.["C"]).toBe("b-val")
	})

	it("keeps the alias key readable (an old-named column re-added as its own field)", () => {
		// After renaming rev → Revenue, a later upload legitimately added a
		// NEW column also named "rev". Old versions carry one "rev" column
		// that both fields descend from — both read it.
		const d = dataset(
			[
				{ name: "Revenue", inferredType: "quantitative", sourceNames: ["rev"] },
				{ name: "rev", inferredType: "quantitative" },
			],
			[version("v1", [{ rev: "10" }])]
		)
		const row = resolveDatasetView(d, null)?.rows[0]
		expect(row?.["Revenue"]).toBe("10")
		expect(row?.["rev"]).toBe("10")
	})

	it("a version's keyAliases pin beats a shadowing current-name column", () => {
		// Upload-time type tiebreak: the version carries BOTH columns, and the
		// former-name column won the match — the pin makes the view read it
		// even though a current-name key exists.
		const d = dataset(
			[{ name: "Revenue", inferredType: "quantitative", sourceNames: ["rev"] }],
			[
				{
					...version("v1", [{ Revenue: "wrong-type", rev: "10" }]),
					keyAliases: { Revenue: "rev" },
				},
			]
		)
		expect(resolveDatasetView(d, null)?.rows[0]?.["Revenue"]).toBe("10")
	})

	it("leaves a row untouched when neither name is present (short row)", () => {
		const d = dataset(
			[{ name: "Revenue", inferredType: "quantitative", sourceNames: ["rev"] }],
			[version("v1", [{ other: "x" }])]
		)
		expect(resolveDatasetView(d, null)?.rows[0]).toEqual({ other: "x" })
	})
})

describe("resolveDatasetView per-version columns and derived markers", () => {
	it("uses a version's own field list when it carries one", () => {
		const wide: Field[] = [
			{ name: "x", inferredType: "quantitative" },
			{ name: "y", inferredType: "quantitative" },
		]
		const d = dataset(
			[
				{ name: "k", inferredType: "categorical" },
				{ name: "v", inferredType: "quantitative" },
			],
			[
				{ ...version("v1", [{ x: "1", y: "2" }]), fields: wide },
				version("v2", [{ k: "x", v: "1" }]),
			]
		)
		expect(resolveDatasetView(d, "v1")?.fields).toBe(wide)
		expect(resolveDatasetView(d, "v2")?.fields).toBe(d.fields)
	})

	it("remaps a renamed field inside a version's own list", () => {
		const d = dataset(
			[{ name: "k", inferredType: "categorical" }],
			[
				{
					...version("v1", [{ x: "1" }]),
					fields: [{ name: "ex", inferredType: "quantitative", sourceNames: ["x"] }],
				},
				version("v2", [{ k: "a" }]),
			]
		)
		expect(resolveDatasetView(d, "v1")?.rows[0]?.["ex"]).toBe("1")
	})

	it("marks the columns a derived-variable version made, and only those", () => {
		const d = dataset(
			[
				{ name: "x", inferredType: "quantitative" },
				{ name: "double", inferredType: "quantitative" },
			],
			[
				version("v1", [{ x: "1" }]),
				{
					...version("v2", [{ x: "1", double: "2" }]),
					editedFrom: "v1",
					transform: {
						added: [{ id: "d", name: "double", kind: "math", math: { formula: "{x} * 2" } }],
					},
				},
			]
		)
		const v2 = resolveDatasetView(d, "v2")!
		expect(v2.fields.map((f) => f.derived ?? false)).toEqual([false, true])
		// Stored fields are never mutated, and a version with no such column
		// keeps the dataset's array.
		expect(d.fields[1]!.derived).toBeUndefined()
		expect(resolveDatasetView(d, "v1")?.fields).toBe(d.fields)
	})
})

describe("resolvers given a visual's version list (scope)", () => {
	const fields: Field[] = [{ name: "x", inferredType: "quantitative" }]
	/** v1, v2 came with the data set; v3 (visual A's) and v4 (visual B's)
	 *  were appended later, so they're scoped — v4 is the data set's latest. */
	const shared = () =>
		dataset(fields, [
			version("v1", [{ x: "1" }]),
			version("v2", [{ x: "2" }]),
			{ ...version("v3", [{ x: "3" }]), scoped: true },
			{ ...version("v4", [{ x: "4" }]), scoped: true },
		])

	it("falls back to the visual's last entry, not the data set's latest", () => {
		expect(resolveDatasetView(shared(), null, ["v1", "v3"])?.versionId).toBe("v3")
		// No list of its own: the last unscoped version.
		expect(resolveDatasetView(shared(), null, [])?.versionId).toBe("v2")
		// No scope at all: the data-set-wide reading, as before.
		expect(resolveDatasetView(shared(), null)?.versionId).toBe("v4")
	})

	it("resolves nothing for a visual that holds none of the versions: never the data set's latest", () => {
		// A list none of whose entries survives.
		expect(resolveDatasetView(shared(), null, ["gone"])).toBeUndefined()
		expect(resolveDatasetView(shared(), "v4", ["gone"])).toBeUndefined()
		expect(resolveVersionIdFromMeta(datasetMetaFrom(shared()), "v4", ["gone"])).toBeNull()
		// No list, and every version is another visual's.
		const allScoped = dataset(fields, [
			{ ...version("v3", [{ x: "3" }]), scoped: true },
			{ ...version("v4", [{ x: "4" }]), scoped: true },
		])
		expect(resolveDatasetView(allScoped, null, [])).toBeUndefined()
		expect(resolveDatasetView(allScoped, "v4", [])).toBeUndefined()
		// Outside any visual, the data set's latest as before.
		expect(resolveDatasetView(allScoped, null)?.versionId).toBe("v4")
	})

	it("honors a pick inside the list and ignores one outside it", () => {
		expect(resolveDatasetView(shared(), "v1", ["v1", "v3"])?.versionId).toBe("v1")
		expect(resolveDatasetView(shared(), "v4", ["v1", "v3"])?.versionId).toBe("v3")
		// Unscoped callers may still pin any version (embeds' ?v=).
		expect(resolveDatasetView(shared(), "v3")?.versionId).toBe("v3")
	})

	it("counts position, total and latest within the visual's list", () => {
		const view = resolveDatasetView(shared(), "v1", ["v1", "v3"])!
		expect(view).toMatchObject({ versionIndex: 1, totalVersions: 2, isLatest: false })
		expect(resolveDatasetView(shared(), null, ["v1", "v3"])).toMatchObject({
			versionIndex: 2,
			totalVersions: 2,
			isLatest: true,
		})
		// Data-set-wide without a scope.
		expect(resolveDatasetView(shared(), "v3")).toMatchObject({
			versionIndex: 3,
			totalVersions: 4,
			isLatest: false,
		})
	})

	it("answers the same from metadata alone", () => {
		const meta = datasetMetaFrom(shared())
		expect(resolveVersionIdFromMeta(meta, null, ["v1", "v3"])).toBe("v3")
		expect(resolveVersionIdFromMeta(meta, null, [])).toBe("v2")
		expect(resolveVersionIdFromMeta(meta, null)).toBe("v4")
		const view = resolveDatasetViewFromMeta(meta, [{ x: "3" }], null, ["v1", "v3"])!
		expect(view).toMatchObject({ versionId: "v3", versionIndex: 2, totalVersions: 2 })
		expect(view.rows).toEqual([{ x: "3" }])
	})
})
