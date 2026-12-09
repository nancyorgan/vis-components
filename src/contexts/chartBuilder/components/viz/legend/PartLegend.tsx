import { useId } from "react"
import { max } from "d3-array"
import { color as parseColor, rgb as d3Rgb } from "d3-color"
import { useAtomValue } from "jotai"

import {
	DEFAULT_RADIUS,
	DEFAULT_REGRESSION_CONFIG,
	DEFAULT_SHAPE,
	DEFAULT_SHAPE_CONFIG,
	type ChannelConfigs,
	type ColorSlotKey,
	type ModulationSlotKey,
	type OpacitySlotKey,
} from "../../../lib/channelConfig"
import { COLOR_SLOT_DEFS, legacySlotColor } from "../../../lib/colorSlots"
import { resolveGlyph } from "../../../lib/customGlyphs"
import { dashArrayFor, sanitizeCustomDasharray } from "../../../lib/dashPatterns"
import { intervalEndLevels, INTERVAL_ENDS_KEY } from "../../../lib/intervalEnds"
import { intervalEndView } from "../../../lib/intervalEndScales"
import type { GradientBarStyle } from "../../../lib/labelsConfig"
import { buildLegendFormatter, defaultLegendFormatter, resolveLegendBreaks } from "../../../lib/legendBreaks"
import { orderCategories, type CombinedSection, type PartSection, type ThicknessFold } from "../../../lib/legendSections"
import { resolveLineStyle } from "../../../lib/lineStyle"
import {
	markSwatchSize,
	reshapeMarkSwatch,
	withSwatchOutline,
	type MarkSwatchSettings,
	type MarkSwatchSpec,
} from "../../../lib/markSwatch"
import { OPACITY_SLOT_DEFS } from "../../../lib/opacitySlots"
import {
	PART_FAMILY_SLOTS,
	PART_STROKE_FORMS,
	PART_SWATCH_FORM,
	POINTS_ON_LINE,
	areaLineColorAt,
	partColorSlotKey,
	partColorSource,
	partLineWidth,
	partMemberResolver,
	type PartFamily,
	type PartLegendMember,
} from "../../../lib/partLegend"
import {
	resolveSlotColor,
	resolveSlotOpacity,
	resolveViolinPatternDef,
	slotModulationUnitsResolver,
} from "../../../lib/resolveLayerColor"
import { pointStyleResolver } from "../../../lib/pointStyle"
import { applyAreaScale, applyHueScale, modulateColor } from "../../../lib/scales"
import type { ThicknessSwatchPaint } from "../../../lib/thicknessLegend"
import type { Encodings, FieldType } from "../../../lib/types"
import { uniqueValues } from "../../../lib/uniqueFieldValues"
import { currentEncodingsAtom } from "../../../store/atoms"
import { renderDataLabelsConfigAtom } from "../../../store/renderConfigs"
import { useAestheticScales, type AestheticScales } from "../../../store/useAestheticScales"
import { useCurrentTheme } from "../../../store/useCurrentTheme"
import { useIntervalPlan } from "../../../store/useIntervalPlan"
import { bodyPatternScales } from "../scatter/distributions"
import { MarkSwatch } from "./MarkSwatch"
import { EntryHoverWrap, GradientBarRamp, renderEntryList, SwatchCell, type LayerSwatchLook } from "./swatches"

/** A color at an opacity, as one paint string (an rgba) — what a CSS border
 *  and an SVG stroke both take, so an outline's opacity survives every
 *  swatch route and the image export. */
export const withAlpha = (c: string, opacity: number): string => {
	if (opacity >= 1) return c
	const parsed = parseColor(c)
	if (!parsed) return c
	parsed.opacity = opacity
	return parsed.formatRgb()
}

/** One part as it draws for a stand-in row: its color (shaded by its own
 *  saturation / brightness — `base` before it, with the shading's units, for
 *  a pattern's ink and tile) and its opacity. */
export type PartPaint = {
	color: string
	base: string
	sat: number | null
	bri: number | null
	opacity: number
}

