import { scalePow } from "d3-scale"
import { atom, type Getter } from "jotai"

import { DEFAULT_AREA_CONFIG, type ChannelConfigs } from "../lib/channelConfig"
import { comboPointFillResolver } from "../lib/comboOverlay"
import { dataLabelColorResolver } from "../lib/dataLabelColor"
import { effectiveType } from "../lib/fieldType"
import { intervalEndLevels } from "../lib/intervalEnds"
import { intervalEndView } from "../lib/intervalEndScales"
import { intervalsView } from "../lib/intervalsScales"
import { DEFAULT_LEGEND_CONFIG, resolveRampLegendStyle, type RampLegendChannel } from "../lib/labelsConfig"
import { seriesSplitOf } from "../lib/legend/canShow"
import { buildDrawnModel, NO_FACTS, type DrawnModel, type ModelFacts } from "../lib/legend/drawnModel"
import { levelRow, makeLooks, type Looks } from "../lib/legend/looks"
import { entryShown, isShelfEntry, planLegends, shelfVariables, type LegendPlanV2, type PlanEntry } from "../lib/legend/plan"
import { CONTINUOUS_DERIVED } from "../lib/legend/visualLegends"
import type { VariableRef } from "../lib/legend/sources"
import { decodesNodes, flowNodes, hierarchyLevels, variableValues, type VariableValuesContext } from "../lib/legend/values"
import { resolveFlowEndpoints } from "../lib/buildFlowGraph"
import { resolveIntervalPlan } from "../lib/intervals"
import { partsContext, type PartsContext } from "../lib/markParts"
import { HEXBIN_COUNT_LABEL, hexbinSourceOf } from "../lib/hexbinMeasure"
import { hierarchyHighlightField } from "../lib/packedMeasure"
import { radarSeriesShading } from "../lib/radarLineSlot"
import { makeHueScale } from "../lib/scales"
import type { FieldType } from "../lib/types"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentMapConfigAtom,
	renderedLabelsAtom,
} from "./atoms"
import {
	currentThemeAtom,
	renderChannelConfigsAtom,
	renderDataLabelsConfigAtom,
	renderDataLabelsEncodingsAtom,
	renderLegendConfigAtom,
} from "./renderConfigs"
import { aestheticScalesAtom, type AestheticScales } from "./useAestheticScales"
import { effectiveChannelConfigsAtom, effectiveEncodingsAtom } from "./notInEffect"
import { currentDatasetViewAtom } from "./useCurrentDatasetView"

/** THE LEGEND'S PLAN, read once. The Legend draws from it and the Legend
 *  and Labels panels read it, so the sidebar can't list a legend the chart
 *  doesn't draw, or miss one it does. Before, the Legend and each sidebar
 *  hook built the planner's input themselves (from different configs) and
 *  re-ran it.
 *
 *  The atoms hold what the planner decides — which legends, holding what —
 *  not the box's layout: that reads the solved plot and measures text, so
 *  the Legend lays out from `legendPlanInputAtom` with those added. */

/** The chart as the mark-parts rules see it (`lib/markParts`), from the
 *  stored configs as the menus ask. Null while there is no data set. */
export const partsContextAtom = atom((get): PartsContext | null => {
	const dataset = get(currentDatasetViewAtom)
	if (!dataset) return null
	const overrides = get(currentFieldOverridesAtom)
	return partsContext({
		encodings: get(currentEncodingsAtom),
		configs: get(currentChannelConfigsAtom),
		mapConfig: get(currentMapConfigAtom),
		getType: (name) => effectiveType(dataset, name, overrides),
	})
})

// ---------------------------------------------------------------------------
// THE PLANNER (`lib/legend/plan.ts`).

/** What the data decides for the drawn model (`ModelFacts`), over the whole
 *  data set, each by the function its renderer asks: the shadings that
 *  reach a radar series' outline (`radarSeriesShading`, RadarPlot) and a
 *  flow's endpoint columns (`resolveFlowEndpoints`, useFlowScaffold). */
