import { resolveBackgroundFill, themeBackgroundFill, type BackgroundFill } from "./backgroundFill"
import { ptToPx } from "./fontUnit"
import type { DisplayUnit } from "./displayUnits"
import type { Theme } from "./types"

// ---------------------------------------------------------------------------
// Font types
// ---------------------------------------------------------------------------

/** Shared font-styling knobs used by every font config in this file.
 * `weight` is a numeric font weight (100–900); italic / underline are
 * optional booleans so older saved visuals without these flags load with
 * both off — matching their previous look. `weight` is likewise optional:
 * an unset weight falls through to each render site's own default weight
 * (e.g. axis titles render at 500, the chart title at normal). Replaces the
 * old boolean `bold` flag — see migrateLabelsConfig for the bold→weight
 * translation of saved visuals. */
export type FontStyles = {
	weight?: number
	italic?: boolean
	underline?: boolean
}

/** Per-label override shape. Any subset of family / size / color / style
 * may be set; unset fields fall through to the appropriate base. */
export type FontConfig = FontStyles & {
	family: string
	color: string
	size: number
}

const DEFAULT_FONT_CONFIG: FontConfig = {
	family: "system-ui, sans-serif",
	color: "#111827",
	size: 12,
	italic: false,
	underline: false,
}

/** Base font for "title-like" text: chart title, subtitle, axis titles,
 * legend section titles. One family + color, three sizes for the different
 * title roles. */
export type TitlesFontConfig = FontStyles & {
	family: string
	/** Main chart title. */
	primarySize: number
	/** Subtitle under the main title. */
	subtitleSize: number
	/** Axis titles + legend section titles. */
	secondarySize: number
	color: string
	/** Optional per-slot weights. Each falls back to the shared `weight`
	 * (which doubles as the chart-title weight) when unset, so themes that
	 * only carry the single weight keep their look. `secondaryWeight` covers
	 * the same slots as `secondarySize` (axis + facet titles); legend section
	 * titles split out into their own `legendWeight`. */
	subtitleWeight?: number
	secondaryWeight?: number
	legendWeight?: number
	/** Optional per-slot families, falling back to the shared `family` like
	 * the weights above. `secondaryFamily` covers axis + facet titles. */
	subtitleFamily?: string
	secondaryFamily?: string
	legendFamily?: string
	/** Optional axis / facet title color + style, falling back to the shared
	 * `color` / `italic` / `underline` when unset. */
	secondaryColor?: string
	secondaryItalic?: boolean
	secondaryUnderline?: boolean
	/** Optional legend section title color / size / style. Color + style
	 * fall back to the shared values; size falls back to `secondarySize`. */
	legendColor?: string
	legendSize?: number
	legendItalic?: boolean
	legendUnderline?: boolean
	/** Optional theme defaults for the chart-title PREFIX run (see
	 * `LabelsConfig.titlePrefix`). Each falls back to the RESOLVED chart
	 * title font at resolve time (`resolveTitlePrefixFont`), never to the
	 * shared fields directly, so the prefix tracks the title's own override. */
	prefixFamily?: string
	prefixColor?: string
	prefixSize?: number
	prefixWeight?: number
	prefixItalic?: boolean
	prefixUnderline?: boolean
	/** Theme-default alignments for the chart title / subtitle / legend
	 * section titles. These are the BASE the per-visual `titleAlignments`
	 * overrides layer on top of (see `titleAlignmentOf`) — kept out of
	 * `titleAlignments` itself so theme defaults don't read as user edits. */
	primaryAlignment?: LabelAlignment
	subtitleAlignment?: LabelAlignment
	legendAlignment?: LabelAlignment
}

/** Base font for body-ish text: axis tick labels, legend swatch labels. */
export type TextFontConfig = FontStyles & {
	family: string
	size: number
	color: string
	/** Optional legend-entry-label overrides (theme "Legend text" defaults).
	 * Each falls back to the shared field above, so legend labels follow the
	 * axis tick labels unless a theme splits them (resolveLegendTextFont). */
	legendFamily?: string
	legendSize?: number
	legendWeight?: number
	legendColor?: string
	legendItalic?: boolean
	legendUnderline?: boolean
}

export type BaseFontConfig = {
	titles: TitlesFontConfig
	text: TextFontConfig
}

export const DEFAULT_BASE_FONT_CONFIG: BaseFontConfig = {
	titles: {
		family: "system-ui, sans-serif",
		primarySize: 20,
		subtitleSize: 14,
		secondarySize: 13,
		color: "#111827",
		italic: false,
		underline: false,
	},
	text: {
		family: "system-ui, sans-serif",
		size: 12,
		color: "#4a5568",
		italic: false,
		underline: false,
	},
}

/** SVG-text attributes derived from a FontConfig/Titles/Text config's
 * bold/italic/underline flags. Use as `<text {...applyFontStyles(font)}/>`
 * to attach `fontWeight`, `fontStyle`, and `textDecoration` consistently
 * across every text render site (titles, axis labels, legend labels). */
export type FontStyleAttrs = {
	fontWeight?: number
	fontStyle?: "italic"
	textDecoration?: "underline"
}
export const fontStyleAttrs = (font: FontStyles | undefined): FontStyleAttrs => {
	const out: FontStyleAttrs = {}
	if (font?.weight) out.fontWeight = font.weight
	if (font?.italic) out.fontStyle = "italic"
	if (font?.underline) out.textDecoration = "underline"
	return out
}

// ---------------------------------------------------------------------------
// Font family presets offered in the Base font / per-label UI.
// ---------------------------------------------------------------------------

export const FONT_FAMILY_OPTIONS: Array<{ label: string; value: string }> = [
	{ label: "System Sans", value: "system-ui, sans-serif" },
	{ label: "Serif", value: "Georgia, 'Times New Roman', serif" },
	{
		label: "Monospace",
		value: "ui-monospace, SFMono-Regular, Menlo, monospace",
	},
	{ label: "DM Sans", value: "'DM Sans', ui-sans-serif, sans-serif" },
	{ label: "DM Mono", value: "'DM Mono', ui-monospace, monospace" },
	{ label: "Inter", value: "Inter, system-ui, sans-serif" },
	{ label: "Quicksand", value: "'Quicksand', system-ui, sans-serif" },
	{ label: "Fraunces", value: "'Fraunces', system-ui, sans-serif" },
]

// ---------------------------------------------------------------------------
// Font weight options — the single source of truth for every Weight picker
// (builder panels AND the theme editor). Options are per-family: a picker
// only offers weights the font can actually render, and every picker for the
// same family offers the same list.
// ---------------------------------------------------------------------------

const WEIGHT_NAMES: Record<number, string> = {
	100: "Thin",
	200: "Extralight",
	300: "Light",
	400: "Regular",
	500: "Medium",
	600: "Semibold",
	700: "Bold",
	800: "Extrabold",
	900: "Black",
}

const ALL_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900]

/** Weights each family preset can actually render, keyed by the
 * FONT_FAMILY_OPTIONS value. DM Sans is loaded as a variable font at
 * wght 300–700 (index.html) — 900 would silently clamp to 700. DM Mono only
 * ships 300/400/500. The system + Inter stacks are variable across the full
 * range; Georgia and the monospace stack only carry regular + bold. */
const FAMILY_WEIGHTS: Record<string, number[]> = {
	"system-ui, sans-serif": ALL_WEIGHTS,
	"Georgia, 'Times New Roman', serif": [400, 700],
	"ui-monospace, SFMono-Regular, Menlo, monospace": [400, 700],
	"'DM Sans', ui-sans-serif, sans-serif": [300, 400, 500, 600, 700],
	"'DM Mono', ui-monospace, monospace": [300, 400, 500],
	"Inter, system-ui, sans-serif": ALL_WEIGHTS,
	// Both loaded as variable fonts at wght 300–700 (index.html); the system
	// themes use Quicksand 300–700 and Fraunces 700.
	"'Quicksand', system-ui, sans-serif": [300, 400, 500, 600, 700],
	"'Fraunces', system-ui, sans-serif": [300, 400, 500, 600, 700],
}

/** Safe middle ground for family strings we don't recognize (older saved
 * configs with custom stacks). */
const FALLBACK_WEIGHTS = [300, 400, 500, 600, 700]

export type FontWeightOption = { value: number; label: string }

/** Display name for a weight: the canonical name when one exists (e.g.
 * "Medium"), else the bare number. */
export const fontWeightDisplayName = (weight: number): string =>
	WEIGHT_NAMES[weight] ?? String(weight)

/** Weight options for the given font family (a FONT_FAMILY_OPTIONS value or
 * a user-library stack). Pass the currently stored weight as `current` so a
 * value outside the family's range (e.g. saved before a family switch) still
 * renders as a selectable option instead of a blank select.
 * `extraFamilyWeights` extends the built-in table with the user font
 * library's per-stack weights (see useFontOptions.useUserFontWeights). */
export const fontWeightOptionsFor = (
	family?: string | null,
	current?: number | null,
	extraFamilyWeights?: Record<string, number[]>
): FontWeightOption[] => {
	const weights =
		(family && (FAMILY_WEIGHTS[family] ?? extraFamilyWeights?.[family])) ||
		FALLBACK_WEIGHTS
	const withCurrent =
		current != null && !weights.includes(current)
			? [...weights, current].sort((a, b) => a - b)
			: weights
	return withCurrent.map((w) => ({
		value: w,
		label: `${WEIGHT_NAMES[w] ?? "Weight"} (${w})`,
	}))
}

// ---------------------------------------------------------------------------
// Legend channel helpers
// ---------------------------------------------------------------------------

export type LegendChannel =
	| "hue"
	| "outlineHue"
	| "area"
	| "shape"
	| "pattern"
	| "opacity"
	| "saturation"
	| "brightness"
	| "length"
	| "angle"
	// Color-slot legends: not encoding channels, so they're NOT in
	// LEGEND_CHANNELS (the encoding-backed iterator). They participate in the
	// hidden / title / font systems, which key off this union. The rug and a
	// field-grouped density curve surface here, and the intervals' two
	// parts while one varies by a variable (`lib/intervalLegend`), and a
	// stroke's thickness while it varies by one (`lib/thicknessLegend`).
	| "rug"
	| "densityCurve"
	| "intervalFill"
	| "intervalLine"
	| "outlineWidth"
	| "segmentWidth"
	| "lineWidth"
	// A part's color / opacity / saturation / brightness while one varies by
	// a variable (`lib/partLegend`), one key per part, and the data labels'
	// text color.
	| PartLegendChannel

/** The part legends' keys (`PART_LEGEND_KEYS` in `lib/partLegend`). */
export type PartLegendChannel =
	| "partMarkOutline"
	| "partPointOutline"
	| "partPointFill"
	| "partLine"
	| "partBody"
	| "partStem"
	| "partRegressionLine"
	| "partRegressionBand"
	| "partViolinFill"
	| "partViolinOutline"
	| "partDensityFill"
	| "partDensityOutline"
	| "partRug"
	| "dataLabelColor"

// `outlineHue` follows `hue` here so its "Legends shown" / legend-title rows
// sit next to the fill-color ones. It's a first-class legend candidate
// (see CHANNELS.outlineHue.legendCandidate), so it MUST appear in this list
// too — otherwise the legend section renders with no hide toggle, and a
// histogram/scatter whose fill and outline share a field can't turn the
// (outline half of the) color legend off.
// Every legend channel EXCEPT the color-slot pseudo-channels (e.g. "rug"),
// which aren't encodings — `encodings[ch]` indexing in the sidebars relies on
// this exclusion.
export type EncodingLegendChannel = Exclude<
	LegendChannel,
	| "rug"
	| "densityCurve"
	| "intervalFill"
	| "intervalLine"
	| "outlineWidth"
	| "segmentWidth"
	| "lineWidth"
	| PartLegendChannel
>

export const LEGEND_CHANNELS: EncodingLegendChannel[] = [
	"hue",
	"outlineHue",
	"area",
	"shape",
	"pattern",
	"opacity",
	"saturation",
	"brightness",
	"length",
	"angle",
]

export const LEGEND_FRIENDLY_NAME: Record<LegendChannel, string> = {
	hue: "Color",
	outlineHue: "Outline color",
	area: "Size",
	shape: "Shape",
	pattern: "Pattern",
	opacity: "Opacity",
	length: "Length",
	angle: "Angle",
	saturation: "Saturation",
	brightness: "Brightness",
	rug: "Rug",
	densityCurve: "Density curve",
	intervalFill: "Interval fill",
	intervalLine: "Interval line",
	// Generic names; the sidebar names the stroke for the chart's mark
	// ("Point outline thickness", "Bar outline thickness").
	outlineWidth: "Outline thickness",
	segmentWidth: "Segment thickness",
	lineWidth: "Line thickness",
	// Generic names; the sidebar names each for the chart's part and what
	// varies ("Line color", "Point outline opacity").
	partMarkOutline: "Outline",
	partPointOutline: "Point outline",
	partPointFill: "Point fill",
	partLine: "Line",
	partBody: "Polygon fill",
	partStem: "Stem",
	partRegressionLine: "Regression line",
	partRegressionBand: "Confidence interval",
	partViolinFill: "Violin / box fill",
	partViolinOutline: "Violin / box outline",
	partDensityFill: "Density curve fill",
	partDensityOutline: "Density curve outline",
	partRug: "Rug style",
	dataLabelColor: "Data label color",
}

