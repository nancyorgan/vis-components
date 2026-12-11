/** THE LEGEND BOX: sizes and places one box around the legends it holds —
 *  every legend, or the one a box of its own holds while legends are
 *  formatted separately (then `legendCfg` is that legend's own,
 *  `legendOwnConfig`).
 *
 *  The width estimate reads the legends' own content (`lib/legend/content`):
 *  the very swatches that draw, measured by the one size function
 *  (`swatchSpecSize`), and the very labels and titles. There is no second
 *  geometry model to drift from the drawing.
 *
 *  Pure: the Legend injects the text measurer. */

import type { CSSProperties } from "react"

import { backgroundPaint } from "./backgroundFill"
import {
	legendFontKey,
	resolveLegendBackground,
	resolveLegendPadding,
	resolveLegendTextFont,
	resolveTitleFont,
	titleAlignmentOf,
	type GradientBarStyle,
	type LabelsConfig,
	type LegendBackground,
	type LegendChannel,
	type LegendConfig,
	type LegendPadding,
	type LegendPreset,
	type LegendSide,
	type TextFontConfig,
} from "./labelsConfig"
import type { LegendContent } from "./legend/content"
import { isContinuous } from "./legend/levels"
import { swatchSpecSize } from "./legend/swatchSpec"
import {
	BASE_MARGIN,
	CHART_PAD,
	INSIDE_LEGEND_EDGE_BUFFER,
	subtitleBand,
	titleBand,
	type PlotInsets,
} from "./plotLayout"

/** Split `items` into `cols` balanced, contiguous groups (reading order
 * preserved: fill column 1 top-to-bottom, then column 2, …). Column sizes
 * differ by at most one so the columns end up roughly the same height. */
export const chunkColumns = <T,>(items: T[], cols: number): T[][] => {
	if (cols <= 1 || items.length <= 1) return [items]
	const n = items.length
	const base = Math.floor(n / cols)
	const extra = n % cols
	const groups: T[][] = []
	let idx = 0
	for (let c = 0; c < cols; c++) {
		const size = base + (c < extra ? 1 : 0)
		if (size > 0) groups.push(items.slice(idx, idx + size))
		idx += size
	}
	return groups
}

/** Plot-area-normalized inset used by the auto (insideX = null) inside
 * position: the legend's RIGHT edge sits this far in from the plot's right
 * edge, mirroring the 0.02 the old top-left default kept off the y-spine. */
export const INSIDE_AUTO_X_INSET = 0.02

/** The gap (px) a preset legend keeps from the edge of the page it sits
 * against. */
export const OUTER_LEGEND_GAP_PX = 30

/** How close (px) a floating legend may come to each canvas edge: what the
 * room reserved for it (`computeInsideExtras`) and its own position clamp
 * both solve for. A legend floated from a preset keeps the preset's wider
 * gap on the side it started against, so the first X or Y typed leaves the
 * chart and the legend exactly where they were; every other side, and an
 * old "Custom coordinates" legend, has the tighter floating one. */
export const legendEdgeBuffers = (
	cfg: Pick<LegendConfig, "insideFrom">,
): Record<LegendSide, number> => {
	const side = (s: LegendSide) =>
		cfg.insideFrom === s ? OUTER_LEGEND_GAP_PX : INSIDE_LEGEND_EDGE_BUFFER
	return { top: side("top"), right: side("right"), bottom: side("bottom"), left: side("left") }
}

/** Where the plot sits in its canvas, for lining a legend up with it: the
 *  SOLVED plot (`plotInsets`) when a chart has been laid out, else the base
 *  margins plus the title bands. The bands grow for multi-line titles
 *  exactly as the solver's do (`titleBand` / `subtitleBand`), so a wrapped
 *  chart title still leaves the legend's top on the plot's top edge. */
export const legendPlotInsets = (
	labels: LabelsConfig,
	plotInsets: PlotInsets | null | undefined,
): PlotInsets => {
	if (plotInsets) return plotInsets
	const top =
		BASE_MARGIN.top +
		(labels.title
			? titleBand(
					labels.title,
					resolveTitleFont(labels.baseFont, "primary", labels.fontOverrides?.title).size
				)
			: 0) +
		(labels.subtitle
			? subtitleBand(
					labels.subtitle,
					resolveTitleFont(labels.baseFont, "subtitle", labels.fontOverrides?.subtitle).size
				)
			: 0)
	return { top, right: BASE_MARGIN.right, bottom: BASE_MARGIN.bottom, left: BASE_MARGIN.left }
}

