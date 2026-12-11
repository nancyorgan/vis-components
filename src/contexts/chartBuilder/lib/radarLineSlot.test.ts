import { describe, expect, it } from "vitest"

import { radarSeriesShading, seriesColors } from "./radarLineSlot"
import { modulateColor } from "./scales"

const NONE = { saturation: { field: null }, brightness: { field: null } }
const ROWS = [
	{ grp: "A", sex: "F", band: "lo" },
	{ grp: "A", sex: "M", band: "lo" },
	{ grp: "B", sex: "F", band: "hi" },
	{ grp: "B", sex: "M", band: "hi" },
]

describe("radarSeriesShading", () => {
	it("a shading that stays the same along each series reaches the outline; one that changes along it doesn't", () => {
		const reach = radarSeriesShading({
			seriesField: "grp",
			encodings: { saturation: { field: "band" }, brightness: { field: "sex" } },
			rows: ROWS,
		})
		expect(reach).toEqual({ saturation: true, brightness: false })
	})

	it("a series counts once per facet panel: a shading the same along each panel's series reaches it", () => {
		// Series "A" in two panels, its shading naming the panel.
		const rows = [
			{ panel: "p", grp: "A", tone: "p" },
			{ panel: "p", grp: "A", tone: "p" },
			{ panel: "q", grp: "A", tone: "q" },
		]
		const shading = { saturation: { field: "tone" }, brightness: { field: null } }
		expect(radarSeriesShading({ seriesField: "grp", encodings: { ...shading, facet: { field: "panel" } }, rows }).saturation).toBe(true)
		expect(radarSeriesShading({ seriesField: "grp", encodings: shading, rows }).saturation).toBe(false)
	})

	it("no shading, or no series, reaches everything", () => {
		expect(radarSeriesShading({ seriesField: "grp", encodings: NONE, rows: ROWS })).toEqual({ saturation: true, brightness: true })
		expect(
			radarSeriesShading({ seriesField: null, encodings: { ...NONE, saturation: { field: "sex" } }, rows: ROWS })
		).toEqual({ saturation: true, brightness: true })
	})

	it("a shading by a derived variable is taken to change along a series", () => {
		const reach = radarSeriesShading({
			seriesField: "grp",
			encodings: { ...NONE, saturation: { field: null, measureSource: "count" } as never },
			rows: ROWS,
		})
		expect(reach.saturation).toBe(false)
	})
})

describe("seriesColors", () => {
	const aes = { fill: modulateColor("#ef476f", 0.2, 0.8), preModulationHue: "#ef476f", satUnit: 0.2, briUnit: 0.8 }

	it("keeps the point's colors when every shading reaches the series", () => {
		expect(seriesColors(aes, { saturation: true, brightness: true })).toBe(aes)
	})

	it("drops the shading that doesn't reach it, and keeps the one that does", () => {
		expect(seriesColors(aes, { saturation: false, brightness: false })).toMatchObject({
			fill: "#ef476f",
			satUnit: null,
			briUnit: null,
		})
		expect(seriesColors(aes, { saturation: false, brightness: true })).toMatchObject({
			fill: modulateColor("#ef476f", null, 0.8),
			satUnit: null,
			briUnit: 0.8,
		})
	})
})
