import { max } from "d3-array"
import { useId, useMemo, useState } from "react"
import { useAtomValue } from "jotai"
import { computeKde } from "../../lib/aggregators/distributions"
import { dateColumnText } from "../../lib/rawTextByTime"
import {
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	type DistributionOverlayConfig,
} from "../../lib/channelConfig"
import type { ScatterRendererProps } from "../../lib/chartRendererProps"
import { cartesian } from "./coords"
import { buildPatternDefsFromItems } from "../../lib/buildPatternDefs"
import { connectionSampleKey, sampleMarkersByConnection } from "../../lib/connectionSampling"
import { densityCurveGroupField } from "../../lib/colorSlots"
import { sortByDrawOrder } from "../../lib/drawOrder"
import { effectiveType } from "../../lib/fieldType"
import { intervalEndRow, intervalEndLevels } from "../../lib/intervalEnds"
import { intervalEndView } from "../../lib/intervalEndScales"
import {
	intervalBoundNames,
	usesIntervalBounds,
	withIntervalBounds,
} from "../../lib/intervalLabels"
import {
	intervalAxisTitle,
	intervalTooltipFields,
	lineOrderAxis,
	resolveIntervalLineWidth,
} from "../../lib/intervals"
import { intervalLineWidthResolver } from "../../lib/intervalLineStyle"
import { intervalsActiveParts } from "../../lib/intervalsVariable"
import { intervalBoxReplacesOverlay } from "../../lib/computedOverlay"
import { resolveTextFont, resolveTitleFont } from "../../lib/labelsConfig"
import { partAttrs } from "../../lib/legend/partTags"
import {
	resolveSlotColor,
	slotModulationResolver,
	slotOpacityResolver,
} from "../../lib/resolveLayerColor"
import { outlineWidthResolver } from "../../lib/markOutline"
import { resolveMarkAesthetics } from "../../lib/resolveMarkAesthetics"
import {
	applyPositionScale,
	makePositionScale,
	maxMeaningfulTicks,
	overrideLinearDomain,
	type PositionScale,
} from "../../lib/scales"
import type { Encodings, FieldType } from "../../lib/types"
import {
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	renderedLabelsAtom,
	currentTooltipConfigAtom,
} from "../../store/atoms"
import {
	renderChannelConfigsAtom,
	renderDataLabelsConfigAtom,
	renderDataLabelsEncodingsAtom,
} from "../../store/renderConfigs"
import { useAestheticScales } from "../../store/useAestheticScales"
import { useCurrentDatasetView } from "../../store/useCurrentDatasetView"
import { useCurrentTheme } from "../../store/useCurrentTheme"
import { useIntervalPlan } from "../../store/useIntervalPlan"
import {
	useLegendHighlight,
	useMarkHoverHighlight,
} from "../../store/useLegendHighlight"

import { DataLabelsLayer, type IntervalLabelContext } from "./DataLabelsLayer"
import { HoverTooltip, type TooltipField } from "./HoverTooltip"
import { Plot, type CoordFactory, type PlotContext } from "./Plot"
import { renderAxisStems, renderConnectionLines } from "./scatter/connections"
import {
	BOX_MEDIAN_STROKE_FACTOR,
	DensityCurveShape,
	linearDomain,
	meanTooltipFields,
	overlayElementKey,
	renderDistributionOverlays,
	buildOverlayPatternDefs,
} from "./scatter/distributions"
import {
	buildMarks,
	drawOrderSizeTieBreak,
	renderMarkPaths,
	renderTextLabels,
} from "./scatter/marks"
import { RegressionLayer } from "./scatter/RegressionLayer"
import {
	applyJitter,
	resolveStripAxes,
	type StripAxes,
} from "./scatter/strip"
import { buildMeanMarks, meanMarked } from "./scatter/meanMarks"
import {
	intervalMarkReach,
	intervalMeasureRaw,
} from "./scatter/intervalGeometry"
import {
	buildIntervalPatternDefs,
	insetIntervalCategoryScale,
	intervalMarkHalfWidth,
	intervalStrokeWidthsResolver,
	renderIntervalMarks,
} from "./scatter/intervals"
import type { HoverState, Mark } from "./scatter/types"

// ScatterPlot.tsx stays the import entry point for the scatter renderer: the
// mark building, connection/stem lines, strip-plot packing, regression layer,
// and distribution shapes live under `./scatter/`. The component here is the
// module's only export, matching the pre-split surface.

type ScatterPlotProps = ScatterRendererProps

