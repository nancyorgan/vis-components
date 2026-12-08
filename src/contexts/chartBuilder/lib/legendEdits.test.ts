import { describe, expect, it } from "vitest"
import {
	DEFAULT_LEGEND_CONFIG,
	legendOwnConfig,
	legendStartingPosition,
	orderLegends,
	resolveLegendPadding,
	type LegendChannel,
	type LegendConfig,
} from "./labelsConfig"
import { legendEdgeBuffers } from "./legendSections"
import {
	legendCoordinateChanged,
	legendCoordinatePatch,
	legendCoordinateResetPatch,
	legendOrderPatch,
	legendOwnPatch,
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

describe("legend order", () => {
	const natural: LegendChannel[] = ["hue", "shape", "area"]

	const rows = (keys: readonly LegendChannel[]) => keys.map((k) => [k])

	it("an arrow swaps the row with its neighbor and stores the whole list", () => {
		expect(legendOrderPatch(rows(natural), natural, 2, -1)).toEqual({ order: ["hue", "area", "shape"] })
		expect(legendOrderPatch(rows(natural), natural, 0, 1)).toEqual({ order: ["shape", "hue", "area"] })
	})

	it("moving back to the automatic order stores nothing", () => {
		expect(legendOrderPatch(rows(["hue", "area", "shape"]), natural, 1, 1)).toEqual({ order: undefined })
	})

	it("the first row cannot go up, nor the last down", () => {
		expect(legendOrderPatch(rows(natural), natural, 0, -1)).toEqual({})
		expect(legendOrderPatch(rows(natural), natural, 2, 1)).toEqual({})
	})

	it("a combined legend's row moves its parts together, kept side by side", () => {
		const combined: LegendChannel[][] = [["hue", "shape", "area"], ["opacity", "brightness"], ["outlineHue"]]
		const automatic = combined.flat()
		expect(legendOrderPatch(combined, automatic, 1, -1)).toEqual({
			order: ["opacity", "brightness", "hue", "shape", "area", "outlineHue"],
		})
		expect(legendOrderPatch(combined, automatic, 0, 1)).toEqual({
			order: ["opacity", "brightness", "hue", "shape", "area", "outlineHue"],
		})
		// Moved back: the automatic order again, nothing stored.
		const moved: LegendChannel[][] = [["opacity", "brightness"], ["hue", "shape", "area"], ["outlineHue"]]
		expect(legendOrderPatch(moved, automatic, 1, -1)).toEqual({ order: undefined })
	})

	it("a legend takes the earliest place any of its keys holds; unlisted ones follow as they came", () => {
		const legends: LegendChannel[][] = [["hue", "opacity"], ["shape"], ["area"], ["pattern"]]
		const sorted = orderLegends(legends, ["area", "opacity"], (keys) => keys)
		expect(sorted).toEqual([["area"], ["hue", "opacity"], ["shape"], ["pattern"]])
		expect(orderLegends(legends, undefined, (keys) => keys)).toEqual(legends)
	})
})

describe("legends formatted separately", () => {
	const shared: LegendConfig = {
		...DEFAULT_LEGEND_CONFIG,
		separate: true,
		position: "bottom",
		width: 240,
		showBorder: true,
	}

	it("a legend follows the shared settings until it sets its own", () => {
		expect(legendOwnConfig(shared, "hue")).toMatchObject({
			position: "bottom",
			width: 240,
			showBorder: true,
		})
		const cfg = { ...shared, ...legendOwnPatch(shared, "hue", { position: "left", width: null }) }
		expect(legendOwnConfig(cfg, "hue")).toMatchObject({ position: "left", width: null })
		// The others are untouched.
		expect(legendOwnConfig(cfg, "shape")).toMatchObject({ position: "bottom", width: 240 })
	})

	it("off, every legend reads the shared config", () => {
		const cfg = { ...shared, ...legendOwnPatch(shared, "hue", { position: "left" }), separate: false }
		expect(legendOwnConfig(cfg, "hue")).toBe(cfg)
	})

	it("a shared floating spot and a shared height are not followed", () => {
		const floated: LegendConfig = {
			...shared,
			position: "inside",
			insideFrom: "top",
			insideX: 0.4,
			insideY: 0.6,
			height: 300,
		}
		expect(legendOwnConfig(floated, "hue")).toMatchObject({
			position: "top",
			insideX: DEFAULT_LEGEND_CONFIG.insideX,
			insideY: DEFAULT_LEGEND_CONFIG.insideY,
			height: null,
		})
		expect(legendOwnConfig(floated, "hue").insideFrom).toBeUndefined()
	})

	it("typing an X floats that legend alone, from its own side", () => {
		const own = legendOwnConfig(shared, "shape")
		const cfg = {
			...shared,
			...legendOwnPatch(shared, "shape", legendCoordinatePatch(own, "x", 0.5, { x: 0.2, y: -0.3 })),
		}
		expect(legendOwnConfig(cfg, "shape")).toMatchObject({
			position: "inside",
			insideFrom: "bottom",
			insideX: 0.5,
			insideY: -0.3,
		})
		expect(legendOwnConfig(cfg, "hue").position).toBe("bottom")
		// Picking a Position puts it back on a preset, dropping the X / Y.
		const back = { ...cfg, ...legendOwnPatch(cfg, "shape", legendStartPatch("right")) }
		expect(legendOwnConfig(back, "shape")).toMatchObject({ position: "right" })
		expect(legendOwnConfig(back, "shape").insideFrom).toBeUndefined()
	})

	it("a legend's cleared margins are automatic, not the shared ones", () => {
		const padded: LegendConfig = { ...shared, padding: { top: 20 } }
		const cfg = { ...padded, ...legendOwnPatch(padded, "hue", { padding: undefined }) }
		expect(legendOwnConfig(cfg, "hue").padding).toEqual({})
		expect(legendOwnConfig(cfg, "shape").padding).toEqual({ top: 20 })
	})

	it("a legend's text font lays its own fields over the shared font", () => {
		const styled: LegendConfig = {
			...shared,
			textFont: { size: 14, color: "#222222" },
			textAlign: "center",
		}
		const cfg = {
			...styled,
			...legendOwnPatch(styled, "hue", { textFont: { size: 18 }, textAlign: null }),
		}
		expect(legendOwnConfig(cfg, "hue").textFont).toEqual({ size: 18, color: "#222222" })
		// An explicit left (null) beats the shared center.
		expect(legendOwnConfig(cfg, "hue").textAlign).toBeNull()
		expect(legendOwnConfig(cfg, "shape")).toMatchObject({
			textFont: { size: 14, color: "#222222" },
			textAlign: "center",
		})
	})

	it("a legend's font keeps only set fields, and drops once none are", () => {
		const styled: LegendConfig = { ...shared, textFont: { size: 14 } }
		const patch = legendOwnPatch(styled, "hue", { textFont: { size: undefined, italic: true } })
		expect(patch.perLegend?.hue).toEqual({ textFont: { italic: true } })
		const cleared = legendOwnPatch({ ...styled, ...patch }, "hue", { textFont: {} })
		expect(cleared.perLegend?.hue).toEqual({})
		expect(legendOwnConfig({ ...styled, ...cleared }, "hue").textFont).toEqual({ size: 14 })
	})

	it("only a legend's own settings are stored for it", () => {
		const patch = legendOwnPatch(shared, "hue", { position: "left", combineSameVariable: false })
		expect(patch.perLegend?.hue).toEqual({ position: "left" })
	})
})
