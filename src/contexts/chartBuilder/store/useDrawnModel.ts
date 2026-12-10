import { useAtomValue } from "jotai"
import { useMemo } from "react"

import { buildDrawnModel, type DrawnModel } from "../lib/legend/drawnModel"
import { modelFactsAtom } from "./legendPlan"
import { effectiveChannelConfigsAtom, effectiveEncodingsAtom } from "./notInEffect"
import { renderChannelConfigsAtom, renderDataLabelsEncodingsAtom } from "./renderConfigs"
import { usePartsContext } from "./usePartsContext"

/** The drawn model of the chart being edited (`lib/legend/drawnModel`):
 *  what it paints, each property's source. Built from the parts context the
 *  menus ask (stored configs), the render configs the chart draws from, and
 *  what the data decides (`modelFactsAtom`, as the legend's model has
 *  it). */
export const useDrawnModel = (): DrawnModel => {
	const stored = usePartsContext()
	// As the chart draws: picks not in effect taken out (`notInEffectAtom`).
	const encodings = useAtomValue(effectiveEncodingsAtom)
	const configs = useAtomValue(effectiveChannelConfigsAtom)
	const parts = useMemo(() => ({ ...stored, encodings, configs }), [stored, encodings, configs])
	const render = useAtomValue(renderChannelConfigsAtom)
	const labels = useAtomValue(renderDataLabelsEncodingsAtom)
	const facts = useAtomValue(modelFactsAtom)
	return useMemo(() => buildDrawnModel({ parts, render, labels, facts }), [parts, render, labels, facts])
}
