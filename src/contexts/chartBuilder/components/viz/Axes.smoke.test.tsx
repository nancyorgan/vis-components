import { render } from "@testing-library/react"
import { scaleBand, scaleLinear, scaleTime } from "d3-scale"
import { describe, expect, it } from "vitest"

import { Axis } from "./Axes"
import { FacetPanelRowContext } from "./plotCanvas/FacetPanelContext"

/** Axes component is the closest renderer to the user-visible axis title /
 *  tick stride / horizontal-y-rotation features. We mount it with seeded
 *  scales and read back the `<text>` and `<line>` elements to verify the
 *  positioning math the user actually sees. */

const wrapInSvg = (children: React.ReactNode) => (
	// happy-dom honors namespaced SVG elements; wrapping in <svg> isn't
	// strictly required for `<text>` rendering but matches production.
	<svg width={400} height={300}>
		{children}
	</svg>
)

const inner = { x0: 80, y0: 20, x1: 380, y1: 280 }

describe("Axis y-axis title positioning", () => {
	const yScale = scaleLinear().domain([0, 100]).range([280, 20])

	it("renders rotated -90° y-axis title by default (center alignment)", () => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Count"
					fieldType="quantitative"
				/>
			)
		)
		// Find the title text — the only <text> with our label content.
		const titles = [...container.querySelectorAll("text")].filter(
			(t) => t.textContent === "Count"
		)
		expect(titles).toHaveLength(1)
		const transform = titles[0]?.getAttribute("transform") ?? ""
		// Rotated -90° around the center of the y-axis range.
		expect(transform).toContain("rotate(-90)")
		// Y position of the title should be roughly the midpoint of the
		// inner range (20..280 → 150).
		expect(transform).toMatch(/translate\([^,]+,\s*150\)/)
	})

	it("renders horizontal y-axis title when yTitleHorizontal is true", () => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Count"
					fieldType="quantitative"
					yTitleHorizontal
				/>
			)
		)
		const titles = [...container.querySelectorAll("text")].filter(
			(t) => t.textContent === "Count"
		)
		expect(titles).toHaveLength(1)
		const transform = titles[0]?.getAttribute("transform")
		// Horizontal title doesn't get a rotate transform.
		expect(transform ?? "").not.toContain("rotate")
		// Upright, the align buttons align the title's wrapped LINES, so the
		// anchor follows the alignment (default "center" → "middle") and the
		// x compensates to keep the block's box fixed against the tick labels.
		expect(titles[0]?.getAttribute("text-anchor")).toBe("middle")
		// It centers on the y-axis range (20..280 → 150) regardless of
		// alignment; the vertical baseline does the centering, not `y`.
		expect(titles[0]?.getAttribute("y")).toBe("150")
		expect(titles[0]?.getAttribute("dominant-baseline")).toBe("middle")
	})

	it("upright y-axis title keeps its box fixed while alignment moves the anchor", () => {
		const anchorFor = (titleAlignment: "left" | "center" | "right") => {
			const { container } = render(
				wrapInSvg(
					<Axis
						scale={yScale}
						orientation="y"
						inner={inner}
						label="Negotiated rates"
						fieldType="quantitative"
						yTitleHorizontal
						titleAlignment={titleAlignment}
					/>
				)
			)
			const t = [...container.querySelectorAll("text")].find(
				(el) => el.textContent === "Negotiated rates"
			)!
			return {
				anchor: t.getAttribute("text-anchor"),
				x: Number(t.getAttribute("x")),
				y: t.getAttribute("y"),
			}
		}
		const left = anchorFor("left")
		const center = anchorFor("center")
		const right = anchorFor("right")
		expect([left.anchor, center.anchor, right.anchor]).toEqual([
			"start",
			"middle",
			"end",
		])
		// Right edge of the block is the same in all three (that's where the
		// reserved band ends); left/center pull the anchor back by the whole
		// / half block width, so the ink occupies the identical box.
		const blockWidth = right.x - left.x
		expect(blockWidth).toBeGreaterThan(0)
		expect(center.x).toBeCloseTo(right.x - blockWidth / 2, 6)
		// Alignment never moves the title along the axis.
		expect(left.y).toBe(center.y)
		expect(right.y).toBe(center.y)
	})

	it("right-aligns y-axis title via the titleAlignment prop", () => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Count"
					fieldType="quantitative"
					titleAlignment="right"
				/>
			)
		)
		const title = [...container.querySelectorAll("text")].find(
			(t) => t.textContent === "Count"
		)
		const transform = title?.getAttribute("transform") ?? ""
		// Rotated -90° + translated to the TOP of the y-axis range. With
		// alignment="right", the title's "right end" anchors at inner.y0
		// (top of the SVG y range), since the rotated text reads
		// bottom-to-top.
		expect(transform).toContain("rotate(-90)")
		expect(transform).toMatch(/translate\([^,]+,\s*20\)/)
		expect(title?.getAttribute("text-anchor")).toBe("end")
	})

	it("suppresses the axis title when showTitle=false (faceted shared-title path)", () => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Count"
					fieldType="quantitative"
					showTitle={false}
				/>
			)
		)
		const titles = [...container.querySelectorAll("text")].filter(
			(t) => t.textContent === "Count"
		)
		expect(titles).toHaveLength(0)
	})
})

describe("Axis gridlines respect grid.count", () => {
	// Quantitative scale 0..100 → 0..400px so d3's `ticks(N)` produces a
	// predictable count. The test verifies the user-supplied `grid.count`
	// actually drives the rendered gridline `<line>` elements — this was
	// reported as a regression where the count input toggled but the
	// visual didn't change.
	const yScale = scaleLinear().domain([0, 100]).range([400, 0])

	const baseAxisConfig = {
		tickCount: 5,
		customFormat: "",
		tickLabelAngle: null,
		jitterAmount: 0,
		tickmarks: { color: "#000", thickness: 1, length: 5 },
		spine: { color: "#000", thickness: 1 },
		distributionOverlay: {
			showDensityViolin: false,
			showBoxPlot: false,
			showPoints: true,
			color: "#000",
			fillColor: "#000",
			colorOverrides: {},
			fillColorOverrides: {},
		},
		categoricalTickStride: 1,
	}

	const countGridlines = (gridlines: {
		enabled: boolean
		color: string
		thickness: number
		count: number | null
	}): number => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Y"
					fieldType="quantitative"
					config={{ ...baseAxisConfig, gridlines }}
				/>
			)
		)
		// Gridlines emit `<line>` with `key="grid-{i}"`. Counting all `<line>`s
		// would also count the spine + tick marks; we filter to the ones whose
		// stroke matches the gridline color (which differs from the spine).
		return [...container.querySelectorAll("line")].filter(
			(l) => l.getAttribute("stroke") === "#abcdef"
		).length
	}

	it("renders d3-approximate count of gridlines for grid.count=5", () => {
		const n = countGridlines({
			enabled: true,
			color: "#abcdef",
			thickness: 1,
			count: 5,
		})
		// d3's `ticks(5)` over [0,100] yields exactly 6 ticks (0, 20, 40,
		// 60, 80, 100) — d3 prefers "nice" round increments. The test
		// pins this so a regression that ignores `grid.count` (e.g.
		// always passes the tick count instead) shows up loudly.
		expect(n).toBe(6)
	})

	it("renders fewer gridlines when grid.count is reduced", () => {
		const ten = countGridlines({
			enabled: true,
			color: "#abcdef",
			thickness: 1,
			count: 10,
		})
		const three = countGridlines({
			enabled: true,
			color: "#abcdef",
			thickness: 1,
			count: 3,
		})
		// Lower count should produce fewer gridlines. d3 picks "nice"
		// round numbers so the exact ratio isn't fixed, but the
		// monotonicity is — `count: 3` cannot exceed `count: 10`.
		expect(three).toBeLessThan(ten)
	})

	it("falls back to tickCount when grid.count is null (Match tick count behavior)", () => {
		// Match-tick-count toggle in the UI sets `grid.count: null`.
		// The renderer should then use `tickCount` — visible by varying
		// tickCount and seeing the gridline count change.
		const tickCount3 = (() => {
			const { container } = render(
				wrapInSvg(
					<Axis
						scale={yScale}
						orientation="y"
						inner={inner}
						label="Y"
						fieldType="quantitative"
						config={{
							...baseAxisConfig,
							tickCount: 3,
							gridlines: {
								enabled: true,
								color: "#abcdef",
								thickness: 1,
								count: null,
							},
						}}
					/>
				)
			)
			return [...container.querySelectorAll("line")].filter(
				(l) => l.getAttribute("stroke") === "#abcdef"
			).length
		})()
		const tickCount10 = (() => {
			const { container } = render(
				wrapInSvg(
					<Axis
						scale={yScale}
						orientation="y"
						inner={inner}
						label="Y"
						fieldType="quantitative"
						config={{
							...baseAxisConfig,
							tickCount: 10,
							gridlines: {
								enabled: true,
								color: "#abcdef",
								thickness: 1,
								count: null,
							},
						}}
					/>
				)
			)
			return [...container.querySelectorAll("line")].filter(
				(l) => l.getAttribute("stroke") === "#abcdef"
			).length
		})()
		// With null count, the gridline count tracks tickCount via
		// d3's `ticks()`. tickCount=3 should produce strictly fewer
		// gridlines than tickCount=10.
		expect(tickCount3).toBeLessThan(tickCount10)
	})
})

