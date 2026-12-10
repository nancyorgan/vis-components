/* eslint-disable no-restricted-globals, @vc/use-wrapped-json-functions -- test support: each case edits its own deep copy of a composed chart; a refused build reports its problems as text */
import { cleanup, render } from "@testing-library/react"
import { Component, type ReactNode } from "react"

import { composeVisual, editVisual } from "../contexts/chartBuilder/lib/chartSpec"
import { getChartModeDef } from "../contexts/chartBuilder/lib/chartMode"
import { labelVaryByFilter, slotVaryByFilter } from "../contexts/chartBuilder/lib/legend/canShow"
import { PART_TAG, partPaint, type ModelPart } from "../contexts/chartBuilder/lib/legend/partTags"
import { LIGHT_THEME_BASE, SYSTEM_DARK_THEME, themeOf } from "../contexts/chartBuilder/lib/systemThemes"
import type { Theme, Visual } from "../contexts/chartBuilder/lib/types"
import { currentThemeIdAtom, loadedDatasetsAtom, themeAtom } from "../contexts/chartBuilder/store/atoms"
import { hydrateDraftFromVisual } from "../contexts/chartBuilder/store/saveVisual"
import { ChartCanvas } from "../contexts/chartBuilder/components/viz/ChartCanvas"
import { Legend } from "../contexts/chartBuilder/components/viz/Legend"
import { TestProvider, type TestStore } from "./TestProvider"
import { buildDataset } from "./fixtures"
import { installInMemoryLocalStorage } from "./localStorageShim"

/** The chart matrix the legend tests draw (`legendVsChart`, `drawnModel`):
 *  32 chart types, each with a case per "Vary by" a person can add to it,
 *  built through `composeVisual` / `editVisual` — the Visual the editor
 *  would save — and mounted on the whole canvas. Plus the readers that ask
 *  the canvas what it painted, part by part, from the `data-vc-part` tags
 *  (`lib/legend/partTags`).
 *
 *  A test file that mounts these must stub the measuring hook (happy-dom
 *  does no layout, and an unmeasured chart draws in a box too small for a
 *  chord):
 *
 *      vi.mock("react-use-measure", () => ({ default: () => [() => undefined,
 *        { width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0 },
 *        () => undefined] }))
 */

// ---------------------------------------------------------------------------
// The data

export const ID = "ds-legend-vs-chart"
export const FIELDS = [
	{ name: "row", inferredType: "categorical" as const },
	{ name: "year", inferredType: "categorical" as const },
	{ name: "item", inferredType: "categorical" as const },
	{ name: "grp", inferredType: "categorical" as const },
	{ name: "grp_to", inferredType: "categorical" as const },
	{ name: "sex", inferredType: "categorical" as const },
	{ name: "region", inferredType: "categorical" as const },
	{ name: "grade", inferredType: "ordinal" as const },
	{ name: "value", inferredType: "quantitative" as const },
	{ name: "value2", inferredType: "quantitative" as const },
	{ name: "value_lower", inferredType: "quantitative" as const },
	{ name: "value_upper", inferredType: "quantitative" as const },
	{ name: "span_low", inferredType: "quantitative" as const },
	{ name: "span_high", inferredType: "quantitative" as const },
	// A number that stays the same within each grp: a line's thickness by it.
	{ name: "grp_n", inferredType: "quantitative" as const },
]
export const ITEMS = ["i1", "i2", "i3", "i4", "i5"]
export const ROWS = ["2016", "2017", "2018", "2019"].flatMap((year, yi) =>
	["A", "B", "C"].flatMap((grp, gi) =>
		["F", "M"].map((sex, si) => {
			const value = 10 + yi * 3 + gi * 7 + si * 4 + ((yi * gi) % 3)
			return {
				row: `r${yi}${gi}${si}`,
				year,
				grp,
				grp_to: ["B", "C", "A"][(gi + yi) % 3] as string,
				sex,
				item: ITEMS[(yi + gi * 2 + si) % 5] as string,
				region: (yi + gi + si) % 2 ? "N" : "S",
				grade: `g${gi + 1}`,
				value: String(value),
				value2: String(5 + ((yi * 5 + gi * 3 + si * 7) % 11)),
				value_lower: String(value - 2 - si),
				value_upper: String(value + 3 + gi),
				span_low: String(value - 6),
				span_high: String(value + 5 + si),
				grp_n: String([12, 30, 48][gi]),
			}
		})
	)
)
export const DATASET = buildDataset({ id: ID, name: "d", fields: FIELDS, rows: ROWS })
export const DEPS = {
	fields: FIELDS.map((f) => ({ name: f.name, type: f.inferredType })),
	theme: LIGHT_THEME_BASE,
	latestVersionId: "v1",
	rows: ROWS,
	now: 1000,
}
/** The themes the matrix runs on, each in a test file of its own (one
 *  worker can't hold both runs).
 *  - `light`: the light theme, Color's levels each in their own color
 *    (`OWN`).
 *  - `fill-palette`: a theme with a fill palette of its own, Color left on
 *    the theme's palette. Every body that takes the fill palette on Auto
 *    then does (`colorAtThemePalette`: a radar polygon, a regression band,
 *    an area, a violin), which is where the renderers' follow rules part
 *    most from the marks' color. */
