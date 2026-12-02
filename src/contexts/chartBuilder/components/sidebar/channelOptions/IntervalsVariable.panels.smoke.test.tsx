import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { createElement } from "react"
import { afterEach, describe, expect, it } from "vitest"

import { buildDataset as buildDatasetFixture } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import {
	DEFAULT_AXIS_CONFIG,
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type IntervalPair,
	type StoredIntervalDrawAs,
} from "../../../lib/channelConfig"
import { INTERVALS_OPTION_VALUE, intervalsPartSourceOf, type IntervalsPart } from "../../../lib/intervalsVariable"
import { emptyEncodings, type EncodingChannel, type Encodings } from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "../../../store/atoms"

import { CHANNEL_PANELS } from "./channelPanels"

/** "Intervals" (lib/intervalsVariable) in every "Vary by" of the intervals'
 *  parts — Color, Opacity, Saturation, Brightness, Pattern (fill, dash) and
 *  Size (the line's thickness) — offered only with two or more intervals
 *  drawing the part, its levels named from the data in the same per-value
 *  controls a categorical variable gets; and a band's fill lists only what
 *  is constant along its series. */

const ID = "ds-intervals-panels"
const STRIP: Encodings = { ...emptyEncodings(), x: { field: "svc" }, y: { field: "median" } }
const BAND: Encodings = { ...STRIP, connection: { field: "series" } }

let store: TestStore | null = null

const mount = (
	channel: EncodingChannel,
	opts: { pairs: number; drawAs?: StoredIntervalDrawAs; encodings?: Encodings; more?: Partial<ChannelConfigs> }
) => {
	installInMemoryLocalStorage()
	const dataset = buildDatasetFixture({
		id: ID,
		name: "summary",
		filename: "summary.csv",
		fields: [
			{ name: "svc", inferredType: "categorical" },
			{ name: "median", inferredType: "quantitative" },
			{ name: "q1", inferredType: "quantitative" },
			{ name: "q3", inferredType: "quantitative" },
			{ name: "min", inferredType: "quantitative" },
			{ name: "max", inferredType: "quantitative" },
			{ name: "series", inferredType: "categorical" },
			{ name: "setting", inferredType: "categorical" },
			{ name: "tier", inferredType: "categorical" },
		],
		rows: [
			{ svc: "A", median: "4", q1: "3", q3: "6", min: "1", max: "8", series: "s", setting: "U", tier: "x" },
			{ svc: "B", median: "3", q1: "2", q3: "4", min: "1", max: "7", series: "s", setting: "U", tier: "y" },
			{ svc: "A", median: "5", q1: "4", q3: "7", min: "2", max: "9", series: "t", setting: "R", tier: "x" },
		],
	})
	const pairs: IntervalPair[] = [
		{ from: "q1", to: "q3" },
		{ from: "min", to: "max" },
	].slice(0, opts.pairs)
	const configs: ChannelConfigs = {
		...EMPTY_CHANNEL_CONFIGS,
		...opts.more,
		interval: { pairs, ...(opts.drawAs ? { drawAs: opts.drawAs } : {}) },
	}
	const init = (snap: TestStore) => {
		store = snap
		snap.set(loadedDatasetsAtom, { [ID]: dataset })
		snap.set(currentDatasetIdAtom, ID)
		snap.set(previewVersionIdAtom, null)
		snap.set(currentEncodingsAtom, opts.encodings ?? STRIP)
		snap.set(currentChannelConfigsAtom, configs)
		snap.set(currentFieldOverridesAtom, {})
		snap.set(currentFieldLevelOrdersAtom, {})
	}
	return render(<TestProvider initializeState={init}>{createElement(CHANNEL_PANELS[channel])}</TestProvider>).container
}