/** Resolves each part's paint for a row the way the layers paint it — the
 *  part's slots through the chart's own scales (`resolveSlotColor`,
 *  `resolveSlotOpacity`, `slotModulationResolver`). A part's COLOR says
 *  something in the swatch only where it is one color, or varies by the
 *  section's variable; where it varies by another variable (or follows
 *  Color's, a different one) it draws in the neutral color, as the
 *  thickness legend's do — what every legend with no color encoding draws
 *  in: the swatch color for a fill, the dark legend stroke for a stroke
 *  (`PART_STROKE_FORMS`): a color there would claim a meaning it doesn't
 *  have (`partColorSource`). */
export const partPainter = (args: {
	configs: ChannelConfigs
	scales: AestheticScales
	encodings: Pick<Encodings, "hue" | "outlineHue" | "opacity" | "area" | "shape" | "saturation" | "brightness">
	/** The section's variable (its hover key: a name, or Interval ends'). */
	field: string
	/** The legend's swatch color (the Length · Angle · Size swatch color),
	 *  for a fill; a stroke takes `paint.neutralStroke` (the dark legend
	 *  stroke). */
	neutral: string
	/** The marks' outline color while it is one color, and the neutral
	 *  stroke color (`thicknessSwatchPaint`). */
	paint: ThicknessSwatchPaint
	themeColorOf: (key: ColorSlotKey) => string
	/** Interval ends' levels and the plan, for an Outline varying by them. */
	interval: Parameters<typeof intervalEndView>[0]["plan"]
	/** The chart is an area chart: its Line draws each layer's line color,
	 *  at the Border opacity (the layers' own outline). */
	areaLine?: boolean
}): { paintOf: (family: PartFamily, row: Record<string, unknown>) => PartPaint } => {
	const { encodings, field, neutral, paint, themeColorOf } = args
	// An Outline varying by Interval ends reads its slots through the ends'
	// scales, as the end glyphs do.
	const ends =
		field === INTERVAL_ENDS_KEY
			? intervalEndView({
					plan: args.interval,
					levels: intervalEndLevels(args.interval),
					encodings,
					channelConfigs: args.configs,
					base: args.scales,
				})
			: { scales: args.scales, configs: args.configs }
	const { scales, configs } = ends
	const hueField = encodings.hue?.field ?? null
	// Where each part's color comes from here: the one rule the sidebar's
	// "Swatch color" row reads too (`partColorSource`).
	const sourceOf = (family: PartFamily) =>
		partColorSource(family, { configs, encodings, field, areaLine: args.areaLine })
	// Color at a level, and its levels in the scale's order (an area chart's
	// line palette goes by that position).
	const hueAt = (row: Record<string, unknown>): string | null =>
		hueField && scales.hue ? applyHueScale(scales.hue.scale, row[hueField], scales.hue.field.type) : null
	const hueOrder = scales.hue?.scale.kind === "categorical" ? scales.hue.scale.scale.domain() : []
	const slotColor = (
		family: PartFamily,
		key: ColorSlotKey,
		row: Record<string, unknown>,
		neutral: string
	): string => {
		const slot = configs.colorSlots?.[key]
		switch (sourceOf(family)) {
			case "single":
				return slot?.singleColor ?? neutral
			case "slot":
				return slot ? resolveSlotColor(scales.colorSlots[key], slot, row, slot.singleColor) : neutral
			case "hue":
				return hueAt(row) ?? neutral
			case "areaLine":
				return (
					areaLineColorAt({
						configs,
						order: hueOrder,
						value: hueField ? row[hueField] : undefined,
						fallback: hueAt(row),
					}) ?? neutral
				)
			case "theme":
				return legacySlotColor(key, configs) ?? themeColorOf(key)
			default:
				return neutral
		}
	}
	const outlineColor = (family: PartFamily, row: Record<string, unknown>, neutral: string): string => {
		const outlineField = encodings.outlineHue?.field ?? null
		switch (sourceOf(family)) {
			case "outlineHue":
				return outlineField && scales.outlineHue
					? (applyHueScale(scales.outlineHue.scale, row[outlineField], scales.outlineHue.field.type) ?? neutral)
					: neutral
			case "marksOutline":
				return paint.outline
			default:
				return neutral
		}
	}
	const units = new Map<string, ReturnType<typeof slotModulationUnitsResolver>>()
	const unitsOf = (key: ModulationSlotKey) => {
		if (!units.has(key)) units.set(key, slotModulationUnitsResolver(key, configs, scales))
		return units.get(key) ?? null
	}
	return {
		paintOf: (family, row) => {
			const keys = PART_FAMILY_SLOTS[family]
			const neutralOf = PART_STROKE_FORMS.has(PART_SWATCH_FORM[family]) ? paint.neutralStroke : neutral
			// The slot its color reads: its own, or — a combo's point on Auto —
			// its line's.
			const colorKey = partColorSlotKey(family, configs)
			const base =
				family === "ownOutline" || family === "areaPointOutline"
					? outlineColor(family, row, neutralOf)
					: colorKey
						? slotColor(family, colorKey, row, neutralOf)
						: neutralOf
			const u = keys.modulation ? (unitsOf(keys.modulation)?.(row) ?? null) : null
			const sat = u?.sat ?? null
			const bri = u?.bri ?? null
			const color = sat === null && bri === null ? base : modulateColor(base, sat, bri)
			// An area chart's Line is the layers' own outline: the Border opacity.
			const opacityKey = family === "line" && args.areaLine ? "border" : keys.opacity
			const opacity = opacityKey
				? resolveSlotOpacity(
						scales.opacitySlots[opacityKey],
						configs.opacitySlots?.[opacityKey],
						row,
						OPACITY_SLOT_DEFS[opacityKey as OpacitySlotKey]?.defaultLevel ?? 1
					)
				: 1
			return { color, base, sat, bri, opacity }
		},
	}
}

