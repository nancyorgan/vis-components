import { describe, expect, it } from "vitest"

import type { ChannelConfigs } from "../channelConfig"
import type { Encodings } from "../types"
import {
	findNotInEffect,
	flowRibbonShaded,
	labelVaryByFilter,
	labelsWithoutNotInEffect,
	notInEffectText,
	seriesSplitOf,
	shelfVaryByFilter,
	slotVaryByFilter,
	withoutNotInEffect,
} from "./canShow"

// Lines by region; sex changes along each line; country stays with its region.
const ROWS = [
	{ region: "N", country: "a", sex: "F" },
	{ region: "N", country: "a", sex: "M" },
	{ region: "S", country: "b", sex: "F" },
	{ region: "S", country: "b", sex: "M" },
]
const FIELDS = ["region", "country", "sex"]
const LINE = { connectionRole: "line" as const }
const AREA = { connectionRole: "layer" as const }
const enc = (hue: string | null, connection: string | null) => ({ hue: { field: hue }, connection: { field: connection } })
const encodings = (fields: Partial<Record<keyof Encodings, string>>): Encodings =>
	Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, { field: f }])) as unknown as Encodings
const configs = (c: Record<string, unknown>) => c as unknown as ChannelConfigs

describe("decision 12: a Vary by the chart can't draw isn't offered", () => {
	it("a line's color offers only variables that stay the same along each line", () => {
		const ok = slotVaryByFilter({ slot: "line", canvas: LINE, encodings: enc(null, "region"), rows: ROWS, fields: FIELDS })
		expect(FIELDS.filter((f) => ok(f))).toEqual(["region", "country"])
		// A pick already stored stays listed.
		expect(ok("sex", "sex")).toBe(true)
	})

	it("an area's layers split by every channel AreaPlot groups by; Connection splits none", () => {
		expect(seriesSplitOf(AREA, enc("region", "country"))).toEqual(["region"])
		expect(seriesSplitOf(AREA, enc(null, "country"))).toEqual([])
		expect(seriesSplitOf(AREA, { hue: { field: "region" }, saturation: { field: "sex" } })).toEqual(["region", "sex"])
		const ok = slotVaryByFilter({ slot: "areaPointFill", canvas: AREA, encodings: enc("region", null), rows: ROWS, fields: FIELDS })
		expect(ok("sex")).toBe(false)
		expect(ok("country")).toBe(true)
		// One layer: nothing that changes across the data set.
		const one = slotVaryByFilter({ slot: "line", canvas: AREA, encodings: enc(null, "region"), rows: ROWS, fields: FIELDS })
		expect(FIELDS.filter((f) => one(f))).toEqual([])
	})

	it("leaves every other slot, and a chart with no series, alone", () => {
		expect(slotVaryByFilter({ slot: "stem", canvas: LINE, encodings: enc(null, "region"), rows: ROWS, fields: FIELDS })("sex")).toBe(true)
		expect(slotVaryByFilter({ slot: "line", canvas: LINE, encodings: enc(null, null), rows: ROWS, fields: FIELDS })("sex")).toBe(true)
	})
})