export type MatrixTheme = {
	id: string
	theme: Theme
	/** Color keeps the theme palette's colors: a case's own colors for
	 *  Color's levels (`ownHue`) are dropped. */
	themeColors: boolean
}
export const FILLS = ["#f7c6d3", "#c3dcf5", "#cbe8c9", "#fbe0b8", "#e2cdef", "#c9ece6", "#f1e6a8", "#dcdcdc"]
export const FILL_THEME: Theme = {
	...LIGHT_THEME_BASE,
	categoricalPalettes: [...LIGHT_THEME_BASE.categoricalPalettes, { id: "matrix-fills", name: "Fills", colors: FILLS }],
	defaultFillPaletteId: "matrix-fills",
}
export const LIGHT: MatrixTheme = { id: "light", theme: LIGHT_THEME_BASE, themeColors: false }
export const FILL_PALETTE: MatrixTheme = { id: "fill-palette", theme: FILL_THEME, themeColors: true }
/** The system dark theme, Color on its own palette: its neutrals, ink and
 *  backgrounds differ from the light theme's everywhere. */
export const DARK: MatrixTheme = { id: "dark", theme: themeOf(SYSTEM_DARK_THEME), themeColors: true }

export const LEVELS: Record<string, string[]> = {
	grp: ["A", "B", "C"],
	sex: ["F", "M"],
	region: ["N", "S"],
	year: ["2016", "2017", "2018", "2019"],
	item: ITEMS,
	grade: ["g1", "g2", "g3"],
}

/** Each level's own color, so a color names its level on chart and legend
 *  alike, and none is a theme neutral. */
export const OWN = ["#d81b60", "#1e88e5", "#43a047", "#fb8c00", "#8e24aa"]
export const ownColors = (field: string) =>
	Object.fromEntries((LEVELS[field] ?? []).map((l, i) => [l, OWN[i % OWN.length] as string]))

// ---------------------------------------------------------------------------
// The matrix

export type Case = { id: string; enc?: Record<string, string>; post?: (v: Visual) => void }
export type Chart = {
	id: string
	variation?: string
	base: Record<string, string>
	settings?: Record<string, unknown>
	/** The two variables the cases vary by. */
	A: string
	B: string
	extra?: Case[]
	/** Generic cases this chart skips (no such "Vary by" there). */
	skip?: string[]
}

export type Configs = Record<string, Record<string, unknown>>
export const cfg = (v: Visual) => v.channelConfigs as unknown as Configs
/** Color's levels in their own colors (`OWN`). */
export const ownHue = (field: string) => (v: Visual) => {
	const hue = cfg(v).hue
	if (hue?.kind === "categorical") cfg(v).hue = { ...hue, colors: ownColors(field) }
}
/** A pick no menu offers (decision 12): the case doesn't build. */
export class NotOffered extends Error {}

/** A part's "Vary by" set as its menu would set it: a pick the menu doesn't
 *  offer is no case (`NotOffered`). `stored`: as a pick already saved (one
 *  kept from another chart type), whatever the menu offers now. */
export const setSlot = (key: string, field: string | null, opts: { stored?: boolean } = {}) => (v: Visual) => {
	const c = cfg(v)
	if (field && !opts.stored) {
		const typeOf = (name: string) => FIELDS.find((f) => f.name === name)?.inferredType ?? "categorical"
		const mode = getChartModeDef(v.encodings, typeOf, v.channelConfigs, v.mapConfig)
		const offered = slotVaryByFilter({
			slot: key,
			canvas: mode.canvas,
			encodings: v.encodings,
			rows: ROWS,
			fields: FIELDS.map((f) => f.name),
			typeOf,
		})
		if (!offered(field)) throw new NotOffered(`${key} by ${field}`)
	}
	c.colorSlots = {
		...(c.colorSlots ?? {}),
		[key]: {
			field,
			singleColor: "#444444",
			hue: { kind: "categorical", colors: field ? ownColors(field) : {}, stackMode: "stack" },
			palette: null,
			paletteId: null,
		},
	}
}
/** The marks drawn as triangles (a glyph whose turn shows). */
const triangles = (v: Visual) => {
	;(cfg(v) as Record<string, unknown>).defaultShape = 2
}
export const setConn = (patch: Record<string, unknown>) => (v: Visual) => {
	cfg(v).connection = { ...(cfg(v).connection ?? {}), ...patch }
}
/** Data labels showing `value`, colored by `field`: one the Color row
 *  offers (`labelVaryByFilter`), else no case; `stored`, as a pick already
 *  saved. */
