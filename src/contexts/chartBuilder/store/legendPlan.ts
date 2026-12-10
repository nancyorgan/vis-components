import { atom, type Getter } from "jotai"

import { effectiveType } from "../lib/fieldType"
import { DEFAULT_LEGEND_CONFIG, resolveLegendHidden, resolveRampLegendStyle, type RampLegendChannel } from "../lib/labelsConfig"
import { buildDrawnModel, type DrawnModel } from "../lib/legend/drawnModel"
import { planLegends, type LegendPlanV2, type PlanEntry } from "../lib/legend/plan"
import type { VariableRef } from "../lib/legend/sources"
import { variableValues, type VariableValuesContext } from "../lib/legend/values"
import { resolveIntervalPlan } from "../lib/intervals"
import { planLegendSectionList, type LegendSectionList, type PlanLegendSectionsInput } from "../lib/legendSections"
import { sectionSwatchLookup, swatchConfigs, swatchDrawContext } from "../lib/legendSwatch"
import { drawnParts, partsContext, type PartsContext } from "../lib/markParts"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentMapConfigAtom,
	renderedLabelsAtom,
} from "./atoms"
import {
	currentThemeAtom,
	renderChannelConfigsAtom,
	renderDataLabelsConfigAtom,
	renderDataLabelsEncodingsAtom,
	renderLegendConfigAtom,
} from "./renderConfigs"
import { currentDatasetViewAtom } from "./useCurrentDatasetView"

/** THE LEGEND'S PLAN, read once. The Legend draws from it and the Legend
 *  and Labels panels read it, so the sidebar can't list a legend the chart
 *  doesn't draw, or miss one it does. Before, the Legend and each sidebar
 *  hook built the planner's input themselves (from different configs) and
 *  re-ran it.
 *
 *  The atoms hold what the planner decides — which legends, holding what —
 *  not the box's layout: that reads the solved plot and measures text, so
 *  the Legend lays out from `legendPlanInputAtom` with those added. */

/** The chart as the mark-parts rules see it (`lib/markParts`), from the
 *  stored configs as the menus ask. Null while there is no data set. */
export const partsContextAtom = atom((get): PartsContext | null => {
	const dataset = get(currentDatasetViewAtom)
	if (!dataset) return null
	const overrides = get(currentFieldOverridesAtom)
	return partsContext({
		encodings: get(currentEncodingsAtom),
		configs: get(currentChannelConfigsAtom),
		mapConfig: get(currentMapConfigAtom),
		getType: (name) => effectiveType(dataset, name, overrides),
	})
})

/** What the planner reads: the RENDER configs, the labels as drawn, the
 *  legend config with the mode's default-hidden legends folded in, the data
 *  labels, the theme's swatch defaults. Null while there is no data set. */
export const legendPlanInputAtom = atom((get): PlanLegendSectionsInput | null => {
	const dataset = get(currentDatasetViewAtom)
	const parts = get(partsContextAtom)
	if (!dataset || !parts) return null
	const { modeDef } = parts
	const encodings = get(currentEncodingsAtom)
	const renderConfigs = get(renderChannelConfigsAtom)
	const theme = get(currentThemeAtom)
	const merged = { ...DEFAULT_LEGEND_CONFIG, ...get(renderLegendConfigAtom) }
	const legendCfg = { ...merged, hidden: resolveLegendHidden(merged.hidden, modeDef.legend) }
	return {
		encodings,
		// The Default shape only draws on glyph marks: a shape stored back
		// when this was a scatter must not resurface in a swatch.
		configs: swatchConfigs(renderConfigs, modeDef.canvas.shapeRole === "glyph"),
		storedConfigs: get(currentChannelConfigsAtom),
		dataset,
		overrides: get(currentFieldOverridesAtom),
		labels: get(renderedLabelsAtom),
		legendCfg,
		modeDef,
		insideExtras: { top: 0, right: 0, bottom: 0, left: 0 },
		levelOrders: get(currentFieldLevelOrdersAtom),
		swatchTheme: theme,
		// Every section's swatch as the Legend draws it (lib/legendSwatch).
		swatchOf: sectionSwatchLookup(
			swatchDrawContext({ cfg: legendCfg, theme, configs: renderConfigs, encodings, modeDef, drawn: drawnParts(parts) })
		),
		intervalTheme: theme,
		dataLabels: { cfg: get(renderDataLabelsConfigAtom), encodings: get(renderDataLabelsEncodingsAtom) },
	}
})

/** The legends the chart draws, in the order they draw. Null = none. */
export const legendSectionsAtom = atom((get): LegendSectionList | null => {
	const input = get(legendPlanInputAtom)
	return input ? planLegendSectionList(input) : null
})

/** The legends with nothing switched off and no order of the user's: one
 *  "Legends shown" row each, so a legend (or one part of a combined one)
 *  switched off keeps its row and its place. */
export const legendSectionsOpenAtom = atom((get): LegendSectionList | null => {
	const input = get(legendPlanInputAtom)
	return input
		? planLegendSectionList({ ...input, legendCfg: { ...input.legendCfg, hidden: {}, order: undefined } })
		: null
})

