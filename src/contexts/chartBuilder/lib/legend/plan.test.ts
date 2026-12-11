import { describe, expect, it } from "vitest"

import type { DrawnElement, DrawnModel, DrawnProperty, EntryKey, LegendPolicy } from "./drawnModel"
import { entryShown, legendEntries, planLegends, type PlanLegendsArgs } from "./plan"
import type { ModelPart } from "./partTags"
import { CONSTANT, type Property, type Source, type VariableRef } from "./sources"

const A: VariableRef = { kind: "field", name: "A" }
const B: VariableRef = { kind: "field", name: "B" }
const N: VariableRef = { kind: "field", name: "N" }
const v = (variable: VariableRef): Source => ({ kind: "variable", variable })

/** A property: a variable on its own dropdown, a follow link, or one look. */
const prop = (
	property: Property,
	varyBy: EntryKey | null,
	source: Source,
	resolved: Source = source,
	decodedBy: EntryKey | null = source.kind === "variable" ? varyBy : null,
	policy: LegendPolicy = "on"
): DrawnProperty => ({
	property,
	varyBy,
	source,
	resolved: (resolved.kind === "follows" ? CONSTANT : resolved) as DrawnProperty["resolved"],
	decodedBy,
	target: null,
	policy,
})

const el = (part: ModelPart, properties: DrawnProperty[]): DrawnElement => ({
	part,
	group: "patch",
	form: "patch",
	properties,
})

const model = (...elements: DrawnElement[]): DrawnModel => ({ elements, series: null })

const plan = (m: DrawnModel, over: Partial<PlanLegendsArgs> = {}) =>
	planLegends({ model: m, hidden: {}, combine: true, continuous: (x) => x === N || (x.kind === "field" && x.name === "N"), ...over })

/** A line chart: the line in Color's colors through its own Auto dropdown,
 *  points by Color, Shape by B. */
const LINE = model(
	el("line", [prop("color", "color:line", { kind: "follows", part: "pointFill", property: "color" }, v(A), "hue")]),
	el("pointFill", [prop("color", "hue", v(A)), prop("shape", "shape", v(B))])
)

describe("legendEntries (step 1)", () => {
	it("makes one entry per Vary by that varies: the shelf's in its order, then the parts' in the elements' order", () => {
		expect(legendEntries(LINE).map((e) => e.key)).toEqual(["hue", "shape", "color:line"])
	})

	it("marks a part that borrows through its own Auto dropdown as following", () => {
		const line = legendEntries(LINE).find((e) => e.key === "color:line")
		expect(line?.follows).toBe("hue")
		expect(line?.variable).toEqual(A)
	})

	it("makes no entry for a look that doesn't vary, or one the chart already shows (rule 10)", () => {
		const m = model(
			el("markFill", [
				prop("color", "hue", CONSTANT),
				prop("length", "length", v(A), v(A), "length", "never"),
			])
		)
		expect(legendEntries(m)).toEqual([])
	})

	it("joins a part with no dropdown of its own to the entry it takes its look from", () => {
		const m = model(
			el("markFill", [prop("color", "hue", v(A))]),
			el("ribbon", [prop("color", null, { kind: "follows", part: "markFill", property: "color" }, v(A), "hue")])
		)
		const [hue, ...rest] = legendEntries(m)
		expect(rest).toEqual([])
		expect(hue?.targets).toEqual([
			{ part: "markFill", property: "color" },
			{ part: "ribbon", property: "color" },
		])
	})
})

describe("show or hide (step 2)", () => {
	it("shows an entry unless its box is off; a layout's Size starts off", () => {
		const m = model(el("markFill", [prop("color", "hue", v(A)), prop("size", "area", v(N), v(N), "area", "offByDefault")]))
		const [hue, size] = legendEntries(m)
		if (!hue || !size) throw new Error("entries")
		expect(entryShown(hue, {})).toBe(true)
		expect(entryShown(hue, { hue: true })).toBe(false)
		expect(entryShown(size, {})).toBe(false)
		expect(entryShown(size, { area: false })).toBe(true)
	})

	// A box plot by Color: its boxes' fill and line take Color's look through
	// their own parts, and Color's own points aren't drawn — saved on main,
	// the chart hid its Color legend under `hue` (Nancy, 2026-12-11).
	const BOXES = model(
		el("intervalFill", [prop("color", "color:intervalFill", v(A))]),
		el("intervalLine", [prop("color", "color:intervalLine", v(A))])
	)
	const COLOR_IS_A = { hue: "A" }

	it("an entry with no box of its own hides with the legend of the shelf channel showing its variable", () => {
		const [fill] = legendEntries(BOXES)
		if (!fill) throw new Error("entries")
		expect(entryShown(fill, { hue: true }, COLOR_IS_A)).toBe(false)
		// Its own pick wins.
		expect(entryShown(fill, { hue: true, "color:intervalFill": false }, COLOR_IS_A)).toBe(true)
		// Color showing another variable, or not hidden: shown.
		expect(entryShown(fill, { hue: true }, { hue: "B" })).toBe(true)
		expect(entryShown(fill, {}, COLOR_IS_A)).toBe(true)
		expect(plan(BOXES, { hidden: { hue: true }, shelf: COLOR_IS_A }).legends).toEqual([])
	})

	it("the data labels' Color legend starts off; its box turns it on", () => {
		const m = model(el("label", [prop("color", "label:color", v(A), v(A), "label:color", "offByDefault")]))
		const [label] = legendEntries(m)
		if (!label) throw new Error("entries")
		expect(entryShown(label, {})).toBe(false)
		expect(entryShown(label, { "label:color": false })).toBe(true)
	})
})

