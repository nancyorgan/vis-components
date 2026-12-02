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
import type { ChannelConfigs } from "./channelConfig"
import { getChartModeDef } from "./chartMode"
import { inferFields } from "./datasetFromRows"
import { INTERVAL_ENDS_SOURCE } from "./intervalEnds"
import { INTERVAL_ROLE_LABELS, resolveIntervalPlan } from "./intervals"
import { detectIntervalSummaries, type IntervalDetection } from "./intervalSummaries"
import { parseCsvText } from "./parseCsv"
import {
	assignFields,
	intervalReadingLeads,
	nextVariationIndex,
	pickIntervalSummary,
	satisfiableVariationIndices,
	scaffoldVariation,
} from "./quickStart"
import {
	QUICK_START_CHART_TYPES,
	QUICK_START_VARIATIONS,
	type QuickStartChartType,
} from "./quickStartVariations"
import { LIGHT_THEME_BASE } from "./systemThemes"
import type { Field } from "./types"

type Loaded = { fields: Field[]; rows: Array<Record<string, string>>; detection: IntervalDetection }

const load = (csv: string): Loaded => {
	const { fieldNames, rows } = parseCsvText(csv)
	const fields = inferFields(fieldNames, rows)
	return { fields, rows, detection: detectIntervalSummaries(fields, rows) }
}

const WAITS = load(MONTHLY_WAITS_CSV)
const SERVICE = load(SERVICE_LINES_CSV)
const PRICES = load(DAILY_PRICES_CSV)
const PROJECTION = load(YEARLY_PROJECTION_CSV)

const cycle = (data: Loaded, type: QuickStartChartType) =>
	satisfiableVariationIndices(type, data.fields, {}, null, data.detection).map(
		(i) => QUICK_START_VARIATIONS[type][i]?.name
	)

/** A first click's scaffold: the deterministic field picks, the showcase
 * fill's rolls forced ON (so a skipped fill shows), over `current`. */
const scaffold = (
	data: Loaded,
	type: QuickStartChartType,
	name: string,
	current: ChannelConfigs = {}
) => {
	const variation = QUICK_START_VARIATIONS[type].find((v) => v.name === name)
	if (!variation) throw new Error(`no variation ${name}`)
	const assignments = assignFields(
		variation,
		data.fields,
		{},
		undefined,
		type,
		() => 0,
		null,
		data.detection
	)
	if (!assignments) throw new Error(`${name} is unsatisfiable`)
	const summary = variation.interval ? pickIntervalSummary(variation.interval, data.detection) : null
	const out = scaffoldVariation(variation, assignments, current, LIGHT_THEME_BASE, summary)
	const typeOf = (f: string) => data.fields.find((x) => x.name === f)?.inferredType
	const mode = getChartModeDef(out.encodings, typeOf, out.configs)
	const plan = resolveIntervalPlan(mode, out.encodings, out.configs, typeOf)
	return {
		...out,
		mapped: Object.fromEntries(
			Object.entries(out.encodings).flatMap(([ch, e]) => (e?.field ? [[ch, e.field]] : []))
		),
		/** Each pair as the Interval panel heads it: "Interval 1 · Box". */
		headings: (out.configs.interval?.pairs ?? []).map((p, i) => {
			const at = plan?.specs.findIndex((s) => s.kind === "pair" && s.index === i) ?? -1
			const role = at < 0 || !plan ? "" : INTERVAL_ROLE_LABELS[plan.roles[at] ?? "single"]
			return `Interval ${i + 1}${role ? ` · ${role}` : ""}: ${p.from} → ${p.to}`
		}),
		drawAs: plan?.drawAs ?? null,
	}
}

