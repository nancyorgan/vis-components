/** Chart specs: a short, encodings-first description of a chart that a
 * program (the MCP package) sends, turned into EXACTLY the Visual row the
 * editor would save. Everything a spec leaves out comes from the editor's
 * own new-visual draft and the theme; everything it names is written to the
 * config keys the sidebar panels write. Pure: no store, no server. */

import { applySettings } from "./applySettings"
import { explicitFlowTargetField, resolveFlowTargetField } from "./buildFlowGraph"
import { withSpecPickEffects } from "./chartSpecPicks"
import type { AxisConfig, ChannelConfigs, StackMode } from "./channelConfig"
import { ALL_ENCODING_CHANNELS, CHANNELS, channelsConflictIn } from "./channels"
import { getChartModeDef } from "./chartMode"
import { didYouMean } from "./didYouMean"
import { foldFlowNodeTitles } from "./foldFlowNodeTitles"
import { formatSpecProblem } from "./formatTick"
import {
	INTERVAL_ENDS_CHANNELS,
	INTERVAL_ENDS_LABEL,
	INTERVAL_ENDS_PARTS,
	INTERVAL_ENDS_SOURCE,
	intervalEndLevels,
	isIntervalEndsChannel,
	withIntervalEndsPicked,
	type IntervalEndsChannel,
	type IntervalEndsPart,
} from "./intervalEnds"
import {
	INTERVALS_LABEL,
	INTERVALS_PARTS,
	INTERVALS_SOURCE,
	intervalsOffered,
	type IntervalsPart,
} from "./intervalsVariable"
import { withIntervalDrawAs, withIntervalDrawAsCleared, withSingleInterval } from "./intervalEncoding"
import {
	INTERVAL_DRAW_AS_LABELS,
	INTERVAL_INERT_HELP,
	INTERVAL_ROLE_LABELS,
	intervalDrawAsOptions,
	intervalInertReason,
	intervalRoles,
	resolveIntervalPlan,
	type IntervalDrawAs,
} from "./intervals"
import {
	detectIntervalSummaries,
	summaryCenter,
	summaryFields,
	summaryIntervals,
	type IntervalDetection,
	type IntervalSummary,
	type IntervalSummaryKind,
} from "./intervalSummaries"
import { detectGeoFields, type GeoFieldDetection } from "./geo/detectGeoFields"
import { parseLocalDate } from "./localDate"
import { UNTITLED_VISUAL_NAME } from "./nameUniqueness"
import {
	intervalSummariesFor,
	mapConfigForVariation,
	scaffoldVariation,
	type ChannelAssignment,
} from "./quickStart"
import {
	QUICK_START_CHART_TYPES,
	QUICK_START_VARIATIONS,
	type QuickStartChartType,
	type QuickStartIntervalReading,
	type QuickStartVariation,
} from "./quickStartVariations"
import { structureVisualKeys } from "./savedKeyStructure"
import { seedHueChannel, seedOutlineHueChannel } from "./seedColorSlot"
import { axisConfigFromTheme, mapConfigFromTheme } from "./themeConfig"
import {
	rethemeCaption,
	rethemeChannelConfigs,
	rethemeDataLabels,
	rethemeDataTable,
	rethemeLabels,
	rethemeLegend,
	rethemeMap,
	rethemeTooltip,
} from "./themeSwitch"
import type { EncodingChannel, FieldType, Theme, Visual } from "./types"
import { hydrateVisual, newVisualDraft, newVisualId } from "./visualDefaults"
import { isTemplate, isTrashed } from "./visualTrash"

/** Every channel except the legacy `text`, which data labels replaced. */
export type SpecChannel = Exclude<EncodingChannel, "text">

/** A derived variable in place of a field name — the stored marker itself.
 * Only "Interval ends", on `hue`, `shape` or `area` (`lib/intervalEnds`):
 * the ends of intervals drawn as Segment vary by the variable each shows. */
export type SpecDerived = { measureSource: "intervalEnds" }

/** Channel → field name; Color, Shape and Size may name `SpecDerived`. */
export type SpecEncodings = {
	[C in SpecChannel]?: C extends IntervalEndsChannel ? string | SpecDerived : string
}

export type AxisSpec = {
	/** Axis title; "" draws none, absent falls back to the field name. */
	title?: string
	/** A number, or on a temporal axis a date ("2020-01-01") or epoch ms. */
	min?: number | string
	max?: number | string
	/** The Format box's string (d3-format / d3-time-format). */
	format?: string
}

export type ChartSpec = {
	datasetId: string
	/** null = the library root. */
	folderId: string | null
	name?: string
	family?: QuickStartChartType
	variation?: string
	/** Channel → field name (or a derived variable, `SpecDerived`). */
	encodings: SpecEncodings
	/** Field-type overrides, as the Fields panel sets them. */
	fieldTypes?: Record<string, FieldType>
	title?: string
	subtitle?: string
	axes?: { x?: AxisSpec; y?: AxisSpec }
	stack?: StackMode
	themeId?: string
	/** Any stored setting, by the paths of `settingCatalog.json`; applied
	 * last (`applySettings`). */
	settings?: Record<string, unknown>
}

/** An edit: the spec's chart-level keys, every one optional. A null
 * encoding unmaps the channel; a null bound clears it; a `themeId`
 * re-themes the chart the way the Theme panel does. */
export type ChartSpecEdit = Partial<
	Omit<ChartSpec, "datasetId" | "folderId" | "encodings" | "axes">
> & {
	encodings?: { [C in SpecChannel]?: SpecEncodings[C] | null }
	axes?: Partial<
		Record<
			"x" | "y",
			Omit<AxisSpec, "min" | "max"> & { min?: number | string | null; max?: number | string | null }
		>
	>
}

/** Where (`encodings.x`, `axes.y.min`; "" for the whole body) and what. */
export type SpecProblem = { path: string; message: string }

export type ComposeDeps = {
	/** The dataset's fields with their effective types. */
	fields: ReadonlyArray<{ name: string; type: FieldType }>
	/** The theme the result is styled under: on an edit naming `themeId`,
	 * the theme that id names. */
	theme: Theme
	/** On an edit naming `themeId`: the theme the visual is styled under
	 * BEFORE the edit (the one its stored `themeId` names, else the
	 * default). Lets the re-theme keep every setting the user moved off
	 * that theme, as the Theme panel does; absent, every theme-driven
	 * field follows the new theme. */
	fromTheme?: Theme
	/** When given, a `folderId` outside it is a problem. */
	folderIds?: ReadonlySet<string>
	/** The dataset's latest version, stamped as `createdAtVersionId` the way
	 * the editor's first save stamps it. */
	latestVersionId?: string | null
	/** The data set's rows, for the settings whose effects read them (an
	 * "Order by" spec, thickness by field, facet counts; see
	 * `settingsReadRows`) and for the variations that read the data (a map
	 * finds its region or lat/long columns from their values, a flow its
	 * target column; see `specReadsRows`). */
	rows?: ReadonlyArray<Record<string, string>>
	now?: number
}

export type ComposeResult = {
	visual: Visual
	problems: SpecProblem[]
	warnings: string[]
}

export const SPEC_KEYS: Readonly<Record<keyof ChartSpec, string>> = {
	datasetId: "Required. The data set to chart.",
	folderId: "Required. A folder id, or null for the library root.",
	name: `The visual's name; falls back to title, then "${UNTITLED_VISUAL_NAME}".`,
	family: "A quick-start chart family the encodings should make.",
	variation:
		'A quick-start variation by name (it implies its family). A map finds its region (or longitude / latitude) columns from their values; a flow its target column. An interval reading of summarised data (the variations listing "interval": a box from summary values, error bars, a line with a band, a candlestick, OHLC, range bars, a dumbbell from two columns) finds its summary in the rows — a column\'s name gives its role, and a row whose values break the order (a low above its high) draws as it is; columns no name gives a role are a summary when their values alone keep one order on every row — and places the category, the center and the From / To pairs; pairs sent in settings.channelConfigs.interval.pairs (or one ± variable on "interval") win over the rows. On an edit, re-shapes the chart as that variation, keeping titles, legend, labels and theme (and stored intervals).',
	encodings: `Required. Channel → field name (null unmaps, in an edit). ${INTERVAL_ENDS_CHANNELS.map((c) => `"${c}"`).join(", ")} may instead take {"measureSource": "intervalEnds"} ("${INTERVAL_ENDS_LABEL}"): the ends of intervals drawn as Segment vary by the variable each end shows, styled per level (the variable's name) like a categorical variable's levels. The point outline's own opacity, saturation, brightness and thickness take it in settings: channelConfigs.opacitySlots.border, saturationSlots.outline and brightnessSlots.outline .measureSource, and shape.outlineWidthMeasureSource.`,
	fieldTypes: "Field → type overrides, as the Fields panel sets them.",
	title: "The chart title.",
	subtitle: "The chart subtitle.",
	axes: "{x, y}, each {title, min, max, format}; min/max are dates on a temporal axis.",
	stack: `"stack", "group" or "overlay" for the hue levels.`,
	themeId:
		"The theme id the visual is styled under; on an edit, re-themes it as the Theme panel does (user overrides stay).",
	settings: `Any stored setting: slice → nested values, by list_settings paths. Objects merge; lists replace whole. Applied last. The intervals' two parts can vary by "${INTERVALS_LABEL}" (each From / To pair its own level, named "from – to"): channelConfigs.colorSlots / opacitySlots / saturationSlots / brightnessSlots .intervalFill and .intervalLine .measureSource, pattern.intervalFieldSource (the fill's pattern), pattern.intervalLineFieldSource (the line's dash) and shape.intervalLineWidthMeasureSource (the line's thickness), each "${INTERVALS_SOURCE}"; per-level picks are keyed by the pair's position in channelConfigs.interval.pairs ("0", "1", "2") in the part's usual per-level map. Offered while two or more intervals draw the part.`,
}
const CREATE_ONLY = new Set(["datasetId", "folderId"])

