import { useEffect, useLayoutEffect, useRef } from "react"
import { useAtomValue, useSetAtom } from "jotai"

import {
	DEFAULT_LEGEND_CONFIG,
	DEFAULT_TOOLTIP_CONFIG,
	legendFontKey,
	legendOwnConfig,
	legendStartingPosition,
	resolveGradientBarStyle,
	resolveLegendNeutralStroke,
	resolveTitleFont,
	themeLegendBackground,
	titleAlignmentOf,
	type LegendChannel,
	type LegendConfig,
} from "../../lib/labelsConfig"
import type { LegendContent } from "../../lib/legend/content"
import { legendBoxKey } from "../../lib/legend/plan"
import { layoutLegendBox, type LegendBoxInput } from "../../lib/legendLayout"
import { LEGEND_GROUP_GAP_PX, chunkColumns } from "../../lib/legendSections"
import { resolveStackMode, stackHiddenByGrouping } from "../../lib/stackMode"
import {
	currentEncodingsAtom,
	currentRenderedPlotInsetsAtom,
	currentThemeIdAtom,
	currentTooltipConfigAtom,
	legendBoxMeasures,
	legendSizeProbeWantedAtom,
	renderedLabelsAtom,
	themeAtom,
	themesAtom,
} from "../../store/atoms"
import { renderChannelConfigsAtom, renderLegendConfigAtom } from "../../store/renderConfigs"
import { useChartModeDef } from "../../store/useChartModeDef"
import { useCurrentDatasetView } from "../../store/useCurrentDatasetView"
import { PlannedLegendSection } from "./legend/PlannedLegendSection"
import { LegendColumns } from "./legend/swatches"
import { applyLegendRowGap, measureLegendMinWidth, probeRowGapLine, rowGapMinHeight } from "./legend/sizeProbe"
import { liftLegendBox } from "./legend/titleGrowth"
import { useLegendContent } from "./legend/useLegendContent"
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

/** What the legend reads of the chart: its state, the theme, the legend
 *  config. */
export type LegendContextBase = {
	encodings: ReturnType<typeof useAtomValue<typeof currentEncodingsAtom>>
	/** RENDER configs. */
	configs: ReturnType<typeof useAtomValue<typeof renderChannelConfigsAtom>>
	modeDef: ReturnType<typeof useChartModeDef>
	labels: ReturnType<typeof useAtomValue<typeof renderedLabelsAtom>>
	theme: ReturnType<typeof useAtomValue<typeof themeAtom>>
	legendCfg: LegendConfig
	/** Hovering an entry lights the chart's matching marks. */
	legendHighlightEnabled: boolean
	/** The legend's dark stroke for a stroke no legend here decodes. */
	themeNeutralStroke: string
	/** A stacked chart lists Color's levels top of the stack first. */
	reverseCategorical: boolean
}

/** Everything the legend draws from, read once: the chart's state, the
 *  legend config and what each legend draws (`lib/legend/content`), in the
 *  order they draw. One `LegendBox` holds them all, or — while legends are
 *  formatted separately — one box each (`boxes`). `null` = no legend (no
 *  data, or nothing to show). */
export const useLegendContext = () => {
	const encodings = useAtomValue(currentEncodingsAtom)
	const configs = useAtomValue(renderChannelConfigsAtom)
	const modeDef = useChartModeDef()
	const labels = useAtomValue(renderedLabelsAtom)
	// Where the chart's solved plot sits, so the legend lines up with it
	// (`null` while no chart is laid out — the legend on its own).
	const plotInsets = useAtomValue(currentRenderedPlotInsetsAtom)
	// Hovering an entry lights the chart's marks only while both "Show
	// hover" and its "highlight visual elements" option are on (both default
	// on).
	const tooltipCfg = { ...DEFAULT_TOOLTIP_CONFIG, ...useAtomValue(currentTooltipConfigAtom) }
	const legendHighlightEnabled = (tooltipCfg.hoverEnabled ?? true) && (tooltipCfg.legendHighlight ?? true)
	// The LIVE theme (`themesAtom`, so Settings edits take effect at once);
	// the legacy `themeAtom` only when the chart's theme isn't in it.
	const storedTheme = useAtomValue(themeAtom)
	const allThemes = useAtomValue(themesAtom)
	const currentThemeId = useAtomValue(currentThemeIdAtom)
	const theme = allThemes.find((t) => t.id === currentThemeId) ?? storedTheme
	const legendCfg: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...useAtomValue(renderLegendConfigAtom) }
	const dataset = useCurrentDatasetView()
	// The width estimate measures text with canvas `measureText`; before a
	// webfont arrives that measures the fallback face. The fonts version
	// re-plans once the real face is in.
	useFontsVersion()
	// In stacked bars the first value sits at the BOTTOM of the stack, so
	// Color's legend lists top of the stack first — only while the chart
	// stacks (not grouped, not one slice per bar).
	const reverseCategorical =
		modeDef.legend.reverseCategoricalOrder &&
		resolveStackMode(configs, encodings) === "stack" &&
		!stackHiddenByGrouping(configs, encodings)
	const base: LegendContextBase | null = dataset
		? {
				encodings,
				configs,
				modeDef,
				labels,
				theme,
				legendCfg,
				legendHighlightEnabled,
				themeNeutralStroke: resolveLegendNeutralStroke(theme),
				reverseCategorical,
			}
		: null
	const contents = useLegendContent(base)
	if (!base || !contents) return null
	// The box's layout adds what only the drawn legend knows: where the
	// solved plot sits, the theme's box, the real text widths.
	const boxInput: Omit<LegendBoxInput, "legendCfg" | "insideExtras" | "insideSize" | "gradientBar"> = {
		labels,
		plotInsets,
		themePadding: theme.legendPadding,
		themeBackground: themeLegendBackground(theme),
		measureText: measureMaxLabelWidth,
	}
	// Formatted separately: a box per legend, keyed and configured by its
	// own entry (`legendBoxKey`).
	const boxes = contents.map((content) => {
		const boxKey = legendBoxKey(content.legend, legendCfg.perLegend)
		return { boxKey, content, legendCfg: legendOwnConfig(legendCfg, boxKey as LegendChannel) }
	})
	return { ...base, contents, boxes, boxInput }
}