describe("Axis categorical gridlines respect tick stride and grid.count", () => {
	// User reported: "gridlines count isn't changeable on an ordinal axis
	// — I can toggle the count box but the number of gridlines doesn't
	// change. Match Tick count box also doesn't do anything." The
	// categorical-gridline branch used to emit one line per category
	// regardless of stride/count. These tests pin the new behavior:
	// `null` count → match tick stride, numeric count → evenly spaced.
	const cats = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]
	const xBand = scaleBand<string>().domain(cats).range([0, 300]).padding(0)

	const countGridlines = (cfg: {
		count: number | null
		categoricalTickStride: number
	}): number => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={xBand}
					orientation="x"
					inner={inner}
					label=""
					fieldType="categorical"
					config={{
						tickCount: 5,
						customFormat: "",
						tickLabelAngle: null,
						jitterAmount: 0,
						gridlines: {
							enabled: true,
							color: "#abcdef",
							thickness: 1,
							count: cfg.count,
						},
						tickmarks: { color: "#000", thickness: 1, length: 5 },
						spine: { color: "#000", thickness: 1 },
						distributionOverlay: {
							showDensityViolin: false,
							showBoxPlot: false,
							showPoints: true,
							color: "#000",
							fillColor: "#000",
							colorOverrides: {},
							fillColorOverrides: {},
						},
						categoricalTickStride: cfg.categoricalTickStride,
					}}
				/>
			)
		)
		return [...container.querySelectorAll("line")].filter(
			(l) => l.getAttribute("stroke") === "#abcdef"
		).length
	}

	it("Match-tick-count (null) follows the categorical stride: stride=1 → all 10, stride=5 → 3", () => {
		// stride=1: every category gets a gridline → 10.
		expect(countGridlines({ count: null, categoricalTickStride: 1 })).toBe(10)
		// stride=5 over 10 cats: walks 0, 5 → A, F. Last (J) anchored on
		// top → 3 gridlines (A, F, J).
		expect(countGridlines({ count: null, categoricalTickStride: 5 })).toBe(3)
	})

	it("Numeric count overrides stride and produces evenly-spaced gridlines", () => {
		// count=3: 3 evenly-spaced gridlines across 10 categories →
		// indices 0, 4 or 5, 9 (depending on rounding).
		expect(countGridlines({ count: 3, categoricalTickStride: 1 })).toBe(3)
		// count=5 should produce 5 gridlines.
		expect(countGridlines({ count: 5, categoricalTickStride: 1 })).toBe(5)
	})

	it("count=0 suppresses categorical gridlines entirely", () => {
		expect(countGridlines({ count: 0, categoricalTickStride: 1 })).toBe(0)
	})
})

describe("Axis drops gridlines under the opposing spine", () => {
	// User reported: "when the axis spine is in the same place as a gridline,
	// it looks blurry" — a y-axis gridline at the domain min (pos =
	// inner.y1) lies exactly under the x-axis spine, and the translucent
	// gridline antialiases against the spine edge. The gridline is dropped
	// so the spine paints alone there.
	const yScale = scaleLinear()
		.domain([0, 100])
		.range([inner.y1, inner.y0])

	const gridlinePositions = (
		opposingAxis?: React.ComponentProps<typeof Axis>["opposingAxis"]
	): number[] => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Y"
					fieldType="quantitative"
					config={{
						tickCount: 5,
						customFormat: "",
						tickLabelAngle: null,
						jitterAmount: 0,
						gridlines: {
							enabled: true,
							color: "#abcdef",
							thickness: 1,
							count: 5,
						},
						tickmarks: { color: "#000", thickness: 1, length: 5 },
						spine: { color: "#000", thickness: 1 },
						distributionOverlay: {
							showDensityViolin: false,
							showBoxPlot: false,
							showPoints: true,
							color: "#000",
							fillColor: "#000",
							colorOverrides: {},
							fillColorOverrides: {},
						},
						categoricalTickStride: 1,
					}}
					opposingAxis={opposingAxis}
				/>
			)
		)
		return [...container.querySelectorAll("line")]
			.filter((l) => l.getAttribute("stroke") === "#abcdef")
			.map((l) => Number(l.getAttribute("y1")))
	}

	it("keeps the bottom gridline when no opposing axis renders", () => {
		expect(gridlinePositions(undefined)).toContain(inner.y1)
	})

	it("drops the gridline coinciding with a visible opposing spine", () => {
		const positions = gridlinePositions({
			config: { spine: { color: "#000", thickness: 1 } },
		})
		expect(positions).not.toContain(inner.y1)
		// Only the coinciding line is dropped — the rest of the grid stays.
		expect(positions.length).toBeGreaterThan(0)
	})

	it("defaults apply when the opposing axis has no config (spine visible)", () => {
		expect(gridlinePositions({ config: undefined })).not.toContain(inner.y1)
	})

	it("keeps the gridline when the opposing spine is hidden (thickness 0)", () => {
		const positions = gridlinePositions({
			config: { spine: { color: "#000", thickness: 0 } },
		})
		expect(positions).toContain(inner.y1)
	})

	it("tracks a moved opposing spine (Set spine at 0): drops the gridline at the zero crossing, keeps the edge one", () => {
		// yScale value 40 → pixel 176 (280 - 0.4·260) — an automatic gridline
		// position for count 5. With the opposing x spine moved there, THAT
		// gridline is the one the spine replaces; the plot-floor gridline no
		// longer sits under a spine and must stay.
		const positions = gridlinePositions({
			config: { spine: { color: "#000", thickness: 1 } },
			spinePosition: 176,
		})
		expect(positions).not.toContain(176)
		expect(positions).toContain(inner.y1)
	})
})

describe("Axis spine at a zero crossing (spinePosition)", () => {
	// "Set spine at 0": with negative values on the opposing axis, the coord
	// system passes `spinePosition` so the spine crosses the opposing scale
	// at 0 instead of hugging the plot edge. Only the spine line moves —
	// ticks and labels stay anchored at the edge.
	const xScale = scaleLinear().domain([0, 100]).range([inner.x0, inner.x1])

	const renderSpine = (spinePosition?: number) => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={xScale}
					orientation="x"
					inner={inner}
					label=""
					fieldType="quantitative"
					config={{
						tickCount: 5,
						customFormat: "",
						tickLabelAngle: null,
						jitterAmount: 0,
						gridlines: {
							enabled: false,
							color: "#abcdef",
							thickness: 1,
							count: null,
						},
						tickmarks: { color: "#000", thickness: 1, length: 5 },
						spine: { color: "#123456", thickness: 2 },
						distributionOverlay: {
							showDensityViolin: false,
							showBoxPlot: false,
							showPoints: true,
							color: "#000",
							fillColor: "#000",
							colorOverrides: {},
							fillColorOverrides: {},
						},
						categoricalTickStride: 1,
					}}
					spinePosition={spinePosition}
				/>
			)
		)
		const spines = [...container.querySelectorAll("line")].filter(
			(l) => l.getAttribute("stroke") === "#123456"
		)
		expect(spines).toHaveLength(1)
		const ticks = [...container.querySelectorAll("line")].filter(
			(l) => l.getAttribute("stroke") === "#000"
		)
		return { spine: spines[0]!, ticks }
	}

	it("draws the x spine at the plot floor by default", () => {
		const { spine } = renderSpine(undefined)
		expect(Number(spine.getAttribute("y1"))).toBe(inner.y1)
		expect(Number(spine.getAttribute("y2"))).toBe(inner.y1)
	})

	it("draws the x spine at the given crossing, spanning the full x extent", () => {
		const { spine, ticks } = renderSpine(150)
		expect(Number(spine.getAttribute("y1"))).toBe(150)
		expect(Number(spine.getAttribute("y2"))).toBe(150)
		expect(Number(spine.getAttribute("x1"))).toBe(inner.x0)
		expect(Number(spine.getAttribute("x2"))).toBe(inner.x1)
		// Ticks stay at the plot edge — and lose the spine-thickness inset,
		// since there's no spine stroke at the edge to clear anymore.
		expect(ticks.length).toBeGreaterThan(0)
		for (const t of ticks) {
			expect(Number(t.getAttribute("y1"))).toBe(inner.y1)
		}
	})
})

