/* eslint-disable @vc/use-wrapped-json-functions, no-restricted-globals -- a test: the ledger is plain JSON on disk, and each case edits its own deep copy of a composed chart */
import { cleanup, render } from "@testing-library/react"
import { Component, type ReactNode } from "react"
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { afterAll, afterEach, describe, expect, it, vi } from "vitest"

import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { composeVisual, editVisual } from "../../../lib/chartSpec"
import { PART_TAG, partPaint, type ModelPart } from "../../../lib/legend/partTags"
import { LIGHT_THEME_BASE } from "../../../lib/systemThemes"
import type { Visual } from "../../../lib/types"
import { loadedDatasetsAtom } from "../../../store/atoms"
import { hydrateDraftFromVisual } from "../../../store/saveVisual"
import { useLegendPanelModel } from "../../sidebar/legend/useLegendPanelModel"
import { ChartCanvas } from "../ChartCanvas"
import { Legend } from "../Legend"

/** THE LEGEND AGAINST THE CHART. A legend decodes what the chart DREW, so
 *  this test mounts the whole canvas (chart and legend together) for a
 *  matrix of charts × "Vary by"s and checks the legend against what the
 *  chart painted. What the chart painted is read from the `data-vc-part`
 *  tags every renderer puts on its marks (`lib/legend/partTags`).
 *
 *  The rules (APPLICATION.md §8, Nancy's model, 2026-12-09): visual
 *  elements get a "Vary by" so they can vary by a variable; what varies
 *  gets a legend to decode it; what doesn't vary needs none; things on one
 *  variable may combine into one legend; any of them may be hidden.
 *
 *  Checks, each named in the ledger:
 *  - `chart-threw`: the chart or legend threw while drawing.
 *  - `untagged`: the chart painted no tagged mark (the test can't see it).
 *  - `swatch-part-not-drawn` (rule 1): a composite swatch draws a part the
 *    chart did not paint (an area patch on a chart that drew only lines;
 *    a line across a swatch where no line was drawn).
 *  - `swatch-color-not-drawn` (rule 2): a swatch color that tells levels
 *    apart is not a color the chart painted (for a composite swatch: not
 *    the color that part painted).
 *  - `undecoded` (rule 3): a part painted in several colors that no single
 *    legend shows.
 *  - `decodes-nothing` (rule 3): a legend whose levels all look the same.
 *  - `one-variable-twice` (rule 4): with combining on, two legends carry
 *    the same title (one variable, two legends).
 *  - `hide-does-nothing` (rule 6): ticking a "Legends shown" box off leaves
 *    the legend unchanged.
 *
 *  Not checked: position and stacking (happy-dom does no layout), shape and
 *  size decoding (glyph paths differ by size on the chart), gradient
 *  legends' colors, and maps (their geometry loads asynchronously).
 *
 *  THE LEDGER (`legendVsChart.ledger.json`) lists today's known failures,
 *  keyed `chart › case › check › subject`. A failure not in it fails the
 *  test; so does an entry that no longer fails (take it out — the rebuild
 *  is working). To rewrite the ledger from the code as it is:
 *  `LEGEND_LEDGER=write npx vitest run legendVsChart`. */

// happy-dom does no layout, so every measured box is 0 × 0 and the chart
// falls back to a box too small for some layouts (a chord draws nothing).
// Every measurement here answers 800 × 500.
vi.mock("react-use-measure", () => ({
	default: () => [
		() => undefined,
		{ width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0 },
		() => undefined,
	],
}))

const LEDGER_PATH = resolve(process.cwd(), "src/contexts/chartBuilder/components/viz/legend/legendVsChart.ledger.json")
const WRITE = process.env.LEGEND_LEDGER === "write"
const ONLY = process.env.LEGEND_ONLY ?? ""
/** `LEGEND_DUMP=<case id>` (with `LEGEND_ONLY=<chart>`) writes that case's
 *  legend and chart markup to `LEGEND_DUMP_OUT` (default: stdout). */
const DUMP = process.env.LEGEND_DUMP ?? ""
const ledger: Record<string, string> = existsSync(LEDGER_PATH)
	? (JSON.parse(readFileSync(LEDGER_PATH, "utf8")) as Record<string, string>)
	: {}
const found: Record<string, string> = {}

afterEach(cleanup)

// ---------------------------------------------------------------------------
// The data

