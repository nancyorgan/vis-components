/** What the sidebar panels do beyond storing a value, applied to a
 * settings patch after it merges (`applySettings`): the seeding a pick
 * triggers, the gates a control sits behind, and the clamps and sparse
 * storage the inputs apply. Every behavior here is the lib function the
 * panel itself calls, so the two can't drift. Pure. */

import { barTotalFieldName } from "./barTotalLabel"
import { canvasSizeToggled, aspectRatioToggled, MIN_CANVAS_DIM } from "./canvasSizeEdits"
import {
	axisFlipped,
	DATA_LABELS_SINGLE_COLOR_ID,
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_HISTOGRAM_CONFIG,
	DEFAULT_LENGTH_CONFIG,
	DEFAULT_OPACITY_CATEGORICAL,
	DEFAULT_OPACITY_QUANTITATIVE,
	DEFAULT_SEGMENT_THICKNESS,
	type AxisConfig,
	type ChannelConfigs,
	type ColorSlotConfig,
	type ColorSlotKey,
	type FacetConfig,
	type ModulationSlotConfig,
	type OpacitySlotConfig,
} from "./channelConfig"
import { getChartModeDef } from "./chartMode"
import type { ChartModeDef } from "./chartModes/types"
import type { SpecProblem } from "./chartSpec"
import { defaultColorSlot, isDefaultColorSlot } from "./colorSlotDefaults"
import { COLOR_SLOT_DEFS, legacySlotColor } from "./colorSlots"
import { axisStemPatch, switchConnectionFill, withConnectionConfig } from "./connectionEdits"
import { MIN_LINE_THICKNESS } from "./connectionThickness"
import {
	deletedCustomPatternSlots,
	removeCustomPattern,
	removeCustomPatternFromMap,
} from "./customPatternSlots"
import { resolveDashGapFill } from "./dashGapFill"
import { seedLabelTextPalette } from "./dataLabelsHue"
import {
	barValueAxis,
	DATA_LABEL_POSITION_CHANNELS,
	resolveDataLabelPositions,
	withBarLabelPosition,
} from "./dataLabelsPosition"
import { BAR_TOTAL_SEED, valueFieldsPatch } from "./dataLabelsValueFields"
import { columnAlignPatch, resolveDataTableStyle } from "./dataTableConfig"
import { distributionTypeOf, distributionTypePatch, type DistributionType } from "./distributionType"
import { facetAxisMapping } from "./facetAxisMapping"
import { facetGridPatch, facetSizingPatch, type FacetSizing } from "./facetEdits"
import { levelDefaultViewport, focusRegionPatch } from "./geo/focusRegion"
import { buildQuantHueConfigFromTheme } from "./hueDefaults"
import {
	INTERVAL_ENDS_PARTS,
	INTERVAL_ENDS_SOURCE,
	intervalEndLevels,
	withIntervalEndsPartPicked,
	withoutIntervalEndsPart,
	type IntervalEndsPart,
} from "./intervalEnds"
import { intervalSettingsEffects } from "./intervalEncoding"
import {
	INTERVALS_PARTS,
	INTERVALS_SOURCE,
	withIntervalsPartPicked,
	withoutIntervalsPart,
	type IntervalsPart,
} from "./intervalsVariable"
import {
	INTERVAL_LINE_SETTING_KEYS,
	intervalLineWidthVaryBy,
	withIntervalLineDashVaryBy,
	withIntervalLineSettings,
	type IntervalLineSettings,
} from "./intervalLineStyle"
import { resolveIntervalPlan } from "./intervals"
import {
	isMarkSwatchChannel,
	type SwatchForm,
	LEGEND_CHANNELS,
	legendTitleChannels,
	mirroredVisualName,
	titleAlignmentPatch,
	titleAnglePatch,
	titlePlacementPatch,
	titleWrapPatch,
	titleVerticalAlignmentPatch,
	themeLegendBackground,
	tooltipBoxPatch,
	TOOLTIP_BOX_KEYS,
	type EncodingLegendChannel,
	type LegendBackground,
	type LabelFontKey,
	type TitlePlacement,
	type LegendChannel,
	type SwatchShapeChannel,
	type TooltipBoxKey,
} from "./labelsConfig"
import { themeChartBackground, withCustomBackground, type BackgroundFill } from "./backgroundFill"
import { legendPlanOfVisual, legendTitleGroups } from "./legend/visualLegends"
import { LIGHT_THEME_BASE } from "./systemThemes"
import {
	legendCoordinatePatch,
	legendHiddenPatch,
	legendStartPatch,
	swatchColorPatch,
	swatchOutlineColorPatch,
	swatchOutlineWidthPatch,
	swatchShapePatch,
	swatchSizePatch,
} from "./legendEdits"
import { adoptKeptAreaLine, dropKeptAreaLine, keptAreaLineColors } from "./areaLineEdits"
import { isLayered, partPaletteKind } from "./markParts"
import { MODULATION_SLOT_REGISTRY, MODULATION_SLOTS_KEY } from "./modulationSlots"
import { UNTITLED_VISUAL_NAME } from "./nameUniqueness"
import {
	normalizedOpacitySlot,
	opacityDefaultLevel,
	OPACITY_SLOT_DEFS,
	OPACITY_SLOT_REGISTRY,
} from "./opacitySlots"
import { levelOrderFromSpec, withoutSelfScope } from "./orderLevelsByField"
import { paletteIdsOf, pickHuePalette, pickLabelPalette, pickSlotPalette } from "./paletteEdits"
import { seedColorSlot, seedQuantHue } from "./seedColorSlot"
import { OUTLINE_THICKNESS_MAX, OVERLAY_LINE_THICKNESS_MAX } from "./thicknessRanges"
import {
	DEFAULT_LINE_THICKNESS_RANGE,
	DEFAULT_OUTLINE_THICKNESS_RANGE,
	fieldLevels,
	thicknessVaryByPick,
} from "./thicknessVaryBy"
import { customHtmlPatch } from "./tooltipDefaults"
import type { FieldLevelOrderSpec, FieldType, Theme, Visual } from "./types"
import { uniqueFieldValues } from "./uniqueFieldValues"
import { newVisualDraft } from "./visualDefaults"

export type SettingsDeps = {
	/** The theme the visual renders under; seeds anything the panels seed
	 *  from the theme. Without it those seeds are skipped. */
	theme?: Theme
	/** The data set's fields with their effective types. */
	fields?: ReadonlyArray<{ name: string; type: FieldType }>
	/** The data set's rows, for the settings that read the data (levels of
	 *  a field, computed orders, facet counts). */
	rows?: ReadonlyArray<Record<string, string>>
}

/** Where each point-outline part keeps its Interval ends marker and its
 * field, under `channelConfigs`: slice, slot key (none for the shape
 * config), marker key, field key. */
const INTERVAL_ENDS_PART_PATHS: Record<IntervalEndsPart, readonly [string, string | null, string, string]> = {
	outlineOpacity: ["opacitySlots", "border", "measureSource", "field"],
	outlineSaturation: ["saturationSlots", "outline", "measureSource", "field"],
	outlineBrightness: ["brightnessSlots", "outline", "measureSource", "field"],
	outlineWidth: ["shape", null, "outlineWidthMeasureSource", "outlineWidthField"],
}

/** Where each interval part keeps its "Intervals" marker and its field,
 * under `channelConfigs`: slice, slot key (none for the pattern and shape
 * configs), marker key, field key. */
const INTERVALS_PART_PATHS: Record<IntervalsPart, readonly [string, string | null, string, string]> = {
	fillColor: ["colorSlots", "intervalFill", "measureSource", "field"],
	lineColor: ["colorSlots", "intervalLine", "measureSource", "field"],
	fillOpacity: ["opacitySlots", "intervalFill", "measureSource", "field"],
	lineOpacity: ["opacitySlots", "intervalLine", "measureSource", "field"],
	fillSaturation: ["saturationSlots", "intervalFill", "measureSource", "field"],
	lineSaturation: ["saturationSlots", "intervalLine", "measureSource", "field"],
	fillBrightness: ["brightnessSlots", "intervalFill", "measureSource", "field"],
	lineBrightness: ["brightnessSlots", "intervalLine", "measureSource", "field"],
	fillPattern: ["pattern", null, "intervalFieldSource", "intervalField"],
	lineDash: ["pattern", null, "intervalLineFieldSource", "intervalLineField"],
	lineWidth: ["shape", null, "intervalLineWidthMeasureSource", "intervalLineWidthField"],
}

/** The keys a part's entry brings that its "Intervals" pick would seed
 * over: kept as sent, as a patch that sends a field with its own `hue` /
 * `opacity` / `range` keeps them. */
