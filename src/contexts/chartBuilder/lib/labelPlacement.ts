/** Where a data label sits against a mark that runs along the measure axis,
 * and which edge of the label block meets that point: the Placement pair of
 * the Data Labels panel (`DataLabelsConfig.barLabelPosition` /
 * `barLabelSide`, per label `fieldBarPlacements`).
 *
 * ONE implementation for every mark the pair places against: a bar's slice
 * (`buildBarAnchors`) and an interval's end or span (`lib/intervalLabels.ts`,
 * read by the label layer on point and line charts), so a label "Outside the
 * end" or "Right of the mark" sits the same way on both.
 *
 *  - Along the MEASURE axis (`measurePoint`): the run's middle, just inside
 *    its base or its end, or just past its end — each a pad off the mark's
 *    DRAWN edge: the value plus the mark's reach past it (`MeasureRun.reach`
 *    — a stroke's half-width, a dot's radius), so a thick cap or a large dot
 *    never eats the gap.
 *  - Across the CATEGORY axis (`categoryPoint`): the mark's center, or just
 *    past its leading / trailing edge plus the pad (the span the caller
 *    passes is the mark as drawn, stroke included), so the Adjust-position
 *    nudges measure from the edge and a label beside a mark keeps its
 *    distance however wide the mark draws.
 *  - The hang (`labelHang`): a label beside the mark hangs away from it, a
 *    label past the end hangs clear of the end, and one inside an end or the
 *    base hangs into the mark — the block's near edge, not its middle, sits
 *    on the point — so inside and past an end clear it by the same pad.
 *    The layer realizes the hang on the label's INK (or its text
 *    background), the same on every side (`alignBoxToAnchorEdge`), so a
 *    label below a mark clears it by exactly the pad a label above it does.
 *
 * Pure: pixels in, pixels out. */

import type { DataLabelsConfig } from "./channelConfig"
import type { LabelVAlign } from "./dataLabelsLayout"

/** Where a label sits along the measure axis. */
export type LabelMeasurePlacement = NonNullable<DataLabelsConfig["barLabelPosition"]>

/** Which side of the mark a label sits on, across the category axis. */
export type LabelSidePlacement = NonNullable<DataLabelsConfig["barLabelSide"]>

/** The edges of the label block a placement fixes. `hAlign` is the text
 *  alignment ("left" starts the text at the point), `vAlign` the block edge
 *  on the point ("top" hangs the block down from it). Absent = the user's
 *  Align, and the block centered on the point. */
export type LabelHang = {
	hAlign?: "left" | "right"
	vAlign?: LabelVAlign
}

/** A mark's run along the measure axis, in px: from its base to its end,
 *  and which way "past the end" points (+1 = toward larger px). A bar runs
 *  from its baseline to its tip (`measureRunDirection`); a single value has
 *  start = end and a direction given by the caller. `reach` is how far the
 *  mark is DRAWN past its values (px): half a stroke's width (a cap, a bar's
 *  outline, a box's edge), a dot's radius; the pad is measured from there.
 *  Absent = 0. */
export type MeasureRun = {
	startPx: number
	endPx: number
	direction: 1 | -1
	reach?: number
}

/** The way a run from `startPx` to `endPx` points: toward larger px when it
 *  grows that way or not at all (a zero-length bar), else smaller. */
export const measureRunDirection = (startPx: number, endPx: number): 1 | -1 =>
	endPx >= startPx ? 1 : -1

/** The measure-axis point for a placement: the run's middle ("center"), a
 *  pad inside its base or its end, or a pad past its end — each pad taken
 *  from the mark's drawn edge (`MeasureRun.reach`). */
export const measurePoint = (
	run: MeasureRun,
	position: LabelMeasurePlacement,
	pad: number
): number => {
	if (position === "center") return (run.startPx + run.endPx) / 2
	const off = pad + (run.reach ?? 0)
	if (position === "inside-base") return run.startPx + run.direction * off
	if (position === "inside-end") return run.endPx - run.direction * off
	return run.endPx + run.direction * off
}