/** The slice of a chart mode's `legend` traits that drives DEFAULT legend
 * visibility (see `ChartModeLegendConfig` in chartModes/types.ts — kept
 * structural here so this config module doesn't depend on the mode
 * registry). Unlike `hideLengthInThisMode`-style flags, a default-hidden
 * channel keeps its "Legends shown" toggle — the user can turn it back on. */
export type LegendDefaultTraits = { areaHiddenByDefault?: boolean }

/** Whether `channel`'s legend defaults to hidden in the current mode (i.e.
 * what an ABSENT `LegendConfig.hidden[channel]` key means). The sidebar's
 * hide toggle uses this to keep the persisted `hidden` map sparse: a key is
 * stored only when the user departs from the mode default. */
export const legendChannelHiddenByDefault = (
	channel: LegendChannel,
	traits: LegendDefaultTraits
): boolean => channel === "area" && traits.areaHiddenByDefault === true

/** Fold the mode's default-hidden channels into a sparse `hidden` map,
 * producing the EFFECTIVE per-channel visibility: an explicit user choice
 * (true or false) always wins; absent keys fall back to the mode default.
 * Both legend consumers (the Legend renderer and the sidebar panel) resolve
 * through this so their notion of "visible" can't drift; the result is for
 * READS only — never persist it, or the mode default would get baked into
 * the saved visual (and light the panel's "changed" dot on a fresh chart). */
export const resolveLegendHidden = (
	hidden: Partial<Record<LegendChannel, boolean>>,
	traits: LegendDefaultTraits
): Partial<Record<LegendChannel, boolean>> =>
	traits.areaHiddenByDefault === true && hidden.area === undefined
		? { ...hidden, area: true }
		: hidden

/** Channels whose legends represent quantitative encodings (gradient bar,
 * sized swatches, etc.). These are the channels that accept break-count
 * and break-value configuration. shape + pattern are categorical-only and
 * don't appear here. */
export type QuantitativeLegendChannel =
	| "hue"
	| "outlineHue"
	| "area"
	| "opacity"
	| "length"
	| "angle"

export const QUANTITATIVE_LEGEND_CHANNELS: QuantitativeLegendChannel[] = [
	"hue",
	"outlineHue",
	"area",
	"opacity",
	"length",
	"angle",
]

/** A legend swatch's glyph as RENDERED: `null` = rounded rectangle, a
 * `SHAPE_PALETTE` index = that symbol, `"line"` = a short line segment. */
export type LegendSwatchShape = number | "line" | null

/** Every form a swatch can take: the shapes above plus `"text"` — the
 * letters "Aa" in the swatch's color, which a text legend (the data labels'
 * color) draws and offers. The theme's default never is text. */
export type SwatchForm = LegendSwatchShape | "text"

/** A per-visual swatch-shape CHOICE. Same values as `SwatchForm`, but
 * `null` means "follow the theme" (or, for a legend whose swatch draws a
 * mark — an interval, thickness or part legend — its mark's own form) and
 * the rectangle is spelled out as `"rect"` so a visual can pin it on a
 * theme whose default is a glyph. (Visuals saved before the theme carried
 * a swatch shape stored the rectangle as `null`; they now follow the theme
 * — which was always the rectangle until the theme says otherwise.) */
export type LegendSwatchShapeChoice = SwatchForm | "rect"

/** Channels that can KEY a swatch-drawing legend section and so accept a
 * per-section swatch shape. A combined section resolves its shape from the
 * FIRST group channel on its field (Legend.tsx's GROUP_CHANNELS order), so
 * saturation / brightness — which never emit a section of their own — key
 * one when they lead a shared-field group with no color channel present.
 * `shape` is size-only: its glyphs ARE the encoding, so it never accepts a
 * swatch shape, but `swatchSizes.shape` scales the glyphs. */
/** Channels whose continuous legend can draw as a gradient bar besides
 * Color (which uses the global `gradientLegendStyle`). */
export type RampLegendChannel = "saturation" | "brightness" | "opacity"
export const RAMP_LEGEND_CHANNELS: readonly RampLegendChannel[] = [
	"saturation",
	"brightness",
	"opacity",
]

/** Bar or swatches for a continuous Saturation / Brightness / Opacity
 * legend: the visual's choice, else its historical look — a field-mapped
 * legend drew stops, the Count / Density opacity ramp a bar. */
export const resolveRampLegendStyle = (
	cfg: Pick<LegendConfig, "gradientLegendStyles">,
	ch: RampLegendChannel,
	measure: boolean
): "bar" | "swatches" =>
	cfg.gradientLegendStyles?.[ch] ?? (measure ? "bar" : "swatches")

/** The legends whose swatch draws one of the chart's MARKS — the
 * intervals' parts (`lib/intervalLegend`), a thickness (`lib/thicknessLegend`)
 * and every other part's look (`lib/partLegend`). Each keys its own swatch
 * settings, like any legend, and starts from its mark's own form (a line
 * for a stroke, a body for a fill, "Aa" for the labels) rather than the
 * theme's swatch shape. */
export type MarkSwatchChannel =
	| "intervalFill"
	| "intervalLine"
	| "outlineWidth"
	| "segmentWidth"
	| "lineWidth"
	| PartLegendChannel

export const MARK_SWATCH_CHANNELS: readonly MarkSwatchChannel[] = [
	"intervalFill",
	"intervalLine",
	"outlineWidth",
	"segmentWidth",
	"lineWidth",
	"partMarkOutline",
	"partPointOutline",
	"partPointFill",
	"partLine",
	"partBody",
	"partStem",
	"partRegressionLine",
	"partRegressionBand",
	"partViolinFill",
	"partViolinOutline",
	"partDensityFill",
	"partDensityOutline",
	"partRug",
	"dataLabelColor",
]

export const isMarkSwatchChannel = (ch: string): ch is MarkSwatchChannel =>
	(MARK_SWATCH_CHANNELS as readonly string[]).includes(ch)

/** Every key a drawn legend's swatch settings live under: the section's
 * LEAD key (`sectionSwatchKey` — its first channel, a slot's or a mark
 * legend's own key), Size / Length / Angle-led legends included. */
export type SwatchShapeChannel =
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
	| "densityCurve"
	| MarkSwatchChannel

export const SWATCH_SHAPE_CHANNELS: SwatchShapeChannel[] = [
	"hue",
	"outlineHue",
	"saturation",
	"brightness",
	"pattern",
	"opacity",
	"shape",
	"length",
	"angle",
	"area",
	"rug",
	"densityCurve",
	...MARK_SWATCH_CHANNELS,
]

/** Per-channel quantitative-legend display config. Controls how break
 * labels are formatted, how many break stops appear on the gradient /
 * swatch list, and what their values are. Data values that fall outside
 * the user's chosen break range are always pinned to the endpoint
 * color/size — that's what makes the "5,000+" top-break label sensible. */
export type LegendChannelConfig = {
	/** d3-format spec applied to each break label. Empty string = use the
	 * legend's historical default (toFixed(2) for numeric, locale-date for
	 * temporal). Mirrors AxisConfig.customFormat from the axis tick UI so
	 * the user reuses the same mental model. */
	format: string
	/** Number of break stops shown along the gradient / swatch list when
	 * `breaks` is empty. Ignored when `breaks` is non-empty (custom values
	 * override count). The legend's renderer may clamp this to a sensible
	 * minimum (typically 2). */
	breakCount: number
	/** Explicit break values. When non-empty, defines BOTH the labels and
	 * the underlying scale's domain — the encoded mark color/size will
	 * span `[min(breaks), max(breaks)]` instead of the data's natural
	 * extent. Empty array = use `breakCount` with uniform interpolation
	 * across the data extent. */
	breaks: number[]
}

export const DEFAULT_LEGEND_CHANNEL_CONFIG: LegendChannelConfig = {
	format: "",
	breakCount: 5,
	breaks: [],
}

// ---------------------------------------------------------------------------
// Legend layout config (sidebar-driven)
// ---------------------------------------------------------------------------

/** The four places the Position picker offers. Each is where the legend
 * STARTS: beside the chart, sharing a flex container with it. */
export type LegendPreset = "right" | "left" | "top" | "bottom"

/** How the legend is laid out. A preset shares a flex container with the
 * chart. `inside` floats the legend over the canvas at `insideX` /
 * `insideY` — what a preset becomes once the user types an X or a Y
 * (`legendCoordinatePatch` in `legendEdits.ts`; `insideFrom` remembers the
 * preset). The picker no longer offers `inside` by name; a visual saved
 * with it and no `insideFrom` predates that and renders as it always has. */
export type LegendPosition = LegendPreset | "inside"

/** How swatches lay out *within* a legend section.
 * - `vertical` (default): each swatch + label on its own row, sections stack.
 * - `horizontal`: each swatch + label flows left-to-right, wrapping as
 *   needed. Useful for footer-style legends or compact in-chart placements. */
export type LegendOrientation = "vertical" | "horizontal"

/** Position / orientation choices as the Legend panel and the theme sheet's
 * Legend → Layout both label them. */
export const LEGEND_POSITION_OPTIONS = [
	{ value: "right", label: "Right" },
	{ value: "left", label: "Left" },
	{ value: "top", label: "Top" },
	{ value: "bottom", label: "Bottom" },
] as const satisfies ReadonlyArray<{ value: LegendPreset; label: string }>

export const LEGEND_ORIENTATION_OPTIONS = [
	{ value: "vertical", label: "Stacked" },
	{ value: "horizontal", label: "Horizontal" },
] as const satisfies ReadonlyArray<{ value: LegendOrientation; label: string }>

