import { scaleLinear, scalePoint } from "d3-scale"
import { describe, expect, it } from "vitest"
import type { IntervalPlan, IntervalSpec } from "../../../lib/intervals"
import {
	INTERVAL_CAP_FRACTION,
	INTERVAL_WIDTH_FRACTION,
	bandPolygonPoints,
	bandSeries,
	errorBarLines,
	intervalAxisValues,
	intervalCategoryPositions,
	intervalCategoryStep,
	intervalHalfWidth,
	intervalInsetRange,
	intervalLine,
	intervalMarkReach,
	intervalMeasureRaw,
	intervalPoint,
	intervalRect,
	nearestByCategory,
	paintOrder,
	resolveRowIntervals,
	tickLines,
	type RowIntervals,
} from "./intervalGeometry"

const pair = (from: string, to: string, index = 0): IntervalSpec => ({
	kind: "pair",
	index,
	from,
	to,
})

const plan = (
	specs: IntervalSpec[],
	over: Partial<Pick<IntervalPlan, "categoryField" | "measureField">> = {}
): Pick<IntervalPlan, "specs" | "categoryField" | "measureField"> => ({
	specs,
	categoryField: "g",
	measureField: null,
	...over,
})

// Measure: value v ↦ 100 - v px (so larger values sit higher, like a y axis).
const measure = scaleLinear().domain([0, 100]).range([100, 0])
const category = scalePoint<string>().domain(["a", "b", "c"]).range([0, 300]).padding(0.5)

const it_ = (center: number, spans: RowIntervals["spans"], i = 0): RowIntervals => ({
	i,
	row: {},
	center,
	spans,
	measure: null,
})

describe("intervalAxisValues / intervalMeasureRaw — the measure axis's values", () => {
	const rows = [
		{ lo: "10", hi: "30" },
		{ lo: "", hi: "50" },
		{ lo: "40", hi: "5" },
	]
	it("lists both ends of every complete interval, in row order", () => {
		expect(intervalAxisValues(rows, { specs: [pair("lo", "hi")] })).toEqual([10, 30, 40, 5])
	})

	it("with no field: the interval ends ARE the values", () => {
		expect(intervalMeasureRaw(null, rows, { specs: [pair("lo", "hi")] })).toEqual([10, 30, 40, 5])
	})

	it("with a field: the field's values plus the intervals' lowest and highest end", () => {
		expect(intervalMeasureRaw(["20", "25"], rows, { specs: [pair("lo", "hi")] })).toEqual([
			"20",
			"25",
			5,
			40,
		])
	})

	it("with a field and no complete interval: the field's values alone", () => {
		expect(intervalMeasureRaw(["20"], [{ lo: "x", hi: "1" }], { specs: [pair("lo", "hi")] })).toEqual([
			"20",
		])
	})

	it("walks a large data set without spreading it into a call", () => {
		const big = Array.from({ length: 300_000 }, (_, i) => ({ lo: String(i), hi: String(i + 1) }))
		const values = intervalAxisValues(big, { specs: [pair("lo", "hi")] })
		expect(values).toHaveLength(600_000)
		const raw = intervalMeasureRaw(["0"], big, { specs: [pair("lo", "hi")] })
		expect(raw.slice(-2)).toEqual([0, 300_000])
	})
})

describe("points, lines and sizes", () => {
	it("maps (category, measure) to (x, y) by the category axis", () => {
		expect(intervalPoint("x", 5, 9)).toEqual({ x: 5, y: 9 })
		expect(intervalPoint("y", 5, 9)).toEqual({ x: 9, y: 5 })
		expect(intervalLine("y", 1, 2, 3, 4)).toEqual({ x1: 2, y1: 1, x2: 4, y2: 3 })
	})

	it("half-width is the box's fraction of the slot, times Width", () => {
		expect(intervalHalfWidth(100)).toBeCloseTo((100 * INTERVAL_WIDTH_FRACTION) / 2, 9)
		expect(intervalHalfWidth(100, 2)).toBeCloseTo(100 * INTERVAL_WIDTH_FRACTION, 9)
	})

	it("a point scale's own step; a continuous axis's smallest gap; else the fallback", () => {
		expect(intervalCategoryStep(category, [], 7)).toBe(100)
		const linear = scaleLinear().domain([0, 10]).range([0, 100])
		expect(intervalCategoryStep(linear, [10, 50, 30], 7)).toBe(20)
		expect(intervalCategoryStep(linear, [10], 7)).toBe(7)
	})
})

