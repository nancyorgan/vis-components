import { lineDashInEffect } from "./lineDashState"
import type { OfferedTargets, SizeSection } from "./markParts"
import {
	DEFAULT_ANGLE,
	DEFAULT_ANGLE_CONFIG,
	DEFAULT_AXIS_CONFIG,
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_CHORD_AXIS_CONFIG,
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_DASH_RANGE,
	DEFAULT_DATA_LABELS_CONFIG,
	DEFAULT_OPACITY_QUANTITATIVE,
	DEFAULT_PANEL_BORDER,
	DEFAULT_PATTERN_CONFIG,
	DEFAULT_QUANTITATIVE_HUE_CONFIG,
	DEFAULT_REGRESSION_CONFIG,
	DEFAULT_DENSITY_CURVE_WIDTH,
	DEFAULT_SEGMENT_THICKNESS,
	DEFAULT_SHAPE_CONFIG,
	DEFAULT_TEXT_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type AngleConfig,
	type AxisConfig,
	type ChannelConfigs,
	type ChordAxisConfig,
	type ColorSlotKey,
	type ConnectionConfig,
	type DataLabelsConfig,
	type HueConfig,
	type OpacityConfig,
	type OpacitySlotKey,
	type PanelBorderConfig,
	type PatternConfig,
	type ShapeConfig,
	type CanvasMargins,
	type TextConfig,
} from "./channelConfig"
import { colorSlotEdited } from "./colorSlots"
import { modulationSlotEdited } from "./modulationSlots"
import { opacitySlotEdited } from "./opacitySlots"
import {
	DEFAULT_BOX_ANNOTATION_STYLE,
	DEFAULT_LINE_ANNOTATION_STYLE,
	DEFAULT_RECTANGLE_TEXT,
	DEFAULT_TEXT_ANNOTATION_STYLE,
	type BoxAnnotationStyle,
	type LineAnnotationStyle,
	type RectangleTextStyle,
	type TextAnnotationBoxStyle,
} from "./annotationsConfig"
import { DEFAULT_CAPTION_CONFIG, type CaptionConfig } from "./captionConfig"
import {
	DEFAULT_DATA_TABLE_CONFIG,
	type DataTableConfig,
} from "./dataTableConfig"
import { distributionTypeOf } from "./distributionType"
import { DEFAULT_HEXBIN_BIN_COUNT } from "./hexbins"
import {
	intervalLineCapShown,
	intervalLineDashInEffect,
	intervalLineDashVaries,
} from "./intervalLineStyle"
import { intervalDrawAsEdited, intervalHasWidth, type IntervalPlan } from "./intervals"
import {
	DEFAULT_LABELS_CONFIG,
	DEFAULT_LEGEND_CONFIG,
	DEFAULT_TOOLTIP_CONFIG,
	inheritedLegendPadding,
	LEGEND_CHANNELS,
	legendPaddingPosition,
	LEGEND_SIDES,
	type LabelsConfig,
	type LegendConfig,
	type SwatchShapeChannel,
	type TooltipConfig,
} from "./labelsConfig"
import { DEFAULT_MAP_CONFIG, type MapConfig } from "./mapConfig"
import type { Theme } from "./types"

/** Resolve the default categorical palette from the theme. Returns the
 * color list and the per-color pattern-ink overrides paired with it
 * (entries are `null` when the user hasn't set a per-color override). */
export const resolveCategoricalPalette = (
	t: Theme
): { colors: string[]; patternInks: Array<string | null> } => {
	const pal =
		t.categoricalPalettes.find((p) => p.id === t.defaultCategoricalPaletteId) ??
		t.categoricalPalettes[0]
	const colors = pal?.colors ?? [
		"#8DD3C7",
		"#FFFFB3",
		"#BEBADA",
		"#FB8072",
		"#80B1D3",
		"#FDB462",
	]
	const inks = pal?.patternInks ?? []
	const patternInks = colors.map((_, i) => inks[i] ?? null)
	return { colors, patternInks }
}

/** The SAVED palette a text-color control should lead with: the theme's
 * designated text palette when one is set, else its default categorical
 * palette. Returns the id alongside the colors so a control that stores a
 * pick (a data-label color slot's `paletteId`) records which palette it
 * seeded from — `null` only when the theme has no palettes at all, where
 * the colors fall back to the built-in list. */
export const resolveTextPalettePick = (
	t: Theme
): { id: string | null; colors: string[] } => {
	const pal =
		(t.defaultTextPaletteId
			? t.categoricalPalettes.find((p) => p.id === t.defaultTextPaletteId)
			: undefined) ??
		t.categoricalPalettes.find((p) => p.id === t.defaultCategoricalPaletteId) ??
		t.categoricalPalettes[0]
	return {
		id: pal?.id ?? null,
		colors: pal ? [...pal.colors] : resolveCategoricalPalette(t).colors,
	}
}

/** The palette a FILLED AREA chart's body defaults to: the theme's
 * designated fill palette, when it sets one distinct from its default
 * categorical palette (which the area's Line — and so its points — then
 * takes, see `withAreaPaletteDefaults`). `null` = the theme has no separate
 * fill palette, so an area keeps the categorical palette for both. */
export const areaFillPalette = (
	t: Theme
): { id: string; colors: string[]; patternInks: Array<string | null> } | null => {
	const pal = t.defaultFillPaletteId
		? t.categoricalPalettes.find((p) => p.id === t.defaultFillPaletteId)
		: undefined
	const categorical =
		t.categoricalPalettes.find((p) => p.id === t.defaultCategoricalPaletteId) ??
		t.categoricalPalettes[0]
	if (!pal || pal.colors.length === 0 || pal.id === categorical?.id) return null
	const inks = pal.patternInks ?? []
	return {
		id: pal.id,
		colors: [...pal.colors],
		patternInks: pal.colors.map((_, i) => inks[i] ?? null),
	}
}

/** The id of the palette a filled area's Line defaults to (the theme's
 * default categorical palette), or `null` when the theme has no separate
 * fill palette — then the Line's default is "Match fill". */
export const areaLinePaletteId = (t: Theme): string | null => {
	if (!areaFillPalette(t)) return null
	return (
		t.categoricalPalettes.find((p) => p.id === t.defaultCategoricalPaletteId)?.id ??
		t.categoricalPalettes[0]?.id ??
		null
	)
}

/** The SAVED palette a filled secondary body (violin / box, density-curve
 * fill) seeds when it follows the Color variable: the theme's designated
 * fill palette when one is set, else its default categorical palette. Same
 * shape and fallbacks as `resolveTextPalettePick`. */
export const resolveFillPalettePick = (
	t: Theme
): { id: string | null; colors: string[] } => {
	const pal =
		(t.defaultFillPaletteId
			? t.categoricalPalettes.find((p) => p.id === t.defaultFillPaletteId)
			: undefined) ??
		t.categoricalPalettes.find((p) => p.id === t.defaultCategoricalPaletteId) ??
		t.categoricalPalettes[0]
	return {
		id: pal?.id ?? null,
		colors: pal ? [...pal.colors] : resolveCategoricalPalette(t).colors,
	}
}

/** Palette offered by TEXT-color palette pickers (per-facet title colors,
 * text-encoded labels): the theme's designated text palette when one is set,
 * else the default categorical palette. Text palettes are typically darker
 * shades of the mark palette that stay legible at text sizes. */
export const resolveTextPickerPalette = (t: Theme): string[] =>
	resolveTextPalettePick(t).colors

/** Same shape as `resolveCategoricalPalette` but targets the theme's
 *  ordinal-palette list. Falls back to a sequential single-hue ramp so
 *  themes that haven't authored an ordinal palette still render ordinal
 *  hue mappings legibly. */
export const resolveOrdinalPalette = (
	t: Theme
): { colors: string[]; patternInks: Array<string | null> } => {
	const list = t.ordinalPalettes ?? []
	const pal =
		list.find((p) => p.id === t.defaultOrdinalPaletteId) ?? list[0]
	const colors = pal?.colors ?? [
		// Sequential blues — light → dark. Stand-in default so themes
		// without explicit ordinal palettes still read as ordered when a
		// user maps an ordinal field to hue.
		"#deebf7",
		"#c6dbef",
		"#9ecae1",
		"#6baed6",
		"#4292c6",
		"#2171b5",
	]
	const inks = pal?.patternInks ?? []
	const patternInks = colors.map((_, i) => inks[i] ?? null)
	return { colors, patternInks }
}

/** Resolve the default gradient colors from the theme. Returns null for
 * d3 preset palettes (those are handled by the interpolator lookup). */
export const resolveGradientColors = (
	t: Theme
): { low: string; mid?: string; high: string } | null => {
	const lin = t.linearGradients.find((g) => g.id === t.defaultGradientPalette)
	if (lin) return { low: lin.low, high: lin.high }
	const div = t.divergingGradients.find(
		(g) => g.id === t.defaultGradientPalette
	)
	if (div) return { low: div.low, mid: div.mid, high: div.high }
	return null
}

/** Resolve the theme's gridline color/thickness for a specific axis,
 * preferring the per-axis fields when set and falling back to the shared
 * legacy fields. `r` is radar's radial axis (concentric rings). */
export const gridlineThemeFor = (
	t: Theme,
	axis: "x" | "y" | "r"
): { color: string; thickness: number } => {
	const perAxisColor =
		axis === "x"
			? t.xGridlineColor
			: axis === "y"
				? t.yGridlineColor
				: t.rGridlineColor
	const perAxisThickness =
		axis === "x"
			? t.xGridlineThickness
			: axis === "y"
				? t.yGridlineThickness
				: t.rGridlineThickness
	return {
		color: perAxisColor ?? t.gridlineColor,
		thickness: perAxisThickness ?? t.gridlineThickness,
	}
}

/** Resolve the theme's spine color/thickness for a specific axis, preferring
 * the per-axis fields when set and falling back to the shared legacy fields.
 * `polar` is the polar-family spine: radar spokes / perimeter and the chord
 * ring arc. */
export const spineThemeFor = (
	t: Theme,
	axis: "x" | "y" | "polar"
): { color: string; thickness: number } => {
	const perAxisColor =
		axis === "x"
			? t.xSpineColor
			: axis === "y"
				? t.ySpineColor
				: t.polarSpineColor
	const perAxisThickness =
		axis === "x"
			? t.xSpineThickness
			: axis === "y"
				? t.ySpineThickness
				: t.polarSpineThickness
	return {
		color: perAxisColor ?? t.spineColor,
		thickness: perAxisThickness ?? t.spineThickness,
	}
}

