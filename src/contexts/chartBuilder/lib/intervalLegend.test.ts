import { describe, expect, it } from "vitest"

import { ScatterMode } from "./chartModes/scatter"
import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type ColorSlotConfig,
} from "./channelConfig"
import { withColorSlotDefaults } from "./colorSlotDefaults"
import { intervalLegendMembers, intervalLineColorNeutral } from "./intervalLegend"
import { resolveIntervalPlan } from "./intervals"
import { INTERVALS_KEY, withIntervalsPartPicked } from "./intervalsVariable"
import { DEFAULT_LABELS_CONFIG, DEFAULT_LEGEND_CONFIG, type LegendConfig } from "./labelsConfig"
import { linkColorConfigs } from "./linkedHueColors"
import {
	planLegendSections,
	sectionLegendKeys,
	sectionSwatchMembers,
	sectionThroughKeys,
	type SectionInfo,
} from "./legendSections"
import { CATEGORICAL_HUE_PALETTE } from "./scales"
import { LIGHT_THEME_BASE } from "./systemThemes"
import { emptyEncodings, type DatasetView, type Encodings, type Field } from "./types"

/** "Encodings get legends": the intervals' parts varying by a variable draw
 *  a section — never on an untouched chart, folded where they show exactly
 *  what another section shows, drawn through Color's swatches where only
 *  the line differs on Color's variable, a section of their own otherwise. */

const theme = LIGHT_THEME_BASE
const FIELDS: Field[] = [
	{ name: "service", inferredType: "categorical" },
	{ name: "division", inferredType: "categorical" },
	{ name: "priority", inferredType: "categorical" },
	{ name: "mean", inferredType: "quantitative" },
	{ name: "lo", inferredType: "quantitative" },
	{ name: "hi", inferredType: "quantitative" },
	{ name: "q1", inferredType: "quantitative" },
	{ name: "q3", inferredType: "quantitative" },
]
const ROWS = [
	{ service: "A", division: "Medical", priority: "High", mean: "5", lo: "4", hi: "6", q1: "3", q3: "7" },
	{ service: "B", division: "Surgical", priority: "Low", mean: "6", lo: "5", hi: "7", q1: "4", q3: "8" },
	{ service: "C", division: "Medical", priority: "Low", mean: "4", lo: "3", hi: "5", q1: "2", q3: "6" },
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

/** Error bars on (service, mean), Color as given; `pairs` intervals. */
const chart = (opts: {
	hue?: string
	pairs?: number
	drawAs?: "errorBars" | "box" | "bars"
	connection?: string
	configs?: Partial<ChannelConfigs>
}) => {
	const encodings = enc({
		x: "service",
		y: "mean",
		...(opts.hue ? { hue: opts.hue } : {}),
		...(opts.connection ? { connection: opts.connection } : {}),
	})
	const stored: ChannelConfigs = {
		...EMPTY_CHANNEL_CONFIGS,
		categoricalPalette: [...CATEGORICAL_HUE_PALETTE],
		hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
		interval: {
			pairs: [
				{ from: "lo", to: "hi" },
				{ from: "q1", to: "q3" },
			].slice(0, opts.pairs ?? 1),
			...(opts.drawAs ? { drawAs: opts.drawAs } : {}),
		},
		...opts.configs,
	}
	return { encodings, stored }
}

/** What the Legend plans: render configs as the editor derives them (the
 *  parts' Color-following defaults, Color's linked palette positions). */
const plan = (
	c: ReturnType<typeof chart>,
	legend: Partial<LegendConfig> = {}
): SectionInfo[] => {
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
			labels: { ...DEFAULT_LABELS_CONFIG, legendTitles: {} },
			legendCfg: { ...DEFAULT_LEGEND_CONFIG, hidden: {}, channels: {}, ...legend },
			modeDef: ScatterMode,
			insideExtras: { top: 0, right: 0, bottom: 0, left: 0 },
		})?.sections ?? []
	)
}

const describeSection = (s: SectionInfo) =>
	s.kind === "interval"
		? `interval:${s.field}[${s.members.map((m) => `${m.side}.${m.kind}`).join(",")}]`
		: s.kind === "combined"
			? `combined:${s.field}${s.intervalLine ? "+line" : ""}`
			: `${s.kind}:${s.field}`

const lineSlot = (over: Partial<ColorSlotConfig>): Partial<ChannelConfigs> => ({
	colorSlots: {
		intervalLine: {
			field: "division",
			singleColor: "#000000",
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
			palette: [...CATEGORICAL_HUE_PALETTE],
			...over,
		},
	},
})