export const ScatterPlot = (props: ScatterPlotProps = {}) => {
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const encodings = useAtomValue(currentEncodingsAtom)
	const channelConfigs = useAtomValue(renderChannelConfigsAtom)
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	// The user-defined category order for the draw-order field (if any), so
	// draw order ranks categories the way the legend lists them rather than
	// alphabetically.
	const drawOrderLevels = channelConfigs.drawOrder?.field
		? levelOrders[channelConfigs.drawOrder.field]
		: undefined
	const labels = useAtomValue(renderedLabelsAtom)
	// "Show tooltips only at points": a bare stretch of line reports the
	// line's connection value alone instead of the nearest point's row.
	const tooltipPointsOnly = !!useAtomValue(currentTooltipConfigAtom).pointsOnly
	// Data labels atoms are read up-front (before any early-return path) so
	// hook order stays stable across the dataset / missing-field guards
	// below — react-hooks/rules-of-hooks won't accept them inline beside
	// the margin computation later.
	const _dataLabelsCfg = useAtomValue(renderDataLabelsConfigAtom)
	const _dataLabelsEncodings = useAtomValue(renderDataLabelsEncodingsAtom)
	const dataset = useCurrentDatasetView()
	const aestheticScales = useAestheticScales()
	const legendHighlight = useLegendHighlight()
	// Theme source for the connection / stem default single color — the color
	// a "single color" line/stem draws when the slot isn't varying by a field.
	const liveTheme = useCurrentTheme()
	const connectionColor = liveTheme.connectionColor
	const [hovered, setHovered] = useState<HoverState | null>(null)
	// The chart's intervals (`lib/intervals`), when they draw: a layer of
	// their own, and the measure axis's domain widened to cover them.
	const intervalPlan = useIntervalPlan().plan

	const showX = props.showXAxis !== false
	const showY = props.showYAxis !== false
	// Memoized so the `?? []` fallback doesn't create a fresh array each
	// render (which would invalidate every downstream useMemo). Mirrors
	// BarPlot / AreaPlot.
	const rowsForChart = useMemo(
		() => props.rowsOverride ?? dataset?.rows ?? [],
		[props.rowsOverride, dataset?.rows]
	)
	// Per-axis rows-for-scales. PlotCanvas can supply different rows for X
	// and Y when only one axis is shared, so the "un-shared" axis still
	// computes its domain from the panel's own data.
	const rowsForXScale = useMemo(
		() => props.scalesRowsOverrideX ?? props.scalesRowsOverride ?? rowsForChart,
		[props.scalesRowsOverrideX, props.scalesRowsOverride, rowsForChart]
	)
	const rowsForYScale = useMemo(
		() => props.scalesRowsOverrideY ?? props.scalesRowsOverride ?? rowsForChart,
		[props.scalesRowsOverrideY, props.scalesRowsOverride, rowsForChart]
	)

	// Resolve position-field metadata once — shared by the coord factory and
	// by any upfront work that shouldn't wait for measurement.
	const xField = encodings.x?.field ?? null
	const yField = encodings.y?.field ?? null
	// The intervals' measure axis is quantitative even with no field of its
	// own (`x + interval`): the intervals give it its values. Its domain
	// covers them either way (the pooled rows under a shared axis).
	const xMeasuresIntervals = intervalPlan?.axis === "x"
	const yMeasuresIntervals = intervalPlan?.axis === "y"
	const xType =
		xField && dataset
			? effectiveType(dataset, xField, overrides)
			: xMeasuresIntervals && dataset
				? "quantitative"
				: null
	const yType =
		yField && dataset
			? effectiveType(dataset, yField, overrides)
			: yMeasuresIntervals && dataset
				? "quantitative"
				: null
	const xFieldRaw = xField ? rowsForXScale.map((r) => r[xField]) : null
	const yFieldRaw = yField ? rowsForYScale.map((r) => r[yField]) : null
	const xRaw =
		intervalPlan && xMeasuresIntervals
			? intervalMeasureRaw(xFieldRaw, rowsForXScale, intervalPlan)
			: xFieldRaw
	const yRaw =
		intervalPlan && yMeasuresIntervals
			? intervalMeasureRaw(yFieldRaw, rowsForYScale, intervalPlan)
			: yFieldRaw
	// A measure axis with no field is titled by its intervals' variables
	// when no title is typed (display only).
	const xTitleFallback =
		xField ?? (intervalPlan && xMeasuresIntervals ? intervalAxisTitle(intervalPlan) : "")
	const yTitleFallback =
		yField ?? (intervalPlan && yMeasuresIntervals ? intervalAxisTitle(intervalPlan) : "")

	// Single-variable distribution: exactly ONE position axis mapped (quant),
	// the other empty, with a violin/box enabled on it. ScatterPlot otherwise
	// requires both axes, so this is rendered as a lone shape centered on the
	// empty axis (see the dedicated branch in marksBody).
	const overlayOn = (d: DistributionOverlayConfig | undefined): boolean =>
		!!d && (d.showDensityViolin || d.showBoxPlot || d.showDensityCurve === true)
	// Intervals fill the empty axis instead (it becomes their measure axis),
	// so they take the chart over from a lone shape.
	const singleVarDist: { valueAxis: "x" | "y" } | null = intervalPlan
		? null
		: xField && !yField && xType === "quantitative" && overlayOn(channelConfigs.x?.distributionOverlay)
			? { valueAxis: "x" }
			: yField && !xField && yType === "quantitative" && overlayOn(channelConfigs.y?.distributionOverlay)
				? { valueAxis: "y" }
				: null
	// A violin / box on a strip plot: its category variable, the field the
	// shapes are keyed on. The overlay lives on the VALUE axis's config.
	const isCategoryType = (t: FieldType | null) =>
		t === "categorical" || t === "ordinal"
	const boxOrViolin = (d: DistributionOverlayConfig | undefined) =>
		!!d && (d.showDensityViolin || d.showBoxPlot)
	const overlayCategoryField =
		isCategoryType(xType) &&
		yType === "quantitative" &&
		boxOrViolin(channelConfigs.y?.distributionOverlay)
			? xField
			: isCategoryType(yType) &&
				  xType === "quantitative" &&
				  boxOrViolin(channelConfigs.x?.distributionOverlay)
				? yField
				: null
	// The single-variable violin / box: its value variable stands in as the
	// highlight field (there's no category), so its parts still hover alone.
	const singleVarShapeField =
		singleVarDist &&
		boxOrViolin(channelConfigs[singleVarDist.valueAxis]?.distributionOverlay)
			? singleVarDist.valueAxis === "x"
				? xField
				: yField
			: null
	// Direct mark hover highlights the point's series (by the hue field), so
	// hovering a point recolors / outlines / fades like hovering its legend.
	// With no hue mapped, the CONNECTION field is the series identity — that's
	// the plain line chart (x + y + connection, no color encoding), where the
	// thing the user points at is one line among several. Same fallback the
	// radar renderer uses for its polygons. Failing both, a violin / box
	// plot's category is the identity: the shape and its points.
	const markHoverField =
		aestheticScales.hue?.field.name ??
		encodings.connection?.field ??
		overlayCategoryField ??
		singleVarShapeField ??
		null
	const markHover = useMarkHoverHighlight(markHoverField)
	const publishHover = (row: Record<string, unknown>, node?: string) =>
		markHover.enter(markHoverField ? row[markHoverField] : undefined, node)
	// On a violin / box chart every part hovers on its own — a point, the
	// mean, an outlier, the box, the violin each light up alone and carry
	// their own tooltip (a legend hover still lights the whole category).
	// The keys are scoped to this panel so a facet twin stays out of it.
	const hoverScope = useId()
	const elementKey = (local: string) => `${hoverScope}${local}`
	const pointKey = (m: Mark) => elementKey(overlayElementKey.point(m.i))
	const xMaxTicks = xRaw && xType ? maxMeaningfulTicks(xRaw, xType) : undefined
	const yMaxTicks = yRaw && yType ? maxMeaningfulTicks(yRaw, yType) : undefined

	// The intervals' category axis rows: its slot width is measured over
	// them, pooled across facet panels when the axis is shared.
	const intervalCategoryRows =
		intervalPlan?.categoryAxis === "y" ? rowsForYScale : rowsForXScale

	// Coord factory — defers xScale/yScale construction to post-measurement.
	const coord: CoordFactory = (inner) => {
		// A scale needs raw values: the field's, or the intervals' on a
		// measure axis with no field. On a continuous category axis, intervals
		// with a width pull it in at each end so the first and last marks stay
		// on the plot (`insetIntervalCategoryScale`).
		const intervalInset = <S extends PositionScale>(
			scale: S,
			axis: "x" | "y",
			type: FieldType
		): S =>
			insetIntervalCategoryScale({
				plan: intervalPlan,
				axis,
				scale,
				type,
				rows: intervalCategoryRows,
				channelConfigs,
			})
		const xBase =
			xRaw && xType
				? overrideLinearDomain(
						makePositionScale(
							xRaw,
							xType,
							[inner.x0, inner.x1],
							xField ? levelOrders[xField] : undefined
						),
						xType,
						props.xMinOverride,
						props.xMaxOverride
					)
				: null
		const yBase =
			yRaw && yType
				? overrideLinearDomain(
						makePositionScale(
							yRaw,
							yType,
							[inner.y1, inner.y0],
							yField ? levelOrders[yField] : undefined
						),
						yType,
						props.yMinOverride,
						props.yMaxOverride
					)
				: null
		const xScale = xBase && xType ? intervalInset(xBase, "x", xType) : xBase
		const yScale = yBase && yType ? intervalInset(yBase, "y", yType) : yBase
		return cartesian({
			xScale,
			yScale,
			xAxisConfig: channelConfigs.x,
			xReplaceTicks: props.xTicksOverride,
			yReplaceTicks: props.yTicksOverride,
			yAxisConfig: channelConfigs.y,
			xLabel: labels.xAxisTitle ?? xTitleFallback,
			yLabel: labels.yAxisTitle ?? yTitleFallback,
			xFieldType: xType,
			yFieldType: yType,
			xMaxTicks,
			yMaxTicks,
			xDomainPinned: props.xMinOverride != null && props.xMaxOverride != null,
			yDomainPinned: props.yMinOverride != null && props.yMaxOverride != null,
			xRawText: xField && xType === "temporal" ? dateColumnText(rowsForXScale, xField) : undefined,
			yRawText: yField && yType === "temporal" ? dateColumnText(rowsForYScale, yField) : undefined,
			showXAxis: showX,
			showYAxis: showY,
			showXAxisTitle: props.showXAxisTitle ?? true,
			showYAxisTitle: props.showYAxisTitle ?? true,
			tickFont: resolveTextFont(labels.baseFont),
			xAxisTitleFont: resolveTitleFont(
				labels.baseFont,
				"secondary",
				labels.fontOverrides?.xAxisTitle
			),
			yAxisTitleFont: resolveTitleFont(
				labels.baseFont,
				"secondary",
				labels.fontOverrides?.yAxisTitle
			),
			xAxisTitleAlignment: labels.titleAlignments?.xAxisTitle,
			yAxisTitleAlignment: labels.titleAlignments?.yAxisTitle,
			yAxisTitleHorizontal: labels.yAxisTitleHorizontal,
		})
	}

	// Pattern defs only depend on aesthetic categories + channelConfigs, not
	// the measured rect — compute upfront and emit into <defs>. Memoized so
	// hover-state re-renders (which flip a frequent local useState) don't
	// re-traverse every row to rebuild defs. Items resolve through the same
	// `resolveMarkAesthetics` pipeline `buildMarks` uses, so the emitted
	// defs' svgIds always match the marks'.
	// The violin / box bodies' defs join the points' (their own "Violin / box
	// fill" pick, see `buildOverlayPatternDefs`); the union dedups by svgId.
	// The interval bands, bars and boxes join them the same way: each resolves
	// its own "Interval fill" pick through the paint it draws with
	// (`buildIntervalPatternDefs`).
	const patternDefs = useMemo(() => {
		const patternField = aestheticScales.pattern?.field.name ?? null
		const bodyDefs = buildOverlayPatternDefs({
			rowsForChart,
			encodings,
			channelConfigs,
			aestheticScales,
		})
		const overlayDefs = intervalPlan
			? [
					...new Map(
						bodyDefs
							.concat(
								buildIntervalPatternDefs({
									plan: intervalPlan,
									rowsForChart,
									channelConfigs,
									aestheticScales,
								})
							)
							.map((d) => [d.svgId, d] as const)
					).values(),
				]
			: bodyDefs
		if (!patternField && channelConfigs.defaultPattern == null) return overlayDefs
		const pointDefs = buildPatternDefsFromItems(
			rowsForChart.map((row) => {
				const aes = resolveMarkAesthetics(row, aestheticScales, channelConfigs)
				return {
					patternValue: patternField ? row[patternField] : undefined,
					fill: aes.fill,
					preModulationHue: aes.preModulationHue,
					satUnit: aes.satUnit,
					briUnit: aes.briUnit,
				}
			}),
			aestheticScales,
			channelConfigs,
			channelConfigs.pattern?.backgroundColor ?? null,
			{
				defaultToNone: !!encodings.connection?.field,
				includeDefaultPattern: true,
			}
		)
		if (overlayDefs.length === 0) return pointDefs
		const defs = new Map(pointDefs.map((d) => [d.svgId, d] as const))
		for (const d of overlayDefs) if (!defs.has(d.svgId)) defs.set(d.svgId, d)
		return [...defs.values()]
	}, [rowsForChart, aestheticScales, channelConfigs, encodings, intervalPlan])

	// Data labels on the intervals (`lib/intervalLabels.ts`): the ± bounds'
	// names, and the rows the label layer composes from — carrying the
	// bounds' values while a label shows one (a plain copy only then).
	const datasetFieldNames = useMemo(
		() => (dataset?.fields ?? []).map((f) => f.name),
		[dataset?.fields]
	)
	const labelBoundNames = useMemo(
		() => intervalBoundNames(intervalPlan, datasetFieldNames),
		[intervalPlan, datasetFieldNames]
	)
	const labelValue = _dataLabelsEncodings.value
	const labelRows = useMemo(
		() =>
			intervalPlan &&
			usesIntervalBounds(labelBoundNames, [
				labelValue?.field,
				...(labelValue?.multiField ? (labelValue.fields ?? []) : []),
			])
				? withIntervalBounds(rowsForChart, intervalPlan, labelBoundNames)
				: rowsForChart,
		[intervalPlan, labelBoundNames, labelValue, rowsForChart]
	)

	const missing = !encodings.x?.field && !encodings.y?.field

	// Guard: dataset not ready. PlotCanvas's outer wrapper handles the
	// "no dataset" placeholder at the canvas level.
	if (!dataset) return null

	// Guard: user hasn't mapped x or y — render a centered hint. No shell
	// (matches the legacy behavior).
	if (missing) {
		return (
			<div className="flex h-full items-center justify-center text-center text-sm vc-muted">
				Map a field to <span className="mx-1 font-semibold">X position</span> or{" "}
				<span className="mx-1 font-semibold">Y position</span> to render.
			</div>
		)
	}

	// Tooltip overlay — `HoverTooltip` portals itself to document.body and
	// positions via viewport coords so it isn't clipped by panel or chart
	// `overflow:hidden` ancestors.
	const tooltip =
		hovered === null ? null : (
			<HoverTooltip
				state={{
					clientX: hovered.clientX,
					clientY: hovered.clientY,
					// Line hovers supply their own fields (connection value +
					// series-constant fields), violin / box hovers their
					// summary statistics; point hovers show the full row —
					// and, with a ± interval, its computed Low / High (a
					// pair's From / To are columns of the row already).
					fields:
						hovered.fields ??
						dataset.fields
							.map((f): TooltipField => ({
								name: f.name,
								value: hovered.row[f.name],
							}))
							.concat(
								intervalPlan
									? intervalTooltipFields(hovered.row, intervalPlan, datasetFieldNames)
									: []
							),
					seriesOnly: hovered.seriesOnly,
				}}
			/>
		)

	// The box plot's "Mark mean" points. Drawn through the same mark renderer
	// as the data points (same glyph / border / colors / size), each its own
	// hover target: the tooltip shows the category and the mean, and a direct
	// hover lights that point alone. The legend hover fades them with their
	// category.
	const renderMeanMarks = (
		meanMarks: Mark[],
		categoryField: string,
		valueField: string
	) =>
		meanMarks.length === 0 ? null : (
			<g aria-hidden data-box-mean="">
				{renderMarkPaths({
					thickness: aestheticScales.thickness,
					marks: meanMarks,
					markedIndices: null,
					channelConfigs,
					hoveredIdx: null,
					borderOpacity: slotOpacityResolver(
						"border",
						channelConfigs,
						aestheticScales
					),
					setHovered: (h) =>
						setHovered(
							h && {
								...h,
								i: null,
								fields: meanTooltipFields(h.row, categoryField, valueField),
							}
						),
					highlight: legendHighlight,
					publishHover,
					nodeKeyOf: (m) =>
						elementKey(
							overlayElementKey.mean(
								categoryField ? String(m.row[categoryField]) : ""
							)
						),
				})}
			</g>
		)

	const marksBody = (ctx: PlotContext) => {
		if (ctx.coord.kind !== "cartesian") return null
		const { xScale, yScale } = ctx.coord.scales

		// Single-variable violin/box: only one quant axis is mapped, so render a
		// lone shape centered on the (axis-less) empty side. Uses the existing
		// overlay renderer with a synthetic single-group strip.
		if (singleVarDist) {
			const valueIsX = singleVarDist.valueAxis === "x"
			const valueScale = valueIsX ? xScale : yScale
			const valueField = valueIsX ? xField : yField
			if (!valueScale || !valueField) return null
			const [a, b] = valueIsX
				? [ctx.inner.y0, ctx.inner.y1]
				: [ctx.inner.x0, ctx.inner.x1]
			const center = (a + b) / 2
			const span = Math.abs(b - a)
			// Synthetic category scale: a single group mapped to the axis center.
			const categoryScale = Object.assign(() => center, {
				step: () => span,
			}) as StripAxes["categoryScale"]
			const overlay: DistributionOverlayConfig = {
				...DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
				...(valueIsX
					? channelConfigs.x?.distributionOverlay
					: channelConfigs.y?.distributionOverlay),
			}
			// A density curve (unlike a violin) rises from the axis floor — the
			// bottom for an x-value axis, the left edge for a y-value one — and
			// shows its points as a rug along that floor (below).
			const densityCurveOn = overlay.showDensityCurve === true
			const baseline = valueIsX ? b : a
			// Fill + smoothing are shared with the histogram's density overlay
			// (they live on the histogram config), so the choice carries across the
			// Histogram ⇄ Density switch — same as the rug.
			const densityCfg = (valueIsX ? channelConfigs.x : channelConfigs.y)
				?.histogram
			const stripAxes: StripAxes = {
				categoryAxis: valueIsX ? "y" : "x",
				categoryField: "", // single group
				valueField,
				valueType: "quantitative",
				categoryScale,
				valueScale,
				jitterAmount: 0,
				jitterOverlappingOnly: false,
				overlay,
			}
			// Underlying data points, gated on "Show points". There's no
			// category axis here, so the empty axis collapses to a constant
			// scale at the violin/box center and every point stacks on it (no
			// jitter — matching the strip-plot default). Reuse buildMarks so
			// the dots pick up the same hue / shape / pattern / opacity
			// treatment as any other scatter mark.
			const constCenterScale = (() =>
				center) as unknown as NonNullable<
				ReturnType<typeof makePositionScale>
			>
			const syntheticEncodings: Encodings = valueIsX
				? { ...encodings, y: { field: valueField } }
				: { ...encodings, x: { field: valueField } }
			// Violin / box show their underlying points as scatter dots. The
			// density display shows them as rug TASSELS instead (below), so don't
			// build scatter marks for it.
			const marks =
				!densityCurveOn && overlay.showPoints
					? buildMarks({
							rowsForChart,
							encodings: syntheticEncodings,
							channelConfigs,
							aestheticScales,
							xScale: valueIsX ? valueScale : constCenterScale,
							yScale: valueIsX ? constCenterScale : valueScale,
							xType: valueIsX ? "quantitative" : "categorical",
							yType: valueIsX ? "categorical" : "quantitative",
						})
					: []
			// "Mark mean": one point at the lone box's mean, built the same way
			// as the dots above so it styles like one. Only while the box is on
			// and the points are off (see `meanMarked`); the density display
			// has no box.
			const meanMarks =
				!densityCurveOn && meanMarked(overlay)
					? buildMeanMarks({
							rowsForChart,
							encodings: syntheticEncodings,
							channelConfigs,
							aestheticScales,
							xScale: valueIsX ? valueScale : constCenterScale,
							yScale: valueIsX ? constCenterScale : valueScale,
							xType: valueIsX ? "quantitative" : "categorical",
							yType: valueIsX ? "categorical" : "quantitative",
							categoryField: "",
							valueField,
						})
					: []
			// The curve's outline and fill resolve from separate slots (one
			// aggregate color each), falling back to the theme's overlay stroke /
			// fill. The rug resolves independently from the Rug slot (below).
			const densitySlotColor = (
				key: "densityCurveStroke" | "densityCurveFill",
				fallback: string,
				row: Record<string, unknown>
			) => {
				const slotCfg = channelConfigs.colorSlots?.[key]
				// The part's color, then its own Saturation / Brightness.
				return slotModulationResolver(key, channelConfigs, aestheticScales)(
					slotCfg
						? resolveSlotColor(aestheticScales.colorSlots[key], slotCfg, row, fallback)
						: fallback,
					row
				)
			}
			const densityStrokeOpacity = slotOpacityResolver(
				"densityCurveStroke",
				channelConfigs,
				aestheticScales
			)({})
			const densityFillOpacity = slotOpacityResolver(
				"densityCurveFill",
				channelConfigs,
				aestheticScales
			)({})
			const densityFillOn = densityCfg?.densityFill === true
			const densityCurveProps = (
				grid: number[],
				density: number[],
				row: Record<string, unknown>,
				peakOverride?: number
			) => ({
				grid,
				density,
				valueScale,
				valueAxis: (valueIsX ? "x" : "y") as "x" | "y",
				baseline,
				extent: span * 0.9,
				strokeColor: densitySlotColor(
					"densityCurveStroke",
					liveTheme.distributionOverlayStroke,
					row
				),
				strokeOpacity: densityStrokeOpacity,
				strokeWidth: channelConfigs.shape?.densityCurveOutlineWidth,
				fillColor: densitySlotColor(
					"densityCurveFill",
					liveTheme.distributionOverlayFill,
					row
				),
				fillOpacity: densityFillOpacity,
				fill: densityFillOn,
				peakOverride,
			})
			// Standalone density curve. "Vary by" a field splits it into one KDE
			// per category (overlapping, shared-peak normalized so relative heights
			// read); otherwise a single curve peak-normalized to fill ~90% of the
			// plot — shape, not absolute magnitude (like a violin).
			const densityGroupField = densityCurveGroupField(channelConfigs)
			const densityNode = densityCurveOn
				? (() => {
						const domain = linearDomain(valueScale)
						if (!domain) return null
						if (densityGroupField) {
							const groups = new Map<string, number[]>()
							// Each curve's color and shading resolve off its first
							// row (a mark built from many rows), so "Vary by" any
							// variable reaches it.
							const firstRows = new Map<string, Record<string, unknown>>()
							const order: string[] = []
							for (const r of rowsForChart) {
								const cat = r[densityGroupField]
								if (cat === undefined || cat === null || cat === "") continue
								const v = Number(r[valueField])
								if (!Number.isFinite(v)) continue
								const key = String(cat)
								let list = groups.get(key)
								if (!list) {
									list = []
									groups.set(key, list)
									firstRows.set(key, r)
									order.push(key)
								}
								list.push(v)
							}
							const perGroup = order.map((key) => ({
								key,
								...computeKde({
									values: groups.get(key) ?? [],
									domain,
									bandwidthScale: densityCfg?.densityBandwidthScale,
								}),
							}))
							const globalPeak = perGroup.reduce(
								(m, g) => Math.max(m, max(g.density) ?? m),
								0
							)
							if (!(globalPeak > 0)) return null
							return (
								<g>
									{perGroup.map(({ key, grid, density }) => (
										<DensityCurveShape
											key={key}
											{...densityCurveProps(
												grid,
												density,
												firstRows.get(key) ?? { [densityGroupField]: key },
												globalPeak
											)}
										/>
									))}
								</g>
							)
						}
						const values = rowsForChart
							.map((r) => Number(r[valueField]))
							.filter((v) => Number.isFinite(v))
						const { grid, density } = computeKde({
							values,
							domain,
							bandwidthScale: densityCfg?.densityBandwidthScale,
						})
						const firstRow =
							rowsForChart.find((r) => Number.isFinite(Number(r[valueField]))) ?? {}
						return <DensityCurveShape {...densityCurveProps(grid, density, firstRow)} />
					})()
				: null
			// Density rug: one tassel per row along the floor, reusing the shared
			// histogram rug config (length / width) so the ticks and their sizes
			// persist across the Histogram ⇄ Density switch. Tassels straddle the
			// baseline like the histogram rug.
			const histCfg = valueIsX
				? channelConfigs.x?.histogram
				: channelConfigs.y?.histogram
			const densityRugNode =
				densityCurveOn && histCfg?.showRug
					? (() => {
							const half = (histCfg.rugTickLength ?? 10) / 2
							const thickness = histCfg.rugTickThickness ?? 1
							// Color + opacity come from the Rug slots (same as the
							// histogram rug), resolved per row so a field-mapped Rug
							// color tints each tassel. Legacy fallback: the single
							// rug color, else the theme stroke.
							const rugSlotCfg = channelConfigs.colorSlots?.rug
							const rugFallback =
								histCfg.rugColor ?? liveTheme.distributionOverlayStroke
							const rugOpacityFor = slotOpacityResolver(
								"rug",
								channelConfigs,
								aestheticScales
							)
							const rugShade = slotModulationResolver(
								"rug",
								channelConfigs,
								aestheticScales
							)
							const ticks = rowsForChart.map((row, i) => {
								const valuePx = applyPositionScale(
									valueScale,
									row[valueField],
									"quantitative"
								)
								if (valuePx === null) return null
								const stroke = rugShade(
									rugSlotCfg
										? resolveSlotColor(
												aestheticScales.colorSlots.rug,
												rugSlotCfg,
												row,
												rugFallback
											)
										: rugFallback,
									row
								)
								const op = rugOpacityFor(row)
								return valueIsX ? (
									<line
										// eslint-disable-next-line react/no-array-index-key -- rug ticks map 1:1 to rows, which have no stable id
										key={`drug-${i}`}
										{...partAttrs("rug")}
										x1={valuePx}
										x2={valuePx}
										y1={baseline - half}
										y2={baseline + half}
										stroke={stroke}
										strokeOpacity={op}
										strokeWidth={thickness}
										strokeLinecap="round"
									/>
								) : (
									<line
										// eslint-disable-next-line react/no-array-index-key -- rug ticks map 1:1 to rows, which have no stable id
										key={`drug-${i}`}
										{...partAttrs("rug")}
										x1={baseline - half}
										x2={baseline + half}
										y1={valuePx}
										y2={valuePx}
										stroke={stroke}
										strokeOpacity={op}
										strokeWidth={thickness}
										strokeLinecap="round"
									/>
								)
							})
							return <g aria-hidden>{ticks}</g>
						})()
					: null
			return (
				<g
				onMouseLeave={() => {
					setHovered(null)
					markHover.leave()
				}}
			>
					{renderDistributionOverlays({
						rowsForChart,
						stripAxes,
						channelConfigs,
						aestheticScales,
						// Mirrors the `marks` gate above: the density display swaps
						// points for a rug, so points are only on screen when the
						// curve is off.
						pointsShown: !densityCurveOn && overlay.showPoints,
						setHovered,
						highlight: legendHighlight,
						publishHover,
						elementKey,
					})}
					{renderMeanMarks(meanMarks, "", valueField)}
					{densityNode}
					{densityRugNode}
					{renderMarkPaths({
						thickness: aestheticScales.thickness,
						marks: sortByDrawOrder(
							marks,
							(m) => m.row,
							channelConfigs.drawOrder,
							dataset,
							drawOrderLevels,
							drawOrderSizeTieBreak
						),
						markedIndices: null,
						channelConfigs,
						hoveredIdx: hovered?.i ?? null,
						borderOpacity: slotOpacityResolver(
							"border",
							channelConfigs,
							aestheticScales
						),
						setHovered,
						highlight: legendHighlight,
						publishHover,
						// The density display shows a rug, never points.
						nodeKeyOf: pointKey,
					})}
				</g>
			)
		}

		// Both scales exist once both axes have values — a measure axis with no
		// field takes the intervals' (`x + interval`). The points still need a
		// field on each axis; the interval layer needs only the category's.
		if (!xScale || !yScale || !xType || !yType) return null

		const marks =
			xField && yField
				? buildMarks({
						rowsForChart,
						encodings,
						channelConfigs,
						aestheticScales,
						xScale,
						yScale,
						xType,
						yType,
					})
				: []

		// Distribution overlays (violin / box) and jitter both need to
		// know which axis is categorical (band/point scale) and which is
		// quantitative. Compute once and share.
		const resolvedStrip = resolveStripAxes({
			xScale,
			yScale,
			xType,
			yType,
			xField: encodings.x?.field ?? null,
			yField: encodings.y?.field ?? null,
			rows: rowsForChart,
			channelConfigs,
		})
		// An interval Box replaces the computed violin / box on its own
		// measure axis (lib/computedOverlay, the gate the menus ask): the
		// axis's overlay — and its "Show points" and "Mark mean" — stand down
		// while it draws; the stored switch is kept for when it goes.
		const stripAxes =
			resolvedStrip &&
			intervalBoxReplacesOverlay(
				intervalPlan,
				resolvedStrip.categoryAxis === "x" ? "y" : "x"
			)
				? {
						...resolvedStrip,
						overlay: {
							...resolvedStrip.overlay,
							showDensityViolin: false,
							showBoxPlot: false,
							markMean: false,
						},
					}
				: resolvedStrip
		const overlays = stripAxes
			? renderDistributionOverlays({
					rowsForChart,
					stripAxes,
					channelConfigs,
					aestheticScales,
					// Same condition as `showPoints` below: an active overlay
					// respects the "Show points" checkbox.
					pointsShown: stripAxes.overlay.showPoints,
					setHovered,
					highlight: legendHighlight,
					publishHover,
					elementKey,
				})
			: null
		// When an overlay is on AND the user has unchecked "Show points",
		// suppress the underlying marks so the chart shows ONLY the
		// distribution shape. Jitter still applies if marks come back.
		const overlayActive =
			stripAxes !== null &&
			(stripAxes.overlay.showDensityViolin || stripAxes.overlay.showBoxPlot)
		// An interval Box hides them too: the measure position draws as each
		// box's median line instead.
		const showPoints =
			intervalPlan?.hidesPoints === true
				? false
				: overlayActive
					? stripAxes.overlay.showPoints
					: true
		const jitteredMarks = showPoints ? applyJitter(marks, stripAxes) : []
		// "Mark mean": one point per box at its category's mean, built through
		// `buildMarks` so it styles like the (hidden) data points. Never
		// jittered — it sits on the box's center line.
		const meanMarks =
			stripAxes && meanMarked(stripAxes.overlay)
				? buildMeanMarks({
						rowsForChart,
						encodings,
						channelConfigs,
						aestheticScales,
						xScale,
						yScale,
						xType,
						yType,
						categoryField: stripAxes.categoryField,
						valueField: stripAxes.valueField,
					})
				: []

		const hoveredIdx = hovered?.i ?? null

		// Regression line (+ optional CI band) — two-quantitative scatter only.
		// The layer draws in front of or behind the dots per the user's
		// `drawPosition`; `null` when disabled or the axes aren't both
		// quantitative (a stale config after remapping an axis).
		const regressionCfg = channelConfigs.x?.regression
		const regressionNode =
			regressionCfg?.enabled &&
			xType === "quantitative" &&
			yType === "quantitative" &&
			encodings.x?.field &&
			encodings.y?.field ? (
				<RegressionLayer
					rows={rowsForChart}
					xField={encodings.x.field}
					yField={encodings.y.field}
					xScale={xScale}
					yScale={yScale}
					regression={regressionCfg}
					channelConfigs={channelConfigs}
					aestheticScales={aestheticScales}
					inner={ctx.inner}
					highlight={legendHighlight}
				/>
			) : null
		const regressionInFront =
			(regressionCfg?.drawPosition ?? "front") === "front"

		// The axis each Connection line runs along: X, except under an
		// interval band whose categories run down Y — there the line follows
		// the band's order instead of zigzagging across it.
		const lineAxis = lineOrderAxis(intervalPlan)
		// When a connection field is mapped AND the user picked a
		// non-default `pointSampling`, filter which marks render
		// MARKERS (the polyline itself stays intact). The set tracks
		// marks by their stable `i` key so the JSX map below can
		// short-circuit anything that's not in the sampled set. Sampled in
		// the line's own order, so "first" / "last" are its ends — on a chart
		// with intervals in its axis's data order, as the interval labels'
		// first / last are (`connectionSampleKey`).
		const markedIndices = encodings.connection?.field
			? sampleMarkersByConnection(
					jitteredMarks,
					encodings.connection.field,
					channelConfigs,
					connectionSampleKey({
						lineAxis,
						axisScale: lineAxis === "x" ? xScale : yScale,
						intervals: intervalPlan !== null,
					})
				)
			: null
		// The intervals: over the violin / box overlays, under the stems,
		// lines and points (a band shades under its line; an error bar sits
		// behind its point). Each sits at its category's center, never
		// jittered.
		const intervalNode = intervalPlan
			? renderIntervalMarks({
					plan: intervalPlan,
					rowsForChart,
					xScale,
					yScale,
					xType,
					yType,
					channelConfigs,
					aestheticScales,
					theme: liveTheme,
					encodings,
					hoveredIdx,
					setHovered,
					highlight: legendHighlight,
					publishHover,
					sortByDrawOrder: (items, rowOf) =>
						sortByDrawOrder(
							items,
							rowOf,
							channelConfigs.drawOrder,
							dataset,
							drawOrderLevels
						),
					categoryRows: intervalCategoryRows,
				})
			: null
		// Data labels on the intervals: how far each row's mark is drawn around
		// a label's value, strokes included — the interval drawn at its ends
		// (a Segment end is its own glyph), else the point (under Box, the box
		// and its median line). Resolved on first use: only a label placed
		// against its mark asks.
		const labelIntervals: IntervalLabelContext | undefined = intervalPlan
			? (() => {
					const plan = intervalPlan
					let geometry: {
						halfWidth: number
						lineWidth: number
						end: ReturnType<typeof intervalEndView> | null
					} | null = null
					const resolve = () => {
						if (geometry) return geometry
						const categoryScale = plan.categoryAxis === "x" ? xScale : yScale
						const categoryType = plan.categoryAxis === "x" ? xType : yType
						geometry = {
							// The width the layer draws a box / bar / pair of ticks at.
							halfWidth: intervalMarkHalfWidth({
								plan,
								categoryScale,
								categoryType,
								channelConfigs,
								categoryRows: intervalCategoryRows,
								positionsPx: () => [],
							}),
							lineWidth: resolveIntervalLineWidth(channelConfigs.shape, plan.drawAs, liveTheme),
							// A Segment's ends are points, styled per end.
							end:
								plan.drawAs === "segment"
									? intervalEndView({
											plan,
											levels: intervalEndLevels(plan),
											encodings,
											channelConfigs,
											base: aestheticScales,
										})
									: null,
						}
						return geometry
					}
					// The Interval line's thickness for a row's mark (one thickness
					// for every row while it varies by nothing).
					const lineWidthOf = intervalLineWidthResolver(channelConfigs.shape, plan.drawAs, liveTheme)
					// While the thickness varies by Intervals each interval draws
					// its own (`intervalStrokeWidth`), and a label clears that one.
					const ownWidths = intervalsActiveParts(channelConfigs, plan).includes("lineWidth")
						? intervalStrokeWidthsResolver(plan, channelConfigs, liveTheme)
						: null
					const pointOutline = outlineWidthResolver(channelConfigs, aestheticScales.thickness?.outline)
					/** A point glyph's drawn radius: its size plus half its outline. */
					const glyphReach = (r: number, outline: number) => r + outline / 2
					return {
						plan,
						boundNames: labelBoundNames,
						markReach: (row, ends) => {
							const { halfWidth, end } = resolve()
							const widths = ownWidths ? ownWidths(row) : null
							// The box's median is its body's line, 1.5 × it.
							const bodyAt = plan.roles.indexOf("body")
							const lineWidth =
								widths && bodyAt >= 0 ? (widths[bodyAt] ?? lineWidthOf(row)) : lineWidthOf(row)
							if (ends === null) {
								// Under Box the point is the median line, inside the box.
								if (plan.hidesPoints)
									return {
										across: halfWidth + lineWidth / 2,
										along: (lineWidth * BOX_MEDIAN_STROKE_FACTOR) / 2,
									}
								const r = glyphReach(
									resolveMarkAesthetics(row, aestheticScales, channelConfigs).radius,
									pointOutline(row)
								)
								return { across: r, along: r }
							}
							if (!end)
								return intervalMarkReach(
									plan,
									ends.map((e) => plan.roles[e.specIndex] ?? "unused"),
									halfWidth,
									lineWidth,
									widths ? { widths, specs: ends.map((e) => e.specIndex) } : undefined
								)
							const endOutline = outlineWidthResolver(end.configs, aestheticScales.thickness?.outline)
							let r = 0
							for (const e of ends) {
								const endRow = intervalEndRow(row, e.field)
								r = Math.max(
									r,
									glyphReach(
										resolveMarkAesthetics(endRow, end.scales, end.configs).radius,
										endOutline(endRow)
									)
								)
							}
							return { across: r, along: r }
						},
					}
				})()
			: undefined
		return (
			<g
				onMouseLeave={() => {
					setHovered(null)
					markHover.leave()
				}}
			>
				{!regressionInFront && regressionNode}
				{overlays}
				{renderMeanMarks(
					meanMarks,
					stripAxes?.categoryField ?? "",
					stripAxes?.valueField ?? ""
				)}
				{intervalNode}
				{renderAxisStems(
					jitteredMarks,
					channelConfigs,
					xScale,
					yScale,
					aestheticScales.colorSlots.stem,
					channelConfigs.colorSlots?.stem,
					slotOpacityResolver("stem", channelConfigs, aestheticScales),
					connectionColor,
					legendHighlight,
					slotModulationResolver("stem", channelConfigs, aestheticScales)
				)}
				{renderConnectionLines(
					jitteredMarks,
					encodings,
					channelConfigs,
					slotOpacityResolver("line", channelConfigs, aestheticScales),
					aestheticScales.colorSlots.line,
					connectionColor,
					xScale,
					xType,
					dataset,
					drawOrderLevels,
					aestheticScales.hue?.field.type,
					aestheticScales.themeInkFallback,
					setHovered,
					legendHighlight,
					publishHover,
					markedIndices,
					tooltipPointsOnly,
					slotModulationResolver("line", channelConfigs, aestheticScales),
					(row) =>
						resolveMarkAesthetics(row, aestheticScales, channelConfigs)
							.preModulationHue,
					lineAxis === "y" ? { axis: "y", scale: yScale, type: yType } : undefined,
					aestheticScales.thickness?.line
				)}
				{renderMarkPaths({
					thickness: aestheticScales.thickness,
					marks: sortByDrawOrder(
						jitteredMarks,
						(m) => m.row,
						channelConfigs.drawOrder,
						dataset,
						drawOrderLevels,
						drawOrderSizeTieBreak
					),
					markedIndices,
					channelConfigs,
					hoveredIdx,
					borderOpacity: slotOpacityResolver(
						"border",
						channelConfigs,
						aestheticScales
					),
					setHovered,
					highlight: legendHighlight,
					publishHover,
					nodeKeyOf: overlayActive ? pointKey : undefined,
				})}
				{regressionInFront && regressionNode}
				{renderTextLabels(
					jitteredMarks,
					encodings.text?.field ?? null,
					channelConfigs,
					legendHighlight
				)}
				<DataLabelsLayer
					rows={labelRows}
					xScale={xScale}
					yScale={yScale}
					xType={xType}
					yType={yType}
					intervals={labelIntervals}
				/>
			</g>
		)
	}

	// `props.inner` is optional — Plot falls back to DEFAULT_RENDERER_INNER
	return (
		<Plot
			inner={props.inner}
			coord={coord}
			tooltip={tooltip}
			patternDefs={patternDefs}
		>
			{marksBody}
		</Plot>
	)
}
