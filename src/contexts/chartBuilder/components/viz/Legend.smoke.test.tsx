import { fireEvent, render } from "@testing-library/react"
import { rgb as d3Rgb } from "d3-color"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { buildDataset as buildDatasetFixture } from "../../../../testSupport/fixtures"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** Controllable stand-in for the canvas text measurer the legend planner
 *  budgets its column from. `pxPerChar` 0 (the default for every other
 *  block in this file) reports "no canvas" so the planner falls back to its
 *  character heuristic — the same path happy-dom takes without the mock. */
const measureMock = vi.hoisted(() => ({ pxPerChar: 0 }))
vi.mock("./plotCanvas/measureText", () => ({
	measureMaxLabelWidth: (texts: readonly string[]) =>
		measureMock.pxPerChar > 0
			? Math.max(0, ...texts.map((t) => t.length)) * measureMock.pxPerChar
			: 0,
}))
import {
	EMPTY_CHANNEL_CONFIGS,
	DEFAULT_AXIS_CONFIG,
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	DEFAULT_HISTOGRAM_CONFIG,
	DEFAULT_PATTERN_CONFIG,
	DEFAULT_SHAPE_CONFIG,
} from "../../lib/channelConfig"
import {
	DEFAULT_LABELS_CONFIG,
	DEFAULT_LEGEND_CONFIG,
	type LegendConfig,
} from "../../lib/labelsConfig"
import { CUSTOM_GLYPH_BASE } from "../../lib/customGlyphs"
import { INTERVAL_ENDS_KEY } from "../../lib/intervalEnds"
import { ptToPx } from "../../lib/fontUnit"
import { applyHueScale, makeHueScale, symbolExtent } from "../../lib/scales"
import { SYSTEM_LIGHT_THEME, themeOf } from "../../lib/systemThemes"
import { emptyEncodings, type Dataset, type Theme } from "../../lib/types"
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
	themeAtom,
} from "../../store/atoms"

import { AreaLegend } from "./legend/AreaLegend"
import { CombinedGroupLegend } from "./legend/CombinedGroupLegend"
import { PatternLegend } from "./legend/PatternLegend"
import { ShapeLegend } from "./legend/ShapeLegend"
import { Legend } from "./Legend"

/** Smoke tests for the legend-rendering branches that bit me when I claimed
 *  features were "done" but the wrong code path was firing.
 *
 *  Tests target `CombinedGroupLegend` directly because it's the renderer
 *  that fires for hue-only quantitative encodings — `ColorLegend` is dead
 *  for that case (hue is a "group channel" so it always routes through
 *  `CombinedGroupLegend`). A test that mounts `CombinedGroupLegend` for
 *  the user's actual data shape catches "I edited the wrong file"
 *  mistakes without needing the full Legend / Jotai scaffolding. */
describe("CombinedGroupLegend — quantitative hue", () => {
	const numericValues = [1, 5, 10, 25, 50, 100]

	it("renders a gradient bar when gradientLegendStyle is 'bar' and hue is the only channel", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="quantitative"
				values={numericValues}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				gradientLegendStyle="bar"
			/>
		)
		// The gradient strip is a single styled <div> with a `linear-gradient`
		// background. Its presence is the smoke signal that the bar branch
		// fired (and that we didn't fall through to the swatch list).
		const gradientStrip = container.querySelector(
			'div[style*="linear-gradient"]'
		)
		expect(gradientStrip).not.toBeNull()
		// Bar mode now positions a label at every break stop (default 5),
		// so labels for both endpoints AND the intermediate breaks render.
		// Labels are pretty round numbers from d3's nice+ticks, so data
		// extent 1..100 expands to 0..100 with step 20: 0, 20, 40, 60,
		// 80, 100. Integer breaks print as whole numbers under the Auto
		// format (no trailing ".00").
		const labelTexts = [...container.querySelectorAll("span")].map(
			(s) => s.textContent
		)
		expect(labelTexts).toContain("0") // round low endpoint
		expect(labelTexts).toContain("100") // round high endpoint
		expect(labelTexts).not.toContain("0.00")
		// Guarding against fall-through to the swatch list: the bar branch
		// uses absolutely-positioned labels along the bar, NOT the
		// `flex items-center gap-2` swatch rows the categorical/swatch
		// fallback emits.
		// No <ComposedSwatch>-style rows — those would have a `flex
		// items-center` ancestor specifically; bar-mode labels are bare spans.
		const composedSwatchRows = container.querySelectorAll(
			"div.flex.items-center.gap-2"
		)
		expect(composedSwatchRows.length).toBe(0)
	})

	it("renders five swatches when gradientLegendStyle is 'swatches'", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="quantitative"
				values={numericValues}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				gradientLegendStyle="swatches"
			/>
		)
		// No gradient strip: the swatch branch shouldn't emit the inline
		// `linear-gradient(...)` style.
		const gradientStrip = container.querySelector(
			'div[style*="linear-gradient"]'
		)
		expect(gradientStrip).toBeNull()
		// Stops use pretty round numbers from d3's nice+ticks — data
		// extent 1..100 → endpoints 0..100, step 20 → [0, 20, 40, 60,
		// 80, 100]. Six rows, all multiples of 20 — printed as whole
		// numbers because every break is an integer.
		const labelTexts = [...container.querySelectorAll("span")].map(
			(s) => s.textContent
		)
		for (const expected of ["0", "20", "40", "60", "80", "100"]) {
			expect(labelTexts).toContain(expected)
		}
		expect(labelTexts).not.toContain("0.00")
	})

	it("swatch outline: quant swatches draw the user's border; absent by default", () => {
		// User-reported: a diverging gradient's white midpoint swatch is
		// invisible against the legend background. The Legend panel's
		// "Swatch outline" (color + width) borders every color swatch.
		const outlined = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="quantitative"
				values={numericValues}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				gradientLegendStyle="swatches"
				swatchOutline={{ color: "#ff0000", width: 2 }}
			/>
		)
		const borderedSpans = [
			...outlined.container.querySelectorAll("span"),
		].filter((s) => (s as HTMLElement).style.borderColor !== "")
		// Six break stops (data extent 1..100 nices to 0..100 step 20) →
		// six bordered rectangle swatches.
		expect(borderedSpans.length).toBe(6)
		const first = borderedSpans[0] as HTMLElement
		expect(d3Rgb(first.style.borderColor).formatHex()).toBe("#ff0000")
		expect(first.style.borderWidth).toBe("2px")
		// Without the prop, swatches stay borderless (the historical look).
		const plain = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="quantitative"
				values={numericValues}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				gradientLegendStyle="swatches"
			/>
		)
		const plainBordered = [
			...plain.container.querySelectorAll("span"),
		].filter((s) => (s as HTMLElement).style.borderColor !== "")
		expect(plainBordered.length).toBe(0)
	})

	it("hue + shape combined: emits shape glyphs colored by hue (one section, not two)", () => {
		// User-reported: when hue and shape are mapped to the SAME field,
		// the legend shows two parallel sections. This test mounts the
		// combined renderer with both channels and asserts on the
		// rendered SVG: shape `<path>` elements (not solid rectangles)
		// + each filled with the hue color resolved per category.
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue", "shape"]}
				type="categorical"
				values={["A", "B", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				gradientLegendStyle="bar"
			/>
		)
		// Shape glyphs render via `<path>` inside an SVG. Three categories
		// → three glyph paths (not three rectangle spans).
		const paths = container.querySelectorAll("svg path")
		expect(paths.length).toBe(3)
		// Each glyph fills with a non-empty color (the hue palette entry
		// for that category). If the hue→shape combine wasn't wired, the
		// rendered paths would either be missing entirely or fill with a
		// static color.
		const fills = [...paths].map((p) => p.getAttribute("fill"))
		expect(fills.every((f) => f && f.length > 0)).toBe(true)
		// Distinct fills per category — the categorical palette gives
		// each category its own color.
		const uniqueFills = new Set(fills)
		expect(uniqueFills.size).toBe(3)
	})

	it("size + shape combined (no hue): glyph fill honors the swatch pickers", () => {
		// User-reported: when SIZE (area) and SHAPE map to the same
		// categorical field, the combined section renders shape glyphs but
		// used to hard-code the fill to `configs.defaultFill`, ignoring both
		// the "Shape swatch" fill and the "Size" aux-swatch color (and its
		// theme default). Assert each picker now drives the glyph fill.

		// Aux (Size) swatch color alone drives the fill.
		const aux = render(
			<CombinedGroupLegend
				channels={["area", "shape"]}
				type="categorical"
				values={["A", "B", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				auxSwatchColor="#00ff00"
			/>
		)
		const auxFills = [...aux.container.querySelectorAll("svg path")].map((p) =>
			p.getAttribute("fill")
		)
		expect(auxFills.length).toBe(3)
		expect(auxFills.every((f) => f === "#00ff00")).toBe(true)

		// The "Shape swatch" fill wins over the aux color (the glyph IS a shape).
		const shape = render(
			<CombinedGroupLegend
				channels={["area", "shape"]}
				type="categorical"
				values={["A", "B", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				auxSwatchColor="#00ff00"
				shapeLegendFillColor="#ff0000"
			/>
		)
		const shapeFills = [
			...shape.container.querySelectorAll("svg path"),
		].map((p) => p.getAttribute("fill"))
		expect(shapeFills.length).toBe(3)
		expect(shapeFills.every((f) => f === "#ff0000")).toBe(true)
	})

	it("renders line-segment swatches when swatchShape is 'line' (the rug glyph)", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={["A", "B", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				swatchShape="line"
			/>
		)
		// Each category draws a <line> glyph (not a <path> symbol or rect span).
		const lines = container.querySelectorAll("svg line")
		expect(lines.length).toBe(3)
		// Lines are stroked with the per-category hue color (distinct strokes).
		const strokes = new Set([...lines].map((l) => l.getAttribute("stroke")))
		expect(strokes.size).toBe(3)
		// Not symbol paths.
		expect(container.querySelectorAll("svg path").length).toBe(0)
	})

	it("renders symbol-path swatches when swatchShape is a palette index", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={["A", "B"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				swatchShape={2}
			/>
		)
		expect(container.querySelectorAll("svg path").length).toBe(2)
		expect(container.querySelectorAll("svg line").length).toBe(0)
	})

	it("outline section honors the swatch shape (line) and size — regression", () => {
		// Bug: the outline-only legend synthesized a fixed-glyph `shape`, which
		// took precedence over and ignored the per-section swatch shape/size.
		const lineRender = render(
			<CombinedGroupLegend
				channels={["outlineHue"]}
				type="categorical"
				values={["A", "B"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				swatchShape="line"
			/>
		)
		// "line" swatch → line glyphs (one per category), no symbol paths.
		expect(lineRender.container.querySelectorAll("svg line").length).toBe(2)
		expect(lineRender.container.querySelectorAll("svg path").length).toBe(0)

		// A palette-index swatch shape → symbol paths, and a larger swatch size
		// enlarges the svg viewBox (the size picker now applies).
		const small = render(
			<CombinedGroupLegend
				channels={["outlineHue"]}
				type="categorical"
				values={["A"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				swatchShape={3}
				swatchSize={5}
			/>
		)
		const big = render(
			<CombinedGroupLegend
				channels={["outlineHue"]}
				type="categorical"
				values={["A"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				swatchShape={3}
				swatchSize={16}
			/>
		)
		const svgWidth = (c: HTMLElement) =>
			Number(c.querySelector("svg")?.getAttribute("width") ?? 0)
		expect(big.container.querySelector("svg path")).not.toBeNull()
		expect(svgWidth(big.container)).toBeGreaterThan(svgWidth(small.container))
	})

	it("falls back to swatches even when gradientLegendStyle is 'bar' if multiple group channels are mapped", () => {
		// A continuous bar can only encode hue. When sat/bri/pat/op layer
		// on top, the per-stop visual differs in more than just hue, so
		// the renderer must fall back to swatches regardless of the
		// user's preference.
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue", "saturation"]}
				type="quantitative"
				values={numericValues}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				gradientLegendStyle="bar"
			/>
		)
		const gradientStrip = container.querySelector(
			'div[style*="linear-gradient"]'
		)
		expect(gradientStrip).toBeNull()
	})

	it("renders the gradient bar with `to right` when orientation is horizontal", () => {
		// Horizontal orientation (used for top/bottom legends + explicitly
		// horizontal-stacked legends) lays the bar left-to-right, with
		// lo at the start and hi at the end.
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="quantitative"
				values={numericValues}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				gradientLegendStyle="bar"
				orientation="horizontal"
			/>
		)
		const strip = container.querySelector(
			'div[style*="linear-gradient"]'
		) as HTMLElement | null
		expect(strip?.getAttribute("style")).toMatch(/to right/)
	})

	it("renders the gradient bar with `to top` when orientation is vertical (matches stacked swatches)", () => {
		// Vertical orientation: bar runs bottom-to-top so reading top-to-bottom
		// is the same direction as a y-axis (hi above, lo below). Without this
		// flip the gradient strip stayed horizontal regardless of the legend's
		// position/orientation.
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="quantitative"
				values={numericValues}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				gradientLegendStyle="bar"
				orientation="vertical"
			/>
		)
		const strip = container.querySelector(
			'div[style*="linear-gradient"]'
		) as HTMLElement | null
		expect(strip?.getAttribute("style")).toMatch(/to top/)
		// Bar mode positions each break label absolutely via `bottom: x%`
		// (so the hi-value label sits near the top of the bar, lo near the
		// bottom). Read the percentages off each label and assert the hi
		// label has a HIGHER bottom% than the lo label — the visual layout
		// invariant we used to assert via DOM order before the breaks
		// refactor.
		const labels = [...container.querySelectorAll("span")] as HTMLSpanElement[]
		const hiSpan = labels.find((s) => s.textContent === "100")
		const loSpan = labels.find((s) => s.textContent === "0")
		expect(hiSpan).toBeDefined()
		expect(loSpan).toBeDefined()
		const pctOf = (el: HTMLSpanElement | undefined): number => {
			const style = el?.getAttribute("style") ?? ""
			const m = style.match(/bottom:\s*(\d+(?:\.\d+)?)%/)
			return m ? Number(m[1]) : -1
		}
		expect(pctOf(hiSpan)).toBeGreaterThan(pctOf(loSpan))
	})

	it("gradient bar honors the barStyle options: length, radius, ticks, label alignment", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="quantitative"
				values={numericValues}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				gradientLegendStyle="bar"
				orientation="horizontal"
				gradientBarStyle={{
					length: 200,
					thickness: 20,
					radius: 0,
					tickLength: 6,
					tickThickness: 2,
					tickColor: "#ff0000",
					borderWidth: 0,
					borderColor: "#78716c",
					labelAlign: "left",
				}}
			/>
		)
		const strip = container.querySelector(
			'div[style*="linear-gradient"]'
		) as HTMLElement | null
		expect(strip).not.toBeNull()
		// Radius 0 = square corners.
		expect(strip?.style.borderRadius).toBe("0px")
		// Thickness is the horizontal bar's height.
		expect(strip?.style.height).toBe("20px")
		// Length pins the OUTER wrapper's width (bar + tick row + labels all
		// track it) instead of the auto full-width layout.
		const wrapper = strip?.parentElement as HTMLElement
		expect(wrapper.style.width).toBe("200px")
		// One tick per break stop (6 breaks for the 0..100 extent), each a
		// tickThickness × tickLength div in the tick color.
		const ticks = [
			...container.querySelectorAll('div[style*="#ff0000"]'),
		] as HTMLElement[]
		expect(ticks.length).toBe(6)
		expect(ticks[0]?.style.width).toBe("2px")
		expect(ticks[0]?.style.height).toBe("6px")
		// labelAlign "left" anchors each label's LEFT edge at its stop — no
		// centering transform on the label spans.
		const label = [...container.querySelectorAll("span")].find(
			(s) => s.textContent === "0"
		)
		expect(label?.className ?? "").not.toContain("-translate-x-1/2")
	})

	it("gradient bar border draws outside the ramp and insets the tick + label tracks", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="quantitative"
				values={numericValues}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				gradientLegendStyle="bar"
				orientation="horizontal"
				gradientBarStyle={{
					length: 200,
					thickness: 12,
					radius: 2,
					tickLength: 6,
					tickThickness: 1,
					tickColor: "#ff0000",
					borderWidth: 3,
					borderColor: "#00ff00",
					labelAlign: "center",
				}}
			/>
		)
		const strip = container.querySelector(
			'div[style*="linear-gradient"]'
		) as HTMLElement | null
		expect(strip).not.toBeNull()
		expect(strip?.style.border).toBe("3px solid #00ff00")
		// The bar grows by the border on each side so the 12px ramp is intact,
		// and along the bar too: a 200px length is the RAMP's, so the wrapper
		// (which the `w-full` bar fills, border-box) widens to 206px.
		expect(strip?.style.height).toBe("18px")
		expect(strip?.parentElement?.style.width).toBe("206px")
		// Tick track and label track inset by the border width so 0% / 100%
		// stay aligned with the gradient's ends, not the border's outer edge.
		const tickTrack = container.querySelector(
			'div[aria-hidden="true"][style*="height: 6px"]'
		) as HTMLElement | null
		expect(tickTrack?.style.marginLeft).toBe("3px")
		expect(tickTrack?.style.marginRight).toBe("3px")
		const labelTrack = strip?.parentElement?.lastElementChild as HTMLElement
		expect(labelTrack.style.marginLeft).toBe("3px")
	})

	it("gradient bar defaults keep the historical look: rounded, no ticks, centered labels", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="quantitative"
				values={numericValues}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				gradientLegendStyle="bar"
				orientation="horizontal"
			/>
		)
		const strip = container.querySelector(
			'div[style*="linear-gradient"]'
		) as HTMLElement | null
		// rounded-sm equivalent (2px) now comes from the style, not a class.
		expect(strip?.style.borderRadius).toBe("2px")
		// No border by default — the bar stays the bare 12px ramp.
		expect(strip?.style.border).toBe("")
		expect(strip?.style.height).toBe("12px")
		// No barStyle prop → no ticks rendered.
		const label = [...container.querySelectorAll("span")].find(
			(s) => s.textContent === "0"
		)
		expect(label?.className ?? "").toContain("-translate-x-1/2")
	})
})

