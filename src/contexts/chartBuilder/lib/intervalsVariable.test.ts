import { describe, expect, it } from "vitest"

import { applySettings } from "./applySettings"
import { EMPTY_CHANNEL_CONFIGS, type ChannelConfigs, type IntervalPair } from "./channelConfig"
import { ScatterMode } from "./chartModes/scatter"
import { withIntervalPairRemoved } from "./intervalEncoding"
import { resolveIntervalPlan, type IntervalDrawAs, type IntervalPlan } from "./intervals"
import {
	INTERVALS_KEY,
	INTERVALS_OPTION_VALUE,
	INTERVALS_PARTS,
	INTERVALS_SOURCE,
	intervalLevelDefaultWidth,
	intervalLevelLabel,
	intervalLevels,
	intervalPairMoves,
	intervalRow,
	intervalStrokeWidth,
	intervalsActiveParts,
	intervalsLapsedHelp,
	intervalsOffered,
	intervalsOptions,
	intervalsPartLapsed,
	intervalsPartLevels,
	intervalsPartSourceOf,
	withIntervalsPartPicked,
	withIntervalsRekeyed,
	withoutIntervalsPart,
	type IntervalsPart,
} from "./intervalsVariable"
import { composeVisual } from "./chartSpec"
import { renameFieldInConfigs } from "./renameField"
import { LIGHT_THEME_BASE } from "./systemThemes"
import { emptyEncodings, type Encodings, type FieldType, type Visual } from "./types"
import { newVisualDraft } from "./visualDefaults"

const theme = LIGHT_THEME_BASE
const SCATTER = ScatterMode
const TYPES: Record<string, FieldType> = {
	group: "categorical",
	series: "categorical",
	month: "temporal",
	mid: "quantitative",
	lo1: "quantitative",
	hi1: "quantitative",
	lo2: "quantitative",
	hi2: "quantitative",
	lo3: "quantitative",
	hi3: "quantitative",
}
const typeOf = (n: string) => TYPES[n]

const pairsOf = (n: number): IntervalPair[] =>
	[
		{ from: "lo1", to: "hi1" },
		{ from: "lo2", to: "hi2" },
		{ from: "lo3", to: "hi3" },
	].slice(0, n)

/** A plan: error bars (both positions), a band (Connection) or `drawAs`. */
const planOf = (
	n: number,
	drawAs?: Exclude<IntervalDrawAs, "band">,
	opts: { band?: boolean; pairs?: IntervalPair[] } = {}
): IntervalPlan => {
	const enc: Encodings = {
		...emptyEncodings(),
		x: { field: "group" },
		y: { field: "mid" },
		...(opts.band ? { connection: { field: "series" } } : {}),
	}
	const cfg: ChannelConfigs = {
		...EMPTY_CHANNEL_CONFIGS,
		interval: { pairs: opts.pairs ?? pairsOf(n), ...(drawAs ? { drawAs } : {}) },
	}
	const plan = resolveIntervalPlan(SCATTER, enc, cfg, typeOf)
	if (!plan) throw new Error("no plan")
	return plan
}

