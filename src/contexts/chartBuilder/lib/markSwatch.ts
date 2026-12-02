/** The swatch a MARK legend draws — an interval's, a thickness's, a part's
 *  (`MarkSwatchChannel`) — as data: the layers of the mark as it looks for
 *  one level (a body, the lines across it, a rug's tick, a point glyph,
 *  "Aa" for the labels), what `MarkSwatch` renders.
 *
 *  Every mark legend takes the ordinary swatch settings (Legend panel →
 *  its swatch subsection): its form starts from the mark's own
 *  (`naturalSwatchShape`), and once the user picks another one the swatch
 *  is RESHAPED (`reshapeMarkSwatch`) — the level's fill fills the new
 *  shape, and its stroke (a line's color, dash and thickness; an outline's)
 *  draws it: a line in that stroke, a rectangle or a glyph outlined in it,
 *  "Aa" in the fill's color. A thickness therefore shows as the width of a
 *  line, or of the outline around a rectangle or a glyph. The swatch size
 *  scales every form (5 = the historical look). Strokes draw at their true
 *  width: the box grows to fit them. Pure. */

import type { ResolvedGlyph } from "./customGlyphs"
import type { SwatchForm } from "./labelsConfig"
import type { PatternDefSpec } from "./patternDefs"
import { lineSwatchStrokeWidth } from "./swatchBox"

/** A stroke as a swatch draws it. `gap`: a dash's gap color, drawn under
 *  the dashed stroke (null = the gaps stay empty). */
export type MarkStroke = {
	stroke: string
	opacity: number
	width: number
	dash: string | null
	cap?: "round" | "butt"
	gap?: string | null
}

/** What one swatch draws, by layer (each optional). */
export type MarkSwatchSpec = {
	/** A body (a polygon, a band, a violin / box, an interval's body, the
	 *  density fill; bars' rectangles under an Outline): fill and, for an
	 *  outline, stroke. */
	body?: {
		fill: string
		fillOpacity: number
		stroke?: string
		strokeWidth?: number
		strokeOpacity?: number
		dash?: string | null
		gap?: string | null
		/** A pattern tiled over the fill, and the document-unique id its tile
		 *  takes. */
		pattern?: { def: PatternDefSpec; id: string }
	}
	/** Lines across the swatch (the Line, a Stem, the Regression line, the
	 *  density curve's outline, an interval's line) — several stack. */
	lines?: MarkStroke[]
	/** A rug's tick. */
	tick?: { stroke: string; opacity: number }
	/** A point glyph (its fill; an outline's stroke). */
	glyph?: {
		idx: number
		glyph: ResolvedGlyph
		r: number
		fill: string
		fillOpacity: number
		stroke?: string
		strokeWidth?: number
		strokeOpacity?: number
		dash?: string | null
		pattern?: { def: PatternDefSpec; id: string }
	}
	/** The data labels' text color: "Aa". */
	text?: { color: string; opacity?: number }
	/** The swatch size (radius-like px; 5 = the historical look): scales the
	 *  body, the box and the text. Absent = 5. */
	size?: number
}

/** A mark legend section's swatch settings as they render (Legend.tsx
 *  resolves them like any section's): the form (`resolveMarkSwatchShape`),
 *  the mark's own form (`naturalSwatchShape` — while they are equal the
 *  swatch draws the mark as it is), the size, and the user's outline where
 *  the section's controls offer one (null = none). */
export type MarkSwatchSettings = {
	form: SwatchForm
	natural: SwatchForm
	size: number
	outline: { color: string; width: number } | null
}

const BASE_W = 24
const BASE_H = 16
const BODY_W = 18
const BODY_H = 12

/** The factor the swatch size scales a mark swatch by. */
export const markSwatchScale = (spec: Pick<MarkSwatchSpec, "size">): number => (spec.size ?? 5) / 5

/** The body's rectangle (px) at the swatch's size. */
export const markBodySize = (spec: Pick<MarkSwatchSpec, "size">): { w: number; h: number } => {
	const s = markSwatchScale(spec)
	return { w: Math.round(BODY_W * s), h: Math.round(BODY_H * s) }
}

/** The box a mark swatch draws in: the historical 24 × 16 scaled by its
 *  size, grown for a big glyph, a thick outline or a thick line — a line
 *  stays at least 20 px longer than it is thick, so it still reads as a
 *  line — and for stacked lines. */
export const markSwatchSize = (spec: MarkSwatchSpec): { w: number; h: number } => {
	const s = markSwatchScale(spec)
	const lines = spec.lines ?? []
	const lineW = lines.reduce((m, l) => Math.max(m, l.width), 0)
	const glyphD = spec.glyph ? Math.ceil(spec.glyph.r * 2 + (spec.glyph.strokeWidth ?? 1) + 2) : 0
	const body = markBodySize(spec)
	const bodyStroke = spec.body?.stroke ? (spec.body.strokeWidth ?? 1) : 0
	const stack = lines.length > 1 ? lines.length * (lineW + 3) : lineW + 4
	return {
		w: Math.ceil(
			Math.max(BASE_W * s, glyphD + 8, body.w + bodyStroke + 4, lines.length > 0 ? lineW + 20 : 0)
		),
		h: Math.ceil(Math.max(BASE_H * s, glyphD, stack, body.h + bodyStroke + 2)),
	}
}

