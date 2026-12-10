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
 *  Not yet here: the shelf (a field dragged onto Shape on an area chart is
 *  left as it is), and a label's color inside one bar.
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
