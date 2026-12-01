import type { EncodingChannel, FieldType } from "./channelNames"

/** Pure, component-free channel metadata. Options-panel lookups live on
 * the components side (`components/sidebar/channelOptions/channelPanels`)
 * so lib stays React-free and importing this metadata never pulls the
 * sidebar tree (panel components import types, so having them in this
 * module would also form a cycle). */
export type ChannelDef = {
	id: EncodingChannel
	label: string
	accepts: readonly FieldType[]
	conflictsWith?: readonly EncodingChannel[]
	legendCandidate: boolean
	legendOrder?: number
	shelfOrder: number
}

const ALL: readonly FieldType[] = [
	"quantitative",
	"categorical",
	"temporal",
	"ordinal",
]
const QUANTITATIVE_LIKE: readonly FieldType[] = ["quantitative", "ordinal"]
const DISCRETE_LIKE: readonly FieldType[] = ["categorical", "ordinal"]

/** Single source of truth for encoding-channel metadata. Adding a channel is
 * one entry here (plus one entry in `CHANNEL_PANELS` in
 * `components/sidebar/channelOptions/channelPanels` for the options-panel
 * component); the sidebar shelf order, legend order,
 * field-type compatibility, and mutual-exclusion rules all derive from this
 * record. */
export const CHANNELS: Record<EncodingChannel, ChannelDef> = {
	x: {
		id: "x",
		label: "X position",
		accepts: ALL,
		legendCandidate: false,
		shelfOrder: 0,
	},
	y: {
		id: "y",
		label: "Y position",
		accepts: ALL,
		legendCandidate: false,
		shelfOrder: 1,
	},
	r: {
		id: "r",
		label: "R position",
		accepts: ALL,
		// Length: a radar (r + angle) places each mark BY its r value, and the
		// radar renderer draws no segment length — so the shelf de-emphasizes
		// Length while R is mapped and mapping it pops the override dialog
		// (clearing R), rather than letting an inert Length ride along.
		conflictsWith: ["x", "y", "length"],
		legendCandidate: false,
		shelfOrder: 1.5,
	},
	// Faceting is ONE shelf row ("Facet") over three stored channels: a
	// single variable maps `facet` (titles above each panel, user-set rows ×
	// columns), "Two variables…" maps `facetRow` + `facetCol` (a
	// data-determined grid with row and column strips). The row keeps the
	// wrap channel and the pair exclusive (`lib/facetEncoding.ts`), so no
	// `conflictsWith` is declared — a declared conflict would dim the
	// unified row whenever the pair is mapped. `facetRow` / `facetCol` are
	// hidden from the main shelf (EncodingShelves) and surface as the row's
	// Rows / Columns pickers; their labels name those pickers in prose
	// (template rebind notes, the accessibility summary).
	facet: {
		id: "facet",
		label: "Facet",
		accepts: DISCRETE_LIKE,
		legendCandidate: false,
		shelfOrder: 2,
	},
	facetRow: {
		id: "facetRow",
		label: "Facet rows",
		accepts: DISCRETE_LIKE,
		legendCandidate: false,
		shelfOrder: 2.1,
	},
	facetCol: {
		id: "facetCol",
		label: "Facet columns",
		accepts: DISCRETE_LIKE,
		legendCandidate: false,
		shelfOrder: 2.2,
	},
	hue: {
		id: "hue",
		label: "Color",
		accepts: ALL,
		legendCandidate: true,
		legendOrder: 0,
		shelfOrder: 3,
	},
	outlineHue: {
		id: "outlineHue",
		label: "Outline color",
		accepts: ALL,
		// Coexists with hue by design (fill vs. outline are independent color
		// dimensions), so no `conflictsWith`. Surfaced inside the Shape panel
		// rather than as its own shelf row (see HIDDEN_FROM_MAIN_SHELF), but it
		// is a first-class channel so it gets a legend section for free.
		legendCandidate: true,
		legendOrder: 0.5,
		shelfOrder: 3.5,
	},
	length: {
		id: "length",
		label: "Length",
		accepts: ALL,
		conflictsWith: ["shape", "area"],
		legendCandidate: true,
		legendOrder: 5,
		shelfOrder: 4,
	},
	connection: {
		id: "connection",
		label: "Connection",
		accepts: DISCRETE_LIKE,
		legendCandidate: false,
		shelfOrder: 5,
	},
	// One "Interval" row over two stored shapes: a single ± variable maps
	// `interval` (the measure position ± its value), "Two variables…"
	// stores ordered From / To pairs in `channelConfigs.interval.pairs`.
	// The row keeps the two exclusive (`lib/intervalEncoding.ts`), so no
	// `conflictsWith` is declared. Quantitative only: an interval is a span
	// on the measure axis.
	interval: {
		id: "interval",
		label: "Interval",
		accepts: ["quantitative"],
		legendCandidate: false,
		shelfOrder: 5.5,
	},
	opacity: {
		id: "opacity",
		label: "Opacity",
		accepts: ALL,
		legendCandidate: true,
		legendOrder: 4,
		shelfOrder: 6,
	},
	area: {
		id: "area",
		// The row is "Size": point size, and each part's thickness. The stored
		// channel id stays `area` (saved visuals, embeds, the MCP paths).
		label: "Size",
		accepts: QUANTITATIVE_LIKE,
		conflictsWith: ["length"],
		legendCandidate: true,
		legendOrder: 3,
		shelfOrder: 7,
	},
	shape: {
		id: "shape",
		label: "Shape",
		accepts: DISCRETE_LIKE,
		conflictsWith: ["length"],
		legendCandidate: true,
		legendOrder: 1,
		shelfOrder: 8,
	},
	angle: {
		id: "angle",
		label: "Angle",
		accepts: ALL,
		legendCandidate: true,
		legendOrder: 6,
		shelfOrder: 9,
	},
	saturation: {
		id: "saturation",
		label: "Saturation",
		accepts: ALL,
		// On its own field, saturation gets a legend section (swatches =
		// the aux swatch color modulated by each category's level), same as
		// opacity. Sharing a field with another group channel still folds it
		// into that field's combined section.
		legendCandidate: true,
		legendOrder: 4.1,
		shelfOrder: 10,
	},
	brightness: {
		id: "brightness",
		label: "Brightness",
		accepts: ALL,
		// See saturation above — same solo-section behavior.
		legendCandidate: true,
		legendOrder: 4.2,
		shelfOrder: 11,
	},
	pattern: {
		id: "pattern",
		label: "Pattern",
		accepts: DISCRETE_LIKE,
		legendCandidate: true,
		legendOrder: 2,
		shelfOrder: 12,
	},
	text: {
		id: "text",
		label: "Text",
		accepts: ALL,
		legendCandidate: false,
		shelfOrder: 13,
	},
}

