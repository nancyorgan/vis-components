import { useMemo } from "react"
import { useAtomValue } from "jotai"

import {
	DEFAULT_LEGEND_CONFIG,
	resolveLegendHidden,
	type LegendChannel,
} from "../lib/labelsConfig"
import {
	planLegendSectionList,
	planLegendSections,
	sectionLegendKeys,
	type LegendPlan,
	type PlanLegendSectionsInput,
} from "../lib/legendSections"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentLegendConfigAtom,
} from "./atoms"
import {
	renderChannelConfigsAtom,
	renderDataLabelsConfigAtom,
	renderDataLabelsEncodingsAtom,
} from "./renderConfigs"
import { sectionSwatchLookup, swatchDrawContext } from "../lib/legendSwatch"
import { useChartModeDef } from "./useChartModeDef"
import { useDrawnParts } from "./usePartsContext"
import { useCurrentDatasetView } from "./useCurrentDatasetView"
import { useCurrentTheme } from "./useCurrentTheme"

const NO_EXTRAS = { top: 0, right: 0, bottom: 0, left: 0 }

/** What the planner reads, as the Legend hands it over (the RENDER configs,
 *  the data labels, the mode's default-hidden channels, the theme's swatch
 *  defaults). Null while there is no dataset. */
const useLegendPlanInput = (): PlanLegendSectionsInput | null => {
	const storedEncodings = useAtomValue(currentEncodingsAtom)
	const configs = useAtomValue(currentChannelConfigsAtom)
	const renderConfigs = useAtomValue(renderChannelConfigsAtom)
	const dataLabelsCfg = useAtomValue(renderDataLabelsConfigAtom)
	const dataLabelsEncodings = useAtomValue(renderDataLabelsEncodingsAtom)
	const legendCfg = useAtomValue(currentLegendConfigAtom)
	const labels = useAtomValue(currentLabelsAtom)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const dataset = useCurrentDatasetView()
	const modeDef = useChartModeDef()
	const theme = useCurrentTheme()
	const drawn = useDrawnParts()
	return useMemo(() => {
		if (!dataset) return null
		const merged = { ...DEFAULT_LEGEND_CONFIG, ...legendCfg }
		return {
			encodings: storedEncodings,
			configs: renderConfigs,
			storedConfigs: configs,
			dataset,
			overrides,
			labels,
			legendCfg: { ...merged, hidden: resolveLegendHidden(merged.hidden, modeDef.legend) },
			modeDef,
			insideExtras: NO_EXTRAS,
			levelOrders,
			swatchTheme: theme,
			// The swatches as the Legend draws them, for the width estimate.
			swatchOf: sectionSwatchLookup(
				swatchDrawContext({ cfg: merged, theme, configs: renderConfigs, encodings: storedEncodings, modeDef, drawn })
			),
			intervalTheme: theme,
			dataLabels: { cfg: dataLabelsCfg, encodings: dataLabelsEncodings },
		}
	}, [
		storedEncodings,
		configs,
		renderConfigs,
		dataLabelsCfg,
		dataLabelsEncodings,
		legendCfg,
		labels,
		overrides,
		levelOrders,
		dataset,
		modeDef,
		theme,
		drawn,
	])
}

/** The legend's sections as the Legend draws them (`planLegendSections`,
 *  with the same inputs), for the sidebar: which sections exist, what folded
 *  into or is drawn through which (the "Legend titles" rows and the Legend
 *  panel's swatch subsections are named for every legend a section shows).
 *  Null while there is no dataset or nothing draws. */
export const useLegendPlan = (): LegendPlan | null => {
	const input = useLegendPlanInput()
	return useMemo(() => (input ? planLegendSections(input) : null), [input])
}

/** The legends in the AUTOMATIC order they draw in — no user order, nothing
 *  hidden — each as the legend keys it shows (a combined legend's several,
 *  else one), so the "Legends shown" rows list the legends as they stack
 *  before any arrow is used, one row per legend, and a row (or one part of
 *  a combined legend) keeps its place when it is switched off. */
export const useLegendAutomaticGroups = (): LegendChannel[][] => {
	const input = useLegendPlanInput()
	return useMemo(() => {
		if (!input) return []
		const list = planLegendSectionList({
			...input,
			legendCfg: { ...input.legendCfg, hidden: {}, order: undefined },
		})
		return list ? list.sections.map(sectionLegendKeys) : []
	}, [input])
}
