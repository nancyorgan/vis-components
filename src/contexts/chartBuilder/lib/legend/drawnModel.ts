/** THE DRAWN MODEL: what the chart paints now — each element (a part of the
 *  chart: the bars, the line, the points on it, an area's body, a stem, an
 *  interval's bar), each with the properties a "Vary by" can style, each
 *  property with its source (one look, a variable, or another part's look
 *  it follows).
 *
 *  The legend's rules read it (APPLICATION.md §8; Nancy's model,
 *  2026-12-09): a property VARIES when its source, follow links walked, is
 *  a variable — a "Vary by" dropdown holds a variable, or the part borrows
 *  a variable's look (an Auto Line in Color's colors). What varies gets a
 *  legend; what doesn't, none.
 *
 *  It is built from what the menus and renderers already read, with no
 *  table of its own: which elements draw is `drawnParts`; which properties
 *  an element has, and which dropdown owns each, are the menus' sections
 *  (`colorSections`, `opacitySections`, `modulationSections`,
 *  `sizeSections`) and the shelf channels; each source is the render
 *  configs, with the parts table's follow links (`inherit.of`) for an Auto.
 *  A part added to `PART_TARGETS` therefore appears here with no further
 *  wiring.
 *
 *  `legendVsChart`'s sibling test (`drawnModel.smoke.test.tsx`) checks the
 *  model against the canvas for every chart in the matrix: the elements are
 *  exactly the parts the chart tagged as painted, and a property varies
 *  exactly where the canvas paints that part in more than one look.
 *
 *  Not yet here: data labels the user adds to other charts (they join with
 *  their legends, decision 13), and each source's looks (the swatch
 *  composition reads them, stage 4).
 *
 *  Pure: no React, no DOM types. */

import type { ChannelConfigs, ColorSlotKey, PatternOverride } from "../channelConfig"
import {
	colorSections,
	drawnParts,
	modulationSections,
	opacitySections,
	ownParts,
	sizeSections,
	type DrawnParts,
	type PartsContext,
	type SizeSection,
} from "../markParts"
import { legendChannelHiddenByDefault } from "../labelsConfig"
import type { FollowedPart, TargetContext } from "../partTargets"
import { patternMenu } from "../patternMenu"
import { ALL_SHADING, RADAR_LINE_INHERIT, type SeriesShading } from "../radarLineSlot"
import { flowRibbonShaded, type FlowEnds } from "./canShow"
import type { DataLabelsEncodings } from "../types"
import type { ModelPart } from "./partTags"
import {
	CONSTANT,
	colorSlotSource,
	encodingSource,
	encodingVariable,
	levelSlotSource,
	lineColorSource,
	resolveSource,
	thicknessSource,
	type Property,
	type Source,
	type VariableRef,
} from "./sources"

export type { Property, Source, VariableRef } from "./sources"

/** The "Vary by" dropdown that owns a property: the key of its legend
 *  entry and its "Legends shown" box (rule 5). Built from constants only,
 *  never from user values, so it is safe as a saved key.
 *  - a shelf channel: its name (`hue`, `outlineHue`, `shape`, `area`, …);
 *  - a part's own menu row: `<menu>:<target key>` (`color:line`,
 *    `opacity:stem`, `saturation:areaPointFill`);
 *  - a thickness: `thickness:<kind>` (`thickness:line`);
 *  - a line's dash by series: `dash:line`. */
export type EntryKey = string

/** Whether a varying property gets a legend (rule 10): `on`; `offByDefault`
 *  (a layout's Size — the diagram already shows the magnitudes — with its
 *  "Legends shown" box to turn it on); `never` (a bar's Length, a pie's
 *  Angle: the axis or the slice already says it). */
export type LegendPolicy = "on" | "offByDefault" | "never"

