import { cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import {
	DEFAULT_AXIS_CONFIG,
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_DATA_LABELS_CONFIG,
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	DEFAULT_FILL,
	DEFAULT_PATTERN_CONFIG,
	DEFAULT_SEGMENT_THICKNESS,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type IntervalPair,
	type StoredIntervalDrawAs,
} from "../../lib/channelConfig"
import { paleTint } from "../../lib/colorSlotDefaults"
import { INTERVAL_ENDS_KEY } from "../../lib/intervalEnds"
import { LIGHT_THEME_BASE } from "../../lib/systemThemes"
import {
	INTERVAL_BAND_OPACITY,
	INTERVAL_THICK_STROKE_FACTOR,
} from "../../lib/intervals"
import { DEFAULT_LABELS_CONFIG, DEFAULT_TOOLTIP_CONFIG } from "../../lib/labelsConfig"
import {
	emptyDataLabelsEncodings,
	emptyEncodings,
	type Encodings,
	type FieldType,
	type Theme,
} from "../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDataLabelsConfigAtom,
	currentDataLabelsEncodingsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentTooltipConfigAtom,
	hoveredLegendEntryAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	themeAtom,
} from "../../store/atoms"

import { ScatterPlot } from "./ScatterPlot"

/** The interval layer (`scatter/intervals.tsx`): each Draw as draws one
 *  mark per row from the row's own values, From and To in the stored order,
 *  on the chart's measure axis — vertical or horizontal — and the measure
 *  axis covers the intervals even with no field of its own. */

const DATASET_ID = "ds-intervals"
// inner width 400 (100..500), height 300 (y range 350 → 50).
const INNER = { x0: 100, y0: 50, x1: 500, y1: 350 }

type Rows = Array<Record<string, string>>

const mount = (opts: {
	fields: Record<string, FieldType>
	rows: Rows
	encodings: Partial<Record<keyof Encodings, string>>
	pairs?: Array<[string, string]>
	drawAs?: StoredIntervalDrawAs
	configs?: ChannelConfigs
	visibleFields?: string[]
	/** The panel's pooled scale rows (a shared facet axis). */
	scalesRowsOverrideY?: Rows
	/** Encodings stored as given (a derived `measureSource`). */
	derived?: Partial<Encodings>
	/** A hovered legend entry. */
	hovered?: { field: string; value: string }
	/** The chart's theme (the app's default, with no fill palette, when
	 *  omitted). */
	theme?: Theme
	/** Field type overrides (a type changed after it was picked). */
	overrides?: Record<string, FieldType>
}) => {
	installInMemoryLocalStorage()
	const encodings = emptyEncodings()
	for (const [ch, field] of Object.entries(opts.encodings))
		encodings[ch as keyof Encodings] = { field: field ?? null }
	Object.assign(encodings, opts.derived)
	const ds = buildDataset({
		id: DATASET_ID,
		name: "iv",
		fields: Object.entries(opts.fields).map(([name, inferredType]) => ({
			name,
			inferredType,
		})),
		rows: opts.rows,
	})
	const configs: ChannelConfigs = {
		...EMPTY_CHANNEL_CONFIGS,
		...opts.configs,
		...(opts.pairs || opts.drawAs
			? {
					interval: {
						// The interval config's other settings (the Interval
						// line's cap, gap fill, range) beside the pairs.
						...opts.configs?.interval,
						...(opts.pairs
							? {
									pairs: opts.pairs.map(([from, to]): IntervalPair => ({ from, to })),
								}
							: {}),
						...(opts.drawAs ? { drawAs: opts.drawAs } : {}),
					},
				}
			: {}),
	}
	const init = (snap: TestStore) => {
		snap.set(loadedDatasetsAtom, { [DATASET_ID]: ds })
		snap.set(currentDatasetIdAtom, DATASET_ID)
		snap.set(previewVersionIdAtom, null)
		snap.set(currentEncodingsAtom, encodings)
		snap.set(currentChannelConfigsAtom, configs)
		snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
		snap.set(currentDataLabelsConfigAtom, DEFAULT_DATA_LABELS_CONFIG)
		snap.set(currentDataLabelsEncodingsAtom, emptyDataLabelsEncodings())
		snap.set(currentFieldOverridesAtom, opts.overrides ?? {})
		snap.set(currentFieldLevelOrdersAtom, {})
		snap.set(currentTooltipConfigAtom, {
			...DEFAULT_TOOLTIP_CONFIG,
			visibleFields: opts.visibleFields ?? [],
		})
		if (opts.hovered) snap.set(hoveredLegendEntryAtom, opts.hovered)
		if (opts.theme) snap.set(themeAtom, opts.theme)
	}
	const { container } = render(
		<TestProvider initializeState={init}>
			<div style={{ width: 600, height: 400 }}>
				<ScatterPlot inner={INNER} scalesRowsOverrideY={opts.scalesRowsOverrideY} />
			</div>
		</TestProvider>
	)
	return container
}

afterEach(cleanup)

/** A shape config with nothing but what the tests set. */
const EMPTY_SHAPE = { overrides: {}, outlineColor: "#ffffff", outlineWidth: 1 }

const num = (el: Element | null | undefined, attr: string) => Number(el?.getAttribute(attr))
const marksOf = (c: HTMLElement, kind: string) => [
	...c.querySelectorAll<SVGGElement>(`[data-interval-mark="${kind}"]`),
]
/** The scatter points (glyph paths), not the interval layer's own glyphs. */
const points = (c: HTMLElement) =>
	[...c.querySelectorAll("path[transform]")].filter(
		(p) => p.closest("[data-interval-layer]") === null
	)
const translateOf = (el: Element | null | undefined) => {
	const m = /^translate\(([-\d.]+),([-\d.]+)\)/.exec(el?.getAttribute("transform") ?? "")
	return m ? { x: Number(m[1]), y: Number(m[2]) } : null
}
const tooltipRows = () =>
	[...document.querySelectorAll(".vc-tooltip .flex")].map((r) =>
		[...r.children].map((s) => s.textContent).join(" ")
	)

const CI = {
	fields: {
		hospital: "categorical",
		rate: "quantitative",
		ci_low: "quantitative",
		ci_high: "quantitative",
	} as Record<string, FieldType>,
	rows: [
		{ hospital: "Northside", rate: "14", ci_low: "12", ci_high: "16" },
		{ hospital: "Mercy", rate: "13", ci_low: "10", ci_high: "18" },
	],
}

