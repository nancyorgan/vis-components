import { atom } from "jotai"

import type { ChannelConfigs, DataLabelsConfig } from "../lib/channelConfig"
import { resolveChartBackground, type BackgroundFill } from "../lib/backgroundFill"
import {
	applyFormatHintsToChannelConfigs,
	applyFormatHintsToDataLabels,
	applyFormatHintsToLegendConfig,
	hintedFormats,
	type HintedFormats,
} from "../lib/formatHintDefaults"
import { resolveDataLabelPositions } from "../lib/dataLabelsPosition"
import { getChartModeDef } from "../lib/chartMode"
import { withAreaBodyDefault, withColorSlotDefaults } from "../lib/colorSlotDefaults"
import { effectiveType } from "../lib/fieldType"
import { linkColorConfigs } from "../lib/linkedHueColors"
import {
	intervalBoundNames,
	withIntervalBoundFormats,
	type IntervalBoundNames,
} from "../lib/intervalLabels"
import { intervalFieldNames, resolveIntervalPlan, type IntervalPlan } from "../lib/intervals"
import type { LegendConfig } from "../lib/labelsConfig"
import {
	emptyDataLabelsEncodings,
	type DataLabelsEncodings,
	type Theme,
} from "../lib/types"
import {
	tooltipFieldFormats,
	type TooltipFormats,
} from "../lib/tooltipFormats"

import {
	currentChannelConfigsAtom,
	currentDataLabelsConfigAtom,
	currentDataLabelsEncodingsAtom,
	currentEncodingsAtom,
	currentFieldOverridesAtom,
	currentLegendConfigAtom,
	currentMapConfigAtom,
	currentThemeIdAtom,
	themeAtom,
	themesAtom,
} from "./atoms"
import { labelsWithoutNotInEffect } from "../lib/legend/canShow"
import { effectiveChannelConfigsAtom, effectiveEncodingsAtom, notInEffectAtom } from "./notInEffect"
import { currentDatasetViewAtom } from "./useCurrentDatasetView"

/** Default format spec per current-view field whose raw cells were
 * dollar-formatted ("$1,234.56") or percent-formatted ("14%") — tagged by
 * the cell conversions at the view seam. */
const hintedFormatsAtom = atom(
	(get): HintedFormats => hintedFormats(get(currentDatasetViewAtom)),
)

/** The theme the current visual is on — the atom form of `useCurrentTheme`
 * (the LIVE `themesAtom` entry, else the legacy snapshot). */
export const currentThemeAtom = atom((get): Theme => {
	const id = get(currentThemeIdAtom)
	return get(themesAtom).find((t) => t.id === id) ?? get(themeAtom)
})

/** The background the chart's canvas paints: its Custom (Aesthetics →
 * Chart background), else its theme's, followed live. */
export const chartBackgroundAtom = atom(
	(get): BackgroundFill =>
		resolveChartBackground(get(currentChannelConfigsAtom), get(currentThemeAtom))
)

/** RENDER-side channel configs: the stored configs with the format-hint
 * defaults folded in — an axis mapped to a dollar- or percent-hinted field
 * whose Format is still "Auto" renders as "$1,234.56" / "14%" without any
 * config write — and with every secondary color encoding varying by the
 * Color variable seeded from Color's palette positions (`linkColorConfigs`),
 * after the untouched violin / box and density-curve fill slots take their
 * Color-following default (`withColorSlotDefaults`), and an area chart
 * with nothing on Color takes the theme's fill color for its body
 * (`withAreaBodyDefault`).
 *
 * Read these from the chart / legend / solver render path ONLY. The sidebar
 * panels and the persistence layer (save/autosave) must keep reading
 * `currentChannelConfigsAtom` — the stored value stays "", so the Format box
 * still shows Auto, the theme-diff "changed" dot stays honest, and clearing
 * a user spec returns to the hint default rather than baking it in. */
