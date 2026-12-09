import { useEffect, useLayoutEffect, useMemo, useRef } from "react"
import { isLayered } from "../../lib/markParts"
import { useAtomValue, useSetAtom } from "jotai"
import { DEFAULT_FILL, DEFAULT_OPACITY } from "../../lib/channelConfig"
import { isFlowModeId } from "../../lib/packedMeasure"
import { resolveStackMode, stackHiddenByGrouping } from "../../lib/stackMode"
import { useChartModeDef } from "../../store/useChartModeDef"
import { DEFAULT_TOOLTIP_CONFIG, themeLegendBackground } from "../../lib/labelsConfig"
import {
	DEFAULT_LEGEND_CONFIG,
	legendFontKey,
	legendOwnConfig,
	legendStartingPosition,
	resolveRampLegendStyle,
	resolveGradientBarStyle,
	resolveLegendHidden,
	resolveLegendNeutralStroke,
	resolveTitleFont,
	shownLegendTitle,
	titleAlignmentOf,
	type LegendChannel,
	type LegendConfig,
} from "../../lib/labelsConfig"
import {
	LEGEND_GROUP_GAP_PX,
	chunkColumns,
	layoutLegendBox,
	planLegendSectionList,
	sectionLeadKey,
	type PlanLegendSectionsInput,
	type SectionInfo,
	sectionTitleKey,
} from "../../lib/legendSections"
import {
	legendSegmentSwatch,
	sectionSwatchLookup,
	swatchConfigs,
	swatchDrawContext,
} from "../../lib/legendSwatch"
import { thicknessSwatchPaint } from "../../lib/thicknessLegend"
import { useDrawnParts } from "../../store/usePartsContext"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	renderedLabelsAtom,
	legendBoxMeasures,
	legendSizeProbeWantedAtom,
	currentRenderedPlotInsetsAtom,
	currentThemeIdAtom,
	currentTooltipConfigAtom,
	themeAtom,
	themesAtom,
} from "../../store/atoms"
import {
	renderChannelConfigsAtom,
	renderDataLabelsConfigAtom,
	renderDataLabelsEncodingsAtom,
	renderLegendConfigAtom,
} from "../../store/renderConfigs"
import { useCurrentDatasetView } from "../../store/useCurrentDatasetView"
import { LegendSection } from "./legend/LegendSection"
import { LegendColumns } from "./legend/swatches"
import {
	applyLegendRowGap,
	measureLegendMinWidth,
	probeRowGapLine,
	rowGapMinHeight,
} from "./legend/sizeProbe"
import { liftLegendBox } from "./legend/titleGrowth"
import { useLegendTitleGrowth } from "./legend/useLegendTitleGrowth"
import { measureMaxLabelWidth } from "./plotCanvas/measureText"
import { useFontsVersion } from "./plotCanvas/useFontsVersion"

/** Pixel offsets the chart wrapper must reserve on each side to make room
 *  for an inside-positioned legend that the user's coords pushed past the
 *  plot rectangle. ChartCanvas owns the computation; Legend just receives
 *  it and adjusts its calc() position so the user's `insideX/Y` map to the
 *  reduced plot. */
export type InsideExtras = {
	top: number
	right: number
	bottom: number
	left: number
}

type LegendOuterProps = {
	/** Set by ChartCanvas for `position === "inside"` — extra margin the
	 *  chart wrapper has reserved on each side because the legend would
	 *  otherwise overflow the canvas. The legend's calc() incorporates
	 *  these so the user's plot-normalized coord maps to the reduced
	 *  plot rectangle. */
	insideExtras?: InsideExtras
	/** Measurement callback ChartCanvas attaches when it needs the
	 *  legend's size to compute `insideExtras`. */
	insideMeasureRef?: (el: HTMLElement | null) => void
	/** The inside legend's measured size, from the same measurement. Lets
	 *  the legend hold its own box on the canvas (see `planLegendSections`). */
	insideSize?: { width: number; height: number }
	/** Set by ChartCanvas for edge positions when the fixed aspect ratio
	 *  leaves slack: a pulling negative margin (plus relative z-index) that
	 *  moves the legend flush against the centered figure. Applied directly
	 *  to the OUTER element — a wrapper div would drop the root's
	 *  flex-sensitive classes (`flex-shrink-0`, `self-end`/`self-center`,
	 *  cross-axis stretch) and shift ratio-off layouts. Each position's pull
	 *  margin uses a side the position styles leave unset, so merging after
	 *  them never collides. */
	pullStyle?: React.CSSProperties
}

