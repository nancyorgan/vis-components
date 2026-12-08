import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ChartBackgroundPainted, useChartBgStyle } from "./chartBackground"
import useMeasure from "react-use-measure"
import { useAtomValue, useSetAtom, useStore } from "jotai"
import type { CanvasMargins } from "../../lib/channelConfig"
import type { TitleOverhang } from "../../lib/facetLayoutSolver"
import {
	inkSlack,
	MARGIN_MAX_PASSES,
	measureInkExtent,
	nextMarginCorrection,
	ZERO_SIDES,
	type SideValues,
} from "../../lib/inkExtent"
import {
	DEFAULT_LABELS_CONFIG,
	hasChartTitle,
	DEFAULT_LEGEND_CONFIG,
	legendOwnConfig,
	resolveTitleFont,
	type LegendConfig,
	type LegendPreset,
} from "../../lib/labelsConfig"
import { legendPlacedCoords } from "../../lib/legendEdits"
import {
	INSIDE_AUTO_X_INSET,
	OUTER_LEGEND_GAP_PX,
	legendEdgeBuffers,
	legendGroupFrame,
	sectionLeadKey,
} from "../../lib/legendSections"
import {
	BASE_MARGIN,
	CHART_PAD,
	INSIDE_LEGEND_EDGE_BUFFER,
	subtitleReserve,
	titleReserve,
	type PlotInsets,
} from "../../lib/plotLayout"
import { resolveCanvasMargins } from "../../lib/themeConfig"
import { ALL_ENCODING_CHANNELS } from "../../lib/types"
import {
	NO_DATA_VERSIONS_HINT,
	NO_DATA_VERSIONS_TITLE,
} from "../../lib/visualDataVersions"
import { useCurrentTheme } from "../../store/useCurrentTheme"
import {
	currentEncodingsAtom,
	renderedLabelsAtom,
	currentRenderedCanvasSlackAtom,
	currentRenderedFigureSlackAtom,
	currentRenderedFitFloorAtom,
	currentRenderedPlotInsetsAtom,
	currentRenderedLayoutVersionAtom,
	legendBoxMeasures,
	currentRenderedLegendPlacedAtom,
} from "../../store/atoms"
import {
	renderChannelConfigsAtom,
	renderLegendConfigAtom,
} from "../../store/renderConfigs"
import {
	useCurrentDatasetStatus,
	useCurrentDatasetView,
} from "../../store/useCurrentDatasetView"

import { useInEditorCanvas } from "./EditorCanvasContext"
import { Legend, LegendBox, useLegendContext, type InsideExtras } from "./Legend"
import { PlotCanvas } from "./PlotCanvas"

const SpinnerIcon = () => (
	<svg
		width="14"
		height="14"
		viewBox="0 0 16 16"
		fill="none"
		aria-hidden="true"
	>
		<circle
			cx="8"
			cy="8"
			r="6"
			stroke="currentColor"
			strokeWidth="2"
			opacity="0.25"
		/>
		<path
			d="M14 8a6 6 0 0 0-6-6"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
		/>
	</svg>
)

export const ChartBody = ({
	titleOverhang,
}: {
	/** Room beside the chart area (the legend column) the chart title /
	 *  subtitle may paint into — measured by ChartCanvasBody; see PlotCanvas. */
	titleOverhang?: TitleOverhang
} = {}) => {
	const dataset = useCurrentDatasetView()
	const status = useCurrentDatasetStatus()
	const encodings = useAtomValue(currentEncodingsAtom)
	const inEditor = useInEditorCanvas()
	// Painted here only when nothing above already does (`useChartBgStyle`).
	const bgStyle = useChartBgStyle()
	if (!dataset) {
		return (
			<div
				className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center vc-muted"
				style={bgStyle}
			>
				{status === "loading" ? (
					// Rows are in flight. Blank at first — the CSS delay keeps a
					// fast load from flashing a spinner — then an acknowledged
					// wait. Pure CSS rather than a timer in state, so no effect
					// churn on every load.
					//
					// Whatever this renders must never mount the plot SVG:
					// `chartLayoutReady` treats any non-zero-sized
					// `#PLOT_SVG_ID` as a finished chart, so drawing an empty
					// one here would let the thumbnail pipeline capture it as a
					// stable frame and save a blank preview.
					<div
						role="status"
						className="flex items-center gap-2 text-sm opacity-0"
						style={{
							animation: "vc-delayed-reveal 0s linear 500ms both",
						}}
						data-dataset-loading
					>
						<style>{"@keyframes vc-delayed-reveal { to { opacity: 1 } }"}</style>
						<span className="animate-spin">
							<SpinnerIcon />
						</span>
						Loading data…
					</div>
				) : status === "error" ? (
					<>
						<div className="text-sm">Couldn&apos;t load this data set.</div>
						<div className="text-sm">
							Check your connection and reload to try again.
						</div>
					</>
				) : status === "missing" ? (
					<>
						<div className="text-sm">This data set could not be loaded.</div>
						<div className="text-sm">
							It may have been deleted from another session.
						</div>
					</>
				) : status === "no-versions" ? (
					<div role="status" data-no-data-versions>
						<div className="text-sm">{NO_DATA_VERSIONS_TITLE}</div>
						<div className="text-sm">{NO_DATA_VERSIONS_HINT}</div>
					</div>
				) : (
					<>
						<div className="text-sm">No data set loaded.</div>
					</>
				)}
			</div>
		)
	}
	// Data but nothing mapped yet: point the editor user at the two ways in.
	// An overlay, not a replacement — the (blank) plot stays mounted so
	// layout readiness behaves as it does for any other chart.
	const showHint =
		inEditor && ALL_ENCODING_CHANNELS.every((ch) => encodings[ch]?.field == null)
	// PlotCanvas handles BOTH faceted and single-panel cases — single is
	// just a 1×1 facet grid.
	if (!bgStyle && !showHint) return <PlotCanvas titleOverhang={titleOverhang} />
	return (
		<div
			className={showHint ? "relative h-full w-full" : "h-full w-full"}
			style={bgStyle}
		>
			<ChartBackgroundPainted style={bgStyle}>
				<PlotCanvas titleOverhang={titleOverhang} />
			</ChartBackgroundPainted>
			{showHint && (
				<div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm vc-muted">
					Assign variables to visual elements in the Encodings section, or
					use a Quickstart chart to get started.
				</div>
			)}
		</div>
	)
}