/** Swatch shape generalization: the per-section shape picker used to be
 *  color-sections-only ("Color Swatch Shape"), but the renderer resolves
 *  `swatchShapes` by whichever channel LEADS a section — so pattern /
 *  opacity / saturation / brightness-led sections must honor it too.
 *  These pin the composed-swatch branches those sections route through. */
describe("CombinedGroupLegend — swatch shape on pattern / opacity / modulation sections", () => {
	it("pattern-led section draws symbol glyphs filled with the pattern", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["pattern"]}
				type="categorical"
				values={["A", "B", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				swatchShape={2}
			/>
		)
		const paths = [...container.querySelectorAll("svg path")]
		// One glyph per category (pattern <defs> content may add paths of its
		// own, so filter to the url(#…)-filled symbol paths).
		const glyphs = paths.filter((p) =>
			(p.getAttribute("fill") ?? "").startsWith("url(#")
		)
		expect(glyphs.length).toBe(3)
	})

	it("opacity-led section reshapes swatches and keeps per-category opacity", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["opacity"]}
				type="categorical"
				values={["A", "B", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				swatchShape={2}
			/>
		)
		expect(container.querySelectorAll("svg path").length).toBe(3)
		// The glyph svg carries the category's opacity, so the shaped swatches
		// still read as an opacity key.
		const opacities = new Set(
			[...container.querySelectorAll("svg")].map(
				(s) => (s as SVGElement).style.opacity
			)
		)
		expect(opacities.size).toBeGreaterThan(1)
	})

	it("saturation-led section renders line-segment swatches with modulated strokes", () => {
		// Saturation leads a combined section when it shares a field with a
		// legend candidate and no color channel is mapped (e.g. sat + pattern).
		const { container } = render(
			<CombinedGroupLegend
				channels={["saturation"]}
				type="categorical"
				values={["A", "B", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				swatchShape="line"
			/>
		)
		const lines = container.querySelectorAll("svg line")
		expect(lines.length).toBe(3)
		// Per-category saturation modulation → distinct stroke colors.
		const strokes = new Set([...lines].map((l) => l.getAttribute("stroke")))
		expect(strokes.size).toBe(3)
		expect(container.querySelectorAll("svg path").length).toBe(0)
	})

	it("pattern rectangles honor the swatch outline (color + width)", () => {
		// The pattern-filled rect used to ignore the user's Swatch outline —
		// only plain color rects and glyphs drew it.
		const { container } = render(
			<CombinedGroupLegend
				channels={["pattern"]}
				type="categorical"
				values={["A", "B"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				swatchOutline={{ color: "#ff0000", width: 2 }}
			/>
		)
		const rects = [...container.querySelectorAll("svg > rect")]
		expect(rects.length).toBe(2)
		expect(rects.every((r) => r.getAttribute("stroke") === "#ff0000")).toBe(true)
		expect(rects.every((r) => r.getAttribute("stroke-width") === "2")).toBe(true)
	})

	it("swatch size scales the default and pattern rectangles (not glyph-only)", () => {
		// Size 5 is the historical 18×12 rectangle; larger sizes scale it
		// proportionally so the size input is live for every swatch form.
		const patternAt = (size: number) =>
			render(
				<CombinedGroupLegend
					channels={["pattern"]}
					type="categorical"
					values={["A"]}
					configs={EMPTY_CHANNEL_CONFIGS}
					reverseCategorical={false}
					swatchSize={size}
				/>
			)
		const svgWidth = (c: HTMLElement) =>
			Number(c.querySelector("svg")?.getAttribute("width") ?? 0)
		expect(svgWidth(patternAt(5).container)).toBe(18)
		expect(svgWidth(patternAt(10).container)).toBe(36)

		// Plain color rectangle (opacity-led section, default shape): the
		// span's inline width/height scale the same way.
		const plainAt = (size: number) =>
			render(
				<CombinedGroupLegend
					channels={["opacity"]}
					type="categorical"
					values={["A"]}
					configs={EMPTY_CHANNEL_CONFIGS}
					reverseCategorical={false}
					swatchSize={size}
				/>
			)
		const spanWidth = (c: HTMLElement) => {
			const span = c.querySelector('span[style*="width"]') as HTMLElement | null
			return span ? Number.parseFloat(span.style.width) : 0
		}
		expect(spanWidth(plainAt(5).container)).toBe(18)
		expect(spanWidth(plainAt(10).container)).toBe(36)
	})
})

/** User reported: a chart with two shapes — one with `fillOverrides[v] =
 *  "none"` (outlined-only) — but the legend shows BOTH shapes filled.
 *  These tests pin the legend's per-category fill / stroke behavior so
 *  the legend swatch matches what the chart draws.
 *
 *  The hue/shape-distinct case (different fields) also gets a setting
 *  for legend swatch fill / stroke; tests pin those defaults too. */
describe("ShapeLegend — honors per-category fill/stroke overrides", () => {
	const values = ["square", "circle"]

	it("renders an OUTLINE-only swatch for a category whose fill is 'none'", () => {
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={values}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					shape: {
						...DEFAULT_SHAPE_CONFIG,
						fillOverrides: { square: "none" },
					},
				}}
				legendFillColor={null}
				legendStrokeColor={null}
			/>
		)
		// Each category renders one `<path>` inside an `<svg>`. Find the
		// `<path>` whose enclosing label `<span>` reads "square".
		const rows = [...container.querySelectorAll("div.flex.items-center")]
		const squareRow = rows.find((r) => r.textContent?.includes("square"))
		const circleRow = rows.find((r) => r.textContent?.includes("circle"))
		const squarePath = squareRow?.querySelector("path")
		const circlePath = circleRow?.querySelector("path")
		// Outlined square: fill = "none". Filled circle: not "none".
		expect(squarePath?.getAttribute("fill")).toBe("none")
		expect(circlePath?.getAttribute("fill")).not.toBe("none")
	})

	it("when fill='none', uses a DARK contrast stroke (not the theme's white outline) so the shape stays visible on a white legend bg", () => {
		// User-reported regression: outlined-only shape (`fillOverrides[v] =
		// "none"`) DISAPPEARED in the legend because the chart's default
		// outline color is white, and a white stroke against a white legend
		// background is invisible. Pin the dark fallback so a regression
		// that reverts to `outlineColor` would surface here.
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={["square"]}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					shape: {
						...DEFAULT_SHAPE_CONFIG,
						// outlineColor is white by default — that's the trap.
						fillOverrides: { square: "none" },
					},
				}}
				legendFillColor={null}
				legendStrokeColor={null}
			/>
		)
		const path = container.querySelector("path")
		expect(path?.getAttribute("fill")).toBe("none")
		// Critical: stroke must be a non-white visible color.
		const stroke = path?.getAttribute("stroke") ?? ""
		expect(stroke).not.toBe("#ffffff")
		expect(stroke).not.toBe("white")
		expect(stroke.length).toBeGreaterThan(0)
	})

	it("default fallback fill is a NEUTRAL LIGHT GRAY (not the historic light blue)", () => {
		// User-reported: shape legend swatches were showing as light blue
		// (#4f8eda) by default. They asked for a neutral gray instead so
		// the legend doesn't accidentally encode a "color" that no chart
		// channel maps to. Pin the new default so a regression that
		// flips it back to blue trips here.
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={["A"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				legendFillColor={null}
				legendStrokeColor={null}
			/>
		)
		const path = container.querySelector("path")
		const fill = path?.getAttribute("fill") ?? ""
		// Hex equivalence — accept either "#9ca3af" or its uppercase form.
		expect(fill.toLowerCase()).toBe("#9ca3af")
		expect(fill.toLowerCase()).not.toBe("#4f8eda")
	})

	it("uses the user-supplied legendFillColor as the default fill (when no per-category override)", () => {
		// User picks a custom fill color for the shape legend. Without an
		// override, every shape swatch fills with that color. Pinned so a
		// regression that drops legendFillColor would show the historic
		// hardcoded #4f8eda again.
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={values}
				configs={EMPTY_CHANNEL_CONFIGS}
				legendFillColor="#abcdef"
				legendStrokeColor={null}
			/>
		)
		const paths = [...container.querySelectorAll("path")]
		expect(paths.length).toBeGreaterThan(0)
		expect(paths.every((p) => p.getAttribute("fill") === "#abcdef")).toBe(true)
	})

	it("dims shape swatches by defaultSwatchOpacity (matching reduced global mark opacity)", () => {
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={values}
				configs={EMPTY_CHANNEL_CONFIGS}
				legendFillColor="#abcdef"
				legendStrokeColor={null}
				defaultSwatchOpacity={0.3}
			/>
		)
		const paths = [...container.querySelectorAll("path")]
		expect(paths.length).toBeGreaterThan(0)
		// Filled glyphs carry the reduced opacity; none stay fully opaque.
		expect(
			paths.every((p) => p.getAttribute("fill-opacity") === "0.3")
		).toBe(true)
	})

	it("swatchSize scales the glyphs and grows the swatch box (default 16px box unchanged)", () => {
		// The Legend panel's Shape swatch size control (swatchSizes.shape)
		// drives glyph radius; the enclosing SVG grows so bigger glyphs don't
		// clip. Without the prop, the historical 16×16 box stays intact.
		const renderAt = (swatchSize?: number) =>
			render(
				<ShapeLegend
					type="categorical"
					values={values}
					configs={EMPTY_CHANNEL_CONFIGS}
					legendFillColor={null}
					legendStrokeColor={null}
					swatchSize={swatchSize}
				/>
			)
		const dflt = renderAt(undefined)
		const dfltSvg = dflt.container.querySelector("svg")
		expect(dfltSvg?.getAttribute("width")).toBe("16")
		const dfltD = dflt.container.querySelector("path")?.getAttribute("d") ?? ""

		const big = renderAt(12)
		const bigSvg = big.container.querySelector("svg")
		// (12 + 3) * 2 = 30px box.
		expect(bigSvg?.getAttribute("width")).toBe("30")
		const bigD = big.container.querySelector("path")?.getAttribute("d") ?? ""
		// The glyph path itself changes with the larger radius.
		expect(bigD).not.toBe(dfltD)
	})
})

