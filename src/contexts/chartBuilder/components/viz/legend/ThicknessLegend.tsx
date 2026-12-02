import { max } from "d3-array"

import type { ChannelConfigs } from "../../../lib/channelConfig"
import { resolveGlyph } from "../../../lib/customGlyphs"
import type { ThicknessSection } from "../../../lib/legendSections"
import {
	legendStrokeScale,
	outlineSwatchRadius,
	type ThicknessLegendMember,
	type ThicknessSwatchPaint,
	type ThicknessStroke,
} from "../../../lib/thicknessLegend"
import {
	ComposedSwatch,
	composedSwatchSize,
	EntryHoverWrap,
	renderEntryList,
	swatchColumnWidth,
	SwatchCell,
	type ComposedSwatchProps,
} from "./swatches"

/** How a thickness swatch draws the marks (Legend.tsx resolves it from the
 *  chart). */
export type ThicknessSwatchContext = {
	paint: ThicknessSwatchPaint
	/** The marks are point glyphs (a scatter's, a line's points): an outline
	 *  swatch draws the marks' glyph. Otherwise (bars, slices, cells,
	 *  regions, nodes) it draws a rectangle. */
	glyphMarks: boolean
}

/** One level's swatch: each of the section's strokes at the level's
 *  thickness (scaled by `scale`, `legendStrokeScale`) — a segment, or the
 *  line across the swatch with the marks' glyph (or rectangle) outlined
 *  behind it — through the same `ComposedSwatch` routes the other legends
 *  draw. Exported for the Legend's tests. */
export const thicknessSwatchProps = (args: {
	members: readonly Pick<ThicknessLegendMember, "stroke" | "widths">[]
	level: string
	scale: number
	/** The radius every glyph of the section draws at
	 *  (`outlineSwatchRadius`). */
	radius: number
	configs: ChannelConfigs
	ctx: ThicknessSwatchContext
	opacity: number
}): ComposedSwatchProps => {
	const { members, level, scale, radius, configs, ctx, opacity } = args
	const { paint } = ctx
	const widthOf = (stroke: ThicknessStroke): number | null => {
		const m = members.find((x) => x.stroke === stroke)
		if (!m) return null
		return (m.widths[level] ?? 0) * scale
	}
	const outline = widthOf("outline")
	const line = widthOf("line")
	const segment = widthOf("segment")
	const glyphIdx = configs.defaultShape ?? 0
	const props: ComposedSwatchProps = {
		color: segment !== null ? paint.segment : paint.fill,
		opacity,
		pattern: null,
	}
	if (segment !== null) {
		props.segment = { thickness: segment, cap: paint.segmentCap, dashArray: null, gapColor: null }
		return props
	}
	if (outline !== null) {
		props.thicknessOutline = outline
		if (ctx.glyphMarks)
			props.shape = {
				idx: glyphIdx,
				glyph: resolveGlyph(glyphIdx, configs.shape?.customGlyphs),
				fill: paint.fill,
				stroke: paint.outline,
				size: radius,
			}
		else props.outlineStroke = paint.outline
	}
	if (line !== null)
		props.dash = {
			strokeDashArray: paint.lineDash,
			stroke: paint.line,
			strokeWidth: line,
			// A line alone draws as a line; the marks' glyph sits on it only
			// while its outline is decoded too.
			glyph: outline !== null,
		}
	return props
}

/** A thickness legend section's entries (`lib/thicknessLegend`): one per
 *  level of its variable, in the order the Size section lists them, each
 *  swatch drawing its strokes at the level's thickness. */
export const ThicknessLegend = ({
	section,
	configs,
	ctx,
	swatchSize,
	defaultSwatchOpacity = 1,
	orientation = "vertical",
	entryColumns,
	highlightField,
}: {
	section: ThicknessSection
	configs: ChannelConfigs
	ctx: ThicknessSwatchContext
	/** The swatch radius the glyphs start from (the section's swatch
	 *  size). */
	swatchSize?: number | null
	defaultSwatchOpacity?: number
	orientation?: "vertical" | "horizontal"
	entryColumns?: number
	/** The hover key (undefined = hover off, or a continuous variable). */
	highlightField?: string
}) => {
	const scale = legendStrokeScale(section.members.flatMap((m) => Object.values(m.widths)))
	const outline = section.members.find((m) => m.stroke === "outline")
	const widestOutline = outline ? (max(Object.values(outline.widths)) ?? 0) * scale : 0
	const radius = outlineSwatchRadius(swatchSize ?? 5, widestOutline)
	const entries = section.values.map((level) => ({
		level,
		props: thicknessSwatchProps({
			members: section.members,
			level,
			scale,
			radius,
			configs,
			ctx,
			opacity: defaultSwatchOpacity,
		}),
	}))
	if (orientation === "horizontal")
		return (
			<div className="flex flex-row flex-nowrap items-center gap-3">
				{entries.map((e) => (
					<EntryHoverWrap key={e.level} field={highlightField} value={e.level}>
						<div className="vc-legend-hentry flex flex-shrink-0 flex-row items-center gap-1.5">
							<ComposedSwatch {...e.props} />
							<span className="vc-legend-label whitespace-nowrap" data-legend-label={e.level}>
								{e.level}
							</span>
						</div>
					</EntryHoverWrap>
				))}
			</div>
		)
	// Swatches differ in size (thicker strokes, bigger boxes): one column,
	// the widest, so the labels line up.
	const col = swatchColumnWidth(entries.map((e) => composedSwatchSize(e.props)))
	return renderEntryList(
		entries.map((e) => (
			<EntryHoverWrap key={e.level} field={highlightField} value={e.level}>
				<div className="flex items-center gap-2" data-thickness-entry={e.level}>
					<SwatchCell minWidth={col}>
						<ComposedSwatch {...e.props} />
					</SwatchCell>
					<span className="min-w-0 truncate" data-legend-label={e.level}>
						{e.level}
					</span>
				</div>
			</EntryHoverWrap>
		)),
		entryColumns
	)
}
