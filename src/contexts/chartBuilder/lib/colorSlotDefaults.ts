import { color as parseColor } from "d3-color"

import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_CONNECTION_CONFIG,
	type ChannelConfigs,
	type ColorSlotConfig,
	type ColorSlotKey,
	type ColorSlots,
	type HueConfig,
	type IntervalDrawAs,
} from "./channelConfig"
import type { ChartModeDef } from "./chartModes/types"
import { COLOR_SLOT_DEFS, densityCurveFillOn, legacySlotColor } from "./colorSlots"
import { buildQuantHueConfigFromTheme } from "./hueDefaults"
import { resolveIntervalDrawAs } from "./intervals"
import {
	CATEGORICAL_HUE_PALETTE,
	DIVERGING_PRESET_PALETTES,
	PALETTE_INTERPOLATORS,
	modulateColor,
} from "./scales"
import { seedColorSlot } from "./seedColorSlot"
import { areaFillPalette, resolveCategoricalPalette } from "./themeConfig"
import type { Encodings, FieldType, Theme } from "./types"

/** Color slots whose UNTOUCHED state varies by the Color variable instead of
 * drawing one color. Fills seed the theme's FILL palette (pale bodies under
 * the marks); the violin / box outline and the Interval line seed the Color
 * mapping's own palette, so they draw in the marks' colors. With no Color
 * variable, the fills take the fill-palette color analogous to the marks'
 * single color (and the Interval line the marks' color itself). The
 * Interval fill is never its line's own color: where the theme has no
 * fill-palette twin it takes a computed pale tint (`paleTint`).
 *
 * The rule behind the fills: **a body under a line or under points, left
 * on Auto, takes the theme's fill palette** — an interval's band, bar or
 * box, a violin / box, a density curve's fill, a radar polygon, a
 * confidence band (and a filled area, whose fill is the Color mapping
 * itself: `withAreaPaletteDefaults`). */
export const COLOR_FOLLOWING_SLOTS = [
	"violinFill",
	"violinStroke",
	"densityCurveFill",
	"polygonFill",
	"regressionCiFill",
	"intervalFill",
	"intervalLine",
] as const satisfies readonly ColorSlotKey[]

export type ColorFollowingSlot = (typeof COLOR_FOLLOWING_SLOTS)[number]

export const isColorFollowingSlot = (key: ColorSlotKey): key is ColorFollowingSlot =>
	(COLOR_FOLLOWING_SLOTS as readonly ColorSlotKey[]).includes(key)

/** The category field of each ACTIVE violin / box overlay: the field on the
 * axis opposite the overlay's value axis ("" for the single-variable shape,
 * which has no categories). */
const overlayCategoryFields = (
	encodings: Pick<Encodings, "x" | "y">,
	configs: ChannelConfigs
): string[] => {
	const out: string[] = []
	for (const valueAxis of ["x", "y"] as const) {
		const ov = configs[valueAxis]?.distributionOverlay
		if (!ov || (!ov.showDensityViolin && !ov.showBoxPlot)) continue
		const other = valueAxis === "x" ? encodings.y : encodings.x
		out.push(other?.field ?? "")
	}
	return out
}

const norm = (c: string): string => c.trim().toLowerCase()

/** The theme fill palette's twin of a mark color: when `color` is an entry
 * of the categorical palette (the visual's, else the theme default), the
 * fill palette's entry at the same position — a pale version of it. `null`
 * when the theme sets no fill palette or the color isn't a palette entry.
 * What a body under a mark of that color fills with (the Interval fill with
 * nothing on Color; with no twin it takes `paleTint`). */
export const fillPaletteTwin = (
	color: string,
	configs: ChannelConfigs,
	theme: Theme
): string | null => {
	const fillPal = theme.defaultFillPaletteId
		? theme.categoricalPalettes.find((p) => p.id === theme.defaultFillPaletteId)
		: undefined
	if (!fillPal || fillPal.colors.length === 0) return null
	const markColor = norm(color)
	for (const pal of [configs.categoricalPalette, resolveCategoricalPalette(theme).colors]) {
		const pos = pal?.findIndex((c) => norm(c) === markColor) ?? -1
		if (pos >= 0) return fillPal.colors[pos % fillPal.colors.length] ?? null
	}
	return null
}

/** How far a COMPUTED pale twin lifts its color: a level on the Brightness
 * dial (`modulateColor`, lib/scales — 0.5 is the color itself, 1 white).
 * At 0.85 the twin is what the color draws as at 0.3 opacity on white
 * (`#EF476F` → `#FAC8D4`), which is also the shipped themes' own pale
 * tints (`#FFD166` → `#FFF1D1`), so an outline and a median line in the
 * full color stay plain against the body on a light or a dark chart. */
