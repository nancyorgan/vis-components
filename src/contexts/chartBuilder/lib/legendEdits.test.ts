import { describe, expect, it } from "vitest"
import { DEFAULT_LEGEND_CONFIG, legendStartingPosition, resolveLegendPadding } from "./labelsConfig"
import { legendEdgeBuffers } from "./legendSections"
import {
	legendCoordinateChanged,
	legendCoordinatePatch,
	legendCoordinateResetPatch,
	legendPlacedCoords,
	legendStartPatch,
} from "./legendEdits"

const at = (position: "right" | "left" | "top" | "bottom") => ({ ...DEFAULT_LEGEND_CONFIG, position })

describe("legendPlacedCoords", () => {
	const plot = { left: 100, top: 50, width: 400, height: 200 }
	it("reads the box's top-left corner as fractions of the plot, Y up", () => {
		expect(legendPlacedCoords({ left: 100, top: 250 }, plot)).toEqual({ x: 0, y: 0 })
		expect(legendPlacedCoords({ left: 500, top: 50 }, plot)).toEqual({ x: 1, y: 1 })
		// A right-hand legend: just past the plot's right edge, level with its top.
		expect(legendPlacedCoords({ left: 520, top: 50 }, plot)).toEqual({ x: 1.05, y: 1 })
		// A top legend: above the plot.
		expect(legendPlacedCoords({ left: 300, top: 10 }, plot)).toEqual({ x: 0.5, y: 1.2 })
	})
	it("is null with no plot to measure against", () => {
		expect(legendPlacedCoords({ left: 0, top: 0 }, { ...plot, width: 0 })).toBeNull()
	})
})

describe("legend X / Y from a preset", () => {
	const placed = { x: 1.05, y: 1 }

	it("the first X floats the legend from where the preset had it", () => {
		const patch = legendCoordinatePatch(at("right"), "x", 1.07, placed)
		expect(patch).toEqual({
			position: "inside",
			insideFrom: "right",
			insideSeed: placed,
			insideX: 1.07,
			insideY: 1,
		})
		expect(legendStartingPosition({ ...at("right"), ...patch })).toBe("right")
	})

	it("the first Y keeps the measured X", () => {
		expect(legendCoordinatePatch(at("bottom"), "y", -0.4, { x: 0.3, y: -0.3 })).toMatchObject({
			position: "inside",
			insideFrom: "bottom",
			insideX: 0.3,
			insideY: -0.4,
		})
	})

	it("with nothing measured the other coordinate is the floating default", () => {
		expect(legendCoordinatePatch(at("left"), "x", 0.5, null)).toMatchObject({
			position: "inside",
			insideFrom: "left",
			insideX: 0.5,
			insideY: DEFAULT_LEGEND_CONFIG.insideY,
		})
	})

	it("a floating legend just takes the number", () => {
		const floating = { ...at("right"), ...legendCoordinatePatch(at("right"), "x", 1.07, placed) }
		expect(legendCoordinatePatch(floating, "y", 0.5, null)).toEqual({ insideY: 0.5 })
	})

	it("only a moved coordinate shows a reset; resetting the last one returns to the preset", () => {
		let cfg = { ...at("top"), ...legendCoordinatePatch(at("top"), "x", 0.2, { x: 0.6, y: 1.2 }) }
		expect(legendCoordinateChanged(cfg, "x")).toBe(true)
		expect(legendCoordinateChanged(cfg, "y")).toBe(false)
		cfg = { ...cfg, ...legendCoordinatePatch(cfg, "y", 1.5, null) }
		// Y back to its start: still floating, X is still moved.
		cfg = { ...cfg, ...legendCoordinateResetPatch(cfg, "y") }
		expect(cfg).toMatchObject({ position: "inside", insideX: 0.2, insideY: 1.2 })
		cfg = { ...cfg, ...legendCoordinateResetPatch(cfg, "x") }
		expect(cfg.position).toBe("top")
		expect(cfg.insideFrom).toBeUndefined()
		expect(cfg.insideSeed).toBeUndefined()
		expect(cfg.insideX).toBe(DEFAULT_LEGEND_CONFIG.insideX)
		expect(legendCoordinateChanged(cfg, "x")).toBe(false)
	})

	it("the number already shown moves nothing, and stepping back onto the start returns to the preset", () => {
		expect(legendCoordinatePatch(at("right"), "x", 1.05, placed)).toEqual({})
		const floating = { ...at("right"), ...legendCoordinatePatch(at("right"), "x", 1.07, placed) }
		const back = { ...floating, ...legendCoordinatePatch(floating, "x", 1.05, null) }
		expect(back.position).toBe("right")
		expect(back.insideFrom).toBeUndefined()
	})

	it("picking a Position drops the typed X / Y", () => {
		const floating = { ...at("right"), ...legendCoordinatePatch(at("right"), "x", 0.2, placed) }
		expect({ ...floating, ...legendStartPatch("bottom") }).toMatchObject({
			position: "bottom",
			insideFrom: undefined,
			insideSeed: undefined,
			insideX: null,
		})
	})

	it("an old Custom coordinates legend reads as Right and resets to the floating defaults", () => {
		const old = { ...DEFAULT_LEGEND_CONFIG, position: "inside" as const, insideX: 0.4, insideY: 0.5 }
		expect(legendStartingPosition(old)).toBe("right")
		expect(legendCoordinateChanged(old, "x")).toBe(true)
		expect(legendCoordinateResetPatch(old, "x")).toEqual({ insideX: null })
		expect(legendCoordinateResetPatch(old, "y")).toEqual({ insideY: DEFAULT_LEGEND_CONFIG.insideY })
	})

	it("a legend floated from a preset keeps that side's gap from the canvas edge", () => {
		expect(legendEdgeBuffers({ insideFrom: "right" })).toEqual({ top: 10, right: 30, bottom: 10, left: 10 })
		expect(legendEdgeBuffers({})).toEqual({ top: 10, right: 10, bottom: 10, left: 10 })
	})

	it("a legend floated from a preset keeps that preset's box padding", () => {
		const floating = { ...at("right"), ...legendCoordinatePatch(at("right"), "x", 0.2, placed) }
		expect(resolveLegendPadding(floating)).toEqual(resolveLegendPadding(at("right")))
		expect(resolveLegendPadding({ position: "inside" }).top).toBe(12)
	})
})