describe("untouched charts gain no legend", () => {
	it("both parts following Color: the Color legend alone", () => {
		for (const drawAs of ["errorBars", "box", "bars"] as const)
			expect(plan(chart({ hue: "division", pairs: 2, drawAs })).map(describeSection), drawAs).toEqual([
				"combined:division",
			])
		expect(plan(chart({ pairs: 2 }))).toEqual([])
	})

	it("an Interval pattern / dash \"Vary by\" with nothing picked encodes nothing", () => {
		const c = chart({ pairs: 2, drawAs: "bars", configs: { pattern: { overrides: {}, inkColors: {}, intervalField: "division" } as never } })
		expect(plan(c)).toEqual([])
	})
})

describe("Intervals", () => {
	it("a section titled Intervals, entries named from the data, hovered on its key", () => {
		const base = chart({ hue: "division", pairs: 2 })
		const intervalPlan = resolveIntervalPlan(ScatterMode, base.encodings, base.stored, typeOf)
		const stored = withIntervalsPartPicked(base.stored, "lineColor", { plan: intervalPlan, theme })
		const sections = plan({ ...base, stored })
		expect(sections.map(describeSection)).toEqual(["combined:division", "interval:Intervals[line.color]"])
		const iv = sections[1]
		expect(iv?.kind === "interval" && iv).toMatchObject({
			field: "Intervals",
			highlightField: INTERVALS_KEY,
			values: ["0", "1"],
			labels: { "0": "lo – hi", "1": "q1 – q3" },
			legendKey: "color:intervalLine",
		})
	})

	it("both parts by Intervals are one section; hiding a part drops its members", () => {
		const base = chart({ pairs: 2, drawAs: "bars" })
		const p = resolveIntervalPlan(ScatterMode, base.encodings, base.stored, typeOf)
		const stored = withIntervalsPartPicked(
			withIntervalsPartPicked(base.stored, "fillColor", { plan: p, theme }),
			"lineOpacity",
			{ plan: p, theme }
		)
		expect(plan({ ...base, stored }).map(describeSection)).toEqual([
			"interval:Intervals[fill.color,line.opacity]",
		])
		expect(plan({ ...base, stored }, { hidden: { "color:intervalFill": true } }).map(describeSection)).toEqual([
			"interval:Intervals[line.opacity]",
		])
		expect(plan({ ...base, stored }, { hidden: { "color:intervalFill": true, "opacity:intervalLine": true } })).toEqual([])
	})

	it("a lapsed pick (one interval) draws no section", () => {
		const base = chart({ pairs: 2 })
		const p = resolveIntervalPlan(ScatterMode, base.encodings, base.stored, typeOf)
		const stored = withIntervalsPartPicked(base.stored, "lineColor", { plan: p, theme })
		expect(plan({ ...base, stored: { ...stored, interval: { pairs: [{ from: "lo", to: "hi" }] } } })).toEqual([])
	})
})

describe("a real variable on the Interval line", () => {
	it("her failure case: Color moved to priority, the line still on division — a division section explains it", () => {
		const c = chart({ hue: "priority", configs: lineSlot({ hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { Medical: "#111111" } } }) })
		const sections = plan(c)
		expect(sections.map(describeSection)).toEqual(["combined:priority", "interval:division[line.color]"])
		expect(sections[1]?.kind === "interval" && sections[1].highlightField).toBe("division")
	})

	it("on Color's variable with the very same colors: folds, no duplicate", () => {
		const c = chart({ hue: "division", configs: lineSlot({}) })
		expect(plan(c).map(describeSection)).toEqual(["combined:division"])
	})

	it("on Color's variable with an edited color: drawn through Color's swatches (one section)", () => {
		const c = chart({ hue: "division", configs: lineSlot({ hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { Medical: "#111111" } } }) })
		expect(plan(c).map(describeSection)).toEqual(["combined:division+line"])
		// Combining off: never folds — a section of its own, right after.
		expect(plan(c, { combineSameVariable: false }).map(describeSection)).toEqual([
			"combined:division",
			"interval:division[line.color]",
		])
	})

	it("a fill on Color's variable keeps a section of its own (a body can't draw through a point swatch)", () => {
		const c = chart({
			hue: "division",
			drawAs: "bars",
			configs: {
				colorSlots: {
					intervalFill: {
						field: "division",
						singleColor: "#000000",
						hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { Medical: "#abcdef" } },
						palette: ["#eeeeee", "#dddddd"],
					},
				},
			},
		})
		expect(plan(c).map(describeSection)).toEqual(["combined:division", "interval:division[fill.color]"])
	})
})

