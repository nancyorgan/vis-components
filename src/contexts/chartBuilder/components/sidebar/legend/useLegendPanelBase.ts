import { useEffect, useMemo } from "react"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { withIntervalEndsFields } from "../../../lib/intervalEnds"
import { useIntervalPlan } from "../../../store/useIntervalPlan"
import { effectiveType } from "../../../lib/fieldType"
import { HEXBIN_COUNT_LABEL, hexbinEligible, hexbinSourceOf } from "../../../lib/hexbinMeasure"
import { resolveHistogramMeasure } from "../../../lib/histogramMeasure"
import { histogramMeasureColorDomain } from "../../../lib/histogramMeasureColor"
import {
	DEFAULT_LEGEND_CONFIG,
	legendOwnConfig,
	orderLegends,
	QUANTITATIVE_LEGEND_CHANNELS,
	resolveLegendHidden,
	resolveGradientBarStyle,
	type LegendChannel,
	type LegendChannelConfig,
	type LegendConfig,
	type QuantitativeLegendChannel,
} from "../../../lib/labelsConfig"
import { legendHiddenPatch, legendOrderPatch, legendOwnPatch } from "../../../lib/legendEdits"
import { legendKeyName } from "../../../lib/legend/entryNames"
import { legendBoxKey } from "../../../lib/legend/plan"
import { variableValues } from "../../../lib/legend/values"
import { drawnParts } from "../../../lib/markParts"
import { explainLegendCustomization, legendConfigFromTheme, type LegendDotGroup } from "../../../lib/themeConfig"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentLegendConfigAtom,
	legendSizeProbeWantedAtom,
} from "../../../store/atoms"
import { legendEntryHiddenAtom } from "../../../store/legendPlan"
import { renderChannelConfigsAtom } from "../../../store/renderConfigs"
import { useChartModeDef } from "../../../store/useChartModeDef"
import { useCurrentDatasetView } from "../../../store/useCurrentDatasetView"
import { useCurrentTheme } from "../../../store/useCurrentTheme"
import { useLegendView } from "../../../store/useLegendView"
import { legendValuesContextAtom } from "../../../store/legendPlan"
import { useLegendContext } from "../../viz/Legend"
import { usePartsContext } from "../../../store/usePartsContext"

import type { ShownRow } from "../../../lib/legendView"

export type { ShownRow }

/** What every Legend subsection reads: the legend config merged over its
 *  defaults, the theme baselines the reset links return to, and which legend
 *  channels are mapped, visible and quantitative in the current chart. */
