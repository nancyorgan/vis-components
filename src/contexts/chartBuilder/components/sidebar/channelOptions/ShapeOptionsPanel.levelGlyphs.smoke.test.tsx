import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { buildDataset as buildDatasetFixture } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import {
	DEFAULT_DATA_LABELS_CONFIG,
	DEFAULT_SHAPE_CONFIG,
	type CustomGlyph,
} from "../../../lib/channelConfig"
import { CUSTOM_GLYPH_BASE } from "../../../lib/customGlyphs"
import { DEFAULT_LABELS_CONFIG, DEFAULT_LEGEND_CONFIG } from "../../../lib/labelsConfig"
import { SHAPE_PALETTE, symbolPath } from "../../../lib/scales"
import {
	emptyDataLabelsEncodings,
	emptyEncodings,
	type Dataset,
	type Encodings,
	type FieldType,
} from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDataLabelsConfigAtom,
	currentDataLabelsEncodingsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentLegendConfigAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "../../../store/atoms"
import { Legend } from "../../viz/Legend"
import { ScatterPlot } from "../../viz/ScatterPlot"

import { shapeName } from "./glyphShared"
import { ShapeOptionsPanel } from "./ShapeOptionsPanel"

/** The Shape panel's per-level picker shows selected the glyph the chart and
 *  the legend draw, for every level. The report: `year` (2019 … 2031,
 *  thirteen levels) on Shape, 2027 and 2028 picked by hand. The picker
 *  cycled the six built-ins, but every unpicked level past the sixth drew a
 *  circle on the chart and in the legend (2030: a star in the picker, a
 *  circle in the figure). */

const DATASET_ID = "ds-shape-level-glyphs"
const YEARS = Array.from({ length: 13 }, (_, i) => String(2019 + i))
const CUSTOM: CustomGlyph[] = [
	{ kind: "text", text: "Q" },
	{ kind: "text", text: "Zz" },
]
const OVERRIDES = { "2027": 2, "2028": CUSTOM_GLYPH_BASE + 1 }

const buildDataset = (type: FieldType): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "years",
		filename: "years.csv",
		fields: [
			{ name: "year", inferredType: type },
			{ name: "pos", inferredType: "quantitative" },
			{ name: "count", inferredType: "quantitative" },
		],
		// `pos` spreads the marks left to right in level order, so each mark
		// is found by its x whatever the year's type.
		rows: YEARS.map((year, i) => ({ year, pos: String(i), count: String(10 + i) })),
	})

const mount = (type: FieldType, extra: Partial<Encodings> = {}) => {
	installInMemoryLocalStorage()
	const dataset = buildDataset(type)
	const encodings: Encodings = {
		...emptyEncodings(),
		x: { field: "pos" },
		y: { field: "count" },
		shape: { field: "year" },
		...extra,
	}
	const init = (snap: TestStore) => {
		snap.set(loadedDatasetsAtom, { [DATASET_ID]: dataset })
		snap.set(currentDatasetIdAtom, DATASET_ID)
		snap.set(previewVersionIdAtom, null)
		snap.set(currentEncodingsAtom, encodings)
		snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
		snap.set(currentLegendConfigAtom, DEFAULT_LEGEND_CONFIG)
		snap.set(currentDataLabelsConfigAtom, DEFAULT_DATA_LABELS_CONFIG)
		snap.set(currentDataLabelsEncodingsAtom, emptyDataLabelsEncodings())
		snap.set(currentFieldOverridesAtom, {})
		snap.set(currentFieldLevelOrdersAtom, {})
		snap.set(currentChannelConfigsAtom, (prev) => ({
			...prev,
			shape: {
				...DEFAULT_SHAPE_CONFIG,
				...prev.shape,
				overrides: OVERRIDES,
				customGlyphs: CUSTOM,
			},
		}))
	}
	const { container } = render(
		<TestProvider initializeState={init}>
			<div data-part="panel">
				<ShapeOptionsPanel />
			</div>
			<div data-part="chart" style={{ width: 800, height: 500 }}>
				<ScatterPlot />
			</div>
			<div data-part="legend">
				<Legend />
			</div>
		</TestProvider>
	)
	const part = (name: string) =>
		container.querySelector<HTMLElement>(`[data-part="${name}"]`)!
	return { panel: part("panel"), chart: part("chart"), legend: part("legend") }
}