export type LegendConfig = {
	/** Master toggle. When false, the legend doesn't render at all. */
	enabled: boolean
	position: LegendPosition
	/** Layout direction within each section's swatch list — entries only.
	 * How the SECTIONS themselves are arranged is `columns`. */
	orientation: LegendOrientation
	/** When `position === "inside"` (a legend moved off its preset by typing
	 * an X or a Y), plot-area-normalized coordinates of the legend's
	 * top-left corner. (0, 0) is the bottom-left corner of the plot
	 * (where the two axis spines meet); (1, 1) is the top-right. Values may
	 * exceed [0, 1] to position the legend outside the plot rectangle. For
	 * polar charts (pies) the same rectangle is the pie's bounding box, so
	 * (0, 0) is the bottom-left of that box. Ignored for the four outside
	 * presets.
	 *
	 * `insideX: null` = auto: the legend hugs the plot's upper-RIGHT corner by
	 * anchoring its RIGHT edge (a small inset in from the plot's right edge) —
	 * the placement a top-left-anchored number can't express, because it would
	 * have to know the legend's rendered width. Typing an X takes over with
	 * the top-left-anchored coord above. */
	insideX: number | null
	insideY: number
	/** The preset a floating (`position: "inside"`) legend started from —
	 * what the Position picker shows for it. Absent on a preset legend and
	 * on an old "Custom coordinates" one (read through
	 * `legendStartingPosition`). */
	insideFrom?: LegendPreset
	/** Where the legend sat at its preset when the first X or Y was typed,
	 * in the same plot-normalized coordinates. The X / Y reset links go
	 * back to these, and with both back the legend returns to the preset
	 * itself. Absent when nothing had been measured (a settings patch). */
	insideSeed?: { x: number; y: number }
	/** Fixed width of the legend box in PIXELS (the px-truth behind the
	 * sidebar's "Legend width" input, whatever unit it displays). `null` /
	 * absent = auto: the legend sizes itself to its content as it always
	 * has. When set, the box is exactly this wide in every position, and any
	 * label that no longer fits WRAPS onto extra lines instead of truncating
	 * with an ellipsis (stacked entries) or pushing the row wider
	 * (horizontal entries). Values ≤ 0 read as auto. */
	width?: number | null
	/** Display unit for the "Legend width" input — px / in / cm at the
	 * CSS-standard 96 px/inch. DISPLAY-ONLY: `width` stays px. Absent = px. */
	widthUnit?: DisplayUnit
	/** Fixed height of the legend box in PIXELS (the px-truth behind the
	 * sidebar's "Legend height" input). `null` / absent = auto: the box hugs
	 * its content with the historical 4 px between entry rows. When set, the
	 * box is exactly this tall and the gap between stacked ENTRY rows is
	 * solved (in `Legend`, by measuring) so the content fills it — a smaller
	 * height pulls the rows closer together (down to a slight overlap of
	 * their boxes), a larger one spreads them out. Section titles and the
	 * gap between sections keep their spacing. Values ≤ 0 read as auto. */
	height?: number | null
	/** Display unit for the "Legend height" input. DISPLAY-ONLY, like
	 * `widthUnit`. Absent = px. */
	heightUnit?: DisplayUnit
	/** Per-channel hide flags. A channel set to `true` is suppressed even
	 * when its encoding is mapped (handy for hiding redundant hue legends
	 * when hue and facet share a field). */
	hidden: Partial<Record<LegendChannel, boolean>>
	/** Wrap the legend in a border box. */
	showBorder: boolean
	/** Border-box stroke color. Only consulted when `showBorder` is true. */
	borderColor: string
	/** Border-box corner radius in pixels. */
	borderRadius: number
	/** The legend box's background: absent or `null` = "Theme default" (the
	 * theme's color and opacity, followed LIVE); an object = "Custom", this
	 * chart's color and opacity (0 = transparent). Only a legend formatted
	 * separately stores `null`, to beat a Custom shared box it would
	 * otherwise inherit (`legendOwnConfig`). Read through
	 * `resolveLegendBackground`. */
	background?: LegendBackground | null
	/** Space (px) between the legend box's edge and its contents, per side —
	 * the Box subsection's "Margins". Sparse: an absent side follows the
	 * theme's `legendPadding` live, else is automatic (`LEGEND_AUTO_PADDING`:
	 * 12 px inside the plot, 16 px outside). A cleared side is deleted, not
	 * nulled; read through `resolveLegendPadding`, write through
	 * `withLegendPadding`. Applies whether or not the border shows. */
	padding?: LegendPadding
	/** How a quantitative hue legend renders. `"bar"` (default) shows a
	 * single gradient strip with min / max labels — compact, classic
	 * scientific-paper look. `"swatches"` samples five points along the
	 * scale and renders one labeled swatch per stop, matching the
	 * categorical-legend cadence (handy when the chart's other legends
	 * are also swatch-based). The setting is only meaningful when at
	 * least one hue legend is quantitative — the sidebar control gates
	 * itself on that. */
	gradientLegendStyle?: "bar" | "swatches"
	/** The same bar / swatches choice for a continuous Saturation,
	 * Brightness or Opacity legend that stands alone (sharing a field with
	 * another channel forces swatches, as for Color). Absent = that legend's
	 * historical look (resolveRampLegendStyle). The bar draws with the
	 * shared gradient-bar settings below. */
	gradientLegendStyles?: Partial<Record<RampLegendChannel, "bar" | "swatches">>
	/** Gradient bar length in pixels — the bar's height when the legend is
	 * vertical, its width when horizontal. `null` / absent = auto (the
	 * historical sizing: 8rem minimum height vertical, full legend width
	 * horizontal). Only consulted when `gradientLegendStyle` is `"bar"`. */
	gradientBarLength?: number | null
	/** Gradient bar thickness in pixels — the bar's width when the legend is
	 * vertical, its height when horizontal (the cross-axis of
	 * `gradientBarLength`). `null` / absent = 12 (the historical `w-3` /
	 * `h-3` strip). */
	gradientBarThickness?: number | null
	/** Gradient bar corner radius in pixels. `null` / absent = 2 (the
	 * historical `rounded-sm` look); `0` = square corners. */
	gradientBarRadius?: number | null
	/** Border stroke thickness in pixels drawn around the gradient bar.
	 * `null` / absent / `0` = no border (the historical look). The border
	 * sits OUTSIDE the ramp — the bar grows by the border on every side —
	 * so the 0% / 100% stops, and the ticks / labels keyed to them, stay
	 * put when a border is turned on. */
	gradientBarBorderWidth?: number | null
	/** Border color. `null` / absent = the same neutral stone gray as the
	 * default tick color. Ignored while `gradientBarBorderWidth` is off. */
	gradientBarBorderColor?: string | null
	/** Length in pixels of the tick marks drawn at each break stop, extending
	 * outward from the bar toward its labels. `null` / absent / `0` = no
	 * ticks (the historical look). */
	gradientBarTickLength?: number | null
	/** Tick stroke thickness in pixels. `null` / absent = 1. Ignored when
	 * `gradientBarTickLength` doesn't enable ticks. */
	gradientBarTickThickness?: number | null
	/** Tick color. `null` / absent = a neutral stone gray that reads on both
	 * light and dark legend backgrounds. */
	gradientBarTickColor?: string | null
	/** How the gradient bar's break labels align. Horizontal bar: each label
	 * anchors its left edge / center / right edge at its break position.
	 * Vertical bar: text alignment within the label column beside the bar.
	 * `null` / absent = the historical default (center under a horizontal
	 * bar, left beside a vertical one). */
	gradientBarLabelAlign?: LabelAlignment | null
	/** LEGACY, read-only (`lib/legendSwatch` reads it as the fallback of an
	 *  absent `swatchColors` entry; nothing writes it but to clear it).
	 *  Default fill color for shape legend swatches when the shape and
	 *  hue encodings are different fields (so there's no single hue color
	 *  to inherit). Per-category `shape.fillOverrides[value]` takes
	 *  precedence when set; this just controls the otherwise-neutral
	 *  fallback. `null` falls back to the historical `#4f8eda` so users
	 *  who haven't customized see the previous behavior. */
	shapeLegendFillColor?: string | null
	/** LEGACY, read-only (fallback of `swatchOutlineColors`).
	 *  Companion stroke color for shape legend swatches. `null` falls
	 *  back to the theme's `shape.outlineColor`. Useful when the shape
	 *  legend's swatch color needs to read distinctly against the
	 *  legend background. */
	shapeLegendStrokeColor?: string | null
	/** LEGACY, read-only (fallback of `swatchOutlineWidths`).
	 *  Outline width (px) for shape legend glyphs — standalone and in a
	 *  combined (e.g. Color · Shape) section. `null` = the historical 1px. */
	shapeLegendStrokeWidth?: number | null
	/** LEGACY, read-only (fallback of `swatchShapes.hue`).
	 *  Shape drawn for each color (hue) legend swatch. `null` / undefined
	 *  renders the historical rounded rectangle. A `0`-based index into
	 *  `SHAPE_PALETTE` (circle, square, triangle, …) swaps the rectangle
	 *  for that symbol, filled with the swatch's hue color — handy when
	 *  the chart's marks are a particular glyph and the legend should
	 *  match. Applies only to swatch-style hue legends (categorical, or a
	 *  quantitative legend rendered as swatches); a gradient bar ignores
	 *  it. */
	hueLegendSwatchShape?: number | null
	/** LEGACY, read-only (fallback of `swatchSizes.hue`).
	 *  Symbol radius (px) for hue legend swatches when `hueLegendSwatchShape`
	 *  is set. `null` / undefined uses the default radius (5). Only affects
	 *  shape swatches — the default rectangle ignores it. */
	hueLegendSwatchSize?: number | null
	/** Per-section swatch shape, keyed by the channel that LEADS the legend
	 *  section (hue / outlineHue / saturation / brightness / pattern / opacity
	 *  / rug, or a mark legend's key — `MarkSwatchChannel`: the intervals'
	 *  parts, a thickness, a part's look). Lets each swatch-drawing legend use
	 *  a distinct glyph so the user can tell them apart when several are
	 *  mapped at once. `null` / absent = the theme's default
	 *  (`Theme.legendSwatchShape`) — for a mark legend, its mark's own form;
	 *  `"rect"` = the rectangle; a `SHAPE_PALETTE` index = that symbol;
	 *  `"line"` = a short line segment (natural for the rug); `"text"` = "Aa"
	 *  (the data labels' color legend). For `hue` this supersedes the legacy
	 *  global `hueLegendSwatchShape`. */
	swatchShapes?: Partial<Record<SwatchShapeChannel, LegendSwatchShapeChoice>>
	/** Per-section swatch radius (px), paired with `swatchShapes`. Absent =
	 *  the theme's default (`Theme.legendSwatchSize`); `null` = that default
	 *  even where a legacy field would show through (`lib/legendSwatch`). */
	swatchSizes?: Partial<Record<SwatchShapeChannel, number | null>>
	/** Per-section "Swatch color", keyed like `swatchShapes`: the fill of a
	 *  legend whose swatches no color encoding fills (a Shape, Size, Length,
	 *  Angle, Opacity legend, …) and a mark legend's neutral color. Absent /
	 *  `null` = the section's default (`lib/legendSwatch`), `null` also where
	 *  a legacy field (`auxLegendSwatchColor`, `shapeLegendFillColor`) would
	 *  otherwise show through. */
	swatchColors?: Partial<Record<SwatchShapeChannel, string | null>>
	/** INTERNAL, never a setting: a chart saved before swatches started as a
	 *  copy of the chart's mark (2026-12) keeps the rule it was made under —
	 *  every swatch starting from the theme's swatch shape (a mark legend's
	 *  body from the rectangle), whatever the marks are. Stamped by the
	 *  content migration (visuals v19 → v20, legend v4 → v5) and the intake
	 *  of older bundles and seeds; absent = the current rule
	 *  (`lib/legendSwatch`). */
	swatchStart?: "theme"
	/** LEGACY, read-only (fallback of `swatchOutlineColors`).
	 *  Outline drawn around each COLOR swatch in the legend (hue / rug /
	 *  combined color sections). Keeps pale swatches — e.g. the white midpoint
	 *  of a diverging gradient — visible against the legend background.
	 *  `null` / absent pipes in the marks' outline color
	 *  (`configs.shape.outlineColor`, the Color menu's Outline setting),
	 *  falling back to `#cccccc`. Whether an outline draws AT ALL is
	 *  `swatchOutlineWidth`'s job. Ignored when the outline-color
	 *  (`outlineHue`) encoding is mapped: the swatch strokes are then a
	 *  faithful key for that encoding and must not be overpainted. */
	swatchOutlineColor?: string | null
	/** LEGACY, read-only (fallback of `swatchOutlineWidths`).
	 *  Stroke width (px) for the swatch outline. `null` / absent / `0` = no
	 *  outline (the historical look and the default — no separate on/off
	 *  toggle, the width IS the switch). */
	swatchOutlineWidth?: number | null
	/** Per-section swatch outline color, keyed like `swatchShapes`. An entry
	 *  wins over the legacy global `swatchOutlineColor` (which used to border
	 *  every section at once); `null` = explicitly auto (pipe in the marks'
	 *  outline color) even when the global is set. */
	swatchOutlineColors?: Partial<Record<SwatchShapeChannel, string | null>>
	/** Per-section swatch outline width (px), keyed like `swatchShapes`.
	 *  Falls back to the legacy global `swatchOutlineWidth`, then the theme's
	 *  default (`Theme.legendSwatchOutlineWidth`); `0` = no outline for that
	 *  section (the width IS the switch), `null` = follow the theme. */
	swatchOutlineWidths?: Partial<Record<SwatchShapeChannel, number | null>>
	/** LEGACY, read-only (fallback of `swatchColors`; each legend has its
	 * own color now). Color used for length / angle / area / opacity legend
	 * swatches when they render as a STANDALONE section (no hue gradient to
	 * inherit from). `null` falls back to the historical `#4f8eda`. The
	 * sidebar exposes one picker that controls all four channels at
	 * once — they all use the same hardcoded blue today, and the most
	 * common need is "pick one color that reads well against my chart
	 * background" rather than per-channel customization. */
	auxLegendSwatchColor?: string | null
	/** Legend-swatch overrides for a PATTERN-led section that isn't paired
	 *  with a hue color (standalone pattern legend). `patternLegendBgColor`
	 *  overrides the swatch tile's background (auto = the Pattern menu's
	 *  Background, else the historical `#e2e8f0`); `patternLegendInkColor`
	 *  overrides the DEFAULT pattern (ink) color (auto = near-black).
	 *  Per-category ink overrides from the Pattern menu still win — the
	 *  legend must stay a faithful key for deliberate per-category colors.
	 *  Both are inert while hue shares the section (swatches follow the hue
	 *  scale there). `null` / absent = auto. */
	patternLegendBgColor?: string | null
	patternLegendInkColor?: string | null
	/** LEGACY, read-only (fallback of `swatchOutlineColors`).
	 * Border (stroke) color for the AREA (size) legend swatch circles.
	 * Only the area swatch is a filled shape with a meaningful outline —
	 * length / angle swatches are lines (their stroke IS the swatch color)
	 * and opacity swatches are borderless fills. `null` falls back to the
	 * historical white (`#ffffff`) outline, which reads the marks apart
	 * against a colored background. */
	auxLegendSwatchStroke?: string | null
	/** LEGACY, read-only (fallback of `swatchShapes`).
	 *  Glyph for Size-led legends (no Color in the section) — a
	 *  `SHAPE_PALETTE` index. `null` = the marks' own shape. Shared across
	 *  those sections like the aux swatch color / stroke above. */
	auxLegendSwatchShape?: number | null
	/** LEGACY, read-only (fallback of `swatchOutlineWidths`).
	 *  Outline width (px) for those Size glyphs. `null` = 1px. */
	auxLegendSwatchStrokeWidth?: number | null
	/** Per-quantitative-channel break + format overrides. Sparse: channels
	 * not present here fall back to `DEFAULT_LEGEND_CHANNEL_CONFIG`. The
	 * scale-building code reads `breaks` to override its domain; the legend
	 * renderer reads `format` + `breakCount` to lay out labels. */
	channels?: Partial<Record<QuantitativeLegendChannel, LegendChannelConfig>>
	/** How many columns the legend arranges its SECTIONS in — the sole
	 * control over that arrangement (`orientation` only governs how entries
	 * flow inside one section). `1` (default) always means a single column:
	 * the sections stack, whatever the position or orientation. With ≥2
	 * legends mapped (e.g. color + shape) and `columns > 1`, each section is
	 * packed into its own column, balanced so the columns stay roughly the
	 * same length. With a single legend, its entries wrap across the columns
	 * instead — the one case that forces entries to stack. */
	columns?: number
	/** Horizontal gap, in pixels, between legend columns. Only meaningful when
	 * `columns > 1`. Defaults to 24. */
	columnGap?: number
	/** When multiple encodings map to the SAME field, merge them into one
	 * legend section (a composed swatch + a single title) instead of drawing
	 * a separate legend per channel. `true` (default) preserves the historical
	 * auto-combine behavior; `false` splits each channel into its own legend
	 * and, in the sidebar, its own swatch + title subsection. */
	combineSameVariable?: boolean
	/** Per-visual styling for the legend ENTRY labels (the Legend panel's
	 * "Legend text" subsection). Sparse: every unset field falls through to
	 * the theme's legend-text defaults (`baseFont.text.legend*`, themselves
	 * falling back to the shared body-text font) — see
	 * `resolveLegendTextFont`. `size` is POINTS, like every other font
	 * control. */
	textFont?: Partial<FontConfig>
	/** How each entry's label text aligns within its row. `null` / absent =
	 * the historical layout: the label cell hugs its text right beside the
	 * swatch, so there is nothing to align within. Once set, the label cell
	 * grows to fill the rest of the row (which stretches to the widest entry,
	 * or to the fixed `width`), giving center / right somewhere to move. */
	textAlign?: LabelAlignment | null
	/** The order the legends draw in, as the "Legends shown" arrows left it:
	 * legend keys, first to last. A legend takes the earliest place any of its
	 * keys holds (a combined legend answers to each channel it shows); a key
	 * not listed keeps its automatic place among the others not listed, after
	 * the listed ones. Absent / empty = the automatic order. */
	order?: LegendChannel[]
	/** "Format legends separately": each legend draws as a box of its own,
	 * placed and framed by its own entry in `perLegend`. Off (default) = one
	 * box holds every legend. */
	separate?: boolean
	/** Per-legend position, arrangement, box and text settings, read only while
	 * `separate` is on. Keyed by the legend's LEAD key (`sectionLeadKey`),
	 * a `LegendChannel`; an open map so the settings catalog lists one entry
	 * for all of them. Sparse: a field a legend hasn't set follows the
	 * shared one above. Read through `legendOwnConfig`, write through
	 * `legendOwnPatch` (`legendEdits.ts`). */
	perLegend?: { [legendKey: string]: LegendOwnConfig }
}

