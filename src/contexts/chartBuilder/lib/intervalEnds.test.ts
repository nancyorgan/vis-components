import { describe, expect, it } from "vitest"

import { DEFAULT_CATEGORICAL_HUE_CONFIG, type ChannelConfigs } from "./channelConfig"
import { ScatterMode } from "./chartModes/scatter"
import { intervalEndView } from "./intervalEndScales"
import {
	INTERVAL_ENDS_KEY,
	INTERVAL_ENDS_LABEL,
	INTERVAL_ENDS_OPTION_VALUE,
	intervalEndLevels,
	intervalEndRow,
	intervalEndsChannels,
	intervalEndsLapsed,
	intervalEndsLapsedHelp,
	intervalEndsOptions,
	intervalEndsPartLapsed,
	intervalEndsParts,
	intervalEndsPartSourceOf,
	withIntervalEndsPartPicked,
	withoutIntervalEndsPart,
	intervalEndsSourceForOptionValue,
	intervalEndsSourceOf,
	intervalEndsType,
	isIntervalEndsChannel,
	withIntervalEndsFields,
	withIntervalEndsPicked,
} from "./intervalEnds"
import { resolveIntervalPlan, type IntervalPlan, type IntervalSpec } from "./intervals"
import { applyAreaScale, applyHueScale } from "./scales"
import { LIGHT_THEME_BASE } from "./systemThemes"
import { emptyEncodings, type Encodings, type FieldType } from "./types"
import type { AestheticScales } from "../store/useAestheticScales"

const pair = (from: string, to: string, index = 0): IntervalSpec => ({ kind: "pair", index, from, to })
const plan = (drawAs: IntervalPlan["drawAs"], specs: IntervalSpec[]) => ({ drawAs, specs })
const SEGMENT = plan("segment", [pair("wait_2019", "wait_2024")])
const ENDS = { field: null, measureSource: "intervalEnds" as const }

const encodings = (over: Partial<Encodings> = {}): Encodings => ({ ...emptyEncodings(), ...over })

describe("intervalEndLevels", () => {
	it("the variables at the ends, From then To", () => {
		expect(intervalEndLevels(SEGMENT)).toEqual(["wait_2019", "wait_2024"])
	})

	it("several pairs: every distinct variable once, in pair order", () => {
		expect(
			intervalEndLevels(
				plan("segment", [pair("a", "b"), pair("b", "c", 1), pair("d", "a", 2)])
			)
		).toEqual(["a", "b", "c", "d"])
		expect(intervalEndLevels(plan("segment", [pair("a", "b"), pair("c", "d", 1)]))).toHaveLength(4)
	})

	it("none unless a Segment draws", () => {
		expect(intervalEndLevels(null)).toEqual([])
		for (const drawAs of ["errorBars", "box", "bars", "ticks", "band"] as const)
			expect(intervalEndLevels(plan(drawAs, [pair("a", "b")]))).toEqual([])
	})

	it("from a resolved plan: x + a pair drawn as Segment", () => {
		const types: Record<string, FieldType> = { clinic: "categorical", w19: "quantitative", w24: "quantitative" }
		const resolved = resolveIntervalPlan(
			ScatterMode,
			encodings({ x: { field: "clinic" } }),
			{ interval: { pairs: [{ from: "w19", to: "w24" }], drawAs: "segment" } },
			(f) => types[f]
		)
		expect(intervalEndLevels(resolved)).toEqual(["w19", "w24"])
	})
})

describe("the dropdown entry", () => {
	it("everything a point reads offers it while a Segment draws — not Pattern, Angle or Length", () => {
		const entry = [{ value: INTERVAL_ENDS_OPTION_VALUE, label: INTERVAL_ENDS_LABEL }]
		for (const ch of ["hue", "outlineHue", "opacity", "area", "shape", "saturation", "brightness"] as const)
			expect(intervalEndsOptions(ch, SEGMENT)).toEqual(entry)
		for (const part of ["outlineOpacity", "outlineSaturation", "outlineBrightness", "outlineWidth"] as const)
			expect(intervalEndsOptions(part, SEGMENT)).toEqual(entry)
		for (const ch of ["pattern", "angle", "length", "x", "connection", "facet"] as const)
			expect(intervalEndsOptions(ch, SEGMENT)).toEqual([])
		expect(intervalEndsOptions("hue", plan("bars", [pair("a", "b")]))).toEqual([])
		expect(intervalEndsOptions("hue", null)).toEqual([])
	})

	it("its option value maps back to the source, a field name to nothing", () => {
		expect(intervalEndsSourceForOptionValue(INTERVAL_ENDS_OPTION_VALUE)).toBe("intervalEnds")
		expect(intervalEndsSourceForOptionValue("wait_2019")).toBeNull()
		expect(intervalEndsSourceForOptionValue("")).toBeNull()
		expect(isIntervalEndsChannel("hue")).toBe(true)
		expect(isIntervalEndsChannel("outlineHue")).toBe(true)
		expect(isIntervalEndsChannel("pattern")).toBe(false)
	})
})

