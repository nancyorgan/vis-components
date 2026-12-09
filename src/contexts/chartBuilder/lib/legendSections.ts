import { max } from "d3-array"
import type { CSSProperties } from "react"
import {
	DEFAULT_RADIUS,
	DEFAULT_SHAPE_CONFIG,
	type ChannelConfigs,
	type ColorSlotKey,
	type DataLabelsConfig,
	type HueConfig,
} from "./channelConfig"
import { densityCurveGroupField, densityCurveOn } from "./colorSlots"
import { flowNodeNames, resolveFlowEndpoints } from "./buildFlowGraph"
import { resolveHierarchyIdField } from "./buildHierarchy"
import { resolveGlyph } from "./customGlyphs"
import {
	hierarchyDepthLevels,
	hierarchyHighlightField,
	isFlowModeId,
	isHierarchyModeId,
	PACKED_DERIVED_LABELS,
	packedSourceOf,
	type PackedDerivedSource,
	topLevelGroupNames,
} from "./packedMeasure"
import { LEGEND_CANDIDATE_CHANNELS } from "./channels"
import type { ChartModeDef } from "./chartModes/types"
import {
	legendFontKey,
	legendSwatchOutlineWidth,
	legendSwatchShape,
	legendSwatchSize,
	type LabelsConfig,
	type LegendChannel,
	type LegendPreset,
	orderLegends,
	type LegendConfig,
	type LegendSide,
	type LegendBackground,
	type LegendPadding,
	resolveLegendBackground,
	type LegendSwatchShape,
	type LegendSwatchThemeDefaults,
	QUANTITATIVE_LEGEND_CHANNELS,
	type QuantitativeLegendChannel,
	resolveLegendPadding,
	resolveLegendSwatchShape,
	resolveLegendSwatchSize,
	resolveLegendTextFont,
	resolveTitleFont,
	shownLegendTitle,
	type SwatchForm,
	type SwatchShapeChannel,
	type TextFontConfig,
	titleAlignmentOf,
} from "./labelsConfig"
import { backgroundPaint } from "./backgroundFill"
import { histogramMeasureColorDomain } from "./histogramMeasureColor"
import { DEFAULT_HEXBIN_BIN_COUNT, resolveHexbinCells } from "./hexbins"
import { HEXBIN_COUNT_LABEL, hexbinEligible } from "./hexbinMeasure"
import {
	INTERVAL_ENDS_KEY,
	INTERVAL_ENDS_LABEL,
	intervalEndLevels,
	intervalEndsType,
	withIntervalEndsFields,
} from "./intervalEnds"
import { resolveIntervalPlan, type IntervalThicknessTheme } from "./intervals"
import { INTERVALS_KEY } from "./intervalsVariable"
import { resolveComputedOverlay } from "./computedOverlay"
import { isColorFollowingSlot } from "./colorSlotDefaults"
import {
	colorSections,
	drawnParts,
	drawsLayers,
	isLayered,
	isPureDensityCurve,
	sizeSections,
	type PartsContext,
} from "./markParts"
import { lineDiffersBy, pointsDifferBy, stemsFollowColorOn } from "./legendDiffers"
import { isAreaPointLook } from "./legend/entryKeys"
import {
	THICKNESS_LEGEND_KEYS,
	outlineSwatchRadius,
	thicknessLegendMembers,
	thicknessPaintNeutral,
	type NeutralPaints,
	type ThicknessLegendKey,
	type ThicknessLegendMember,
	type ThicknessStroke,
} from "./thicknessLegend"
import { fieldLevels } from "./thicknessVaryBy"
import {
	groupIntervalLegendMembers,
	intervalLegendField,
	intervalLegendLevels,
	intervalLegendMembers,
	intervalLineColorNeutral,
	intervalMemberEntry,
	intervalMemberFolds,
	pointSectionLook,
	type IntervalLegendKey,
	type IntervalLegendMember,
} from "./intervalLegend"
import {
	buildLegendFormatter,
	defaultLegendFormatter,
	decorateOpenEndLabel,
	legendDataExtent,
	resolveLegendBreaks,
	resolveLegendChannelConfig,
	resolveLegendDomain,
} from "./legendBreaks"
import {
	BASE_MARGIN,
	CHART_PAD,
	INSIDE_LEGEND_EDGE_BUFFER,
	subtitleBand,
	titleBand,
	type PlotInsets,
} from "./plotLayout"
import {
	applyAreaScale,
	applyHueScale,
	makeAreaScale,
	makeHueScale,
	makeLengthScale,
	makeShapeIndexer,
} from "./scales"
import type { HueScale } from "./scales"
import {
	dataLabelColorMembers,
	partMemberEntry,
	partComposes,
	partLegendMembers,
	outlineRingsPoints,
	PART_SWATCH_FORM,
	partMemberFolds,
	partMemberResolver,
	partMemberVaries,
	partLineWidth,
	partProbes,
	partSectionNeutralPaints,
	type PartLegendMember,
} from "./partLegend"
import { applyLevelOrder } from "./smartSort"
import { SWATCH_BOX_PAD, swatchGlyphBox } from "./swatchBox"
import type {
	DataLabelsEncodings,
	DatasetView,
	EncodingChannel,
	Encodings,
	FieldType,
} from "./types"
import { uniqueValues } from "./uniqueFieldValues"
import {
	isGlyphSection,
	naturalSwatchShape,
	resolveMarkSwatchShape,
	resolveSectionOutlineWidth,
	type SwatchMember,
} from "./legendSwatchControls"
import { markSwatchSize } from "./markSwatch"

const effectiveType = (
	inferred: FieldType | undefined,
	override: FieldType | undefined
): FieldType => override ?? inferred ?? "categorical"

/** Reorder a discovery-ordered category list to follow the user's pinned
 *  field ordering (from the Fields reorder UI), so the legend lists values
 *  in the same order the axis / marks already use via `makePositionScale`.
 *
 *  No pinned order → discovery order is returned UNCHANGED. This preserves
 *  the historical behavior (and keeps the legend consistent with the marks)
 *  for every field the user hasn't explicitly reordered — in particular we
 *  do NOT smart-sort here, since the per-value color/opacity/etc. scales the
 *  legend reads are themselves built in discovery order. */
export const orderCategories = (
	discovered: string[],
	type: FieldType,
	pinnedOrder: readonly string[] | undefined
): string[] =>
	pinnedOrder && pinnedOrder.length > 0
		? applyLevelOrder(discovered, type, pinnedOrder)
		: discovered

/** Split `items` into `cols` balanced, contiguous groups (reading order
 * preserved: fill column 1 top-to-bottom, then column 2, …). Column sizes
 * differ by at most one so the columns end up roughly the same height. */
export const chunkColumns = <T,>(items: T[], cols: number): T[][] => {
	if (cols <= 1 || items.length <= 1) return [items]
	const n = items.length
	const base = Math.floor(n / cols)
	const extra = n % cols
	const groups: T[][] = []
	let idx = 0
	for (let c = 0; c < cols; c++) {
		const size = base + (c < extra ? 1 : 0)
		if (size > 0) groups.push(items.slice(idx, idx + size))
		idx += size
	}
	return groups
}

/** Densely-sampled stops for the bar's CSS gradient. CSS blends between
 * `linear-gradient` stops in sRGB, so emitting a stop only at each break
 * misdraws any scale that doesn't blend in sRGB between breaks — custom
 * gradients set to HSB/OKLCH interpolation, preset ramps like viridis,
 * pinned custom stops sitting between breaks. 32 samples make the CSS
 * approximation visually indistinguishable from the true ramp. Ticks and
 * labels keep rendering from the break stops. */
export const sampleRampCssStops = (
	scale: HueScale,
	lo: number,
	hi: number,
	type: FieldType,
): { t: number; color: string }[] =>
	Array.from({ length: 32 }, (_, i) => {
		const t = i / 31
		return {
			t,
			color: applyHueScale(scale, lo + (hi - lo) * t, type) ?? "#888",
		}
	})

/** Plot-area-normalized inset used by the auto (insideX = null) inside
 * position: the legend's RIGHT edge sits this far in from the plot's right
 * edge, mirroring the 0.02 the old top-left default kept off the y-spine. */
export const INSIDE_AUTO_X_INSET = 0.02

/** The gap (px) a preset legend keeps from the edge of the page it sits
 * against. */
export const OUTER_LEGEND_GAP_PX = 30

/** How close (px) a floating legend may come to each canvas edge: what the
 * room reserved for it (`computeInsideExtras`) and its own position clamp
 * both solve for. A legend floated from a preset keeps the preset's wider
 * gap on the side it started against, so the first X or Y typed leaves the
 * chart and the legend exactly where they were; every other side, and an
 * old "Custom coordinates" legend, has the tighter floating one. */
export const legendEdgeBuffers = (
	cfg: Pick<LegendConfig, "insideFrom">,
): Record<LegendSide, number> => {
	const side = (s: LegendSide) =>
		cfg.insideFrom === s ? OUTER_LEGEND_GAP_PX : INSIDE_LEGEND_EDGE_BUFFER
	return { top: side("top"), right: side("right"), bottom: side("bottom"), left: side("left") }
}

// Channels eligible for grouping into a single combined legend section
// when they share a field. Hue/sat/bri/pattern/opacity/shape compose
// into a per-stop swatch; length/angle compose into a line-segment
// swatch when the shared field is quantitative (the vector-field
// case); area composes into a sized-circle swatch (heatmap/bubble
// case) — all of these collapse N parallel legends into one column.
const GROUP_CHANNELS = [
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
] as const
export type GroupChannel = (typeof GROUP_CHANNELS)[number]

export type SingleSection = {
	kind: "single"
	channel: EncodingChannel
	field: string
	type: FieldType
	values: unknown[]
	/** When this section was carved out of a shared-field group, the
	 * channel whose legend-title / font override drives this section's
	 * header. Lets a split-out section show its own title rather than the
	 * group's first channel. */
	titleChannel?: GroupChannel
	/** Hover-highlight key when it differs from `field` — set for sections
	 * over a DERIVED source (the tree modes' Top-level group / Nesting
	 * depth) whose value no column carries, so entries publish the same
	 * sentinel the renderer's marks compare against. Absent = `field`. */
	highlightField?: string
	/** Strokes whose thickness varies by this section's variable, folded
	 *  into its swatches (a Shape section: each glyph outlined at its
	 *  level's thickness — `lib/thicknessLegend`). */
	thickness?: ThicknessFold[]
	/** Mark legends (an interval's or a part's look) on this variable that
	 *  FOLDED into this section — they show what it shows, so its swatches
	 *  already draw them. Named with it in the sidebar (its title row, its
	 *  swatch subsection), as channels sharing a variable are. */
	folded?: LegendChannel[]
}
/** A thickness folded into another section's swatches: each entry draws the
 *  stroke at its level's thickness (`lib/thicknessLegend`). */
export type ThicknessFold = { stroke: ThicknessStroke; widths: Record<string, number> }
export type CombinedSection = {
	kind: "combined"
	channels: ReadonlyArray<GroupChannel>
	field: string
	type: FieldType
	values: unknown[]
	/** Channel whose legend-title / font override drives this section's
	 * header. Defaults to the leading group channel; set explicitly when a
	 * shared-field group is split or when only a non-leading channel is
	 * titled. */
	titleChannel?: GroupChannel
	/** Hover-highlight key when it differs from `field` (a derived variable
	 * no column carries — Interval ends). Absent = `field`. */
	highlightField?: string
	/** How the Size channel reads `values` when it differs from `type`:
	 * Interval ends is categorical for Color and Shape but sizes its levels
	 * by rank, as an ordinal. Absent = `type`. */
	areaType?: FieldType
	/** The Interval line varies by this section's variable with a look of
	 * its own (edited colors, its own opacity or dash): each swatch draws it
	 * through the glyph, as a line chart's swatch draws its line — one
	 * section decoding both, like an Outline color on Color's variable
	 * (`lib/intervalLegend`). */
	intervalLine?: true
	/** The "Vary by"s of the Interval line drawn through (`intervalLine`). */
	intervalLineKeys?: LegendChannel[]
	/** The Interval line's thickness by level, where its thickness varies by
	 *  this section's variable too: the line through each swatch draws at
	 *  its level's thickness. */
	intervalLineWidths?: Record<string, number>
	/** Strokes whose thickness varies by this section's variable, folded
	 *  into its swatches — the line or segment drawn across each swatch, the
	 *  glyph or bar outlined, at its level's thickness
	 *  (`lib/thicknessLegend`). */
	thickness?: ThicknessFold[]
	/** Parts varying by this section's variable with a look of their own
	 *  that are drawn through its swatches (`lib/partLegend`'s
	 *  `partComposes`): the Line across each swatch in its level's color /
	 *  opacity / shading, the marks' Outline around it. */
	parts?: PartLegendMember[]
	/** Mark legends that folded into this section (see `SingleSection`). */
	folded?: LegendChannel[]
	/** A lollipop's stems take this variable's Color (their own color
	 *  following it, no legend of their own): each swatch draws its stem
	 *  through the glyph. */
	stems?: true
	/** A layered chart's legend on this variable (an area chart's, legends
	 *  combining): each swatch draws the layer as the chart does — the patch
	 *  in the layer's fill, its edge (the Line) and, while points are drawn,
	 *  the point on top (`LayerLegend`). */
	layer?: LayerLegend
}
/** What a layered chart's legend on a variable draws besides the patch
 *  (`CombinedSection.layer`), and the legends it holds. */
export type LayerLegend = {
	/** Whose layers: an area chart's (the patch is Color's fill, the points
	 *  have a Point fill / Point outline of their own) or a filled radar's
	 *  (the patch is the Polygon fill, the points are the marks: Color fills
	 *  them, Outline color rings them). */
	marks: "area" | "radar"
	/** Points are drawn and differ by level (`pointsDifferBy`): each swatch
	 *  carries one. */
	points: boolean
	/** The Line differs by level (`lineDiffersBy`): it edges each patch. */
	edge: boolean
	/** Shape on this variable gives each level's point its glyph. */
	shape: boolean
	/** Size on this variable gives each level's point its size. */
	size: boolean
	/** Outline color on this variable rings each level's point (a radar's:
	 *  an area chart's ring is its Point outline part). */
	ring: boolean
	/** The parts varying by this variable that show here (their toggles on):
	 *  the Line (the edge), the Point fill, the Point outline (the ring). */
	decoded: LayerPartFamily[]
	/** Those parts on this variable whose legend is switched off: each draws
	 *  its default instead (the edge in the layer's color, the point in the
	 *  line's color, the ring in the marks' outline color). */
	muted: LayerPartFamily[]
	/** The "Vary by"s each part it decodes answers to (`partMemberEntry`):
	 *  their "Legends shown" boxes. */
	decodedKeys: Partial<Record<LayerPartFamily, LegendChannel[]>>
}
/** The parts a layer's swatch draws besides its patch. */
export type LayerPartFamily = "polygonFill" | "line" | "areaPointFill" | "areaPointOutline"
export const LAYER_PART_FAMILIES: readonly LayerPartFamily[] = ["polygonFill", "line", "areaPointFill", "areaPointOutline"]
/** The legends a layer section holds besides its channels, in the order
 *  they're named: the polygon's and the Line's "Vary by"s, Shape, Size,
 *  the ring, the points' "Vary by"s. */
export const layerLegendKeys = (layer: LayerLegend | undefined): LegendChannel[] =>
	layer
		? [
				...new Set([
					...(layer.decodedKeys.polygonFill ?? []),
					...(layer.decodedKeys.line ?? []),
					...(layer.shape ? (["shape"] as const) : []),
					...(layer.size ? (["area"] as const) : []),
					...(layer.ring ? (["outlineHue"] as const) : []),
					...(layer.decodedKeys.areaPointFill ?? []),
					...(layer.decodedKeys.areaPointOutline ?? []),
				]),
			]
		: []

/** A color slot (e.g. the rug) mapped to a field. Slots live outside the
 * encodings map, so they're built separately and rendered as a categorical
 * color legend using the slot's own palette. */
export type SlotSection = {
	kind: "slot"
	/** The "Vary by" its hide / title / font answer to: the slot's Color
	 *  (`color:rug`, `color:densityCurveFill`). */
	legendKey: LegendChannel
	/** The density curve's other slot on the same variable (its outline's
	 *  Color with its fill's): one legend, a box each. */
	siblingKeys?: LegendChannel[]
	/** Which `colorSlots` entry drives the swatch colors (its hue config +
	 * palette). May differ from `legendKey` — the density curve coalesces its
	 * fill/outline slots into one section keyed by `densityCurve`. */
	slotKey: ColorSlotKey
	field: string
	type: FieldType
	values: unknown[]
	/** Legend keys of OTHER slot sections folded into this one because they
	 * color the same field with the very same swatches (the rug AND the
	 * density curve both varying by `group` on one palette). Present → the
	 * section describes the variable rather than one feature, so it titles
	 * with the field name the way a combined section does. */
	coalesced?: LegendChannel[]
}
/** A slot legend's untouched title: the feature it colors. */
export const slotLegendTitle = (s: SlotSection): string => (s.slotKey === "rug" ? "Rug" : "Density curve")

/** The intervals' parts varying by a variable (`lib/intervalLegend`): one
 * section per variable — a real one, or the derived "Intervals" — its
 * swatches drawn as the interval mark looks. */
