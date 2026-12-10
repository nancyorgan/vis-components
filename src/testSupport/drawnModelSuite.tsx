/* eslint-disable @vc/use-wrapped-json-functions -- a test: the model is read back from a data attribute */
import { cleanup } from "@testing-library/react"
import { appendFileSync } from "node:fs"
import { afterEach, describe, expect, it } from "vitest"

import { varies, type DrawnModel, type DrawnProperty } from "../contexts/chartBuilder/lib/legend/drawnModel"
import type { Property } from "../contexts/chartBuilder/lib/legend/sources"
import { useDrawnModel } from "../contexts/chartBuilder/store/useDrawnModel"
import {
	CHARTS,
	casesOf,
	compose,
	composeBase,
	LEVELS,
	LIGHT,
	mountCanvas,
	readParts,
	type MatrixTheme,
	type PartLooks,
} from "./legendMatrix"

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
 *  - where the color varies by categories, it paints one color per
 *    combination of the model's variables' levels: by WHICH variable, not
 *    only whether (a part the model says Saturation shades on another
 *    variable paints more colors than one Color alone reaches).
 *
 *  A model that says something the canvas doesn't is wrong, or the chart
 *  doesn't draw what its menus offer. The few places where that is known
 *  are in `EXPECTED`, each with why, on every theme. Everything else must
 *  match: there is no ledger here.
 *
 *  A test file runs it on one theme (`MatrixTheme`): one worker can't hold
 *  two runs. The test file must stub the measuring hook (see
 *  `legendMatrix`). */

/** The drawn model, read back from the canvas's store. */
export const ModelProbe = () => <div data-model={JSON.stringify(useDrawnModel())} />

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
	// A flow's node holds the rows of every level of another variable, and
	// its ribbons take its color: shading by another variable draws none.
	"a flow shades its nodes and ribbons by their own category only": [
		"sankey › color=A+saturation=B › ribbon › color › by",
		"sankey › color=A+brightness=B › ribbon › color › by",
		"chord › color=A+saturation=B › ribbon › color › by",
		"chord › color=A+brightness=B › ribbon › color › by",
	],
}
/** Found by the count check (2026-12-09), to decide: not a pick a menu
 *  should stop offering (the points show it), but a part that can't. */
const TO_DECIDE: Record<string, readonly string[]> = {
	// RadarPlot draws a series' outline — and a filled polygon's body — in
	// the shade of the series' FIRST point (`repRow`). With Saturation or
	// Brightness on a variable that changes inside a series, each polygon
	// takes whichever level its first point has; the model says it shows
	// them all.
	"a radar outline and body take their first point's shade": [
		"radar-polygon › color=A+saturation=B › line › color › by",
		"radar-polygon › color=A+brightness=B › line › color › by",
		"radar-filled › color=A+saturation=B › line › color › by",
		"radar-filled › color=A+brightness=B › line › color › by",
		"radar-filled › color=A+saturation=B › body › color › by",
		"radar-filled › color=A+brightness=B › body › color › by",
	],
}
/** Where the canvas paints fewer colors than the model's levels because
 *  two levels come out as one color: not the model's mistake. */
const COLOR_LIMITS: Record<string, readonly string[]> = {
	// Saturation's levels above the middle push a color toward full
	// saturation (anchored: the middle is the color itself). A palette color
	// already there — the light theme's yellow, #FFD166, on Region N — can't
	// go further, so its two upper levels both draw the yellow. (The bars
	// do split by the Saturation variable.)
	"a fully saturated color can't take more saturation": [
		"bar-grouped › saturation=A › markFill › color › by",
		"bar-stacked › saturation=A › markFill › color › by",
	],
}
const EXPECTED: Record<string, string> = Object.fromEntries(
	[...Object.entries(CANT_SHOW), ...Object.entries(TO_DECIDE), ...Object.entries(COLOR_LIMITS)].flatMap(([why, keys]) => keys.map((k) => [k, why]))
)
/** Entries of `EXPECTED` that hold on one theme only, by its id. On a
 *  theme with a fill palette a filled radar's body takes its own seeded
 *  slot, which isn't shaded. */
