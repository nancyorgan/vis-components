import { useAtomValue } from "jotai"
import type { ReactElement, ReactNode } from "react"

import { flowNodeNames, resolveFlowEndpoints } from "../../../lib/buildFlowGraph"
import { comboPointFillResolver } from "../../../lib/comboOverlay"
import { partMemberResolver, type PartLegendMember } from "../../../lib/partLegend"
import { resolveGlyph } from "../../../lib/customGlyphs"
import { effectiveType } from "../../../lib/fieldType"
import { HEXBIN_COUNT_LABEL } from "../../../lib/hexbinMeasure"
import { INTERVAL_ENDS_LABEL } from "../../../lib/intervalEnds"
import { INTERVALS_LABEL } from "../../../lib/intervalsVariable"
import {
	QUANTITATIVE_LEGEND_CHANNELS,
	legendFontKey,
	resolveGradientBarStyle,
	resolveTitleFont,
	shownLegendTitle,
	type LegendChannel,
	type QuantitativeLegendChannel,
} from "../../../lib/labelsConfig"
import { DEFAULT_SWATCH_FILL } from "../../../lib/legendSwatch"
import { breakLevels, isContinuous, variableLevels, type Level } from "../../../lib/legend/levels"
import { levelRow, makeLooks } from "../../../lib/legend/looks"
import type { PlannedLegend } from "../../../lib/legend/plan"
import type { VariableRef } from "../../../lib/legend/sources"
import { composeSwatch, swatchSpecSize } from "../../../lib/legend/swatchSpec"
import { resolveHierarchyIdField } from "../../../lib/buildHierarchy"
import { PACKED_DERIVED_LABELS, hierarchyDepthLevels, hierarchyHighlightField, topLevelGroupNames } from "../../../lib/packedMeasure"
import { makeHueScale } from "../../../lib/scales"
import type { FieldType } from "../../../lib/types"
import { currentFieldLevelOrdersAtom, currentFieldOverridesAtom } from "../../../store/atoms"
import { drawnModelAtom, legendPipelineAtom, legendPlanV2Atom } from "../../../store/legendPlan"
import { renderDataLabelsConfigAtom, renderDataLabelsEncodingsAtom } from "../../../store/renderConfigs"
import { useAestheticScales } from "../../../store/useAestheticScales"
import { useCurrentDatasetView } from "../../../store/useCurrentDatasetView"
import type { LegendContext } from "../Legend"
import { LegendSwatch } from "./LegendSwatch"
import { EntryHoverWrap, GradientBarRamp, SwatchCell, renderEntryList } from "./swatches"