/** The settings one legend can have to itself while legends are formatted
 * separately: the "Position and arrangement", "Box" and "Legend text"
 * subsections. */
export const LEGEND_OWN_FIELDS = [
	"position",
	"insideX",
	"insideY",
	"insideFrom",
	"insideSeed",
	"width",
	"widthUnit",
	"height",
	"heightUnit",
	"orientation",
	"columns",
	"columnGap",
	"showBorder",
	"borderColor",
	"borderRadius",
	"background",
	"padding",
	"textAlign",
	"gradientBarLabelAlign",
	"textFont",
] as const satisfies ReadonlyArray<keyof LegendConfig>
export type LegendOwnField = (typeof LEGEND_OWN_FIELDS)[number]
export type LegendOwnConfig = Partial<Pick<LegendConfig, LegendOwnField>>

/** One legend's config while legends are formatted separately: the shared
 * config with that legend's own entry laid over it. With `separate` off (or
 * no key: the one shared box) it is the config itself. An own field that is
 * present wins even when it is `null` (an explicit "auto"); one stored as
 * `undefined` reads as not set. The text font goes field by field: a font
 * field the legend hasn't set follows the shared one. */
export const legendOwnConfig = (cfg: LegendConfig, key: LegendChannel | null): LegendConfig => {
	if (!cfg.separate || key === null) return cfg
	const own = cfg.perLegend?.[key] ?? {}
	const next: LegendConfig = { ...cfg }
	// Two shared settings fit one box only, so a legend never takes them
	// from the shared config. A shared FLOATING spot: every legend would
	// land on it, one over another, so each starts at the side the shared
	// box floated from. A shared fixed HEIGHT: it was typed for all the
	// legends together.
	if (cfg.position === "inside") {
		next.position = legendStartingPosition(cfg)
		next.insideX = DEFAULT_LEGEND_CONFIG.insideX
		next.insideY = DEFAULT_LEGEND_CONFIG.insideY
	}
	next.insideFrom = undefined
	next.insideSeed = undefined
	next.height = null
	for (const f of LEGEND_OWN_FIELDS) {
		if (own[f] !== undefined) (next as Record<string, unknown>)[f] = own[f]
	}
	if (own.textFont) next.textFont = { ...cfg.textFont, ...own.textFont }
	return next
}

/** Sort legends into the user's order (`LegendConfig.order`). `keysOf` gives
 * every key an item answers to; an item takes its earliest listed key's
 * place, and items with no listed key follow in the order they came. */
export const orderLegends = <T,>(
	items: readonly T[],
	order: readonly LegendChannel[] | undefined,
	keysOf: (item: T) => readonly LegendChannel[],
): T[] => {
	if (!order || order.length === 0) return items.slice()
	const rank = (item: T): number => {
		let best = Infinity
		for (const k of keysOf(item)) {
			const i = order.indexOf(k)
			if (i >= 0 && i < best) best = i
		}
		return best
	}
	return items
		.map((item, i) => ({ item, i, r: rank(item) }))
		.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r - b.r))
		.map((x) => x.item)
}

export const DEFAULT_LEGEND_CONFIG: LegendConfig = {
	enabled: true,
	position: "right",
	orientation: "vertical",
	// Upper-right corner of the plot area: X auto (null) anchors the legend's
	// RIGHT edge just inside the plot's right edge — a top-left-anchored
	// number can't hug that corner without knowing the legend's width. Y is
	// plot-area normalized ((0, 0) bottom-left, (1, 1) top-right) with a small
	// inset so the legend doesn't kiss the top spine.
	insideX: null,
	insideY: 0.98,
	width: null,
	height: null,
	hidden: {},
	showBorder: false,
	borderColor: "#e2e8f0",
	borderRadius: 6,
	gradientLegendStyle: "bar",
	gradientBarLength: null,
	gradientBarThickness: null,
	gradientBarRadius: null,
	gradientBarBorderWidth: null,
	gradientBarBorderColor: null,
	gradientBarTickLength: null,
	gradientBarTickThickness: null,
	gradientBarTickColor: null,
	gradientBarLabelAlign: null,
	shapeLegendFillColor: null,
	shapeLegendStrokeColor: null,
	shapeLegendStrokeWidth: null,
	hueLegendSwatchShape: null,
	hueLegendSwatchSize: null,
	swatchOutlineColor: null,
	swatchOutlineWidth: null,
	auxLegendSwatchColor: null,
	auxLegendSwatchStroke: null,
	auxLegendSwatchShape: null,
	auxLegendSwatchStrokeWidth: null,
	patternLegendBgColor: null,
	patternLegendInkColor: null,
	channels: {},
	columns: 1,
	columnGap: 24,
	combineSameVariable: true,
	textFont: {},
	textAlign: null,
}

export type LegendSide = "top" | "right" | "bottom" | "left"
export const LEGEND_SIDES: readonly LegendSide[] = ["top", "right", "bottom", "left"]
export type LegendPadding = Partial<Record<LegendSide, number>>

/** The legend box's automatic padding (px, every side): an inside legend
 * floats over the plot and keeps a tighter box than one beside it. */
export const LEGEND_AUTO_PADDING = { inside: 12, outside: 16 } as const

/** Automatic padding for a legend at this position. */
export const legendAutoPadding = (position: LegendPosition): number =>
	position === "inside" ? LEGEND_AUTO_PADDING.inside : LEGEND_AUTO_PADDING.outside

/** The Position picker's value: the preset the legend sits at or floated
 * from. An old "Custom coordinates" legend (no `insideFrom`) reads as
 * Right, the side its automatic corner is on. */
export const legendStartingPosition = (
	cfg: Pick<LegendConfig, "position" | "insideFrom">,
): LegendPreset => (cfg.position === "inside" ? (cfg.insideFrom ?? "right") : cfg.position)

/** The position the box's automatic padding goes by. A legend floated from
 * a preset keeps that preset's padding, so typing an X or a Y moves the
 * box without resizing it. */
export const legendPaddingPosition = (
	cfg: Pick<LegendConfig, "position" | "insideFrom">,
): LegendPosition => (cfg.position === "inside" && cfg.insideFrom ? cfg.insideFrom : cfg.position)

const paddingSide = (v: number | undefined): number | null =>
	v != null && Number.isFinite(v) ? Math.max(0, v) : null

/** What a side shows when the chart hasn't set it: the theme's margin
 * (`Theme.legendPadding`, live), else the position's automatic amount. The
 * Legend panel's placeholders read this; the renderer reads
 * `resolveLegendPadding`. */
export const inheritedLegendPadding = (
	position: LegendPosition,
	themePadding: LegendPadding | undefined,
	side: LegendSide,
): number => paddingSide(themePadding?.[side]) ?? legendAutoPadding(position)

/** The padding the legend box renders with, every side resolved: the
 * visual's value where set, else the theme's, else the position's
 * automatic amount. */
export const resolveLegendPadding = (
	cfg: Pick<LegendConfig, "position" | "padding" | "insideFrom">,
	themePadding?: LegendPadding,
): Record<LegendSide, number> => {
	const side = (s: LegendSide) =>
		paddingSide(cfg.padding?.[s]) ??
		inheritedLegendPadding(legendPaddingPosition(cfg), themePadding, s)
	return { top: side("top"), right: side("right"), bottom: side("bottom"), left: side("left") }
}

/** A legend box background: one color at one opacity (0 = transparent).
 * The helpers that paint, seed and complete one are shared with the chart
 * background (`backgroundFill.ts`). */
export type LegendBackground = BackgroundFill

/** The theme fields the legend background falls back to. */
export type LegendBackgroundThemeDefaults = Pick<
	Theme,
	"legendBackgroundColor" | "legendBackgroundOpacity"
>

/** The theme's legend background as the controls show it and charts draw
 * it. A theme with no color (`null`, the transparent box older themes
 * store) reads as white at opacity 0. */
export const themeLegendBackground = (
	theme: LegendBackgroundThemeDefaults,
): LegendBackground =>
	themeBackgroundFill(theme.legendBackgroundColor, theme.legendBackgroundOpacity)

/** The background a legend box draws with: the chart's Custom pick, else
 * the theme's (absent or `null` — "Theme default"). Same chain in the
 * renderer and the Legend panel. */
export const resolveLegendBackground = (
	cfg: Pick<LegendConfig, "background">,
	theme: LegendBackground,
): LegendBackground => resolveBackgroundFill(cfg.background, theme)

/** The patch "Theme default" writes. The shared box drops its pick. A
 * legend formatted separately drops its own too, unless the shared box it
 * would then inherit is Custom: that takes an explicit `null`. */
export const themeLegendBackgroundPatch = (
	shared: Pick<LegendConfig, "background">,
	own: boolean,
): Pick<LegendConfig, "background"> => ({
	background: own && shared.background ? null : undefined,
})

/** Set or clear one side of the legend padding, keeping the record sparse:
 * a cleared side is DELETED (automatic survives a JSON round trip as
 * absence) and the whole record drops when nothing is set. */
export const withLegendPadding = (
	padding: LegendPadding | undefined,
	side: LegendSide,
	px: number | null,
): LegendPadding | undefined => {
	const next: LegendPadding = { ...padding }
	if (px == null) delete next[side]
	else next[side] = Math.max(0, px)
	return Object.keys(next).length > 0 ? next : undefined
}

