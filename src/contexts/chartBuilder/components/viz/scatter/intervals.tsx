/** The interval layer of a point / line chart: each row's intervals
 * (`lib/intervals`), drawn as the chart's Draw as picks — a band along
 * each line, or error bars, boxes, bars, dumbbell segments or OHLC ticks.
 *
 * One row is one mark: nothing is grouped or summarized, and a row whose
 * interval has a blank or non-numeric end draws no such interval. The
 * geometry lives in `./intervalGeometry` (pure, tested on its own); this
 * module paints it.
 *
 * Nothing here is styled on its own. Each Draw as wears the styling of the
 * mark it resembles, so the menus that style that mark style it too:
 *  - Band: an area-like body in the fill palette's twin of the marks'
 *    color (`fillPaletteTwin`), at the Fill opacity times
 *    `INTERVAL_BAND_OPACITY_FACTOR` (nested bands overlap darker), with the
 *    points' pattern (`defaultToNone`, as on any line chart);
 *  - Bars: the points' fill (or pattern) and outline;
 *  - Box: the Violin / box fill and outline (`overlayRowStyler`, per row,
 *    so a candlestick's bodies follow Color), its pattern and its outline
 *    thickness;
 *  - Error bars, Segment and Ticks: the segment stroke — the marks' color
 *    at the segment thickness (`resolveSegmentThickness`); a Segment's ends
 *    are the points' glyph, hollow at From and filled at To.
 * Every mark is a hover target and shares its row's `i` with the point, so
 * hovering one lights the other. */

import {
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	type ChannelConfigs,
	type DistributionOverlayConfig,
} from "../../../lib/channelConfig"
import { coerceCategory } from "../../../lib/aggregators/distributions"
import { resolvePatternDefForItem } from "../../../lib/buildPatternDefs"
import { fillPaletteTwin } from "../../../lib/colorSlotDefaults"
import { GlyphMark, resolveGlyph } from "../../../lib/customGlyphs"
import {
	INTERVAL_BAND_OPACITY_FACTOR,
	INTERVAL_THICK_STROKE_FACTOR,
	intervalBounds,
	intervalHasWidth,
	type IntervalPlan,
} from "../../../lib/intervals"
import { outlineWidthResolver } from "../../../lib/markOutline"
import type { PatternDefSpec } from "../../../lib/patternDefs"
import { pointStyleResolver } from "../../../lib/pointStyle"
import {
	slotOpacityResolver,
	type PatternDefItem,
} from "../../../lib/resolveLayerColor"
import { resolveMarkAesthetics } from "../../../lib/resolveMarkAesthetics"
import {
	modulateColor,
	parseNumericCell,
	type PositionScale,
} from "../../../lib/scales"
import {
	resolveSegmentThickness,
	segmentStrokeLinecap,
} from "../../../lib/segmentStroke"
import type { FieldType, Theme } from "../../../lib/types"
import type { AestheticScales } from "../../../store/useAestheticScales"
import {
	rowHighlight,
	type LegendHighlight,
} from "../../../store/useLegendHighlight"
import { clientToSvgLocal } from "../svgLocalPoint"
import {
	BoxShape,
	buildIntervalBoxPatternDefs,
	overlayPatternDef,
	overlayRowStyler,
} from "./distributions"
import {
	INTERVAL_CAP_FRACTION,
	bandPolygonPoints,
	bandSeries,
	errorBarLines,
	intervalCategoryPositions,
	intervalCategoryStep,
	intervalHalfWidth,
	intervalInsetRange,
	intervalPoint,
	intervalRect,
	nearestByCategory,
	paintOrder,
	resolveRowIntervals,
	segmentLine,
	tickLines,
	type RowIntervals,
} from "./intervalGeometry"
import type { HoverState } from "./types"

type Row = Record<string, unknown>

/** The measure axis's Violin / box config with its defaults under it — the
 *  interval Box's legacy colors and the Width knob (`boxWidthScale`). */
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

