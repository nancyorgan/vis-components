import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../../testSupport/fixtures"
import { attrs, legendSection, swatchNodes, swatchStrokes } from "../../../../../testSupport/legendSwatches"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_PATTERN_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type StoredIntervalDrawAs,
} from "../../../lib/channelConfig"
import { INTERVALS_KEY } from "../../../lib/intervalsVariable"
import { DEFAULT_LABELS_CONFIG, DEFAULT_LEGEND_CONFIG, type LegendConfig } from "../../../lib/labelsConfig"
import { CATEGORICAL_HUE_PALETTE } from "../../../lib/scales"
import { emptyEncodings, type Encodings } from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentLegendConfigAtom,
	hoveredLegendEntryAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "../../../store/atoms"

import { LabelsPanel } from "../../sidebar/LabelsPanel"
import { LegendPanel } from "../../sidebar/LegendPanel"
import { Legend } from "../Legend"

/** The intervals' legend, as drawn: a section per variable the Interval fill
 *  / line vary by, its swatches the interval mark (a body, a line), hovered
 *  like any categorical section; the Legend sidebar's "Legends shown" and
 *  the Labels panel's legend titles list it like any other. */

const ID = "ds-interval-legend"
const ROWS = [
	{ svc: "A", division: "Medical", priority: "High", mean: "5", lo: "4", hi: "6", q1: "3", q3: "7" },
	{ svc: "B", division: "Surgical", priority: "Low", mean: "6", lo: "5", hi: "7", q1: "4", q3: "8" },
]

let snap: TestStore | null = null

const mount = (
	ui: "legend" | "legendPanel" | "labels",
	opts: { hue?: string; drawAs?: StoredIntervalDrawAs; configs?: Partial<ChannelConfigs>; legend?: Partial<LegendConfig> }
) => {
	installInMemoryLocalStorage()
	const encodings: Encodings = {
		...emptyEncodings(),
		x: { field: "svc" },
		y: { field: "mean" },
		...(opts.hue ? { hue: { field: opts.hue } } : {}),
	}
	const configs: ChannelConfigs = {
		...EMPTY_CHANNEL_CONFIGS,
		categoricalPalette: [...CATEGORICAL_HUE_PALETTE],
		hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
		...opts.configs,
		interval: {
			// The Interval line's own settings (cap, gap fill) beside the pairs.
			...opts.configs?.interval,
			pairs: [
				{ from: "lo", to: "hi" },
				{ from: "q1", to: "q3" },
			],
			...(opts.drawAs ? { drawAs: opts.drawAs } : {}),
		},
	}
	const init = (s: TestStore) => {
		snap = s
		s.set(
			loadedDatasetsAtom,
			{
				[ID]: buildDataset({
					id: ID,
					name: "d",
					fields: [
						{ name: "svc", inferredType: "categorical" },
						{ name: "division", inferredType: "categorical" },
						{ name: "priority", inferredType: "categorical" },
						{ name: "mean", inferredType: "quantitative" },
						{ name: "lo", inferredType: "quantitative" },
						{ name: "hi", inferredType: "quantitative" },
						{ name: "q1", inferredType: "quantitative" },
						{ name: "q3", inferredType: "quantitative" },
					],
					rows: ROWS,
				}),
			}
		)
		s.set(currentDatasetIdAtom, ID)
		s.set(previewVersionIdAtom, null)
		s.set(currentEncodingsAtom, encodings)
		s.set(currentChannelConfigsAtom, configs)
		s.set(currentFieldOverridesAtom, {})
		s.set(currentFieldLevelOrdersAtom, {})
		s.set(currentLabelsAtom, { ...DEFAULT_LABELS_CONFIG, legendTitles: {} })
		s.set(currentLegendConfigAtom, { ...DEFAULT_LEGEND_CONFIG, ...opts.legend })
	}
	return render(
		<TestProvider initializeState={init}>
			{ui === "legend" ? <Legend /> : ui === "legendPanel" ? <LegendPanel /> : <LabelsPanel />}
		</TestProvider>
	).container
}

afterEach(cleanup)

const titles = (c: HTMLElement) => [...c.querySelectorAll("[data-legend-title]")].map((t) => t.textContent)
const labels = (c: HTMLElement) =>
	[...c.querySelectorAll("[data-legend-label]")].map((t) => t.getAttribute("data-legend-label"))

const LINE_BY_INTERVALS: Partial<ChannelConfigs> = {
	colorSlots: {
		intervalLine: {
			field: null,
			measureSource: "intervals",
			singleColor: "#999999",
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { "0": "#ff0000", "1": "#0000ff" } },
			palette: ["#111111", "#222222"],
		},
	},
}