/** Gap (px) between the boxes of legends that share a side while legends
 *  are formatted separately. */
export const LEGEND_GROUP_GAP_PX = 8

/** The frame around the legends that share one side while legends are
 *  formatted separately — what a lone legend's outer element does for
 *  itself (`layoutLegendBox`): the gap from the page edge, the alignment to
 *  the plot, and giving way (shrinking, scrolling inside itself) when the
 *  legends outgrow the room. Side legends stack in a column from the plot's
 *  top edge; top / bottom legends sit side by side. `columns` is the room
 *  the left / right groups take beside the chart, which a top / bottom
 *  group spans but the plot does not. */
export const legendGroupFrame = (
	position: LegendPreset,
	labels: LabelsConfig,
	plotInsets: PlotInsets | null | undefined,
	columns: { left: number; right: number } = { left: 0, right: 0 },
): { className: string; style: CSSProperties } => {
	const insets = legendPlotInsets(labels, plotInsets)
	const gap = { gap: LEGEND_GROUP_GAP_PX }
	if (position === "left" || position === "right")
		return {
			className: "flex min-w-0 shrink flex-col items-start overflow-auto",
			style: {
				...gap,
				paddingTop: CHART_PAD + insets.top,
				...(position === "left"
					? { marginLeft: OUTER_LEGEND_GAP_PX }
					: { marginRight: OUTER_LEGEND_GAP_PX }),
			},
		}
	if (position === "top")
		return {
			className: "flex min-h-0 shrink flex-row items-start self-end overflow-auto",
			style: {
				...gap,
				maxWidth: "100%",
				marginRight: CHART_PAD + insets.right + columns.right,
				marginTop: OUTER_LEGEND_GAP_PX,
			},
		}
	return {
		className: "flex min-h-0 shrink flex-row items-start self-center overflow-auto",
		style: {
			...gap,
			maxWidth: "100%",
			marginLeft: insets.left + columns.left - insets.right - columns.right,
			marginBottom: OUTER_LEGEND_GAP_PX,
		},
	}
}

export type MeasureText = (
	texts: readonly string[],
	fontFamily: string | null | undefined,
	fontSize: number,
	fontWeight?: number,
	italic?: boolean,
) => number

export type LegendBoxInput = {
	labels: LabelsConfig
	/** The box's config: the legend config, or one legend's own. */
	legendCfg: LegendConfig
	insideExtras: { top: number; right: number; bottom: number; left: number }
	/** Where the SOLVED plot sits in its canvas; absent = the base margins
	 *  plus the title bands (`legendPlotInsets`). */
	plotInsets?: PlotInsets | null
	/** The inside legend's measured size, which keeps it on the canvas. */
	insideSize?: { width: number; height: number }
	/** The gradient bar as it draws (its length along the row). */
	gradientBar: GradientBarStyle
	/** The theme's box margins, followed live. */
	themePadding?: LegendPadding
	/** The theme's box background, followed live. */
	themeBackground?: LegendBackground
	/** Canvas `measureText`; absent or 0 falls back to 0.55 em a character. */
	measureText?: MeasureText
}

export type LegendBoxLayout = {
	textFont: TextFontConfig
	outerClass: string
	outerStyle: CSSProperties | undefined
	innerClass: string
	innerStyle: CSSProperties
	sectionLayoutClass: string
	columnsApply: boolean
	packSections: boolean
	effectiveCols: number
	entryColumns: number
	/** ≥2 legends stacked with vertical entries: the box publishes the shared
	 *  swatch column (`--vc-legend-swatch-col`) and each legend pins its
	 *  entries to the box's left edge, so every swatch lines up. */
	alignSwatchColumn: boolean
	/** The shared swatch column's width (px). */
	swatchColumn: number
}

const NO_LEGEND_BACKGROUND: LegendBackground = { color: "#ffffff", opacity: 0 }

/** The narrowest swatch column a legend reserves. */
export const MIN_SWATCH_W = 22
/** The gap between a swatch and its label (`gap-2`). */
const SWATCH_GAP = 8
/** A horizontal entry: its swatch, `gap-1.5`, its label. */
const HORIZONTAL_LABEL_GAP = 6
/** Between horizontal entries (`gap-3`). */
const HORIZONTAL_INTER_SWATCH_GAP = 12
/** An auto-length gradient bar (`min-height: 8rem`). */
const AUTO_BAR_LENGTH = 128