/** Default gradient-bar tick color — stone-500, legible on both the light
 * and dark legend backgrounds. */
export const DEFAULT_GRADIENT_BAR_TICK_COLOR = "#78716c"

/** Historical gradient-bar corner radius (`rounded-sm` = 2px). */
export const DEFAULT_GRADIENT_BAR_RADIUS = 2

/** Historical gradient-bar thickness (`w-3` / `h-3` = 12px). */
export const DEFAULT_GRADIENT_BAR_THICKNESS = 12

/** Default gradient-bar border color — matches the tick default so a bar
 * with both ticks and a border reads as one stroke system. */
export const DEFAULT_GRADIENT_BAR_BORDER_COLOR = DEFAULT_GRADIENT_BAR_TICK_COLOR

/** The gradient bar's fully-resolved display options — the sparse
 * `gradientBar*` fields on `LegendConfig` with defaults applied, in the
 * shape the legend renderer consumes. */
export type GradientBarStyle = {
	/** Bar length in px; `null` = auto (historical sizing). */
	length: number | null
	/** Cross-axis size in px (width vertical, height horizontal). */
	thickness: number
	radius: number
	/** `0` = no border. */
	borderWidth: number
	borderColor: string
	/** `0` = no ticks. */
	tickLength: number
	tickThickness: number
	tickColor: string
	/** `null` = orientation default (center horizontal, left vertical). */
	labelAlign: LabelAlignment | null
}

/** The theme's gradient-bar defaults (Settings → Themes → Legends →
 * Gradient legend). Unlike the seeded legend fields these follow the theme
 * LIVE: a visual's `gradientBar*` stays null until edited. */
export const GRADIENT_BAR_THEME_KEYS = [
	"legendGradientBarLength",
	"legendGradientBarThickness",
	"legendGradientBarRadius",
	"legendGradientBarBorderWidth",
	"legendGradientBarBorderColor",
	"legendGradientBarTickLength",
	"legendGradientBarTickThickness",
	"legendGradientBarTickColor",
	"legendGradientBarLabelAlign",
] as const satisfies ReadonlyArray<keyof Theme>

export type GradientBarThemeDefaults = Partial<
	Pick<Theme, (typeof GRADIENT_BAR_THEME_KEYS)[number]>
>

/** The gradient bar as it renders: each field the visual set, else the
 * theme's, else the built-in default. Same chain in the renderer and the
 * Legend panel's placeholders / reset links. `length: null` = auto. */
export const resolveGradientBarStyle = (
	cfg: LegendConfig,
	theme: GradientBarThemeDefaults
): GradientBarStyle => ({
	length: cfg.gradientBarLength ?? theme.legendGradientBarLength ?? null,
	thickness: Math.max(
		0,
		cfg.gradientBarThickness ??
			theme.legendGradientBarThickness ??
			DEFAULT_GRADIENT_BAR_THICKNESS
	),
	radius:
		cfg.gradientBarRadius ??
		theme.legendGradientBarRadius ??
		DEFAULT_GRADIENT_BAR_RADIUS,
	borderWidth: Math.max(
		0,
		cfg.gradientBarBorderWidth ?? theme.legendGradientBarBorderWidth ?? 0
	),
	borderColor:
		cfg.gradientBarBorderColor ??
		theme.legendGradientBarBorderColor ??
		DEFAULT_GRADIENT_BAR_BORDER_COLOR,
	tickLength: cfg.gradientBarTickLength ?? theme.legendGradientBarTickLength ?? 0,
	tickThickness:
		cfg.gradientBarTickThickness ?? theme.legendGradientBarTickThickness ?? 1,
	tickColor:
		cfg.gradientBarTickColor ??
		theme.legendGradientBarTickColor ??
		DEFAULT_GRADIENT_BAR_TICK_COLOR,
	labelAlign: cfg.gradientBarLabelAlign ?? theme.legendGradientBarLabelAlign ?? null,
})

// ---------------------------------------------------------------------------
// Tooltip config
// ---------------------------------------------------------------------------

export type TooltipConfig = {
	enabled: boolean
	/** Field names to show in the tooltip. Empty array = show every field
	 * present in the hovered row. */
	visibleFields: string[]
	/** Optional CSS rules applied to a wrapping `<div class="vc-tooltip">`.
	 * Stored as typed; `sanitizeTooltipCss` (`tooltipSanitize.ts`) decides
	 * at render time whether it is applied (it can't leave the tooltip's
	 * rule or fetch anything). Only applied while `useCustomHtml` is true
	 * (the sidebar hides the box otherwise). */
	customCss: string
	/** Optional HTML template for tooltip content. When `useCustomHtml` is
	 * true, this template replaces the default field-list layout —
	 * `{{fieldName}}` placeholders are substituted with the hovered row's
	 * values (HTML-escaped), and the result is reduced to formatting tags
	 * by `sanitizeTooltipHtml` before it is rendered. When false, the content
	 * is retained but inert; the tooltip uses the field-list layout
	 * filtered by `visibleFields`. */
	customHtml: string
	/** When true, the tooltip renders `customHtml` instead of the
	 * checkbox-driven field list. Enabling the toggle seeds empty
	 * HTML/CSS textareas with the defaults as a starter template.
	 * Optional for back-compat with visuals saved before this
	 * field existed — `undefined` is treated as `false`. */
	useCustomHtml?: boolean
	/** LINE CHARTS only (a connection field mapped on a scatter): restrict
	 * the full tooltip to the points that are actually DRAWN. "Show points"
	 * can thin a line's markers down to the first, the last, both ends, or
	 * every Nth — but the hover snaps to the nearest point anywhere along
	 * the line, so the tooltip was reporting values at places with no point
	 * to read them off. With this on, a stretch of bare line reports only
	 * the line's own identity: its connection variable, and only when that
	 * variable is one of the Fields shown (otherwise the hover shows
	 * nothing at all). Points still report the full row. Optional — absent
	 * / `false` is the old behavior, so saved visuals load unchanged. */
	pointsOnly?: boolean
	/** Master toggle for pointer-hover interactions (the "Show hover"
	 * checkbox under the Hover subsection). When off, the legend-highlight
	 * behavior below is disabled regardless of its own flag. Independent of
	 * `enabled`, which gates the mark tooltip. Optional for back-compat —
	 * `undefined` is treated as `true`. */
	hoverEnabled?: boolean
	/** When true (and `hoverEnabled`), hovering a categorical legend entry
	 * highlights the matching marks per the appearance options below.
	 * Optional for back-compat — `undefined` is treated as `true`. */
	legendHighlight?: boolean
	/** Recolor (fill) color applied to hovered marks when `hoverRecolor` is on.
	 * `undefined` → `DEFAULT_HOVER_HIGHLIGHT_COLOR`. */
	hoverHighlightColor?: string
	/** Repaint hovered marks' fill with `hoverHighlightColor` on hover — the
	 * opt-in "highlight with a color" toggle (reveals the color picker).
	 * `undefined` → `false`. */
	hoverRecolor?: boolean
	/** Outline hovered marks on hover. `undefined` → `false`. */
	hoverOutline?: boolean
	/** Outline (stroke) color, independent of the recolor fill. `undefined`
	 * → `DEFAULT_HOVER_OUTLINE_COLOR`. */
	hoverOutlineColor?: string
	/** Outline stroke width in px when `hoverOutline` is on. `undefined`
	 * → `DEFAULT_HOVER_OUTLINE_WIDTH` (2). */
	hoverOutlineWidth?: number
	/** Fade the non-matched marks on hover. `undefined` → `true`. */
	hoverFade?: boolean
	/** How strongly non-matched marks fade, 0–1 (0 = no change, 1 = fully
	 * transparent). Resulting opacity multiplier is `1 - hoverFadeAmount`.
	 * `undefined` → `0.85` (matched marks stay, others drop to ~15%). */
	hoverFadeAmount?: number
	/** Tooltip box — the container every tooltip (default field list OR a
	 * custom HTML template) renders in. Every field here is SPARSE against
	 * the theme (Settings → Themes → Tooltips): an absent entry follows the
	 * theme live, a present one pins this visual. `resolveTooltipBox` is
	 * the one chain. Text WRAPS inside the box; `tooltipMaxWidth` (px)
	 * caps how wide it grows before wrapping. */
	tooltipMaxWidth?: number
	/** Corner radius in px. */
	tooltipCornerRadius?: number
	/** Outline (1px border) color. `null` = Auto: a light hairline in the
	 * light UI, a dark one in the dark UI. */
	tooltipOutlineColor?: string | null
	/** Background fill. `null` = Auto: white in the light UI, dark stone in
	 * the dark UI. A set color also flips the text ink to whichever of
	 * black / white reads on it. */
	tooltipBackgroundColor?: string | null
	/** Background opacity 0–1 (text stays fully opaque). */
	tooltipBackgroundOpacity?: number
	/** Drop-shadow size in px (the blur; the shadow also sits half that far
	 * below the box). `0` = no shadow. */
	tooltipShadowSize?: number
	/** Shadow color. */
	tooltipShadowColor?: string
	/** Shadow opacity 0–1. */
	tooltipShadowOpacity?: number
}

/** Default recolor (fill) color for hover highlighting — a strong gold that
 * reads against most palettes. Users override it in the Hover panel. */
export const DEFAULT_HOVER_HIGHLIGHT_COLOR = "#FFD400"

/** Default outline (stroke) color for hover highlighting — a near-black that
 * reads as a crisp border on most fills. Independent of the recolor color. */
export const DEFAULT_HOVER_OUTLINE_COLOR = "#111827"

/** Default outline stroke width (px) for hover highlighting. */
export const DEFAULT_HOVER_OUTLINE_WIDTH = 2

export const DEFAULT_TOOLTIP_CONFIG: TooltipConfig = {
	enabled: true,
	visibleFields: [],
	customCss: "",
	customHtml: "",
	useCustomHtml: false,
	pointsOnly: false,
	hoverEnabled: true,
	legendHighlight: true,
	hoverHighlightColor: DEFAULT_HOVER_HIGHLIGHT_COLOR,
	// Recolor + outline are opt-in (a color is a deliberate choice); fade is
	// the default emphasis so hovering "just works" out of the box.
	hoverRecolor: false,
	hoverOutline: false,
	hoverOutlineColor: DEFAULT_HOVER_OUTLINE_COLOR,
	hoverOutlineWidth: DEFAULT_HOVER_OUTLINE_WIDTH,
	hoverFade: true,
	hoverFadeAmount: 0.85,
	// No tooltip-box entries: absent = follow the theme (`resolveTooltipBox`).
}

/** The per-visual tooltip-box keys — the sparse slice of `TooltipConfig`
 * that the Tooltips panel's Box group writes and `resolveTooltipBox` reads. */
export const TOOLTIP_BOX_KEYS = [
	"tooltipMaxWidth",
	"tooltipCornerRadius",
	"tooltipOutlineColor",
	"tooltipBackgroundColor",
	"tooltipBackgroundOpacity",
	"tooltipShadowSize",
	"tooltipShadowColor",
	"tooltipShadowOpacity",
] as const satisfies ReadonlyArray<keyof TooltipConfig>

export type TooltipBoxKey = (typeof TOOLTIP_BOX_KEYS)[number]

/** Theme defaults the tooltip box falls back to. */
export type TooltipBoxThemeDefaults = Pick<Theme, TooltipBoxKey>

/** The tooltip box as it RENDERS: every setting resolved, visual first,
 * then theme. */
export type ResolvedTooltipBox = {
	maxWidth: number
	cornerRadius: number
	outlineColor: string | null
	backgroundColor: string | null
	backgroundOpacity: number
	shadowSize: number
	shadowColor: string
	shadowOpacity: number
}

/** The tooltip box a visual renders with: each setting the visual pinned,
 * else the theme's. Colors distinguish `undefined` (follow the theme) from
 * `null` (this visual says Auto even if the theme set a color). Same chain
 * in the renderer, the sidebar, and the Custom CSS seed. */
export const resolveTooltipBox = (
	cfg: Pick<TooltipConfig, TooltipBoxKey>,
	theme: TooltipBoxThemeDefaults
): ResolvedTooltipBox => ({
	maxWidth: cfg.tooltipMaxWidth ?? theme.tooltipMaxWidth,
	cornerRadius: cfg.tooltipCornerRadius ?? theme.tooltipCornerRadius,
	outlineColor:
		cfg.tooltipOutlineColor === undefined
			? theme.tooltipOutlineColor
			: cfg.tooltipOutlineColor,
	backgroundColor:
		cfg.tooltipBackgroundColor === undefined
			? theme.tooltipBackgroundColor
			: cfg.tooltipBackgroundColor,
	backgroundOpacity:
		cfg.tooltipBackgroundOpacity ?? theme.tooltipBackgroundOpacity,
	shadowSize: cfg.tooltipShadowSize ?? theme.tooltipShadowSize,
	shadowColor: cfg.tooltipShadowColor ?? theme.tooltipShadowColor,
	shadowOpacity: cfg.tooltipShadowOpacity ?? theme.tooltipShadowOpacity,
})

