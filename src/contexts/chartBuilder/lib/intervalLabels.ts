/** Data labels on a chart's intervals (`lib/intervals`).
 *
 * An interval label is an ORDINARY data label — its Value, Which labels,
 * Align, Adjust position, rules, style and formats are the ones every label
 * has. Only where it sits is new:
 *  - a label that shows a PLOTTED interval value — a drawn pair's From or To
 *    variable, or one of the ± interval's computed bounds — sits at that
 *    value on the measure axis, in each row (`intervalLabelAnchor`); a label
 *    showing several of them is placed against the span from the lowest to
 *    the highest value it shows, like a bar (`intervalLabelRun`);
 *  - a label that shows the measure (alone or among other variables), or
 *    nothing plotted, stays on the point: the Data Labels measure-axis row,
 *    which untouched is the chart's measure. With nothing on the measure axis
 *    (`x + interval`) such a label has no position and draws nothing, as an
 *    ordinary label with no Y draws nothing;
 *  - a label shows the value it was asked to show: one at an end draws in
 *    every row where that end has a value, its interval drawn there or not
 *    (a blank other end skips the mark, not the label — the label is then
 *    placed as against a mark of no extent at its value); one showing only
 *    variables of intervals that draw nothing anywhere draws nowhere —
 *    never on the point instead;
 *  - the measure-axis row moves every label only when it names a field
 *    OTHER than the chart's measure (`intervalMeasureRowOverride`). Being set
 *    or unset decides nothing: the render path resolves an unset row to the
 *    chart's field and a settings patch stores it, so a panel-made and a
 *    program-made chart read alike.
 * The bar Placement pair then places the label against its mark
 * (`lib/labelPlacement.ts`): on its value, inside or past its own end — the
 * end that points away from the other end of its own interval, decided per
 * row — or beside the mark.
 *
 * The single ± variable's two bounds have no column, so they are offered as
 * derived label values the way Bar total is (`lib/barTotalLabel.ts`), NAMED
 * FROM THE DATA: "<measure> low" and "<measure> high" ("score low", "score
 * high") — the same names the tooltip rows use (`intervalTooltipFields`). The
 * name is the dropdown entry, the `{score low}` token and the key in every
 * per-label map; a data set column of that exact name wins and the computed
 * value isn't offered. A rename of the measure renames them everywhere they
 * are stored (`lib/renameField.ts`). They print in the measure's label format
 * unless given their own (`withIntervalBoundFormats`).
 *
 * Pure: no store, no React. */

import type { DataLabelsConfig } from "./channelConfig"
import {
	intervalBoundName,
	intervalBounds,
	intervalBoundsForDisplay,
	type IntervalAxis,
	type IntervalPlan,
	type IntervalSpec,
} from "./intervals"
import { parseNumericCell } from "./scales"
import type { DataLabelsEncodings } from "./types"

export { INTERVAL_BOUND_WORD, intervalBoundName } from "./intervals"

type Row = Readonly<Record<string, unknown>>

/** The ± interval's bounds as label values: their names, each null when a
 *  data set column already carries that name (the column wins; the computed
 *  value isn't offered). */
export type IntervalBoundNames = {
	/** The measure the bounds sit around (the ± spec's `around`). */
	measure: string
	low: string | null
	high: string | null
}

/** The bounds' names for the chart's ± interval, or null when its intervals
 *  are pairs (their ends are columns already) or none draw. */
export const intervalBoundNames = (
	plan: Pick<IntervalPlan, "specs"> | null | undefined,
	datasetFieldNames: readonly string[]
): IntervalBoundNames | null => {
	const spec = plan?.specs[0]
	if (!spec || spec.kind !== "plusMinus") return null
	const free = (name: string): string | null =>
		datasetFieldNames.includes(name) ? null : name
	return {
		measure: spec.around,
		low: free(intervalBoundName(spec.around, "low")),
		high: free(intervalBoundName(spec.around, "high")),
	}
}

/** The bounds offered as label values, low then high. */
export const intervalBoundOptions = (names: IntervalBoundNames | null): string[] =>
	names ? [names.low, names.high].filter((n): n is string => n !== null) : []

/** Does any of `fields` name a computed bound? */
export const usesIntervalBounds = (
	names: IntervalBoundNames | null,
	fields: readonly (string | null | undefined)[]
): boolean => {
	const offered = intervalBoundOptions(names)
	return offered.length > 0 && fields.some((f) => f != null && offered.includes(f))
}

/** Rows extended with the ± bounds under their names, for the code that
 *  composes labels from ROWS (the label layer, the margin reserve): a row
 *  whose interval has a blank end gets neither. Each bound is at the
 *  precision its inputs carry (`intervalBoundsForDisplay`), so it prints
 *  like the measure. The input rows are left untouched; the same array
 *  comes back when there is nothing to add. A plain loop over the rows. */
