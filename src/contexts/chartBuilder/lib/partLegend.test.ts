import { describe, expect, it } from "vitest"

import { AreasXMode } from "./chartModes/areasX"
import { BarsXMode } from "./chartModes/barsX"
import { ComboXMode } from "./chartModes/comboX"
import { ScatterMode } from "./chartModes/scatter"
import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_DATA_LABELS_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type ColorSlotConfig,
	type DataLabelsConfig,
	type HueConfig,
} from "./channelConfig"
import type { ChartModeDef } from "./chartModes/types"
import { withColorSlotDefaults } from "./colorSlotDefaults"
import { DEFAULT_LABELS_CONFIG, DEFAULT_LEGEND_CONFIG, type LegendConfig } from "./labelsConfig"
import { planLegendSections, type SectionInfo } from "./legendSections"
import { linkColorConfigs } from "./linkedHueColors"
import { lineSlotFollowingHue } from "./lineFollowsColor"
import {
	areaLineColorAt,
	partColorSlotKey,
	partColorSource,
	partLegendLabel,
	partLineWidth,
	partMemberVaries,
	partSectionNeutralPaints,
	partSectionPaintsNeutral,
	partSlotFields,
} from "./partLegend"
import { CATEGORICAL_HUE_PALETTE } from "./scales"
import { LIGHT_THEME_BASE } from "./systemThemes"
import {
	emptyDataLabelsEncodings,
	emptyEncodings,
	type DataLabelsEncodings,
	type DatasetView,
	type Encodings,
	type Field,
} from "./types"

/** "Encodings get legends": a part's color / opacity / saturation /
 *  brightness "Vary by" draws a section — never on an untouched chart,
 *  folded where it shows exactly what another section shows, drawn through
 *  Color's swatches where the part is drawn through the mark, a section of
 *  its own otherwise; the data labels' text color likewise. */

const theme = LIGHT_THEME_BASE
const FIELDS: Field[] = [
	{ name: "month", inferredType: "quantitative" },
	{ name: "value", inferredType: "quantitative" },
	{ name: "score", inferredType: "quantitative" },
	{ name: "region", inferredType: "categorical" },
	{ name: "priority", inferredType: "categorical" },
]
const ROWS = [
	{ month: "1", value: "5", score: "10", region: "North", priority: "High" },
	{ month: "2", value: "6", score: "20", region: "North", priority: "High" },
	{ month: "1", value: "4", score: "30", region: "South", priority: "Low" },
	{ month: "2", value: "7", score: "40", region: "South", priority: "Low" },
]
const view: DatasetView = {
	id: "ds",
	name: "d",
	filename: "d.csv",
	fields: FIELDS,
	rows: ROWS,
	createdAt: 0,
	versionId: "v",
	versionIndex: 1,
	totalVersions: 1,
	isLatest: true,
	versionCreatedAt: 0,
}
const typeOf = (n: string) => FIELDS.find((f) => f.name === n)?.inferredType

const enc = (map: Partial<Record<keyof Encodings, string>>): Encodings => {
	const e = emptyEncodings()
	for (const [ch, field] of Object.entries(map)) e[ch as keyof Encodings] = { field: field ?? null }
	return e
}

type Chart = {
	encodings: Encodings
	stored: ChannelConfigs
	modeDef: ChartModeDef
	dataLabels?: { cfg: DataLabelsConfig; encodings: DataLabelsEncodings }
}

const OTHER_PALETTE = ["#111111", "#222222", "#333333", "#444444"]

const GRADIENT: HueConfig = {
	kind: "quantitative",
	palette: "viridis",
	lowColor: "#000000",
	lowValue: null,
	midColor: null,
	midValue: null,
	highColor: "#ffffff",
	highValue: null,
	stackMode: "stack",
}

const baseConfigs = (over: Partial<ChannelConfigs> = {}): ChannelConfigs => ({
	...EMPTY_CHANNEL_CONFIGS,
	categoricalPalette: [...CATEGORICAL_HUE_PALETTE],
	hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
	...over,
})

/** A line chart: month × value, one line per region, Color as given. Color
 *  on a line chart stores the Line following it (`lineSlotFollowingHue`),
 *  as the shelf does. */
