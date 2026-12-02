import { useId } from "react"

import { intervalLineDashResolver, intervalLineGapResolver } from "../../../lib/intervalLineDash"
import { resolveIntervalLineCap } from "../../../lib/intervalLineStyle"
import {
	intervalDrawsFill,
	intervalDrawsLine,
	type IntervalPlan,
} from "../../../lib/intervals"
import {
	INTERVALS_KEY,
	intervalLevels,
	intervalRoleDrawsBody,
	intervalRoleDrawsStroke,
	intervalRow,
} from "../../../lib/intervalsVariable"
import {
	buildLegendFormatter,
	defaultLegendFormatter,
	resolveLegendBreaks,
} from "../../../lib/legendBreaks"
import { resolveGlyph } from "../../../lib/customGlyphs"
import { intervalLineColorNeutral } from "../../../lib/intervalLegend"
import {
	orderCategories,
	type CombinedSection,
	type IntervalSection,
} from "../../../lib/legendSections"
import {
	markSwatchSize,
	reshapeMarkSwatch,
	withSwatchOutline,
	type MarkSwatchSettings,
	type MarkSwatchSpec,
} from "../../../lib/markSwatch"
import { PatternTile, type PatternDefSpec } from "../../../lib/patternDefs"
import { applyHueScale } from "../../../lib/scales"
import { uniqueValues } from "../../../lib/uniqueFieldValues"
import type { ChannelConfigs } from "../../../lib/channelConfig"
import { useAestheticScales } from "../../../store/useAestheticScales"
import { useIntervalPlan } from "../../../store/useIntervalPlan"
import { intervalPainter, intervalPatternDef } from "../scatter/intervals"
import { MarkSwatch } from "./MarkSwatch"
import { EntryHoverWrap, renderEntryList, swatchColumnWidth, SwatchCell } from "./swatches"

/** The width (px) an interval legend swatch strokes its line at while the
 *  Interval line's thickness does not vary by the section's variable. When
 *  it does (a "width" member, `lib/intervalLegend`), each swatch passes its
 *  level's drawn thickness instead (`IntervalSwatch.lineWidth`) — its true
 *  width, however thick, as every thickness legend's. */
export const INTERVAL_LEGEND_LINE_WIDTH = 2

const SWATCH_W = 18
const SWATCH_H = 12

/** The box (px) an interval swatch draws in: its 18 × 12 mark scaled by the
 *  swatch size (5 = the historical look), padded by half its stroke. */
export const intervalSwatchBox = (
	lineWidth: number,
	size = 5,
	/** A line sample (no body): it stays at least 16 px longer than it is
	 *  thick, so a thick line still reads as a line. */
	lineOnly = false
): { w: number; h: number; pad: number } => {
	const s = size / 5
	const pad = Math.max(1, lineWidth / 2)
	const len = lineOnly ? Math.max(SWATCH_W * s, lineWidth + 16) : SWATCH_W * s
	return { w: len + pad * 2, h: SWATCH_H * s + pad * 2, pad }
}

/** One interval mark as a legend swatch: a BODY (a band's, a bar's, a box's
 *  — the Interval fill, its pattern tiled over it, outlined in the Interval
 *  line where the level draws one) or a LINE (an error bar, a segment's
 *  line, a box's whiskers, the ticks — the Interval line, in its dash and
 *  with its Line cap, over its gap color where "Fill dash gaps" is on). */
