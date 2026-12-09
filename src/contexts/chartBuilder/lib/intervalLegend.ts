/** The legend the intervals' two parts draw — "Encodings get legends".
 *
 * Whenever the Interval fill or the Interval line VARIES BY a variable — a
 * real one, or the derived "Intervals" (`lib/intervalsVariable`) — through a
 * menu whose encoding draws a legend for the points (Color, Opacity,
 * Saturation, Brightness, and Pattern: the fill's pattern, the line's
 * dash), the chart shows what it means: one section per variable, its
 * swatches drawn as the interval mark looks (a body for the fill, a line for
 * the line), titled by the variable ("Intervals" for the derived one). The
 * Interval line's thickness "Vary by" (Size → Interval line) is one more
 * member: each swatch's line draws at its level's thickness
 * (`lib/thicknessLegend`), and it counts by the thickness rule
 * (`thicknessVaries`: two levels differ and one is not at its untouched
 * thickness), so a "Vary by" just picked, seeded at the single value, adds
 * nothing.
 *
 * What counts as varying: an explicit pick only. Untouched, both parts
 * follow the Color variable (`defaultColorSlot` — the line in its colors,
 * the fill in their pale twins): the Color legend already decodes them, so
 * an untouched chart gains no section. A stored part is always an edit (the
 * menus store nothing that says only the default). A pattern or dash
 * "Vary by" counts once some level draws one (a level with no pick draws
 * plain / solid, so it encodes nothing).
 *
 * Combining — the slot legends' rule (the rug, the density curve): a part
 * on a variable another section already shows FOLDS into it while its
 * swatch rows are the same (an Interval line whose per-level colors are
 * Color's), so no duplicate is drawn; one whose colors differ keeps a
 * section of its own, placed right after that one, since it says something
 * the other doesn't ("Combine legends with same variables" off: never
 * folds). The fill and the line on ONE variable combine into one section,
 * each swatch drawing the body in the fill and outlined in the line, as a
 * density curve's fill and outline on one variable do. Each part keeps its
 * "Legends shown" toggle (`intervalFill`, `intervalLine`) and its title key.
 * Pure. */

import type { ChannelConfigs, HueConfig } from "./channelConfig"
import { intervalLineDashField } from "./intervalLineStyle"
import { partLookEntry, type LegendEntryKey } from "./legend/entryKeys"
import {
	intervalDrawsFill,
	intervalDrawsLine,
	type IntervalPlan,
	type IntervalThicknessTheme,
} from "./intervals"
import {
	INTERVALS_KEY,
	INTERVALS_LABEL,
	intervalLevels,
	intervalsActiveParts,
	type IntervalsSide,
} from "./intervalsVariable"
import {
	applyHueScale,
	makeBrightnessScale,
	makeHueScale,
	makeOpacityScale,
	makeSaturationScale,
} from "./scales"
import { intervalLineWidthLevels, thicknessVaries } from "./thicknessLegend"
import type { FieldType } from "./types"
import { uniqueValues } from "./uniqueFieldValues"

/** What a member varies. */
export type IntervalMemberKind = "color" | "opacity" | "saturation" | "brightness" | "pattern" | "dash" | "width"

/** One part's "Vary by" that draws a legend: the side it styles, what it
 * varies, and by which variable (null = Intervals). */
export type IntervalLegendMember = {
	side: IntervalsSide
	kind: IntervalMemberKind
	field: string | null
	/** A "width" member's thickness (px) by level — each level's key, as the
	 *  marks key it (Intervals: the interval's slot). */
	widths?: Record<string, number>
}

/** The key a side's legends were stored under before one key per "Vary
 *  by" (`lib/legend/entryKeys`). Read only — where an interval legend's
 *  swatch settings may still live. A member's own key is
 *  `intervalMemberEntry`. */
export const INTERVAL_LEGEND_KEYS = { fill: "intervalFill", line: "intervalLine" } as const

/** The key an interval legend member answers to — its "Legends shown"
 *  box, its title and its title's font: the "Vary by" that varies it
 *  (`color:intervalFill`, `pattern:intervalFill`, `dash:intervalLine`,
 *  `thickness:intervalLine`). */
export const intervalMemberEntry = (m: Pick<IntervalLegendMember, "side" | "kind">): LegendEntryKey => {
	const target = m.side === "fill" ? "intervalFill" : "intervalLine"
	if (m.kind === "width") return "thickness:intervalLine"
	if (m.kind === "dash") return "dash:intervalLine"
	if (m.kind === "pattern") return "pattern:intervalFill"
	return partLookEntry(m.kind, target)
}
export type IntervalLegendKey = LegendEntryKey

/** An interval legend section: one variable, the members varying by it. */
export type IntervalLegendGroup = {
	field: string | null
	members: IntervalLegendMember[]
}

const SLOT_OF = { fill: "intervalFill", line: "intervalLine" } as const

const hasPick = (map: Record<string, unknown> | undefined): boolean =>
	!!map && Object.values(map).some((v) => v !== undefined && v !== null && v !== "none" && v !== "")