/** Whether a visual pins any tooltip-box setting (lights the Tooltips
 * subsection's "changed" dot). */
export const hasTooltipBoxOverride = (
	cfg: Pick<TooltipConfig, TooltipBoxKey>
): boolean => TOOLTIP_BOX_KEYS.some((k) => cfg[k] !== undefined)

// ---------------------------------------------------------------------------
// Labels config
// ---------------------------------------------------------------------------

export type LabelFontKey =
	| "title"
	| "subtitle"
	| "xAxisTitle"
	| "yAxisTitle"
	// Shared facet-title styling. Used directly for wrap mode and for
	// single-axis grids (col-only / row-only). In a both-axes grid it acts as
	// the base that the two per-strip slots below layer on top of.
	| "facetTitle"
	// Per-strip facet-title slots, only meaningful (and only surfaced in the UI)
	// when BOTH facetCol and facetRow are mapped, so the top column-header strip
	// and left row-header strip can be styled independently. Each layers over
	// `facetTitle`, so a visual that only ever set `facetTitle` keeps its look.
	| "facetColTitle"
	| "facetRowTitle"
	// Per-panel title slot for hide-empty compacted grids (panels get a title
	// band showing the compacted dimension's value). Layers over `facetTitle`
	// like the per-strip slots, so unset = today's look. Wrap-mode per-panel
	// titles keep using `facetTitle` directly — this key styles ONLY the
	// compact-grid panel titles.
	| "facetPanelTitle"
	// LEGACY (read-only): flow-layout node labels were styled here until
	// 2026-10-19. They're Data Labels now; `foldFlowNodeTitles` moves any
	// stored entry into the visual's Data Labels config on intake, and
	// nothing renders from this key.
	| "nodeTitle"
	| `legend:${LegendChannel}`

export const legendFontKey = (ch: LegendChannel): LabelFontKey => `legend:${ch}`

/** The per-visual swatch-shape choice for a legend section: the
 * per-channel `swatchShapes` entry, falling back to the legacy global
 * `hueLegendSwatchShape` for `hue` (so visuals saved before per-section
 * shapes keep their hue glyph). `null` = follow the theme — resolve the
 * rendered glyph with `resolveLegendSwatchShape`. */
export const legendSwatchShape = (
	cfg: Pick<LegendConfig, "swatchShapes" | "hueLegendSwatchShape">,
	ch: SwatchShapeChannel
): LegendSwatchShapeChoice => {
	const perChannel = cfg.swatchShapes?.[ch]
	if (perChannel != null) return perChannel
	return ch === "hue" ? (cfg.hueLegendSwatchShape ?? null) : null
}

/** The stroke a legend draws where no color encoding speaks for it, when
 * the theme sets none (`Theme.legendNeutralStroke`): the dark contrast the
 * Shape legend's glyph outlines have always drawn in. */
export const DEFAULT_LEGEND_NEUTRAL_STROKE = "#1f2937"

/** THE color of a legend stroke with no color encoding — the standalone
 * Shape legend's glyph outlines, and the neutral line / outline of a
 * thickness, part or interval legend (a stroke whose color varies by
 * another variable): the theme's `legendNeutralStroke`, else
 * `DEFAULT_LEGEND_NEUTRAL_STROKE`. The renderer, the Legend panel's rows
 * (their defaults) and the theme editor's placeholder read it. Neutral
 * FILLS keep the swatch color (`legendSwatchColor`). */
export const resolveLegendNeutralStroke = (theme: Pick<Theme, "legendNeutralStroke">): string =>
	theme.legendNeutralStroke ?? DEFAULT_LEGEND_NEUTRAL_STROKE

/** Theme defaults the swatch resolvers below fall back to. */
export type LegendSwatchThemeDefaults = Pick<
	Theme,
	| "legendSwatchShape"
	| "legendSwatchSize"
	| "legendSwatchOutlineColor"
	| "legendSwatchOutlineWidth"
>

/** The glyph a legend section's swatches RENDER with: the visual's choice
 * when it made one, else the theme's default. */
export const resolveLegendSwatchShape = (
	cfg: Pick<LegendConfig, "swatchShapes" | "hueLegendSwatchShape">,
	theme: Pick<Theme, "legendSwatchShape">,
	ch: SwatchShapeChannel
): LegendSwatchShape => {
	const choice = legendSwatchShape(cfg, ch)
	if (choice === "rect") return null
	// Text is a text legend's form only; anywhere else it reads as unset.
	if (choice === "text") return theme.legendSwatchShape
	return choice ?? theme.legendSwatchShape
}

/** Swatch size (px) a legend section renders with: the visual's value,
 * else the theme's default. */
export const resolveLegendSwatchSize = (
	cfg: Pick<LegendConfig, "swatchSizes" | "hueLegendSwatchSize">,
	theme: Pick<Theme, "legendSwatchSize">,
	ch: SwatchShapeChannel
): number => legendSwatchSize(cfg, ch) ?? theme.legendSwatchSize

/** Swatch outline width (px) a legend section renders with: the visual's
 * value (per-section, then legacy global), else the theme's default. `0`
 * = no outline. */
export const resolveLegendSwatchOutlineWidth = (
	cfg: Pick<LegendConfig, "swatchOutlineWidths" | "swatchOutlineWidth">,
	theme: Pick<Theme, "legendSwatchOutlineWidth">,
	ch: SwatchShapeChannel
): number =>
	legendSwatchOutlineWidth(cfg, ch) ?? theme.legendSwatchOutlineWidth

/** Swatch outline color a legend section renders with: the visual's value
 * (per-section, then legacy global), else the theme's default, else
 * `auto` — the caller's chain for what the swatch depicts (the marks'
 * outline for mark stand-ins, the theme's legend-swatch outline for
 * aux-painted sections). Same chain in the renderer and the panel. */
export const resolveLegendSwatchOutlineColor = (
	cfg: Pick<LegendConfig, "swatchOutlineColors" | "swatchOutlineColor">,
	theme: Pick<Theme, "legendSwatchOutlineColor">,
	ch: SwatchShapeChannel,
	auto: string
): string =>
	legendSwatchOutlineColor(cfg, ch) ?? theme.legendSwatchOutlineColor ?? auto

/** The per-visual swatch size (px) for a legend section, paired with the
 * shape. `null` = follow the theme (`resolveLegendSwatchSize`). */
export const legendSwatchSize = (
	cfg: Pick<LegendConfig, "swatchSizes" | "hueLegendSwatchSize">,
	ch: SwatchShapeChannel
): number | null => {
	const perChannel = cfg.swatchSizes?.[ch]
	if (perChannel !== undefined) return perChannel
	return ch === "hue" ? (cfg.hueLegendSwatchSize ?? null) : null
}

/** Resolve a legend section's swatch outline color: the per-channel entry
 * (where `null` means explicitly auto), falling back to the legacy global
 * `swatchOutlineColor` — which bordered every section at once — so visuals
 * saved before per-section outlines keep their look. `null` = pipe in the
 * marks' outline color (the render site's chain). */
export const legendSwatchOutlineColor = (
	cfg: Pick<LegendConfig, "swatchOutlineColors" | "swatchOutlineColor">,
	ch: SwatchShapeChannel
): string | null => {
	const perChannel = cfg.swatchOutlineColors?.[ch]
	if (perChannel !== undefined) return perChannel
	return cfg.swatchOutlineColor ?? null
}

/** Resolve a legend section's swatch outline width (px), same fallback chain
 * as the color. `0` / `null` = no outline. */
export const legendSwatchOutlineWidth = (
	cfg: Pick<LegendConfig, "swatchOutlineWidths" | "swatchOutlineWidth">,
	ch: SwatchShapeChannel
): number | null => {
	const perChannel = cfg.swatchOutlineWidths?.[ch]
	if (perChannel !== undefined) return perChannel
	return cfg.swatchOutlineWidth ?? null
}

export type LabelAlignment = "left" | "center" | "right"

/** Vertical placement of a title within its band / strip. Today only the
 * facet ROW-title strip honors it (rows can differ in height, so the title
 * can hug the top / center / bottom of each row's own plot rect). Missing
 * entries fall back to "middle" (the previous hard-coded default). */
export type VerticalAlignment = "top" | "middle" | "bottom"

/** Which side of its panel a per-panel facet title sits on ("Placement" in
 * the Facet titles row). `top` is the band above the panel (the default and
 * the only placement before Nov 2026); `left` / `right` reserve a band
 * beside the panel instead. */
export type TitlePlacementSide = "top" | "left" | "right"

/** A per-panel facet title's placement. A side band reads the title
 * VERTICALLY by default (rotated -90° on the left, 90° on the right, like a
 * y-axis title); `horizontal` ("Read title horizontally") keeps it upright,
 * and the band widens to the widest title. Meaningless on `top`, where the
 * title always reads upright. */
export type TitlePlacement = {
	side: TitlePlacementSide
	horizontal?: boolean
}

export const DEFAULT_TITLE_PLACEMENT: TitlePlacement = { side: "top" }

/** See `LabelsConfig.titlePrefix`. `font` fields fall back to the TITLE's
 * resolved font (not the theme base), so an untouched prefix matches the
 * title exactly; sizes are points like every other FontConfig. */
export type TitlePrefixConfig = {
	enabled: boolean
	text: string
	font?: Partial<FontConfig>
}

export type LabelsConfig = {
	title: string
	subtitle: string
	/** Axis title text as a THREE-STATE value:
	 *   • `undefined` — never customized → renderers fall back to the field
	 *     name (the sidebar shows that field name as a grayed placeholder).
	 *   • `""` — user explicitly cleared it → NO title is drawn.
	 *   • any other string — custom title.
	 * `migrateLabelsConfig` collapses legacy `""` (which used to mean "use the
	 * field name") back to `undefined` so pre-versioning visuals keep their
	 * field-name titles. */
	xAxisTitle?: string
	yAxisTitle?: string
	/** Legend title overrides, same three-state semantics as the axis titles:
	 * a missing entry falls back to the field / feature name; an entry set to
	 * `""` draws no legend header. */
	legendTitles: Partial<Record<LegendChannel, string>>
	baseFont: BaseFontConfig
	fontOverrides: Partial<Record<LabelFontKey, Partial<FontConfig>>>
	/** Horizontal alignment per title slot. Missing entries fall back to
	 * "center" (the previous hard-coded default). Renderers consult this to
	 * place chart title / subtitle inside `width`, axis titles along the
	 * axis's spine, and legend titles inside the legend column. */
	titleAlignments?: Partial<Record<LabelFontKey, LabelAlignment>>
	/** Vertical alignment per title slot. Missing entries fall back to
	 * "middle". Only the facet row-title strip consumes this today: it moves
	 * each row's title to the top / center / bottom of that row's plot rect,
	 * so rows of different heights line their titles up as chosen. */
	titleVerticalAlignments?: Partial<Record<LabelFontKey, VerticalAlignment>>
	/** Rotation per title slot, in degrees (-180…180, positive = clockwise),
	 * applied about the title's anchor point. Missing / 0 entries mean
	 * upright (the writes stay sparse — 0 is deleted). Only the facet-title
	 * slots consume this today (wrap panel titles, grid column / row header
	 * strips, compact-grid panel titles): it lets facet labels read
	 * vertically beside their panels, typically paired with an offset since
	 * the solver's band reserve doesn't grow for the rotated extent. */
	titleAngles?: Partial<Record<LabelFontKey, number>>
	/** Placement per title slot — only the per-panel facet-title slots
	 * (`facetTitle` for wrap panels, `facetPanelTitle` for compacted grids)
	 * consume it. Sparse: an entry is stored only for a side placement
	 * (`top` is deleted on write), so absent = the top band. The layout
	 * solver reserves the side band in every cell's chrome
	 * (`FacetLabelInput.side`), so a side title never overlaps the plot. */
	titlePlacements?: Partial<Record<LabelFontKey, TitlePlacement>>
	/** "Wrap text" per title slot: the target line length in CHARACTERS
	 * (`wrapByCharCount` — breaks at the space or hyphen nearest the
	 * target, never mid-word). Sparse: an entry exists only while wrapping
	 * is on, so absent = one line per title. Only the facet-title slots
	 * consume it, and each reads ONLY its own key (`facetTitle` for wrap
	 * panels and a lone row / column strip; the per-strip / per-panel slots
	 * in a both-axes grid) — no layering over `facetTitle`, so the box a
	 * shape shows is always the one that turns its wrapping off. */
	titleWraps?: Partial<Record<LabelFontKey, number>>
	/** "Color by facet": when true, each facet title is colored per facet
	 * VALUE via `facetTitleColors`. The stored colors stay put when this is
	 * off — unchecking reverts every title to its slot's resolved color
	 * without losing the picks, so re-checking restores them. */
	facetTitleColorByValue?: boolean
	/** Sparse per-facet-value title colors, keyed by the facet VALUE string
	 * (a wrap panel key, or a grid row / column value). Missing entries fall
	 * back to the slot's resolved title color (the theme's title color unless
	 * a facet-title font override sets one). Only consulted while
	 * `facetTitleColorByValue` is true — see `facetTitleColorOf`. */
	facetTitleColors?: Record<string, string>
	/** When true, the y-axis title is drawn upright (0°) instead of rotated
	 * -90°. Pairs with the auto-margin logic so a long horizontal title can
	 * push the plot rightward to fit. */
	yAxisTitleHorizontal?: boolean
	/** Per-title pixel offset applied AFTER the solver computes anchor
	 * positions. `+x` moves right, `+y` moves down (SVG convention). The
	 * solver also feeds these offsets into margin estimation so titles
	 * pushed outward grow the canvas reserve rather than clipping.
	 * `distance` is LEGACY: only the retired `nodeTitle` slot ever stored
	 * it, and nothing reads it now (see `foldFlowNodeTitles`). */
	titleOffsets?: Partial<
		Record<LabelFontKey, { x?: number; y?: number; distance?: number }>
	>
	/** Optional run of text drawn in front of the chart title — the
	 * "FIGURE 5." in "FIGURE 5. Distribution of …" — with its own font so it
	 * can be bold / colored / sized apart from the title proper. Absent or
	 * `enabled: false` draws nothing (the typed text and font survive an
	 * unchecked box, like `facetTitleColors`, so re-checking restores them).
	 * The prefix and the title's first line share ONE text chunk, so the
	 * title's alignment and position offset place the combined run: a
	 * left-aligned title starts at the same x with or without its prefix.
	 * See `chartTitlePrefixOf` / `resolveTitlePrefixFont`. */
	titlePrefix?: TitlePrefixConfig
	/** "Titles shown" unchecks: a title slot set to `true` is not drawn and
	 * reserves no space, whatever text it holds. Sparse — showing a title
	 * deletes its entry, so absent = shown. A new chart starts with the chart
	 * title and subtitle unchecked (they have no text yet); stored visuals keep what
	 * they saved. The typed text, font and offsets survive a hidden title,
	 * so re-checking restores it.
	 * Covers the chart title (prefix included), subtitle, axis titles,
	 * per-channel legend titles (`legend:<channel>`) and facet titles (the
	 * facet slots — see `hiddenFacetTitles`). Read through `visibleLabels` /
	 * `shownLegendTitle` / `hiddenFacetTitles`, never directly by a
	 * renderer. */
	hiddenTitles?: Partial<Record<LabelFontKey, true>>
}