describe("the new buttons are greyed out on plain data", () => {
	// Two measures that cross: no name gives a role, and no order holds.
	const plain = load(`region,product,sales,target
North,a,100,110
South,b,120,115
East,c,140,150
West,d,90,85
`)
	it.each(["rangeBars", "errorBars", "lineBand", "candlestick"] as const)("%s", (type) => {
		expect(cycle(plain, type)).toEqual([])
	})
	it("and the reused buttons keep exactly their ordinary cycle", () => {
		expect(cycle(plain, "violin")).toEqual(["Violin (vertical)", "Box plot (vertical)", "Violin (horizontal)"])
		expect(cycle(plain, "dumbbell")).toEqual(["Dumbbell", "Dumbbell (vertical)"])
	})
	it("every other family is untouched by detection", () => {
		for (const type of QUICK_START_CHART_TYPES) {
			const withDetection = satisfiableVariationIndices(type, plain.fields, {}, null, plain.detection)
			const without = satisfiableVariationIndices(type, plain.fields, {}, null)
			expect(withDetection, type).toEqual(without)
		}
	})
})

describe("values alone light a button too (an accepted risk)", () => {
	it("sales / profit / units in one order on every row: Error bars, profit the center", () => {
		const coincidence = load(`region,product,sales,profit,units
North,a,100,10,5
South,b,120,12,6
East,c,140,9,7
West,d,90,8,4
`)
		expect(cycle(coincidence, "errorBars")).toEqual(["Points with error bars", "Points with error bars (horizontal)"])
		expect(scaffold(coincidence, "errorBars", "Points with error bars").mapped).toEqual({ x: "region", y: "profit" })
		for (const type of ["rangeBars", "lineBand", "candlestick"] as const) expect(cycle(coincidence, type)).toEqual([])
	})

	it("Violin / box and Dumbbell keep their ordinary variations first when the summary comes from the values", () => {
		const unnamed = load(`team,league,a,b,c,d,e
Ash,North,1,2,3,4,5
Birch,North,2,3,4,5,6
Cedar,South,3,4,5,6,7
Dogwood,South,1,3,5,7,9
`)
		expect(cycle(unnamed, "violin")).toEqual([
			"Violin (vertical)",
			"Box plot (vertical)",
			"Violin (horizontal)",
			"Box plot from summary values",
			"Box plot from summary values (horizontal)",
		])
		const pair = load(`team,league,lo_bd,hi_bd
Ash,North,1,4
Birch,North,2,5
Cedar,South,3,6
`)
		expect(cycle(pair, "dumbbell")).toEqual([
			"Dumbbell",
			"Dumbbell (vertical)",
			"Dumbbell from two columns",
			"Dumbbell from two columns (vertical)",
		])
		// Even where the ordinary dumbbell has nothing to connect (a name-found
		// pair would lead there), a summary from the values comes last.
		const single = load(`team,lo_bd,hi_bd
Ash,1,4
Birch,2,5
Cedar,3,6
`)
		expect(cycle(single, "dumbbell").slice(-2)).toEqual([
			"Dumbbell from two columns",
			"Dumbbell from two columns (vertical)",
		])
	})

	it("a name-found summary wins its reading over one from the values", () => {
		// ci_low / ci_high around mean by name; a, b, c in order by value.
		const both = load(`team,mean,ci_low,ci_high,a,b,c
Ash,5,4,6,10,20,30
Birch,6,5,7,11,21,31
Cedar,7,6,8,12,22,32
`)
		expect(scaffold(both, "errorBars", "Points with error bars").mapped).toEqual({ x: "team", y: "mean" })
	})
})