describe("AreaLegend — non-numeric ordinal", () => {
	// low/med/high mapped to size: the legend shows one circle per category
	// (sized by rank), labeled with the category name — not the empty legend
	// the numeric-only break path produced before ordinal support.
	const values = ["low", "med", "high", "low", "high"]
	const configs = {
		...EMPTY_CHANNEL_CONFIGS,
		area: { minRadius: 4, maxRadius: 16 },
	}

	it("renders one circle swatch per distinct category, labeled by name", () => {
		const { container } = render(
			<AreaLegend
				type="ordinal"
				values={values}
				configs={configs}
				channelCfg={undefined}
			/>
		)
		const circles = [...container.querySelectorAll("circle")]
		expect(circles.length).toBe(3)
		expect(container.textContent).toContain("low")
		expect(container.textContent).toContain("med")
		expect(container.textContent).toContain("high")
	})

	it("spreads radii evenly by rank (first → min, last → max)", () => {
		const { container } = render(
			<AreaLegend
				type="ordinal"
				values={values}
				configs={configs}
				channelCfg={undefined}
			/>
		)
		const radii = [...container.querySelectorAll("circle")].map((c) =>
			Number(c.getAttribute("r"))
		)
		// 3 categories over [4, 16] → 4, 10, 16
		expect(radii).toEqual([4, 10, 16])
	})

	it("honors per-category size overrides", () => {
		const { container } = render(
			<AreaLegend
				type="ordinal"
				values={values}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					area: { minRadius: 4, maxRadius: 16, overrides: { med: 30 } },
				}}
				channelCfg={undefined}
			/>
		)
		const radii = [...container.querySelectorAll("circle")].map((c) =>
			Number(c.getAttribute("r"))
		)
		expect(radii).toEqual([4, 30, 16])
	})
})

describe("CombinedGroupLegend — default opacity on swatches", () => {
	it("applies defaultSwatchOpacity to categorical swatches when opacity isn't encoded", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={["a", "b", "c"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				defaultSwatchOpacity={0.3}
			/>
		)
		// At least one swatch graphic should carry opacity 0.3 (the composed
		// color swatch sets it inline). Guards the wiring from buildEntry →
		// ComposedSwatch.
		const dimmed = [...container.querySelectorAll<HTMLElement>("*")].filter(
			(el) => el.style.opacity === "0.3"
		)
		expect(dimmed.length).toBeGreaterThan(0)
	})
})

describe("CombinedGroupLegend — ordinal area (size) sizing", () => {
	// When SIZE (area) and COLOR (hue) map to the same non-numeric ordinal
	// field, the combined legend must size each category's swatch by its rank
	// radius — not draw same-size swatches. Mirrors the standalone AreaLegend.
	const values = ["low", "med", "high"]
	const configs = {
		...EMPTY_CHANNEL_CONFIGS,
		area: { minRadius: 4, maxRadius: 16 },
	}

	it("renders one glyph per category at distinct, rank-increasing sizes", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue", "area"]}
				type="ordinal"
				values={values}
				configs={configs}
				reverseCategorical={false}
			/>
		)
		// Each swatch glyph renders as an <svg> whose width grows with the
		// glyph radius (side = (r + 3) * 2, floored at 16). Three categories
		// over [4, 16] → radii 4/10/16 → widths 16/26/38.
		const widths = [...container.querySelectorAll("svg")]
			.map((s) => Number(s.getAttribute("width")))
			.filter((w) => Number.isFinite(w) && w > 0)
		const swatchWidths = widths.filter((w) => w >= 16)
		expect(new Set(swatchWidths).size).toBeGreaterThanOrEqual(3)
		expect(Math.max(...swatchWidths)).toBeGreaterThan(Math.min(...swatchWidths))
	})

	it("honors per-category size overrides in the combined swatch", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue", "area"]}
				type="ordinal"
				values={values}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					area: { minRadius: 4, maxRadius: 16, overrides: { low: 40 } },
				}}
				reverseCategorical={false}
			/>
		)
		// The pinned "low" = 40px radius → widest swatch (side = 86), larger
		// than the auto-spread "high" (r=16 → side 38).
		const widths = [...container.querySelectorAll("svg")].map((s) =>
			Number(s.getAttribute("width"))
		)
		expect(Math.max(...widths)).toBeGreaterThanOrEqual(80)
	})
})

describe("CombinedGroupLegend — fill color rules", () => {
	// The hue swatch must honor conditional fill rules (`fillColorRules`)
	// the way the marks do (implicit rules over the category value), or a
	// rule-recolored category disagrees with its legend entry.
	const configsWithRule = {
		...EMPTY_CHANNEL_CONFIGS,
		fillColorRules: [{ condition: "> 10", color: "#ff0000" }],
	}

	it("fills the matching hue swatch with the rule color", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={["5", "25"]}
				configs={configsWithRule}
				reverseCategorical={false}
			/>
		)
		const fills = [...container.querySelectorAll("[fill], [style*='background']")]
			.map((el) =>
				el.getAttribute("fill") ??
				(el as HTMLElement).style.backgroundColor
			)
			.filter(Boolean)
		const red = fills.filter(
			(f) => f === "#ff0000" || f === "rgb(255, 0, 0)"
		)
		// "25" > 10 → rule fires; "5" keeps its palette color.
		expect(red).toHaveLength(1)
	})
})

describe("CombinedGroupLegend — outline color rules", () => {
	// Regression: the outline swatch stroke must honor conditional outline
	// rules (configs.shape.outlineColorRules), the same precedence the marks
	// use in ScatterPlot (strokeOverride > rule > scale color). Before the
	// fix the legend only read the outline scale, so a rule-recolored outline
	// disagreed with the canvas.
	const configsWithRule = {
		...EMPTY_CHANNEL_CONFIGS,
		shape: {
			...DEFAULT_SHAPE_CONFIG,
			outlineColorRules: [{ condition: "> 10", color: "#ff0000" }],
		},
	}

	it("strokes the matching outline swatch with the rule color, not the scale color", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["outlineHue"]}
				type="categorical"
				values={["5", "25"]}
				configs={configsWithRule}
				reverseCategorical={false}
			/>
		)
		const strokes = [...container.querySelectorAll("path")].map((p) =>
			p.getAttribute("stroke")
		)
		// "25" > 10 → rule fires; "5" stays on the outline scale color.
		expect(strokes).toContain("#ff0000")
		expect(strokes.filter((s) => s === "#ff0000").length).toBe(1)
	})

	it("leaves outline swatches on the scale color when no rule matches", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["outlineHue"]}
				type="categorical"
				values={["1", "5"]}
				configs={configsWithRule}
				reverseCategorical={false}
			/>
		)
		const strokes = [...container.querySelectorAll("path")].map((p) =>
			p.getAttribute("stroke")
		)
		expect(strokes).not.toContain("#ff0000")
	})
})