describe("interval layer — error bars", () => {
	it("draws one error bar per row behind its point, From → To, with caps", () => {
		const c = mount({ ...CI, encodings: { x: "hospital", y: "rate" }, pairs: [["ci_low", "ci_high"]] })
		const bars = marksOf(c, "errorBars")
		expect(bars).toHaveLength(2)
		// The points still draw.
		expect(points(c)).toHaveLength(2)
		// Each bar: the main line and a cap at each end, in the mark color at
		// the Interval line's untouched 3 px (what line segments draw at).
		const lines = bars[0]?.querySelectorAll("line") ?? []
		expect(lines).toHaveLength(3)
		expect(bars[0]?.querySelector("[data-interval-role]")?.getAttribute("stroke-width")).toBe(
			String(DEFAULT_SEGMENT_THICKNESS)
		)
		// The main line runs From (ci_low, lower on screen) to To (ci_high).
		const main = lines[0]
		expect(num(main, "x1")).toBe(num(main, "x2"))
		expect(num(main, "y1")).toBeGreaterThan(num(main, "y2"))
		// Mercy's interval (10..18) is the widest, so it spans the axis's
		// nice'd domain beyond Northside's.
		const mercy = bars[1]?.querySelector("line")
		expect(num(mercy, "y1")).toBeGreaterThan(num(main, "y1"))
		expect(num(mercy, "y2")).toBeLessThan(num(main, "y2"))
		// The bar draws BEFORE its point (the point sits on top).
		const layer = c.querySelector("[data-interval-layer]")
		const firstPoint = points(c)[0]
		expect(
			layer && firstPoint
				? layer.compareDocumentPosition(firstPoint) & Node.DOCUMENT_POSITION_FOLLOWING
				: 0
		).toBeTruthy()
	})

	it("widens the measure axis to the intervals' reach", () => {
		const c = mount({ ...CI, encodings: { x: "hospital", y: "rate" }, pairs: [["ci_low", "ci_high"]] })
		// y nice'd over 10..18 (not the rates' 13..14): the extreme ends sit
		// inside the plot, on or within the inner rect.
		for (const l of c.querySelectorAll("[data-interval-mark] line")) {
			expect(num(l, "y1")).toBeGreaterThanOrEqual(50)
			expect(num(l, "y1")).toBeLessThanOrEqual(350)
			expect(num(l, "y2")).toBeGreaterThanOrEqual(50)
			expect(num(l, "y2")).toBeLessThanOrEqual(350)
		}
	})

	it("two intervals: a thick bar with no caps, then a thin bar with caps", () => {
		const c = mount({
			fields: { g: "categorical", v: "quantitative", lo: "quantitative", hi: "quantitative", lo2: "quantitative", hi2: "quantitative" },
			rows: [{ g: "a", v: "5", lo: "4", hi: "6", lo2: "2", hi2: "8" }],
			encodings: { x: "g", y: "v" },
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
		})
		const thick = c.querySelector('[data-interval-role="thick"]')
		const thin = c.querySelector('[data-interval-role="thin"]')
		expect(thick?.querySelectorAll("line")).toHaveLength(1)
		expect(thin?.querySelectorAll("line")).toHaveLength(3)
		expect(num(thick, "stroke-width")).toBe(DEFAULT_SEGMENT_THICKNESS * INTERVAL_THICK_STROKE_FACTOR)
		expect(num(thin, "stroke-width")).toBe(DEFAULT_SEGMENT_THICKNESS)
		// The thin (outer) bar paints first, so the thick one lands on top.
		expect(
			thin && thick ? thin.compareDocumentPosition(thick) & Node.DOCUMENT_POSITION_FOLLOWING : 0
		).toBeTruthy()
	})

	it("skips an interval with a blank end, and draws nothing for that row", () => {
		const c = mount({
			...CI,
			rows: [CI.rows[0] as Record<string, string>, { hospital: "Mercy", rate: "13", ci_low: "", ci_high: "18" }],
			encodings: { x: "hospital", y: "rate" },
			pairs: [["ci_low", "ci_high"]],
		})
		expect(marksOf(c, "errorBars")).toHaveLength(1)
	})

	it("a ± variable: the measure position plus and minus it, its bounds in the tooltip named from the measure", () => {
		const c = mount({
			fields: { clinic: "categorical", score: "quantitative", margin: "quantitative" },
			rows: [
				{ clinic: "Eastgate", score: "78", margin: "4" },
				{ clinic: "Harbor", score: "84", margin: "-3" },
			],
			encodings: { x: "clinic", y: "score", interval: "margin" },
		})
		const bars = marksOf(c, "errorBars")
		expect(bars).toHaveLength(2)
		// Hovering the bar shows the row, then its two bounds — "score low"
		// and "score high", the names the data labels offer them under.
		fireEvent.mouseEnter(bars[1] as Element, { clientX: 10, clientY: 10 })
		const rows = tooltipRows()
		expect(rows).toContain("score low: 81")
		expect(rows).toContain("score high: 87")
		expect(rows.indexOf("score low: 81")).toBeGreaterThan(rows.indexOf("margin: -3"))
	})

	it("hides the bounds with the ± variable unchecked in Fields shown", () => {
		const c = mount({
			fields: { clinic: "categorical", score: "quantitative", margin: "quantitative" },
			rows: [{ clinic: "Eastgate", score: "78", margin: "4" }],
			encodings: { x: "clinic", y: "score", interval: "margin" },
			visibleFields: ["clinic", "score"],
		})
		fireEvent.mouseEnter(marksOf(c, "errorBars")[0] as Element, { clientX: 10, clientY: 10 })
		expect(tooltipRows()).toEqual(["clinic: Eastgate", "score: 78"])
	})

	it("a point hover lists the bounds too", () => {
		const c = mount({
			fields: { clinic: "categorical", score: "quantitative", margin: "quantitative" },
			rows: [{ clinic: "Eastgate", score: "78", margin: "4" }],
			encodings: { x: "clinic", y: "score", interval: "margin" },
		})
		fireEvent.mouseEnter(points(c)[0] as Element, { clientX: 10, clientY: 10 })
		expect(tooltipRows()).toEqual(expect.arrayContaining(["score low: 74", "score high: 82"]))
	})

	it("draws nothing for a pair whose variable is no longer quantitative; the points stay", () => {
		const c = mount({
			...CI,
			fields: { ...CI.fields, ci_low: "categorical" },
			encodings: { x: "hospital", y: "rate" },
			pairs: [["ci_low", "ci_high"]],
		})
		expect(c.querySelector("[data-interval-layer]")).toBeNull()
		expect(points(c)).toHaveLength(2)
	})

	it("draws nothing for a ± variable switched to categorical, and the tooltip drops its bounds", () => {
		const c = mount({
			fields: { clinic: "categorical", score: "quantitative", margin: "quantitative" },
			rows: [{ clinic: "Eastgate", score: "78", margin: "4" }],
			encodings: { x: "clinic", y: "score", interval: "margin" },
			overrides: { margin: "categorical" },
		})
		expect(c.querySelector("[data-interval-layer]")).toBeNull()
		fireEvent.mouseEnter(points(c)[0] as Element, { clientX: 10, clientY: 10 })
		const rows = tooltipRows()
		expect(rows).toContain("margin: 4")
		expect(rows.some((r) => r.startsWith("score low") || r.startsWith("score high"))).toBe(false)
	})

	it("horizontal: measure on x, the bar runs along x at the category's y", () => {
		const c = mount({ ...CI, encodings: { y: "hospital", x: "rate" }, pairs: [["ci_low", "ci_high"]] })
		const main = marksOf(c, "errorBars")[0]?.querySelector("line")
		expect(num(main, "y1")).toBe(num(main, "y2"))
		// From (ci_low) is left of To (ci_high).
		expect(num(main, "x1")).toBeLessThan(num(main, "x2"))
		// The caps run across, along y.
		const cap = marksOf(c, "errorBars")[0]?.querySelectorAll("line")[1]
		expect(num(cap, "x1")).toBe(num(cap, "x2"))
		expect(num(cap, "y1")).not.toBe(num(cap, "y2"))
	})
})

const OHLC = {
	fields: {
		date: "categorical",
		open: "quantitative",
		high: "quantitative",
		low: "quantitative",
		close: "quantitative",
		direction: "categorical",
	} as Record<string, FieldType>,
	rows: [
		{ date: "Mar 2", open: "42", high: "44", low: "41", close: "43", direction: "up" },
		{ date: "Mar 3", open: "43", high: "44", low: "41", close: "42", direction: "down" },
		{ date: "Mar 4", open: "42", high: "45", low: "41.5", close: "44", direction: "up" },
	],
}

describe("interval layer — Box", () => {
	it("a box plot from summary columns: body, whiskers, the measure as the median, no points", () => {
		const c = mount({
			fields: { svc: "categorical", min: "quantitative", q1: "quantitative", median: "quantitative", q3: "quantitative", max: "quantitative" },
			rows: [
				{ svc: "A", min: "1", q1: "3", median: "4", q3: "6", max: "11" },
				{ svc: "B", min: "1", q1: "2", median: "3", q3: "4", max: "8" },
			],
			encodings: { x: "svc", y: "median" },
			pairs: [
				["q1", "q3"],
				["min", "max"],
			],
			drawAs: "box",
		})
		const boxes = marksOf(c, "box")
		expect(boxes).toHaveLength(2)
		expect(boxes[0]?.querySelectorAll("rect")).toHaveLength(1)
		// Two whisker stems + two caps + the median line.
		expect(boxes[0]?.querySelectorAll("line")).toHaveLength(5)
		expect(points(c)).toHaveLength(0)
	})

	const BOX_PLOT = {
		fields: { svc: "categorical", min: "quantitative", q1: "quantitative", median: "quantitative", q3: "quantitative", max: "quantitative", grp: "categorical" } as Record<string, FieldType>,
		rows: [
			{ svc: "A", min: "1", q1: "3", median: "4", q3: "6", max: "11", grp: "x" },
			{ svc: "B", min: "1", q1: "2", median: "3", q3: "4", max: "8", grp: "y" },
		],
		encodings: { x: "svc", y: "median" },
		pairs: [
			["q1", "q3"],
			["min", "max"],
		] as Array<[string, string]>,
		drawAs: "box" as const,
	}
	/** A box's parts: its body's fill, its outline's stroke, its median line. */
	const boxParts = (g: Element | undefined) => {
		const rect = g?.querySelector("rect")
		const median = g?.querySelector("line[stroke-width]")
		return {
			body: rect?.getAttribute("fill") ?? null,
			outline: rect?.getAttribute("stroke") ?? null,
			median: median?.getAttribute("stroke") ?? null,
		}
	}

	it("untouched on a theme with no fill palette (both shipped themes), the body is pale: the outline and median read against it", () => {
		const c = mount(BOX_PLOT)
		for (const g of marksOf(c, "box")) {
			const { body, outline, median } = boxParts(g)
			expect(median).not.toBeNull()
			expect(median).toBe(outline)
			expect(body).not.toBe(outline)
			expect(body).toBe(paleTint(outline ?? ""))
		}
	})

	it("…a level per Color value: each body the pale version of its own outline", () => {
		const c = mount({ ...BOX_PLOT, encodings: { ...BOX_PLOT.encodings, hue: "grp" } })
		const parts = marksOf(c, "box").map(boxParts)
		expect(parts[0]?.outline).not.toBe(parts[1]?.outline)
		for (const p of parts) expect(p.body).toBe(paleTint(p.outline ?? ""))
	})

	it("a theme WITH a fill palette is unchanged: the body takes the palette's twin", () => {
		const theme: Theme = {
			...LIGHT_THEME_BASE,
			categoricalPalettes: [
				...LIGHT_THEME_BASE.categoricalPalettes,
				{ id: "pale", name: "Pale", colors: ["#123123", "#456456"] },
			],
			defaultFillPaletteId: "pale",
		}
		const c = mount({ ...BOX_PLOT, theme })
		// The marks draw the theme's first categorical color, so the twin is
		// the fill palette's first.
		expect(boxParts(marksOf(c, "box")[0]).body).toBe("#123123")
	})

	it("a theme's Interval line / Interval fill colors draw the untouched box (Settings → Themes)", () => {
		const theme: Theme = { ...LIGHT_THEME_BASE, intervalLineColor: "#222222", intervalFillColor: "#eeeeee" }
		const c = mount({ ...BOX_PLOT, theme })
		for (const g of marksOf(c, "box"))
			expect(boxParts(g)).toEqual({ body: "#eeeeee", outline: "#222222", median: "#222222" })
	})

	it("Bars under points: the body is pale, so the points stay visible on it", () => {
		// The marks' color as the app seeds it: the theme's.
		const mark = LIGHT_THEME_BASE.defaultFill
		const c = mount({
			...CI,
			encodings: { x: "hospital", y: "rate" },
			pairs: [["ci_low", "ci_high"]],
			drawAs: "bars",
			configs: { defaultFill: mark },
		})
		const rect = marksOf(c, "bars")[0]?.querySelector("rect")
		const pointFills = points(c).map((p) => p.getAttribute("fill"))
		expect(pointFills).toEqual([mark, mark])
		expect(rect?.getAttribute("stroke")).toBe(mark)
		expect(rect?.getAttribute("fill")).toBe(paleTint(mark))
		expect(rect?.getAttribute("fill")).not.toBe(mark)
	})

	it("a first pair that stops drawing leaves no body — the second stays the whiskers, one stem with the median across", () => {
		// q1's type changed to categorical after it was picked.
		const c = mount({ ...BOX_PLOT, overrides: { q1: "categorical" } })
		const boxes = marksOf(c, "box")
		expect(boxes).toHaveLength(2)
		const g = boxes[0]
		// No body; the whiskers do NOT become the box.
		expect(g?.querySelectorAll("rect")).toHaveLength(0)
		// One stem from cap to cap, two caps, the median.
		const lines = [...(g?.querySelectorAll("line") ?? [])]
		expect(lines).toHaveLength(4)
		const stem = lines[0]
		// The stem spans min (1) to max (11): it runs between the two caps.
		const caps = lines.filter((l) => l !== stem && l.getAttribute("stroke-width") === null)
		expect(caps).toHaveLength(2)
		const capYs = caps.map((l) => num(l, "y1")).sort((a, b) => a - b)
		expect([num(stem, "y1"), num(stem, "y2")].sort((a, b) => a - b)).toEqual(capYs)
		expect(g?.querySelectorAll("line[stroke-width]")).toHaveLength(1)
	})

	it("a candlestick: Box with two intervals and no y; each body and wick takes its row's color", () => {
		const c = mount({
			...OHLC,
			encodings: { x: "date", hue: "direction" },
			pairs: [
				["open", "close"],
				["low", "high"],
			],
			drawAs: "box",
		})
		const boxes = marksOf(c, "box")
		expect(boxes).toHaveLength(3)
		// No measure position: no median line — two stems and two caps.
		expect(boxes[0]?.querySelectorAll("line")).toHaveLength(4)
		const bodyFill = (g: Element | undefined) => g?.querySelector("rect")?.getAttribute("fill")
		const wick = (g: Element | undefined) => g?.querySelector("line")?.getAttribute("stroke")
		// Up rows match each other and differ from the down row — body AND wick.
		expect(bodyFill(boxes[0])).toBe(bodyFill(boxes[2]))
		expect(bodyFill(boxes[0])).not.toBe(bodyFill(boxes[1]))
		expect(wick(boxes[0])).toBe(wick(boxes[2]))
		expect(wick(boxes[0])).not.toBe(wick(boxes[1]))
	})

	it("Width scales the body (the measure axis's box width)", () => {
		const base = mount({ ...OHLC, encodings: { x: "date" }, pairs: [["open", "close"]], drawAs: "box" })
		const w1 = num(marksOf(base, "box")[0]?.querySelector("rect"), "width")
		cleanup()
		const wide = mount({
			...OHLC,
			encodings: { x: "date" },
			pairs: [["open", "close"]],
			drawAs: "box",
			configs: {
				y: {
					...DEFAULT_AXIS_CONFIG,
					distributionOverlay: { ...DEFAULT_DISTRIBUTION_OVERLAY_CONFIG, boxWidthScale: 2 },
				},
			},
		})
		const w2 = num(marksOf(wide, "box")[0]?.querySelector("rect"), "width")
		expect(w2).toBeCloseTo(w1 * 2, 5)
	})
})