export type DrawnProperty = {
	property: Property
	/** As stored or defaulted. */
	source: Source
	/** Follow links walked: never `follows`. */
	resolved: Exclude<Source, { kind: "follows" }>
	/** The dropdown that owns it; null where its menu row offers no "Vary
	 *  by" (one level only). */
	varyBy: EntryKey | null
	/** The dropdown whose variable it shows: its own where that holds the
	 *  variable; where it follows another part, the dropdown at the end of
	 *  the links (an Auto Line in Color's colors shows `hue`'s). Null where
	 *  it doesn't vary, or no dropdown sets what it shows. */
	decodedBy: EntryKey | null
	/** The menu row's target it is set in — a color, opacity or shading
	 *  slot (`line`, `stem`, `areaPointFill`), a thickness's stroke — where
	 *  the renderers read its look from; null for a shelf channel's. */
	target: string | null
	policy: LegendPolicy
}

/** What the Swatch panel groups an element's settings under (rule 9). */
export type SwatchGroup = "patch" | "line" | "point" | "label"

/** How an element is drawn. */
export type ElementForm = "patch" | "outline" | "line" | "glyph" | "tick" | "text"

export type DrawnElement = {
	part: ModelPart
	group: SwatchGroup
	form: ElementForm
	properties: DrawnProperty[]
}

export type DrawnModel = {
	elements: DrawnElement[]
	/** The variable that splits the drawn series: an area chart's layers
	 *  (Color), a line chart's or a radar's lines (Connection). */
	series: VariableRef | null
}

/** A property varies: its source, follow links walked, is a variable. */
export const varies = (p: DrawnProperty): boolean => p.resolved.kind === "variable"

/** Everything the model is built from: the chart as the menus see it (with
 *  its STORED configs, as the sidebar asks), and the RENDER configs the
 *  renderers draw from (`renderChannelConfigsAtom`). */
export type ModelContext = {
	parts: PartsContext
	render: ChannelConfigs
	/** The Data Labels row's encodings (their Color and Size). */
	labels?: Pick<DataLabelsEncodings, "hue" | "size"> & { value?: Pick<DataLabelsEncodings["value"], "field" | "multiField" | "fields"> }
	/** What the data decides (`modelFactsAtom`); `NO_FACTS` when not given. */
	facts?: ModelFacts
}

/** The rules the model reads that the DATA decides, each from the function
 *  its renderer asks too. */
export type ModelFacts = {
	/** The marks' shadings that reach a radar series' outline and body
	 *  (`radarSeriesShading`). */
	seriesShading: SeriesShading
	/** A flow's endpoint columns (`resolveFlowEndpoints`); null on any
	 *  other chart. */
	flowEnds: FlowEnds | null
}
export const NO_FACTS: ModelFacts = { seriesShading: ALL_SHADING, flowEnds: null }

const FORM: Record<ModelPart, { group: SwatchGroup; form: ElementForm }> = {
	markFill: { group: "patch", form: "patch" },
	markOutline: { group: "patch", form: "outline" },
	ribbon: { group: "patch", form: "patch" },
	body: { group: "patch", form: "patch" },
	line: { group: "line", form: "line" },
	pointFill: { group: "point", form: "glyph" },
	pointOutline: { group: "point", form: "outline" },
	stem: { group: "line", form: "line" },
	intervalFill: { group: "patch", form: "patch" },
	intervalLine: { group: "line", form: "line" },
	regressionLine: { group: "line", form: "line" },
	regressionBand: { group: "patch", form: "patch" },
	violinFill: { group: "patch", form: "patch" },
	violinOutline: { group: "patch", form: "outline" },
	densityFill: { group: "patch", form: "patch" },
	densityOutline: { group: "line", form: "line" },
	rug: { group: "line", form: "tick" },
	segment: { group: "line", form: "line" },
	label: { group: "label", form: "text" },
}

/** The order elements are listed in: `PART_ORDER`, with a scatter's
 *  segments where its points would be and data labels last. */