/** The widest swatch a legend draws (its gradient bar's thickness and
 *  ticks for a bar; the border rides inside main's 22px column, as it
 *  always has, so a legend takes the room it did — a thicker bar grows it). */
export const legendSwatchWidth = (c: LegendContent, bar: GradientBarStyle): number =>
	c.body.kind === "gradient"
		? Math.max(MIN_SWATCH_W, bar.thickness + Math.max(0, bar.tickLength))
		: c.body.entries.reduce((m, e) => Math.max(m, swatchSpecSize(e.spec).w), MIN_SWATCH_W)

/** A legend's labels, as they draw. */
const labelTexts = (c: LegendContent): string[] =>
	c.body.kind === "gradient" ? c.body.stops.map((s) => s.label) : c.body.entries.map((e) => e.level.label)

export const layoutLegendBox = (
	{
		labels,
		legendCfg,
		insideExtras,
		plotInsets,
		insideSize,
		gradientBar,
		themePadding,
		themeBackground = NO_LEGEND_BACKGROUND,
		measureText,
	}: LegendBoxInput,
	sections: readonly LegendContent[],
	{ grouped = false }: { grouped?: boolean } = {},
): LegendBoxLayout => {
	const textFont = resolveLegendTextFont(labels.baseFont, legendCfg.textFont)
	const bodyStyle: CSSProperties = {
		fontFamily: textFont.family,
		color: textFont.color,
	}
	// The box sizes itself to its content, capped so one very long value
	// can't blow out the chart (longer labels truncate).
	const LEGEND_MIN_WIDTH_PX = 100
	const LEGEND_MAX_WIDTH_PX = 560
	const textPx = (texts: readonly string[], font: { family?: string | null; size: number; weight?: number; italic?: boolean }) => {
		if (texts.length === 0) return 0
		const m = measureText?.(texts, font.family, font.size, font.weight, font.italic) ?? 0
		return m > 0 ? m : texts.reduce((w, t) => Math.max(w, t.length), 0) * font.size * 0.55
	}
	const SWATCH_W = sections.reduce((w, c) => Math.max(w, legendSwatchWidth(c, gradientBar)), MIN_SWATCH_W)
	const boxPadding = resolveLegendPadding(legendCfg, themePadding)
	const INNER_PAD = boxPadding.left + boxPadding.right
	const SAFETY_PAD = 6
	const estimatedLabelPx = textPx(sections.flatMap(labelTexts), textFont)
	// Titles render at the legend title font, often wider than the labels.
	// A LEFT-aligned title is indented to the label column, past the swatch.
	const estimatedTitlePx = sections.reduce((w, c) => {
		if (c.title === "") return w
		const fontKey = legendFontKey(c.legend.titleKey as LegendChannel)
		const titleFont = resolveTitleFont(labels.baseFont, "legend", labels.fontOverrides?.[fontKey])
		const indent = titleAlignmentOf(labels, fontKey) === "left" ? SWATCH_W + SWATCH_GAP : 0
		return Math.max(w, indent + textPx([c.title], titleFont))
	}, 0)
	// Horizontal entries lay out in one row that grows rather than wraps:
	// every swatch and label, summed.
	let horizontalRowEstimate = 0
	if (legendCfg.orientation === "horizontal")
		for (const c of sections) {
			const row =
				c.body.kind === "gradient"
					? (gradientBar.length ?? AUTO_BAR_LENGTH) + textPx([c.body.stops.at(-1)?.label ?? ""], textFont)
					: c.body.entries.reduce(
							(w, e, i) =>
								w +
								(i > 0 ? HORIZONTAL_INTER_SWATCH_GAP : 0) +
								swatchSpecSize(e.spec).w +
								HORIZONTAL_LABEL_GAP +
								textPx([e.level.label], textFont),
							0
						)
			horizontalRowEstimate = Math.max(horizontalRowEstimate, row)
		}
	const sectionIsCategorical = (c: LegendContent | undefined): boolean => c !== undefined && !isContinuous(c.type)
	const estimatedLegendWidth = Math.ceil(
		Math.max(
			SWATCH_W + SWATCH_GAP + estimatedLabelPx,
			estimatedTitlePx,
			horizontalRowEstimate,
		) +
			INNER_PAD +
			SAFETY_PAD,
	)
	const dynamicVerticalLegendWidth = Math.max(
		LEGEND_MIN_WIDTH_PX,
		Math.min(LEGEND_MAX_WIDTH_PX, estimatedLegendWidth),
	)
	// User-fixed legend width ("Legend width" in the sidebar), px-truth. When
	// set it REPLACES every auto/estimated width and every viewport cap
	// below — the user asked for exactly this many pixels — and the inner box
	// gets `vc-legend-fixed-width`, whose CSS lets labels wrap onto extra
	// lines instead of truncating or pushing a horizontal row wider. ≤ 0 /
	// null / absent = auto (the historical content sizing).
	const fixedWidth =
		legendCfg.width != null && legendCfg.width > 0
			? Math.round(legendCfg.width)
			: null
	// User-fixed legend height ("Legend height"), px-truth. The inner box is
	// pinned to it and gets `vc-legend-fixed-height`, which switches the
	// stacked entry lists (`vc-legend-rows`) from a fixed 4 px gap to the
	// `--vc-legend-row-gap` variable that `Legend` solves by measurement so
	// the content fills exactly this height. ≤ 0 / null / absent = auto.
	const fixedHeight =
		legendCfg.height != null && legendCfg.height > 0
			? Math.round(legendCfg.height)
			: null
	// If a horizontal-on-right/left legend's content still exceeds the
	// capped column width (rare — would need a section with many breaks
	// or unusually wide swatches), let the column scroll horizontally
	// rather than clipping silently. A fixed width wraps instead.
	const wantsInnerXScroll =
		fixedWidth == null &&
		legendCfg.orientation === "horizontal" &&
		(legendCfg.position === "right" || legendCfg.position === "left") &&
		horizontalRowEstimate + INNER_PAD + SAFETY_PAD > LEGEND_MAX_WIDTH_PX

	const isOutsideHorizontal =
		legendCfg.position === "top" || legendCfg.position === "bottom"
	const isInside = legendCfg.position === "inside"
	// A legend floated from Right / Left keeps the side column's box: the
	// same width (the estimate, not a hug of its text) and the same label
	// truncation, so typing an X or a Y moves it without reshaping it.
	const floatedSideColumn =
		isInside && (legendCfg.insideFrom === "left" || legendCfg.insideFrom === "right")
	const edgeBuffers = legendEdgeBuffers(legendCfg)

	// --- Multi-column layout (user's "Legend columns" ticker) ---
	// "Legend columns" is the ONLY control over how the legend SECTIONS are
	// arranged; `orientation` only ever governs how ENTRIES flow inside one
	// section (matplotlib's `ncol` + a per-legend orientation). The two are
	// deliberately independent, so "two horizontal legends stacked in one
	// column" is expressible — it was not while horizontal orientation (or a
	// top/bottom position) implicitly rowed the sections too.
	// Two shapes:
	//   • ≥2 legend sections  → pack whole sections into `effectiveCols`
	//     content-hugging columns, balanced by count. `1` means exactly one
	//     column: the sections stack, whatever the position/orientation.
	//   • exactly 1 section    → wrap that legend's ENTRY ROWS across the
	//     columns (handled inside the sub-legend via `entryColumns`). This is
	//     the one case that still forces vertical entries — there are no rows
	//     to wrap when they already flow in a line. Quantitative gradient /
	//     ramp sections (a bar, not a list) opt out for the same reason.
	const requestedColumns = Math.max(
		1,
		Math.min(6, Math.round(legendCfg.columns ?? 1)),
	)
	const columnsApply =
		requestedColumns > 1 &&
		(sections.length >= 2 ||
			(sections.length === 1 && sectionIsCategorical(sections[0])))
	// Whole-section packing (≥2 legends) vs. entry-wrapping (1 legend).
	const packSections = columnsApply && sections.length >= 2
	const wrapEntries = columnsApply && sections.length === 1
	// Never reserve more columns than there is content to fill them.
	const effectiveCols = !columnsApply
		? 1
		: packSections
			? Math.min(requestedColumns, sections.length)
			: requestedColumns
	const entryColumns = wrapEntries ? effectiveCols : 1
	// ≥2 stacked legends: swatches should line up with each other vertically
	// across the sections. The widest swatch across ALL sections is published
	// as the `--vc-legend-swatch-col` CSS variable (consumed by
	// `.vc-swatch-cell`, which every entry's graphic renders inside), so each
	// swatch centers in one shared column and the labels start at one shared
	// x — whatever mix of swatch kinds the sections draw. Each section's
	// entry block also pins to the legend's left edge (`alignEntriesStart` in
	// LegendSection) instead of centering under its own title. Horizontal
	// orientation flows entries in rows, where a shared vertical swatch
	// column has no meaning.
	const alignSwatchColumn =
		sections.length >= 2 && legendCfg.orientation === "vertical"
	// Align the legend's edge against the chart's *plot area* (where the
	// gridlines actually live), not the wrapper edge: ChartCanvas's pad
	// (`CHART_PAD`) plus where the plot sits in its canvas. That is the
	// SOLVED plot when a chart has been laid out (`plotInsets`). Without one
	// it is the base margins plus the title bands — the layout's starting
	// point, true only while nothing has grown a margin (long tick labels,
	// a nudged title, a facet strip), which is why the legend used to drift
	// off the plot's edge on such charts.
	const insets = legendPlotInsets(labels, plotInsets)
	const plotTopOffset = CHART_PAD + insets.top
	const plotRightOffset = CHART_PAD + insets.right
	// The OUTER element only reserves layout space (or, for "inside" mode,
	// anchors absolutely-positioned coords). Background, padding, and border
	// live on the INNER element so the visible legend hugs its content
	// instead of stretching to fill the reserved column.
	//  - right/left: stretches vertically (so `overflow-y-auto` works), then
	//    `paddingTop` pushes the visible legend down to the plot's top edge.
	//  - top: `self-end` pulls the legend to the cross-axis (right) edge,
	//    then a right margin offsets back so the legend's right side
	//    aligns with the plot's right gridline instead of the wrapper edge.
	//  - bottom: `self-center` so the legend sits centered below the chart.
	const positionExtraClass = (() => {
		if (isInside) return ""
		if (legendCfg.position === "top") return "self-end"
		if (legendCfg.position === "bottom") return "self-center"
		return ""
	})()
	// An outside legend takes the room it needs along the axis it shares
	// with the chart (its height on top / bottom, its width at a side) and
	// the chart gets the rest, down to the smallest area the chart still
	// fits (ChartCanvas holds that floor). A legend too big for what is
	// left cannot fit, so it — not the page — is what gives way: it may
	// shrink (`min-h-0` / `min-w-0`; the chart's flex basis is 0, so all
	// the shrinking lands on the legend) and scrolls inside itself. It used
	// to be `flex-shrink-0`, and on top / bottom its overflow was hidden,
	// which pushed the plot hundreds of pixels off the page and scrolled
	// the viewport.
	const outerClass = isInside
		? "absolute z-10"
		: grouped
			? "shrink-0"
			: isOutsideHorizontal
			? `min-h-0 shrink overflow-x-auto overflow-y-auto ${positionExtraClass}`
			: `min-w-0 shrink overflow-y-auto overflow-x-auto ${positionExtraClass}`
	// Inside legends are unconstrained — let the inline-block box shrink
	// to its content so the floating legend hugs its labels. Outside
	// legends have an explicit `width: dynamicVerticalLegendWidth` on the
	// outer; the inner needs to fill that width (block, not inline-block)
	// so long labels truncate via the swatch's `truncate` class instead
	// of overflowing past the legend column's right edge.
	// A fixed width fills the outer's exact width (block) in every position
	// and switches label overflow from truncate/overflow to wrapping.
	// Padding is NOT a class: it comes from `boxPadding` (inline, below).
	const baseInnerClass =
		fixedWidth != null
			? "block vc-legend-fixed-width"
			: isInside && !floatedSideColumn
				? "inline-block"
				: wantsInnerXScroll
					? "block overflow-x-auto"
					: "block"
	const innerClass =
		fixedHeight != null
			? `${baseInnerClass} vc-legend-fixed-height`
			: baseInnerClass
	// One column of sections. Multi-column packing goes through
	// `LegendColumns` instead (see `packSections`), and the single-section
	// entry-wrap case renders its own columns — so this is always the stack.
	const sectionLayoutClass = "flex flex-col gap-4"
	// Inter-column gutter for both packed sections and wrapped entries — the
	// user's "Column gap" control. Published to descendants as the
	// `--vc-legend-col-gap` CSS variable (see `innerStyle`); the flex column
	// layouts apply it as a `marginLeft`, which — unlike CSS `column-gap` —
	// accepts NEGATIVE values, so the columns can be pulled together or made to
	// overlap. May be negative.
	const COLUMN_GAP_PX = Math.round(legendCfg.columnGap ?? 24)
	// Breathing room from the viewport edges. Left/top would otherwise cling
	// to the wrapper edge and read as cramped — these offsets give the legend
	// a consistent gap before the chart starts.
	// Upper bound for a content-sized multi-column legend, expressed against the
	// chart+legend flex container (`100%`; the app chrome / sidebar sit outside
	// it). Reserve room for the viewport gap AND a still-usable chart so a wide
	// legend can grow to fit its text but never runs off the edge and clips its
	// own padding. `undefined` when columns are inactive — single-column legends
	// keep their existing sizing untouched.
	//   • left/right: the legend competes with the chart for horizontal space,
	//     so reserve the gap + a chart minimum.
	//   • top/bottom/inside: the legend sits on the cross axis, so only the two
	//     edge gaps need reserving.
	const MIN_CHART_WIDTH_PX = 200
	const columnMaxWidth: string | undefined = !columnsApply
		? undefined
		: grouped && !isInside
			? "100%"
			: legendCfg.position === "left" || legendCfg.position === "right"
			? `calc(100% - ${OUTER_LEGEND_GAP_PX + MIN_CHART_WIDTH_PX}px)`
			: `calc(100% - ${2 * OUTER_LEGEND_GAP_PX}px)`
	// Plot-area-normalized inside coords:
	//   (insideX, insideY) = (0, 0) is the bottom-left corner of the plot
	//   (where the two axis spines meet); (1, 1) is the top-right.
	// CSS calc() lets the browser resolve the chart's actual pixel size
	// without us having to measure — the plot's insets (above) plus the
	// wrapper pad are fixed distances from the chart area's edges, so the
	// legend's anchor stays glued to the spines as the container resizes.
	const insideStyle = (): CSSProperties => {
		// `insideExtras` come from ChartCanvas — it has shrunk the chart by
		// these amounts to make room for an out-of-plot legend, so the
		// legend's calc() must reference the REDUCED plot rectangle for the
		// user's normalized coord to land where they expect.
		const plotLeftPx = CHART_PAD + insets.left + insideExtras.left
		const plotRightPx = plotRightOffset + insideExtras.right
		const plotTopPx = plotTopOffset + insideExtras.top
		const plotBottomPx = CHART_PAD + insets.bottom + insideExtras.bottom
		const horizontalReserve = plotLeftPx + plotRightPx
		const verticalReserve = plotTopPx + plotBottomPx
		// Hold the box on the canvas. The room ChartCanvas reserves brings an
		// out-of-plot legend into view exactly when shrinking the plot moves
		// it efficiently; where it does not (a tall legend anchored near the
		// plot's top, a wide one near its left), the plot keeps its size and
		// the legend slides to the edge instead. `clamp` returns its minimum
		// when the box is larger than the canvas, so the top-left stays in view.
		const keepInView = (
			value: string,
			size: number | undefined,
			near: number,
			far: number,
		): string =>
			size !== undefined && size > 0
				? `clamp(${near}px, ${value}, calc(100% - ${size + far}px))`
				: value
		const top = keepInView(
			`calc((100% - ${plotBottomPx}px) - ${legendCfg.insideY} * (100% - ${verticalReserve}px))`,
			insideSize?.height,
			edgeBuffers.top,
			edgeBuffers.bottom
		)
		// Auto X (null): hug the plot's upper-right corner by anchoring the
		// legend's RIGHT edge a small inset in from the plot's right edge —
		// left-edge anchoring can't express "in the corner" without knowing
		// the legend's rendered width.
		if (legendCfg.insideX == null) {
			return {
				right: `calc(${plotRightPx}px + ${INSIDE_AUTO_X_INSET} * (100% - ${horizontalReserve}px))`,
				top,
			}
		}
		return {
			left: keepInView(
				`calc(${plotLeftPx}px + ${legendCfg.insideX} * (100% - ${horizontalReserve}px))`,
				insideSize?.width,
				edgeBuffers.left,
				edgeBuffers.right
			),
			top,
		}
	}
	// Bottom legend centers on the *plot's* horizontal midpoint, not the
	// wrapper's — the plot's left margin (y-axis title + tick labels) is
	// wider than its right one, which shifts the plot center rightward by
	// (left - right) / 2 from the wrapper center, so we add the equivalent
	// marginLeft on top of `self-center` to compensate.
	const plotCenterShiftPx = insets.left - insets.right
	const positionOuterStyle: CSSProperties | undefined = isInside
		? {
				...insideStyle(),
				...(floatedSideColumn && !columnsApply
					? { width: dynamicVerticalLegendWidth }
					: {}),
				...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
				// An inside legend can be no taller than the canvas it sits on
				// (less the edge buffer it keeps on each side). One that is —
				// several sections stacked — gives way like an outside legend
				// does: it scrolls inside itself. Without the cap the position
				// clamp above could only keep its top in view, and the rest ran
				// off the bottom of the page.
				maxHeight: `calc(100% - ${edgeBuffers.top + edgeBuffers.bottom}px)`,
				overflowY: "auto",
			}
		: grouped
			? {
					// Its group's frame owns the side's offsets; the box keeps
					// only its own size.
					...(isOutsideHorizontal || columnsApply
						? {}
						: { width: dynamicVerticalLegendWidth }),
					...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
				}
			: legendCfg.position === "left"
			? {
					paddingTop: plotTopOffset,
					marginLeft: OUTER_LEGEND_GAP_PX,
					// Multi-column legends size to their content (capped by
					// `columnMaxWidth`); single-column keeps the width estimate.
					...(columnsApply
						? {}
						: { width: dynamicVerticalLegendWidth }),
					...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
				}
			: legendCfg.position === "right"
				? {
						paddingTop: plotTopOffset,
						marginRight: OUTER_LEGEND_GAP_PX,
						...(columnsApply
							? {}
							: { width: dynamicVerticalLegendWidth }),
						...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
					}
				: legendCfg.position === "top"
					? {
							marginRight: plotRightOffset,
							marginTop: OUTER_LEGEND_GAP_PX,
							...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
						}
					: legendCfg.position === "bottom"
						? {
								marginLeft: plotCenterShiftPx,
								marginBottom: OUTER_LEGEND_GAP_PX,
								...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
							}
						: undefined
	// The user's fixed width wins over the estimate AND the viewport caps: an
	// explicit "300px" must be 300px, not "at most what's left of the row".
	const outerStyle: CSSProperties | undefined =
		fixedWidth != null
			? { ...positionOuterStyle, width: fixedWidth, maxWidth: undefined }
			: positionOuterStyle
	const innerStyle: CSSProperties = {
		...bodyStyle,
		paddingTop: boxPadding.top,
		paddingRight: boxPadding.right,
		paddingBottom: boxPadding.bottom,
		paddingLeft: boxPadding.left,
		backgroundColor: backgroundPaint(
			resolveLegendBackground(legendCfg, themeBackground),
		),
		...(legendCfg.showBorder
			? {
					border: `1px solid ${legendCfg.borderColor}`,
					borderRadius: `${legendCfg.borderRadius}px`,
				}
			: {}),
		// Multi-column legends hug their content (`fit-content`) so the columns
		// sit as close as their widths allow; `maxWidth: 100%` keeps the inner
		// within the outer, which carries the viewport cap (`columnMaxWidth`).
		// `--vc-legend-col-gap` cascades the user's column gap down to the flex
		// column layouts (`LegendColumns`), applied there as a NEGATIVE-capable
		// `marginLeft`.
		...(columnsApply
			? {
					width: "fit-content",
					maxWidth: "100%",
					["--vc-legend-col-gap" as string]: `${COLUMN_GAP_PX}px`,
				}
			: {}),
		...(alignSwatchColumn
			? { ["--vc-legend-swatch-col" as string]: `${SWATCH_W}px` }
			: {}),
		// Fixed width: the inner box spans the outer exactly (overriding the
		// multi-column `fit-content`), so the border/background match the
		// width the user typed and labels wrap against that edge.
		...(fixedWidth != null ? { width: "100%", maxWidth: "100%" } : {}),
		// Fixed height: the box (padding + border included — border-box) is
		// exactly the typed height; the entry-row gap absorbs the difference.
		...(fixedHeight != null ? { height: fixedHeight } : {}),
	}

	return {
		swatchColumn: SWATCH_W,
		textFont,
		outerClass,
		outerStyle,
		innerClass,
		innerStyle,
		sectionLayoutClass,
		columnsApply,
		packSections,
		effectiveCols,
		entryColumns,
		alignSwatchColumn,
	}
}
