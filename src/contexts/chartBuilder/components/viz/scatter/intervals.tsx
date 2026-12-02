/** The interval layer of a point / line chart: each row's intervals
 * (`lib/intervals`), drawn as the chart's Draw as picks — a band along
 * each line, or error bars, boxes, bars, dumbbell segments or OHLC ticks.
 *
 * One row is one mark: nothing is grouped or summarized, and a row whose
 * interval has a blank or non-numeric end draws no such interval. The
 * geometry lives in `./intervalGeometry` (pure, tested on its own); this
 * module paints it.
 *
 * Every Draw as is styled by the intervals' own two parts, so switching it
 * keeps their colors (`intervalStyler`):
 *  - the Interval fill paints the bodies — a band, a bar, a box — with its
 *    color, Saturation / Brightness, opacity (a band's untouched level is
 *    0.3, so nested bands read darker where they overlap) and pattern;
 *  - the Interval line paints the strokes — error bars and their caps, a
 *    Segment's line, the Ticks, a box's outline, whiskers and median, a
 *    bar's outline — with its color, Saturation / Brightness and opacity, at
 *    its thickness (`intervalLineWidthResolver`, per row by its own "Vary
 *    by"; a thick error bar 2.5 × it), in its dash
 *    (`intervalLineDashResolver`, stretched with a stroke thicker than the
 *    untouched 3 px — `intervalLineDashAt`; the caps and the open / close
 *    ticks stay solid).
 * Untouched, both follow the Color variable (`defaultColorSlot`): the line
 * in the marks' colors, the fill in a pale version of them (the theme's
 * fill-palette twins, else computed — a band, translucent, keeps the
 * line's), so a box's outline and median read against its body. A
 * Segment's two ends are POINTS (glyph, size, fill, outline), alike until
 * something that styles a point varies them by Interval ends
 * (`lib/intervalEnds`); under Box the points are not drawn.
 * Every mark is a hover target and shares its row's `i` with the point, so
 * hovering one lights the other. */

import {
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	DEFAULT_FILL,
	type ChannelConfigs,
	type DistributionOverlayConfig,
} from "../../../lib/channelConfig"
import { GlyphMark, resolveGlyph } from "../../../lib/customGlyphs"
import { intervalEndView } from "../../../lib/intervalEndScales"
import {
	INTERVAL_ENDS_KEY,
	intervalEndLevels,
	intervalEndRow,
	type IntervalEndsChannel,
} from "../../../lib/intervalEnds"
import {
	INTERVAL_THICK_STROKE_FACTOR,
	intervalBounds,
	intervalDrawsFill,
	intervalFillDefaultOpacity,
	intervalHasWidth,
	type IntervalPlan,
} from "../../../lib/intervals"
import { intervalLineDashAt, intervalLineDashResolver } from "../../../lib/intervalLineDash"
import { intervalLineWidthResolver } from "../../../lib/intervalLineStyle"
import { outlineWidthResolver } from "../../../lib/markOutline"
import { OPACITY_SLOT_DEFS } from "../../../lib/opacitySlots"
import type { PatternDefSpec } from "../../../lib/patternDefs"
import { pointStyleResolver } from "../../../lib/pointStyle"
import {
	resolveIntervalPatternDef,
	resolveSlotColor,
	resolveSlotOpacity,
	slotModulationResolver,
	slotModulationUnitsResolver,
	slotOpacityResolver,
} from "../../../lib/resolveLayerColor"
import { resolveMarkAesthetics } from "../../../lib/resolveMarkAesthetics"
import {
	modulateColor,
	parseNumericCell,
	type PositionScale,
} from "../../../lib/scales"
import type { Encodings, FieldType } from "../../../lib/types"
import type { AestheticScales } from "../../../store/useAestheticScales"
import {
	rowHighlight,
	type LegendHighlight,
	type MarkHighlight,
} from "../../../store/useLegendHighlight"
import { clientToSvgLocal } from "../svgLocalPoint"
import { BoxShape } from "./distributions"
import {
	INTERVAL_CAP_FRACTION,
	bandPolygonPoints,
	bandSeries,
	errorBarLines,
	intervalCategoryPositions,
	intervalCategoryStep,
	intervalHalfWidth,
	intervalInsetRange,
	intervalLine,
	intervalPoint,
	intervalRect,
	nearestByCategory,
	paintOrder,
	resolveRowIntervals,
	tickLines,
	type RowIntervals,
} from "./intervalGeometry"
import type { HoverState } from "./types"

