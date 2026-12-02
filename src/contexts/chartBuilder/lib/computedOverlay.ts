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
 * switches the overlay on. With both on, both draw, each styled by its own
 * parts. Pure: no store, no React. */

import type { ChannelConfigs } from "./channelConfig"
import type { ChartModeCanvasTraits, FieldTypeLookup } from "./chartModes/types"
import type { Encodings } from "./types"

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

/** The computed violin / box overlay the chart draws, or null when it draws
 * none (see the module comment). Without field types nothing can be told,
 * and nothing draws without a data set: null. `intervalsDraw` — the chart's
 * intervals draw (`resolveIntervalPlan` is non-null). */
export const resolveComputedOverlay = (
	canvas: Pick<ChartModeCanvasTraits, "statOverlays">,
	encodings: Pick<Encodings, "x" | "y">,
	configs: Pick<ChannelConfigs, "x" | "y">,
	getType: FieldTypeLookup | undefined,
	intervalsDraw: boolean
): ComputedOverlay | null => {
	if (!canvas.statOverlays || !getType) return null
	const x = encodings.x?.field ?? null
	const y = encodings.y?.field ?? null
	let valueAxis: "x" | "y"
	let categoryField: string | null
	if (x && y) {
		const tx = getType(x)
		const ty = getType(y)
		if (categoryLike(tx) && ty === "quantitative") {
			valueAxis = "y"
			categoryField = x
		} else if (categoryLike(ty) && tx === "quantitative") {
			valueAxis = "x"
			categoryField = y
		} else return null
	} else if (intervalsDraw) {
		return null
	} else if (x && getType(x) === "quantitative") {
		valueAxis = "x"
		categoryField = null
	} else if (y && getType(y) === "quantitative") {
		valueAxis = "y"
		categoryField = null
	} else return null
	const overlay = configs[valueAxis]?.distributionOverlay
	const violin = overlay?.showDensityViolin === true
	const box = overlay?.showBoxPlot === true
	return violin || box ? { valueAxis, categoryField, violin, box } : null
}