export const IntervalSwatch = ({
	body,
	line,
	lineWidth = INTERVAL_LEGEND_LINE_WIDTH,
	cap = "round",
	size = 5,
	outline = null,
	patternId,
}: {
	body: { fill: string; fillOpacity: number; pattern: PatternDefSpec | null } | null
	/** `gap`: the dash's gap color (`intervalLineGapResolver`), drawn under a
	 *  dashed line; null / absent = the gaps stay empty. */
	line: { color: string; opacity: number; dash: string | undefined; gap?: string | null } | null
	/** The stroke width — see `INTERVAL_LEGEND_LINE_WIDTH`. */
	lineWidth?: number
	/** The line sample's ends, as the marks draw them
	 *  (`resolveIntervalLineCap`). */
	cap?: "round" | "butt"
	/** The swatch size (radius-like px; 5 = the historical 18 × 12). */
	size?: number
	/** The user's swatch outline around a body that draws no line of its
	 *  own (the section's Outline color / thickness); null = none. */
	outline?: { color: string; width: number } | null
	/** A document-unique id for the swatch's own pattern tile. */
	patternId: string
}) => {
	const gap = line?.dash !== undefined ? (line?.gap ?? null) : null
	const ownOutline = !line && outline && outline.width > 0 ? outline : null
	const strokeW = line ? lineWidth : (ownOutline?.width ?? 0)
	const box = intervalSwatchBox(strokeW, size, !body && !!line)
	const { h, pad } = box
	const w = box.w
	const bw = w - pad * 2
	const bh = h - pad * 2
	return (
		<svg
			width={w}
			height={h}
			viewBox={`0 0 ${w} ${h}`}
			aria-hidden="true"
			className="flex-shrink-0"
			data-interval-swatch={body ? "body" : "line"}
		>
			{body?.pattern && (
				<defs>
					<PatternTile
						id={patternId}
						paletteIdx={body.pattern.paletteIdx}
						bgColor={body.pattern.bgColor}
						inkColor={body.pattern.inkColor}
						scale={body.pattern.scale}
						rotation={body.pattern.rotation}
					/>
				</defs>
			)}
			{body ? (
				<>
					<rect
						x={pad}
						y={pad}
						width={bw}
						height={bh}
						rx={1}
						fill={body.pattern ? `url(#${patternId})` : body.fill}
						fillOpacity={body.fillOpacity}
						stroke={gap ?? line?.color ?? ownOutline?.color ?? "none"}
						strokeOpacity={line?.opacity}
						strokeWidth={line ? lineWidth : ownOutline ? ownOutline.width : undefined}
						strokeDasharray={gap ? undefined : line?.dash}
					/>
					{gap && line && (
						<rect
							x={pad}
							y={pad}
							width={bw}
							height={bh}
							rx={1}
							fill="none"
							stroke={line.color}
							strokeOpacity={line.opacity}
							strokeWidth={lineWidth}
							strokeDasharray={line.dash}
						/>
					)}
				</>
			) : line ? (
				<>
					{gap && (
						<line
							x1={pad}
							y1={h / 2}
							x2={w - pad}
							y2={h / 2}
							stroke={gap}
							strokeOpacity={line.opacity}
							strokeWidth={lineWidth}
							strokeLinecap={cap}
						/>
					)}
					<line
						x1={pad}
						y1={h / 2}
						x2={w - pad}
						y2={h / 2}
						stroke={line.color}
						strokeOpacity={line.opacity}
						strokeWidth={lineWidth}
						strokeLinecap={cap}
						strokeDasharray={line.dash}
					/>
				</>
			) : null}
		</svg>
	)
}

type Entry = { value: string; label: string; swatch: React.ReactNode; w: number }

/** The entries of an interval section (`lib/intervalLegend`): one per level
 *  of its variable — each interval, for "Intervals" — drawn as the interval
 *  mark looks through the SAME paint the layer draws with
 *  (`intervalPainter`): the level's stand-in row resolves every part that
 *  varies by the section's variable. A level that draws none of the
 *  section's parts (a box's whiskers have no body) is left out. */