type Row = Record<string, unknown>

/** The intervals' stroke ends: round, as line segments draw by default. The
 *  Interval line has no cap setting of its own. */
const INTERVAL_LINECAP = "round"

/** The measure axis's Violin / box config with its defaults under it — the
 *  Width knob (`boxWidthScale`), which the interval kinds with a width share
 *  with the computed box. */
const intervalOverlay = (
	plan: Pick<IntervalPlan, "axis">,
	channelConfigs: ChannelConfigs
): DistributionOverlayConfig => ({
	...DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	...channelConfigs[plan.axis]?.distributionOverlay,
})

/** The Interval panel's Width (the measure axis's box width scale). */
const intervalWidthScale = (
	plan: Pick<IntervalPlan, "axis">,
	channelConfigs: ChannelConfigs
): number => intervalOverlay(plan, channelConfigs).boxWidthScale ?? 1

/** The category axis's scale for the interval layer: on a continuous
 *  (number or date) category axis, while the intervals draw as a kind with a
 *  width (`intervalHasWidth`), its range is pulled in at each end by half a
 *  mark (`intervalInsetRange`) so the first and last marks stay on the plot.
 *  `rows` are the axis's own rows (pooled across facet panels when the axis
 *  is shared) — the same ones the layer measures its slot from
 *  (`categoryRows`), so every panel agrees. Any other axis, or a point /
 *  band scale, comes back unchanged. */
export const insetIntervalCategoryScale = <S extends PositionScale>(args: {
	plan: IntervalPlan | null
	axis: "x" | "y"
	scale: S
	type: FieldType
	rows: ReadonlyArray<Row>
	channelConfigs: ChannelConfigs
}): S => {
	const { plan, axis, scale, type, rows, channelConfigs } = args
	if (!plan || plan.categoryAxis !== axis || !intervalHasWidth(plan.drawAs)) return scale
	const range = intervalInsetRange(
		scale,
		intervalCategoryPositions(rows, plan.categoryField, scale, type),
		intervalWidthScale(plan, channelConfigs)
	)
	if (!range) return scale
	// Only a continuous (linear / time) scale gets here: a point or band
	// scale pads itself (`intervalInsetRange` is null for it).
	const continuous = scale as unknown as { copy: () => { range: (r: [number, number]) => unknown } }
	return continuous.copy().range(range) as S
}

/** One interval mark's paint, resolved against its row (a band's: its
 *  series' first row). */
export type IntervalPaint = {
	/** The Interval fill as drawn, after its Saturation / Brightness. */
	fill: string
	/** The Interval fill before modulation — what a pattern's ink pairs on
	 *  (the palette's exact swatch hex; see `PatternDefItem.preModulationHue`). */
	preModulationFill: string
	/** The Interval fill's unit levels (null = untouched), so a pattern tile
	 *  modulates like the body. */
	satUnit: number | null
	briUnit: number | null
	fillOpacity: number
	/** The Interval line as drawn, after its Saturation / Brightness. */
	line: string
	lineOpacity: number
}

/** The paint of the intervals' two parts, per row: the Interval fill's and
 *  the Interval line's color slots (untouched, the render configs carry
 *  their Color-following default — `withColorSlotDefaults`), shaded by
 *  their Saturation / Brightness slots, at their Opacity slots' levels (the
 *  fill's untouched level by Draw as, `intervalFillDefaultOpacity`). ONE
 *  implementation shared by the layer and the upfront `<pattern>` defs pass,
 *  so a body's tile sits on exactly the fill it would otherwise draw. */