describe("interval layer — no measure position (x + interval)", () => {
	it("a shared axis covers the whole group's intervals, not just the panel's", () => {
		const rows = [{ g: "a", lo: "10", hi: "20" }]
		const fields = { g: "categorical", lo: "quantitative", hi: "quantitative" } as Record<string, FieldType>
		const own = mount({ fields, rows, encodings: { x: "g" }, pairs: [["lo", "hi"]] })
		const ownHeight = num(own.querySelector('[data-interval-mark="bars"] rect'), "height")
		cleanup()
		// The pooled rows reach 0..100: the panel's bar shrinks to a tenth
		// of the plot height.
		const shared = mount({
			fields,
			rows,
			encodings: { x: "g" },
			pairs: [["lo", "hi"]],
			scalesRowsOverrideY: [...rows, { g: "b", lo: "0", hi: "100" }],
		})
		const sharedHeight = num(shared.querySelector('[data-interval-mark="bars"] rect'), "height")
		expect(sharedHeight).toBeCloseTo(30, 5)
		expect(ownHeight).toBeGreaterThan(sharedHeight)
	})

	const RANGE = {
		fields: { payer: "categorical", rate_low: "quantitative", rate_high: "quantitative" } as Record<string, FieldType>,
		rows: [
			{ payer: "A", rate_low: "18", rate_high: "31" },
			{ payer: "B", rate_low: "22", rate_high: "27" },
			{ payer: "C", rate_low: "15", rate_high: "38" },
		],
	}

	it("draws floating bars by default and a quantitative y axis spanning them", () => {
		const c = mount({ ...RANGE, encodings: { x: "payer" }, pairs: [["rate_low", "rate_high"]] })
		const bars = marksOf(c, "bars")
		expect(bars).toHaveLength(3)
		const rects = bars.map((g) => g.querySelector("rect"))
		// C (15..38) is the tallest, B (22..27) the shortest.
		expect(num(rects[2], "height")).toBeGreaterThan(num(rects[0], "height"))
		expect(num(rects[0], "height")).toBeGreaterThan(num(rects[1], "height"))
		// The y axis has ticks across the intervals' reach (15..38).
		const ticks = [...c.querySelectorAll("text")].map((t) => t.textContent)
		expect(ticks).toEqual(expect.arrayContaining(["15", "20", "25", "30", "35"]))
		// No points: there's no y field to place them by.
		expect(points(c)).toHaveLength(0)
	})

	it("the tooltip prints the pair's ends in the Y axis's Format, though no variable is on Y", () => {
		const c = mount({
			...RANGE,
			encodings: { x: "payer" },
			pairs: [["rate_low", "rate_high"]],
			configs: { y: { ...DEFAULT_AXIS_CONFIG, customFormat: ".1f" } },
		})
		fireEvent.mouseEnter(marksOf(c, "bars")[0] as Element, { clientX: 10, clientY: 10 })
		expect(tooltipRows()).toEqual(expect.arrayContaining(["rate_low: 18.0", "rate_high: 31.0"]))
		// The category is not on the measure axis: printed as it is.
		expect(tooltipRows()).toContain("payer: A")
	})

	const YEARS = {
		fields: { year: "quantitative", lo: "quantitative", hi: "quantitative" } as Record<string, FieldType>,
		rows: [
			{ year: "2018", lo: "8", hi: "12" },
			{ year: "2019", lo: "9", hi: "15" },
			{ year: "2020", lo: "9", hi: "13" },
			{ year: "2022", lo: "13", hi: "18" },
		],
	}

	it("on a numeric category axis the first and last marks stay on the plot", () => {
		for (const drawAs of ["box", "bars"] as const) {
			const c = mount({ ...YEARS, encodings: { x: "year" }, pairs: [["lo", "hi"]], drawAs })
			const rects = [...c.querySelectorAll(`[data-interval-mark="${drawAs}"] rect`)]
			expect(rects).toHaveLength(4)
			for (const r of rects) {
				expect(num(r, "x")).toBeGreaterThanOrEqual(INNER.x0)
				expect(num(r, "x") + num(r, "width")).toBeLessThanOrEqual(INNER.x1)
			}
			// The slot is the smallest gap (one year), so the marks still fill
			// the box fraction of it rather than shrinking to nothing.
			expect(num(rects[0], "width")).toBeGreaterThan(20)
			cleanup()
		}
	})

	it("a band has no width, so its numeric category axis spans the whole plot", () => {
		const c = mount({
			fields: { ...YEARS.fields, s: "categorical", v: "quantitative" },
			rows: YEARS.rows.map((r) => ({ ...r, s: "A", v: "10" })),
			encodings: { x: "year", y: "v", connection: "s" },
			pairs: [["lo", "hi"]],
		})
		const xs = (c.querySelector("[data-interval-layer=band] polygon")?.getAttribute("points") ?? "")
			.split(" ")
			.map((p) => Number(p.split(",")[0]))
		expect(Math.min(...xs)).toBeCloseTo(INNER.x0, 5)
		expect(Math.max(...xs)).toBeCloseTo(INNER.x1, 5)
	})

	it("titles the measure axis by the interval variables", () => {
		const c = mount({ ...RANGE, encodings: { x: "payer" }, pairs: [["rate_low", "rate_high"]] })
		const texts = [...c.querySelectorAll("text")].map((t) => t.textContent)
		expect(texts).toContain("rate_low, rate_high")
	})

	it("a dumbbell (Segment): both ends are the chart's point, alike, From and To in order", () => {
		const c = mount({
			fields: { s: "categorical", w19: "quantitative", w24: "quantitative" },
			rows: [
				{ s: "Up", w19: "20", w24: "40" },
				{ s: "Down", w19: "30", w24: "10" },
			],
			encodings: { x: "s" },
			pairs: [["w19", "w24"]],
			drawAs: "segment",
		})
		const segs = marksOf(c, "segment")
		expect(segs).toHaveLength(2)
		for (const [g, rising] of [
			[segs[0], true],
			[segs[1], false],
		] as const) {
			const from = g?.querySelector('[data-interval-end="from"] path')
			const to = g?.querySelector('[data-interval-end="to"] path')
			// Both filled in the marks' color, with the same glyph, size and
			// outline: nothing tells the ends apart until something varies them.
			for (const attr of ["fill", "stroke", "stroke-width", "fill-opacity", "d"])
				expect(from?.getAttribute(attr)).toBe(to?.getAttribute(attr))
			expect(from?.getAttribute("fill")).toBe(DEFAULT_FILL)
			const a = translateOf(from)
			const b = translateOf(to)
			// Rising (20 → 40): To sits higher on screen; falling: lower.
			if (rising) expect(b?.y).toBeLessThan(a?.y ?? 0)
			else expect(b?.y).toBeGreaterThan(a?.y ?? 0)
			// One line, end to end: nothing trims it at either end any more.
			const lines = g?.querySelectorAll("line") ?? []
			expect(lines).toHaveLength(1)
			expect(num(lines[0], "y1")).toBeCloseTo(a?.y ?? NaN, 5)
			expect(num(lines[0], "y2")).toBeCloseTo(b?.y ?? NaN, 5)
		}
	})

	it("OHLC (Ticks): open ticks left at From, close ticks right at To, the wick between", () => {
		const c = mount({
			...OHLC,
			encodings: { x: "date" },
			pairs: [
				["open", "close"],
				["low", "high"],
			],
			drawAs: "ticks",
		})
		const marks = marksOf(c, "ticks")
		expect(marks).toHaveLength(3)
		// Mar 3 falls (open 43 → close 42).
		const g = marks[1]
		const [open, close] = [...(g?.querySelectorAll('[data-interval-role="openClose"]') ?? [])]
		const wick = g?.querySelector('[data-interval-role="line"]')
		const center = num(wick, "x1")
		expect(num(wick, "x2")).toBe(center)
		// The open tick runs left to the center, the close tick right from it.
		expect(num(open, "x1")).toBeLessThan(center)
		expect(num(open, "x2")).toBe(center)
		expect(num(close, "x1")).toBe(center)
		expect(num(close, "x2")).toBeGreaterThan(center)
		// Open (43) sits above close (42) on screen: From stays the first variable.
		expect(num(open, "y1")).toBeLessThan(num(close, "y1"))
		// The wick spans low → high.
		expect(num(wick, "y1")).toBeGreaterThan(num(wick, "y2"))
	})
})

