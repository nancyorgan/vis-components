import { describe, expect, it } from "vitest"
import type { ChannelConfigs } from "./channelConfig"
import {
	INTERVAL_PAIR_OPTION_VALUE,
	intervalPairsMapped,
	intervalSettingsEffects,
	withIntervalDrawAs,
	withIntervalDrawAsCleared,
	withIntervalSummary,
	withIntervalPairAdded,
	withIntervalPairRemoved,
	withIntervalPairSide,
	withIntervalPairsEntered,
	withIntervalWidth,
	withSingleInterval,
	type IntervalDraft,
} from "./intervalEncoding"
import { LIGHT_THEME_BASE } from "./systemThemes"
import { axisConfigFromTheme } from "./themeConfig"
import { emptyEncodings, type Encodings, type FieldType, type Visual } from "./types"
import { newVisualDraft } from "./visualDefaults"

const theme = LIGHT_THEME_BASE
const enc = (over: Partial<Encodings> = {}): Encodings => ({ ...emptyEncodings(), ...over })
const draft = (encodings: Encodings, configs: ChannelConfigs = {}): IntervalDraft => ({ encodings, configs })

describe("the Interval row's two shapes are exclusive", () => {
	it("the sentinel is no field name and not — none —", () => {
		expect(INTERVAL_PAIR_OPTION_VALUE).not.toBe("")
		expect(INTERVAL_PAIR_OPTION_VALUE.startsWith("__")).toBe(true)
	})
	it("a single variable clears the pairs and keeps the Draw-as pick", () => {
		const next = withSingleInterval(
			draft(enc({ y: { field: "v" } }), { interval: { pairs: [{ from: "a", to: "b" }], drawAs: "box" } }),
			"se"
		)
		expect(next.encodings.interval.field).toBe("se")
		expect(next.configs.interval).toEqual({ drawAs: "box" })
		expect(intervalPairsMapped(next.configs)).toBe(false)
	})
	it("— none — clears both; an empty interval config is removed", () => {
		const next = withSingleInterval(
			draft(enc({ interval: { field: "se" } }), { interval: { pairs: [{ from: null, to: null }] } }),
			null
		)
		expect(next.encodings.interval.field).toBeNull()
		expect("interval" in next.configs).toBe(false)
	})
	it("a single variable with no pairs leaves the configs as they were", () => {
		const configs: ChannelConfigs = { defaultFill: "#123456" }
		expect(withSingleInterval(draft(enc(), configs), "se").configs).toBe(configs)
	})
	it("entering Two variables… clears the single and seeds one empty pair", () => {
		const next = withIntervalPairsEntered(draft(enc({ interval: { field: "se" } })))
		expect(next.encodings.interval.field).toBeNull()
		expect(next.configs.interval?.pairs).toEqual([{ from: null, to: null }])
		expect(intervalPairsMapped(next.configs)).toBe(true)
	})
	it("already on pairs: unchanged", () => {
		const configs: ChannelConfigs = { interval: { pairs: [{ from: "a", to: "b" }] } }
		const d = draft(enc(), configs)
		const next = withIntervalPairsEntered(d)
		expect(next.configs).toBe(configs)
		expect(next.encodings).toBe(d.encodings)
	})
})

