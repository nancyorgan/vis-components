import { useId } from "react"
import { max } from "d3-array"
import { color as parseColor, rgb as d3Rgb } from "d3-color"
import { useAtomValue } from "jotai"

import {
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_REGRESSION_CONFIG,
	type ChannelConfigs,
	type ColorSlotKey,
	type ModulationSlotKey,
	type OpacitySlotKey,
} from "../../../lib/channelConfig"
import { COLOR_SLOT_DEFS, legacySlotColor } from "../../../lib/colorSlots"
import { GlyphMark, resolveGlyph, stripNudge } from "../../../lib/customGlyphs"
import { dashArrayFor, sanitizeCustomDasharray } from "../../../lib/dashPatterns"
import { intervalEndLevels, INTERVAL_ENDS_KEY } from "../../../lib/intervalEnds"
import { intervalEndView } from "../../../lib/intervalEndScales"
import type { GradientBarStyle } from "../../../lib/labelsConfig"
import { buildLegendFormatter, defaultLegendFormatter, resolveLegendBreaks } from "../../../lib/legendBreaks"
import { orderCategories, type CombinedSection, type PartSection, type ThicknessFold } from "../../../lib/legendSections"
import { OPACITY_SLOT_DEFS } from "../../../lib/opacitySlots"
import {
	PART_FAMILY_SLOTS,
	PART_SWATCH_FORM,
	partMemberResolver,
	type PartFamily,
	type PartLegendMember,
} from "../../../lib/partLegend"
import { PatternTile, type PatternDefSpec } from "../../../lib/patternDefs"
import {
	resolveSlotColor,
	resolveSlotOpacity,
	resolveViolinPatternDef,
	slotModulationUnitsResolver,
} from "../../../lib/resolveLayerColor"
import { applyHueScale, modulateColor } from "../../../lib/scales"
import { LEGEND_STROKE_MAX, legendStrokeScale, type ThicknessSwatchPaint } from "../../../lib/thicknessLegend"
import type { Encodings, FieldType } from "../../../lib/types"
import { uniqueValues } from "../../../lib/uniqueFieldValues"
import { currentEncodingsAtom } from "../../../store/atoms"
import { renderDataLabelsConfigAtom } from "../../../store/renderConfigs"
import { useAestheticScales, type AestheticScales } from "../../../store/useAestheticScales"
import { useCurrentTheme } from "../../../store/useCurrentTheme"
import { useIntervalPlan } from "../../../store/useIntervalPlan"
import { bodyPatternScales } from "../scatter/distributions"
import { EntryHoverWrap, GradientBarRamp, renderEntryList, SwatchCell } from "./swatches"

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

/** The forms a swatch draws as a stroke. */
const STROKE_FORMS: ReadonlySet<string> = new Set(["line", "tick", "bodyOutline", "pointOutline", "markOutline"])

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
 *  Color's, a different one) it draws in the neutral colors, as the
 *  thickness legend's do — a fill in the legend's swatch color, a stroke (a
 *  line, a tick, an outline) in its text color, which reads however thin:
 *  a color there would claim a meaning it doesn't have. */
