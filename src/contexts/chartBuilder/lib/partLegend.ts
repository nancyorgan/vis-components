/** The legend a part's "Vary by" draws — "Encodings get legends".
 *
 * Every part the Color, Opacity, Saturation and Brightness menus style on its
 * own (`lib/partTargets`) can vary by a variable: the Line, a radar's Polygon
 * fill, the points on an area chart, a combo or a bubble map, Stems, the
 * Regression line and its Confidence interval, the Violin / box fill and
 * outline, the density curve's fill and outline, the Rug, and the marks' own
 * Outline (its opacity, saturation and brightness — its color is the Outline
 * color encoding, which has a legend of its own). So can the data labels'
 * text color. Each such "Vary by" decodes in the legend (`planLegendSections`):
 *  - **What counts** (`partLegendMembers`): an EXPLICIT pick only — the
 *    visual's STORED slot names a variable (or, for the marks' Outline,
 *    "Interval ends" while a Segment draws). An untouched part has no stored
 *    slot: it draws one color, or follows the Color variable (a violin body,
 *    a polygon, a confidence band, the points on a line take their series'
 *    color), which the Color legend already decodes, so an untouched chart
 *    gains nothing. The menus delete a stored slot that says only its
 *    default, so a stored one is an edit — but for a color that varies by
 *    Color's variable in Color's own colors, which FOLLOWS Color (a line
 *    chart stores its Line that way when Color is mapped; labels take
 *    Color's palette positions): the planner drops it like the untouched
 *    default it is, whatever the combine toggle says. The intervals' parts are
 *    the interval legend's (`lib/intervalLegend`); the Rug's and the density
 *    curve's COLOR are the slot legends' (`legendSections`). One untouched
 *    part does count: a combo's Point fill left on Auto takes its LINE's
 *    color, so while the Line's color is a member the points are one too, on
 *    the Line's variable (`followsLine`) — the swatch draws the point on its
 *    line, as the chart does, the same swatch a Point fill picked to vary
 *    by that variable draws. And an area chart's LINE, which keeps no slot:
 *    its layers' edges are colored per level of the Color variable through
 *    the linked line palette and per-level picks (`areaLine`,
 *    `areaLineColorAt`), so it is a member on Color's variable — dropped,
 *    like any color that follows Color, while each edge is its layer's color.
 *  - **When it shows** (`partMemberVaries`): once two of its levels draw
 *    differently — two different resolved colors, opacities, saturation or
 *    brightness levels (a gradient's: two of its legend breaks). A "Vary by"
 *    whose levels all resolve alike (every level picked the same color, a
 *    flat range) adds nothing, the rule the thickness legend follows.
 *  - **Combined** (`partMemberFolds`, `partComposes`): a member on a variable
 *    another section shows FOLDS into it while it shows the same thing (a
 *    Line picked "Vary by" Color's variable on Color's palette — what a line
 *    chart stores when Color is mapped); the data labels fold while they take
 *    Color's palette POSITIONS (their own palette, the default, at Color's
 *    positions). One that differs is drawn THROUGH that section's swatches
 *    where the part is drawn through the mark (the Line across a line
 *    chart's point glyph, the marks' Outline around the swatch — as the
 *    Outline color and the Interval line compose), else it keeps a section
 *    of its own right after that one. A Shape section with no Color in it
 *    draws the POINTS: the points on a combo's or an area chart's lines
 *    fill its glyphs and their Line runs across them (`POINTS_ON_LINE`), so
 *    one section decodes the shapes, the line and the points. "Combine
 *    legends with same variables" off: nothing folds or composes.
 *
 * Pure: no store, no React. */

import {
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_REGRESSION_CONFIG,
	type ChannelConfigs,
	type ColorSlotKey,
	type DataLabelsConfig,
	type HueConfig,
	type ModulationSlotKey,
	type OpacitySlotKey,
	type TextColorRule,
} from "./channelConfig"
import { COLOR_SLOT_DEFS } from "./colorSlots"
import { resolveLabelFill, labelHueScaleParts } from "./dataLabelsStyle"
import { labelKeysFor, sectionKeysFor } from "./dataLabelsSelection"
import { INTERVAL_ENDS_KEY } from "./intervalEnds"
import { labelEntry } from "./labelPieces"
import type { LegendChannel } from "./labelsConfig"
import { partLookEntry } from "./legend/entryKeys"
import { resolveLegendBreaks } from "./legendBreaks"
import { colorLinkSource, linkedCategoryColors, withLinkedColors } from "./linkedHueColors"
import {
	colorSections,
	modulationSections,
	opacitySections,
	type PartsContext,
} from "./markParts"
import { opacityDefaultLevel, OPACITY_SLOT_DEFS } from "./opacitySlots"
import type { PartId } from "./partTargets"
import {
	applyHueScale,
	makeBrightnessScale,
	makeHueScale,
	makeOpacityScale,
	makeSaturationScale,
	outlinePaletteForHueType,
} from "./scales"
import { resolveRuleColor } from "./textColorRules"
import { thicknessPaintNeutral, type NeutralPaints } from "./thicknessLegend"
import type { DataLabelsEncodings, Encodings, FieldType } from "./types"

/** What a member varies. "pattern" is the Violin / box fill's own pattern
 *  "Vary by" (the Pattern menu's), the one part pattern no other legend
 *  decodes (the Interval fill's is the interval legend's). */
export type PartLegendKind = "color" | "opacity" | "saturation" | "brightness" | "pattern"

