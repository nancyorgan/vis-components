/** Already-summarised data: the columns of a data set that ARE a summary the
 * Interval channel draws — a box's quartiles, a confidence interval, a ±
 * margin, one measure in two years, a day's open / high / low / close —
 * found the way the Map icon finds geography (`detectGeoFields`): from the
 * data itself, never from the field types alone.
 *
 * NAMES PROPOSE, VALUES CONFIRM, and both are required. Order alone finds
 * "summaries" everywhere (a P&L's revenue ≥ cost ≥ profit on every row), so
 * a column takes part only when its name gives it a role AND its values
 * confirm that role on every row:
 *  1. Names give roles. Split on `_`, `-`, `.`, spaces and camelCase, case
 *     ignored: a center (median, mean, estimate, … or a column named exactly
 *     like the family's stem: `yhat` with `yhat_lower`), a ranked lower /
 *     upper (min / max, q1 / q3, p10 / p90, pct25, 25th — a lower pairs only
 *     with its mirror), an unranked lower / upper (lower / upper, lwr / upr,
 *     lb / ub, lcl / ucl, lci / uci anywhere; low / high and lo / hi only as
 *     the LAST word), a ± spread (margin, se, sd, err, … as the last word),
 *     two time points (a year: `wait_2019`; before / after, pre / post, start
 *     / end, baseline / followup, prior / current), market data (open, high,
 *     low, close). Neutral words (ci, conf, interval, bound, limit, range)
 *     and confidence levels (80, 95) don't split a family; a level pairs a
 *     lower with the upper at the same level.
 *  2. Columns pair only inside one stem (the words left once the roles and
 *     neutral words are taken out): `los_q1` with `los_q3`, never with
 *     `wait_2019`. Bare names (p25, ci_low, lower_95) attach to any center.
 *  3. Values confirm on EVERY row: lower ≤ center ≤ upper, a blank cell
 *     skipping its row; ties are fine, but one row must be strictly lower;
 *     at least `MIN_ROWS` complete rows. One exception means the columns
 *     probably aren't what their names say (or the data has an error the
 *     chart should show rather than hide), so there are none. Two time
 *     points may cross — only their names count. OHLC needs low ≤ open ≤
 *     high and low ≤ close ≤ high.
 *  4. Pairs nest inner first (narrowest first); a pair joins only if it
 *     contains the ones before it on every row; at most `MAX_PAIRS`.
 *  5. The center: one that sits inside the pairs on every row, then the same
 *     stem, then a median for percentile pairs and a mean / estimate for
 *     limits and ± spreads; still tied → no summary.
 *  6. Units agree: one $ / % format across the summary's columns, typical
 *     values within 100× of each other, a ± spread never negative and
 *     smaller than its center.
 *  7. Business words: q1–q4 side by side are quarters, not quartiles (q1 /
 *     q3 count only alongside a min, max or median); a stem with two or more
 *     sibling columns ending in non-role words (`sales_ne`, `sales_sw`) is a
 *     category, so `sales_se` is no standard error.
 *  8. A candlestick's direction: an existing column of exactly two values
 *     that tells "close above open" on every row.
 *
 * Cost: step 1 reads names only, so most data sets stop without reading a
 * row. The value checks are one full pass per matched column (a sample
 * can't promise zero violations), plain loops, an early exit at the first
 * violation, no spreads. Deterministic: field order breaks every tie.
 *
 * Pure: no store, no React (programs import it). */

import { parseNumericCell } from "./scales"
import type { Field, FieldType } from "./types"

/** One interval, from one variable to another: lower → upper, or earlier →
 * later. */
export type SummaryPair = { from: string; to: string }

/** One summary a data set holds, in the shapes the Interval channel draws:
 *  - `box`: a median and a quartile-like inner pair (q1 / q3, p25 / p75),
 *    with any outer pairs that nest around it (min / max, p10 / p90), inner
 *    first;
 *  - `quantiles`: ranked pairs that aren't box-shaped (min / max, p10 / p90
 *    with no quartiles, or quartiles around a mean), inner first;
 *  - `limits`: unranked lower / upper pairs (a CI, low / high), inner first;
 *  - `plusMinus`: a center and a ± spread column;
 *  - `twoValues`: one measure at two time points, earlier → later by NAME;
 *  - `ohlc`: open, high, low and close, with an up / down column when one
 *    exists. */
export type IntervalSummary =
	| { kind: "box"; center: string; pairs: SummaryPair[] }
	| { kind: "quantiles"; center: string | null; pairs: SummaryPair[] }
	| { kind: "limits"; center: string | null; pairs: SummaryPair[] }
	| { kind: "plusMinus"; center: string; amount: string }
	| { kind: "twoValues"; pair: SummaryPair }
	| {
			kind: "ohlc"
			open: string
			high: string
			low: string
			close: string
			direction: string | null
	  }

export type IntervalSummaryKind = IntervalSummary["kind"]

