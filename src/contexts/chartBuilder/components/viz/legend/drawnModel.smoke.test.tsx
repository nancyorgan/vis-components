/* eslint-disable @vc/use-wrapped-json-functions -- a test: the model is read back from a data attribute */
import { cleanup } from "@testing-library/react"
import { appendFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
	CHARTS,
	casesOf,
	compose,
	composeBase,
	mountCanvas,
	readParts,
	type PartLooks,
} from "../../../../../testSupport/legendMatrix"
import { varies, type DrawnModel, type DrawnProperty } from "../../../lib/legend/drawnModel"
import type { Property } from "../../../lib/legend/sources"
import type { Visual } from "../../../lib/types"
import { useDrawnModel } from "../../../store/useDrawnModel"

/** THE DRAWN MODEL AGAINST THE CANVAS (`lib/legend/drawnModel`). For every
 *  chart and "Vary by" in the legend matrix (`testSupport/legendMatrix`):
 *
 *  - the model's elements are exactly the parts the canvas tagged as
 *    painted (`data-vc-part`);
 *  - each element's look varies on the canvas exactly where the model says
 *    a property behind it varies: its color (Color, Saturation,
 *    Brightness), its opacity, its stroke's thickness and dash, a point's
 *    glyph (Shape, Size), its pattern tiles.
 *
 *  A model that says something the canvas doesn't is wrong, or the chart
 *  doesn't draw what its menus offer. The few places where that is known
 *  and decided are in `EXPECTED`, each with why. Everything else must match:
 *  there is no ledger here. */

vi.mock("react-use-measure", () => ({
	default: () => [
		() => undefined,
		{ width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0 },
		() => undefined,
	],
}))

afterEach(cleanup)

const ModelProbe = () => <div data-model={JSON.stringify(useDrawnModel())} />

/** The looks a property shows in on the canvas. */
const LOOK: Record<Property, keyof PartLooks | null> = {
	color: "color",
	saturation: "color",
	brightness: "color",
	opacity: "opacity",
	thickness: "thickness",
	dash: "dash",
	shape: "glyph",
	size: "glyph",
	pattern: "pattern",
	length: null,
	angle: null,
}
const LOOKS: readonly (keyof PartLooks)[] = ["color", "opacity", "thickness", "dash", "glyph", "pattern"]

/** Looks a part draws in several values by design, not by a variable: the
 *  canvas varying them says nothing about a "Vary by". Each is still held
 *  the other way — a varying property must show on the canvas.
 *  - a box's median at 1.5×, a thick error bar at 2.5× (`intervalLine`,
 *    `violinOutline`);
 *  - a sankey link, whose stroke width IS its flow (`ribbon`). */
const BY_ROLE: Partial<Record<keyof PartLooks, readonly string[]>> = {
	thickness: ["violinOutline", "intervalLine", "ribbon"],
}

/** Elements the chart draws only where they fit: a layout names a tile or
 *  an arc only where its name fits inside (`hierarchyLabelFits`), which the
 *  model can't know. A label the canvas paints must still be in the model. */
const MAY_BE_EMPTY: readonly string[] = ["label"]

/** Known differences between the model and the canvas, keyed
 *  `chart › case › part › look`, with why. Every one is a "Vary by" a menu
 *  offers that the chart can't show — decision 12 (2026-12-09): where the
 *  chart can't show it, the menu won't offer it. Each entry comes out when
 *  its menu stops offering that pick (the case then no longer builds the
 *  same way) or the chart learns to draw it. */