describe("planLegends", () => {
	it("combining on: one legend per variable (rule 4)", () => {
		const legends = plan(LINE).legends
		expect(legends.map((l) => l.entries.map((e) => e.key))).toEqual([["hue", "color:line"], ["shape"]])
		expect(legends.map((l) => l.id)).toEqual([
			{ kind: "variable", variable: A },
			{ kind: "variable", variable: B },
		])
	})

	it("combining off: one legend per shown entry (rule 5)", () => {
		const legends = plan(LINE, { combine: false }).legends
		expect(legends.map((l) => l.entries.map((e) => e.key))).toEqual([["hue"], ["shape"], ["color:line"]])
		expect(legends[2]?.id).toEqual({ kind: "entry", entry: "color:line" })
	})

	it("hiding a box takes its entry out; a legend with nothing left is gone (rule 6)", () => {
		const one = plan(LINE, { hidden: { "color:line": true } }).legends
		expect(one.map((l) => l.entries.map((e) => e.key))).toEqual([["hue"], ["shape"]])
		const none = plan(LINE, { hidden: { "color:line": true, hue: true } }).legends
		expect(none.map((l) => l.entries.map((e) => e.key))).toEqual([["shape"]])
	})

	it("keeps every entry, hidden ones too, so a box that is off keeps its place", () => {
		const p = plan(LINE, { hidden: { "color:line": true } })
		expect(p.entries.map((e) => e.key)).toEqual(["hue", "shape", "color:line"])
		expect(p.legends[0]?.all.map((e) => e.key)).toEqual(["hue", "color:line"])
		// Hiding Color keeps its legend's place, ahead of Shape's.
		expect(plan(LINE, { hidden: { hue: true } }).legends.map((l) => l.entries[0]?.key)).toEqual(["color:line", "shape"])
	})

	it("titles: the first stored title on the variable, so hiding a member never moves it", () => {
		const titles = { hue: "Region" }
		expect(plan(LINE, { titles }).legends[0]?.titleKey).toBe("hue")
		expect(plan(LINE, { titles, hidden: { hue: true } }).legends[0]?.titleKey).toBe("hue")
		// Untitled: the first shown entry.
		expect(plan(LINE).legends[0]?.titleKey).toBe("hue")
		// Titles never split a legend.
		expect(plan(LINE, { titles: { hue: "Region", "color:line": "Lines" } }).legends).toHaveLength(2)
	})

	it("titles: else one stored under the shelf channel its entries belong to (a ridgeline's Color)", () => {
		const m = model(el("densityFill", [prop("color", "color:densityCurveFill", v(A))]))
		const l = plan(m, { titles: { hue: "Group" }, shelf: { hue: "A" } }).legends[0]
		expect(l?.titleKey).toBe("hue")
		// The legend's own stored title wins.
		const own = plan(m, { titles: { hue: "Group", "color:densityCurveFill": "Mine" }, shelf: { hue: "A" } }).legends[0]
		expect(own?.titleKey).toBe("color:densityCurveFill")
	})

	it("orders by the user's order, by any of a legend's entries", () => {
		const legends = plan(LINE, { order: ["shape", "hue"] }).legends
		expect(legends.map((l) => l.entries[0]?.key)).toEqual(["shape", "hue"])
	})

	it("draws the gradient bar for a number on one color look where the style is bar", () => {
		const m = model(el("markFill", [prop("color", "hue", v(N))]))
		expect(plan(m).legends[0]?.gradient).toBe(true)
		expect(plan(m, { rampStyle: () => "swatches" }).legends[0]?.gradient).toBe(false)
		// Two looks on the number: one legend of swatches, not a bar.
		const two = model(el("markFill", [prop("color", "hue", v(N)), prop("size", "area", v(N))]))
		expect(plan(two).legends[0]?.gradient).toBe(false)
	})
})