/** The part a member styles, and so the legend key it answers to (its
 *  "Legends shown" toggle, title and title font): the menus' parts
 *  (`PartId`), plus the data labels. */
export type PartLegendPart =
	| Extract<
			PartId,
			| "markOutline"
			| "pointOutline"
			| "pointFill"
			| "line"
			| "body"
			| "stem"
			| "regressionLine"
			| "regressionBand"
			| "violinFill"
			| "violinOutline"
			| "densityFill"
			| "densityOutline"
			| "rug"
	  >
	| "dataLabels"

/** The key each part's legends were stored under before one key per "Vary
 *  by" (`lib/legend/entryKeys`): one per part, covering every menu that
 *  varied it. Read only — where a part legend's swatch settings may still
 *  live. A member's own key is `partMemberEntry`. */
export const PART_LEGEND_KEYS = {
	markOutline: "partMarkOutline",
	pointOutline: "partPointOutline",
	pointFill: "partPointFill",
	line: "partLine",
	body: "partBody",
	stem: "partStem",
	regressionLine: "partRegressionLine",
	regressionBand: "partRegressionBand",
	violinFill: "partViolinFill",
	violinOutline: "partViolinOutline",
	densityFill: "partDensityFill",
	densityOutline: "partDensityOutline",
	rug: "partRug",
	dataLabels: "dataLabelColor",
} as const satisfies Record<PartLegendPart, string>
export type PartLegendKey = (typeof PART_LEGEND_KEYS)[PartLegendPart]

/** The key a part legend member answers to — its "Legends shown" box, its
 *  title and its title's font: the "Vary by" that varies it
 *  (`lib/legend/entryKeys`). The menu's row (`color:line`, `opacity:border`,
 *  `pattern:violinFill`); the data labels' color, whatever label it colors
 *  (`label:color`); and an area chart's ring around its points, which is
 *  the Outline color encoding's (`outlineHue`). */
export const partMemberEntry = (m: Pick<PartLegendMember, "family" | "kind" | "slot">): LegendChannel => {
	if (m.family === "dataLabels") return "label:color"
	if (m.family === "areaPointOutline" && m.kind === "color") return "outlineHue"
	return partLookEntry(m.kind, m.slot)
}

/** The parts in the menus' one order (`PART_ORDER`), the data labels last. */
export const PART_LEGEND_ORDER: readonly PartLegendPart[] = [
	"markOutline",
	"line",
	"body",
	"pointFill",
	"pointOutline",
	"stem",
	"regressionLine",
	"regressionBand",
	"violinFill",
	"violinOutline",
	"densityFill",
	"densityOutline",
	"rug",
	"dataLabels",
]

/** The stored slots one part keeps, by menu: the "family" a member belongs
 *  to. The marks' own outline keeps its opacity under `border` and its
 *  shading under `outline` (its color is the Outline color encoding). */
export type PartFamily =
	| "ownOutline"
	| "line"
	| "polygonFill"
	| "areaPointFill"
	| "areaPointOutline"
	| "comboPointFill"
	| "geoPointFill"
	| "geoPointStroke"
	| "stem"
	| "regressionStroke"
	| "regressionCiFill"
	| "violinFill"
	| "violinStroke"
	| "rug"
	| "densityCurveFill"
	| "densityCurveStroke"
	| "dataLabels"

/** A family's slot key in each menu (null = that menu keeps none). */
export const PART_FAMILY_SLOTS: Record<
	PartFamily,
	{ color: ColorSlotKey | null; opacity: OpacitySlotKey | null; modulation: ModulationSlotKey | null }
> = {
	ownOutline: { color: null, opacity: "border", modulation: "outline" },
	line: { color: "line", opacity: "line", modulation: "line" },
	polygonFill: { color: "polygonFill", opacity: "polygonFill", modulation: "polygonFill" },
	areaPointFill: { color: "areaPointFill", opacity: "areaPointFill", modulation: "areaPointFill" },
	areaPointOutline: { color: null, opacity: "areaPointOutline", modulation: "areaPointOutline" },
	comboPointFill: { color: "comboPointFill", opacity: "comboPointFill", modulation: "comboPointFill" },
	geoPointFill: { color: "geoPointFill", opacity: "geoPointFill", modulation: "geoPointFill" },
	geoPointStroke: { color: "geoPointStroke", opacity: "geoPointStroke", modulation: "geoPointStroke" },
	stem: { color: "stem", opacity: "stem", modulation: "stem" },
	regressionStroke: { color: "regressionStroke", opacity: "regressionStroke", modulation: "regressionStroke" },
	regressionCiFill: { color: "regressionCiFill", opacity: "regressionCiFill", modulation: "regressionCiFill" },
	violinFill: { color: "violinFill", opacity: "violinFill", modulation: "violinFill" },
	violinStroke: { color: "violinStroke", opacity: "violinStroke", modulation: "violinStroke" },
	rug: { color: "rug", opacity: "rug", modulation: "rug" },
	densityCurveFill: { color: "densityCurveFill", opacity: "densityCurveFill", modulation: "densityCurveFill" },
	densityCurveStroke: {
		color: "densityCurveStroke",
		opacity: "densityCurveStroke",
		modulation: "densityCurveStroke",
	},
	dataLabels: { color: null, opacity: null, modulation: null },
}

/** How a family draws in a swatch: a LINE across it (the Line, a Stem, the
 *  Regression line, the density curve's outline), a rug's TICK, a BODY (a
 *  polygon, a confidence band, a violin / box, the density curve's fill)
 *  or its OUTLINE, a POINT glyph or its outline, the marks' own OUTLINE (a
 *  glyph on a chart of glyphs, else a rectangle), or TEXT for the labels. */
