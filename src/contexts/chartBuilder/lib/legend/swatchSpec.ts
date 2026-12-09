/** ONE SWATCH COMPOSITION (rebuild stage 4): a legend's swatch for one
 *  level, as the chart draws its marks — every element the legend decodes,
 *  arranged as the chart arranges them, each painted by the rules below.
 *  One renderer draws it (`LegendSwatch`), one function measures it
 *  (`swatchSpecSize`).
 *
 *  WHICH ELEMENTS (rules 1 and 6): every element with a shown entry in this
 *  legend, plus a carrier where a varying property needs one (an outline's
 *  fill, a ring's point). An element with no shown entry here, and not a
 *  carrier, is left out: a hidden part leaves the swatch.
 *
 *  HOW EACH PROPERTY PAINTS (rule 7):
 *  - decoded by this legend → the level's look;
 *  - one look on the chart → the chart's own (blue points give blue Size
 *    dots; a Saturation legend shades the chart's fill);
 *  - a variable this legend doesn't show → one neutral (the theme's swatch
 *    color for a fill, the legend's dark stroke for a stroke).
 *
 *  THE ARRANGEMENT (one table, every chart):
 *  - point + line: the point on the line;
 *  - an area's or a polygon's body + line (+ point): the line along the
 *    body's top edge, the point on it;
 *  - a density's fill + its outline: as body + line;
 *  - any other patch + line: the line across the middle;
 *  - a fill + its own outline: the outline strokes the fill's shape;
 *  - a violin's or box's body + point: the point on the body;
 *  - a glyph + its stem: the stem runs down from the glyph;
 *  - a flow's node + its ribbon: the node a narrow bar, the ribbon a
 *    translucent band flowing out of it;
 *  - a rug's tick, the labels' "Aa": beside the mark where the mark varies
 *    here too; alone, centered, where it doesn't (Nancy, 2026-12-09).
 *
 *  Pure. */

import type { ResolvedGlyph } from "../customGlyphs"
import type { PatternDefSpec } from "../patternDefs"
import type { DrawnModel } from "./drawnModel"
import type { Level } from "./levels"
import { STROKE_PARTS, type Looks, type Row } from "./looks"
import type { ModelPart } from "./partTags"
import type { PlannedLegend } from "./plan"
import type { Property } from "./sources"

/** A stroke drawn around a patch or a glyph: its own part. */
export type SwatchStroke = { part: ModelPart; color: string; width: number; opacity: number }

export type SwatchLayer =
	| {
			kind: "patch"
			part: ModelPart
			fill: string
			fillOpacity: number
			pattern?: { def: PatternDefSpec; id: string }
			stroke?: SwatchStroke
			/** A flow's node and the ribbon flowing out of it: the node a narrow
			 *  bar at the left, the ribbon a band from it, as the chart draws
			 *  them. */
			flow?: "node" | "ribbon"
	  }
	| {
			kind: "line"
			part: ModelPart
			stroke: string
			opacity: number
			width: number
			dash: string | null
			/** Along the patch's top edge, across the middle, or down from the
			 *  glyph (a stem). */
			place: "top" | "middle" | "stem"
			/** A segment's own length (px) and angle (radians), where Length or
			 *  Angle varies it: drawn centered, at that length and turn. */
			length?: number
			angle?: number
	  }
	| {
			kind: "glyph"
			part: ModelPart
			idx: number
			glyph: ResolvedGlyph
			r: number
			fill: string
			fillOpacity: number
			pattern?: { def: PatternDefSpec; id: string }
			stroke?: SwatchStroke
	  }
	| { kind: "tick"; part: ModelPart; stroke: string; opacity: number }
	| { kind: "text"; part: ModelPart; color: string; opacity: number }

export type LegendSwatchSpec = {
	layers: SwatchLayer[]
	/** The swatch size (radius-like px; 5 = the historical look). */
	size: number
}

