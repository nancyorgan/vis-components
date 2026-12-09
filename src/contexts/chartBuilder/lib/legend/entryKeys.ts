/** ONE KEY PER "VARY BY" (decision hide-unit, 2026-12-09). A legend entry —
 *  its "Legends shown" box, its title, its title's font — is keyed by the
 *  dropdown that varies it, not by the part it lands on: a Line's color and
 *  a Line's opacity are two boxes, so two legends no longer share a switch.
 *
 *  - A shelf channel keeps its name: `hue`, `outlineHue`, `shape`, …
 *  - A part's own menu row is `<menu>:<target key>`: `color:line`,
 *    `opacity:stem`, `saturation:areaPointFill`, `pattern:violinFill`,
 *    `dash:intervalLine`.
 *  - A stroke's thickness is `thickness:<stroke>`.
 *  - The data labels' text color is `label:color`.
 *
 *  Built from constants only, never from user values, so they are safe as
 *  saved keys (the `legend:*` font keys are the precedent). Before
 *  2026-12-09 a part's whole look shared one key (`partLine`), an
 *  interval's side one (`intervalFill`), a stroke's thickness one
 *  (`lineWidth`): `LEGACY_LEGEND_KEYS` maps each to its entries, for the
 *  visuals v20 → v21 step and the swatch settings still stored under them.
 *
 *  Pure: types from the config modules only. */

import type { ColorSlotKey, ModulationSlotKey, OpacitySlotKey } from "../channelConfig"

/** A stroke whose thickness a Size row's "Vary by" varies. */
export type ThicknessEntryStroke = "outline" | "segment" | "line" | "intervalLine"

/** A part's own "Vary by", keyed by its dropdown. */
export type LegendEntryKey =
	| `color:${ColorSlotKey}`
	| `opacity:${OpacitySlotKey}`
	| `saturation:${ModulationSlotKey}`
	| `brightness:${ModulationSlotKey}`
	| `thickness:${ThicknessEntryStroke}`
	| "pattern:violinFill"
	| "pattern:intervalFill"
	| "dash:intervalLine"
	| "label:color"

/** The keys legends were stored under before one key per "Vary by". */
export type LegacyLegendKey =
	| "rug"
	| "densityCurve"
	| "intervalFill"
	| "intervalLine"
	| "outlineWidth"
	| "segmentWidth"
	| "lineWidth"
	| "partMarkOutline"
	| "partPointOutline"
	| "partPointFill"
	| "partLine"
	| "partBody"
	| "partStem"
	| "partRegressionLine"
	| "partRegressionBand"
	| "partViolinFill"
	| "partViolinOutline"
	| "partDensityFill"
	| "partDensityOutline"
	| "partRug"
	| "dataLabelColor"

const PREFIXES = ["color:", "opacity:", "saturation:", "brightness:", "thickness:", "pattern:", "dash:", "label:"]

/** A key is a part's own "Vary by" (not a shelf channel). */
export const isLegendEntryKey = (key: string): key is LegendEntryKey => PREFIXES.some((p) => key.startsWith(p))

/** A color, opacity, saturation and brightness row of one target. */
const looks = (target: string): LegendEntryKey[] =>
	[`color:${target}`, `opacity:${target}`, `saturation:${target}`, `brightness:${target}`] as LegendEntryKey[]

/** Each old key's entries: what a value stored under it (a hidden flag, a
 *  title, a title font) is copied to. The part keys covered a part's every
 *  look; a key for a part with several targets (a point fill: an area's, a
 *  combo's, a map's) covers each. */
export const LEGACY_LEGEND_KEYS: Record<LegacyLegendKey, readonly LegendEntryKey[]> = {
	partLine: looks("line"),
	partBody: looks("polygonFill"),
	partStem: looks("stem"),
	partRegressionLine: looks("regressionStroke"),
	partRegressionBand: looks("regressionCiFill"),
	partViolinOutline: looks("violinStroke"),
	partViolinFill: [...looks("violinFill"), "pattern:violinFill"],
	partPointFill: [...looks("areaPointFill"), ...looks("comboPointFill"), ...looks("geoPointFill")],
	partPointOutline: [
		"opacity:areaPointOutline",
		"saturation:areaPointOutline",
		"brightness:areaPointOutline",
		...looks("geoPointStroke"),
	],
	partMarkOutline: ["opacity:border", "saturation:outline", "brightness:outline"],
	intervalFill: [...looks("intervalFill"), "pattern:intervalFill"],
	intervalLine: [...looks("intervalLine"), "dash:intervalLine", "thickness:intervalLine"],
	outlineWidth: ["thickness:outline"],
	segmentWidth: ["thickness:segment"],
	lineWidth: ["thickness:line"],
	rug: ["color:rug"],
	partRug: ["opacity:rug", "saturation:rug", "brightness:rug"],
	densityCurve: ["color:densityCurveFill", "color:densityCurveStroke"],
	partDensityFill: ["opacity:densityCurveFill", "saturation:densityCurveFill", "brightness:densityCurveFill"],
	partDensityOutline: ["opacity:densityCurveStroke", "saturation:densityCurveStroke", "brightness:densityCurveStroke"],
	dataLabelColor: ["label:color"],
}

export const isLegacyLegendKey = (key: string): key is LegacyLegendKey => key in LEGACY_LEGEND_KEYS

/** The old key an entry was stored under: where its swatch settings may
 *  still live (`swatchShapes`, `perLegend`, … are read through, not
 *  migrated — they belonged to a legend, which the old key named). */
export const legacyKeyOf = (entry: LegendEntryKey): LegacyLegendKey | null => {
	for (const [legacy, entries] of Object.entries(LEGACY_LEGEND_KEYS) as [LegacyLegendKey, readonly LegendEntryKey[]][])
		if (entries.includes(entry)) return legacy
	return null
}

/** The menu a part's look is set in, as its entry names it. */
export type PartLookKind = "color" | "opacity" | "saturation" | "brightness" | "pattern"

/** A part's "Vary by" in one of its menus: `color:line`, `pattern:violinFill`. */
export const partLookEntry = (kind: PartLookKind, target: string): LegendEntryKey => `${kind}:${target}` as LegendEntryKey

/** A stroke's thickness "Vary by". */
export const thicknessEntry = (stroke: ThicknessEntryStroke): LegendEntryKey => `thickness:${stroke}`

/** An entry's menu and target: `color:line` → color, line. Null for a
 *  shelf channel. */
export const entryParts = (key: string): { kind: string; target: string } | null => {
	if (!isLegendEntryKey(key)) return null
	const at = key.indexOf(":")
	return { kind: key.slice(0, at), target: key.slice(at + 1) }
}

const LOOK_KINDS: ReadonlySet<string> = new Set(["color", "opacity", "saturation", "brightness"])

/** A look (color, opacity, saturation, brightness) of one of `targets`. */
export const isLookOf = (key: string, targets: readonly string[]): boolean => {
	const p = entryParts(key)
	return p !== null && LOOK_KINDS.has(p.kind) && targets.includes(p.target)
}

/** The connecting Line's look varies (`color:line`, `opacity:line`, …). */
export const isLineLook = (key: string): boolean => isLookOf(key, ["line"])

/** The marks' own Outline's look varies (`opacity:border`,
 *  `saturation:outline`, `brightness:outline`). */
export const isOwnOutlineLook = (key: string): boolean => isLookOf(key, ["border", "outline"])

/** The points on an area chart's lines vary (their fill or their ring). */
export const isAreaPointLook = (key: string): boolean => isLookOf(key, ["areaPointFill", "areaPointOutline"])
