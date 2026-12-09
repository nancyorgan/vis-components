import { useAtomValue } from "jotai"
import { useMemo } from "react"

import { buildDrawnModel, type DrawnModel } from "../lib/legend/drawnModel"
import { renderChannelConfigsAtom, renderDataLabelsEncodingsAtom } from "./renderConfigs"
import { usePartsContext } from "./usePartsContext"

/** The drawn model of the chart being edited (`lib/legend/drawnModel`):
 *  what it paints, each property's source. Built from the parts context the
 *  menus ask (stored configs) and the render configs the chart draws from. */
export const useDrawnModel = (): DrawnModel => {
	const parts = usePartsContext()
	const render = useAtomValue(renderChannelConfigsAtom)
	const labels = useAtomValue(renderDataLabelsEncodingsAtom)
	return useMemo(() => buildDrawnModel({ parts, render, labels }), [parts, render, labels])
}
