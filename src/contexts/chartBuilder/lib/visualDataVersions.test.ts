import { describe, expect, it } from "vitest"

import {
	addVisualVersionIds,
	newVisualStartVersionId,
	remapVisualVersionIds,
	removeVisualVersionId,
	visualHoldsNoData,
	visualVersionId,
	visualVersionIds,
	withVisualVersionSelection,
	type DatasetVersionsRef,
} from "./visualDataVersions"

/** v1, v2 came with the data set (unscoped); v3 and v4 were appended by
 *  some visual (scoped). */
const dataset = (): DatasetVersionsRef => ({
	versions: [
		{ id: "v1" },
		{ id: "v2" },
		{ id: "v3", scoped: true },
		{ id: "v4", scoped: true },
	],
	latestVersionId: "v4",
})

describe("visualVersionIds", () => {
	it("is every unscoped version, in data set order, for a visual with no list", () => {
		expect(visualVersionIds({}, dataset())).toEqual(["v1", "v2"])
		expect(visualVersionIds({ dataVersionIds: null }, dataset())).toEqual(["v1", "v2"])
		expect(visualVersionIds({ dataVersionIds: [] }, dataset())).toEqual(["v1", "v2"])
	})

	it("is the visual's own list, in list order, minus versions the data set lost and repeats", () => {
		expect(
			visualVersionIds({ dataVersionIds: ["v3", "gone", "v1", "v3"] }, dataset())
		).toEqual(["v3", "v1"])
	})

	const allScoped = (): DatasetVersionsRef => ({
		versions: [
			{ id: "v3", scoped: true },
			{ id: "v4", scoped: true },
		],
		latestVersionId: "v4",
	})

	it("is empty when none of the visual's own list survives: no unscoped or latest stand-in", () => {
		expect(visualVersionIds({ dataVersionIds: ["gone"] }, dataset())).toEqual([])
		expect(visualVersionIds({ dataVersionIds: ["gone"] }, allScoped())).toEqual([])
		expect(
			visualVersionId({ dataVersionIds: ["gone"], dataVersionId: "v4" }, dataset())
		).toBeUndefined()
	})

	it("is empty with no list when every version is another visual's (scoped): never the latest", () => {
		expect(visualVersionIds({}, allScoped())).toEqual([])
		expect(visualVersionId({}, allScoped())).toBeUndefined()
		expect(visualVersionId({ dataVersionId: "v4" }, allScoped())).toBeUndefined()
	})

	it("says a visual holds no data only when its data set has versions it holds none of", () => {
		expect(visualHoldsNoData({ dataVersionIds: ["gone"] }, dataset())).toBe(true)
		expect(visualHoldsNoData({}, allScoped())).toBe(true)
		expect(visualHoldsNoData({}, dataset())).toBe(false)
		expect(visualHoldsNoData({ dataVersionIds: ["gone", "v3"] }, dataset())).toBe(false)
		// A missing or empty data set is the data set's own missing state.
		expect(visualHoldsNoData({ dataVersionIds: ["v1"] }, undefined)).toBe(false)
		expect(visualHoldsNoData({}, { versions: [], latestVersionId: "" })).toBe(false)
	})

	it("starts a brand-new visual on the last unscoped version, else the data set's latest", () => {
		expect(newVisualStartVersionId(dataset())).toBe("v2")
		expect(newVisualStartVersionId(allScoped())).toBe("v4")
		expect(newVisualStartVersionId({ versions: [], latestVersionId: "" })).toBeUndefined()
	})

	it("lets a visual that holds nothing take a version back onto its list", () => {
		expect(addVisualVersionIds({ dataVersionIds: ["gone"] }, dataset(), ["v3"], "last")).toEqual({
			dataVersionIds: ["v3"],
			dataVersionId: null,
		})
	})

	it("is empty for a missing data set or one without versions", () => {
		expect(visualVersionIds({ dataVersionIds: ["v1"] }, undefined)).toEqual([])
		expect(visualVersionIds({}, { versions: [], latestVersionId: "" })).toEqual([])
	})
})