const lineChart = (opts: { hue?: string; configs?: Partial<ChannelConfigs> } = {}): Chart => {
	const encodings = enc({ x: "month", y: "value", connection: "region", ...(opts.hue ? { hue: opts.hue } : {}) })
	let stored = baseConfigs()
	if (opts.hue) {
		const hueType = typeOf(opts.hue) ?? "categorical"
		// A number on Color seeds a gradient, as the shelf does.
		if (hueType === "quantitative") stored = { ...stored, hue: GRADIENT }
		stored = { ...stored, colorSlots: { line: lineSlotFollowingHue(opts.hue, hueType, stored, theme) } }
	}
	stored = {
		...stored,
		...opts.configs,
		colorSlots: { ...stored.colorSlots, ...opts.configs?.colorSlots },
	}
	return { encodings, stored, modeDef: ScatterMode }
}

/** What the Legend plans: render configs as the editor derives them. */
const plan = (c: Chart, legend: Partial<LegendConfig> = {}, titles: Record<string, string> = {}): SectionInfo[] => {
	const hueField = c.encodings.hue?.field ?? null
	const hueType = hueField ? (typeOf(hueField) ?? null) : null
	const withDefaults = withColorSlotDefaults(c.stored, c.encodings, hueType, theme)
	const render = hueType ? linkColorConfigs(withDefaults, c.encodings, hueType) : withDefaults
	return (
		planLegendSections({
			encodings: c.encodings,
			configs: render,
			storedConfigs: c.stored,
			dataset: view,
			overrides: {},
			labels: { ...DEFAULT_LABELS_CONFIG, legendTitles: titles },
			legendCfg: { ...DEFAULT_LEGEND_CONFIG, hidden: {}, channels: {}, ...legend },
			modeDef: c.modeDef,
			insideExtras: { top: 0, right: 0, bottom: 0, left: 0 },
			...(c.dataLabels ? { dataLabels: c.dataLabels } : {}),
		})?.sections ?? []
	)
}

const describeSection = (s: SectionInfo) =>
	s.kind === "part"
		? `part:${s.field}[${s.members.map((m) => `${m.part}.${m.kind}`).join(",")}]${s.thickness ? "+width" : ""}`
		: s.kind === "combined"
			? `combined:${s.field}${s.parts ? `+${s.parts.map((m) => `${m.part}.${m.kind}`).join(",")}` : ""}${s.thickness ? "+width" : ""}`
			: `${s.kind}:${s.field}`

const slot = (field: string, over: Partial<ColorSlotConfig> = {}): ColorSlotConfig => ({
	field,
	singleColor: "#000000",
	hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
	palette: [...CATEGORICAL_HUE_PALETTE],
	...over,
})



describe("untouched charts gain no legend", () => {
	it("a line chart colored by region: the Line follows Color (stored, same palette) and folds", () => {
		expect(plan(lineChart({ hue: "region" })).map(describeSection)).toEqual(["combined:region"])
	})

	it("a line chart colored by a number: the Line's gradient is Color's and folds", () => {
		expect(plan(lineChart({ hue: "score" })).map(describeSection)).toEqual(["combined:score"])
	})

	it("nothing varied: no section at all", () => {
		expect(plan(lineChart())).toEqual([])
	})

	it("a violin following the category's Color (the render default) adds nothing", () => {
		const c: Chart = {
			encodings: enc({ x: "region", y: "value", hue: "region" }),
			stored: baseConfigs({
				y: { distributionOverlay: { showDensityViolin: true, showBoxPlot: false } } as never,
			}),
			modeDef: ScatterMode,
		}
		expect(plan(c).map(describeSection)).toEqual(["combined:region"])
	})
})

