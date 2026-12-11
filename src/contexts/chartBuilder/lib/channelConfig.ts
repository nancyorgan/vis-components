// Per-channel configuration for each encoding. Configs are SPARSE — if a channel
// isn't in the map, defaults are used. Each channel's shape is independent.

import type { BackgroundFill } from "./backgroundFill"
import type { GradientInterpolation } from "./colorInterpolate"
import type { DisplayUnit } from "./displayUnits"
import type { DrawOrderConfig } from "./drawOrder"
import type { FacetPanelRef } from "./facetPanelRef"
import type { FlowLabelNodes } from "./flowNodeLabels"
import type { FontConfig, LabelAlignment } from "./labelsConfig"

/** A user-uploaded fill pattern (see `lib/customPatterns` for the picker,
 *  upload pipeline and tile renderer). Defined here, next to its only
 *  consumer `PatternConfig.customPatterns`, so this pure-lib module never
 *  imports the React/DOM-bound `customPatterns.tsx` — the pure-lib typecheck
 *  (`tsconfig.purelib.json`) has no JSX or DOM lib and must stay able to read this file.
 *  - `svg`: an uploaded SVG kept as its own data URL (black = ink, white /
 *    transparent = background, as drawn). Vector, so the tile stays crisp
 *    at any Scale and export size.
 *  - `mask`: a grayscale PNG data URL rasterized from a PNG / JPEG upload,
 *    white = ink, black = background.
 *  - `size` / `bits`: an early on/off grid (row-major, `"1"` = ink) — still
 *    rendered so patterns uploaded before the mask format keep working. */
/** A thickness "Vary by" on a number: the widths (px) its smallest and
 *  largest values draw at. */
export type ThicknessRange = { min: number; max: number }

export type CustomPattern =
	| { svg: string }
	| { mask: string }
	| { size: number; bits: string }

export type GridlineConfig = {
	enabled: boolean
	color: string
	thickness: number // px
	/** Gridline count. `null` means "match the axis tick count" (one gridline
	 * per labeled tick) — this is the default and what users most often want.
	 * Set to a specific number to decouple from ticks. */
	count: number | null
	/** User-pinned gridline positions on a continuous axis — the gridline
	 * counterpart of `AxisConfig.breaks`. Plain axis values (epoch-ms for
	 * temporal). When non-empty these win over `count` entirely. Optional so
	 * visuals saved before it existed load unchanged. */
	breaks?: number[]
}

export const DEFAULT_GRIDLINE_CONFIG: GridlineConfig = {
	enabled: true,
	color: "#e2e8f0",
	thickness: 1,
	count: null,
}

export type TickmarkConfig = {
	color: string
	thickness: number // px
	length: number // px — how far the tick extends from the axis line
}

export const DEFAULT_TICKMARK_CONFIG: TickmarkConfig = {
	color: "#94a3b8", // stone-400
	thickness: 1,
	length: 4,
}

/** The axis "spine" is the single line drawn along the x or y edge of the
 * plot area. Distinct from gridlines (perpendicular to the spine) and
 * tickmarks (small marks on top of the spine). */
export type SpineConfig = {
	color: string
	thickness: number // px
	/** Stroke opacity [0,1]. Only the radar spoke spine reads this (the R
	 * position menu's Spine section); cartesian axis spines leave it unset.
	 * Sparse: absent = 1. */
	opacity?: number
}

export const DEFAULT_SPINE_CONFIG: SpineConfig = {
	color: "#94a3b8", // stone-400
	thickness: 1,
}

/** Distribution overlay options surfaced on a *quantitative* axis when paired
 * with a categorical axis on the other side (i.e. a strip-plot setup). The
 * overlays render on top of the existing scatter marks. */
export type DistributionOverlayConfig = {
	/** Render a mirrored KDE polygon per category. */
	showDensityViolin: boolean
	/** Render a Tukey box (q1/median/q3 + 1.5*IQR whiskers + outliers) per category. */
	showBoxPlot: boolean
	/** Multiplier on the box's thickness — the fat dimension perpendicular to the
	 * value axis (horizontal for a vertical box, vertical for a horizontal one).
	 * 1 = the default (a box spanning ~36% of the category band); larger makes
	 * the box fatter/taller, smaller makes it skinnier. Optional so visuals saved
	 * before it existed load unchanged (read as 1). */
	boxWidthScale?: number
	/** Render a standalone density curve — a single KDE line rising from the
	 * axis baseline (not mirrored like a violin). Only meaningful in the
	 * single-quantitative-variable case (the same situation a histogram
	 * applies), so it's surfaced as a sibling of Histogram in the Distribution
	 * control. Optional so visuals saved before it existed load unchanged. */
	showDensityCurve?: boolean
	// NOTE: the density curve's fill and smoothing are NOT stored here — they're
	// shared with the histogram's density overlay via `HistogramConfig`
	// (`densityFill` / `densityBandwidthScale`), so the choice persists across
	// the Histogram ⇄ Density switch (mirrors the rug).
	/** When false, the underlying scatter marks are hidden so the overlay
	 * stands alone (classic violin-only / box-only plot). Defaults to true so
	 * enabling an overlay on a strip plot keeps the dots visible. */
	showPoints: boolean
	/** Box plot only, and only while `showPoints` is false: draw one point per
	 * box at the category's arithmetic mean. The point is a regular scatter
	 * mark, so its glyph and border come from the Shape panel, its colors from
	 * the Color / Opacity panels and its size from the Area panel — the same
	 * controls the hidden data points would use. Off by default; optional so
	 * visuals saved before it existed load unchanged. */
	markMean?: boolean
	/** Stroke color used when hue isn't mapped (so there's no per-category
	 * palette to inherit from) and no per-category override exists. */
	color: string
	/** Fill color (with reduced opacity) under the same conditions. */
	fillColor: string
	/** Per-category stroke overrides keyed by stringified category value.
	 * Wins over hue inheritance and the default `color`. */
	colorOverrides: Record<string, string>
	/** Per-category fill overrides. Same precedence as `colorOverrides` for
	 * fills. */
	fillColorOverrides: Record<string, string>
}

export const DEFAULT_DISTRIBUTION_OVERLAY_CONFIG: DistributionOverlayConfig = {
	showDensityViolin: false,
	showBoxPlot: false,
	boxWidthScale: 1,
	showDensityCurve: false,
	showPoints: true,
	markMean: false,
	color: "#475569", // slate-600
	fillColor: "#cbd5e1", // slate-300
	colorOverrides: {},
	fillColorOverrides: {},
}

/** Histogram options surfaced on a *quantitative* category axis in a bar
 * chart (bars-x / bars-y). When enabled, the renderer bins the axis field
 * into `binCount` equal-width buckets and draws one bar per bucket — the
 * normal bar aggregation (count / length-weighted sum / hue stacking) then
 * runs over the binned categories. */
export type HistogramConfig = {
	/** Bin the quantitative category axis instead of treating each distinct
	 * value as its own bar. */
	enabled: boolean
	/** Number of equal-width bins. Clamped to >= 1 at render time. */
	binCount: number
	/** What the bars (and the opposite axis) represent:
	 *  - "count": raw row count per bin.
	 *  - "density": each bin's share of the total (count / total), so values
	 *    fall in 0–1 and sum to 1 (relative frequency). Computed per facet
	 *    panel when faceted. */
	mode: "count" | "density"
	/** How each bin's axis label reads:
	 *  - "range": the full span, e.g. "10 – 20" (default).
	 *  - "low": only the bin's lower edge, e.g. "10".
	 *  - "high": only the bin's upper edge, e.g. "20". */
	labelMode: "range" | "low" | "high"
	/** Show a rug: one short tick per raw row drawn along the binned axis at
	 * the row's exact value — vertical ticks on an x-axis histogram, horizontal
	 * on a y-axis one. A density read that complements the bars. This is the
	 * histogram form of the strip plot's "show points". Off by default. */
	showRug: boolean
	/** Single rug-tick color, used when no `rugPalette` is picked (or no hue is
	 * mapped to color the ticks per category). */
	rugColor: string
	/** Optional saved palette id for the rug. When set (paired with the
	 * snapshotted `rugPalette` colors) AND a hue field is mapped, each tick is
	 * colored by its hue category via `rugPalette[i mod n]` (categories in
	 * hue-scale order). `null` → every tick uses the single `rugColor`. */
	rugPaletteId?: string | null
	rugPalette?: string[]
	/** Total length (px) of each rug tick, centered on the axis baseline (half
	 * above, half below). Unset → default tick length. */
	rugTickLength?: number
	/** Thickness (px) of each rug tick's stroke. Unset → default thickness. */
	rugTickThickness?: number
	/** Overlay a smooth density curve (Gaussian KDE) on top of the bars,
	 * rescaled into the bars' units (count or relative frequency) so it tracks
	 * their heights. A bin-independent read of the distribution's shape.
	 * Off by default; optional so older saves load unchanged. */
	showDensity?: boolean
	/** Fill the area under the density curve (at reduced opacity). When false
	 * the overlay is a stroked line only. */
	densityFill?: boolean
	/** Smoothing multiplier on the KDE's auto (Silverman) bandwidth — >1
	 * smoother, <1 wigglier. Unset reads as 1. */
	densityBandwidthScale?: number
}

/** Regression-line overlay for a scatter plot (both position axes
 * quantitative). Surfaced as the "Regression" section of the X position
 * options — the fit is always y-on-x, so it lives on the x axis config only.
 * Line/band styling (colors, opacities, width, dash) is governed by the
 * Color and Opacity panels' "Regression line" / "Confidence interval"
 * subheaders. */
/** "Apply pattern to range": gate a line's dash pattern to a window along
 * the axis the line runs along — dash inside [min, max], solid outside.
 * The known-vs-forecast case sets `min` to the forecast start and leaves
 * `max` blank. Values are raw axis values like value-mode annotation
 * coordinates (numbers, date strings, or category values); `null` =
 * unbounded on that side. A value that doesn't parse on the panel's scale
 * is treated as unbounded (silent, like annotation misses). */
export type DashRangeConfig = {
	enabled: boolean
	min: number | string | null
	max: number | string | null
}
export const DEFAULT_DASH_RANGE: DashRangeConfig = {
	enabled: false,
	min: null,
	max: null,
}

export type RegressionConfig = {
	enabled: boolean
	/** "linear" fits degree 1; "polynomial" fits `degree`. */
	kind: "linear" | "polynomial"
	/** Polynomial degree (only read when kind === "polynomial"). Clamped 2–6. */
	degree: number
	/** Draw the line (and CI band) in front of or behind the dots. */
	drawPosition: "front" | "back"
	/** Fit one line per value of `groupField` instead of a single pooled
	 * line. When on with no `groupField` chosen yet, the pooled line draws. */
	perGroup: boolean
	/** Grouping variable for per-group fits. Pre-filled from the hue field
	 * (when mapped) at the moment "Line per group" is enabled. */
	groupField: string | null
	/** Draw a pointwise confidence band for the mean response. */
	showCi: boolean
	/** Confidence level in percent (95 = 95% CI). */
	ciLevel: number
	/** Line stroke fallback when the Regression line color slot isn't set and
	 * no hue inheritance applies. Theme-seeded (theme.regressionStroke).
	 * Per-group palettes / per-value overrides live on the `regressionStroke`
	 * color slot (unlike the violin overlay there are no legacy palette
	 * fields here — the slot is the only mechanism, densityCurve-style). */
	color: string
	/** CI band fill fallback, same role as `color` for the band.
	 * Theme-seeded (theme.regressionCiFill). */
	ciFillColor: string
	/** Line stroke width in px. */
	strokeWidth: number
	/** Line dash — same options regular connection lines get (recipes in
	 * `lib/dashPatterns.ts`). Set from the Pattern menu's "Regression line"
	 * subheader. Ignored when `customDasharray` is set. */
	lineStyle: LineDashPattern
	/** User-typed SVG dasharray (e.g. "2,2"). Wins over `lineStyle` when
	 * set; unparseable input falls back to `lineStyle` (mirrors the
	 * per-category `customDashOverrides` semantics). */
	customDasharray: string | null
	/** Gate the dash to an x-range (solid outside). Independent of the
	 * connection channel's `dashRange` — the regression line's dash is its
	 * own setting, so its range is too. */
	dashRange: DashRangeConfig
}

export const DEFAULT_REGRESSION_CONFIG: RegressionConfig = {
	enabled: false,
	kind: "linear",
	degree: 2,
	drawPosition: "front",
	perGroup: false,
	groupField: null,
	showCi: false,
	ciLevel: 95,
	color: "#475569", // slate-600
	ciFillColor: "#cbd5e1", // slate-300
	strokeWidth: 2,
	lineStyle: "solid",
	customDasharray: null,
	dashRange: DEFAULT_DASH_RANGE,
}

/** Hexbin binning settings (hexbin mode only — x/y quantitative with hue
 * varying by "Point count"). Lives as a top-level ChannelConfigs slot rather
 * than inside `HueConfig` so re-seeding the gradient config (e.g. remapping
 * hue) never resets the binning. */
export type HexbinConfig = {
	/** Target hexagon columns across the x domain. Unset reads as the
	 * default (20, `DEFAULT_HEXBIN_BIN_COUNT` in hexbins.ts). */
	binCount?: number
}

/** Fixed panel shape (Aesthetics → Aspect ratio). When enabled, every
 * panel's inner plot rect is shrunk so height : width = length : width —
 * regardless of viewport size, and per panel when faceted. While on it
 * OVERRIDES the Facet panel's Panel spacing and sizing pixel dims and proportional
 * panel weights (differently sized panels can't all honor one ratio
 * while sharing row/col tracks). */
export type AspectRatioConfig = {
	enabled: boolean
	/** Vertical proportion — the "Length" input. Default 1. */
	length: number
	/** Horizontal proportion — the "Width" input. Default 1. */
	width: number
}

/** Aesthetics → Chart background → "Draw panel border": a closed
 * rectangle stroked around every panel's inner plot rect (each facet panel
 * gets its own), drawn with the front axis layer so it follows "Draw axes
 * behind marks". Independent of the axis spines, which stay as configured —
 * the border is the connected frame people ask for when spines alone leave
 * the top / right edges open. Seeded from the theme (`panelBorderFromTheme`);
 * absent = off. */
export type PanelBorderConfig = {
	enabled: boolean
	/** Stroke width in px. */
	width: number
	color: string
}

export const DEFAULT_PANEL_BORDER: PanelBorderConfig = {
	enabled: false,
	width: 1,
	color: "#0A1E33",
}

/** Fixed drawing surface (Aesthetics → Canvas size → "Set canvas size").
 * When enabled, the chart is laid out inside a fixed width × height pixel
 * rectangle instead of filling the editor viewport. The editor shows that
 * rectangle as a white canvas centered in the viewport, with the area
 * outside it shaded light gray; the rectangle scrolls into view when it's
 * larger than the viewport. Scroll mode and the fixed aspect ratio then
 * operate WITHIN the rectangle. */
export type CanvasSizeConfig = {
	enabled: boolean
	/** Canvas width in pixels. Default 1000. */
	width: number
	/** Canvas height in pixels. Default 600. */
	height: number
	/** Unit the sidebar's width/height inputs display in. Display-only —
	 * width/height above stay px-truth (converted at 96 px/inch, matching
	 * the Export modal's unit convention). Absent = px. */
	unit?: DisplayUnit
	/** White space between the canvas edge and the nearest PAINTED content
	 * on each side (px). Sparse: an absent side is "auto" — whatever slack
	 * the layout leaves today. A set side is enforced by measuring the
	 * rendered ink and shifting the chart box so the ink lands exactly that
	 * far from the edge, so 0 means flush (see ChartCanvas's
	 * CanvasMarginFrame + lib/inkExtent.ts). Display converts through
	 * `unit` like width/height. */
	margins?: CanvasMargins
}

export type CanvasSide = "top" | "right" | "bottom" | "left"
export const CANVAS_SIDES: readonly CanvasSide[] = [
	"top",
	"right",
	"bottom",
	"left",
]
export type CanvasMargins = Partial<Record<CanvasSide, number>>

/** Set or clear one canvas-margin side, keeping the record sparse (a
 *  cleared side is DELETED, not nulled, so "auto" survives a JSON round
 *  trip as absence) and dropping the whole record when nothing is set. */
export const withCanvasMargin = (
	margins: CanvasMargins | undefined,
	side: CanvasSide,
	px: number | null,
): CanvasMargins | undefined => {
	const next: CanvasMargins = { ...(margins ?? {}) }
	if (px == null) delete next[side]
	else next[side] = px
	return Object.keys(next).length > 0 ? next : undefined
}

export const DEFAULT_HISTOGRAM_CONFIG: HistogramConfig = {
	enabled: false,
	binCount: 10,
	mode: "count",
	labelMode: "range",
	showRug: false,
	rugColor: "#475569", // slate-600
	rugPaletteId: null,
	rugPalette: [],
	rugTickLength: 10,
	rugTickThickness: 1,
}

/** "Use a mirrored axis" on a bar chart's measure axis. The axis is
 * mirrored around 0: rows whose `directionField` value is the field's FIRST
 * level (pinned order from the Fields panel, else first-seen) draw on the
 * NEGATIVE side (left on a horizontal measure axis, down on a vertical
 * one) and the second level on the positive side — their measures stay
 * positive in the data, the sign is applied at render time. Tick labels,
 * data labels, and tooltips all show magnitudes. Only fields with exactly
 * two distinct values are valid directions; with no valid direction the
 * bars render unmirrored (all positive) but the bounds below still apply.
 *
 * While on, the Scale range (min/max) and the plain Custom breaks are
 * superseded by the fields here. */
export type MirrorAxisConfig = {
	enabled: boolean
	/** Two-level field deciding which side each row's bar goes to. `null` =
	 * not chosen yet. */
	directionField: string | null
	/** Magnitude the NEGATIVE side extends to ("Left max" / "Lower max").
	 * Stored positive; the domain min becomes `-negativeMax`. Blank / absent
	 * = auto-fit from the data on that side. */
	negativeMax?: number | null
	/** Magnitude the POSITIVE side extends to ("Right max" / "Upper max").
	 * Blank / absent = auto-fit. */
	positiveMax?: number | null
	/** Custom tick breaks as MAGNITUDES, mirrored to both sides: `[50, 100]`
	 * pins ticks at -100, -50, 50, 100 (0 pins once). Replaces the plain
	 * `breaks` list while the mirror is on; same additive-to-auto semantics. */
	breaks?: number[]
}

/** Which plot edge an axis sits on. The x axis is "bottom" by default and
 * may move to "top"; the y axis is "left" by default and may move to
 * "right". Stored SPARSELY: the panel writes only the non-default side and
 * clears to absent for the default, so saved visuals stay byte-identical
 * and the "changed" dot lights only for a real move. Read through
 * `axisFlipped`, which also ignores a side that doesn't belong to the axis
 * ("left" on x). */
export type AxisSide = "bottom" | "top" | "left" | "right"

/** True when `side` moves this axis off its default edge: x to the top of
 * the plot, y to its right. Any other value (absent, the default side, or a
 * side the axis can't take) reads as the default edge. The renderer
 * (Axes.tsx), the layout solver and the sidebar all resolve through this so
 * they can't disagree about where an axis is. */
export const axisFlipped = (
	channel: "x" | "y",
	side: AxisSide | undefined
): boolean => (channel === "x" ? side === "top" : side === "right")

