import { useAtomValue } from "jotai"
import { useMemo } from "react"

import { slotVaryByFilter } from "../lib/legend/canShow"
import { currentEncodingsAtom } from "./atoms"
import { useChartModeDef } from "./useChartModeDef"
import { useCurrentDatasetView } from "./useCurrentDatasetView"

/** Which variables a color slot's "Vary by" offers on this chart
 *  (`lib/legend/canShow`, decision 12): for a line or an area's points,
 *  only those that stay the same along each series. */
export const useSlotVaryByFilter = (slot: string): ((name: string, current?: string | null) => boolean) => {
	const modeDef = useChartModeDef()
	const encodings = useAtomValue(currentEncodingsAtom)
	const dataset = useCurrentDatasetView()
	return useMemo(
		() =>
			slotVaryByFilter({
				slot,
				canvas: modeDef.canvas,
				encodings,
				rows: dataset?.rows ?? [],
				fields: dataset?.fields.map((f) => f.name) ?? [],
			}),
		[slot, modeDef.canvas, encodings, dataset]
	)
}