const INTERVALS_OWN_KEYS: Partial<Record<IntervalsPart, readonly string[]>> = {
	fillColor: ["hue", "palette", "paletteId", "singleColor", "colorRules"],
	lineColor: ["hue", "palette", "paletteId", "singleColor", "colorRules"],
	fillOpacity: ["opacity", "level"],
	lineOpacity: ["opacity", "level"],
	fillSaturation: ["range", "level"],
	lineSaturation: ["range", "level"],
	fillBrightness: ["range", "level"],
	lineBrightness: ["range", "level"],
	lineWidth: ["intervalLineWidthByValue"],
}

/** `configs` (an Intervals pick just made) with the patch's own values for
 * the part put back over the pick's seeds. */
const keepSentOwn = (
	configs: ChannelConfigs,
	patch: unknown,
	at: readonly string[],
	part: IntervalsPart
): ChannelConfigs => {
	const own = INTERVALS_OWN_KEYS[part]
	const entry = sent(patch, "channelConfigs", ...at)
	if (!own || !isObj(entry)) return configs
	const kept: Record<string, unknown> = {}
	for (const k of own) if (entry[k] !== undefined) kept[k] = entry[k]
	if (Object.keys(kept).length === 0) return configs
	const root = { ...configs } as Record<string, unknown>
	const slice = at[0] as string
	if (at.length === 1) root[slice] = { ...(root[slice] as object), ...kept }
	else {
		const map = { ...(root[slice] as Record<string, unknown>) }
		map[at[1] as string] = { ...(map[at[1] as string] as object), ...kept }
		root[slice] = map
	}
	return root as ChannelConfigs
}

/** The settings paths whose effects read the data set rows. */
export const SETTINGS_READING_ROWS = [
	"fieldLevelOrderSpecs",
	"channelConfigs.connection.thicknessField",
	// An area chart's Line picks over a kept Line item adopt its colors.
	"channelConfigs.connection.lineColors",
	"channelConfigs.length.segmentThicknessField",
	"channelConfigs.shape.outlineWidthField",
	"channelConfigs.shape.intervalLineWidthField",
	"channelConfigs.facet.rows",
	"channelConfigs.facet.cols",
	"channelConfigs.facet.proportionalSizingX",
	"channelConfigs.facet.proportionalSizingY",
] as const

const isObj = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v !== null && !Array.isArray(v)

/** Whether a settings patch touches a path whose effect reads the rows. */
export const settingsReadRows = (settings: unknown): boolean =>
	SETTINGS_READING_ROWS.some((path) => sent(settings, ...path.split(".")) !== undefined)

/** The value `patch` sends at `path`, or undefined when the path isn't in
 * it (a sent null is `null`). */
const sent = (patch: unknown, ...path: string[]): unknown => {
	let at: unknown = patch
	for (const key of path) {
		if (!isObj(at)) return undefined
		at = at[key]
	}
	return at
}
const has = (patch: unknown, ...path: string[]) => sent(patch, ...path) !== undefined

const continuous = (t: FieldType | undefined) => t === "quantitative" || t === "temporal"

/** The maps that hold one entry per mark PART: a part's color, opacity,
 * saturation or brightness (what the Color, Opacity, Saturation and
 * Brightness menus list under each part's name). A part with no entry is
 * on Auto, so these maps are sparse and `applySettings` treats them part
 * by part: only a part the patch names is stored, starting from what its
 * menu shows, and a `null` for a part removes its entry (back to Auto). */
export const PER_PART_MAPS: ReadonlySet<string> = new Set([
	"channelConfigs.colorSlots",
	"channelConfigs.opacitySlots",
	"channelConfigs.saturationSlots",
	"channelConfigs.brightnessSlots",
])

/** What the Color menu starts the first edit of a part from
 * (`ColorSlotSubsection`): the Auto default it displays (a body following
 * the Color variable keeps its "Vary by" and palette), else one color: the
 * older per-feature field it superseded, else the theme's color for it. */
const colorSlotStart = (
	key: ColorSlotKey,
	visual: Visual,
	hueType: FieldType | null,
	theme: Theme
): ColorSlotConfig => {
	const def = COLOR_SLOT_DEFS[key]
	const configs = visual.channelConfigs
	const dflt = defaultColorSlot(key, visual.encodings, configs, hueType, theme)
	// A part whose menu leads with "Auto" shows Auto, not what Auto resolves to.
	const shown = def.inherit !== undefined ? undefined : dflt
	const singleColor =
		(dflt && dflt.field === null ? dflt.singleColor : undefined) ??
		legacySlotColor(key, configs) ??
		def.themeColor(theme)
	return { field: null, singleColor, hue: DEFAULT_CATEGORICAL_HUE_CONFIG, ...shown }
}

/** The default tree a patch merges into where the visual has no stored
 * value yet (an absent slice, an absent `channelConfigs.x`): the editor's
 * own theme-seeded draft, with the color configs seeded by the mapped
 * field as the shelves seed them. The per-part maps (`PER_PART_MAPS`)
 * give each part's starting entry; only a part the patch names takes it. */
export const settingDefaults = (visual: Visual, deps: SettingsDeps): Partial<Visual> | undefined => {
	if (!deps.theme) return undefined
	const theme = deps.theme
	const draft = newVisualDraft(theme)
	const typeOf = fieldTypeLookup(visual, deps)
	const hueFor = (field: string | null | undefined) =>
		continuous(field ? typeOf(field) : undefined)
			? buildQuantHueConfigFromTheme(theme)
			: DEFAULT_CATEGORICAL_HUE_CONFIG
	const hueField = visual.encodings.hue?.field ?? null
	const hueType = hueField ? (typeOf(hueField) ?? null) : null
	const slots: Record<string, ColorSlotConfig> = {}
	for (const key of Object.keys(COLOR_SLOT_DEFS) as ColorSlotKey[])
		slots[key] = colorSlotStart(key, visual, hueType, theme)
	return {
		...draft,
		channelConfigs: {
			...draft.channelConfigs,
			hue: hueFor(visual.encodings.hue?.field),
			outlineHue: hueFor(visual.encodings.outlineHue?.field),
			length: DEFAULT_LENGTH_CONFIG,
			colorSlots: slots as ChannelConfigs["colorSlots"],
		},
	}
}

const fieldTypeLookup =
	(visual: Visual, deps: SettingsDeps) =>
	(name: string): FieldType | undefined =>
		visual.fieldTypeOverrides?.[name] ?? deps.fields?.find((f) => f.name === name)?.type

const modeOf = (visual: Visual, typeOf: (n: string) => FieldType | undefined): ChartModeDef =>
	getChartModeDef(visual.encodings, typeOf, visual.channelConfigs, visual.mapConfig)

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi)

/** The clamps the number inputs apply, by catalog path (`*` = any key). */
/** A part legend's starting form, by its key (`legend/entryKeys`). */
const markStartForm = (key: string, glyphMarks: boolean, marksShape: number): SwatchForm => {
	if (key === "label:color") return "text"
	const [kind = "", target = ""] = key.split(":")
	if (kind === "thickness") return target === "outline" ? (glyphMarks ? marksShape : null) : "line"
	if (/^(line|stem|regressionStroke|densityCurveStroke|rug|intervalLine|violinStroke|geoPointStroke)$/.test(target))
		return "line"
	if (/^(areaPointFill|areaPointOutline|comboPointFill|geoPointFill)$/.test(target)) return marksShape
	if (/^(border|outline)$/.test(target)) return glyphMarks ? marksShape : null
	return null
}

