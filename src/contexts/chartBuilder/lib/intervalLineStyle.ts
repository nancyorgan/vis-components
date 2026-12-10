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
 *  - Cap (the Interval panel's Line cap) and the dash's follow-on options
 *    (Pattern → Interval line: "Fill dash gaps", the gap colors, "Apply
 *    pattern to range") live on the interval config (`IntervalConfig
 *    .lineCap` / `dashGapFill` / `dashGapColor` / `dashAlternateColors` /
 *    `dashRange`), the Interval line's own — never Length's or Connection's.
 *
 * What a pick stores is ONE function each (`intervalLineWidthVaryBy`,
 * `withIntervalLineDashVaryBy`, `withIntervalLineSettings`), called by the
 * Size / Pattern / Interval panels and by a settings patch
 * (`lib/settingEffects.ts`) alike. Pure: no store, no React. */

import {
	DEFAULT_DASH_RANGE,
	type ChannelConfigs,
	type IntervalConfig,
	type IntervalDrawAs,
	type PatternConfig,
	type ShapeConfig,
} from "./channelConfig"
import { resolveConnectionThickness } from "./connectionThickness"
import { resolveIntervalLineWidth, type IntervalThicknessTheme } from "./intervals"
import { DEFAULT_LINE_THICKNESS_RANGE, seedThicknessLevels } from "./thicknessVaryBy"
import type { FieldType } from "./types"

type Row = Record<string, unknown>

type IntervalLineWidthShape = Pick<
	ShapeConfig,
	"intervalLineWidth" | "intervalLineWidthField" | "intervalLineWidthByValue"
>

/** The Interval line's thickness for one mark: its row's level's thickness
 *  while the line varies by a variable, else the single thickness (its own,
 *  else its Draw as's default, the theme's where it sets one —
 *  `resolveIntervalLineWidth`). The same lookup
 *  a line's and an outline's thickness use (`resolveConnectionThickness`),
 *  so a blank or missing value, or a level with no entry, takes the single
 *  thickness. ONE resolver for everything that needs the width — the
 *  strokes themselves and any geometry that clears them (a label beside a
 *  thick error bar) — so a varied thickness is honored everywhere. */
export const intervalLineWidthResolver = (
	shape: IntervalLineWidthShape | undefined,
	drawAs: IntervalDrawAs | null | undefined,
	theme: IntervalThicknessTheme | null | undefined
): ((row: Row | undefined) => number) => {
	const thickness = resolveIntervalLineWidth(shape, drawAs, theme)
	const field = shape?.intervalLineWidthField ?? null
	const byValue = shape?.intervalLineWidthByValue
	if (!field || !byValue) return () => thickness
	return (row) => resolveConnectionThickness({ groupKey: null, thickness, byValue, field, row })
}

/** What Size → Interval line → "Vary by" stores — the panel's pick and a
 *  settings patch's alike. A variable SEEDS one thickness per level (its
 *  `levels`, in display order) at the single thickness the section shows —
 *  the line's own, else its Draw as's default — so nothing changes until a
 *  level is edited; an ordered category's start spread across 1 to 6 px
 *  (`seedThicknessLevels`); `null` ("— none —") clears both keys. The single
 *  thickness itself is left as it is. */
export const intervalLineWidthVaryBy = (
	shape: Pick<ShapeConfig, "intervalLineWidth"> | undefined,
	field: string | null,
	levels: readonly string[],
	drawAs: IntervalDrawAs | null | undefined,
	theme: IntervalThicknessTheme | null | undefined,
	/** The variable's type: an ordered category's levels start spread
	 *  (`seedThicknessLevels`). */
	type?: FieldType | null
): Required<Pick<ShapeConfig, "intervalLineWidthField" | "intervalLineWidthByValue">> =>
	field === null
		? { intervalLineWidthField: null, intervalLineWidthByValue: {} }
		: {
				intervalLineWidthField: field,
				intervalLineWidthByValue: seedThicknessLevels({
					type,
					levels,
					thickness: resolveIntervalLineWidth(shape, drawAs, theme),
					range: DEFAULT_LINE_THICKNESS_RANGE,
				}),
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

/** The Draw-as kinds whose Interval line has FREE ends a cap shapes, and so
 *  the kinds the Interval panel's Line cap shows for:
 *  - error bars: each cap's tips, and a thick bar's two ends (it has no
 *    caps);
 *  - ticks: the high–low line's two ends and each tick's outer end.
 *  Not the others: a Segment's line ends at its two end points, under them;
 *  a box's outline and a bar's are closed, and a box's whisker stems meet
 *  the body and their caps (the box draws flush ends, as the computed box
 *  does); a band draws no line. */
export const intervalLineCapShown = (drawAs: IntervalDrawAs | null | undefined): boolean =>
	drawAs === "errorBars" || drawAs === "ticks"

/** The SVG cap the Interval line's strokes draw with: the Line cap pick
 *  ("square" ends flush, SVG butt) where it shows (`intervalLineCapShown`);
 *  round for a Segment's line, as it always drew; undefined (SVG's own flush
 *  ends) for a box's and a bar's strokes, which never set one. */
export const resolveIntervalLineCap = (
	interval: Pick<IntervalConfig, "lineCap"> | undefined,
	drawAs: IntervalDrawAs | null | undefined
): "round" | "butt" | undefined => {
	if (intervalLineCapShown(drawAs)) return interval?.lineCap === "square" ? "butt" : "round"
	return drawAs === "segment" ? "round" : undefined
}

/** Does the Interval line's dash vary by something — its own variable,
 *  Auto's Pattern variable (`patternMapped`), or "Intervals" (picked, even
 *  while it lapses)? While it does, "Apply pattern to range" is hidden and
 *  ignored: the variable says where each dash applies, as on a connecting
 *  line. */
export const intervalLineDashVaries = (
	pattern: Pick<PatternConfig, "intervalLineField" | "intervalLineFieldSource"> | undefined,
	patternMapped: boolean
): boolean =>
	pattern?.intervalLineFieldSource === "intervals" ||
	(pattern?.intervalLineField === undefined ? patternMapped : pattern.intervalLineField !== null)

/** Can the Interval line draw a dash at all — the question its follow-on
 *  options ("Fill dash gaps", the gap colors, "Apply pattern to range") are
 *  offered, and count as edits, by (a connecting line's `lineDashInEffect`
 *  rule): varying by nothing, a default dash or a custom one picked; varying
 *  by something, some level's pick (a level with none draws solid — there
 *  is no auto-cycle). "Blank" reads as solid here. */
export const intervalLineDashInEffect = (
	pattern:
		| Pick<
				PatternConfig,
				| "intervalLineDash"
				| "customIntervalLineDash"
				| "intervalLineDashOverrides"
				| "intervalLineCustomDashOverrides"
		  >
		| undefined,
	varies: boolean
): boolean => {
	if (!varies) {
		const dash = pattern?.intervalLineDash ?? "solid"
		return (dash !== "solid" && dash !== "blank") || !!pattern?.customIntervalLineDash
	}
	return (
		Object.values(pattern?.intervalLineDashOverrides ?? {}).some((o) => typeof o === "number") ||
		Object.values(pattern?.intervalLineCustomDashOverrides ?? {}).some((c) => !!c)
	)
}

/** The Interval line's own settings on the interval config. */
export type IntervalLineSettings = Pick<
	IntervalConfig,
	"lineCap" | "dashGapFill" | "dashGapColor" | "dashAlternateColors" | "dashRange"
>

/** The keys `withIntervalLineSettings` writes — what a settings patch
 *  normalizes through it. */
export const INTERVAL_LINE_SETTING_KEYS = [
	"lineCap",
	"dashGapFill",
	"dashGapColor",
	"dashAlternateColors",
	"dashRange",
] as const satisfies ReadonlyArray<keyof IntervalLineSettings>

/** Is a setting at its untouched value — round, no gap fill, no gap color,
 *  no per-category gap colors, the range off with no bounds? */
const untouched = <K extends keyof IntervalLineSettings>(key: K, value: IntervalLineSettings[K]): boolean => {
	if (value === undefined || value === null) return true
	switch (key) {
		case "lineCap":
			return value === "round"
		case "dashGapFill":
			return value === false
		case "dashAlternateColors":
			return Object.keys(value as Record<string, string>).length === 0
		case "dashRange": {
			const r = { ...DEFAULT_DASH_RANGE, ...(value as IntervalConfig["dashRange"]) }
			return !r.enabled && (r.min ?? null) === null && (r.max ?? null) === null
		}
		default:
			return false
	}
}

/** What the Interval line's Line cap (Interval panel) and its dash's gap
 *  fill, gap colors and range (Pattern → Interval line) store — the panels'
 *  picks and a settings patch's alike. Sparse: a setting at its untouched
 *  value is dropped rather than stored (round caps, gap fill off, no gap
 *  color), so an untouched chart stores none of them; an interval config
 *  left empty is removed. The range keeps its typed bounds while it is
 *  switched off, as a connecting line's does. */
export const withIntervalLineSettings = (
	cfg: ChannelConfigs,
	next: Partial<IntervalLineSettings>
): ChannelConfigs => {
	const interval: Record<string, unknown> = { ...cfg.interval }
	for (const key of INTERVAL_LINE_SETTING_KEYS) {
		if (!(key in next)) continue
		const value = next[key]
		if (untouched(key, value)) delete interval[key]
		else interval[key] = value
	}
	if (Object.keys(interval).length > 0) return { ...cfg, interval: interval as IntervalConfig }
	const { interval: _gone, ...rest } = cfg
	return rest
}
