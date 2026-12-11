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
 *    color for a fill, ringed in the theme's swatch stroke; the legend's
 *    neutral stroke for a line).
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

import { glyphExtent, type ResolvedGlyph } from "../customGlyphs"
import { SWATCH_BOX_PAD } from "../swatchBox"
import type { SwatchForm } from "../labelsConfig"
import type { PatternDefSpec } from "../patternDefs"
import type { DrawnModel } from "./drawnModel"
import type { Level } from "./levels"
import { STROKE_PARTS, type Looks, type Row } from "./looks"
import type { ModelPart } from "./partTags"
import type { PlannedLegend } from "./plan"
import type { Property } from "./sources"
import type { SwatchDraw } from "./swatchSettings"

/** A stroke drawn around a patch or a glyph: its own part, or — the
 *  swatch's own outline (a setting) — none. */
/** The paints a legend draws where a color shows another variable (rule
 *  7's third row), all the theme's: `fill`, a fill's (its "Legend swatches"
 *  color); `ring`, that fill's outline (its "Legend swatches" stroke);
 *  `stroke`, a line's (its legend neutral stroke). */
export type NeutralPaints = { fill: string; stroke: string; ring: string }

export type SwatchStroke = { part?: ModelPart; color: string; width: number; opacity: number }

export type SwatchLayer =
	| {
			kind: "patch"
			part: ModelPart
			/** Its fill is the neutral (see the glyph's). */
			neutral?: true
			fill: string
			fillOpacity: number
			pattern?: { def: PatternDefSpec; id: string }
			stroke?: SwatchStroke
			/** A flow's node and the ribbon flowing out of it: the node a narrow
			 *  bar at the left, the ribbon a band from it, as the chart draws
			 *  them. */
			flow?: "node" | "ribbon"
			/** A glyph's level drawn as the rectangle: its size (a point's
			 *  radius; the body scales from the swatch size) where Size varies
			 *  it, its turn (radians) where Angle does. */
			size?: number
			angle?: number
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
			/** Its ends, as the chart's strokes of the part end. */
			cap: "round" | "butt"
			/** "Fill dash gaps": a dashed line drawn over a solid one in this
			 *  color. Absent = the gaps stay empty. */
			gap?: string
	  }
	| {
			kind: "glyph"
			part: ModelPart
			/** Its fill is the neutral: ink for what this legend decodes, the
			 *  chart's color showing another variable (its ring is the theme's
			 *  swatch stroke, `NeutralPaints.ring`). */
			neutral?: true
			idx: number
			glyph: ResolvedGlyph
			r: number
			/** The level's turn (radians) where Angle turns the points: the
			 *  glyph drawn turned, as the chart turns its marks. */
			angle?: number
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
	/** A line's run (px), set by the legend's Line length. */
	lineLength?: number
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
/** THE OUTLINE IS PART OF THE MARK (Nancy's review, 2026-12-10: "points
 *  show white outline but legend has black outline"): the outline the chart
 *  strokes each fill with. A swatch strokes the fill the same way — the
 *  level's outline where this legend decodes it, else the chart's own where
 *  it is one look — so a new mark gets its outline by a row here. */
const FILL_OUTLINE: Partial<Record<ModelPart, ModelPart>> = Object.fromEntries(
	Object.entries(OUTLINE_OF).map(([outline, fill]) => [fill, outline])
)

export type ComposeArgs = {
	legend: PlannedLegend
	level: Level
	/** The level's stand-in row (`levelRow`). */
	row: Row
	model: DrawnModel
	looks: Looks
	/** The neutral paints (rule 7's third row). */
	neutral: NeutralPaints
	/** The swatch size, and a point's radius where Size doesn't vary it. */
	size: number
	glyphOf: (idx: number) => ResolvedGlyph
	/** A document-unique id for a pattern tile. */
	patternId: (def: PatternDefSpec) => string
	/** Parts the chart draws at no mark of this level (a flow's ribbon from
	 *  a node that only receives): left out of this level's swatch, with the
	 *  rest kept where it would sit. */
	omit?: ReadonlySet<ModelPart>
	/** The legend's swatch settings (`resolveLegendSwatch`). */
	settings?: SwatchDraw
}

/** A SWATCH DRAWS WHAT ITS LEGEND DECODES, AS THE CHART DRAWS IT (Nancy's
 *  review, 2026-12-10: "the points should show by default but you can turn
 *  them off"). With a part, the swatch draws what the chart draws ON that
 *  part at the same data point — its riders: a line's points (and an
 *  interval line's, a stem's), an area's or a polygon's edge line, a
 *  density's outline, a regression line on its band — never what the part
 *  sits on (the line under dots, a stem, a connector, a box under its
 *  points) or another layer. A new part joins by a row here. */
const RIDES_ON: Partial<Record<ModelPart, readonly ModelPart[]>> = {
	pointFill: ["line", "intervalLine", "stem"],
	line: ["body"],
	densityOutline: ["densityFill"],
	regressionLine: ["regressionBand"],
}

/** The parts the legend decodes, and the carriers of a decoded outline. */
const decodedParts = (legend: PlannedLegend, model: DrawnModel): Set<ModelPart> => {
	const drawn = new Set(model.elements.map((e) => e.part))
	const parts = new Set<ModelPart>(legend.entries.flatMap((e) => e.targets.map((t) => t.part)))
	// A ring needs its point, an outline its fill.
	for (const [outline, fill] of Object.entries(OUTLINE_OF) as [ModelPart, ModelPart][])
		if (parts.has(outline) && drawn.has(fill)) parts.add(fill)
	return parts
}

/** The riders that join a swatch (`RIDES_ON`): drawn by the chart on a part
 *  the swatch draws, and drawn in ONE look there — every property the chart
 *  gives it one value or one this legend decodes. A rider showing another
 *  legend's variable stays out: the swatch has no honest look for it. */
export const ridersOf = (legend: PlannedLegend, model: DrawnModel): Set<ModelPart> => {
	const decoded = new Set(legend.entries.flatMap((e) => e.targets.map((t) => `${t.part}:${t.property}`)))
	const parts = decodedParts(legend, model)
	const riders = new Set<ModelPart>()
	for (let pass = 0; pass < 3; pass++)
		for (const el of model.elements) {
			const hosts = RIDES_ON[el.part]
			if (!hosts || parts.has(el.part) || !hosts.some((h) => parts.has(h))) continue
			if (!el.properties.every((p) => p.resolved.kind === "constant" || decoded.has(`${el.part}:${p.property}`))) continue
			parts.add(el.part)
			riders.add(el.part)
		}
	return riders
}

/** The elements a legend's swatch draws: those it decodes, their carriers,
 *  and their riders (`ridersOf`), in the chart's order. */
export const swatchParts = (legend: PlannedLegend, model: DrawnModel): ModelPart[] => {
	const parts = decodedParts(legend, model)
	for (const r of ridersOf(legend, model)) parts.add(r)
	return model.elements.map((e) => e.part).filter((p) => parts.has(p))
}

/** The element group a part's settings sit under. */
const SETTING_GROUP: Partial<Record<ModelPart, "patch" | "line" | "point" | "label">> = {
	markFill: "patch",
	ribbon: "patch",
	body: "patch",
	intervalFill: "patch",
	regressionBand: "patch",
	violinFill: "patch",
	densityFill: "patch",
	line: "line",
	stem: "line",
	intervalLine: "line",
	regressionLine: "line",
	densityOutline: "line",
	segment: "line",
	pointFill: "point",
	label: "label",
}
const COLOR_FAMILY: ReadonlySet<Property> = new Set(["color", "opacity", "saturation", "brightness"])

export const composeSwatch = (args: ComposeArgs): LegendSwatchSpec => {
	const { legend, row, model, looks, neutral, glyphOf, patternId } = args
	const set = args.settings ?? {}
	const size = set.patch?.size ?? args.size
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
	/** The swatch color a setting gives a part whose color isn't decoded. */
	const colorSet = (part: ModelPart): string | undefined => {
		if (shown.has(`${part}:color`)) return undefined
		const g = SETTING_GROUP[part]
		return g === "patch" ? set.patch?.color : g === "point" ? set.point?.color : g === "line" ? set.line?.color : g === "label" ? set.label?.color : undefined
	}
	// A Saturation or Brightness legend whose color shows another legend's
	// variable shades the neutral (Nancy, 2026-12-09): Saturation then shows
	// nothing on gray — Brightness is the one that reads there. A swatch
	// color the user set is shaded as the chart's own would be.
	const colorOf = (part: ModelPart): string =>
		looks.color(
			part,
			{
				color: rowFor(part, "color"),
				saturation: rowFor(part, "saturation"),
				brightness: rowFor(part, "brightness"),
			},
			STROKE_PARTS.has(part) ? neutral.stroke : neutral.fill,
			colorSet(part)
		)
	const opacityOf = (part: ModelPart): number => looks.opacity(part, rowFor(part, "opacity") ?? {})
	const patternOf = (part: ModelPart, fill: string) => {
		const r = rowFor(part, "pattern")
		if (!r || !shown.has(`${part}:pattern`)) return undefined
		// Tiles filling a patch no Color colors here: the legend's own
		// Background and ink, where set.
		const own = !shown.has(`${part}:color`) ? set.pattern : undefined
		const bg = own?.bg ?? fill
		// The ink pairs with the fill's color before it is shaded.
		const inkKey = looks.color(
			part,
			{ color: rowFor(part, "color"), saturation: null, brightness: null },
			neutral.fill,
			colorSet(part)
		)
		const found = looks.pattern(part, r, bg, inkKey)
		const def =
			found && own?.ink
				? { ...found, inkColor: own.ink, svgId: `${found.svgId}-ink${own.ink.replace(/[^a-z0-9]/gi, "")}` }
				: found
		return def ? { def, id: patternId(def) } : undefined
	}
	const strokeOf = (outline: ModelPart): SwatchStroke => ({
		part: outline,
		color: colorOf(outline),
		width: looks.width(outline, rowFor(outline, "thickness") ?? {}) ?? 1,
		opacity: opacityOf(outline),
	})
	/** The swatch's own outline (a setting), where it has a width. */
	const ownOutline = (o: { width: number; color: string } | undefined): SwatchStroke | undefined =>
		o && o.width > 0 ? { color: o.color, width: o.width, opacity: 1 } : undefined
	/** How a fill is stroked (`FILL_OUTLINE`): the level's outline where this
	 *  legend decodes it; a setting stored on the swatch; else the chart's
	 *  own where it is one look (none where the chart draws none, or where
	 *  it shows a variable this legend doesn't). A fill drawn in the neutral
	 *  — ink for something this legend decodes, the chart's color showing
	 *  another variable — is ringed in the theme's swatch stroke
	 *  (`neutral.ring`, "Legend swatches" in the theme): never a dark border
	 *  the marks don't have (Nancy, 2026-12-10: "it should be controlled by
	 *  the theme and not automatic"). The theme's swatch fill and stroke are
	 *  chosen as a pair (white on the light theme's gray; the dark theme's
	 *  light ring on its dark fill), so the swatch reads on both. */
	const outlineFor = (fill: ModelPart, stored: { width: number; color: string } | undefined): SwatchStroke | undefined => {
		const o = FILL_OUTLINE[fill]
		if (o && has(o)) return strokeOf(o)
		if (stored !== undefined) return ownOutline(stored)
		if (!o) return undefined
		const chartWidth = drawnOnChart(o) && rowFor(o, "thickness") !== null ? (looks.width(o, {}) ?? 0) : 0
		if (rowFor(fill, "color") === null && colorSet(fill) === undefined)
			return { part: o, color: neutral.ring, width: chartWidth > 0 ? chartWidth : 1, opacity: 1 }
		if (!(chartWidth > 0) || rowFor(o, "color") === null) return undefined
		return { part: o, color: colorOf(o), width: chartWidth, opacity: opacityOf(o) }
	}

	const all = swatchParts(legend, model)
	// A rider switched off in the Swatch settings, and a flow's part this
	// level draws nowhere.
	const parts = all.filter((p) => !args.omit?.has(p) && !set.omit?.includes(p))
	const decodedHere = new Set(legend.entries.flatMap((e) => e.targets.map((t) => t.part)))
	/** A fill drawn only to carry a decoded outline, its color showing
	 *  another variable: hollow (Nancy's review: "the gray fill is not
	 *  necessary"), as the chart has no one fill to show. */
	const hollow = (part: ModelPart): boolean =>
		!decodedHere.has(part) && rowFor(part, "color") === null && colorSet(part) === undefined
	/** A fill drawn in the neutral: ink for what this legend decodes. */
	const inkNeutral = (part: ModelPart): boolean =>
		decodedHere.has(part) && rowFor(part, "color") === null && colorSet(part) === undefined
	const has = (p: ModelPart) => parts.includes(p)
	const drawnOnChart = (p: ModelPart) => model.elements.some((e) => e.part === p)
	let layers: SwatchLayer[] = []

	// A flow's legend draws node + ribbon; a node that sends nothing keeps
	// the node's narrow place.
	const flow = has("markFill") && all.includes("ribbon")
	for (const part of PATCH_PARTS) {
		if (!has(part)) continue
		const fill = hollow(part) ? "none" : colorOf(part)
		const pattern = fill === "none" ? undefined : patternOf(part, fill)
		const stroke = outlineFor(part, set.patch?.outline)
		// A patch Size decodes (a packed circle, a treemap's tile, a flow's
		// band): drawn as a circle at the level's radius, as Size legends
		// always have.
		if (shown.has(`${part}:size`)) {
			const idx = set.point?.shape ?? 0
			layers.push({
				kind: "glyph",
				part,
				...(inkNeutral(part) ? { neutral: true as const } : {}),
				idx,
				glyph: glyphOf(idx),
				r: looks.radius(row) ?? size,
				fill,
				fillOpacity: fill === "none" ? 0 : opacityOf(part),
				...(pattern ? { pattern } : {}),
				...(stroke ? { stroke } : {}),
			})
			continue
		}
		layers.push({
			kind: "patch",
			part,
			...(inkNeutral(part) ? { neutral: true as const } : {}),
			fill,
			fillOpacity: fill === "none" ? 0 : opacityOf(part),
			...(pattern ? { pattern } : {}),
			...(stroke ? { stroke } : {}),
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
		// The dash: the level's where this legend decodes it, the chart's own
		// where one dash draws every mark, none where another legend shows it.
		const dashRow = rowFor(part, "dash")
		const dash = dashRow ? looks.dash(part, dashRow) : null
		// The dash gaps' fill pairs with the line's own color: where that color
		// shows another legend's variable, the gaps stay empty (a paint the
		// swatch has no honest look for is left out).
		const gap =
			dash !== null && rowFor(part, "color") !== null
				? looks.dashGap(
						part,
						row,
						looks.color(part, { color: rowFor(part, "color"), saturation: null, brightness: null }, neutral.stroke, colorSet(part))
					)
				: null
		layers.push({
			...(length !== null ? { length } : {}),
			...(angle !== null ? { angle } : {}),
			kind: "line",
			part,
			stroke: colorOf(part),
			opacity: opacityOf(part),
			width: looks.width(part, rowFor(part, "thickness") ?? {}) ?? 2,
			dash,
			cap: looks.cap(part),
			...(gap !== null ? { gap } : {}),
			place: part === "stem" ? "stem" : edged && (part === "line" || part === "densityOutline") ? "top" : "middle",
		})
	}

	if (has("pointFill") || has("pointOutline")) {
		const shapeRow = rowFor("pointFill", "shape")
		const shapeShown = shown.has("pointFill:shape")
		const idx = shapeShown && shapeRow ? looks.glyph(shapeRow) : (set.point?.shape ?? looks.glyph({}))
		const sizeRow = shown.has("pointFill:size") ? row : null
		const turn = shown.has("pointFill:angle") ? looks.angle(row) : null
		const fill = has("pointFill") && !hollow("pointFill") ? colorOf("pointFill") : "none"
		const pattern = fill !== "none" ? patternOf("pointFill", fill) : undefined
		// The ring: as the chart rings the point (`outlineFor`).
		const ring: SwatchStroke | undefined = has("pointFill")
			? outlineFor("pointFill", set.point?.outline)
			: strokeOf("pointOutline")
		layers.push({
			kind: "glyph",
			part: has("pointFill") ? "pointFill" : "pointOutline",
			...(has("pointFill") && inkNeutral("pointFill") ? { neutral: true as const } : {}),
			idx,
			glyph: glyphOf(idx),
			r: (sizeRow ? looks.radius(sizeRow) : null) ?? set.point?.size ?? size,
			...(turn !== null ? { angle: turn } : {}),
			fill,
			fillOpacity: fill !== "none" ? opacityOf("pointFill") : 0,
			...(pattern ? { pattern } : {}),
			...(ring ? { stroke: ring } : {}),
		})
	}
	if (has("rug")) layers.push({ kind: "tick", part: "rug", stroke: colorOf("rug"), opacity: opacityOf("rug") })
	if (has("label")) layers.push({ kind: "text", part: "label", color: colorOf("label"), opacity: 1 })

	// The old start: what only repeats the lead's color is left out (a line
	// chart's line in Color's colors through a Color legend's swatch).
	const leadIdx = layers.findIndex((l) => l.kind === "patch" || l.kind === "glyph") >= 0
		? layers.findIndex((l) => l.kind === "patch" || l.kind === "glyph")
		: layers.findIndex((l) => l.kind === "line")
	if (set.dropRepeats && leadIdx >= 0) {
		const leadLayer = layers[leadIdx]
		const decodedOn = (part: ModelPart) =>
			legend.entries.flatMap((e) => e.targets.filter((t) => t.part === part).map((t) => `${e.key}|${t.property}`))
		const leadDecoded = new Set(leadLayer ? decodedOn(leadLayer.part) : [])
		layers = layers.filter((l, i) => {
			if (i === leadIdx) return true
			const d = legend.entries.flatMap((e) => e.targets.filter((t) => t.part === l.part).map((t) => ({ key: e.key, property: t.property })))
			const repeats = d.length > 0 && d.every((x) => COLOR_FAMILY.has(x.property) && leadDecoded.has(`${x.key}|${x.property}`))
			return !repeats
		})
	}
	// The lead re-formed: a stored Swatch shape, or the theme's under the
	// old start — the same paint, drawn as that form.
	if (set.leadForm !== undefined) {
		// The lead is what the legend decodes; a rider never leads.
		const riders = ridersOf(legend, model)
		const find = (...kinds: SwatchLayer["kind"][]) => layers.findIndex((l) => kinds.includes(l.kind) && !riders.has(l.part))
		const at = [find("patch", "glyph"), find("line"), find("text", "tick")].find((i) => i >= 0) ?? -1
		const l = layers[at]
		// A line drawn as a shape: what rode on it has nothing to ride.
		if (l?.kind === "line" && typeof set.leadForm === "number")
			layers = layers.filter((x) => !(riders.has(x.part) && x.kind === "glyph"))
		const lAt = l ? layers.indexOf(l) : -1
		// An area's layer or a polygon, and the line along its top.
		const top =
			l?.kind === "patch" && EDGED.has(l.part)
				? layers.find((x): x is Extract<SwatchLayer, { kind: "line" }> => x.kind === "line" && x.place === "top")
				: undefined
		if (l && lAt >= 0 && top && set.leadForm === "line") {
			// Drawn as a line segment: its line as the chart draws it (color,
			// thickness, dash), the patch left out and what rides the line (its
			// point) on it, as a line chart's swatch.
			layers = layers.filter((x) => x !== l).map((x) => (x === top ? { ...top, place: "middle" as const } : x))
		} else if (l && lAt >= 0) {
			const decodes = (property: string) => legend.entries.some((e) => e.targets.some((t) => t.part === l.part && t.property === property))
			const formed = reform(l, set.leadForm, size, glyphOf, set, { sized: decodes("size") })
			// Drawn as a shape: the line along its top becomes the shape's
			// border, at the line's color and thickness.
			if (top && formed.kind === "glyph") {
				// The point that rode the line: left out where it only repeats the
				// shape's paint (as the sketch drew it); kept where it shows
				// something of its own (its glyph, its size, another color), on a
				// shape grown to hold it.
				const point = layers.find(
					(x): x is Extract<SwatchLayer, { kind: "glyph" }> =>
						x.kind === "glyph" && x !== l && (x.part === "pointFill" || x.part === "pointOutline")
				)
				const pointOwn = point !== undefined && !ridingPointRepeats(legend, l.part)
				// Grown by the room the point needs at the theme's swatch size, so
				// it holds the point there and Swatch size still moves it both ways.
				const r = point && pointOwn ? formed.r + Math.max(0, point.r + top.width + 2 - args.size) : formed.r
				layers[lAt] = { ...formed, r, stroke: { part: top.part, color: top.stroke, width: top.width, opacity: top.opacity } }
				layers = layers.filter((x) => !(x.kind === "line" && x.place === "top") && !(x === point && !pointOwn))
			} else layers[lAt] = formed
		}
	}
	return { layers, size, ...(set.line?.length !== undefined ? { lineLength: set.line.length } : {}) }
}

/** The point riding an area's or a polygon's line only repeats what the
 *  patch shows: everything it decodes in this legend is a color, an opacity
 *  or a shading the patch decodes from the same "Vary by" (or one both
 *  follow). Drawn as a shape, the patch then leaves it out, and the
 *  sidebar offers no Point rows (`swatchSettings`). */
export const ridingPointRepeats = (legend: PlannedLegend, patch: ModelPart): boolean => {
	const hostOf = (e: PlannedLegend["entries"][number]) => e.follows ?? e.key
	const patchHost = (property: Property) => {
		const e = legend.entries.find((x) => x.targets.some((t) => t.part === patch && t.property === property))
		return e ? hostOf(e) : null
	}
	for (const e of legend.entries)
		for (const t of e.targets) {
			if (t.part !== "pointFill" && t.part !== "pointOutline") continue
			if (t.part === "pointOutline" || !COLOR_FAMILY.has(t.property)) return false
			if (patchHost(t.property) !== hostOf(e)) return false
		}
	return true
}

/** A layer drawn as another form, in its paint: a rectangle, a glyph, a
 *  line, or "Aa". */
const reform = (
	l: SwatchLayer,
	form: SwatchForm,
	size: number,
	glyphOf: (idx: number) => ResolvedGlyph,
	set: SwatchDraw,
	/** The legend decodes the glyph's size: a rectangle or a segment drawn
	 *  for it scales with the level. */
	opts: { sized: boolean } = { sized: false }
): SwatchLayer => {
	// A glyph's level keeps what it shows in any form (Nancy, 2026-12-10:
	// the rectangle and the line segment are always offered): its turn, and
	// its size where this legend decodes it.
	const turn = l.kind === "glyph" ? l.angle : undefined
	const scaled = l.kind === "glyph" && opts.sized ? l.r : undefined
	// A line drawn as a shape: its stroke is the shape's outline, at the
	// line's own thickness (a thickness legend's levels stay readable).
	const paint =
		l.kind === "patch" || l.kind === "glyph"
			? { color: l.fill, opacity: l.fillOpacity, stroke: l.stroke, pattern: l.pattern }
			: l.kind === "line"
				? {
						color: "none",
						opacity: 0,
						stroke: { part: l.part, color: l.stroke, width: l.width, opacity: l.opacity },
						pattern: undefined,
					}
				: l.kind === "tick"
					? { color: l.stroke, opacity: l.opacity, stroke: undefined, pattern: undefined }
					: { color: l.color, opacity: l.opacity, stroke: undefined, pattern: undefined }
	// A line's own outline setting applies to its patch or glyph form.
	const outline = paint.stroke ?? (set.patch?.outline && set.patch.outline.width > 0 ? { ...set.patch.outline, opacity: 1 } : undefined)
	if (form === null)
		return {
			kind: "patch",
			part: l.part,
			fill: paint.color,
			fillOpacity: paint.opacity,
			...(paint.pattern ? { pattern: paint.pattern } : {}),
			...(outline ? { stroke: outline } : {}),
			...(scaled !== undefined ? { size: scaled } : {}),
			...(turn !== undefined ? { angle: turn } : {}),
		}
	if (typeof form === "number")
		return {
			kind: "glyph",
			part: l.part,
			idx: form,
			glyph: glyphOf(form),
			// A patch's shape at the patch's size (`size` is it); a line's at its own.
			r: l.kind === "glyph" ? l.r : l.kind === "line" ? (set.line?.size ?? size) : l.kind === "patch" ? size : (set.point?.size ?? size),
			...(l.kind === "glyph" && l.angle !== undefined ? { angle: l.angle } : {}),
			fill: paint.color,
			fillOpacity: paint.opacity,
			...(paint.pattern ? { pattern: paint.pattern } : {}),
			...(outline ? { stroke: outline } : {}),
		}
	if (form === "line")
		return l.kind === "line"
			? l
			: {
					kind: "line",
					part: l.part,
					stroke: paint.color,
					opacity: paint.opacity,
					width: 2,
					dash: null,
					cap: "round",
					place: "middle",
					// Sized: its length grows with the level, from the turned
					// segment's at the swatch size.
					...(scaled !== undefined ? { length: (SEGMENT_LENGTH * scaled) / size } : {}),
					// Turned as the glyph turns: upright at 0, clockwise (a
					// segment's angle runs counterclockwise from the right).
					...(turn !== undefined ? { angle: Math.PI / 2 - turn } : {}),
				}
	return {
		kind: "text",
		part: l.part,
		color: l.kind === "line" ? l.stroke : paint.color,
		opacity: l.kind === "line" ? l.opacity : paint.opacity,
	}
}

// ---------------------------------------------------------------------------
// Geometry: one size function, read by the renderer and the box's estimate.

const BASE_W = 24
const BASE_H = 16
const BODY_W = 18
const BODY_H = 12
/** The rectangle's corner radius, as a share of its short side: the legend
 *  and the shape picker's chip draw it the same. */
export const SWATCH_RECT_ROUNDING = 0.25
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
	// The glyph's ink: a star's tips reach well past its radius; turned, a
	// corner can reach √2 times its half-side.
	const glyphR = glyph
		? glyphExtent(glyph.glyph, glyph.r) * (glyph.angle !== undefined ? Math.SQRT2 : 1) + stroke(glyph) / 2 + 1
		: 0
	// A rug's tick or the labels' "Aa" with no mark beside it: alone,
	// centered in a box of its own.
	const alone = (tick || text) && !patch && !glyph && lines.length === 0
	// A rectangle standing for a sized level: at its size.
	const bodyS = patch?.kind === "patch" && patch.size !== undefined ? patch.size / 5 : s
	const bodyW = Math.round(BODY_W * bodyS)
	const bodyH = Math.round(BODY_H * bodyS)
	// Turned, it needs its diagonal's room.
	const bodyTurned = patch?.kind === "patch" && patch.angle !== undefined
	const bodyDiag = bodyTurned ? Math.ceil(Math.hypot(bodyW, bodyH)) : 0
	// A glyph alone (a point, a Shape level) draws in the square main drew
	// it in (`swatchGlyphBox`: (r + 3) × 2, grown only to fit its ink, turned
	// or not); a rectangle alone, at its own size. Main's boxes, so a legend
	// takes the room it always did (Nancy, 2026-12-11: saved charts unchanged).
	// The glyph's square (`swatchGlyphBox`); with a line through it, the line
	// runs 4px past it each side, as main drew a line's point.
	const glyphBox = glyph?.kind === "glyph" ? Math.ceil(2 * Math.max(glyph.r + SWATCH_BOX_PAD, glyphR) - 1e-6) : 0
	const glyphAlone = glyph?.kind === "glyph" && !patch && lines.length === 0
	const patchAlone = patch?.kind === "patch" && !glyph && lines.length === 0
	if (glyphAlone || patchAlone) {
		const side = glyphBox
		const markW = glyphAlone ? side : bodyDiag > 0 ? bodyDiag + stroke(patch) : bodyW + stroke(patch)
		const markH = glyphAlone ? side : bodyDiag > 0 ? bodyDiag + stroke(patch) : bodyH + stroke(patch)
		const cx = markW / 2
		const cy = markH / 2
		return {
			w: markW + (tick ? TICK_W : 0) + (text ? TEXT_W : 0),
			h: markH,
			markW,
			body: { x: cx - bodyW / 2, y: cy - bodyH / 2, w: bodyW, h: bodyH },
			glyphAt: { x: cx, y: cy },
			midY: cy,
		}
	}
	const markW = Math.ceil(
		Math.max(
			BASE_W * s,
			glyphBox + 8,
			patch ? bodyW + stroke(patch) + 4 + 2 * EDGE_OVERHANG : 0,
			bodyDiag > 0 ? bodyDiag + stroke(patch) + 4 : 0,
			lines.length > 0 ? Math.max(lineW + 20, (spec.lineLength ?? 0) + lineW + 2) : 0,
			segLen + lineW + 4
		)
	)
	const markH = Math.ceil(
		Math.max(
			BASE_H * s,
			(patch ? glyphR * 2 : glyphBox) + (stem ? STEM_LENGTH : 0),
			lineW + 4,
			turned ? segLen + lineW + 4 : 0,
			patch ? bodyH + stroke(patch) + 2 + (topLine ? Math.max(glyphR, lineW / 2) : 0) : 0,
			bodyDiag > 0 ? bodyDiag + stroke(patch) + 2 : 0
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