/** Build a fresh AxisConfig with theme-driven gridline/tick/spine colors. */
export const axisConfigFromTheme = (
	t: Theme,
	axis: "x" | "y" | "r" = "x"
): AxisConfig => {
	const grid = gridlineThemeFor(t, axis)
	return {
		...DEFAULT_AXIS_CONFIG,
		gridlines: {
			...DEFAULT_AXIS_CONFIG.gridlines,
			color: grid.color,
			thickness: grid.thickness,
		},
		// Radar (r-axis) draws no tickmark glyphs and no spine, so seeding
		// those from the theme would just paint defaults that the UI doesn't
		// expose. Leave tickmarks/spine at AxisConfig defaults for r; r-tick
		// label text inherits Text encoding via `tickLabelColor: undefined`.
		tickmarks:
			axis === "r"
				? DEFAULT_AXIS_CONFIG.tickmarks
				: {
						color: t.tickmarkColor,
						thickness: t.tickmarkThickness,
						length: t.tickmarkLength,
					},
		spine: axis === "r" ? DEFAULT_AXIS_CONFIG.spine : spineThemeFor(t, axis),
		distributionOverlay: {
			...DEFAULT_AXIS_CONFIG.distributionOverlay,
			color: t.distributionOverlayStroke,
			fillColor: t.distributionOverlayFill,
		},
		// Only the x axis carries the regression overlay (fits are y-on-x), but
		// seeding it on every axis is harmless — `configValuesEqual` treats an
		// absent saved slice as matching any baseline, and the y/r panels never
		// write it.
		regression: {
			...DEFAULT_REGRESSION_CONFIG,
			color: t.regressionStroke,
			ciFillColor: t.regressionCiFill,
		},
	}
}

/** Theme-seeded `shape` slice. Defined as a single builder so the value the
 * Shape panel writes for untouched fields and the value `configsFromTheme`
 * uses as the "changed?" baseline are produced the SAME way — otherwise the
 * panel (which seeds from `DEFAULT_SHAPE_CONFIG`) and the baseline drift, and
 * the encoding row's "changed" dot lights permanently on the first edit. */
export const shapeConfigFromTheme = (t: Theme): ShapeConfig => ({
	...DEFAULT_SHAPE_CONFIG,
	outlineColor: t.outlineColor,
	outlineWidth: t.outlineWidth,
})

/** Theme-seeded `text` slice — see `shapeConfigFromTheme` for why this is a
 * shared builder rather than an inline literal. */
export const textConfigFromTheme = (t: Theme): TextConfig => ({
	...DEFAULT_TEXT_CONFIG,
	color: t.textEncodingColor,
	palette: t.defaultTextPaletteId
		? (t.categoricalPalettes.find((p) => p.id === t.defaultTextPaletteId)
				?.colors ?? [])
		: [],
	fontFamily: t.textEncodingFontFamily,
	fontSize: t.textEncodingFontSize,
	fontWeight: t.textEncodingFontWeight,
})

/** Theme-seeded Data Labels config — see `shapeConfigFromTheme` for why this
 * is a shared builder. Only the font knobs (size / weight / italic /
 * underline), the single fallback color, and the map leader-line stroke are
 * theme-driven; the `??` fallbacks cover themes saved before these fields
 * existed, which keep the built-in defaults. */
export const dataLabelsConfigFromTheme = (t: Theme): DataLabelsConfig => ({
	...DEFAULT_DATA_LABELS_CONFIG,
	// No system theme sets `dataLabelsColor` (and custom themes only carry it
	// once edited), so without the `textEncodingColor` middle step every theme
	// fell to the hardcoded default — near-black labels on a dark theme. Data
	// labels succeeded the text channel, so its theme color is the right
	// inherited default (the size/weight defaults already mirror its 11/500).
	color:
		t.dataLabelsColor ??
		t.textEncodingColor ??
		DEFAULT_DATA_LABELS_CONFIG.color,
	fontFamily: t.dataLabelsFontFamily ?? DEFAULT_DATA_LABELS_CONFIG.fontFamily,
	fontSize: t.dataLabelsFontSize ?? DEFAULT_DATA_LABELS_CONFIG.fontSize,
	fontWeight: t.dataLabelsFontWeight ?? DEFAULT_DATA_LABELS_CONFIG.fontWeight,
	italic: t.dataLabelsItalic ?? false,
	underline: t.dataLabelsUnderline ?? false,
	leaderLineColor:
		t.mapLeaderLineColor ?? DEFAULT_DATA_LABELS_CONFIG.leaderLineColor,
	leaderLineWidth:
		t.mapLeaderLineThickness ?? DEFAULT_DATA_LABELS_CONFIG.leaderLineWidth,
})

/** Theme-seeded Caption config — see `shapeConfigFromTheme` for why this is
 * a shared builder. The text knobs (family / color / size / weight /
 * alignment / italic / underline) and the box (padding, background, border)
 * are theme-driven; the caption text itself and its position / size nudges
 * are user-driven and stay at the built-in defaults here. An unset family / color follows the theme's Axis
 * text font (so a dark theme gets a readable caption without the theme
 * author touching the Caption section); unset size / weight / alignment keep
 * the built-in caption defaults, which is what every theme saved before these
 * fields existed produced. */
export const captionConfigFromTheme = (t: Theme): CaptionConfig => ({
	...DEFAULT_CAPTION_CONFIG,
	fontFamily:
		t.captionFontFamily ??
		t.textFontFamily ??
		DEFAULT_CAPTION_CONFIG.fontFamily,
	textColor:
		t.captionFontColor ?? t.textFontColor ?? DEFAULT_CAPTION_CONFIG.textColor,
	fontSize: t.captionFontSize ?? DEFAULT_CAPTION_CONFIG.fontSize,
	fontWeight: t.captionFontWeight ?? DEFAULT_CAPTION_CONFIG.fontWeight,
	align: t.captionAlignment ?? DEFAULT_CAPTION_CONFIG.align,
	// Sparse like the Caption panel writes them: absent = off.
	italic: t.captionItalic || undefined,
	underline: t.captionUnderline || undefined,
	padding: t.captionPadding ?? DEFAULT_CAPTION_CONFIG.padding,
	backgroundColor:
		t.captionBackgroundColor ?? DEFAULT_CAPTION_CONFIG.backgroundColor,
	backgroundOpacity:
		t.captionBackgroundOpacity ?? DEFAULT_CAPTION_CONFIG.backgroundOpacity,
	borderEnabled: t.captionBorderEnabled ?? DEFAULT_CAPTION_CONFIG.borderEnabled,
	borderColor: t.captionBorderColor ?? DEFAULT_CAPTION_CONFIG.borderColor,
	borderWidth: t.captionBorderWidth ?? DEFAULT_CAPTION_CONFIG.borderWidth,
	borderRadius: t.captionBorderRadius ?? DEFAULT_CAPTION_CONFIG.borderRadius,
})

/** Theme-seeded fill + border style for NEW rectangle and circle annotations.
 * The `??` fallbacks are the historical seed values, so themes without the
 * annotation fields keep the original look. An unset border color follows the
 * fill color — the built-in seed ties them together (and the border is
 * invisible by default anyway: opacity 0). */
/** Fixed-canvas margins a visual renders with: each side the visual set
 *  itself (`CanvasSizeConfig.margins`) wins, every other side inherits the
 *  theme's Exporting default, and a side neither sets is auto (absent).
 *  Always returns a sparse record — callers never see `undefined` entries. */
export const resolveCanvasMargins = (
	t: Theme,
	visual: CanvasMargins | undefined,
): CanvasMargins => {
	const out: CanvasMargins = {}
	for (const side of ["top", "right", "bottom", "left"] as const) {
		const v = visual?.[side] ?? t.exportCanvasMargins?.[side]
		if (v != null) out[side] = v
	}
	return out
}

export const boxAnnotationStyleFromTheme = (t: Theme): BoxAnnotationStyle => ({
	backgroundColor:
		t.annotationFillColor ?? DEFAULT_BOX_ANNOTATION_STYLE.backgroundColor,
	backgroundOpacity:
		t.annotationFillOpacity ?? DEFAULT_BOX_ANNOTATION_STYLE.backgroundOpacity,
	borderColor:
		t.annotationBorderColor ??
		t.annotationFillColor ??
		DEFAULT_BOX_ANNOTATION_STYLE.borderColor,
	borderThickness:
		t.annotationBorderThickness ??
		DEFAULT_BOX_ANNOTATION_STYLE.borderThickness,
	borderOpacity:
		t.annotationBorderOpacity ?? DEFAULT_BOX_ANNOTATION_STYLE.borderOpacity,
	borderDash: t.annotationBorderDash ?? DEFAULT_BOX_ANNOTATION_STYLE.borderDash,
	borderDasharray: t.annotationBorderDasharray ?? null,
})

/** Theme-seeded annotation TEXT styling — shared by the rectangle's inner
 * label and free-standing text annotations, so both honor one set of theme
 * font fields. */
const annotationTextFromTheme = (t: Theme): RectangleTextStyle => ({
	textFontFamily:
		t.annotationTextFontFamily ?? DEFAULT_RECTANGLE_TEXT.textFontFamily,
	textFontSize: t.annotationTextFontSize ?? DEFAULT_RECTANGLE_TEXT.textFontSize,
	textColor: t.annotationTextColor ?? DEFAULT_RECTANGLE_TEXT.textColor,
	textFontWeight:
		t.annotationTextFontWeight ?? DEFAULT_RECTANGLE_TEXT.textFontWeight,
	textAlign: t.annotationTextAlign ?? DEFAULT_RECTANGLE_TEXT.textAlign,
	textPadding: t.annotationTextPadding ?? DEFAULT_RECTANGLE_TEXT.textPadding,
})

/** Theme-seeded style for NEW rectangle annotations: the shared fill + border
 * plus the annotation text styling. Also the reset baseline the Annotations
 * panel's style controls compare against / restore to. */
export const rectangleStyleFromTheme = (
	t: Theme
): BoxAnnotationStyle & RectangleTextStyle => ({
	...boxAnnotationStyleFromTheme(t),
	...annotationTextFromTheme(t),
})