/** Everything the quick start and the chart spec need to place a summary. */
export type IntervalDetection = {
	/** Deterministic, in `KIND_ORDER` then field order. */
	summaries: readonly IntervalSummary[]
	/** Fields that pick out one row each — no blank, no repeat — and can be a
	 * category axis: categorical, ordinal, temporal or year-like. */
	rowKeys: readonly string[]
	/** Time-like fields: temporal, ordinal, or year-like (quantitative whole
	 * numbers 1800–2200 named year / yr / fy / fiscal / season). */
	timeFields: readonly string[]
	/** Categorical / ordinal fields with a value on two or more rows: ones
	 * that can group rows into a series. */
	groupFields: readonly string[]
	/** (time, series) combinations that pick out one row each, the series a
	 * group field: a line per series along time. */
	timeSeries: readonly { time: string; series: string }[]
}

export const EMPTY_INTERVAL_DETECTION: IntervalDetection = {
	summaries: [],
	rowKeys: [],
	timeFields: [],
	groupFields: [],
	timeSeries: [],
}

/** At least this many complete rows confirm a role. */
const MIN_ROWS = 3

/** A chart draws at most three intervals (`MAX_INTERVALS`). */
const MAX_PAIRS = 3

/** Typical values of one summary stay within this factor of each other. */
const MAX_SCALE_RATIO = 100

/** Float noise counts as a tie. */
const EPSILON = 1e-9

/** The order summaries are listed in. */
const KIND_ORDER: readonly IntervalSummaryKind[] = [
	"ohlc",
	"box",
	"quantiles",
	"limits",
	"plusMinus",
	"twoValues",
]

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

const MEDIAN_WORDS = new Set(["median", "med"])
const MEAN_WORDS = new Set([
	"mean",
	"avg",
	"average",
	"estimate",
	"est",
	"value",
	"point",
	"mid",
	"centre",
	"center",
	"expected",
	"fit",
	"fitted",
	"pred",
	"prediction",
	"forecast",
])
const LOWER_ANYWHERE = new Set(["lower", "lwr", "lb", "lcl", "lci"])
const UPPER_ANYWHERE = new Set(["upper", "upr", "ub", "ucl", "uci"])
const LOWER_LAST = new Set(["low", "lo"])
const UPPER_LAST = new Set(["high", "hi"])
const SPREAD_LAST = new Set([
	"margin",
	"moe",
	"se",
	"sem",
	"stderr",
	"sd",
	"stdev",
	"stddev",
	"std",
	"err",
	"error",
	"halfwidth",
	"pm",
	"uncertainty",
])
const NEUTRAL_WORDS = new Set([
	"ci",
	"conf",
	"confidence",
	"interval",
	"bound",
	"bounds",
	"limit",
	"limits",
	"range",
	"level",
])
const PERCENTILE_PREFIXES = new Set(["p", "pct", "perc", "pctl", "percentile"])
/** Two-time-point words: each pair's earlier word first. */
const TIME_WORD_PAIRS: ReadonlyArray<readonly [string, string]> = [
	["before", "after"],
	["pre", "post"],
	["start", "end"],
	["baseline", "followup"],
	["prior", "current"],
]
const OHLC_WORDS = new Set(["open", "high", "low", "close"])
const YEAR_NAME_WORDS = new Set(["year", "yr", "fy", "fiscal", "season"])
/** Words a confidence level may be fused to ("lower95", "ci95"). */
const LEVEL_FUSABLE = new Set([
	...LOWER_ANYWHERE,
	...UPPER_ANYWHERE,
	...LOWER_LAST,
	...UPPER_LAST,
	"ci",
	"conf",
	"moe",
	"margin",
	"se",
])

/** A name's words, lowercase: split on anything not a letter or digit and
 * at camelCase boundaries, a known word fused to a level split off. */
const nameTokens = (name: string): string[] => {
	const out: string[] = []
	const raw = name
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
	for (const token of raw) {
		if (token === "") continue
		const fused = /^([a-z]+)(\d{2,3})$/.exec(token)
		if (fused && LEVEL_FUSABLE.has(fused[1] ?? "")) {
			out.push(fused[1] ?? "", fused[2] ?? "")
		} else out.push(token)
	}
	return out
}

/** What one word of a name says. */
type Word =
	| { t: "rank"; rank: number }
	| { t: "quarter"; q: number }
	| { t: "center"; stat: "median" | "mean" }
	| { t: "lower" | "upper"; lastOnly: boolean }
	| { t: "spread" }
	| { t: "time"; scheme: string; order: number }
	| { t: "neutral" }
	| { t: "level"; level: string }
	| { t: "word" }

const isYear = (token: string): boolean => {
	if (!/^\d{4}$/.test(token)) return false
	const n = Number(token)
	return n >= 1800 && n <= 2200
}

const timeWord = (token: string): Word | null => {
	for (const [early, late] of TIME_WORD_PAIRS) {
		if (token === early) return { t: "time", scheme: early, order: 0 }
		if (token === late) return { t: "time", scheme: early, order: 1 }
	}
	return null
}

