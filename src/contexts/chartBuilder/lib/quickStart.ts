import {
	DEFAULT_AXIS_CONFIG,
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	DEFAULT_HISTOGRAM_CONFIG,
	DEFAULT_LENGTH_CONFIG,
	type AxisConfig,
	type ChannelConfigs,
} from "./channelConfig"
import { withAreaPaletteDefaults, withoutAreaPaletteDefaults } from "./connectionEdits"
import type {
	DetectedGeoLevel,
	GeoFieldDetection,
} from "./geo/detectGeoFields"
import { buildQuantHueConfigFromTheme } from "./hueDefaults"
import { withIntervalDrawAs, withIntervalSummary } from "./intervalEncoding"
import { withIntervalEndsPicked } from "./intervalEnds"
import {
	summaryCenter,
	summaryFields,
	summaryIntervals,
	type IntervalDetection,
	type IntervalSummary,
} from "./intervalSummaries"
import { DEFAULT_MAP_CONFIG, type MapConfig } from "./mapConfig"
import type {
	QuickStartChartType,
	QuickStartIntervalReading,
	QuickStartVariation,
} from "./quickStartVariations"
import { QUICK_START_VARIATIONS } from "./quickStartVariations"
import type {
	DataLabelsEncodings,
	EncodingChannel,
	Encodings,
	Field,
	FieldType,
	Theme,
} from "./types"
import { emptyDataLabelsEncodings, emptyEncodings } from "./types"

/** A successful field assignment for one channel. */
export type ChannelAssignment = {
	channel: EncodingChannel
	field: Field
}

/** Field types acceptable for an opportunistic hue assignment. Defined at
 * module scope (rather than per-call) so the Set stays constant across
 * repeated assignments. */
const CATEGORICAL_FILL_TYPES: readonly FieldType[] = ["categorical", "ordinal"]
const QUANTITATIVE_FILL_TYPES: readonly FieldType[] = [
	"quantitative",
	"ordinal",
]
/** Types that drive a CONTINUOUS (gradient) hue. Kept distinct from
 * `QUANTITATIVE_FILL_TYPES` (which includes ordinal) so an opportunistic
 * quantitative hue lands on a true gradient field, not an ordinal one that
 * reads better as a categorical palette. */
const CONTINUOUS_HUE_TYPES: readonly FieldType[] = ["quantitative", "temporal"]

/** Probability levers for the showcase fill — the single place to tune how
 * often the auto-gen reaches for each optional aesthetic. `0` = never, `1` =
 * always. Hue is always prioritized and `area` is always added on point
 * charts, so neither has a lever here. Pattern, opacity, brightness and
 * saturation are deliberately NOT showcase channels: the autogen never adds
 * them (a user maps them by hand). */
const AUTOGEN_FILL_WEIGHTS = {
	shape: 0.4,
	/** Chance that an opportunistic hue maps a QUANTITATIVE (gradient) field
	 * instead of a categorical (palette) one — so the autogen alternates
	 * between the two color modes. Falls back to whichever type the dataset
	 * actually has. */
	quantitativeHue: 0.4,
}

/** Per-family plan for the showcase fill (see `assignFields`). Channels are
 * NEVER required — the fill skips any with no eligible field and reuses
 * fields freely, so it never affects satisfiability.
 *   - `alwaysQuant`: filled every time (point size on point charts).
 *   - `rollShape`: roll `shape` (categorical glyphs) by its weight — only the
 *     families with free-standing point marks. */
const AESTHETIC_FILL: Record<
	QuickStartChartType,
	{
		alwaysQuant: readonly EncodingChannel[]
		rollShape: boolean
	}
> = {
	bar: { alwaysQuant: [], rollShape: false },
	// Combo: shape and area conflict with Length on the shelves.
	combo: { alwaysQuant: [], rollShape: false },
	scatter: { alwaysQuant: ["area"], rollShape: true },
	// Dumbbell requires shape + area in its own channels.
	dumbbell: { alwaysQuant: [], rollShape: false },
	line: { alwaysQuant: ["area"], rollShape: true },
	area: { alwaysQuant: [], rollShape: false },
	pie: { alwaysQuant: [], rollShape: false },
	radar: { alwaysQuant: [], rollShape: false },
	violin: { alwaysQuant: ["area"], rollShape: true },
	// Density curve: a single stroked/filled KDE line with no point marks.
	density: { alwaysQuant: [], rollShape: false },
	// Tile: glyph channels would flip it to scatter.
	tile: { alwaysQuant: [], rollShape: false },
	// Maps: the geo chart modes detect off which channels are mapped (an
	// `area` fill would flip a choropleth into a symbol map).
	map: { alwaysQuant: [], rollShape: false },
	// Hierarchy trees + flows: hue is seeded by the variation itself
	// (`hueMeasureSource` / `hueFrom`) and the size channel IS the required
	// `area`.
	circles: { alwaysQuant: [], rollShape: false },
	treemap: { alwaysQuant: [], rollShape: false },
	sunburst: { alwaysQuant: [], rollShape: false },
	sankey: { alwaysQuant: [], rollShape: false },
	chord: { alwaysQuant: [], rollShape: false },
	// Hexbin: cells on a lattice — no point glyphs; hue is the derived count.
	hexbin: { alwaysQuant: [], rollShape: false },
	// Interval readings of summarised data draw exactly the summary: no
	// random size or shape (and every interval reading skips the fill, in
	// the families above too).
	rangeBars: { alwaysQuant: [], rollShape: false },
	errorBars: { alwaysQuant: [], rollShape: false },
	lineBand: { alwaysQuant: [], rollShape: false },
	candlestick: { alwaysQuant: [], rollShape: false },
}