/** Theme-seeded style for NEW text annotations: the box (fill + border +
 * corner radius) drawn behind the label, plus the SHARED annotation text
 * styling — a text annotation offers the same font controls the rectangle's
 * inner label does, so both read the `annotationText*` theme fields. The box
 * fields are their own (`annotationTextBox*`) so a theme can leave text
 * annotations background-free while shapes stay filled. Also the reset
 * baseline the panel's style controls compare against / restore to. */
export const textAnnotationStyleFromTheme = (
	t: Theme
): TextAnnotationBoxStyle & RectangleTextStyle => ({
	backgroundColor:
		t.annotationTextBoxFillColor ??
		DEFAULT_TEXT_ANNOTATION_STYLE.backgroundColor,
	backgroundOpacity:
		t.annotationTextBoxFillOpacity ??
		DEFAULT_TEXT_ANNOTATION_STYLE.backgroundOpacity,
	borderColor:
		t.annotationTextBoxBorderColor ??
		DEFAULT_TEXT_ANNOTATION_STYLE.borderColor,
	borderThickness:
		t.annotationTextBoxBorderThickness ??
		DEFAULT_TEXT_ANNOTATION_STYLE.borderThickness,
	borderOpacity:
		t.annotationTextBoxBorderOpacity ??
		DEFAULT_TEXT_ANNOTATION_STYLE.borderOpacity,
	borderDash:
		t.annotationTextBoxBorderDash ?? DEFAULT_TEXT_ANNOTATION_STYLE.borderDash,
	borderDasharray: t.annotationTextBoxBorderDasharray ?? null,
	cornerRadius:
		t.annotationTextBoxCornerRadius ??
		DEFAULT_TEXT_ANNOTATION_STYLE.cornerRadius,
	...annotationTextFromTheme(t),
})

/** Theme-seeded stroke style for NEW line-segment annotations. */
export const lineAnnotationStyleFromTheme = (t: Theme): LineAnnotationStyle => ({
	lineColor: t.annotationLineColor ?? DEFAULT_LINE_ANNOTATION_STYLE.lineColor,
	lineThickness:
		t.annotationLineThickness ?? DEFAULT_LINE_ANNOTATION_STYLE.lineThickness,
	lineOpacity:
		t.annotationLineOpacity ?? DEFAULT_LINE_ANNOTATION_STYLE.lineOpacity,
	lineDash: t.annotationLineDash ?? DEFAULT_LINE_ANNOTATION_STYLE.lineDash,
	lineDasharray: t.annotationLineDasharray ?? null,
})

/** Theme-seeded `connection` slice — see `shapeConfigFromTheme` for why this
 * is a shared builder. `fill` is the built-in default `"line"` (the "Fill
 * polygon" checkbox UNCHECKED): area charts set `fill: "area"` explicitly (via
 * quickStart / the area toggle), and the dot treats `"area"` as a real
 * deviation — so the baseline must be `"line"` or it would dot itself. */
export const connectionConfigFromTheme = (t: Theme): ConnectionConfig => ({
	...DEFAULT_CONNECTION_CONFIG,
	thickness: t.connectionThickness,
})

/** Theme-seeded chord ring-axis defaults: tick marks take the same theme
 * fields the x / y axes seed from, and the spine (the arc along each group's
 * outer edge) takes the POLAR spine fields (see `spineThemeFor`). Shared
 * by the Connection panel and ChordPlot so the drawn axis and the panel's
 * displayed values can't drift; also the dot baseline for the axis's
 * Tickmark / Spine controls. */
export const chordAxisConfigFromTheme = (t: Theme): ChordAxisConfig => ({
	...DEFAULT_CHORD_AXIS_CONFIG,
	tickmarks: {
		color: t.tickmarkColor,
		thickness: t.tickmarkThickness,
		length: t.tickmarkLength,
	},
	spine: spineThemeFor(t, "polar"),
})

/** Theme-seeded `pattern` slice — see `shapeConfigFromTheme` for why this is a
 * shared builder. Nothing in it is theme-driven any more: the theme's
 * `patternBackgroundColor` used to seed `backgroundColor`, but the Pattern
 * panel's Background swatch is gone (2026-11-04) and the stored value is
 * inert, so it is never seeded. The theme parameter stays so callers and
 * the changed-dot baseline keep one shape with the other builders. */
export const patternConfigFromTheme = (_t: Theme): PatternConfig => ({
	...DEFAULT_PATTERN_CONFIG,
	backgroundColor: null,
})

/** Theme-seeded `angle` slice — see `shapeConfigFromTheme` for why this is a
 * shared builder. MUST spread the full `DEFAULT_ANGLE_CONFIG` (which carries
 * radar-axis fields: `tickCount`, `tickLabelAngle`, `spine`, `donutHoleRadius`)
 * so the baseline matches what the Angle panel writes — otherwise those extra
 * keys (absent in the baseline) read as a change and the dot can't be cleared. */
export const angleConfigFromTheme = (t: Theme): AngleConfig => ({
	...DEFAULT_ANGLE_CONFIG,
	minAngle: t.angleMin,
	maxAngle: t.angleMax,
	// Radar spokes / perimeter draw from this spine; seed it from the theme's
	// POLAR spine so new radars follow the theme like the chord ring does
	// (spokes used to stay at DEFAULT_SPINE_CONFIG regardless of theme).
	// EXISTING visuals keep their stored spine — only the dot baseline and
	// new-visual seeding move. Edited under R position → Spine.
	spine: spineThemeFor(t, "polar"),
})

/** The theme's panel border defaults. An unset color falls back to the
 * theme's x spine color, so the frame matches the axis line it extends. */
export const panelBorderFromTheme = (t: Theme): PanelBorderConfig => ({
	enabled: t.panelBorderEnabled ?? DEFAULT_PANEL_BORDER.enabled,
	width: t.panelBorderWidth ?? DEFAULT_PANEL_BORDER.width,
	color: t.panelBorderColor ?? spineThemeFor(t, "x").color,
})

/** Build initial channelConfigs from the user's theme so new visualizations
 * inherit their preferred defaults. */
export const configsFromTheme = (t: Theme): ChannelConfigs => ({
	...EMPTY_CHANNEL_CONFIGS,
	defaultFill: t.defaultFill,
	defaultRadius: t.defaultRadius,
	defaultOpacity: t.defaultOpacity,
	defaultShape: t.defaultShape,
	// `defaultAngle`'s default is 0 (a real value, not "empty"), so the baseline
	// MUST carry it — otherwise setting the angle to its own default (0) reads as
	// `0 ≠ undefined` and the dot can't be cleared. (The other unset default
	// scalars — saturation/brightness/pattern/length — default to null, which
	// the empty-normalization already treats as "unset".)
	defaultAngle: DEFAULT_ANGLE,
	shape: shapeConfigFromTheme(t),
	pattern: patternConfigFromTheme(t),
	categoricalPaletteId: t.defaultCategoricalPaletteId,
	categoricalPalette: resolveCategoricalPalette(t).colors,
	categoricalPalettePatternInks: resolveCategoricalPalette(t).patternInks,
	ordinalPaletteId: t.defaultOrdinalPaletteId,
	ordinalPalette: resolveOrdinalPalette(t).colors,
	ordinalPalettePatternInks: resolveOrdinalPalette(t).patternInks,
	defaultGradientId: t.defaultGradientPalette,
	defaultGradientColors: resolveGradientColors(t),
	patternInkColor: t.patternInkColor,
	// No explicit default-pattern ink: the mark's tile color finds its
	// palette-paired ink, else `patternInkColor` (`resolveDefaultPatternInk`).
	defaultPatternInk: null,
	text: textConfigFromTheme(t),
	length: { minLength: t.lengthMin, maxLength: t.lengthMax },
	angle: angleConfigFromTheme(t),
	area: { minRadius: t.areaMin, maxRadius: t.areaMax },
	saturation: { min: t.saturationMin, max: t.saturationMax },
	brightness: { min: t.brightnessMin, max: t.brightnessMax },
	connection: connectionConfigFromTheme(t),
	// No `background`: the chart background follows the theme live
	// (`resolveChartBackground`) until the chart picks a Custom one.
	panelBorder: panelBorderFromTheme(t),
	x: axisConfigFromTheme(t, "x"),
	y: axisConfigFromTheme(t, "y"),
	r: axisConfigFromTheme(t, "r"),
})

/** Build initial legendConfig from the user's theme. The gradient-bar
 * fields stay null here — they follow the theme live through
 * `resolveGradientBarStyle` — and so does the box background (no
 * `background` = the theme's, `resolveLegendBackground`). */
export const legendConfigFromTheme = (t: Theme): LegendConfig => ({
	...DEFAULT_LEGEND_CONFIG,
	position: t.legendPosition ?? DEFAULT_LEGEND_CONFIG.position,
	orientation: t.legendOrientation ?? DEFAULT_LEGEND_CONFIG.orientation,
	showBorder: t.legendShowBorder ?? DEFAULT_LEGEND_CONFIG.showBorder,
	borderColor: t.legendBorderColor ?? DEFAULT_LEGEND_CONFIG.borderColor,
	borderRadius: t.legendBorderRadius ?? DEFAULT_LEGEND_CONFIG.borderRadius,
	gradientLegendStyle:
		t.legendGradientStyle ?? DEFAULT_LEGEND_CONFIG.gradientLegendStyle,
})

/** Theme-seeded tooltip on/off + hover look. The tooltip-box keys are NOT
 * set here: they're sparse and follow the theme live (`resolveTooltipBox`). */
