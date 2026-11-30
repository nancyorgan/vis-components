/**
 * Where a tip bubble sits beside its anchor (`layoutBubble`), and where
 * the Info tips "?" markers sit on theirs (`layoutMarkers`). Pure
 * geometry.
 */
import type { TipPlacement } from "./tips"

/** The pointer: how far it reaches out from the bubble, and its base. */
export const ARROW_LEN = 14
export const ARROW_BASE = 16
/** Space between the pointer's tip and the target. The highlight ring
 *  reaches 4px out (2px offset + 2px ring), so this leaves ~4px clear. */
const TIP_CLEARANCE = 8
const GAP = ARROW_LEN + TIP_CLEARANCE // anchor ↔ bubble
const MARGIN = 8 // bubble ↔ viewport edge
/** Corner radius of the bubble's outline. */
export const RADIUS = 20
/** Keep the pointer on the straight part of an edge, clear of the corners. */
const ARROW_INSET = RADIUS + ARROW_BASE / 2 + 2

export type Rect = { top: number; left: number; width: number; height: number }

export type BubbleLayout = {
	placement: TipPlacement
	top: number
	left: number
	/** Where the pointer leaves the bubble: its offset along the edge
	 *  that faces the anchor. */
	arrow: number
	/** Where the pointer's tip lands, on the same axis as `arrow` (equal
	 *  to it: the pointer goes straight out). */
	tip: number
	/** How far the pointer reaches out from that edge. */
	reach: number
}

const OPPOSITE: Record<TipPlacement, TipPlacement> = {
	top: "bottom",
	bottom: "top",
	left: "right",
	right: "left",
}

/** The sides to try: the preferred one, its opposite, then the rest. */
const sideOrder = (preferred: TipPlacement): TipPlacement[] => [
	preferred,
	OPPOSITE[preferred],
	...(["bottom", "right", "top", "left"] as const).filter(
		(p) => p !== preferred && p !== OPPOSITE[preferred]
	),
]

const clamp = (v: number, lo: number, hi: number) =>
	Math.max(lo, Math.min(hi, v))

const vertical = (p: TipPlacement) => p === "top" || p === "bottom"

/** Place a w×h bubble beside `a`: the preferred side if it fits, else the
 *  opposite side, else whichever side has the most room. Centered on the
 *  anchor, kept inside the window, pointer straight out. */
export const layoutBubble = (
	a: Rect,
	w: number,
	h: number,
	preferred: TipPlacement,
	vw: number,
	vh: number
): BubbleLayout => {
	const room: Record<TipPlacement, number> = {
		top: a.top - GAP - MARGIN,
		bottom: vh - (a.top + a.height) - GAP - MARGIN,
		left: a.left - GAP - MARGIN,
		right: vw - (a.left + a.width) - GAP - MARGIN,
	}
	const need = (p: TipPlacement) => (vertical(p) ? h : w)
	const order = sideOrder(preferred)
	const placement =
		order.find((p) => room[p] >= need(p)) ??
		order.reduce((best, p) => (room[p] > room[best] ? p : best))
	const cx = a.left + a.width / 2
	const cy = a.top + a.height / 2
	if (vertical(placement)) {
		const left = clamp(cx - w / 2, MARGIN, Math.max(MARGIN, vw - w - MARGIN))
		const top =
			placement === "bottom" ? a.top + a.height + GAP : a.top - GAP - h
		const arrow = clamp(cx - left, ARROW_INSET, w - ARROW_INSET)
		return {
			placement,
			top: clamp(top, MARGIN, Math.max(MARGIN, vh - h - MARGIN)),
			left,
			arrow,
			tip: arrow,
			reach: ARROW_LEN,
		}
	}
	const top = clamp(cy - h / 2, MARGIN, Math.max(MARGIN, vh - h - MARGIN))
	const left = placement === "right" ? a.left + a.width + GAP : a.left - GAP - w
	const arrow = clamp(cy - top, ARROW_INSET, h - ARROW_INSET)
	return {
		placement,
		top,
		left: clamp(left, MARGIN, Math.max(MARGIN, vw - w - MARGIN)),
		arrow,
		tip: arrow,
		reach: ARROW_LEN,
	}
}