export const ChartCanvas = () => {
	const dataset = useCurrentDatasetView()
	const channelConfigs = useAtomValue(renderChannelConfigsAtom)
	const theme = useCurrentTheme()
	// The chart background is painted ONCE, on the outermost element — the
	// fixed canvas's frame, else the legend layout — and nothing below
	// paints it again (a translucent one would stack).
	const bgStyle = useChartBgStyle()

	if (!dataset) {
		return <ChartBody />
	}
	// Fixed canvas size (Aesthetics → Canvas size): the chart box sits inside
	// a frame that enforces the user's margins against the RENDERED ink. The
	// body element is created here, so the frame's own re-renders (every
	// layout pass) never re-render the chart tree underneath.
	const canvasSize = channelConfigs.canvasSize
	const framed = canvasSize?.enabled === true
	const body = <ChartCanvasBody bgStyle={framed ? undefined : bgStyle} />
	// Sides the visual leaves blank inherit the theme's Exporting defaults
	// (live — the theme is the current `themesAtom` entry, not a snapshot).
	return (
		<ChartBackgroundPainted style={bgStyle}>
			{framed ? (
				<CanvasMarginFrame
					margins={resolveCanvasMargins(theme, canvasSize.margins)}
					bgStyle={bgStyle}
				>
					{body}
				</CanvasMarginFrame>
			) : (
				body
			)}
		</ChartBackgroundPainted>
	)
}

/** Enforces fixed-canvas margins (`CanvasSizeConfig.margins`) by measuring
 *  the rendered ink and moving the chart box's edges so the nearest painted
 *  content on each SET side lands exactly `margin` px from the canvas edge
 *  (auto sides keep the inset at 0 — today's layout slack). The layout
 *  solver's bands leave slack nobody asked for, so this is a measure →
 *  correct → re-solve loop: each layout pass (`currentRenderedLayoutVersionAtom`)
 *  re-measures, and a side settles once its slack is within
 *  `MARGIN_TOLERANCE_PX` of the correction — normally on the second pass.
 *  `MARGIN_MAX_PASSES` self-induced passes cap a layout that flips with
 *  the box size. The measured slack is published for the sidebar's
 *  placeholders whether or not any side is set.
 *
 *  Measuring happens ONLY on a layout bump, never on the correction's own
 *  render: right after an inset changes the SVG is still the previous
 *  solve's size, so a measurement then would read stale slack. */
const CanvasMarginFrame = ({
	margins,
	bgStyle,
	children,
}: {
	margins: CanvasMargins
	bgStyle: React.CSSProperties | undefined
	children: React.ReactNode
}) => {
	const boxRef = useRef<HTMLDivElement>(null)
	const [correction, setCorrection] = useState<SideValues>({ ...ZERO_SIDES })
	// Refs, not deps: the effect below must run on layout bumps ONLY. A
	// margin edit changes the inset in the same render, which re-solves and
	// bumps on its own; measuring at edit time would read the previous
	// solve's SVG against the new box and chase a bogus slack first.
	const correctionRef = useRef(correction)
	const marginsRef = useRef(margins)
	// Synced in a layout effect (never during render), declared BEFORE the
	// measuring effect so it always sees the committed values.
	useLayoutEffect(() => {
		correctionRef.current = correction
		marginsRef.current = margins
	})
	const layoutVersion = useAtomValue(currentRenderedLayoutVersionAtom)
	const setSlack = useSetAtom(currentRenderedCanvasSlackAtom)
	// Passes this frame caused itself (a correction → re-solve → bump), so a
	// layout that never settles stops being chased.
	const selfPasses = useRef(0)
	const pending = useRef(false)

	useLayoutEffect(() => {
		const box = boxRef.current
		if (!box) return
		const ink = measureInkExtent(box)
		if (!ink) return
		const slack = inkSlack(ink, box.offsetWidth, box.offsetHeight)
		const rounded: SideValues = {
			top: Math.round(slack.top),
			right: Math.round(slack.right),
			bottom: Math.round(slack.bottom),
			left: Math.round(slack.left),
		}
		setSlack((prev) =>
			prev &&
			prev.top === rounded.top &&
			prev.right === rounded.right &&
			prev.bottom === rounded.bottom &&
			prev.left === rounded.left
				? prev
				: rounded,
		)
		if (pending.current) {
			pending.current = false
			selfPasses.current += 1
		} else {
			selfPasses.current = 0
		}
		const next = nextMarginCorrection(
			marginsRef.current,
			slack,
			correctionRef.current,
		)
		if (!next || selfPasses.current >= MARGIN_MAX_PASSES) return
		pending.current = true
		setCorrection(next)
	}, [layoutVersion, setSlack])

	useEffect(() => () => setSlack(null), [setSlack])

	const inset = (side: keyof SideValues): number =>
		margins[side] == null ? 0 : margins[side] - correction[side]

	return (
		<div
			className="relative h-full w-full overflow-hidden"
			style={bgStyle}
			data-canvas-margin-frame
		>
			<div
				ref={boxRef}
				className="absolute"
				data-canvas-margin-box
				style={{
					top: inset("top"),
					right: inset("right"),
					bottom: inset("bottom"),
					left: inset("left"),
				}}
			>
				{children}
			</div>
		</div>
	)
}

