import { describe, expect, it } from "vitest"

import {
	DEFAULT_LABELS_CONFIG,
	DEFAULT_LEGEND_CONFIG,
	legendOwnConfig,
	resolveGradientBarStyle,
	type LabelsConfig,
	type LegendConfig,
} from "./labelsConfig"
import type { LegendContent } from "./legend/content"
import type { LegendSwatchSpec } from "./legend/swatchSpec"
import { chunkColumns, layoutLegendBox, legendGroupFrame, type LegendBoxInput } from "./legendLayout"
import { symbolExtent } from "./scales"

/** The legend box laid out around content built by hand: the layout reads
 *  only each legend's levels, swatches, labels and title. */

const spec = (layers: LegendSwatchSpec["layers"] = [], size = 5): LegendSwatchSpec => ({ layers, size })
const rect = spec([{ kind: "patch", part: "markFill", fill: "#000", fillOpacity: 1 }])
const glyph = (idx: number, r: number) =>
	spec([{ kind: "glyph", part: "pointFill", idx, glyph: { kind: "symbol", idx }, r, fill: "#000", fillOpacity: 1 }], r)

/** A legend of levels (or a gradient bar) titled `title`. */
const legend = (
	title: string,
	opts: { labels?: string[]; gradient?: boolean; swatch?: LegendSwatchSpec; key?: string } = {}
): LegendContent => {
	const key = opts.key ?? title
	const labels = opts.labels ?? ["North", "South"]
	return {
		legend: { titleKey: key, key, entries: [{ key }], all: [{ key }] } as unknown as LegendContent["legend"],
		type: opts.gradient ? "quantitative" : "categorical",
		swatch: {} as LegendContent["swatch"],
		title,
		body: opts.gradient
			? {
					kind: "gradient",
					stops: labels.map((label, i) => ({ t: i / Math.max(1, labels.length - 1), color: "#000", label, key: i })),
					cssStops: [],
				}
			: {
					kind: "list",
					entries: labels.map((label) => ({ level: { key: label, value: label, label }, spec: opts.swatch ?? rect })),
				},
	}
}

const labelsCfg = (over: Partial<LabelsConfig> = {}): LabelsConfig => ({ ...DEFAULT_LABELS_CONFIG, ...over })
const legendCfg = (over: Partial<LegendConfig> = {}): LegendConfig => ({ ...DEFAULT_LEGEND_CONFIG, ...over })
const NO_EXTRAS = { top: 0, right: 0, bottom: 0, left: 0 }

const plan = (
	contents: LegendContent[],
	over: Partial<LegendBoxInput> = {},
	opts: { grouped?: boolean } = {}
) => {
	const cfg = over.legendCfg ?? legendCfg()
	return layoutLegendBox(
		{
			labels: labelsCfg(),
			legendCfg: cfg,
			insideExtras: NO_EXTRAS,
			gradientBar: resolveGradientBarStyle(cfg, {}),
			...over,
		},
		contents,
		opts
	)
}

const ONE = [legend("region")]
const TWO = [legend("region"), legend("kind", { labels: ["x", "y"] })]

describe("legend layout helpers", () => {
	it("chunkColumns splits into balanced contiguous groups", () => {
		expect(chunkColumns([1, 2, 3, 4, 5], 2)).toEqual([
			[1, 2, 3],
			[4, 5],
		])
		expect(chunkColumns([1], 3)).toEqual([[1]])
	})
})

describe("layoutLegendBox — columns", () => {
	it("≥2 legends + columns>1 pack whole legends, capped at the legend count", () => {
		const p = plan(TWO, { legendCfg: legendCfg({ columns: 3, columnGap: 10 }) })
		expect(p.columnsApply).toBe(true)
		expect(p.packSections).toBe(true)
		expect(p.effectiveCols).toBe(2)
		expect(p.entryColumns).toBe(1)
		expect(p.innerStyle["--vc-legend-col-gap" as keyof typeof p.innerStyle]).toBe("10px")
	})

	it("a single legend of levels wraps its ENTRIES across the columns", () => {
		const p = plan(ONE, { legendCfg: legendCfg({ columns: 2 }) })
		expect(p.columnsApply).toBe(true)
		expect(p.packSections).toBe(false)
		expect(p.entryColumns).toBe(2)
	})

	it("a single gradient legend ignores the columns ticker", () => {
		const p = plan([legend("score", { gradient: true, labels: ["0", "50", "100"] })], {
			legendCfg: legendCfg({ columns: 2 }),
		})
		expect(p.columnsApply).toBe(false)
		expect(p.effectiveCols).toBe(1)
		expect(p.entryColumns).toBe(1)
	})

	it("stacked vertical legends share a swatch column; horizontal entries do not", () => {
		const vertical = plan(TWO)
		expect(vertical.alignSwatchColumn).toBe(true)
		expect(vertical.innerStyle["--vc-legend-swatch-col" as keyof typeof vertical.innerStyle]).toMatch(/px$/)
		expect(plan(TWO, { legendCfg: legendCfg({ orientation: "horizontal" }) }).alignSwatchColumn).toBe(false)
		expect(plan(ONE).alignSwatchColumn).toBe(false)
	})

	it("the shared swatch column is the widest swatch drawn: a large star's tips fit", () => {
		const col = (s: LegendSwatchSpec) => plan([legend("region", { swatch: s }), legend("kind")]).swatchColumn
		expect(col(glyph(5, 20))).toBeGreaterThanOrEqual(2 * symbolExtent(5, 20))
		expect(col(glyph(0, 20))).toBeGreaterThan(col(rect))
	})
})

