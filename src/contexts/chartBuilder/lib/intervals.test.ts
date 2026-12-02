import { describe, expect, it } from "vitest"
import type { ChannelConfigs, IntervalPair } from "./channelConfig"
import { getChartModeDef } from "./chartMode"
import { BarsXMode } from "./chartModes/barsX"
import { ScatterMode } from "./chartModes/scatter"
import {
	INTERVAL_BAND_OPACITY,
	INTERVAL_DRAW_AS_LABELS,
	INTERVAL_INERT_HELP,
	INTERVAL_ROLE_LABELS,
	INTERVAL_THICK_STROKE_FACTOR,
	intervalAutoDrawAs,
	intervalAxisTitle,
	intervalBounds,
	intervalBoundsForDisplay,
	intervalDrawAsEdited,
	intervalDrawAsOptions,
	intervalDrawn,
	intervalDrawsFill,
	intervalDrawsLine,
	intervalFillDefaultOpacity,
	intervalLineDefaultWidth,
	intervalExtent,
	intervalFieldNames,
	intervalHasWidth,
	intervalInertReason,
	intervalMeasureAxis,
	intervalMeasureField,
	intervalPairOptions,
	intervalRoles,
	intervalSingleOptions,
	intervalSlotStep,
	intervalTooltipFields,
	intervalBoundName,
	isIntervalVariable,
	lineOrderAxis,
	resolveIntervalLineWidth,
	resolveIntervalDrawAs,
	resolveIntervalPlan,
	type IntervalPlan,
	type IntervalSpec,
} from "./intervals"
import { emptyEncodings, type Encodings, type FieldType } from "./types"

const TYPES: Record<string, FieldType> = {
	cat: "categorical",
	day: "temporal",
	year: "quantitative",
	value: "quantitative",
	se: "quantitative",
	lo: "quantitative",
	hi: "quantitative",
	open: "quantitative",
	close: "quantitative",
	low: "quantitative",
	high: "quantitative",
	group: "categorical",
	rank: "ordinal",
}
const typeOf = (f: string) => TYPES[f]
const enc = (over: Partial<Record<keyof Encodings, string>>): Encodings => {
	const out = emptyEncodings()
	for (const [ch, field] of Object.entries(over)) out[ch as keyof Encodings] = { field: field ?? null }
	return out
}
const pairs = (...list: Array<[string | null, string | null]>): ChannelConfigs => ({
	interval: { pairs: list.map(([from, to]): IntervalPair => ({ from, to })) },
})
const FIELDS = Object.entries(TYPES).map(([name, type]) => ({ name, type }))

describe("intervalMeasureAxis — which axis an interval runs along", () => {
	it("both mapped: y when y is quantitative (both quantitative included)", () => {
		expect(intervalMeasureAxis(enc({ x: "cat", y: "value" }), typeOf)).toBe("y")
		expect(intervalMeasureAxis(enc({ x: "year", y: "value" }), typeOf)).toBe("y")
	})
	it("both mapped: x when only x is quantitative", () => {
		expect(intervalMeasureAxis(enc({ x: "value", y: "cat" }), typeOf)).toBe("x")
		expect(intervalMeasureAxis(enc({ x: "value", y: "day" }), typeOf)).toBe("x")
	})
	it("both mapped, neither quantitative: none", () => {
		expect(intervalMeasureAxis(enc({ x: "cat", y: "day" }), typeOf)).toBeNull()
		expect(intervalMeasureAxis(enc({ x: "cat", y: "rank" }), typeOf)).toBeNull()
	})
	it("one mapped: the other axis, whatever its type", () => {
		expect(intervalMeasureAxis(enc({ x: "cat" }), typeOf)).toBe("y")
		expect(intervalMeasureAxis(enc({ x: "value" }), typeOf)).toBe("y")
		expect(intervalMeasureAxis(enc({ y: "cat" }), typeOf)).toBe("x")
	})
	it("none mapped: none", () => {
		expect(intervalMeasureAxis(enc({}), typeOf)).toBeNull()
	})
	it("the measure field is the quantitative position on that axis, else none", () => {
		expect(intervalMeasureField(enc({ x: "cat", y: "value" }), typeOf)).toBe("value")
		expect(intervalMeasureField(enc({ x: "value", y: "cat" }), typeOf)).toBe("value")
		expect(intervalMeasureField(enc({ x: "cat" }), typeOf)).toBeNull()
		expect(intervalMeasureField(enc({ x: "cat", y: "day" }), typeOf)).toBeNull()
		expect(intervalMeasureField(enc({}), typeOf)).toBeNull()
	})
	it("tolerates encodings saved before the channel existed", () => {
		const legacy = { x: { field: "cat" } } as unknown as Encodings
		expect(intervalMeasureAxis(legacy, typeOf)).toBe("y")
		expect(intervalFieldNames(legacy, {})).toEqual([])
	})
})