export const renderChannelConfigsAtom = atom((get): ChannelConfigs => {
	// As the chart draws them: picks not in effect taken out.
	const encodings = get(effectiveEncodingsAtom)
	const formatted = applyFormatHintsToChannelConfigs(
		get(effectiveChannelConfigsAtom),
		encodings,
		get(hintedFormatsAtom),
	)
	const hueField = encodings.hue?.field ?? null
	const dataset = get(currentDatasetViewAtom)
	if (!dataset) return formatted
	const theme = get(currentThemeAtom)
	const overrides = get(currentFieldOverridesAtom)
	const modeDef = getChartModeDef(
		encodings,
		(name) => effectiveType(dataset, name, overrides),
		formatted,
		get(currentMapConfigAtom),
	)
	const hinted = withAreaBodyDefault(formatted, modeDef, encodings, theme)
	// With no Color variable the fills still default — to the fill-palette
	// color analogous to the marks' single color.
	if (!hueField) return withColorSlotDefaults(hinted, encodings, null, theme)
	const hueType = effectiveType(dataset, hueField, overrides)
	return linkColorConfigs(
		withColorSlotDefaults(hinted, encodings, hueType, theme),
		encodings,
		hueType,
	)
})

/** RENDER-side legend config — same contract as
 * {@link renderChannelConfigsAtom}, for the quantitative legend channels'
 * break-label formats. */
export const renderLegendConfigAtom = atom(
	(get): LegendConfig =>
		applyFormatHintsToLegendConfig(
			get(currentLegendConfigAtom),
			get(currentEncodingsAtom),
			get(hintedFormatsAtom),
		),
)

/** The chart's intervals as they draw (`resolveIntervalPlan`, with the
 * field types), for the render-side lookups below; null while none draw. */
const intervalPlanAtom = atom((get): IntervalPlan | null => {
	const encodings = get(currentEncodingsAtom)
	const configs = get(currentChannelConfigsAtom)
	if (intervalFieldNames(encodings, configs).length === 0) return null
	const dataset = get(currentDatasetViewAtom)
	if (!dataset) return null
	const overrides = get(currentFieldOverridesAtom)
	const getType = (name: string) => effectiveType(dataset, name, overrides)
	return resolveIntervalPlan(
		getChartModeDef(encodings, getType, configs, get(currentMapConfigAtom)),
		encodings,
		configs,
		getType,
	)
})

/** The single ± Interval variable's two bounds as label values ("score
 * low" / "score high" — `lib/intervalLabels.ts`), while the chart's
 * intervals draw one; null otherwise. */
const intervalBoundNamesAtom = atom((get): IntervalBoundNames | null => {
	const plan = get(intervalPlanAtom)
	const dataset = get(currentDatasetViewAtom)
	if (!plan || !dataset) return null
	return intervalBoundNames(
		plan,
		dataset.fields.map((f) => f.name),
	)
})

/** RENDER-side data-labels config — same contract as
 * {@link renderChannelConfigsAtom}, for per-field label formats: the
 * format hints, then the ± bounds printing in the measure's label format
 * unless they have their own (`withIntervalBoundFormats`). */
export const renderDataLabelsConfigAtom = atom(
	(get): DataLabelsConfig =>
		withIntervalBoundFormats(
			applyFormatHintsToDataLabels(
				get(currentDataLabelsConfigAtom),
				get(hintedFormatsAtom),
			),
			get(intervalBoundNamesAtom),
		),
)

/** RENDER-side data-labels encodings: every channel slot present (visuals
 * saved before a channel existed lack its key), and unset position slots
 * filled from the chart's own X / Y / Angle / R — see
 * `resolveDataLabelPositions`. The Data Labels shelf writes the raw atom. */
export const renderDataLabelsEncodingsAtom = atom(
	(get): DataLabelsEncodings =>
		resolveDataLabelPositions(
			// A label Color or Size the chart can't show is not in effect.
			labelsWithoutNotInEffect(
				{ ...emptyDataLabelsEncodings(), ...get(currentDataLabelsEncodingsAtom) },
				get(notInEffectAtom),
			),
			get(currentEncodingsAtom),
		),
)

/** Field name → the format the TOOLTIP should print that field with,
 * inherited from wherever the user already set one (axis beats legend
 * beats data label, then the axis an interval's From / To are drawn along
 * — see `lib/tooltipFormats.ts`). Built from the render-side configs, so
 * the dollar / percent hints reach the tooltip on the same terms they
 * reach the axis. */
export const tooltipFieldFormatsAtom = atom(
	(get): TooltipFormats =>
		tooltipFieldFormats({
			encodings: get(currentEncodingsAtom),
			channelConfigs: get(renderChannelConfigsAtom),
			legendConfig: get(renderLegendConfigAtom),
			dataLabels: get(renderDataLabelsConfigAtom),
			interval: get(intervalPlanAtom),
		}),
)
