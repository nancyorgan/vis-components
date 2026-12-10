import { scalePow } from "d3-scale"
import { useAtomValue } from "jotai"

import { DEFAULT_AREA_CONFIG } from "../../../lib/channelConfig"
import { comboPointFillResolver } from "../../../lib/comboOverlay"
import { dataLabelColorResolver } from "../../../lib/dataLabelColor"
import { resolveGlyph } from "../../../lib/customGlyphs"
import { effectiveType } from "../../../lib/fieldType"
import { INTERVAL_ENDS_KEY, intervalEndLevels } from "../../../lib/intervalEnds"
import { intervalEndView } from "../../../lib/intervalEndScales"
import { intervalsView } from "../../../lib/intervalsScales"
import { INTERVALS_KEY } from "../../../lib/intervalsVariable"
import {
	QUANTITATIVE_LEGEND_CHANNELS,
	shownLegendTitle,
	type LegendChannel,
	type QuantitativeLegendChannel,
} from "../../../lib/labelsConfig"
import { buildLegendContent, type LegendContent } from "../../../lib/legend/content"
import type { Level } from "../../../lib/legend/levels"
import { makeLooks } from "../../../lib/legend/looks"
import type { ModelPart } from "../../../lib/legend/partTags"
import type { PlannedLegend } from "../../../lib/legend/plan"
import type { VariableRef } from "../../../lib/legend/sources"
import { flowNodes, hierarchyLevels, intervalsLevels, variableValues } from "../../../lib/legend/values"
import { DEFAULT_SWATCH_FILL } from "../../../lib/legend/swatchSettings"
import { hierarchyHighlightField } from "../../../lib/packedMeasure"
import { makeHueScale } from "../../../lib/scales"
import type { FieldType } from "../../../lib/types"
import { currentFieldLevelOrdersAtom, currentFieldOverridesAtom } from "../../../store/atoms"
import { drawnModelAtom, legendPlanV2Atom, legendValuesContextAtom } from "../../../store/legendPlan"
import { renderDataLabelsConfigAtom, renderDataLabelsEncodingsAtom } from "../../../store/renderConfigs"
import { useAestheticScales, type AestheticScales } from "../../../store/useAestheticScales"
import { useCurrentDatasetView } from "../../../store/useCurrentDatasetView"
import type { LegendContextBase } from "../Legend"

/** Parts whose legends light nothing on the chart when hovered (like their
 *  color legends always did): the rug and the density curve. */
const UNHOVERED: ReadonlySet<ModelPart> = new Set(["rug", "densityFill", "densityOutline"])

/** What every legend draws (`lib/legend/content`), from the chart as it is
 *  drawn: the plan, the drawn model, and each part's look through the
 *  renderers' own resolvers. Null while there is no data set. */
