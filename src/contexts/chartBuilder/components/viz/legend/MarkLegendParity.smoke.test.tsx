import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../../testSupport/fixtures"
import { legendSection, swatchNodes } from "../../../../../testSupport/legendSwatches"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_DATA_LABELS_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type ColorSlotConfig,
	type DataLabelsConfig,
} from "../../../lib/channelConfig"
import {
	DEFAULT_LABELS_CONFIG,
	DEFAULT_LEGEND_CONFIG,
	DEFAULT_LEGEND_NEUTRAL_STROKE,
	type LegendConfig,
} from "../../../lib/labelsConfig"
import { DEFAULT_SHAPE_CONFIG } from "../../../lib/channelConfig"
import { CATEGORICAL_HUE_PALETTE } from "../../../lib/scales"
import { SYSTEM_DARK_THEME, SYSTEM_LIGHT_THEME } from "../../../lib/systemThemes"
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
	currentThemeIdAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	themesAtom,
} from "../../../store/atoms"

import { LabelsPanel } from "../../sidebar/LabelsPanel"
import { LegendPanel } from "../../sidebar/LegendPanel"
import { Legend } from "../Legend"

/** The interval, thickness and part legends behave like every legend: they
 *  combine with the legend on their variable or not ("Combine legends with
 *  same variables"), each is offered separately in the sidebar (its
 *  "Legends shown" toggle, its title row, its swatch subsection — or a
 *  place in the combined one's), and their swatches take the ordinary
 *  swatch settings, starting from the mark's own form. */

const ID = "ds-mark-legend-parity"
const ROWS = [
	{ day: "1", value: "5", region: "North", tier: "Gold" },
	{ day: "2", value: "6", region: "North", tier: "Gold" },
	{ day: "1", value: "4", region: "South", tier: "Silver" },
	{ day: "2", value: "3", region: "South", tier: "Silver" },
]
const OTHER = ["#111111", "#222222", "#333333"]

let snap: TestStore | null = null

const mount = (
	ui: "legend" | "legendPanel" | "labels",
	opts: {
		encodings: Partial<Encodings>
		configs?: Partial<ChannelConfigs>
		legend?: Partial<LegendConfig>
		dataLabels?: { cfg?: Partial<DataLabelsConfig>; encodings: Partial<DataLabelsEncodings> }
		/** A system theme to render under (none = the store's default). */
		themeId?: string
	}
) => {
	installInMemoryLocalStorage()
	const init = (s: TestStore) => {
		snap = s
		if (opts.themeId) {
			s.set(themesAtom, [SYSTEM_LIGHT_THEME, SYSTEM_DARK_THEME])
			s.set(currentThemeIdAtom, opts.themeId)
		}
		s.set(loadedDatasetsAtom, {
			[ID]: buildDataset({
				id: ID,
				name: "d",
				fields: [
					{ name: "day", inferredType: "quantitative" },
					{ name: "value", inferredType: "quantitative" },
					{ name: "region", inferredType: "categorical" },
					{ name: "tier", inferredType: "categorical" },
				],
				rows: ROWS,
			}),
		})
		s.set(currentDatasetIdAtom, ID)
		s.set(previewVersionIdAtom, null)
		s.set(currentEncodingsAtom, { ...emptyEncodings(), ...opts.encodings })
		s.set(currentChannelConfigsAtom, {
			...EMPTY_CHANNEL_CONFIGS,
			categoricalPalette: [...CATEGORICAL_HUE_PALETTE],
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
			...opts.configs,
		})
		s.set(currentFieldOverridesAtom, {})
		s.set(currentFieldLevelOrdersAtom, {})
		s.set(currentLabelsAtom, { ...DEFAULT_LABELS_CONFIG, legendTitles: {} })
		s.set(currentLegendConfigAtom, { ...DEFAULT_LEGEND_CONFIG, ...opts.legend })
		if (opts.dataLabels) {
			s.set(currentDataLabelsConfigAtom, { ...DEFAULT_DATA_LABELS_CONFIG, ...opts.dataLabels.cfg })
			s.set(currentDataLabelsEncodingsAtom, { ...emptyDataLabelsEncodings(), ...opts.dataLabels.encodings })
		}
	}
	return render(
		<TestProvider initializeState={init}>
			{ui === "legend" ? <Legend /> : ui === "legendPanel" ? <LegendPanel /> : <LabelsPanel />}
		</TestProvider>
	).container
}

