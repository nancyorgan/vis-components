import type { ChannelConfigs } from "../channelConfig"
import { CHANNELS } from "../channels"
import type { EncodingChannel } from "../channelNames"
import { legendKeyName } from "../legend/entryNames"
import type { TemplateBody } from "./buildTemplateBody"

/** The words "Update template" prints for a changed setting. Stored keys
 * never show: a channel reads as the encoding shelf names it
 * (`CHANNELS[ch].label`), a legend as the Legend panel names it
 * (`LEGEND_FRIENDLY_NAME`), a setting as its sidebar control is labelled
 * (the tables below, copied from the panels), and anything without a
 * control of its own as its key split into plain words. Keys that are the
 * USER'S (a category value, a variable name, a facet panel) print as
 * they are. */

type RootKey = keyof TemplateBody | keyof ChannelConfigs

/** What a diff root is called in front of its settings, when its section
 * holds several roots. `null` = nothing: the root IS the section (Color's
 * `hue`, Data labels' two halves), so the section title already says it. */
const ROOT_NAMES: Partial<Record<RootKey, string | null>> = {
	encodings: null,
	fieldTypeOverrides: "Variable types",
	interval: "Interval",
	text: "Text",
	dataLabelsEncodings: null,
	dataLabelsConfig: null,
	themeId: "Theme",
	labelsConfig: "Titles",
	legendConfig: "Legend",
	tooltipConfig: "Tooltips and hover",
	mapConfig: "Maps",
	annotationsConfig: "Annotations",
	captionConfig: "Caption",
	dataTableConfig: "Data table",
	accessibilityConfig: "Accessibility",
	hue: null,
	outlineHue: "Outline color",
	hueQuantStash: "Color for a number variable",
	hueCategoricalStash: "Color for a category variable",
	hexbin: "Bins",
	defaultFill: "Color",
	fillColorRules: "Color rules",
	colorSlots: "Color of",
	opacitySlots: "Opacity of",
	saturationSlots: "Saturation of",
	brightnessSlots: "Brightness of",
	defaultOpacity: "Opacity",
	defaultSaturation: "Saturation",
	defaultBrightness: "Brightness",
	defaultShape: "Default shape",
	defaultPattern: "Default pattern",
	defaultPatternInk: "Pattern color",
	patternInkColor: "Pattern color",
	defaultRadius: "Size",
	defaultAngle: "Angle",
	defaultLength: "Length",
	categoricalPaletteId: "Palette",
	categoricalPalette: "Palette",
	categoricalPalettePatternInks: "Palette pattern colors",
	ordinalPaletteId: "Ordinal palette",
	ordinalPalette: "Ordinal palette",
	ordinalPalettePatternInks: "Ordinal palette pattern colors",
	outlineCategoricalPaletteId: "Outline palette",
	outlineCategoricalPalette: "Outline palette",
	outlineOrdinalPaletteId: "Outline ordinal palette",
	outlineOrdinalPalette: "Outline ordinal palette",
	defaultGradientId: "Gradient",
	defaultGradientColors: "Gradient",
	background: "Chart background",
	scrollMode: "Allow scrolling for tall/wide charts",
	drawOrder: "Draw order",
	axesBehindMarks: "Draw axes behind marks",
	aspectRatio: "Aspect ratio",
	canvasSize: "Canvas size",
	panelBorder: "Panel border",
}

