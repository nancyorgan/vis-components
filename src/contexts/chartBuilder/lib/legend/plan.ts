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
export const legendEntries = (model: DrawnModel, live?: (e: PlanEntry) => boolean): PlanEntry[] => {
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
	// An entry that draws nothing (`live`) is none: its riders with it.
	if (live) for (const [k, e] of byKey) if (!live(e)) byKey.delete(k)
	// A follower whose host has no box (Color's own part — the points — not
	// drawn) follows nothing listed: it stands on its own.
	for (const e of byKey.values()) if (e.follows !== null && !byKey.has(e.follows)) e.follows = null
	// The shelf's channels first, in the shelf's order, then the parts' own
	// "Vary by"s in the drawn order — the order legends have always listed in.
	const tier = (e: PlanEntry) => {
		const i = SHELF_ORDER.indexOf(e.key)
		return i >= 0 ? i : SHELF_ORDER.length
	}
	return [...byKey.values()].sort((a, b) => tier(a) - tier(b) || a.rank - b.rank)
}

/** The shelf channels that draw legends, in the shelf's order. */
const SHELF_ORDER: readonly string[] = [
	"hue",
	"outlineHue",
	"saturation",
	"brightness",
	"pattern",
	"opacity",
	"shape",
	"length",
	"angle",
	"area",
]

/** A shelf channel's entry (`hue`, `shape`, …), not a part's own "Vary by"
 *  (`color:line`, `thickness:outline`, …). */
export const isShelfEntry = (e: Pick<PlanEntry, "key">): boolean => SHELF_ORDER.includes(e.key)

/** The shelf channels' variables (`shelfVariables`): which variable each
 *  of Color, Opacity, … shows. */
export type ShelfVariables = Partial<Record<string, string | null | undefined>>

/** The shelf channels of `encodings` as `ShelfVariables`. */
export const shelfVariables = (encodings: Partial<Record<string, { field?: string | null } | undefined>>): ShelfVariables =>
	Object.fromEntries(SHELF_ORDER.map((ch) => [ch, encodings[ch]?.field ?? null]))

/** The shelf channel whose legend a property belongs to. */
const SHELF_OF_PROPERTY: Partial<Record<Property, string>> = {
	color: "hue",
	opacity: "opacity",
	saturation: "saturation",
	brightness: "brightness",
	pattern: "pattern",
	shape: "shape",
	size: "area",
}

/** The shelf channels whose legend an entry belongs to: those showing its
 *  variable in the look it styles (a box's fill, a regression line, a
 *  violin's outline in Color's colors are Color's; Nancy, 2026-12-11: the
 *  legend they always were one with on main). Itself excluded. */
export const shelfKeysOf = (e: Pick<PlanEntry, "key" | "variable" | "targets">, shelf: ShelfVariables): string[] => {
	if (e.variable.kind !== "field") return []
	const name = e.variable.name
	const keys = new Set<string>()
	for (const t of e.targets) {
		const ch = SHELF_OF_PROPERTY[t.property]
		if (ch && ch !== e.key && shelf[ch] === name) keys.add(ch)
	}
	return [...keys]
}

/** Step 2: the entry's box is on. Its own pick wins; else it is hidden with
 *  the shelf channel's legend it belongs to (`shelfKeysOf`: a chart that
 *  hid Color keeps its boxes' and regression lines' colors hidden too, and
 *  a part that joins a hidden legend stays hidden); else its default (a
 *  layout's Size and the data labels' Color start off: `offByDefault`). */
export const entryShown = (
	e: PlanEntry,
	hidden: Partial<Record<string, boolean>>,
	shelf: ShelfVariables = {}
): boolean => {
	const pick = hidden[e.key]
	if (pick !== undefined) return !pick
	if (shelfKeysOf(e, shelf).some((ch) => hidden[ch] === true)) return false
	return e.policy !== "offByDefault"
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
	/** The entry draws something: its variable has values to list and, for a
	 *  part's own "Vary by", two of its levels look different. Absent = every
	 *  entry. One that draws nothing is no entry. */
	live?: (e: PlanEntry) => boolean
	/** Every entry shown, those that start off too: the run "Legends shown"
	 *  lists its rows from. */
	showAll?: boolean
	/** Which variable each shelf channel shows (`shelfVariables`): an entry
	 *  with no box or title of its own takes its shelf channel's. */
	shelf?: ShelfVariables
}

/** Steps 1–5: the legends the chart draws. */
export const planLegends = (args: PlanLegendsArgs): LegendPlanV2 => {
	const { model, hidden, order, combine, titles = {}, continuous, rampStyle = () => "bar", live } = args
	const entries = legendEntries(model, live)
	const shelf = args.shelf ?? {}
	const shown = args.showAll ? entries : entries.filter((e) => entryShown(e, hidden, shelf))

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

	// A legend keeps its place by its best-placed entry, hidden ones too:
	// hiding a member never moves it.
	const place = new Map(entries.map((e, i) => [e.key, i]))
	const placeOf = (g: Group) => g.all.reduce((m, e) => Math.min(m, place.get(e.key) ?? Infinity), Infinity)
	groups.sort((a, b) => placeOf(a) - placeOf(b))

	const legends: PlannedLegend[] = groups.map((g) => {
		const stored = g.all.find((e) => (titles[e.key] ?? "").trim() !== "")
		// Else a title stored under the shelf channel it belongs to, which
		// draws no entry of its own here (a ridgeline's Color: its curves).
		const shelfTitled = stored
			? undefined
			: g.all.flatMap((e) => shelfKeysOf(e, shelf)).find((ch) => (titles[ch] ?? "").trim() !== "")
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
			titleKey: stored?.key ?? shelfTitled ?? (g.entries[0] ?? g.all[0])?.key ?? "",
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

/** The key a legend's own settings are read from and written to (its box,
 *  its swatch): the first of its keys holding a stored setting — shown or
 *  hidden, so hiding a member never moves them — else its first shown
 *  entry. The same rule as its title (`titleKey`). */
export const legendStoreKey = (l: PlannedLegend, stored: (key: EntryKey) => boolean): EntryKey =>
	legendKeys(l).find(stored) ?? l.entries[0]?.key ?? l.titleKey

/** The key a legend's own box is stored under while legends are formatted
 *  separately (`legendConfig.perLegend`), and its measurements published
 *  (`legendBoxMeasures`): the Legend and the Legend panel both read it. */
export const legendBoxKey = (l: PlannedLegend, perLegend: Partial<Record<string, unknown>> | undefined): EntryKey =>
	legendStoreKey(l, (k) => perLegend?.[k] !== undefined)