/** Every part "Vary by" of the intervals that draws a legend, in the menus'
 * order (fill, then line; color, opacity, saturation, brightness, pattern /
 * dash, then the line's thickness). `stored` is the visual's own config (an
 * untouched part has no entry there), `patternField` the Pattern variable
 * (the Auto pattern / dash follows it). Nothing while no interval draws. */
export const intervalLegendMembers = (args: {
	plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles"> | null
	stored: ChannelConfigs
	patternField: string | null
	/** A variable's levels in the Size section's order, for the thickness
	 *  "Vary by" (`fieldLevels`). Omitted = no thickness member. */
	levelsOf?: (name: string) => string[]
	/** The theme's Interval line thickness defaults, for the thickness's
	 *  untouched levels (`intervalLineDefaultWidth`). */
	theme: IntervalThicknessTheme | null | undefined
}): IntervalLegendMember[] => {
	const { plan, stored, patternField, levelsOf, theme } = args
	if (!plan) return []
	const active = new Set(intervalsActiveParts(stored, plan))
	const out: IntervalLegendMember[] = []
	for (const side of ["fill", "line"] as const) {
		if (side === "fill" ? !intervalDrawsFill(plan.drawAs) : !intervalDrawsLine(plan.drawAs)) continue
		const key = SLOT_OF[side]
		const part = (p: string) => `${side}${p}` as Parameters<typeof active.has>[0]
		const color = stored.colorSlots?.[key]
		if (active.has(part("Color"))) out.push({ side, kind: "color", field: null })
		else if (color?.field) out.push({ side, kind: "color", field: color.field })
		const opacity = stored.opacitySlots?.[key]
		if (active.has(part("Opacity"))) out.push({ side, kind: "opacity", field: null })
		else if (opacity?.field) out.push({ side, kind: "opacity", field: opacity.field })
		for (const [kind, map] of [
			["saturation", "saturationSlots"],
			["brightness", "brightnessSlots"],
		] as const) {
			const slot = stored[map]?.[key]
			const name = kind === "saturation" ? "Saturation" : "Brightness"
			if (active.has(part(name))) out.push({ side, kind, field: null })
			else if (slot?.field) out.push({ side, kind, field: slot.field })
		}
		const pattern = stored.pattern
		if (side === "fill") {
			// A level with no pick draws plain: the pattern encodes something
			// only once some level has one.
			if (!hasPick(pattern?.intervalOverrides)) continue
			if (active.has("fillPattern")) out.push({ side, kind: "pattern", field: null })
			else {
				const varyBy = pattern?.intervalField
				const field = varyBy === undefined ? patternField : (varyBy ?? null)
				if (field && pattern?.intervalFieldSource === undefined)
					out.push({ side, kind: "pattern", field })
			}
		} else {
			if (hasPick(pattern?.intervalLineDashOverrides) || hasPick(pattern?.intervalLineCustomDashOverrides)) {
				if (active.has("lineDash")) out.push({ side, kind: "dash", field: null })
				else {
					const field = intervalLineDashField(pattern, patternField)
					if (field && pattern?.intervalLineFieldSource === undefined)
						out.push({ side, kind: "dash", field })
				}
			}
			// The thickness (Size → Interval line): once its levels differ.
			const width = levelsOf
				? intervalLineWidthLevels({
						plan,
						shape: stored.shape,
						byIntervals: active.has("lineWidth"),
						levelsOf,
						theme,
					})
				: null
			if (width && thicknessVaries(width.levels))
				out.push({
					side,
					kind: "width",
					field: width.field,
					widths: Object.fromEntries(width.levels.map((l) => [l.level, l.width])),
				})
		}
	}
	return out
}

/** The members grouped by variable, in first-seen order. */
export const groupIntervalLegendMembers = (
	members: readonly IntervalLegendMember[]
): IntervalLegendGroup[] => {
	const out: IntervalLegendGroup[] = []
	for (const m of members) {
		const group = out.find((g) => g.field === m.field)
		if (group) group.members.push(m)
		else out.push({ field: m.field, members: [m] })
	}
	return out
}

/** The levels an Intervals section lists (every interval that draws, in
 * stored order) with their names. */
export const intervalLegendLevels = (
	plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles"> | null
): { values: string[]; labels: Record<string, string> } => {
	const levels = intervalLevels(plan)
	const labels: Record<string, string> = {}
	for (const l of levels) labels[l.key] = l.label
	return { values: levels.map((l) => l.key), labels }
}

/** The Interval line's color says nothing in a section on another variable:
 *  while it varies by a variable (or by Intervals) that is not the
 *  section's, a line swatch draws in the neutral color — the dark legend
 *  stroke (`resolveLegendNeutralStroke`), or the visual's "Swatch color" —
 *  since a color there would claim a meaning it doesn't have. `lineSlot` is the RENDER config's (an untouched line follows
 *  Color's variable there). */