describe("the Line's color", () => {
	it("by a variable Color doesn't show: a section of its own, after Color's", () => {
		const c = lineChart({ hue: "region", configs: { colorSlots: { line: slot("priority") } } })
		const sections = plan(c)
		expect(sections.map(describeSection)).toEqual(["combined:region", "part:priority[line.color]"])
		expect(sections[1]).toMatchObject({ kind: "part", legendKey: "color:line", highlightField: "priority" })
	})

	it("with no Color at all: a section of its own", () => {
		const c = lineChart({ configs: { colorSlots: { line: slot("priority") } } })
		expect(plan(c).map(describeSection)).toEqual(["part:priority[line.color]"])
	})

	it("on Color's variable with other colors: drawn through Color's swatches", () => {
		const c = lineChart({ hue: "region", configs: { colorSlots: { line: slot("region", { palette: OTHER_PALETTE }) } } })
		expect(plan(c).map(describeSection)).toEqual(["combined:region+line.color"])
	})

	it("combine off: no fold, no compose — a section of its own", () => {
		const c = lineChart({ hue: "region", configs: { colorSlots: { line: slot("region", { palette: OTHER_PALETTE }) } } })
		expect(plan(c, { combineSameVariable: false }).map(describeSection)).toEqual([
			"combined:region",
			"part:region[line.color]",
		])
		// …but the Line following Color is the untouched default: nothing,
		// combined or not, Color's legend shown or not.
		expect(plan(lineChart({ hue: "region" }), { combineSameVariable: false }).map(describeSection)).toEqual([
			"combined:region",
		])
		expect(plan(lineChart({ hue: "region" }), { hidden: { hue: true } })).toEqual([])
	})

	it("a title of its own keeps it apart from Color's", () => {
		const c = lineChart({ hue: "region", configs: { colorSlots: { line: slot("region", { palette: OTHER_PALETTE }) } } })
		expect(plan(c, {}, { "color:line": "Lines" }).map(describeSection)).toEqual([
			"combined:region",
			"part:region[line.color]",
		])
	})

	it("every level picked alike: it shows nothing, so adds nothing", () => {
		const c = lineChart({ configs: { colorSlots: { line: slot("priority", { palette: ["#123456"] }) } } })
		expect(plan(c)).toEqual([])
	})

	it("by a number: a gradient section on its breaks", () => {
		const c = lineChart({ hue: "region", configs: { colorSlots: { line: slot("score", { hue: GRADIENT }) } } })
		const sections = plan(c)
		expect(sections.map(describeSection)).toEqual(["combined:region", "part:score[line.color]"])
		expect(sections[1]?.type).toBe("quantitative")
	})

	it("Legends shown off: the section goes", () => {
		const c = lineChart({ hue: "region", configs: { colorSlots: { line: slot("priority") } } })
		expect(plan(c, { hidden: { "color:line": true } }).map(describeSection)).toEqual(["combined:region"])
	})

	it("its thickness on the same variable joins the section", () => {
		const c = lineChart({
			configs: {
				colorSlots: { line: slot("priority") },
				connection: { thicknessField: "priority", thicknessByValue: { High: 1, Low: 6 } } as never,
			},
		})
		expect(plan(c).map(describeSection)).toEqual(["part:priority[line.color]+width"])
	})
})