describe("not in effect: a pick the chart can't show stays, and draws as unset", () => {
	const chord = { flowGeometry: "ring" as const, connectionRole: "key" as const, measureAxis: null, mark: "node" as const }
	const sankey = { flowGeometry: "columns" as const, connectionRole: "key" as const, measureAxis: null, mark: "node" as const }
	const AREA_X = { connectionRole: "layer" as const, measureAxis: "y" as const, mark: "area" as const }
	const LINE_X = { connectionRole: "line" as const, measureAxis: null, mark: "point" as const }
	const BARS_X = { connectionRole: "none" as const, measureAxis: "y" as const, mark: "bar" as const }
	const ends = { sourceField: "grp", targetField: "sex" }
	// Areas over year, layers by region; at each year a region gathers both sexes.
	const YEARS = ["2016", "2017"].flatMap((year) => ROWS.map((r) => ({ ...r, year, value: year === "2016" ? 1 : 2 })))

	it("Saturation or Brightness on a flow reaches only a variable that names nodes", () => {
		const off = (canvas: typeof chord | typeof sankey, fields: Partial<Record<keyof Encodings, string>>) =>
			findNotInEffect({ canvas, encodings: encodings(fields), configs: configs({}), rows: [], flowEnds: ends }).shelf
		expect(Object.keys(off(sankey, { saturation: "region", brightness: "sex" }))).toEqual(["saturation"])
		expect(off(chord, { brightness: "region" }).brightness).toEqual({ kind: "flow", nodeFields: ["grp", "sex"], geometry: "ring" })
		expect(off(sankey, { saturation: "grp", hue: "region" })).toEqual({})
	})

	it("an area's point takes the first of its rows: Shape by a variable that changes within one is off", () => {
		const off = findNotInEffect({
			canvas: AREA_X,
			encodings: encodings({ x: "year", hue: "region", shape: "sex", outlineHue: "sex" }),
			configs: configs({}),
			rows: YEARS,
			flowEnds: null,
		})
		expect(Object.keys(off.shelf).sort()).toEqual(["outlineHue", "shape"])
		expect(notInEffectText(off.shelf.shape!, "sex")).toBe(
			"Not in effect: an area draws one point per layer at each year, and sex changes within one."
		)
		// By the category or a layer's variable: one value per point.
		const ok = findNotInEffect({
			canvas: AREA_X,
			encodings: encodings({ x: "year", hue: "region", shape: "year", area: "country" }),
			configs: configs({}),
			rows: YEARS,
			flowEnds: null,
		})
		expect(ok.shelf).toEqual({})
	})

	it("an area point's size by a number is its first row's, as Shape: off where it changes within one", () => {
		const rows = YEARS.map((r) => ({ ...r, n: r.sex === "F" ? 3 : 5 }))
		const size = (field: string) =>
			findNotInEffect({
				canvas: AREA_X,
				encodings: encodings({ x: "year", hue: "region", area: field }),
				configs: configs({}),
				rows,
				flowEnds: null,
			}).shelf
		// One value per year: in effect.
		expect(size("value")).toEqual({})
		// Both sexes in every point: not their total, not in effect.
		expect(notInEffectText(size("n").area!, "n")).toBe(
			"Not in effect: an area draws one point per layer at each year, and n changes within one."
		)
	})

	it("a chart that draws no line: the Line's picks are off, a single color or level too", () => {
		const COMBO = { connectionRole: "line" as const, measureAxis: "y" as const, mark: "bar" as const }
		const cfg = configs({
			colorSlots: { line: { field: "region" }, comboPointFill: { color: "#ff0000" } },
			opacitySlots: { line: { level: 0.5 } },
			connection: { thicknessField: "region" },
		})
		const off = (lineDrawn: boolean | undefined) =>
			findNotInEffect({ canvas: COMBO, encodings: encodings({ x: "year", length: "value" }), configs: cfg, rows: ROWS, flowEnds: null, lineDrawn })
		expect(Object.keys(off(false).picks).sort()).toEqual(["color:line", "opacity:line", "thickness:line"])
		expect(notInEffectText(off(false).picks["color:line"]!, "region")).toBe("Not in effect: this chart draws no line.")
		// Taken out, the points' own pick stays.
		const out = withoutNotInEffect(encodings({ x: "year" }), cfg, off(false))
		expect(out.configs.colorSlots).toEqual({ comboPointFill: { color: "#ff0000" } })
		expect(out.configs.connection?.thicknessField).toBeNull()
		expect(off(true).picks).toEqual({})
		expect(off(undefined).picks).toEqual({})
	})

	it("an area layer's own picks by a variable that changes within a layer", () => {
		const off = findNotInEffect({
			canvas: AREA_X,
			encodings: encodings({ x: "year", hue: "region" }),
			configs: configs({
				colorSlots: { line: { field: "sex" }, areaPointFill: { field: "country" }, stem: { field: "sex" } },
				opacitySlots: { areaPointOutline: { field: "sex" } },
				connection: { thicknessField: "sex" },
				shape: { outlineWidthField: "country" },
			}),
			rows: YEARS,
			flowEnds: null,
		})
		expect(Object.keys(off.picks).sort()).toEqual(["color:line", "opacity:areaPointOutline", "thickness:line"])
		expect(notInEffectText(off.picks["color:line"]!, "sex")).toBe(
			"Not in effect: each area layer is drawn one way, and sex changes within a layer."
		)
	})

	it("an area with nothing splitting it is one layer", () => {
		const off = findNotInEffect({
			canvas: AREA_X,
			encodings: encodings({ x: "year", connection: "region", outlineHue: "region" }),
			configs: configs({}),
			rows: YEARS,
			flowEnds: null,
		})
		expect(notInEffectText(off.shelf.outlineHue!, "region")).toBe(
			"Not in effect: with nothing on Color this area chart draws one layer, and region changes within it."
		)
	})

	it("a line chart's points are per row: only the line is per series", () => {
		const off = findNotInEffect({
			canvas: LINE_X,
			encodings: encodings({ connection: "region", shape: "sex" }),
			configs: configs({ colorSlots: { line: { field: "sex" } }, connection: { thicknessField: "country" } }),
			rows: ROWS,
			flowEnds: null,
		})
		expect(off.shelf).toEqual({})
		expect(Object.keys(off.picks)).toEqual(["color:line"])
	})

	it("a line chart's Line color by a number draws along the line; a radar's outline doesn't", () => {
		const typeOf = (name: string) => (name === "n" ? ("quantitative" as const) : ("categorical" as const))
		const rows = ROWS.map((r, i) => ({ ...r, n: String(i) }))
		const lineColor = configs({ colorSlots: { line: { field: "n" } } })
		const off = (canvas: typeof LINE_X | { connectionRole: "polygon"; measureAxis: null; mark: "point" }) =>
			findNotInEffect({ canvas, encodings: encodings({ connection: "region" }), configs: lineColor, rows, flowEnds: null, typeOf }).picks
		expect(off(LINE_X)).toEqual({})
		expect(Object.keys(off({ connectionRole: "polygon", measureAxis: null, mark: "point" }))).toEqual(["color:line"])
		// The Line color menu offers it.
		const ok = slotVaryByFilter({ slot: "line", canvas: LINE, encodings: enc(null, "region"), rows, fields: ["n", "sex"], typeOf })
		expect(ok("n")).toBe(true)
		expect(ok("sex")).toBe(false)
	})

	it("takes the picks out, so whatever reads them draws as if unset", () => {
		const enc0 = encodings({ x: "year", hue: "region", shape: "sex" })
		const cfg0 = configs({ colorSlots: { line: { field: "sex" }, stem: { field: "sex" } }, connection: { thicknessField: "sex", thickness: 2 } })
		const off = findNotInEffect({ canvas: AREA_X, encodings: enc0, configs: cfg0, rows: YEARS, flowEnds: null })
		const out = withoutNotInEffect(enc0, cfg0, off)
		expect(out.encodings.shape?.field).toBeNull()
		expect(out.encodings.hue?.field).toBe("region")
		expect(out.configs.colorSlots).toEqual({ stem: { field: "sex" } })
		expect(out.configs.connection).toEqual({ thicknessField: null, thickness: 2 })
		// Nothing off: the same objects back.
		const none = withoutNotInEffect(enc0, cfg0, { shelf: {}, picks: {} })
		expect(none.encodings).toBe(enc0)
		expect(none.configs).toBe(cfg0)
	})

	it("a bar's data label takes the first of its rows: its Color by a variable that changes within a bar is off", () => {
		const off = (labelHue: string) =>
			findNotInEffect({
				canvas: BARS_X,
				encodings: encodings({ x: "year", length: "value", hue: "region" }),
				configs: configs({}),
				rows: YEARS,
				flowEnds: null,
					labels: { hue: { field: labelHue } },
			}).picks
		expect(notInEffectText(off("sex")["labels:hue"]!, "sex")).toBe(
			"Not in effect: each bar has one label, and sex changes within one."
		)
		// By the bars' own Color variable: one per bar.
		expect(off("region")).toEqual({})
		expect(off("country")).toEqual({})
	})

	it("the labels' Color and Size rows offer only what stays the same within a bar (and the pick kept)", () => {
		const ok = labelVaryByFilter({
			canvas: BARS_X,
			encodings: encodings({ x: "year", length: "value", hue: "region" }),
			configs: configs({}),
			rows: YEARS,
			fields: ["year", "region", "country", "sex", "value"],
		})
		expect(["year", "region", "country", "sex", "value"].filter((f) => ok(f))).toEqual(["year", "region", "country", "value"])
		expect(ok("sex", "sex")).toBe(true)
		// Not one label per bar (a line chart's points): any.
		const any = labelVaryByFilter({ canvas: LINE_X, encodings: encodings({ connection: "region" }), configs: configs({}), rows: ROWS, fields: FIELDS })
		expect(FIELDS.every((f) => any(f))).toBe(true)
	})

	it("the shelf's lists leave out what can't show there, from the same rules", () => {
		const area = shelfVaryByFilter({ canvas: AREA_X, encodings: encodings({ x: "year", hue: "region" }), rows: YEARS, flowEnds: null, fields: FIELDS.concat(["year", "value"]) })
		expect(["region", "country", "sex", "year", "value"].filter((f) => area("shape", f))).toEqual(["region", "country", "year", "value"])
		expect(area("shape", "sex", "sex")).toBe(true)
		// The ring by the layer: one per region.
		expect(["region", "country", "sex"].filter((f) => area("outlineHue", f))).toEqual(["region", "country"])
		// Every other channel: any.
		expect(area("hue", "sex")).toBe(true)
		// One layer (nothing on Color): only what stays the same at each year.
		const one = shelfVaryByFilter({ canvas: AREA_X, encodings: encodings({ x: "year" }), rows: YEARS, flowEnds: null, fields: ["region", "value"] })
		expect(one("shape", "region")).toBe(false)
		expect(one("shape", "value")).toBe(true)
		// A flow's shading: the node columns.
		const flow = shelfVaryByFilter({ canvas: chord, encodings: encodings({}), rows: [], flowEnds: ends, fields: ["grp", "sex", "region"] })
		expect(["grp", "sex", "region"].filter((f) => flow("saturation", f))).toEqual(["grp", "sex"])
	})

	it("takes a label pick out of the labels' encodings", () => {
		const off = { shelf: {}, picks: { "labels:hue": { kind: "labelled" as const, mark: "bar" as const } } }
		expect(labelsWithoutNotInEffect({ hue: { field: "sex" }, size: { field: "value" } }, off)).toEqual({
			hue: { field: null },
			size: { field: "value" },
		})
	})

	it("a ribbon takes its source node's shading: a sankey's by the source column, a chord's by either", () => {
		expect(flowRibbonShaded({ field: "grp", canvas: sankey, flowEnds: ends })).toBe(true)
		expect(flowRibbonShaded({ field: "sex", canvas: sankey, flowEnds: ends })).toBe(false)
		expect(flowRibbonShaded({ field: "sex", canvas: chord, flowEnds: ends })).toBe(true)
		expect(flowRibbonShaded({ field: "region", canvas: chord, flowEnds: ends })).toBe(false)
	})
})

