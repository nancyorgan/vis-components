import { scaleLinear, scalePoint, scaleTime } from "d3-scale"
import { describe, expect, it } from "vitest"

import { DEFAULT_PATTERN_CONFIG, type ChannelConfigs, type PatternConfig } from "./channelConfig"
import { dashArrayFor } from "./dashPatterns"
import {
	intervalLineDashAt,
	intervalLineDashPattern,
	intervalLineDashResolver,
	intervalLineDashWindow,
	intervalLineGapResolver,
	scaleDasharray,
} from "./intervalLineDash"

/** The Interval line's dash per mark (Pattern → Interval line): one row is
 *  one mark, so the dash reads the mark's own row. */

const cfg = (over: Partial<PatternConfig>): PatternConfig => ({ ...DEFAULT_PATTERN_CONFIG, ...over })

describe("intervalLineDashResolver", () => {
	it("untouched: solid, whatever the Pattern variable", () => {
		expect(intervalLineDashResolver(undefined, null)({ g: "a" })).toBeUndefined()
		expect(intervalLineDashResolver(DEFAULT_PATTERN_CONFIG, "g")({ g: "a" })).toBeUndefined()
	})

	it("no variable: the one default dash, a custom one winning when it parses", () => {
		expect(intervalLineDashResolver(cfg({ intervalLineDash: "dashed" }), null)({})).toBe(dashArrayFor("dashed"))
		expect(
			intervalLineDashResolver(cfg({ intervalLineDash: "dashed", customIntervalLineDash: "3 1" }), null)({})
		).toBe("3,1")
		expect(
			intervalLineDashResolver(cfg({ intervalLineDash: "dotted", customIntervalLineDash: "x" }), null)({})
		).toBe(dashArrayFor("dotted"))
		// "Blank" belongs to a line's range window: solid here.
		expect(intervalLineDashResolver(cfg({ intervalLineDash: "blank" }), null)({})).toBeUndefined()
	})

	it("Auto follows the Pattern variable: each row its level's pick; a level with none is solid", () => {
		const dashOf = intervalLineDashResolver(
			cfg({ intervalLineDashOverrides: { a: 0, b: 1, c: "none" }, intervalLineDash: "dash-dot" }),
			"g"
		)
		expect(dashOf({ g: "a" })).toBe(dashArrayFor("dashed"))
		expect(dashOf({ g: "b" })).toBe(dashArrayFor("dotted"))
		expect(dashOf({ g: "c" })).toBeUndefined()
		// No auto-cycle and no default dash for an unpicked level.
		expect(dashOf({ g: "d" })).toBeUndefined()
	})

	it("its own variable, independent of the points'; none is the default dash", () => {
		const own = cfg({ intervalLineField: "k", intervalLineDashOverrides: { x: 2 } })
		expect(intervalLineDashResolver(own, "g")({ g: "x", k: "x" })).toBe(dashArrayFor("dash-dot"))
		expect(intervalLineDashResolver(own, "g")({ g: "x", k: "y" })).toBeUndefined()
		const none = cfg({ intervalLineField: null, intervalLineDash: "dotted", intervalLineDashOverrides: { x: 0 } })
		expect(intervalLineDashResolver(none, "g")({ g: "x" })).toBe(dashArrayFor("dotted"))
	})

	it("a level's custom dash wins over its swatch; numbers key by their text", () => {
		const dashOf = intervalLineDashResolver(
			cfg({
				intervalLineField: "n",
				intervalLineDashOverrides: { "1": 0, "2": 0 },
				intervalLineCustomDashOverrides: { "2": "4,2" },
			}),
			null
		)
		expect(dashOf({ n: 1 })).toBe(dashArrayFor("dashed"))
		expect(dashOf({ n: "2" })).toBe("4,2")
	})

	it("a blank or missing value draws solid", () => {
		const dashOf = intervalLineDashResolver(cfg({ intervalLineField: "g", intervalLineDashOverrides: { "": 0 } }), null)
		expect(dashOf({ g: "" })).toBeUndefined()
		expect(dashOf({ g: null })).toBeUndefined()
		expect(dashOf({})).toBeUndefined()
	})
})

describe("the picker's view of a level, and a thick bar's dash", () => {
	it("an override reads as the swatch it names; none or no pick as None", () => {
		expect(intervalLineDashPattern(0)).toBe("dashed")
		expect(intervalLineDashPattern(4)).toBe("dotted")
		expect(intervalLineDashPattern("none")).toBe("solid")
		expect(intervalLineDashPattern(undefined)).toBe("solid")
	})

	it("scaleDasharray stretches a dash by a factor; solid stays solid", () => {
		expect(scaleDasharray("8,7", 2.5)).toBe("20,17.5")
		expect(scaleDasharray("8,7", 1)).toBe("8,7")
		expect(scaleDasharray(undefined, 2.5)).toBeUndefined()
	})

	it("a stroke thicker than the untouched 3 px stretches its dash by as much; thinner keeps it", () => {
		expect(intervalLineDashAt("8,7", 3)).toBe("8,7")
		expect(intervalLineDashAt("8,7", 1)).toBe("8,7")
		expect(intervalLineDashAt("8,7", 6)).toBe("16,14")
		// A thick error bar, 2.5 × the 3 px.
		expect(intervalLineDashAt("2,6", 7.5)).toBe("5,15")
		expect(intervalLineDashAt(undefined, 9)).toBeUndefined()
	})
})