describe("Intervals — its levels", () => {
	it("one level per interval that draws, in stored order, named from the data, keyed by slot", () => {
		const levels = intervalLevels(planOf(2))
		expect(levels.map((l) => [l.key, l.label, l.role])).toEqual([
			["0", "lo1 – hi1", "thick"],
			["1", "lo2 – hi2", "thin"],
		])
		expect(intervalLevelLabel("ci_low", "ci_high")).toBe("ci_low – ci_high")
	})

	it("a pair that draws nothing keeps its slot: the levels after it keep their keys", () => {
		const plan = planOf(0, undefined, {
			pairs: [{ from: "lo1", to: null }, { from: "lo2", to: "hi2" }, { from: "lo3", to: "hi3" }],
		})
		expect(intervalLevels(plan).map((l) => l.key)).toEqual(["1", "2"])
	})

	it("offered only with two or more intervals drawing the part — in every item", () => {
		const one = planOf(1)
		const two = planOf(2)
		for (const part of ["lineColor", "lineOpacity", "lineSaturation", "lineBrightness", "lineDash", "lineWidth"] as const) {
			expect(intervalsOffered(one, part), part).toBe(false)
			expect(intervalsOffered(two, part), part).toBe(true)
		}
		// Error bars draw no body: the fill offers nothing.
		expect(intervalsOffered(two, "fillColor")).toBe(false)
		// A band draws only bodies, every interval one.
		const band = planOf(2, undefined, { band: true })
		for (const part of ["fillColor", "fillOpacity", "fillSaturation", "fillBrightness", "fillPattern"] as const)
			expect(intervalsOffered(band, part), part).toBe(true)
		expect(intervalsOffered(band, "lineColor")).toBe(false)
		expect(intervalsOffered(null, "lineColor")).toBe(false)
	})

	it("a box: only its body has a fill (not offered there), body and whiskers both have a line", () => {
		const box = planOf(3, "box")
		expect(intervalsPartLevels(box, "fillColor").map((l) => l.role)).toEqual(["body"])
		expect(intervalsOffered(box, "fillColor")).toBe(false)
		// The third pair is "Not drawn" under Box: no level.
		expect(intervalsPartLevels(box, "lineColor").map((l) => l.role)).toEqual(["body", "whiskers"])
		const bars = planOf(2, "bars")
		expect(intervalsOffered(bars, "fillPattern")).toBe(true)
		expect(intervalsOffered(bars, "lineDash")).toBe(true)
		const ticks = planOf(2, "ticks")
		expect(intervalsPartLevels(ticks, "lineColor").map((l) => l.role)).toEqual(["openClose", "line"])
		expect(intervalsOffered(ticks, "fillColor")).toBe(false)
	})
})

describe("Intervals — the pick (one function for the panels and a settings patch)", () => {
	const cfg: ChannelConfigs = { ...EMPTY_CHANNEL_CONFIGS, interval: { pairs: pairsOf(2) } }
	const plan = planOf(2, "bars")

	it("stores a structured marker with the field null, on every part", () => {
		for (const part of INTERVALS_PARTS) {
			const next = withIntervalsPartPicked(cfg, part, { plan, theme })
			expect(intervalsPartSourceOf(next, part), part).toBe(true)
			expect(intervalsPartSourceOf(withoutIntervalsPart(next, part), part), part).toBe(false)
		}
		const color = withIntervalsPartPicked(cfg, "lineColor", { plan, theme, singleColor: "#123456" }).colorSlots
			?.intervalLine
		expect(color).toMatchObject({ field: null, measureSource: INTERVALS_SOURCE, singleColor: "#123456" })
		expect(color?.hue).toMatchObject({ kind: "categorical", colors: {} })
		expect(color?.palette?.length).toBeGreaterThan(0)
		const opacity = withIntervalsPartPicked(cfg, "fillOpacity", { plan: planOf(2, undefined, { band: true }), theme })
			.opacitySlots?.intervalFill
		// The band's untouched level stays the level.
		expect(opacity).toMatchObject({ field: null, level: 0.3, measureSource: INTERVALS_SOURCE })
		const sat = withIntervalsPartPicked(cfg, "lineSaturation", { plan, theme }).saturationSlots?.intervalLine
		expect(sat).toMatchObject({ field: null, measureSource: INTERVALS_SOURCE, range: { min: theme.saturationMin } })
		const pattern = withIntervalsPartPicked(cfg, "fillPattern", { plan, theme }).pattern
		expect(pattern).toMatchObject({ intervalField: null, intervalFieldSource: INTERVALS_SOURCE })
		const dash = withIntervalsPartPicked(cfg, "lineDash", { plan, theme }).pattern
		expect(dash).toMatchObject({ intervalLineField: null, intervalLineFieldSource: INTERVALS_SOURCE })
		// No thickness stored per level until one is edited.
		const width = withIntervalsPartPicked(cfg, "lineWidth", { plan, theme }).shape
		expect(width).toMatchObject({
			intervalLineWidthField: null,
			intervalLineWidthMeasureSource: INTERVALS_SOURCE,
			intervalLineWidthByValue: {},
		})
	})

	it("the dropdown lists the entry while offered or while held (so a lapsed pick shows)", () => {
		expect(intervalsOptions(cfg, "lineColor", plan)).toEqual([
			{ value: INTERVALS_OPTION_VALUE, label: "Intervals" },
		])
		expect(intervalsOptions(cfg, "lineColor", planOf(1))).toEqual([])
		const held = withIntervalsPartPicked(cfg, "lineColor", { plan, theme })
		expect(intervalsOptions(held, "lineColor", planOf(1))).toHaveLength(1)
	})

	it("lapses (kept, changing nothing, saying why) with fewer than two intervals", () => {
		const held = withIntervalsPartPicked(cfg, "lineDash", { plan, theme })
		expect(intervalsActiveParts(held, plan)).toEqual(["lineDash"])
		expect(intervalsPartLapsed(held, "lineDash", plan)).toBe(false)
		expect(intervalsActiveParts(held, planOf(1))).toEqual([])
		expect(intervalsPartLapsed(held, "lineDash", planOf(1))).toBe(true)
		expect(intervalsLapsedHelp("lineDash")).toMatch(/two or more intervals draw a line/)
		expect(intervalsLapsedHelp("fillColor")).toMatch(/draw a body/)
	})
})

