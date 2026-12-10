import { useEffect, useRef } from "react"
import { useAtomValue, useSetAtom } from "jotai"
import { chunkColumns } from "../../../lib/legendLayout"
import {
	DEFAULT_LEGEND_CONFIG,
	DEFAULT_TOOLTIP_CONFIG,
	type GradientBarStyle,
	resolveGradientBarStyle,
} from "../../../lib/labelsConfig"
import {
	currentRenderedGradientBarLengthAtom,
	currentTooltipConfigAtom,
	hoveredLegendEntryAtom,
} from "../../../store/atoms"

/** Wraps a single categorical legend entry so hovering it publishes
 * `{ field, value }` to `hoveredLegendEntryAtom` — the plot renderers read
 * that and highlight matching marks (the "hover over legend to highlight visual
 * elements" option). The wrapper also fades the OTHER legend entries to match
 * the marks when "Fade other elements" is on, so the legend and chart read as
 * one gesture. When `field` is undefined (feature off, or a quantitative/slot
 * section) it renders the entry untouched. */
export const EntryHoverWrap = ({
	field,
	value,
	children,
}: {
	field: string | undefined
	value: string
	children: React.ReactNode
}) => {
	const hovered = useAtomValue(hoveredLegendEntryAtom)
	const setHovered = useSetAtom(hoveredLegendEntryAtom)
	const cfg = { ...DEFAULT_TOOLTIP_CONFIG, ...useAtomValue(currentTooltipConfigAtom) }
	if (!field) return <>{children}</>
	const fadeOn = (cfg.hoverEnabled ?? true) && (cfg.hoverFade ?? true)
	const isThisHovered =
		hovered !== null && hovered.field === field && hovered.value === value
	// Fade this entry when SOMETHING else is hovered (in this legend or another
	// section) and fade is on — mirroring the marks' fade so the two agree.
	const faded = fadeOn && hovered !== null && !isThisHovered
	const fadedOpacity =
		1 - Math.min(Math.max(cfg.hoverFadeAmount ?? 0.85, 0), 1)
	return (
		<div
			onMouseEnter={() => setHovered({ field, value })}
			onMouseLeave={() => setHovered(null)}
			style={{
				opacity: faded ? fadedOpacity : 1,
				transition: "opacity 120ms ease",
			}}
		>
			{children}
		</div>
	)
}

/** Lay `groups` out as side-by-side flex columns. Each column hugs its own
 * content width (so columns can differ in width and sit close together), and
 * the gap between them is a NEGATIVE-capable `marginLeft` driven by the
 * `--vc-legend-col-gap` CSS variable the parent `Legend` sets from the user's
 * "Column gap" control (`margin` accepts negative values, unlike CSS
 * `column-gap`, which is why this uses flex rather than multi-column). Columns
 * keep `min-w-0` so their labels truncate gracefully only when the whole legend
 * is squeezed against its viewport cap. */
export const LegendColumns = ({
	groups,
	stackGapClass = "gap-1",
	rowList = true,
}: {
	groups: React.ReactNode[][]
	stackGapClass?: string
	/** The columns hold legend ENTRY rows (default) — their gap follows a
	 *  fixed "Legend height". `false` for columns of whole sections. */
	rowList?: boolean
}) => (
	<div className="flex flex-row items-start">
		{groups.map((group, ci) => (
			<div
				// eslint-disable-next-line react/no-array-index-key -- columns are positional chunks; never reordered
				key={ci}
				className={`flex min-w-0 flex-col ${stackGapClass}${rowList ? " vc-legend-rows" : ""}`}
				style={ci > 0 ? { marginLeft: "var(--vc-legend-col-gap, 24px)" } : undefined}
			>
				{group}
			</div>
		))}
	</div>
)

/** The column a legend entry's swatch graphic sits in. Sized by the
 * `--vc-legend-swatch-col` CSS variable (see `.vc-swatch-cell`), which the
 * legend publishes — as the widest swatch across ALL its sections — whenever
 * ≥2 sections stack vertically, so every section's swatches center on one
 * shared vertical axis and the labels line up. With the variable unset the
 * cell hugs its graphic (no visual change). `minWidth` lets a sub-legend keep
 * its own per-section column floor (e.g. area-sized swatches). A `div` (not a
 * `span`) so label queries that walk a legend's spans don't pick up the cell. */
