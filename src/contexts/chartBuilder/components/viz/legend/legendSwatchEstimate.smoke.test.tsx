import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { ScatterMode } from "../../../lib/chartModes/scatter"
import { DEFAULT_CATEGORICAL_HUE_CONFIG, EMPTY_CHANNEL_CONFIGS, type ChannelConfigs } from "../../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG, DEFAULT_LEGEND_CONFIG, type LegendConfig } from "../../../lib/labelsConfig"
import {
	planLegendSectionList,
	planLegendSections,
	type PlanLegendSectionsInput,
} from "../../../lib/legendSections"
import { sectionSwatchLookup, swatchDrawContext } from "../../../lib/legendSwatch"
import { CATEGORICAL_HUE_PALETTE } from "../../../lib/scales"
import { LIGHT_THEME_BASE } from "../../../lib/systemThemes"
import { emptyEncodings, type DatasetView, type Encodings } from "../../../lib/types"
import { AreaLegend } from "./AreaLegend"

/** The legend box's width estimate (`layoutLegendBox`) reads each section's
 *  swatch from the same resolver the Legend draws with (`swatchOf`,
 *  lib/legendSwatch), so a swatch stored the new way — under the legend's
 *  own key — widens the estimate exactly as it widens the drawing. */

afterEach(cleanup)

const theme = LIGHT_THEME_BASE
const view: DatasetView = {
	id: "ds",
	name: "d",
	filename: "d.csv",
	fields: [
		{ name: "x", inferredType: "quantitative" },
		{ name: "value", inferredType: "quantitative" },
		{ name: "region", inferredType: "categorical" },
		{ name: "tier", inferredType: "categorical" },
	],
	rows: [
		{ x: "1", value: "2", region: "North", tier: "Gold" },
		{ x: "2", value: "9", region: "South", tier: "Silver" },
		{ x: "3", value: "30", region: "East", tier: "Gold" },
	],
	createdAt: 0,
	versionId: "v",
	versionIndex: 1,
	totalVersions: 1,
	isLatest: true,
	versionCreatedAt: 0,
}
const configs: ChannelConfigs = {
	...EMPTY_CHANNEL_CONFIGS,
	categoricalPalette: [...CATEGORICAL_HUE_PALETTE],
	hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
}
const encodingsOf = (map: Partial<Record<keyof Encodings, string>>): Encodings => {
	const out = emptyEncodings()
	for (const [ch, field] of Object.entries(map)) (out as Record<string, unknown>)[ch] = { field }
	return out
}

const legendCfgOf = (legend: Partial<LegendConfig>): LegendConfig => ({
	...DEFAULT_LEGEND_CONFIG,
	hidden: {},
	channels: {},
	...legend,
})
/** Each section's swatch as the Legend draws it. */
const swatchOf = (encodings: Encodings, legend: Partial<LegendConfig>) =>
	sectionSwatchLookup(
		swatchDrawContext({
			cfg: legendCfgOf(legend),
			theme,
			configs,
			encodings,
			modeDef: ScatterMode,
			// A scatter of points (no Connection).
			drawn: { line: false, points: true, segments: false },
		})
	)

const inputFor = (encodings: Encodings, legend: Partial<LegendConfig>): PlanLegendSectionsInput => {
	const legendCfg = legendCfgOf(legend)
	return {
		encodings,
		configs,
		dataset: view,
		overrides: {},
		labels: { ...DEFAULT_LABELS_CONFIG, legendTitles: {} },
		legendCfg,
		modeDef: ScatterMode,
		insideExtras: { top: 0, right: 0, bottom: 0, left: 0 },
		swatchTheme: theme,
		swatchOf: swatchOf(encodings, legend),
	}
}

/** The swatch column the estimate reserves (two legends stacked: the shared
 *  column every section's swatch sits in). */
const estimatedColumn = (encodings: Encodings, legend: Partial<LegendConfig>): number =>
	Number.parseFloat(String(planLegendSections(inputFor(encodings, legend))?.innerStyle["--vc-legend-swatch-col" as never]))

/** The Size legend's swatch column as drawn, from the props the Legend
 *  hands it (`Legend.tsx`: `swatchOf(section)`). */
const drawnSizeColumn = (encodings: Encodings, legend: Partial<LegendConfig>): number => {
	const input = inputFor(encodings, legend)
	const section = planLegendSectionList(input)?.sections.find((s) => s.kind === "single" && s.channel === "area")
	if (!section) throw new Error("no Size legend")
	const draw = swatchOf(encodings, legend)(section)
	const { container } = render(
		<AreaLegend
			type={section.type}
			values={section.values}
			configs={configs}
			swatchColor={draw.auxSwatchColor}
			swatchStroke={draw.auxSwatchStroke}
			swatchShape={typeof draw.hueSwatchShape === "number" ? draw.hueSwatchShape : 0}
			swatchStrokeWidth={draw.swatchOutline?.width ?? 1}
		/>
	)
	const widths = [...container.querySelectorAll("svg")].map((svg) => Number(svg.getAttribute("width")))
	cleanup()
	return Math.max(...widths)
}

describe("the legend width estimate reads the drawn swatch", () => {
	const SIZE = encodingsOf({ x: "x", y: "value", hue: "region", area: "value" })

	it("a Size legend's shape and outline stored under its own key widen the estimate exactly as the drawing", () => {
		const stored = { swatchShapes: { area: 5 }, swatchOutlineWidths: { area: 6 } } satisfies Partial<LegendConfig>
		const drawn = drawnSizeColumn(SIZE, stored)
		// A star outlined at 6 px is wider than the default circle…
		expect(drawn).toBeGreaterThan(drawnSizeColumn(SIZE, {}))
		// …and the estimate reserves exactly that column.
		expect(estimatedColumn(SIZE, stored)).toBe(drawn)
		expect(estimatedColumn(SIZE, stored)).toBeGreaterThan(estimatedColumn(SIZE, {}))
		// The legacy shared fields a saved chart holds read the same way.
		expect(estimatedColumn(SIZE, { auxLegendSwatchShape: 5, auxLegendSwatchStrokeWidth: 6 })).toBe(drawn)
	})

	it("a Color · Shape legend's size stored under its lead key sizes the glyphs in the estimate", () => {
		const COLOR_SHAPE = encodingsOf({ x: "x", y: "value", hue: "region", shape: "region", opacity: "tier" })
		const base = estimatedColumn(COLOR_SHAPE, {})
		const lead = estimatedColumn(COLOR_SHAPE, { swatchSizes: { hue: 14 } })
		expect(lead).toBeGreaterThan(base)
		// The size a saved chart kept under Shape's key reads the same.
		expect(estimatedColumn(COLOR_SHAPE, { swatchSizes: { shape: 14 } })).toBe(lead)
	})
})