describe("Intervals — the thickness replaces the role factor", () => {
	const plan = planOf(2)
	const shape = { intervalLineWidthByValue: { "1": 6 } }
	it("a thick bar's 2.5 × is its level's untouched thickness; a level's own wins", () => {
		expect(intervalLevelDefaultWidth(undefined, "errorBars", "thick", null)).toBe(7.5)
		expect(intervalLevelDefaultWidth(undefined, "errorBars", "thin", null)).toBe(3)
		// The 2.5 × scales from the theme's stroke thickness.
		expect(intervalLevelDefaultWidth(undefined, "errorBars", "thick", { intervalLineThickness: 2 })).toBe(5)
		const at = (slot: number, byIntervals: boolean) =>
			intervalStrokeWidth({
				shape,
				drawAs: plan.drawAs,
				byIntervals,
				rowWidth: 3,
				slot,
				role: plan.roles[slot] ?? "single",
				theme: null,
			})
		expect([at(0, true), at(1, true)]).toEqual([7.5, 6])
		// Untouched: the factor on the row's thickness, as before.
		expect([at(0, false), at(1, false)]).toEqual([7.5, 3])
		expect(
			intervalStrokeWidth({
				shape: { intervalLineWidthByValue: { "0": 2 } },
				drawAs: "errorBars",
				byIntervals: true,
				rowWidth: 3,
				slot: 0,
				role: "thick",
				theme: null,
			})
		).toBe(2)
	})
})

