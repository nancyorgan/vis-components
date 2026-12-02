import { useMemo } from "react"
import { useAtomValue } from "jotai"

import {
	INTERVAL_LEGEND_KEYS,
	intervalLegendMembers,
	type IntervalLegendKey,
} from "../lib/intervalLegend"
import { effectiveType } from "../lib/fieldType"
import { INTERVALS_KEY } from "../lib/intervalsVariable"
import { DEFAULT_LEGEND_CONFIG, resolveLegendHidden } from "../lib/labelsConfig"
import { planLegendSections, type IntervalSection } from "../lib/legendSections"
import { fieldLevels } from "../lib/thicknessVaryBy"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentLegendConfigAtom,
} from "./atoms"
import { renderChannelConfigsAtom } from "./renderConfigs"
import { useChartModeDef } from "./useChartModeDef"
import { useCurrentTheme } from "./useCurrentTheme"
import { useCurrentDatasetView } from "./useCurrentDatasetView"
import { useIntervalPlan } from "./useIntervalPlan"

const NO_EXTRAS = { top: 0, right: 0, bottom: 0, left: 0 }

/** The intervals' parts' legend (`lib/intervalLegend`) as the sidebar reads
 *  it: which parts have a legend at all (`mapped` — one "Legends shown"
 *  toggle each, shown or not), and the interval sections the Legend draws
 *  (`sections` — after hiding and folding, one "Legend titles" row each).
 *  The same planner the Legend runs (`planLegendSections`), so the lists
 *  can't disagree with what is drawn. */
export const useIntervalLegend = (): {
	mapped: IntervalLegendKey[]
	sections: IntervalSection[]
	/** The variables a shown part varies by, once per part ("Intervals" as
	 *  its in-memory key) — what the "Combine legends with same variables"
	 *  toggle can fold or split, counted like channels sharing a variable. */
	fields: string[]
} => {
	const { plan } = useIntervalPlan()
	const storedEncodings = useAtomValue(currentEncodingsAtom)
	const configs = useAtomValue(currentChannelConfigsAtom)
	const renderConfigs = useAtomValue(renderChannelConfigsAtom)
	const legendCfg = useAtomValue(currentLegendConfigAtom)
	const labels = useAtomValue(currentLabelsAtom)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const dataset = useCurrentDatasetView()
	const modeDef = useChartModeDef()
	const theme = useCurrentTheme()
	return useMemo(() => {
		const members = intervalLegendMembers({
			plan,
			stored: configs,
			patternField: storedEncodings.pattern?.field ?? null,
			theme,
			// The thickness "Vary by" lists its levels as the Size section does.
			levelsOf: (n) =>
				dataset?.fields.some((f) => f.name === n)
					? fieldLevels(dataset.rows, n, effectiveType(dataset, n, overrides), levelOrders[n])
					: [],
		})
		const mapped = [...new Set(members.map((m) => INTERVAL_LEGEND_KEYS[m.side]))]
		const merged = { ...DEFAULT_LEGEND_CONFIG, ...legendCfg }
		const hidden = resolveLegendHidden(merged.hidden, modeDef.legend)
		const byPart = new Map<string, string>()
		for (const m of members)
			if (!hidden[INTERVAL_LEGEND_KEYS[m.side]])
				byPart.set(`${m.side}:${m.field ?? INTERVALS_KEY}`, m.field ?? INTERVALS_KEY)
		const fields = [...byPart.values()]
		if (mapped.length === 0 || !dataset) return { mapped, sections: [], fields }
		const planned = planLegendSections({
			encodings: storedEncodings,
			configs: renderConfigs,
			storedConfigs: configs,
			dataset,
			overrides,
			labels,
			legendCfg: { ...merged, hidden },
			modeDef,
			insideExtras: NO_EXTRAS,
			intervalTheme: theme,
			levelOrders,
		})
		return {
			mapped,
			sections: (planned?.sections ?? []).filter((s): s is IntervalSection => s.kind === "interval"),
			fields,
		}
	}, [plan, storedEncodings, configs, renderConfigs, legendCfg, labels, overrides, levelOrders, dataset, modeDef, theme])
}
