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
	DEFAULT_OPACITY,
	DEFAULT_PATTERN_CONFIG,
	DEFAULT_SEGMENT_THICKNESS,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type IntervalPair,
	type StoredIntervalDrawAs,
} from "../../lib/channelConfig"
import {
	INTERVAL_BAND_OPACITY_FACTOR,
	INTERVAL_THICK_STROKE_FACTOR,
} from "../../lib/intervals"
import { DEFAULT_LABELS_CONFIG, DEFAULT_TOOLTIP_CONFIG } from "../../lib/labelsConfig"
import {
	emptyDataLabelsEncodings,
	emptyEncodings,
	type Encodings,
	type FieldType,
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
	loadedDatasetsAtom,
	previewVersionIdAtom,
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
}) => {
	installInMemoryLocalStorage()
	const encodings = emptyEncodings()
	for (const [ch, field] of Object.entries(opts.encodings))
		encodings[ch as keyof Encodings] = { field: field ?? null }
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
		snap.set(currentFieldOverridesAtom, {})
		snap.set(currentFieldLevelOrdersAtom, {})
		snap.set(currentTooltipConfigAtom, {
			...DEFAULT_TOOLTIP_CONFIG,
			visibleFields: opts.visibleFields ?? [],
		})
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
		// the segment thickness.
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

	it("a ± variable: the measure position plus and minus it, with Low / High in the tooltip", () => {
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
		// Hovering the bar shows the row, then its Low and High.
		fireEvent.mouseEnter(bars[1] as Element, { clientX: 10, clientY: 10 })
		const rows = tooltipRows()
		expect(rows).toContain("Low: 81")
		expect(rows).toContain("High: 87")
		expect(rows.indexOf("Low: 81")).toBeGreaterThan(rows.indexOf("margin: -3"))
	})

	it("hides Low / High with the ± variable unchecked in Fields shown", () => {
		const c = mount({
			fields: { clinic: "categorical", score: "quantitative", margin: "quantitative" },
			rows: [{ clinic: "Eastgate", score: "78", margin: "4" }],
			encodings: { x: "clinic", y: "score", interval: "margin" },
			visibleFields: ["clinic", "score"],
		})
		fireEvent.mouseEnter(marksOf(c, "errorBars")[0] as Element, { clientX: 10, clientY: 10 })
		expect(tooltipRows()).toEqual(["clinic: Eastgate", "score: 78"])
	})

	it("a point hover lists Low / High too", () => {
		const c = mount({
			fields: { clinic: "categorical", score: "quantitative", margin: "quantitative" },
			rows: [{ clinic: "Eastgate", score: "78", margin: "4" }],
			encodings: { x: "clinic", y: "score", interval: "margin" },
		})
		fireEvent.mouseEnter(points(c)[0] as Element, { clientX: 10, clientY: 10 })
		expect(tooltipRows()).toEqual(expect.arrayContaining(["Low: 74", "High: 82"]))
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

	it("a dumbbell (Segment): hollow end at From, filled end at To, order kept", () => {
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
			const glyphs = [...(g?.querySelectorAll("path[transform]") ?? [])]
			expect(glyphs).toHaveLength(2)
			const [hollow, filled] = glyphs
			expect(hollow?.getAttribute("fill")).toBe("none")
			expect(filled?.getAttribute("fill")).not.toBe("none")
			const from = translateOf(hollow)
			const to = translateOf(filled)
			// Rising (20 → 40): To sits higher on screen; falling: lower.
			if (rising) expect(to?.y).toBeLessThan(from?.y ?? 0)
			else expect(to?.y).toBeGreaterThan(from?.y ?? 0)
			expect(g?.querySelectorAll("line")).toHaveLength(1)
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

	it("nested bands: outer first, one shared opacity, under the line", () => {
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
		const opacity = DEFAULT_OPACITY * INTERVAL_BAND_OPACITY_FACTOR
		for (const p of polys) expect(num(p, "fill-opacity")).toBeCloseTo(opacity, 5)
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

	it("a Box body wears the Violin / box fill pattern", () => {
		const c = mount({
			...OHLC,
			encodings: { x: "date" },
			pairs: [["open", "close"]],
			drawAs: "box",
			configs: { pattern: { ...DEFAULT_PATTERN_CONFIG, defaultViolinPattern: 2 } },
		})
		expect(patternRefs(c, '[data-interval-mark="box"] rect')).toHaveLength(3)
	})

	it("Bars wear the points' pattern", () => {
		const c = mount({
			...OHLC,
			encodings: { x: "date" },
			pairs: [["open", "close"]],
			configs: { defaultPattern: 2 },
		})
		expect(patternRefs(c, '[data-interval-mark="bars"] rect')).toHaveLength(3)
	})
})