/** A band's paint, off the row it resolves against (its series' first
 *  row): the fill palette's twin of the marks' color for that row —
 *  shaded by the row's Saturation / Brightness like the mark — else the
 *  mark's own color; the Fill opacity times `INTERVAL_BAND_OPACITY_FACTOR`;
 *  and the item its pattern resolves from (ink on the mark's
 *  pre-modulation color, as the points' does). */
export const intervalBandStyle = (
	row: Row,
	aestheticScales: AestheticScales,
	channelConfigs: ChannelConfigs,
	theme: Theme
): { fill: string; opacity: number; patternItem: PatternDefItem } => {
	const aes = resolveMarkAesthetics(row, aestheticScales, channelConfigs)
	const twin = fillPaletteTwin(aes.preModulationHue, channelConfigs, theme)
	const fill =
		twin === null
			? aes.fill
			: aes.satUnit === null && aes.briUnit === null
				? twin
				: modulateColor(twin, aes.satUnit, aes.briUnit)
	const patternField = aestheticScales.pattern?.field.name ?? null
	return {
		fill,
		opacity: aes.opacity * INTERVAL_BAND_OPACITY_FACTOR,
		patternItem: {
			patternValue: patternField ? row[patternField] : undefined,
			fill,
			preModulationHue: aes.preModulationHue,
			satUnit: aes.satUnit,
			briUnit: aes.briUnit,
		},
	}
}

/** The pattern a band or a bar wears, or null for a plain fill: the
 *  points' pattern resolution (a band, always on a line chart, keeps the
 *  line chart's `defaultToNone`). */
const markPatternDef = (
	item: PatternDefItem,
	aestheticScales: AestheticScales,
	channelConfigs: ChannelConfigs,
	defaultToNone: boolean
): PatternDefSpec | null =>
	aestheticScales.pattern || channelConfigs.defaultPattern != null
		? resolvePatternDefForItem(
				item,
				aestheticScales,
				channelConfigs,
				channelConfigs.pattern?.backgroundColor ?? null,
				{ defaultToNone, includeDefaultPattern: true }
			)
		: null

/** A bar's pattern item: the row's mark fill, as a point's. */
const barPatternItem = (
	row: Row,
	aestheticScales: AestheticScales,
	channelConfigs: ChannelConfigs
): PatternDefItem => {
	const aes = resolveMarkAesthetics(row, aestheticScales, channelConfigs)
	const patternField = aestheticScales.pattern?.field.name ?? null
	return {
		patternValue: patternField ? row[patternField] : undefined,
		fill: aes.fill,
		preModulationHue: aes.preModulationHue,
		satUnit: aes.satUnit,
		briUnit: aes.briUnit,
	}
}

/** Every `<pattern>` def the interval layer will reference — resolved per
 *  row through the same styling the layer draws with, for the renderer's
 *  upfront `<defs>` pass. Every row is resolved (not only the ones that
 *  end up drawn), so whichever row a body resolves against has its def. */
