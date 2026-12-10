import { atom, useAtomValue } from "jotai"

import { resolveFlowEndpoints } from "../lib/buildFlowGraph"
import type { ChannelConfigs } from "../lib/channelConfig"
import { effectiveType } from "../lib/fieldType"
import {
	findNotInEffect,
	NOTHING_OFF,
	notInEffectText,
	withoutNotInEffect,
	type NotInEffect,
	type PickKey,
} from "../lib/legend/canShow"
import { drawnParts, partsContext } from "../lib/markParts"
import type { Encodings } from "../lib/types"
import {
	currentChannelConfigsAtom,
	currentDataLabelsEncodingsAtom,
	currentEncodingsAtom,
	currentFieldOverridesAtom,
	currentMapConfigAtom,
} from "./atoms"
import { currentDatasetViewAtom } from "./useCurrentDatasetView"

/** The picks the chart can't show (`findNotInEffect`, lib/legend/canShow):
 *  stored, listed in the sidebar with a line saying why, and drawn as if
 *  unset. Decided from the STORED encodings and configs over the whole data
 *  set, as the renderers split series. */
export const notInEffectAtom = atom((get): NotInEffect => {
	const dataset = get(currentDatasetViewAtom)
	if (!dataset) return NOTHING_OFF
	const encodings = get(currentEncodingsAtom)
	const configs = get(currentChannelConfigsAtom)
	const overrides = get(currentFieldOverridesAtom)
	const typeOf = (name: string) => effectiveType(dataset, name, overrides)
	const parts = partsContext({ encodings, configs, mapConfig: get(currentMapConfigAtom), getType: typeOf })
	const canvas = parts.modeDef.canvas
	const ends = canvas.flowGeometry !== undefined ? resolveFlowEndpoints(encodings, configs.connection, dataset) : null
	return findNotInEffect({
		canvas,
		encodings,
		configs,
		rows: dataset.rows,
		flowEnds: ends ? { sourceField: ends.sourceField, targetField: ends.targetField } : null,
		labels: get(currentDataLabelsEncodingsAtom),
		lineDrawn: drawnParts(parts).line,
	})
})

/** The encodings and configs as the chart DRAWS them: the stored ones with
 *  every pick not in effect taken out (`withoutNotInEffect`). The render
 *  configs, the aesthetic scales and the legend's model read these; the
 *  sidebar and saving keep reading the stored atoms. */
const effectiveAtom = atom((get): { encodings: Encodings; configs: ChannelConfigs } =>
	withoutNotInEffect(get(currentEncodingsAtom), get(currentChannelConfigsAtom), get(notInEffectAtom))
)
export const effectiveEncodingsAtom = atom((get) => get(effectiveAtom).encodings)
export const effectiveChannelConfigsAtom = atom((get) => get(effectiveAtom).configs)

/** What a part's "Vary by" row says when its pick is not in effect (`PickKey`:
 *  `color:line`, `thickness:line`, …), or null. */
export const useNotInEffectNote = (pick: PickKey): ((field: string | null) => string | null) => {
	const reason = useAtomValue(notInEffectAtom).picks[pick]
	return (field) => (reason && field ? notInEffectText(reason, field) : null)
}