describe("Axis categorical tick stride", () => {
	const cats = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]
	const xBand = scaleBand<string>().domain(cats).range([0, 300]).padding(0)

	const tickLabelsAt = (stride: number): string[] => {
		const { container: c } = render(
			wrapInSvg(
				<Axis
					scale={xBand}
					orientation="x"
					inner={inner}
					label=""
					fieldType="categorical"
					config={{
						tickCount: 5,
						customFormat: "",
						tickLabelAngle: null,
						jitterAmount: 0,
						gridlines: {
							enabled: true,
							color: "#000",
							thickness: 1,
							count: null,
						},
						tickmarks: { color: "#000", thickness: 1, length: 5 },
						spine: { color: "#000", thickness: 1 },
						distributionOverlay: {
							showDensityViolin: false,
							showBoxPlot: false,
							showPoints: true,
							color: "#000",
							fillColor: "#000",
							colorOverrides: {},
							fillColorOverrides: {},
						},
						categoricalTickStride: stride,
					}}
				/>
			)
		)
		// Each tick renders a <g> wrapping a tick line + label <text>; the
		// label is the only `<text>` with non-empty content.
		return [...c.querySelectorAll("text")]
			.map((t) => t.textContent)
			.filter((s): s is string => !!s && s.length === 1)
	}

	it("shows every category when stride is 1 (default)", () => {
		const labels = tickLabelsAt(1)
		// All 10 labels A..J render
		expect(labels.length).toBeGreaterThanOrEqual(10)
		expect(labels).toContain("A")
		expect(labels).toContain("J")
	})

	it("shows every Nth category when stride > 1, with first AND last anchored", () => {
		// stride=4 across 10 cats: walking by 4 visits 0, 4, 8 → A, E, I.
		// Index 9 (J) is NOT naturally landed on, so the last-index anchor
		// is what makes "J" appear. Use stride=4 specifically so the test
		// catches a regression where the anchor is removed (stride=3
		// happens to hit index 9 naturally on a 10-cat domain).
		const labels = tickLabelsAt(4)
		expect(labels).toContain("A") // first
		expect(labels).toContain("E") // index 4
		expect(labels).toContain("I") // index 8
		expect(labels).toContain("J") // last anchor — only appears via the explicit add
		// In-between strides should be absent.
		expect(labels).not.toContain("B")
		expect(labels).not.toContain("D")
		expect(labels).not.toContain("F")
	})
})

describe("Axis wrapTickLabels (Wrap text toggle)", () => {
	const cats = ["Cardiothoracic Surgery", "Internal Medicine", "Neurology"]
	// 3 bands over 300px → 100px slots; the long names don't fit one line.
	const xBand = scaleBand<string>().domain(cats).range([80, 380]).padding(0)

	const axisConfig = (extra: Record<string, unknown> = {}) => ({
		tickCount: 5,
		customFormat: "",
		tickLabelAngle: null,
		jitterAmount: 0,
		// Pin the tick font to 10px (config sizes are pt; 7.5pt → 10px) so the
		// wrap-budget geometry the assertions below encode stays put.
		tickLabelFont: { size: 7.5 },
		gridlines: { enabled: false, color: "#000", thickness: 1, count: null },
		tickmarks: { color: "#000", thickness: 1, length: 5 },
		spine: { color: "#000", thickness: 1 },
		distributionOverlay: {
			showDensityViolin: false,
			showBoxPlot: false,
			showPoints: true,
			color: "#000",
			fillColor: "#000",
			colorOverrides: {},
			fillColorOverrides: {},
		},
		categoricalTickStride: 1,
		...extra,
	})

	const renderX = (extra: Record<string, unknown> = {}) =>
		render(
			wrapInSvg(
				<Axis
					scale={xBand}
					orientation="x"
					inner={inner}
					label=""
					fieldType="categorical"
					config={axisConfig(extra)}
				/>
			)
		).container

	it("renders wrapped labels as stacked tspans and suppresses auto-rotation", () => {
		const c = renderX({ wrapTickLabels: true })
		const label = [...c.querySelectorAll("text")].find((t) =>
			t.textContent?.includes("Cardiothoracic")
		)
		expect(label).toBeDefined()
		// "Cardiothoracic Surgery" in a ~90px budget at 10px font wraps to
		// two tspan lines.
		expect(label?.querySelectorAll("tspan").length).toBe(2)
		// Wrapping replaces the categorical auto-rotate — no rotate transform.
		expect(label?.getAttribute("transform") ?? "").not.toContain("rotate")
	})

	it("wraps to the Characters target when wrapTickLabelChars is set", () => {
		// 9 chars → "Internal" / "Medicine" even though "Internal Medicine"
		// would fit the ~90px slot on one line.
		const c = renderX({ wrapTickLabels: true, wrapTickLabelChars: 9 })
		const label = [...c.querySelectorAll("text")].find((t) =>
			t.textContent?.includes("Internal")
		)
		const lines = [...(label?.querySelectorAll("tspan") ?? [])].map(
			(t) => t.textContent
		)
		expect(lines).toEqual(["Internal", "Medicine"])
	})

	it("auto-rotates the same labels when wrapping is off (baseline)", () => {
		const c = renderX()
		const label = [...c.querySelectorAll("text")].find((t) =>
			t.textContent?.includes("Cardiothoracic")
		)
		expect(label?.getAttribute("transform") ?? "").toContain("rotate(-45")
	})

	it("keeps an explicit tickLabelAngle while wrapping", () => {
		const c = renderX({ wrapTickLabels: true, tickLabelAngle: -30 })
		const label = [...c.querySelectorAll("text")].find((t) =>
			t.textContent?.includes("Cardiothoracic")
		)
		expect(label?.getAttribute("transform") ?? "").toContain("rotate(-30")
	})

	it("aligns wrapped lines left when wrapTickLabelAlign='left'", () => {
		const c = renderX({ wrapTickLabels: true, wrapTickLabelAlign: "left" })
		const label = [...c.querySelectorAll("text")].find((t) =>
			t.textContent?.includes("Cardiothoracic")
		)
		const tspans = [...(label?.querySelectorAll("tspan") ?? [])]
		expect(tspans.length).toBe(2)
		// Every line anchors "start" at the block's LEFT edge — left of the
		// tick center (x < 0 in the tick's local coords), so the block stays
		// centered under the tick while the lines align left within it.
		for (const ts of tspans) {
			expect(ts.getAttribute("text-anchor")).toBe("start")
		}
		const xs = new Set(tspans.map((ts) => ts.getAttribute("x")))
		expect(xs.size).toBe(1)
		expect(Number([...xs][0])).toBeLessThan(0)
	})

	it("aligns single-line and wrapped labels to the SAME slot edge", () => {
		// Regression (Sept 2026): "Neurology" fits one line while its
		// neighbors wrap; single-line labels used to anchor AT the tick
		// (columnWidth 0) while wrapped blocks aligned within their own
		// estimated width — mixed lengths rendered with mixed-looking
		// alignment. Both must now align within the shared 90px per-tick
		// slot (300px / 3 ticks × 0.9), i.e. ±45px around the tick.
		const edgeFor = (align: "left" | "right") => {
			const c = renderX({ wrapTickLabels: true, wrapTickLabelAlign: align })
			const tspanXs = (name: string) => {
				const label = [...c.querySelectorAll("text")].find((t) =>
					t.textContent?.includes(name)
				)
				return [...(label?.querySelectorAll("tspan") ?? [])].map((ts) => ({
					x: Number(ts.getAttribute("x")),
					anchor: ts.getAttribute("text-anchor"),
				}))
			}
			return { single: tspanXs("Neurology"), wrapped: tspanXs("Cardiothoracic") }
		}

		const left = edgeFor("left")
		expect(left.single.length).toBe(1)
		expect(left.wrapped.length).toBe(2)
		for (const ts of [...left.single, ...left.wrapped]) {
			expect(ts.anchor).toBe("start")
			expect(ts.x).toBeCloseTo(-45)
		}

		const right = edgeFor("right")
		for (const ts of [...right.single, ...right.wrapped]) {
			expect(ts.anchor).toBe("end")
			expect(ts.x).toBeCloseTo(45)
		}
	})

	it("natural (center) alignment renders without per-line anchors", () => {
		const c = renderX({ wrapTickLabels: true, wrapTickLabelAlign: "center" })
		const label = [...c.querySelectorAll("text")].find((t) =>
			t.textContent?.includes("Cardiothoracic")
		)
		const tspans = [...(label?.querySelectorAll("tspan") ?? [])]
		expect(tspans.length).toBe(2)
		// Center IS the x-axis's natural alignment — the default render path
		// (inherit the parent <text>'s middle anchor at x=0) is used, so the
		// width estimate never shifts the default appearance.
		for (const ts of tspans) {
			expect(ts.getAttribute("text-anchor")).toBeNull()
			expect(ts.getAttribute("x")).toBe("0")
		}
	})

	it("wraps long categorical y-axis labels with a vertically-centered block", () => {
		const yBand = scaleBand<string>()
			.domain(cats)
			.range([20, 280])
			.padding(0)
		const { container: c } = render(
			wrapInSvg(
				<Axis
					scale={yBand}
					orientation="y"
					inner={inner}
					label=""
					fieldType="categorical"
					config={axisConfig({ wrapTickLabels: true })}
				/>
			)
		)
		const label = [...c.querySelectorAll("text")].find((t) =>
			t.textContent?.includes("Cardiothoracic")
		)
		const tspans = [...(label?.querySelectorAll("tspan") ?? [])]
		expect(tspans.length).toBe(2)
		// baseline-middle anchoring: the first line shifts UP by half the
		// extra lines so the block centers on the tick.
		expect(tspans[0]?.getAttribute("dy")).toBe("-0.6em")
	})
})

