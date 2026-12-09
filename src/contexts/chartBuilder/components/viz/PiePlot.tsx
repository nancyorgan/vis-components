import { useMemo, useState } from "react"
import { scaleBand } from "d3-scale"
import { arc as d3arc } from "d3-shape"
import { useAtomValue } from "jotai"
import {
	aggregateBars,
	type GroupEncoding,
	type Stack,
} from "../../lib/aggregators/stacks"
import {
	DEFAULT_ANGLE_CONFIG,
	type ChannelConfigs,
	type FieldPolarPlacement,
	type LabelPointsScope,
} from "../../lib/channelConfig"
import { getChartMode } from "../../lib/chartMode"
import type { ChartRendererBaseProps } from "../../lib/chartRendererProps"
import { cartesian } from "./coords"
import { effectiveType } from "../../lib/fieldType"
import { resolveTextFont, resolveTitleFont } from "../../lib/labelsConfig"
import type { PatternDefSpec } from "../../lib/patternDefs"
import { aestheticGroupEncodings } from "../../lib/groupEncodings"
import { partAttrs } from "../../lib/legend/partTags"
import { markOutlineResolver } from "../../lib/markOutline"
import {
	buildPatternDefs,
	stacksToFillInputs,
	type PatternDefOptions,
} from "../../lib/buildPatternDefs"
import { layerFillProp, resolveLayerColor } from "../../lib/resolveLayerColor"
import { aggregateField } from "../../lib/aggregateField"
import { outwardAlignmentFor } from "../../lib/polarLabelAlignment"
import { parseNumericCell, type PositionScale } from "../../lib/scales"
import {
	labelSeriesChannelsFromEncodings,
	labelSeriesResolverAll,
} from "../../lib/labelSeries"
import type { FieldType } from "../../lib/types"
import { formatSingleLabel } from "../../lib/dataLabelsStyle"
import type { Encodings } from "../../lib/types"
import {
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	renderedLabelsAtom,
} from "../../store/atoms"
import {
	renderChannelConfigsAtom,
	renderDataLabelsConfigAtom,
	renderDataLabelsEncodingsAtom,
} from "../../store/renderConfigs"
import {
	useAestheticScales,
	type AestheticScales,
} from "../../store/useAestheticScales"
import { useCurrentDatasetView } from "../../store/useCurrentDatasetView"
import {
	groupHighlight,
	useLegendHighlight,
	useMarkHoverHighlight,
	type LegendHighlight,
} from "../../store/useLegendHighlight"

import {
	DataLabelsLayer,
	useDataLabelExtents,
	type DataLabelAnchor,
} from "./DataLabelsLayer"
import { useSharedPieLabelFit } from "./plotCanvas/PieLabelFitContext"
import { pieLabelFitRatio } from "../../lib/pieLabelFit"
import { HoverTooltip, type TooltipState } from "./HoverTooltip"
import { Plot, type CoordFactory, type PlotContext } from "./Plot"

const FALLBACK_FILL = "#6b7280"

type PiePlotProps = ChartRendererBaseProps & {
	/** Per-axis scale-row override. Pies only have an angle axis;
	 *  PlotCanvas passes the angle-share's row source via X.
	 *  See RadarPlot for the parallel rationale. */
	scalesRowsOverrideX?: Array<Record<string, unknown>>
	/** Hide just the shared axis TITLE (pie-x / pie-y faceted modes carry a
	 *  shared category-axis title). PlotCanvas sets these to `false` so the
	 *  per-panel title doesn't double up with the one it draws outside the
	 *  grid. Default `true` (title renders) on standalone paths. */
	showXAxisTitle?: boolean
	showYAxisTitle?: boolean
	/** "Size panels by unit" — scales the drawn radius by this factor
	 *  (0..1). Faceted pies use the largest panel's slice total as
	 *  the 1.0 reference; smaller panels get proportionally smaller
	 *  radii. Undefined / 1.0 = no shrinking (default). Only applies
	 *  to the single-pie path (`aggregation.mode === "pies"`); the
	 *  band path with grouped pies is unaffected. */
	radiusScale?: number
}

type Aggregation =
	| {
			kind: "ok"
			// `pies` is the single-centered-pie case (no x/y mapping);
			// `pies-x` / `pies-y` arrange multiple pies along a band.
			mode: "pies" | "pies-x" | "pies-y"
			/** For `pies-x` / `pies-y`: which axis holds the category band.
			 * Undefined for `pies` — there is no band. */
			isVertical: boolean | null
			/** Category field name. Undefined for `pies` mode (we synthesize a
			 * single-row stack manually). */
			categoryField: string | null
			measureField: string
			categoryType: FieldType | null
			measureType: FieldType
			stacks: Stack[]
			scaleCategories: string[]
	  }
	| {
			kind: "error"
			message: string
	  }

/** Synthetic category key used to coerce `aggregateBars` into producing one
 * stack for the single-pie case. Prefixed with an unlikely string so it
 * doesn't collide with a user's real field name. */
const SINGLE_PIE_CATEGORY = "__vc_single_pie__"