export const intervalLineColorNeutral = (
	lineSlot: { field?: string | null; measureSource?: string | null } | undefined,
	section: { field: string; byIntervals: boolean }
): boolean =>
	!!lineSlot &&
	(!!lineSlot.field || !!lineSlot.measureSource) &&
	!(section.byIntervals ? lineSlot.measureSource === "intervals" : lineSlot.field === section.field)

/** A section's field as the legend names it, and its hover key. */
export const intervalLegendField = (field: string | null): { field: string; highlightField: string } =>
	field === null
		? { field: INTERVALS_LABEL, highlightField: INTERVALS_KEY }
		: { field, highlightField: field }

/** What another section on the variable shows, for the fold test: its
 * categorical colors (hue) and opacity / saturation / brightness levels,
 * per level. */
export type SectionLook = {
	colors?: ReadonlyMap<string, string>
	opacity?: ReadonlyMap<string, number>
	saturation?: ReadonlyMap<string, number>
	brightness?: ReadonlyMap<string, number>
}

const colorRows = (
	values: readonly unknown[],
	type: FieldType,
	hue: HueConfig | undefined,
	palette: readonly string[] | null | undefined
): Map<string, string> | null => {
	const scale = makeHueScale([...values], type, hue, palette ?? undefined)
	if (scale.kind !== "categorical") return null
	const out = new Map<string, string>()
	for (const v of uniqueValues([...values], { type })) {
		const c = applyHueScale(scale, v, type)
		if (c) out.set(v, c)
	}
	return out
}

const sameRows = <V>(a: ReadonlyMap<string, V> | null | undefined, b: ReadonlyMap<string, V> | null | undefined) =>
	!!a && !!b && a.size === b.size && [...a].every(([k, v]) => b.get(k) === v)

/** The look of a point section on a variable — Color's colors, and the
 * Opacity / Saturation / Brightness levels it composes — from the channel
 * configs, as `CombinedGroupLegend` draws them. Categorical / ordinal only;
 * a gradient never folds. */
export const pointSectionLook = (args: {
	channels: readonly string[]
	values: readonly unknown[]
	type: FieldType
	configs: ChannelConfigs
}): SectionLook => {
	const { channels, values, type, configs } = args
	if (type === "quantitative" || type === "temporal") return {}
	const look: SectionLook = {}
	if (channels.includes("hue")) {
		const rows = colorRows(
			values,
			type,
			configs.hue,
			type === "ordinal" ? (configs.ordinalPalette ?? configs.categoricalPalette) : configs.categoricalPalette
		)
		if (rows) look.colors = rows
	}
	const levelRows = (scale: (v: never) => number | null) => {
		const out = new Map<string, number>()
		for (const v of uniqueValues([...values], { type })) {
			const n = scale(v as never)
			if (n !== null && n !== undefined) out.set(v, n)
		}
		return out
	}
	if (channels.includes("opacity")) look.opacity = levelRows(makeOpacityScale([...values], type, configs.opacity))
	if (channels.includes("saturation"))
		look.saturation = levelRows(makeSaturationScale([...values], type, configs.saturation))
	if (channels.includes("brightness"))
		look.brightness = levelRows(makeBrightnessScale([...values], type, configs.brightness))
	return look
}

/** A member the reader already decodes from `look` (the section on its
 * variable): the same per-level colors, opacities or levels. A pattern or
 * dash is the part's own picks, never the points', so it never folds. */
export const intervalMemberFolds = (args: {
	member: IntervalLegendMember
	look: SectionLook
	values: readonly unknown[]
	type: FieldType
	/** RENDER configs (the parts' palettes, linked by position to Color's). */
	configs: ChannelConfigs
}): boolean => {
	const { member, look, values, type, configs } = args
	if (member.field === null || type === "quantitative" || type === "temporal") return false
	const key = SLOT_OF[member.side]
	switch (member.kind) {
		case "color": {
			const slot = configs.colorSlots?.[key]
			if (!slot || (slot.colorRules?.length ?? 0) > 0) return false
			return sameRows(colorRows(values, type, slot.hue, slot.palette), look.colors)
		}
		case "opacity": {
			const slot = configs.opacitySlots?.[key]
			if (!slot || !look.opacity) return false
			const scale = makeOpacityScale([...values], type, slot.opacity)
			const rows = new Map<string, number>()
			for (const v of uniqueValues([...values], { type })) {
				const n = scale(v as never)
				if (n !== null && n !== undefined) rows.set(v, n)
			}
			return sameRows(rows, look.opacity)
		}
		case "saturation":
		case "brightness": {
			const map = member.kind === "saturation" ? "saturationSlots" : "brightnessSlots"
			const slot = configs[map]?.[key]
			const target = member.kind === "saturation" ? look.saturation : look.brightness
			if (!slot || !target) return false
			const make = member.kind === "saturation" ? makeSaturationScale : makeBrightnessScale
			const scale = make([...values], type, slot.range)
			const rows = new Map<string, number>()
			for (const v of uniqueValues([...values], { type })) {
				const n = scale(v as never)
				if (n !== null && n !== undefined) rows.set(v, n)
			}
			return sameRows(rows, target)
		}
		default:
			return false
	}
}