describe("a combo's points on the line", () => {
	/** Bars by region (Length), a line per priority (Connection) over them. */
	const combo = (colorSlots: ChannelConfigs["colorSlots"], hue?: string): Chart => ({
		encodings: enc({ x: "month", y: "value", length: "score", connection: "priority", ...(hue ? { hue } : {}) }),
		stored: baseConfigs({ colorSlots }),
		modeDef: ComboXMode,
	})

	it("Point fill on Auto takes the line's color: the point joins the Line's section", () => {
		const sections = plan(combo({ line: slot("priority") }, "region"))
		expect(sections.map(describeSection)).toEqual(["combined:region", "part:priority[line.color,pointFill.color]"])
		expect(sections[1]).toMatchObject({ legendKey: "color:line", legendKeys: ["color:line", "color:comboPointFill"] })
	})

	it("the Auto point reads its color from the Line's slot", () => {
		const configs = baseConfigs({ colorSlots: { line: slot("priority") } })
		const args = { configs, encodings: enc({ hue: "region" }) }
		expect(partColorSlotKey("comboPointFill", configs)).toBe("line")
		expect(partColorSource("comboPointFill", { ...args, field: "priority" })).toBe("slot")
		expect(partColorSource("comboPointFill", { ...args, field: "region" })).toBe("neutral")
	})

	it("Point fill picked to vary by the Line's variable: the same one section", () => {
		const sections = plan(combo({ line: slot("priority"), comboPointFill: slot("priority", { palette: OTHER_PALETTE }) }))
		expect(sections.map(describeSection)).toEqual(["part:priority[line.color,pointFill.color]"])
	})

	it("Point fill one color of its own: it follows nothing, the Line's section stays a line", () => {
		const own: ColorSlotConfig = { ...slot("priority"), field: null }
		const sections = plan(combo({ line: slot("priority"), comboPointFill: own }))
		expect(sections.map(describeSection)).toEqual(["part:priority[line.color]"])
	})

	it("Point fill's legend turned off: the Line's section stays a line", () => {
		const sections = plan(combo({ line: slot("priority") }), { hidden: { "color:comboPointFill": true } })
		expect(sections.map(describeSection)).toEqual(["part:priority[line.color]"])
	})

	it("a line of one color: nothing to decode, no section", () => {
		expect(plan(combo(undefined)).map(describeSection)).toEqual([])
	})

	/** The same combo with Shape on the Connection variable. */
	const shaped = (colorSlots: ChannelConfigs["colorSlots"], hue?: string): Chart => {
		const c = combo(colorSlots, hue)
		return { ...c, encodings: { ...c.encodings, shape: { field: "priority" } } }
	}

	it("Shape on the Line's variable: ONE Shape section, the line and its points drawn through the glyphs", () => {
		const sections = plan(shaped({ line: slot("priority") }))
		expect(sections.map(describeSection)).toEqual(["combined:priority+line.color,pointFill.color"])
		expect(sections[0]).toMatchObject({ kind: "combined", channels: ["shape"], field: "priority" })
	})

	it("Shape there with Color on another variable: still one Shape section after Color's", () => {
		const sections = plan(shaped({ line: slot("priority") }, "region"))
		expect(sections.map(describeSection)).toEqual([
			"combined:region",
			"combined:priority+line.color,pointFill.color",
		])
	})

	it("Shape there but the line one color: the Shape section stays as it was", () => {
		const sections = plan(shaped(undefined))
		expect(sections).toHaveLength(1)
		expect(sections[0]).toMatchObject({ kind: "single", channel: "shape" })
	})

	it("Combine off: nothing combines — the Shape, the Line and the points each a section", () => {
		const sections = plan(shaped({ line: slot("priority") }), { combineSameVariable: false })
		expect(sections.map(describeSection)).toEqual([
			"single:priority",
			"part:priority[line.color]",
			"part:priority[pointFill.color]",
		])
	})

	it("a title of its own keeps the line's section apart from the Shape section", () => {
		const sections = plan(shaped({ line: slot("priority") }), {}, { "color:line": "Line", "color:comboPointFill": "Line" })
		expect(sections.map(describeSection)).toEqual(["single:priority", "part:priority[line.color,pointFill.color]"])
	})
})

