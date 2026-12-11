import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { DEFAULT_CATEGORICAL_HUE_CONFIG, EMPTY_CHANNEL_CONFIGS, type ChannelConfigs } from "../../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG, DEFAULT_LEGEND_CONFIG, type LegendConfig } from "../../../lib/labelsConfig"
import { CATEGORICAL_HUE_PALETTE } from "../../../lib/scales"
import { SYSTEM_LIGHT_THEME, themeOf } from "../../../lib/systemThemes"
import { emptyEncodings, type Encodings, type Theme } from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentLegendConfigAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	themeAtom,
} from "../../../store/atoms"
import { LegendPanel } from "../../sidebar/LegendPanel"
import { Legend } from "../Legend"

/** Where a swatch STARTS while the chart stores no shape of its own
 *  (lib/legendSwatch): a copy of how the chart's mark draws its level — a
 *  line (with its point, where points are drawn on it), the marks' glyph —
 *  else the theme's swatch shape. A chart's own shape wins; a chart saved
 *  before the rule keeps the old one (`swatchStart: "theme"`). */

afterEach(cleanup)

const ID = "ds-swatch-start"
const ROWS = ["A", "B", "C"].flatMap((c, i) => [
	{ year: "2016", value: String(10 + i * 7), cat: c, other: i % 2 ? "x" : "y" },
	{ year: "2017", value: String(12 + i * 5), cat: c, other: i % 2 ? "x" : "y" },
])

const mount = (
	encodings: Partial<Encodings>,
	opts: { configs?: Partial<ChannelConfigs>; legend?: Partial<LegendConfig>; theme?: Theme } = {}
) => {
	installInMemoryLocalStorage()
	const init = (s: TestStore) => {
		s.set(loadedDatasetsAtom, {
			[ID]: buildDataset({
				id: ID,
				name: "d",
				fields: [
					{ name: "year", inferredType: "categorical" },
					{ name: "value", inferredType: "quantitative" },
					{ name: "cat", inferredType: "categorical" },
					{ name: "other", inferredType: "categorical" },
				],
				rows: ROWS,
			}),
		})
		s.set(currentDatasetIdAtom, ID)
		s.set(previewVersionIdAtom, null)
		s.set(currentEncodingsAtom, { ...emptyEncodings(), ...encodings })
		s.set(currentChannelConfigsAtom, {
			...EMPTY_CHANNEL_CONFIGS,
			categoricalPalette: [...CATEGORICAL_HUE_PALETTE],
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
			...opts.configs,
		} as ChannelConfigs)
		s.set(currentFieldOverridesAtom, {})
		s.set(currentFieldLevelOrdersAtom, {})
		s.set(currentLabelsAtom, { ...DEFAULT_LABELS_CONFIG, legendTitles: {} })
		s.set(currentLegendConfigAtom, { ...DEFAULT_LEGEND_CONFIG, ...opts.legend })
		s.set(themeAtom, opts.theme ?? themeOf(SYSTEM_LIGHT_THEME))
	}
	const { container } = render(
		<TestProvider initializeState={init}>
			<div data-legend-under-test>
				<Legend />
			</div>
			<div data-panel-under-test>
				<LegendPanel />
			</div>
		</TestProvider>
	)
	const legend = container.querySelector("[data-legend-under-test]") as HTMLElement
	const panel = container.querySelector("[data-panel-under-test]") as HTMLElement
	return {
		/** The first level's swatch, as a form: "rect", "glyph", "line", or
		 *  the line through the glyph. */
		form: (): string => {
			const row = legend.querySelector("[data-legend-label]")?.parentElement
			const svg = row?.querySelector("svg")
			if (!svg) return row?.querySelector("span[style]") ? "rect" : "none"
			if (svg.querySelector("rect[data-vc-swatch-part]")) return "rect"
			const line = !!svg.querySelector("line")
			const glyph = !!svg.querySelector("path, circle")
			return line && glyph ? "line+glyph" : line ? "line" : glyph ? "glyph" : "rect"
		},
		/** The Swatch entry's element groups, as the panel lists them. */
		swatchGroups: (): string[] => {
			fireEvent.click(within(panel).getByText(/^Swatch(es)?$/))
			return [...panel.querySelectorAll<HTMLElement>("[data-swatch-group]")].map((g) => g.dataset.swatchGroup ?? "")
		},
		/** The first level's swatch. */
		legendSvg: (): SVGSVGElement | null =>
			legend.querySelector("[data-legend-label]")?.parentElement?.querySelector("svg") ?? null,
		/** The first level's line width, where its swatch draws a line. */
		lineWidth: (): string | null =>
			legend.querySelector("[data-legend-label]")?.parentElement?.querySelector("svg line")?.getAttribute("stroke-width") ??
			null,
		/** The swatch-shape chip the panel shows pressed (its label names the
		 *  default: "as the mark" / "theme default"). */
		pressedChip: (): string | null => {
			fireEvent.click(within(panel).getByText(/^Swatch(es)?$/))
			return panel.querySelector('button[aria-pressed="true"]')?.getAttribute("aria-label") ?? null
		},
	}
}

