/** DECISION 12 (Nancy, 2026-12-09): a menu doesn't offer a "Vary by" the
 *  chart can't draw. A part drawn in ONE look per series can vary only by a
 *  variable that stays the same along each series:
 *  - a line's color — one color per line (a line chart's, a radar's, a
 *    combo's, an area chart's layer edge);
 *  - an area chart's points — one look per layer.
 *  Offered anyway (say, Line color by Sex on lines by Region), the chart
 *  paints each line in its first point's look while the legend lists every
 *  level. The color menus filter by this; the legend test matrix builds
 *  only picks a menu offers. A pick already stored stays listed, so a saved
 *  chart still shows what it holds.
 *
 *  The SHELF's lists are never trimmed by chart type: any variable can go
 *  on any channel, in any order, and the chart type follows. Where a shelf
 *  channel can't show its variable, it stays but is NOT IN EFFECT
 *  (`shelfNotInEffect`): the row says so, the drawn model gives it no look,
 *  and no legend is drawn for it (Nancy, 2026-12-10). So far: Saturation
 *  and Brightness on a flow. Not yet here: Shape on an area chart's points,
 *  and a label's color inside one bar.
 *
 *  Pure. */

import { fieldsConstantPerSeries } from "../bandVaryBy"
import type { ChartModeDef } from "../chartModes/types"
import type { Encodings } from "../types"

/** The color slots drawn in one look per series. */
const PER_SERIES_SLOTS: ReadonlySet<string> = new Set(["line", "areaPointFill"])

/** The variable that splits a chart's drawn series: an area chart's layers
 *  go by Color (else Connection); a line chart's, a radar's and a combo's
 *  lines by Connection. Null where nothing does. */
export const seriesFieldOf = (
	canvas: Pick<ChartModeDef["canvas"], "connectionRole">,
	encodings: Pick<Encodings, "hue" | "connection">
): string | null => {
	const role = canvas.connectionRole
	if (role === "layer") return encodings.hue?.field ?? encodings.connection?.field ?? null
	if (role === "line" || role === "polygon") return encodings.connection?.field ?? null
	return null
}

/** Which variables a color slot's "Vary by" offers: for a part drawn in one
 *  look per series, those constant along each series (and the one already
 *  picked); for every other slot, any. */
export const slotVaryByFilter = (args: {
	slot: string
	canvas: Pick<ChartModeDef["canvas"], "connectionRole">
	encodings: Pick<Encodings, "hue" | "connection">
	rows: ReadonlyArray<Record<string, unknown>>
	fields: readonly string[]
}): ((name: string, current?: string | null) => boolean) => {
	if (!PER_SERIES_SLOTS.has(args.slot)) return () => true
	const series = seriesFieldOf(args.canvas, args.encodings)
	if (!series) return () => true
	const constant = fieldsConstantPerSeries(args.rows, series, args.fields)
	return (name, current) => constant.has(name) || name === current
}

/** A flow's two endpoint columns: its nodes are named by their values. */
export type FlowEnds = { sourceField: string | null; targetField: string | null }

/** A flow shades a node by its NAME (useFlowScaffold's `nodeUnit`): only a
 *  variable that names nodes, the source or the target column, reaches one.
 *  Saturation or Brightness by any other variable shades nothing. */
const FLOW_SHADING: ReadonlySet<string> = new Set(["saturation", "brightness"])

/** Why a shelf channel holding `field` is not in effect on this chart, or
 *  null when it is. Today: Saturation or Brightness on a flow (sankey,
 *  chord) by a variable that names no node. */
export const shelfNotInEffect = (args: {
	channel: string
	field: string | null | undefined
	canvas: Pick<ChartModeDef["canvas"], "flowGeometry">
	flowEnds: FlowEnds | null
}): { nodeFields: string[] } | null => {
	const { channel, field, canvas, flowEnds } = args
	if (!field || canvas.flowGeometry === undefined || !FLOW_SHADING.has(channel)) return null
	const nodeFields = [flowEnds?.sourceField, flowEnds?.targetField].filter((f): f is string => !!f)
	return nodeFields.includes(field) ? null : { nodeFields: [...new Set(nodeFields)] }
}

/** A flow's ribbon takes its SOURCE node's color, so a shading reaches the
 *  ribbons only where it shades the source nodes: by the source column, or
 *  on a chord (one ring of nodes, each a source and a target) by either
 *  column. A sankey's target column shades its right-hand nodes only. */
export const flowRibbonShaded = (args: {
	field: string | null | undefined
	canvas: Pick<ChartModeDef["canvas"], "flowGeometry">
	flowEnds: FlowEnds | null
}): boolean => {
	const { field, canvas, flowEnds } = args
	if (!field || !flowEnds) return false
	if (field === flowEnds.sourceField) return true
	return canvas.flowGeometry === "ring" && field === flowEnds.targetField
}
