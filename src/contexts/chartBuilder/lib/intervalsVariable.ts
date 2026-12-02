/** "Intervals": the derived variable whose levels are a chart's intervals.
 *
 * With two or three From / To pairs, each interval is its own unit — a fan
 * chart's inner and outer band, a thick and a thin error bar, a box's body
 * and its whiskers, the Ticks' open / close ticks and their high–low line.
 * The intervals' two parts (the Interval fill and the Interval line) can vary
 * by "Intervals" wherever they can vary by a variable: Color, Opacity,
 * Saturation, Brightness, Pattern (the fill's pattern, the line's dash) and
 * Size (the line's thickness). Each level takes its own pick through the
 * same per-value controls a categorical variable gets.
 *
 * LEVELS — one per interval that draws the part, in stored order
 * (`intervalLevels`), NAMED FROM THE DATA: the pair's variables, "from – to"
 * ("ci_low – ci_high"). The name is derived at read time and never stored.
 * The entry is offered only while two or more intervals draw the part
 * (`intervalsOffered`): with one there is nothing to tell apart. A box's
 * body is its only interval with a fill, so under Box the Interval fill
 * never offers it; the Ticks' and the box's Interval line do.
 *
 * STORAGE — a structured marker, `measureSource: "intervals"`, with the
 * part's field null, never a field name (`intervalFieldSource` /
 * `intervalLineFieldSource` on the pattern config, beside its field keys;
 * `intervalLineWidthMeasureSource` on the shape config). Per-level picks are
 * keyed by the interval's STABLE SLOT — its position in
 * `channelConfigs.interval.pairs` ("0", "1", "2", `intervalLevelKey`) — in
 * the part's existing per-value map, exactly as a category's are. A slot is
 * not a user value, so nothing is ever joined from the pair's two names; it
 * is the identity the app already gives an interval (the panel's
 * "Interval N", its role). So:
 *  - renaming either variable changes only the displayed name;
 *  - editing a side keeps the interval's picks (it is still Interval N);
 *  - removing an interval drops its picks and moves the ones after it up a
 *    slot with their interval (`withIntervalsRekeyed`), as a settings patch
 *    that rewrites the pairs does (`intervalPairMoves`).
 *
 * LAPSING — a pick that stops applying (fewer than two intervals draw the
 * part, or none draw at all) is kept, stays listed so it shows and can be
 * cleared, and draws as unmapped; its control says why in one line.
 *
 * What a pick stores is ONE function (`withIntervalsPartPicked`), run by the
 * panels and by a settings patch (`lib/settingEffects.ts`) alike. Pure: no
 * store, no React (programs import it through `chartSpec`). The scales the
 * renderer draws with live in `./intervalsScales`. */

import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_OPACITY_CATEGORICAL,
	DEFAULT_PATTERN_CONFIG,
	DEFAULT_SATURATION_CONFIG,
	DEFAULT_SHAPE_CONFIG,
	type ChannelConfigs,
	type ColorSlotConfig,
	type IntervalDrawAs,
	type IntervalPair,
	type ModulationSlotConfig,
	type OpacitySlotConfig,
	type PatternConfig,
	type ShapeConfig,
} from "./channelConfig"
import {
	INTERVAL_THICK_STROKE_FACTOR,
	intervalFillDefaultOpacity,
	resolveIntervalLineWidth,
	type IntervalPlan,
	type IntervalRole,
	type IntervalThicknessTheme,
} from "./intervals"
import { seedColorSlot } from "./seedColorSlot"
import { patternConfigFromTheme, shapeConfigFromTheme } from "./themeConfig"
import type { Theme } from "./types"

export type IntervalsSource = "intervals"

/** The stored marker. */
export const INTERVALS_SOURCE: IntervalsSource = "intervals"

/** Reserved `<select>` option value — prefixed so it can't collide with a
 * column name; onChange handlers compare against it BEFORE treating the
 * value as a field name (as `INTERVAL_ENDS_OPTION_VALUE`). */
export const INTERVALS_OPTION_VALUE = "__intervals__"

/** The entry's name in the dropdowns, and its legend's default title. */
export const INTERVALS_LABEL = "Intervals"

/** The in-memory key a mark's stand-in row carries its interval's level
 * under (`intervalRow`), which the part scales read and the legend's hover
 * publishes. The leading NUL keeps it apart from every column name, so a
 * row without it (a point, a line) reads a legend hover on it as "not
 * mine". Never stored. */