export const labelsBy = (field: string, opts: { stored?: boolean } = {}) => (v: Visual) => {
	if (!opts.stored) {
		const typeOf = (name: string) => FIELDS.find((f) => f.name === name)?.inferredType ?? "categorical"
		const mode = getChartModeDef(v.encodings, typeOf, v.channelConfigs, v.mapConfig)
		const offered = labelVaryByFilter({
			canvas: mode.canvas,
			encodings: v.encodings,
			configs: v.channelConfigs,
			rows: ROWS,
			fields: FIELDS.map((f) => f.name),
		})
		if (!offered(field)) throw new NotOffered(`labels by ${field}`)
	}
	const enc = (v as unknown as { dataLabelsEncodings?: Record<string, unknown> }).dataLabelsEncodings ?? {}
	;(v as unknown as { dataLabelsEncodings: Record<string, unknown> }).dataLabelsEncodings = {
		...enc,
		// Positioned as the bars are (year across, the value up).
		x: { field: "year" },
		y: { field: "value" },
		value: { field: "value" },
		hue: { field },
	}
}

export const both =
	(...fs: Array<(v: Visual) => void>) =>
	(v: Visual) => {
		for (const f of fs) f(v)
	}

export const GENERIC = (A: string, B: string): Case[] => [
	{ id: "none" },
	{ id: "color=A", enc: { hue: A }, post: ownHue(A) },
	{ id: "shape=A", enc: { shape: A } },
	{ id: "pattern=A", enc: { pattern: A } },
	{ id: "outlineColor=A", enc: { outlineHue: A } },
	{ id: "opacity=A", enc: { opacity: A } },
	{ id: "saturation=A", enc: { saturation: A } },
	{ id: "size=number", enc: { area: "value2" } },
	{ id: "color=A+shape=A", enc: { hue: A, shape: A }, post: ownHue(A) },
	{ id: "color=A+shape=B", enc: { hue: A, shape: B }, post: ownHue(A) },
	{ id: "color=A+pattern=A", enc: { hue: A, pattern: A }, post: ownHue(A) },
	{ id: "color=A+opacity=A", enc: { hue: A, opacity: A }, post: ownHue(A) },
	// Shading on another variable: each part Color reaches shades by B only
	// where its renderer hands the shaded color along.
	{ id: "color=A+saturation=B", enc: { hue: A, saturation: B }, post: ownHue(A) },
	{ id: "color=A+brightness=B", enc: { hue: A, brightness: B }, post: ownHue(A) },
	{ id: "color=number", enc: { hue: "value2" } },
]

export const LINE_PARTS = (A: string, B: string): Case[] => [
	{ id: "color=A+points off", enc: { hue: A }, post: both(ownHue(A), setConn({ pointSampling: "none" })) },
	{ id: "color=A+line one color", enc: { hue: A }, post: both(ownHue(A), setSlot("line", null)) },
	{ id: "line color=A (no Color)", post: setSlot("line", A) },
	{ id: "color=A+line color=B", enc: { hue: A }, post: both(ownHue(A), setSlot("line", B)) },
	{
		id: "line thickness=A",
		post: setConn({
			thickness: 2,
			thicknessField: A,
			thicknessByValue: Object.fromEntries((LEVELS[A] ?? []).map((l, i) => [l, 1 + i * 3])),
		}),
	},
	// A number the same along each line (one per grp): widths 1 to 6 px.
	{ id: "line thickness=number", post: setConn(LINE_THICKNESS_NUMBER) },
]
const LINE_THICKNESS_NUMBER = { thickness: 2, thicknessField: "grp_n", thicknessByValue: {}, thicknessRange: { min: 1, max: 6 } }
/** An area chart keeps its Line's color in the split-palette editor
 *  (`connection.lineColors`), not in `colorSlots.line`: a line chart's Line
 *  cases don't apply, but a slot left behind by a switch from a line chart
 *  can still be there. */
