/** Where a chart's intervals draw, in pixels — the geometry half of the
 * interval layer (`./intervals.tsx` paints it). Pure: no React, no store.
 *
 * Every function here works in (category, measure) pixel pairs and turns
 * them into (x, y) through `categoryAxis`, so one implementation serves a
 * vertical chart (category on x, intervals running up y) and a horizontal
 * one (category on y, intervals running along x).
 *
 * A pair's From and To keep their stored order all the way to the pixels —
 * nothing here sorts them — so a dumbbell's ends and the OHLC ticks land on
 * the right variable. */

import {
	INTERVAL_THICK_STROKE_FACTOR,
	intervalBounds,
	intervalExtent,
	intervalSlotStep,
	type IntervalAxis,
	type IntervalPlan,
	type IntervalRole,
} from "../../../lib/intervals"
import {
	applyPositionScale,
	parseValue,
	type PositionScale,
} from "../../../lib/scales"
import type { FieldType } from "../../../lib/types"

type Row = Record<string, unknown>

/** The full width of a box, a bar or a pair of ticks, as a fraction of one
 *  category slot, before the measure axis's Width scale
 *  (`distributionOverlay.boxWidthScale`) — twice the computed box's
 *  half-width fraction (`step * 0.18`), so an interval box and a computed
 *  one are the same size. */
export const INTERVAL_WIDTH_FRACTION = 0.36

/** An error bar's cap, as a fraction of the half-width: the same proportion
 *  the computed box's whisker caps take (`BoxShape`). */
export const INTERVAL_CAP_FRACTION = 0.6

export type IntervalLine = { x1: number; y1: number; x2: number; y2: number }

/** One interval's two ends on the measure axis, in px, From then To. */
export type IntervalSpanPx = { from: number; to: number }

/** One row's intervals, resolved to pixels. */
export type RowIntervals = {
	/** The row's index in the rows drawn — the same `i` its point carries, so
	 *  hovering one lights the other. */
	i: number
	row: Row
	/** The category position (px) the row's intervals sit at. */
	center: number
	/** Parallel to `plan.specs`: each interval's ends, or null when the row
	 *  has no such interval (a blank or non-numeric end). */
	spans: Array<IntervalSpanPx | null>
	/** The measure position's own value (px) — a box's median line. Null
	 *  when the measure axis has no field or the cell is blank. */
	measure: number | null
}

/** Every value the rows' intervals reach (both ends of each), in row
 *  order — what a measure axis with no field of its own builds its scale
 *  and its tick budget (`maxMeaningfulTicks`) from. A plain loop: a data
 *  set can hold more rows than a call's argument list. */
export const intervalAxisValues = (
	rows: ReadonlyArray<Row>,
	plan: Pick<IntervalPlan, "specs">
): number[] => {
	const out: number[] = []
	for (const row of rows) {
		for (const spec of plan.specs) {
			const b = intervalBounds(row, spec)
			if (!b) continue
			out.push(b.from, b.to)
		}
	}
	return out
}

/** The raw values a measure axis's scale is built from, with the chart's
 *  intervals in them: the field's own values plus the intervals' lowest
 *  and highest end (`intervalExtent`) when the axis has a field; every
 *  interval end when it has none (pairs only — the intervals ARE its
 *  values). `fieldRaw` null = no field. */
export const intervalMeasureRaw = (
	fieldRaw: unknown[] | null,
	rows: ReadonlyArray<Row>,
	plan: Pick<IntervalPlan, "specs">
): unknown[] => {
	if (fieldRaw === null) return intervalAxisValues(rows, plan)
	const ext = intervalExtent(rows, plan)
	return ext ? fieldRaw.concat([ext.min, ext.max]) : fieldRaw
}

/** A (category, measure) pixel pair as an (x, y) point. */
export const intervalPoint = (
	categoryAxis: IntervalAxis,
	category: number,
	measure: number
): { x: number; y: number } =>
	categoryAxis === "x" ? { x: category, y: measure } : { x: measure, y: category }