describe("intervalInsetRange — a continuous category axis keeps its end marks on the plot", () => {
	const rows = [{ g: "0" }, { g: "5" }, { g: "10" }, { g: "" }]

	it("reads each row's category position, skipping a blank", () => {
		const linear = scaleLinear().domain([0, 10]).range([0, 100])
		expect(intervalCategoryPositions(rows, "g", linear, "quantitative")).toEqual([0, 50, 100])
	})

	it("pulls the range in by the marks' half-width at each end", () => {
		const linear = scaleLinear().domain([0, 10]).range([0, 100])
		const positions = intervalCategoryPositions(rows, "g", linear, "quantitative")
		// Slot 50 px → half-width 9 px (Width 1), 18 px at Width 2.
		expect(intervalInsetRange(linear, positions, 1)).toEqual([9, 91])
		expect(intervalInsetRange(linear, positions, 2)).toEqual([18, 82])
	})

	it("works on a reversed (vertical) range too", () => {
		const linear = scaleLinear().domain([0, 10]).range([100, 0])
		expect(intervalInsetRange(linear, [0, 50, 100], 1)).toEqual([91, 9])
	})

	it("never pulls in more than a quarter of the range", () => {
		const linear = scaleLinear().domain([0, 10]).range([0, 100])
		expect(intervalInsetRange(linear, [0, 100], 3)).toEqual([25, 75])
	})

	it("one row: the slot falls back to a quarter of the range, as the layer's does", () => {
		const linear = scaleLinear().domain([0, 10]).range([0, 200])
		const half = intervalHalfWidth(50)
		expect(intervalInsetRange(linear, [100], 1)).toEqual([half, 200 - half])
	})

	it("a point scale pads itself; an empty range has nothing to pull in", () => {
		expect(intervalInsetRange(category, [100, 200], 1)).toBeNull()
		expect(intervalInsetRange(scaleLinear().domain([0, 1]).range([5, 5]), [5], 1)).toBeNull()
	})
})

describe("resolveRowIntervals — one mark per row", () => {
	it("resolves each interval in stored order, never sorted", () => {
		const out = resolveRowIntervals({
			rows: [{ g: "a", lo: "80", hi: "20" }],
			plan: plan([pair("lo", "hi")]),
			categoryScale: category,
			categoryType: "categorical",
			measureScale: measure,
		})
		expect(out).toHaveLength(1)
		expect(out[0]?.i).toBe(0)
		expect(out[0]?.center).toBe(50)
		expect(out[0]?.measure).toBeNull()
		// From is `lo` (80 → px 20), To is `hi` (20 → px 80): the larger
		// value stays first.
		expect(out[0]?.spans[0]?.from).toBeCloseTo(20, 9)
		expect(out[0]?.spans[0]?.to).toBeCloseTo(80, 9)
	})

	it("leaves a blank end's interval out, and a row with none at all", () => {
		const out = resolveRowIntervals({
			rows: [
				{ g: "a", lo: "", hi: "20", lo2: "1", hi2: "2" },
				{ g: "b", lo: "", hi: "20", lo2: "x", hi2: "2" },
				{ g: "zzz", lo: "1", hi: "2", lo2: "1", hi2: "2" },
			],
			plan: plan([pair("lo", "hi"), pair("lo2", "hi2", 1)]),
			categoryScale: category,
			categoryType: "categorical",
			measureScale: measure,
		})
		// Row b has no complete interval; row zzz has no category position.
		expect(out.map((r) => r.i)).toEqual([0])
		expect(out[0]?.spans).toEqual([null, { from: 99, to: 98 }])
	})

	it("reads the measure position for a box's median; a ± interval runs around it", () => {
		const out = resolveRowIntervals({
			rows: [{ g: "b", v: "50", e: "-10" }],
			plan: plan([{ kind: "plusMinus", index: 0, around: "v", amount: "e" }], { measureField: "v" }),
			categoryScale: category,
			categoryType: "categorical",
			measureScale: measure,
		})
		expect(out[0]?.measure).toBe(50)
		expect(out[0]?.spans).toEqual([{ from: 60, to: 40 }])
		expect(out[0]?.center).toBe(150)
	})
})