const CLAMPS: Record<string, (n: number) => number> = {
	"channelConfigs.x.categoricalTickStride": (n) => Math.max(1, Math.floor(n)),
	"channelConfigs.y.categoricalTickStride": (n) => Math.max(1, Math.floor(n)),
	"channelConfigs.x.tickLabelEvery": (n) => Math.max(1, Math.floor(n)),
	"channelConfigs.y.tickLabelEvery": (n) => Math.max(1, Math.floor(n)),
	"channelConfigs.connection.chordAxis.labelEvery": (n) => Math.max(1, Math.floor(n)),
	"channelConfigs.connection.pointEveryN": (n) => Math.max(1, Math.floor(n)),
	"channelConfigs.length.barGapPx": (n) => Math.max(0, n),
	"channelConfigs.canvasSize.width": (n) => Math.max(MIN_CANVAS_DIM, n),
	"channelConfigs.canvasSize.height": (n) => Math.max(MIN_CANVAS_DIM, n),
	"channelConfigs.canvasSize.margins.*": (n) => Math.max(0, n),
	"channelConfigs.aspectRatio.length": (n) => Math.max(0.1, n),
	"channelConfigs.aspectRatio.width": (n) => Math.max(0.1, n),
	"channelConfigs.background.opacity": (n) => clamp(n, 0, 1),
	"legendConfig.columns": (n) => clamp(Math.round(n), 1, 6),
	"legendConfig.background.opacity": (n) => clamp(n, 0, 1),
	"legendConfig.columnGap": (n) => clamp(n, -48, 96),
	"legendConfig.width": (n) => Math.max(0, n),
	"legendConfig.height": (n) => Math.max(0, n),
	"legendConfig.padding.*": (n) => Math.max(0, n),
	"legendConfig.gradientBarLength": (n) => Math.max(0, n),
	"legendConfig.gradientBarThickness": (n) => Math.max(0, n),
	"legendConfig.gradientBarBorderWidth": (n) => Math.max(0, n),
	"legendConfig.swatchSizes.*": (n) => clamp(n, 3, 20),
	"legendConfig.swatchOutlineWidths.*": (n) => clamp(n, 0, 10),
	// A swatch element's own settings (`swatchGroups[legend][element]`), as
	// the panel's Swatch rows bound them.
	"legendConfig.swatchGroups.*.*.size": (n) => clamp(n, 3, 20),
	"legendConfig.swatchGroups.*.*.outlineWidth": (n) => clamp(n, 0, 10),
	"legendConfig.swatchGroups.*.*.length": (n) => clamp(n, 4, 60),
	"tooltipConfig.hoverFadeAmount": (n) => clamp(n, 0, 1),
	"tooltipConfig.tooltipMaxWidth": (n) => Math.max(40, n),
	"tooltipConfig.tooltipCornerRadius": (n) => Math.max(0, n),
	"tooltipConfig.tooltipBackgroundOpacity": (n) => clamp(n, 0, 1),
	"tooltipConfig.tooltipShadowSize": (n) => Math.max(0, n),
	"tooltipConfig.tooltipShadowOpacity": (n) => clamp(n, 0, 1),
	"dataTableConfig.maxRows": (n) => Math.max(1, Math.round(n)),
}

const unit = (n: number) => clamp(n, 0, 1)
const lineThickness = (n: number) => Math.max(MIN_LINE_THICKNESS, n)
const outlineThickness = (n: number) => clamp(n, 0, OUTLINE_THICKNESS_MAX)
const overlayLineThickness = (n: number) => clamp(n, 0, OVERLAY_LINE_THICKNESS_MAX)

// The Size menu's thickness boxes (`thicknessRanges.ts`) and the 0 to 1
// sliders of the Opacity, Saturation and Brightness menus and of line
// smoothing. A slider cannot leave its range in the editor; a patch can.
Object.assign(CLAMPS, {
	"channelConfigs.connection.thickness": lineThickness,
	"channelConfigs.connection.thicknessByValue.*": lineThickness,
	"channelConfigs.connection.stemThickness": lineThickness,
	"channelConfigs.length.segmentThickness": lineThickness,
	"channelConfigs.length.segmentThicknessByValue.*": lineThickness,
	"channelConfigs.connection.thicknessRange.min": lineThickness,
	"channelConfigs.connection.thicknessRange.max": lineThickness,
	"channelConfigs.length.segmentThicknessRange.min": lineThickness,
	"channelConfigs.length.segmentThicknessRange.max": lineThickness,
	"channelConfigs.shape.outlineWidth": outlineThickness,
	"channelConfigs.shape.outlineWidthByValue.*": outlineThickness,
	"channelConfigs.shape.outlineWidthRange.min": outlineThickness,
	"channelConfigs.shape.outlineWidthRange.max": outlineThickness,
	"channelConfigs.shape.distributionOutlineWidth": outlineThickness,
	"channelConfigs.shape.regionOutlineWidth": outlineThickness,
	"channelConfigs.shape.densityCurveOutlineWidth": overlayLineThickness,
	"channelConfigs.shape.intervalLineWidth": overlayLineThickness,
	"channelConfigs.shape.intervalLineWidthByValue.*": overlayLineThickness,
	"channelConfigs.x.regression.strokeWidth": overlayLineThickness,
	"channelConfigs.connection.smoothing": unit,
	"channelConfigs.defaultOpacity": unit,
	"channelConfigs.defaultSaturation": unit,
	"channelConfigs.defaultBrightness": unit,
} satisfies Record<string, (n: number) => number>)
for (const channel of ["opacity", "saturation", "brightness"])
	for (const leaf of ["min", "max", "overrides.*"]) CLAMPS[`channelConfigs.${channel}.${leaf}`] = unit
// A part's own level, and the scale it varies over, for every part the
// menus list.
for (const { key } of OPACITY_SLOT_REGISTRY)
	for (const leaf of ["level", "opacity.min", "opacity.max", "opacity.overrides.*"])
		CLAMPS[`channelConfigs.opacitySlots.${key}.${leaf}`] = unit
for (const map of Object.values(MODULATION_SLOTS_KEY))
	for (const { key } of MODULATION_SLOT_REGISTRY)
		for (const leaf of ["level", "range.min", "range.max", "range.overrides.*"])
			CLAMPS[`channelConfigs.${map}.${key}.${leaf}`] = unit

/** The field a per-part entry newly varies by: the sent `field` when it is
 * a name the stored entry did not already vary by. */
const freshField = (entry: unknown, before: string | null | undefined): string | null =>
	isObj(entry) && typeof entry.field === "string" && entry.field !== (before ?? null) ? entry.field : null

/** Walk the sent paths of `patch` and clamp the stored number at each one
 * the table names — where a number is still stored there: an effect may
 * have dropped the entry (a part's opacity that says only its default). */
const applyClamps = (root: Record<string, unknown>, patch: unknown, at: string[]): void => {
	if (!isObj(patch)) return
	for (const [key, v] of Object.entries(patch)) {
		const path = [...at, key]
		if (typeof v === "number") {
			const rule =
				CLAMPS[path.join(".")] ??
				CLAMPS[[...at, "*"].join(".")] ??
				// Keyed by a legend and an element: both segments open.
				(path.length === 5 ? CLAMPS[[path[0], path[1], "*", "*", path[4]].join(".")] : undefined)
			if (rule && typeof sent(root, ...path) === "number") setAt(root, path, rule(v))
		} else if (isObj(v)) applyClamps(root, v, path)
	}
}

/** Write `value` at `path`, copying the objects along the way. */
const setAt = (root: Record<string, unknown>, path: readonly string[], value: unknown): void => {
	let at = root
	for (let i = 0; i < path.length - 1; i++) {
		const child = at[path[i]]
		const copy = isObj(child) ? { ...child } : {}
		at[path[i]] = copy
		at = copy
	}
	at[path[path.length - 1]] = value
}

/** `next` (the merged visual) with the panel behaviors the sent paths of
 * `patch` trigger. `prev` is the visual before the merge. */