// ── The Info tips markers ─────────────────────────────────────────────

/** The "?" marker's diameter. */
export const MARKER_SIZE = 20
/** How far the marker dips into its anchor; the rest sits above (or
 *  below) it, so a short control's text stays readable. */
const MARKER_OVERLAP = 6
/** Marker ↔ window edge. */
const MARKER_MARGIN = 2

export type MarkerItem = {
	anchor: Rect
	/** The marker's top edge never goes above this (the header's bottom,
	 *  for a control that has scrolled partly under it). */
	minTop: number
	/** A hand placement (markerOffsets.json): px from the default spot,
	 *  or from the same spot on the anchor's left corner. */
	offset?: { dx: number; dy: number; from?: "left" }
}

/** The default spot, before the window keeps it in: the anchor's
 *  top-right corner. Hand placements are measured from here, or (`from:
 *  "left"`) from the same spot on the top-left corner, so a marker put
 *  near the left end of a control that stretches with the window stays
 *  there. */
export const markerBase = (a: Rect, from?: "left"): { top: number; left: number } => ({
	top: a.top - MARKER_SIZE + MARKER_OVERLAP,
	left: (from === "left" ? a.left : a.left + a.width) - MARKER_SIZE / 2,
})

/** A marker put at `spot`, as a hand placement measured from whichever
 *  side of the anchor it's nearer to. */
export const markerOffsetFor = (
	a: Rect,
	spot: { top: number; left: number }
): { dx: number; dy: number; from?: "left" } => {
	const center = spot.left + MARKER_SIZE / 2
	const from = center - a.left < a.left + a.width - center ? ("left" as const) : undefined
	const base = markerBase(a, from)
	const dx = Math.round(spot.left - base.left)
	const dy = Math.round(spot.top - base.top)
	return from ? { dx, dy, from } : { dx, dy }
}

/**
 * Where each tip's "?" marker sits (its top-left corner): on a corner of
 * its anchor, like a badge (straddling the side edge, mostly outside the
 * top or bottom one), and kept inside the window. The
 * top-right corner unless a marker placed earlier is already there; then
 * top-left, bottom-right, bottom-left. A hand-placed marker (`offset`)
 * sits exactly where it was put, only kept inside the window. Returns
 * spots in the order of `items`.
 */
export const layoutMarkers = (
	items: readonly MarkerItem[],
	vw: number,
	vh: number
): { top: number; left: number }[] => {
	const placed: { top: number; left: number }[] = []
	const clear = (c: { top: number; left: number }) =>
		placed.every(
			(o) =>
				Math.abs(o.left - c.left) >= MARKER_SIZE ||
				Math.abs(o.top - c.top) >= MARKER_SIZE
		)
	for (const { anchor: a, minTop, offset } of items) {
		const half = MARKER_SIZE / 2
		const lo = Math.max(MARKER_MARGIN, minTop)
		if (offset) {
			const base = markerBase(a, offset.from)
			placed.push({
				top: clamp(
					base.top + offset.dy,
					lo,
					Math.max(lo, vh - MARKER_SIZE - MARKER_MARGIN)
				),
				left: clamp(
					base.left + offset.dx,
					MARKER_MARGIN,
					Math.max(MARKER_MARGIN, vw - MARKER_SIZE - MARKER_MARGIN)
				),
			})
			continue
		}
		const spot = (right: boolean, bottom: boolean) => ({
			top: clamp(
				bottom
					? a.top + a.height - MARKER_OVERLAP
					: a.top - MARKER_SIZE + MARKER_OVERLAP,
				lo,
				Math.max(lo, vh - MARKER_SIZE - MARKER_MARGIN)
			),
			left: clamp(
				(right ? a.left + a.width : a.left) - half,
				MARKER_MARGIN,
				Math.max(MARKER_MARGIN, vw - MARKER_SIZE - MARKER_MARGIN)
			),
		})
		const corners = [spot(true, false), spot(false, false), spot(true, true), spot(false, true)]
		placed.push(corners.find(clear) ?? (corners[0] as { top: number; left: number }))
	}
	return placed
}
