import { useMemo } from "react"
import { useAtomValue } from "jotai"

import {
	computedOverlayHost,
	resolveComputedOverlay,
	type ComputedOverlay,
} from "../lib/computedOverlay"
import { effectiveType } from "../lib/fieldType"
import { drawnParts, type DrawnParts, type PartsContext } from "../lib/markParts"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldOverridesAtom,
} from "./atoms"
import { useChartModeDef } from "./useChartModeDef"
import { useCurrentDatasetView } from "./useCurrentDatasetView"
import { useIntervalPlan } from "./useIntervalPlan"
import { usePureDensityCurve } from "./usePureDensityCurve"

/** The computed violin / box overlay of the chart being edited, as it draws
 *  (`resolveComputedOverlay`): field types through the data set view and
 *  the type overrides, intervals as `useIntervalPlan` resolves them. */
export const useComputedOverlay = (): ComputedOverlay | null => {
	const encodings = useAtomValue(currentEncodingsAtom)
	const configs = useAtomValue(currentChannelConfigsAtom)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const dataset = useCurrentDatasetView()
	const modeDef = useChartModeDef()
	// The plan, not only whether it draws: an interval Box replaces the
	// computed box on its measure axis.
	const intervalPlan = useIntervalPlan().plan
	return useMemo(
		() =>
			resolveComputedOverlay(
				modeDef.canvas,
				encodings,
				configs,
				dataset ? (name) => effectiveType(dataset, name, overrides) : undefined,
				intervalPlan
			),
		[modeDef, encodings, configs, overrides, dataset, intervalPlan]
	)
}

/** Where a computed violin / box could draw on the chart being edited
 *  (`computedOverlayHost`), whatever its switches say: an X / Y row ignores a
 *  switch stored anywhere else (`axisConfigForDot`). Null = nowhere. */
export const useComputedOverlayHost = (): "x" | "y" | null => {
	const encodings = useAtomValue(currentEncodingsAtom)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const dataset = useCurrentDatasetView()
	const modeDef = useChartModeDef()
	const intervalPlan = useIntervalPlan().plan
	return useMemo(
		() =>
			computedOverlayHost(
				modeDef.canvas,
				encodings,
				dataset ? (name) => effectiveType(dataset, name, overrides) : undefined,
				intervalPlan
			)?.valueAxis ?? null,
		[modeDef, encodings, overrides, dataset, intervalPlan]
	)
}

/** The chart being edited, as the mark-parts rules see it (`lib/markParts`):
 *  what every options panel and the "edited" dots ask their questions of. */
export const usePartsContext = (): PartsContext => {
	const encodings = useAtomValue(currentEncodingsAtom)
	const configs = useAtomValue(currentChannelConfigsAtom)
	const modeDef = useChartModeDef()
	const pureDensityCurve = usePureDensityCurve()
	const interval = useIntervalPlan().plan
	const overlay = useComputedOverlay()
	return useMemo(
		() => ({ modeDef, encodings, configs, pureDensityCurve, interval, overlay }),
		[modeDef, encodings, configs, pureDensityCurve, interval, overlay]
	)
}

/** Which of the marks' parts the chart being edited draws now. A panel
 *  shows a control only when the part it styles is among them. */
export const useDrawnParts = (): DrawnParts => {
	const ctx = usePartsContext()
	return useMemo(() => drawnParts(ctx), [ctx])
}