export const withIntervalBounds = <R extends Row>(
	rows: ReadonlyArray<R>,
	plan: Pick<IntervalPlan, "specs">,
	names: IntervalBoundNames | null
): ReadonlyArray<R> => {
	const spec = plan.specs[0]
	if (!names || !spec || spec.kind !== "plusMinus" || (!names.low && !names.high)) return rows
	const out: R[] = []
	for (const row of rows) {
		const b = intervalBoundsForDisplay(row, spec)
		if (!b) {
			out.push(row)
			continue
		}
		const next: Record<string, unknown> = { ...row }
		if (names.low) next[names.low] = b.from
		if (names.high) next[names.high] = b.to
		out.push(next as R)
	}
	return out
}

/** The measure's label format for every bound with none of its own — a read
 *  -time fold, never written back (the Label format box still reads Auto, as
 *  for the dollar / percent hints). Same object when nothing applies. */
export const withIntervalBoundFormats = <T extends Pick<Partial<DataLabelsConfig>, "fieldFormats">>(
	cfg: T,
	names: IntervalBoundNames | null
): T => {
	const measureFormat = names ? cfg.fieldFormats?.[names.measure] : undefined
	if (!names || !measureFormat) return cfg
	let formats = cfg.fieldFormats
	for (const name of intervalBoundOptions(names)) {
		if (formats?.[name]) continue
		formats = { ...formats, [name]: measureFormat }
	}
	return formats === cfg.fieldFormats ? cfg : { ...cfg, fieldFormats: formats }
}

/** One plotted interval value: the interval it belongs to (its index in
 *  `plan.specs`) and which of its two ends it is. */
export type IntervalEnd = { field: string; specIndex: number; side: "from" | "to" }

/** Every value the chart draws an interval end at, by the name a label shows
 *  it under: each drawn pair's From and To variables (a pair drawn by
 *  nothing — a Box's or the Ticks' third — has no ends; a variable in two
 *  pairs is the first one's), and the ± interval's bounds under their names
 *  (`intervalBoundNames`). */
export const intervalPlottedEnds = (
	plan: Pick<IntervalPlan, "specs" | "roles">,
	names: IntervalBoundNames | null
): Map<string, IntervalEnd> => {
	const out = new Map<string, IntervalEnd>()
	const add = (field: string | null, specIndex: number, side: "from" | "to") => {
		if (field && !out.has(field)) out.set(field, { field, specIndex, side })
	}
	plan.specs.forEach((spec, specIndex) => {
		if (plan.roles[specIndex] === "unused") return
		if (spec.kind === "pair") {
			add(spec.from, specIndex, "from")
			add(spec.to, specIndex, "to")
		} else {
			add(names?.low ?? null, specIndex, "from")
			add(names?.high ?? null, specIndex, "to")
		}
	})
	return out
}

/** Where one label sits, by the variables it shows (template order):
 *  - `ends`: at the plotted interval values it shows;
 *  - `point`: on the point — it shows the measure, or nothing the Interval
 *    row names;
 *  - `none`: nowhere — it shows only variables of intervals that draw
 *    nothing (a pair with a side missing or no longer quantitative, a Box's
 *    or the Ticks' unused third). A label is for a mark, and that mark isn't
 *    there; it never falls back onto the point (a box's median). */
export type IntervalLabelAnchor =
	| { kind: "ends"; ends: IntervalEnd[] }
	| { kind: "point" }
	| { kind: "none" }

export const intervalLabelAnchor = (
	fields: readonly string[],
	plan: Pick<IntervalPlan, "measureField" | "pairFields">,
	plotted: ReadonlyMap<string, IntervalEnd>
): IntervalLabelAnchor => {
	if (plan.measureField !== null && fields.includes(plan.measureField)) return { kind: "point" }
	const ends: IntervalEnd[] = []
	for (const f of fields) {
		const end = plotted.get(f)
		if (end) ends.push(end)
	}
	if (ends.length > 0) return { kind: "ends", ends }
	return fields.some((f) => plan.pairFields.includes(f)) ? { kind: "none" } : { kind: "point" }
}

/** One end's value in a row, the value at the other end of its own interval
 *  (null when that one is blank or not a number), and whether the row DRAWS
 *  that interval — both its ends numbers. Null when the end's own value is
 *  blank or not a number; a ± bound is computed from the measure and the ±
 *  variable, so it has a value exactly when its interval draws. A label at
 *  an end shows that end's value, so a lone end still has one: only its
 *  mark is missing. */