describe("each button's cycle on the four example files", () => {
	it("1 monthly waits: only the band (region × month has no one-row category)", () => {
		expect(cycle(WAITS, "lineBand")).toEqual(["Line with band", "Line with band (horizontal)"])
		for (const type of ["errorBars", "rangeBars", "candlestick"] as const) expect(cycle(WAITS, type)).toEqual([])
		expect(cycle(WAITS, "violin")).toEqual(["Violin (vertical)", "Box plot (vertical)", "Violin (horizontal)"])
		expect(cycle(WAITS, "dumbbell")).toEqual(["Dumbbell", "Dumbbell (vertical)"])
	})

	it("2 service lines: the summary box and the two-year dumbbell lead their buttons; error bars and range bars", () => {
		expect(cycle(SERVICE, "violin")).toEqual([
			"Box plot from summary values",
			"Box plot from summary values (horizontal)",
			"Violin (vertical)",
			"Box plot (vertical)",
			"Violin (horizontal)",
		])
		expect(cycle(SERVICE, "dumbbell")).toEqual([
			"Dumbbell from two columns",
			"Dumbbell from two columns (vertical)",
			"Dumbbell",
			"Dumbbell (vertical)",
		])
		expect(cycle(SERVICE, "errorBars")).toEqual(["Points with error bars", "Points with error bars (horizontal)"])
		expect(cycle(SERVICE, "rangeBars")).toEqual(["Range bars", "Range bars (horizontal)"])
		expect(cycle(SERVICE, "lineBand")).toEqual([])
		expect(cycle(SERVICE, "candlestick")).toEqual([])
	})

	it("3 daily prices: candlestick then OHLC; high / low make no range", () => {
		expect(cycle(PRICES, "candlestick")).toEqual([
			"Candlestick",
			"OHLC",
			"Candlestick (horizontal)",
			"OHLC (horizontal)",
		])
		for (const type of ["errorBars", "rangeBars", "lineBand"] as const) expect(cycle(PRICES, type)).toEqual([])
	})

	it("4 yearly projection: box, error bars and the band", () => {
		expect(cycle(PROJECTION, "violin").slice(0, 2)).toEqual([
			"Box plot from summary values",
			"Box plot from summary values (horizontal)",
		])
		expect(cycle(PROJECTION, "errorBars")).toEqual(["Points with error bars", "Points with error bars (horizontal)"])
		expect(cycle(PROJECTION, "lineBand")).toEqual(["Line with band", "Line with band (horizontal)"])
		expect(cycle(PROJECTION, "rangeBars")).toEqual([])
		expect(cycle(PROJECTION, "dumbbell")).toEqual(["Dumbbell", "Dumbbell (vertical)"])
	})

	it("rows out of order change nothing: the same buttons, cycles and pairs (names are enough)", () => {
		for (const [broken, clean] of [
			[load(SERVICE_LINES_OUT_OF_ORDER_CSV), SERVICE],
			[load(DAILY_PRICES_OUT_OF_ORDER_CSV), PRICES],
			[load(YEARLY_PROJECTION_OUT_OF_ORDER_CSV), PROJECTION],
		] as const) {
			for (const type of QUICK_START_CHART_TYPES) {
				expect(cycle(broken, type), type).toEqual(cycle(clean, type))
				for (const name of cycle(clean, type)) {
					if (!name || !QUICK_START_VARIATIONS[type].find((v) => v.name === name)?.interval) continue
					expect(scaffold(broken, type, name).headings, name).toEqual(scaffold(clean, type, name).headings)
				}
			}
		}
	})

	it("5 close pending: Range bars from low / high, no candlestick", () => {
		const data = load(DAILY_PRICES_CLOSE_PENDING_CSV)
		expect(cycle(data, "rangeBars")).toEqual(["Range bars", "Range bars (horizontal)"])
		expect(cycle(data, "candlestick")).toEqual([])
		expect(scaffold(data, "rangeBars", "Range bars").headings).toEqual(["Interval 1: low → high"])
	})

	it("6 two centers: Range bars and the dumbbell, no error bars", () => {
		const data = load(SITE_FORECASTS_TWO_CENTERS_CSV)
		expect(cycle(data, "rangeBars")).toEqual(["Range bars", "Range bars (horizontal)"])
		expect(cycle(data, "errorBars")).toEqual([])
		expect(cycle(data, "dumbbell")).toEqual([
			"Dumbbell",
			"Dumbbell (vertical)",
			"Dumbbell from two columns",
			"Dumbbell from two columns (vertical)",
		])
		expect(scaffold(data, "rangeBars", "Range bars").headings).toEqual(["Interval 1: lower → upper"])
	})

	it("7 / 8 named in Spanish: Error bars and the candlestick from the values", () => {
		const service = load(SERVICE_LINES_UNNAMED_CSV)
		expect(cycle(service, "errorBars")).toEqual(["Points with error bars", "Points with error bars (horizontal)"])
		const bars = scaffold(service, "errorBars", "Points with error bars")
		expect(bars.mapped).toEqual({ x: "servicio", y: "estimacion" })
		expect(bars.headings).toEqual(["Interval 1: banda_inf → banda_sup"])
		// Look-alike names never block: banda_inf / banda_est / banda_sup
		// (`est` a center word the sibling rule declines) light Error bars
		// from the values too.
		const lookAlike = load(SERVICE_LINES_UNNAMED_CSV.replace("estimacion", "banda_est"))
		expect(cycle(lookAlike, "errorBars")).toEqual(["Points with error bars", "Points with error bars (horizontal)"])
		const lookAlikeBars = scaffold(lookAlike, "errorBars", "Points with error bars")
		expect(lookAlikeBars.mapped).toEqual({ x: "servicio", y: "banda_est" })
		expect(lookAlikeBars.headings).toEqual(["Interval 1: banda_inf → banda_sup"])
		const prices = load(DAILY_PRICES_UNNAMED_CSV)
		expect(cycle(prices, "candlestick")).toEqual([
			"Candlestick",
			"OHLC",
			"Candlestick (horizontal)",
			"OHLC (horizontal)",
		])
		const candle = scaffold(prices, "candlestick", "Candlestick")
		expect(candle.mapped).toEqual({ x: "fecha", hue: "sentido" })
		expect(candle.headings).toEqual(["Interval 1 · Box: apertura → cierre", "Interval 2 · Whiskers: minimo → maximo"])
	})

	it("keeps the ordinary variations reachable by cycling", () => {
		const order = satisfiableVariationIndices("violin", SERVICE.fields, {}, null, SERVICE.detection)
		const names = [0, 1, 2, 3, 4, 5].map((n) => QUICK_START_VARIATIONS.violin[nextVariationIndex(n, order) ?? -1]?.name)
		expect(names).toEqual([
			"Box plot from summary values",
			"Box plot from summary values (horizontal)",
			"Violin (vertical)",
			"Box plot (vertical)",
			"Violin (horizontal)",
			"Box plot from summary values",
		])
	})
})