/** A variable's name, as a legend titles it untouched. */
const variableName = (v: VariableRef): string => {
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

/** `#rrggbb` at an opacity, for a gradient stop. */
const withOpacity = (color: string, a: number): string => {
	const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
	if (!m || a >= 1) return color
	const [r, g, b] = [m[1], m[2], m[3]].map((h) => Number.parseInt(h ?? "0", 16))
	return `rgba(${r}, ${g}, ${b}, ${a})`
}

/** DEVELOPMENT ONLY (rebuild stage 4): the legends of the rebuilt planner
 *  (`lib/legend/plan`), each drawn as the new composition draws its
 *  swatches — the sections `LegendBox` shows while the legend pipeline
 *  switch says "new". Null while it says "old". */
export const usePlannedLegendNodes = (args: {
	ctx: LegendContext
	textFont: { size: number; weight?: number; italic?: boolean; underline?: boolean }
	entryColumns: number
	orientation: "vertical" | "horizontal"
}): ReactElement[] | null => {
	const pipeline = useAtomValue(legendPipelineAtom)
	const plan = useAtomValue(legendPlanV2Atom)
	const model = useAtomValue(drawnModelAtom)
	const scales = useAestheticScales()
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const dataset = useCurrentDatasetView()
	const labelsCfg = useAtomValue(renderDataLabelsConfigAtom)
	const labelsEnc = useAtomValue(renderDataLabelsEncodingsAtom)
	if (pipeline !== "new" || !plan || !model || !dataset) return null
	const { ctx, textFont, entryColumns, orientation } = args
	const { configs, theme, labels, legendCfg, themeNeutralStroke } = ctx
	// A flow colors its nodes from its endpoint columns together: a legend on
	// either lists every node, on the scale the nodes are drawn with
	// (`useFlowScaffold`'s `nodeHueScale`).
	const flow =
		ctx.modeDef.canvas.flowGeometry !== undefined
			? resolveFlowEndpoints(ctx.encodings, configs.connection, dataset)
			: null
	const flowNodes =
		flow?.sourceField && flow.targetField ? (flowNodeNames(dataset.rows, flow.sourceField, flow.targetField) as unknown[]) : null
	const onNodes = (name: string) => flowNodes !== null && (name === flow?.sourceField || name === flow?.targetField)
	// Ribbons leave only the nodes that send: a node that only receives has
	// none of its own.
	const sourceField = flow?.sourceField ?? null
	const senders = sourceField ? new Set(dataset.rows.map((r) => String(r[sourceField]))) : null
	const NO_RIBBON: ReadonlySet<"ribbon"> = new Set(["ribbon"])
	// A hierarchy's derived variables (Top-level group, Nesting depth): their
	// levels and the scale the chart colors them with (`useHierarchyScaffold`).
	const derivedLevels = (source: "rootGroup" | "depth"): string[] => {
		const parent = ctx.encodings.connection?.field
		if (!parent) return []
		const valueField = ctx.encodings.area?.field ?? null
		const idField = resolveHierarchyIdField(
			configs.connection?.hierarchyIdField ?? null,
			dataset.rows,
			dataset.fields.map((f) => f.name),
			parent,
			valueField
		)
		return (
			source === "rootGroup"
				? topLevelGroupNames(dataset.rows, parent, idField, valueField)
				: hierarchyDepthLevels(dataset.rows, parent, idField, valueField)
		).map(String)
	}
	const hueSource = ctx.encodings.hue?.measureSource
	const derivedHue = hueSource === "rootGroup" || hueSource === "depth" ? hueSource : null
	const hueField = ctx.encodings.hue?.field ?? null
	const lookScales = derivedHue
		? {
				...scales,
				hue: {
					scale: makeHueScale(
						derivedLevels(derivedHue),
						derivedHue === "depth" ? "ordinal" : "categorical",
						configs.hue?.kind === "categorical" ? configs.hue : undefined,
						derivedHue === "depth" ? (configs.ordinalPalette ?? configs.categoricalPalette) : configs.categoricalPalette
					),
					field: { name: hierarchyHighlightField(derivedHue), type: (derivedHue === "depth" ? "ordinal" : "categorical") as FieldType },
				},
			}
		: flowNodes && hueField && onNodes(hueField)
			? {
					...scales,
					hue: {
						scale: makeHueScale(
							flowNodes.map(String),
							"categorical",
							configs.hue?.kind === "categorical" ? configs.hue : undefined,
							configs.categoricalPalette
						),
						field: { name: hueField, type: "categorical" as const },
					},
				}
			: scales
	const looks = makeLooks({
		model,
		configs,
		scales: lookScales,
		slotTheme: () => theme.connectionColor,
		lineColor: theme.connectionColor,
		labelColor: labelColorOf(),
		comboPointFill: comboPointFillResolver({
			rows: dataset.rows,
			encodings: ctx.encodings,
			channelConfigs: configs,
			aestheticScales: lookScales,
			connectionColor: theme.connectionColor,
		}),
	})
	// The data labels' color at a row: the labels' own resolver (their Color
	// through its palette, linked to the chart's Color, per-level picks on
	// top), as the labels layer draws it.
	function labelColorOf(): ((row: Record<string, unknown>) => string) | undefined {
		const field = labelsEnc.hue?.field
		if (!field) return undefined
		const member = { family: "dataLabels", part: "dataLabels", kind: "color", slot: "", field, title: "" } as PartLegendMember
		const at = partMemberResolver(member, {
			configs,
			values: dataset ? dataset.rows.map((r) => r[field]) : [],
			type: dataset ? effectiveType(dataset, field, overrides) : "categorical",
			dataLabels: {
				cfg: labelsCfg,
				chartEncodings: ctx.encodings,
				chartHueType: scales.hue?.field.type ?? null,
			},
		})
		return (row) => {
			const c = at(row[field])
			return typeof c === "string" ? c : labelsCfg.color
		}
	}
	const neutral = { fill: theme.legendSwatchColor ?? DEFAULT_SWATCH_FILL, stroke: themeNeutralStroke }
	const size = theme.legendSwatchSize ?? 5
	const glyphOf = (idx: number) => resolveGlyph(idx, configs.shape?.customGlyphs)

	const typeOf = (v: VariableRef): FieldType =>
		v.kind === "field"
			? effectiveType(dataset, v.name, overrides)
			: v.source === "count" || v.source === "density" || v.source === "hexCount"
				? "quantitative"
				: v.source === "depth"
					? "ordinal"
					: "categorical"
	const valuesOf = (v: VariableRef): unknown[] => {
		if (v.kind === "derived" && (v.source === "rootGroup" || v.source === "depth")) return derivedLevels(v.source)
		if (v.kind === "field" && flowNodes && onNodes(v.name)) return flowNodes
		if (v.kind === "field") return dataset.rows.map((r) => r[v.name])
		const hue = scales.hue
		if (hue?.scale.kind === "categorical") return hue.scale.scale.domain()
		return []
	}
	/** The legend's own break settings: a shelf channel's. */
	const channelCfgOf = (l: PlannedLegend) => {
		const ch = l.entries.find((e) => (QUANTITATIVE_LEGEND_CHANNELS as string[]).includes(e.key))?.key
		return ch ? legendCfg.channels?.[ch as QuantitativeLegendChannel] : undefined
	}

	return plan.legends.map((legend) => {
		const type = typeOf(legend.variable)
		const values = valuesOf(legend.variable)
		const titleKey = legend.titleKey as LegendChannel
		const title = shownLegendTitle(labels, titleKey) ?? variableName(legend.variable)
		const titleFont = resolveTitleFont(labels.baseFont, "legend", labels.fontOverrides?.[legendFontKey(titleKey)])
		const highlightField =
			ctx.legendHighlightEnabled && legend.variable.kind === "field" && !isContinuous(type)
				? legend.variable.name
				: undefined
		let body: ReactNode
		if (legend.gradient) {
			const { breaks, levels } = breakLevels(values, type, channelCfgOf(legend))
			const lo = breaks[0] ?? 0
			const hi = breaks.at(-1) ?? 1
			const target = legend.entries[0]?.targets[0]
			body = target ? (
				<GradientBarRamp
					stops={levels.map((lv, i) => {
						const row = levelRow(legend.variable, lv.value, scales)
						const color =
							target.property === "opacity"
								? withOpacity(
										looks.color(target.part, { color: {}, saturation: null, brightness: null }, neutral.fill),
										looks.opacity(target.part, row)
									)
								: looks.color(
										target.part,
										{
											color: target.property === "color" ? row : {},
											saturation: target.property === "saturation" ? row : null,
											brightness: target.property === "brightness" ? row : null,
										},
										neutral.fill
									)
						return { t: (Number(lv.value) - lo) / (hi - lo || 1), color, label: lv.label, key: i }
					})}
					orientation={orientation}
					barStyle={resolveGradientBarStyle(legendCfg, theme)}
				/>
			) : null
		} else {
			const levels: Level[] = variableLevels({
				values,
				type,
				pinnedOrder: legend.variable.kind === "field" ? levelOrders[legend.variable.name] : undefined,
				reverse: ctx.reverseCategorical && legend.entries.some((e) => e.key === "hue"),
				channelCfg: channelCfgOf(legend),
			})
			const entries = levels.map((level) => ({
				level,
				spec: composeSwatch({
					legend,
					level,
					row: levelRow(legend.variable, level.value, lookScales),
					model,
					looks,
					neutral,
					size,
					glyphOf,
					patternId: (def) => `vc-legend-${legend.key.replace(/[^a-z0-9]/gi, "")}-${def.svgId}`,
					...(senders && legend.variable.kind === "field" && onNodes(legend.variable.name) && !senders.has(level.key)
						? { omit: NO_RIBBON }
						: {}),
				}),
			}))
			const widths = entries.map((e) => swatchSpecSize(e.spec).w)
			const col = new Set(widths).size > 1 ? widths.reduce((m, w) => Math.max(m, w), 0) : null
			const rows = entries.map(({ level, spec }) =>
				orientation === "horizontal" && entryColumns <= 1 ? (
					<EntryHoverWrap key={level.key} field={highlightField} value={level.key}>
						<div className="vc-legend-hentry flex flex-shrink-0 items-center gap-1.5">
							<SwatchCell>
								<LegendSwatch spec={spec} />
							</SwatchCell>
							<span className="vc-legend-label whitespace-nowrap" data-legend-label={level.label}>
								{level.label}
							</span>
						</div>
					</EntryHoverWrap>
				) : (
					<EntryHoverWrap key={level.key} field={highlightField} value={level.key}>
						<div className="flex items-center gap-2">
							<SwatchCell minWidth={col}>
								<LegendSwatch spec={spec} />
							</SwatchCell>
							<span className="min-w-0 truncate" data-legend-label={level.label}>
								{level.label}
							</span>
						</div>
					</EntryHoverWrap>
				)
			)
			body =
				orientation === "horizontal" && entryColumns <= 1 ? (
					<div className="flex flex-row flex-nowrap items-center gap-3">{rows}</div>
				) : (
					renderEntryList(rows, entryColumns)
				)
		}
		return (
			<div
				key={legend.key}
				className="flex flex-col gap-2.5"
				style={{ alignItems: "flex-start" }}
				data-legend-section-key={legend.entries[0]?.key ?? legend.titleKey}
				data-legend-entries={legend.entries.map((e) => e.key).join(" ")}
				data-legend-continuous={isContinuous(type) ? "" : undefined}
				data-legend-targets={legend.entries.flatMap((e) => e.targets.map((t) => `${t.part}.${t.property}`)).join(" ")}
			>
				{title !== "" && (
					<div
						data-legend-title
						className="font-medium"
						style={{
							fontSize: titleFont.size,
							fontFamily: titleFont.family,
							color: titleFont.color,
							whiteSpace: "pre-line",
							fontWeight: titleFont.weight ?? undefined,
							fontStyle: titleFont.italic ? "italic" : undefined,
							textDecoration: titleFont.underline ? "underline" : undefined,
						}}
					>
						{title}
					</div>
				)}
				<div
					className="vc-legend-entries"
					style={{
						fontSize: textFont.size,
						fontWeight: textFont.weight ?? undefined,
						fontStyle: textFont.italic ? "italic" : undefined,
						textDecoration: textFont.underline ? "underline" : undefined,
					}}
				>
					{body}
				</div>
			</div>
		)
	})
}
