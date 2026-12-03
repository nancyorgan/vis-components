import { describe, expect, it } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { datasetContentHash } from "./datasetDedupe"
import {
	dependentVersionNumbers,
	withoutDatasetVersions,
} from "./deleteDatasetVersions"
import type { Dataset } from "./types"

const history = (): Dataset =>
	buildDataset({
		id: "ds",
		name: "sales",
		fields: [
			{ name: "city", inferredType: "categorical" },
			{ name: "sales", inferredType: "quantitative" },
			// Only v3's rows carry it: an additive upload merged it in.
			{ name: "extra", inferredType: "quantitative" },
		],
		versions: [
			{ id: "v1", filename: "a.csv", rows: [{ city: "A", sales: "1" }], createdAt: 1 },
			{
				id: "v2",
				filename: "Edited data",
				rows: [{ city: "A", sales: "2" }],
				createdAt: 2,
				editedFrom: "v1",
				scoped: true,
			},
			{
				id: "v3",
				filename: "b.csv",
				rows: [{ city: "B", sales: "3", extra: "9" }],
				createdAt: 3,
				scoped: true,
			},
		],
	})

describe("withoutDatasetVersions", () => {
	it("removes the versions and leaves the latest where it was", () => {
		const out = withoutDatasetVersions(history(), ["v2"])
		expect(out.versions.map((v) => v.id)).toEqual(["v1", "v3"])
		expect(out.latestVersionId).toBe("v3")
		expect(out.fields.map((f) => f.name)).toEqual(["city", "sales", "extra"])
	})

	it("moves the latest to the newest remaining version and drops columns only it had", () => {
		const out = withoutDatasetVersions(history(), ["v3"])
		expect(out.versions.map((v) => v.id)).toEqual(["v1", "v2"])
		expect(out.latestVersionId).toBe("v2")
		expect(out.fields.map((f) => f.name)).toEqual(["city", "sales"])
	})

	it("makes the new latest version's own column list the data set's", () => {
		const reshaped: Dataset = {
			...history(),
			fields: [{ name: "long", inferredType: "categorical" }],
			versions: history().versions.map((v) =>
				v.id === "v3"
					? { ...v, rows: [{ long: "x" }] }
					: {
							...v,
							fields: [
								{ name: "city", inferredType: "categorical" as const },
								{ name: "sales", inferredType: "quantitative" as const },
							],
						}
			),
		}
		const out = withoutDatasetVersions(reshaped, ["v3"])
		expect(out.fields.map((f) => f.name)).toEqual(["city", "sales"])
		expect(out.versions.every((v) => v.fields === undefined)).toBe(true)
	})

	it("refreshes the content hash", () => {
		const before = { ...history(), contentHash: "stale" }
		const out = withoutDatasetVersions(before, ["v1"])
		expect(out.contentHash).toBe(datasetContentHash(out))
		expect(out.contentHash).not.toBe("stale")
	})

	it("never empties a data set, and is a no-op for ids it doesn't have", () => {
		const d = history()
		expect(withoutDatasetVersions(d, ["v1", "v2", "v3"])).toBe(d)
		expect(withoutDatasetVersions(d, ["nope"])).toBe(d)
		expect(withoutDatasetVersions(d, [])).toBe(d)
	})

	it("leaves a dependent's editedFrom dangling", () => {
		const out = withoutDatasetVersions(history(), ["v1"])
		expect(out.versions.find((v) => v.id === "v2")?.editedFrom).toBe("v1")
	})
})

describe("dependentVersionNumbers", () => {
	const versions = [
		{ id: "v1" },
		{ id: "v2", editedFrom: "v1" },
		{ id: "v3", editedFrom: "v2" },
		{ id: "v4", editedFrom: "v1" },
	]

	it("numbers the versions made from a deleted one, in data set order", () => {
		expect(dependentVersionNumbers(versions, ["v1"])).toEqual([2, 4])
		expect(dependentVersionNumbers(versions, ["v3"])).toEqual([])
	})

	it("skips dependents that are being deleted too", () => {
		// v2 goes too, so it isn't listed; v3 was made from v2 and is.
		expect(dependentVersionNumbers(versions, ["v1", "v2"])).toEqual([3, 4])
	})
})