export const PiePlot = (props: PiePlotProps = {}) => {
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const encodings = useAtomValue(currentEncodingsAtom)
	const channelConfigs = useAtomValue(renderChannelConfigsAtom)
	const labels = useAtomValue(renderedLabelsAtom)
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const dataLabels = useAtomValue(renderDataLabelsEncodingsAtom)
	const dataLabelsCfg = useAtomValue(renderDataLabelsConfigAtom)
	const dataLabelsDecimals = dataLabelsCfg?.decimals ?? null
	// The mapped value field's Label format spec — wedge labels show that
	// field's aggregate (textValue), so its per-field format applies.
	const dataLabelsFormatSpec = dataLabels?.value?.field
		? (dataLabelsCfg?.fieldFormats?.[dataLabels.value.field] ?? null)
		: null
	// Radial placement of labels — the Distance % knob always drives it.
	// Its default is 100 % (the pie's border), so labels read cleanly with
	// no tuning; lower values pull them inside the wedge.
	const dataLabelsRadiusPct = dataLabelsCfg?.polarLabelRadius ?? 100
	// Separate variables: each variable's own Angle / R pair, resolved
	// against the layer-wide pair by the anchor builder (as bars do with
	// `fieldBarPlacements`).
	const dataLabelsPolarPlacements = dataLabelsCfg?.fieldPolarPlacements
	// "Multiple variables…": the checked fields each wedge's anchor carries
	// as a composable row (see `DataLabelAnchor.row`), as bars do.
	const dataLabelsRowFields =
		dataLabels?.value?.multiField === true
			? (dataLabels.value.fields ?? [])
			: undefined
	const anyDataLabelsMapped = Boolean(
		dataLabels?.x?.field ||
			dataLabels?.y?.field ||
			dataLabels?.angle?.field ||
			dataLabels?.value?.field ||
			dataLabels?.hue?.field ||
			dataLabels?.size?.field,
	)
	const dataset = useCurrentDatasetView()
	const aestheticScales = useAestheticScales()
	const legendHighlight = useLegendHighlight()
	const markHover = useMarkHoverHighlight(aestheticScales.hue?.field.name ?? null)
	const [hovered, setHovered] = useState<TooltipState | null>(null)

	const showX = props.showXAxis !== false
	const showY = props.showYAxis !== false
	// Memoize the rows-derivation so downstream useMemo deps don't see a fresh
	// `[]` fallback every render (which otherwise busts the aggregation cache).
	const rowsForChart = useMemo(
		() => props.rowsOverride ?? dataset?.rows ?? [],
		[props.rowsOverride, dataset?.rows]
	)
	// Pies have only an angle axis (no R). PlotCanvas hands the angle
	// share's row source via scalesRowsOverrideX; fall back to the
	// combined override, then the panel's own rows. Without the
	// per-axis read, picking "Share angle = All" on a faceted-pie
	// chart had no effect when shareR / shareY happened to differ.
	const rowsForScales =
		props.scalesRowsOverrideX ?? props.scalesRowsOverride ?? rowsForChart

	// Aggregation runs outside the coord factory — it's independent of the
	// measured inner rect. Only the categoryScale depends on the rect and gets
	// built inside the factory below. Pies have no measure axis — the angle
	// carries the measure via `slice.value / totalForStack * 2π`.
	const aggregation = useMemo<Aggregation | null>(() => {
		if (!dataset) return null
		const mode = getChartMode(encodings)
		if (mode !== "pies" && mode !== "pies-x" && mode !== "pies-y") return null
		const measureField = encodings.angle.field
		if (!measureField) return null
		// For pies-x / pies-y the categoryField is the mapped position; for
		// the single-pie `pies` mode we synthesize a constant so `aggregateBars`
		// produces exactly one stack (all rows pooled into one pie).
		const categoryField =
			mode === "pies-x"
				? encodings.x.field
				: mode === "pies-y"
					? encodings.y.field
					: SINGLE_PIE_CATEGORY
		if (!categoryField) return null

		// The channels that split a pie into slices — the same list the bars
		// use (`lib/groupEncodings`). The pie's own copy had left out the
		// outline color, so the Outline variable never reached the slices.
		const groups: GroupEncoding[] = aestheticGroupEncodings(aestheticScales)

		// Per-channel user-pinned level order so pie wedges order the same way
		// the legend lists them (see BarPlot for the analogous setup).
		const groupOrders: Partial<Record<GroupEncoding["channel"], readonly string[]>> = {}
		for (const g of groups) {
			const order = levelOrders[g.field]
			if (order) groupOrders[g.channel] = order
		}

		// For `pies` mode, augment the row objects with the synthetic
		// category column so `aggregateBars` produces a single stack. The
		// cost of the extra columns is negligible (one string per row) and
		// keeps the aggregation pipeline uniform across all three pie modes.
		const isSinglePie = mode === "pies"
		const rowsWithCategory = isSinglePie
			? rowsForChart.map((r) => ({
					...r,
					[SINGLE_PIE_CATEGORY]: SINGLE_PIE_CATEGORY,
				}))
			: rowsForChart
		const rowsForScalesWithCategory = isSinglePie
			? rowsForScales.map((r) => ({
					...r,
					[SINGLE_PIE_CATEGORY]: SINGLE_PIE_CATEGORY,
				}))
			: rowsForScales

		const categoryType: FieldType = isSinglePie
			? "categorical"
			: effectiveType(dataset, categoryField, overrides)
		const measureType = effectiveType(dataset, measureField, overrides)

		// The Data Labels "Value" channel drives the per-slice label text.
		// Aggregating it here stamps each slice's `textValue` (numeric → sum,
		// otherwise → first value), so labels can show a field other than the
		// slice's measure. Falls back to the legacy chart `text` encoding for
		// saved visuals. When unset (or equal to the measure), buildPieAnchors
		// falls back to `slice.value`.
		const textField =
			dataLabels?.value?.field ?? encodings.text?.field ?? undefined
		const textType = textField
			? effectiveType(dataset, textField, overrides)
			: undefined

		const result = aggregateBars({
			rows: rowsWithCategory,
			categoryField,
			lengthField: measureField,
			categoryType,
			lengthType: measureType,
			groups,
			textField,
			textType,
			categoryOrder: levelOrders[categoryField],
			groupOrders,
		})
		if ("error" in result) {
			return { kind: "error", message: result.error }
		}

		// When scalesRowsOverride differs from rowsForChart (faceting + shared
		// axes), run a second aggregation on the full set to derive the shared
		// category list.
		const scaleAggregation =
			rowsForScalesWithCategory === rowsWithCategory
				? result
				: aggregateBars({
						rows: rowsForScalesWithCategory,
						categoryField,
						lengthField: measureField,
						categoryType,
						lengthType: measureType,
						groups,
						textField,
						textType,
						categoryOrder: levelOrders[categoryField],
						groupOrders,
					})
		const scaleCategories =
			"error" in scaleAggregation
				? result.categories
				: scaleAggregation.categories

		return {
			kind: "ok",
			mode,
			// Single-pie mode has no band axis, so isVertical is meaningless.
			// Consumers must check `mode === "pies"` before reading isVertical.
			isVertical: mode === "pies-x" ? true : mode === "pies-y" ? false : null,
			categoryField: isSinglePie ? null : categoryField,
			measureField,
			categoryType: isSinglePie ? null : categoryType,
			measureType,
			stacks: result.stacks,
			scaleCategories,
		}
	}, [
		dataset,
		encodings,
		overrides,
		rowsForChart,
		rowsForScales,
		aestheticScales,
		levelOrders,
		dataLabels?.value?.field,
	])

	// Pattern defs depend only on aesthetic categories + slice group values +
	// channelConfigs — not on the measured rect. Pre-compute so they can be
	// registered in `<defs>` before marks render. The options MUST match the
	// ones `resolveWedgeDeps` hands `resolveLayerColor` (same default-pattern
	// opt-in + line-context default-to-none as ScatterPlot).
	const connectionMapped = !!encodings.connection?.field
	const patternDefs = useMemo<PatternDefSpec[]>(() => {
		if (!aggregation || aggregation.kind === "error") return []
		return buildPatternDefs(
			stacksToFillInputs(aggregation.stacks),
			aestheticScales,
			channelConfigs,
			channelConfigs.defaultFill ?? FALLBACK_FILL,
			channelConfigs.pattern?.backgroundColor ?? null,
			{ defaultToNone: connectionMapped, includeDefaultPattern: true }
		)
	}, [aggregation, aestheticScales, channelConfigs, connectionMapped])

	const tickFont = resolveTextFont(labels.baseFont)
	const xAxisTitleFont = resolveTitleFont(
		labels.baseFont,
		"secondary",
		labels.fontOverrides?.xAxisTitle
	)
	const yAxisTitleFont = resolveTitleFont(
		labels.baseFont,
		"secondary",
		labels.fontOverrides?.yAxisTitle
	)

	// Coord factory — defers category-scale construction to after measurement.
	// Pies have no measure axis; the unused perpendicular axis is passed as
	// `null` and `cartesian()` skips rendering it. For `pies-x`, the category
	// axis is x; for `pies-y`, it's y.
	const coord: CoordFactory = (inner) => {
		if (!aggregation || aggregation.kind === "error") {
			return cartesian({
				xScale: null,
				yScale: null,
				xLabel: "",
				yLabel: "",
				xFieldType: null,
				yFieldType: null,
				showXAxis: false,
				showYAxis: false,
				tickFont,
				xAxisTitleFont,
				yAxisTitleFont,
			})
		}
		const { mode, isVertical, scaleCategories, categoryField } = aggregation
		// Single-pie mode: no axes at all. The renderer places one pie in the
		// center of the inner rect regardless of measurement.
		if (mode === "pies") {
			return cartesian({
				xScale: null,
				yScale: null,
				xLabel: "",
				yLabel: "",
				xFieldType: null,
				yFieldType: null,
				showXAxis: false,
				showYAxis: false,
				tickFont,
				xAxisTitleFont,
				yAxisTitleFont,
			})
		}
		const categoryScale = scaleBand<string>()
			.domain(scaleCategories)
			.range(isVertical ? [inner.x0, inner.x1] : [inner.y0, inner.y1])
			.padding(0.15)

		return cartesian({
			xScale: isVertical ? (categoryScale as unknown as PositionScale) : null,
			yScale: isVertical ? null : (categoryScale as unknown as PositionScale),
			xAxisConfig: isVertical ? channelConfigs.x : undefined,
			yAxisConfig: isVertical ? undefined : channelConfigs.y,
			xLabel: isVertical ? labels.xAxisTitle ?? categoryField ?? "" : "",
			yLabel: isVertical ? "" : labels.yAxisTitle ?? categoryField ?? "",
			xFieldType: isVertical ? "categorical" : null,
			yFieldType: isVertical ? null : "categorical",
			showXAxis: isVertical ? showX : false,
			showYAxis: isVertical ? false : showY,
			// Match the other renderers: when PlotCanvas draws the shared
			// title outside the panel grid, it passes `showXAxisTitle: false`
			// here so the per-panel title doesn't double up. Default `true`
			// when the prop isn't set (single-panel non-PlotCanvas paths).
			showXAxisTitle: props.showXAxisTitle ?? true,
			showYAxisTitle: props.showYAxisTitle ?? true,
			tickFont,
			xAxisTitleFont,
			yAxisTitleFont,
		})
	}

	const tooltip = hovered ? <HoverTooltip state={hovered} /> : null

	const onSliceHover = (
		stack: Stack,
		slice: Stack["slices"][number],
		event: React.MouseEvent
	) => {
		if (!aggregation || aggregation.kind !== "ok") return
		const fields: TooltipState["fields"] = []
		// `pies` mode synthesises a single category, so the field name is empty;
		// suppress that row in the tooltip to avoid an awkward `:` line.
		if (aggregation.categoryField) {
			fields.push({ name: aggregation.categoryField, value: stack.category })
		}
		fields.push({ name: aggregation.measureField, value: slice.value })
		for (const [channel, value] of Object.entries(slice.groupValues)) {
			const fieldName = encodings[channel as keyof typeof encodings]?.field
			if (fieldName) fields.push({ name: fieldName, value })
		}
		setHovered({
			clientX: event.clientX,
			clientY: event.clientY,
			fields,
		})
		// Highlight this wedge's series (recolor / outline / fade) exactly like
		// hovering its legend entry.
		markHover.enter(slice.groupValues.hue)
	}

	// The Data Labels layer's props and anchors for the pies at one radius —
	// asked twice per render: once at the pie's natural radius to see how
	// much room the labels need, then at the radius that fits (`FittedPies`).
	const labelLayer = (ctx: PlotContext): PieLabelLayerProps => ({
		rows: rowsForChart,
		xScale: ctx.coord.kind === "cartesian" ? ctx.coord.scales.xScale : null,
		yScale: ctx.coord.kind === "cartesian" ? ctx.coord.scales.yScale : null,
		xType: "quantitative",
		yType: "quantitative",
		positionGate: "polar",
	})
	const pieAnchorsAt = (
		pieRadius: number,
		pieCenters: Parameters<typeof buildPieAnchors>[0]["pieCenters"],
		valueFieldMapped: boolean
	): PieAnchor[] => {
		if (!aggregation || aggregation.kind !== "ok") return []
		return buildPieAnchors({
			stacks: aggregation.stacks,
			pieCenters,
			pieRadius,
			measureField: aggregation.measureField,
			categoryField: aggregation.categoryField,
			decimals: dataLabelsDecimals,
			formatSpec: dataLabelsFormatSpec,
			sizeField: dataLabels?.size?.field ?? null,
			labelFields: dataLabelsRowFields,
			encodings,
			rows: rowsForChart,
			arc: resolvePieArc(channelConfigs.angle),
			labelRadiusPct: dataLabelsRadiusPct,
			labelAngleDeg: dataLabelsCfg?.polarLabelAngle,
			fieldPlacements: dataLabelsPolarPlacements,
			valueFieldMapped,
			labelPointsScope: dataLabelsCfg?.labelPointsScope,
			sliceOpacity: (groupValues) =>
				groupHighlight(legendHighlight, groupValues, aestheticScales).opacityMul,
		})
	}

	const marksBody = (ctx: PlotContext) => {
		if (!aggregation || aggregation.kind !== "ok") return null
		if (ctx.coord.kind !== "cartesian") return null

		// A mapped label column (distinct from the measure) is authoritative:
		// slices where it's blank get NO label — sparse columns are the way
		// to label a single arbitrary wedge, so blanks must never fall back
		// to the measure. Mirrors the aggregator's own textValue condition.
		const labelField = dataLabels?.value?.field ?? encodings.text?.field
		const valueFieldMapped = Boolean(
			labelField && labelField !== aggregation.measureField
		)

		// Single-pie mode: no category axis, one pie centered in the
		// inner rect. The single stack produced by the synthetic
		// categoryField feeds straight into `buildWedges`.
		if (aggregation.mode === "pies") {
			const w = ctx.inner.x1 - ctx.inner.x0
			const h = ctx.inner.y1 - ctx.inner.y0
			const basePieRadius = Math.min(w, h) * 0.45
			// "Size panels by unit" scales the radius by 0..1 (largest
			// panel = 1, smaller panels proportional to their slice
			// total). Floor at 4 px so a panel never disappears.
			const radiusScale =
				props.radiusScale != null && props.radiusScale > 0
					? Math.min(1, props.radiusScale)
					: 1
			const baseRadius = Math.max(MIN_PIE_RADIUS_PX, basePieRadius * radiusScale)
			const cx = (ctx.inner.x0 + ctx.inner.x1) / 2
			const cy = (ctx.inner.y0 + ctx.inner.y1) / 2
			return (
				<g
				onMouseLeave={() => {
					setHovered(null)
					markHover.leave()
				}}
			>
				<FittedPies
					baseRadius={baseRadius}
					bounds={ctx.inner}
					layer={labelLayer(ctx)}
					anchorsAt={
						anyDataLabelsMapped
							? (pieRadius) =>
									pieAnchorsAt(pieRadius, [{ stackKey: null, cx, cy }], valueFieldMapped)
							: null
					}
				>
					{(pieRadius, labelsNode) => (
						<>
					{buildSinglePieWedges({
						stacks: aggregation.stacks,
						aestheticScales,
						channelConfigs,
						cx,
						cy,
						pieRadius,
						onSliceHover,
						highlight: legendHighlight,
						patternOptions: {
							defaultToNone: connectionMapped,
							includeDefaultPattern: true,
						},
					})}
					{labelsNode}
						</>
					)}
				</FittedPies>
				</g>
			)
		}

		const categoryScale = (aggregation.isVertical
			? ctx.coord.scales.xScale
			: ctx.coord.scales.yScale) as unknown as ReturnType<
			typeof scaleBand<string>
		> | null
		if (!categoryScale) return null

		const bandSize = categoryScale.bandwidth()
		const perpendicular = aggregation.isVertical
			? ctx.inner.y1 - ctx.inner.y0
			: ctx.inner.x1 - ctx.inner.x0
		// Pies get 90% of the smaller of their band slot and the perpendicular
		// plot dimension, so they don't overflow on either axis.
		const baseRadius = Math.max(
			MIN_PIE_RADIUS_PX,
			Math.min(bandSize, perpendicular) * 0.45
		)
		const perpCenter = aggregation.isVertical
			? (ctx.inner.y0 + ctx.inner.y1) / 2
			: (ctx.inner.x0 + ctx.inner.x1) / 2

		// Per-pie center coordinates — same math `buildWedges` uses to
		// position each band's wedge. We pre-compute them so the anchor
		// builder doesn't need to know about scaleBand internals.
		const pieCenters = aggregation.stacks.map((stack) => {
			const bandPos = categoryScale(stack.category) ?? 0
			const bandCenter = bandPos + bandSize / 2
			return {
				stackKey: stack.category,
				cx: aggregation.isVertical ? bandCenter : perpCenter,
				cy: aggregation.isVertical ? perpCenter : bandCenter,
			}
		})

		return (
			<g
				onMouseLeave={() => {
					setHovered(null)
					markHover.leave()
				}}
			>
				<FittedPies
					baseRadius={baseRadius}
					bounds={ctx.inner}
					layer={labelLayer(ctx)}
					anchorsAt={
						anyDataLabelsMapped
							? (pieRadius) => pieAnchorsAt(pieRadius, pieCenters, valueFieldMapped)
							: null
					}
				>
					{(pieRadius, labelsNode) => (
						<>
				{buildWedges({
					aggregation,
					aestheticScales,
					channelConfigs,
					categoryScale,
					bandSize,
					pieRadius,
					perpCenter,
					onSliceHover,
					highlight: legendHighlight,
					patternOptions: {
						defaultToNone: connectionMapped,
						includeDefaultPattern: true,
					},
				})}
				{labelsNode}
						</>
					)}
				</FittedPies>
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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A pie never draws smaller than this, however little room it has. */
const MIN_PIE_RADIUS_PX = 4

/** A wedge's label anchor plus the center of the pie it belongs to — every
 *  point the label can sit at is that center plus a multiple of the radius. */
type PieAnchor = DataLabelAnchor & { origin: { cx: number; cy: number } }

type PieLabelLayerProps = Omit<
	React.ComponentProps<typeof DataLabelsLayer>,
	"anchors"
>

const NO_PIE_ANCHORS: PieAnchor[] = []

/** Draws pies at the largest radius, up to `baseRadius`, at which their
 *  data labels stay inside `bounds` (`lib/pieLabelFit.ts`): the labels
 *  are laid out once at `baseRadius` to see what they cover, the radius
 *  that fits is solved from that, and the pies and labels are drawn there.
 *  Labels that already fit — and a pie with none (`anchorsAt` null) —
 *  leave the pie at `baseRadius`. Panels of a faceted chart share the
 *  smallest ratio, so they stay the same size. */
const FittedPies = ({
	baseRadius,
	bounds,
	layer,
	anchorsAt,
	children,
}: {
	baseRadius: number
	bounds: { x0: number; y0: number; x1: number; y1: number }
	layer: PieLabelLayerProps
	anchorsAt: ((pieRadius: number) => PieAnchor[]) | null
	children: (pieRadius: number, labels: React.ReactNode) => React.ReactNode
}) => {
	const probe = anchorsAt ? anchorsAt(baseRadius) : NO_PIE_ANCHORS
	const extents = useDataLabelExtents({ ...layer, anchors: probe })
	const ratio = useSharedPieLabelFit(
		pieLabelFitRatio({
			probeRadius: baseRadius,
			bounds,
			labels: extents.flatMap((extent) => {
				const anchor = probe[extent.index]
				return anchor ? [{ center: anchor.origin, extent }] : []
			}),
		})
	)
	const pieRadius =
		ratio < 1 ? Math.max(MIN_PIE_RADIUS_PX, baseRadius * ratio) : baseRadius
	const anchors = !anchorsAt
		? null
		: pieRadius === baseRadius
			? probe
			: anchorsAt(pieRadius)
	return (
		<>
			{children(
				pieRadius,
				anchors && <DataLabelsLayer {...layer} anchors={anchors} />
			)}
		</>
	)
}

type BuildWedgesArgs = {
	aggregation: Extract<Aggregation, { kind: "ok" }>
	aestheticScales: AestheticScales
	channelConfigs: ChannelConfigs
	categoryScale: ReturnType<typeof scaleBand<string>>
	bandSize: number
	pieRadius: number
	perpCenter: number
	onSliceHover?: SliceHoverHandler
	highlight: LegendHighlight | null
	patternOptions?: PatternDefOptions
}

/** Callback fired when a wedge is hovered. The event carries viewport
 * coords (`clientX`/`clientY`) so the tooltip can portal to document.body
 * without inheriting the chart's clipping ancestors. */
type SliceHoverHandler = (
	stack: Stack,
	slice: Stack["slices"][number],
	event: React.MouseEvent
) => void

/** Render one `<path>` wedge per stack slice using `d3-shape`'s arc generator.
 * Each pie's total is the sum of its slice values, and each slice's sweep is
 * `value / total * 2π` walked cumulatively. Colors resolve through the hue →
 * saturation → brightness → pattern → opacity pipeline, matching the legacy
 * mark code. */
const buildWedges = ({
	aggregation,
	aestheticScales,
	channelConfigs,
	categoryScale,
	bandSize,
	pieRadius,
	perpCenter,
	onSliceHover,
	highlight,
	patternOptions,
}: BuildWedgesArgs): React.ReactNode[] => {
	const deps = resolveWedgeDeps(
		aestheticScales,
		channelConfigs,
		pieRadius,
		highlight,
		patternOptions
	)
	const wedges: React.ReactNode[] = []
	aggregation.stacks.forEach((stack) => {
		const bandPos = categoryScale(stack.category) ?? 0
		const bandCenter = bandPos + bandSize / 2
		const cx = aggregation.isVertical ? bandCenter : perpCenter
		const cy = aggregation.isVertical ? perpCenter : bandCenter
		for (const w of renderWedgesForStack(stack, cx, cy, deps, onSliceHover))
			wedges.push(w)
	})
	return wedges
}

type SinglePieArgs = {
	stacks: Stack[]
	aestheticScales: AestheticScales
	channelConfigs: ChannelConfigs
	cx: number
	cy: number
	pieRadius: number
	onSliceHover?: SliceHoverHandler
	highlight: LegendHighlight | null
	patternOptions?: PatternDefOptions
}

/** Render the wedges for a single centered pie. Used by `pies` mode (no x/y
 * mapping) — the aggregation produces exactly one stack whose slices are the
 * pie wedges. */
const buildSinglePieWedges = ({
	stacks,
	aestheticScales,
	channelConfigs,
	cx,
	cy,
	pieRadius,
	onSliceHover,
	highlight,
	patternOptions,
}: SinglePieArgs): React.ReactNode[] => {
	const deps = resolveWedgeDeps(
		aestheticScales,
		channelConfigs,
		pieRadius,
		highlight,
		patternOptions
	)
	const wedges: React.ReactNode[] = []
	stacks.forEach((stack) => {
		for (const w of renderWedgesForStack(stack, cx, cy, deps, onSliceHover))
			wedges.push(w)
	})
	return wedges
}

/** Per-slice DataLabelAnchor builder for pies. Each slice gets one
 *  anchor positioned at the slice's centroid in screen coordinates —
 *  midRadius is 65% of pieRadius so the label sits comfortably within
 *  the wedge area without crowding the outer edge. Geometry mirrors
 *  `renderWedgesForStack`'s running-angle math so anchors land at the
 *  same midpoints as the rendered wedges.
 *
 *  When the user mapped `size` on the data-labels layer, we sum the
 *  size field across rows that match each slice's (category +
 *  groupValues) signature so the rendered label font size varies per
 *  slice — same aggregation rule BarPlot's anchors use.
 *
 *  Multi-field labels (`labelFields` set): each anchor additionally carries
 *  the wedge as one record (`DataLabelAnchor.row`) — the checked fields
 *  aggregated over the wedge's rows, its category, its group values and
 *  its measure — so the layer composes `{Field}` templates per wedge, as
 *  it does per bar slice.
 *
 *  Separate variables with their own polar placement (`fieldPlacements`):
 *  each such variable gets its own point on the anchor
 *  (`DataLabelAnchor.fieldPlacements`), at ITS radius and angle — its
 *  entry, else the layer-wide pair — so the category name can sit at the
 *  rim while the value sits inside the wedge. Same slot bars fill from
 *  `fieldBarPlacements`. */
export const buildPieAnchors = ({
	stacks,
	pieCenters,
	pieRadius,
	measureField,
	categoryField,
	decimals,
	formatSpec,
	sizeField,
	labelFields,
	encodings,
	rows,
	arc,
	labelRadiusPct,
	labelAngleDeg,
	fieldPlacements,
	valueFieldMapped,
	sliceOpacity,
	labelPointsScope,
}: {
	stacks: Stack[]
	pieCenters: ReadonlyArray<{
		stackKey: string | null
		cx: number
		cy: number
	}>
	pieRadius: number
	measureField: string
	categoryField: string | null
	decimals: number | null
	/** The mapped value field's Label format spec (from
	 *  `DataLabelsConfig.fieldFormats`); wins over `decimals` when set. */
	formatSpec?: string | null
	sizeField?: string | null
	/** "Multiple variables…": the checked Value fields. When set (and
	 *  non-empty) every anchor carries a `row` for the layer to compose. */
	labelFields?: readonly string[]
	encodings?: Encodings
	rows?: ReadonlyArray<Record<string, unknown>>
	/** Angular bounds (radians) of the pie sweep — must match the wedges'
	 *  (`resolvePieArc`) so labels land at the same midpoints. Defaults to a
	 *  full circle starting at 12 o'clock. */
	arc?: { start: number; sweep: number }
	/** Label distance from center as a PERCENT of `pieRadius` (Data Labels'
	 *  `polarLabelRadius`). Defaults to 100 — the pie's border. */
	labelRadiusPct?: number
	/** Angular nudge in DEGREES added to every label's midpoint angle (Data
	 *  Labels' `polarLabelAngle`). Positive = clockwise. Defaults to 0. */
	labelAngleDeg?: number
	/** Separate-variables mode: per-variable Angle / R
	 *  (`DataLabelsConfig.fieldPolarPlacements`), keyed by field. Only
	 *  fields with an entry get their own point on the anchor; a missing
	 *  half of the pair takes the layer-wide value above. */
	fieldPlacements?: Record<string, FieldPolarPlacement>
	/** True when the label value field is mapped and distinct from the
	 * measure — that field is then authoritative: slices where it's blank
	 * render no label (sparse labeling) instead of falling back to the
	 * wedge's measure. */
	valueFieldMapped?: boolean
	/** Legend-hover fade for the wedge a label annotates (1 = no fade), so a
	 * label recedes with its own wedge. Resolved by the caller, which holds
	 * the highlight state and the aesthetic scales. */
	sliceOpacity?: (groupValues: Record<string, string | undefined>) => number
	/** What "first" / "last" run over (`DataLabelsConfig.labelPointsScope`):
	 *  "series" = the same wedge across the pies (first / last PIE), "stack"
	 *  = each pie's first / last wedge from the arc start ("group" has no
	 *  meaning for pies → series). Defaults to "series". Ignored on a LONE
	 *  pie (`categoryField` null — single-pie mode, faceted panels
	 *  included): with no pies to run across, every scope reads as the
	 *  wedge order, so "First" is the first wedge from the arc start. */
	labelPointsScope?: LabelPointsScope
}): PieAnchor[] => {
	const anchors: PieAnchor[] = []
	// Every scope's series + rank per anchor: the layer-wide one fills the
	// anchor's `series` / `rank`, and the whole map rides along so each
	// composed label can be ranked by its OWN "Of each" choice.
	const seriesAllOf = labelSeriesResolverAll(
		encodings
			? labelSeriesChannelsFromEncodings(encodings)
			: { group: [], layer: ["hue"] },
		categoryField,
		encodings
	)
	// A lone pie has one series per wedge under "series" / "group" (every
	// wedge first AND last → "First" labels everything), so the wedge order
	// is the only unit that can select anything. Pin every scope to it;
	// the panel hides the "Of each" select there and words the choices
	// "First wedge" / "Last wedge".
	const lonePie = categoryField === null
	const layerScope: LabelPointsScope = lonePie
		? "stack"
		: (labelPointsScope ?? "series")
	const midRadius = pieRadius * ((labelRadiusPct ?? 100) / 100)
	const angleOffset = ((labelAngleDeg ?? 0) * Math.PI) / 180
	// Per-variable placements resolve against the layer-wide pair; only
	// fields with an entry get a resolved point on the anchor.
	const ownPlacements = Object.entries(fieldPlacements ?? {}).map(
		([field, p]) =>
			[
				field,
				pieRadius * ((p.radius ?? labelRadiusPct ?? 100) / 100),
				((p.angle ?? labelAngleDeg ?? 0) * Math.PI) / 180,
			] as const
	)
	const arcStart = arc?.start ?? 0
	const arcSweep = arc?.sweep ?? Math.PI * 2
	stacks.forEach((stack, stackIdx) => {
		const center =
			pieCenters.find((c) => c.stackKey === stack.category) ??
			pieCenters[stackIdx]
		if (!center) return
		const total = stack.slices.reduce((acc, s) => acc + s.value, 0)
		if (total <= 0) return
		let runningAngle = arcStart
		stack.slices.forEach((slice, wedgeIndex) => {
			const sweep = (slice.value / total) * arcSweep
			const startAngle = runningAngle
			const endAngle = runningAngle + sweep
			runningAngle = endAngle
			const wedgeMid = (startAngle + endAngle) / 2
			const midAngle = wedgeMid + angleOffset
			// d3 arc convention: angle 0 = 12 o'clock, growing clockwise.
			// Screen coords: y grows down, so cos drives the y offset
			// negatively at angle 0 (top) and positively at angle π (bottom).
			const cx = center.cx + Math.sin(midAngle) * midRadius
			const cy = center.cy - Math.cos(midAngle) * midRadius
			// A separate variable with its own placement: the same polar →
			// screen step at ITS radius and angle off the wedge midpoint. Each
			// point carries which way "outward" alignment hangs at its angle.
			let fieldPoints: DataLabelAnchor["fieldPlacements"]
			if (ownPlacements.length > 0) {
				fieldPoints = {}
				for (const [field, r, offset] of ownPlacements) {
					const a = wedgeMid + offset
					fieldPoints[field] = {
						cx: center.cx + Math.sin(a) * r,
						cy: center.cy - Math.cos(a) * r,
						outwardAlign: outwardAlignmentFor(a),
					}
				}
			}
			const labelValue = valueFieldMapped
				? slice.textValue
				: (slice.textValue ?? slice.value)
			const formatted = formatSingleLabel(labelValue, formatSpec, decimals)
			const hueValue = slice.groupValues.hue
			// Aggregate the size field across rows in this slice (matching
			// category + groupValues). Same shape as `buildBarAnchors`.
			// `categoryField` is null for single-pie mode (incl. faceted
			// single pies) — there all rows belong to the one pie, so we skip
			// the category filter and match slices by group values alone.
			let sizeValue: number | string | undefined
			if (sizeField && encodings && rows) {
				let sum = 0
				let foundNumeric = false
				let firstNonNumeric: string | undefined
				for (const row of rows) {
					if (categoryField && String(row[categoryField]) !== stack.category)
						continue
					let matches = true
					for (const [channel, value] of Object.entries(slice.groupValues)) {
						const fieldName =
							encodings[channel as keyof typeof encodings]?.field
						if (!fieldName) continue
						if (String(row[fieldName]) !== value) {
							matches = false
							break
						}
					}
					if (!matches) continue
					const raw = row[sizeField]
					// parseNumericCell, not Number: blanks are missing data and
					// must not enter the size sum as 0 (`Number("") === 0`).
					const n = parseNumericCell(raw)
					if (n !== null) {
						sum += n
						foundNumeric = true
					} else if (
						firstNonNumeric === undefined &&
						raw != null &&
						String(raw).trim() !== ""
					) {
						firstNonNumeric = String(raw)
					}
				}
				sizeValue = foundNumeric ? sum : firstNonNumeric
			}
			// Multi-field labels: the wedge as one record. Aggregated label
			// fields first (the wedge's own rows — same category + group tuple),
			// then its identity on top: the pie's category, the group values
			// under their field names, the measure under the angle field. A
			// lone pie (`categoryField` null) has no category to record.
			let row: Record<string, unknown> | undefined
			if (labelFields && labelFields.length > 0) {
				row = {}
				const sliceRows = slice.rows ?? []
				for (const f of labelFields) row[f] = aggregateField(sliceRows, f)
				if (categoryField !== null) row[categoryField] = stack.category
				if (encodings) {
					for (const [channel, value] of Object.entries(slice.groupValues)) {
						const fieldName = encodings[channel as keyof typeof encodings]?.field
						if (fieldName) row[fieldName] = value
					}
				}
				row[measureField] = slice.value
			}
			const seriesByAll = seriesAllOf({
				category: stack.category,
				groupValues: slice.groupValues,
				categoryRank: stackIdx,
				leafIndex: 0,
				layerIndex: wedgeIndex,
			})
			const seriesByScope = lonePie
				? {
						series: seriesByAll.stack,
						group: seriesByAll.stack,
						stack: seriesByAll.stack,
					}
				: seriesByAll
			const { series, rank } = seriesByScope[layerScope]
			anchors.push({
				row,
				sourceRows: slice.rows,
				cx,
				cy,
				outwardAlign: outwardAlignmentFor(midAngle),
				origin: center,
				fieldPlacements: fieldPoints,
				key: `${stack.category}|${slice.key}`,
				series,
				rank,
				seriesByScope,
				label: formatted,
				// Raw value feeds the conditional text-color / position rules.
				labelValue,
				hueValue,
				sizeValue,
				opacityMul: sliceOpacity?.(slice.groupValues),
			})
		})
	})
	return anchors
}

type WedgeDeps = {
	/** Each slice's outline — color (rule, Outline variable, or the one
	 *  outline color), saturation / brightness and opacity — through the
	 *  resolver every mark's outline shares (`lib/markOutline`). */
	outlineFor: ReturnType<typeof markOutlineResolver>
	defaultFill: string
	patternBgOverride: string | null
	/** Per-slice fill / pattern / opacity resolves through the shared
	 *  `resolveLayerColor` pipeline, which consumes these two directly. */
	aestheticScales: AestheticScales
	channelConfigs: ChannelConfigs
	arcGen: ReturnType<typeof d3arc<{ startAngle: number; endAngle: number }>>
	arcStart: number
	arcSweep: number
	/** Legend-hover highlight state; wedges whose group value doesn't match the
	 * hovered legend entry are dimmed. `null` = nothing hovered. */
	highlight: LegendHighlight | null
	/** Pattern-channel context flags (default-pattern opt-in + line-context
	 * default-to-none). MUST match the options the component's pattern-defs
	 * memo passes to `buildPatternDefs`. */
	patternOptions?: PatternDefOptions
}

/** Angular bounds (radians) for a pie/donut, derived from the Angle
 *  channel's min/max degrees. Mirrors radar's `resolveAngleBounds`: the
 *  default (-180°, 180°) maps to the canonical 0 → 2π full circle starting
 *  at 12 o'clock — so existing pies render unchanged — while any other
 *  pair is honored verbatim, enabling partial sweeps and gauge charts
 *  (e.g. 0°/180° for a bottom semicircle). d3-arc draws clockwise from
 *  `start`, so a negative sweep (max < min) winds counter-clockwise. */
const resolvePieArc = (
	angleCfg: ChannelConfigs["angle"]
): { start: number; sweep: number } => {
	const minDeg = angleCfg?.minAngle ?? DEFAULT_ANGLE_CONFIG.minAngle
	const maxDeg = angleCfg?.maxAngle ?? DEFAULT_ANGLE_CONFIG.maxAngle
	if (
		minDeg === DEFAULT_ANGLE_CONFIG.minAngle &&
		maxDeg === DEFAULT_ANGLE_CONFIG.maxAngle
	) {
		return { start: 0, sweep: Math.PI * 2 }
	}
	const start = (minDeg * Math.PI) / 180
	return { start, sweep: (maxDeg * Math.PI) / 180 - start }
}

const resolveWedgeDeps = (
	aestheticScales: AestheticScales,
	channelConfigs: ChannelConfigs,
	pieRadius: number,
	highlight: LegendHighlight | null,
	patternOptions?: PatternDefOptions
): WedgeDeps => ({
	highlight,
	patternOptions,
	outlineFor: markOutlineResolver(channelConfigs, aestheticScales),
	defaultFill: channelConfigs.defaultFill ?? FALLBACK_FILL,
	patternBgOverride: channelConfigs.pattern?.backgroundColor ?? null,
	aestheticScales,
	channelConfigs,
	arcGen: d3arc<{ startAngle: number; endAngle: number }>()
		// Donut hole: `angle.donutHoleRadius` is a 0–90 percentage of the
		// outer radius. 0 (or unset) keeps innerRadius at 0 → solid pie.
		.innerRadius(
			pieRadius *
				(Math.min(Math.max(channelConfigs.angle?.donutHoleRadius ?? 0, 0), 90) /
					100)
		)
		.outerRadius(pieRadius),
	arcStart: resolvePieArc(channelConfigs.angle).start,
	arcSweep: resolvePieArc(channelConfigs.angle).sweep,
})

/** Render the wedges belonging to a single stack (= a single pie) centered at
 * (cx, cy). Extracted so the multi-pie band path and the single-pie centered
 * path share the per-slice color / pattern / opacity pipeline. */
const renderWedgesForStack = (
	stack: Stack,
	cx: number,
	cy: number,
	deps: WedgeDeps,
	onSliceHover?: SliceHoverHandler
): React.ReactNode[] => {
	const total = stack.slices.reduce((acc, s) => acc + s.value, 0)
	if (total <= 0) return []

	const nodes: React.ReactNode[] = []
	let runningAngle = deps.arcStart
	stack.slices.forEach((slice) => {
		const sweep = (slice.value / total) * deps.arcSweep
		const startAngle = runningAngle
		const endAngle = runningAngle + sweep
		runningAngle = endAngle

		// Fill / pattern / opacity resolve through the shared pipeline —
		// hue → sat/bri modulation → pattern (ink keyed on the
		// pre-modulation hue color) → opacity. Same helper the bars/areas
		// renderers use, so the pie can never drift from them (or from the
		// pattern-defs pass, which shares the same color resolution).
		const resolved = resolveLayerColor({
			groupValues: slice.groupValues,
			defaultFill: deps.defaultFill,
			patternBgOverride: deps.patternBgOverride,
			aestheticScales: deps.aestheticScales,
			channelConfigs: deps.channelConfigs,
			patternOptions: deps.patternOptions,
			rows: slice.rows,
		})
		const baseFillProp = layerFillProp(resolved)
		// Legend-hover highlight: recolor / outline the matched wedge, fade rest.
		const mh = groupHighlight(
			deps.highlight,
			slice.groupValues,
			deps.aestheticScales,
			// A per-part "Vary by" (the outline's thickness) reads the
			// wedge's first row, and so does its hover.
			slice.rows?.[0]
		)
		const opacity = resolved.opacity * mh.opacityMul
		const fillProp = mh.fill ?? baseFillProp
		// `resolved.outline` is the slice's rule / Outline-variable color, or
		// null for the one outline color. A slice is built from several rows,
		// so the per-part targets resolve off its first.
		const outline = deps.outlineFor(slice.rows?.[0] ?? {}, {
			color: resolved.outline,
		})

		const d = deps.arcGen({ startAngle, endAngle })
		if (d === null) return

		nodes.push(
			<path
				key={`${stack.category}|${slice.key}`}
				{...partAttrs("markFill", "markOutline")}
				d={d}
				transform={`translate(${cx},${cy})`}
				fill={fillProp}
				fillOpacity={opacity}
				stroke={mh.outline ?? outline.stroke}
				strokeOpacity={mh.outline ? 1 : outline.strokeOpacity}
				strokeWidth={
					mh.outline
						? Math.max(outline.strokeWidth, mh.outlineWidth)
						: outline.strokeWidth
				}
				onMouseEnter={
					onSliceHover ? (e) => onSliceHover(stack, slice, e) : undefined
				}
			/>
		)
	})
	return nodes
}

