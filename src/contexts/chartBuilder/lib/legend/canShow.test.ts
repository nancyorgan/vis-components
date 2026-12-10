import { describe, expect, it } from "vitest"

import { seriesFieldOf, slotVaryByFilter } from "./canShow"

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
