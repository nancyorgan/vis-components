/** THE legend swatch resolver: for one DRAWN legend section, every swatch
 *  property — the form (shape), its size, the swatch color, the outline's
 *  thickness and color — as the legend draws it, the default it draws
 *  while nothing is stored, whether a value is stored, and whether the
 *  Legend panel offers a row for it. `Legend.tsx` feeds each section's
 *  swatch props from it (`draw`) and the panel's Swatch entries read the
 *  same record, so the two can't disagree.
 *
 *  A swatch is a small copy of what the chart draws for its level. Each
 *  property is either ENCODED (it differs by level — `legendSwatchControls`
 *  — never offered, and a stored value is ignored) or FREE (the same for
 *  every level — offered). A row is offered only while its effect shows:
 *  where the section draws discrete swatches, where the renderer honors it
 *  for that section, the outline only while the form can carry one (not a
 *  line, not "Aa") and its color only while its thickness is above 0.
 *
 *  A layered chart's legend (`CombinedSection.layer`: an area chart's, one
 *  per variable) draws the layer: its rows set the PATCH — its form, size,
 *  fill where no channel encodes it, and its edge's thickness (the Line,
 *  whose color is the chart's). The point on top is the chart's: its fill,
 *  ring, glyph and size are never a legend setting.
 *
 *  STORAGE: every property lives in a per-key map keyed by the section's
 *  lead key (`sectionSwatchKey`): `swatchShapes`, `swatchSizes`,
 *  `swatchColors`, `swatchOutlineColors`, `swatchOutlineWidths`. `null` in
 *  a map = the section's default, even where a legacy field would show
 *  through. The LEGACY fields are read here only, as the fallback of an
 *  absent entry, so saved charts keep their look:
 *    hueLegendSwatchShape / hueLegendSwatchSize  the Color legend's;
 *    auxLegendSwatchShape / …Stroke / …StrokeWidth  Size / Angle / Length-led
 *      legends' shape and outline;
 *    auxLegendSwatchColor  the swatch color of legends with Size, Angle,
 *      Length, Opacity, Saturation or Brightness and no Color, and every
 *      legend's neutral color;
 *    shapeLegendFillColor / …StrokeColor / …StrokeWidth  legends whose
 *      glyphs are the Shape channel's (the fill also any combined legend
 *      with no Color, as it always drew);
 *    swatchOutlineColor / swatchOutlineWidth  every other legend's outline;
 *    swatchSizes.shape  the glyph size of a legend Shape joins (but leads not).
 *  Pure. */

import { DEFAULT_FILL, DEFAULT_SHAPE, DEFAULT_SHAPE_CONFIG, type ChannelConfigs } from "./channelConfig"
import type { ChartModeDef } from "./chartModes/types"
import {
	resolveLegendNeutralStroke,
	resolveRampLegendStyle,
	type LegendConfig,
	type LegendSwatchShape,
	type LegendSwatchShapeChoice,
	type SwatchForm,
	type SwatchShapeChannel,
} from "./labelsConfig"
import {
	sectionFoldedKeys,
	sectionNeutralPaints,
	sectionSwatchKey,
	sectionSwatchMembers,
	sectionThroughKeys,
	type SectionInfo,
} from "./legendSections"
import {
	isGlyphSection,
	legendSwatchControls,
	naturalSwatchShape,
	sectionOutlineWidthAuto,
	type SwatchControls,
	type SwatchMember,
	type SwatchShapeOptions,
} from "./legendSwatchControls"
import { lineDiffersBy, pointsDifferBy, type DiffersContext } from "./legendDiffers"
import { isLineLook, isOwnOutlineLook } from "./legend/entryKeys"
import { isLayered, type DrawnParts } from "./markParts"
import type { MarkSwatchSettings } from "./markSwatch"
import { partLineWidth } from "./partLegend"
import { resolveSegmentPatternContext, type SegmentPatternContext } from "./segmentPattern"
import type { Encodings, Theme } from "./types"

/** The swatch color a legend with no color encoding has always drawn in
 *  when the theme sets none, and the Size swatch's outline. */