/** A part's subsection, opened. */
const card = (c: HTMLElement, title: string) => {
	const header = [...c.querySelectorAll("button[aria-expanded]")].find((b) => b.textContent?.trim() === title)
	if (!header) throw new Error(`no ${title}`)
	if (header.getAttribute("aria-expanded") !== "true") fireEvent.click(header)
	return within(header.parentElement!.parentElement!)
}
const varyBy = (q: ReturnType<typeof within>) => q.getAllByLabelText("Vary by")[0] as HTMLSelectElement
const optionsOf = (s: HTMLSelectElement) => [...s.options].map((o) => o.textContent)
const stored = () => (store ? store.get(currentChannelConfigsAtom) : EMPTY_CHANNEL_CONFIGS)

afterEach(cleanup)

/** Every item: the channel's panel, the subsection, the part. */
const ITEMS: Array<{ channel: EncodingChannel; title: string; part: IntervalsPart; drawAs: StoredIntervalDrawAs }> = [
	{ channel: "hue", title: "Interval fill", part: "fillColor", drawAs: "bars" },
	{ channel: "hue", title: "Interval line", part: "lineColor", drawAs: "box" },
	{ channel: "opacity", title: "Interval fill", part: "fillOpacity", drawAs: "bars" },
	{ channel: "opacity", title: "Interval line", part: "lineOpacity", drawAs: "box" },
	{ channel: "saturation", title: "Interval fill", part: "fillSaturation", drawAs: "bars" },
	{ channel: "saturation", title: "Interval line", part: "lineSaturation", drawAs: "box" },
	{ channel: "brightness", title: "Interval fill", part: "fillBrightness", drawAs: "bars" },
	{ channel: "brightness", title: "Interval line", part: "lineBrightness", drawAs: "box" },
	{ channel: "pattern", title: "Interval fill", part: "fillPattern", drawAs: "bars" },
	{ channel: "pattern", title: "Interval line", part: "lineDash", drawAs: "box" },
	{ channel: "area", title: "Interval line", part: "lineWidth", drawAs: "box" },
]

describe("every Interval fill / Interval line Vary by offers Intervals", () => {
	it("with two intervals drawing the part — and not with one", () => {
		for (const { channel, title, part, drawAs } of ITEMS) {
			const two = card(mount(channel, { pairs: 2, drawAs }), title)
			expect(optionsOf(varyBy(two)), `${channel} ${title}`).toContain("Intervals")
			cleanup()
			const one = card(mount(channel, { pairs: 1, drawAs }), title)
			expect(optionsOf(varyBy(one)), `${channel} ${title} (one)`).not.toContain("Intervals")
			cleanup()
			void part
		}
	})

	it("picking it stores the marker and lists one row per interval, named from the data", () => {
		for (const { channel, title, part, drawAs } of ITEMS) {
			const c = mount(channel, { pairs: 2, drawAs })
			const q = card(c, title)
			fireEvent.change(varyBy(q), { target: { value: INTERVALS_OPTION_VALUE } })
			expect(intervalsPartSourceOf(stored(), part), `${channel} ${title}`).toBe(true)
			const after = card(c, title)
			expect(varyBy(after).value, `${channel} ${title}`).toBe(INTERVALS_OPTION_VALUE)
			// Pattern levels start at "None" (nothing to name yet), every other
			// item names both intervals.
			const text = (after as unknown as { container?: HTMLElement }).container?.textContent ?? c.textContent ?? ""
			expect(text, `${channel} ${title}`).toContain("q1 – q3")
			expect(text, `${channel} ${title}`).toContain("min – max")
			cleanup()
		}
	})

	it("a box's fill never offers it (only its body has a fill)", () => {
		const q = card(mount("hue", { pairs: 2, drawAs: "box" }), "Interval fill")
		expect(optionsOf(varyBy(q))).not.toContain("Intervals")
	})

	it("a lapsed pick stays listed, says why, and the item shows what it draws (one color)", () => {
		const c = mount("hue", {
			pairs: 1,
			drawAs: "box",
			more: {
				colorSlots: {
					intervalLine: { field: null, measureSource: "intervals", singleColor: "#123456" },
				},
			},
		})
		const q = card(c, "Interval line")
		expect(varyBy(q).value).toBe(INTERVALS_OPTION_VALUE)
		expect(q.getByText(/changes nothing until two or more intervals draw a line/)).toBeTruthy()
		expect((q.getByLabelText("Color hex") as HTMLInputElement).value.toLowerCase()).toBe("#123456")
	})

	it("Size: the thick error bar's 2.5 × shows as its level's thickness until edited", () => {
		const c = mount("area", { pairs: 2, drawAs: "errorBars" })
		const q = card(c, "Interval line")
		fireEvent.change(varyBy(q), { target: { value: INTERVALS_OPTION_VALUE } })
		const after = card(c, "Interval line")
		expect((after.getByLabelText("Interval line thickness for q1 – q3") as HTMLInputElement).value).toBe("7.5")
		expect((after.getByLabelText("Interval line thickness for min – max") as HTMLInputElement).value).toBe("3")
		expect(stored().shape?.intervalLineWidthByValue).toEqual({})
	})
})