const ZERO_EXTRAS: InsideExtras = { top: 0, right: 0, bottom: 0, left: 0 }

/** Everything the legend draws from, read once: the chart's state, the
 *  legend config (the mode's default-hidden channels folded in) and the
 *  sections in the order they draw. One `LegendBox` renders them all, or —
 *  while legends are formatted separately — one box each. `null` = no
 *  legend (no data, or nothing to show). */
export const useLegendContext = () => {
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const encodings = useAtomValue(currentEncodingsAtom)
	const renderConfigs = useAtomValue(renderChannelConfigsAtom)
	// The visual's own configs: an interval part's explicit pick draws a
	// legend section, its Color-following default does not
	// (`lib/intervalLegend`).
	const storedConfigs = useAtomValue(currentChannelConfigsAtom)
	const modeDef = useChartModeDef()
	// Whether point markers sit on the chart's line: a line thickness folded
	// into a swatch then draws the point glyph across it.
	const drawn = useDrawnParts()
	const pointsDrawn = drawn.points
	// The Default shape only draws on marks in glyph modes (scatter, radar,
	// combo points) — elsewhere the Shape panel hides its picker, so a
	// stored choice (say, a star picked back when this was a scatter) must
	// not resurface in the Size / combined swatches (`swatchConfigs`, the
	// configs every swatch resolves with).
	const configs = useMemo(
		() => swatchConfigs(renderConfigs, modeDef.canvas.shapeRole === "glyph"),
		[renderConfigs, modeDef.canvas.shapeRole]
	)
	const labels = useAtomValue(renderedLabelsAtom)
	// Where the chart's solved plot sits, so the legend lines up with it
	// (`null` while no chart is laid out — the legend on its own).
	const plotInsets = useAtomValue(currentRenderedPlotInsetsAtom)
	// Legend-hover highlighting is on only when BOTH the "Show hover" master
	// toggle and its "highlight visual elements" sub-option are enabled (both
	// default on; back-compat undefined → on). When off, entries never publish
	// a hovered value, so the plots stay un-dimmed.
	const tooltipCfg = {
		...DEFAULT_TOOLTIP_CONFIG,
		...useAtomValue(currentTooltipConfigAtom),
	}
	const legendHighlightEnabled =
		(tooltipCfg.hoverEnabled ?? true) && (tooltipCfg.legendHighlight ?? true)
	// When opacity is NOT mapped to a field, every mark renders at the global
	// `defaultOpacity` (see ScatterPlot). Mirror that on the legend swatches so
	// a dialed-down opacity reads the same in the legend as on the chart. When
	// opacity IS encoded, marks vary per-value and the opacity channel gets its
	// own legend section — leave the other swatches fully opaque.
	const opacityFieldMapped = !!encodings.opacity?.field
	const defaultSwatchOpacity = opacityFieldMapped
		? 1
		: (configs.defaultOpacity ?? DEFAULT_OPACITY)
	// Prefer the LIVE theme from `themesAtom` (Settings-edited values
	// take effect immediately); fall back to the legacy `themeAtom` only
	// when the chart's themeId isn't in `themesAtom`.
	const storedTheme = useAtomValue(themeAtom)
	const allThemes = useAtomValue(themesAtom)
	const currentThemeId = useAtomValue(currentThemeIdAtom)
	const liveTheme = allThemes.find((t) => t.id === currentThemeId)
	const theme = liveTheme ?? storedTheme
	const legendCfg: LegendConfig = {
		...DEFAULT_LEGEND_CONFIG,
		...useAtomValue(renderLegendConfigAtom),
	}
	// A legend stroke with no color encoding (lib/labelsConfig): the theme's
	// dark stroke — the Shape legend's glyph outlines' default.
	const themeNeutralStroke = resolveLegendNeutralStroke(theme)
	const dataset = useCurrentDatasetView()
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	// The data labels as they draw: their text color's "Vary by" decodes in
	// the legend too (lib/partLegend).
	const dataLabelsCfg = useAtomValue(renderDataLabelsConfigAtom)
	const dataLabelsEncodings = useAtomValue(renderDataLabelsEncodingsAtom)
	// The width budget below measures label / title text with canvas
	// `measureText`. Before a webfont arrives that measures the FALLBACK
	// face, which is often narrower than the real one — the column then
	// lands short and the last glyph clips. Subscribing to the fonts version
	// re-renders (and so re-plans) once the real face is in.
	useFontsVersion()
	// Fold the mode's default-hidden channels (e.g. the Size legend starts
	// off in flow / hierarchy modes) into the effective map so every
	// `legendCfg.hidden` read below is mode-aware. An explicit user toggle
	// (stored true OR false) still wins — see resolveLegendHidden.
	legendCfg.hidden = resolveLegendHidden(legendCfg.hidden, modeDef.legend)
	// Segment scatter (Length / Angle marks, no connection): the pattern
	// swatches mirror the marks — a segment stroked with the tile or
	// dashed, per the Pattern menu's Segments toggle. With a connection
	// mapped the line-chart dash overlay already owns the swatch.
	const segmentSwatch = legendSegmentSwatch(modeDef, encodings, configs)
	// Every section's swatch settings — shape, size, color, outline — resolve
	// in this one context (lib/legendSwatch), as the Legend panel's do; the
	// legend box's width estimate reads the very same.
	const swatchOf = sectionSwatchLookup(
		swatchDrawContext({ cfg: legendCfg, theme, configs: renderConfigs, encodings, modeDef, drawn })
	)

	if (!dataset) return null
	// The legend renders whenever ≥1 section ends up visible; per-channel
	// hide toggles in the sidebar control visibility. `legendCfg.enabled`
	// is vestigial — kept on the type for back-compat with saved visuals
	// but no longer consulted.

	// In geographic modes (choropleth) the connection channel is the region
	// key — which feature each row is — not a visual series. Suppress any
	// connection-driven legend treatment so the user doesn't see a meaningless
	// per-region legend (and no line-dash overlay logic, which is a line-chart
	// concept that has no meaning on a map).
	const hideConnection = modeDef.legend.hideConnectionInThisMode
	// In stacked bars, the first-encountered value goes at the BOTTOM of the
	// stack, so reading the legend top-down would land at the bottom slice
	// first. Flip categorical legend order in bar mode so legend top matches
	// stack top. Grouped/overlaid bars lay out left-to-right in data order,
	// so the flip only applies when the chart actually stacks — not when the
	// Stack channel shares its variable with a Group channel (Color → Stack,
	// Pattern → Group, both on one variable), which leaves one slice per bar.
	const reverseCategorical =
		modeDef.legend.reverseCategoricalOrder &&
		resolveStackMode(configs, encodings) === "stack" &&
		!stackHiddenByGrouping(configs, encodings)

	// Section planning + legend-box sizing are pure — see
	// `lib/legendSections.planLegendSections`. `null` = nothing to render.
	const planInput: PlanLegendSectionsInput = {
		encodings,
		configs,
		storedConfigs,
		dataset,
		overrides,
		labels,
		legendCfg,
		modeDef,
		insideExtras: ZERO_EXTRAS,
		plotInsets,
		levelOrders,
		swatchTheme: theme,
		swatchOf,
		intervalTheme: theme,
		themePadding: theme.legendPadding,
		themeBackground: themeLegendBackground(theme),
		measureText: measureMaxLabelWidth,
		dataLabels: { cfg: dataLabelsCfg, encodings: dataLabelsEncodings },
	}
	const list = planLegendSectionList(planInput)
	if (!list) return null
	return {
		planInput,
		list,
		legendCfg,
		encodings,
		configs,
		modeDef,
		pointsDrawn,
		labels,
		theme,
		legendHighlightEnabled,
		defaultSwatchOpacity,
		themeNeutralStroke,
		swatchOf,
		segmentSwatch,
		hideConnection,
		reverseCategorical,
	}
}