/** The words of a name, each classified. A number right after a percentile
 * prefix ("pct", "25") is that percentile, taking both words. */
const classify = (tokens: readonly string[]): Word[] => {
	const out: Word[] = []
	for (let i = 0; i < tokens.length; i++) {
		const tok = tokens[i] ?? ""
		const next = tokens[i + 1]
		if (PERCENTILE_PREFIXES.has(tok) && next !== undefined && /^\d{1,2}$/.test(next)) {
			out.push(rankWord(Number(next)), { t: "neutral" })
			i++
			continue
		}
		const prefixed = /^(?:p|pct|perc|pctl)(\d{1,2})$/.exec(tok)
		if (prefixed) {
			out.push(rankWord(Number(prefixed[1])))
			continue
		}
		const ordinal = /^(\d{1,2})(?:st|nd|rd|th)$/.exec(tok)
		if (ordinal) {
			out.push(rankWord(Number(ordinal[1])))
			continue
		}
		const quarter = /^q([1-4])$/.exec(tok)
		if (quarter) {
			out.push({ t: "quarter", q: Number(quarter[1]) })
			continue
		}
		if (tok === "min" || tok === "minimum") out.push({ t: "rank", rank: 0 })
		else if (tok === "max" || tok === "maximum") out.push({ t: "rank", rank: 100 })
		else if (MEDIAN_WORDS.has(tok)) out.push({ t: "center", stat: "median" })
		// "p_value" is a test's p-value, not a center.
		else if (MEAN_WORDS.has(tok) && !(tok === "value" && tokens[i - 1] === "p"))
			out.push({ t: "center", stat: "mean" })
		else if (LOWER_ANYWHERE.has(tok)) out.push({ t: "lower", lastOnly: false })
		else if (UPPER_ANYWHERE.has(tok)) out.push({ t: "upper", lastOnly: false })
		else if (LOWER_LAST.has(tok)) out.push({ t: "lower", lastOnly: true })
		else if (UPPER_LAST.has(tok)) out.push({ t: "upper", lastOnly: true })
		else if (SPREAD_LAST.has(tok)) out.push({ t: "spread" })
		else if (isYear(tok)) out.push({ t: "time", scheme: "year", order: Number(tok) })
		else if (timeWord(tok)) out.push(timeWord(tok) as Word)
		else if (NEUTRAL_WORDS.has(tok)) out.push({ t: "neutral" })
		else if (/^\d{1,3}$/.test(tok)) out.push({ t: "level", level: tok })
		else out.push({ t: "word" })
	}
	return out
}

/** A percentile's word: 50 is the median, below it a lower, above an upper. */
const rankWord = (n: number): Word =>
	n === 50 ? { t: "center", stat: "median" } : { t: "rank", rank: n }

const isRoleWord = (w: Word): boolean =>
	w.t !== "neutral" && w.t !== "level" && w.t !== "word"

/** What a column's name makes it. */
type Role =
	| { kind: "center"; stat: "median" | "mean" }
	| { kind: "ranked"; side: "lower" | "upper"; rank: number }
	| { kind: "quarter"; q: number }
	| { kind: "limit"; side: "lower" | "upper" }
	| { kind: "spread" }
	| { kind: "time"; scheme: string; order: number }

type Column = {
	name: string
	index: number
	tokens: string[]
	words: Word[]
	type: FieldType
	formatHint: string
	/** The family words: what's left once the role, neutral words and levels
	 * are taken out, joined by one space. "" = a bare name. */
	stem: string
	/** The confidence level an unranked lower / upper pairs at. */
	level: string
	role: Role | null
	/** The word that gave the role. */
	roleAt: number
	/** Open / high / low / close, by any one word of the name. */
	ohlc: "open" | "high" | "low" | "close" | null
}

const roleOf = (w: Word): Role | null => {
	switch (w.t) {
		case "center":
			return { kind: "center", stat: w.stat }
		case "rank":
			if (w.rank < 0 || w.rank > 100) return null
			return { kind: "ranked", side: w.rank < 50 ? "lower" : "upper", rank: w.rank }
		case "quarter":
			return { kind: "quarter", q: w.q }
		case "lower":
		case "upper":
			return { kind: "limit", side: w.t }
		case "spread":
			return { kind: "spread" }
		case "time":
			return { kind: "time", scheme: w.scheme, order: w.order }
		default:
			return null
	}
}

const sameRole = (a: Role, b: Role): boolean => {
	const x = a as Record<string, unknown>
	const y = b as Record<string, unknown>
	const keys = Object.keys(x)
	return keys.length === Object.keys(y).length && keys.every((k) => x[k] === y[k])
}

/** A column's role from its words: the one role its words agree on; when
 * they disagree, the LAST word's when it is a role, else none. A word that
 * counts only as the last word ("low", "se") counts nowhere else. */
