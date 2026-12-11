import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../../testSupport/fixtures"
import { attrs, legendSection, swatchNodes, swatchStrokes } from "../../../../../testSupport/legendSwatches"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import {
	DEFAULT_AXIS_CONFIG,
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_DATA_LABELS_CONFIG,
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	DEFAULT_LENGTH_CONFIG,
	DEFAULT_REGRESSION_CONFIG,
	DEFAULT_SHAPE_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type ColorSlotConfig,
	type DataLabelsConfig,
	type HueConfig,
} from "../../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG, DEFAULT_LEGEND_CONFIG, type LegendConfig } from "../../../lib/labelsConfig"
import { CATEGORICAL_HUE_PALETTE } from "../../../lib/scales"
import { emptyDataLabelsEncodings, emptyEncodings, type DataLabelsEncodings, type Encodings } from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDataLabelsConfigAtom,
	currentDataLabelsEncodingsAtom,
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

/** Part legends, as drawn: a part's color / opacity / shading varying by a
 *  variable decodes in the legend — its own section, or drawn through the
 *  swatches of the section on its variable, or nothing where it only
 *  follows Color — each swatch drawing the part as it looks; the data
 *  labels' text color as text. Hovered, hidden and titled like any other. */

const ID = "ds-part-legend"
const ROWS = [
	{ day: "1", value: "5", region: "North", tier: "Gold", weight: "10" },
	{ day: "2", value: "6", region: "North", tier: "Gold", weight: "10" },
	{ day: "1", value: "4", region: "South", tier: "Silver", weight: "20" },
	{ day: "2", value: "3", region: "South", tier: "Silver", weight: "20" },
]
const OTHER = ["#111111", "#222222", "#333333"]

let snap: TestStore | null = null

