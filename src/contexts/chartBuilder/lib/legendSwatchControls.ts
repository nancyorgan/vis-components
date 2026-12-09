/** The one rule for which swatch controls a legend section offers.
 *
 *  A legend section is every channel the renderer folds into one swatch list
 *  (channels sharing a field, with "Combine legends with same variables" on).
 *  Each visual property of the swatch is either ENCODED by one of those
 *  channels — the swatch must show the mapping, so the panel offers no
 *  control — or free, and then the user picks it:
 *
 *    Shape          encoded by Shape; Length swatches are line segments
 *                   (no glyph to reshape). Where the swatch must be a glyph
 *                   the rectangle drops out: Size / Angle glyphs take
 *                   glyphs only; Outline-color glyphs and line-chart dash
 *                   swatches take glyphs or a line.
 *    Size           encoded by Size (area); Length segments size themselves.
 *    Fill           encoded by Color (Saturation / Brightness / Opacity only
 *                   modulate it). Without Color, a Pattern member makes the
 *                   tiles the fill (Background + Pattern color); an Outline
 *                   color section without Color or Shape draws hollow glyphs
 *                   (the stroke IS the key); otherwise a Swatch color.
 *    Outline color  encoded by Outline color.
 *    Outline width  always free (glyph / rectangle swatches).
 *
 *  Channels on OTHER fields never add or remove a section's controls, and
 *  Saturation / Brightness / Opacity / Pattern never touch the shape, size or
 *  outline rows. Renderers honor every control this offers.
 *
 *  MARK legends (`MarkSwatchChannel`: the intervals' parts, a thickness, a
 *  part's look) are members too, by how their mark draws in a swatch
 *  (`markMemberForm`). A section of their own takes every control the
 *  same way: its shape and size are free, starting from the mark's own form
 *  (`naturalSwatchShape` — a line for a stroke, a body for a fill, the
 *  marks' glyph for a point or a glyph's outline, "Aa" for the labels); its
 *  outline is free unless a member IS a stroke (a line, an outline, a
 *  thickness), whose stroke then outlines any shape picked. Folded into, or
 *  drawn through, another section, they encode what they draw there: a
 *  line drawn through the glyph (the dash route — a glyph or a line, no
 *  rectangle), the marks' outline thickness (the outline's width and
 *  color), the Outline's look (its color), a segment (the swatch IS the
 *  segment: no shape, size or outline). */

import {
	isMarkSwatchChannel,
	legendSwatchOutlineWidth,
	legendSwatchShape,
	resolveLegendSwatchShape,
	type LegendConfig,
	type LegendSwatchShape,
	type MarkSwatchChannel,
	type SwatchForm,
	type SwatchShapeChannel,
} from "./labelsConfig"
import type { Theme } from "./types"
import { entryParts, isLineLook, isOwnOutlineLook } from "./legend/entryKeys"

/** A section member: any legend channel that can fold into a swatch list,
 *  plus the rug color slot (its slot palette colors the fill) and the mark
 *  legends' keys. */
export type SwatchMember =
	| "hue"
	| "outlineHue"
	| "saturation"
	| "brightness"
	| "pattern"
	| "opacity"
	| "shape"
	| "length"
	| "angle"
	| "area"
	| "rug"
	| MarkSwatchChannel

/** How a mark legend's member draws in its swatch: a LINE across it (a
 *  line, a stem, a regression line, a density curve's outline, the
 *  Interval line), a SEGMENT, a rug's TICK, a BODY (a polygon, a band, a
 *  violin / box, an interval's body) or its OUTLINE, a POINT glyph or its
 *  outline, the marks' own OUTLINE (a glyph on a chart of glyphs, else a
 *  rectangle), or TEXT for the labels. */
export type MarkSwatchForm =
	| "line"
	| "segment"
	| "tick"
	| "body"
	| "bodyOutline"
	| "point"
	| "pointOutline"
	| "markOutline"
	| "text"

/** The target a part's look styles, as the form its swatch draws it in. */
const TARGET_FORM: Record<string, MarkSwatchForm> = {
	line: "line",
	stem: "line",
	regressionStroke: "line",
	densityCurveStroke: "line",
	intervalLine: "line",
	polygonFill: "body",
	regressionCiFill: "body",
	violinFill: "body",
	densityCurveFill: "body",
	intervalFill: "body",
	violinStroke: "bodyOutline",
	areaPointFill: "point",
	comboPointFill: "point",
	geoPointFill: "point",
	areaPointOutline: "pointOutline",
	geoPointStroke: "pointOutline",
	border: "markOutline",
	outline: "markOutline",
	rug: "tick",
}

const THICKNESS_FORM: Record<string, MarkSwatchForm> = {
	outline: "markOutline",
	segment: "segment",
	line: "line",
	intervalLine: "line",
}

/** How a part's "Vary by" draws in its swatch: by what it varies — a
 *  thickness its stroke, a pattern a body, a dash a line, the labels'
 *  color "Aa" — and on which target. */
