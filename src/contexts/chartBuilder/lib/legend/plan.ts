/** THE LEGEND PLANNER (rebuild stage 4): which legends the chart draws and
 *  what each holds, read off the drawn model (`drawnModel.ts`) in five
 *  steps, each a new value:
 *
 *  1. ENTRIES. Every "Vary by" dropdown whose variable a drawn element
 *     shows is an entry — one "Legends shown" box (rule 5). A part that
 *     borrows another's look through its own dropdown left on Auto (a Line
 *     in Color's colors) is an entry of its own that FOLLOWS the one it
 *     borrows from (decision 1b: "Line (follows Color)"). A part that takes
 *     a look with no dropdown of its own (a flow's ribbons, a combo point's
 *     ring) joins the entry it takes it from. A Vary by whose legend the
 *     chart never draws (rule 10: a bar's Length, a pie's Angle) is none.
 *  2. SHOW OR HIDE. An entry is shown unless its box is off; a layout's
 *     Size starts off (rule 10).
 *  3. GROUP. Combining on: one legend per variable, holding every shown
 *     entry on it (always-one). Off: one legend per shown entry. A legend
 *     with nothing shown is no legend. Titles play no part.
 *  4. ORDER. The canonical order — the elements as the chart lists them,
 *     then the property — unless the user ordered the legends.
 *  5. KIND. A number on one shown color, opacity, saturation or brightness
 *     entry draws the gradient bar where the legend style says "bar";
 *     everything else draws a swatch per level (`swatchSpec.ts`).
 *
 *  The plan also keeps every entry, shown or not, so the sidebar can list
 *  a box that is off in its place.
 *
 *  Pure: no React, no DOM types. */

import type { DrawnModel, EntryKey, LegendPolicy } from "./drawnModel"
import type { ModelPart } from "./partTags"
import { sameVariable, type Property, type VariableRef } from "./sources"

/** A part and the property of it an entry styles. */
export type EntryTarget = { part: ModelPart; property: Property }

/** One "Vary by" that varies: a "Legends shown" box. */
export type PlanEntry = {
	key: EntryKey
	variable: VariableRef
	/** What it styles: every drawn element and property its dropdown owns,
	 *  and those that take their look from it with no dropdown of their own. */
	targets: EntryTarget[]
	/** The entry it borrows its look from (an Auto Line → `hue`); null for
	 *  one whose dropdown holds the variable itself. */
	follows: EntryKey | null
	policy: Exclude<LegendPolicy, "never">
	/** Its place in the canonical order (step 4). */
	rank: number
}

/** A legend's identity: its variable while combining, else its entry.
 *  Hiding a member, or adding one, doesn't change it. */
export type LegendId = { kind: "variable"; variable: VariableRef } | { kind: "entry"; entry: EntryKey }

export type PlannedLegend = {
	id: LegendId
	/** In memory only (it can hold a column's name): a React key, a DOM mark. */
	key: string
	variable: VariableRef
	/** Its shown entries, in the canonical order. */
	entries: PlanEntry[]
	/** Every entry it could hold, shown or not: the title reads the first
	 *  stored one among them, so hiding a member never changes the title. */
	all: PlanEntry[]
	/** The entry its title is stored under. */
	titleKey: EntryKey
	/** Draws the gradient bar (step 5). */
	gradient: boolean
}

export type LegendPlanV2 = {
	/** Every entry, shown or not, in the canonical order. */
	entries: PlanEntry[]
	/** The legends drawn, in the order they draw. */
	legends: PlannedLegend[]
}

/** Properties in the canonical order (step 4). */
const PROPERTY_ORDER: readonly Property[] = [
	"color",
	"opacity",
	"saturation",
	"brightness",
	"pattern",
	"dash",
	"shape",
	"size",
	"thickness",
	"length",
	"angle",
]

/** A color look: what the gradient bar can stand for. */
const RAMP_PROPERTIES: ReadonlySet<Property> = new Set(["color", "opacity", "saturation", "brightness"])