/** Resolve a field's effective type (user override if set, else the inferred
 * type). Extracted to keep the quick-start helpers free of the `effectiveType`
 * import, which requires a `Dataset` object — we operate on just the field
 * list. */
const effectiveTypeOf = (
	field: Field,
	overrides: Record<string, FieldType>
): FieldType => overrides[field.name] ?? field.inferredType

/** Return the variation's (channel, allowedTypes) entries ordered from most
 * restrictive (fewest allowed types) to least. Ordering the greedy match by
 * restrictiveness sidesteps the pathological case where a looser channel grabs
 * the only field a tighter channel could have accepted. */
const restrictiveFirst = (
	variation: QuickStartVariation
): Array<[EncodingChannel, readonly FieldType[]]> => {
	const entries = Object.entries(variation.channels) as Array<
		[EncodingChannel, readonly FieldType[] | undefined]
	>
	return entries
		.filter((e): e is [EncodingChannel, readonly FieldType[]] => !!e[1])
		.sort((a, b) => a[1].length - b[1].length)
}

/** Whether a summary fits an interval reading: a center when the reading
 * puts one on an axis, none when it leaves the other axis empty, an up /
 * down column when Color needs one. */
const summaryFitsReading = (
	summary: IntervalSummary,
	reading: QuickStartIntervalReading
): boolean => {
	if (!reading.summaries.includes(summary.kind)) return false
	if (reading.hue === "direction" && (summary.kind !== "ohlc" || summary.direction === null))
		return false
	if (summary.kind === "twoValues" || summary.kind === "ohlc") return !reading.center
	const center = summaryCenter(summary)
	return reading.center ? center !== null : center === null
}

/** The summary an interval reading draws: the first kind in its priority
 * list the data holds in a shape it fits, the first of that kind in
 * detection order. Deterministic — the satisfiability check, the scaffold
 * and the chart spec all call it and agree. Null when none fits. */
export const pickIntervalSummary = (
	reading: QuickStartIntervalReading,
	detection: IntervalDetection | null | undefined
): IntervalSummary | null => intervalSummariesFor(reading, detection)[0] ?? null

/** Every summary an interval reading could draw, in its priority order
 * (`pickIntervalSummary` takes the first): the ones the names found, by the
 * reading's kinds, then the ones found from the values alone, by the same —
 * a name-found summary always wins its reading. */
export const intervalSummariesFor = (
	reading: QuickStartIntervalReading,
	detection: IntervalDetection | null | undefined
): IntervalSummary[] => {
	if (!detection) return []
	const out: IntervalSummary[] = []
	for (const fromValues of [false, true]) {
		for (const kind of reading.summaries) {
			for (const s of detection.summaries) {
				if ((s.fromValues === true) !== fromValues) continue
				if (s.kind === kind && summaryFitsReading(s, reading)) out.push(s)
			}
		}
	}
	return out
}

/** The fields that can be a reading's category axis, in field order: row
 * keys of the reading's kind, never one of the summary's own columns. */
const intervalCategoryPool = (
	reading: QuickStartIntervalReading,
	detection: IntervalDetection,
	summary: IntervalSummary,
	fields: readonly Field[],
	overrides: Record<string, FieldType>
): Field[] => {
	const own = new Set(summaryFields(summary))
	const discrete = (f: Field) => {
		const t = effectiveTypeOf(f, overrides)
		return t === "categorical" || t === "ordinal"
	}
	return fields.filter((f) => {
		if (own.has(f.name) || !detection.rowKeys.includes(f.name)) return false
		if (reading.category.from === "discreteRowKey") return discrete(f)
		if (reading.category.from === "timeRowKey") return detection.timeFields.includes(f.name)
		return true
	})
}

/** An interval reading's channels, from detection (not field types): the
 * category axis, the summary's center on the other axis, the Connection
 * series for a band, and Color (the category, the series or the up / down
 * column). Null when the data holds no summary the reading fits, or no
 * field to put it at. `pickIndex` picks the category (or the time /
 * series combination) like any other channel's field. */
