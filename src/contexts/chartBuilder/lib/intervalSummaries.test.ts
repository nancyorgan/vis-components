import { describe, expect, it } from "vitest"

import {
	DAILY_PRICES_CLOSE_PENDING_CSV,
	DAILY_PRICES_CSV,
	DAILY_PRICES_OUT_OF_ORDER_CSV,
	DAILY_PRICES_UNNAMED_CSV,
	MONTHLY_WAITS_CSV,
	SERVICE_LINES_CSV,
	SERVICE_LINES_OUT_OF_ORDER_CSV,
	SERVICE_LINES_UNNAMED_CSV,
	SITE_FORECASTS_TWO_CENTERS_CSV,
	YEARLY_PROJECTION_CSV,
	YEARLY_PROJECTION_OUT_OF_ORDER_CSV,
} from "../../../testSupport/intervalSummaryFixtures"
import { inferFields } from "./datasetFromRows"
import {
	detectIntervalSummaries,
	EMPTY_INTERVAL_DETECTION,
	summaryCenter,
	summaryFields,
	summaryIntervals,
	type IntervalSummary,
} from "./intervalSummaries"
import { parseCsvText } from "./parseCsv"
import type { Field } from "./types"

/** A CSV read as an upload reads it: text cells, inferred types. */
const load = (csv: string) => {
	const { fieldNames, rows } = parseCsvText(csv)
	return { fields: inferFields(fieldNames, rows), rows }
}

const detect = (csv: string) => {
	const { fields, rows } = load(csv)
	return detectIntervalSummaries(fields, rows)
}

/** A small table from columns of numbers (and text), one row per index. */
const table = (columns: Record<string, ReadonlyArray<number | string>>) => {
	const names = Object.keys(columns)
	const n = columns[names[0] ?? ""]?.length ?? 0
	const lines = [names.join(",")]
	for (let i = 0; i < n; i++) lines.push(names.map((c) => String(columns[c]?.[i] ?? "")).join(","))
	return `${lines.join("\n")}\n`
}

const summariesOf = (columns: Record<string, ReadonlyArray<number | string>>) =>
	detect(table(columns)).summaries

describe("detectIntervalSummaries — the four example files", () => {
	it("1 monthly waits: a box / fan around median_days, p25–p75 inside p10–p90; median_days ± margin", () => {
		const d = detect(MONTHLY_WAITS_CSV)
		expect(d.summaries).toEqual<IntervalSummary[]>([
			{
				kind: "box",
				center: "median_days",
				pairs: [
					{ from: "p25", to: "p75" },
					{ from: "p10", to: "p90" },
				],
			},
			{ kind: "plusMinus", center: "median_days", amount: "margin" },
		])
		// region × month: no field picks out one row, so no error bars or boxes;
		// a line per region along month does.
		expect(d.rowKeys).toEqual([])
		expect(d.timeFields).toEqual(["month"])
		expect(d.timeSeries).toEqual([{ time: "month", series: "region" }])
	})

	it("2 service lines: box, CI (blank row skipped), a center-less rate range, ± margin, a two-year dumbbell", () => {
		const d = detect(SERVICE_LINES_CSV)
		expect(d.summaries).toEqual<IntervalSummary[]>([
			{
				kind: "box",
				center: "los_median",
				pairs: [
					{ from: "los_q1", to: "los_q3" },
					{ from: "los_min", to: "los_max" },
				],
			},
			{ kind: "limits", center: "los_mean", pairs: [{ from: "ci_low", to: "ci_high" }] },
			// readmit_rate is no center by name (its values, outside rate_low–
			// rate_high on some rows, don't matter): the range has nothing in the
			// middle.
			{ kind: "limits", center: null, pairs: [{ from: "rate_low", to: "rate_high" }] },
			{ kind: "plusMinus", center: "los_mean", amount: "margin" },
			{ kind: "twoValues", pair: { from: "wait_2019", to: "wait_2024" } },
		])
		expect(d.rowKeys).toEqual(["service_line"])
		expect(d.groupFields).toEqual(["division", "priority"])
		expect(d.timeSeries).toEqual([])
	})

	it("3 daily prices: OHLC colored by direction", () => {
		const d = detect(DAILY_PRICES_CSV)
		expect(d.summaries).toEqual<IntervalSummary[]>([
			{ kind: "ohlc", open: "open", high: "high", low: "low", close: "close", direction: "direction" },
		])
		expect(d.rowKeys).toEqual(["date"])
		expect(d.timeFields).toEqual(["date"])
	})

	it("4 yearly projection: a box / fan around median, p25–p75 inside p10–p90 (year has no role)", () => {
		const d = detect(YEARLY_PROJECTION_CSV)
		expect(d.summaries).toEqual<IntervalSummary[]>([
			{
				kind: "box",
				center: "median",
				pairs: [
					{ from: "p25", to: "p75" },
					{ from: "p10", to: "p90" },
				],
			},
		])
		// year is quantitative but year-like: a time axis and a row key.
		expect(d.timeFields).toEqual(["year"])
		expect(d.rowKeys).toEqual(["year"])
		expect(d.timeSeries).toEqual([{ time: "year", series: "status" }])
	})
})