const SPEC_FAMILIES = QUICK_START_CHART_TYPES
const SPEC_CHANNELS = ALL_ENCODING_CHANNELS.filter((c): c is SpecChannel => c !== "text")
const FIELD_TYPES: readonly FieldType[] = ["quantitative", "categorical", "temporal", "ordinal"]
const STACK_MODES: readonly StackMode[] = ["stack", "group", "overlay"]
const AXIS_KEYS = ["title", "min", "max", "format"]

/** An interval reading as a client reads it: which summaries it finds in
 * the rows (in priority order), where it places them, how they draw. */
const readingVocabulary = (r: QuickStartIntervalReading) => {
	const other = r.category.channel === "x" ? "y" : "x"
	return {
		summaries: [...r.summaries],
		category: r.category.channel,
		...(r.category.from === "timeSeries" ? { series: "connection" } : {}),
		...(r.center ? { center: other } : { empty: other }),
		...(r.drawAs ? { drawAs: r.drawAs } : {}),
		...(r.hue ? { hue: r.hue } : {}),
	}
}

/** What a client may send: channels, families and variations, spec keys. */
export const chartSpecVocabulary = () => ({
	channels: SPEC_CHANNELS.map((c) => ({ name: c, accepts: [...CHANNELS[c].accepts] })),
	families: SPEC_FAMILIES.map((f) => ({
		name: f,
		variations: QUICK_START_VARIATIONS[f].map((v) => ({
			name: v.name,
			channels: v.channels,
			...(v.optional ? { optional: v.optional } : {}),
			...(v.interval ? { interval: readingVocabulary(v.interval) } : {}),
		})),
	})),
	specKeys: { ...SPEC_KEYS } as Record<string, string>,
})

/** Every quick-start variation with its family. Names are unique across
 * families, so a variation name alone names its family. */
const ALL_VARIATIONS = QUICK_START_CHART_TYPES.flatMap((family) =>
	QUICK_START_VARIATIONS[family].map((variation) => ({ family, variation }))
)

/** The variation names a spec accepts (`variation`), in quick-start bar
 * order: every chart type the product makes. */
export const specVariationNames = (): string[] => ALL_VARIATIONS.map((e) => e.variation.name)

const variationNamed = (name: string) =>
	ALL_VARIATIONS.find((e) => e.variation.name.toLowerCase() === name.trim().toLowerCase())

const familyOfVariation = (name: string): QuickStartChartType | undefined =>
	variationNamed(name)?.family

/** Families whose variations read the data set's rows: a map finds its
 * geography from the values, a flow its target column, and the families of
 * interval readings alone their summary. */
const ROW_READING_FAMILIES: readonly QuickStartChartType[] = [
	"map",
	"sankey",
	"chord",
	"rangeBars",
	"errorBars",
	"lineBand",
	"candlestick",
]

/** Whether composing (or editing with) this spec reads the data set's rows,
 * so a caller fetches them into `ComposeDeps.rows`: a row-reading family,
 * or a named interval reading (a box from summary values, a dumbbell from
 * two columns). */
export const specReadsRows = (
	spec: { family?: unknown; variation?: unknown; encodings?: unknown },
	stored?: Pick<Visual, "mapConfig">
): boolean =>
	[spec.family, typeof spec.variation === "string" ? familyOfVariation(spec.variation) : undefined].some(
		(f) => ROW_READING_FAMILIES.includes(f as QuickStartChartType)
	) ||
	(typeof spec.variation === "string" && !!variationNamed(spec.variation)?.variation.interval) ||
	(!!stored && editsStoredMapRegion(stored, spec))

/** An edit that names a `connection` column on a chart already drawn as a
 * geographic map: the column is checked as a region column, as on create. */
const editsStoredMapRegion = (
	stored: Pick<Visual, "mapConfig">,
	patch: { encodings?: unknown }
): boolean =>
	stored.mapConfig?.coordSystem === "geographic" &&
	typeof patch.encodings === "object" &&
	patch.encodings !== null &&
	typeof (patch.encodings as Record<string, unknown>).connection === "string"

const isObj = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v !== null && !Array.isArray(v)
const quoted = (list: readonly string[]) => list.map((s) => `"${s}"`).join(", ")
const oneOf = (list: readonly string[], v: unknown) => typeof v === "string" && list.includes(v)

/** Shape problems: unknown keys and channels, wrong value types. */
const shapeProblems = (input: unknown, edit: boolean): SpecProblem[] => {
	const out: SpecProblem[] = []
	const bad = (path: string, message: string) => out.push({ path, message })
	if (!isObj(input)) return [{ path: "", message: "the body must be a JSON object" }]
	const keys = Object.keys(SPEC_KEYS).filter((k) => !edit || !CREATE_ONLY.has(k))
	for (const k of Object.keys(input)) {
		if (!keys.includes(k)) bad(k, `unknown key "${k}"${didYouMean(k, keys)}`)
	}
	if (!edit) {
		if (typeof input.datasetId !== "string" || input.datasetId === "")
			bad("datasetId", `"datasetId" must be a non-empty string`)
		if (input.folderId !== null && typeof input.folderId !== "string")
			bad("folderId", `"folderId" must be a folder id or null`)
		if (!isObj(input.encodings)) bad("encodings", `"encodings" is required: channel → field name`)
	}
	for (const k of ["name", "title", "subtitle", "variation", "themeId"]) {
		if (input[k] !== undefined && typeof input[k] !== "string") bad(k, `"${k}" must be a string`)
	}
	if (input.family !== undefined && !oneOf(QUICK_START_CHART_TYPES, input.family))
		bad("family", `unknown family; families are ${quoted(SPEC_FAMILIES)}`)
	if (input.stack !== undefined && !oneOf(STACK_MODES, input.stack))
		bad("stack", `"stack" must be one of ${quoted(STACK_MODES)}`)
	if (input.encodings !== undefined && !isObj(input.encodings))
		bad("encodings", `"encodings" must be an object`)
	for (const [ch, field] of Object.entries(isObj(input.encodings) ? input.encodings : {})) {
		if (!oneOf(SPEC_CHANNELS, ch))
			bad(`encodings.${ch}`, `unknown channel "${ch}"${didYouMean(ch, SPEC_CHANNELS)}`)
		else if (isObj(field)) {
			if (!isSpecDerived(field))
				bad(`encodings.${ch}`, `a derived variable is {"measureSource": "${INTERVAL_ENDS_SOURCE}"}`)
			else if (!isIntervalEndsChannel(ch as SpecChannel))
				bad(
					`encodings.${ch}`,
					`"${INTERVAL_ENDS_SOURCE}" varies ${quoted(INTERVAL_ENDS_CHANNELS)} only`
				)
		} else if (!(typeof field === "string" && field !== "") && !(edit && field === null))
			bad(`encodings.${ch}`, edit ? "must name a field, or be null to unmap" : "must name a field")
	}
	if (input.fieldTypes !== undefined && !isObj(input.fieldTypes))
		bad("fieldTypes", "must map field → type")
	for (const [f, t] of Object.entries(isObj(input.fieldTypes) ? input.fieldTypes : {})) {
		if (!oneOf(FIELD_TYPES, t)) bad(`fieldTypes.${f}`, `types are ${quoted(FIELD_TYPES)}`)
	}
	if (input.settings !== undefined && !isObj(input.settings))
		bad("settings", `"settings" must be an object: slice → values`)
	if (input.axes !== undefined && !isObj(input.axes)) bad("axes", `"axes" must be {x, y}`)
	for (const [axis, spec] of Object.entries(isObj(input.axes) ? input.axes : {})) {
		if (axis !== "x" && axis !== "y") {
			bad(`axes.${axis}`, `axes are "x" and "y"`)
			continue
		}
		if (!isObj(spec)) {
			bad(`axes.${axis}`, "must be an object")
			continue
		}
		for (const [k, v] of Object.entries(spec)) {
			const path = `axes.${axis}.${k}`
			if (!AXIS_KEYS.includes(k)) bad(path, `unknown axis key "${k}"${didYouMean(k, AXIS_KEYS)}`)
			else if ((k === "title" || k === "format") && typeof v !== "string")
				bad(path, "must be a string")
			else if (k === "format") {
				const why = formatSpecProblem(v as string)
				if (why) bad(path, why)
			}
			else if (
				(k === "min" || k === "max") &&
				!(edit && v === null) &&
				typeof v !== "string" &&
				!Number.isFinite(v)
			)
				bad(path, "must be a finite number, or a date string on a temporal axis")
		}
	}
	return out
}

