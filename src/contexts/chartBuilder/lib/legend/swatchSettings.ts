/** A LEGEND'S SWATCH SETTINGS, one set per element the swatch draws —
 *  Patch, Line, Point, Label (rule 9: the Swatch entry's groups). Each
 *  setting is offered only while it changes the drawing and decodes
 *  nothing: a look a variable encodes in this legend is never offered.
 *
 *  THE LEAD ELEMENT — the swatch's patch, else its point, else its line —
 *  stands in for the legend, so it is where the legend's starting form and
 *  everything stored before the swatch had elements live:
 *  - a swatch STARTS AS THE MARK (Nancy, 2026-12-08): a point is the
 *    marks' glyph; a line stays a line; a patch (a bar, a cell, a slice, an
 *    area's body) the theme's swatch shape;
 *  - a chart saved before that (`swatchStart: "theme"`) keeps the rule it
 *    was made under: a legend of the shelf's channels (Color, Opacity, …)
 *    starts as the theme's swatch shape, and the chart's line through it
 *    — only Color's again — is left out;
 *  - the older per-legend maps (`swatchShapes`, `swatchSizes`,
 *    `swatchColors`, `swatchOutlineColors`, `swatchOutlineWidths`) and the
 *    legacy single fields (`hueLegendSwatchShape`, `auxLegendSwatchColor`,
 *    `shapeLegendFillColor`, …) are read as the lead's, as the old
 *    resolver read them, so saved charts keep their look.
 *  The other elements draw as the chart draws them until set.
 *
 *  Defaults: the theme sets the lead's size and outline; a point riding on
 *  a line or a layer keeps the chart's own size and ring.
 *
 *  Pure. */

import { DEFAULT_RADIUS, DEFAULT_SHAPE_CONFIG, type ChannelConfigs } from "../channelConfig"
import {
	resolveLegendNeutralStroke,
	type LegendConfig,
	type LegendSwatchShapeChoice,
	type SwatchElementSettings,
	type SwatchForm,
	type SwatchGroupKey,
	type SwatchShapeChannel,
} from "../labelsConfig"
import type { Theme } from "../types"
import type { DrawnModel, EntryKey } from "./drawnModel"
import type { ModelPart } from "./partTags"
import { legendKeys, legendStoreKey, type PlannedLegend } from "./plan"
import { ridersOf, ridingPointRepeats, swatchParts } from "./swatchSpec"

/** The swatch color drawn where nothing else gives one. */
export const DEFAULT_SWATCH_FILL = "#4f8eda"
/** A Size glyph's outline where the theme sets none. */
export const DEFAULT_SWATCH_STROKE = "#ffffff"

export type SwatchSettingsConfig = Pick<
	LegendConfig,
	| "swatchGroups"
	| "swatchShapes"
	| "swatchSizes"
	| "swatchColors"
	| "swatchOutlineColors"
	| "swatchOutlineWidths"
	| "hueLegendSwatchShape"
	| "hueLegendSwatchSize"
	| "swatchOutlineColor"
	| "swatchOutlineWidth"
	| "auxLegendSwatchColor"
	| "auxLegendSwatchStroke"
	| "auxLegendSwatchShape"
	| "auxLegendSwatchStrokeWidth"
	| "shapeLegendFillColor"
	| "shapeLegendStrokeColor"
	| "shapeLegendStrokeWidth"
	| "swatchStart"
	| "patternLegendBgColor"
	| "patternLegendInkColor"
>

export type SwatchSettingsTheme = Pick<
	Theme,
	| "legendSwatchColor"
	| "legendSwatchStroke"
	| "legendNeutralStroke"
	| "legendSwatchShape"
	| "legendSwatchSize"
	| "legendSwatchOutlineColor"
	| "legendSwatchOutlineWidth"
	| "outlineColor"
>

/** One setting: what draws, whether a value is stored, whether an older
 *  field shows through (a reset then stores `null` over it). */