describe("detectIntervalSummaries — the further example files", () => {
	it("5 close pending: no candlestick, low → high a plain range", () => {
		expect(detect(DAILY_PRICES_CLOSE_PENDING_CSV).summaries).toEqual<IntervalSummary[]>([
			{ kind: "limits", center: null, pairs: [{ from: "low", to: "high" }] },
		])
	})

	it("6 two centers: the limits without one", () => {
		expect(detect(SITE_FORECASTS_TWO_CENTERS_CSV).summaries).toEqual<IntervalSummary[]>([
			{ kind: "limits", center: null, pairs: [{ from: "lower", to: "upper" }] },
		])
	})

	it("7 service lines named in Spanish: the values find the estimate inside its bands", () => {
		const d = detect(SERVICE_LINES_UNNAMED_CSV)
		expect(d.summaries).toEqual<IntervalSummary[]>([
			{ kind: "limits", center: "estimacion", pairs: [{ from: "banda_inf", to: "banda_sup" }], fromValues: true },
		])
		expect(d.rowKeys).toEqual(["servicio"])
	})

	it("8 daily prices named in Spanish: the values find open / high / low / close and the up / down column", () => {
		expect(detect(DAILY_PRICES_UNNAMED_CSV).summaries).toEqual<IntervalSummary[]>([
			{
				kind: "ohlc",
				open: "apertura",
				high: "maximo",
				low: "minimo",
				close: "cierre",
				direction: "sentido",
				fromValues: true,
			},
		])
	})
})

describe("detectIntervalSummaries — the verdict table's counter-examples", () => {
	const rows = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i))

	it("a P&L ordered on every row: no name proposes a box, but the values alone do (an accepted risk)", () => {
		expect(
			summariesOf({
				revenue: rows(6, (i) => 1000 + i * 50),
				cost: rows(6, (i) => 600 + i * 20),
				gross_profit: rows(6, (i) => 400 + i * 30),
				operating_income: rows(6, (i) => 200 + i * 10),
				net_income: rows(6, (i) => 100 + i * 5),
			})
		).toEqual<IntervalSummary[]>([
			{
				kind: "box",
				center: "gross_profit",
				pairs: [
					{ from: "operating_income", to: "cost" },
					{ from: "net_income", to: "revenue" },
				],
				fromValues: true,
			},
		])
	})

	it("lat / lon (lon < lat on every row): coordinates by name", () => {
		expect(summariesOf({ lat: rows(5, (i) => 40 + i), lon: rows(5, (i) => -100 + i) })).toEqual([])
	})

	it("columns named 2021 / 2022 / 2023, growing (no stem)", () => {
		expect(
			summariesOf({
				region: ["a", "b", "c", "d"],
				"2021": rows(4, (i) => 10 + i),
				"2022": rows(4, (i) => 20 + i),
				"2023": rows(4, (i) => 30 + i),
			})
		).toEqual([])
		// Two bare years have no stem either.
		expect(summariesOf({ region: ["a", "b", "c"], "2019": [1, 2, 3], "2024": [4, 5, 6] })).toEqual([])
	})

	it("pct_white / pct_black / pct_other summing to 100: in one order on every row, the values find a range (an accepted risk)", () => {
		expect(
			summariesOf({ pct_white: [60, 50, 70, 40], pct_black: [30, 30, 20, 40], pct_other: [10, 20, 10, 20] })
		).toEqual<IntervalSummary[]>([
			{
				kind: "limits",
				center: "pct_black",
				pairs: [{ from: "pct_other", to: "pct_white" }],
				fromValues: true,
			},
		])
	})

	it("sales_2022 / 2023 / 2024: three time columns are no dumbbell", () => {
		expect(
			summariesOf({
				state: ["a", "b", "c"],
				sales_2022: [1, 2, 3],
				sales_2023: [2, 3, 4],
				sales_2024: [3, 4, 5],
			})
		).toEqual([])
	})

	it("low_income_pct / high_income_pct: low / high only count as the last word — the values alone pair them", () => {
		expect(
			summariesOf({ county: ["a", "b", "c", "d"], low_income_pct: [10, 12, 9, 14], high_income_pct: [30, 32, 29, 40] })
		).toEqual<IntervalSummary[]>([
			{ kind: "limits", center: null, pairs: [{ from: "low_income_pct", to: "high_income_pct" }], fromValues: true },
		])
		// Crossing on one row: neither names nor values.
		expect(
			summariesOf({ county: ["a", "b", "c", "d"], low_income_pct: [10, 12, 9, 41], high_income_pct: [30, 32, 29, 40] })
		).toEqual([])
	})

	it("q1_sales … q4_sales are quarters; q1–q3 alone too", () => {
		const q = { q1_sales: [1, 2, 3, 4], q2_sales: [2, 3, 4, 5], q3_sales: [3, 4, 5, 6], q4_sales: [4, 5, 6, 7] }
		expect(summariesOf(q)).toEqual([])
		const { q4_sales: _q4, ...threeQuarters } = q
		expect(summariesOf(threeQuarters)).toEqual([])
		// q1 / q3 with no min, max or median beside them aren't quartiles.
		expect(summariesOf({ q1: [1, 2, 3], q3: [3, 4, 5] })).toEqual([])
	})

	it("sales plus sales_ne / nw / sw / se: se is a region, not a standard error", () => {
		const s = summariesOf({
			sales: [100, 120, 140, 160],
			sales_ne: [30, 35, 40, 45],
			sales_nw: [20, 25, 30, 35],
			sales_sw: [25, 30, 35, 40],
			sales_se: [25, 30, 35, 40],
		})
		// By name: no sales ± sales_se, nothing at all.
		expect(s.filter((x) => !x.fromValues)).toEqual([])
		expect(s.some((x) => x.kind === "plusMinus")).toBe(false)
		// The sibling rule only declines the role: the columns are role-less,
		// and these happen to keep one order on every row, so the values find
		// them (an accepted false positive, as for any unrecognised name).
		expect(s).toEqual<IntervalSummary[]>([
			{
				kind: "limits",
				center: null,
				pairs: [
					{ from: "sales_sw", to: "sales_ne" },
					{ from: "sales_nw", to: "sales" },
				],
				fromValues: true,
			},
		])
	})

	it("five ordered columns a–e: no names, so the values make the box (formerly a deliberate miss)", () => {
		expect(summariesOf({ a: [1, 2, 3], b: [2, 3, 4], c: [3, 4, 5], d: [4, 5, 6], e: [5, 6, 7] })).toEqual<
			IntervalSummary[]
		>([
			{
				kind: "box",
				center: "c",
				pairs: [
					{ from: "b", to: "d" },
					{ from: "a", to: "e" },
				],
				fromValues: true,
			},
		])
	})
})

