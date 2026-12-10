import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { DEFAULT_CATEGORICAL_HUE_CONFIG, EMPTY_CHANNEL_CONFIGS, type ChannelConfigs } from "../../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG, DEFAULT_LEGEND_CONFIG, type LegendConfig } from "../../../lib/labelsConfig"
import { CATEGORICAL_HUE_PALETTE } from "../../../lib/scales"
import { LIGHT_THEME_BASE } from "../../../lib/systemThemes"
import { emptyEncodings, type Encodings, type Theme } from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentLegendConfigAtom,
	currentThemeIdAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	themeAtom,
} from "../../../store/atoms"
import { useLegendPanelModel } from "../../sidebar/legend/useLegendPanelModel"
import { Legend } from "../Legend"

/** An area chart's legend (lib/legendSections' layer pass): legends
 *  combining, everything varying by one variable is ONE legend, each entry
 *  drawn as the chart draws the level — the patch in the layer's fill, its
 *  edge in the Line's color, and while points are drawn the point on top in
 *  its fill, ring, glyph and size. A point-only encoding with no points
 *  drawn has no legend at all. */

afterEach(cleanup)

const ID = "ds-layer-legend"
const CATS = ["A", "B", "C", "D"]
const ROWS = CATS.flatMap((c, i) => [
	{ year: "2016", value: String(10 + i * 7), cat: c, other: i % 2 ? "x" : "y", grade: `g${i + 1}` },
	{ year: "2017", value: String(12 + i * 5), cat: c, other: i % 2 ? "x" : "y", grade: `g${i + 1}` },
])
const HUE = Object.fromEntries(CATS.map((c, i) => [c, CATEGORICAL_HUE_PALETTE[i] ?? ""]))

/** The "Legends shown" rows, as the Legend panel lists them. */
const ShownRows = () => {
	const m = useLegendPanelModel()
	return <div data-rows={m.shownRows.map((r) => r.label).join("\n")} />
}

const mount = (
	encodings: Partial<Encodings>,
	configs: Partial<ChannelConfigs> = {},
	legend: Partial<LegendConfig> = {},
	theme?: Theme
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
					{ name: "grade", inferredType: "ordinal" },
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
			...configs,
			// An area chart fills its layers (Connection → Fill "Area"); the
			// untouched fill is "Line", which draws no patch.
			...(encodings.connection?.field ? { connection: { fill: "area", ...configs.connection } } : {}),
		} as ChannelConfigs)
		s.set(currentFieldOverridesAtom, {})
		s.set(currentFieldLevelOrdersAtom, {})
		s.set(currentLabelsAtom, { ...DEFAULT_LABELS_CONFIG, legendTitles: {} })
		s.set(currentLegendConfigAtom, { ...DEFAULT_LEGEND_CONFIG, ...legend })
		if (theme) {
			// Not in the themes list: the current theme falls back to this one.
			s.set(themeAtom, theme)
			s.set(currentThemeIdAtom, "test-theme-not-listed")
		}
	}
	const { container } = render(
		<TestProvider initializeState={init}>
			<ShownRows />
			<div data-legend-under-test>
				<Legend />
			</div>
		</TestProvider>
	)
	const legendEl = container.querySelector("[data-legend-under-test]") as HTMLElement
	return {
		sectionKeys: () =>
			[...legendEl.querySelectorAll<HTMLElement>("[data-legend-section-key]")].map((e) => e.dataset.legendSectionKey),
		rows: (): string[] =>
			(container.querySelector("[data-rows]")?.getAttribute("data-rows") ?? "").split("\n").filter((r) => r !== ""),
		/** The swatch column the legend reserves (two legends stacked), and
		 *  the widest layer swatch it draws. */
		columns: () => ({
			reserved: Number.parseFloat(
				[...legendEl.querySelectorAll<HTMLElement>("[style]")]
					.map((e) => e.style.getPropertyValue("--vc-legend-swatch-col"))
					.find((v) => v !== "") ?? "NaN"
			),
			drawn: Math.max(
				...[...legendEl.querySelectorAll("[data-vc-swatch-part='body']")].map((p) =>
					Number(p.closest("svg")?.getAttribute("width") ?? Number.NaN)
				)
			),
		}),
		/** Each level's swatch, by label: its patch's fill, its edge, its point. */
		entry: (label: string) => {
			const row = legendEl.querySelector(`[data-legend-label="${label}"]`)?.parentElement
			const patch = row?.querySelector("[data-vc-swatch-part='body']")
			const edge = row?.querySelector("[data-vc-swatch-part='line']")
			const point = row?.querySelector(
				"[data-vc-swatch-part='pointFill'] path, [data-vc-swatch-part='pointFill'] circle, [data-vc-swatch-part='pointOutline'] path"
			)
			return {
				patch: patch?.getAttribute("fill") ?? null,
				edge: edge ? { stroke: edge.getAttribute("stroke"), width: edge.getAttribute("stroke-width") } : null,
				point: point
					? {
							d: point.getAttribute("d"),
							fill: point.getAttribute("fill"),
							ring: point.getAttribute("stroke"),
							// A circle's radius, off its path (`M r,0 A r,r …`).
							r: Number(/^M([\d.]+),0A/.exec(point.getAttribute("d") ?? "")?.[1] ?? Number.NaN),
						}
					: null,
			}
		},
	}
}

