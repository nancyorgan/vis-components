import { describe, expect, it } from "vitest"
import type { ChannelConfigs, IntervalPair, StoredIntervalDrawAs } from "./channelConfig"
import { ScatterMode } from "./chartModes/scatter"
import {
	intervalBoundName,
	intervalBoundNames,
	intervalBoundOptions,
	intervalLabelAnchor,
	intervalLabelRun,
	intervalLabelsPositioned,
	intervalLabelsWithoutPosition,
	intervalMeasureRowOverride,
	intervalMeasureRowUntouched,
	intervalPlottedEnds,
	usesIntervalBounds,
	withIntervalBoundFormats,
	withIntervalBounds,
} from "./intervalLabels"
import { intervalTooltipFields, resolveIntervalPlan, type IntervalPlan } from "./intervals"
import { emptyEncodings, type Encodings, type FieldType } from "./types"

const TYPES: Record<string, FieldType> = {
	cat: "categorical",
	score: "quantitative",
	margin: "quantitative",
	lo: "quantitative",
	hi: "quantitative",
	min: "quantitative",
	max: "quantitative",
	q1: "quantitative",
	q3: "quantitative",
	open: "quantitative",
	close: "quantitative",
}
const typeOf = (f: string) => TYPES[f]
const enc = (over: Partial<Record<keyof Encodings, string>>): Encodings => {
	const out = emptyEncodings()
	for (const [ch, field] of Object.entries(over)) out[ch as keyof Encodings] = { field: field ?? null }
	return out
}
const pairs = (
	list: Array<[string, string]>,
	drawAs?: StoredIntervalDrawAs
): ChannelConfigs => ({
	interval: {
		pairs: list.map(([from, to]): IntervalPair => ({ from, to })),
		...(drawAs ? { drawAs } : {}),
	},
})
const plan = (e: Encodings, c: ChannelConfigs): IntervalPlan =>
	resolveIntervalPlan(ScatterMode, e, c, typeOf) as IntervalPlan

const pm = plan(enc({ x: "cat", y: "score", interval: "margin" }), {})
const errorBars = plan(enc({ x: "cat", y: "score" }), pairs([["lo", "hi"]]))
const box = plan(enc({ x: "cat", y: "score" }), pairs([["q1", "q3"], ["min", "max"], ["lo", "hi"]], "box"))
const dumbbell = plan(enc({ x: "cat" }), pairs([["open", "close"]], "segment"))
const horizontal = plan(enc({ y: "cat", x: "score" }), pairs([["lo", "hi"]]))

describe("the ± bounds as label values, named from the measure", () => {
	it("are '<measure> low' / '<measure> high', the tooltip's names", () => {
		const names = intervalBoundNames(pm, Object.keys(TYPES))
		expect(names).toEqual({ measure: "score", low: "score low", high: "score high" })
		expect(intervalBoundOptions(names)).toEqual(["score low", "score high"])
		const tips = intervalTooltipFields({ score: "10", margin: "2" }, pm, Object.keys(TYPES))
		expect(tips.map((t) => t.name)).toEqual(intervalBoundOptions(names))
		expect(intervalBoundName("rate", "high")).toBe("rate high")
	})
	it("a data set column of that exact name wins: the computed one isn't offered", () => {
		const names = intervalBoundNames(pm, [...Object.keys(TYPES), "score high"])
		expect(names?.high).toBeNull()
		expect(intervalBoundOptions(names)).toEqual(["score low"])
	})
	it("pairs have none: their ends are columns already", () => {
		expect(intervalBoundNames(errorBars, Object.keys(TYPES))).toBeNull()
		expect(intervalBoundNames(null, [])).toBeNull()
	})
	it("rows carry the bounds' values while a label shows one; a blank end gets neither", () => {
		const names = intervalBoundNames(pm, Object.keys(TYPES))
		expect(usesIntervalBounds(names, [null, "cat"])).toBe(false)
		expect(usesIntervalBounds(names, ["score high"])).toBe(true)
		const rows = [
			{ cat: "a", score: "10", margin: "-2" },
			{ cat: "b", score: "10", margin: "" },
		]
		const out = withIntervalBounds(rows, pm, names)
		expect(out[0]).toEqual({ cat: "a", score: "10", margin: "-2", "score low": 8, "score high": 12 })
		expect(out[1]).toBe(rows[1])
		expect(rows[0]).not.toHaveProperty("score low")
		// Nothing to add → the same array.
		expect(withIntervalBounds(rows, errorBars, null)).toBe(rows)
	})
	it("carry no float noise: each bound at the precision its inputs carry", () => {
		const names = intervalBoundNames(pm, Object.keys(TYPES))
		const rows: Array<Record<string, unknown>> = [
			{ cat: "a", score: "4.9", margin: "0.6" },
			{ cat: "b", score: "3.8", margin: "0.6" },
		]
		const out = withIntervalBounds(rows, pm, names)
		expect(out.map((r) => [r["score low"], r["score high"]])).toEqual([
			[4.3, 5.5],
			[3.2, 4.4],
		])
	})
	it("print in the measure's label format unless given their own", () => {
		const names = intervalBoundNames(pm, Object.keys(TYPES))
		const cfg = { fieldFormats: { score: ".1f", "score high": "$,.0f" } }
		expect(withIntervalBoundFormats(cfg, names).fieldFormats).toEqual({
			score: ".1f",
			"score low": ".1f",
			"score high": "$,.0f",
		})
		// No measure format → nothing to fold; same object.
		const bare = { fieldFormats: {} }
		expect(withIntervalBoundFormats(bare, names)).toBe(bare)
	})
})