afterEach(cleanup)

const titles = (c: HTMLElement) => [...c.querySelectorAll("[data-legend-title]")].map((t) => t.textContent)
const subsections = (c: HTMLElement) =>
	[...c.querySelectorAll("button[aria-expanded]")].map((b) => b.textContent?.trim() ?? "")

const LINE = { x: { field: "day" }, y: { field: "value" }, connection: { field: "region" } }
const slot = (field: string, over: Partial<ColorSlotConfig> = {}): ColorSlotConfig => ({
	field,
	singleColor: "#000000",
	hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
	palette: [...OTHER],
	...over,
})
/** The Line's color on Color's variable in its own colors: drawn through
 *  Color's swatches while legends combine. */
const LINE_THROUGH = { encodings: { ...LINE, hue: { field: "region" } }, configs: { colorSlots: { line: slot("region") } } }
const thickness = (field: string, byValue: Record<string, number>): Partial<ChannelConfigs> => ({
	connection: { ...EMPTY_CHANNEL_CONFIGS.connection, thickness: 2, thicknessField: field, thicknessByValue: byValue } as never,
})

describe("combined or not, each mark legend is offered separately", () => {
	it("combined: one section; its toggle, its place in the title row and the swatch subsection", () => {
		expect(titles(mount("legend", LINE_THROUGH))).toEqual(["region"])
		cleanup()
		const panel = mount("legendPanel", LINE_THROUGH)
		fireEvent.click(within(panel).getByText("Legends shown"))
		// One row for the one legend; the Line color is one of its parts.
		expect((within(panel).getByLabelText("Color · Line color") as HTMLInputElement).checked).toBe(true)
		fireEvent.click(within(panel).getByLabelText("Parts of Color · Line color"))
		expect((within(panel).getByLabelText("Line color") as HTMLInputElement).checked).toBe(true)
		// The one legend's swatch rows: Swatch opens straight onto them, with
		// no sub-heading of its own (and none for the Line color part).
		fireEvent.click(within(panel).getByText(/^Swatch(es)?$/))
		expect(within(panel).getByText("Swatch shape")).toBeTruthy()
		for (const name of ["Color", "Line color", "Color · Line color"])
			expect(subsections(panel)).not.toContain(name)
		cleanup()
		const labels = mount("labels", LINE_THROUGH)
		fireEvent.click(within(labels).getByText("Legend titles"))
		expect(labels.textContent).toContain("Color · Line color legend")
		const input = [...labels.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].find(
			(i) => i.value === "region"
		)
		fireEvent.change(input!, { target: { value: "Regions" } })
		// The edit fans out to every legend the section shows, so it stays one.
		expect(snap?.get(currentLabelsAtom).legendTitles).toMatchObject({ hue: "Regions", "color:line": "Regions" })
	})

	it("not combined: a section, a swatch subsection and a title row of its own", () => {
		const off = { ...LINE_THROUGH, legend: { combineSameVariable: false } }
		expect(titles(mount("legend", off))).toEqual(["region", "region"])
		cleanup()
		const panel = mount("legendPanel", off)
		fireEvent.click(within(panel).getByText(/^Swatch(es)?$/))
		expect(subsections(panel)).toEqual(expect.arrayContaining(["Color", "Line color"]))
		cleanup()
		const labels = mount("labels", off)
		fireEvent.click(within(labels).getByText("Legend titles"))
		expect(labels.textContent).toContain("Color legend")
		expect(labels.textContent).toContain("Line color legend")
	})

	it("a part that folds away (it shows what the section shows) keeps its Legends shown toggle", () => {
		const folded = {
			encodings: { ...LINE, hue: { field: "region" }, opacity: { field: "region" } },
			configs: { opacitySlots: { line: { field: "region", level: 1 } } },
		}
		const panel = mount("legendPanel", folded)
		fireEvent.click(within(panel).getByText("Legends shown"))
		// A part of the legend it folds into: inside that legend's row.
		fireEvent.click(within(panel).getByLabelText(/^Parts of .*Line opacity/))
		expect(within(panel).getByLabelText("Line opacity")).toBeTruthy()
	})
})