describe("interval layer — bands (Connection mapped)", () => {
	const FAN = {
		fields: { m: "categorical", s: "categorical", med: "quantitative", p10: "quantitative", p25: "quantitative", p75: "quantitative", p90: "quantitative" } as Record<string, FieldType>,
		rows: [
			{ m: "Jan", s: "all", med: "20", p10: "12", p25: "17", p75: "24", p90: "29" },
			{ m: "Feb", s: "all", med: "21", p10: "13", p25: "18", p75: "26", p90: "31" },
			{ m: "Mar", s: "all", med: "23", p10: "14", p25: "20", p75: "27", p90: "33" },
		],
	}

	it("nested bands: outer first, at the Interval fill's honest 0.3, under the line", () => {
		const c = mount({
			...FAN,
			encodings: { x: "m", y: "med", connection: "s" },
			pairs: [
				["p25", "p75"],
				["p10", "p90"],
			],
		})
		const polys = [...c.querySelectorAll("[data-interval-layer='band'] polygon")]
		expect(polys.map((p) => p.getAttribute("data-interval-role"))).toEqual([
			"outerBand",
			"innerBand",
		])
		for (const p of polys) expect(num(p, "fill-opacity")).toBe(INTERVAL_BAND_OPACITY)
		expect(polys[0]?.getAttribute("fill")).toBe(polys[1]?.getAttribute("fill"))
		// Six vertices: forward along From, back along To.
		expect(polys[1]?.getAttribute("points")?.split(" ")).toHaveLength(6)
		// The line draws after (on top of) the bands.
		const line = c.querySelector("polyline")
		expect(line).not.toBeNull()
		expect(
			line && polys[1] ? polys[1].compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING : 0
		).toBeTruthy()
		// The points still draw.
		expect(points(c)).toHaveLength(3)
	})

	it("a band hover reports a row", () => {
		const c = mount({
			...FAN,
			encodings: { x: "m", y: "med", connection: "s" },
			pairs: [["p25", "p75"]],
		})
		const poly = c.querySelector("[data-interval-layer='band'] polygon")
		fireEvent.mouseEnter(poly as Element, { clientX: 10, clientY: 10 })
		expect(tooltipRows()).toContain("m: Jan")
	})

	// The measure zigzags (Feb sits below Jan, Apr below Mar), so ordering a
	// line by its measure and by its category give different lines.
	const ZIG = {
		fields: FAN.fields,
		rows: [
			{ m: "Jan", s: "all", med: "20", p25: "17", p75: "24" },
			{ m: "Feb", s: "all", med: "18", p25: "15", p75: "22" },
			{ m: "Mar", s: "all", med: "23", p25: "20", p75: "27" },
			{ m: "Apr", s: "all", med: "21", p25: "18", p75: "25" },
		],
	}
	const vertices = (el: Element | null | undefined): Array<[number, number]> =>
		(el?.getAttribute("points") ?? "")
			.split(" ")
			.filter((p) => p !== "")
			.map((p) => {
				const [x, y] = p.split(",").map(Number)
				return [x ?? NaN, y ?? NaN]
			})
	const visibleLines = (c: HTMLElement) => [...c.querySelectorAll("polyline:not(.vc-line-hit)")]
	const ascending = (vs: number[]) => vs.every((v, i) => i === 0 || v > (vs[i - 1] ?? -Infinity))

	it("horizontal (categories on Y): the line runs down the categories, in its band's order", () => {
		const c = mount({ ...ZIG, encodings: { y: "m", x: "med", connection: "s" }, pairs: [["p25", "p75"]] })
		const lines = visibleLines(c)
		expect(lines).toHaveLength(1)
		const ys = vertices(lines[0]).map(([, y]) => y)
		expect(ys).toHaveLength(4)
		// One category after the next — not left to right by the measure.
		expect(ascending(ys)).toBe(true)
		expect(ascending(vertices(lines[0]).map(([x]) => x))).toBe(false)
		// The band's From edge visits the categories in the same order.
		const band = vertices(c.querySelector("[data-interval-layer='band'] polygon"))
		expect(band.slice(0, 4).map(([, y]) => y)).toEqual(ys)
	})

	it("horizontal: 'Apply pattern to range' windows along the categories the line runs down", () => {
		const c = mount({
			...ZIG,
			encodings: { y: "m", x: "med", connection: "s" },
			pairs: [["p25", "p75"]],
			configs: {
				connection: {
					...DEFAULT_CONNECTION_CONFIG,
					defaultDashPattern: "dashed",
					dashRange: { enabled: true, min: "Feb", max: "Mar" },
				},
			},
		})
		const lines = visibleLines(c)
		const dashed = lines.filter((l) => l.getAttribute("stroke-dasharray") !== null)
		expect(dashed).toHaveLength(1)
		// Feb to Mar: two neighboring categories, so two vertices; the solid
		// runs before and after it cover the rest, each running down Y.
		expect(vertices(dashed[0])).toHaveLength(2)
		for (const l of lines) expect(ascending(vertices(l).map(([, y]) => y))).toBe(true)
	})

	it("vertical (categories on X): the line still runs left to right", () => {
		const c = mount({ ...ZIG, encodings: { x: "m", y: "med", connection: "s" }, pairs: [["p25", "p75"]] })
		const xs = vertices(visibleLines(c)[0]).map(([x]) => x)
		expect(xs).toHaveLength(4)
		expect(ascending(xs)).toBe(true)
	})

	it("a horizontal line with no interval keeps its left-to-right order", () => {
		const c = mount({ ...ZIG, encodings: { y: "m", x: "med", connection: "s" } })
		const pts = vertices(visibleLines(c)[0])
		expect(pts).toHaveLength(4)
		expect(ascending(pts.map(([x]) => x))).toBe(true)
		expect(ascending(pts.map(([, y]) => y))).toBe(false)
	})
})