/** Sidebar labels by stored key, wherever the key sits. */
const SETTING_NAMES: Record<string, string> = {
	field: "Variable",
	fields: "Variables",
	// Axes
	gridlines: "Gridlines",
	tickmarks: "Tick marks",
	spine: "Spine",
	spineAtZero: "Set spine at 0",
	tickCount: "Tick count",
	tickLabelFont: "Tick labels",
	tickLabelEvery: "Label every",
	labelEvery: "Label every",
	categoricalTickStride: "Tick every",
	breaks: "Tick breaks",
	side: "Axis side",
	mirror: "Mirrored axis",
	directionField: "Mirror direction variable",
	customFormat: "Custom text format",
	wrapTickLabels: "Wrap text",
	regression: "Regression",
	showCi: "Confidence interval",
	ciLevel: "Level %",
	perGroup: "Line per group",
	groupField: "Group by",
	distributionOverlay: "Distribution",
	showRug: "Show points (rug)",
	markMean: "Mark mean",
	histogram: "Bins",
	jitterAmount: "Jitter",
	jitterOverlappingOnly: "Only jitter overlapping points",
	// Angle, length, connection
	donutHoleRadius: "Hole radius",
	barGapPx: "Bar gap",
	smoothing: "Smooth line",
	fillPolygon: "Fill polygon",
	axisStem: "Connect points to axis",
	verticalLabels: "Make all tick labels vertical",
	// Facets
	cols: "Columns",
	rows: "Rows",
	gapX: "Horizontal gap",
	gapY: "Vertical gap",
	proportionalSizingByUnit: "Size panels by unit",
	overallXRange: "X axis range",
	overallYRange: "Y axis range",
	overallRRange: "R axis range",
	panelAxisOverrides: "Axis range per panel",
	gridPanelAxisOverrides: "Axis range per panel",
	rowAxisOverrides: "Y axis range per row",
	colAxisOverrides: "X axis range per column",
	panelRAxisOverrides: "R axis range per panel",
	rowRAxisOverrides: "R axis range per row",
	colRAxisOverrides: "R axis range per column",
	// Titles
	title: "Title",
	subtitle: "Subtitle",
	xAxisTitle: "X-axis title",
	yAxisTitle: "Y-axis title",
	facetTitle: "Facet titles",
	facetColTitle: "Facet titles (column)",
	facetRowTitle: "Facet titles (row)",
	facetPanelTitle: "Facet titles (panel)",
	legendTitles: "Legend titles",
	hiddenTitles: "Titles shown",
	fontOverrides: "Font",
	baseFont: "Font",
	titleOffsets: "Adjust position",
	titlePlacements: "Placement",
	titleAlignments: "Align",
	titleVerticalAlignments: "Vertical align",
	titleAngles: "Angle",
	titleWraps: "Wrap text",
	titlePrefix: "Prefix",
	yAxisTitleHorizontal: "Read y-axis title horizontally",
	facetTitleColorByValue: "Color by facet",
	// Legend
	hidden: "Legends shown",
	combineSameVariable: "Combine legends with same variables",
	order: "Legend order",
	separate: "Format legends separately",
	perLegend: "Format legends separately",
	columns: "Legend columns",
	columnGap: "Column gap",
	textFont: "Legend text",
	gradientLegendStyle: "Gradient legend style",
	gradientLegendStyles: "Gradient legend style",
	gradientBarBorderColor: "Border color",
	gradientBarBorderWidth: "Border thickness",
	gradientBarRadius: "Corner radius",
	gradientBarLabelAlign: "Align break labels",
	swatchOutlineWidth: "Outline thickness",
	swatchOutlineWidths: "Outline thickness",
	swatchOutlineColor: "Outline color",
	swatchOutlineColors: "Outline color",
	swatchShapes: "Swatch shape",
	swatchSizes: "Swatch size",
	swatchColors: "Swatch color",
	swatchGroups: "Swatch",
	// Data labels
	avoidOverlaps: "Avoid overlapping labels",
	composedLabels: "Compose labels",
	combineVariables: "Split into individual variables",
	leaderLines: "Show leader lines",
	labelPoints: "Which labels",
	labelPointsScope: "Of each",
	areaLabelPosition: "Layer position",
	textBackground: "Show text background",
	textBackgroundPadX: "Horizontal padding",
	textBackgroundPadY: "Vertical padding",
	textBackgroundRadius: "Corner radius",
	// Tooltips and hover
	hoverEnabled: "Show hover",
	visibleFields: "Fields shown",
	pointsOnly: "Show tooltips only at points",
	legendHighlight: "Hover over legend to highlight visual elements",
	hoverFade: "Fade other elements",
	hoverFadeAmount: "Fade amount",
	hoverOutline: "Outline hovered elements",
	hoverRecolor: "Recolor hovered elements",
	hoverHighlightColor: "Recolor color",
	useCustomHtml: "Use custom HTML template",
	// Data table
	striped: "Striped rows",
	showDownload: "Download link",
	firstColumnLikeOthers: "Format first column like other columns",
	columnAlign: "Column alignment",
	numberAlign: "Numbers and dates alignment",
	// Maps
	coordSystem: "Coordinate system",
	focusRegion: "Focus",
	keyType: "Region key",
	noDataFill: "No-data fill",
	noDataPattern: "No-data pattern",
	noDataPatternInk: "Pattern ink",
	showNoDataRegions: "Fill regions with no data",
	// Shared
	enabled: "Show",
	borderRadius: "Corner radius",
	cornerRadius: "Corner radius",
	borderWidth: "Border thickness",
	borderEnabled: "Border",
	showBorder: "Border",
}