export const PALE_TINT_BRIGHTNESS = 0.85

/** A pale version of `color`, computed: its lightness lifted toward white
 * by the Brightness dial (`PALE_TINT_BRIGHTNESS`), hue kept. What an opaque
 * body under marks of that color fills with when the theme has no fill
 * palette to twin it from (`fillPaletteTwin`). A string that isn't a color
 * comes back as it is. */
export const paleTint = (color: string): string => {
	const parsed = parseColor(color)
	return parsed && parsed.displayable() ? modulateColor(color, null, PALE_TINT_BRIGHTNESS) : color
}

/** Stops sampled from a preset gradient when its pale version is computed:
 * enough that the ramp keeps its path. */
const PALE_PRESET_STOPS = 9

/** A gradient's pale version — every color it draws through, `paleTint`ed.
 * A preset (viridis, a diverging ramp) has no stops of its own, so its
 * colors are sampled first: a diverging one as low / mid / high (its middle
 * stays on 0 where the data spans it, as the preset's does), any other as
 * evenly spaced stops. */
const paleGradient = (
	hue: Extract<HueConfig, { kind: "quantitative" }>
): Extract<HueConfig, { kind: "quantitative" }> => {
	if (hue.palette === "custom" && hue.customStops && hue.customStops.length >= 2)
		return { ...hue, customStops: hue.customStops.map((s) => ({ ...s, color: paleTint(s.color) })) }
	if (hue.palette === "custom" || hue.palette === "customLinear" || hue.palette === "customDiverging")
		return {
			...hue,
			lowColor: paleTint(hue.lowColor),
			midColor: hue.midColor === null ? null : paleTint(hue.midColor),
			highColor: paleTint(hue.highColor),
		}
	const interpolate = PALETTE_INTERPOLATORS[hue.palette]
	if (!interpolate) return hue
	if (DIVERGING_PRESET_PALETTES.includes(hue.palette))
		return {
			...hue,
			palette: "customDiverging",
			lowColor: paleTint(interpolate(0)),
			midColor: paleTint(interpolate(0.5)),
			midValue: null,
			highColor: paleTint(interpolate(1)),
		}
	const stops = []
	for (let i = 0; i < PALE_PRESET_STOPS; i++)
		stops.push({ color: paleTint(interpolate(i / (PALE_PRESET_STOPS - 1))), value: null })
	return { ...hue, palette: "custom", customStops: stops }
}

/** What the Interval line and Interval fill draw with nothing on Color when
 * the theme sets no color of its own for them: derived from the marks'
 * color (`markColor`) — the line in that color itself, the fill in a PALE
 * version of it (the theme's fill-palette twin, else `paleTint`; a band,
 * translucent at 0.3, keeps the color or its twin). What the theme editor
 * shows as the Interval rows' empty placeholders. */
export const intervalAutoColors = (
	markColor: string,
	drawAs: IntervalDrawAs,
	configs: ChannelConfigs,
	theme: Theme
): { line: string; fill: string } => ({
	line: markColor,
	fill: fillPaletteTwin(markColor, configs, theme) ?? (drawAs === "band" ? markColor : paleTint(markColor)),
})

/** The Interval line's and fill's single colors — what each draws with
 * nothing on Color, and the color a "Vary by" falls back to: the theme's
 * own (`Theme.intervalLineColor` / `intervalFillColor`) where it sets one,
 * else `intervalAutoColors`. Each part reads only its own theme field, so a
 * theme that sets only the line keeps the fill's pale marks' color. */
export const intervalSingleColors = (
	markColor: string,
	drawAs: IntervalDrawAs,
	configs: ChannelConfigs,
	theme: Theme
): { line: string; fill: string } => {
	const auto = intervalAutoColors(markColor, drawAs, configs, theme)
	return {
		line: theme.intervalLineColor ?? auto.line,
		fill: theme.intervalFillColor ?? auto.fill,
	}
}

/** The fill palette's entry ANALOGOUS to the marks' single color: with no
 * Color variable the marks draw `defaultFill`, and a body fills with its
 * fill-palette twin (`fillPaletteTwin`). */
const analogousFillColor = (configs: ChannelConfigs, theme: Theme): string | null =>
	fillPaletteTwin(configs.defaultFill ?? theme.defaultFill, configs, theme)