/** Step 1: every entry the drawn model holds, in the canonical order. */
export const legendEntries = (model: DrawnModel): PlanEntry[] => {
	const byKey = new Map<EntryKey, PlanEntry>()
	// Parts with no dropdown of their own, joined once every entry is known.
	const riders: { key: EntryKey; target: EntryTarget; rank: number }[] = []
	model.elements.forEach((el, ei) => {
		for (const p of el.properties) {
			if (p.resolved.kind !== "variable" || p.policy === "never") continue
			const target = { part: el.part, property: p.property }
			const rank = ei * PROPERTY_ORDER.length + PROPERTY_ORDER.indexOf(p.property)
			if (p.varyBy === null) {
				if (p.decodedBy !== null) riders.push({ key: p.decodedBy, target, rank })
				continue
			}
			const prev = byKey.get(p.varyBy)
			if (prev) {
				prev.targets.push(target)
				if (p.policy === "on") prev.policy = "on"
				continue
			}
			byKey.set(p.varyBy, {
				key: p.varyBy,
				variable: p.resolved.variable,
				targets: [target],
				// Follows the dropdown it borrows from: the end of its links.
				follows: p.source.kind === "follows" && p.decodedBy !== p.varyBy ? p.decodedBy : null,
				policy: p.policy,
				rank,
			})
		}
	})
	for (const r of riders) {
		const host = byKey.get(r.key)
		if (host) host.targets.push(r.target)
	}
	return [...byKey.values()].sort((a, b) => a.rank - b.rank)
}

/** Step 2: the entry's box is on. An explicit pick wins; a layout's Size
 *  starts off. */
export const entryShown = (e: PlanEntry, hidden: Partial<Record<string, boolean>>): boolean => {
	const pick = hidden[e.key]
	return pick === undefined ? e.policy !== "offByDefault" : !pick
}

const variableKey = (v: VariableRef): string => (v.kind === "field" ? `field:${v.name}` : `derived:${v.source}`)

export type PlanLegendsArgs = {
	model: DrawnModel
	/** `legendConfig.hidden`, as stored (a mode's default-hidden Size is the
	 *  entry's policy here). */
	hidden: Partial<Record<string, boolean>>
	/** `legendConfig.order`: the user's order of legends, by entry key. */
	order?: readonly string[]
	/** "Combine legends with same variables" (default on). */
	combine: boolean
	/** The legend titles the user stored, by entry key. */
	titles?: Partial<Record<string, string>>
	/** A variable is a number or a date (a gradient's or a break legend's). */
	continuous: (v: VariableRef) => boolean
	/** "Gradient legend style" for a number on this entry: "bar" draws the
	 *  gradient bar (Color's own style; Opacity's, Saturation's and
	 *  Brightness's each their own). Absent = "bar". */
	rampStyle?: (e: PlanEntry) => "bar" | "swatches"
}

/** Steps 1–5: the legends the chart draws. */
export const planLegends = (args: PlanLegendsArgs): LegendPlanV2 => {
	const { model, hidden, order, combine, titles = {}, continuous, rampStyle = () => "bar" } = args
	const entries = legendEntries(model)
	const shown = entries.filter((e) => entryShown(e, hidden))

	// Step 3: group.
	type Group = { id: LegendId; variable: VariableRef; entries: PlanEntry[]; all: PlanEntry[] }
	const groups: Group[] = []
	if (combine) {
		for (const e of shown) {
			const g = groups.find((x) => sameVariable(x.variable, e.variable))
			if (g) g.entries.push(e)
			else
				groups.push({
					id: { kind: "variable", variable: e.variable },
					variable: e.variable,
					entries: [e],
					all: entries.filter((x) => sameVariable(x.variable, e.variable)),
				})
		}
	} else
		for (const e of shown)
			groups.push({ id: { kind: "entry", entry: e.key }, variable: e.variable, entries: [e], all: [e] })

	const legends: PlannedLegend[] = groups.map((g) => {
		const stored = g.all.find((e) => (titles[e.key] ?? "").trim() !== "")
		const only = g.entries.length === 1 ? g.entries[0] : undefined
		const gradient =
			only !== undefined &&
			rampStyle(only) === "bar" &&
			continuous(g.variable) &&
			only.targets.every((t) => RAMP_PROPERTIES.has(t.property))
		return {
			id: g.id,
			key: g.id.kind === "variable" ? variableKey(g.variable) : `entry:${g.id.entry}`,
			variable: g.variable,
			entries: g.entries,
			all: g.all,
			titleKey: (stored ?? g.entries[0] ?? g.all[0])?.key ?? "",
			gradient,
		}
	})

	// Step 4: order. The canonical order is the entries' (the groups were
	// built in it); the user's order ranks a legend by its best-placed entry.
	if (order && order.length > 0) {
		const rank = (l: PlannedLegend) => {
			let best = Infinity
			for (const e of l.all) {
				const i = order.indexOf(e.key)
				if (i >= 0 && i < best) best = i
			}
			return best
		}
		const ranked = legends.map((l, i) => ({ l, i, r: rank(l) }))
		ranked.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r - b.r))
		return { entries, legends: ranked.map((x) => x.l) }
	}
	return { entries, legends }
}

/** A legend's every entry key, shown ones first. */
export const legendKeys = (l: PlannedLegend): EntryKey[] => [
	...l.entries.map((e) => e.key),
	...l.all.filter((e) => !l.entries.includes(e)).map((e) => e.key),
]
