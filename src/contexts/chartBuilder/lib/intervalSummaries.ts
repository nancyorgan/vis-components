/** Already-summarised data: the columns of a data set that ARE a summary the
 * Interval channel draws — a box's quartiles, a confidence interval, a ±
 * margin, one measure in two years, a day's open / high / low / close —
 * found the way the Map icon finds geography (`detectGeoFields`): from the
 * data itself, never from the field types alone.
 *
 * NAMES OR VALUES: either one finds a summary, so neither a name the rules
 * don't know nor a data error the chart would show blocks one.
 *  - Names (rules 1–8). A column's name gives it a role, and once the names
 *    propose a summary its values never veto it: a row whose values break
 *    the order (a low above its high, a center outside its interval, a close
 *    above the high) is a data error the chart draws as it is, not a reason
 *    to grey the button. Values only ARRANGE what the names found (which
 *    pair is inner, which of several centers) and guard a few things that
 *    aren't order (rules 3 and 6). A part that can't be used is left out
 *    rather than losing the rest: an open / high / low / close set that
 *    can't draw a candlestick leaves its low / high a plain range, and a
 *    center that can't go with its pairs leaves the pairs a summary
 *    without one.
 *  - Values (rule 9), for the columns the names left. Order alone finds
 *    "summaries" where there are none (a P&L's revenue ≥ cost ≥ profit on
 *    every row) — an accepted risk, kept small: here the values are the only
 *    evidence, so they must keep one order on EVERY row, the guards of the
 *    names still apply, and the buttons that have ordinary readings (Violin
 *    / box, Dumbbell) put those first (`intervalReadingLeads`).
 * The names' rules:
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
 *  3. Enough rows to draw: a pair, two time points or an OHLC needs at least
 *     `MIN_ROWS` rows holding all its columns (a blank cell skips its row).
 *     No order is checked: on any row a lower may sit above its upper, a
 *     center outside its pair, an open or close outside low–high, an inner
 *     pair outside an outer one, and two time points may cross.
 *  4. Pairs nest inner first, all of a family's pairs, at most `MAX_PAIRS`:
 *     ranked pairs by their names (p25–p75 inside p10–p90, q1–q3 inside
 *     min–max); unranked ones by their typical (median) width, then their
 *     level (80 inside 95), then field order.
 *  5. The center: the same stem, then a median for percentile pairs and a
 *     mean / estimate for limits and ± spreads, then the one inside the
 *     inner pair on the most rows; still tied → no center (the pairs stay a
 *     summary without one).
 *  6. Units agree: one $ / % format across the summary's columns, typical
 *     values within 100× of each other, a ± spread never negative (the chart
 *     draws ± |amount|, so a negative one would hide, not show) and smaller
 *     than its center. Pairs that disagree are no summary; a center that
 *     disagrees with its pairs is left out.
 *  7. Business words: q1–q4 side by side are quarters, not quartiles (q1 /
 *     q3 count only alongside a min, max or median); a stem with two or more
 *     sibling columns ending in non-role words (`sales_ne`, `sales_sw`) is a
 *     category, so `sales_se` is no standard error; "pm" beside "am" is a
 *     time of day. The columns a guard speaks for take no part in rule 9.
 *  8. A candlestick's direction: an existing column of exactly two values
 *     that tells "close above open" on every row. It only picks a Color
 *     column (without one the chart is an OHLC), so it stays strict. A set
 *     too short or of mixed units to draw claims nothing.
 *  9. Values alone (`valueSummaries`): quantitative columns with no role,
 *     no guard, in no summary the names found, and not named as something
 *     else (an id or code, a coordinate, a year — by name or by whole
 *     values 1800–2200 —, one of three or more names that differ in one
 *     category word: `pct_white`, `pct_black`, `pct_other`). Columns in ONE
 *     order on every row (zero exceptions, strictly on one row, at least
 *     `MIN_ROWS` rows), of one format, within 100× and never a rate beside a
 *     count are a summary by their count (see `valueSummaries`).
 *
 * Cost: rules 1–8 read names only, so a data set with no role and fewer
 * than two free quantitative columns stops without reading a row. Each
 * matched column is parsed once; the row count stops at `MIN_ROWS`, widths
 * and typical values read an even sample, and the remaining passes (a ±
 * spread's sign, a center tie, the direction column) are plain loops with
 * no spreads. Rule 9 compares the free columns (at most
 * `MAX_VALUE_COLUMNS`) on an even sample of `SAMPLE_ROWS` rows first, and
 * reads a whole column only for a pair the sample leaves in order.
 * Deterministic: field order breaks every tie.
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
 *    exists.
 * `fromValues`: found from the values alone (`valueSummaries`) — no name
 * gave its columns a role. Absent: the names found it. */
