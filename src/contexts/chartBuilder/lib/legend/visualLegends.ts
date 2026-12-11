/** THE LEGENDS A VISUAL DRAWS, from the visual and its data alone: the
 *  steps the editor's store composes (`store/notInEffect`,
 *  `store/renderConfigs`, `store/legendPlan`), for code with no editor — the
 *  settings API (`settingEffects`), so a program edits a legend the way the
 *  sidebar does. `legendTitleGroups` is the one rule both read for which
 *  keys a legend's title covers. Held to the store's plan by a parity check
 *  over the legend matrix (`visualLegends.smoke.test.tsx`).
 *
 *  Every entry counts as live here (the store also drops a part's Vary by
 *  whose levels all look alike, which needs the looks): a group may hold a
 *  key the chart draws no legend for, which a title write leaves harmless. */

import { resolveFlowEndpoints } from "../buildFlowGraph"
import type { ChannelConfigs } from "../channelConfig"
import { getChartModeDef } from "../chartMode"
import { withAreaBodyDefault, withColorSlotDefaults } from "../colorSlotDefaults"
import { resolveDataLabelPositions } from "../dataLabelsPosition"
import type { LegendChannel } from "../labelsConfig"
import { linkColorConfigs } from "../linkedHueColors"
import { drawnParts, partsContext } from "../markParts"
import { radarSeriesShading } from "../radarLineSlot"
import { emptyDataLabelsEncodings, type Encodings, type FieldType, type Theme, type Visual } from "../types"
import { findNotInEffect, labelsWithoutNotInEffect, seriesSplitOf, withoutNotInEffect } from "./canShow"
import { buildDrawnModel } from "./drawnModel"
import { legendKeys, planLegends, shelfVariables, type LegendPlanV2, type PlannedLegend } from "./plan"
import type { VariableRef } from "./sources"

/** The derived variables that are numbers: a bar's Count or Density, a hex
 *  cell's Point count. */
export const CONTINUOUS_DERIVED: ReadonlySet<string> = new Set(["count", "density", "hexCount"])

/** A legend's keys for its title row: the key its title is read from first,
 *  then every other it holds (its shown and hidden members). A title edit
 *  fans out to all of them, which keeps a combined legend's titles equal.
 *  The sidebar's title rows (`legendView`) and the settings API both read
 *  it. */
export const legendTitleKeys = (l: PlannedLegend): LegendChannel[] => {
	const keys = legendKeys(l) as LegendChannel[]
	const lead = l.titleKey as LegendChannel
	return [lead, ...keys.filter((k) => k !== lead)]
}

/** Each legend's title keys, for a plan. */
export const legendTitleGroups = (plan: LegendPlanV2 | null): LegendChannel[][] =>
	(plan?.legends ?? []).map(legendTitleKeys)

export type VisualLegendData = {
	rows: ReadonlyArray<Record<string, string>>
	fields: ReadonlyArray<{ name: string; type: FieldType }>
	theme: Theme
}

/** The legends `visual` draws over `data`, every one with nothing hidden
 *  (a title or a setting reaches a hidden legend too). */
export const legendPlanOfVisual = (
	visual: Pick<
		Visual,
		"encodings" | "channelConfigs" | "mapConfig" | "dataLabelsEncodings" | "legendConfig" | "labelsConfig" | "fieldTypeOverrides"
	>,
	data: VisualLegendData
): LegendPlanV2 => {
	// As the store's `effectiveType`: an override, the field's own, else a category.
	const getType = (name: string): FieldType =>
		visual.fieldTypeOverrides?.[name] ?? data.fields.find((f) => f.name === name)?.type ?? "categorical"
	const dataset = { rows: data.rows, fields: data.fields.map((f) => ({ name: f.name, inferredType: f.type })) }
	const encodings = visual.encodings
	const configs = visual.channelConfigs
	const labels = { ...emptyDataLabelsEncodings(), ...visual.dataLabelsEncodings }

	// What can't show (store/notInEffect: `ruleInputsAtom`, `notInEffectAtom`).
	const parts = partsContext({ encodings, configs, mapConfig: visual.mapConfig, getType })
	const ends =
		parts.modeDef.canvas.flowGeometry !== undefined ? resolveFlowEndpoints(encodings, configs.connection, dataset) : null
	const flowEnds = ends ? { sourceField: ends.sourceField, targetField: ends.targetField } : null
	const off = findNotInEffect({
		canvas: parts.modeDef.canvas,
		encodings,
		configs,
		rows: data.rows,
		flowEnds,
		labels,
		lineDrawn: drawnParts(parts).line,
		typeOf: getType,
	})
	const effective = withoutNotInEffect(encodings, configs, off)

	// The render configs (store/renderConfigs: `renderChannelConfigsAtom`;
	// format hints left out, which set no source).
	const renderModeDef = getChartModeDef(effective.encodings, getType, effective.configs, visual.mapConfig)
	const hinted = withAreaBodyDefault(effective.configs, renderModeDef, effective.encodings, data.theme)
	const hueField = effective.encodings.hue?.field ?? null
	const hueType = hueField ? getType(hueField) : null
	const render: ChannelConfigs =
		hueField && hueType
			? linkColorConfigs(withColorSlotDefaults(hinted, effective.encodings, hueType, data.theme), effective.encodings, hueType)
			: withColorSlotDefaults(hinted, effective.encodings, null, data.theme)

	// The model (store/legendPlan: `modelFactsAtom`, `drawnModelAtom`).
	const renderEnds =
		parts.modeDef.canvas.flowGeometry !== undefined ? resolveFlowEndpoints(encodings, render.connection, dataset) : null
	const model = buildDrawnModel({
		parts: { ...parts, encodings: effective.encodings, configs: effective.configs },
		render,
		labels: resolveDataLabelPositions(labelsWithoutNotInEffect(labels, off), encodings),
		facts: {
			seriesShading: radarSeriesShading({
				seriesField:
					parts.modeDef.canvas.connectionRole === "polygon"
						? (seriesSplitOf(parts.modeDef.canvas, encodings as Encodings)?.[0] ?? null)
						: null,
				encodings,
				rows: data.rows,
			}),
			flowEnds: renderEnds ? { sourceField: renderEnds.sourceField, targetField: renderEnds.targetField } : null,
		},
	})

	const continuous = (v: VariableRef): boolean => {
		if (v.kind === "derived") return CONTINUOUS_DERIVED.has(v.source)
		const t = getType(v.name)
		return t === "quantitative" || t === "temporal"
	}
	return planLegends({
		model,
		hidden: {},
		combine: visual.legendConfig?.combineSameVariable !== false,
		titles: visual.labelsConfig?.legendTitles,
		shelf: shelfVariables(effective.encodings),
		continuous,
		live: () => true,
		showAll: true,
	})
}
