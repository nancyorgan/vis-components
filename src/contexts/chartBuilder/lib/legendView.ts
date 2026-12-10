/** What the Legend and Labels panels show about the legends — their
 *  "Legends shown" rows and boxes, their names, their title rows, whether
 *  "Combine legends" has anything to combine — read off the legend's own
 *  plan (`lib/legend/plan`), never worked out beside it. A legend the chart
 *  doesn't draw has no row, no title row and no box.
 *
 *  Pure: the store hands in the plan's runs (`store/legendPlan`). */

import type { LegendChannel } from "./labelsConfig"
import { variableName } from "./legend/content"
import { legendKeyName } from "./legend/entryNames"
import { legendKeys, type LegendPlanV2, type PlannedLegend, type PlanEntry } from "./legend/plan"
import { sameVariable } from "./legend/sources"
import { sizeSections, type PartsContext } from "./markParts"

/** One "Legends shown" row: a legend as the chart draws it with nothing
 *  hidden, and a box per "Vary by" it shows. */
export type ShownRow = {
	/** The row's lead key: its first entry. */
	key: LegendChannel
	/** The entries' names, "·"-joined ("Color · Shape"). */
	label: string
	/** A box per entry: a combined legend's several, else one. */
	parts: { key: LegendChannel; label: string }[]
}

/** One drawn legend's title row: every key it shows (its edits fan out to
 *  all, which keeps a combined legend's titles equal), the key its title is
 *  read from first, and the text it heads with untouched (its variable's
 *  name). */
export type LegendTitleRow = {
	keys: LegendChannel[]
	legend: PlannedLegend
	fallback: string
}

export type LegendView = {
	/** The legends drawn, in the order they draw. */
	legends: PlannedLegend[]
	/** Every legend key's name for this chart: a channel's ("Color"), a
	 *  part's for what varies ("Line color", "Point outline thickness"), a
	 *  follower's with what it follows ("Line color (follows Color)"). */
	names: Partial<Record<LegendChannel, string>>
	/** The "Legends shown" rows, in the automatic order (no user order). */
	rows: ShownRow[]
	/** One title row per drawn legend. */
	titles: LegendTitleRow[]
	/** The legend keys drawn. */
	drawnKeys: ReadonlySet<LegendChannel>
	/** Some variable has two or more legends drawn uncombined: "Combine
	 *  legends with same variables" has something to combine. */
	combineOffered: boolean
}

const THICKNESS_STROKES = ["outline", "segment", "line", "intervalLine"] as const

export const legendView = (args: {
	/** As drawn. */
	drawn: LegendPlanV2 | null
	/** With nothing hidden and no user order. */
	open: LegendPlanV2 | null
	/** As drawn, uncombined. */
	separate: LegendPlanV2 | null
	parts: PartsContext | null
}): LegendView => {
	const { drawn, open, separate, parts } = args
	const legends = drawn?.legends ?? []

	// --- Names ---------------------------------------------------------------
	const names: Partial<Record<LegendChannel, string>> = {}
	// A stroke's thickness, named for the chart's stroke.
	const strokeTitle: Partial<Record<string, string>> = {}
	if (parts)
		for (const s of sizeSections(parts))
			if ((THICKNESS_STROKES as readonly string[]).includes(s.kind) && "title" in s && s.title)
				strokeTitle[s.kind] = s.title
	const baseName = (key: string): string => {
		const stroke = key.startsWith("thickness:") ? key.slice("thickness:".length) : null
		const title = stroke ? strokeTitle[stroke] : undefined
		return title ? `${title} thickness` : legendKeyName(key)
	}
	const all: PlanEntry[] = open?.entries ?? drawn?.entries ?? []
	for (const e of all)
		names[e.key as LegendChannel] = e.follows ? `${baseName(e.key)} (follows ${baseName(e.follows)})` : baseName(e.key)
	const nameOf = (key: string): string => names[key as LegendChannel] ?? baseName(key)

	// --- Rows ------------------------------------------------------------------
	// Planned with nothing hidden: a box switched off keeps its row and place.
	const rows: ShownRow[] = (open?.legends ?? []).map((l) => {
		const keys = legendKeys(l) as LegendChannel[]
		const rowParts = keys.map((key) => ({ key, label: nameOf(key) }))
		return {
			key: keys[0] ?? (l.titleKey as LegendChannel),
			label: rowParts.map((p) => p.label).join(" · "),
			parts: rowParts,
		}
	})

	// --- Titles ----------------------------------------------------------------
	// The key the title is read from leads, so a row writes and reads the
	// title the legend heads with; every other key it holds follows.
	const titles: LegendTitleRow[] = legends.map((l) => {
		const keys = legendKeys(l)
		return {
			keys: [l.titleKey, ...keys.filter((k) => k !== l.titleKey)] as LegendChannel[],
			legend: l,
			fallback: variableName(l.variable),
		}
	})

	// --- Combining -------------------------------------------------------------
	const perVariable: { v: PlannedLegend["variable"]; n: number }[] = []
	for (const l of separate?.legends ?? []) {
		const hit = perVariable.find((x) => sameVariable(x.v, l.variable))
		if (hit) hit.n += 1
		else perVariable.push({ v: l.variable, n: 1 })
	}

	return {
		legends,
		names,
		rows,
		titles,
		drawnKeys: new Set(legends.flatMap((l) => l.entries.map((e) => e.key as LegendChannel))),
		combineOffered: perVariable.some((x) => x.n >= 2),
	}
}
