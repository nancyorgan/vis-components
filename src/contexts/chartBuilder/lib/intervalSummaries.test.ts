import { describe, expect, it } from "vitest"

import {
	DAILY_PRICES_CSV,
	MONTHLY_WAITS_CSV,
	SERVICE_LINES_CSV,
	YEARLY_PROJECTION_CSV,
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
			// readmit_rate falls outside rate_low–rate_high on some rows and is no
			// center by name: the range has nothing in the middle.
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

describe("detectIntervalSummaries — the verdict table's counter-examples (no match)", () => {
	const rows = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i))

	it("a P&L ordered on every row is no box plot", () => {
		expect(
			summariesOf({
				revenue: rows(6, (i) => 1000 + i * 50),
				cost: rows(6, (i) => 600 + i * 20),
				gross_profit: rows(6, (i) => 400 + i * 30),
				operating_income: rows(6, (i) => 200 + i * 10),
				net_income: rows(6, (i) => 100 + i * 5),
			})
		).toEqual([])
	})

	it("lat / lon (lon < lat on every row)", () => {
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

	it("pct_white / pct_black / pct_other summing to 100", () => {
		expect(
			summariesOf({ pct_white: [60, 50, 70, 40], pct_black: [30, 30, 20, 40], pct_other: [10, 20, 10, 20] })
		).toEqual([])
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

	it("low_income_pct / high_income_pct: low / high only count as the last word", () => {
		expect(
			summariesOf({ county: ["a", "b", "c", "d"], low_income_pct: [10, 12, 9, 14], high_income_pct: [30, 32, 29, 40] })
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
		expect(
			summariesOf({
				sales: [100, 120, 140, 160],
				sales_ne: [30, 35, 40, 45],
				sales_nw: [20, 25, 30, 35],
				sales_sw: [25, 30, 35, 40],
				sales_se: [25, 30, 35, 40],
			})
		).toEqual([])
	})

	it("five ordered columns a–e: a deliberate miss", () => {
		expect(summariesOf({ a: [1, 2, 3], b: [2, 3, 4], c: [3, 4, 5], d: [4, 5, 6], e: [5, 6, 7] })).toEqual([])
	})

	it("mean / ci_low / ci_high with one swapped row: a deliberate miss", () => {
		const base = { group: ["a", "b", "c", "d"], mean: [5, 6, 7, 8] }
		expect(summariesOf({ ...base, ci_low: [4, 5, 9, 7], ci_high: [6, 7, 6, 9] })).toEqual([])
		// One row where the mean falls outside its interval: no center, and a
		// center named so that doesn't fit means no summary at all.
		expect(summariesOf({ ...base, ci_low: [4, 5, 7.5, 7], ci_high: [6, 7, 8, 9] })).toEqual([])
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

	it("two centers equally good: no summary", () => {
		expect(summariesOf({ mean_a: [5, 6, 7], mean_b: [5, 6, 7], lower: [4, 5, 6], upper: [6, 7, 8] })).toEqual([])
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

describe("detectIntervalSummaries — values", () => {
	it("needs one strictly lower row and three complete rows", () => {
		expect(summariesOf({ mean: [5, 6, 7], lower: [5, 6, 7], upper: [5, 6, 7] })).toEqual([])
		expect(summariesOf({ mean: [5, 6, "", ""], lower: [4, 5, "", ""], upper: [6, 7, "", ""] })).toEqual([])
	})

	it("counts float noise as a tie", () => {
		expect(summariesOf({ mean: [0.3, 0.6, 0.9], lower: [0.1 + 0.2, 0.5, 0.8], upper: [0.4, 0.7, 1] })).toEqual([
			{ kind: "limits", center: "mean", pairs: [{ from: "lower", to: "upper" }] },
		])
	})

	it("nests only pairs that hold the inner one on every row", () => {
		expect(
			summariesOf({
				median: [5, 6, 7, 8],
				p25: [4, 5, 6, 7],
				p75: [6, 7, 8, 9],
				// p10 above p25 on one row: not nested, so left out.
				p10: [3, 4, 6.5, 6],
				p90: [8, 9, 10, 11],
			})
		).toEqual([{ kind: "box", center: "median", pairs: [{ from: "p25", to: "p75" }] }])
	})

	it("refuses a ± spread that goes negative or outgrows its center", () => {
		expect(summariesOf({ mean: [10, 12, 14], sd: [1, -2, 1.5] })).toEqual([])
		expect(summariesOf({ mean: [1, 2, 1.5], sd: [10, 12, 14] })).toEqual([])
	})

	it("refuses columns of different formats or scales", () => {
		const fields: Field[] = [
			{ name: "mean", inferredType: "quantitative", formatHint: "dollar" },
			{ name: "lower", inferredType: "quantitative" },
			{ name: "upper", inferredType: "quantitative" },
		]
		const rows = [5, 6, 7].map((v) => ({ mean: String(v), lower: String(v - 1), upper: String(v + 1) }))
		expect(detectIntervalSummaries(fields, rows).summaries).toEqual([])
		expect(summariesOf({ median: [500, 600, 700], p25: [1, 2, 3], p75: [900, 900, 900] })).toEqual([])
	})

	it("OHLC: low ≤ open, close ≤ high on every row; no up / down column → direction null", () => {
		const ohlc = { day: ["a", "b", "c", "d"], open: [10, 11, 12, 11], high: [12, 13, 13, 12], low: [9, 10, 11, 10], close: [11, 12, 11, 10] }
		expect(summariesOf(ohlc)).toEqual([
			{ kind: "ohlc", open: "open", high: "high", low: "low", close: "close", direction: null },
		])
		expect(summariesOf({ ...ohlc, close: [11, 12, 14, 10] })).toEqual([])
		// A two-valued column that disagrees with close vs open on one row is
		// no direction.
		expect(summariesOf({ ...ohlc, move: ["up", "up", "up", "down"] })[0]).toMatchObject({ direction: null })
		expect(summariesOf({ ...ohlc, move: ["up", "up", "down", "down"] })[0]).toMatchObject({ direction: "move" })
	})
})

describe("detectIntervalSummaries — cost", () => {
	it("reads no row when no name proposes a role", () => {
		const fields: Field[] = ["revenue", "cost", "region"].map((name) => ({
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
