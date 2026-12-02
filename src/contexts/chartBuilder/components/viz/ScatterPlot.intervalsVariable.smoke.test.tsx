import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import {
	DEFAULT_AXIS_CONFIG,
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	DEFAULT_DATA_LABELS_CONFIG,
	DEFAULT_PATTERN_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type IntervalPair,
	type StoredIntervalDrawAs,
} from "../../lib/channelConfig"
import { INTERVALS_KEY } from "../../lib/intervalsVariable"
import { DEFAULT_LABELS_CONFIG, DEFAULT_TOOLTIP_CONFIG } from "../../lib/labelsConfig"
import { emptyDataLabelsEncodings, emptyEncodings, type Encodings, type FieldType } from "../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDataLabelsConfigAtom,
	currentDataLabelsEncodingsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentTooltipConfigAtom,
	hoveredLegendEntryAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "../../store/atoms"

import { ScatterPlot } from "./ScatterPlot"

/** "Intervals" (lib/intervalsVariable) in the interval layer: each interval
 *  of a row draws through its own stand-in, so a part varying by Intervals
 *  gives each interval its own look — in every Draw as — and an untouched
 *  chart draws exactly as before. */

const DATASET_ID = "ds-intervals-variable"
const INNER = { x0: 100, y0: 50, x1: 500, y1: 350 }

const FIELDS: Record<string, FieldType> = {
	group: "categorical",
	series: "categorical",
	mid: "quantitative",
	lo1: "quantitative",
	hi1: "quantitative",
	lo2: "quantitative",
	hi2: "quantitative",
}
const ROWS = [
	{ group: "A", series: "s", mid: "5", lo1: "4", hi1: "6", lo2: "2", hi2: "8" },
	{ group: "B", series: "s", mid: "6", lo1: "5", hi1: "7", lo2: "3", hi2: "9" },
	{ group: "C", series: "s", mid: "4", lo1: "3", hi1: "5", lo2: "1", hi2: "7" },
]
const TWO: Array<[string, string]> = [
	["lo1", "hi1"],
	["lo2", "hi2"],
]

const mount = (opts: {
	pairs?: Array<[string, string]>
	drawAs?: StoredIntervalDrawAs
	band?: boolean
	configs?: Partial<ChannelConfigs>
	hovered?: { field: string; value: string }
}) => {
	installInMemoryLocalStorage()
	const encodings: Encodings = {
		...emptyEncodings(),
		x: { field: "group" },
		y: { field: "mid" },
		...(opts.band ? { connection: { field: "series" } } : {}),
	}
	const ds = buildDataset({
		id: DATASET_ID,
		name: "iv",
		fields: Object.entries(FIELDS).map(([name, inferredType]) => ({ name, inferredType })),
		rows: ROWS,
	})
	const configs: ChannelConfigs = {
		...EMPTY_CHANNEL_CONFIGS,
		...opts.configs,
		interval: {
			pairs: (opts.pairs ?? TWO).map(([from, to]): IntervalPair => ({ from, to })),
			...(opts.drawAs ? { drawAs: opts.drawAs } : {}),
		},
	}
	const init = (snap: TestStore) => {
		snap.set(loadedDatasetsAtom, { [DATASET_ID]: ds })
		snap.set(currentDatasetIdAtom, DATASET_ID)
		snap.set(previewVersionIdAtom, null)
		snap.set(currentEncodingsAtom, encodings)
		snap.set(currentChannelConfigsAtom, configs)
		snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
		snap.set(currentDataLabelsConfigAtom, DEFAULT_DATA_LABELS_CONFIG)
		snap.set(currentDataLabelsEncodingsAtom, emptyDataLabelsEncodings())
		snap.set(currentFieldOverridesAtom, {})
		snap.set(currentFieldLevelOrdersAtom, {})
		snap.set(currentTooltipConfigAtom, { ...DEFAULT_TOOLTIP_CONFIG, visibleFields: [] })
		if (opts.hovered) snap.set(hoveredLegendEntryAtom, opts.hovered)
	}
	const { container } = render(
		<TestProvider initializeState={init}>
			<div style={{ width: 600, height: 400 }}>
				<ScatterPlot inner={INNER} />
			</div>
		</TestProvider>
	)
	return container
}

afterEach(cleanup)