const ID = "ds-legend-vs-chart"
const FIELDS = [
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
]
const ITEMS = ["i1", "i2", "i3", "i4", "i5"]
const ROWS = ["2016", "2017", "2018", "2019"].flatMap((year, yi) =>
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
			}
		})
	)
)
const DATASET = buildDataset({ id: ID, name: "d", fields: FIELDS, rows: ROWS })
const DEPS = {
	fields: FIELDS.map((f) => ({ name: f.name, type: f.inferredType })),
	theme: LIGHT_THEME_BASE,
	latestVersionId: "v1",
	rows: ROWS,
	now: 1000,
}
const LEVELS: Record<string, string[]> = {
	grp: ["A", "B", "C"],
	sex: ["F", "M"],
	region: ["N", "S"],
	year: ["2016", "2017", "2018", "2019"],
	item: ITEMS,
	grade: ["g1", "g2", "g3"],
}

/** Each level's own color, so a color names its level on chart and legend
 *  alike, and none is a theme neutral. */
const OWN = ["#d81b60", "#1e88e5", "#43a047", "#fb8c00", "#8e24aa"]
const ownColors = (field: string) =>
	Object.fromEntries((LEVELS[field] ?? []).map((l, i) => [l, OWN[i % OWN.length] as string]))

// ---------------------------------------------------------------------------
// The matrix