const ChartCanvasBody = ({
	bgStyle,
}: {
	bgStyle: React.CSSProperties | undefined
}) => {
	const legendCfg: LegendConfig = {
		...DEFAULT_LEGEND_CONFIG,
		...useAtomValue(renderLegendConfigAtom),
	}
	// "Format legends separately": a box per legend, each on its own side.
	if (legendCfg.separate) return <SeparateLegendsLayout bgStyle={bgStyle} />
	return <SharedLegendLayout legendCfg={legendCfg} bgStyle={bgStyle} />
}

/** One box holds every legend, beside the chart or floating over it. */
const SharedLegendLayout = ({
	legendCfg,
	bgStyle,
}: {
	legendCfg: LegendConfig
	bgStyle: React.CSSProperties | undefined
}) => {
	const figureSlack = useAtomValue(currentRenderedFigureSlackAtom)
	const fitFloor = useAtomValue(currentRenderedFitFloorAtom)

	const pos = legendCfg.position

	// Chart title / subtitle overhang: beside a left / right legend the band
	// above the legend is blank, and PlotCanvas lets those two texts paint
	// past the SVG box into it (LAYOUT.md §7). The room is MEASURED, not
	// derived from the legend's sizing rules: the column is whatever the flex
	// row gave the legend (content width, fixed width, multi-column cap,
	// margins), so row − chart area is exact. Layout sizes (`offsetSize`),
	// like PlotCanvas's own bounds; the figure-slack pull below is paint-only
	// and never changes them. The hooks run unconditionally; only a side
	// legend reports any room, and the inside layout never reads it.
	const [rowRef, rowBounds] = useMeasure({ offsetSize: true })
	const [chartRef, chartBounds] = useMeasure({ offsetSize: true })

	// Where the preset has put the legend, as the X / Y a floating legend
	// would need to sit on the same spot: the Legend panel shows them in its
	// X / Y inputs, and the first one typed floats the legend from here
	// (`legendCoordinatePatch`). Read off the DOM — the placement is the flex
	// row's, the legend's own margins and the figure-slack pull together, so
	// the painted box is the only exact answer. Both rects are the page's, so
	// a display-only scale on the canvas (narrow screens) cancels out; the
	// plot's insets are layout px and take that scale first.
	const rowEl = useRef<HTMLDivElement | null>(null)
	const setRowRef = useCallback(
		(el: HTMLDivElement | null) => {
			rowEl.current = el
			rowRef(el)
		},
		[rowRef],
	)
	const plotInsets = useAtomValue(currentRenderedPlotInsetsAtom)
	const layoutVersion = useAtomValue(currentRenderedLayoutVersionAtom)
	const setPlaced = useSetAtom(currentRenderedLegendPlacedAtom)
	const measurePlaced = useCallback(() => {
		const row = rowEl.current
		const box = row?.querySelector("[data-legend-root]")?.firstElementChild
		const chart = row?.querySelector<HTMLElement>("[data-editor-chart-plot]")
		let next: { x: number; y: number } | null = null
		if (box && chart && plotInsets && chart.offsetWidth > 0 && chart.offsetHeight > 0) {
			const boxRect = box.getBoundingClientRect()
			const chartRect = chart.getBoundingClientRect()
			const sx = chartRect.width / chart.offsetWidth
			const sy = chartRect.height / chart.offsetHeight
			next = legendPlacedCoords(boxRect, {
				left: chartRect.left + sx * (CHART_PAD + plotInsets.left),
				top: chartRect.top + sy * (CHART_PAD + plotInsets.top),
				width: sx * (chart.offsetWidth - 2 * CHART_PAD - plotInsets.left - plotInsets.right),
				height: sy * (chart.offsetHeight - 2 * CHART_PAD - plotInsets.top - plotInsets.bottom),
			})
		}
		setPlaced((prev) =>
			prev?.x === next?.x && prev?.y === next?.y ? prev : next,
		)
	}, [plotInsets, setPlaced])
	// After every render of this layout, and whenever the legend box itself
	// resizes (a longer label re-centers a bottom legend without resizing
	// the row or the chart area).
	useLayoutEffect(() => {
		if (pos === "inside") {
			setPlaced(null)
			return
		}
		measurePlaced()
		// The root too: a side legend's box moves without resizing when its
		// own top padding changes (a wrapped title lifts it).
		const root = rowEl.current?.querySelector("[data-legend-root]")
		const box = root?.firstElementChild
		if (!root || !box || typeof ResizeObserver === "undefined") return
		const observer = new ResizeObserver(measurePlaced)
		observer.observe(root)
		observer.observe(box)
		return () => observer.disconnect()
	}, [pos, measurePlaced, setPlaced, layoutVersion, rowBounds, chartBounds, figureSlack])
	useEffect(() => () => setPlaced(null), [setPlaced])
	const legendColumn =
		(pos === "left" || pos === "right") &&
		rowBounds.width > 0 &&
		chartBounds.width > 0
			? Math.max(0, rowBounds.width - chartBounds.width)
			: 0
	// The SVG sits inside the chart area's own `p-3`, so that pad is room too.
	const overhang = legendColumn > 0 ? CHART_PAD + legendColumn : 0
	const titleOverhang = useMemo<TitleOverhang>(
		() => ({
			left: pos === "left" ? overhang : 0,
			right: pos === "right" ? overhang : 0,
		}),
		[pos, overhang],
	)

	if (pos === "inside") {
		return (
			<FloatingLegendsArea
				className="h-full w-full"
				bgStyle={bgStyle}
				legends={[{ boxKey: "", legendCfg }]}
				renderLegend={(_, place) => <Legend {...place} />}
			/>
		)
	}

	const stacked = pos === "top" || pos === "bottom"
	const flexDirection = stacked ? "flex-col" : "flex-row"
	const legendFirst = pos === "top" || pos === "left"
	// The legend and the chart share the page along one axis, and both ask
	// for room on it (LAYOUT.md §2). The chart takes what the legend leaves,
	// down to the smallest area it still fits (`fitFloor`: its titles and
	// base margins around a plot squeezed to nothing). Past that the legend
	// is what gives way: it may shrink and scrolls inside itself
	// (`legendSections`), so the chart area is never left smaller than its
	// canvas — which is what used to push the plot off the page and raise a
	// scrollbar under a legend taller than the page. The floor is the
	// solver's, plus this area's own pad; a legend that fits is untouched.
	const floor = stacked ? fitFloor.height : fitFloor.width
	const chartFloor: React.CSSProperties | undefined =
		floor > 0
			? stacked
				? { minHeight: floor + 2 * CHART_PAD }
				: { minWidth: floor + 2 * CHART_PAD }
			: undefined
	const chart = (
		// data-editor-chart-plot: the Export modal's Embed tab measures this
		// (the plot area sans legend) to size the split-legend "chart" iframe,
		// so the snippet inherits the on-screen chart dimensions.
		<div
			ref={chartRef}
			className="min-h-0 min-w-0 flex-1 p-3"
			style={chartFloor}
			key="chart"
			data-editor-chart-plot
		>
			<ChartBody titleOverhang={titleOverhang} />
		</div>
	)
	// Fixed aspect ratio: the figure is centered in the chart area, so the
	// solver's slack sits as blank SVG between figure and legend. Pull the
	// legend inward by half of it → it hugs the figure at its normal
	// distance, and the [figure][legend] ensemble centers in the viewport.
	// The pull is a paint-only `transform`: it moves pixels without touching
	// flex layout, so the chart's measured width never changes — no
	// measure→solve feedback, the slack atom publishes once per real resize,
	// and the [slack/2][figure][legend][slack/2] ensemble-centering math
	// holds exactly. (Margins were rejected: a negative main-axis margin on
	// a flex item frees up main-axis space, which the `flex-1` chart absorbs
	// — growing the chart instead of moving the legend, and re-triggering
	// the solve.) zIndex keeps the legend painted above the (blank) SVG edge
	// it now genuinely overlaps. The pull goes on the Legend root via
	// `pullStyle` rather than a wrapper div: the root's flex-sensitive
	// classes (`flex-shrink-0`, `self-end`/`self-center`, cross-axis
	// stretch, `maxWidth: 100%`-based caps) must stay direct flex items of
	// this container or ratio-off layouts would shift. When the slack is 0
	// the transform is `translate(0px)` → no-op.
	const pull: React.CSSProperties =
		pos === "right"
			? { transform: `translateX(${-figureSlack.x / 2}px)` }
			: pos === "left"
				? { transform: `translateX(${figureSlack.x / 2}px)` }
				: pos === "bottom"
					? { transform: `translateY(${-figureSlack.y / 2}px)` }
					: { transform: `translateY(${figureSlack.y / 2}px)` }
	const legend = (
		<Legend
			key="legend"
			pullStyle={{ position: "relative", zIndex: 10, ...pull }}
		/>
	)

	return (
		<div
			ref={setRowRef}
			className={`flex h-full w-full ${flexDirection}`}
			style={bgStyle}
		>
			{legendFirst ? legend : chart}
			{legendFirst ? chart : legend}
		</div>
	)
}