describe("intervalLineDashWindow — 'Apply pattern to range' over the marks' category positions", () => {
	const linear = scaleLinear().domain([0, 10]).range([0, 100])
	const point = scalePoint<string>().domain(["A", "B", "C", "D"]).range([0, 300])
	const ranged = (min: string | number | null, max: string | number | null, enabled = true) => ({
		interval: { dashRange: { enabled, min, max } },
		pattern: cfg({ intervalLineDash: "dashed" }),
	})
	const window = (channelConfigs: Parameters<typeof intervalLineDashWindow>[0]["channelConfigs"], patternMapped = false) =>
		intervalLineDashWindow({ channelConfigs, patternMapped, categoryScale: linear, categoryType: "quantitative" })

	it("off, or no bound resolving: no window — every mark takes the dash", () => {
		expect(window({})).toBeNull()
		expect(window(ranged(2, 5, false))).toBeNull()
		expect(window(ranged(null, null))).toBeNull()
		expect(window(ranged("not a number", ""))).toBeNull()
	})

	it("numbers: a mark inside [From, To] takes the dash, ends included; From > To swaps", () => {
		const inside = window(ranged(2, 5))!
		expect([10, 20, 35, 50, 60].map(inside)).toEqual([false, true, true, true, false])
		const swapped = window(ranged(5, 2))!
		expect([10, 20, 50, 60].map(swapped)).toEqual([false, true, true, false])
	})

	it("a blank bound is unbounded on its side (a forecast: From alone)", () => {
		const from = window(ranged(7, null))!
		expect([60, 70, 100].map(from)).toEqual([false, true, true])
		const to = window(ranged("", "3"))!
		expect([0, 30, 31].map(to)).toEqual([true, true, false])
	})

	it("a category axis: From / To are category names, in the axis's order", () => {
		const w = intervalLineDashWindow({
			channelConfigs: ranged("B", "C"),
			patternMapped: false,
			categoryScale: point,
			categoryType: "categorical",
		})!
		expect(["A", "B", "C", "D"].map((c) => w(point(c) as number))).toEqual([false, true, true, false])
		// A name the axis doesn't hold is unbounded.
		const open = intervalLineDashWindow({
			channelConfigs: ranged("C", "Z"),
			patternMapped: false,
			categoryScale: point,
			categoryType: "categorical",
		})!
		expect(["A", "B", "C", "D"].map((c) => open(point(c) as number))).toEqual([false, false, true, true])
	})

	it("dates on a time axis", () => {
		const time = scaleTime()
			.domain([new Date(2020, 0, 1), new Date(2024, 0, 1)])
			.range([0, 400])
		const w = intervalLineDashWindow({
			channelConfigs: ranged("2022-01-01", null),
			patternMapped: false,
			categoryScale: time,
			categoryType: "temporal",
		})!
		expect(w(time(new Date(2021, 0, 1)))).toBe(false)
		expect(w(time(new Date(2023, 0, 1)))).toBe(true)
	})

	it("ignored while the dash varies by something: the variable says where each dash applies", () => {
		expect(window(ranged(2, 5), true)).toBeNull()
		expect(window({ ...ranged(2, 5), pattern: cfg({ intervalLineField: "g" }) })).toBeNull()
		expect(window({ ...ranged(2, 5), pattern: cfg({ intervalLineField: null }) }, true)).not.toBeNull()
	})
})

describe("intervalLineGapResolver — 'Fill dash gaps' per mark", () => {
	const palette = ["#ef476f", "#118ab2"]
	const inks = ["#fac8d4", "#80dfff"]
	const base: ChannelConfigs = {
		categoricalPalette: palette,
		categoricalPalettePatternInks: inks,
		defaultPatternInk: "#111111",
	}
	const resolver = (interval: ChannelConfigs["interval"], over: Partial<Parameters<typeof intervalLineGapResolver>[0]> = {}) =>
		intervalLineGapResolver({
			channelConfigs: { ...base, interval },
			hueField: null,
			hueType: undefined,
			hueColorOf: () => null,
			patternField: null,
			themeInkFallback: undefined,
			...over,
		})

	it("off — the untouched state: no resolver, the gaps stay empty", () => {
		expect(resolver(undefined)).toBeNull()
		expect(resolver({ dashGapFill: false })).toBeNull()
	})

	it("on: the ink paired with the line's color, else the default ink", () => {
		const gap = resolver({ dashGapFill: true })!
		expect(gap({}, "#118ab2")).toBe("#80dfff")
		expect(gap({}, "#123456")).toBe("#111111")
	})

	it("the single gap color wins; a Color category's own beats it", () => {
		const single = resolver({ dashGapFill: true, dashGapColor: "#00ff00" })!
		expect(single({}, "#118ab2")).toBe("#00ff00")
		const byHue = resolver(
			{ dashGapFill: true, dashGapColor: "#00ff00", dashAlternateColors: { north: "#0000ff" } },
			{ hueField: "region", hueType: "categorical", hueColorOf: () => "#ef476f" }
		)!
		expect(byHue({ region: "north" }, "#118ab2")).toBe("#0000ff")
		expect(byHue({ region: "south" }, "#118ab2")).toBe("#00ff00")
	})

	it("pairs on the Color variable's color before the line's own", () => {
		const gap = resolver(
			{ dashGapFill: true },
			{ hueField: "region", hueType: "categorical", hueColorOf: () => "#ef476f" }
		)!
		expect(gap({ region: "north" }, "#118ab2")).toBe("#fac8d4")
	})
})