describe("what each button maps (a first click)", () => {
	it("Violin / box → a box from the summary: quartiles the box, min–max the whiskers, the median its line", () => {
		const s = scaffold(SERVICE, "violin", "Box plot from summary values")
		expect(s.mapped).toEqual({ x: "service_line", y: "los_median", hue: "service_line" })
		expect(s.drawAs).toBe("box")
		expect(s.headings).toEqual([
			"Interval 1 · Box: los_q1 → los_q3",
			"Interval 2 · Whiskers: los_min → los_max",
		])
		expect(s.configs.hue?.kind).toBe("categorical")
		const horizontal = scaffold(SERVICE, "violin", "Box plot from summary values (horizontal)")
		expect(horizontal.mapped).toEqual({ y: "service_line", x: "los_median", hue: "service_line" })
		expect(horizontal.headings[0]).toBe("Interval 1 · Box: los_q1 → los_q3")
		// A year axis is no category to color by.
		const yearly = scaffold(PROJECTION, "violin", "Box plot from summary values")
		expect(yearly.mapped).toEqual({ x: "year", y: "median" })
		expect(yearly.headings).toEqual(["Interval 1 · Box: p25 → p75", "Interval 2 · Whiskers: p10 → p90"])
	})

	it("Dumbbell → the two years as a Segment, its ends told apart by Interval ends on Color", () => {
		const s = scaffold(SERVICE, "dumbbell", "Dumbbell from two columns")
		expect(s.mapped).toEqual({ y: "service_line" })
		expect(s.encodings.hue).toEqual({ field: null, measureSource: INTERVAL_ENDS_SOURCE })
		// The shelf's own pick: a categorical scale (unset = the default one).
		expect(s.configs.hue?.kind ?? "categorical").toBe("categorical")
		expect(scaffold(SERVICE, "dumbbell", "Dumbbell from two columns", {
			hue: { kind: "quantitative" } as ChannelConfigs["hue"],
		}).configs.hue?.kind ?? "categorical").toBe("categorical")
		expect(s.drawAs).toBe("segment")
		expect(s.headings).toEqual(["Interval 1: wait_2019 → wait_2024"])
		expect(scaffold(SERVICE, "dumbbell", "Dumbbell from two columns (vertical)").mapped).toEqual({ x: "service_line" })
	})

	it("Error bars → the CI around the mean; nested percentiles make a thick and a thin bar", () => {
		const s = scaffold(SERVICE, "errorBars", "Points with error bars")
		expect(s.mapped).toEqual({ x: "service_line", y: "los_mean" })
		expect(s.drawAs).toBe("errorBars")
		expect(s.configs.interval).toEqual({ pairs: [{ from: "ci_low", to: "ci_high" }] })
		expect(s.headings).toEqual(["Interval 1: ci_low → ci_high"])
		const yearly = scaffold(PROJECTION, "errorBars", "Points with error bars")
		expect(yearly.mapped).toEqual({ x: "year", y: "median" })
		expect(yearly.headings).toEqual(["Interval 1 · Thick bar: p25 → p75", "Interval 2 · Thin bar: p10 → p90"])
		expect(scaffold(SERVICE, "errorBars", "Points with error bars (horizontal)").mapped).toEqual({
			y: "service_line",
			x: "los_mean",
		})
	})

	it("Error bars fall back to a ± column when there is no CI", () => {
		const { fieldNames, rows } = parseCsvText(SERVICE_LINES_CSV)
		const names = fieldNames.filter((n) => n !== "ci_low" && n !== "ci_high")
		const fields = inferFields(names, rows)
		const data = { fields, rows, detection: detectIntervalSummaries(fields, rows) }
		const s = scaffold(data, "errorBars", "Points with error bars")
		expect(s.mapped).toEqual({ x: "service_line", y: "los_mean", interval: "margin" })
		expect(s.configs.interval).toBeUndefined()
		expect(s.drawAs).toBe("errorBars")
	})

	it("Line with band → a line per series with nested bands, inner first", () => {
		const s = scaffold(WAITS, "lineBand", "Line with band")
		expect(s.mapped).toEqual({ x: "month", y: "median_days", connection: "region", hue: "region" })
		expect(s.configs.connection?.fill).toBe("line")
		expect(s.drawAs).toBe("band")
		expect(s.headings).toEqual(["Interval 1 · Inner band: p25 → p75", "Interval 2 · Outer band: p10 → p90"])
		const yearly = scaffold(PROJECTION, "lineBand", "Line with band")
		expect(yearly.mapped).toEqual({ x: "year", y: "median", connection: "status", hue: "status" })
		expect(scaffold(WAITS, "lineBand", "Line with band (horizontal)").mapped).toEqual({
			y: "month",
			x: "median_days",
			connection: "region",
			hue: "region",
		})
	})

	it("Candlestick → open–close the body, low–high the wicks, Color the up / down column; OHLC draws Ticks", () => {
		const s = scaffold(PRICES, "candlestick", "Candlestick")
		expect(s.mapped).toEqual({ x: "date", hue: "direction" })
		expect(s.drawAs).toBe("box")
		expect(s.headings).toEqual(["Interval 1 · Box: open → close", "Interval 2 · Whiskers: low → high"])
		const ohlc = scaffold(PRICES, "candlestick", "OHLC")
		expect(ohlc.mapped).toEqual({ x: "date" })
		expect(ohlc.drawAs).toBe("ticks")
		expect(ohlc.headings).toEqual(["Interval 1 · Ticks: open → close", "Interval 2 · Line: low → high"])
	})

	it("Candlestick without an up / down column offers OHLC only (and never makes the column)", () => {
		const { fieldNames, rows } = parseCsvText(DAILY_PRICES_CSV)
		const names = fieldNames.filter((n) => n !== "direction")
		const fields = inferFields(names, rows)
		const data = { fields, rows, detection: detectIntervalSummaries(fields, rows) }
		expect(cycle(data, "candlestick")).toEqual(["OHLC", "OHLC (horizontal)"])
	})

	it("Range bars → the low–high pair alone, drawn as bars", () => {
		const s = scaffold(SERVICE, "rangeBars", "Range bars")
		expect(s.mapped).toEqual({ x: "service_line" })
		expect(s.drawAs).toBe("bars")
		expect(s.configs.interval).toEqual({ pairs: [{ from: "rate_low", to: "rate_high" }] })
		expect(scaffold(SERVICE, "rangeBars", "Range bars (horizontal)").mapped).toEqual({ y: "service_line" })
	})

	it("adds no random size, shape or opportunistic color", () => {
		for (const [data, type, name] of [
			[SERVICE, "violin", "Box plot from summary values"],
			[SERVICE, "errorBars", "Points with error bars"],
			[WAITS, "lineBand", "Line with band"],
		] as const) {
			const s = scaffold(data, type, name)
			expect(s.encodings.area.field, name).toBeNull()
			expect(s.encodings.shape.field, name).toBeNull()
		}
		expect(scaffold(SERVICE, "errorBars", "Points with error bars").encodings.hue.field).toBeNull()
	})
})