/** "Format legends separately": every legend is a box of its own, placed by
 *  its own position (`legendOwnConfig`). Legends on one side share that
 *  side's frame (`legendGroupFrame`), in the legends' order — stacked at the
 *  left / right, side by side at the top / bottom; floating ones sit over
 *  the chart area. The top and bottom groups span the page; the left and
 *  right ones flank the chart between them. */
const SeparateLegendsLayout = ({
	bgStyle,
}: {
	bgStyle: React.CSSProperties | undefined
}) => {
	const ctx = useLegendContext()
	const figureSlack = useAtomValue(currentRenderedFigureSlackAtom)
	const fitFloor = useAtomValue(currentRenderedFitFloorAtom)
	const plotInsets = useAtomValue(currentRenderedPlotInsetsAtom)
	const layoutVersion = useAtomValue(currentRenderedLayoutVersionAtom)
	const labels = useAtomValue(renderedLabelsAtom)
	const store = useStore()
	// The side columns' widths: room the chart title may paint into, and the
	// distance a top / bottom group's alignment to the plot must skip. With
	// the top / bottom bands' heights, also the room floating legends may sit
	// in beyond the chart area (`FloatingLegendsArea`).
	const [leftRef, leftBounds] = useMeasure({ offsetSize: true })
	const [rightRef, rightBounds] = useMeasure({ offsetSize: true })
	const [topRef, topBounds] = useMeasure({ offsetSize: true })
	const [bottomRef, bottomBounds] = useMeasure({ offsetSize: true })
	const rowEl = useRef<HTMLDivElement | null>(null)

	const boxes = (ctx?.list.sections ?? []).map((section) => {
		const boxKey = sectionLeadKey(section)
		return {
			boxKey: boxKey as string,
			section,
			legendCfg: legendOwnConfig(ctx?.legendCfg ?? DEFAULT_LEGEND_CONFIG, boxKey),
		}
	})
	const at = (pos: LegendConfig["position"]) => boxes.filter((b) => b.legendCfg.position === pos)
	const has = (pos: LegendPreset) => boxes.some((b) => b.legendCfg.position === pos)
	const leftCol = has("left") && leftBounds.width > 0 ? leftBounds.width + OUTER_LEGEND_GAP_PX : 0
	const rightCol =
		has("right") && rightBounds.width > 0 ? rightBounds.width + OUTER_LEGEND_GAP_PX : 0
	const topBand = has("top") && topBounds.height > 0 ? topBounds.height + OUTER_LEGEND_GAP_PX : 0
	const bottomBand =
		has("bottom") && bottomBounds.height > 0 ? bottomBounds.height + OUTER_LEGEND_GAP_PX : 0

	// Where each preset legend sits, as the X / Y a floating legend would
	// need for the same spot (see SharedLegendLayout): its own X / Y inputs
	// show them, and the first one typed floats it from there.
	const measurePlaced = useCallback(() => {
		const row = rowEl.current
		if (!row) return
		const plotBox = row.querySelector<HTMLElement>("[data-plot-box]")
		for (const root of row.querySelectorAll<HTMLElement>(
			"[data-legend-group] > [data-legend-root]",
		)) {
			const box = root.firstElementChild
			let next: { x: number; y: number } | null = null
			if (box && plotBox && plotInsets && plotBox.offsetWidth > 0 && plotBox.offsetHeight > 0) {
				const boxRect = box.getBoundingClientRect()
				const plotRect = plotBox.getBoundingClientRect()
				const sx = plotRect.width / plotBox.offsetWidth
				const sy = plotRect.height / plotBox.offsetHeight
				next = legendPlacedCoords(boxRect, {
					left: plotRect.left + sx * plotInsets.left,
					top: plotRect.top + sy * plotInsets.top,
					width: sx * (plotBox.offsetWidth - plotInsets.left - plotInsets.right),
					height: sy * (plotBox.offsetHeight - plotInsets.top - plotInsets.bottom),
				})
			}
			const placedAtom = legendBoxMeasures(root.dataset.legendBox ?? "").placed
			const prev = store.get(placedAtom)
			if (prev?.x !== next?.x || prev?.y !== next?.y) store.set(placedAtom, next)
		}
	}, [plotInsets, store])
	const placement = boxes.map((b) => `${b.boxKey}:${b.legendCfg.position}`).join(" ")
	useLayoutEffect(() => {
		measurePlaced()
		const row = rowEl.current
		if (!row || typeof ResizeObserver === "undefined") return
		const observer = new ResizeObserver(measurePlaced)
		observer.observe(row)
		for (const root of row.querySelectorAll("[data-legend-group] > [data-legend-root]")) {
			observer.observe(root)
			if (root.firstElementChild) observer.observe(root.firstElementChild)
		}
		return () => observer.disconnect()
	}, [measurePlaced, placement, layoutVersion, figureSlack, leftBounds, rightBounds])

	const overhangLeft = leftCol > 0 ? CHART_PAD + leftCol : 0
	const overhangRight = rightCol > 0 ? CHART_PAD + rightCol : 0
	const titleOverhang = useMemo<TitleOverhang>(
		() => ({ left: overhangLeft, right: overhangRight }),
		[overhangLeft, overhangRight],
	)
	const room = useMemo<InsideExtras>(
		() => ({ top: topBand, right: rightCol, bottom: bottomBand, left: leftCol }),
		[topBand, rightCol, bottomBand, leftCol],
	)

	if (!ctx) {
		return (
			<div className="h-full w-full p-3" style={bgStyle} data-editor-chart-plot>
				<ChartBody />
			</div>
		)
	}

	// The chart takes what the legends leave, down to the smallest area it
	// still fits (see SharedLegendLayout): past that the legend groups give
	// way and scroll inside themselves.
	const chartFloor: React.CSSProperties = {
		...((has("top") || has("bottom")) && fitFloor.height > 0
			? { minHeight: fitFloor.height + 2 * CHART_PAD }
			: {}),
		...((has("left") || has("right")) && fitFloor.width > 0
			? { minWidth: fitFloor.width + 2 * CHART_PAD }
			: {}),
	}
	// Fixed aspect ratio: pull each group in by half the figure's centering
	// slack so it hugs the figure (paint-only; see SharedLegendLayout).
	const pull = (pos: LegendPreset): string =>
		pos === "right"
			? `translateX(${-figureSlack.x / 2}px)`
			: pos === "left"
				? `translateX(${figureSlack.x / 2}px)`
				: pos === "bottom"
					? `translateY(${-figureSlack.y / 2}px)`
					: `translateY(${figureSlack.y / 2}px)`
	const group = (pos: LegendPreset) => {
		const items = at(pos)
		if (items.length === 0) return null
		const frame = legendGroupFrame(pos, labels, plotInsets, { left: leftCol, right: rightCol })
		return (
			<div
				ref={
					pos === "left" ? leftRef : pos === "right" ? rightRef : pos === "top" ? topRef : bottomRef
				}
				data-legend-group={pos}
				className={frame.className}
				style={{ ...frame.style, position: "relative", zIndex: 10, transform: pull(pos) }}
			>
				{items.map((b) => (
					<LegendBox
						key={b.boxKey}
						ctx={ctx}
						sections={[b.section]}
						legendCfg={b.legendCfg}
						boxKey={b.boxKey}
						grouped
					/>
				))}
			</div>
		)
	}
	const floating = at("inside")
	const chartArea =
		floating.length > 0 ? (
			<FloatingLegendsArea
				className="min-h-0 min-w-0 flex-1"
				style={chartFloor}
				legends={floating}
				room={room}
				renderLegend={(b, place) => (
					<LegendBox
						ctx={ctx}
						sections={[b.section]}
						legendCfg={b.legendCfg}
						boxKey={b.boxKey}
						{...place}
					/>
				)}
			/>
		) : (
			<div className="min-h-0 min-w-0 flex-1 p-3" style={chartFloor} data-editor-chart-plot>
				<div className="h-full w-full" data-plot-box>
					<ChartBody titleOverhang={titleOverhang} />
				</div>
			</div>
		)

	return (
		<div ref={rowEl} className="flex h-full w-full flex-col" style={bgStyle}>
			{group("top")}
			<div className="flex min-h-0 min-w-0 flex-1 flex-row">
				{group("left")}
				{chartArea}
				{group("right")}
			</div>
			{group("bottom")}
		</div>
	)
}