/** What `connection` is to a family, for a refusal that names it. */
const CONNECTION_ROLE: Partial<Record<QuickStartChartType, string>> = {
	line: "the series field, one line per level",
	area: "the series field, one area per level",
	radar: "the series field, one polygon per level",
	circles: "the group field",
	treemap: "the group field",
	sunburst: "the group field",
	sankey: "the flow source column",
	chord: "the flow source column",
}

/** Channels a variation needs EMPTY: the geo and the tree / flow chart modes
 * detect off which channels are unmapped (an `area` turns a choropleth into
 * a bubble map; a position channel takes a tree or flow off its layout). */
const mustBeEmpty = (v: QuickStartVariation): SpecChannel[] =>
	v.geo === "choropleth"
		? ["x", "y", "area"]
		: v.geo === "symbols"
			? ["x", "y"]
			: v.hierarchyLayout
				? ["x", "y", "r", "angle", "length"]
				: v.interval && !v.interval.center
					? [v.interval.category.channel === "x" ? "y" : "x"]
					: []

const otherAxis = (axis: "x" | "y"): "x" | "y" => (axis === "x" ? "y" : "x")

/** Whether an interval reading can take the positions a spec maps: its
 * center axis a quantitative variable (the center of a summary it can draw,
 * when the rows were read), its category axis a field that picks out one
 * row (or a time field, for a band). A center-less reading's other axis is
 * checked by `mustBeEmpty`. */
const readingFits = (
	reading: QuickStartIntervalReading,
	fields: Partial<Record<SpecChannel, string>>,
	typeOf: (f: string) => FieldType | undefined,
	detection: IntervalDetection | null,
	sendsIntervals: boolean
): boolean => {
	// With the rows read and no intervals sent, the data must hold a summary
	// the reading draws (a Candlestick also its up / down column).
	if (detection && !sendsIntervals && intervalSummariesFor(reading, detection).length === 0) return false
	const centerField = fields[otherAxis(reading.category.channel)]
	if (reading.center && centerField) {
		if (typeOf(centerField) !== "quantitative") return false
		if (detection && !intervalSummariesFor(reading, detection).some((s) => summaryCenter(s) === centerField))
			return false
	}
	const category = fields[reading.category.channel]
	if (category && detection) {
		const pool = reading.category.from === "timeSeries" ? detection.timeFields : detection.rowKeys
		if (!pool.includes(category)) return false
	}
	return true
}

/** The family's variation: by name, else the one these encodings fill with
 * the most channels (ties to the first listed, as on the quick-start bar).
 * A map's geo channels aren't checked here: they come from the data
 * (`placeGeo`). Interval readings come from the data too (`placeIntervals`):
 * named alone, a family of readings only (error bars, …) takes its first
 * reading the mapped positions fit; a family that also has ordinary
 * variations (violin / box, dumbbell) takes a reading only when the spec
 * maps an interval (`mapsInterval`), else one of its ordinary variations. */
const pickVariation = (
	family: QuickStartChartType,
	name: string | undefined,
	fields: Partial<Record<SpecChannel, string>>,
	typeOf: (f: string) => FieldType | undefined,
	mapsInterval = false,
	detection: IntervalDetection | null = null
): QuickStartVariation | string => {
	const all = QUICK_START_VARIATIONS[family]
	const unfilled = (v: QuickStartVariation) =>
		(Object.entries(v.channels) as Array<[SpecChannel, readonly FieldType[]]>)
			.filter(([ch, types]) => {
				if (!fields[ch]) return !v.optional?.includes(ch)
				const t = typeOf(fields[ch])
				return !t || !types.includes(t)
			})
			.map(
				([ch, types]) =>
					`"${ch}" (${types.join(" or ")}${ch === "connection" && CONNECTION_ROLE[family] ? `: ${CONNECTION_ROLE[family]}` : ""})`
			)
	const crowded = (v: QuickStartVariation) => mustBeEmpty(v).filter((ch) => fields[ch])
	if (name !== undefined) {
		const v = all.find((x) => x.name.toLowerCase() === name.trim().toLowerCase())
		const names = all.map((x) => x.name)
		if (!v)
			return `no "${name}" variation of "${family}"${didYouMean(name, names)} (variations: ${quoted(names)})`
		const missing = unfilled(v)
		const extra = crowded(v)
		const why = [
			...(missing.length > 0 ? [`needs ${missing.join(", ")}`] : []),
			...(extra.length > 0 ? [`leaves ${quoted(extra)} unmapped`] : []),
		]
		return why.length > 0 ? `"${v.name}" ${why.join(" and ")}` : v
	}
	const readings = all.filter((v) => v.interval)
	const ordinary = all.filter((v) => !v.interval)
	if (readings.length > 0 && (ordinary.length === 0 || mapsInterval)) {
		const hit = readings.find(
			(v) =>
				crowded(v).length === 0 &&
				readingFits(v.interval as QuickStartIntervalReading, fields, typeOf, detection, mapsInterval)
		)
		if (hit) return hit
		if (ordinary.length === 0)
			return `these encodings make no "${family}" variation (variations: ${quoted(all.map((v) => v.name))})`
	}
	const fits = ordinary.filter((v) => unfilled(v).length === 0 && crowded(v).length === 0)
	const best = fits.reduce<QuickStartVariation | undefined>(
		(a, v) => (!a || Object.keys(v.channels).length > Object.keys(a.channels).length ? v : a),
		undefined
	)
	return (
		best ??
		`these encodings make no "${family}" variation (variations: ${quoted(all.map((v) => v.name))})`
	)
}

type PickedVariation = {
	variation: QuickStartVariation
	/** Where a problem with it is reported. */
	path: "family" | "variation"
}

/** The spec's variation: named (its family implied, or checked against a
 * named family), else the family's best fit; undefined with neither. A
 * variation these encodings can't make is a problem. Mutates `out`. */
const resolveVariation = (
	spec: { family?: unknown; variation?: unknown },
	fields: Partial<Record<SpecChannel, string>>,
	typeOf: (f: string) => FieldType | undefined,
	out: { problems: SpecProblem[] },
	mapsInterval = false,
	detection: IntervalDetection | null = null
): PickedVariation | undefined => {
	const name = typeof spec.variation === "string" ? spec.variation : undefined
	if (spec.family !== undefined && !oneOf(QUICK_START_CHART_TYPES, spec.family)) return undefined
	const family = (spec.family as QuickStartChartType | undefined) ?? (name !== undefined ? familyOfVariation(name) : undefined)
	if (name !== undefined && family === undefined) {
		out.problems.push({
			path: "variation",
			message: `no "${name}" variation${didYouMean(name, specVariationNames())}`,
		})
		return undefined
	}
	if (family === undefined) return undefined
	const path = name !== undefined ? "variation" : "family"
	const picked = pickVariation(family, name, fields, typeOf, mapsInterval, detection)
	if (typeof picked === "string") {
		out.problems.push({ path, message: picked })
		return undefined
	}
	return { variation: picked, path }
}

/** What a region column's values must be for a map to find it
 * (`detectGeoFields`, as the quick-start bar uses it). */
const REGION_VALUES =
	'US state names, USPS abbreviations or state FIPS codes; county FIPS codes ("06037") or county names ("Cook County" or "Cook County, IL"); or country names or ISO codes. A column of number codes also needs a name that says what they are (FIPS, state, county, ISO, …). ZIP codes (ZCTAs) aren\'t found from values: map the column on "connection" and set settings.mapConfig.geographyLevel to "zcta"'

/** A concrete geography level the spec's settings pin (not "auto"). */
const pinnedGeographyLevel = (settings: unknown): boolean => {
	const level = isObj(settings) && isObj(settings.mapConfig) ? settings.mapConfig.geographyLevel : undefined
	return typeof level === "string" && level !== "auto"
}

/** The data set's geo columns, as the quick-start bar detects them. */
const detectGeo = (
	deps: ComposeDeps,
	typeOf: (f: string) => FieldType | undefined
): GeoFieldDetection | null =>
	deps.rows
		? detectGeoFields(
				deps.fields.map((f) => ({ name: f.name, inferredType: typeOf(f.name) ?? f.type })),
				deps.rows
			)
		: null

