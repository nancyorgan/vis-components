/** EACH PART'S LOOK AT A ROW, as the chart paints it: the swatch
 *  composition (`swatchSpec.ts`) asks what a part looks like for one level
 *  of a variable by handing in a stand-in data row — `{ [variable]: level }`
 *  — and reads each property through the resolvers the renderers call
 *  (`resolveGroupFill`, `resolveSlotColor`, `resolveConnectionStroke`,
 *  `markOutlineResolver`, `pointStyleResolver`, `resolveSlotOpacity`,
 *  `slotModulationUnitsResolver`, …). Nothing here re-decides a look: a
 *  rule the renderers change reaches the legend with them.
 *
 *  An empty row gives the look a part draws when nothing varies it: a
 *  slot's single color, the marks' default fill, the theme's line color.
 *
 *  Pure: no React, no DOM types (the scales bundle is a plain object). */

import type { AestheticScales } from "../../store/useAestheticScales"
import { INTERVAL_ENDS_KEY } from "../intervalEnds"
import { INTERVALS_KEY, intervalLevels, intervalStrokeWidth } from "../intervalsVariable"
import {
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_FILL,
	DEFAULT_OPACITY,
	DEFAULT_DENSITY_CURVE_WIDTH,
	DEFAULT_SHAPE_CONFIG,
	type ChannelConfigs,
	type ColorSlotKey,
	type ModulationSlotKey,
	type OpacitySlotKey,
} from "../channelConfig"
import { resolveConnectionStroke } from "../connectionStroke"
import { resolveConnectionThickness } from "../connectionThickness"
import { resolveIntervalLineWidth, type IntervalPlan, type IntervalThicknessTheme } from "../intervals"
import { intervalLineDashResolver, intervalLineGapResolver } from "../intervalLineDash"
import { intervalLineWidthResolver, resolveIntervalLineCap } from "../intervalLineStyle"
import { connectionStrokeLinecap } from "../lineEndTicks"
import { resolveLineStyle } from "../lineStyle"
import { segmentDashArray } from "../segmentPattern"
import { applyHueScale } from "../scales"
import { resolveSegmentThickness, segmentStrokeLinecap } from "../segmentStroke"
import { markOutlineResolver } from "../markOutline"
import { OPACITY_SLOT_DEFS } from "../opacitySlots"
import type { PatternDefSpec } from "../patternDefs"
import { resolvePatternForMark } from "../patterns"
import { pointStyleResolver } from "../pointStyle"
import {
	pairedPatternInk,
	resolveAreaPointPatternDef,
	resolveIntervalPatternDef,
	resolvePolygonPatternDef,
	resolveViolinPatternDef,
	resolveGroupFill,
	resolveSlotColor,
	resolveSlotOpacity,
	slotModulationUnitsResolver,
} from "../resolveLayerColor"
import { modulateColor } from "../scales"
import type { DrawnModel, DrawnProperty } from "./drawnModel"
import type { ModelPart } from "./partTags"
import type { Property, VariableRef } from "./sources"

export type Row = Record<string, unknown>

