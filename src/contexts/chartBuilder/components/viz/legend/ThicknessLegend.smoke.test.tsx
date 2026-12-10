import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../../testSupport/fixtures"
import { attrs, entrySwatch, legendSection, swatchNodes, swatchStrokes } from "../../../../../testSupport/legendSwatches"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_SHAPE_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
} from "../../../lib/channelConfig"
import { INTERVAL_ENDS_KEY } from "../../../lib/intervalEnds"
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
import { ChartCanvas } from "../ChartCanvas"
import { Legend } from "../Legend"

/** Thickness legends, as drawn: a stroke whose thickness varies by a
 *  variable decodes in the legend — its own section, or folded into the
 *  swatches of the section on its variable — each swatch drawing the stroke
 *  at its level's thickness; hovered, hidden and titled like any other. */

const ID = "ds-thickness-legend"
const ROWS = [
	{ day: "1", value: "5", region: "North", tier: "Gold", lo: "4", hi: "6", q1: "3", q3: "7" },
	{ day: "2", value: "6", region: "North", tier: "Gold", lo: "5", hi: "7", q1: "4", q3: "8" },
	{ day: "1", value: "4", region: "South", tier: "Silver", lo: "3", hi: "5", q1: "2", q3: "6" },
	{ day: "2", value: "3", region: "South", tier: "Silver", lo: "2", hi: "4", q1: "1", q3: "5" },
]

let snap: TestStore | null = null

const mount = (
	ui: "legend" | "legendPanel" | "labels" | "chart",
	opts: {
		encodings: Partial<Encodings>
		configs?: Partial<ChannelConfigs>
		legend?: Partial<LegendConfig>
		hovered?: { field: string; value: string }
	}
) => {
	installInMemoryLocalStorage()
	const encodings: Encodings = { ...emptyEncodings(), ...opts.encodings }
	const configs: ChannelConfigs = {
		...EMPTY_CHANNEL_CONFIGS,
		categoricalPalette: [...CATEGORICAL_HUE_PALETTE],
		hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
		...opts.configs,
	}
	const init = (s: TestStore) => {
		snap = s
		s.set(loadedDatasetsAtom, {
			[ID]: buildDataset({
				id: ID,
				name: "d",
				fields: [
					{ name: "day", inferredType: "quantitative" },
					{ name: "value", inferredType: "quantitative" },
					{ name: "region", inferredType: "categorical" },
					{ name: "tier", inferredType: "categorical" },
					{ name: "lo", inferredType: "quantitative" },
					{ name: "hi", inferredType: "quantitative" },
					{ name: "q1", inferredType: "quantitative" },
					{ name: "q3", inferredType: "quantitative" },
				],
				rows: ROWS,
			}),
		})
		s.set(currentDatasetIdAtom, ID)
		s.set(previewVersionIdAtom, null)
		s.set(currentEncodingsAtom, encodings)
		s.set(currentChannelConfigsAtom, configs)
		s.set(currentFieldOverridesAtom, {})
		s.set(currentFieldLevelOrdersAtom, {})
		s.set(currentLabelsAtom, { ...DEFAULT_LABELS_CONFIG, legendTitles: {} })
		s.set(currentLegendConfigAtom, { ...DEFAULT_LEGEND_CONFIG, ...opts.legend })
		if (opts.hovered) s.set(hoveredLegendEntryAtom, opts.hovered)
	}
	return render(
		<TestProvider initializeState={init}>
			{ui === "legend" ? (
				<Legend />
			) : ui === "legendPanel" ? (
				<LegendPanel />
			) : ui === "labels" ? (
				<LabelsPanel />
			) : (
				<div style={{ width: 800, height: 600 }}>
					<ChartCanvas />
				</div>
			)}
		</TestProvider>
	).container
}

afterEach(cleanup)

const titles = (c: HTMLElement) => [...c.querySelectorAll("[data-legend-title]")].map((t) => t.textContent)
const labels = (c: HTMLElement) =>
	[...c.querySelectorAll("[data-legend-label]")].map((t) => t.getAttribute("data-legend-label"))
const entryOf = (c: HTMLElement, label: string) =>
	c.querySelector(`[data-legend-label='${label}']`)?.closest("div[style]") ?? null