export const tooltipConfigFromTheme = (t: Theme): TooltipConfig => ({
	...DEFAULT_TOOLTIP_CONFIG,
	enabled: t.tooltipEnabled ?? DEFAULT_TOOLTIP_CONFIG.enabled,
	pointsOnly: t.tooltipPointsOnly ?? DEFAULT_TOOLTIP_CONFIG.pointsOnly,
	hoverEnabled: t.hoverEnabled ?? DEFAULT_TOOLTIP_CONFIG.hoverEnabled,
	legendHighlight:
		t.hoverLegendHighlight ?? DEFAULT_TOOLTIP_CONFIG.legendHighlight,
	hoverRecolor: t.hoverRecolor ?? DEFAULT_TOOLTIP_CONFIG.hoverRecolor,
	hoverHighlightColor:
		t.hoverHighlightColor ?? DEFAULT_TOOLTIP_CONFIG.hoverHighlightColor,
	hoverOutline: t.hoverOutline ?? DEFAULT_TOOLTIP_CONFIG.hoverOutline,
	hoverOutlineColor:
		t.hoverOutlineColor ?? DEFAULT_TOOLTIP_CONFIG.hoverOutlineColor,
	hoverOutlineWidth:
		t.hoverOutlineWidth ?? DEFAULT_TOOLTIP_CONFIG.hoverOutlineWidth,
	hoverFade: t.hoverFade ?? DEFAULT_TOOLTIP_CONFIG.hoverFade,
	hoverFadeAmount: t.hoverFadeAmount ?? DEFAULT_TOOLTIP_CONFIG.hoverFadeAmount,
})

/** Theme-seeded data-table behavior flags. The style fields stay null —
 * they follow the theme live (`resolveDataTableStyle`). `dataTableMaxRows`
 * null is "All", so only `undefined` falls back. */
export const dataTableConfigFromTheme = (t: Theme): DataTableConfig => ({
	...DEFAULT_DATA_TABLE_CONFIG,
	enabled: t.dataTableEnabled ?? DEFAULT_DATA_TABLE_CONFIG.enabled,
	placement: t.dataTablePlacement ?? DEFAULT_DATA_TABLE_CONFIG.placement,
	maxRows:
		t.dataTableMaxRows === undefined
			? DEFAULT_DATA_TABLE_CONFIG.maxRows
			: t.dataTableMaxRows,
	showDownload:
		t.dataTableShowDownload ?? DEFAULT_DATA_TABLE_CONFIG.showDownload,
})

/** Theme-seeded map no-data colors. */
export const mapConfigFromTheme = (t: Theme): MapConfig => ({
	...DEFAULT_MAP_CONFIG,
	noDataFill: t.mapNoDataFill ?? DEFAULT_MAP_CONFIG.noDataFill,
	noDataPatternInk: t.mapNoDataPatternInk ?? DEFAULT_MAP_CONFIG.noDataPatternInk,
})

/** A config slice is "empty" — and therefore not a customization — when it is
 * absent, null, or an object/array with no entries. Treating `{}` / `[]` the
 * same as absent keeps sparse slices (e.g. `colorSlots`, per-category override
 * maps) from reading as changed before the user has actually put anything in
 * them. */
const isEmptyConfigValue = (v: unknown): boolean => {
	if (v === undefined || v === null) return true
	// A missing optional boolean/string field defaults to `false` / `""`, so a
	// saved config that predates the field (value `undefined`) must read as
	// equal to a baseline that carries the explicit default. Treating `false`
	// and `""` as "unset" makes that comparison hold. Toggling a value to a
	// NON-default (e.g. `true`, or a non-empty string) is still detected,
	// because the other side is then non-empty. `0` is intentionally NOT empty
	// — it's a meaningful numeric value (e.g. tickLabelAngle, gapX).
	if (v === false || v === "") return true
	if (Array.isArray(v)) return v.length === 0
	if (typeof v === "object") return Object.keys(v as object).length === 0
	return false
}

/** Deep equality that treats absent / null / `{}` / `[]` as the SAME "empty"
 * value. Critical for comparing a saved config against a freshly-built theme
 * baseline: config shapes gain optional fields over time, so an older visual's
 * slice (e.g. a 3-key `shape` config) must still read as equal to the current
 * baseline (which carries newer empty fields like `fillOverrides: {}`). A plain
 * `JSON.stringify` compare reports those structural-only differences as a
 * change and lights a phantom dot the user can't clear (worse when the panel is
 * disabled in the current chart mode). Order-insensitive for objects. */
const configValuesEqual = (a: unknown, b: unknown): boolean => {
	// `a` is the SAVED value, `b` the theme default. An absent saved field
	// (`undefined`) means "fall back to the default" at render time, so it is
	// never a customization — it equals whatever the default is, regardless of
	// the default's value (`"all"`, `5`, `"none"`, …). This is the general form
	// of the empty-normalization below and the single rule that closes the
	// whole "older save is missing a field the baseline now specifies" class.
	if (a === undefined) return true
	if (isEmptyConfigValue(a) && isEmptyConfigValue(b)) return true
	if (a === b) return true
	const aArr = Array.isArray(a)
	const bArr = Array.isArray(b)
	if (aArr || bArr) {
		if (!aArr || !bArr || a.length !== b.length) return false
		return a.every((x, i) => configValuesEqual(x, b[i]))
	}
	if (typeof a === "object" && typeof b === "object" && a && b) {
		const keys = new Set([...Object.keys(a), ...Object.keys(b)])
		for (const k of keys) {
			if (
				!configValuesEqual(
					(a as Record<string, unknown>)[k],
					(b as Record<string, unknown>)[k]
				)
			) {
				return false
			}
		}
		return true
	}
	return false
}

// ── The encoding-row "changed" dot ─────────────────────────────────────────
//
// MODEL: a dot means "a control in this dropdown is set to something other than
// its DEFAULT" — where default = the value the control shows untouched (the
// theme value for theme-driven controls; a built-in constant for controls the
// theme doesn't model, e.g. stacked-vs-overlay, line-vs-area, tick format).
//
// Each menu DECLARES the controls it owns below, each as { label, changed },
// where `changed` compares the live value to that control's default using the
// SAME default source the panel itself uses (the *FromTheme builders /
// DEFAULT_* constants). This is the single source of truth — the dot can't drift
// from the panels, there's no shared blob to mis-attribute, and a field a menu
// doesn't list simply can't affect its dot. To make the dot track a new control,
// add it here and nowhere else.

type DotControl = { label: string; changed: boolean }
type DotCtx = {
	configs: ChannelConfigs
	theme: Theme
	/** Whether a data field is mapped to THIS channel (some controls only count
	 *  as a deviation when the encoding is active — e.g. a palette colors nothing
	 *  without a hue field). */
	fieldMapped: boolean
	/** The Color (hue) variable: a Line slot that only follows it is the
	 *  seeded state of a line chart, not an edit (`lineSlotFollowsHue`). */
	hueField?: string | null
	/** The per-part targets the current chart's menus show
	 *  (`offeredTargets`, lib/markParts). A stored target outside it is a
	 *  leftover from another chart type — nothing draws it and no control can
	 *  clear it — so it must not light a dot. Omitted = every stored target
	 *  counts (callers that do not know the chart). */
	offered?: OfferedTargets
	/** The chart's intervals as they draw (`resolveIntervalPlan`; null =
	 *  none draw). The Interval panel shows Draw as and Width only while
	 *  they apply, so only then do they count; and the X / Y row the
	 *  intervals run along leaves their Width to the Interval row
	 *  (`axisConfigForDot`). Omitted = a stored Draw-as pick counts, and an
	 *  axis counts all of its config (callers that do not know the chart). */
	interval?: IntervalPlan | null
	/** Where a computed violin / box could draw (`computedOverlayHost`; null =
	 *  nowhere). An X / Y row ignores a violin / box switch stored where it
	 *  cannot draw (`axisConfigForDot`). Omitted = unknown: it counts. */
	overlayHost?: "x" | "y" | null
}

type SizeSectionKind = SizeSection["kind"]

/** A shape config without the thicknesses the Size row owns. */
const withoutThickness = (shape: ShapeConfig): Partial<ShapeConfig> => {
	const {
		outlineWidth: _outline,
		outlineWidthField: _field,
		outlineWidthMeasureSource: _source,
		outlineWidthByValue: _byValue,
		distributionOutlineWidth: _overlay,
		regionOutlineWidth: _region,
		densityCurveOutlineWidth: _curve,
		intervalLineWidth: _interval,
		intervalLineWidthField: _intervalField,
		intervalLineWidthMeasureSource: _intervalSource,
		intervalLineWidthByValue: _intervalByValue,
		...rest
	} = shape
	return rest
}

/** A live value differs from its default. An absent/empty live value falls back
 *  to the default at render time, so it's never a deviation (see
 *  `configValuesEqual`). Exported as `valueChanged` for the panels' subsection /
 *  per-line dots, so those compare the SAME way the top-level dot does. */
const differs = (current: unknown, dflt: unknown): boolean =>
	!configValuesEqual(current, dflt)

export const valueChanged = differs

/** Resolve a palette id to the palette it actually renders as (the named
 *  palette, else the first one — mirrors `resolveCategoricalPalette`). Comparing
 *  RESOLVED identities makes the dot immune to theme migrations that rename a
 *  palette id while keeping the same palette. */
const resolvePaletteId = (
	id: string | undefined,
	palettes: ReadonlyArray<{ id: string }> | undefined
): string | undefined => {
	if (!palettes?.length) return id
	return id && palettes.some((p) => p.id === id) ? id : palettes[0]?.id
}

/** The user picked a palette other than the theme's default (by resolved
 *  identity). */
const palettePicked = (
	storedId: string | undefined,
	defaultId: string | undefined,
	palettes: ReadonlyArray<{ id: string }> | undefined
): boolean =>
	storedId != null &&
	resolvePaletteId(storedId, palettes) !== resolvePaletteId(defaultId, palettes)

/** Per-value color overrides / hand-built gradient / non-default stack mode on a
 *  hue (or outline-hue) scale object. The auto-seeded default scale that field
 *  mapping creates has none of these, so mapping a field never dots. Resolved
 *  stop colors are intentionally ignored (they re-derive from the theme). */
const hueScaleEdited = (hue: HueConfig | undefined): boolean => {
	if (!hue) return false
	if (hue.kind === "categorical") {
		return (
			Object.keys(hue.colors ?? {}).length > 0 ||
			hue.stackMode !== DEFAULT_CATEGORICAL_HUE_CONFIG.stackMode
		)
	}
	return (
		hue.palette === "custom" ||
		(hue.customStops?.length ?? 0) > 0 ||
		(hue.interpolation != null && hue.interpolation !== "rgb") ||
		hue.stackMode !== DEFAULT_QUANTITATIVE_HUE_CONFIG.stackMode
	)
}

/** A non-default opacity scale (range or per-category overrides). The default
 *  scale a field mapping seeds has neither. */