/** A line between two (category, measure) pixel pairs. */
export const intervalLine = (
	categoryAxis: IntervalAxis,
	c1: number,
	m1: number,
	c2: number,
	m2: number
): IntervalLine => {
	const a = intervalPoint(categoryAxis, c1, m1)
	const b = intervalPoint(categoryAxis, c2, m2)
	return { x1: a.x, y1: a.y, x2: b.x, y2: b.y }
}

/** Half the width of a box, a bar or a pair of ticks (px). */
export const intervalHalfWidth = (step: number, widthScale = 1): number =>
	(step * INTERVAL_WIDTH_FRACTION * widthScale) / 2

/** How far a row's interval drawing reaches around a value a data label
 *  sits at (px), its strokes included — what a label placed against the
 *  mark clears (`lib/labelPlacement.ts`):
 *  - `across` the category axis from the mark's center: what a label beside
 *    the mark clears. The mark is the row's whole drawing, so every label
 *    beside it lines up: a box (whiskers included), a bar or the ticks reach
 *    their half-width, error bars their caps — plus half the Interval line,
 *    whose round ends and outlines draw past those — and a thick bar alone
 *    half its own stroke;
 *  - `along` the measure axis past the value: what a label inside or past an
 *    end clears — half the stroke drawn there: a cap, a box's or a bar's
 *    edge, a tick, the round end of a line (a thick bar's own, 2.5 × the
 *    line). `roles` are the roles of the intervals whose ends the label
 *    shows; the widest counts.
 *  A band has no width and no stroke; a Segment's ends are points, whose
 *  radius the caller knows.
 *
 *  `drawn` — each interval's drawn stroke width, parallel to the plan's
 *  specs (`intervalStrokeWidth`), and the specs the label shows: where the
 *  intervals' strokes differ (the Interval line's thickness varies by
 *  Intervals) each one clears its own, the role factor already in. */
export const intervalMarkReach = (
	plan: Pick<IntervalPlan, "drawAs" | "roles">,
	roles: readonly IntervalRole[],
	halfWidth: number,
	lineWidth: number,
	drawn?: { widths: readonly number[]; specs: readonly number[] }
): { across: number; along: number } => {
	if (drawn) return intervalMarkReachDrawn(plan, halfWidth, drawn)
	const half = lineWidth / 2
	const thickHalf = (lineWidth * INTERVAL_THICK_STROKE_FACTOR) / 2
	switch (plan.drawAs) {
		case "box":
		case "bars":
		case "ticks":
			return { across: halfWidth + half, along: half }
		case "errorBars":
			return {
				across: plan.roles.some((r) => r === "single" || r === "thin")
					? halfWidth * INTERVAL_CAP_FRACTION + half
					: thickHalf,
				along: roles.includes("thick") ? thickHalf : half,
			}
		default:
			return { across: 0, along: 0 }
	}
}

/** `intervalMarkReach` over each interval's own drawn width. */
const intervalMarkReachDrawn = (
	plan: Pick<IntervalPlan, "drawAs" | "roles">,
	halfWidth: number,
	drawn: { widths: readonly number[]; specs: readonly number[] }
): { across: number; along: number } => {
	const widest = (ks: readonly number[]): number => {
		let w = 0
		for (const k of ks) w = Math.max(w, drawn.widths[k] ?? 0)
		return w
	}
	const all = drawn.widths.map((_w, k) => k)
	const along = widest(drawn.specs.length > 0 ? drawn.specs : all) / 2
	switch (plan.drawAs) {
		case "box":
		case "bars":
		case "ticks":
			return { across: halfWidth + widest(all) / 2, along }
		case "errorBars": {
			const capped = all.filter((k) => plan.roles[k] === "single" || plan.roles[k] === "thin")
			return {
				across:
					capped.length > 0 ? halfWidth * INTERVAL_CAP_FRACTION + widest(capped) / 2 : widest(all) / 2,
				along,
			}
		}
		default:
			return { across: 0, along: 0 }
	}
}

/** The width of one category slot (px): a point / band scale's own step;
 *  on a continuous category axis (numbers, dates) the smallest gap between
 *  two rows' positions (`intervalSlotStep`), or `fallbackPx` with fewer
 *  than two. */
