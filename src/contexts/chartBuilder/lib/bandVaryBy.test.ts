import { describe, expect, it } from "vitest"

import { bandDrawnLevels, bandVaryingNote, fieldsConstantPerSeries } from "./bandVaryBy"

/** A band is one shape per series: only a variable with one value per series
 *  can vary it; a pick that changes along the series shows only its first
 *  rows' levels. */

const ROWS = [
	{ region: "N", setting: "Urban", month: "1", service: "Cardio" },
	{ region: "N", setting: "Urban", month: "2", service: "Ortho" },
	{ region: "S", setting: "Rural", month: "1", service: "Neuro" },
	{ region: "S", setting: "Rural", month: "2", service: "Cardio" },
	{ region: "", setting: "x", month: "3", service: "y" },
]

describe("a band's Vary by", () => {
	it("lists the series variable and the variables constant within every series", () => {
		const constant = fieldsConstantPerSeries(ROWS, "region", ["region", "setting", "month", "service"])
		expect([...constant].sort()).toEqual(["region", "setting"])
	})

	it("a pick that changes along the series: the levels the bands draw (their first rows'), with a note", () => {
		expect(bandDrawnLevels(ROWS, "region", "service")).toEqual(["Cardio", "Neuro"])
		expect(bandVaryingNote("service", "region")).toMatch(/service changes along each region line/)
	})
})

describe("each facet panel draws its own bands", () => {
	// A "Total" series in every panel, its color naming the panel.
	const rows = ["N", "S"].flatMap((region) =>
		[1, 2].map((t) => ({ region, series: "Total", tint: region, t: String(t) }))
	)
	it("a variable the same along each panel's series is constant", () => {
		expect(fieldsConstantPerSeries(rows, "series", ["tint"], ["region"]).has("tint")).toBe(true)
		expect(fieldsConstantPerSeries(rows, "series", ["tint"]).has("tint")).toBe(false)
	})
	it("each panel's band draws its own first row's level", () => {
		expect(bandDrawnLevels(rows, "series", "tint", ["region"])).toEqual(["N", "S"])
		expect(bandDrawnLevels(rows, "series", "tint")).toEqual(["N"])
	})
})