const opacityScaleEdited = (opacity: OpacityConfig | undefined): boolean => {
	if (!opacity) return false
	if (opacity.kind === "quantitative") {
		return (
			opacity.min !== DEFAULT_OPACITY_QUANTITATIVE.min ||
			opacity.max !== DEFAULT_OPACITY_QUANTITATIVE.max
		)
	}
	return Object.keys(opacity.overrides ?? {}).length > 0
}

/** The Color menu's "Outline" subheader for AREA / RADAR charts writes the
 *  outline into the `connection` config (it's the only place that does), so
 *  those edits belong to the Color (hue) dot. Default: null `strokeColor`
 *  ("match fill"), no per-layer overrides, no outline palette. */
const areaOutlineColorEdited = (
	conn: ChannelConfigs["connection"],
	theme: Theme
): boolean => {
	if (!conn) return false
	// A filled area's Line defaults to the categorical palette (beside the
	// fill-palette body), so that pick is the untouched state there.
	const lineAtAreaDefault =
		conn.fill === "area" && conn.linePaletteId === areaLinePaletteId(theme)
	return (
		conn.strokeColor != null ||
		Object.keys(conn.lineColors ?? {}).length > 0 ||
		(conn.linePaletteId != null && !lineAtAreaDefault)
	)
}

/** An X / Y axis config as its row's "changed" dot reads it (and the axis
 *  panel's Distribution dot, so the two agree). While the chart's intervals
 *  run along this axis and its own Distribution is not a box, the box width
 *  scale is the Interval panel's Width (`withIntervalWidth`): nothing in the
 *  axis panel shows it, and the Interval row dots for it — so here it reads
 *  as the theme's. With the axis's computed box on, its Box width shows and
 *  counts as before. `interval` undefined = the chart isn't known: the
 *  stored config as is. */
export const axisConfigForDot = (
	axis: "x" | "y",
	configs: ChannelConfigs,
	theme: Theme,
	interval: IntervalPlan | null | undefined,
	/** Where a computed violin / box COULD draw (`computedOverlayHost`,
	 *  lib/computedOverlay; null = nowhere), when the chart is known. A
	 *  violin / box switch stored on any other axis (left over from swapped
	 *  axes) draws nothing and no control shows it, so here it reads as the
	 *  theme's — the stored value is kept. Undefined = unknown: it counts. */
	overlayHost?: "x" | "y" | null
): AxisConfig | undefined => {
	const stored = configs[axis]
	const cfg =
		stored?.distributionOverlay && overlayHost !== undefined && overlayHost !== axis
			? withoutStaleViolinBox(stored, axisConfigFromTheme(theme, axis))
			: stored
	if (!cfg || !interval || interval.axis !== axis) return cfg
	const overlay = cfg.distributionOverlay
	// The axis's own computed box shows its Box width — unless an interval
	// Box replaces it there, whose Width the same number is.
	if (
		!overlay ||
		(distributionTypeOf(cfg.histogram ?? { enabled: false }, overlay) === "box" && interval.drawAs !== "box")
	)
		return cfg
	const themeScale = axisConfigFromTheme(theme, axis).distributionOverlay.boxWidthScale
	return { ...cfg, distributionOverlay: { ...overlay, boxWidthScale: themeScale } }
}

/** An axis config with its violin / box switch and that overlay's own
 *  options (Show points, Mark mean) read as the theme's — what an axis that
 *  can host no violin / box shows of them: nothing. */
const withoutStaleViolinBox = (cfg: AxisConfig, themeAxis: AxisConfig): AxisConfig => {
	const overlay = cfg.distributionOverlay
	if (!overlay) return cfg
	const base = themeAxis.distributionOverlay
	return {
		...cfg,
		distributionOverlay: {
			...overlay,
			showDensityViolin: base.showDensityViolin,
			showBoxPlot: base.showBoxPlot,
			showPoints: base.showPoints,
			markMean: base.markMean,
		},
	}
}

/** The controls each menu owns, with each control's default folded into
 *  `changed`. THE source of truth for the dot — see the header comment. */