describe("each panel draws its own series", () => {
	// The stock "Lines by State and Region": lines by state, a panel per
	// region, and a "Regional Average" line in every panel whose Line color
	// variable names its region — the same along each line, panel by panel.
	const PANELS = ["Midwest", "Plains"].flatMap((region) =>
		[`${region} state`, "Regional Average"].flatMap((state) =>
			[1, 2].map((week) => ({
				region,
				state,
				week,
				LineColor: state === "Regional Average" ? region : "state",
			}))
		)
	)
	const LINE_X = { connectionRole: "line" as const, measureAxis: null, mark: "point" as const }
	const lineColorBy = configs({ colorSlots: { line: { field: "LineColor" } } })
	const offOn = (facets: Partial<Record<keyof Encodings, string>>) =>
		findNotInEffect({
			canvas: LINE_X,
			encodings: encodings({ x: "week", connection: "state", ...facets }),
			configs: lineColorBy,
			rows: PANELS,
			flowEnds: null,
		}).picks

	it("a line's color by a category that stays the same along each panel's line is in effect", () => {
		expect(offOn({ facet: "region" })).toEqual({})
		expect(offOn({ facetRow: "region" })).toEqual({})
		expect(offOn({ facetCol: "region" })).toEqual({})
		// Unfaceted, the nine averages are one line and the color changes along it.
		expect(Object.keys(offOn({}))).toEqual(["color:line"])
	})

	it("the Line color menu offers it", () => {
		const ok = (facet: string | null) =>
			slotVaryByFilter({
				slot: "line",
				canvas: LINE,
				encodings: { connection: { field: "state" }, facet: { field: facet } },
				rows: PANELS,
				fields: ["LineColor"],
			})("LineColor")
		expect(ok("region")).toBe(true)
		expect(ok(null)).toBe(false)
	})

	it("a bar's label and an area's point count per panel too", () => {
		const BARS_X = { connectionRole: "none" as const, measureAxis: "y" as const, mark: "bar" as const }
		// Bars by week, a panel per region: each panel's bar holds one LineColor per state…
		const rows = PANELS.filter((r) => r.state === "Regional Average")
		const label = (facet: string | null) =>
			labelVaryByFilter({
				canvas: BARS_X,
				encodings: encodings({ x: "week", ...(facet ? { facet } : {}) }),
				configs: configs({}),
				rows,
				fields: ["LineColor"],
			})("LineColor")
		expect(label("region")).toBe(true)
		expect(label(null)).toBe(false)
		const AREA_X = { connectionRole: "layer" as const, measureAxis: "y" as const, mark: "area" as const }
		const point = (facet: string | null) =>
			findNotInEffect({
				canvas: AREA_X,
				encodings: encodings({ x: "week", shape: "LineColor", ...(facet ? { facet } : {}) }),
				configs: configs({}),
				rows,
				flowEnds: null,
			}).shelf
		expect(point("region")).toEqual({})
		expect(Object.keys(point(null))).toEqual(["shape"])
	})
})