export const INTERVALS_KEY = "\u0000intervals"

/** Every "Vary by" of the intervals' two parts that offers the entry. */
export const INTERVALS_PARTS = [
	"fillColor",
	"lineColor",
	"fillOpacity",
	"lineOpacity",
	"fillSaturation",
	"lineSaturation",
	"fillBrightness",
	"lineBrightness",
	"fillPattern",
	"lineDash",
	"lineWidth",
] as const
export type IntervalsPart = (typeof INTERVALS_PARTS)[number]

/** Which of the two parts a "Vary by" styles. */
export type IntervalsSide = "fill" | "line"

export const intervalsPartSide = (part: IntervalsPart): IntervalsSide =>
	part.startsWith("fill") ? "fill" : "line"

/** One level: an interval that draws the part. */
export type IntervalLevel = {
	/** The stored key of its per-level picks (`intervalLevelKey`). */
	key: string
	/** Its name, from the data: "from – to". Display only. */
	label: string
	/** Its position in `channelConfigs.interval.pairs`. */
	slot: number
	/** What it draws as (`intervalRoles`). */
	role: IntervalRole
	from: string
	to: string
}

/** The stored key of the interval at `slot` (its position in the pairs). */
export const intervalLevelKey = (slot: number): string => String(slot)

/** An interval's name, from its variables. */
export const intervalLevelLabel = (from: string, to: string): string => `${from} – ${to}`

/** The interval in `role` draws a BODY under `drawAs` — what the Interval
 * fill styles: every band and bar, and a box's body (its whiskers have no
 * fill). */
export const intervalRoleDrawsBody = (drawAs: IntervalDrawAs, role: IntervalRole): boolean =>
	role !== "unused" && (drawAs === "band" || drawAs === "bars" || role === "body")

/** The interval in `role` draws a STROKE under `drawAs` — what the Interval
 * line styles: every one but a band's (an outline, an error bar, a segment's
 * line, a box's whiskers, the ticks). */
export const intervalRoleDrawsStroke = (drawAs: IntervalDrawAs, role: IntervalRole): boolean =>
	role !== "unused" && drawAs !== "band"

/** The levels: each interval that draws, in stored order — while `side` is
 * given, only those that draw that part. A ± interval has no From and To and
 * is never a level; a pair that draws nothing (a side missing) is none. */
export const intervalLevels = (
	plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles"> | null | undefined,
	side?: IntervalsSide
): IntervalLevel[] => {
	if (!plan) return []
	const out: IntervalLevel[] = []
	plan.specs.forEach((spec, k) => {
		if (spec.kind !== "pair") return
		const role = plan.roles[k] ?? "unused"
		if (role === "unused") return
		if (side === "fill" && !intervalRoleDrawsBody(plan.drawAs, role)) return
		if (side === "line" && !intervalRoleDrawsStroke(plan.drawAs, role)) return
		out.push({
			key: intervalLevelKey(spec.index),
			label: intervalLevelLabel(spec.from, spec.to),
			slot: spec.index,
			role,
			from: spec.from,
			to: spec.to,
		})
	})
	return out
}

/** The levels a part's "Vary by" lists. */
export const intervalsPartLevels = (
	plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles"> | null | undefined,
	part: IntervalsPart
): IntervalLevel[] => intervalLevels(plan, intervalsPartSide(part))

/** The entry is offered on `part`: two or more intervals draw it. */
export const intervalsOffered = (
	plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles"> | null | undefined,
	part: IntervalsPart
): boolean => intervalsPartLevels(plan, part).length >= 2