const CHANNEL_DOT_CONTROLS: Record<string, (ctx: DotCtx) => DotControl[]> = {
	// An X / Y row: its axis config, less an interval's Width
	// (`axisConfigForDot`), which the Interval row dots.
	x: ({ configs, theme, interval, overlayHost }) => [
		{
			label: "axis",
			changed: differs(
				axisConfigForDot("x", configs, theme, interval, overlayHost),
				axisConfigFromTheme(theme, "x")
			),
		},
	],
	y: ({ configs, theme, interval, overlayHost }) => [
		{
			label: "axis",
			changed: differs(
				axisConfigForDot("y", configs, theme, interval, overlayHost),
				axisConfigFromTheme(theme, "y")
			),
		},
	],
	r: ({ configs, theme }) => [
		{ label: "axis", changed: differs(configs.r, axisConfigFromTheme(theme, "r")) },
		// The radar spokes' styling is stored on the ANGLE config (the
		// renderer's source) but edited under R position → Spine, so it dots
		// here, not on Angle.
		{
			label: "radar spine",
			changed: differs(configs.angle?.spine, angleConfigFromTheme(theme).spine),
		},
	],
	hue: ({ configs, theme, fieldMapped, hueField, offered }) => [
		{ label: "default fill", changed: differs(configs.defaultFill, theme.defaultFill) },
		// Per-slot deviation, NOT mere presence: the panel writes a well-formed
		// default slot object on any touch (a reset included), which must not dot.
		{
			label: "color slots",
			changed: Object.entries(configs.colorSlots ?? {}).some(
				([key, slot]) =>
					(!offered || offered.color.has(key)) &&
					colorSlotEdited(key as ColorSlotKey, slot, configs, theme, hueField)
			),
		},
		{ label: "fill scale edits", changed: hueScaleEdited(configs.hue) },
		// Conditional fill rules (Color → Fill → "+ Add color rule"): themes
		// carry none, so any rule is an edit; an emptied list is not.
		{
			label: "fill color rules",
			changed: (configs.fillColorRules?.length ?? 0) > 0,
		},
		// Hexbin bin count (the Color panel's "Bins" input). Themes carry no
		// hexbin default, so changed = explicitly set to a non-default value;
		// fresh charts have no `hexbin` config → no dot.
		{
			label: "hexbin bins",
			changed:
				configs.hexbin?.binCount != null &&
				configs.hexbin.binCount !== DEFAULT_HEXBIN_BIN_COUNT,
		},
		{
			label: "palette pick",
			changed:
				fieldMapped &&
				((palettePicked(
					configs.categoricalPaletteId,
					theme.defaultCategoricalPaletteId,
					theme.categoricalPalettes
				) &&
					// A filled area's body defaults to the theme's fill palette.
					!(
						configs.connection?.fill === "area" &&
						configs.categoricalPaletteId === areaFillPalette(theme)?.id
					)) ||
					palettePicked(
						configs.ordinalPaletteId,
						theme.defaultOrdinalPaletteId,
						theme.ordinalPalettes
					)),
		},
		// The Color menu styles the area/radar outline via the connection config.
		{ label: "outline color", changed: areaOutlineColorEdited(configs.connection, theme) },
	],
	outlineHue: ({ configs, theme, fieldMapped }) => [
		{ label: "outline scale edits", changed: hueScaleEdited(configs.outlineHue) },
		// Conditional outline rules (Color → Outline → "+ Add color rule").
		{
			label: "outline color rules",
			changed: (configs.shape?.outlineColorRules?.length ?? 0) > 0,
		},
		{
			label: "outline palette pick",
			changed:
				fieldMapped &&
				(palettePicked(
					configs.outlineCategoricalPaletteId,
					theme.defaultCategoricalPaletteId,
					theme.categoricalPalettes
				) ||
					palettePicked(
						configs.outlineOrdinalPaletteId,
						theme.defaultOrdinalPaletteId,
						theme.ordinalPalettes
					)),
		},
	],
	opacity: ({ configs, theme, fieldMapped, offered }) => [
		{ label: "default opacity", changed: differs(configs.defaultOpacity, theme.defaultOpacity) },
		// Per-slot deviation, NOT mere presence: the panel writes a well-formed
		// default slot object on any touch (a reset included), which must not dot.
		{
			label: "opacity slots",
			changed: Object.entries(configs.opacitySlots ?? {}).some(
				([key, slot]) =>
					(!offered || offered.opacity.has(key)) &&
					opacitySlotEdited(key as OpacitySlotKey, slot, offered?.opacityLevels.get(key))
			),
		},
		// Scale + stacking edits live on `configs.opacity`, which is retained when
		// the Vary-by field is cleared (so remapping restores them) — but with no
		// field the panel shows neither control, so a stale edit must not light a
		// dot the user can't clear (same gating as saturation / brightness).
		{ label: "opacity scale", changed: fieldMapped && opacityScaleEdited(configs.opacity) },
		{
			label: "opacity stacking",
			changed: fieldMapped && (configs.opacity?.stackMode ?? "stack") !== "stack",
		},
	],
	// With no marks drawn (the pure density curve) the Shape menu has no
	// glyph or outline to show a control for.
	// The outline's thickness, the Interval line's and the violin / box
	// strokes' are stored on the shape config but edited (and dotted) under
	// Size.
	shape: ({ configs, theme, offered }) => [
		{
			label: "shape config",
			changed:
				(!offered || offered.parts.marks) &&
				differs(
					configs.shape && withoutThickness(configs.shape),
					withoutThickness(shapeConfigFromTheme(theme))
				),
		},
		{
			label: "default shape",
			changed:
				(!offered || offered.parts.marks) &&
				differs(configs.defaultShape, theme.defaultShape),
		},
	],
	pattern: ({ configs, theme, fieldMapped, offered }) => [
		{ label: "pattern config", changed: differs(configs.pattern, patternConfigFromTheme(theme)) },
		{ label: "default pattern", changed: differs(configs.defaultPattern, null) },
		{ label: "default pattern ink", changed: differs(configs.defaultPatternInk ?? null, null) },
		{ label: "pattern ink color", changed: differs(configs.patternInkColor, theme.patternInkColor) },
		// The violin / box body's "Vary by": absent = Auto. An explicit `null`
		// ("none") is a real pick `differs` would read as unset, so it's
		// tested by presence. Counted only while the chart draws a violin or
		// box — the question the Color menu's Violin / box fill is offered
		// by — so a pick left over on another chart type lights no dot that
		// no control can clear.
		{
			label: "violin / box pattern vary-by",
			changed:
				(!offered || offered.color.has("violinFill")) &&
				configs.pattern?.violinField !== undefined,
		},
		// The Interval fill's own "Vary by", the same way: counted only while
		// the intervals draw a body.
		{
			label: "interval pattern vary-by",
			changed:
				(!offered || offered.color.has("intervalFill")) &&
				configs.pattern?.intervalField !== undefined,
		},
		// The Interval line dash's own "Vary by", the same way: counted only
		// while the intervals draw a stroke.
		{
			label: "interval line dash vary-by",
			changed:
				(!offered || offered.color.has("intervalLine")) &&
				configs.pattern?.intervalLineField !== undefined,
		},
		// Line-dash state the Pattern menu writes onto the CONNECTION config
		// (the line renderers' source): the no-field default dash, the
		// "Fill dash gaps" choice, and the "Apply pattern to range" window.
		{
			label: "default line dash",
			changed:
				(configs.connection?.defaultDashPattern ?? "solid") !== "solid" ||
				(configs.connection?.customDashPattern ?? null) !== null,
		},
		// The gap fill, gap colors and range style a dash, and the panel shows
		// them only while one can draw (`lineDashInEffect`); the range is
		// further hidden (and ignored by the renderers) while a Pattern
		// variable is mapped. Left behind on a solid line they are not edits.
		{
			label: "dash gap fill",
			changed:
				lineDashInEffect(configs, fieldMapped) &&
				(configs.connection?.dashGapFill ?? null) !== null,
		},
		{
			label: "dash gap colors",
			changed:
				lineDashInEffect(configs, fieldMapped) &&
				(!isEmptyConfigValue(configs.connection?.dashAlternateColors) ||
					(configs.connection?.dashGapColor ?? null) !== null),
		},
		{
			label: "dash range",
			changed:
				!fieldMapped &&
				lineDashInEffect(configs, fieldMapped) &&
				differs(
					{ ...DEFAULT_DASH_RANGE, ...configs.connection?.dashRange },
					DEFAULT_DASH_RANGE
				),
		},
		// The Interval line's dash follow-ons, on the INTERVAL config: the same
		// rule — counted while the intervals draw a stroke and its dash can
		// draw (`intervalLineDashInEffect`), the range only while the dash
		// varies by nothing.
		...(() => {
			const shown = !offered || offered.color.has("intervalLine")
			const varies = intervalLineDashVaries(configs.pattern, fieldMapped)
			const live = shown && intervalLineDashInEffect(configs.pattern, varies)
			const iv = configs.interval
			return [
				{ label: "interval line dash gap fill", changed: live && iv?.dashGapFill === true },
				{
					label: "interval line dash gap colors",
					changed:
						live &&
						((iv?.dashGapColor ?? null) !== null || !isEmptyConfigValue(iv?.dashAlternateColors)),
				},
				{
					label: "interval line dash range",
					changed:
						live && !varies && differs({ ...DEFAULT_DASH_RANGE, ...iv?.dashRange }, DEFAULT_DASH_RANGE),
				},
			]
		})(),
	],
	// Area / saturation / brightness panels show DIFFERENT controls depending on
	// whether a field is mapped (min/max range + stacking vs a single default),
	// so each dot is gated to the state where its control is actually visible —
	// a deviation the current panel can't clear must not light the dot.
	//
	// The Size row also holds every THICKNESS, one section per stroke the
	// chart draws (`sizeSections`, lib/markParts). Each is stored with the
	// part it belongs to (the shape, connection, length and x-axis configs)
	// and dots here, where its control is; a thickness whose stroke the chart
	// does not draw has no control to clear it and does not dot.
	area: ({ configs, theme, fieldMapped, offered }) => {
		const section = (kind: SizeSectionKind) => offered?.size.get(kind)
		const shown = (kind: SizeSectionKind): boolean => !offered || !!section(kind)
		const line = section("line")
		const c = configs.connection
		return [
			{
				label: "size range",
				changed:
					fieldMapped &&
					differs(configs.area, { minRadius: theme.areaMin, maxRadius: theme.areaMax }),
			},
			{
				label: "default radius",
				// Point size shows only where points are drawn.
				changed:
					!fieldMapped &&
					(!offered || offered.parts.points) &&
					differs(configs.defaultRadius, theme.defaultRadius),
			},
			{
				label: "outline thickness",
				changed:
					shown("outline") &&
					(differs(configs.shape?.outlineWidth, theme.outlineWidth) ||
						!!configs.shape?.outlineWidthField ||
						!!configs.shape?.outlineWidthMeasureSource),
			},
			// A per-level thickness ("Vary by") is a real change too — where
			// the chart's lines can take one.
			{
				label: "line thickness",
				changed:
					(!offered || !!line) &&
					(differs(c?.thickness, theme.connectionThickness) ||
						((!offered || !!line?.varyBy) &&
							(!!c?.thicknessField || Object.keys(c?.thicknessByValue ?? {}).length > 0))),
			},
			{
				label: "stem thickness",
				changed: shown("stem") && c?.stemThickness != null,
			},
			{
				label: "density curve thickness",
				changed:
					shown("densityOutline") &&
					(configs.shape?.densityCurveOutlineWidth ?? DEFAULT_DENSITY_CURVE_WIDTH) !==
						DEFAULT_DENSITY_CURVE_WIDTH,
			},
			{
				label: "segment thickness",
				changed:
					shown("segment") &&
					((configs.length?.segmentThickness ?? DEFAULT_SEGMENT_THICKNESS) !==
						DEFAULT_SEGMENT_THICKNESS ||
						!!configs.length?.segmentThicknessField),
			},
			// Untouched it follows its Draw as (`intervalLineDefaultWidth`);
			// any value of its own is an edit, and so is a "Vary by".
			{
				label: "interval line thickness",
				changed:
					shown("intervalLine") &&
					(configs.shape?.intervalLineWidth != null ||
						!!configs.shape?.intervalLineWidthField ||
						!!configs.shape?.intervalLineWidthMeasureSource),
			},
			{
				label: "violin / box outline thickness",
				changed:
					shown("violinOutline") &&
					differs(
						configs.shape?.distributionOutlineWidth,
						DEFAULT_SHAPE_CONFIG.distributionOutlineWidth
					),
			},
			{
				label: "region outline thickness",
				changed: shown("regionOutline") && configs.shape?.regionOutlineWidth != null,
			},
			{
				label: "regression line thickness",
				changed:
					shown("regressionLine") &&
					differs(
						configs.x?.regression?.strokeWidth,
						(axisConfigFromTheme(theme, "x").regression ?? DEFAULT_REGRESSION_CONFIG).strokeWidth
					),
			},
		]
	},
	length: ({ configs, theme }) => [
		{
			label: "length range",
			// barGapPx is excluded — it has its own entry below, so a set gap
			// doesn't masquerade as a range edit in the changed-dot diagnostics.
			changed: differs(
				configs.length && {
					minLength: configs.length.minLength,
					maxLength: configs.length.maxLength,
				},
				{ minLength: theme.lengthMin, maxLength: theme.lengthMax }
			),
		},
		{ label: "bar gap", changed: (configs.length?.barGapPx ?? null) !== null },
		// "Draw as" (x + y + length): bars is the opt-in; segments the default.
		{ label: "draw as", changed: configs.length?.render === "bars" },
		{ label: "default length", changed: differs(configs.defaultLength, null) },
		// (The segments' thickness dots under Size, where it is edited.)
		{
			label: "segment line cap",
			changed: (configs.length?.segmentLineCap ?? "round") !== "round",
		},
	],
	angle: ({ configs, theme, offered }) => [
		{
			label: "angle config",
			// Minus the spine, which dots R position (see `r` above).
			changed: differs(
				configs.angle && { ...configs.angle, spine: undefined },
				{ ...angleConfigFromTheme(theme), spine: undefined }
			),
		},
		{
			label: "default angle",
			// The unmapped angle shows only where marks turn (glyphs, segments).
			changed:
				(!offered || offered.parts.turns) &&
				differs(configs.defaultAngle, DEFAULT_ANGLE),
		},
	],
	saturation: ({ configs, theme, fieldMapped, offered }) => [
		{
			label: "saturation range",
			changed:
				fieldMapped &&
				differs(
					configs.saturation && { min: configs.saturation.min, max: configs.saturation.max },
					{ min: theme.saturationMin, max: theme.saturationMax },
				),
		},
		{
			label: "saturation per-category",
			changed:
				fieldMapped &&
				Object.keys(configs.saturation?.overrides ?? {}).length > 0,
		},
		{
			label: "saturation stacking",
			changed: fieldMapped && (configs.saturation?.stackMode ?? "stack") !== "stack",
		},
		{
			label: "default saturation",
			changed: !fieldMapped && differs(configs.defaultSaturation, null),
		},
		{
			label: "saturation slots",
			changed: Object.entries(configs.saturationSlots ?? {}).some(
				([key, slot]) =>
					(!offered || offered.modulation.has(key)) && modulationSlotEdited(slot)
			),
		},
	],
	brightness: ({ configs, theme, fieldMapped, offered }) => [
		{
			label: "brightness range",
			changed:
				fieldMapped &&
				differs(
					configs.brightness && { min: configs.brightness.min, max: configs.brightness.max },
					{ min: theme.brightnessMin, max: theme.brightnessMax },
				),
		},
		{
			label: "brightness per-category",
			changed:
				fieldMapped &&
				Object.keys(configs.brightness?.overrides ?? {}).length > 0,
		},
		{
			label: "brightness stacking",
			changed: fieldMapped && (configs.brightness?.stackMode ?? "stack") !== "stack",
		},
		{
			label: "default brightness",
			changed: !fieldMapped && differs(configs.defaultBrightness, null),
		},
		{
			label: "brightness slots",
			changed: Object.entries(configs.brightnessSlots ?? {}).some(
				([key, slot]) =>
					(!offered || offered.modulation.has(key)) && modulationSlotEdited(slot)
			),
		},
	],
	connection: ({ configs, theme, fieldMapped, offered }) => {
		const c = configs.connection
		// The line's controls show only while a line is drawn; the stem
		// control needs marks. (The line's thickness dots under Size.)
		const lineDrawn = !offered || offered.parts.line
		const marksDrawn = !offered || offered.parts.marks
		return [
			// "Fill area under line" and point-sampling controls only APPEAR in the panel
			// when a connection field is mapped (the Polygon / sampling sections are
			// gated on it). Without one, `fill: "area"` is the chart TYPE, not a
			// dropdown edit the user can clear here → don't dot. With a connection
			// field, checking Fill-polygon ("line"→"area") is a real change.
			{
				label: "fill polygon",
				changed:
					fieldMapped &&
					(c?.fill ?? DEFAULT_CONNECTION_CONFIG.fill) !== DEFAULT_CONNECTION_CONFIG.fill,
			},
			{ label: "line cap", changed: lineDrawn && (c?.lineCap ?? "round") !== "round" },
			// "Smooth line": off (0) is the untouched state, as the panel reads it.
			{ label: "line smoothing", changed: lineDrawn && (c?.smoothing ?? 0) > 0 },
			{
				label: "point sampling",
				changed: fieldMapped && (c?.pointSampling ?? "all") !== "all",
			},
			// Lollipop "connect to axis" is a scatter control, available without a
			// connection field, so it isn't gated.
			{ label: "axis stem", changed: marksDrawn && (c?.axisStem ?? "none") !== "none" },
			// Packed-circles nesting: picking an ID column is a real edit (the
			// theme default is null = one grouping level). Gated on a mapped
			// connection field because the control only appears with one.
			{
				label: "hierarchy id column",
				changed: fieldMapped && !!c?.hierarchyIdField,
			},
			// Flow target column: picking one is a real edit (the default is
			// null = auto-detect). Gated on a mapped connection like the id
			// column — the control only appears with one. Known wrinkle: a
			// stored target EQUAL to the connection field (swap, then remap
			// connection in the shelf) resolves as Auto and the panel shows
			// Auto, but still dots here — this context has no field NAME to
			// compare against. Rare, self-heals on the next explicit pick.
			{
				label: "flow target column",
				changed: fieldMapped && !!c?.flowTargetField,
			},
			// Hierarchy layout: switching off packed circles (the default) is
			// a real edit. Not gated on a mapped connection — the layout
			// applies to the flat (area-only) signature too.
			{
				label: "hierarchy layout",
				changed: (c?.hierarchyLayout ?? "pack") !== "pack",
			},
			// Chord axis: showing it is a real edit, and so is any Ticks /
			// Tick Labels / Spine customization left behind while it's
			// toggled off (the panel keeps those so re-enabling restores
			// them — they still count as customization). Tickmarks / spine
			// compare against the THEME baseline: the panel seeds untouched
			// fields from `chordAxisConfigFromTheme`, so their mere presence
			// isn't a deviation.
			{
				label: "chord axis",
				changed: (() => {
					const ax = c?.chordAxis
					if (!ax) return false
					const themeAx = chordAxisConfigFromTheme(theme)
					return (
						ax.enabled ||
						ax.tickCount !== DEFAULT_CHORD_AXIS_CONFIG.tickCount ||
						ax.customFormat !== "" ||
						ax.labelEvery !== DEFAULT_CHORD_AXIS_CONFIG.labelEvery ||
						(ax.tickmarks !== undefined &&
							differs(ax.tickmarks, themeAx.tickmarks)) ||
						!!ax.tickLabelFont ||
						!!ax.verticalLabels ||
						(ax.spine !== undefined && differs(ax.spine, themeAx.spine))
					)
				})(),
			},
		]
	},
	text: ({ configs, theme }) => [
		{ label: "text config", changed: differs(configs.text, textConfigFromTheme(theme)) },
	],
	// Interval: the variables and the From / To pairs are the ENCODING (as
	// with Facet) and never dot. Draw as dots like Length's: a pick off the
	// auto value, while the control shows. Width is the measure axis's box
	// width scale, edited here too, so it dots while this panel shows it.
	interval: ({ configs, interval }) => [
		{
			label: "draw as",
			changed:
				interval === undefined
					? configs.interval?.drawAs !== undefined
					: intervalDrawAsEdited(interval, configs),
		},
		{
			label: "width",
			changed:
				!!interval &&
				intervalHasWidth(interval.drawAs) &&
				(configs[interval.axis]?.distributionOverlay?.boxWidthScale ?? 1) !== 1,
		},
		// The Interval line's cap, shown (and counted) only where its ends are
		// free (`intervalLineCapShown`).
		{
			label: "line cap",
			changed:
				(interval === undefined || (!!interval && intervalLineCapShown(interval.drawAs))) &&
				(configs.interval?.lineCap ?? "round") !== "round",
		},
	],
	// facet / facetRow / facetCol: faceting is an ENCODING, not a styling menu —
	// intentionally no entry, so those rows never dot.
}