/** Breathing room (px) kept between an inside legend and the canvas edge. The
 *  reservation below solves for the legend landing this far short of the
 *  edge, and the legend's own position clamp (`legendSections`) uses the same
 *  inset, so a corner/edge legend never sits right against the boundary. */
export const EDGE_BUFFER = INSIDE_LEGEND_EDGE_BUFFER
const EVEN_EDGE_BUFFERS: InsideExtras = {
	top: EDGE_BUFFER,
	right: EDGE_BUFFER,
	bottom: EDGE_BUFFER,
	left: EDGE_BUFFER,
}

/** One floating legend, as `FloatingLegendsArea` is handed it. */
type FloatingLegend = { boxKey: string; legendCfg: LegendConfig }
/** What the area hands back for each: where the plot it floats over sits. */
type FloatingPlace = {
	insideExtras: InsideExtras
	insideMeasureRef: (el: HTMLElement | null) => void
	insideSize: { width: number; height: number }
}
type BoxSize = { width: number; height: number }
const NO_SIZE: BoxSize = { width: 0, height: 0 }
const NO_ROOM: InsideExtras = { top: 0, right: 0, bottom: 0, left: 0 }

/** Measures one floating legend's layout size (`offsetSize`, like the
 *  canvas: a display-only scale on a narrow screen must not count) and
 *  reports it up, so the area can reserve room for every one of them. */