export const markMemberForm = (key: MarkSwatchChannel): MarkSwatchForm => {
	const p = entryParts(key)
	if (!p) return "body"
	if (p.kind === "label") return "text"
	if (p.kind === "thickness") return THICKNESS_FORM[p.target] ?? "line"
	if (p.kind === "pattern") return "body"
	if (p.kind === "dash") return "line"
	return TARGET_FORM[p.target] ?? "body"
}

const STROKE_FORMS: ReadonlySet<MarkSwatchForm> = new Set([
	"line",
	"segment",
	"tick",
	"bodyOutline",
	"pointOutline",
	"markOutline",
])

/** The forms of a section's mark members. */
const markForms = (members: ReadonlyArray<SwatchMember>): MarkSwatchForm[] =>
	members.filter(isMarkSwatchChannel).map(markMemberForm)

/** A section of a mark legend's own (its lead is a mark key — no channel
 *  encoding leads it). */
export const isMarkSection = (members: ReadonlyArray<SwatchMember>): boolean =>
	members.length > 0 && members.every(isMarkSwatchChannel)

export type SwatchFillControl = "encoded" | "pattern" | "hollow" | "color"

/** Which swatch shapes the picker offers (see the rule above): "withText"
 *  is every shape plus "Aa", for the data labels' color legend. */
export type SwatchShapeOptions = "all" | "glyphs" | "noRect" | "withText"

/** Context outside the section's members that changes what a swatch draws. */
export type SwatchContext = {
	/** Line-chart context: a Pattern member draws the dash overlay through a
	 *  point glyph. */
	connection?: boolean
	/** An area chart: its Line is the layers' edge, drawn as the swatch's
	 *  BORDER (any shape, the rectangle included), in the Line's color. */
	areaEdge?: boolean
	/** An Outline-color swatch may be a rectangle outlined in its color (a
	 *  bar's, a cell's); absent = glyphs or a line only, the rule charts
	 *  saved before 2026-12 keep (`LegendConfig.swatchStart`). */
	outlineRect?: boolean
	/** The section is a mark legend's own (an interval's, a thickness's, a
	 *  part's), whatever else its members hold — an area chart's points
	 *  section counts Shape and Size among them (`PartSection.pointShapes`
	 *  / `pointSizes`). Absent = every member is a mark legend's key. */
	mark?: boolean
}

export type SwatchControls = {
	shape: boolean
	shapeOptions: SwatchShapeOptions
	size: boolean
	fill: SwatchFillControl
	outlineColor: boolean
	outlineWidth: boolean
}

export const legendSwatchControls = (
	members: ReadonlyArray<SwatchMember>,
	ctx: SwatchContext = {}
): SwatchControls => {
	const has = (c: SwatchMember) => members.includes(c)
	const forms = markForms(members)
	// A mark legend's own section: its mark's form is where every control
	// starts; a stroke member's stroke outlines whatever shape is picked.
	// Shape / Size styling its points encode their glyph / size.
	if (ctx.mark ?? isMarkSection(members)) {
		const stroke = forms.some((f) => STROKE_FORMS.has(f))
		return {
			shape: !has("shape"),
			shapeOptions: forms.includes("text") ? "withText" : "all",
			size: !has("area"),
			fill: "encoded",
			outlineColor: !stroke,
			outlineWidth: !stroke,
		}
	}
	// Folded into another section: a segment IS the swatch (like Length); a
	// line drawn through the glyph takes the dash route (a glyph or a line).
	const lines = has("length") || forms.includes("segment")
	// An area chart's Line borders the swatch instead (`ctx.areaEdge`).
	const lineThrough = forms.includes("line") && !ctx.areaEdge
	const lineBorder = forms.includes("line") && !!ctx.areaEdge
	return {
		shape: !has("shape") && !lines,
		shapeOptions: isGlyphSection(members)
			? "glyphs"
			: (has("outlineHue") && !has("shape") && !ctx.outlineRect) ||
				  (ctx.connection && has("pattern")) ||
				  lineThrough
				? "noRect"
				: "all",
		size: !has("area") && !lines,
		// The points' own fill drawn through a Shape section's glyphs fills
		// them, as Color does.
		fill:
			has("hue") || has("rug") || forms.includes("point")
				? "encoded"
				: has("pattern")
					? "pattern"
					: has("outlineHue") && !has("shape")
						? "hollow"
						: "color",
		// The marks' outline thickness draws the outline (its width, in the
		// marks' outline color — a Shape glyph keeps its own stroke color);
		// the Outline's look its color.
		outlineColor:
			!has("outlineHue") &&
			!lines &&
			!(has("thickness:outline") && !has("shape")) &&
			!members.some(isOwnOutlineLook) &&
			!lineBorder,
		// The line's thickness varying by the section's variable draws each
		// border at its level's (an area chart): no one width to set.
		outlineWidth: !lines && !has("thickness:outline") && !(lineBorder && has("thickness:line")),
	}
}