/** Returns true when any control in the channel's dropdown is set to a
 *  non-default value (its "changed" dot). See `CHANNEL_DOT_CONTROLS`. */
export const channelHasCustomization = (
	channel: string,
	configs: ChannelConfigs,
	theme: Theme,
	fieldMapped = false,
	hueField: string | null = null,
	offered?: OfferedTargets,
	interval?: IntervalPlan | null,
	overlayHost?: "x" | "y" | null
): boolean => {
	const spec = CHANNEL_DOT_CONTROLS[channel]
	return spec
		? spec({ configs, theme, fieldMapped, hueField, offered, interval, overlayHost }).some((c) => c.changed)
		: false
}

/** DEV diagnostic: the labels of the controls that are non-default for this
 *  channel — exactly what's lighting the dot. Not used in production. */
export const explainChannelCustomization = (
	channel: string,
	configs: ChannelConfigs,
	theme: Theme,
	fieldMapped = false,
	hueField: string | null = null,
	offered?: OfferedTargets,
	interval?: IntervalPlan | null,
	overlayHost?: "x" | "y" | null
): string[] => {
	const spec = CHANNEL_DOT_CONTROLS[channel]
	if (!spec) return []
	return spec({ configs, theme, fieldMapped, hueField, offered, interval, overlayHost })
		.filter((c) => c.changed)
		.map((c) => c.label)
}

// ── The Legend section "changed" dot ───────────────────────────────────────
//
// Same model as the encoding-row dot above, applied to the Legend sidebar
// section: a group's dot lights when a legend setting it owns differs from the
// theme baseline (`legendConfigFromTheme`, the exact config a fresh chart is
// seeded with — see `saveVisual`). Grouped so each `CollapsibleSubsection` in
// LegendPanel maps to one group, and the section header dots when ANY group
// does. Compared with the SAME `differs`/empty-normalizing logic the encoding
// dots use, so a fresh chart shows no dots. Add a new control here and nowhere
// else to make the dot track it.

/** One legend subsection's worth of controls. Each value maps to a
 *  `CollapsibleSubsection` in LegendPanel. Swatch-drawing legend sections
 *  each get their own subsection, so their settings dot per channel
 *  (`swatch:hue`, `swatch:pattern`, …); a combined subsection ("Brightness ·
 *  Pattern") lights when ANY of its member channels' groups do. */
export type LegendDotGroup =
	| "shown"
	| "properties"
	| "box"
	| "text"
	| "formatting"
	| "gradient"
	| "auxSwatch"
	| `swatch:${SwatchShapeChannel}`
	| "shapeSwatch"

/** The keys a swatch setting may sit under: every shelf channel (so the
 *  global outline's fallback lights each), every key stored on either side,
 *  old keys included (`lib/legend/entryKeys`). */
const swatchKeysOf = (
	cfg: Pick<LegendConfig, SwatchMapKey>,
	base: Pick<LegendConfig, SwatchMapKey>
): SwatchShapeChannel[] => {
	const keys = new Set<string>(LEGEND_CHANNELS)
	for (const map of SWATCH_MAPS) {
		for (const k of Object.keys(cfg[map] ?? {})) keys.add(k)
		for (const k of Object.keys(base[map] ?? {})) keys.add(k)
	}
	return [...keys] as SwatchShapeChannel[]
}
type SwatchMapKey = "swatchShapes" | "swatchSizes" | "swatchColors" | "swatchOutlineColors" | "swatchOutlineWidths"
const SWATCH_MAPS: readonly SwatchMapKey[] = [
	"swatchShapes",
	"swatchSizes",
	"swatchColors",
	"swatchOutlineColors",
	"swatchOutlineWidths",
]

