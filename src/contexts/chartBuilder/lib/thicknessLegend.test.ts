import { describe, expect, it } from "vitest"

import { BarsYMode } from "./chartModes/barsY"
import { ScatterMode } from "./chartModes/scatter"
import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_SHAPE_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
} from "./channelConfig"
import { withColorSlotDefaults } from "./colorSlotDefaults"
import { INTERVAL_ENDS_KEY, INTERVAL_ENDS_LABEL } from "./intervalEnds"
import { resolveIntervalPlan } from "./intervals"
import { INTERVALS_KEY, INTERVALS_LABEL, withIntervalsPartPicked } from "./intervalsVariable"
import {
	DEFAULT_LABELS_CONFIG,
	DEFAULT_LEGEND_CONFIG,
	type LabelsConfig,
	type LegendConfig,
} from "./labelsConfig"
import { linkColorConfigs } from "./linkedHueColors"
import {
	planLegendSections,
	sectionLegendKeys,
	sectionPaintsNeutral,
	sectionSwatchKey,
	sectionSwatchMembers,
	sectionThroughKeys,
	sectionTitleKey,
	type PlanLegendSectionsInput,
	type SectionInfo,
} from "./legendSections"
import { CATEGORICAL_HUE_PALETTE } from "./scales"
import { LIGHT_THEME_BASE } from "./systemThemes"
import {
	intervalLineWidthLevels,
	lineThicknessField,
	outlineSwatchRadius,
	thicknessLegendMembers,
	thicknessPaintNeutral,
	thicknessSwatchPaint,
	thicknessVaries,
} from "./thicknessLegend"
import { emptyEncodings, type DatasetView, type Encodings, type Field } from "./types"

/** "Encodings get legends": a thickness varying by a variable decodes in the
 *  legend — never while it is one thickness or its levels are all alike,
 *  folded into the swatches of a section on the same variable, a section of
 *  its own otherwise. */