const placeIntervalReading = (
	reading: QuickStartIntervalReading,
	fields: readonly Field[],
	overrides: Record<string, FieldType>,
	detection: IntervalDetection | null | undefined,
	pickIndex: (eligible: readonly Field[], channel: EncodingChannel) => number
): ChannelAssignment[] | null => {
	const summary = pickIntervalSummary(reading, detection)
	if (!summary || !detection) return null
	const byName = new Map(fields.map((f) => [f.name, f]))
	const own = new Set(summaryFields(summary))
	const out: ChannelAssignment[] = []
	const categoryChannel = reading.category.channel
	let category: Field | undefined
	let series: Field | undefined
	if (reading.category.from === "timeSeries") {
		const combos = detection.timeSeries.filter(
			(c) => !own.has(c.time) && !own.has(c.series) && byName.has(c.time) && byName.has(c.series)
		)
		const pool = combos.map((c) => byName.get(c.series) as Field)
		if (pool.length === 0) return null
		const combo = combos[Math.max(0, Math.min(pickIndex(pool, "connection"), combos.length - 1))]
		if (!combo) return null
		category = byName.get(combo.time)
		series = byName.get(combo.series)
	} else {
		const pool = intervalCategoryPool(reading, detection, summary, fields, overrides)
		if (pool.length === 0) return null
		category = pool[Math.max(0, Math.min(pickIndex(pool, categoryChannel), pool.length - 1))]
	}
	if (!category) return null
	out.push({ channel: categoryChannel, field: category })
	if (series) out.push({ channel: "connection", field: series })
	const center = summaryCenter(summary)
	if (reading.center && center) {
		const field = byName.get(center)
		if (!field) return null
		out.push({ channel: categoryChannel === "x" ? "y" : "x", field })
	}
	if (reading.hue === "category") {
		const t = effectiveTypeOf(category, overrides)
		if (t === "categorical" || t === "ordinal") out.push({ channel: "hue", field: category })
	} else if (reading.hue === "series" && series) {
		out.push({ channel: "hue", field: series })
	} else if (reading.hue === "direction" && summary.kind === "ohlc" && summary.direction) {
		const field = byName.get(summary.direction)
		if (!field) return null
		out.push({ channel: "hue", field })
	}
	return out
}

/** Whether a family's interval readings LEAD its cycle (first) or follow
 * its ordinary variations (last), when both are satisfiable. Only the
 * families that mix the two need a rule; the deciding summary is the one
 * the first reading picks.
 *  - Violin / box plot: always lead. A box summary is satisfiable only with
 *    a field that picks out one row per value, and over such a field a
 *    computed box or violin is one point each — the summary is the
 *    confident reading. The computed variations follow.
 *  - Dumbbell: lead when the pair is one measure at two time points
 *    (`wait_2019` → `wait_2024`: what a dumbbell shows, named so), or when
 *    the long-form dumbbell has nothing to connect — no categorical /
 *    ordinal field holds a value on two or more rows. A low / high pair
 *    beside a genuine long-form series follows the ordinary dumbbells.
 * A summary found from the values alone (`fromValues`) never leads: the
 * order of a few columns may be a coincidence, so the ordinary variations
 * come first and it is one more stop after them. */
export const intervalReadingLeads = (
	chartType: QuickStartChartType,
	detection: IntervalDetection | null | undefined,
	summary: IntervalSummary
): boolean => {
	if (summary.fromValues) return false
	if (chartType === "dumbbell")
		return summary.kind === "twoValues" || (detection?.groupFields.length ?? 0) === 0
	return true
}

/** Try to assign one field per required channel. Returns null if no valid
 * assignment exists (the variation is unsatisfiable against this dataset).
 *
 * When the variation permits it (`allowOpportunisticHue`, default `true`),
 * a spare categorical field is also assigned to `hue` after the required
 * channels are filled. The opportunistic step is silent — if no suitable
 * categorical remains the scaffold just omits hue rather than failing.
 *
 * `pickIndex(eligible, channel)` chooses one field from the eligible list for
 * a given channel. Defaulting to `0` (first eligible) gives deterministic
 * satisfiability checks; passing a randomized picker gives the scaffold a
 * fresh assignment on each click. */