describe("the Legend draws the intervals' section", () => {
	it("untouched: no section beyond Color's", () => {
		const c = mount("legend", { hue: "division", drawAs: "box" })
		expect(titles(c)).toEqual(["division"])
		// One legend: the parts following Color draw through its swatches.
		expect(c.querySelectorAll("[data-legend-entries]")).toHaveLength(1)
	})

	it("a line swatch draws with the Interval line's Line cap, over its gap color while Fill dash gaps is on", () => {
		const c = mount("legend", {
			configs: {
				...LINE_BY_INTERVALS,
				pattern: { ...DEFAULT_PATTERN_CONFIG, intervalLineDash: "dashed" },
				interval: { lineCap: "square", dashGapFill: true, dashGapColor: "#00ff00" },
			},
		})
		// The first entry's line: its gap underlay, then the dashed line.
		const first = swatchNodes(c, "intervalLine")[0]?.closest("svg")
		const lines = [...(first?.querySelectorAll("[data-vc-swatch-gap='intervalLine'], [data-vc-swatch-part='intervalLine']") ?? [])]
		expect(
			lines.map((l) => [
				l.getAttribute("stroke")?.toLowerCase(),
				l.getAttribute("stroke-linecap"),
				l.getAttribute("stroke-dasharray"),
			])
		).toEqual([
			["#00ff00", "butt", null],
			["#ff0000", "butt", "8,7"],
		])
	})

	it("untouched, a line swatch is round with no underlay, as the marks draw", () => {
		const c = mount("legend", { configs: LINE_BY_INTERVALS })
		const first = swatchNodes(c, "intervalLine")[0]?.closest("svg")
		expect(first?.querySelector("[data-vc-swatch-gap]")).toBeNull()
		expect(attrs([...(first?.querySelectorAll("[data-vc-swatch-part='intervalLine']") ?? [])], "stroke-linecap")).toEqual(["round"])
	})

	it("Intervals: titled Intervals, entries named from the data, line swatches in each interval's color", () => {
		const c = mount("legend", { configs: LINE_BY_INTERVALS })
		expect(titles(c)).toEqual(["Intervals"])
		expect(labels(c)).toEqual(["lo – hi", "q1 – q3"])
		expect(attrs(swatchNodes(c, "intervalLine"), "stroke").map((x) => x?.toLowerCase())).toEqual(["#ff0000", "#0000ff"])
	})

	it("a box: the body's entry a body swatch (fill + its line), the whiskers' a line", () => {
		const c = mount("legend", {
			drawAs: "box",
			configs: {
				...LINE_BY_INTERVALS,
				opacitySlots: { intervalFill: { field: "priority", level: 1 } },
			},
		})
		// Two sections, in the menus' order: priority (the fill's opacity: a
		// body each), then Intervals (the line: the body's interval and the
		// whiskers' both a line).
		expect(titles(c)).toEqual(["priority", "Intervals"])
		// priority's: the body (the Interval fill) each; Intervals': a line each.
		expect(swatchNodes(legendSection(c, "opacity:intervalFill")!, "intervalFill")).toHaveLength(2)
		expect(swatchNodes(legendSection(c, "opacity:intervalFill")!, "intervalLine")).toHaveLength(0)
		expect(swatchNodes(legendSection(c, "color:intervalLine")!, "intervalLine")).toHaveLength(2)
		expect(swatchNodes(legendSection(c, "color:intervalLine")!, "intervalFill")).toHaveLength(0)
	})

	it("hovering an Intervals entry publishes its key", () => {
		const c = mount("legend", { configs: LINE_BY_INTERVALS })
		const entry = c.querySelector("[data-legend-label='q1 – q3']")?.closest("div[style]")
		fireEvent.mouseEnter(entry!)
		expect(snap?.get(hoveredLegendEntryAtom)).toEqual({ field: INTERVALS_KEY, value: "1" })
	})

	it("her failure case: the line kept on division after Color moved to priority — explained", () => {
		const c = mount("legend", {
			hue: "priority",
			configs: {
				colorSlots: {
					intervalLine: {
						field: "division",
						singleColor: "#000000",
						hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { Medical: "#111111" } },
						palette: [...CATEGORICAL_HUE_PALETTE],
					},
				},
			},
		})
		expect(titles(c)).toEqual(["priority", "division"])
		expect(labels(c)).toEqual(["High", "Low", "Medical", "Surgical"])
		expect(swatchNodes(legendSection(c, "color:intervalLine")!, "intervalLine")[0]?.getAttribute("stroke")).toBe("#111111")
	})

	it("an edited line on Color's own variable: one section, the line drawn through each swatch", () => {
		const c = mount("legend", {
			hue: "division",
			configs: {
				colorSlots: {
					intervalLine: {
						field: "division",
						singleColor: "#000000",
						hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { Medical: "#111111" } },
						palette: [...CATEGORICAL_HUE_PALETTE],
					},
				},
			},
		})
		expect(titles(c)).toEqual(["division"])
		const lines = [...c.querySelectorAll("[data-legend-root] svg line")].map((l) => l.getAttribute("stroke"))
		expect(lines[0]).toBe("#111111")
		expect(lines[1]).toBe(CATEGORICAL_HUE_PALETTE[1])
	})
})