describe("variable options", () => {
	it("only quantitative variables are interval variables", () => {
		expect(isIntervalVariable("quantitative")).toBe(true)
		for (const t of ["categorical", "ordinal", "temporal", undefined] as const)
			expect(isIntervalVariable(t)).toBe(false)
	})
	it("the single ± row offers quantitative variables but the measure — none without a measure", () => {
		expect(intervalSingleOptions(FIELDS, enc({ x: "cat", y: "value" }), typeOf)).toEqual([
			"year",
			"se",
			"lo",
			"hi",
			"open",
			"close",
			"low",
			"high",
		])
		expect(intervalSingleOptions(FIELDS, enc({ x: "cat" }), typeOf)).toEqual([])
		expect(intervalSingleOptions(FIELDS, enc({ x: "cat", y: "day" }), typeOf)).toEqual([])
	})
	it("on a scatter (numbers on both axes) neither position's variable is a ± amount", () => {
		// y is the measure; x is the category position the intervals sit along.
		const both = intervalSingleOptions(FIELDS, enc({ x: "year", y: "value" }), typeOf)
		expect(both).not.toContain("year")
		expect(both).not.toContain("value")
		expect(both).toEqual(["se", "lo", "hi", "open", "close", "low", "high"])
		// Measure on x: y is the category position.
		const horizontal = intervalSingleOptions(FIELDS, enc({ x: "value", y: "cat" }), typeOf)
		expect(horizontal).not.toContain("value")
		expect(horizontal).toContain("year")
	})
	it("a stored ± variable on the category position still draws (only the list leaves it out)", () => {
		const plan = resolveIntervalPlan(ScatterMode, enc({ x: "year", y: "value", interval: "year" }), {}, typeOf)
		expect(plan?.specs).toEqual([{ kind: "plusMinus", index: 0, around: "value", amount: "year" }])
	})
	it("a pair's pickers offer every quantitative variable", () => {
		expect(intervalPairOptions(FIELDS)).toEqual(["year", "value", "se", "lo", "hi", "open", "close", "low", "high"])
	})
})

describe("Draw as", () => {
	it("Connection mapped: a band only", () => {
		expect(intervalDrawAsOptions(enc({ x: "year", y: "value", connection: "group", interval: "se" }), {})).toEqual([
			"band",
		])
		expect(resolveIntervalDrawAs(enc({ x: "year", y: "value", connection: "group" }), pairs(["lo", "hi"]))).toBe(
			"band"
		)
	})
	it("the ± variable: error bars, box and bars — no segment or ticks", () => {
		expect(intervalDrawAsOptions(enc({ x: "cat", y: "value", interval: "se" }), {})).toEqual([
			"errorBars",
			"box",
			"bars",
		])
	})
	it("Segment needs one complete pair, Ticks the first two", () => {
		const e = enc({ x: "cat" })
		expect(intervalDrawAsOptions(e, pairs([null, null]))).toEqual(["errorBars", "box", "bars"])
		expect(intervalDrawAsOptions(e, pairs(["lo", null]))).toEqual(["errorBars", "box", "bars"])
		expect(intervalDrawAsOptions(e, pairs(["lo", "hi"]))).toEqual(["errorBars", "box", "bars", "segment"])
		expect(intervalDrawAsOptions(e, pairs(["open", "close"], ["low", null]))).toEqual([
			"errorBars",
			"box",
			"bars",
			"segment",
		])
		expect(intervalDrawAsOptions(e, pairs(["open", "close"], ["low", "high"]))).toEqual([
			"errorBars",
			"box",
			"bars",
			"segment",
			"ticks",
		])
		// Two complete pairs, but not the first two: the open / close ticks
		// (the first slot) would be missing.
		expect(intervalDrawAsOptions(e, pairs([null, "close"], ["low", "high"], ["lo", "hi"]))).not.toContain(
			"ticks"
		)
	})
	it("default: error bars with both positions mapped, else bars", () => {
		expect(resolveIntervalDrawAs(enc({ x: "cat", y: "value", interval: "se" }), {})).toBe("errorBars")
		expect(resolveIntervalDrawAs(enc({ x: "cat", y: "value" }), pairs(["lo", "hi"]))).toBe("errorBars")
		expect(resolveIntervalDrawAs(enc({ x: "cat" }), pairs(["lo", "hi"]))).toBe("bars")
		expect(resolveIntervalDrawAs(enc({ y: "cat" }), pairs(["lo", "hi"]))).toBe("bars")
	})
	it("a stored pick that fits wins; one that doesn't draws as on auto", () => {
		const two: ChannelConfigs = { interval: { pairs: [{ from: "open", to: "close" }, { from: "low", to: "high" }], drawAs: "ticks" } }
		expect(resolveIntervalDrawAs(enc({ x: "day" }), two)).toBe("ticks")
		const one: ChannelConfigs = { interval: { pairs: [{ from: "open", to: "close" }], drawAs: "ticks" } }
		expect(resolveIntervalDrawAs(enc({ x: "day" }), one)).toBe("bars")
		const box: ChannelConfigs = { interval: { pairs: [{ from: "open", to: "close" }], drawAs: "box" } }
		expect(resolveIntervalDrawAs(enc({ x: "day" }), box)).toBe("box")
		// Connection overrides any stored pick.
		expect(resolveIntervalDrawAs(enc({ x: "day", y: "value", connection: "group" }), box)).toBe("band")
	})
	it("nothing draws without an interval, without a position, or for a ± variable missing a position", () => {
		expect(resolveIntervalDrawAs(enc({ x: "cat", y: "value" }), {})).toBeNull()
		expect(resolveIntervalDrawAs(enc({ x: "cat" }), pairs([null, null]))).toBeNull()
		expect(resolveIntervalDrawAs(enc({}), pairs(["lo", "hi"]))).toBeNull()
		expect(resolveIntervalDrawAs(enc({ x: "cat", interval: "se" }), {})).toBeNull()
	})
	it("pairs win over a stray ± variable (the shelf keeps them exclusive)", () => {
		const e = enc({ x: "cat", y: "value", interval: "se" })
		expect(intervalDrawAsOptions(e, pairs(["lo", "hi"]))).toContain("segment")
		expect(intervalFieldNames(e, pairs(["lo", "hi"]))).toEqual(["lo", "hi"])
	})
	it("the menus' gate: only a mode that draws intervals", () => {
		const e = enc({ x: "cat", y: "value", interval: "se" })
		expect(intervalDrawn(ScatterMode.canvas, e, {})).toBe("errorBars")
		expect(intervalDrawn(BarsXMode.canvas, e, {})).toBeNull()
		expect(intervalDrawn({}, e, {})).toBeNull()
	})
	it("every choice has a label", () => {
		expect(INTERVAL_DRAW_AS_LABELS).toEqual({
			band: "Band",
			errorBars: "Error bars",
			box: "Box",
			bars: "Bars",
			segment: "Segment",
			ticks: "Ticks",
		})
	})
})