export const AREA_PARTS = (A: string, B: string): Case[] => [
	...LINE_PARTS(A, B).filter(
		(c) => c.id !== "line color=A (no Color)" && c.id !== "color=A+line color=B" && c.id !== "line thickness=number"
	),
	// The layers split by Color, so a number one per grp is one per layer.
	{ id: "color=A+line thickness=number", enc: { hue: A }, post: both(ownHue(A), setConn(LINE_THICKNESS_NUMBER)) },
	{ id: "stale line slot=A (from a line chart)", post: setSlot("line", A, { stored: true }) },
	{ id: "fill as line", enc: { hue: A }, post: both(ownHue(A), setConn({ fill: "line" })) },
	{ id: "color=A+point color=B", enc: { hue: A }, post: both(ownHue(A), setSlot("areaPointFill", B)) },
]

/** Color by a hierarchy's derived variables: Top-level group, Nesting depth. */
const derivedHue = (source: "rootGroup" | "depth") => (v: Visual) => {
	;(v.encodings as unknown as Record<string, unknown>).hue = { field: null, measureSource: source }
}
const DERIVED_HUE: Case[] = [
	{ id: "color=Top-level group", post: derivedHue("rootGroup") },
	{ id: "color=Nesting depth", post: derivedHue("depth") },
]