describe("categorical legend ordering follows the pinned field order", () => {
	// Regression: reordering a categorical/ordinal field's levels in the
	// Fields panel reorders the axis (makePositionScale honors the pinned
	// order) but, before this fix, NOT the legend. The legend must list its
	// entries in the same order, while each value keeps its own color so the
	// legend still matches the (unchanged) marks.
	const labelOrder = (container: HTMLElement): string[] =>
		[...container.querySelectorAll<HTMLElement>("span[data-legend-label]")].map(
			(el) => el.getAttribute("data-legend-label") ?? ""
		)

	it("ColorLegend (via CombinedGroupLegend) lists swatches in the pinned order", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={["A", "B", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				pinnedOrder={["C", "A", "B"]}
				reverseCategorical={false}
			/>
		)
		expect(labelOrder(container)).toEqual(["C", "A", "B"])
	})

	it("keeps each value's color attached when reordered (legend stays consistent with marks)", () => {
		const colorFor = (container: HTMLElement): Record<string, string> => {
			const out: Record<string, string> = {}
			for (const row of container.querySelectorAll<HTMLElement>(
				"div.flex.items-center.gap-2"
			)) {
				const label = row.querySelector("span[data-legend-label]")?.getAttribute("data-legend-label")
				const swatch = row.querySelector<HTMLElement>("[style*='background']")
				if (label && swatch) out[label] = swatch.style.backgroundColor
			}
			return out
		}
		const base = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={["A", "B", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
			/>
		)
		const pinned = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={["A", "B", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				pinnedOrder={["C", "A", "B"]}
				reverseCategorical={false}
			/>
		)
		// Same value → same color regardless of legend position.
		expect(colorFor(pinned.container)).toEqual(colorFor(base.container))
	})

	it("falls back to discovery order when no pinned order is set", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={["B", "A", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
			/>
		)
		expect(labelOrder(container)).toEqual(["B", "A", "C"])
	})

	it("ShapeLegend lists glyphs in the pinned order", () => {
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={["A", "B", "C"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				pinnedOrder={["B", "C", "A"]}
				legendFillColor={null}
				legendStrokeColor={null}
			/>
		)
		expect(labelOrder(container)).toEqual(["B", "C", "A"])
	})

	it("partial pinned order: pinned values lead, the rest keep discovery order", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={["A", "B", "C", "D"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				pinnedOrder={["C"]}
				reverseCategorical={false}
			/>
		)
		expect(labelOrder(container)).toEqual(["C", "A", "B", "D"])
	})
})

describe("fixed-width wrapping — swatch sits on the label's FIRST line", () => {
	// The CSS that puts a wrapped label's swatch on its first line (rather
	// than the block's vertical middle) keys on two DOM facts, which this
	// pins: every categorical entry row is the DIRECT parent of its
	// `.vc-swatch-cell` (so `.vc-legend-fixed-width :has(> .vc-swatch-cell)`
	// can switch the row to baseline alignment), and the label is the cell's
	// next sibling (so the baseline the cell synthesizes lines up with the
	// label's first line). happy-dom lays nothing out, so the pixel result is
	// checked in a real browser, not here.
	const cats = ["A very long category label", "B"]
	it("categorical rows are the swatch cell's direct parent, with the label beside it", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={cats}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
			/>
		)
		const cells = container.querySelectorAll(".vc-swatch-cell")
		expect(cells.length).toBe(cats.length)
		for (const cell of cells) {
			const row = cell.parentElement as HTMLElement
			expect(row.className).toContain("items-center")
			expect(cell.nextElementSibling?.tagName).toBe("SPAN")
		}
	})
})

describe("entryColumns — single legend wraps entries across columns", () => {
	const cats = ["A", "B", "C", "D", "E", "F"]

	it("defaults to a single flex-col list when entryColumns is unset", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={cats}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
			/>
		)
		// The categorical list container is the parent of the swatch rows.
		const row = container.querySelector("div.flex.items-center.gap-2")
		const list = row?.parentElement as HTMLElement
		expect(list.className).toContain("flex-col")
		expect(list.style.columnCount).toBe("")
	})

	it("lays entries out in N content-hugging flex columns when entryColumns > 1", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={cats}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				entryColumns={2}
			/>
		)
		// All entries still render — columns wrap, they don't drop content.
		const rows = container.querySelectorAll("div.flex.items-center.gap-2")
		expect(rows.length).toBe(cats.length)
		// Rows are grouped into side-by-side flex columns (each a `flex-col`),
		// hung off a `flex-row items-start` container.
		const firstCol = rows[0]!.parentElement as HTMLElement
		expect(firstCol.className).toContain("flex-col")
		const colRow = firstCol.parentElement as HTMLElement
		expect(colRow.className).toContain("flex-row")
		expect(colRow.className).toContain("items-start")
		expect(colRow.children.length).toBe(2)
		// The gap between columns is a NEGATIVE-capable marginLeft driven by the
		// `--vc-legend-col-gap` CSS variable the parent sets from the user's
		// "Column gap" control. (jsdom drops `var()` from inline styles, so we
		// can only assert the first column has no left offset and the second is a
		// distinct column — the margin itself is exercised in the browser.)
		expect((colRow.children[0] as HTMLElement).style.marginLeft).toBe("")
	})

	it("ShapeLegend honors entryColumns too (color + shape are the headline case)", () => {
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={cats}
				configs={{ ...EMPTY_CHANNEL_CONFIGS, shape: DEFAULT_SHAPE_CONFIG }}
				legendFillColor={null}
				legendStrokeColor={null}
				entryColumns={3}
			/>
		)
		const row = container.querySelector("div.flex.items-center.gap-2")
		const colRow = (row?.parentElement as HTMLElement)
			.parentElement as HTMLElement
		expect(colRow.className).toContain("flex-row")
		expect(colRow.children.length).toBe(3)
	})

	it("horizontal orientation ignores entryColumns (it already flows in a row)", () => {
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={cats}
				configs={{ ...EMPTY_CHANNEL_CONFIGS, shape: DEFAULT_SHAPE_CONFIG }}
				legendFillColor={null}
				legendStrokeColor={null}
				orientation="horizontal"
				entryColumns={2}
			/>
		)
		// Horizontal keeps the single no-wrap row; no CSS columns applied.
		const rowContainer = container.querySelector("div.flex.flex-row")
		expect(rowContainer).not.toBeNull()
		expect((rowContainer as HTMLElement).style.columnCount).toBe("")
	})
})

describe("AreaLegend — packed-circles proportional swatches", () => {
	// Data 0..100 → 3-stop breaks with labels the test parses back, so the
	// assertions verify the actual radius↔value relationship rather than
	// hard-coding break positions.
	const values = ["0", "25", "50", "75", "100"]
	const vMax = 100

	const parseRows = (container: Element) => {
		const radii = [...container.querySelectorAll("circle")].map((c) =>
			Number(c.getAttribute("r"))
		)
		const labels = [...container.querySelectorAll("span")].map((s) =>
			Number.parseFloat(s.textContent ?? "")
		)
		return radii.map((r, i) => ({ r, v: labels[i] ?? Number.NaN }))
	}

	it("proportionalSizeExponent 0.5: radius = maxRadius·√(value/max) — zero-anchored, no min-radius floor", () => {
		const { container } = render(
			<AreaLegend
				type="quantitative"
				values={values}
				configs={EMPTY_CHANNEL_CONFIGS}
				proportionalSizeExponent={0.5}
			/>
		)
		for (const { r, v } of parseRows(container)) {
			expect(r).toBeCloseTo(18 * Math.sqrt(Math.min(v, vMax) / vMax), 1)
		}
	})

	it("proportionalSizeExponent 1 (packed Scale-by-diameter): radius grows linearly", () => {
		const { container } = render(
			<AreaLegend
				type="quantitative"
				values={values}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					area: { minRadius: 3, maxRadius: 18, sizeBy: "diameter" },
				}}
				proportionalSizeExponent={1}
			/>
		)
		for (const { r, v } of parseRows(container)) {
			expect(r).toBeCloseTo(18 * (Math.min(v, vMax) / vMax), 1)
		}
	})

	it("without an exponent, the historical min→max px range mapping applies (bubble charts unchanged)", () => {
		const { container } = render(
			<AreaLegend
				type="quantitative"
				values={values}
				configs={EMPTY_CHANNEL_CONFIGS}
			/>
		)
		const rows = parseRows(container)
		// The lowest break sits at the 3px minRadius floor — the stretch
		// packed mode deliberately abandons.
		const lowest = rows.reduce((m, x) => (x.v < m.v ? x : m))
		expect(lowest.r).toBeCloseTo(3, 1)
	})
})

describe("Legend — hexbin Point count section", () => {
	// Full-Legend mount (unlike the sub-component tests above): the hexbin
	// section is built inside Legend's sections loop from Jotai state, so
	// this needs the dataset/encodings scaffolding.
	const DATASET_ID = "ds-hexbin-legend-test"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "points",
			filename: "points.csv",
			fields: [
				{ name: "X", inferredType: "quantitative" },
				{ name: "Y", inferredType: "quantitative" },
			],
			rows: [
				{ X: "1", Y: "1" },
				{ X: "1", Y: "1" },
				{ X: "9", Y: "9" },
			],
		})

	const mountLegend = (opts?: { dropY?: boolean }) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			x: { field: "X" },
			...(opts?.dropY ? {} : { y: { field: "Y" } }),
			hue: { field: null, measureSource: "hexCount" as const },
		}
		// Persist-effect-backed atoms re-read localStorage on init, so the
		// store must carry the same state as the snapshot (see the mount
		// helpers in the other renderer smoke tests).
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(EMPTY_CHANNEL_CONFIGS)
		)
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, EMPTY_CHANNEL_CONFIGS)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	it("shows a quantitative 'Point count' section when hexbin is active", () => {
		const { container } = mountLegend()
		expect(container.textContent).toContain("Point count")
	})

	it("shows nothing hexbin-flavored when the gating is lost (y unmapped)", () => {
		const { container } = mountLegend({ dropY: true })
		expect(container.textContent ?? "").not.toContain("Point count")
	})
})

describe("Legend — Interval ends", () => {
	// A dumbbell from two columns (x + a From / To pair drawn as Segment)
	// with Color and Shape varying its ends by Interval ends: one legend,
	// titled with the derived variable's name, listing the variables at the
	// ends From then To; hovering an entry publishes the derived key.
	const DATASET_ID = "ds-interval-ends-legend-test"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "waits",
			filename: "waits.csv",
			fields: [
				{ name: "clinic", inferredType: "categorical" },
				{ name: "wait_2019", inferredType: "quantitative" },
				{ name: "wait_2024", inferredType: "quantitative" },
			],
			rows: [
				{ clinic: "A", wait_2019: "20", wait_2024: "30" },
				{ clinic: "B", wait_2019: "25", wait_2024: "15" },
			],
		})
	const ENDS = { field: null, measureSource: "intervalEnds" as const }
	const mountLegend = (drawAs: "segment" | "bars") => {
		const store = installInMemoryLocalStorage()
		const encodings = { ...emptyEncodings(), x: { field: "clinic" }, hue: ENDS, shape: ENDS }
		const configs = {
			...EMPTY_CHANNEL_CONFIGS,
			interval: { pairs: [{ from: "wait_2019", to: "wait_2024" }], drawAs },
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set("vis-components:datasets", JSON.stringify({ [DATASET_ID]: buildDataset() }))
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set("vis-components:currentChannelConfigs", JSON.stringify(configs))
		/* eslint-enable @vc/use-wrapped-json-functions */
		let jotai: TestStore | null = null
		const init = (snap: TestStore) => {
			jotai = snap
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, configs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		const view = render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
		return { ...view, hovered: () => jotai?.get(hoveredLegendEntryAtom) ?? null }
	}
	const labels = (container: HTMLElement) =>
		[...container.querySelectorAll<HTMLElement>("span[data-legend-label]")].map((el) =>
			el.getAttribute("data-legend-label")
		)

	it("one legend over the variables at the ends, titled Interval ends", () => {
		const { container } = mountLegend("segment")
		expect(container.querySelectorAll("[data-legend-title]")).toHaveLength(1)
		expect(container.querySelector("[data-legend-title]")?.textContent).toBe("Interval ends")
		expect(labels(container)).toEqual(["wait_2019", "wait_2024"])
	})

	it("hovering an entry publishes the derived key, never a column name", () => {
		const { container, hovered } = mountLegend("segment")
		const entry = container.querySelector<HTMLElement>('span[data-legend-label="wait_2024"]')
		fireEvent.mouseEnter(entry ?? document.body)
		expect(hovered()).toMatchObject({ field: INTERVAL_ENDS_KEY, value: "wait_2024" })
	})

	it("no legend while no Segment draws", () => {
		const { container } = mountLegend("bars")
		expect(labels(container)).toEqual([])
	})
})

