import { cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../../testSupport/fixtures"
import { attrs, swatchNodes, swatchStrokes } from "../../../../../testSupport/legendSwatches"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_SHAPE_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
} from "../../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG, DEFAULT_LEGEND_CONFIG, type LegendConfig } from "../../../lib/labelsConfig"
import { CATEGORICAL_HUE_PALETTE, symbolExtent } from "../../../lib/scales"
import { SYSTEM_LIGHT_THEME } from "../../../lib/systemThemes"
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
import { Legend } from "../Legend"

/** How the Legend draws its levels — gradient bars and break swatches,
 *  combined glyphs, color rules, default opacity, Size by rank, pinned
 *  orders, entry columns — on a real chart (a scatter unless said), as the
 *  rebuilt composition draws them. (These were checks on the old
 *  per-channel renderers, carried over.) */

afterEach(cleanup)

let snap: TestStore | null = null

const ID = "ds-legend-looks"
const ROWS = [
	{ x: "1", score: "1", cat: "A", grade: "low", n: "5" },
	{ x: "2", score: "5", cat: "B", grade: "med", n: "25" },
	{ x: "3", score: "10", cat: "C", grade: "high", n: "5" },
	{ x: "4", score: "25", cat: "A", grade: "low", n: "25" },
	{ x: "5", score: "50", cat: "B", grade: "med", n: "5" },
	{ x: "6", score: "100", cat: "C", grade: "high", n: "25" },
]

const mount = (
	encodings: Partial<Encodings>,
	opts: {
		configs?: Partial<ChannelConfigs>
		legend?: Partial<LegendConfig>
		levelOrders?: Record<string, string[]>
	} = {}
) => {
	installInMemoryLocalStorage()
	const init = (s: TestStore) => {
		snap = s
		s.set(loadedDatasetsAtom, {
			[ID]: buildDataset({
				id: ID,
				name: "d",
				fields: [
					{ name: "x", inferredType: "quantitative" },
					{ name: "score", inferredType: "quantitative" },
					{ name: "cat", inferredType: "categorical" },
					{ name: "grade", inferredType: "ordinal" },
					{ name: "n", inferredType: "categorical" },
				],
				rows: ROWS,
			}),
		})
		s.set(currentDatasetIdAtom, ID)
		s.set(previewVersionIdAtom, null)
		s.set(currentEncodingsAtom, { ...emptyEncodings(), x: { field: "x" }, y: { field: "score" }, ...encodings })
		s.set(currentChannelConfigsAtom, {
			...EMPTY_CHANNEL_CONFIGS,
			categoricalPalette: [...CATEGORICAL_HUE_PALETTE],
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
			...opts.configs,
		} as ChannelConfigs)
		s.set(currentFieldOverridesAtom, {})
		s.set(currentFieldLevelOrdersAtom, opts.levelOrders ?? {})
		s.set(currentLabelsAtom, { ...DEFAULT_LABELS_CONFIG, legendTitles: {} })
		s.set(currentLegendConfigAtom, { ...DEFAULT_LEGEND_CONFIG, ...opts.legend })
	}
	return render(
		<TestProvider initializeState={init}>
			<Legend />
		</TestProvider>
	).container
}

const labels = (c: HTMLElement) =>
	[...c.querySelectorAll("[data-legend-label]")].map((el) => el.getAttribute("data-legend-label"))
const gradient = (c: HTMLElement) => c.querySelector<HTMLElement>('div[style*="linear-gradient"]')
const tickLabels = (c: HTMLElement) => [...c.querySelectorAll("span")].map((s) => s.textContent)
/** The point glyphs' paths, in entry order. */
const glyphPaths = (c: HTMLElement) => swatchNodes(c, "pointFill").map((g) => g.querySelector("path"))