describe("intervalRoles — the order of the intervals sets their roles", () => {
	it("error bars: one is single; with more, the first is thick and the rest thin", () => {
		expect(intervalRoles("errorBars", [0])).toEqual(["single"])
		expect(intervalRoles("errorBars", [0, 1])).toEqual(["thick", "thin"])
		expect(intervalRoles("errorBars", [0, 1, 2])).toEqual(["thick", "thin", "thin"])
	})
	it("box: body, whiskers, then unused", () => {
		expect(intervalRoles("box", [0])).toEqual(["body"])
		expect(intervalRoles("box", [0, 1, 2])).toEqual(["body", "whiskers", "unused"])
	})
	it("ticks: open–close ticks, the line, then unused", () => {
		expect(intervalRoles("ticks", [0, 1, 2])).toEqual(["openClose", "line", "unused"])
	})
	it("bands: one is single; nested, the first is innermost", () => {
		expect(intervalRoles("band", [0])).toEqual(["single"])
		expect(intervalRoles("band", [0, 1, 2])).toEqual(["innerBand", "outerBand", "outerBand"])
	})
	it("bars and segments: each its own", () => {
		expect(intervalRoles("bars", [0, 1])).toEqual(["single", "single"])
		expect(intervalRoles("segment", [0, 1, 2])).toEqual(["single", "single", "single"])
	})
	it("a role is its STORED slot's: a pair that draws nothing never moves the next one up", () => {
		// The first pair doesn't draw: the second stays the whiskers (no body),
		// the line (no open / close ticks), a thin bar or an outer band.
		expect(intervalRoles("box", [1])).toEqual(["whiskers"])
		expect(intervalRoles("box", [2])).toEqual(["unused"])
		expect(intervalRoles("ticks", [1, 2])).toEqual(["line", "unused"])
		expect(intervalRoles("errorBars", [1, 2])).toEqual(["thin", "thin"])
		expect(intervalRoles("band", [1, 2])).toEqual(["outerBand", "outerBand"])
		// One drawn alone is a single error bar / band, whatever its slot.
		expect(intervalRoles("errorBars", [1])).toEqual(["single"])
		expect(intervalRoles("band", [2])).toEqual(["single"])
	})
	it("no intervals, no roles", () => {
		expect(intervalRoles("box", [])).toEqual([])
	})
	it("every role has a label; a single interval has none", () => {
		expect(INTERVAL_ROLE_LABELS.single).toBe("")
		expect(INTERVAL_ROLE_LABELS.body).toBe("Box")
		expect(INTERVAL_ROLE_LABELS.innerBand).toBe("Inner band")
		for (const [role, label] of Object.entries(INTERVAL_ROLE_LABELS))
			if (role !== "single") expect(label.length).toBeGreaterThan(0)
	})
})