/** The fill an area chart's body takes on Auto when nothing is on Color:
 * the theme fill palette's twin of the series' color — the pale body under
 * a line that areas colored by a variable already get (their Color palette
 * is the fill palette, their Line palette the marks': `withAreaPaletteDefaults`).
 *
 * "On Auto" means the Area fill color is still the theme's (`defaultFill`
 * is seeded from the theme; a color the user picked is theirs and draws as
 * picked). `null` when the rule does not apply: not an area chart, the
 * area is not filled, a variable is on Color, the fill was picked, or the
 * theme has no fill-palette twin for the color. */
export const areaBodyAutoFill = (
	modeDef: Pick<ChartModeDef, "canvas">,
	encodings: Pick<Encodings, "hue">,
	configs: ChannelConfigs,
	theme: Theme
): string | null => {
	if (modeDef.canvas.connectionRole !== "layer") return null
	if ((configs.connection?.fill ?? DEFAULT_CONNECTION_CONFIG.fill) !== "area") return null
	if (encodings.hue?.field) return null
	if (norm(configs.defaultFill ?? theme.defaultFill) !== norm(theme.defaultFill)) return null
	return analogousFillColor(configs, theme)
}

/** RENDER-side configs for an area chart whose body is on Auto
 * (`areaBodyAutoFill`): the fill becomes the fill-palette twin, and the
 * Line — which, left alone, takes the layer's fill — is pinned to the
 * series' own color, so the picture is a pale body under a line and points
 * in the marks' color. Never persisted: the stored fill stays the theme's,
 * so the default keeps tracking the theme, and the Color panel shows the
 * twin as the Area fill and the series color as the Line. A Line color the
 * user picked always wins. */
export const withAreaBodyDefault = (
	configs: ChannelConfigs,
	modeDef: Pick<ChartModeDef, "canvas">,
	encodings: Pick<Encodings, "hue">,
	theme: Theme
): ChannelConfigs => {
	const body = areaBodyAutoFill(modeDef, encodings, configs, theme)
	const connection = configs.connection
	if (body === null || !connection) return configs
	return {
		...configs,
		defaultFill: body,
		connection: {
			...connection,
			strokeColor: connection.strokeColor ?? configs.defaultFill ?? theme.defaultFill,
		},
	}
}

/** True when the marks' Color is the theme's own: its default categorical
 * palette, with no per-category color changed. The theme's fill palette is
 * that palette's pale twin, position for position, so a body can take
 * "the fill-palette color of its series" only while the series' own color
 * comes from the palette it twins. With a palette the user picked, or a
 * recolored category, the body keeps matching its marks instead. */
const colorAtThemePalette = (configs: ChannelConfigs, theme: Theme): boolean => {
	if (!areaFillPalette(theme)) return false
	// Stored, not assumed: a visual with no palette of its own draws the
	// hue scale's built-in colors, which are not the theme's either.
	if (configs.categoricalPaletteId !== theme.defaultCategoricalPaletteId) return false
	const overrides = configs.hue?.kind === "categorical" ? configs.hue.colors : {}
	return Object.keys(overrides ?? {}).length === 0
}

/** The Auto default of a body that used to match its marks exactly (a
 * radar polygon its points, a confidence band its group): the theme's fill
 * palette by the Color variable, where the theme has one and Color still
 * uses the theme's palette (`colorAtThemePalette`); otherwise `undefined`,
 * and the renderer keeps matching the marks as before. */
const bodyFollowingFillPalette = (
	key: "polygonFill" | "regressionCiFill",
	encodings: Pick<Encodings, "hue">,
	configs: ChannelConfigs,
	hueType: FieldType | null,
	theme: Theme
): ColorSlotConfig | undefined => {
	if (!colorAtThemePalette(configs, theme)) return undefined
	const hueField = encodings.hue?.field ?? null
	if (!hueField) {
		// One series in the marks' single color: its fill-palette twin. A
		// pooled confidence band has a theme color of its own and keeps it.
		if (key === "regressionCiFill") return undefined
		const analogous = analogousFillColor(configs, theme)
		return analogous ? { field: null, singleColor: analogous } : undefined
	}
	if (hueType !== "categorical") return undefined
	// A band belongs to one fit: it can take a Color category only when the
	// fits are split by the Color variable.
	if (key === "regressionCiFill") {
		const reg = configs.x?.regression
		if (!reg?.perGroup || reg.groupField !== hueField) return undefined
	}
	return {
		singleColor: legacySlotColor(key, configs) ?? COLOR_SLOT_DEFS[key].themeColor(theme),
		...seedColorSlot(hueField, hueType, theme, "fill"),
		field: hueField,
	}
}

/** The encodings the color-slot defaults read: Color, the positions (the
 * overlay's category axis) and what decides whether intervals draw (the
 * Interval row, Connection). */
