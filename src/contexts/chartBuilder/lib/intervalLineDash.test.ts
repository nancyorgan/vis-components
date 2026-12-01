import { describe, expect, it } from "vitest"

import { DEFAULT_PATTERN_CONFIG, type PatternConfig } from "./channelConfig"
import { dashArrayFor } from "./dashPatterns"
import {
	intervalLineDashAt,
	intervalLineDashPattern,
	intervalLineDashResolver,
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
