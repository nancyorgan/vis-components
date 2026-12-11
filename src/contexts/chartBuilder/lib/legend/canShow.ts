/** DECISION 12 (Nancy, 2026-12-09): a menu doesn't offer a "Vary by" the
 *  chart can't draw. A part drawn in ONE look per series can vary only by a
 *  variable that stays the same along each series:
 *  - a line's color — one color per line (a line chart's, a radar's, a
 *    combo's, an area chart's layer edge);
 *  - an area chart's points — one look per layer.
 *  Offered anyway (say, Line color by Sex on lines by Region), the chart
 *  paints each line in its first point's look while the legend lists every
 *  level. The color menus filter by this; the legend test matrix builds
 *  only picks a menu offers. A pick already stored stays listed, so a saved
 *  chart still shows what it holds.
 *
 *  NOT IN EFFECT (Nancy, 2026-12-10). A pick the chart can't show — a
 *  shelf channel's, or a part's stored before the chart became what it
 *  is — stays, but is not in effect (`findNotInEffect`): its row says so (`notInEffectText`),
 *  and the chart, the legend's model and everything else draw as if it
 *  were unset (`withoutNotInEffect`, applied to the encodings and configs
 *  they read: `store/notInEffect.ts`). One rule, asked everywhere:
 *  - a part drawn in one look per series (`PER_SERIES_PARTS`) by a variable
 *    that changes along a series: an area layer's line, points and ring
 *    (Shape, Size, Outline color on the shelf; the parts' own Vary bys), a
 *    line chart's or a combo's line, a radar's outline and body;
 *  - Saturation or Brightness on a flow by a variable naming no node;
 *  - a bar's or a pie slice's data label (one per bar) by a Color or Size
 *    that changes within the bar;
 *  - an area chart's point (one per layer at each category) by a Shape or
 *    a Size, a number too, that changes within the point;
 *  - any Line pick on a chart that draws no line.
 *  Every unit is counted per facet panel (`perPanel`): a panel draws its
 *  own series and bars, so a line named the same in every panel is one
 *  line per panel.
 *
 *  The SHELF's lists leave out a variable the chart can't show (Nancy,
 *  2026-12-10, reversing the morning's "never trim"): `shelfVaryByFilter`,
 *  from the same rules (`shelfRulesOf`) the marking reads. The chart type
 *  still follows the shelf; only a variable that could never show on that
 *  channel, given the rest of the shelf, is left out.
 *
 *  Pure. */

import { fieldsConstantPerSplit } from "../bandVaryBy"
import type { ChannelConfigs } from "../channelConfig"
import type { ChartModeDef } from "../chartModes/types"
import { COLOR_SLOT_DEFS } from "../colorSlots"
import { perPanel } from "../facetEncoding"
import { MODULATION_SLOT_REGISTRY } from "../modulationSlots"
import { OPACITY_SLOT_DEFS } from "../opacitySlots"
import { GROUP_CHANNEL_ORDER } from "../groupEncodings"
import type { DataLabelsEncodings, EncodingChannel, Encodings, FieldType } from "../types"

type Canvas = Pick<ChartModeDef["canvas"], "connectionRole" | "flowGeometry" | "measureAxis" | "mark">
type Row = Readonly<Record<string, unknown>>

/** The variables that split a chart's drawn series, where it draws parts
 *  one look per series; null where it draws none. An area chart's layers
 *  split by every channel AreaPlot groups by (Color, Saturation,
 *  Brightness, Pattern, Opacity; none mapped: ONE layer, whatever
 *  Connection holds). A line chart's, a radar's and a combo's lines split
 *  by Connection (none mapped: no line). */