export const modelFactsAtom = atom((get): ModelFacts => {
	const parts = get(partsContextAtom)
	const dataset = get(currentDatasetViewAtom)
	if (!parts || !dataset) return NO_FACTS
	const { modeDef, encodings } = parts
	const ends =
		modeDef.canvas.flowGeometry !== undefined
			? resolveFlowEndpoints(encodings, get(renderChannelConfigsAtom).connection, dataset)
			: null
	return {
		seriesShading: radarSeriesShading({
			seriesField: modeDef.canvas.connectionRole === "polygon" ? (seriesSplitOf(modeDef.canvas, encodings)?.[0] ?? null) : null,
			encodings,
			rows: dataset.rows,
		}),
		flowEnds: ends ? { sourceField: ends.sourceField, targetField: ends.targetField } : null,
	}
})

/** The chart as it DRAWS: the parts context with the picks not in effect
 *  taken out of its encodings and configs (`notInEffectAtom`); the chart's
 *  mode stays the stored one's. What the legend's model is built from. */
export const drawnPartsContextAtom = atom((get): PartsContext | null => {
	const parts = get(partsContextAtom)
	if (!parts) return null
	return { ...parts, encodings: get(effectiveEncodingsAtom), configs: get(effectiveChannelConfigsAtom) }
})

/** The drawn model of the chart (`lib/legend/drawnModel`). Null while there
 *  is no data set. */
export const drawnModelAtom = atom((get): DrawnModel | null => {
	const parts = get(drawnPartsContextAtom)
	if (!parts) return null
	return buildDrawnModel({
		parts,
		render: get(renderChannelConfigsAtom),
		labels: get(renderDataLabelsEncodingsAtom),
		facts: get(modelFactsAtom),
	})
})


/** What a variable's values are read from (`lib/legend/values`): the data
 *  set, the chart's configs, its flow and its intervals. Null while there
 *  is no data set. */
export const legendValuesContextAtom = atom((get): VariableValuesContext | null => {
	const dataset = get(currentDatasetViewAtom)
	const parts = get(partsContextAtom)
	if (!dataset || !parts) return null
	const encodings = get(currentEncodingsAtom)
	const configs = get(renderChannelConfigsAtom)
	const overrides = get(currentFieldOverridesAtom)
	return {
		dataset,
		encodings,
		configs,
		overrides,
		levelOrders: get(currentFieldLevelOrdersAtom),
		flow: parts.modeDef.canvas.flowGeometry !== undefined,
		intervalPlan: resolveIntervalPlan(parts.modeDef, encodings, configs, (n) => effectiveType(dataset, n, overrides)),
	}
})

/** Each part's look, as the chart draws it (`lib/legend/looks`, through the
 *  renderers' own resolvers), and the scales and configs those looks read.
 *  The planner asks it whether a "Vary by"'s levels draw differently; the
 *  Legend draws every swatch from it. Null while there is no data set. */
export type LegendLooks = {
	looks: Looks
	/** The scales the looks read: the chart's, with the legend's own views
	 *  (a hierarchy's derived Color, a flow's nodes, Size in a layout's true
	 *  proportions, the intervals' and their ends' variables). */
	scales: AestheticScales
	configs: ChannelConfigs
	/** A flow's nodes (null when the chart is no flow). */
	flow: ReturnType<typeof flowNodes>
}

