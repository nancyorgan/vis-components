/** The Interval line's dash (Pattern → Interval line), resolved per mark.
 *
 * One row is one interval mark, so the dash reads the mark's own row: the
 * variable in force (`intervalLineDashField` — Auto follows the Pattern
 * variable) picks the row's level's dash, a custom dasharray first; with no
 * variable, the one default dash. Unlike a connection line, a level with no
 * pick draws SOLID (no auto-cycle): the intervals drew solid before they had
 * a dash, and a Pattern variable mapped for the points must not start
 * dashing them. "Blank" belongs to a line's range window and reads as solid
 * here.
 *
 * The dash's follow-on options, the connecting line's two, per mark:
 *  - "Apply pattern to range" (`intervalLineDashWindow`): while the dash
 *    varies by nothing, only the marks whose position on the CATEGORY axis
 *    falls in [From, To] take it; the rest draw solid;
 *  - "Fill dash gaps" (`intervalLineGapResolver`): a dashed stroke draws
 *    over a solid underlay in its gap color, the ink paired with its line's
 *    color as a connecting line's gaps take theirs (`resolveDashGapColor`).
 * Both read the interval config (`IntervalConfig.dashRange` /
 * `dashGapFill` / `dashGapColor` / `dashAlternateColors`). */

import { DASH_CYCLE, dashArrayFor, resolveDashGapColor, sanitizeCustomDasharray } from "./dashPatterns"
import type { ChannelConfigs, LineDashPattern, PatternConfig, PatternOverride } from "./channelConfig"
import { intervalLineDashField, intervalLineDashVaries } from "./intervalLineStyle"
import { INTERVAL_STROKE_DEFAULT_WIDTH } from "./intervals"
import { inkPaletteForHue, type ThemeInkFallback } from "./patterns"
import { applyPositionScale, type PositionScale } from "./scales"
import type { FieldType } from "./types"

type Row = Record<string, unknown>

/** A level's dash as its picker shows it: a built-in pattern ("solid" =
 *  None) and the custom dasharray typed for it, if any. */
export type IntervalLineDashPick = {
	pattern: LineDashPattern
	custom: string | null
}

/** A per-level override as the picker's pattern: an index into DASH_CYCLE,
 *  else solid ("none" or no pick). */
export const intervalLineDashPattern = (override: PatternOverride | undefined): LineDashPattern =>
	typeof override === "number" ? (DASH_CYCLE[override % DASH_CYCLE.length] ?? "solid") : "solid"

/** The dasharray of a pick: a custom one that parses wins, else the built-in
 *  pattern's; null = solid. */
const dasharrayOf = (pattern: LineDashPattern, custom: string | null | undefined): string | null =>
	(custom ? sanitizeCustomDasharray(custom) : null) ?? dashArrayFor(pattern)

/** The Interval line's dasharray per row (undefined = solid, ready for an
 *  SVG `strokeDasharray`). `patternField` is the Pattern variable, which
 *  the line follows under Auto. */
export const intervalLineDashResolver = (
	pattern: PatternConfig | undefined,
	patternField: string | null
): ((row: Row) => string | undefined) => {
	const field = intervalLineDashField(pattern, patternField)
	if (field === null) {
		const dash =
			dasharrayOf(pattern?.intervalLineDash ?? "solid", pattern?.customIntervalLineDash) ?? undefined
		return () => dash
	}
	const overrides = pattern?.intervalLineDashOverrides ?? {}
	const customs = pattern?.intervalLineCustomDashOverrides ?? {}
	return (row) => {
		const raw = row[field]
		if (raw === undefined || raw === null || raw === "") return undefined
		const level = String(raw)
		return dasharrayOf(intervalLineDashPattern(overrides[level]), customs[level]) ?? undefined
	}
}

/** A dasharray stretched by `factor`. */
export const scaleDasharray = (dash: string | undefined, factor: number): string | undefined =>
	dash === undefined || factor === 1
		? dash
		: dash
				.split(",")
				.map((n) => String(Number(n) * factor))
				.join(",")

/** The dash a stroke `width` px thick draws with: the dash recipes are
 *  drawn for the Interval line's untouched 3 px, so a thicker stroke — a
 *  level varied up, a thick error bar's 2.5 × — stretches its dash by as
 *  much; with round caps an unstretched dotted line that thick would close
 *  up into a solid one. A thinner stroke keeps the dash as it is. */