/** Whether a part's "Vary by" holds the Intervals marker. */
export const intervalsPartSourceOf = (configs: ChannelConfigs, part: IntervalsPart): boolean => {
	switch (part) {
		case "fillColor":
			return configs.colorSlots?.intervalFill?.measureSource === INTERVALS_SOURCE
		case "lineColor":
			return configs.colorSlots?.intervalLine?.measureSource === INTERVALS_SOURCE
		case "fillOpacity":
			return configs.opacitySlots?.intervalFill?.measureSource === INTERVALS_SOURCE
		case "lineOpacity":
			return configs.opacitySlots?.intervalLine?.measureSource === INTERVALS_SOURCE
		case "fillSaturation":
			return configs.saturationSlots?.intervalFill?.measureSource === INTERVALS_SOURCE
		case "lineSaturation":
			return configs.saturationSlots?.intervalLine?.measureSource === INTERVALS_SOURCE
		case "fillBrightness":
			return configs.brightnessSlots?.intervalFill?.measureSource === INTERVALS_SOURCE
		case "lineBrightness":
			return configs.brightnessSlots?.intervalLine?.measureSource === INTERVALS_SOURCE
		case "fillPattern":
			return configs.pattern?.intervalFieldSource === INTERVALS_SOURCE
		case "lineDash":
			return configs.pattern?.intervalLineFieldSource === INTERVALS_SOURCE
		case "lineWidth":
			return configs.shape?.intervalLineWidthMeasureSource === INTERVALS_SOURCE
	}
}

/** The parts varying by Intervals now: picked, and two or more intervals
 * draw the part. */
export const intervalsActiveParts = (
	configs: ChannelConfigs,
	plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles"> | null | undefined
): IntervalsPart[] =>
	INTERVALS_PARTS.filter((part) => intervalsPartSourceOf(configs, part) && intervalsOffered(plan, part))

/** Picked, but fewer than two intervals draw the part: kept, changing
 * nothing. */
export const intervalsPartLapsed = (
	configs: ChannelConfigs,
	part: IntervalsPart,
	plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles"> | null | undefined
): boolean => intervalsPartSourceOf(configs, part) && !intervalsOffered(plan, part)

/** The dropdown entry a part's "Vary by" offers: while two or more
 * intervals draw it, or while it holds the pick (so it shows and can be
 * cleared after it lapses). */
export const intervalsOptions = (
	configs: ChannelConfigs,
	part: IntervalsPart,
	plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles"> | null | undefined
): Array<{ value: string; label: string }> =>
	intervalsOffered(plan, part) || intervalsPartSourceOf(configs, part)
		? [{ value: INTERVALS_OPTION_VALUE, label: INTERVALS_LABEL }]
		: []

const LAPSED_WHAT: Record<IntervalsPart, string> = {
	fillColor: "a color",
	lineColor: "a color",
	fillOpacity: "an opacity",
	lineOpacity: "an opacity",
	fillSaturation: "a saturation",
	lineSaturation: "a saturation",
	fillBrightness: "a brightness",
	lineBrightness: "a brightness",
	fillPattern: "a pattern",
	lineDash: "a dash",
	lineWidth: "a thickness",
}

/** What a control says while its Intervals pick changes nothing. */
export const intervalsLapsedHelp = (part: IntervalsPart): string =>
	intervalsPartSide(part) === "fill"
		? `Intervals gives each interval's body ${LAPSED_WHAT[part]} of its own. It changes nothing until two or more intervals draw a body (a band, bars, or a box's body).`
		: `Intervals gives each interval's line ${LAPSED_WHAT[part]} of its own. It changes nothing until two or more intervals draw a line.`

/** A saturation / brightness range when no theme is at hand to seed one. */
const DEFAULT_MODULATION_RANGE = { min: DEFAULT_SATURATION_CONFIG.min, max: DEFAULT_SATURATION_CONFIG.max }

type SlotKey = "intervalFill" | "intervalLine"

const slotKeyOf = (part: IntervalsPart): SlotKey =>
	intervalsPartSide(part) === "fill" ? "intervalFill" : "intervalLine"

/** One interval's thickness when the Interval line varies by Intervals and
 * the level has none of its own: the single thickness — but a thick error
 * bar's 2.5 ×, so the untouched look stays (the factor is then that
 * level's default, not a rule on top of it). */
export const intervalLevelDefaultWidth = (
	shape: Pick<ShapeConfig, "intervalLineWidth"> | undefined,
	drawAs: IntervalDrawAs | null | undefined,
	role: IntervalRole,
	theme: IntervalThicknessTheme | null | undefined
): number => {
	const single = resolveIntervalLineWidth(shape, drawAs, theme)
	return role === "thick" ? single * INTERVAL_THICK_STROKE_FACTOR : single
}