const SCATTER = { x: { field: "day" }, y: { field: "value" } }
const LINE = { ...SCATTER, connection: { field: "region" } }
const outline = (field: string, byValue: Record<string, number>): Partial<ChannelConfigs> => ({
	shape: {
		...DEFAULT_SHAPE_CONFIG,
		outlineColor: "#ff0000",
		outlineWidth: 1,
		outlineWidthField: field,
		outlineWidthByValue: byValue,
	},
})
const lineBy = (field: string, byValue: Record<string, number>): Partial<ChannelConfigs> => ({
	connection: { ...DEFAULT_CONNECTION_CONFIG, thickness: 2, thicknessField: field, thicknessByValue: byValue },
})

describe("the Legend draws thickness", () => {
	it("one thickness, or a Vary by with every level alike: no legend until two levels differ", () => {
		expect(mount("legend", { encodings: SCATTER }).querySelector("[data-legend-root]")).toBeNull()
		cleanup()
		// Just picked, every level at 1 px: nothing to decode yet (Nancy,
		// 2026-12-09: "none until then").
		expect(
			mount("legend", { encodings: SCATTER, configs: outline("region", { North: 1, South: 1 }) }).querySelector(
				"[data-legend-root]"
			)
		).toBeNull()
		cleanup()
		// One level changed: its legend.
		const c = mount("legend", { encodings: SCATTER, configs: outline("region", { North: 1, South: 2 }) })
		expect(titles(c)).toEqual(["region"])
		expect(attrs(swatchStrokes(c, "pointOutline"), "stroke-width")).toEqual(["1", "2"])
	})

	it("Point outline by a variable: its own section, each glyph outlined at its level's thickness", () => {
		const c = mount("legend", { encodings: SCATTER, configs: outline("region", { North: 1, South: 4 }) })
		expect(titles(c)).toEqual(["region"])
		expect(labels(c)).toEqual(["North", "South"])
		expect(attrs(swatchStrokes(c, "pointOutline"), "stroke-width")).toEqual(["1", "4"])
		expect(attrs(swatchStrokes(c, "pointOutline"), "stroke")).toEqual(["#ff0000", "#ff0000"])
	})

	it("Bar outline: a rectangle per level, its outline centered on its edge at the level's thickness", () => {
		const c = mount("legend", {
			encodings: { x: { field: "region" }, length: { field: "value" } },
			configs: outline("tier", { Gold: 1, Silver: 3 }),
		})
		expect(titles(c)).toEqual(["tier"])
		// Vertical bars list their legends' levels flipped, like every section.
		expect(labels(c)).toEqual(["Silver", "Gold"])
		const rects = swatchStrokes(c, "markOutline")
		expect(attrs(rects, "stroke-width")).toEqual(["3", "1"])
		expect(attrs(rects, "stroke")).toEqual(["#ff0000", "#ff0000"])
		// Centered on its edge, the box holds all of the stroke.
		for (const r of rects) {
			const sw = Number(r.getAttribute("stroke-width"))
			const svg = r.closest("svg")
			expect(Number(r.getAttribute("x")) - sw / 2).toBeGreaterThanOrEqual(0)
			expect(Number(r.getAttribute("x")) + Number(r.getAttribute("width")) + sw / 2).toBeLessThanOrEqual(
				Number(svg?.getAttribute("width"))
			)
		}
	})

	it("Line thickness on Color's variable: one section, the line drawn across each swatch at its thickness", () => {
		const c = mount("legend", {
			encodings: { ...LINE, hue: { field: "region" } },
			configs: lineBy("region", { North: 2, South: 6 }),
		})
		expect(titles(c)).toEqual(["region"])
		const lines = [...c.querySelectorAll("[data-legend-root] svg line")].map((l) => l.getAttribute("stroke-width"))
		expect(lines).toEqual(["2", "6"])
	})

	it("Line thickness with no Color: a line sample per level", () => {
		const c = mount("legend", { encodings: LINE, configs: lineBy("region", { North: 2, South: 6 }) })
		expect(titles(c)).toEqual(["region"])
		expect(attrs(swatchNodes(c, "line"), "stroke-width")).toEqual(["2", "6"])
	})

	it("draws a thick stroke at its true width — no cap — and the row grows to fit it", () => {
		const c = mount("legend", { encodings: LINE, configs: lineBy("region", { North: 6, South: 40 }) })
		expect(attrs(swatchNodes(c, "line"), "stroke-width").map(Number)).toEqual([6, 40])
		const south = entrySwatch(c, "South")
		// Taller than the stroke, and longer than it is thick.
		expect(Number(south?.getAttribute("height"))).toBeGreaterThanOrEqual(44)
		expect(Number(south?.getAttribute("width"))).toBeGreaterThanOrEqual(60)
	})

	it("Segment thickness: each swatch the segment at its level's thickness", () => {
		const c = mount("legend", {
			encodings: { ...SCATTER, length: { field: "value" } },
			configs: {
				length: {
					...EMPTY_CHANNEL_CONFIGS.length,
					segmentThicknessField: "tier",
					segmentThicknessByValue: { Gold: 1, Silver: 5 },
				} as ChannelConfigs["length"],
			},
		})
		expect(titles(c)).toContain("tier")
		// The tier legend's segments (Length's own legend draws them too).
		expect(attrs(swatchNodes(legendSection(c, "thickness:segment")!, "segment"), "stroke-width")).toEqual(["1", "5"])
	})

	it("horizontal: one row, never wrapping", () => {
		const c = mount("legend", {
			encodings: SCATTER,
			configs: outline("region", { North: 1, South: 4 }),
			legend: { orientation: "horizontal" },
		})
		const row = c.querySelector("[data-legend-root] .flex-nowrap")
		expect(row).not.toBeNull()
		expect(row?.querySelectorAll(".vc-legend-hentry")).toHaveLength(2)
	})

	it("hovering an entry publishes its level, to light the marks with it", () => {
		const c = mount("legend", { encodings: SCATTER, configs: outline("region", { North: 1, South: 4 }) })
		fireEvent.mouseEnter(entryOf(c, "South")!)
		expect(snap?.get(hoveredLegendEntryAtom)).toEqual({ field: "region", value: "South" })
	})

	it("hovering a Line / Segment / Interval line entry publishes its level too", () => {
		let c = mount("legend", { encodings: LINE, configs: lineBy("region", { North: 2, South: 6 }) })
		fireEvent.mouseEnter(entryOf(c, "North")!)
		expect(snap?.get(hoveredLegendEntryAtom)).toEqual({ field: "region", value: "North" })
		cleanup()
		c = mount("legend", {
			encodings: { ...SCATTER, length: { field: "value" } },
			configs: {
				length: {
					...EMPTY_CHANNEL_CONFIGS.length,
					segmentThicknessField: "tier",
					segmentThicknessByValue: { Gold: 1, Silver: 5 },
				} as ChannelConfigs["length"],
			},
		})
		fireEvent.mouseEnter(entryOf(c, "Silver")!)
		expect(snap?.get(hoveredLegendEntryAtom)).toEqual({ field: "tier", value: "Silver" })
		cleanup()
		c = mount("legend", {
			encodings: { x: { field: "region" }, y: { field: "value" } },
			configs: {
				interval: { pairs: [{ from: "lo", to: "hi" }] },
				shape: { ...DEFAULT_SHAPE_CONFIG, intervalLineWidthField: "tier", intervalLineWidthByValue: { Gold: 1, Silver: 6 } },
			},
		})
		fireEvent.mouseEnter(entryOf(c, "Gold")!)
		expect(snap?.get(hoveredLegendEntryAtom)).toEqual({ field: "tier", value: "Gold" })
	})

	it("a hovered level lights its marks: a bar segment by its first row, the others fade", () => {
		const c = mount("chart", {
			encodings: { x: { field: "region" }, length: { field: "value" } },
			configs: outline("tier", { Gold: 1, Silver: 3 }),
			hovered: { field: "tier", value: "Gold" },
		})
		const bars = [...c.querySelectorAll("svg rect[stroke='#ff0000']")].filter((r) => !r.closest("[data-legend-root]"))
		// North's rows are Gold, South's Silver: Gold stays, Silver fades.
		const byWidth = Object.fromEntries(bars.map((r) => [r.getAttribute("stroke-width"), Number(r.getAttribute("fill-opacity") ?? 1)]))
		expect(byWidth["1"]).toBe(1)
		expect(byWidth["3"]).toBeLessThan(1)
	})

	it("Interval ends: the ends' outline thickness, titled Interval ends, hovered on its key", () => {
		const c = mount("legend", {
			encodings: { x: { field: "region" }, y: { field: "value" } },
			configs: {
				interval: { pairs: [{ from: "lo", to: "hi" }], drawAs: "segment" },
				shape: {
					...DEFAULT_SHAPE_CONFIG,
					outlineWidth: 1,
					outlineWidthField: null,
					outlineWidthMeasureSource: "intervalEnds",
					outlineWidthByValue: { lo: 1, hi: 3 },
				},
			},
		})
		expect(titles(c)).toEqual(["Interval ends"])
		expect(labels(c)).toEqual(["lo", "hi"])
		fireEvent.mouseEnter(entryOf(c, "hi")!)
		expect(snap?.get(hoveredLegendEntryAtom)).toEqual({ field: INTERVAL_ENDS_KEY, value: "hi" })
	})

	it("Interval line by a variable Color doesn't show: its section, each line at its level's thickness", () => {
		const c = mount("legend", {
			encodings: { x: { field: "region" }, y: { field: "value" }, hue: { field: "region" } },
			configs: {
				interval: { pairs: [{ from: "lo", to: "hi" }] },
				shape: { ...DEFAULT_SHAPE_CONFIG, intervalLineWidthField: "tier", intervalLineWidthByValue: { Gold: 1, Silver: 6 } },
			},
		})
		expect(titles(c)).toEqual(["region", "tier"])
		const lines = swatchNodes(legendSection(c, "thickness:intervalLine")!, "intervalLine")
		expect(attrs(lines, "stroke-width")).toEqual(["1", "6"])
		// The line's color follows Color's variable, not tier: neutral, one color.
		const strokes = new Set(lines.map((l) => l.getAttribute("stroke")?.toLowerCase()))
		expect(strokes.size).toBe(1)
		for (const c of CATEGORICAL_HUE_PALETTE.slice(0, 2)) expect(strokes.has(c.toLowerCase())).toBe(false)
	})

	it("Interval line by Intervals, a level edited: the Intervals section at each interval's thickness", () => {
		const c = mount("legend", {
			encodings: { x: { field: "region" }, y: { field: "value" } },
			configs: {
				interval: {
					pairs: [
						{ from: "lo", to: "hi" },
						{ from: "q1", to: "q3" },
					],
				},
				shape: {
					...DEFAULT_SHAPE_CONFIG,
					intervalLineWidthField: null,
					intervalLineWidthMeasureSource: "intervals",
					intervalLineWidthByValue: { "1": 1 },
				},
			},
		})
		expect(titles(c)).toEqual(["Intervals"])
		const widths = attrs(swatchNodes(c, "intervalLine"), "stroke-width").map(Number)
		// The thick (inner) error bar keeps its 2.5 × 3; the outer was set to 1.
		expect(widths).toEqual([7.5, 1])
		fireEvent.mouseEnter(entryOf(c, "q1 – q3")!)
		expect(snap?.get(hoveredLegendEntryAtom)).toEqual({ field: INTERVALS_KEY, value: "1" })
	})
})

