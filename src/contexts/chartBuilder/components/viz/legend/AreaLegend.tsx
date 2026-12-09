import { scalePow } from "d3-scale"
import { DEFAULT_AREA_CONFIG } from "../../../lib/channelConfig"
import {
	buildLegendFormatter,
	defaultLegendFormatter,
	decorateOpenEndLabel,
	legendDataExtent,
	resolveLegendBreaks,
	resolveLegendChannelConfig,
	resolveLegendDomain,
} from "../../../lib/legendBreaks"
import {
	applyAreaScale,
	makeAreaScale,
	ordinalAreaCategories,
} from "../../../lib/scales"
import { GlyphMark, resolveGlyph, stripNudge } from "../../../lib/customGlyphs"
import { swatchGlyphBox } from "../../../lib/swatchBox"
import { SwatchCell } from "./swatches"
import type { LegendProps } from "./types"

export const AreaLegend = ({
	type,
	values,
	configs,
	pinnedOrder,
	channelCfg,
	swatchColor,
	swatchStroke,
	swatchShape = 0,
	swatchStrokeWidth = 1,
	orientation = "vertical",
	defaultSwatchOpacity = 1,
	proportionalSizeExponent,
}: LegendProps & {
	defaultSwatchOpacity?: number
	/** Glyph (`SHAPE_PALETTE` index or custom glyph) the size swatches
	 *  draw — the Legend panel's Size swatch shape, else the marks' shape.
	 *  Defaults to the circle. */
	swatchShape?: number
	/** Glyph outline width (px). Defaults to 1. */
	swatchStrokeWidth?: number
	/** Hierarchy modes: swatch radii mirror the layout's TRUE proportions —
	 * zero-anchored value^exponent scaled so the largest break fills the
	 * maxRadius budget — instead of the min→max px range mapping (which
	 * stretches a narrow data range across the full swatch ramp and
	 * promises size differences the chart correctly refuses to draw).
	 * `0.5` = area-true (√); `1` = packed circles' Scale-by-diameter.
	 * Undefined = the historical range mapping (bubble charts, where the
	 * marks themselves use it). Computed by the parent, which knows the
	 * mode. */
	proportionalSizeExponent?: number
}) => {
	const merged = resolveLegendChannelConfig(channelCfg)
	const domain = resolveLegendDomain(values, type, channelCfg) ?? undefined
	const dataExt = legendDataExtent(values, type)
	const scale =
		proportionalSizeExponent !== undefined
			? ({
					kind: "numeric" as const,
					scale: scalePow()
						.exponent(proportionalSizeExponent)
						.domain([0, domain?.[1] ?? dataExt?.[1] ?? 1])
						.range([
							0,
							configs.area?.maxRadius ?? DEFAULT_AREA_CONFIG.maxRadius,
						])
						.clamp(true),
				} satisfies ReturnType<typeof makeAreaScale>)
			: makeAreaScale(values, type, configs.area, domain, true, pinnedOrder)
	const color = swatchColor ?? "#4f8eda"
	const stroke = swatchStroke ?? "#ffffff"
	const strokeWidth = swatchStrokeWidth
	// Swatches render centered — strip any creation-time nudge.
	const glyph = stripNudge(resolveGlyph(swatchShape, configs.shape?.customGlyphs))
	// Box a glyph of radius r needs: the circle keeps its historical
	// 2r + 4 (24px floor); pointed symbols / thick outlines grow it.
	const isCircle = glyph.kind === "symbol" && glyph.idx === 0
	const boxOf = (r: number): number =>
		Math.max(
			24,
			Math.ceil(r * 2) + 4,
			isCircle
				? Math.ceil(r * 2 + strokeWidth + 2)
				: swatchGlyphBox(glyph, r, strokeWidth)
		)
	// Each swatch to draw: its radius + its label. Numeric fields sample
	// value breaks; a NON-numeric ordinal draws one swatch per category
	// (sized by the category's rank), so the size key reads the same way the
	// per-category sidebar editor does. The pinned level order (Fields
	// reorder) sets the rank, so rows list — and swatches grow — in that order.
	const ordinalCats =
		type === "ordinal" ? ordinalAreaCategories(values, pinnedOrder) : null
	let entries: Array<{ key: string; label: string; r: number }>
	if (ordinalCats) {
		entries = ordinalCats.map((c) => ({
			key: c,
			label: c,
			r: applyAreaScale(scale, c, type) ?? 4,
		}))
	} else {
		// Size legends historically showed 3 stops (lo/mid/hi); keep that as the
		// floor so a user typing breakCount=1 doesn't degenerate to a single
		// circle that reads as "show all marks at one size".
		const breaks = resolveLegendBreaks(values, type, channelCfg, 3, 3)
		if (breaks.length === 0) return null
		const fmt = buildLegendFormatter(merged.format, defaultLegendFormatter(breaks, type), {
		values: breaks,
		type,
	})
		entries = breaks.map((s, i) => ({
			key: String(s),
			label: decorateOpenEndLabel(fmt(s), i, breaks, dataExt),
			r: applyAreaScale(scale, s, type) ?? 4,
		}))
	}
	if (entries.length === 0) return null
	const maxR = entries.reduce((m, e) => Math.max(m, e.r), 4)
	const colWidth = boxOf(maxR)
	// The circle stays a plain <circle> (its historical markup); other
	// glyphs draw through GlyphMark like every shape swatch.
	const sizeGlyph = (r: number, cx: number, cy: number) =>
		isCircle ? (
			<circle
				cx={cx}
				cy={cy}
				r={r}
				fill={color}
				fillOpacity={0.8 * defaultSwatchOpacity}
				stroke={stroke}
				strokeWidth={strokeWidth === 1 ? undefined : strokeWidth}
			/>
		) : (
			<GlyphMark
				glyph={glyph}
				r={r}
				transform={`translate(${cx},${cy})`}
				fill={color}
				fillOpacity={0.8 * defaultSwatchOpacity}
				stroke={stroke}
				strokeWidth={strokeWidth}
			/>
		)
	if (orientation === "horizontal") {
		// Single row of swatches, NO wrap. The legend's outer container
		// expands to accommodate; horizontal layouts get a long row, not
		// a wrapped grid.
		return (
			<div className="flex flex-row flex-nowrap items-end gap-3">
				{entries.map((e) => (
					<div
						key={e.key}
						className="flex flex-shrink-0 flex-col items-center gap-1"
					>
						<svg
							width={boxOf(e.r)}
							height={boxOf(e.r)}
							aria-hidden="true"
						>
							{sizeGlyph(e.r, boxOf(e.r) / 2, boxOf(e.r) / 2)}
						</svg>
						<span data-legend-label={e.label}>{e.label}</span>
					</div>
				))}
			</div>
		)
	}
	// Vertical (stacked): one swatch per row, label sits to the right.
	// All circles share the same SVG width so labels align in a column.
	return (
		<div className="vc-legend-rows flex flex-col gap-1">
			{entries.map((e) => {
				const rowH = boxOf(e.r)
				return (
					<div key={e.key} className="flex items-center gap-2">
						<SwatchCell>
							<svg
								width={colWidth}
								height={rowH}
								aria-hidden="true"
								className="flex-shrink-0"
							>
								{sizeGlyph(e.r, colWidth / 2, rowH / 2)}
							</svg>
						</SwatchCell>
						<span className="min-w-0 truncate" data-legend-label={e.label}>
							{e.label}
						</span>
					</div>
				)
			})}
		</div>
	)
}
