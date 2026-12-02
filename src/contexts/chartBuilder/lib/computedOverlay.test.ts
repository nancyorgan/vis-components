import { describe, expect, it } from "vitest"

import type { ChannelConfigs } from "./channelConfig"
import { resolveComputedOverlay } from "./computedOverlay"
import type { FieldType } from "./types"

/** The computed violin / box overlay draws exactly where the renderer
 *  finds a place for it (ScatterPlot: a strip plot's value axis, or a lone
 *  quantitative position) — never because a flag is stored elsewhere, nor
 *  because the intervals draw a Box or set a width. */

const TYPES: Record<string, FieldType> = {
	svc: "categorical",
	tier: "ordinal",
	median: "quantitative",
	q1: "quantitative",
	day: "temporal",
}
const getType = (name: string) => TYPES[name]
const SCATTER = { statOverlays: true }

const enc = (x: string | null, y: string | null) => ({ x: { field: x }, y: { field: y } })
const box = { distributionOverlay: { showBoxPlot: true, showDensityViolin: false } }
const violin = { distributionOverlay: { showBoxPlot: false, showDensityViolin: true } }
const cfg = (c: { x?: unknown; y?: unknown }) => c as Pick<ChannelConfigs, "x" | "y">

describe("resolveComputedOverlay", () => {
	it("a strip plot draws it off the VALUE axis, by the category", () => {
		expect(resolveComputedOverlay(SCATTER, enc("svc", "median"), cfg({ y: box }), getType, false)).toEqual({
			valueAxis: "y",
			categoryField: "svc",
			violin: false,
			box: true,
		})
		// Horizontal, an ordinal category.
		expect(resolveComputedOverlay(SCATTER, enc("median", "tier"), cfg({ x: violin }), getType, false)).toEqual({
			valueAxis: "x",
			categoryField: "tier",
			violin: true,
			box: false,
		})
	})

	it("a flag left on the CATEGORY axis draws nothing", () => {
		expect(resolveComputedOverlay(SCATTER, enc("svc", "median"), cfg({ x: box }), getType, false)).toBeNull()
	})

	it("no categories to draw by — two numbers, a date — draws nothing", () => {
		expect(resolveComputedOverlay(SCATTER, enc("q1", "median"), cfg({ y: box }), getType, false)).toBeNull()
		expect(resolveComputedOverlay(SCATTER, enc("day", "median"), cfg({ y: box }), getType, false)).toBeNull()
	})

	it("the switch off draws nothing, whatever else the overlay config holds (the intervals' Width)", () => {
		const widthOnly = { distributionOverlay: { showBoxPlot: false, showDensityViolin: false, boxWidthScale: 2 } }
		expect(resolveComputedOverlay(SCATTER, enc("svc", "median"), cfg({ y: widthOnly }), getType, true)).toBeNull()
		expect(resolveComputedOverlay(SCATTER, enc("svc", "median"), cfg({}), getType, true)).toBeNull()
	})

	it("with the intervals drawing too, a strip's overlay still draws: both draw", () => {
		expect(resolveComputedOverlay(SCATTER, enc("svc", "median"), cfg({ y: box }), getType, true)?.box).toBe(true)
	})

	it("a lone quantitative position draws one shape — unless intervals take that empty axis", () => {
		expect(resolveComputedOverlay(SCATTER, enc(null, "median"), cfg({ y: violin }), getType, false)).toEqual({
			valueAxis: "y",
			categoryField: null,
			violin: true,
			box: false,
		})
		expect(resolveComputedOverlay(SCATTER, enc("median", null), cfg({ x: box }), getType, true)).toBeNull()
		// A lone category has no values to summarize.
		expect(resolveComputedOverlay(SCATTER, enc("svc", null), cfg({ x: box }), getType, false)).toBeNull()
	})

	it("only a mode that draws overlays, and only with the field types known", () => {
		expect(
			resolveComputedOverlay({ statOverlays: false }, enc("svc", "median"), cfg({ y: box }), getType, false)
		).toBeNull()
		expect(resolveComputedOverlay(SCATTER, enc("svc", "median"), cfg({ y: box }), undefined, false)).toBeNull()
	})
})