export const seriesSplitOf = (
	canvas: Pick<Canvas, "connectionRole">,
	encodings: Partial<Pick<Encodings, "hue" | "saturation" | "brightness" | "pattern" | "opacity" | "connection">>
): string[] | null => {
	const role = canvas.connectionRole
	if (role === "layer")
		return [encodings.hue, encodings.saturation, encodings.brightness, encodings.pattern, encodings.opacity]
			.map((e) => e?.field)
			.filter((f): f is string => !!f)
	if (role === "line" || role === "polygon") {
		const c = encodings.connection?.field
		return c ? [c] : null
	}
	return null
}

/** The parts each series draws in one look, by how the chart draws series:
 *  an area layer's edge (its Line and Border), body, points and their ring;
 *  a line's line; a radar's outline and body. */
const PER_SERIES_PARTS: Record<string, ReadonlySet<string>> = {
	layer: new Set(["line", "ownOutline", "body", "pointFill", "pointOutline"]),
	line: new Set(["line"]),
	polygon: new Set(["line", "body"]),
}

/** A line chart's or a combo's Line color by a NUMBER draws along the
 *  line, a gradient through each point's color (Nancy, 2026-12-10;
 *  `renderConnectionLines`), so it may change along a line. A radar's
 *  outline and an area's edge still draw one color per series. */
const colorsAlongLine = (role: string | undefined, slot: string, type: FieldType | undefined): boolean =>
	role === "line" && slot === "line" && type === "quantitative"

const MODULATION_SLOT_DEFS: Record<string, { part: string }> = Object.fromEntries(
	MODULATION_SLOT_REGISTRY.map((d) => [d.key, d])
)


/** A part slot's key in `NotInEffect.picks`: `color:line`,
 *  `opacity:areaPointFill`, `saturation:line`, `thickness:line` (a line's
 *  Thickness Vary by), `thickness:pointOutline` (a point ring's). */
export type PickKey = string

/** Why a pick is not in effect. */
export type NotInEffectReason =
	| { kind: "flow"; nodeFields: string[]; geometry: "ring" | "columns" }
	| { kind: "series"; role: "layer" | "line" | "polygon"; splitFields: string[] }
	/** An area chart's point: one per layer at each category, drawn from the
	 *  first of the rows it gathers. */
	| { kind: "point"; splitFields: string[]; categoryField: string }
	/** A bar's or a pie slice's data label: one per bar (or slice), drawn
	 *  from the first of the rows it gathers. */
	| { kind: "labelled"; mark: "bar" | "slice" }
	/** The Line's pick on a chart that draws no line. */
	| { kind: "noLine" }

export type NotInEffect = {
	shelf: Partial<Record<EncodingChannel, NotInEffectReason>>
	picks: Record<PickKey, NotInEffectReason>
}
export const NOTHING_OFF: NotInEffect = { shelf: {}, picks: {} }

/** A flow's two endpoint columns: its nodes are named by their values. */
export type FlowEnds = { sourceField: string | null; targetField: string | null }

/** A flow shades a node by its NAME (useFlowScaffold's `nodeUnit`): only a
 *  variable that names nodes, the source or the target column, reaches one.
 *  Saturation or Brightness by any other variable shades nothing. */
const FLOW_SHADING: readonly EncodingChannel[] = ["saturation", "brightness"]

/** A bar's (or a pie slice's) data label is one per bar, its color and
 *  size off the first of the rows the bar gathers: the variables those rows
 *  share — the bar's category and every channel that slices it
 *  (`GROUP_CHANNEL_ORDER`). Null where labels aren't one per bar: a combo's
 *  and a histogram's go by other rules. */
const labelUnitOf = (canvas: Canvas, encodings: Encodings, configs: ChannelConfigs): string[] | null => {
	const binned = !!configs.x?.histogram?.enabled || !!configs.y?.histogram?.enabled
	const sliced =
		(canvas.mark === "bar" && canvas.connectionRole === "none" && !binned) ||
		(canvas.mark === "slice" && canvas.connectionRole === "none")
	if (!sliced) return null
	const category =
		canvas.mark === "bar"
			? canvas.measureAxis === "x"
				? encodings.y?.field
				: encodings.x?.field
			: (encodings.x?.field ?? encodings.y?.field)
	return perPanel(
		[category, ...GROUP_CHANNEL_ORDER.map((ch) => encodings[ch]?.field)].filter((f): f is string => !!f),
		encodings
	)
}