describe("Axis custom breaks (pinned tick positions)", () => {
	// The Ticks section's "Custom breaks" box: extra pinned tick positions
	// ADDED to the auto tickCount layout (Count 0 + breaks = fully custom).
	// Verifies the additive merge, out-of-domain drops, coinciding-tick
	// de-dup, and that "Match tick count" gridlines follow the AUTO ticks
	// only (gridline breaks pin extra lines independently).
	const yScale = scaleLinear().domain([0, 100]).range([400, 0])

	const cfg = (breaks: number[], extra: Record<string, unknown> = {}) => ({
		tickCount: 5,
		customFormat: "",
		tickLabelAngle: null,
		jitterAmount: 0,
		gridlines: { enabled: true, color: "#abcdef", thickness: 1, count: null },
		tickmarks: { color: "#000", thickness: 1, length: 5 },
		spine: { color: "#000", thickness: 1 },
		distributionOverlay: {
			showDensityViolin: false,
			showBoxPlot: false,
			showPoints: true,
			color: "#000",
			fillColor: "#000",
			colorOverrides: {},
			fillColorOverrides: {},
		},
		categoricalTickStride: 1,
		breaks,
		...extra,
	})

	const tickLabels = (config: ReturnType<typeof cfg>): string[] => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Y"
					fieldType="quantitative"
					config={config}
				/>
			)
		)
		return [...container.querySelectorAll("text")]
			.map((t) => t.textContent)
			.filter((s): s is string => !!s && s !== "Y")
	}

	it("adds breaks to the automatic tickCount layout, sorted by value", () => {
		// tickCount=5 yields 0,20,…,100 (6 ticks); breaks slot in between.
		expect(tickLabels(cfg([10, 50, 90]))).toEqual([
			"0",
			"10",
			"20",
			"40",
			"50",
			"60",
			"80",
			"90",
			"100",
		])
	})

	it("tickCount 0 + breaks = fully custom ticks", () => {
		expect(tickLabels(cfg([10, 50, 90], { tickCount: 0 }))).toEqual([
			"10",
			"50",
			"90",
		])
	})

	it("a break coinciding with an auto tick draws one tick, not two", () => {
		expect(tickLabels(cfg([40]))).toEqual(["0", "20", "40", "60", "80", "100"])
	})

	it("drops breaks outside the scale domain, sorted ascending", () => {
		expect(tickLabels(cfg([200, 75, 25, -20], { tickCount: 0 }))).toEqual([
			"25",
			"75",
		])
	})

	it("ignores breaks (and shows none) when all fall outside the domain", () => {
		// With every break out of range, customBreaks resolves to null and the
		// normal tickCount layout takes back over (6 ticks for [0,100]).
		expect(tickLabels(cfg([500, 999])).length).toBe(6)
	})

	it('"Match tick count" gridlines follow the AUTO ticks, not the tick breaks', () => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Y"
					fieldType="quantitative"
					config={cfg([10, 50, 90])}
				/>
			)
		)
		// tickCount=5 → 6 auto gridlines (0,20,…,100); the pinned tick breaks
		// at 10/50/90 deliberately get NO gridlines of their own (add gridline
		// breaks in the Gridlines section to pin those).
		const grid = [...container.querySelectorAll("line")].filter(
			(l) => l.getAttribute("stroke") === "#abcdef"
		)
		expect(grid).toHaveLength(6)
	})

	const gridlineYs = (config: ReturnType<typeof cfg>): (string | null)[] => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Y"
					fieldType="quantitative"
					config={config}
				/>
			)
		)
		return [...container.querySelectorAll("line")]
			.filter((l) => l.getAttribute("stroke") === "#abcdef")
			.map((l) => l.getAttribute("y1"))
	}

	it("gridline-specific breaks add to the automatic gridlines", () => {
		// Match-tick gridlines follow the AUTO layout (tickCount=5 → 0,20,…,100)
		// even though ticks are also pinned at 10/50/90; gridline breaks at
		// 25/75 draw in addition. Domain [0,100] maps to range [400,0]: auto
		// 0/20/40/60/80/100 → 400/320/240/160/80/0, breaks 25/75 → 300/100.
		const ys = gridlineYs(
			cfg([10, 50, 90], {
				gridlines: {
					enabled: true,
					color: "#abcdef",
					thickness: 1,
					count: null,
					breaks: [25, 75],
				},
			})
		)
		expect(ys.map((y) => Math.round(Number(y)))).toEqual([
			400, 320, 240, 160, 80, 0, 300, 100,
		])
	})

	it("gridline breaks add to an explicit count and drop out-of-domain values", () => {
		const ys = gridlineYs(
			cfg([], {
				gridlines: {
					enabled: true,
					color: "#abcdef",
					thickness: 1,
					count: 7,
					breaks: [50, 200, -10],
				},
			})
		)
		// count=7 on [0,100] → d3 ticks at 0/20/…/100 (six lines), plus the
		// in-domain break at 50 → y=200. 200 and -10 fall outside and drop.
		expect(ys.map((y) => Math.round(Number(y)))).toEqual([
			400, 320, 240, 160, 80, 0, 200,
		])
	})

	it("a break coinciding with an auto gridline paints only once", () => {
		const ys = gridlineYs(
			cfg([], {
				gridlines: {
					enabled: true,
					color: "#abcdef",
					thickness: 1,
					count: 7,
					breaks: [40],
				},
			})
		)
		// 40 is already one of the auto ticks (0/20/40/…/100) — no duplicate.
		expect(ys.map((y) => Math.round(Number(y)))).toEqual([
			400, 320, 240, 160, 80, 0,
		])
	})

	it("supports temporal axes with epoch-ms breaks (Date conversion)", () => {
		const timeScale = scaleTime()
			.domain([new Date("2024-01-01"), new Date("2024-12-31")])
			.range([0, 300])
		const breaks = [
			new Date("2024-04-01").getTime(),
			new Date("2024-08-01").getTime(),
			// Out of domain — dropped.
			new Date("2025-06-01").getTime(),
		]
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={timeScale}
					orientation="x"
					inner={inner}
					label="T"
					fieldType="temporal"
					// tickCount 0 → the breaks alone carry the tick list.
					config={cfg(breaks, { tickCount: 0 })}
				/>
			)
		)
		const labels = [...container.querySelectorAll("text")]
			.map((t) => t.textContent)
			.filter((s): s is string => !!s && s !== "T")
		// Two in-domain breaks → two ticks; the 2025 break is dropped.
		expect(labels).toHaveLength(2)
	})

	const timeAxisLabels = (
		customFormat: string,
		extra: Record<string, unknown> = {},
		rawTextByValue?: { byTime: ReadonlyMap<number, string>; format: ((d: Date) => string) | null }
	) => {
		// A pinned 1949-01-01 … 2019-01-01 axis, Count 8 (the user-reported
		// case), bounds at LOCAL midnight like the Scale range picker stores.
		const timeScale = scaleTime()
			.domain([new Date(1949, 0, 1), new Date(2019, 0, 1)])
			.range([inner.x0, inner.x1])
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={timeScale}
					orientation="x"
					inner={inner}
					label="T"
					fieldType="temporal"
					domainPinned
					rawTextByValue={rawTextByValue}
					config={cfg([], { tickCount: 8, customFormat, ...extra })}
				/>
			)
		)
		return [...container.querySelectorAll("text")]
			.map((t) => t.textContent)
			.filter((s): s is string => !!s && s !== "T")
	}
	const DECADES = ["1949", "1959", "1969", "1979", "1989", "1999", "2009", "2019"]

	it("a pinned date axis draws calendar-snapped ticks in ONE format (Auto)", () => {
		expect(timeAxisLabels("")).toEqual(DECADES)
	})

	it("Literal on a date axis prints the same years, not String(Date)", () => {
		expect(timeAxisLabels("literal")).toEqual(DECADES)
		expect(timeAxisLabels("literal AD")).toEqual(DECADES.map((y) => `${y} AD`))
	})

	it("Literal prints ticks in the data column's text shape, or the cell behind a tick", () => {
		// A column of "1947"-style cells: every tick prints as a bare year.
		const yearColumn = { byTime: new Map<number, string>(), format: (d: Date) => String(d.getFullYear()) }
		expect(timeAxisLabels("literal", {}, yearColumn)).toEqual(DECADES)
		// No recognised shape: the cell behind a tick ("FY1949") wins, and a
		// tick with no row (1959) falls back to ISO at the set's granularity.
		const byTime = new Map(
			DECADES.filter((y) => y !== "1959").map((y) => [new Date(Number(y), 0, 1).getTime(), `FY${y}`])
		)
		expect(timeAxisLabels("literal", {}, { byTime, format: null })).toEqual(
			DECADES.map((y) => (y === "1959" ? "1959" : `FY${y}`))
		)
	})

	it("one finer tick switches the WHOLE date axis to one finer format", () => {
		// A mid-year custom break among year-start ticks: every label gains
		// the month, rather than d3 labelling the break alone as "Jul".
		const labels = timeAxisLabels("", { breaks: [new Date(1988, 6, 1).getTime()] })
		expect(labels).toContain("Jul 1988")
		expect(labels).toContain("Jan 1949")
		expect(labels).not.toContain("1949")
	})
})

