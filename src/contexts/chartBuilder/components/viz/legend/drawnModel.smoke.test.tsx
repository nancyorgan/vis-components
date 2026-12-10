import { cleanup } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { drawnModelSuite, ModelProbe } from "../../../../../testSupport/drawnModelSuite"
import { CHARTS, compose, composeBase, mountCanvas, setSlot } from "../../../../../testSupport/legendMatrix"
import { varies, type DrawnModel } from "../../../lib/legend/drawnModel"
import type { Property } from "../../../lib/legend/sources"
import type { Visual } from "../../../lib/types"

vi.mock("react-use-measure", () => ({
	default: () => [
		() => undefined,
		{ width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0 },
		() => undefined,
	],
}))

afterEach(cleanup)

/** The drawn model against the canvas, on the light theme
 *  (`testSupport/drawnModelSuite`). */
drawnModelSuite()

/** Shading follows a followed color only where the renderer hands the shaded
 *  color along (an area's points their line's); a part that follows Color
 *  through a seeded slot (a violin) or takes it unshaded (a regression line)
 *  is shaded only by its own slots. */
describe("a followed color's shading", () => {
	const modelOf = (chartId: string, enc: Record<string, string>, post?: (v: Visual) => void): DrawnModel => {
		const chart = CHARTS.find((c) => c.id === chartId)
		if (!chart) throw new Error(chartId)
		const base = composeBase(chart)
		const { visual } = compose(base.visual!, { id: "shading", enc, ...(post ? { post } : {}) })
		const container = mountCanvas(visual!, <ModelProbe />)
		return JSON.parse(container.querySelector("[data-model]")?.getAttribute("data-model") ?? "null") as DrawnModel
	}
	const prop = (model: DrawnModel, part: string, property: Property) =>
		model.elements.find((e) => e.part === part)?.properties.find((p) => p.property === property)

	it("a violin following Color doesn't take the marks' Saturation", () => {
		const model = modelOf("violin", { hue: "grp", saturation: "sex" })
		const sat = prop(model, "violinFill", "saturation")
		expect(sat && varies(sat)).toBeFalsy()
	})

	it("a regression line following its group's color doesn't take the marks' Saturation", () => {
		const model = modelOf("scatter-regression", { hue: "grp", saturation: "sex" })
		const sat = prop(model, "regressionLine", "saturation")
		expect(sat && varies(sat)).toBeFalsy()
	})

	it("an area chart's point on Auto takes its line's shading", () => {
		const model = modelOf("area-overlay", { hue: "grp", saturation: "grp" })
		const sat = prop(model, "pointFill", "saturation")
		expect(sat && varies(sat)).toBe(true)
	})

	it("a combo's points fade with the bars until a Point fill opacity of their own is stored", () => {
		const follows = modelOf("combo-bars-line", { opacity: "grp" })
		const o = prop(follows, "pointFill", "opacity")
		expect(o && varies(o)).toBe(true)
		const own = modelOf("combo-bars-line", { opacity: "grp" }, (v) => {
			;(v.channelConfigs as unknown as Record<string, unknown>).opacitySlots = { comboPointFill: { field: null, level: 0.5 } }
		})
		const p = prop(own, "pointFill", "opacity")
		expect(p && varies(p)).toBeFalsy()
	})
})

/** A radar series is one outline (and one body): it takes only a shading
 *  that stays the same along the series (`radarSeriesShading`, which the
 *  renderer asks too). Shading by a variable that changes along it stays on
 *  the points; the outline draws as if there were none. */