describe("interval layer — patterns", () => {
	/** Every pattern a mark references has its def emitted upfront. */
	const patternRefs = (c: HTMLElement, selector: string) => {
		const refs = [...c.querySelectorAll(selector)]
			.map((r) => r.getAttribute("fill") ?? "")
			.filter((f) => f.startsWith("url(#"))
		for (const f of refs)
			expect(c.querySelector(`pattern[id="${f.slice("url(#".length, -1)}"]`)).not.toBeNull()
		return refs
	}

	it("a Box body wears the Interval fill pattern, not the Violin / box fill's", () => {
		const box = (pattern: Partial<typeof DEFAULT_PATTERN_CONFIG>) =>
			mount({
				...OHLC,
				encodings: { x: "date" },
				pairs: [["open", "close"]],
				drawAs: "box",
				configs: { pattern: { ...DEFAULT_PATTERN_CONFIG, ...pattern } },
			})
		expect(patternRefs(box({ defaultIntervalPattern: 2 }), '[data-interval-mark="box"] rect')).toHaveLength(3)
		cleanup()
		expect(patternRefs(box({ defaultViolinPattern: 2 }), '[data-interval-mark="box"] rect')).toHaveLength(0)
	})

	it("Bars wear the Interval fill pattern; the points' default pattern stays the points'", () => {
		const bars = (configs: ChannelConfigs) =>
			mount({ ...OHLC, encodings: { x: "date" }, pairs: [["open", "close"]], configs })
		expect(
			patternRefs(
				bars({ pattern: { ...DEFAULT_PATTERN_CONFIG, defaultIntervalPattern: 2 } }),
				'[data-interval-mark="bars"] rect'
			)
		).toHaveLength(3)
		cleanup()
		expect(patternRefs(bars({ defaultPattern: 2 }), '[data-interval-mark="bars"] rect')).toHaveLength(0)
	})

	it("a band's pattern varies by its own variable, independent of the points", () => {
		const c = mount({
			fields: { m: "categorical", s: "categorical", v: "quantitative", lo: "quantitative", hi: "quantitative" },
			rows: [
				{ m: "Jan", s: "a", v: "5", lo: "4", hi: "6" },
				{ m: "Feb", s: "a", v: "6", lo: "5", hi: "7" },
				{ m: "Jan", s: "b", v: "3", lo: "2", hi: "4" },
				{ m: "Feb", s: "b", v: "4", lo: "3", hi: "5" },
			],
			encodings: { x: "m", y: "v", connection: "s" },
			pairs: [["lo", "hi"]],
			configs: {
				pattern: { ...DEFAULT_PATTERN_CONFIG, intervalField: "s", intervalOverrides: { b: 1 } },
			},
		})
		// Only the "b" band picked a pattern.
		expect(patternRefs(c, "[data-interval-layer='band'] polygon")).toHaveLength(1)
	})
})

describe("interval layer — the Interval fill and Interval line", () => {
	const COLORED = { ...CI, encodings: { x: "hospital", y: "rate", hue: "hospital" } } as const
	const strokeOf = (g: Element | undefined) => g?.getAttribute("stroke")

	it("untouched, each error bar takes its point's color, fully opaque, at 3 px", () => {
		const c = mount({ ...COLORED, pairs: [["ci_low", "ci_high"]] })
		const pointFills = points(c).map((p) => p.getAttribute("fill"))
		const bars = marksOf(c, "errorBars")
		expect(bars.map(strokeOf)).toEqual(pointFills)
		expect(new Set(pointFills).size).toBe(2)
		for (const g of bars) expect(num(g, "opacity")).toBe(1)
		expect(num(bars[0]?.querySelector("[data-interval-role]"), "stroke-width")).toBe(3)
	})

	it("Interval line → Vary by recolors the error bars, not the points", () => {
		const c = mount({
			...CI,
			encodings: { x: "hospital", y: "rate" },
			pairs: [["ci_low", "ci_high"]],
			configs: {
				colorSlots: {
					intervalLine: {
						field: "hospital",
						singleColor: "#000000",
						hue: { kind: "categorical", stackMode: "overlay", colors: { Northside: "#ff0000", Mercy: "#0000ff" } },
						palette: ["#111111", "#222222"],
					},
				},
			},
		})
		expect(marksOf(c, "errorBars").map(strokeOf)).toEqual(["#ff0000", "#0000ff"])
		// The points keep their own (single) color.
		for (const p of points(c)) expect(p.getAttribute("fill")).toBe(DEFAULT_FILL)
	})

	it("the Interval line's opacity and thickness drive the error bars (the thick bar 2.5 ×)", () => {
		const c = mount({
			fields: { g: "categorical", v: "quantitative", lo: "quantitative", hi: "quantitative", lo2: "quantitative", hi2: "quantitative" },
			rows: [{ g: "a", v: "5", lo: "4", hi: "6", lo2: "2", hi2: "8" }],
			encodings: { x: "g", y: "v" },
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
			configs: {
				opacitySlots: { intervalLine: { field: null, level: 0.4 } },
				shape: { ...EMPTY_SHAPE, intervalLineWidth: 2 },
			},
		})
		expect(num(marksOf(c, "errorBars")[0], "opacity")).toBeCloseTo(0.4, 5)
		expect(num(c.querySelector('[data-interval-role="thick"]'), "stroke-width")).toBe(2 * INTERVAL_THICK_STROKE_FACTOR)
		expect(num(c.querySelector('[data-interval-role="thin"]'), "stroke-width")).toBe(2)
		// The points keep their own opacity.
		for (const p of points(c)) expect(p.getAttribute("opacity") ?? p.getAttribute("fill-opacity")).not.toBe("0.4")
	})

	it("untouched, the theme's Interval line / outline thickness draw the strokes; the 2.5 × and 1.5 × scale from them", () => {
		const theme: Theme = { ...LIGHT_THEME_BASE, intervalLineThickness: 2, intervalOutlineThickness: 1.5 }
		const bars = mount({
			fields: { g: "categorical", v: "quantitative", lo: "quantitative", hi: "quantitative", lo2: "quantitative", hi2: "quantitative" },
			rows: [{ g: "a", v: "5", lo: "4", hi: "6", lo2: "2", hi2: "8" }],
			encodings: { x: "g", y: "v" },
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
			theme,
		})
		expect(num(bars.querySelector('[data-interval-role="thick"]'), "stroke-width")).toBe(2 * INTERVAL_THICK_STROKE_FACTOR)
		expect(num(bars.querySelector('[data-interval-role="thin"]'), "stroke-width")).toBe(2)
		cleanup()
		const box = mount({
			fields: { svc: "categorical", min: "quantitative", q1: "quantitative", median: "quantitative", q3: "quantitative", max: "quantitative" },
			rows: [{ svc: "A", min: "1", q1: "3", median: "4", q3: "6", max: "11" }],
			encodings: { x: "svc", y: "median" },
			pairs: [
				["q1", "q3"],
				["min", "max"],
			],
			drawAs: "box",
			theme,
		})
		const g = marksOf(box, "box")[0]
		expect(num(g?.querySelector("g[stroke-width]"), "stroke-width")).toBe(1.5)
		expect([...(g?.querySelectorAll("line[stroke-width]") ?? [])].map((l) => num(l, "stroke-width"))).toEqual([2.25])
		cleanup()
		// A thickness of the chart's own still wins.
		const own = mount({
			fields: { g: "categorical", v: "quantitative", lo: "quantitative", hi: "quantitative" },
			rows: [{ g: "a", v: "5", lo: "4", hi: "6" }],
			encodings: { x: "g", y: "v" },
			pairs: [["lo", "hi"]],
			configs: { shape: { ...EMPTY_SHAPE, intervalLineWidth: 4 } },
			theme,
		})
		expect(num(marksOf(own, "errorBars")[0]?.querySelector("[data-interval-role]"), "stroke-width")).toBe(4)
	})

	it("a band's color and opacity are the Interval fill's, independent of the line", () => {
		const c = mount({
			fields: { m: "categorical", s: "categorical", v: "quantitative", lo: "quantitative", hi: "quantitative" },
			rows: [
				{ m: "Jan", s: "a", v: "5", lo: "4", hi: "6" },
				{ m: "Feb", s: "a", v: "6", lo: "5", hi: "7" },
			],
			encodings: { x: "m", y: "v", connection: "s" },
			pairs: [["lo", "hi"]],
			configs: {
				colorSlots: { intervalFill: { field: null, singleColor: "#123456" } },
				opacitySlots: { intervalFill: { field: null, level: 0.6 } },
			},
		})
		const poly = c.querySelector("[data-interval-layer='band'] polygon")
		expect(poly?.getAttribute("fill")).toBe("#123456")
		expect(num(poly, "fill-opacity")).toBeCloseTo(0.6, 5)
		const line = c.querySelector("polyline")
		expect(line?.getAttribute("stroke")).not.toBe("#123456")
	})

	it("Bars: the body is the Interval fill, the outline the Interval line", () => {
		const c = mount({
			...OHLC,
			encodings: { x: "date" },
			pairs: [["open", "close"]],
			configs: {
				colorSlots: {
					intervalFill: { field: null, singleColor: "#aaaaaa" },
					intervalLine: { field: null, singleColor: "#222222" },
				},
				opacitySlots: { intervalFill: { field: null, level: 0.5 } },
			},
		})
		const rect = marksOf(c, "bars")[0]?.querySelector("rect")
		expect(rect?.getAttribute("fill")).toBe("#aaaaaa")
		expect(num(rect, "fill-opacity")).toBe(0.5)
		expect(rect?.getAttribute("stroke")).toBe("#222222")
		// Untouched, a bar's outline is 1 px.
		expect(num(rect, "stroke-width")).toBe(1)
	})

	it("a Box: its body the Interval fill, its outline, whiskers and median the Interval line; the Violin / box slots don't reach it", () => {
		const box = (configs: ChannelConfigs) =>
			mount({
				fields: { svc: "categorical", min: "quantitative", q1: "quantitative", median: "quantitative", q3: "quantitative", max: "quantitative" },
				rows: [{ svc: "A", min: "1", q1: "3", median: "4", q3: "6", max: "11" }],
				encodings: { x: "svc", y: "median" },
				pairs: [
					["q1", "q3"],
					["min", "max"],
				],
				drawAs: "box",
				configs,
			})
		const c = box({
			colorSlots: {
				intervalFill: { field: null, singleColor: "#aaaaaa" },
				intervalLine: { field: null, singleColor: "#222222" },
				violinFill: { field: null, singleColor: "#ff0000" },
				violinStroke: { field: null, singleColor: "#00ff00" },
			},
			shape: { ...EMPTY_SHAPE, intervalLineWidth: 4, distributionOutlineWidth: 9 },
		})
		const g = marksOf(c, "box")[0]
		expect(g?.querySelector("rect")?.getAttribute("fill")).toBe("#aaaaaa")
		for (const l of g?.querySelectorAll("line") ?? []) expect(l.getAttribute("stroke")).toBe("#222222")
		// The strokes' group: the Interval line's thickness; the median 1.5 ×.
		expect(num(g?.querySelector("g[stroke-width]"), "stroke-width")).toBe(4)
		const median = [...(g?.querySelectorAll("line[stroke-width]") ?? [])]
		expect(median.map((l) => num(l, "stroke-width"))).toEqual([6])
		cleanup()
		// Untouched: 1 px, as the box always drew.
		const plain = box({})
		expect(num(marksOf(plain, "box")[0]?.querySelector("g[stroke-width]"), "stroke-width")).toBe(1)
	})

	it("Segment: the line is the Interval line, its ends are still the points", () => {
		const c = mount({
			fields: { s: "categorical", w19: "quantitative", w24: "quantitative" },
			rows: [{ s: "Up", w19: "20", w24: "40" }],
			encodings: { x: "s" },
			pairs: [["w19", "w24"]],
			drawAs: "segment",
			configs: {
				colorSlots: { intervalLine: { field: null, singleColor: "#ff00ff" } },
				shape: { ...EMPTY_SHAPE, intervalLineWidth: 6 },
			},
		})
		const g = marksOf(c, "segment")[0]
		const line = g?.querySelector("line")
		expect(line?.getAttribute("stroke")).toBe("#ff00ff")
		expect(num(line, "stroke-width")).toBe(6)
		const ends = [...(g?.querySelectorAll("path[transform]") ?? [])]
		expect(ends.map((e) => e.getAttribute("fill"))).toEqual([DEFAULT_FILL, DEFAULT_FILL])
	})
})