type SlotDefaultEncodings = Pick<Encodings, "hue" | "x" | "y" | "connection" | "interval">

/** A slot varying by the Color variable on the Color mapping's OWN palette
 * (the visual's pick, not the theme default), so it draws exactly in the
 * marks' colors; per-value Color picks reach it through the render link
 * (`linkColorConfigs`), so none are copied. */
const followingColorPalette = (
	hueField: string,
	hueType: "categorical" | "ordinal",
	configs: ChannelConfigs,
	singleColor: string
): ColorSlotConfig => {
	const ordinal = hueType === "ordinal"
	const palette =
		(ordinal ? configs.ordinalPalette : undefined) ??
		configs.categoricalPalette ??
		CATEGORICAL_HUE_PALETTE
	return {
		field: hueField,
		singleColor,
		hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
		paletteId:
			(ordinal ? configs.ordinalPaletteId : undefined) ?? configs.categoricalPaletteId ?? null,
		palette: [...palette],
	}
}

/** What an UNTOUCHED Interval fill or Interval line draws — the look each
 * Draw as had while it wore the styling of the mark it resembled, now in
 * parts of their own:
 *  - Interval line: the marks' color — "Vary by" the Color variable on
 *    Color's own palette (a categorical or ordinal one; Color's gradient for
 *    a number or a date), else the marks' single color.
 *  - Interval fill: a PALE version of the line's color, never the color
 *    itself, so a box's outline and median and the points on a bar stay
 *    visible against the body. "Vary by" the Color variable on the theme's
 *    fill palette where the theme sets one apart (a categorical variable);
 *    else on the line's palette or gradient, each color `paleTint`ed; with
 *    nothing on Color, the fill-palette twin of the marks' single color,
 *    else its `paleTint`. A BAND is the exception: it is translucent
 *    (`INTERVAL_BAND_OPACITY`), which already draws its color pale, so it
 *    keeps the line's colors and the fill-palette twin only — a band can't
 *    be drawn as anything else, so no Draw as switch changes its colors.
 *  - A theme's Interval line / Interval fill color (`intervalSingleColors`)
 *    replaces that part's single color — what it draws with nothing on
 *    Color, and its "Vary by" fallback — as the violin / box overlay's
 *    theme stroke and fill do theirs. A Color variable still keys both.
 * Each interval mark is ONE row, so any Color variable can key it: nothing
 * varies inside a mark (a candlestick colored by direction). `undefined`
 * while no interval draws (the render configs then carry no entry). Read
 * only: what it returns is never stored by itself. */
const intervalSlotDefault = (
	key: "intervalFill" | "intervalLine",
	encodings: SlotDefaultEncodings,
	configs: ChannelConfigs,
	hueType: FieldType | null,
	theme: Theme
): ColorSlotConfig | undefined => {
	const drawAs = resolveIntervalDrawAs(encodings, configs)
	if (drawAs === null) return undefined
	// The fill under marks of the line's color: computed pale where the theme
	// has no twin for it — but not on a band, which its opacity makes pale.
	const pale = key === "intervalFill" && drawAs !== "band"
	const colors = intervalSingleColors(configs.defaultFill ?? theme.defaultFill, drawAs, configs, theme)
	const singleColor = key === "intervalFill" ? colors.fill : colors.line
	const hueField = encodings.hue?.field ?? null
	if (!hueField || !hueType) return { field: null, singleColor }
	if (hueType === "quantitative" || hueType === "temporal") {
		const gradient =
			configs.hue?.kind === "quantitative" ? { ...configs.hue } : buildQuantHueConfigFromTheme(theme)
		return { field: hueField, singleColor, hue: pale ? paleGradient(gradient) : gradient }
	}
	if (key === "intervalFill" && hueType === "categorical" && areaFillPalette(theme))
		return { singleColor, ...seedColorSlot(hueField, hueType, theme, "fill"), field: hueField }
	const following = followingColorPalette(hueField, hueType, configs, singleColor)
	// Per-value Color picks reach the palette by position (`linkColorConfigs`),
	// so a level picked from Color's palette lands on that color's pale twin.
	return pale ? { ...following, palette: (following.palette ?? []).map(paleTint) } : following
}