export const intervalCategoryStep = (
	scale: PositionScale,
	positionsPx: readonly number[],
	fallbackPx: number
): number => {
	const step = (scale as { step?: () => number }).step
	if (typeof step === "function") return step.call(scale)
	return intervalSlotStep(positionsPx, fallbackPx)
}

/** Each row's category position (px) on `scale`, rows with none skipped —
 *  what a continuous category axis's slot is measured from
 *  (`intervalSlotStep`). A plain loop over the rows. */
export const intervalCategoryPositions = (
	rows: ReadonlyArray<Row>,
	categoryField: string,
	scale: PositionScale,
	categoryType: FieldType
): number[] => {
	const out: number[] = []
	for (const row of rows) {
		const px = applyPositionScale(scale, row[categoryField], categoryType)
		if (px !== null && Number.isFinite(px)) out.push(px)
	}
	return out
}

/** A continuous (number or date) category axis's pixel range, pulled in at
 *  each end by the half-width of the marks that have one — a box, a bar, a
 *  pair of ticks, the error bars' caps — so the first and last category's
 *  marks stay on the plot instead of hanging over the axis labels or into
 *  the next facet panel. The slot is the one the layer draws with
 *  (`intervalCategoryStep`, with its `span / 4` fallback); the half-width is
 *  taken on the full range, so the marks — a little narrower on the
 *  pulled-in range — always fit. Null (nothing to pull in) for a point or
 *  band scale, which pads itself, and for an empty range. */
export const intervalInsetRange = (
	scale: PositionScale,
	positionsPx: readonly number[],
	widthScale: number
): [number, number] | null => {
	if (typeof (scale as { step?: unknown }).step === "function") return null
	const range = (scale as { range?: () => number[] }).range?.() ?? []
	const r0 = range[0]
	const r1 = range[1]
	if (r0 === undefined || r1 === undefined) return null
	const span = Math.abs(r1 - r0)
	if (!(span > 0)) return null
	const half = Math.min(
		intervalHalfWidth(intervalSlotStep(positionsPx, span / 4), widthScale),
		span / 4
	)
	if (!(half > 0)) return null
	const dir = r1 >= r0 ? 1 : -1
	return [r0 + dir * half, r1 - dir * half]
}

/** Each row's intervals in pixels, rows with none dropped. One row is one
 *  mark: nothing is grouped or summarized. An interval whose end is blank
 *  or not a number is left out (its slot null), as is one that falls off a
 *  scale. */
export const resolveRowIntervals = (args: {
	rows: ReadonlyArray<Row>
	plan: Pick<IntervalPlan, "specs" | "categoryField" | "measureField">
	categoryScale: PositionScale
	categoryType: FieldType
	measureScale: PositionScale
}): RowIntervals[] => {
	const { rows, plan, categoryScale, categoryType, measureScale } = args
	const toPx = (v: unknown) => applyPositionScale(measureScale, v, "quantitative")
	const out: RowIntervals[] = []
	rows.forEach((row, i) => {
		const center = applyPositionScale(categoryScale, row[plan.categoryField], categoryType)
		if (center === null || !Number.isFinite(center)) return
		let any = false
		const spans = plan.specs.map((spec): IntervalSpanPx | null => {
			const b = intervalBounds(row, spec)
			if (!b) return null
			const from = toPx(b.from)
			const to = toPx(b.to)
			if (from === null || to === null || !Number.isFinite(from) || !Number.isFinite(to))
				return null
			any = true
			return { from, to }
		})
		if (!any) return
		const measureRaw = plan.measureField ? parseValue(row[plan.measureField], "quantitative") : null
		const measure = typeof measureRaw === "number" ? toPx(measureRaw) : null
		out.push({ i, row, center, spans, measure })
	})
	return out
}

/** An error bar: the line from From to To, and a cap across each end
 *  unless it is the thick bar of a pair (`thick` has none). */
export const errorBarLines = (
	role: IntervalRole,
	categoryAxis: IntervalAxis,
	center: number,
	span: IntervalSpanPx,
	capHalf: number
): { main: IntervalLine; caps: IntervalLine[] } => {
	const main = intervalLine(categoryAxis, center, span.from, center, span.to)
	if (role === "thick" || capHalf <= 0) return { main, caps: [] }
	return {
		main,
		caps: [span.from, span.to].map((m) =>
			intervalLine(categoryAxis, center - capHalf, m, center + capHalf, m)
		),
	}
}