describe("an area chart's Line", () => {
	/** Layers by region (Color), points on (Connection). */
	const area = (configs: Partial<ChannelConfigs> = {}, points = true): Chart => ({
		encodings: enc({ x: "month", length: "value", hue: "region", ...(points ? { connection: "region" } : {}) }),
		stored: baseConfigs(configs),
		modeDef: AreasXMode,
	})
	const linePalette = { linePaletteId: "other", linePalette: OTHER_PALETTE } as never

	it("untouched: each edge is its layer's color, so Color's legend says it all", () => {
		expect(plan(area()).map(describeSection)).toEqual(["combined:region"])
	})

	/** What a layer legend draws besides its patch (`CombinedSection.layer`). */
	const layerOf = (s: SectionInfo | undefined) => (s?.kind === "combined" ? s.layer : undefined)

	it("a line palette of its own: the Line borders the area's swatch, its points sit on it — one legend", () => {
		const sections = plan(area({ connection: linePalette }))
		expect(sections.map(describeSection)).toEqual(["combined:region"])
		expect(layerOf(sections[0])).toMatchObject({ points: true, decoded: ["line", "areaPointFill"], muted: [] })
	})

	it("one level's line recolored counts too", () => {
		const sections = plan(area({ connection: { lineColors: { North: "#123456" } } as never }, false))
		expect(sections.map(describeSection)).toEqual(["combined:region"])
		expect(layerOf(sections[0])).toMatchObject({ points: false, decoded: ["line"] })
	})

	it("Point fill varied by the same variable: the point on the area's swatch", () => {
		const sections = plan(
			area({ connection: linePalette, colorSlots: { areaPointFill: slot("region", { palette: ["#aa0000", "#00aa00"] }) } })
		)
		expect(sections.map(describeSection)).toEqual(["combined:region"])
		expect(layerOf(sections[0])?.decoded).toEqual(["line", "areaPointFill"])
	})

	it("Legends shown off for the Line: its edge draws the layer's color, the points keep theirs", () => {
		const sections = plan(area({ connection: linePalette }), { hidden: { "color:line": true } })
		expect(sections.map(describeSection)).toEqual(["combined:region"])
		expect(layerOf(sections[0])).toMatchObject({ decoded: ["areaPointFill"], muted: ["line"] })
	})

	it("a Line item kept from a line chart still colors the edges, so the legend reads it", () => {
		// Its own palette, not Color's: the lines differ from the areas.
		const sections = plan(area({ colorSlots: { line: slot("region", { palette: OTHER_PALETTE }) } }))
		expect(sections.map(describeSection)).toEqual(["combined:region"])
		expect(layerOf(sections[0])?.decoded).toEqual(["line", "areaPointFill"])
	})

	it("Area fill, Line, Point fill and Point outline all by one variable: each decoded once", () => {
		// The chart in the report: pale areas, their own lines, points in a
		// third palette ringed in a fourth.
		const c = area({
			colorSlots: {
				line: slot("region", { palette: OTHER_PALETTE }),
				areaPointFill: slot("region", { palette: ["#aa0000", "#00aa00"] }),
			},
			outlineHue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { North: "#000011", South: "#000022" } },
		})
		c.encodings = { ...c.encodings, outlineHue: { field: "region" } }
		const sections = plan(c)
		// One legend: the Line its swatch's edge, the ring on the point —
		// never around the area.
		expect(sections.map(describeSection)).toEqual(["combined:region"])
		const color = sections[0]
		expect(color?.kind === "combined" && color.channels).toEqual(["hue"])
		expect(layerOf(color)?.decoded).toEqual(["line", "areaPointFill", "areaPointOutline"])
	})

	it("Size sizes the points, never the areas: each level's point at its size", () => {
		const c = area({ colorSlots: { areaPointFill: slot("region", { palette: ["#aa0000", "#00aa00"] }) } })
		c.encodings = { ...c.encodings, area: { field: "region" } }
		const sections = plan(c)
		expect(sections.map(describeSection)).toEqual(["combined:region"])
		const color = sections[0]
		expect(color?.kind === "combined" && color.channels).toEqual(["hue"])
		expect(layerOf(color)).toMatchObject({ size: true, shape: false, decoded: ["areaPointFill"] })
	})

	it("Size with no points' fill of its own: still the point on the area's swatch, never the area", () => {
		const c = area()
		c.encodings = { ...c.encodings, area: { field: "region" } }
		const sections = plan(c)
		expect(sections.map(describeSection)).toEqual(["combined:region"])
		expect(layerOf(sections[0])).toMatchObject({ size: true, decoded: [] })
	})

	it("Shape shapes the points, never the areas: each level's point in its glyph", () => {
		const c = area({ colorSlots: { areaPointFill: slot("region", { palette: ["#aa0000", "#00aa00"] }) } })
		c.encodings = { ...c.encodings, shape: { field: "region" }, area: { field: "region" } }
		const sections = plan(c)
		expect(sections.map(describeSection)).toEqual(["combined:region"])
		const color = sections[0]
		expect(color?.kind === "combined" && color.channels).toEqual(["hue"])
		expect(layerOf(color)).toMatchObject({ shape: true, size: true, decoded: ["areaPointFill"] })
	})

	it("Shape and Size combine off: a legend of their own, apart from the areas", () => {
		const c = area()
		c.encodings = { ...c.encodings, shape: { field: "region" }, area: { field: "region" } }
		const sections = plan(c, { combineSameVariable: false })
		expect(sections.map(describeSection)).toEqual(["combined:region", "single:region", "single:region"])
		const [color] = sections
		expect(color?.kind === "combined" && color.channels).toEqual(["hue"])
		expect(layerOf(color)).toBeUndefined()
	})

	it("the line's thickness by Color's variable: drawn in the areas' swatches", () => {
		const c = area({ connection: { thicknessField: "region", thicknessByValue: { North: 1, South: 5 } } as never })
		expect(plan(c).map(describeSection)).toEqual(["combined:region+width"])
	})

	it("the Outline color with no points to ring: no legend", () => {
		const c = area({ outlineHue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { North: "#000011" } } }, false)
		c.encodings = { ...c.encodings, outlineHue: { field: "region" } }
		expect(plan(c).map(describeSection)).toEqual(["combined:region"])
	})

	it("the line's color: the level's pick, the palette at its place, the one line color, the layer's", () => {
		const order = ["North", "South"]
		const at = (connection: object, value: string) =>
			areaLineColorAt({ configs: baseConfigs({ connection: connection as never }), order, value, fallback: "#fill" })
		expect(at({ linePalette: OTHER_PALETTE, lineColors: { South: "#123456" } }, "South")).toBe("#123456")
		expect(at({ linePalette: OTHER_PALETTE }, "South")).toBe("#222222")
		expect(at({ strokeColor: "#abcdef" }, "South")).toBe("#abcdef")
		expect(at({}, "South")).toBe("#fill")
	})

	it("the swatch reads the line's color on Color's variable, neutral on another", () => {
		const configs = baseConfigs({ connection: linePalette })
		const args = { configs, encodings: enc({ hue: "region" }), areaLine: true }
		expect(partColorSource("line", { ...args, field: "region" })).toBe("areaLine")
		expect(partColorSource("line", { ...args, field: "priority" })).toBe("neutral")
		// Its points on Auto take the line's color.
		expect(partColorSlotKey("areaPointFill", configs)).toBe("line")
		expect(partColorSource("areaPointFill", { ...args, field: "region" })).toBe("areaLine")
	})
})