describe("a radar series' outline and body", () => {
	const mount = (chartId: string, enc: Record<string, string>) => {
		const chart = CHARTS.find((c) => c.id === chartId)
		if (!chart) throw new Error(chartId)
		const { visual } = compose(composeBase(chart).visual!, { id: "radar", enc })
		const container = mountCanvas(visual!, <ModelProbe />)
		const model = JSON.parse(container.querySelector("[data-model]")?.getAttribute("data-model") ?? "null") as DrawnModel
		const outlines = [...container.querySelectorAll("polygon")]
			.filter((p) => !p.closest("[data-legend-root]") && p.getAttribute("stroke") && p.getAttribute("stroke") !== "none")
			.map((p) => `${p.getAttribute("stroke")} ${p.getAttribute("fill")}`)
		cleanup()
		return { model, outlines }
	}

	for (const chartId of ["radar-polygon", "radar-filled"])
		it(`${chartId}: Saturation by a variable that changes along a series leaves the outline${chartId === "radar-filled" ? " and body" : ""} unshaded`, () => {
			const plain = mount(chartId, { hue: "grp" })
			const along = mount(chartId, { hue: "grp", saturation: "sex" })
			expect(along.outlines).toEqual(plain.outlines)
			const line = along.model.elements.find((e) => e.part === "line")?.properties.find((p) => p.property === "saturation")
			expect(line && varies(line)).toBeFalsy()
			// By the series' own variable, one shade per series: it reaches.
			const per = mount(chartId, { hue: "grp", saturation: "grp" })
			expect(per.outlines).not.toEqual(plain.outlines)
			const perLine = per.model.elements.find((e) => e.part === "line")?.properties.find((p) => p.property === "saturation")
			expect(perLine && varies(perLine)).toBe(true)
		})
})

/** A flow shades a node by its name (`shelfNotInEffect`): Saturation by a
 *  variable that names no node draws no legend; by one that names the
 *  sankey's right-hand nodes, its legend lists that variable's levels, not
 *  every node. */
describe("a flow's Saturation legend", () => {
	const legendOf = (chartId: string, enc: Record<string, string>) => {
		const chart = CHARTS.find((c) => c.id === chartId)
		if (!chart) throw new Error(chartId)
		const { visual } = compose(composeBase(chart).visual!, { id: "flow", enc })
		const container = mountCanvas(visual!)
		const sections = [...container.querySelectorAll("[data-legend-root] [data-legend-section-key]")].map((s) => ({
			key: s.getAttribute("data-legend-section-key"),
			levels: [...s.querySelectorAll("[data-legend-label]")].map((l) => l.getAttribute("data-legend-label")),
		}))
		cleanup()
		return sections
	}

	it("a chord's Saturation by a variable that names no node draws no legend", () => {
		expect(legendOf("chord", { hue: "grp", saturation: "sex" }).map((s) => s.key)).toEqual(["hue"])
	})

	it("a sankey's Saturation by its target column lists that column's levels", () => {
		const sat = legendOf("sankey", { hue: "grp", saturation: "sex" }).find((s) => s.key === "saturation")
		expect(sat?.levels).toEqual(["F", "M"])
	})
})

/** A number on a thickness Vary by (Nancy's parked request, 2026-12-09): a
 *  range of widths over the data's values. Its legend lists breaks along
 *  the number, each swatch drawn at the width its value draws at. */
describe("a number on a thickness Vary by", () => {
	const widthsOf = (chartId: string, post: (v: Visual) => void, field: string) => {
		const chart = CHARTS.find((c) => c.id === chartId)!
		const { visual } = compose(composeBase(chart).visual!, { id: "num", post })
		const container = mountCanvas(visual!)
		const section = [...container.querySelectorAll("[data-legend-root] [data-legend-section-key]")].find(
			(s) => s.querySelector("[data-legend-title]")?.textContent?.trim() === field
		)
		const labels = [...(section?.querySelectorAll("[data-legend-label]") ?? [])].map((l) => l.getAttribute("data-legend-label"))
		const widths = [...(section?.querySelectorAll("[data-legend-label]") ?? [])].map((l) =>
			Number(l.parentElement?.querySelector("[stroke-width]")?.getAttribute("stroke-width"))
		)
		cleanup()
		return { labels, widths }
	}
	const ascending = (xs: number[]) => xs.every((x, i) => i === 0 || x > (xs[i - 1] ?? 0))

	it("a vector field's segments: thicker as the number grows", () => {
		const { labels, widths } = widthsOf(
			"vector-field",
			(v) => {
				;(v.channelConfigs as unknown as Record<string, unknown>).length = {
					...((v.channelConfigs as unknown as Record<string, Record<string, unknown>>).length ?? {}),
					segmentThicknessField: "value_upper",
					segmentThicknessRange: { min: 1, max: 6 },
				}
			},
			"value_upper"
		)
		expect(labels.length).toBeGreaterThanOrEqual(3)
		expect(labels.every((l) => !Number.isNaN(Number(l)))).toBe(true)
		expect(ascending(widths)).toBe(true)
	})

	it("a scatter's point rings: thicker as the number grows", () => {
		const { widths } = widthsOf(
			"scatter",
			(v) => {
				;(v.channelConfigs as unknown as Record<string, unknown>).shape = {
					...((v.channelConfigs as unknown as Record<string, Record<string, unknown>>).shape ?? {}),
					outlineWidth: 1,
					outlineWidthField: "value_upper",
					outlineWidthRange: { min: 0.5, max: 4 },
				}
			},
			"value_upper"
		)
		expect(widths.length).toBeGreaterThanOrEqual(3)
		expect(ascending(widths)).toBe(true)
	})
})