describe("Intervals — picks stay with their interval", () => {
	const picked = (pairs: IntervalPair[]): ChannelConfigs => {
		let cfg: ChannelConfigs = { ...EMPTY_CHANNEL_CONFIGS, interval: { pairs } }
		const plan = planOf(pairs.length, "bars", { pairs })
		for (const part of ["lineColor", "fillOpacity", "lineSaturation", "fillPattern", "lineDash", "lineWidth"] as const)
			cfg = withIntervalsPartPicked(cfg, part, { plan, theme })
		return {
			...cfg,
			colorSlots: {
				...cfg.colorSlots,
				intervalLine: {
					...cfg.colorSlots!.intervalLine!,
					hue: { kind: "categorical", colors: { "0": "#000000", "1": "#111111", "2": "#222222" }, stackMode: "stack" },
				},
			},
			opacitySlots: {
				...cfg.opacitySlots,
				intervalFill: { ...cfg.opacitySlots!.intervalFill!, opacity: { kind: "categorical", overrides: { "2": 0.5 } } },
			},
			saturationSlots: {
				...cfg.saturationSlots,
				intervalLine: { ...cfg.saturationSlots!.intervalLine!, range: { min: 0.1, max: 0.9, overrides: { "1": 0.2 } } },
			},
			pattern: {
				...cfg.pattern!,
				intervalOverrides: { "0": 1, "2": 3 },
				intervalInkColors: { "2": "#ff0000" },
				intervalLineDashOverrides: { "1": 2 },
			},
			shape: { ...cfg.shape!, intervalLineWidthByValue: { "0": 9, "2": 1 } },
		}
	}

	it("removing an interval drops its picks and moves the later ones up with it", () => {
		const cfg = withIntervalPairRemoved(picked(pairsOf(3)), 1)
		expect(cfg.interval?.pairs).toEqual([pairsOf(3)[0], pairsOf(3)[2]])
		const hue = cfg.colorSlots?.intervalLine?.hue
		expect(hue?.kind === "categorical" ? hue.colors : null).toEqual({ "0": "#000000", "1": "#222222" })
		const op = cfg.opacitySlots?.intervalFill?.opacity
		expect(op?.kind === "categorical" ? op.overrides : null).toEqual({ "1": 0.5 })
		expect(cfg.saturationSlots?.intervalLine?.range?.overrides).toEqual({})
		expect(cfg.pattern?.intervalOverrides).toEqual({ "0": 1, "1": 3 })
		expect(cfg.pattern?.intervalInkColors).toEqual({ "1": "#ff0000" })
		expect(cfg.pattern?.intervalLineDashOverrides).toEqual({})
		expect(cfg.shape?.intervalLineWidthByValue).toEqual({ "0": 9, "1": 1 })
	})

	it("a part varying by anything else is untouched", () => {
		const cfg: ChannelConfigs = {
			...EMPTY_CHANNEL_CONFIGS,
			interval: { pairs: pairsOf(3) },
			colorSlots: {
				intervalLine: {
					field: "group",
					singleColor: "#000000",
					hue: { kind: "categorical", colors: { "0": "#ff0000" }, stackMode: "stack" },
				},
			},
		}
		expect(withIntervalPairRemoved(cfg, 0).colorSlots).toBe(cfg.colorSlots)
	})

	it("a rewritten list: a pair still there keeps its picks wherever it moved; an edited one keeps its slot's", () => {
		const [a, b, c] = pairsOf(3) as [IntervalPair, IntervalPair, IntervalPair]
		// Reordered: c first, a second, b gone.
		expect([...intervalPairMoves([a, b, c], [c, a])]).toEqual([
			[2, 0],
			[0, 1],
		])
		// Edited side: no exact match, the slot keeps its own.
		const edited = { from: "lo1", to: "hi2" }
		expect([...intervalPairMoves([a, b], [edited, b])]).toEqual([
			[1, 1],
			[0, 0],
		])
		const moved = withIntervalsRekeyed(picked([a, b, c]), intervalPairMoves([a, b, c], [c, a]))
		expect(moved.shape?.intervalLineWidthByValue).toEqual({ "1": 9, "0": 1 })
	})

	it("renaming a From / To variable changes only the shown name — the picks stay keyed by slot", () => {
		const cfg = picked(pairsOf(2))
		const renamed = renameFieldInConfigs(
			{
				encodings: { ...emptyEncodings(), x: { field: "group" }, y: { field: "mid" } },
				fieldTypeOverrides: {},
				channelConfigs: cfg,
			},
			Object.entries(TYPES).map(([name, inferredType]) => ({ name, inferredType })),
			"lo1",
			"low_one"
		)
		expect(renamed.channelConfigs.interval?.pairs?.[0]).toEqual({ from: "low_one", to: "hi1" })
		expect(renamed.channelConfigs.colorSlots?.intervalLine).toEqual(cfg.colorSlots?.intervalLine)
		expect(renamed.channelConfigs.pattern?.intervalOverrides).toEqual(cfg.pattern?.intervalOverrides)
		const plan = resolveIntervalPlan(
			SCATTER,
			{ ...emptyEncodings(), x: { field: "group" }, y: { field: "mid" } },
			renamed.channelConfigs,
			(n) => (n === "low_one" ? "quantitative" : typeOf(n))
		)
		expect(intervalLevels(plan).map((l) => l.label)).toEqual(["low_one – hi1", "lo2 – hi2"])
	})

	it("a mark's stand-in row carries its interval's key", () => {
		expect(intervalRow({ a: 1 }, 2)).toEqual({ a: 1, [INTERVALS_KEY]: "2" })
	})
})