describe("combining, like channels sharing a variable", () => {
	it("Combine off: the Interval fill and the Interval line on one variable are a section each", () => {
		const base = chart({ pairs: 2, drawAs: "bars" })
		const p = resolveIntervalPlan(ScatterMode, base.encodings, base.stored, typeOf)
		const stored = withIntervalsPartPicked(
			withIntervalsPartPicked(base.stored, "fillColor", { plan: p, theme }),
			"lineOpacity",
			{ plan: p, theme }
		)
		const off = plan({ ...base, stored }, { combineSameVariable: false })
		expect(off.map(describeSection)).toEqual([
			"interval:Intervals[fill.color]",
			"interval:Intervals[line.opacity]",
		])
		expect(off.map((s) => s.kind === "interval" && s.legendKeys)).toEqual([["color:intervalFill"], ["opacity:intervalLine"]])
	})

	it("a folded part is named by the section it folds into", () => {
		const c = chart({ hue: "division", configs: lineSlot({}) })
		const sections = plan(c)
		expect(sections.map(describeSection)).toEqual(["combined:division"])
		expect(sections[0]?.kind === "combined" && sections[0].folded).toEqual(["color:intervalLine"])
		expect(sectionLegendKeys(sections[0] as SectionInfo)).toEqual(["hue", "color:intervalLine"])
	})

	it("drawn through: the Interval line is one of the section's legends, and its swatch controls follow", () => {
		const c = chart({ hue: "division", configs: lineSlot({ hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { Medical: "#111111" } } }) })
		const host = plan(c)[0] as SectionInfo
		expect(sectionThroughKeys(host)).toEqual(["color:intervalLine"])
		expect(sectionSwatchMembers(host)).toEqual(["hue", "color:intervalLine"])
	})

	it("a title of its own, distinct from Color's, keeps it apart — folded or drawn through", () => {
		const titled = (c: ReturnType<typeof chart>, legendTitles: Record<string, string>) =>
			(
				planLegendSections({
					encodings: c.encodings,
					configs: linkColorConfigs(
						withColorSlotDefaults(c.stored, c.encodings, "categorical", theme),
						c.encodings,
						"categorical"
					),
					storedConfigs: c.stored,
					dataset: view,
					overrides: {},
					labels: { ...DEFAULT_LABELS_CONFIG, legendTitles },
					legendCfg: { ...DEFAULT_LEGEND_CONFIG, hidden: {}, channels: {} },
					modeDef: ScatterMode,
					insideExtras: { top: 0, right: 0, bottom: 0, left: 0 },
				})?.sections ?? []
			).map(describeSection)
		const same = chart({ hue: "division", configs: lineSlot({}) })
		expect(titled(same, { "color:intervalLine": "Bars" })).toEqual(["combined:division", "interval:division[line.color]"])
		// The same title as Color's keeps it combined.
		expect(titled(same, { hue: "Division", "color:intervalLine": "Division" })).toEqual(["combined:division"])
	})

	it("the line's color says nothing in a section on another variable: drawn in the neutral color", () => {
		const neutral = (field: string, slotField: string | null, measure?: string) =>
			intervalLineColorNeutral(
				{ field: slotField, ...(measure ? { measureSource: measure } : {}) },
				{ field, byIntervals: field === INTERVALS_KEY }
			)
		expect(neutral("division", "division")).toBe(false)
		expect(neutral("priority", "division")).toBe(true)
		expect(neutral("priority", null)).toBe(false)
		expect(neutral(INTERVALS_KEY, null, "intervals")).toBe(false)
		expect(neutral(INTERVALS_KEY, "division")).toBe(true)
		expect(intervalLineColorNeutral(undefined, { field: "x", byIntervals: false })).toBe(false)
	})
})

describe("members", () => {
	it("only explicit picks count, and only for the parts the Draw as draws", () => {
		const c = chart({ hue: "division", pairs: 2, drawAs: "errorBars", configs: { opacitySlots: { intervalFill: { field: "division", level: 1 } } } })
		const p = resolveIntervalPlan(ScatterMode, c.encodings, c.stored, typeOf)
		// Error bars draw no body.
		expect(intervalLegendMembers({ plan: p, stored: c.stored, patternField: null, theme: null })).toEqual([])
		const lines = chart({ pairs: 2, configs: { pattern: { overrides: {}, inkColors: {}, intervalLineField: "division", intervalLineDashOverrides: { Medical: 1 } } as never } })
		const lp = resolveIntervalPlan(ScatterMode, lines.encodings, lines.stored, typeOf)
		expect(intervalLegendMembers({ plan: lp, stored: lines.stored, patternField: null, theme: null })).toEqual([
			{ side: "line", kind: "dash", field: "division" },
		])
	})
})