export const useLegendPanelBase = () => {
	const [cfg, setCfg] = useAtom(currentLegendConfigAtom)
	const storedEncodings = useAtomValue(currentEncodingsAtom)
	// "Interval ends" reads as one more variable wherever it varies a
	// Segment's ends — its in-memory key as the field — so the panel lists,
	// groups and titles its legend as the Legend draws it (legendSections).
	const { plan: intervalPlan } = useIntervalPlan()
	const encodings = useMemo(
		() => withIntervalEndsFields(storedEncodings, intervalPlan),
		[storedEncodings, intervalPlan]
	)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const valuesCtx = useAtomValue(legendValuesContextAtom)
	const dataset = useCurrentDatasetView()
	const theme = useCurrentTheme()
	const configs = useAtomValue(currentChannelConfigsAtom)
	// What the Legend actually plans from: an untouched density-curve fill
	// varies by the Color variable there (`withColorSlotDefaults`), so the
	// curve's legend section exists without a stored slot.
	const renderConfigs = useAtomValue(renderChannelConfigsAtom)
	const labels = useAtomValue(currentLabelsAtom)
	const merged: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...cfg }
	// The config a fresh chart on this theme is seeded with — the baseline
	// the reset links below return to (same baseline as the dots).
	const themeLegend = legendConfigFromTheme(theme)
	// Gradient bar: the visual's entries are null until edited and follow
	// the theme live, so `themeBar` (theme → built-in) is what an unset
	// field shows and `bar` is what renders.
	const themeBar = resolveGradientBarStyle(DEFAULT_LEGEND_CONFIG, theme)
	const bar = resolveGradientBarStyle(merged, theme)
	// Sparse against the theme: picking the theme's own value drops the
	// entry, so the dot clears and a later theme edit flows through.
	const barValue = <T>(next: T, themeValue: T): T | null =>
		next === themeValue ? null : next
	// Per-subsection "changed" dots: a group lights when a setting it owns
	// differs from the theme baseline. Compared against the raw `cfg` (not
	// `merged`) so an absent field falls back to the default without dotting.
	const changedGroups = explainLegendCustomization(cfg, theme)
	const groupChanged = (g: LegendDotGroup): boolean => changedGroups.has(g)

	// Histogram Fill color / opacity can vary by the bins' DERIVED measure
	// (Count / Density) with no backing field. The legend renders a synthetic
	// quantitative section for it (see Legend.tsx), so this panel must treat
	// such a channel like a mapped quantitative one — otherwise the gradient
	// style toggle / break-format editor never surface. Gated on the histogram
	// actually being active so we don't offer controls for a section that
	// wouldn't render.
	const histMeasure = dataset
		? resolveHistogramMeasure(
				encodings,
				(n) => effectiveType(dataset, n, overrides),
				configs
			)
		: null
	const binMeasure = (source: string | undefined) => source === "count" || source === "density"
	const hueBinMeasureActive = !!histMeasure && binMeasure(encodings.hue?.measureSource)
	// A hexbin's Fill color varies by "Point count" — a measure with no
	// backing field, like the bins' Count: the same synthetic gradient
	// section (legendSections), so the same controls. Gated as the section
	// is, on x and y both quantitative.
	const hueHexMeasureActive =
		!!dataset &&
		hexbinSourceOf(encodings.hue) !== null &&
		hexbinEligible(encodings, (n) => effectiveType(dataset, n, overrides))
	const hueMeasureActive = hueBinMeasureActive || hueHexMeasureActive
	const opacityMeasureActive = !!histMeasure && binMeasure(encodings.opacity?.measureSource)
	// [0, max] domain for the measure legend, matching the bars + Legend.tsx
	// (shared seam — faceted charts top out at the largest per-panel bin).
	const measureDomain =
		histMeasure && dataset
			? histogramMeasureColorDomain(
					dataset,
					encodings,
					configs,
					overrides,
					levelOrders
				)
			: null
	const measureLabel = histMeasure?.mode === "density" ? "Density" : "Count"

	// Hue field type drives whether the gradient-style toggle is shown at
	// all (only meaningful for a quantitative/temporal hue legend). A hue
	// measure source is always quantitative (count / density numbers).
	const hueField = encodings.hue?.field ?? null
	const hueType = hueMeasureActive
		? "quantitative"
		: hueField && dataset
			? effectiveType(dataset, hueField, overrides)
			: undefined

	const update = (next: Partial<LegendConfig>) => setCfg({ ...merged, ...next })
	const setProbeWanted = useSetAtom(legendSizeProbeWantedAtom)
	useEffect(() => {
		setProbeWanted(true)
		return () => setProbeWanted(false)
	}, [setProbeWanted])
	const modeDef = useChartModeDef()
	// EFFECTIVE per-channel visibility for every read below: each legend
	// entry's box as the plan decides it (`legendEntryHiddenAtom`: its own
	// pick, else its shelf channel's legend's, else its default), over the
	// raw sparse map with the defaults folded in for any other key. Reads use
	// `effHidden`; writes keep spreading `merged.hidden` so defaults never get
	// baked into the saved visual (which would light the "changed" dot on a
	// fresh chart).
	const entryHidden = useAtomValue(legendEntryHiddenAtom)
	const effHidden = { ...resolveLegendHidden(merged.hidden, modeDef.legend), ...entryHidden }
	const setHidden = (channel: LegendChannel, hidden: boolean) =>
		update(legendHiddenPatch(merged, channel, hidden, modeDef.legend))
	// A combined legend's own box: every part it shows, in one write.
	const setPartsHidden = (channels: readonly LegendChannel[], hidden: boolean) => {
		let next: Pick<LegendConfig, "hidden"> = merged
		for (const ch of channels) next = legendHiddenPatch(next, ch, hidden, modeDef.legend)
		update(next)
	}

	// The legends as the Legend draws them (`useLegendView`, read off the
	// one plan): their "Legends shown" rows, their names, the keys drawn.
	const view = useLegendView()
	const legends = view.legends
	// What each legend draws (`lib/legend/content`): the swatch settings the
	// Swatch entries edit, read off the very content the Legend draws.
	const contents = useLegendContext()?.contents ?? []
	const partsCtx = usePartsContext()
	const drawn = useMemo(() => drawnParts({ ...partsCtx, configs: renderConfigs }), [partsCtx, renderConfigs])
	const legendName = (key: LegendChannel): string => view.names[key] ?? legendKeyName(key)

	// Any legend drawn: the position, box and text controls have something
	// to act on.
	const anyLegendVisible = legends.length > 0

	// The "Legends shown" rows — one per legend the chart draws, holding the
	// legend keys it shows (`parts`: a combined legend's several, else one)
	// — in the order the legends draw: the automatic one (planned with
	// nothing hidden, so a switched-off legend or part keeps its row and
	// place), or the arrows' (`order`). A legend the chart never draws has
	// no row.
	const naturalShownRows: ShownRow[] = view.rows
	const rowKeys = (r: ShownRow) => r.parts.map((p) => p.key)
	const shownRows = orderLegends(naturalShownRows, merged.order, rowKeys)
	const moveShownRow = (index: number, dir: -1 | 1) =>
		update(
			legendOrderPatch(
				shownRows.map(rowKeys),
				naturalShownRows.flatMap(rowKeys),
				index,
				dir
			)
		)

	// "Format legends separately": each drawn legend is a box of its own,
	// with its own "Position and arrangement" and "Box" settings — the
	// shared ones laid under its entry (`legendOwnConfig`). Named as its
	// "Legends shown" rows are.
	const separate = merged.separate === true
	const legendBoxes = legends.map((l) => {
		const key = legendBoxKey(l, merged.perLegend) as LegendChannel
		return {
			key,
			legend: l,
			title: l.entries.map((e) => legendName(e.key as LegendChannel)).join(" · ") || legendKeyName(key),
			own: merged.perLegend?.[key] ?? {},
			merged: legendOwnConfig(merged, key),
			update: (next: Partial<LegendConfig>) => update(legendOwnPatch(merged, key, next)),
		}
	})

	// Quantitative-legend channels that are mapped to a quant/temporal/
	// ordinal-numeric field AND not user-hidden via the "Legends shown"
	// toggles. Hidden channels drop their break/format editor so the
	// sidebar isn't crowded with controls for things that don't render.
	const quantLegendChannels = QUANTITATIVE_LEGEND_CHANNELS.filter((ch) => {
		if (!view.drawnKeys.has(ch as LegendChannel)) return false
		const field = encodings[ch]?.field
		if (!field || !dataset) return false
		const t = effectiveType(dataset, field, overrides)
		return t === "quantitative" || t === "temporal" || t === "ordinal"
	})

	// Group the quant channels by the field they encode. Channels that
	// share a field get ONE editor whose edits fan out to every channel in
	// the group — so a user typing breakpoints for the Color legend on
	// `silliness_score` doesn't have to retype them on the Length and
	// Angle legends.
	const quantChannelGroups: { field: string; channels: QuantitativeLegendChannel[] }[] = []
	{
		const seenFields = new Map<string, number>()
		for (const ch of quantLegendChannels) {
			const f = encodings[ch]?.field
			if (!f) continue
			const existingIdx = seenFields.get(f)
			if (existingIdx !== undefined) {
				quantChannelGroups[existingIdx].channels.push(ch)
			} else {
				seenFields.set(f, quantChannelGroups.length)
				quantChannelGroups.push({ field: f, channels: [ch] })
			}
		}
	}

	const updateChannelGroup = (
		channels: QuantitativeLegendChannel[],
		next: LegendChannelConfig,
	) => {
		const nextChannels = { ...(merged.channels ?? {}) }
		for (const ch of channels) nextChannels[ch] = next
		update({ channels: nextChannels })
	}

	// Break / format editors for the measure legend(s). These have no field, so
	// they're built from the [0, max] measure domain rather than `quantChannelGroups`.
	// Editing writes `channels.hue` / `channels.opacity`, which the synthetic
	// measure section in Legend.tsx reads — so breaks / number format apply.
	const measureFormatGroups: {
		channel: "hue" | "opacity"
		label: string
		values: unknown[]
	}[] = []
	if (measureDomain && measureDomain.max > 0) {
		if (hueBinMeasureActive && !effHidden.hue)
			measureFormatGroups.push({
				channel: "hue",
				label: measureLabel,
				values: [measureDomain.min, measureDomain.max],
			})
		if (opacityMeasureActive && !effHidden.opacity)
			measureFormatGroups.push({
				channel: "opacity",
				label: measureLabel,
				values: [measureDomain.min, measureDomain.max],
			})
	}
	// The hexbin's Point count: its [0, max] is the drawn section's own (the
	// plan bins the points exactly as the renderer does).
	if (hueHexMeasureActive && valuesCtx && view.drawnKeys.has("hue")) {
		const values = variableValues({ kind: "derived", source: "hexCount" }, valuesCtx)
		if (values.length > 0)
			measureFormatGroups.push({
				channel: "hue",
				label: HEXBIN_COUNT_LABEL,
				values: [...values],
			})
	}

	return {
		merged,
		update,
		theme,
		themeLegend,
		themeBar,
		bar,
		barValue,
		groupChanged,
		encodings,
		overrides,
		levelOrders,
		dataset,
		configs,
		renderConfigs,
		labels,
		modeDef,
		effHidden,
		setHidden,
		setPartsHidden,
		shownRows,
		moveShownRow,
		separate,
		legendBoxes,
		drawnKeys: view.drawnKeys,
		combineOffered: view.combineOffered,
		legends,
		contents,
		anyLegendVisible,
		quantChannelGroups,
		updateChannelGroup,
		measureFormatGroups,
		hueMeasureActive,
		opacityMeasureActive,
		drawn,
		hueField,
		hueType,
	}
}

export type LegendPanelBase = ReturnType<typeof useLegendPanelBase>