/** What an UNCONFIGURED color-following slot draws: "Vary by" the Color
 * variable, with the palette its kind seeds; with NO Color variable, a fill
 * slot's single color analogous to the marks' (`analogousFillColor`); else
 * `undefined`, drawing its usual single color. Pure — the renderer (via `withColorSlotDefaults`),
 * the aesthetic scales and the Color panel all read it, so what the panel
 * shows is what draws.
 *
 * Follows Color only when Color maps a DISCRETE variable the body can key by:
 *  - violin / box: the overlay's category variable (a body is one category;
 *    any other variable can vary inside it, so it falls back to one color).
 *  - density-curve fill: any discrete Color variable, which splits the curve
 *    into one filled KDE per value — only while "Fill under curve" is on.
 * The Interval fill and line follow ANY Color variable (`intervalSlotDefault`):
 * each of their marks is one row. */
export const defaultColorSlot = (
	key: ColorSlotKey,
	encodings: SlotDefaultEncodings,
	configs: ChannelConfigs,
	hueType: FieldType | null,
	theme: Theme
): ColorSlotConfig | undefined => {
	if (!isColorFollowingSlot(key)) return undefined
	if (key === "polygonFill" || key === "regressionCiFill")
		return bodyFollowingFillPalette(key, encodings, configs, hueType, theme)
	if (key === "intervalFill" || key === "intervalLine")
		return intervalSlotDefault(key, encodings, configs, hueType, theme)
	if (key === "densityCurveFill" && !densityCurveFillOn(configs)) return undefined
	const hueField = encodings.hue?.field ?? null
	if (!hueField) {
		if (key === "violinStroke") return undefined
		const analogous = analogousFillColor(configs, theme)
		return analogous ? { field: null, singleColor: analogous } : undefined
	}
	if (hueType !== "categorical" && hueType !== "ordinal") return undefined
	if (
		key !== "densityCurveFill" &&
		!overlayCategoryFields(encodings, configs).includes(hueField)
	) {
		return undefined
	}
	const singleColor =
		legacySlotColor(key, configs) ?? COLOR_SLOT_DEFS[key].themeColor(theme)
	// The outline keeps the Color mapping's OWN palette (the visual's pick,
	// not the theme default), so it draws exactly in the marks' colors.
	if (key === "violinStroke") return followingColorPalette(hueField, hueType, configs, singleColor)
	return {
		singleColor,
		...seedColorSlot(hueField, hueType, theme, "fill"),
		field: hueField,
	}
}

/** True when a stored slot says no more than its default — an edit that
 * landed back on the default (a Reset, a swatch put back). The panel then
 * deletes it, so the slot keeps tracking the live default. */
export const isDefaultColorSlot = (
	cfg: ColorSlotConfig,
	dflt: ColorSlotConfig | undefined
): boolean => {
	if (!dflt || cfg.field !== dflt.field) return false
	// A derived "Vary by" (Intervals) is a variable of its own, never the
	// default's single color.
	if (cfg.measureSource) return false
	if ((cfg.colorRules?.length ?? 0) > 0) return false
	if (cfg.field === null) return cfg.singleColor === dflt.singleColor
	const overrides = cfg.hue?.kind === "categorical" ? cfg.hue.colors : {}
	return (
		cfg.hue?.kind !== "quantitative" &&
		Object.keys(overrides).length === 0 &&
		(cfg.paletteId ?? null) === (dflt.paletteId ?? null)
	)
}

/** True when a part's color in the RENDER configs is its Auto default (the
 * one `withColorSlotDefaults` derived) or absent — i.e. the user has not
 * given the part a color of its own. The panel deletes a stored slot that
 * says only the default, so a stored slot never equals it. */
export const colorSlotOnAuto = (
	key: ColorSlotKey,
	renderConfigs: ChannelConfigs,
	encodings: SlotDefaultEncodings,
	hueType: FieldType | null,
	theme: Theme
): boolean => {
	const current = renderConfigs.colorSlots?.[key]
	if (!current) return true
	return isDefaultColorSlot(
		current,
		defaultColorSlot(key, encodings, renderConfigs, hueType, theme)
	)
}

/** RENDER-side configs with every unconfigured color-following slot filled
 * in with its `defaultColorSlot`. Never persisted: the stored slot stays
 * absent, so the default keeps tracking the Color variable and the theme's
 * fill palette. A stored slot (any explicit pick) always wins. */
export const withColorSlotDefaults = (
	configs: ChannelConfigs,
	encodings: SlotDefaultEncodings,
	hueType: FieldType | null,
	theme: Theme
): ChannelConfigs => {
	let slots: ColorSlots | null = null
	for (const key of COLOR_FOLLOWING_SLOTS) {
		if (configs.colorSlots?.[key]) continue
		const dflt = defaultColorSlot(key, encodings, configs, hueType, theme)
		if (!dflt) continue
		slots ??= { ...configs.colorSlots }
		slots[key] = dflt
	}
	return slots ? { ...configs, colorSlots: slots } : configs
}