export type AxisConfig = {
	tickCount: number // 3–12
	/** Plot edge the whole axis — spine, tick marks, tick labels and title —
	 * sits on ("Side" in the Spine section). x: "bottom" (default) or
	 * "top"; y: "left" (default) or "right". Absent = the default edge; see
	 * `axisFlipped`. The layout solver moves the axis chrome (tick-label
	 * band + title reserve) to the chosen edge and faceted panels draw the
	 * shared axis on that edge's row / column. "Set spine at 0" still moves
	 * only the spine, from whichever edge the axis sits on. Not themed. */
	side?: AxisSide
	/** d3-format (quantitative) or d3-time-format (temporal) string. Empty
	 * string means "use the scale's default formatter". The sidebar exposes
	 * a dropdown of presets that populate this field; the user can refine
	 * the resulting spec by hand. */
	customFormat: string
	gridlines: GridlineConfig
	tickmarks: TickmarkConfig
	spine: SpineConfig
	/** Tick label rotation in degrees, clockwise around each tick's anchor.
	 * `null` (the default) = AUTO: a categorical / ordinal x-axis rotates to
	 * -45° when neighboring labels would collide (`lib/autoLabelAngle.ts`),
	 * every other axis stays level. Any number is an explicit choice that
	 * wins outright — including 0, which is how the user forces auto-rotated
	 * labels back to horizontal ("set to 0" beside the Angle input). The
	 * panel shows the resolved auto angle as the blank input's placeholder
	 * (`currentResolvedXTickLabelAngleAtom`). Stored `0` meant auto before
	 * visuals v6; that migration clears it to absent. */
	tickLabelAngle: number | null
	/** Random horizontal/vertical offset applied to scatter points along *this*
	 * axis when it's the categorical side of a strip plot. Expressed as a
	 * fraction of the per-category band width: 0 = no jitter (default), 1 =
	 * fills the full band. Ignored on quantitative/temporal axes. */
	jitterAmount: number
	/** "Only jitter overlapping points": when true, `jitterAmount` moves only
	 * the points that share their exact pre-jitter position (same category
	 * AND same value) with at least one other point; a point that sits
	 * alone stays on the band center. Absent / false (default) jitters
	 * every point. Inert while `jitterAmount` is 0. */
	jitterOverlappingOnly?: boolean
	/** Distribution overlays — meaningful only when this axis is quantitative
	 * and the other axis is categorical. */
	distributionOverlay: DistributionOverlayConfig
	/** Stride between visible ticks on a categorical/ordinal axis. `1` (the
	 * default) shows every category. `2` shows every other, `3` every
	 * third, etc. — useful when there are too many categories to label
	 * each one cleanly. The first and last categories always render so
	 * the axis ends stay anchored. Ignored on quantitative/temporal axes
	 * (those use `tickCount` directly via d3's `.ticks()`). */
	categoricalTickStride?: number
	/** "Label every tick" in the Tick labels section, unchecked: label only
	 * every Nth tick of a continuous (quantitative / temporal) x or y axis.
	 * Every tick mark still draws, so an axis can show more ticks than
	 * labels. Evenly spaced numbers count from zero (ticks 5 apart with 2
	 * here read 0, 10, 20); dates and axes with custom breaks count from the
	 * first tick. Absent or 1 labels every tick. Ignored on categorical
	 * axes, which thin ticks and labels together (`categoricalTickStride`). */
	tickLabelEvery?: number
	/** Per-axis tick LABEL color. Superseded by `tickLabelFont.color` when
	 * that is set; kept for back-compat with visuals saved before the fuller
	 * `tickLabelFont` override existed. When neither is set, tick labels
	 * inherit the global Text encoding color (`labels.baseFont.text.color`). */
	tickLabelColor?: string
	/** Per-axis tick LABEL font override. Any subset of family / size / color
	 * / weight / italic / underline may be set; unset fields fall through to
	 * the global Text encoding font (`labels.baseFont.text`). Lets the user
	 * style an individual axis's tick labels independently — e.g. a smaller
	 * monospace y-axis. `color` here wins over the legacy `tickLabelColor`. */
	tickLabelFont?: Partial<FontConfig>
	/** Conditional tick-label colors ("+ Add color rule" under the Tick
	 * labels Color row on the x / y panels). Same grammar and first-match
	 * walk as every other color-rule list (`lib/textColorRules.ts`): an
	 * implicit rule compares against the tick's own value — the category
	 * text on a categorical axis (`== West`), the number on a quantitative
	 * one (`> 50`; a mirrored axis compares the magnitude the label shows).
	 * A matching rule's color replaces the font color for THAT label only;
	 * the others keep `tickLabelFont.color` / the inherited Text color.
	 * `{Variable}` rules never fire here (a tick has no rows). Absent /
	 * empty = no rules; the panel stores `undefined` once the last rule is
	 * removed so the "changed" dots stay honest. */
	tickLabelColorRules?: TextColorRule[]
	/** Line-wrap long tick labels ("Wrap text" in the Tick Labels section).
	 * X-axis labels wrap to their per-tick slot width; y / r labels wrap to a
	 * fixed font-relative max width (see `lib/tickLabelWrap.ts`). Wraps on
	 * spaces, hard-breaking a word only when it alone exceeds a line. While
	 * on, the categorical auto-rotate stays off (wrapping replaces rotation
	 * as the overflow strategy); an explicit `tickLabelAngle` still applies.
	 * Optional so visuals saved before this existed load unchanged (absent
	 * reads as `false`). */
	wrapTickLabels?: boolean
	/** "Characters" under Wrap text: a target line length in characters.
	 * When set, tick labels wrap at the space / internal hyphen NEAREST that
	 * count (`wrapByCharCount`, the Data Labels rule) instead of filling the
	 * axis's pixel budget, and a single over-long word stays whole. Absent /
	 * `null` = auto (the slot / font-relative width wrap above). Only read
	 * while `wrapTickLabels` is on. */
	wrapTickLabelChars?: number | null
	/** Tick-label alignment ("Align" in the Tick labels section; the field
	 * keeps its historical name from when it applied to wrapped labels
	 * only). Single-line labels align within the axis's shared label column
	 * (y / r: as wide as the widest label) or at their tick (x); a wrapped
	 * label aligns its lines within its block, which stays anchored to its
	 * tick. Absent means the axis's natural alignment: centered under an x
	 * tick, right-aligned against a left y axis (left-aligned against a
	 * right one — see `side`), left-aligned at the radar spoke; rotated x
	 * labels follow their anchor. The panel stores a value only when the
	 * user picks a NON-natural alignment, so the "changed" dot stays
	 * honest. */
	wrapTickLabelAlign?: LabelAlignment
	/** User-pinned domain bounds for a continuous (quantitative / temporal)
	 * axis. `null` / absent means "auto-fit from the data" (the default).
	 * Quantitative axes store the raw value; temporal axes store epoch
	 * milliseconds. Ignored on categorical / ordinal-string axes.
	 *
	 * These act as the BASE default applied to every panel (single-panel
	 * and faceted alike): the renderer's domain override resolves them as
	 * the lowest-precedence source, so facet-level range overrides
	 * (`overallYRange`, `rowAxisOverrides`, …) still win where set. */
	min?: number | null
	max?: number | null
	/** Extra pinned tick positions for a continuous axis, ADDED to the auto
	 * `tickCount` layout (set `tickCount: 0` and list breaks for fully custom
	 * ticks). Tick labels follow the ticks — every tick gets a label. Empty /
	 * absent = auto only. Numbers are axis values (epoch ms for temporal).
	 * Breaks outside the resolved domain are dropped at render time, and a
	 * break coinciding with an auto tick draws once. Mirrors the Gridlines
	 * section's additive custom-breaks box — `min`/`max` (above) still define
	 * the domain extent independently. Ignored on categorical / ordinal-string
	 * axes. */
	breaks?: number[]
	/** "Use a mirrored axis" (Ticks section, bar measure axis only): the
	 * measure axis runs through 0 with a category's bars split to either
	 * side by a two-level direction field — expenses left / profit right,
	 * males left / females right — while the underlying counts stay
	 * positive. See `MirrorAxisConfig`. Only meaningful on the IMPLIED
	 * measure axis of a bar chart (`length` mapped, this axis field-less);
	 * the render path ignores it everywhere else. Optional so saved visuals
	 * load unchanged — absent reads as off. */
	mirror?: MirrorAxisConfig
	/** Histogram binning for a quantitative category axis in bar charts.
	 * Absent / `enabled: false` means "no binning" (the default). Optional so
	 * existing saved configs load unchanged — a missing value reads as
	 * disabled. */
	histogram?: HistogramConfig
	/** Regression-line overlay for a two-quantitative scatter. Only ever set
	 * on the X axis config (fits are y-on-x). Optional so saved visuals load
	 * unchanged — absent reads as disabled. */
	regression?: RegressionConfig
	/** LEGACY perpendicular nudge (px) that moves the axis tick labels closer
	 * to or farther from the plot area. Positive pushes them AWAY from the
	 * plot (an x-axis moves vertically, a y-axis horizontally). Superseded by
	 * `offsetX`/`offsetY` below — read only when those are unset; the panel
	 * clears it on the first write of the new fields. */
	offset?: number
	/** "Adjust position" nudge (px, screen coords: +x right, +y down) applied
	 * to the TICK LABELS only — the control lives in the Tick Labels section,
	 * so the spine, tick marks, title, and gridlines all stay put. The
	 * sidebar's Y input shows math convention (positive = up) and flips the
	 * sign at the input boundary. Absent = 0. On the radar `r` axis the same
	 * nudge moves the ring labels along the 12 o'clock spoke (rings and
	 * spokes stay put). */
	offsetX?: number
	offsetY?: number
	/** "Set spine at 0": draw THIS axis's spine where the PERPENDICULAR
	 * axis's scale crosses 0, instead of at the plot edge — with negative
	 * values along x, checking it on the Y panel moves the vertical spine
	 * from the left edge to x = 0 (and on X, drops the horizontal spine to
	 * y = 0 when y has negatives). The checkbox lives WITH the spine it
	 * moves: each panel's Spine section styles one line, and this
	 * repositions that same line. Only the spine line moves; ticks, labels,
	 * and title stay at the edge. Surfaced only while the perpendicular
	 * position variable is quantitative with data below 0 (or the chart's
	 * intervals run along that axis and reach below 0), and falls back to
	 * the edge at render time when 0 lies outside the perpendicular resolved
	 * domain (a pinned min/max can push it out), so the spine never
	 * vanishes. Optional so saved visuals load unchanged — absent reads as
	 * false. */
	spineAtZero?: boolean
}

export const DEFAULT_AXIS_CONFIG: AxisConfig = {
	tickCount: 5,
	customFormat: "",
	gridlines: DEFAULT_GRIDLINE_CONFIG,
	tickmarks: DEFAULT_TICKMARK_CONFIG,
	spine: DEFAULT_SPINE_CONFIG,
	tickLabelAngle: null,
	jitterAmount: 0,
	distributionOverlay: DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	categoricalTickStride: 1,
}

export type AreaConfig = {
	/** Point size at the smallest value: the radius (px) the Size range
	 * starts from when a variable is on Size (`area`). */
	minRadius: number
	/** Point size at the largest value: the radius (px) the Size range ends
	 * at when a variable is on Size (`area`). */
	maxRadius: number
	/** How the mapped value translates to circle size:
	 *  - "area" (default, absent): the value drives the circle's AREA —
	 *    radius grows with √value. Honest proportions (a doubled value
	 *    doubles the ink), and the only mode where packed-circle
	 *    containers read as the sum of their children.
	 *  - "diameter": the value drives the RADIUS directly. Exaggerates
	 *    differences (a doubled value quadruples the ink) — useful when
	 *    the data spans a narrow range and area-true sizing reads as
	 *    near-uniform. Applies everywhere the area channel sizes marks:
	 *    scatter bubbles, geo bubble maps, packed circles. */
	sizeBy?: "area" | "diameter"
	/** Per-category radius overrides for a NON-numeric ordinal field mapped to
	 *  area, keyed by the category's string form. An unset category uses the
	 *  even min→max spread, so the auto-spread stays the zero-config default and
	 *  each category is individually pinnable. Ignored for quantitative /
	 *  numeric-ordinal fields (which size continuously from the value). */
	overrides?: Record<string, number>
}
export const DEFAULT_AREA_CONFIG: AreaConfig = { minRadius: 3, maxRadius: 18 }

export type SaturationConfig = {
	/** Anchored levels, NOT absolute HSL components: 0.5 leaves the base
	 *  color's saturation alone, 0 is fully gray, 1 fully saturated. See
	 *  `anchoredComponent` in lib/scales. */
	min: number
	max: number
	stackMode?: StackMode
	/** Per-value overrides, keyed by the value's string form: a category of
	 * a categorical/ordinal field mapped to the channel, or a packed-circles
	 * derived value (a depth level "1"/"2"/… or a top-level group name). An
	 * unset value falls back to the even min→max spread. Quantitative /
	 * temporal fields modulate continuously and ignore these. Optional so
	 * saved configs load unchanged. */
	overrides?: Record<string, number>
}
/** Symmetric about the anchor (`MODULATION_ANCHOR` = 0.5 = the palette color
 *  untouched), so the middle of an even category spread draws the real
 *  color, grayer below it and more saturated above. */
export const DEFAULT_SATURATION_CONFIG: SaturationConfig = {
	min: 0.15,
	max: 0.85,
}

export type BrightnessConfig = {
	/** Anchored levels like `SaturationConfig`: 0.5 leaves the base color's
	 *  lightness alone, 0 is black, 1 is white. */
	min: number
	max: number
	stackMode?: StackMode
	/** Same as `SaturationConfig.overrides`. */
	overrides?: Record<string, number>
}
/** Symmetric about the anchor, like `DEFAULT_SATURATION_CONFIG`. */
export const DEFAULT_BRIGHTNESS_CONFIG: BrightnessConfig = {
	min: 0.15,
	max: 0.85,
}

// Opacity: quantitative fields get a min/max range; categorical/ordinal fields
// get per-category overrides (default 1 for every category).
export type OpacityConfig =
	| { kind: "quantitative"; min: number; max: number; stackMode?: StackMode }
	| {
			kind: "categorical"
			overrides: Record<string, number>
			stackMode?: StackMode
	  }

export const DEFAULT_OPACITY_QUANTITATIVE: Extract<
	OpacityConfig,
	{ kind: "quantitative" }
> = {
	kind: "quantitative",
	min: 0.2,
	max: 1,
}

export const DEFAULT_OPACITY_CATEGORICAL: Extract<
	OpacityConfig,
	{ kind: "categorical" }
> = {
	kind: "categorical",
	overrides: {},
}

export type PaletteName =
	| "viridis"
	| "plasma"
	| "inferno"
	| "magma"
	| "blues"
	| "BrBG"
	| "PiYG"
	| "PRGn"
	| "PuOr"
	| "RdBu"
	| "RdYlBu"
	| "Spectral"

/** How multiple slices within a stack (bars) or layers (areas) combine.
 * - `stack`: slices stack cumulatively bottom-to-top (default, current behavior).
 * - `group`: slices lay side-by-side within the category band. Bars only; for
 *   areas this degrades to `overlay` since side-by-side areas aren't meaningful.
 * - `overlay`: every slice/layer draws from the baseline (0) to its own value,
 *   overlapping. Applies to bars and areas. */
export type StackMode = "stack" | "group" | "overlay"

/** A single user-defined stop on a custom (palette === "custom") hue
 * gradient. `value: null` means "use the auto-interpolated position
 * (first stop → data min, last stop → data max, middle stops evenly
 * spaced)"; an explicit number pins the stop to that data value. */
export type CustomHueStop = {
	color: string
	value: number | null
}

export type HueConfig =
	| {
			kind: "categorical"
			colors: Record<string, string> // value → hex
			stackMode: StackMode
	  }
	| {
			kind: "quantitative"
			palette: PaletteName | "custom" | "customLinear" | "customDiverging"
			// Two/three-stop fields used by `customLinear` (low/high) and
			// `customDiverging` (low/mid/high). Presets ignore these — they
			// derive endpoints from the d3 interpolator instead.
			lowColor: string
			lowValue: number | null // null = data min
			midColor: string | null // null = 2-stop
			midValue: number | null
			highColor: string
			highValue: number | null // null = data max
			/** N-stop user-defined custom gradient — read only when palette
			 * is `"custom"`. The first/last stops anchor the gradient; any
			 * number of additional middle stops are allowed. The legacy
			 * `lowColor`/`midColor`/`highColor` fields stay for backwards
			 * compatibility with saved charts that pre-date this field. */
			customStops?: CustomHueStop[]
			/** Records the dropdown selection that originated this config —
			 * a preset name (`"viridis"`), a saved gradient ID, `"custom"`,
			 * etc. Survives color edits so a "Reset colors" action can
			 * re-resolve to the originating palette's defaults instead of
			 * switching the whole palette type. Older configs without this
			 * field fall back to color-matching against theme gradients. */
			sourcePaletteId?: string
			/** Color space used to blend between gradient stops — "rgb"
			 * (matches CSS gradients), "hsb", or "oklch" (perceptually
			 * uniform). Read only by the custom-gradient paths
			 * (customLinear / customDiverging / manual stops); presets are
			 * fully-specified ramps with nothing left to blend. Absent =
			 * "rgb", so charts saved before the field existed render
			 * unchanged. */
			interpolation?: GradientInterpolation
			stackMode: StackMode
	  }

export const DEFAULT_CATEGORICAL_HUE_CONFIG: Extract<
	HueConfig,
	{ kind: "categorical" }
> = {
	kind: "categorical",
	colors: {},
	// Default to "stack" — bar and area charts with a hue field are
	// almost always reaching for cumulative-quantity semantics; if the
	// chart turns out to be scatter, stackMode is ignored entirely. The
	// previous "overlay" default forced an extra click for the common
	// case (stacked bars/areas) while giving nothing in return for
	// scatter charts.
	stackMode: "stack",
}

export const DEFAULT_QUANTITATIVE_HUE_CONFIG: Extract<
	HueConfig,
	{ kind: "quantitative" }
> = {
	kind: "quantitative",
	palette: "viridis",
	lowColor: "#0d0887", // plasma-esque
	lowValue: null,
	midColor: null,
	midValue: null,
	highColor: "#f0f921",
	highValue: null,
	stackMode: "stack",
}

/** Keys for the generic "color slot" targets surfaced as subheaders in the
 * unified Color menu. Fill and Outline are NOT slots — they keep their own
 * storage (`hue` / `outlineHue` encodings + palette config) and are adapted
 * into the same UI. These six are the previously-scattered color targets,
 * each now an independent optional color encoding. */
export type ColorSlotKey =
	| "line" // area/line top-edge + radar polygon outline + scatter connection line
	| "rug" // histogram rug ticks
	| "violinStroke" // distribution overlay stroke
	| "violinFill" // distribution overlay fill
	| "densityCurveFill" // density curve area fill
	| "densityCurveStroke" // density curve line
	| "stem" // lollipop stems
	| "geoPointFill" // bubble / symbol map point FILL (independent of region colors)
	| "geoPointStroke" // bubble / symbol map point OUTLINE
	| "geoRegionFill" // dot map: the regions' FILL (unconfigured = the map's region color)
	| "geoRegionStroke" // dot map: the regions' OUTLINE (unconfigured = the points' outline color)
	| "regressionStroke" // scatter regression line
	| "regressionCiFill" // scatter regression confidence band
	| "comboPointFill" // bar + marks combo: the marks-layer point FILL (unconfigured = the line color)
	| "polygonFill" // filled radar: the series polygon BODY (unconfigured = the series' point color)
	| "areaPointFill" // area / line-mode area charts: the point markers' FILL (unconfigured = the line color)
	| "intervalFill" // intervals: a band's, a bar's or a box's BODY (unconfigured = the Color variable, fill palette)
	| "intervalLine" // intervals: error bars, a segment's line, ticks, a box's strokes, a bar's outline (unconfigured = the Color variable)

