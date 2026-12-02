import { describe, expect, it } from "vitest"
import {
	categoryPoint,
	labelHang,
	measurePoint,
	measureRunDirection,
	placeLabel,
	placementLocksAlignment,
} from "./labelPlacement"

/** The Placement pair's math, shared by bar labels and interval labels. */
describe("labelPlacement", () => {
	// A vertical bar from the baseline (y 200) up to its tip (y 160).
	const up = { startPx: 200, endPx: 160, direction: measureRunDirection(200, 160) }
	// A negative bar from the baseline down to y 240.
	const down = { startPx: 200, endPx: 240, direction: measureRunDirection(200, 240) }

	it("a run points the way it grows; a zero-length one points toward larger px", () => {
		expect(up.direction).toBe(-1)
		expect(down.direction).toBe(1)
		expect(measureRunDirection(5, 5)).toBe(1)
	})

	it("measure-axis points: the middle, a pad inside the base or the end, a pad past the end", () => {
		expect(measurePoint(up, "center", 4)).toBe(180)
		expect(measurePoint(up, "inside-base", 4)).toBe(196)
		expect(measurePoint(up, "inside-end", 4)).toBe(164)
		expect(measurePoint(up, "outside-end", 4)).toBe(156)
		expect(measurePoint(down, "outside-end", 4)).toBe(244)
		// A single value (start = end) sits on it, or a pad either side.
		const at = { startPx: 100, endPx: 100, direction: -1 as const }
		expect(measurePoint(at, "center", 4)).toBe(100)
		expect(measurePoint(at, "outside-end", 4)).toBe(96)
		expect(measurePoint(at, "inside-end", 4)).toBe(104)
	})

	it("the pad is taken from the mark's DRAWN edge: a stroke's half-width or a dot's radius", () => {
		// A 3px cap (reach 1.5) and a 5px dot (reach 5) past the same value.
		const cap = { startPx: 100, endPx: 100, direction: -1 as const, reach: 1.5 }
		const dot = { ...cap, reach: 5 }
		expect(measurePoint(cap, "outside-end", 4)).toBe(94.5)
		expect(measurePoint(dot, "outside-end", 4)).toBe(91)
		expect(measurePoint(dot, "inside-end", 4)).toBe(109)
		expect(measurePoint({ ...up, reach: 0.5 }, "inside-base", 4)).toBe(195.5)
		// On its value, the reach changes nothing.
		expect(measurePoint(dot, "center", 4)).toBe(100)
		// Equal on both sides: an end pointing up and one pointing down clear
		// the same drawn edge by the same pad.
		const upEnd = { startPx: 100, endPx: 100, direction: -1 as const, reach: 1.5 }
		const downEnd = { startPx: 200, endPx: 200, direction: 1 as const, reach: 1.5 }
		expect(100 - 1.5 - measurePoint(upEnd, "outside-end", 4)).toBe(
			measurePoint(downEnd, "outside-end", 4) - (200 + 1.5)
		)
	})

	it("category-axis points: the center, or a pad past the leading / trailing edge", () => {
		const span = { startPx: 40, endPx: 60 }
		expect(categoryPoint(span, "center", 4)).toBe(50)
		expect(categoryPoint(span, "before", 4)).toBe(36)
		expect(categoryPoint(span, "after", 4)).toBe(64)
	})

	it("past the end the label hangs clear of it the way the run points", () => {
		// Vertical: above an end that points up the block's bottom sits on
		// the point; below one that points down, its top.
		expect(labelHang("y", up, "outside-end", "center")).toEqual({ vAlign: "bottom" })
		expect(labelHang("y", down, "outside-end", "center")).toEqual({ vAlign: "top" })
		// Horizontal: right of an end that points right the text starts on
		// the point; left of one that points left, it ends there.
		expect(labelHang("x", { direction: 1 }, "outside-end", "center")).toEqual({ hAlign: "left" })
		expect(labelHang("x", { direction: -1 }, "outside-end", "center")).toEqual({ hAlign: "right" })
		// On its value the block stays centered.
		expect(labelHang("y", up, "center", "center")).toEqual({})
		expect(labelHang("x", { direction: 1 }, "center", "center")).toEqual({})
	})

	it("inside an end or the base the label hangs INTO the mark: its near edge on the point, as past the end", () => {
		// Vertical: under an end that points up the block's top sits on the
		// point; above one that points down, its bottom. Inside the base the
		// other way round.
		expect(labelHang("y", up, "inside-end", "center")).toEqual({ vAlign: "top" })
		expect(labelHang("y", down, "inside-end", "center")).toEqual({ vAlign: "bottom" })
		expect(labelHang("y", up, "inside-base", "center")).toEqual({ vAlign: "bottom" })
		expect(labelHang("y", down, "inside-base", "center")).toEqual({ vAlign: "top" })
		// Horizontal: inside an end that points right the text ENDS on the
		// point; inside the base it starts there.
		expect(labelHang("x", { direction: 1 }, "inside-end", "center")).toEqual({ hAlign: "right" })
		expect(labelHang("x", { direction: -1 }, "inside-end", "center")).toEqual({ hAlign: "left" })
		expect(labelHang("x", { direction: 1 }, "inside-base", "center")).toEqual({ hAlign: "left" })
		// Symmetric with past the end: the same pad from the same drawn edge,
		// one hanging out of the mark, the other into it.
		const cap = { startPx: 100, endPx: 100, direction: -1 as const, reach: 1.5 }
		const outside = measurePoint(cap, "outside-end", 4)
		const inside = measurePoint(cap, "inside-end", 4)
		expect(100 - 1.5 - outside).toBe(inside - (100 + 1.5))
		expect(labelHang("y", cap, "outside-end", "center")).toEqual({ vAlign: "bottom" })
		expect(labelHang("y", cap, "inside-end", "center")).toEqual({ vAlign: "top" })
	})

	it("beside the mark the label hangs away from it; both hangs combine", () => {
		expect(labelHang("y", up, "center", "after")).toEqual({ hAlign: "left" })
		expect(labelHang("y", up, "center", "before")).toEqual({ hAlign: "right" })
		expect(labelHang("x", up, "center", "after")).toEqual({ vAlign: "top" })
		expect(labelHang("x", up, "center", "before")).toEqual({ vAlign: "bottom" })
		expect(labelHang("y", up, "outside-end", "after")).toEqual({ hAlign: "left", vAlign: "bottom" })
		expect(labelHang("x", { direction: 1 }, "outside-end", "before")).toEqual({
			hAlign: "left",
			vAlign: "bottom",
		})
	})

	it("placeLabel puts the measure point on the measure axis and the side on the other", () => {
		const span = { startPx: 40, endPx: 60 }
		expect(
			placeLabel({ measureAxis: "y", run: up, span, position: "outside-end", side: "after", pad: 4 })
		).toEqual({ cx: 64, cy: 156, hAlign: "left", vAlign: "bottom" })
		expect(
			placeLabel({
				measureAxis: "x",
				run: { startPx: 10, endPx: 90, direction: 1 },
				span,
				position: "center",
				side: "center",
				pad: 4,
			})
		).toEqual({ cx: 50, cy: 50 })
	})

	it("a placement that hangs the text sideways locks the Align control", () => {
		expect(placementLocksAlignment("y", "center", "after")).toBe(true)
		expect(placementLocksAlignment("y", "outside-end", "center")).toBe(false)
		expect(placementLocksAlignment("x", "outside-end", "center")).toBe(true)
		expect(placementLocksAlignment("x", "inside-end", "center")).toBe(true)
		expect(placementLocksAlignment("x", "inside-base", "center")).toBe(true)
		expect(placementLocksAlignment("x", "center", "after")).toBe(false)
		expect(placementLocksAlignment("y", "inside-end", "center")).toBe(false)
	})
})
