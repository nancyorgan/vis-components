/** A legend's levels: the variable's categories in their order (a pinned
 *  level order first), or — for a number or a date drawn as swatches — its
 *  breaks, labelled as the old legends label them (`legendBreaks`).
 *
 *  Pure. */

import type { LegendChannelConfig } from "../labelsConfig"
import {
	buildLegendFormatter,
	decorateOpenEndLabel,
	defaultLegendFormatter,
	legendDataExtent,
	resolveLegendBreaks,
	resolveLegendChannelConfig,
} from "../legendBreaks"
import { applyLevelOrder } from "../smartSort"
import type { FieldType } from "../types"
import { uniqueValues } from "../uniqueFieldValues"

/** Reorder a discovery-ordered category list to follow the user's pinned
 *  field ordering (from the Fields reorder UI), so the legend lists values
 *  in the same order the axis / marks already use via `makePositionScale`.
 *
 *  No pinned order → discovery order is returned UNCHANGED. This preserves
 *  the historical behavior (and keeps the legend consistent with the marks)
 *  for every field the user hasn't explicitly reordered — in particular we
 *  do NOT smart-sort here, since the per-value color/opacity/etc. scales the
 *  legend reads are themselves built in discovery order. */
export const orderCategories = (
	discovered: string[],
	type: FieldType,
	pinnedOrder: readonly string[] | undefined
): string[] =>
	pinnedOrder && pinnedOrder.length > 0
		? applyLevelOrder(discovered, type, pinnedOrder)
		: discovered

export type Level = {
	/** What hover highlighting matches marks by. */
	key: string
	/** The value the stand-in row holds. */
	value: unknown
	label: string
}

export const isContinuous = (type: FieldType): boolean => type === "quantitative" || type === "temporal"

/** The breaks of a number or a date, with their labels. */
export const breakLevels = (
	values: readonly unknown[],
	type: FieldType,
	channelCfg?: Partial<LegendChannelConfig>
): { breaks: number[]; levels: Level[] } => {
	const breaks = resolveLegendBreaks([...values], type, channelCfg, 5, 2)
	const merged = resolveLegendChannelConfig(channelCfg)
	const fmt = buildLegendFormatter(merged.format, defaultLegendFormatter(breaks, type), { values: breaks, type })
	const ext = legendDataExtent([...values], type)
	return {
		breaks,
		levels: breaks.map((v, i) => ({ key: String(v), value: v, label: decorateOpenEndLabel(fmt(v), i, breaks, ext) })),
	}
}

/** A variable's levels, as its legend lists them. */
export const variableLevels = (args: {
	values: readonly unknown[]
	type: FieldType
	pinnedOrder?: readonly string[]
	/** A stacked chart lists its levels top of the stack first. */
	reverse?: boolean
	channelCfg?: Partial<LegendChannelConfig>
	/** List every level even for a number or a date: a look that can't draw
	 *  in between (a shape, a pattern, a dash) has one per level. */
	asList?: boolean
}): Level[] => {
	const { values, type, pinnedOrder, reverse, channelCfg } = args
	if (isContinuous(type) && !args.asList) return breakLevels(values, type, channelCfg).levels
	const ordered = orderCategories(uniqueValues(values, { type }), type, pinnedOrder)
	const list = reverse ? [...ordered].reverse() : ordered
	return list.map((v) => ({ key: v, value: v, label: v }))
}