const columnOf = (field: Field, index: number, type: FieldType): Column => {
	const tokens = nameTokens(field.name)
	const words = classify(tokens)
	let last = -1
	for (let i = words.length - 1; i >= 0; i--) {
		const w = words[i]
		if (w && w.t !== "neutral" && w.t !== "level") {
			last = i
			break
		}
	}
	const counted = words.map((w, i) => {
		if (!isRoleWord(w)) return false
		const lastOnly = w.t === "spread" || ((w.t === "lower" || w.t === "upper") && w.lastOnly)
		return !lastOnly || i === last
	})
	const roles: Array<{ role: Role; at: number }> = []
	words.forEach((w, i) => {
		if (!counted[i]) return
		const role = roleOf(w)
		if (role) roles.push({ role, at: i })
	})
	let role: Role | null = null
	let roleAt = -1
	const first = roles[0]
	if (first && roles.every((r) => sameRole(r.role, first.role))) {
		role = first.role
		roleAt = roles.length === 1 ? first.at : (roles[roles.length - 1]?.at ?? first.at)
	} else if (first) {
		const atLast = roles.find((r) => r.at === last)
		if (atLast) {
			role = atLast.role
			roleAt = atLast.at
		}
	}
	// Stem: every word that isn't the role, a neutral word or a level (a role
	// word of another kind stays a stem word: "mean_se" is the spread of
	// "mean"; "std_err" is one spread, stem "").
	const stemWords: string[] = []
	let level = ""
	words.forEach((w, i) => {
		const tok = tokens[i] ?? ""
		if (w.t === "level") {
			level = level || tok
			return
		}
		if (w.t === "neutral") return
		const own = roleOf(w)
		if (role && own && sameRole(own, role)) return
		stemWords.push(tok)
	})
	const ohlcWords = tokens.filter((t) => OHLC_WORDS.has(t))
	return {
		name: field.name,
		index,
		tokens,
		words,
		type,
		formatHint: field.formatHint ?? "",
		stem: stemWords.join(" "),
		level,
		role,
		roleAt,
		ohlc:
			ohlcWords.length === 1 ? (ohlcWords[0] as "open" | "high" | "low" | "close") : null,
	}
}

/** Business-word guards (rule 7), applied to the columns in place. */
const applyNameGuards = (columns: Column[], all: readonly Column[]): void => {
	// Siblings: a role word whose place, in a name with a stem, is taken by
	// non-role words in two or more other columns is a category label.
	for (const c of columns) {
		if (!c.role || c.tokens.length < 2) continue
		let siblings = 0
		let am = false
		for (const other of all) {
			if (other === c || other.tokens.length !== c.tokens.length) continue
			let same = true
			for (let i = 0; i < c.tokens.length && same; i++) {
				if (i !== c.roleAt && other.tokens[i] !== c.tokens[i]) same = false
			}
			if (!same) continue
			const at = other.words[c.roleAt]
			if (at && at.t === "word") siblings++
			if (other.tokens[c.roleAt] === "am") am = true
		}
		// "pm" beside "am" is the afternoon.
		const afternoon = c.role.kind === "spread" && c.tokens[c.roleAt] === "pm" && am
		if (siblings >= 2 || afternoon) c.role = null
	}
	// Quarters: q1–q4 side by side are quarters; q1 / q3 are quartiles only
	// alongside a min, max or median of the same stem.
	const byStem = groupBy(columns, (c) => c.stem)
	for (const group of byStem.values()) {
		const quarters = group.filter((c) => c.role?.kind === "quarter")
		if (quarters.length === 0) continue
		const quarterly = quarters.some((c) => c.role?.kind === "quarter" && (c.role.q === 2 || c.role.q === 4))
		const anchored = group.some(
			(c) =>
				(c.role?.kind === "ranked" && (c.role.rank === 0 || c.role.rank === 100)) ||
				(c.role?.kind === "center" && c.role.stat === "median")
		)
		for (const c of quarters) {
			const q = c.role?.kind === "quarter" ? c.role.q : 0
			c.role =
				!quarterly && anchored && (q === 1 || q === 3)
					? { kind: "ranked", side: q === 1 ? "lower" : "upper", rank: q === 1 ? 25 : 75 }
					: null
		}
	}
}