describe("interval layer — a Segment's ends, by Interval ends", () => {
	const PALETTE = ["#111111", "#222222", "#333333", "#444444"]
	/** The marks' single color — the points', and the Interval line's untouched. */
	const MARK = "#777777"
	const DUMBBELL = {
		fields: {
			s: "categorical",
			region: "categorical",
			v: "quantitative",
			w19: "quantitative",
			w24: "quantitative",
			b19: "quantitative",
			b24: "quantitative",
		} as Record<string, FieldType>,
		rows: [
			{ s: "Up", region: "N", v: "25", w19: "20", w24: "40", b19: "5", b24: "15" },
			{ s: "Down", region: "S", v: "20", w19: "30", w24: "10", b19: "8", b24: "2" },
		],
	}
	const ENDS = { field: null, measureSource: "intervalEnds" as const }
	const segment = (opts: {
		derived?: Partial<Encodings>
		encodings?: Partial<Record<keyof Encodings, string>>
		pairs?: Array<[string, string]>
		drawAs?: StoredIntervalDrawAs
		configs?: ChannelConfigs
		hovered?: { field: string; value: string }
	}) =>
		mount({
			...DUMBBELL,
			encodings: opts.encodings ?? { x: "s" },
			pairs: opts.pairs ?? [["w19", "w24"]],
			drawAs: opts.drawAs ?? "segment",
			derived: opts.derived,
			hovered: opts.hovered,
			configs: { categoricalPalette: PALETTE, defaultFill: MARK, ...opts.configs },
		})
	/** Each segment's ends, From then To, pair by pair. */
	const endsOf = (c: HTMLElement, side: "from" | "to") => [
		...c.querySelectorAll(`[data-interval-end="${side}"] path`),
	]
	/** A glyph's reach from its center, read off its path. */
	const reach = (el: Element | undefined) =>
		Math.max(
			...(el?.getAttribute("d")?.match(/-?\d+(\.\d+)?/g) ?? ["0"]).map((n) => Math.abs(Number(n)))
		)

	it("Color: each end takes its variable's color; the line stays the Interval line", () => {
		const c = segment({ derived: { hue: ENDS } })
		expect(endsOf(c, "from").map((e) => e.getAttribute("fill"))).toEqual([PALETTE[0], PALETTE[0]])
		expect(endsOf(c, "to").map((e) => e.getAttribute("fill"))).toEqual([PALETTE[1], PALETTE[1]])
		for (const l of c.querySelectorAll("[data-interval-mark=segment] line"))
			expect(l.getAttribute("stroke")).toBe(MARK)
		cleanup()
		// A per-level pick, keyed by the variable's name, as a category's.
		const picked = segment({
			derived: { hue: ENDS },
			configs: { hue: { kind: "categorical", colors: { w24: "#abcdef" }, stackMode: "stack" } },
		})
		expect(endsOf(picked, "to")[0]?.getAttribute("fill")).toBe("#abcdef")
		expect(endsOf(picked, "from")[0]?.getAttribute("fill")).toBe(PALETTE[0])
	})

	it("Shape: a glyph per variable, its own pick included", () => {
		const auto = segment({ derived: { shape: ENDS } })
		const [from] = endsOf(auto, "from")
		const [to] = endsOf(auto, "to")
		expect(from?.getAttribute("d")).not.toBe(to?.getAttribute("d"))
		// Colors are untouched: both ends in the marks' color.
		expect(from?.getAttribute("fill")).toBe(MARK)
		expect(to?.getAttribute("fill")).toBe(MARK)
		cleanup()
		const picked = segment({
			derived: { shape: ENDS },
			configs: { shape: { ...EMPTY_SHAPE, overrides: { w19: 3, w24: 3 } } },
		})
		expect(endsOf(picked, "from")[0]?.getAttribute("d")).toBe(
			endsOf(picked, "to")[0]?.getAttribute("d")
		)
		expect(endsOf(picked, "from")[0]?.getAttribute("d")).not.toBe(from?.getAttribute("d"))
	})

	it("Size: by rank (From smallest), or each variable's own size", () => {
		const auto = segment({ derived: { area: ENDS } })
		expect(reach(endsOf(auto, "from")[0])).toBeLessThan(reach(endsOf(auto, "to")[0]))
		cleanup()
		const picked = segment({
			derived: { area: ENDS },
			configs: { area: { minRadius: 3, maxRadius: 18, overrides: { w19: 14, w24: 4 } } },
		})
		expect(reach(endsOf(picked, "from")[0])).toBeGreaterThan(reach(endsOf(picked, "to")[0]))
	})

	it("a Color variable colors both ends by the row while Shape varies by Interval ends", () => {
		const c = segment({ encodings: { x: "s", hue: "region" }, derived: { shape: ENDS } })
		const from = endsOf(c, "from")
		const to = endsOf(c, "to")
		// Row N in the palette's first color, row S in its second — both ends.
		expect(from.map((e) => e.getAttribute("fill"))).toEqual([PALETTE[0], PALETTE[1]])
		expect(to.map((e) => e.getAttribute("fill"))).toEqual([PALETTE[0], PALETTE[1]])
		expect(from[0]?.getAttribute("d")).not.toBe(to[0]?.getAttribute("d"))
	})

	it("two Segment intervals: four variables, four colors", () => {
		const c = segment({
			derived: { hue: ENDS },
			pairs: [
				["w19", "w24"],
				["b19", "b24"],
			],
		})
		const row = marksOf(c, "segment")[0]
		const fills = (side: "from" | "to") =>
			[...(row?.querySelectorAll(`[data-interval-end="${side}"] path`) ?? [])].map((e) =>
				e.getAttribute("fill")
			)
		// Painted last interval first: b19 → b24, then w19 → w24.
		expect(fills("from")).toEqual([PALETTE[2], PALETTE[0]])
		expect(fills("to")).toEqual([PALETTE[3], PALETTE[1]])
	})

	it("styles only the ends: the points keep the marks' color", () => {
		const c = segment({ encodings: { x: "s", y: "v" }, derived: { hue: ENDS } })
		expect(points(c).map((p) => p.getAttribute("fill"))).toEqual([MARK, MARK])
		expect(endsOf(c, "to")[0]?.getAttribute("fill")).toBe(PALETTE[1])
	})

	it("changes nothing while the intervals draw as something else", () => {
		const c = segment({ encodings: { x: "s", y: "v" }, derived: { hue: ENDS }, drawAs: "errorBars" })
		expect(marksOf(c, "errorBars")).toHaveLength(2)
		expect(points(c).map((p) => p.getAttribute("fill"))).toEqual([MARK, MARK])
	})

	it("the Point outline's color: each end its variable's, on the outline palette", () => {
		const c = segment({
			derived: { outlineHue: ENDS },
			configs: { outlineCategoricalPalette: ["#aa0000", "#00aa00"] },
		})
		expect(endsOf(c, "from").map((e) => e.getAttribute("stroke"))).toEqual(["#aa0000", "#aa0000"])
		expect(endsOf(c, "to").map((e) => e.getAttribute("stroke"))).toEqual(["#00aa00", "#00aa00"])
		// The fill is untouched.
		expect(endsOf(c, "to")[0]?.getAttribute("fill")).toBe(MARK)
	})

	it("the Point outline's thickness and opacity: each end its variable's", () => {
		const c = segment({
			encodings: { x: "s", y: "v" },
			configs: {
				shape: {
					...EMPTY_SHAPE,
					outlineWidth: 2,
					outlineWidthField: null,
					outlineWidthMeasureSource: "intervalEnds",
					outlineWidthByValue: { w19: 1, w24: 4 },
				},
				opacitySlots: {
					border: {
						field: null,
						level: 1,
						measureSource: "intervalEnds",
						opacity: { kind: "categorical", overrides: { w19: 0.9, w24: 0.3 } },
					},
				},
			},
		})
		const from = endsOf(c, "from")[0]
		const to = endsOf(c, "to")[0]
		expect(num(from, "stroke-width")).toBe(1)
		expect(num(to, "stroke-width")).toBe(4)
		expect(num(from, "stroke-opacity")).toBe(0.9)
		expect(num(to, "stroke-opacity")).toBe(0.3)
		// The chart's points keep the one thickness and level.
		for (const p of points(c)) {
			expect(num(p, "stroke-width")).toBe(2)
			expect(num(p, "stroke-opacity")).toBe(1)
		}
	})

	it("the fill's Opacity and Saturation: a level per variable", () => {
		const c = segment({
			derived: { opacity: ENDS, saturation: ENDS },
			configs: {
				defaultFill: "#3366cc",
				opacity: { kind: "categorical", overrides: { w19: 0.5, w24: 1 } },
				saturation: { min: 0, max: 0.5 },
			},
		})
		expect(num(endsOf(c, "from")[0], "fill-opacity")).toBe(0.5)
		expect(num(endsOf(c, "to")[0], "fill-opacity")).toBe(1)
		// w19 fully gray, w24 untouched (0.5 is the anchor).
		expect(endsOf(c, "from")[0]?.getAttribute("fill")).not.toBe("#3366cc")
		expect(endsOf(c, "to")[0]?.getAttribute("fill")?.toLowerCase()).toBe("#3366cc")
	})

	it("an outline part picked while no Segment draws changes nothing", () => {
		const c = segment({
			encodings: { x: "s", y: "v" },
			drawAs: "errorBars",
			configs: {
				shape: {
					...EMPTY_SHAPE,
					outlineWidth: 2,
					outlineWidthMeasureSource: "intervalEnds",
					outlineWidthByValue: { w19: 1, w24: 4 },
				},
			},
		})
		for (const p of points(c)) expect(num(p, "stroke-width")).toBe(2)
	})

	it("a legend hover on a variable lights its ends and fades the others", () => {
		const c = segment({
			derived: { hue: ENDS },
			hovered: { field: INTERVAL_ENDS_KEY, value: "w19" },
		})
		const g = marksOf(c, "segment")[0]
		// The row itself (and so its line) is untouched.
		expect(g?.getAttribute("opacity")).toBe("1")
		const from = Number(g?.querySelector('[data-interval-end="from"]')?.getAttribute("opacity"))
		const to = Number(g?.querySelector('[data-interval-end="to"]')?.getAttribute("opacity"))
		expect(from).toBe(1)
		expect(to).toBeLessThan(0.5)
	})
})