type Fill = { fill: string; fillOpacity: number; pattern?: { def: PatternDefSpec; id: string } }

/** The level's FILL: its body's, else its glyph's, else its text color. */
const fillOf = (spec: MarkSwatchSpec): Fill | null => {
	if (spec.body && spec.body.fill !== "none")
		return { fill: spec.body.fill, fillOpacity: spec.body.fillOpacity, pattern: spec.body.pattern }
	if (spec.glyph && spec.glyph.fill !== "none")
		return { fill: spec.glyph.fill, fillOpacity: spec.glyph.fillOpacity, pattern: spec.glyph.pattern }
	if (spec.text) return { fill: spec.text.color, fillOpacity: spec.text.opacity ?? 1 }
	return null
}

/** The level's STROKE: its body's or glyph's outline, else — with no body
 *  or glyph for a line to run through — its line or tick. */
const strokeOf = (spec: MarkSwatchSpec): MarkStroke | null => {
	if (spec.body?.stroke)
		return {
			stroke: spec.body.stroke,
			opacity: spec.body.strokeOpacity ?? 1,
			width: spec.body.strokeWidth ?? 1,
			dash: spec.body.dash ?? null,
			gap: spec.body.gap ?? null,
		}
	if (spec.glyph?.stroke)
		return {
			stroke: spec.glyph.stroke,
			opacity: spec.glyph.strokeOpacity ?? 1,
			width: spec.glyph.strokeWidth ?? 1,
			dash: spec.glyph.dash ?? null,
		}
	if (spec.body || spec.glyph) return null
	const line = spec.lines?.[0]
	if (line) return line
	if (spec.tick) return { stroke: spec.tick.stroke, opacity: spec.tick.opacity, width: 1.5, dash: null }
	return null
}

/** Lines that run THROUGH a body or a glyph (a line chart's Line across
 *  its points): they stay across whatever shape is picked. */
const throughLines = (spec: MarkSwatchSpec): MarkStroke[] =>
	spec.body || spec.glyph ? (spec.lines ?? []) : []

/** The swatch redrawn in `form` (see the header): the fill fills it and the
 *  stroke draws it. `glyphOf` resolves a palette index to the chart's glyph
 *  (custom glyphs included). */
export const reshapeMarkSwatch = (
	spec: MarkSwatchSpec,
	form: SwatchForm,
	glyphOf: (idx: number) => ResolvedGlyph
): MarkSwatchSpec => {
	const fill = fillOf(spec)
	const stroke = strokeOf(spec)
	const through = throughLines(spec)
	const size = spec.size ?? 5
	const out: MarkSwatchSpec = { size }
	if (form === "text") {
		const color = fill?.fill ?? stroke?.stroke
		if (color) out.text = { color, opacity: fill?.fillOpacity ?? stroke?.opacity ?? 1 }
		return out
	}
	if (form === "line") {
		if (through.length > 0) out.lines = through
		else if (stroke) out.lines = [stroke]
		else if (fill)
			out.lines = [
				{ stroke: fill.fill, opacity: fill.fillOpacity, width: lineSwatchStrokeWidth(size), dash: null, cap: "round" },
			]
		return out
	}
	const outline = stroke
		? {
				stroke: stroke.stroke,
				strokeWidth: stroke.width,
				strokeOpacity: stroke.opacity,
				dash: stroke.dash,
			}
		: {}
	if (form === null)
		out.body = {
			fill: fill?.fill ?? "none",
			fillOpacity: fill?.fillOpacity ?? 0,
			...(fill?.pattern ? { pattern: fill.pattern } : {}),
			...outline,
			...(stroke?.gap ? { gap: stroke.gap } : {}),
		}
	else
		out.glyph = {
			idx: form,
			glyph: glyphOf(form),
			r: size,
			fill: fill?.fill ?? "none",
			fillOpacity: fill?.fillOpacity ?? 0,
			...(fill?.pattern ? { pattern: fill.pattern } : {}),
			...outline,
		}
	if (through.length > 0) out.lines = through
	return out
}

/** The user's swatch outline (Outline color / thickness), around a mark
 *  swatch that draws no stroke of its own: its body's or its glyph's edge.
 *  A width of 0 (the default) adds nothing. */
export const withSwatchOutline = (
	spec: MarkSwatchSpec,
	outline: { color: string; width: number } | null | undefined
): MarkSwatchSpec => {
	if (!outline || !(outline.width > 0)) return spec
	if (spec.body && !spec.body.stroke)
		return { ...spec, body: { ...spec.body, stroke: outline.color, strokeWidth: outline.width } }
	if (spec.glyph && !spec.glyph.stroke)
		return { ...spec, glyph: { ...spec.glyph, stroke: outline.color, strokeWidth: outline.width } }
	return spec
}