/** Which legend subsections deviate from the theme baseline. */
export const explainLegendCustomization = (
	cfg: LegendConfig,
	theme: Theme
): Set<LegendDotGroup> => {
	const base = legendConfigFromTheme(theme)
	// X / Y only count once the legend floats at them (an X or a Y typed on
	// a preset turns it into `inside`, which the position row dots too) — a
	// coord left over under a preset isn't a visible deviation.
	const isInside = (cfg.position ?? base.position) === "inside"
	const controls: Array<{ group: LegendDotGroup; changed: boolean }> = [
		{ group: "shown", changed: differs(cfg.enabled, base.enabled) },
		{ group: "shown", changed: !isEmptyConfigValue(cfg.hidden) },
		{ group: "shown", changed: (cfg.order?.length ?? 0) > 0 },
		{ group: "shown", changed: cfg.separate === true },
		// Each legend's own settings, while legends are formatted separately.
		...(cfg.separate === true
			? Object.values(cfg.perLegend ?? {}).flatMap(
					(own): Array<{ group: LegendDotGroup; changed: boolean }> => [
						{
							group: "properties",
							changed:
								own.position !== undefined ||
								own.width !== undefined ||
								own.height !== undefined ||
								own.orientation !== undefined ||
								own.columns !== undefined ||
								own.columnGap !== undefined,
						},
						{
							group: "box",
							changed:
								own.showBorder !== undefined ||
								own.borderColor !== undefined ||
								own.borderRadius !== undefined ||
								own.background !== undefined ||
								Object.keys(own.padding ?? {}).length > 0,
						},
						{
							group: "text",
							changed:
								Object.keys(own.textFont ?? {}).length > 0 ||
								own.textAlign !== undefined ||
								own.gradientBarLabelAlign !== undefined,
						},
					]
				)
			: []),
		{ group: "properties", changed: differs(cfg.position, base.position) },
		{ group: "properties", changed: differs(cfg.orientation, base.orientation) },
		{ group: "properties", changed: isInside && differs(cfg.insideX, base.insideX) },
		{ group: "properties", changed: isInside && differs(cfg.insideY, base.insideY) },
		// `widthUnit` / `heightUnit` are display-only (px stays truth), so only
		// the width / height dot.
		{ group: "properties", changed: differs(cfg.width, base.width) },
		{ group: "properties", changed: differs(cfg.height, base.height) },
		{ group: "box", changed: differs(cfg.showBorder, base.showBorder) },
		{ group: "box", changed: differs(cfg.borderColor, base.borderColor) },
		{ group: "box", changed: differs(cfg.borderRadius, base.borderRadius) },
		// The background follows the theme live: only a Custom pick dots.
		{ group: "box", changed: cfg.background != null },
		// Margins are sparse and inherit the theme live, so a set side dots
		// only when it differs from what it would inherit.
		...LEGEND_SIDES.map((side) => {
			const px = cfg.padding?.[side]
			return {
				group: "box" as const,
				changed:
					px != null &&
					px !==
						inheritedLegendPadding(
							legendPaddingPosition({
								position: cfg.position ?? base.position,
								insideFrom: cfg.insideFrom,
							}),
							theme.legendPadding,
							side,
						),
			}
		}),
		{ group: "properties", changed: differs(cfg.columns, base.columns) },
		{ group: "properties", changed: differs(cfg.columnGap, base.columnGap) },
		{
			group: "gradient",
			changed: differs(cfg.gradientLegendStyle, base.gradientLegendStyle),
		},
		{
			group: "gradient",
			changed: Object.keys(cfg.gradientLegendStyles ?? {}).length > 0,
		},
		{
			group: "gradient",
			changed: differs(cfg.gradientBarLength, base.gradientBarLength),
		},
		{
			group: "gradient",
			changed: differs(cfg.gradientBarThickness, base.gradientBarThickness),
		},
		{
			group: "gradient",
			changed: differs(cfg.gradientBarRadius, base.gradientBarRadius),
		},
		{
			group: "gradient",
			changed: differs(cfg.gradientBarBorderWidth, base.gradientBarBorderWidth),
		},
		{
			group: "gradient",
			changed: differs(cfg.gradientBarBorderColor, base.gradientBarBorderColor),
		},
		{
			group: "gradient",
			changed: differs(cfg.gradientBarTickLength, base.gradientBarTickLength),
		},
		{
			group: "gradient",
			changed: differs(cfg.gradientBarTickThickness, base.gradientBarTickThickness),
		},
		{
			group: "gradient",
			changed: differs(cfg.gradientBarTickColor, base.gradientBarTickColor),
		},
		// "Legend text": the per-visual entry-label font override is sparse, so
		// any key in it is a deviation from the theme's legend-text defaults.
		{ group: "text", changed: !isEmptyConfigValue(cfg.textFont) },
		{ group: "text", changed: differs(cfg.textAlign, base.textAlign) },
		{ group: "formatting", changed: !isEmptyConfigValue(cfg.channels) },
		{
			group: "text",
			changed: differs(cfg.gradientBarLabelAlign, base.gradientBarLabelAlign),
		},
		{
			group: "auxSwatch",
			changed: differs(cfg.auxLegendSwatchColor, base.auxLegendSwatchColor),
		},
		{
			group: "auxSwatch",
			changed: differs(cfg.auxLegendSwatchStroke, base.auxLegendSwatchStroke),
		},
		{
			group: "auxSwatch",
			changed: differs(cfg.auxLegendSwatchShape, base.auxLegendSwatchShape),
		},
		{
			group: "auxSwatch",
			changed: differs(
				cfg.auxLegendSwatchStrokeWidth,
				base.auxLegendSwatchStrokeWidth
			),
		},
		// Per-section swatch controls (shape / size / outline), keyed by the
		// channel that leads the legend section. Each swatch subsection in the
		// panel dots when its own channel's entries deviate. A stored `null`
		// swatch shape reads as unchanged (null IS the default rectangle).
		...swatchKeysOf(cfg, base).flatMap(
			(ch): Array<{ group: LegendDotGroup; changed: boolean }> => [
				{
					group: `swatch:${ch}`,
					changed: differs(cfg.swatchShapes?.[ch], base.swatchShapes?.[ch]),
				},
				{
					group: `swatch:${ch}`,
					changed: differs(cfg.swatchSizes?.[ch], base.swatchSizes?.[ch]),
				},
				{
					group: `swatch:${ch}`,
					changed: differs(cfg.swatchColors?.[ch], base.swatchColors?.[ch]),
				},
				{
					group: `swatch:${ch}`,
					changed: differs(
						cfg.swatchOutlineColors?.[ch],
						base.swatchOutlineColors?.[ch]
					),
				},
				{
					group: `swatch:${ch}`,
					changed: differs(
						cfg.swatchOutlineWidths?.[ch],
						base.swatchOutlineWidths?.[ch]
					),
				},
				// The legacy GLOBAL outline color/width is every section's
				// fallback, so it lights each swatch subsection — except the
				// shape legend, whose glyphs don't take the swatch outline.
				{
					group: `swatch:${ch}`,
					changed:
						ch !== "shape" &&
						differs(cfg.swatchOutlineColor, base.swatchOutlineColor),
				},
				{
					group: `swatch:${ch}`,
					changed:
						ch !== "shape" &&
						differs(cfg.swatchOutlineWidth, base.swatchOutlineWidth),
				},
			]
		),
		// Legacy global hue swatch shape/size (pre-per-section saves).
		{
			group: "swatch:hue",
			changed: differs(cfg.hueLegendSwatchShape, base.hueLegendSwatchShape),
		},
		{
			group: "swatch:hue",
			changed: differs(cfg.hueLegendSwatchSize, base.hueLegendSwatchSize),
		},
		// The aux swatch color is also editable from the opacity / saturation /
		// brightness swatch subsections, so it lights those dots as well.
		...(["saturation", "brightness", "opacity"] as const).map(
			(ch): { group: LegendDotGroup; changed: boolean } => ({
				group: `swatch:${ch}`,
				changed: differs(cfg.auxLegendSwatchColor, base.auxLegendSwatchColor),
			})
		),
		{
			group: "swatch:pattern",
			changed: differs(cfg.patternLegendBgColor, base.patternLegendBgColor),
		},
		{
			group: "swatch:pattern",
			changed: differs(cfg.patternLegendInkColor, base.patternLegendInkColor),
		},
		{
			group: "shapeSwatch",
			changed: differs(cfg.shapeLegendFillColor, base.shapeLegendFillColor),
		},
		{
			group: "shapeSwatch",
			changed: differs(cfg.shapeLegendStrokeColor, base.shapeLegendStrokeColor),
		},
		{
			group: "shapeSwatch",
			changed: differs(cfg.shapeLegendStrokeWidth, base.shapeLegendStrokeWidth),
		},
	]
	const out = new Set<LegendDotGroup>()
	for (const c of controls) if (c.changed) out.add(c.group)
	return out
}

/** Any legend deviation → the sidebar "Legend" section header shows a dot. */
export const legendHasCustomization = (
	cfg: LegendConfig,
	theme: Theme
): boolean => explainLegendCustomization(cfg, theme).size > 0

/** Build initial labelsConfig from the user's theme. */
export const labelsFromTheme = (t: Theme): LabelsConfig => ({
	...DEFAULT_LABELS_CONFIG,
	baseFont: {
		titles: {
			family: t.titleFontFamily,
			primarySize: t.titlePrimarySize,
			subtitleSize: t.titleSubtitleSize,
			secondarySize: t.titleSecondarySize,
			color: t.titleFontColor,
			// The numeric weight wins when set; older themes only carry the
			// boolean bold flag, which maps onto the numeric weight model
			// (bold → 700, otherwise inherit the slot default).
			weight: t.titleFontWeight ?? (t.titleFontBold ? 700 : undefined),
			// Per-slot weights / families refine individual title tiers; unset
			// falls back to the shared values at resolve time (resolveTitleFont).
			subtitleWeight: t.subtitleFontWeight,
			secondaryWeight: t.axisTitleFontWeight,
			legendWeight: t.legendTitleFontWeight,
			subtitleFamily: t.subtitleFontFamily,
			secondaryFamily: t.axisTitleFontFamily,
			legendFamily: t.legendTitleFontFamily,
			// Axis / facet title color + style; unset follows the Main title.
			secondaryColor: t.axisTitleFontColor,
			secondaryItalic: t.axisTitleFontItalic,
			secondaryUnderline: t.axisTitleFontUnderline,
			// Legend section title color / size / style; unset follows the
			// Main title (size follows the Axis title size).
			legendColor: t.legendTitleFontColor,
			legendSize: t.legendTitleFontSize,
			legendItalic: t.legendTitleFontItalic,
			legendUnderline: t.legendTitleFontUnderline,
			// Chart-title prefix defaults; unset follows the resolved title
			// font (resolveTitlePrefixFont).
			prefixFamily: t.titlePrefixFontFamily,
			prefixColor: t.titlePrefixFontColor,
			prefixSize: t.titlePrefixFontSize,
			prefixWeight: t.titlePrefixFontWeight,
			prefixItalic: t.titlePrefixFontItalic,
			prefixUnderline: t.titlePrefixFontUnderline,
			// Base alignments for title / subtitle / legend titles — the layer
			// under per-visual titleAlignments (titleAlignmentOf).
			primaryAlignment: t.titleAlignment,
			subtitleAlignment: t.subtitleAlignment,
			legendAlignment: t.legendTitleAlignment,
			italic: t.titleFontItalic ?? false,
			underline: t.titleFontUnderline ?? false,
		},
		text: {
			family: t.textFontFamily,
			size: t.textFontSize,
			color: t.textFontColor,
			weight: t.textFontWeight ?? (t.textFontBold ? 700 : undefined),
			italic: t.textFontItalic ?? false,
			underline: t.textFontUnderline ?? false,
			// Legend entry-label overrides; unset falls back to the shared
			// fields above at resolve time (resolveLegendTextFont).
			legendFamily: t.legendTextFontFamily,
			legendSize: t.legendTextFontSize,
			legendWeight: t.legendTextFontWeight,
			legendColor: t.legendTextColor,
			legendItalic: t.legendTextFontItalic,
			legendUnderline: t.legendTextFontUnderline,
		},
	},
})