/** The width (px) and dash a line part draws at in a swatch while its
 *  thickness is one for every mark: the chart's own, at its true width
 *  (`partLineWidth`). */
const lineStroke = (family: PartFamily, configs: ChannelConfigs, paint: ThicknessSwatchPaint) => {
	const width = partLineWidth(family, configs) ?? 1
	switch (family) {
		case "line":
			return { width, dash: paint.lineDash }
		case "regressionStroke": {
			const reg = { ...DEFAULT_REGRESSION_CONFIG, ...configs.x?.regression }
			return {
				width,
				dash: (reg.customDasharray ? sanitizeCustomDasharray(reg.customDasharray) : null) ?? dashArrayFor(reg.lineStyle),
			}
		}
		default:
			return { width, dash: null }
	}
}

/** What one part swatch draws, by layer — the shared mark swatch
 *  (`lib/markSwatch`). */
export type PartSwatchSpec = MarkSwatchSpec

/** The box a part swatch draws in (`markSwatchSize`). */
export const partSwatchSize = markSwatchSize

/** One part section entry's swatch (`MarkSwatch`). */
export const PartSwatch = MarkSwatch

/** How the section's swatches draw the chart. */
export type PartSwatchContext = {
	paint: ThicknessSwatchPaint
	/** The marks are point glyphs: the marks' Outline draws a glyph, else a
	 *  rectangle (bars, slices, cells, regions). */
	glyphMarks: boolean
	/** The legend's swatch color, for a color that says nothing here. */
	neutral: string
}

/** One entry's swatch spec: every family the section shows, each painted
 *  for the level's stand-in row. `labelColor` is the data labels' color at
 *  the level (a label member's). */