export type SwatchSetting<T> = { value: T; stored: boolean; legacy: boolean }

/** Which forms a shape picker offers: a patch's rectangle and glyphs (and
 *  the line and "Aa" where it leads), a point's glyphs. */
export type ShapeOptions = "all" | "glyphs" | "withText" | "filled"

export type SwatchElementResolved = {
	group: SwatchGroupKey
	lead: boolean
	parts: ModelPart[]
	/** Each row the panel offers; absent = not offered. */
	shape?: SwatchSetting<SwatchForm> & { auto: SwatchForm; options: ShapeOptions; note: "mark" | "theme" }
	size?: SwatchSetting<number> & { auto: number }
	/** The value null = the color the composition gives it. */
	color?: SwatchSetting<string | null>
	outlineWidth?: SwatchSetting<number> & { auto: number }
	outlineColor?: SwatchSetting<string> & { auto: string }
	/** The value null = the composition's own run. */
	length?: SwatchSetting<number | null>
	/** An element that rides on what the legend decodes (`ridersOf`): its
	 *  switch. Off, the element's other rows aren't offered. */
	shown?: SwatchSetting<boolean> & { auto: boolean }
}

/** What the composition draws with (`composeSwatch`'s `settings`). */
export type SwatchDraw = {
	/** The lead re-formed (a stored shape, or the theme's under the old
	 *  start); absent = as the chart draws it. */
	leadForm?: SwatchForm
	/** Leave out what only repeats the lead's color (the old start). */
	dropRepeats?: boolean
	/** Riders switched off (`SwatchElementResolved.shown`). */
	omit?: ModelPart[]
	patch?: { size?: number; color?: string; outline?: { width: number; color: string } }
	/** A pattern tiling a fill no Color colors: its Background and ink. */
	pattern?: { bg?: string; ink?: string }
	point?: { size?: number; shape?: number; color?: string; outline?: { width: number; color: string } }
	line?: { length?: number; color?: string; size?: number }
	label?: { color?: string }
}

export type LegendSwatchSettings = {
	/** Where the settings are stored (`legendStoreKey`). */
	key: EntryKey
	lead: SwatchGroupKey | null
	elements: SwatchElementResolved[]
	draw: SwatchDraw
	/** Pattern tiles are the fill (no Color here): the Background and
	 *  Pattern color rows. */
	patternRows: boolean
	/** Anything offered. */
	anyOffered: boolean
	/** An offered setting holds a stored value. */
	changed: boolean
}

const GROUP_OF: Partial<Record<ModelPart, SwatchGroupKey>> = {
	markFill: "patch",
	markOutline: "patch",
	ribbon: "patch",
	body: "patch",
	intervalFill: "patch",
	regressionBand: "patch",
	violinFill: "patch",
	violinOutline: "patch",
	densityFill: "patch",
	line: "line",
	stem: "line",
	intervalLine: "line",
	regressionLine: "line",
	densityOutline: "line",
	segment: "line",
	rug: "line",
	pointFill: "point",
	pointOutline: "point",
	label: "label",
}
const GROUP_ORDER: readonly SwatchGroupKey[] = ["patch", "line", "point", "label"]
/** An element's own outline, drawn as its stroke. */
const OUTLINE_PARTS: ReadonlySet<ModelPart> = new Set(["markOutline", "violinOutline", "pointOutline"])
/** The shelf's channels whose legend is the old start's "Color"-like one. */
const SHELF: ReadonlySet<string> = new Set([
	"hue",
	"outlineHue",
	"saturation",
	"brightness",
	"pattern",
	"opacity",
	"shape",
	"length",
	"angle",
	"area",
])
/** The legacy "aux" legends: Size, Angle, Length lead. */
const AUX_LED: ReadonlySet<string> = new Set(["area", "angle", "length"])
const AUX_PAINTED: ReadonlySet<string> = new Set(["opacity", "saturation", "brightness"])