describe("the Line's opacity and shading", () => {
	it("opacity by a variable: a section; on Color's variable it composes", () => {
		const own = lineChart({ hue: "region", configs: { opacitySlots: { line: { field: "priority", level: 1 } } } })
		expect(plan(own).map(describeSection)).toEqual(["combined:region", "part:priority[line.opacity]"])
		const through = lineChart({ hue: "region", configs: { opacitySlots: { line: { field: "region", level: 1 } } } })
		expect(plan(through).map(describeSection)).toEqual(["combined:region+line.opacity"])
	})

	it("saturation and brightness by one variable are one section", () => {
		const c = lineChart({
			configs: {
				saturationSlots: { line: { field: "priority", level: null } },
				brightnessSlots: { line: { field: "priority", level: null } },
			},
		})
		expect(plan(c).map(describeSection)).toEqual(["part:priority[line.saturation,line.brightness]"])
	})
})

describe("the marks' Outline", () => {
	it("a scatter's point outline opacity by a variable: a Point outline section", () => {
		const c: Chart = {
			encodings: enc({ x: "month", y: "value", hue: "region" }),
			stored: baseConfigs({ opacitySlots: { border: { field: "priority", level: 1 } } }),
			modeDef: ScatterMode,
		}
		const sections = plan(c)
		expect(sections.map(describeSection)).toEqual(["combined:region", "part:priority[pointOutline.opacity]"])
		expect(sections[1]).toMatchObject({ legendKey: "opacity:border" })
	})

	it("on Color's variable: drawn around Color's swatches", () => {
		const c: Chart = {
			encodings: enc({ x: "month", y: "value", hue: "region" }),
			stored: baseConfigs({ brightnessSlots: { outline: { field: "region", level: null } } }),
			modeDef: ScatterMode,
		}
		expect(plan(c).map(describeSection)).toEqual(["combined:region+pointOutline.brightness"])
	})

	it("a bar chart's outline is the Bar outline part", () => {
		const c: Chart = {
			encodings: enc({ x: "region", length: "value" }),
			stored: baseConfigs({ saturationSlots: { outline: { field: "priority", level: null } } }),
			modeDef: BarsXMode,
		}
		const sections = plan(c)
		expect(sections.map(describeSection)).toEqual(["part:priority[markOutline.saturation]"])
	})
})