export const partSwatchSpec = (args: {
	families: readonly PartFamily[]
	paintOf: (family: PartFamily, row: Record<string, unknown>) => PartPaint
	row: Record<string, unknown>
	configs: ChannelConfigs
	ctx: PartSwatchContext
	/** The swatch size (radius-like px): the glyph's radius, and the scale
	 *  of the body and the box (`markSwatchSize`). */
	radius: number
	/** Each folded thickness's width at the level (null = uniform). */
	widthOf: (stroke: ThicknessFold["stroke"]) => number | null
	labelColor: string | null
	/** The point's glyph at the level (Shape on this variable), else the
	 *  marks' default shape. */
	glyphIdx?: number
}): PartSwatchSpec => {
	const { families, paintOf, row, configs, ctx, radius, widthOf, labelColor } = args
	const spec: PartSwatchSpec = { size: radius }
	const has = (form: string) => families.some((f) => PART_SWATCH_FORM[f] === form)
	const first = (form: string) => families.find((f) => PART_SWATCH_FORM[f] === form)
	const glyphIdx = args.glyphIdx ?? configs.defaultShape ?? 0
	const glyph = resolveGlyph(glyphIdx, configs.shape?.customGlyphs)
	const outlineWidth = widthOf("outline") ?? Math.max(1, configs.shape?.outlineWidth ?? 1)
	// A body, outlined by the violin / box outline.
	const bodyFamily = first("body")
	const bodyOutline = first("bodyOutline")
	if (bodyFamily || bodyOutline) {
		const fill = bodyFamily ? paintOf(bodyFamily, row) : null
		const stroke = bodyOutline ? paintOf(bodyOutline, row) : null
		spec.body = {
			fill: fill?.color ?? "none",
			fillOpacity: fill?.opacity ?? 0,
			...(stroke
				? {
						stroke: withAlpha(stroke.color, stroke.opacity),
						strokeWidth: Math.max(1, configs.shape?.distributionOutlineWidth ?? 1),
					}
				: {}),
		}
	}
	for (const f of families) {
		if (PART_SWATCH_FORM[f] !== "line") continue
		const p = paintOf(f, row)
		const uniform = lineStroke(f, configs, ctx.paint)
		const folded = f === "line" ? widthOf("line") : null
		;(spec.lines ??= []).push({ stroke: p.color, opacity: p.opacity, width: folded ?? uniform.width, dash: uniform.dash })
	}
	const rug = first("tick")
	if (rug) {
		const p = paintOf(rug, row)
		spec.tick = { stroke: p.color, opacity: p.opacity }
	}
	// Points: a point fill, its outline, or the marks' own Outline on a chart
	// of glyphs.
	const pointFill = first("point")
	const pointOutline = first("pointOutline") ?? (ctx.glyphMarks ? first("markOutline") : undefined)
	if (pointFill || pointOutline) {
		const fill = pointFill ? paintOf(pointFill, row) : null
		const stroke = pointOutline ? paintOf(pointOutline, row) : null
		spec.glyph = {
			idx: glyphIdx,
			glyph,
			r: radius,
			fill: fill?.color ?? ctx.paint.fill,
			fillOpacity: fill?.opacity ?? 1,
			...(stroke ? { stroke: withAlpha(stroke.color, stroke.opacity), strokeWidth: outlineWidth } : {}),
		}
	} else if (has("markOutline")) {
		// Bars, slices, cells, regions: the rectangle, outlined.
		const own = first("markOutline")
		const stroke = own ? paintOf(own, row) : null
		spec.body = {
			fill: spec.body?.fill ?? ctx.paint.fill,
			fillOpacity: spec.body?.fillOpacity ?? 1,
			...(stroke ? { stroke: withAlpha(stroke.color, stroke.opacity), strokeWidth: outlineWidth } : {}),
		}
	}
	if (labelColor !== null) spec.text = { color: labelColor }
	return spec
}

type Entry = { key: string; label: string; spec: PartSwatchSpec }

/** The painter for a section on `field`, from the store. */
const usePartPainter = (args: {
	configs: ChannelConfigs
	field: string
	ctx: PartSwatchContext
	areaLine?: boolean
}) => {
	const scales = useAestheticScales()
	const encodings = useAtomValue(currentEncodingsAtom)
	const theme = useCurrentTheme()
	const { plan } = useIntervalPlan()
	return partPainter({
		configs: args.configs,
		scales,
		encodings,
		field: args.field,
		neutral: args.ctx.neutral,
		paint: args.ctx.paint,
		themeColorOf: (key) => COLOR_SLOT_DEFS[key].themeColor(theme),
		interval: plan,
		areaLine: args.areaLine,
	})
}

/** A part legend section's entries (`lib/partLegend`): one per level of its
 *  variable — a gradient's legend breaks for a number or a date — each
 *  swatch drawing its parts as the chart paints them for that level. A lone
 *  color on a number or a date draws as Color's gradient bar does (the
 *  legend's gradient style), a lone opacity / saturation / brightness as its
 *  menu's legend does (`rampStyle`). */