describe("intervalInertReason / resolveIntervalPlan", () => {
	const scatter = ScatterMode
	it("nothing mapped on Interval: no reason, no plan", () => {
		expect(intervalInertReason(scatter, enc({ x: "cat", y: "value" }), {}, typeOf)).toBeNull()
		expect(resolveIntervalPlan(scatter, enc({ x: "cat", y: "value" }), {}, typeOf)).toBeNull()
	})
	it("a chart type that doesn't draw intervals", () => {
		const e = enc({ x: "cat", length: "value", interval: "se" })
		expect(intervalInertReason(BarsXMode, e, {}, typeOf)).toBe("unsupportedChart")
		expect(resolveIntervalPlan(BarsXMode, e, {}, typeOf)).toBeNull()
	})
	it("no position mapped", () => {
		expect(intervalInertReason(scatter, enc({}), pairs(["lo", "hi"]), typeOf)).toBe("noPosition")
	})
	it("both positions mapped, neither quantitative", () => {
		expect(intervalInertReason(scatter, enc({ x: "cat", y: "day" }), pairs(["lo", "hi"]), typeOf)).toBe(
			"noQuantitativeAxis"
		)
		// Without a type lookup the axes can't be told apart.
		expect(intervalInertReason(scatter, enc({ x: "cat", y: "value" }), pairs(["lo", "hi"]), undefined)).toBe(
			"noQuantitativeAxis"
		)
	})
	it("a ± variable with no measure position", () => {
		expect(intervalInertReason(scatter, enc({ x: "cat", interval: "se" }), {}, typeOf)).toBe("singleNeedsMeasure")
	})
	it("pairs with no complete one", () => {
		expect(intervalInertReason(scatter, enc({ x: "cat" }), pairs([null, null]), typeOf)).toBe("incomplete")
		expect(intervalInertReason(scatter, enc({ x: "cat" }), pairs(["lo", null], [null, "hi"]), typeOf)).toBe(
			"incomplete"
		)
	})
	it("a pair whose side is no longer a quantitative variable draws nothing, as if incomplete", () => {
		// "lo" switched to categorical after it was picked; "gone" names no field.
		const changed = (f: string) => (f === "lo" ? "categorical" : f === "gone" ? undefined : TYPES[f])
		const e = enc({ x: "cat", y: "value" })
		for (const cfg of [pairs(["lo", "hi"]), pairs(["open", "gone"]), pairs(["group", "hi"])]) {
			expect(intervalInertReason(scatter, e, cfg, changed)).toBe("incomplete")
			expect(resolveIntervalPlan(scatter, e, cfg, changed)).toBeNull()
		}
		// Another pair that still fits draws on its own, keeping its index;
		// the stored pairs are left as they are.
		const cfg = pairs(["lo", "hi"], ["open", "close"])
		const plan = resolveIntervalPlan(scatter, e, cfg, changed)
		expect(plan?.specs).toEqual([{ kind: "pair", index: 1, from: "open", to: "close" }])
		expect(plan?.options).not.toContain("ticks")
		expect(cfg).toEqual(pairs(["lo", "hi"], ["open", "close"]))
		// Without a type lookup only completeness counts.
		expect(resolveIntervalPlan(scatter, enc({ x: "cat" }), pairs(["group", "hi"]), undefined)?.specs).toHaveLength(1)
	})
	it("a ± variable that is no longer quantitative draws nothing, as a pair's side does", () => {
		// "se" switched to categorical after it was picked; "gone" names no field.
		const changed = (f: string) => (f === "se" ? "categorical" : f === "gone" ? undefined : TYPES[f])
		for (const amount of ["se", "gone", "group"]) {
			const e = enc({ x: "cat", y: "value", interval: amount })
			expect(intervalInertReason(scatter, e, {}, changed), amount).toBe("singleNotQuantitative")
			expect(resolveIntervalPlan(scatter, e, {}, changed), amount).toBeNull()
		}
		// The stored pick is kept: switching the type back draws it again.
		const e = enc({ x: "cat", y: "value", interval: "se" })
		expect(e.interval).toEqual({ field: "se" })
		expect(resolveIntervalPlan(scatter, e, {}, typeOf)?.specs).toHaveLength(1)
		// The measure is asked for first.
		expect(intervalInertReason(scatter, enc({ x: "cat", interval: "se" }), {}, changed)).toBe("singleNeedsMeasure")
	})
	it("every reason has help", () => {
		for (const reason of [
			"unsupportedChart",
			"noPosition",
			"noQuantitativeAxis",
			"singleNeedsMeasure",
			"singleNotQuantitative",
			"incomplete",
		] as const)
			expect(INTERVAL_INERT_HELP[reason].length).toBeGreaterThan(0)
	})

	it("Y ± V: error bars around the measure, points kept", () => {
		const plan = resolveIntervalPlan(scatter, enc({ x: "cat", y: "value", interval: "se" }), {}, typeOf)
		expect(plan).toEqual<IntervalPlan>({
			axis: "y",
			categoryAxis: "x",
			categoryField: "cat",
			measureField: "value",
			seriesField: null,
			drawAs: "errorBars",
			options: ["errorBars", "box", "bars"],
			specs: [{ kind: "plusMinus", index: 0, around: "value", amount: "se" }],
			roles: ["single"],
			pairFields: [],
			hidesPoints: false,
		})
	})
	it("a pair that stops drawing keeps its slot: the next pair keeps its role", () => {
		// A box from quartiles and whiskers; q1 ("lo") changed to categorical.
		const changed = (f: string) => (f === "lo" ? "categorical" : TYPES[f])
		const cfg: ChannelConfigs = {
			interval: { pairs: [{ from: "lo", to: "hi" }, { from: "low", to: "high" }], drawAs: "box" },
		}
		const plan = resolveIntervalPlan(scatter, enc({ x: "cat", y: "value" }), cfg, changed)
		expect(plan?.drawAs).toBe("box")
		expect(plan?.specs).toEqual([{ kind: "pair", index: 1, from: "low", to: "high" }])
		expect(plan?.roles).toEqual(["whiskers"])
		// Every variable the pairs name, drawn or not.
		expect(plan?.pairFields).toEqual(["lo", "hi", "low", "high"])
		// While pair 1 is re-picked (From cleared), pair 2 stays the whiskers too.
		const repicking: ChannelConfigs = {
			interval: { pairs: [{ from: null, to: "hi" }, { from: "low", to: "high" }], drawAs: "box" },
		}
		expect(resolveIntervalPlan(scatter, enc({ x: "cat", y: "value" }), repicking, typeOf)?.roles).toEqual([
			"whiskers",
		])
		// Under Ticks with the first pair broken, Ticks no longer fits.
		const ticks: ChannelConfigs = { interval: { ...cfg.interval, drawAs: "ticks" } }
		expect(resolveIntervalPlan(scatter, enc({ x: "cat" }), ticks, changed)?.drawAs).toBe("bars")
	})
	it("x + two pairs drawn as Box: a candlestick on a measure axis with no field", () => {
		const cfg: ChannelConfigs = {
			interval: { pairs: [{ from: "open", to: "close" }, { from: "low", to: "high" }], drawAs: "box" },
		}
		const plan = resolveIntervalPlan(scatter, enc({ x: "day", hue: "group" }), cfg, typeOf)
		expect(plan).toMatchObject({
			axis: "y",
			categoryAxis: "x",
			categoryField: "day",
			measureField: null,
			drawAs: "box",
			roles: ["body", "whiskers"],
			hidesPoints: true,
		})
		expect(plan?.options).toEqual(["errorBars", "box", "bars", "segment", "ticks"])
		expect(plan?.specs).toEqual([
			{ kind: "pair", index: 0, from: "open", to: "close" },
			{ kind: "pair", index: 1, from: "low", to: "high" },
		])
	})
	it("a horizontal chart: the measure on x", () => {
		const plan = resolveIntervalPlan(scatter, enc({ y: "cat" }), pairs(["lo", "hi"]), typeOf)
		expect(plan).toMatchObject({ axis: "x", categoryAxis: "y", categoryField: "cat", drawAs: "bars" })
	})
	it("a line chart: bands along each Connection series", () => {
		const plan = resolveIntervalPlan(
			scatter,
			enc({ x: "year", y: "value", connection: "group" }),
			pairs(["lo", "hi"], ["low", "high"]),
			typeOf
		)
		expect(plan).toMatchObject({
			drawAs: "band",
			options: ["band"],
			seriesField: "group",
			roles: ["innerBand", "outerBand"],
			hidesPoints: false,
		})
	})
	it("specs keep the stored order and index, skip incomplete pairs and pairs on the other axis, at most three", () => {
		const cfg: ChannelConfigs = {
			interval: {
				pairs: [
					{ from: "hi", to: "lo" },
					{ from: null, to: "close" },
					{ from: "open", to: "close", axis: "x" },
					{ from: "low", to: "high", axis: "y" },
					{ from: "year", to: "value" },
					{ from: "se", to: "value" },
				],
			},
		}
		const plan = resolveIntervalPlan(scatter, enc({ x: "cat" }), cfg, typeOf)
		expect(plan?.specs).toEqual([
			{ kind: "pair", index: 0, from: "hi", to: "lo" },
			{ kind: "pair", index: 3, from: "low", to: "high" },
			{ kind: "pair", index: 4, from: "year", to: "value" },
		])
		expect(plan?.roles).toEqual(["single", "single", "single"])
	})
	it("a stored Draw as that no longer fits falls back to auto", () => {
		const cfg: ChannelConfigs = { interval: { pairs: [{ from: "lo", to: "hi" }], drawAs: "ticks" } }
		expect(resolveIntervalPlan(scatter, enc({ x: "cat", y: "value" }), cfg, typeOf)?.drawAs).toBe("errorBars")
	})
	it("the plan matches the mode detection the renderer uses", () => {
		const e = enc({ x: "cat", interval: "se", y: "value" })
		const mode = getChartModeDef(e, typeOf, {})
		expect(mode.id).toBe("scatter")
		expect(resolveIntervalPlan(mode, e, {}, typeOf)?.drawAs).toBe("errorBars")
	})
})