const HUE = { hue: { field: "cat" } }
const BAR = { x: { field: "year" }, length: { field: "value" }, ...HUE }
const SCATTER = { x: { field: "value" }, y: { field: "value" }, ...HUE }
const LINE = { x: { field: "year" }, y: { field: "value" }, connection: { field: "cat" }, ...HUE }
const AREA = { x: { field: "year" }, length: { field: "value" }, connection: { field: "cat" }, ...HUE }
/** An area chart fills its layers (Connection → Fill "Area"; untouched,
 *  "Line" draws no patch). */
const AREA_FILL: Partial<ChannelConfigs> = { connection: { fill: "area" } as never }
const HEATMAP = { x: { field: "year" }, y: { field: "other" }, ...HUE }
const PIE = { angle: { field: "value" }, ...HUE }
const RADAR = { r: { field: "value" }, angle: { field: "year" }, connection: { field: "cat" }, ...HUE }
const COMBO = { x: { field: "year" }, y: { field: "value" }, length: { field: "value" }, ...HUE }
const POINTS_OFF: Partial<ChannelConfigs> = { connection: { pointSampling: "none" } as never }
const FILLED: Partial<ChannelConfigs> = { connection: { fillPolygon: true } as never }
/** A line chart's Line in Color's colors (what a line chart stores for it
 *  when Color is mapped); with none stored its lines are one color. */
const LINE_FOLLOWS: Partial<ChannelConfigs> = {
	colorSlots: {
		line: { field: "cat", singleColor: "#000000", hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} } },
	},
}
const LINE_ALONE = { x: { field: "year" }, y: { field: "value" }, connection: { field: "cat" } }
const THICKNESS: Partial<ChannelConfigs> = {
	connection: { thickness: 2, thicknessField: "cat", thicknessByValue: { A: 1, B: 4, C: 8 } } as never,
}
const LINE_BY_OTHER: Partial<ChannelConfigs> = {
	colorSlots: {
		line: {
			field: "other",
			singleColor: "#000000",
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
			palette: ["#111111", "#222222"],
		},
	},
}

/** The form a chip's label names: "Circle (as the mark)" → a glyph. */
const chipForm = (chip: string | null): string => {
	const name = chip?.replace(/ \(.*\)$/, "") ?? ""
	return name === "Rectangle" ? "rect" : name === "Line segment" ? "line" : name === "Text" ? "text" : "glyph"
}
const BARS_COMBO: Partial<ChannelConfigs> = { length: { render: "bars" } as never }