export const CHARTS: Chart[] = [
	{ id: "bar", variation: "Vertical bars", base: { x: "year", length: "value" }, A: "grp", B: "sex" },
	{ id: "bar-grouped", variation: "Vertical grouped bars", base: { x: "year", length: "value", hue: "region" }, A: "grp", B: "sex" },
	{ id: "bar-stacked", variation: "Vertical stacked bars", base: { x: "year", length: "value", hue: "region" }, A: "grp", B: "sex" },
	{ id: "bar-horizontal", variation: "Horizontal bars", base: { y: "year", length: "value" }, A: "grp", B: "sex" },
	{
		id: "bar-labels",
		variation: "Vertical grouped bars",
		base: { x: "year", length: "value", hue: "region" },
		A: "grp",
		B: "sex",
		// Only its label cases: the bars' own are the grouped bars'.
		skip: [
			"none",
			"color=A",
			"shape=A",
			"pattern=A",
			"outlineColor=A",
			"opacity=A",
			"saturation=A",
			"size=number",
			"color=A+shape=A",
			"color=A+shape=B",
			"color=A+pattern=A",
			"color=A+opacity=A",
			"color=A+saturation=B",
			"color=A+brightness=B",
			"color=number",
		],
		extra: [
			// Labels showing the value, colored by a variable of their own — one
			// that changes within a bar, so the Color row doesn't offer it: kept
			// from before, not in effect; then by the bars' own Color variable.
			{ id: "labels by A", post: labelsBy("grp", { stored: true }) },
			{ id: "labels by Color", post: labelsBy("region") },
		],
	},
	{
		id: "line",
		variation: "Line chart",
		base: { x: "year", y: "value", connection: "grp" },
		A: "grp",
		B: "sex",
		extra: LINE_PARTS("grp", "sex"),
	},
	{
		id: "area-stacked",
		variation: "Stacked area",
		base: { x: "year", length: "value", connection: "grp" },
		A: "grp",
		B: "sex",
		extra: AREA_PARTS("grp", "sex"),
	},
	{
		id: "area-overlay",
		variation: "Overlay area",
		base: { x: "year", length: "value", connection: "grp", hue: "grp" },
		A: "grp",
		B: "sex",
		extra: AREA_PARTS("grp", "sex"),
	},
	{
		id: "scatter",
		variation: "Scatter",
		base: { x: "value", y: "value2" },
		A: "grp",
		B: "sex",
		extra: [
			// Angle turns the points' glyphs (a triangle, so a turn shows): by a
			// category, alone and with Color on it; by a number.
			{ id: "angle=A", enc: { angle: "grp" }, post: triangles },
			{ id: "color=A+angle=A", enc: { hue: "grp", angle: "grp" }, post: both(ownHue("grp"), triangles) },
			{ id: "angle=number", enc: { angle: "value" }, post: triangles },
			// A number on the points' outline thickness: a range of widths.
			{
				id: "outline thickness=number",
				post: (v) => {
					cfg(v).shape = { ...(cfg(v).shape ?? {}), outlineWidth: 1, outlineWidthField: "value2", outlineWidthByValue: {}, outlineWidthRange: { min: 0.5, max: 4 } }
				},
			},
		],
	},
	{
		id: "scatter-regression",
		variation: "Scatter",
		base: { x: "value", y: "value2" },
		// A regression line and its band per Color level.
		settings: { channelConfigs: { x: { regression: { enabled: true, perGroup: true, groupField: "grp", showCi: true } } } },
		A: "grp",
		B: "sex",
		extra: [
			{
				id: "color=A+regression by A",
				enc: { hue: "grp" },
				post: both(setSlot("regressionStroke", "grp"), setSlot("regressionCiFill", "grp")),
			},
		],
	},
	{ id: "bubble", variation: "Bubble", base: { x: "value", y: "value2", area: "value" }, A: "grp", B: "sex" },
	{ id: "dumbbell", variation: "Dumbbell", base: { y: "grp", x: "value", hue: "sex" }, A: "sex", B: "region" },
	{
		id: "lollipop",
		variation: "Scatter",
		base: { x: "year", y: "value" },
		settings: { channelConfigs: { connection: { axisStem: "x-axis" } } },
		A: "grp",
		B: "sex",
		extra: [{ id: "color=A+stem color=B", enc: { hue: "grp" }, post: both(ownHue("grp"), setSlot("stem", "sex")) }],
	},
	{
		id: "radar-polygon",
		variation: "Radar polygon",
		base: { angle: "year", r: "value", connection: "grp" },
		A: "grp",
		B: "sex",
		extra: LINE_PARTS("grp", "sex"),
	},
	{
		id: "radar-filled",
		variation: "Filled radar",
		base: { angle: "year", r: "value", connection: "grp" },
		A: "grp",
		B: "sex",
		extra: [
			...LINE_PARTS("grp", "sex"),
			{ id: "color=A+polygon fill one color", enc: { hue: "grp" }, post: both(ownHue("grp"), setSlot("polygonFill", null)) },
		],
	},
	{ id: "radar-dots", variation: "Radar (dots)", base: { angle: "year", r: "value" }, A: "grp", B: "sex" },
	{
		id: "combo-bars-line",
		variation: "Bars and line",
		base: { x: "year", length: "value", y: "value2", connection: "grp" },
		A: "grp",
		B: "sex",
		extra: LINE_PARTS("grp", "sex"),
	},
	{
		id: "combo-bars-points",
		variation: "Bars and points",
		base: { x: "year", length: "value", y: "value2" },
		A: "grp",
		B: "sex",
		// A Line color kept from when the chart had a line: no line is drawn,
		// so it is not in effect and the points draw their own color.
		extra: [{ id: "leftover line color", post: setSlot("line", "grp", { stored: true }) }],
	},
	// A cell holds one row per level of its row variable only: the heatmaps
	// vary by that, so each cell has one color to show.
	{ id: "heatmap", variation: "Tile heatmap", base: { x: "year", y: "region", hue: "value" }, A: "region", B: "sex" },
	{
		id: "heatmap-categorical",
		variation: "Categorical tile heatmap",
		base: { x: "year", y: "region", hue: "region" },
		A: "region",
		B: "sex",
	},
	{ id: "pie", variation: "Single pie", base: { angle: "value" }, A: "grp", B: "sex" },
	{
		id: "histogram",
		base: { x: "value" },
		settings: { channelConfigs: { x: { histogram: { enabled: true, showRug: true } } } },
		A: "grp",
		B: "sex",
	},
	{ id: "box", variation: "Box plot (vertical)", base: { x: "grp", y: "value" }, A: "grp", B: "sex" },
	{ id: "violin", variation: "Violin (vertical)", base: { x: "grp", y: "value" }, A: "grp", B: "sex" },
	{ id: "density", variation: "Filled density curve", base: { x: "value" }, A: "grp", B: "sex" },
	{
		id: "hexbin",
		variation: "Hexbin",
		base: { x: "value", y: "value2" },
		// Coarse hexagons, so they hold different counts of the 24 points.
		settings: { channelConfigs: { hexbin: { binCount: 4 } } },
		A: "grp",
		B: "sex",
	},
	{
		id: "vector-field",
		variation: "Vector field",
		base: { x: "value", y: "value2", length: "value", angle: "value2" },
		A: "grp",
		B: "sex",
		extra: [
			// A number on the segments' thickness: a range of widths.
			{
				id: "segment thickness=number",
				post: (v) => {
					cfg(v).length = { ...(cfg(v).length ?? {}), segmentThicknessField: "value2", segmentThicknessByValue: {}, segmentThicknessRange: { min: 1, max: 6 } }
				},
			},
		],
	},
	{ id: "error-bars", variation: "Points with error bars", base: {}, A: "grp", B: "sex" },
	{
		id: "range-bars",
		variation: "Range bars",
		base: { x: "row" },
		settings: { channelConfigs: { interval: { pairs: [{ from: "span_low", to: "span_high" }] } } },
		A: "grp",
		B: "sex",
	},
	{ id: "treemap", variation: "Treemap", base: { area: "value", connection: "item" }, A: "grp", B: "sex", extra: DERIVED_HUE },
	{ id: "packed-circles", variation: "Packed circles", base: { area: "value", connection: "item" }, A: "grp", B: "sex" },
	{ id: "sunburst", variation: "Sunburst", base: { area: "value", connection: "item" }, A: "grp", B: "sex", extra: DERIVED_HUE },
	{
		id: "sankey",
		variation: "Sankey diagram",
		base: { area: "value", connection: "grp" },
		settings: { channelConfigs: { connection: { flowTargetField: "sex" } } },
		A: "grp",
		B: "sex",
	},
	{
		id: "chord",
		variation: "Chord diagram",
		base: { area: "value", connection: "grp" },
		settings: { channelConfigs: { connection: { flowTargetField: "grp_to" } } },
		A: "grp",
		B: "sex",
	},
]

