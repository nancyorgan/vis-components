import { useAtomValue } from "jotai"

import { resolveGlyph } from "../../../lib/customGlyphs"
import { effectiveType } from "../../../lib/fieldType"
import { INTERVAL_ENDS_KEY } from "../../../lib/intervalEnds"
import { INTERVALS_KEY } from "../../../lib/intervalsVariable"
import {
	QUANTITATIVE_LEGEND_CHANNELS,
	shownLegendTitle,
	type LegendChannel,
	type QuantitativeLegendChannel,
} from "../../../lib/labelsConfig"
import { buildLegendContent, type LegendContent } from "../../../lib/legend/content"
import type { Level } from "../../../lib/legend/levels"
import type { ModelPart } from "../../../lib/legend/partTags"
import type { PlannedLegend } from "../../../lib/legend/plan"
import type { VariableRef } from "../../../lib/legend/sources"
import { intervalsLevels, decodesNodes, variableValues } from "../../../lib/legend/values"
import { DEFAULT_SWATCH_FILL, DEFAULT_SWATCH_STROKE } from "../../../lib/legend/swatchSettings"
import { hierarchyHighlightField } from "../../../lib/packedMeasure"
import type { FieldType } from "../../../lib/types"
import { currentFieldLevelOrdersAtom, currentFieldOverridesAtom } from "../../../store/atoms"
import { drawnModelAtom, legendLooksAtom, legendPlanV2Atom, legendValuesContextAtom } from "../../../store/legendPlan"
import { useCurrentDatasetView } from "../../../store/useCurrentDatasetView"
import type { LegendContextBase } from "../Legend"

/** Parts whose legends light nothing on the chart when hovered (like their
 *  color legends always did): the rug and the density curve. */
const UNHOVERED: ReadonlySet<ModelPart> = new Set(["rug", "densityFill", "densityOutline"])

/** What every legend draws (`lib/legend/content`), from the chart as it is
 *  drawn: the plan, the drawn model, and each part's look through the
 *  renderers' own resolvers. Null while there is no data set. */
export const useLegendContent = (ctx: LegendContextBase | null): LegendContent[] | null => {
	const plan = useAtomValue(legendPlanV2Atom)
	const model = useAtomValue(drawnModelAtom)
	const ll = useAtomValue(legendLooksAtom)
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const dataset = useCurrentDatasetView()
	const valuesCtx = useAtomValue(legendValuesContextAtom)
	if (!ctx || !plan || !model || !dataset || !valuesCtx || !ll) return null
	const { configs, theme, labels, legendCfg, themeNeutralStroke } = ctx

	// A flow's ribbons leave only the nodes that send: a node that only
	// receives has none of its own.
	const { looks, scales: lookScales, flow } = ll
	const onNodes = (name: string) => flow !== null && (name === flow.sourceField || name === flow.targetField)
	const senders = flow ? new Set(dataset.rows.map((r) => String(r[flow.sourceField]))) : null
	const NO_RIBBON: ReadonlySet<ModelPart> = new Set(["ribbon"])

	const typeOf = (v: VariableRef): FieldType =>
		v.kind === "field"
			? effectiveType(dataset, v.name, overrides)
			: v.source === "count" || v.source === "density" || v.source === "hexCount"
				? "quantitative"
				: v.source === "depth"
					? "ordinal"
					: "categorical"
	const valuesOf = (v: VariableRef, l: PlannedLegend) => variableValues(v, valuesCtx, { byNode: decodesNodes(l.entries) })
	/** The Intervals name their levels: those that draw the part the legend
	 *  shows (an Interval line legend, the intervals with a line). */
	const namedLevelsOf = (l: PlannedLegend): Level[] | null => {
		if (l.variable.kind !== "derived" || l.variable.source !== "intervals") return null
		const parts = new Set(l.entries.flatMap((e) => e.targets.map((t) => t.part)))
		const side = parts.size === 1 && parts.has("intervalFill") ? "fill" : parts.size === 1 && parts.has("intervalLine") ? "line" : undefined
		return intervalsLevels(valuesCtx, side)
	}
	/** A legend's break and format settings: its shelf channel's. */
	const channelCfgOf = (l: PlannedLegend) => {
		const ch = l.entries.find((e) => (QUANTITATIVE_LEGEND_CHANNELS as string[]).includes(e.key))?.key
		return ch ? legendCfg.channels?.[ch as QuantitativeLegendChannel] : undefined
	}
	/** What hover lights the chart's marks by: the variable's column, or the
	 *  key a derived variable's marks carry. */
	const highlightOf = (l: PlannedLegend): string | undefined => {
		if (!ctx.legendHighlightEnabled) return undefined
		if (l.entries.every((e) => e.targets.every((t) => UNHOVERED.has(t.part)))) return undefined
		const v = l.variable
		if (v.kind === "field") return v.name
		if (v.source === "rootGroup" || v.source === "depth") return hierarchyHighlightField(v.source)
		if (v.source === "intervals") return INTERVALS_KEY
		if (v.source === "intervalEnds") return INTERVAL_ENDS_KEY
		return undefined
	}

	return buildLegendContent({
		plan,
		model,
		looks,
		scales: lookScales,
		typeOf,
		valuesOf,
		pinnedOrderOf: (v) => (v.kind === "field" ? levelOrders[v.name] : undefined),
		namedLevelsOf,
		reverseLevels: ctx.reverseCategorical,
		channelCfgOf,
		storedTitle: (key) => shownLegendTitle(labels, key as LegendChannel),
		highlightOf,
		neutral: {
			fill: theme.legendSwatchColor ?? DEFAULT_SWATCH_FILL,
			stroke: themeNeutralStroke,
			ring: theme.legendSwatchStroke ?? DEFAULT_SWATCH_STROKE,
		},
		size: theme.legendSwatchSize ?? 5,
		glyphOf: (idx) => resolveGlyph(idx, configs.shape?.customGlyphs),
		swatchCfg: legendCfg,
		swatchTheme: theme,
		configs,
		omitOf: (l: PlannedLegend, level: Level) =>
			senders && l.variable.kind === "field" && onNodes(l.variable.name) && !senders.has(level.key)
				? NO_RIBBON
				: undefined,
	})
}