describe("pair edits", () => {
	const two: ChannelConfigs = {
		interval: { pairs: [{ from: "open", to: "close" }, { from: "low", to: null }], drawAs: "ticks" },
	}
	it("sets one side, keeping the order given (never sorted)", () => {
		const next = withIntervalPairSide(two, 1, "to", "high")
		expect(next.interval?.pairs).toEqual([
			{ from: "open", to: "close" },
			{ from: "low", to: "high" },
		])
		const reversed = withIntervalPairSide(next, 0, "from", "zeta")
		expect(reversed.interval?.pairs?.[0]).toEqual({ from: "zeta", to: "close" })
		expect(reversed.interval?.drawAs).toBe("ticks")
	})
	it("picking the other side's variable moves it", () => {
		const next = withIntervalPairSide(two, 0, "from", "close")
		expect(next.interval?.pairs?.[0]).toEqual({ from: "close", to: null })
		const back = withIntervalPairSide(two, 0, "to", "open")
		expect(back.interval?.pairs?.[0]).toEqual({ from: null, to: "open" })
	})
	it("clearing a side leaves the other", () => {
		expect(withIntervalPairSide(two, 0, "to", null).interval?.pairs?.[0]).toEqual({ from: "open", to: null })
	})
	it("an index with no pair is a no-op", () => {
		expect(withIntervalPairSide(two, 5, "from", "x")).toBe(two)
		expect(withIntervalPairSide({}, 0, "from", "x")).toEqual({})
	})
	it("adds empty pairs up to three", () => {
		const three = withIntervalPairAdded(two)
		expect(three.interval?.pairs).toHaveLength(3)
		expect(three.interval?.pairs?.[2]).toEqual({ from: null, to: null })
		expect(withIntervalPairAdded(three)).toBe(three)
		expect(withIntervalPairAdded({}).interval?.pairs).toEqual([{ from: null, to: null }])
	})
	it("removes a pair; the rest keep their order", () => {
		const three = withIntervalPairSide(withIntervalPairAdded(two), 2, "from", "x")
		expect(withIntervalPairRemoved(three, 0).interval?.pairs).toEqual([
			{ from: "low", to: null },
			{ from: "x", to: null },
		])
		expect(withIntervalPairRemoved(three, 9)).toBe(three)
		expect(withIntervalPairRemoved(three, -1)).toBe(three)
	})
	it("removing the last pair drops the list; the Draw-as pick stays", () => {
		const one: ChannelConfigs = { interval: { pairs: [{ from: "a", to: "b" }], drawAs: "bars" } }
		expect(withIntervalPairRemoved(one, 0).interval).toEqual({ drawAs: "bars" })
		const bare: ChannelConfigs = { interval: { pairs: [{ from: "a", to: "b" }] } }
		expect("interval" in withIntervalPairRemoved(bare, 0)).toBe(false)
	})
	it("stores the Draw-as pick", () => {
		expect(withIntervalDrawAs({}, "segment").interval).toEqual({ drawAs: "segment" })
		expect(withIntervalDrawAs(two, "box").interval?.pairs).toBe(two.interval?.pairs)
	})
	it("clears the Draw-as pick back to the untouched default", () => {
		expect(withIntervalDrawAsCleared({ interval: { pairs: [{ from: "a", to: "b" }], drawAs: "box" } })).toEqual({
			interval: { pairs: [{ from: "a", to: "b" }] },
		})
		expect("interval" in withIntervalDrawAsCleared({ interval: { drawAs: "box" } })).toBe(false)
		const none: ChannelConfigs = { interval: { pairs: [{ from: "a", to: "b" }] } }
		expect(withIntervalDrawAsCleared(none)).toBe(none)
	})
})

describe("withIntervalSummary", () => {
	it("writes pairs in their slots, in the order given, then the Draw as", () => {
		const out = withIntervalSummary(
			draft(enc({ x: { field: "cat" }, interval: { field: "stale" } })),
			{
				pairs: [
					{ from: "q1", to: "q3" },
					{ from: "min", to: "max" },
				],
			},
			"box"
		)
		expect(out.encodings.interval).toEqual({ field: null })
		expect(out.configs.interval).toEqual({
			pairs: [
				{ from: "q1", to: "q3" },
				{ from: "min", to: "max" },
			],
			drawAs: "box",
		})
	})
	it("writes a ± variable as the single interval, clearing any pairs", () => {
		const out = withIntervalSummary(draft(enc(), { interval: { pairs: [{ from: "a", to: "b" }] } }), {
			amount: "margin",
		})
		expect(out.encodings.interval).toEqual({ field: "margin" })
		expect(out.configs.interval).toBeUndefined()
	})
	it("stops at three pairs, as + Add interval does, and leaves Draw as untouched when none is given", () => {
		const pairs = ["a", "b", "c", "d"].map((p) => ({ from: `${p}_lo`, to: `${p}_hi` }))
		expect(withIntervalSummary(draft(enc()), { pairs }).configs.interval).toEqual({ pairs: pairs.slice(0, 3) })
	})
})