const intervalEntries = (args: {
	section: IntervalSection
	plan: IntervalPlan
	configs: ChannelConfigs
	aestheticScales: ReturnType<typeof useAestheticScales>
	pinnedOrder: readonly string[] | undefined
	reverseCategorical: boolean
	idBase: string
	/** The color a line swatch draws in when the Interval line's color
	 *  varies by ANOTHER variable than this section's (the legend's neutral
	 *  swatch color): a color there would claim a meaning it doesn't have. */
	neutralLine?: string | null
	/** The section's swatch settings; null = the marks as they look. */
	swatch?: MarkSwatchSettings | null
}): Entry[] => {
	const { section, plan, configs, aestheticScales, idBase } = args
	const painter = intervalPainter({ plan, channelConfigs: configs, aestheticScales })
	const patternField = aestheticScales.pattern?.field.name ?? null
	const dashOf = intervalLineDashResolver(painter.configs.pattern, patternField)
	// The line sample's ends and its dash's gap color, as the marks draw them.
	const cap = resolveIntervalLineCap(configs.interval, plan.drawAs) ?? "round"
	const hue = aestheticScales.hue
	const gapOf = intervalLineGapResolver({
		channelConfigs: configs,
		hueField: hue?.field.name ?? null,
		hueType: hue?.field.type,
		hueColorOf: (row) => (hue ? applyHueScale(hue.scale, row[hue.field.name], hue.field.type) : null),
		patternField,
		themeInkFallback: aestheticScales.themeInkFallback,
	})
	const byIntervals = section.highlightField === INTERVALS_KEY
	const fillMembers = section.members.some((m) => m.side === "fill")
	const lineMembers = section.members.some((m) => m.side === "line")
	const roles = new Map(intervalLevels(plan).map((l) => [l.key, l.role]))
	// The Interval line's thickness varying by this variable: each level's,
	// at its true width.
	const widths = section.members.find((m) => m.kind === "width")?.widths
	const lineWidthOf = (key: string): number => widths?.[key] ?? INTERVAL_LEGEND_LINE_WIDTH
	const swatch = args.swatch ?? null
	const size = swatch?.size ?? 5
	const reshaped = !!swatch && swatch.form !== swatch.natural
	const glyphOf = (idx: number) => resolveGlyph(idx, configs.shape?.customGlyphs)
	const continuous = section.type === "quantitative" || section.type === "temporal"
	let values: Array<{ raw: unknown; key: string; label: string }>
	if (continuous) {
		const breaks = resolveLegendBreaks(section.values, section.type, undefined, 5, 2)
		const fmt = buildLegendFormatter("", defaultLegendFormatter(breaks, section.type), {
			values: breaks,
			type: section.type,
		})
		values = breaks.map((b) => ({ raw: b, key: String(b), label: fmt(b) }))
	} else {
		const ordered = orderCategories(uniqueValues(section.values, { type: section.type }), section.type, args.pinnedOrder)
		const list = args.reverseCategorical ? [...ordered].reverse() : ordered
		values = list.map((v) => ({ raw: v, key: v, label: section.labels?.[v] ?? v }))
	}
	// The line's color says something here only while it is one color or
	// varies by this section's variable; otherwise (it follows Color's
	// variable, say, under a thickness that varies by another) the line
	// swatch draws in the neutral color.
	const lineColorOwn =
		!args.neutralLine ||
		!intervalLineColorNeutral(painter.configs.colorSlots?.intervalLine, { field: section.field, byIntervals })
	const out: Entry[] = []
	for (const { raw, key, label } of values) {
		const role = byIntervals ? roles.get(key) : undefined
		const body =
			fillMembers &&
			(byIntervals ? role !== undefined && intervalRoleDrawsBody(plan.drawAs, role) : intervalDrawsFill(plan.drawAs))
		const stroke =
			lineMembers &&
			(byIntervals ? role !== undefined && intervalRoleDrawsStroke(plan.drawAs, role) : intervalDrawsLine(plan.drawAs))
		if (!body && !stroke) continue
		const row = byIntervals ? intervalRow({}, Number(key)) : { [section.field]: raw }
		const paint = painter.paintOf(row)
		const patternId = `${idBase}-${out.length}`
		const bodyPaint = body
			? {
					fill: paint.fill,
					fillOpacity: paint.fillOpacity,
					pattern: intervalPatternDef(row, paint, painter.scales, painter.configs),
				}
			: null
		const linePaint = stroke
			? {
					color: lineColorOwn ? paint.line : (args.neutralLine ?? paint.line),
					opacity: paint.lineOpacity,
					dash: dashOf(row),
					gap: gapOf ? gapOf(row, paint.preModulationLine) : null,
				}
			: null
		if (reshaped && swatch) {
			// The form the user picked: the body's fill fills it, the line
			// draws it (`lib/markSwatch`).
			const lineWidth = lineWidthOf(key)
			const strokePart = linePaint
				? {
						stroke: linePaint.color,
						strokeWidth: lineWidth,
						strokeOpacity: linePaint.opacity,
						dash: linePaint.dash ?? null,
						gap: linePaint.gap ?? null,
					}
				: {}
			const spec: MarkSwatchSpec = bodyPaint
				? {
						size,
						body: {
							fill: bodyPaint.fill,
							fillOpacity: bodyPaint.fillOpacity,
							...(bodyPaint.pattern ? { pattern: { def: bodyPaint.pattern, id: patternId } } : {}),
							...strokePart,
						},
					}
				: linePaint
					? {
							size,
							lines: [
								{
									stroke: linePaint.color,
									opacity: linePaint.opacity,
									width: lineWidth,
									dash: linePaint.dash ?? null,
									cap,
									gap: linePaint.gap ?? null,
								},
							],
						}
					: { size }
			const styled = withSwatchOutline(reshapeMarkSwatch(spec, swatch.form, glyphOf), swatch.outline)
			out.push({ value: key, label, swatch: <MarkSwatch spec={styled} />, w: markSwatchSize(styled).w })
			continue
		}
		const lineWidth = lineWidthOf(key)
		out.push({
			value: key,
			label,
			swatch: (
				<IntervalSwatch
					patternId={patternId}
					lineWidth={lineWidth}
					cap={cap}
					size={size}
					outline={swatch?.outline ?? null}
					body={bodyPaint}
					line={linePaint}
				/>
			),
			w: intervalSwatchBox(linePaint ? lineWidth : (swatch?.outline?.width ?? 0), size, !bodyPaint && !!linePaint).w,
		})
	}
	return out
}