export type PartSwatchForm =
	| "line"
	| "tick"
	| "body"
	| "bodyOutline"
	| "point"
	| "pointOutline"
	| "markOutline"
	| "text"

/** The forms a part swatch draws as a STROKE: a neutral color there is the
 *  dark legend stroke (`resolveLegendNeutralStroke`), elsewhere the swatch
 *  color. */
export const PART_STROKE_FORMS: ReadonlySet<PartSwatchForm> = new Set([
	"line",
	"tick",
	"bodyOutline",
	"pointOutline",
	"markOutline",
])

export const PART_SWATCH_FORM: Record<PartFamily, PartSwatchForm> = {
	ownOutline: "markOutline",
	line: "line",
	polygonFill: "body",
	areaPointFill: "point",
	areaPointOutline: "pointOutline",
	comboPointFill: "point",
	geoPointFill: "point",
	geoPointStroke: "pointOutline",
	stem: "line",
	regressionStroke: "line",
	regressionCiFill: "body",
	violinFill: "body",
	violinStroke: "bodyOutline",
	rug: "tick",
	densityCurveFill: "body",
	densityCurveStroke: "line",
	dataLabels: "text",
}

/** The width (px) a line part (a LINE form: the Line, a Stem, the
 *  Regression line, the density curve's outline) draws at in a swatch while
 *  its thickness is one for every mark: the chart's own, at its true width
 *  (at least 1 px, so it shows). Null for a part that isn't a line. */
export const partLineWidth = (family: PartFamily, configs: ChannelConfigs): number | null => {
	if (PART_SWATCH_FORM[family] !== "line") return null
	const connection = configs.connection
	const thickness = connection?.thickness ?? DEFAULT_CONNECTION_CONFIG.thickness
	switch (family) {
		case "line":
			return Math.max(1, thickness)
		case "stem":
			return Math.max(1, connection?.stemThickness ?? thickness)
		case "regressionStroke":
			return Math.max(1, { ...DEFAULT_REGRESSION_CONFIG, ...configs.x?.regression }.strokeWidth)
		default:
			return Math.max(1, configs.shape?.densityCurveOutlineWidth ?? 2)
	}
}

/** One part's "Vary by" that draws a legend. */
export type PartLegendMember = {
	family: PartFamily
	/** The part (its legend key: `PART_LEGEND_KEYS`). */
	part: PartLegendPart
	kind: PartLegendKind
	/** The stored key: the slot in its menu's map, or — for the data labels —
	 *  "" for the label layer's own Color, else the composed label's key (an
	 *  in-memory piece key for a split label's variable; never stored). */
	slot: string
	/** The variable: its name, or Interval ends' in-memory key. */
	field: string
	/** The part as the menus title it on this chart ("Line", "Point outline",
	 *  "Bar outline", "Polygon fill"). */
	title: string
	/** An untouched Point fill that takes its line's color (a combo's, on
	 *  Auto): it has no stored slot, and resolves through the Line's. */
	followsLine?: true
	/** An area chart's Line (and its points on Auto, with `followsLine`): no
	 *  slot — each layer's edge takes its level's color from the linked line
	 *  palette and per-level picks (`areaLineColorAt`), on the Color variable. */
	areaLine?: true
}

/** The color of an area chart's Line (a layer's edge) at a level of the
 *  Color variable, by the chain the layers draw with
 *  (`resolveConnectionStroke`): the level's own pick, the line palette at
 *  the level's place in Color's order (`order`), the one line color, else
 *  the layer's own color (`fallback`). */
export const areaLineColorAt = (args: {
	configs: ChannelConfigs
	/** Color's levels in its scale's order (the palette positions). */
	order: readonly string[]
	value: unknown
	/** The layer's own color at the level. */
	fallback: string | null
}): string | null => {
	const { configs, order, value, fallback } = args
	const connection = configs.connection
	const key = String(value)
	const palette = connection?.linePalette
	const at = order.indexOf(key)
	return (
		connection?.lineColors?.[key] ??
		(palette && palette.length > 0 && at >= 0 ? (palette[at % palette.length] ?? null) : null) ??
		connection?.strokeColor ??
		fallback
	)
}

/** The color slot a part's color is read from: its own — but a combo's or
 *  an area chart's Point fill with none (Auto) takes its line's color, so
 *  the Line's (`comboPointFillResolver`, AreaPlot). Null = the part keeps
 *  no color slot. */
export const partColorSlotKey = (family: PartFamily, configs: ChannelConfigs): ColorSlotKey | null => {
	const key = PART_FAMILY_SLOTS[family].color
	if ((family === "comboPointFill" || family === "areaPointFill") && key && !configs.colorSlots?.[key])
		return "line"
	return key
}

/** The families the menus' slot keys belong to (the marks' own outline under
 *  two keys). Keys the part legend leaves to another legend are absent: the
 *  intervals' parts (the interval legend), the regions of a dot map and a
 *  flow diagram's nodes and ribbons (one level each, no "Vary by"). */
const FAMILY_OF_KEY: Partial<Record<string, PartFamily>> = {
	border: "ownOutline",
	outline: "ownOutline",
	line: "line",
	polygonFill: "polygonFill",
	areaPointFill: "areaPointFill",
	areaPointOutline: "areaPointOutline",
	comboPointFill: "comboPointFill",
	geoPointFill: "geoPointFill",
	geoPointStroke: "geoPointStroke",
	stem: "stem",
	regressionStroke: "regressionStroke",
	regressionCiFill: "regressionCiFill",
	violinFill: "violinFill",
	violinStroke: "violinStroke",
	rug: "rug",
	densityCurveFill: "densityCurveFill",
	densityCurveStroke: "densityCurveStroke",
}