describe("Legend — flow modes list hue nodes over the endpoint UNION domain", () => {
	// Full-Legend mount over the city-flows fixture (same rows as
	// FlowLayouts.smoke.test.tsx). In chord/sankey mode with hue on the
	// SOURCE column (Start), the renderers color nodes from a categorical
	// scale whose domain is the UNION of both endpoint columns in
	// first-appearance order (useFlowScaffold's `scaleDomainNodes`) — so
	// Memphis, which only ever appears in the Stop column, still gets a
	// palette slot. The legend must list the SAME nodes in the SAME order
	// or it disagrees with the chart (Memphis missing, later nodes shifted
	// onto the wrong colors).
	const DATASET_ID = "ds-flow-legend-test"
	// `Region` is a NON-endpoint categorical column — hue mapped there must
	// keep its own 2-value domain, not the node union (the negative case).
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "flows",
			filename: "flows.csv",
			fields: [
				{ name: "Start", inferredType: "categorical" },
				{ name: "Stop", inferredType: "categorical" },
				{ name: "Value", inferredType: "quantitative" },
				{ name: "Region", inferredType: "categorical" },
			],
			rows: [
				{ Start: "Nashville", Stop: "Memphis", Value: "5", Region: "South" },
				{ Start: "New York", Stop: "Miami", Value: "8", Region: "North" },
				{ Start: "Miami", Stop: "Miami", Value: "2", Region: "South" },
				{ Start: "New York", Stop: "Nashville", Value: "3", Region: "North" },
				{ Start: "Nashville", Stop: "New York", Value: "1", Region: "South" },
				{ Start: "Seattle", Stop: "New York", Value: "4", Region: "North" },
				{ Start: "Seattle", Stop: "Miami", Value: "2", Region: "North" },
			],
		})

	// Union of Start/Stop in first-appearance order (source before target
	// within a row) — Memphis is second because row 1's Stop introduces it.
	const UNION_ORDER = ["Nashville", "Memphis", "New York", "Miami", "Seattle"]

	const mountLegend = (hueField = "Start") => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			connection: { field: "Start" },
			area: { field: "Value" },
			hue: { field: hueField },
		}
		// Target column (Stop) deliberately left null so auto-detection
		// resolves it — the same path the renderer scaffold takes.
		const configs = {
			...EMPTY_CHANNEL_CONFIGS,
			connection: { hierarchyLayout: "chord" },
		} as typeof EMPTY_CHANNEL_CONFIGS
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set("vis-components:currentChannelConfigs", JSON.stringify(configs))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, configs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	it("lists all five nodes — including destination-only Memphis — in union first-appearance order", () => {
		const { container } = mountLegend()
		const nodeSet = new Set(UNION_ORDER)
		const labels = [
			...container.querySelectorAll<HTMLElement>("span[data-legend-label]"),
		]
			.map((el) => el.getAttribute("data-legend-label") ?? "")
			.filter((t) => nodeSet.has(t))
		expect(labels).toEqual(UNION_ORDER)
	})

	it("colors Memphis's swatch from the union-domain scale (palette slot 1 — same as the chart)", () => {
		const { container } = mountLegend()
		// The renderer's node scale: makeHueScale over the union domain with
		// no hue config / palette override — identical inputs to
		// useFlowScaffold's `nodeHueScale`, so this IS the chart's color.
		const expected = applyHueScale(
			makeHueScale(UNION_ORDER, "categorical", undefined, undefined),
			"Memphis",
			"categorical"
		)
		expect(expected).toBeTruthy()
		const rows = [
			...container.querySelectorAll<HTMLElement>("div.flex.items-center.gap-2"),
		]
		const memphisRow = rows.find(
			(r) =>
				r.querySelector("span[data-legend-label]")?.getAttribute("data-legend-label") === "Memphis"
		)
		expect(memphisRow).toBeDefined()
		// The node's bar in the swatch: the part the chart's nodes paint.
		const swatch = memphisRow?.querySelector('[data-vc-swatch-part="markFill"]')
		const norm = (c: string | null | undefined) =>
			d3Rgb(c ?? "").formatHex()
		expect(norm(swatch?.getAttribute("fill"))).toBe(norm(expected))
	})

	it("hue on the TARGET column (Stop) gets the same union domain", () => {
		const { container } = mountLegend("Stop")
		const nodeSet = new Set(UNION_ORDER)
		const labels = [...container.querySelectorAll<HTMLElement>("span[data-legend-label]")]
			.map((el) => el.getAttribute("data-legend-label") ?? "")
			.filter((t) => nodeSet.has(t))
		expect(labels).toEqual(UNION_ORDER)
	})

	it("hue on a NON-endpoint column keeps its own domain (no union leak)", () => {
		const { container } = mountLegend("Region")
		const titles = [...container.querySelectorAll<HTMLElement>("span[data-legend-label]")]
			.map((el) => el.getAttribute("data-legend-label") ?? "")
		expect(titles.filter((t) => t === "South" || t === "North")).toEqual([
			"South",
			"North",
		])
		// Node names must NOT appear — the override is endpoint-hue only.
		for (const node of UNION_ORDER)
			expect(titles).not.toContain(node)
	})
})

describe("CombinedGroupLegend — standalone pattern section", () => {
	// User-reported: a pattern legend on its OWN variable repainted when the
	// opacity legend's swatch color (the shared aux color) changed. The aux
	// color must only paint sections hosting an aux-painted channel; a
	// pattern-led section keeps its own bg/ink story — with legend-side
	// overrides for both when no hue drives the tiles.
	const values = ["A", "B", "C"]

	it("tile bg + default ink honor the standalone-pattern overrides; aux color never leaks in", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["pattern"]}
				type="categorical"
				values={values}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				auxSwatchColor="#00ff00"
				patternLegendBgColor="#112233"
				patternLegendInkColor="#445566"
			/>
		)
		// Each category's <pattern> def tiles a background rect in the
		// override color. Categories A/B/C auto-cycle palette indices 0-2
		// (dots / diag / vert), none of which draw ink rects — so the def's
		// direct rect children are exactly the three bg tiles.
		const bgRects = [...container.querySelectorAll("pattern > rect")]
		expect(bgRects.length).toBe(3)
		expect(bgRects.every((r) => r.getAttribute("fill") === "#112233")).toBe(
			true
		)
		// Ink marks (dot circles, stripe paths) draw in the override ink.
		const inked = [
			...container.querySelectorAll("pattern circle, pattern path"),
		].filter(
			(el) =>
				el.getAttribute("fill") === "#445566" ||
				el.getAttribute("stroke") === "#445566"
		)
		expect(inked.length).toBeGreaterThan(0)
		// The aux (opacity/size) swatch color appears nowhere in the section.
		expect(container.innerHTML.toLowerCase()).not.toContain("#00ff00")
	})

	it("PATTERN_NONE category renders a plain tile in the marks' fill color", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["pattern"]}
				type="categorical"
				values={values}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					defaultFill: "#654321",
					pattern: {
						...DEFAULT_PATTERN_CONFIG,
						overrides: { B: "none" },
						// Inert since the Background swatch went away: a stored
						// value must not paint the tile.
						backgroundColor: "#abcdef",
					},
				}}
				reverseCategorical={false}
				auxSwatchColor="#00ff00"
			/>
		)
		// B's swatch is the plain rect span — painted with the marks' FILL
		// (matching its unpatterned marks), not the section's base swatch
		// color and never the aux color.
		const spans = [
			...container.querySelectorAll<HTMLElement>("span"),
		].filter((s) => s.style.backgroundColor !== "")
		expect(spans.length).toBe(1)
		expect(d3Rgb(spans[0]!.style.backgroundColor).formatHex()).toBe("#654321")
	})

	it("sat/bri sharing the section modulate the pattern tile backgrounds per category", () => {
		// User-reported: a brightness + pattern combined section showed only
		// the pattern — the tiles' background stayed the flat pattern bg, so
		// the brightness levels vanished from the legend (and the marks; the
		// mark-side fix lives in resolveLayerColor/buildPatternDefs). Each
		// category's tile bg must be the pattern background modulated by that
		// category's brightness level.
		const { container } = render(
			<CombinedGroupLegend
				channels={["brightness", "pattern"]}
				type="categorical"
				values={values}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					defaultFill: "#888888",
					pattern: { ...DEFAULT_PATTERN_CONFIG },
				}}
				reverseCategorical={false}
			/>
		)
		const bgFills = [...container.querySelectorAll("pattern > rect")].map(
			(r) => r.getAttribute("fill")
		)
		expect(bgFills.length).toBe(3)
		// Auto brightness levels spread across the range → three distinct
		// shades bracketing the background. Levels are ANCHORED on 0.5, and
		// the default range is symmetric about it, so the middle category
		// sits exactly on the anchor and correctly draws the unmodulated
		// background — the outer two are the darker / lighter variations.
		expect(new Set(bgFills).size).toBe(3)
		expect(bgFills[1]).toBe("#888888")
		expect(d3Rgb(bgFills[0]!).r).toBeLessThan(d3Rgb("#888888").r)
		expect(d3Rgb(bgFills[2]!).r).toBeGreaterThan(d3Rgb("#888888").r)
	})

	it("dash overlay (line-chart context) strokes with the THEME swatch default, not the aux override", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["pattern"]}
				type="categorical"
				values={values}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				connectionMapped
				auxSwatchColor="#00ff00"
				themeSwatchColor="#123123"
			/>
		)
		const lines = [...container.querySelectorAll("svg line")]
		expect(lines.length).toBe(3)
		expect(lines.every((l) => l.getAttribute("stroke") === "#123123")).toBe(
			true
		)
	})

	it("opacity-led section still follows the aux swatch color", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["opacity"]}
				type="categorical"
				values={values}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				auxSwatchColor="#00ff00"
				themeSwatchColor="#123123"
			/>
		)
		const spans = [
			...container.querySelectorAll<HTMLElement>("span"),
		].filter((s) => s.style.backgroundColor !== "")
		expect(spans.length).toBe(3)
		expect(
			spans.every(
				(s) => d3Rgb(s.style.backgroundColor).formatHex() === "#00ff00"
			)
		).toBe(true)
	})
})

describe("Legend — solo saturation / brightness sections", () => {
	// Full-Legend mount: saturation / brightness on their OWN field now emit
	// a legend section (they're legend candidates, routed through
	// CombinedGroupLegend like solo opacity). Before this they rendered no
	// legend at all — the only way to key the shades was a ghost encoding.
	const DATASET_ID = "ds-solo-modulation-legend-test"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "tiers",
			filename: "tiers.csv",
			fields: [
				{ name: "Tier", inferredType: "categorical" },
				{ name: "Value", inferredType: "quantitative" },
			],
			rows: [
				{ Tier: "A", Value: "1" },
				{ Tier: "B", Value: "2" },
				{ Tier: "C", Value: "3" },
			],
		})

	const mountLegend = (opts?: {
		channel?: "saturation" | "brightness"
		legend?: Partial<LegendConfig>
		configs?: typeof EMPTY_CHANNEL_CONFIGS
		theme?: Theme
	}) => {
		const channel = opts?.channel ?? "brightness"
		const channelConfigs = opts?.configs ?? EMPTY_CHANNEL_CONFIGS
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			[channel]: { field: "Tier" },
		}
		const legendCfg: LegendConfig = {
			...DEFAULT_LEGEND_CONFIG,
			...(opts?.legend ?? {}),
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(channelConfigs)
		)
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, channelConfigs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
			// `currentThemeIdAtom` defaults to null, so the legend reads the
			// legacy `themeAtom` — override it to test theme defaults.
			if (opts?.theme) snap.set(themeAtom, opts.theme)
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	// The chart is a scatter (nothing else mapped): its swatches start as
	// the marks' glyphs — SVG paths — not rectangles (lib/legendSwatch).
	const swatchGlyphs = (container: HTMLElement): SVGPathElement[] => [
		...container.querySelectorAll<SVGPathElement>("svg path"),
	]
	const swatchColors = (container: HTMLElement): string[] =>
		swatchGlyphs(container).map((p) => p.getAttribute("fill") ?? "")

	it("brightness on its own field emits a section with per-category modulated swatches", () => {
		const { container } = mountLegend()
		expect(container.textContent).toContain("Tier")
		const colors = swatchColors(container)
		expect(colors.length).toBe(3)
		// Per-category brightness modulation → the shades must differ.
		expect(new Set(colors).size).toBe(3)
	})

	it("saturation on its own field emits a section too", () => {
		const { container } = mountLegend({ channel: "saturation" })
		expect(container.textContent).toContain("Tier")
		expect(swatchColors(container).length).toBe(3)
	})

	it("the aux swatch color drives the shades", () => {
		const base = mountLegend()
		const tinted = mountLegend({
			legend: { auxLegendSwatchColor: "#00ff00" },
		})
		expect(swatchColors(tinted.container)).not.toEqual(
			swatchColors(base.container)
		)
	})

	it("the 'Legends shown' hide toggle removes the section", () => {
		const { container } = mountLegend({
			legend: { hidden: { brightness: true } },
		})
		expect(container.textContent ?? "").not.toContain("Tier")
	})

	it("swatch outline defaults to the legend-swatch outline, NOT the marks' outline", () => {
		// Regression (Nancy report): with a legacy global outline width set,
		// the new sat/bri sections piped the MARKS' outline color (Color menu
		// → Outline / theme.outlineColor) into their swatch borders — a red
		// mark stroke painted red rings on swatches that aren't mark
		// stand-ins. Aux-painted sections must stroke with the legend-swatch
		// outline chain (auxLegendSwatchStroke ?? theme.legendSwatchStroke)
		// instead.
		const { container } = mountLegend({
			legend: {
				swatchOutlineWidth: 2,
				auxLegendSwatchStroke: "#123456",
			},
			configs: {
				...EMPTY_CHANNEL_CONFIGS,
				shape: { ...DEFAULT_SHAPE_CONFIG, outlineColor: "#f52929" },
			},
		})
		const bordered = swatchGlyphs(container).filter((p) => p.getAttribute("stroke"))
		expect(bordered.length).toBe(3)
		expect(
			bordered.every(
				(p) => d3Rgb(p.getAttribute("stroke") ?? "").formatHex() === "#123456"
			)
		).toBe(true)
	})

	it("an untouched visual takes the theme's swatch outline, shape, and size", () => {
		// Theme defaults (Settings → Themes → Legend → Legend swatches): a
		// visual with no swatch entries of its own renders the theme's
		// outline width + color and glyph, and a per-visual entry still
		// wins — explicit 0 width switches the theme's outline off.
		const themed = {
			...themeOf(SYSTEM_LIGHT_THEME),
			legendSwatchOutlineWidth: 2,
			legendSwatchOutlineColor: "#0000ff",
			legendSwatchShape: 0,
			legendSwatchSize: 9,
		}
		const { container } = mountLegend({ theme: themed })
		const bordered = [
			...container.querySelectorAll<HTMLElement>("span"),
		].filter((s) => s.style.borderColor !== "")
		expect(bordered.length).toBe(0)
		// Glyph swatches are <path>s (not the default rectangle spans) at the
		// theme's size.
		const glyphs = container.querySelectorAll("path")
		expect(glyphs.length).toBe(3)
		const stroked = [...container.querySelectorAll<SVGElement>("path")].filter(
			(p) => p.getAttribute("stroke") === "#0000ff"
		)
		expect(stroked.length).toBe(3)
		expect(stroked[0]!.getAttribute("stroke-width")).toBe("2")

		const { container: pinned } = mountLegend({
			theme: themed,
			legend: {
				swatchShapes: { brightness: "rect" },
				swatchOutlineWidths: { brightness: 0 },
			},
		})
		expect(pinned.querySelectorAll("path").length).toBe(0)
		expect(
			[...pinned.querySelectorAll<HTMLElement>("span")].filter(
				(s) => s.style.borderColor !== ""
			).length
		).toBe(0)
	})
})