const ELEMENT_ORDER: readonly ModelPart[] = [
	"markFill",
	"markOutline",
	"ribbon",
	"line",
	"body",
	"segment",
	"pointFill",
	"pointOutline",
	"stem",
	"intervalFill",
	"intervalLine",
	"regressionLine",
	"regressionBand",
	"violinFill",
	"violinOutline",
	"densityFill",
	"densityOutline",
	"rug",
	"label",
]

/** The parts the chart paints now. Each is a tag the renderers put on what
 *  they paint (`partTags`), so the canvas test can hold this list to them. */
export const drawnElementParts = (
	ctx: PartsContext,
	parts: DrawnParts = drawnParts(ctx),
	/** The Data Labels row draws labels (its Value names a variable). */
	userLabels = false
): ModelPart[] => {
	const { modeDef } = ctx
	const own = ownParts(modeDef)
	const out = new Set<ModelPart>()
	if (parts.marks) {
		if (parts.segments) out.add("segment")
		else if (own.fill === "markFill") {
			out.add("markFill")
			if (parts.outline) out.add("markOutline")
		}
	}
	// The point markers: a scatter's or a line chart's marks, the points on
	// an area's edge, a radar's, a combo's line, a map's dots and bubbles, a
	// Segment's ends.
	if (parts.points || parts.endsOnly) {
		out.add("pointFill")
		out.add("pointOutline")
	}
	if (parts.line) out.add("line")
	if (parts.body) out.add("body")
	if (parts.stems) out.add("stem")
	if (parts.intervalFill) out.add("intervalFill")
	if (parts.intervalLine) out.add("intervalLine")
	if (parts.violin) {
		out.add("violinFill")
		out.add("violinOutline")
	}
	if (parts.rug) out.add("rug")
	if (modeDef.canvas.flowGeometry !== undefined) out.add("ribbon")
	if (layoutLabels(modeDef.canvas) || userLabels) out.add("label")
	// The overlays a menu row is offered for exactly while they draw.
	for (const s of colorSections(ctx))
		if (s.kind === "slot")
			for (const p of ["regressionLine", "regressionBand", "densityFill", "densityOutline"] as const)
				if (s.part === p) out.add(p)
	return ELEMENT_ORDER.filter((p) => out.has(p))
}

/** The chart's layout names its own nodes: a hierarchy's or a flow's
 *  (`areaRole` "layoutRadius" / "proportional"). */
const layoutLabels = (canvas: PartsContext["modeDef"]["canvas"]): boolean =>
	canvas.areaRole === "layoutRadius" || canvas.areaRole === "proportional"

/** The variable that splits the series: an area chart's layers go by Color
 *  (else by Connection), a line chart's and a radar's lines by Connection. */
export const seriesVariable = (ctx: PartsContext): VariableRef | null => {
	const { modeDef, encodings } = ctx
	const role = modeDef.canvas.connectionRole
	// An area chart keys a layer's own picks (Line colors, thickness per
	// level) by its Color value (AreaPlot's `groupKey`); Connection splits
	// no layer.
	if (role === "layer") return encodingVariable(encodings.hue)
	if (role === "line" || role === "polygon") return encodingVariable(encodings.connection)
	return null
}

const targetContextOf = ({ modeDef, encodings, configs, interval, overlay }: PartsContext): TargetContext => ({
	canvas: modeDef.canvas,
	encodings,
	configs,
	intervalDrawAs: interval?.drawAs ?? null,
	computedOverlay: overlay,
})

/** The thickness a Size section edits, as a source. */
const thicknessOf = (kind: SizeSection["kind"], render: ChannelConfigs, series: VariableRef | null): Source => {
	const shape = render.shape
	switch (kind) {
		case "outline":
			return thicknessSource({
				field: shape?.outlineWidthField,
				measureSource: shape?.outlineWidthMeasureSource,
				byValue: undefined,
			})
		case "line":
			return thicknessSource({
				field: render.connection?.thicknessField,
				byValue: render.connection?.thicknessByValue,
				series,
			})
		case "segment":
			return thicknessSource({ field: render.length?.segmentThicknessField, byValue: undefined })
		case "intervalLine":
			return thicknessSource({
				field: shape?.intervalLineWidthField,
				measureSource: shape?.intervalLineWidthMeasureSource,
				byValue: undefined,
			})
		default:
			return CONSTANT
	}
}