export const intervalStyler = (args: {
	plan: Pick<IntervalPlan, "drawAs">
	channelConfigs: ChannelConfigs
	aestheticScales: AestheticScales
}): ((row: Row) => IntervalPaint) => {
	const { plan, channelConfigs, aestheticScales } = args
	const { colorSlots, opacitySlots } = aestheticScales
	const fillCfg = channelConfigs.colorSlots?.intervalFill
	const lineCfg = channelConfigs.colorSlots?.intervalLine
	// Absent only where the render-side default was not applied: the marks'
	// single color.
	const markColor = channelConfigs.defaultFill ?? DEFAULT_FILL
	const fillUnits = slotModulationUnitsResolver("intervalFill", channelConfigs, aestheticScales)
	const modulateLine = slotModulationResolver("intervalLine", channelConfigs, aestheticScales)
	const fillDefaultOpacity = intervalFillDefaultOpacity(plan.drawAs)
	return (row) => {
		const preModulationFill = resolveSlotColor(colorSlots.intervalFill, fillCfg, row, markColor)
		const units = fillUnits?.(row) ?? { sat: null, bri: null }
		return {
			fill:
				units.sat === null && units.bri === null
					? preModulationFill
					: modulateColor(preModulationFill, units.sat, units.bri),
			preModulationFill,
			satUnit: units.sat,
			briUnit: units.bri,
			fillOpacity: resolveSlotOpacity(
				opacitySlots.intervalFill,
				channelConfigs.opacitySlots?.intervalFill,
				row,
				fillDefaultOpacity
			),
			line: modulateLine(resolveSlotColor(colorSlots.intervalLine, lineCfg, row, markColor), row),
			lineOpacity: resolveSlotOpacity(
				opacitySlots.intervalLine,
				channelConfigs.opacitySlots?.intervalLine,
				row,
				OPACITY_SLOT_DEFS.intervalLine.defaultLevel
			),
		}
	}
}

/** The scales a body's pattern resolves against, per the Interval fill's
 *  "Vary by" (`PatternConfig.intervalField`): absent = the Pattern
 *  variable's scale, as for the points; null = no variable (the default
 *  interval pattern alone); a name = the body's own scale
 *  (`AestheticScales.intervalPattern`). */
const intervalPatternScales = (
	aestheticScales: AestheticScales,
	channelConfigs: ChannelConfigs
): AestheticScales => {
	const varyBy = channelConfigs.pattern?.intervalField
	if (varyBy === undefined) return aestheticScales
	return {
		...aestheticScales,
		pattern: varyBy === null ? null : (aestheticScales.intervalPattern ?? null),
	}
}

/** The `<pattern>` def a band, bar or box body references, or null for a
 *  plain fill — the Pattern menu's "Interval fill" pick
 *  (`resolveIntervalPatternDef`), tiled over the body's own Interval fill.
 *  The pattern category (with a variable in force) reads off the body's
 *  row; the ink pairs on the fill BEFORE the Interval fill's sat/bri, and
 *  the tile modulates by the same units, as a mark's does. */
export const intervalPatternDef = (
	row: Row,
	paint: IntervalPaint,
	aestheticScales: AestheticScales,
	channelConfigs: ChannelConfigs
): PatternDefSpec | null => {
	const scales = intervalPatternScales(aestheticScales, channelConfigs)
	const field = scales.pattern?.field.name ?? null
	return resolveIntervalPatternDef(
		{
			patternValue: field ? row[field] : undefined,
			fill: paint.fill,
			preModulationHue: paint.preModulationFill,
			satUnit: paint.satUnit,
			briUnit: paint.briUnit,
		},
		scales,
		channelConfigs,
		channelConfigs.pattern?.backgroundColor ?? null
	)
}

/** Every `<pattern>` def the interval bodies will reference — resolved per
 *  row through the same paint the layer draws with, for the renderer's
 *  upfront `<defs>` pass. Every row is resolved (not only the ones that end
 *  up drawn), so whichever row a band resolves against has its def. Empty
 *  unless the intervals draw a body and a pattern can tile it. */
export const buildIntervalPatternDefs = (args: {
	plan: IntervalPlan
	rowsForChart: ReadonlyArray<Row>
	channelConfigs: ChannelConfigs
	aestheticScales: AestheticScales
}): PatternDefSpec[] => {
	const { plan, rowsForChart, channelConfigs, aestheticScales } = args
	if (!intervalDrawsFill(plan.drawAs)) return []
	const mapped = intervalPatternScales(aestheticScales, channelConfigs).pattern !== null
	if (!mapped && (channelConfigs.pattern?.defaultIntervalPattern ?? null) === null) return []
	const paintOf = intervalStyler({ plan, channelConfigs, aestheticScales })
	const defs = new Map<string, PatternDefSpec>()
	for (const row of rowsForChart) {
		const d = intervalPatternDef(row, paintOf(row), aestheticScales, channelConfigs)
		if (d && !defs.has(d.svgId)) defs.set(d.svgId, d)
	}
	return [...defs.values()]
}