export const legendLooksAtom = atom((get): LegendLooks | null => {
	const dataset = get(currentDatasetViewAtom)
	const model = get(drawnModelAtom)
	const parts = get(partsContextAtom)
	const valuesCtx = get(legendValuesContextAtom)
	if (!dataset || !model || !parts || !valuesCtx) return null
	const scales = get(aestheticScalesAtom)
	const configs = get(renderChannelConfigsAtom)
	const encodings = get(currentEncodingsAtom)
	const overrides = get(currentFieldOverridesAtom)
	const theme = get(currentThemeAtom)
	const labelsCfg = get(renderDataLabelsConfigAtom)
	const labelsEnc = get(renderDataLabelsEncodingsAtom)

	// A flow colors its nodes from its endpoint columns together: a legend on
	// either lists every node, on the scale the nodes are drawn with
	// (`useFlowScaffold`'s `nodeHueScale`).
	const flow = flowNodes(valuesCtx)
	const onNodes = (name: string) => flow !== null && (name === flow.sourceField || name === flow.targetField)

	// A hierarchy's derived variables (Top-level group, Nesting depth): the
	// scale the chart colors them with (`useHierarchyScaffold`).
	const hueSource = encodings.hue?.measureSource
	const derivedHue = hueSource === "rootGroup" || hueSource === "depth" ? hueSource : null
	const hueField = encodings.hue?.field ?? null
	// A hexbin's Point count: [0, the fullest cell] through the count
	// gradient, the scale HexbinPlot colors its cells with.
	const hexCount = hexbinSourceOf(encodings.hue) === "hexCount" ? variableValues({ kind: "derived", source: "hexCount" }, valuesCtx) : null
	const baseScales: AestheticScales = hexCount && hexCount.length === 2
		? {
				...scales,
				hue: {
					scale: makeHueScale(hexCount as [number, number], "quantitative", configs.hue),
					field: { name: HEXBIN_COUNT_LABEL, type: "quantitative" as const },
				},
			}
		: derivedHue
		? {
				...scales,
				hue: {
					scale: makeHueScale(
						hierarchyLevels(valuesCtx, derivedHue),
						derivedHue === "depth" ? "ordinal" : "categorical",
						configs.hue?.kind === "categorical" ? configs.hue : undefined,
						derivedHue === "depth" ? (configs.ordinalPalette ?? configs.categoricalPalette) : configs.categoricalPalette
					),
					field: {
						name: hierarchyHighlightField(derivedHue),
						type: (derivedHue === "depth" ? "ordinal" : "categorical") as FieldType,
					},
				},
			}
		: flow && hueField && onNodes(hueField)
			? {
					...scales,
					hue: {
						scale: makeHueScale(
							flow.nodes.map(String),
							"categorical",
							configs.hue?.kind === "categorical" ? configs.hue : undefined,
							configs.categoricalPalette
						),
						field: { name: hueField, type: "categorical" as const },
					},
				}
			: scales
	// Where Size lays the marks out (packed circles, a sunburst, a treemap,
	// a flow's widths), its swatches keep the layout's true proportions:
	// zero-anchored, value^exponent — area-true (√), or linear for a flow's
	// widths and packed circles scaled by diameter.
	const role = parts.modeDef.canvas.areaRole
	const sizeScales: AestheticScales = (() => {
		const area = baseScales.area
		if (!area || area.scale.kind !== "numeric" || (role !== "proportional" && role !== "layoutRadius")) return baseScales
		const exponent =
			parts.modeDef.canvas.flowGeometry !== undefined
				? 1
				: role === "layoutRadius" && configs.area?.sizeBy === "diameter"
					? 1
					: 0.5
		const values = dataset.rows.map((r) => Number(r[area.field.name])).filter(Number.isFinite)
		const max = values.reduce((m, v) => Math.max(m, v), 0) || 1
		const pow = scalePow()
			.exponent(exponent)
			.domain([0, max])
			.range([0, configs.area?.maxRadius ?? DEFAULT_AREA_CONFIG.maxRadius])
			.clamp(true)
		return { ...baseScales, area: { ...area, scale: { kind: "numeric", scale: pow } } } as AestheticScales
	})()
	// The intervals' parts varying by Intervals draw through scales over the
	// intervals (`intervalsView`), as the interval layer paints them; a
	// Segment's ends through scales over the ends' levels (`intervalEndView`),
	// as the end glyphs do. The chart's own scales and configs elsewhere.
	const intervals = intervalsView({ plan: valuesCtx.intervalPlan, channelConfigs: configs, base: sizeScales })
	const endView = intervalEndView({
		plan: valuesCtx.intervalPlan,
		levels: intervalEndLevels(valuesCtx.intervalPlan),
		encodings,
		channelConfigs: intervals.configs,
		base: intervals.scales,
	})
	const lookScales = endView.scales
	const lookConfigs = endView.configs

	// The data labels' color at a row: the labels' own resolver (their Color
	// through its palette, linked to the chart's Color, per-level picks on
	// top), as the labels layer draws it.
	const labelColor = (() => {
		const field = labelsEnc.hue?.field
		if (!field) return undefined
		const at = dataLabelColorResolver({
			cfg: labelsCfg,
			configs,
			field,
			values: dataset.rows.map((r) => r[field]),
			type: effectiveType(dataset, field, overrides),
			chartEncodings: encodings,
			chartHueType: scales.hue?.field.type ?? null,
		})
		return (row: Record<string, unknown>) => at(row[field])
	})()

	const looks = makeLooks({
		model,
		configs: lookConfigs,
		scales: lookScales,
		slotTheme: () => theme.connectionColor,
		lineColor: theme.connectionColor,
		intervals: valuesCtx.intervalPlan ? { plan: valuesCtx.intervalPlan, theme } : null,
		derivedLevels: (source) => hierarchyLevels(valuesCtx, source),
		...(labelColor ? { labelColor } : {}),
		comboPointFill: comboPointFillResolver({
			rows: dataset.rows,
			encodings,
			channelConfigs: configs,
			aestheticScales: lookScales,
			connectionColor: theme.connectionColor,
		}),
	})
	return { looks, scales: lookScales, configs: lookConfigs, flow }
})