/** One color target's full state. Mirrors how `hue`/`outlineHue` work: an
 * optional field mapping with a palette + per-level overrides, or — when
 * `field` is null (the default) — a single color applied to every mark. */
export type ColorSlotConfig = {
	/** Dataset column driving this slot's color, or null = single color. */
	field: string | null
	/** Reuses the hue union (categorical {colors} | quantitative gradient).
	 * NOTE: `stackMode` inside this union is inert for slots — never feed a
	 * slot's stackMode to `resolveStackMode`; only `hue`/`pattern` own layout. */
	hue?: HueConfig
	/** Categorical palette selection (mirrors `categoricalPaletteId`). */
	paletteId?: string | null
	palette?: string[] | null
	/** The "None" single color, theme-seeded per slot. */
	singleColor: string
	/** Conditional color rules (the Color menu's "+ Add color rule" rows;
	 * the Line slot is the one that surfaces them). An implicit rule
	 * (`> 0`) tests the slot's mapped variable's value; a `{Variable}` rule
	 * tests that variable in the mark's rows. First match wins over the
	 * slot's scale color / single color. Same shape as `fillColorRules`
	 * and `ShapeConfig.outlineColorRules`. */
	colorRules?: TextColorRule[]
	/** A derived "Vary by" in place of `field` (which is then null): only
	 * "intervals", on the Interval fill and Interval line — each interval
	 * (each From / To pair) takes its own color, keyed in `hue.colors` by the
	 * pair's position in `channelConfigs.interval.pairs` ("0", "1", "2";
	 * `lib/intervalsVariable.ts`). Optional so saved configs load unchanged. */
	measureSource?: "intervals"
}

export type ColorSlots = Partial<Record<ColorSlotKey, ColorSlotConfig>>

/** Keys for the per-part opacity targets surfaced as subheaders in the Opacity
 * menu. Fill is NOT a slot — it reuses the overall `opacity` encoding +
 * `defaultOpacity`. Border is universal; the rest mirror the color slots. */
export type OpacitySlotKey =
	| "border"
	| "rug"
	| "line"
	| "violinStroke"
	| "violinFill"
	| "densityCurveFill"
	| "densityCurveStroke"
	| "stem"
	| "polygonFill"
	| "areaPointFill"
	| "areaPointOutline"
	| "node"
	| "ribbon"
	| "regressionStroke"
	| "regressionCiFill"
	| "geoPointFill" // bubble map: the bubbles' fill
	| "geoPointStroke" // bubble map: the bubbles' outline
	| "geoRegionFill" // dot map: the regions' fill
	| "geoRegionStroke" // dot map: the regions' outline
	| "comboPointFill" // bar + marks combo: the marks-layer points' fill
	| "intervalFill" // intervals: the band / bar / box body (unconfigured = 0.3 for a band, else 1)
	| "intervalLine" // intervals: the error bars, segment line, ticks and box / bar strokes

/** One opacity target's state: a static `level` in [0,1], or — when `field`
 * is set — a field mapping reusing `OpacityConfig` (categorical per-value /
 * quantitative min–max). Absolute: a part's resolved opacity comes solely from
 * its slot, independent of the Fill / overall opacity. */
export type OpacitySlotConfig = {
	field: string | null
	level: number
	opacity?: OpacityConfig
	/** A derived "Vary by" in place of `field` (which is then null):
	 * "intervalEnds", on the point outline (`border`) — each end of a Segment
	 * takes its variable's opacity (`lib/intervalEnds.ts`); "intervals", on
	 * the Interval fill and Interval line — each interval takes its own,
	 * keyed in `opacity.overrides` by its pair's position
	 * (`lib/intervalsVariable.ts`). Optional so saved configs load unchanged. */
	measureSource?: "intervalEnds" | "intervals"
}

export type OpacitySlots = Partial<Record<OpacitySlotKey, OpacitySlotConfig>>

/** Keys for the per-part saturation / brightness targets surfaced as
 * subheaders in those menus. Fill is NOT a slot — it reuses the overall
 * `saturation` / `brightness` encoding + `defaultSaturation` /
 * `defaultBrightness`. */
export type ModulationSlotKey =
	| "outline"
	| "line"
	| "violinFill"
	| "violinStroke"
	| "polygonFill" // filled radar: the series polygon body
	| "areaPointFill" // area charts: the point markers' fill
	| "areaPointOutline" // area charts: the point markers' outline ring
	| "geoPointFill" // bubble map: the bubbles' fill
	| "geoPointStroke" // bubble map: the bubbles' outline
	| "geoRegionFill" // dot map: the regions' fill
	| "geoRegionStroke" // dot map: the regions' outline
	| "comboPointFill" // bar + marks combo: the marks-layer points' fill
	| "intervalFill" // intervals: the band / bar / box body
	| "intervalLine" // intervals: the error bars, segment line, ticks and box / bar strokes
	// The overlays, keyed as their color targets are:
	| "stem"
	| "regressionStroke"
	| "regressionCiFill"
	| "densityCurveFill"
	| "densityCurveStroke"
	| "rug"

/** One saturation / brightness target's state. Levels are anchored like
 * `SaturationConfig` (0.5 = the part's color untouched). `level: null` = off
 * (no modulation — the default, so visuals saved before slots existed render
 * unchanged). When `field` is set, `range` (min/max + per-category overrides)
 * drives a per-row level instead. Absolute: a part's modulation comes solely
 * from its slot, independent of the Fill. */
export type ModulationSlotConfig = {
	field: string | null
	level: number | null
	range?: SaturationConfig
	/** A derived "Vary by" in place of `field` (which is then null):
	 * "intervalEnds", on the point outline (`outline`) — each end of a Segment
	 * takes its variable's level (`lib/intervalEnds.ts`); "intervals", on the
	 * Interval fill and Interval line — each interval takes its own, keyed in
	 * `range.overrides` by its pair's position (`lib/intervalsVariable.ts`).
	 * Optional so saved configs load unchanged. */
	measureSource?: "intervalEnds" | "intervals"
}

export type ModulationSlots = Partial<
	Record<ModulationSlotKey, ModulationSlotConfig>
>

/** A user-defined mark glyph: a short text string (1–3 characters, emoji
 * OK — tinted by the mark's fill color like a symbol path) or an uploaded
 * image (stored as a small data URL, rendered as-is — fill / outline /
 * pattern encodings don't apply to images). */
export type CustomGlyph =
	| {
			kind: "text"
			text: string
			/** Optional position nudge set at glyph creation, in multiples of
			 * the mark's circle-equivalent radius (screen convention: positive
			 * `dy` = down). Lets a glyph branch off the data point — e.g. an
			 * OHLC open/close tick pushed clear of the connection line.
			 * Absent = centered. Marks apply it; chip previews and legend
			 * swatches render centered (see `lib/customGlyphs.stripNudge`). */
			dx?: number
			dy?: number
	  }
	| { kind: "image"; href: string; aspect: number }

export type ShapeConfig = {
	overrides: Record<string, number>
	/** Stroke color applied to every point mark. Seeded from the theme's
	 * `outlineColor` on chart creation; users can override per-chart in
	 * the Shape panel. To hide outlines entirely, set `outlineWidth` to
	 * 0 rather than matching the fill color — keeps the user's chosen
	 * outline color visible if they re-enable the stroke later. */
	outlineColor: string
	/** Stroke width in pixels applied to every point mark. `0` hides
	 * the outline entirely. */
	outlineWidth: number
	/** "Vary by" variable for the outline's thickness (Size → *Mark*
	 * outline). When set, a mark's outline takes
	 * `outlineWidthByValue[String(row[field])]`, falling back to
	 * `outlineWidth`. A mark built from many rows (a bar segment, a slice,
	 * a cell) reads its first row. Absent / null = one thickness. */
	outlineWidthField?: string | null
	/** A derived "Vary by" for the outline's thickness in place of
	 * `outlineWidthField` (which is then null): only "intervalEnds" — each end
	 * of a Segment takes its variable's thickness, keyed in
	 * `outlineWidthByValue` by the variable's name (`lib/intervalEnds.ts`).
	 * Absent = none. */
	outlineWidthMeasureSource?: "intervalEnds"
	/** Per-level outline thickness (px) for `outlineWidthField`, keyed by
	 * the stringified cell. A level with no entry takes `outlineWidth`. */
	outlineWidthByValue?: Record<string, number>
	/** The widths a NUMBER on the outline thickness's "Vary by" spans, like
	 * `LengthConfig.segmentThicknessRange`. Absent =
	 * `DEFAULT_OUTLINE_THICKNESS_RANGE`. */
	outlineWidthRange?: ThicknessRange
	/** Stroke width (px) of the violin outline and all box strokes (body,
	 * whiskers, caps, outlier circles) when a distribution overlay is on; the
	 * median line draws at 1.5× this for emphasis. Its own knob, deliberately
	 * independent of `outlineWidth` (which the point marks read). 0 hides the
	 * borders. Optional so visuals saved before it existed load unchanged
	 * (read as 1). */
	distributionOutlineWidth?: number
	/** Stroke width (px) of the density curve's line — the standalone
	 * "Density" display and the curve over a histogram (Size → Density
	 * curve outline). Absent = 2, the width it was always drawn at. */
	densityCurveOutlineWidth?: number
	/** Stroke width (px) of the intervals' Interval line (Size → Interval
	 * line): the error bars (a thick bar draws at 2.5× it), a Segment's line,
	 * the Ticks, a Box's outline, whiskers and median (the median at 1.5×),
	 * and a Bar's outline. Absent = auto by Draw as
	 * (`intervalLineDefaultWidth`): 3 for error bars, segments and ticks, 1
	 * for a box's or a bar's strokes — what each drew at before it could be
	 * set. 0 hides the strokes. */
	intervalLineWidth?: number
	/** "Vary by" variable for the Interval line's thickness (Size → Interval
	 * line), like `outlineWidthField`. When set, each interval mark (one row)
	 * takes `intervalLineWidthByValue[String(row[field])]`, falling back to the
	 * single thickness (`intervalLineWidth`, else its Draw-as default); the
	 * thick bar's 2.5× and the median's 1.5× multiply it. Absent / null = one
	 * thickness (`lib/intervalLineStyle.ts`). */
	intervalLineWidthField?: string | null
	/** Per-level Interval line thickness (px) for `intervalLineWidthField`,
	 * keyed by the stringified cell. Seeded with every level when a variable
	 * is picked; a level with no entry takes the single thickness. */
	intervalLineWidthByValue?: Record<string, number>
	/** A derived "Vary by" for the Interval line's thickness in place of
	 * `intervalLineWidthField` (which is then null): only "intervals" — each
	 * interval takes its own thickness, keyed in `intervalLineWidthByValue`
	 * by its pair's position, which then REPLACES the role factor (a thick
	 * error bar's 2.5 ×; `lib/intervalsVariable.ts`). Absent = none. */
	intervalLineWidthMeasureSource?: "intervals"
	/** Outline thickness (px) of a DOT MAP's regions — the geography behind
	 * its points (Size → Region outline). Absent = the points' own
	 * `outlineWidth`, which is what the regions drew at before they could be
	 * set apart. 0 hides the region borders. */
	regionOutlineWidth?: number
	/** Per-category override for the mark's fill color. Wins over the
	 * encoding's hue color for that category — useful when the user wants
	 * one specific category to render hollow ("none"), pair a light fill
	 * with a dark outline, etc. Keyed by stringified category value.
	 * `"none"` renders the path with no fill at all. */
	fillOverrides?: Record<string, string>
	/** Per-category override for the mark's stroke color. Same precedence
	 * as `fillOverrides` but for the outline. Empty / absent → falls back
	 * to the global `outlineColor`. */
	strokeOverrides?: Record<string, string>
	/** Conditional outline-color rules, evaluated against the mapped
	 * `outlineHue` variable's value for each mark (mirrors Data Labels'
	 * `textColorRules`). First matching rule wins and overrides the
	 * outlineHue scale color; per-category `strokeOverrides` still win on
	 * top. Only fire when an outline variable is mapped. */
	outlineColorRules?: TextColorRule[]
	/** Per-chart custom glyphs. A shape index `i >= CUSTOM_GLYPH_BASE`
	 * (lib/customGlyphs) refers to `customGlyphs[i - CUSTOM_GLYPH_BASE]`.
	 * The base is a fixed constant past the built-in palette, so appending
	 * a built-in symbol never shifts these references. Deleted slots are
	 * tombstoned to `null` (never spliced) so existing index references —
	 * `defaultShape`, per-category `overrides` — stay stable; a reference to
	 * a tombstoned / out-of-range slot resolves to the circle symbol (see
	 * `lib/customGlyphs.resolveGlyph`). */
	customGlyphs?: Array<CustomGlyph | null>
}
export const DEFAULT_SHAPE_CONFIG: ShapeConfig = {
	overrides: {},
	outlineColor: "#ffffff",
	outlineWidth: 1,
	distributionOutlineWidth: 1,
	fillOverrides: {},
	strokeOverrides: {},
	outlineColorRules: [],
}

/** A pattern override is either a numeric palette index (0..N-1) or the
 * literal "none" — meaning the category should render with no pattern
 * overlay. The "none" string is mirrored as `PATTERN_NONE` in `./patterns`;
 * the literal is inlined here to avoid a `channelConfig` → `patterns` import
 * cycle. */
export type PatternOverride = number | "none"

