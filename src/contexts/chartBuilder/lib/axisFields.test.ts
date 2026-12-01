import { describe, expect, it } from "vitest"

// Prime the module graph in the order the sibling chartModes tests use.
import "./chartMode"
import { axisRangeIsContinuous } from "./axisFields"
import type { ChannelConfigs } from "./channelConfig"
import { BarsXMode } from "./chartModes/barsX"
import { ScatterMode } from "./chartModes/scatter"
import { emptyEncodings, type FieldType } from "./types"

const TYPES: Record<string, FieldType> = {
	region: "categorical",
	sales: "quantitative",
	lo: "quantitative",
	hi: "quantitative",
	day: "temporal",
}
const getType = (f: string): FieldType => TYPES[f] ?? "categorical"
const enc = (over: Record<string, string>) => {
	const e = emptyEncodings()
	for (const [ch, field] of Object.entries(over)) (e as Record<string, { field: string | null }>)[ch] = { field }
	return e
}
const ranged: ChannelConfigs = { interval: { pairs: [{ from: "lo", to: "hi" }] } }

describe("axisRangeIsContinuous", () => {
	it("a mapped axis follows its field's type", () => {
		expect(axisRangeIsContinuous(ScatterMode, "x", enc({ x: "day", y: "sales" }), getType)).toBe(true)
		expect(axisRangeIsContinuous(ScatterMode, "x", enc({ x: "region", y: "sales" }), getType)).toBe(false)
		expect(axisRangeIsContinuous(ScatterMode, "y", enc({ x: "region" }), getType)).toBe(false)
	})

	it("an interval's measure axis with no field is continuous, given the configs", () => {
		const e = enc({ x: "region" })
		expect(axisRangeIsContinuous(ScatterMode, "y", e, getType, ranged)).toBe(true)
		expect(axisRangeIsContinuous(ScatterMode, "x", e, getType, ranged)).toBe(false)
		// Without the configs (or a type lookup) the intervals aren't seen.
		expect(axisRangeIsContinuous(ScatterMode, "y", e, getType)).toBe(false)
		expect(axisRangeIsContinuous(ScatterMode, "y", e, null, ranged)).toBe(false)
		// A chart type that doesn't draw intervals.
		expect(axisRangeIsContinuous(BarsXMode, "y", enc({ x: "region", length: "sales" }), getType, ranged)).toBe(true)
		// An incomplete pair draws nothing.
		expect(
			axisRangeIsContinuous(ScatterMode, "y", e, getType, { interval: { pairs: [{ from: "lo", to: null }] } })
		).toBe(false)
	})
})