describe("visualVersionId", () => {
	it("is the pick when it is an entry of the list", () => {
		expect(
			visualVersionId({ dataVersionIds: ["v1", "v3"], dataVersionId: "v1" }, dataset())
		).toBe("v1")
	})

	it("is the last entry with no pick, or a pick outside the list", () => {
		expect(visualVersionId({ dataVersionIds: ["v1", "v3"] }, dataset())).toBe("v3")
		expect(
			visualVersionId({ dataVersionIds: ["v1", "v3"], dataVersionId: "v4" }, dataset())
		).toBe("v3")
		// No list: the last unscoped version — never another visual's v4.
		expect(visualVersionId({}, dataset())).toBe("v2")
		expect(visualVersionId({ dataVersionId: "v3" }, dataset())).toBe("v2")
		expect(visualVersionId({ dataVersionId: "v1" }, dataset())).toBe("v1")
	})

	it("is undefined without a data set", () => {
		expect(visualVersionId({ dataVersionId: "v1" }, null)).toBeUndefined()
	})
})

describe("addVisualVersionIds", () => {
	it("materializes a legacy list, appends new ids in order, and draws the last", () => {
		expect(addVisualVersionIds({}, dataset(), ["v3", "v4"], "last")).toEqual({
			dataVersionIds: ["v1", "v2", "v3", "v4"],
			dataVersionId: null,
		})
	})

	it("keeps an id already listed in its place and ignores ids the data set lacks", () => {
		expect(
			addVisualVersionIds({ dataVersionIds: ["v3", "v1"] }, dataset(), ["v1", "nope", "v4"], "last")
		).toEqual({ dataVersionIds: ["v3", "v1", "v4"], dataVersionId: null })
	})

	it("draws a given entry", () => {
		expect(addVisualVersionIds({ dataVersionIds: ["v1"] }, dataset(), ["v3"], "v1")).toEqual({
			dataVersionIds: ["v1", "v3"],
			dataVersionId: "v1",
		})
	})

	it("keeps drawing what it drew when no draw is given", () => {
		// It drew its last entry implicitly; that entry is now pinned.
		expect(addVisualVersionIds({ dataVersionIds: ["v1"] }, dataset(), ["v3"])).toEqual({
			dataVersionIds: ["v1", "v3"],
			dataVersionId: "v1",
		})
		// An explicit pick that is still the drawn entry stays.
		expect(
			addVisualVersionIds({ dataVersionIds: ["v1", "v3"], dataVersionId: "v1" }, dataset(), ["v4"])
		).toEqual({ dataVersionIds: ["v1", "v3", "v4"], dataVersionId: "v1" })
		// Nothing added: the drawn last entry stays implicit.
		expect(addVisualVersionIds({ dataVersionIds: ["v1", "v3"] }, dataset(), ["v3"])).toEqual({
			dataVersionIds: ["v1", "v3"],
			dataVersionId: null,
		})
	})
})