/** The form a mark legend's swatch starts from — its mark's own form, the
 *  value its swatch-shape setting holds while unset: the marks' glyph for a
 *  point, a point's outline or (on a chart of glyphs) the marks' outline;
 *  a rectangle for a body, a body's outline or another mark's outline; "Aa"
 *  for the labels alone; else a line (a line, a segment, a rug's tick). A
 *  line drawn with a glyph (a line chart's Line and points) starts from the
 *  glyph, the line through it. */
export const naturalSwatchShape = (
	members: ReadonlyArray<SwatchMember>,
	opts: { glyphMarks: boolean; marksShape: number }
): SwatchForm => {
	const forms = markForms(members)
	if (
		forms.includes("point") ||
		forms.includes("pointOutline") ||
		(forms.includes("markOutline") && opts.glyphMarks)
	)
		return opts.marksShape
	if (forms.includes("body") || forms.includes("bodyOutline") || forms.includes("markOutline")) return null
	if (forms.length > 0 && forms.every((f) => f === "text")) return "text"
	return "line"
}

/** The form a mark legend's swatches draw with: the visual's choice (the
 *  rectangle spelled "rect"), else its mark's own form
 *  (`naturalSwatchShape`) — never the theme's swatch shape, which is for
 *  swatches that stand in for a color. "Aa" only where the picker offers
 *  it. */
export const resolveMarkSwatchShape = (
	cfg: Pick<LegendConfig, "swatchShapes" | "hueLegendSwatchShape">,
	key: SwatchShapeChannel,
	members: ReadonlyArray<SwatchMember>,
	opts: { glyphMarks: boolean; marksShape: number }
): SwatchForm => {
	const natural = naturalSwatchShape(members, opts)
	const choice = legendSwatchShape(cfg, key)
	if (choice === null) return natural
	if (choice === "rect") return null
	if (choice === "text" && legendSwatchControls(members).shapeOptions !== "withText") return natural
	return choice
}

/** A section whose swatches are mark-like GLYPHS sized / rotated by the data
 *  (Size or Angle folded in, no Length): the glyph defaults to the marks'
 *  own shape, not the theme's swatch rectangle. */
export const isGlyphSection = (members: ReadonlyArray<SwatchMember>): boolean =>
	(members.includes("area") || members.includes("angle")) &&
	!members.includes("length")

/** Outline width a section starts from when the visual sets none: an
 *  Outline-color section must draw its encoded stroke (1px, the glyph's
 *  historical width); a quantitative glyph section mirrors the marks'
 *  outline width; an area chart's Color section bordered by its Line
 *  (`areaEdgeWidth`: the line's thickness, `partLineWidth` — its base
 *  thickness where it varies) starts at the line's; everything else
 *  follows the theme (`null`). */
export const sectionOutlineWidthAuto = (
	members: ReadonlyArray<SwatchMember>,
	quantitative: boolean,
	marksOutlineWidth: number | null | undefined,
	areaEdgeWidth: number | null = null
): number | null => {
	if (areaEdgeWidth !== null && members.some(isLineLook)) return areaEdgeWidth
	if (members.includes("outlineHue")) return 1
	if (quantitative && isGlyphSection(members)) return marksOutlineWidth ?? 1
	// A mark legend draws its mark as it is, unoutlined, whatever the
	// theme's swatch outline says; an outline is the user's to add.
	if (isMarkSection(members)) return 0
	return null
}

/** Swatch shape a section renders with — what the picker highlights, so it
 *  is always a shape the picker offers (legendSwatchControls' shapeOptions):
 *    glyphs  the visual's explicit glyph, else the marks' own shape (a
 *            rectangle / line can't carry a size or rotation; the theme's
 *            rectangle default doesn't apply);
 *    noRect  the visual's / theme's choice, with the rectangle standing in
 *            for the glyph those swatches draw instead — the marks' shape
 *            for Outline-color glyphs, the circle behind a dash line;
 *    all     the visual's / theme's choice as is. */
export const resolveSectionSwatchShape = (
	cfg: Pick<LegendConfig, "swatchShapes" | "hueLegendSwatchShape">,
	theme: Pick<Theme, "legendSwatchShape">,
	key: SwatchShapeChannel,
	members: ReadonlyArray<SwatchMember>,
	marksShape: number,
	ctx: SwatchContext = {}
): LegendSwatchShape => {
	const options = legendSwatchControls(members, ctx).shapeOptions
	if (options === "glyphs") {
		const choice = legendSwatchShape(cfg, key)
		return typeof choice === "number" ? choice : marksShape
	}
	const resolved = resolveLegendSwatchShape(cfg, theme, key)
	if (options === "noRect" && resolved === null)
		return members.includes("outlineHue") ? marksShape : 0
	return resolved
}

/** Outline width a section renders with: the visual's value, else the
 *  section's auto width (`sectionOutlineWidthAuto`), else the theme's. */
export const resolveSectionOutlineWidth = (
	cfg: Pick<LegendConfig, "swatchOutlineWidths" | "swatchOutlineWidth">,
	theme: Pick<Theme, "legendSwatchOutlineWidth">,
	key: SwatchShapeChannel,
	auto: number | null
): number => legendSwatchOutlineWidth(cfg, key) ?? auto ?? theme.legendSwatchOutlineWidth
