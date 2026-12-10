import { describe, expect, it } from "vitest"

import {
	DEFAULT_OUTLINE_THICKNESS_RANGE,
	numericThicknessOf,
	numericThicknessWidth,
	thicknessVaryByPick,
} from "./thicknessVaryBy"

const ROWS = [{ v: "2" }, { v: "10" }, { v: "6" }, { v: "" }, { v: "n/a" }]

describe("a number on a thickness Vary by", () => {
	it("spans its values over the data set, linearly onto the widths", () => {
		const t = numericThicknessOf(ROWS, "v", { min: 1, max: 5 })
		expect(t?.domain).toEqual([2, 10])
		expect(numericThicknessWidth(t!, "2")).toBe(1)
		expect(numericThicknessWidth(t!, "6")).toBe(3)
		expect(numericThicknessWidth(t!, 10)).toBe(5)
		// Past the data's ends: the end widths. No number: the single thickness.
		expect(numericThicknessWidth(t!, 40)).toBe(5)
		expect(numericThicknessWidth(t!, "")).toBeNull()
	})

	it("one value across the data set draws at the range's middle; none, no thickness", () => {
		const one = numericThicknessOf([{ v: "3" }, { v: "3" }], "v", { min: 2, max: 4 })
		expect(numericThicknessWidth(one!, "3")).toBe(3)
		expect(numericThicknessOf([{ v: "x" }], "v", { min: 1, max: 2 })).toBeNull()
	})

	it("picking: a category seeds its levels, a number its range (kept when stored)", () => {
		expect(
			thicknessVaryByPick({ type: "categorical", levels: () => ["a", "b"], thickness: 2, range: undefined, defaultRange: DEFAULT_OUTLINE_THICKNESS_RANGE })
		).toEqual({ byValue: { a: 2, b: 2 } })
		const levels = () => {
			throw new Error("a number's values are never listed")
		}
		expect(
			thicknessVaryByPick({ type: "quantitative", levels, thickness: 2, range: undefined, defaultRange: DEFAULT_OUTLINE_THICKNESS_RANGE })
		).toEqual({ byValue: {}, range: DEFAULT_OUTLINE_THICKNESS_RANGE })
		expect(
			thicknessVaryByPick({ type: "quantitative", levels, thickness: 2, range: { min: 1, max: 9 }, defaultRange: DEFAULT_OUTLINE_THICKNESS_RANGE })
		).toEqual({ byValue: {}, range: { min: 1, max: 9 } })
	})
})