export const DEFAULT_LABELS_CONFIG: LabelsConfig = {
	title: "",
	subtitle: "",
	// xAxisTitle / yAxisTitle intentionally omitted: `undefined` = "never
	// customized" so a fresh chart falls back to the field name. `""` is
	// reserved for "user explicitly cleared it → no title".
	legendTitles: {},
	baseFont: {
		titles: { ...DEFAULT_BASE_FONT_CONFIG.titles },
		text: { ...DEFAULT_BASE_FONT_CONFIG.text },
	},
	fontOverrides: {},
	titleAlignments: {},
	titleVerticalAlignments: {},
	titleAngles: {},
	titlePlacements: {},
	titleWraps: {},
	facetTitleColorByValue: false,
	facetTitleColors: {},
	yAxisTitleHorizontal: false,
	titleOffsets: {},
	// A new chart has no title or subtitle text, so their boxes start
	// unchecked rather than reading "shown" over nothing.
	hiddenTitles: { title: true, subtitle: true },
}

/** Theme-seeded base alignment for a title slot: the chart title / subtitle
 * / legend-title slots read their `baseFont.titles.*Alignment`; everything
 * else defaults to "center". This is the layer UNDER per-visual
 * `titleAlignments` — the sidebar compares against it so theme defaults
 * don't read as user edits. */
export const baseTitleAlignmentOf = (
	titles: TitlesFontConfig,
	key: LabelFontKey
): LabelAlignment => {
	if (key === "title") return titles.primaryAlignment ?? "center"
	if (key === "subtitle") return titles.subtitleAlignment ?? "center"
	if (key.startsWith("legend:")) return titles.legendAlignment ?? "center"
	return "center"
}

/** Resolve a stored alignment for a title slot: an explicit per-visual
 * `titleAlignments` entry wins, else the theme-seeded base. */
export const titleAlignmentOf = (
	labels: LabelsConfig,
	key: LabelFontKey
): LabelAlignment =>
	labels.titleAlignments?.[key] ??
	baseTitleAlignmentOf(labels.baseFont.titles, key)

/** Map an alignment to an SVG `text-anchor` value. */
export const textAnchorFromAlignment = (
	a: LabelAlignment
): "start" | "middle" | "end" =>
	a === "left" ? "start" : a === "right" ? "end" : "middle"

/** Per-facet-value title color: the `facetTitleColors` entry for the value,
 * gated on the "Color by facet" checkbox. `undefined` = use the slot's
 * resolved font color. Shared by every facet-title render site (grid header
 * strips, wrap / compact-grid panel labels) so the lookups can't drift. */
export const facetTitleColorOf = (
	labels: Pick<LabelsConfig, "facetTitleColorByValue" | "facetTitleColors">,
	value: string | null | undefined
): string | undefined =>
	labels.facetTitleColorByValue === true && value != null
		? labels.facetTitleColors?.[value]
		: undefined

/** RENDER-side facet-title colors with defaults (e.g. the marks' colors when
 * the facet variable is also the Color variable — `facetTitleLinkedColors`)
 * laid UNDER the stored per-value picks, so an explicit pick still wins.
 * Never persisted. Same object back when there's nothing to add. */
export const withFacetTitleColorDefaults = <
	L extends Pick<LabelsConfig, "facetTitleColors">,
>(
	labels: L,
	defaults: Record<string, string>
): L =>
	Object.keys(defaults).length === 0
		? labels
		: {
				...labels,
				facetTitleColors: { ...defaults, ...labels.facetTitleColors },
			}

/** The chart-title prefix that actually renders: the stored text when the
 * "Add prefix" box is checked and the text isn't blank, else `null`. Gates
 * at lookup time so unchecking hides the prefix without discarding it. */
export const chartTitlePrefixOf = (labels: LabelsConfig): string | null => {
	const p = labels.titlePrefix
	if (!p || p.enabled !== true) return null
	const text = p.text.trim()
	return text.length > 0 ? text : null
}

/** Whether the "Titles shown" checkbox for a title slot is unchecked. */
export const isTitleHidden = (labels: LabelsConfig, key: LabelFontKey): boolean =>
	labels.hiddenTitles?.[key] === true

/** The labels a renderer draws from: hidden chart / subtitle / axis titles
 * collapse to `""` — the existing "no title, no space" state every layout
 * path already honors — and a hidden chart title takes its prefix with it.
 * Legend titles are NOT blanked here: their text also drives which
 * same-field legends combine, so hiding one must not regroup them; the
 * legend's header reads `shownLegendTitle` instead. Returns `labels` itself
 * when nothing is hidden. */
export const visibleLabels = (labels: LabelsConfig): LabelsConfig => {
	const hidden = labels.hiddenTitles
	if (!hidden) return labels
	const next: LabelsConfig = { ...labels }
	let changed = false
	if (hidden.title) {
		next.title = ""
		delete next.titlePrefix
		changed = true
	}
	if (hidden.subtitle) {
		next.subtitle = ""
		changed = true
	}
	if (hidden.xAxisTitle) {
		next.xAxisTitle = ""
		changed = true
	}
	if (hidden.yAxisTitle) {
		next.yAxisTitle = ""
		changed = true
	}
	return changed ? next : labels
}

/** A legend section's title override as drawn: `""` (no header, no space)
 * when its "Titles shown" box is unchecked, else the stored three-state
 * `legendTitles` entry (undefined = fall back to the field name). */
export const shownLegendTitle = (
	labels: LabelsConfig,
	ch: LegendChannel
): string | undefined =>
	isTitleHidden(labels, legendFontKey(ch)) ? "" : labels.legendTitles?.[ch]

/** Which facet-title areas "Titles shown" has switched off. The checkboxes
 * mirror the Titles panel's facet subsections: a wrap / single-axis facet
 * has ONE "Facet titles" box (`facetTitle`) covering whatever it draws;
 * a both-axes grid (`split`) has separate Column / Row (+ Panel, under
 * hide-empty compaction) boxes on the per-strip slots. Each area reads
 * only the key its own mode offers, so a box unchecked in one shape can't
 * hide titles in the other shape with no checkbox left to undo it. A
 * hidden area neither draws nor reserves its band / strip. */
export const hiddenFacetTitles = (
	labels: LabelsConfig,
	split: boolean
): { panel: boolean; col: boolean; row: boolean } => {
	if (!split) {
		const all = isTitleHidden(labels, "facetTitle")
		return { panel: all, col: all, row: all }
	}
	return {
		panel: isTitleHidden(labels, "facetPanelTitle"),
		col: isTitleHidden(labels, "facetColTitle"),
		row: isTitleHidden(labels, "facetRowTitle"),
	}
}

/** Whether the chart draws a title band at all: typed title text OR an
 * active prefix (a prefix with an empty title still renders, so the user
 * sees what they typed). Every title-presence check — solver band, inside-
 * legend plot mapping, the render gate — must agree, so they all read this. */
export const hasChartTitle = (labels: LabelsConfig): boolean =>
	labels.title.length > 0 || chartTitlePrefixOf(labels) !== null

/** Effective chart-title prefix font: the visual's prefix override, then
 * the theme's prefix defaults (`titles.prefix*`), then the RESOLVED title
 * font (px sizes, see `resolveTitleFont`) — so an untouched prefix inherits
 * whatever the title renders with, including the title's own per-visual
 * override. Configured sizes are points; the returned `size` is px. */
export const resolveTitlePrefixFont = (
	titleFont: FontConfig,
	titles: TitlesFontConfig,
	prefixFont: Partial<FontConfig> | undefined
): FontConfig => {
	const sizePt = prefixFont?.size ?? titles.prefixSize
	return {
		family: prefixFont?.family ?? titles.prefixFamily ?? titleFont.family,
		color: prefixFont?.color ?? titles.prefixColor ?? titleFont.color,
		size: sizePt !== undefined ? ptToPx(sizePt) : titleFont.size,
		weight: prefixFont?.weight ?? titles.prefixWeight ?? titleFont.weight,
		italic: prefixFont?.italic ?? titles.prefixItalic ?? titleFont.italic ?? false,
		underline:
			prefixFont?.underline ??
			titles.prefixUnderline ??
			titleFont.underline ??
			false,
	}
}

// ---------------------------------------------------------------------------
// Font resolution
// ---------------------------------------------------------------------------

/**
 * Build the effective FontConfig for a title-like slot by combining the base
 * titles config (picking the right size for the slot) with the per-label
 * override (if any).
 *
 * Configured sizes are POINTS; the returned `size` is px (see lib/fontUnit).
 * Every consumer — render sites and text measurement alike — works in px.
 */
export const resolveTitleFont = (
	base: BaseFontConfig,
	slot: "primary" | "subtitle" | "secondary" | "legend",
	override: Partial<FontConfig> | undefined
): FontConfig => {
	// Legend section titles default to the secondary (axis title) SIZE but
	// may carry their own per-slot size.
	const size =
		slot === "primary"
			? base.titles.primarySize
			: slot === "subtitle"
				? base.titles.subtitleSize
				: slot === "legend"
					? (base.titles.legendSize ?? base.titles.secondarySize)
					: base.titles.secondarySize
	const slotWeight =
		slot === "subtitle"
			? base.titles.subtitleWeight
			: slot === "secondary"
				? base.titles.secondaryWeight
				: slot === "legend"
					? base.titles.legendWeight
					: undefined
	const slotFamily =
		slot === "subtitle"
			? base.titles.subtitleFamily
			: slot === "secondary"
				? base.titles.secondaryFamily
				: slot === "legend"
					? base.titles.legendFamily
					: undefined
	// Axis / facet titles and legend section titles carry a per-slot color +
	// style; the primary / subtitle tiers follow the shared title values.
	const slotColor =
		slot === "secondary"
			? base.titles.secondaryColor
			: slot === "legend"
				? base.titles.legendColor
				: undefined
	const slotItalic =
		slot === "secondary"
			? base.titles.secondaryItalic
			: slot === "legend"
				? base.titles.legendItalic
				: undefined
	const slotUnderline =
		slot === "secondary"
			? base.titles.secondaryUnderline
			: slot === "legend"
				? base.titles.legendUnderline
				: undefined
	return {
		family: override?.family ?? slotFamily ?? base.titles.family,
		color: override?.color ?? slotColor ?? base.titles.color,
		size: ptToPx(override?.size ?? size),
		weight: override?.weight ?? slotWeight ?? base.titles.weight,
		italic: override?.italic ?? slotItalic ?? base.titles.italic ?? false,
		underline:
			override?.underline ?? slotUnderline ?? base.titles.underline ?? false,
	}
}