describe("error bars and ticks keep From and To", () => {
	const span = { from: 80, to: 20 }

	it("an error bar: the line From → To plus a cap at each end", () => {
		const { main, caps } = errorBarLines("single", "x", 50, span, 6)
		expect(main).toEqual({ x1: 50, y1: 80, x2: 50, y2: 20 })
		expect(caps).toEqual([
			{ x1: 44, y1: 80, x2: 56, y2: 80 },
			{ x1: 44, y1: 20, x2: 56, y2: 20 },
		])
		expect(INTERVAL_CAP_FRACTION).toBeGreaterThan(0)
	})

	it("the thick bar of a pair has no caps; a thin one does", () => {
		expect(errorBarLines("thick", "x", 50, span, 6).caps).toEqual([])
		expect(errorBarLines("thin", "x", 50, span, 6).caps).toHaveLength(2)
		expect(errorBarLines("single", "x", 50, span, 0).caps).toEqual([])
	})

	it("horizontal: the bar runs along x, its caps along y", () => {
		const { main, caps } = errorBarLines("single", "y", 50, span, 6)
		expect(main).toEqual({ x1: 80, y1: 50, x2: 20, y2: 50 })
		expect(caps[0]).toEqual({ x1: 80, y1: 44, x2: 80, y2: 56 })
	})

	it("OHLC ticks: From ticks toward the axis start, To toward its end", () => {
		expect(tickLines("openClose", "x", 50, span, 10)).toEqual([
			{ x1: 40, y1: 80, x2: 50, y2: 80 },
			{ x1: 50, y1: 20, x2: 60, y2: 20 },
		])
		expect(tickLines("line", "x", 50, span, 10)).toEqual([{ x1: 50, y1: 80, x2: 50, y2: 20 }])
		expect(tickLines("unused", "x", 50, span, 10)).toEqual([])
		// Horizontal: open ticks up, close ticks down.
		expect(tickLines("openClose", "y", 50, span, 10)).toEqual([
			{ x1: 80, y1: 40, x2: 80, y2: 50 },
			{ x1: 20, y1: 50, x2: 20, y2: 60 },
		])
	})

})

describe("rects", () => {
	it("a body spans the interval whichever end is larger", () => {
		expect(intervalRect("x", 50, { from: 80, to: 20 }, 10)).toEqual({ x: 40, y: 20, width: 20, height: 60 })
		expect(intervalRect("y", 50, { from: 20, to: 80 }, 10)).toEqual({ x: 20, y: 40, width: 60, height: 20 })
	})
})

describe("bands", () => {
	it("groups rows by series in first-seen order, each ordered by category position", () => {
		const items = [
			{ ...it_(200, [{ from: 1, to: 2 }], 0), row: { s: "A" } },
			{ ...it_(100, [{ from: 3, to: 4 }], 1), row: { s: "B" } },
			{ ...it_(50, [{ from: 5, to: 6 }], 2), row: { s: "A" } },
			{ ...it_(10, [{ from: 5, to: 6 }], 3), row: { s: "" } },
		]
		const series = bandSeries(items, "s")
		expect(series.map((s) => s.key)).toEqual(["A", "B"])
		expect(series[0]?.items.map((it) => it.i)).toEqual([2, 0])
	})

	it("a band goes forward along From and back along To, skipping rows without it", () => {
		const items = [
			it_(0, [{ from: 10, to: 20 }]),
			it_(5, [null]),
			it_(10, [{ from: 12, to: 24 }]),
		]
		expect(bandPolygonPoints("x", items, 0)).toBe("0,10 10,12 10,24 0,20")
		expect(bandPolygonPoints("y", items, 0)).toBe("10,0 12,10 24,10 20,0")
		expect(bandPolygonPoints("x", [it_(0, [{ from: 1, to: 2 }])], 0)).toBeNull()
	})

	it("a band's hover reports the row nearest the pointer along the category axis", () => {
		const items = [it_(0, [null], 0), it_(10, [null], 1), it_(20, [null], 2)]
		expect(nearestByCategory(items, 12)?.i).toBe(1)
		expect(nearestByCategory(items, null)?.i).toBe(0)
		expect(nearestByCategory([], 3)).toBeNull()
	})
})

describe("paint order", () => {
	it("paints the last interval first, so the first lands on top", () => {
		expect(paintOrder(3)).toEqual([2, 1, 0])
		expect(paintOrder(0)).toEqual([])
	})
})

describe("intervalMarkReach — how far a mark is drawn around a label's value", () => {
	const plan = (drawAs: IntervalPlan["drawAs"], roles: IntervalPlan["roles"]) => ({ drawAs, roles })
	it("error bars: the caps plus half the line across; half the line (a thick bar's own) along", () => {
		const one = plan("errorBars", ["single"])
		expect(intervalMarkReach(one, ["single"], 10, 3)).toEqual({ across: 6 + 1.5, along: 1.5 })
		const nested = plan("errorBars", ["thick", "thin"])
		expect(intervalMarkReach(nested, ["thin"], 10, 2).along).toBe(1)
		expect(intervalMarkReach(nested, ["thick"], 10, 2).along).toBe(2.5)
		// A thick bar alone has no caps: half its own stroke across.
		expect(intervalMarkReach(plan("errorBars", ["thick"]), ["thick"], 10, 2).across).toBe(2.5)
	})
	it("a box, a bar or ticks: the half-width plus half the outline across, half the outline along", () => {
		for (const d of ["box", "bars", "ticks"] as const)
			expect(intervalMarkReach(plan(d, ["single"]), ["single"], 10, 1)).toEqual({
				across: 10.5,
				along: 0.5,
			})
	})
	it("a band draws no width and no stroke", () => {
		expect(intervalMarkReach(plan("band", ["single"]), ["single"], 10, 3)).toEqual({
			across: 0,
			along: 0,
		})
	})
})
