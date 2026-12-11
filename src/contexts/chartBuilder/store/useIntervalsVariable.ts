import { useMemo } from "react"
import { useAtomValue } from "jotai"

import { bandDrawnLevels, bandVaryingNote, fieldsConstantPerSeries } from "../lib/bandVaryBy"
import { facetPanelFields } from "../lib/facetEncoding"
import {
	intervalsOptions,
	intervalsPartLapsed,
	intervalsPartLevels,
	intervalsLapsedHelp,
	intervalsOffered,
	intervalsPartSourceOf,
	type IntervalLevel,
	type IntervalsPart,
} from "../lib/intervalsVariable"
import { currentChannelConfigsAtom, currentEncodingsAtom } from "./atoms"
import { useCurrentDatasetView } from "./useCurrentDatasetView"
import { useIntervalPlan } from "./useIntervalPlan"

/** The chart's "Intervals" (`lib/intervalsVariable`) as the sidebar panels
 *  read it, per part: its levels (the intervals that draw the part), the
 *  dropdown entry the part's "Vary by" offers, whether the part holds the
 *  pick (`picked`), varies by it now (`active`) or holds it while it changes
 *  nothing (`note`, the line saying why). */
export const useIntervalsVariable = (): {
	levels: (part: IntervalsPart) => IntervalLevel[]
	option: (part: IntervalsPart) => { value: string; label: string } | null
	picked: (part: IntervalsPart) => boolean
	active: (part: IntervalsPart) => boolean
	note: (part: IntervalsPart) => string | null
} => {
	const { plan } = useIntervalPlan()
	const configs = useAtomValue(currentChannelConfigsAtom)
	return useMemo(
		() => ({
			levels: (part) => intervalsPartLevels(plan, part),
			option: (part) => intervalsOptions(configs, part, plan)[0] ?? null,
			picked: (part) => intervalsPartSourceOf(configs, part),
			active: (part) => intervalsPartSourceOf(configs, part) && intervalsOffered(plan, part),
			note: (part) => (intervalsPartLapsed(configs, part, plan) ? intervalsLapsedHelp(part) : null),
		}),
		[plan, configs]
	)
}

/** What the Interval fill's "Vary by"s may list while the intervals draw as
 *  a BAND (`lib/bandVaryBy`): one shape per Connection series, so only the
 *  variables with one value per series (and the current pick, so it shows).
 *  A pick that changes along the series lists only the levels the bands
 *  draw (their first rows'), with a note. Everywhere else, everything. */
export const useBandVaryBy = (
	/** Whether the caller is an Interval fill item at all — the scan over
	 *  the rows runs only then. */
	enabled = true
): {
	band: boolean
	canVary: (name: string, current?: string | null) => boolean
	/** The levels a picked variable can show, or null = all of them. */
	drawnLevels: (field: string) => string[] | null
	note: (field: string) => string | null
} => {
	const { plan } = useIntervalPlan()
	const dataset = useCurrentDatasetView()
	const series = enabled && plan?.drawAs === "band" ? plan.seriesField : null
	// Each facet panel draws its own bands.
	const encodings = useAtomValue(currentEncodingsAtom)
	const facet = encodings.facet?.field ?? null
	const facetRow = encodings.facetRow?.field ?? null
	const facetCol = encodings.facetCol?.field ?? null
	return useMemo(() => {
		if (!series || !dataset)
			return { band: false, canVary: () => true, drawnLevels: () => null, note: () => null }
		const rows = dataset.rows
		const panels = facetPanelFields({ facet: { field: facet }, facetRow: { field: facetRow }, facetCol: { field: facetCol } })
		const constant = fieldsConstantPerSeries(
			rows,
			series,
			dataset.fields.map((f) => f.name),
			panels
		)
		return {
			band: true,
			canVary: (name, current) => constant.has(name) || name === current,
			drawnLevels: (field) => (constant.has(field) ? null : bandDrawnLevels(rows, series, field, panels)),
			note: (field) => (constant.has(field) ? null : bandVaryingNote(field, series)),
		}
	}, [series, dataset, facet, facetRow, facetCol])
}