describe("removeVisualVersionId", () => {
	it("takes an entry off, keeping the drawn one", () => {
		expect(
			removeVisualVersionId({ dataVersionIds: ["v1", "v3", "v4"], dataVersionId: "v3" }, dataset(), "v1")
		).toEqual({ dataVersionIds: ["v3", "v4"], dataVersionId: "v3" })
		expect(removeVisualVersionId({ dataVersionIds: ["v1", "v3"] }, dataset(), "v1")).toEqual({
			dataVersionIds: ["v3"],
			dataVersionId: null,
		})
	})

	it("materializes a legacy list first", () => {
		expect(removeVisualVersionId({}, dataset(), "v1")).toEqual({
			dataVersionIds: ["v2"],
			dataVersionId: null,
		})
	})

	it("falls back to the last remaining entry when the drawn one is removed", () => {
		expect(
			removeVisualVersionId({ dataVersionIds: ["v1", "v3", "v4"], dataVersionId: "v3" }, dataset(), "v3")
		).toEqual({ dataVersionIds: ["v1", "v4"], dataVersionId: null })
		expect(removeVisualVersionId({ dataVersionIds: ["v1", "v3"] }, dataset(), "v3")).toEqual({
			dataVersionIds: ["v1"],
			dataVersionId: null,
		})
	})

	it("drops a pick the removal turned into the last entry (still drawn)", () => {
		expect(
			removeVisualVersionId({ dataVersionIds: ["v1", "v3"], dataVersionId: "v1" }, dataset(), "v3")
		).toEqual({ dataVersionIds: ["v1"], dataVersionId: null })
	})

	it("refuses to empty the list or to remove an id that isn't listed", () => {
		expect(removeVisualVersionId({ dataVersionIds: ["v3"] }, dataset(), "v3")).toBeNull()
		expect(removeVisualVersionId({ dataVersionIds: ["v1", "v3"] }, dataset(), "v4")).toBeNull()
		// v3 is another visual's: not on a legacy visual's list.
		expect(removeVisualVersionId({}, dataset(), "v3")).toBeNull()
	})

	it("never touches the data set", () => {
		const ds = dataset()
		removeVisualVersionId({ dataVersionIds: ["v1", "v3"] }, ds, "v1")
		expect(ds).toEqual(dataset())
	})
})

describe("withVisualVersionSelection", () => {
	it("writes the pair sparsely", () => {
		const visual = { id: "a", dataVersionIds: ["v1"], dataVersionId: "v1" }
		expect(
			withVisualVersionSelection(visual, { dataVersionIds: ["v1", "v3"], dataVersionId: null })
		).toEqual({ id: "a", dataVersionIds: ["v1", "v3"] })
		expect(withVisualVersionSelection(visual, { dataVersionIds: null, dataVersionId: null })).toEqual({
			id: "a",
		})
	})
})

describe("remapVisualVersionIds", () => {
	const map = (id: string) => ({ a1: "b1", a2: "b2" })[id] ?? id

	it("repoints the list and the pick", () => {
		expect(
			remapVisualVersionIds({ id: "x", dataVersionIds: ["a1", "a2"], dataVersionId: "a1" }, map)
		).toEqual({ id: "x", dataVersionIds: ["b1", "b2"], dataVersionId: "b1" })
	})

	it("is the same object when nothing moves", () => {
		const visual = { id: "x", dataVersionIds: ["c1"], dataVersionId: "c1" }
		expect(remapVisualVersionIds(visual, map)).toBe(visual)
		const legacy: { id: string; dataVersionIds?: string[] } = { id: "y" }
		expect(remapVisualVersionIds(legacy, map)).toBe(legacy)
	})

	it("drops ids not kept and a pick off the list", () => {
		const keep = (id: string) => id !== "b2"
		expect(
			remapVisualVersionIds({ id: "x", dataVersionIds: ["a1", "a2"], dataVersionId: "a2" }, map, keep)
		).toEqual({ id: "x", dataVersionIds: ["b1"] })
	})

	it("keeps a list none of whose ids survive, so the visual holds nothing rather than the unscoped versions", () => {
		const keep = (id: string) => id !== "b2"
		const remapped = remapVisualVersionIds(
			{ id: "x", dataVersionIds: ["a2"], dataVersionId: "a2" },
			map,
			keep
		)
		expect(remapped).toEqual({ id: "x", dataVersionIds: ["b2"] })
		// On a data set whose only version is unscoped, "no list" would draw
		// it; the kept list draws nothing.
		const onlyUnscoped = { versions: [{ id: "b1" }], latestVersionId: "b1" }
		expect(visualHoldsNoData(remapped, onlyUnscoped)).toBe(true)
		expect(visualVersionId(remapped, onlyUnscoped)).toBeUndefined()
	})

	it("keeps a legacy visual's pick when it is kept", () => {
		expect(remapVisualVersionIds({ id: "x", dataVersionId: "a1" }, map)).toEqual({
			id: "x",
			dataVersionId: "b1",
		})
	})
})