export type LegendContext = NonNullable<ReturnType<typeof useLegendContext>>

type LegendBoxProps = LegendOuterProps & {
	ctx: LegendContext
	/** The legends this box holds: all of them, or one. */
	contents: readonly LegendContent[]
	/** The config the box is placed and framed by: the legend config, or one
	 *  legend's own (`legendOwnConfig`). */
	legendCfg: LegendConfig
	/** `""` for the one shared box, else the legend's own key
	 *  (`legendBoxKey`) — which measurements the box publishes
	 *  (`legendBoxMeasures`). */
	boxKey?: string
	/** The box sits in a group of legends sharing a side (`legendGroupFrame`
	 *  places the group), so it keeps only its own size. */
	grouped?: boolean
}

/** One legend box: its legends laid out, sized and framed by `legendCfg`. */
export const LegendBox = ({
	ctx,
	contents,
	legendCfg,
	boxKey = "",
	grouped = false,
	insideExtras = ZERO_EXTRAS,
	insideMeasureRef,
	insideSize,
	pullStyle,
}: LegendBoxProps) => {
	const { labels, theme } = ctx
	const measures = legendBoxMeasures(boxKey)
	// Publish the inner box's rendered width so the sidebar's "Legend width"
	// input can show the auto width as its placeholder (and step from it).
	// No deps: the width changes with data, fonts and every legend option.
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
	// to, which floor the sidebar steppers.
	const setRenderedHeight = useSetAtom(measures.height)
	const setMinWidth = useSetAtom(measures.minWidth)
	const setMinHeight = useSetAtom(measures.minHeight)
	const probeMinSize = useAtomValue(legendSizeProbeWantedAtom)
	const fixedLegendHeight = legendCfg.height != null && legendCfg.height > 0 ? Math.round(legendCfg.height) : null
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
	// Wrapped titles grow UP: the box lifts by the titles' extra height so
	// their bottom lines and the entries hold their places.
	const titleGrowth = useLegendTitleGrowth(innerRef)
	const gradientBar = resolveGradientBarStyle(legendCfg, theme)
	const plan = layoutLegendBox(
		{ ...ctx.boxInput, legendCfg, insideExtras, insideSize, gradientBar },
		contents,
		{ grouped }
	)
	const { textFont, outerClass, outerStyle, innerClass, innerStyle, sectionLayoutClass, columnsApply, packSections, effectiveCols, entryColumns, alignSwatchColumn } = plan
	const liftedOuterStyle = liftLegendBox(outerStyle, legendCfg.position, titleGrowth)
	// The user's orientation governs how entries flow inside each legend;
	// a lone legend wrapped into columns stacks its entries to wrap them.
	const orientation = entryColumns > 1 ? "vertical" : legendCfg.orientation
	const sectionNodes = contents.map((content) => {
		const fontKey = legendFontKey(content.legend.titleKey as LegendChannel)
		return (
			<PlannedLegendSection
				key={content.legend.key}
				content={content}
				textFont={textFont}
				entryTextAlign={legendCfg.textAlign ?? null}
				titleFont={resolveTitleFont(labels.baseFont, "legend", labels.fontOverrides?.[fontKey])}
				titleAlignment={titleAlignmentOf(labels, fontKey)}
				titleOffset={labels.titleOffsets?.[fontKey]}
				orientation={orientation}
				entryColumns={entryColumns}
				alignEntriesStart={alignSwatchColumn}
				gradientBarStyle={gradientBar}
			/>
		)
	})

	return (
		// data-legend-root: image export walks this subtree to recreate the
		// legend as SVG (see serializeEmbedCapture in captureThumbnail.ts).
		<div
			ref={insideMeasureRef}
			data-legend-root
			data-legend-box={boxKey}
			className={outerClass}
			style={pullStyle ? { ...liftedOuterStyle, ...pullStyle } : liftedOuterStyle}
		>
			<div ref={innerRef} className={innerClass} style={innerStyle}>
				{/* ≥2 legends + >1 column: whole legends packed into
				    content-hugging columns, balanced by count. Otherwise they
				    stack — and a lone legend asked for columns already laid its
				    own entries out in them. */}
				{packSections ? (
					<LegendColumns groups={chunkColumns(sectionNodes, effectiveCols)} stackGapClass="gap-4" rowList={false} />
				) : (
					<div className={columnsApply ? undefined : sectionLayoutClass}>{sectionNodes}</div>
				)}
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
	if (!ctx || ctx.contents.length === 0) return null
	const { legendCfg } = ctx
	if (!legendCfg.separate) return <LegendBox ctx={ctx} contents={ctx.contents} legendCfg={legendCfg} {...props} />
	return (
		<div className="flex flex-col items-start" style={{ gap: LEGEND_GROUP_GAP_PX }}>
			{ctx.boxes.map((b) => (
				<LegendBox
					key={b.boxKey}
					ctx={ctx}
					contents={[b.content]}
					// Alone there is no plot to float over: each sits at the side
					// it started from.
					legendCfg={{ ...b.legendCfg, position: legendStartingPosition(b.legendCfg) }}
					boxKey={b.boxKey}
					grouped
				/>
			))}
		</div>
	)
}