/** Labels that depend on which root the key sits under: the same stored
 * key is a differently-worded control in two panels. */
const ROOT_SETTING_NAMES: Partial<Record<RootKey, Record<string, string>>> = {
	x: { min: "Scale range min", max: "Scale range max" },
	y: { min: "Scale range min", max: "Scale range max" },
	r: { min: "Scale range min", max: "Scale range max" },
	area: { minRadius: "Min", maxRadius: "Max", sizeBy: "Vary by" },
	connection: { fill: "Fill area under line" },
	canvasSize: { enabled: "Set canvas size" },
	aspectRatio: { enabled: "Fix aspect ratio" },
	panelBorder: { enabled: "Draw panel border", width: "Border thickness", color: "Line color" },
	captionConfig: { enabled: "Show caption" },
	tooltipConfig: { enabled: "Show tooltips" },
	dataTableConfig: { enabled: "Show a data table", columns: "Columns", hidden: "Hidden" },
	legendConfig: { enabled: "Show legend" },
	labelsConfig: { hidden: "Hidden" },
	accessibilityConfig: { description: "Description" },
}

/** Stored words the sidebar says differently, applied word by word to a
 * key that has no label of its own ("thicknessField" → "Thickness
 * variable"). */
const WORDS: Record<string, string> = {
	hue: "color",
	field: "variable",
	fields: "variables",
	stroke: "outline",
	col: "column",
	cols: "columns",
	ci: "confidence interval",
	chars: "characters",
	bg: "background",
	pad: "padding",
	geo: "map",
	dasharray: "dash pattern",
	dir: "direction",
	h: "horizontal",
	v: "vertical",
	px: "",
	id: "",
	x: "X",
	y: "Y",
	r: "R",
	html: "HTML",
	css: "CSS",
	svg: "SVG",
}

/** Maps whose KEYS are the user's own words (category values, variable
 * names, label ids, facet panels) beyond the per-value maps the diff
 * already knows: the key prints verbatim. The number is how many levels
 * of user keys sit below (a grid panel is row, then column). */
const USER_KEYED: Record<string, number> = {
	// Keyed by which title, not by a user word.
	fontOverrides: 0,
	fieldTypeOverrides: 1,
	fieldLevelOrders: 1,
	fieldLevelOrderSpecs: 1,
	pieces: 2,
	pieceSplits: 1,
	panelOrder: 1,
	panelAxisOverrides: 1,
	panelRAxisOverrides: 1,
	rowAxisOverrides: 1,
	rowRAxisOverrides: 1,
	colAxisOverrides: 1,
	colRAxisOverrides: 1,
	gridPanelAxisOverrides: 2,
	columnAlign: 1,
	facetTitleColors: 1,
	dashAlternateColors: 1,
	dashPatterns: 1,
	lineColors: 1,
	outlineWidthByValue: 1,
}