export type IntervalLayerArgs = {
	plan: IntervalPlan
	rowsForChart: ReadonlyArray<Row>
	xScale: PositionScale
	yScale: PositionScale
	xType: FieldType
	yType: FieldType
	channelConfigs: ChannelConfigs
	aestheticScales: AestheticScales
	/** The encodings a point reads, for the ones that vary a Segment's ends
	 *  by Interval ends; none when omitted. */
	encodings?: Partial<Pick<Encodings, IntervalEndsChannel>>
	/** The hovered row's `i` — with no legend highlight active, every other
	 *  row's marks dim, as the points do. */
	hoveredIdx: number | null
	setHovered: (h: HoverState | null) => void
	highlight: LegendHighlight | null
	publishHover: (row: Row, node?: string) => void
	/** Paint order for overlapping marks (the Aesthetics "Draw order");
	 *  identity when omitted. */
	sortByDrawOrder?: <T>(items: T[], rowOf: (t: T) => Row) => T[]
	/** The rows a continuous category axis's slot is measured from — the
	 *  axis's own rows (pooled across facet panels when it is shared), the
	 *  ones `insetIntervalCategoryScale` pulled the axis in for, so every
	 *  panel draws the same width. The rows drawn when omitted. */
	categoryRows?: ReadonlyArray<Row>
}

/** Half the width a box, a bar or a pair of ticks takes in one category
 *  slot (px): the measure axis's Width (`boxWidthScale`), shared with the
 *  computed box. A continuous category axis has no slot of its own, so the
 *  smallest gap between two rows stands in for one — over `categoryRows`
 *  (the axis's own rows, pooled across facet panels when it is shared), else
 *  `positionsPx`. What the layer draws with, and what a data label beside
 *  the mark clears. */
export const intervalMarkHalfWidth = (args: {
	plan: Pick<IntervalPlan, "axis" | "categoryField">
	categoryScale: PositionScale
	categoryType: FieldType
	channelConfigs: ChannelConfigs
	categoryRows?: ReadonlyArray<Row>
	positionsPx: () => number[]
}): number => {
	const { plan, categoryScale, categoryType, channelConfigs } = args
	const range = (categoryScale as { range?: () => number[] }).range?.() ?? []
	const span = Math.abs((range[1] ?? 0) - (range[0] ?? 0))
	const step = intervalCategoryStep(
		categoryScale,
		args.categoryRows
			? intervalCategoryPositions(args.categoryRows, plan.categoryField, categoryScale, categoryType)
			: args.positionsPx(),
		span > 0 ? span / 4 : 40
	)
	return intervalHalfWidth(step, intervalWidthScale(plan, channelConfigs))
}

