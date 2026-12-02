import { describe, expect, it } from "vitest"

import { DEFAULT_PATTERN_CONFIG, type ShapeConfig } from "./channelConfig"
import {
	intervalLineCapShown,
	intervalLineDashField,
	intervalLineDashInEffect,
	intervalLineDashVaries,
	intervalLineWidthResolver,
	intervalLineWidthVaryBy,
	resolveIntervalLineCap,
	withIntervalLineDashVaryBy,
	withIntervalLineSettings,
} from "./intervalLineStyle"

/** The Interval line's thickness "Vary by" (Size → Interval line) and what
 *  its picks store — the panel's and a settings patch's alike. */

type Shape = Pick<ShapeConfig, "intervalLineWidth" | "intervalLineWidthField" | "intervalLineWidthByValue">

describe("intervalLineWidthResolver", () => {
	it("one thickness: its own, else its Draw as's default", () => {
		expect(intervalLineWidthResolver(undefined, "errorBars", null)({ g: "a" })).toBe(3)
		expect(intervalLineWidthResolver(undefined, "box", null)({ g: "a" })).toBe(1)
		expect(intervalLineWidthResolver(undefined, "bars", null)({ g: "a" })).toBe(1)
		expect(intervalLineWidthResolver({ intervalLineWidth: 5 }, "box", null)({ g: "a" })).toBe(5)
		// A per-level map with no variable is inert.
		expect(intervalLineWidthResolver({ intervalLineWidthByValue: { a: 9 } }, "segment", null)({ g: "a" })).toBe(3)
	})

	it("an untouched thickness is the theme's, each kind its own; a level with no entry takes it", () => {
		const theme = { intervalLineThickness: 5, intervalOutlineThickness: 2 }
		expect(intervalLineWidthResolver(undefined, "errorBars", theme)({ g: "a" })).toBe(5)
		expect(intervalLineWidthResolver(undefined, "box", theme)({ g: "a" })).toBe(2)
		expect(intervalLineWidthResolver({ intervalLineWidth: 1 }, "segment", theme)({ g: "a" })).toBe(1)
		const varied = intervalLineWidthResolver(
			{ intervalLineWidthField: "g", intervalLineWidthByValue: { a: 9 } },
			"ticks",
			theme
		)
		expect(varied({ g: "a" })).toBe(9)
		expect(varied({ g: "z" })).toBe(5)
	})

	it("a categorical variable: each row takes its level's thickness", () => {
		const shape: Shape = { intervalLineWidthField: "g", intervalLineWidthByValue: { a: 1, b: 6 } }
		const widthOf = intervalLineWidthResolver(shape, "errorBars", null)
		expect(widthOf({ g: "a" })).toBe(1)
		expect(widthOf({ g: "b" })).toBe(6)
	})

	it("an ordinal or numeric cell is keyed by its text, as the panel's levels are", () => {
		const shape: Shape = {
			intervalLineWidth: 2,
			intervalLineWidthField: "rank",
			intervalLineWidthByValue: { "1": 4, "2": 8, Low: 0.5 },
		}
		const widthOf = intervalLineWidthResolver(shape, "ticks", null)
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
		const widthOf = intervalLineWidthResolver(shape, "errorBars", null)
		expect(widthOf({ g: "" })).toBe(2)
		expect(widthOf({ g: null })).toBe(2)
		expect(widthOf({})).toBe(2)
		expect(widthOf(undefined)).toBe(2)
		expect(widthOf({ g: "z" })).toBe(2)
		// Untouched single: the Draw as's default.
		const auto = intervalLineWidthResolver({ ...shape, intervalLineWidth: undefined }, "box", null)
		expect(auto({ g: "z" })).toBe(1)
	})

	it("0 hides a level's strokes; a negative entry draws as 0", () => {
		const widthOf = intervalLineWidthResolver(
			{ intervalLineWidthField: "g", intervalLineWidthByValue: { a: 0, b: -3 } },
			"errorBars",
			null
		)
		expect(widthOf({ g: "a" })).toBe(0)
		expect(widthOf({ g: "b" })).toBe(0)
	})
})