export const assignFields = (
	variation: QuickStartVariation,
	fields: readonly Field[],
	overrides: Record<string, FieldType>,
	pickIndex: (
		eligible: readonly Field[],
		channel: EncodingChannel
	) => number = () => 0,
	/** When provided, after the required + hue channels are filled, every
	 * remaining aesthetic channel for this chart family (see `AESTHETIC_FILL`)
	 * is filled opportunistically so the auto-gen visual exercises as many
	 * encodings as possible. Omit it (as `isVariationSatisfiable` does) to get
	 * the bare required-channel assignment — the fill never changes whether a
	 * variation is satisfiable. */
	chartType?: QuickStartChartType,
	/** 0..1 source for the showcase fill's probability rolls (which optional
	 * aesthetics to include). Defaults to `Math.random`; tests pass a fixed
	 * value to force inclusion (`() => 0`) or exclusion (`() => 0.99`). */
	random: () => number = Math.random,
	/** Geographic field detection for the dataset (see `detectGeoFields`).
	 * Required by map variations (`variation.geo`), which assign their geo
	 * channels from detected fields rather than by field type — without it (or
	 * without the needed detected fields) a map variation is unsatisfiable. */
	geo?: GeoFieldDetection | null,
	/** Summary detection for the dataset (see `detectIntervalSummaries`).
	 * Required by interval readings (`variation.interval`), which place
	 * their channels from the summary the data holds — without one that
	 * fits, an interval reading is unsatisfiable. */
	intervals?: IntervalDetection | null
): ChannelAssignment[] | null => {
	const used = new Set<string>()
	const assignments: ChannelAssignment[] = []

	// Interval readings: the category, center, series and Color come from
	// the detected summary (by names and values), like a map's geo channels.
	if (variation.interval) {
		const placed = placeIntervalReading(
			variation.interval,
			fields,
			overrides,
			intervals,
			pickIndex
		)
		if (!placed) return null
		for (const a of placed) {
			used.add(a.field.name)
			assignments.push(a)
		}
	}

	// Map variations: the geo channels come from VALUE-based detection, not the
	// type-based loop below. Assigned first so the measure channels prefer other
	// fields over reusing the geographic ones.
	if (variation.geo) {
		if (variation.geo === "points") {
			const lat = geo?.latField
			const lon = geo?.lonField
			if (!lat || !lon) return null
			// geoPoints mode convention: x carries longitude, y latitude.
			used.add(lon.name)
			used.add(lat.name)
			assignments.push({ channel: "x", field: lon })
			assignments.push({ channel: "y", field: lat })
		} else {
			const pool = (geo?.regionFields ?? []).map((r) => r.field)
			if (pool.length === 0) return null
			const idx = pickIndex(pool, "connection")
			const picked = pool[Math.max(0, Math.min(idx, pool.length - 1))]
			if (!picked) return null
			// Region maps join the region-key field via `connection` (the same
			// channel the manual maps flow uses).
			used.add(picked.name)
			assignments.push({ channel: "connection", field: picked })
		}
	}

	for (const [channel, allowed] of restrictiveFirst(variation)) {
		const typeEligible = fields.filter((f) =>
			allowed.includes(effectiveTypeOf(f, overrides))
		)
		// A channel is only unsatisfiable when NO field has the right type.
		// Reusing a field across channels is fine — a single quantitative
		// column can legitimately drive x, y AND area (a diagonal bubble
		// chart), so we don't fail just because every type-eligible field is
		// already mapped elsewhere.
		if (typeEligible.length === 0) return null
		// Prefer a not-yet-used field so field-rich datasets spread across
		// distinct columns; fall back to the full type-eligible pool (allowing
		// repeats) when the dataset doesn't have enough of the required type.
		const fresh = typeEligible.filter((f) => !used.has(f.name))
		const pool = fresh.length > 0 ? fresh : typeEligible
		const idx = pickIndex(pool, channel)
		const clamped = Math.max(0, Math.min(idx, pool.length - 1))
		const picked = pool[clamped]
		if (!picked) return null
		used.add(picked.name)
		assignments.push({ channel, field: picked })
	}

	// Flow variations lean on the auto-detected flow TARGET column, and
	// `resolveFlowTargetField` never picks the source column itself — so a
	// dataset must keep a spare categorical after the source + value picks or
	// the flow graph has no target and renders nothing. (The runtime detector
	// can also match a non-categorical overlap column, so this check is
	// slightly conservative — a satisfiable-but-disabled edge case, never a
	// blank chart.)
	if (variation.requiresFlowTarget) {
		const sourceName = assignments.find((a) => a.channel === "connection")
			?.field.name
		const valueName = assignments.find((a) => a.channel === "area")?.field.name
		const hasTarget = fields.some(
			(f) =>
				f.name !== sourceName &&
				f.name !== valueName &&
				CATEGORICAL_FILL_TYPES.includes(effectiveTypeOf(f, overrides))
		)
		if (!hasTarget) return null
	}

	// Distribution overlays (violin / box) color each shape by its category,
	// so hue follows the category axis — the axis OPPOSITE the overlay (a
	// vertical violin overlays the y/value axis, so x is the category). This
	// is why these variations disable opportunistic hue: picking a *different*
	// field would fight the per-category coloring. Map it explicitly so the
	// autogen actually introduces color instead of rendering monochrome.
	if (variation.distributionOverlay && variation.channels.hue === undefined) {
		const categoryAxis =
			variation.distributionOverlay.axis === "y" ? "x" : "y"
		const catAssign = assignments.find((a) => a.channel === categoryAxis)
		if (catAssign) {
			used.add(catAssign.field.name)
			assignments.push({ channel: "hue", field: catAssign.field })
		}
	}

	const hueAlreadyMapped = assignments.some((a) => a.channel === "hue")
	const opportunisticHueEnabled = variation.allowOpportunisticHue !== false
	if (
		opportunisticHueEnabled &&
		variation.channels.hue === undefined &&
		!hueAlreadyMapped
	) {
		// Alternate between a categorical (palette) hue and a quantitative
		// (gradient) hue so the autogen demonstrates both color modes. The roll
		// prefers one type, but falls back to the other so hue still appears on
		// type-poor datasets. Either way hue is prioritized — prefer a fresh
		// field, but reuse one rather than leave the chart monochrome.
		const catEligible = fields.filter((f) =>
			CATEGORICAL_FILL_TYPES.includes(effectiveTypeOf(f, overrides))
		)
		const quantEligible = fields.filter((f) =>
			CONTINUOUS_HUE_TYPES.includes(effectiveTypeOf(f, overrides))
		)
		const wantQuant = random() < AUTOGEN_FILL_WEIGHTS.quantitativeHue
		const primary = wantQuant ? quantEligible : catEligible
		const fallback = wantQuant ? catEligible : quantEligible
		const hueEligible = primary.length > 0 ? primary : fallback
		if (hueEligible.length > 0) {
			const fresh = hueEligible.filter((f) => !used.has(f.name))
			const pool = fresh.length > 0 ? fresh : hueEligible
			const idx = pickIndex(pool, "hue")
			const clamped = Math.max(0, Math.min(idx, pool.length - 1))
			const picked = pool[clamped]
			if (picked) {
				used.add(picked.name)
				assignments.push({ channel: "hue", field: picked })
			}
		}
	}

	// Showcase fill: opportunistically pack in extra aesthetic channels so the
	// auto-gen visual demonstrates the tool's range — but probabilistically,
	// not all-at-once, so successive clicks feel varied. Reuses fields freely
	// and skips any channel with no eligible field, so it never affects
	// satisfiability (only runs when chartType is given — i.e. at scaffold
	// time, not in `isVariationSatisfiable`). See `AUTOGEN_FILL_WEIGHTS`.
	// An interval reading draws exactly the summary: no showcase fill.
	if (chartType && !variation.interval) {
		const assignedChannels = new Set(assignments.map((a) => a.channel))
		/** Map `channel` to an eligible field, preferring one not yet used. */
		const fill = (channel: EncodingChannel, types: readonly FieldType[]) => {
			if (
				assignedChannels.has(channel) ||
				variation.channels[channel] !== undefined
			) {
				return
			}
			const typeEligible = fields.filter((f) =>
				types.includes(effectiveTypeOf(f, overrides))
			)
			if (typeEligible.length === 0) return
			const fresh = typeEligible.filter((f) => !used.has(f.name))
			const pool = fresh.length > 0 ? fresh : typeEligible
			const idx = pickIndex(pool, channel)
			const picked = pool[Math.max(0, Math.min(idx, pool.length - 1))]
			if (!picked) return
			used.add(picked.name)
			assignedChannels.add(channel)
			assignments.push({ channel, field: picked })
		}

		const plan = AESTHETIC_FILL[chartType]
		// Point size: always, on chart families with point marks.
		for (const channel of plan.alwaysQuant) fill(channel, QUANTITATIVE_FILL_TYPES)
		// Shape: rolled on families with free-standing point marks.
		if (plan.rollShape && random() < AUTOGEN_FILL_WEIGHTS.shape) {
			fill("shape", CATEGORICAL_FILL_TYPES)
		}
	}

	return assignments
}