export const PartLegend = ({
	section,
	configs,
	ctx,
	swatchSize,
	pinnedOrder,
	reverseCategorical,
	orientation = "vertical",
	entryColumns,
	highlightField,
	gradientLegendStyle = "bar",
	gradientBarStyle,
	rampStyle = null,
	swatch = null,
}: {
	section: PartSection
	/** RENDER configs, as the layers draw with. */
	configs: ChannelConfigs
	ctx: PartSwatchContext
	swatchSize?: number | null
	/** The section's swatch settings (`MarkSwatchSettings`): the form the
	 *  user picked — the parts' own while it is their natural one — and the
	 *  outline. Null = the parts as they look, at `swatchSize`. */
	swatch?: MarkSwatchSettings | null
	pinnedOrder?: readonly string[]
	reverseCategorical: boolean
	orientation?: "vertical" | "horizontal"
	entryColumns?: number
	/** The hover key (undefined = hover off, or a gradient). */
	highlightField?: string
	gradientLegendStyle?: "bar" | "swatches"
	gradientBarStyle: GradientBarStyle
	/** A lone opacity / saturation / brightness member on a number: its
	 *  menu's legend style. */
	rampStyle?: "bar" | "swatches" | null
}) => {
	const painter = usePartPainter({
		configs,
		field: section.highlightField,
		ctx,
		areaLine: section.members.some((m) => m.areaLine),
	})
	const dataLabelsCfg = useAtomValue(renderDataLabelsConfigAtom)
	const encodings = useAtomValue(currentEncodingsAtom)
	const scales = useAestheticScales()
	const families = [...new Set(section.members.map((m) => m.family))]
	const continuous = section.type === "quantitative" || section.type === "temporal"
	const labelMember = section.members.find((m) => m.family === "dataLabels") ?? null
	const labelColorOf = labelMember
		? (() => {
				const resolve = partMemberResolver(labelMember, {
					configs,
					values: section.values,
					type: section.type,
					dataLabels: {
						cfg: dataLabelsCfg,
						chartEncodings: encodings,
						chartHueType: scales.hue?.field.type ?? null,
					},
				})
				return (v: unknown) => {
					const c = resolve(v)
					return typeof c === "string" ? c : null
				}
			})()
		: () => null
	const widths = section.thickness ?? []
	const radius = swatch?.size ?? swatchSize ?? 5
	// Size on this variable sizes the points (an area chart's): each swatch's
	// point at its level's size, through the scale the points draw with.
	const sizeScale = section.pointSizes ? scales.area : null
	const radiusOf = (raw: unknown): number => {
		if (!sizeScale) return radius
		const r = applyAreaScale(sizeScale.scale, raw, sizeScale.field.type)
		return r !== null && Number.isFinite(r) ? r : radius
	}
	// Shape on this variable shapes them: each point in its level's glyph,
	// through the resolver the points draw with.
	const shapeOf = section.pointShapes
		? (raw: unknown) => pointStyleResolver(configs, scales).shapeIndex({ [section.highlightField]: raw })
		: null
	const glyphOf = (idx: number) => resolveGlyph(idx, configs.shape?.customGlyphs)
	// The Violin / box fill's pattern varying by this variable: each body
	// tiled as the bodies are (`overlayPatternDef`'s scales and resolver).
	const idBase = `legend-part-${useId().replace(/:/g, "")}`
	const bodyScales = section.members.some((m) => m.family === "violinFill" && m.kind === "pattern")
		? bodyPatternScales(scales, configs)
		: null
	let tiles = 0
	const specOf = (key: string, raw: unknown): PartSwatchSpec => {
		const row = { [section.highlightField]: raw }
		const spec = partSwatchSpec({
			families: families.filter((f) => f !== "dataLabels"),
			paintOf: painter.paintOf,
			row,
			configs,
			ctx,
			radius: radiusOf(raw),
			...(shapeOf ? { glyphIdx: shapeOf(raw) } : {}),
			widthOf: (stroke) => widths.find((f) => f.stroke === stroke)?.widths[key] ?? null,
			labelColor: labelColorOf(raw),
		})
		if (bodyScales && spec.body) {
			const p = painter.paintOf("violinFill", row)
			const def = resolveViolinPatternDef(
				{ patternValue: raw, fill: p.color, preModulationHue: p.base, satUnit: p.sat, briUnit: p.bri },
				bodyScales,
				configs,
				configs.pattern?.backgroundColor ?? null
			)
			if (def) spec.body.pattern = { def, id: `${idBase}-${tiles++}` }
		}
		return spec
	}
	// The swatch as the user styles it: reshaped to the picked form, and
	// outlined where the parts draw no stroke of their own.
	// The chart's Line with points drawn on it starts as the line with its
	// point (lib/legendSwatch's `natural`, a glyph): the point under the
	// line, in the marks' fill and ring — a shape picked keeps the line
	// through it.
	const ringWidth = configs.shape?.outlineWidth ?? DEFAULT_SHAPE_CONFIG.outlineWidth
	const withPoint = (spec: PartSwatchSpec): PartSwatchSpec =>
		swatch && typeof swatch.natural === "number" && !spec.glyph && !spec.body && (spec.lines?.length ?? 0) > 0
			? {
					...spec,
					glyph: {
						idx: swatch.natural,
						glyph: glyphOf(swatch.natural),
						r: spec.size ?? radius,
						fill: ctx.paint.fill,
						fillOpacity: 1,
						...(ringWidth > 0 ? { stroke: ctx.paint.outline, strokeWidth: ringWidth } : {}),
					},
				}
			: spec
	const styled = (spec: PartSwatchSpec): PartSwatchSpec =>
		swatch
			? withSwatchOutline(
					swatch.form === swatch.natural
						? withPoint(spec)
						: reshapeMarkSwatch(withPoint(spec), swatch.form, glyphOf),
					swatch.outline
				)
			: spec
	// The color a ramp bar draws a value in: the lone member's.
	const rampColor = (raw: unknown): string => {
		const spec = specOf(String(raw), raw)
		const solid =
			spec.text?.color ??
			spec.body?.fill ??
			spec.glyph?.fill ??
			spec.lines?.[0]?.stroke ??
			spec.tick?.stroke ??
			spec.glyph?.stroke ??
			spec.body?.stroke ??
			ctx.neutral
		const opacity = spec.body?.fillOpacity ?? spec.lines?.[0]?.opacity ?? spec.tick?.opacity ?? 1
		const c = d3Rgb(solid)
		return Number.isNaN(c.r) || opacity >= 1 ? solid : `rgba(${c.r}, ${c.g}, ${c.b}, ${opacity})`
	}
	if (continuous) {
		const breaks = resolveLegendBreaks(section.values, section.type, undefined, 5, 2)
		const lo = breaks[0]
		const hi = breaks.at(-1)
		if (lo === undefined || hi === undefined) return null
		const fmt = buildLegendFormatter("", defaultLegendFormatter(breaks, section.type as FieldType), {
			values: breaks,
			type: section.type,
		})
		const lone = section.members.length === 1 ? section.members[0] : undefined
		const bar =
			lone !== undefined &&
			(lone.kind === "color" ? gradientLegendStyle === "bar" : rampStyle === "bar")
		if (bar)
			return (
				<GradientBarRamp
					stops={breaks.map((b, i) => ({ t: (b - lo) / (hi - lo || 1), color: rampColor(b), label: fmt(b), key: i }))}
					cssStops={Array.from({ length: 32 }, (_, i) => ({ t: i / 31, color: rampColor(lo + ((hi - lo) * i) / 31) }))}
					orientation={orientation}
					barStyle={gradientBarStyle}
				/>
			)
		const entries: Entry[] = breaks.map((b) => ({ key: String(b), label: fmt(b), spec: styled(specOf(String(b), b)) }))
		return renderEntries(entries, orientation, entryColumns, undefined)
	}
	const ordered =
		section.highlightField === INTERVAL_ENDS_KEY
			? uniqueValues(section.values, { type: "categorical" })
			: orderCategories(uniqueValues(section.values, { type: section.type }), section.type, pinnedOrder)
	const list = reverseCategorical ? [...ordered].reverse() : ordered
	const entries: Entry[] = list.map((v) => ({ key: v, label: v, spec: styled(specOf(v, v)) }))
	return renderEntries(entries, orientation, entryColumns, highlightField)
}