describe("intervalLineWidthVaryBy — the pick", () => {
	it("seeds every level at the single thickness shown: its own, else its Draw as's", () => {
		expect(intervalLineWidthVaryBy({ intervalLineWidth: 4 }, "g", ["a", "b"], "errorBars", null)).toEqual({
			intervalLineWidthField: "g",
			intervalLineWidthByValue: { a: 4, b: 4 },
		})
		expect(intervalLineWidthVaryBy(undefined, "g", ["a", "b"], "errorBars", null).intervalLineWidthByValue).toEqual({
			a: 3,
			b: 3,
		})
		expect(intervalLineWidthVaryBy({}, "g", ["a"], "box", null).intervalLineWidthByValue).toEqual({ a: 1 })
	})

	it("an untouched line seeds at the theme's thickness for its kind", () => {
		const theme = { intervalLineThickness: 2, intervalOutlineThickness: 0.5 }
		expect(intervalLineWidthVaryBy(undefined, "g", ["a", "b"], "errorBars", theme).intervalLineWidthByValue).toEqual({
			a: 2,
			b: 2,
		})
		expect(intervalLineWidthVaryBy({}, "g", ["a"], "box", theme).intervalLineWidthByValue).toEqual({ a: 0.5 })
		// Its own thickness still wins.
		expect(intervalLineWidthVaryBy({ intervalLineWidth: 4 }, "g", ["a"], "box", theme).intervalLineWidthByValue).toEqual({
			a: 4,
		})
	})

	it("none clears both keys; no levels seeds an empty map", () => {
		expect(intervalLineWidthVaryBy({ intervalLineWidth: 4 }, null, ["a"], "errorBars", null)).toEqual({
			intervalLineWidthField: null,
			intervalLineWidthByValue: {},
		})
		expect(intervalLineWidthVaryBy(undefined, "g", [], "errorBars", null)).toEqual({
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

describe("the Interval line's Line cap", () => {
	it("shows only where the line's ends are free: error bars and ticks", () => {
		expect(intervalLineCapShown("errorBars")).toBe(true)
		expect(intervalLineCapShown("ticks")).toBe(true)
		for (const drawAs of ["segment", "box", "bars", "band", null, undefined] as const)
			expect(intervalLineCapShown(drawAs)).toBe(false)
	})

	it("untouched: round, as the strokes always drew; Square ends them flush (butt)", () => {
		expect(resolveIntervalLineCap(undefined, "errorBars")).toBe("round")
		expect(resolveIntervalLineCap({ lineCap: "round" }, "ticks")).toBe("round")
		expect(resolveIntervalLineCap({ lineCap: "square" }, "errorBars")).toBe("butt")
		expect(resolveIntervalLineCap({ lineCap: "square" }, "ticks")).toBe("butt")
	})

	it("a Segment's line stays round, a box's and a bar's strokes keep SVG's flush ends: a stored pick reaches neither", () => {
		expect(resolveIntervalLineCap({ lineCap: "square" }, "segment")).toBe("round")
		expect(resolveIntervalLineCap({ lineCap: "square" }, "box")).toBeUndefined()
		expect(resolveIntervalLineCap({ lineCap: "square" }, "bars")).toBeUndefined()
		expect(resolveIntervalLineCap(undefined, "box")).toBeUndefined()
	})
})

describe("the Interval line dash's follow-on options", () => {
	it("the dash varies by its own variable, Auto's Pattern variable, or Intervals", () => {
		expect(intervalLineDashVaries(undefined, false)).toBe(false)
		expect(intervalLineDashVaries(undefined, true)).toBe(true)
		expect(intervalLineDashVaries({ intervalLineField: null }, true)).toBe(false)
		expect(intervalLineDashVaries({ intervalLineField: "g" }, false)).toBe(true)
		expect(intervalLineDashVaries({ intervalLineField: null, intervalLineFieldSource: "intervals" }, false)).toBe(
			true
		)
	})

	it("a dash can draw: varying by nothing, a default or custom dash; varying, some level's pick", () => {
		expect(intervalLineDashInEffect(undefined, false)).toBe(false)
		expect(intervalLineDashInEffect({ intervalLineDash: "dashed" }, false)).toBe(true)
		expect(intervalLineDashInEffect({ customIntervalLineDash: "2,2" }, false)).toBe(true)
		// "Blank" reads as solid on the intervals.
		expect(intervalLineDashInEffect({ intervalLineDash: "blank" }, false)).toBe(false)
		// Varying: the default dash isn't drawn; a level with no pick is solid.
		expect(intervalLineDashInEffect({ intervalLineDash: "dashed" }, true)).toBe(false)
		expect(intervalLineDashInEffect({ intervalLineDashOverrides: { a: "none" } }, true)).toBe(false)
		expect(intervalLineDashInEffect({ intervalLineDashOverrides: { a: 1 } }, true)).toBe(true)
		expect(intervalLineDashInEffect({ intervalLineCustomDashOverrides: { a: "4,2" } }, true)).toBe(true)
	})
})

describe("withIntervalLineSettings", () => {
	const pairs = { pairs: [{ from: "lo", to: "hi" }] }
	it("stores a pick on the interval config, beside the pairs", () => {
		const out = withIntervalLineSettings({ interval: pairs }, { lineCap: "square", dashGapFill: true })
		expect(out.interval).toEqual({ ...pairs, lineCap: "square", dashGapFill: true })
	})

	it("is sparse: an untouched value drops its key, and an empty config goes", () => {
		const set = withIntervalLineSettings(
			{ interval: pairs },
			{
				lineCap: "square",
				dashGapFill: true,
				dashGapColor: "#ff0000",
				dashAlternateColors: { a: "#00ff00" },
				dashRange: { enabled: true, min: "B", max: null },
			}
		)
		const cleared = withIntervalLineSettings(set, {
			lineCap: "round",
			dashGapFill: false,
			dashGapColor: null,
			dashAlternateColors: {},
			dashRange: { enabled: false, min: null, max: null },
		})
		expect(cleared.interval).toEqual(pairs)
		expect(withIntervalLineSettings({ interval: { lineCap: "square" } }, { lineCap: "round" })).not.toHaveProperty(
			"interval"
		)
	})

	it("the range keeps its typed bounds while switched off, as a connecting line's does", () => {
		const out = withIntervalLineSettings({}, { dashRange: { enabled: false, min: "2020", max: null } })
		expect(out.interval?.dashRange).toEqual({ enabled: false, min: "2020", max: null })
	})

	it("leaves the keys it isn't sent alone", () => {
		const out = withIntervalLineSettings({ interval: { ...pairs, lineCap: "square" } }, { dashGapFill: true })
		expect(out.interval?.lineCap).toBe("square")
	})
})