export type PatternConfig = {
	/** Per-category palette index (which of the 6 palette shapes this
	 * category's pattern uses), or "none" to render the category with no
	 * pattern overlay (just the underlying hue / background color).
	 *
	 * Governs POINT FILL patterns (SVG fills on marks). In line chart
	 * context this defaults to "none" per-category — user opts in by
	 * clicking a fill swatch. Line dash patterns are tracked separately
	 * in `dashOverrides`. */
	overrides: Record<string, PatternOverride>
	/** Per-category line-dash index (into DASH_CYCLE), or "none" for a
	 * solid line. Only consulted by `renderConnectionLines` in line chart
	 * context. When unset for a category, the line auto-cycles through
	 * DASH_CYCLE by the category's position in its pattern field's
	 * unique-values list. */
	dashOverrides?: Record<string, PatternOverride>
	/** Per-category user-typed SVG dasharray string (e.g., "2,2",
	 * "2,4,5,2"). Wins over `dashOverrides` for that category. Lives
	 * separately so the built-in palette index in `dashOverrides`
	 * doesn't need a wider type. Empty string clears the override. */
	customDashOverrides?: Record<string, string>
	/** Per-category ink color (hex). Missing categories fall back to
	 * DEFAULT_PATTERN_INK. */
	inkColors: Record<string, string>
	/** The tile color under a pattern when hue does NOT drive the mark's
	 * fill. `null` (the default) = the mark's own fill, so a patterned bar
	 * keeps its color and the pattern ink pairs with that color through the
	 * palette; a hex is an explicit override. When hue IS mapped the
	 * background is the mark's hue color regardless. */
	backgroundColor: string | null
	/** Stack/group/overlay layout when pattern is the highest-precedence
	 * mapped color channel (hue > pattern > brightness > opacity >
	 * saturation). Read by `resolveStackMode`; the Pattern panel exposes
	 * the toggle only when it owns layout. Stored here (not only on hue)
	 * so the setting persists when the user maps pattern without hue. */
	stackMode: StackMode
	/** RADAR POLYGON FILL — a pattern pick SEPARATE from the point fill,
	 * read only while `connection.fillPolygon` is on. The Pattern menu's
	 * "Polygon fill" subsection writes these four fields; the mark points
	 * keep reading `overrides` / `inkColors` / `defaultPattern`. All sparse:
	 * absent = no polygon pattern (the polygon draws its plain hue fill).
	 *
	 * Per pattern-category palette index (or "none") with a pattern
	 * variable mapped. Like point fills in line-chart context, a category
	 * with no entry renders NO pattern — the user opts in per swatch. */
	polygonOverrides?: Record<string, PatternOverride>
	/** Per pattern-category ink for the polygon pattern (hex). Missing
	 * categories fall back to the hue-paired ink, then DEFAULT_PATTERN_INK. */
	polygonInkColors?: Record<string, string>
	/** No-variable default polygon pattern (palette index); null/absent =
	 * none. The analogue of `ChannelConfigs.defaultPattern` for polygons. */
	defaultPolygonPattern?: number | null
	/** Ink for `defaultPolygonPattern`; null/absent = the theme's pattern
	 * ink (`ChannelConfigs.defaultPatternInk`). */
	defaultPolygonPatternInk?: string | null
	/** PATTERN SCALE — zoom on the pattern tile, per point-fill category
	 * (×1 = the palette's native tile; ×2 draws the dots / stripes twice as
	 * big and twice as far apart). The Pattern menu's "Scale" box under each
	 * category's Color picker writes these, within
	 * [PATTERN_SCALE_MIN, PATTERN_SCALE_MAX] by PATTERN_SCALE_STEP. Sparse:
	 * a missing category renders at ×1. */
	scales?: Record<string, number>
	/** Scale for the no-variable default pattern
	 * (`ChannelConfigs.defaultPattern`); null/absent = ×1. */
	defaultScale?: number | null
	/** The polygon-fill twins of `scales` / `defaultScale` (filled radar). */
	polygonScales?: Record<string, number>
	defaultPolygonScale?: number | null
	/** VIOLIN / BOX FILL — the distribution overlay's body (what the Color
	 * panel's "Violin / box fill" slot colors) takes its own pattern pick,
	 * separate from the point fill, the way the radar polygon does. Read
	 * only while a violin or box overlay is on (`overlayOn`). The Pattern
	 * menu's "Violin / box fill" subsection writes these six; all sparse:
	 * absent = the body draws its plain fill. Same semantics as the polygon
	 * fields above: per pattern-category picks (opt-in per category with a
	 * pattern variable mapped), ink, tile scale, and the no-variable default
	 * trio. */
	violinOverrides?: Record<string, PatternOverride>
	violinInkColors?: Record<string, string>
	violinScales?: Record<string, number>
	defaultViolinPattern?: number | null
	defaultViolinPatternInk?: string | null
	defaultViolinScale?: number | null
	/** PATTERN ROTATION — the angle (degrees, clockwise) the pattern tile
	 * grid is turned by, per point-fill category: 45° lays the diagonal
	 * stripes horizontal, −45° stands them vertical. The Pattern menu's
	 * "Rotate" box beside each Scale box writes these, within
	 * [PATTERN_ROTATION_MIN, PATTERN_ROTATION_MAX] by PATTERN_ROTATION_STEP.
	 * Sparse: a missing category renders in the palette's own orientation. */
	rotations?: Record<string, number>
	/** Rotation for the no-variable default pattern
	 * (`ChannelConfigs.defaultPattern`); null/absent = 0°. */
	defaultRotation?: number | null
	/** The polygon-fill twins of `rotations` / `defaultRotation`. */
	polygonRotations?: Record<string, number>
	defaultPolygonRotation?: number | null
	/** The violin / box-fill twins of `rotations` / `defaultRotation`. */
	violinRotations?: Record<string, number>
	defaultViolinRotation?: number | null
	/** AREA-CHART POINT FILL — the point markers on an area chart's layer
	 * lines take their own pattern pick, separate from the area body (which
	 * reads the base `overrides` / `inkColors` / `defaultPattern`, as the
	 * marks' fill always has). The Pattern menu's "Point fill" subsection
	 * on area charts writes these eight; all sparse: absent = plain points.
	 * Same semantics as the polygon / violin fields above. */
	areaPointOverrides?: Record<string, PatternOverride>
	areaPointInkColors?: Record<string, string>
	areaPointScales?: Record<string, number>
	areaPointRotations?: Record<string, number>
	defaultAreaPointPattern?: number | null
	defaultAreaPointPatternInk?: string | null
	defaultAreaPointScale?: number | null
	defaultAreaPointRotation?: number | null
	/** What the violin / box body's pattern VARIES BY — the subsection's
	 * "Vary by", the analogue of a color slot's field. Absent = Auto: the
	 * Pattern variable, as for the points (per-level picks in
	 * `violinOverrides` keyed by its levels, none mapped = the default
	 * pattern). `null` = none: one `defaultViolinPattern` fills every body
	 * whatever the points vary by. A name = that variable's levels drive the
	 * per-level picks, independent of the points. */
	violinField?: string | null
	/** INTERVAL FILL — the intervals' bodies (a band, a bar, a box: what the
	 * Color panel's "Interval fill" slot colors) take their own pattern pick,
	 * separate from the points', the way the violin / box body does. Read only
	 * while the intervals draw a body (`intervalDrawsFill`). The Pattern
	 * menu's "Interval fill" subsection writes these; all sparse: absent = the
	 * body draws its plain fill. Same semantics as the violin fields above:
	 * per pattern-category picks (opt-in per category), ink, tile scale and
	 * rotation, and the no-variable default quartet. */
	intervalOverrides?: Record<string, PatternOverride>
	intervalInkColors?: Record<string, string>
	intervalScales?: Record<string, number>
	intervalRotations?: Record<string, number>
	defaultIntervalPattern?: number | null
	defaultIntervalPatternInk?: string | null
	defaultIntervalScale?: number | null
	defaultIntervalRotation?: number | null
	/** What the interval body's pattern VARIES BY — the Interval fill
	 * subsection's "Vary by", like `violinField`. Absent = Auto: the Pattern
	 * variable (per-level picks in `intervalOverrides` keyed by its levels,
	 * none mapped = the default pattern). `null` = none: one
	 * `defaultIntervalPattern` fills every body. A name = that variable's
	 * levels drive the per-level picks, independent of the points. */
	intervalField?: string | null
	/** A derived "Vary by" for the Interval fill's pattern in place of
	 * `intervalField` (which is then null): only "intervals" — each interval
	 * takes its own pattern, keyed in `intervalOverrides` / `intervalInkColors`
	 * / `intervalScales` / `intervalRotations` by its pair's position
	 * (`lib/intervalsVariable.ts`). Absent = none. */
	intervalFieldSource?: "intervals"
	/** INTERVAL LINE DASH — the intervals' strokes (error bars, a Segment's
	 * line, the Ticks, a box's outline, whiskers and median, a bar's outline:
	 * what the Color panel's "Interval line" slot colors) take a dash of their
	 * own, the Pattern menu's "Interval line" item; the short end strokes
	 * (error-bar caps, a box's whisker caps, the open / close ticks) stay
	 * solid. Read only while the intervals draw a stroke (`intervalDrawsLine`).
	 * All sparse: absent = solid. What it VARIES BY, like `intervalField`:
	 * absent = Auto, the Pattern variable (per-level picks in
	 * `intervalLineDashOverrides` keyed by its levels; none mapped = the
	 * default dash); `null` = none, one `intervalLineDash` for every mark; a
	 * name = that variable's levels, independent of the points
	 * (`lib/intervalLineStyle.ts`). */
	intervalLineField?: string | null
	/** A derived "Vary by" for the Interval line's dash in place of
	 * `intervalLineField` (which is then null): only "intervals" — each
	 * interval takes its own dash, keyed in `intervalLineDashOverrides` /
	 * `intervalLineCustomDashOverrides` by its pair's position
	 * (`lib/intervalsVariable.ts`). Absent = none. */
	intervalLineFieldSource?: "intervals"
	/** The default Interval line dash, while it varies by nothing. Absent =
	 * solid. `customIntervalLineDash` is the picker's "Custom" dasharray and
	 * wins over it when it parses (`sanitizeCustomDasharray`). */
	intervalLineDash?: LineDashPattern
	customIntervalLineDash?: string | null
	/** Per-level Interval line dash (index into DASH_CYCLE, or "none" for
	 * solid), like `dashOverrides`; a level with no entry draws solid (no
	 * auto-cycle: the strokes stay solid until a dash is picked). */
	intervalLineDashOverrides?: Record<string, PatternOverride>
	/** Per-level user-typed dasharray, like `customDashOverrides`; wins over
	 * `intervalLineDashOverrides` for that level when it parses. */
	intervalLineCustomDashOverrides?: Record<string, string>
	/** POINT OUTLINE DASH (polygon mode / radar): the dash the point glyphs'
	 * outline ring draws with — the Pattern menu's "Point outline"
	 * subsection, the fourth radar target beside Point fill, Connection
	 * line and Polygon fill. One pick for every point (a glyph's ring is too
	 * short to carry per-category dashes legibly). Sparse: absent = solid.
	 * `customPointOutlineDash` is the user-typed dasharray of the picker's
	 * "Custom" option and wins over the swatch pick when it parses
	 * (`sanitizeCustomDasharray`). */
	pointOutlineDash?: LineDashPattern
	customPointOutlineDash?: string | null
	/** How Pattern paints a scatter LINE SEGMENT (Length / Angle marks).
	 * `"fill"` strokes the segment with the pattern tile, as a bar would be
	 * filled; `"dash"` makes Pattern the segment's dash style (the same
	 * dash cycle / per-category dash picks a connection line uses). Absent
	 * = auto: fill when the segment is at least one pattern tile thick
	 * (`resolveSegmentPatternMode`), else dash. The Pattern menu's
	 * "Segments" toggle writes it; its reset clears the key. */
	segmentPattern?: SegmentPatternMode
	/** Per-chart custom fill patterns (uploaded black-and-white images: an
	 * SVG kept as vector, a PNG / JPEG reduced to a grayscale ink mask — see
	 * `lib/customPatterns`).
	 * A pattern index `i >= CUSTOM_PATTERN_BASE` in any of the pick fields
	 * above (`overrides`, `defaultPattern`, the polygon / violin twins)
	 * refers to `customPatterns[i - CUSTOM_PATTERN_BASE]`. Deleted slots
	 * are tombstoned to `null` (never spliced) so other slots' indices stay
	 * stable. Absent = none. */
	customPatterns?: Array<CustomPattern | null>
}

/** See `PatternConfig.segmentPattern`. */
export type SegmentPatternMode = "dash" | "fill"
export const DEFAULT_PATTERN_CONFIG: PatternConfig = {
	overrides: {},
	dashOverrides: {},
	customDashOverrides: {},
	inkColors: {},
	backgroundColor: null,
	stackMode: "stack",
}

/** Range of the Pattern menu's "Scale" box (`PatternConfig.scales` et al.):
 *  ×0 through ×4 in tenths. The renderer floors a stored 0 at
 *  `PATTERN_SCALE_RENDER_MIN` (`effectivePatternScale` in `./patterns`) —
 *  an SVG pattern tile of zero size paints nothing, which would make the
 *  marks vanish rather than show a very fine texture. */
export const PATTERN_SCALE_MIN = 0
export const PATTERN_SCALE_MAX = 4
export const PATTERN_SCALE_STEP = 0.1
export const DEFAULT_PATTERN_SCALE = 1

/** Range of the Pattern menu's "Rotate" box (`PatternConfig.rotations` et
 *  al.): −180° through 180° by 1°, clockwise like the other angle inputs.
 *  The renderer normalizes a stored angle into [0°, 360°)
 *  (`effectivePatternRotation` in `./patterns`), so 180° and −180° share
 *  one def. */
export const PATTERN_ROTATION_MIN = -180
export const PATTERN_ROTATION_MAX = 180
export const PATTERN_ROTATION_STEP = 1
export const DEFAULT_PATTERN_ROTATION = 0

export type LengthConfig = {
	minLength: number
	maxLength: number
	/** Bar charts: fixed gap between bars in PIXELS — bar width is whatever
	 * remains of each category slot, so one knob controls both. BarPlot
	 * converts it to the band-padding fraction per panel, which keeps the
	 * pixel gap uniform across facet panels of different widths. null/absent
	 * = auto (the proportional 15%-of-slot gap). Histograms ignore it: their
	 * bars always abut. */
	barGapPx?: number | null
	/** Scatter line segments (Length / default length): stroke width in px.
	 * Absent = `DEFAULT_SEGMENT_THICKNESS`; 0 hides the segments. */
	segmentThickness?: number
	/** "Vary by" variable for per-level segment thickness. null/absent =
	 * single level. Keyed with `segmentThicknessByValue`; a field that no
	 * longer exists renders as single level. */
	segmentThicknessField?: string | null
	/** Per-level segment thickness, keyed by `String(row[field])`. Seeded
	 * with every level when a Vary-by field is picked. */
	segmentThicknessByValue?: Record<string, number>
	/** The widths a NUMBER on the "Vary by" spans: its smallest value draws
	 * at `min`, its largest at `max`, linearly between
	 * (`lib/thicknessVaryBy`). Absent = `DEFAULT_LINE_THICKNESS_RANGE`. */
	segmentThicknessRange?: ThicknessRange
	/** Segment end caps. "square" ends flush at the endpoints (SVG butt),
	 * matching Connection's Line cap. Absent = "round". */
	segmentLineCap?: "round" | "square"
	/** What a mapped Length draws when BOTH position channels are mapped
	 * too (`x + y + length`). `"segments"` (absent / default) keeps the
	 * line-segment scatter — each point is a segment whose length is the
	 * variable. `"bars"` turns the chart into a bar + marks COMBO: Length
	 * draws bars on the measure axis exactly as `x + length` would, and the
	 * other position variable draws scatter marks (joined into a line when
	 * Connection is mapped) on that same measure axis. Only consulted with
	 * both positions mapped — plain bars / segments never read it. */
	render?: "segments" | "bars"
}
/** Built-in segment stroke width — the width segments always drew at. */
/** The width a density curve's line draws at until one is set. */
export const DEFAULT_DENSITY_CURVE_WIDTH = 2
export const DEFAULT_SEGMENT_THICKNESS = 3
export const DEFAULT_LENGTH_CONFIG: LengthConfig = {
	minLength: 4,
	maxLength: 40,
}

/** The auto band-gap for categorical bars when `LengthConfig.barGapPx` is
 * unset, as a fraction of each category slot — mirrors the 0.15 band
 * padding BarPlot has always used. */
export const AUTO_BAR_GAP_FRACTION = 0.15

export type AngleConfig = {
	minAngle: number
	maxAngle: number
	/** A category's own angle per level (degrees), keyed by the level; a
	 *  level with none spreads between Min and Max (`angleLevelDegrees`).
	 *  The Angle panel's "Angle per category" rows, as Size's per-category
	 *  sizes (`AreaConfig.overrides`). */
	overrides?: Record<string, number>
	/** How a category's levels spread over a full turn: `"ends"` = the first
	 *  at Min and the last at Max, so over a full turn they point one way
	 *  (the rule before 2026-12-10, kept for charts saved under it: the
	 *  visuals v21 → v22 pin); absent = they stop one step short of Max
	 *  (`angleLevelDegrees`). Internal: no control shows it. */
	levelSpread?: "ends"
	// --- Radar-mode axis chrome (only consulted when the active mode is
	// radar). Each defaults at render-time when absent, so existing
	// angle configs (which only carried min/max) keep rendering with
	// theme defaults.
	/** Number of evenly-spaced spokes for quantitative / temporal angle.
	 *  Ignored for categorical / ordinal — those always get one spoke per
	 *  domain value. */
	tickCount?: number
	/** d3-format string for tick labels (quantitative) or d3-time-format
	 *  string (temporal). Empty / undefined → use the scale's default
	 *  formatter. */
	customFormat?: string
	/** Rotation (degrees) applied to perimeter tick labels around their
	 *  anchor. 0 keeps them upright (matches the chosen "Stay horizontal"
	 *  default). */
	tickLabelAngle?: number
	/** Label every Nth spoke (1 = label all). Spokes still draw at every
	 *  angle tick; only the perimeter labels thin out — the radar analog of
	 *  the categorical axis's "Label every" stride. Walks from the first
	 *  spoke; unlike the linear axis no "last" label is forced, because on a
	 *  full sweep the last spoke sits next to the first. */
	tickLabelEvery?: number
	/** Extra radial distance (px) between the spoke tip and the perimeter
	 *  label, on top of the renderer's base gap. Positive pushes labels
	 *  away from the chart; negative pulls them onto it. 0 = base gap. */
	tickLabelDistance?: number
	/** Spoke color + thickness — the lines from center to perimeter at
	 *  each angle tick. Defaults to the system theme's spine color when
	 *  unset. */
	spine?: SpineConfig
	/** Pie-mode donut hole, as a percentage (0–90) of the pie's outer
	 *  radius. `0` renders a solid pie; any positive value renders a donut
	 *  whose center hole is that fraction of the radius. Only consulted by
	 *  PiePlot (pies / pies-x / pies-y); radar ignores it. */
	donutHoleRadius?: number
}
/** Default hole size (% of radius) applied when the user flips a pie to a
 *  donut. Sits in the middle of the input's 5–90 range. */
export const DEFAULT_DONUT_HOLE_RADIUS = 50
export const DEFAULT_ANGLE_CONFIG: AngleConfig = {
	minAngle: -180,
	maxAngle: 180,
	tickCount: 6,
	customFormat: "",
	tickLabelAngle: 0,
	tickLabelEvery: 1,
	tickLabelDistance: 0,
	spine: DEFAULT_SPINE_CONFIG,
	donutHoleRadius: 0,
}

/** Line drawn between points that share a connection-encoding value. When a
 * user picks a custom color for a specific connection value, the line uses
 * it; otherwise the line adopts the first connected point's hue. */
/** Chord-mode only: the circular value axis drawn around the ring, showing
 * each node's flow total — tick marks along every group arc, graduated like
 * d3's classic chord "group ticks". Off by default; the Connection panel's
 * "Show axis" checkbox (chord layout only) reveals the Ticks / Tick Labels /
 * Spine controls, mirroring the x / y position panels. */
export type ChordAxisConfig = {
	enabled: boolean
	/** Target number of tick marks around the FULL ring — the axis is
	 * continuous (flow values), so it takes a count like the continuous
	 * x / y axes, not a categorical "tick every" stride. The actual step
	 * derives as a nice round value (d3 `tickStep(0, total, tickCount)`),
	 * shared by every group so the ring reads as a single scale; each
	 * node gets ticks proportional to its total. */
	tickCount: number
	/** d3-format spec for tick labels; `""` = auto (SI-prefixed from the
	 * step, e.g. "5k"). Same semantics as `AxisConfig.customFormat`. */
	customFormat: string
	/** Label every Nth tick mark (1 = label all). Labeling every tick gets
	 * crowded at the auto step, so the default labels every 5th — the d3
	 * chord convention. */
	labelEvery: number
	/** Tick mark styling; absent = `DEFAULT_TICKMARK_CONFIG`. */
	tickmarks?: TickmarkConfig
	/** Tick LABEL font override; unset fields inherit the base text font
	 * (`labels.baseFont.text`), exactly like the x / y tick-label fonts. */
	tickLabelFont?: Partial<FontConfig>
	/** "Make all tick labels vertical": draw every tick label upright in
	 * screen space (unrotated, reading left-to-right) just outside its tick,
	 * instead of the default radial orientation (text runs outward along the
	 * tick, flipping past 6 o'clock). Sparse — absent / `false` = radial. */
	verticalLabels?: boolean
	/** The "spine" here is the thin arc drawn along each group's outer edge
	 * (the circular analogue of the x / y axis line); absent =
	 * `DEFAULT_SPINE_CONFIG`. */
	spine?: SpineConfig
}

export const DEFAULT_CHORD_AXIS_CONFIG: ChordAxisConfig = {
	enabled: false,
	// The d3 chord example's calibration: ~100 graduations around the ring,
	// every 5th labeled → ~20 labels.
	tickCount: 100,
	customFormat: "",
	labelEvery: 5,
}

