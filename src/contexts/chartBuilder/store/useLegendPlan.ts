import { useMemo } from "react"
import { useAtomValue } from "jotai"

import { DEFAULT_LEGEND_CONFIG, resolveLegendHidden } from "../lib/labelsConfig"
import { planLegendSections, type LegendPlan } from "../lib/legendSections"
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
import { useChartModeDef } from "./useChartModeDef"
import { useCurrentDatasetView } from "./useCurrentDatasetView"
import { useCurrentTheme } from "./useCurrentTheme"

const NO_EXTRAS = { top: 0, right: 0, bottom: 0, left: 0 }

/** The legend's sections as the Legend draws them (`planLegendSections`,
 *  with the same inputs — the RENDER configs, the data labels, the mode's
 *  default-hidden channels, the theme's swatch defaults), for the sidebar:
 *  which sections exist, what folded into or is drawn through which (the
 *  "Legend titles" rows and the Legend panel's swatch subsections are named
 *  for every legend a section shows). Null while there is no dataset or
 *  nothing draws. */
export const useLegendPlan = (): LegendPlan | null => {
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
	return useMemo(() => {
		if (!dataset) return null
		const merged = { ...DEFAULT_LEGEND_CONFIG, ...legendCfg }
		return planLegendSections({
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
			intervalTheme: theme,
			dataLabels: { cfg: dataLabelsCfg, encodings: dataLabelsEncodings },
		})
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
	])
}