describe("the Interval panel's untouched Draw as, its Width and its changed mark", () => {
	const scatter = ScatterMode
	const plan = (e: Encodings, cfg: ChannelConfigs) => resolveIntervalPlan(scatter, e, cfg, typeOf)
	it("intervalAutoDrawAs is what a plan with no pick draws", () => {
		for (const [e, cfg] of [
			[enc({ x: "cat", y: "value", interval: "se" }), {}],
			[enc({ x: "cat" }), pairs(["lo", "hi"])],
			[enc({ y: "cat" }), pairs(["lo", "hi"], ["low", "high"])],
			[enc({ x: "year", y: "value", connection: "group" }), pairs(["lo", "hi"])],
		] as const) {
			const p = plan(e, cfg)
			expect(p).not.toBeNull()
			expect(intervalAutoDrawAs(p!)).toBe(p!.drawAs)
		}
		expect(intervalAutoDrawAs({ seriesField: null, measureField: "value" })).toBe("errorBars")
		expect(intervalAutoDrawAs({ seriesField: null, measureField: null })).toBe("bars")
		expect(intervalAutoDrawAs({ seriesField: "group", measureField: "value" })).toBe("band")
	})
	it("Width sizes error-bar caps, boxes, bars and ticks — not bands or segments", () => {
		expect(
			(["errorBars", "box", "bars", "ticks", "segment", "band"] as const).filter(intervalHasWidth)
		).toEqual(["errorBars", "box", "bars", "ticks"])
	})
	it("Draw as reads changed only for a pick that draws and differs from auto", () => {
		const e = enc({ x: "cat", y: "value" })
		const box: ChannelConfigs = { interval: { pairs: [{ from: "lo", to: "hi" }], drawAs: "box" } }
		expect(intervalDrawAsEdited(plan(e, box), box)).toBe(true)
		// The auto value picked explicitly is the untouched state.
		const same: ChannelConfigs = { interval: { pairs: [{ from: "lo", to: "hi" }], drawAs: "errorBars" } }
		expect(intervalDrawAsEdited(plan(e, same), same)).toBe(false)
		// A pick that doesn't fit draws as auto: nothing to show as changed.
		const ticks: ChannelConfigs = { interval: { pairs: [{ from: "lo", to: "hi" }], drawAs: "ticks" } }
		expect(intervalDrawAsEdited(plan(e, ticks), ticks)).toBe(false)
		// Connection hides the control (a band), whatever is stored.
		const line = enc({ x: "year", y: "value", connection: "group" })
		expect(intervalDrawAsEdited(plan(line, box), box)).toBe(false)
		// Nothing draws: no control, no mark.
		expect(intervalDrawAsEdited(null, box)).toBe(false)
		expect(intervalDrawAsEdited(plan(e, pairs(["lo", "hi"])), pairs(["lo", "hi"]))).toBe(false)
	})
})