const groupBy = <T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> => {
	const out = new Map<string, T[]>()
	for (const item of items) {
		const k = key(item)
		const list = out.get(k)
		if (list) list.push(item)
		else out.set(k, [item])
	}
	return out
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

type Values = (name: string) => Float64Array

/** Each column's cells as numbers (NaN = blank or not a number), parsed once
 * on first use. */
const valueReader = (rows: ReadonlyArray<Record<string, string>>): Values => {
	const cache = new Map<string, Float64Array>()
	return (name) => {
		const cached = cache.get(name)
		if (cached) return cached
		const out = new Float64Array(rows.length)
		for (let i = 0; i < rows.length; i++) {
			const v = parseNumericCell(rows[i]?.[name])
			out[i] = v === null ? Number.NaN : v
		}
		cache.set(name, out)
		return out
	}
}

const tolerance = (a: number, b: number): number => EPSILON * Math.max(Math.abs(a), Math.abs(b))
const atMost = (a: number, b: number): boolean => a - b <= tolerance(a, b)
const strictlyBelow = (a: number, b: number): boolean => b - a > tolerance(a, b)

/** lo ≤ hi on every row both hold, strictly on at least one, on at least
 * `MIN_ROWS` rows. */
const ordered = (lo: Float64Array, hi: Float64Array): boolean => {
	let complete = 0
	let strict = false
	for (let i = 0; i < lo.length; i++) {
		const a = lo[i] ?? Number.NaN
		const b = hi[i] ?? Number.NaN
		if (Number.isNaN(a) || Number.isNaN(b)) continue
		if (!atMost(a, b)) return false
		complete++
		if (!strict && strictlyBelow(a, b)) strict = true
	}
	return strict && complete >= MIN_ROWS
}

/** lo ≤ c ≤ hi on every row all three hold, on at least `MIN_ROWS` rows. */
const inside = (c: Float64Array, lo: Float64Array, hi: Float64Array): boolean => {
	let complete = 0
	for (let i = 0; i < c.length; i++) {
		const v = c[i] ?? Number.NaN
		const a = lo[i] ?? Number.NaN
		const b = hi[i] ?? Number.NaN
		if (Number.isNaN(v) || Number.isNaN(a) || Number.isNaN(b)) continue
		if (!atMost(a, v) || !atMost(v, b)) return false
		complete++
	}
	return complete >= MIN_ROWS
}

/** The outer pair holds the inner one on every row all four hold. */
const contains = (
	outerLo: Float64Array,
	outerHi: Float64Array,
	innerLo: Float64Array,
	innerHi: Float64Array
): boolean => {
	for (let i = 0; i < outerLo.length; i++) {
		const a = outerLo[i] ?? Number.NaN
		const b = outerHi[i] ?? Number.NaN
		const c = innerLo[i] ?? Number.NaN
		const d = innerHi[i] ?? Number.NaN
		if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(c) || Number.isNaN(d)) continue
		if (!atMost(a, c) || !atMost(d, b)) return false
	}
	return true
}

/** At least `MIN_ROWS` rows hold both columns. */
const bothHeld = (a: Float64Array, b: Float64Array): boolean => {
	let complete = 0
	for (let i = 0; i < a.length && complete < MIN_ROWS; i++) {
		if (!Number.isNaN(a[i] ?? Number.NaN) && !Number.isNaN(b[i] ?? Number.NaN)) complete++
	}
	return complete >= MIN_ROWS
}

/** A ± spread on every row its center holds: never negative, above zero on
 * at least one, on at least `MIN_ROWS` rows. */
const spreadHolds = (amount: Float64Array, center: Float64Array): boolean => {
	let complete = 0
	let positive = false
	for (let i = 0; i < amount.length; i++) {
		const m = amount[i] ?? Number.NaN
		const c = center[i] ?? Number.NaN
		if (Number.isNaN(m) || Number.isNaN(c)) continue
		if (!atMost(0, m)) return false
		if (m > 0) positive = true
		complete++
	}
	return positive && complete >= MIN_ROWS
}

/** A column's typical size: the median magnitude of an even sample of at
 * most ~1,000 of its values. 0 with none. */
const typical = (values: Float64Array): number => {
	const stride = Math.max(1, Math.ceil(values.length / 1000))
	const sample: number[] = []
	for (let i = 0; i < values.length; i += stride) {
		const v = values[i] ?? Number.NaN
		if (!Number.isNaN(v)) sample.push(Math.abs(v))
	}
	if (sample.length === 0) return 0
	sample.sort((a, b) => a - b)
	return sample[Math.floor(sample.length / 2)] ?? 0
}

