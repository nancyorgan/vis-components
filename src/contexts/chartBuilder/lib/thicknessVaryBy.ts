/** "Thickness, vary by": one entry per level of the chosen field at the
 * current thickness, as the Connection and Length panels seed it. */

import type { ThicknessRange } from "./channelConfig"
import { parseNumericCell } from "./scales"
import { orderedLevels } from "./smartSort"
import type { FieldType } from "./types"
import { uniqueFieldValues } from "./uniqueFieldValues"

/** A field's levels in display order (its pinned order, else smart sort). */
export const fieldLevels = (
	rows: ReadonlyArray<Record<string, unknown>>,
	field: string,
	type: FieldType,
	pinnedOrder?: readonly string[]
): string[] =>
	orderedLevels(uniqueFieldValues(rows, field, { type }), type, pinnedOrder).map((l) => l.value)

export const thicknessByLevel = (levels: readonly string[], thickness: number): Record<string, number> => {
	const seeded: Record<string, number> = {}
	for (const v of levels) seeded[v] = thickness
	return seeded
}

/** A line's (or a segment's) widths for a number on its "Vary by". */
export const DEFAULT_LINE_THICKNESS_RANGE: ThicknessRange = { min: 1, max: 6 }
/** A point outline's, likewise. */
export const DEFAULT_OUTLINE_THICKNESS_RANGE: ThicknessRange = { min: 0.5, max: 4 }

/** A thickness "Vary by" on a NUMBER: the values' extent over the whole data
 *  set (every panel, the legend alike), mapped linearly onto the widths. */
export type NumericThickness = { field: string; domain: readonly [number, number]; range: ThicknessRange }

/** The numeric thickness of `field` over `rows`, or null when it holds no
 *  number. */
export const numericThicknessOf = (
	rows: ReadonlyArray<Record<string, unknown>>,
	field: string,
	range: ThicknessRange
): NumericThickness | null => {
	let lo = Number.POSITIVE_INFINITY
	let hi = Number.NEGATIVE_INFINITY
	for (const row of rows) {
		const v = parseNumericCell(row[field])
		if (v === null || !Number.isFinite(v)) continue
		if (v < lo) lo = v
		if (v > hi) hi = v
	}
	return lo <= hi ? { field, domain: [lo, hi], range } : null
}

/** The width a value draws at; null for a cell that holds no number (it
 *  takes the single thickness). One value across the data set draws at the
 *  range's middle. */
export const numericThicknessWidth = (t: NumericThickness, raw: unknown): number | null => {
	const v = parseNumericCell(raw)
	if (v === null || !Number.isFinite(v)) return null
	const [lo, hi] = t.domain
	const f = hi > lo ? Math.min(1, Math.max(0, (v - lo) / (hi - lo))) : 0.5
	return t.range.min + f * (t.range.max - t.range.min)
}

/** A thickness "Vary by"'s levels as picking it seeds them, as Size does
 *  (Nancy, 2026-12-10): an ORDERED category's spread from the range's
 *  thinnest to its thickest in the levels' order (`levels` comes in
 *  display order); any other category's each at the single thickness, so
 *  nothing changes until a level is edited. Each stays editable. */
export const seedThicknessLevels = (args: {
	type: FieldType | null | undefined
	levels: readonly string[]
	thickness: number
	range: ThicknessRange
}): Record<string, number> => {
	const { levels, range } = args
	if (args.type !== "ordinal" || levels.length < 2) return thicknessByLevel(levels, args.thickness)
	const seeded: Record<string, number> = {}
	levels.forEach((level, i) => {
		seeded[level] = Math.round((range.min + (i / (levels.length - 1)) * (range.max - range.min)) * 10) / 10
	})
	return seeded
}

/** What picking a thickness "Vary by" stores, as the panel and a settings
 *  patch both do it: a category's levels (`seedThicknessLevels`); a number
 *  nothing per level (its widths are a range: the stored one, else the
 *  default). */
export const thicknessVaryByPick = (args: {
	type: FieldType | null | undefined
	levels: () => readonly string[]
	thickness: number
	range: ThicknessRange | undefined
	defaultRange: ThicknessRange
}): { byValue: Record<string, number>; range?: ThicknessRange } =>
	args.type === "quantitative"
		? { byValue: {}, range: args.range ?? args.defaultRange }
		: {
				byValue: seedThicknessLevels({
					type: args.type,
					levels: args.levels(),
					thickness: args.thickness,
					range: args.range ?? args.defaultRange,
				}),
			}