export const partPainter = (args: {
	configs: ChannelConfigs
	scales: AestheticScales
	encodings: Pick<Encodings, "hue" | "outlineHue" | "opacity" | "area" | "shape" | "saturation" | "brightness">
	/** The section's variable (its hover key: a name, or Interval ends'). */
	field: string
	/** The legend's swatch color (the Length · Angle · Size swatch color),
	 *  for a fill; a stroke takes `paint.neutralStroke`. */
	neutral: string
	/** The marks' outline color while it is one color, and the neutral
	 *  stroke color (`thicknessSwatchPaint`). */
	paint: ThicknessSwatchPaint
	themeColorOf: (key: ColorSlotKey) => string
	/** Interval ends' levels and the plan, for an Outline varying by them. */
	interval: Parameters<typeof intervalEndView>[0]["plan"]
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
	const colorAtHue = (row: Record<string, unknown>): string | null =>
		hueField === field && scales.hue
			? applyHueScale(scales.hue.scale, row[hueField], scales.hue.field.type)
			: null
	const slotColor = (key: ColorSlotKey, row: Record<string, unknown>, neutral: string): string => {
		const slot = configs.colorSlots?.[key]
		if (slot) {
			const varies = !!slot.field || !!slot.measureSource
			if (!varies && (slot.colorRules?.length ?? 0) === 0) return slot.singleColor
			if (!varies || slot.field === field)
				return resolveSlotColor(scales.colorSlots[key], slot, row, slot.singleColor)
			return neutral
		}
		// Untouched: one color, or — a part following its series / group /
		// line — Color's, which the swatch can show only on Color's variable.
		const def = COLOR_SLOT_DEFS[key]
		if ((def.inherit || key === "line") && hueField) return colorAtHue(row) ?? neutral
		return legacySlotColor(key, configs) ?? themeColorOf(key)
	}
	const outlineColor = (row: Record<string, unknown>, neutral: string): string => {
		const outlineField = encodings.outlineHue?.field ?? null
		if (outlineField && outlineField === field && scales.outlineHue)
			return applyHueScale(scales.outlineHue.scale, row[outlineField], scales.outlineHue.field.type) ?? neutral
		const uniform = !outlineField && (configs.shape?.outlineColorRules?.length ?? 0) === 0
		return uniform ? paint.outline : neutral
	}
	const units = new Map<string, ReturnType<typeof slotModulationUnitsResolver>>()
	const unitsOf = (key: ModulationSlotKey) => {
		if (!units.has(key)) units.set(key, slotModulationUnitsResolver(key, configs, scales))
		return units.get(key) ?? null
	}
	return {
		paintOf: (family, row) => {
			const keys = PART_FAMILY_SLOTS[family]
			const neutralOf = STROKE_FORMS.has(PART_SWATCH_FORM[family]) ? paint.neutralStroke : neutral
			const base =
				family === "ownOutline" || family === "areaPointOutline"
					? outlineColor(row, neutralOf)
					: keys.color
						? slotColor(keys.color, row, neutralOf)
						: neutralOf
			const u = keys.modulation ? (unitsOf(keys.modulation)?.(row) ?? null) : null
			const sat = u?.sat ?? null
			const bri = u?.bri ?? null
			const color = sat === null && bri === null ? base : modulateColor(base, sat, bri)
			const opacity = keys.opacity
				? resolveSlotOpacity(
						scales.opacitySlots[keys.opacity],
						configs.opacitySlots?.[keys.opacity],
						row,
						OPACITY_SLOT_DEFS[keys.opacity as OpacitySlotKey]?.defaultLevel ?? 1
					)
				: 1
			return { color, base, sat, bri, opacity }
		},
	}
}

/** The width (px) and dash a line part draws at in a swatch while its
 *  thickness is one for every mark: the chart's own, capped like every
 *  thickness legend's swatch. */
const lineStroke = (family: PartFamily, configs: ChannelConfigs, paint: ThicknessSwatchPaint) => {
	const clamp = (w: number) => Math.min(LEGEND_STROKE_MAX, Math.max(1, w))
	const connection = configs.connection
	const thickness = connection?.thickness ?? DEFAULT_CONNECTION_CONFIG.thickness
	switch (family) {
		case "line":
			return { width: clamp(thickness), dash: paint.lineDash }
		case "stem":
			return { width: clamp(connection?.stemThickness ?? thickness), dash: null }
		case "regressionStroke": {
			const reg = { ...DEFAULT_REGRESSION_CONFIG, ...configs.x?.regression }
			return {
				width: clamp(reg.strokeWidth),
				dash: (reg.customDasharray ? sanitizeCustomDasharray(reg.customDasharray) : null) ?? dashArrayFor(reg.lineStyle),
			}
		}
		default:
			return { width: clamp(configs.shape?.densityCurveOutlineWidth ?? 2), dash: null }
	}
}

const SWATCH_W = 24
const SWATCH_H = 16

/** What one swatch draws, by layer (each optional). */
export type PartSwatchSpec = {
	/** A body (a polygon, a band, a violin / box, the density fill; bars'
	 *  rectangles under an Outline): fill and, for an outline part, stroke. */
	body?: {
		fill: string
		fillOpacity: number
		stroke?: string
		strokeWidth?: number
		/** A pattern tiled over the fill (the Violin / box fill's), and the
		 *  document-unique id its tile takes. */
		pattern?: { def: PatternDefSpec; id: string }
	}
	/** Lines across the swatch (the Line, a Stem, the Regression line, the
	 *  density curve's outline) — several stack. */
	lines?: Array<{ stroke: string; opacity: number; width: number; dash: string | null }>
	/** A rug's tick. */
	tick?: { stroke: string; opacity: number }
	/** A point glyph (its fill; an outline part's stroke). */
	glyph?: {
		idx: number
		glyph: ReturnType<typeof resolveGlyph>
		r: number
		fill: string
		fillOpacity: number
		stroke?: string
		strokeWidth?: number
	}
	/** The data labels' text color. */
	text?: { color: string }
}

/** The box a part swatch draws in: grown for a thick stroke or a big glyph. */
export const partSwatchSize = (spec: PartSwatchSpec): { w: number; h: number } => {
	const lineW = max(spec.lines ?? [], (l) => l.width) ?? 0
	const glyphD = spec.glyph ? Math.ceil(spec.glyph.r * 2 + (spec.glyph.strokeWidth ?? 1) + 2) : 0
	const bodyW = spec.body?.strokeWidth ?? 0
	const stack = (spec.lines?.length ?? 0) > 1 ? (spec.lines?.length ?? 0) * (lineW + 3) : lineW + 4
	return {
		w: Math.max(SWATCH_W, glyphD + 8, 18 + bodyW + 4),
		h: Math.max(SWATCH_H, glyphD, stack, 12 + bodyW + 2),
	}
}

/** One part section entry's swatch: a body, the lines across it, a tick, a
 *  glyph on top, or text — the part as it looks on the chart. */
export const PartSwatch = ({ spec }: { spec: PartSwatchSpec }) => {
	const { w, h } = partSwatchSize(spec)
	const cx = w / 2
	const cy = h / 2
	const lines = spec.lines ?? []
	const gap = lines.length > 1 ? h / (lines.length + 1) : 0
	const bodyStroke = spec.body?.stroke ? (spec.body.strokeWidth ?? 1) : 0
	return (
		<svg
			width={w}
			height={h}
			viewBox={`0 0 ${w} ${h}`}
			aria-hidden="true"
			className="flex-shrink-0"
			data-part-swatch=""
		>
			{spec.body?.pattern && (
				<defs>
					<PatternTile
						id={spec.body.pattern.id}
						paletteIdx={spec.body.pattern.def.paletteIdx}
						bgColor={spec.body.pattern.def.bgColor}
						inkColor={spec.body.pattern.def.inkColor}
						scale={spec.body.pattern.def.scale}
						rotation={spec.body.pattern.def.rotation}
					/>
				</defs>
			)}
			{spec.body && (
				<rect
					x={cx - 9 + bodyStroke / 2}
					y={cy - 6 + bodyStroke / 2}
					width={18 - bodyStroke}
					height={12 - bodyStroke}
					rx={1}
					fill={spec.body.pattern ? `url(#${spec.body.pattern.id})` : spec.body.fill}
					fillOpacity={spec.body.fillOpacity}
					stroke={spec.body.stroke ?? "none"}
					strokeWidth={spec.body.stroke ? bodyStroke : undefined}
				/>
			)}
			{spec.tick && (
				<line
					x1={cx}
					y1={2}
					x2={cx}
					y2={h - 2}
					stroke={spec.tick.stroke}
					strokeOpacity={spec.tick.opacity}
					strokeWidth={1.5}
				/>
			)}
			{lines.map((l, i) => (
				<line
					// eslint-disable-next-line react/no-array-index-key -- a fixed stack of strokes, never reordered
					key={i}
					x1={0}
					y1={lines.length > 1 ? gap * (i + 1) : cy}
					x2={w}
					y2={lines.length > 1 ? gap * (i + 1) : cy}
					stroke={l.stroke}
					strokeOpacity={l.opacity}
					strokeWidth={l.width}
					strokeDasharray={l.dash ?? undefined}
					strokeLinecap="butt"
				/>
			))}
			{spec.glyph && (
				<g transform={`translate(${cx}, ${cy})`}>
					<GlyphMark
						glyph={stripNudge(spec.glyph.glyph)}
						r={spec.glyph.r}
						fill={spec.glyph.fill}
						fillOpacity={spec.glyph.fillOpacity}
						stroke={spec.glyph.stroke ?? "none"}
						strokeWidth={spec.glyph.stroke ? (spec.glyph.strokeWidth ?? 1) : 0}
					/>
				</g>
			)}
			{spec.text && (
				<text
					x={cx}
					y={cy}
					textAnchor="middle"
					dominantBaseline="central"
					fill={spec.text.color}
					fontSize={12}
					fontWeight={700}
				>
					Aa
				</text>
			)}
		</svg>
	)
}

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
	radius: number
	/** Each folded thickness's width at the level, scaled (null = uniform). */
	widthOf: (stroke: ThicknessFold["stroke"]) => number | null
	labelColor: string | null
}): PartSwatchSpec => {
	const { families, paintOf, row, configs, ctx, radius, widthOf, labelColor } = args
	const spec: PartSwatchSpec = {}
	const has = (form: string) => families.some((f) => PART_SWATCH_FORM[f] === form)
	const first = (form: string) => families.find((f) => PART_SWATCH_FORM[f] === form)
	const glyphIdx = configs.defaultShape ?? 0
	const glyph = resolveGlyph(glyphIdx, configs.shape?.customGlyphs)
	const outlineWidth = widthOf("outline") ?? Math.min(LEGEND_STROKE_MAX, Math.max(1, configs.shape?.outlineWidth ?? 1))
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
						strokeWidth: Math.min(LEGEND_STROKE_MAX, Math.max(1, configs.shape?.distributionOutlineWidth ?? 1)),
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
const usePartPainter = (args: { configs: ChannelConfigs; field: string; ctx: PartSwatchContext }) => {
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
}: {
	section: PartSection
	/** RENDER configs, as the layers draw with. */
	configs: ChannelConfigs
	ctx: PartSwatchContext
	swatchSize?: number | null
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
	const painter = usePartPainter({ configs, field: section.highlightField, ctx })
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
	const widthScale = legendStrokeScale(widths.flatMap((f) => Object.values(f.widths)))
	const radius = swatchSize ?? 5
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
			radius,
			widthOf: (stroke) => {
				const w = widths.find((f) => f.stroke === stroke)?.widths[key]
				return w === undefined ? null : w * widthScale
			},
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
		const entries: Entry[] = breaks.map((b) => ({ key: String(b), label: fmt(b), spec: specOf(String(b), b) }))
		return renderEntries(entries, orientation, entryColumns, undefined)
	}
	const ordered =
		section.highlightField === INTERVAL_ENDS_KEY
			? uniqueValues(section.values, { type: "categorical" })
			: orderCategories(uniqueValues(section.values, { type: section.type }), section.type, pinnedOrder)
	const list = reverseCategorical ? [...ordered].reverse() : ordered
	const entries: Entry[] = list.map((v) => ({ key: v, label: v, spec: specOf(v, v) }))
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
 *  marks' Outline's around it. */
export type PartLooks = {
	line?: { stroke: string; opacity: number }
	outline?: { stroke: string }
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
	const painter = usePartPainter({ configs, field: section.highlightField ?? section.field, ctx })
	const parts: readonly PartLegendMember[] = section.parts ?? []
	const line = parts.some((m) => m.family === "line")
	const outline = parts.some((m) => m.family === "ownOutline")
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
				return out
			})}
		</>
	)
}