/** How many of a variable's levels the alike test looks at: past this many
 *  alike, it counts as alike (a flat range over a long column). */
const ALIKE_PROBES = 2000

/** An entry's levels draw differently: some property it styles takes two
 *  looks across the variable's levels. A "Vary by" whose levels all look
 *  alike — just picked and seeded at one value, every level picked the same
 *  color, a flat range, a variable with one level — decodes nothing yet, so
 *  it draws no legend until two levels differ (Nancy, 2026-12-09). */
export const entryLevelsDiffer = (e: PlanEntry, values: readonly unknown[], ll: LegendLooks): boolean => {
	const { looks, scales } = ll
	const lookAt = (row: Record<string, unknown>): string =>
		e.targets
			.map(({ part, property }) => {
				switch (property) {
					case "color":
						return looks.color(part, { color: row, saturation: null, brightness: null }, "#000000")
					// Shading probed on a color with chroma: Saturation can't move a gray.
					case "saturation":
						return looks.color(part, { color: null, saturation: row, brightness: null }, "#3366cc")
					case "brightness":
						return looks.color(part, { color: null, saturation: null, brightness: row }, "#3366cc")
					case "opacity":
						return looks.opacity(part, row)
					case "pattern": {
						const t = looks.pattern(part, row, "#ffffff", "#000000")
						return t ? `${t.paletteIdx}/${t.inkColor}/${t.scale ?? 1}/${t.rotation ?? 0}` : null
					}
					case "dash":
						return looks.dash(part, row)
					case "shape":
						return looks.glyph(row)
					case "size":
						return looks.radius(row)
					case "thickness":
						return looks.width(part, row)
					case "length":
						return looks.length(row)
					case "angle":
						return looks.angle(row)
					default:
						return null
				}
			})
			.map(String)
			.join("|")
	const seen = new Set<string>()
	let first: string | null = null
	for (const v of values) {
		const k = String(v)
		if (seen.has(k)) continue
		seen.add(k)
		const look = lookAt(levelRow(e.variable, v, scales))
		if (first === null) first = look
		else if (look !== first) return true
		if (seen.size >= ALIKE_PROBES) return false
	}
	return false
}