describe("Axis 'Adjust position' nudge (tick labels only)", () => {
	// The control lives in the Tick Labels section, so the nudge moves the
	// tick LABELS and nothing else: the spine, tick marks, and gridlines all
	// stay pinned where they were.
	const xScale = scaleLinear().domain([0, 100]).range([inner.x0, inner.x1])

	const SPINE = "#111111"
	const TICKMARK = "#222222"
	const GRID = "#333333"

	const renderAxis = (offset?: {
		offset?: number
		offsetX?: number
		offsetY?: number
	}) =>
		render(
			wrapInSvg(
				<Axis
					scale={xScale}
					orientation="x"
					inner={inner}
					label="X"
					fieldType="quantitative"
					config={{
						tickCount: 5,
						customFormat: "",
						tickLabelAngle: null,
						jitterAmount: 0,
						gridlines: {
							enabled: true,
							color: GRID,
							thickness: 1,
							count: 5,
						},
						tickmarks: { color: TICKMARK, thickness: 1, length: 5 },
						spine: { color: SPINE, thickness: 1 },
						distributionOverlay: {
							showDensityViolin: false,
							showBoxPlot: false,
							showPoints: true,
							color: "#000",
							fillColor: "#000",
							colorOverrides: {},
							fillColorOverrides: {},
						},
						...offset,
					}}
				/>
			)
		).container

	/** Every tick-label group's translate, as [x, y] pairs. */
	const labelTranslates = (container: HTMLElement): [number, number][] =>
		[...container.querySelectorAll("g[transform]")]
			.map((g) => g.getAttribute("transform") ?? "")
			.map((t) => /^translate\((-?[\d.]+),(-?[\d.]+)\)$/.exec(t))
			.filter((m): m is RegExpExecArray => m !== null)
			.map((m) => [Number(m[1]), Number(m[2])])

	const linePositions = (container: HTMLElement, stroke: string) =>
		[...container.querySelectorAll("line")]
			.filter((l) => l.getAttribute("stroke") === stroke)
			.map((l) => ({
				x1: Number(l.getAttribute("x1")),
				y1: Number(l.getAttribute("y1")),
			}))

	it("shifts the tick labels by the nudge", () => {
		const base = labelTranslates(renderAxis())
		const nudged = labelTranslates(renderAxis({ offsetX: 12, offsetY: -8 }))
		expect(base.length).toBeGreaterThan(0)
		expect(nudged).toEqual(base.map(([x, y]) => [x + 12, y - 8]))
	})

	it("leaves the spine, tick marks, and gridlines where they were", () => {
		const base = renderAxis()
		const nudged = renderAxis({ offsetX: 12, offsetY: -8 })
		for (const stroke of [SPINE, TICKMARK, GRID]) {
			expect(linePositions(nudged, stroke)).toEqual(
				linePositions(base, stroke)
			)
		}
		// The spine stays on the plot floor rather than following the nudge.
		expect(linePositions(nudged, SPINE)[0]?.y1).toBe(inner.y1)
	})

	it("folds the legacy perpendicular `offset` into the label nudge", () => {
		const base = labelTranslates(renderAxis())
		// x-axis legacy offset: positive = down/away from the plot.
		const legacy = labelTranslates(renderAxis({ offset: 10 }))
		expect(legacy).toEqual(base.map(([x, y]) => [x, y + 10]))
		expect(linePositions(renderAxis({ offset: 10 }), SPINE)[0]?.y1).toBe(
			inner.y1
		)
	})
})

describe("Axis domainPinned (Scale range min + max both set)", () => {
	// Count + Scale range compose: with both ends pinned the axis lays out
	// exactly `tickCount` evenly spaced ticks from min to max inclusive,
	// instead of d3's nice density-hint ticks (which for 0.04–0.24 / 6 gave
	// 0.05, 0.10, 0.15, 0.20 — neither the count nor the ends).
	const pinnedScale = scaleLinear().domain([0.04, 0.24]).range([400, 0])

	const cfg = (extra: Record<string, unknown> = {}) => ({
		tickCount: 6,
		customFormat: "",
		tickLabelAngle: null,
		jitterAmount: 0,
		gridlines: { enabled: true, color: "#abcdef", thickness: 1, count: null },
		tickmarks: { color: "#000", thickness: 1, length: 5 },
		spine: { color: "#000", thickness: 1 },
		distributionOverlay: {
			showDensityViolin: false,
			showBoxPlot: false,
			showPoints: true,
			color: "#000",
			fillColor: "#000",
			colorOverrides: {},
			fillColorOverrides: {},
		},
		categoricalTickStride: 1,
		min: 0.04,
		max: 0.24,
		...extra,
	})

	const mount = (config: ReturnType<typeof cfg>, domainPinned: boolean) =>
		render(
			wrapInSvg(
				<Axis
					scale={pinnedScale}
					orientation="y"
					inner={inner}
					label="Y"
					fieldType="quantitative"
					config={config}
					domainPinned={domainPinned}
				/>
			)
		).container

	const tickLabels = (container: HTMLElement): string[] =>
		[...container.querySelectorAll("text")]
			.map((t) => t.textContent)
			.filter((s): s is string => !!s && s !== "Y")

	it("lays out exactly tickCount ticks from min to max inclusive", () => {
		expect(tickLabels(mount(cfg(), true))).toEqual([
			"0.04",
			"0.08",
			"0.12",
			"0.16",
			"0.2",
			"0.24",
		])
	})

	it("keeps d3's nice ticks when the domain is not pinned", () => {
		expect(tickLabels(mount(cfg(), false))).toEqual([
			"0.05",
			"0.10",
			"0.15",
			"0.20",
		])
	})

	it("'Match tick count' gridlines follow the even layout", () => {
		const container = mount(cfg(), true)
		const gridYs = [...container.querySelectorAll("line")]
			.filter((l) => l.getAttribute("stroke") === "#abcdef")
			.map((l) => Math.round(Number(l.getAttribute("y1"))))
			.sort((a, b) => a - b)
		// 6 evenly spaced gridlines across the 400px range → 80px apart.
		expect(gridYs).toEqual([0, 80, 160, 240, 320, 400])
	})

	it("custom breaks still add to the even layout", () => {
		expect(tickLabels(mount(cfg({ breaks: [0.1] }), true))).toEqual([
			"0.04",
			"0.08",
			"0.1",
			"0.12",
			"0.16",
			"0.2",
			"0.24",
		])
	})

	it("Count 0 + pinned domain → no automatic ticks", () => {
		expect(tickLabels(mount(cfg({ tickCount: 0 }), true))).toEqual([])
	})

	it("default Count + pinned ends d3 already ticks → keeps the nice ticks", () => {
		// A facet panel pinned to its sibling's auto range (0–70) must read
		// the same as that sibling: d3's 0, 10, …, 70, not 0, 17.5, 35, ….
		const scale = scaleLinear().domain([0, 70]).range([400, 0])
		const at = (tickCount: number) =>
			tickLabels(
				render(
					wrapInSvg(
						<Axis
							scale={scale}
							orientation="y"
							inner={inner}
							label="Y"
							fieldType="quantitative"
							config={cfg({ tickCount, min: 0, max: 70 })}
							domainPinned
						/>
					)
				).container
			)
		expect(at(5)).toEqual(["0", "10", "20", "30", "40", "50", "60", "70"])
		// A Count the user chose still lays out exactly that many.
		expect(at(3)).toEqual(["0", "35", "70"])
	})

	it("default Count + pinned ends that aren't nice → even layout", () => {
		expect(tickLabels(mount(cfg({ tickCount: 5 }), true))).toEqual([
			"0.04",
			"0.09",
			"0.14",
			"0.19",
			"0.24",
		])
	})
})