/** The pick on a part's "Vary by": the marker set and the field cleared (one
 * choice), seeded as the menu seeds a categorical variable there — a
 * categorical palette (the theme's fill palette for the Interval fill),
 * the categorical opacity scale, the theme's saturation / brightness range,
 * no pattern or dash picked yet, and no thickness of a level's own (each
 * draws its untouched one, `intervalLevelDefaultWidth`). The ONE function
 * the panels and a settings patch run. `singleColor` is the color the part
 * shows while it varies by nothing (kept for when it lapses). */
export const withIntervalsPartPicked = (
	configs: ChannelConfigs,
	part: IntervalsPart,
	opts: {
		plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles"> | null | undefined
		theme?: Theme
		singleColor?: string
	}
): ChannelConfigs => {
	const { plan, theme } = opts
	const key = slotKeyOf(part)
	const drawAs = plan?.drawAs ?? null
	if (part === "fillColor" || part === "lineColor") {
		const existing = configs.colorSlots?.[key]
		const seeded = theme
			? seedColorSlot(INTERVALS_KEY, "categorical", theme, part === "fillColor" ? "fill" : "categorical")
			: { hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} } }
		const next: ColorSlotConfig = {
			singleColor: existing?.singleColor ?? opts.singleColor ?? theme?.defaultFill ?? "#888888",
			...(existing?.colorRules ? { colorRules: existing.colorRules } : {}),
			...seeded,
			field: null,
			measureSource: INTERVALS_SOURCE,
		}
		return { ...configs, colorSlots: { ...configs.colorSlots, [key]: next } }
	}
	if (part === "fillOpacity" || part === "lineOpacity") {
		const existing = configs.opacitySlots?.[key]
		const next: OpacitySlotConfig = {
			...existing,
			field: null,
			level: existing?.level ?? (key === "intervalFill" ? intervalFillDefaultOpacity(drawAs) : 1),
			opacity: DEFAULT_OPACITY_CATEGORICAL,
			measureSource: INTERVALS_SOURCE,
		}
		return { ...configs, opacitySlots: { ...configs.opacitySlots, [key]: next } }
	}
	if (
		part === "fillSaturation" ||
		part === "lineSaturation" ||
		part === "fillBrightness" ||
		part === "lineBrightness"
	) {
		const channel = part.endsWith("Saturation") ? "saturation" : "brightness"
		const map = channel === "saturation" ? "saturationSlots" : "brightnessSlots"
		const existing = configs[map]?.[key]
		const next: ModulationSlotConfig = {
			...existing,
			field: null,
			level: existing?.level ?? null,
			range: theme
				? { min: theme[`${channel}Min`], max: theme[`${channel}Max`] }
				: (existing?.range ?? DEFAULT_MODULATION_RANGE),
			measureSource: INTERVALS_SOURCE,
		}
		return { ...configs, [map]: { ...configs[map], [key]: next } }
	}
	if (part === "fillPattern" || part === "lineDash") {
		const pattern: PatternConfig = {
			...(theme ? patternConfigFromTheme(theme) : DEFAULT_PATTERN_CONFIG),
			...configs.pattern,
		}
		return {
			...configs,
			pattern:
				part === "fillPattern"
					? { ...pattern, intervalField: null, intervalFieldSource: INTERVALS_SOURCE }
					: { ...pattern, intervalLineField: null, intervalLineFieldSource: INTERVALS_SOURCE },
		}
	}
	// lineWidth: no thickness stored per level until one is edited — each
	// level draws (and its row shows) its untouched one,
	// `intervalLevelDefaultWidth`, which follows the Draw as: a seeded 2.5 ×
	// would stay a box's outline after a switch from error bars.
	const shape: ShapeConfig = {
		...(theme ? shapeConfigFromTheme(theme) : DEFAULT_SHAPE_CONFIG),
		...configs.shape,
	}
	return {
		...configs,
		shape: {
			...shape,
			intervalLineWidthField: null,
			intervalLineWidthMeasureSource: INTERVALS_SOURCE,
			intervalLineWidthByValue: {},
		},
	}
}

/** A part's Intervals pick undone — the marker dropped — as picking
 * "— none —" or a variable there undoes it (the caller then writes its own
 * pick). Same object when the part holds none. */