/** A box draws no points: only its fill and line can draw in Color's colors. */
const OWN = (colors: Record<string, string>) => ({
	field: "division",
	singleColor: "#000000",
	hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors },
	palette: [...CATEGORICAL_HUE_PALETTE],
})
const BOTH_OWN: Partial<ChannelConfigs> = {
	colorSlots: {
		intervalFill: OWN({ Medical: "#aaaaaa", Surgical: "#bbbbbb" }),
		intervalLine: OWN({ Medical: "#111111", Surgical: "#222222" }),
	},
}

describe("Color's legend shows only while something draws in Color's colors", () => {
	it("a box whose fill and line each have colors of their own: the intervals' section alone", () => {
		const c = mount("legend", { hue: "division", drawAs: "box", configs: BOTH_OWN })
		expect(titles(c)).toEqual(["division"])
		expect(labels(c)).toEqual(["Medical", "Surgical"])
		// One legend: the box's fill and its line, each in its own colors —
		// the line outlining the box, as the chart draws it (Nancy,
		// 2026-12-11: prod's border).
		expect(legendSection(c, "hue")).toBeNull()
		expect(attrs(swatchNodes(c, "intervalFill"), "fill")).toEqual(["#aaaaaa", "#bbbbbb"])
		expect(attrs(swatchStrokes(c, "intervalLine"), "stroke")).toEqual(["#111111", "#222222"])
		expect(swatchNodes(c, "intervalLine")).toEqual([])
	})

	it("its Legends shown list drops Color with it", () => {
		const q = within(mount("legendPanel", { hue: "division", drawAs: "box", configs: BOTH_OWN }))
		fireEvent.click(q.getByText("Legends shown"))
		expect(q.queryByLabelText("Color")).toBeNull()
		// The fill and the line on one variable are one legend: one row,
		// opening to a box per part.
		expect(q.getByLabelText("Interval fill color · Interval line color")).toBeTruthy()
		fireEvent.click(q.getByLabelText("Parts of Interval fill color · Interval line color"))
		expect(q.getByLabelText("Interval fill color")).toBeTruthy()
		expect(q.getByLabelText("Interval line color")).toBeTruthy()
	})

	it("one part left following Color keeps Color's legend", () => {
		const c = mount("legend", {
			hue: "division",
			drawAs: "box",
			configs: { colorSlots: { intervalLine: BOTH_OWN.colorSlots!.intervalLine! } },
		})
		// Color's section, the line outlining each of its boxes.
		expect(titles(c)).toEqual(["division"])
		expect(c.querySelector("[data-interval-swatch]")).toBeNull()
		expect(swatchStrokes(c, "intervalLine")[0]?.getAttribute("stroke")).toBe("#111111")
	})

	it("points drawn beside the intervals keep it too: one legend on the variable", () => {
		const c = mount("legend", { hue: "division", drawAs: "bars", configs: BOTH_OWN })
		// Combining on: one legend per variable (Nancy, 2026-12-09) — the
		// points' Color and the intervals' own colors together.
		expect(titles(c)).toEqual(["division"])
		const keys = legendSection(c, "hue")?.getAttribute("data-legend-entries")?.split(" ")
		expect(keys).toEqual(expect.arrayContaining(["hue", "color:intervalFill", "color:intervalLine"]))
	})
})

describe("the sidebar lists it like any other legend", () => {
	it("a Legends shown toggle per part that draws one; unchecking hides the section", () => {
		const q = within(mount("legendPanel", { configs: LINE_BY_INTERVALS }))
		fireEvent.click(q.getByText("Legends shown"))
		const box = q.getByLabelText("Interval line color") as HTMLInputElement
		expect(box.checked).toBe(true)
		fireEvent.click(box)
		expect(snap?.get(currentLegendConfigAtom).hidden).toMatchObject({ "color:intervalLine": true })
	})

	it("a legend-title row titled by the variable, writing the part's key", () => {
		const c = mount("labels", { configs: LINE_BY_INTERVALS })
		fireEvent.click(within(c).getByText("Legend titles"))
		expect(c.textContent).toContain("Interval line color legend")
		const input = [...c.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].find(
			(i) => i.value === "Intervals"
		)
		expect(input).toBeTruthy()
		fireEvent.change(input!, { target: { value: "Ranges" } })
		expect(snap?.get(currentLabelsAtom).legendTitles).toMatchObject({ "color:intervalLine": "Ranges" })
	})
})