describe("Axis mirrored measure axis (Use a mirrored axis)", () => {
	// A bar chart's measure axis under "Use a mirrored axis": the domain runs
	// through 0 but the values are magnitudes — labels show |value| and the
	// mirror's custom breaks pin ticks on BOTH sides.
	const xScale = scaleLinear().domain([-100, 100]).range([80, 380])
	const cfg = (mirror: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
		tickCount: 5,
		customFormat: "",
		tickLabelAngle: null,
		jitterAmount: 0,
		gridlines: { enabled: false, color: "#abcdef", thickness: 1, count: null },
		tickmarks: { color: "#000", thickness: 1, length: 5 },
		spine: { color: "#000", thickness: 1 },
		distributionOverlay: {
			showDensityViolin: false,
			showBoxPlot: false,
			showPoints: true,
			color: "#000",
			fillColor: "#000",
			colorOverrides: {},
			fillColorOverrides: {},
		},
		categoricalTickStride: 1,
		mirror: { enabled: true, directionField: "sex", ...mirror },
		...extra,
	})
	const tickLabels = (config: ReturnType<typeof cfg>, mirrored: boolean): string[] => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={xScale}
					orientation="x"
					inner={inner}
					label="X"
					fieldType="quantitative"
					config={config}
					mirrored={mirrored}
				/>
			)
		)
		return [...container.querySelectorAll("text")]
			.map((t) => t.textContent ?? "")
			.filter((s) => s !== "X")
	}

	// d3 formats negatives with a true minus sign (U+2212), not a hyphen.
	const isNegative = (label: string) => /^[-\u2212]/.test(label)

	it("shows magnitudes on both sides of zero", () => {
		const labels = tickLabels(cfg({}), true)
		expect(labels.length).toBeGreaterThan(0)
		for (const l of labels) expect(isNegative(l)).toBe(false)
		expect(labels.filter((l) => l === "50")).toHaveLength(2)
	})

	it("applies the custom format spec to the magnitude", () => {
		const labels = tickLabels(cfg({}, { customFormat: "$,.0f" }), true)
		expect(labels).toContain("$50")
		expect(labels.some(isNegative)).toBe(false)
	})

	it("mirrors the mirror's custom breaks to both sides (Count 0 → only those)", () => {
		const labels = tickLabels(cfg({ breaks: [25, 75] }, { tickCount: 0 }), true)
		expect(labels.sort()).toEqual(["25", "25", "75", "75"])
	})

	it("is inert without the mirrored prop — other renderers keep signed labels", () => {
		const labels = tickLabels(cfg({ breaks: [25] }), false)
		expect(labels.some(isNegative)).toBe(true)
		expect(labels).not.toContain("25")
	})
})

describe("Axis replaceTicks (facet panel Custom breaks)", () => {
	// The facet range editors' "Custom breaks": unlike the Ticks
	// section's additive Custom breaks, these REPLACE the panel's whole tick
	// layout, and "Match tick count" gridlines follow them.
	const yScale = scaleLinear().domain([0, 100]).range([400, 0])
	const config = {
		tickCount: 5,
		customFormat: "",
		tickLabelAngle: null,
		jitterAmount: 0,
		gridlines: { enabled: true, color: "#abcdef", thickness: 1, count: null },
		tickmarks: { color: "#000", thickness: 1, length: 5 },
		spine: { color: "#000", thickness: 1 },
		distributionOverlay: {
			showDensityViolin: false,
			showBoxPlot: false,
			showPoints: true,
			color: "#000",
			fillColor: "#000",
			colorOverrides: {},
			fillColorOverrides: {},
		},
		categoricalTickStride: 1,
		breaks: [10, 90],
	}
	const renderAxis = (replaceTicks: number[] | undefined) =>
		render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Y"
					fieldType="quantitative"
					config={config}
					replaceTicks={replaceTicks}
				/>
			)
		).container
	const labelsOf = (c: HTMLElement) =>
		[...c.querySelectorAll("text")]
			.map((t) => t.textContent)
			.filter((s): s is string => !!s && s !== "Y")
	const gridYsOf = (c: HTMLElement) =>
		[...c.querySelectorAll("line")]
			.filter((l) => l.getAttribute("stroke") === "#abcdef")
			.map((l) => Math.round(Number(l.getAttribute("y1"))))

	it("replaces the auto ticks AND the custom breaks, sorted, out-of-domain dropped", () => {
		expect(labelsOf(renderAxis([75, 25, 250]))).toEqual(["25", "75"])
	})

	it("formats replaced ticks at their own precision", () => {
		expect(labelsOf(renderAxis([0.5, 33.25]))).toEqual(["0.5", "33.25"])
	})

	it("a fixed-decimal Format shows each typed tick, extra zeros trimmed — on that axis only", () => {
		// The facet case: one panel's ticks replaced under a shared ".0%"
		// Format. Its 0.5% steps print; the panel beside it, drawn from the
		// same config without replaced ticks, keeps whole percents.
		const pctScale = scaleLinear().domain([0, 0.02]).range([400, 0])
		const pctConfig = { ...config, customFormat: ".0%", breaks: [] }
		const renderPct = (replaceTicks: number[] | undefined) =>
			labelsOf(
				render(
					wrapInSvg(
						<Axis
							scale={pctScale}
							orientation="y"
							inner={inner}
							label="Y"
							fieldType="quantitative"
							config={pctConfig}
							replaceTicks={replaceTicks}
						/>
					)
				).container
			)
		expect(renderPct([0, 0.005, 0.01, 0.015, 0.02])).toEqual([
			"0%", "0.5%", "1%", "1.5%", "2%",
		])
		for (const label of renderPct(undefined)) expect(label).toMatch(/^\d+%$/)
	})

	it('"Match tick count" gridlines follow the replaced ticks', () => {
		// 25 / 75 on [0,100] → [400,0] sit at 300 / 100.
		expect(gridYsOf(renderAxis([25, 75]))).toEqual([300, 100])
	})

	it("a list wholly outside the domain draws no ticks (no fallback)", () => {
		expect(labelsOf(renderAxis([500]))).toEqual([])
	})

	it("an empty list leaves the normal layout (auto + breaks)", () => {
		expect(labelsOf(renderAxis([]))).toEqual([
			"0", "10", "20", "40", "60", "80", "90", "100",
		])
	})
})