export type IntervalSection = {
	kind: "interval"
	/** The section's lead key — the one its swatch settings live under: its
	 * first member's part (`intervalFill`, else `intervalLine`). */
	legendKey: IntervalLegendKey
	/** The key its title / font answer to: a titled member's, else the
	 * lead's (as a combined section's `titleChannel`). */
	titleKey?: IntervalLegendKey
	/** Every part's key it shows, for its "Legends shown" / title rows. */
	legendKeys: IntervalLegendKey[]
	/** The variable's name, or "Intervals". */
	field: string
	type: FieldType
	values: unknown[]
	/** The levels' names where a level's value is not its name (Intervals:
	 * the slot "0" reads "ci_low – ci_high"). */
	labels?: Record<string, string>
	/** Hover-highlight key: the variable, or Intervals' in-memory key. */
	highlightField: string
	members: IntervalLegendMember[]
}
/** Strokes whose thickness varies by a variable no other section can carry
 *  (`lib/thicknessLegend`): one section per variable — a real one, or
 *  Interval ends — its swatches each stroke drawn at its level's
 *  thickness. */
export type ThicknessSection = {
	kind: "thickness"
	/** The section's lead key — its swatch settings' — its first member's
	 *  (`outlineWidth`, `segmentWidth`, `lineWidth`). */
	legendKey: ThicknessLegendKey
	/** The key its title / font answer to: a titled member's, else the
	 *  lead's. */
	titleKey?: ThicknessLegendKey
	/** Every member's key, for its "Legends shown" / title rows. */
	legendKeys: ThicknessLegendKey[]
	/** The variable's name, or "Interval ends". */
	field: string
	type: FieldType
	/** The levels, in the order the Size section lists them. */
	values: string[]
	/** Hover-highlight key: the variable, or Interval ends' in-memory key. */
	highlightField: string
	members: ThicknessLegendMember[]
}
/** Parts whose color / opacity / saturation / brightness varies by a
 *  variable no other section shows the same way (`lib/partLegend`): one
 *  section per variable — a real one, or Interval ends — each swatch drawn
 *  as the part looks (a line, a body, a point, an outline, text). */
export type PartSection = {
	kind: "part"
	/** The section's lead key — its swatch settings' — its first member's
	 *  part. */
	legendKey: LegendChannel
	/** The key its title / font answer to: a titled member's, else the
	 *  lead's. */
	titleKey?: LegendChannel
	/** Every member's part key, for its "Legends shown" / title rows. */
	legendKeys: LegendChannel[]
	/** The variable's name, or "Interval ends". */
	field: string
	type: FieldType
	/** The variable's values (a gradient's domain), or Interval ends'
	 *  levels. */
	values: unknown[]
	/** Hover-highlight key: the variable, or Interval ends' in-memory key. */
	highlightField: string
	members: PartLegendMember[]
	/** Strokes whose thickness varies by this variable too, drawn in the
	 *  same swatches (the Line's, the marks' Outline's). */
	thickness?: ThicknessFold[]
	/** Size is on this variable and sizes these points (an area chart's):
	 *  each swatch's point at its level's size, in place of a Size legend. */
	pointSizes?: true
	/** Shape is on this variable and shapes these points (an area chart's):
	 *  each swatch's point in its level's glyph, in place of a Shape legend. */
	pointShapes?: true
}
export type SectionInfo =
	| SingleSection
	| CombinedSection
	| SlotSection
	| IntervalSection
	| ThicknessSection
	| PartSection

/** The key a section's swatch settings (shape / size / outline) live
 *  under: its LEAD channel — the first group channel on the field, which is
 *  also the channel the Legend panel's swatch subsection edits. NOT the
 *  title channel: titling only a later member (say Pattern in a Color ·
 *  Pattern legend) must not move the swatch settings to another key. */
export const sectionSwatchKey = (s: SectionInfo): SwatchShapeChannel =>
	(s.kind === "single"
		? s.channel
		: s.kind === "combined"
			? s.channels[0]
			: s.legendKey) as SwatchShapeChannel

/** The one key a legend is known by: its lead channel (a mark or slot
 *  legend's own key). What its own position / box settings are stored under
 *  while legends are formatted separately (`LegendConfig.perLegend`), and
 *  unique among the sections drawn. */
export const sectionLeadKey = (s: SectionInfo): LegendChannel =>
	sectionSwatchKey(s) as LegendChannel

/** The legend key a section's title, title font and "Titles shown" row
 *  answer to: a split-out section's own title channel, else its lead
 *  channel; a slot's legend key; a mark legend's titled key, else its
 *  lead. */
export const sectionTitleKey = (s: SectionInfo): LegendChannel =>
	s.kind === "single"
		? ((s.titleChannel ?? s.channel) as LegendChannel)
		: s.kind === "combined"
			? ((s.titleChannel ?? s.channels[0]) as LegendChannel)
			: s.kind === "slot"
				? s.legendKey
				: (s.titleKey ?? s.legendKey)

/** The mark legends DRAWN through a section's swatches (not its own
 *  members): the Interval line across a combined section's glyphs, the
 *  thicknesses folded into its strokes, the parts drawn through it — and a
 *  part section's folded thicknesses. */
export const sectionThroughKeys = (s: SectionInfo): LegendChannel[] => {
	const keys: LegendChannel[] = []
	if (s.kind === "combined" && s.intervalLine) for (const k of s.intervalLineKeys ?? []) keys.push(k)
	if (s.kind === "combined" || s.kind === "single" || s.kind === "part")
		for (const f of s.thickness ?? []) keys.push(THICKNESS_LEGEND_KEYS[f.stroke])
	if (s.kind === "combined") for (const m of s.parts ?? []) keys.push(partMemberEntry(m))
	return [...new Set(keys)]
}

/** Every legend key a section shows: its own channels / keys, the mark
 *  legends drawn through it, and those folded into it — what its "Legend
 *  titles" row writes and its swatch subsection is named for, as the
 *  channels sharing a variable are. */
export const sectionLegendKeys = (s: SectionInfo): LegendChannel[] => {
	const own: LegendChannel[] =
		s.kind === "combined"
			? [...(s.channels as readonly LegendChannel[]), ...layerLegendKeys(s.layer)]
			: s.kind === "single"
				? [s.channel as LegendChannel]
				: s.kind === "slot"
					? [s.legendKey, ...(s.siblingKeys ?? []), ...(s.coalesced ?? [])]
					: [
							...s.legendKeys,
							...(s.kind === "part" && s.pointSizes ? ["area" as const] : []),
							...(s.kind === "part" && s.pointShapes ? ["shape" as const] : []),
						]
	const folded = s.kind === "combined" || s.kind === "single" ? (s.folded ?? []) : []
	return [...new Set([...own, ...sectionThroughKeys(s), ...folded])]
}

/** Which paints of a mark legend's own section are the neutral color — what
 *  every swatch with no color encoding draws in: the legend's swatch color
 *  for a FILL, the dark legend stroke for a STROKE
 *  (`resolveLegendNeutralStroke`) — so its swatch subsection offers that
 *  color ("Swatch color", the shared `auxLegendSwatchColor`) and shows the
 *  default of what it paints: a thickness whose stroke, or the marks' fill
 *  under it, varies by another variable's color (`thicknessPaintNeutral`);
 *  an interval section's line whose color does (`intervalLineColorNeutral`);
 *  a part whose color does (`partSectionNeutralPaints`). `configs` are the
 *  RENDER configs. */
export const sectionNeutralPaints = (
	s: SectionInfo,
	args: { configs: ChannelConfigs; encodings: Pick<Encodings, "hue" | "outlineHue">; glyphMarks: boolean }
): NeutralPaints => {
	const { configs, encodings, glyphMarks } = args
	if (s.kind === "thickness") {
		const n = thicknessPaintNeutral({ configs, encodings })
		return {
			// The marks' fill behind an outline.
			fill: s.members.some((m) => m.stroke === "outline" && n.fill),
			// The outline, the line, a segment (drawn in the marks' fill).
			stroke: s.members.some((m) =>
				m.stroke === "outline" ? n.outline : m.stroke === "line" ? n.line : n.fill
			),
		}
	}
	if (s.kind === "interval")
		return {
			fill: false,
			stroke:
				s.members.some((m) => m.side === "line") &&
				intervalLineColorNeutral(configs.colorSlots?.intervalLine, {
					field: s.highlightField,
					byIntervals: s.highlightField === INTERVALS_KEY,
				}),
		}
	if (s.kind === "part")
		return partSectionNeutralPaints({
			families: [...new Set(s.members.map((m) => m.family))],
			configs,
			encodings,
			field: s.highlightField,
			glyphMarks,
		})
	return { fill: false, stroke: false }
}

/** A mark legend's own section paints something in the neutral color
 *  (`sectionNeutralPaints`). */
export const sectionPaintsNeutral = (
	s: SectionInfo,
	args: Parameters<typeof sectionNeutralPaints>[1]
): boolean => {
	const n = sectionNeutralPaints(s, args)
	return n.fill || n.stroke
}

/** Every channel a section's swatches depict (see legendSwatchControls) —
 *  the same legends its "Legends shown" row and swatch entry name
 *  (`sectionLegendKeys`): its channels, the mark legends drawn through
 *  them and those folded into it (`sectionFoldedKeys`: they show what it
 *  shows, so they add no control of their own); a mark legend's own
 *  section, its keys — with Shape and Size where they style its points
 *  (an area chart's: `PartSection.pointShapes` / `pointSizes`). */
export const sectionSwatchMembers = (s: SectionInfo): SwatchMember[] => {
	const own: SwatchMember[] =
		s.kind === "combined"
			? [...s.channels, ...(layerLegendKeys(s.layer) as SwatchMember[])]
			: s.kind === "single"
				? [s.channel as SwatchMember]
				: s.kind === "interval" || s.kind === "thickness" || s.kind === "part"
					? [
							// An area chart's ring is Outline color's box but draws the
							// points' outline: its swatch is that mark's.
							...s.legendKeys.map((k): SwatchMember =>
								s.kind === "part" && k === "outlineHue" ? "opacity:areaPointOutline" : k
							),
							...(s.kind === "part" && s.pointShapes ? ["shape" as const] : []),
							...(s.kind === "part" && s.pointSizes ? ["area" as const] : []),
						]
					: ["rug"]
	// A slot legend folded in (the rug, the density curve in Color's very
	// colors) is decoded by the swatches as they are: no member of theirs.
	const folded = sectionFoldedKeys(s).filter((k) => !SLOT_COLOR_KEYS.has(k)) as SwatchMember[]
	return [...new Set([...own, ...sectionThroughKeys(s), ...folded])]
}

/** The slot legends' keys: a rug's or a density curve's Color. */
const SLOT_COLOR_KEYS: ReadonlySet<string> = new Set(["color:rug", "color:densityCurveFill", "color:densityCurveStroke"])

/** The mark legends FOLDED into a section (named with it, drawn by its
 *  swatches as they are — no line or outline of their own across them). */
export const sectionFoldedKeys = (s: SectionInfo): LegendChannel[] =>
	s.kind === "combined" || s.kind === "single" ? (s.folded ?? []) : []

/** The swatch rows a discrete color section renders, as a comparable
 *  string: each category → its fill, plus the outline where the section
 *  draws one (ColorLegend / CombinedGroupLegend stroke no border when the
 *  outline equals the fill). Resolved through the same scales those
 *  renderers build, so two sections with equal rows really do look the
 *  same. `null` when the rows aren't plain color swatches — a gradient
 *  (quantitative / temporal field), a group section with any non-color
 *  channel folded in (pattern / shape / opacity / … change the glyph), an
 *  outline-color encoding (its own rules), or a non-color section. */
const colorSwatchRows = (
	section: SectionInfo,
	configs: ChannelConfigs,
): string | null => {
	const { values, type } = section
	if (type === "quantitative" || type === "temporal") return null
	const colorsOf = (
		hue: HueConfig | undefined,
		palette: readonly string[] | null | undefined,
	): Map<string, string> | null => {
		const scale = makeHueScale(values, type, hue, palette ?? undefined)
		if (scale.kind !== "categorical") return null
		const out = new Map<string, string>()
		for (const v of uniqueValues(values, { type })) {
			const c = applyHueScale(scale, v, type)
			if (c) out.set(v, c)
		}
		return out
	}
	let fill: Map<string, string> | null
	let outline: Map<string, string> | null = null
	if (section.kind === "combined") {
		// Same scale CombinedGroupLegend builds for a hue-only section.
		if (section.channels.length !== 1 || section.channels[0] !== "hue") {
			return null
		}
		fill = colorsOf(
			configs.hue,
			type === "ordinal"
				? (configs.ordinalPalette ?? configs.categoricalPalette)
				: configs.categoricalPalette,
		)
	} else if (section.kind === "slot") {
		// Mirrors LegendSection's slot branch: the density curve shows its
		// FILL outlined in its OUTLINE color when both are mapped (and the
		// curve is filled); otherwise one slot's colors, on the slot's own
		// palette or else the chart's.
		const fillCfg = configs.colorSlots?.densityCurveFill
		const strokeCfg = configs.colorSlots?.densityCurveStroke
		const densityFilled =
			configs.x?.histogram?.densityFill === true ||
			configs.y?.histogram?.densityFill === true
		const splitDensity =
			(section.slotKey === "densityCurveFill" || section.slotKey === "densityCurveStroke") &&
			!!fillCfg?.field &&
			!!strokeCfg?.field &&
			densityFilled
		const fillSlot = splitDensity ? fillCfg : configs.colorSlots?.[section.slotKey]
		fill = colorsOf(
			fillSlot?.hue,
			type === "ordinal"
				? (fillSlot?.palette ?? configs.ordinalPalette ?? configs.categoricalPalette)
				: (fillSlot?.palette ?? configs.categoricalPalette),
		)
		if (splitDensity && strokeCfg) {
			outline = colorsOf(strokeCfg.hue, strokeCfg.palette)
		}
	} else {
		return null
	}
	if (!fill) return null
	// A fingerprint, not a serialization: category / fill / outline joined
	// on separators no value or color contains.
	return [...fill]
		.map(([v, c]) => {
			const o = outline?.get(v)
			return `${v}\u0000${c}\u0000${o && o !== c ? o : ""}`
		})
		.join("\u0001")
}

/** A drawn section's swatch as the width estimate needs it — the subset of
 *  `SectionSwatchDraw` (lib/legendSwatch) it reads. */
export type SectionSwatchLook = {
	hueSwatchShape: LegendSwatchShape
	hueSwatchSize: number
	shapeSwatchSize: number
	swatchOutline: { width: number } | null
	/** The Shape channel's glyph outline width, as drawn. */
	shapeStrokeWidth: number
	markSwatch: { form: SwatchForm; natural: SwatchForm; size: number; outline: { width: number } | null } | null
	/** A line chart's line through each glyph (the dash route's box). */
	lineThrough: boolean
	/** The chart's line thickness where the swatch draws its line. */
	chartLineWidth: number | null
}

export type PlanLegendSectionsInput = {
	encodings: Encodings
	/** RENDER configs (the parts' untouched defaults folded in). */
	configs: ChannelConfigs
	/** The visual's own channel configs, where an untouched part has no
	 * entry — what tells the intervals' parts' explicit picks (which draw a
	 * legend) from their Color-following defaults (which don't). Omitted =
	 * `configs`. */
	storedConfigs?: ChannelConfigs
	dataset: DatasetView
	overrides: Record<string, FieldType>
	labels: LabelsConfig
	/** The legend config with `hidden` already folded through
	 *  `resolveLegendHidden` (mode-aware defaults). */
	legendCfg: LegendConfig
	modeDef: ChartModeDef
	insideExtras: { top: number; right: number; bottom: number; left: number }
	/** Where the SOLVED plot sits in its canvas (`PlotInsets`, published by
	 *  PlotCanvas). The legend aligns to it: an outside legend's top edge to
	 *  the plot's top, a top legend's right edge to the plot's right, a
	 *  bottom legend under the plot's middle, and an inside legend's
	 *  coordinates over the plot. Omitted / `null` (no chart solved — the
	 *  legend alone in a split embed, pure callers) falls back to the base
	 *  margins plus the title bands, which is where the plot sits while
	 *  nothing has grown a margin. */
	plotInsets?: PlotInsets | null
	/** The inside legend's measured size (px). When known, its position is
	 *  clamped so the whole box stays on the canvas; omitted / zero (before
	 *  measurement, outside the editor's inside layout) leaves the position
	 *  exactly as the coords place it. */
	insideSize?: { width: number; height: number }
	/** The data labels as they draw (RENDER config and encodings), for their
	 *  text-color "Vary by" (`lib/partLegend`). Omitted = no labels. */
	dataLabels?: { cfg: DataLabelsConfig; encodings: DataLabelsEncodings } | null
	/** User-pinned per-field level orders (Fields reorder UI). Only consulted
	 *  to resolve the facet panel partition for the histogram measure-color
	 *  domain — ordering decides WHICH wrap-mode panels survive grid
	 *  truncation. Optional so pure callers/tests can omit it. */
	levelOrders?: Record<string, readonly string[]>
	/** Theme defaults the legend's swatch shape / size / outline fall back
	 *  to when the visual made no choice — the same resolution the renderer
	 *  uses, so the swatch-column estimate matches what is drawn. Optional
	 *  so pure callers/tests can omit it (then only per-visual choices
	 *  count). */
	swatchTheme?: LegendSwatchThemeDefaults
	/** Each drawn section's swatch as the Legend draws it — its shape, size
	 *  and outline (`resolveSectionSwatch(section, ctx).draw`, lib/
	 *  legendSwatch; injected, as that module reads this one) — so the
	 *  swatch-column estimate counts exactly what is drawn. Optional: absent,
	 *  the estimate reads the stored choices over `swatchTheme`. */
	swatchOf?: (s: SectionInfo) => SectionSwatchLook
	/** The theme's Interval line thickness defaults, for an interval
	 *  thickness "Vary by"'s untouched levels (`intervalLineDefaultWidth`).
	 *  Optional so pure callers/tests can omit it (then 3 / 1 px). */
	intervalTheme?: IntervalThicknessTheme | null
	/** The theme's legend box margins (`Theme.legendPadding`), the live
	 *  fallback for each side the visual hasn't set. Optional: absent sides
	 *  are automatic. */
	themePadding?: LegendPadding
	/** The theme's legend box background (`themeLegendBackground`), what a
	 *  box left on "Theme default" draws, followed live. Optional: absent
	 *  is transparent. */
	themeBackground?: LegendBackground
	/** Optional text measurer (canvas `measureText`, in px) for the widest of
	 *  `texts` at the given font. The component injects the real one so the
	 *  legend column is budgeted from RENDERED glyph widths — the 0.55-em
	 *  character heuristic under-reserves wide faces (Quicksand, Nunito) and
	 *  clipped the last letter of titles like "Semester". Returning 0 (or
	 *  omitting the function — pure callers, SSR, happy-dom) falls back to
	 *  the heuristic. */
	measureText?: (
		texts: readonly string[],
		fontFamily: string | null | undefined,
		fontSize: number,
		fontWeight?: number,
		italic?: boolean,
	) => number
}

