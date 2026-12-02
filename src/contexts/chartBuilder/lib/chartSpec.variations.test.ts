import { describe, expect, it } from "vitest"

import {
	DAILY_PRICES_CSV,
	MONTHLY_WAITS_CSV,
	SERVICE_LINES_CSV,
} from "../../../testSupport/intervalSummaryFixtures"
import {
	chartSpecVocabulary,
	composeVisual,
	editVisual,
	specReadsRows,
	specVariationNames,
	type ChartSpec,
	type ComposeDeps,
} from "./chartSpec"
import { inferFields } from "./datasetFromRows"
import { INTERVAL_ENDS_SOURCE } from "./intervalEnds"
import { parseCsvText } from "./parseCsv"
import { QUICK_START_CHART_TYPES, QUICK_START_VARIATIONS } from "./quickStartVariations"
import { LIGHT_THEME_BASE } from "./systemThemes"
import type { Visual } from "./types"

const STATES = ["California", "Texas", "New York", "Florida", "Ohio", "Georgia"]

/** A data set with every kind of column the map and flow variations read. */
const rows = STATES.map((state, i) => ({
	State: state,
	fips: ["06037", "48201", "36061", "12086", "39035", "13121"][i] ?? "",
	Fruit: ["apple", "pear", "plum", "fig", "kiwi", "lime"][i] ?? "",
	lat: String(34 + i),
	lon: String(-118 + i * 5),
	source: ["Coal", "Gas", "Coal", "Solar", "Gas", "Wind"][i] ?? "",
	target: ["Homes", "Industry", "Industry", "Homes", "Homes", "Industry"][i] ?? "",
	value: String(10 + i),
	segment: i % 2 === 0 ? "A" : "B",
	sales: String(100 + i * 7),
	profit: String(5 + i),
}))

const deps: ComposeDeps = {
	theme: LIGHT_THEME_BASE,
	fields: [
		{ name: "State", type: "categorical" },
		{ name: "fips", type: "categorical" },
		{ name: "Fruit", type: "categorical" },
		{ name: "lat", type: "quantitative" },
		{ name: "lon", type: "quantitative" },
		{ name: "source", type: "categorical" },
		{ name: "target", type: "categorical" },
		{ name: "value", type: "quantitative" },
		{ name: "segment", type: "categorical" },
		{ name: "sales", type: "quantitative" },
		{ name: "profit", type: "quantitative" },
	],
	rows,
	now: 1000,
}

const spec = (over: Partial<ChartSpec>): ChartSpec => ({
	datasetId: "ds-1",
	folderId: null,
	encodings: {},
	...over,
})

const ok = (s: Partial<ChartSpec>, d: ComposeDeps = deps): Visual => {
	const { visual, problems } = composeVisual(spec(s), d)
	expect(problems).toEqual([])
	return visual
}

