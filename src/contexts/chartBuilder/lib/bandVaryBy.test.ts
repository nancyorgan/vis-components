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