export const useLegendContent = (ctx: LegendContextBase | null): LegendContent[] | null => {
	const plan = useAtomValue(legendPlanV2Atom)
	const model = useAtomValue(drawnModelAtom)
	const scales = useAestheticScales()
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const dataset = useCurrentDatasetView()
	const labelsCfg = useAtomValue(renderDataLabelsConfigAtom)
	const labelsEnc = useAtomValue(renderDataLabelsEncodingsAtom)
	const valuesCtx = useAtomValue(legendValuesContextAtom)
	if (!ctx || !plan || !model || !dataset || !valuesCtx) return null
	const { configs, theme, labels, legendCfg, themeNeutralStroke, encodings } = ctx

	// A flow colors its nodes from its endpoint columns together: a legend on
	// either lists every node, on the scale the nodes are drawn with
	// (`useFlowScaffold`'s `nodeHueScale`). Ribbons leave only the nodes
	// that send: a node that only receives has none of its own.
	const flow = flowNodes(valuesCtx)
	const onNodes = (name: string) => flow !== null && (name === flow.sourceField || name === flow.targetField)
	const senders = flow ? new Set(dataset.rows.map((r) => String(r[flow.sourceField]))) : null
	const NO_RIBBON: ReadonlySet<ModelPart> = new Set(["ribbon"])

	// A hierarchy's derived variables (Top-level group, Nesting depth): the
	// scale the chart colors them with (`useHierarchyScaffold`).
	const hueSource = encodings.hue?.measureSource
	const derivedHue = hueSource === "rootGroup" || hueSource === "depth" ? hueSource : null
	const hueField = encodings.hue?.field ?? null
	const baseScales: AestheticScales = derivedHue
		? {
				...scales,
				hue: {
					scale: makeHueScale(
						hierarchyLevels(valuesCtx, derivedHue),
						derivedHue === "depth" ? "ordinal" : "categorical",
						configs.hue?.kind === "categorical" ? configs.hue : undefined,
						derivedHue === "depth"
							? (configs.ordinalPalette ?? configs.categoricalPalette)
							: configs.categoricalPalette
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
	// A Segment's ends: what varies by Interval ends draws through scales
	// over the ends' levels (`intervalEndView`), as the end glyphs do. The
	// chart's own scales and configs where nothing does.
	// Where Size lays the marks out (packed circles, a sunburst, a treemap,
	// a flow's widths), its swatches keep the layout's true proportions:
	// zero-anchored, value^exponent — area-true (√), or linear for a flow's
	// widths and packed circles scaled by diameter.
	const role = ctx.modeDef.canvas.areaRole
	const sizeScales: AestheticScales = (() => {
		const area = baseScales.area
		if (!area || area.scale.kind !== "numeric" || (role !== "proportional" && role !== "layoutRadius")) return baseScales
		const exponent =
			ctx.modeDef.canvas.flowGeometry !== undefined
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
	// intervals (`intervalsView`), as the interval layer paints them.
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
		...(labelColor ? { labelColor } : {}),
		comboPointFill: comboPointFillResolver({
			rows: dataset.rows,
			encodings,
			channelConfigs: configs,
			aestheticScales: lookScales,
			connectionColor: theme.connectionColor,
		}),
	})

	const typeOf = (v: VariableRef): FieldType =>
		v.kind === "field"
			? effectiveType(dataset, v.name, overrides)
			: v.source === "count" || v.source === "density" || v.source === "hexCount"
				? "quantitative"
				: v.source === "depth"
					? "ordinal"
					: "categorical"
	const valuesOf = (v: VariableRef) => variableValues(v, valuesCtx)
	/** The Intervals name their levels: those that draw the part the legend
	 *  shows (an Interval line legend, the intervals with a line). */
	const namedLevelsOf = (l: PlannedLegend): Level[] | null => {
		if (l.variable.kind !== "derived" || l.variable.source !== "intervals") return null
		const parts = new Set(l.entries.flatMap((e) => e.targets.map((t) => t.part)))
		const side = parts.size === 1 && parts.has("intervalFill") ? "fill" : parts.size === 1 && parts.has("intervalLine") ? "line" : undefined
		return intervalsLevels(valuesCtx, side)
	}
	/** A legend's break and format settings: its shelf channel's. */
	const channelCfgOf = (l: PlannedLegend) => {
		const ch = l.entries.find((e) => (QUANTITATIVE_LEGEND_CHANNELS as string[]).includes(e.key))?.key
		return ch ? legendCfg.channels?.[ch as QuantitativeLegendChannel] : undefined
	}
	/** What hover lights the chart's marks by: the variable's column, or the
	 *  key a derived variable's marks carry. */
	const highlightOf = (l: PlannedLegend): string | undefined => {
		if (!ctx.legendHighlightEnabled) return undefined
		if (l.entries.every((e) => e.targets.every((t) => UNHOVERED.has(t.part)))) return undefined
		const v = l.variable
		if (v.kind === "field") return v.name
		if (v.source === "rootGroup" || v.source === "depth") return hierarchyHighlightField(v.source)
		if (v.source === "intervals") return INTERVALS_KEY
		if (v.source === "intervalEnds") return INTERVAL_ENDS_KEY
		return undefined
	}

	return buildLegendContent({
		plan,
		model,
		looks,
		scales: lookScales,
		typeOf,
		valuesOf,
		pinnedOrderOf: (v) => (v.kind === "field" ? levelOrders[v.name] : undefined),
		namedLevelsOf,
		reverseLevels: ctx.reverseCategorical,
		channelCfgOf,
		storedTitle: (key) => shownLegendTitle(labels, key as LegendChannel),
		highlightOf,
		neutral: { fill: theme.legendSwatchColor ?? DEFAULT_SWATCH_FILL, stroke: themeNeutralStroke },
		size: theme.legendSwatchSize ?? 5,
		glyphOf: (idx) => resolveGlyph(idx, configs.shape?.customGlyphs),
		swatchCfg: legendCfg,
		swatchTheme: theme,
		configs,
		omitOf: (l: PlannedLegend, level: Level) =>
			senders && l.variable.kind === "field" && onNodes(l.variable.name) && !senders.has(level.key)
				? NO_RIBBON
				: undefined,
	})
}