export type LegendPlan = {
	sections: SectionInfo[]
	textFont: TextFontConfig
	outerClass: string
	outerStyle: CSSProperties | undefined
	innerClass: string
	innerStyle: CSSProperties
	sectionLayoutClass: string
	columnsApply: boolean
	packSections: boolean
	effectiveCols: number
	entryColumns: number
	/** True when ≥2 sections stack with vertical entries — the legend has
	 *  published the shared swatch-column width (`--vc-legend-swatch-col`)
	 *  and each section's entry block should pin to the legend's left edge
	 *  so all swatches line up on one vertical axis. */
	alignSwatchColumn: boolean
	/** Slot legends (rug / density curve) that folded into another legend on
	 *  their field instead of drawing their own section — see the coalescing
	 *  pass in `planLegendSections`. The Legend sidebar mirrors this so it
	 *  doesn't offer swatch controls for a section that isn't drawn. */
	coalescedSlots: LegendChannel[]
}

/** Where the plot sits in its canvas, for lining a legend up with it: the
 *  SOLVED plot (`plotInsets`) when a chart has been laid out, else the base
 *  margins plus the title bands. The bands grow for multi-line titles
 *  exactly as the solver's do (`titleBand` / `subtitleBand`), so a wrapped
 *  chart title still leaves the legend's top on the plot's top edge. */
export const legendPlotInsets = (
	labels: LabelsConfig,
	plotInsets: PlotInsets | null | undefined,
): PlotInsets => {
	if (plotInsets) return plotInsets
	const top =
		BASE_MARGIN.top +
		(labels.title
			? titleBand(
					labels.title,
					resolveTitleFont(labels.baseFont, "primary", labels.fontOverrides?.title).size
				)
			: 0) +
		(labels.subtitle
			? subtitleBand(
					labels.subtitle,
					resolveTitleFont(labels.baseFont, "subtitle", labels.fontOverrides?.subtitle).size
				)
			: 0)
	return { top, right: BASE_MARGIN.right, bottom: BASE_MARGIN.bottom, left: BASE_MARGIN.left }
}

/** Gap (px) between the boxes of legends that share a side while legends
 *  are formatted separately. */
export const LEGEND_GROUP_GAP_PX = 8

/** The frame around the legends that share one side while legends are
 *  formatted separately — what a lone legend's outer element does for
 *  itself (`layoutLegendBox`): the gap from the page edge, the alignment to
 *  the plot, and giving way (shrinking, scrolling inside itself) when the
 *  legends outgrow the room. Side legends stack in a column from the plot's
 *  top edge; top / bottom legends sit side by side. `columns` is the room
 *  the left / right groups take beside the chart, which a top / bottom
 *  group spans but the plot does not. */
export const legendGroupFrame = (
	position: LegendPreset,
	labels: LabelsConfig,
	plotInsets: PlotInsets | null | undefined,
	columns: { left: number; right: number } = { left: 0, right: 0 },
): { className: string; style: CSSProperties } => {
	const insets = legendPlotInsets(labels, plotInsets)
	const gap = { gap: LEGEND_GROUP_GAP_PX }
	if (position === "left" || position === "right")
		return {
			className: "flex min-w-0 shrink flex-col items-start overflow-auto",
			style: {
				...gap,
				paddingTop: CHART_PAD + insets.top,
				...(position === "left"
					? { marginLeft: OUTER_LEGEND_GAP_PX }
					: { marginRight: OUTER_LEGEND_GAP_PX }),
			},
		}
	if (position === "top")
		return {
			className: "flex min-h-0 shrink flex-row items-start self-end overflow-auto",
			style: {
				...gap,
				maxWidth: "100%",
				marginRight: CHART_PAD + insets.right + columns.right,
				marginTop: OUTER_LEGEND_GAP_PX,
			},
		}
	return {
		className: "flex min-h-0 shrink flex-row items-start self-center overflow-auto",
		style: {
			...gap,
			maxWidth: "100%",
			marginLeft: insets.left + columns.left - insets.right - columns.right,
			marginBottom: OUTER_LEGEND_GAP_PX,
		},
	}
}

/** Something on the chart draws in Color's colors, so Color's legend has
 *  something to decode — "a legend shows what is drawn". The marks do while
 *  they draw. Where they don't (intervals drawn as a Box, or alone with
 *  nothing on the measure axis; the standalone density curve), a drawn part
 *  that FOLLOWS Color does: one left untouched (no stored color of its own),
 *  which takes Color's variable and palette or their pale twins. False =
 *  every drawn part has a color of its own: the planner then keeps Color's
 *  section only while one of them folds into it (a part stored in Color's
 *  very colors, which that section decodes); the rest are decoded by their
 *  own legends (the interval, part and slot legends), and Color's swatches
 *  would show colors found nowhere on the chart.
 *  `ctx.configs` are the RENDER configs, `stored` the visual's own. */
export const colorLegendDrawn = (ctx: PartsContext, stored: ChannelConfigs): boolean => {
	if (drawnParts(ctx).marks) return true
	const hueField = ctx.encodings.hue?.field ?? null
	return colorSections(ctx).some((s) => {
		if (s.kind !== "slot") return true
		const key = s.def.key
		if (!isColorFollowingSlot(key) || stored.colorSlots?.[key]) return false
		// Its Auto default as the render configs carry it (absent where the
		// caller folded none in: untouched, so it follows).
		const auto = ctx.configs.colorSlots?.[key]
		return auto === undefined || (hueField !== null && auto.field === hueField)
	})
}

/** The legend's sections, in the order they draw, and what folded into
 *  them. */
export type LegendSectionList = {
	sections: SectionInfo[]
	coalescedSlots: LegendChannel[]
}

/** Pure section planning + legend-box sizing for the `Legend` component:
 *  the sections (`planLegendSectionList`) in one box (`layoutLegendBox`).
 *  Returns `null` when no section ends up visible. */
export const planLegendSections = (input: PlanLegendSectionsInput): LegendPlan | null => {
	const list = planLegendSectionList(input)
	return list ? layoutLegendBox(input, list) : null
}

/** Walks the encodings, color slots, and synthetic measure sources into the
 *  ordered `SectionInfo[]` the legend renders. Returns `null` when no
 *  section ends up visible. */