describe("interval layer — the Interval line's own Vary bys", () => {
	/** Three rows on two levels of `tier`, each with two intervals. */
	const TIERED = {
		fields: {
			g: "categorical",
			tier: "categorical",
			v: "quantitative",
			lo: "quantitative",
			hi: "quantitative",
			lo2: "quantitative",
			hi2: "quantitative",
		} as Record<string, FieldType>,
		rows: [
			{ g: "a", tier: "gold", v: "5", lo: "4", hi: "6", lo2: "2", hi2: "8" },
			{ g: "b", tier: "tin", v: "6", lo: "5", hi: "7", lo2: "3", hi2: "9" },
			{ g: "c", tier: "gold", v: "4", lo: "3", hi: "5", lo2: "1", hi2: "7" },
		],
		encodings: { x: "g", y: "v" },
	}
	const BY_TIER = { intervalLineWidthField: "tier", intervalLineWidthByValue: { gold: 2, tin: 6 } }
	const widthsOf = (c: HTMLElement, selector: string) =>
		[...c.querySelectorAll(selector)].map((el) => num(el, "stroke-width"))

	it("thickness: each error bar takes its row's level; the thick bar keeps its 2.5 × over the thin", () => {
		const c = mount({
			...TIERED,
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
			configs: { shape: { ...EMPTY_SHAPE, ...BY_TIER } },
		})
		expect(widthsOf(c, '[data-interval-role="thin"]')).toEqual([2, 6, 2])
		expect(widthsOf(c, '[data-interval-role="thick"]')).toEqual([
			2 * INTERVAL_THICK_STROKE_FACTOR,
			6 * INTERVAL_THICK_STROKE_FACTOR,
			2 * INTERVAL_THICK_STROKE_FACTOR,
		])
	})

	it("thickness: a level with no entry, or a blank value, takes the single thickness", () => {
		const c = mount({
			...TIERED,
			rows: [...TIERED.rows, { g: "d", tier: "", v: "5", lo: "4", hi: "6", lo2: "", hi2: "" }],
			pairs: [["lo", "hi"]],
			configs: {
				shape: { ...EMPTY_SHAPE, intervalLineWidth: 4, intervalLineWidthField: "tier", intervalLineWidthByValue: { tin: 1 } },
			},
		})
		expect(widthsOf(c, "[data-interval-role]")).toEqual([4, 1, 4, 4])
	})

	it("thickness: a box's outline and whiskers follow its row, the median 1.5 × it", () => {
		const c = mount({
			...TIERED,
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
			drawAs: "box",
			configs: { shape: { ...EMPTY_SHAPE, ...BY_TIER } },
		})
		const boxes = marksOf(c, "box")
		expect(boxes.map((g) => num(g.querySelector("g[stroke-width]"), "stroke-width"))).toEqual([2, 6, 2])
		expect(boxes.map((g) => num(g.querySelector("line[stroke-width]"), "stroke-width"))).toEqual([3, 9, 3])
	})

	it("thickness: a bar's outline, a Segment's line and the Ticks follow their row", () => {
		const shape = { shape: { ...EMPTY_SHAPE, ...BY_TIER } }
		const bars = mount({ ...TIERED, pairs: [["lo", "hi"]], drawAs: "bars", configs: shape })
		expect(widthsOf(bars, '[data-interval-mark="bars"] rect')).toEqual([2, 6, 2])
		cleanup()
		const seg = mount({ ...TIERED, pairs: [["lo", "hi"]], drawAs: "segment", configs: shape })
		expect(widthsOf(seg, '[data-interval-mark="segment"] line')).toEqual([2, 6, 2])
		cleanup()
		const ticks = mount({
			...TIERED,
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
			drawAs: "ticks",
			configs: shape,
		})
		expect(widthsOf(ticks, '[data-interval-role="line"]')).toEqual([2, 6, 2])
	})

	/** The dasharray each mark's lines draw with, per role. */
	const dashOf = (el: Element | null | undefined) => el?.getAttribute("stroke-dasharray") ?? null

	it("dash: each error bar takes its row's level's dash; the caps stay solid", () => {
		const c = mount({
			...TIERED,
			pairs: [["lo", "hi"]],
			configs: {
				pattern: { ...DEFAULT_PATTERN_CONFIG, intervalLineField: "tier", intervalLineDashOverrides: { tin: 0 } },
			},
		})
		const roles = [...c.querySelectorAll('[data-interval-role="single"]')]
		// The main line first, then its two caps.
		expect(roles.map((g) => dashOf(g.querySelector("line")))).toEqual([null, "8,7", null])
		for (const g of roles)
			for (const cap of [...g.querySelectorAll("line")].slice(1)) expect(dashOf(cap)).toBeNull()
	})

	it("dash: Auto follows the Pattern variable; the points keep their own pattern", () => {
		const c = mount({
			...TIERED,
			encodings: { ...TIERED.encodings, pattern: "tier" },
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
			configs: { pattern: { ...DEFAULT_PATTERN_CONFIG, intervalLineDashOverrides: { gold: 1 } } },
		})
		const thin = [...c.querySelectorAll('[data-interval-role="thin"]')].map((g) => dashOf(g.querySelector("line")))
		expect(thin).toEqual(["2,6", null, "2,6"])
		// The thick bar's dash stretches with it (2.5 ×), so it doesn't close up.
		const thick = [...c.querySelectorAll('[data-interval-role="thick"]')].map((g) => dashOf(g.querySelector("line")))
		expect(thick).toEqual(["5,15", null, "5,15"])
		for (const p of points(c)) expect(p.getAttribute("stroke-dasharray")).toBeNull()
	})

	it("dash and thickness together: a level varied thicker stretches its dash by as much", () => {
		const c = mount({
			...TIERED,
			pairs: [["lo", "hi"]],
			configs: {
				shape: { ...EMPTY_SHAPE, ...BY_TIER },
				pattern: { ...DEFAULT_PATTERN_CONFIG, intervalLineField: null, intervalLineDash: "dashed" },
			},
		})
		const lines = [...c.querySelectorAll('[data-interval-role="single"]')].map((g) => g.querySelector("line"))
		// gold 2 px keeps the recipe; tin 6 px draws it twice as long.
		expect(lines.map(dashOf)).toEqual(["8,7", "16,14", "8,7"])
	})

	it("dash: none is one dash for every mark — a box's outline, whiskers and median, its caps solid", () => {
		const c = mount({
			...TIERED,
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
			drawAs: "box",
			configs: { pattern: { ...DEFAULT_PATTERN_CONFIG, intervalLineField: null, intervalLineDash: "dashed" } },
		})
		for (const g of marksOf(c, "box")) {
			const strokes = g.querySelector("g[stroke-width]")
			expect(dashOf(strokes)).toBe("8,7")
			// The whisker caps opt out; the stems, the box and the median inherit.
			const caps = [...(strokes?.querySelectorAll('line[stroke-dasharray="none"]') ?? [])]
			expect(caps).toHaveLength(2)
		}
	})

	it("dash: a bar's outline, a Segment's line and the Ticks' line; the Interval fill's pattern is unchanged", () => {
		const configs = {
			pattern: { ...DEFAULT_PATTERN_CONFIG, intervalLineField: "tier", intervalLineCustomDashOverrides: { gold: "3,3" }, defaultIntervalPattern: 2 },
		}
		const bars = mount({ ...TIERED, pairs: [["lo", "hi"]], drawAs: "bars", configs })
		const rects = [...bars.querySelectorAll('[data-interval-mark="bars"] rect')]
		expect(rects.map(dashOf)).toEqual(["3,3", null, "3,3"])
		// The bodies still wear the Interval fill's pattern.
		for (const r of rects) expect(r.getAttribute("fill")).toMatch(/^url\(#/)
		cleanup()
		const seg = mount({ ...TIERED, pairs: [["lo", "hi"]], drawAs: "segment", configs })
		expect([...seg.querySelectorAll('[data-interval-mark="segment"] line')].map(dashOf)).toEqual(["3,3", null, "3,3"])
		cleanup()
		const ticks = mount({
			...TIERED,
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
			drawAs: "ticks",
			configs,
		})
		expect([...ticks.querySelectorAll('[data-interval-role="line"]')].map(dashOf)).toEqual(["3,3", null, "3,3"])
		// The open / close ticks stay solid.
		for (const t of ticks.querySelectorAll('[data-interval-role="openClose"]')) expect(dashOf(t)).toBeNull()
	})
})

describe("interval layer — the Interval line's Line cap, dash range and gap fill", () => {
	/** Four clinics, an error bar each. */
	const FOUR = {
		fields: {
			clinic: "categorical",
			rate: "quantitative",
			lo: "quantitative",
			hi: "quantitative",
			lo2: "quantitative",
			hi2: "quantitative",
			tier: "categorical",
		} as Record<string, FieldType>,
		rows: [
			{ clinic: "A", rate: "5", lo: "4", hi: "6", lo2: "2", hi2: "8", tier: "gold" },
			{ clinic: "B", rate: "6", lo: "5", hi: "7", lo2: "3", hi2: "9", tier: "tin" },
			{ clinic: "C", rate: "4", lo: "3", hi: "5", lo2: "1", hi2: "7", tier: "gold" },
			{ clinic: "D", rate: "5", lo: "4", hi: "6", lo2: "2", hi2: "8", tier: "tin" },
		],
		encodings: { x: "clinic", y: "rate" },
	}
	const DASHED = { ...DEFAULT_PATTERN_CONFIG, intervalLineDash: "dashed" as const }
	const dashOf = (el: Element | null | undefined) => el?.getAttribute("stroke-dasharray") ?? null
	const capOf = (el: Element | null | undefined) => el?.getAttribute("stroke-linecap") ?? null
	/** Each error bar's main line (after any gap underlay: the last line
	 *  before the caps). */
	const mainLines = (c: HTMLElement) =>
		marksOf(c, "errorBars").map((g) => {
			const lines = [...g.querySelectorAll('[data-interval-role] > line')]
			return lines[lines.length - 3] ?? null
		})

	it("Line cap: error bars and ticks round untouched, flush (butt) on Square", () => {
		let c = mount({ ...FOUR, pairs: [["lo", "hi"]] })
		expect(marksOf(c, "errorBars").map(capOf)).toEqual(["round", "round", "round", "round"])
		cleanup()
		c = mount({ ...FOUR, pairs: [["lo", "hi"]], configs: { interval: { lineCap: "square" } } })
		expect(marksOf(c, "errorBars").map(capOf)).toEqual(["butt", "butt", "butt", "butt"])
		cleanup()
		c = mount({
			...FOUR,
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
			drawAs: "ticks",
			configs: { interval: { lineCap: "square" } },
		})
		expect(new Set(marksOf(c, "ticks").map(capOf))).toEqual(new Set(["butt"]))
	})

	it("Line cap: a stored Square reaches no Segment line (round) and no box or bar (flush, as always)", () => {
		const square = { interval: { lineCap: "square" as const } }
		let c = mount({ ...FOUR, pairs: [["lo", "hi"]], drawAs: "segment", configs: square })
		expect(marksOf(c, "segment").map((g) => capOf(g.querySelector("line")))).toEqual([
			"round",
			"round",
			"round",
			"round",
		])
		cleanup()
		c = mount({ ...FOUR, pairs: [["lo", "hi"]], drawAs: "bars", configs: square })
		expect(c.querySelector("[data-interval-layer] [stroke-linecap]")).toBeNull()
		cleanup()
		c = mount({
			...FOUR,
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
			drawAs: "box",
			configs: square,
		})
		expect(c.querySelector("[data-interval-layer] [stroke-linecap]")).toBeNull()
	})

	it("range: only the marks whose category is inside [From, To] take the dash", () => {
		const c = mount({
			...FOUR,
			pairs: [["lo", "hi"]],
			configs: { pattern: DASHED, interval: { dashRange: { enabled: true, min: "B", max: "C" } } },
		})
		expect(mainLines(c).map(dashOf)).toEqual([null, "8,7", "8,7", null])
	})

	it("range: a blank bound is unbounded, a numeric category axis reads numbers", () => {
		const c = mount({
			...FOUR,
			fields: { ...FOUR.fields, clinic: "quantitative" },
			rows: FOUR.rows.map((r, i) => ({ ...r, clinic: String(i + 1) })),
			pairs: [["lo", "hi"]],
			configs: { pattern: DASHED, interval: { dashRange: { enabled: true, min: "3", max: null } } },
		})
		expect(mainLines(c).map(dashOf)).toEqual([null, null, "8,7", "8,7"])
	})

	it("range: off, or while the dash varies by a variable, every mark keeps its own dash", () => {
		let c = mount({
			...FOUR,
			pairs: [["lo", "hi"]],
			configs: { pattern: DASHED, interval: { dashRange: { enabled: false, min: "B", max: "C" } } },
		})
		expect(mainLines(c).map(dashOf)).toEqual(["8,7", "8,7", "8,7", "8,7"])
		cleanup()
		c = mount({
			...FOUR,
			pairs: [["lo", "hi"]],
			configs: {
				pattern: { ...DEFAULT_PATTERN_CONFIG, intervalLineField: "tier", intervalLineDashOverrides: { gold: 0 } },
				interval: { dashRange: { enabled: true, min: "B", max: "B" } },
			},
		})
		expect(mainLines(c).map(dashOf)).toEqual(["8,7", null, "8,7", null])
	})

	it("gap fill: off untouched — the dashed line alone, with empty gaps", () => {
		const c = mount({ ...FOUR, pairs: [["lo", "hi"]], configs: { pattern: DASHED } })
		const bar = marksOf(c, "errorBars")[0]
		// The main line and its two caps, no underlay.
		expect(bar?.querySelectorAll("line")).toHaveLength(3)
	})

	it("gap fill: each dashed stroke draws over a solid one in its gap color, only where it is dashed", () => {
		const c = mount({
			...FOUR,
			pairs: [["lo", "hi"]],
			configs: {
				pattern: DASHED,
				interval: { dashGapFill: true, dashGapColor: "#ff0000", dashRange: { enabled: true, min: "C", max: null } },
			},
		})
		const bars = marksOf(c, "errorBars")
		// A and B are outside the window: solid, no underlay.
		expect(bars[0]?.querySelectorAll("line")).toHaveLength(3)
		const c3 = [...(bars[2]?.querySelectorAll("line") ?? [])]
		expect(c3).toHaveLength(4)
		expect(c3[0]?.getAttribute("stroke")).toBe("#ff0000")
		expect(dashOf(c3[0])).toBeNull()
		expect(dashOf(c3[1])).toBe("8,7")
		// The same geometry.
		expect(num(c3[0], "y1")).toBe(num(c3[1], "y1"))
		expect(num(c3[0], "y2")).toBe(num(c3[1], "y2"))
	})

	it("gap fill: a Segment's line, a bar's outline and a box's strokes get the underlay too", () => {
		const gapped = { pattern: DASHED, interval: { dashGapFill: true, dashGapColor: "#ff0000" } }
		let c = mount({ ...FOUR, pairs: [["lo", "hi"]], drawAs: "segment", configs: gapped })
		const seg = [...(marksOf(c, "segment")[0]?.querySelectorAll(":scope > g > line") ?? [])]
		expect(seg.map((l) => [l.getAttribute("stroke"), dashOf(l)])).toEqual([
			["#ff0000", null],
			[expect.any(String), "8,7"],
		])
		cleanup()
		c = mount({ ...FOUR, pairs: [["lo", "hi"]], drawAs: "bars", configs: gapped })
		const rects = [...(marksOf(c, "bars")[0]?.querySelectorAll("rect") ?? [])]
		// The body with its solid gap-colored outline, then the dashed outline
		// over it with no fill.
		expect(rects.map((r) => [r.getAttribute("stroke"), dashOf(r), r.getAttribute("fill") === "none"])).toEqual([
			["#ff0000", null, false],
			[expect.any(String), "8,7", true],
		])
		cleanup()
		c = mount({
			...FOUR,
			pairs: [
				["lo", "hi"],
				["lo2", "hi2"],
			],
			drawAs: "box",
			configs: gapped,
		})
		const bodies = [...(marksOf(c, "box")[0]?.querySelectorAll("rect") ?? [])]
		expect(bodies).toHaveLength(2)
		expect(bodies[0]?.getAttribute("stroke")).toBe("#ff0000")
		expect(bodies[1]?.getAttribute("fill")).toBe("none")
		// The dash sits on the top box's group, the underlay's is solid.
		const groups = [...(marksOf(c, "box")[0]?.querySelectorAll(":scope > g") ?? [])]
		expect(groups.map(dashOf)).toEqual([null, "8,7"])
	})
})