describe("the ordinary swatch settings apply", () => {
	it("a thickness legend: starts as the line, the mark's own form; a square outlines at each level's thickness", () => {
		const opts = { encodings: LINE, configs: thickness("region", { North: 2, South: 30 }) }
		const panel = mount("legendPanel", opts)
		fireEvent.click(within(panel).getByText(/^Swatch(es)?$/))
		// The Line group (the points riding on the line have a group of their own).
		const lineGroup = () => panel.querySelector<HTMLElement>('[data-swatch-group="line"]') ?? panel
		const line = within(lineGroup()).getByLabelText("Line segment (as the mark)")
		expect(line.getAttribute("aria-pressed")).toBe("true")
		fireEvent.click(within(lineGroup()).getByLabelText("Square"))
		expect(snap?.get(currentLegendConfigAtom).swatchGroups?.["thickness:line"]?.line?.shape).toBe(1)
		// Back to the mark's own form: stored as unset.
		fireEvent.click(within(lineGroup()).getByLabelText("Line segment (as the mark)"))
		expect(snap?.get(currentLegendConfigAtom).swatchGroups?.["thickness:line"]).toBeUndefined()
		cleanup()
		const legend = mount("legend", { ...opts, legend: { swatchShapes: { "thickness:line": 1 }, swatchSizes: { "thickness:line": 9 } } })
		// (A legend saved with the older per-legend maps keeps them.)
		const rings = swatchNodes(legend, "line").map((g) => g.querySelector("path")?.getAttribute("stroke-width"))
		expect(rings).toEqual(["2", "30"])
	})

	it("a thickness on lines of one color draws in the chart's own line color; its Swatch color overrides it", () => {
		// The lines don't vary by Color here (no Line color stored): the
		// thickness legend's line draws as the chart's lines do (rule 7).
		const opts = { encodings: { ...LINE, hue: { field: "region" } }, configs: thickness("tier", { Gold: 2, Silver: 6 }) }
		const lineStrokes = (c: HTMLElement) =>
			new Set(swatchNodes(legendSection(c, "thickness:line") ?? c, "line").map((l) => l.getAttribute("stroke")))
		const legend = mount("legend", opts)
		const drawn = lineStrokes(legend)
		expect(drawn.size).toBe(1)
		cleanup()
		// The row shows that color as its placeholder, and is unchanged.
		const panel = mount("legendPanel", opts)
		fireEvent.click(within(panel).getByText(/^Swatch(es)?$/))
		fireEvent.click(within(panel).getByText("Line thickness"))
		const row = within(panel).getByLabelText("Swatch color").closest("div")
		const hex = row?.parentElement?.querySelector("input[type=text]") as HTMLInputElement | null
		expect(hex?.value).toBe("")
		expect(hex?.placeholder).toBe([...drawn][0]?.toUpperCase())
		cleanup()
		// The visual's Swatch color (an older shared one, too) overrides it.
		const own = mount("legend", { ...opts, legend: { auxLegendSwatchColor: "#ff0000" } })
		expect(lineStrokes(own)).toEqual(new Set(["#ff0000"]))
	})

	it("the Shape legend's glyphs are ringed as the chart rings its points (the outline is part of the mark)", () => {
		const opts = { encodings: { x: { field: "day" }, y: { field: "value" }, shape: { field: "tier" } } }
		const outlines = (c: HTMLElement) =>
			new Set([...c.querySelectorAll("[data-legend-label]")].map((l) => l.parentElement?.querySelector("svg [stroke]")?.getAttribute("stroke")))
		// The chart's ring: this fixture's channel configs carry the marks'
		// default ring under either theme.
		expect(outlines(mount("legend", opts))).toEqual(new Set([DEFAULT_SHAPE_CONFIG.outlineColor]))
		cleanup()
		expect(outlines(mount("legend", { ...opts, themeId: SYSTEM_DARK_THEME.id }))).toEqual(new Set([DEFAULT_SHAPE_CONFIG.outlineColor]))
		cleanup()
		// Glyphs in the neutral (their color shows another variable) are ringed
		// in the theme's swatch stroke, paired with its swatch fill: never a
		// dark border the marks don't have (Nancy, 2026-12-10).
		const neutral = { encodings: { ...opts.encodings, hue: { field: "day" } } }
		const shapeRings = (c: HTMLElement) =>
			new Set(
				[...(legendSection(c, "shape")?.querySelectorAll("[data-legend-label]") ?? [])].map((l) =>
					l.parentElement?.querySelector("svg [stroke]")?.getAttribute("stroke")
				)
			)
		expect(shapeRings(mount("legend", neutral))).toEqual(new Set([SYSTEM_LIGHT_THEME.legendSwatchStroke]))
		expect(shapeRings(mount("legend", neutral))).not.toContain(DEFAULT_LEGEND_NEUTRAL_STROKE)
		cleanup()
		expect(shapeRings(mount("legend", { ...neutral, themeId: SYSTEM_DARK_THEME.id }))).toEqual(
			new Set([SYSTEM_DARK_THEME.legendSwatchStroke])
		)
	})

	it("a line's points ride along in its swatch by default; Show the points turns them off", () => {
		// Nancy, 2026-12-10: "the points should show by default but you can
		// turn them off." What the chart draws on the line joins its swatch,
		// in the chart's own look.
		const opts = { encodings: { ...LINE, pattern: { field: "tier" } } }
		const points = (c: HTMLElement) => swatchNodes(c, "pointFill").length
		expect(points(mount("legend", opts))).toBeGreaterThan(0)
		cleanup()
		const panel = mount("legendPanel", opts)
		fireEvent.click(within(panel).getByText(/^Swatch(es)?$/))
		fireEvent.click(within(panel).getByLabelText("Show the points"))
		expect(snap?.get(currentLegendConfigAtom).swatchGroups?.pattern?.point?.shown).toBe(false)
		cleanup()
		expect(points(mount("legend", { ...opts, legend: { swatchGroups: { pattern: { point: { shown: false } } } } }))).toBe(0)
	})

	it("an area's legend offers the line segment; picked, it draws the area's line, not the patch", () => {
		// Nancy, 2026-12-10: the line segment is always a swatch shape to pick,
		// except where it would erase what the legend shows.
		const AREA = { x: { field: "day" }, length: { field: "value" }, connection: { field: "region" }, hue: { field: "region" } }
		const filled = { connection: { ...EMPTY_CHANNEL_CONFIGS.connection, fill: "area" } } as Partial<ChannelConfigs>
		const panel = mount("legendPanel", { encodings: AREA, configs: filled })
		fireEvent.click(within(panel).getByText(/^Swatch(es)?$/))
		const segment = within(panel).getAllByRole("button", { name: /^Line segment/ })
		expect(segment.length).toBeGreaterThan(0)
		fireEvent.click(segment[0]!)
		expect(snap?.get(currentLegendConfigAtom).swatchGroups?.hue?.patch?.shape).toBe("line")
		cleanup()
		const c = mount("legend", { encodings: AREA, configs: filled, legend: { swatchGroups: { hue: { patch: { shape: "line" } } } } })
		expect(swatchNodes(c, "body")).toHaveLength(0)
		expect(swatchNodes(c, "line").length).toBeGreaterThan(0)
	})

	it("a Size or Angle legend offers the rectangle and the line segment, which keep each level's size and turn", () => {
		// Nancy, 2026-12-10: the rounded rectangle and the segment are always
		// swatch shapes to pick.
		const TURNED = { x: { field: "day" }, y: { field: "value" }, angle: { field: "tier" }, shape: { field: null }, hue: { field: "tier" } }
		const panel = mount("legendPanel", { encodings: TURNED, configs: { defaultShape: 2 } })
		fireEvent.click(within(panel).getByText(/^Swatch(es)?$/))
		expect(within(panel).getAllByRole("button", { name: /^Rectangle/ }).length).toBeGreaterThan(0)
		expect(within(panel).getAllByRole("button", { name: /^Line segment/ }).length).toBeGreaterThan(0)
		fireEvent.click(within(panel).getAllByRole("button", { name: /^Rectangle/ })[0]!)
		expect(snap?.get(currentLegendConfigAtom).swatchGroups?.hue?.point?.shape).toBe("rect")
		cleanup()
		const key = "hue"
		const turned = (shape: "rect" | "line") =>
			mount("legend", { encodings: TURNED, configs: { defaultShape: 2 }, legend: { swatchGroups: { [key]: { point: { shape } } } } })
		// The rectangle: rounded, and turned by each level's angle.
		const rects = [...turned("rect").querySelectorAll("[data-part-swatch] rect[data-vc-swatch-part]")]
		expect(rects.length).toBe(2)
		expect(new Set(rects.map((r) => r.getAttribute("transform"))).size).toBe(2)
		expect(Number(rects[0]!.getAttribute("rx"))).toBeGreaterThan(1)
		cleanup()
		// The segment: turned by each level's angle.
		const lines = [...turned("line").querySelectorAll("[data-part-swatch] line[data-vc-swatch-part]")]
		expect(lines.length).toBe(2)
		expect(new Set(lines.map((l) => `${l.getAttribute("x2")},${l.getAttribute("y2")}`)).size).toBe(2)
		cleanup()
		// A Size legend: each level's rectangle at its size.
		const SIZED = { x: { field: "day" }, y: { field: "value" }, area: { field: "value" } }
		const sized = mount("legend", { encodings: SIZED, legend: { swatchGroups: { area: { point: { shape: "rect" } } } } })
		const widths = [...sized.querySelectorAll("[data-part-swatch] rect[data-vc-swatch-part]")].map((r) => r.getAttribute("width"))
		expect(widths.length).toBeGreaterThan(1)
		expect(new Set(widths).size).toBe(widths.length)
	})

	it("a fill drawn only to carry a decoded outline is hollow where its color shows another variable", () => {
		// Nancy's review: "the gray fill is not necessary."
		const c = mount("legend", {
			encodings: { x: { field: "region" }, length: { field: "value" }, hue: { field: "region" }, outlineHue: { field: "tier" } },
		})
		const fills = swatchNodes(legendSection(c, "outlineHue") ?? c, "markFill").map((n) => n.getAttribute("fill"))
		expect(fills.length).toBeGreaterThan(0)
		expect(new Set(fills)).toEqual(new Set(["none"]))
	})

	it("the data labels' color starts as Aa, and offers it among the shapes", () => {
		// Its legend starts off (Nancy, 2026-12-11); switched on here.
		const opts = {
			encodings: { x: { field: "day" }, y: { field: "value" } },
			dataLabels: { encodings: { value: { field: "value" }, hue: { field: "tier" } } },
			legend: { hidden: { "label:color": false } },
		}
		const panel = mount("legendPanel", opts)
		fireEvent.click(within(panel).getByText(/^Swatch(es)?$/))
		expect(within(panel).getByLabelText("Text (as the mark)").getAttribute("aria-pressed")).toBe("true")
		fireEvent.click(within(panel).getByLabelText("Rectangle"))
		expect(snap?.get(currentLegendConfigAtom).swatchGroups?.["label:color"]?.label?.shape).toBe("rect")
		cleanup()
		const legend = mount("legend", { ...opts, legend: { ...opts.legend, swatchShapes: { "label:color": "rect" } } })
		expect(legend.querySelectorAll("[data-part-swatch] text")).toHaveLength(0)
		expect(legend.querySelectorAll("[data-part-swatch] rect").length).toBeGreaterThan(0)
	})
})