describe("Axis 'year-ends' tick format (Year Mixed)", () => {
	// The house style for year-only axes: the first and last tick spell
	// the year in full, the ticks between abbreviate it — 2020 ’22 … 2030.
	// Position-aware, so the axis hands the formatter its tick set.
	const cfg = (extra: Record<string, unknown> = {}) => ({
		tickCount: 5,
		customFormat: "year-ends",
		tickLabelAngle: null,
		jitterAmount: 0,
		gridlines: { enabled: false, color: "#abcdef", thickness: 1, count: null },
		tickmarks: { color: "#000", thickness: 1, length: 5 },
		spine: { color: "#000", thickness: 1 },
		distributionOverlay: {
			showDensityViolin: false,
			showBoxPlot: false,
			showPoints: true,
			color: "#000",
			fillColor: "#000",
			colorOverrides: {},
			fillColorOverrides: {},
		},
		categoricalTickStride: 1,
		...extra,
	})
	const labelsOf = (container: HTMLElement) =>
		[...container.querySelectorAll("text")]
			.map((t) => t.textContent)
			.filter((s): s is string => !!s && s !== "Year")

	it("spells the first and last tick of a quantitative year axis in full", () => {
		const xScale = scaleLinear().domain([2020, 2030]).range([80, 380])
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={xScale}
					orientation="x"
					inner={inner}
					label="Year"
					fieldType="quantitative"
					config={cfg() as never}
				/>
			)
		)
		expect(labelsOf(container)).toEqual(["2020", "’22", "’24", "’26", "’28", "2030"])
	})

	it("keeps the ends full on a categorical axis, across a tick stride", () => {
		const years = Array.from({ length: 11 }, (_, i) => String(2020 + i))
		const xScale = scaleBand().domain(years).range([80, 380])
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={xScale}
					orientation="x"
					inner={inner}
					label="Year"
					fieldType="ordinal"
					config={cfg({ categoricalTickStride: 2 }) as never}
				/>
			)
		)
		expect(labelsOf(container)).toEqual(["2020", "’22", "’24", "’26", "’28", "2030"])
	})

	it("spells the ends in full on a date axis too", () => {
		const xScale = scaleTime()
			.domain([new Date(2000, 0, 1), new Date(2020, 0, 1)])
			.range([80, 380])
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={xScale}
					orientation="x"
					inner={inner}
					label="Year"
					fieldType="temporal"
					config={cfg() as never}
				/>
			)
		)
		const labels = labelsOf(container)
		expect(labels[0]).toBe("2000")
		expect(labels.at(-1)).toBe("2020")
		expect(labels.slice(1, -1).every((l) => /^’\d\d$/.test(l))).toBe(true)
	})
})

describe("Axis tick-label color rules", () => {
	const xScale = scaleBand<string>()
		.domain(["West", "East", "North"])
		.range([80, 380])
	const baseConfig = {
		tickCount: 5,
		customFormat: "",
		tickLabelAngle: 0,
		jitterAmount: 0,
		gridlines: { enabled: false, color: "#000", thickness: 1, count: null },
		tickmarks: { color: "#000", thickness: 1, length: 5 },
		spine: { color: "#000", thickness: 1 },
		distributionOverlay: {
			showDensityViolin: false,
			showBoxPlot: false,
			showPoints: true,
			color: "#000",
			fillColor: "#000",
			colorOverrides: {},
			fillColorOverrides: {},
		},
		categoricalTickStride: 1,
	}
	const tickFills = (container: HTMLElement) =>
		Object.fromEntries(
			[...container.querySelectorAll("text[data-vc-tick-label]")].map((t) => [
				t.textContent,
				t.getAttribute("fill"),
			])
		)

	it("recolors only the tick whose value matches; the rest keep the font color", () => {
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={xScale}
					orientation="x"
					inner={inner}
					label="Region"
					fieldType="categorical"
					config={{
						...baseConfig,
						tickLabelFont: { color: "#123456" },
						tickLabelColorRules: [{ condition: "== East", color: "#ff0000" }],
					}}
				/>
			)
		)
		expect(tickFills(container)).toEqual({
			West: "#123456",
			East: "#ff0000",
			North: "#123456",
		})
	})

	it("tests a {Variable} piece against the panel's facet row, so one panel's label can be singled out", () => {
		const config = {
			...baseConfig,
			tickLabelFont: { color: "#123456" },
			tickLabelColorRules: [
				{ condition: "== East AND {Company} == Merck", color: "#ff0000" },
			],
		}
		const axis = (
			<Axis
				scale={xScale}
				orientation="x"
				inner={inner}
				label="Region"
				fieldType="categorical"
				config={config}
			/>
		)
		const merck = render(
			wrapInSvg(
				<FacetPanelRowContext.Provider value={{ Company: "Merck" }}>
					{axis}
				</FacetPanelRowContext.Provider>
			)
		)
		expect(tickFills(merck.container).East).toBe("#ff0000")
		expect(tickFills(merck.container).West).toBe("#123456")
		const pfizer = render(
			wrapInSvg(
				<FacetPanelRowContext.Provider value={{ Company: "Pfizer" }}>
					{axis}
				</FacetPanelRowContext.Provider>
			)
		)
		expect(tickFills(pfizer.container).East).toBe("#123456")
		// Unfaceted: no facet row, so the {Variable} piece never passes.
		const bare = render(wrapInSvg(axis))
		expect(tickFills(bare.container).East).toBe("#123456")
	})

	it("compares a quantitative tick against its number", () => {
		const yScale = scaleLinear().domain([0, 100]).range([280, 20])
		const { container } = render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Sales"
					fieldType="quantitative"
					config={{
						...baseConfig,
						tickLabelFont: { color: "#123456" },
						tickLabelColorRules: [{ condition: ">= 80", color: "#00ff00" }],
					}}
				/>
			)
		)
		const fills = tickFills(container)
		expect(fills["100"]).toBe("#00ff00")
		expect(fills["80"]).toBe("#00ff00")
		expect(fills["0"]).toBe("#123456")
		expect(fills["60"]).toBe("#123456")
	})
})

