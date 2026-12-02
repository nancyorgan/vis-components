import {
	MAX_INTERVALS,
	type ChannelConfigs,
	type IntervalConfig,
	type IntervalPair,
	type StoredIntervalDrawAs,
} from "./channelConfig"
import type { SpecProblem } from "./chartSpec"
import { INTERVAL_DRAW_AS_LABELS, intervalDrawAsOptions, isIntervalVariable, type IntervalAxis } from "./intervals"
import { intervalPairMoves, withIntervalsRekeyed } from "./intervalsVariable"
import { axisConfigFromTheme } from "./themeConfig"
import type { Encodings, FieldType, Theme, Visual } from "./types"

/** The Interval shelf row's two shapes, and the edits its panel makes.
 *
 *  The sidebar shows ONE "Interval" encoding. Its dropdown lists the
 *  quantitative variables plus a "Two variables…" entry: picking a variable
 *  maps the single ± variable (`encodings.interval`), picking "Two
 *  variables…" switches to ordered From / To pairs
 *  (`channelConfigs.interval.pairs`). These helpers are the only place the
 *  row's exclusivity rule lives — the ± variable and the pairs never
 *  coexist — so the renderer (`resolveIntervalPlan`) never has to
 *  arbitrate. Pairs are stored in the order given and never sorted. */

/** Sentinel option value for the Interval dropdown's "Two variables…"
 *  choice. Distinct from any field name and from "" (— none —). */
export const INTERVAL_PAIR_OPTION_VALUE = "__interval_pair__"

/** The two slices the row writes together. */
export type IntervalDraft = { encodings: Encodings; configs: ChannelConfigs }

/** Whether the row is on "Two variables…": any pair is stored, even one
 *  with nothing picked yet. */
export const intervalPairsMapped = (cfg: Pick<ChannelConfigs, "interval">): boolean =>
	(cfg.interval?.pairs?.length ?? 0) > 0

/** `cfg` with its interval config replaced; an empty one is removed, so a
 *  chart with no interval settings stores none. */
const withIntervalConfig = (cfg: ChannelConfigs, next: IntervalConfig): ChannelConfigs => {
	const clean: IntervalConfig = { ...next }
	if (clean.pairs !== undefined && clean.pairs.length === 0) delete clean.pairs
	if (clean.drawAs === undefined) delete clean.drawAs
	if (Object.keys(clean).length > 0) return { ...cfg, interval: clean }
	const { interval: _gone, ...rest } = cfg
	return rest
}

const pairsOf = (cfg: ChannelConfigs): IntervalPair[] => cfg.interval?.pairs ?? []

/** One variable (or none) as the ± interval; the pairs are cleared. The
 *  Draw-as pick stays. */
export const withSingleInterval = (d: IntervalDraft, field: string | null): IntervalDraft => ({
	encodings: { ...d.encodings, interval: { field } },
	configs: intervalPairsMapped(d.configs)
		? withIntervalConfig(d.configs, { ...d.configs.interval, pairs: [] })
		: d.configs,
})

/** Enter "Two variables…": the ± variable is cleared and, while no pair is
 *  stored, one empty pair waits for its picks. Already in pairs → the
 *  pairs are unchanged. */
export const withIntervalPairsEntered = (d: IntervalDraft): IntervalDraft => ({
	encodings: d.encodings.interval?.field ? { ...d.encodings, interval: { field: null } } : d.encodings,
	configs: intervalPairsMapped(d.configs)
		? d.configs
		: withIntervalConfig(d.configs, { ...d.configs.interval, pairs: [{ from: null, to: null }] }),
})

/** Set one side of pair `index`. Picking the variable the other side holds
 *  moves it (one variable can't be both ends). An index with no pair is a
 *  no-op. */
export const withIntervalPairSide = (
	cfg: ChannelConfigs,
	index: number,
	side: "from" | "to",
	field: string | null
): ChannelConfigs => {
	const pairs = pairsOf(cfg)
	const pair = pairs[index]
	if (!pair) return cfg
	const other = side === "from" ? "to" : "from"
	const next: IntervalPair = {
		...pair,
		[side]: field,
		[other]: field !== null && pair[other] === field ? null : pair[other],
	}
	return withIntervalConfig(cfg, {
		...cfg.interval,
		pairs: pairs.map((p, i) => (i === index ? next : p)),
	})
}

/** "+ Add interval": one more empty pair, up to `MAX_INTERVALS`. */
export const withIntervalPairAdded = (cfg: ChannelConfigs): ChannelConfigs => {
	const pairs = pairsOf(cfg)
	if (pairs.length >= MAX_INTERVALS) return cfg
	return withIntervalConfig(cfg, { ...cfg.interval, pairs: [...pairs, { from: null, to: null }] })
}

/** Remove pair `index`; the rest keep their order (and so move up a role).
 *  Removing the last one leaves "Two variables…". A part varying by
 *  "Intervals" keeps each remaining interval's picks with it (they move up a
 *  slot too) and drops the removed one's (`withIntervalsRekeyed`). */
export const withIntervalPairRemoved = (cfg: ChannelConfigs, index: number): ChannelConfigs => {
	const pairs = pairsOf(cfg)
	if (index < 0 || index >= pairs.length) return cfg
	const moves = new Map<number, number>()
	pairs.forEach((_p, i) => {
		if (i !== index) moves.set(i, i < index ? i : i - 1)
	})
	return withIntervalsRekeyed(
		withIntervalConfig(cfg, { ...cfg.interval, pairs: pairs.filter((_, i) => i !== index) }),
		moves
	)
}

/** The Draw-as pick. */
export const withIntervalDrawAs = (cfg: ChannelConfigs, drawAs: StoredIntervalDrawAs): ChannelConfigs =>
	withIntervalConfig(cfg, { ...cfg.interval, drawAs })