const endValues = (
	row: Row,
	spec: IntervalSpec,
	side: "from" | "to"
): { own: number; other: number | null; drawn: boolean } | null => {
	if (spec.kind === "plusMinus") {
		const b = intervalBounds(row, spec)
		if (!b) return null
		return side === "from"
			? { own: b.from, other: b.to, drawn: true }
			: { own: b.to, other: b.from, drawn: true }
	}
	const own = parseNumericCell(row[side === "from" ? spec.from : spec.to])
	if (own === null) return null
	const other = parseNumericCell(row[side === "from" ? spec.to : spec.from])
	return { own, other, drawn: other !== null }
}

/** A label's run along the measure axis in one row, in VALUE space: from its
 *  base to its end, and which way "past the end" points (+1 toward larger
 *  values). At one end the run is that value alone, pointing AWAY from the
 *  other end of its own interval in this row — so a dumbbell that rises in
 *  one row and falls in the next puts each label outside its own end — and,
 *  when the two ends meet or the other is blank, From down and To up (the
 *  side that end takes when the two are level). At several ends it runs from
 *  the lowest value shown to the highest, pointing up, as a bar does. Ends
 *  blank in this row are skipped; null when none is left (the label draws
 *  nothing there — it never falls back to the point).
 *
 *  `drawn` lists the ends shown whose interval this row DRAWS — what the
 *  label is placed against (`markReach`). Empty when the row skips every
 *  one (an end blank): the label still sits at its value, placed as against
 *  a mark of no extent there, as a label is placed against any mark. */
export type IntervalLabelRun = {
	start: number
	end: number
	outward: 1 | -1
	drawn: IntervalEnd[]
}

export const intervalLabelRun = (
	row: Row,
	plan: Pick<IntervalPlan, "specs">,
	ends: readonly IntervalEnd[]
): IntervalLabelRun | null => {
	if (ends.length === 1) {
		const end = ends[0] as IntervalEnd
		const spec = plan.specs[end.specIndex]
		const v = spec ? endValues(row, spec, end.side) : null
		if (!v) return null
		const outward: 1 | -1 =
			v.other === null || v.other === v.own
				? end.side === "from"
					? -1
					: 1
				: v.own > v.other
					? 1
					: -1
		return { start: v.own, end: v.own, outward, drawn: v.drawn ? [end] : [] }
	}
	let lo = Number.POSITIVE_INFINITY
	let hi = Number.NEGATIVE_INFINITY
	const drawn: IntervalEnd[] = []
	for (const end of ends) {
		const spec = plan.specs[end.specIndex]
		const v = spec ? endValues(row, spec, end.side) : null
		if (!v) continue
		if (v.drawn) drawn.push(end)
		if (v.own < lo) lo = v.own
		if (v.own > hi) hi = v.own
	}
	return lo <= hi ? { start: lo, end: hi, outward: 1, drawn } : null
}

/** The field the Data Labels measure-axis row moves EVERY label to, or null
 *  when it leaves each label at its own value: a field other than the
 *  chart's measure (`plan.measureField`). Untouched — unset, or the chart's
 *  measure inherited or stored — it overrides nothing. */
export const intervalMeasureRowOverride = (
	rowField: string | null | undefined,
	plan: Pick<IntervalPlan, "measureField">
): string | null => (rowField && rowField !== plan.measureField ? rowField : null)

/** Is the Data Labels measure-axis row untouched (the panel shows it as "Its
 *  own value")? Not when it names another field, and not after "— none —". */
export const intervalMeasureRowUntouched = (
	slot: { field: string | null; none?: boolean } | undefined,
	plan: Pick<IntervalPlan, "measureField">
): boolean => slot?.none !== true && intervalMeasureRowOverride(slot?.field, plan) === null

/** The labels' position gate on an interval chart: the category row mapped,
 *  and the measure-axis row either naming a field or untouched — with
 *  nothing on the chart's measure axis, an untouched row still lets the
 *  labels at interval values draw. "— none —" there hides every label, as
 *  it does on any chart. */
export const intervalLabelsPositioned = (
	plan: Pick<IntervalPlan, "axis" | "categoryAxis">,
	labels: Partial<Pick<DataLabelsEncodings, IntervalAxis>>
): boolean =>
	!!labels[plan.categoryAxis]?.field &&
	(!!labels[plan.axis]?.field || labels[plan.axis]?.none !== true)

/** The labels (by the variables each shows) that have no position on a chart
 *  with nothing on its measure axis: those at no plotted value, while the
 *  measure-axis row names nothing. What the panel's note under that row
 *  speaks for. */
export const intervalLabelsWithoutPosition = (
	labels: ReadonlyArray<readonly string[]>,
	plan: Pick<IntervalPlan, "measureField" | "specs" | "roles" | "pairFields">,
	names: IntervalBoundNames | null,
	measureRowField: string | null | undefined
): boolean => {
	if (plan.measureField !== null || measureRowField) return false
	const plotted = intervalPlottedEnds(plan, names)
	return labels.some((fields) => intervalLabelAnchor(fields, plan, plotted).kind !== "ends")
}