export const SwatchCell = ({
	minWidth,
	children,
}: {
	minWidth?: number | null
	children: React.ReactNode
}) => (
	<div className="vc-swatch-cell" style={minWidth ? { minWidth } : undefined}>
		{children}
	</div>
)

/** Render a categorical entry list: a single stacked column normally, or
 * content-hugging flex columns when `cols > 1`. */
export const renderEntryList = (
	rows: React.ReactNode[],
	cols?: number,
): React.ReactElement =>
	cols && cols > 1 ? (
		<LegendColumns groups={chunkColumns(rows, cols)} />
	) : (
		<div className="vc-legend-rows flex flex-col gap-1">{rows}</div>
	)

/** Fallback style for callers (smoke tests prop-driving the sub-legends)
 * that don't thread the legend config's gradient-bar options through: the
 * built-in defaults, no theme. The real legend (`Legend.tsx`) always passes
 * the visual → theme → built-in resolution. */
export const DEFAULT_GRADIENT_BAR_STYLE: GradientBarStyle =
	resolveGradientBarStyle(DEFAULT_LEGEND_CONFIG, {})

export type GradientRampStop = {
	/** Proportional position along the bar, 0 (lo) → 1 (hi). */
	t: number
	color: string
	label: string
	key: number
}

/** The quantitative color legend's gradient strip: the bar itself, optional
 * tick marks at each break stop, and the break labels. Shared by the
 * hue-only combined section and ColorLegend so the two bar render paths can't
 * drift. Vertical bars run hi-on-top (`to top`) so reading top-to-bottom
 * matches a y-axis; horizontal bars run lo-on-left. */
