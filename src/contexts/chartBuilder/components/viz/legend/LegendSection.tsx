import { useLayoutEffect, useRef, useState } from "react"
import { useAtomValue } from "jotai"
import type { ChannelConfigs } from "../../../lib/channelConfig"
import {
	type FontConfig,
	type GradientBarStyle,
	type LegendChannelConfig,
	type LegendSwatchShape,
	type QuantitativeLegendChannel,
} from "../../../lib/labelsConfig"
import { sectionSwatchKey, slotLegendTitle, type SectionInfo } from "../../../lib/legendSections"
import { uniqueValues } from "../../../lib/uniqueFieldValues"
import { applyHueScale, makeHueScale } from "../../../lib/scales"
import { currentFieldLevelOrdersAtom } from "../../../store/atoms"
import { useThemeInkFallback } from "../../../store/useThemeInkFallback"
import { AngleLegend } from "./AngleLegend"
import { AreaLegend } from "./AreaLegend"
import { CombinedGroupLegend } from "./CombinedGroupLegend"
import { IntervalLegend, WithIntervalLine } from "./IntervalLegend"
import { ColorLegend } from "./ColorLegend"
import { LengthLegend } from "./LengthLegend"
import { OpacityLegend } from "./OpacityLegend"
import { PatternLegend } from "./PatternLegend"
import type { SegmentPatternContext } from "../../../lib/segmentPattern"
import { ShapeLegend } from "./ShapeLegend"
import { PartLegend, WithLayerLooks, WithPartLooks, type PartSwatchContext } from "./PartLegend"
import { ThicknessLegend, type ThicknessSwatchContext } from "./ThicknessLegend"
import type { MarkSwatchSettings } from "../../../lib/markSwatch"
import { DEFAULT_GRADIENT_BAR_STYLE } from "./swatches"

