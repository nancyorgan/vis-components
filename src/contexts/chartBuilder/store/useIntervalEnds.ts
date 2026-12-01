import { useMemo } from "react"
import { useAtomValue } from "jotai"

import {
	intervalEndLevels,
	intervalEndsLapsed,
	intervalEndsOptions,
	intervalEndsSourceOf,
	type IntervalEndsChannel,
	type IntervalEndsPart,
} from "../lib/intervalEnds"
import { currentEncodingsAtom } from "./atoms"
import { useIntervalPlan } from "./useIntervalPlan"

/** The chart's "Interval ends" (`lib/intervalEnds`) as the sidebar panels
 *  read it: its levels while a Segment draws (none otherwise), the dropdown
 *  entry a channel offers, whether a channel varies the ends by it now
 *  (`active`), and whether a channel holds the pick while no Segment draws
 *  (`lapsed`). */
export const useIntervalEnds = (): {
	levels: string[]
	options: (
		channel: IntervalEndsChannel | IntervalEndsPart
	) => Array<{ value: string; label: string }>
	active: (channel: IntervalEndsChannel) => boolean
	lapsed: (channel: IntervalEndsChannel) => boolean
} => {
	const { plan } = useIntervalPlan()
	const encodings = useAtomValue(currentEncodingsAtom)
	return useMemo(() => {
		const levels = intervalEndLevels(plan)
		return {
			levels,
			options: (channel) => intervalEndsOptions(channel, plan),
			active: (channel) => levels.length > 0 && intervalEndsSourceOf(encodings[channel]),
			lapsed: (channel) => intervalEndsLapsed(encodings, channel, plan),
		}
	}, [plan, encodings])
}