// ---------------------------------------------------------------------------
// Building and mounting

/** The chart as its variation makes it — then the case's "Vary by"s added
 *  to it, as a person adds one to a chart they have. */
export const composeBase = (chart: Chart, mt: MatrixTheme = LIGHT): { visual: Visual | null; problems: string } => {
	try {
		const { visual, problems } = composeVisual(
			{
				datasetId: ID,
				folderId: null,
				name: "t",
				variation: chart.variation,
				encodings: chart.base,
				settings: chart.settings,
			} as never,
			{ ...DEPS, theme: mt.theme }
		)
		return problems.length ? { visual: null, problems: JSON.stringify(problems) } : { visual, problems: "" }
	} catch (e) {
		return { visual: null, problems: String(e) }
	}
}

export const compose = (base: Visual, c: Case, mt: MatrixTheme = LIGHT): { visual: Visual | null; problems: string } => {
	let v = base
	if (c.enc && Object.keys(c.enc).length > 0) {
		try {
			// The edit's encodings are the chart's whole set: the base's, plus the case's.
			const kept = Object.fromEntries(
				Object.entries(base.encodings)
					.map(([k, e]) => [k, (e as { field?: string | null } | undefined)?.field ?? null] as const)
					.filter((kv): kv is readonly [string, string] => kv[1] !== null)
			)
			const { visual, problems } = editVisual(base, { encodings: { ...kept, ...c.enc } } as never, { ...DEPS, theme: mt.theme })
			if (problems.length) return { visual: null, problems: JSON.stringify(problems) }
			v = visual
		} catch (e) {
			return { visual: null, problems: String(e) }
		}
	}
	const out = structuredClone(v)
	const hueColors = structuredClone(cfg(out).hue?.colors)
	try {
		c.post?.(out)
	} catch (e) {
		if (e instanceof NotOffered) return { visual: null, problems: `not offered: ${e.message}` }
		throw e
	}
	const hue = cfg(out).hue
	if (mt.themeColors && hue) cfg(out).hue = { ...hue, colors: hueColors }
	return { visual: out, problems: "" }
}

export const withLegend = (v: Visual, patch: Record<string, unknown>): Visual => ({
	...v,
	legendConfig: { ...(v.legendConfig as object), ...patch } as Visual["legendConfig"],
})

/** A chart's cases: the generic ones it doesn't skip, then its own. */
export const casesOf = (chart: Chart): Case[] =>
	[...GENERIC(chart.A, chart.B), ...(chart.extra ?? [])].filter((c) => !chart.skip?.includes(c.id))

export const init =
	(visual: Visual, mt: MatrixTheme = LIGHT) =>
	(s: TestStore) => {
		s.set(loadedDatasetsAtom, { [ID]: DATASET })
		hydrateDraftFromVisual(s.get, s.set, visual)
		if (mt !== LIGHT) {
			// Not in the themes list: the current theme falls back to this one.
			s.set(themeAtom, mt.theme)
			s.set(currentThemeIdAtom, "matrix-theme-not-listed")
		}
	}

/** A chart that throws is a finding, not a blank: the boundary writes the
 *  error where the test reads it. */
export class Catch extends Component<{ children: ReactNode }, { error: string | null }> {
	state = { error: null as string | null }
	static getDerivedStateFromError(e: unknown) {
		return { error: String(e instanceof Error ? (e.stack ?? e.message) : e) }
	}
	render() {
		return this.state.error ? <div data-render-error={this.state.error} /> : this.props.children
	}
}