const FloatingLegendSlot = ({
	boxKey,
	onSize,
	children,
}: {
	boxKey: string
	onSize: (boxKey: string, size: BoxSize) => void
	children: (ref: (el: HTMLElement | null) => void) => React.ReactNode
}) => {
	const [ref, bounds] = useMeasure({ offsetSize: true })
	const { width, height } = bounds
	useLayoutEffect(() => {
		onSize(boxKey, { width, height })
	}, [boxKey, width, height, onSize])
	return <>{children(ref)}</>
}

/** Publishes an auto-X floating legend's effective X for its X input's
 *  placeholder (see `currentRenderedInsideAutoXAtom`). */
const AutoXPublisher = ({ boxKey, autoX }: { boxKey: string; autoX: number | null }) => {
	const setRenderedAutoX = useSetAtom(legendBoxMeasures(boxKey).autoX)
	useEffect(() => {
		setRenderedAutoX(autoX)
		return () => setRenderedAutoX(null)
	}, [autoX, setRenderedAutoX])
	return null
}

/** The chart area with legends floating over it at user-supplied
 *  plot-area-normalized coords (one legend, or — while legends are formatted
 *  separately — each floating one). When a (top-left-anchored) legend's body
 *  spills past the canvas — whether the coord is out of the plot rectangle
 *  (`insideY < 0`, `insideY > 1`, …) OR just an in-bounds coord near the
 *  right/bottom edge whose legend runs off-canvas (e.g. a top-right legend at
 *  X≈0.96) — shrink the chart side that overflows so the legend has visible
 *  room instead of getting clipped or pushing the viewport into scroll.
 *  Mirrors what the "bottom" preset does, but driven by the user's exact
 *  coords. With several legends each side reserves what its neediest one
 *  asks for.
 *
 *  `room` is the page around this area that the other legends' columns and
 *  bands take (legends formatted separately). The floating legends float
 *  over it too, on a layer above those legends: one floated from a side it
 *  shared keeps the spot it had there instead of being squeezed into this
 *  area. The chart title may paint into the side columns as well. */