/** An area's point on Auto takes its line's color and shading; a shading
 *  of its own replaces only that property (the model's per-property
 *  follow). A point's own Saturation used to drop the line's Brightness. */
describe("an area point's own shading", () => {
	const pointFills = (lineBrightness: boolean) => {
		const chart = CHARTS.find((c) => c.id === "area-overlay")!
		const { visual } = compose(composeBase(chart).visual!, {
			id: "pt",
			enc: { hue: "grp" },
			post: (v) => {
				const c = v.channelConfigs as unknown as Record<string, unknown>
				c.saturationSlots = { areaPointFill: { field: null, level: 0.2 } }
				if (lineBrightness) c.brightnessSlots = { line: { field: null, level: 0.8 } }
			},
		})
		const container = mountCanvas(visual!)
		const fills = [...container.querySelectorAll("[data-area-point]")].map(
			(p) => p.getAttribute("fill") ?? p.querySelector("[fill]")?.getAttribute("fill")
		)
		cleanup()
		return fills
	}

	it("keeps the line's Brightness under its own Saturation", () => {
		const without = pointFills(false)
		const withBri = pointFills(true)
		expect(withBri.length).toBeGreaterThan(0)
		expect(withBri).not.toEqual(without)
	})
})

/** A line chart's Line color by a NUMBER draws along the line (Nancy,
 *  2026-12-10: "a gradient"): each line's stroke is a gradient through its
 *  points' colors. By a number the same along each line, solid; by a
 *  category that changes along a line, not offered. */
describe("a line colored along its length", () => {
	const lines = (field: string, opts: { stored?: boolean } = {}) => {
		const chart = CHARTS.find((c) => c.id === "line")!
		const { visual, problems } = compose(composeBase(chart).visual!, { id: "along", post: setSlot("line", field, opts) })
		if (!visual) return { strokes: [], gradients: [], problems }
		const container = mountCanvas(visual)
		const strokes = [...container.querySelectorAll('[data-vc-part~="line"]')]
			.filter((el) => !el.closest("[data-legend-root]"))
			.map((el) => el.getAttribute("stroke") ?? "")
		const gradients = [...container.querySelectorAll("linearGradient[id^='vc-line-along-']")].map((g) =>
			[...g.querySelectorAll("stop")].map((s) => s.getAttribute("stop-color"))
		)
		cleanup()
		return { strokes, gradients, problems }
	}

	it("by a number that changes along each line: a gradient through its points' colors", () => {
		const { strokes, gradients } = lines("value2")
		expect(strokes.length).toBeGreaterThan(0)
		expect(strokes.every((s) => s.startsWith("url(#vc-line-along-"))).toBe(true)
		expect(gradients.length).toBe(3)
		for (const stops of gradients) expect(new Set(stops).size).toBeGreaterThan(1)
	})

	it("by a number the same along each line: solid", () => {
		const { strokes, gradients } = lines("grp_n")
		expect(gradients).toEqual([])
		expect(strokes.every((s) => s.startsWith("#"))).toBe(true)
	})

	it("by a category that changes along a line: not offered; kept from before, not in effect", () => {
		expect(lines("sex").problems).toMatch(/not offered/)
		const { gradients, strokes } = lines("sex", { stored: true })
		expect(gradients).toEqual([])
		expect(new Set(strokes).size).toBe(1)
	})
})