/** A variation is satisfiable when `assignFields` can produce a full
 * assignment deterministically. */
export const isVariationSatisfiable = (
	variation: QuickStartVariation,
	fields: readonly Field[],
	overrides: Record<string, FieldType>,
	geo?: GeoFieldDetection | null,
	intervals?: IntervalDetection | null
): boolean =>
	assignFields(
		variation,
		fields,
		overrides,
		undefined,
		undefined,
		undefined,
		geo,
		intervals
	) !== null

/** The indices of every variation in `QUICK_START_VARIATIONS[chartType]` that
 * this dataset can satisfy, in CYCLE order: declaration order, except that a
 * family mixing ordinary variations with interval readings puts its
 * satisfiable readings first or last as `intervalReadingLeads` decides (each
 * group keeping its own order). Empty array means the icon should be
 * disabled. */
export const satisfiableVariationIndices = (
	chartType: QuickStartChartType,
	fields: readonly Field[],
	overrides: Record<string, FieldType>,
	geo?: GeoFieldDetection | null,
	intervals?: IntervalDetection | null
): number[] => {
	const table = QUICK_START_VARIATIONS[chartType]
	const ok = table
		.map((v, i) =>
			isVariationSatisfiable(v, fields, overrides, geo, intervals) ? i : -1
		)
		.filter((i) => i >= 0)
	const readings = ok.filter((i) => table[i]?.interval)
	const ordinary = ok.filter((i) => !table[i]?.interval)
	const lead = table[readings[0] ?? -1]?.interval
	if (!lead || ordinary.length === 0) return ok
	const summary = pickIntervalSummary(lead, intervals)
	return summary && intervalReadingLeads(chartType, intervals, summary)
		? readings.concat(ordinary)
		: ordinary.concat(readings)
}