describe("map variations", () => {
	it("makes a state choropleth: the region column found from its values, the value on hue", () => {
		const { visual: v, problems, warnings } = composeVisual(
			spec({ variation: "Choropleth", encodings: { hue: "value" } }),
			deps
		)
		expect(problems).toEqual([])
		expect(v.encodings.connection).toEqual({ field: "State" })
		expect(v.encodings.hue).toEqual({ field: "value" })
		expect(v.channelConfigs.hue?.kind).toBe("quantitative")
		expect(v.mapConfig).toMatchObject({ coordSystem: "geographic", geographyLevel: "states" })
		expect(warnings.join(" ")).toMatch(/"State", the region column/)
	})

	it("makes a county choropleth from a named county-FIPS column", () => {
		const v = ok({ family: "map", variation: "Choropleth", encodings: { connection: "fips", hue: "value" } })
		expect(v.encodings.connection).toEqual({ field: "fips" })
		expect(v.mapConfig).toMatchObject({ coordSystem: "geographic", geographyLevel: "counties" })
	})

	it("makes a bubble map and a dot map", () => {
		const bubble = ok({ variation: "Bubble map", encodings: { connection: "State", area: "value" } })
		expect(bubble.encodings.area).toEqual({ field: "value" })
		expect(bubble.mapConfig?.coordSystem).toBe("geographic")
		const dots = ok({ variation: "Dot map", encodings: {} })
		expect(dots.encodings.x).toEqual({ field: "lon" })
		expect(dots.encodings.y).toEqual({ field: "lat" })
		expect(dots.mapConfig).toMatchObject({ coordSystem: "geographic", geographyLevel: "states" })
	})

	it("picks the map variation the encodings make when only the family is named", () => {
		expect(ok({ family: "map", encodings: { connection: "State", area: "value" } }).encodings.area).toEqual({
			field: "value",
		})
		expect(ok({ family: "map", encodings: { x: "lon", y: "lat" } }).mapConfig?.coordSystem).toBe("geographic")
	})

	it("refuses a region column whose values name no geography, saying what it expected", () => {
		const { problems } = composeVisual(
			spec({ variation: "Choropleth", encodings: { connection: "Fruit", hue: "value" } }),
			deps
		)
		expect(problems).toHaveLength(1)
		expect(problems[0]?.path).toBe("encodings.connection")
		expect(problems[0]?.message).toMatch(/state names.*county FIPS.*ZCTA/s)
		const noRegion = composeVisual(spec({ variation: "Choropleth", encodings: { hue: "value" } }), {
			...deps,
			fields: deps.fields.filter((f) => f.name !== "State" && f.name !== "fips"),
		})
		expect(noRegion.problems[0]).toMatchObject({ path: "variation" })
		expect(noRegion.problems[0]?.message).toMatch(/needs a region column/)
	})

	describe("a region column stored as numbers (county FIPS read as quantitative)", () => {
		const numeric: ComposeDeps = {
			...deps,
			fields: [
				...deps.fields.filter((f) => f.name !== "State" && f.name !== "fips"),
				{ name: "county_fips", type: "quantitative" },
			],
			rows: rows.map((r) => ({ ...r, county_fips: String(Number(r.fips)) })),
		}

		it("is taken auto-placed and named on connection alike", () => {
			const auto = ok({ variation: "Choropleth", encodings: { hue: "value" } }, numeric)
			expect(auto.encodings.connection).toEqual({ field: "county_fips" })
			const named = ok({ variation: "Choropleth", encodings: { connection: "county_fips", hue: "value" } }, numeric)
			expect(named.encodings.connection).toEqual({ field: "county_fips" })
			expect(named.mapConfig).toMatchObject({ coordSystem: "geographic", geographyLevel: "counties" })
			const bubble = ok({ variation: "Bubble map", encodings: { connection: "county_fips", area: "value" } }, numeric)
			expect(bubble.encodings.connection).toEqual({ field: "county_fips" })
		})

		it("is taken named on connection in an edit to a map variation", () => {
			const bars = ok({ encodings: { x: "segment", length: "sales" } }, numeric)
			const { problems, visual } = editVisual(
				bars,
				{ variation: "Choropleth", encodings: { x: null, length: null, connection: "county_fips", hue: "value" } },
				numeric
			)
			expect(problems).toEqual([])
			expect(visual.encodings.connection).toEqual({ field: "county_fips" })
		})

		it("is taken named on connection in an edit of a stored map that names no variation", () => {
			const map = ok({ variation: "Choropleth", encodings: { hue: "value" } }, numeric)
			const swapped = { ...map, encodings: { ...map.encodings, connection: { field: null } } }
			const { problems, visual } = editVisual(swapped, { encodings: { connection: "county_fips" } }, numeric)
			expect(problems).toEqual([])
			expect(visual.encodings.connection).toEqual({ field: "county_fips" })
			expect(specReadsRows({ encodings: { connection: "county_fips" } }, map)).toBe(true)
			expect(specReadsRows({ encodings: { connection: "county_fips" } }, { mapConfig: undefined })).toBe(false)
		})

		it("another quantitative field on connection is still refused", () => {
			const { problems } = composeVisual(
				spec({ variation: "Choropleth", encodings: { connection: "sales", hue: "value" } }),
				numeric
			)
			expect(problems.some((p) => p.path === "encodings.connection" && /"connection" takes/.test(p.message))).toBe(
				true
			)
		})
	})

	it("takes a ZIP column when the settings pin the geography level", () => {
		const v = ok({
			variation: "Choropleth",
			encodings: { connection: "Fruit", hue: "value" },
			settings: { mapConfig: { geographyLevel: "zcta" } },
		})
		expect(v.mapConfig).toMatchObject({ coordSystem: "geographic", geographyLevel: "zcta" })
	})

	it("refuses channels that would turn the map into another chart, and a map without rows", () => {
		const { problems } = composeVisual(
			spec({ variation: "Choropleth", encodings: { connection: "State", hue: "value", x: "sales" } }),
			deps
		)
		expect(problems[0]?.message).toMatch(/leaves "x" unmapped/)
		const noRows = composeVisual(spec({ variation: "Choropleth", encodings: { hue: "value" } }), {
			...deps,
			rows: undefined,
		})
		expect(noRows.problems[0]?.message).toMatch(/rows/)
	})
})

