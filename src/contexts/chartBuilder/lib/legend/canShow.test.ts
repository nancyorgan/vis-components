import { describe, expect, it } from "vitest"

import { flowRibbonShaded, seriesFieldOf, shelfNotInEffect, slotVaryByFilter } from "./canShow"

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

describe("decision 12: a Vary by the chart can't draw isn't offered", () => {
	it("a line's color offers only variables that stay the same along each line", () => {
		const ok = slotVaryByFilter({ slot: "line", canvas: LINE, encodings: enc(null, "region"), rows: ROWS, fields: FIELDS })
		expect(FIELDS.filter((f) => ok(f))).toEqual(["region", "country"])
		// A pick already stored stays listed.
		expect(ok("sex", "sex")).toBe(true)
	})

	it("an area's points go by its layers: Color, else Connection", () => {
		expect(seriesFieldOf(AREA, enc("region", "country"))).toBe("region")
		expect(seriesFieldOf(AREA, enc(null, "country"))).toBe("country")
		const ok = slotVaryByFilter({ slot: "areaPointFill", canvas: AREA, encodings: enc("region", null), rows: ROWS, fields: FIELDS })
		expect(ok("sex")).toBe(false)
		expect(ok("country")).toBe(true)
	})

	it("leaves every other slot, and a chart with no series, alone", () => {
		expect(slotVaryByFilter({ slot: "stem", canvas: LINE, encodings: enc(null, "region"), rows: ROWS, fields: FIELDS })("sex")).toBe(true)
		expect(slotVaryByFilter({ slot: "line", canvas: LINE, encodings: enc(null, null), rows: ROWS, fields: FIELDS })("sex")).toBe(true)
	})
})

describe("the shelf: a variable the chart can't show is not in effect", () => {
	const chord = { flowGeometry: "ring" as const }
	const sankey = { flowGeometry: "columns" as const }
	const ends = { sourceField: "grp", targetField: "sex" }

	it("Saturation or Brightness on a flow reaches only a variable that names nodes", () => {
		expect(shelfNotInEffect({ channel: "saturation", field: "region", canvas: sankey, flowEnds: ends })).toEqual({
			nodeFields: ["grp", "sex"],
		})
		expect(shelfNotInEffect({ channel: "brightness", field: "region", canvas: chord, flowEnds: ends })).not.toBeNull()
		expect(shelfNotInEffect({ channel: "saturation", field: "grp", canvas: sankey, flowEnds: ends })).toBeNull()
		expect(shelfNotInEffect({ channel: "saturation", field: "sex", canvas: sankey, flowEnds: ends })).toBeNull()
	})

	it("is in effect on any other chart, on any other channel, and with nothing mapped", () => {
		expect(shelfNotInEffect({ channel: "saturation", field: "region", canvas: {}, flowEnds: null })).toBeNull()
		expect(shelfNotInEffect({ channel: "hue", field: "region", canvas: chord, flowEnds: ends })).toBeNull()
		expect(shelfNotInEffect({ channel: "saturation", field: null, canvas: chord, flowEnds: ends })).toBeNull()
	})

	it("a ribbon takes its source node's shading: a sankey's by the source column, a chord's by either", () => {
		expect(flowRibbonShaded({ field: "grp", canvas: sankey, flowEnds: ends })).toBe(true)
		expect(flowRibbonShaded({ field: "sex", canvas: sankey, flowEnds: ends })).toBe(false)
		expect(flowRibbonShaded({ field: "sex", canvas: chord, flowEnds: ends })).toBe(true)
		expect(flowRibbonShaded({ field: "region", canvas: chord, flowEnds: ends })).toBe(false)
	})
})