/** The category-axis point for a side: the mark's center, or a pad past its
 *  leading ("before": left / above) or trailing ("after": right / below)
 *  edge. `span` is the mark's extent across the category axis as drawn
 *  (its stroke included), in px, `startPx` ≤ `endPx`. */
export const categoryPoint = (
	span: { startPx: number; endPx: number },
	side: LabelSidePlacement,
	pad: number
): number =>
	side === "before"
		? span.startPx - pad
		: side === "after"
			? span.endPx + pad
			: (span.startPx + span.endPx) / 2

/** Which way, along the run, a placement hangs the label from its point:
 *  +1 toward larger px, -1 toward smaller, 0 centered on it. Past the end
 *  the block hangs the way the run points (out of the mark); inside the
 *  end it hangs back into the mark, and inside the base forward into it —
 *  so the block's NEAR edge, not its middle, sits the pad inside the
 *  mark's drawn edge, as past the end it sits the pad outside it. */
const measureHangDirection = (direction: 1 | -1, position: LabelMeasurePlacement): 1 | -1 | 0 =>
	position === "outside-end" || position === "inside-base"
		? direction
		: position === "inside-end"
			? direction > 0
				? -1
				: 1
			: 0

/** The block edges a placement fixes (see `LabelHang`), for a chart whose
 *  measure runs along `measureAxis`:
 *  - beside the mark, the label hangs away from it — on a vertical chart
 *    the text alignment (right of the mark starts the text at the point),
 *    on a horizontal one the block's vertical edge (below the mark hangs
 *    the block down from it);
 *  - past the end, the label hangs clear of the end the way the run points
 *    — on a vertical chart the block's vertical edge (above an end that
 *    points up, the block's bottom sits on the point), on a horizontal one
 *    the text alignment (right of an end that points right, the text
 *    starts at the point);
 *  - inside the end or the base, the label hangs into the mark, so its
 *    near edge clears that edge by the pad exactly as one past the end
 *    does (`measureHangDirection`): under an end that points up the
 *    block's top sits on the point; left of an end that points right the
 *    text ends there.
 *  The two never fix the same edge. */
export const labelHang = (
	measureAxis: "x" | "y",
	run: Pick<MeasureRun, "direction">,
	position: LabelMeasurePlacement,
	side: LabelSidePlacement
): LabelHang => {
	const out: LabelHang = {}
	if (side !== "center") {
		if (measureAxis === "y") out.hAlign = side === "after" ? "left" : "right"
		else out.vAlign = side === "after" ? "top" : "bottom"
	}
	const hang = measureHangDirection(run.direction, position)
	if (hang !== 0) {
		if (measureAxis === "y") out.vAlign = hang > 0 ? "top" : "bottom"
		else out.hAlign = hang > 0 ? "left" : "right"
	}
	return out
}

/** A label's point and hang against a mark: its measure-axis run and its
 *  category-axis span, placed by the pair. */
export const placeLabel = (args: {
	/** The axis the marks' values run along: "y" on a vertical chart. */
	measureAxis: "x" | "y"
	run: MeasureRun
	/** The mark's extent across the category axis as drawn (stroke
	 *  included), `startPx` ≤ `endPx`. */
	span: { startPx: number; endPx: number }
	position: LabelMeasurePlacement
	side: LabelSidePlacement
	pad: number
}): { cx: number; cy: number } & LabelHang => {
	const { measureAxis, run, span, position, side, pad } = args
	const m = measurePoint(run, position, pad)
	const c = categoryPoint(span, side, pad)
	return {
		cx: measureAxis === "y" ? c : m,
		cy: measureAxis === "y" ? m : c,
		...labelHang(measureAxis, run, position, side),
	}
}

/** Does a placement force the label's text alignment, so the Align control
 *  has nothing left to set? Beside the mark on a vertical chart, and inside
 *  or past an end on a horizontal one (`labelHang`). */
export const placementLocksAlignment = (
	measureAxis: "x" | "y",
	position: LabelMeasurePlacement,
	side: LabelSidePlacement
): boolean => (measureAxis === "y" ? side !== "center" : position !== "center")