export type ConnectionConfig = {
	/** Per-value line color override. */
	lineColors: Record<string, string>
	/** Optional categorical-palette ID for line strokes in area mode.
	 *  Lets the user pick a separate palette for the area-layer outlines
	 *  while the fill keeps its own palette (`configs.categoricalPaletteId`).
	 *  When `null` / omitted, lines inherit each layer's fill color (the
	 *  default — what most charts want). Per-value `lineColors` overrides
	 *  still win on top of this. */
	linePaletteId?: string | null
	/** Resolved colors for `linePaletteId`. Mirrors the way
	 *  `configs.categoricalPalette` shadows `categoricalPaletteId` so
	 *  renderers don't have to re-resolve from the theme on every paint. */
	linePalette?: string[] | null
	/** Line thickness in pixels — the single value applied to every line,
	 *  and the per-category fallback when `thicknessByValue` has no entry for
	 *  a group. */
	thickness: number
	/** Thickness (px) of the stems that connect marks to an axis (Size →
	 *  Stem). Absent = `thickness`: the stems drew at the line's thickness
	 *  before they had one of their own. */
	stemThickness?: number
	/** "Vary by" variable for per-line thickness. When set, each line's
	 *  thickness is looked up in `thicknessByValue` by its representative
	 *  row's value for this field (the same first-row convention the line
	 *  color slot uses), so thickness can follow any categorical variable
	 *  that is constant within a line — not only the connection field.
	 *  null / absent = the legacy keying: `thicknessByValue` is keyed by the
	 *  connection value (the hue value in area mode). A field that no longer
	 *  exists renders as single level. */
	thicknessField?: string | null
	/** Per-line thickness overrides (px), keyed by the stringified value of
	 *  `thicknessField` when set, else by the connection field's value (the
	 *  hue value in area mode, matching `dashPatterns`). A missing key falls
	 *  back to `thickness`, so an empty / absent map renders exactly like a
	 *  single global thickness — no separate "mode" flag is stored; the
	 *  "Vary by" dropdown derives its position from `thicknessField` or, for
	 *  visuals saved before it existed, from whether this map is populated. */
	thicknessByValue?: Record<string, number>
	/** The widths a NUMBER on the thickness "Vary by" spans, like
	 *  `LengthConfig.segmentThicknessRange`: one that stays the same along
	 *  each line (`lib/thicknessVaryBy`). Absent =
	 *  `DEFAULT_LINE_THICKNESS_RANGE`. */
	thicknessRange?: ThicknessRange
	/** In areas mode only: `"area"` fills the region below each layer down
	 * to the baseline (or the layer below it when stacked); `"line"` renders
	 * just the top edge as a polyline (line chart). Ignored in scatter
	 * mode, where connection always renders as polylines. */
	fill: "area" | "line"
	/** In area / line mode only: global stroke color for layer top edges
	 * (separators in area mode, the polyline itself in line mode). `null`
	 * means "inherit from each layer's hue color" — the default, which
	 * gives every layer a visible stroke matching its fill. */
	strokeColor: string | null
	/** Per-line point sampling. Lines themselves always use every data
	 * point (so the polyline still passes through everything); these
	 * options only control which dots / shapes get drawn AT each point.
	 *  - `"all"` (default): every point gets a marker — current behavior.
	 *  - `"first-only"` / `"last-only"` / `"first-and-last"`: only the
	 *    named anchor points render markers — useful for "where does the
	 *    line end up" annotations or to avoid clutter on dense lines.
	 *  - `"every-n"`: render a marker at every `pointEveryN`-th point in
	 *    line order, plus the first and last for endpoint anchors.
	 *  - `"custom"`: render a marker at exactly the 1-based positions
	 *    listed in `pointIndices` (in line order, per line). No endpoint
	 *    anchors are added; positions past a line's end are ignored. */
	pointSampling: ConnectionPointSampling
	/** Stride for `pointSampling: "every-n"`. Ignored otherwise. Clamped
	 * to >= 1 by the renderer. */
	pointEveryN: number
	/** 1-based point positions for `pointSampling: "custom"` (the user's
	 * "Custom Nth point" list, typed comma-separated). Stored STRUCTURED
	 * as numbers, never as the typed string. Ignored in every other
	 * mode. Optional for back-compat with visuals saved before it existed
	 * — absent reads as empty. */
	pointIndices?: number[]
	/** Per-line dash pattern overrides keyed by line group value (the
	 * connection field's value, or the hue value in area mode). When a
	 * key is missing the line falls back to `defaultDashPattern`. */
	dashPatterns: Record<string, LineDashPattern>
	/** Default dash pattern applied to every line that doesn't have a
	 * per-group override. Applies in scatter+connection AND area-line
	 * modes. */
	defaultDashPattern: LineDashPattern
	/** User-typed custom dasharray for the default line dash (the Pattern
	 * panel's no-field "Custom" pick). When it parses to a valid dasharray
	 * (see `sanitizeCustomDasharray`) it wins over `defaultDashPattern`;
	 * per-group `dashPatterns` overrides still win over both. `null` /
	 * absent = no custom dash (the swatch pick applies). */
	customDashPattern?: string | null
	/** Per-line alternating colors for non-solid patterns. The "alternate"
	 * is the color shown in the gap between dashes; setting it makes a
	 * dashed line read as two-color (e.g. dark green dashes on light
	 * green background). When unset for a line, the renderer falls back
	 * to the visualization's background color (or white if transparent),
	 * which keeps dashes visually punching through to the chart bg. */
	dashAlternateColors: Record<string, string>
	/** Single dash-gap color override for charts with NO hue encoding (one
	 * line color → one gap swatch in the panel). With hue mapped, per-category
	 * overrides live in `dashAlternateColors` keyed by hue value instead.
	 * `null` / absent = no override (palette-paired chain applies). */
	dashGapColor?: string | null
	/** Whether the gaps between dashes are painted (an underlay polyline in
	 * the alternate color) so a dashed line reads as one connected two-color
	 * line, or left empty so the line is truly dashed. `null` / absent =
	 * AUTO: gaps are painted unless the pattern encoding maps the SAME field
	 * as the hue encoding (there the dash restates the color split, so true
	 * gaps are the default and painting is opt-in). See
	 * `resolveDashGapFill` in `lib/dashPatterns.ts`. */
	dashGapFill?: boolean | null
	/** "Apply pattern to range": every line's dash (per-category or the
	 * global default) draws only within [min, max] along the axis the line
	 * runs along; outside renders solid. One GLOBAL window (a forecast
	 * boundary is one date for every series). Applies to scatter connection
	 * polylines AND area line-mode top edges — the renderers that share the
	 * rest of this dash config. Optional so visuals saved before it existed
	 * load unchanged (absent = off). */
	dashRange?: DashRangeConfig
	/** Radar-mode only: when true, the closed polygon connecting each
	 *  series' points fills with its hue color, at the series' opacity
	 *  times the Opacity panel's "Polygon fill" slot (`opacitySlots
	 *  .polygonFill`). When false, only the polygon outline draws.
	 *  Toggle surfaces in the Connection panel only while the active
	 *  chart mode is radar. */
	fillPolygon?: boolean
	/** Scatter-only: draw a stem from each point to an axis (lollipop
	 *  charts). Unlike the group polyline above, this is a PER-POINT
	 *  derived mark — it needs no connection field and ignores grouping.
	 *   - `"none"` (default): no stems.
	 *   - `"x-axis"`: vertical stem from each point down to the x-axis
	 *     line (the bottom edge of the plot area).
	 *   - `"y-axis"`: horizontal stem from each point across to the
	 *     y-axis line (the left edge of the plot area).
	 *   - `"custom-x"`: horizontal stem from each point to the vertical
	 *     line at x = `axisStemCustomX` (a data value, not a pixel).
	 *   - `"custom-y"`: vertical stem from each point to the horizontal
	 *     line at y = `axisStemCustomY` — stems from a threshold that
	 *     isn't the axis (e.g. 1 on a ratio chart whose axis sits at 0).
	 *  Stem color matches each point's fill; thickness reuses `thickness`. */
	axisStem?: "none" | "x-axis" | "y-axis" | "custom-x" | "custom-y"
	/** The data-space threshold the `"custom-x"` / `"custom-y"` stems land
	 *  on. `null` / absent reads as 0. Optional so visuals saved before the
	 *  custom options existed load unchanged. */
	axisStemCustomX?: number | null
	axisStemCustomY?: number | null
	/** Cap style for OPEN line ends — scatter connection polylines and
	 *  area/line-mode layer edges (dash segments too). Radar polygons are
	 *  closed, so caps never show there. `"square"` maps to SVG's `butt`
	 *  cap: the stroke ends flush at the endpoint's data position rather
	 *  than extending half a stroke-width past it. `"tick"` ends flush too
	 *  and adds a perpendicular tick mark centered on each open end (range
	 *  plots, box-and-whisker whisker ends); see `lib/lineEndTicks`. */
	lineCap?: "round" | "square" | "tick"
	/** Length of the `"tick"` cap's perpendicular mark, in px. `null` /
	 *  absent = AUTO, derived from the line's thickness
	 *  (`autoLineEndTickLength`). Only read when `lineCap` is `"tick"`. */
	lineCapTickLength?: number | null
	/** Line smoothing amount in [0, 1] for scatter connection lines and
	 *  area/line-mode layer edges. 0 (the default) draws straight segments
	 *  through the points; higher values round the corners via a cardinal
	 *  spline (see `lib/linePath.buildLinePath`). Radar polygons ignore this. */
	smoothing?: number
	/** Packed-circles only: the dataset column holding each row's own node
	 *  IDENTITY (e.g. `Child` when connection maps `Parent`). Matching
	 *  connection values against this column is what lets circles nest
	 *  deeper than two levels — a row whose connection value equals another
	 *  row's id nests inside that row's circle.
	 *
	 *  `null` / absent (the default) = AUTO: the renderer detects the id
	 *  column as the one whose values overlap the connection field's values
	 *  (`inferHierarchyIdField`), falling back to one grouping level when
	 *  nothing overlaps. The `HIERARCHY_ID_NONE` sentinel = the user
	 *  explicitly opted OUT of nesting (one grouping level even when a
	 *  column overlaps). Follows the radar `fillPolygon` precedent:
	 *  mode-specific state on the connection channel's config so it
	 *  persists with the visual. */
	hierarchyIdField?: string | null
	/** Which layout renders the hierarchy (packed circles is the default).
	 *  All five layouts — three trees (pack / treemap / sunburst) and two
	 *  flows (chord / sankey) — share ONE encoding signature (`area`
	 *  + optional `connection`, no positions), so encodings alone can't
	 *  distinguish them — this config gates mode detection instead, the
	 *  same way the histogram toggle does for bars. Surfaced as the
	 *  "Layout" picker in the Connection panel's Hierarchy section.
	 *  Optional so visuals saved before treemap/sunburst existed load as
	 *  packed circles. */
	hierarchyLayout?: "pack" | "treemap" | "sunburst" | "chord" | "sankey"
	/** Flow layouts (chord / sankey) only: the dataset column holding each
	 *  edge's TARGET node (`Stop` when connection maps `Start`). The
	 *  connection field is the SOURCE; each row is a directed edge
	 *  source → target weighted by the `area` field.
	 *
	 *  `null` / absent (the default) = AUTO: the column whose values overlap
	 *  the connection field's the most (`inferHierarchyIdField` — flows
	 *  reuse the hierarchy heuristic), falling back to the first categorical
	 *  column when nothing overlaps (bipartite flows like Country → Product
	 *  share no node names between the columns). Kept SEPARATE from
	 *  `hierarchyIdField`: that column means row-identity for trees, this
	 *  one means edge-target. */
	flowTargetField?: string | null
	/** Chord layout only: the circular value axis around the ring. Absent /
	 *  `enabled: false` draws no axis (the historical look). Optional so
	 *  visuals saved before it existed load unchanged. */
	chordAxis?: ChordAxisConfig
}

/** Dash patterns offered in the Connection panel — each maps to a fixed
 *  SVG `stroke-dasharray` recipe in `lib/dashPatterns.ts`. New patterns
 *  add entries to BOTH places (the union here and the recipe map there)
 *  so the panel and renderer stay in sync. `"blank"` is the range-mode
 *  gap option: where the dash applies the line doesn't draw at all (only
 *  the "Fill dash gaps" underlay, when on). Only offered while "Apply
 *  pattern to range" is enabled — as a whole-line dash it would erase the
 *  line, so outside an active range the renderers treat it as solid. */
export type LineDashPattern = "solid" | "dashed" | "dotted" | "dash-dot" | "blank"
/** The Connection panel's "Show points" choices. See
 *  `ConnectionConfig.pointSampling` for what each one draws. */
export type ConnectionPointSampling =
	| "all"
	| "none"
	| "first-only"
	| "last-only"
	| "first-and-last"
	| "every-n"
	| "custom"

export const DEFAULT_CONNECTION_CONFIG: ConnectionConfig = {
	lineColors: {},
	thickness: 2,
	// Default to "line" (each layer renders as a polyline) rather than the
	// historical "area" fill. Areas mode users still get a one-click toggle
	// — but the line shape is what most newcomers expect when they map a
	// connection field to scatter or areas, and it composes better with
	// every other connection knob (per-line color, point sampling, dash
	// patterns).
	fill: "line",
	strokeColor: null,
	pointSampling: "all",
	pointEveryN: 5,
	pointIndices: [],
	dashPatterns: {},
	defaultDashPattern: "solid",
	customDashPattern: null,
	dashAlternateColors: {},
	dashGapColor: null,
	dashGapFill: null,
	fillPolygon: false,
	axisStem: "none",
	axisStemCustomX: null,
	axisStemCustomY: null,
	lineCap: "round",
	smoothing: 0,
	hierarchyIdField: null,
	flowTargetField: null,
}

/** An area chart fills under its lines: Connection → Fill is "Area".
 *  "Line" (the default for a chart made by hand) draws the edges and the
 *  points alone, so it looks like a line chart. THE fill switch: AreaPlot
 *  reads it to draw, the area body default (`areaBodyAutoFill`) to decide,
 *  and the menus and the legend through `drawnParts().body` (markParts). */
export const areaFilled = (configs: Pick<ChannelConfigs, "connection">): boolean =>
	(configs.connection?.fill ?? DEFAULT_CONNECTION_CONFIG.fill) === "area"

/** Per-panel axis range override. Keys are optional — omit a bound to let
 * it auto-compute from the panel's data. Applied per chart mode:
 *   - scatter: both x and y bounds shape the position scales directly.
 *   - vertical bars/areas (bars-x / areas-x): only `yMin`/`yMax` bind the
 *     measure axis (the x-axis is categorical).
 *   - horizontal bars/areas (bars-y / areas-y): only `xMin`/`xMax` bind the
 *     measure axis (the y-axis is categorical).
 *   - pies: no axes, so every field is a no-op. */
export type PanelAxisOverride = {
	xMin?: number
	xMax?: number
	yMin?: number
	yMax?: number
	/** "Custom breaks" for this panel's x / y axis — see
	 *  `AxisRangeOverride.ticks`. */
	xTicks?: number[]
	yTicks?: number[]
}

/** One facet range-editor entry for a cartesian axis (overall, per row, per
 *  column): the min / max bounds plus optional "Custom breaks". `ticks`
 *  present (even empty) = the checkbox is on. A non-empty list REPLACES the
 *  panel's whole tick layout on that axis — the auto ticks and the X / Y
 *  Ticks section's Custom breaks alike — unlike those breaks, which add to
 *  the auto ticks. Axis values (epoch ms for temporal); values outside the
 *  panel's domain aren't drawn. Empty = checked but nothing typed yet → the
 *  normal tick layout. */
export type AxisRangeOverride = {
	min?: number
	max?: number
	ticks?: number[]
}

/** Small-multiples layout. When a categorical field is mapped to the facet
 * encoding, the chart area splits into a grid of panels — one per unique
 * facet value. Either rows or cols may be `null` to auto-derive from the
 * other; set both to pin the grid exactly. */
export type FacetConfig = {
	rows: number | null
	cols: number | null
	/** Tri-state scale sharing for the x-axis. "all" = one shared x-axis
	 *  across the grid; "perGroup" = one per column (each column's panels
	 *  share x); "none" = every panel its own x. Legacy boolean values
	 *  (true / false) and `undefined` are normalized via migrateShareValue,
	 *  so saved visuals continue to load. */
	shareX?: "none" | "perGroup" | "all" | boolean
	/** Same as shareX for the y-axis: "all" = one shared y; "perGroup" =
	 *  one per row; "none" = every panel its own y. */
	shareY?: "none" | "perGroup" | "all" | boolean
	/** Horizontal whitespace between panel plot rectangles, in pixels.
	 * Measured plot-edge to plot-edge: 0 = neighbouring plots touch,
	 * negative values overlap them (ridgeline use case). Any axis labels,
	 * tick labels or facet labels between two panels render INSIDE this
	 * whitespace, so a gap narrower than them lets them overlap the
	 * neighbour (LAYOUT.md §10). */
	gapX: number
	/** Vertical whitespace between panel plot rectangles, in pixels.
	 * Same semantics as gapX. Facet labels for the row below render in
	 * this whitespace, so this should typically be >= the facet label
	 * height (~20px) to avoid the labels overlapping the row above's
	 * plot. */
	gapY: number
	/** Marks gapX / gapY as plot-edge-to-plot-edge. Before 2026-10-20 they
	 * were measured between whole cells (plot + axis chrome), so 0 still
	 * left the chrome between plots; `measureFacetGapsFromPlotEdges`
	 * (storage/migrations.ts) shifts an unmarked config onto the new
	 * measure once and stamps this, which keeps that step idempotent on
	 * every intake path. Always "plot" in anything written since. */
	gapsFrom?: "plot"
	/** Optional pixel-precise inner-width override for EVERY panel.
	 * When set (positive number), the solver bypasses the
	 * proportional / equal-split distribution and sizes every panel's
	 * `inner.width` to this value. If the total grid demand exceeds
	 * the container width, the canvas grows and the renderer wraps
	 * it in a scroll container. `null`/`undefined` (the default) =
	 * use automatic distribution. Useful for fine-tuning a chart's
	 * exact panel proportions or for matching a print/export
	 * specification. */
	panelWidth?: number | null
	/** Mirror of `panelWidth` for `inner.height`. */
	panelHeight?: number | null
	/** Wrap mode's per-panel axis range overrides, keyed by the facet value
	 * (stringified). Only consulted when neither share-axis flag is on for
	 * that axis. Grid panels live in `gridPanelAxisOverrides`; a joined
	 * `row|col` key left here by a build before that map existed is still
	 * read through `gridPanelAxisOverride` until a save rewrites it. */
	panelAxisOverrides: Record<string, PanelAxisOverride>
	/** Grid mode's per-panel axis range overrides, keyed by the panel's ROW
	 * facet value and then its COLUMN value — two user values kept as two
	 * keys, never joined. The unmapped side of a row-only / col-only grid
	 * keys as `FACET_PANEL_ALL`. Written by the row / column panels'
	 * "range per panel" editor (an unshared continuous axis with 2+ panels
	 * across); read via `gridPanelAxisOverride`. Sparse. */
	gridPanelAxisOverrides?: Record<string, Record<string, PanelAxisOverride>>
	/** Per-row y-axis range overrides. Keyed by the row's facet value
	 *  (stringified). Only consulted when `shareY === "perGroup"` AND the
	 *  y-axis variable is continuous (quantitative or temporal); the UI
	 *  for these overrides is hidden otherwise. The legacy
	 *  `panelAxisOverrides` keyed by individual panel value stays for
	 *  wrap-mode back-compat. */
	rowAxisOverrides?: Record<string, AxisRangeOverride>
	/** Mirror of `rowAxisOverrides` for the x-axis per column. */
	colAxisOverrides?: Record<string, AxisRangeOverride>
	/** Overall y-axis range applied when `shareY === "all"` and y is
	 *  quantitative or temporal. Lets the user pin the shared axis to
	 *  a "pretty" start (e.g. 0) or an upper bound even though d3-nice
	 *  would otherwise pick something larger. Either bound may be
	 *  omitted to keep auto-fit on that side. */
	overallYRange?: AxisRangeOverride
	/** Mirror of `overallYRange` for the x-axis. */
	overallXRange?: AxisRangeOverride
	/** Polar-chart (radar / pie) share modes. Polar plots aren't
	 *  cartesian — the R axis and the angle axis don't have a natural
	 *  row vs col bias, so they each get a 4-way picker:
	 *    "none"   = every panel its own scale
	 *    "perRow" = panels in the same layout row share
	 *    "perCol" = panels in the same layout column share
	 *    "all"    = every panel shares
	 *  These coexist with `shareX` / `shareY`; the renderer reads
	 *  `shareR` for radar's R channel and `shareAngle` for the angle
	 *  channel. Missing → migrate from shareX/shareY (perGroup → perRow
	 *  for R, perCol for angle) so saved visuals upgrade cleanly. */
	shareR?: "none" | "perRow" | "perCol" | "all"
	shareAngle?: "none" | "perRow" | "perCol" | "all"
	/** "Size panels by unit" for polar charts — scales each panel's
	 *  rendered radius proportionally to its R range (radar) or its
	 *  total slice value (pie). Off = every panel has the same
	 *  diameter; on = panels with bigger underlying values render
	 *  bigger. Has no effect outside polar modes. */
	proportionalPanelSizing?: boolean
	/** R-axis range overrides for polar (radar) charts. Mirrors the
	 *  cartesian `overallYRange` / `rowAxisOverrides` / etc. family
	 *  but kept on dedicated fields so switching between cartesian
	 *  and polar modes doesn't cross-pollute settings.
	 *
	 *  Application order (highest priority first):
	 *    - shareR === "all"      → overallRRange
	 *    - shareR === "perRow"   → rowRAxisOverrides[rowKey]
	 *    - shareR === "perCol"   → colRAxisOverrides[colKey]
	 *    - shareR === "none"     → panelRAxisOverrides[panelKey] */
	overallRRange?: { min?: number; max?: number }
	rowRAxisOverrides?: Record<string, { min?: number; max?: number }>
	colRAxisOverrides?: Record<string, { min?: number; max?: number }>
	panelRAxisOverrides?: Record<string, { min?: number; max?: number }>
	/** Per-panel display order keyed by facet value (stringified). Values with
	 * an entry sort ascending by the number; values without fall through in
	 * their natural (data-encounter) order. */
	panelOrder: Record<string, number>
	/** Size each panel proportional to its number of categories on the
	 * non-measure axis. Only meaningful when that axis isn't shared — with
	 * a shared axis every panel sees the same domain so equal sizing is
	 * already the right answer.
	 *
	 * Defaults to `true`. Equal-sized panels with varying category counts
	 * produce a layout bug: the band/point scale puts the first tick at
	 * `(plot_area_height) / (2 * N)` from the plot top, so a panel with 1
	 * category gets a much larger title-to-first-tick gap than a panel
	 * with 6. Proportional sizing makes plot_area_height proportional to
	 * N, which keeps that offset constant across panels. Users can still
	 * disable to force equal-sized panels. */
	proportionalSizing?: boolean
	/** Same idea as `proportionalSizing`, but the weight is each panel's
	 * data range on its quantitative axis instead of its category count.
	 * Useful when panels share a categorical other-axis but each has a
	 * different value range (e.g., panel A's y spans 0–10, panel B's y
	 * spans 0–20 → B renders twice as tall). When BOTH flags are true,
	 * this one wins. Spec §4.5. */
	proportionalSizingByUnit?: boolean
	/** Per-axis sizing modes. Drives panel widths (X) and heights (Y) when
	 *  proportional sizing is on. Migrated from the older global flags
	 *  `proportionalSizing` / `proportionalSizingByUnit`. The legacy flags
	 *  are kept on the type for back-compat with saved visuals; readers
	 *  go through `migrateProportionalSizing` to get the per-axis value. */
	proportionalSizingX?: "off" | "categoryCount" | "unit"
	proportionalSizingY?: "off" | "categoryCount" | "unit"
	/** Grid mode (both facetRow AND facetCol mapped): drop cross-product
	 *  cells with no data and compact the survivors. Layout adapts to how
	 *  evenly the surviving panels distribute — see resolveFacetPanels'
	 *  compactNonEmptyGrid. Default off; wrap / row-only / col-only modes
	 *  ignore it (their domains are data-derived, so no cell is ever
	 *  empty). */
	hideEmptyPanels?: boolean
}
export const DEFAULT_FACET_CONFIG: FacetConfig = {
	rows: null,
	cols: null,
	shareX: "all",
	shareY: "all",
	gapX: 60,
	gapY: 60,
	gapsFrom: "plot",
	panelWidth: null,
	panelHeight: null,
	panelAxisOverrides: {},
	rowAxisOverrides: {},
	colAxisOverrides: {},
	overallYRange: {},
	overallXRange: {},
	proportionalPanelSizing: false,
	panelOrder: {},
	proportionalSizing: true,
	proportionalSizingByUnit: false,
	proportionalSizingX: "categoryCount",
	proportionalSizingY: "categoryCount",
	hideEmptyPanels: false,
}