/** Given the user's current cycle counter for a chart type and the list of
 * satisfiable variation indices, return the next variation's index in the
 * full table. Cycle position advances modulo the satisfiable count so a user
 * who cycles past the last satisfiable variation wraps back to the first. */
export const nextVariationIndex = (
	cyclePosition: number,
	satisfiableIndices: readonly number[]
): number | null => {
	if (satisfiableIndices.length === 0) return null
	const wrapped =
		((cyclePosition % satisfiableIndices.length) + satisfiableIndices.length) %
		satisfiableIndices.length
	return satisfiableIndices[wrapped] ?? null
}

/** Pure scaffold step: take a variation + its field assignments + the user's
 * current `ChannelConfigs`, and return the new encodings + configs that the
 * atoms should be set to.
 *
 * Encoding reset is total: every channel starts from empty, then just the
 * variation's channels get written. The Data Labels encodings reset the same
 * way — they come back empty unless the variation opts in via
 * `dataLabelsValueFrom`, so labels from a previous chart never leak onto the
 * new scaffold. For configs, most of the map is
 * preserved (axis formats, labels, existing color picks, facet settings)
 * and only the channels whose behavior the variation explicitly tunes —
 * `hue` (stackMode) and `connection` (fill/line) — are rewritten to known
 * defaults with the variation's knobs. Keeps "scaffold" narrow to the
 * encoding → channel-config surface that actually differentiates variations. */