describe("where a label sits: at the plotted values it shows, else on the point", () => {
	it("the plotted ends are the drawn pairs' variables and the ± bounds", () => {
		expect([...intervalPlottedEnds(errorBars, null).keys()]).toEqual(["lo", "hi"])
		// A Box's third interval draws nothing, so it has no ends.
		expect([...intervalPlottedEnds(box, null).keys()]).toEqual(["q1", "q3", "min", "max"])
		const names = intervalBoundNames(pm, Object.keys(TYPES))
		expect([...intervalPlottedEnds(pm, names).values()]).toEqual([
			{ field: "score low", specIndex: 0, side: "from" },
			{ field: "score high", specIndex: 0, side: "to" },
		])
	})
	it("a label showing an end sits at it; one showing the measure, or nothing the Interval row names, on the point", () => {
		const plotted = intervalPlottedEnds(box, null)
		expect(intervalLabelAnchor(["max"], box, plotted)).toEqual({
			kind: "ends",
			ends: [{ field: "max", specIndex: 1, side: "to" }],
		})
		expect(intervalLabelAnchor(["cat", "q1", "q3"], box, plotted)).toMatchObject({
			kind: "ends",
			ends: [{ field: "q1" }, { field: "q3" }],
		})
		expect(intervalLabelAnchor(["score", "q1"], box, plotted)).toEqual({ kind: "point" })
		expect(intervalLabelAnchor(["cat"], box, plotted)).toEqual({ kind: "point" })
		// The ± variable is no end: a label of it stays on the point.
		expect(intervalLabelAnchor(["margin"], pm, intervalPlottedEnds(pm, null))).toEqual({ kind: "point" })
	})
	it("a label of an interval that draws nothing sits nowhere — never on the point", () => {
		// The Box's third interval is drawn by nothing.
		expect(intervalLabelAnchor(["lo"], box, intervalPlottedEnds(box, null))).toEqual({ kind: "none" })
		// q1 changed to categorical: the box's first pair draws nothing; its
		// labels don't fall onto the median, and q3's neither.
		const broken = resolveIntervalPlan(
			ScatterMode,
			enc({ x: "cat", y: "score" }),
			pairs([["q1", "q3"], ["min", "max"]], "box"),
			(f) => (f === "q1" ? "categorical" : TYPES[f])
		) as IntervalPlan
		const plotted = intervalPlottedEnds(broken, null)
		expect([...plotted.keys()]).toEqual(["min", "max"])
		expect(intervalLabelAnchor(["q1"], broken, plotted)).toEqual({ kind: "none" })
		expect(intervalLabelAnchor(["q3"], broken, plotted)).toEqual({ kind: "none" })
		expect(intervalLabelAnchor(["min"], broken, plotted)).toMatchObject({ kind: "ends" })
		expect(intervalLabelAnchor(["score"], broken, plotted)).toEqual({ kind: "point" })
	})
	it("one end's run points away from the other end of its own interval, row by row", () => {
		const ends = intervalPlottedEnds(dumbbell, null)
		const open = [ends.get("open")!]
		const close = [ends.get("close")!]
		// A rising row: open below close.
		expect(intervalLabelRun({ open: "10", close: "20" }, dumbbell, open)).toEqual({
			start: 10,
			end: 10,
			outward: -1,
			drawn: open,
		})
		expect(intervalLabelRun({ open: "10", close: "20" }, dumbbell, close)?.outward).toBe(1)
		// A falling row flips both.
		expect(intervalLabelRun({ open: "20", close: "10" }, dumbbell, open)?.outward).toBe(1)
		expect(intervalLabelRun({ open: "20", close: "10" }, dumbbell, close)?.outward).toBe(-1)
		// Ends that meet: From down, To up.
		expect(intervalLabelRun({ open: "5", close: "5" }, dumbbell, open)?.outward).toBe(-1)
		expect(intervalLabelRun({ open: "5", close: "5" }, dumbbell, close)?.outward).toBe(1)
	})
	it("a row whose interval is skipped (an end blank) still labels the end that has a value", () => {
		const ends = intervalPlottedEnds(dumbbell, null)
		const open = [ends.get("open")!]
		const close = [ends.get("close")!]
		// The blank end has no value: its label draws nothing.
		expect(intervalLabelRun({ open: "5", close: "" }, dumbbell, close)).toBeNull()
		expect(intervalLabelRun({ open: "", close: "" }, dumbbell, open)).toBeNull()
		// The end that IS a number sits at its value, on the side it takes
		// when the two are level (From down, To up), against no mark.
		expect(intervalLabelRun({ open: "4.3", close: "" }, dumbbell, open)).toEqual({
			start: 4.3,
			end: 4.3,
			outward: -1,
			drawn: [],
		})
		expect(intervalLabelRun({ open: "", close: "5" }, dumbbell, close)).toEqual({
			start: 5,
			end: 5,
			outward: 1,
			drawn: [],
		})
		// A label showing both: the one value there is, no mark.
		expect(intervalLabelRun({ open: "4.3", close: "" }, dumbbell, [...ends.values()])).toEqual({
			start: 4.3,
			end: 4.3,
			outward: 1,
			drawn: [],
		})
	})
	it("several ends run from the lowest value shown to the highest, pointing up", () => {
		const ends = [...intervalPlottedEnds(dumbbell, null).values()]
		expect(intervalLabelRun({ open: "20", close: "10" }, dumbbell, ends)).toEqual({
			start: 10,
			end: 20,
			outward: 1,
			drawn: ends,
		})
		expect(intervalLabelRun({ open: "", close: "" }, dumbbell, ends)).toBeNull()
	})
	it("several ends: only the ones whose interval the row draws are placed against", () => {
		const ends = [...intervalPlottedEnds(box, null).values()]
		const q1 = ends.find((e) => e.field === "q1")!
		const max = ends.find((e) => e.field === "max")!
		// q3 blank: the box's body is skipped, its whiskers drawn.
		const run = intervalLabelRun({ q1: "4", q3: "", min: "1", max: "9" }, box, [q1, max])
		expect(run).toEqual({ start: 4, end: 9, outward: 1, drawn: [max] })
	})
	it("a ± bound's run is the measure minus / plus the variable", () => {
		const names = intervalBoundNames(pm, Object.keys(TYPES))
		const ends = intervalPlottedEnds(pm, names)
		expect(intervalLabelRun({ score: "10", margin: "2" }, pm, [ends.get("score low")!])).toEqual({
			start: 8,
			end: 8,
			outward: -1,
			drawn: [ends.get("score low")!],
		})
		// A bound is computed from both: with either blank it has no value.
		expect(intervalLabelRun({ score: "10", margin: "" }, pm, [ends.get("score high")!])).toBeNull()
	})
})

