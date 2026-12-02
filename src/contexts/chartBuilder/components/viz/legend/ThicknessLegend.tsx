import { max } from "d3-array"

import type { ChannelConfigs } from "../../../lib/channelConfig"
import { resolveGlyph } from "../../../lib/customGlyphs"
import type { ThicknessSection } from "../../../lib/legendSections"
import {
	markSwatchSize,
	reshapeMarkSwatch,
	type MarkSwatchSettings,
	type MarkSwatchSpec,
} from "../../../lib/markSwatch"
import {
	outlineSwatchRadius,
	type ThicknessLegendMember,
	type ThicknessSwatchPaint,
	type ThicknessStroke,
} from "../../../lib/thicknessLegend"
import { MarkSwatch } from "./MarkSwatch"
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

/** One level's swatch: each of the section's strokes at the level's TRUE
 *  thickness — a segment, or the line across the swatch with the marks'
 *  glyph (or rectangle) outlined behind it — through the same
 *  `ComposedSwatch` routes the other legends draw. Exported for the
 *  Legend's tests. */
export const thicknessSwatchProps = (args: {
	members: readonly Pick<ThicknessLegendMember, "stroke" | "widths">[]
	level: string
	/** The radius every glyph of the section draws at
	 *  (`outlineSwatchRadius`). */
	radius: number
	configs: ChannelConfigs
	ctx: ThicknessSwatchContext
	opacity: number
}): ComposedSwatchProps => {
	const { members, level, radius, configs, ctx, opacity } = args
	const { paint } = ctx
	const widthOf = (stroke: ThicknessStroke): number | null => {
		const m = members.find((x) => x.stroke === stroke)
		if (!m) return null
		return m.widths[level] ?? 0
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

/** One level's swatch as a mark swatch (`lib/markSwatch`), for a form the
 *  user picked: the marks' fill under an outline at the level's outline
 *  thickness, the line (or the segment) at its own — reshaped to the form,
 *  so the thickness shows as a line's width, or as the width of the outline
 *  around a rectangle or a glyph. */
export const thicknessMarkSpec = (args: {
	members: readonly Pick<ThicknessLegendMember, "stroke" | "widths">[]
	level: string
	size: number
	configs: ChannelConfigs
	ctx: ThicknessSwatchContext
	opacity: number
}): MarkSwatchSpec => {
	const { members, level, size, configs, ctx, opacity } = args
	const { paint } = ctx
	const widthOf = (stroke: ThicknessStroke): number | null => {
		const m = members.find((x) => x.stroke === stroke)
		return m ? (m.widths[level] ?? 0) : null
	}
	const outline = widthOf("outline")
	const line = widthOf("line")
	const segment = widthOf("segment")
	const spec: MarkSwatchSpec = { size }
	if (outline !== null) {
		const glyphIdx = configs.defaultShape ?? 0
		const ring = { stroke: paint.outline, strokeWidth: outline, strokeOpacity: opacity }
		if (ctx.glyphMarks)
			spec.glyph = {
				idx: glyphIdx,
				glyph: resolveGlyph(glyphIdx, configs.shape?.customGlyphs),
				r: size,
				fill: paint.fill,
				fillOpacity: opacity,
				...ring,
			}
		else spec.body = { fill: paint.fill, fillOpacity: opacity, ...ring }
	}
	if (line !== null)
		(spec.lines ??= []).push({
			stroke: paint.line,
			opacity,
			width: line,
			dash: paint.lineDash,
			cap: paint.lineCap,
		})
	if (segment !== null)
		(spec.lines ??= []).push({ stroke: paint.segment, opacity, width: segment, dash: null, cap: paint.segmentCap })
	return spec
}

/** A thickness legend section's entries (`lib/thicknessLegend`): one per
 *  level of its variable, in the order the Size section lists them (flipped
 *  with the other lists on stacked bars), each swatch drawing its strokes
 *  at the level's true thickness — as the marks look, or in the form the
 *  user picked (`swatch`). */
export const ThicknessLegend = ({
	section,
	configs,
	ctx,
	swatchSize,
	swatch = null,
	defaultSwatchOpacity = 1,
	reverseCategorical = false,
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
	/** The section's swatch settings (`MarkSwatchSettings`); null = the
	 *  marks as they look, at `swatchSize`. */
	swatch?: MarkSwatchSettings | null
	defaultSwatchOpacity?: number
	reverseCategorical?: boolean
	orientation?: "vertical" | "horizontal"
	entryColumns?: number
	/** The hover key (undefined = hover off, or a continuous variable). */
	highlightField?: string
}) => {
	const size = swatch?.size ?? swatchSize ?? 5
	const outline = section.members.find((m) => m.stroke === "outline")
	const widestOutline = outline ? (max(Object.values(outline.widths)) ?? 0) : 0
	const radius = outlineSwatchRadius(size, widestOutline)
	const levels = reverseCategorical ? [...section.values].reverse() : section.values
	const natural = !swatch || swatch.form === swatch.natural
	const glyphOf = (idx: number) => resolveGlyph(idx, configs.shape?.customGlyphs)
	const entries = levels.map((level) => {
		if (natural) {
			const props = thicknessSwatchProps({
				members: section.members,
				level,
				radius,
				configs,
				ctx,
				opacity: defaultSwatchOpacity,
			})
			return {
				level,
				node: <ComposedSwatch {...props} swatchSize={size} />,
				w: composedSwatchSize({ ...props, swatchSize: size }).w,
			}
		}
		const spec = reshapeMarkSwatch(
			thicknessMarkSpec({
				members: section.members,
				level,
				// A glyph grows with the thickest outline so its fill shows.
				size: radius,
				configs,
				ctx,
				opacity: defaultSwatchOpacity,
			}),
			swatch.form,
			glyphOf
		)
		return { level, node: <MarkSwatch spec={spec} />, w: markSwatchSize(spec).w }
	})
	if (orientation === "horizontal")
		return (
			<div className="flex flex-row flex-nowrap items-center gap-3">
				{entries.map((e) => (
					<EntryHoverWrap key={e.level} field={highlightField} value={e.level}>
						<div className="vc-legend-hentry flex flex-shrink-0 flex-row items-center gap-1.5">
							{e.node}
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
	const col = swatchColumnWidth(entries.map((e) => ({ w: e.w })))
	return renderEntryList(
		entries.map((e) => (
			<EntryHoverWrap key={e.level} field={highlightField} value={e.level}>
				<div className="flex items-center gap-2" data-thickness-entry={e.level}>
					<SwatchCell minWidth={col}>{e.node}</SwatchCell>
					<span className="min-w-0 truncate" data-legend-label={e.level}>
						{e.level}
					</span>
				</div>
			</EntryHoverWrap>
		)),
		entryColumns
	)
}