/** The column named on `connection` when it is a region column
 * `detectGeoFields` finds for a region map (Choropleth, Bubble map). Such a
 * column may be stored as numbers (county FIPS read as quantitative), which
 * `connection` otherwise refuses; the field check lets this one through, as
 * it does the same column placed from the data. */
const regionColumnOnConnection = (
	geoKind: QuickStartVariation["geo"],
	named: string | null | undefined,
	geo: GeoFieldDetection | null
): string | null =>
	(geoKind === "choropleth" || geoKind === "symbols") &&
	named &&
	geo?.regionFields.some((r) => r.field.name === named)
		? named
		: null

/** A map variation's geo channels, found from the data the way the
 * quick-start bar finds them (`detectGeoFields`): the region column on
 * `connection` (the one named, which must be a region column, else the
 * first found), or longitude on `x` and latitude on `y`. Returns the
 * channels to add and the detection `mapConfigForVariation` reads, or
 * undefined after recording a problem. Mutates `out`. */
const placeGeo = (
	picked: PickedVariation,
	mapped: Partial<Record<SpecChannel, string>>,
	deps: ComposeDeps,
	typeOf: (f: string) => FieldType | undefined,
	levelPinned: boolean,
	out: { problems: SpecProblem[]; warnings: string[] }
): { add: ChannelAssignment[]; geo: GeoFieldDetection } | undefined => {
	const { variation: v, path } = picked
	const bad = (where: string, message: string) => {
		out.problems.push({ path: where, message })
		return undefined
	}
	const geo = detectGeo(deps, typeOf)
	if (!geo) return bad(path, `a ${v.name} finds its geography from the data set's rows, which weren't given`)
	const field = (name: string) => ({ name, inferredType: typeOf(name) ?? "categorical" })
	if (v.geo === "points") {
		const lon = geo.lonField
		const lat = geo.latField
		if (!lon || !lat)
			return bad(
				path,
				`a ${v.name} needs longitude and latitude columns: quantitative, named like "lon", "lng" or "longitude" and "lat" or "latitude", with values in range; none were found`
			)
		if (mapped.x && mapped.x !== lon.name)
			return bad("encodings.x", `a ${v.name} puts longitude on "x"; the longitude column is "${lon.name}"`)
		if (mapped.y && mapped.y !== lat.name)
			return bad("encodings.y", `a ${v.name} puts latitude on "y"; the latitude column is "${lat.name}"`)
		const add: ChannelAssignment[] = []
		if (!mapped.x) add.push({ channel: "x", field: field(lon.name) })
		if (!mapped.y) add.push({ channel: "y", field: field(lat.name) })
		if (add.length > 0)
			out.warnings.push(`longitude "${lon.name}" is on "x" and latitude "${lat.name}" on "y", found from their values`)
		return { add, geo }
	}
	const named = mapped.connection
	if (named) {
		if (!levelPinned && !geo.regionFields.some((r) => r.field.name === named))
			return bad(
				"encodings.connection",
				`"${named}" isn't a region column a map can join: its values should be ${REGION_VALUES}`
			)
		return { add: [], geo }
	}
	const found = geo.regionFields[0]
	if (!found)
		return bad(
			path,
			`a ${v.name} needs a region column on "connection", and no field's values name places a map knows; expected ${REGION_VALUES}`
		)
	out.warnings.push(
		`"connection" maps "${found.field.name}", the region column found from its values (${found.level})`
	)
	return { add: [{ channel: "connection", field: field(found.field.name) }], geo }
}

/** Whether the spec's family (named, or implied by its variation) has
 * interval readings, so its variation pick reads the summaries. */
const familyHasReadings = (spec: { family?: unknown; variation?: unknown }): boolean => {
	const family = oneOf(QUICK_START_CHART_TYPES, spec.family)
		? (spec.family as QuickStartChartType)
		: typeof spec.variation === "string"
			? familyOfVariation(spec.variation)
			: undefined
	return !!family && QUICK_START_VARIATIONS[family].some((v) => v.interval)
}

/** The data set's summaries, as the quick-start bar detects them. */
const detectIntervals = (
	deps: ComposeDeps,
	typeOf: (f: string) => FieldType | undefined
): IntervalDetection | null =>
	deps.rows
		? detectIntervalSummaries(
				deps.fields.map((f) => ({ name: f.name, inferredType: typeOf(f.name) ?? f.type })),
				deps.rows
			)
		: null

/** What each summary is, for a refusal that says what was looked for. */
const SUMMARY_NEEDS: Record<IntervalSummaryKind, string> = {
	box: "a median column with quartile columns (q1 / q3, p25 / p75), and min / max or p10 / p90 for the whiskers",
	quantiles: "percentile columns (min / max, p10 / p90)",
	limits: 'lower and upper columns (ci_low / ci_high, lower / upper, a name ending in "low" / "high")',
	plusMinus: "a center column and a ± column (margin, se, sd)",
	twoValues: "one measure in two time columns of one name (wait_2019 / wait_2024, score_pre / score_post)",
	ohlc: "open, high, low and close columns",
}

/** How the reading's intervals draw untouched: a band along a series, error
 * bars around a center, else bars — or its own Draw as. */
const readingDrawAs = (r: QuickStartIntervalReading): IntervalDrawAs =>
	r.drawAs ?? (r.category.from === "timeSeries" ? "band" : r.center ? "errorBars" : "bars")

/** A summary as the warning names it: "los_q1 → los_q3 (box), los_min →
 * los_max (whiskers)", or "los_mean ± margin". */
const describeIntervals = (summary: IntervalSummary, r: QuickStartIntervalReading): string => {
	const written = summaryIntervals(summary, r.take)
	if ("amount" in written) return `${summaryCenter(summary)} ± ${written.amount}`
	const roles = intervalRoles(
		readingDrawAs(r),
		written.pairs.map((_, i) => i)
	)
	return written.pairs
		.map((p, i) => {
			const role = INTERVAL_ROLE_LABELS[roles[i] ?? "single"]
			return `${p.from} → ${p.to}${role ? ` (${role.toLowerCase()})` : ""}`
		})
		.join(", ")
}

/** An interval reading's channels and summary, found from the data the way
 * the quick-start bar finds them (`detectIntervalSummaries`): the category
 * axis (a field that picks out one row, or a time field with a series on
 * `connection`), the summary's center on the other axis, Color (the
 * category, the series or the up / down column), and the summary whose
 * pairs the scaffold writes. Channels the spec maps win; a spec mapping the
 * center picks the summary around it. Pairs the spec SENDS (or a stored
 * chart holds: `held`) win over the rows: then no summary is placed and the
 * positions must be mapped or found. Returns the channels to add and the
 * summary, or undefined after recording a problem. Mutates `out`. */