export type LegendSectionProps = {
	section: SectionInfo
	configs: ChannelConfigs
	textFontSize: number
	/** Body-text weight/italic/underline (mirror the title styling for
	 * legend swatch labels). `textWeight` unset = the browser default. */
	textWeight?: number
	textItalic?: boolean
	textUnderline?: boolean
	/** How each entry's LABEL text aligns within its row (Legend panel →
	 * "Legend text" → Align). `null` / undefined keeps the historical
	 * layout, where the label cell hugs its text beside the swatch; any
	 * value makes the cell fill the rest of the row (`.vc-legend-text-align`)
	 * so center / right have room to move. */
	entryTextAlign?: "left" | "center" | "right" | null
	titleOverride?: string
	titleFont: FontConfig
	titleAlignment?: "left" | "center" | "right"
	/** Per-legend title x/y pixel nudge (mirrors chart/axis title offsets).
	 * `+x` shifts the title right, `+y` down. Applied as a CSS transform so
	 * it does not reflow the legend box. */
	titleOffset?: { x?: number; y?: number }
	reverseCategorical: boolean
	orientation: "vertical" | "horizontal"
	gradientLegendStyle?: "bar" | "swatches"
	/** Resolved gradient-bar display options (length / radius / ticks /
	 * label alignment) from the legend config. Only consulted when a
	 * quantitative color section renders in `"bar"` style. */
	gradientBarStyle?: GradientBarStyle
	legendFillColor?: string | null
	legendStrokeColor?: string | null
	legendStrokeWidth?: number | null
	connectionMapped?: boolean
	/** Filled radar: the swatch stands for the series POLYGON, so pattern
	 *  tiles resolve from the Pattern menu's separate "Polygon fill" state
	 *  (`pattern.polygonOverrides` / `defaultPolygonPattern`, opt-in per
	 *  category) and the line-dash overlay is dropped. Computed by the
	 *  parent, where the chart mode is resolved. */
	polygonPatternFill?: boolean
	/** Scatter line segments (no connection): the pattern swatches draw as
	 *  segments — tile-stroked or dashed per the Pattern menu's Segments
	 *  toggle. Computed by the parent, where the chart mode is resolved. */
	segmentSwatch?: SegmentPatternContext | null
	/** Per-quantitative-channel break + format overrides. Sparse: only
	 * channels the user has touched appear here; missing channels resolve
	 * to defaults via `resolveLegendChannelConfig`. */
	channelLegendCfgs?: Partial<Record<QuantitativeLegendChannel, LegendChannelConfig>>
	/** Color used for the length / angle / area / opacity legend
	 * swatches when they render as standalone sections. `null` / undefined
	 * uses the historical `#4f8eda`. */
	auxSwatchColor?: string | null
	/** Border (stroke) color for the area (size) legend swatch circles.
	 * `null` / undefined uses the historical white outline. */
	auxSwatchStroke?: string | null
	/** The theme's default legend-swatch color, WITHOUT the per-visual
	 * `auxLegendSwatchColor` override folded in. No-hue sections that don't
	 * host an aux-painted channel (e.g. a pattern-only legend) rest on this
	 * so they follow the theme but not another legend's swatch-color picker. */
	themeSwatchColor?: string | null
	/** The theme's stroke for a legend glyph with no color encoding
	 * (`resolveLegendNeutralStroke`), WITHOUT any per-visual override: the
	 * standalone Shape legend's outline unless the visual sets its own. */
	neutralStroke?: string
	/** Standalone-pattern swatch overrides (LegendConfig.patternLegendBgColor
	 * / patternLegendInkColor). Only consulted when the section draws pattern
	 * tiles WITHOUT a hue color — with hue mapped the swatch follows the hue
	 * scale as a faithful key. */
	patternLegendBgColor?: string | null
	patternLegendInkColor?: string | null
	/** Whether the chart mode (areas-x / areas-y / radar) exposes a separate
	 *  line/outline palette — drives the ColorLegend split-outline rendering.
	 *  Computed by the parent, where the chart mode is resolved (modeDef is
	 *  not in scope inside this component). */
	splitOutlineEligible?: boolean
	/** An area chart: its Line is the layers' edge, so a Color section's
	 *  swatches are areas bordered by it (its color and thickness). */
	areaEdges?: boolean
	/** Hierarchy modes: the size (area) legend renders swatch radii in the
	 *  chart's TRUE proportions — value^exponent, zero-anchored — instead
	 *  of the min→max px range mapping. `0.5` = area-true; `1` = packed
	 *  circles' Scale-by-diameter. Undefined = historical mapping (bubble
	 *  charts). Computed by the parent, same reason as
	 *  `splitOutlineEligible`. */
	proportionalSizeExponent?: number
	/** `SHAPE_PALETTE` index drawn for each hue (color) legend swatch
	 *  instead of the default rectangle. `null` / undefined keeps the
	 *  rectangle. */
	hueSwatchShape?: LegendSwatchShape
	/** Bar or swatches for a lone continuous Saturation / Brightness /
	 *  Opacity legend (resolveRampLegendStyle); null for every other
	 *  section. */
	rampStyle?: "bar" | "swatches" | null
	/** Symbol radius (px) for hue swatch shapes. `null` / undefined → 5. */
	hueSwatchSize?: number | null
	/** Glyph radius (px) for SHAPE-channel swatches (`swatchSizes.shape`),
	 *  consumed by the standalone shape legend and by combined sections that
	 *  draw per-category shape glyphs. `null` / undefined = default. */
	shapeSwatchSize?: number | null
	/** User-chosen outline drawn around color swatches (`swatchOutlineColor` /
	 *  `swatchOutlineWidth`). The parent resolves it to `null` when the
	 *  outline-color encoding is mapped — the swatch strokes are then a
	 *  faithful key for that encoding. */
	swatchOutline?: { color: string; width: number } | null
	/** Opacity applied to swatch graphics (not labels) so they match marks
	 *  drawn at the global `defaultOpacity` when opacity isn't encoded. `1`
	 *  when opacity IS encoded (the opacity legend shows the real values). */
	defaultSwatchOpacity?: number
	/** When >1, a categorical section's entry rows wrap across this many CSS
	 * columns instead of a single stack (the "one legend → N columns" case).
	 * Undefined / 1 keeps the classic single vertical list. */
	entryColumns?: number
	/** Encoded field name for legend-hover highlighting. When set, each
	 * categorical entry publishes `{ field, value }` on hover so the plots dim
	 * non-matching marks. Undefined disables the behavior for this section. */
	highlightField?: string
	/** ≥2 stacked legends: pin this section's entry block to the legend's
	 * left edge instead of following the title alignment, so the swatch
	 * columns of every section line up vertically (paired with the shared
	 * `--vc-legend-swatch-col` width the legend publishes). The title keeps
	 * its own alignment. */
	alignEntriesStart?: boolean
	/** How a thickness legend draws the chart's strokes (its own section, or
	 *  folded into this one's swatches — `lib/thicknessLegend`). */
	thicknessCtx?: ThicknessSwatchContext | null
	/** Point markers sit on the chart's line: a line thickness folded into a
	 *  swatch draws the point glyph across it. */
	thicknessPoints?: boolean
	/** How a part legend draws the chart's parts (its own section, or drawn
	 *  through this one's swatches — `lib/partLegend`). */
	partCtx?: PartSwatchContext | null
	/** A mark legend's own section (interval, thickness, part): its swatch
	 *  settings (`lib/markSwatch`) — the form the user picked, the size, the
	 *  outline. Null for every other section. */
	markSwatch?: MarkSwatchSettings | null
	/** A line chart: its line drawn through each glyph (lib/legendSwatch). */
	lineThrough?: boolean
	/** The chart's line thickness, where a swatch draws its line. */
	chartLineWidth?: number | null
}