/** Draw the chart's intervals. Null when no row has one. */
export const renderIntervalMarks = (args: IntervalLayerArgs): React.ReactNode => {
	const { plan, rowsForChart, channelConfigs, aestheticScales } = args
	const { hoveredIdx, setHovered, highlight, publishHover } = args
	const categoryAxis = plan.categoryAxis
	const categoryScale = categoryAxis === "x" ? args.xScale : args.yScale
	const categoryType = categoryAxis === "x" ? args.xType : args.yType
	const measureScale = plan.axis === "x" ? args.xScale : args.yScale
	const items = resolveRowIntervals({
		rows: rowsForChart,
		plan,
		categoryScale,
		categoryType,
		measureScale,
	})
	if (items.length === 0) return null
	const order = <T,>(list: T[], rowOf: (t: T) => Row): T[] =>
		args.sortByDrawOrder ? args.sortByDrawOrder(list, rowOf) : list

	const halfWidth = intervalMarkHalfWidth({
		plan,
		categoryScale,
		categoryType,
		channelConfigs,
		categoryRows: args.categoryRows,
		positionsPx: () => items.map((it) => it.center),
	})

	/** A row's hover: its tooltip (the full row, plus the ± Low / High rows
	 *  ScatterPlot appends) and its series published to the highlight. */
	const hoverProps = (it: RowIntervals) => {
		const show = (e: React.MouseEvent) =>
			setHovered({ i: it.i, row: it.row, clientX: e.clientX, clientY: e.clientY })
		return {
			onMouseEnter: (e: React.MouseEvent) => {
				show(e)
				publishHover(it.row)
			},
			onMouseMove: show,
		}
	}
	/** A row's highlight and how far it recedes: the legend / mark-hover
	 *  highlight, else the local dim while another row is hovered. */
	const focusOf = (it: RowIntervals) => {
		const mh = rowHighlight(highlight, it.row)
		const localDim = highlight ? 1 : hoveredIdx === null || hoveredIdx === it.i ? 1 : 0.3
		return { mh, focus: localDim * mh.opacityMul }
	}
	// The intervals' two parts, per row, and the Interval line's thickness
	// and dash, per row (each by its own "Vary by"; the dash follows the
	// Pattern variable under Auto).
	const paintOf = intervalStyler({ plan, channelConfigs, aestheticScales })
	const lineWidthOf = intervalLineWidthResolver(channelConfigs.shape, plan.drawAs)
	const dashOf = intervalLineDashResolver(
		channelConfigs.pattern,
		aestheticScales.pattern?.field.name ?? null
	)
	/** A body's paint: its pattern over its Interval fill, else the fill. */
	const bodyFill = (row: Row, paint: IntervalPaint): string => {
		const pattern = intervalPatternDef(row, paint, aestheticScales, channelConfigs)
		return pattern ? `url(#${pattern.svgId})` : paint.fill
	}

	if (plan.drawAs === "band") {
		const seriesField = plan.seriesField
		if (!seriesField) return null
		const series = order(
			bandSeries(items, seriesField).map((s) => {
				// The series' first row (data order) styles it, the line's
				// first-row convention.
				let rep = s.items[0] as RowIntervals
				for (const it of s.items) if (it.i < rep.i) rep = it
				return { ...s, rep }
			}),
			(s) => s.rep.row
		)
		return (
			<g data-interval-layer="band">
				{series.map((s) => {
					const paint = paintOf(s.rep.row)
					const mh = rowHighlight(highlight, s.rep.row)
					const fill = mh.fill ?? bodyFill(s.rep.row, paint)
					const onMove = (e: React.MouseEvent<SVGPolygonElement>) => {
						const local = clientToSvgLocal(e.currentTarget, e.clientX, e.clientY)
						const near = nearestByCategory(
							s.items,
							local ? (categoryAxis === "x" ? local[0] : local[1]) : null
						)
						if (near)
							setHovered({ i: near.i, row: near.row, clientX: e.clientX, clientY: e.clientY })
					}
					return (
						<g key={s.key} opacity={mh.opacityMul}>
							{paintOrder(plan.specs.length).map((k) => {
								const points = bandPolygonPoints(categoryAxis, s.items, k)
								if (points === null) return null
								return (
									<polygon
										key={k}
										data-interval-role={plan.roles[k]}
										points={points}
										fill={fill}
										fillOpacity={paint.fillOpacity}
										stroke="none"
										onMouseEnter={(e) => {
											onMove(e)
											publishHover(s.rep.row)
										}}
										onMouseMove={onMove}
									/>
								)
							})}
						</g>
					)
				})}
			</g>
		)
	}

	const sorted = order(items, (it) => it.row)

	if (plan.drawAs === "box") {
		// Each part by its role, which its stored slot gives it: a first pair
		// that draws nothing leaves no body, never promoting the whiskers. A
		// row with no body (that pair broken, or blank in this row) draws its
		// whiskers as one stem with the median across; with neither, nothing.
		const bodyAt = plan.roles.indexOf("body")
		const whiskersAt = plan.roles.indexOf("whiskers")
		return (
			<g data-interval-layer="box">
				{sorted.map((it) => {
					const body = bodyAt >= 0 ? plan.specs[bodyAt] : undefined
					const bodyValues = body ? intervalBounds(it.row, body) : null
					const whiskers = whiskersAt >= 0 ? plan.specs[whiskersAt] : undefined
					const whiskerValues = whiskers ? intervalBounds(it.row, whiskers) : null
					if (!bodyValues && !whiskerValues) return null
					const median = plan.measureField ? parseNumericCell(it.row[plan.measureField]) : null
					const paint = paintOf(it.row)
					const lineWidth = lineWidthOf(it.row)
					const { mh, focus } = focusOf(it)
					return (
						<g
							key={it.i}
							data-interval-mark="box"
							opacity={focus}
							pointerEvents="visible"
							{...hoverProps(it)}
						>
							<BoxShape
								box={{
									q1: bodyValues?.from ?? null,
									q3: bodyValues?.to ?? null,
									median,
									lowerWhisker: whiskerValues?.from ?? null,
									upperWhisker: whiskerValues?.to ?? null,
								}}
								center={it.center}
								halfWidth={halfWidth}
								axis={categoryAxis}
								valueScale={measureScale}
								valueType="quantitative"
								color={mh.outline ?? paint.line}
								fillColor={mh.fill ?? bodyFill(it.row, paint)}
								fillOpacity={paint.fillOpacity}
								strokeOpacity={mh.outline ? 1 : paint.lineOpacity}
								strokeWidth={mh.outline ? Math.max(lineWidth, mh.outlineWidth) : lineWidth}
								strokeDasharray={intervalLineDashAt(dashOf(it.row), lineWidth)}
							/>
						</g>
					)
				})}
			</g>
		)
	}

	if (plan.drawAs === "bars") {
		return (
			<g data-interval-layer="bars">
				{sorted.map((it) => {
					const paint = paintOf(it.row)
					const fill = bodyFill(it.row, paint)
					const lineWidth = lineWidthOf(it.row)
					const dash = intervalLineDashAt(dashOf(it.row), lineWidth)
					const { mh, focus } = focusOf(it)
					return (
						<g key={it.i} data-interval-mark="bars" opacity={focus} {...hoverProps(it)}>
							{paintOrder(plan.specs.length).map((k) => {
								const sp = it.spans[k]
								if (!sp) return null
								return (
									<rect
										key={k}
										{...intervalRect(categoryAxis, it.center, sp, halfWidth)}
										fill={mh.fill ?? fill}
										fillOpacity={paint.fillOpacity}
										stroke={mh.outline ?? paint.line}
										strokeWidth={mh.outline ? Math.max(lineWidth, mh.outlineWidth) : lineWidth}
										strokeOpacity={mh.outline ? 1 : paint.lineOpacity}
										strokeDasharray={dash}
									/>
								)
							})}
						</g>
					)
				})}
			</g>
		)
	}

	if (plan.drawAs === "segment") {
		// The line is the Interval line; its two ends are POINTS, each drawn
		// exactly as a point of the chart is — through a stand-in row that
		// carries the end's variable (`intervalEndRow`), so Color, Shape and
		// Size can vary them by Interval ends (`lib/intervalEnds`). Untouched,
		// both ends look alike: the chart's point.
		// Every row and point-outline part varying by Interval ends reads the
		// end's level; the rest are the chart's own (`intervalEndView`).
		const end = intervalEndView({
			plan,
			levels: intervalEndLevels(plan),
			encodings: args.encodings ?? {},
			channelConfigs,
			base: aestheticScales,
		})
		const pointStyle = pointStyleResolver(end.configs, end.scales)
		const outlineWidthFor = outlineWidthResolver(end.configs)
		const borderOpacity = slotOpacityResolver("border", end.configs, end.scales)
		// A legend hover on Interval ends lights the ends of its variable and
		// fades the others; any other highlight acts on the whole row, as the
		// row's point does.
		const endsHovered = highlight?.field === INTERVAL_ENDS_KEY
		/** One end: a point at `at`, styled by its stand-in row. */
		const endGlyph = (
			it: RowIntervals,
			rowMh: MarkHighlight,
			level: string,
			at: { x: number; y: number },
			side: "from" | "to"
		) => {
			const row = intervalEndRow(it.row, level)
			const aes = resolveMarkAesthetics(row, end.scales, end.configs)
			const { fill, stroke } = pointStyle.colors(row, aes.fill)
			const glyph = resolveGlyph(pointStyle.shapeIndex(row), channelConfigs.shape?.customGlyphs)
			const outline = outlineWidthFor(row)
			const mh = endsHovered ? rowHighlight(highlight, row) : rowMh
			const shownFill = mh.fill ?? fill
			return (
				<g data-interval-end={side} opacity={endsHovered ? mh.opacityMul : undefined}>
					<GlyphMark
						glyph={glyph}
						r={aes.radius}
						transform={`translate(${at.x},${at.y})`}
						fill={shownFill}
						fillOpacity={shownFill === "none" ? 0 : aes.opacity}
						stroke={mh.outline ?? stroke}
						strokeWidth={mh.outline ? Math.max(outline, mh.outlineWidth) : outline}
						strokeOpacity={mh.outline ? 1 : borderOpacity(row)}
					/>
				</g>
			)
		}
		return (
			<g data-interval-layer="segment">
				{sorted.map((it) => {
					const paint = paintOf(it.row)
					const lineWidth = lineWidthOf(it.row)
					const dash = intervalLineDashAt(dashOf(it.row), lineWidth)
					const { mh, focus } = focusOf(it)
					return (
						<g key={it.i} data-interval-mark="segment" opacity={focus} {...hoverProps(it)}>
							{paintOrder(plan.specs.length).map((k) => {
								const sp = it.spans[k]
								const spec = plan.specs[k]
								if (!sp || spec?.kind !== "pair") return null
								const from = intervalPoint(categoryAxis, it.center, sp.from)
								const to = intervalPoint(categoryAxis, it.center, sp.to)
								return (
									<g key={k}>
										<line
											{...intervalLine(categoryAxis, it.center, sp.from, it.center, sp.to)}
											stroke={mh.fill ?? paint.line}
											strokeWidth={lineWidth}
											strokeLinecap={INTERVAL_LINECAP}
											strokeDasharray={dash}
											opacity={paint.lineOpacity}
										/>
										{endGlyph(it, mh, spec.from, from, "from")}
										{endGlyph(it, mh, spec.to, to, "to")}
									</g>
								)
							})}
						</g>
					)
				})}
			</g>
		)
	}

	// Error bars and ticks: strokes in the Interval line. The dash runs along
	// the interval — an error bar, the ticks' high–low line — while the short
	// strokes that end it (the caps, the open / close ticks) stay solid: a
	// dash a few pixels long reads as a broken cap, not as a pattern.
	const capHalf = halfWidth * INTERVAL_CAP_FRACTION
	const ticks = plan.drawAs === "ticks"
	return (
		<g data-interval-layer={plan.drawAs}>
			{sorted.map((it) => {
				const paint = paintOf(it.row)
				const lineWidth = lineWidthOf(it.row)
				const dash = dashOf(it.row)
				const { mh, focus } = focusOf(it)
				return (
					<g
						key={it.i}
						data-interval-mark={plan.drawAs}
						opacity={focus * paint.lineOpacity}
						stroke={mh.fill ?? paint.line}
						strokeLinecap={INTERVAL_LINECAP}
						fill="none"
						{...hoverProps(it)}
					>
						{paintOrder(plan.specs.length).map((k) => {
							const sp = it.spans[k]
							const role = plan.roles[k] ?? "unused"
							if (!sp) return null
							if (ticks)
								return tickLines(role, categoryAxis, it.center, sp, halfWidth).map((l, j) => (
									<line
										// eslint-disable-next-line react/no-array-index-key -- a role's ticks, at most two, in a fixed order
										key={`${k}-${j}`}
										data-interval-role={role}
										{...l}
										strokeWidth={lineWidth}
										strokeDasharray={
											role === "line" ? intervalLineDashAt(dash, lineWidth) : undefined
										}
									/>
								))
							const { main, caps } = errorBarLines(role, categoryAxis, it.center, sp, capHalf)
							const width = role === "thick" ? lineWidth * INTERVAL_THICK_STROKE_FACTOR : lineWidth
							return (
								<g key={k} data-interval-role={role} strokeWidth={width}>
									<line {...main} strokeDasharray={intervalLineDashAt(dash, width)} />
									{caps.map((c, j) => (
										// eslint-disable-next-line react/no-array-index-key -- the From cap then the To cap
										<line key={j} {...c} />
									))}
								</g>
							)
						})}
					</g>
				)
			})}
		</g>
	)
}
