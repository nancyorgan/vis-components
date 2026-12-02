import { describe, expect, it } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { visualVersionId, visualVersionIds } from "../../chartBuilder/lib/visualDataVersions"
import { duplicateDataset } from "./useDatasetActions"

/** Duplicate on the Data tab: the copy is a data set of its own, created
 *  with every version of the original — so none of its versions is
 *  `scoped` to a visual (no visual lists the copy's new ids). */
describe("duplicateDataset", () => {
	const source = buildDataset({
		id: "ds-src",
		name: "sales",
		fields: [{ name: "a", inferredType: "quantitative" }],
		versions: [
			{ id: "v1", filename: "sales.csv", rows: [{ a: "1" }], createdAt: 1 },
			// Added by one visual, then edited by it: both its own.
			{ id: "v2", filename: "sales.csv", rows: [{ a: "2" }], createdAt: 2, scoped: true },
			{
				id: "v3",
				filename: "sales.csv",
				rows: [{ a: "3" }],
				createdAt: 3,
				scoped: true,
				editedFrom: "v2",
			},
		],
	})

	it("copies every version under new ids, none of them scoped", () => {
		const copy = duplicateDataset(source, 99)
		expect(copy.id).not.toBe(source.id)
		expect(copy.name).toBe("sales (copy)")
		expect(copy.versions).toHaveLength(3)
		expect(copy.versions.every((v) => !("scoped" in v))).toBe(true)
		expect(copy.versions.map((v) => v.id)).not.toContain("v1")
		// Lineage inside the copy follows the new ids.
		expect(copy.versions[2]!.editedFrom).toBe(copy.versions[1]!.id)
		expect(copy.latestVersionId).toBe(copy.versions[2]!.id)
		// The original is untouched.
		expect(source.versions[1]!.scoped).toBe(true)
	})

	it("a new visual on the copy holds all its versions and draws the last", () => {
		const copy = duplicateDataset(source, 99)
		expect(visualVersionIds({}, copy)).toEqual(copy.versions.map((v) => v.id))
		expect(visualVersionId({}, copy)).toBe(copy.latestVersionId)
	})
})