describe("gating", () => {
	const picked = encodings({ hue: ENDS, shape: { field: "region" }, area: ENDS })

	it("the channels varying the ends now: picked, while a Segment draws", () => {
		expect(intervalEndsSourceOf(picked.hue)).toBe(true)
		expect(intervalEndsSourceOf(picked.shape)).toBe(false)
		expect(intervalEndsChannels(picked, SEGMENT)).toEqual(["hue", "area"])
		expect(intervalEndsChannels(picked, plan("bars", [pair("a", "b")]))).toEqual([])
	})

	it("lapsed: picked, but no Segment draws — kept, changing nothing", () => {
		expect(intervalEndsLapsed(picked, "hue", SEGMENT)).toBe(false)
		expect(intervalEndsLapsed(picked, "hue", null)).toBe(true)
		expect(intervalEndsLapsed(picked, "shape", null)).toBe(false)
		expect(intervalEndsLapsedHelp("hue")).toMatch(/colors the two ends/)
		expect(intervalEndsLapsedHelp("area")).toMatch(/sizes the two ends/)
		expect(intervalEndsLapsedHelp("outlineHue")).toMatch(/colors the outline of the two ends/)
		expect(intervalEndsLapsedHelp("outlineWidth")).toMatch(/outline thickness of the two ends/)
	})

	it("Color and Shape read the levels as categories, Size by rank", () => {
		expect(intervalEndsType("hue")).toBe("categorical")
		expect(intervalEndsType("shape")).toBe("categorical")
		expect(intervalEndsType("area")).toBe("ordinal")
	})
})

describe("withIntervalEndsFields (the legend's view)", () => {
	it("keys the channels varying by it on the in-memory key, never stored", () => {
		const view = withIntervalEndsFields(encodings({ hue: ENDS, shape: ENDS }), SEGMENT)
		expect(view.hue).toEqual({ field: INTERVAL_ENDS_KEY, measureSource: "intervalEnds" })
		expect(view.shape?.field).toBe(INTERVAL_ENDS_KEY)
		// Idempotent, and the same object when nothing varies by it.
		expect(withIntervalEndsFields(view, SEGMENT)).toEqual(view)
		const plain = encodings({ hue: { field: "region" } })
		expect(withIntervalEndsFields(plain, SEGMENT)).toBe(plain)
		const lapsed = encodings({ hue: ENDS })
		expect(withIntervalEndsFields(lapsed, null)).toBe(lapsed)
	})
})