export const intervalLineDashAt = (dash: string | undefined, width: number): string | undefined =>
	scaleDasharray(dash, Math.max(1, width / INTERVAL_STROKE_DEFAULT_WIDTH))

/** "Apply pattern to range" on the Interval line: which marks take the dash,
 *  by their position along the CATEGORY axis (px) — the axis the intervals
 *  are laid out along. From / To are raw axis values resolved through that
 *  axis's own scale, as the connecting line's are (`applyPositionScale`: a
 *  number, a date, or a category's name); a bound that is blank or doesn't
 *  resolve is unbounded on its side, From > To swaps, and a mark ON a bound
 *  is inside. Null — every mark takes the dash — while the range is off,
 *  while neither bound resolves, or while the dash varies by something
 *  (`intervalLineDashVaries`: the variable says where each dash applies). */
export const intervalLineDashWindow = (args: {
	channelConfigs: Pick<ChannelConfigs, "interval" | "pattern">
	/** The Pattern variable is mapped (the dash's Auto follows it). */
	patternMapped: boolean
	categoryScale: PositionScale
	categoryType: FieldType
}): ((positionPx: number) => boolean) | null => {
	const { channelConfigs, categoryScale, categoryType } = args
	const range = channelConfigs.interval?.dashRange
	if (!range?.enabled) return null
	if (intervalLineDashVaries(channelConfigs.pattern, args.patternMapped)) return null
	const at = (v: number | string | null | undefined): number | null =>
		v === null || v === undefined || v === "" ? null : applyPositionScale(categoryScale, v, categoryType)
	const minPx = at(range.min)
	const maxPx = at(range.max)
	if (minPx === null && maxPx === null) return null
	let lo = minPx ?? Number.NEGATIVE_INFINITY
	let hi = maxPx ?? Number.POSITIVE_INFINITY
	if (lo > hi) [lo, hi] = [hi, lo]
	return (positionPx) => positionPx >= lo && positionPx <= hi
}

/** "Fill dash gaps" on the Interval line: the color a dashed stroke's gaps
 *  show, per mark — or null while the gaps stay empty (off, the untouched
 *  state). The same chain a connecting line's gaps resolve through
 *  (`resolveDashGapColor`): the mark's Color category's own gap color, then
 *  the single gap color, then the Pattern category's ink (while the dash
 *  follows the Pattern variable), then the pattern ink paired with the
 *  Color variable's color, else with the line's own, else the default ink. */
export const intervalLineGapResolver = (args: {
	channelConfigs: ChannelConfigs
	/** The Color variable (`hue`), its type, and its color for a row before
	 *  Saturation / Brightness (null when none is mapped). */
	hueField: string | null
	hueType: FieldType | undefined
	hueColorOf: (row: Row) => string | null
	/** The Pattern variable — the one whose categories carry Ink colors. */
	patternField: string | null
	themeInkFallback: ThemeInkFallback | undefined
}): ((row: Row, lineColor: string) => string) | null => {
	const { channelConfigs, hueField, patternField } = args
	const interval = channelConfigs.interval
	if (interval?.dashGapFill !== true) return null
	const { palette, inks } = inkPaletteForHue(channelConfigs, args.hueType)
	const dashField = intervalLineDashField(channelConfigs.pattern, patternField)
	const inkByPattern = patternField !== null && dashField === patternField
	const valueOf = (row: Row, field: string | null): string | null => {
		const raw = field === null ? undefined : row[field]
		return raw === undefined || raw === null || raw === "" ? null : String(raw)
	}
	return (row, lineColor) =>
		resolveDashGapColor({
			overrideKeys: [valueOf(row, hueField)],
			patternValue: inkByPattern ? valueOf(row, patternField) : null,
			hueColor: args.hueColorOf(row),
			lineColor,
			overrides: interval.dashAlternateColors ?? {},
			singleOverride: interval.dashGapColor ?? null,
			inkColors: channelConfigs.pattern?.inkColors ?? {},
			palette,
			patternInks: inks,
			themeInkFallback: args.themeInkFallback,
			defaultInk: channelConfigs.defaultPatternInk ?? channelConfigs.patternInkColor ?? null,
		})
}