describe("a swatch starts as the chart's mark draws its level", () => {
	it.each([
		["a scatter: the marks' glyph", SCATTER, {}, "glyph"],
		["a line chart: the line with its point", LINE, LINE_FOLLOWS, "line+glyph"],
		["a line chart whose lines are one color (a dumbbell's connector): the glyph", LINE, {}, "glyph"],
		["a line chart with no points: the line", LINE, { ...LINE_FOLLOWS, ...POINTS_OFF }, "line"],
		["an unfilled radar: the line with its point", RADAR, {}, "line+glyph"],
		["a bar chart: the theme's shape (the rectangle)", BAR, {}, "rect"],
		["an area chart's patch: the theme's shape", AREA, AREA_FILL, "rect"],
		["a heatmap: the theme's shape", HEATMAP, {}, "rect"],
		["a pie: the theme's shape", PIE, {}, "rect"],
		["a combo's bars: the theme's shape", COMBO, BARS_COMBO, "rect"],
	] as const)("%s", (_name, encodings, configs, form) => {
		expect(mount(encodings, { configs }).form()).toBe(form)
	})

	it("the chart's own Swatch shape wins", () => {
		expect(mount(SCATTER, { legend: { swatchShapes: { hue: "rect" } } }).form()).toBe("rect")
		cleanup()
		// A shape picked on a line chart keeps the line through it.
		expect(mount(LINE, { configs: LINE_FOLLOWS, legend: { swatchShapes: { hue: 1 } } }).form()).toBe("line+glyph")
		cleanup()
		expect(mount(LINE, { legend: { swatchShapes: { hue: "rect" } } }).form()).toBe("rect")
	})

	it("the default chip says what the default is: the mark's own, or the theme's", () => {
		expect(mount(SCATTER).pressedChip()).toBe("Circle (as the mark)")
		cleanup()
		expect(mount(LINE).pressedChip()).toBe("Circle (as the mark)")
		cleanup()
		expect(mount(LINE, { configs: { ...LINE_FOLLOWS, ...POINTS_OFF } }).pressedChip()).toBe("Line segment (as the mark)")
		cleanup()
		expect(mount(BAR).pressedChip()).toBe("Rectangle (theme default)")
	})

	it.each([
		["a scatter's Color", SCATTER, {}, undefined],
		["a line chart's Color", LINE, LINE_FOLLOWS, undefined],
		["a line chart's Color, its lines one color", LINE, {}, undefined],
		["a line chart's Color, no points", LINE, { ...LINE_FOLLOWS, ...POINTS_OFF }, undefined],
		["an unfilled radar's Color", RADAR, {}, undefined],
		["a bar chart's Color", BAR, {}, undefined],
		["a heatmap's Color", HEATMAP, {}, undefined],
		["a pie's Color", PIE, {}, undefined],
		["a combo's Color", COMBO, BARS_COMBO, undefined],
		// A Line legend: the line leads, its points riding on it.
		["a line chart's Line thickness", LINE_ALONE, THICKNESS, undefined, "line"],
		["a line chart's Line color (its own legend)", LINE_ALONE, LINE_BY_OTHER, undefined, "line"],
		["a bar chart's Color on a circle theme", BAR, {}, { ...themeOf(SYSTEM_LIGHT_THEME), legendSwatchShape: 0 }],
	] as const)("the default chip names what is drawn: %s", (_name, encodings, configs, theme, lead?: string) => {
		const c = mount(encodings, { configs, ...(theme ? { theme } : {}) })
		const drawn = c.form()
		const chip = c.pressedChip()
		// The line through the glyph is the glyph's chip (a line chart's
		// line runs through whatever glyph is picked) — but where the line
		// leads and the points ride on it, the line's.
		expect(chipForm(chip), `${chip} vs ${drawn}`).toBe(lead ?? (drawn === "line+glyph" ? "glyph" : drawn))
	})

	it("an area chart's or a filled radar's patch starts as its rectangle, its line along its top", () => {
		for (const [encodings, configs] of [
			[AREA, AREA_FILL],
			[RADAR, FILLED],
		] as const) {
			const c = mount(encodings, { configs })
			expect(c.form()).toBe("rect")
			// The patch's own shape row comes first, on its rectangle whatever
			// the theme's shape.
			expect(c.pressedChip()).toBe("Rectangle (as the mark)")
			cleanup()
		}
	})

	it("a shape picked for that patch draws it with its line as the border (Nancy, 2026-12-09)", () => {
		for (const [encodings, configs] of [
			[AREA, AREA_FILL],
			[RADAR, FILLED],
		] as const) {
			const c = mount(encodings, { configs, legend: { swatchGroups: { hue: { patch: { shape: 0 } } } } })
			// The patch a circle, the point on it; no line along a top.
			expect(c.form()).toBe("glyph")
			const svg = c.legendSvg()
			expect(svg?.querySelector("line")).toBeNull()
			const glyphs = [...(svg?.querySelectorAll("path, circle") ?? [])]
			expect(glyphs.length).toBeGreaterThanOrEqual(1)
			const border = glyphs[0]?.getAttribute("stroke")
			expect(border && border !== "none").toBe(true)
			cleanup()
		}
	})

	it("the shape leaves out a point that only repeats it, and the Point rows with it; a point with a Shape of its own stays", () => {
		const shaped = { swatchGroups: { hue: { patch: { shape: 0 } } } }
		// Untouched: the patch and the point each have rows.
		let c = mount(AREA, { configs: AREA_FILL })
		expect(c.swatchGroups()).toContain("point")
		cleanup()
		// A circle picked: the point, Color's colors again, is left out.
		c = mount(AREA, { configs: AREA_FILL, legend: shaped })
		expect(c.legendSvg()?.querySelectorAll("path, circle")).toHaveLength(1)
		expect(c.swatchGroups()).not.toContain("point")
		cleanup()
		// Shape on the points: the point shows its glyph, on the circle.
		c = mount({ ...AREA, shape: { field: "cat" } }, { configs: AREA_FILL, legend: shaped })
		expect(c.legendSvg()?.querySelectorAll("path, circle").length).toBeGreaterThanOrEqual(2)
	})

	it("a line chart's Line color legend: the line with its points riding on it, in their own color", () => {
		// Nancy, 2026-12-10: "the points should show by default but you can
		// turn them off" — what the chart draws on the line rides along.
		const c = mount(LINE_ALONE, { configs: LINE_BY_OTHER })
		expect(c.form()).toBe("line+glyph")
		expect(c.pressedChip()).toBe("Line segment (as the mark)")
		cleanup()
		// Points varying by its variable (Color there): the line with its point.
		const pointed = mount({ ...LINE_ALONE, hue: { field: "other" } }, { configs: LINE_BY_OTHER })
		expect(pointed.form()).toBe("line+glyph")
	})

	it("a part drawn alike for every level stays out of the swatch", () => {
		// A dumbbell: its connector joins two levels, in one color.
		const dumbbell = { x: { field: "value" }, y: { field: "cat" }, connection: { field: "cat" }, hue: { field: "year" } }
		expect(mount(dumbbell).form()).toBe("glyph")
		cleanup()
		// A lollipop's stems in one color: the dot alone; in Color's colors,
		// the stem through it.
		const lollipop = { x: { field: "year" }, y: { field: "value" }, ...HUE }
		const stems = { connection: { axisStem: "x-axis" } as never }
		expect(mount(lollipop, { configs: stems }).form()).toBe("glyph")
		cleanup()
		const colored = {
			...stems,
			colorSlots: { stem: { field: "cat", singleColor: "#000000", hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} } } },
		}
		expect(mount(lollipop, { configs: colored }).form()).toBe("line+glyph")
	})

	it("a line thickness legend starts as the line, its points riding on it", () => {
		const c = mount(LINE_ALONE, { configs: THICKNESS })
		expect(c.form()).toBe("line+glyph")
		expect(c.pressedChip()).toBe("Line segment (as the mark)")
	})

	it("the chart's line draws at its own thickness", () => {
		const c = mount(LINE, { configs: { ...LINE_FOLLOWS, connection: { thickness: 6 } as never } })
		expect(c.form()).toBe("line+glyph")
		expect(c.lineWidth()).toBe("6")
	})

	it("the theme's swatch shape is the fallback: a circle theme makes a bar chart's circles, not a line chart's", () => {
		const theme = { ...themeOf(SYSTEM_LIGHT_THEME), legendSwatchShape: 0 }
		expect(mount(BAR, { theme }).form()).toBe("glyph")
		cleanup()
		expect(mount(LINE, { theme, configs: { ...LINE_FOLLOWS, ...POINTS_OFF } }).form()).toBe("line")
		cleanup()
		expect(mount(LINE, { theme, configs: LINE_FOLLOWS }).form()).toBe("line+glyph")
	})

	it("a chart saved before keeps the old start: the theme's shape, whatever the marks", () => {
		const pinned = { swatchStart: "theme" as const }
		expect(mount(SCATTER, { legend: pinned }).form()).toBe("rect")
		cleanup()
		expect(mount(LINE, { legend: pinned }).form()).toBe("rect")
		cleanup()
		expect(mount(SCATTER, { legend: pinned }).pressedChip()).toBe("Rectangle (theme default)")
	})

	it("…as the old resolver had it: never the rectangle where it can't show what the swatch carries", () => {
		const pinned = { swatchStart: "theme" as const }
		// A line through it (the Line in Color's colors): the circle, the line kept.
		expect(mount(LINE, { configs: LINE_FOLLOWS, legend: pinned }).form()).toBe("line+glyph")
		cleanup()
		// A size: the marks' glyph ("Lines by State and Region"'s PointSize).
		expect(mount({ x: { field: "value" }, y: { field: "value" }, area: { field: "value" } }, { legend: pinned }).form()).toBe(
			"glyph"
		)
		cleanup()
		// Color and Shape on one variable: the glyph ringed as the chart rings
		// it, never the dark stroke of a gray Shape legend ("Marina's grades").
		const ringed = mount(
			{ x: { field: "value" }, y: { field: "value" }, hue: { field: "cat" }, shape: { field: "cat" } },
			{ configs: { shape: { outlineColor: "#ffffff", outlineWidth: 1.5 } as never }, legend: pinned }
		)
		expect(ringed.legendSvg()?.querySelector("path")?.getAttribute("stroke")).toBe("#ffffff")
		cleanup()
		// A varying outline: the marks' glyph.
		expect(mount({ x: { field: "value" }, y: { field: "value" }, outlineHue: { field: "cat" } }, { legend: pinned }).form()).toBe(
			"glyph"
		)
	})
})