/** Custom shape glyphs in the shape legend: a per-category override past
 *  the built-in palette resolves into `shape.customGlyphs` and draws the
 *  text / image glyph in the swatch — and a deleted (tombstoned) glyph
 *  degrades to a symbol path instead of an empty swatch. */
describe("ShapeLegend — custom glyphs", () => {
	it("renders a text custom glyph for a category whose shape points past the palette", () => {
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={["east", "west"]}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					shape: {
						...DEFAULT_SHAPE_CONFIG,
						overrides: { east: CUSTOM_GLYPH_BASE },
						customGlyphs: [{ kind: "text", text: "★" }],
					},
				}}
				legendFillColor={null}
				legendStrokeColor={null}
			/>
		)
		const texts = [...container.querySelectorAll("text")]
		expect(texts.some((t) => t.textContent === "★")).toBe(true)
		// The other category keeps its symbol path.
		expect(container.querySelectorAll("path").length).toBeGreaterThan(0)
	})

	it("renders an image custom glyph as an <image> swatch", () => {
		const HREF = "data:image/png;base64,iVBORw0KGgo="
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={["east"]}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					shape: {
						...DEFAULT_SHAPE_CONFIG,
						overrides: { east: CUSTOM_GLYPH_BASE },
						customGlyphs: [{ kind: "image", href: HREF, aspect: 1 }],
					},
				}}
				legendFillColor={null}
				legendStrokeColor={null}
			/>
		)
		expect(
			container.querySelector("image")?.getAttribute("href")
		).toBe(HREF)
	})

	it("a tombstoned glyph reference falls back to a symbol path", () => {
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={["east"]}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					shape: {
						...DEFAULT_SHAPE_CONFIG,
						overrides: { east: CUSTOM_GLYPH_BASE },
						customGlyphs: [null],
					},
				}}
				legendFillColor={null}
				legendStrokeColor={null}
			/>
		)
		expect(container.querySelectorAll("image").length).toBe(0)
		expect(container.querySelectorAll("text").length).toBe(0)
		expect(container.querySelectorAll("path").length).toBe(1)
	})
})

/** Section arrangement vs. entry orientation — they are independent controls.
 *
 *  Regression (Nancy report): "two horizontal legends arranged in 1 column"
 *  was impossible, and top/bottom legends ignored the columns ticker. Both
 *  came from ONE cause — the section flow was derived from
 *  `position`/`orientation` (`horizontalSections`) instead of from
 *  "Legend columns", and columns > 1 then force-overrode the user's
 *  horizontal orientation back to vertical. Now `columns` alone arranges the
 *  sections (1 = a single stacked column, always) and `orientation` alone
 *  flows the entries inside each one. */
describe("Legend — columns arrange sections, orientation flows entries", () => {
	const DATASET_ID = "ds-legend-columns-vs-orientation"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "tiers",
			filename: "tiers.csv",
			fields: [
				{ name: "Tier", inferredType: "categorical" },
				{ name: "Region", inferredType: "categorical" },
			],
			rows: [
				{ Tier: "A", Region: "east" },
				{ Tier: "B", Region: "west" },
				{ Tier: "C", Region: "north" },
			],
		})

	/** `twoLegends: false` maps hue only — the single-section case, where
	 *  columns wrap that legend's ENTRIES instead of packing sections. */
	const mountLegend = (
		legend: Partial<LegendConfig>,
		twoLegends = true
	) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			hue: { field: "Tier" },
			...(twoLegends ? { shape: { field: "Region" } } : {}),
		}
		const channelConfigs = {
			...EMPTY_CHANNEL_CONFIGS,
			shape: DEFAULT_SHAPE_CONFIG,
		}
		const legendCfg: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...legend }
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(channelConfigs)
		)
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, channelConfigs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	/** The wrapper the section nodes are rendered into: `[data-legend-root]`
	 *  → the padded inner box → the section container. */
	const sectionContainer = (container: HTMLElement): HTMLElement =>
		container.querySelector<HTMLElement>(
			"[data-legend-root] > div > div"
		) as HTMLElement

	/** Horizontal entry lists render `flex-row flex-nowrap`; the column
	 *  packer renders `flex-row items-start`, so the two never collide. */
	const horizontalEntryRows = (container: HTMLElement): number =>
		container.querySelectorAll("div.flex.flex-row.flex-nowrap").length

	it("stacks two horizontal legends in one column (columns = 1)", () => {
		const { container } = mountLegend({
			orientation: "horizontal",
			columns: 1,
			position: "right",
		})
		const sections = sectionContainer(container)
		// One column: the sections stack, they don't flow side by side.
		expect(sections.className).toContain("flex-col")
		expect(sections.className).not.toContain("flex-row")
		expect(sections.children.length).toBe(2)
		// ...and each legend still lays its own entries out horizontally.
		expect(horizontalEntryRows(container)).toBeGreaterThanOrEqual(2)
	})

	it("a top legend honors columns = 1 (was always a row of sections)", () => {
		const { container } = mountLegend({ columns: 1, position: "top" })
		const sections = sectionContainer(container)
		expect(sections.className).toContain("flex-col")
		expect(sections.className).not.toContain("flex-row")
		expect(sections.children.length).toBe(2)
	})

	it("a top legend honors columns = 2 by packing the sections into columns", () => {
		const { container } = mountLegend({ columns: 2, position: "top" })
		const sections = sectionContainer(container)
		expect(sections.className).toContain("flex-row")
		expect(sections.className).toContain("items-start")
		expect(sections.children.length).toBe(2)
	})

	it("keeps horizontal entries when columns > 1 packs the sections", () => {
		const { container } = mountLegend({
			orientation: "horizontal",
			columns: 2,
			position: "right",
		})
		expect(sectionContainer(container).children.length).toBe(2)
		// Regression: packing used to force every section back to vertical.
		expect(horizontalEntryRows(container)).toBeGreaterThanOrEqual(2)
	})

	it("still stacks entries for the single-legend entry-wrap case", () => {
		// The one place columns must override orientation: wrapping ONE
		// legend's rows across columns needs rows to wrap.
		const { container } = mountLegend(
			{ orientation: "horizontal", columns: 2, position: "right" },
			false
		)
		expect(horizontalEntryRows(container)).toBe(0)
		// The entry rows sit in two stacked columns (the `LegendColumns`
		// packer), not in one wide row.
		const colRow = container.querySelector<HTMLElement>(
			"div.flex.flex-row.items-start"
		) as HTMLElement
		expect(colRow).not.toBeNull()
		expect(colRow.children.length).toBe(2)
		expect(
			[...colRow.children].every((c) =>
				(c as HTMLElement).className.includes("flex-col")
			)
		).toBe(true)
	})
})

/** Legend-hover highlight from the STANDALONE shape / pattern sections.
 *  Regression: only the color / combined legends wrapped their entries in
 *  `EntryHoverWrap`, so hovering a shape or pattern legend entry never
 *  published to `hoveredLegendEntryAtom` — the chart didn't light up. */
describe("Shape / Pattern legends — hover publishes the highlight entry", () => {
	const values = ["cat", "dog", "bird"]

	// span[data-legend-label=v] → cell div → EntryHoverWrap div (the hover target).
	const hoverWrapOf = (container: HTMLElement, v: string) => {
		const label = container.querySelector(`span[data-legend-label="${v}"]`) as HTMLElement
		expect(label).not.toBeNull()
		return label.parentElement!.parentElement as HTMLElement
	}

	it("shape legend entries publish { field, value } on hover and clear on leave", () => {
		let store: TestStore | null = null
		const { container } = render(
			<TestProvider initializeState={(s) => (store = s)}>
				<ShapeLegend
					type="categorical"
					values={values}
					configs={EMPTY_CHANNEL_CONFIGS}
					legendFillColor={null}
					legendStrokeColor={null}
					highlightField="animal"
				/>
			</TestProvider>
		)
		const wrap = hoverWrapOf(container, "dog")
		fireEvent.mouseEnter(wrap)
		expect(store!.get(hoveredLegendEntryAtom)).toEqual({
			field: "animal",
			value: "dog",
		})
		fireEvent.mouseLeave(wrap)
		expect(store!.get(hoveredLegendEntryAtom)).toBeNull()
	})

	it("pattern legend entries publish { field, value } on hover", () => {
		let store: TestStore | null = null
		const { container } = render(
			<TestProvider initializeState={(s) => (store = s)}>
				<PatternLegend
					type="categorical"
					values={values}
					configs={EMPTY_CHANNEL_CONFIGS}
					reverseCategorical={false}
					highlightField="animal"
				/>
			</TestProvider>
		)
		fireEvent.mouseEnter(hoverWrapOf(container, "bird"))
		expect(store!.get(hoveredLegendEntryAtom)).toEqual({
			field: "animal",
			value: "bird",
		})
	})

	it("stays inert (no wrapper handlers) when the feature is off", () => {
		// highlightField undefined = the "hover to highlight" option is off;
		// EntryHoverWrap renders children untouched, so the label's ancestor
		// chain carries no opacity-transition wrapper div.
		const { container } = render(
			<TestProvider>
				<ShapeLegend
					type="categorical"
					values={values}
					configs={EMPTY_CHANNEL_CONFIGS}
					legendFillColor={null}
					legendStrokeColor={null}
				/>
			</TestProvider>
		)
		const transitions = [...container.querySelectorAll("div")].filter((d) =>
			(d as HTMLElement).style.transition.includes("opacity")
		)
		expect(transitions.length).toBe(0)
	})
})

describe("Legend — bar-mode categorical flip only applies when stacked", () => {
	// The bars-x legend flip exists so a top-down legend read matches the
	// stack (first value = stack BOTTOM). Grouped bars lay out left-to-right
	// in data order, so flipping there made the legend read opposite to the
	// bars. Full-Legend mount: the gate lives in Legend itself, reading the
	// resolved stackMode from the channel configs.
	const DATASET_ID = "ds-bar-legend-order-test"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "bars",
			filename: "bars.csv",
			fields: [
				{ name: "Category", inferredType: "categorical" },
				{ name: "Value", inferredType: "quantitative" },
				{ name: "Group", inferredType: "categorical" },
			],
			rows: [
				{ Category: "a", Value: "1", Group: "Alpha" },
				{ Category: "a", Value: "2", Group: "Beta" },
				{ Category: "b", Value: "3", Group: "Alpha" },
				{ Category: "b", Value: "4", Group: "Beta" },
			],
		})

	const mountLegend = (stackMode: "stack" | "group") => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			x: { field: "Category" },
			length: { field: "Value" },
			hue: { field: "Group" },
		}
		const configs = {
			...EMPTY_CHANNEL_CONFIGS,
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, stackMode },
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set("vis-components:currentChannelConfigs", JSON.stringify(configs))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, configs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	const labelOrder = (container: HTMLElement): string[] =>
		[...container.querySelectorAll<HTMLElement>("span[data-legend-label]")].map(
			(el) => el.getAttribute("data-legend-label") ?? ""
		)

	it("stacked bars keep the flip: legend top matches stack top", () => {
		const { container } = mountLegend("stack")
		expect(labelOrder(container)).toEqual(["Beta", "Alpha"])
	})

	it("grouped bars list entries in data order, matching the bar layout", () => {
		const { container } = mountLegend("group")
		expect(labelOrder(container)).toEqual(["Alpha", "Beta"])
	})
})

