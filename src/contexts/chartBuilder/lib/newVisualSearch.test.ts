import { describe, expect, it } from "vitest"

import { newVisualSearch } from "./newVisualSearch"

const mixed = {
	id: "ds-1",
	versions: [{ id: "v1" }, { id: "v2" }, { id: "v3", scoped: true }],
	latestVersionId: "v3",
}
const onlyScoped = {
	id: "ds-2",
	versions: [
		{ id: "s1", scoped: true },
		{ id: "s2", scoped: true },
	],
	latestVersionId: "s2",
}

describe("newVisualSearch", () => {
	it("leaves the version off when it is what a new visual draws anyway", () => {
		expect(newVisualSearch({ dataset: mixed })).toEqual({ datasetId: "ds-1" })
		expect(newVisualSearch({ dataset: mixed, versionId: "v2" })).toEqual({
			datasetId: "ds-1",
		})
		expect(newVisualSearch({ dataset: mixed, versionId: "v3" })).toEqual({
			datasetId: "ds-1",
			versionId: "v3",
		})
	})

	it("names the data set's latest when it has no unscoped version, so the new visual holds it", () => {
		expect(newVisualSearch({ dataset: onlyScoped })).toEqual({
			datasetId: "ds-2",
			versionId: "s2",
		})
		expect(newVisualSearch({ dataset: onlyScoped, versionId: "s1" })).toEqual({
			datasetId: "ds-2",
			versionId: "s1",
		})
	})

	it("never passes a version without its data set", () => {
		expect(newVisualSearch({ versionId: "v1" })).toEqual({})
	})
})