describe("overlays", () => {
	const violin = (over: Partial<ChannelConfigs>): Chart => ({
		encodings: enc({ x: "region", y: "value", hue: "region" }),
		stored: baseConfigs({
			y: { distributionOverlay: { showDensityViolin: true, showBoxPlot: false } } as never,
			...over,
		}),
		modeDef: ScatterMode,
	})

	it("a violin / box fill by another variable: its own section", () => {
		expect(plan(violin({ colorSlots: { violinFill: slot("priority") } })).map(describeSection)).toEqual([
			"combined:region",
			"part:priority[violinFill.color]",
		])
	})

	it("on Color's variable with other colors: a body can't be drawn through a point — its own section, after Color's", () => {
		expect(
			plan(violin({ colorSlots: { violinFill: slot("region", { palette: OTHER_PALETTE }) } })).map(describeSection)
		).toEqual(["combined:region", "part:region[violinFill.color]"])
	})

	it("fill and outline on one variable are one section", () => {
		expect(
			plan(
				violin({ colorSlots: { violinFill: slot("priority"), violinStroke: slot("priority", { palette: OTHER_PALETTE }) } })
			).map(describeSection)
		).toEqual(["combined:region", "part:priority[violinFill.color,violinOutline.color]"])
	})

	it("Combine off: each part on the variable is a section of its own; two distinct titles split it too", () => {
		const c = violin({ colorSlots: { violinFill: slot("priority"), violinStroke: slot("priority", { palette: OTHER_PALETTE }) } })
		expect(plan(c, { combineSameVariable: false }).map(describeSection)).toEqual([
			"combined:region",
			"part:priority[violinFill.color]",
			"part:priority[violinOutline.color]",
		])
		expect(plan(c, {}, { "color:violinFill": "Bodies", "color:violinStroke": "Edges" }).map(describeSection)).toEqual([
			"combined:region",
			"part:priority[violinFill.color]",
			"part:priority[violinOutline.color]",
		])
		// One title: one section, titled by it.
		const one = plan(c, {}, { "color:violinStroke": "Edges" })
		expect(one.map(describeSection)).toEqual(["combined:region", "part:priority[violinFill.color,violinOutline.color]"])
		expect(one[1]).toMatchObject({ legendKey: "color:violinFill", titleKey: "color:violinStroke" })
	})

	it("the body's own pattern by a variable: a section once a level has a pick", () => {
		const pattern = (over: Record<string, unknown>) => ({ pattern: { overrides: {}, inkColors: {}, ...over } as never })
		expect(plan(violin(pattern({ violinField: "priority" }))).map(describeSection)).toEqual(["combined:region"])
		expect(
			plan(violin(pattern({ violinField: "priority", violinOverrides: { High: 2 } }))).map(describeSection)
		).toEqual(["combined:region", "part:priority[violinFill.pattern]"])
		// None: one pattern (or none) for every body.
		expect(plan(violin(pattern({ violinField: null, violinOverrides: { High: 2 } }))).map(describeSection)).toEqual([
			"combined:region",
		])
	})

	it("a regression line per group colored by its group variable", () => {
		const c: Chart = {
			encodings: enc({ x: "month", y: "value" }),
			stored: baseConfigs({
				x: { regression: { enabled: true, perGroup: true, groupField: "priority" } } as never,
				colorSlots: { regressionStroke: slot("priority") },
			}),
			modeDef: ScatterMode,
		}
		expect(plan(c).map(describeSection)).toEqual(["part:priority[regressionLine.color]"])
	})
})

describe("the data labels' color", () => {
	const labelled = (dl: Partial<DataLabelsConfig>, hue: string | null): Chart => {
		const c = lineChart({ hue: "region" })
		const encodings: DataLabelsEncodings = {
			...emptyDataLabelsEncodings(),
			value: { field: "value" },
			hue: { field: hue },
		}
		return { ...c, dataLabels: { cfg: { ...DEFAULT_DATA_LABELS_CONFIG, ...dl }, encodings } }
	}

	it("following Color's variable on the inherited palette adds nothing", () => {
		expect(plan(labelled({}, "region")).map(describeSection)).toEqual(["combined:region"])
	})

	it("on Color's variable in another palette at Color's positions adds nothing", () => {
		expect(plan(labelled({ palette: OTHER_PALETTE, paletteId: "text" }, "region")).map(describeSection)).toEqual([
			"combined:region",
		])
	})

	it("by another variable: a text-color section", () => {
		const sections = plan(labelled({}, "priority"))
		expect(sections.map(describeSection)).toEqual(["combined:region", "part:priority[dataLabels.color]"])
		expect(sections[1]).toMatchObject({ legendKey: "label:color" })
	})

	it("one color for every label: nothing to decode", () => {
		expect(
			plan(labelled({ paletteId: "__single__", palette: [] }, "priority")).map(describeSection)
		).toEqual(["combined:region"])
	})

	it("no Value mapped: no labels draw, no section", () => {
		const c = labelled({}, "priority")
		const off = { ...c, dataLabels: { cfg: c.dataLabels!.cfg, encodings: { ...c.dataLabels!.encodings, value: { field: null } } } }
		expect(plan(off).map(describeSection)).toEqual(["combined:region"])
	})
})