/** Color slots whose "Vary by" another legend already decodes: the Rug's
 *  and the density curve's colors draw the slot legends. */
const COLOR_SLOT_LEGENDS: ReadonlySet<string> = new Set(["rug", "densityCurveFill", "densityCurveStroke"])

/** The part a family is on this chart, from the part a menu section names
 *  (`colorSections` & co. resolve the marks' own outline per chart). */
const partOf = (family: PartFamily, sectionPart: PartId): PartLegendPart | null => {
	if (family === "dataLabels") return "dataLabels"
	return (PART_LEGEND_ORDER as readonly string[]).includes(sectionPart)
		? (sectionPart as PartLegendPart)
		: null
}

/** Every part "Vary by" that is an explicit pick (see the header), in the
 *  menus' order — color, then opacity, saturation, brightness — for the
 *  parts the chart draws and offers a "Vary by" for (`colorSections` & co.,
 *  asked of the RENDER configs in `ctx`). `stored` is the visual's own
 *  channel configs (an untouched part has no entry there). */
export const partLegendMembers = (args: {
	ctx: PartsContext
	stored: ChannelConfigs
	hasField: (name: string) => boolean
	/** Interval ends' levels while a Segment draws (`intervalEndLevels`). */
	endLevels: readonly string[]
}): PartLegendMember[] => {
	const { ctx, stored, hasField, endLevels } = args
	const out: PartLegendMember[] = []
	const push = (
		key: string,
		sectionPart: PartId,
		title: string,
		kind: PartLegendKind,
		slot: { field?: string | null; measureSource?: string } | undefined
	) => {
		const family = FAMILY_OF_KEY[key]
		if (!family || !slot) return
		const part = partOf(family, sectionPart)
		if (!part) return
		let field: string | null = null
		if (slot.field && hasField(slot.field)) field = slot.field
		else if (
			family === "ownOutline" &&
			slot.measureSource === "intervalEnds" &&
			endLevels.length > 0
		)
			field = INTERVAL_ENDS_KEY
		if (field === null) return
		out.push({ family, part, kind, slot: key, field, title })
	}
	for (const s of colorSections(ctx)) {
		if (s.kind !== "slot" || !s.def.acceptsFieldMapping || COLOR_SLOT_LEGENDS.has(s.def.key)) continue
		push(s.def.key, s.part, s.def.label, "color", stored.colorSlots?.[s.def.key])
	}
	for (const s of opacitySections(ctx)) {
		if (s.kind !== "slot" || s.hideVaryBy || !s.def.acceptsFieldMapping) continue
		push(s.def.key, s.part, s.def.label, "opacity", stored.opacitySlots?.[s.def.key])
	}
	for (const s of modulationSections(ctx)) {
		if (s.kind !== "slot" || s.def.acceptsFieldMapping === false) continue
		push(s.def.key, s.part, s.def.label, "saturation", stored.saturationSlots?.[s.def.key])
		push(s.def.key, s.part, s.def.label, "brightness", stored.brightnessSlots?.[s.def.key])
	}
	// The Violin / box fill's pattern (the Pattern menu's "Vary by"): Auto
	// follows the Pattern variable with picks of its own, a name its own
	// variable, null none. A level with no pick draws plain (or the default
	// body pattern), so it encodes something once some level has a pick.
	const violin = colorSections(ctx).find((s) => s.kind === "slot" && s.def.key === "violinFill")
	const pattern = stored.pattern
	if (violin && hasPick(pattern?.violinOverrides)) {
		const varyBy = pattern?.violinField
		const field = varyBy === undefined ? (ctx.encodings.pattern?.field ?? null) : varyBy
		const title = violin.kind === "slot" ? violin.def.label : "Violin / box fill"
		if (field) push("violinFill", violin.part, title, "pattern", { field })
	}
	// A combo's points on Auto take their line's color: where the Line's color
	// is a member, so are they, on its variable.
	const lineColor = out.find((m) => m.family === "line" && m.kind === "color")
	const points = colorSections(ctx).find((s) => s.kind === "slot" && s.def.key === "comboPointFill")
	if (lineColor && points?.kind === "slot" && !stored.colorSlots?.comboPointFill) {
		const part = partOf("comboPointFill", points.part)
		if (part)
			out.push({
				family: "comboPointFill",
				part,
				kind: "color",
				slot: "comboPointFill",
				field: lineColor.field,
				title: points.def.label,
				followsLine: true,
			})
	}
	// An area chart's Line: each layer's edge in its level's color, on the
	// Color variable (a level list: the palette goes by position).
	const areaLine = colorSections(ctx).find((s) => s.kind === "areaLine")
	// The ring around an area chart's points: the marks' Outline color
	// ("Vary by" = the Outline variable), which there is the POINTS' — so it
	// is decoded on the point, not around the area's swatch.
	const ring = areaLine
		? colorSections(ctx).find((s) => s.kind === "outline" && s.part === "pointOutline")
		: undefined
	const outlineField = ctx.encodings.outlineHue?.field ?? null
	if (ring?.kind === "outline" && outlineField && hasField(outlineField))
		out.push({
			family: "areaPointOutline",
			part: "pointOutline",
			kind: "color",
			slot: "areaPointOutline",
			field: outlineField,
			title: ring.title,
		})
	// Its variable: a Line item's own (one kept from a line chart, which
	// the layers still draw with), else Color's.
	const lineSlotField = ctx.configs.colorSlots?.line?.field ?? null
	const lineField =
		lineSlotField && hasField(lineSlotField) ? lineSlotField : (ctx.encodings.hue?.field ?? null)
	if (areaLine?.kind === "areaLine" && lineField && hasField(lineField)) {
		const part = partOf("line", areaLine.part)
		if (part)
			out.push({
				family: "line",
				part,
				kind: "color",
				slot: "line",
				field: lineField,
				title: areaLine.title,
				areaLine: true,
			})
		// Its points on Auto take the line's color, as a combo's do.
		const areaPoints = colorSections(ctx).find((s) => s.kind === "slot" && s.def.key === "areaPointFill")
		if (part && areaPoints?.kind === "slot" && !stored.colorSlots?.areaPointFill) {
			const pointPart = partOf("areaPointFill", areaPoints.part)
			if (pointPart)
				out.push({
					family: "areaPointFill",
					part: pointPart,
					kind: "color",
					slot: "areaPointFill",
					field: lineField,
					title: areaPoints.def.label,
					followsLine: true,
					areaLine: true,
				})
		}
	}
	const rank = (m: PartLegendMember) => PART_LEGEND_ORDER.indexOf(m.part)
	const kindRank = (m: PartLegendMember) => KIND_ORDER.indexOf(m.kind)
	return out
		.map((m, i) => ({ m, i }))
		.sort((a, b) => rank(a.m) - rank(b.m) || kindRank(a.m) - kindRank(b.m) || a.i - b.i)
		.map(({ m }) => m)
}