/** How many levels of user keys sit under `key` (0 = none). `perValue` is
 * the diff's own list of per-category maps. The data-label `field*` maps
 * key on a variable or a composed label. */
export const userKeyDepth = (key: string, perValue: ReadonlySet<string>): number =>
	USER_KEYED[key] ??
	(perValue.has(key) ||
	/^field[A-Z]/.test(key) ||
	/(Overrides|ByValue|Rotations|Scales|InkColors)$/i.test(key)
		? 1
		: 0)

const sentence = (s: string): string => (s === "" ? s : s[0].toUpperCase() + s.slice(1))

/** A key with no sidebar label, as plain words: camelCase split, stored
 * jargon swapped for the sidebar's word, sentence case. */
export const readableKey = (key: string): string => {
	const words = key
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
		.split(/[\s_:]+/)
		.filter((w) => w !== "")
		.map((w) => WORDS[w.toLowerCase()] ?? w.toLowerCase())
		.filter((w) => w !== "")
	// A key that is ONLY a dropped word ("id") still needs a name.
	return sentence(words.join(" ")) || key.toUpperCase()
}

const LEGEND_KEY = /^legend:(.+)$/

/** A swatch's elements (`legendConfig.swatchGroups[legend][element]`). */
const SWATCH_ELEMENTS: ReadonlySet<string> = new Set(["patch", "line", "point", "label"])
const SWATCH_ROW_NAMES: Partial<Record<string, string>> = {
	shape: "Swatch shape",
	size: "Swatch size",
	color: "Swatch color",
	outlineWidth: "Outline thickness",
	outlineColor: "Outline color",
	length: "Line length",
}

/** One stored key as the sidebar says it. */
export const settingName = (key: string, root: string, parent: string | undefined): string => {
	if (/^\d+$/.test(key)) return `#${Number(key) + 1}`
	const legend = LEGEND_KEY.exec(key)
	if (legend) {
		const name = legendKeyName(legend[1] ?? "")
		return `${name} legend`
	}
	// The channel rows of the Encodings shelf and the Data labels panel.
	if (parent === "encodings" || parent === "dataLabelsEncodings") {
		if (key === "value") return "Value"
		if (key === "geography") return "Geography"
		if (key === "size") return "Size"
		const ch = CHANNELS[key as EncodingChannel]
		if (ch) return ch.label
	}
	// Per-legend maps ("Legends shown › Color").
	// A legend's own settings ("Format legends separately › Color"): the
	// key is always a legend's.
	if (parent === "perLegend" || parent === "swatchGroups") return legendKeyName(key)
	// A swatch element's own settings, as its Swatch rows name them.
	if (root === "legendConfig" && parent !== undefined && SWATCH_ELEMENTS.has(parent)) {
		const row = SWATCH_ROW_NAMES[key]
		if (row) return row
	}
	if (parent === "hidden" || parent === "channels" || parent?.startsWith("swatch")) {
		const name = legendKeyName(key)
		if (name !== key) return name
	}
	return (
		ROOT_SETTING_NAMES[root as RootKey]?.[key] ??
		SETTING_NAMES[key] ??
		(key === "hue" || key === "outlineHue" || key === "area"
			? CHANNELS[key].label
			: readableKey(key))
	)
}

/** A diff root's name in front of its settings; `null` = say nothing. */
export const rootName = (root: string): string | null => {
	if (root in ROOT_NAMES) return ROOT_NAMES[root as RootKey] ?? null
	const ch = CHANNELS[root as EncodingChannel]
	return ch ? ch.label : readableKey(root.replace(/Config$/, ""))
}

/** A root named on its own: its name, or (for one a section leaves
 * unnamed) the channel's or the key's plain words. */
export const wholeRootName = (root: string): string =>
	rootName(root) ??
	CHANNELS[root as EncodingChannel]?.label ??
	readableKey(root.replace(/Config$/, ""))