describe("the sidebar lists thickness legends like any other", () => {
	it("a Legends shown toggle named for the stroke; unchecking hides the section", () => {
		const q = within(mount("legendPanel", { encodings: SCATTER, configs: outline("region", { North: 1, South: 4 }) }))
		fireEvent.click(q.getByText("Legends shown"))
		const box = q.getByLabelText("Point outline thickness") as HTMLInputElement
		expect(box.checked).toBe(true)
		fireEvent.click(box)
		expect(snap?.get(currentLegendConfigAtom).hidden).toMatchObject({ "thickness:outline": true })
	})

	it("hidden: the Legend draws no section for it", () => {
		const c = mount("legend", {
			encodings: SCATTER,
			configs: outline("region", { North: 1, South: 4 }),
			legend: { hidden: { "thickness:outline": true } },
		})
		expect(c.querySelector("[data-legend-root]")).toBeNull()
	})

	it("a legend-title row titled by the variable, writing the stroke's key", () => {
		const c = mount("labels", { encodings: LINE, configs: lineBy("region", { North: 2, South: 6 }) })
		fireEvent.click(within(c).getByText("Legend titles"))
		expect(c.textContent).toContain("Line thickness legend")
		const input = [...c.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].find(
			(i) => i.value === "region"
		)
		expect(input).toBeTruthy()
		fireEvent.change(input!, { target: { value: "Series" } })
		expect(snap?.get(currentLabelsAtom).legendTitles).toMatchObject({ "thickness:line": "Series" })
	})

	it("Combine legends is offered once a thickness shares a variable with another legend", () => {
		const q = within(
			mount("legendPanel", {
				encodings: { ...SCATTER, hue: { field: "region" } },
				configs: outline("region", { North: 1, South: 4 }),
			})
		)
		fireEvent.click(q.getByText("Legends shown"))
		expect(q.getByLabelText("Combine legends with same variables")).toBeTruthy()
	})
})
