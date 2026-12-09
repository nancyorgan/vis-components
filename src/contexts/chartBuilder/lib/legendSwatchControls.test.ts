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
		expect(isMarkSection(["color:intervalFill"])).toBe(true)
		expect(isMarkSection(["hue", "thickness:line"])).toBe(false)
		expect(rows(["color:intervalFill"])).toMatchObject({ shape: true, size: true, outlineColor: true, outlineWidth: true })
		for (const stroke of ["color:intervalLine", "thickness:line", "thickness:outline", "color:line", "opacity:rug"] as const)
			expect(rows([stroke]), stroke).toMatchObject({ shape: true, size: true, outlineColor: false, outlineWidth: false })
		expect(rows(["thickness:line"]).shapeOptions).toBe("all")
		// "Aa" only for the labels' color.
		expect(rows(["label:color"]).shapeOptions).toBe("withText")
		expect(sectionOutlineWidthAuto(["color:areaPointFill"], false, 3)).toBe(0)
	})

	it("folded into or drawn through a section: they encode what they draw there", () => {
		// A line across the glyph: the dash route — a glyph or a line.
		expect(rows(["hue", "thickness:line"]).shapeOptions).toBe("noRect")
		expect(rows(["hue", "color:intervalLine"]).shapeOptions).toBe("noRect")
		// The marks' outline thickness IS the outline (a Shape glyph keeps its
		// own stroke color); the Outline's look its color.
		expect(rows(["hue", "thickness:outline"])).toMatchObject({ outlineColor: false, outlineWidth: false })
		expect(rows(["shape", "thickness:outline"])).toMatchObject({ outlineColor: true, outlineWidth: false })
		expect(rows(["hue", "opacity:border"])).toMatchObject({ outlineColor: false, outlineWidth: true })
		// A segment IS the swatch.
		expect(rows(["hue", "thickness:segment"])).toMatchObject({ shape: false, size: false, outlineWidth: false })
	})

	it("each starts from its mark's own form", () => {
		expect(naturalSwatchShape(["color:intervalFill", "color:intervalLine"], glyphs)).toBeNull()
		expect(naturalSwatchShape(["color:intervalLine"], glyphs)).toBe("line")
		expect(naturalSwatchShape(["thickness:line"], glyphs)).toBe("line")
		expect(naturalSwatchShape(["thickness:segment"], glyphs)).toBe("line")
		expect(naturalSwatchShape(["thickness:outline"], glyphs)).toBe(3)
		expect(naturalSwatchShape(["thickness:outline"], bars)).toBeNull()
		expect(naturalSwatchShape(["thickness:outline", "thickness:line"], glyphs)).toBe(3)
		expect(naturalSwatchShape(["color:areaPointFill"], glyphs)).toBe(3)
		expect(naturalSwatchShape(["color:polygonFill"], glyphs)).toBeNull()
		expect(naturalSwatchShape(["opacity:rug"], glyphs)).toBe("line")
		expect(naturalSwatchShape(["label:color"], glyphs)).toBe("text")
	})

	it("resolves the user's pick, else the mark's form — never the theme's shape", () => {
		expect(resolveMarkSwatchShape({}, "thickness:line", ["thickness:line"], glyphs)).toBe("line")
		expect(resolveMarkSwatchShape({ swatchShapes: { "thickness:line": 1 } }, "thickness:line", ["thickness:line"], glyphs)).toBe(1)
		expect(resolveMarkSwatchShape({ swatchShapes: { "thickness:line": "rect" } }, "thickness:line", ["thickness:line"], glyphs)).toBeNull()
		// "Aa" only where offered.
		expect(resolveMarkSwatchShape({ swatchShapes: { "thickness:line": "text" } }, "thickness:line", ["thickness:line"], glyphs)).toBe("line")
		expect(
			resolveMarkSwatchShape({ swatchShapes: { "label:color": "line" } }, "label:color", ["label:color"], glyphs)
		).toBe("line")
	})
})

describe("an area chart's Line borders the Color swatch", () => {
	it("a line through the swatch: glyphs only; an area chart's border: any shape", () => {
		expect(legendSwatchControls(["hue", "color:line"]).shapeOptions).toBe("noRect")
		expect(legendSwatchControls(["hue", "color:line"], { areaEdge: true }).shapeOptions).toBe("all")
	})

	it("the border starts at the line's thickness", () => {
		expect(sectionOutlineWidthAuto(["hue", "color:line"], false, 1, 2)).toBe(2)
		// No Line in the section: the theme's, as before.
		expect(sectionOutlineWidthAuto(["hue"], false, 1, 2)).toBeNull()
	})

	it("the line's thickness varying by the section's variable: each border at its level's, no one width row", () => {
		expect(legendSwatchControls(["hue", "color:line", "thickness:line"], { areaEdge: true }).outlineWidth).toBe(false)
		expect(legendSwatchControls(["hue", "color:line"], { areaEdge: true }).outlineWidth).toBe(true)
	})

	it("the Line's color is the border, so the swatch outline color row goes", () => {
		expect(legendSwatchControls(["hue", "color:line"], { areaEdge: true }).outlineColor).toBe(false)
		expect(legendSwatchControls(["hue"], { areaEdge: true }).outlineColor).toBe(true)
	})
})