/** The patches, in the order they draw (back to front). */
const PATCH_PARTS: readonly ModelPart[] = [
	"regressionBand",
	"densityFill",
	"body",
	"ribbon",
	"markFill",
	"violinFill",
	"intervalFill",
]
/** Bodies a line runs along the top of. */
const EDGED: ReadonlySet<ModelPart> = new Set(["body", "densityFill"])
const LINE_PARTS: readonly ModelPart[] = [
	"line",
	"densityOutline",
	"regressionLine",
	"intervalLine",
	"segment",
	"stem",
]
/** A fill's own outline: drawn as its stroke. */
const OUTLINE_OF: Partial<Record<ModelPart, ModelPart>> = {
	markOutline: "markFill",
	pointOutline: "pointFill",
	violinOutline: "violinFill",
}

export type ComposeArgs = {
	legend: PlannedLegend
	level: Level
	/** The level's stand-in row (`levelRow`). */
	row: Row
	model: DrawnModel
	looks: Looks
	/** The neutral paints (rule 7's third row). */
	neutral: { fill: string; stroke: string }
	/** The swatch size, and a point's radius where Size doesn't vary it. */
	size: number
	glyphOf: (idx: number) => ResolvedGlyph
	/** A document-unique id for a pattern tile. */
	patternId: (def: PatternDefSpec) => string
	/** Parts the chart draws at no mark of this level (a flow's ribbon from
	 *  a node that only receives): left out of this level's swatch, with the
	 *  rest kept where it would sit. */
	omit?: ReadonlySet<ModelPart>
}

/** The elements a legend's swatch draws: those it decodes, and their
 *  carriers. */
export const swatchParts = (legend: PlannedLegend, model: DrawnModel): ModelPart[] => {
	const drawn = new Set(model.elements.map((e) => e.part))
	const parts = new Set<ModelPart>(legend.entries.flatMap((e) => e.targets.map((t) => t.part)))
	// A ring needs its point, an outline its fill.
	for (const [outline, fill] of Object.entries(OUTLINE_OF) as [ModelPart, ModelPart][])
		if (parts.has(outline) && drawn.has(fill)) parts.add(fill)
	return model.elements.map((e) => e.part).filter((p) => parts.has(p))
}

