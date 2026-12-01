/** The Interval line's own "Vary by"s: its thickness (Size → Interval line)
 * and its dash (Pattern → Interval line).
 *
 * The Interval line is every stroke the intervals draw — error bars and their
 * caps, a Segment's line, the Ticks, a box's outline, whiskers and median, a
 * bar's outline. One row is one interval mark, so a "Vary by" reads the
 * mark's own row.
 *
 *  - Thickness, like the marks' outline (`shape.outlineWidthField` /
 *    `outlineWidthByValue`): `shape.intervalLineWidthField` names a
 *    categorical or ordinal variable and `intervalLineWidthByValue` holds one
 *    thickness per level, seeded at the single thickness. A row with no
 *    value, or a level with no entry, takes the single thickness. The role
 *    factors (a thick error bar 2.5 ×, a box's median 1.5 ×) multiply the
 *    row's thickness as they multiply the single one.
 *  - Dash, like the Interval fill's pattern (`pattern.intervalField`):
 *    `pattern.intervalLineField` absent = Auto (the Pattern variable), null =
 *    none (one dash), a name = that variable. Its resolver lives in
 *    `./intervalLineDash` (it needs the dash recipes); what a pick stores
 *    lives here, beside the thickness's.
 *
 * What a pick stores is ONE function each (`intervalLineWidthVaryBy`,
 * `withIntervalLineDashVaryBy`), called by the Size / Pattern panels and by
 * a settings patch (`lib/settingEffects.ts`) alike. Pure: no store, no
 * React. */

import type { IntervalDrawAs, PatternConfig, ShapeConfig } from "./channelConfig"
import { resolveConnectionThickness } from "./connectionThickness"
import { resolveIntervalLineWidth } from "./intervals"
import { thicknessByLevel } from "./thicknessVaryBy"

type Row = Record<string, unknown>

type IntervalLineWidthShape = Pick<
	ShapeConfig,
	"intervalLineWidth" | "intervalLineWidthField" | "intervalLineWidthByValue"
>

/** The Interval line's thickness for one mark: its row's level's thickness
 *  while the line varies by a variable, else the single thickness (its own,
 *  else its Draw as's default — `resolveIntervalLineWidth`). The same lookup
 *  a line's and an outline's thickness use (`resolveConnectionThickness`),
 *  so a blank or missing value, or a level with no entry, takes the single
 *  thickness. ONE resolver for everything that needs the width — the
 *  strokes themselves and any geometry that clears them (a label beside a
 *  thick error bar) — so a varied thickness is honored everywhere. */
export const intervalLineWidthResolver = (
	shape: IntervalLineWidthShape | undefined,
	drawAs: IntervalDrawAs | null | undefined
): ((row: Row | undefined) => number) => {
	const thickness = resolveIntervalLineWidth(shape, drawAs)
	const field = shape?.intervalLineWidthField ?? null
	const byValue = shape?.intervalLineWidthByValue
	if (!field || !byValue) return () => thickness
	return (row) => resolveConnectionThickness({ groupKey: null, thickness, byValue, field, row })
}

/** What Size → Interval line → "Vary by" stores — the panel's pick and a
 *  settings patch's alike. A variable SEEDS one thickness per level (its
 *  `levels`, in display order) at the single thickness the section shows —
 *  the line's own, else its Draw as's default — so nothing changes until a
 *  level is edited; `null` ("— none —") clears both keys. The single
 *  thickness itself is left as it is. */
export const intervalLineWidthVaryBy = (
	shape: Pick<ShapeConfig, "intervalLineWidth"> | undefined,
	field: string | null,
	levels: readonly string[],
	drawAs: IntervalDrawAs | null | undefined
): Required<Pick<ShapeConfig, "intervalLineWidthField" | "intervalLineWidthByValue">> =>
	field === null
		? { intervalLineWidthField: null, intervalLineWidthByValue: {} }
		: {
				intervalLineWidthField: field,
				intervalLineWidthByValue: thicknessByLevel(levels, resolveIntervalLineWidth(shape, drawAs)),
			}

/** The variable the Interval line's dash varies by: under Auto (the key
 *  absent) the Pattern variable (`patternField`, null when none is mapped),
 *  else its own pick (null = none). */
export const intervalLineDashField = (
	pattern: Pick<PatternConfig, "intervalLineField"> | undefined,
	patternField: string | null
): string | null =>
	pattern?.intervalLineField === undefined ? patternField : pattern.intervalLineField

/** What Pattern → Interval line → "Vary by" stores — the panel's pick and a
 *  settings patch's alike: `undefined` (Auto) drops the key, so the line
 *  follows the Pattern variable; `null` (none) or a variable is stored. The
 *  per-level and default picks are kept as they are (keyed by level, they
 *  come back with their variable), as the Interval fill's are. */
export const withIntervalLineDashVaryBy = <P extends PatternConfig>(
	pattern: P,
	next: string | null | undefined
): P => {
	const { intervalLineField: _previous, ...rest } = pattern
	return (next === undefined ? rest : { ...rest, intervalLineField: next }) as P
}