/** An interval legend section's entries. */
export const IntervalLegend = ({
	section,
	configs,
	pinnedOrder,
	reverseCategorical,
	orientation = "vertical",
	entryColumns,
	highlightField,
	neutralLine = null,
	swatch = null,
}: {
	section: IntervalSection
	/** RENDER configs, as the layer draws with. */
	configs: ChannelConfigs
	pinnedOrder?: readonly string[]
	reverseCategorical: boolean
	orientation?: "vertical" | "horizontal"
	entryColumns?: number
	/** The hover key (undefined = hover off, or a continuous variable). */
	highlightField?: string
	/** The neutral swatch color (`intervalEntries`' `neutralLine`). */
	neutralLine?: string | null
	/** The section's swatch settings (`MarkSwatchSettings`): the form, size
	 *  and outline the user picked; null = the marks as they look. */
	swatch?: MarkSwatchSettings | null
}) => {
	const { plan } = useIntervalPlan()
	const aestheticScales = useAestheticScales()
	const idBase = `legend-interval-${useId().replace(/:/g, "")}`
	if (!plan) return null
	const entries = intervalEntries({
		section,
		plan,
		configs,
		aestheticScales,
		pinnedOrder,
		reverseCategorical,
		idBase,
		neutralLine,
		swatch,
	})
	if (orientation === "horizontal")
		return (
			<div className="flex flex-row flex-nowrap items-center gap-3">
				{entries.map((e) => (
					<EntryHoverWrap key={e.value} field={highlightField} value={e.value}>
						<div className="vc-legend-hentry flex flex-shrink-0 items-center gap-1.5">
							<SwatchCell>{e.swatch}</SwatchCell>
							<span className="vc-legend-label whitespace-nowrap" data-legend-label={e.label}>
								{e.label}
							</span>
						</div>
					</EntryHoverWrap>
				))}
			</div>
		)
	// Swatches differ in size (a thick line): one column, the widest, so the
	// labels line up.
	const col = swatchColumnWidth(entries)
	return renderEntryList(
		entries.map((e) => (
			<EntryHoverWrap key={e.value} field={highlightField} value={e.value}>
				<div className="flex items-center gap-2">
					<SwatchCell minWidth={col}>{e.swatch}</SwatchCell>
					<span className="min-w-0 truncate" data-legend-label={e.label}>
						{e.label}
					</span>
				</div>
			</EntryHoverWrap>
		)),
		entryColumns
	)
}

/** The Interval line drawn through a combined section's swatches
 *  (`CombinedSection.intervalLine`): for each category, the line its rows'
 *  interval marks draw — its color, opacity and dash, through the same paint
 *  the layer draws with — handed to `render` for `CombinedGroupLegend`. */
export const WithIntervalLine = ({
	section,
	configs,
	render,
}: {
	section: CombinedSection
	/** RENDER configs, as the layer draws with. */
	configs: ChannelConfigs
	render: (
		lineFor: (
			value: string
		) => { stroke: string; opacity: number; dash: string | null; width?: number } | null
	) => React.ReactNode
}) => {
	const { plan } = useIntervalPlan()
	const aestheticScales = useAestheticScales()
	if (!plan) return <>{render(() => null)}</>
	const painter = intervalPainter({ plan, channelConfigs: configs, aestheticScales })
	const dashOf = intervalLineDashResolver(painter.configs.pattern, aestheticScales.pattern?.field.name ?? null)
	// Its thickness varying by the variable too: each level's, at its true
	// width, as every thickness legend's.
	const widths = section.intervalLineWidths
	return (
		<>
			{render((value) => {
				const row = { [section.field]: value }
				const paint = painter.paintOf(row)
				const w = widths?.[value]
				return {
					stroke: paint.line,
					opacity: paint.lineOpacity,
					dash: dashOf(row) ?? null,
					...(w !== undefined ? { width: w } : {}),
				}
			})}
		</>
	)
}