describe("detectIntervalSummaries — names are enough: a row out of order draws as it is", () => {
	const base = { group: ["a", "b", "c", "d"], mean: [5, 6, 7, 8] }
	const ci: IntervalSummary = { kind: "limits", center: "mean", pairs: [{ from: "ci_low", to: "ci_high" }] }

	it("the example files with rows out of order hold exactly the clean files' summaries", () => {
		for (const [broken, clean] of [
			[SERVICE_LINES_OUT_OF_ORDER_CSV, SERVICE_LINES_CSV],
			[DAILY_PRICES_OUT_OF_ORDER_CSV, DAILY_PRICES_CSV],
			[YEARLY_PROJECTION_OUT_OF_ORDER_CSV, YEARLY_PROJECTION_CSV],
		] as const) {
			expect(detect(broken)).toEqual(detect(clean))
		}
	})

	it("a CI with one swapped row (formerly a deliberate miss)", () => {
		expect(summariesOf({ ...base, ci_low: [4, 5, 9, 7], ci_high: [6, 7, 6, 9] })).toEqual([ci])
	})

	it("a mean outside its CI on one row is still its center (formerly no summary at all)", () => {
		expect(summariesOf({ ...base, ci_low: [4, 5, 7.5, 7], ci_high: [6, 7, 8, 9] })).toEqual([ci])
	})

	it("a low above its high on every row: the names decide", () => {
		expect(summariesOf({ ...base, ci_low: [6, 7, 8, 9], ci_high: [4, 5, 6, 7] })).toEqual([ci])
	})

	it("a pair equal on every row (no row strictly lower)", () => {
		expect(summariesOf({ mean: [5, 6, 7], lower: [5, 6, 7], upper: [5, 6, 7] })).toEqual([
			{ kind: "limits", center: "mean", pairs: [{ from: "lower", to: "upper" }] },
		])
	})

	it("a box whose q1 is above its q3 on one row and whose median leaves the box on another", () => {
		expect(
			summariesOf({
				min: [1, 1, 1, 1],
				q1: [3, 4, 7, 5],
				median: [5, 6, 6, 9],
				q3: [7, 8, 6, 8],
				max: [10, 10, 10, 10],
			})
		).toEqual([
			{
				kind: "box",
				center: "median",
				pairs: [
					{ from: "q1", to: "q3" },
					{ from: "min", to: "max" },
				],
			},
		])
	})

	it("an outer pair that fails to hold the inner one on a row still nests outside it", () => {
		expect(
			summariesOf({
				median: [5, 6, 7, 8],
				p25: [4, 5, 6, 7],
				p75: [6, 7, 8, 9],
				// p10 above p25 on one row: drawn as it is.
				p10: [3, 4, 6.5, 6],
				p90: [8, 9, 10, 11],
			})
		).toEqual([
			{
				kind: "box",
				center: "median",
				pairs: [
					{ from: "p25", to: "p75" },
					{ from: "p10", to: "p90" },
				],
			},
		])
	})

	it("OHLC with a close above the high (and an open below the low)", () => {
		const ohlc = { day: ["a", "b", "c", "d"], open: [10, 11, 12, 9], high: [12, 13, 13, 12], low: [9, 10, 11, 10], close: [11, 12, 14, 10] }
		expect(summariesOf(ohlc)).toEqual([
			{ kind: "ohlc", open: "open", high: "high", low: "low", close: "close", direction: null },
		])
	})
})