/** Which variables the Data Labels' Color and Size rows offer (decision 12,
 *  Nancy 2026-12-10: "that's not a valid encoding"): on a bar's or a slice's
 *  label, those that stay the same within a bar (and the one already
 *  picked, which shows "not in effect"); elsewhere, any. */
export const labelVaryByFilter = (args: {
	canvas: Canvas
	encodings: Encodings
	configs: ChannelConfigs
	rows: ReadonlyArray<Row>
	fields: readonly string[]
}): ((name: string, current?: string | null) => boolean) => {
	const unit = labelUnitOf(args.canvas, args.encodings, args.configs)
	if (!unit) return () => true
	const constant = fieldsConstantPerSplit(args.rows, unit, args.fields)
	return (name, current) => constant.has(name) || name === current
}

/** What a SHELF channel's variable must be for this chart to show it: one
 *  of `names` (a flow's node columns), or one that stays the same within
 *  each `unit` (an area's point, an area's layer). A channel not listed
 *  takes any variable. The one place both the "not in effect" marking and
 *  the shelf's lists (`shelfVaryByFilter`) read. */
type ShelfRule = { reason: NotInEffectReason } & ({ names: readonly string[] } | { unit: readonly string[] })

const shelfRulesOf = (
	canvas: Canvas,
	encodings: Encodings,
	flowEnds: FlowEnds | null
): Partial<Record<EncodingChannel, ShelfRule>> => {
	const rules: Partial<Record<EncodingChannel, ShelfRule>> = {}
	if (canvas.flowGeometry !== undefined && flowEnds) {
		const nodeFields = [...new Set([flowEnds.sourceField, flowEnds.targetField].filter((f): f is string => !!f))]
		for (const ch of FLOW_SHADING)
			rules[ch] = { names: nodeFields, reason: { kind: "flow", nodeFields, geometry: canvas.flowGeometry } }
	}
	if (canvas.connectionRole === "layer") {
		const split = seriesSplitOf(canvas, encodings) ?? []
		// An area's points: one per layer at each category (AreaPlot), its
		// glyph and its size off the first of the rows it gathers — a number
		// on Size too, not their total (Nancy, 2026-12-10: "Size doesn't
		// apply on these dots"). Its ring's color is the layer's.
		const categoryField = canvas.measureAxis === "x" ? encodings.y?.field : encodings.x?.field
		if (categoryField) {
			const point: ShelfRule = {
				unit: perPanel([...split, categoryField], encodings),
				reason: { kind: "point", splitFields: split, categoryField },
			}
			rules.shape = point
			rules.area = point
		}
		rules.outlineHue = { unit: perPanel(split, encodings), reason: { kind: "series", role: "layer", splitFields: split } }
	}
	return rules
}

/** Which variables a shelf channel's list offers (Nancy, 2026-12-10: "leave
 *  it out of the list"): those this chart can show there
 *  (`shelfRulesOf`), and the one already picked, which shows "not in
 *  effect". So the list follows the rest of the shelf: with nothing on
 *  Color an area is one layer, and its points' Shape can't take what
 *  changes across it. */
export const shelfVaryByFilter = (args: {
	canvas: Canvas
	encodings: Encodings
	rows: ReadonlyArray<Row>
	flowEnds: FlowEnds | null
	fields: readonly string[]
}): ((channel: EncodingChannel, name: string, current?: string | null) => boolean) => {
	const rules = shelfRulesOf(args.canvas, args.encodings, args.flowEnds)
	const allowed = new Map<EncodingChannel, ReadonlySet<string>>()
	const byUnit = new Map<string, ReadonlySet<string>>()
	const allowedFor = (channel: EncodingChannel, rule: ShelfRule): ReadonlySet<string> => {
		const known = allowed.get(channel)
		if (known) return known
		let set: ReadonlySet<string>
		if ("names" in rule) set = new Set(rule.names)
		else {
			const key = rule.unit.join("\u0001")
			set = byUnit.get(key) ?? fieldsConstantPerSplit(args.rows, rule.unit, args.fields)
			byUnit.set(key, set)
		}
		allowed.set(channel, set)
		return set
	}
	return (channel, name, current) => {
		const rule = rules[channel]
		return !rule || name === current || allowedFor(channel, rule).has(name)
	}
}