/** Grid mode's per-panel axis bounds for the panel at (`rowValue`,
 *  `colValue`): its `gridPanelAxisOverrides` entry, else the flat
 *  `panelAxisOverrides` entry under the joined key grid panels were keyed by
 *  before the nested map existed — what a draft restored from before the
 *  change still holds until its next save rewrites it
 *  (`lib/savedKeyStructure.ts`). Wrap mode reads `panelAxisOverrides`
 *  directly, keyed by the facet value. */
export const gridPanelAxisOverride = (
	facet: Pick<FacetConfig, "gridPanelAxisOverrides" | "panelAxisOverrides">,
	rowValue: string | null | undefined,
	colValue: string | null | undefined
): PanelAxisOverride | undefined =>
	rowValue == null || colValue == null
		? undefined
		: (facet.gridPanelAxisOverrides?.[rowValue]?.[colValue] ??
			facet.panelAxisOverrides?.[`${rowValue}|${colValue}`])

/** Normalize a possibly-legacy share value to the canonical tri-state.
 *  Saved visuals predating Phase 2 carry `shareX` / `shareY` as
 *  `boolean | undefined`; new code reads tri-state strings. This
 *  function is the single source of truth for that mapping.
 *
 *  - `true` → "all"  (legacy "shared")
 *  - `false` → "none" (legacy "unshared")
 *  - `undefined` → "all" (the default; both axes shared)
 *    the bundled flag): true → "all", false → "none"
 *  - any tri-state string → passes through verbatim */
export const migrateShareValue = (
	value: "none" | "perGroup" | "all" | boolean | undefined,
): "none" | "perGroup" | "all" => {
	if (value === true) return "all"
	if (value === false) return "none"
	if (value === undefined) return "all"
	return value
}

/** Normalize a polar share value, falling back to the cartesian
 *  shareX / shareY value when the polar-specific field is unset.
 *  `mappedAxis = "R"` reads from shareY (R is the row-axis in
 *  facetAxisMapping); `"angle"` reads from shareX (angle is the
 *  col-axis). The cartesian "perGroup" semantics translate to
 *  "perRow" for R and "perCol" for angle — matching what the
 *  cartesian share-axis picker UI used to mean for these channels. */
export const migratePolarShareValue = (
	polarValue: "none" | "perRow" | "perCol" | "all" | undefined,
	cartesianValue: "none" | "perGroup" | "all" | boolean | undefined,
	mappedAxis: "R" | "angle",
): "none" | "perRow" | "perCol" | "all" => {
	if (polarValue !== undefined) return polarValue
	const v = migrateShareValue(cartesianValue)
	if (v === "perGroup") return mappedAxis === "R" ? "perRow" : "perCol"
	return v
}

/** Resolve a per-axis proportional-sizing value from the (possibly
 *  legacy) global flags. Read by PlotCanvas when computing xWeight /
 *  yWeight per panel, and by the row / col facet option panels. */
export const migrateProportionalSizing = (
	perAxis: "off" | "categoryCount" | "unit" | undefined,
	legacyOn: boolean | undefined,
	legacyByUnit: boolean | undefined,
): "off" | "categoryCount" | "unit" => {
	if (perAxis !== undefined) return perAxis
	if (legacyOn === false) return "off"
	if (legacyByUnit === true) return "unit"
	return "categoryCount" // legacyOn === true or unset; the historical default
}

/** Whether "Size row heights by …" can change anything for this grid shape +
 *  share mode. Panels in a shared group have the same range, so:
 *  - shareY = "all"      → every panel identical → no-op.
 *  - shareY = "perGroup" → rows can differ (needs a 2D grid for per-row
 *    sharing to mean anything).
 *  - shareY = "none"     → every panel sizes by its own range, as soon as
 *    there are 2+ panels. Panels in the same row can then differ: the
 *    row takes its tallest panel's height and the solver draws the rest
 *    shorter inside their cells, bottom-aligned (LAYOUT.md §6).
 *
 *  Shared by FacetOptionsPanel / FacetAxisOptionsPanel (whether to SHOW
 *  the sizing toggle / panel-dim inputs) and solverSpec (whether sizing
 *  WINS over an explicit panelHeight at render time). The two must stay
 *  in lockstep: when the UI hides the sizing toggle as a no-op and offers
 *  the pixel input instead, the runtime must honor that pixel value
 *  rather than treating the inert sizing flag as active. */
export const rowSizingMeaningful = (
	rows: number,
	cols: number,
	shareY: "none" | "perGroup" | "all",
): boolean =>
	shareY === "none"
		? rows * cols >= 2
		: shareY === "perGroup" && rows >= 2 && cols >= 2

/** Column-axis counterpart of `rowSizingMeaningful` — same lockstep contract. */
export const colSizingMeaningful = (
	rows: number,
	cols: number,
	shareX: "none" | "perGroup" | "all",
): boolean => rowSizingMeaningful(cols, rows, shareX)

/** What an interval draws. "band" only ever comes from Connection being
 * mapped (a band along each line); it is never stored. */
export type IntervalDrawAs =
	| "band"
	| "errorBars"
	| "box"
	| "bars"
	| "segment"
	| "ticks"
/** The Draw-as picks a visual can store (`IntervalConfig.drawAs`). */
export type StoredIntervalDrawAs = Exclude<IntervalDrawAs, "band">

/** One "Two variables…" interval: a span from one variable's value to
 * another's, on the measure axis. Stored in the order given, never sorted
 * (Segment and Ticks read From → To). A side not picked yet is null; the
 * pair draws nothing until both are set. */
export type IntervalPair = {
	/** Variable whose value the interval starts at. null = not picked yet. */
	from: string | null
	/** Variable whose value the interval ends at. null = not picked yet. */
	to: string | null
	/** Reserved for per-axis intervals. Absent = the chart's measure axis.
	 * Nothing writes it yet, and an entry naming the other axis draws
	 * nothing. */
	axis?: "x" | "y"
}

/** The Interval row's "Two variables…" intervals and its Draw-as pick, and
 * the Interval line's own cap and dash options. The row's single ±
 * variable (Y ± V) is the `interval` encoding instead; the two are
 * exclusive, so `pairs` is empty while that variable is mapped. */
export type IntervalConfig = {
	/** Ordered From / To pairs, at most 3 (`MAX_INTERVALS`). The first is the
	 * box, the inner band, the thick error bar or the open–close ticks.
	 * Empty or absent = no pairs. The single ± variable is
	 * `encodings.interval`. */
	pairs?: IntervalPair[]
	/** How the intervals draw when no Connection is mapped: "errorBars",
	 * "box", "bars", "segment" or "ticks". Absent = auto (error bars when
	 * both positions are mapped, else bars). Ignored with Connection
	 * mapped (always a band) and while the pick doesn't fit the intervals
	 * (Segment needs a pair, Ticks two), which then draw as on auto. */
	drawAs?: StoredIntervalDrawAs
	/** The Interval line's end caps (the Interval panel's Line cap; absent =
	 * "round"), its own — not Length's or Connection's. "square" ends each
	 * stroke flush at its end point (SVG butt), dash ends included. Read only
	 * where the Interval line has free ends: error bars (each cap's tips, a
	 * thick bar's ends) and ticks (the high–low line's ends, each tick's
	 * outer end) — `intervalLineCapShown`. A Segment's line ends under its
	 * end points and stays round; a box's and a bar's strokes end flush, as
	 * they always drew. */
	lineCap?: "round" | "square"
	/** "Fill dash gaps" for the Interval line's dash: true paints the gaps
	 * between dashes with a solid underlay in the gap color; absent = off
	 * (the gaps stay empty, as the interval dashes always drew). A dashed
	 * interval stroke then reads as one connected two-color line, as a
	 * connecting line's does (`connection.dashGapFill`). Read only while a
	 * dash draws. */
	dashGapFill?: boolean
	/** The Interval line's gap color with no Color variable (one line color,
	 * one swatch), like `connection.dashGapColor`. Absent = the pattern ink
	 * paired with the line's color. */
	dashGapColor?: string | null
	/** Per-Color-category gap colors for the Interval line, keyed by the
	 * Color variable's value, like `connection.dashAlternateColors`. */
	dashAlternateColors?: Record<string, string>
	/** "Apply pattern to range" for the Interval line's dash (absent = off):
	 * only the interval marks whose POSITION on the category axis (not the
	 * value axis) falls within [min, max] take the dash; the rest draw solid.
	 * Raw axis values (numbers, dates, or category names); blank =
	 * unbounded; From > To swaps. Read only while the dash varies by nothing
	 * (one dash for every mark): a variable says where each dash applies.
	 * The per-mark form of the connecting line's `connection.dashRange`. */
	dashRange?: DashRangeConfig
}

/** Most intervals one chart draws ("+ Add interval" stops here). */
export const MAX_INTERVALS = 3

// Defaults for when no field is mapped to an encoding.
// These replace hardcoded constants in ScatterPlot.tsx so users can customize
// the base aesthetics of all marks (e.g. "all points are pink stars at radius 8").
export const DEFAULT_FILL = "#d1d5db"
export const DEFAULT_RADIUS = 4
export const DEFAULT_OPACITY = 0.85
export const DEFAULT_SHAPE = 0
export const DEFAULT_ANGLE = 0
/** Configuration for the `text` encoding — labels rendered next to (scatter)
 * or inside (bars / pies / tiles) marks. The user can pin a single color or
 * supply a per-category palette overriding it; the palette is independent
 * from `hue` so e.g. light-fill bars can carry darker text. */
export type TextConfig = {
	/** Single fallback color when neither a palette nor a per-category
	 * override applies. */
	color: string
	/** Per-category color overrides, keyed by stringified category value.
	 * Always wins when set, regardless of palette / fallback. */
	colorOverrides: Record<string, string>
	/** Optional palette assigned to the text channel — independent from
	 * the hue palette so e.g. light-fill bars can carry darker text via
	 * a paired darker palette. When null/empty, text falls back to the
	 * single `color` fallback. */
	palette: string[]
	fontFamily: string
	fontSize: number // px
	fontWeight: number
	/** Number of fractional digits when the text value is numeric. `null`
	 * leaves numbers as the raw string from the row. */
	decimals: number | null
}

export const DEFAULT_TEXT_CONFIG: TextConfig = {
	color: "#111827",
	colorOverrides: {},
	palette: [],
	fontFamily: "system-ui, sans-serif",
	fontSize: 11,
	fontWeight: 500,
	decimals: null,
}

export type ChannelConfigs = Partial<{
	x: AxisConfig
	y: AxisConfig
	r: AxisConfig
	area: AreaConfig
	hue: HueConfig
	/** Stash of the last quantitative `hue` config, saved when the hue
	 * encoding switches to a categorical/derived source (the live quant
	 * config is dropped then so the renderer can't confuse the two kinds).
	 * Restored — instead of re-seeding from the theme — when hue goes
	 * quantitative again, so a picked gradient survives an encoding
	 * round-trip. Never read while `hue` itself is quantitative. */
	hueQuantStash: Extract<HueConfig, { kind: "quantitative" }>
	/** Mirror stash for the categorical `hue` config, saved when a
	 * quantitative field replaces it — per-value color overrides survive a
	 * round-trip through a gradient the same way. */
	hueCategoricalStash: Extract<HueConfig, { kind: "categorical" }>
	/** Color scale that drives mark *outline* (stroke) color, mapped to its
	 * own field via the `outlineHue` encoding. Reuses the `HueConfig` shape
	 * (categorical palette or quantitative gradient). Independent of `hue`,
	 * which drives fill. When unmapped, outlines fall back to
	 * `shape.outlineColor` (the universal per-chart stroke color). */
	outlineHue: HueConfig
	saturation: SaturationConfig
	brightness: BrightnessConfig
	opacity: OpacityConfig
	shape: ShapeConfig
	pattern: PatternConfig
	length: LengthConfig
	angle: AngleConfig
	connection: ConnectionConfig
	/** The Interval row's From / To pairs ("Two variables…") and its
	 * Draw-as pick, and the Interval line's cap, dash-gap fill and dash
	 * range. The single ± variable is the `interval` encoding, not stored
	 * here. Absent = no pairs, Draw as on auto, round caps, no gap fill, no
	 * range. */
	interval: IntervalConfig
	facet: FacetConfig
	text: TextConfig
	/** Hexbin binning (not a channel — chart-level, but configured from the
	 * Color panel since the hue mapping is what enables hexbin mode). */
	hexbin: HexbinConfig
	// Defaults for when no field is mapped
	/** The marks' fill color when no variable is on Color (`hue`): the
	 * Color menu's one color for the points, bars, slices or cells. An area
	 * chart left on it fills with the theme's paler fill color instead (drawn,
	 * not stored), and its line keeps this one. */
	defaultFill: string // DEFAULT_FILL
	/** Conditional FILL color rules (Color → Fill → "+ Add color rule").
	 * An implicit rule (`> 0`) tests the Color variable's value for the
	 * mark; a `{Variable}` rule tests that variable in the mark's rows —
	 * the only form that can fire while no Color variable is mapped. The
	 * first matching rule's color replaces the palette / gradient color
	 * (or `defaultFill`) BEFORE saturation / brightness modulation; the
	 * Shape panel's per-category `fillOverrides` still win on top. Mirrors
	 * `ShapeConfig.outlineColorRules` and `ColorSlotConfig.colorRules`. */
	fillColorRules?: TextColorRule[]
	/** Point size: the radius (px) of every point when no variable is on
	 * Size (`area`). The Size menu's size box. */
	defaultRadius: number // DEFAULT_RADIUS
	/** The marks' fill opacity, 0 to 1, when no variable is on Opacity. One
	 * part's own opacity is in `opacitySlots`. */
	defaultOpacity: number // DEFAULT_OPACITY (the Fill / overall opacity)
	defaultShape: number // DEFAULT_SHAPE (palette index)
	// Anchored levels (see SaturationConfig): null = channel off, 0.5 = the
	// palette color untouched, which is the same thing by a different route.
	defaultSaturation: number | null // null = no modulation
	defaultBrightness: number | null // null = no modulation
	defaultPattern: number | null // null = no pattern
	/** Ink for `defaultPattern`. `null` (the default) = the palette-paired
	 * ink for the color under the tile (the mark's fill, or the Pattern
	 * panel's Background override), else the theme's `patternInkColor`;
	 * a hex is an explicit pick. See `resolveDefaultPatternInk`. */
	defaultPatternInk: string | null
	defaultAngle: number // degrees
	defaultLength: number | null // null = shape mode, number = line px
	// Palette settings (resolved from theme at visualization creation)
	categoricalPaletteId: string // ID of the SavedCategoricalPalette
	categoricalPalette: string[] // resolved color array (for rendering)
	/** Per-color pattern-ink override paired with `categoricalPalette`. Same
	 * length when present; entries may be `null` to fall back to the global
	 * `patternInkColor`. Resolved from the source `SavedCategoricalPalette` at
	 * theme-snapshot time. */
	categoricalPalettePatternInks: Array<string | null>
	/** Ordinal palette settings. Used when the hue field's effective type
	 *  is `ordinal`. Mirrors the categorical fields but pulled from the
	 *  theme's `ordinalPalettes` list so themes can supply sequential
	 *  (light → dark) palettes that read as ordered. */
	ordinalPaletteId?: string
	ordinalPalette?: string[]
	ordinalPalettePatternInks?: Array<string | null>
	/** Outline-color palette selection for the `outlineHue` channel, kept
	 *  independent of the fill-hue palette (`categoricalPalette` /
	 *  `ordinalPalette`) so picking an outline palette never disturbs the
	 *  fill. Unset → outline falls back to the fill palette, preserving the
	 *  behavior of visuals saved before outline had its own picker. */
	outlineCategoricalPaletteId?: string
	outlineCategoricalPalette?: string[]
	outlineOrdinalPaletteId?: string
	outlineOrdinalPalette?: string[]
	defaultGradientId: string // preset name like "viridis", or ID of saved gradient
	defaultGradientColors: { low: string; mid?: string; high: string } | null // resolved
	patternInkColor: string // default pattern ink
	/** The chart's background (Aesthetics → Chart background): absent =
	 * "Theme default" (the theme's color and opacity, followed LIVE); an
	 * object = "Custom", this chart's color and opacity (0 = transparent:
	 * the host page / iframe shows through). Read through
	 * `resolveChartBackground`. */
	background: BackgroundFill
	/** Global chart-canvas behavior when natural content would exceed the
	 * available container:
	 *   "fit" (default): canvas matches container; panels / inner rects
	 *     shrink to fit, no scrollbar. Best for dashboards and fixed embeds.
	 *   "scroll": preserve minimum per-panel size and per-category spacing.
	 *     The chart canvas grows beyond the container and a scrollbar
	 *     appears. Best when you have many facets, long categorical axes,
	 *     or need legible labels at the cost of scrolling.
	 *
	 * Applies to BOTH faceted and single-panel charts. For single-panel
	 * charts with many categorical ticks (e.g., bars-y with 50 activities),
	 * scroll mode lets each tick keep ~20px of space; fit mode squishes
	 * them into the container regardless of count. */
	scrollMode: "fit" | "scroll"
	/** Paint (z-) order for overlapping point marks — scatter, dot map,
	 * bubble map. `null`/absent = the renderer's default: dataset row order
	 * for scatter (later rows draw on top), largest-circle-first for the geo
	 * maps (small bubbles stay visible). When set, marks stable-sort by the
	 * field before painting — ascending puts the highest values on top,
	 * descending the lowest. Paint time ONLY: connection lines, scales, and
	 * aggregations still see dataset order. */
	drawOrder?: DrawOrderConfig | null
	/** Aesthetics → Draw order → "Draw axes behind marks". Default (absent /
	 * false): gridlines paint under the marks and the spine + ticks + tick
	 * labels + axis title paint OVER them, so a bar or point crossing the
	 * axis never hides it. True: the whole axis (both layers) paints under
	 * the marks, so marks that cross the axis cover its spine and text.
	 * Sparse — no migration; absent reads as false. */
	axesBehindMarks?: boolean
	/** Aesthetics → Aspect ratio (see AspectRatioConfig). Absent = off. */
	aspectRatio: AspectRatioConfig
	/** Aesthetics → Canvas size (see CanvasSizeConfig). Absent = off:
	 * the chart fills the editor viewport as before. */
	canvasSize: CanvasSizeConfig
	/** Aesthetics → Chart background → panel border (see PanelBorderConfig).
	 * Absent = off. */
	panelBorder: PanelBorderConfig
	/** One color per PART of the marks (a line, a stem, a violin's fill, a
	 * regression band; the Color menu lists each by name). A part with no
	 * entry is on Auto. In a settings patch, name only the part to change;
	 * `null` for a part puts it back on Auto.
	 *
	 * (The setting catalog keeps the first 300 characters: the sentences
	 * above.) The marks' fill is `hue` and their own outline `outlineHue`.
	 * Auto draws what the part's menu says it follows: the Color variable's
	 * colors, the theme's fill palette for a body, else the theme's color for
	 * the part; a chart saved before parts had colors of their own reads its
	 * older per-feature field (`histogram.rugColor`). */
	colorSlots: ColorSlots
	/** The opacity of one part of the marks, by part (the Opacity menu); the
	 * marks' own outline is `border`, and their fill reuses the overall
	 * `opacity` encoding. Sparse: a part with no entry draws at its default
	 * level. In a settings patch, `null` for a part removes its entry. */
	opacitySlots: OpacitySlots
	/** The saturation of one part of the marks, by part (the Saturation
	 * menu); the fill reuses the `saturation` encoding. Sparse: a part with
	 * no entry isn't shaded. In a settings patch, `null` for a part removes
	 * its entry. */
	saturationSlots: ModulationSlots
	/** Brightness counterpart of `saturationSlots`. */
	brightnessSlots: ModulationSlots
}>

