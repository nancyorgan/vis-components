import { max } from "d3-array"
import { DEFAULT_SHAPE_CONFIG } from "../../../lib/channelConfig"
import { GlyphMark, resolveGlyph, stripNudge } from "../../../lib/customGlyphs"
import { DEFAULT_LEGEND_NEUTRAL_STROKE } from "../../../lib/labelsConfig"
import { orderCategories, type ThicknessFold } from "../../../lib/legendSections"
import { outlineSwatchRadius } from "../../../lib/thicknessLegend"
import { uniqueValues } from "../../../lib/uniqueFieldValues"
import { makeShapeIndexer } from "../../../lib/scales"
import { swatchGlyphBox } from "../../../lib/swatchBox"
import { EntryHoverWrap, renderEntryList, SwatchCell } from "./swatches"
import type { LegendProps } from "./types"

export const ShapeLegend = ({
	type,
	values,
	configs,
	pinnedOrder,
	legendFillColor,
	legendStrokeColor,
	neutralStroke = DEFAULT_LEGEND_NEUTRAL_STROKE,
	legendStrokeWidth,
	orientation = "vertical",
	defaultSwatchOpacity = 1,
	entryColumns,
	swatchSize,
	highlightField,
	thickness,
}: LegendProps & {
	legendFillColor: string | null | undefined
	legendStrokeColor: string | null | undefined
	/** The theme's stroke for a legend glyph with no color encoding
	 *  (`resolveLegendNeutralStroke`): the outline while the visual sets
	 *  none of its own. */
	neutralStroke?: string
	/** `shapeLegendStrokeWidth`; null / undefined = 1px. */
	legendStrokeWidth?: number | null
	defaultSwatchOpacity?: number
	/** Glyph radius (px) from the Legend panel's Shape swatch size control
	 *  (`swatchSizes.shape`). `null` / undefined = the historical 5. */
	swatchSize?: number | null
	/** The marks' outline thickness varying by this variable
	 *  (`SingleSection.thickness`): each glyph outlined at its level's
	 *  thickness, every glyph grown alike so the fill shows inside the
	 *  thickest (`lib/thicknessLegend`). */
	thickness?: ReadonlyArray<ThicknessFold>
}) => {
	const unique = orderCategories(uniqueValues(values, { type }), type, pinnedOrder)
	const indexer = makeShapeIndexer(values, type, configs.shape)
	const outlineColor =
		configs.shape?.outlineColor ?? DEFAULT_SHAPE_CONFIG.outlineColor
	const fillOverrides = configs.shape?.fillOverrides ?? {}
	const strokeOverrides = configs.shape?.strokeOverrides ?? {}
	// Fallback fill/stroke for the legend swatches. The legend doesn't
	// know which hue color to inherit when shape and hue encode different
	// fields (no single answer), so we read a user-set legend-level color
	// or fall back to a default.
	//
	// Default fill is NEUTRAL LIGHT GRAY (#9ca3af, ~Tailwind gray-400).
	// The historic default was a light blue (#4f8eda) which made the
	// legend look like the shape was encoding a color, even when no hue
	// channel was mapped — a neutral default makes the lack of a color
	// encoding visually obvious.
	//
	// Default stroke is a DARK contrast: the theme's stroke for a legend
	// glyph with no color encoding (`resolveLegendNeutralStroke`, #1f2937
	// unless the theme sets one). The chart's `outlineColor` defaults to
	// "#ffffff" (white) so chart marks contrast against colored fills, but a
	// white stroke against a white legend background disappears entirely —
	// that was a separate bug.
	const fallbackFill = legendFillColor ?? "#9ca3af"
	const fallbackStroke = legendStrokeColor ?? neutralStroke
	void outlineColor
	const isHorizontal = orientation === "horizontal"
	// `vc-legend-hentry` / `vc-legend-label` let a fixed-width legend
	// (`.vc-legend-fixed-width`) shrink the cell and wrap the label.
	const cellClass = isHorizontal
		? "vc-legend-hentry flex flex-shrink-0 items-center gap-1.5"
		: "flex items-center gap-2"
	const labelClass = isHorizontal
		? "vc-legend-label whitespace-nowrap"
		: "min-w-0 truncate"
	// Swatch-size control: radius of each glyph. Every row shares one box so
	// the labels align, sized to the widest glyph among them — pointed
	// symbols reach past the radius (see `swatchGlyphBox`) — with a 16px
	// floor that keeps the default look unchanged.
	// A folded outline thickness draws at its TRUE width, however thick.
	const outlineFold = thickness?.find((f) => f.stroke === "outline")
	const strokeWidthOf = (v: string): number => outlineFold?.widths[v] ?? legendStrokeWidth ?? 1
	const widestStroke = max(unique, strokeWidthOf) ?? 1
	const r = outlineFold
		? outlineSwatchRadius(swatchSize ?? 5, widestStroke)
		: (swatchSize ?? 5)
	// Swatches render centered — nudged text glyphs would sit off-center in
	// (or clip out of) the box.
	const glyphOf = (v: string) =>
		stripNudge(resolveGlyph(indexer(v), configs.shape?.customGlyphs))
	const side = Math.max(
		16,
		max(unique, (v) => swatchGlyphBox(glyphOf(v), r, outlineFold ? strokeWidthOf(v) : 1)) ?? 16,
	)
	const rows = unique.map((v) => {
		const fillOverride = fillOverrides[v]
		const fill =
			fillOverride === "none" ? "none" : (fillOverride ?? fallbackFill)
		const stroke = strokeOverrides[v] ?? fallbackStroke
		return (
			<EntryHoverWrap key={v} field={highlightField} value={v}>
				<div className={cellClass}>
					<SwatchCell>
						<svg
							width={side}
							height={side}
							viewBox={`${-side / 2} ${-side / 2} ${side} ${side}`}
							aria-hidden="true"
							className="flex-shrink-0"
						>
							<GlyphMark
								glyph={glyphOf(v)}
								r={r}
								fill={fill}
								fillOpacity={fill === "none" ? 0 : defaultSwatchOpacity}
								stroke={stroke}
								strokeWidth={strokeWidthOf(v)}
							/>
						</svg>
					</SwatchCell>
					<span className={labelClass} data-legend-label={v}>
						{v}
					</span>
				</div>
			</EntryHoverWrap>
		)
	})
	return isHorizontal ? (
		<div className="flex flex-row flex-nowrap items-center gap-3">{rows}</div>
	) : (
		renderEntryList(rows, entryColumns)
	)
}