export type ResolveSwatchArgs = {
	legend: PlannedLegend
	model: DrawnModel
	cfg: SwatchSettingsConfig
	theme: SwatchSettingsTheme
	/** RENDER configs. */
	configs: ChannelConfigs
	/** Settings a swatch drawn as a gradient bar can't show. */
	discrete: boolean
}

const settingOf = <T>(own: T | null | undefined, legacy: T | null | undefined, auto: T): SwatchSetting<T> => {
	const pick = own !== undefined ? own : (legacy ?? null)
	return { value: pick !== null ? (pick as T) : auto, stored: pick !== null, legacy: legacy != null }
}

/** A stored shape choice as the form it draws. */
const formOfChoice = (c: LegendSwatchShapeChoice): SwatchForm => (c === "rect" ? null : c)

export const resolveLegendSwatch = (args: ResolveSwatchArgs): LegendSwatchSettings => {
	const { legend, model, cfg, theme, configs, discrete } = args
	const parts = swatchParts(legend, model)
	const decoded = new Set(legend.entries.flatMap((e) => e.targets.map((t) => `${t.part}:${t.property}`)))
	const isDecoded = (part: ModelPart, property: string) => decoded.has(`${part}:${property}`)
	const groups = GROUP_ORDER.filter((g) => parts.some((p) => GROUP_OF[p] === g))
	// Groups the swatch draws only because they ride on what it decodes.
	const riders = ridersOf(legend, model)
	const joinedOnly = (g: SwatchGroupKey) => parts.every((p) => GROUP_OF[p] !== g || riders.has(p))
	// The lead: the patch, else the point, else the line — of those the
	// legend decodes; a rider never leads.
	const leads = groups.filter((g) => !joinedOnly(g))
	const lead: SwatchGroupKey | null =
		leads.find((g) => g === "patch") ??
		leads.find((g) => g === "point") ??
		leads.find((g) => g === "line") ??
		leads[0] ??
		null
	const key = legendStoreKey(legend, (k) =>
		[cfg.swatchGroups, cfg.swatchShapes, cfg.swatchSizes, cfg.swatchColors, cfg.swatchOutlineColors, cfg.swatchOutlineWidths].some(
			(m) => (m as Partial<Record<string, unknown>> | undefined)?.[k] !== undefined
		)
	)
	const own = (g: SwatchGroupKey): SwatchElementSettings => cfg.swatchGroups?.[key]?.[g] ?? {}
	const k = key as SwatchShapeChannel
	const allKeys = legendKeys(legend)
	const shelfLed = SHELF.has(key) || allKeys.every((k) => SHELF.has(k))
	const mark = !shelfLed
	const auxLed = AUX_LED.has(key)
	const auxPainted = AUX_PAINTED.has(key)
	const legacyStart = cfg.swatchStart === "theme"
	const marksShape = configs.defaultShape ?? 0
	const themeSize = theme.legendSwatchSize ?? 5
	const neutralStroke = resolveLegendNeutralStroke(theme as Theme)
	const marksOutline = configs.shape?.outlineColor ?? theme.outlineColor ?? "#cccccc"
	const has = (p: ModelPart) => parts.includes(p)
	const shapeDecoded = isDecoded("pointFill", "shape")

	// --- What the older fields stored, read as the lead's ---
	const legacyOf = {
		shape: (): LegendSwatchShapeChoice | null => {
			const m = cfg.swatchShapes?.[k]
			if (m !== undefined) return m
			return key === "hue" ? (cfg.hueLegendSwatchShape ?? null) : auxLed ? (cfg.auxLegendSwatchShape ?? null) : null
		},
		size: (): number | null => {
			const m = cfg.swatchSizes?.[k]
			if (m !== undefined) return m
			if (shapeDecoded && key !== "shape") return cfg.swatchSizes?.shape ?? null
			return key === "hue" ? (cfg.hueLegendSwatchSize ?? null) : null
		},
		color: (): string | null => {
			const m = cfg.swatchColors?.[k]
			if (m !== undefined) return m
			if (mark || auxLed || auxPainted) return cfg.auxLegendSwatchColor ?? null
			// A Shape-led or composed legend: the Shape legend's fill, else —
			// with Size, Length, Angle, Opacity, … in it — the shared color.
			const hostsAux = allKeys.some((k) => AUX_LED.has(k) || AUX_PAINTED.has(k))
			return cfg.shapeLegendFillColor ?? (hostsAux ? (cfg.auxLegendSwatchColor ?? null) : null)
		},
		outlineWidth: (): number | null => {
			const m = cfg.swatchOutlineWidths?.[k]
			if (m !== undefined) return m
			if (!mark && shapeDecoded) return cfg.shapeLegendStrokeWidth ?? null
			if (auxLed) return cfg.auxLegendSwatchStrokeWidth ?? null
			return cfg.swatchOutlineWidth ?? null
		},
		outlineColor: (): string | null => {
			const m = cfg.swatchOutlineColors?.[k]
			if (m !== undefined) return m
			if (!mark && shapeDecoded) return cfg.shapeLegendStrokeColor ?? null
			if (auxLed) return cfg.auxLegendSwatchStroke ?? null
			return (
				cfg.swatchOutlineColor ??
				(auxPainted && theme.legendSwatchOutlineColor == null ? (cfg.auxLegendSwatchStroke ?? null) : null)
			)
		},
	}

	// --- Defaults ---
	// Where the lead starts: its point the marks' glyph, its line a line,
	// its patch the theme's swatch shape; under the old start, a shelf
	// legend's lead as the old resolver started it (`legacyShelfStart`).
	const theme0: SwatchForm = theme.legendSwatchShape ?? null
	const legacyShelfStart = (): SwatchForm => {
		// The old resolver's rule (`resolveSectionSwatchShape`, before the
		// rebuild): the theme's shape, but a legend carrying a size or a turn
		// (Size or Angle in it, no Length) took the marks' glyph, which a
		// rectangle can't carry; and one with a line through it (the Line's
		// color decoded here) or a varying outline never took the
		// rectangle: the circle, the marks' glyph for an outline.
		if ((allKeys.includes("area") || allKeys.includes("angle")) && !allKeys.includes("length")) return marksShape
		if (theme0 !== null) return theme0
		if (allKeys.includes("outlineHue") && !allKeys.includes("shape")) return marksShape
		if (groups.includes("line") && !joinedOnly("line")) return 0
		return null
	}
	const leadStart: SwatchForm =
		legacyStart && shelfLed && (lead === "point" || lead === "line")
			? legacyShelfStart()
			: lead === "point"
				? marksShape
				: lead === "line"
					? "line"
					: lead === "label"
						? "text"
						: theme0
	// A patch carrying its line along its top (an area's layer, a filled
	// radar's polygon, a density curve): it starts as that rectangle; drawn
	// as a shape, the line is the shape's border (Nancy, 2026-12-09). Not
	// where the line's dash is what this legend decodes: a border can't show
	// it. A flow's node and ribbon keep their rectangle: the arrangement's.
	const edgedPatch = (has("body") || has("densityFill")) && (has("line") || has("densityOutline"))
	const edgeDashed = edgedPatch && (isDecoded("line", "dash") || isDecoded("densityOutline", "dash"))
	const patchArranged = has("ribbon") || edgeDashed
	// That patch drawn as a glyph, with a point that only repeats it: the
	// swatch leaves the point out, so the Point group has nothing to set.
	const patchPick = edgedPatch && !edgeDashed && lead === "patch" ? own("patch").shape : undefined
	const pointLeftOut =
		typeof patchPick === "number" && ridingPointRepeats(legend, has("body") ? "body" : "densityFill")
	// The old start's outline, as each kind of legend drew it: a Shape
	// legend's gray glyphs the theme's dark neutral stroke; glyphs Color
	// paints too (a Color · Shape legend) the marks' outline color, as the
	// chart rings them ("Marina's grades").
	const leadOutlineAuto = (): { width: number; color: string } =>
		!mark && shapeDecoded
			? { width: 1, color: isDecoded("pointFill", "color") ? marksOutline : neutralStroke }
			: auxLed
				? { width: 1, color: theme.legendSwatchStroke ?? DEFAULT_SWATCH_STROKE }
				: mark
					? { width: 0, color: theme.legendSwatchOutlineColor ?? marksOutline }
					: {
							width: theme.legendSwatchOutlineWidth ?? 0,
							color: theme.legendSwatchOutlineColor ?? (auxPainted ? (theme.legendSwatchStroke ?? DEFAULT_SWATCH_STROKE) : marksOutline),
						}

	const elements: SwatchElementResolved[] = []
	const draw: SwatchDraw = {}
	const setColor = (g: SwatchGroupKey, color: string) => {
		if (g === "patch") draw.patch = { ...draw.patch, color }
		else if (g === "point") draw.point = { ...draw.point, color }
		else if (g === "line") draw.line = { ...draw.line, color }
		else draw.label = { color }
	}
	// The lead's form, once known: a line drawn as a shape leaves out what
	// rode on it, so those groups have nothing to set.
	let leadForm: SwatchForm | undefined
	for (const g of groups) {
		if (g === "point" && pointLeftOut) continue
		if (joinedOnly(g) && lead === "line" && typeof leadForm === "number") continue
		const isLead = g === lead
		const gParts = parts.filter((p) => GROUP_OF[p] === g)
		const fills = gParts.filter((p) => !OUTLINE_PARTS.has(p))
		const st = own(g)
		const el: SwatchElementResolved = { group: g, lead: isLead, parts: gParts }
		// A rider: shown by default, its switch first; under the old start
		// off, so a saved chart keeps its look.
		if (joinedOnly(g)) {
			const auto = !legacyStart
			const s = settingOf<boolean>(st.shown, null, auto)
			el.shown = { ...s, auto }
			if (!s.value) {
				draw.omit = [...(draw.omit ?? []), ...gParts]
				elements.push(el)
				continue
			}
		}
		const colorFree = fills.length > 0 && fills.every((p) => !isDecoded(p, "color"))
		// A gradient bar draws no swatches: only a ramp's color (an Opacity,
		// Saturation or Brightness bar ramps the swatch color) is its own.
		if (!discrete) {
			if (isLead && colorFree) {
				const s = settingOf<string | null>(st.color, legacyOf.color(), null)
				el.color = s
				if (s.value !== null) setColor(g, s.value)
			}
			elements.push(el)
			continue
		}

		// Shape: the lead's form, or a point's own glyph. Never where a form
		// would erase what this legend decodes: a line's dash, length or
		// turn; a point's glyph (a Shape legend). The rectangle and the line
		// segment are always offered besides (Nancy, 2026-12-10): a point's
		// size and turn carry over to them (`reform`), and an Angle legend
		// starts as the chart's own glyph, turned.
		// (A thickness keeps: a shape takes it as its outline.)
		const lineDecodes =
			g === "line" && gParts.some((p) => ["dash", "length", "angle"].some((prop) => isDecoded(p, prop)))
		const turnDecoded = g === "point" && isDecoded("pointFill", "angle")
		if (isLead && !(g === "patch" && patchArranged) && !(g === "point" && shapeDecoded) && !lineDecodes) {
			// An edged patch starts as its rectangle whatever the theme's shape,
			// and only a pick made here re-forms it (a shape stored for the old
			// legend never drew there).
			const edged = g === "patch" && edgedPatch
			const legacy = edged ? null : legacyOf.shape()
			const pick = st.shape !== undefined ? st.shape : legacy
			const auto: SwatchForm = edged ? null : turnDecoded ? marksShape : leadStart
			const chosen = pick != null ? formOfChoice(pick) : auto
			// "Aa" can't turn: a turned legend's text form falls back to the
			// chart's own glyph.
			const value: SwatchForm = turnDecoded && chosen === "text" ? marksShape : chosen
			el.shape = {
				value,
				auto,
				stored: pick != null,
				legacy: legacy != null,
				// The rectangle and the line segment are always offered (Nancy,
				// 2026-12-10), the segment but where it would drop a pattern's
				// tiles.
				options: g === "label" ? "withText" : fills.some((p) => isDecoded(p, "pattern")) ? "filled" : "all",
				note: edged ? "mark" : g === "patch" || (legacyStart && shelfLed) ? "theme" : "mark",
			}
			// Re-formed wherever it isn't the form the composition draws: a
			// patch's rectangle, a point's glyph, a line, "Aa".
			const natural: SwatchForm = g === "patch" ? null : g === "point" ? marksShape : g === "line" ? "line" : "text"
			if (value !== natural) draw.leadForm = value
			if (legacyStart && shelfLed && pick == null && (g === "point" || g === "line")) draw.dropRepeats = true
		} else if (g === "point" && !shapeDecoded) {
			const pick = st.shape
			el.shape = {
				value: pick != null && typeof pick === "number" ? pick : marksShape,
				auto: marksShape,
				stored: pick != null,
				legacy: false,
				options: "glyphs",
				note: "mark",
			}
			if (typeof pick === "number") draw.point = { ...draw.point, shape: pick }
		}

		// The lead drawn as a line or "Aa" has no size or outline to set.
		const leadValue = isLead ? el.shape?.value : undefined
		if (isLead) leadForm = leadValue
		const thin = isLead && el.shape !== undefined && (leadValue === "line" || leadValue === "text")
		// Size: a patch's or a point's, unless Size decodes it; a lead line's
		// while it is drawn as a shape.
		const reformedLine = g === "line" && isLead && el.shape !== undefined && leadValue !== "line" && leadValue !== "text"
		if (!thin && (g === "patch" || (g === "point" && !isDecoded("pointFill", "size")) || reformedLine)) {
			const auto = isLead ? themeSize : (configs.defaultRadius ?? DEFAULT_RADIUS)
			const s = settingOf(st.size, isLead ? legacyOf.size() : null, auto)
			el.size = { ...s, auto }
			if (g === "patch") draw.patch = { ...draw.patch, size: s.value }
			else if (g === "point") draw.point = { ...draw.point, size: s.value }
			else draw.line = { ...draw.line, size: s.value }
			// A point or a line drawn as a rectangle: the patch's size.
			if (isLead && g !== "patch" && leadValue === null) draw.patch = { ...draw.patch, size: s.value }
		}

		// Color: where no variable colors it here.
		if (colorFree && g !== "label") {
			const s = settingOf<string | null>(st.color, isLead ? legacyOf.color() : null, null)
			el.color = s
			if (s.value !== null) setColor(g, s.value)
		} else if (g === "label" && colorFree) {
			const s = settingOf<string | null>(st.color, null, null)
			el.color = s
			if (s.value !== null) setColor(g, s.value)
		}

		// Outline: a patch's or a point's own, where no variable draws it.
		const outlinePart: ModelPart | null =
			g === "point" ? "pointOutline" : g === "patch" ? (fills.includes("violinFill") ? "violinOutline" : "markOutline") : null
		const outlineDecoded =
			outlinePart !== null &&
			(isDecoded(outlinePart, "color") || isDecoded(outlinePart, "thickness") || isDecoded(outlinePart, "opacity"))
		// An edged patch's border is its line, set in the Line group.
		if (!thin && outlinePart && !outlineDecoded && !(g === "patch" && (patchArranged || edgedPatch))) {
			// The outline is part of the mark (Nancy, 2026-12-10): unset, the
			// swatch strokes its fill as the chart does (`outlineFor` in
			// swatchSpec) — a neutral fill in the theme's swatch stroke, never a
			// dark border the marks don't have. A theme that
			// asks for a swatch outline (a width above 0) sets it for every
			// lead. Under the old start the lead keeps the outline its kind of
			// legend always had.
			const fillPart: ModelPart = g === "point" ? "pointFill" : (fills[0] ?? "markFill")
			const colorProp = model.elements.find((e) => e.part === fillPart)?.properties.find((p) => p.property === "color")
			const inkNeutral = !isDecoded(fillPart, "color") && colorProp !== undefined && colorProp.resolved.kind !== "constant"
			const chartWidth = configs.shape?.outlineWidth ?? DEFAULT_SHAPE_CONFIG.outlineWidth
			const themeOutline = (theme.legendSwatchOutlineWidth ?? 0) > 0
			const auto =
				isLead && legacyStart
					? leadOutlineAuto()
					: isLead && themeOutline
						? { width: theme.legendSwatchOutlineWidth ?? 0, color: theme.legendSwatchOutlineColor ?? marksOutline }
						: inkNeutral
							? { width: chartWidth > 0 ? chartWidth : 1, color: theme.legendSwatchStroke ?? DEFAULT_SWATCH_STROKE }
							: { width: chartWidth, color: marksOutline }
			const w = settingOf(st.outlineWidth, isLead ? legacyOf.outlineWidth() : null, auto.width)
			const c = settingOf(st.outlineColor, isLead ? legacyOf.outlineColor() : null, auto.color)
			el.outlineWidth = { ...w, auto: auto.width }
			if (w.value > 0) el.outlineColor = { ...c, auto: auto.color }
			// Drawn from the settings only where stored (or the theme's, or the
			// old start's); else the swatch takes the chart's own.
			if (w.stored || st.outlineColor !== undefined || (isLead && (legacyStart || themeOutline))) {
				const outline = { width: w.value, color: c.value }
				if (g === "patch") draw.patch = { ...draw.patch, outline }
				else draw.point = { ...draw.point, outline }
			}
		}

		// A line's run: where it runs across the swatch — drawn as a line,
		// not along a patch's top edge (or round it as a border), not a stem.
		// An area drawn as the line segment: its line runs across, as a line's.
		const patchAsLine = edgedPatch && lead === "patch" && leadForm === "line"
		const runs =
			g === "line" &&
			(patchAsLine || (!patchArranged && !edgedPatch)) &&
			gParts.some((p) => p !== "rug" && p !== "stem" && p !== "densityOutline") &&
			!gParts.some((p) => isDecoded(p, "length") || isDecoded(p, "angle")) &&
			(!isLead || el.shape === undefined || leadValue === "line")
		if (runs) {
			const s = settingOf<number | null>(st.length, null, null)
			el.length = s
			if (s.value !== null) draw.line = { ...draw.line, length: s.value }
		}
		elements.push(el)
	}
	// Pattern tiles filling a patch no Color colors here: their Background
	// and ink are the legend's own (`patternLegendBgColor` / …InkColor).
	const patternRows =
		discrete && parts.some((p) => GROUP_OF[p] !== undefined && isDecoded(p, "pattern") && !isDecoded(p, "color"))
	if (patternRows && (cfg.patternLegendBgColor != null || cfg.patternLegendInkColor != null))
		draw.pattern = {
			...(cfg.patternLegendBgColor != null ? { bg: cfg.patternLegendBgColor } : {}),
			...(cfg.patternLegendInkColor != null ? { ink: cfg.patternLegendInkColor } : {}),
		}
	const offered = elements.flatMap((e) => [e.shape, e.size, e.color, e.outlineWidth, e.outlineColor, e.length].filter((x) => x !== undefined))
	return {
		key,
		lead,
		elements,
		draw,
		patternRows,
		anyOffered: offered.length > 0 || patternRows,
		changed: offered.some((x) => x?.stored) || (patternRows && (cfg.patternLegendBgColor != null || cfg.patternLegendInkColor != null)),
	}
}