describe("stale interval config", () => {
	const stale: ChannelConfigs = {
		interval: { pairs: [{ from: "lo", to: "hi" }, { from: "a", to: "b" }], drawAs: "ticks" },
		defaultFill: "#123456",
	}

	it("an interval reading replaces the previous chart's pairs and Draw as with its own", () => {
		const s = scaffold(SERVICE, "errorBars", "Points with error bars", stale)
		expect(s.configs.interval).toEqual({ pairs: [{ from: "ci_low", to: "ci_high" }] })
		expect(s.configs.defaultFill).toBe("#123456")
	})

	it("an ordinary variation still drops them", () => {
		const s = scaffold(SERVICE, "violin", "Violin (vertical)", stale)
		expect(s.configs.interval).toBeUndefined()
		expect(s.encodings.interval).toEqual({ field: null })
	})
})

describe("which reading wins on the reused buttons (intervalReadingLeads)", () => {
	const service = (drop: readonly string[]) => {
		const { fieldNames, rows } = parseCsvText(SERVICE_LINES_CSV)
		const fields = inferFields(
			fieldNames.filter((n) => !drop.includes(n)),
			rows
		)
		return { fields, rows, detection: detectIntervalSummaries(fields, rows) }
	}

	it("Violin / box: the summary reading always leads when it can be drawn", () => {
		const reading = QUICK_START_VARIATIONS.violin[3]!.interval!
		const summary = pickIntervalSummary(reading, SERVICE.detection)!
		expect(intervalReadingLeads("violin", SERVICE.detection, summary)).toBe(true)
	})

	it("Dumbbell: two time columns lead", () => {
		const reading = QUICK_START_VARIATIONS.dumbbell[2]!.interval!
		const summary = pickIntervalSummary(reading, SERVICE.detection)!
		expect(summary.kind).toBe("twoValues")
		expect(intervalReadingLeads("dumbbell", SERVICE.detection, summary)).toBe(true)
	})

	it("Dumbbell: a low / high pair follows the ordinary dumbbells while a genuine long-form series exists", () => {
		// No two-year pair: the dumbbell falls back to rate_low → rate_high, and
		// division / priority can still make a long-form dumbbell.
		const data = service(["wait_2019", "wait_2024"])
		expect(cycle(data, "dumbbell")).toEqual([
			"Dumbbell",
			"Dumbbell (vertical)",
			"Dumbbell from two columns",
			"Dumbbell from two columns (vertical)",
		])
		expect(scaffold(data, "dumbbell", "Dumbbell from two columns").headings).toEqual([
			"Interval 1: rate_low → rate_high",
		])
	})

	it("Dumbbell: a low / high pair leads when the long-form dumbbell has nothing to connect", () => {
		const data = service(["wait_2019", "wait_2024", "division", "priority"])
		expect(cycle(data, "dumbbell").slice(0, 2)).toEqual([
			"Dumbbell from two columns",
			"Dumbbell from two columns (vertical)",
		])
	})

	it("is deterministic: the same data always gives the same cycle", () => {
		expect(cycle(SERVICE, "dumbbell")).toEqual(cycle(load(SERVICE_LINES_CSV), "dumbbell"))
	})
})