const KIND_ORDER: readonly PartLegendKind[] = ["color", "opacity", "saturation", "brightness", "pattern"]

const hasPick = (map: Record<string, unknown> | undefined): boolean =>
	!!map && Object.values(map).some((v) => v !== undefined && v !== null && v !== "none" && v !== "")

/** The data labels' text-color "Vary by"s that are explicit picks: the label
 *  layer's own Color (`dataLabelsEncodings.hue.field`) and, for a
 *  multi-variable Value, each composed label's (and a split label's each
 *  variable's) color slot that varies by a variable (`fieldColors` /
 *  `pieces`). Only while labels draw at all (a Value mapped). */
export const dataLabelColorMembers = (args: {
	cfg: DataLabelsConfig
	encodings: Pick<DataLabelsEncodings, "hue" | "value">
	hasField: (name: string) => boolean
}): PartLegendMember[] => {
	const { cfg, encodings, hasField } = args
	const value = encodings.value
	const labelsDraw =
		!!value?.field || (value?.multiField === true && (value.fields?.length ?? 0) > 0)
	if (!labelsDraw) return []
	const out: PartLegendMember[] = []
	const member = (slot: string, field: string): PartLegendMember => ({
		family: "dataLabels",
		part: "dataLabels",
		kind: "color",
		slot,
		field,
		title: "Data labels",
	})
	const hue = encodings.hue?.field ?? null
	if (hue && hasField(hue)) out.push(member("", hue))
	if (value?.multiField === true) {
		const keys = labelKeysFor(cfg, value)
		for (const id of keys.keys) {
			for (const key of sectionKeysFor(cfg, id, keys.pieces[id] ?? [], "color")) {
				const field = labelEntry(cfg, "fieldColors", key)?.field
				if (field && hasField(field)) out.push(member(key, field))
			}
		}
	}
	return out
}

/** A member's resolved look at a value: a color, or a level. */
export type PartLook = string | number | null

const normColor = (c: PartLook): PartLook => (typeof c === "string" ? c.trim().toLowerCase() : c)

/** What the chart needs to resolve a member's look at a value. */
export type PartLookContext = {
	/** RENDER configs (the parts' palettes linked to Color's positions). */
	configs: ChannelConfigs
	/** Every value of the member's variable in the data (its scale's
	 *  domain), or Interval ends' levels. */
	values: readonly unknown[]
	type: FieldType
	/** The data labels, for a label member. */
	dataLabels?: {
		cfg: DataLabelsConfig
		chartEncodings: Pick<Encodings, "hue">
		/** The chart's Color variable's type (null = none). */
		chartHueType: FieldType | null
	}
}

/** The data labels' color at a value of `field`, as `DataLabelsLayer`
 *  colors them: the label layer's own Color through its palette (Color's
 *  palette positions linked in, `linkedCategoryColors`) or gradient, its
 *  per-value overrides on top; a composed label's color slot through its
 *  own scale. */
const dataLabelColorAt = (
	member: PartLegendMember,
	ctx: PartLookContext
): ((v: unknown) => string | null) => {
	const dl = ctx.dataLabels
	if (!dl) return () => null
	const { cfg, chartEncodings, chartHueType } = dl
	const { values, type, configs } = ctx
	const link =
		chartHueType && chartEncodings.hue?.field
			? colorLinkSource(chartEncodings, configs, chartHueType)
			: null
	const linkHue = (hue: HueConfig | undefined, palette: readonly string[] | undefined) =>
		withLinkedColors(hue, linkedCategoryColors(link, member.field, palette))
	if (member.slot === "") {
		const { hueConfig, customPalette } = labelHueScaleParts(cfg, type, configs)
		const scale = hueConfig
			? makeHueScale([...values], type, linkHue(hueConfig, customPalette), customPalette)
			: null
		return (v) => resolveLabelFill(cfg, v, scale ? applyHueScale(scale, v, type) : null, undefined)
	}
	const slot = labelEntry(cfg, "fieldColors", member.slot)
	if (!slot?.field) return () => null
	const palette = slot.palette && slot.palette.length > 0 ? slot.palette : undefined
	const scale = makeHueScale([...values], type, linkHue(slot.hue, palette), palette)
	return (v) => applyHueScale(scale, v, type) ?? slot.singleColor ?? cfg.color
}

