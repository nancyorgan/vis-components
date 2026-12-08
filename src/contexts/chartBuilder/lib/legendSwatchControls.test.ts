import { describe, expect, it } from "vitest"
import {
	isGlyphSection,
	isMarkSection,
	legendSwatchControls,
	naturalSwatchShape,
	resolveMarkSwatchShape,
	sectionOutlineWidthAuto,
	type SwatchMember,
} from "./legendSwatchControls"

const rows = (members: SwatchMember[]) => legendSwatchControls(members)

describe("legendSwatchControls — one rule for every legend section", () => {
	it("offers every property no member encodes", () => {
		expect(rows(["hue"])).toEqual({
			shape: true,
			shapeOptions: "all",
			size: true,
			fill: "encoded",
			outlineColor: true,
			outlineWidth: true,
		})
	})

	it("Saturation / Brightness / Opacity / Pattern never touch shape, size or outline", () => {
		const base = rows(["hue"])
		for (const extra of ["saturation", "brightness", "opacity", "pattern"] as const) {
			const r = rows(["hue", extra])
			expect(r.shape).toBe(base.shape)
			expect(r.size).toBe(base.size)
			expect(r.outlineColor).toBe(base.outlineColor)
			expect(r.outlineWidth).toBe(base.outlineWidth)
		}
	})

	it("a Shape member encodes the glyph; without Color the fill is pickable", () => {
		expect(rows(["shape"]).shape).toBe(false)
		expect(rows(["shape"]).fill).toBe("color")
		expect(rows(["hue", "shape"]).fill).toBe("encoded")
	})

	it("Pattern without Color makes the tiles the fill", () => {
		expect(rows(["pattern"]).fill).toBe("pattern")
		expect(rows(["saturation", "pattern"]).fill).toBe("pattern")
		expect(rows(["pattern", "shape"]).fill).toBe("pattern")
		expect(rows(["hue", "pattern", "shape"]).fill).toBe("encoded")
	})

	it("Outline color encodes only the stroke color — width stays pickable", () => {
		const r = rows(["hue", "outlineHue"])
		expect(r.outlineColor).toBe(false)
		expect(r.outlineWidth).toBe(true)
		expect(rows(["outlineHue"]).fill).toBe("hollow")
		expect(rows(["outlineHue", "shape"]).fill).toBe("color")
	})

	it("Size encodes the radius; Length segments take no glyph controls", () => {
		expect(rows(["hue", "area"]).size).toBe(false)
		expect(rows(["hue", "area"]).shape).toBe(true)
		expect(rows(["hue", "length"])).toMatchObject({
			shape: false,
			size: false,
			outlineColor: false,
			outlineWidth: false,
		})
	})

	it("glyph sections and their auto outline widths", () => {
		expect(isGlyphSection(["hue", "area"])).toBe(true)
		expect(isGlyphSection(["hue", "angle"])).toBe(true)
		expect(isGlyphSection(["hue", "angle", "length"])).toBe(false)
		expect(isGlyphSection(["hue"])).toBe(false)
		// Encoded strokes must stay visible on a 0-width theme.
		expect(sectionOutlineWidthAuto(["hue", "outlineHue"], false, 2)).toBe(1)
		// Quantitative glyphs mirror the marks' outline.
		expect(sectionOutlineWidthAuto(["hue", "area"], true, 1.5)).toBe(1.5)
		expect(sectionOutlineWidthAuto(["hue"], false, 1.5)).toBeNull()
	})
})

describe("shape options — the picker only offers what the swatch can draw", () => {
	it("glyph sections take glyphs; outline / dash swatches drop the rectangle", () => {
		expect(legendSwatchControls(["hue", "area"]).shapeOptions).toBe("glyphs")
		expect(legendSwatchControls(["hue", "outlineHue"]).shapeOptions).toBe("noRect")
		expect(legendSwatchControls(["hue", "pattern"]).shapeOptions).toBe("all")
		expect(
			legendSwatchControls(["hue", "pattern"], { connection: true }).shapeOptions
		).toBe("noRect")
		expect(legendSwatchControls(["hue"], { connection: true }).shapeOptions).toBe("all")
	})
})