export const applySettingEffects = (
	prev: Visual,
	next: Visual,
	patch: Record<string, unknown>,
	deps: SettingsDeps
): { visual: Visual; problems: SpecProblem[] } => {
	const problems: SpecProblem[] = []
	const bad = (path: string, message: string) => problems.push({ path, message })
	const theme = deps.theme
	const typeOf = fieldTypeLookup(next, deps)
	const fieldNames = deps.fields?.map((f) => f.name) ?? []
	const v = { ...next } as Record<string, unknown> & Visual
	const configs = () => v.channelConfigs
	const setConfigs = (c: ChannelConfigs) => {
		v.channelConfigs = c
	}
	const mode = modeOf(next, typeOf)
	/** A field's levels in display order; none without the rows. */
	const levelsOf = (field: string): string[] => {
		const type = typeOf(field)
		return deps.rows && type ? fieldLevels(deps.rows, field, type, v.fieldLevelOrders?.[field]) : []
	}

	// ---- Seeding -----------------------------------------------------

	// Data labels: the value checklist adds and removes composed labels; a
	// Bar total seeds its placement; coloring by a categorical field (or a
	// packed root group) seeds the text palette.
	if (has(patch, "dataLabelsEncodings")) {
		const before = prev.dataLabelsEncodings?.value
		const after = v.dataLabelsEncodings?.value
		const total = deps.fields ? barTotalFieldName(fieldNames) : null
		const cfg = v.dataLabelsConfig
		if (cfg && after && has(patch, "dataLabelsEncodings", "value")) {
			const prevFields = before?.multiField ? (before.fields ?? []) : []
			const nextFields = after.multiField ? (after.fields ?? []) : []
			if (after.multiField && nextFields.join("\u0000") !== prevFields.join("\u0000"))
				v.dataLabelsConfig = { ...cfg, ...valueFieldsPatch(cfg, prevFields, nextFields, total) }
			else if (!after.multiField && total !== null && after.field === total && before?.field !== total)
				v.dataLabelsConfig = { ...cfg, ...BAR_TOTAL_SEED }
		}
		const labelEncodings = v.dataLabelsEncodings
		if (labelEncodings)
			for (const ch of ["hue", "size"] as const) {
				const enc = labelEncodings[ch]
				// A field and a derived source are one choice: the sent one wins.
				if (!has(patch, "dataLabelsEncodings", ch) || !enc.measureSource || !enc.field) continue
				const sentField = has(patch, "dataLabelsEncodings", ch, "field")
				v.dataLabelsEncodings = {
					...labelEncodings,
					[ch]: sentField ? { ...enc, measureSource: undefined } : { ...enc, field: null },
				}
			}
		// A value with no position of its own takes the chart's axis fields,
		// stored, so the labels draw at once. A mode whose label positions
		// are locked to the axes (tile) takes no other field.
		const labels = v.dataLabelsEncodings
		if (labels && has(patch, "dataLabelsEncodings", "value")) {
			const filled = resolveDataLabelPositions(labels, v.encodings)
			let next = labels
			for (const ch of DATA_LABEL_POSITION_CHANNELS)
				if (filled[ch] !== labels[ch] && !has(patch, "dataLabelsEncodings", ch)) next = { ...next, [ch]: filled[ch] }
			// On bars, the value axis takes the Length variable, as the
			// panel's Value pick sets it, unless the patch sends that slot.
			const barAxis = barValueAxis(v.encodings)
			if (barAxis && !has(patch, "dataLabelsEncodings", barAxis))
				next = withBarLabelPosition(next, v.encodings)
			v.dataLabelsEncodings = next
		}
		if (labels && mode.labels.positionLockedToAxes)
			for (const ch of ["x", "y"] as const) {
				const field = labels[ch]?.field
				const axis = v.encodings[ch]?.field ?? null
				if (has(patch, "dataLabelsEncodings", ch) && field && field !== axis)
					bad(`dataLabelsEncodings.${ch}`, `a ${mode.id} chart's labels sit on its ${ch} axis${axis ? ` ("${axis}")` : ""}; the position can't be another field`)
			}
		const hue = v.dataLabelsEncodings?.hue
		if (hue && theme && v.dataLabelsConfig && has(patch, "dataLabelsEncodings", "hue")) {
			const seeds =
				hue.measureSource === "rootGroup" || (hue.field !== null && typeOf(hue.field) === "categorical")
			const seeded = seeds ? seedLabelTextPalette(v.dataLabelsConfig, theme) : null
			if (seeded) v.dataLabelsConfig = { ...v.dataLabelsConfig, ...seeded }
		}
	}

	// Order by: a spec computes the order; a hand order forgets the spec.
	if (has(patch, "fieldLevelOrderSpecs")) {
		const specs = { ...v.fieldLevelOrderSpecs }
		const orders = { ...v.fieldLevelOrders }
		for (const field of Object.keys(isObj(patch.fieldLevelOrderSpecs) ? patch.fieldLevelOrderSpecs : {})) {
			const spec = specs[field] as FieldLevelOrderSpec | undefined
			if (!spec) continue
			const type = typeOf(field)
			if (!type) {
				bad(`fieldLevelOrderSpecs.${field}`, `"${field}" is not a field of the data set`)
				continue
			}
			if (!deps.rows) {
				bad(`fieldLevelOrderSpecs.${field}`, `an order needs the data set rows to compute`)
				continue
			}
			const clean = withoutSelfScope(field, spec)
			const result = levelOrderFromSpec(deps.rows, field, type, clean, typeOf)
			if ("problem" in result) {
				bad(`fieldLevelOrderSpecs.${field}`, result.problem)
				continue
			}
			specs[field] = clean
			orders[field] = result.order
		}
		v.fieldLevelOrderSpecs = specs
		v.fieldLevelOrders = orders
	}
	if (has(patch, "fieldLevelOrders")) {
		const specs = { ...v.fieldLevelOrderSpecs }
		for (const field of Object.keys(isObj(patch.fieldLevelOrders) ? patch.fieldLevelOrders : {})) {
			if (!has(patch, "fieldLevelOrderSpecs", field)) delete specs[field]
		}
		v.fieldLevelOrderSpecs = specs
	}

	// Connection: fill polygon moves y to length and stacks; an axis-stem
	// mode seeds its threshold; thickness by field seeds one entry per level.
	if (has(patch, "channelConfigs", "connection")) {
		const fill = sent(patch, "channelConfigs", "connection", "fill")
		if (theme && (fill === "area" || fill === "line") && fill !== prev.channelConfigs?.connection?.fill) {
			const hueField = v.encodings.hue?.field ?? null
			const switched = switchConnectionFill(
				v.encodings,
				configs(),
				fill,
				theme,
				hueField ? (typeOf(hueField) ?? "categorical") : null
			)
			v.encodings = switched.encodings
			setConfigs(switched.configs)
		}
		const connection = configs().connection
		if (connection && has(patch, "channelConfigs", "connection", "axisStem")) {
			const stemmed = axisStemPatch(connection, connection.axisStem)
			setConfigs(
				theme
					? withConnectionConfig(configs(), theme, stemmed)
					: { ...configs(), connection: { ...connection, ...stemmed } }
			)
		}
		// An area chart's Line rows over a Line item kept from a line chart
		// (`areaLineEdits`): a palette or one line color drops the item; picks
		// for levels adopt it first (its drawn colors under the picks sent).
		const keptLine = prev.channelConfigs?.colorSlots?.line
		if (isLayered(mode) && keptLine && !has(patch, "channelConfigs", "colorSlots", "line")) {
			const linePick = (key: string) => has(patch, "channelConfigs", "connection", key)
			if (linePick("linePalette") || linePick("linePaletteId") || linePick("strokeColor"))
				setConfigs(dropKeptAreaLine(configs()))
			else if (linePick("lineColors")) {
				const hueField = v.encodings.hue?.field ?? null
				const hueType = hueField ? typeOf(hueField) : undefined
				const drawn =
					deps.rows && hueType
						? keptAreaLineColors({ configs: prev.channelConfigs, encodings: v.encodings, hueType, rows: deps.rows })
						: null
				const picks = sent(patch, "channelConfigs", "connection", "lineColors")
				const adopted = adoptKeptAreaLine(configs(), drawn ?? {})
				setConfigs({
					...adopted,
					connection: {
						...(adopted.connection ?? DEFAULT_CONNECTION_CONFIG),
						lineColors: { ...drawn, ...(isObj(picks) ? (picks as Record<string, string>) : {}) },
					},
				})
			}
		}
		const c = configs().connection
		if (
			c &&
			has(patch, "channelConfigs", "connection", "thicknessField") &&
			!has(patch, "channelConfigs", "connection", "thicknessByValue")
		) {
			const field = c.thicknessField ?? null
			// As the Size panel seeds it: a category's levels, a number's range.
			const seeded = field
				? thicknessVaryByPick({
						type: typeOf(field),
						levels: () => levelsOf(field),
						thickness: c.thickness,
						range: c.thicknessRange,
						defaultRange: DEFAULT_LINE_THICKNESS_RANGE,
					})
				: { byValue: {} }
			setConfigs({
				...configs(),
				connection: { ...c, thicknessByValue: seeded.byValue, ...(seeded.range ? { thicknessRange: seeded.range } : {}) },
			})
		}
	}
	// Interval: sent pairs clear the single ± variable (the shelf row's
	// exclusivity), each side a quantitative variable; a Draw-as pick fits.
	if (has(patch, "channelConfigs", "interval")) {
		const interval = intervalSettingsEffects(prev, v, typeOf)
		v.encodings = interval.visual.encodings
		setConfigs(interval.visual.channelConfigs)
		for (const p of interval.problems) problems.push(p)
		// The Interval line's cap and dash follow-ons, stored sparse as the
		// Interval / Pattern panels store them (`withIntervalLineSettings`):
		// a value sent at its untouched state ("round", false, null, {}) drops.
		const sentLine = INTERVAL_LINE_SETTING_KEYS.filter((k) => has(patch, "channelConfigs", "interval", k))
		if (sentLine.length > 0) {
			const iv = configs().interval ?? {}
			const next: Partial<IntervalLineSettings> = {}
			for (const k of sentLine) Object.assign(next, { [k]: iv[k] })
			setConfigs(withIntervalLineSettings(configs(), next))
		}
	}
	if (
		has(patch, "channelConfigs", "length", "segmentThicknessField") &&
		!has(patch, "channelConfigs", "length", "segmentThicknessByValue")
	) {
		const l = { ...DEFAULT_LENGTH_CONFIG, ...configs().length }
		const field = l.segmentThicknessField ?? null
		const thickness = l.segmentThickness ?? DEFAULT_SEGMENT_THICKNESS
		// As the Size panel seeds it: a category's levels, a number's range.
		const seeded = field
			? thicknessVaryByPick({
					type: typeOf(field),
					levels: () => levelsOf(field),
					thickness,
					range: l.segmentThicknessRange,
					defaultRange: DEFAULT_LINE_THICKNESS_RANGE,
				})
			: { byValue: {} }
		setConfigs({
			...configs(),
			length: { ...l, segmentThicknessByValue: seeded.byValue, ...(seeded.range ? { segmentThicknessRange: seeded.range } : {}) },
		})
	}
	// Interval ends on a point-outline part's own "Vary by"
	// (lib/intervalEnds): a sent marker is the pick the panel makes (the
	// field cleared, the menu's seeds); a field (or none) sent to a part
	// holding it replaces it, as on the panel.
	{
		// The slots share one type, but only the point outline's are end
		// glyphs, and only the intervals' parts vary by Intervals: either
		// marker anywhere else is refused.
		for (const [map, own] of [
			["opacitySlots", "border"],
			["saturationSlots", "outline"],
			["brightnessSlots", "outline"],
			["colorSlots", null],
		] as const) {
			const slots = sent(patch, "channelConfigs", map)
			for (const key of isObj(slots) ? Object.keys(slots) : []) {
				const marker = sent(slots, key, "measureSource")
				if (marker === undefined || marker === null) continue
				if (marker === INTERVALS_SOURCE) {
					if (key !== "intervalFill" && key !== "intervalLine")
						bad(
							`channelConfigs.${map}.${key}.measureSource`,
							`only the intervals' parts ("${map}.intervalFill", "${map}.intervalLine") can vary by "${INTERVALS_SOURCE}"`
						)
				} else if (key !== own || marker !== INTERVAL_ENDS_SOURCE)
					bad(
						`channelConfigs.${map}.${key}.measureSource`,
						own
							? `only the point outline ("${map}.${own}") can vary by "${INTERVAL_ENDS_SOURCE}", and only the intervals' parts by "${INTERVALS_SOURCE}"`
							: `only the intervals' parts ("${map}.intervalFill", "${map}.intervalLine") can vary by "${INTERVALS_SOURCE}"`
					)
			}
		}
		const chartMode = modeOf(v, typeOf)
		const levels = intervalEndLevels(resolveIntervalPlan(chartMode, v.encodings, configs(), typeOf))
		for (const part of INTERVAL_ENDS_PARTS) {
			const [slice, key, marker, fieldKey] = INTERVAL_ENDS_PART_PATHS[part]
			const at = key ? [slice, key] : [slice]
			if (sent(patch, "channelConfigs", ...at, marker) === INTERVAL_ENDS_SOURCE)
				setConfigs(withIntervalEndsPartPicked(configs(), part, { levels, theme }))
			else if (sent(patch, "channelConfigs", ...at, fieldKey) !== undefined)
				setConfigs(withoutIntervalEndsPart(configs(), part))
		}
	}
	// "Intervals" on an interval part's "Vary by" (lib/intervalsVariable): a
	// sent marker is the pick the panel makes (the field cleared, the menu's
	// seeds), with whatever the patch brings of its own (per-level colors,
	// levels, a palette) kept; a field (or none) sent to a part holding it
	// replaces it, as on the panel. Per-level picks are keyed by the
	// interval's position in the pairs ("0", "1", "2").
	{
		const plan = resolveIntervalPlan(modeOf(v, typeOf), v.encodings, configs(), typeOf)
		for (const part of INTERVALS_PARTS) {
			const [slice, key, marker, fieldKey] = INTERVALS_PART_PATHS[part]
			const at = key ? [slice, key] : [slice]
			if (sent(patch, "channelConfigs", ...at, marker) === INTERVALS_SOURCE) {
				const picked = withIntervalsPartPicked(configs(), part, { plan, theme })
				setConfigs(keepSentOwn(picked, patch, at, part))
			} else if (sent(patch, "channelConfigs", ...at, fieldKey) !== undefined)
				setConfigs(withoutIntervalsPart(configs(), part))
		}
	}
	const outlined = configs().shape
	if (
		outlined &&
		has(patch, "channelConfigs", "shape", "outlineWidthField") &&
		!has(patch, "channelConfigs", "shape", "outlineWidthByValue")
	) {
		const field = outlined.outlineWidthField ?? null
		// As the Size panel seeds it: a category's levels, a number's range.
		const seeded = field
			? thicknessVaryByPick({
					type: typeOf(field),
					levels: () => levelsOf(field),
					thickness: outlined.outlineWidth,
					range: outlined.outlineWidthRange,
					defaultRange: DEFAULT_OUTLINE_THICKNESS_RANGE,
				})
			: { byValue: {} }
		setConfigs({
			...configs(),
			shape: {
				...outlined,
				outlineWidthByValue: seeded.byValue,
				...(seeded.range ? { outlineWidthRange: seeded.range } : {}),
			},
		})
	}
	// The Interval line's thickness by a variable: the Size section's pick
	// (one thickness per level at the single thickness it shows, its Draw
	// as's default — the theme's where it sets one — when it has none of
	// its own).
	const intervalShape = configs().shape
	if (
		intervalShape &&
		has(patch, "channelConfigs", "shape", "intervalLineWidthField") &&
		!has(patch, "channelConfigs", "shape", "intervalLineWidthByValue")
	) {
		const field = intervalShape.intervalLineWidthField ?? null
		const drawAs = resolveIntervalPlan(modeOf(v, typeOf), v.encodings, configs(), typeOf)?.drawAs ?? null
		setConfigs({
			...configs(),
			shape: {
				...intervalShape,
				...intervalLineWidthVaryBy(intervalShape, field, field ? levelsOf(field) : [], drawAs, theme, field ? typeOf(field) : null),
			},
		})
	}
	// The Interval line's dash "Vary by", as the Pattern menu picks it.
	const intervalLineDashBy = sent(patch, "channelConfigs", "pattern", "intervalLineField")
	const patterned = configs().pattern
	if (patterned && (intervalLineDashBy === null || typeof intervalLineDashBy === "string"))
		setConfigs({ ...configs(), pattern: withIntervalLineDashVaryBy(patterned, intervalLineDashBy) })

	// A part's own color, opacity, saturation or brightness (PER_PART_MAPS).
	// An entry is stored whole, as its menu stores it, and a new "Vary by"
	// seeds what the menu seeds: the theme's palette or gradient for a color
	// (the fill palette for a body), the scale for an opacity, the theme's
	// range for a saturation or brightness. A patch that brings its own
	// (`hue`, `opacity`, `range`) keeps it.
	const colorSent = sent(patch, "channelConfigs", "colorSlots")
	if (theme && isObj(colorSent)) {
		const slots = { ...configs().colorSlots } as Record<string, ColorSlotConfig>
		for (const [key, entry] of Object.entries(colorSent)) {
			const slot = slots[key]
			const field = freshField(entry, prev.channelConfigs?.colorSlots?.[key as ColorSlotKey]?.field)
			if (!slot || !(key in COLOR_SLOT_DEFS) || field === null || has(entry, "hue")) continue
			const type = typeOf(field)
			if (!type) continue
			const part = COLOR_SLOT_DEFS[key as ColorSlotKey].part
			const kind = part === "ownOutline" ? "categorical" : partPaletteKind(part)
			slots[key] = { ...slot, ...seedColorSlot(field, type, theme, kind) }
		}
		setConfigs({ ...configs(), colorSlots: slots as ChannelConfigs["colorSlots"] })
	}
	const opacitySent = sent(patch, "channelConfigs", "opacitySlots")
	if (isObj(opacitySent)) {
		// A patch can name a part with only some of its members: the stored
		// entry always carries a field and a level — the level the Opacity
		// menu shows for the part on this chart (the Interval fill's depends
		// on what the intervals draw), and an entry that says only that
		// level is dropped, as the menu drops it (`normalizedOpacitySlot`).
		const chartMode = modeOf(v, typeOf)
		const chart = {
			canvas: chartMode.canvas,
			encodings: v.encodings,
			configs: configs(),
			intervalDrawAs: resolveIntervalPlan(chartMode, v.encodings, configs(), typeOf)?.drawAs ?? null,
		}
		const slots = { ...configs().opacitySlots } as Record<string, Partial<OpacitySlotConfig> | undefined>
		for (const [key, entry] of Object.entries(opacitySent)) {
			const stored = slots[key]
			if (!stored || !(key in OPACITY_SLOT_DEFS)) continue
			const def = OPACITY_SLOT_DEFS[key as keyof typeof OPACITY_SLOT_DEFS]
			const defaultLevel = opacityDefaultLevel(def, chart)
			let slot: OpacitySlotConfig = {
				...stored,
				field: stored.field ?? null,
				level: stored.level ?? defaultLevel,
			}
			const field = freshField(entry, prev.channelConfigs?.opacitySlots?.[key as keyof typeof OPACITY_SLOT_DEFS]?.field)
			const type = field !== null && !has(entry, "opacity") ? typeOf(field) : undefined
			if (type)
				slot = { ...slot, opacity: continuous(type) ? DEFAULT_OPACITY_QUANTITATIVE : DEFAULT_OPACITY_CATEGORICAL }
			const kept = normalizedOpacitySlot(def, slot, defaultLevel)
			if (kept) slots[key] = kept
			else delete slots[key]
		}
		setConfigs({ ...configs(), opacitySlots: slots as ChannelConfigs["opacitySlots"] })
	}
	for (const channel of ["saturation", "brightness"] as const) {
		const map = MODULATION_SLOTS_KEY[channel]
		const modulationSent = sent(patch, "channelConfigs", map)
		if (!isObj(modulationSent)) continue
		const slots = { ...configs()[map] } as Record<string, Partial<ModulationSlotConfig> | undefined>
		const before = prev.channelConfigs?.[map] as Record<string, ModulationSlotConfig | undefined> | undefined
		for (const [key, entry] of Object.entries(modulationSent)) {
			const stored = slots[key]
			if (!stored) continue
			let slot: ModulationSlotConfig = { ...stored, field: stored.field ?? null, level: stored.level ?? null }
			if (theme && freshField(entry, before?.[key]?.field) !== null && !has(entry, "range"))
				slot = { ...slot, range: { min: theme[`${channel}Min`], max: theme[`${channel}Max`] } }
			slots[key] = slot
		}
		setConfigs({ ...configs(), [map]: slots as ChannelConfigs[typeof map] })
	}

	// Palette picks: the id brings its colors (and pattern inks) along and
	// resets the per-value colors.
	if (theme) {
		for (const key of ["categoricalPaletteId", "ordinalPaletteId"] as const) {
			const id = sent(patch, "channelConfigs", key)
			if (typeof id !== "string") continue
			if (!paletteIdsOf(theme).includes(id)) {
				bad(`channelConfigs.${key}`, `no palette "${id}" in the theme; its palettes are ${paletteIdsOf(theme).map((p) => `"${p}"`).join(", ")}`)
				continue
			}
			setConfigs(pickHuePalette(configs(), theme, id, key === "ordinalPaletteId" ? "ordinal" : "categorical"))
		}
		const slotsSent = sent(patch, "channelConfigs", "colorSlots")
		if (isObj(slotsSent)) {
			const slots = { ...configs().colorSlots } as Record<string, ColorSlotConfig>
			for (const key of Object.keys(slotsSent)) {
				const id = sent(slotsSent, key, "paletteId")
				const slot = slots[key]
				if (typeof id !== "string" || !slot || has(slotsSent, key, "palette")) continue
				if (!paletteIdsOf(theme).includes(id)) {
					bad(`channelConfigs.colorSlots.${key}.paletteId`, `no palette "${id}" in the theme`)
					continue
				}
				const type = slot.field ? (typeOf(slot.field) ?? null) : null
				slots[key] = { ...slot, ...pickSlotPalette(theme, id, type) }
			}
			setConfigs({ ...configs(), colorSlots: slots as ChannelConfigs["colorSlots"] })
		}
		// A part's color that says no more than its Auto default is stored as
		// unset, as the Color menu stores it, so the part keeps following.
		if (isObj(colorSent)) {
			const hueField = v.encodings.hue?.field ?? null
			const hueType = hueField ? (typeOf(hueField) ?? null) : null
			const slots = { ...configs().colorSlots } as Record<string, ColorSlotConfig>
			for (const key of Object.keys(colorSent)) {
				const slot = slots[key]
				if (!slot || !(key in COLOR_SLOT_DEFS)) continue
				const dflt = defaultColorSlot(key as ColorSlotKey, v.encodings, configs(), hueType, theme)
				if (isDefaultColorSlot(slot, dflt)) delete slots[key]
			}
			setConfigs({ ...configs(), colorSlots: slots as ChannelConfigs["colorSlots"] })
		}
		const labelPalette = sent(patch, "dataLabelsConfig", "paletteId")
		if (
			typeof labelPalette === "string" &&
			labelPalette !== DATA_LABELS_SINGLE_COLOR_ID &&
			!has(patch, "dataLabelsConfig", "palette") &&
			v.dataLabelsConfig
		) {
			if (!theme.categoricalPalettes.some((p) => p.id === labelPalette))
				bad("dataLabelsConfig.paletteId", `no palette "${labelPalette}" in the theme`)
			else v.dataLabelsConfig = { ...v.dataLabelsConfig, ...pickLabelPalette(theme, labelPalette) }
		}
	}

	// A continuous Fill field draws with a gradient: what the Color panel
	// makes true whenever it is open.
	if (theme && has(patch, "channelConfigs")) {
		const hueField = v.encodings.hue?.field
		if (hueField && continuous(typeOf(hueField)) && configs().hue?.kind !== "quantitative")
			setConfigs(seedQuantHue(configs(), theme))
	}

	// Canvas size and aspect ratio: enabling seeds the numbers.
	if (sent(patch, "channelConfigs", "canvasSize", "enabled") === true)
		setConfigs({ ...configs(), canvasSize: canvasSizeToggled(configs().canvasSize, true, theme) })
	if (sent(patch, "channelConfigs", "aspectRatio", "enabled") === true)
		setConfigs({ ...configs(), aspectRatio: aspectRatioToggled(configs().aspectRatio, true) })

	// Titles: the visual name follows the chart title while it still
	// tracks it; typing a title or subtitle checks its "Titles shown" box (a
	// new chart starts with both unchecked) unless the patch sets that box
	// itself; a legend title covers every channel sharing the field.
	if (typeof sent(patch, "labelsConfig", "title") === "string")
		v.name = mirroredVisualName(prev.name, prev.labelsConfig?.title ?? "", v.labelsConfig.title, UNTITLED_VISUAL_NAME)
	for (const key of ["title", "subtitle"] as const) {
		const text = sent(patch, "labelsConfig", key)
		const hidden = v.labelsConfig.hiddenTitles
		if (typeof text !== "string" || text.trim() === "" || !hidden?.[key]) continue
		if (sent(patch, "labelsConfig", "hiddenTitles", key) !== undefined) continue
		const { [key]: _shown, ...rest } = hidden
		const { hiddenTitles: _h, ...labels } = v.labelsConfig
		v.labelsConfig = Object.keys(rest).length > 0 ? { ...labels, hiddenTitles: rest } : labels
	}
	const titlesSent = sent(patch, "labelsConfig", "legendTitles")
	if (isObj(titlesSent)) {
		const titles = { ...v.labelsConfig.legendTitles } as Partial<Record<LegendChannel, string>>
		const combine = v.legendConfig?.combineSameVariable !== false
		// The keys a legend's title covers, as the sidebar's title row writes
		// them (`legendTitleKeys`): every key of the legend the chart draws —
		// a part's Vary by (`color:line`) and a follower too — read off the
		// legends it draws where the data is at hand; with none, the shelf
		// channels on the same field.
		const groups =
			deps.rows && deps.fields
				? legendTitleGroups(
						legendPlanOfVisual(v, { rows: deps.rows, fields: deps.fields, theme: theme ?? LIGHT_THEME_BASE })
					)
				: null
		for (const ch of Object.keys(titlesSent) as LegendChannel[]) {
			const group = groups
				? (groups.find((g) => g.includes(ch)) ?? [ch])
				: LEGEND_CHANNELS.includes(ch as EncodingLegendChannel)
					? legendTitleChannels(v.encodings, ch as EncodingLegendChannel, combine)
					: [ch]
			for (const other of group) if (!(other in titlesSent)) titles[other] = titles[ch]
		}
		v.labelsConfig = { ...v.labelsConfig, legendTitles: titles }
	}

	// Facets: proportional sizing clears the fixed panel size (and moves an
	// "all" share aside on a row / column facet); wrap rows and cols snap
	// the other dimension to fit.
	const facetSent = sent(patch, "channelConfigs", "facet")
	if (isObj(facetSent) && configs().facet) {
		let facet = configs().facet as FacetConfig
		const rowCol = !!(v.encodings.facetRow?.field || v.encodings.facetCol?.field)
		const mapping = facetAxisMapping(mode)
		const count = (field: string | null | undefined) =>
			field && deps.rows ? uniqueFieldValues(deps.rows, field, { type: typeOf(field) ?? "categorical" }).length : 1
		for (const axis of ["x", "y"] as const) {
			const key = axis === "x" ? "proportionalSizingX" : "proportionalSizingY"
			const sizing = facetSent[key]
			if (sizing === undefined || sizing === null) continue
			const own = axis === "x" ? v.encodings.facetCol?.field : v.encodings.facetRow?.field
			const perp = axis === "x" ? v.encodings.facetRow?.field : v.encodings.facetCol?.field
			facet = {
				...facet,
				...facetSizingPatch(facet, axis, sizing as FacetSizing, {
					flipShare: rowCol && mapping.showPanelSize,
					perGroupAvailable: count(own) >= 2 && count(perp) >= 2,
				}),
			}
		}
		const wrapField = v.encodings.facet?.field
		if (wrapField && deps.rows) {
			const facetCount = count(wrapField)
			for (const axis of ["rows", "cols"] as const) {
				if (!(axis in facetSent)) continue
				const n = facet[axis]
				const snapped = facetGridPatch(facet, axis, n, facetCount)
				if (snapped === null) bad(`channelConfigs.facet.${axis}`, `must be 1 to ${facetCount} (the number of panels)`)
				else facet = { ...facet, ...snapped }
			}
		}
		setConfigs({ ...configs(), facet })
	}

	// Tooltip custom HTML seeds its template; map Custom focus seeds a
	// viewport.
	if (theme && sent(patch, "tooltipConfig", "useCustomHtml") === true && v.tooltipConfig)
		v.tooltipConfig = { ...v.tooltipConfig, ...customHtmlPatch(v.tooltipConfig, true, fieldNames, theme) }
	const map = v.mapConfig
	if (sent(patch, "mapConfig", "focusRegion") === "custom" && map && prev.mapConfig)
		v.mapConfig = {
			...map,
			...focusRegionPatch(prev.mapConfig, "custom", () => levelDefaultViewport(map.geographyLevel)),
		}

	// A custom pattern the patch deletes (its slot emptied) takes every pick
	// of it along — the Pattern menu's and the map's no-data pick — as the
	// × on its chip does.
	if (has(patch, "channelConfigs", "pattern", "customPatterns"))
		for (const slot of deletedCustomPatternSlots(
			prev.channelConfigs.pattern?.customPatterns,
			configs().pattern?.customPatterns
		)) {
			setConfigs(removeCustomPattern(configs(), slot))
			if (v.mapConfig) v.mapConfig = removeCustomPatternFromMap(v.mapConfig, slot)
		}

	// A legend box's Custom background that names only its color or only
	// its opacity takes the other where the panel's Custom starts: the
	// theme's look (`withCustomBackground`).
	if (theme && v.legendConfig && has(patch, "legendConfig")) {
		const themeBg = themeLegendBackground(theme)
		const complete = (bg: unknown) =>
			isObj(bg) ? withCustomBackground(null, bg as Partial<LegendBackground>, themeBg) : bg
		const lc = v.legendConfig
		let next = lc
		if (has(patch, "legendConfig", "background") && isObj(lc.background))
			next = { ...next, background: complete(lc.background) as LegendBackground }
		const per = lc.perLegend
		if (per && isObj(sent(patch, "legendConfig", "perLegend"))) {
			const nextPer = { ...per }
			for (const [key, own] of Object.entries(per))
				if (has(patch, "legendConfig", "perLegend", key, "background") && isObj(own.background))
					nextPer[key] = { ...own, background: complete(own.background) as LegendBackground }
			next = { ...next, perLegend: nextPer }
		}
		if (next !== lc) v.legendConfig = next
	}
	// The chart background's Custom, the same way (Aesthetics → Chart
	// background).
	if (theme && has(patch, "channelConfigs", "background") && isObj(configs().background))
		setConfigs({
			...configs(),
			background: withCustomBackground(
				null,
				configs().background as Partial<BackgroundFill>,
				themeChartBackground(theme)
			),
		})

	// ---- Gates -----------------------------------------------------------

	// Value-mode annotation coordinates need value axes (not on a pie, a
	// map or a structure layout; a radar's circles are polar values).
	const annotations = sent(patch, "annotationsConfig")
	if (isObj(annotations)) {
		const { xValueChannel, yValueChannel, polarValueCoords } = mode.annotations
		const noValues = mode.canvas.coordFamily === "polar" || (xValueChannel === null && yValueChannel === null)
		for (const [list, entries] of Object.entries(annotations)) {
			if (!Array.isArray(entries)) continue
			if (list === "circles" && polarValueCoords) continue
			entries.forEach((entry, i) => {
				if (noValues && isObj(entry) && typeof entry.coordSystem === "string" && entry.coordSystem.startsWith("values"))
					bad(`annotationsConfig.${list}[${i}].coordSystem`, `this chart has no value axes; use "percent" or "pixels" coordinates`)
			})
		}
	}

	// Flow charts (chord, sankey) place labels on their nodes: no x / y.
	if (mode.canvas.flowGeometry !== undefined)
		for (const ch of ["x", "y"] as const)
			if (has(patch, "dataLabelsEncodings", ch))
				bad(`dataLabelsEncodings.${ch}`, `a ${mode.id} chart labels its nodes; it has no x / y label position`)

	// An axis side belongs to its axis: x sits at the bottom or top, y at
	// the left or right (`AxisConfig.side`).
	for (const axis of ["x", "y"] as const) {
		const side = sent(patch, "channelConfigs", axis, "side")
		if (side === undefined || side === null) continue
		const allowed = axis === "x" ? ["bottom", "top"] : ["left", "right"]
		if (typeof side !== "string" || !allowed.includes(side))
			bad(`channelConfigs.${axis}.side`, `the ${axis} axis sits at ${allowed.join(" or ")}`)
	}

	// Axis range and breaks apply to a continuous, unmirrored axis.
	for (const axis of ["x", "y"] as const) {
		const axisSent = sent(patch, "channelConfigs", axis)
		if (!isObj(axisSent)) continue
		const touched = ["min", "max", "breaks"].filter((k) => k in axisSent)
		if (touched.length === 0) continue
		const why = axisRangeBlocker(v, axis, typeOf, mode)
		if (why) for (const k of touched) bad(`channelConfigs.${axis}.${k}`, why)
	}

	// ---- Normalizations ------------------------------------------------

	applyClamps(v, patch, [])

	for (const axis of ["x", "y"] as const) {
		const axisSent = sent(patch, "channelConfigs", axis)
		if (!isObj(axisSent)) continue
		const cfg = configs()[axis]
		if (!cfg) continue
		let out: AxisConfig = cfg
		// Histogram, density curve, violin and box plot are one choice: the
		// last one the patch turns on wins.
		const picks: Array<[DistributionType, unknown]> = [
			["histogram", sent(axisSent, "histogram", "enabled")],
			["density", sent(axisSent, "distributionOverlay", "showDensityCurve")],
			["violin", sent(axisSent, "distributionOverlay", "showDensityViolin")],
			["box", sent(axisSent, "distributionOverlay", "showBoxPlot")],
		]
		const on = picks.filter(([, flag]) => flag === true).map(([t]) => t)
		if (on.length > 0) {
			const type = on[on.length - 1]
			const histogram = { ...DEFAULT_HISTOGRAM_CONFIG, ...out.histogram }
			const overlay = out.distributionOverlay ?? { showDensityViolin: false, showBoxPlot: false }
			if (distributionTypeOf(histogram, overlay) !== type || on.length > 1)
				out = { ...out, ...distributionTypePatch(histogram, overlay, type) }
		}
		// Mirror off drops the mirror block; an empty breaks list is unset.
		if (sent(axisSent, "mirror", "enabled") === false) out = { ...out, mirror: undefined }
		// The default side ("bottom" / "left", or null) is stored as unset,
		// as the panel does.
		if ("side" in axisSent && out.side !== undefined && !axisFlipped(axis, out.side))
			out = { ...out, side: undefined }
		if (Array.isArray(out.breaks) && out.breaks.length === 0 && "breaks" in axisSent) out = { ...out, breaks: undefined }
		if (out.mirror && Array.isArray(out.mirror.breaks) && out.mirror.breaks.length === 0 && has(axisSent, "mirror", "breaks"))
			out = { ...out, mirror: { ...out.mirror, breaks: undefined } }
		if (out.gridlines && Array.isArray(out.gridlines.breaks) && out.gridlines.breaks.length === 0 && has(axisSent, "gridlines", "breaks"))
			out = { ...out, gridlines: { ...out.gridlines, breaks: undefined } }
		if (out !== cfg) setConfigs({ ...configs(), [axis]: out })
	}

	// Sparse storage: a value equal to its default is stored as unset.
	const legendSent = sent(patch, "legendConfig")
	if (isObj(legendSent) && v.legendConfig) {
		let legend = v.legendConfig
		// Position / X / Y, as the panel's rows: an X or a Y sent for a preset
		// legend floats it from that preset (nothing is measured here, so the
		// coordinate not sent is the floating default), and a Position sent
		// alone puts the legend back on the preset, dropping any X / Y.
		if (legend.position !== "inside") {
			const x = legendSent.insideX
			const y = legendSent.insideY
			if (typeof x === "number" || typeof y === "number") {
				if (typeof x === "number") legend = { ...legend, ...legendCoordinatePatch(legend, "x", x, null) }
				if (typeof y === "number") legend = { ...legend, ...legendCoordinatePatch(legend, "y", y, null) }
			} else if ("position" in legendSent) {
				legend = { ...legend, ...legendStartPatch(legend.position) }
			}
		}
		const hidden = sent(legendSent, "hidden")
		if (isObj(hidden))
			for (const ch of Object.keys(hidden) as LegendChannel[]) {
				const flag = legend.hidden?.[ch]
				if (typeof flag === "boolean") legend = { ...legend, ...legendHiddenPatch(legend, ch, flag, mode.legend) }
			}
		if (theme) {
			const shapes = sent(legendSent, "swatchShapes")
			if (isObj(shapes))
				for (const ch of Object.keys(shapes) as SwatchShapeChannel[]) {
					const shape = legend.swatchShapes?.[ch]
					// A part's legend starts from its part's own form: a line's
					// (or a stroke's thickness) as a line, the labels' as "Aa", a
					// point's as the marks' glyph, a body as a rectangle.
					const auto = isMarkSwatchChannel(ch)
						? markStartForm(ch, mode.canvas.shapeRole === "glyph", v.channelConfigs.defaultShape ?? 0)
						: undefined
					if (shape !== undefined)
						legend = {
							...legend,
							...swatchShapePatch(legend, ch, auto !== undefined && shape === "rect" ? null : shape, theme, auto),
						}
				}
			const sizes = sent(legendSent, "swatchSizes")
			if (isObj(sizes))
				for (const ch of Object.keys(sizes) as SwatchShapeChannel[]) {
					const size = legend.swatchSizes?.[ch]
					if (typeof size === "number") legend = { ...legend, ...swatchSizePatch(legend, ch, size, theme) }
				}
			const widths = sent(legendSent, "swatchOutlineWidths")
			if (isObj(widths))
				for (const ch of Object.keys(widths) as SwatchShapeChannel[])
					if (typeof legend.swatchOutlineWidths?.[ch] === "number")
						legend = { ...legend, ...swatchOutlineWidthPatch(legend, ch, legend.swatchOutlineWidths[ch] as number, theme) }
		}
		// A swatch color or outline color sent as null: back to the legend's
		// default, past any legacy field (lib/legendSwatch), as the panel's
		// reset does.
		const colors = sent(legendSent, "swatchColors")
		if (isObj(colors))
			for (const ch of Object.keys(colors) as SwatchShapeChannel[])
				if (legend.swatchColors?.[ch] === null) legend = { ...legend, ...swatchColorPatch(legend, ch, null) }
		const outlineColors = sent(legendSent, "swatchOutlineColors")
		if (isObj(outlineColors))
			for (const ch of Object.keys(outlineColors) as SwatchShapeChannel[])
				if (legend.swatchOutlineColors?.[ch] === null)
					legend = { ...legend, ...swatchOutlineColorPatch(legend, ch, null) }
		v.legendConfig = legend
	}
	const tooltipSent = sent(patch, "tooltipConfig")
	if (theme && isObj(tooltipSent) && v.tooltipConfig) {
		let tooltip = v.tooltipConfig
		for (const key of TOOLTIP_BOX_KEYS as readonly TooltipBoxKey[])
			if (key in tooltipSent) tooltip = tooltipBoxPatch(tooltip, key, tooltip[key], theme)
		v.tooltipConfig = tooltip
	}
	const alignSent = sent(patch, "dataTableConfig", "columnAlign")
	if (theme && isObj(alignSent) && v.dataTableConfig) {
		let table = v.dataTableConfig
		const look = resolveDataTableStyle(table, theme)
		for (const name of Object.keys(alignSent)) {
			const type = typeOf(name)
			const align = table.columnAlign[name]
			if (type && align) table = { ...table, ...columnAlignPatch(table, { name, type }, align, look) }
		}
		v.dataTableConfig = table
	}
	const labelsSent = sent(patch, "labelsConfig")
	if (isObj(labelsSent)) {
		let labels = v.labelsConfig
		for (const key of Object.keys(isObj(labelsSent.titleAlignments) ? labelsSent.titleAlignments : {}) as LabelFontKey[]) {
			const value = labels.titleAlignments?.[key]
			if (value) labels = { ...labels, ...titleAlignmentPatch(labels, key, value) }
		}
		for (const key of Object.keys(isObj(labelsSent.titleVerticalAlignments) ? labelsSent.titleVerticalAlignments : {}) as LabelFontKey[]) {
			const value = labels.titleVerticalAlignments?.[key]
			if (value) labels = { ...labels, ...titleVerticalAlignmentPatch(labels, key, value) }
		}
		for (const key of Object.keys(isObj(labelsSent.titleAngles) ? labelsSent.titleAngles : {}) as LabelFontKey[]) {
			const value = labels.titleAngles?.[key]
			if (typeof value === "number") labels = { ...labels, ...titleAnglePatch(labels, key, value) }
		}
		for (const key of Object.keys(isObj(labelsSent.titlePlacements) ? labelsSent.titlePlacements : {}) as LabelFontKey[]) {
			const value = labels.titlePlacements?.[key]
			if (isObj(value) && typeof value.side === "string")
				labels = { ...labels, ...titlePlacementPatch(labels, key, value as TitlePlacement) }
		}
		for (const key of Object.keys(isObj(labelsSent.titleWraps) ? labelsSent.titleWraps : {}) as LabelFontKey[]) {
			const value = labels.titleWraps?.[key]
			if (typeof value === "number") labels = { ...labels, ...titleWrapPatch(labels, key, value) }
		}
		v.labelsConfig = labels
	}
	const dashed = configs().connection
	if (dashed && has(patch, "channelConfigs", "connection", "dashGapFill")) {
		const c = dashed
		const auto = resolveDashGapFill({
			configured: null,
			patternField: v.encodings.pattern?.field ?? null,
			hueField: v.encodings.hue?.field ?? null,
		})
		if (c.dashGapFill === auto) setConfigs({ ...configs(), connection: { ...c, dashGapFill: null } })
	}

	return { visual: v, problems }
}