describe("withIntervalWidth", () => {
	it("seeds an absent axis config from the theme", () => {
		const next = withIntervalWidth({}, "y", 1.5, theme)
		expect(next.y).toEqual({
			...axisConfigFromTheme(theme, "y"),
			distributionOverlay: { ...axisConfigFromTheme(theme, "y").distributionOverlay, boxWidthScale: 1.5 },
		})
	})
	it("keeps what the axis already stores", () => {
		const base = axisConfigFromTheme(theme, "x")
		const configs: ChannelConfigs = {
			x: { ...base, min: 3, distributionOverlay: { ...base.distributionOverlay, showBoxPlot: true } },
		}
		const next = withIntervalWidth(configs, "x", 0.5, theme)
		expect(next.x?.min).toBe(3)
		expect(next.x?.distributionOverlay.showBoxPlot).toBe(true)
		expect(next.x?.distributionOverlay.boxWidthScale).toBe(0.5)
		expect(next.y).toBeUndefined()
	})
})

describe("intervalSettingsEffects", () => {
	const TYPES: Record<string, FieldType> = { cat: "categorical", v: "quantitative", lo: "quantitative", hi: "quantitative", se: "quantitative" }
	const typeOf = (f: string) => TYPES[f]
	const visual = (encodings: Encodings, channelConfigs: ChannelConfigs): Visual =>
		({ ...newVisualDraft(theme), id: "v", name: "", encodings, channelConfigs }) as unknown as Visual
	it("sent pairs clear the single ± variable", () => {
		const prev = visual(enc({ x: { field: "cat" }, interval: { field: "se" } }), {})
		const next = visual(prev.encodings, { interval: { pairs: [{ from: "lo", to: "hi" }] } })
		const out = intervalSettingsEffects(prev, next, typeOf)
		expect(out.problems).toEqual([])
		expect(out.visual.encodings.interval.field).toBeNull()
	})
	it("an empty pair list sent leaves the single variable", () => {
		const prev = visual(enc({ interval: { field: "se" } }), {})
		const next = visual(prev.encodings, { interval: { pairs: [] } })
		expect(intervalSettingsEffects(prev, next, typeOf).visual.encodings.interval.field).toBe("se")
	})
	it("refuses more than three pairs, unknown and non-quantitative variables, and a pair to itself", () => {
		const prev = visual(enc({ x: { field: "cat" } }), {})
		const next = visual(prev.encodings, {
			interval: {
				pairs: [
					{ from: "lo", to: "hi" },
					{ from: "nope", to: "cat" },
					{ from: "lo", to: "lo" },
					{ from: null, to: null },
				],
			},
		})
		const paths = intervalSettingsEffects(prev, next, typeOf).problems.map((p) => p.path)
		expect(paths).toEqual([
			"channelConfigs.interval.pairs",
			"channelConfigs.interval.pairs[1].from",
			"channelConfigs.interval.pairs[1].to",
			"channelConfigs.interval.pairs[2]",
		])
	})
	it("pairs not sent (same list) aren't checked again", () => {
		const configs: ChannelConfigs = { interval: { pairs: [{ from: "nope", to: "hi" }] } }
		const prev = visual(enc({ x: { field: "cat" } }), configs)
		const next = visual(prev.encodings, { interval: { ...configs.interval, drawAs: "bars" } })
		expect(intervalSettingsEffects(prev, next, typeOf).problems).toEqual([])
	})
	it("a newly picked Draw as must fit the intervals", () => {
		const prev = visual(enc({ x: { field: "cat" }, y: { field: "v" }, interval: { field: "se" } }), {})
		const ok = visual(prev.encodings, { interval: { drawAs: "box" } })
		expect(intervalSettingsEffects(prev, ok, typeOf).problems).toEqual([])
		const segment = visual(prev.encodings, { interval: { drawAs: "segment" } })
		const [problem] = intervalSettingsEffects(prev, segment, typeOf).problems
		expect(problem.path).toBe("channelConfigs.interval.drawAs")
		expect(problem.message).toMatch(/Segment needs a From \/ To pair/)
		const lined = visual(enc({ x: { field: "cat" }, y: { field: "v" }, connection: { field: "cat" } }), {
			interval: { drawAs: "bars" },
		})
		expect(intervalSettingsEffects(prev, lined, typeOf).problems[0].message).toMatch(/always draws as a band/)
	})
	it("an unchanged Draw as isn't checked", () => {
		const configs: ChannelConfigs = { interval: { drawAs: "ticks" } }
		const prev = visual(enc({ x: { field: "cat" } }), configs)
		expect(intervalSettingsEffects(prev, visual(prev.encodings, configs), typeOf).problems).toEqual([])
	})
})