describe("the measure-axis row", () => {
	it("moves every label only when it names a field other than the chart's measure", () => {
		expect(intervalMeasureRowOverride("score", errorBars)).toBeNull()
		expect(intervalMeasureRowOverride(null, errorBars)).toBeNull()
		expect(intervalMeasureRowOverride("hi", errorBars)).toBe("hi")
		// Nothing on the measure axis: any field overrides.
		expect(intervalMeasureRowOverride("hi", dumbbell)).toBe("hi")
	})
	it("is untouched unless it names another field or reads '— none —'", () => {
		expect(intervalMeasureRowUntouched({ field: "score" }, errorBars)).toBe(true)
		expect(intervalMeasureRowUntouched({ field: null }, dumbbell)).toBe(true)
		expect(intervalMeasureRowUntouched(undefined, dumbbell)).toBe(true)
		expect(intervalMeasureRowUntouched({ field: null, none: true }, errorBars)).toBe(false)
		expect(intervalMeasureRowUntouched({ field: "hi" }, errorBars)).toBe(false)
	})
	it("the labels draw with the category row alone on x + interval, never after '— none —'", () => {
		expect(intervalLabelsPositioned(dumbbell, { x: { field: "cat" }, y: { field: null } })).toBe(true)
		expect(
			intervalLabelsPositioned(dumbbell, { x: { field: "cat" }, y: { field: null, none: true } })
		).toBe(false)
		expect(intervalLabelsPositioned(dumbbell, { x: { field: null }, y: { field: null } })).toBe(false)
		// Horizontal: the category row is Y.
		expect(intervalLabelsPositioned(horizontal, { y: { field: "cat" }, x: { field: "score" } })).toBe(
			true
		)
	})
	it("says when a label has no position: nothing on the measure axis and nothing plotted shown", () => {
		expect(intervalLabelsWithoutPosition([["open"], ["cat"]], dumbbell, null, null)).toBe(true)
		expect(intervalLabelsWithoutPosition([["open", "cat"]], dumbbell, null, null)).toBe(false)
		// A measure-row variable positions it.
		expect(intervalLabelsWithoutPosition([["cat"]], dumbbell, null, "open")).toBe(false)
		// With a measure, it sits on the point.
		expect(intervalLabelsWithoutPosition([["cat"]], errorBars, null, null)).toBe(false)
	})
})
