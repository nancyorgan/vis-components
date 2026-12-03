import { describe, expect, it } from "vitest"

import { pieLabelFitRatio, type LabelExtent } from "./pieLabelFit"

/** A pie shrinks until its data labels fit its panel (LAYOUT.md §2b). */

const bounds = { x0: 0, y0: 0, x1: 400, y1: 400 }
const center = { cx: 200, cy: 200 }
const R = 180

/** A label `w` × `h` hung from the pie's edge at `angle` (0 = 12 o'clock,
 *  clockwise), at `pct` of the radius; `side` is where its text runs. */
const label = (
	angleDeg: number,
	w: number,
	side: "left" | "right" | "center",
	pct = 1,
	h = 20
): { center: typeof center; extent: LabelExtent } => {
	const a = (angleDeg * Math.PI) / 180
	const anchorX = center.cx + Math.sin(a) * R * pct
	const anchorY = center.cy - Math.cos(a) * R * pct
	const minX =
		side === "right" ? anchorX : side === "left" ? anchorX - w : anchorX - w / 2
	return {
		center,
		extent: {
			index: 0,
			anchorX,
			anchorY,
			minX,
			maxX: minX + w,
			minY: anchorY - h / 2,
			maxY: anchorY + h / 2,
		},
	}
}

describe("pieLabelFitRatio", () => {
	it("leaves the pie alone with no labels", () => {
		expect(pieLabelFitRatio({ probeRadius: R, bounds, labels: [] })).toBe(1)
	})

	it("leaves the pie alone when every label is inside the panel", () => {
		const labels = [label(90, 40, "center", 0.6), label(270, 40, "center", 0.6)]
		expect(pieLabelFitRatio({ probeRadius: R, bounds, labels })).toBe(1)
	})

	it("shrinks until a label hanging off the right edge is in view", () => {
		// Anchor at 200 + r, text 100 wide to its right, 4 px of pad:
		// 200 + r + 100 = 396 → r = 96.
		const ratio = pieLabelFitRatio({
			probeRadius: R,
			bounds,
			labels: [label(90, 100, "right")],
		})
		expect(ratio * R).toBeCloseTo(96, 5)
	})

	it("fits the left, top and bottom edges the same way", () => {
		const left = pieLabelFitRatio({
			probeRadius: R,
			bounds,
			labels: [label(270, 100, "left")],
		})
		expect(left * R).toBeCloseTo(96, 5)
		// Centered text 20 tall straddles its anchor: 200 − r − 10 = 4.
		const top = pieLabelFitRatio({
			probeRadius: R,
			bounds,
			labels: [label(0, 60, "center", 1.1)],
		})
		expect(top * R * 1.1).toBeCloseTo(186, 5)
		const bottom = pieLabelFitRatio({
			probeRadius: R,
			bounds,
			labels: [label(180, 60, "center", 1.1)],
		})
		expect(bottom).toBeCloseTo(top, 5)
	})

	it("takes the label that needs the most room", () => {
		const both = pieLabelFitRatio({
			probeRadius: R,
			bounds,
			labels: [label(90, 60, "right"), label(270, 150, "left")],
		})
		const wide = pieLabelFitRatio({
			probeRadius: R,
			bounds,
			labels: [label(270, 150, "left")],
		})
		expect(both).toBeCloseTo(wide, 5)
	})

	it("fits each label to its own pie", () => {
		const other = { cx: 300, cy: 200 }
		const l = label(90, 40, "right", 0.5)
		// Same offsets, but from a pie centered 100 px further right.
		const shifted = {
			center: other,
			extent: {
				...l.extent,
				anchorX: l.extent.anchorX + 100,
				minX: l.extent.minX + 100,
				maxX: l.extent.maxX + 100,
			},
		}
		expect(pieLabelFitRatio({ probeRadius: R, bounds, labels: [l] })).toBe(1)
		// 300 + r/2 + 40 = 396 → r = 112.
		expect(
			pieLabelFitRatio({ probeRadius: R, bounds, labels: [shifted] }) * R
		).toBeCloseTo(112, 5)
	})

	it("shrinks to nothing for a label wider than the room, never below", () => {
		expect(
			pieLabelFitRatio({
				probeRadius: R,
				bounds,
				labels: [label(90, 500, "right")],
			})
		).toBe(0)
	})

	it("ignores an edge that shrinking cannot bring a label back from", () => {
		// On the right side but hanging LEFT across the pie and off the far
		// edge: a smaller pie only moves it further left.
		expect(
			pieLabelFitRatio({
				probeRadius: R,
				bounds,
				labels: [label(90, 500, "left", 0.5)],
			})
		).toBe(1)
	})
})
