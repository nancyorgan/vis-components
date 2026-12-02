/** The COMPUTED violin / box overlay — the axis panel's Distribution →
 * Violin or Box — as the chart draws it.
 *
 * The overlay is switched on per axis (`AxisConfig.distributionOverlay`), but
 * a switched-on flag draws only where the renderer finds a place for it
 * (ScatterPlot: `resolveStripAxes` and its single-variable branch):
 *  - a strip plot: both positions mapped, one a categorical or ordinal
 *    variable and the other a quantitative one — the flag read off the
 *    QUANTITATIVE (value) axis, one shape per category;
 *  - a lone quantitative position (the other empty): one shape for every
 *    row — unless the chart's intervals draw, which take that empty axis
 *    as their measure axis and the chart over from a lone shape.
 * Anywhere else a stored flag draws nothing: one left on the category axis,
 * on an axis whose variable was swapped for another type, on a chart with
 * no quantitative axis. Its parts — the Violin / box fill and outline in
 * Color, Opacity, Saturation, Brightness, Pattern and Size — have nothing
 * to style then, so the menus ask THIS (through `violinOverlayDrawn`,
 * lib/partTargets), never the flags alone.
 *
 * Intervals are not this overlay, whatever they draw as: an interval Box is
 * styled by the Interval fill and line, and neither its Draw as nor its
 * Width (the measure axis's `boxWidthScale`, which a computed box shares)
 * switches the overlay on. But an interval Box REPLACES the computed box on
 * its own measure axis (`intervalBoxReplacesOverlay`): a box per row from
 * the data's own quartiles, where the computed one (on summary data, one row
 * per category) is a zero-height line hidden under it. While intervals draw
 * as Box there, that axis's overlay draws nothing and offers nothing; its
 * stored switch is kept, so it returns when the interval Box goes. Any other
 * Draw as and the overlay both draw, each styled by its own parts.
 * Pure: no store, no React. */

import type { ChannelConfigs } from "./channelConfig"
import type { ChartModeCanvasTraits, FieldTypeLookup } from "./chartModes/types"
import type { IntervalPlan } from "./intervals"
import type { Encodings } from "./types"

/** The chart's intervals as this gate asks of them: whether any draw (a
 * boolean, where only that is known) or how and along which axis. */
export type OverlayIntervals = boolean | Pick<IntervalPlan, "drawAs" | "axis"> | null

/** An interval Box on `valueAxis` stands in for the computed box there. */
export const intervalBoxReplacesOverlay = (
	intervals: OverlayIntervals,
	valueAxis: "x" | "y"
): boolean =>
	typeof intervals === "object" &&
	intervals !== null &&
	intervals.drawAs === "box" &&
	intervals.axis === valueAxis

/** The overlay as it draws. */
export type ComputedOverlay = {
	/** The quantitative axis whose distribution the shapes show (and whose
	 *  config holds the switch). */
	valueAxis: "x" | "y"
	/** The variable the shapes are grouped by; null for the single-variable
	 *  shape. */
	categoryField: string | null
	/** A violin (mirrored density) per group. */
	violin: boolean
	/** A Tukey box per group. */
	box: boolean
}

const categoryLike = (t: string | undefined): boolean => t === "categorical" || t === "ordinal"

/** Where the overlay COULD draw, whatever its switches say: the value axis
 * of a strip plot or of a lone quantitative position (no intervals then),
 * with the variable it groups by. Null where no overlay can draw at all —
 * a switch stored on any other axis is a leftover (from swapped axes, say)
 * that no control shows, so it must not light a dot either. */
export const computedOverlayHost = (
	canvas: Pick<ChartModeCanvasTraits, "statOverlays">,
	encodings: Pick<Encodings, "x" | "y">,
	getType: FieldTypeLookup | undefined,
	intervals: OverlayIntervals
): { valueAxis: "x" | "y"; categoryField: string | null } | null => {
	if (!canvas.statOverlays || !getType) return null
	const x = encodings.x?.field ?? null
	const y = encodings.y?.field ?? null
	if (x && y) {
		const tx = getType(x)
		const ty = getType(y)
		if (categoryLike(tx) && ty === "quantitative") return { valueAxis: "y", categoryField: x }
		if (categoryLike(ty) && tx === "quantitative") return { valueAxis: "x", categoryField: y }
		return null
	}
	if (intervals) return null
	if (x && getType(x) === "quantitative") return { valueAxis: "x", categoryField: null }
	if (y && getType(y) === "quantitative") return { valueAxis: "y", categoryField: null }
	return null
}

/** The computed violin / box overlay the chart draws, or null when it draws
 * none (see the module comment). Without field types nothing can be told,
 * and nothing draws without a data set: null. `intervals` — whether the
 * chart's intervals draw (`resolveIntervalPlan` is non-null), or the plan
 * itself, which also tells an interval Box that replaces the overlay. */
export const resolveComputedOverlay = (
	canvas: Pick<ChartModeCanvasTraits, "statOverlays">,
	encodings: Pick<Encodings, "x" | "y">,
	configs: Pick<ChannelConfigs, "x" | "y">,
	getType: FieldTypeLookup | undefined,
	intervals: OverlayIntervals
): ComputedOverlay | null => {
	const host = computedOverlayHost(canvas, encodings, getType, intervals)
	if (!host) return null
	const { valueAxis, categoryField } = host
	if (intervalBoxReplacesOverlay(intervals, valueAxis)) return null
	const overlay = configs[valueAxis]?.distributionOverlay
	const violin = overlay?.showDensityViolin === true
	const box = overlay?.showBoxPlot === true
	return violin || box ? { valueAxis, categoryField, violin, box } : null
}