afterEach(cleanup)

/** A glyph, named the same way on every side: "symbol:<palette index>" or
 *  "text:<the custom glyph's text>". Built-in symbols are told apart by
 *  their path's command letters, which differ for each of the six and don't
 *  depend on the radius. */
const commands = (d: string) => d.replace(/[^A-Za-z]/g, "")
const SYMBOL_COMMANDS = SHAPE_PALETTE.map((_, k) => commands(symbolPath(k, 5)))
const glyphOf = (el: Element | null | undefined): string | null => {
	if (!el) return null
	if (el.tagName.toLowerCase() === "text") return `text:${el.textContent}`
	const k = SYMBOL_COMMANDS.indexOf(commands(el.getAttribute("d") ?? ""))
	return k < 0 ? null : `symbol:${k}`
}

/** What each level's row shows selected. */
const pickerGlyphs = (panel: HTMLElement): string[] =>
	YEARS.map((v) => {
		const first = panel.querySelector(`button[aria-label="${shapeName(0)} for ${v}"]`)
		const chips = first?.parentElement
		const pressed = chips?.querySelectorAll('button[aria-pressed="true"]') ?? []
		expect(pressed, `one selected glyph for ${v}`).toHaveLength(1)
		const label = pressed[0]!.getAttribute("aria-label") ?? ""
		const custom = /^Custom shape "(.*)"$/.exec(label)
		if (custom) return `text:${custom[1]}`
		const k = SHAPE_PALETTE.findIndex((_, i) => label === `${shapeName(i)} for ${v}`)
		return `symbol:${k}`
	})

/** The chart's marks, left to right (= level order). */
const markGlyphs = (chart: HTMLElement): Array<string | null> => {
	const customTexts = new Set(CUSTOM.map((g) => (g.kind === "text" ? g.text : "")))
	const marks = [...chart.querySelectorAll('path[transform^="translate("], text[transform^="translate("]')]
		.filter((el) =>
			el.tagName.toLowerCase() === "text"
				? customTexts.has(el.textContent ?? "")
				: glyphOf(el) !== null
		)
		.map((el) => ({
			x: Number(/translate\(([-\d.e]+)/.exec(el.getAttribute("transform") ?? "")?.[1]),
			glyph: glyphOf(el),
		}))
		.sort((a, b) => a.x - b.x)
	return marks.map((m) => m.glyph)
}

/** Each level's legend swatch. */
const legendGlyphs = (legend: HTMLElement): Array<string | null> =>
	YEARS.map((v) => {
		const label = legend.querySelector(`[data-legend-label="${v}"]`)
		return glyphOf(label?.parentElement?.querySelector("svg path, svg text"))
	})

const EXPECTED = [
	"symbol:0", "symbol:1", "symbol:2", "symbol:3", "symbol:4", "symbol:5",
	"symbol:0", "symbol:1",
	"symbol:2", // 2027, picked
	"text:Zz", // 2028, picked: a custom glyph
	"symbol:4", "symbol:5", "symbol:0",
]

describe("Shape panel — a level's selected glyph is the glyph drawn", () => {
	const cases: Array<{ label: string; type: FieldType; extra?: Partial<Encodings> }> = [
		{ label: "numeric year (quantitative)", type: "quantitative" },
		{ label: "ordinal year", type: "ordinal" },
		{ label: "categorical year", type: "categorical" },
		{
			label: "year on Shape and Size (the combined legend)",
			type: "ordinal",
			extra: { area: { field: "year" } },
		},
	]
	for (const { label, type, extra } of cases) {
		it(`${label}: picker, marks and legend agree on all 13 levels`, () => {
			const { panel, chart, legend } = mount(type, extra)
			const picker = pickerGlyphs(panel)
			expect(picker).toEqual(EXPECTED)
			expect(markGlyphs(chart)).toEqual(picker)
			expect(legendGlyphs(legend)).toEqual(picker)
		})
	}
})