export const applyVariation = (
	variation: QuickStartVariation,
	assignments: readonly ChannelAssignment[],
	currentConfigs: ChannelConfigs
): {
	encodings: Encodings
	configs: ChannelConfigs
	dataLabels: DataLabelsEncodings
} => {
	const encodings = emptyEncodings()
	for (const { channel, field } of assignments) {
		encodings[channel] = { field: field.name }
	}

	// Data labels ride the separate DataLabelsEncodings atom, not an encoding
	// channel. When the variation asks for them, label with the field that
	// landed on the named channel (the tile heatmap points this at `hue`, so
	// each cell prints the value that drives its color).
	const dataLabels = emptyDataLabelsEncodings()
	if (variation.dataLabelsValueFrom) {
		const source = assignments.find(
			(a) => a.channel === variation.dataLabelsValueFrom
		)
		if (source) dataLabels.value = { field: source.field.name }
	}

	const configs: ChannelConfigs = { ...currentConfigs }

	// Apply hue config when hue ended up in the assignments — either because
	// the variation required it or because the scaffold picked it up
	// opportunistically. Checking the assignments (rather than the variation
	// declaration) means opportunistic hue gets the right categorical config
	// and stack mode automatically.
	const hueAssigned = assignments.some((a) => a.channel === "hue")
	if (hueAssigned) {
		configs.hue = {
			...DEFAULT_CATEGORICAL_HUE_CONFIG,
			stackMode:
				variation.stackMode ?? DEFAULT_CATEGORICAL_HUE_CONFIG.stackMode,
		}
	}

	// Variation-seeded hue: flows point hue at the field another channel got
	// (`hueFrom: "connection"` → color by node over the endpoint union); trees
	// point it at the rootGroup DERIVED source (color by top-level group).
	// Both bypass `assignFields` — hue here isn't a fresh field pick.
	if (variation.hueFrom) {
		const source = assignments.find((a) => a.channel === variation.hueFrom)
		if (source) {
			encodings.hue = { field: source.field.name }
			configs.hue = { ...DEFAULT_CATEGORICAL_HUE_CONFIG }
		}
	}
	if (variation.hueMeasureSource) {
		encodings.hue = { field: null, measureSource: variation.hueMeasureSource }
		configs.hue = { ...DEFAULT_CATEGORICAL_HUE_CONFIG }
	}

	// Variation-seeded connection: the dumbbell scaffold points connection at
	// the field the category axis got (`connectionFrom: "y"`), so each
	// category's endpoints link to each other — a fresh field pick would link
	// points across categories instead. Bypasses `assignFields` like `hueFrom`.
	if (variation.connectionFrom) {
		const source = assignments.find(
			(a) => a.channel === variation.connectionFrom
		)
		if (source) encodings.connection = { field: source.field.name }
	}

	// Map variations also reset connection: their region-key field rides the
	// `connection` channel (via `variation.geo`, not `channels`), and stale
	// knobs from a previous chart (radar polygon fill, area fill) shouldn't
	// leak onto the map join.
	if (
		variation.channels.connection !== undefined ||
		variation.connectionFrom !== undefined ||
		variation.interval?.category.from === "timeSeries" ||
		variation.geo === "choropleth" ||
		variation.geo === "symbols"
	) {
		configs.connection = {
			...DEFAULT_CONNECTION_CONFIG,
			fill: variation.connectionFill ?? DEFAULT_CONNECTION_CONFIG.fill,
			// Radar-only knob — `RadarPlot.buildPolygons` reads this to
			// fill closed polygons with their hue color. The renderer
			// ignores it outside radar mode, so leaving it on a config
			// that gets re-applied to (e.g.) a line chart is benign.
			// (The fill's translucency is the Polygon fill opacity slot,
			// set just below.)
			...(variation.polygonFill ? { fillPolygon: true } : {}),
			// Hierarchy/flow scaffolds pick their layout here — the shared
			// area+connection signature renders whatever this selects (the
			// mode registry dispatches on it). Id / target columns stay on
			// auto-detect.
			...(variation.hierarchyLayout
				? { hierarchyLayout: variation.hierarchyLayout }
				: {}),
		}
		// Filled-polygon variants land at the canonical "watercolor radar" look
		// (a 0.25 Polygon fill opacity) instead of a solid disc. Any other
		// connection reset drops a stale Polygon fill level from a previous
		// filled radar, like the rest of the connection knobs above.
		if (variation.polygonFill) {
			configs.opacitySlots = {
				...configs.opacitySlots,
				polygonFill: { field: null, level: 0.25 },
			}
		} else if (configs.opacitySlots?.polygonFill) {
			const { polygonFill: _stale, ...rest } = configs.opacitySlots
			configs.opacitySlots = rest
		}
	}

	// Distribution variants enable a violin/box overlay on the value axis, or
	// a standalone density curve on a lone quantitative axis.
	// We re-stamp the entire overlay config from defaults so a previous chart's
	// custom gridline / spine settings don't leak in unexpected ways.
	if (variation.distributionOverlay) {
		const axis = variation.distributionOverlay.axis
		const mode = variation.distributionOverlay.mode
		const previous: AxisConfig = configs[axis] ?? DEFAULT_AXIS_CONFIG
		configs[axis] = {
			...previous,
			distributionOverlay: {
				...DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
				showDensityViolin: mode === "violin",
				showBoxPlot: mode === "box",
				showDensityCurve: mode === "density",
			},
			// The density curve's fill (and smoothing) live on the axis's shared
			// histogram config — the same storage the manual "Fill under curve"
			// checkbox writes. Stamp it for density scaffolds so (a) a leftover
			// ENABLED histogram can't shadow the curve (the two displays are
			// mutually exclusive, exactly what the manual segmented control
			// enforces) and (b) the fill matches the variation deterministically.
			...(mode === "density"
				? {
						histogram: {
							...(previous.histogram ?? DEFAULT_HISTOGRAM_CONFIG),
							enabled: false,
							showDensity: false,
							densityFill: variation.densityFill === true,
						},
					}
				: {}),
		}
		// The opposite axis must NOT also have an overlay — clear it in case a
		// previous variation left one behind.
		const otherAxis = axis === "x" ? "y" : "x"
		const other = configs[otherAxis]
		if (other?.distributionOverlay) {
			configs[otherAxis] = {
				...other,
				distributionOverlay: {
					...other.distributionOverlay,
					showDensityViolin: false,
					showBoxPlot: false,
					showDensityCurve: false,
				},
			}
		}
	} else {
		// Non-distribution variations should clear any leftover overlay from a
		// prior click — without this, switching from "violin" to "scatter"
		// keeps the violins floating around.
		for (const axis of ["x", "y"] as const) {
			const cfg = configs[axis]
			if (cfg?.distributionOverlay) {
				configs[axis] = {
					...cfg,
					distributionOverlay: {
						...cfg.distributionOverlay,
						showDensityViolin: false,
						showBoxPlot: false,
						showDensityCurve: false,
					},
				}
			}
		}
	}

	// Variations that don't map length should clear any sticky `defaultLength`
	// from a previous variation — otherwise marks keep rendering as line
	// segments after switching to (e.g.) plain scatter.
	if (variation.channels.length === undefined) {
		configs.defaultLength = null
	}

	// Length panel "Draw as": combo scaffolds opt Length into bars; every
	// other variation that maps Length (segment scatters, bars, areas) clears
	// a leftover opt-in so it renders as its own family rather than as a
	// combo the user didn't ask for.
	if (variation.channels.length !== undefined) {
		const { render: _render, ...rest } = configs.length ?? DEFAULT_LENGTH_CONFIG
		configs.length = variation.lengthAsBars ? { ...rest, render: "bars" } : rest
	}

	return { encodings, configs, dataLabels }
}