describe("detectIntervalSummaries — the verdict table's positives", () => {
	it("min_temp / mean_temp / max_temp: a range around mean_temp", () => {
		expect(
			summariesOf({ city: ["a", "b", "c"], min_temp: [1, 2, 3], mean_temp: [5, 6, 7], max_temp: [9, 10, 11] })
		).toEqual([{ kind: "quantiles", center: "mean_temp", pairs: [{ from: "min_temp", to: "max_temp" }] }])
	})

	it("yhat / yhat_lower / yhat_upper: the column named like the stem is the center", () => {
		expect(
			summariesOf({ ds: ["a", "b", "c"], yhat: [5, 6, 7], yhat_lower: [4, 5, 6], yhat_upper: [6, 7, 8] })
		).toEqual([{ kind: "limits", center: "yhat", pairs: [{ from: "yhat_lower", to: "yhat_upper" }] }])
	})

	it("estimate with lower / upper at 80 and 95: one fan, 80 inside 95", () => {
		expect(
			summariesOf({
				estimate: [10, 11, 12],
				lower_80: [9, 10, 11],
				upper_80: [11, 12, 13],
				lower_95: [8, 9, 10],
				upper_95: [12, 13, 14],
			})
		).toEqual([
			{
				kind: "limits",
				center: "estimate",
				pairs: [
					{ from: "lower_80", to: "upper_80" },
					{ from: "lower_95", to: "upper_95" },
				],
			},
		])
	})

	it("mean + sd", () => {
		expect(summariesOf({ group: ["a", "b", "c"], mean: [10, 12, 14], sd: [1, 2, 1.5] })).toEqual([
			{ kind: "plusMinus", center: "mean", amount: "sd" },
		])
	})
})

describe("detectIntervalSummaries — names", () => {
	it("splits camelCase and dots, and reads a level fused to its word", () => {
		expect(
			summariesOf({
				estimate: [10, 11, 12],
				"conf.low": [9, 10, 11],
				"conf.high": [11, 12, 13],
				"std.error": [0.5, 0.5, 0.6],
			})
		).toEqual([
			{ kind: "limits", center: "estimate", pairs: [{ from: "conf.low", to: "conf.high" }] },
			{ kind: "plusMinus", center: "estimate", amount: "std.error" },
		])
		expect(summariesOf({ scoreMean: [5, 6, 7], scoreLower95: [4, 5, 6], scoreUpper95: [6, 7, 8] })).toEqual([
			{ kind: "limits", center: "scoreMean", pairs: [{ from: "scoreLower95", to: "scoreUpper95" }] },
		])
	})

	it("reads percentiles written as pct_25 and 25th", () => {
		expect(
			summariesOf({ median: [5, 6, 7], pct_25: [4, 5, 6], pct_75: [6, 7, 8], "10th": [3, 4, 5], "90th": [8, 9, 10] })
		).toEqual([
			{
				kind: "box",
				center: "median",
				pairs: [
					{ from: "pct_25", to: "pct_75" },
					{ from: "10th", to: "90th" },
				],
			},
		])
	})

	it("a lower pairs only with its mirror; a lone side pairs with nothing", () => {
		expect(summariesOf({ median: [5, 6, 7], p10: [3, 4, 5], p75: [6, 7, 8] })).toEqual([])
	})

	it("quartiles around a mean are not a box", () => {
		expect(summariesOf({ mean: [5, 6, 7], q1: [4, 5, 6], q3: [6, 7, 8], max: [9, 9, 9] })).toEqual([
			{
				kind: "quantiles",
				center: "mean",
				pairs: [{ from: "q1", to: "q3" }],
			},
		])
	})

	it("a p_value is no center; pm beside am is the afternoon", () => {
		expect(summariesOf({ p_value: [0.5, 0.4, 0.3], ci_low: [0.1, 0.1, 0.1], ci_high: [0.9, 0.9, 0.9] })).toEqual([
			{ kind: "limits", center: null, pairs: [{ from: "ci_low", to: "ci_high" }] },
		])
		expect(summariesOf({ sales: [100, 120, 140], sales_am: [60, 70, 80], sales_pm: [40, 50, 60] })).toEqual([])
	})

	it("two centers equally good: the pairs without a center", () => {
		expect(summariesOf({ mean_a: [5, 6, 7], mean_b: [5, 6, 7], lower: [4, 5, 6], upper: [6, 7, 8] })).toEqual([
			{ kind: "limits", center: null, pairs: [{ from: "lower", to: "upper" }] },
		])
	})

	it("before / after is one measure at two times, earlier first whatever the column order", () => {
		expect(summariesOf({ clinic: ["a", "b", "c"], score_post: [7, 2, 9], score_pre: [5, 6, 7] })).toEqual([
			{ kind: "twoValues", pair: { from: "score_pre", to: "score_post" } },
		])
	})

	it("only quantitative columns take part (a type override counts)", () => {
		const { fields, rows } = load(table({ group: ["a", "b", "c"], mean: [10, 12, 14], sd: [1, 2, 1.5] }))
		expect(detectIntervalSummaries(fields, rows, { sd: "ordinal" }).summaries).toEqual([])
	})
})