const placeIntervals = (
	picked: PickedVariation,
	mapped: Partial<Record<SpecChannel, string>>,
	deps: ComposeDeps,
	typeOf: (f: string) => FieldType | undefined,
	held: boolean,
	out: { problems: SpecProblem[]; warnings: string[] }
): { add: ChannelAssignment[]; summary: IntervalSummary | null } | undefined => {
	const { variation: v, path } = picked
	const r = v.interval as QuickStartIntervalReading
	const bad = (where: string, message: string) => {
		out.problems.push({ path: where, message })
		return undefined
	}
	const detection = detectIntervals(deps, typeOf)
	const field = (name: string) => ({ name, inferredType: typeOf(name) ?? "quantitative" })
	const categoryChannel = r.category.channel
	const centerChannel = otherAxis(categoryChannel)
	const needs = r.summaries.map((k) => SUMMARY_NEEDS[k]).join("; or ")
	let summary: IntervalSummary | null = null
	if (!held) {
		if (!detection)
			return bad(
				path,
				`a ${v.name} finds its summary in the data set's rows, which weren't given; or send the intervals in settings.channelConfigs.interval.pairs`
			)
		const fitting = intervalSummariesFor(r, detection)
		const wanted = r.center ? mapped[centerChannel] : undefined
		summary = (wanted ? fitting.find((s) => summaryCenter(s) === wanted) : fitting[0]) ?? null
		if (!summary)
			return bad(
				wanted ? `encodings.${centerChannel}` : path,
				`a ${v.name} needs ${needs}, named so and in order on every row${
					!r.center && (r.summaries.includes("limits") || r.summaries.includes("quantiles"))
						? ", with no center column between them"
						: ""
				}${r.hue === "direction" ? ", and an up / down column (ask for OHLC without one)" : ""}; ${
					wanted ? `none sits around "${wanted}"` : "none was found"
				}`
			)
	}
	const own = new Set(summary ? summaryFields(summary) : [])
	const add: ChannelAssignment[] = []
	const placedNames: string[] = []
	const place = (channel: SpecChannel, name: string) => {
		add.push({ channel, field: field(name) })
		placedNames.push(`"${channel}" maps "${name}"`)
	}
	// The category axis, and a band's series.
	let category = mapped[categoryChannel]
	let series = mapped.connection
	if (r.category.from === "timeSeries") {
		if (!category || !series) {
			const combo = detection?.timeSeries.find(
				(c) =>
					!own.has(c.time) &&
					!own.has(c.series) &&
					(!category || c.time === category) &&
					(!series || c.series === series)
			)
			if (!combo)
				return bad(
					path,
					`a ${v.name} needs a date or year on "${categoryChannel}" and a series on "connection" that together pick out one row`
				)
			if (!category) place(categoryChannel, (category = combo.time))
			if (!series) place("connection", (series = combo.series))
		}
	} else if (!category) {
		const found =
			detection
				? detection.rowKeys.find((name) => {
						if (own.has(name)) return false
						if (r.category.from === "timeRowKey") return detection.timeFields.includes(name)
						if (r.category.from === "discreteRowKey") {
							const t = typeOf(name)
							return t === "categorical" || t === "ordinal"
						}
						return true
					})
				: undefined
		if (!found)
			return bad(
				path,
				`a ${v.name} needs "${categoryChannel}": a ${
					r.category.from === "timeRowKey" ? "date" : "category"
				} column with one row per value`
			)
		place(categoryChannel, (category = found))
	}
	// The center.
	if (r.center && !mapped[centerChannel]) {
		const center = summary ? summaryCenter(summary) : null
		if (!center)
			return bad(path, `a ${v.name} needs "${centerChannel}": the center the intervals sit around`)
		place(centerChannel, center)
	}
	// Color.
	if (!mapped.hue) {
		const t = typeOf(category)
		if (r.hue === "category" && (t === "categorical" || t === "ordinal")) place("hue", category)
		else if (r.hue === "series" && series) place("hue", series)
		else if (r.hue === "direction") {
			const ohlc =
				summary?.kind === "ohlc"
					? summary
					: detection?.summaries.find((s) => s.kind === "ohlc" && s.direction !== null)
			const direction = ohlc?.kind === "ohlc" ? ohlc.direction : null
			if (!direction)
				return bad(
					path,
					`a ${v.name} colors each mark by an up / down column already in the data, and none was found; map one on "hue", or ask for "OHLC"`
				)
			place("hue", direction)
		}
	}
	if (summary || placedNames.length > 0)
		out.warnings.push(
			[
				placedNames.length > 0 ? placedNames.join(", ") : "",
				summary ? `the intervals are ${describeIntervals(summary, r)}` : "",
			]
				.filter(Boolean)
				.join("; ") +
				(summary?.fromValues
					? ", found from the columns' values alone (they keep one order on every row)"
					: ", found from the columns' names and values")
		)
	return { add, summary }
}

/** A reading's Draw as, checked once the spec's own intervals are in: one
 * that doesn't fit them (an OHLC with one pair) is a problem. Mutates
 * `out`. */
const checkReadingDrawAs = (
	visual: Visual,
	picked: PickedVariation | undefined,
	out: { problems: SpecProblem[] }
): void => {
	const r = picked?.variation.interval
	if (!picked || !r?.drawAs) return
	const options = intervalDrawAsOptions(visual.encodings, visual.channelConfigs)
	if (options.includes(r.drawAs)) return
	out.problems.push({
		path: picked.path,
		message: `a ${picked.variation.name} draws its intervals as ${INTERVAL_DRAW_AS_LABELS[r.drawAs]}, which ${
			r.drawAs === "ticks"
				? "needs two From / To pairs (open → close, then low → high)"
				: r.drawAs === "segment"
					? "needs a From / To pair, not a ± variable"
					: "doesn't fit"
		}; these intervals draw as ${quoted(options)}`,
	})
}

/** The quick-start scaffold over exactly the channels the spec maps: the
 * variation's knobs (stacking, area fill, layouts, overlays, derived hue,
 * data labels, an interval reading's summary) minus the ones that would
 * overwrite a field the spec picked itself. */
const scaffoldFor = (
	picked: QuickStartVariation | undefined,
	assignments: readonly ChannelAssignment[],
	configs: ChannelConfigs,
	theme: Theme,
	stack: StackMode | undefined,
	summary: IntervalSummary | null = null
) => {
	const {
		name: _n,
		channels: _c,
		allowOpportunisticHue: _o,
		...knobs
	} = picked ?? ({ name: "", channels: {} } as QuickStartVariation)
	if (assignments.some((a) => a.channel === "hue")) {
		delete knobs.hueFrom
		delete knobs.hueMeasureSource
	}
	if (assignments.some((a) => a.channel === "connection")) delete knobs.connectionFrom
	return scaffoldVariation(
		{
			...knobs,
			name: "spec",
			channels: Object.fromEntries(assignments.map((a) => [a.channel, [a.field.inferredType]])),
			...(stack ? { stackMode: stack } : {}),
		},
		assignments,
		configs,
		theme,
		summary
	)
}

/** A flow draws the rows from its source column to a target column it
 * resolves from the data at render time (`resolveFlowTargetField`); with
 * no target it draws nothing, so that is a problem. Mutates `out`. */
const checkFlowTarget = (
	visual: Visual,
	picked: PickedVariation | undefined,
	deps: ComposeDeps,
	out: { problems: SpecProblem[]; warnings: string[] }
) => {
	if (!picked?.variation.requiresFlowTarget) return
	const source = visual.encodings.connection?.field
	if (!source) return
	const value = visual.encodings.area?.field ?? null
	const explicit = visual.channelConfigs.connection?.flowTargetField
	const fields = deps.fields.map((f) => ({
		name: f.name,
		inferredType: visual.fieldTypeOverrides?.[f.name] ?? f.type,
	}))
	const target = resolveFlowTargetField(explicit, deps.rows ?? [], fields, source, value)
	if (!target)
		out.problems.push({
			path: picked.path,
			message: `a ${picked.variation.name} needs a target column: a categorical field besides the source "${source}"${value ? ` and the value "${value}"` : ""}`,
		})
	else if (!explicitFlowTargetField(explicit, source))
		out.warnings.push(
			`the flows run from "${source}" to "${target}", the target column found from the data; settings.channelConfigs.connection.flowTargetField picks another`
		)
}

/** The channels a visual maps to fields, as scaffold assignments. */
const assignmentsOf = (
	fields: Partial<Record<SpecChannel, string>>,
	typeOf: (f: string) => FieldType | undefined
): ChannelAssignment[] =>
	(Object.entries(fields) as Array<[SpecChannel, string]>).flatMap(([channel, name]) => {
		const type = typeof name === "string" ? typeOf(name) : undefined
		return type && SPEC_CHANNELS.includes(channel)
			? [{ channel, field: { name, inferredType: type } }]
			: []
	})

/** Checks and writes shared by create and edit: field existence and type fit,
 * channel conflicts, stack, titles, axes. `regionColumn` is a map's detected
 * region column named on `connection` (`regionColumnOnConnection`), taken
 * whatever its type. Mutates `out`. */