/** {@link applyVariation} plus the hue config a continuous hue needs: what
 * the Quick Start bar installs for a variation. An interval reading also
 * writes `summary` (`pickIntervalSummary`) into the Interval row through
 * its own edits (`withIntervalSummary`): the pairs in their slots, its Draw
 * as, and "Interval ends" on Color for a dumbbell. A null summary (a chart
 * spec that sends its own pairs) writes the Draw as and Color alone. */
export const scaffoldVariation = (
	variation: QuickStartVariation,
	assignments: readonly ChannelAssignment[],
	currentConfigs: ChannelConfigs,
	theme: Theme,
	summary: IntervalSummary | null = null
): ReturnType<typeof applyVariation> => {
	const scaffold = applyVariation(variation, assignments, currentConfigs)
	// `applyVariation` always stamps a categorical hue config because most
	// variations target a categorical hue field. When the variation maps a
	// quantitative/temporal field to hue (e.g. tile heatmaps), we have to
	// override that with a quant config seeded from the user's theme
	// gradient — otherwise `makeHueScale` falls back to viridis until the
	// user expands the Hue panel and triggers its lazy init.
	// The hexbin scaffold's derived "Point count" hue is quantitative too
	// (the shelf seeds the same theme gradient when the user picks it).
	const hueAssign = assignments.find((a) => a.channel === "hue")
	if (
		(hueAssign &&
			(hueAssign.field.inferredType === "quantitative" ||
				hueAssign.field.inferredType === "temporal")) ||
		variation.hueMeasureSource === "hexCount"
	) {
		scaffold.configs.hue = buildQuantHueConfigFromTheme(theme)
	}
	// A filled-area scaffold takes the area palette defaults (fill palette
	// body, categorical Line); any other scaffold drops them if a previous
	// area chart left them behind.
	scaffold.configs =
		variation.connectionFill === "area"
			? withAreaPaletteDefaults(
					scaffold.configs,
					theme,
					hueAssign ? hueAssign.field.inferredType : null
				)
			: withoutAreaPaletteDefaults(scaffold.configs, theme)
	// The Interval row's From / To pairs name the previous chart's
	// variables, and the scaffold maps fresh ones: they go with the
	// encodings (as the single ± variable does), Draw as included.
	if (scaffold.configs.interval) {
		const { interval: _stale, ...rest } = scaffold.configs
		scaffold.configs = rest
	}
	const reading = variation.interval
	if (reading) {
		let draft = { encodings: scaffold.encodings, configs: scaffold.configs }
		if (summary) {
			draft = withIntervalSummary(
				draft,
				summaryIntervals(summary, reading.take),
				reading.drawAs
			)
		} else if (reading.drawAs) {
			draft = { ...draft, configs: withIntervalDrawAs(draft.configs, reading.drawAs) }
		}
		if (reading.hue === "intervalEnds" && !hueAssign)
			draft = withIntervalEndsPicked(draft, "hue", theme)
		scaffold.encodings = draft.encodings
		scaffold.configs = draft.configs
	}
	return scaffold
}

/** The map config a scaffold should install alongside its encodings.
 *
 * Map variations get a fresh geographic config pointed at the detected
 * geography level — the assigned region field's level, or the lat/long
 * points' level for a dot map. Non-map variations turn OFF a leftover
 * geographic coord system (otherwise the geo chart modes would keep claiming
 * the new x/y/connection encodings) but leave the user's other map settings
 * untouched so switching back is cheap. */
export const mapConfigForVariation = (
	variation: QuickStartVariation,
	assignments: readonly ChannelAssignment[],
	geo: GeoFieldDetection | null,
	current: MapConfig
): MapConfig => {
	if (!variation.geo) {
		return current.coordSystem === "geographic"
			? { ...current, coordSystem: "noMap" }
			: current
	}
	let level: DetectedGeoLevel
	if (variation.geo === "points") {
		level = geo?.pointsLevel ?? "states"
	} else {
		const regionName = assignments.find((a) => a.channel === "connection")
			?.field.name
		level =
			geo?.regionFields.find((r) => r.field.name === regionName)?.level ??
			"states"
	}
	return {
		...DEFAULT_MAP_CONFIG,
		coordSystem: "geographic",
		geographyLevel: level,
		// No-data colors are theme-derived (`mapConfigFromTheme`, re-written by
		// `rethemeMap` on a theme switch), not quick-start choices — carry them
		// over so a pick doesn't snap a themed map back to the built-in gray.
		noDataFill: current.noDataFill,
		noDataPatternInk: current.noDataPatternInk,
	}
}