const theme = LIGHT_THEME_BASE
const FIELDS: Field[] = [
	{ name: "region", inferredType: "categorical" },
	{ name: "tier", inferredType: "categorical" },
	{ name: "day", inferredType: "quantitative" },
	{ name: "value", inferredType: "quantitative" },
	{ name: "lo", inferredType: "quantitative" },
	{ name: "hi", inferredType: "quantitative" },
	{ name: "q1", inferredType: "quantitative" },
	{ name: "q3", inferredType: "quantitative" },
]
const ROWS = [
	{ region: "North", tier: "Gold", day: "1", value: "5", lo: "4", hi: "6", q1: "3", q3: "7" },
	{ region: "North", tier: "Gold", day: "2", value: "6", lo: "5", hi: "7", q1: "4", q3: "8" },
	{ region: "South", tier: "Silver", day: "1", value: "4", lo: "3", hi: "5", q1: "2", q3: "6" },
	{ region: "South", tier: "Silver", day: "2", value: "3", lo: "2", hi: "4", q1: "1", q3: "5" },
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

const baseConfigs = (over: Partial<ChannelConfigs> = {}): ChannelConfigs => ({
	...EMPTY_CHANNEL_CONFIGS,
	categoricalPalette: [...CATEGORICAL_HUE_PALETTE],
	hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
	...over,
})

/** What the Legend plans: render configs as the editor derives them. */
const plan = (
	encodings: Encodings,
	stored: ChannelConfigs,
	opts: {
		legend?: Partial<LegendConfig>
		labels?: Partial<LabelsConfig>
		modeDef?: PlanLegendSectionsInput["modeDef"]
	} = {}
): SectionInfo[] => {
	const hueField = encodings.hue?.field ?? null
	const hueType = hueField ? (typeOf(hueField) ?? null) : null
	const withDefaults = withColorSlotDefaults(stored, encodings, hueType, theme)
	const render = hueType ? linkColorConfigs(withDefaults, encodings, hueType) : withDefaults
	return (
		planLegendSections({
			encodings,
			configs: render,
			storedConfigs: stored,
			dataset: view,
			overrides: {},
			labels: { ...DEFAULT_LABELS_CONFIG, legendTitles: {}, ...opts.labels },
			legendCfg: { ...DEFAULT_LEGEND_CONFIG, hidden: {}, channels: {}, ...opts.legend },
			modeDef: opts.modeDef ?? ScatterMode,
			insideExtras: { top: 0, right: 0, bottom: 0, left: 0 },
		})?.sections ?? []
	)
}

const describeSection = (s: SectionInfo) =>
	s.kind === "thickness"
		? `thickness:${s.field}[${s.members.map((m) => m.stroke).join(",")}]`
		: s.kind === "interval"
			? `interval:${s.field}[${s.members.map((m) => `${m.side}.${m.kind}`).join(",")}]`
			: s.kind === "combined" || s.kind === "single"
				? `${s.kind}:${s.field}${s.thickness ? `+${s.thickness.map((t) => t.stroke).join(",")}` : ""}${s.kind === "combined" && s.intervalLineWidths ? "+intervalLineWidths" : ""}`
				: `${s.kind}:${s.field}`

const outline = (field: string, byValue: Record<string, number>, width = 1): Partial<ChannelConfigs> => ({
	shape: { ...DEFAULT_SHAPE_CONFIG, outlineWidth: width, outlineWidthField: field, outlineWidthByValue: byValue },
})
const lineThickness = (field: string | null, byValue: Record<string, number>, thickness = 2) => ({
	connection: {
		...EMPTY_CHANNEL_CONFIGS.connection,
		thickness,
		...(field ? { thicknessField: field } : {}),
		thicknessByValue: byValue,
	} as ChannelConfigs["connection"],
})

describe("thicknessVaries — the rule", () => {
	const lvl = (width: number, untouched = 2) => ({ level: String(width), width, untouched })
	it("is false for one level, all-equal levels, or levels untouched", () => {
		expect(thicknessVaries([])).toBe(false)
		expect(thicknessVaries([lvl(4)])).toBe(false)
		expect(thicknessVaries([lvl(2), lvl(2)])).toBe(false)
		// Every level edited to the same value: one thickness, nothing to decode.
		expect(thicknessVaries([lvl(5), lvl(5)])).toBe(false)
	})
	it("is true once two levels differ and one is not untouched", () => {
		expect(thicknessVaries([lvl(2), lvl(4)])).toBe(true)
	})
	it("is false when levels differ only by their untouched defaults (Intervals' 2.5 ×)", () => {
		expect(
			thicknessVaries([
				{ level: "0", width: 3, untouched: 3 },
				{ level: "1", width: 7.5, untouched: 7.5 },
			])
		).toBe(false)
		expect(
			thicknessVaries([
				{ level: "0", width: 4, untouched: 3 },
				{ level: "1", width: 7.5, untouched: 7.5 },
			])
		).toBe(true)
	})
})

describe("outlineSwatchRadius", () => {
	it("grows a glyph's radius so the fill shows inside the thickest outline", () => {
		expect(outlineSwatchRadius(5, 2)).toBe(5)
		expect(outlineSwatchRadius(5, 10)).toBe(8)
	})
})

describe("thicknessLegendMembers", () => {
	const levelsOf = (n: string) => [...new Set(ROWS.map((r) => (r as Record<string, string>)[n] ?? ""))]
	const sizes = [
		{ kind: "outline" as const, varyBy: true },
		{ kind: "segment" as const, varyBy: true },
		{ kind: "line" as const, varyBy: true },
	]
	const members = (configs: ChannelConfigs, connection: string | null = null, endLevels: string[] = []) =>
		thicknessLegendMembers({
			sizeSections: sizes,
			configs,
			encodings: { connection: { field: connection } },
			hasField: (n) => FIELDS.some((f) => f.name === n),
			levelsOf,
			endLevels,
		})

	it("adds nothing for a single thickness or a Vary by just seeded", () => {
		expect(members(baseConfigs())).toEqual([])
		expect(members(baseConfigs(outline("region", { North: 1, South: 1 })))).toEqual([])
		expect(members(baseConfigs(lineThickness("region", { North: 2, South: 2 })))).toEqual([])
	})

	it("lists each varying stroke with its levels' drawn thicknesses", () => {
		const ms = members(
			baseConfigs({
				...outline("region", { North: 1, South: 3 }),
				...lineThickness("tier", { Gold: 4 }),
				length: { ...EMPTY_CHANNEL_CONFIGS.length, segmentThicknessField: "tier", segmentThicknessByValue: { Gold: 6 } } as ChannelConfigs["length"],
			})
		)
		expect(ms.map((m) => [m.stroke, m.field, m.widths])).toEqual([
			["outline", "region", { North: 1, South: 3 }],
			["segment", "tier", { Gold: 6, Silver: 3 }],
			["line", "tier", { Gold: 4, Silver: 2 }],
		])
	})

	it("only for strokes the chart offers a Vary by on", () => {
		const configs = baseConfigs(lineThickness("tier", { Gold: 4 }))
		expect(
			thicknessLegendMembers({
				sizeSections: [{ kind: "line", varyBy: false }],
				configs,
				encodings: { connection: { field: "region" } },
				hasField: () => true,
				levelsOf,
				endLevels: [],
			})
		).toEqual([])
	})

	it("reads a line saved before thicknessField by the Connection variable", () => {
		expect(lineThicknessField({ thicknessByValue: { North: 5 } } as unknown as ChannelConfigs["connection"], "region", () => true)).toBe("region")
		const [m] = members(baseConfigs(lineThickness(null, { North: 5, South: 2 })), "region")
		expect(m).toMatchObject({ stroke: "line", field: "region", widths: { North: 5, South: 2 } })
		// A stored variable gone from the data draws one thickness.
		expect(lineThicknessField({ thicknessField: "gone" } as unknown as ChannelConfigs["connection"], "region", () => false)).toBeNull()
	})

	it("reads the outline by Interval ends at the ends' levels", () => {
		const configs = baseConfigs({
			shape: {
				...DEFAULT_SHAPE_CONFIG,
				outlineWidth: 1,
				outlineWidthField: null,
				outlineWidthMeasureSource: "intervalEnds",
				outlineWidthByValue: { lo: 1, hi: 4 },
			},
		})
		expect(members(configs, null, ["lo", "hi"])).toEqual([
			{ stroke: "outline", field: INTERVAL_ENDS_KEY, levels: ["lo", "hi"], widths: { lo: 1, hi: 4 } },
		])
		// Seeded (both at the single value): nothing.
		expect(
			members(baseConfigs({ shape: { ...configs.shape!, outlineWidthByValue: { lo: 1, hi: 1 } } }), null, ["lo", "hi"])
		).toEqual([])
	})
})

describe("thicknessSwatchPaint", () => {
	it("paints in the part's one color, the neutral colors while it varies", () => {
		const configs = baseConfigs({ defaultFill: "#123456" })
		const uniform = thicknessSwatchPaint({
			configs,
			encodings: enc({}),
			lineFallback: "#777777",
			neutralFill: "#aaaaaa",
			neutralStroke: "#000000",
		})
		expect(uniform).toMatchObject({ fill: "#123456", line: "#777777", segment: "#123456", lineDash: null })
		const varied = thicknessSwatchPaint({
			configs,
			encodings: enc({ hue: "region", outlineHue: "tier" }),
			lineFallback: "#777777",
			neutralFill: "#aaaaaa",
			neutralStroke: "#000000",
		})
		expect(varied).toMatchObject({ fill: "#aaaaaa", outline: "#000000", line: "#000000", segment: "#000000" })
	})
})

describe("planLegendSections — thickness legends", () => {
	const scatter = enc({ x: "day", y: "value" })

	it("Point outline: none untouched; its own section; folded into Color on the variable", () => {
		expect(plan(scatter, baseConfigs(outline("region", { North: 1, South: 1 }))).map(describeSection)).toEqual([])
		const own = plan(scatter, baseConfigs(outline("region", { North: 1, South: 4 })))
		expect(own.map(describeSection)).toEqual(["thickness:region[outline]"])
		expect(own[0]).toMatchObject({
			kind: "thickness",
			legendKey: "thickness:outline",
			values: ["North", "South"],
			highlightField: "region",
		})
		const folded = plan(enc({ x: "day", y: "value", hue: "region" }), baseConfigs(outline("region", { North: 1, South: 4 })))
		expect(folded.map(describeSection)).toEqual(["combined:region+outline"])
	})

	it("a Color on another variable keeps the thickness its own section, right after it", () => {
		const sections = plan(enc({ x: "day", y: "value", hue: "tier" }), baseConfigs(outline("region", { North: 1, South: 4 })))
		expect(sections.map(describeSection)).toEqual(["combined:tier", "thickness:region[outline]"])
	})

	it("Combine legends off, or a distinct title, keeps a section of its own", () => {
		const e = enc({ x: "day", y: "value", hue: "region" })
		const c = baseConfigs(outline("region", { North: 1, South: 4 }))
		expect(plan(e, c, { legend: { combineSameVariable: false } }).map(describeSection)).toEqual([
			"combined:region",
			"thickness:region[outline]",
		])
		expect(plan(e, c, { labels: { legendTitles: { "thickness:outline": "Ring" } } }).map(describeSection)).toEqual([
			"combined:region",
			"thickness:region[outline]",
		])
	})

	it("Legends shown hides it, folded or not", () => {
		const c = baseConfigs(outline("region", { North: 1, South: 4 }))
		expect(plan(scatter, c, { legend: { hidden: { "thickness:outline": true } } })).toEqual([])
		expect(
			plan(enc({ x: "day", y: "value", hue: "region" }), c, { legend: { hidden: { "thickness:outline": true } } }).map(
				describeSection
			)
		).toEqual(["combined:region"])
	})

	it("Shape on the variable carries the outline thickness", () => {
		const sections = plan(enc({ x: "day", y: "value", shape: "region" }), baseConfigs(outline("region", { North: 1, South: 4 })))
		expect(sections.map(describeSection)).toEqual(["single:region+outline"])
	})

	it("Line: color, dash and thickness on one variable read as one section", () => {
		const e = enc({ x: "day", y: "value", connection: "region", hue: "region", pattern: "region" })
		const c = baseConfigs(lineThickness("region", { North: 2, South: 6 }))
		expect(plan(e, c).map(describeSection)).toEqual(["combined:region+line"])
		// No Color: the line's own section, titled by the variable.
		const own = plan(enc({ x: "day", y: "value", connection: "region" }), c)
		expect(own.map(describeSection)).toEqual(["thickness:region[line]"])
		expect(own[0]).toMatchObject({ legendKey: "thickness:line", field: "region" })
	})

	it("Segment: a section of its own, or folded into Color on the variable", () => {
		const length = {
			length: {
				...EMPTY_CHANNEL_CONFIGS.length,
				segmentThicknessField: "tier",
				segmentThicknessByValue: { Gold: 1, Silver: 5 },
			} as ChannelConfigs["length"],
		}
		expect(plan(enc({ x: "day", y: "value", length: "value" }), baseConfigs(length)).map(describeSection)).toContain(
			"thickness:tier[segment]"
		)
		expect(plan(enc({ x: "day", y: "value", length: "value", hue: "tier" }), baseConfigs(length)).map(describeSection)).toContain(
			"combined:tier+segment"
		)
	})

	it("Bar outline: a bar chart's outline thickness decodes too", () => {
		const sections = plan(enc({ x: "region", y: "value" }), baseConfigs(outline("tier", { Gold: 0, Silver: 3 })), {
			modeDef: BarsYMode,
		})
		expect(sections.map(describeSection)).toEqual(["thickness:tier[outline]"])
	})

	it("two strokes on one variable share one section", () => {
		const sections = plan(
			enc({ x: "day", y: "value", connection: "region" }),
			baseConfigs({ ...outline("region", { North: 1, South: 3 }), ...lineThickness("region", { North: 2, South: 5 }) })
		)
		expect(sections.map(describeSection)).toEqual(["thickness:region[outline,line]"])
		expect(sections[0]).toMatchObject({ legendKeys: ["thickness:outline", "thickness:line"] })
	})

	it("Combine off: each stroke on the variable is a section of its own", () => {
		const sections = plan(
			enc({ x: "day", y: "value", connection: "region" }),
			baseConfigs({ ...outline("region", { North: 1, South: 3 }), ...lineThickness("region", { North: 2, South: 5 }) }),
			{ legend: { combineSameVariable: false } }
		)
		expect(sections.map(describeSection)).toEqual(["thickness:region[outline]", "thickness:region[line]"])
	})

	it("two distinct titles on one variable split it, one section per title; one title alone keeps it", () => {
		const e = enc({ x: "day", y: "value", connection: "region" })
		const c = baseConfigs({ ...outline("region", { North: 1, South: 3 }), ...lineThickness("region", { North: 2, South: 5 }) })
		expect(
			plan(e, c, { labels: { legendTitles: { "thickness:outline": "Ring", "thickness:line": "Stroke" } } }).map(describeSection)
		).toEqual(["thickness:region[outline]", "thickness:region[line]"])
		const one = plan(e, c, { labels: { legendTitles: { "thickness:line": "Stroke" } } })
		expect(one.map(describeSection)).toEqual(["thickness:region[outline,line]"])
		// Titled by the titled stroke; its swatch settings stay the lead's.
		expect(one[0]).toMatchObject({ legendKey: "thickness:outline", titleKey: "thickness:line" })
		expect(sectionTitleKey(one[0] as SectionInfo)).toBe("thickness:line")
		expect(sectionSwatchKey(one[0] as SectionInfo)).toBe("thickness:outline")
	})

	it("folded into Color's section, the thickness is one of its legends (titles, swatch controls)", () => {
		const host = plan(
			enc({ x: "day", y: "value", connection: "region", hue: "region" }),
			baseConfigs(lineThickness("region", { North: 2, South: 6 }))
		)[0] as SectionInfo
		expect(sectionThroughKeys(host)).toEqual(["thickness:line"])
		expect(sectionLegendKeys(host)).toEqual(["hue", "thickness:line"])
		expect(sectionSwatchMembers(host)).toEqual(["hue", "thickness:line"])
	})

	it("paints in the neutral color where the stroke's color varies by another variable", () => {
		const configs = baseConfigs()
		const n = (hue?: string) => thicknessPaintNeutral({ configs, encodings: enc(hue ? { hue } : {}) })
		expect(n()).toEqual({ fill: false, outline: false, line: false })
		expect(n("region")).toEqual({ fill: true, outline: false, line: true })
		const own = plan(
			enc({ x: "day", y: "value", connection: "region", hue: "region" }),
			baseConfigs(lineThickness("tier", { Gold: 2, Silver: 6 }))
		)
		const section = own.find((x) => x.kind === "thickness") as SectionInfo
		expect(sectionPaintsNeutral(section, { configs: baseConfigs(), encodings: enc({ hue: "region" }), glyphMarks: true })).toBe(true)
		expect(sectionPaintsNeutral(section, { configs: baseConfigs(), encodings: enc({}), glyphMarks: true })).toBe(false)
	})

	it("Interval ends: the ends' outline thickness, titled Interval ends; folded into the ends' Color", () => {
		const ends = { field: null, measureSource: "intervalEnds" as const }
		const configs = baseConfigs({
			interval: { pairs: [{ from: "lo", to: "hi" }], drawAs: "segment" },
			shape: {
				...DEFAULT_SHAPE_CONFIG,
				outlineWidth: 1,
				outlineWidthField: null,
				outlineWidthMeasureSource: "intervalEnds",
				outlineWidthByValue: { lo: 1, hi: 4 },
			},
		})
		const own = plan(enc({ x: "region", y: "value" }), configs)
		expect(own.map(describeSection)).toEqual([`thickness:${INTERVAL_ENDS_LABEL}[outline]`])
		expect(own[0]).toMatchObject({ highlightField: INTERVAL_ENDS_KEY, values: ["lo", "hi"] })
		const folded = plan({ ...enc({ x: "region", y: "value" }), hue: ends }, configs)
		expect(folded.map(describeSection)).toEqual([`combined:${INTERVAL_ENDS_LABEL}+outline`])
	})
})

describe("planLegendSections — the Interval line's thickness", () => {
	const errorBars = (configs: Partial<ChannelConfigs>, hue?: string, pairs = 1) => ({
		encodings: enc({ x: "region", y: "value", ...(hue ? { hue } : {}) }),
		stored: baseConfigs({
			interval: {
				pairs: [
					{ from: "lo", to: "hi" },
					{ from: "q1", to: "q3" },
				].slice(0, pairs),
			},
			...configs,
		}),
	})
	const lineWidth = (field: string, byValue: Record<string, number>): Partial<ChannelConfigs> => ({
		shape: { ...DEFAULT_SHAPE_CONFIG, intervalLineWidthField: field, intervalLineWidthByValue: byValue },
	})

	it("adds nothing seeded; a section of its own on a variable Color doesn't show", () => {
		const seeded = errorBars(lineWidth("tier", { Gold: 3, Silver: 3 }), "region")
		expect(plan(seeded.encodings, seeded.stored).map(describeSection)).toEqual(["combined:region"])
		const c = errorBars(lineWidth("tier", { Gold: 1, Silver: 6 }), "region")
		const sections = plan(c.encodings, c.stored)
		expect(sections.map(describeSection)).toEqual(["combined:region", "interval:tier[line.width]"])
		const section = sections[1]
		expect(section?.kind === "interval" && section.members[0]?.widths).toEqual({ Gold: 1, Silver: 6 })
	})

	it("on Color's variable: drawn through Color's swatches at each level's thickness", () => {
		const c = errorBars(lineWidth("region", { North: 1, South: 6 }), "region")
		expect(plan(c.encodings, c.stored).map(describeSection)).toEqual(["combined:region+intervalLineWidths"])
	})

	it("hides with the Interval line's Legends shown toggle", () => {
		const c = errorBars(lineWidth("tier", { Gold: 1, Silver: 6 }), "region")
		expect(plan(c.encodings, c.stored, { legend: { hidden: { "thickness:intervalLine": true } } }).map(describeSection)).toEqual([
			"combined:region",
		])
	})

	it("by Intervals: none untouched (the 2.5 × is its default), a section once a level is edited", () => {
		const base = errorBars({}, undefined, 2)
		const planIt = resolveIntervalPlan(ScatterMode, base.encodings, base.stored, typeOf)
		const picked = withIntervalsPartPicked(base.stored, "lineWidth", { plan: planIt, theme })
		expect(plan(base.encodings, picked).map(describeSection)).toEqual([])
		const edited: ChannelConfigs = {
			...picked,
			shape: { ...picked.shape!, intervalLineWidthByValue: { "0": 2 } },
		}
		const sections = plan(base.encodings, edited)
		expect(sections.map(describeSection)).toEqual([`interval:${INTERVALS_LABEL}[line.width]`])
		expect(sections[0]).toMatchObject({ highlightField: INTERVALS_KEY })
	})

	it("intervalLineWidthLevels reads a real variable's levels as the marks draw them", () => {
		const c = errorBars(lineWidth("tier", { Gold: 1 }))
		const planIt = resolveIntervalPlan(ScatterMode, c.encodings, c.stored, typeOf)
		expect(
			intervalLineWidthLevels({
				plan: planIt!,
				shape: c.stored.shape,
				byIntervals: false,
				levelsOf: () => ["Gold", "Silver"],
				theme: null,
			})
		).toEqual({
			field: "tier",
			levels: [
				{ level: "Gold", width: 1, untouched: 3 },
				{ level: "Silver", width: 3, untouched: 3 },
			],
		})
	})
})

describe("planLegendSections — the legend's width budgets thickness swatches", () => {
	const widthFor = (byValue: Record<string, number>, orientation: "vertical" | "horizontal") => {
		const encodings = enc({ x: "day", y: "value", connection: "region" })
		const configs = baseConfigs(lineThickness("region", byValue))
		const planned = planLegendSections({
			encodings,
			configs,
			dataset: view,
			overrides: {},
			labels: { ...DEFAULT_LABELS_CONFIG, legendTitles: {} },
			legendCfg: { ...DEFAULT_LEGEND_CONFIG, hidden: {}, channels: {}, position: "right", orientation },
			modeDef: ScatterMode,
			insideExtras: { top: 0, right: 0, bottom: 0, left: 0 },
		})
		return Number(planned?.outerStyle?.width)
	}
	it("a thicker line widens the swatch column, stacked or in one row", () => {
		for (const orientation of ["vertical", "horizontal"] as const)
			expect(widthFor({ North: 1, South: 12 }, orientation)).toBeGreaterThan(
				widthFor({ North: 1, South: 2 }, orientation)
			)
	})
	it("no cap: a line past 12 px keeps widening it", () => {
		for (const orientation of ["vertical", "horizontal"] as const)
			expect(widthFor({ North: 1, South: 40 }, orientation)).toBeGreaterThan(
				widthFor({ North: 1, South: 12 }, orientation)
			)
	})
	it("the section's swatch settings count: a bigger picked glyph widens it", () => {
		const encodings = enc({ x: "day", y: "value", connection: "region" })
		const configs = baseConfigs(lineThickness("region", { North: 1, South: 3 }))
		const width = (legend: Partial<LegendConfig>) =>
			Number(
				planLegendSections({
					encodings,
					configs,
					dataset: view,
					overrides: {},
					labels: { ...DEFAULT_LABELS_CONFIG, legendTitles: {} },
					legendCfg: { ...DEFAULT_LEGEND_CONFIG, hidden: {}, channels: {}, ...legend },
					modeDef: ScatterMode,
					insideExtras: { top: 0, right: 0, bottom: 0, left: 0 },
					swatchTheme: theme,
				})?.outerStyle?.width
			)
		expect(width({ swatchShapes: { "thickness:line": 1 }, swatchSizes: { "thickness:line": 20 } })).toBeGreaterThan(width({}))
	})
})