describe("mark legends (interval, thickness, part) take the same controls", () => {
	const glyphs = { glyphMarks: true, marksShape: 3 }
	const bars = { glyphMarks: false, marksShape: 0 }

	it("a section of their own: shape and size free; the outline free unless a member is a stroke", () => {
		expect(isMarkSection(["intervalFill"])).toBe(true)
		expect(isMarkSection(["hue", "lineWidth"])).toBe(false)
		expect(rows(["intervalFill"])).toMatchObject({ shape: true, size: true, outlineColor: true, outlineWidth: true })
		for (const stroke of ["intervalLine", "lineWidth", "outlineWidth", "partLine", "partRug"] as const)
			expect(rows([stroke]), stroke).toMatchObject({ shape: true, size: true, outlineColor: false, outlineWidth: false })
		expect(rows(["lineWidth"]).shapeOptions).toBe("all")
		// "Aa" only for the labels' color.
		expect(rows(["dataLabelColor"]).shapeOptions).toBe("withText")
		expect(sectionOutlineWidthAuto(["partPointFill"], false, 3)).toBe(0)
	})

	it("folded into or drawn through a section: they encode what they draw there", () => {
		// A line across the glyph: the dash route — a glyph or a line.
		expect(rows(["hue", "lineWidth"]).shapeOptions).toBe("noRect")
		expect(rows(["hue", "intervalLine"]).shapeOptions).toBe("noRect")
		// The marks' outline thickness IS the outline (a Shape glyph keeps its
		// own stroke color); the Outline's look its color.
		expect(rows(["hue", "outlineWidth"])).toMatchObject({ outlineColor: false, outlineWidth: false })
		expect(rows(["shape", "outlineWidth"])).toMatchObject({ outlineColor: true, outlineWidth: false })
		expect(rows(["hue", "partMarkOutline"])).toMatchObject({ outlineColor: false, outlineWidth: true })
		// A segment IS the swatch.
		expect(rows(["hue", "segmentWidth"])).toMatchObject({ shape: false, size: false, outlineWidth: false })
	})

	it("each starts from its mark's own form", () => {
		expect(naturalSwatchShape(["intervalFill", "intervalLine"], glyphs)).toBeNull()
		expect(naturalSwatchShape(["intervalLine"], glyphs)).toBe("line")
		expect(naturalSwatchShape(["lineWidth"], glyphs)).toBe("line")
		expect(naturalSwatchShape(["segmentWidth"], glyphs)).toBe("line")
		expect(naturalSwatchShape(["outlineWidth"], glyphs)).toBe(3)
		expect(naturalSwatchShape(["outlineWidth"], bars)).toBeNull()
		expect(naturalSwatchShape(["outlineWidth", "lineWidth"], glyphs)).toBe(3)
		expect(naturalSwatchShape(["partPointFill"], glyphs)).toBe(3)
		expect(naturalSwatchShape(["partBody"], glyphs)).toBeNull()
		expect(naturalSwatchShape(["partRug"], glyphs)).toBe("line")
		expect(naturalSwatchShape(["dataLabelColor"], glyphs)).toBe("text")
	})

	it("resolves the user's pick, else the mark's form — never the theme's shape", () => {
		expect(resolveMarkSwatchShape({}, "lineWidth", ["lineWidth"], glyphs)).toBe("line")
		expect(resolveMarkSwatchShape({ swatchShapes: { lineWidth: 1 } }, "lineWidth", ["lineWidth"], glyphs)).toBe(1)
		expect(resolveMarkSwatchShape({ swatchShapes: { lineWidth: "rect" } }, "lineWidth", ["lineWidth"], glyphs)).toBeNull()
		// "Aa" only where offered.
		expect(resolveMarkSwatchShape({ swatchShapes: { lineWidth: "text" } }, "lineWidth", ["lineWidth"], glyphs)).toBe("line")
		expect(
			resolveMarkSwatchShape({ swatchShapes: { dataLabelColor: "line" } }, "dataLabelColor", ["dataLabelColor"], glyphs)
		).toBe("line")
	})
})

describe("an area chart's Line borders the Color swatch", () => {
	it("a line through the swatch: glyphs only; an area chart's border: any shape", () => {
		expect(legendSwatchControls(["hue", "partLine"]).shapeOptions).toBe("noRect")
		expect(legendSwatchControls(["hue", "partLine"], { areaEdge: true }).shapeOptions).toBe("all")
	})

	it("the border starts at the line's thickness", () => {
		expect(sectionOutlineWidthAuto(["hue", "partLine"], false, 1, 2)).toBe(2)
		// No Line in the section: the theme's, as before.
		expect(sectionOutlineWidthAuto(["hue"], false, 1, 2)).toBeNull()
	})

	it("the line's thickness varying by the section's variable: each border at its level's, no one width row", () => {
		expect(legendSwatchControls(["hue", "partLine", "lineWidth"], { areaEdge: true }).outlineWidth).toBe(false)
		expect(legendSwatchControls(["hue", "partLine"], { areaEdge: true }).outlineWidth).toBe(true)
	})

	it("the Line's color is the border, so the swatch outline color row goes", () => {
		expect(legendSwatchControls(["hue", "partLine"], { areaEdge: true }).outlineColor).toBe(false)
		expect(legendSwatchControls(["hue"], { areaEdge: true }).outlineColor).toBe(true)
	})
})
