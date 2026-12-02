import { describe, expect, it } from "vitest"

import { EMPTY_CHANNEL_CONFIGS, type ChannelConfigs } from "./channelConfig"
import { computedOverlayHost, intervalBoxReplacesOverlay, resolveComputedOverlay } from "./computedOverlay"
import { LIGHT_THEME_BASE } from "./systemThemes"
import { axisConfigForDot, axisConfigFromTheme, channelHasCustomization } from "./themeConfig"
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

describe("an interval Box replaces the computed box on its own measure axis", () => {
	it("the overlay draws nothing there while the intervals draw as Box; the stored switch is kept", () => {
		const configs = cfg({ y: box })
		expect(
			resolveComputedOverlay(SCATTER, enc("svc", "median"), configs, getType, { drawAs: "box", axis: "y" })
		).toBeNull()
		expect(configs.y?.distributionOverlay?.showBoxPlot).toBe(true)
		expect(intervalBoxReplacesOverlay({ drawAs: "box", axis: "y" }, "y")).toBe(true)
		// A violin is replaced too: the interval Box stands for the distribution.
		expect(
			resolveComputedOverlay(SCATTER, enc("svc", "median"), cfg({ y: violin }), getType, { drawAs: "box", axis: "y" })
		).toBeNull()
	})

	it("any other Draw as, or a Box on the other axis: both draw, as before", () => {
		expect(
			resolveComputedOverlay(SCATTER, enc("svc", "median"), cfg({ y: box }), getType, { drawAs: "errorBars", axis: "y" })
				?.box
		).toBe(true)
		expect(intervalBoxReplacesOverlay({ drawAs: "box", axis: "x" }, "y")).toBe(false)
		expect(intervalBoxReplacesOverlay(true, "y")).toBe(false)
		expect(intervalBoxReplacesOverlay(null, "y")).toBe(false)
	})
})

describe("computedOverlayHost: where a violin / box could draw, whatever its switches say", () => {
	it("a strip plot's value axis; a lone quantitative position with no intervals; else nowhere", () => {
		expect(computedOverlayHost(SCATTER, enc("svc", "median"), getType, null)?.valueAxis).toBe("y")
		expect(computedOverlayHost(SCATTER, enc("median", "tier"), getType, null)?.valueAxis).toBe("x")
		expect(computedOverlayHost(SCATTER, enc(null, "median"), getType, false)?.valueAxis).toBe("y")
		expect(computedOverlayHost(SCATTER, enc(null, "median"), getType, true)).toBeNull()
		expect(computedOverlayHost(SCATTER, enc("q1", "median"), getType, null)).toBeNull()
		expect(computedOverlayHost({ statOverlays: false }, enc("svc", "median"), getType, null)).toBeNull()
	})

	it("a switch left on the category axis lights no dot there (its stored value kept)", () => {
		const configs = {
			...EMPTY_CHANNEL_CONFIGS,
			x: {
				...axisConfigFromTheme(LIGHT_THEME_BASE, "x"),
				distributionOverlay: {
					...axisConfigFromTheme(LIGHT_THEME_BASE, "x").distributionOverlay,
					showBoxPlot: true,
				},
			},
		} as ChannelConfigs
		const host = computedOverlayHost(SCATTER, enc("svc", "median"), getType, null)?.valueAxis ?? null
		// Unknown chart: it counts, as before.
		expect(channelHasCustomization("x", configs, LIGHT_THEME_BASE)).toBe(true)
		expect(channelHasCustomization("x", configs, LIGHT_THEME_BASE, false, null, undefined, null, host)).toBe(false)
		expect(axisConfigForDot("x", configs, LIGHT_THEME_BASE, null, host)?.distributionOverlay?.showBoxPlot).toBe(false)
		expect(configs.x?.distributionOverlay?.showBoxPlot).toBe(true)
		// On the value axis it is a real, visible switch: it dots.
		const onValue = { ...configs, x: undefined, y: { ...configs.x } } as ChannelConfigs
		expect(channelHasCustomization("y", onValue, LIGHT_THEME_BASE, false, null, undefined, null, host)).toBe(true)
	})
})
