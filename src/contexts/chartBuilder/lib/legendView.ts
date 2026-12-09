/** What the Legend and Labels panels show about the legends — their
 *  "Legends shown" rows, their names, their title rows, whether "Combine
 *  legends" has anything to combine — read off the legend's own plan
 *  (`planLegendSectionList`), never worked out beside it. A legend the chart
 *  doesn't draw has no row, no title row and no box.
 *
 *  Pure: the store hands in the plan's runs (`store/legendPlan`). */

import { LEGEND_FRIENDLY_NAME, type LegendChannel } from "./labelsConfig"
import { sectionLegendKeys, sectionTitleKey, type LegendSectionList, type SectionInfo } from "./legendSections"
import { sizeSections, type PartsContext } from "./markParts"
import { PART_LEGEND_KEYS, partLegendLabel, type PartLegendKind, type PartLegendMember } from "./partLegend"
import { THICKNESS_LEGEND_KEYS, THICKNESS_STROKES } from "./thicknessLegend"

/** One "Legends shown" row: a legend as the chart draws it with nothing
 *  hidden, and the legend keys it shows. */
export type ShownRow = {
	/** The row's lead key: its first part. */
	key: LegendChannel
	/** The parts' names, "·"-joined ("Color · Shape"). */
	label: string
	/** A combined legend's several parts, else one. */
	parts: { key: LegendChannel; label: string }[]
}

/** One drawn legend's title row: every key it shows (its edits fan out to
 *  all, which keeps a combined legend's titles equal), and the text it
 *  heads with untouched where that is its variable's name rather than a
 *  channel's field (a mark legend: "Intervals", a part's variable). */
export type LegendTitleRow = {
	keys: LegendChannel[]
	section: SectionInfo
	/** The variable's name for a mark legend (interval, thickness, part);
	 *  null where the title follows the lead channel's field. */
	fallback: string | null
}

export type LegendView = {
	/** The legends drawn, in the order they draw. */
	sections: SectionInfo[]
	/** Slot legends that folded into another on their field. */
	coalescedSlots: LegendChannel[]
	/** Every legend key's name for this chart: a channel's ("Color"), a
	 *  part's for what varies ("Line color", "Point outline opacity"), a
	 *  stroke's ("Point outline thickness"). */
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

/** A section's variable, as combining groups by it. */
const variableOf = (s: SectionInfo): string =>
	s.kind === "single" || s.kind === "combined" ? (s.highlightField ?? s.field) : s.kind === "slot" ? s.field : s.highlightField

const partMembersOf = (s: SectionInfo): PartLegendMember[] =>
	s.kind === "part" ? s.members : s.kind === "combined" ? (s.parts ?? []) : []

export const legendView = (args: {
	/** As drawn. */
	drawn: LegendSectionList | null
	/** With nothing hidden and no user order. */
	open: LegendSectionList | null
	/** As `open`, uncombined. */
	openSeparate: LegendSectionList | null
	/** As drawn, uncombined. */
	separate: LegendSectionList | null
	parts: PartsContext | null
}): LegendView => {
	const { drawn, open, openSeparate, separate, parts } = args
	const sections = drawn?.sections ?? []

	// --- Names ---------------------------------------------------------------
	const names: Partial<Record<LegendChannel, string>> = { ...LEGEND_FRIENDLY_NAME }
	// A stroke's thickness, named for the chart's stroke.
	if (parts) {
		const sizes = sizeSections(parts)
		for (const stroke of THICKNESS_STROKES) {
			const title = sizes.find((s) => s.kind === stroke)?.title
			if (title) names[THICKNESS_LEGEND_KEYS[stroke]] = `${title} thickness`
		}
	}
	// A part's look, named for the part and what varies on it: every kind
	// of every legend on it, uncombined, where nothing folds away.
	const kinds = new Map<LegendChannel, { title: string; kinds: Set<PartLegendKind> }>()
	for (const s of openSeparate?.sections ?? [])
		for (const m of partMembersOf(s)) {
			const key = PART_LEGEND_KEYS[m.part]
			const entry = kinds.get(key) ?? { title: m.title, kinds: new Set<PartLegendKind>() }
			entry.kinds.add(m.kind)
			kinds.set(key, entry)
		}
	for (const [key, { title, kinds: k }] of kinds) names[key] = partLegendLabel(title, [...k])
	const nameOf = (key: LegendChannel): string => names[key] ?? key

	// --- Rows ------------------------------------------------------------------
	const rows: ShownRow[] = []
	const claimed = new Set<LegendChannel>()
	for (const s of open?.sections ?? []) {
		const keys = sectionLegendKeys(s).filter((k) => !claimed.has(k))
		for (const k of keys) claimed.add(k)
		const lead = keys[0]
		if (lead === undefined) continue
		const rowParts = keys.map((key) => ({ key, label: nameOf(key) }))
		rows.push({ key: lead, label: rowParts.map((p) => p.label).join(" · "), parts: rowParts })
	}

	// --- Titles ----------------------------------------------------------------
	const titleClaimed = new Set<LegendChannel>()
	const titles: LegendTitleRow[] = []
	for (const s of sections) {
		const all = sectionLegendKeys(s)
		// The key the title is stored under leads, so a row writes and
		// reads the title the legend heads with.
		const lead = sectionTitleKey(s)
		const keys = [lead, ...all.filter((k) => k !== lead)].filter((k) => !titleClaimed.has(k))
		for (const k of keys) titleClaimed.add(k)
		if (keys.length === 0) continue
		titles.push({
			keys,
			section: s,
			fallback: s.kind === "interval" || s.kind === "thickness" || s.kind === "part" ? s.field : null,
		})
	}

	// --- Combining -------------------------------------------------------------
	const perVariable = new Map<string, number>()
	for (const s of separate?.sections ?? []) perVariable.set(variableOf(s), (perVariable.get(variableOf(s)) ?? 0) + 1)
	const combineOffered = [...perVariable.values()].some((n) => n >= 2)

	return {
		sections,
		coalescedSlots: drawn?.coalescedSlots ?? [],
		names,
		rows,
		titles,
		drawnKeys: new Set(sections.flatMap(sectionLegendKeys)),
		combineOffered,
	}
}