export type LegendContext = NonNullable<ReturnType<typeof useLegendContext>>

type LegendBoxProps = LegendOuterProps & {
	ctx: LegendContext
	/** The legends this box holds: all of them, or one. */
	sections: SectionInfo[]
	/** The config the box is placed and framed by: the legend config, or one
	 *  legend's own (`legendOwnConfig`). */
	legendCfg: LegendConfig
	/** `""` for the one shared box, else the legend's lead key — which
	 *  measurements the box publishes (`legendBoxMeasures`). */
	boxKey?: string
	/** The box sits in a group of legends sharing a side (`legendGroupFrame`
	 *  places the group), so it keeps only its own size. */
	grouped?: boolean
}

/** One legend box: its sections laid out, sized and framed by `legendCfg`. */
export const LegendBox = ({
	ctx,
	sections: boxSections,
	legendCfg,
	boxKey = "",
	grouped = false,
	insideExtras = ZERO_EXTRAS,
	insideMeasureRef,
	insideSize,
	pullStyle,
}: LegendBoxProps) => {
	const {
		encodings,
		configs,
		modeDef,
		pointsDrawn,
		labels,
		theme,
		legendHighlightEnabled,
		defaultSwatchOpacity,
		themeNeutralStroke,
		swatchOf,
		segmentSwatch,
		hideConnection,
		reverseCategorical,
	} = ctx
	const measures = legendBoxMeasures(boxKey)
	// Publish the inner box's rendered width so the sidebar's "Legend width"
	// input can show the auto width as its placeholder (and step from it).
	// No deps: cheap, and the width changes with data, fonts, and every
	// legend option, so re-measuring after each render is the honest signal.
	const innerRef = useRef<HTMLDivElement | null>(null)
	const setRenderedWidth = useSetAtom(measures.width)
	useEffect(() => {
		const el = innerRef.current
		if (!el) return
		const px = el.offsetWidth
		if (px > 0) setRenderedWidth(Math.round(px))
	})
	// Fixed "Legend height": solve the entry-row gap so the content fills the
	// box exactly (`legend/sizeProbe`). The same probes publish the natural
	// height (the "Legend height" placeholder) and — only while the Legend
	// panel is open — the smallest width / height the box can still shrink
	// to, which floor the sidebar steppers. No deps, like the measures around
	// it: every commit can change the content.
	const setRenderedHeight = useSetAtom(measures.height)
	const setMinWidth = useSetAtom(measures.minWidth)
	const setMinHeight = useSetAtom(measures.minHeight)
	const probeMinSize = useAtomValue(legendSizeProbeWantedAtom)
	const fixedLegendHeight =
		legendCfg.height != null && legendCfg.height > 0
			? Math.round(legendCfg.height)
			: null
	useLayoutEffect(() => {
		const el = innerRef.current
		const outer = el?.parentElement
		if (!el || !outer) return
		if (probeMinSize) setMinWidth(measureLegendMinWidth(el, outer))
		const line = probeRowGapLine(el)
		if (line.h0 > 0) setRenderedHeight(line.h0)
		if (line.h0 > 0 && probeMinSize) setMinHeight(rowGapMinHeight(line))
		applyLegendRowGap(el, fixedLegendHeight, line)
	})
	// Wrapped section titles grow UP: the box lifts by the titles' extra
	// height so their bottom lines and the entries hold the positions a
	// single-line title gives them (`useLegendTitleGrowth`, which also keeps
	// the measure from chasing its own lift).
	const titleGrowth = useLegendTitleGrowth(innerRef)
	const plan = layoutLegendBox(
		{ ...ctx.planInput, legendCfg, insideExtras, insideSize },
		{ sections: boxSections, coalescedSlots: ctx.list.coalescedSlots },
		{ grouped },
	)
	const {
		sections,
		textFont,
		outerClass,
		outerStyle,
		innerClass,
		innerStyle,
		sectionLayoutClass,
		columnsApply,
		packSections,
		effectiveCols,
		entryColumns,
		alignSwatchColumn,
	} = plan
	const liftedOuterStyle = liftLegendBox(
		outerStyle,
		legendCfg.position,
		titleGrowth,
	)
	// How a section's thickness legend draws the chart's strokes
	// (lib/thicknessLegend): in the part's one color while it has one, else
	// the section's neutral color — for a fill its swatch color, for a stroke
	// the dark stroke the Shape legend's glyphs draw in, both its "Swatch
	// color" row's (lib/legendSwatch); the marks' glyph on a chart of glyphs,
	// else a rectangle. A part legend draws the chart's parts the same way.
	const lineFallback =
		modeDef.canvas.connectionRole === "line"
			? theme.connectionColor
			: (configs.defaultFill ?? DEFAULT_FILL)
	const markCtxOf = (neutral: { neutralFill: string; neutralStroke: string }) => {
		const paint = thicknessSwatchPaint({
			configs,
			encodings,
			lineFallback,
			neutralFill: neutral.neutralFill,
			neutralStroke: neutral.neutralStroke,
		})
		const glyphMarks = modeDef.canvas.shapeRole === "glyph"
		return {
			thicknessCtx: { paint, glyphMarks },
			partCtx: { paint, glyphMarks, neutral: neutral.neutralFill },
		}
	}

	return (
		// data-legend-root: image export walks this subtree to recreate the
		// legend as SVG (see serializeEmbedCapture in captureThumbnail.ts).
		<div
			ref={insideMeasureRef}
			data-legend-root
			data-legend-box={boxKey}
			className={outerClass}
			style={
				pullStyle ? { ...liftedOuterStyle, ...pullStyle } : liftedOuterStyle
			}
		>
			<div ref={innerRef} className={innerClass} style={innerStyle}>
				{(() => {
					const sectionNodes = sections.map((s) => {
						// Pick a channel key for font / title override lookups. A
						// section split out of a shared-field group carries its own
						// `titleChannel`; combined sections otherwise fall back to
						// their first mapped group channel; slot sections use their
						// slot key (a LegendChannel).
						const keyChannel = sectionTitleKey(s)
						const perLegendFont = resolveTitleFont(
							labels.baseFont,
							"legend",
							labels.fontOverrides?.[legendFontKey(keyChannel as LegendChannel)]
						)
						const sectionKey =
							s.kind === "single"
								? `single:${s.channel}`
								: s.kind === "combined"
									? `combined:${s.field}:${s.titleChannel ?? s.channels[0]}`
									: s.kind === "interval"
										? `interval:${s.highlightField}:${s.legendKey}`
										: s.kind === "thickness"
											? `thickness:${s.highlightField}:${s.legendKey}`
											: s.kind === "part"
												? `part:${s.highlightField}:${s.legendKey}`
												: `slot:${s.legendKey}`
						// Categorical sections publish their field so each entry can
						// highlight matching marks on hover. Quantitative / temporal
						// (gradient) and slot sections opt out — there are no discrete
						// category rows to hover, and slots aren't the main marks. A
						// derived-source section (tree modes' Top-level group / depth,
						// Interval ends) carries its own sentinel key instead of a
						// column name.
						// A part section hovers like the rest, but for the rug and the
						// density curve, which (like their color legends) light
						// nothing on the chart.
						const partHovers =
							s.kind === "part" &&
							s.members.some(
								(m) =>
									m.family !== "rug" &&
									m.family !== "densityCurveFill" &&
									m.family !== "densityCurveStroke"
							)
						const highlightField =
							legendHighlightEnabled &&
							(s.kind === "single" ||
								s.kind === "combined" ||
								s.kind === "interval" ||
								s.kind === "thickness" ||
								partHovers) &&
							s.type !== "quantitative" &&
							s.type !== "temporal"
								? (s.highlightField ?? s.field)
								: undefined
						// The section's swatch, as the Legend panel resolves it.
						const swatch = swatchOf(s)
						const { thicknessCtx, partCtx } = markCtxOf(swatch)
						// A lone continuous Saturation / Brightness / Opacity legend
						// can draw as a gradient bar, like Color's.
						const rampSolo =
							s.type !== "quantitative" && s.type !== "temporal"
								? null
								: s.kind === "combined" && s.channels.length === 1
									? s.channels[0]
									: s.kind === "single"
										? s.channel
										: null
						// A part section's lone opacity / saturation / brightness on a
						// number draws as that menu's legend does.
						const partRamp =
							s.kind === "part" &&
							s.members.length === 1 &&
							s.members[0]?.kind !== "color" &&
							(s.type === "quantitative" || s.type === "temporal")
								? s.members[0]?.kind
								: null
						const rampStyle =
							rampSolo === "saturation" ||
							rampSolo === "brightness" ||
							rampSolo === "opacity"
								? resolveRampLegendStyle(legendCfg, rampSolo, s.kind === "single")
								: partRamp === "saturation" || partRamp === "brightness" || partRamp === "opacity"
									? resolveRampLegendStyle(legendCfg, partRamp, false)
									: null
						const node = (
							<LegendSection
								rampStyle={rampStyle}
								key={sectionKey}
								section={s}
								highlightField={highlightField}
								configs={configs}
								textFontSize={textFont.size}
								textWeight={textFont.weight}
								textItalic={textFont.italic}
								textUnderline={textFont.underline}
								entryTextAlign={legendCfg.textAlign ?? null}
								titleOverride={shownLegendTitle(
									labels,
									keyChannel as LegendChannel
								)}
								titleFont={perLegendFont}
								titleAlignment={titleAlignmentOf(
									labels,
									legendFontKey(keyChannel as LegendChannel)
								)}
								titleOffset={
									labels.titleOffsets?.[
										legendFontKey(keyChannel as LegendChannel)
									]
								}
								reverseCategorical={reverseCategorical}
								// ≥2 stacked legends: pin every section's entry block to
								// the legend's left edge (and the inner div publishes the
								// shared swatch-column width) so swatches line up with
								// each other vertically across the sections.
								alignEntriesStart={alignSwatchColumn}
								// The user's orientation governs how ENTRIES flow inside
								// this section, independently of how many columns the
								// sections are packed into. The lone exception is the
								// single-legend entry-wrap case (`entryColumns > 1`),
								// which needs stacked rows to have anything to wrap.
								orientation={
									entryColumns > 1 ? "vertical" : legendCfg.orientation
								}
								gradientLegendStyle={legendCfg.gradientLegendStyle ?? "bar"}
								gradientBarStyle={resolveGradientBarStyle(legendCfg, theme)}
								legendFillColor={swatch.legendFillColor}
								legendStrokeColor={swatch.legendStrokeColor}
								legendStrokeWidth={swatch.legendStrokeWidth}
								connectionMapped={
									!hideConnection && !!encodings.connection?.field
								}
								// Filled radar: swatches show the series POLYGON — its
								// separate "Polygon fill" pattern over the hue color, no
								// line-dash overlay (radar polygons don't dash).
								polygonPatternFill={
									modeDef.id === "radar" &&
									!!encodings.connection?.field &&
									configs.connection?.fillPolygon === true
								}
								segmentSwatch={segmentSwatch}
								channelLegendCfgs={legendCfg.channels}
								auxSwatchColor={swatch.auxSwatchColor}
								auxSwatchStroke={swatch.auxSwatchStroke}
								themeSwatchColor={swatch.themeSwatchColor}
								neutralStroke={themeNeutralStroke}
								patternLegendBgColor={legendCfg.patternLegendBgColor ?? null}
								patternLegendInkColor={legendCfg.patternLegendInkColor ?? null}
								areaEdges={isLayered(modeDef)}
								splitOutlineEligible={
									modeDef.id === "areas-x" ||
									modeDef.id === "areas-y" ||
									modeDef.id === "radar"
								}
								proportionalSizeExponent={
									// Packed circles honor the Area Scale-by option (√ or
									// linear); treemap / sunburst are inherently
									// area-proportional so always √. Chord / sankey marks are
									// one-dimensional (ribbon / link WIDTH ∝ value), so their
									// size reads linearly. Other modes keep the min→max range
									// mapping their marks actually use.
									modeDef.id === "packed-circles"
										? configs.area?.sizeBy === "diameter"
											? 1
											: 0.5
										: modeDef.id === "treemap" || modeDef.id === "sunburst"
											? 0.5
											: isFlowModeId(modeDef.id)
												? 1
												: undefined
								}
								// Swatch settings key on the section's LEAD channel
								// (sectionSwatchKey) — the key the Legend panel's
								// Swatch entry edits (lib/legendSwatch).
								hueSwatchShape={swatch.hueSwatchShape}
								hueSwatchSize={swatch.hueSwatchSize}
								shapeSwatchSize={swatch.shapeSwatchSize}
								swatchOutline={swatch.swatchOutline}
								defaultSwatchOpacity={defaultSwatchOpacity}
								entryColumns={entryColumns}
								thicknessCtx={thicknessCtx}
								thicknessPoints={pointsDrawn}
								partCtx={partCtx}
								markSwatch={swatch.markSwatch}
								lineThrough={swatch.lineThrough}
								chartLineWidth={swatch.chartLineWidth}
							/>
						)
						return node
					})
					// ≥2 legends + >1 column: distribute whole sections into
					// content-hugging flex columns (balanced by count). Otherwise the
					// sections stack in a single column — and a lone legend asked for
					// columns already laid its own entries out in them.
					return packSections ? (
						<LegendColumns
							groups={chunkColumns(sectionNodes, effectiveCols)}
							stackGapClass="gap-4"
							rowList={false}
						/>
					) : (
						<div className={columnsApply ? undefined : sectionLayoutClass}>
							{sectionNodes}
						</div>
					)
				})()}
			</div>
		</div>
	)
}

/** The legend on its own: one box holding every legend. While legends are
 *  formatted separately ChartCanvas places a box per legend itself; reached
 *  here (the legend alone, in a split embed) they stack, each in its own
 *  box, in order. */
export const Legend = (props: LegendOuterProps = {}) => {
	const ctx = useLegendContext()
	if (!ctx) return null
	const { legendCfg, list } = ctx
	if (!legendCfg.separate)
		return <LegendBox ctx={ctx} sections={list.sections} legendCfg={legendCfg} {...props} />
	return (
		<div className="flex flex-col items-start" style={{ gap: LEGEND_GROUP_GAP_PX }}>
			{list.sections.map((s) => {
				const key = sectionLeadKey(s)
				const own = legendOwnConfig(legendCfg, key)
				return (
					<LegendBox
						key={key}
						ctx={ctx}
						sections={[s]}
						// Alone there is no plot to float over: each sits at
						// the side it started from.
						legendCfg={{ ...own, position: legendStartingPosition(own) }}
						boxKey={key}
						grouped
					/>
				)
			})}
		</div>
	)
}