/** Ordered list of channel ids, sorted by shelfOrder. Replaces the
 * hand-maintained ALL_ENCODING_CHANNELS array. */
export const ALL_ENCODING_CHANNELS: readonly EncodingChannel[] = [
	...(Object.values(CHANNELS) as ChannelDef[]),
]
	.sort((a, b) => a.shelfOrder - b.shelfOrder)
	.map((c) => c.id)

/** Channels that should appear as sections in the Legend, sorted by
 * legendOrder. */
export const LEGEND_CANDIDATE_CHANNELS: readonly EncodingChannel[] = (
	Object.values(CHANNELS) as ChannelDef[]
)
	.filter((c) => c.legendCandidate)
	.sort((a, b) => (a.legendOrder ?? 999) - (b.legendOrder ?? 999))
	.map((c) => c.id)

/** Per-channel accepted field types. Convenience lookup. */
export const channelAccepts = (
	channel: EncodingChannel,
	type: FieldType
): boolean => CHANNELS[channel].accepts.includes(type)

/** Symmetric conflict check. A conflict exists when EITHER channel lists the
 * other in its `conflictsWith` array. This tolerates either-directional
 * declarations in CHANNELS. */
export const channelsConflict = (
	a: EncodingChannel,
	b: EncodingChannel
): boolean => {
	const aConf = CHANNELS[a].conflictsWith ?? []
	const bConf = CHANNELS[b].conflictsWith ?? []
	return aConf.includes(b) || bConf.includes(a)
}

/** The mapped-ness of the channels that decide whether a chart is an area
 * chart (structurally an `Encodings`; kept minimal so this module stays
 * free of the types barrel). */
type AreaShapeEncodings = Partial<
	Record<
		"x" | "y" | "angle" | "connection" | "length" | "r",
		{ field: string | null } | undefined
	>
>

/** The one setting that decides a combo: the Length panel's "Draw as"
 * (structurally the relevant slice of `ChannelConfigs`). */
type ComboShapeConfigs = { length?: { render?: string | null } | null }

/** True when the encodings draw an area chart once Length is mapped: a
 * Connection, exactly one of X / Y, no Angle — the `areas-x` / `areas-y`
 * detection minus the Length test (a test pins the two together). */
export const isAreaChartShape = (encodings: AreaShapeEncodings): boolean =>
	!!encodings.connection?.field &&
	!encodings.angle?.field &&
	!!encodings.x?.field !== !!encodings.y?.field

/** True when the encodings and settings draw a bar + marks COMBO: both
 * positions and Length, no Angle or R, and Length drawn as bars — the combo
 * detection (`chartModes/combo.ts`) minus the position types, which only
 * decide which way the bars run (a test pins the two together). */
export const isComboShape = (
	encodings: AreaShapeEncodings,
	configs: ComboShapeConfigs | undefined
): boolean =>
	!!encodings.x?.field &&
	!!encodings.y?.field &&
	!!encodings.length?.field &&
	!encodings.angle?.field &&
	!encodings.r?.field &&
	configs?.length?.render === "bars"

/** {@link channelsConflict} for a particular chart. Length conflicts with
 * Size and Shape because Length turns point marks into SEGMENTS, which have
 * neither. Where Length is a measure and the chart still draws points, the
 * conflict does not hold:
 *  - on an AREA chart Length is the layers' measure and the points on each
 *    layer's line are still points, so both Size and Shape coexist with
 *    it (Size sizes the points, Shape picks their glyph);
 *  - on a bar + marks COMBO Length is the bars' measure and the marks are
 *    ordinary points, so both Size and Shape coexist with it.
 * The shelf and the chart spec both ask this, never the bare pair check,
 * when deciding what a mapping shadows or clears. */
export const channelsConflictIn = (
	a: EncodingChannel,
	b: EncodingChannel,
	encodings: AreaShapeEncodings,
	configs?: ComboShapeConfigs
): boolean => {
	if (!channelsConflict(a, b)) return false
	const withLength = (other: EncodingChannel): boolean =>
		(a === other && b === "length") || (a === "length" && b === other)
	if (!withLength("area") && !withLength("shape")) return true
	return !(isComboShape(encodings, configs) || isAreaChartShape(encodings))
}

/** For a given channel, all OTHER channels that conflict with it (computed
 * symmetrically). Useful for building the mutual-exclusion confirmation
 * dialog. */
export const conflictsFor = (
	channel: EncodingChannel
): readonly EncodingChannel[] =>
	(Object.values(CHANNELS) as ChannelDef[])
		.filter((c) => c.id !== channel && channelsConflict(channel, c.id))
		.map((c) => c.id)