describe("the neutral color", () => {
	const args = (configs: ChannelConfigs, field: string, hue?: string) => ({
		configs,
		encodings: enc({ x: "month", y: "value", ...(hue ? { hue } : {}) }),
		field,
	})
	it("a part's color says something only while one color, or on the section's variable", () => {
		expect(partColorSource("line", args(baseConfigs({ colorSlots: { line: slot("priority") } }), "priority"))).toBe("slot")
		expect(partColorSource("line", args(baseConfigs({ colorSlots: { line: slot("priority") } }), "region"))).toBe("neutral")
		expect(
			partColorSource("line", args(baseConfigs({ colorSlots: { line: { ...slot("priority"), field: null } } }), "region"))
		).toBe("single")
		// Untouched: the Line follows Color — on Color's variable only.
		expect(partColorSource("line", args(baseConfigs(), "region", "region"))).toBe("hue")
		expect(partColorSource("line", args(baseConfigs(), "priority", "region"))).toBe("neutral")
		expect(partColorSource("ownOutline", args(baseConfigs(), "priority"))).toBe("marksOutline")
		expect(partColorSource("dataLabels", args(baseConfigs(), "priority"))).toBe("slot")
	})
	it("a section paints neutral when one of its parts does, or a point sits on a Color-varied fill", () => {
		const neutral = (families: Parameters<typeof partSectionPaintsNeutral>[0]["families"], hue?: string) =>
			partSectionPaintsNeutral({ ...args(baseConfigs(), "priority", hue), families, glyphMarks: true })
		expect(neutral(["line"], "region")).toBe(true)
		expect(neutral(["line"])).toBe(false)
		expect(neutral(["areaPointOutline"], "region")).toBe(true)
		expect(neutral(["dataLabels"], "region")).toBe(false)
	})
	it("which neutral paint: a line or an outline is a STROKE, a point over a Color-varied fill a FILL", () => {
		const paints = (families: Parameters<typeof partSectionNeutralPaints>[0]["families"], hue?: string) =>
			partSectionNeutralPaints({ ...args(baseConfigs(), "priority", hue), families, glyphMarks: true })
		expect(paints(["line"], "region")).toEqual({ fill: false, stroke: true })
		expect(paints(["line"])).toEqual({ fill: false, stroke: false })
		// The point's outline is the marks' one outline color, but the marks'
		// fill it is drawn around varies by Color's variable.
		expect(paints(["areaPointOutline"], "region")).toEqual({ fill: true, stroke: false })
		expect(paints(["dataLabels"], "region")).toEqual({ fill: false, stroke: false })
	})
	it("a line part's width is the chart's own, at its true width", () => {
		expect(partLineWidth("line", baseConfigs({ connection: { thickness: 30 } as never }))).toBe(30)
		expect(partLineWidth("stem", baseConfigs({ connection: { thickness: 2, stemThickness: 0 } as never }))).toBe(1)
		expect(partLineWidth("polygonFill", baseConfigs())).toBeNull()
	})
})

describe("helpers", () => {
	it("names a toggle for the part and what varies", () => {
		expect(partLegendLabel("Line", ["color"])).toBe("Line color")
		expect(partLegendLabel("Point outline", ["brightness", "opacity"])).toBe("Point outline opacity and brightness")
		expect(partLegendLabel("Stem", ["saturation", "color", "opacity"])).toBe("Stem color, opacity and saturation")
	})

	it("varies once two looks differ", () => {
		expect(partMemberVaries(() => "#fff", ["a", "b"])).toBe(false)
		expect(partMemberVaries((v) => (v === "a" ? "#FFF" : "#fff"), ["a", "b"])).toBe(false)
		expect(partMemberVaries((v) => (v === "a" ? 0.2 : 1), ["a", "b"])).toBe(true)
		expect(partMemberVaries(() => null, ["a", "b"])).toBe(false)
	})

	it("lists the variables a group of parts varies by", () => {
		const configs = baseConfigs({
			colorSlots: { violinFill: slot("priority") },
			opacitySlots: { violinStroke: { field: "region", level: 1 } },
		})
		expect(partSlotFields(configs, ["violinFill", "violinStroke"]).sort()).toEqual(["priority", "region"])
		expect(partSlotFields(configs, ["regressionStroke"])).toEqual([])
	})
})