export const DEFAULT_SWATCH_FILL = "#4f8eda"
export const DEFAULT_SWATCH_STROKE = "#ffffff"
/** The Shape legend's neutral glyph fill (a color there would read as an
 *  encoding). */
export const DEFAULT_SHAPE_SWATCH_FILL = "#9ca3af"

/** The legend settings the resolver reads. */
export type SwatchLegendConfig = Pick<
	LegendConfig,
	| "swatchShapes"
	| "swatchSizes"
	| "swatchColors"
	| "swatchOutlineColors"
	| "swatchOutlineWidths"
	| "hueLegendSwatchShape"
	| "hueLegendSwatchSize"
	| "swatchOutlineColor"
	| "swatchOutlineWidth"
	| "auxLegendSwatchColor"
	| "auxLegendSwatchStroke"
	| "auxLegendSwatchShape"
	| "auxLegendSwatchStrokeWidth"
	| "shapeLegendFillColor"
	| "shapeLegendStrokeColor"
	| "shapeLegendStrokeWidth"
	| "gradientLegendStyle"
	| "gradientLegendStyles"
	| "swatchStart"
>

/** The theme defaults the resolver falls back to. */
export type SwatchTheme = Pick<
	Theme,
	| "legendSwatchColor"
	| "legendSwatchStroke"
	| "legendNeutralStroke"
	| "legendSwatchShape"
	| "legendSwatchSize"
	| "legendSwatchOutlineColor"
	| "legendSwatchOutlineWidth"
	| "outlineColor"
>

/** What, outside a section, changes how its swatches draw. */
export type SwatchDrawContext = {
	cfg: SwatchLegendConfig
	theme: SwatchTheme
	/** RENDER configs with the mode's default shape (`swatchConfigs`). */
	configs: ChannelConfigs
	encodings: DiffersContext["encodings"]
	/** The marks are point glyphs (scatter, radar, combo points). */
	glyphMarks: boolean
	/** A line chart's connection: a Pattern member draws the dash overlay. */
	connection: boolean
	/** An area chart: its Line borders the swatches. */
	areaEdge: boolean
	/** A filled radar: the swatch is the series polygon (no dash overlay). */
	polygonPatternFill: boolean
	/** Scatter segments: a Pattern member makes each swatch a segment. */
	segments: boolean
	/** What the chart's own marks are: where a swatch starts (`ChartMark`). */
	chartMark: ChartMark
	/** Points sit on the chart's line (a line chart's, a combo's, an area
	 *  chart's): a legend of that Line starts as the line with its point. */
	pointsOnLine: boolean
}

/** What the chart's own marks are, for the swatches standing in for them:
 *  a LINE (a line chart's, an unfilled radar's outline, scatter segments),
 *  `points` while its points are drawn on it; a POINT with a glyph of its
 *  own (a scatter's, a radar's or a dot map's points); else OTHER (bars, an
 *  area's layers, cells, slices, regions, polygons, nodes, …). */
export type ChartMark = {
	kind: "line" | "point" | "other"
	points: boolean
	/** The line is the chart's connecting Line (a line chart's, a radar's),
	 *  drawn at its thickness — not segments. */
	through?: boolean
	/** Left untouched, that Line takes each series' Color (a radar's). */
	followsColor?: boolean
}

/** The chart's marks, from the mode and the parts it draws (`drawnParts`). */
export const chartMarkOf = (
	modeDef: Pick<ChartModeDef, "canvas">,
	drawn: Pick<DrawnParts, "line" | "points" | "segments">,
	configs: Pick<ChannelConfigs, "connection">
): ChartMark => {
	const { canvas } = modeDef
	if (drawn.segments) return { kind: "line", points: false }
	// A line chart (points joined by a Connection) and an unfilled radar draw
	// their line through the points; a filled radar draws a polygon.
	if (
		drawn.line &&
		canvas.mark === "point" &&
		(canvas.connectionRole === "line" ||
			(canvas.connectionRole === "polygon" && configs.connection?.fillPolygon !== true))
	)
		return {
			kind: "line",
			points: drawn.points,
			through: true,
			followsColor: canvas.connectionRole === "polygon",
		}
	if (canvas.mark === "point" && !drawn.line) return { kind: "point", points: true }
	return { kind: "other", points: false }
}