describe("detectIntervalSummaries — values arrange, and guard what isn't order", () => {
	it("needs three rows holding all of a pair's columns", () => {
		expect(summariesOf({ mean: [5, 6, "", ""], lower: [4, 5, "", ""], upper: [6, 7, "", ""] })).toEqual([])
		expect(summariesOf({ day: ["a", "b"], open: [1, 2], high: [3, 4], low: [0, 1], close: [2, 3] })).toEqual([])
	})

	it("nests ranked pairs by their names, whatever their widths", () => {
		expect(
			summariesOf({
				median: [5, 6, 7],
				// p10–p90 narrower than p25–p75 on every row: still the outer pair.
				p10: [4.5, 5.5, 6.5],
				p90: [5.5, 6.5, 7.5],
				p25: [3, 4, 5],
				p75: [7, 8, 9],
			})
		).toEqual([
			{
				kind: "box",
				center: "median",
				pairs: [
					{ from: "p25", to: "p75" },
					{ from: "p10", to: "p90" },
				],
			},
		])
	})

	it("nests unranked pairs by typical width, equal widths by level (none outermost)", () => {
		// The level-less pair is wider: it is outer, though it comes first.
		expect(
			summariesOf({
				estimate: [10, 11, 12],
				lower: [6, 7, 8],
				upper: [14, 15, 16],
				lower_80: [9, 10, 11],
				upper_80: [11, 12, 13],
			})
		).toEqual([
			{
				kind: "limits",
				center: "estimate",
				pairs: [
					{ from: "lower_80", to: "upper_80" },
					{ from: "lower", to: "upper" },
				],
			},
		])
		// Equal typical widths: 80 inside 95, whatever the field order.
		expect(
			summariesOf({
				estimate: [10, 11, 12],
				lower_95: [9, 10, 11],
				upper_95: [11, 12, 13],
				lower_80: [9, 10, 11],
				upper_80: [11, 12, 13],
			})[0]
		).toMatchObject({
			pairs: [
				{ from: "lower_80", to: "upper_80" },
				{ from: "lower_95", to: "upper_95" },
			],
		})
	})

	it("the center by name first: a median leaving its box on a row still beats a mean that fits", () => {
		expect(
			summariesOf({ median: [5, 6, 9, 8], mean: [5, 6, 7, 8], p25: [4, 5, 6, 7], p75: [6, 7, 8, 9] })
		).toEqual([{ kind: "box", center: "median", pairs: [{ from: "p25", to: "p75" }] }])
	})

	it("centers the names leave tied: the one inside the inner pair on the most rows", () => {
		expect(
			summariesOf({ value: [1, 2, 7, 20], estimate: [5, 6, 7, 8], lower: [4, 5, 6, 7], upper: [6, 7, 8, 9] })
		).toEqual([{ kind: "limits", center: "estimate", pairs: [{ from: "lower", to: "upper" }] }])
	})

	it("counts float noise as a tie when it counts rows inside", () => {
		// estimate sits on lower's float-noisy end in the first row; without
		// the tolerance both candidates would count two rows and tie.
		expect(
			summariesOf({
				estimate: [0.3, 0.6, 0.9],
				value: [0.35, 0.6, 0.95],
				lower: [0.1 + 0.2, 0.5, 0.8],
				upper: [0.4, 0.7, 0.9],
			})
		).toEqual([{ kind: "limits", center: "estimate", pairs: [{ from: "lower", to: "upper" }] }])
	})

	it("refuses a ± spread that goes negative or outgrows its center", () => {
		expect(summariesOf({ mean: [10, 12, 14], sd: [1, -2, 1.5] })).toEqual([])
		expect(summariesOf({ mean: [1, 2, 1.5], sd: [10, 12, 14] })).toEqual([])
	})

	it("a center of another format or scale is left out; the pairs stay a summary without one", () => {
		const fields: Field[] = [
			{ name: "mean", inferredType: "quantitative", formatHint: "dollar" },
			{ name: "lower", inferredType: "quantitative" },
			{ name: "upper", inferredType: "quantitative" },
		]
		const rows = [5, 6, 7].map((v) => ({ mean: String(v), lower: String(v - 1), upper: String(v + 1) }))
		expect(detectIntervalSummaries(fields, rows).summaries).toEqual([
			{ kind: "limits", center: null, pairs: [{ from: "lower", to: "upper" }] },
		])
		// A median 100× its quartiles: no box, the quartiles a range.
		expect(summariesOf({ median: [5000, 6000, 7000], p25: [40, 50, 60], p75: [60, 70, 80] })).toEqual([
			{ kind: "quantiles", center: null, pairs: [{ from: "p25", to: "p75" }] },
		])
	})

	it("refuses pairs of different scales", () => {
		expect(summariesOf({ median: [500, 600, 700], p25: [1, 2, 3], p75: [900, 900, 900] })).toEqual([])
	})

	it("an OHLC set that can't draw (too few rows, mixed units) claims nothing: its low / high are a plain range", () => {
		// close posted on two days only: no candlestick, low → high still a range.
		const pending = {
			day: ["a", "b", "c", "d"],
			open: [10, 11, 12, 11],
			high: [12, 13, 13, 12],
			low: [9, 10, 11, 10],
			close: [11, "", 11, ""],
		}
		expect(summariesOf(pending)).toEqual([{ kind: "limits", center: null, pairs: [{ from: "low", to: "high" }] }])
		// close in dollars beside plain numbers.
		const fields: Field[] = [
			{ name: "day", inferredType: "categorical" },
			...(["open", "high", "low"] as const).map((name): Field => ({ name, inferredType: "quantitative" })),
			{ name: "close", inferredType: "quantitative", formatHint: "dollar" },
		]
		const rows = [0, 1, 2, 3].map((i) => ({
			day: `d${i}`,
			open: String(10 + i),
			high: String(12 + i),
			low: String(9 + i),
			close: String(11 + i),
		}))
		expect(detectIntervalSummaries(fields, rows).summaries).toEqual([
			{ kind: "limits", center: null, pairs: [{ from: "low", to: "high" }] },
		])
		// One of the four missing: the same.
		const { close: _close, ...noClose } = pending
		expect(summariesOf(noClose)).toEqual([{ kind: "limits", center: null, pairs: [{ from: "low", to: "high" }] }])
	})

	it("a usable OHLC claims its low / high: no range of their own", () => {
		const ohlc = { day: ["a", "b", "c", "d"], open: [10, 11, 12, 11], high: [12, 13, 13, 12], low: [9, 10, 11, 10], close: [11, 12, 11, 10] }
		expect(summariesOf(ohlc).map((s) => s.kind)).toEqual(["ohlc"])
	})

	it("OHLC: no up / down column → direction null; the direction column stays strict", () => {
		const ohlc = { day: ["a", "b", "c", "d"], open: [10, 11, 12, 11], high: [12, 13, 13, 12], low: [9, 10, 11, 10], close: [11, 12, 11, 10] }
		expect(summariesOf(ohlc)).toEqual([
			{ kind: "ohlc", open: "open", high: "high", low: "low", close: "close", direction: null },
		])
		// A two-valued column that disagrees with close vs open on one row is
		// no direction: it only picks Color, and the chart is an OHLC without.
		expect(summariesOf({ ...ohlc, move: ["up", "up", "up", "down"] })[0]).toMatchObject({ direction: null })
		expect(summariesOf({ ...ohlc, move: ["up", "up", "down", "down"] })[0]).toMatchObject({ direction: "move" })
	})
})