const CANT_SHOW: Record<string, readonly string[]> = {
	// (A line's color by a variable that changes inside one line, and an area
	// layer's points by one that changes inside a layer, are no longer
	// offered: lib/legend/canShow, decision 12.)
	// An area chart draws each layer from one row naming its Color level: a
	// layer's Line, points, their glyph, size and ring vary only by the
	// variable that splits the layers. On a chart with nothing on Color, by
	// none (a Line slot kept from a line chart, too).
	"an area layer's line and points take one look per layer": [
		"area-stacked › shape=A › pointFill › glyph",
		"area-stacked › size=number › pointFill › glyph",
		"area-stacked › outlineColor=A › pointOutline › color",
		"area-stacked › color=A+shape=B › pointFill › glyph",
		"area-stacked › line thickness=A › line › thickness",
		"area-stacked › stale line slot=A (from a line chart) › line › color",
		"area-stacked › stale line slot=A (from a line chart) › pointFill › color",
		"area-overlay › color=A+shape=B › pointFill › glyph",
	],
	// A treemap paints only its leaves: on a hierarchy whose leaves all sit at
	// one depth, Nesting depth colors every tile alike. (The legend should list
	// only the depths drawn: to do.)
	"a treemap paints only its leaves' depth": ["treemap › color=Nesting depth › markFill › color"],
	// A flow's nodes are colored by category: a number on Color draws one.
	"a flow colors its nodes by category only": [
		"sankey › color=number › markFill › color",
		"sankey › color=number › ribbon › color",
		"chord › color=number › markFill › color",
		"chord › color=number › ribbon › color",
	],
}
const EXPECTED: Record<string, string> = Object.fromEntries(
	Object.entries(CANT_SHOW).flatMap(([why, keys]) => keys.map((k) => [k, why]))
)

const mismatches = (model: DrawnModel, painted: Map<string, PartLooks>): Record<string, string> => {
	const out: Record<string, string> = {}
	const modelParts = model.elements.map((e) => e.part)
	for (const part of modelParts)
		if (!painted.has(part) && !MAY_BE_EMPTY.includes(part))
			out[`${part} › drawn`] = "the model draws it; the canvas painted none"
	for (const part of painted.keys())
		if (!modelParts.includes(part as never)) out[`${part} › drawn`] = "the canvas painted it; the model has no such element"
	for (const el of model.elements) {
		const looks = painted.get(el.part)
		if (!looks) continue
		for (const look of LOOKS) {
			const behind = el.properties.filter((p: DrawnProperty) => LOOK[p.property] === look)
			const modelVaries = behind.some(varies)
			const seen = looks[look]
			// Nothing to read: a layout's sizes are its geometry, not a glyph;
			// a part filled with pattern tiles carries its colors in them.
			if (seen.size === 0 || (look === "color" && looks.pattern.size > 0)) continue
			const canvasVaries = seen.size > 1
			if (canvasVaries && !modelVaries && BY_ROLE[look]?.includes(el.part)) continue
			if (modelVaries === canvasVaries) continue
			const props = behind.map((p) => `${p.property}=${p.resolved.kind === "variable" ? JSON.stringify(p.resolved.variable) : p.resolved.kind}`)
			out[`${el.part} › ${look}`] = modelVaries
				? `the model varies it (${props.join(", ")}); the canvas paints one (${[...seen].slice(0, 3).join(", ")})`
				: `the canvas paints ${seen.size} (${[...seen].slice(0, 4).join(", ")}); the model has one look (${props.join(", ") || "no property"})`
		}
	}
	return out
}

describe("the drawn model against the canvas", () => {
	for (const chart of CHARTS) {
		it(chart.id, { timeout: 300_000 }, () => {
			const base = composeBase(chart)
			if (!base.visual) throw new Error(`${chart.id} does not build: ${base.problems}`)
			const found: Record<string, string> = {}
			for (const c of casesOf(chart)) {
				const { visual } = compose(base.visual, c)
				if (!visual) continue
				const container = mountCanvas(visual, <ModelProbe />)
				const model = JSON.parse(container.querySelector("[data-model]")?.getAttribute("data-model") ?? "null") as DrawnModel
				const painted = readParts(container)
				cleanup()
				// `LEGEND_MODEL_DUMP=<file>` writes each case's model, one line each.
				if (process.env.LEGEND_MODEL_DUMP)
					appendFileSync(process.env.LEGEND_MODEL_DUMP, `${JSON.stringify({ chart: chart.id, case: c.id, model })}\n`)
				for (const [k, v] of Object.entries(mismatches(model, painted))) found[`${chart.id} › ${c.id} › ${k}`] = v
			}
			const unexpected = Object.keys(found).filter((k) => !(k in EXPECTED))
			const stale = Object.keys(EXPECTED).filter((k) => k.startsWith(`${chart.id} › `) && !(k in found))
			expect({ unexpected: unexpected.map((k) => `${k}: ${found[k]}`), stale }).toEqual({ unexpected: [], stale: [] })
		})
	}
})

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