/** The Default shape draws only on point glyphs: elsewhere a stored pick
 *  (a star chosen back when this was a scatter) must not resurface in the
 *  swatches, which fall back to the circle. */
export const swatchConfigs = (configs: ChannelConfigs, glyphMarks: boolean): ChannelConfigs =>
	glyphMarks ? configs : { ...configs, defaultShape: DEFAULT_SHAPE }

/** Scatter segments (Length / Angle marks, no connection): the pattern
 *  swatches draw as the segments do. Null for every other chart. */
export const legendSegmentSwatch = (
	modeDef: Pick<ChartModeDef, "canvas">,
	encodings: Pick<Encodings, "connection" | "length" | "pattern">,
	configs: ChannelConfigs
): SegmentPatternContext | null =>
	encodings.connection?.field
		? null
		: resolveSegmentPatternContext({
				lengthRole: modeDef.canvas.lengthRole,
				encodings,
				channelConfigs: configs,
				patternMapped: !!encodings.pattern?.field,
			})

/** The context every section of the chart resolves in — one recipe for
 *  the Legend and the Legend panel. `configs` are the RENDER configs. */
export const swatchDrawContext = (args: {
	cfg: SwatchLegendConfig
	theme: SwatchTheme
	configs: ChannelConfigs
	encodings: DiffersContext["encodings"] & Pick<Encodings, "length">
	modeDef: Pick<ChartModeDef, "id" | "canvas" | "legend">
	/** The parts the chart draws (`drawnParts`): its line, its points. */
	drawn: Pick<DrawnParts, "line" | "points" | "segments">
}): SwatchDrawContext => {
	const { cfg, theme, encodings, modeDef, drawn } = args
	const glyphMarks = modeDef.canvas.shapeRole === "glyph"
	const configs = swatchConfigs(args.configs, glyphMarks)
	return {
		cfg,
		theme,
		configs,
		encodings,
		glyphMarks,
		connection: !modeDef.legend.hideConnectionInThisMode && !!encodings.connection?.field,
		areaEdge: isLayered(modeDef),
		polygonPatternFill:
			modeDef.id === "radar" && !!encodings.connection?.field && configs.connection?.fillPolygon === true,
		segments: legendSegmentSwatch(modeDef, encodings, configs) !== null,
		chartMark: chartMarkOf(modeDef, drawn, configs),
		pointsOnLine: drawn.line && drawn.points,
	}
}

/** One swatch property of a section. */
export type SwatchSetting<T> = {
	/** What the legend draws. */
	value: T
	/** What it draws while nothing is stored: the row's default. */
	auto: T
	/** A value is stored — the section's own, or a legacy field's. */
	stored: boolean
	/** A legacy field shows through while the section's own entry is
	 *  absent: a reset stores an explicit `null` instead of dropping it. */
	legacy: boolean
	/** The Legend panel offers a row for it. */
	offered: boolean
}

/** The props `LegendSection` draws a section's swatches from. */
export type SectionSwatchDraw = {
	hueSwatchShape: LegendSwatchShape
	hueSwatchSize: number
	shapeSwatchSize: number
	swatchOutline: { color: string; width: number } | null
	/** The swatch color (no-color fills: Size / Length / Angle / Opacity
	 *  swatches, a combined legend with no Color). */
	auxSwatchColor: string
	/** The outline color of a Size glyph. */
	auxSwatchStroke: string
	themeSwatchColor: string
	/** The Shape channel's glyphs: fill, outline color, outline thickness
	 *  (null = the renderer's own default). */
	legendFillColor: string
	legendStrokeColor: string | null
	legendStrokeWidth: number | null
	/** The Shape channel's glyph outline width as drawn (its stored value,
	 *  else the renderer's default) — for the legend's width estimate. */
	shapeStrokeWidth: number
	/** A line chart's line drawn through each glyph (the dash route). */
	lineThrough: boolean
	/** The chart's line thickness, where its swatches draw its line (a line
	 *  chart's, an unfilled radar's); null = the routes' own width. */
	chartLineWidth: number | null
	/** A mark legend's own section; null for every other. */
	markSwatch: MarkSwatchSettings | null
	/** The neutral color a FILL / a STROKE draws in where no color encoding
	 *  speaks for it (a thickness's, a part's, an interval line's). */
	neutralFill: string
	neutralStroke: string
}