describe("detectIntervalSummaries — values alone (names OR values)", () => {
	const rows = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i))
	const values = (s: readonly IntervalSummary[]) => s.filter((x) => x.fromValues)

	it("names a rule doesn't know never block: two columns in one order are a range", () => {
		expect(summariesOf({ clinic: ["a", "b", "c"], banda_inf: [4, 5, 6], banda_sup: [6, 7, 9] })).toEqual([
			{ kind: "limits", center: null, pairs: [{ from: "banda_inf", to: "banda_sup" }], fromValues: true },
		])
		expect(summariesOf({ col_a: [1, 2, 3], col_b: [2, 3, 4], col_c: [3, 4, 5] })).toEqual([
			{ kind: "limits", center: "col_b", pairs: [{ from: "col_a", to: "col_c" }], fromValues: true },
		])
	})

	it("look-alike names never block, the accepted false positives included", () => {
		expect(summariesOf({ pct_white: [60, 50, 70], pct_black: [30, 30, 20], pct_other: [10, 20, 10] })).toEqual([
			{ kind: "limits", center: "pct_black", pairs: [{ from: "pct_other", to: "pct_white" }], fromValues: true },
		])
		expect(
			summariesOf({ commercial_rate: [30, 32, 35], medicare_rate: [20, 21, 22], medicaid_rate: [10, 11, 12] })
		).toEqual([
			{
				kind: "limits",
				center: "medicare_rate",
				pairs: [{ from: "medicaid_rate", to: "commercial_rate" }],
				fromValues: true,
			},
		])
	})

	it("by count: 3 a center inside a range, 4 two nested ranges, 6 three, 7 a center inside three", () => {
		const chain = (n: number) =>
			Object.fromEntries(Array.from({ length: n }, (_, k) => [`v${String.fromCharCode(97 + k)}`, rows(4, (i) => 10 + k + i)]))
		expect(summariesOf(chain(3))).toEqual([
			{ kind: "limits", center: "vb", pairs: [{ from: "va", to: "vc" }], fromValues: true },
		])
		expect(summariesOf(chain(4))).toEqual([
			{
				kind: "limits",
				center: null,
				pairs: [
					{ from: "vb", to: "vc" },
					{ from: "va", to: "vd" },
				],
				fromValues: true,
			},
		])
		expect(summariesOf(chain(6))[0]).toMatchObject({
			kind: "limits",
			center: null,
			pairs: [
				{ from: "vc", to: "vd" },
				{ from: "vb", to: "ve" },
				{ from: "va", to: "vf" },
			],
		})
		expect(summariesOf(chain(7))[0]).toMatchObject({
			kind: "quantiles",
			center: "vd",
			pairs: [
				{ from: "vc", to: "ve" },
				{ from: "vb", to: "vf" },
				{ from: "va", to: "vg" },
			],
		})
		// More than seven in one order is a cascade, not a summary.
		expect(summariesOf(chain(8))).toEqual([])
	})

	it("is strict: one row out of order, two copies of one column, or under three rows — nothing", () => {
		expect(summariesOf({ x1: [4, 5, 6, 9], x2: [6, 7, 9, 8] })).toEqual([])
		expect(summariesOf({ x1: [4, 5, 6], x2: [4, 5, 6] })).toEqual([])
		expect(summariesOf({ x1: [4, 5, "", ""], x2: [6, 7, 9, 8] })).toEqual([])
	})

	it("two columns bracketing two that cross: open / high / low / close, the first of the two the open", () => {
		const prices = {
			day: ["d1", "d2", "d3", "d4"],
			apertura: [10, 11, 12, 11],
			maximo: [12, 13, 13, 12],
			minimo: [9, 10, 11, 10],
			cierre: [11, 12, 11, 10],
			sentido: ["sube", "sube", "baja", "baja"],
		}
		expect(summariesOf(prices)).toEqual([
			{
				kind: "ohlc",
				open: "apertura",
				high: "maximo",
				low: "minimo",
				close: "cierre",
				direction: "sentido",
				fromValues: true,
			},
		])
	})

	it("names win: a column a name-found summary uses is not the values' to take", () => {
		const s = summariesOf({ mean: [5, 6, 7], lower: [4, 5, 6], upper: [6, 7, 8], other: [9, 10, 11] })
		expect(s).toEqual([{ kind: "limits", center: "mean", pairs: [{ from: "lower", to: "upper" }] }])
	})

	it("the sibling rule declines a role by name, never the values: banda_inf / banda_est / banda_sup", () => {
		// `est` is a center word, but beside two siblings ending in other words
		// it is a category label by name (rule 7, `sales_se` beside `sales_ne`
		// / `sales_sw`) — and so role-less, which leaves all three to the
		// values: the estimate inside its bands.
		expect(
			summariesOf({ clinic: ["a", "b", "c"], banda_inf: [4, 5, 6], banda_est: [5, 6, 8], banda_sup: [6, 7, 9] })
		).toEqual([
			{ kind: "limits", center: "banda_est", pairs: [{ from: "banda_inf", to: "banda_sup" }], fromValues: true },
		])
	})

	it("the names' guards hold: quarters, am / pm, ids, coordinates, years", () => {
		expect(summariesOf({ q1_sales: [1, 2, 3], q2_sales: [2, 3, 4], q3_sales: [3, 4, 5] })).toEqual([])
		expect(summariesOf({ sales: [100, 120, 140], sales_am: [60, 70, 80], sales_pm: [40, 50, 60] })).toEqual([])
		expect(summariesOf({ store_id: [1, 2, 3], visits: [40, 50, 60] })).toEqual([])
		expect(summariesOf({ lat: [40, 41, 42], lon: [-100, -99, -98] })).toEqual([])
		expect(summariesOf({ built: [1950, 1960, 1970], renovated: [1990, 2000, 2010] })).toEqual([])
		expect(summariesOf({ year_built: [1, 2, 3], value: [5, 6, 7] })).toEqual([])
	})

	it("never a rate beside a count, nor columns 100× apart or of another format", () => {
		expect(summariesOf({ readmit_rate: [9.7, 11.6, 13.4], discharges: [320, 540, 760] })).toEqual([])
		expect(summariesOf({ small: [1, 2, 3], big: [500, 600, 700] })).toEqual([])
	})

	it("the largest group first; groups never share a column", () => {
		const s = summariesOf({
			a1: [1, 2, 3],
			a2: [2, 3, 4],
			b1: [10.5, 20.5, 30.5],
			a3: [3, 4, 5],
			b2: [15.5, 25.5, 35.5],
		})
		// a1 ≤ a2 ≤ a3 ≤ b1 ≤ b2 on every row: one chain of five.
		expect(s).toHaveLength(1)
		expect(s[0]).toMatchObject({ kind: "box", center: "a3" })
	})

	it("between groups of one size: shared names first, then adjacent columns, then field order", () => {
		// Two unrelated ordered pairs that cross each other.
		const s = summariesOf({
			x: [1, 9, 1],
			cost_floor: [5, 5, 5],
			y: [2, 10, 2],
			cost_cap: [7, 8, 9],
		})
		expect(values(s).map((v) => (v.kind === "limits" ? v.pairs[0] : null))).toEqual([
			{ from: "cost_floor", to: "cost_cap" },
			{ from: "x", to: "y" },
		])
		const adjacent = summariesOf({ p: [1, 9, 1], r: [5, 5, 5], s: [7, 8, 9], q: [2, 10, 2] })
		expect(values(adjacent).map((v) => (v.kind === "limits" ? v.pairs[0] : null))).toEqual([
			{ from: "r", to: "s" },
			{ from: "p", to: "q" },
		])
	})
})

