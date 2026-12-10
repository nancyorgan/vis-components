// Packed-circles derived channel sources — the circle-packing sibling of
// `histogramMeasure.ts`. In packed mode the hierarchy yields two values no
// dataset column carries (and that a denormalized Root / Depth column could
// silently contradict): each node's OUTERMOST ancestor group and its
// nesting depth. The Fill color menu offers "Top-level group"
// (`measureSource: "rootGroup"`) and the Saturation / Brightness / Opacity
// menus offer "Depth" (`measureSource: "depth"`).

import { buildHierarchyFromEdges, hierarchyLeafValue } from "./buildHierarchy"
import type { Encoding, EncodingChannel } from "./types"

export type PackedDerivedSource = "rootGroup" | "depth"

// The hierarchy / flow / structure family predicates moved to
// `chartModes/families.ts` alongside the bar / area / pie ones; re-exported
// here so the existing import sites keep working.
export { isFlowModeId, isHierarchyModeId } from "./chartModes/families"

/** Reserved `<select>` option values for the packed-circles derived
 * choices. Prefixed so they can't collide with a dataset column name —
 * onChange handlers compare against these BEFORE treating the value as a
 * field name (mirrors `MEASURE_OPTION_VALUE` in histogramMeasure.ts). */
export const PACKED_MEASURE_OPTION_VALUE: Record<PackedDerivedSource, string> =
	{
		rootGroup: "__pack_measure__rootGroup",
		depth: "__pack_measure__depth",
	}

export const PACKED_DERIVED_LABELS: Record<PackedDerivedSource, string> = {
	rootGroup: "Top-level group",
	depth: "Nesting depth",
}

/** The `hoveredLegendEntryAtom` field name a hierarchy chart publishes when
 * its color comes from a DERIVED source rather than a dataset column. There
 * IS no column to name — "Top-level group" and "Depth" are computed from tree
 * position — so hover keys on this sentinel instead. The leading NUL keeps it
 * un-collidable with a real field name, which matters because `rowHighlight`
 * decides relevance by asking whether the hovered field is a column of the
 * row: an unrelated chart therefore reads a derived hover as "not mine" and
 * stays untouched. Shared by the renderer scaffold (marks) and the legend
 * planner (the derived Color section's entries) so both sides key alike. */
export const hierarchyHighlightField = (source: PackedDerivedSource): string =>
	`\u0000hierarchy:${source}`

/** The channels whose dropdowns offer the derived variables. Both sources
 * fit all five: "Top-level group" is categorical (hue palette; per-group
 * opacity overrides; sat/bri spread groups evenly across their min→max;
 * pattern glyphs auto-cycle per group), "Nesting depth" is ordinal
 * (discrete levels — per-level colors / ranges / glyphs). */
const PACKED_DERIVED_CHANNELS = [
	"hue",
	"opacity",
	"saturation",
	"brightness",
	"pattern",
] as const

/** The channel's active packed-derived source, or null. Reads the shared
 * `measureSource` slot but only the packed values — histogram sources
 * (count/density) pass through as null here. */
export const packedSourceOf = (
	encoding: Encoding | undefined
): PackedDerivedSource | null =>
	encoding?.measureSource === "rootGroup" ||
	encoding?.measureSource === "depth"
		? encoding.measureSource
		: null

/** Derived options a channel's dropdown should offer. Empty outside packed
 * mode or without a mapped connection — no groups means nothing to derive
 * (a flat pack is uniformly depth 1). One list shared by the encoding
 * shelf and the option panels' "Vary by" selects so they can't drift. */
export const packedDerivedOptions = (
	channel: EncodingChannel,
	isPackedMode: boolean,
	connectionMapped: boolean
): Array<{ value: string; label: string; source: PackedDerivedSource }> => {
	if (!isPackedMode || !connectionMapped) return []
	if (!(PACKED_DERIVED_CHANNELS as readonly string[]).includes(channel))
		return []
	return (["rootGroup", "depth"] as const).map((source) => ({
		value: PACKED_MEASURE_OPTION_VALUE[source],
		label: PACKED_DERIVED_LABELS[source],
		source,
	}))
}

/** Reverse lookup: the derived source for a reserved option value, or null
 * when the value is a plain field name / empty. */
export const packedSourceForOptionValue = (
	value: string
): PackedDerivedSource | null =>
	value === PACKED_MEASURE_OPTION_VALUE.rootGroup
		? "rootGroup"
		: value === PACKED_MEASURE_OPTION_VALUE.depth
			? "depth"
			: null

/** The top-level group names — the domain of the "Top-level group" color
 * scale, in tree order. Used by the sidebar's per-group override swatches;
 * the renderer derives the same names from the packed layout's depth-1
 * nodes. Anonymous root-level leaves (blank parent) have no name and take
 * the default fill instead of a palette slot. */
export const topLevelGroupNames = (
	rows: ReadonlyArray<Record<string, unknown>>,
	parentField: string,
	idField: string | null,
	valueField: string | null,
): string[] =>
	buildHierarchyFromEdges(rows, { parentField, idField, valueField })
		.root.children.map((n) => n.label)
		.filter((l) => l !== "")

/** The depths a LEAF sits at, with something to paint (a value above
 * zero), as ordered strings ("1" = top level). What a treemap paints: its
 * containers are covered by their children, so only these depths show. */
export const hierarchyLeafDepths = (
	rows: ReadonlyArray<Record<string, unknown>>,
	parentField: string,
	idField: string | null,
	valueField: string | null,
): string[] => {
	const { root } = buildHierarchyFromEdges(rows, { parentField, idField, valueField })
	const depths = new Set<number>()
	const walk = (node: typeof root, depth: number): void => {
		if (node.children.length === 0) {
			if (depth > 0 && hierarchyLeafValue(node) > 0) depths.add(depth)
			return
		}
		for (const child of node.children) walk(child, depth + 1)
	}
	walk(root, 0)
	return [...depths].sort((a, b) => a - b).map(String)
}

/** The depth levels present in the tree, as ordered strings ("1" =
 * top-level … maxDepth). The domain of the "Nesting depth" variable —
 * depth is ORDINAL (discrete, ordered levels), so it colors through the
 * ordinal palettes rather than a gradient, and the sidebar shows one
 * override swatch per level keyed by these strings. */
export const hierarchyDepthLevels = (
	rows: ReadonlyArray<Record<string, unknown>>,
	parentField: string,
	idField: string | null,
	valueField: string | null,
): string[] => {
	const { root } = buildHierarchyFromEdges(rows, {
		parentField,
		idField,
		valueField,
	})
	let max = 0
	const walk = (node: typeof root, depth: number): void => {
		if (depth > max) max = depth
		for (const child of node.children) walk(child, depth + 1)
	}
	walk(root, 0)
	return Array.from({ length: max }, (_, i) => String(i + 1))
}