/** A member's look at a value, as its part draws it: a color through the
 *  slot's rules and scale (else its single color), an opacity / level
 *  through the slot's scale (else its level). */
export const partMemberResolver = (
	member: PartLegendMember,
	ctx: PartLookContext
): ((v: unknown) => PartLook) => {
	const { configs, values, type } = ctx
	const domain = [...values]
	if (member.family === "dataLabels") return dataLabelColorAt(member, ctx)
	switch (member.kind) {
		case "color": {
			if (member.areaLine) {
				// The edge of each layer, as the layers draw it
				// (`resolveConnectionStroke`): a Line item, where one is kept, owns
				// it; else the line palette at the level's place in Color's order,
				// else the layer's own color (Color's).
				const lineSlot = configs.colorSlots?.line
				if (lineSlot) {
					const scale = lineSlot.field
						? makeHueScale(domain, type, lineSlot.hue, lineSlot.palette ?? undefined)
						: null
					return (v) =>
						resolveRuleColor(lineSlot.colorRules, v) ??
						(scale ? applyHueScale(scale, v, type) : null) ??
						lineSlot.singleColor
				}
				const hue = makeHueScale(domain, type, configs.hue, huePaletteOf(configs, type))
				const order = hue.kind === "categorical" ? hue.scale.domain() : []
				return (v) =>
					areaLineColorAt({
						configs,
						order,
						value: v,
						fallback: resolveRuleColor(configs.fillColorRules, v) ?? applyHueScale(hue, v, type),
					})
			}
			if (member.family === "areaPointOutline") {
				// The ring: the Outline variable's scale, its rules on top.
				const scale = makeHueScale(domain, type, configs.outlineHue, outlinePaletteForHueType(type, configs))
				return (v) => resolveRuleColor(configs.shape?.outlineColorRules, v) ?? applyHueScale(scale, v, type)
			}
			const slot = configs.colorSlots?.[member.followsLine ? "line" : (member.slot as ColorSlotKey)]
			if (!slot) return () => null
			const scale = makeHueScale(domain, type, slot.hue, slot.palette ?? undefined)
			const rules: readonly TextColorRule[] | undefined = slot.colorRules
			return (v) => resolveRuleColor(rules, v) ?? applyHueScale(scale, v, type) ?? slot.singleColor
		}
		case "opacity": {
			const key = member.slot as OpacitySlotKey
			const slot = configs.opacitySlots?.[key]
			const scale = makeOpacityScale(domain, type, slot?.opacity)
			const fallback = slot?.level ?? OPACITY_SLOT_DEFS[key]?.defaultLevel ?? 1
			return (v) => scale(v as never) ?? fallback
		}
		case "saturation":
		case "brightness": {
			const map = member.kind === "saturation" ? "saturationSlots" : "brightnessSlots"
			const slot = configs[map]?.[member.slot as ModulationSlotKey]
			const make = member.kind === "saturation" ? makeSaturationScale : makeBrightnessScale
			const scale = make(domain, type, slot?.range)
			return (v) => scale(v as never) ?? slot?.level ?? null
		}
		case "pattern": {
			// The level's pick, else the default body pattern (or none).
			const pattern = configs.pattern
			const fallback = `default:${pattern?.defaultViolinPattern ?? "none"}`
			return (v) => {
				const pick = pattern?.violinOverrides?.[String(v)]
				return pick === undefined || pick === null ? fallback : String(pick)
			}
		}
	}
}

/** The values a member is compared at: its variable's levels (categorical,
 *  ordinal, Interval ends), or a gradient's legend breaks. */
export const partProbes = (
	values: readonly unknown[],
	type: FieldType,
	levels: readonly string[]
): unknown[] =>
	type === "quantitative" || type === "temporal"
		? resolveLegendBreaks([...values], type, undefined, 5, 2)
		: [...levels]

/** THE rule: a part "Vary by" draws a legend once two of its levels resolve
 *  to different looks. */
export const partMemberVaries = (resolve: (v: unknown) => PartLook, probes: readonly unknown[]): boolean => {
	const seen = new Set<PartLook>()
	for (const p of probes) {
		const look = normColor(resolve(p))
		if (look === null) continue
		seen.add(look)
		if (seen.size > 1) return true
	}
	return false
}

/** The section a member could fold into: its channels (a Color / Opacity /
 *  Saturation / Brightness / … section on the member's variable). */
export type FoldTarget = { channels: readonly string[] }

/** The palette Color draws a type with. */
const huePaletteOf = (configs: ChannelConfigs, type: FieldType): readonly string[] | undefined =>
	(type === "ordinal" ? (configs.ordinalPalette ?? configs.categoricalPalette) : configs.categoricalPalette) ??
	undefined

/** The look a section on the variable shows for a member's kind, at a
 *  value: Color's color (its fill rules on top, as its swatches draw them),
 *  the Opacity / Saturation / Brightness level. Null when the section shows
 *  no such channel. */