describe("Axis side (top / right)", () => {
	// `config.side` moves the whole axis — spine, tick marks, tick labels
	// and title — to the opposite plot edge: x to the top, y to the right.
	// Distinct stroke colors let the tests pick spine / tick / grid lines
	// apart; the label nudge stays at 0 so offsets read straight.
	const SPINE = "#a1a1a1"
	const TICK = "#b2b2b2"
	const GRID = "#c3c3c3"
	const baseConfig = {
		tickCount: 5,
		customFormat: "",
		tickLabelAngle: null,
		jitterAmount: 0,
		gridlines: { enabled: false, color: GRID, thickness: 1, count: null },
		tickmarks: { color: TICK, thickness: 1, length: 5 },
		spine: { color: SPINE, thickness: 1 },
		distributionOverlay: {
			showDensityViolin: false,
			showBoxPlot: false,
			showPoints: true,
			color: "#000",
			fillColor: "#000",
			colorOverrides: {},
			fillColorOverrides: {},
		},
		categoricalTickStride: 1,
	}
	const xScale = scaleLinear().domain([0, 100]).range([inner.x0, inner.x1])
	const yScale = scaleLinear().domain([0, 100]).range([inner.y1, inner.y0])
	const linesBy = (container: HTMLElement, stroke: string) =>
		[...container.querySelectorAll("line")].filter(
			(l) => l.getAttribute("stroke") === stroke
		)
	const num = (el: Element | undefined, attr: string) =>
		Number(el?.getAttribute(attr))
	const titleOf = (container: HTMLElement, label: string) =>
		[...container.querySelectorAll("text")].find((t) => t.textContent === label)
	const tickLabels = (container: HTMLElement) => [
		...container.querySelectorAll("text[data-vc-tick-label]"),
	]

	describe("x axis on top", () => {
		const mount = (extra: Partial<React.ComponentProps<typeof Axis>> = {}) =>
			render(
				wrapInSvg(
					<Axis
						scale={xScale}
						orientation="x"
						inner={inner}
						label="Year"
						fieldType="quantitative"
						config={{ ...baseConfig, side: "top" }}
						{...extra}
					/>
				)
			).container

		it("draws the spine along the plot ceiling", () => {
			const spine = linesBy(mount(), SPINE)
			expect(spine).toHaveLength(1)
			expect(num(spine[0], "y1")).toBe(inner.y0)
			expect(num(spine[0], "y2")).toBe(inner.y0)
		})

		it("tick marks start at the ceiling and extend UP", () => {
			const marks = linesBy(mount(), TICK)
			expect(marks.length).toBeGreaterThan(0)
			for (const m of marks) {
				expect(num(m, "y1")).toBeLessThanOrEqual(inner.y0)
				expect(num(m, "y2")).toBeLessThan(num(m, "y1"))
			}
		})

		it("labels sit above the axis on their alphabetic baseline, centered", () => {
			const labels = tickLabels(mount())
			expect(labels.length).toBeGreaterThan(0)
			for (const l of labels) {
				// -(tick.length 5 + 8)
				expect(num(l, "y")).toBe(-13)
				expect(l.getAttribute("dominant-baseline")).toBe("auto")
				expect(l.getAttribute("text-anchor")).toBe("middle")
			}
			// The label group hangs off the ceiling, not the floor.
			const g = labels[0]?.parentElement
			expect(g?.getAttribute("transform")).toContain(`,${inner.y0})`)
		})

		it("rotated labels flip their anchor (negative angle → start, positive → end)", () => {
			const neg = tickLabels(
				mount({ config: { ...baseConfig, side: "top", tickLabelAngle: -45 } })
			)
			expect(neg.length).toBeGreaterThan(0)
			for (const l of neg) {
				expect(l.getAttribute("text-anchor")).toBe("start")
				expect(l.getAttribute("dominant-baseline")).toBe("middle")
				// -(tick.length 5 + 6)
				expect(num(l, "y")).toBe(-11)
			}
			const pos = tickLabels(
				mount({ config: { ...baseConfig, side: "top", tickLabelAngle: 45 } })
			)
			for (const l of pos) expect(l.getAttribute("text-anchor")).toBe("end")
		})

		it("wrapped labels stack upward so the last line is nearest the axis", () => {
			const scale = scaleBand<string>()
				.domain(["Cardiothoracic Surgery", "ENT"])
				.range([inner.x0, inner.x1])
			const { container } = render(
				wrapInSvg(
					<Axis
						scale={scale}
						orientation="x"
						inner={{ ...inner, x1: inner.x0 + 120 }}
						label="Specialty"
						fieldType="categorical"
						config={{ ...baseConfig, side: "top", wrapTickLabels: true }}
					/>
				)
			)
			const wrapped = tickLabels(container).find(
				(t) => t.querySelectorAll("tspan").length > 1
			)
			expect(wrapped).toBeDefined()
			const [first] = [...wrapped!.querySelectorAll("tspan")]
			// First line lifted by 1.2 × fontSize per extra line (px-exact).
			expect(Number(first?.getAttribute("dy"))).toBeLessThan(0)
		})

		it("places the title above the plot, baseline-up, stacking a wrapped title upward", () => {
			const title = titleOf(mount(), "Year")
			expect(title).toBeDefined()
			expect(num(title, "y")).toBeLessThan(inner.y0)
			expect(title?.getAttribute("dominant-baseline")).toBe("auto")
			const wrapped = titleOf(mount({ label: "Fiscal\nYear" }), "FiscalYear")
			const tspans = [...(wrapped?.querySelectorAll("tspan") ?? [])]
			expect(tspans).toHaveLength(2)
			expect(Number(tspans[0]?.getAttribute("dy"))).toBeLessThan(0)
		})

		it("labels nudged UP push the title further up (mirror of the bottom's downward nudge)", () => {
			const base = num(titleOf(mount(), "Year"), "y")
			const nudged = num(
				titleOf(
					mount({ config: { ...baseConfig, side: "top", offsetY: -10 } }),
					"Year"
				),
				"y"
			)
			expect(nudged).toBe(base - 10)
			// A nudge toward the plot leaves the title where it was.
			const inward = num(
				titleOf(
					mount({ config: { ...baseConfig, side: "top", offsetY: 10 } }),
					"Year"
				),
				"y"
			)
			expect(inward).toBe(base)
		})
	})

	describe("y axis on the right", () => {
		const mount = (extra: Partial<React.ComponentProps<typeof Axis>> = {}) =>
			render(
				wrapInSvg(
					<Axis
						scale={yScale}
						orientation="y"
						inner={inner}
						label="Count"
						fieldType="quantitative"
						config={{ ...baseConfig, side: "right" }}
						{...extra}
					/>
				)
			).container

		it("draws the spine along the right plot edge", () => {
			const spine = linesBy(mount(), SPINE)
			expect(spine).toHaveLength(1)
			expect(num(spine[0], "x1")).toBe(inner.x1)
			expect(num(spine[0], "x2")).toBe(inner.x1)
		})

		it("tick marks start at the right edge and extend RIGHT", () => {
			const marks = linesBy(mount(), TICK)
			expect(marks.length).toBeGreaterThan(0)
			for (const m of marks) {
				expect(num(m, "x1")).toBeGreaterThanOrEqual(inner.x1)
				expect(num(m, "x2")).toBeGreaterThan(num(m, "x1"))
			}
		})

		it("labels anchor 'start' with a positive x offset, rotated or not", () => {
			for (const angle of [null, -30]) {
				const labels = tickLabels(
					mount({ config: { ...baseConfig, side: "right", tickLabelAngle: angle } })
				)
				expect(labels.length).toBeGreaterThan(0)
				for (const l of labels) {
					expect(l.getAttribute("text-anchor")).toBe("start")
					// +(tick.length 5 + 4)
					expect(num(l, "x")).toBe(9)
					expect(l.getAttribute("dominant-baseline")).toBe("middle")
					expect(l.parentElement?.getAttribute("transform")).toContain(
						`translate(${inner.x1},`
					)
				}
			}
		})

		it("rotated title sits right of the plot and still reads bottom-to-top", () => {
			const title = titleOf(mount(), "Count")
			const transform = title?.getAttribute("transform") ?? ""
			expect(transform).toContain("rotate(-90)")
			const m = /translate\(([^,]+),/.exec(transform)
			expect(Number(m?.[1])).toBeGreaterThan(inner.x1)
		})

		it("labels nudged RIGHT widen the title gap; a leftward nudge does not", () => {
			const xOf = (offsetX?: number) => {
				const t = titleOf(
					mount({ config: { ...baseConfig, side: "right", offsetX } }),
					"Count"
				)
				const m = /translate\(([^,]+),/.exec(t?.getAttribute("transform") ?? "")
				return Number(m?.[1])
			}
			const base = xOf()
			expect(xOf(12)).toBe(base + 12)
			expect(xOf(-12)).toBe(base)
		})

		it("upright title's box starts right of the plot; alignment slides the anchor inside it", () => {
			const anchorFor = (titleAlignment: "left" | "center" | "right") => {
				const t = titleOf(
					mount({ yTitleHorizontal: true, titleAlignment, label: "Negotiated rates" }),
					"Negotiated rates"
				)!
				return { anchor: t.getAttribute("text-anchor"), x: num(t, "x") }
			}
			const left = anchorFor("left")
			const center = anchorFor("center")
			const right = anchorFor("right")
			expect([left.anchor, center.anchor, right.anchor]).toEqual([
				"start",
				"middle",
				"end",
			])
			expect(left.x).toBeGreaterThan(inner.x1)
			const blockWidth = right.x - left.x
			expect(blockWidth).toBeGreaterThan(0)
			expect(center.x).toBeCloseTo(left.x + blockWidth / 2, 6)
		})
	})

	describe("gridline suppression follows the opposing axis's side", () => {
		const gridXs = (side?: "left" | "right") => {
			const { container } = render(
				wrapInSvg(
					<Axis
						scale={xScale}
						orientation="x"
						inner={inner}
						label="X"
						fieldType="quantitative"
						config={{
							...baseConfig,
							gridlines: { enabled: true, color: GRID, thickness: 1, count: 5 },
						}}
						opposingAxis={{
							config: { spine: { color: "#000", thickness: 1 }, side },
						}}
					/>
				)
			)
			return linesBy(container, GRID).map((l) => num(l, "x1"))
		}

		it("default (left) y spine drops the gridline at inner.x0 and keeps inner.x1", () => {
			const xs = gridXs(undefined)
			expect(xs).not.toContain(inner.x0)
			expect(xs).toContain(inner.x1)
		})

		it("a right-hand y spine drops the gridline at inner.x1 and keeps inner.x0", () => {
			const xs = gridXs("right")
			expect(xs).not.toContain(inner.x1)
			expect(xs).toContain(inner.x0)
		})
	})

	it("default (no side) keeps the x axis on the floor and the y axis on the left", () => {
		const x = render(
			wrapInSvg(
				<Axis
					scale={xScale}
					orientation="x"
					inner={inner}
					label="X"
					fieldType="quantitative"
					config={baseConfig}
				/>
			)
		).container
		expect(num(linesBy(x, SPINE)[0], "y1")).toBe(inner.y1)
		const xMark = linesBy(x, TICK)[0]
		expect(num(xMark, "y2")).toBeGreaterThan(num(xMark, "y1"))
		expect(tickLabels(x)[0]?.getAttribute("dominant-baseline")).toBe("hanging")
		const y = render(
			wrapInSvg(
				<Axis
					scale={yScale}
					orientation="y"
					inner={inner}
					label="Y"
					fieldType="quantitative"
					config={baseConfig}
				/>
			)
		).container
		expect(num(linesBy(y, SPINE)[0], "x1")).toBe(inner.x0)
		const yMark = linesBy(y, TICK)[0]
		expect(num(yMark, "x2")).toBeLessThan(num(yMark, "x1"))
		expect(tickLabels(y)[0]?.getAttribute("text-anchor")).toBe("end")
	})
})