/** Ticks: the first interval (`openClose`) is a tick toward the start of
 *  the category axis at From and one toward its end at To — left then right
 *  on a vertical chart, up then down on a horizontal one; the second
 *  (`line`) is the line between its ends. Other roles draw nothing. */
export const tickLines = (
	role: IntervalRole,
	categoryAxis: IntervalAxis,
	center: number,
	span: IntervalSpanPx,
	tickLength: number
): IntervalLine[] => {
	if (role === "openClose")
		return [
			intervalLine(categoryAxis, center - tickLength, span.from, center, span.from),
			intervalLine(categoryAxis, center, span.to, center + tickLength, span.to),
		]
	if (role === "line") return [intervalLine(categoryAxis, center, span.from, center, span.to)]
	return []
}

/** A bar or box body spanning the interval, `halfWidth` either side of the
 *  category position. */
export const intervalRect = (
	categoryAxis: IntervalAxis,
	center: number,
	span: IntervalSpanPx,
	halfWidth: number
): { x: number; y: number; width: number; height: number } => {
	const lo = span.from < span.to ? span.from : span.to
	const len = Math.abs(span.to - span.from)
	return categoryAxis === "x"
		? { x: center - halfWidth, y: lo, width: halfWidth * 2, height: len }
		: { x: lo, y: center - halfWidth, width: len, height: halfWidth * 2 }
}

/** One band per series: the rows grouped by the series (Connection)
 *  value, blanks dropped, in first-seen order, each group's rows ordered by
 *  category position (stable, so ties keep data order). */
export const bandSeries = (
	items: readonly RowIntervals[],
	seriesField: string
): Array<{ key: string; items: RowIntervals[] }> => {
	const groups = new Map<string, RowIntervals[]>()
	for (const it of items) {
		const raw = it.row[seriesField]
		if (raw === undefined || raw === null) continue
		const key = String(raw)
		if (key === "") continue
		const list = groups.get(key)
		if (list) list.push(it)
		else groups.set(key, [it])
	}
	const out: Array<{ key: string; items: RowIntervals[] }> = []
	for (const [key, list] of groups) {
		const sorted = list
			.map((it, k) => ({ it, k }))
			.sort((a, b) => a.it.center - b.it.center || a.k - b.k)
			.map(({ it }) => it)
		out.push({ key, items: sorted })
	}
	return out
}

/** The SVG `points` of one interval's band along a series: forward along
 *  every From, back along every To. Rows without that interval are skipped
 *  (the band joins its neighbors, as the line does). Null with fewer than
 *  two rows — no band to shade. */
export const bandPolygonPoints = (
	categoryAxis: IntervalAxis,
	items: readonly RowIntervals[],
	specIndex: number
): string | null => {
	const forward: string[] = []
	const back: string[] = []
	for (const it of items) {
		const span = it.spans[specIndex]
		if (!span) continue
		const a = intervalPoint(categoryAxis, it.center, span.from)
		const b = intervalPoint(categoryAxis, it.center, span.to)
		forward.push(`${a.x},${a.y}`)
		back.push(`${b.x},${b.y}`)
	}
	if (forward.length < 2) return null
	back.reverse()
	return forward.concat(back).join(" ")
}

/** The row in `items` whose category position is nearest `categoryPx` —
 *  what a band's hover reports. First row when the pointer can't be placed. */
export const nearestByCategory = (
	items: readonly RowIntervals[],
	categoryPx: number | null
): RowIntervals | null => {
	if (items.length === 0) return null
	if (categoryPx === null) return items[0] ?? null
	let best = items[0] ?? null
	let bestD = Number.POSITIVE_INFINITY
	for (const it of items) {
		const d = Math.abs(it.center - categoryPx)
		if (d < bestD) {
			bestD = d
			best = it
		}
	}
	return best
}

/** The order the intervals paint in: last first, so the first interval —
 *  the inner band, the thick bar, the box — lands on top. */
export const paintOrder = (count: number): number[] => {
	const out: number[] = []
	for (let k = count - 1; k >= 0; k--) out.push(k)
	return out
}