const FloatingLegendsArea = <T extends FloatingLegend>({
	legends,
	renderLegend,
	className,
	bgStyle,
	style,
	room = NO_ROOM,
}: {
	legends: T[]
	renderLegend: (legend: T, place: FloatingPlace) => React.ReactNode
	className: string
	bgStyle?: React.CSSProperties
	style?: React.CSSProperties
	/** Page past each edge of this area held by the other legends. */
	room?: InsideExtras
}) => {
	// `offsetSize`: measure LAYOUT size (offsetWidth/Height), not the
	// bounding rect. On narrow screens the editor shrinks a fixed-size
	// canvas with a display-only CSS transform (EditorLayout); the rect
	// would report the shrunken size and the chart would solve for it,
	// then be scaled down again. Same in PlotCanvas.
	const [canvasRef, canvasBounds] = useMeasure({ offsetSize: true })
	const [sizes, setSizes] = useState<Record<string, BoxSize>>({})
	const onSize = useCallback((boxKey: string, size: BoxSize) => {
		setSizes((prev) => {
			const was = prev[boxKey]
			return was && was.width === size.width && was.height === size.height
				? prev
				: { ...prev, [boxKey]: size }
		})
	}, [])
	const labels = useAtomValue(renderedLabelsAtom)
	const hasTitle = hasChartTitle(labels)
	const hasSubtitle = !!(labels.subtitle ?? DEFAULT_LABELS_CONFIG.subtitle)
	// Font-derived, matching the solver's bands (see plotLayout.titleReserve)
	// so the inside-legend plot mapping stays glued to the real plot top.
	const titleReserves =
		(hasTitle
			? titleReserve(
					resolveTitleFont(labels.baseFont, "primary", labels.fontOverrides?.title)
						.size
				)
			: 0) +
		(hasSubtitle
			? subtitleReserve(
					resolveTitleFont(
						labels.baseFont,
						"subtitle",
						labels.fontOverrides?.subtitle
					).size
				)
			: 0)
	const figureSlack = useAtomValue(currentRenderedFigureSlackAtom)
	// Where the solved plot sits in its canvas (`null` before the first
	// solve). The legend's coordinates are fractions of THAT plot, so both
	// the room reserved for it and its own position are worked out from it —
	// not from the base margins, which stop being the plot's as soon as a
	// tick label, a title or a facet strip grows one.
	const plotInsets = useAtomValue(currentRenderedPlotInsetsAtom)
	// The reservation pads the chart, and the pad must not feed back into
	// what it was computed from. The plot's MARGINS (its insets without the
	// centering slack of a fixed aspect ratio) do not move when the chart is
	// padded; the slack does. So the reservation sees the margins, and the
	// slack is only ever added to the legend's own mapping.
	const plotMargins = plotInsets
		? {
				top: plotInsets.top - figureSlack.y / 2,
				right: plotInsets.right - figureSlack.x / 2,
				bottom: plotInsets.bottom - figureSlack.y / 2,
				left: plotInsets.left - figureSlack.x / 2,
			}
		: null
	const extras: InsideExtras = { top: 0, right: 0, bottom: 0, left: 0 }
	for (const { boxKey, legendCfg } of legends) {
		const size = sizes[boxKey] ?? NO_SIZE
		const own = computeInsideExtras({
			insideX: legendCfg.insideX,
			insideY: legendCfg.insideY,
			canvasW: canvasBounds.width,
			canvasH: canvasBounds.height,
			legendW: size.width,
			legendH: size.height,
			titleReserves,
			plotMargins,
			edgeBuffers: legendEdgeBuffers(legendCfg),
			room,
		})
		extras.top = Math.max(extras.top, own.top)
		extras.right = Math.max(extras.right, own.right)
		extras.bottom = Math.max(extras.bottom, own.bottom)
		extras.left = Math.max(extras.left, own.left)
	}
	// The legend's inside coords map over the plot area via insideExtras,
	// measured from the edges of the layer the legends sit on (this area
	// plus the room). The solved insets already include the centering slack;
	// without them (first paint) the slack is added here, to the legend's
	// mapping only.
	const slack = plotInsets ? { x: 0, y: 0 } : figureSlack
	const legendExtras: InsideExtras = {
		top: extras.top + room.top + slack.y / 2,
		right: extras.right + room.right + slack.x / 2,
		bottom: extras.bottom + room.bottom + slack.y / 2,
		left: extras.left + room.left + slack.x / 2,
	}
	const hasRoom = room.top > 0 || room.right > 0 || room.bottom > 0 || room.left > 0
	// When X is auto (null = right-edge-anchored upper-right corner), publish
	// the equivalent top-left-anchored X so the Legend panel's X input can
	// show it as its placeholder — typing/stepping then starts from where the
	// legend actually sits instead of jumping it back to the left. Mirrors
	// the legend's own calc(): plot width = canvas minus the same horizontal
	// reserve (extras.left/right are 0 in the auto case).
	const autoPlotW = plotInsets
		? canvasBounds.width - 2 * CHART_PAD - plotInsets.left - plotInsets.right
		: canvasBounds.width -
			(2 * CHART_PAD + BASE_MARGIN.left + BASE_MARGIN.right) -
			figureSlack.x
	const autoXOf = ({ boxKey, legendCfg }: FloatingLegend): number | null => {
		const width = (sizes[boxKey] ?? NO_SIZE).width
		return legendCfg.insideX == null && autoPlotW > 0 && width > 0
			? 1 - INSIDE_AUTO_X_INSET - width / autoPlotW
			: null
	}
	// The chart area is padded to make room for a legend parked beside the
	// plot. Like the band over a left / right legend, that room (and the
	// area's own pad) is room the chart title and subtitle may paint into
	// (LAYOUT.md §7). Without it a title wider than the padded chart had
	// nowhere to go: "Adjust position" X did nothing.
	const overhangLeft = CHART_PAD + extras.left + room.left
	const overhangRight = CHART_PAD + extras.right + room.right
	const titleOverhang = useMemo<TitleOverhang>(
		() => ({ left: overhangLeft, right: overhangRight }),
		[overhangLeft, overhangRight],
	)
	return (
		<div
			ref={canvasRef}
			// With room around it the area must not clip: its legends' layer
			// and the chart title reach into that room. The layer clips them.
			className={`relative ${hasRoom ? "" : "overflow-hidden "}${className}`}
			style={bgStyle || style ? { ...bgStyle, ...style } : undefined}
		>
			<div
				className="h-full w-full"
				style={{
					paddingTop: CHART_PAD + extras.top,
					paddingRight: CHART_PAD + extras.right,
					paddingBottom: CHART_PAD + extras.bottom,
					paddingLeft: CHART_PAD + extras.left,
				}}
			>
				{/* data-plot-box: exactly the plot SVG's box, for measuring
				 *  where a legend sits against the plot. */}
				<div className="h-full w-full" data-plot-box>
					<ChartBody titleOverhang={titleOverhang} />
				</div>
			</div>
			{/* The layer the legends float on: this area plus the room, above
			 *  the side legends (z-index 10). It takes no pointer events, so
			 *  the chart and those legends under it still get theirs; each
			 *  floating legend takes its own back. */}
			<div
				className="pointer-events-none absolute overflow-hidden"
				style={{
					top: -room.top,
					right: -room.right,
					bottom: -room.bottom,
					left: -room.left,
					zIndex: 20,
				}}
			>
				{legends.map((legend) => (
					<FloatingLegendSlot key={legend.boxKey} boxKey={legend.boxKey} onSize={onSize}>
						{(ref) => (
							<div className="pointer-events-auto">
								<AutoXPublisher boxKey={legend.boxKey} autoX={autoXOf(legend)} />
								{renderLegend(legend, {
									insideExtras: legendExtras,
									insideMeasureRef: ref,
									insideSize: sizes[legend.boxKey] ?? NO_SIZE,
								})}
							</div>
						)}
					</FloatingLegendSlot>
				))}
			</div>
		</div>
	)
}

/** Below this efficiency, padding a side stops being worth it — see
 *  `reserveGain`. The one tunable here. Lower keeps the exact fit over more
 *  of the plot but steepens the taper (the padding then changes faster as
 *  the legend moves through it): at 0.5 a legend as tall as the canvas moved
 *  the plot about 5 px per px of its own movement; at 0.7 about 2. */
const MIN_RESERVE_EFFICIENCY = 0.7