const targetResolver = (
	kind: PartLegendKind,
	target: FoldTarget,
	ctx: PartLookContext
): ((v: unknown) => PartLook) | null => {
	const { configs, values, type } = ctx
	const domain = [...values]
	// A part's pattern is its own picks, never the points': it never folds.
	if (kind === "pattern") return null
	const channel = kind === "color" ? "hue" : kind
	if (!target.channels.includes(channel)) return null
	switch (kind) {
		case "color": {
			const scale = makeHueScale(domain, type, configs.hue, huePaletteOf(configs, type))
			return (v) => resolveRuleColor(configs.fillColorRules, v) ?? applyHueScale(scale, v, type)
		}
		case "opacity": {
			const scale = makeOpacityScale(domain, type, configs.opacity)
			return (v) => scale(v as never) ?? null
		}
		case "saturation": {
			const scale = makeSaturationScale(domain, type, configs.saturation)
			return (v) => scale(v as never) ?? null
		}
		case "brightness": {
			const scale = makeBrightnessScale(domain, type, configs.brightness)
			return (v) => scale(v as never) ?? null
		}
		default:
			return null
	}
}

/** A member the reader already decodes from the section on its variable:
 *  every probe resolves to the same look there. The data labels fold while
 *  each level's label color is Color's — or the entry of the labels' own
 *  palette at the POSITION Color's color holds in Color's palette (the
 *  default: a label varying by Color's variable takes Color's positions in
 *  the text palette). */
export const partMemberFolds = (args: {
	member: PartLegendMember
	target: FoldTarget
	probes: readonly unknown[]
	ctx: PartLookContext
}): boolean => {
	const { member, target, probes, ctx } = args
	const own = partMemberResolver(member, ctx)
	const theirs = targetResolver(member.kind, target, ctx)
	if (!theirs || probes.length === 0) return false
	if (member.family === "dataLabels") {
		const huePalette = (huePaletteOf(ctx.configs, ctx.type) ?? []).map((c) => c.trim().toLowerCase())
		const labelPalette = labelPaletteOf(member, ctx)
		return probes.every((p) => {
			const mine = normColor(own(p))
			const color = normColor(theirs(p))
			if (mine === color) return true
			const pos = typeof color === "string" ? huePalette.indexOf(color) : -1
			if (pos < 0 || labelPalette.length === 0) return false
			return normColor(labelPalette[pos % labelPalette.length] ?? null) === mine
		})
	}
	return probes.every((p) => normColor(own(p)) === normColor(theirs(p)))
}

/** The palette a data-label member's colors come from (empty = none). */
const labelPaletteOf = (member: PartLegendMember, ctx: PartLookContext): readonly string[] => {
	const dl = ctx.dataLabels
	if (!dl) return []
	if (member.slot === "") return labelHueScaleParts(dl.cfg, ctx.type, ctx.configs).customPalette ?? []
	return labelEntry(dl.cfg, "fieldColors", member.slot)?.palette ?? []
}

/** Where a part's color comes from in a swatch of a section on `field`:
 *  its one color (`single`), its slot's scale or rules on the section's
 *  variable (`slot`), Color's scale or Outline color's on it (`hue`,
 *  `outlineHue`), an area chart's Line in its layer's line color
 *  (`areaLine`, on Color's variable), the marks' one outline color
 *  (`marksOutline`), its theme / legacy color (`theme`) — or NEUTRAL: it varies by another
 *  variable (or follows Color's, a different one), so a color there would
 *  claim a meaning it doesn't have, and the swatch draws it in the legend's
 *  swatch color. `configs` are the RENDER configs. The one rule the
 *  swatches (`partPainter`) and the sidebar's "Swatch color" row read. */
export type PartColorSource =
	| "single"
	| "slot"
	| "hue"
	| "outlineHue"
	| "areaLine"
	| "marksOutline"
	| "theme"
	| "neutral"

export const partColorSource = (
	family: PartFamily,
	args: {
		configs: ChannelConfigs
		encodings: Pick<Encodings, "hue" | "outlineHue">
		field: string
		/** The chart is an area chart: its Line keeps no slot and takes each
		 *  layer's line color (`areaLineColorAt`). */
		areaLine?: boolean
	}
): PartColorSource => {
	const { configs, encodings, field } = args
	// The labels' color is the member's own, resolved by its member.
	if (family === "dataLabels") return "slot"
	if (family === "ownOutline" || family === "areaPointOutline") {
		const outlineField = encodings.outlineHue?.field ?? null
		if (outlineField && outlineField === field) return "outlineHue"
		const uniform = !outlineField && (configs.shape?.outlineColorRules?.length ?? 0) === 0
		return uniform ? "marksOutline" : "neutral"
	}
	// A combo's point on Auto: its line's color, from the Line's source.
	const key = partColorSlotKey(family, configs)
	if (!key) return "neutral"
	// An area chart's Line with no Line item: the linked line palette and
	// picks, on Color's variable. (A kept Line item owns it, as below.)
	if (key === "line" && args.areaLine && !configs.colorSlots?.line)
		return encodings.hue?.field && encodings.hue.field === field ? "areaLine" : "neutral"
	const slot = configs.colorSlots?.[key]
	if (slot) {
		const varies = !!slot.field || !!slot.measureSource
		if (!varies && (slot.colorRules?.length ?? 0) === 0) return "single"
		if (!varies || slot.field === field) return "slot"
		return "neutral"
	}
	// Untouched: one color, or — a part following its series / group /
	// line — Color's, which the swatch can show only on Color's variable.
	const hueField = encodings.hue?.field ?? null
	if ((COLOR_SLOT_DEFS[key].inherit || key === "line") && hueField) return hueField === field ? "hue" : "neutral"
	return "theme"
}