const AREA = { x: { field: "year" }, length: { field: "value" }, connection: { field: "cat" } }
const categorical = (colors: Record<string, string>) => ({ kind: "categorical", colors, stackMode: "stack" }) as never
const POINT_COLORS = { A: "#112233", B: "#445566", C: "#778899", D: "#aabbcc" }
const POINT_FILL: Partial<ChannelConfigs> = {
	colorSlots: { areaPointFill: { field: "cat", singleColor: "#000000", hue: categorical(POINT_COLORS) } },
}
const LINE_COLORS = ["#111111", "#222222", "#333333", "#444444"]
const LINE_OWN: Partial<ChannelConfigs> = {
	colorSlots: {
		line: {
			field: "cat",
			singleColor: "#000000",
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
			palette: LINE_COLORS,
		},
	},
}
const POINTS_OFF: Partial<ChannelConfigs> = { connection: { pointSampling: "none" } as never }

describe("an area chart's legend: one per variable, drawn as the layers", () => {
	it("Color, Shape and the points' fill on one variable: one legend, named for each part", () => {
		const c = mount({ ...AREA, hue: { field: "cat" }, shape: { field: "cat" } }, POINT_FILL)
		expect(c.sectionKeys()).toEqual(["hue"])
		// Each Vary by its box; the Line, following Color, its own (Nancy,
		// 2026-12-09: followers get a box of their own).
		expect(c.rows()).toEqual(["Color · Shape · Line color (follows Color) · Point fill color"])
	})

	it("each entry: the patch in the layer's fill, its edge the Line, the point in its fill, ring and glyph", () => {
		const c = mount({ ...AREA, hue: { field: "cat" }, shape: { field: "cat" } }, POINT_FILL)
		const glyphs = new Set<string | null | undefined>()
		for (const level of CATS) {
			const e = c.entry(level)
			expect(e.patch).toBe(HUE[level])
			// Untouched, the Line takes its layer's color, at its thickness.
			expect(e.edge).toEqual({ stroke: HUE[level], width: "2" })
			expect(e.point?.fill).toBe(POINT_COLORS[level as keyof typeof POINT_COLORS])
			// The marks' white ring.
			expect(e.point?.ring).toBe("#ffffff")
			glyphs.add(e.point?.d)
		}
		// Shape on the variable: a glyph per level.
		expect(glyphs.size).toBe(CATS.length)
	})

	it("the Line in colors of its own borders each patch; the points on Auto take them", () => {
		const c = mount({ ...AREA, hue: { field: "cat" } }, LINE_OWN)
		expect(c.sectionKeys()).toEqual(["hue"])
		expect(c.rows()).toEqual(["Color · Line color · Point fill color (follows Line color)"])
		CATS.forEach((level, i) => {
			const e = c.entry(level)
			expect(e.patch).toBe(HUE[level])
			expect(e.edge?.stroke).toBe(LINE_COLORS[i])
			expect(e.point?.fill).toBe(LINE_COLORS[i])
		})
	})

	it("Outline color on the variable: each level's point ringed in its color", () => {
		const rings = { A: "#000011", B: "#000022", C: "#000033", D: "#000044" }
		const c = mount(
			{ ...AREA, hue: { field: "cat" }, outlineHue: { field: "cat" } },
			{ outlineHue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: rings } }
		)
		expect(c.sectionKeys()).toEqual(["hue"])
		for (const level of CATS) expect(c.entry(level).point?.ring).toBe(rings[level as keyof typeof rings])
	})

	it("Size on the variable: each level's point at its size, the swatch grown to fit", () => {
		const c = mount({ ...AREA, connection: { field: "grade" }, hue: { field: "grade" }, area: { field: "grade" } })
		expect(c.sectionKeys()).toEqual(["hue"])
		expect(c.rows()).toEqual(["Color · Size · Line color (follows Color) · Point fill color (follows Color)"])
		const radii = ["g1", "g2", "g3", "g4"].map((g) => c.entry(g).point?.r ?? Number.NaN)
		for (let i = 1; i < radii.length; i++) expect(radii[i]).toBeGreaterThan(radii[i - 1] ?? Number.POSITIVE_INFINITY)
	})

	it("the legend's swatch column fits the largest point, as the width estimate reserves it", () => {
		// Two legends stacked share one swatch column.
		const c = mount({
			...AREA,
			connection: { field: "grade" },
			hue: { field: "grade" },
			area: { field: "grade" },
			shape: { field: "other" },
		})
		const { reserved, drawn } = c.columns()
		// The largest point outgrows the patch…
		expect(drawn).toBeGreaterThan(22)
		// …and the estimate reserves exactly what is drawn.
		expect(reserved).toBe(drawn)
	})

	it("points off: no point, and no legend for what only the points draw", () => {
		const c = mount({ ...AREA, hue: { field: "cat" }, shape: { field: "cat" } }, { ...POINT_FILL, ...POINTS_OFF })
		expect(c.sectionKeys()).toEqual(["hue"])
		expect(c.rows()).toEqual(["Color · Line color (follows Color)"])
		for (const level of CATS) {
			const e = c.entry(level)
			expect(e.point).toBeNull()
			// The patch and its edge still draw.
			expect(e.edge?.stroke).toBe(HUE[level])
		}
		// Shape on another variable draws nothing either.
		const other = mount({ ...AREA, hue: { field: "cat" }, shape: { field: "other" } }, POINTS_OFF)
		expect(other.sectionKeys()).toEqual(["hue"])
		expect(other.rows()).toEqual(["Color · Line color (follows Color)"])
	})

	it("a part on another variable keeps a legend of its own; the points here draw the marks' shape", () => {
		const c = mount({ ...AREA, hue: { field: "cat" }, shape: { field: "other" } })
		expect(c.sectionKeys()).toEqual(["hue", "shape"])
		expect(c.rows()).toEqual(["Color · Line color (follows Color) · Point fill color (follows Color)", "Shape"])
		expect(new Set(CATS.map((level) => c.entry(level).point?.d)).size).toBe(1)
	})

	it("combine off: each keeps its own legend, the Color legend as it was", () => {
		const c = mount({ ...AREA, hue: { field: "cat" }, shape: { field: "cat" } }, POINT_FILL, {
			combineSameVariable: false,
		})
		// Each Vary by its own legend — the Line's, following Color, too.
		expect(c.sectionKeys()).toEqual(["hue", "shape", "color:line", "color:areaPointFill"])
		expect(c.entry("A").point).toBeNull()
		expect(c.entry("A").edge).toBeNull()
	})

	it("a filled radar on Auto, on a theme with a fill palette: the outline keeps Color's palette, as the chart draws it", () => {
		// The body on Auto takes the theme's FILL palette; the outline, on
		// Auto too, keeps the points' color (RadarPlot's \`bodyOnAuto\`) — not
		// the body's, which the legend drew before (\`RADAR_LINE_INHERIT\`).
		const fills = ["#aa0000", "#00aa00", "#0000aa", "#aaaa00"]
		const theme = {
			...LIGHT_THEME_BASE,
			categoricalPalettes: [...LIGHT_THEME_BASE.categoricalPalettes, { id: "fills", name: "Fills", colors: fills }],
			defaultFillPaletteId: "fills",
		} as Theme
		const RADAR = { r: { field: "value" }, angle: { field: "year" }, connection: { field: "cat" }, hue: { field: "cat" } }
		// Color on the theme's own palette (`colorAtThemePalette`).
		const own = theme.categoricalPalettes.find((p) => p.id === theme.defaultCategoricalPaletteId)
		const c = mount(
			RADAR,
			{
				connection: { fillPolygon: true } as never,
				categoricalPaletteId: theme.defaultCategoricalPaletteId,
				categoricalPalette: [...(own?.colors ?? [])],
			},
			{},
			theme
		)
		for (const [i, level] of CATS.entries()) {
			const e = c.entry(level)
			expect(e.patch).toBe(fills[i])
			expect(e.edge?.stroke).toBe(e.point?.fill)
		}
	})

	it("a filled radar: its legend is the polygon's patch, its Line the edge, the point on top", () => {
		const RADAR = { r: { field: "value" }, angle: { field: "year" }, connection: { field: "cat" } }
		const rings = { A: "#000011", B: "#000022", C: "#000033", D: "#000044" }
		const polygons = { A: "#102030", B: "#405060", C: "#708090", D: "#a0b0c0" }
		const c = mount(
			{ ...RADAR, hue: { field: "cat" }, shape: { field: "cat" }, outlineHue: { field: "cat" } },
			{
				connection: { fillPolygon: true } as never,
				outlineHue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: rings },
				colorSlots: { polygonFill: { field: "cat", singleColor: "#000000", hue: categorical(polygons) } },
			}
		)
		expect(c.sectionKeys()).toEqual(["hue"])
		expect(c.rows()).toEqual([
			"Color · Outline color · Shape · Line color (follows Polygon fill color) · Polygon fill color",
		])
		const glyphs = new Set<string | null | undefined>()
		for (const level of CATS) {
			const e = c.entry(level)
			// The patch in the polygon's own fill; the points are the marks,
			// filled by Color and ringed by Outline color.
			expect(e.patch).toBe(polygons[level as keyof typeof polygons])
			// The outline takes the polygon's own color once it has one
			// (`RADAR_LINE_INHERIT`).
			expect(e.edge?.stroke).toBe(polygons[level as keyof typeof polygons])
			expect(e.point?.fill).toBe(HUE[level])
			expect(e.point?.ring).toBe(rings[level as keyof typeof rings])
			glyphs.add(e.point?.d)
		}
		expect(glyphs.size).toBe(CATS.length)
		cleanup()
		// Points off: patch and edge, no point, no point-only legend.
		const off = mount(
			{ ...RADAR, hue: { field: "cat" }, shape: { field: "cat" } },
			{ connection: { fillPolygon: true, pointSampling: "none" } as never }
		)
		// Color's own part, the points, isn't drawn: the polygon and its line
		// keep the boxes, following nothing listed.
		expect(off.rows()).toEqual(["Line color · Polygon fill color"])
		expect(off.entry("A").point).toBeNull()
		expect(off.entry("A").edge?.stroke).toBe(HUE.A)
	})

	it("a point in one color for every level, or a Line in one color, rides along in the chart's color", () => {
		// What the chart draws on the layer joins its swatch (Nancy,
		// 2026-12-10: "the points should show by default"), in its own look.
		const single = mount(
			{ ...AREA, hue: { field: "cat" } },
			{ colorSlots: { areaPointFill: { field: null, singleColor: "#123456" } } }
		)
		expect(single.entry("A").point?.fill).toBe("#123456")
		// The Line still follows Color: the edge stays.
		expect(single.entry("A").edge?.stroke).toBe(HUE.A)
		cleanup()
		// One line color for every layer: the edge in it, and the points,
		// which take the line's color.
		const oneLine = mount({ ...AREA, hue: { field: "cat" } }, { connection: { strokeColor: "#222222" } as never })
		expect(oneLine.entry("A").edge?.stroke).toBe("#222222")
		expect(oneLine.entry("A").point?.fill).toBe("#222222")
	})

	it("hiding a part takes what it adds out of the swatch; its row stays", () => {
		const shapeOff = mount({ ...AREA, hue: { field: "cat" }, shape: { field: "cat" } }, POINT_FILL, {
			hidden: { shape: true },
		})
		expect(shapeOff.rows()).toEqual(["Color · Shape · Line color (follows Color) · Point fill color"])
		// The marks' own shape for every level; the fill still decoded.
		expect(new Set(CATS.map((level) => shapeOff.entry(level).point?.d)).size).toBe(1)
		expect(shapeOff.entry("A").point?.fill).toBe(POINT_COLORS.A)
		cleanup()
		const fillOff = mount({ ...AREA, hue: { field: "cat" }, shape: { field: "cat" } }, POINT_FILL, {
			hidden: { "color:areaPointFill": true },
		})
		expect(fillOff.rows()).toEqual(["Color · Shape · Line color (follows Color) · Point fill color"])
		// Its fill's Vary by is off: the point draws one neutral fill (rule 7:
		// a hidden variable paints the neutral), its glyph still decoded.
		expect(new Set(CATS.map((level) => fillOff.entry(level).point?.fill)).size).toBe(1)
		expect(new Set(CATS.map((level) => fillOff.entry(level).point?.d)).size).toBe(CATS.length)
	})
})