export type IntervalSummary = (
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
) & { fromValues?: true }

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

/** A summary draws from at least this many rows holding all its columns. */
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
	/** A business-word guard (rule 7) says the name is something else — a
	 * quarter, a category beside its siblings, a time of day: no role, and
	 * no part in a summary found from the values either. */
	guarded: boolean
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
		guarded: false,
	}
}

/** Business-word guards (rule 7), applied to the columns in place. A
 * column a guard speaks for is marked `guarded`, so the values can't make
 * it a summary either (`valueSummaries`). */
const applyNameGuards = (columns: Column[], all: readonly Column[]): void => {
	// Siblings: a role word whose place, in a name with a stem, is taken by
	// non-role words in two or more other columns is a category label — and
	// so are those siblings.
	for (const c of columns) {
		if (!c.role || c.tokens.length < 2) continue
		const siblings: Column[] = []
		const am: Column[] = []
		for (const other of all) {
			if (other === c || other.tokens.length !== c.tokens.length) continue
			let same = true
			for (let i = 0; i < c.tokens.length && same; i++) {
				if (i !== c.roleAt && other.tokens[i] !== c.tokens[i]) same = false
			}
			if (!same) continue
			const at = other.words[c.roleAt]
			if (at && at.t === "word") siblings.push(other)
			if (other.tokens[c.roleAt] === "am") am.push(other)
		}
		// "pm" beside "am" is the afternoon (and "am" the morning).
		const afternoon = c.role.kind === "spread" && c.tokens[c.roleAt] === "pm" && am.length > 0
		if (siblings.length >= 2 || afternoon) {
			c.role = null
			c.guarded = true
			for (const s of afternoon ? am : siblings) s.guarded = true
		}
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
			if (c.role === null) c.guarded = true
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
const strictlyBelow = (a: number, b: number): boolean => b - a > tolerance(a, b)

/** At least `MIN_ROWS` rows hold every one of `columns` (a blank cell skips
 * its row). Counts no further than `MIN_ROWS`. */
const heldTogether = (columns: readonly Float64Array[]): boolean => {
	const n = columns[0]?.length ?? 0
	let complete = 0
	for (let i = 0; i < n && complete < MIN_ROWS; i++) {
		let all = true
		for (const column of columns) {
			if (Number.isNaN(column[i] ?? Number.NaN)) {
				all = false
				break
			}
		}
		if (all) complete++
	}
	return complete >= MIN_ROWS
}

/** How many rows put `c` between the pair's two ends, whichever end is
 * lower (float noise counts as a tie): what breaks a tie between centers
 * the names leave equal. Never a veto. */
const rowsBetween = (c: Float64Array, a: Float64Array, b: Float64Array): number => {
	let count = 0
	for (let i = 0; i < c.length; i++) {
		const v = c[i] ?? Number.NaN
		const x = a[i] ?? Number.NaN
		const y = b[i] ?? Number.NaN
		if (Number.isNaN(v) || Number.isNaN(x) || Number.isNaN(y)) continue
		const lo = x < y ? x : y
		const hi = x < y ? y : x
		if (!strictlyBelow(v, lo) && !strictlyBelow(hi, v)) count++
	}
	return count
}

/** A ± spread on every row its center holds: never negative, above zero on
 * at least one, on at least `MIN_ROWS` rows. Not an order check: the chart
 * draws center ± |amount|, so a negative amount would draw exactly like a
 * positive one, hiding the error rather than showing it — and a column
 * named `…_error` with signs is a residual, not a ± margin. */
const spreadHolds = (amount: Float64Array, center: Float64Array): boolean => {
	let complete = 0
	let positive = false
	for (let i = 0; i < amount.length; i++) {
		const m = amount[i] ?? Number.NaN
		const c = center[i] ?? Number.NaN
		if (Number.isNaN(m) || Number.isNaN(c)) continue
		if (m < 0) return false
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

/** Typical width of a pair: the median of |hi − lo| over an even sample (a
 * row out of order is as wide as it is either way round). */
const typicalWidth = (lo: Float64Array, hi: Float64Array): number => {
	const stride = Math.max(1, Math.ceil(lo.length / 1000))
	const sample: number[] = []
	for (let i = 0; i < lo.length; i += stride) {
		const a = lo[i] ?? Number.NaN
		const b = hi[i] ?? Number.NaN
		if (!Number.isNaN(a) && !Number.isNaN(b)) sample.push(Math.abs(b - a))
	}
	if (sample.length === 0) return 0
	sample.sort((a, b) => a - b)
	return sample[Math.floor(sample.length / 2)] ?? 0
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

/** A lower / upper pair of one family; `rank` is a ranked lower's (p10 →
 * 10, min → 0), null for an unranked one. */
type CandidatePair = { lo: Column; hi: Column; rank: number | null }

const pairOf = (p: CandidatePair): SummaryPair => ({ from: p.lo.name, to: p.hi.name })

/** An unranked pair's confidence level, for nesting: 80 inside 95, a pair
 * with none outermost. */
const levelRank = (p: CandidatePair): number =>
	p.lo.level === "" ? Number.POSITIVE_INFINITY : Number(p.lo.level)

/** The pairs of one family nested inner first, at most `MAX_PAIRS`. Ranked
 * pairs by their names alone — the rank nearest 50 is innermost, so p25–p75
 * sits inside p10–p90 and q1–q3 inside min–max whatever the rows say.
 * Unranked pairs by their typical (median) width, then their level, then
 * field order. Values never drop a pair: one that fails to hold the inner
 * pair on some row draws as it is. */
const nest = (pairs: readonly CandidatePair[], ranked: boolean, values: Values): CandidatePair[] => {
	if (ranked)
		return pairs
			.slice()
			.sort((a, b) => Math.abs(50 - (a.rank ?? 50)) - Math.abs(50 - (b.rank ?? 50)) || a.lo.index - b.lo.index)
			.slice(0, MAX_PAIRS)
	const width = new Map<CandidatePair, number>()
	for (const p of pairs) width.set(p, typicalWidth(values(p.lo.name), values(p.hi.name)))
	return pairs
		.slice()
		.sort(
			(a, b) =>
				(width.get(a) ?? 0) - (width.get(b) ?? 0) ||
				compareLevels(levelRank(a), levelRank(b)) ||
				a.lo.index - b.lo.index
		)
		.slice(0, MAX_PAIRS)
}

/** Two levels in order, two missing ones (both infinite) a tie. */
const compareLevels = (a: number, b: number): number => (a === b ? 0 : a < b ? -1 : 1)

/** The column named exactly like a stem stands for its center (`yhat` with
 * `yhat_lower`). */
const namesStem = (c: Column, stem: string): boolean => stem !== "" && c.role === null && c.tokens.join(" ") === stem

/** The columns whose names may make them `stem`'s center: a center of that
 * stem or a bare one (any center, for a bare family), and the column named
 * exactly like the stem. */
const centerCandidates = (
	stem: string,
	centers: readonly Column[],
	everyColumn: readonly Column[]
): Column[] => [
	...centers.filter((c) => stem === "" || c.stem === stem || c.stem === ""),
	...everyColumn.filter((c) => namesStem(c, stem)),
]

/** The center among `candidates`, by name first: the same stem, then the
 * preferred statistic; still tied, the one `rowsInside` (when given) finds
 * inside the inner pair on the most rows; still tied → `"tied"` (two
 * centers equally good are no summary). No candidate → null. */
const pickCenter = (
	stem: string,
	candidates: readonly Column[],
	prefer: "median" | "mean",
	rowsInside?: (c: Column) => number
): Column | null | "tied" => {
	if (candidates.length === 0) return null
	let pool = candidates.slice()
	const sameStem = pool.filter((c) => c.stem === stem || namesStem(c, stem))
	if (sameStem.length > 0) pool = sameStem
	const preferred = pool.filter((c) =>
		c.role?.kind === "center" ? c.role.stat === prefer : prefer === "mean"
	)
	if (preferred.length > 0) pool = preferred
	if (pool.length > 1 && rowsInside) {
		let most = -1
		let best: Column[] = []
		for (const c of pool) {
			const n = rowsInside(c)
			if (n > most) {
				most = n
				best = [c]
			} else if (n === most) best.push(c)
		}
		pool = best
	}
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

// ---------------------------------------------------------------------------
// Values alone
// ---------------------------------------------------------------------------

/** Name words that say a column is no measure: an identifier or a code, a
 * coordinate. */
const ID_WORDS = new Set(["id", "code", "zip", "zipcode", "fips", "key", "idx", "index"])
const COORDINATE_WORDS = new Set(["lat", "latitude", "lon", "lng", "longitude"])
/** Name words of a rate and of a count: one summary never mixes the two. */
const RATE_WORDS = new Set([
	"rate",
	"rates",
	"pct",
	"percent",
	"percentage",
	"share",
	"ratio",
	"prop",
	"proportion",
])
const COUNT_WORDS = new Set(["count", "counts", "n", "num", "number", "total", "volume", "freq", "frequency"])

/** The most columns one summary draws from: a center and `MAX_PAIRS` pairs. */
const MAX_GROUP = 1 + 2 * MAX_PAIRS
/** The values path compares at most this many free columns, in field order. */
const MAX_VALUE_COLUMNS = 60
/** The first order check reads an even sample of at most this many rows. */
const SAMPLE_ROWS = 1000

/** A word that can name a category: two letters or more (`ne`, `white`) —
 * not a letter or a number, which number columns (`col_a`, `x1`). */
const isCategoryWord = (t: string | undefined): boolean => !!t && /^[a-z]{2,}$/.test(t)

/** Three or more names that differ in one word only, each a category word
 * (`pct_white`, `pct_black`, `pct_other`; `commercial_rate`,
 * `medicare_rate`, `medicaid_rate`): one measure per category — the
 * sibling rule of the names (rule 7) — not one summary. */
const inCategoryFamily = (c: Column, all: readonly Column[]): boolean => {
	if (c.tokens.length < 2) return false
	for (let at = 0; at < c.tokens.length; at++) {
		if (!isCategoryWord(c.tokens[at])) continue
		let members = 1
		for (const other of all) {
			if (other === c || other.tokens.length !== c.tokens.length) continue
			if (other.tokens[at] === c.tokens[at] || !isCategoryWord(other.tokens[at])) continue
			let same = true
			for (let i = 0; i < c.tokens.length && same; i++) {
				if (i !== at && other.tokens[i] !== c.tokens[i]) same = false
			}
			if (same) members++
		}
		if (members >= 3) return true
	}
	return false
}

/** A free column as the values path reads it: an even sample of its cells
 * first, the whole column (`Values`) only once a sample says it may be in
 * order with another. */
type FreeColumn = {
	col: Column
	sample: Float64Array
	typical: number
	/** Named or formatted as a rate / percentage. */
	rate: boolean
	/** Named as a count, or whole numbers only (and no rate). */
	count: boolean
}

/** `a` at or below `b` on every row holding both (float noise a tie): no
 * row above. */
const neverAbove = (a: Float64Array, b: Float64Array): boolean => {
	for (let i = 0; i < a.length; i++) {
		const x = a[i] ?? Number.NaN
		const y = b[i] ?? Number.NaN
		if (Number.isNaN(x) || Number.isNaN(y)) continue
		if (strictlyBelow(y, x)) return false
	}
	return true
}

/** `a` at or below `b` on EVERY row holding both, strictly below on at least
 * one, on at least `MIN_ROWS` rows — the values are the only evidence, so no
 * exception is allowed (and two copies of one column are no pair). */
const orderedEverywhere = (a: Float64Array, b: Float64Array): boolean => {
	let complete = 0
	let strict = false
	for (let i = 0; i < a.length; i++) {
		const x = a[i] ?? Number.NaN
		const y = b[i] ?? Number.NaN
		if (Number.isNaN(x) || Number.isNaN(y)) continue
		if (strictlyBelow(y, x)) return false
		complete++
		if (!strict && strictlyBelow(x, y)) strict = true
	}
	return strict && complete >= MIN_ROWS
}

/** Each is strictly above the other on some row: an open and a close. */
const cross = (a: Float64Array, b: Float64Array): boolean => {
	let below = false
	let above = false
	for (let i = 0; i < a.length && !(below && above); i++) {
		const x = a[i] ?? Number.NaN
		const y = b[i] ?? Number.NaN
		if (Number.isNaN(x) || Number.isNaN(y)) continue
		if (strictlyBelow(x, y)) below = true
		else if (strictlyBelow(y, x)) above = true
	}
	return below && above
}

/** The median magnitude of a sample; 0 with none. */
const sampleTypical = (sample: Float64Array): number => {
	const out: number[] = []
	for (let i = 0; i < sample.length; i++) {
		const v = sample[i] ?? Number.NaN
		if (!Number.isNaN(v)) out.push(Math.abs(v))
	}
	if (out.length === 0) return 0
	out.sort((a, b) => a - b)
	return out[Math.floor(out.length / 2)] ?? 0
}

/** Ranks two groups of columns (`valueSummaries`): true when `a` beats `b`. */
type Better = (a: readonly number[], b: readonly number[]) => boolean

/** The best chain among `remaining` — each column at or below every later
 * one on every row — as `better` ranks them, low → high: a longest path
 * through the order, grown in a topological order (Kahn's, the lowest
 * index first among ties), each step checked against every column already
 * in the chain (a blank cell can break transitivity). Grown to at most one
 * past `MAX_GROUP`, enough to tell a cascade. */
const longestChain = (
	remaining: ReadonlySet<number>,
	le: (i: number, j: number) => boolean,
	better: Better
): number[] => {
	const nodes = [...remaining].sort((a, b) => a - b)
	const indegree = new Map<number, number>()
	for (const i of nodes) indegree.set(i, 0)
	for (const i of nodes) for (const j of nodes) if (i !== j && le(i, j)) indegree.set(j, (indegree.get(j) ?? 0) + 1)
	const order: number[] = []
	const ready = nodes.filter((i) => indegree.get(i) === 0)
	while (ready.length > 0) {
		ready.sort((a, b) => a - b)
		const i = ready.shift() as number
		order.push(i)
		for (const j of nodes) {
			if (i === j || !le(i, j)) continue
			const d = (indegree.get(j) ?? 0) - 1
			indegree.set(j, d)
			if (d === 0) ready.push(j)
		}
	}
	const best = new Map<number, number[]>()
	let top: number[] = []
	for (const i of order) {
		let chain = [i]
		for (const j of order) {
			if (j === i) break
			const prev = best.get(j)
			if (!prev || prev.length > MAX_GROUP || !le(j, i) || !prev.every((k) => le(k, i))) continue
			const next = [...prev, i]
			if (better(next, chain)) chain = next
		}
		best.set(i, chain)
		if (better(chain, top)) top = chain
	}
	return top
}

/** The best open / high / low / close among `remaining`, as [low, open,
 * close, high]: a low at or below and a high at or above two columns that
 * `cross` (each above the other on some row), the first of those two by
 * field order the open. Null when there is none. */
const crossingPair = (
	remaining: ReadonlySet<number>,
	le: (i: number, j: number) => boolean,
	better: Better,
	crosses: (i: number, j: number) => boolean
): number[] | null => {
	const nodes = [...remaining].sort((a, b) => a - b)
	let best: number[] | null = null
	for (const lo of nodes) {
		for (const hi of nodes) {
			if (lo === hi || !le(lo, hi)) continue
			const between = nodes.filter((x) => x !== lo && x !== hi && le(lo, x) && le(x, hi))
			for (let a = 0; a < between.length; a++) {
				for (let b = a + 1; b < between.length; b++) {
					const open = between[a] as number
					const close = between[b] as number
					if (le(open, close) || le(close, open) || !crosses(open, close)) continue
					const group = [lo, open, close, hi]
					if (!best || better(group, best)) best = group
				}
			}
		}
	}
	return best
}

/** A chain of columns, low → high, as the summary it is: inner pairs
 * first; the middle one, with an odd count, the center (5 → a box, 7 →
 * percentiles, 3 → a center inside its limits). */
const chainSummary = (names: readonly string[]): IntervalSummary => {
	const n = names.length
	const pairs: SummaryPair[] = []
	if (n % 2 === 1) {
		const mid = (n - 1) / 2
		for (let k = 1; k <= mid; k++) pairs.push({ from: names[mid - k] ?? "", to: names[mid + k] ?? "" })
		const center = names[mid] ?? ""
		if (n === 5) return { kind: "box", center, pairs, fromValues: true }
		if (n === 7) return { kind: "quantiles", center, pairs, fromValues: true }
		return { kind: "limits", center, pairs, fromValues: true }
	}
	const lo = n / 2 - 1
	for (let k = 0; k <= lo; k++) pairs.push({ from: names[lo - k] ?? "", to: names[lo + 1 + k] ?? "" })
	return { kind: "limits", center: null, pairs, fromValues: true }
}

/** The summaries the values alone show, among the quantitative columns no
 * name gave a role, no guard speaks for and no name-found summary uses
 * (rule 9). Columns are a summary when they keep ONE order on every row —
 * strict: here the values are the only evidence — share one $ / % format,
 * typical values within 100×, and don't mix a rate with a count. By count,
 * low → high: 2 → a range; 3 → a center inside a range; 4 → two nested
 * ranges; 5 → min / q1 / median / q3 / max (a box); 6 → three nested
 * ranges; 7 → a center inside three. Two columns bracketing two that cross
 * (lo ≤ {o, c} ≤ hi on every row, o and c each above the other somewhere)
 * → open / high / low / close, the first of the crossing two by field order
 * the open. More than seven in one order is a cascade (a P&L's lines), not
 * a summary. The largest group goes first, then — among groups of one size
 * — one whose names share a first or last word, then the one spanning the
 * fewest columns, then field order; its columns leave the pool and the
 * next group is found, so groups never share a column. */
const valueSummaries = (
	all: readonly Column[],
	free: readonly Column[],
	rows: ReadonlyArray<Record<string, string>>,
	values: Values
): IntervalSummary[] => {
	const pool = free.slice(0, MAX_VALUE_COLUMNS)
	if (pool.length < 2) return []
	// An even sample of each column: the cheap first look.
	const stride = Math.max(1, Math.ceil(rows.length / SAMPLE_ROWS))
	const read: FreeColumn[] = []
	for (const col of pool) {
		const n = Math.ceil(rows.length / stride)
		const sample = new Float64Array(n)
		let held = 0
		let whole = true
		let yearLike = true
		for (let k = 0; k < n; k++) {
			const v = parseNumericCell(rows[k * stride]?.[col.name])
			sample[k] = v === null ? Number.NaN : v
			if (v === null) continue
			held++
			if (!Number.isInteger(v)) whole = false
			if (!Number.isInteger(v) || v < 1800 || v > 2200) yearLike = false
		}
		// Too few values, or whole numbers 1800–2200: a year, not a measure.
		if (held < MIN_ROWS || yearLike) continue
		const rate = col.formatHint === "percent" || col.tokens.some((t) => RATE_WORDS.has(t))
		const count = !rate && (whole || col.tokens.some((t) => COUNT_WORDS.has(t)))
		read.push({ col, sample, typical: sampleTypical(sample), rate, count })
	}
	const m = read.length
	if (m < 2) return []
	// below[i * m + j]: column i at or below column j on every row.
	const below = new Uint8Array(m * m)
	const fits = (a: FreeColumn, b: FreeColumn): boolean => {
		if (a.col.formatHint !== b.col.formatHint) return false
		if ((a.rate && b.count) || (a.count && b.rate)) return false
		const lo = Math.min(a.typical, b.typical)
		const hi = Math.max(a.typical, b.typical)
		return lo === 0 || hi / lo <= MAX_SCALE_RATIO
	}
	for (let i = 0; i < m; i++) {
		for (let j = i + 1; j < m; j++) {
			const a = read[i] as FreeColumn
			const b = read[j] as FreeColumn
			if (!fits(a, b)) continue
			const up = neverAbove(a.sample, b.sample)
			const down = neverAbove(b.sample, a.sample)
			if (!up && !down) continue
			const va = values(a.col.name)
			const vb = values(b.col.name)
			if (up && orderedEverywhere(va, vb)) below[i * m + j] = 1
			else if (down && orderedEverywhere(vb, va)) below[j * m + i] = 1
		}
	}
	const le = (i: number, j: number): boolean => below[i * m + j] === 1
	const index = (i: number): number => read[i]?.col.index ?? 0
	// Tie-breakers between groups of one size: names that share a first or
	// last word, then the narrowest span of columns, then field order.
	const sharesName = (members: readonly number[]): boolean => {
		const tokens = members.map((i) => read[i]?.col.tokens ?? [])
		if (tokens.some((t) => t.length < 2)) return false
		const first = tokens[0]?.[0]
		const last = tokens[0]?.[(tokens[0]?.length ?? 1) - 1]
		return tokens.every((t) => t[0] === first) || tokens.every((t) => t[t.length - 1] === last)
	}
	const span = (members: readonly number[]): number => {
		let lo = Number.POSITIVE_INFINITY
		let hi = Number.NEGATIVE_INFINITY
		for (const i of members) {
			if (index(i) < lo) lo = index(i)
			if (index(i) > hi) hi = index(i)
		}
		return hi - lo
	}
	const better = (a: readonly number[], b: readonly number[]): boolean => {
		if (a.length !== b.length) return a.length > b.length
		const sa = sharesName(a)
		if (sa !== sharesName(b)) return sa
		const wa = span(a)
		const wb = span(b)
		if (wa !== wb) return wa < wb
		const fa = [...a].map(index).sort((x, y) => x - y)
		const fb = [...b].map(index).sort((x, y) => x - y)
		for (let k = 0; k < fa.length; k++) if (fa[k] !== fb[k]) return (fa[k] ?? 0) < (fb[k] ?? 0)
		return false
	}
	const nameOf = (i: number): string => read[i]?.col.name ?? ""
	const crossed = new Map<number, boolean>()
	const crosses = (i: number, j: number): boolean => {
		const key = i * m + j
		let hit = crossed.get(key)
		if (hit === undefined) {
			hit = cross(values(nameOf(i)), values(nameOf(j)))
			crossed.set(key, hit)
		}
		return hit
	}
	const out: IntervalSummary[] = []
	const remaining = new Set<number>(Array.from({ length: m }, (_, i) => i))
	const discrete = all.filter((c) => c.type === "categorical" || c.type === "ordinal")
	for (;;) {
		const chain = longestChain(remaining, le, better)
		const ohlc = crossingPair(remaining, le, better, crosses)
		const takeOhlc = ohlc !== null && (chain.length < 4 || (chain.length === 4 && better(ohlc, chain)))
		const group = takeOhlc && ohlc ? ohlc : chain
		if (group.length < 2) break
		for (const i of group) remaining.delete(i)
		// A cascade — more columns in one order than a chart draws — takes
		// every column in order with it along: no part of it is a summary.
		if (group.length > MAX_GROUP) {
			for (const i of [...remaining]) if (group.some((g) => le(g, i) || le(i, g))) remaining.delete(i)
			continue
		}
		const names = group.map(nameOf)
		if (!heldTogether(names.map((n) => values(n)))) continue
		if (takeOhlc) {
			const [low, open, close, high] = names as [string, string, string, string]
			out.push({
				kind: "ohlc",
				open,
				high,
				low,
				close,
				direction: directionField(rows, discrete, values(open), values(close)),
				fromValues: true,
			})
		} else out.push(chainSummary(names))
	}
	return out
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
		const [vo, vh, vl, vc] = [open, high, low, close].map((c) => values(c.name)) as [
			Float64Array,
			Float64Array,
			Float64Array,
			Float64Array,
		]
		// A set that can't draw a candlestick (too few rows holding all four,
		// mixed units) claims nothing: its low / high stay a plain range by
		// their names (Range bars, a dumbbell). A close above the high draws
		// as it is.
		if (!heldTogether([vo, vh, vl, vc])) continue
		if (!unitsAgree([open, high, low, close], values)) continue
		// A usable one claims all four: its low / high are no range of their
		// own.
		for (const c of [open, high, low, close]) taken.add(c.name)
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
		if (!heldTogether([values(a.name), values(b.name)]) || !unitsAgree([a, b], values)) continue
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
			if (!heldTogether([values(lo.name), values(hi.name)])) continue
			pairs.push({ lo, hi, rank })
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
			if (!heldTogether([values(lo.name), values(hi.name)])) continue
			pairs.push({ lo, hi, rank: null })
		}
		if (pairs.length > 0) families.push({ stem, ranked: false, pairs })
	}
	for (const family of families) {
		const nested = nest(family.pairs, family.ranked, values)
		const inner = nested[0]
		if (!inner) continue
		const innerLo = values(inner.lo.name)
		const innerHi = values(inner.hi.name)
		// The pairs must agree among themselves; a center that can't go with
		// them (two equally good, another format, 100× off) is left out and
		// the pairs stay a summary without one — Range bars and the dumbbell
		// still draw them.
		const pairColumns = nested.flatMap((p) => [p.lo, p.hi])
		if (!unitsAgree(pairColumns, values)) continue
		const picked = pickCenter(
			family.stem,
			centerCandidates(family.stem, centers, untaken),
			family.ranked ? "median" : "mean",
			(c) => rowsBetween(values(c.name), innerLo, innerHi)
		)
		const center =
			picked === "tied" || (picked && !unitsAgree([picked, ...pairColumns], values)) ? null : picked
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

	// ± spreads, each around one center: a candidate only where the spread
	// is a ± margin around it (never negative, smaller, the same units).
	for (const spread of free.filter((c) => c.role?.kind === "spread")) {
		const amount = values(spread.name)
		const candidates = centerCandidates(spread.stem, centers, untaken).filter(
			(c) =>
				spreadHolds(amount, values(c.name)) &&
				typical(amount) < typical(values(c.name)) &&
				unitsAgree([c, spread], values)
		)
		const center = pickCenter(spread.stem, candidates, "mean")
		if (center === null || center === "tied") continue
		summaries.push({ kind: "plusMinus", center: center.name, amount: spread.name })
	}

	// Values alone (rule 9), over the columns the names left: no role, no
	// guard, in no summary the names found (names win), and not named as
	// something else — an identifier or code, a coordinate, a year, one of a
	// family of categories.
	const used = new Set(summaries.flatMap(summaryFields))
	const unnamed = numeric.filter(
		(c) =>
			c.role === null &&
			!c.guarded &&
			!used.has(c.name) &&
			!c.tokens.some((t) => ID_WORDS.has(t) || COORDINATE_WORDS.has(t) || YEAR_NAME_WORDS.has(t)) &&
			!inCategoryFamily(c, all)
	)
	const fromValues = valueSummaries(all, unnamed, rows, values)

	if (summaries.length === 0 && fromValues.length === 0) return EMPTY_INTERVAL_DETECTION

	const firstIndex = (s: IntervalSummary): number => {
		let min = Number.POSITIVE_INFINITY
		for (const name of summaryFields(s)) {
			const i = all.findIndex((c) => c.name === name)
			if (i >= 0 && i < min) min = i
		}
		return min
	}
	// The names' summaries first, by kind then field order; the values' after
	// them, in the order they were found (the best group first).
	summaries.sort(
		(a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || firstIndex(a) - firstIndex(b)
	)
	for (const s of fromValues) summaries.push(s)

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