const applyCommon = (
	spec: ChartSpecEdit,
	visual: Visual,
	deps: ComposeDeps,
	out: { problems: SpecProblem[]; warnings: string[] },
	regionColumn: string | null = null
): Visual => {
	const known = new Map(deps.fields.map((f) => [f.name, f.type]))
	const names = [...known.keys()]
	const overrides = { ...visual.fieldTypeOverrides, ...spec.fieldTypes }
	const typeOf = (f: string) => overrides[f] ?? known.get(f)
	const bad = (path: string, message: string) => out.problems.push({ path, message })
	for (const f of Object.keys(spec.fieldTypes ?? {})) {
		if (!known.has(f)) bad(`fieldTypes.${f}`, `no field "${f}"${didYouMean(f, names)}`)
	}
	const encodings = { ...visual.encodings }
	const touched = new Set<string>([
		...Object.keys(spec.encodings ?? {}),
		...SPEC_CHANNELS.filter((ch) => spec.fieldTypes?.[encodings[ch]?.field ?? ""] !== undefined),
	])
	for (const ch of touched as Set<SpecChannel>) {
		const field = encodings[ch]?.field
		if (!field) continue
		const type = typeOf(field)
		if (type === undefined) bad(`encodings.${ch}`, `no field "${field}"${didYouMean(field, names)}`)
		else if (!CHANNELS[ch].accepts.includes(type) && !(ch === "connection" && field === regionColumn))
			bad(
				`encodings.${ch}`,
				`"${ch}" takes ${CHANNELS[ch].accepts.join(" or ")}; "${field}" is ${type}`
			)
	}
	// A channel the spec maps clears a mapped channel it conflicts with, as
	// the shelf does after its confirmation (an agent guiding the chart is
	// that confirmation); two conflicting channels in one spec are refused.
	let configs: ChannelConfigs = visual.channelConfigs
	const mapped = SPEC_CHANNELS.filter((ch) => encodings[ch]?.field || encodings[ch]?.measureSource)
	mapped.forEach((a, i) => {
		for (const b of mapped.slice(i + 1)) {
			if (!channelsConflictIn(a, b, encodings, configs) || (!touched.has(a) && !touched.has(b))) continue
			if (touched.has(a) && touched.has(b)) {
				bad(`encodings.${b}`, `"${a}" and "${b}" can't be mapped together`)
				continue
			}
			const [kept, cleared] = touched.has(a) ? [a, b] : [b, a]
			encodings[cleared] = { field: null }
			if (cleared === "length") configs = { ...configs, defaultLength: null }
			out.warnings.push(`unmapped "${cleared}" (it can't be mapped with "${kept}")`)
		}
	})

	const hueField = encodings.hue?.field
	if (spec.stack !== undefined) {
		const hueType = hueField ? typeOf(hueField) : undefined
		if (hueType !== "categorical" && hueType !== "ordinal")
			bad("stack", `"stack" needs a categorical or ordinal field on "hue"`)
		else if (configs.hue?.kind === "categorical")
			configs = { ...configs, hue: { ...configs.hue, stackMode: spec.stack } }
	}
	for (const axis of ["x", "y"] as const) {
		const want = spec.axes?.[axis]
		if (!want) continue
		const next: AxisConfig = { ...(configs[axis] ?? axisConfigFromTheme(deps.theme, axis)) }
		const field = encodings[axis]?.field
		const type = field ? typeOf(field) : undefined
		for (const bound of ["min", "max"] as const) {
			const v = want[bound]
			const path = `axes.${axis}.${bound}`
			if (v === undefined) continue
			if (v === null) next[bound] = null
			else if (type === "categorical" || type === "ordinal")
				bad(
					path,
					`the ${axis} axis shows "${field}" (${type}); bounds apply to a quantitative or temporal axis`
				)
			else if (typeof v === "string" && type !== "temporal")
				bad(path, `the ${axis} axis isn't temporal; "${bound}" must be a number`)
			else {
				const ms = typeof v === "string" ? parseLocalDate(v) : v
				if (Number.isNaN(ms)) bad(path, `"${v}" isn't a date like "2020-01-01"`)
				else next[bound] = ms
				if (!field)
					out.warnings.push(
						`axes.${axis}.${bound} pins the ${axis} axis, which has no field; it applies only when that axis is the measure axis`
					)
			}
		}
		if (typeof next.min === "number" && typeof next.max === "number" && next.min >= next.max)
			bad(`axes.${axis}`, `"min" must be below "max"`)
		if (want.format !== undefined) next.customFormat = want.format
		configs = { ...configs, [axis]: next }
	}

	const labelsConfig = { ...visual.labelsConfig }
	if (spec.title !== undefined) labelsConfig.title = spec.title
	if (spec.subtitle !== undefined) labelsConfig.subtitle = spec.subtitle
	if (spec.axes?.x?.title !== undefined) labelsConfig.xAxisTitle = spec.axes.x.title
	if (spec.axes?.y?.title !== undefined) labelsConfig.yAxisTitle = spec.axes.y.title

	return { ...visual, encodings, channelConfigs: configs, labelsConfig, fieldTypeOverrides: overrides }
}

/** The channels a visual maps to fields. */
const mappedOf = (visual: Visual): Partial<Record<SpecChannel, string>> =>
	Object.fromEntries(
		SPEC_CHANNELS.flatMap((ch) => {
			const field = visual.encodings[ch]?.field
			return field ? [[ch, field]] : []
		})
	)

/** An edit naming a variation re-shapes the chart as the quick-start bar
 * scaffolds that variation over the chart's (edited) encodings: its knobs
 * apply (stacking, area or line fill, tree / flow layout, overlays, the
 * map's coord system and geography) while titles, legend, data labels,
 * annotations, theme, the hue colors and the line's styling stay. A map
 * variation finds its geo channels from the data, as on create. Mutates
 * `out`. */
const reshape = (
	visual: Visual,
	pick: PickedVariation,
	patch: ChartSpecEdit,
	deps: ComposeDeps,
	typeOf: (f: string) => FieldType | undefined,
	out: { problems: SpecProblem[]; warnings: string[] }
): Visual => {
	const mapped = mappedOf(visual)
	const assignments = assignmentsOf(mapped, typeOf)
	let geo: GeoFieldDetection | null = null
	if (pick.variation.geo) {
		const placed = placeGeo(pick, mapped, deps, typeOf, pinnedGeographyLevel(patch.settings), out)
		if (!placed) return visual
		for (const a of placed.add) assignments.push(a)
		geo = placed.geo
	}
	const before = visual.channelConfigs
	// An interval reading keeps the intervals the chart holds (or the edit
	// sends) and places a summary from the rows only when it holds none.
	const reading = pick.variation.interval
	const holdsIntervals =
		(before.interval?.pairs?.length ?? 0) > 0 ||
		!!visual.encodings.interval?.field ||
		sentIntervalPairs(patch.settings)
	let summary: IntervalSummary | null = null
	if (reading) {
		const placed = placeIntervals(pick, mapped, deps, typeOf, holdsIntervals, out)
		if (!placed) return visual
		for (const a of placed.add) assignments.push(a)
		summary = placed.summary
	}
	const scaffold = scaffoldFor(pick.variation, assignments, before, deps.theme, patch.stack, summary)
	const configs: ChannelConfigs = { ...scaffold.configs }
	const hueWas = visual.encodings.hue
	const hueIs = scaffold.encodings.hue
	if (
		before.hue &&
		configs.hue &&
		before.hue.kind === configs.hue.kind &&
		hueWas?.field === hueIs?.field &&
		hueWas?.measureSource === hueIs?.measureSource
	)
		configs.hue =
			before.hue.kind === "categorical" && configs.hue.kind === "categorical"
				? { ...before.hue, stackMode: configs.hue.stackMode }
				: before.hue
	// The Interval row's pairs are variable picks like the encodings the
	// re-shape keeps (the quick-start scaffold drops them). An interval
	// reading then draws them its own way: its Draw as, or the untouched
	// default when it has none.
	if (reading) {
		if (holdsIntervals && before.interval) {
			const kept = { ...configs, interval: before.interval }
			const drawn = reading.drawAs ? withIntervalDrawAs(kept, reading.drawAs) : withIntervalDrawAsCleared(kept)
			if (drawn.interval) configs.interval = drawn.interval
			else delete configs.interval
		}
	} else if (before.interval) configs.interval = before.interval
	const line = configs.connection
	if (before.connection && line && line !== before.connection)
		configs.connection = {
			...before.connection,
			fill: line.fill,
			hierarchyLayout: line.hierarchyLayout,
			fillPolygon: line.fillPolygon,
		}
	const text = visual.encodings.text
	const edits = isObj(patch.encodings) ? patch.encodings : {}
	const sameGeography =
		pick.variation.geo !== undefined &&
		visual.mapConfig?.coordSystem === "geographic" &&
		!["connection", "x", "y"].some((ch) => ch in edits)
	return {
		...visual,
		encodings: text?.field ? { ...scaffold.encodings, text } : scaffold.encodings,
		channelConfigs: configs,
		dataLabelsEncodings: pick.variation.dataLabelsValueFrom
			? { ...(visual.dataLabelsEncodings ?? scaffold.dataLabels), value: scaffold.dataLabels.value }
			: visual.dataLabelsEncodings,
		mapConfig: sameGeography
			? visual.mapConfig
			: mapConfigForVariation(
					pick.variation,
					assignments,
					geo,
					visual.mapConfig ?? mapConfigFromTheme(deps.theme)
				),
	}
}

/** The spec's `settings`, applied last; their problems are prefixed
 * `settings.`. Mutates `out`. */
const withSettings = (
	visual: Visual,
	settings: unknown,
	out: { problems: SpecProblem[] },
	deps: ComposeDeps
): Visual => {
	if (!isObj(settings)) return visual
	const applied = applySettings(visual, settings, { theme: deps.theme, fields: deps.fields, rows: deps.rows })
	for (const p of applied.problems) out.problems.push({ ...p, path: `settings.${p.path}` })
	return applied.visual
}

/** The intake every saved visual goes through (`store/saveVisual.ts`), and
 * the sparse `fieldOrder` the save writes. */
const intake = (v: Visual): Visual => {
	const { fieldOrder, ...rest } = v
	return foldFlowNodeTitles(
		structureVisualKeys(fieldOrder?.length ? { ...rest, fieldOrder } : rest)
	)
}

/** The From / To pairs a spec's settings send, if any. */
const sentIntervalPairs = (settings: unknown): boolean => {
	const cfg = isObj(settings) && isObj(settings.channelConfigs) ? settings.channelConfigs.interval : undefined
	return isObj(cfg) && Array.isArray(cfg.pairs) && cfg.pairs.length > 0
}