export const composeSwatch = (args: ComposeArgs): LegendSwatchSpec => {
	const { legend, row, model, looks, neutral, size, glyphOf, patternId } = args
	const shown = new Set(legend.entries.flatMap((e) => e.targets.map((t) => `${t.part}:${t.property}`)))
	const propOf = (part: ModelPart, property: Property) =>
		model.elements.find((e) => e.part === part)?.properties.find((p) => p.property === property)
	/** The row a property reads: the level's where this legend decodes it,
	 *  an empty one (the chart's own look) where it doesn't vary, none
	 *  (neutral) where it shows a variable this legend doesn't. */
	const rowFor = (part: ModelPart, property: Property): Row | null => {
		if (shown.has(`${part}:${property}`)) return row
		const p = propOf(part, property)
		return !p || p.resolved.kind === "constant" ? {} : null
	}
	// A Saturation or Brightness legend whose color shows another legend's
	// variable shades the neutral (Nancy, 2026-12-09): Saturation then shows
	// nothing on gray — Brightness is the one that reads there.
	const colorOf = (part: ModelPart): string =>
		looks.color(
			part,
			{
				color: rowFor(part, "color"),
				saturation: rowFor(part, "saturation"),
				brightness: rowFor(part, "brightness"),
			},
			STROKE_PARTS.has(part) ? neutral.stroke : neutral.fill
		)
	const opacityOf = (part: ModelPart): number => looks.opacity(part, rowFor(part, "opacity") ?? {})
	const patternOf = (part: ModelPart, bg: string) => {
		const r = rowFor(part, "pattern")
		if (!r || !shown.has(`${part}:pattern`)) return undefined
		// The ink pairs with the fill's color before it is shaded.
		const inkKey = looks.color(
			part,
			{ color: rowFor(part, "color"), saturation: null, brightness: null },
			neutral.fill
		)
		const def = looks.pattern(part, r, bg, inkKey)
		return def ? { def, id: patternId(def) } : undefined
	}
	const strokeOf = (outline: ModelPart): SwatchStroke => ({
		part: outline,
		color: colorOf(outline),
		width: looks.width(outline, rowFor(outline, "thickness") ?? {}) ?? 1,
		opacity: opacityOf(outline),
	})

	const all = swatchParts(legend, model)
	const parts = args.omit ? all.filter((p) => !args.omit?.has(p)) : all
	const has = (p: ModelPart) => parts.includes(p)
	const layers: SwatchLayer[] = []

	// A flow's legend draws node + ribbon; a node that sends nothing keeps
	// the node's narrow place.
	const flow = has("markFill") && all.includes("ribbon")
	for (const part of PATCH_PARTS) {
		if (!has(part)) continue
		const fill = colorOf(part)
		const outline = (Object.entries(OUTLINE_OF) as [ModelPart, ModelPart][]).find(([o, f]) => f === part && has(o))?.[0]
		const pattern = patternOf(part, fill)
		layers.push({
			kind: "patch",
			part,
			fill,
			fillOpacity: opacityOf(part),
			...(pattern ? { pattern } : {}),
			...(outline ? { stroke: strokeOf(outline) } : {}),
			...(flow && (part === "markFill" || part === "ribbon") ? { flow: part === "markFill" ? ("node" as const) : ("ribbon" as const) } : {}),
		})
	}
	// An outline with no fill of its own drawn: the outline alone.
	if (has("markOutline") && !has("markFill"))
		layers.push({ kind: "patch", part: "markOutline", fill: "none", fillOpacity: 0, stroke: strokeOf("markOutline") })

	const edged = parts.some((p) => EDGED.has(p))
	for (const part of LINE_PARTS) {
		if (!has(part)) continue
		const length = shown.has(`${part}:length`) ? looks.length(row) : null
		const angle = shown.has(`${part}:angle`) ? looks.angle(row) : null
		layers.push({
			...(length !== null ? { length } : {}),
			...(angle !== null ? { angle } : {}),
			kind: "line",
			part,
			stroke: colorOf(part),
			opacity: opacityOf(part),
			width: looks.width(part, rowFor(part, "thickness") ?? {}) ?? 2,
			dash: shown.has(`${part}:dash`) ? looks.dash(part, row) : null,
			place: part === "stem" ? "stem" : edged && (part === "line" || part === "densityOutline") ? "top" : "middle",
		})
	}

	if (has("pointFill") || has("pointOutline")) {
		const shapeRow = rowFor("pointFill", "shape")
		const idx = looks.glyph(shapeRow && shown.has("pointFill:shape") ? shapeRow : {})
		const sizeRow = shown.has("pointFill:size") ? row : null
		const fill = has("pointFill") ? colorOf("pointFill") : "none"
		const pattern = has("pointFill") ? patternOf("pointFill", fill) : undefined
		layers.push({
			kind: "glyph",
			part: has("pointFill") ? "pointFill" : "pointOutline",
			idx,
			glyph: glyphOf(idx),
			r: (sizeRow ? looks.radius(sizeRow) : null) ?? size,
			fill,
			fillOpacity: has("pointFill") ? opacityOf("pointFill") : 0,
			...(pattern ? { pattern } : {}),
			...(has("pointOutline") ? { stroke: strokeOf("pointOutline") } : {}),
		})
	}
	if (has("rug")) layers.push({ kind: "tick", part: "rug", stroke: colorOf("rug"), opacity: opacityOf("rug") })
	if (has("label")) layers.push({ kind: "text", part: "label", color: colorOf("label"), opacity: 1 })
	return { layers, size }
}

// ---------------------------------------------------------------------------
// Geometry: one size function, read by the renderer and the box's estimate.

const BASE_W = 24
const BASE_H = 16
const BODY_W = 18
const BODY_H = 12
/** How far a top-edge line runs past the body's ends. */
export const EDGE_OVERHANG = 2
/** A turned segment's length where Length doesn't vary it. */
export const SEGMENT_LENGTH = 16
/** How long a stem runs below its glyph. */
export const STEM_LENGTH = 8
/** The room beside the mark for a rug's tick or the labels' "Aa". */
const TICK_W = 8
const TEXT_W = 22