/** Padding per pixel of spill, given how efficiently padding a side moves
 *  the legend (`efficiency` = px the legend's edge moves per px of padding).
 *
 *  The legend's position is a FRACTION of the plot, so padding the chart by
 *  `e` on a side moves the legend by only `efficiency × e`: 1 when it is
 *  anchored at that edge of the plot, falling to 0 at the opposite edge.
 *  Clearing a spill exactly therefore takes `spill / efficiency` — and near
 *  efficiency 0 that asks for the whole chart to make room for one more
 *  legend row (at the default Y of 0.98 the bottom's efficiency is 0.02: fifty
 *  pixels of padding per pixel of legend).
 *
 *  So the exact answer is used only where padding is efficient. Below
 *  `MIN_RESERVE_EFFICIENCY` the gain falls smoothly to 0 instead, the plot
 *  keeps its size, and the legend's own position clamp (`legendSections`)
 *  holds it in view by sliding it to the edge. Continuous in the efficiency,
 *  and never more than `1 / MIN_RESERVE_EFFICIENCY` px of padding per px of
 *  legend. */
const reserveGain = (efficiency: number): number =>
	efficiency >= MIN_RESERVE_EFFICIENCY
		? 1 / efficiency
		: Math.max(0, efficiency) / MIN_RESERVE_EFFICIENCY ** 2

/** Room the chart gives up on each side so an inside legend placed past (or
 *  against) the canvas edge stays in view. Each side is solved independently
 *  (assuming the perpendicular sides need no extras), which leaves a tiny
 *  slack when both X and Y are outside the plot rectangle — acceptable for
 *  the use case (legend in a corner). Returns 0 on first paint while
 *  measurements are still `0`.
 *
 *  The legend is anchored by its TOP-LEFT corner at plot-relative
 *  (insideX, insideY) — (0, 0) the plot's bottom-left, (1, 1) its top-right —
 *  and extends right and down. With no extras its box is
 *
 *      left = plotLeft + insideX × plotW        top = plotBottom − insideY × plotH
 *
 *  and each side's SPILL is how far that box passes the canvas edge (less
 *  `EDGE_BUFFER`). A side's padding is `spill × reserveGain(efficiency)`:
 *
 *      side     efficiency   exact when
 *      right    insideX      insideX ≥ 0.7
 *      bottom   1 − insideY  insideY ≤ 0.3
 *      left     1 − insideX  always (it only spills when insideX < 0)
 *      top      insideY      always (it only spills when insideY > 1)
 *
 *  No side is switched on by a threshold: each is 0 exactly while its spill
 *  is, and grows from there, so moving the legend or growing it never steps
 *  the padding. And no side can take more than the plot has.
 *
 *  `room` is page beyond the canvas the legend may also sit in (the legend
 *  columns and bands around a chart whose legends are formatted
 *  separately): the edges it spills past are the room's, while the padding
 *  still only shrinks the canvas. */
export const computeInsideExtras = ({
	insideX,
	insideY,
	canvasW,
	canvasH,
	legendW,
	legendH,
	titleReserves,
	plotMargins,
	edgeBuffers = EVEN_EDGE_BUFFERS,
	room = NO_ROOM,
}: {
	/** `null` = auto: right-edge-anchored in the plot's upper-right corner,
	 *  which by construction never extends past the plot horizontally — no
	 *  left/right reservation needed. */
	insideX: number | null
	insideY: number
	canvasW: number
	canvasH: number
	legendW: number
	legendH: number
	/** The chart title / subtitle bands, for the fallback margins below. */
	titleReserves: number
	/** The solved plot's margins inside its canvas (its insets without any
	 *  aspect-ratio centering slack). Omitted / `null` before the first solve:
	 *  the base margins plus the title bands stand in. */
	plotMargins?: PlotInsets | null
	/** How far short of each canvas edge the legend is to land
	 *  (`legendEdgeBuffers`). */
	edgeBuffers?: InsideExtras
	/** Room past each canvas edge the legend may sit in (see above). */
	room?: InsideExtras
}): InsideExtras => {
	if (canvasW <= 0 || canvasH <= 0) {
		return { top: 0, right: 0, bottom: 0, left: 0 }
	}
	const plot: PlotInsets = plotMargins ?? {
		top: BASE_MARGIN.top + titleReserves,
		right: BASE_MARGIN.right,
		bottom: BASE_MARGIN.bottom,
		left: BASE_MARGIN.left,
	}
	// Worked in the room's frame: the area the legend may use, with the room
	// added to the plot's margins, so the plot itself is unchanged.
	const areaW = canvasW + room.left + room.right
	const areaH = canvasH + room.top + room.bottom
	const margins: PlotInsets = {
		top: plot.top + room.top,
		right: plot.right + room.right,
		bottom: plot.bottom + room.bottom,
		left: plot.left + room.left,
	}
	const horizontalConst = 2 * CHART_PAD + margins.left + margins.right
	const verticalConst = 2 * CHART_PAD + margins.top + margins.bottom
	// The plot with no extras. A side can give up at most all of it.
	const plotW = Math.max(0, areaW - horizontalConst)
	const plotH = Math.max(0, areaH - verticalConst)
	const reserve = (spill: number, efficiency: number, available: number): number =>
		Math.min(available, Math.max(0, spill) * reserveGain(efficiency))

	const boxTop = areaH - CHART_PAD - margins.bottom - insideY * plotH
	const bottom = reserve(boxTop + legendH - (areaH - edgeBuffers.bottom), 1 - insideY, plotH)
	const top = reserve(edgeBuffers.top - boxTop, insideY, plotH)
	if (insideX == null) return { top, right: 0, bottom, left: 0 }

	const boxLeft = CHART_PAD + margins.left + insideX * plotW
	const right = reserve(boxLeft + legendW - (areaW - edgeBuffers.right), insideX, plotW)
	const left = reserve(edgeBuffers.left - boxLeft, 1 - insideX, plotW)
	return { top, right, bottom, left }
}
