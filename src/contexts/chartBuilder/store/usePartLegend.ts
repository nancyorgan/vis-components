import { useMemo } from "react"
import { useAtomValue } from "jotai"

import { DEFAULT_LEGEND_CONFIG, resolveLegendHidden, type LegendChannel } from "../lib/labelsConfig"
import { planLegendSections, type PartSection } from "../lib/legendSections"
import {
	PART_LEGEND_KEYS,
	PART_LEGEND_ORDER,
	partLegendLabel,
	type PartLegendKey,
	type PartLegendMember,
} from "../lib/partLegend"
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
import { useCurrentTheme } from "./useCurrentTheme"
import { useCurrentDatasetView } from "./useCurrentDatasetView"

const NO_EXTRAS = { top: 0, right: 0, bottom: 0, left: 0 }

const PART_KEYS: readonly LegendChannel[] = Object.values(PART_LEGEND_KEYS)

/** The members a plan draws: its part sections', and those drawn through
 *  another section's swatches. */
const drawnMembers = (sections: ReturnType<typeof planLegendSections>): PartLegendMember[] =>
	(sections?.sections ?? []).flatMap((s) =>
		s.kind === "part" ? s.members : s.kind === "combined" ? (s.parts ?? []) : []
	)

/** The part legends (`lib/partLegend`) as the sidebar reads them: which
 *  parts have one at all (`mapped` — one "Legends shown" toggle each, named
 *  for the chart's part and what varies: "Line color", "Point outline
 *  opacity"; offered whether or not it is combined with another legend —
 *  folded into it, or drawn through its swatches — as a Color and a Shape
 *  legend on one variable each keep their toggle while drawn as one), the
 *  part sections the Legend draws on their own (`sections` — after hiding
 *  and folding, one "Legend titles" row each), and the variables a shown
 *  one varies by (`fields` — what "Combine legends with same variables" can
 *  fold or compose). The same planner the Legend runs, so the lists can't
 *  disagree with what is drawn. */
export const usePartLegend = (): {
	mapped: Array<{ key: PartLegendKey; label: string }>
	sections: PartSection[]
	fields: string[]
} => {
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
		if (!dataset) return { mapped: [], sections: [], fields: [] }
		const merged = { ...DEFAULT_LEGEND_CONFIG, ...legendCfg }
		const hidden = resolveLegendHidden(merged.hidden, modeDef.legend)
		const unhidden = { ...hidden }
		for (const key of PART_KEYS) delete unhidden[key]
		const plan = (h: typeof hidden, combineSameVariable: boolean | undefined) =>
			planLegendSections({
				encodings: storedEncodings,
				configs: renderConfigs,
				storedConfigs: configs,
				dataset,
				overrides,
				labels,
				legendCfg: { ...merged, hidden: h, combineSameVariable },
				modeDef,
				insideExtras: NO_EXTRAS,
				intervalTheme: theme,
				levelOrders,
				dataLabels: { cfg: dataLabelsCfg, encodings: dataLabelsEncodings },
			})
		// Every part that would draw a legend, shown or not, combined or not:
		// planned uncombined, where nothing folds away.
		const shown = drawnMembers(plan(unhidden, false))
		const mapped = PART_LEGEND_ORDER.flatMap((part) => {
			const of = shown.filter((m) => m.part === part)
			const first = of[0]
			if (!first) return []
			return [
				{
					key: PART_LEGEND_KEYS[part],
					label: partLegendLabel(first.title, [...new Set(of.map((m) => m.kind))]),
				},
			]
		})
		// The variables a shown part varies by, folded or not, once per part:
		// what the combine toggle acts on.
		const byPart = new Map<string, string>()
		for (const m of drawnMembers(plan(hidden, false)))
			if (!hidden[PART_LEGEND_KEYS[m.part]]) byPart.set(`${m.part}:${m.field}`, m.field)
		const fields = [...byPart.values()]
		if (mapped.length === 0) return { mapped, sections: [], fields }
		return {
			mapped,
			sections: (plan(hidden, merged.combineSameVariable)?.sections ?? []).filter(
				(s): s is PartSection => s.kind === "part"
			),
			fields,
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
	])
}