/**
 * Layer a per-strip facet override (facetColTitle / facetRowTitle) on top of
 * the shared `facetTitle` override. Grid-mode column / row strips inherit the
 * shared facet-title styling and then apply their own tweaks, so a visual that
 * only ever set `facetTitle` keeps its look on both strips. Only DEFINED keys
 * in `over` win — an explicitly-`undefined` field (produced by a field-level
 * "reset" in the font editor) falls back to `base` rather than blanking it.
 */
export const layerFacetOverride = (
	base: Partial<FontConfig> | undefined,
	over: Partial<FontConfig> | undefined
): Partial<FontConfig> | undefined => {
	const out: Partial<FontConfig> = { ...(base ?? {}) }
	for (const [k, v] of Object.entries(over ?? {})) {
		if (v !== undefined) (out as Record<string, unknown>)[k] = v
	}
	return Object.keys(out).length > 0 ? out : undefined
}

/** Build the effective text font (axis tick labels, legend swatch labels).
 *  Configured size is POINTS; the returned `size` is px (see lib/fontUnit). */
export const resolveTextFont = (base: BaseFontConfig): TextFontConfig => ({
	family: base.text.family,
	size: ptToPx(base.text.size),
	color: base.text.color,
	weight: base.text.weight,
	italic: base.text.italic ?? false,
	underline: base.text.underline ?? false,
})

/** Build the effective legend-entry-label font: the shared text font, then
 *  the theme's per-slot legend overrides, then the per-visual `textFont`
 *  from the Legend panel's "Legend text" subsection. Size is px. */
export const resolveLegendTextFont = (
	base: BaseFontConfig,
	override?: Partial<FontConfig>
): TextFontConfig => ({
	family: override?.family ?? base.text.legendFamily ?? base.text.family,
	size: ptToPx(override?.size ?? base.text.legendSize ?? base.text.size),
	color: override?.color ?? base.text.legendColor ?? base.text.color,
	weight: override?.weight ?? base.text.legendWeight ?? base.text.weight,
	italic: override?.italic ?? base.text.legendItalic ?? base.text.italic ?? false,
	underline:
		override?.underline ?? base.text.legendUnderline ?? base.text.underline ?? false,
})

// ---------------------------------------------------------------------------
// Migration — older visualizations shipped a flat `font: FontConfig` on LabelsConfig.
// Translate that into a BaseFontConfig that preserves the prior visuals as
// closely as possible (titles were rendered at font.size * 1.6, subtitle at
// 1.15, axis titles at size + 1).
// ---------------------------------------------------------------------------
type LegacyLabelsConfig = Omit<LabelsConfig, "baseFont"> & {
	font?: Partial<FontConfig>
}

/** Translate a saved font object's legacy boolean `bold` flag into the
 * numeric `weight` field: `bold: true` → 700, absent/false → unset (so the
 * slot inherits its render-site default weight). A `weight` already present
 * always wins — visuals saved after the numeric-weight change never had a
 * `bold` to begin with, but guarding keeps the migration idempotent. The
 * `bold` key is stripped either way so it doesn't linger in storage. */
const migrateBoldToWeight = (
	font: Record<string, unknown> | undefined
): Record<string, unknown> | undefined => {
	if (!font || typeof font !== "object") return font
	const { bold, ...rest } = font
	if (rest.weight === undefined && bold === true) rest.weight = 700
	return rest
}

export const migrateLabelsConfig = (
	// Accepts either a legacy config (pre-baseFont) or an already-migrated
	// one — the `raw.baseFont` check below distinguishes them — so the param
	// must allow the new-shape `baseFont` that LegacyLabelsConfig omits.
	raw: (Partial<LegacyLabelsConfig> & { baseFont?: BaseFontConfig }) | undefined | null
): LabelsConfig => {
	if (!raw) return { ...DEFAULT_LABELS_CONFIG }
	const base =
		raw.baseFont && typeof raw.baseFont === "object"
			? (raw.baseFont as BaseFontConfig)
			: (() => {
					const legacy: FontConfig = {
						family: raw.font?.family ?? DEFAULT_FONT_CONFIG.family,
						color: raw.font?.color ?? DEFAULT_FONT_CONFIG.color,
						size: raw.font?.size ?? DEFAULT_FONT_CONFIG.size,
					}
					return {
						titles: {
							family: legacy.family,
							color: legacy.color,
							primarySize: Math.round(legacy.size * 1.6),
							subtitleSize: Math.round(legacy.size * 1.15),
							secondarySize: legacy.size + 1,
						},
						text: {
							family: legacy.family,
							size: legacy.size,
							color: legacy.color,
						},
					}
				})()
	// Translate the legacy boolean `bold` flag → numeric `weight` everywhere
	// it could have been stored: the two base-font slots and every per-label
	// override.
	const migratedBase: BaseFontConfig = {
		titles: migrateBoldToWeight(
			base.titles as unknown as Record<string, unknown>
		) as unknown as TitlesFontConfig,
		text: migrateBoldToWeight(
			base.text as unknown as Record<string, unknown>
		) as unknown as TextFontConfig,
	}
	const migratedOverrides: LabelsConfig["fontOverrides"] = {}
	for (const [key, override] of Object.entries(raw.fontOverrides ?? {})) {
		migratedOverrides[key as LabelFontKey] = migrateBoldToWeight(
			override as Record<string, unknown>
		) as Partial<FontConfig>
	}
	// Axis / legend titles are three-state and stored verbatim:
	// undefined = fallback to the field name, "" = blank, string = custom.
	const migratedLegendTitles: LabelsConfig["legendTitles"] = {}
	for (const [ch, v] of Object.entries(raw.legendTitles ?? {})) {
		if (v !== undefined) migratedLegendTitles[ch as LegendChannel] = v as string
	}
	return {
		title: raw.title ?? "",
		subtitle: raw.subtitle ?? "",
		xAxisTitle: raw.xAxisTitle,
		yAxisTitle: raw.yAxisTitle,
		legendTitles: migratedLegendTitles,
		baseFont: migratedBase,
		fontOverrides: migratedOverrides,
		// Preserve newer fields when present. Without these, loading an older
		// visual (or any visual whose migration ran before these fields
		// existed) silently dropped the user's alignment/rotation settings.
		// `titleOffsets` belongs to this same set — omitting it made every
		// export/embed re-hydration (which runs through this migration) lose
		// all title offsets, incl. the facet panel title, even though the
		// live editor kept them (it never re-migrates the in-session value).
		titleAlignments: raw.titleAlignments ?? {},
		titleVerticalAlignments:
			(raw as { titleVerticalAlignments?: LabelsConfig["titleVerticalAlignments"] })
				.titleVerticalAlignments ?? {},
		yAxisTitleHorizontal: raw.yAxisTitleHorizontal ?? false,
		titleOffsets: raw.titleOffsets ?? {},
		titleAngles: raw.titleAngles ?? {},
		titlePlacements: raw.titlePlacements ?? {},
		titleWraps: raw.titleWraps ?? {},
		facetTitleColorByValue: raw.facetTitleColorByValue ?? false,
		facetTitleColors: raw.facetTitleColors ?? {},
		// Sparse: only carried when the visual stored one (same dropped-on-
		// re-hydration hazard as titleOffsets above).
		...(raw.titlePrefix ? { titlePrefix: raw.titlePrefix } : {}),
		...(raw.hiddenTitles && Object.keys(raw.hiddenTitles).length > 0
			? { hiddenTitles: raw.hiddenTitles }
			: {}),
	}
}

/** A tooltip-box setting as the Tooltips panel stores it: the theme's own
 * value is "unset" (follow the theme), anything else is pinned. */
export const tooltipBoxPatch = <K extends TooltipBoxKey>(
	cfg: TooltipConfig,
	key: K,
	value: TooltipConfig[K],
	theme: TooltipBoxThemeDefaults
): TooltipConfig => {
	if (value === theme[key]) {
		const next = { ...cfg }
		delete next[key]
		return next
	}
	return { ...cfg, [key]: value }
}

/** A title alignment as the Labels panel stores it: sparse against the
 * theme-seeded base, so theme defaults never read as user edits. */
export const titleAlignmentPatch = (
	labels: Pick<LabelsConfig, "titleAlignments" | "baseFont">,
	key: LabelFontKey,
	value: LabelAlignment
): Pick<LabelsConfig, "titleAlignments"> => {
	const next = { ...labels.titleAlignments }
	if (value === baseTitleAlignmentOf(labels.baseFont.titles, key)) delete next[key]
	else next[key] = value
	return { titleAlignments: next }
}

export const titleVerticalAlignmentPatch = (
	labels: Pick<LabelsConfig, "titleVerticalAlignments">,
	key: LabelFontKey,
	value: VerticalAlignment
): Pick<LabelsConfig, "titleVerticalAlignments"> => {
	const next = { ...labels.titleVerticalAlignments }
	if (value === "middle") delete next[key]
	else next[key] = value
	return { titleVerticalAlignments: next }
}

export const titleAnglePatch = (
	labels: Pick<LabelsConfig, "titleAngles">,
	key: LabelFontKey,
	value: number
): Pick<LabelsConfig, "titleAngles"> => {
	const next = { ...labels.titleAngles }
	if (value === 0) delete next[key]
	else next[key] = value
	return { titleAngles: next }
}

/** Line length a title's "Wrap text" box starts at when checked. */
export const DEFAULT_TITLE_WRAP_CHARS = 20

/** A title's "Wrap text" setting as the Labels panel stores it: the target
 * characters per line (a whole number, at least 1) while wrapping is on,
 * no entry while it is off (`null`). */
export const titleWrapPatch = (
	labels: Pick<LabelsConfig, "titleWraps">,
	key: LabelFontKey,
	maxChars: number | null
): Pick<LabelsConfig, "titleWraps"> => {
	const next = { ...labels.titleWraps }
	if (maxChars === null || !Number.isFinite(maxChars)) delete next[key]
	else next[key] = Math.max(1, Math.floor(maxChars))
	return { titleWraps: next }
}

/** The stored wrap length of a title slot, `null` when wrapping is off. */
export const titleWrapOf = (
	labels: Pick<LabelsConfig, "titleWraps">,
	key: LabelFontKey
): number | null => labels.titleWraps?.[key] ?? null

/** A facet-title placement as the Labels panel stores it: sparse against
 * the top band (the default), so a visual that never touched Placement
 * carries no entry. A side placement stores `horizontal` only when it is
 * on, so `{ side: "left" }` and `{ side: "left", horizontal: false }` save
 * the same way. */
export const titlePlacementPatch = (
	labels: Pick<LabelsConfig, "titlePlacements">,
	key: LabelFontKey,
	value: TitlePlacement
): Pick<LabelsConfig, "titlePlacements"> => {
	const next = { ...labels.titlePlacements }
	if (value.side === "top") delete next[key]
	else
		next[key] = value.horizontal
			? { side: value.side, horizontal: true }
			: { side: value.side }
	return { titlePlacements: next }
}

/** The stored placement of a title slot, `DEFAULT_TITLE_PLACEMENT` (top)
 * when unset. */
export const titlePlacementOf = (
	labels: Pick<LabelsConfig, "titlePlacements">,
	key: LabelFontKey
): TitlePlacement => labels.titlePlacements?.[key] ?? DEFAULT_TITLE_PLACEMENT

/** The legend channels one title row writes: every channel mapped to the
 * same field as `channel`, while legends combine by variable. */
export const legendTitleChannels = (
	encodings: Partial<Record<EncodingLegendChannel, { field: string | null } | undefined>>,
	channel: EncodingLegendChannel,
	combineSameVariable: boolean
): EncodingLegendChannel[] => {
	const field = encodings[channel]?.field
	if (!combineSameVariable || !field) return [channel]
	return LEGEND_CHANNELS.filter((ch) => encodings[ch]?.field === field)
}

/** The visual name after the chart title changes: while the name still
 * tracks the title (it is "Untitled" or equals the previous title), it
 * follows; once the user named the visual something else, it stays. */
export const mirroredVisualName = (
	name: string,
	previousTitle: string,
	nextTitle: string,
	untitled: string
): string => {
	const mirrored = nextTitle.trim() === "" ? untitled : nextTitle
	return name === untitled || name === previousTitle ? mirrored : name
}