export type SwatchGeometry = {
	w: number
	h: number
	/** The mark's run: lines span it; a tick and "Aa" sit past it. */
	markW: number
	/** The patch's rectangle. */
	body: { x: number; y: number; w: number; h: number }
	/** Where the glyph sits. */
	glyphAt: { x: number; y: number }
	/** A "middle" line's y; a "top" line's is `body.y`. */
	midY: number
	/** A tick or "Aa" with no mark: drawn centered. */
	alone?: boolean
}

/** The swatch's box and where each layer sits in it. */
export const swatchGeometry = (spec: LegendSwatchSpec): SwatchGeometry => {
	const s = spec.size / 5
	const lines = spec.layers.filter((l) => l.kind === "line")
	const patch = spec.layers.find((l) => l.kind === "patch")
	const glyph = spec.layers.find((l) => l.kind === "glyph")
	const tick = spec.layers.some((l) => l.kind === "tick")
	const text = spec.layers.some((l) => l.kind === "text")
	const topLine = patch !== undefined && lines.some((l) => l.place === "top")
	const stem = glyph !== undefined && lines.some((l) => l.place === "stem")
	const lineW = lines.reduce((m, l) => Math.max(m, l.width), 0)
	// A segment drawn at its own length and turn needs room for it.
	const segLen = lines.reduce(
		(m, l) => (l.length !== undefined || l.angle !== undefined ? Math.max(m, l.length ?? SEGMENT_LENGTH) : m),
		0
	)
	const turned = lines.some((l) => l.angle !== undefined)
	const stroke = (l: SwatchLayer | undefined) =>
		l && (l.kind === "patch" || l.kind === "glyph") && l.stroke ? l.stroke.width : 0
	const glyphR = glyph ? glyph.r + stroke(glyph) / 2 + 1 : 0
	// A rug's tick or the labels' "Aa" with no mark beside it: alone,
	// centered in a box of its own.
	const alone = (tick || text) && !patch && !glyph && lines.length === 0
	const bodyW = Math.round(BODY_W * s)
	const bodyH = Math.round(BODY_H * s)
	const markW = Math.ceil(
		Math.max(
			BASE_W * s,
			glyphR * 2 + 8,
			patch ? bodyW + stroke(patch) + 4 + 2 * EDGE_OVERHANG : 0,
			lines.length > 0 ? lineW + 20 : 0,
			segLen + lineW + 4
		)
	)
	const markH = Math.ceil(
		Math.max(
			BASE_H * s,
			glyphR * 2 + (stem ? STEM_LENGTH : 0),
			lineW + 4,
			turned ? segLen + lineW + 4 : 0,
			patch ? bodyH + stroke(patch) + 2 + (topLine ? Math.max(glyphR, lineW / 2) : 0) : 0
		)
	)
	const cx = markW / 2
	const cy = markH / 2
	// With a line along its top, the body sits low so the line's point fits
	// above it.
	const bodyY = topLine ? markH - bodyH - stroke(patch) / 2 - 1 : cy - bodyH / 2
	const glyphY = topLine ? bodyY : stem ? glyphR : cy
	if (alone) {
		const w = Math.ceil(text ? TEXT_W : BASE_W * s)
		return { w, h: markH, markW: 0, body: { x: 0, y: 0, w: 0, h: 0 }, glyphAt: { x: w / 2, y: cy }, midY: cy, alone: true }
	}
	return {
		w: markW + (tick ? TICK_W : 0) + (text ? TEXT_W : 0),
		h: markH,
		markW,
		body: { x: cx - bodyW / 2, y: bodyY, w: bodyW, h: bodyH },
		glyphAt: { x: cx, y: glyphY },
		midY: cy,
	}
}

/** The swatch's box: what the legend's width estimate reads. */
export const swatchSpecSize = (spec: LegendSwatchSpec): { w: number; h: number } => {
	const g = swatchGeometry(spec)
	return { w: g.w, h: g.h }
}
