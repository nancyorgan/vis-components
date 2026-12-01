import { describe, expect, it } from "vitest"

import { DEFAULT_PATTERN_CONFIG, type ShapeConfig } from "./channelConfig"
import {
	intervalLineDashField,
	intervalLineWidthResolver,
	intervalLineWidthVaryBy,
	withIntervalLineDashVaryBy,
} from "./intervalLineStyle"

/** The Interval line's thickness "Vary by" (Size → Interval line) and what
 *  its picks store — the panel's and a settings patch's alike. */

type Shape = Pick<ShapeConfig, "intervalLineWidth" | "intervalLineWidthField" | "intervalLineWidthByValue">

describe("intervalLineWidthResolver", () => {
	it("one thickness: its own, else its Draw as's default", () => {
		expect(intervalLineWidthResolver(undefined, "errorBars")({ g: "a" })).toBe(3)
		expect(intervalLineWidthResolver(undefined, "box")({ g: "a" })).toBe(1)
		expect(intervalLineWidthResolver(undefined, "bars")({ g: "a" })).toBe(1)
		expect(intervalLineWidthResolver({ intervalLineWidth: 5 }, "box")({ g: "a" })).toBe(5)
		// A per-level map with no variable is inert.
		expect(intervalLineWidthResolver({ intervalLineWidthByValue: { a: 9 } }, "segment")({ g: "a" })).toBe(3)
	})

	it("a categorical variable: each row takes its level's thickness", () => {
		const shape: Shape = { intervalLineWidthField: "g", intervalLineWidthByValue: { a: 1, b: 6 } }
		const widthOf = intervalLineWidthResolver(shape, "errorBars")
		expect(widthOf({ g: "a" })).toBe(1)
		expect(widthOf({ g: "b" })).toBe(6)
	})

	it("an ordinal or numeric cell is keyed by its text, as the panel's levels are", () => {
		const shape: Shape = {
			intervalLineWidth: 2,
			intervalLineWidthField: "rank",
			intervalLineWidthByValue: { "1": 4, "2": 8, Low: 0.5 },
		}
		const widthOf = intervalLineWidthResolver(shape, "ticks")
		expect(widthOf({ rank: 1 })).toBe(4)
		expect(widthOf({ rank: "2" })).toBe(8)
		expect(widthOf({ rank: "Low" })).toBe(0.5)
	})

	it("a blank or missing value, or a level with no entry, takes the single thickness", () => {
		const shape: Shape = {
			intervalLineWidth: 2,
			intervalLineWidthField: "g",
			intervalLineWidthByValue: { a: 7 },
		}
		const widthOf = intervalLineWidthResolver(shape, "errorBars")
		expect(widthOf({ g: "" })).toBe(2)
		expect(widthOf({ g: null })).toBe(2)
		expect(widthOf({})).toBe(2)
		expect(widthOf(undefined)).toBe(2)
		expect(widthOf({ g: "z" })).toBe(2)
		// Untouched single: the Draw as's default.
		const auto = intervalLineWidthResolver({ ...shape, intervalLineWidth: undefined }, "box")
		expect(auto({ g: "z" })).toBe(1)
	})

	it("0 hides a level's strokes; a negative entry draws as 0", () => {
		const widthOf = intervalLineWidthResolver(
			{ intervalLineWidthField: "g", intervalLineWidthByValue: { a: 0, b: -3 } },
			"errorBars"
		)
		expect(widthOf({ g: "a" })).toBe(0)
		expect(widthOf({ g: "b" })).toBe(0)
	})
})

describe("intervalLineWidthVaryBy — the pick", () => {
	it("seeds every level at the single thickness shown: its own, else its Draw as's", () => {
		expect(intervalLineWidthVaryBy({ intervalLineWidth: 4 }, "g", ["a", "b"], "errorBars")).toEqual({
			intervalLineWidthField: "g",
			intervalLineWidthByValue: { a: 4, b: 4 },
		})
		expect(intervalLineWidthVaryBy(undefined, "g", ["a", "b"], "errorBars").intervalLineWidthByValue).toEqual({
			a: 3,
			b: 3,
		})
		expect(intervalLineWidthVaryBy({}, "g", ["a"], "box").intervalLineWidthByValue).toEqual({ a: 1 })
	})

	it("none clears both keys; no levels seeds an empty map", () => {
		expect(intervalLineWidthVaryBy({ intervalLineWidth: 4 }, null, ["a"], "errorBars")).toEqual({
			intervalLineWidthField: null,
			intervalLineWidthByValue: {},
		})
		expect(intervalLineWidthVaryBy(undefined, "g", [], "errorBars")).toEqual({
			intervalLineWidthField: "g",
			intervalLineWidthByValue: {},
		})
	})
})

describe("the Interval line dash's Vary by", () => {
	it("Auto (absent) follows the Pattern variable; none and a variable are its own", () => {
		expect(intervalLineDashField(undefined, "kind")).toBe("kind")
		expect(intervalLineDashField(DEFAULT_PATTERN_CONFIG, null)).toBeNull()
		expect(intervalLineDashField({ intervalLineField: null }, "kind")).toBeNull()
		expect(intervalLineDashField({ intervalLineField: "g" }, "kind")).toBe("g")
	})

	it("the pick: Auto drops the key, none and a variable are stored, the picks stay", () => {
		const picked = { ...DEFAULT_PATTERN_CONFIG, intervalLineField: "g", intervalLineDashOverrides: { a: 1 } }
		const auto = withIntervalLineDashVaryBy(picked, undefined)
		expect("intervalLineField" in auto).toBe(false)
		expect(auto.intervalLineDashOverrides).toEqual({ a: 1 })
		expect(withIntervalLineDashVaryBy(DEFAULT_PATTERN_CONFIG, null).intervalLineField).toBeNull()
		expect(withIntervalLineDashVaryBy(DEFAULT_PATTERN_CONFIG, "kind").intervalLineField).toBe("kind")
	})
})