export const buildIntervalPatternDefs = (args: {
	plan: IntervalPlan
	rowsForChart: ReadonlyArray<Row>
	channelConfigs: ChannelConfigs
	aestheticScales: AestheticScales
	theme: Theme
}): PatternDefSpec[] => {
	const { plan, rowsForChart, channelConfigs, aestheticScales, theme } = args
	if (plan.drawAs === "box")
		return buildIntervalBoxPatternDefs({
			rows: rowsForChart,
			categoryField: plan.categoryField,
			overlay: intervalOverlay(plan, channelConfigs),
			channelConfigs,
			aestheticScales,
		})
	if (plan.drawAs !== "band" && plan.drawAs !== "bars") return []
	if (!aestheticScales.pattern && channelConfigs.defaultPattern == null) return []
	const defs = new Map<string, PatternDefSpec>()
	for (const row of rowsForChart) {
		const d =
			plan.drawAs === "band"
				? markPatternDef(
						intervalBandStyle(row, aestheticScales, channelConfigs, theme).patternItem,
						aestheticScales,
						channelConfigs,
						true
					)
				: markPatternDef(
						barPatternItem(row, aestheticScales, channelConfigs),
						aestheticScales,
						channelConfigs,
						false
					)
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
	/** For the band's fill-palette twin. */
	theme: Theme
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

	// One category slot, and the width a box / bar / pair of ticks takes in
	// it: the measure axis's Width (`boxWidthScale`), shared with the
	// computed box. A continuous category axis has no slot of its own, so
	// the smallest gap between two rows stands in for one.
	const range = (categoryScale as { range?: () => number[] }).range?.() ?? []
	const span = Math.abs((range[1] ?? 0) - (range[0] ?? 0))
	const step = intervalCategoryStep(
		categoryScale,
		args.categoryRows
			? intervalCategoryPositions(args.categoryRows, plan.categoryField, categoryScale, categoryType)
			: items.map((it) => it.center),
		span > 0 ? span / 4 : 40
	)
	const overlay = intervalOverlay(plan, channelConfigs)
	const halfWidth = intervalHalfWidth(step, intervalWidthScale(plan, channelConfigs))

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
	const linecap = segmentStrokeLinecap(channelConfigs.length)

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
					const style = intervalBandStyle(s.rep.row, aestheticScales, channelConfigs, args.theme)
					const pattern = markPatternDef(style.patternItem, aestheticScales, channelConfigs, true)
					const mh = rowHighlight(highlight, s.rep.row)
					const fill = mh.fill ?? (pattern ? `url(#${pattern.svgId})` : style.fill)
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
										fillOpacity={style.opacity}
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
	const segmentWidth = (row: Row) => resolveSegmentThickness(channelConfigs.length, row)

	if (plan.drawAs === "box") {
		const styleOf = overlayRowStyler({ overlay, channelConfigs, aestheticScales })
		const outlineWidth = channelConfigs.shape?.distributionOutlineWidth ?? 1
		const bodyAt = plan.roles.indexOf("body")
		const whiskersAt = plan.roles.indexOf("whiskers")
		return (
			<g data-interval-layer="box">
				{sorted.map((it) => {
					const body = bodyAt >= 0 ? plan.specs[bodyAt] : undefined
					const bodyValues = body ? intervalBounds(it.row, body) : null
					if (!bodyValues) return null
					const whiskers = whiskersAt >= 0 ? plan.specs[whiskersAt] : undefined
					const whiskerValues = whiskers ? intervalBounds(it.row, whiskers) : null
					const median = plan.measureField ? parseNumericCell(it.row[plan.measureField]) : null
					const style = styleOf(it.row, coerceCategory(it.row[plan.categoryField]) ?? "")
					const pattern = overlayPatternDef(style, aestheticScales, channelConfigs)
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
									q1: bodyValues.from,
									q3: bodyValues.to,
									median,
									lowerWhisker: whiskerValues?.from ?? null,
									upperWhisker: whiskerValues?.to ?? null,
								}}
								center={it.center}
								halfWidth={halfWidth}
								axis={categoryAxis}
								valueScale={measureScale}
								valueType="quantitative"
								color={mh.outline ?? style.stroke}
								fillColor={mh.fill ?? (pattern ? `url(#${pattern.svgId})` : style.fill)}
								fillOpacity={style.fillOpacity}
								strokeOpacity={mh.outline ? 1 : style.strokeOpacity}
								strokeWidth={
									mh.outline ? Math.max(outlineWidth, mh.outlineWidth) : outlineWidth
								}
							/>
						</g>
					)
				})}
			</g>
		)
	}

	if (plan.drawAs === "bars") {
		const pointStyle = pointStyleResolver(channelConfigs, aestheticScales)
		const outlineWidthFor = outlineWidthResolver(channelConfigs)
		const borderOpacity = slotOpacityResolver("border", channelConfigs, aestheticScales)
		return (
			<g data-interval-layer="bars">
				{sorted.map((it) => {
					const aes = resolveMarkAesthetics(it.row, aestheticScales, channelConfigs)
					const { fill, stroke } = pointStyle.colors(it.row, aes.fill)
					const pattern = markPatternDef(
						barPatternItem(it.row, aestheticScales, channelConfigs),
						aestheticScales,
						channelConfigs,
						false
					)
					const paint = pattern ? `url(#${pattern.svgId})` : fill
					const { mh, focus } = focusOf(it)
					const width = outlineWidthFor(it.row)
					return (
						<g key={it.i} data-interval-mark="bars" opacity={focus} {...hoverProps(it)}>
							{paintOrder(plan.specs.length).map((k) => {
								const sp = it.spans[k]
								if (!sp) return null
								return (
									<rect
										key={k}
										{...intervalRect(categoryAxis, it.center, sp, halfWidth)}
										fill={mh.fill ?? paint}
										fillOpacity={paint === "none" && !mh.fill ? 0 : aes.opacity}
										stroke={mh.outline ?? stroke}
										strokeWidth={mh.outline ? Math.max(width, mh.outlineWidth) : width}
										strokeOpacity={mh.outline ? 1 : borderOpacity(it.row)}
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
		const pointStyle = pointStyleResolver(channelConfigs, aestheticScales)
		const outlineWidthFor = outlineWidthResolver(channelConfigs)
		const borderOpacity = slotOpacityResolver("border", channelConfigs, aestheticScales)
		return (
			<g data-interval-layer="segment">
				{sorted.map((it) => {
					const aes = resolveMarkAesthetics(it.row, aestheticScales, channelConfigs)
					const { fill, stroke } = pointStyle.colors(it.row, aes.fill)
					const glyph = resolveGlyph(
						pointStyle.shapeIndex(it.row),
						channelConfigs.shape?.customGlyphs
					)
					const { mh, focus } = focusOf(it)
					const outline = outlineWidthFor(it.row)
					// The hollow From end is ringed in the mark's own color.
					const ring = mh.fill ?? (fill === "none" ? aes.fill : fill)
					return (
						<g key={it.i} data-interval-mark="segment" opacity={focus} {...hoverProps(it)}>
							{paintOrder(plan.specs.length).map((k) => {
								const sp = it.spans[k]
								if (!sp) return null
								const line = segmentLine(categoryAxis, it.center, sp, aes.radius)
								const from = intervalPoint(categoryAxis, it.center, sp.from)
								const to = intervalPoint(categoryAxis, it.center, sp.to)
								return (
									<g key={k}>
										{line && (
											<line
												{...line}
												stroke={mh.fill ?? aes.fill}
												strokeWidth={segmentWidth(it.row)}
												strokeLinecap={linecap}
												opacity={aes.opacity}
											/>
										)}
										<GlyphMark
											glyph={glyph}
											r={aes.radius}
											transform={`translate(${from.x},${from.y})`}
											fill="none"
											fillOpacity={0}
											stroke={ring}
											strokeWidth={Math.max(1, outline)}
											strokeOpacity={aes.opacity}
										/>
										<GlyphMark
											glyph={glyph}
											r={aes.radius}
											transform={`translate(${to.x},${to.y})`}
											fill={mh.fill ?? fill}
											fillOpacity={fill === "none" && !mh.fill ? 0 : aes.opacity}
											stroke={mh.outline ?? stroke}
											strokeWidth={mh.outline ? Math.max(outline, mh.outlineWidth) : outline}
											strokeOpacity={mh.outline ? 1 : borderOpacity(it.row)}
										/>
									</g>
								)
							})}
						</g>
					)
				})}
			</g>
		)
	}

	// Error bars and ticks: the segment stroke in the mark's color.
	const capHalf = halfWidth * INTERVAL_CAP_FRACTION
	const ticks = plan.drawAs === "ticks"
	return (
		<g data-interval-layer={plan.drawAs}>
			{sorted.map((it) => {
				const aes = resolveMarkAesthetics(it.row, aestheticScales, channelConfigs)
				const { mh, focus } = focusOf(it)
				const base = segmentWidth(it.row)
				return (
					<g
						key={it.i}
						data-interval-mark={plan.drawAs}
						opacity={focus * aes.opacity}
						stroke={mh.fill ?? aes.fill}
						strokeLinecap={linecap}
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
										strokeWidth={base}
									/>
								))
							const { main, caps } = errorBarLines(role, categoryAxis, it.center, sp, capHalf)
							const width = role === "thick" ? base * INTERVAL_THICK_STROKE_FACTOR : base
							return (
								<g key={k} data-interval-role={role} strokeWidth={width}>
									<line {...main} />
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