/** The picks this chart can't show (see the file's note). `rows`: the whole
 *  data set's, as every renderer splits series by. */
export const findNotInEffect = (args: {
	canvas: Canvas
	encodings: Encodings
	configs: ChannelConfigs
	rows: ReadonlyArray<Row>
	flowEnds: FlowEnds | null
	/** The Data Labels row's Color and Size. */
	labels?: Partial<Pick<DataLabelsEncodings, "hue" | "size">>
	/** The chart draws a line (`drawnParts(…).line`). Absent: it does. */
	lineDrawn?: boolean
	/** A variable's type, as the chart reads it: a line's color by a number
	 *  draws along the line (`colorsAlongLine`). */
	typeOf?: (name: string) => FieldType
}): NotInEffect => {
	const { canvas, encodings, configs, rows, flowEnds, labels } = args
	const out: NotInEffect = { shelf: {}, picks: {} }

	// A chart that draws no line — a combo's bars with nothing on
	// Connection, a line chart's points alone: the Line's picks, kept from
	// before the chart became what it is, style nothing, and what follows
	// the Line (a combo's points) takes its own default (Nancy, 2026-12-10:
	// "Ignore the leftover"). The whole pick, a single color or level too:
	// the sidebar shows no Line to see or change it by.
	if (args.lineDrawn === false) {
		const noLine: NotInEffectReason = { kind: "noLine" }
		const lineSlots = [
			["color", configs.colorSlots],
			["opacity", configs.opacitySlots],
			["saturation", configs.saturationSlots],
			["brightness", configs.brightnessSlots],
		] as const
		for (const [kind, slots] of lineSlots) if (slots?.line) out.picks[`${kind}:line`] = noLine
		if (configs.connection?.thicknessField) out.picks["thickness:line"] = noLine
	}

	const unit = labelUnitOf(canvas, encodings, configs)
	if (unit && (labels?.hue?.field || labels?.size?.field)) {
		const want = [labels?.hue?.field, labels?.size?.field].filter((f): f is string => !!f)
		const constant = fieldsConstantPerSplit(rows, unit, want)
		const reason: NotInEffectReason = { kind: "labelled", mark: canvas.mark === "bar" ? "bar" : "slice" }
		if (labels?.hue?.field && !constant.has(labels.hue.field)) out.picks["labels:hue"] = reason
		if (labels?.size?.field && !constant.has(labels.size.field)) out.picks["labels:size"] = reason
	}

	// Every variable a pick holds, by the unit it's drawn per (a series, or
	// an area's point), then one pass per unit for which stay the same in it.
	type Unit = { splitFields: readonly string[]; pending: { f: string; mark: () => void }[] }
	const units = new Map<string, Unit>()
	const hold = (splitFields: readonly string[], f: string | null | undefined, mark: () => void) => {
		if (!f) return
		const key = splitFields.join("\u0001")
		const unit = units.get(key) ?? { splitFields, pending: [] }
		units.set(key, unit)
		unit.pending.push({ f, mark })
	}
	const settle = (): NotInEffect => {
		for (const unit of units.values()) {
			const constant = fieldsConstantPerSplit(rows, unit.splitFields, [...new Set(unit.pending.map((p) => p.f))])
			for (const p of unit.pending) if (!constant.has(p.f)) p.mark()
		}
		return out
	}

	// The shelf's channels (`shelfRulesOf`).
	for (const [ch, rule] of Object.entries(shelfRulesOf(canvas, encodings, flowEnds)) as [EncodingChannel, ShelfRule][]) {
		const f = encodings[ch]?.field
		if (!f) continue
		if ("names" in rule) {
			if (!rule.names.includes(f)) out.shelf[ch] = rule.reason
		} else
			hold(rule.unit, f, () => {
				out.shelf[ch] = rule.reason
			})
	}

	// The parts' own picks, drawn one look per series.
	const role = canvas.connectionRole
	const split = seriesSplitOf(canvas, encodings)
	if (split === null || (role !== "layer" && role !== "line" && role !== "polygon")) return settle()
	const parts = PER_SERIES_PARTS[role] ?? new Set<string>()
	const reason: NotInEffectReason = { kind: "series", role, splitFields: split }
	const unitOfSeries = perPanel(split, encodings)
	const held = { add: (f: string | null | undefined, mark: () => void) => hold(unitOfSeries, f, mark) }
	const slotKinds = [
		["color", configs.colorSlots, COLOR_SLOT_DEFS],
		["opacity", configs.opacitySlots, OPACITY_SLOT_DEFS],
		["saturation", configs.saturationSlots, MODULATION_SLOT_DEFS],
		["brightness", configs.brightnessSlots, MODULATION_SLOT_DEFS],
	] as const
	for (const [kind, slots, defs] of slotKinds)
		for (const [key, slot] of Object.entries(slots ?? {})) {
			const part = (defs as Record<string, { part: string } | undefined>)[key]?.part
			if (!part || !parts.has(part)) continue
			const field = (slot as { field?: string | null } | undefined)?.field
			if (kind === "color" && field && colorsAlongLine(role, key, args.typeOf?.(field))) continue
			held.add(field, () => {
				out.picks[`${kind}:${key}`] = reason
			})
		}
	held.add(configs.connection?.thicknessField, () => {
		out.picks["thickness:line"] = reason
	})
	if (role === "layer")
		held.add(configs.shape?.outlineWidthField, () => {
			out.picks["thickness:pointOutline"] = reason
		})
	return settle()
}