type Case = { id: string; enc?: Record<string, string>; post?: (v: Visual) => void }
type Chart = {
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

type Configs = Record<string, Record<string, unknown>>
const cfg = (v: Visual) => v.channelConfigs as unknown as Configs
/** Color's levels in their own colors (`OWN`). */
const ownHue = (field: string) => (v: Visual) => {
	const hue = cfg(v).hue
	if (hue?.kind === "categorical") cfg(v).hue = { ...hue, colors: ownColors(field) }
}
const setSlot = (key: string, field: string | null) => (v: Visual) => {
	const c = cfg(v)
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
const setConn = (patch: Record<string, unknown>) => (v: Visual) => {
	cfg(v).connection = { ...(cfg(v).connection ?? {}), ...patch }
}
const both =
	(...fs: Array<(v: Visual) => void>) =>
	(v: Visual) => {
		for (const f of fs) f(v)
	}

const GENERIC = (A: string, B: string): Case[] => [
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
	{ id: "color=number", enc: { hue: "value2" } },
]

const LINE_PARTS = (A: string, B: string): Case[] => [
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
]
/** An area chart keeps its Line's color in the split-palette editor
 *  (`connection.lineColors`), not in `colorSlots.line`: a line chart's Line
 *  cases don't apply, but a slot left behind by a switch from a line chart
 *  can still be there. */
const AREA_PARTS = (A: string, B: string): Case[] => [
	...LINE_PARTS(A, B).filter((c) => c.id !== "line color=A (no Color)" && c.id !== "color=A+line color=B"),
	{ id: "stale line slot=A (from a line chart)", post: setSlot("line", A) },
	{ id: "fill as line", enc: { hue: A }, post: both(ownHue(A), setConn({ fill: "line" })) },
	{ id: "color=A+point color=B", enc: { hue: A }, post: both(ownHue(A), setSlot("areaPointFill", B)) },
]

const CHARTS: Chart[] = [
	{ id: "bar", variation: "Vertical bars", base: { x: "year", length: "value" }, A: "grp", B: "sex" },
	{ id: "bar-grouped", variation: "Vertical grouped bars", base: { x: "year", length: "value", hue: "region" }, A: "grp", B: "sex" },
	{ id: "bar-stacked", variation: "Vertical stacked bars", base: { x: "year", length: "value", hue: "region" }, A: "grp", B: "sex" },
	{ id: "bar-horizontal", variation: "Horizontal bars", base: { y: "year", length: "value" }, A: "grp", B: "sex" },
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
	{ id: "scatter", variation: "Scatter", base: { x: "value", y: "value2" }, A: "grp", B: "sex" },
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
	{ id: "combo-bars-points", variation: "Bars and points", base: { x: "year", length: "value", y: "value2" }, A: "grp", B: "sex" },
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
	{ id: "hexbin", variation: "Hexbin", base: { x: "value", y: "value2" }, A: "grp", B: "sex" },
	{ id: "vector-field", variation: "Vector field", base: { x: "value", y: "value2", length: "value", angle: "value2" }, A: "grp", B: "sex" },
	{ id: "error-bars", variation: "Points with error bars", base: {}, A: "grp", B: "sex" },
	{
		id: "range-bars",
		variation: "Range bars",
		base: { x: "row" },
		settings: { channelConfigs: { interval: { pairs: [{ from: "span_low", to: "span_high" }] } } },
		A: "grp",
		B: "sex",
	},
	{ id: "treemap", variation: "Treemap", base: { area: "value", connection: "item" }, A: "grp", B: "sex" },
	{ id: "packed-circles", variation: "Packed circles", base: { area: "value", connection: "item" }, A: "grp", B: "sex" },
	{ id: "sunburst", variation: "Sunburst", base: { area: "value", connection: "item" }, A: "grp", B: "sex" },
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
const composeBase = (chart: Chart): { visual: Visual | null; problems: string } => {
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
			DEPS
		)
		return problems.length ? { visual: null, problems: JSON.stringify(problems) } : { visual, problems: "" }
	} catch (e) {
		return { visual: null, problems: String(e) }
	}
}

const compose = (base: Visual, c: Case): { visual: Visual | null; problems: string } => {
	let v = base
	if (c.enc && Object.keys(c.enc).length > 0) {
		try {
			// The edit's encodings are the chart's whole set: the base's, plus the case's.
			const kept = Object.fromEntries(
				Object.entries(base.encodings)
					.map(([k, e]) => [k, (e as { field?: string | null } | undefined)?.field ?? null] as const)
					.filter((kv): kv is readonly [string, string] => kv[1] !== null)
			)
			const { visual, problems } = editVisual(base, { encodings: { ...kept, ...c.enc } } as never, DEPS)
			if (problems.length) return { visual: null, problems: JSON.stringify(problems) }
			v = visual
		} catch (e) {
			return { visual: null, problems: String(e) }
		}
	}
	const out = structuredClone(v)
	c.post?.(out)
	return { visual: out, problems: "" }
}

const withLegend = (v: Visual, patch: Record<string, unknown>): Visual => ({
	...v,
	legendConfig: { ...(v.legendConfig as object), ...patch } as Visual["legendConfig"],
})

/** The "Legends shown" boxes the panel shows ticked: each row's parts that
 *  are not hidden now (a box already off has nothing to hide). */
const RowsProbe = () => {
	const m = useLegendPanelModel()
	const keys = m.shownRows.flatMap((r) => r.parts.map((p) => p.key)).filter((k) => !m.effHidden[k])
	return <div data-shown-keys={JSON.stringify(keys)} />
}

const init = (visual: Visual) => (s: TestStore) => {
	s.set(loadedDatasetsAtom, { [ID]: DATASET })
	hydrateDraftFromVisual(s.get, s.set, visual)
}

/** A chart that throws is a finding, not a blank: the boundary writes the
 *  error where the test reads it. */
class Catch extends Component<{ children: ReactNode }, { error: string | null }> {
	state = { error: null as string | null }
	static getDerivedStateFromError(e: unknown) {
		return { error: String(e instanceof Error ? (e.stack ?? e.message) : e) }
	}
	render() {
		return this.state.error ? <div data-render-error={this.state.error} /> : this.props.children
	}
}

const mountCanvas = (visual: Visual) => {
	installInMemoryLocalStorage()
	const { container } = render(
		<TestProvider initializeState={init(visual)}>
			<Catch>
				<RowsProbe />
				<div style={{ width: 800, height: 600 }}>
					<ChartCanvas />
				</div>
			</Catch>
		</TestProvider>
	)
	return container
}

const legendHtml = (visual: Visual): string => {
	installInMemoryLocalStorage()
	const { container } = render(
		<TestProvider initializeState={init(visual)}>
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
const color = (raw: string | null | undefined): string | null => {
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
const paintOf = (el: Element, attr: "fill" | "stroke"): string | null => {
	for (let n: Element | null = el; n && n.tagName.toLowerCase() !== "svg"; n = n.parentElement) {
		const own = n.getAttribute(attr) ?? (n as HTMLElement).style?.getPropertyValue(attr) ?? null
		if (own) return own
	}
	// SVG's default fill is black; a stroke defaults to none.
	return attr === "fill" ? "#000000" : null
}

type ChartPaint = {
	parts: Map<ModelPart, Set<string>>
	/** Every color painted, pattern tiles' inks included. */
	all: Set<string>
	/** Each part's colors, its pattern tiles' inks included. */
	inks: Map<ModelPart, Set<string>>
}

/** What the chart painted, part by part, from its tags (legend excluded). */
const readChart = (container: Element): ChartPaint => {
	const parts = new Map<ModelPart, Set<string>>()
	const inks = new Map<ModelPart, Set<string>>()
	const all = new Set<string>()
	for (const el of container.querySelectorAll(`[${PART_TAG}]`)) {
		if (el.closest("[data-legend-root]") || el.closest("defs")) continue
		for (const part of (el.getAttribute(PART_TAG) ?? "").split(/\s+/).filter(Boolean) as ModelPart[]) {
			const set = parts.get(part) ?? new Set<string>()
			parts.set(part, set)
			// A group carrying the tag paints through its leaves.
			const leaves = el.tagName.toLowerCase() === "g" ? [...el.querySelectorAll("rect,path,circle,line,polygon,polyline,ellipse,text")] : [el]
			for (const leaf of leaves.length > 0 ? leaves : [el]) {
				// A "Mark mean" point is drawn like a point but decodes nothing.
				if (leaf.closest("[data-box-mean]")) continue
				const want = partPaint(part)
				// A part may paint in the other attribute (a sankey link is a
				// stroke): read that one when the expected one is empty.
				const raw = color(paintOf(leaf, want)) ? paintOf(leaf, want) : paintOf(leaf, want === "fill" ? "stroke" : "fill")
				const c = color(raw)
				const inkSet = inks.get(part) ?? new Set<string>()
				inks.set(part, inkSet)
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
	return { parts, all, inks }
}

type SwatchEl = {
	kind: "patch" | "edge" | "point" | "rect" | "line" | "glyph" | "text"
	fill: string | null
	stroke: string | null
	/** The colors inside a pattern tile this element is filled with. */
	inks: string[]
}

/** The colors a pattern tile paints (its background and its ink). */
const patternInks = (el: Element, raw: string | null): string[] => {
	const id = /url\(#([^)]+)\)/.exec(raw ?? "")?.[1]
	if (!id) return []
	const pat = el.ownerDocument.getElementById(id)
	if (!pat) return []
	return [...pat.querySelectorAll("*")]
		.flatMap((n) => [color(n.getAttribute("fill")), color(n.getAttribute("stroke"))])
		.filter((c): c is string => !!c && c !== "pattern")
}
type Swatch = { composite: boolean; els: SwatchEl[]; sig: string }
type Section = { key: string; title: string; levels: string[]; swatches: Swatch[] }

const readSwatch = (row: Element): Swatch => {
	const svg = row.querySelector(":scope > svg, :scope > * svg")
	if (!svg) {
		const span = row.querySelector("span[style]") as HTMLElement | null
		const fill = color(span?.style.backgroundColor)
		const stroke = color(span?.style.borderColor)
		return { composite: false, els: [{ kind: "rect", fill, stroke, inks: [] }], sig: `span:${fill}:${stroke}:${span?.getAttribute("style") ?? ""}` }
	}
	const composite = svg.hasAttribute("data-part-swatch") || !!svg.querySelector("[data-layer-patch],[data-layer-edge],[data-layer-point]")
	const els: SwatchEl[] = []
	for (const el of svg.querySelectorAll("rect,line,path,circle,polygon,polyline,ellipse,text")) {
		if (el.closest("defs") || el.closest("pattern")) continue
		const t = el.tagName.toLowerCase()
		const kind: SwatchEl["kind"] = el.hasAttribute("data-layer-patch")
			? "patch"
			: el.hasAttribute("data-layer-edge")
				? "edge"
				: el.closest("[data-layer-point]")
					? "point"
					: t === "rect"
						? "rect"
						: t === "line" || t === "polyline"
							? "line"
							: t === "text"
								? "text"
								: "glyph"
		const rawFill = paintOf(el, "fill")
		els.push({ kind, fill: color(rawFill), stroke: color(paintOf(el, "stroke")), inks: patternInks(el, rawFill) })
	}
	const sig = svg.outerHTML.replace(/id="[^"]*"/g, "").replace(/url\(#[^)]*\)/g, "url(#p)")
	return { composite, els, sig }
}

const readLegend = (container: Element): Section[] =>
	[...container.querySelectorAll("[data-legend-root] [data-legend-section-key]")].map((sec) => {
		const labels = [...sec.querySelectorAll("[data-legend-label]")]
		return {
			key: sec.getAttribute("data-legend-section-key") ?? "",
			title: sec.querySelector("[data-legend-title]")?.textContent?.trim() ?? "",
			levels: labels.map((l) => l.getAttribute("data-legend-label") ?? ""),
			swatches: labels.map((l) => readSwatch(l.parentElement as Element)),
		}
	})

// ---------------------------------------------------------------------------
// The checks

const LINE_PARTS_DRAWN: ModelPart[] = [
	"line",
	"stem",
	"intervalLine",
	"regressionLine",
	"segment",
	"rug",
	"densityOutline",
	"violinOutline",
	"ribbon",
]
/** The parts a composite swatch's element stands for. */
const COMPOSITE_PARTS: Partial<Record<SwatchEl["kind"], { parts: ModelPart[]; paint: "fill" | "stroke" }>> = {
	patch: { parts: ["body"], paint: "fill" },
	edge: { parts: ["line"], paint: "stroke" },
	point: { parts: ["pointFill", "pointOutline"], paint: "fill" },
	line: { parts: LINE_PARTS_DRAWN, paint: "stroke" },
}

type Failure = { check: string; subject: string; message: string }

const check = (chart: ChartPaint, sections: Section[]): Failure[] => {
	const out: Failure[] = []
	const drawn = (parts: ModelPart[]) => parts.some((p) => (chart.parts.get(p)?.size ?? 0) > 0 || chart.parts.has(p))
	const colorsOf = (parts: ModelPart[]) => new Set(parts.flatMap((p) => [...(chart.inks.get(p) ?? [])]))

	if (chart.parts.size === 0) out.push({ check: "untagged", subject: "chart", message: "the chart painted no tagged mark" })

	for (const s of sections) {
		const discrete = s.swatches.length > 0
		if (!discrete) continue
		const subject = s.title || s.key

		// Rule 1: a composite swatch draws only what the chart drew.
		for (const kind of ["patch", "edge", "point", "line"] as const) {
			const want = COMPOSITE_PARTS[kind]
			if (!want) continue
			const has = s.swatches.some((w) => w.composite && w.els.some((e) => e.kind === kind))
			if (has && !drawn(want.parts))
				out.push({
					check: "swatch-part-not-drawn",
					subject: `${subject}: ${kind}`,
					message: `the swatch draws a ${kind}; the chart painted none of ${want.parts.join("/")}`,
				})
		}

		// Rule 2: a color that tells the levels apart is one the chart painted.
		if (s.swatches.length >= 2) {
			const n = Math.min(...s.swatches.map((w) => w.els.length))
			for (let i = 0; i < n; i++) {
				for (const paint of ["fill", "stroke"] as const) {
					const vals = s.swatches.map((w) => w.els[i]?.[paint] ?? null)
					if (new Set(vals).size < 2) continue
					const el = s.swatches[0]?.els[i]
					const comp = s.swatches[0]?.composite ? el && COMPOSITE_PARTS[el.kind] : undefined
					const pool = comp && paint === comp.paint ? colorsOf(comp.parts) : chart.all
					const missing = vals.filter((v): v is string => !!v && v !== "pattern" && !pool.has(v))
					if (missing.length > 0)
						out.push({
							check: "swatch-color-not-drawn",
							subject: `${subject}: ${el?.kind ?? "?"} ${paint}`,
							message: `swatch ${paint}s ${[...new Set(missing)].join(", ")} are not painted on the chart${comp ? ` by ${comp.parts.join("/")}` : ""}`,
						})
				}
			}
		}

		// Rule 3: a legend tells its levels apart.
		if (s.swatches.length >= 2 && new Set(s.swatches.map((w) => w.sig)).size === 1)
			out.push({ check: "decodes-nothing", subject, message: `all ${s.swatches.length} swatches look the same` })
	}

	// Rule 3, the chart's side: a part painted in several colors is decoded.
	// A continuous color (a gradient bar, or stops sampled along a number's
	// scale) shows samples of the colors, not each one painted: skipped.
	const numeric = (l: string) => l.trim() !== "" && !Number.isNaN(Number(l.replace(/[,%$\s]/g, "")))
	const continuous = sections.some((s) => s.swatches.length === 0 || (s.key.includes("hue") && s.levels.every(numeric)))
	if (!continuous) {
		const shown = sections.map((s) => new Set(s.swatches.flatMap((w) => w.els.flatMap((e) => [e.fill, e.stroke, ...e.inks]))))
		for (const [part, colors] of chart.parts) {
			const real = [...colors].filter((c) => c !== "pattern")
			if (real.length < 2) continue
			// One color may be a constant the part also paints (a parent
			// node's wash, a no-data fill): the legend explains the rest.
			const explains = (set: Set<string | null>) => real.filter((c) => !set.has(c)).length <= (real.length > 2 ? 1 : 0)
			if (!shown.some(explains))
				out.push({
					check: "undecoded",
					subject: part,
					message: `${part} is painted in ${real.length} colors (${real.slice(0, 6).join(", ")}); no legend shows them all`,
				})
		}
	}

	// Rule 4: with combining on, one legend per variable.
	const titles = sections.map((s) => s.title).filter(Boolean)
	for (const t of new Set(titles))
		if (titles.filter((x) => x === t).length > 1)
			out.push({ check: "one-variable-twice", subject: t, message: `${titles.filter((x) => x === t).length} legends are titled "${t}"` })

	return out
}

const dump = (id: string, visual: Visual, container: Element) => {
	const out = process.env.LEGEND_DUMP_OUT ?? "/dev/stdout"
	const chart = [...container.querySelectorAll("svg")].filter((x) => !x.closest("[data-legend-root]"))
	appendFileSync(out, `ENCODINGS ${id}: ${JSON.stringify(visual.encodings)}\n`)
	appendFileSync(out, `LEGEND ${id}: ${container.querySelector("[data-legend-root]")?.innerHTML ?? "(none)"}\n`)
	appendFileSync(out, `CHART ${id}: ${chart.map((x) => x.outerHTML).join("\n")}\n`)
}

// ---------------------------------------------------------------------------

const runChart = (chart: Chart): { failures: Record<string, string>; composed: number } => {
	const failures: Record<string, string> = {}
	let composed = 0
	const cases = [...GENERIC(chart.A, chart.B), ...(chart.extra ?? [])].filter((c) => !chart.skip?.includes(c.id))
	const base = composeBase(chart)
	if (!base.visual) throw new Error(`${chart.id} does not build: ${base.problems}`)
	for (const c of cases) {
		// A "Vary by" the chart refuses (no Shape on a pie) is no case.
		const { visual } = compose(base.visual, c)
		if (!visual) continue
		composed++
		const container = mountCanvas(visual)
		const paint = readChart(container)
		const sections = readLegend(container)
		const shownKeys = JSON.parse(container.querySelector("[data-shown-keys]")?.getAttribute("data-shown-keys") ?? "[]") as string[]
		const threw = container.querySelector("[data-render-error]")?.getAttribute("data-render-error")
		if (DUMP === c.id) dump(c.id, visual, container)
		cleanup()
		const add = (f: Failure) => {
			failures[`${chart.id} › ${c.id} › ${f.check} › ${f.subject}`] = f.message
		}
		if (threw) add({ check: "chart-threw", subject: "chart", message: threw.split("\n")[0] ?? threw })
		for (const f of check(paint, sections)) add(f)

		// Rule 6: every "Legends shown" box hides something.
		if (shownKeys.length > 0) {
			const before = legendHtml(visual)
			const hidden0 = (visual.legendConfig as { hidden?: Record<string, boolean> } | undefined)?.hidden ?? {}
			for (const key of shownKeys) {
				const after = legendHtml(withLegend(visual, { hidden: { ...hidden0, [key]: true } }))
				if (after === before) add({ check: "hide-does-nothing", subject: key, message: `unticking "${key}" leaves the legend as it was` })
			}
		}
	}
	return { failures, composed }
}

describe("the legend against the chart", () => {
	afterAll(() => {
		if (!WRITE || ONLY) return
		const sorted = Object.fromEntries(Object.entries(found).sort(([a], [b]) => a.localeCompare(b)))
		writeFileSync(LEDGER_PATH, `${JSON.stringify(sorted, null, "\t")}\n`)
	})

	for (const chart of CHARTS) {
		if (ONLY && !chart.id.includes(ONLY)) continue
		it(chart.id, { timeout: 300_000 }, () => {
			const { failures, composed } = runChart(chart)
			Object.assign(found, failures)
			// The chart is in the matrix: its base and at least one Vary by build.
			expect(composed, `${chart.id}: too few cases build`).toBeGreaterThanOrEqual(2)
			if (WRITE) return
			const prefix = `${chart.id} › `
			const known = Object.keys(ledger).filter((k) => k.startsWith(prefix))
			const fresh = Object.keys(failures).filter((k) => !(k in ledger))
			const fixed = known.filter((k) => !(k in failures))
			expect(
				{ newFailures: fresh.map((k) => `${k}: ${failures[k]}`), noLongerFailing: fixed },
				"new failures break a legend rule; entries that no longer fail come out of legendVsChart.ledger.json"
			).toEqual({ newFailures: [], noLongerFailing: [] })
		})
	}
})