describe("a number on Color", () => {
	it("draws a gradient bar, its round breaks labelled whole", () => {
		const c = mount({ hue: { field: "score" } })
		expect(gradient(c)).not.toBeNull()
		const t = tickLabels(c)
		expect(t).toContain("0")
		expect(t).toContain("100")
		expect(t).not.toContain("0.00")
		expect(c.querySelectorAll("[data-legend-label]")).toHaveLength(0)
	})

	it("draws stepped swatches in the swatches style", () => {
		const c = mount({ hue: { field: "score" } }, { legend: { gradientLegendStyle: "swatches" } })
		expect(gradient(c)).toBeNull()
		for (const v of ["0", "20", "40", "60", "80", "100"]) expect(labels(c)).toContain(v)
	})

	it("runs the bar across a horizontal legend and up a vertical one", () => {
		expect(gradient(mount({ hue: { field: "score" } }, { legend: { orientation: "horizontal" } }))?.style.background).toContain(
			"to right"
		)
		cleanup()
		expect(gradient(mount({ hue: { field: "score" } }))?.style.background).toContain("to top")
	})

	it("draws swatches, not a bar, while another look shares the number", () => {
		const c = mount({ hue: { field: "score" }, area: { field: "score" } })
		expect(gradient(c)).toBeNull()
		expect(labels(c).length).toBeGreaterThanOrEqual(2)
	})

	it("its swatches take the stored swatch outline; by default the chart's ring", () => {
		const outlined = mount(
			{ hue: { field: "score" } },
			{ legend: { gradientLegendStyle: "swatches", swatchOutlineWidths: { hue: 2 }, swatchOutlineColors: { hue: "#ff0000" } } }
		)
		const paths = glyphPaths(outlined)
		expect(paths.length).toBeGreaterThan(2)
		expect(new Set(paths.map((p) => p?.getAttribute("stroke")))).toEqual(new Set(["#ff0000"]))
		expect(new Set(paths.map((p) => p?.getAttribute("stroke-width")))).toEqual(new Set(["2"]))
		cleanup()
		const plain = mount({ hue: { field: "score" } }, { legend: { gradientLegendStyle: "swatches" } })
		expect(new Set(glyphPaths(plain).map((p) => p?.getAttribute("stroke")))).toEqual(new Set([SYSTEM_LIGHT_THEME.outlineColor]))
	})
})

describe("combined glyphs", () => {
	it("Color + Shape on one variable: one legend, a glyph per level in its color", () => {
		const c = mount({ hue: { field: "cat" }, shape: { field: "cat" } })
		expect(c.querySelectorAll("[data-legend-entries]")).toHaveLength(1)
		const paths = glyphPaths(c)
		expect(paths).toHaveLength(3)
		expect(new Set(paths.map((p) => p?.getAttribute("fill"))).size).toBe(3)
		expect(new Set(paths.map((p) => p?.getAttribute("d"))).size).toBe(3)
	})

	it("Size + Shape with no Color: the stored swatch color fills the glyphs", () => {
		const c = mount({ shape: { field: "grade" }, area: { field: "grade" } }, { legend: { auxLegendSwatchColor: "#00ff00" } })
		const paths = glyphPaths(c)
		expect(paths).toHaveLength(3)
		expect(paths.every((p) => p?.getAttribute("fill") === "#00ff00")).toBe(true)
	})
})

describe("color rules and opacity", () => {
	it("a fill color rule colors its matching level's swatch", () => {
		const c = mount({ hue: { field: "n" } }, { configs: { fillColorRules: [{ condition: "> 10", color: "#ff0000" }] } as never })
		const fills = glyphPaths(c).map((p) => p?.getAttribute("fill"))
		expect(fills.filter((f) => f === "#ff0000")).toHaveLength(1)
	})

	it("an outline color rule strokes its matching level's ring", () => {
		const c = mount(
			{ outlineHue: { field: "n" } },
			{ configs: { shape: { ...DEFAULT_SHAPE_CONFIG, outlineWidth: 1, outlineColorRules: [{ condition: "> 10", color: "#ff0000" }] } } }
		)
		const strokes = attrs(swatchStrokes(c, "pointOutline"), "stroke")
		expect(strokes.filter((s) => s === "#ff0000")).toHaveLength(1)
	})

	it("swatches draw at the marks' default opacity while no Opacity varies them", () => {
		const c = mount({ hue: { field: "cat" } }, { configs: { defaultOpacity: 0.3 } })
		expect(new Set(glyphPaths(c).map((p) => p?.getAttribute("fill-opacity")))).toEqual(new Set(["0.3"]))
	})
})

describe("Size by an ordinal variable", () => {
	const radius = (p: Element | null) => Number(/^M([\d.]+),0A/.exec(p?.getAttribute("d") ?? "")?.[1] ?? Number.NaN)

	it("a glyph per level, growing by rank", () => {
		const c = mount({ area: { field: "grade" } }, { configs: { area: { minRadius: 4, maxRadius: 16 } as never } })
		expect(labels(c)).toEqual(["low", "med", "high"])
		const r = glyphPaths(c).map(radius)
		expect(r[0]).toBeLessThan(r[1] ?? 0)
		expect(r[1]).toBeLessThan(r[2] ?? 0)
	})

	it("a level's own size wins", () => {
		const c = mount({ area: { field: "grade" } }, { configs: { area: { minRadius: 4, maxRadius: 16, overrides: { low: 20 } } as never } })
		const r = glyphPaths(c).map(radius)
		expect(r[0]).toBeGreaterThan(r[2] ?? Infinity)
	})
})