/** "Legend width": a user-fixed box width (px truth) replaces the auto
 *  estimate in every position and flips label overflow from truncating /
 *  row-widening to WRAPPING (via the `vc-legend-fixed-width` hook class the
 *  CSS keys on). Blank / ≤ 0 keeps the historical content sizing. */
describe("Legend — fixed legend width", () => {
	const DATASET_ID = "ds-legend-fixed-width"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "tiers",
			filename: "tiers.csv",
			fields: [
				{ name: "Tier", inferredType: "categorical" },
				{ name: "Region", inferredType: "categorical" },
			],
			rows: [
				{ Tier: "A", Region: "east" },
				{ Tier: "B", Region: "west" },
			],
		})

	const mountLegend = (legend: Partial<LegendConfig>) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			hue: { field: "Tier" },
			shape: { field: "Region" },
		}
		const channelConfigs = {
			...EMPTY_CHANNEL_CONFIGS,
			shape: DEFAULT_SHAPE_CONFIG,
		}
		const legendCfg: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...legend }
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(channelConfigs)
		)
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, channelConfigs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	const outer = (container: HTMLElement): HTMLElement =>
		container.querySelector<HTMLElement>("[data-legend-root]") as HTMLElement
	const inner = (container: HTMLElement): HTMLElement =>
		container.querySelector<HTMLElement>(
			"[data-legend-root] > div"
		) as HTMLElement

	it("auto (null) keeps the content-sized box and truncating labels", () => {
		const { container } = mountLegend({ width: null })
		expect(outer(container).style.width).not.toBe("300px")
		expect(inner(container).classList.contains("vc-legend-fixed-width")).toBe(
			false
		)
	})

	it("a fixed width pins the outer box and switches the inner to the wrap hook", () => {
		const { container } = mountLegend({ width: 300 })
		expect(outer(container).style.width).toBe("300px")
		expect(outer(container).style.maxWidth).toBe("")
		const box = inner(container)
		expect(box.classList.contains("vc-legend-fixed-width")).toBe(true)
		expect(box.classList.contains("block")).toBe(true)
		expect(box.style.width).toBe("100%")
	})

	it("applies in every position, including inside and top", () => {
		for (const position of ["inside", "top", "bottom", "left"] as const) {
			const { container, unmount } = mountLegend({ width: 180, position })
			expect(outer(container).style.width).toBe("180px")
			expect(
				inner(container).classList.contains("vc-legend-fixed-width")
			).toBe(true)
			unmount()
		}
	})

	it("wins over the multi-column viewport cap", () => {
		const { container } = mountLegend({ width: 260, columns: 2 })
		expect(outer(container).style.width).toBe("260px")
		expect(outer(container).style.maxWidth).toBe("")
		// Multi-column normally hugs content (`fit-content`); fixed fills.
		expect(inner(container).style.width).toBe("100%")
	})

	it("≤ 0 reads as auto", () => {
		const { container } = mountLegend({ width: 0 })
		expect(inner(container).classList.contains("vc-legend-fixed-width")).toBe(
			false
		)
	})

	it("horizontal entries carry the shrink + wrap marker classes the CSS keys on", () => {
		const { container } = mountLegend({ width: 200, orientation: "horizontal" })
		const entries = container.querySelectorAll(".vc-legend-hentry")
		const labels = container.querySelectorAll(".vc-legend-label")
		// Two hue entries (Swatch) + two shape entries (ShapeLegend).
		expect(entries.length).toBe(4)
		expect(labels.length).toBe(4)
	})
})

/** Auto legend width is budgeted from MEASURED text (canvas `measureText`
 *  at the rendered font), not the 0.55-em character heuristic alone — wide
 *  faces (Quicksand) clipped the last letter of titles like "Semester". A
 *  LEFT-aligned title is indented to the label column, so its budget also
 *  carries the swatch + gap indent. */
describe("Legend — fixed legend height", () => {
	const DATASET_ID = "ds-legend-fixed-height"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "tiers",
			filename: "tiers.csv",
			fields: [
				{ name: "Tier", inferredType: "categorical" },
				{ name: "Region", inferredType: "categorical" },
			],
			rows: [
				{ Tier: "A", Region: "east" },
				{ Tier: "B", Region: "west" },
			],
		})

	const mountLegend = (legend: Partial<LegendConfig>) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			hue: { field: "Tier" },
			shape: { field: "Region" },
		}
		const channelConfigs = {
			...EMPTY_CHANNEL_CONFIGS,
			shape: DEFAULT_SHAPE_CONFIG,
		}
		const legendCfg: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...legend }
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(channelConfigs)
		)
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, channelConfigs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	const inner = (container: HTMLElement): HTMLElement =>
		container.querySelector<HTMLElement>(
			"[data-legend-root] > div"
		) as HTMLElement

	// happy-dom has no layout, so stand in a linear content model for the
	// solve: the box's content is 100px plus 3 entry-row gaps, rows are 20px.
	const GAP_VAR = "--vc-legend-row-gap"
	const realOffsetHeight = Object.getOwnPropertyDescriptor(
		HTMLElement.prototype,
		"offsetHeight"
	)
	beforeEach(() => {
		Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
			configurable: true,
			get(this: HTMLElement) {
				if (this.classList.contains("vc-legend-fixed-height")) {
					if (this.style.height && this.style.height !== "auto")
						return parseFloat(this.style.height)
					return 100 + 3 * parseFloat(this.style.getPropertyValue(GAP_VAR) || "4")
				}
				if (this.parentElement?.classList.contains("vc-legend-rows")) return 20
				return 0
			},
		})
	})
	afterEach(() => {
		if (realOffsetHeight)
			Object.defineProperty(HTMLElement.prototype, "offsetHeight", realOffsetHeight)
	})

	it("auto (null) leaves the box unpinned and the row gap unset", () => {
		const { container } = mountLegend({ height: null })
		const box = inner(container)
		expect(box.classList.contains("vc-legend-fixed-height")).toBe(false)
		expect(box.style.height).toBe("")
		expect(box.style.getPropertyValue(GAP_VAR)).toBe("")
	})

	it("entry lists carry the row-list marker the CSS keys on", () => {
		const { container } = mountLegend({ height: 120 })
		expect(container.querySelectorAll(".vc-legend-rows").length).toBeGreaterThan(0)
	})

	it("pins the box and solves the row gap so the content fills it", () => {
		// 112px natural (gap 4) → 88px: 3 gaps shed 24px → gap -4.
		const { container } = mountLegend({ height: 88 })
		const box = inner(container)
		expect(box.classList.contains("vc-legend-fixed-height")).toBe(true)
		expect(box.style.height).toBe("88px")
		expect(box.style.getPropertyValue(GAP_VAR)).toBe("-4px")
	})

	it("a taller box spreads the rows out", () => {
		const { container } = mountLegend({ height: 142 })
		expect(inner(container).style.getPropertyValue(GAP_VAR)).toBe("14px")
	})

	it("never pulls rows tighter than 30% of one text line", () => {
		// happy-dom: line-height "normal" → 16px font × 1.2 = 19.2px line.
		const { container } = mountLegend({ height: 20 })
		expect(inner(container).style.getPropertyValue(GAP_VAR)).toBe("-5.76px")
	})
})

describe("Legend — auto width from measured text", () => {
	const DATASET_ID = "ds-legend-measured-width"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "grades",
			filename: "grades.csv",
			fields: [{ name: "Semester", inferredType: "categorical" }],
			rows: [{ Semester: "Fall" }, { Semester: "Spring" }],
		})

	const mountLegend = (legendAlignment?: "left" | "center" | "right") => {
		const store = installInMemoryLocalStorage()
		const encodings = { ...emptyEncodings(), hue: { field: "Semester" } }
		const labels = {
			...DEFAULT_LABELS_CONFIG,
			baseFont: {
				...DEFAULT_LABELS_CONFIG.baseFont,
				titles: {
					...DEFAULT_LABELS_CONFIG.baseFont.titles,
					...(legendAlignment ? { legendAlignment } : {}),
				},
			},
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, EMPTY_CHANNEL_CONFIGS)
			snap.set(currentLabelsAtom, labels)
			snap.set(currentLegendConfigAtom, {
				...DEFAULT_LEGEND_CONFIG,
				position: "right",
			})
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}
	const outerWidth = (container: HTMLElement): number =>
		Number.parseFloat(
			(container.querySelector<HTMLElement>("[data-legend-root]") as HTMLElement)
				.style.width
		)
	const withMeasurer = <T,>(pxPerChar: number, run: () => T): T => {
		measureMock.pxPerChar = pxPerChar
		try {
			return run()
		} finally {
			measureMock.pxPerChar = 0
		}
	}

	it("a wide measured face grows the column past the character heuristic", () => {
		const heuristic = mountLegend("center")
		const w0 = outerWidth(heuristic.container)
		heuristic.unmount()
		// 20 px per glyph is far wider than 0.55 em at any default size.
		const measured = withMeasurer(20, () => mountLegend("center"))
		const w1 = outerWidth(measured.container)
		expect(w0).toBeGreaterThan(0)
		expect(w1).toBeGreaterThan(w0)
		// Title "Semester" (8 glyphs → 160 px) is the widest element; the box
		// is that plus the inner padding + safety pad (32 + 6).
		expect(w1).toBe(160 + 38)
	})

	it("a left-aligned title also reserves the swatch-column indent it is pushed by", () => {
		const centered = withMeasurer(20, () => mountLegend("center"))
		const wCenter = outerWidth(centered.container)
		centered.unmount()
		const left = withMeasurer(20, () => mountLegend("left"))
		const wLeft = outerWidth(left.container)
		// Indent = swatch column (≥ 22 px) + the 8 px row gap.
		expect(wLeft - wCenter).toBeGreaterThanOrEqual(30)
	})
})

describe("Hierarchy-derived Color legend (Top-level group / Nesting depth)", () => {
	const DATASET_ID = "ds-legend-derived-hue"
	// Same fruit tree as the hierarchy renderer suites: id auto-detects to
	// Child, so Watermelon nests inside Melon (three depth levels).
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "fruit",
			filename: "fruit.csv",
			fields: [
				{ name: "Parent", inferredType: "categorical" },
				{ name: "Child", inferredType: "categorical" },
				{ name: "Value", inferredType: "quantitative" },
			],
			rows: [
				{ Parent: "Pome", Child: "Apple", Value: "7" },
				{ Parent: "Pome", Child: "Pear", Value: "7" },
				{ Parent: "Citrus", Child: "Lemon", Value: "8" },
				{ Parent: "Melon", Child: "Watermelon", Value: "" },
				{ Parent: "Watermelon", Child: "Mini", Value: "1" },
				{ Parent: "Watermelon", Child: "Seedless", Value: "6" },
			],
		})

	const mountLegend = (opts: {
		source: "rootGroup" | "depth"
		layout?: "sunburst" | "treemap" | "packed-circles"
		hidden?: LegendConfig["hidden"]
		dropConnection?: boolean
	}) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			...(opts.dropConnection ? {} : { connection: { field: "Parent" } }),
			area: { field: "Value" },
			hue: { field: null, measureSource: opts.source },
		}
		const configs = {
			...EMPTY_CHANNEL_CONFIGS,
			connection: { hierarchyLayout: opts.layout ?? "sunburst" },
		} as typeof EMPTY_CHANNEL_CONFIGS
		const legendCfg: LegendConfig = {
			...DEFAULT_LEGEND_CONFIG,
			hidden: opts.hidden ?? {},
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set("vis-components:currentChannelConfigs", JSON.stringify(configs))
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, configs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	it("sunburst colored by Top-level group shows a 'Top-level group' Color section listing the root groups", () => {
		const { container } = mountLegend({ source: "rootGroup" })
		expect(container.textContent).toContain("Top-level group")
		for (const g of ["Pome", "Citrus", "Melon"])
			expect(container.textContent).toContain(g)
		// Nested / leaf names are not groups.
		expect(container.textContent).not.toContain("Watermelon")
		expect(container.textContent).not.toContain("Apple")
	})

	it("colored by Nesting depth lists one entry per level", () => {
		const { container } = mountLegend({ source: "depth", layout: "treemap" })
		expect(container.textContent).toContain("Nesting depth")
		const labels = Array.from(container.querySelectorAll("span")).map(
			(el) => el.textContent?.trim()
		)
		for (const lvl of ["1", "2", "3"]) expect(labels).toContain(lvl)
	})

	it("honors the 'Legends shown' Color toggle", () => {
		const { container } = mountLegend({
			source: "rootGroup",
			hidden: { hue: true },
		})
		expect(container.textContent ?? "").not.toContain("Top-level group")
	})

	it("renders nothing for the derived source without a mapped connection (no tree to derive from)", () => {
		const { container } = mountLegend({
			source: "rootGroup",
			dropConnection: true,
		})
		expect(container.textContent ?? "").not.toContain("Top-level group")
	})
})

