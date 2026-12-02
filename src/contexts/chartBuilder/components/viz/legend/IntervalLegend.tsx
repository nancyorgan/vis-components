import { useId } from "react"

import { intervalLineDashResolver } from "../../../lib/intervalLineDash"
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
import {
	orderCategories,
	type CombinedSection,
	type IntervalSection,
} from "../../../lib/legendSections"
import { PatternTile, type PatternDefSpec } from "../../../lib/patternDefs"
import { legendStrokeScale } from "../../../lib/thicknessLegend"
import { uniqueValues } from "../../../lib/uniqueFieldValues"
import type { ChannelConfigs } from "../../../lib/channelConfig"
import { useAestheticScales } from "../../../store/useAestheticScales"
import { useIntervalPlan } from "../../../store/useIntervalPlan"
import { intervalPainter, intervalPatternDef } from "../scatter/intervals"
import { EntryHoverWrap, renderEntryList, SwatchCell } from "./swatches"

/** The width (px) an interval legend swatch strokes its line at while the
 *  Interval line's thickness does not vary by the section's variable. When
 *  it does (a "width" member, `lib/intervalLegend`), each swatch passes its
 *  level's drawn thickness instead (`IntervalSwatch.lineWidth`), scaled
 *  like every thickness legend's (`legendStrokeScale`). */
export const INTERVAL_LEGEND_LINE_WIDTH = 2

const SWATCH_W = 18
const SWATCH_H = 12

/** One interval mark as a legend swatch: a BODY (a band's, a bar's, a box's
 *  — the Interval fill, its pattern tiled over it, outlined in the Interval
 *  line where the level draws one) or a LINE (an error bar, a segment's
 *  line, a box's whiskers, the ticks — the Interval line, in its dash). */
export const IntervalSwatch = ({
	body,
	line,
	lineWidth = INTERVAL_LEGEND_LINE_WIDTH,
	patternId,
}: {
	body: { fill: string; fillOpacity: number; pattern: PatternDefSpec | null } | null
	line: { color: string; opacity: number; dash: string | undefined } | null
	/** The stroke width — see `INTERVAL_LEGEND_LINE_WIDTH`. */
	lineWidth?: number
	/** A document-unique id for the swatch's own pattern tile. */
	patternId: string
}) => {
	const pad = Math.max(1, lineWidth / 2)
	const w = SWATCH_W + pad * 2
	const h = SWATCH_H + pad * 2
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
				<rect
					x={pad}
					y={pad}
					width={SWATCH_W}
					height={SWATCH_H}
					rx={1}
					fill={body.pattern ? `url(#${patternId})` : body.fill}
					fillOpacity={body.fillOpacity}
					stroke={line?.color ?? "none"}
					strokeOpacity={line?.opacity}
					strokeWidth={line ? lineWidth : undefined}
					strokeDasharray={line?.dash}
				/>
			) : line ? (
				<line
					x1={pad}
					y1={h / 2}
					x2={w - pad}
					y2={h / 2}
					stroke={line.color}
					strokeOpacity={line.opacity}
					strokeWidth={lineWidth}
					strokeLinecap="round"
					strokeDasharray={line.dash}
				/>
			) : null}
		</svg>
	)
}

type Entry = { value: string; label: string; swatch: React.ReactNode }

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
}): Entry[] => {
	const { section, plan, configs, aestheticScales, idBase } = args
	const painter = intervalPainter({ plan, channelConfigs: configs, aestheticScales })
	const dashOf = intervalLineDashResolver(painter.configs.pattern, aestheticScales.pattern?.field.name ?? null)
	const byIntervals = section.highlightField === INTERVALS_KEY
	const fillMembers = section.members.some((m) => m.side === "fill")
	const lineMembers = section.members.some((m) => m.side === "line")
	const roles = new Map(intervalLevels(plan).map((l) => [l.key, l.role]))
	// The Interval line's thickness varying by this variable: each level's.
	const widths = section.members.find((m) => m.kind === "width")?.widths
	const widthScale = widths ? legendStrokeScale(Object.values(widths)) : 1
	const lineWidthOf = (key: string): number => {
		const w = widths?.[key]
		return w === undefined ? INTERVAL_LEGEND_LINE_WIDTH : w * widthScale
	}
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
	const lineSlot = painter.configs.colorSlots?.intervalLine
	const lineColorOwn =
		!args.neutralLine ||
		!lineSlot ||
		(!lineSlot.field && !lineSlot.measureSource) ||
		(byIntervals ? lineSlot.measureSource === "intervals" : lineSlot.field === section.field)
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
		out.push({
			value: key,
			label,
			swatch: (
				<IntervalSwatch
					patternId={patternId}
					lineWidth={lineWidthOf(key)}
					body={
						body
							? {
									fill: paint.fill,
									fillOpacity: paint.fillOpacity,
									pattern: intervalPatternDef(row, paint, painter.scales, painter.configs),
								}
							: null
					}
					line={
						stroke
							? {
									color: lineColorOwn ? paint.line : (args.neutralLine ?? paint.line),
									opacity: paint.lineOpacity,
									dash: dashOf(row),
								}
							: null
					}
				/>
			),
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
	return renderEntryList(
		entries.map((e) => (
			<EntryHoverWrap key={e.value} field={highlightField} value={e.value}>
				<div className="flex items-center gap-2">
					<SwatchCell>{e.swatch}</SwatchCell>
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
	// Its thickness varying by the variable too: each level's, scaled like
	// every thickness legend's.
	const widths = section.intervalLineWidths
	const widthScale = widths ? legendStrokeScale(Object.values(widths)) : 1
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
					...(w !== undefined ? { width: w * widthScale } : {}),
				}
			})}
		</>
	)
}