const ONLY_ON: Record<string, string> = {
	"radar-filled › color=A+saturation=B › body › color › by": "light",
	"radar-filled › color=A+brightness=B › body › color › by": "light",
}
const expectedOn = (mt: MatrixTheme): Record<string, string> =>
	Object.fromEntries(Object.entries(EXPECTED).filter(([k]) => (ONLY_ON[k] ?? mt.id) === mt.id))

const said = (p: DrawnProperty) =>
	`${p.property}=${p.resolved.kind === "variable" ? JSON.stringify(p.resolved.variable) : p.resolved.kind}`

/** How many looks properties varying by categories make: one per
 *  combination of their variables' levels (every combination is in the
 *  matrix's rows). `null` when one varies by something else (a number, a
 *  derived variable), whose looks can't be counted. */
const combinations = (props: readonly DrawnProperty[]): number | null => {
	const names = new Set<string>()
	for (const p of props) {
		if (!varies(p)) continue
		const v = p.resolved.kind === "variable" ? p.resolved.variable : null
		if (v?.kind !== "field" || !LEVELS[v.name]) return null
		names.add(v.name)
	}
	let n = 1
	for (const name of names) n *= LEVELS[name]?.length ?? 1
	return n
}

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
			if (modelVaries === canvasVaries) {
				// By which variable: a color that varies by categories shows one
				// color per combination of their levels — a part the model says
				// is shaded by a second variable paints more colors than one
				// colored by the first alone. One color more may be a constant
				// the part also paints (a hierarchy's parent wash, its root's
				// outline); a label is drawn only where it fits; a flow's nodes
				// span two columns (a sankey colors its targets' nodes by their
				// own names), which no one variable counts.
				const counted = look === "color" && modelVaries && !MAY_BE_EMPTY.includes(el.part)
				const flowNode = el.part === "markFill" && modelParts.includes("ribbon")
				const want = counted && !flowNode ? combinations(behind) : null
				if (want !== null && seen.size !== want && seen.size !== want + 1)
					out[`${el.part} › ${look} › by`] =
						`the model's variables (${behind.filter(varies).map(said).join(", ")}) make ${want} colors; the canvas paints ${seen.size} (${[...seen].slice(0, 6).join(", ")})`
				continue
			}
			const props = behind.map((p) => `${p.property}=${p.resolved.kind === "variable" ? JSON.stringify(p.resolved.variable) : p.resolved.kind}`)
			out[`${el.part} › ${look}`] = modelVaries
				? `the model varies it (${props.join(", ")}); the canvas paints one (${[...seen].slice(0, 3).join(", ")})`
				: `the canvas paints ${seen.size} (${[...seen].slice(0, 4).join(", ")}); the model has one look (${props.join(", ") || "no property"})`
		}
	}
	return out
}

export const drawnModelSuite = (mt: MatrixTheme = LIGHT) => {
	afterEach(cleanup)
	const expected = expectedOn(mt)

	describe(mt === LIGHT ? "the drawn model against the canvas" : `the drawn model against the canvas (${mt.id})`, () => {
		for (const chart of CHARTS) {
			it(chart.id, { timeout: 300_000 }, () => {
				const base = composeBase(chart, mt)
				if (!base.visual) throw new Error(`${chart.id} does not build: ${base.problems}`)
				const found: Record<string, string> = {}
				for (const c of casesOf(chart)) {
					const { visual } = compose(base.visual, c, mt)
					if (!visual) continue
					const container = mountCanvas(visual, <ModelProbe />, mt)
					const model = JSON.parse(container.querySelector("[data-model]")?.getAttribute("data-model") ?? "null") as DrawnModel
					const painted = readParts(container)
					cleanup()
					// `LEGEND_MODEL_DUMP=<file>` writes each case's model, one line each.
					if (process.env.LEGEND_MODEL_DUMP)
						appendFileSync(process.env.LEGEND_MODEL_DUMP, `${JSON.stringify({ chart: chart.id, case: c.id, model })}\n`)
					for (const [k, v] of Object.entries(mismatches(model, painted))) found[`${chart.id} › ${c.id} › ${k}`] = v
				}
				const unexpected = Object.keys(found).filter((k) => !(k in expected))
				const stale = Object.keys(expected).filter((k) => k.startsWith(`${chart.id} › `) && !(k in found))
				expect({ unexpected: unexpected.map((k) => `${k}: ${found[k]}`), stale }).toEqual({ unexpected: [], stale: [] })
			})
		}
	})
}