describe("a band varies only by what is constant along its series", () => {
	it("Color, Opacity and Pattern list the series' constants and Intervals, not a variable that changes along it", () => {
		for (const channel of ["hue", "opacity", "pattern"] as const) {
			const q = card(mount(channel, { pairs: 2, encodings: BAND }), "Interval fill")
			const options = optionsOf(varyBy(q))
			expect(options, channel).toContain("series")
			expect(options, channel).toContain("setting")
			expect(options, channel).toContain("Intervals")
			expect(options, channel).not.toContain("tier")
			expect(options, channel).not.toContain("svc")
			cleanup()
		}
	})

	it("a pick that changes along the series stays listed, shows only the levels the bands draw, and says why", () => {
		const c = mount("hue", {
			pairs: 2,
			encodings: BAND,
			more: {
				colorSlots: {
					intervalFill: {
						field: "tier",
						singleColor: "#000000",
						hue: { kind: "categorical", colors: {}, stackMode: "stack" },
						palette: ["#111111", "#222222"],
					},
				},
			},
		})
		const q = card(c, "Interval fill")
		expect(varyBy(q).value).toBe("tier")
		expect(q.getByText(/tier changes along each series line/)).toBeTruthy()
		// Series s starts with tier x, series t with x too: only "x" is drawn.
		expect(q.queryByLabelText("Interval fill for x hex")).not.toBeNull()
		expect(q.queryByLabelText("Interval fill for y hex")).toBeNull()
	})
})

describe("an interval Box replaces the axis's computed box", () => {
	const BOX_ON: Partial<ChannelConfigs> = {
		y: {
			...DEFAULT_AXIS_CONFIG,
			distributionOverlay: { ...DEFAULT_DISTRIBUTION_OVERLAY_CONFIG, showBoxPlot: true },
		},
	}
	it("the axis keeps its switch and says so; the computed box's own options and links stand down", () => {
		const c = mount("y", { pairs: 2, drawAs: "box", more: BOX_ON })
		const q = card(c, "Distribution")
		expect(q.getByText(/replaces the computed box/)).toBeTruthy()
		expect(q.queryByLabelText("Show points")).toBeNull()
		expect(q.queryByText(/Set violin \/ box colors/)).toBeNull()
		cleanup()
		const bars = card(mount("y", { pairs: 2, drawAs: "errorBars", more: BOX_ON }), "Distribution")
		expect(bars.queryByText(/replaces the computed box/)).toBeNull()
		expect(bars.queryByLabelText("Show points")).not.toBeNull()
	})

	it("its Violin / box items are not offered while it draws", () => {
		const sections = (c: HTMLElement) =>
			[...c.querySelectorAll("button[aria-expanded]")].map((b) => b.textContent?.trim() ?? "")
		expect(sections(mount("hue", { pairs: 2, drawAs: "box", more: BOX_ON }))).not.toContain("Violin / box fill")
		cleanup()
		expect(sections(mount("hue", { pairs: 2, drawAs: "errorBars", more: BOX_ON }))).toContain("Violin / box fill")
	})
})