describe("level order", () => {
	it("lists levels in the pinned order, each keeping its color", () => {
		const plain = mount({ hue: { field: "cat" } })
		const before = Object.fromEntries(
			labels(plain).map((l, i) => [l, glyphPaths(plain)[i]?.getAttribute("fill")])
		)
		cleanup()
		const pinned = mount({ hue: { field: "cat" } }, { levelOrders: { cat: ["C", "A", "B"] } })
		expect(labels(pinned)).toEqual(["C", "A", "B"])
		labels(pinned).forEach((l, i) => expect(glyphPaths(pinned)[i]?.getAttribute("fill")).toBe(before[l ?? ""]))
	})

	it("a partial order leads with the pinned levels; the rest keep discovery order", () => {
		const c = mount({ hue: { field: "cat" } }, { levelOrders: { cat: ["C"] } })
		expect(labels(c)).toEqual(["C", "A", "B"])
	})

	it("Shape lists its glyphs in the pinned order too", () => {
		const c = mount({ shape: { field: "cat" } }, { levelOrders: { cat: ["B", "C", "A"] } })
		expect(labels(c)).toEqual(["B", "C", "A"])
	})
})

describe("entry layout", () => {
	it("one legend's entries wrap into the columns asked for; horizontal with one column flows in one row", () => {
		const one = mount({ hue: { field: "cat" } })
		expect(one.querySelector(".vc-legend-rows")).not.toBeNull()
		cleanup()
		const cols = mount({ hue: { field: "cat" } }, { legend: { columns: 2 } })
		const columns = cols.querySelectorAll("[data-legend-entries] .flex.flex-row.items-start > div")
		expect(columns.length).toBe(2)
		cleanup()
		const row = mount({ hue: { field: "cat" } }, { legend: { orientation: "horizontal" } })
		expect(row.querySelectorAll(".vc-legend-hentry").length).toBeGreaterThan(0)
	})

	it("a fixed width keeps each swatch beside its label's first line", () => {
		const c = mount({ hue: { field: "cat" } }, { legend: { width: 120 } })
		const label = c.querySelector("[data-legend-label]")
		expect(label?.previousElementSibling?.classList.contains("vc-swatch-cell")).toBe(true)
	})
})

describe("glyphs, hover, pattern tiles", () => {
	it("every big glyph's tips fit its swatch box", () => {
		const c = mount({ shape: { field: "cat" } }, { legend: { swatchGroups: { shape: { point: { size: 18 } } } } })
		const widths = swatchNodes(c, "pointFill").map((g) => Number(g.closest("svg")?.getAttribute("width")))
		// Levels A, B, C take the first three symbols (circle, square,
		// triangle); each box is main's square, grown to its glyph's ink
		// (`swatchGlyphBox`), and the rows center in the widest one's column.
		expect(widths).toHaveLength(3)
		widths.forEach((w, i) => expect(w).toBeGreaterThanOrEqual(2 * symbolExtent(i, 18)))
		// The triangle's tip reaches past its radius: its box grows to hold it.
		expect(Math.max(...widths)).toBeGreaterThan(2 * (18 + 3))
	})

	it("hovering a Shape entry publishes its level", () => {
		const c = mount({ shape: { field: "cat" } })
		const entry = c.querySelector("[data-legend-label='B']")?.closest("div[style]")
		expect(entry).not.toBeNull()
		fireEvent.mouseEnter(entry as Element)
		expect(snap?.get(hoveredLegendEntryAtom)).toEqual({ field: "cat", value: "B" })
	})

	it("a Pattern legend's tiles take the legend's own Background and Pattern color", () => {
		const c = mount({ pattern: { field: "cat" } }, { legend: { patternLegendBgColor: "#123456", patternLegendInkColor: "#654321" } })
		const tiles = [...c.querySelectorAll("[data-legend-root] pattern")]
		expect(tiles.length).toBeGreaterThan(0)
		const html = tiles.map((t) => t.outerHTML).join(" ").toLowerCase()
		expect(html).toContain("#123456")
		expect(html).toContain("#654321")
	})
})

describe("Size where it lays the marks out", () => {
	it("packed circles: radii in the layout's true proportions — zero-anchored, by √value", () => {
		const c = mount(
			{ x: { field: null }, y: { field: null }, connection: { field: "cat" }, area: { field: "score" } },
			{ legend: { hidden: { area: false } }, configs: { area: { maxRadius: 20 } as never } }
		)
		const radius = (p: Element | null) => Number(/^M([\d.]+),0A/.exec(p?.getAttribute("d") ?? "")?.[1] ?? Number.NaN)
		const pts = swatchNodes(c, "markFill").map((g) => radius(g.querySelector("path")))
		const vals = labels(c).map(Number)
		expect(pts.length).toBeGreaterThan(1)
		const top = vals.indexOf(Math.max(...vals))
		const half = vals.findIndex((v) => v > 0 && v < Math.max(...vals))
		expect(top).toBeGreaterThanOrEqual(0)
		expect(half).toBeGreaterThanOrEqual(0)
		const expected = (pts[top] ?? 0) * Math.sqrt((vals[half] ?? 0) / (vals[top] ?? 1))
		expect(pts[half]).toBeCloseTo(expected, 1)
	})
})