/** Typical width of a pair (median of hi − lo over an even sample). */
const typicalWidth = (lo: Float64Array, hi: Float64Array): number => {
	const stride = Math.max(1, Math.ceil(lo.length / 1000))
	const sample: number[] = []
	for (let i = 0; i < lo.length; i += stride) {
		const a = lo[i] ?? Number.NaN
		const b = hi[i] ?? Number.NaN
		if (!Number.isNaN(a) && !Number.isNaN(b)) sample.push(b - a)
	}
	if (sample.length === 0) return 0
	sample.sort((a, b) => a - b)
	return sample[Math.floor(sample.length / 2)] ?? 0
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

type CandidatePair = { lo: Column; hi: Column; rank: number | null; width: number }

const pairOf = (p: CandidatePair): SummaryPair => ({ from: p.lo.name, to: p.hi.name })

/** The pairs of one family nested inner first: the narrowest, then each
 * one that holds all before it on every row, at most `MAX_PAIRS`. */
const nest = (pairs: CandidatePair[], values: Values): CandidatePair[] => {
	const sorted = pairs.slice().sort((a, b) => {
		const ra = a.rank === null ? a.width : Math.abs(50 - a.rank)
		const rb = b.rank === null ? b.width : Math.abs(50 - b.rank)
		return ra - rb || a.lo.index - b.lo.index
	})
	const out: CandidatePair[] = []
	for (const p of sorted) {
		if (out.length >= MAX_PAIRS) break
		const ok = out.every((q) => contains(values(p.lo.name), values(p.hi.name), values(q.lo.name), values(q.hi.name)))
		if (ok) out.push(p)
	}
	return out
}

/** The column named exactly like a stem stands for its center (`yhat` with
 * `yhat_lower`). */
const namesStem = (c: Column, stem: string): boolean => stem !== "" && c.role === null && c.tokens.join(" ") === stem

/** A center for `stem`'s pairs or spread: inside on every row (`fits`), then
 * the same stem, then the preferred statistic; still tied → `"tied"`. No
 * candidate by name → null. Every candidate failing the values → `"tied"`
 * as well: a center named so that doesn't fit means the columns aren't
 * what they say. */
const chooseCenter = (
	stem: string,
	centers: readonly Column[],
	everyColumn: readonly Column[],
	prefer: "median" | "mean",
	fits: (c: Column) => boolean
): Column | null | "tied" => {
	const named = [
		...centers.filter((c) => stem === "" || c.stem === stem || c.stem === ""),
		...everyColumn.filter((c) => namesStem(c, stem)),
	]
	if (named.length === 0) return null
	let pool = named.filter(fits)
	if (pool.length === 0) return "tied"
	const sameStem = pool.filter((c) => c.stem === stem || namesStem(c, stem))
	if (sameStem.length > 0) pool = sameStem
	const preferred = pool.filter((c) =>
		c.role?.kind === "center" ? c.role.stat === prefer : prefer === "mean"
	)
	if (preferred.length > 0) pool = preferred
	return pool.length === 1 ? (pool[0] ?? null) : "tied"
}

/** One format, and typical values within `MAX_SCALE_RATIO` of each other. */
const unitsAgree = (columns: readonly Column[], values: Values): boolean => {
	const formats = new Set(columns.map((c) => c.formatHint))
	if (formats.size > 1) return false
	let lo = Number.POSITIVE_INFINITY
	let hi = 0
	for (const c of columns) {
		const t = typical(values(c.name))
		if (t === 0) continue
		if (t < lo) lo = t
		if (t > hi) hi = t
	}
	return hi === 0 || hi / lo <= MAX_SCALE_RATIO
}

const isYearLike = (c: Column, values: Values): boolean => {
	if (c.type !== "quantitative" || !c.tokens.some((t) => YEAR_NAME_WORDS.has(t))) return false
	const v = values(c.name)
	let seen = 0
	for (let i = 0; i < v.length; i++) {
		const n = v[i] ?? Number.NaN
		if (Number.isNaN(n)) continue
		if (!Number.isInteger(n) || n < 1800 || n > 2200) return false
		seen++
	}
	return seen >= MIN_ROWS
}

const cell = (row: Record<string, string> | undefined, name: string): string =>
	String(row?.[name] ?? "").trim()

/** No blank and no repeat on any row. */
const picksOutOneRow = (rows: ReadonlyArray<Record<string, string>>, name: string): boolean => {
	if (rows.length < MIN_ROWS) return false
	const seen = new Set<string>()
	for (const row of rows) {
		const v = cell(row, name)
		if (v === "" || seen.has(v)) return false
		seen.add(v)
	}
	return true
}

/** Some value sits on two or more rows. */
const repeatsAValue = (rows: ReadonlyArray<Record<string, string>>, name: string): boolean => {
	const seen = new Set<string>()
	for (const row of rows) {
		const v = cell(row, name)
		if (v === "") continue
		if (seen.has(v)) return true
		seen.add(v)
	}
	return false
}

/** (time, series) has no blank and no repeat on any row. */
const pairPicksOutOneRow = (
	rows: ReadonlyArray<Record<string, string>>,
	time: string,
	series: string
): boolean => {
	const seen = new Map<string, Set<string>>()
	for (const row of rows) {
		const t = cell(row, time)
		const s = cell(row, series)
		if (t === "" || s === "") return false
		let set = seen.get(t)
		if (!set) {
			set = new Set()
			seen.set(t, set)
		}
		if (set.has(s)) return false
		set.add(s)
	}
	return rows.length >= MIN_ROWS
}

/** The up / down column for an OHLC: exactly two values, one always where
 * close is above open and the other where it is below (a flat day says
 * nothing), each seen at least once. */
const directionField = (
	rows: ReadonlyArray<Record<string, string>>,
	candidates: readonly Column[],
	open: Float64Array,
	close: Float64Array
): string | null => {
	for (const c of candidates) {
		const labels = new Set<string>()
		const direction = new Map<string, "up" | "down">()
		let ok = true
		for (let i = 0; i < rows.length && ok; i++) {
			const label = cell(rows[i], c.name)
			if (label === "") continue
			labels.add(label)
			if (labels.size > 2) ok = false
			const o = open[i] ?? Number.NaN
			const cl = close[i] ?? Number.NaN
			if (Number.isNaN(o) || Number.isNaN(cl)) continue
			const way = strictlyBelow(o, cl) ? "up" : strictlyBelow(cl, o) ? "down" : null
			if (way === null) continue
			const before = direction.get(label)
			if (before !== undefined && before !== way) ok = false
			direction.set(label, way)
		}
		const ways = new Set(direction.values())
		if (ok && labels.size === 2 && direction.size === 2 && ways.size === 2) return c.name
	}
	return null
}

/** Columns a summary draws from. */
export const summaryFields = (s: IntervalSummary): string[] => {
	switch (s.kind) {
		case "box":
		case "quantiles":
		case "limits": {
			const out = s.center ? [s.center] : []
			for (const p of s.pairs) out.push(p.from, p.to)
			return out
		}
		case "plusMinus":
			return [s.center, s.amount]
		case "twoValues":
			return [s.pair.from, s.pair.to]
		case "ohlc":
			return [s.open, s.high, s.low, s.close]
	}
}

/** The summary's center, if it has one. */
export const summaryCenter = (s: IntervalSummary): string | null =>
	s.kind === "box" || s.kind === "quantiles" || s.kind === "limits" || s.kind === "plusMinus"
		? s.center
		: null

/** What an Interval row holds for a summary: its ± column, or its pairs in
 * order — inner first, a candlestick's open → close then low → high.
 * `take` trims the pairs: `"innerAndOuter"` keeps the first and last (a
 * box's body and whiskers), `"outer"` the last one alone (one range). */
export const summaryIntervals = (
	s: IntervalSummary,
	take: "all" | "innerAndOuter" | "outer" = "all"
): { amount: string } | { pairs: SummaryPair[] } => {
	if (s.kind === "plusMinus") return { amount: s.amount }
	if (s.kind === "twoValues") return { pairs: [s.pair] }
	if (s.kind === "ohlc")
		return {
			pairs: [
				{ from: s.open, to: s.close },
				{ from: s.low, to: s.high },
			],
		}
	const pairs = s.pairs
	const first = pairs[0]
	const last = pairs[pairs.length - 1]
	if (!first || !last) return { pairs: [] }
	if (take === "outer") return { pairs: [last] }
	if (take === "innerAndOuter") return { pairs: first === last ? [first] : [first, last] }
	return { pairs: pairs.slice() }
}

/** Find the summaries a data set holds (see the module doc). `overrides`
 * are the user's field-type picks; only quantitative columns take part. */
export const detectIntervalSummaries = (
	fields: readonly Field[],
	rows: ReadonlyArray<Record<string, string>>,
	overrides: Record<string, FieldType> = {}
): IntervalDetection => {
	const all = fields.map((f, i) => columnOf(f, i, overrides[f.name] ?? f.inferredType))
	const numeric = all.filter((c) => c.type === "quantitative")
	applyNameGuards(numeric, all)
	const values = valueReader(rows)
	const summaries: IntervalSummary[] = []
	const taken = new Set<string>()

	// OHLC: one each of open, high, low and close in one stem.
	const ohlcGroups = groupBy(
		numeric.filter((c) => c.ohlc !== null),
		(c) => c.tokens.filter((t) => !OHLC_WORDS.has(t)).join(" ")
	)
	for (const group of ohlcGroups.values()) {
		const part = (p: Column["ohlc"]) => {
			const hits = group.filter((c) => c.ohlc === p)
			return hits.length === 1 ? hits[0] : undefined
		}
		const open = part("open")
		const high = part("high")
		const low = part("low")
		const close = part("close")
		if (!open || !high || !low || !close) continue
		// Named as market data, the four are claimed by it whether or not
		// their values confirm it: low / high that fail an OHLC are no range.
		for (const c of [open, high, low, close]) taken.add(c.name)
		const [vo, vh, vl, vc] = [open, high, low, close].map((c) => values(c.name)) as [
			Float64Array,
			Float64Array,
			Float64Array,
			Float64Array,
		]
		if (!ordered(vl, vh) || !inside(vo, vl, vh) || !inside(vc, vl, vh)) continue
		if (!unitsAgree([open, high, low, close], values)) continue
		const discrete = all.filter((c) => c.type === "categorical" || c.type === "ordinal")
		summaries.push({
			kind: "ohlc",
			open: open.name,
			high: high.name,
			low: low.name,
			close: close.name,
			direction: directionField(rows, discrete, vo, vc),
		})
	}

	const untaken = numeric.filter((c) => !taken.has(c.name))
	const free = untaken.filter((c) => c.role !== null)
	const centers = free.filter((c) => c.role?.kind === "center")

	// Two time points: exactly two time columns in one (non-empty) stem.
	for (const [stem, group] of groupBy(
		free.filter((c) => c.role?.kind === "time"),
		(c) => c.stem
	)) {
		if (stem === "" || group.length !== 2) continue
		const [a, b] = group as [Column, Column]
		const ra = a.role?.kind === "time" ? a.role : null
		const rb = b.role?.kind === "time" ? b.role : null
		if (!ra || !rb || ra.scheme !== rb.scheme || ra.order === rb.order) continue
		if (!bothHeld(values(a.name), values(b.name)) || !unitsAgree([a, b], values)) continue
		const [early, late] = ra.order < rb.order ? [a, b] : [b, a]
		summaries.push({ kind: "twoValues", pair: { from: early.name, to: late.name } })
	}

	// Ranked and unranked pairs, by stem.
	const families: Array<{ stem: string; ranked: boolean; pairs: CandidatePair[] }> = []
	for (const [stem, group] of groupBy(
		free.filter((c) => c.role?.kind === "ranked"),
		(c) => c.stem
	)) {
		const pairs: CandidatePair[] = []
		for (const lo of group) {
			if (lo.role?.kind !== "ranked" || lo.role.side !== "lower") continue
			const rank = lo.role.rank
			const los = group.filter((c) => c.role?.kind === "ranked" && c.role.rank === rank)
			const his = group.filter((c) => c.role?.kind === "ranked" && c.role.rank === 100 - rank)
			const hi = his[0]
			if (los.length !== 1 || his.length !== 1 || !hi) continue
			if (!ordered(values(lo.name), values(hi.name))) continue
			pairs.push({ lo, hi, rank, width: typicalWidth(values(lo.name), values(hi.name)) })
		}
		if (pairs.length > 0) families.push({ stem, ranked: true, pairs })
	}
	for (const [stem, group] of groupBy(
		free.filter((c) => c.role?.kind === "limit"),
		(c) => c.stem
	)) {
		const pairs: CandidatePair[] = []
		for (const [, atLevel] of groupBy(group, (c) => c.level)) {
			const los = atLevel.filter((c) => c.role?.kind === "limit" && c.role.side === "lower")
			const his = atLevel.filter((c) => c.role?.kind === "limit" && c.role.side === "upper")
			const lo = los[0]
			const hi = his[0]
			if (los.length !== 1 || his.length !== 1 || !lo || !hi) continue
			if (!ordered(values(lo.name), values(hi.name))) continue
			pairs.push({ lo, hi, rank: null, width: typicalWidth(values(lo.name), values(hi.name)) })
		}
		if (pairs.length > 0) families.push({ stem, ranked: false, pairs })
	}
	for (const family of families) {
		const nested = nest(family.pairs, values)
		const inner = nested[0]
		if (!inner) continue
		const center = chooseCenter(
			family.stem,
			centers,
			untaken,
			family.ranked ? "median" : "mean",
			(c) => inside(values(c.name), values(inner.lo.name), values(inner.hi.name))
		)
		if (center === "tied") continue
		const columns = [...(center ? [center] : []), ...nested.flatMap((p) => [p.lo, p.hi])]
		if (!unitsAgree(columns, values)) continue
		const pairs = nested.map(pairOf)
		if (family.ranked) {
			const boxShaped =
				center?.role?.kind === "center" && center.role.stat === "median" && inner.rank === 25
			summaries.push(
				boxShaped && center
					? { kind: "box", center: center.name, pairs }
					: { kind: "quantiles", center: center?.name ?? null, pairs }
			)
		} else summaries.push({ kind: "limits", center: center?.name ?? null, pairs })
	}

	// ± spreads, each around one center.
	for (const spread of free.filter((c) => c.role?.kind === "spread")) {
		const amount = values(spread.name)
		const center = chooseCenter(
			spread.stem,
			centers,
			untaken,
			"mean",
			(c) =>
				spreadHolds(amount, values(c.name)) &&
				typical(amount) < typical(values(c.name)) &&
				unitsAgree([c, spread], values)
		)
		if (center === null || center === "tied") continue
		summaries.push({ kind: "plusMinus", center: center.name, amount: spread.name })
	}

	if (summaries.length === 0) return EMPTY_INTERVAL_DETECTION

	const firstIndex = (s: IntervalSummary): number => {
		let min = Number.POSITIVE_INFINITY
		for (const name of summaryFields(s)) {
			const i = all.findIndex((c) => c.name === name)
			if (i >= 0 && i < min) min = i
		}
		return min
	}
	summaries.sort(
		(a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || firstIndex(a) - firstIndex(b)
	)

	// Where a summary can sit: row keys, time, series.
	const timeFields = all
		.filter((c) => c.type === "temporal" || c.type === "ordinal" || isYearLike(c, values))
		.map((c) => c.name)
	const discrete = all.filter((c) => c.type === "categorical" || c.type === "ordinal").map((c) => c.name)
	const rowKeys = all
		.filter((c) => discrete.includes(c.name) || timeFields.includes(c.name))
		.map((c) => c.name)
		.filter((name) => picksOutOneRow(rows, name))
	const groupFields = discrete.filter((name) => repeatsAValue(rows, name))
	const timeSeries: Array<{ time: string; series: string }> = []
	for (const time of timeFields) {
		for (const series of groupFields) {
			if (series !== time && pairPicksOutOneRow(rows, time, series)) timeSeries.push({ time, series })
		}
	}
	return { summaries, rowKeys, timeFields, groupFields, timeSeries }
}