export type LookContext = {
	model: DrawnModel
	/** RENDER configs (every Auto default filled in). */
	configs: ChannelConfigs
	scales: AestheticScales
	/** An untouched color slot's theme color (`stem`, `rug`, …). */
	slotTheme: (key: ColorSlotKey) => string
	/** The theme's line color: an untouched line chart's line. */
	lineColor: string
	/** A combo's points' fill, as the combo draws it
	 *  (`comboPointFillResolver`: the Point fill slot, else its line's color
	 *  chain). Absent on other charts. */
	comboPointFill?: (row: Row) => string
	/** The data labels' text color, as the labels draw it (their Color
	 *  through its palette, its per-level picks on top). */
	labelColor?: (row: Row) => string
	/** The intervals as they draw (their Interval line's cap, each
	 *  interval's role and width), and the theme's thickness defaults;
	 *  absent = no intervals. */
	intervals?: { plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles">; theme: IntervalThicknessTheme | null } | null
	/** A hierarchy's derived variable's levels (its top-level groups or its
	 *  depths), in the order its marks index them (`hierarchyLevels`): a
	 *  Pattern by one tiles each level by its place there. */
	derivedLevels?: (source: "rootGroup" | "depth") => readonly string[]
}

/** Where a derived variable's level rides in a stand-in row (in memory
 *  only, never stored): what reads it needs no scale keyed by it. */
const derivedLevelKey = (source: string): string => `\u0000derived:${source}`

export type Looks = {
	/** A part's paint: the fill of a patch, a glyph or the label text; the
	 *  stroke of a line, an outline or a tick. Shaded by its Saturation and
	 *  Brightness. `own`: a swatch color the user set, shaded the same. */
	color: (part: ModelPart, rows: PropertyRows, neutral: string, own?: string) => string
	opacity: (part: ModelPart, row: Row) => number
	/** A point's glyph (an index into the shape palette). */
	glyph: (row: Row) => number
	/** A point's radius where Size varies it; null = the swatch's size. */
	radius: (row: Row) => number | null
	/** A stroke's width; null = the part's usual width. */
	width: (part: ModelPart, row: Row) => number | null
	/** A line's dash; null = solid. */
	dash: (part: ModelPart, row: Row) => string | null
	/** A line's ends, as the chart's strokes of that part end. */
	cap: (part: ModelPart) => "round" | "butt"
	/** "Fill dash gaps": the color a dashed line's gaps show at this row,
	 *  paired with `lineColor` (the line's color before shading); null = the
	 *  gaps stay empty. */
	dashGap: (part: ModelPart, row: Row, lineColor: string) => string | null
	/** A fill's pattern tile over `bg`, its ink paired with `inkKey` (the
	 *  fill's color before Saturation / Brightness shade it), as the marks
	 *  pair theirs (`pairedPatternInk`); null = none. */
	pattern: (part: ModelPart, row: Row, bg: string, inkKey: string) => PatternDefSpec | null
	/** A segment's length (px) where Length varies it. */
	length: (row: Row) => number | null
	/** A segment's angle (radians) where Angle varies it. */
	angle: (row: Row) => number | null
}

/** The row each color property reads (null = the property shows a variable
 *  this swatch doesn't decode: neutral, unshaded). */
export type PropertyRows = { color: Row | null; saturation: Row | null; brightness: Row | null }

/** Opacity slots the chart multiplies into the part they follow, rather
 *  than replacing it: a radar polygon's fill. */
const OPACITY_MULTIPLIES: ReadonlySet<OpacitySlotKey> = new Set(["polygonFill"])

/** The stand-in row for one level of a variable. */
export const levelRow = (variable: VariableRef, level: unknown, scales: AestheticScales): Row => {
	if (variable.kind === "field") return { [variable.name]: level }
	// The intervals' variables: the key their marks' stand-in rows carry
	// (`intervalRow`, `intervalEndRow`).
	if (variable.source === "intervals") return { [INTERVALS_KEY]: level }
	if (variable.source === "intervalEnds") return { [INTERVAL_ENDS_KEY]: level }
	// A derived variable: the scale that colors by it reads its own key,
	// and the level rides under the variable's own key for what reads it
	// with no scale (a hierarchy's Pattern by its top-level group).
	const derivedKey = scales.hue?.field.name
	return { ...(derivedKey ? { [derivedKey]: level } : {}), [derivedLevelKey(variable.source)]: level }
}

export const makeLooks = (ctx: LookContext): Looks => {
	const { model, configs, scales } = ctx
	const propOf = (part: ModelPart, property: Property): DrawnProperty | undefined =>
		model.elements.find((e) => e.part === part)?.properties.find((p) => p.property === property)
	const pointStyle = pointStyleResolver(configs, scales)
	const outline = markOutlineResolver(configs, scales)
	const defaultFill = configs.defaultFill ?? DEFAULT_FILL
	const hueField = scales.hue?.field.name ?? null
	const seriesField = model.series?.kind === "field" ? model.series.name : hueField
	const hueOrder = scales.hue?.scale.kind === "categorical" ? scales.hue.scale.scale.domain().map(String) : []
	const patternField = scales.pattern?.field.name ?? null
	// A line's and a segment's dash gaps, as the line renderers fill them
	// (`resolveLineStyle`, the segment marks' `resolveDashGapFill`).
	const lineStyle = resolveLineStyle({
		channelConfigs: configs,
		patternField,
		patternDomain: scales.pattern?.categories ?? [],
		hueField,
		hueType: scales.hue?.field.type,
		themeInkFallback: scales.themeInkFallback,
	})
	const lineGapFill = lineStyle.gapFill
	// The Interval line's dash and its gaps, as the interval layer draws them.
	const intervalDash = intervalLineDashResolver(configs.pattern, patternField)
	const intervalGap = intervalLineGapResolver({
		channelConfigs: configs,
		hueField,
		hueType: scales.hue?.field.type,
		hueColorOf: (row) => (scales.hue ? (applyHueScale(scales.hue.scale, row[scales.hue.field.name], scales.hue.field.type) ?? null) : null),
		patternField,
		themeInkFallback: scales.themeInkFallback,
	})

	/** The marks' own fill: Color's rules and scale, else the default fill. */
	const hueFill = (row: Row | null): string =>
		row ? resolveGroupFill({ hue: hueField ? (row[hueField] as string | number | null | undefined) : undefined }, defaultFill, scales, configs, [row]).fill : defaultFill

	/** A color, by where its dropdown reads it. */
	const baseColor = (part: ModelPart, row: Row, seen: Set<ModelPart>): string => {
		if (seen.has(part)) return defaultFill
		seen.add(part)
		// A point's ring, as the points draw it (`pointStyleResolver`): the
		// Outline variable's color, a Shape category's own, or a contrast
		// where it would vanish into the point's fill.
		// The renderers resolve it against the marks' own fill (Color's).
		if (part === "pointOutline") return pointStyle.colors(row, hueFill(row)).stroke
		if (part === "pointFill" && ctx.comboPointFill && propOf(part, "color")?.target === "comboPointFill")
			return ctx.comboPointFill(row)
		const p = propOf(part, "color")
		// A part with no color of its own here: the marks' own fill (Color's).
		if (!p) return hueFill(row)
		if (p.varyBy === "hue") return hueFill(row)
		if (part === "label") return ctx.labelColor?.(row) ?? hueFill(row)
		if (p.varyBy === "outlineHue") return outline(row).stroke
		const follow = p.source.kind === "follows" ? p.source.part : null
		if (p.target === "line") {
			const c = { ...DEFAULT_CONNECTION_CONFIG, ...configs.connection }
			const groupKey = seriesField && row[seriesField] != null ? String(row[seriesField]) : null
			return resolveConnectionStroke({
				groupKey,
				lineColors: c.lineColors ?? {},
				linePalette: c.linePalette ?? null,
				paletteIdx: groupKey ? Math.max(0, hueOrder.indexOf(groupKey)) : 0,
				strokeColor: c.strokeColor ?? null,
				fallback: follow ? baseColor(follow, row, seen) : ctx.lineColor,
				lineSlotCfg: configs.colorSlots?.line,
				lineSlot: scales.colorSlots.line,
				slotRow: row,
			})
		}
		if (p.target) {
			const key = p.target as ColorSlotKey
			const fallback = follow ? baseColor(follow, row, seen) : ctx.slotTheme(key)
			return resolveSlotColor(scales.colorSlots[key] ?? null, configs.colorSlots?.[key], row, fallback)
		}
		if (follow) return baseColor(follow, row, seen)
		return hueFill(row)
	}

	/** A part's Saturation / Brightness unit at a row (null = unshaded). */
	const shade = (
		part: ModelPart,
		property: "saturation" | "brightness",
		row: Row | null,
		seen = new Set<ModelPart>()
	): number | null => {
		if (!row || seen.has(part)) return null
		seen.add(part)
		const p = propOf(part, property)
		if (!p) return null
		if (p.target) {
			const units = slotModulationUnitsResolver(p.target as ModulationSlotKey, configs, scales)
			const u = units?.(row)
			if (u) return property === "saturation" ? u.sat : u.bri
			// Untouched: the shading of the part it follows.
			return p.source.kind === "follows" ? shade(p.source.part, property, row, seen) : null
		}
		if (p.source.kind === "follows") return shade(p.source.part, property, row, seen)
		// The shelf's own channel, on the marks' fill.
		const s = scales[property]
		if (!s) return null
		const v = row[s.field.name]
		return v === undefined ? null : (s.scale(v as never) ?? null)
	}

	const opacity = (part: ModelPart, row: Row, seen = new Set<ModelPart>()): number => {
		if (seen.has(part)) return 1
		seen.add(part)
		const p = propOf(part, "opacity")
		if (!p) {
			// A part with an opacity slot but no row of its own here (a flow's
			// ribbons): the slot's level.
			const def = OPACITY_SLOT_DEFS[part as OpacitySlotKey]
			return def ? (configs.opacitySlots?.[part as OpacitySlotKey]?.level ?? def.defaultLevel) : 1
		}
		if (p.varyBy === "opacity") {
			const s = scales.opacity
			const v = s ? row[s.field.name] : undefined
			return (v !== undefined && s ? s.scale(v as never) : null) ?? configs.defaultOpacity ?? DEFAULT_OPACITY
		}
		const follow = p.source.kind === "follows" ? p.source.part : null
		if (p.target) {
			const key = p.target as OpacitySlotKey
			const slotCfg = configs.opacitySlots?.[key]
			const own = () =>
				resolveSlotOpacity(scales.opacitySlots[key] ?? null, slotCfg, row, OPACITY_SLOT_DEFS[key]?.defaultLevel ?? 1)
			// A radar polygon's fill is a multiplier on its series' own opacity
			// (RadarPlot: the series' opacity × the Polygon fill opacity), so an
			// Opacity on the points fades the polygons too.
			if (follow && OPACITY_MULTIPLIES.has(key)) return own() * opacity(follow, row, seen)
			if (!slotCfg && follow) return opacity(follow, row, seen)
			return own()
		}
		if (follow) return opacity(follow, row, seen)
		return 1
	}

	return {
		color: (part, rows, neutral, own) => {
			const base = own ?? (rows.color ? baseColor(part, rows.color, new Set()) : neutral)
			const sat = shade(part, "saturation", rows.saturation)
			const bri = shade(part, "brightness", rows.brightness)
			return sat === null && bri === null ? base : modulateColor(base, sat, bri)
		},
		opacity: (part, row) => opacity(part, row),
		glyph: (row) => pointStyle.shapeIndex(row),
		radius: (row) => {
			const a = scales.area
			if (!a) return null
			const v = row[a.field.name]
			if (v === undefined) return null
			return a.scale.kind === "numeric" ? a.scale.scale(Number(v)) : a.scale.radiusFor(v)
		},
		width: (part, row) => {
			switch (part) {
				case "line": {
					const c = { ...DEFAULT_CONNECTION_CONFIG, ...configs.connection }
					const groupKey = seriesField && row[seriesField] != null ? String(row[seriesField]) : null
					return resolveConnectionThickness({
						groupKey,
						thickness: c.thickness,
						byValue: c.thicknessByValue,
						field: c.thicknessField ?? null,
						row,
						numeric: scales.thickness?.line,
					})
				}
				case "markOutline":
				case "pointOutline":
					// A level's 0 is a width (no outline), not "unset".
					return outline(row).strokeWidth
				// The violin / box overlay's strokes and the density curve, at
				// the widths the chart draws them (`distributions`, the density
				// layer) — the legend's swatch strokes them the same.
				case "violinOutline":
					return configs.shape?.distributionOutlineWidth ?? DEFAULT_SHAPE_CONFIG.distributionOutlineWidth ?? 1
				case "densityOutline":
					return configs.shape?.densityCurveOutlineWidth ?? DEFAULT_DENSITY_CURVE_WIDTH
				// A segment's stroke, as the segment marks draw it.
				case "segment":
					return resolveSegmentThickness(configs.length, row, scales.thickness?.segment)
				// The Interval line: its variable's level, or — varying by the
				// Intervals — the interval's own (a thick error bar's 2.5 ×
				// included), as the interval layer strokes it.
				case "intervalLine": {
					const iv = ctx.intervals
					if (!iv) return null
					const key = row[INTERVALS_KEY]
					if (key !== undefined && configs.shape?.intervalLineWidthMeasureSource === "intervals") {
						const level = intervalLevels(iv.plan).find((l) => l.key === String(key))
						if (level)
							return intervalStrokeWidth({
								shape: configs.shape,
								drawAs: iv.plan.drawAs,
								byIntervals: true,
								rowWidth: resolveIntervalLineWidth(configs.shape, iv.plan.drawAs, iv.theme),
								slot: level.slot,
								role: level.role,
								theme: iv.theme,
							})
					}
					return intervalLineWidthResolver(configs.shape, iv.plan.drawAs, iv.theme)(row)
				}
				default:
					return null
			}
		},
		dash: (part, row) => {
			if (part === "intervalLine") return intervalDash(row) ?? null
			if (part !== "line" && part !== "segment") return null
			// As the chart draws it: the line's and the segments' own resolvers,
			// which read the Pattern menu's LINE picks (`dashOverrides`), not
			// its fill picks (a bus line dashed on the chart drew solid here).
			const pat = scales.pattern
			const v = pat ? row[pat.field.name] : undefined
			const patternValue = v === undefined || v === null ? null : String(v)
			if (part === "segment")
				return segmentDashArray({
					patternValue,
					domain: pat?.categories ?? [],
					patternCfg: configs.pattern,
					connectionCfg: configs.connection,
				})
			const c = { ...DEFAULT_CONNECTION_CONFIG, ...configs.connection }
			const groupKey = seriesField && row[seriesField] != null ? String(row[seriesField]) : null
			const override = groupKey ? c.dashPatterns?.[groupKey] : undefined
			return lineStyle.dashFor({ patternValue, override }).dashArray
		},
		cap: (part) => {
			if (part === "line") return connectionStrokeLinecap(configs.connection?.lineCap)
			if (part === "segment") return segmentStrokeLinecap(configs.length)
			if (part === "intervalLine") return resolveIntervalLineCap(configs.interval, ctx.intervals?.plan.drawAs) ?? "butt"
			return "round"
		},
		dashGap: (part, row, lineColor) => {
			if (part === "intervalLine") return intervalGap?.(row, lineColor) ?? null
			if (part !== "line" && part !== "segment") return null
			if (!lineGapFill) return null
			const hueValue = hueField ? row[hueField] : undefined
			const patValue = patternField ? row[patternField] : undefined
			return lineStyle.gapColor({
				overrideKeys: [hueValue === undefined || hueValue === null ? null : String(hueValue)],
				patternValue: patValue === undefined || patValue === null ? null : String(patValue),
				hueColor: scales.hue ? (applyHueScale(scales.hue.scale, hueValue, scales.hue.field.type) ?? null) : null,
				lineColor,
			})
		},
		length: (row) => {
			const l = scales.length
			const v = l ? row[l.field.name] : undefined
			return l && v !== undefined ? l.scale(v) : null
		},
		angle: (row) => {
			const a = scales.angle
			const v = a ? row[a.field.name] : undefined
			return a && v !== undefined ? a.scale(v) : null
		},
		pattern: (part, row, bg, inkKey) => {
			// A violin's or an interval's body has a pattern "Vary by" of its
			// own (absent = the Pattern variable's, null = none), tiled as its
			// layer tiles it (`resolveViolinPatternDef`,
			// `resolveIntervalPatternDef`).
			if (part === "violinFill" || part === "intervalFill") {
				const varyBy = part === "violinFill" ? configs.pattern?.violinField : configs.pattern?.intervalField
				const own = part === "violinFill" ? scales.violinPattern : scales.intervalPattern
				const bodyScales: AestheticScales =
					varyBy === undefined ? scales : { ...scales, pattern: varyBy === null ? null : (own ?? null) }
				const field = bodyScales.pattern?.field.name ?? null
				const item = { patternValue: field ? row[field] : undefined, fill: bg, preModulationHue: inkKey }
				const bgOverride = configs.pattern?.backgroundColor ?? null
				return part === "violinFill"
					? resolveViolinPatternDef(item, bodyScales, configs, bgOverride)
					: resolveIntervalPatternDef(item, bodyScales, configs, bgOverride)
			}
			// A radar's polygon and an area's points have picks of their own
			// (`polygonOverrides`, `areaPointOverrides`), tiled as their layers
			// tile them (`resolvePolygonPatternDef`, `resolveAreaPointPatternDef`).
			const fillTarget = propOf(part, "pattern")?.target
			if (scales.pattern && (fillTarget === "polygonFill" || fillTarget === "areaPointFill")) {
				const item = { patternValue: row[scales.pattern.field.name], fill: bg, preModulationHue: inkKey }
				const resolve = fillTarget === "polygonFill" ? resolvePolygonPatternDef : resolveAreaPointPatternDef
				return resolve(item, scales, configs, configs.pattern?.backgroundColor ?? null)
			}
			const pat = scales.pattern
			if (!pat) {
				// A hierarchy's Pattern by a derived variable (its top-level group
				// or depth): the level tiled by its place in that variable's
				// levels, as the chart tiles its marks (`useHierarchyScaffold`'s
				// `resolveNodePattern`).
				const resolved = propOf(part, "pattern")?.resolved
				const source = resolved?.kind === "variable" && resolved.variable.kind === "derived" ? resolved.variable.source : null
				if ((source !== "rootGroup" && source !== "depth") || !ctx.derivedLevels) return null
				const level = row[derivedLevelKey(source)]
				if (level === undefined || level === null) return null
				const idx = ctx.derivedLevels(source).indexOf(String(level))
				if (idx === -1) return null
				return resolvePatternForMark(String(level), idx, bg, configs.pattern, pairedPatternInk(inkKey, scales, configs))
			}
			const v = row[pat.field.name]
			if (v === undefined) return null
			const category = String(v)
			const idx = pat.categories.indexOf(category)
			return resolvePatternForMark(
				category,
				Math.max(0, idx),
				bg,
				configs.pattern,
				pairedPatternInk(inkKey, scales, configs)
			)
		},
	}
}

/** Whether a part paints a stroke (its color is a stroke's). */
export const STROKE_PARTS: ReadonlySet<ModelPart> = new Set([
	"markOutline",
	"pointOutline",
	"line",
	"stem",
	"intervalLine",
	"regressionLine",
	"violinOutline",
	"densityOutline",
	"rug",
	"segment",
])