export const planLegendSectionList = ({
	encodings: storedEncodings,
	configs,
	storedConfigs,
	dataset,
	overrides,
	labels,
	legendCfg,
	modeDef,
	levelOrders,
	intervalTheme,
	dataLabels,
}: PlanLegendSectionsInput): LegendSectionList | null => {
	// Interval ends (lib/intervalEnds): Color / Shape / Size varying a
	// Segment's ends by it read as one more variable, keyed on its in-memory
	// key over the end levels (the variables at the ends), so they combine
	// like channels sharing a variable. Only while a Segment draws.
	const typeOfField = (n: string): FieldType =>
		effectiveType(dataset.fields.find((f) => f.name === n)?.inferredType, overrides[n])
	const intervalPlan = resolveIntervalPlan(modeDef, storedEncodings, configs, typeOfField)
	const endLevels = intervalEndLevels(intervalPlan)
	const encodings = withIntervalEndsFields(storedEncodings, intervalPlan)
	// A thickness "Vary by" lists its variable's levels as the Size section
	// does (its pinned order, else smart-sorted — `fieldLevels`).
	const hasField = (n: string): boolean => dataset.fields.some((f) => f.name === n)
	const levelsOf = (n: string): string[] =>
		hasField(n) ? fieldLevels(dataset.rows, n, typeOfField(n), levelOrders?.[n]) : []
	const hideLength = modeDef.legend.hideLengthInThisMode
	const hideAngle = modeDef.legend.hideAngleInThisMode
	// A Shape mapping only draws where marks are point glyphs (`shapeRole`
	// "glyph" — scatter, radar, combo points; same rule as the
	// accessibility check's `shapeDrawsGlyphs`). Everywhere else (bubbles,
	// wedges, cells, packed circles…) the field changes nothing on the
	// canvas, so a legend of glyphs would describe marks that don't exist.
	const hideShape = modeDef.canvas.shapeRole !== "glyph"
	// An area chart's Outline color rings its points: the part legend
	// decodes it on the point (`outlineRingsPoints`), never on the layers.
	const hideOutlineHue = outlineRingsPoints(modeDef.canvas)
	// Likewise its Size ("area") and Shape style the points, never the
	// layers: they never join the layers' section (whose swatches are
	// areas) — they group with each other on a variable — and style the
	// points' own section where they have one (below).
	// A filled radar draws layers too (`drawsLayers`): its Shape, Size and
	// Outline color style its points (the marks), never the polygons.
	const pointsOnly = drawsLayers(modeDef, storedEncodings, configs)
	const radarLayers = pointsOnly && !isLayered(modeDef)
	const POINT_CHANNELS: ReadonlySet<string> = new Set(
		radarLayers ? ["area", "shape", "outlineHue"] : ["area", "shape"]
	)
	/** The grouping key of a channel on a variable: the variable, but an
	 *  area chart's point channels group apart from its layers' channels. */
	const groupKeyOf = (ch: string, field: string): string =>
		pointsOnly && POINT_CHANNELS.has(ch) ? `points ${field}` : field
	// The chart's parts as the menus see them (what draws, what each is
	// called), for the Color legend here and the part and thickness legends
	// below.
	const partsCtx: PartsContext = {
		modeDef,
		encodings: storedEncodings,
		configs,
		pureDensityCurve: isPureDensityCurve(modeDef, storedEncodings, configs, typeOfField),
		interval: intervalPlan,
		overlay: resolveComputedOverlay(modeDef.canvas, storedEncodings, configs, typeOfField, intervalPlan),
	}
	// Color's legend decodes what draws in Color's colors: with the marks
	// not drawn and every drawn part in a color of its own
	// (`colorLegendDrawn`), its section stays only while a part's color
	// is in Color's very colors (`colorMatched` — what folds into it while
	// legends combine); see the pass that drops it, below.
	const colorUndrawn = !colorLegendDrawn(partsCtx, storedConfigs ?? configs)
	let colorMatched = false

	// Flow modes (chord / sankey): hue OR pattern on EITHER endpoint column
	// means "style by node", and the renderers build those categorical
	// scales over the UNION of both endpoint columns in first-appearance
	// order (see useFlowScaffold's `scaleDomainNodes`). An endpoint field's
	// own column alone misses destination-only nodes and can order the rest
	// differently, so the legend would drop entries and shift the others
	// onto the wrong palette / pattern slots. Override any endpoint-field
	// section's values with the same union domain (full dataset rows,
	// matching the scaffold, so facet panels and the legend agree).
	const flowNodeUnion = (() => {
		if (!isFlowModeId(modeDef.id)) return null
		const { sourceField, targetField } = resolveFlowEndpoints(
			encodings,
			configs.connection,
			dataset
		)
		if (!sourceField || !targetField) return null
		return {
			fields: new Set([sourceField, targetField]),
			values: flowNodeNames(dataset.rows, sourceField, targetField) as unknown[],
		}
	})()

	// Group encodings (hue, saturation, brightness, pattern, opacity, shape)
	// that share a field get combined into a single swatch list whose swatches
	// show the net visual (color + pattern + opacity + shape glyph). The user
	// reported "hue + shape legends not combining when on the same field" —
	// adding shape here is what fixes that. Shape is a categorical-only
	// encoding so the combined-quantitative branch (gradient bar) remains
	// hue-only as before.
	const groupsByField = new Map<string, GroupChannel[]>()
	for (const ch of GROUP_CHANNELS) {
		if (ch === "length" && hideLength) continue
		if (ch === "angle" && hideAngle) continue
		if (ch === "shape" && hideShape) continue
		if (ch === "outlineHue" && hideOutlineHue) continue
		const f = encodings[ch]?.field
		if (!f) continue
		const key = groupKeyOf(ch, f)
		const list = groupsByField.get(key) ?? []
		list.push(ch)
		groupsByField.set(key, list)
	}

	const emittedCombinedFields = new Set<string>()
	const sections: SectionInfo[] = []
	for (const ch of LEGEND_CANDIDATE_CHANNELS) {
		const name = encodings[ch]?.field
		if (!name) continue
		// Mode-specific suppression: length is meaningless in bar mode
		// (the measure IS the bar length) and angle is meaningless in
		// pie mode (the angle IS the slice). Everywhere else — including
		// vector fields where hue/length/angle all share a field — show
		// the legend so the user can read the encoding's mapping. The
		// per-channel `legendCfg.hidden` toggle below is the user's
		// override if a legend really is redundant.
		if (ch === "length" && hideLength) continue
		if (ch === "angle" && hideAngle) continue
		if (ch === "shape" && hideShape) continue
		if (ch === "outlineHue" && hideOutlineHue) continue
		// User-driven per-channel hide toggle from the Legend sidebar section.
		if (legendCfg.hidden[ch as LegendChannel]) continue

		if (GROUP_CHANNELS.includes(ch as GroupChannel)) {
			// Combine all group encodings on this field into one section,
			// emitted at the position of its first mapped channel. Channels
			// hidden via the sidebar toggles drop out of the combined visual —
			// e.g. unchecking "pattern" while hue stays on yields a hue-only
			// swatch, even though both share a field.
			//
			// When the user turns off "Combine legends with same variables",
			// skip the field-level merge entirely: each channel emits its own
			// section (as if it were the only encoding on that field).
			const combine = legendCfg.combineSameVariable !== false
			const groupKey = groupKeyOf(ch, name)
			if (combine && emittedCombinedFields.has(groupKey)) continue
			if (combine) emittedCombinedFields.add(groupKey)
			const allChannels = combine
				? (groupsByField.get(groupKey) ?? [ch as GroupChannel])
				: [ch as GroupChannel]
			const visibleChannels = allChannels.filter(
				(c) => !legendCfg.hidden[c as LegendChannel]
			)
			if (visibleChannels.length === 0) continue
			// Interval ends: no column carries it. Its levels are the values,
			// it titles with its name and hovers on its key, and Size reads
			// the levels by rank (`intervalEndsType`).
			const ends = name === INTERVAL_ENDS_KEY
			const fieldMeta = dataset.fields.find((f) => f.name === name)
			const fieldType: FieldType = ends
				? intervalEndsType("hue")
				: effectiveType(fieldMeta?.inferredType, overrides[name])
			// Flow node styling: an endpoint field's section reads the endpoint
			// UNION (see `flowNodeUnion` above) so the legend's items and
			// palette / pattern slots match the chart's node scales.
			const fieldValues: unknown[] = ends
				? endLevels
				: flowNodeUnion && flowNodeUnion.fields.has(name)
					? flowNodeUnion.values
					: dataset.rows.map((r) => r[name])
			const derived = ends
				? { field: INTERVAL_ENDS_LABEL, highlightField: INTERVAL_ENDS_KEY }
				: { field: name }
			// Solo group channels with a standalone renderer fall through
			// to that renderer rather than CombinedGroupLegend — its
			// "composed swatch" output doesn't know how to draw a shape /
			// length / angle alone. CombinedGroupLegend kicks in only when
			// the section combines ≥2 visible channels (or when hue is
			// present, which can render a gradient bar on its own).
			const STANDALONE_SOLO = new Set<GroupChannel>([
				"shape",
				"length",
				"angle",
				"area",
			])
			const pushGroupSection = (
				chans: GroupChannel[],
				titleChannel: GroupChannel,
			) => {
				const solo = chans.length === 1 ? chans[0] : undefined
				if (solo !== undefined && STANDALONE_SOLO.has(solo)) {
					sections.push({
						kind: "single",
						channel: solo,
						...derived,
						type: ends && solo === "area" ? intervalEndsType("area") : fieldType,
						values: fieldValues,
						titleChannel,
					})
				} else {
					sections.push({
						kind: "combined",
						channels: chans,
						...derived,
						type: fieldType,
						values: fieldValues,
						titleChannel,
						...(ends && chans.includes("area") ? { areaType: intervalEndsType("area") } : {}),
					})
				}
			}
			// User-set legend title for a group channel (trimmed; "" = none).
			const titleOf = (c: GroupChannel): string =>
				labels.legendTitles?.[c as LegendChannel]?.trim() ?? ""
			const distinctTitles = new Set(
				visibleChannels.map(titleOf).filter((t) => t !== ""),
			)
			// Title-driven splitting: channels sharing a field normally collapse
			// into ONE legend. But if the user gives them ≥2 DISTINCT titles,
			// that's the signal to break them apart into a legend per title —
			// e.g. fill "Region" + outline "Status" on the same field shows two
			// legends. Giving them the same title, or titling only one, keeps
			// them combined (distinctTitles ≤ 1).
			if (distinctTitles.size >= 2) {
				// Partition by title; untitled channels collect under the
				// field-name group (their fallback header).
				const byTitle = new Map<string, GroupChannel[]>()
				for (const c of visibleChannels) {
					const key = titleOf(c) || name
					const list = byTitle.get(key) ?? []
					list.push(c)
					byTitle.set(key, list)
				}
				for (const [, chans] of byTitle) {
					// Drive each section's header off a channel that carries the
					// override (falling back to the first channel for the
					// untitled field-name group).
					const titled = chans.find((c) => titleOf(c) !== "") ?? chans[0]
					if (titled !== undefined) pushGroupSection(chans, titled)
				}
				continue
			}
			// 0 or 1 distinct title → one combined/standalone section. Drive its
			// header off whichever channel carries the title so titling only the
			// outline (with fill left blank) still labels the combined legend.
			const titled =
				visibleChannels.find((c) => titleOf(c) !== "") ?? visibleChannels[0]
			if (titled !== undefined) pushGroupSection(visibleChannels, titled)
			continue
		}

		const fieldMeta = dataset.fields.find((f) => f.name === name)
		sections.push({
			kind: "single",
			channel: ch,
			field: name,
			type: effectiveType(fieldMeta?.inferredType, overrides[name]),
			values: dataset.rows.map((r) => r[name]),
		})
	}

	// --- Hierarchy-derived channels (Top-level group / Nesting depth) ---
	// In the tree modes Fill color — and Saturation, Brightness, Opacity and
	// Pattern — can vary by a DERIVED source instead of a field (see
	// packedMeasure.ts); that has no `encodings[ch].field`, so the loop above
	// skips it. Add a discrete section per source over the same STABLE
	// dataset-order domain the renderer scales with (`topLevelGroupNames` /
	// `hierarchyDepthLevels` — the recipe useHierarchyScaffold and the Color
	// panel share), so palette slots line up with the marks and the sidebar's
	// override swatches: Color alone as the Color section it always was, the
	// channels on one source combined into composed swatches like channels
	// sharing a field ("Combine legends with same variables" off: one each).
	// They lead the legend like field-backed sections would, honor the
	// "Legends shown" toggles, and key hover on the scaffold's derived
	// sentinel since no column carries the value.
	const derivedParentField = encodings.connection?.field
	const derivedBySource = new Map<PackedDerivedSource, GroupChannel[]>()
	if (isHierarchyModeId(modeDef.id) && derivedParentField)
		// GROUP_CHANNELS order, so a combined section's lead (its swatch
		// settings' key) is the one the Legend panel's subsection edits.
		for (const ch of ["hue", "saturation", "brightness", "pattern", "opacity"] as const) {
			const source = packedSourceOf(encodings[ch])
			if (!source || legendCfg.hidden[ch]) continue
			derivedBySource.set(source, [...(derivedBySource.get(source) ?? []), ch])
		}
	if (derivedParentField && derivedBySource.size > 0) {
		const valueField = encodings.area?.field ?? null
		const idField = resolveHierarchyIdField(
			configs.connection?.hierarchyIdField ?? null,
			dataset.rows,
			dataset.fields.map((f) => f.name),
			derivedParentField,
			valueField
		)
		const derived: SectionInfo[] = []
		for (const [source, chans] of derivedBySource) {
			const values =
				source === "rootGroup"
					? topLevelGroupNames(dataset.rows, derivedParentField, idField, valueField)
					: hierarchyDepthLevels(dataset.rows, derivedParentField, idField, valueField)
			if (values.length === 0) continue
			const base = {
				field: PACKED_DERIVED_LABELS[source],
				// rootGroup is categorical; depth is ORDINAL (ordered levels,
				// colored through the ordinal palettes) — same as the marks.
				type: (source === "rootGroup" ? "categorical" : "ordinal") as FieldType,
				values,
				highlightField: hierarchyHighlightField(source),
			}
			const groups = legendCfg.combineSameVariable !== false ? [chans] : chans.map((c) => [c])
			for (const g of groups) {
				if (g.length === 1 && g[0] === "hue") derived.push({ kind: "single", channel: "hue", ...base })
				else derived.push({ kind: "combined", channels: g, ...base, titleChannel: g[0] })
			}
		}
		for (let i = derived.length - 1; i >= 0; i--) {
			const s = derived[i]
			if (s) sections.unshift(s)
		}
	}

	// --- Histogram measure (Count / Density) sections ---
	// Fill color / opacity can vary by the bins' DERIVED measure instead of a
	// field; that has no `encodings[ch].field`, so the loop above skips it. Add
	// a synthetic quantitative section per active measure source: a gradient /
	// opacity ramp titled "Count" / "Density" spanning [0, max], where `max`
	// matches the bars (shared `histogramMeasureColorDomain` — faceted charts
	// top out at the largest per-panel bin, the same domain PlotCanvas hands
	// every panel's BarPlot). Honors the per-channel hide toggle just like a
	// field-backed section.
	const measureGetType = (n: string) =>
		effectiveType(
			dataset.fields.find((f) => f.name === n)?.inferredType,
			overrides[n]
		)
	const measureSources = (
		[
			["hue", encodings.hue?.measureSource],
			["opacity", encodings.opacity?.measureSource],
		] as const
	).filter(
		// Explicit count/density check (not just truthy): the shared
		// `measureSource` slot also carries the hierarchy-derived
		// (rootGroup/depth, above) and hexbin (hexCount, below) sources,
		// which have their own sections.
		(e): e is [("hue" | "opacity"), "count" | "density"] =>
			(e[1] === "count" || e[1] === "density") &&
			!legendCfg.hidden[e[0] as LegendChannel]
	)
	if (measureSources.length > 0) {
		const domain = histogramMeasureColorDomain(
			dataset,
			encodings,
			configs,
			overrides,
			levelOrders ?? {}
		)
		if (domain && domain.max > 0) {
			for (const [channel, source] of measureSources) {
				sections.push({
					kind: "single",
					channel,
					field: source === "density" ? "Density" : "Count",
					type: "quantitative",
					values: [domain.min, domain.max],
				})
			}
		}
	}

	// --- Hexbin measure (Point count) section ---
	// Same shape as the histogram measure above: a synthetic quantitative
	// gradient over [0, maxCount]. Data-space binning means this needs no
	// plot dimensions — the SAME `resolveHexbinCells` call the renderer
	// makes, so the legend ramp and the cell colors can't disagree.
	const hexXField = encodings.x?.field
	const hexYField = encodings.y?.field
	if (
		encodings.hue?.measureSource === "hexCount" &&
		!legendCfg.hidden.hue &&
		hexXField &&
		hexYField &&
		hexbinEligible(encodings, measureGetType)
	) {
		const xField = hexXField
		const yField = hexYField
		const hex = resolveHexbinCells(
			dataset.rows.map((r) => r[xField]),
			dataset.rows.map((r) => r[yField]),
			configs.hexbin?.binCount ?? DEFAULT_HEXBIN_BIN_COUNT,
			{ min: configs.x?.min ?? undefined, max: configs.x?.max ?? undefined },
			{ min: configs.y?.min ?? undefined, max: configs.y?.max ?? undefined }
		)
		if (hex && hex.maxCount > 0) {
			sections.push({
				kind: "single",
				channel: "hue",
				field: HEXBIN_COUNT_LABEL,
				type: "quantitative",
				values: [0, hex.maxCount],
			})
		}
	}

	// --- Mark legends: the intervals' parts, the parts, thicknesses ---
	// Each is an encoding like any channel, so it combines with the legend on
	// its variable as channels sharing a variable do: "Combine legends with
	// same variables" on (the default) folds a member that shows the same
	// thing into the section on its variable (`folded` — named there, drawn
	// by its swatches), or draws it THROUGH that section's swatches; one
	// that can't be either keeps a section of its own, right after it. Off,
	// every legend key is a section of its own. A title of its own, distinct
	// from its host's, keeps a member apart; two or more distinct titles on
	// one variable split it, one section per title (`splitMarkMembers`).
	const legendTitleOf = (k: LegendChannel): string => labels.legendTitles?.[k]?.trim() ?? ""
	const carrierTitleKey = (t: CombinedSection | SingleSection): LegendChannel =>
		(t.kind === "combined" ? (t.titleChannel ?? t.channels[0]) : (t.titleChannel ?? t.channel)) as LegendChannel
	const combineMarks = legendCfg.combineSameVariable !== false
	// A member's title fits a host's while it has none of its own or the same.
	const titleFits = (key: LegendChannel, hostTitle: string): boolean => {
		const own = legendTitleOf(key)
		return own === "" || own === hostTitle
	}
	// The section on a variable whose swatches draw the marks.
	const carrierAt = (field: string): { atIndex: number; carrier: CombinedSection | SingleSection | null } => {
		const atIndex = sections.findIndex(
			(t) => (t.kind === "combined" || t.kind === "single") && (t.highlightField ?? t.field) === field
		)
		const t = atIndex >= 0 ? sections[atIndex] : undefined
		return { atIndex, carrier: t?.kind === "combined" || t?.kind === "single" ? t : null }
	}
	// Keys whose every member folded away: named by their host.
	const noteFolded = <M>(
		host: CombinedSection | SingleSection,
		all: readonly M[],
		folded: readonly M[],
		keyOf: (m: M) => LegendChannel
	) => {
		const keys = [...new Set(folded.map(keyOf))].filter((k) =>
			all.every((m) => keyOf(m) !== k || folded.includes(m))
		)
		if (keys.length > 0) host.folded = [...new Set([...(host.folded ?? []), ...keys])]
	}
	// One variable's members, split as channels sharing a variable split.
	const splitMarkMembers = <M>(members: readonly M[], keyOf: (m: M) => LegendChannel): M[][] => {
		const by = new Map<string, M[]>()
		const titles = new Set(members.map((m) => legendTitleOf(keyOf(m))).filter((t) => t !== ""))
		for (const m of members) {
			const k = !combineMarks ? keyOf(m) : titles.size >= 2 ? legendTitleOf(keyOf(m)) : ""
			by.set(k, [...(by.get(k) ?? []), m])
		}
		return [...by.values()]
	}
	// The title key of a mark section: its titled key, else its lead.
	const markTitleKey = <K extends LegendChannel>(keys: readonly K[]): K | undefined =>
		keys.find((k) => legendTitleOf(k) !== "") ?? keys[0]
	// Right after the section on its variable (past the mark sections
	// already there); with none, after the rest.
	const MARK_KINDS: ReadonlySet<SectionInfo["kind"]> = new Set(["interval", "thickness", "part"])
	const insertAfter = (atIndex: number, section: SectionInfo) => {
		let after = atIndex
		while (after >= 0 && MARK_KINDS.has(sections[after + 1]?.kind ?? "single")) after++
		if (atIndex >= 0) sections.splice(after + 1, 0, section)
		else sections.push(section)
	}

	// --- The intervals' parts (lib/intervalLegend) ---
	// One section per variable an Interval fill / line "Vary by" names — a
	// real one or the derived "Intervals" — unless a section already on that
	// variable shows the same thing (the slot legends' fold); else right
	// after it, so the two read together.
	if (intervalPlan) {
		const members = intervalLegendMembers({
			plan: intervalPlan,
			stored: storedConfigs ?? configs,
			patternField: storedEncodings.pattern?.field ?? null,
			levelsOf,
			theme: intervalTheme,
		}).filter((m) => !legendCfg.hidden[intervalMemberEntry(m)])
		const keyOf = (m: IntervalLegendMember): LegendChannel => intervalMemberEntry(m)
		for (const group of groupIntervalLegendMembers(members)) {
			const named = intervalLegendField(group.field)
			let values: unknown[]
			let type: FieldType
			let levelLabels: Record<string, string> | undefined
			if (group.field === null) {
				const levels = intervalLegendLevels(intervalPlan)
				values = levels.values
				levelLabels = levels.labels
				type = "categorical"
			} else {
				const name = group.field
				values = dataset.rows.map((r) => r[name])
				type = effectiveType(
					dataset.fields.find((f) => f.name === name)?.inferredType,
					overrides[name]
				)
			}
			const { atIndex, carrier } =
				group.field === null ? { atIndex: -1, carrier: null } : carrierAt(group.field)
			const hostTitle = carrier ? legendTitleOf(carrierTitleKey(carrier)) : ""
			const look =
				combineMarks && carrier
					? pointSectionLook({
							channels: carrier.kind === "combined" ? carrier.channels : [carrier.channel],
							values,
							type,
							configs,
						})
					: null
			const folded =
				look && carrier
					? group.members.filter(
							(member) =>
								titleFits(keyOf(member), hostTitle) &&
								intervalMemberFolds({ member, look, values, type, configs })
						)
					: []
			if (carrier && folded.length > 0) noteFolded(carrier, group.members, folded, keyOf)
			// A part in Color's very colors (combining or not): Color's
			// section decodes it.
			if (
				colorUndrawn &&
				group.field !== null &&
				group.field === storedEncodings.hue?.field &&
				group.members.some(
					(member) =>
						member.kind === "color" &&
						intervalMemberFolds({
							member,
							look: pointSectionLook({ channels: ["hue"], values, type, configs }),
							values,
							type,
							configs,
						})
				)
			)
				colorMatched = true
			const kept = group.members.filter((m) => !folded.includes(m))
			if (kept.length === 0) continue
			// Only the Interval line, on the variable of a section that draws
			// composed swatches: drawn through that section's swatches — the
			// glyph with the interval's line across it, in its own color and
			// dash — so one section decodes the points and the intervals, as
			// an Outline color on Color's variable does. A body can't be drawn
			// through a point swatch, so a fill keeps a section of its own.
			// Not where nothing draws in Color's colors: the swatch would be a
			// point no mark draws.
			if (
				combineMarks &&
				!colorUndrawn &&
				carrier?.kind === "combined" &&
				type !== "quantitative" &&
				type !== "temporal" &&
				kept.every((m) => m.side === "line" && titleFits(keyOf(m), hostTitle))
			) {
				carrier.intervalLine = true
				carrier.intervalLineKeys = [...new Set(kept.map(intervalMemberEntry))]
				// Its thickness too: the line through each swatch at its level's.
				const widths = kept.find((m) => m.kind === "width")?.widths
				if (widths) carrier.intervalLineWidths = widths
				continue
			}
			for (const part of splitMarkMembers(kept, keyOf)) {
				const legendKeys = [...new Set(part.map(intervalMemberEntry))]
				const section: IntervalSection = {
					kind: "interval",
					legendKey: legendKeys[0] as IntervalLegendKey,
					titleKey: markTitleKey(legendKeys) as IntervalLegendKey,
					legendKeys,
					...named,
					type,
					values,
					...(levelLabels ? { labels: levelLabels } : {}),
					members: part,
				}
				insertAfter(atIndex, section)
			}
		}
	}

	// The chart draws points on its lines (a combo's marks, an area chart's
	// points): a Line drawn through a Shape section's glyphs runs through
	// the points it really carries.
	const pointsOnLine = colorSections(partsCtx).some(
		(s) => s.kind === "slot" && (s.def.key === "comboPointFill" || s.def.key === "areaPointFill")
	)
	// A lone Shape section that parts are drawn through: the same section as
	// a combined one (channels: Shape alone), whose composed swatches draw a
	// line across the glyph and fill it — in place, so its position, title
	// and folds stay.
	const asCombined = (s: SingleSection, atIndex: number): CombinedSection => {
		const combined: CombinedSection = {
			kind: "combined",
			channels: ["shape"],
			field: s.field,
			type: s.type,
			values: s.values,
			...(s.titleChannel ? { titleChannel: s.titleChannel } : {}),
			...(s.highlightField ? { highlightField: s.highlightField } : {}),
			...(s.thickness ? { thickness: s.thickness } : {}),
			...(s.folded ? { folded: s.folded } : {}),
		}
		sections[atIndex] = combined
		return combined
	}

	// --- Parts (lib/partLegend) ---
	// Every part "Vary by", hidden ones included (the layer pass below reads
	// which of a layer's parts are switched off).
	let allPartMembers: PartLegendMember[] = []
	// Every part whose color / opacity / saturation / brightness the user
	// varied by a variable (an explicit pick, with levels that differ), and
	// the data labels' text color. A member the section on its variable
	// already shows folds away; the Line of a line chart and the marks'
	// Outline that differ are drawn through that section's swatches; the
	// rest is one section per variable, right after the section on its
	// variable (with none, after the rest).
	{
		const chartHueField = storedEncodings.hue?.field ?? null
		const keyOf = (m: PartLegendMember): LegendChannel => partMemberEntry(m)
		allPartMembers = [
			...partLegendMembers({ ctx: partsCtx, stored: storedConfigs ?? configs, hasField, endLevels }),
			...(dataLabels
				? dataLabelColorMembers({ cfg: dataLabels.cfg, encodings: dataLabels.encodings, hasField })
				: []),
		]
		const members = allPartMembers.filter((m) => !legendCfg.hidden[partMemberEntry(m)])
		const groups: { field: string; members: PartLegendMember[] }[] = []
		for (const m of members) {
			const group = groups.find((g) => g.field === m.field)
			if (group) group.members.push(m)
			else groups.push({ field: m.field, members: [m] })
		}
		for (const group of groups) {
			const ends = group.field === INTERVAL_ENDS_KEY
			const type: FieldType = ends ? intervalEndsType("hue") : typeOfField(group.field)
			const name = group.field
			const values: unknown[] = ends ? [...endLevels] : dataset.rows.map((r) => r[name])
			const probes = partProbes(values, type, ends ? endLevels : levelsOf(name))
			const lookCtx = {
				configs,
				values,
				type,
				...(dataLabels
					? {
							dataLabels: {
								cfg: dataLabels.cfg,
								chartEncodings: storedEncodings,
								chartHueType: chartHueField ? typeOfField(chartHueField) : null,
							},
						}
					: {}),
			}
			// Appears only when it shows: two levels draw differently. A color
			// on Color's variable in Color's own colors FOLLOWS Color — what a
			// line chart stores for its Line when Color is mapped, labels at
			// Color's palette positions: the untouched default, which adds
			// nothing whether or not legends combine (or Color's shows).
			let kept = group.members.filter(
				(m) =>
					partMemberVaries(partMemberResolver(m, lookCtx), probes) &&
					!(
						m.kind === "color" &&
						chartHueField === group.field &&
						partMemberFolds({ member: m, target: { channels: ["hue"] }, probes, ctx: lookCtx })
					)
			)
			if (kept.length === 0) continue
			const { atIndex, carrier } = carrierAt(group.field)
			const hostTitle = carrier ? legendTitleOf(carrierTitleKey(carrier)) : ""
			if (combineMarks && carrier) {
				const channels = carrier.kind === "combined" ? carrier.channels : [carrier.channel]
				const all = kept
				const folded = kept.filter(
					(member) =>
						titleFits(keyOf(member), hostTitle) &&
						partMemberFolds({ member, target: { channels }, probes, ctx: lookCtx })
				)
				if (folded.length > 0) noteFolded(carrier, all, folded, keyOf)
				kept = kept.filter((m) => !folded.includes(m))
				if (kept.length === 0) continue
			}
			// Drawn through the section's swatches: the Line across them, the
			// marks' Outline around them — while combining, on a list of
			// levels, under the section's own title. A Shape section with no
			// Color in it draws the POINTS: their own fill fills its glyphs
			// and the Line they sit on runs across them (`partComposes`), so a
			// lone Shape section takes them too, drawn as a combined one.
			const carrierChannels: readonly string[] = carrier
				? carrier.kind === "combined"
					? carrier.channels
					: [carrier.channel]
				: []
			const pointsHost = carrierChannels.includes("shape") && !carrierChannels.includes("hue")
			const host = carrier?.kind === "combined" || (carrier?.kind === "single" && pointsHost) ? carrier : null
			if (combineMarks && host && type !== "quantitative" && type !== "temporal") {
				const through = kept.filter(
					(m) =>
						partComposes(m, modeDef.canvas, { points: pointsHost, pointsOnLine }) &&
						titleFits(keyOf(m), hostTitle)
				)
				// A key drawn through whole: none of its members left apart.
				const whole = through.filter((m) => kept.every((k) => keyOf(k) !== keyOf(m) || through.includes(k)))
				if (whole.length > 0) {
					const combined = host.kind === "combined" ? host : asCombined(host, atIndex)
					combined.parts = [...(combined.parts ?? []), ...whole]
					kept = kept.filter((m) => !whole.includes(m))
				}
				if (kept.length === 0) continue
			}
			for (const part of splitMarkMembers(kept, keyOf)) {
				const legendKeys = [...new Set(part.map(partMemberEntry))]
				const section: PartSection = {
					kind: "part",
					legendKey: legendKeys[0] as LegendChannel,
					titleKey: markTitleKey(legendKeys),
					legendKeys,
					field: ends ? INTERVAL_ENDS_LABEL : name,
					type,
					values,
					highlightField: group.field,
					members: part,
				}
				insertAfter(atIndex, section)
			}
		}
	}

	// --- A lollipop's stems in Color's colors ---
	// Stems whose color follows Color's variable (no legend of their own:
	// the same colors) are drawn through that legend's glyphs; stems in one
	// color say nothing about the levels and stay out of it.
	if (drawnParts(partsCtx).stems)
		for (const t of sections) {
			if (t.kind !== "combined" || !t.channels.includes("hue")) continue
			const field = t.highlightField ?? t.field
			const ownLegend = sections.some(
				(o) => o.kind === "part" && o.highlightField === field && o.members.some((m) => m.family === "stem")
			)
			if (!ownLegend && stemsFollowColorOn(field, { configs, encodings: storedEncodings })) t.stems = true
		}

	// --- A layered chart: one legend per variable, drawn as the layers ---
	// An area chart draws each level as a layer: its patch (the fill and
	// whatever tiles or shades it), the Line along its edge and, while points
	// are drawn, the points on it. Legends combining, the section whose
	// channels fill the layers (Color, Pattern, Opacity, Saturation,
	// Brightness) on a variable — a list of levels — takes everything else
	// varying by it: the Line's color and the points' fill and ring (their
	// part legends), their glyph and size (Shape, Size on a list of levels).
	// One legend, drawn as the chart draws each level (`CombinedSection.layer`),
	// each part keeping its own "Legends shown" toggle. A point-only encoding
	// with no points drawn draws nothing on the chart: no legend.
	if (pointsOnly) {
		const pointsDrawn = drawnParts(partsCtx).points
		const POINT_FAMILIES: ReadonlySet<string> = new Set(["areaPointFill", "areaPointOutline"])

		// An area chart's points have parts of their own; a radar's are the
		// marks, its patch the Polygon fill.
		const LAYER_FAMILIES: ReadonlySet<string> = new Set(
			radarLayers ? ["polygonFill", "line"] : ["line", "areaPointFill", "areaPointOutline"]
		)
		const LAYER_CHANNELS: ReadonlySet<string> = new Set(["hue", "saturation", "brightness", "pattern", "opacity"])
		const listed = (t: SectionInfo) => t.type !== "quantitative" && t.type !== "temporal"
		// A section of point channels only (Shape, Size).
		const pointChannelsOf = (t: SectionInfo): readonly string[] | null => {
			const chans: readonly string[] | null =
				t.kind === "single" ? [t.channel] : t.kind === "combined" ? t.channels : null
			return chans && chans.length > 0 && chans.every((c) => POINT_CHANNELS.has(c)) ? chans : null
		}
		// A part section without some of its members, keyed by its first
		// remaining key; null once none is left.
		const withoutMembers = (t: PartSection, drop: (m: PartLegendMember) => boolean): PartSection | null => {
			const kept = t.members.filter((m) => !drop(m))
			if (kept.length === t.members.length) return t
			if (kept.length === 0) return null
			const legendKeys = [...new Set(kept.map(partMemberEntry))]
			const lead = legendKeys[0] as LegendChannel
			const titleKey = t.titleKey && legendKeys.includes(t.titleKey) ? t.titleKey : lead
			return { ...t, members: kept, legendKey: lead, legendKeys, titleKey }
		}
		const replaceSection = (t: SectionInfo, next: SectionInfo | null) => {
			const i = sections.indexOf(t)
			if (i < 0) return
			if (next) sections[i] = next
			else sections.splice(i, 1)
		}
		if (!pointsDrawn)
			for (const t of [...sections]) {
				if (pointChannelsOf(t)) replaceSection(t, null)
				else if (t.kind === "part") replaceSection(t, withoutMembers(t, (m) => POINT_FAMILIES.has(m.family)))
				else if (t.kind === "combined" || t.kind === "single") {
					const folded = t.folded?.filter((k) => !isAreaPointLook(k))
					if (folded && folded.length > 0) t.folded = folded
					else delete t.folded
					if (t.kind === "combined" && t.parts) {
						const parts = t.parts.filter((m) => !POINT_FAMILIES.has(m.family))
						if (parts.length > 0) t.parts = parts
						else delete t.parts
					}
				}
			}
		if (combineMarks) {
			const hosts = sections.filter(
				(t): t is CombinedSection =>
					t.kind === "combined" && listed(t) && t.channels.some((c) => LAYER_CHANNELS.has(c))
			)
			for (const host of hosts) {
				const field = host.highlightField ?? host.field
				const hostTitle = legendTitleOf(carrierTitleKey(host))
				// The edge and the point join only where they differ by level.
				const differs = { configs, encodings: storedEncodings }
				const edge = lineDiffersBy(field, { ...differs, followsColor: true })
				const layer: LayerLegend = {
					marks: radarLayers ? "radar" : "area",
					points:
						pointsDrawn &&
						pointsDifferBy(field, { ...differs, marks: radarLayers ? "marks" : "area", lineDiffers: edge }),
					edge,
					shape: false,
					size: false,
					ring: false,
					decoded: [],
					muted: [],
					decodedKeys: {},
				}
				// Shape / Size on the variable: each level's point.
				const pointSection = pointsDrawn
					? sections.find((t) => {
							const chans = pointChannelsOf(t)
							return (
								!!chans &&
								(t.kind === "single" || t.kind === "combined") &&
								(t.highlightField ?? t.field) === field &&
								listed(t) &&
								chans.every((c) => titleFits(c as LegendChannel, hostTitle))
							)
						})
					: undefined
				const pointChans = pointSection ? pointChannelsOf(pointSection) : null
				if (pointSection && pointChans) {
					layer.shape = pointChans.includes("shape")
					layer.size = pointChans.includes("area")
					layer.ring = pointChans.includes("outlineHue")
					replaceSection(pointSection, null)
				}
				// The Line drawn through it, the points' parts on the variable.
				const isLayerPart = (m: PartLegendMember) =>
					LAYER_FAMILIES.has(m.family) &&
					m.field === field &&
					titleFits(partMemberEntry(m), hostTitle)
				const taken: PartLegendMember[] = (host.parts ?? []).filter(isLayerPart)
				if (host.parts) {
					const rest = host.parts.filter((m) => !isLayerPart(m))
					if (rest.length > 0) host.parts = rest
					else delete host.parts
				}
				for (const t of [...sections]) {
					if (t.kind !== "part" || t.highlightField !== field) continue
					for (const m of t.members) if (isLayerPart(m)) taken.push(m)
					replaceSection(t, withoutMembers(t, isLayerPart))
				}
				layer.decoded = LAYER_PART_FAMILIES.filter(
					(f) => LAYER_FAMILIES.has(f) && taken.some((m) => m.family === f)
				)
				layer.decodedKeys = Object.fromEntries(
					layer.decoded.map((f) => [f, [...new Set(taken.filter((m) => m.family === f).map(partMemberEntry))]])
				)
				// Switched off: each draws its default.
				layer.muted = LAYER_PART_FAMILIES.filter(
					(f) =>
						LAYER_FAMILIES.has(f) &&
						!layer.decoded.includes(f) &&
						(pointsDrawn || !POINT_FAMILIES.has(f)) &&
						allPartMembers.some(
							(m) => m.family === f && m.field === field && legendCfg.hidden[partMemberEntry(m)]
						)
				)
				host.layer = layer
			}
		}
	}

	// --- Size and Shape on an area chart's points ---
	// They style only the points there. Where the points have a section of
	// their own on the variable (their fill or outline varies by it), its
	// swatches draw each point at its level's size and in its level's shape,
	// and Size / Shape draw no legend of their own — one per variable. A
	// number on Size keeps its own legend (sizes at breaks), as do Size and
	// Shape with no such section (one legend, together, on one variable).
	if (pointsOnly && combineMarks) {
		for (let i = sections.length - 1; i >= 0; i--) {
			const t = sections[i]
			const chans: readonly string[] | null =
				t?.kind === "single" ? [t.channel] : t?.kind === "combined" && !t.parts?.length ? t.channels : null
			if (!t || !chans || chans.length === 0 || !chans.every((c) => POINT_CHANNELS.has(c))) continue
			if (t.type === "quantitative" || t.type === "temporal") continue
			if (t.kind !== "single" && t.kind !== "combined") continue
			const field = t.highlightField ?? t.field
			const host = sections.find(
				(h): h is PartSection =>
					h.kind === "part" &&
					h.highlightField === field &&
					h.members.some((m) => {
						const form = PART_SWATCH_FORM[m.family]
						return form === "point" || form === "pointOutline"
					}) &&
					chans.every((c) => titleFits(c as LegendChannel, legendTitleOf(h.titleKey ?? h.legendKey)))
			)
			if (!host) continue
			if (chans.includes("area")) host.pointSizes = true
			if (chans.includes("shape")) host.pointShapes = true
			sections.splice(i, 1)
		}
	}

	// --- Thickness (lib/thicknessLegend) ---
	// Every stroke whose thickness varies by a variable, by the thickness
	// rule — the marks' outline, segments, the line (the Interval line's is
	// the interval legend's, above). Combined like channels sharing a
	// variable: on the variable of a section whose swatches draw the marks
	// (a Color / Pattern / … section, a Shape section), each swatch takes
	// the stroke at its level's thickness — the line or segment across it,
	// the glyph or bar outlined — and no section is added; one per variable
	// otherwise, right after the section on its variable (with none, after
	// the rest). "Combine legends with same variables" off — one section per
	// stroke then — or a distinct title given to the thickness legend, keeps
	// it a section of its own.
	{
		const members = thicknessLegendMembers({
			sizeSections: sizeSections(partsCtx),
			configs,
			encodings: storedEncodings,
			hasField,
			levelsOf,
			endLevels,
		}).filter((m) => !legendCfg.hidden[THICKNESS_LEGEND_KEYS[m.stroke]])
		const keyOf = (m: ThicknessLegendMember): LegendChannel => THICKNESS_LEGEND_KEYS[m.stroke]
		const groups: { field: string; members: ThicknessLegendMember[] }[] = []
		for (const m of members) {
			const group = groups.find((g) => g.field === m.field)
			if (group) group.members.push(m)
			else groups.push({ field: m.field, members: [m] })
		}
		for (const group of groups) {
			const ends = group.field === INTERVAL_ENDS_KEY
			const { atIndex, carrier: anyCarrier } = carrierAt(group.field)
			const carrier =
				anyCarrier?.kind === "combined" || (anyCarrier?.kind === "single" && anyCarrier.channel === "shape")
					? anyCarrier
					: null
			const targetTitle = carrier ? legendTitleOf(carrierTitleKey(carrier)) : ""
			if (
				combineMarks &&
				carrier &&
				carrier.type !== "quantitative" &&
				carrier.type !== "temporal" &&
				group.members.every((m) => titleFits(keyOf(m), targetTitle))
			) {
				carrier.thickness = [
					...(carrier.thickness ?? []),
					...group.members.map((m) => ({ stroke: m.stroke, widths: m.widths })),
				]
				continue
			}
			// No section draws the marks on this variable, but a part section
			// does draw the stroke (the Line, the marks' Outline): its
			// swatches take each level's thickness too.
			const partHost = combineMarks
				? sections.find(
						(t): t is PartSection =>
							t.kind === "part" &&
							t.highlightField === group.field &&
							group.members.every((m) =>
								t.members.some((pm) =>
									m.stroke === "line" ? pm.family === "line" : m.stroke === "outline" && pm.family === "ownOutline"
								)
							) &&
							group.members.every((m) => titleFits(keyOf(m), legendTitleOf(t.titleKey ?? t.legendKey)))
					)
				: undefined
			if (partHost) {
				partHost.thickness = [
					...(partHost.thickness ?? []),
					...group.members.map((m) => ({ stroke: m.stroke, widths: m.widths })),
				]
				continue
			}
			for (const part of splitMarkMembers(group.members, keyOf)) {
				const legendKeys = part.map((m) => THICKNESS_LEGEND_KEYS[m.stroke])
				const section: ThicknessSection = {
					kind: "thickness",
					legendKey: legendKeys[0] as ThicknessLegendKey,
					titleKey: markTitleKey(legendKeys) as ThicknessLegendKey,
					legendKeys,
					field: ends ? INTERVAL_ENDS_LABEL : group.field,
					type: ends ? intervalEndsType("hue") : typeOfField(group.field),
					values: part[0]?.levels ?? [],
					highlightField: group.field,
					members: part,
				}
				insertAfter(atIndex, section)
			}
		}
	}

	// --- Color-slot sections (e.g. the rug colored by a field) ---
	// Color slots are a parallel color-encoding system that lives outside the
	// encodings map, so the channel loop never sees them. Surface a categorical
	// legend for the rug slot when it's mapped to a field AND a rug is actually
	// drawn (a histogram or density curve is active with its rug on).
	const rugVisible = (c: ChannelConfigs["x"]): boolean =>
		c?.histogram?.showRug === true &&
		(c?.histogram?.enabled === true ||
			c?.distributionOverlay?.showDensityCurve === true)
	const rugSlot = configs.colorSlots?.rug
	if (
		rugSlot?.field &&
		!legendCfg.hidden["color:rug"] &&
		(rugVisible(configs.x) || rugVisible(configs.y))
	) {
		const fieldMeta = dataset.fields.find((f) => f.name === rugSlot.field)
		sections.push({
			kind: "slot",
			legendKey: "color:rug",
			slotKey: "rug",
			field: rugSlot.field,
			type: effectiveType(fieldMeta?.inferredType, overrides[rugSlot.field]),
			values: dataset.rows.map((r) => r[rugSlot.field as string]),
		})
	}

	// Density curve grouped by a field: one KDE per category. Coalesce the
	// fill/outline slots into a single "Density Curve" section (they're the same
	// grouping field); the swatch colors come from whichever slot carries the
	// field — outline preferred, mirroring densityCurveGroupField.
	const densityGroupField = densityCurveGroupField(configs)
	// Each slot's Color on the variable has a box; the legend draws while
	// one of them is shown.
	const densityKeys = (["densityCurveFill", "densityCurveStroke"] as const)
		.filter((k) => !!configs.colorSlots?.[k]?.field)
		.map((k): LegendChannel => `color:${k}`)
		.filter((k) => !legendCfg.hidden[k])
	if (densityGroupField && densityCurveOn(configs) && densityKeys.length > 0) {
		const slotKey: ColorSlotKey = configs.colorSlots?.densityCurveStroke?.field
			? "densityCurveStroke"
			: "densityCurveFill"
		const fieldMeta = dataset.fields.find((f) => f.name === densityGroupField)
		const [lead, ...siblings] = densityKeys
		sections.push({
			kind: "slot",
			legendKey: lead as LegendChannel,
			...(siblings.length > 0 ? { siblingKeys: siblings } : {}),
			slotKey,
			field: densityGroupField,
			type: effectiveType(fieldMeta?.inferredType, overrides[densityGroupField]),
			values: dataset.rows.map((r) => r[densityGroupField]),
		})
	}

	// --- Fold slot legends into a same-field legend they would duplicate ---
	// A distribution grouped by one variable typically colors EVERY part by
	// it: Color = group, Rug = group, Density curve fill + outline = group.
	// Each slot section above would then draw its own "Rug" / "Density
	// curve" legend with exactly the swatch rows the "group" legend already
	// shows. Treat that like the same-field merge of group channels: a slot
	// section folds into the first earlier section on its field whose
	// rendered swatch rows are identical (same categories → same fill, and an
	// outline only where that section draws one). Different palettes or
	// per-value colors keep the legends apart — each then says something the
	// other doesn't — as do a gradient field, a distinct user title on the
	// slot legend, and the "Combine legends with same variables" toggle off.
	const coalescedSlots: LegendChannel[] = []
	if (legendCfg.combineSameVariable !== false) {
		const titleOf = (s: SectionInfo): string => labels.legendTitles?.[sectionTitleKey(s)]?.trim() ?? ""
		const rowsCache = new Map<SectionInfo, string | null>()
		const rowsOf = (s: SectionInfo): string | null => {
			let rows = rowsCache.get(s)
			if (rows === undefined) {
				rows = colorSwatchRows(s, configs)
				rowsCache.set(s, rows)
			}
			return rows
		}
		for (let i = 0; i < sections.length; i++) {
			const s = sections[i]
			if (!s || s.kind !== "slot") continue
			const rows = rowsOf(s)
			if (rows === null) continue
			const slotTitle = titleOf(s)
			const target = sections
				.slice(0, i)
				.find(
					(t) =>
						t.field === s.field &&
						(slotTitle === "" || slotTitle === titleOf(t)) &&
						rowsOf(t) === rows,
				)
			if (!target) continue
			// Its keys go with it: each keeps its "Legends shown" box in the
			// legend it folded into.
			const slotKeys = [s.legendKey, ...(s.siblingKeys ?? [])]
			if (target.kind === "slot") {
				target.coalesced = [...(target.coalesced ?? []), ...slotKeys]
			} else if (target.kind === "combined" || target.kind === "single") {
				target.folded = [...new Set([...(target.folded ?? []), ...slotKeys])]
			}
			// Folded into Color's section: it draws in Color's very colors.
			if (target.kind !== "slot") colorMatched = true
			for (const k of slotKeys) coalescedSlots.push(k)
			sections.splice(i, 1)
			i--
		}
	}

	// --- Color's legend where nothing draws in Color's colors ---
	// The marks aren't drawn and every drawn part has a color of its own
	// (`colorLegendDrawn`): unless one of them draws in Color's very colors
	// (an interval part, above; a rug or density curve, here — what folds
	// into Color's section while legends combine), that section's swatches
	// would show colors found nowhere on the chart. Color leaves it, and the
	// section goes with its last channel. A field-backed section only: the
	// derived and measure Color sections belong to modes that draw their marks.
	const colorField = storedEncodings.hue?.field ?? null
	const slotInColors = (slot: Pick<SlotSection, "legendKey" | "slotKey" | "type" | "values">): boolean => {
		if (!colorField) return false
		const base = { field: colorField, type: slot.type, values: slot.values }
		const rows = colorSwatchRows({ kind: "slot", legendKey: slot.legendKey, slotKey: slot.slotKey, ...base }, configs)
		return rows !== null && rows === colorSwatchRows({ kind: "combined", channels: ["hue"], ...base }, configs)
	}
	if (
		colorUndrawn &&
		!colorMatched &&
		!sections.some((s) => s.kind === "slot" && s.field === colorField && slotInColors(s))
	) {
		const hueField = encodings.hue?.field ?? null
		for (let i = sections.length - 1; i >= 0; i--) {
			const s = sections[i]
			if (!s || (s.kind !== "single" && s.kind !== "combined")) continue
			if ((s.highlightField ?? s.field) !== hueField) continue
			if (s.kind === "single" && s.channel === "hue") sections.splice(i, 1)
			else if (s.kind === "combined" && s.channels.includes("hue")) {
				const rest = s.channels.filter((c) => c !== "hue")
				if (rest.length === 0) sections.splice(i, 1)
				else {
					s.channels = rest
					if (s.titleChannel === "hue") s.titleChannel = rest[0]
				}
			}
		}
	}

	if (sections.length === 0) return null
	// The user's order ("Legends shown" arrows), over the automatic one.
	return {
		sections: orderLegends(sections, legendCfg.order, sectionLegendKeys),
		coalescedSlots,
	}
}