const THICKNESS_ENTRY: Partial<Record<SizeSection["kind"], EntryKey>> = {
	outline: "thickness:outline",
	line: "thickness:line",
	segment: "thickness:segment",
	intervalLine: "thickness:intervalLine",
}

/** Modulation slots whose part takes its followed color UNSHADED: a combo's
 *  points (`comboPointFillResolver` reads the line's color chain, not its
 *  shading) and a regression's line and band (RegressionLayer reads the hue
 *  scale directly). Their own Saturation / Brightness slots still shade. */
const SHADING_NOT_PASSED: ReadonlySet<string> = new Set(["comboPointFill", "regressionStroke", "regressionCiFill"])

/** Build the drawn model of a chart. */
export const buildDrawnModel = ({ parts: ctx, render, labels, facts = NO_FACTS }: ModelContext): DrawnModel => {
	const { seriesShading, flowEnds } = facts
	const { modeDef, encodings, configs: stored } = ctx
	const drawn = drawnParts(ctx)
	const own = ownParts(modeDef)
	const series = seriesVariable(ctx)
	const tctx = targetContextOf(ctx)
	// The marks' own fill, as an element: a scatter's segments where they
	// are drawn in its points' place.
	const ownFill: ModelPart = drawn.segments ? "segment" : own.fill

	type Row = { source: Source; varyBy: EntryKey | null; target: string | null; policy: LegendPolicy }
	// Every (part, property) any menu offers, drawn or not: a follow link may
	// point at a part that isn't drawn (an area's Line follows its layer's
	// fill under Fill "Line").
	const rows = new Map<string, Row>()
	/** Parts whose color follows Color through a slot the render configs
	 *  seed (`withColorSlotDefaults`): the color follows, the shading not. */
	const seededFollow = new Set<ModelPart>()
	const keyOf = (part: ModelPart, property: Property) => `${part}:${property}`
	const set = (
		part: ModelPart,
		property: Property,
		row: Omit<Row, "policy" | "target"> & { policy?: LegendPolicy; target?: string }
	) => {
		if (!rows.has(keyOf(part, property))) rows.set(keyOf(part, property), { policy: "on", target: null, ...row })
	}
	const follow = (of: FollowedPart, property: Property = "color"): Source => ({
		kind: "follows",
		part: of === "ownFill" ? ownFill : of,
		property,
	})

	// --- Color ---------------------------------------------------------------
	const hueField = encodings.hue?.field ?? null
	// The marks' own fill is Color's, drawn or not: a part following it (an
	// overlay's Auto, a pure density curve's) follows Color.
	set(ownFill, "color", { source: encodingSource(encodings.hue), varyBy: "hue" })
	for (const s of colorSections(ctx)) {
		const part: ModelPart = s.part === own.fill && s.kind === "fill" ? ownFill : s.part
		if (s.kind === "fill") set(part, "color", { source: encodingSource(encodings.hue), varyBy: "hue" })
		else if (s.kind === "outline")
			set(part, "color", { source: encodingSource(encodings.outlineHue), varyBy: "outlineHue" })
		else if (s.kind === "areaLine")
			// An area's Line: the line chain, else its layer's fill.
			set(part, "color", {
				source: lineColorSource({ render, series, fallback: follow("ownFill") }),
				varyBy: "color:line",
				target: "line",
			})
		else {
			const key: ColorSlotKey = s.def.key
			const varyBy = s.def.acceptsFieldMapping ? `color:${key}` : null
			const storedSlot = stored.colorSlots?.[key]
			const renderSlot = render.colorSlots?.[key]
			// A slot left on Auto that the render configs default to Color's
			// variable follows Color (decision 1b: "(follows Color)").
			const followsColor =
				!storedSlot && !!renderSlot?.field && renderSlot.field === hueField && part !== ownFill
			const inheritOf = s.def.inherit?.of(tctx) ?? null
			let source: Source
			if (key === "line") {
				const radar = s.radarLine ? RADAR_LINE_INHERIT.of(tctx) : null
				source = lineColorSource({ render, series, fallback: radar ? follow(radar) : CONSTANT })
			} else if (followsColor) {
				source = follow("ownFill")
				seededFollow.add(part)
			} else if (storedSlot || renderSlot) source = colorSlotSource(renderSlot ?? storedSlot) ?? CONSTANT
			else source = inheritOf ? follow(inheritOf) : CONSTANT
			set(part, "color", { source, varyBy, target: key })
		}
	}
	// A flow's ribbons take their source node's fill.
	if (modeDef.canvas.flowGeometry !== undefined) {
		set("ribbon", "color", { source: follow("markFill"), varyBy: null })
		set("ribbon", "pattern", { source: follow("markFill", "pattern"), varyBy: null })
		// …shaded as their SOURCE node is (they reuse its fill): only by a
		// variable that shades the source nodes (`flowRibbonShaded`).
		for (const property of ["saturation", "brightness"] as const) {
			const shaded = flowEnds === null || flowRibbonShaded({ field: encodings[property]?.field, canvas: modeDef.canvas, flowEnds })
			set("ribbon", property, { source: shaded ? follow("markFill", property) : CONSTANT, varyBy: null })
		}
	}

	// --- Opacity -------------------------------------------------------------
	// Untouched, a few parts take another's opacity: a radar polygon's
	// level multiplies its series' own (the points'), and a combo's points
	// fade with its bars (they draw through the marks' pipeline).
	const OPACITY_FOLLOWS: Partial<Record<string, FollowedPart>> = { polygonFill: "ownFill", comboPointFill: "markFill" }
	// A flow's nodes read their own target, not the Opacity row.
	if (drawn.fillOpacity) set(ownFill, "opacity", { source: encodingSource(encodings.opacity), varyBy: "opacity" })
	for (const s of opacitySections(ctx)) {
		if (s.kind === "fill") continue
		const part: ModelPart = s.part === own.fill ? ownFill : s.part
		const slot = stored.opacitySlots?.[s.def.key]
		const follows = OPACITY_FOLLOWS[s.def.key]
		// A stored level is the part's own opacity (BarPlot: a combo's points
		// follow the bars only while nothing is stored), except where the
		// chart MULTIPLIES it into the followed one (a radar polygon's fill).
		const keepsFollowing = follows !== undefined && (!slot || s.def.key === "polygonFill")
		set(part, "opacity", {
			source: slot?.field
				? (levelSlotSource(slot) ?? CONSTANT)
				: keepsFollowing && follows
					? follow(follows, "opacity")
					: (levelSlotSource(slot) ?? CONSTANT),
			varyBy: s.def.acceptsFieldMapping && !s.hideVaryBy ? `opacity:${s.def.key}` : null,
			target: s.def.key,
		})
	}

	// --- Saturation / Brightness --------------------------------------------
	for (const s of modulationSections(ctx))
		for (const property of ["saturation", "brightness"] as const) {
			if (s.kind === "fill") {
				set(ownFill, property, { source: encodingSource(encodings[property]), varyBy: property })
				continue
			}
			const part: ModelPart = s.part === own.fill ? ownFill : s.part
			const slots = property === "saturation" ? stored.saturationSlots : stored.brightnessSlots
			const level = levelSlotSource(slots?.[s.def.key])
			// Untouched, a part whose color follows another's takes that
			// part's shading with it where the renderer hands the shaded color
			// along: an area's edge its layer's, an Auto point its edge's, a
			// radar's outline its points' or body's, an untouched radar body
			// its points'. Not where the follow is a slot the render configs
			// seed on Color (a violin, an interval, a radar body on the theme's
			// fill palette): the renderer resolves that slot's own color and
			// shades it by its own slots only. Nor a combo's points or a
			// regression's line and band, which take their color unshaded.
			const color = rows.get(keyOf(part, "color"))?.source
			// A radar's outline and body are one per series: they take only a
			// shading that stays the same along it (`radarSeriesShading`).
			const perSeries = modeDef.canvas.connectionRole === "polygon" && (part === "line" || part === "body")
			const passesShading =
				color?.kind === "follows" &&
				!seededFollow.has(part) &&
				!SHADING_NOT_PASSED.has(s.def.key) &&
				(!perSeries || seriesShading[property])
			set(part, property, {
				source: level ?? (passesShading && color ? { ...color, property } : CONSTANT),
				varyBy: s.def.acceptsFieldMapping === false ? null : `${property}:${s.def.key}`,
				target: s.def.key,
			})
		}

	// --- Thickness -----------------------------------------------------------
	for (const s of sizeSections(ctx)) {
		const part: ModelPart = s.kind === "segment" ? "segment" : s.part
		set(part, "thickness", {
			source: s.varyBy ? thicknessOf(s.kind, render, series) : CONSTANT,
			varyBy: s.varyBy ? (THICKNESS_ENTRY[s.kind] ?? null) : null,
			target: s.kind,
		})
	}

	// --- The shelf's other channels -----------------------------------------
	const { canvas, legend } = modeDef
	if (drawn.glyphs) set("pointFill", "shape", { source: encodingSource(encodings.shape), varyBy: "shape" })
	if (drawn.points && canvas.areaRole === "mark")
		set("pointFill", "size", { source: encodingSource(encodings.area), varyBy: "area" })
	else if (drawn.sized)
		// The layout's sizes: the diagram already shows them (rule 10).
		set(own.fill, "size", {
			source: encodingSource(encodings.area),
			varyBy: "area",
			policy: legendChannelHiddenByDefault("area", legend) ? "offByDefault" : "on",
		})
	if (encodings.length?.field)
		set(ownFill, "length", {
			source: encodingSource(encodings.length),
			varyBy: "length",
			policy: legend.hideLengthInThisMode ? "never" : "on",
		})
	if (encodings.angle?.field)
		set(ownFill, "angle", {
			source: encodingSource(encodings.angle),
			varyBy: "angle",
			policy: legend.hideAngleInThisMode ? "never" : "on",
		})
	// --- Pattern: a fill's tiles, a line's dash -----------------------------
	// What the Pattern row styles depends on the chart (`patternMenu`): the
	// marks' tiles with no line; a line's dash, by Pattern's variable (else
	// by series where dashes are picked per line), once a line is drawn —
	// there a fill's tiles are opt-in per level, so they vary only where a
	// level has one; a scatter's segments' dash.
	const pattern = encodingVariable(encodings.pattern)
	const patternSource: Source = pattern ? { kind: "variable", variable: pattern } : CONSTANT
	const picked = (overrides: Record<string, PatternOverride> | undefined) =>
		Object.values(overrides ?? {}).some((o) => o !== "none")
	const menu = patternMenu(ctx, pattern !== null)
	const pat = stored.pattern
	for (const sec of menu.sections) {
		switch (sec.kind) {
			case "fill":
				set(sec.part === own.fill ? ownFill : sec.part, "pattern", {
					source: menu.mode === "fill" || (pattern && picked(pat?.overrides)) ? patternSource : CONSTANT,
					varyBy: "pattern",
				})
				break
			case "lineDash": {
				const perSeries = Object.keys(render.connection?.dashPatterns ?? {}).length > 0
				set("line", "dash", {
					source: pattern ? patternSource : perSeries && series ? { kind: "variable", variable: series } : CONSTANT,
					varyBy: "pattern",
				})
				break
			}
			case "segmentDash":
				set("segment", "dash", { source: patternSource, varyBy: "pattern" })
				break
			case "polygonFill":
				// Its own picks (`polygonOverrides`): the legend tiles it with the
				// polygon's resolver (`target`).
				set("body", "pattern", {
					source: pattern && picked(pat?.polygonOverrides) ? patternSource : CONSTANT,
					varyBy: "pattern",
					target: "polygonFill",
				})
				break
			case "areaPointFill":
				set("pointFill", "pattern", {
					source: pattern && picked(pat?.areaPointOverrides) ? patternSource : CONSTANT,
					varyBy: "pattern",
					target: "areaPointFill",
				})
				break
			case "violinFill": {
				// Its own "Vary by" (Auto = Pattern's variable), opt-in per level.
				const field = pat?.violinField === undefined ? (encodings.pattern?.field ?? null) : pat.violinField
				set("violinFill", "pattern", {
					source: field && picked(pat?.violinOverrides) ? { kind: "variable", variable: { kind: "field", name: field } } : CONSTANT,
					varyBy: "pattern:violinFill",
				})
				break
			}
			default:
				break
		}
	}

	// --- A combo's points share the bars' shelf styling ---------------------
	// The points over a combo's bars draw through the marks' own pipeline:
	// the bars' Outline color rings them, their Opacity fades them, and —
	// with no line — their Pattern tiles them.
	if (modeDef.canvas.mark === "bar" && modeDef.canvas.connectionRole === "line") {
		set("pointOutline", "color", { source: follow("markOutline"), varyBy: null })
		if (menu.mode === "fill") set("pointFill", "pattern", { source: follow("markFill", "pattern"), varyBy: null })
	}

	// --- Data labels -----------------------------------------------------------
	// A layout names its nodes itself (a treemap's tiles, a sunburst's arcs,
	// a flow's nodes): those labels are drawn whatever the Data Labels row
	// holds; on any other chart they draw once its Value names a variable.
	// Their color is Data Labels → Color's.
	const value = labels?.value
	const userLabels = !!value?.field || (value?.multiField === true && (value.fields?.length ?? 0) > 0)
	if (layoutLabels(modeDef.canvas) || userLabels)
		set("label", "color", {
			source: encodingSource(labels?.hue),
			varyBy: "label:color",
			// Starts off in every chart (`legendChannelHiddenByDefault`).
			policy: legendChannelHiddenByDefault("label:color", modeDef.legend) ? "offByDefault" : "on",
		})

	// --- The elements --------------------------------------------------------
	const lookup = (part: ModelPart, property: Property): Source | undefined => rows.get(keyOf(part, property))?.source
	// The dropdown at the end of a property's follow links.
	const decodedBy = (row: Row): EntryKey | null => {
		const seen = new Set<string>()
		let r: Row | undefined = row
		while (r && r.source.kind === "follows") {
			const k = keyOf(r.source.part, r.source.property)
			if (seen.has(k)) return null
			seen.add(k)
			r = rows.get(k)
		}
		return r?.source.kind === "variable" ? r.varyBy : null
	}
	const elements: DrawnElement[] = drawnElementParts(ctx, drawn, userLabels).map((part) => {
		const properties: DrawnProperty[] = []
		for (const [key, row] of rows) {
			const [p, property] = key.split(":") as [ModelPart, Property]
			if (p !== part) continue
			properties.push({ property, ...row, resolved: resolveSource(row.source, lookup), decodedBy: decodedBy(row) })
		}
		return { part, ...FORM[part], properties }
	})
	return { elements, series }
}

/** The model's elements, by part. */
export const elementOf = (model: DrawnModel, part: ModelPart): DrawnElement | undefined =>
	model.elements.find((e) => e.part === part)