const renderEntries = (
	entries: Entry[],
	orientation: "vertical" | "horizontal",
	entryColumns: number | undefined,
	highlightField: string | undefined
) => {
	if (orientation === "horizontal")
		return (
			<div className="flex flex-row flex-nowrap items-center gap-3">
				{entries.map((e) => (
					<EntryHoverWrap key={e.key} field={highlightField} value={e.key}>
						<div className="vc-legend-hentry flex flex-shrink-0 items-center gap-1.5">
							<SwatchCell>
								<PartSwatch spec={e.spec} />
							</SwatchCell>
							<span className="vc-legend-label whitespace-nowrap" data-legend-label={e.label}>
								{e.label}
							</span>
						</div>
					</EntryHoverWrap>
				))}
			</div>
		)
	// Swatches differ in size (a thick stroke): one column, the widest, so
	// the labels line up.
	const sizes = entries.map((e) => partSwatchSize(e.spec).w)
	const col = new Set(sizes).size > 1 ? (max(sizes) ?? null) : null
	return renderEntryList(
		entries.map((e) => (
			<EntryHoverWrap key={e.key} field={highlightField} value={e.key}>
				<div className="flex items-center gap-2" data-part-entry={e.key}>
					<SwatchCell minWidth={col}>
						<PartSwatch spec={e.spec} />
					</SwatchCell>
					<span className="min-w-0 truncate" data-legend-label={e.label}>
						{e.label}
					</span>
				</div>
			</EntryHoverWrap>
		)),
		entryColumns
	)
}