const RED = "#ff0000"
const BLUE = "#0000ff"
/** A part's color slot varying by Intervals, interval 1 red, 2 blue. */
const byIntervals = (key: "intervalFill" | "intervalLine"): Partial<ChannelConfigs> => ({
	colorSlots: {
		[key]: {
			field: null,
			measureSource: "intervals",
			singleColor: "#999999",
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { "0": RED, "1": BLUE } },
			palette: ["#111111", "#222222"],
		},
	},
})
const strokeOf = (el: Element | null | undefined) => el?.getAttribute("stroke")?.toLowerCase() ?? null
const fillOf = (el: Element | null | undefined) => el?.getAttribute("fill")?.toLowerCase() ?? null

describe("a band: one shape per series per interval, each its own", () => {
	it("color, opacity and pattern reach the right band", () => {
		const c = mount({
			band: true,
			configs: {
				...byIntervals("intervalFill"),
				opacitySlots: {
					intervalFill: {
						field: null,
						level: 0.3,
						measureSource: "intervals",
						opacity: { kind: "categorical", overrides: { "0": 0.8, "1": 0.2 } },
					},
				},
				pattern: {
					...DEFAULT_PATTERN_CONFIG,
					intervalField: null,
					intervalFieldSource: "intervals",
					intervalOverrides: { "0": 1 },
				},
			},
		})
		const inner = c.querySelector("polygon[data-interval-role='innerBand']")
		const outer = c.querySelector("polygon[data-interval-role='outerBand']")
		// The inner band's pattern tiles its own fill; the outer stays plain.
		expect(fillOf(inner)).toMatch(/^url\(#vc-pat-/)
		expect(fillOf(inner)).toContain("ff0000")
		expect(fillOf(outer)).toBe(BLUE)
		expect(inner?.getAttribute("fill-opacity")).toBe("0.8")
		expect(outer?.getAttribute("fill-opacity")).toBe("0.2")
	})

	it("a legend entry of Intervals lights its band and fades the other", () => {
		const c = mount({ band: true, configs: byIntervals("intervalFill"), hovered: { field: INTERVALS_KEY, value: "1" } })
		expect(Number(c.querySelector("polygon[data-interval-role='outerBand']")?.getAttribute("opacity"))).toBe(1)
		expect(Number(c.querySelector("polygon[data-interval-role='innerBand']")?.getAttribute("opacity"))).toBeLessThan(1)
	})

	it("untouched: drawn as before — one opacity on the series' group, none per polygon", () => {
		const c = mount({ band: true })
		const polys = [...c.querySelectorAll("polygon[data-interval-role]")]
		expect(polys).toHaveLength(2)
		for (const p of polys) expect(p.hasAttribute("opacity")).toBe(false)
		expect(polys[0]?.parentElement?.getAttribute("opacity")).toBe("1")
		expect(fillOf(polys[0])).toBe(fillOf(polys[1]))
	})
})

describe("error bars: a thick and a thin bar, each its own", () => {
	const roleEl = (c: HTMLElement, role: string) =>
		c.querySelector(`[data-interval-mark='errorBars'] [data-interval-role='${role}']`)

	it("thickness by Intervals replaces the role factor: the thick bar's 2.5 × is its untouched level", () => {
		const untouched = mount({})
		expect([roleEl(untouched, "thick"), roleEl(untouched, "thin")].map((e) => e?.getAttribute("stroke-width"))).toEqual([
			"7.5",
			"3",
		])
		cleanup()
		const picked = mount({ configs: { shape: { ...EMPTY_SHAPE, intervalLineWidthMeasureSource: "intervals", intervalLineWidthField: null, intervalLineWidthByValue: {} } } })
		expect([roleEl(picked, "thick"), roleEl(picked, "thin")].map((e) => e?.getAttribute("stroke-width"))).toEqual([
			"7.5",
			"3",
		])
		cleanup()
		const edited = mount({
			configs: {
				shape: {
					...EMPTY_SHAPE,
					intervalLineWidthMeasureSource: "intervals",
					intervalLineWidthField: null,
					intervalLineWidthByValue: { "0": 2, "1": 6 },
				},
			},
		})
		expect([roleEl(edited, "thick"), roleEl(edited, "thin")].map((e) => e?.getAttribute("stroke-width"))).toEqual([
			"2",
			"6",
		])
	})

	it("color by Intervals: each bar its own stroke; untouched, the row's group carries one", () => {
		const c = mount({ configs: byIntervals("intervalLine") })
		expect(strokeOf(roleEl(c, "thick"))).toBe(RED)
		expect(strokeOf(roleEl(c, "thin"))).toBe(BLUE)
		expect(c.querySelector("[data-interval-mark='errorBars']")?.hasAttribute("stroke")).toBe(false)
		cleanup()
		const untouched = mount({})
		const row = untouched.querySelector("[data-interval-mark='errorBars']")
		expect(row?.hasAttribute("stroke")).toBe(true)
		expect(roleEl(untouched, "thick")?.hasAttribute("stroke")).toBe(false)
	})

	it("a lapsed pick (one interval) draws as unmapped: the part's single color", () => {
		const c = mount({ pairs: [["lo1", "hi1"]], configs: byIntervals("intervalLine") })
		expect(strokeOf(c.querySelector("[data-interval-mark='errorBars']"))).toBe("#999999")
	})
})

describe("a box: its body apart from its whiskers", () => {
	it("the body's outline and median in its interval's line, the whiskers in theirs", () => {
		const c = mount({
			drawAs: "box",
			configs: {
				...byIntervals("intervalLine"),
				shape: {
					...EMPTY_SHAPE,
					intervalLineWidthMeasureSource: "intervals",
					intervalLineWidthField: null,
					intervalLineWidthByValue: { "0": 2, "1": 0.5 },
				},
			},
		})
		const box = c.querySelector("[data-interval-mark='box']")
		const rect = box?.querySelector("rect")
		expect(strokeOf(rect)).toBe(RED)
		const lines = [...(box?.querySelectorAll("line") ?? [])]
		const blue = lines.filter((l) => strokeOf(l) === BLUE)
		// Two stems and two caps.
		expect(blue).toHaveLength(4)
		expect(blue[0]?.parentElement?.getAttribute("stroke-width")).toBe("0.5")
		// The median: the body's line, 1.5 × its thickness.
		const median = lines.find((l) => strokeOf(l) === RED)
		expect(median?.getAttribute("stroke-width")).toBe("3")
	})

	it("untouched: one look, as before (no whisker style of their own)", () => {
		const c = mount({ drawAs: "box" })
		const box = c.querySelector("[data-interval-mark='box']")
		const strokes = new Set([...(box?.querySelectorAll("line, rect") ?? [])].map((e) => strokeOf(e)))
		expect(strokes.size).toBe(1)
	})
})

describe("ticks and bars", () => {
	it("Ticks: the open / close ticks in one interval's line, the high–low line in the other's", () => {
		const c = mount({ drawAs: "ticks", configs: byIntervals("intervalLine") })
		const mark = c.querySelector("[data-interval-mark='ticks']")
		const openClose = mark?.querySelector("[data-interval-role='openClose']")
		const line = mark?.querySelector("[data-interval-role='line']")
		expect(strokeOf(openClose?.parentElement)).toBe(RED)
		expect(strokeOf(line?.parentElement)).toBe(BLUE)
	})

	it("Bars: each bar its own fill", () => {
		const c = mount({ drawAs: "bars", configs: byIntervals("intervalFill") })
		const rects = [...(c.querySelector("[data-interval-mark='bars']")?.querySelectorAll("rect") ?? [])]
		expect(new Set(rects.map(fillOf))).toEqual(new Set([RED, BLUE]))
	})
})

describe("an interval Box replaces the computed box on its measure axis", () => {
	/** The computed overlay's bodies: rects with a fill opacity outside the
	 *  interval layer. */
	const computedBoxes = (c: HTMLElement) =>
		[...c.querySelectorAll("rect[fill-opacity]")].filter((r) => r.closest("[data-interval-layer]") === null)

	it("the axis's switched-on box draws nothing under an interval Box, and draws beside error bars", () => {
		const on: Partial<ChannelConfigs> = {
			y: {
				...DEFAULT_AXIS_CONFIG,
				distributionOverlay: { ...DEFAULT_DISTRIBUTION_OVERLAY_CONFIG, showBoxPlot: true },
			},
		}
		const box = mount({ drawAs: "box", configs: on })
		expect(computedBoxes(box)).toHaveLength(0)
		expect(box.querySelectorAll("[data-interval-mark='box']").length).toBeGreaterThan(0)
		cleanup()
		const bars = mount({ drawAs: "errorBars", configs: on })
		expect(computedBoxes(bars).length).toBeGreaterThan(0)
	})
})

/** A shape config with nothing but what the tests set. */
const EMPTY_SHAPE = { overrides: {}, outlineColor: "#ffffff", outlineWidth: 1 }