describe("Intervals — a settings patch picks as the panels do", () => {
	const fields = Object.entries(TYPES).map(([name, type]) => ({ name, type }))
	const rows = [
		{ group: "A", series: "s", month: "2020-01-01", mid: "5", lo1: "4", hi1: "6", lo2: "3", hi2: "7", lo3: "2", hi3: "8" },
		{ group: "B", series: "s", month: "2020-02-01", mid: "6", lo1: "5", hi1: "7", lo2: "4", hi2: "8", lo3: "3", hi3: "9" },
	]
	const visual = (): Visual => {
		const draft = newVisualDraft(theme)
		return {
			id: "v",
			name: "v",
			folderId: null,
			datasetId: "d",
			createdAtVersionId: null,
			...draft,
			encodings: { ...draft.encodings, x: { field: "group" }, y: { field: "mid" } },
			channelConfigs: { ...draft.channelConfigs, interval: { pairs: pairsOf(2), drawAs: "bars" } },
			thumbnail: null,
			createdAt: 1,
			updatedAt: 1,
		}
	}
	const deps = { theme, fields, rows, mintId: (at: string) => `id-${at}` }

	it("a sent marker is the panel's pick, keeping what the patch brings of its own", () => {
		const r = applySettings(
			visual(),
			{
				channelConfigs: {
					colorSlots: {
						intervalLine: { measureSource: "intervals", hue: { kind: "categorical", colors: { "1": "#ff0000" } } },
					},
					shape: { intervalLineWidthMeasureSource: "intervals", intervalLineWidthByValue: { "0": 5 } },
					pattern: { intervalFieldSource: "intervals" },
				},
			},
			deps
		)
		expect(r.problems).toEqual([])
		const cc = r.visual.channelConfigs
		const plan = planOf(2, "bars")
		const direct = withIntervalsPartPicked(visual().channelConfigs, "lineColor", { plan, theme })
		expect(cc.colorSlots?.intervalLine).toMatchObject({
			field: null,
			measureSource: "intervals",
			palette: direct.colorSlots?.intervalLine?.palette,
		})
		const hue = cc.colorSlots?.intervalLine?.hue
		expect(hue?.kind === "categorical" ? hue.colors : null).toEqual({ "1": "#ff0000" })
		expect(cc.shape).toMatchObject({ intervalLineWidthMeasureSource: "intervals", intervalLineWidthByValue: { "0": 5 } })
		expect(cc.pattern).toMatchObject({ intervalFieldSource: "intervals", intervalField: null })
	})

	it("a field sent to a part holding it replaces it; the marker anywhere else is refused", () => {
		const held = applySettings(
			visual(),
			{ channelConfigs: { opacitySlots: { intervalLine: { measureSource: "intervals" } } } },
			deps
		).visual
		expect(intervalsPartSourceOf(held.channelConfigs, "lineOpacity")).toBe(true)
		const replaced = applySettings(
			held,
			{ channelConfigs: { opacitySlots: { intervalLine: { field: "group" } } } },
			deps
		).visual
		expect(intervalsPartSourceOf(replaced.channelConfigs, "lineOpacity")).toBe(false)
		expect(replaced.channelConfigs.opacitySlots?.intervalLine?.field).toBe("group")
		const refused = applySettings(
			visual(),
			{ channelConfigs: { colorSlots: { line: { measureSource: "intervals" } } } },
			deps
		)
		expect(refused.problems.map((p) => p.path)).toEqual(["channelConfigs.colorSlots.line.measureSource"])
	})

	it("sent pairs carry each interval's picks with it", () => {
		const held = applySettings(
			visual(),
			{
				channelConfigs: {
					colorSlots: {
						intervalLine: { measureSource: "intervals", hue: { kind: "categorical", colors: { "0": "#000000", "1": "#ffffff" } } },
					},
				},
			},
			deps
		).visual
		const swapped = applySettings(
			held,
			{ channelConfigs: { interval: { pairs: [pairsOf(2)[1], pairsOf(2)[0]] } } },
			deps
		).visual
		const hue = swapped.channelConfigs.colorSlots?.intervalLine?.hue
		expect(hue?.kind === "categorical" ? hue.colors : null).toEqual({ "1": "#000000", "0": "#ffffff" })
	})

	it("a chart spec says when a pick changes nothing yet", () => {
		const r = composeVisual(
			{
				datasetId: "d",
				folderId: null,
				encodings: { x: "group", y: "mid" },
				settings: {
					channelConfigs: {
						interval: { pairs: pairsOf(1) },
						colorSlots: { intervalLine: { measureSource: "intervals" } },
					},
				},
			},
			{ theme, fields }
		)
		expect(r.warnings.join(" ")).toMatch(/"lineColor" varies by "intervals"/)
	})
})

const ALL: readonly IntervalsPart[] = INTERVALS_PARTS
it("every part has a stored marker of its own", () => {
	const cfg = { ...EMPTY_CHANNEL_CONFIGS, interval: { pairs: pairsOf(2) } }
	const plan = planOf(2, "bars")
	const seen = new Set<string>()
	for (const part of ALL) {
		const next = withIntervalsPartPicked(cfg, part, { plan, theme })
		for (const other of ALL) if (other !== part) expect(intervalsPartSourceOf(next, other), `${part}/${other}`).toBe(false)
		seen.add(part)
	}
	expect(seen.size).toBe(11)
})