/** What a combined section's swatches draw through them for one level
 *  (`CombinedSection.parts`): the Line's color and opacity across it, the
 *  marks' Outline's around it, and — on a Shape section — the points' own
 *  fill in its glyph. */
export type PartLooks = {
	line?: { stroke: string; opacity: number }
	/** `edge`: an area chart's Line, the swatch's border (`width`: the
	 *  line's own thickness). */
	outline?: { stroke: string; width?: number; edge?: boolean }
	point?: { fill: string; opacity: number }
}

/** The parts drawn through a combined section's swatches, resolved through
 *  the same paint the layers draw with — handed to `render` for
 *  `CombinedGroupLegend`. */
export const WithPartLooks = ({
	section,
	configs,
	ctx,
	render,
}: {
	section: CombinedSection
	configs: ChannelConfigs
	ctx: PartSwatchContext
	render: (lookFor: (value: string) => PartLooks) => React.ReactNode
}) => {
	const parts: readonly PartLegendMember[] = section.parts ?? []
	const painter = usePartPainter({
		configs,
		field: section.highlightField ?? section.field,
		ctx,
		areaLine: parts.some((m) => m.areaLine),
	})
	// An area chart's Line is its layers' edge: it borders the area's
	// swatch (whatever shape the section draws), not a line across it.
	const areaEdge = parts.some((m) => m.family === "line" && m.areaLine)
	const line = !areaEdge && parts.some((m) => m.family === "line")
	const outline = parts.some((m) => m.family === "ownOutline")
	const point = parts.find((m) => POINTS_ON_LINE.has(m.family))?.family ?? null
	const key = section.highlightField ?? section.field
	return (
		<>
			{render((value) => {
				const row = { [key]: value }
				const out: PartLooks = {}
				if (line) {
					const p = painter.paintOf("line", row)
					out.line = { stroke: p.color, opacity: p.opacity }
				}
				if (outline) {
					const p = painter.paintOf("ownOutline", row)
					out.outline = { stroke: withAlpha(p.color, p.opacity) }
				}
				if (areaEdge) {
					const p = painter.paintOf("line", row)
					out.outline = {
						stroke: withAlpha(p.color, p.opacity),
						width: partLineWidth("line", configs) ?? 1,
						edge: true,
					}
				}
				if (point) {
					const p = painter.paintOf(point, row)
					out.point = { fill: p.color, opacity: p.opacity }
				}
				return out
			})}
		</>
	)
}

/** A layered chart's legend (`CombinedSection.layer`): each level's edge and
 *  point as the layers draw them — the edge in the Line's color, opacity
 *  and dash (its thickness the swatch's Outline thickness, which starts at
 *  the Line's), the point in its fill and ring (the parts' own paint,
 *  through the same painter the part legends use), in its level's glyph
 *  (Shape on the variable, else the marks' own shape) and size (Size on the
 *  variable, else the marks' point size). A part on the variable switched
 *  off draws its default: the edge in the layer's color, the point in the
 *  Line's, the ring in the marks' outline color. Handed to `render` for
 *  `CombinedGroupLegend`. */