/** The Interval row takes ONE variable (± around the measure) or From / To
 * pairs, never both: a spec naming both is refused. Mutates `out`. */
const checkIntervalShapes = (
	encodings: unknown,
	settings: unknown,
	out: { problems: SpecProblem[] }
): void => {
	if (isObj(encodings) && typeof encodings.interval === "string" && sentIntervalPairs(settings))
		out.problems.push({
			path: "encodings.interval",
			message:
				'"interval" maps one variable drawn ± around the measure; settings.channelConfigs.interval.pairs maps From / To pairs. Send one or the other',
		})
}

/** A spec encoding naming a derived variable (`SpecDerived`). */
const isSpecDerived = (v: unknown): v is SpecDerived =>
	isObj(v) && Object.keys(v).length === 1 && v.measureSource === INTERVAL_ENDS_SOURCE

/** The point-outline parts a spec's settings vary by Interval ends. */
const intervalEndsPartPicks = (settings: unknown): IntervalEndsPart[] => {
	const cc = isObj(settings) && isObj(settings.channelConfigs) ? settings.channelConfigs : {}
	const at = (...path: string[]): unknown =>
		path.reduce<unknown>((o, k) => (isObj(o) ? o[k] : undefined), cc)
	return INTERVAL_ENDS_PARTS.filter(
		(part) =>
			(part === "outlineOpacity"
				? at("opacitySlots", "border", "measureSource")
				: part === "outlineSaturation"
					? at("saturationSlots", "outline", "measureSource")
					: part === "outlineBrightness"
						? at("brightnessSlots", "outline", "measureSource")
						: at("shape", "outlineWidthMeasureSource")) === INTERVAL_ENDS_SOURCE
	)
}

/** The channels a spec's encodings vary by Interval ends. */
const intervalEndsPicks = (encodings: unknown): IntervalEndsChannel[] =>
	isObj(encodings)
		? INTERVAL_ENDS_CHANNELS.filter((ch) => isSpecDerived(encodings[ch]))
		: []

/** A spec's field-name encodings alone — what the scaffold, the variation
 * match and the field checks read; derived variables apply on their own
 * (`withIntervalEndsPicks`). */
const fieldEncodings = (encodings: unknown): Partial<Record<SpecChannel, string>> =>
	Object.fromEntries(
		Object.entries(isObj(encodings) ? encodings : {}).filter(([, v]) => typeof v === "string")
	) as Partial<Record<SpecChannel, string>>

/** `visual` with each of `channels` varying by Interval ends — the pick the
 * shelf makes (`withIntervalEndsPicked`). */
const withIntervalEndsPicks = (
	visual: Visual,
	channels: readonly IntervalEndsChannel[],
	theme: Theme
): Visual => {
	let draft = { encodings: visual.encodings, configs: visual.channelConfigs }
	for (const ch of channels) draft = withIntervalEndsPicked(draft, ch, theme)
	return channels.length === 0
		? visual
		: { ...visual, encodings: draft.encodings, channelConfigs: draft.configs }
}

/** A note when the spec varies a channel by Interval ends and no Segment
 * draws yet — the pick is kept and changes nothing until one does.
 * Mutates `out`. */
const noteLapsedIntervalEnds = (
	visual: Visual,
	picks: readonly string[],
	typeOf: (f: string) => FieldType | undefined,
	out: { warnings: string[] }
): void => {
	const channels = picks
	if (channels.length === 0) return
	const mode = getChartModeDef(visual.encodings, typeOf, visual.channelConfigs, visual.mapConfig)
	const plan = resolveIntervalPlan(mode, visual.encodings, visual.channelConfigs, typeOf)
	if (intervalEndLevels(plan).length > 0) return
	out.warnings.push(
		`${quoted(channels)} ${channels.length === 1 ? "varies" : "vary"} by "${INTERVAL_ENDS_SOURCE}", which styles the ends of intervals drawn as Segment; it changes nothing until they do (From / To pairs in settings.channelConfigs.interval.pairs, drawAs "segment")`
	)
}

/** The interval parts a spec's settings vary by Intervals. */
const intervalsPartPicks = (settings: unknown): IntervalsPart[] => {
	const cc = isObj(settings) && isObj(settings.channelConfigs) ? settings.channelConfigs : {}
	const at = (...path: string[]): unknown =>
		path.reduce<unknown>((o, k) => (isObj(o) ? o[k] : undefined), cc)
	const side = (part: IntervalsPart) => (part.startsWith("fill") ? "intervalFill" : "intervalLine")
	return INTERVALS_PARTS.filter((part) => {
		const marker =
			part === "fillPattern"
				? at("pattern", "intervalFieldSource")
				: part === "lineDash"
					? at("pattern", "intervalLineFieldSource")
					: part === "lineWidth"
						? at("shape", "intervalLineWidthMeasureSource")
						: part.endsWith("Color")
							? at("colorSlots", side(part), "measureSource")
							: part.endsWith("Opacity")
								? at("opacitySlots", side(part), "measureSource")
								: part.endsWith("Saturation")
									? at("saturationSlots", side(part), "measureSource")
									: at("brightnessSlots", side(part), "measureSource")
		return marker === INTERVALS_SOURCE
	})
}

/** A note when the spec varies an interval part by Intervals and fewer than
 * two intervals draw it — the pick is kept and changes nothing until they
 * do. Mutates `out`. */
const noteLapsedIntervals = (
	visual: Visual,
	parts: readonly IntervalsPart[],
	typeOf: (f: string) => FieldType | undefined,
	out: { warnings: string[] }
): void => {
	if (parts.length === 0) return
	const mode = getChartModeDef(visual.encodings, typeOf, visual.channelConfigs, visual.mapConfig)
	const plan = resolveIntervalPlan(mode, visual.encodings, visual.channelConfigs, typeOf)
	const lapsed = parts.filter((part) => !intervalsOffered(plan, part))
	if (lapsed.length === 0) return
	out.warnings.push(
		`${quoted(lapsed)} ${lapsed.length === 1 ? "varies" : "vary"} by "${INTERVALS_SOURCE}", which gives each interval a look of its own; it changes nothing until two or more intervals draw that part (complete From / To pairs in settings.channelConfigs.interval.pairs)`
	)
}

/** A note when the spec touches the interval and it draws nothing yet
 * (`intervalInertReason`), saying why. Mutates `out`. */
const noteInertInterval = (
	visual: Visual,
	spec: { encodings?: unknown; settings?: unknown },
	typeOf: (f: string) => FieldType | undefined,
	out: { warnings: string[] }
): void => {
	const named =
		(isObj(spec.encodings) && "interval" in spec.encodings) ||
		(isObj(spec.settings) && isObj(spec.settings.channelConfigs) && "interval" in spec.settings.channelConfigs)
	if (!named) return
	const mode = getChartModeDef(visual.encodings, typeOf, visual.channelConfigs, visual.mapConfig)
	const reason = intervalInertReason(mode, visual.encodings, visual.channelConfigs, typeOf)
	if (reason) out.warnings.push(`the interval draws nothing yet: ${INTERVAL_INERT_HELP[reason]}`)
}

/** A new chart from a spec. Any problem is a refusal; the visual is still
 * the best effort, for a caller that wants to show it. */
