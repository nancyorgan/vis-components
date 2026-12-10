import { useAtomValue } from "jotai"
import { useMemo } from "react"

import { buildDrawnModel, type DrawnModel } from "../lib/legend/drawnModel"
import { seriesShadingAtom } from "./legendPlan"
import { renderChannelConfigsAtom, renderDataLabelsEncodingsAtom } from "./renderConfigs"
import { usePartsContext } from "./usePartsContext"

/** The drawn model of the chart being edited (`lib/legend/drawnModel`):
 *  what it paints, each property's source. Built from the parts context the
 *  menus ask (stored configs), the render configs the chart draws from, and
 *  what the data decides (`seriesShadingAtom`, as the legend's model has
 *  it). */
export const useDrawnModel = (): DrawnModel => {
	const parts = usePartsContext()
	const render = useAtomValue(renderChannelConfigsAtom)
	const labels = useAtomValue(renderDataLabelsEncodingsAtom)
	const seriesShading = useAtomValue(seriesShadingAtom)
	return useMemo(() => buildDrawnModel({ parts, render, labels, seriesShading }), [parts, render, labels, seriesShading])
}