/** Every swatch property of one drawn section. */
export type SectionSwatch = {
	key: SwatchShapeChannel
	members: SwatchMember[]
	controls: SwatchControls
	/** The section draws discrete swatches (not a gradient bar). */
	discrete: boolean
	/** A mark legend's own section (its form starts as its mark's). */
	mark: boolean
	shape: SwatchSetting<SwatchForm> & { options: SwatchShapeOptions; note: "mark" | "theme" }
	size: SwatchSetting<number>
	color: SwatchSetting<string>
	/** Pattern tiles are the fill: the Background / Pattern color rows. */
	pattern: boolean
	outlineWidth: SwatchSetting<number>
	outlineColor: SwatchSetting<string>
	/** Anything offered (the section's Swatch entry has rows). */
	anyOffered: boolean
	/** An offered property holds a stored value. */
	changed: boolean
	draw: SectionSwatchDraw
}

/** Whether a section draws discrete swatches rather than a gradient bar —
 *  the same choices `LegendSection` makes. */
export const sectionDrawsSwatches = (
	s: SectionInfo,
	cfg: Pick<LegendConfig, "gradientLegendStyle" | "gradientLegendStyles">
): boolean => {
	if (s.type !== "quantitative" && s.type !== "temporal") return true
	const bar = (cfg.gradientLegendStyle ?? "bar") === "bar"
	if (s.kind === "slot") return !bar
	if (s.kind === "single") {
		if (s.channel === "hue") return !bar
		if (s.channel === "opacity") return resolveRampLegendStyle(cfg, "opacity", true) !== "bar"
		return true
	}
	if (s.kind === "combined") {
		if (s.channels.length !== 1) return true
		const only = s.channels[0]
		if (only === "hue" || only === "outlineHue") return !bar
		if (only === "saturation" || only === "brightness" || only === "opacity")
			return resolveRampLegendStyle(cfg, only, false) !== "bar"
		return true
	}
	if (s.kind === "part" && s.members.length === 1) {
		const lone = s.members[0]
		if (lone?.kind === "color") return !bar
		if (lone?.kind === "opacity" || lone?.kind === "saturation" || lone?.kind === "brightness")
			return resolveRampLegendStyle(cfg, lone.kind, false) !== "bar"
	}
	return true
}

/** Which renderer draws the section's swatches. */
type Route =
	/** CombinedGroupLegend's composed swatches (a list of levels). */
	| "composed"
	/** CombinedGroupLegend's glyphs sized / rotated by a number. */
	| "glyph"
	/** CombinedGroupLegend's segments, by a number with Length. */
	| "vector"
	/** ColorLegend (a lone measure / derived Color, a slot's colors). */
	| "color"
	| "shape"
	| "area"
	/** Opacity / Length / Angle's own legends: a color only. */
	| "aux"
	| "mark"
	/** No swatch settings. */
	| "none"

const routeOf = (s: SectionInfo): Route => {
	if (s.kind === "interval" || s.kind === "thickness" || s.kind === "part") return "mark"
	if (s.kind === "slot") return "color"
	if (s.kind === "single")
		return s.channel === "hue"
			? "color"
			: s.channel === "shape"
				? "shape"
				: s.channel === "area"
					? "area"
					: s.channel === "opacity" || s.channel === "length" || s.channel === "angle"
						? "aux"
						: "none"
	const quant = s.type === "quantitative" || s.type === "temporal"
	if (quant && s.channels.includes("length")) return "vector"
	if (quant && (s.channels.includes("area") || s.channels.includes("angle"))) return "glyph"
	return "composed"
}