/** As `legendSectionsOpenAtom`, uncombined: every part's own legend, named
 *  for what varies ("Line color", "Point outline thickness"). */
export const legendSectionsOpenSeparateAtom = atom((get): LegendSectionList | null => {
	const input = get(legendPlanInputAtom)
	return input
		? planLegendSectionList({
				...input,
				legendCfg: { ...input.legendCfg, hidden: {}, order: undefined, combineSameVariable: false },
			})
		: null
})

/** The legends drawn uncombined: what "Combine legends with same variables"
 *  has to combine. */
export const legendSectionsSeparateAtom = atom((get): LegendSectionList | null => {
	const input = get(legendPlanInputAtom)
	return input
		? planLegendSectionList({ ...input, legendCfg: { ...input.legendCfg, combineSameVariable: false } })
		: null
})

// ---------------------------------------------------------------------------
// THE REBUILT PLANNER (stage 4: built beside the old one, drawn only behind
// the development switch; `lib/legend/plan.ts`).

/** The drawn model of the chart (`lib/legend/drawnModel`). Null while there
 *  is no data set. */
export const drawnModelAtom = atom((get): DrawnModel | null => {
	const parts = get(partsContextAtom)
	if (!parts) return null
	return buildDrawnModel({
		parts,
		render: get(renderChannelConfigsAtom),
		labels: get(renderDataLabelsEncodingsAtom),
	})
})

/** The derived variables that are numbers: a bar's Count or Density, a hex
 *  cell's Point count. */
const CONTINUOUS_DERIVED: ReadonlySet<string> = new Set(["count", "density", "hexCount"])

/** What a variable's values are read from (`lib/legend/values`): the data
 *  set, the chart's configs, its flow and its intervals. Null while there
 *  is no data set. */
export const legendValuesContextAtom = atom((get): VariableValuesContext | null => {
	const dataset = get(currentDatasetViewAtom)
	const parts = get(partsContextAtom)
	if (!dataset || !parts) return null
	const encodings = get(currentEncodingsAtom)
	const configs = get(renderChannelConfigsAtom)
	const overrides = get(currentFieldOverridesAtom)
	return {
		dataset,
		encodings,
		configs,
		overrides,
		levelOrders: get(currentFieldLevelOrdersAtom),
		flow: parts.modeDef.canvas.flowGeometry !== undefined,
		intervalPlan: resolveIntervalPlan(parts.modeDef, encodings, configs, (n) => effectiveType(dataset, n, overrides)),
	}
})

/** One run of the planner over the chart (`lib/legend/plan`), with the
 *  legend config's hidden boxes, order and combining as given. Null while
 *  there is no data set. */
const planRun = (
	get: Getter,
	run: { hidden?: boolean; order?: boolean; combine?: boolean }
): LegendPlanV2 | null => {
	const dataset = get(currentDatasetViewAtom)
	const model = get(drawnModelAtom)
	const valuesCtx = get(legendValuesContextAtom)
	if (!dataset || !model || !valuesCtx) return null
	const overrides = get(currentFieldOverridesAtom)
	const cfg = { ...DEFAULT_LEGEND_CONFIG, ...get(renderLegendConfigAtom) }
	const continuous = (v: VariableRef): boolean => {
		if (v.kind === "derived") return CONTINUOUS_DERIVED.has(v.source)
		const t = effectiveType(dataset, v.name, overrides)
		return t === "quantitative" || t === "temporal"
	}
	const rampStyle = (e: PlanEntry): "bar" | "swatches" => {
		if (e.key === "hue" || e.key === "outlineHue" || e.key.startsWith("color:"))
			return cfg.gradientLegendStyle ?? "bar"
		const ramp = (e.key.includes(":") ? e.key.slice(0, e.key.indexOf(":")) : e.key) as RampLegendChannel
		return resolveRampLegendStyle(cfg, ramp, e.variable.kind === "derived")
	}
	return planLegends({
		model,
		hidden: run.hidden === false ? {} : (cfg.hidden ?? {}),
		order: run.order === false ? undefined : cfg.order,
		combine: run.combine === false ? false : cfg.combineSameVariable !== false,
		titles: get(renderedLabelsAtom).legendTitles,
		continuous,
		rampStyle,
		// A variable with no values draws nothing: a derived one the chart
		// isn't drawing (Point count once y is unmapped).
		live: (v) => variableValues(v, valuesCtx).length > 0,
		showAll: run.hidden === false,
	})
}

/** THE legends the chart draws, in the order they draw. */
export const legendPlanV2Atom = atom((get) => planRun(get, {}))

/** As drawn, with nothing switched off and no order of the user's: one
 *  "Legends shown" row each, so a legend (or a box of one) switched off
 *  keeps its row and its place. */
export const legendPlanOpenAtom = atom((get) => planRun(get, { hidden: false, order: false }))

/** As drawn, uncombined: what "Combine legends with same variables" has to
 *  combine. */
export const legendPlanSeparateAtom = atom((get) => planRun(get, { combine: false }))