/** Why a range or breaks can't be set on `axis`: null when they can. */
const axisRangeBlocker = (
	v: Visual,
	axis: "x" | "y",
	typeOf: (n: string) => FieldType | undefined,
	mode: ChartModeDef
): string | null => {
	const enc = v.encodings
	const configs = v.channelConfigs
	const direct = enc[axis]?.field ?? null
	const other = axis === "x" ? enc.y?.field : enc.x?.field
	const lengthField = enc.length?.field ?? null
	const impliedMeasure = !direct && !!lengthField && !!other
	const partner = axis === "x" ? "y" : "x"
	const histogramMeasure = !direct && !!enc[partner]?.field && configs[partner]?.histogram?.enabled === true
	// An interval's measure axis with no field takes its values from the
	// intervals: quantitative.
	const intervalMeasure = !direct && resolveIntervalPlan(mode, enc, configs, typeOf)?.axis === axis
	const type: FieldType | undefined = histogramMeasure || intervalMeasure
		? "quantitative"
		: direct
			? typeOf(direct)
			: impliedMeasure && lengthField
				? typeOf(lengthField)
				: undefined
	if (!continuous(type)) return `the ${axis} axis is not continuous; only a quantitative or temporal axis takes a range or breaks`
	const mirror = configs[axis]?.mirror
	const mirrorCandidate =
		impliedMeasure && !histogramMeasure && mode.canvas.supportsNegativeMeasure === true && mode.canvas.measureAxis === axis
	if (mirrorCandidate && mirror?.enabled)
		return `the ${axis} axis is mirrored ("channelConfigs.${axis}.mirror"); its range is set per side there`
	return null
}