describe("intervalBounds", () => {
	const pair: IntervalSpec = { kind: "pair", index: 0, from: "open", to: "close" }
	const pm: IntervalSpec = { kind: "plusMinus", index: 0, around: "value", amount: "se" }
	it("a pair keeps its From / To order — never sorted", () => {
		expect(intervalBounds({ open: "12", close: "9" }, pair)).toEqual({ from: 12, to: 9 })
		expect(intervalBounds({ open: 3, close: 4 }, pair)).toEqual({ from: 3, to: 4 })
	})
	it("± runs from around − |amount| to around + |amount|", () => {
		expect(intervalBounds({ value: "10", se: "2" }, pm)).toEqual({ from: 8, to: 12 })
		expect(intervalBounds({ value: "10", se: "-2" }, pm)).toEqual({ from: 8, to: 12 })
		expect(intervalBounds({ value: "10", se: "0" }, pm)).toEqual({ from: 10, to: 10 })
	})
	it("blank or non-numeric cells give no interval (a blank is never 0)", () => {
		expect(intervalBounds({ open: "", close: "9" }, pair)).toBeNull()
		expect(intervalBounds({ open: "12", close: "  " }, pair)).toBeNull()
		expect(intervalBounds({ open: "n/a", close: "9" }, pair)).toBeNull()
		expect(intervalBounds({ close: "9" }, pair)).toBeNull()
		expect(intervalBounds({ value: "10", se: "" }, pm)).toBeNull()
		expect(intervalBounds({ value: null, se: "1" }, pm)).toBeNull()
	})
})

describe("intervalExtent", () => {
	it("covers every interval of every row, whichever end is larger (a half-blank interval is none)", () => {
		const plan = {
			specs: [
				{ kind: "pair", index: 0, from: "open", to: "close" },
				{ kind: "pair", index: 1, from: "low", to: "high" },
			] as IntervalSpec[],
		}
		const rows = [
			{ open: "5", close: "3", low: "2", high: "6" },
			{ open: "4", close: "8", low: "", high: "9" },
		]
		// Row 2's low–high has a blank low: it reaches nothing, so 9 is out.
		expect(intervalExtent(rows, plan)).toEqual({ min: 2, max: 8 })
	})
	it("± intervals reach |amount| either side", () => {
		const plan = { specs: [{ kind: "plusMinus", index: 0, around: "value", amount: "se" }] as IntervalSpec[] }
		expect(intervalExtent([{ value: "10", se: "-3" }, { value: "1", se: "1" }], plan)).toEqual({ min: 0, max: 13 })
	})
	it("null when no row has an interval", () => {
		const plan = { specs: [{ kind: "pair", index: 0, from: "lo", to: "hi" }] as IntervalSpec[] }
		expect(intervalExtent([{ lo: "", hi: "1" }], plan)).toBeNull()
		expect(intervalExtent([], plan)).toBeNull()
		expect(intervalExtent([{ lo: "1", hi: "2" }], { specs: [] })).toBeNull()
	})
	it("handles more rows than a call's argument list can hold (no spread)", () => {
		const n = 300_000
		const rows: Array<Record<string, string>> = new Array(n)
		for (let i = 0; i < n; i++) rows[i] = { lo: String(i), hi: String(i + 0.5) }
		const plan = { specs: [{ kind: "pair", index: 0, from: "lo", to: "hi" }] as IntervalSpec[] }
		expect(intervalExtent(rows, plan)).toEqual({ min: 0, max: n - 0.5 })
	})
})

