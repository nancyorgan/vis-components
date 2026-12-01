import { useMemo } from "react"
import { useAtomValue } from "jotai"

import type { IntervalDrawAs } from "../lib/channelConfig"
import { effectiveType } from "../lib/fieldType"
import {
	intervalDrawAsOptions,
	intervalInertReason,
	resolveIntervalPlan,
	type IntervalInertReason,
	type IntervalPlan,
} from "../lib/intervals"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldOverridesAtom,
} from "./atoms"
import { useChartModeDef } from "./useChartModeDef"
import { useCurrentDatasetView } from "./useCurrentDatasetView"

/** The current chart's intervals, resolved the way the renderer resolves
 *  them (`lib/intervals`): the plan when they draw, why they don't when a
 *  mapped interval is inert, and the Draw-as choices that fit (the plan's
 *  own once it resolves). Mode detection goes through `useChartModeDef`,
 *  field types through the dataset view and the type overrides. */
export const useIntervalPlan = (): {
	plan: IntervalPlan | null
	inert: IntervalInertReason | null
	options: IntervalDrawAs[]
} => {
	const modeDef = useChartModeDef()
	const encodings = useAtomValue(currentEncodingsAtom)
	const configs = useAtomValue(currentChannelConfigsAtom)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const dataset = useCurrentDatasetView()
	return useMemo(() => {
		const getType = dataset
			? (name: string) => effectiveType(dataset, name, overrides)
			: undefined
		const plan = resolveIntervalPlan(modeDef, encodings, configs, getType)
		return {
			plan,
			inert: intervalInertReason(modeDef, encodings, configs, getType),
			options: plan?.options ?? intervalDrawAsOptions(encodings, configs),
		}
	}, [modeDef, encodings, configs, overrides, dataset])
}