/** The whole canvas — chart and legend — for a chart, with `probes` (hooks
 *  read into data attributes) mounted beside it in the same store. */
export const mountCanvas = (visual: Visual, probes?: ReactNode, mt: MatrixTheme = LIGHT) => {
	installInMemoryLocalStorage()
	const { container } = render(
		<TestProvider initializeState={init(visual, mt)}>
			<Catch>
				{probes}
				<div style={{ width: 800, height: 600 }}>
					<ChartCanvas />
				</div>
			</Catch>
		</TestProvider>
	)
	return container
}

export const legendHtml = (visual: Visual, mt: MatrixTheme = LIGHT): string => {
	installInMemoryLocalStorage()
	const { container } = render(
		<TestProvider initializeState={init(visual, mt)}>
			<Legend />
		</TestProvider>
	)
	const html = container.innerHTML
	cleanup()
	return html
}

// ---------------------------------------------------------------------------
// Reading paint

/** A color as `#rrggbb`, or "pattern" for a tile, or null for no paint. */
export const color = (raw: string | null | undefined): string | null => {
	if (raw == null) return null
	const s = raw.trim().toLowerCase()
	if (s === "" || s === "none" || s === "transparent") return null
	if (s.startsWith("url(")) return "pattern"
	const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(s)
	if (rgb) {
		if (rgb[4] !== undefined && Number(rgb[4]) === 0) return null
		return `#${[rgb[1], rgb[2], rgb[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`
	}
	if (/^#[0-9a-f]{3}$/.test(s)) return `#${[...s.slice(1)].map((ch) => ch + ch).join("")}`
	return s
}

/** The paint an SVG node shows for `attr`, inherited from its groups. */
export const paintOf = (el: Element, attr: "fill" | "stroke"): string | null => {
	for (let n: Element | null = el; n && n.tagName.toLowerCase() !== "svg"; n = n.parentElement) {
		const own = n.getAttribute(attr) ?? (n as HTMLElement).style?.getPropertyValue(attr) ?? null
		if (own) return own
	}
	// SVG's default fill is black; a stroke defaults to none.
	return attr === "fill" ? "#000000" : null
}

export type ChartPaint = {
	parts: Map<ModelPart, Set<string>>
	/** Every color painted, pattern tiles' inks included. */
	all: Set<string>
	/** Each part's colors, its pattern tiles' inks included. */
	inks: Map<ModelPart, Set<string>>
	/** Each part's turns (a glyph's `rotate(…)`, degrees). */
	turns: Map<ModelPart, Set<string>>
}

/** What the chart painted, part by part, from its tags (legend excluded). */
export const readChart = (container: Element): ChartPaint => {
	const parts = new Map<ModelPart, Set<string>>()
	const inks = new Map<ModelPart, Set<string>>()
	const turns = new Map<ModelPart, Set<string>>()
	const all = new Set<string>()
	for (const el of container.querySelectorAll(`[${PART_TAG}]`)) {
		if (el.closest("[data-legend-root]") || el.closest("defs")) continue
		const turn = /rotate\(([-\d.e]+)/.exec(el.getAttribute("transform") ?? "")?.[1]
		for (const part of (el.getAttribute(PART_TAG) ?? "").split(/\s+/).filter(Boolean) as ModelPart[]) {
			const set = parts.get(part) ?? new Set<string>()
			parts.set(part, set)
			if (turn !== undefined) {
				const t = turns.get(part) ?? new Set<string>()
				turns.set(part, t)
				t.add(String(Math.round(Number(turn))))
			}
			// A group carrying the tag paints through its leaves.
			const leaves = el.tagName.toLowerCase() === "g" ? [...el.querySelectorAll("rect,path,circle,line,polygon,polyline,ellipse,text")] : [el]
			for (const leaf of leaves.length > 0 ? leaves : [el]) {
				// A "Mark mean" point is drawn like a point but decodes nothing.
				if (leaf.closest("[data-box-mean]")) continue
				const want = partPaint(part)
				// A part may paint in the other attribute (a sankey link is a
				// stroke): read that one when the expected one is empty.
				const raw = color(paintOf(leaf, want)) ? paintOf(leaf, want) : paintOf(leaf, want === "fill" ? "stroke" : "fill")
				const stops = gradientStopsOf(leaf, raw)
				const c = stops ? null : color(raw)
				const inkSet = inks.get(part) ?? new Set<string>()
				inks.set(part, inkSet)
				for (const stop of stops ?? []) {
					set.add(stop)
					all.add(stop)
					inkSet.add(stop)
				}
				if (c) {
					set.add(c)
					all.add(c)
					inkSet.add(c)
				}
				for (const ink of patternInks(leaf, raw)) {
					all.add(ink)
					inkSet.add(ink)
				}
			}
		}
	}
	return { parts, all, inks, turns }
}

/** The colors a `url(#id)` paint shows when it names a gradient (a line
 *  colored along its length), else null. */
export const gradientStopsOf = (el: Element, raw: string | null): string[] | null => {
	const id = /url\(#([^)]+)\)/.exec(raw ?? "")?.[1]
	if (!id) return null
	const g = el.ownerDocument.getElementById(id)
	if (!g || g.tagName.toLowerCase() !== "lineargradient") return null
	return [...g.querySelectorAll("stop")]
		.map((stop) => color(stop.getAttribute("stop-color")))
		.filter((c): c is string => !!c && c !== "pattern")
}

export const patternInks = (el: Element, raw: string | null): string[] => {
	const id = /url\(#([^)]+)\)/.exec(raw ?? "")?.[1]
	if (!id) return []
	const pat = el.ownerDocument.getElementById(id)
	if (!pat) return []
	return [...pat.querySelectorAll("*")]
		.flatMap((n) => [color(n.getAttribute("fill")), color(n.getAttribute("stroke"))])
		.filter((c): c is string => !!c && c !== "pattern")
}

/** What the canvas painted for one part: each look's distinct values. */
export type PartLooks = {
	/** The part's color, in the attribute it paints (`partPaint`). */
	color: Set<string>
	/** Pattern tiles filling it. */
	pattern: Set<string>
	opacity: Set<string>
	thickness: Set<string>
	dash: Set<string>
	/** A point's glyph and size: its path, or a circle's radius. */
	glyph: Set<string>
}

const attrUp = (el: Element, name: string): string | null => {
	for (let n: Element | null = el; n && n.tagName.toLowerCase() !== "svg"; n = n.parentElement) {
		const v = n.getAttribute(name)
		if (v !== null) return v
	}
	return null
}

/** The looks the canvas painted, part by part, from the tags (the legend
 *  and the `defs` left out; a "Mark mean" point is no data mark). */
export const readParts = (container: Element): Map<ModelPart, PartLooks> => {
	const out = new Map<ModelPart, PartLooks>()
	for (const el of container.querySelectorAll(`[${PART_TAG}]`)) {
		if (el.closest("[data-legend-root]") || el.closest("defs") || el.closest("[data-box-mean]")) continue
		const leaves =
			el.tagName.toLowerCase() === "g" ? [...el.querySelectorAll("rect,path,circle,line,polygon,polyline,ellipse,text")] : [el]
		for (const part of (el.getAttribute(PART_TAG) ?? "").split(/\s+/).filter(Boolean) as ModelPart[]) {
			const looks: PartLooks = out.get(part) ?? {
				color: new Set(),
				pattern: new Set(),
				opacity: new Set(),
				thickness: new Set(),
				dash: new Set(),
				glyph: new Set(),
			}
			out.set(part, looks)
			const want = partPaint(part)
			for (const leaf of leaves.length > 0 ? leaves : [el]) {
				const raw = color(paintOf(leaf, want)) ? paintOf(leaf, want) : paintOf(leaf, want === "fill" ? "stroke" : "fill")
				const stops = gradientStopsOf(leaf, raw)
				const c = stops ? null : color(raw)
				for (const stop of stops ?? []) looks.color.add(stop)
				if (c === "pattern") looks.pattern.add((raw ?? "").replace(/^url\(#|\)$/g, ""))
				else if (c) looks.color.add(c)
				const paintAttr = color(paintOf(leaf, want)) ? want : want === "fill" ? "stroke" : "fill"
				looks.opacity.add(
					`${attrUp(leaf, paintAttr === "fill" ? "fill-opacity" : "stroke-opacity") ?? "1"}×${attrUp(leaf, "opacity") ?? "1"}`
				)
				if (paintAttr === "stroke") {
					looks.thickness.add(attrUp(leaf, "stroke-width") ?? "1")
					looks.dash.add(attrUp(leaf, "stroke-dasharray") ?? "none")
				}
				const t = leaf.tagName.toLowerCase()
				if (part === "pointFill") looks.glyph.add(t === "circle" ? `r${leaf.getAttribute("r")}` : (leaf.getAttribute("d") ?? t))
			}
		}
	}
	return out
}