describe("flow variations", () => {
	it.each(["Sankey diagram", "Chord diagram"])("makes a %s from a source / target / value table", (name) => {
		const { visual: v, problems, warnings } = composeVisual(
			spec({ variation: name, encodings: { connection: "source", area: "value" } }),
			deps
		)
		expect(problems).toEqual([])
		expect(v.channelConfigs.connection?.hierarchyLayout).toBe(name === "Sankey diagram" ? "sankey" : "chord")
		expect(v.encodings.hue).toEqual({ field: "source" })
		expect(v.mapConfig?.coordSystem).not.toBe("geographic")
		expect(warnings.join(" ")).toMatch(/from "source" to "[^"]+"/)
	})

	it("refuses a flow with no target column", () => {
		const { problems } = composeVisual(
			spec({ variation: "Sankey diagram", encodings: { connection: "source", area: "value" } }),
			{
				...deps,
				fields: [
					{ name: "source", type: "categorical" },
					{ name: "value", type: "quantitative" },
				],
			}
		)
		expect(problems[0]?.message).toMatch(/needs a target column/)
	})
})

describe("variation names", () => {
	it("lists every quick-start variation, each naming its family", () => {
		const all = QUICK_START_CHART_TYPES.flatMap((f) => QUICK_START_VARIATIONS[f].map((v) => v.name))
		expect(specVariationNames()).toEqual(all)
		expect(new Set(all).size).toBe(all.length)
		expect(specReadsRows({ variation: "choropleth" })).toBe(true)
		expect(specReadsRows({ family: "chord" })).toBe(true)
		expect(specReadsRows({ variation: "Line chart" })).toBe(false)
	})

	it("makes the same chart from a variation alone as from its family", () => {
		const encodings = { x: "sales", y: "profit", connection: "segment" }
		const byFamily = ok({ family: "line", encodings })
		const byVariation = ok({ variation: "Line chart", encodings })
		expect({ ...byVariation, id: "" }).toEqual({ ...byFamily, id: "" })
	})

	it("refuses an unknown variation with a did-you-mean", () => {
		const { problems } = composeVisual(spec({ variation: "Choropleht", encodings: {} }), deps)
		expect(problems[0]).toMatchObject({ path: "variation" })
		expect(problems[0]?.message).toMatch(/did you mean "Choropleth"/)
	})
})