/** No Draw-as pick: the intervals draw as their untouched default. */
export const withIntervalDrawAsCleared = (cfg: ChannelConfigs): ChannelConfigs =>
	cfg.interval?.drawAs === undefined ? cfg : withIntervalConfig(cfg, { ...cfg.interval, drawAs: undefined })

/** A whole Interval row written in one go — what a quick start of
 *  summarised data installs — through the row's own edits, so it is
 *  exactly what a user's picks make: a ± variable (`withSingleInterval`),
 *  or "Two variables…" (`withIntervalPairsEntered`) with each pair's From
 *  and To picked in order and "+ Add interval" for each one after the
 *  first, so the pairs land in their slots (the first a box's body, the
 *  inner band, the thick bar). Then the Draw-as pick, when given; absent
 *  leaves the untouched default. Pairs past `MAX_INTERVALS` are dropped,
 *  as the panel's "+ Add interval" stops there. */
export const withIntervalSummary = (
	d: IntervalDraft,
	intervals: { amount: string } | { pairs: ReadonlyArray<{ from: string; to: string }> },
	drawAs?: StoredIntervalDrawAs
): IntervalDraft => {
	let draft: IntervalDraft
	if ("amount" in intervals) draft = withSingleInterval(d, intervals.amount)
	else {
		draft = withIntervalPairsEntered(d)
		let configs = draft.configs
		intervals.pairs.slice(0, MAX_INTERVALS).forEach((pair, i) => {
			if (i > 0) configs = withIntervalPairAdded(configs)
			configs = withIntervalPairSide(configs, i, "from", pair.from)
			configs = withIntervalPairSide(configs, i, "to", pair.to)
		})
		draft = { ...draft, configs }
	}
	return drawAs ? { ...draft, configs: withIntervalDrawAs(draft.configs, drawAs) } : draft
}

/** The Width slider (Box, Bars, Ticks, and the error bars' caps): the
 *  measure axis's box width scale, the same one its computed box overlay
 *  reads. An axis with no config yet starts from the theme's, as the axis
 *  panel's own edits do. */
export const withIntervalWidth = (
	cfg: ChannelConfigs,
	axis: IntervalAxis,
	scale: number,
	theme: Theme
): ChannelConfigs => {
	const base = { ...axisConfigFromTheme(theme, axis), ...cfg[axis] }
	return {
		...cfg,
		[axis]: { ...base, distributionOverlay: { ...base.distributionOverlay, boxWidthScale: scale } },
	}
}

const quoted = (list: readonly string[]) => list.map((s) => `"${s}"`).join(", ")

/** A settings patch to `channelConfigs.interval`, as the panel applies it:
 *  sent pairs (a list `next` holds anew) clear the ± variable, and each
 *  picked side must be a quantitative variable, at most `MAX_INTERVALS`; a
 *  newly picked Draw as must fit the intervals. `typeOf` gives a field's
 *  effective type (undefined = no such field). */
export const intervalSettingsEffects = (
	prev: Visual,
	next: Visual,
	typeOf: (f: string) => FieldType | undefined
): { visual: Visual; problems: SpecProblem[] } => {
	const problems: SpecProblem[] = []
	const bad = (path: string, message: string) => problems.push({ path, message })
	let visual = next
	const pairs = next.channelConfigs.interval?.pairs
	const pairsSent = pairs !== undefined && pairs !== prev.channelConfigs?.interval?.pairs
	if (pairsSent) {
		if (pairs.length > MAX_INTERVALS)
			bad("channelConfigs.interval.pairs", `a chart draws at most ${MAX_INTERVALS} intervals; ${pairs.length} were sent`)
		pairs.forEach((p, i) => {
			for (const side of ["from", "to"] as const) {
				const field = p[side]
				if (field === null || field === undefined) continue
				const type = typeOf(field)
				if (type === undefined)
					bad(`channelConfigs.interval.pairs[${i}].${side}`, `no field "${field}"`)
				else if (!isIntervalVariable(type))
					bad(
						`channelConfigs.interval.pairs[${i}].${side}`,
						`an interval takes a quantitative variable; "${field}" is ${type}`
					)
			}
			if (p.from && p.from === p.to)
				bad(`channelConfigs.interval.pairs[${i}]`, `"from" and "to" are both "${p.from}"; an interval runs between two variables`)
		})
		// A part varying by "Intervals" keeps each interval's picks with its
		// pair wherever the sent list moved it (`intervalPairMoves`); a pair
		// that is gone takes its picks with it.
		const before = prev.channelConfigs?.interval?.pairs ?? []
		if (before.length > 0)
			visual = {
				...visual,
				channelConfigs: withIntervalsRekeyed(visual.channelConfigs, intervalPairMoves(before, pairs)),
			}
		// What the row's "Two variables…" pick does (the pairs are already
		// there, so only the ± variable changes).
		if (pairs.length > 0)
			visual = {
				...visual,
				encodings: withIntervalPairsEntered({ encodings: visual.encodings, configs: visual.channelConfigs })
					.encodings,
			}
	}
	const drawAs = next.channelConfigs.interval?.drawAs
	if (drawAs !== undefined && drawAs !== prev.channelConfigs?.interval?.drawAs) {
		const options = intervalDrawAsOptions(visual.encodings, visual.channelConfigs)
		if (!options.includes(drawAs))
			bad(
				"channelConfigs.interval.drawAs",
				options.length === 1 && options[0] === "band"
					? `with "connection" mapped an interval always draws as a band`
					: `"${drawAs}" (${INTERVAL_DRAW_AS_LABELS[drawAs]}) doesn't fit these intervals; they draw as ${quoted(options)} (Segment needs a From / To pair, Ticks two)`
			)
	}
	return { visual, problems }
}