export const EMPTY_CHANNEL_CONFIGS: ChannelConfigs = {}

/** Settings that control how the Data Labels layer draws on top of the
 * main visualization. The layer's encodings (which fields drive x, y,
 * hue, size, text) live in their own `DataLabelsEncodings`; this object
 * holds appearance + offsets + per-channel scale knobs. */
/** One label of a multi-variable Data Labels mapping
 *  (`DataLabelsConfig.composedLabels`): `template` arranges `{Field}`
 *  tokens of the checked variables with literal text — `{A}` for one
 *  variable on its own, `{A} ({B})` for a combination. The `id` keys the
 *  label in every per-label map (`fieldColors`, `fieldColorRules`,
 *  `fieldSizes`, `fieldFonts`, `fieldBackgrounds`, `fieldAlignments`,
 *  `fieldOffsets`, `fieldBarPlacements`, `fieldPolarPlacements`, `fieldLayouts`,
 *  `fieldLabelPoints`), which is where its own sections in the sidebar
 *  read and write. The default labels use the variable's NAME as the id,
 *  so a per-variable entry saved before composed labels keys its label. */
export type ComposedLabel = { id: string; template: string }

/** One variable's own text layout (`DataLabelsConfig.fieldLayouts`): a
 *  sparse set of the layer-wide `textAngle` / `wrapText` / `wrapMaxChars` /
 *  `avoidOverlaps`. */
export type FieldLabelLayout = {
	textAngle?: number
	wrapText?: boolean
	wrapMaxChars?: number
	avoidOverlaps?: boolean
}

/** One variable's own bar placement (`DataLabelsConfig.fieldBarPlacements`):
 *  a sparse pair of the layer-wide `barLabelPosition` / `barLabelSide`. */
export type FieldBarPlacement = {
	position?: NonNullable<DataLabelsConfig["barLabelPosition"]>
	side?: NonNullable<DataLabelsConfig["barLabelSide"]>
}

/** A data label's horizontal alignment. Left / center / right are screen
 *  directions; "outward" is for the polar charts (pies, sunburst rings):
 *  the text hangs away from the figure's center — left-aligned on the
 *  right side, right-aligned on the left, centered near straight up /
 *  down (`lib/polarLabelAlignment.ts`). The renderer that knows the
 *  center works out each label's side (`DataLabelAnchor.outwardAlign`);
 *  elsewhere it reads as centered. */
export type DataLabelAlignment = "left" | "center" | "right" | "outward"

/** One variable's own pie placement (`DataLabelsConfig.fieldPolarPlacements`):
 *  a sparse pair of the layer-wide `polarLabelAngle` (degrees) /
 *  `polarLabelRadius` (percent of the pie radius). */
export type FieldPolarPlacement = {
	angle?: number
	radius?: number
}

/** Which layer of a bar + marks combo (§3.3) a label annotates
 *  (`DataLabelsConfig.fieldLayers`): the bars (anchored per slice, with the
 *  bar placements) or the marks (one label per row at the point, ranked
 *  per connection series like a line chart's). */
export type DataLabelLayer = "bars" | "marks"

export type DataLabelsConfig = {
	/** Fallback color used when no `hue` field is mapped (or no palette
	 * resolves). */
	color: string
	/** Per-category color overrides keyed by stringified value of the hue
	 * field. Wins over the hue scale and the fallback. */
	colorOverrides: Record<string, string>
	/** Saved-palette id (from `theme.categoricalPalettes`) used to color
	 * labels by the hue field's category index. `null` means the user hasn't
	 * picked a labels-specific palette — the layer inherits the CHART's
	 * palette so labels match the marks without extra setup. The sentinel
	 * `DATA_LABELS_SINGLE_COLOR_ID` means the user explicitly chose "None
	 * (single color)" — labels ignore palettes and use the single `color`
	 * value. Only consulted when the hue field's effective type is
	 * categorical/ordinal. */
	paletteId: string | null
	/** Resolved palette colors — duplicated from `theme.categoricalPalettes`
	 * at the moment the user picks a palette so the renderer doesn't have
	 * to reach into the theme atom on every frame. Empty when no palette
	 * is selected. */
	palette: string[]
	/** Quantitative gradient id used when the hue field's effective type
	 * is quantitative/temporal. Either a d3 preset name (`"viridis"`,
	 * `"plasma"`, …) or a saved-gradient id from
	 * `theme.linearGradients` / `theme.divergingGradients`. `null` means
	 * no gradient — labels fall back to the single `color` value. */
	gradientId: string | null
	/** Resolved low/mid/high colors when `gradientId` points at a saved
	 * linear / diverging gradient. `null` when the id is a preset (those
	 * resolve via the d3 interpolator at render time). */
	gradientColors: { low: string; mid: string | null; high: string } | null
	/** Font family for labels. Defaults to the theme's text font. */
	fontFamily: string
	/** Default font weight applied to every label (when no per-channel
	 * override applies). */
	fontWeight: number
	/** Italic label text. Optional so saved visuals from before the style
	 * controls load with it off — matching their previous look. */
	italic?: boolean
	/** Underlined label text. Optional for the same back-compat reason. */
	underline?: boolean
	/** Default font size in px (used when no `size` field is mapped). */
	fontSize: number
	/** Min/max font size when a `size` field is mapped — the field's
	 * numeric range scales linearly across this px range. */
	sizeMin: number
	sizeMax: number
	/** Pixel offset added to each label's x position after the chart
	 * scale lookup. Lets the user nudge labels relative to a bar end or
	 * a point — e.g. +12 to push them past the right edge of bars. */
	xOffset: number
	/** Pixel offset added to each label's y position. */
	yOffset: number
	/** When the text field is numeric, render with this many fractional
	 * digits. `null` leaves the raw value as-is. In multi-field mode this is
	 * the fallback for any selected field without its own `fieldFormats`
	 * entry. */
	decimals: number | null
	/** Multi-field mode only (`DataLabelsEncodings.value.multiField`): the
	 * arrangement of the selected fields, as a string with `{Field}` tokens —
	 * e.g. `"{Region} ({Share})"`. Any literal text between tokens is kept
	 * verbatim; a token whose name isn't a selected field is left as-is.
	 * Empty / unset = join the selected fields (in check order) with ", ". */
	labelTemplate?: string
	/** Multi-field mode only: whether the selected variables COMBINE into
	 * one label per anchor (the default — arranged by `labelTemplate` and
	 * the per-population templates) or each variable renders as its OWN
	 * label at the anchor (`false`). Separate labels sit on the same anchor
	 * until positioned apart (overlap avoidance, position rules); each one
	 * is one variable's text alone, so the templates don't apply and the
	 * panel hides the Label text boxes. Unset = combined. */
	combineVariables?: boolean
	/** Multi-field mode: THE labels — one entry per text box under Value →
	 * Compose labels, each its own label at every anchor its "Which labels"
	 * names, composed with its template and keyed by its id in every
	 * per-label map (see `ComposedLabel`). The field checklist only decides
	 * which variables the templates may name. Absent (a visual saved before
	 * composed labels) the list derives from the legacy `combineVariables` /
	 * `labelTemplate` / per-field "Which labels" state
	 * (`normalizeComposedLabels`); the panel persists it on the first edit.
	 * An empty list renders no labels. */
	composedLabels?: ComposedLabel[]
	/** Multi-field mode only: per-field number format, keyed by field name.
	 * Each value is a d3-format spec (the same specs the axes use, via
	 * `buildTickFormatter`) — e.g. `".1%"` → `32.0%`, `"$,.0f"` → `$1,200`.
	 * A field with no entry falls back to `decimals`. */
	fieldFormats?: Record<string, string>
	/** Multi-field mode only: TEXT COLOR per composed label, keyed by the
	 * label's id — one color slot per label, mirroring the mark color slots
	 * (fill / outline / line). Each is a `ColorSlotConfig`: single color
	 * (`field: null`), or vary-by a field via palette / gradient — so a
	 * category can be tinted to match its line while a delta varies by value.
	 * No entry → that label uses the layer's normal color chain.
	 *
	 * A label whose Color section is SPLIT (`pieceSplits[id].color`) colours
	 * each variable inside it through `pieces[id][field].color`, laid over
	 * the label's own slot. */
	fieldColors?: Record<string, ColorSlotConfig>
	/** Multi-field mode only: per-field TEXT COLOR RULES, keyed by field
	 * name — the same conditional rules as `textColorRules`, but evaluated
	 * against THAT variable's own value (the base rules compare against the
	 * label's primary value). A matching rule wins over the variable's color
	 * slot; the slot's color is the "else". No entry → no per-variable rules. */
	fieldColorRules?: Record<string, TextColorRule[]>
	/** Multi-field mode only: which sections of a composed label are styled
	 * PER VARIABLE ("Split into individual variables"), keyed by the label's
	 * id. Unset / false = the label styles as one — every piece takes the
	 * label's own color / size / text properties. True for a section = that
	 * section's controls expand to one block per variable in the label, and
	 * the renderer resolves that section per piece through
	 * `pieces[id][field]`. Only labels naming two or more variables offer
	 * it (one variable is already the whole label). */
	pieceSplits?: Record<string, LabelPieceSplits>
	/** Multi-field mode only: font SIZE in POINTS per composed label, keyed
	 * by the label's id — so one label can render larger than another. A
	 * label with no entry takes `fontSize` (or the mapped Size scale when a
	 * size source is mapped). A SPLIT Size section (`pieceSplits[id].size`)
	 * sizes each variable through `pieces[id][field].size`, so a value can
	 * outsize the category beside it inside one label. */
	fieldSizes?: Record<string, number>
	/** Multi-field mode only: text properties (family / weight / italic /
	 * underline) per composed label, keyed by the label's id. Every key left
	 * unset inherits the layer-wide value, so a sparse `{ fontWeight: 700 }`
	 * bolds one label and changes nothing else. A SPLIT Text properties
	 * section (`pieceSplits[id].text`) styles each variable through
	 * `pieces[id][field].font`, laid over the label's own — the recipe for a
	 * bold series name beside an unbolded value. */
	fieldFonts?: Record<string, LabelFontOverrides>
	/** Multi-field mode only: the per-VARIABLE styling of split sections,
	 * keyed by the composed label's id and then the variable's name — two
	 * user strings kept as two keys, never joined into one (a joined key
	 * needs a separator no name can contain, which means a control
	 * character in saved content). Each entry's `color` / `colorRules` /
	 * `size` / `font` applies only while that section of the label is split
	 * (`pieceSplits[id]`) and lays over the label's own `fieldColors` /
	 * `fieldColorRules` / `fieldSizes` / `fieldFonts` entry. Read and
	 * written through `labelEntry` / `withLabelEntry`
	 * (`lib/dataLabelsSelection.ts`), which route a piece key there and a
	 * label key to the per-label maps. Sparse. */
	pieces?: Record<string, Record<string, LabelPieceStyle>>
	/** Multi-field mode only: per-field text background, keyed by field
	 * name. `textBackground` null / unset follows the layer-wide toggle;
	 * `true` / `false` show / hide a background behind THAT variable's text
	 * regardless of it. The color / radius / padding keys apply when the
	 * variable's background shows and fall back to the layer-wide values
	 * when unset. Adjacent variables with identical backgrounds share one
	 * rect; differing ones get their own. */
	fieldBackgrounds?: Record<string, LabelBackgroundOverrides>
	/** Separate-variables mode only (`combineVariables === false`, where
	 * each variable is its own label): per-variable horizontal alignment,
	 * keyed by field name. Unset → the layer-wide `alignment`. */
	fieldAlignments?: Record<string, DataLabelAlignment>
	/** Separate-variables mode only: per-variable X / Y pixel nudges, keyed
	 * by field name — the variable's own base offsets (a matching position
	 * rule still replaces them). Unset keys → the layer-wide offsets. */
	fieldOffsets?: Record<string, { xOffset?: number; yOffset?: number }>
	/** Labels of their own (separate variables, combinations): each key's
	 * OWN conditional position rules — the per-label sibling of
	 * `positionRules`, which stays with the arranged label. A standalone
	 * variable's rules compare against ITS value in the row (the same
	 * convention `fieldColorRules` follows); a combination's compare
	 * against the layer's backing value, since a combination arranges
	 * several. A match replaces that label's effective offsets
	 * (`fieldOffsets[key]`, else the layer's). */
	fieldPositionRules?: Record<string, LabelPositionRule[]>
	/** Where labels sit along the measure axis on a bar chart (each slice)
	 * or on a point / line chart whose intervals draw (each label's own
	 * interval end, `lib/intervalLabels.ts`).
	 *  - `"center"` (default): the slice's midpoint; on intervals, the value
	 *     the label shows (the middle of the values, when it shows several).
	 *  - `"inside-base"`: just inside the bar near the zero baseline /
	 *     stack-bottom for stacked bars (bars only; on intervals it reads as
	 *     `"center"`).
	 *  - `"inside-end"`: just inside the bar near the top / stack-top; on
	 *     intervals, just inside its end, toward the other end.
	 *  - `"outside-end"`: just outside the bar past the top of the slice; on
	 *     intervals, past its end, away from the other end of its own
	 *     interval in each row. The label hangs clear of the end: its near
	 *     edge, not its middle, sits the pad past it.
	 * Has no effect on other scatter / pie / tile charts (they have no
	 * "measure axis end" to refer to); areas have their own
	 * `areaLabelPosition` because their default differs. */
	barLabelPosition?: "center" | "inside-base" | "inside-end" | "outside-end"
	/** Which side of the mark labels sit on, ACROSS the category axis (bars,
	 * and labels on a chart's intervals — beside the error bar, box, bar,
	 * ticks or dot). Sparse — absent = `"center"`.
	 *  - `"center"` (default): on the mark's category center.
	 *  - `"before"`: just past the mark's leading edge — LEFT of a vertical
	 *     bar, ABOVE a horizontal one.
	 *  - `"after"`: just past its trailing edge — RIGHT of a vertical bar,
	 *     BELOW a horizontal one.
	 * Beside a bar the anchor is the bar's EDGE (plus the
	 * `BAR_LABEL_EDGE_PAD_PX` pad), not its center, so the Adjust-position
	 * nudges measure from the edge: a label set beside a bar keeps its
	 * distance when the figure narrows and the bar with it (nudging from the
	 * center, the label slid back over the bar as the bar thinned). On
	 * vertical bars the side also fixes the text alignment — the block hangs
	 * away from the bar — so the Alignment control hides; on horizontal bars
	 * it fixes the block's vertical edge (`vAlign`) and Alignment stays the
	 * user's (unless the label sits outside the end, which fixes it). */
	barLabelSide?: "center" | "before" | "after"
	/** Separate-variables mode only (`combineVariables === false`, where
	 * each variable is its own label on a bar or an interval chart):
	 * per-label placement, keyed by the label's key — each label's own
	 * measure-axis position and / or side, so e.g. the category name sits
	 * beside the bar while the value stays centered inside it, or an error
	 * bar's low bound sits below it and its high bound above. Unset keys
	 * inherit the layer-wide `barLabelPosition` / `barLabelSide`. */
	fieldBarPlacements?: Record<string, FieldBarPlacement>
	/** Separate-variables mode only, on a pie: per-variable polar placement,
	 * keyed by field name — each variable's own angular nudge and / or
	 * radius, so e.g. the category name sits at the rim while the value
	 * sits inside the wedge. Unset keys inherit the layer-wide
	 * `polarLabelAngle` / `polarLabelRadius`. The radius is the only way to
	 * tell variables apart around a pie: a pixel nudge pushes a top wedge's
	 * label outward and a bottom wedge's inward. */
	fieldPolarPlacements?: Record<string, FieldPolarPlacement>
	/** Separate-variables mode only: per-variable text layout, keyed by
	 * field name — the variable's own angle, wrapping, and overlap
	 * avoidance. Unset keys inherit the layer-wide values. Overlap
	 * avoidance is per variable in that mode: the labels of variables with
	 * it on avoid EACH OTHER; a variable with it off never moves. */
	fieldLayouts?: Record<string, FieldLabelLayout>
	/** Bar + marks combos only: which layer each label annotates, keyed by
	 * label key (a composed label's id; the single-field label keys by its
	 * value field). Sparse — a label with no entry follows the variables it
	 * shows: one naming the marks' own variables (the position variable
	 * drawn as marks, the Connection field, the Line / Point-fill slot
	 * fields) goes on the marks, anything else on the bars
	 * (`dataLabelLayerFor`, `lib/comboOverlay.ts`). A label on the marks
	 * ignores the bar placements. */
	fieldLayers?: Record<string, DataLabelLayer>
	/** Where labels sit along an area layer's measure axis, when the chart is
	 * an area chart. The layer runs from its base (the zero baseline, or the
	 * cumulative bottom of a stacked layer) to its top edge (the line).
	 *  - `"edge"` (default): ON the layer's top edge — where the line is.
	 *     Saved visuals from before the control keep this placement.
	 *  - `"center"`: halfway between base and top ("middle of the stack").
	 *  - `"inside-base"`: just inside the layer above its base.
	 *  - `"inside-end"`: just inside the layer below its top edge.
	 *  - `"outside-end"`: just outside the layer past its top edge.
	 * Same four placements as `barLabelPosition`, plus the edge. */
	areaLabelPosition?:
		| "edge"
		| "center"
		| "inside-base"
		| "inside-end"
		| "outside-end"
	/** When true, only the LAST label per series is rendered — useful for
	 * directly labeling line charts and stacked bar charts at their end so
	 * the legend can be turned off. "Series" is the value of the hue field
	 * (anchor-based renderers) or the connection field (scatter+connection
	 * line charts). When neither is mapped, the single absolute-last label
	 * is kept.
	 *
	 * Superseded by `labelPoints` — kept (and still read) so saved visuals
	 * from before the selector keep their look; the panel no longer writes
	 * it. */
	onlyLastLabel?: boolean
	/** Which labels render, per series. Supersedes `onlyLastLabel`; resolve
	 * the effective value via `effectiveLabelPoints(cfg)`, which falls back
	 * to the legacy boolean when this is unset.
	 *  - `"all"` (default): every label.
	 *  - `"first"` / `"last"`: only the first / last anchor per series along
	 *    the chart's primary axis (position-ranked, like `onlyLastLabel`).
	 *  - `"first-last"`: both ends. A single-point series renders ONE label,
	 *    styled by the `lastLabel` overrides (direct-labeling intent). */
	labelPoints?: LabelPointsMode
	/** Flow diagrams (chord / sankey) only: which NODES get a label — by flow
	 *  direction (`lib/flowNodeLabels`). Absent = every node. Applies to
	 *  every composed label; `labelPoints` stands down on flows (no series). */
	flowLabelNodes?: FlowLabelNodes
	/** Multi-field mode only: per-variable "Which labels" selection, keyed by
	 * field name. A field with no entry falls back to `labelPoints` (via
	 * `fieldLabelPointsMode`). Each selected field joins the label
	 * POPULATIONS its mode names — "all" (every anchor), "first", "last" —
	 * and every population renders its own label (template / offset /
	 * alignment), so an anchor at a series end can carry both the all-labels
	 * text and a last-label text. Resolution lives in
	 * `lib/dataLabelsSelection.ts`. */
	fieldLabelPoints?: Record<string, LabelPointsMode>
	/** What the series ends ("first" / "last") run over on BAR charts.
	 *  Layer-wide (the single-field label's scope, and the fallback for a
	 *  composed label with no `fieldLabelPointsScope` entry):
	 *   - "series" (default): the first / last category along the axis,
	 *     per series — a series being the bar's stack + group channel
	 *     values, excluding any channel mapped to the category (x) field.
	 *   - "group": the first / last bar INSIDE each group (sub-band order).
	 *   - "stack": the base-most / outermost layer of each stack.
	 *  Other chart families ignore it (their anchors carry no explicit
	 *  series / rank, so the layer ranks by hue series and position as
	 *  before). A scope whose channel isn't mapped falls back to "series".
	 *
	 *  Multi-field mode: the fallback for labels with no entry in
	 *  `fieldLabelPointsScope`. */
	labelPointsScope?: LabelPointsScope
	/** Multi-field mode only: per-composed-label "Of each" scope, keyed by
	 * the label's id — each label's series ends can run over a different
	 * unit (the `{value}` label on the last bar of each STACK, the
	 * `{series}` label on the last bar of each SERIES). A label with no
	 * entry falls back to `labelPointsScope` (via `labelScopeFor`). The
	 * anchors carry a series + rank per scope (`DataLabelAnchor.seriesByScope`)
	 * so each label is ranked by its own. */
	fieldLabelPointsScope?: Record<string, LabelPointsScope>
	/** Per-endpoint overrides, consulted ONLY when two or more label
	 * populations coexist (`LabelSelection.split`): single-field
	 * `"first-last"`, or multi-field selections whose per-field modes name
	 * more than one of all / first / last. With a single population the
	 * layer-wide template / offset / alignment drive it directly, matching
	 * the panel (which only splits the controls when several populations
	 * show). Every unset field inherits the layer-wide value. */
	firstLabel?: EndpointLabelOverrides
	lastLabel?: EndpointLabelOverrides
	/** When true, the renderer detects label boxes that overlap and nudges
	 * later labels along the y-axis to keep them readable. Best-effort —
	 * with many labels in a small space some collisions remain — but
	 * cheap to enable when it helps. */
	avoidOverlaps?: boolean
	/** Faceted charts only: which panels draw labels. `null` / unset =
	 * every panel ("Label all facets", the default). An array lists the
	 * panels that keep their labels (`FacetPanelRef`: the facet value in
	 * wrap mode, a `{ row, col }` pair in grid mode), matched against the
	 * keys `resolveFacetPanels` hands PlotCanvas — so panels not listed
	 * render no labels. Mirrors the annotations' per-annotation
	 * `facetKeys`; resolve via `dataLabelsOnPanel`. Ignored (every label
	 * draws) when the chart isn't faceted.
	 *
	 * Multi-field mode: the fallback for labels with no entry in
	 * `fieldFacetKeys`. */
	facetKeys?: FacetPanelRef[] | null
	/** Multi-field mode only: per-composed-label facet scope, keyed by the
	 * label's id — one label can draw on every panel while another is kept
	 * to a few. The entry's value reads exactly like `facetKeys` (`null` =
	 * every panel, an array = those panel keys); an ABSENT entry inherits
	 * `facetKeys`, so a visual that scoped the whole layer before composed
	 * labels keeps its scope. Resolve via `labelFacetKeysFor`. */
	fieldFacetKeys?: Record<string, FacetPanelRef[] | null>
	/** Conditional overrides for the label's text color, evaluated against
	 * the label's numeric value when it can be parsed as a number. The
	 * first matching rule's color wins; non-matching rules fall through
	 * to the standard color resolution chain (per-category override → hue
	 * scale → `color`). Designed for heatmaps where a single text color
	 * doesn't read on every cell in the gradient — e.g. white on dark
	 * tiles and black on light ones. */
	textColorRules?: TextColorRule[]
	/** Conditional overrides for the label's X/Y position offsets, evaluated
	 * against the same backing value as `textColorRules`. The first matching
	 * rule's offsets REPLACE `xOffset`/`yOffset` for that label; non-matching
	 * labels keep the base offsets. Designed for diverging bar charts, where
	 * labels outside the bar ends need opposite nudges for positive and
	 * negative bars. These are the ARRANGED label's rules; labels of their
	 * own (separate variables, combinations) carry theirs in
	 * `fieldPositionRules`. */
	positionRules?: LabelPositionRule[]
	/** Horizontal text alignment for the label. Maps to SVG `text-anchor`:
	 *  - `center` (default) → `middle` (label centered on anchor point)
	 *  - `left` → `start` (label extends right of anchor)
	 *  - `right` → `end` (label extends left of anchor)
	 *  Pairs naturally with `onlyLastLabel`: setting alignment to "left"
	 *  + a small positive `xOffset` puts the last label cleanly to the
	 *  right of its point instead of overlapping it.
	 *  `outward` (polar charts) hangs each label away from the center —
	 *  see `DataLabelAlignment`. */
	alignment?: DataLabelAlignment
	/** Rotation in DEGREES applied to each label around its anchor point,
	 *  same convention as the axes' `tickLabelAngle` (positive = clockwise,
	 *  clamped to ±90 by the panel). Paint-time only: layout passes (overlap
	 *  nudge, margin reservation) still measure the unrotated footprint. The
	 *  text background rect rotates with its text. */
	textAngle?: number
	/** When true, long label text wraps onto multiple lines instead of
	 *  rendering as a single run. The wrap point is chosen by
	 *  `wrapMaxChars` (see below). SVG `<text>` has no auto-wrap, so the
	 *  renderer pre-splits the string into `<tspan>` lines. Optional so
	 *  saved visuals load with wrapping off (their previous look). */
	wrapText?: boolean
	/** Target number of characters per line when `wrapText` is on. The
	 *  wrapper aims for this width but breaks on the SPACE nearest the
	 *  target — searching both directions — so lines land on word
	 *  boundaries and never split mid-word (an over-long word simply
	 *  overflows its line). Ignored when `wrapText` is false. */
	wrapMaxChars?: number
	/** Pie / polar label placement — distance from the pie center as a
	 *  PERCENT of the pie radius. `100` (the default) lands on the rim /
	 *  border; lower values pull labels inside the wedge (`65` ≈ mid-wedge);
	 *  `>100` pushes them outside the pie. The cartesian polar analogue of
	 *  `yOffset`. Ignored by non-polar renderers. */
	polarLabelRadius?: number
	/** Pie / polar label placement — angular nudge in DEGREES applied to
	 *  every label, rotating it off its slice's midpoint angle. Positive =
	 *  clockwise, matching d3's arc convention (0° = 12 o'clock). The
	 *  cartesian polar analogue of `xOffset`. Ignored by non-polar
	 *  renderers. Sunbursts share it (rotating each label off its arc's
	 *  midpoint). */
	polarLabelAngle?: number
	/** Sunburst label placement — the label's distance ACROSS its ring as a
	 *  PERCENT of the ring's radial thickness, measured from the inner
	 *  edge. `50` (the default) is the middle of the ring; `0` the inner
	 *  edge, `100` the outer edge; `>100` pushes labels outside the ring
	 *  (into the next ring, or clear of the outermost). Rings differ in
	 *  radius, so the pie's center-relative `polarLabelRadius` doesn't
	 *  transfer — this is the ring-relative analogue. Ignored elsewhere. */
	ringLabelRadius?: number
	/** When true, draw a filled rounded rect behind each label so the text
	 *  reads cleanly over gridlines / dense marks instead of colliding with
	 *  them. */
	textBackground?: boolean
	/** Fill color of the text-background rect. `null` (the default) inherits
	 *  the visualization's background color — white when that's transparent —
	 *  so labels blend into the chart canvas while masking gridlines. */
	textBackgroundColor?: string | null
	/** Corner radius (px) of the text-background rect. `0` = square corners. */
	textBackgroundRadius?: number
	/** Horizontal padding (px) added to EACH side of the text inside the
	 *  background rect. Widens the rect left and right of the glyphs. */
	textBackgroundPadX?: number
	/** Vertical padding (px) added to the top and bottom of the text inside
	 *  the background rect. */
	textBackgroundPadY?: number
	/** Border (stroke) color of the text-background rect. Unset = a
	 *  neutral grey (`DEFAULT_BG_BORDER_COLOR`). Only drawn while
	 *  `textBackgroundBorderWidth` is above 0. */
	textBackgroundBorderColor?: string
	/** Border thickness (px) of the text-background rect. Unset / `0` = no
	 *  border (the historical look, so no migration is needed). */
	textBackgroundBorderWidth?: number
	/** Packed circles only: container depths (1 = top level) whose labels
	 *  wrap around the OUTSIDE of their circle on an arc instead of sitting
	 *  inside the top rim. Managed by the Data Labels panel's "Text
	 *  Position" checkboxes; other renderers ignore it. */
	arcWrapLevels?: number[]
	/** Maps only: draw a leader line from each region's centroid to its
	 *  label whenever the label sits away from the centroid (X/Y offset or
	 *  an overlap-avoidance nudge). A label still on its centroid draws no
	 *  line. Non-geo renderers ignore it. */
	leaderLines?: boolean
	/** Stroke color of the leader lines. Theme-seeded
	 *  (`Theme.mapLeaderLineColor`). */
	leaderLineColor?: string
	/** Stroke thickness (px) of the leader lines — 0 hides them.
	 *  Theme-seeded (`Theme.mapLeaderLineThickness`). */
	leaderLineWidth?: number
}