export const composeVisual = (spec: ChartSpec, deps: ComposeDeps): ComposeResult => {
	const out = { problems: shapeProblems(spec, false), warnings: [] as string[] }
	checkIntervalShapes(spec.encodings, spec.settings, out)
	if (spec.folderId && deps.folderIds && !deps.folderIds.has(spec.folderId))
		out.problems.push({ path: "folderId", message: `no folder with id "${spec.folderId}"` })
	const theme = deps.theme
	const draft = newVisualDraft(theme)
	const encs = fieldEncodings(spec.encodings)
	const endsPicks = intervalEndsPicks(spec.encodings)
	const known = new Map(deps.fields.map((f) => [f.name, f.type]))
	const typeOf = (f: string) => spec.fieldTypes?.[f] ?? known.get(f)
	const assignments = assignmentsOf(encs, typeOf)
	// The variation's problems follow the field checks (`applyCommon`).
	const later = { problems: [] as SpecProblem[], warnings: [] as string[] }
	const sendsIntervals = typeof encs.interval === "string" || sentIntervalPairs(spec.settings)
	const pick = resolveVariation(
		spec,
		encs,
		typeOf,
		later,
		sendsIntervals,
		familyHasReadings(spec) ? detectIntervals(deps, typeOf) : null
	)
	// A map's geo channels come from the data, as on the quick-start bar.
	let geo: GeoFieldDetection | null = null
	if (pick?.variation.geo) {
		const placed = placeGeo(pick, encs, deps, typeOf, pinnedGeographyLevel(spec.settings), later)
		for (const a of placed?.add ?? []) assignments.push(a)
		geo = placed?.geo ?? null
	}
	// So do an interval reading's summary and positions, unless the spec
	// sends its own intervals.
	let summary: IntervalSummary | null = null
	if (pick?.variation.interval) {
		const placed = placeIntervals(pick, encs, deps, typeOf, sendsIntervals, later)
		for (const a of placed?.add ?? []) assignments.push(a)
		summary = placed?.summary ?? null
	}
	const scaffold = scaffoldFor(
		pick?.variation,
		assignments,
		draft.channelConfigs,
		theme,
		spec.stack,
		summary
	)
	const outline = assignments.find((a) => a.channel === "outlineHue")
	const configs = outline
		? seedOutlineHueChannel(scaffold.configs, outline.field.inferredType, theme)
		: scaffold.configs
	const now = deps.now ?? Date.now()
	const base: Visual = {
		id: newVisualId(),
		name: "",
		folderId: typeof spec.folderId === "string" ? spec.folderId : null,
		datasetId: typeof spec.datasetId === "string" ? spec.datasetId : null,
		createdAtVersionId: deps.latestVersionId ?? null,
		...draft,
		encodings: scaffold.encodings,
		channelConfigs: configs,
		dataLabelsEncodings: scaffold.dataLabels,
		mapConfig: pick
			? mapConfigForVariation(pick.variation, assignments, geo, draft.mapConfig)
			: draft.mapConfig,
		...(spec.themeId ? { themeId: spec.themeId } : {}),
		thumbnail: null,
		createdAt: now,
		updatedAt: now,
	}
	// Unknown fields never reached the scaffold; place them so the field
	// check below names them.
	for (const [ch, f] of Object.entries(encs)) {
		if (SPEC_CHANNELS.includes(ch as SpecChannel) && typeof f === "string" && !known.has(f))
			base.encodings = { ...base.encodings, [ch]: { field: f } }
	}
	const visual = applyCommon(
		spec,
		withIntervalEndsPicks(base, endsPicks, theme),
		deps,
		out,
		regionColumnOnConnection(pick?.variation.geo, encs.connection, geo)
	)
	for (const p of later.problems) out.problems.push(p)
	for (const w of later.warnings) out.warnings.push(w)
	visual.name = spec.name?.trim() || spec.title?.trim() || UNTITLED_VISUAL_NAME
	const picked = withSpecPickEffects(
		withSettings(visual, spec.settings, out, deps),
		{
			theme,
			typeOf,
			mapsColorOrSeries: typeof encs.hue === "string" || typeof encs.connection === "string",
			settings: spec.settings,
		},
		out.warnings
	)
	checkFlowTarget(picked, pick, deps, out)
	if (!later.problems.some((p) => p.path === pick?.path)) checkReadingDrawAs(picked, pick, out)
	noteInertInterval(picked, spec, typeOf, out)
	noteLapsedIntervalEnds(picked, [...endsPicks, ...intervalEndsPartPicks(spec.settings)], typeOf, out)
	noteLapsedIntervals(picked, intervalsPartPicks(spec.settings), typeOf, out)
	return { visual: intake(picked), ...out }
}

/** An edit of a stored chart: only the keys the edit names change. */
export const editVisual = (
	base: Visual,
	patch: ChartSpecEdit,
	deps: ComposeDeps
): ComposeResult => {
	const out = { problems: shapeProblems(patch, true), warnings: [] as string[] }
	checkIntervalShapes(patch.encodings, patch.settings, out)
	if (isTemplate(base))
		out.problems.push({ path: "", message: "this is a template; edit it in the editor" })
	if (isTrashed(base))
		out.problems.push({ path: "", message: "this visual is in the Trash; restore it first" })
	const stored = foldFlowNodeTitles(structureVisualKeys(base))
	const hydrated = hydrateVisual(stored)
	const theme = deps.theme
	const from = deps.fromTheme ?? null
	const draft =
		typeof patch.themeId === "string"
			? {
					...hydrated,
					channelConfigs: rethemeChannelConfigs(hydrated.channelConfigs, theme, from),
					labelsConfig: rethemeLabels(hydrated.labelsConfig, theme, from),
					legendConfig: rethemeLegend(hydrated.legendConfig, theme, from),
					dataLabelsConfig: rethemeDataLabels(hydrated.dataLabelsConfig, theme, from),
					captionConfig: rethemeCaption(hydrated.captionConfig, theme, from),
					tooltipConfig: rethemeTooltip(hydrated.tooltipConfig, theme, from),
					dataTableConfig: rethemeDataTable(hydrated.dataTableConfig, theme, from),
					mapConfig: rethemeMap(hydrated.mapConfig, theme, from),
				}
			: hydrated
	const known = new Map(deps.fields.map((f) => [f.name, f.type]))
	const typeOf = (f: string) => patch.fieldTypes?.[f] ?? draft.fieldTypeOverrides[f] ?? known.get(f)
	const encodings = { ...draft.encodings }
	let configs = draft.channelConfigs
	const endsPicks = intervalEndsPicks(patch.encodings)
	for (const [ch, field] of Object.entries(isObj(patch.encodings) ? patch.encodings : {}) as Array<
		[SpecChannel, string | SpecDerived | null]
	>) {
		// Interval ends: the pick the shelf makes.
		if (isIntervalEndsChannel(ch) && isSpecDerived(field)) {
			const next = withIntervalEndsPicked({ encodings, configs }, ch, deps.theme)
			encodings[ch] = next.encodings[ch]
			configs = next.configs
			continue
		}
		if (!SPEC_CHANNELS.includes(ch) || (field !== null && typeof field !== "string")) continue
		const fresh = field !== null && field !== encodings[ch]?.field
		encodings[ch] = { field }
		if (ch === "length" && field === null) configs = { ...configs, defaultLength: null }
		// One ± variable replaces the Interval row's From / To pairs.
		if (ch === "interval" && field !== null) configs = withSingleInterval({ encodings, configs }, field).configs
		const type = fresh && field ? typeOf(field) : undefined
		if (type && ch === "hue") configs = seedHueChannel(configs, type, deps.theme)
		if (type && ch === "outlineHue") configs = seedOutlineHueChannel(configs, type, deps.theme)
	}
	// A named region-map variation takes its detected region column on
	// `connection` whatever its type, as on create.
	// So does an edit naming the map family, or naming a region column on a
	// chart already drawn as a geographic map.
	const namedGeo =
		typeof patch.variation === "string"
			? variationNamed(patch.variation)?.variation.geo
			: patch.family === "map" || editsStoredMapRegion(stored, patch)
				? "choropleth"
				: undefined
	const regionColumn =
		namedGeo === "choropleth" || namedGeo === "symbols"
			? regionColumnOnConnection(namedGeo, encodings.connection?.field, detectGeo(deps, typeOf))
			: null
	const common = applyCommon(
		patch,
		{
			...stored,
			...draft,
			...(typeof patch.themeId === "string" ? { themeId: patch.themeId } : {}),
			encodings,
			channelConfigs: configs,
			updatedAt: deps.now ?? Date.now(),
		},
		deps,
		out,
		regionColumn
	)
	// A family is checked against the encodings; a named variation also
	// re-shapes the chart as that variation.
	const pick = resolveVariation(
		patch,
		mappedOf(common),
		typeOf,
		out,
		!!common.encodings.interval?.field ||
			(common.channelConfigs.interval?.pairs?.length ?? 0) > 0 ||
			sentIntervalPairs(patch.settings),
		familyHasReadings(patch) ? detectIntervals(deps, typeOf) : null
	)
	// A re-shape scaffolds fresh encodings, as the quick-start bar does (a
	// stored derived pick goes with them); one this edit names is kept.
	const reshaped = !!pick && typeof patch.variation === "string"
	const problemsBefore = out.problems.length
	const visual =
		pick && reshaped
			? withIntervalEndsPicks(reshape(common, pick, patch, deps, typeOf, out), endsPicks, theme)
			: common
	if (patch.name !== undefined) visual.name = patch.name.trim() || stored.name
	const edits = isObj(patch.encodings) ? patch.encodings : {}
	const picked = withSpecPickEffects(
		withSettings(visual, patch.settings, out, deps),
		{
			theme,
			typeOf,
			mapsColorOrSeries: typeof edits.hue === "string" || typeof edits.connection === "string",
			previousColor: { hueField: draft.encodings.hue?.field ?? null, configs: draft.channelConfigs },
			settings: patch.settings,
		},
		out.warnings
	)
	checkFlowTarget(picked, pick, deps, out)
	if (reshaped && out.problems.length === problemsBefore) checkReadingDrawAs(picked, pick, out)
	noteInertInterval(picked, patch, typeOf, out)
	noteLapsedIntervalEnds(picked, [...endsPicks, ...intervalEndsPartPicks(patch.settings)], typeOf, out)
	noteLapsedIntervals(picked, intervalsPartPicks(patch.settings), typeOf, out)
	return { visual: intake(picked), ...out }
}
