import { max } from "d3-array"
import { rgb as d3Rgb } from "d3-color"
import {
	DEFAULT_FILL,
	DEFAULT_SHAPE_CONFIG,
	type LineDashPattern,
} from "../../../lib/channelConfig"
import { GlyphMark, resolveGlyph, stripNudge } from "../../../lib/customGlyphs"
import {
	DASH_CYCLE,
	dashArrayFor,
	resolveDashGapColor,
} from "../../../lib/dashPatterns"
import {
	segmentDashArray,
	type SegmentPatternContext,
} from "../../../lib/segmentPattern"
import type { GradientBarStyle, LegendSwatchShape } from "../../../lib/labelsConfig"
import {
	buildLegendFormatter,
	defaultLegendFormatter,
	decorateOpenEndLabel,
	legendDataExtent,
	resolveLegendBreaks,
	resolveLegendChannelConfig,
	resolveLegendDomain,
} from "../../../lib/legendBreaks"
import {
	type GroupChannel,
	orderCategories,
	sampleRampCssStops,
	type ThicknessFold,
} from "../../../lib/legendSections"
import {
	outlineSwatchRadius,
	type ThicknessStroke,
	type ThicknessSwatchPaint,
} from "../../../lib/thicknessLegend"
import type { FieldType } from "../../../lib/types"
import { uniqueValues } from "../../../lib/uniqueFieldValues"
import {
	inkForHueColor,
	inkPaletteForHue,
	patternCategoriesFor,
	resolveDefaultPatternForMark,
	resolveDefaultPatternInk,
	resolvePatternForMark,
	type ThemeInkFallback,
} from "../../../lib/patterns"
import {
	applyAreaScale,
	applyHueScale,
	makeAngleScale,
	makeAreaScale,
	makeBrightnessScale,
	makeHueScale,
	makeLengthScale,
	makeOpacityScale,
	makeSaturationScale,
	makeShapeIndexer,
	modulateColor,
	outlinePaletteForHueType,
} from "../../../lib/scales"
import { polygonPatternView } from "../../../lib/resolveLayerColor"
import { resolveRuleColor } from "../../../lib/textColorRules"
import {
	ComposedSwatch,
	composedSwatchSize,
	DEFAULT_GRADIENT_BAR_STYLE,
	EntryHoverWrap,
	GradientBarRamp,
	renderEntryList,
	swatchColumnWidth,
	SwatchCell,
	type LayerSwatchLook,
} from "./swatches"
import type { ReversibleLegendProps } from "./types"

type CombinedGroupLegendProps = ReversibleLegendProps & {
	channels: ReadonlyArray<GroupChannel>
	/** How the Size channel reads `values` when it differs from `type`
	 * (`CombinedSection.areaType`: Interval ends sizes its categorical
	 * levels by rank). Absent = `type`. */
	areaType?: FieldType
	/** When the section's only group channel is hue and the field is
	 * quantitative, this controls whether the legend renders as a
	 * gradient bar or as five sampled swatches. Mirrors ColorLegend's
	 * behavior — `CombinedGroupLegend` is the renderer that actually
	 * fires for hue-only quantitative encodings (hue is a group channel,
	 * so it always routes through the combined branch). */
	gradientLegendStyle?: "bar" | "swatches"
	/** Resolved gradient-bar display options (length / radius / ticks /
	 * label alignment). Only consulted when the bar branch fires. */
	gradientBarStyle?: GradientBarStyle
	/** Drives the gradient bar's orientation: `vertical` lays the bar
	 * top-to-bottom (hi-on-top) so it visually matches stacked swatches;
	 * `horizontal` lays it left-to-right. Mirrors the swatch flow direction
	 * the legend's parent picks based on its position + orientation
	 * settings. */
	orientation?: "vertical" | "horizontal"
	/** True when a connection encoding is mapped — line chart context.
	 *  Triggers a dash-line overlay on combined swatches so the legend
	 *  reflects both the shape pattern fill and the line dash style. */
	connectionMapped?: boolean
	/** Filled radar: the swatch is the series POLYGON. Pattern tiles come
	 *  from the separate "Polygon fill" state (opt-in per category, or the
	 *  default polygon pattern over every hue swatch) and the line-dash
	 *  overlay is dropped — radar polygons don't dash. */
	polygonPatternFill?: boolean
	/** Scatter line segments (no connection): when pattern shares the
	 *  section, each swatch is a segment at the chart's thickness — the
	 *  tile as its stroke paint (fill mode) or the category's dash (dash
	 *  mode) over the hue color, as the marks draw. Null = the usual
	 *  rectangle / glyph swatches. */
	segmentSwatch?: SegmentPatternContext | null
	/** "bar" draws a lone continuous Saturation / Brightness / Opacity
	 *  section as a gradient bar (Legend.tsx's resolveRampLegendStyle). */
	rampStyle?: "bar" | "swatches" | null
	/** Hue-legend swatch shape (`SHAPE_PALETTE` index). Reshapes the color
	 *  swatches when no per-mark shape encoding is present. `null` /
	 *  undefined keeps the default rectangle. */
	swatchShape?: LegendSwatchShape
	/** Symbol radius (px) for the swatch shape. `null` / undefined → 5. */
	swatchSize?: number | null
	/** Glyph radius (px) for per-category SHAPE-channel glyphs when shape
	 *  shares the combined section (the Legend panel's Shape swatch size,
	 *  `swatchSizes.shape`). Independent of `swatchSize`, which belongs to the
	 *  section's LEAD channel — e.g. hue in a Color · Shape section. `null` /
	 *  undefined = the historical default. */
	shapeSwatchSize?: number | null
	/** Aux-swatch fill/stroke from the Legend "Size" submenu
	 *  (`auxLegendSwatchColor` / `auxLegendSwatchStroke`). Used for the
	 *  area/angle glyphs when the section has NO hue color to inherit —
	 *  mirroring the standalone `AreaLegend`. When hue drives the color the
	 *  glyph keeps the hue scale as a faithful key and these are ignored. */
	auxSwatchColor?: string | null
	auxSwatchStroke?: string | null
	/** The theme's default legend-swatch color WITHOUT the per-visual
	 *  `auxLegendSwatchColor` override folded in — the resting color for
	 *  no-hue sections that don't host an aux-painted channel (pattern-only
	 *  legends), so they follow the theme but not the aux picker. */
	themeSwatchColor?: string | null
	/** Standalone-pattern swatch overrides (Legend panel → Swatches →
	 *  Pattern group). Background replaces the tile bg the no-hue pattern
	 *  swatches draw on (auto = the Pattern menu's Background → #e2e8f0);
	 *  ink replaces the DEFAULT pattern color (auto = near-black). Inert
	 *  when hue shares the section; per-category ink overrides still win. */
	patternLegendBgColor?: string | null
	patternLegendInkColor?: string | null
	/** Shape-swatch fill/stroke from the Legend panel's Swatch → Shape rows
	 *  (`shapeLegendFillColor` / `shapeLegendStrokeColor`). Used for the shape
	 *  glyph fill/stroke when shape shares the combined section and there's NO
	 *  hue color to inherit — mirroring the standalone `ShapeLegend`. Takes
	 *  precedence over the aux-swatch color since the glyph IS a shape. When hue
	 *  drives the color the glyph keeps the hue scale as a faithful key and
	 *  these are ignored. */
	shapeLegendFillColor?: string | null
	shapeLegendStrokeColor?: string | null
	/** Shape glyph outline width (`shapeLegendStrokeWidth`); null = 1px. */
	shapeLegendStrokeWidth?: number | null
	/** Opacity for swatch graphics, matching marks at the global default
	 *  opacity when opacity isn't encoded. Folds into each entry's opacity
	 *  unless the opacity channel is itself part of the combined group. */
	defaultSwatchOpacity?: number
	/** Area / radar split outline: when set, each categorical swatch is
	 *  bordered in its line color (resolved per category via the same chain as
	 *  the renderer: per-value override → line palette → global stroke), so the
	 *  legend reflects "filled with X, outlined with Y". `null` = no border. */
	/** An area chart: the Line borders each swatch (its color where it is
	 *  drawn through, its level's thickness where that varies by this
	 *  variable) instead of running across it. */
	areaEdge?: boolean
	splitOutline?: {
		linePalette: ReadonlyArray<string> | null
		lineColors: Record<string, string>
		strokeOverride: string | null
	} | null
	/** User-chosen outline drawn around every color swatch (the Legend panel's
	 *  "Swatch outline" controls). Applies only where no encoded stroke — a
	 *  shape/outline descriptor or the area/radar `splitOutline` — already
	 *  claims the border. `null` = none. */
	swatchOutline?: { color: string; width: number } | null
	/** Cross-palette pattern-ink table (`AestheticScales.themeInkFallback`) so
	 *  pattern swatch inks match marks whose hue override borrows a swatch
	 *  from another theme palette. */
	themeInkFallback?: ThemeInkFallback
	/** The Interval line, where it varies by this section's variable with a
	 *  look of its own (`CombinedSection.intervalLine`): each category's
	 *  line, drawn across its swatch (the line-chart dash route). */
	intervalLineFor?: (
		value: string
	) => { stroke: string; opacity: number; dash: string | null; width?: number } | null
	/** Strokes whose thickness varies by this section's variable
	 *  (`CombinedSection.thickness`): each swatch draws them at its level's
	 *  thickness — the glyph or rectangle outlined, the line across it (the
	 *  line-chart dash route), the segment as the swatch. */
	thickness?: ReadonlyArray<ThicknessFold>
	/** The line's dash and the segment's cap for a folded stroke the swatch
	 *  had no route for (`thicknessSwatchPaint`). */
	thicknessPaint?: ThicknessSwatchPaint | null
	/** Point markers sit on the chart's line, so a folded line draws its
	 *  point glyph across it. */
	thicknessPoints?: boolean
	/** Parts varying by this section's variable with a look of their own,
	 *  drawn through its swatches (`CombinedSection.parts`): the Line across
	 *  each swatch in its level's color / opacity, the marks' Outline around
	 *  it. */
	partLooksFor?: (value: string) => {
		line?: { stroke: string; opacity: number }
		outline?: { stroke: string; width?: number; edge?: boolean }
		/** The points' own fill (a Shape section's glyphs are the points). */
		point?: { fill: string; opacity: number }
	}
	/** A layered chart's legend (`CombinedSection.layer`): each level's edge
	 *  (the Line) and point, drawn with the patch (`ComposedSwatch`'s layer
	 *  route) — the edge at its level's thickness where that varies here,
	 *  else the section's Outline thickness (which starts at the Line's). */
	layerLookFor?: (value: string) => LayerSwatchLook
	/** A line chart: its line drawn through each glyph (the dash route), as
	 *  the swatch starts — the line with its point (lib/legendSwatch). */
	lineThrough?: boolean
	/** The chart's line thickness where the swatch draws its line (a line
	 *  chart's, an unfilled radar's); null = the dash route's own 1.5 px. */
	chartLineWidth?: number | null
}