export const LegendSection = ({
	section,
	configs,
	textFontSize,
	textWeight,
	textItalic,
	textUnderline,
	entryTextAlign = null,
	titleOverride,
	titleFont,
	titleAlignment = "center",
	titleOffset,
	reverseCategorical,
	orientation,
	gradientLegendStyle = "bar",
	gradientBarStyle = DEFAULT_GRADIENT_BAR_STYLE,
	legendFillColor,
	legendStrokeColor,
	legendStrokeWidth,
	connectionMapped = false,
	polygonPatternFill = false,
	segmentSwatch = null,
	channelLegendCfgs,
	auxSwatchColor,
	auxSwatchStroke,
	themeSwatchColor = null,
	neutralStroke,
	patternLegendBgColor = null,
	patternLegendInkColor = null,
	splitOutlineEligible = false,
	areaEdges = false,
	proportionalSizeExponent,
	hueSwatchShape,
	rampStyle = null,
	hueSwatchSize,
	shapeSwatchSize = null,
	swatchOutline = null,
	defaultSwatchOpacity = 1,
	entryColumns,
	highlightField,
	alignEntriesStart = false,
	thicknessCtx = null,
	thicknessPoints = false,
	partCtx = null,
	markSwatch = null,
	lineThrough = false,
	chartLineWidth = null,
}: LegendSectionProps) => {
	const { field, type, values } = section
	// User-pinned level ordering for this section's field (Fields reorder
	// UI). Passed to each categorical sub-legend so its entries list in the
	// same order the axis / marks already use.
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	// Cross-palette pattern-ink table — keeps swatch inks matching marks
	// whose hue override borrows a swatch from another theme palette.
	const themeInkFallback = useThemeInkFallback()
	const pinnedOrder = levelOrders[field]
	// Slot sections title with the feature's name ("Rug" / "Density Curve") by
	// default, not the field name — the section is "the rug, colored by <field>".
	// One that other slot legends folded into (the rug AND the density curve
	// colored alike by the field) describes the variable itself, so it titles
	// with the field name like a combined section does.
	const titleFallback =
		section.kind === "slot" && !section.coalesced?.length
			? slotLegendTitle(section)
			: field
	// Three-state legend title: `undefined` = not customized → field/feature
	// name; `""` = user cleared it → no header drawn; other = custom text.
	const header = titleOverride === undefined ? titleFallback : titleOverride
	const textAlign: "left" | "center" | "right" =
		titleAlignment === "left"
			? "left"
			: titleAlignment === "right"
				? "right"
				: "center"
	// A LEFT-aligned title lines up with the entry LABELS (the text beside
	// each swatch), not the swatch graphics — otherwise the title floats to
	// the left of the text column and reads misaligned. The label-start x is
	// measured from the rendered entries (first `.vc-swatch-cell` → its label
	// sibling) rather than computed, so every swatch kind / size / shared
	// swatch-column width stays exact; sections with no swatch column
	// (gradient bars, label-under-swatch groups) measure no cell and keep
	// indent 0. Exports capture live layout rects, so the indent carries
	// through unchanged.
	const entriesRef = useRef<HTMLDivElement | null>(null)
	const [titleIndent, setTitleIndent] = useState(0)
	useLayoutEffect(() => {
		if (titleAlignment !== "left") return
		const el = entriesRef.current
		if (!el) return
		const label = el.querySelector(".vc-swatch-cell")?.nextElementSibling
		setTitleIndent(
			label
				? Math.max(
						0,
						Math.round(
							label.getBoundingClientRect().left -
								el.getBoundingClientRect().left
						)
					)
				: 0
		)
		// The label-start x is (swatch column width + row gap): the column
		// tracks the section's swatch graphics (shape / size / area·length
		// ranges via `configs`) or, stacked with other legends, the shared
		// `--vc-legend-swatch-col` width — whose inputs all arrive through
		// these same props (`alignEntriesStart` flips with the stacking).
		// Text metrics don't move it, so font props aren't deps.
	}, [
		titleAlignment,
		section,
		configs,
		orientation,
		entryColumns,
		gradientLegendStyle,
		connectionMapped,
		hueSwatchShape,
		hueSwatchSize,
		shapeSwatchSize,
		alignEntriesStart,
		markSwatch,
	])
	// Children hug their own width (no flex stretch) so the alignment also
	// positions the swatch/gradient block relative to a WIDER title — a long
	// centered title gets the legend content centered beneath it instead of
	// pinned left. `textAlign` still aligns lines within a multi-line title.
	const alignItems: "flex-start" | "center" | "flex-end" =
		titleAlignment === "left"
			? "flex-start"
			: titleAlignment === "right"
				? "flex-end"
				: "center"
	// Each sub-legend honors `orientation` directly so its swatches lay
	// out in the right axis (vertical = stacked rows, horizontal = single
	// row) WITHOUT wrapping. No CSS override needed. The one add-on is the
	// user's entry-label alignment, which needs the label cells to grow (see
	// `.vc-legend-text-align`) before `textAlign` can move anything.
	// `vc-legend-entries` is a marker, not styling — it names the entry block
	// for the alignment rule below and for tests / capture code that need to
	// find it without walking the swatch tree upward.
	const innerClass = entryTextAlign
		? "vc-legend-entries vc-legend-text-align"
		: "vc-legend-entries"
	return (
		// `gap-2.5` (10 px) puts a comfortable air-gap between the section
		// title and the legend content below it — `gap-1.5` (6 px) crowded
		// the title against the top of a gradient bar.
		// data-legend-section-key: the key this section's swatch settings
		// live under — the Legend panel's Swatch entry for it carries the
		// same key (`data-swatch-entry-key`), which the swatch contract test
		// pairs up.
		<div
			className="flex flex-col gap-2.5"
			style={{ alignItems }}
			data-legend-section-key={sectionSwatchKey(section)}
		>
			{header !== "" && (
				// data-legend-title: `Legend` measures these blocks to lift a
				// top-anchored legend by the height its wrapped titles add
				// (`measureLegendTitleGrowth`), so a title grows up, not down.
				<div
					data-legend-title
					className="font-medium"
					style={{
						fontSize: titleFont.size,
						fontFamily: titleFont.family,
						color: titleFont.color,
						textAlign,
						whiteSpace: "pre-line",
						paddingLeft:
							titleAlignment === "left" && titleIndent > 0
								? titleIndent
								: undefined,
						fontWeight: titleFont.weight ?? undefined,
						fontStyle: titleFont.italic ? "italic" : undefined,
						textDecoration: titleFont.underline ? "underline" : undefined,
						transform:
							titleOffset && (titleOffset.x || titleOffset.y)
								? `translate(${titleOffset.x ?? 0}px, ${titleOffset.y ?? 0}px)`
								: undefined,
					}}
				>
					{header}
				</div>
			)}
			<div
				ref={entriesRef}
				className={innerClass}
				style={{
					fontSize: textFontSize,
					fontWeight: textWeight ?? undefined,
					fontStyle: textItalic ? "italic" : undefined,
					textDecoration: textUnderline ? "underline" : undefined,
					textAlign: entryTextAlign ?? undefined,
					// Multiple stacked legends: the entry block pins to the
					// legend's left edge (overriding the title-driven
					// `alignItems`) so every section's swatch column shares one
					// vertical axis. The title keeps its own alignment.
					alignSelf: alignEntriesStart ? "flex-start" : undefined,
				}}
			>
				{section.kind === "combined" &&
					(() => {
						const combined = (
							intervalLineFor?: Parameters<typeof CombinedGroupLegend>[0]["intervalLineFor"],
							partLooksFor?: Parameters<typeof CombinedGroupLegend>[0]["partLooksFor"],
							layerLookFor?: Parameters<typeof CombinedGroupLegend>[0]["layerLookFor"]
						) => (
							<CombinedGroupLegend
								layerLookFor={layerLookFor}
								lineThrough={lineThrough}
								chartLineWidth={chartLineWidth}
								areaEdge={areaEdges}
								intervalLineFor={intervalLineFor}
								partLooksFor={partLooksFor}
								thickness={section.thickness}
								thicknessPaint={thicknessCtx?.paint ?? null}
								thicknessPoints={thicknessPoints}
								channels={section.channels}
								rampStyle={rampStyle}
								type={type}
								areaType={section.areaType}
								values={values}
								configs={configs}
								themeInkFallback={themeInkFallback}
								pinnedOrder={pinnedOrder}
								reverseCategorical={reverseCategorical}
								gradientLegendStyle={gradientLegendStyle}
								gradientBarStyle={gradientBarStyle}
								orientation={orientation}
								entryColumns={entryColumns}
								highlightField={highlightField}
								connectionMapped={connectionMapped}
								polygonPatternFill={polygonPatternFill}
								segmentSwatch={segmentSwatch}
								defaultSwatchOpacity={defaultSwatchOpacity}
								auxSwatchColor={auxSwatchColor}
								auxSwatchStroke={auxSwatchStroke}
								themeSwatchColor={themeSwatchColor}
								patternLegendBgColor={patternLegendBgColor}
								patternLegendInkColor={patternLegendInkColor}
								shapeLegendFillColor={legendFillColor}
								shapeLegendStrokeColor={legendStrokeColor}
								shapeLegendStrokeWidth={legendStrokeWidth}
								channelCfg={
									// Combined sections always include hue as the leading
									// visual cue, so the user's hue overrides drive the
									// quant break behavior. opacity-without-hue combined
									// legends are categorical-only today so this never
									// fires for them.
									channelLegendCfgs?.hue
								}
								swatchShape={hueSwatchShape}
								swatchSize={hueSwatchSize}
								shapeSwatchSize={shapeSwatchSize}
								swatchOutline={swatchOutline}
								// Area / radar: the fill (hue) and the line/outline use the
								// same field but separate palettes, so outline each swatch in
								// its line color. Same chain the renderer uses.
								// A Line item (one kept from a line chart) owns the edges
								// instead: the part legend draws it (lib/partLegend).
								splitOutline={
									splitOutlineEligible && !configs.colorSlots?.line
										? {
												linePalette: configs.connection?.linePalette ?? null,
												lineColors: configs.connection?.lineColors ?? {},
												strokeOverride: configs.connection?.strokeColor ?? null,
											}
										: null
								}
							/>
						)
						// The Interval line on this variable with a look of its own:
						// drawn through these swatches (lib/intervalLegend); so are
						// the Line and the marks' Outline (lib/partLegend).
						const withParts = (
							intervalLineFor?: Parameters<typeof CombinedGroupLegend>[0]["intervalLineFor"]
						) =>
							// A layered chart's legend: the patch, its edge and its point
							// (lib/legendSections' layer pass).
							section.layer && partCtx ? (
								<WithLayerLooks
									section={section}
									configs={configs}
									ctx={partCtx}
									render={(layerFor) => combined(intervalLineFor, undefined, layerFor)}
								/>
							) : section.parts && section.parts.length > 0 && partCtx ? (
								<WithPartLooks
									section={section}
									configs={configs}
									ctx={partCtx}
									render={(lookFor) => combined(intervalLineFor, lookFor)}
								/>
							) : (
								combined(intervalLineFor)
							)
						return section.intervalLine ? (
							<WithIntervalLine
								section={section}
								configs={configs}
								render={(lineFor) => withParts(lineFor)}
							/>
						) : (
							withParts()
						)
					})()}
				{section.kind === "single" && section.channel === "hue" && (
					<ColorLegend
						type={type}
						values={values}
						configs={configs}
						pinnedOrder={pinnedOrder}
						reverseCategorical={reverseCategorical}
						gradientLegendStyle={gradientLegendStyle}
						gradientBarStyle={gradientBarStyle}
						orientation={orientation}
						entryColumns={entryColumns}
						highlightField={highlightField}
						channelCfg={channelLegendCfgs?.hue}
						swatchShape={hueSwatchShape}
						swatchSize={hueSwatchSize}
						swatchOutline={swatchOutline}
						defaultSwatchOpacity={defaultSwatchOpacity}
						// Area + radar charts expose a separate line/outline
						// palette in the Hue panel. When non-null, ColorLegend
						// draws each categorical swatch outlined in the
						// matching stroke color so the user sees "filled with
						// X, outlined with Y" in the legend.
						splitOutline={
							splitOutlineEligible && !configs.colorSlots?.line
								? {
										linePalette: configs.connection?.linePalette ?? null,
										lineColors:
											configs.connection?.lineColors ?? {},
										strokeOverride:
											configs.connection?.strokeColor ?? null,
									}
								: null
						}
					/>
				)}
				{section.kind === "slot" &&
					(() => {
						// Render the slot's categorical colors via ColorLegend by
						// pointing its hue inputs at the slot's own config + palette,
						// so the swatches match the colors the feature actually draws.
						//
						// Density curve: when BOTH fill and outline vary by the field
						// (and the curve is filled), each swatch shows the FILL color
						// outlined in the OUTLINE color — mirroring the rendered curve,
						// so neither mapping is hidden. Falls back to a single slot
						// (the rug, or one mapped density slot) otherwise.
						const isDensity = section.slotKey === "densityCurveFill" || section.slotKey === "densityCurveStroke"
						const fillCfg = configs.colorSlots?.densityCurveFill
						const strokeCfg = configs.colorSlots?.densityCurveStroke
						const densityFilled =
							configs.x?.histogram?.densityFill === true ||
							configs.y?.histogram?.densityFill === true
						const splitDensity =
							isDensity && !!fillCfg?.field && !!strokeCfg?.field && densityFilled
						const fillSlot = splitDensity
							? fillCfg
							: configs.colorSlots?.[section.slotKey]
						const outlineSlot = splitDensity ? strokeCfg : null
						const slotConfigs = {
							...configs,
							hue: fillSlot?.hue,
							categoricalPalette: fillSlot?.palette ?? configs.categoricalPalette,
							ordinalPalette: fillSlot?.palette ?? configs.ordinalPalette,
							// The slot's own conditional rules (not the Fill rules)
							// recolor its swatches — see `resolveSlotColor`.
							fillColorRules: fillSlot?.colorRules,
						}
						// Per-category outline colors for the swatch border, resolved
						// from the outline slot's scale (covers palette OR explicit
						// per-value colors).
						let splitOutline: Parameters<typeof ColorLegend>[0]["splitOutline"] =
							null
						if (outlineSlot) {
							const outlineScale = makeHueScale(
								values,
								type,
								outlineSlot.hue,
								outlineSlot.palette ?? undefined,
							)
							const lineColors: Record<string, string> = {}
							if (outlineScale.kind === "categorical") {
								for (const v of uniqueValues(values, { type })) {
									const c = applyHueScale(outlineScale, v, type)
									if (c) lineColors[v] = c
								}
							}
							splitOutline = {
								linePalette: null,
								lineColors,
								strokeOverride: outlineSlot.singleColor ?? null,
							}
						}
						return (
							<ColorLegend
								type={type}
								values={values}
								configs={slotConfigs}
								pinnedOrder={pinnedOrder}
								reverseCategorical={reverseCategorical}
								gradientLegendStyle={gradientLegendStyle}
								gradientBarStyle={gradientBarStyle}
								orientation={orientation}
								entryColumns={entryColumns}
								channelCfg={undefined}
								swatchShape={hueSwatchShape}
								swatchSize={hueSwatchSize}
								swatchOutline={swatchOutline}
								defaultSwatchOpacity={defaultSwatchOpacity}
								splitOutline={splitOutline}
							/>
						)
					})()}
				{section.kind === "thickness" && thicknessCtx && (
					<ThicknessLegend
						section={section}
						configs={configs}
						ctx={thicknessCtx}
						swatchSize={hueSwatchSize}
						swatch={markSwatch}
						defaultSwatchOpacity={defaultSwatchOpacity}
						reverseCategorical={reverseCategorical}
						orientation={orientation}
						entryColumns={entryColumns}
						highlightField={highlightField}
					/>
				)}
				{section.kind === "part" && partCtx && (
					<PartLegend
						section={section}
						configs={configs}
						ctx={partCtx}
						swatchSize={hueSwatchSize}
						swatch={markSwatch}
						pinnedOrder={pinnedOrder}
						reverseCategorical={reverseCategorical}
						orientation={orientation}
						entryColumns={entryColumns}
						highlightField={highlightField}
						gradientLegendStyle={gradientLegendStyle}
						gradientBarStyle={gradientBarStyle}
						rampStyle={rampStyle}
					/>
				)}
				{section.kind === "interval" && (
					<IntervalLegend
						section={section}
						configs={configs}
						pinnedOrder={pinnedOrder}
						reverseCategorical={reverseCategorical}
						orientation={orientation}
						entryColumns={entryColumns}
						highlightField={highlightField}
						neutralLine={thicknessCtx?.paint.neutralStroke ?? auxSwatchColor ?? null}
						swatch={markSwatch}
					/>
				)}
				{section.kind === "single" && section.channel === "shape" && (
					<ShapeLegend
						type={type}
						values={values}
						configs={configs}
						pinnedOrder={pinnedOrder}
						legendFillColor={legendFillColor}
						legendStrokeColor={legendStrokeColor}
						neutralStroke={neutralStroke}
						legendStrokeWidth={legendStrokeWidth}
						orientation={orientation}
						entryColumns={entryColumns}
						defaultSwatchOpacity={defaultSwatchOpacity}
						swatchSize={shapeSwatchSize}
						highlightField={highlightField}
						thickness={section.thickness}
					/>
				)}
				{section.kind === "single" && section.channel === "pattern" && (
					<PatternLegend
						type={type}
						values={values}
						configs={configs}
						polygonPatternFill={polygonPatternFill}
						segmentSwatch={segmentSwatch}
						pinnedOrder={pinnedOrder}
						reverseCategorical={reverseCategorical}
						orientation={orientation}
						entryColumns={entryColumns}
						defaultSwatchOpacity={defaultSwatchOpacity}
						highlightField={highlightField}
					/>
				)}
				{section.kind === "single" && section.channel === "area" && (
					<AreaLegend
						type={type}
						values={values}
						configs={configs}
						pinnedOrder={pinnedOrder}
						channelCfg={channelLegendCfgs?.area}
						swatchColor={auxSwatchColor}
						swatchStroke={auxSwatchStroke}
						// Legend.tsx resolves a Size-led section's glyph and
						// outline width from the Length · Angle · Size subsection.
						swatchShape={typeof hueSwatchShape === "number" ? hueSwatchShape : 0}
						swatchStrokeWidth={swatchOutline?.width ?? 1}
						orientation={orientation}
						defaultSwatchOpacity={defaultSwatchOpacity}
						proportionalSizeExponent={proportionalSizeExponent}
					/>
				)}
				{section.kind === "single" && section.channel === "opacity" && (
					<OpacityLegend
						type={type}
						values={values}
						configs={configs}
						pinnedOrder={pinnedOrder}
						reverseCategorical={reverseCategorical}
						channelCfg={channelLegendCfgs?.opacity}
						swatchColor={auxSwatchColor}
						orientation={orientation}
						entryColumns={entryColumns}
						rampStyle={rampStyle ?? "bar"}
						barStyle={gradientBarStyle}
					/>
				)}
				{section.kind === "single" && section.channel === "length" && (
					<LengthLegend
						type={type}
						values={values}
						configs={configs}
						pinnedOrder={pinnedOrder}
						channelCfg={channelLegendCfgs?.length}
						swatchColor={auxSwatchColor}
						orientation={orientation}
					/>
				)}
				{section.kind === "single" && section.channel === "angle" && (
					<AngleLegend
						type={type}
						values={values}
						configs={configs}
						pinnedOrder={pinnedOrder}
						channelCfg={channelLegendCfgs?.angle}
						swatchColor={auxSwatchColor}
						orientation={orientation}
					/>
				)}
			</div>
		</div>
	)
}