export const WithLayerLooks = ({
	section,
	configs,
	ctx,
	render,
}: {
	section: CombinedSection
	configs: ChannelConfigs
	ctx: PartSwatchContext
	render: (lookFor: (value: string) => LayerSwatchLook) => React.ReactNode
}) => {
	const field = section.highlightField ?? section.field
	const radar = section.layer?.marks === "radar"
	const painter = usePartPainter({ configs, field, ctx, areaLine: !radar })
	const scales = useAestheticScales()
	const encodings = useAtomValue(currentEncodingsAtom)
	const layer = section.layer
	if (!layer) return <>{render(() => ({ edge: null, point: null }))}</>
	const muted = (f: (typeof layer.muted)[number]) => layer.muted.includes(f)
	const line = resolveLineStyle({
		channelConfigs: configs,
		patternField: scales.pattern?.field.name ?? null,
		patternDomain: scales.pattern?.categories ?? [],
		hueField: scales.hue?.field.name ?? null,
		hueType: scales.hue?.field.type,
		themeInkFallback: scales.themeInkFallback,
	})
	const dashPatterns = configs.connection?.dashPatterns ?? {}
	const dashedByLevel = section.channels.includes("pattern")
	const lineWidth = partLineWidth("line", configs) ?? 1
	const hueAt = (v: string): string | null =>
		scales.hue && scales.hue.field.name === field ? applyHueScale(scales.hue.scale, v, scales.hue.field.type) : null
	const points = pointStyleResolver(configs, scales)
	const sizeScale = layer.size ? scales.area : null
	const pointR = configs.defaultRadius ?? DEFAULT_RADIUS
	const ringWidth = configs.shape?.outlineWidth ?? DEFAULT_SHAPE_CONFIG.outlineWidth
	const marksOutline = configs.shape?.outlineColor ?? DEFAULT_SHAPE_CONFIG.outlineColor
	return (
		<>
			{render((v) => {
				const row = { [field]: v }
				const linePaint = painter.paintOf("line", row)
				const edgeColor = muted("line") ? (hueAt(v) ?? linePaint.color) : linePaint.color
				// The Line edges the patch only where it differs by level.
				const edge = layer.edge
					? {
							stroke: edgeColor,
							width: lineWidth,
							dash: line.dashFor({ patternValue: dashedByLevel ? v : null, override: dashPatterns[v] })
								.dashArray,
							opacity: linePaint.opacity,
						}
					: null
				// A filled radar's patch is its Polygon fill: in its own colors
				// where they vary by this variable, else the section's color.
				const patch =
					radar && layer.decoded.includes("polygonFill") ? painter.paintOf("polygonFill", row).color : undefined
				if (!layer.points) return { edge, point: null, ...(patch ? { patch } : {}) }
				const glyph = resolveGlyph(
					layer.shape ? points.shapeIndex(row) : (configs.defaultShape ?? DEFAULT_SHAPE),
					configs.shape?.customGlyphs
				)
				const r = sizeScale ? applyAreaScale(sizeScale.scale, v, sizeScale.field.type) : null
				const radius = r !== null && Number.isFinite(r) ? r : pointR
				if (radar) {
					// The points are the marks: Color fills them (the section's
					// own color, on its variable), Outline color rings them.
					const ringPaint = painter.paintOf("ownOutline", row)
					const ringHidden = !layer.ring && encodings.outlineHue?.field === field
					return {
						edge,
						...(patch ? { patch } : {}),
						point: {
							glyph,
							r: radius,
							fill: hueAt(v) !== null ? null : ctx.paint.fill,
							fillOpacity: 1,
							stroke: ringWidth > 0 ? (ringHidden ? marksOutline : ringPaint.color) : null,
							strokeWidth: ringWidth,
							strokeOpacity: ringPaint.opacity,
						},
					}
				}
				const fillPaint = painter.paintOf("areaPointFill", row)
				const ringPaint = painter.paintOf("areaPointOutline", row)
				return {
					edge,
					point: {
						glyph,
						r: radius,
						fill: muted("areaPointFill") ? edgeColor : fillPaint.color,
						fillOpacity: fillPaint.opacity,
						stroke: ringWidth > 0 ? (muted("areaPointOutline") ? marksOutline : ringPaint.color) : null,
						strokeWidth: ringWidth,
						strokeOpacity: ringPaint.opacity,
					},
				}
			})}
		</>
	)
}
