/** The Interval line's dash (Pattern → Interval line), resolved per mark.
 *
 * One row is one interval mark, so the dash reads the mark's own row: the
 * variable in force (`intervalLineDashField` — Auto follows the Pattern
 * variable) picks the row's level's dash, a custom dasharray first; with no
 * variable, the one default dash. Unlike a connection line, a level with no
 * pick draws SOLID (no auto-cycle): the intervals drew solid before they had
 * a dash, and a Pattern variable mapped for the points must not start
 * dashing them. "Blank" belongs to a line's range window and reads as solid
 * here. */

import { DASH_CYCLE, dashArrayFor, sanitizeCustomDasharray } from "./dashPatterns"
import type { LineDashPattern, PatternConfig, PatternOverride } from "./channelConfig"
import { intervalLineDashField } from "./intervalLineStyle"
import { INTERVAL_STROKE_DEFAULT_WIDTH } from "./intervals"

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
