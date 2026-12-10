/** A VARIABLE'S VALUES, as its legend lists them and its marks are drawn
 *  from: a column's values; a flow's nodes (its two endpoint columns
 *  together, as the nodes are colored); a hierarchy's Top-level groups or
 *  Nesting depths; a histogram's Count or Density range; a hexbin's Point
 *  count range.
 *
 *  None means the chart draws nothing by it — a derived variable whose
 *  chart isn't drawing it (Point count once y is unmapped, a hierarchy's
 *  depth with no parent column) — so it has no legend (`planLegends`'
 *  `live`).
 *
 *  Pure. */

import type { ChannelConfigs } from "../channelConfig"
import { flowNodeNames, resolveFlowEndpoints } from "../buildFlowGraph"
import { resolveHierarchyIdField } from "../buildHierarchy"
import { effectiveType } from "../fieldType"
import { hexbinEligible } from "../hexbinMeasure"
import { DEFAULT_HEXBIN_BIN_COUNT, resolveHexbinCells } from "../hexbins"
import { histogramMeasureColorDomain } from "../histogramMeasureColor"
import { intervalEndLevels } from "../intervalEnds"
import type { IntervalPlan } from "../intervals"
import { intervalLevels, type IntervalsSide } from "../intervalsVariable"
import { resolveHierarchyLayout } from "../chartModes/hierarchySignature"
import { hierarchyDepthLevels, hierarchyLeafDepths, topLevelGroupNames } from "../packedMeasure"
import type { DatasetView, Encodings, FieldType } from "../types"
import type { Level } from "./levels"
import type { VariableRef } from "./sources"

export type VariableValuesContext = {
	dataset: DatasetView
	encodings: Encodings
	/** RENDER configs. */
	configs: ChannelConfigs
	overrides: Record<string, FieldType>
	levelOrders: Record<string, readonly string[]>
	/** The chart is a flow (sankey, chord): its nodes are colored from both
	 *  endpoint columns together. */
	flow: boolean
	/** The intervals as they draw (`resolveIntervalPlan`); null = none. */
	intervalPlan: IntervalPlan | null
}

/** A flow's node union, where the chart draws one: both endpoint columns'
 *  names, and which column each end reads. */
export const flowNodes = (
	ctx: VariableValuesContext
): { nodes: unknown[]; sourceField: string; targetField: string } | null => {
	if (!ctx.flow) return null
	const ends = resolveFlowEndpoints(ctx.encodings, ctx.configs.connection, ctx.dataset)
	if (!ends.sourceField || !ends.targetField) return null
	return {
		nodes: flowNodeNames(ctx.dataset.rows, ends.sourceField, ends.targetField) as unknown[],
		sourceField: ends.sourceField,
		targetField: ends.targetField,
	}
}

/** A hierarchy's derived levels: its Top-level groups, or its Nesting
 *  depths. None without a parent column (no tree to derive from). */
export const hierarchyLevels = (
	ctx: VariableValuesContext,
	source: "rootGroup" | "depth",
	opts: { drawn?: boolean } = {}
): string[] => {
	const { dataset, encodings, configs } = ctx
	const parent = encodings.connection?.field
	if (!parent) return []
	const valueField = encodings.area?.field ?? null
	const idField = resolveHierarchyIdField(
		configs.connection?.hierarchyIdField ?? null,
		dataset.rows,
		dataset.fields.map((f) => f.name),
		parent,
		valueField
	)
	// A treemap paints only its leaves (TreemapPlot: their containers are
	// covered): the depths DRAWN are the leaves'. The scale still spans every
	// depth, so a depth keeps its color.
	const leavesOnly = opts.drawn === true && resolveHierarchyLayout(configs) === "treemap"
	return (
		source === "rootGroup"
			? topLevelGroupNames(dataset.rows, parent, idField, valueField)
			: leavesOnly
				? hierarchyLeafDepths(dataset.rows, parent, idField, valueField)
				: hierarchyDepthLevels(dataset.rows, parent, idField, valueField)
	).map(String)
}

/** The Intervals' levels: each interval that draws (on `side`, those that
 *  draw that part), keyed by its slot, named "from – to". */
export const intervalsLevels = (ctx: VariableValuesContext, side?: IntervalsSide): Level[] =>
	intervalLevels(ctx.intervalPlan, side).map((l) => ({ key: l.key, value: l.key, label: l.label }))

/** On a flow, Color and Pattern by an endpoint column are drawn BY NODE,
 *  over every node's name (useFlowScaffold's `nodeHueScale`, its pattern by
 *  node): their legend lists every node. Anything else by an endpoint
 *  column reads that column's own levels (`nodeUnit`: a node named
 *  otherwise is left as it is), and lists those. */
export const decodesNodes = (entries: ReadonlyArray<{ targets: ReadonlyArray<{ property: string }> }>): boolean =>
	entries.some((e) => e.targets.some((t) => t.property === "color" || t.property === "pattern"))

/** The values a variable's legend lists. `byNode`: on a flow, the node
 *  union for an endpoint column (`decodesNodes`). */
export const variableValues = (
	v: VariableRef,
	ctx: VariableValuesContext,
	opts: { byNode: boolean } = { byNode: true }
): readonly unknown[] => {
	const { dataset, encodings, configs } = ctx
	if (v.kind === "field") {
		const flow = opts.byNode ? flowNodes(ctx) : null
		if (flow && (v.name === flow.sourceField || v.name === flow.targetField)) return flow.nodes
		return dataset.rows.map((r) => r[v.name])
	}
	switch (v.source) {
		case "rootGroup":
		case "depth":
			// The levels drawn; the scale (legendPlan) spans them all.
			return hierarchyLevels(ctx, v.source, { drawn: true })
		// [0, the largest bin], as the bars are colored (a faceted chart's
		// largest per-panel bin).
		case "count":
		case "density": {
			const domain = histogramMeasureColorDomain(dataset, encodings, configs, ctx.overrides, ctx.levelOrders)
			return domain && domain.max > 0 ? [domain.min, domain.max] : []
		}
		// [0, the fullest cell], from the binning the cells draw with.
		case "hexCount": {
			const xf = encodings.x?.field
			const yf = encodings.y?.field
			if (!xf || !yf || !hexbinEligible(encodings, (n) => effectiveType(dataset, n, ctx.overrides))) return []
			const hex = resolveHexbinCells(
				dataset.rows.map((r) => r[xf]),
				dataset.rows.map((r) => r[yf]),
				configs.hexbin?.binCount ?? DEFAULT_HEXBIN_BIN_COUNT,
				{ min: configs.x?.min ?? undefined, max: configs.x?.max ?? undefined },
				{ min: configs.y?.min ?? undefined, max: configs.y?.max ?? undefined }
			)
			return hex && hex.maxCount > 0 ? [0, hex.maxCount] : []
		}
		// The variables at a Segment's ends; none while no Segment draws.
		case "intervalEnds":
			return intervalEndLevels(ctx.intervalPlan)
		case "intervals":
			return intervalsLevels(ctx).map((l) => l.key)
		default:
			return []
	}
}