describe("tooltips and titles", () => {
	const pmPlan = resolveIntervalPlan(
		ScatterMode,
		enc({ x: "cat", y: "value", interval: "se" }),
		{},
		typeOf
	) as IntervalPlan
	const pairPlan = resolveIntervalPlan(
		ScatterMode,
		enc({ x: "cat" }),
		pairs(["open", "close"], ["low", "open"]),
		typeOf
	) as IntervalPlan
	it("± adds its two bounds, named from the measure, in the measure's format, shown with the ± variable", () => {
		expect(intervalTooltipFields({ value: "10", se: "2" }, pmPlan)).toEqual([
			{ name: "value low", value: 8, formatAs: "value", shownWith: "se" },
			{ name: "value high", value: 12, formatAs: "value", shownWith: "se" },
		])
		expect(intervalTooltipFields({ value: "10", se: "" }, pmPlan)).toEqual([])
	})
	it("a bound prints like the measure: at the precision its inputs carry, no float noise", () => {
		expect(intervalTooltipFields({ value: "4.9", se: "0.6" }, pmPlan).map((f) => f.value)).toEqual([4.3, 5.5])
		expect(intervalTooltipFields({ value: "3.8", se: "0.6" }, pmPlan).map((f) => f.value)).toEqual([3.2, 4.4])
		// The larger of the two operands' decimal places.
		expect(intervalTooltipFields({ value: "10", se: "0.05" }, pmPlan).map((f) => f.value)).toEqual([9.95, 10.05])
		expect(intervalTooltipFields({ value: "0.1", se: "0.2" }, pmPlan).map((f) => f.value)).toEqual([-0.1, 0.3])
		expect(intervalTooltipFields({ value: "1e-7", se: "2e-8" }, pmPlan).map((f) => f.value)).toEqual([8e-8, 1.2e-7])
		// The geometry keeps the exact sums.
		const pm = pmPlan.specs[0] as IntervalSpec
		expect(intervalBounds({ value: "4.9", se: "0.6" }, pm)?.from).toBe(4.9 - 0.6)
		expect(intervalBoundsForDisplay({ value: "4.9", se: "0.6" }, pm)).toEqual({ from: 4.3, to: 5.5 })
		// A pair's ends are cells: as they are.
		expect(intervalBoundsForDisplay({ open: "1.25", close: "2" }, pairPlan.specs[0] as IntervalSpec)).toEqual({
			from: 1.25,
			to: 2,
		})
	})
	it("a data set column of a bound's name wins: that bound isn't added", () => {
		expect(
			intervalTooltipFields({ value: "10", se: "2" }, pmPlan, ["cat", "value", "se", "value low"])
		).toEqual([{ name: "value high", value: 12, formatAs: "value", shownWith: "se" }])
	})
	it("names a bound from its measure: \"score low\" / \"score high\"", () => {
		expect(intervalBoundName("score", "low")).toBe("score low")
		expect(intervalBoundName("score", "high")).toBe("score high")
	})
	it("pairs add nothing: their variables are the row's own columns", () => {
		expect(intervalTooltipFields({ open: "1", close: "2" }, pairPlan)).toEqual([])
	})
	it("a measure axis with no field is titled by the distinct pair variables", () => {
		expect(intervalAxisTitle(pairPlan)).toBe("open, close, low")
		expect(intervalAxisTitle(pmPlan)).toBe("value")
	})
	it("a measure field-less plusMinus spec titles by its variables (defensive)", () => {
		expect(intervalAxisTitle({ ...pmPlan, measureField: null })).toBe("value, se")
	})
})

describe("intervalFieldNames", () => {
	it("the ± variable, or the pairs' picked sides once each, in stored order", () => {
		expect(intervalFieldNames(enc({ interval: "se" }), {})).toEqual(["se"])
		expect(intervalFieldNames(enc({}), pairs(["hi", "lo"], [null, "hi"], ["open", null]))).toEqual([
			"hi",
			"lo",
			"open",
		])
		expect(intervalFieldNames(enc({}), {})).toEqual([])
	})
})