/** Which paints of a part section's swatches are the neutral color: a part
 *  whose color says nothing there (`partColorSource`) — a STROKE where the
 *  part draws as one (`PART_STROKE_FORMS`), else a FILL — and the marks'
 *  fill under a point's or the marks' outline while Color varies that fill
 *  (`thicknessPaintNeutral`), a FILL. What the sidebar's "Swatch color" row
 *  edits, and which default it shows. */
export const partSectionNeutralPaints = (args: {
	families: readonly PartFamily[]
	configs: ChannelConfigs
	encodings: Pick<Encodings, "hue" | "outlineHue">
	field: string
	glyphMarks: boolean
}): NeutralPaints => {
	const { families, configs, encodings, field, glyphMarks } = args
	const out: NeutralPaints = { fill: false, stroke: false }
	for (const f of families) {
		if (f === "dataLabels" || partColorSource(f, { configs, encodings, field }) !== "neutral") continue
		if (PART_STROKE_FORMS.has(PART_SWATCH_FORM[f])) out.stroke = true
		else out.fill = true
	}
	const form = (f: PartFamily) => PART_SWATCH_FORM[f]
	const has = (x: PartSwatchForm) => families.some((f) => form(f) === x)
	// A point's outline, or the marks' outline, around the marks' own fill.
	const overMarksFill =
		!has("point") && (has("pointOutline") || (has("markOutline") && (glyphMarks || !has("body"))))
	if (overMarksFill && thicknessPaintNeutral({ configs, encodings }).fill) out.fill = true
	return out
}

/** A part section's swatches paint something in the neutral color
 *  (`partSectionNeutralPaints`). */
export const partSectionPaintsNeutral = (args: Parameters<typeof partSectionNeutralPaints>[0]): boolean => {
	const n = partSectionNeutralPaints(args)
	return n.fill || n.stroke
}

/** On an area chart the Outline color ("Vary by" = the Outline variable)
 *  is the ring around the POINTS, not around the layers: the part legend
 *  decodes it on the point (`areaPointOutline`), so it draws no Outline
 *  color section of its own and never rings the area's swatches. */
export const outlineRingsPoints = (canvas: { connectionRole?: string | null }): boolean =>
	canvas.connectionRole === "layer"

/** The points that sit on the chart's lines (a combo's marks, an area
 *  chart's points): on a Shape section their own fill fills its glyphs. */
export const POINTS_ON_LINE: ReadonlySet<PartFamily> = new Set(["comboPointFill", "areaPointFill"])

/** Members drawn THROUGH a section's swatches when they differ from it: the
 *  connecting Line of a line chart or a combo (the line across the point
 *  glyph, the swatch's dash route) and the marks' own Outline (around the
 *  glyph or rectangle). On a section whose swatches ARE the points — a
 *  Shape section with no Color in it (`host.points`) — the points' own fill
 *  too (it fills each glyph), and the Line wherever points sit on it
 *  (`host.pointsOnLine`: an area chart's edge as well). Every other part —
 *  a body, an overlay — can't be drawn through a mark's swatch and keeps a
 *  section of its own. */
export const partComposes = (
	member: PartLegendMember,
	canvas: { connectionRole?: string | null },
	host: { points: boolean; pointsOnLine: boolean } = { points: false, pointsOnLine: false }
): boolean => {
	if (member.family === "ownOutline") return true
	// An area chart's Line is its layers' edge: across the area's own swatch.
	if (member.family === "line")
		return (
			canvas.connectionRole === "line" ||
			(canvas.connectionRole === "layer" && member.kind === "color" && !host.points) ||
			(host.points && host.pointsOnLine)
		)
	return host.points && POINTS_ON_LINE.has(member.family)
}

/** The level an opacity member's part draws at with none of its own, for the
 *  chart at hand (`opacityDefaultLevel`). */
export const partOpacityDefault = (key: OpacitySlotKey, ctx: PartsContext): number => {
	const def = OPACITY_SLOT_DEFS[key]
	if (!def) return 1
	return opacityDefaultLevel(def, {
		canvas: ctx.modeDef.canvas,
		encodings: ctx.encodings,
		configs: ctx.configs,
		intervalDrawAs: ctx.interval?.drawAs ?? null,
		computedOverlay: ctx.overlay,
	})
}

/** The variables a group of parts (`families`) varies by in `configs`, for a
 *  mark drawn once per group (a violin / box per category, a regression line
 *  per group, an area layer): what a legend hover on one of their levels
 *  matches against the group's representative row. */
export const partSlotFields = (configs: ChannelConfigs, families: readonly PartFamily[]): string[] => {
	const out = new Set<string>()
	for (const family of families) {
		const keys = PART_FAMILY_SLOTS[family]
		const add = (f: string | null | undefined) => {
			if (f) out.add(f)
		}
		if (keys.color) add(configs.colorSlots?.[keys.color]?.field)
		if (keys.opacity) add(configs.opacitySlots?.[keys.opacity]?.field)
		if (keys.modulation) {
			add(configs.saturationSlots?.[keys.modulation]?.field)
			add(configs.brightnessSlots?.[keys.modulation]?.field)
		}
	}
	return [...out]
}

/** "Point outline color and opacity": a part's "Legends shown" toggle name,
 *  for the chart's part title and what varies. */
export const partLegendLabel = (title: string, kinds: readonly PartLegendKind[]): string => {
	const ordered = KIND_ORDER.filter((k) => kinds.includes(k))
	const list =
		ordered.length <= 1
			? (ordered[0] ?? "color")
			: `${ordered.slice(0, -1).join(", ")} and ${ordered.at(-1) ?? ""}`
	return `${title} ${list}`
}