describe("layoutLegendBox — the legend aligns to the solved plot", () => {
	const SOLVED = { top: 140, right: 60, bottom: 110, left: 180 }
	const at = (position: "left" | "right" | "top" | "bottom", plotInsets: typeof SOLVED | null) =>
		plan(ONE, { legendCfg: legendCfg({ position }), plotInsets }).outerStyle

	it("a side legend's top edge sits on the plot's top edge", () => {
		expect(at("right", SOLVED)?.paddingTop).toBe(12 + 140)
		expect(at("left", SOLVED)?.paddingTop).toBe(12 + 140)
	})

	it("a top legend's right edge sits on the plot's right edge", () => {
		expect(at("top", SOLVED)?.marginRight).toBe(12 + 60)
	})

	it("a bottom legend centers under the plot, not under the chart area", () => {
		expect(at("bottom", SOLVED)?.marginLeft).toBe(180 - 60)
	})

	it("an inside legend's coordinates map over the solved plot", () => {
		const style = plan(ONE, {
			legendCfg: legendCfg({ position: "inside", insideX: 0.25, insideY: 0.5 }),
			plotInsets: SOLVED,
		}).outerStyle
		expect(style?.left).toBe(`calc(${12 + 180}px + 0.25 * (100% - ${12 + 180 + 12 + 60}px))`)
		expect(style?.top).toBe(`calc((100% - ${12 + 110}px) - 0.5 * (100% - ${12 + 140 + 12 + 110}px))`)
	})

	it("with no chart solved it falls back to the base margins and title bands", () => {
		const bare = at("right", null)?.paddingTop as number
		expect(bare).toBeGreaterThan(12)
		expect(at("top", null)?.marginRight).toBe(12 + 24)
		expect(at("bottom", null)?.marginLeft).toBe(76 - 24)
		const titled = plan(ONE, { legendCfg: legendCfg({ position: "right" }), labels: labelsCfg({ title: "A title" }) })
			.outerStyle?.paddingTop as number
		expect(titled).toBeGreaterThan(bare)
	})
})

