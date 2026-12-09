/** Where each drawn property's look comes from: a constant, a variable, or
 *  another part's look it follows. Read from the RENDER configs — the
 *  stored settings with every Auto default filled in
 *  (`withColorSlotDefaults`, `withAreaBodyDefault`, `linkColorConfigs`) —
 *  because that is what the renderers draw from. The stored settings only
 *  say whether a look is the user's own pick or an Auto that follows
 *  something (the "(follows Color)" of decision 1b).
 *
 *  Pure: no React, no DOM types. */

import type { ChannelConfigs, ColorSlotConfig } from "../channelConfig"
import type { Encoding } from "../types"
import type { ModelPart } from "./partTags"

/** A variable the chart computes rather than reads from a column. */
export type DerivedSource = NonNullable<Encoding["measureSource"]> | "intervals"

/** A variable a property varies by: a data set column, or one the chart
 *  derives (Count, Density, Top-level group, Nesting depth, Interval ends,
 *  Intervals, …). A number is as good a variable as a category. */
export type VariableRef = { kind: "field"; name: string } | { kind: "derived"; source: DerivedSource }

/** What a "Vary by" can style. */
export type Property =
	| "color"
	| "opacity"
	| "saturation"
	| "brightness"
	| "pattern"
	| "dash"
	| "shape"
	| "size"
	| "thickness"
	| "length"
	| "angle"

/** Where a property's look comes from.
 *  - `constant`: one look for every mark.
 *  - `variable`: each mark's look by its level of the variable.
 *  - `follows`: the look of another part's property (an Auto point takes
 *    its line's color, a body its series' color). */
export type Source =
	| { kind: "constant" }
	| { kind: "variable"; variable: VariableRef }
	| { kind: "follows"; part: ModelPart; property: Property }

export const CONSTANT: Source = { kind: "constant" }

const variable = (v: VariableRef): Source => ({ kind: "variable", variable: v })

/** The variable an encoding (a shelf row, a data label row) varies by, if
 *  any: its column, else its derived source. */
export const encodingVariable = (
	e: { field?: string | null; measureSource?: string } | undefined
): VariableRef | null => {
	if (e?.field) return { kind: "field", name: e.field }
	if (e?.measureSource) return { kind: "derived", source: e.measureSource as DerivedSource }
	return null
}

/** An encoding as a source: its variable, else one look. */
export const encodingSource = (e: { field?: string | null; measureSource?: string } | undefined): Source => {
	const v = encodingVariable(e)
	return v ? variable(v) : CONSTANT
}

/** A color target's slot as a source, or null where no slot is stored (or
 *  defaulted) for it. A slot that names a variable varies by it; one with
 *  only a single color is one look. Color rules are not variables: a slot's
 *  "+ Add color rule" rows recolor marks that pass a test, which no legend
 *  decodes (a named exception in the legend-against-chart test). */
export const colorSlotSource = (slot: ColorSlotConfig | undefined): Source | null => {
	if (!slot) return null
	if (slot.field) return variable({ kind: "field", name: slot.field })
	if (slot.measureSource) return variable({ kind: "derived", source: slot.measureSource })
	return CONSTANT
}

/** An opacity / saturation / brightness target's slot as a source, or null
 *  where none is stored. */
export const levelSlotSource = (
	slot: { field?: string | null; measureSource?: string } | undefined
): Source | null => {
	if (!slot) return null
	const v = encodingVariable(slot)
	return v ? variable(v) : CONSTANT
}

/** The connecting line's color, by the chain every line renderer draws with
 *  (`resolveConnectionStroke`): the Line slot when one is set; else
 *  per-series picks or a line palette — the series variable; else the one
 *  stroke color; else `fallback` (an area's or a radar's layer fill, a line
 *  chart's theme color). */
export const lineColorSource = (args: {
	render: ChannelConfigs
	series: VariableRef | null
	fallback: Source
}): Source => {
	const { render, series, fallback } = args
	const slot = colorSlotSource(render.colorSlots?.line)
	if (slot) return slot
	const c = render.connection
	const perSeries = Object.keys(c?.lineColors ?? {}).length > 0 || (c?.linePalette?.length ?? 0) > 0
	if (series && perSeries) return variable(series)
	if (c?.strokeColor) return CONSTANT
	return fallback
}

/** A thickness "Vary by": its own variable, else per-level picks keyed by
 *  the series (`thicknessByValue` with no `thicknessField`), else one. */
export const thicknessSource = (args: {
	field: string | null | undefined
	measureSource?: string
	byValue: Record<string, number> | undefined
	series?: VariableRef | null
}): Source => {
	if (args.field) return variable({ kind: "field", name: args.field })
	if (args.measureSource) return variable({ kind: "derived", source: args.measureSource as DerivedSource })
	if (args.series && Object.keys(args.byValue ?? {}).length > 0) return variable(args.series)
	return CONSTANT
}

/** Walk a source's follow links to what it finally is. `lookup` gives the
 *  source of another part's property — drawn or not: an area's Line follows
 *  its layer's fill even where the fill isn't drawn (Fill "Line"). A link
 *  to nothing known, or a loop, is a constant. */
export const resolveSource = (
	source: Source,
	lookup: (part: ModelPart, property: Property) => Source | undefined
): Exclude<Source, { kind: "follows" }> => {
	const seen = new Set<string>()
	let s: Source | undefined = source
	while (s && s.kind === "follows") {
		const key = `${s.part}:${s.property}`
		if (seen.has(key)) return CONSTANT
		seen.add(key)
		s = lookup(s.part, s.property)
	}
	return s ?? CONSTANT
}

/** Two variables are the same variable. */
export const sameVariable = (a: VariableRef, b: VariableRef): boolean =>
	a.kind === "field" ? b.kind === "field" && a.name === b.name : b.kind === "derived" && a.source === b.source