describe("detectIntervalSummaries — cost", () => {
	it("reads no row when no name proposes a role and fewer than two columns are left for the values", () => {
		const fields: Field[] = ["revenue", "customer_id", "region"].map((name) => ({
			name,
			inferredType: name === "region" ? "categorical" : "quantitative",
		}))
		const rows = new Proxy([] as Array<Record<string, string>>, {
			get: (target, key) => {
				if (key === "length") return 1_000_000
				if (typeof key === "string" && /^\d+$/.test(key)) throw new Error("a row was read")
				return Reflect.get(target, key)
			},
		})
		expect(detectIntervalSummaries(fields, rows)).toBe(EMPTY_INTERVAL_DETECTION)
	})

	it("the values compare a sample first: unrelated columns read no more than it", () => {
		const fields: Field[] = ["revenue", "cost"].map((name) => ({ name, inferredType: "quantitative" }))
		let reads = 0
		const rows = new Proxy([] as Array<Record<string, string>>, {
			get: (target, key) => {
				if (key === "length") return 1_000_000
				if (typeof key === "string" && /^\d+$/.test(key)) {
					reads++
					const i = Number(key)
					// cost crosses revenue on every third row.
					return { revenue: "100", cost: String(i % 3 === 0 ? 101 : 99) }
				}
				return Reflect.get(target, key)
			},
		})
		expect(detectIntervalSummaries(fields, rows)).toBe(EMPTY_INTERVAL_DETECTION)
		expect(reads).toBeLessThanOrEqual(2 * 1000 + 2)
	})

	it("runs over 300,000 rows without spreading them into a call", () => {
		const n = 300_000
		const rows = Array.from({ length: n }, (_, i) => ({
			id: `r${i}`,
			mean: String(10 + (i % 7)),
			lower: String(9 + (i % 7)),
			upper: String(11 + (i % 7)),
		}))
		const fields: Field[] = [
			{ name: "id", inferredType: "categorical" },
			{ name: "mean", inferredType: "quantitative" },
			{ name: "lower", inferredType: "quantitative" },
			{ name: "upper", inferredType: "quantitative" },
		]
		const d = detectIntervalSummaries(fields, rows)
		expect(d.summaries).toEqual([{ kind: "limits", center: "mean", pairs: [{ from: "lower", to: "upper" }] }])
		expect(d.rowKeys).toEqual(["id"])
		// …and the values alone, over every row.
		const unnamed = Array.from({ length: n }, (_, i) => ({ id: `r${i}`, a: String(i % 7), b: String(1 + (i % 7)) }))
		const byValues = detectIntervalSummaries(
			[
				{ name: "id", inferredType: "categorical" },
				{ name: "a", inferredType: "quantitative" },
				{ name: "b", inferredType: "quantitative" },
			],
			unnamed
		)
		expect(byValues.summaries).toEqual([
			{ kind: "limits", center: null, pairs: [{ from: "a", to: "b" }], fromValues: true },
		])
	})
})