export const GradientBarRamp = ({
	stops,
	cssStops,
	orientation,
	barStyle,
}: {
	stops: GradientRampStop[]
	/** Optional denser sampling for the CSS gradient only (see
	 * `sampleRampCssStops`); ticks/labels always render from `stops`. */
	cssStops?: { t: number; color: string }[]
	orientation: "vertical" | "horizontal"
	barStyle: GradientBarStyle
}) => {
	const {
		length,
		thickness,
		radius,
		tickLength,
		tickThickness,
		tickColor,
		borderWidth,
		borderColor,
	} = barStyle
	const hasTicks = tickLength > 0 && tickThickness > 0
	const isVertical = orientation === "vertical"
	// The border is drawn OUTSIDE the ramp: the bar's border-box grows
	// by `borderWidth` on every side, and the tick / label tracks inset by
	// the same amount so their 0% / 100% still line up with the gradient's
	// ends rather than the border's outer edge.
	const border =
		borderWidth > 0 ? { border: `${borderWidth}px solid ${borderColor}` } : undefined
	const inset = borderWidth
	// Publish the rendered RAMP length (px along the bar's axis, border
	// excluded — `client*` stops at the padding box) after every render so
	// the Legend panel's "Bar length" input can placeholder the auto size
	// and step from it ([[auto-input-step-from-displayed]]) instead of
	// jumping to 0 on the first spinner press. Last ramp wins when several
	// render — they share the legend's orientation + config, so their
	// lengths agree in practice.
	const barRef = useRef<HTMLDivElement | null>(null)
	const setRenderedLength = useSetAtom(currentRenderedGradientBarLengthAtom)
	useEffect(() => {
		const el = barRef.current
		if (!el) return
		const px = isVertical ? el.clientHeight : el.clientWidth
		if (px > 0) setRenderedLength(Math.round(px))
	})
	const gradientDirection = isVertical ? "to top" : "to right"
	const gradientCss = `linear-gradient(${gradientDirection}, ${(
		cssStops ?? stops
	)
		.map((s) => `${s.color} ${s.t * 100}%`)
		.join(", ")})`
	if (isVertical) {
		const align = barStyle.labelAlign ?? "left"
		// A fixed length pins the bar (and the label column tracking it);
		// auto keeps the historical stretch-with-siblings minimum.
		const sizing =
			length !== null
				? { height: `${length}px` }
				: { minHeight: "8rem" as const }
		// Bar outer size = ramp + border on each side (border-box).
		const barSizing =
			length !== null
				? { height: `${length + 2 * inset}px` }
				: { minHeight: `calc(8rem + ${2 * inset}px)` }
		// Tick + label tracks span only the ramp, not the border.
		const trackInset = { marginTop: inset, marginBottom: inset }
		return (
			<div className="flex flex-row items-stretch">
				<div
					ref={barRef}
					className="flex-shrink-0"
					style={{
						background: gradientCss,
						borderRadius: radius,
						width: thickness + 2 * inset,
						...barSizing,
						...border,
					}}
				/>
				{hasTicks && (
					<div
						className="relative flex-shrink-0"
						style={{ width: tickLength, ...trackInset }}
						aria-hidden="true"
					>
						{stops.map((s) => (
							<div
								key={s.key}
								className="absolute left-0"
								style={{
									bottom: `calc(${s.t * 100}% - ${tickThickness / 2}px)`,
									width: tickLength,
									height: tickThickness,
									background: tickColor,
								}}
							/>
						))}
					</div>
				)}
				<div className="relative ml-2 flex flex-col" style={{ ...sizing, ...trackInset }}>
					{/* Invisible zero-height in-flow copies give the column the
					 *  width of its widest label, so the absolutely-positioned
					 *  visible labels below can align (left/center/right) within
					 *  a real box instead of shrink-wrapping at the left edge. */}
					{stops.map((s) => (
						<div
							key={s.key}
							className="invisible h-0 overflow-hidden whitespace-nowrap"
							aria-hidden="true"
						>
							{s.label}
						</div>
					))}
					{/* Each label sits at its proportional break position,
					 *  measured from the BOTTOM (hi-on-top matches the `to top`
					 *  gradient). translate-y-1/2 drops the label by half its own
					 *  height so its vertical center lands exactly on the tick. */}
					{stops.map((s) => (
						<span
							key={s.key}
							className="absolute left-0 right-0 translate-y-1/2 whitespace-nowrap"
							style={{
								bottom: `${s.t * 100}%`,
								textAlign: align,
							}}
						>
							{s.label}
						</span>
					))}
				</div>
			</div>
		)
	}
	const align = barStyle.labelAlign ?? "center"
	// Anchor each label's left edge / center / right edge at its break stop.
	const labelTranslate =
		align === "left" ? "" : align === "right" ? "-translate-x-full" : "-translate-x-1/2"
	return (
		<div
			className={
				length !== null ? "flex flex-col" : "flex w-full min-w-32 flex-col"
			}
			// Fixed length is the RAMP's; the border adds to it on both ends
			// (auto stretches to the legend's width, ramp = width − 2·border).
			style={length !== null ? { width: `${length + 2 * inset}px` } : undefined}
		>
			<div
				ref={barRef}
				className="w-full"
				style={{
					background: gradientCss,
					borderRadius: radius,
					height: thickness + 2 * inset,
					...border,
				}}
			/>
			{hasTicks && (
				<div
					className="relative"
					style={{ height: tickLength, marginLeft: inset, marginRight: inset }}
					aria-hidden="true"
				>
					{stops.map((s) => (
						<div
							key={s.key}
							className="absolute top-0"
							style={{
								left: `calc(${s.t * 100}% - ${tickThickness / 2}px)`,
								width: tickThickness,
								height: tickLength,
								background: tickColor,
							}}
						/>
					))}
				</div>
			)}
			<div
				className="relative mt-1 h-5"
				style={{ marginLeft: inset, marginRight: inset }}
			>
				{stops.map((s) => (
					<span
						key={s.key}
						className={`absolute whitespace-nowrap ${labelTranslate}`}
						style={{ left: `${s.t * 100}%` }}
					>
						{s.label}
					</span>
				))}
			</div>
		</div>
	)
}