const SLOT_GROUPS = {
	color: "colorSlots",
	opacity: "opacitySlots",
	saturation: "saturationSlots",
	brightness: "brightnessSlots",
} as const

/** The encodings and configs with every pick not in effect taken out, so
 *  whatever reads them draws as if it were unset: a shelf channel unmapped,
 *  a part's slot back on Auto, a thickness Vary by back to one width. */
export const withoutNotInEffect = (
	encodings: Encodings,
	configs: ChannelConfigs,
	off: NotInEffect
): { encodings: Encodings; configs: ChannelConfigs } => {
	const shelf = Object.keys(off.shelf) as EncodingChannel[]
	const picks = Object.keys(off.picks)
	if (shelf.length === 0 && picks.length === 0) return { encodings, configs }
	const enc = { ...encodings }
	for (const ch of shelf) enc[ch] = { ...enc[ch], field: null } as never
	let cfg: ChannelConfigs = configs
	for (const pick of picks) {
		const [kind, key] = pick.split(":") as [string, string]
		// The Data Labels row's, in `labelsWithoutNotInEffect`.
		if (kind === "labels") continue
		if (kind === "thickness") {
			if (key === "line") cfg = { ...cfg, connection: { ...cfg.connection, thicknessField: null } as ChannelConfigs["connection"] }
			else cfg = { ...cfg, shape: { ...cfg.shape, outlineWidthField: null } as ChannelConfigs["shape"] }
			continue
		}
		const group = SLOT_GROUPS[kind as keyof typeof SLOT_GROUPS]
		const { [key]: _gone, ...rest } = (cfg[group] ?? {}) as Record<string, unknown>
		cfg = { ...cfg, [group]: rest }
	}
	return { encodings: enc, configs: cfg }
}

/** The Data Labels row's encodings with its Color or Size taken out where
 *  they are not in effect. */