const mount = (
	ui: "legend" | "legendPanel" | "labels" | "chart",
	opts: {
		encodings: Partial<Encodings>
		configs?: Partial<ChannelConfigs>
		legend?: Partial<LegendConfig>
		hovered?: { field: string; value: string }
		dataLabels?: { cfg?: Partial<DataLabelsConfig>; encodings: Partial<DataLabelsEncodings> }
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
					{ name: "weight", inferredType: "quantitative" },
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
		if (opts.dataLabels) {
			s.set(currentDataLabelsConfigAtom, { ...DEFAULT_DATA_LABELS_CONFIG, ...opts.dataLabels.cfg })
			s.set(currentDataLabelsEncodingsAtom, { ...emptyDataLabelsEncodings(), ...opts.dataLabels.encodings })
		}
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
const partSwatches = (c: HTMLElement) => [...c.querySelectorAll("[data-part-swatch]")]

const SCATTER = { x: { field: "day" }, y: { field: "value" } }
const LINE = { ...SCATTER, connection: { field: "region" } }
const slot = (field: string, over: Partial<ColorSlotConfig> = {}): ColorSlotConfig => ({
	field,
	singleColor: "#000000",
	hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
	palette: [...OTHER],
	...over,
})
const violinOn: ChannelConfigs["y"] = {
	...DEFAULT_AXIS_CONFIG,
	distributionOverlay: { ...DEFAULT_DISTRIBUTION_OVERLAY_CONFIG, showDensityViolin: true, showBoxPlot: false },
}
const GRADIENT: HueConfig = {
	kind: "quantitative",
	palette: "custom",
	lowColor: "#000000",
	lowValue: null,
	midColor: null,
	midValue: null,
	highColor: "#ffffff",
	highValue: null,
	stackMode: "stack",
}

describe("the Legend draws a part's Vary by", () => {
	it("Line color by a variable Color doesn't show: its own section, a line sample per level in its colors", () => {
		const c = mount("legend", {
			encodings: { ...LINE, hue: { field: "region" } },
			configs: { colorSlots: { line: slot("tier") } },
		})
		expect(titles(c)).toEqual(["region", "tier"])
		expect(labels(c)).toEqual(["North", "South", "Gold", "Silver"])
		expect(attrs(swatchNodes(legendSection(c, "color:line")!, "line"), "stroke")).toEqual(["#111111", "#222222"])
	})

	it("a combo's points on Auto: each line sample carries its point, in the line's color", () => {
		const c = mount("legend", {
			encodings: { x: { field: "day" }, y: { field: "value" }, length: { field: "value" }, connection: { field: "tier" } },
			configs: { length: { ...DEFAULT_LENGTH_CONFIG, render: "bars" }, colorSlots: { line: slot("tier") } },
		})
		expect(titles(c)).toEqual(["tier"])
		// A combo lists its levels top-down as they stack.
		expect(labels(c)).toEqual(["Silver", "Gold"])
		const section = legendSection(c, "color:line")!
		expect(attrs(swatchNodes(section, "line"), "stroke")).toEqual(["#222222", "#111111"])
		expect(swatchNodes(section, "pointFill").map((g) => g.querySelector("path")?.getAttribute("fill"))).toEqual([
			"#222222",
			"#111111",
		])
	})

	it("a combo with Shape on the line's variable: ONE legend, each glyph filled in its line's color, the line across it", () => {
		const c = mount("legend", {
			encodings: {
				x: { field: "day" },
				y: { field: "value" },
				length: { field: "value" },
				connection: { field: "tier" },
				shape: { field: "tier" },
			},
			configs: { length: { ...DEFAULT_LENGTH_CONFIG, render: "bars" }, colorSlots: { line: slot("tier") } },
		})
		expect(titles(c)).toEqual(["tier"])
		expect(c.querySelectorAll("[data-legend-entries]")).toHaveLength(1)
		const svgs = ["Silver", "Gold"].map((l) => entryOf(c, l)?.querySelector("svg") ?? null)
		expect(svgs.map((s) => s?.querySelector("line")?.getAttribute("stroke"))).toEqual(["#222222", "#111111"])
		expect(svgs.map((s) => s?.querySelector("path")?.getAttribute("fill"))).toEqual(["#222222", "#111111"])
		// Each level keeps its own glyph.
		const glyphs = svgs.map((s) => s?.querySelector("path")?.getAttribute("d"))
		expect(glyphs[0]).not.toEqual(glyphs[1])
	})

	it("the Line following Color in Color's colors (as a line chart stores it) adds nothing", () => {
		const c = mount("legend", {
			encodings: { ...LINE, hue: { field: "region" } },
			configs: { colorSlots: { line: slot("region", { palette: [...CATEGORICAL_HUE_PALETTE] }) } },
		})
		expect(titles(c)).toEqual(["region"])
		// One legend: the line drawn in Color's very colors through it.
		expect(c.querySelectorAll("[data-legend-entries]")).toHaveLength(1)
		expect(attrs(swatchNodes(c, "line"), "stroke")).toEqual(CATEGORICAL_HUE_PALETTE.slice(0, 2))
	})

	it("Line color on Color's variable in other colors: drawn across Color's swatches", () => {
		const c = mount("legend", {
			encodings: { ...LINE, hue: { field: "region" } },
			configs: { colorSlots: { line: slot("region") } },
		})
		expect(titles(c)).toEqual(["region"])
		expect(c.querySelectorAll("[data-legend-entries]")).toHaveLength(1)
		expect(attrs(swatchNodes(c, "line"), "stroke")).toEqual(["#111111", "#222222"])
	})

	it("Point outline opacity by a variable: a glyph outlined at each level's opacity", () => {
		const c = mount("legend", {
			encodings: SCATTER,
			configs: {
				shape: { ...DEFAULT_SHAPE_CONFIG, outlineColor: "#ff0000", outlineWidth: 2 },
				opacitySlots: { border: { field: "tier", level: 1, opacity: { kind: "categorical", overrides: { Gold: 0.2, Silver: 1 } } as never } },
			},
		})
		expect(titles(c)).toEqual(["tier"])
		const rings = swatchStrokes(c, "pointOutline")
		expect(attrs(rings, "stroke")).toEqual(["#ff0000", "#ff0000"])
		expect(attrs(rings, "stroke-opacity").map(Number)).toEqual([0.2, 1])
	})

	it("Point outline brightness on Color's variable: drawn around Color's swatches", () => {
		const c = mount("legend", {
			encodings: { ...SCATTER, hue: { field: "region" } },
			configs: {
				shape: { ...DEFAULT_SHAPE_CONFIG, outlineColor: "#ff0000", outlineWidth: 2 },
				brightnessSlots: { outline: { field: "region", level: null } },
			},
		})
		expect(titles(c)).toEqual(["region"])
		expect(c.querySelectorAll("[data-legend-entries]")).toHaveLength(1)
		// A scatter's swatches start as its marks' glyphs, outlined.
		const borders = [...c.querySelectorAll("[data-legend-root] svg path")].map((p) => p.getAttribute("stroke"))
		expect(borders).toHaveLength(2)
		expect(new Set(borders).size).toBe(2)
	})

	it("a violin / box fill by a variable: a body per level in its fill", () => {
		const c = mount("legend", {
			encodings: { x: { field: "region" }, y: { field: "value" } },
			configs: {
				y: violinOn,
				colorSlots: { violinFill: slot("tier") },
			},
		})
		expect(titles(c)).toEqual(["tier"])
		expect(partSwatches(c).map((s) => s.querySelector("rect")?.getAttribute("fill"))).toEqual(["#111111", "#222222"])
	})

	it("the violin / box fill's pattern by a variable: each body tiled with its level's pattern", () => {
		const c = mount("legend", {
			encodings: { x: { field: "region" }, y: { field: "value" } },
			configs: {
				y: violinOn,
				pattern: { overrides: {}, inkColors: {}, violinField: "tier", violinOverrides: { Silver: 2 } } as never,
			},
		})
		expect(titles(c)).toEqual(["tier"])
		const bodies = swatchNodes(c, "violinFill")
		const fills = attrs(bodies, "fill").map((f) => f ?? "")
		expect(fills[0]?.startsWith("url(")).toBe(false)
		expect(fills[1]?.startsWith("url(#vc-legend-")).toBe(true)
		expect(bodies[1]?.closest("svg")?.querySelector("pattern")).not.toBeNull()
	})

	it("by a number: Color's gradient bar, or stepped swatches in the swatches style", () => {
		// A number that stays the same along each line (one per region).
		const configs: Partial<ChannelConfigs> = { colorSlots: { line: slot("weight", { hue: GRADIENT, palette: null }) } }
		let c = mount("legend", { encodings: LINE, configs })
		expect(titles(c)).toEqual(["weight"])
		expect(partSwatches(c)).toHaveLength(0)
		expect(c.querySelector("[data-legend-root]")?.innerHTML).toContain("linear-gradient")
		cleanup()
		c = mount("legend", { encodings: LINE, configs, legend: { gradientLegendStyle: "swatches" } })
		expect(partSwatches(c).length).toBeGreaterThanOrEqual(2)
		cleanup()
		// One that changes along each line draws along it, a gradient (Nancy,
		// 2026-12-10): its legend is the same gradient bar.
		const along: Partial<ChannelConfigs> = { colorSlots: { line: slot("value", { hue: GRADIENT, palette: null }) } }
		c = mount("legend", { encodings: LINE, configs: along })
		expect(titles(c)).toEqual(["value"])
		expect(c.querySelector("[data-legend-root]")?.innerHTML).toContain("linear-gradient")
	})

	it("every level picked alike: no legend until two levels differ", () => {
		// A Vary by whose levels all look the same decodes nothing (Nancy,
		// 2026-12-09: a legend "once there's any variation at all in levels,
		// but none until then").
		let c = mount("legend", { encodings: LINE, configs: { colorSlots: { line: slot("tier", { palette: ["#123456"] }) } } })
		expect(c.querySelector("[data-legend-root]")).toBeNull()
		cleanup()
		c = mount("legend", {
			encodings: LINE,
			configs: { colorSlots: { line: slot("tier", { palette: ["#123456", "#654321"] }) } },
		})
		expect(titles(c)).toEqual(["tier"])
		expect(attrs(swatchNodes(c, "line"), "stroke")).toEqual(["#123456", "#654321"])
	})

	it("horizontal: one row, never wrapping", () => {
		const c = mount("legend", {
			encodings: LINE,
			configs: { colorSlots: { line: slot("tier") } },
			legend: { orientation: "horizontal" },
		})
		const row = c.querySelector("[data-legend-root] .flex-nowrap")
		expect(row?.querySelectorAll(".vc-legend-hentry")).toHaveLength(2)
	})

	it("hovering an entry publishes its level, to light the parts drawn with it", () => {
		const c = mount("legend", { encodings: LINE, configs: { colorSlots: { line: slot("tier") } } })
		fireEvent.mouseEnter(entryOf(c, "Silver")!)
		expect(snap?.get(hoveredLegendEntryAtom)).toEqual({ field: "tier", value: "Silver" })
	})

	it("hidden under Legends shown: no section", () => {
		const c = mount("legend", {
			encodings: LINE,
			configs: { colorSlots: { line: slot("tier") } },
			legend: { hidden: { "color:line": true } },
		})
		expect(c.querySelector("[data-legend-root]")).toBeNull()
	})
})

describe("the data labels' color", () => {
	const labelled = (hue: string, cfg: Partial<DataLabelsConfig> = {}) => ({
		encodings: { ...LINE, hue: { field: "region" } },
		dataLabels: { cfg, encodings: { value: { field: "value" }, hue: { field: hue } } },
	})

	it("following Color's variable (the default) adds nothing", () => {
		const c = mount("legend", labelled("region"))
		expect(titles(c)).toEqual(["region"])
	})

	it("by another variable: no legend until its box is on (Nancy, 2026-12-11)", () => {
		expect(titles(mount("legend", labelled("tier")))).toEqual(["region"])
	})

	it("by another variable, its box on: a text-color section, its swatches the text in each level's color", () => {
		const c = mount("legend", {
			...labelled("tier", { palette: [...OTHER], paletteId: "custom" }),
			legend: { hidden: { "label:color": false } },
		})
		expect(titles(c)).toEqual(["region", "tier"])
		const texts = [...c.querySelectorAll("[data-part-swatch] text")]
		expect(texts.map((t) => t.textContent)).toEqual(["Aa", "Aa"])
		expect(texts.map((t) => t.getAttribute("fill"))).toEqual(["#111111", "#222222"])
	})
})

describe("the chart lights the parts with a hovered level", () => {
	it("a violin body by the variable its fill varies by, the others fade", () => {
		const c = mount("chart", {
			encodings: { x: { field: "region" }, y: { field: "value" } },
			configs: {
				y: violinOn,
				colorSlots: { violinFill: slot("tier") },
			},
			hovered: { field: "tier", value: "Gold" },
		})
		const bodies = [...c.querySelectorAll("svg path[fill='#111111'], svg path[fill='#222222']")].filter(
			(p) => !p.closest("[data-legend-root]")
		)
		const opacityOf = (fill: string) =>
			Number(bodies.find((b) => b.getAttribute("fill") === fill)?.closest("g[opacity]")?.getAttribute("opacity") ?? 1)
		expect(new Set(bodies.map((b) => b.getAttribute("fill")))).toEqual(new Set(["#111111", "#222222"]))
		expect(opacityOf("#111111")).toBe(1)
		expect(opacityOf("#222222")).toBeLessThan(1)
	})

	it("a regression line per group by its group, the others fade", () => {
		const c = mount("chart", {
			encodings: SCATTER,
			configs: {
				x: {
					...DEFAULT_AXIS_CONFIG,
					regression: { ...DEFAULT_REGRESSION_CONFIG, enabled: true, perGroup: true, groupField: "tier" },
				},
				colorSlots: { regressionStroke: slot("tier") },
			},
			hovered: { field: "tier", value: "Silver" },
		})
		const lines = [...c.querySelectorAll("svg path[stroke='#111111'], svg path[stroke='#222222']")].filter(
			(p) => !p.closest("[data-legend-root]")
		)
		const opacityOf = (stroke: string) =>
			Number(lines.find((l) => l.getAttribute("stroke") === stroke)?.closest("g[opacity]")?.getAttribute("opacity") ?? 1)
		expect(new Set(lines.map((l) => l.getAttribute("stroke")))).toEqual(new Set(["#111111", "#222222"]))
		expect(opacityOf("#222222")).toBe(1)
		expect(opacityOf("#111111")).toBeLessThan(1)
	})
})

describe("the sidebar lists part legends like any other", () => {
	it("a Legends shown toggle named for the part and what varies; unchecking hides the section", () => {
		const q = within(mount("legendPanel", { encodings: LINE, configs: { colorSlots: { line: slot("tier") } } }))
		fireEvent.click(q.getByText("Legends shown"))
		const box = q.getByLabelText("Line color") as HTMLInputElement
		expect(box.checked).toBe(true)
		fireEvent.click(box)
		expect(snap?.get(currentLegendConfigAtom).hidden).toMatchObject({ "color:line": true })
	})

	it("a line chart colored by its series: the Line's Vary by holds the variable, so it has a box, and Combine shows", () => {
		// "Varies" = the Vary by holds a variable (Nancy, 2026-12-09): the
		// Line stored on the series variable in Color's colors is one more
		// box on Color's legend.
		const q = within(
			mount("legendPanel", {
				encodings: { ...LINE, hue: { field: "region" } },
				configs: { colorSlots: { line: slot("region", { palette: [...CATEGORICAL_HUE_PALETTE] }) } },
			})
		)
		fireEvent.click(q.getByText("Legends shown"))
		expect(q.getByLabelText("Combine legends with same variables")).toBeTruthy()
		fireEvent.click(q.getByLabelText("Parts of Color · Line color"))
		expect(q.getByLabelText("Line color")).toBeTruthy()
	})

	it("Combine legends is offered once a part shares a variable with another legend", () => {
		const q = within(
			mount("legendPanel", {
				encodings: { ...LINE, hue: { field: "region" } },
				configs: { colorSlots: { line: slot("region") } },
			})
		)
		fireEvent.click(q.getByText("Legends shown"))
		expect(q.getByLabelText("Combine legends with same variables")).toBeTruthy()
		// Combined, the part is one of Color's legend's parts.
		fireEvent.click(q.getByLabelText("Parts of Color · Line color"))
		expect(q.getByLabelText("Line color")).toBeTruthy()
	})

	it("a legend-title row titled by the variable, writing the part's key", () => {
		const c = mount("labels", { encodings: LINE, configs: { colorSlots: { line: slot("tier") } } })
		fireEvent.click(within(c).getByText("Legend titles"))
		expect(c.textContent).toContain("Line color legend")
		const input = [...c.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].find(
			(i) => i.value === "tier"
		)
		expect(input).toBeTruthy()
		fireEvent.change(input!, { target: { value: "Tiers" } })
		expect(snap?.get(currentLabelsAtom).legendTitles).toMatchObject({ "color:line": "Tiers" })
	})
})

