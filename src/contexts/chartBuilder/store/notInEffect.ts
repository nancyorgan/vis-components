import { atom, useAtomValue } from "jotai"

import { resolveFlowEndpoints } from "../lib/buildFlowGraph"
import type { ChannelConfigs } from "../lib/channelConfig"
import { effectiveType } from "../lib/fieldType"
import {
	findNotInEffect,
	labelVaryByFilter,
	NOTHING_OFF,
	shelfVaryByFilter,
	notInEffectText,
	withoutNotInEffect,
	type NotInEffect,
	type PickKey,
} from "../lib/legend/canShow"
import { drawnParts, partsContext } from "../lib/markParts"
import type { EncodingChannel, Encodings } from "../lib/types"
import {
	currentChannelConfigsAtom,
	currentDataLabelsEncodingsAtom,
	currentEncodingsAtom,
	currentFieldOverridesAtom,
	currentMapConfigAtom,
} from "./atoms"
import { currentDatasetViewAtom } from "./useCurrentDatasetView"

/** What the rule reads: the STORED encodings and configs, the chart they
 *  make, and the whole data set. */
const ruleInputsAtom = atom((get) => {
	const dataset = get(currentDatasetViewAtom)
	if (!dataset) return null
	const encodings = get(currentEncodingsAtom)
	const configs = get(currentChannelConfigsAtom)
	const overrides = get(currentFieldOverridesAtom)
	const getType = (name: string) => effectiveType(dataset, name, overrides)
	const parts = partsContext({ encodings, configs, mapConfig: get(currentMapConfigAtom), getType })
	const ends = parts.modeDef.canvas.flowGeometry !== undefined ? resolveFlowEndpoints(encodings, configs.connection, dataset) : null
	const flowEnds = ends ? { sourceField: ends.sourceField, targetField: ends.targetField } : null
	return { dataset, encodings, configs, parts, flowEnds, getType }
})

/** The picks the chart can't show (`findNotInEffect`, lib/legend/canShow):
 *  stored, listed in the sidebar with a line saying why, and drawn as if
 *  unset. Decided from the STORED encodings and configs over the whole data
 *  set, as the renderers split series. */
export const notInEffectAtom = atom((get): NotInEffect => {
	const inputs = get(ruleInputsAtom)
	if (!inputs) return NOTHING_OFF
	const { dataset, encodings, configs, parts, flowEnds, getType } = inputs
	return findNotInEffect({
		canvas: parts.modeDef.canvas,
		encodings,
		configs,
		rows: dataset.rows,
		flowEnds,
		labels: get(currentDataLabelsEncodingsAtom),
		lineDrawn: drawnParts(parts).line,
		typeOf: getType,
	})
})

/** Which variables the Data Labels' Color and Size rows offer
 *  (`labelVaryByFilter`): `(name, current) => boolean`. */
export const labelVaryByOfferedAtom = atom((get): ((name: string, current?: string | null) => boolean) => {
	const inputs = get(ruleInputsAtom)
	if (!inputs) return () => true
	const { dataset, encodings, configs, parts } = inputs
	return labelVaryByFilter({
		canvas: parts.modeDef.canvas,
		encodings,
		configs,
		rows: dataset.rows,
		fields: dataset.fields.map((f) => f.name),
	})
})

/** Which variables a shelf channel's list offers (`shelfVaryByFilter`):
 *  `(channel, name, current) => boolean`. */
export const shelfOfferedAtom = atom(
	(get): ((channel: EncodingChannel, name: string, current?: string | null) => boolean) => {
		const inputs = get(ruleInputsAtom)
		if (!inputs) return () => true
		const { dataset, encodings, parts, flowEnds } = inputs
		return shelfVaryByFilter({
			canvas: parts.modeDef.canvas,
			encodings,
			rows: dataset.rows,
			flowEnds,
			fields: dataset.fields.map((f) => f.name),
		})
	}
)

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