/** One run of the planner over the chart (`lib/legend/plan`), with the
 *  legend config's hidden boxes, order and combining as given. Null while
 *  there is no data set. */
const planRun = (
	get: Getter,
	run: { hidden?: boolean; order?: boolean; combine?: boolean }
): LegendPlanV2 | null => {
	const dataset = get(currentDatasetViewAtom)
	const model = get(drawnModelAtom)
	const valuesCtx = get(legendValuesContextAtom)
	if (!dataset || !model || !valuesCtx) return null
	const looks = get(legendLooksAtom)
	const overrides = get(currentFieldOverridesAtom)
	const cfg = { ...DEFAULT_LEGEND_CONFIG, ...get(renderLegendConfigAtom) }
	const continuous = (v: VariableRef): boolean => {
		if (v.kind === "derived") return CONTINUOUS_DERIVED.has(v.source)
		const t = effectiveType(dataset, v.name, overrides)
		return t === "quantitative" || t === "temporal"
	}
	const rampStyle = (e: PlanEntry): "bar" | "swatches" => {
		if (e.key === "hue" || e.key === "outlineHue" || e.key.startsWith("color:"))
			return cfg.gradientLegendStyle ?? "bar"
		const ramp = (e.key.includes(":") ? e.key.slice(0, e.key.indexOf(":")) : e.key) as RampLegendChannel
		return resolveRampLegendStyle(cfg, ramp, e.variable.kind === "derived")
	}
	return planLegends({
		model,
		hidden: run.hidden === false ? {} : (cfg.hidden ?? {}),
		order: run.order === false ? undefined : cfg.order,
		combine: run.combine === false ? false : cfg.combineSameVariable !== false,
		titles: get(renderedLabelsAtom).legendTitles,
		shelf: shelfVariables(get(effectiveEncodingsAtom)),
		continuous,
		rampStyle,
		// A variable with no values draws nothing: a derived one the chart
		// isn't drawing (Point count once y is unmapped). A part's own "Vary
		// by" draws nothing until two of its levels look different.
		// A shelf channel's always shows.
		live: (e) => {
			const values = variableValues(e.variable, valuesCtx, { byNode: decodesNodes([e]) })
			if (values.length === 0) return false
			return isShelfEntry(e) || looks === null || entryLevelsDiffer(e, values, looks)
		},
		showAll: run.hidden === false,
	})
}

/** THE legends the chart draws, in the order they draw. */
export const legendPlanV2Atom = atom((get) => planRun(get, {}))

/** As drawn, with nothing switched off and no order of the user's: one
 *  "Legends shown" row each, so a legend (or a box of one) switched off
 *  keeps its row and its place. */
export const legendPlanOpenAtom = atom((get) => planRun(get, { hidden: false, order: false }))

/** As drawn, uncombined: what "Combine legends with same variables" has to
 *  combine. */
export const legendPlanSeparateAtom = atom((get) => planRun(get, { combine: false }))

/** Each entry's "Legends shown" box as the plan decides it (`entryShown`):
 *  its own pick, else its shelf channel's legend's, else its default. The
 *  Legend panel's boxes read it, so a box never says other than the legend
 *  draws. Hidden = true. */
export const legendEntryHiddenAtom = atom((get): Partial<Record<string, boolean>> => {
	const open = get(legendPlanOpenAtom)
	const hidden = { ...DEFAULT_LEGEND_CONFIG, ...get(renderLegendConfigAtom) }.hidden ?? {}
	const shelf = shelfVariables(get(effectiveEncodingsAtom))
	return Object.fromEntries((open?.entries ?? []).map((e) => [e.key, !entryShown(e, hidden, shelf)]))
})