export const withoutIntervalsPart = (configs: ChannelConfigs, part: IntervalsPart): ChannelConfigs => {
	if (!intervalsPartSourceOf(configs, part)) return configs
	const key = slotKeyOf(part)
	const drop = <T extends { measureSource?: unknown }>(slot: T): T => {
		const { measureSource: _source, ...rest } = slot
		return rest as T
	}
	switch (part) {
		case "fillColor":
		case "lineColor": {
			const slot = configs.colorSlots?.[key]
			return slot ? { ...configs, colorSlots: { ...configs.colorSlots, [key]: drop(slot) } } : configs
		}
		case "fillOpacity":
		case "lineOpacity": {
			const slot = configs.opacitySlots?.[key]
			return slot ? { ...configs, opacitySlots: { ...configs.opacitySlots, [key]: drop(slot) } } : configs
		}
		case "fillSaturation":
		case "lineSaturation":
		case "fillBrightness":
		case "lineBrightness": {
			const map = part.endsWith("Saturation") ? "saturationSlots" : "brightnessSlots"
			const slot = configs[map]?.[key]
			return slot ? { ...configs, [map]: { ...configs[map], [key]: drop(slot) } } : configs
		}
		case "fillPattern": {
			const { intervalFieldSource: _source, ...pattern } = configs.pattern ?? DEFAULT_PATTERN_CONFIG
			return { ...configs, pattern }
		}
		case "lineDash": {
			const { intervalLineFieldSource: _source, ...pattern } = configs.pattern ?? DEFAULT_PATTERN_CONFIG
			return { ...configs, pattern }
		}
		case "lineWidth": {
			if (!configs.shape) return configs
			const { intervalLineWidthMeasureSource: _source, ...shape } = configs.shape
			return { ...configs, shape: { ...shape, intervalLineWidthByValue: {} } }
		}
	}
}

/** A mark's stand-in row: the row's own values plus its interval's level
 * under `INTERVALS_KEY`, so every part resolver reads the interval's pick. */
export const intervalRow = (row: Readonly<Record<string, unknown>>, slot: number): Record<string, unknown> => ({
	...row,
	[INTERVALS_KEY]: intervalLevelKey(slot),
})

/** The Interval line's drawn thickness for one interval of one row — the
 * ONE resolver for the strokes and for the geometry that clears them (a
 * label beside a thick error bar). `rowWidth` is the line's thickness for
 * the row (`intervalLineWidthResolver`: its single one, or its row's level
 * of a real variable); a thick error bar draws 2.5 × it. While the line's
 * thickness varies by Intervals (`byIntervals`), the interval's own level
 * REPLACES that: its stored thickness, else its untouched one
 * (`intervalLevelDefaultWidth`, the 2.5 × included). */
export const intervalStrokeWidth = (args: {
	shape: Pick<ShapeConfig, "intervalLineWidth" | "intervalLineWidthByValue"> | undefined
	drawAs: IntervalDrawAs
	byIntervals: boolean
	rowWidth: number
	slot: number
	role: IntervalRole
	/** The theme's thickness defaults (`intervalLineDefaultWidth`). */
	theme: IntervalThicknessTheme | null | undefined
}): number => {
	const { shape, drawAs, byIntervals, rowWidth, slot, role, theme } = args
	if (byIntervals)
		return (
			shape?.intervalLineWidthByValue?.[intervalLevelKey(slot)] ??
			intervalLevelDefaultWidth(shape, drawAs, role, theme)
		)
	return role === "thick" ? rowWidth * INTERVAL_THICK_STROKE_FACTOR : rowWidth
}

// ---------------------------------------------------------------------------
// Keeping picks with their interval
// ---------------------------------------------------------------------------

const samePair = (a: IntervalPair | undefined, b: IntervalPair | undefined): boolean =>
	!!a && !!b && a.from === b.from && a.to === b.to && (a.axis ?? null) === (b.axis ?? null)

/** Where each stored interval went when the pairs changed from `before` to
 * `after`: old slot → new slot. A pair still there (the same From and To)
 * keeps its picks wherever it moved; a slot whose pair was edited (no exact
 * match on either side) keeps its own; a pair that is gone has no entry,
 * and its picks go with it. */
export const intervalPairMoves = (
	before: readonly IntervalPair[],
	after: readonly IntervalPair[]
): Map<number, number> => {
	const moves = new Map<number, number>()
	const taken = new Set<number>()
	after.forEach((pair, to) => {
		const from = before.findIndex((p, i) => !moves.has(i) && samePair(p, pair))
		if (from >= 0) {
			moves.set(from, to)
			taken.add(to)
		}
	})
	after.forEach((_pair, to) => {
		if (taken.has(to) || moves.has(to) || to >= before.length) return
		moves.set(to, to)
		taken.add(to)
	})
	return moves
}