/** Filled radar: legend swatches stand for the series POLYGON, so they
 *  mirror the Pattern menu's separate "Polygon fill" picks — not the point
 *  fill — and drop the line-dash overlay (radar polygons don't dash). */
describe("Legend — filled-radar polygon pattern swatches", () => {
	const patternIds = (container: HTMLElement) =>
		[...container.querySelectorAll("pattern")].map((p) => p.getAttribute("id") ?? "")

	it("CombinedGroupLegend (hue + pattern): tiles follow polygonOverrides, opt-in per category, no dash line", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue", "pattern"]}
				type="categorical"
				values={["north", "south"]}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					pattern: {
						...DEFAULT_PATTERN_CONFIG,
						// Point-fill pick for south must NOT show on the polygon swatch.
						overrides: { south: 0 },
						polygonOverrides: { north: 3 },
					},
				}}
				reverseCategorical={false}
				connectionMapped
				polygonPatternFill
			/>
		)
		const ids = patternIds(container)
		expect(ids.length).toBe(1)
		expect(ids[0]).toContain("vc-pat-3-")
		expect(container.querySelectorAll("line").length).toBe(0)
	})

	it("CombinedGroupLegend (hue + pattern) without the flag keeps the line-chart dash overlay", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue", "pattern"]}
				type="categorical"
				values={["north", "south"]}
				configs={EMPTY_CHANNEL_CONFIGS}
				reverseCategorical={false}
				connectionMapped
			/>
		)
		expect(container.querySelectorAll("line").length).toBe(2)
	})

	it("CombinedGroupLegend (hue only): the default polygon pattern tiles every hue swatch", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={["north", "south"]}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					// The POINT default pattern is irrelevant to the polygon swatch.
					defaultPattern: 0,
					pattern: { ...DEFAULT_PATTERN_CONFIG, defaultPolygonPattern: 2 },
				}}
				reverseCategorical={false}
				connectionMapped
				polygonPatternFill
			/>
		)
		const ids = patternIds(container)
		expect(ids.length).toBe(2)
		for (const id of ids) expect(id).toContain("vc-pat-2-")
	})

	it("CombinedGroupLegend (hue only) without a polygon pick stays plain", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue"]}
				type="categorical"
				values={["north", "south"]}
				configs={{ ...EMPTY_CHANNEL_CONFIGS, defaultPattern: 0 }}
				reverseCategorical={false}
				connectionMapped
				polygonPatternFill
			/>
		)
		expect(patternIds(container).length).toBe(0)
	})

	it("PatternLegend: tiles follow polygonOverrides (opt-in) under the flag", () => {
		const configs = {
			...EMPTY_CHANNEL_CONFIGS,
			pattern: {
				...DEFAULT_PATTERN_CONFIG,
				overrides: { south: 0 },
				polygonOverrides: { north: 4 },
			},
		}
		const { container } = render(
			<PatternLegend
				type="categorical"
				values={["north", "south"]}
				configs={configs}
				reverseCategorical={false}
				polygonPatternFill
			/>
		)
		const ids = patternIds(container)
		expect(ids.length).toBe(1)
		expect(ids[0]).toContain("vc-pat-4-")
	})
})

/** "Legend text" (Legend panel): a per-visual font + alignment for the
 *  labels beside each swatch. Sparse — unset fields follow the theme's
 *  legend-text defaults, so the un-customized legend must look exactly as
 *  it always has. */
describe("Legend — Legend text", () => {
	const DATASET_ID = "ds-legend-text"

	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "tiers",
			filename: "tiers.csv",
			fields: [{ name: "Tier", inferredType: "categorical" }],
			rows: [{ Tier: "A" }, { Tier: "Bbbbbbbbbb" }],
		})

	const mountLegend = (legend: Partial<LegendConfig> = {}) => {
		const store = installInMemoryLocalStorage()
		const encodings = { ...emptyEncodings(), hue: { field: "Tier" } }
		const legendCfg: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...legend }
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, EMPTY_CHANNEL_CONFIGS)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	/** The section's entry block — the div the section applies the text font
	 *  and alignment to, right after the (here absent) title. */
	const entries = (container: HTMLElement): HTMLElement =>
		container.querySelector<HTMLElement>(
			"[data-legend-root] .vc-legend-entries"
		) as HTMLElement

	it("leaves the entry block unaligned by default", () => {
		const { container } = mountLegend()
		const block = entries(container)
		expect(block.style.textAlign).toBe("")
		expect(block.className).not.toContain("vc-legend-text-align")
	})

	it("an alignment sets text-align and the label-grow class", () => {
		const { container } = mountLegend({ textAlign: "right" })
		const block = entries(container)
		expect(block.style.textAlign).toBe("right")
		expect(block.className).toContain("vc-legend-text-align")
	})

	it("the textFont override drives entry size / weight / style", () => {
		const { container } = mountLegend({
			textFont: { size: 18, weight: 700, italic: true, underline: true },
		})
		const block = entries(container)
		// Configured in points, rendered in px.
		expect(block.style.fontSize).toBe(`${ptToPx(18)}px`)
		expect(block.style.fontWeight).toBe("700")
		expect(block.style.fontStyle).toBe("italic")
		expect(block.style.textDecoration).toBe("underline")
	})

	it("family and color land on the legend body, which the entries inherit", () => {
		const { container } = mountLegend({
			textFont: { family: "Georgia, 'Times New Roman', serif", color: "#ff0000" },
		})
		const body = container.querySelector<HTMLElement>(
			"[data-legend-root] > div"
		) as HTMLElement
		expect(body.style.fontFamily).toContain("Georgia")
		expect(d3Rgb(body.style.color).formatHex()).toBe("#ff0000")
	})
})

describe("Legend — rug + density curve colored by the Color field", () => {
	// Full-Legend mount: the slot sections and the pass that folds them into
	// a same-field legend live in the planner, so this needs the dataset /
	// encodings scaffolding (same shape as the hexbin block above).
	const DATASET_ID = "ds-density-slots-legend-test"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "groups",
			filename: "groups.csv",
			fields: [
				{ name: "group", inferredType: "categorical" },
				{ name: "value", inferredType: "quantitative" },
			],
			rows: [
				{ group: "A", value: "1" },
				{ group: "B", value: "5" },
				{ group: "C", value: "9" },
			],
		})
	const byGroup = { field: "group", singleColor: "#000000" }

	const mountLegend = (opts: { colorByGroup: boolean }) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			x: { field: "value" },
			...(opts.colorByGroup ? { hue: { field: "group" } } : {}),
		}
		// A filled density curve with a rug, every part colored by `group`.
		const channelConfigs = {
			...EMPTY_CHANNEL_CONFIGS,
			x: {
				...DEFAULT_AXIS_CONFIG,
				histogram: { ...DEFAULT_HISTOGRAM_CONFIG, showRug: true, densityFill: true },
				distributionOverlay: {
					...DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
					showDensityCurve: true,
				},
			},
			colorSlots: {
				rug: byGroup,
				densityCurveFill: byGroup,
				densityCurveStroke: byGroup,
			},
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(channelConfigs)
		)
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, channelConfigs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}
	const sectionTitles = (container: HTMLElement) =>
		[...container.querySelectorAll("div.font-medium")].map((el) => el.textContent)

	it("draws ONE legend titled by the field — not a Rug and a Density curve legend beside it", () => {
		const { container } = mountLegend({ colorByGroup: true })
		expect(sectionTitles(container)).toEqual(["group"])
		expect(container.textContent).not.toContain("Rug")
		expect(container.textContent).not.toContain("Density curve")
	})

	it("without a Color mapping the two slot legends still read as one, titled by the field", () => {
		const { container } = mountLegend({ colorByGroup: false })
		expect(sectionTitles(container)).toEqual(["group"])
		// Every category is listed exactly once — one swatch row each.
		expect(container.querySelectorAll(".vc-swatch-cell")).toHaveLength(3)
	})
})

describe("swatch boxes fit pointed glyphs — big star tips were cut off", () => {
	// Every swatch SVG has a centered viewBox, so half its width is how far
	// ink can reach before the box clips it. The bug: the box was sized for
	// a circle of the swatch radius, while d3 sizes symbols by area — a
	// star's tips sit ~1.67× the radius out, and at large sizes the 3px pad
	// no longer absorbed that.
	const halfSide = (svg: Element | null | undefined): number =>
		Number(svg?.getAttribute("width") ?? 0) / 2

	it("ShapeLegend: a big star's box holds its tips, and every row shares that box", () => {
		const { container } = render(
			<ShapeLegend
				type="categorical"
				values={["a", "b"]}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					// "b" pinned to the star (palette index 5); "a" stays a circle.
					shape: { ...DEFAULT_SHAPE_CONFIG, overrides: { b: 5 } },
				}}
				legendFillColor={null}
				legendStrokeColor={null}
				swatchSize={20}
			/>
		)
		const svgs = [...container.querySelectorAll("svg")]
		expect(svgs).toHaveLength(2)
		// Tips at symbolExtent(5, 20) ≈ 33.5px, plus the 1px stroke's outer half.
		for (const svg of svgs) {
			expect(halfSide(svg)).toBeGreaterThanOrEqual(symbolExtent(5, 20) + 0.5)
		}
		// One shared box, so the circle row's label lines up with the star's.
		expect(new Set(svgs.map((s) => s.getAttribute("width"))).size).toBe(1)
	})

	it("hue legend: a star swatch shape at a large size grows its box; a circle keeps (r + 3) * 2", () => {
		const renderShape = (swatchShape: number) =>
			render(
				<CombinedGroupLegend
					channels={["hue"]}
					type="categorical"
					values={["A", "B"]}
					configs={EMPTY_CHANNEL_CONFIGS}
					reverseCategorical={false}
					swatchShape={swatchShape}
					swatchSize={20}
				/>
			)
		const star = renderShape(5).container.querySelector("svg")
		expect(halfSide(star)).toBeGreaterThanOrEqual(symbolExtent(5, 20))
		const circle = renderShape(0).container.querySelector("svg")
		expect(circle?.getAttribute("width")).toBe("46")
	})

	it("combined Color · Shape legend: rows whose glyphs differ share one swatch column", () => {
		const { container } = render(
			<CombinedGroupLegend
				channels={["hue", "shape"]}
				type="categorical"
				values={["a", "b"]}
				configs={{
					...EMPTY_CHANNEL_CONFIGS,
					shape: { ...DEFAULT_SHAPE_CONFIG, overrides: { b: 5 } },
				}}
				reverseCategorical={false}
				shapeSwatchSize={20}
			/>
		)
		const svgs = [...container.querySelectorAll("svg")]
		expect(svgs).toHaveLength(2)
		const widths = svgs.map((s) => Number(s.getAttribute("width")))
		// Each swatch's own box fits its glyph (the star's is the wider one) …
		expect(Math.max(...widths)).toBeGreaterThan(Math.min(...widths))
		expect(Math.max(...widths) / 2).toBeGreaterThanOrEqual(symbolExtent(5, 20))
		// … and the stacked list reserves a column as wide as the widest so the
		// labels align.
		const cells = [...container.querySelectorAll(".vc-swatch-cell")] as HTMLElement[]
		expect(cells).toHaveLength(2)
		for (const cell of cells) {
			expect(cell.style.minWidth).toBe(`${Math.max(...widths)}px`)
		}
	})
})
