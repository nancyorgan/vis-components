// A pie makes room for its own data labels (LAYOUT.md §2b).
//
// A pie is drawn at a fixed share of its panel, and a label outside it — the
// default 100 % distance with text hanging outward, or anything further out
// — used to run off the panel and be cut at the canvas edge. The pie now
// asks the labels how much room they need and shrinks until they fit, the
// same rule as everything else around a plot: the plot gives way, down to
// nothing.
//
// A label's anchor rides the pie: it sits at a fixed multiple of the radius
// from the pie's center. Its text does not scale — the same pixels hang off
// the anchor at any radius. So each label edge is a straight line in the
// radius, and the largest radius that keeps every edge inside the panel is
// solved directly.

/** One drawn label: the point it hangs from and the box its text (and text
 *  background) covers, in the same pixel space. `index` is the label's
 *  anchor in the list the renderer handed the layer. */
export type LabelExtent = {
	index: number
	anchorX: number
	anchorY: number
	minX: number
	maxX: number
	minY: number
	maxY: number
}

/** Breathing room kept between a label and the panel edge. */
export const PIE_LABEL_EDGE_PAD_PX = 4

/** The share (0–1] of `probeRadius` at which every label stays inside
 *  `bounds`. `labels` were laid out with the pie at `probeRadius`; `center`
 *  is the pie each belongs to. 1 when they already fit. An edge the label
 *  crosses on the side it is NOT moving toward (text hanging back across
 *  the pie, wider than the room there) is left alone: shrinking the pie
 *  cannot bring it in. */
export const pieLabelFitRatio = ({
	probeRadius,
	bounds,
	labels,
	pad = PIE_LABEL_EDGE_PAD_PX,
}: {
	probeRadius: number
	bounds: { x0: number; y0: number; x1: number; y1: number }
	labels: ReadonlyArray<{
		center: { cx: number; cy: number }
		extent: LabelExtent
	}>
	pad?: number
}): number => {
	if (!(probeRadius > 0)) return 1
	let radius = probeRadius
	// One axis of one label: the anchor is at `c + k·r`, the text reaches
	// from `lo` to `hi` past the anchor, and must stay within [min, max].
	const hold = (
		c: number,
		k: number,
		lo: number,
		hi: number,
		min: number,
		max: number
	) => {
		if (k > 1e-6) radius = Math.min(radius, (max - c - hi) / k)
		else if (k < -1e-6) radius = Math.min(radius, (c + lo - min) / -k)
	}
	for (const { center, extent: e } of labels) {
		hold(
			center.cx,
			(e.anchorX - center.cx) / probeRadius,
			e.minX - e.anchorX,
			e.maxX - e.anchorX,
			bounds.x0 + pad,
			bounds.x1 - pad
		)
		hold(
			center.cy,
			(e.anchorY - center.cy) / probeRadius,
			e.minY - e.anchorY,
			e.maxY - e.anchorY,
			bounds.y0 + pad,
			bounds.y1 - pad
		)
	}
	return Math.max(0, Math.min(1, radius / probeRadius))
}