describe("summary helpers", () => {
	const box: IntervalSummary = {
		kind: "box",
		center: "m",
		pairs: [
			{ from: "a", to: "b" },
			{ from: "c", to: "d" },
			{ from: "e", to: "f" },
		],
	}

	it("lists a summary's columns and its center", () => {
		expect(summaryFields(box)).toEqual(["m", "a", "b", "c", "d", "e", "f"])
		expect(summaryCenter(box)).toBe("m")
		const ohlc: IntervalSummary = { kind: "ohlc", open: "o", high: "h", low: "l", close: "c", direction: null }
		expect(summaryFields(ohlc)).toEqual(["o", "h", "l", "c"])
		expect(summaryCenter(ohlc)).toBeNull()
		expect(summaryFields({ kind: "plusMinus", center: "m", amount: "s" })).toEqual(["m", "s"])
		expect(summaryFields({ kind: "twoValues", pair: { from: "x", to: "y" } })).toEqual(["x", "y"])
	})

	it("writes pairs inner first; a box takes the inner and the outer; one range the outer", () => {
		expect(summaryIntervals(box)).toEqual({ pairs: box.pairs })
		expect(summaryIntervals(box, "innerAndOuter")).toEqual({
			pairs: [
				{ from: "a", to: "b" },
				{ from: "e", to: "f" },
			],
		})
		expect(summaryIntervals(box, "outer")).toEqual({ pairs: [{ from: "e", to: "f" }] })
		expect(summaryIntervals({ kind: "plusMinus", center: "m", amount: "s" })).toEqual({ amount: "s" })
		expect(
			summaryIntervals({ kind: "ohlc", open: "o", high: "h", low: "l", close: "c", direction: null })
		).toEqual({
			pairs: [
				{ from: "o", to: "c" },
				{ from: "l", to: "h" },
			],
		})
		expect(summaryIntervals({ kind: "limits", center: null, pairs: [{ from: "a", to: "b" }] }, "innerAndOuter")).toEqual({
			pairs: [{ from: "a", to: "b" }],
		})
	})
})