/** `map` with its interval keys moved (`moves`: old slot → new slot); keys
 * of no interval left are dropped. Same object when nothing moves. */
const rekeyMap = <V>(
	map: Record<string, V> | undefined,
	moves: ReadonlyMap<number, number>
): Record<string, V> | undefined => {
	if (!map) return map
	let changed = false
	const out: Record<string, V> = {}
	for (const [key, value] of Object.entries(map)) {
		const slot = Number(key)
		const to = Number.isInteger(slot) ? moves.get(slot) : undefined
		if (to === undefined) {
			changed = true
			continue
		}
		if (to !== slot) changed = true
		out[intervalLevelKey(to)] = value
	}
	return changed ? out : map
}

/** Every per-level map of a part varying by Intervals, with its keys
 * following their intervals (`moves`, from `intervalPairMoves`): the picks of
 * an interval that moved up a slot move with it, those of a removed one go.
 * Parts varying by anything else are untouched. Same object when nothing
 * moves. The interval edits (`withIntervalPairRemoved`) and a settings
 * patch's pairs run it. */
export const withIntervalsRekeyed = (
	configs: ChannelConfigs,
	moves: ReadonlyMap<number, number>
): ChannelConfigs => {
	let out = configs
	const on = (part: IntervalsPart) => intervalsPartSourceOf(configs, part)
	for (const key of ["intervalFill", "intervalLine"] as const) {
		const side: IntervalsSide = key === "intervalFill" ? "fill" : "line"
		const color = out.colorSlots?.[key]
		if (color && on(side === "fill" ? "fillColor" : "lineColor") && color.hue?.kind === "categorical") {
			const colors = rekeyMap(color.hue.colors, moves)
			if (colors !== color.hue.colors)
				out = { ...out, colorSlots: { ...out.colorSlots, [key]: { ...color, hue: { ...color.hue, colors: colors ?? {} } } } }
		}
		const opacity = out.opacitySlots?.[key]
		if (opacity && on(side === "fill" ? "fillOpacity" : "lineOpacity") && opacity.opacity?.kind === "categorical") {
			const overrides = rekeyMap(opacity.opacity.overrides, moves)
			if (overrides !== opacity.opacity.overrides)
				out = {
					...out,
					opacitySlots: {
						...out.opacitySlots,
						[key]: { ...opacity, opacity: { ...opacity.opacity, overrides: overrides ?? {} } },
					},
				}
		}
		for (const map of ["saturationSlots", "brightnessSlots"] as const) {
			const part: IntervalsPart =
				map === "saturationSlots"
					? side === "fill"
						? "fillSaturation"
						: "lineSaturation"
					: side === "fill"
						? "fillBrightness"
						: "lineBrightness"
			const slot = out[map]?.[key]
			const range = slot?.range
			if (!slot || !range || !on(part)) continue
			const overrides = rekeyMap(range.overrides, moves)
			if (overrides !== range.overrides)
				out = { ...out, [map]: { ...out[map], [key]: { ...slot, range: { ...range, overrides } } } }
		}
	}
	const pattern = out.pattern
	if (pattern && (on("fillPattern") || on("lineDash"))) {
		const next: PatternConfig = { ...pattern }
		let changed = false
		const move = <K extends keyof PatternConfig>(k: K) => {
			const before = pattern[k] as Record<string, unknown> | undefined
			const after = rekeyMap(before, moves)
			if (after !== before) {
				;(next as Record<string, unknown>)[k] = after
				changed = true
			}
		}
		if (on("fillPattern")) {
			move("intervalOverrides")
			move("intervalInkColors")
			move("intervalScales")
			move("intervalRotations")
		}
		if (on("lineDash")) {
			move("intervalLineDashOverrides")
			move("intervalLineCustomDashOverrides")
		}
		if (changed) out = { ...out, pattern: next }
	}
	const shape = out.shape
	if (shape && on("lineWidth")) {
		const byValue = rekeyMap(shape.intervalLineWidthByValue, moves)
		if (byValue !== shape.intervalLineWidthByValue) out = { ...out, shape: { ...shape, intervalLineWidthByValue: byValue } }
	}
	return out
}