describe("editVisual with a variation", () => {
	it("re-shapes stacked bars as grouped, keeping the title and the hue colors", () => {
		const stacked = ok({
			family: "bar",
			encodings: { x: "segment", length: "sales", hue: "source" },
			stack: "stack",
			title: "Energy",
			settings: { channelConfigs: { hue: { colors: { Coal: "#ff0000" } } } },
		})
		expect(stacked.channelConfigs.hue?.stackMode).toBe("stack")
		const { visual, problems } = editVisual(
			stacked,
			{ variation: "Vertical grouped bars" },
			deps
		)
		expect(problems).toEqual([])
		expect(visual.channelConfigs.hue).toMatchObject({ stackMode: "group", colors: { Coal: "#ff0000" } })
		expect(visual.labelsConfig.title).toBe("Energy")
	})

	it("refuses a variation the encodings can't make, naming what it needs", () => {
		const scatter = ok({ encodings: { x: "sales", y: "profit" } })
		const { problems } = editVisual(scatter, { variation: "Line chart" }, deps)
		expect(problems).toHaveLength(1)
		expect(problems[0]?.path).toBe("variation")
		expect(problems[0]?.message).toMatch(/"Line chart" needs "connection" \(.*the series field/)
	})

	it("turns a flow into the other flow, keeping its target pick, and a chart into a map", () => {
		const sankey = ok({
			variation: "Sankey diagram",
			encodings: { connection: "source", area: "value" },
			settings: { channelConfigs: { connection: { flowTargetField: "target" } } },
		})
		const chord = editVisual(sankey, { variation: "Chord diagram" }, deps)
		expect(chord.problems).toEqual([])
		expect(chord.visual.channelConfigs.connection).toMatchObject({
			hierarchyLayout: "chord",
			flowTargetField: "target",
		})
		const bars = ok({ family: "bar", encodings: { x: "State", length: "value" }, title: "Kept" })
		const refused = editVisual(bars, { variation: "Bubble map" }, deps)
		expect(refused.problems[0]?.message).toMatch(/needs "area".*leaves "x" unmapped/)
		const map = editVisual(
			bars,
			{ variation: "Choropleth", encodings: { x: null, length: null, connection: "State", hue: "value" } },
			deps
		)
		expect(map.problems).toEqual([])
		expect(map.visual.mapConfig).toMatchObject({ coordSystem: "geographic", geographyLevel: "states" })
		expect(map.visual.labelsConfig.title).toBe("Kept")
		const back = editVisual(map.visual, { variation: "Vertical bars", encodings: { x: "State", length: "value", connection: null, hue: null } }, deps)
		expect(back.problems).toEqual([])
		expect(back.visual.mapConfig?.coordSystem).toBe("noMap")
	})
})

describe("interval readings of summarised data", () => {
	const depsFor = (csv: string, drop: readonly string[] = []): ComposeDeps => {
		const { fieldNames, rows } = parseCsvText(csv)
		const fields = inferFields(
			fieldNames.filter((n) => !drop.includes(n)),
			rows
		)
		return {
			theme: LIGHT_THEME_BASE,
			fields: fields.map((f) => ({ name: f.name, type: f.inferredType })),
			rows,
			now: 1000,
		}
	}
	const service = depsFor(SERVICE_LINES_CSV)
	const prices = depsFor(DAILY_PRICES_CSV)
	const waits = depsFor(MONTHLY_WAITS_CSV)
	const mapped = (v: Visual) =>
		Object.fromEntries(
			Object.entries(v.encodings).flatMap(([ch, e]) => (e?.field ? [[ch, e.field]] : []))
		)

	it("a box from summary values finds the summary in the rows and says what it found", () => {
		const { visual: v, problems, warnings } = composeVisual(
			spec({ variation: "Box plot from summary values", encodings: {} }),
			service
		)
		expect(problems).toEqual([])
		expect(mapped(v)).toEqual({ x: "service_line", y: "los_median", hue: "service_line" })
		expect(v.channelConfigs.interval).toEqual({
			pairs: [
				{ from: "los_q1", to: "los_q3" },
				{ from: "los_min", to: "los_max" },
			],
			drawAs: "box",
		})
		expect(warnings.join(" ")).toMatch(
			/"x" maps "service_line", "y" maps "los_median".*los_q1 → los_q3 \(box\), los_min → los_max \(whiskers\), found from the columns' names and values/
		)
	})

	it("pairs the spec sends win over the rows", () => {
		const v = ok(
			{
				variation: "Box plot from summary values",
				encodings: { x: "service_line", y: "los_median" },
				settings: {
					channelConfigs: {
						interval: {
							pairs: [
								{ from: "los_q1", to: "los_q3" },
								{ from: "ci_low", to: "ci_high" },
							],
						},
					},
				},
			},
			service
		)
		expect(v.channelConfigs.interval).toEqual({
			pairs: [
				{ from: "los_q1", to: "los_q3" },
				{ from: "ci_low", to: "ci_high" },
			],
			drawAs: "box",
		})
	})

	it("a mapped center picks the summary around it", () => {
		const ci = ok({ variation: "Points with error bars", encodings: { y: "los_mean" } }, service)
		expect(ci.channelConfigs.interval).toEqual({ pairs: [{ from: "ci_low", to: "ci_high" }] })
		const box = ok({ variation: "Points with error bars", encodings: { y: "los_median" } }, service)
		expect(box.channelConfigs.interval?.pairs).toEqual([
			{ from: "los_q1", to: "los_q3" },
			{ from: "los_min", to: "los_max" },
		])
		const { problems } = composeVisual(
			spec({ variation: "Points with error bars", encodings: { y: "discharges" } }),
			service
		)
		expect(problems[0]).toMatchObject({ path: "encodings.y" })
		expect(problems[0]?.message).toMatch(/none sits around "discharges"/)
	})

	it("needs the rows, or intervals it is sent", () => {
		const { problems } = composeVisual(spec({ variation: "Box plot from summary values", encodings: {} }), {
			...service,
			rows: undefined,
		})
		expect(problems[0]?.message).toMatch(/finds its summary in the data set's rows, which weren't given/)
		const sent = composeVisual(
			spec({
				variation: "Range bars",
				encodings: { x: "service_line" },
				settings: { channelConfigs: { interval: { pairs: [{ from: "rate_low", to: "rate_high" }] } } },
			}),
			{ ...service, rows: undefined }
		)
		expect(sent.problems).toEqual([])
		expect(sent.visual.channelConfigs.interval).toEqual({ pairs: [{ from: "rate_low", to: "rate_high" }] })
	})

	it("refuses data that holds no summary the reading draws, saying what it looked for", () => {
		const { problems } = composeVisual(spec({ variation: "Candlestick", encodings: {} }), service)
		expect(problems[0]).toMatchObject({ path: "variation" })
		expect(problems[0]?.message).toMatch(/needs open, high, low and close columns.*none was found/)
	})

	it("a candlestick colors by the up / down column; OHLC draws ticks; no column → only OHLC", () => {
		const candle = ok({ variation: "Candlestick", encodings: {} }, prices)
		expect(mapped(candle)).toEqual({ x: "date", hue: "direction" })
		expect(candle.channelConfigs.interval).toEqual({
			pairs: [
				{ from: "open", to: "close" },
				{ from: "low", to: "high" },
			],
			drawAs: "box",
		})
		expect(ok({ variation: "OHLC", encodings: {} }, prices).channelConfigs.interval?.drawAs).toBe("ticks")
		const flat = depsFor(DAILY_PRICES_CSV, ["direction"])
		const refused = composeVisual(spec({ variation: "Candlestick", encodings: {} }), flat)
		expect(refused.problems[0]?.message).toMatch(/up \/ down column.*OHLC/)
		expect(ok({ family: "candlestick", encodings: {} }, flat).channelConfigs.interval?.drawAs).toBe("ticks")
	})

	it("checks the reading's Draw as against the intervals sent", () => {
		const { problems } = composeVisual(
			spec({
				variation: "OHLC",
				encodings: { x: "date" },
				settings: { channelConfigs: { interval: { pairs: [{ from: "open", to: "close" }] } } },
			}),
			prices
		)
		expect(problems).toHaveLength(1)
		expect(problems[0]?.message).toMatch(/draws its intervals as Ticks, which needs two From \/ To pairs/)
	})

	it("a dumbbell from two columns: a Segment, its ends on Color; its value axis stays empty", () => {
		const v = ok({ variation: "Dumbbell from two columns", encodings: {} }, service)
		expect(mapped(v)).toEqual({ y: "service_line" })
		expect(v.encodings.hue).toEqual({ field: null, measureSource: INTERVAL_ENDS_SOURCE })
		expect(v.channelConfigs.interval).toEqual({ pairs: [{ from: "wait_2019", to: "wait_2024" }], drawAs: "segment" })
		const { problems } = composeVisual(
			spec({ variation: "Dumbbell from two columns", encodings: { x: "discharges" } }),
			service
		)
		expect(problems[0]?.message).toMatch(/leaves "x" unmapped/)
	})

	it("a line with a band: a time axis, a series, nested bands", () => {
		const v = ok({ variation: "Line with band", encodings: {} }, waits)
		expect(mapped(v)).toEqual({ x: "month", y: "median_days", connection: "region", hue: "region" })
		expect(v.channelConfigs.interval?.pairs).toEqual([
			{ from: "p25", to: "p75" },
			{ from: "p10", to: "p90" },
		])
	})

	it("a family of readings alone takes the first its positions fit", () => {
		expect(mapped(ok({ family: "errorBars", encodings: {} }, service))).toEqual({ x: "service_line", y: "los_mean" })
		expect(mapped(ok({ family: "errorBars", encodings: { y: "service_line" } }, service))).toEqual({
			y: "service_line",
			x: "los_mean",
		})
		expect(mapped(ok({ family: "rangeBars", encodings: { y: "service_line" } }, service))).toEqual({
			y: "service_line",
		})
	})

	it("violin / box or dumbbell named alone stay ordinary unless the spec maps an interval", () => {
		const violin = ok({ family: "violin", encodings: { x: "division", y: "los_median" } }, service)
		expect(violin.channelConfigs.interval).toBeUndefined()
		expect(violin.channelConfigs.y?.distributionOverlay?.showDensityViolin).toBe(true)
		const summary = ok(
			{
				family: "violin",
				encodings: { x: "service_line", y: "los_median" },
				settings: { channelConfigs: { interval: { pairs: [{ from: "los_q1", to: "los_q3" }] } } },
			},
			service
		)
		expect(summary.channelConfigs.interval).toEqual({ pairs: [{ from: "los_q1", to: "los_q3" }], drawAs: "box" })
		expect(summary.channelConfigs.y?.distributionOverlay?.showBoxPlot ?? false).toBe(false)
	})

	it("reads rows for a named reading and for the families of readings", () => {
		expect(specReadsRows({ variation: "Box plot from summary values" })).toBe(true)
		expect(specReadsRows({ variation: "dumbbell from two columns" })).toBe(true)
		expect(specReadsRows({ family: "candlestick" })).toBe(true)
		expect(specReadsRows({ family: "errorBars" })).toBe(true)
		expect(specReadsRows({ family: "violin" })).toBe(false)
		expect(specReadsRows({ variation: "Dumbbell" })).toBe(false)
	})

	it("lists what each reading finds and places in the vocabulary", () => {
		const violin = chartSpecVocabulary().families.find((f) => f.name === "violin")
		expect(violin?.variations.find((v) => v.name === "Box plot from summary values")).toMatchObject({
			channels: {},
			interval: { summaries: ["box"], category: "x", center: "y", drawAs: "box", hue: "category" },
		})
		const band = chartSpecVocabulary().families.find((f) => f.name === "lineBand")
		expect(band?.variations[0]).toMatchObject({ interval: { category: "x", series: "connection", center: "y" } })
		const range = chartSpecVocabulary().families.find((f) => f.name === "rangeBars")
		expect(range?.variations[0]).toMatchObject({ interval: { category: "x", empty: "y" } })
		expect(chartSpecVocabulary().families.find((f) => f.name === "violin")?.variations[0]).not.toHaveProperty(
			"interval"
		)
	})

	describe("editVisual naming a reading", () => {
		it("places a summary from the rows when the chart holds no intervals", () => {
			const scatter = ok({ encodings: { x: "service_line", y: "los_mean" } }, service)
			const { visual, problems } = editVisual(scatter, { variation: "Points with error bars" }, service)
			expect(problems).toEqual([])
			expect(visual.channelConfigs.interval).toEqual({ pairs: [{ from: "ci_low", to: "ci_high" }] })
		})

		it("keeps the intervals the chart holds and draws them its own way", () => {
			const errorBars = ok(
				{
					variation: "Points with error bars",
					encodings: { x: "service_line", y: "los_median" },
					title: "Kept",
				},
				service
			)
			const box = editVisual(errorBars, { variation: "Box plot from summary values" }, service)
			expect(box.problems).toEqual([])
			expect(box.visual.channelConfigs.interval).toEqual({
				pairs: [
					{ from: "los_q1", to: "los_q3" },
					{ from: "los_min", to: "los_max" },
				],
				drawAs: "box",
			})
			expect(box.visual.labelsConfig.title).toBe("Kept")
			const back = editVisual(box.visual, { variation: "Points with error bars" }, service)
			expect(back.visual.channelConfigs.interval).toEqual({
				pairs: [
					{ from: "los_q1", to: "los_q3" },
					{ from: "los_min", to: "los_max" },
				],
			})
		})

		it("an ordinary variation keeps the stored intervals as before", () => {
			const box = ok({ variation: "Box plot from summary values", encodings: {} }, service)
			const { visual } = editVisual(box, { variation: "Scatter" }, service)
			expect(visual.channelConfigs.interval).toEqual(box.channelConfigs.interval)
		})
	})
})
