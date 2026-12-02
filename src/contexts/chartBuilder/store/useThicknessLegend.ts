import { useMemo } from "react"
import { useAtomValue } from "jotai"

import { effectiveType } from "../lib/fieldType"
import { intervalEndLevels } from "../lib/intervalEnds"
import { DEFAULT_LEGEND_CONFIG, resolveLegendHidden } from "../lib/labelsConfig"
import { planLegendSections, type ThicknessSection } from "../lib/legendSections"
import { sizeSections } from "../lib/markParts"
import {
	THICKNESS_LEGEND_KEYS,
	THICKNESS_STROKES,
	thicknessLegendMembers,
	type ThicknessLegendKey,
} from "../lib/thicknessLegend"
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
import { usePartsContext } from "./usePartsContext"

const NO_EXTRAS = { top: 0, right: 0, bottom: 0, left: 0 }

/** The thickness legends (`lib/thicknessLegend`) as the sidebar reads them:
 *  which strokes have one at all (`mapped` — one "Legends shown" toggle
 *  each, named for the chart's stroke: "Point outline thickness", "Line
 *  thickness"), the thickness sections the Legend draws on their own
 *  (`sections` — after hiding and folding, one "Legend titles" row each),
 *  and the variables a shown one varies by, once per stroke (`fields` —
 *  what "Combine legends with same variables" can fold or split). The same planner the Legend
 *  runs, so the lists can't disagree with what is drawn. */
export const useThicknessLegend = (): {
	mapped: Array<{ key: ThicknessLegendKey; label: string }>
	sections: ThicknessSection[]
	fields: string[]
} => {
	const parts = usePartsContext()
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
		if (!dataset) return { mapped: [], sections: [], fields: [] }
		const sizes = sizeSections(parts)
		const hasField = (n: string) => dataset.fields.some((f) => f.name === n)
		const members = thicknessLegendMembers({
			sizeSections: sizes,
			configs: renderConfigs,
			encodings: storedEncodings,
			hasField,
			levelsOf: (n) =>
				hasField(n) ? fieldLevels(dataset.rows, n, effectiveType(dataset, n, overrides), levelOrders[n]) : [],
			endLevels: intervalEndLevels(parts.interval),
		})
		const mapped = THICKNESS_STROKES.filter((stroke) => members.some((m) => m.stroke === stroke)).map(
			(stroke) => {
				const title = sizes.find((s) => s.kind === stroke)?.title
				return {
					key: THICKNESS_LEGEND_KEYS[stroke],
					label: title ? `${title} thickness` : `${stroke} thickness`,
				}
			}
		)
		const merged = { ...DEFAULT_LEGEND_CONFIG, ...legendCfg }
		const hidden = resolveLegendHidden(merged.hidden, modeDef.legend)
		// Once per stroke: each is a legend of its own on its variable.
		const byStroke = new Map<string, string>()
		for (const m of members)
			if (!hidden[THICKNESS_LEGEND_KEYS[m.stroke]]) byStroke.set(`${m.stroke}:${m.field}`, m.field)
		const fields = [...byStroke.values()]
		if (mapped.length === 0) return { mapped, sections: [], fields }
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
			sections: (planned?.sections ?? []).filter((s): s is ThicknessSection => s.kind === "thickness"),
			fields,
		}
	}, [parts, storedEncodings, configs, renderConfigs, legendCfg, labels, overrides, levelOrders, dataset, modeDef, theme])
}