/** The theme background a caller with no theme gets: none. */
const NO_LEGEND_BACKGROUND: LegendBackground = { color: "#ffffff", opacity: 0 }

/** Sizes and places ONE legend box around `sections` — every legend, or the
 *  one legend a box of its own holds while legends are formatted separately
 *  (then `legendCfg` is that legend's own, `legendOwnConfig`). `grouped`:
 *  the box sits in a group of legends on one side (`legendGroupFrame` owns
 *  the side's offsets and scrolling), so it keeps only its own size. */
export const layoutLegendBox = (
	{
		encodings,
		configs,
		labels,
		legendCfg,
		modeDef,
		insideExtras,
		plotInsets,
		insideSize,
		swatchTheme,
		swatchOf,
		themePadding,
		themeBackground = NO_LEGEND_BACKGROUND,
		measureText,
	}: PlanLegendSectionsInput,
	{ sections, coalescedSlots }: LegendSectionList,
	{ grouped = false }: { grouped?: boolean } = {},
): LegendPlan => {
	const textFont = resolveLegendTextFont(labels.baseFont, legendCfg.textFont)
	const bodyStyle: CSSProperties = {
		fontFamily: textFont.family,
		color: textFont.color,
	}

	// Compute the widest legend label so the legend can size itself to fit
	// its content rather than the fixed 224px column the old `w-56` reserved.
	// Widths come from the injected canvas measurer at the rendered font
	// (family / weight / italic); without one, fall back to the longest
	// stringified value times the 0.55-char-px constant we use elsewhere for
	// estimating proportional font widths. Add the swatch width, gap, inner
	// padding, and a small safety pad so labels don't bump the legend border.
	// Capped at LEGEND_MAX_WIDTH_PX so a single very long value doesn't blow
	// out the chart area; anything longer gets `truncate` ellipsis as before.
	const LEGEND_MIN_WIDTH_PX = 100
	const LEGEND_MAX_WIDTH_PX = 560
	// Per-channel swatch widths. ComposedSwatch / hue / shape glyphs cap at
	// 22px. Length / area / angle / vector-field swatches scale with their
	// data — length and area widths are driven by user-configurable
	// channel-config ranges, so read the actual maxima here rather than
	// guessing. We pick the widest swatch across all visible sections so
	// the legend column makes room for the worst-case row without
	// truncating its label.
	const COMPOSED_SWATCH_W = 22
	const INTERVAL_SWATCH_W = 22
	// A part section's swatch (`PartSwatch`): a line, body, point or text
	// sample in a fixed box.
	const PART_SWATCH_W = 24
	const SWATCH_PAD = 4
	const ANGLE_SWATCH_W = 24
	const OPACITY_SWATCH_W = 22
	const lengthMax = configs.length?.maxLength ?? 40
	const LENGTH_SWATCH_W = Math.max(24, lengthMax + SWATCH_PAD)
	const areaMaxRadius = configs.area?.maxRadius ?? 18
	// +6 (not SWATCH_PAD): the combined ordinal-area swatch renders in a
	// (radius + 3) * 2 box, 2px wider than the standalone AreaLegend's
	// 2r + 4 column — budget for the wider of the two render paths.
	const AREA_SWATCH_W = Math.max(24, areaMaxRadius * 2 + 6)
	const channelSwatchW = (
		ch:
			| "hue"
			| "outlineHue"
			| "saturation"
			| "brightness"
			| "pattern"
			| "opacity"
			| "shape"
			| "length"
			| "angle"
			| "area",
	) => {
		switch (ch) {
			case "length":
				return LENGTH_SWATCH_W
			case "area":
				return AREA_SWATCH_W
			case "angle":
				return ANGLE_SWATCH_W
			case "opacity":
				return OPACITY_SWATCH_W
			default:
				return COMPOSED_SWATCH_W
		}
	}
	// Per-section swatch shape / size / outline, resolved as the renderer
	// resolves them: the visual's choice, else the theme's default when the
	// caller passed one.
	const swatchShapeOf = (key: SwatchShapeChannel): LegendSwatchShape => {
		if (swatchTheme) return resolveLegendSwatchShape(legendCfg, swatchTheme, key)
		const choice = legendSwatchShape(legendCfg, key)
		return choice === "rect" || choice === "text" ? null : choice
	}
	const swatchSizeOf = (key: SwatchShapeChannel): number =>
		swatchTheme
			? resolveLegendSwatchSize(legendCfg, swatchTheme, key)
			: (legendSwatchSize(legendCfg, key) ?? 5)
	// The user's swatch outline stays inert while the outline-color encoding
	// is mapped (Legend.tsx) — no stroke widens the box then.
	const swatchOutlineWidthOf = (key: SwatchShapeChannel): number =>
		swatchTheme
			? resolveSectionOutlineWidth(legendCfg, swatchTheme, key, null)
			: (legendSwatchOutlineWidth(legendCfg, key) ?? 0)
	// Each section's swatch as the Legend draws it (`swatchOf`, lib/
	// legendSwatch); without one, the stored choices over the theme above.
	const lookOf = (s: SectionInfo): SectionSwatchLook | null => swatchOf?.(s) ?? null
	// Composed (color-style) swatch width honoring the section's swatch
	// shape + size + outline (Legend panel → Swatch): a shaped glyph draws in
	// its `swatchGlyphBox`; the default rectangle scales 18px × r/5.
	// COMPOSED_SWATCH_W stays the floor so the estimate never shrinks below
	// the historical constant.
	const composedSwatchW = (s: SectionInfo): number => {
		const look = lookOf(s)
		const key = sectionKeyOf(s)
		// Where the swatches are the Shape channel's glyphs, their size is the
		// glyph's (`shapeGlyphW`); this term keeps the floor it always had.
		const shapeGlyphs = s.kind === "combined" && s.channels.includes("shape")
		const r = look
			? shapeGlyphs
				? (swatchTheme?.legendSwatchSize ?? 5)
				: look.hueSwatchSize
			: swatchSizeOf(key)
		const shape = look ? look.hueSwatchShape : swatchShapeOf(key)
		const outline = look ? (look.swatchOutline?.width ?? 0) : swatchOutlineWidthOf(key)
		return Math.max(
			COMPOSED_SWATCH_W,
			shape === null ? Math.round(18 * (r / 5)) : swatchGlyphBox(shape, r, outline),
		)
	}
	// Widest box among a section's shape-channel glyphs at radius `r`: the
	// glyph varies per category (a star beside a circle), and the renderers
	// size every row to the widest (ShapeLegend's shared box, the combined
	// legend's reserved column).
	const widestShapeGlyphBox = (
		s: SectionInfo,
		r: number,
		strokeWidth: number,
	): number => {
		const indexer = makeShapeIndexer(s.values, s.type, configs.shape)
		return Math.max(
			0,
			max(uniqueValues(s.values, { type: s.type }), (v) =>
				swatchGlyphBox(
					resolveGlyph(indexer(v), configs.shape?.customGlyphs),
					r,
					strokeWidth,
				),
			) ?? 0,
		)
	}
	// Shape-channel glyph box (ShapeLegend / combined shape glyphs), at the
	// section's swatch size; 16px floor like the renderers. The standalone
	// Shape legend boxes its glyphs for a 1px outline; a combined one for its
	// glyphs' own.
	const shapeGlyphW = (s: SectionInfo): number => {
		const look = lookOf(s)
		return Math.max(
			16,
			widestShapeGlyphBox(
				s,
				look ? look.shapeSwatchSize : swatchSizeOf("shape"),
				look && s.kind !== "single" ? look.shapeStrokeWidth : 1,
			),
		)
	}
	// Combined ordinal-area section: its glyph — the shape channel's, else
	// the section's swatch shape, else the default shape — drawn at the area
	// scale's largest radius. AREA_SWATCH_W (a circle there) stays the floor.
	const areaGlyphW = (s: CombinedSection, key: SwatchShapeChannel): number => {
		const look = lookOf(s)
		if (s.channels.includes("shape")) {
			return Math.max(AREA_SWATCH_W, widestShapeGlyphBox(s, areaMaxRadius, look ? look.shapeStrokeWidth : 1))
		}
		const choice = look ? look.hueSwatchShape : legendSwatchShape(legendCfg, key)
		const glyph =
			typeof choice === "number" && (look || isGlyphSection(s.channels))
				? choice
				: resolveGlyph(configs.defaultShape ?? 0, configs.shape?.customGlyphs)
		// The section's outline where it draws one, else the glyph's 1px.
		const outline = look?.swatchOutline?.width ?? 0
		return Math.max(AREA_SWATCH_W, swatchGlyphBox(glyph, areaMaxRadius, outline > 0 ? outline : 1))
	}
	// Line-chart context: a combined pattern section overlays the dash line
	// through the point glyph in a wider box — mirror `composedSwatchSize`'s
	// dash route: max(22, glyph box + 8).
	const connectionMapped =
		!modeDef.legend.hideConnectionInThisMode && !!encodings.connection?.field
	// Swatch shape / size lookups key on the section's LEAD channel — same
	// resolution Legend.tsx uses when it hands the pickers' values down.
	const sectionKeyOf = sectionSwatchKey
	// A swatch drawing strokes at their levels' thicknesses (a thickness
	// section, or one folded into another's swatches): the outlined glyph
	// grows with its outline (`outlineSwatchRadius`), and a line or segment
	// runs past it — as `ComposedSwatch` sizes its dash and segment routes.
	// Every stroke at its TRUE width: no cap, so the estimate grows with it.
	const strokeSwatchW = (
		strokes: ReadonlyArray<{ stroke: ThicknessStroke; widths: Record<string, number> }>,
		size: number = swatchSizeOf("hue")
	): number => {
		const widest = (kind: ThicknessStroke | "path") =>
			strokes
				.filter((m) => (kind === "path" ? m.stroke !== "outline" : m.stroke === kind))
				.reduce((w, m) => Object.values(m.widths).reduce((v, x) => Math.max(v, x), w), 0)
		const outline = strokes.some((m) => m.stroke === "outline")
		const line = strokes.some((m) => m.stroke === "line")
		const segment = strokes.some((m) => m.stroke === "segment")
		const glyph = resolveGlyph(configs.defaultShape ?? 0, configs.shape?.customGlyphs)
		const outlineW = widest("outline")
		const glyphBox = outline
			? swatchGlyphBox(glyph, outlineSwatchRadius(size, outlineW), outlineW)
			: 0
		const pathW = widest("path")
		// The dash route (a line, with the glyph behind it while the outline
		// is decoded too): max(22, box + 8, the line + 20).
		const lineW = line
			? Math.max(22, (outline ? glyphBox : (size + SWATCH_BOX_PAD) * 2) + 8, Math.ceil(pathW) + 20)
			: 0
		// The segment route (`segmentSwatchBox`): a 20 px segment, longer
		// once it is thick, padded by half its width.
		const segmentW = segment
			? Math.ceil(Math.max(20, pathW + 16) + 2 * Math.max(2, pathW / 2))
			: 0
		return Math.max(COMPOSED_SWATCH_W, glyphBox, lineW, segmentW)
	}
	// A mark legend's own section (interval, thickness, part): its swatch as
	// it renders — the mark as it looks at the section's swatch size, or the
	// form the user picked (`lib/markSwatch`), every stroke at its true
	// width.
	const glyphMarks = modeDef.canvas.shapeRole === "glyph"
	const marksShape = configs.defaultShape ?? 0
	const markSectionSwatchW = (s: IntervalSection | ThicknessSection | PartSection): number => {
		const key = s.legendKey
		const members = sectionSwatchMembers(s)
		const opts = { glyphMarks, marksShape }
		const look = lookOf(s)?.markSwatch ?? null
		const form = look ? look.form : resolveMarkSwatchShape(legendCfg, key, members, opts)
		const natural = look ? look.natural : naturalSwatchShape(members, opts)
		// The user's outline around a swatch drawing no stroke of its own.
		const userOutline = look?.outline?.width ?? 0
		// Size folded into an area chart's points: the largest point is the
		// widest swatch (`PartSection.pointSizes`).
		const pointR =
			s.kind === "part" && s.pointSizes
				? (() => {
						const scale = makeAreaScale(s.values, s.type, configs.area)
						return max(uniqueValues(s.values, { type: s.type }), (v) => applyAreaScale(scale, v, s.type) ?? 0) ?? 0
					})()
				: 0
		const size = Math.max(look ? look.size : swatchSizeOf(key), pointR)
		const folds = s.kind === "thickness" ? s.members : (s.kind === "part" ? (s.thickness ?? []) : [])
		const foldWidest = folds.reduce((w, m) => Object.values(m.widths).reduce((v, x) => Math.max(v, x), w), 0)
		const intervalWidths = s.kind === "interval" ? s.members.find((m) => m.kind === "width")?.widths : undefined
		const partLineWidest =
			s.kind === "part"
				? s.members.reduce((w, m) => Math.max(w, partLineWidth(m.family, configs) ?? 0), 0)
				: 0
		const widest = Math.max(
			foldWidest,
			partLineWidest,
			s.kind === "interval" ? (intervalWidths ? (max(Object.values(intervalWidths)) ?? 0) : 2) : 0
		)
		if (form === natural) {
			if (s.kind === "thickness") return strokeSwatchW(s.members, size)
			if (s.kind === "interval") {
				const lineOnly = !s.members.some((m) => m.side === "fill")
				const k = size / 5
				const pad = Math.max(1, widest / 2, userOutline / 2)
				return Math.max(
					size === 5 ? INTERVAL_SWATCH_W : 0,
					Math.ceil((lineOnly ? Math.max(18 * k, widest + 16) : 18 * k) + 2 * pad)
				)
			}
			// A part's natural swatch: its layers at the section's size.
			return Math.max(
				PART_SWATCH_W * (size / 5),
				markSwatchSize({
					size,
					...(widest > 0 ? { lines: [{ stroke: "", opacity: 1, width: widest, dash: null }] } : {}),
					...(natural !== null && typeof natural === "number"
						? {
								glyph: {
									idx: natural,
									glyph: { kind: "symbol", idx: natural },
									r: size,
									fill: "",
									fillOpacity: 1,
									...(userOutline > 0 ? { stroke: "", strokeWidth: userOutline } : {}),
								},
							}
						: {}),
				}).w,
				s.thickness ? strokeSwatchW(s.thickness, size) : 0
			)
		}
		// Reshaped: the picked form drawn in the section's widest stroke (or
		// the user's outline, where it draws none of its own).
		const stroke = Math.max(1, widest, userOutline)
		return markSwatchSize(
			form === "text"
				? { size, text: { color: "" } }
				: form === "line"
					? { size, lines: [{ stroke: "", opacity: 1, width: stroke, dash: null }] }
					: form === null
						? { size, body: { fill: "", fillOpacity: 1, stroke: "", strokeWidth: stroke } }
						: {
								size,
								glyph: {
									idx: form,
									glyph: { kind: "symbol", idx: form },
									r: outlineSwatchRadius(size, stroke),
									fill: "",
									fillOpacity: 1,
									stroke: "",
									strokeWidth: stroke,
								},
							}
		).w
	}
	// The swatch size a section's folded strokes draw around.
	const sizeOf = (s: SectionInfo): number => lookOf(s)?.hueSwatchSize ?? swatchSizeOf("hue")
	// A layered chart's swatch (`ComposedSwatch`'s layer route): the patch
	// grown by its edge — the Line, at the section's Outline thickness, which
	// starts at the Line's own — and the point on top at its largest (Size on
	// the variable) in its widest glyph (Shape on it), ringed.
	const layerSwatchW = (s: CombinedSection, layer: LayerLegend): number => {
		const look = lookOf(s)
		const r = sizeOf(s)
		const shape = look ? look.hueSwatchShape : swatchShapeOf(sectionKeyOf(s))
		const edgeW = shape === "line" ? 0 : look ? (look.swatchOutline?.width ?? 0) : (partLineWidth("line", configs) ?? 0)
		const lineMax = s.thickness?.find((f) => f.stroke === "line")
		const edge = lineMax ? Math.max(edgeW, max(Object.values(lineMax.widths)) ?? 0) : edgeW
		const patch =
			shape === null ? Math.round(18 * (r / 5) + edge) : swatchGlyphBox(shape, r, shape === "line" ? 0 : edge)
		if (!layer.points) return patch
		const pointR = layer.size
			? (() => {
					const scale = makeAreaScale(s.values, s.type, configs.area)
					return max(uniqueValues(s.values, { type: s.type }), (v) => applyAreaScale(scale, v, s.type) ?? 0) ?? 0
				})()
			: (configs.defaultRadius ?? DEFAULT_RADIUS)
		const ringW = configs.shape?.outlineWidth ?? DEFAULT_SHAPE_CONFIG.outlineWidth
		const ringMax = s.thickness?.find((f) => f.stroke === "outline")
		const ring = ringMax ? Math.max(ringW, max(Object.values(ringMax.widths)) ?? 0) : ringW
		const point = layer.shape
			? widestShapeGlyphBox(s, pointR, ring)
			: swatchGlyphBox(resolveGlyph(configs.defaultShape ?? 0, configs.shape?.customGlyphs), pointR, ring)
		return Math.max(patch, point)
	}
	const sectionSwatchW = (s: SectionInfo): number => {
		const key = sectionKeyOf(s)
		if (s.kind === "thickness" || s.kind === "part" || s.kind === "interval") return markSectionSwatchW(s)
		if (s.kind === "single") {
			switch (s.channel) {
				case "length":
					return LENGTH_SWATCH_W
				case "area": {
					// The Size swatch glyph (its swatch shape, else the marks'
					// shape) at the largest radius, in its outline.
					const look = lookOf(s)
					const glyph = look
						? typeof look.hueSwatchShape === "number"
							? look.hueSwatchShape
							: 0
						: (legendCfg.auxLegendSwatchShape ?? configs.defaultShape ?? 0)
					return Math.max(
						AREA_SWATCH_W,
						swatchGlyphBox(
							resolveGlyph(glyph, configs.shape?.customGlyphs),
							areaMaxRadius,
							look ? (look.swatchOutline?.width ?? 1) : (legendCfg.auxLegendSwatchStrokeWidth ?? 1)
						)
					)
				}
				case "angle":
					return ANGLE_SWATCH_W
				case "opacity":
					return OPACITY_SWATCH_W
				case "shape":
					return Math.max(COMPOSED_SWATCH_W, shapeGlyphW(s), s.thickness ? strokeSwatchW(s.thickness, sizeOf(s)) : 0)
				default:
					return composedSwatchW(s)
			}
		}
		// Slot sections render categorical color swatches (like hue) → the
		// composed-swatch width.
		if (s.kind === "slot") return composedSwatchW(s)
		// Combined section: widest channel in the group wins. Vector-field
		// combinations (hue + length/angle) collapse to a single line-segment
		// swatch whose width is driven by the length scale's range; hue+area
		// uses AREA_SWATCH_W.
		let w = composedSwatchW(s)
		for (const c of s.channels) {
			if (c === "length") w = Math.max(w, LENGTH_SWATCH_W)
			else if (c === "area") w = Math.max(w, areaGlyphW(s, key))
			else if (c === "angle") w = Math.max(w, ANGLE_SWATCH_W)
			else if (c === "shape") w = Math.max(w, shapeGlyphW(s))
		}
		if ((connectionMapped && s.channels.includes("pattern")) || s.intervalLine || lookOf(s)?.lineThrough) {
			// The line at its own thickness: 20 px longer than it is thick.
			const lineW = lookOf(s)?.chartLineWidth
			if (lineW != null) w = Math.max(w, Math.ceil(lineW) + 20)
			const look = lookOf(s)
			const glyphR = look
				? Math.max(look.shapeSwatchSize, look.hueSwatchSize)
				: Math.max(swatchSizeOf("shape"), swatchSizeOf(key))
			const dashShape = look ? look.hueSwatchShape : swatchShapeOf(key)
			const box = s.channels.includes("shape")
				? widestShapeGlyphBox(s, glyphR, 1)
				: dashShape === "line"
					? (glyphR + SWATCH_BOX_PAD) * 2
					: swatchGlyphBox(dashShape ?? 0, glyphR, 1)
			w = Math.max(w, 22, box + 8)
		}
		if (s.thickness) w = Math.max(w, strokeSwatchW(s.thickness, sizeOf(s)))
		if (s.layer) w = Math.max(w, layerSwatchW(s, s.layer))
		return w
	}
	const maxSwatchW = sections.reduce(
		(max, s) => Math.max(max, sectionSwatchW(s)),
		COMPOSED_SWATCH_W,
	)
	const SWATCH_W = maxSwatchW
	const SWATCH_GAP = 8
	// The box's padding (the Box subsection's Margins, automatic per
	// position) — inline on the inner div, so the width estimate reads the
	// same numbers.
	const boxPadding = resolveLegendPadding(legendCfg, themePadding)
	const INNER_PAD = boxPadding.left + boxPadding.right
	const SAFETY_PAD = 6
	const labelTexts: string[] = []
	const longestLabelChars = sections.reduce((max, s) => {
		// An Intervals section's entries read their names, not their keys.
		const uniques =
			s.kind === "interval" && s.labels
				? new Set(Object.values(s.labels))
				: new Set(uniqueValues(s.values, { skipBlank: false }))
		// Quant sections render labels from RESOLVED BREAKS through the
		// user's chosen formatter — not from raw data values. A user-set
		// break of "100" or a format that adds " · 2024" can produce
		// labels longer than anything in the data. Compute the actual
		// labels for quant sections so the legend column makes room.
		const channelKey: QuantitativeLegendChannel | null =
			s.kind === "single"
				? QUANTITATIVE_LEGEND_CHANNELS.includes(
						s.channel as QuantitativeLegendChannel,
					)
					? (s.channel as QuantitativeLegendChannel)
					: null
				: s.kind === "combined"
					? ((QUANTITATIVE_LEGEND_CHANNELS.find((c) =>
							s.channels.includes(c as never),
						) as QuantitativeLegendChannel | undefined) ?? null)
					: null
		// A part section on a number or a date lists its legend breaks.
		if (s.kind === "part" && (s.type === "quantitative" || s.type === "temporal")) {
			uniques.clear()
			const breaks = resolveLegendBreaks(s.values, s.type, undefined, 5, 2)
			const fmt = buildLegendFormatter("", defaultLegendFormatter(breaks, s.type), {
				values: breaks,
				type: s.type,
			})
			for (const b of breaks) uniques.add(fmt(b))
		}
		if (channelKey && (s.type === "quantitative" || s.type === "temporal")) {
			const cfg = legendCfg.channels?.[channelKey]
			const breaks = resolveLegendBreaks(s.values, s.type, cfg, 5, 2)
			const merged = resolveLegendChannelConfig(cfg)
			const fmt = buildLegendFormatter(merged.format, defaultLegendFormatter(breaks, s.type), {
				values: breaks,
				type: s.type,
			})
			const dataExt = legendDataExtent(s.values, s.type)
			breaks.forEach((b, i) => {
				uniques.add(decorateOpenEndLabel(fmt(b), i, breaks, dataExt))
			})
		}
		for (const str of uniques) labelTexts.push(str)
		const localMax = [...uniques].reduce(
			(m, str) => Math.max(m, str.length),
			0
		)
		return Math.max(max, localMax)
	}, 0)
	const measuredLabelPx =
		measureText?.(
			labelTexts,
			textFont.family,
			textFont.size,
			textFont.weight,
			textFont.italic,
		) ?? 0
	const estimatedLabelPx =
		measuredLabelPx > 0
			? measuredLabelPx
			: longestLabelChars * textFont.size * 0.55
	// Legend section TITLES (the field name OR the user's per-channel
	// override) are often longer than the LABELS, and render at the
	// secondary-title font size (larger than text). Without measuring
	// them, a long title like "silliness_score" overflows past the
	// legend column's right edge. Walk each section's title text and
	// measure its pixel width at the SAME resolved per-legend font the
	// section renders with (base secondary size + the per-legend size
	// override) so the legend column grows to fit. Falls back to the
	// field name when no override is set — same logic LegendSection uses.
	// A LEFT-aligned title is indented to the label column (LegendSection
	// lines it up with the entry text, past the swatch + row gap), so its
	// budget must include that indent or the title's tail clips at the
	// legend's right edge even when the title alone would have fit.
	const estimatedTitlePx = sections.reduce((max, s) => {
		const keyChannel = sectionTitleKey(s)
		const override = shownLegendTitle(labels, keyChannel as LegendChannel)
		const fallback =
			s.kind === "slot" && !s.coalesced?.length ? slotLegendTitle(s) : s.field
		// Three-state: undefined → fallback name, "" → no header (0 width).
		const titleText = override === undefined ? fallback : override
		if (titleText.length === 0) return max
		const fontKey = legendFontKey(keyChannel as LegendChannel)
		const titleFont = resolveTitleFont(
			labels.baseFont,
			"legend",
			labels.fontOverrides?.[fontKey]
		)
		const measuredTitlePx =
			measureText?.(
				[titleText],
				titleFont.family,
				titleFont.size,
				titleFont.weight,
				titleFont.italic,
			) ?? 0
		const titlePx =
			measuredTitlePx > 0
				? measuredTitlePx
				: titleText.length * titleFont.size * 0.55
		const titleIndent =
			titleAlignmentOf(labels, fontKey) === "left" ? SWATCH_W + SWATCH_GAP : 0
		return Math.max(max, titleIndent + titlePx)
	}, 0)
	// When the user picks Horizontal orientation, size-style legends
	// (area / length / angle) lay every swatch out in one no-wrap row.
	// Estimate the row width by summing the ACTUAL per-stop swatch
	// widths — not N × max — so the column doesn't reserve dead space
	// for the small-value swatches. The legend's hidden width budget
	// previously used the worst-case swatch for every stop, leaving a
	// big empty right-hand gap inside the legend's border box.
	let horizontalRowEstimate = 0
	if (legendCfg.orientation === "horizontal") {
		const HORIZONTAL_INTER_SWATCH_GAP = 12
		// A horizontal entry is its swatch, a 6 px gap (`gap-1.5`) and its
		// label beside it, in one row that grows rather than wraps — so the
		// row's estimate counts every label, measured at the entry font.
		const HORIZONTAL_LABEL_GAP = 6
		const labelPx = (text: string): number => {
			const m = measureText?.([text], textFont.family, textFont.size, textFont.weight, textFont.italic) ?? 0
			return m > 0 ? m : text.length * textFont.size * 0.55
		}
		const withLabels = (widths: number[], texts: readonly string[]): number[] =>
			widths.map((w, i) => {
				const t = texts[i]
				return t === undefined ? w : w + HORIZONTAL_LABEL_GAP + labelPx(t)
			})
		const listed = (s: SectionInfo) => s.type !== "quantitative" && s.type !== "temporal"
		for (const s of sections) {
			const channelKey =
				s.kind === "single"
					? (s.channel as
							| "hue"
							| "saturation"
							| "brightness"
							| "pattern"
							| "opacity"
							| "shape"
							| "length"
							| "angle"
							| "area")
					: s.kind === "combined"
						? // Combined sections always carry ≥1 channel; "hue" fallback
							// matches the slot default's fixed-width sizing path.
							(s.channels[0] ?? "hue")
						: // Slot sections are categorical color swatches — size them
							// like hue (the else branch's fixed-width path).
							("hue" as const)
			// Compute per-stop widths matching what the renderer actually
			// draws. Area uses `2 * areaScale(v)`, length uses the length
			// scale's output, angle is fixed 24px. Categorical sections fall
			// back to the channel's upper-bound width.
			let perStopWidths: number[]
			if (s.kind === "thickness") {
				// One entry per level, each as wide as the section's widest
				// stroke swatch (the thickest line runs longest).
				const w = sectionSwatchW(s)
				perStopWidths = withLabels(
					s.values.map(() => w),
					s.values
				)
			} else if (s.kind === "part") {
				// One entry per level (a gradient's: per break), each the
				// section's swatch and its label.
				const w = sectionSwatchW(s)
				const texts = listed(s)
					? uniqueValues(s.values, { type: s.type })
					: (() => {
							const breaks = resolveLegendBreaks(s.values, s.type, undefined, 5, 2)
							const fmt = buildLegendFormatter("", defaultLegendFormatter(breaks, s.type), {
								values: breaks,
								type: s.type,
							})
							return breaks.map((b) => fmt(b))
						})()
				perStopWidths = withLabels(
					texts.map(() => w),
					texts
				)
			} else if (channelKey === "area") {
				const domain = resolveLegendDomain(
					s.values,
					s.type,
					legendCfg.channels?.area,
				) ?? undefined
				const scale = makeAreaScale(
					s.values,
					s.type,
					undefined,
					domain,
				)
				const breaks = resolveLegendBreaks(
					s.values,
					s.type,
					legendCfg.channels?.area,
					3,
					3,
				)
				perStopWidths = breaks.map((v) => {
					const r = applyAreaScale(scale, v, s.type) ?? 4
					return Math.max(24, Math.ceil(r * 2) + 4)
				})
			} else if (channelKey === "length") {
				const domain = resolveLegendDomain(
					s.values,
					s.type,
					legendCfg.channels?.length,
				) ?? undefined
				const scale = makeLengthScale(s.values, s.type, undefined, domain)
				const breaks = resolveLegendBreaks(
					s.values,
					s.type,
					legendCfg.channels?.length,
					3,
					3,
				)
				perStopWidths = breaks.map((v) => {
					const len = scale(v) ?? 10
					return Math.max(24, Math.ceil(len) + 4)
				})
			} else {
				// Angle / shape / etc.: every swatch the same fixed width, and —
				// for a list of levels — each one's label beside it.
				const uniques = uniqueValues(s.values, { skipBlank: false })
				// A gradient's swatches are its (up to five) breaks; a list's,
				// one per level.
				const stopCount = listed(s) ? uniques.length : Math.max(uniques.length, 5)
				// An interval section's swatch is its mark's, grown with its line.
				const w = s.kind === "interval" ? sectionSwatchW(s) : channelSwatchW(channelKey)
				perStopWidths = Array.from({ length: stopCount }, () => w)
				if (listed(s))
					perStopWidths = withLabels(
						perStopWidths,
						s.kind === "interval" && s.labels ? uniques.map((u) => s.labels?.[u] ?? u) : uniques
					)
			}
			if (perStopWidths.length === 0) continue
			const row =
				perStopWidths.reduce((a, b) => a + b, 0) +
				(perStopWidths.length - 1) * HORIZONTAL_INTER_SWATCH_GAP
			horizontalRowEstimate = Math.max(horizontalRowEstimate, row)
		}
	}
	const estimatedLegendWidth = Math.ceil(
		Math.max(
			SWATCH_W + SWATCH_GAP + estimatedLabelPx,
			estimatedTitlePx,
			horizontalRowEstimate,
		) +
			INNER_PAD +
			SAFETY_PAD,
	)
	const dynamicVerticalLegendWidth = Math.max(
		LEGEND_MIN_WIDTH_PX,
		Math.min(LEGEND_MAX_WIDTH_PX, estimatedLegendWidth),
	)
	// User-fixed legend width ("Legend width" in the sidebar), px-truth. When
	// set it REPLACES every auto/estimated width and every viewport cap
	// below — the user asked for exactly this many pixels — and the inner box
	// gets `vc-legend-fixed-width`, whose CSS lets labels wrap onto extra
	// lines instead of truncating or pushing a horizontal row wider. ≤ 0 /
	// null / absent = auto (the historical content sizing).
	const fixedWidth =
		legendCfg.width != null && legendCfg.width > 0
			? Math.round(legendCfg.width)
			: null
	// User-fixed legend height ("Legend height"), px-truth. The inner box is
	// pinned to it and gets `vc-legend-fixed-height`, which switches the
	// stacked entry lists (`vc-legend-rows`) from a fixed 4 px gap to the
	// `--vc-legend-row-gap` variable that `Legend` solves by measurement so
	// the content fills exactly this height. ≤ 0 / null / absent = auto.
	const fixedHeight =
		legendCfg.height != null && legendCfg.height > 0
			? Math.round(legendCfg.height)
			: null
	// If a horizontal-on-right/left legend's content still exceeds the
	// capped column width (rare — would need a section with many breaks
	// or unusually wide swatches), let the column scroll horizontally
	// rather than clipping silently. A fixed width wraps instead.
	const wantsInnerXScroll =
		fixedWidth == null &&
		legendCfg.orientation === "horizontal" &&
		(legendCfg.position === "right" || legendCfg.position === "left") &&
		horizontalRowEstimate + INNER_PAD + SAFETY_PAD > LEGEND_MAX_WIDTH_PX

	const isOutsideHorizontal =
		legendCfg.position === "top" || legendCfg.position === "bottom"
	const isInside = legendCfg.position === "inside"
	// A legend floated from Right / Left keeps the side column's box: the
	// same width (the estimate, not a hug of its text) and the same label
	// truncation, so typing an X or a Y moves it without reshaping it.
	const floatedSideColumn =
		isInside && (legendCfg.insideFrom === "left" || legendCfg.insideFrom === "right")
	const edgeBuffers = legendEdgeBuffers(legendCfg)

	// --- Multi-column layout (user's "Legend columns" ticker) ---
	// "Legend columns" is the ONLY control over how the legend SECTIONS are
	// arranged; `orientation` only ever governs how ENTRIES flow inside one
	// section (matplotlib's `ncol` + a per-legend orientation). The two are
	// deliberately independent, so "two horizontal legends stacked in one
	// column" is expressible — it was not while horizontal orientation (or a
	// top/bottom position) implicitly rowed the sections too.
	// Two shapes:
	//   • ≥2 legend sections  → pack whole sections into `effectiveCols`
	//     content-hugging columns, balanced by count. `1` means exactly one
	//     column: the sections stack, whatever the position/orientation.
	//   • exactly 1 section    → wrap that legend's ENTRY ROWS across the
	//     columns (handled inside the sub-legend via `entryColumns`). This is
	//     the one case that still forces vertical entries — there are no rows
	//     to wrap when they already flow in a line. Quantitative gradient /
	//     ramp sections (a bar, not a list) opt out for the same reason.
	const requestedColumns = Math.max(
		1,
		Math.min(6, Math.round(legendCfg.columns ?? 1)),
	)
	const sectionIsCategorical = (s: SectionInfo | undefined): boolean =>
		s !== undefined && s.type !== "quantitative" && s.type !== "temporal"
	const columnsApply =
		requestedColumns > 1 &&
		(sections.length >= 2 ||
			(sections.length === 1 && sectionIsCategorical(sections[0])))
	// Whole-section packing (≥2 legends) vs. entry-wrapping (1 legend).
	const packSections = columnsApply && sections.length >= 2
	const wrapEntries = columnsApply && sections.length === 1
	// Never reserve more columns than there is content to fill them.
	const effectiveCols = !columnsApply
		? 1
		: packSections
			? Math.min(requestedColumns, sections.length)
			: requestedColumns
	const entryColumns = wrapEntries ? effectiveCols : 1
	// ≥2 stacked legends: swatches should line up with each other vertically
	// across the sections. The widest swatch across ALL sections is published
	// as the `--vc-legend-swatch-col` CSS variable (consumed by
	// `.vc-swatch-cell`, which every entry's graphic renders inside), so each
	// swatch centers in one shared column and the labels start at one shared
	// x — whatever mix of swatch kinds the sections draw. Each section's
	// entry block also pins to the legend's left edge (`alignEntriesStart` in
	// LegendSection) instead of centering under its own title. Horizontal
	// orientation flows entries in rows, where a shared vertical swatch
	// column has no meaning.
	const alignSwatchColumn =
		sections.length >= 2 && legendCfg.orientation === "vertical"
	// Align the legend's edge against the chart's *plot area* (where the
	// gridlines actually live), not the wrapper edge: ChartCanvas's pad
	// (`CHART_PAD`) plus where the plot sits in its canvas. That is the
	// SOLVED plot when a chart has been laid out (`plotInsets`). Without one
	// it is the base margins plus the title bands — the layout's starting
	// point, true only while nothing has grown a margin (long tick labels,
	// a nudged title, a facet strip), which is why the legend used to drift
	// off the plot's edge on such charts.
	const insets = legendPlotInsets(labels, plotInsets)
	const plotTopOffset = CHART_PAD + insets.top
	const plotRightOffset = CHART_PAD + insets.right
	// The OUTER element only reserves layout space (or, for "inside" mode,
	// anchors absolutely-positioned coords). Background, padding, and border
	// live on the INNER element so the visible legend hugs its content
	// instead of stretching to fill the reserved column.
	//  - right/left: stretches vertically (so `overflow-y-auto` works), then
	//    `paddingTop` pushes the visible legend down to the plot's top edge.
	//  - top: `self-end` pulls the legend to the cross-axis (right) edge,
	//    then a right margin offsets back so the legend's right side
	//    aligns with the plot's right gridline instead of the wrapper edge.
	//  - bottom: `self-center` so the legend sits centered below the chart.
	const positionExtraClass = (() => {
		if (isInside) return ""
		if (legendCfg.position === "top") return "self-end"
		if (legendCfg.position === "bottom") return "self-center"
		return ""
	})()
	// An outside legend takes the room it needs along the axis it shares
	// with the chart (its height on top / bottom, its width at a side) and
	// the chart gets the rest, down to the smallest area the chart still
	// fits (ChartCanvas holds that floor). A legend too big for what is
	// left cannot fit, so it — not the page — is what gives way: it may
	// shrink (`min-h-0` / `min-w-0`; the chart's flex basis is 0, so all
	// the shrinking lands on the legend) and scrolls inside itself. It used
	// to be `flex-shrink-0`, and on top / bottom its overflow was hidden,
	// which pushed the plot hundreds of pixels off the page and scrolled
	// the viewport.
	const outerClass = isInside
		? "absolute z-10"
		: grouped
			? "shrink-0"
			: isOutsideHorizontal
			? `min-h-0 shrink overflow-x-auto overflow-y-auto ${positionExtraClass}`
			: `min-w-0 shrink overflow-y-auto overflow-x-auto ${positionExtraClass}`
	// Inside legends are unconstrained — let the inline-block box shrink
	// to its content so the floating legend hugs its labels. Outside
	// legends have an explicit `width: dynamicVerticalLegendWidth` on the
	// outer; the inner needs to fill that width (block, not inline-block)
	// so long labels truncate via the swatch's `truncate` class instead
	// of overflowing past the legend column's right edge.
	// A fixed width fills the outer's exact width (block) in every position
	// and switches label overflow from truncate/overflow to wrapping.
	// Padding is NOT a class: it comes from `boxPadding` (inline, below).
	const baseInnerClass =
		fixedWidth != null
			? "block vc-legend-fixed-width"
			: isInside && !floatedSideColumn
				? "inline-block"
				: wantsInnerXScroll
					? "block overflow-x-auto"
					: "block"
	const innerClass =
		fixedHeight != null
			? `${baseInnerClass} vc-legend-fixed-height`
			: baseInnerClass
	// One column of sections. Multi-column packing goes through
	// `LegendColumns` instead (see `packSections`), and the single-section
	// entry-wrap case renders its own columns — so this is always the stack.
	const sectionLayoutClass = "flex flex-col gap-4"
	// Inter-column gutter for both packed sections and wrapped entries — the
	// user's "Column gap" control. Published to descendants as the
	// `--vc-legend-col-gap` CSS variable (see `innerStyle`); the flex column
	// layouts apply it as a `marginLeft`, which — unlike CSS `column-gap` —
	// accepts NEGATIVE values, so the columns can be pulled together or made to
	// overlap. May be negative.
	const COLUMN_GAP_PX = Math.round(legendCfg.columnGap ?? 24)
	// Breathing room from the viewport edges. Left/top would otherwise cling
	// to the wrapper edge and read as cramped — these offsets give the legend
	// a consistent gap before the chart starts.
	// Upper bound for a content-sized multi-column legend, expressed against the
	// chart+legend flex container (`100%`; the app chrome / sidebar sit outside
	// it). Reserve room for the viewport gap AND a still-usable chart so a wide
	// legend can grow to fit its text but never runs off the edge and clips its
	// own padding. `undefined` when columns are inactive — single-column legends
	// keep their existing sizing untouched.
	//   • left/right: the legend competes with the chart for horizontal space,
	//     so reserve the gap + a chart minimum.
	//   • top/bottom/inside: the legend sits on the cross axis, so only the two
	//     edge gaps need reserving.
	const MIN_CHART_WIDTH_PX = 200
	const columnMaxWidth: string | undefined = !columnsApply
		? undefined
		: grouped && !isInside
			? "100%"
			: legendCfg.position === "left" || legendCfg.position === "right"
			? `calc(100% - ${OUTER_LEGEND_GAP_PX + MIN_CHART_WIDTH_PX}px)`
			: `calc(100% - ${2 * OUTER_LEGEND_GAP_PX}px)`
	// Plot-area-normalized inside coords:
	//   (insideX, insideY) = (0, 0) is the bottom-left corner of the plot
	//   (where the two axis spines meet); (1, 1) is the top-right.
	// CSS calc() lets the browser resolve the chart's actual pixel size
	// without us having to measure — the plot's insets (above) plus the
	// wrapper pad are fixed distances from the chart area's edges, so the
	// legend's anchor stays glued to the spines as the container resizes.
	const insideStyle = (): CSSProperties => {
		// `insideExtras` come from ChartCanvas — it has shrunk the chart by
		// these amounts to make room for an out-of-plot legend, so the
		// legend's calc() must reference the REDUCED plot rectangle for the
		// user's normalized coord to land where they expect.
		const plotLeftPx = CHART_PAD + insets.left + insideExtras.left
		const plotRightPx = plotRightOffset + insideExtras.right
		const plotTopPx = plotTopOffset + insideExtras.top
		const plotBottomPx = CHART_PAD + insets.bottom + insideExtras.bottom
		const horizontalReserve = plotLeftPx + plotRightPx
		const verticalReserve = plotTopPx + plotBottomPx
		// Hold the box on the canvas. The room ChartCanvas reserves brings an
		// out-of-plot legend into view exactly when shrinking the plot moves
		// it efficiently; where it does not (a tall legend anchored near the
		// plot's top, a wide one near its left), the plot keeps its size and
		// the legend slides to the edge instead. `clamp` returns its minimum
		// when the box is larger than the canvas, so the top-left stays in view.
		const keepInView = (
			value: string,
			size: number | undefined,
			near: number,
			far: number,
		): string =>
			size !== undefined && size > 0
				? `clamp(${near}px, ${value}, calc(100% - ${size + far}px))`
				: value
		const top = keepInView(
			`calc((100% - ${plotBottomPx}px) - ${legendCfg.insideY} * (100% - ${verticalReserve}px))`,
			insideSize?.height,
			edgeBuffers.top,
			edgeBuffers.bottom
		)
		// Auto X (null): hug the plot's upper-right corner by anchoring the
		// legend's RIGHT edge a small inset in from the plot's right edge —
		// left-edge anchoring can't express "in the corner" without knowing
		// the legend's rendered width.
		if (legendCfg.insideX == null) {
			return {
				right: `calc(${plotRightPx}px + ${INSIDE_AUTO_X_INSET} * (100% - ${horizontalReserve}px))`,
				top,
			}
		}
		return {
			left: keepInView(
				`calc(${plotLeftPx}px + ${legendCfg.insideX} * (100% - ${horizontalReserve}px))`,
				insideSize?.width,
				edgeBuffers.left,
				edgeBuffers.right
			),
			top,
		}
	}
	// Bottom legend centers on the *plot's* horizontal midpoint, not the
	// wrapper's — the plot's left margin (y-axis title + tick labels) is
	// wider than its right one, which shifts the plot center rightward by
	// (left - right) / 2 from the wrapper center, so we add the equivalent
	// marginLeft on top of `self-center` to compensate.
	const plotCenterShiftPx = insets.left - insets.right
	const positionOuterStyle: CSSProperties | undefined = isInside
		? {
				...insideStyle(),
				...(floatedSideColumn && !columnsApply
					? { width: dynamicVerticalLegendWidth }
					: {}),
				...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
				// An inside legend can be no taller than the canvas it sits on
				// (less the edge buffer it keeps on each side). One that is —
				// several sections stacked — gives way like an outside legend
				// does: it scrolls inside itself. Without the cap the position
				// clamp above could only keep its top in view, and the rest ran
				// off the bottom of the page.
				maxHeight: `calc(100% - ${edgeBuffers.top + edgeBuffers.bottom}px)`,
				overflowY: "auto",
			}
		: grouped
			? {
					// Its group's frame owns the side's offsets; the box keeps
					// only its own size.
					...(isOutsideHorizontal || columnsApply
						? {}
						: { width: dynamicVerticalLegendWidth }),
					...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
				}
			: legendCfg.position === "left"
			? {
					paddingTop: plotTopOffset,
					marginLeft: OUTER_LEGEND_GAP_PX,
					// Multi-column legends size to their content (capped by
					// `columnMaxWidth`); single-column keeps the width estimate.
					...(columnsApply
						? {}
						: { width: dynamicVerticalLegendWidth }),
					...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
				}
			: legendCfg.position === "right"
				? {
						paddingTop: plotTopOffset,
						marginRight: OUTER_LEGEND_GAP_PX,
						...(columnsApply
							? {}
							: { width: dynamicVerticalLegendWidth }),
						...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
					}
				: legendCfg.position === "top"
					? {
							marginRight: plotRightOffset,
							marginTop: OUTER_LEGEND_GAP_PX,
							...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
						}
					: legendCfg.position === "bottom"
						? {
								marginLeft: plotCenterShiftPx,
								marginBottom: OUTER_LEGEND_GAP_PX,
								...(columnMaxWidth ? { maxWidth: columnMaxWidth } : {}),
							}
						: undefined
	// The user's fixed width wins over the estimate AND the viewport caps: an
	// explicit "300px" must be 300px, not "at most what's left of the row".
	const outerStyle: CSSProperties | undefined =
		fixedWidth != null
			? { ...positionOuterStyle, width: fixedWidth, maxWidth: undefined }
			: positionOuterStyle
	const innerStyle: CSSProperties = {
		...bodyStyle,
		paddingTop: boxPadding.top,
		paddingRight: boxPadding.right,
		paddingBottom: boxPadding.bottom,
		paddingLeft: boxPadding.left,
		backgroundColor: backgroundPaint(
			resolveLegendBackground(legendCfg, themeBackground),
		),
		...(legendCfg.showBorder
			? {
					border: `1px solid ${legendCfg.borderColor}`,
					borderRadius: `${legendCfg.borderRadius}px`,
				}
			: {}),
		// Multi-column legends hug their content (`fit-content`) so the columns
		// sit as close as their widths allow; `maxWidth: 100%` keeps the inner
		// within the outer, which carries the viewport cap (`columnMaxWidth`).
		// `--vc-legend-col-gap` cascades the user's column gap down to the flex
		// column layouts (`LegendColumns`), applied there as a NEGATIVE-capable
		// `marginLeft`.
		...(columnsApply
			? {
					width: "fit-content",
					maxWidth: "100%",
					["--vc-legend-col-gap" as string]: `${COLUMN_GAP_PX}px`,
				}
			: {}),
		...(alignSwatchColumn
			? { ["--vc-legend-swatch-col" as string]: `${SWATCH_W}px` }
			: {}),
		// Fixed width: the inner box spans the outer exactly (overriding the
		// multi-column `fit-content`), so the border/background match the
		// width the user typed and labels wrap against that edge.
		...(fixedWidth != null ? { width: "100%", maxWidth: "100%" } : {}),
		// Fixed height: the box (padding + border included — border-box) is
		// exactly the typed height; the entry-row gap absorbs the difference.
		...(fixedHeight != null ? { height: fixedHeight } : {}),
	}

	return {
		sections,
		textFont,
		outerClass,
		outerStyle,
		innerClass,
		innerStyle,
		sectionLayoutClass,
		columnsApply,
		packSections,
		effectiveCols,
		entryColumns,
		alignSwatchColumn,
		coalescedSlots,
	}
}