export type LabelPointsMode = "all" | "first" | "last" | "first-last"

/** The sections of a composed label that can be styled per VARIABLE rather
 *  than per label ("Split into individual variables" —
 *  `DataLabelsConfig.pieceSplits`). Each is independent: a label can colour
 *  its value green and its category red while both stay one size. */
export type LabelPieceSplits = {
	color?: boolean
	size?: boolean
	text?: boolean
}
export type LabelPieceSection = keyof LabelPieceSplits

/** One VARIABLE's own styling inside a split composed label
 *  (`DataLabelsConfig.pieces[labelId][field]`): the per-piece halves of the
 *  Color / Size / Text properties sections. Each property applies only while
 *  its section is split (`pieceSplits`); an unset one inherits the label's
 *  own entry. */
export type LabelPieceStyle = {
	color?: ColorSlotConfig
	colorRules?: TextColorRule[]
	size?: number
	font?: LabelFontOverrides
}

/** One variable's text-property overrides (`DataLabelsConfig.fieldFonts`).
 *  Sparse: an unset key inherits the layer-wide value. */
export type LabelFontOverrides = {
	fontFamily?: string
	fontWeight?: number
	italic?: boolean
	underline?: boolean
}

/** One variable's text-background overrides
 *  (`DataLabelsConfig.fieldBackgrounds`). `textBackground` null / unset =
 *  follow the layer-wide toggle; the styling keys fall back to the
 *  layer-wide values (and, for the color, the visualization background). */
export type LabelBackgroundOverrides = {
	textBackground?: boolean | null
	textBackgroundColor?: string | null
	textBackgroundRadius?: number | null
	textBackgroundPadX?: number | null
	textBackgroundPadY?: number | null
	textBackgroundBorderColor?: string | null
	textBackgroundBorderWidth?: number | null
}
export type LabelPointsScope = "series" | "group" | "stack"

/** Overrides one endpoint's labels can apply on top of the layer-wide
 *  Data Labels config. Deliberately limited to template + offset +
 *  alignment — the things that legitimately differ between a line's start
 *  and end labels. Per-endpoint fonts/colors/backgrounds are out of scope
 *  (that shape of need is multi-layer composition, not more knobs here). */
export type EndpointLabelOverrides = {
	/** Multi-field mode only: alternate `{Field}` template for this
	 *  endpoint's labels. Empty/unset = inherit (see
	 *  `populationTemplateFallback` in `lib/dataLabelsSelection.ts`: the
	 *  shared `labelTemplate` when no all-labels population is using it,
	 *  else this population's own fields joined with ", "). An empty string
	 *  means "inherit", not "blank label" — hide an endpoint via the label
	 *  selection instead. Applies wherever multi-field labels compose: the
	 *  row-based path (scatter / lines) and bar anchors (which carry a
	 *  per-slice `row`); area / pie / tile anchors are still pre-formatted
	 *  single values. */
	labelTemplate?: string
	/** REPLACE (not add to) the layer-wide xOffset/yOffset for this
	 *  endpoint's labels. null/unset = inherit. */
	xOffset?: number | null
	yOffset?: number | null
	/** Replace the layer-wide alignment. null/unset = inherit. */
	alignment?: DataLabelAlignment | null
}

/** The selection `DataLabelsLayer` should apply: the new `labelPoints`
 *  value when present, else the legacy `onlyLastLabel` boolean mapped onto
 *  the same scale — so saved visuals keep rendering without a migration. */
export const effectiveLabelPoints = (
	cfg: Pick<DataLabelsConfig, "labelPoints" | "onlyLastLabel">
): LabelPointsMode =>
	cfg.labelPoints ?? (cfg.onlyLastLabel === true ? "last" : "all")

/** Sentinel for `DataLabelsConfig.paletteId`: the user explicitly picked
 *  "None (single color)" in the Data Labels color panel. Distinct from
 *  `null` (no pick yet → inherit the chart's palette) so the layer knows
 *  to skip the inherit-chart-palette fallback and color every label with
 *  the single `color` value. */
export const DATA_LABELS_SINGLE_COLOR_ID = "__single__"

/** A "if the label's numeric value matches this comparison, use this color"
 *  rule. `condition` is a freeform expression like `>0`, `<= 50`, `==5`.
 *  An unparseable string is treated as a non-match (rule skipped). */
export type TextColorRule = {
	condition: string
	color: string
}

/** A "if the label's value matches this comparison, position it with THESE
 *  offsets" rule — same condition grammar (and first-match-wins walk) as
 *  `TextColorRule`. A matching label's X/Y offsets REPLACE the layer-wide
 *  `xOffset`/`yOffset` (they don't stack), so e.g. labels on negative bars
 *  can hang below the bar end while positive bars keep the base
 *  above-the-end nudge. */
export type LabelPositionRule = {
	condition: string
	xOffset: number
	yOffset: number
}

export const DEFAULT_DATA_LABELS_CONFIG: DataLabelsConfig = {
	color: "#111827",
	colorOverrides: {},
	paletteId: null,
	palette: [],
	gradientId: null,
	gradientColors: null,
	fontFamily: "system-ui, sans-serif",
	fontWeight: 500,
	italic: false,
	underline: false,
	fontSize: 11,
	sizeMin: 8,
	sizeMax: 24,
	xOffset: 0,
	yOffset: 0,
	decimals: null,
	labelTemplate: "",
	combineVariables: true,
	// composedLabels deliberately ABSENT: absent means "derive from the
	// legacy state" (`normalizeComposedLabels`); an explicit [] is "no labels".
	fieldFormats: {},
	fieldColors: {},
	fieldColorRules: {},
	fieldSizes: {},
	fieldFonts: {},
	fieldBackgrounds: {},
	fieldAlignments: {},
	fieldOffsets: {},
	fieldPositionRules: {},
	barLabelPosition: "center",
	barLabelSide: "center",
	fieldBarPlacements: {},
	fieldPolarPlacements: {},
	fieldLayouts: {},
	fieldLayers: {},
	areaLabelPosition: "edge",
	onlyLastLabel: false,
	// labelPoints deliberately ABSENT from the defaults: merged configs are
	// `{...DEFAULT, ...saved}`, and a concrete "all" here would override the
	// legacy `onlyLastLabel: true` on saves from before the selector.
	// `effectiveLabelPoints` owns the fallback chain instead.
	fieldLabelPoints: {},
	labelPointsScope: "series",
	fieldLabelPointsScope: {},
	pieceSplits: {},
	// facetKeys deliberately ABSENT (unset = every panel); fieldFacetKeys
	// starts empty so every composed label inherits it.
	fieldFacetKeys: {},
	firstLabel: {},
	lastLabel: {},
	avoidOverlaps: false,
	textColorRules: [],
	positionRules: [],
	alignment: "center",
	textAngle: 0,
	wrapText: false,
	wrapMaxChars: 20,
	polarLabelRadius: 100,
	polarLabelAngle: 0,
	ringLabelRadius: 50,
	textBackground: false,
	textBackgroundColor: null,
	textBackgroundRadius: 2,
	textBackgroundPadX: 3,
	textBackgroundPadY: 1.5,
	arcWrapLevels: [],
	leaderLines: false,
	leaderLineColor: "#999999",
	leaderLineWidth: 1,
}
