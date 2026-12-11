/** WHAT EACH LEGEND DRAWS: its title, and either its levels — each with its
 *  swatch (`composeSwatch`) — or its gradient bar's stops. Built once per
 *  render and read twice: the Legend draws it, and the legend box sizes
 *  itself from it (`legendLayout`), so the box's width estimate measures
 *  the very swatches and labels that draw.
 *
 *  Pure: the Legend hands in the looks (the renderers' resolvers) and the
 *  variables' values. */

import { HEXBIN_COUNT_LABEL } from "../hexbinMeasure"
import { INTERVAL_ENDS_LABEL } from "../intervalEnds"
import { INTERVALS_LABEL } from "../intervalsVariable"
import type { LegendChannelConfig } from "../labelsConfig"
import { PACKED_DERIVED_LABELS } from "../packedMeasure"
import type { AestheticScales } from "../../store/useAestheticScales"
import type { ResolvedGlyph } from "../customGlyphs"
import type { FieldType } from "../types"
import type { DrawnModel, EntryKey } from "./drawnModel"
import { breakLevels, isContinuous, variableLevels, type Level } from "./levels"
import { levelRow, type Looks } from "./looks"
import type { ModelPart } from "./partTags"
import type { LegendPlanV2, PlannedLegend } from "./plan"
import type { VariableRef } from "./sources"
import { composeSwatch, type LegendSwatchSpec, type NeutralPaints } from "./swatchSpec"
import {
	resolveLegendSwatch,
	type LegendSwatchSettings,
	type SwatchSettingsConfig,
	type SwatchSettingsTheme,
} from "./swatchSettings"
import type { ChannelConfigs } from "../channelConfig"

/** A variable's name, as a legend titles it untouched. */
export const variableName = (v: VariableRef): string => {
	if (v.kind === "field") return v.name
	switch (v.source) {
		case "count":
			return "Count"
		case "density":
			return "Density"
		case "hexCount":
			return HEXBIN_COUNT_LABEL
		case "rootGroup":
		case "depth":
			return PACKED_DERIVED_LABELS[v.source]
		case "intervalEnds":
			return INTERVAL_ENDS_LABEL
		case "intervals":
			return INTERVALS_LABEL
	}
}

/** One stop of a gradient bar: where it sits (0 = low end), its color, and
 *  — at a break — its label. */
export type GradientStop = { t: number; color: string; label: string; key: number }

export type LegendBody =
	| {
			kind: "gradient"
			/** The breaks: the ticks and labels. */
			stops: GradientStop[]
			/** The bar's color, sampled densely: a ramp that doesn't blend in
			 *  sRGB between breaks (an HSB or OKLCH gradient, viridis) draws
			 *  true. */
			cssStops: { t: number; color: string }[]
	  }
	| { kind: "list"; entries: { level: Level; spec: LegendSwatchSpec }[] }

export type LegendContent = {
	legend: PlannedLegend
	type: FieldType
	/** Its swatch settings, per element (`resolveLegendSwatch`). */
	swatch: LegendSwatchSettings
	/** The title as drawn; "" = none (the user cleared it). */
	title: string
	/** The field hover highlights marks by; absent = no hover. */
	highlightField?: string
	body: LegendBody
	/** The first level's swatch with nothing set: each setting's default. */
	autoSpec?: LegendSwatchSpec
	/** A gradient bar's color with nothing set (a ramp's swatch color). */
	autoBarColor?: string
}

/** Looks with one form per level, none in between: a legend showing one
 *  lists every level, even of a number. */
const DISCRETE_PROPERTIES: ReadonlySet<string> = new Set(["shape", "pattern", "dash"])

/** How many samples a gradient bar's color takes. */
const RAMP_SAMPLES = 32

/** `#rrggbb` at an opacity, for a gradient stop. */
const withOpacity = (color: string, a: number): string => {
	const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
	if (!m || a >= 1) return color
	const [r, g, b] = [m[1], m[2], m[3]].map((h) => Number.parseInt(h ?? "0", 16))
	return `rgba(${r}, ${g}, ${b}, ${a})`
}