describe("layoutLegendBox — width, margins, box", () => {
	it("an outside legend budgets a numeric width that grows with measured text, capped", () => {
		const width = plan(ONE).outerStyle?.width as number
		expect(width).toBeGreaterThanOrEqual(100)
		expect(width).toBeLessThanOrEqual(560)
		expect(plan(ONE, { measureText: () => 400 }).outerStyle?.width as number).toBeGreaterThan(width)
		expect(plan(ONE, { measureText: () => 5000 }).outerStyle?.width).toBe(560)
	})

	it("the estimate counts the very swatches drawn: a wider swatch widens the box", () => {
		const narrow = plan([legend("region")]).outerStyle?.width as number
		const wide = plan([legend("region", { swatch: glyph(0, 18) })]).outerStyle?.width as number
		expect(wide).toBeGreaterThan(narrow)
	})

	it("a user-fixed width replaces the estimate and switches the inner box to wrapping", () => {
		const p = plan(ONE, { legendCfg: legendCfg({ width: 300 }) })
		expect(p.outerStyle?.width).toBe(300)
		expect(p.outerStyle?.maxWidth).toBeUndefined()
		expect(p.innerClass).toContain("vc-legend-fixed-width")
		expect(p.innerStyle.width).toBe("100%")
		expect(plan(ONE, { legendCfg: legendCfg({ width: 0 }) }).innerClass).not.toContain("vc-legend-fixed-width")
	})

	it("a top / bottom legend too tall for the page shrinks and scrolls inside itself", () => {
		for (const position of ["top", "bottom"] as const) {
			const classes = plan(ONE, { legendCfg: legendCfg({ position }) }).outerClass.split(" ")
			expect(classes).toEqual(expect.arrayContaining(["min-h-0", "shrink", "overflow-y-auto"]))
			expect(classes).not.toContain("flex-shrink-0")
		}
		expect(plan(ONE, { legendCfg: legendCfg({ position: "right" }) }).outerClass.split(" ")).toEqual(
			expect.arrayContaining(["min-w-0", "shrink", "overflow-x-auto", "overflow-y-auto"])
		)
	})

	it("inside legends anchor the RIGHT edge when insideX is auto and the LEFT edge once typed", () => {
		const auto = plan(ONE, { legendCfg: legendCfg({ position: "inside", insideX: null }) })
		expect(auto.outerClass).toBe("absolute z-10")
		expect(auto.outerStyle?.maxHeight).toMatch(/^calc\(100% - \d+px\)$/)
		expect(auto.innerClass).toBe("inline-block")
		expect(auto.outerStyle?.right).toMatch(/^calc\(/)
		expect(auto.outerStyle?.left).toBeUndefined()
		const typed = plan(ONE, { legendCfg: legendCfg({ position: "inside", insideX: 0.1 }) })
		expect(typed.outerStyle?.left).toMatch(/^calc\(/)
		expect(typed.outerStyle?.right).toBeUndefined()
	})

	it("Box margins: automatic 16 px outside / 12 px inside; set sides override and widen the estimate", () => {
		const auto = plan(ONE, { legendCfg: legendCfg({ position: "right" }) })
		expect(auto.innerStyle).toMatchObject({ paddingTop: 16, paddingRight: 16, paddingBottom: 16, paddingLeft: 16 })
		expect(plan(ONE, { legendCfg: legendCfg({ position: "inside" }) }).innerStyle.paddingLeft).toBe(12)
		const set = plan(ONE, { legendCfg: legendCfg({ position: "right", padding: { left: 40, bottom: 0 } }) })
		expect(set.innerStyle).toMatchObject({ paddingTop: 16, paddingRight: 16, paddingBottom: 0, paddingLeft: 40 })
		expect(set.outerStyle?.width).toBe((auto.outerStyle?.width as number) + 24)
		const themed = plan(ONE, {
			legendCfg: legendCfg({ position: "right", padding: { left: 40 } }),
			themePadding: { left: 2, top: 4 },
		})
		expect(themed.innerStyle).toMatchObject({ paddingTop: 4, paddingRight: 16, paddingLeft: 40 })
	})

	it("border + background + per-visual text font flow into the inner style", () => {
		const p = plan(ONE, {
			legendCfg: legendCfg({
				showBorder: true,
				borderColor: "#123456",
				borderRadius: 3,
				background: { color: "#123456", opacity: 0.5 },
				textFont: { family: "Georgia", color: "#abcdef" },
			}),
		})
		expect(p.innerStyle.border).toBe("1px solid #123456")
		expect(p.innerStyle.borderRadius).toBe("3px")
		expect(p.innerStyle.backgroundColor).toBe("rgba(18, 52, 86, 0.5)")
		expect(p.textFont.family).toBe("Georgia")
		expect(p.innerStyle.fontFamily).toBe("Georgia")
		expect(p.innerStyle.color).toBe("#abcdef")
	})

	it("a box on Theme default draws the theme's background, live; Custom wins", () => {
		const themeBackground = { color: "#fafafa", opacity: 0.8 }
		expect(plan(ONE, { themeBackground }).innerStyle.backgroundColor).toBe("rgba(250, 250, 250, 0.8)")
		expect(plan(ONE).innerStyle.backgroundColor).toBe("transparent")
		expect(
			plan(ONE, { legendCfg: legendCfg({ background: { color: "#00ff00", opacity: 1 } }), themeBackground }).innerStyle
				.backgroundColor
		).toBe("#00ff00")
		const own = legendOwnConfig(
			legendCfg({ separate: true, background: { color: "#00ff00", opacity: 1 }, perLegend: { hue: { background: null } } }),
			"hue"
		)
		expect(plan(ONE, { legendCfg: own, themeBackground }).innerStyle.backgroundColor).toBe("rgba(250, 250, 250, 0.8)")
	})

	it("lays one legend out as a box of its own, sized but not placed", () => {
		const box = plan(ONE, { legendCfg: legendCfg({ position: "right" }) }, { grouped: true })
		expect(box.outerStyle).not.toHaveProperty("marginRight")
		expect(box.outerStyle).not.toHaveProperty("paddingTop")
		expect(box.outerStyle).toHaveProperty("width")
		const frame = legendGroupFrame("right", labelsCfg(), null)
		expect(frame.style).toHaveProperty("marginRight")
		expect(frame.style).toHaveProperty("paddingTop")
	})
})