describe("withIntervalEndsPicked (the pick)", () => {
	it("stores the structured marker and clears the field", () => {
		const draft = { encodings: encodings({ shape: { field: "region" } }), configs: {} }
		const next = withIntervalEndsPicked(draft, "shape", LIGHT_THEME_BASE)
		expect(next.encodings.shape).toEqual({ field: null, measureSource: "intervalEnds" })
		expect(next.configs).toBe(draft.configs)
	})

	it("the Outline color: a leftover gradient is dropped for a categorical scale", () => {
		const next = withIntervalEndsPicked(
			{
				encodings: encodings({ outlineHue: { field: "score" } }),
				configs: { outlineHue: { kind: "quantitative", palette: "viridis" } } as unknown as ChannelConfigs,
			},
			"outlineHue",
			LIGHT_THEME_BASE
		)
		expect(next.encodings.outlineHue).toEqual({ field: null, measureSource: "intervalEnds" })
		expect(next.configs.outlineHue).toBeUndefined()
	})

	it("Color: a gradient left by a quantitative variable is stashed for a categorical scale", () => {
		const gradient: ChannelConfigs["hue"] = {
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
		const stash = { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { wait_2019: "#123456" } }
		const next = withIntervalEndsPicked(
			{
				encodings: encodings({ hue: { field: "score" } }),
				configs: { hue: gradient, hueCategoricalStash: stash } as ChannelConfigs,
			},
			"hue",
			LIGHT_THEME_BASE
		)
		expect(next.encodings.hue).toEqual({ field: null, measureSource: "intervalEnds" })
		expect(next.configs.hue).toEqual(stash)
		expect(next.configs.hueQuantStash).toEqual(gradient)
	})
})

describe("the point outline's own Vary by", () => {
	const LEVELS = intervalEndLevels(SEGMENT)
	const opts = { levels: LEVELS, theme: LIGHT_THEME_BASE }

	it("the pick stores the marker on the part, clears its field, and seeds as the menu does", () => {
		const start: ChannelConfigs = {
			opacitySlots: { border: { field: "region", level: 0.8 } },
			saturationSlots: { outline: { field: "region", level: 0.6 } },
			shape: { overrides: {}, outlineColor: "#fff", outlineWidth: 2, outlineWidthField: "region" },
		}
		const border = withIntervalEndsPartPicked(start, "outlineOpacity", opts).opacitySlots?.border
		expect(border).toEqual({
			field: null,
			level: 0.8,
			opacity: { kind: "categorical", overrides: {} },
			measureSource: "intervalEnds",
		})
		const sat = withIntervalEndsPartPicked(start, "outlineSaturation", opts).saturationSlots?.outline
		expect(sat).toMatchObject({
			field: null,
			level: 0.6,
			measureSource: "intervalEnds",
			range: { min: LIGHT_THEME_BASE.saturationMin, max: LIGHT_THEME_BASE.saturationMax },
		})
		const bri = withIntervalEndsPartPicked({}, "outlineBrightness", opts).brightnessSlots?.outline
		expect(bri).toMatchObject({ field: null, level: null, measureSource: "intervalEnds" })
		// The thickness: one entry per level at the single thickness.
		const shape = withIntervalEndsPartPicked(start, "outlineWidth", opts).shape
		expect(shape).toMatchObject({
			outlineWidthField: null,
			outlineWidthMeasureSource: "intervalEnds",
			outlineWidthByValue: { wait_2019: 2, wait_2024: 2 },
		})
	})

	it("which parts vary now, lapsing like the rows, and the pick undone", () => {
		let cfg: ChannelConfigs = {}
		for (const part of ["outlineOpacity", "outlineSaturation", "outlineBrightness", "outlineWidth"] as const)
			cfg = withIntervalEndsPartPicked(cfg, part, opts)
		expect(intervalEndsParts(cfg, SEGMENT)).toEqual([
			"outlineOpacity",
			"outlineSaturation",
			"outlineBrightness",
			"outlineWidth",
		])
		expect(intervalEndsParts(cfg, null)).toEqual([])
		expect(intervalEndsPartLapsed(cfg, "outlineWidth", null)).toBe(true)
		expect(intervalEndsPartLapsed(cfg, "outlineWidth", SEGMENT)).toBe(false)
		const undone = withoutIntervalEndsPart(cfg, "outlineOpacity")
		expect(intervalEndsPartSourceOf(undone, "outlineOpacity")).toBe(false)
		expect(undone.opacitySlots?.border?.opacity).toEqual(cfg.opacitySlots?.border?.opacity)
		expect(withoutIntervalEndsPart({}, "outlineWidth")).toEqual({})
		const noWidth = withoutIntervalEndsPart(cfg, "outlineWidth")
		expect(noWidth.shape?.outlineWidthMeasureSource).toBeUndefined()
	})
})

describe("intervalEndRow and intervalEndView", () => {
	const PALETTE = ["#aa0000", "#00aa00", "#0000aa"]
	const base: AestheticScales = {
		hue: null,
		outlineHue: null,
		saturation: null,
		brightness: null,
		opacity: null,
		area: null,
		shape: null,
		length: null,
		angle: null,
		pattern: null,
		colorSlots: {},
		opacitySlots: {},
	}
	const viewFor = (enc: Partial<Encodings>, configs: ChannelConfigs = {}) =>
		intervalEndView({
			plan: SEGMENT,
			levels: intervalEndLevels(SEGMENT),
			encodings: enc,
			channelConfigs: { categoricalPalette: PALETTE, ...configs },
			base,
		})

	it("a stand-in row carries its end's level beside the row's own values", () => {
		const row = intervalEndRow({ clinic: "A" }, "wait_2024")
		expect(row).toEqual({ clinic: "A", [INTERVAL_ENDS_KEY]: "wait_2024" })
	})

	it("the chart's own scales and configs when nothing varies by it, or no Segment draws", () => {
		const cfg = { categoricalPalette: PALETTE }
		const same = intervalEndView({ plan: SEGMENT, levels: ["a"], encodings: {}, channelConfigs: cfg, base })
		expect(same.scales).toBe(base)
		expect(same.configs).toBe(cfg)
		expect(
			intervalEndView({ plan: null, levels: [], encodings: { hue: ENDS }, channelConfigs: {}, base }).scales
		).toBe(base)
	})

	it("Color over the levels: the palette by level, a per-level pick winning", () => {
		const hue = viewFor({ hue: ENDS }, { hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { wait_2024: "#abcdef" } } }).scales.hue
		expect(hue?.field).toEqual({ name: INTERVAL_ENDS_KEY, type: "categorical" })
		const color = (level: string) => (hue ? applyHueScale(hue.scale, level, hue.field.type) : null)
		expect(color("wait_2019")).toBe(PALETTE[0])
		expect(color("wait_2024")).toBe("#abcdef")
	})

	it("the Outline color on its own palette, falling back to Color's", () => {
		const outline = viewFor(
			{ outlineHue: ENDS },
			{
				outlineHue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { wait_2019: "#123456" } },
				outlineCategoricalPalette: ["#999999", "#888888"],
			}
		).scales.outlineHue
		const color = (level: string) => (outline ? applyHueScale(outline.scale, level, "categorical") : null)
		expect(color("wait_2019")).toBe("#123456")
		expect(color("wait_2024")).toBe("#888888")
	})

	it("Shape cycles the glyphs by level unless picked; Size spreads by rank unless picked", () => {
		const scales = viewFor(
			{ shape: ENDS, area: ENDS },
			{ shape: { overrides: { wait_2024: 4 }, outlineColor: "#fff", outlineWidth: 1 }, area: { minRadius: 2, maxRadius: 10 } }
		).scales
		expect(scales.shape?.idx("wait_2019")).toBe(0)
		expect(scales.shape?.idx("wait_2024")).toBe(4)
		const r = (level: string) => (scales.area ? applyAreaScale(scales.area.scale, level, "ordinal") : null)
		expect(r("wait_2019")).toBe(2)
		expect(r("wait_2024")).toBe(10)
		expect(scales.hue).toBeNull()
	})

	it("Opacity, Saturation and Brightness of the fill: a level per variable", () => {
		const scales = viewFor(
			{ opacity: ENDS, saturation: ENDS, brightness: ENDS },
			{
				opacity: { kind: "categorical", overrides: { wait_2019: 0.4 } },
				saturation: { min: 0.1, max: 0.9, overrides: { wait_2024: 0.3 } },
			}
		).scales
		expect(scales.opacity?.scale("wait_2019")).toBe(0.4)
		expect(scales.saturation?.scale("wait_2024")).toBe(0.3)
		expect(scales.saturation?.scale("wait_2019")).toBe(0.1)
		expect(scales.brightness?.field.name).toBe(INTERVAL_ENDS_KEY)
	})

	it("the outline's parts: their slots read the key, over scales of the levels", () => {
		let cfg: ChannelConfigs = {}
		for (const part of ["outlineOpacity", "outlineSaturation", "outlineWidth"] as const)
			cfg = withIntervalEndsPartPicked(cfg, part, { levels: intervalEndLevels(SEGMENT), theme: LIGHT_THEME_BASE })
		cfg = {
			...cfg,
			opacitySlots: {
				border: { ...cfg.opacitySlots!.border!, opacity: { kind: "categorical", overrides: { wait_2024: 0.25 } } },
			},
			shape: { ...cfg.shape!, outlineWidthByValue: { wait_2019: 1, wait_2024: 5 } },
		}
		const view = viewFor({}, cfg)
		expect(view.configs.opacitySlots?.border?.field).toBe(INTERVAL_ENDS_KEY)
		expect(view.configs.saturationSlots?.outline?.field).toBe(INTERVAL_ENDS_KEY)
		expect(view.configs.shape?.outlineWidthField).toBe(INTERVAL_ENDS_KEY)
		expect(view.scales.opacitySlots.border?.scale("wait_2024")).toBe(0.25)
		expect(view.scales.saturationSlots?.outline?.field.name).toBe(INTERVAL_ENDS_KEY)
		// Never the stored configs.
		expect(cfg.opacitySlots?.border?.field).toBeNull()
	})
})