export const labelsWithoutNotInEffect = <L extends Partial<Pick<DataLabelsEncodings, "hue" | "size">>>(
	labels: L,
	off: NotInEffect
): L => {
	const hue = off.picks["labels:hue"] !== undefined
	const size = off.picks["labels:size"] !== undefined
	if (!hue && !size) return labels
	return {
		...labels,
		...(hue ? { hue: { field: null } } : {}),
		...(size ? { size: { field: null } } : {}),
	}
}

/** What a row not in effect says, in plain words. */
export const notInEffectText = (reason: NotInEffectReason, field: string): string => {
	if (reason.kind === "noLine") return "Not in effect: this chart draws no line."
	if (reason.kind === "flow")
		return `Not in effect on a ${reason.geometry === "ring" ? "chord" : "sankey"}: its nodes are named by ${reason.nodeFields.join(" and ")}, not ${field}.`
	if (reason.kind === "labelled")
		return `Not in effect: each ${reason.mark === "bar" ? "bar" : "slice"} has one label, and ${field} changes within one.`
	if (reason.kind === "point")
		return `Not in effect: an area draws one point per ${reason.splitFields.length > 0 ? "layer at each " : ""}${reason.categoryField}, and ${field} changes within one.`
	if (reason.role === "layer")
		return reason.splitFields.length === 0
			? `Not in effect: with nothing on Color this area chart draws one layer, and ${field} changes within it.`
			: `Not in effect: each area layer is drawn one way, and ${field} changes within a layer.`
	return reason.role === "polygon"
		? `Not in effect: each radar series is drawn one way, and ${field} changes along a series.`
		: `Not in effect: each line is drawn one way, and ${field} changes along a line.`
}

/** Which variables a color slot's "Vary by" offers (decision 12): for a
 *  part drawn in one look per series, those constant along each series
 *  (and the one already picked); for every other slot, any. */
export const slotVaryByFilter = (args: {
	slot: string
	canvas: Pick<Canvas, "connectionRole">
	encodings: Partial<
		Pick<Encodings, "hue" | "saturation" | "brightness" | "pattern" | "opacity" | "connection" | "facet" | "facetRow" | "facetCol">
	>
	rows: ReadonlyArray<Row>
	fields: readonly string[]
	/** A variable's type: a line chart's Line color offers every number
	 *  (`colorsAlongLine`). */
	typeOf?: (name: string) => FieldType
	/** What the "Vary by" sets: a color (the default), or the part's
	 *  thickness, which a number doesn't draw along the line. */
	property?: "color" | "thickness"
}): ((name: string, current?: string | null) => boolean) => {
	const part = COLOR_SLOT_DEFS[args.slot as keyof typeof COLOR_SLOT_DEFS]?.part
	const role = args.canvas.connectionRole
	const split = seriesSplitOf(args.canvas, args.encodings)
	if (!part || split === null || !role || !PER_SERIES_PARTS[role]?.has(part)) return () => true
	const constant = fieldsConstantPerSplit(args.rows, perPanel(split, args.encodings), args.fields)
	const along = (args.property ?? "color") === "color"
	return (name, current) =>
		constant.has(name) || name === current || (along && colorsAlongLine(role, args.slot, args.typeOf?.(name)))
}

/** A flow's ribbon takes its SOURCE node's color, so a shading reaches the
 *  ribbons only where it shades the source nodes: by the source column, or
 *  on a chord (one ring of nodes, each a source and a target) by either
 *  column. A sankey's target column shades its right-hand nodes only. */
export const flowRibbonShaded = (args: {
	field: string | null | undefined
	canvas: Pick<ChartModeDef["canvas"], "flowGeometry">
	flowEnds: FlowEnds | null
}): boolean => {
	const { field, canvas, flowEnds } = args
	if (!field || !flowEnds) return false
	if (field === flowEnds.sourceField) return true
	return canvas.flowGeometry === "ring" && field === flowEnds.targetField
}