const setting = <T>(
	own: T | null | undefined,
	legacy: T | null | undefined,
	auto: T,
	offered: boolean,
	/** An encoded property ignores a stored value (left from before). */
	ignoreUnoffered = false
): SwatchSetting<T> => {
	const pick = own !== undefined ? own : (legacy ?? null)
	const stored = pick !== null
	return {
		value: stored && (offered || !ignoreUnoffered) ? (pick as T) : auto,
		auto,
		stored,
		legacy: legacy != null,
		offered,
	}
}

/** Every section's swatch in one context, each resolved once: what the
 *  Legend draws with and its width estimate reads
 *  (`PlanLegendSectionsInput.swatchOf`). */
export const sectionSwatchLookup = (ctx: SwatchDrawContext): ((s: SectionInfo) => SectionSwatchDraw) => {
	const cache = new WeakMap<SectionInfo, SectionSwatchDraw>()
	return (s) => {
		const hit = cache.get(s)
		if (hit) return hit
		const draw = resolveSectionSwatch(s, ctx).draw
		cache.set(s, draw)
		return draw
	}
}

/** Resolve one drawn section's swatch (see the header). */
export const resolveSectionSwatch = (s: SectionInfo, ctx: SwatchDrawContext): SectionSwatch => {
	const { cfg, theme, configs } = ctx
	const key = sectionSwatchKey(s)
	const members = sectionSwatchMembers(s)
	// Legends folded in show what the section shows: drawn by its swatches
	// as they are, so they add no control.
	const through = new Set<string>(sectionThroughKeys(s))
	const folded = new Set<string>(sectionFoldedKeys(s).filter((k) => !through.has(k)))
	// A layered chart's legend: its rows set the PATCH — the layer's fill,
	// bordered by the Line (`partLine`: its edge); the point on top is the
	// chart's (its fill, ring, glyph and size never a legend setting).
	const layer = s.kind === "combined" && !!s.layer
	const drawn: SwatchMember[] =
		s.kind === "combined" && s.layer
			? [...s.channels, ...sectionThroughKeys(s), ...(s.layer.edge ? (["color:line"] as const) : [])]
			: members.filter((m) => !folded.has(m))
	const route = routeOf(s)
	const mark = route === "mark"
	// A chart saved before swatches started as the chart's mark keeps the
	// rule it was made under: every swatch from the theme's shape.
	const legacyStart = cfg.swatchStart === "theme"
	const controls = legendSwatchControls(drawn, {
		connection: ctx.connection && !layer,
		// A layer legend's patch is bordered by its Line, as an area's is.
		areaEdge: ctx.areaEdge || layer,
		mark,
		outlineRect: !legacyStart,
	})
	const has = (m: SwatchMember) => drawn.includes(m)
	const quant = s.type === "quantitative" || s.type === "temporal"
	const discrete = route !== "none" && sectionDrawsSwatches(s, cfg)
	const marksShape = configs.defaultShape ?? 0
	const channels: readonly string[] = s.kind === "combined" ? s.channels : s.kind === "single" ? [s.channel] : []
	const hasHue = channels.includes("hue")
	const hasPattern = channels.includes("pattern")
	// The glyphs ARE the Shape channel's (its outline and fill rows).
	const shapeGlyphs = route === "shape" || (route === "composed" && has("shape"))
	const auxLed = key === "area" || key === "angle" || key === "length"
	const auxPainted = key === "opacity" || key === "saturation" || key === "brightness"
	// A Pattern on scatter segments: the swatch IS the segment.
	const segments = route === "composed" && ctx.segments && hasPattern && !ctx.polygonPatternFill
	// A Pattern in a line chart: the dash line across the glyph.
	const dashRoute = route === "composed" && !layer && ctx.connection && hasPattern && !ctx.polygonPatternFill
	const themeFill = theme.legendSwatchColor ?? DEFAULT_SWATCH_FILL
	const themeNeutralStroke = resolveLegendNeutralStroke(theme)
	const auxStrokeDefault = theme.legendSwatchStroke ?? DEFAULT_SWATCH_STROKE
	const marksOutline = configs.shape?.outlineColor ?? theme.outlineColor ?? "#cccccc"

	// --- Shape ---
	// Where a swatch STARTS while the chart stores no shape of its own: a copy
	// of the chart's mark — a line (with its point where points are drawn on
	// it), the marks' glyph — else the theme's swatch shape. A mark legend
	// starts as its mark: a line, a point, "Aa", a body in the theme's shape.
	const shapeOptions: SwatchShapeOptions = route === "area" ? "glyphs" : controls.shapeOptions
	const markForm = mark ? naturalSwatchShape(drawn, { glyphMarks: ctx.glyphMarks, marksShape }) : null
	// What a mark legend draws AS IS (its renderer's own route): its mark's
	// form — the chart's Line colored by a variable, with points drawn on it,
	// as the line with its point. A thickness legend's levels change the
	// line itself: it stays the line.
	// A line chart's points join only where they too differ by level.
	const variable = s.kind === "combined" || s.kind === "single" ? (s.highlightField ?? s.field) : null
	const partField = s.kind === "interval" || s.kind === "thickness" || s.kind === "part" ? s.highlightField : null
	const natural: SwatchForm =
		!legacyStart &&
		markForm === "line" &&
		ctx.pointsOnLine &&
		members.some(isLineLook) &&
		partField !== null &&
		pointsDifferBy(partField, {
			configs,
			encodings: ctx.encodings,
			marks: ctx.areaEdge ? "area" : "marks",
			lineDiffers: true,
		})
			? marksShape
			: markForm
	// Where it STARTS: as is, but for a body, which starts as the theme's
	// swatch shape (its renderer reshapes it there).
	const markStart: SwatchForm = !legacyStart && markForm === null ? theme.legendSwatchShape : natural
	// A variable legend's mark: the chart's, a rug's tick, a density curve's
	// outline.
	const startKind: ChartMark["kind"] = legacyStart
		? "other"
		: s.kind === "slot"
			? s.slotKey === "rug" || s.slotKey === "densityCurveStroke"
				? "line"
				: "other"
			: ctx.chartMark.kind
	const startsWithPoint = startKind === "point" || (startKind === "line" && s.kind !== "slot" && ctx.chartMark.points)
	const formOf = (choice: LegendSwatchShapeChoice): SwatchForm => {
		if (mark) {
			if (choice == null) return markStart
			if (choice === "rect") return null
			if (choice === "text" && shapeOptions !== "withText") return markStart
			return choice
		}
		if (shapeOptions === "glyphs") return typeof choice === "number" ? choice : marksShape
		if (choice == null && startKind !== "other") return startsWithPoint ? marksShape : "line"
		const picked = choice === "rect" ? null : choice == null || choice === "text" ? theme.legendSwatchShape : choice
		if (shapeOptions === "noRect" && picked === null) return has("outlineHue") ? marksShape : 0
		return picked
	}
	const shapeOwn = cfg.swatchShapes?.[key]
	const shapeLegacy: LegendSwatchShapeChoice =
		key === "hue" ? (cfg.hueLegendSwatchShape ?? null) : auxLed ? (cfg.auxLegendSwatchShape ?? null) : null
	// Color's own null still falls through to its legacy glyph (as it always
	// did — writing Color's clears that field instead).
	const shapePick = shapeOwn != null ? shapeOwn : shapeOwn === null && key !== "hue" ? null : shapeLegacy
	const shapeOffered =
		discrete &&
		controls.shape &&
		!segments &&
		(route === "composed" || route === "glyph" || route === "color" || route === "area" || route === "mark")
	const shapeAuto = formOf(null)
	const shape = {
		value: shapeOffered ? formOf(shapePick) : shapeAuto,
		auto: shapeAuto,
		stored: shapePick != null,
		legacy: shapeLegacy != null,
		offered: shapeOffered,
		options: shapeOptions,
		// What the default chip says it is: the mark's own form, or the
		// theme's swatch shape standing in.
		note: (legacyStart
			? mark
				? "mark"
				: "theme"
			: mark
				? markForm === null
					? "theme"
					: "mark"
				: shapeOptions === "glyphs" || startKind !== "other"
					? "mark"
					: "theme") as "mark" | "theme",
	}
	// A line chart's (an unfilled radar's) line: through each glyph its
	// swatches draw, or alone — at the line's own thickness.
	// Only where it differs by level: drawn the same for every level, the
	// line says nothing here (a dumbbell's connector) and the swatch is the
	// glyph alone. A lollipop's stems join where they take Color's colors.
	const lineDiffers =
		variable !== null &&
		lineDiffersBy(variable, {
			configs,
			encodings: ctx.encodings,
			followsColor: ctx.chartMark.followsColor === true,
		})
	const stems = !legacyStart && s.kind === "combined" && s.stems === true
	const lineThrough =
		!legacyStart &&
		route === "composed" &&
		!layer &&
		((stems && (typeof shape.value === "number" || shape.value === "line")) ||
			(startKind === "line" &&
				ctx.chartMark.through === true &&
				(shape.value === "line" || (typeof shape.value === "number" && lineDiffers))))
	const chartLineWidth = stems
		? (partLineWidth("stem", configs) ?? null)
		: !legacyStart && ctx.chartMark.kind === "line" && ctx.chartMark.through === true
			? (partLineWidth("line", configs) ?? null)
			: null

	// --- Size ---
	const sizeOffered =
		discrete &&
		controls.size &&
		!segments &&
		(route === "composed" || route === "color" || route === "shape" || route === "mark")
	const sizeLegacy =
		shapeGlyphs && key !== "shape"
			? (cfg.swatchSizes?.shape ?? null)
			: key === "hue"
				? (cfg.hueLegendSwatchSize ?? null)
				: null
	const size = setting(cfg.swatchSizes?.[key], sizeLegacy, theme.legendSwatchSize, sizeOffered, true)

	// --- Swatch color ---
	const neutral = mark ? sectionNeutralPaints(s, { configs, encodings: ctx.encodings, glyphMarks: ctx.glyphMarks }) : null
	const hostsAux = channels.some(
		(c) => c === "opacity" || c === "saturation" || c === "brightness" || c === "area" || c === "length" || c === "angle"
	)
	const aux = cfg.auxLegendSwatchColor ?? null
	let colorOffered = false
	let colorAuto = themeFill
	let colorLegacy: string | null = null
	switch (route) {
		case "mark":
			colorOffered = !!neutral && (neutral.fill || neutral.stroke)
			// Only strokes paint neutral: the dark legend stroke.
			colorAuto = neutral?.stroke && !neutral.fill ? themeNeutralStroke : themeFill
			colorLegacy = aux
			break
		case "shape":
			colorOffered = controls.fill === "color"
			colorAuto = DEFAULT_SHAPE_SWATCH_FILL
			colorLegacy = cfg.shapeLegendFillColor ?? null
			break
		case "area":
		case "aux":
			colorOffered = true
			colorLegacy = aux
			break
		case "glyph":
			colorOffered = !hasHue
			colorLegacy = (shapeGlyphs ? cfg.shapeLegendFillColor : null) ?? aux
			break
		case "vector":
			colorOffered = !hasHue
			colorLegacy = aux
			break
		case "composed":
			// The fill, or with Pattern tiles filling it, the line chart's dash
			// line drawn in it.
			colorOffered = !segments && (controls.fill === "color" || (controls.fill === "pattern" && dashRoute))
			colorAuto = theme.legendSwatchColor ?? configs.defaultFill ?? DEFAULT_FILL
			colorLegacy = cfg.shapeLegendFillColor ?? (hostsAux ? aux : null)
			break
		default:
			break
	}
	const color = setting(cfg.swatchColors?.[key], colorLegacy, colorAuto, discrete && colorOffered)
	const neutralPick = cfg.swatchColors?.[key] !== undefined ? cfg.swatchColors[key] : aux
	const neutralFill = neutralPick ?? themeFill
	const neutralStroke = neutralPick ?? themeNeutralStroke

	// --- Outline ---
	let widthAuto: number
	let widthLegacy: number | null
	let outlineAuto: string
	let outlineLegacy: string | null
	if (mark) {
		// A mark draws as it is, unoutlined; an outline is the user's to add.
		widthAuto = 0
		widthLegacy = cfg.swatchOutlineWidth ?? null
		outlineAuto = theme.legendSwatchOutlineColor ?? marksOutline
		outlineLegacy = cfg.swatchOutlineColor ?? null
	} else if (shapeGlyphs) {
		// The glyph's own outline — the Outline drawn through it at least 1 px.
		widthAuto = members.some(isOwnOutlineLook) ? Math.max(1, configs.shape?.outlineWidth ?? 1) : 1
		widthLegacy = cfg.shapeLegendStrokeWidth ?? null
		outlineAuto =
			route === "shape" ? themeNeutralStroke : (configs.shape?.outlineColor ?? DEFAULT_SHAPE_CONFIG.outlineColor)
		outlineLegacy = cfg.shapeLegendStrokeColor ?? null
	} else if (auxLed) {
		widthAuto = 1
		widthLegacy = cfg.auxLegendSwatchStrokeWidth ?? null
		outlineAuto = auxStrokeDefault
		outlineLegacy = cfg.auxLegendSwatchStroke ?? null
	} else {
		widthAuto =
			sectionOutlineWidthAuto(
				drawn,
				quant,
				configs.shape?.outlineWidth,
				// An area chart's Line borders the swatch at its thickness.
				ctx.areaEdge || layer ? partLineWidth("line", configs) : null
			) ?? theme.legendSwatchOutlineWidth
		widthLegacy = cfg.swatchOutlineWidth ?? null
		// A swatch standing in for a mark takes the marks' outline; one
		// painted in the swatch color (Opacity / Saturation / Brightness) the
		// theme's swatch outline.
		outlineAuto = theme.legendSwatchOutlineColor ?? (auxPainted ? auxStrokeDefault : marksOutline)
		outlineLegacy =
			cfg.swatchOutlineColor ??
			(auxPainted && theme.legendSwatchOutlineColor == null ? (cfg.auxLegendSwatchStroke ?? null) : null)
	}
	// A line or "Aa" carries no outline.
	const formOutlined = shapeGlyphs || route === "area" || (shape.value !== "line" && shape.value !== "text")
	const outlineHonored = discrete && formOutlined && !segments && route !== "vector" && route !== "aux"
	const outlineWidth = setting(cfg.swatchOutlineWidths?.[key], widthLegacy, widthAuto, controls.outlineWidth && outlineHonored)
	const outlineColor = setting(
		cfg.swatchOutlineColors?.[key],
		outlineLegacy,
		outlineAuto,
		controls.outlineColor && outlineHonored && outlineWidth.value > 0
	)
	const outline = { color: outlineColor.value, width: outlineWidth.value }

	const pattern = discrete && route === "composed" && controls.fill === "pattern"
	const offeredSettings = [shape, size, color, outlineWidth, outlineColor].filter((x) => x.offered)
	return {
		key,
		members,
		controls,
		discrete,
		mark,
		shape,
		size,
		color,
		pattern,
		outlineWidth,
		outlineColor,
		anyOffered: offeredSettings.length > 0 || pattern,
		changed: offeredSettings.some((x) => x.stored),
		draw: {
			hueSwatchShape: shape.value === "text" ? null : shape.value,
			lineThrough,
			chartLineWidth,
			hueSwatchSize: size.value,
			shapeSwatchSize: size.value,
			// The Shape channel's glyphs take their own outline (below);
			// otherwise the outline draws where it has a width, and always
			// around an encoded stroke or a Size / Angle glyph.
			swatchOutline:
				shapeGlyphs || !formOutlined
					? null
					: auxLed || outline.width > 0 || has("outlineHue") || isGlyphSection(drawn)
						? outline
						: null,
			auxSwatchColor: color.value,
			auxSwatchStroke: outlineColor.value,
			themeSwatchColor: color.value,
			legendFillColor: color.value,
			legendStrokeColor: shapeGlyphs ? outlineColor.value : null,
			legendStrokeWidth: shapeGlyphs && outlineWidth.stored ? outlineWidth.value : null,
			shapeStrokeWidth: shapeGlyphs ? outlineWidth.value : 1,
			markSwatch: mark
				? {
						form: shape.value,
						natural,
						size: size.value,
						outline: controls.outlineWidth && outline.width > 0 ? outline : null,
					}
				: null,
			neutralFill,
			neutralStroke,
		},
	}
}