describe("lineOrderAxis — the axis a Connection line runs along", () => {
	const plan = (e: Encodings, cfg: ChannelConfigs) => resolveIntervalPlan(ScatterMode, e, cfg, typeOf)
	it("Y under a band whose categories run down Y, so the line follows its band", () => {
		const horizontal = plan(enc({ y: "cat", x: "value", connection: "group" }), pairs(["lo", "hi"]))
		expect(horizontal).toMatchObject({ drawAs: "band", categoryAxis: "y" })
		expect(lineOrderAxis(horizontal)).toBe("y")
	})
	it("X everywhere else: a vertical band, intervals that aren't bands, no intervals", () => {
		const vertical = plan(enc({ x: "cat", y: "value", connection: "group" }), pairs(["lo", "hi"]))
		expect(vertical?.drawAs).toBe("band")
		expect(lineOrderAxis(vertical)).toBe("x")
		const bars = plan(enc({ y: "cat", x: "value" }), pairs(["lo", "hi"]))
		expect(bars).toMatchObject({ drawAs: "errorBars", categoryAxis: "y" })
		expect(lineOrderAxis(bars)).toBe("x")
		expect(lineOrderAxis(null)).toBe("x")
	})
})

describe("intervalSlotStep", () => {
	it("the smallest gap between distinct positions, in any order", () => {
		expect(intervalSlotStep([100, 0, 40, 40, 70], 50)).toBe(30)
	})
	it("the fallback with fewer than two distinct positions", () => {
		expect(intervalSlotStep([], 50)).toBe(50)
		expect(intervalSlotStep([12], 50)).toBe(50)
		expect(intervalSlotStep([12, 12], 50)).toBe(50)
		expect(intervalSlotStep([Number.NaN, 3], 50)).toBe(50)
	})
	it("does not mutate the positions", () => {
		const px = [3, 1, 2]
		intervalSlotStep(px, 9)
		expect(px).toEqual([3, 1, 2])
	})
})

describe("the Interval fill and Interval line", () => {
	const ALL = ["band", "errorBars", "box", "bars", "segment", "ticks"] as const

	it("a body is the fill's — a band, a bar, a box; a stroke the line's — every kind but the band", () => {
		expect(ALL.filter((d) => intervalDrawsFill(d))).toEqual(["band", "box", "bars"])
		expect(ALL.filter((d) => intervalDrawsLine(d))).toEqual(["errorBars", "box", "bars", "segment", "ticks"])
		expect(intervalDrawsFill(null)).toBe(false)
		expect(intervalDrawsLine(undefined)).toBe(false)
	})

	it("untouched, a band is translucent (0.3), every other body opaque", () => {
		expect(INTERVAL_BAND_OPACITY).toBe(0.3)
		expect(intervalFillDefaultOpacity("band")).toBe(0.3)
		for (const d of ["box", "bars"] as const) expect(intervalFillDefaultOpacity(d)).toBe(1)
	})

	it("untouched, the strokes are 3 px and an outline 1 px; a thick error bar is 2.5 ×", () => {
		for (const d of ["errorBars", "segment", "ticks"] as const) expect(intervalLineDefaultWidth(d, null)).toBe(3)
		for (const d of ["box", "bars"] as const) expect(intervalLineDefaultWidth(d, null)).toBe(1)
		expect(INTERVAL_THICK_STROKE_FACTOR).toBe(2.5)
		// A theme that sets neither keeps them.
		expect(intervalLineDefaultWidth("errorBars", {})).toBe(3)
		expect(intervalLineDefaultWidth("box", {})).toBe(1)
	})

	it("the theme's Interval line and outline thicknesses replace them, each for its own kind", () => {
		const theme = { intervalLineThickness: 2, intervalOutlineThickness: 1.5 }
		for (const d of ["errorBars", "segment", "ticks"] as const) expect(intervalLineDefaultWidth(d, theme)).toBe(2)
		for (const d of ["box", "bars"] as const) expect(intervalLineDefaultWidth(d, theme)).toBe(1.5)
		// One set, the other kind keeps its built-in default.
		expect(intervalLineDefaultWidth("box", { intervalLineThickness: 6 })).toBe(1)
		expect(intervalLineDefaultWidth("ticks", { intervalOutlineThickness: 4 })).toBe(3)
		expect(intervalLineDefaultWidth("errorBars", { intervalLineThickness: 0 })).toBe(0)
	})

	it("a thickness of its own wins, whatever the Draw as or the theme, 0 included", () => {
		expect(resolveIntervalLineWidth(undefined, "box", null)).toBe(1)
		expect(resolveIntervalLineWidth(undefined, "box", { intervalOutlineThickness: 2 })).toBe(2)
		expect(resolveIntervalLineWidth({ intervalLineWidth: 4 }, "box", { intervalOutlineThickness: 2 })).toBe(4)
		expect(resolveIntervalLineWidth({ intervalLineWidth: 4 }, "errorBars", null)).toBe(4)
		expect(resolveIntervalLineWidth({ intervalLineWidth: 0 }, "errorBars", { intervalLineThickness: 5 })).toBe(0)
	})
})