// Exported so smoke tests can prop-drive the component without spinning
// up the full Legend / Jotai tree. Internal callers stay unchanged.
export const CombinedGroupLegend = ({
	channels,
	areaType,
	type,
	values,
	configs,
	pinnedOrder,
	reverseCategorical,
	gradientLegendStyle = "bar",
	gradientBarStyle = DEFAULT_GRADIENT_BAR_STYLE,
	orientation = "vertical",
	connectionMapped = false,
	polygonPatternFill = false,
	channelCfg,
	swatchShape,
	swatchSize,
	shapeSwatchSize = null,
	auxSwatchColor = null,
	auxSwatchStroke = null,
	themeSwatchColor = null,
	patternLegendBgColor = null,
	patternLegendInkColor = null,
	shapeLegendFillColor = null,
	shapeLegendStrokeColor = null,
	shapeLegendStrokeWidth = null,
	defaultSwatchOpacity = 1,
	splitOutline = null,
	areaEdge: areaChart = false,
	swatchOutline = null,
	entryColumns,
	highlightField,
	themeInkFallback,
	segmentSwatch = null,
	rampStyle = null,
	intervalLineFor,
	thickness,
	thicknessPaint = null,
	thicknessPoints = false,
	partLooksFor,
	layerLookFor,
	lineThrough = false,
	chartLineWidth = null,
}: CombinedGroupLegendProps) => {
	const hasHue = channels.includes("hue")
	const hasOutline = channels.includes("outlineHue")
	const hasSat = channels.includes("saturation")
	const hasBri = channels.includes("brightness")
	const hasPat = channels.includes("pattern")
	const hasOp = channels.includes("opacity")
	const hasShape = channels.includes("shape")

	const hueDomain =
		(type === "quantitative" || type === "temporal") && hasHue
			? (resolveLegendDomain(values, type, channelCfg) ?? undefined)
			: undefined
	const hueScale = hasHue
		? makeHueScale(
				values,
				type,
				configs.hue,
				type === "ordinal"
					? (configs.ordinalPalette ?? configs.categoricalPalette)
					: configs.categoricalPalette,
				hueDomain,
			)
		: null
	// Outline-color scale (`outlineHue` channel). Drives the swatch STROKE,
	// independently of hue (fill). When outline is the only color channel in
	// the section, it also becomes the gradient/quant color via `colorScale`.
	const outlineScale = hasOutline
		? makeHueScale(
				values,
				type,
				configs.outlineHue,
				outlinePaletteForHueType(type, configs),
				type === "quantitative" || type === "temporal"
					? (resolveLegendDomain(values, type, channelCfg) ?? undefined)
					: undefined,
			)
		: null
	// The scale that drives a continuous gradient / quant swatch color when a
	// single color channel owns the section. Hue wins when both are present
	// (it's the fill); outline stands in for a solo outline-color section.
	const colorScale = hueScale ?? outlineScale
	const satScale = hasSat
		? makeSaturationScale(values, type, configs.saturation)
		: null
	const briScale = hasBri
		? makeBrightnessScale(values, type, configs.brightness)
		: null
	const opScale = hasOp ? makeOpacityScale(values, type, configs.opacity) : null
	// Area (size) channel in an ORDINAL combined section. Quantitative area is
	// handled by the shape-glyph path below; an ordinal area field falls
	// through to the categorical renderer, where each category's swatch should
	// be sized by its rank radius (mirroring the standalone AreaLegend). Area
	// only accepts quantitative / ordinal fields, so `type === "ordinal"` is
	// the exact non-quant case that reaches here — or a section whose Size
	// reads its categorical levels as ranks (`areaType`, Interval ends).
	const sizeType = areaType ?? type
	const areaSizeScale =
		channels.includes("area") && sizeType === "ordinal"
			? makeAreaScale(values, sizeType, configs.area, undefined, true, pinnedOrder)
			: null
	const areaRadiusFor = (v: string): number | null =>
		areaSizeScale ? applyAreaScale(areaSizeScale, v, sizeType) : null
	const patCategories = hasPat ? patternCategoriesFor(values, type) : null
	// Standalone-pattern tile background: the legend override wins, then the
	// Pattern menu's Background override, then what the marks draw — their
	// default fill. Only consumed when hue does NOT drive the swatch (see
	// `bg` in buildEntry).
	const patBg = patternLegendBgColor ?? configs.defaultFill ?? DEFAULT_FILL
	// Line dash overlay only meaningful when connection is mapped AND a
	// pattern field shares this section's variable. Auto-cycle through
	// DASH_CYCLE by category position; per-category overrides win.
	// Mirrors `dashFromPatternField` in ScatterPlot.renderConnectionLines.
	const dashOverrides = configs.pattern?.dashOverrides ?? {}
	// A layered chart's patch carries its Line as its edge, not across it.
	const showDash =
		connectionMapped && hasPat && patCategories !== null && !polygonPatternFill && !layerLookFor
	// Which pattern state the tiles mirror: the polygon's (filled radar) or
	// the marks' point fill. Polygon picks are opt-in per category
	// (`defaultToNone`), exactly as the renderer resolves them.
	const patView = polygonPatternFill ? polygonPatternView(configs) : null
	const patternCfg = patView ? patView.pattern : configs.pattern
	const dashFor = (v: string, idx: number): LineDashPattern => {
		const override = dashOverrides[v]
		if (override === "none") return "solid"
		if (typeof override === "number") {
			return DASH_CYCLE[override % DASH_CYCLE.length] ?? "solid"
		}
		return DASH_CYCLE[idx % DASH_CYCLE.length] ?? "solid"
	}
	const defaultFill = configs.defaultFill ?? DEFAULT_FILL
	// When no hue color drives the swatch, the user's Legend swatch pickers
	// choose the fill: the "Shape swatch" fill wins (the combined glyph IS a
	// shape), then the "Size" aux-swatch color (which itself carries the
	// theme's `legendSwatchColor` default), then the mark's default fill. This
	// keeps the shared-field shape+size legend in sync with the standalone
	// ShapeLegend / AreaLegend pickers instead of silently using defaultFill.
	// The aux color only applies when this section actually hosts a channel
	// it paints (opacity / saturation / brightness / size / length / angle) —
	// a pattern-led section has its own color story (pattern bg + ink) and
	// must not follow another legend's swatch-color picker.
	const hostsAuxPaintedChannel =
		hasOp ||
		hasSat ||
		hasBri ||
		channels.includes("area") ||
		channels.includes("length") ||
		channels.includes("angle")
	const noHueSwatchFill =
		shapeLegendFillColor ??
		(hostsAuxPaintedChannel ? auxSwatchColor : themeSwatchColor) ??
		defaultFill
	// Area / radar split-outline: resolve each category's line color the same
	// way AreaPlot/RadarPlot do (per-value override → line palette by category
	// position → global stroke). Discovery order matches the renderer's group
	// iteration. Returns null when no split outline applies or it equals fill.
	const splitOutlineOrder = splitOutline ? uniqueValues(values, { type }) : []
	const splitOutlineStrokeFor = (v: string, fill: string): string | null => {
		if (!splitOutline) return null
		const override = splitOutline.lineColors[v]
		if (override) return override === fill ? null : override
		const palette = splitOutline.linePalette
		if (palette && palette.length > 0) {
			const c = palette[splitOutlineOrder.indexOf(v) % palette.length]
			if (c) return c === fill ? null : c
		}
		const g = splitOutline.strokeOverride
		if (g) return g === fill ? null : g
		return null
	}
	// Shape index resolver — only built when shape is part of the combined
	// section. Mirrors what `ShapeLegend` does: `makeShapeIndexer` returns
	// a function from category-value → palette index. Fill / stroke
	// overrides are read directly from `configs.shape` per category.
	const shapeIndexer = hasShape
		? makeShapeIndexer(values, type, configs.shape)
		: null
	const shapeFillOverrides = configs.shape?.fillOverrides ?? {}
	const shapeStrokeOverrides = configs.shape?.strokeOverrides ?? {}
	const shapeOutlineColor =
		configs.shape?.outlineColor ?? DEFAULT_SHAPE_CONFIG.outlineColor
	// Folded thicknesses (lib/thicknessLegend): each level's stroke at its
	// TRUE width, however thick — the row grows to fit it.
	const foldWidth = (stroke: ThicknessStroke, v: string): number | null =>
		thickness?.find((f) => f.stroke === stroke)?.widths[v] ?? null
	const outlineFold = thickness?.find((f) => f.stroke === "outline")
	const outlineFoldWidest = outlineFold ? (max(Object.values(outlineFold.widths)) ?? 0) : 0
	// Every glyph of the section grows alike so the fill shows inside the
	// thickest outline (`outlineSwatchRadius`); only the outline differs.
	const entrySwatchSize = outlineFold
		? outlineSwatchRadius(swatchSize ?? 5, outlineFoldWidest)
		: swatchSize

	const buildEntry = (v: string) => {
		let color = hasHue ? defaultFill : noHueSwatchFill
		if (hueScale) {
			const c = applyHueScale(hueScale, v, type)
			if (c) color = c
		}
		// Conditional fill rules recolor the swatch the way they recolor the
		// marks (implicit rules over this category's value — a swatch has no
		// rows for `{Variable}` rules), so the legend can't disagree with the
		// canvas.
		const fillRuleColor = hasHue
			? resolveRuleColor(configs.fillColorRules, v)
			: null
		if (fillRuleColor) color = fillRuleColor
		const satU = satScale ? satScale(v) : null
		const briU = briScale ? briScale(v) : null
		// Pattern inks pair on the PRE-modulation color (the palette's exact
		// swatch hex), as the marks do — see `PatternDefItem.preModulationHue`.
		const preModulationColor = color
		if (satU !== null || briU !== null) {
			color = modulateColor(color, satU, briU)
		}
		const opacity = opScale ? (opScale(v) ?? 1) : defaultSwatchOpacity
		let pattern: Parameters<typeof ComposedSwatch>[0]["pattern"] = null
		if (patCategories) {
			const catIdx = patCategories.indexOf(v)
			if (catIdx !== -1) {
				// No-hue pattern tiles modulate their background (the marks'
				// fill) by the category's sat/bri level, mirroring the marks
				// (`patternTile` in lib/resolveLayerColor) — otherwise a sat/bri
				// + pattern combined section shows only the pattern.
				// With hue mapped, `color` already carries the modulation.
				const bg = hasHue ? color : modulateColor(patBg, satU, briU)
				// Mirror the marks' preferredInk lookup so the legend swatch's
				// ink matches the mark's: the palette-paired ink for the color
				// under the tile (the hue color, or the no-hue tile color —
				// the default fill). A standalone (no-hue)
				// pattern section's own default-ink override wins first;
				// per-category inks still win inside `resolvePatternForMark`.
				const huePalette = inkPaletteForHue(configs, type)
				const preferredInk =
					(hasHue ? null : patternLegendInkColor) ??
					inkForHueColor(
						hasHue ? preModulationColor : patBg,
						huePalette.palette,
						huePalette.inks,
						themeInkFallback
					)
				const resolved = resolvePatternForMark(
					v,
					catIdx,
					bg,
					patternCfg,
					preferredInk,
					polygonPatternFill
				)
				if (resolved !== null) {
					pattern = {
						bg: resolved.bgColor,
						ink: resolved.inkColor,
						paletteIdx: resolved.paletteIdx,
						svgId: resolved.svgId,
						scale: resolved.scale,
						rotation: resolved.rotation,
					}
				} else if (!hasHue && !showDash) {
					// PATTERN_NONE is a legitimate category — "this one has no
					// pattern marks". Its swatch is a plain tile in the pattern
					// BACKGROUND color (what the mark actually draws, sat/bri
					// modulation included), not the section's base swatch
					// color. Hue-mapped sections keep the hue color; the dash
					// overlay keeps the base color for its line + point glyph.
					color = bg
				}
			}
		}
		// Filled radar with NO pattern variable: the default polygon pattern
		// tiles every polygon over its hue color (ink = the polygon default
		// ink), so every hue swatch carries it — mirrors the renderer's
		// `__default__` def in `resolvePatternDefForItem`.
		if (
			pattern === null &&
			patView &&
			!hasPat &&
			hasHue &&
			patView.defaultPattern !== null
		) {
			const resolved = resolveDefaultPatternForMark(
				color,
				patView.defaultPattern,
				resolveDefaultPatternInk(
					{ ...configs, defaultPatternInk: patView.defaultPatternInk },
					preModulationColor,
					type,
					themeInkFallback
				),
				patView.pattern.defaultScale,
				patView.pattern.defaultRotation
			)
			if (resolved !== null) {
				pattern = {
					bg: resolved.bgColor,
					ink: resolved.inkColor,
					paletteIdx: resolved.paletteIdx,
					svgId: resolved.svgId,
					scale: resolved.scale,
					rotation: resolved.rotation,
				}
			}
		}
		// Build the shape descriptor when shape is in the combined section.
		// Hue acts as the FILL (so each category's swatch shows its color
		// in the right shape). Per-category overrides win — including the
		// literal "none" → outline-only.
		// Outline-color scale value for this category (the `outlineHue`
		// channel). Per-category shape stroke overrides still win on top.
		const outlineScaleColor =
			outlineScale ? applyHueScale(outlineScale, v, type) : null
		// Conditional outline rules override the scale color when this
		// category's outline value matches a rule, mirroring ScatterPlot
		// (resolveRuleColor over `configs.shape.outlineColorRules`). Sits
		// below per-category stroke overrides and above the scale color.
		const outlineRuleColor = hasOutline
			? resolveRuleColor(configs.shape?.outlineColorRules, v)
			: null
		let shape: Parameters<typeof ComposedSwatch>[0]["shape"]
		let encodedOutline: string | null = null
		if (shapeIndexer) {
			const fillOverride = shapeFillOverrides[v]
			const strokeOverride = shapeStrokeOverrides[v]
			shape = {
				idx: shapeIndexer(v),
				glyph: resolveGlyph(shapeIndexer(v), configs.shape?.customGlyphs),
				fill: fillOverride === "none" ? "none" : (fillOverride ?? color),
				stroke:
					strokeOverride ??
					outlineRuleColor ??
					outlineScaleColor ??
					// The marks stroke with the Shape menu's outline color whether
					// or not hue is mapped (resolveShapeColors), so the glyph does
					// too — the legend's Swatch outline picker wins over it.
					(shapeLegendStrokeColor ?? shapeOutlineColor),
				strokeWidth: shapeLegendStrokeWidth ?? undefined,
				// The Shape swatch size control scales the glyphs here too, so a
				// combined Color · Shape legend follows the same picker as the
				// standalone ShapeLegend. Area-driven radii still win below.
				size: shapeSwatchSize ?? undefined,
			}
		} else if (hasOutline && swatchShape === null) {
			// Outline color in the rectangle (the bars', the cells'): the
			// rectangle outlined in each level's color, filled as below.
			encodedOutline = outlineRuleColor ?? outlineScaleColor ?? shapeOutlineColor
			if (!hasHue && !pattern) color = "transparent"
		} else if (hasOutline) {
			// No shape channel, but outline color IS encoded — draw a glyph so the
			// varying stroke color is visible. The user's swatch-shape / size
			// picker for the Outline section drives the glyph (a SHAPE_PALETTE
			// index, or "line"); falls back to the default shape. Fill follows the
			// hue color when hue is also shown (matching the marks); a Pattern
			// member tiles it (the shape route paints the tile); outline-only
			// stays unfilled so the swatch reads as a stroke.
			const glyphIdx =
				typeof swatchShape === "number"
					? swatchShape
					: (configs.defaultShape ?? 0)
			shape = {
				idx: glyphIdx,
				glyph: resolveGlyph(glyphIdx, configs.shape?.customGlyphs),
				fill: hasHue || pattern ? color : "none",
				stroke: outlineRuleColor ?? outlineScaleColor ?? shapeOutlineColor,
				// The encoded stroke's width is the section's Outline width
				// (auto 1px — lib/legendSwatch).
				strokeWidth: swatchOutline?.width ?? 1,
				size: swatchSize ?? undefined,
				line: swatchShape === "line",
			}
		}
		// Line dash overlay — in line chart context, draw a horizontal
		// stroke across the swatch so users can see both the shape
		// pattern fill AND the line's dash style at a glance. The dash
		// is drawn on top of a white underlay band so it stays legible
		// regardless of the swatch's pattern fill.
		let dash: Parameters<typeof ComposedSwatch>[0]["dash"] = null
		if (showDash && patCategories) {
			const catIdx = patCategories.indexOf(v)
			if (catIdx !== -1) {
				const dashStyle = dashFor(v, catIdx)
				dash = {
					strokeDashArray: dashArrayFor(dashStyle),
					// Hue color matches what the actual polyline strokes
					// look like in the chart.
					stroke: color,
					// At the line's own thickness, where the swatch starts as
					// the chart's line (lib/legendSwatch).
					...(chartLineWidth !== null ? { strokeWidth: chartLineWidth } : {}),
				}
			}
		}
		// The parts drawn through this swatch (lib/partLegend). An area chart's
		// Line is the swatch's border (`edge`), not a line across it.
		const partLooks = partLooksFor?.(v)
		const areaEdge = areaChart || partLooks?.outline?.edge === true
		// The line's thickness varying by this variable: the line across the
		// swatch at its level's thickness (the dash route), in its dash — on
		// an area chart, the border's thickness instead (below).
		const lineWidth = foldWidth("line", v)
		if (lineWidth !== null && !areaEdge)
			dash = dash
				? { ...dash, strokeWidth: lineWidth }
				: {
						strokeDashArray: thicknessPaint?.lineDash ?? null,
						stroke: color,
						strokeWidth: lineWidth,
						glyph: thicknessPoints,
					}
		// The Interval line varying by this variable with a look of its own:
		// its line across the swatch, as a line chart's swatch draws its line.
		if (!dash && intervalLineFor) {
			const line = intervalLineFor(v)
			if (line)
				dash = {
					strokeDashArray: line.dash,
					stroke: line.stroke,
					strokeOpacity: line.opacity,
					...(line.width !== undefined ? { strokeWidth: line.width } : {}),
				}
		}
		// A line chart's line through the point (the swatch starts as the
		// mark — lib/legendSwatch), in the swatch's color and the line's dash.
		if (!dash && lineThrough)
			dash = {
				strokeDashArray: thicknessPaint?.lineDash ?? null,
				stroke: color,
				...(chartLineWidth !== null ? { strokeWidth: chartLineWidth } : {}),
			}
		// The Line varying by this variable with a look of its own: drawn
		// across the swatch (the dash route) in its level's color / opacity —
		// over the dash, thickness or Interval line already there.
		// The points' own fill in the glyph (a per-category Shape fill pick
		// still wins, as on the marks).
		if (partLooks?.point && shape && shapeFillOverrides[v] === undefined)
			shape = { ...shape, fill: partLooks.point.fill, fillOpacity: partLooks.point.opacity }
		if (partLooks?.line)
			dash = dash
				? { ...dash, stroke: partLooks.line.stroke, strokeOpacity: partLooks.line.opacity }
				: {
						strokeDashArray: thicknessPaint?.lineDash ?? null,
						stroke: partLooks.line.stroke,
						strokeOpacity: partLooks.line.opacity,
						glyph: thicknessPoints,
					}
		// Segment scatter with pattern in the section: the swatch is the
		// segment itself. Fill mode keeps `pattern` as the stroke paint; dash
		// mode drops the tile and carries the category's dash (same
		// resolution as the marks) over the gap ink when "Fill dash gaps" is
		// on — auto OFF here, since pattern shares hue's variable (true gaps
		// restate the color split), unless the section has no hue.
		let segment: Parameters<typeof ComposedSwatch>[0]["segment"] = null
		if (segmentSwatch && hasPat && patCategories && !polygonPatternFill) {
			if (segmentSwatch.mode === "fill") {
				segment = { ...segmentSwatch, dashArray: null, gapColor: null }
			} else {
				const dashArray = segmentDashArray({
					patternValue: v,
					domain: patCategories,
					patternCfg: configs.pattern,
					connectionCfg: configs.connection,
				})
				const gapFill = configs.connection?.dashGapFill ?? !hasHue
				const gapPalette = inkPaletteForHue(configs, type)
				const gapColor =
					gapFill && dashArray !== null
						? resolveDashGapColor({
								overrideKeys: [v],
								patternValue: v,
								hueColor: hasHue ? preModulationColor : null,
								lineColor: preModulationColor,
								overrides: configs.connection?.dashAlternateColors ?? {},
								singleOverride: configs.connection?.dashGapColor ?? null,
								inkColors: configs.pattern?.inkColors ?? {},
								palette: gapPalette.palette,
								patternInks: gapPalette.inks,
								themeInkFallback,
								defaultInk:
									configs.defaultPatternInk ?? configs.patternInkColor ?? null,
							})
						: null
				pattern = null
				segment = { ...segmentSwatch, dashArray, gapColor }
			}
		}
		// The segments' thickness varying by this variable: the swatch is the
		// segment, at its level's thickness.
		const segmentWidth = foldWidth("segment", v)
		if (segmentWidth !== null)
			segment = segment
				? { ...segment, thickness: segmentWidth }
				: {
						thickness: segmentWidth,
						cap: thicknessPaint?.segmentCap ?? "round",
						dashArray: null,
						gapColor: null,
					}
		// Size the glyph by the area channel (ordinal combined section). Force a
		// glyph so the varying radius is visible — reuse the shape descriptor
		// when one exists (shape / outline channel), else synthesize the
		// default (or the user's swatch-shape) glyph filled with the category
		// color. Mirrors the quantitative shape-glyph path's size composition.
		const areaR = areaRadiusFor(v)
		if (areaR !== null) {
			const areaGlyphIdx =
				typeof swatchShape === "number"
					? swatchShape
					: (configs.defaultShape ?? 0)
			shape = shape
				? { ...shape, size: areaR }
				: {
						idx: areaGlyphIdx,
						glyph: resolveGlyph(areaGlyphIdx, configs.shape?.customGlyphs),
						fill: hasHue ? color : noHueSwatchFill,
						// The section's Outline color / width when it draws one;
						// otherwise the historical self-colored (invisible) edge.
						stroke:
							outlineRuleColor ??
							outlineScaleColor ??
							(swatchOutline && swatchOutline.width > 0
								? swatchOutline.color
								: hasHue
									? color
									: shapeOutlineColor),
						strokeWidth:
							swatchOutline && swatchOutline.width > 0
								? swatchOutline.width
								: undefined,
						size: areaR,
						line: swatchShape === "line",
					}
		}
		// Area / radar line color → swatch border. Only when there's no per-mark
		// `shape` descriptor (that already carries its own stroke); for the
		// rectangle / swatch-shape glyph the border shows the line color. The
		// user's Swatch outline fills in when no encoded stroke claims the border.
		// The marks' outline thickness varying by this variable: the glyph
		// (grown alike for every entry) or the rectangle outlined at its
		// level's thickness, in the marks' outline color for the category.
		const thicknessOutline = foldWidth("outline", v)
		if (thicknessOutline !== null && shape && areaR === null)
			shape = { ...shape, size: outlineSwatchRadius(shape.size ?? 5, outlineFoldWidest) }
		// The Line drawn through the swatch (across it, or as its border on an
		// area chart) already shows the edge's color.
		const splitStroke = shape || partLooks?.line || partLooks?.outline ? null : splitOutlineStrokeFor(v, color)
		const outlineStroke =
			thicknessOutline !== null && !shape
				? (outlineRuleColor ?? outlineScaleColor ?? shapeOutlineColor)
				: (encodedOutline ?? splitStroke ?? (shape ? null : (swatchOutline?.color ?? null)))
		let outlineWidth = encodedOutline
			? (swatchOutline?.width ?? 1)
			: splitStroke
				? null
				: (swatchOutline?.width ?? null)
		// The marks' Outline varying by this variable with a look of its own
		// (its opacity, saturation, brightness): the glyph or the rectangle
		// outlined in it, at least 1 px so it shows.
		let partOutlineStroke: string | null = null
		if (areaEdge && !partLooks?.outline && lineWidth !== null) {
			// The line's thickness alone varies here (its color follows the
			// layer): the border in the line's color at its level's thickness.
			const stroke = splitOutlineStrokeFor(v, color) ?? color
			if (shape) shape = { ...shape, stroke, strokeWidth: lineWidth }
			else {
				partOutlineStroke = stroke
				outlineWidth = lineWidth
			}
		} else if (partLooks?.outline && areaEdge) {
			// An area chart's Line: the border, at its level's thickness where
			// that varies by this variable, else the section's Outline
			// thickness — which starts at the line's own (`sectionOutlineWidthAuto`),
			// so the legend draws what the chart does and the row says so.
			const width = lineWidth ?? swatchOutline?.width ?? 0
			if (shape) shape = { ...shape, stroke: partLooks.outline.stroke, strokeWidth: width }
			else {
				partOutlineStroke = width > 0 ? partLooks.outline.stroke : null
				outlineWidth = width
			}
		} else if (partLooks?.outline) {
			const width = Math.max(1, partLooks.outline.width ?? thicknessOutline ?? configs.shape?.outlineWidth ?? 1)
			if (shape) shape = { ...shape, stroke: partLooks.outline.stroke, strokeWidth: shape.strokeWidth ?? width }
			else {
				partOutlineStroke = partLooks.outline.stroke
				outlineWidth = thicknessOutline ?? Math.max(outlineWidth ?? 0, width)
			}
		}
		// A layered chart: the patch, its edge, the point on top.
		const layerLook = layerLookFor?.(v)
		if (layerLook) {
			const ringWidth = foldWidth("outline", v)
			// The point a radar's Color fills keeps the section's color; the
			// patch may be the Polygon fill's own.
			const point =
				layerLook.point && layerLook.point.fill === null
					? { ...layerLook.point, fill: color }
					: layerLook.point
			return {
				color: layerLook.patch ?? color,
				opacity,
				pattern,
				layer: {
					// The Line's edge, else (a Line drawn alike for every level)
					// the patch's own outline.
					edge: layerLook.edge
						? { ...layerLook.edge, width: lineWidth ?? swatchOutline?.width ?? 0 }
						: swatchOutline && swatchOutline.width > 0
							? { stroke: swatchOutline.color, width: swatchOutline.width, dash: null, opacity: 1 }
							: null,
					point: point && ringWidth !== null ? { ...point, strokeWidth: ringWidth } : point,
				},
			}
		}
		return {
			color,
			opacity,
			pattern,
			shape,
			dash,
			segment,
			outlineStroke: partOutlineStroke ?? outlineStroke,
			outlineWidth,
			...(thicknessOutline !== null ? { thicknessOutline } : {}),
		}
	}

	const hasLength = channels.includes("length")
	const hasAngle = channels.includes("angle")
	const hasArea = channels.includes("area")
	const isQuant = type === "quantitative" || type === "temporal"

	// Shape-glyph combined legend: when area / angle (and/or shape) share
	// the section with hue on a quantitative field — but length isn't in
	// the mix — render each break as a shape glyph that composes EVERY
	// visual encoding the chart uses for that break:
	//   - glyph     = configs.defaultShape (square / circle / etc.)
	//   - size      = areaScale(break) when area is mapped, else default radius
	//   - rotation  = angleScale(break) when angle is mapped, else 0
	//   - fill      = hueScale(break) when hue is mapped, else fallback
	//   - stroke    = configs.shape.outlineColor
	// This matches what the chart actually draws for marks at that value,
	// so the legend reads as a faithful key.
	if (isQuant && !hasLength && (hasArea || hasAngle)) {
		const merged = resolveLegendChannelConfig(channelCfg)
		const stops = resolveLegendBreaks(values, type, channelCfg, 5, 2)
		if (stops.length === 0) return null
		const dataExt = legendDataExtent(values, type)
		const rawFmt = buildLegendFormatter(merged.format, defaultLegendFormatter(stops, type), {
			values: stops,
			type,
		})
		const fmt = (v: number, i: number) =>
			decorateOpenEndLabel(rawFmt(v), i, stops, dataExt)
		const domainOverride =
			resolveLegendDomain(values, type, channelCfg) ?? undefined
		const areaScale = hasArea
			? makeAreaScale(
					values,
					type,
					configs.area,
					domainOverride,
					true,
					pinnedOrder,
				)
			: null
		const angleScale = hasAngle
			? makeAngleScale(values, type, configs.angle, domainOverride)
			: null
		const FALLBACK_R = 8
		// The section's glyph (Legend.tsx resolves a glyph section's explicit
		// choice, else the marks' shape); the marks' shape when unset.
		const shapeIdx =
			typeof swatchShape === "number" ? swatchShape : (configs.defaultShape ?? 0)
		// Swatches render centered — strip any creation-time nudge.
		const shapeGlyph = stripNudge(
			resolveGlyph(shapeIdx, configs.shape?.customGlyphs)
		)
		// The section's Outline color / width (auto: the marks' outline) —
		// the marks' own when no section outline was resolved.
		const strokeColor =
			swatchOutline?.color ??
			configs.shape?.outlineColor ??
			DEFAULT_SHAPE_CONFIG.outlineColor
		const strokeWidth = swatchOutline?.width ?? configs.shape?.outlineWidth ?? 1
		// When no hue drives the glyph color, the Legend "Size" submenu's aux
		// swatch fill/stroke apply — mirroring the standalone AreaLegend so a
		// combined size legend honors the same picker. With hue present the
		// glyph keeps the hue scale as a faithful key.
		// Shape sharing the section makes the glyph a shape swatch, so its
		// "Shape swatch" fill/stroke win over the aux (Size) swatch color.
		const noHueFill =
			(hasShape ? shapeLegendFillColor : null) ?? auxSwatchColor ?? "#4f8eda"
		const noHueStroke =
			(hasShape ? shapeLegendStrokeColor : null) ??
			swatchOutline?.color ??
			auxSwatchStroke ??
			strokeColor
		const maxR = stops.reduce((m, v) => {
			const r = areaScale ? (applyAreaScale(areaScale, v, type) ?? FALLBACK_R) : FALLBACK_R
			return Math.max(m, r)
		}, FALLBACK_R)
		const colWidth = Math.max(24, Math.ceil(maxR * 2) + 4)
		if (orientation === "horizontal") {
			// Single row: each stop becomes a column with the glyph above
			// its label.
			const cellH = Math.max(24, Math.ceil(maxR * 2) + 4)
			return (
				<div className="flex flex-row flex-nowrap items-end gap-3">
					{stops.map((v, i) => {
						const color = hueScale
							? (applyHueScale(hueScale, v, type) ?? "#4f8eda")
							: noHueFill
						const r = areaScale
							? (applyAreaScale(areaScale, v, type) ?? FALLBACK_R)
							: FALLBACK_R
						const rad = angleScale ? (angleScale(v) ?? 0) : 0
						const deg = (rad * 180) / Math.PI
						const cellW = Math.max(24, Math.ceil(r * 2) + 4)
						return (
							<div
								key={v}
								className="flex flex-shrink-0 flex-col items-center gap-1"
							>
								<svg width={cellW} height={cellH} aria-hidden="true">
									<GlyphMark
										glyph={shapeGlyph}
										r={r}
										transform={`translate(${cellW / 2},${cellH / 2})${deg ? ` rotate(${deg})` : ""}`}
										fill={color}
										fillOpacity={0.85 * defaultSwatchOpacity}
										stroke={hueScale ? strokeColor : noHueStroke}
										strokeWidth={strokeWidth}
									/>
								</svg>
								<span data-legend-label={fmt(v, i)}>{fmt(v, i)}</span>
							</div>
						)
					})}
				</div>
			)
		}
		return (
			<div className="vc-legend-rows flex flex-col gap-1">
				{stops.map((v, i) => {
					const color = hueScale
						? (applyHueScale(hueScale, v, type) ?? "#4f8eda")
						: noHueFill
					const r = areaScale
						? (applyAreaScale(areaScale, v, type) ?? FALLBACK_R)
						: FALLBACK_R
					const rad = angleScale ? (angleScale(v) ?? 0) : 0
					const deg = (rad * 180) / Math.PI
					const rowH = Math.max(24, Math.ceil(r * 2) + 4)
					return (
						<div key={v} className="flex items-center gap-2">
							<SwatchCell>
								<svg
									width={colWidth}
									height={rowH}
									aria-hidden="true"
									className="flex-shrink-0"
								>
									<GlyphMark
										glyph={shapeGlyph}
										r={r}
										transform={`translate(${colWidth / 2},${rowH / 2})${deg ? ` rotate(${deg})` : ""}`}
										fill={color}
										fillOpacity={0.85 * defaultSwatchOpacity}
										stroke={hueScale ? strokeColor : noHueStroke}
										strokeWidth={strokeWidth}
									/>
								</svg>
							</SwatchCell>
							<span className="min-w-0 truncate" data-legend-label={fmt(v, i)}>
								{fmt(v, i)}
							</span>
						</div>
					)
				})}
			</div>
		)
	}

	// Vector-field combined legend: when length is mapped on the shared
	// field, the chart's marks become LINE SEGMENTS (not glyphs) — so the
	// legend matches with one line-segment swatch per break. Length
	// dominates because it geometrically replaces the shape glyph.
	if (isQuant && hasLength) {
		const merged = resolveLegendChannelConfig(channelCfg)
		const stops = resolveLegendBreaks(values, type, channelCfg, 5, 2)
		if (stops.length === 0) return null
		const dataExt = legendDataExtent(values, type)
		const rawFmt = buildLegendFormatter(merged.format, defaultLegendFormatter(stops, type), {
			values: stops,
			type,
		})
		const fmt = (v: number, i: number) =>
			decorateOpenEndLabel(rawFmt(v), i, stops, dataExt)
		const domainOverride =
			resolveLegendDomain(values, type, channelCfg) ?? undefined
		const lengthScale = hasLength
			? makeLengthScale(values, type, configs.length, domainOverride)
			: null
		const angleScale = hasAngle
			? makeAngleScale(values, type, configs.angle, domainOverride)
			: null
		const FALLBACK_LEN = 16
		// Reserve the same horizontal slot for every row's swatch (the
		// widest segment across all stops) so labels line up vertically.
		// Row HEIGHT stays per-row — short segments sit in compact rows;
		// long ones get a taller row only when their rotation actually
		// needs the vertical space. Uniform-square SVGs would force every
		// row to the worst-case height even when the segment is short.
		const maxLen = stops.reduce(
			(m, v) =>
				Math.max(
					m,
					lengthScale ? (lengthScale(v) ?? FALLBACK_LEN) : FALLBACK_LEN,
				),
			FALLBACK_LEN,
		)
		const colWidth = Math.max(24, Math.ceil(maxLen) + 4)
		return (
			<div className="vc-legend-rows flex flex-col gap-1">
				{stops.map((v, i) => {
					// No Color in the section: the segments take the Swatch color
					// (legendSwatchControls → fill "color"), like LengthLegend.
					const color = hueScale
						? (applyHueScale(hueScale, v, type) ?? "#4f8eda")
						: (auxSwatchColor ?? "#4f8eda")
					const len = lengthScale ? (lengthScale(v) ?? FALLBACK_LEN) : FALLBACK_LEN
					const rad = angleScale ? (angleScale(v) ?? 0) : 0
					const half = Math.max(6, len / 2)
					const dx = Math.cos(rad) * half
					const dy = Math.sin(rad) * half
					// Row height tracks the segment's actual vertical extent —
					// near-horizontal lines stay compact; only steeply-tilted
					// lines need taller rows.
					const rowH = Math.max(24, Math.ceil(Math.abs(dy) * 2) + 4)
					const cy = rowH / 2
					const cx = colWidth / 2
					return (
						<div key={v} className="flex items-center gap-2">
							<SwatchCell>
								<svg
									width={colWidth}
									height={rowH}
									aria-hidden="true"
									className="flex-shrink-0"
								>
									<line
										x1={cx - dx}
										y1={cy + dy}
										x2={cx + dx}
										y2={cy - dy}
										stroke={color}
										strokeWidth={2.5}
										strokeOpacity={defaultSwatchOpacity}
										strokeLinecap="round"
									/>
								</svg>
							</SwatchCell>
							<span className="min-w-0 truncate" data-legend-label={fmt(v, i)}>
								{fmt(v, i)}
							</span>
						</div>
					)
				})}
			</div>
		)
	}

	if (isQuant) {
		// Sample numeric stops along the value range. We use these for both
		// the swatch list and the gradient strip so the two render paths
		// stay in sync (same values, same colors). Custom user breaks win;
		// otherwise breakCount evenly spans the data extent (or the user's
		// chosen domain when they've set custom breaks elsewhere).
		const merged = resolveLegendChannelConfig(channelCfg)
		const stops = resolveLegendBreaks(values, type, channelCfg, 5, 2)
		const lo = stops[0]
		const hi = stops.at(-1)
		if (lo === undefined || hi === undefined) return null
		const dataExt = legendDataExtent(values, type)
		const rawFmt = buildLegendFormatter(merged.format, defaultLegendFormatter(stops, type), {
			values: stops,
			type,
		})
		const fmt = (v: number, i: number) =>
			decorateOpenEndLabel(rawFmt(v), i, stops, dataExt)
		// Gradient bar mode is only meaningful when hue is the ONLY mapped
		// group channel — once saturation / brightness / pattern / opacity
		// pile on, the per-stop visual differs in more than just hue and a
		// continuous strip can't represent that. Fall back to swatches.
		const onlyColor =
			channels.length === 1 &&
			(channels[0] === "hue" || channels[0] === "outlineHue") &&
			colorScale !== null
		if (gradientLegendStyle === "bar" && onlyColor && colorScale) {
			const gradientStops = stops.map((val, i) => ({
				t: (val - lo) / (hi - lo || 1),
				color: applyHueScale(colorScale, val, type) ?? "#888",
				label: fmt(val, i),
				key: i,
			}))
			return (
				<GradientBarRamp
					stops={gradientStops}
					cssStops={sampleRampCssStops(colorScale, lo, hi, type)}
					orientation={orientation}
					barStyle={gradientBarStyle}
				/>
			)
		}
		// A lone Saturation / Brightness / Opacity legend as a gradient bar:
		// each stop's composed color (the swatch color modulated by the
		// channel; opacity as alpha), densely sampled for the CSS ramp.
		if (
			rampStyle === "bar" &&
			channels.length === 1 &&
			(hasSat || hasBri || hasOp)
		) {
			const rampColor = (v: number): string => {
				const e = buildEntry(String(v))
				if (!hasOp) return e.color
				const c = d3Rgb(e.color)
				return Number.isNaN(c.r) ? e.color : `rgba(${c.r}, ${c.g}, ${c.b}, ${e.opacity})`
			}
			return (
				<GradientBarRamp
					stops={stops.map((val, i) => ({
						t: (val - lo) / (hi - lo || 1),
						color: rampColor(val),
						label: fmt(val, i),
						key: i,
					}))}
					cssStops={Array.from({ length: 32 }, (_, i) => ({
						t: i / 31,
						color: rampColor(lo + ((hi - lo) * i) / 31),
					}))}
					orientation={orientation}
					barStyle={gradientBarStyle}
				/>
			)
		}
		const stopEntries = stops.map((s) => ({ stop: s, entry: buildEntry(String(s)) }))
		if (orientation === "horizontal") {
			return (
				<div className="flex flex-row flex-nowrap items-center gap-3">
					{stopEntries.map(({ stop: s, entry }, i) => {
						return (
							<div
								key={s}
								className="vc-legend-hentry flex flex-shrink-0 flex-row items-center gap-1.5"
							>
								<ComposedSwatch {...entry} swatchShape={swatchShape} swatchSize={entrySwatchSize} />
								<span className="vc-legend-label whitespace-nowrap" data-legend-label={fmt(s, i)}>
									{fmt(s, i)}
								</span>
							</div>
						)
					})}
				</div>
			)
		}
		// Stops whose swatches differ in width (area-sized glyphs) share one
		// reserved column so the labels align.
		const stopSwatchCol = swatchColumnWidth(
			stopEntries.map(({ entry }) =>
				composedSwatchSize({ ...entry, swatchShape, swatchSize: entrySwatchSize }),
			),
		)
		return (
			<div className="vc-legend-rows flex flex-col gap-1">
				{stopEntries.map(({ stop: s, entry }, i) => {
					return (
						<div key={s} className="flex items-center gap-2">
							<SwatchCell minWidth={stopSwatchCol}>
								<ComposedSwatch {...entry} swatchShape={swatchShape} swatchSize={entrySwatchSize} />
							</SwatchCell>
							<span className="min-w-0 truncate" data-legend-label={fmt(s, i)}>
								{fmt(s, i)}
							</span>
						</div>
					)
				})}
			</div>
		)
	}

	const rawUnique = orderCategories(uniqueValues(values, { type }), type, pinnedOrder)
	const unique = reverseCategorical ? [...rawUnique].reverse() : rawUnique
	const entries = unique.map((v) => ({ v, entry: buildEntry(v) }))
	// When the swatches differ in width (area-sized glyphs, a shape channel
	// mixing a star with a circle), the labels of a stacked list would sit
	// ragged-left. Reserve a fixed column — the widest swatch — and center
	// each swatch in it so the labels align.
	const swatchColWidth = swatchColumnWidth(
		entries.map(({ entry }) =>
			composedSwatchSize({ ...entry, swatchShape, swatchSize: entrySwatchSize }),
		),
	)
	if (orientation === "horizontal") {
		return (
			<div className="flex flex-row flex-nowrap items-center gap-3">
				{entries.map(({ v, entry }) => {
					return (
						<EntryHoverWrap key={v} field={highlightField} value={v}>
							<div className="vc-legend-hentry flex flex-shrink-0 flex-row items-center gap-1.5">
								<ComposedSwatch {...entry} swatchShape={swatchShape} swatchSize={entrySwatchSize} />
								<span className="vc-legend-label whitespace-nowrap" data-legend-label={v}>
									{v}
								</span>
							</div>
						</EntryHoverWrap>
					)
				})}
			</div>
		)
	}
	return renderEntryList(
		entries.map(({ v, entry }) => {
			const swatch = (
				<ComposedSwatch {...entry} swatchShape={swatchShape} swatchSize={entrySwatchSize} />
			)
			return (
				<EntryHoverWrap key={v} field={highlightField} value={v}>
					<div className="flex items-center gap-2">
						{/* SwatchCell keeps the section's own column floor
						 * (`minWidth`) while also honoring the legend-wide shared
						 * swatch column when multiple sections stack. */}
						<SwatchCell minWidth={swatchColWidth}>{swatch}</SwatchCell>
						<span className="min-w-0 truncate" data-legend-label={v}>
							{v}
						</span>
					</div>
				</EntryHoverWrap>
			)
		}),
		entryColumns,
	)
}