export type LegendContentArgs = {
	plan: LegendPlanV2
	model: DrawnModel
	looks: Looks
	/** The scales the stand-in rows are keyed by (`levelRow`). */
	scales: AestheticScales
	typeOf: (v: VariableRef) => FieldType
	/** The variable's values, as this legend lists them (a flow's node
	 *  union where it decodes the nodes' Color or Pattern, a hierarchy's
	 *  derived levels). */
	valuesOf: (v: VariableRef, legend: PlannedLegend) => readonly unknown[]
	/** The user's order of a variable's levels. */
	pinnedOrderOf: (v: VariableRef) => readonly string[] | undefined
	/** A variable that names its own levels (the Intervals: keyed by slot,
	 *  named "from – to"); null = list its values. */
	namedLevelsOf?: (l: PlannedLegend) => Level[] | null
	/** A stacked bar chart lists its legends' levels top of the stack first
	 *  (every listed legend, as it always has). */
	reverseLevels: boolean
	/** A legend's break and number-format settings. */
	channelCfgOf: (l: PlannedLegend) => Partial<LegendChannelConfig> | undefined
	/** The title the user stored under a key; undefined = none stored. */
	storedTitle: (key: EntryKey) => string | undefined
	/** The field hover highlights by, for a legend of levels. */
	highlightOf: (l: PlannedLegend, type: FieldType) => string | undefined
	neutral: NeutralPaints
	size: number
	glyphOf: (idx: number) => ResolvedGlyph
	/** Parts drawn at no mark of a level (a flow's receive-only node has no
	 *  ribbon). */
	omitOf?: (l: PlannedLegend, level: Level) => ReadonlySet<ModelPart> | undefined
	/** What the swatch settings read: the legend config, the theme, the
	 *  RENDER configs. */
	swatchCfg: SwatchSettingsConfig
	swatchTheme: SwatchSettingsTheme
	configs: ChannelConfigs
}

export const buildLegendContent = (args: LegendContentArgs): LegendContent[] => {
	const { plan, model, looks, scales, neutral, size, glyphOf } = args
	return plan.legends.map((legend): LegendContent => {
		const type = args.typeOf(legend.variable)
		const values = args.valuesOf(legend.variable, legend)
		const stored = args.storedTitle(legend.titleKey)
		const title = stored ?? variableName(legend.variable)
		const highlightField = isContinuous(type) ? undefined : args.highlightOf(legend, type)
		const channelCfg = args.channelCfgOf(legend)
		const swatch = resolveLegendSwatch({
			legend,
			model,
			cfg: args.swatchCfg,
			theme: args.swatchTheme,
			configs: args.configs,
			discrete: !legend.gradient,
		})
		const base = { legend, type, title, swatch, ...(highlightField !== undefined ? { highlightField } : {}) }
		const target = legend.gradient ? legend.entries[0]?.targets[0] : undefined
		if (target) {
			// A ramp of Opacity, Saturation or Brightness ramps its swatch color
			// (the chart's own, or the one set).
			const own = swatch.draw.patch?.color ?? swatch.draw.point?.color ?? swatch.draw.line?.color
			const colorAt = (value: unknown): string => {
				const row = levelRow(legend.variable, value, scales)
				if (target.property === "opacity")
					return withOpacity(
						looks.color(target.part, { color: {}, saturation: null, brightness: null }, neutral.fill, own),
						looks.opacity(target.part, row)
					)
				return looks.color(
					target.part,
					{
						color: target.property === "color" ? row : {},
						saturation: target.property === "saturation" ? row : null,
						brightness: target.property === "brightness" ? row : null,
					},
					neutral.fill,
					target.property === "color" ? undefined : own
				)
			}
			const autoBarColor = looks.color(target.part, { color: {}, saturation: null, brightness: null }, neutral.fill)
			const { breaks, levels } = breakLevels(values, type, channelCfg)
			const lo = breaks[0] ?? 0
			const hi = breaks.at(-1) ?? 1
			const span = hi - lo || 1
			return {
				...base,
				autoBarColor,
				body: {
					kind: "gradient",
					stops: levels.map((lv, i) => ({
						t: (Number(lv.value) - lo) / span,
						color: colorAt(lv.value),
						label: lv.label,
						key: i,
					})),
					cssStops: Array.from({ length: RAMP_SAMPLES }, (_, i) => {
						const t = i / (RAMP_SAMPLES - 1)
						return { t, color: colorAt(lo + (hi - lo) * t) }
					}),
				},
			}
		}
		const levels = args.namedLevelsOf?.(legend) ?? variableLevels({
			values,
			type,
			pinnedOrder: args.pinnedOrderOf(legend.variable),
			reverse: args.reverseLevels,
			channelCfg,
			asList: legend.entries.some((e) => e.targets.some((t) => DISCRETE_PROPERTIES.has(t.property))),
		})
		const sanitized = legend.key.replace(/[^a-z0-9]/gi, "")
		const first = levels[0]
		return {
			...base,
			// The first level as it draws with nothing set: what each
			// setting's default shows (the panel's placeholders).
			...(first
				? {
						autoSpec: composeSwatch({
							legend,
							level: first,
							row: levelRow(legend.variable, first.value, scales),
							model,
							looks,
							neutral,
							size,
							glyphOf,
							patternId: (def) => `vc-legend-auto-${sanitized}-${def.svgId}`,
						}),
					}
				: {}),
			body: {
				kind: "list",
				entries: levels.map((level) => {
					const omit = args.omitOf?.(legend, level)
					return {
						level,
						spec: composeSwatch({
							legend,
							level,
							row: levelRow(legend.variable, level.value, scales),
							model,
							looks,
							neutral,
							size,
							glyphOf,
							patternId: (def) => `vc-legend-${sanitized}-${def.svgId}`,
							settings: swatch.draw,
							...(omit ? { omit } : {}),
						}),
					}
				}),
			},
		}
	})
}
