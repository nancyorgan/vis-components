import { describe, expect, it } from "vitest"
import {
	solveFacetLayout,
	type FacetLabelInput,
	type SharedTitleInput,
	type SolverInput,
	type SolverPanelInput,
	type VerticalAlignment,
} from "./facetLayoutSolver"
import { estimateLongestLineWidth } from "./estimateMargins"
import { BASE_MARGIN, POLAR_MARGIN } from "./plotLayout"

/** Build a baseline input. Specific tests override individual fields. */
const makePanels = (
	rows: number,
	cols: number,
	overrides: Partial<SolverPanelInput> = {}
): SolverPanelInput[] => {
	const panels: SolverPanelInput[] = []
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			panels.push({
				key: `${r}-${c}`,
				row: r,
				col: c,
				xLabels: [],
				yLabels: [],
				xLabelAngleDeg: 0,
				xLabelFontSize: 12,
				yLabelFontSize: 12,
				xWeight: 1,
				yWeight: 1,
				...overrides,
			})
		}
	}
	return panels
}

const FACET_LABEL: FacetLabelInput = {
	fontSize: 14,
	height: 20,
	align: "center",
}

const baseline = (overrides: Partial<SolverInput> = {}): SolverInput => ({
	containerWidth: 800,
	containerHeight: 600,
	rows: 1,
	cols: 1,
	panels: makePanels(1, 1),
	facetLabel: FACET_LABEL,
	gapX: 30,
	gapY: 60,
	shareX: false,
	shareY: false,
	proportionalSizing: false,
	...overrides,
})

describe("solveFacetLayout — basic invariants", () => {
	it("emits one panel per input panel", () => {
		const spec = solveFacetLayout(baseline({ rows: 2, cols: 3, panels: makePanels(2, 3) }))
		expect(spec.panels.length).toBe(6)
	})

	it("preserves panel keys, rows, cols in output", () => {
		const spec = solveFacetLayout(baseline({ rows: 2, cols: 2, panels: makePanels(2, 2) }))
		for (const p of spec.panels) {
			expect(p.key).toBe(`${p.row}-${p.col}`)
		}
	})

	it("emits canvas dimensions ≥ container dimensions", () => {
		const spec = solveFacetLayout(baseline({ containerWidth: 800, containerHeight: 600 }))
		expect(spec.canvas.width).toBeGreaterThanOrEqual(800)
		expect(spec.canvas.height).toBeGreaterThanOrEqual(600)
	})

	it("returns scroll=null when container is large enough", () => {
		const spec = solveFacetLayout(baseline({ containerWidth: 1200, containerHeight: 900 }))
		expect(spec.scroll).toBeNull()
	})
})

describe("solveFacetLayout — alignment across grid", () => {
	it("all panels in a row have the same inner.y and inner.height (uniform sizing)", () => {
		const spec = solveFacetLayout(
			baseline({ rows: 2, cols: 3, panels: makePanels(2, 3) })
		)
		for (let r = 0; r < 2; r++) {
			const inRow = spec.panels.filter((p) => p.row === r)
			const ys = new Set(inRow.map((p) => p.inner.y))
			const hs = new Set(inRow.map((p) => p.inner.height))
			expect(ys.size).toBe(1)
			expect(hs.size).toBe(1)
		}
	})

	it("all panels in a column have the same inner.x and inner.width (uniform sizing)", () => {
		const spec = solveFacetLayout(
			baseline({ rows: 2, cols: 3, panels: makePanels(2, 3) })
		)
		for (let c = 0; c < 3; c++) {
			const inCol = spec.panels.filter((p) => p.col === c)
			const xs = new Set(inCol.map((p) => p.inner.x))
			const ws = new Set(inCol.map((p) => p.inner.width))
			expect(xs.size).toBe(1)
			expect(ws.size).toBe(1)
		}
	})

	it("inner.width is identical across every panel", () => {
		const spec = solveFacetLayout(
			baseline({ rows: 3, cols: 3, panels: makePanels(3, 3) })
		)
		const widths = new Set(spec.panels.map((p) => p.inner.width))
		expect(widths.size).toBe(1)
	})

	it("inner.height is identical across every panel", () => {
		const spec = solveFacetLayout(
			baseline({ rows: 3, cols: 3, panels: makePanels(3, 3) })
		)
		const heights = new Set(spec.panels.map((p) => p.inner.height))
		expect(heights.size).toBe(1)
	})

	it("inner.height is identical across every panel under shareX", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 3,
				cols: 2,
				panels: makePanels(3, 2),
				shareX: true,
			})
		)
		const heights = new Set(spec.panels.map((p) => p.inner.height))
		expect(heights.size).toBe(1)
	})

	it("inner.width is identical across every panel under shareY", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 3,
				panels: makePanels(2, 3),
				shareY: true,
			})
		)
		const widths = new Set(spec.panels.map((p) => p.inner.width))
		expect(widths.size).toBe(1)
	})
})

describe("solveFacetLayout — gap math", () => {
	// Gaps are measured PLOT EDGE TO PLOT EDGE (inner rect to inner rect):
	// the chrome between neighbours (margins, tick labels, panel titles)
	// sits inside the gap, so 0 means the plot rects touch.
	it("positive gapX is the whitespace between plot rects horizontally", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 3,
				panels: makePanels(1, 3),
				gapX: 30,
				containerWidth: 1200,
			})
		)
		const plots = spec.panels.map((p) => p.inner).sort((a, b) => a.x - b.x)
		const gap1 = plots[1]!.x - (plots[0]!.x + plots[0]!.width)
		const gap2 = plots[2]!.x - (plots[1]!.x + plots[1]!.width)
		expect(gap1).toBeCloseTo(30, 3)
		expect(gap2).toBeCloseTo(30, 3)
	})

	it("positive gapY is the whitespace between plot rects vertically", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 3,
				cols: 1,
				panels: makePanels(3, 1),
				gapY: 40,
				containerHeight: 1200,
			})
		)
		const plots = spec.panels.map((p) => p.inner).sort((a, b) => a.y - b.y)
		const gap1 = plots[1]!.y - (plots[0]!.y + plots[0]!.height)
		const gap2 = plots[2]!.y - (plots[1]!.y + plots[1]!.height)
		expect(gap1).toBeCloseTo(40, 3)
		expect(gap2).toBeCloseTo(40, 3)
	})

	it("gap 0 makes neighbouring plot rects touch, shared or not", () => {
		// With one kind of text between two plots (tick labels, with no
		// per-panel titles here) or none, the gap is taken as given.
		for (const share of [true, false]) {
			const spec = solveFacetLayout(
				baseline({
					rows: 2,
					cols: 2,
					panels: makePanels(2, 2, { xLabels: ["a", "b"], yLabels: ["c", "d"] }),
					facetLabel: undefined,
					gapX: 0,
					gapY: 0,
					shareX: share,
					shareY: share,
					containerWidth: 1200,
					containerHeight: 900,
				})
			)
			const at = (r: number, c: number) =>
				spec.panels.find((p) => p.row === r && p.col === c)!.inner
			expect(at(0, 1).x).toBeCloseTo(at(0, 0).x + at(0, 0).width, 3)
			expect(at(1, 0).y).toBeCloseTo(at(0, 0).y + at(0, 0).height, 3)
		}
	})

	describe("two neighbours' text never shares space", () => {
		// The gap is measured plot to plot and the chrome between two plots
		// sits inside it, so a gap smaller than that chrome overlaps it. Where
		// BOTH plots put text there — this row's tick labels and the next
		// row's titles — that drew text over text (user-reported 2026-11-15:
		// panels with their own x axes, at the default gap). There, and only
		// there, the gap is widened until each keeps its room.
		const grid = (more: Partial<SolverInput>) =>
			solveFacetLayout(
				baseline({
					rows: 2,
					cols: 2,
					panels: makePanels(2, 2, {
						xLabels: ["Jan", "Feb"],
						yLabels: ["100", "200"],
						xLabelMaxWidthPx: 24,
						yLabelMaxWidthPx: 28,
					}),
					containerWidth: 1200,
					containerHeight: 900,
					...more,
				})
			)
		const panel = (spec: ReturnType<typeof grid>, r: number, c: number) =>
			spec.panels.find((p) => p.row === r && p.col === c)!
		const bottomOf = (rect: { y: number; height: number }) => rect.y + rect.height

		it("own x axes + panel titles: the next row's title band starts where this row's tick labels end", () => {
			const spec = grid({ gapY: 10, shareX: false, shareY: true })
			const above = panel(spec, 0, 0)
			const below = panel(spec, 1, 0)
			// The cells no longer overlap: tick labels and titles each keep
			// their own room.
			expect(below.cell.y).toBeCloseTo(bottomOf(above.cell), 3)
			// And the plots are further apart than the 10 px asked for.
			expect(below.inner.y - bottomOf(above.inner)).toBeGreaterThan(10)
		})

		it("a gap wider than the text is left exactly as asked", () => {
			const spec = grid({ gapY: 200, shareX: false, shareY: true })
			expect(panel(spec, 1, 0).inner.y - bottomOf(panel(spec, 0, 0).inner)).toBeCloseTo(200, 3)
		})

		it("panel titles alone (shared axes): the gap is taken as given", () => {
			// Only one kind of text between the rows, so a small gap still
			// closes them up — 0 makes the plots touch, as it always has.
			const spec = grid({ gapY: 0, shareX: true, shareY: true })
			expect(panel(spec, 1, 0).inner.y).toBeCloseTo(bottomOf(panel(spec, 0, 0).inner), 3)
		})

		it("tick labels alone (own x axes, no panel titles): the gap is taken as given", () => {
			const spec = grid({ gapY: 0, shareX: false, shareY: true, facetLabel: undefined })
			expect(panel(spec, 1, 0).inner.y).toBeCloseTo(bottomOf(panel(spec, 0, 0).inner), 3)
		})

		it("a NEGATIVE gap still overlaps the plots by that much (ridgeline)", () => {
			const spec = grid({ gapY: -30, shareX: false, shareY: true })
			expect(panel(spec, 1, 0).inner.y - bottomOf(panel(spec, 0, 0).inner)).toBeCloseTo(-30, 3)
		})

		it("the widened gap comes out of the plots, not off the page", () => {
			const spec = grid({ gapY: 0, shareX: false, shareY: true })
			expect(spec.scroll).toBeNull()
			expect(spec.canvas.height).toBeCloseTo(900, 3)
			expect(bottomOf(panel(spec, 1, 0).cell)).toBeLessThanOrEqual(900 + 1e-6)
		})
	})

	it("negative gapY overlaps plot rects cumulatively (ridgeline)", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 5,
				cols: 1,
				panels: makePanels(5, 1),
				gapY: -50,
				containerHeight: 1500,
			})
		)
		const plots = spec.panels.map((p) => p.inner).sort((a, b) => a.y - b.y)
		// Each successive plot starts 50px above where the previous ended.
		for (let i = 1; i < plots.length; i++) {
			const delta = plots[i]!.y - (plots[i - 1]!.y + plots[i - 1]!.height)
			expect(delta).toBeCloseTo(-50, 3)
		}
	})

	it("LAYOUT.md §10: panel size FREEZES at gap=0 value when gapY < 0", () => {
		// Once gap turns negative, further negative-gap changes should NOT
		// inflate panel heights (that produced odd visual proportions as
		// the user dragged the slider further negative). Compare inner
		// heights at gapY=0 vs gapY=-50.
		const zeroGap = solveFacetLayout(
			baseline({
				rows: 5,
				cols: 1,
				panels: makePanels(5, 1),
				gapY: 0,
				containerHeight: 1500,
			})
		)
		const negativeGap = solveFacetLayout(
			baseline({
				rows: 5,
				cols: 1,
				panels: makePanels(5, 1),
				gapY: -50,
				containerHeight: 1500,
			})
		)
		expect(negativeGap.panels[0]!.inner.height).toBeCloseTo(
			zeroGap.panels[0]!.inner.height,
			3,
		)
	})

	it("LAYOUT.md §10: panel size FREEZES at gap=0 value when gapX < 0", () => {
		const zeroGap = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 4,
				panels: makePanels(1, 4),
				gapX: 0,
				containerWidth: 1500,
			})
		)
		const negativeGap = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 4,
				panels: makePanels(1, 4),
				gapX: -30,
				containerWidth: 1500,
			})
		)
		expect(negativeGap.panels[0]!.inner.width).toBeCloseTo(
			zeroGap.panels[0]!.inner.width,
			3,
		)
	})

	it("LAYOUT.md §10: extreme negative gapY grows canvas at top so all panels stay visible", () => {
		// With gapY = -120 and cellHeights ~64, naive cumulative
		// positioning puts later rows at negative y (off-canvas). The
		// solver should detect this and extend canvasH (+ shift the
		// grid origin) so every panel stays on-canvas.
		const spec = solveFacetLayout(
			baseline({
				rows: 5,
				cols: 1,
				panels: makePanels(5, 1),
				gapY: -120,
				containerHeight: 400,
			}),
		)
		for (const p of spec.panels) {
			expect(p.cell.y).toBeGreaterThanOrEqual(0)
			expect(p.cell.y).toBeLessThanOrEqual(spec.canvas.height)
		}
		// Canvas grew to accommodate (scroll triggers if it exceeds
		// container).
		expect(spec.canvas.height).toBeGreaterThan(400)
	})

	it("LAYOUT.md §10: moderate negative gapY does NOT grow canvas via ridgeline overflow", () => {
		// `minPanelPx: 0` forces fit mode so we isolate the ridgeline-
		// overflow growth path from the scroll-mode growth path. With
		// gapY = -20 and cellHeights >> 20, no row goes negative → no
		// canvas growth from the ridgeline branch.
		const spec = solveFacetLayout(
			baseline({
				rows: 5,
				cols: 1,
				panels: makePanels(5, 1),
				gapY: -20,
				containerHeight: 800,
				minPanelPx: 0,
			}),
		)
		// In fit mode with moderate negative gap, canvas matches the
		// container exactly — no ridgeline overflow growth.
		expect(spec.canvas.height).toBeCloseTo(800, 3)
	})

	it("negative gapX overlaps plot rects cumulatively", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 4,
				panels: makePanels(1, 4),
				gapX: -30,
				containerWidth: 1500,
			})
		)
		const plots = spec.panels.map((p) => p.inner).sort((a, b) => a.x - b.x)
		for (let i = 1; i < plots.length; i++) {
			const delta = plots[i]!.x - (plots[i - 1]!.x + plots[i - 1]!.width)
			expect(delta).toBeCloseTo(-30, 3)
		}
	})
})

describe("solveFacetLayout — shared axes", () => {
	it("only the bottom row reports showXTicks=true when shareX", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 3,
				cols: 2,
				panels: makePanels(3, 2),
				shareX: true,
			})
		)
		for (const p of spec.panels) {
			expect(p.showXTicks).toBe(p.row === 2)
		}
	})

	it("only the leftmost column reports showYTicks=true when shareY", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 3,
				panels: makePanels(2, 3),
				shareY: true,
			})
		)
		for (const p of spec.panels) {
			expect(p.showYTicks).toBe(p.col === 0)
		}
	})

	it("every panel reports showXTicks=true when shareX is false", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 3,
				cols: 2,
				panels: makePanels(3, 2),
				shareX: false,
			})
		)
		for (const p of spec.panels) {
			expect(p.showXTicks).toBe(true)
		}
	})

	it("under shareX, interior rows have smaller cell heights than bottom row", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 3,
				cols: 1,
				panels: makePanels(3, 1),
				shareX: true,
				containerHeight: 1200,
			})
		)
		const bottomRow = spec.panels.find((p) => p.row === 2)!
		const interior = spec.panels.find((p) => p.row === 0)!
		expect(interior.cell.height).toBeLessThan(bottomRow.cell.height)
		// The diff = the saved x-axis chrome.
		const diff = bottomRow.cell.height - interior.cell.height
		expect(diff).toBeGreaterThan(BASE_MARGIN.bottom / 2)
	})

	it("under shareY, interior cols have smaller cell widths than leftmost col", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 3,
				panels: makePanels(1, 3),
				shareY: true,
				containerWidth: 1200,
			})
		)
		const leftmost = spec.panels.find((p) => p.col === 0)!
		const interior = spec.panels.find((p) => p.col === 1)!
		expect(interior.cell.width).toBeLessThan(leftmost.cell.width)
		const diff = leftmost.cell.width - interior.cell.width
		expect(diff).toBeGreaterThan(BASE_MARGIN.left / 2)
	})

	it("under shareX, interior rows still have full inner.height (only chrome shrinks)", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 3,
				cols: 1,
				panels: makePanels(3, 1),
				shareX: true,
				containerHeight: 1200,
			})
		)
		const heights = new Set(spec.panels.map((p) => p.inner.height))
		expect(heights.size).toBe(1)
	})
})

describe("solveFacetLayout — shared titles", () => {
	const tt = { text: "Title", fontSize: 18, align: "center" as const }
	const xt = { text: "x", fontSize: 14, align: "center" as const }
	const yt = {
		text: "y",
		fontSize: 14,
		align: "center" as const,
		horizontal: false,
	}

	it("returns title=null when chartTitle not provided", () => {
		const spec = solveFacetLayout(baseline())
		expect(spec.title).toBeNull()
	})

	it("title.textAnchor reflects alignment", () => {
		const spec = solveFacetLayout(
			baseline({ chartTitle: { ...tt, align: "left" } })
		)
		expect(spec.title?.textAnchor).toBe("start")
		const spec2 = solveFacetLayout(
			baseline({ chartTitle: { ...tt, align: "right" } })
		)
		expect(spec2.title?.textAnchor).toBe("end")
	})

	it("title.x aligns to plot-grid span (left edge of leftmost panel inner)", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 3,
				panels: makePanels(1, 3),
				chartTitle: { ...tt, align: "left" },
			})
		)
		const leftmost = spec.panels.find((p) => p.col === 0)!
		expect(spec.title?.x).toBe(leftmost.inner.x)
	})

	it("title.x aligns to right edge of rightmost panel inner when align=right", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 3,
				panels: makePanels(1, 3),
				chartTitle: { ...tt, align: "right" },
			})
		)
		const rightmost = spec.panels.find((p) => p.col === 2)!
		expect(spec.title?.x).toBe(rightmost.inner.x + rightmost.inner.width)
	})

	it("x-title sits BELOW the bottom row's plot inner", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 1,
				panels: makePanels(2, 1),
				xTitle: xt,
			})
		)
		const bottomRow = spec.panels.find((p) => p.row === 1)!
		expect(spec.xTitle?.y).toBeGreaterThan(bottomRow.inner.y + bottomRow.inner.height)
	})

	it("y-title (rotated) has rotation=-90", () => {
		const spec = solveFacetLayout(baseline({ yTitle: yt }))
		expect(spec.yTitle?.rotation).toBe(-90)
	})

	it("y-title (horizontal) has rotation=0", () => {
		const spec = solveFacetLayout(
			baseline({ yTitle: { ...yt, horizontal: true } })
		)
		expect(spec.yTitle?.rotation).toBe(0)
	})

	// The "Adjust position" nudge moves ONLY the tick labels; a leftward
	// y-label nudge (negative dx) shifts the labels toward the title, so
	// the title-to-plot-edge distance must grow by the same amount to keep
	// the fixed title↔label gap. A rightward (inward) nudge leaves the
	// title put — it never chases labels toward the plot. Distances are
	// measured against the plot edge because the extra chrome can also
	// shrink the plot in fit mode (absolute positions shift too).
	it("y-title keeps its label gap under a leftward tick-label nudge", () => {
		const gapFrom = (spec: ReturnType<typeof solveFacetLayout>) =>
			spec.panels[0]!.inner.x - spec.yTitle!.x
		const without = solveFacetLayout(baseline({ yTitle: yt }))
		const nudged = solveFacetLayout(
			baseline({ yTitle: yt, yTickLabelDx: -20 })
		)
		expect(gapFrom(nudged)).toBeCloseTo(gapFrom(without) + 20, 1)

		const inward = solveFacetLayout(baseline({ yTitle: yt, yTickLabelDx: 20 }))
		expect(gapFrom(inward)).toBeCloseTo(gapFrom(without), 1)
	})

	// Longer tick marks inset the labels further from the spine (Axes.tsx
	// anchors y labels at `-(tick.length + 4)`), so the title must move out
	// by the same amount; a shorter tick never pulls the title inward.
	it("y-title gap grows with the tick-mark length", () => {
		const gapFrom = (spec: ReturnType<typeof solveFacetLayout>) =>
			spec.panels[0]!.inner.x - spec.yTitle!.x
		const panels = makePanels(1, 1, {
			yLabels: ["1,000,000", "2,000,000"],
			yLabelMaxWidthPx: 70,
		})
		const base = solveFacetLayout(baseline({ yTitle: yt, panels }))
		const longer = solveFacetLayout(
			baseline({ yTitle: yt, panels, yTickLength: 14 })
		)
		expect(gapFrom(longer)).toBeCloseTo(gapFrom(base) + 10, 1)
		const shorter = solveFacetLayout(
			baseline({ yTitle: yt, panels, yTickLength: 0 })
		)
		expect(gapFrom(shorter)).toBeCloseTo(gapFrom(base) - 4, 1)
	})

	it("x-title gap grows with the tick-mark length, never shrinks", () => {
		const xt = { text: "x", fontSize: 14, align: "center" as const }
		const gapFrom = (spec: ReturnType<typeof solveFacetLayout>) =>
			spec.xTitle!.y - (spec.panels[0]!.inner.y + spec.panels[0]!.inner.height)
		const base = solveFacetLayout(baseline({ xTitle: xt }))
		const longer = solveFacetLayout(baseline({ xTitle: xt, xTickLength: 14 }))
		expect(gapFrom(longer)).toBeCloseTo(gapFrom(base) + 10, 1)
		const shorter = solveFacetLayout(baseline({ xTitle: xt, xTickLength: 0 }))
		expect(gapFrom(shorter)).toBeCloseTo(gapFrom(base), 1)
	})

	// Mirror for the x-axis: labels nudged DOWN (positive dy) push the
	// x-title further below the plot's bottom edge.
	it("x-title keeps its label gap under a downward tick-label nudge", () => {
		const gapFrom = (spec: ReturnType<typeof solveFacetLayout>) => {
			const p = spec.panels[0]!
			return spec.xTitle!.y - (p.inner.y + p.inner.height)
		}
		const without = solveFacetLayout(baseline({ xTitle: xt }))
		const nudged = solveFacetLayout(
			baseline({ xTitle: xt, xTickLabelDy: 20 })
		)
		expect(gapFrom(nudged)).toBeCloseTo(gapFrom(without) + 20, 1)

		const inward = solveFacetLayout(
			baseline({ xTitle: xt, xTickLabelDy: -20 })
		)
		expect(gapFrom(inward)).toBeCloseTo(gapFrom(without), 1)
	})

	it("horizontal y-title reserves more left space than rotated", () => {
		const longYT = { ...yt, text: "Sales (USD millions)", horizontal: true }
		const specHorizontal = solveFacetLayout(baseline({ yTitle: longYT }))
		const specRotated = solveFacetLayout(
			baseline({ yTitle: { ...longYT, horizontal: false } })
		)
		const leftmostHoriz = specHorizontal.panels[0]!
		const leftmostRot = specRotated.panels[0]!
		// Horizontal y-title pushes plots rightward by the text width.
		expect(leftmostHoriz.inner.x).toBeGreaterThan(leftmostRot.inner.x)
	})

	// A ROTATED y-title reads bottom-to-top between the two ends of the
	// axis, so its alignment picks WHICH END the text reads from, against
	// the PANEL's plot span:
	//   left   → the start of the title sits at the panel FLOOR
	//   right  → the end of the title sits at the panel CEILING
	//   center → the title centers on the panel
	it("rotated y-title anchors per alignment (start=floor, end=ceiling)", () => {
		const panel = solveFacetLayout(baseline({ yTitle: yt })).panels[0]!
		const top = panel.inner.y
		const bottom = panel.inner.y + panel.inner.height

		const left = solveFacetLayout(baseline({ yTitle: { ...yt, align: "left" } }))
		expect(left.yTitle!.textAnchor).toBe("start")
		expect(left.yTitle!.y).toBeCloseTo(bottom, 1)

		const right = solveFacetLayout(baseline({ yTitle: { ...yt, align: "right" } }))
		expect(right.yTitle!.textAnchor).toBe("end")
		expect(right.yTitle!.y).toBeCloseTo(top, 1)

		const center = solveFacetLayout(baseline({ yTitle: { ...yt, align: "center" } }))
		expect(center.yTitle!.textAnchor).toBe("middle")
		expect(center.yTitle!.y).toBeCloseTo((top + bottom) / 2, 1)
	})

	// An UPRIGHT ("read horizontally") y-title reads left-to-right, so its
	// alignment does what align buttons do to a block of prose: it aligns the
	// WRAPPED LINES against each other. It never moves the title along the
	// axis — that always stays centered on the panel, and the Adjust-position
	// Y nudge is how a user parks it at the top or bottom.
	it("horizontal y-title centers on the panel for EVERY alignment", () => {
		const horiz = { ...yt, text: "Negotiated\nrates", horizontal: true }
		const panel = solveFacetLayout(baseline({ yTitle: horiz })).panels[0]!
		const mid = panel.inner.y + panel.inner.height / 2
		const ys = (["left", "center", "right"] as const).map(
			(align) =>
				solveFacetLayout(baseline({ yTitle: { ...horiz, align } })).yTitle!.y
		)
		// Same y for all three, and the two-line BLOCK straddles the middle:
		// the first baseline sits half a line-step above it.
		expect(ys[1]).toBeCloseTo(ys[0], 6)
		expect(ys[2]).toBeCloseTo(ys[0], 6)
		expect(ys[0]).toBeLessThan(mid)
		expect(ys[0]).toBeGreaterThan(mid - horiz.fontSize)
	})

	it("horizontal y-title alignment anchors the lines inside a FIXED box", () => {
		const horiz = {
			...yt,
			text: "A long title for\ndemonstration purposes",
			horizontal: true,
		}
		const rects = Object.fromEntries(
			(["left", "center", "right"] as const).map((align) => [
				align,
				solveFacetLayout(baseline({ yTitle: { ...horiz, align } })).yTitle!,
			])
		)
		expect(rects.left.textAnchor).toBe("start")
		expect(rects.center.textAnchor).toBe("middle")
		expect(rects.right.textAnchor).toBe("end")

		// The box is the same in all three: right edge against the tick
		// labels, extending one widest-line leftward. Only the anchor moves
		// within it, so the rendered ink occupies identical space.
		const blockWidth = estimateLongestLineWidth(horiz.text, horiz.fontSize)
		const rightEdge = rects.right.x
		expect(rects.left.x).toBeCloseTo(rightEdge - blockWidth, 6)
		expect(rects.center.x).toBeCloseTo(rightEdge - blockWidth / 2, 6)
	})
})

describe("solveFacetLayout — title position offsets", () => {
	// Per APPLICATION.md §6.4, title offsets are ASYMMETRIC:
	//   - TOWARD the plot: pure shift, no plot adjustment (title can
	//     overlap axes / plot as the user requests).
	//   - AWAY from the plot: outer reserve grows by |offset|, so the
	//     plot shrinks to give the title room. The title's on-canvas
	//     position stays put; what the user "sees" is the plot moving
	//     away (equivalent to a widened gap between title and plot).
	//
	// Toward direction by edge:
	//   - chart title (top edge): offsetY > 0 (down, into plot region)
	//   - subtitle: same as chart title
	//   - x-title (bottom edge): offsetY < 0 (up, into plot region)
	//   - y-title (left edge): offsetX > 0 (right, into plot region)
	const tt = { text: "Title", fontSize: 18, align: "center" as const }
	const st = { text: "Sub", fontSize: 14, align: "center" as const }
	const xt = { text: "x", fontSize: 14, align: "center" as const }
	const yt = {
		text: "y",
		fontSize: 14,
		align: "center" as const,
		horizontal: false,
	}

	it("LAYOUT.md §8 Phase 1: small POSITIVE y-title offsetX extends plot LEFT; title stays at natural x", () => {
		// Symmetric to x-title Phase 1: y-title moving toward plot
		// (positive offsetX) → plot's left edge moves LEFT to close
		// the gap. Title stays at natural screen x.
		const without = solveFacetLayout(baseline({ yTitle: yt }))
		const withOffset = solveFacetLayout(
			baseline({ yTitle: { ...yt, offsetX: 12 } }),
		)
		// Plot's left edge shifts LEFT by 12 → inner.x decreases by 12.
		expect(withOffset.panels[0]!.inner.x).toBe(
			without.panels[0]!.inner.x - 12,
		)
		// Inner width grows by 12 (plot extends into the natural left chrome).
		expect(withOffset.panels[0]!.inner.width).toBe(
			without.panels[0]!.inner.width + 12,
		)
		// Title's screen x unchanged (plot moved toward title; title stayed).
		expect(withOffset.yTitle!.x).toBeCloseTo(without.yTitle!.x, 1)
	})

	it("y-title offsetX away from plot preserves canvas size", () => {
		const without = solveFacetLayout(baseline({ yTitle: yt }))
		const withOffset = solveFacetLayout(
			baseline({ yTitle: { ...yt, offsetX: -20 } })
		)
		// Container is big enough to absorb the grow: canvas dims stay.
		expect(withOffset.canvas.width).toBe(without.canvas.width)
		expect(withOffset.canvas.height).toBe(without.canvas.height)
	})

	it("y-title offsetX away from plot shrinks plot.width and shifts plot.x", () => {
		const without = solveFacetLayout(baseline({ yTitle: yt }))
		const withOffset = solveFacetLayout(
			baseline({ yTitle: { ...yt, offsetX: -20 } })
		)
		// outerReserves.left grew by 20 — plot starts 20px further right
		// (left chrome got bigger) and is 20px narrower.
		expect(withOffset.panels[0]!.inner.x).toBe(
			without.panels[0]!.inner.x + 20
		)
		expect(withOffset.panels[0]!.inner.width).toBe(
			without.panels[0]!.inner.width - 20
		)
		// yTitle's on-canvas x is unchanged — plot moved away from it,
		// not the other way around.
		expect(withOffset.yTitle!.x).toBe(without.yTitle!.x)
	})

	it("LAYOUT.md §8 Phase 1: small NEGATIVE x-title offsetY extends plot DOWN; title stays at natural y", () => {
		// User moves the x-title toward the plot by a small amount.
		// The plot's bottom edge extends DOWN by |offsetY| (eating
		// into the natural BASE_MARGIN.bottom + bottomFloor chrome
		// area). Title stays at its natural screen position.
		const without = solveFacetLayout(baseline({ xTitle: xt }))
		const withNeg = solveFacetLayout(
			baseline({ xTitle: { ...xt, offsetY: -15 } }),
		)
		// Plot.top unchanged; plot height grows by 15.
		expect(withNeg.panels[0]!.inner.y).toBe(without.panels[0]!.inner.y)
		expect(withNeg.panels[0]!.inner.height).toBe(
			without.panels[0]!.inner.height + 15,
		)
		// Title's screen y unchanged.
		expect(withNeg.xTitle!.y).toBeCloseTo(without.xTitle!.y, 1)
	})

	it("LAYOUT.md §8 Phase 3: extreme NEGATIVE x-title offsetY clamps title at top AND shrinks plot from top", () => {
		// Phase 3 triggers when bottomGrow has clamped (Phase 2 maxed)
		// AND the title's desired y would clip the viewport top. The
		// solver should detect this and add to topGrow so the plot
		// ALSO shrinks from the top — keeping title + plot visually
		// separated rather than just overlapping.
		const without = solveFacetLayout(
			baseline({ xTitle: xt, containerHeight: 600 }),
		)
		const withExtremeNeg = solveFacetLayout(
			baseline({
				xTitle: { ...xt, offsetY: -800 },
				containerHeight: 600,
			}),
		)
		// Plot's top edge shifted DOWN (plot shrunk from top).
		expect(withExtremeNeg.panels[0]!.inner.y).toBeGreaterThan(
			without.panels[0]!.inner.y,
		)
		// Title clamped at the viewport top buffer.
		expect(withExtremeNeg.xTitle!.y).toBeLessThanOrEqual(50)
	})

	it("LAYOUT.md §8 Phase 2: large NEGATIVE x-title offsetY caps plot at viewport edge; title moves up over plot", () => {
		// With offsetY < -extensionRoom, plot's growth is clamped at
		// viewport-bottom-minus-buffer. The excess offset moves the
		// title UP into / above the plot area.
		const without = solveFacetLayout(
			baseline({ xTitle: xt, containerHeight: 600 }),
		)
		const withLargeNeg = solveFacetLayout(
			baseline({
				xTitle: { ...xt, offsetY: -300 },
				containerHeight: 600,
			}),
		)
		// Plot grew but is capped at the extension limit. With this
		// title's bottomFloor ~21 px, extensionRoom = BASE.bottom (64)
		// + bottomFloor (21) - VIEWPORT_BUFFER_PX (10) ≈ 75 px past natural.
		const growth =
			withLargeNeg.panels[0]!.inner.height - without.panels[0]!.inner.height
		expect(growth).toBeLessThanOrEqual(100) // capped, not unbounded (offsetY=-300)
		expect(growth).toBeGreaterThanOrEqual(40)
		// Title moved UP from natural position (Phase 2 / 3 effect).
		expect(withLargeNeg.xTitle!.y).toBeLessThan(without.xTitle!.y)
	})

	it("x-title offsetY away from plot SHRINKS the plot; xTitle stays at natural screen y (LAYOUT.md §8)", () => {
		// Per LAYOUT.md §8: positive offsetY (title moves "away" from
		// plot) keeps the title at its natural screen position; the
		// plot's bottom edge moves UP to give the offset its visual
		// effect. The canvas stays at container size — no growth.
		const without = solveFacetLayout(baseline({ xTitle: xt }))
		const withOffset = solveFacetLayout(
			baseline({ xTitle: { ...xt, offsetY: 15 } })
		)
		// Plot's top unchanged; height SHRINKS by 15.
		expect(withOffset.panels[0]!.inner.y).toBe(without.panels[0]!.inner.y)
		expect(withOffset.panels[0]!.inner.height).toBe(
			without.panels[0]!.inner.height - 15
		)
		// xTitle's screen-y stays the same (because plot shrunk by 15 AND
		// the formula adds +15 — the two cancel).
		expect(withOffset.xTitle!.y).toBe(without.xTitle!.y)
		// Canvas does NOT grow.
		expect(withOffset.canvas.height).toBe(without.canvas.height)
	})

	it("chart title offsetY toward plot shifts the title without altering plot.y", () => {
		const without = solveFacetLayout(baseline({ chartTitle: tt }))
		const withOffset = solveFacetLayout(
			baseline({ chartTitle: { ...tt, offsetY: 10 } })
		)
		expect(withOffset.panels[0]!.inner.y).toBe(without.panels[0]!.inner.y)
		expect(withOffset.title!.y).toBe(without.title!.y + 10)
	})

	it("chart title offsetY away from plot shrinks plot.height, title stays in place", () => {
		const without = solveFacetLayout(baseline({ chartTitle: tt }))
		const withOffset = solveFacetLayout(
			baseline({ chartTitle: { ...tt, offsetY: -10 } })
		)
		// outerReserves.top grew by 10 → plot.inner.y shifts DOWN by 10,
		// plot.inner.height shrinks by 10. Title's on-canvas y is
		// unchanged (the title cancels its own away-offset; the plot is
		// what visibly moves).
		expect(withOffset.panels[0]!.inner.y).toBe(
			without.panels[0]!.inner.y + 10
		)
		expect(withOffset.panels[0]!.inner.height).toBe(
			without.panels[0]!.inner.height - 10
		)
		expect(withOffset.title!.y).toBe(without.title!.y)
	})

	it("subtitle offsetY toward plot shifts the subtitle without altering plot.y", () => {
		const without = solveFacetLayout(
			baseline({ chartTitle: tt, chartSubtitle: st })
		)
		const withOffset = solveFacetLayout(
			baseline({
				chartTitle: tt,
				chartSubtitle: { ...st, offsetY: 7 },
			})
		)
		expect(withOffset.panels[0]!.inner.y).toBe(without.panels[0]!.inner.y)
		expect(withOffset.subtitle!.y).toBe(without.subtitle!.y + 7)
	})

	it("subtitle offsetY away from plot grows top reserve independently of title", () => {
		// Regression guard: only one of title/subtitle moves away; the
		// other's on-canvas position must NOT shift. The grow is the MAX
		// of titleAwayGrow and subtitleAwayGrow, but each title cancels
		// its OWN negative offset so the non-moving one stays put.
		const without = solveFacetLayout(
			baseline({ chartTitle: tt, chartSubtitle: st })
		)
		const withSubAway = solveFacetLayout(
			baseline({
				chartTitle: tt,
				chartSubtitle: { ...st, offsetY: -8 },
			})
		)
		// Subtitle's screen y is unchanged (cancels own -8).
		expect(withSubAway.subtitle!.y).toBe(without.subtitle!.y)
		// Title's screen y is unchanged (its own offset is 0; no grow
		// applied to its position).
		expect(withSubAway.title!.y).toBe(without.title!.y)
		// Plot shifts down 8 to give the subtitle room.
		expect(withSubAway.panels[0]!.inner.y).toBe(
			without.panels[0]!.inner.y + 8
		)
	})

	it("offsetX on a title shifts text by exactly the offset (no double-counting)", () => {
		// Regression guard: an early implementation applied the offset to
		// both the title's x AND the plot-edge anchor it was computed from,
		// double-counting the shift. Title x-shift must equal the offset.
		const without = solveFacetLayout(baseline({ chartTitle: tt }))
		const withOffset = solveFacetLayout(
			baseline({ chartTitle: { ...tt, offsetX: 8 } })
		)
		expect(withOffset.title!.x - without.title!.x).toBe(8)
	})
})

describe("solveFacetLayout — facet labels", () => {
	it("facet label x aligns to inner span", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 2,
				panels: makePanels(1, 2),
				facetLabel: { ...FACET_LABEL, align: "left" },
			})
		)
		for (const p of spec.panels) {
			expect(p.facetLabel?.x).toBe(p.inner.x)
			expect(p.facetLabel?.textAnchor).toBe("start")
		}
	})

	it("facet label sits ABOVE the panel's inner plot", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 1,
				panels: makePanels(2, 1),
				facetLabel: FACET_LABEL,
			})
		)
		for (const p of spec.panels) {
			expect(p.facetLabel!.y).toBeLessThan(p.inner.y)
		}
	})

	it("facet label is null when facetLabel input is omitted (single-panel case)", () => {
		const spec = solveFacetLayout(baseline({ facetLabel: undefined }))
		expect(spec.panels[0]?.facetLabel).toBeNull()
	})

	it("polar wrap: facet label drops down to hug the centered mark instead of the cell top", () => {
		const polar = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 4,
				panels: makePanels(1, 4),
				facetLabel: { ...FACET_LABEL, height: 16 },
				isPolar: true,
			})
		)
		const cartesian = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 4,
				panels: makePanels(1, 4),
				facetLabel: { ...FACET_LABEL, height: 16 },
			})
		)
		const p = polar.panels[0]!
		const markTop =
			p.inner.y + p.inner.height / 2 - Math.min(p.inner.width, p.inner.height) * 0.5
		// Hugs the mark's top edge, well below the cell-top band where the
		// cartesian label sits.
		expect(p.facetLabel!.y).toBeCloseTo(markTop - 8, 0)
		expect(p.facetLabel!.y).toBeGreaterThan(cartesian.panels[0]!.facetLabel!.y)
	})

	it("polar wrap: never pushes the facet label above its natural band position", () => {
		// Wide-but-short panels: the mark fills the height, so the natural
		// top-band position wins (no upward push).
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 1600,
				containerHeight: 200,
				rows: 1,
				cols: 2,
				panels: makePanels(1, 2),
				facetLabel: { ...FACET_LABEL, height: 16 },
				isPolar: true,
			})
		)
		const p = spec.panels[0]!
		const naturalY = p.cell.y + 16 * 0.75
		expect(p.facetLabel!.y).toBeGreaterThanOrEqual(naturalY - 0.001)
	})
})

describe("solveFacetLayout — fit-to-viewport mode", () => {
	it("minPanelPx=0 forces canvas to match container (no scroll, no overflow)", () => {
		// User-driven setting: when scrollMode='fit', the caller passes
		// minPanelPx=0 and the chart should fit the container regardless
		// of how many panels there are.
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 800,
				containerHeight: 600,
				rows: 10,
				cols: 1,
				panels: makePanels(10, 1),
				minPanelPx: 0,
			})
		)
		expect(spec.scroll).toBeNull()
		expect(spec.canvas.width).toBe(800)
		expect(spec.canvas.height).toBe(600)
	})

	it("minPanelPx=0 suppresses the label-overlap canvas floors (labels bunch; NO scroll)", () => {
		// Scroll is opt-in ("Allow scrolling" in Aesthetics → minPanelPx>0).
		// In fit mode, even panels with many WIDE categorical labels must
		// compress into the container — labels crowd/overlap rather than
		// silently growing the canvas past the container and scrolling.
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 800,
				containerHeight: 600,
				rows: 2,
				cols: 2,
				proportionalSizing: true,
				panels: makePanels(2, 2, {
					xLabels: Array.from({ length: 12 }, (_, i) => `category-${i}`),
					yLabels: Array.from({ length: 12 }, (_, i) => `level-${i}`),
					xLabelMaxWidthPx: 120,
					xWeight: 12,
					yWeight: 12,
				}),
				minPanelPx: 0,
			})
		)
		expect(spec.scroll).toBeNull()
		expect(spec.canvas.width).toBe(800)
		expect(spec.canvas.height).toBe(600)
	})

	it("minPanelPx>0 keeps the label-overlap floors (scroll mode honors them)", () => {
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 800,
				containerHeight: 600,
				rows: 2,
				cols: 2,
				proportionalSizing: true,
				panels: makePanels(2, 2, {
					xLabels: Array.from({ length: 12 }, (_, i) => `category-${i}`),
					xLabelMaxWidthPx: 120,
					xWeight: 12,
				}),
				minPanelPx: 200,
			})
		)
		// 12 wide labels per column × 2 cols cannot fit 800px — scroll mode
		// grows the canvas so the labels never overlap.
		expect(spec.canvas.width).toBeGreaterThan(800)
	})

	it("minPanelPx=0 still produces non-negative inner rects when cells are tiny", () => {
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 400,
				containerHeight: 300,
				rows: 8,
				cols: 1,
				panels: makePanels(8, 1),
				minPanelPx: 0,
			})
		)
		for (const p of spec.panels) {
			expect(p.inner.width).toBeGreaterThanOrEqual(0)
			expect(p.inner.height).toBeGreaterThanOrEqual(0)
		}
	})
})

describe("solveFacetLayout — proportional sizing and scroll", () => {
	it("emits scroll dims when natural canvas exceeds container", () => {
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 400,
				containerHeight: 300,
				rows: 1,
				cols: 5,
				panels: makePanels(1, 5),
				minPanelPx: 200,
			})
		)
		// 5 panels × 200px minimum = 1000px just for cells, plus chrome —
		// well beyond 400px container.
		expect(spec.scroll).not.toBeNull()
		expect(spec.canvas.width).toBeGreaterThan(spec.scroll!.width)
	})

	it("scroll dims equal the container dims (not the canvas)", () => {
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 400,
				containerHeight: 300,
				rows: 1,
				cols: 5,
				panels: makePanels(1, 5),
				minPanelPx: 200,
			})
		)
		expect(spec.scroll!.width).toBe(400)
		expect(spec.scroll!.height).toBe(300)
	})

	it("proportional sizing distributes ROW HEIGHTS by yWeight (1-col case)", () => {
		// 4 panels stacked in 1 column with yWeights [1, 2, 3, 6] (e.g.
		// dumbbelldat2 faceted by Facet with Group on Y). Heights should
		// be proportional: weight-6 panel ≈ 6× weight-1, weight-3 ≈ 3×.
		// The whole point of "size by category count" is that per-category
		// spacing stays constant across panels.
		const panels: SolverPanelInput[] = [1, 2, 3, 6].map((w, r) => ({
			key: `row-${r}`,
			row: r,
			col: 0,
			xLabels: [],
			yLabels: Array.from({ length: w }, (_, i) => `cat-${i}`),
			xLabelAngleDeg: 0,
			xLabelFontSize: 12,
			yLabelFontSize: 12,
			xWeight: 1,
			yWeight: w,
		}))
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 800,
				containerHeight: 1200,
				rows: 4,
				cols: 1,
				panels,
				proportionalSizing: true,
			})
		)
		const innerHs = spec.panels.map((p) => p.inner.height)
		// Per-category spacing should be roughly constant. Compute
		// height-per-yWeight for each panel and assert they're all close.
		const perCat = innerHs.map((h, i) => h / [1, 2, 3, 6][i]!)
		for (let i = 1; i < perCat.length; i++) {
			expect(perCat[i]!).toBeCloseTo(perCat[0]!, 1)
		}
		// And weight-6 panel really is much taller than weight-1.
		expect(innerHs[3]! / innerHs[0]!).toBeGreaterThan(4)
	})

	it("proportional sizing distributes COL WIDTHS by xWeight (1-row case)", () => {
		// 3 panels in a row with xWeights [1, 2, 6]. Widths proportional.
		const panels: SolverPanelInput[] = [1, 2, 6].map((w, c) => ({
			key: `col-${c}`,
			row: 0,
			col: c,
			xLabels: Array.from({ length: w }, (_, i) => `cat-${i}`),
			yLabels: [],
			xLabelAngleDeg: 0,
			xLabelFontSize: 12,
			yLabelFontSize: 12,
			xWeight: w,
			yWeight: 1,
		}))
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 1200,
				containerHeight: 600,
				rows: 1,
				cols: 3,
				panels,
				proportionalSizing: true,
			})
		)
		const innerWs = spec.panels.map((p) => p.inner.width)
		const perCat = innerWs.map((w, i) => w / [1, 2, 6][i]!)
		for (let i = 1; i < perCat.length; i++) {
			expect(perCat[i]!).toBeCloseTo(perCat[0]!, 1)
		}
		expect(innerWs[2]! / innerWs[0]!).toBeGreaterThan(4)
	})

	it("solver distributes by xWeight regardless of share-axis flags (caller pre-uniforms via full-dataset weights)", () => {
		// Post-LAYOUT-§6 design: the solver no longer special-cases
		// shareX / shareY. The caller (PlotCanvas) is responsible for
		// feeding uniform weights along the shared axis (via full-dataset
		// rows) so panels in the shared direction get identical weights
		// → distribution naturally uniform. Here we pass varying xWeights
		// (as if PlotCanvas had NOT done the uniformization) and confirm
		// the solver does the proportional split — i.e. the solver is
		// dumb about share-axes.
		const panels: SolverPanelInput[] = [1, 2, 6].map((w, c) => ({
			key: `col-${c}`,
			row: 0,
			col: c,
			xLabels: Array.from({ length: w }, (_, i) => `cat-${i}`),
			yLabels: [],
			xLabelAngleDeg: 0,
			xLabelFontSize: 12,
			yLabelFontSize: 12,
			xWeight: w,
			yWeight: 1,
		}))
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 1200,
				containerHeight: 600,
				rows: 1,
				cols: 3,
				panels,
				proportionalSizing: true,
				shareY: true, // ← no effect on weights now
			})
		)
		const innerWs = spec.panels.map((p) => p.inner.width)
		expect(innerWs[2]! / innerWs[0]!).toBeGreaterThan(4)
	})

	it("when caller pre-uniforms xWeights (simulating PlotCanvas under shareY), cols come out uniform", () => {
		// This is the post-LAYOUT-§6 mechanism: under shareY, PlotCanvas
		// computes xWeight from full-dataset rows → all panels see the
		// same xWeight → solver distribution is naturally uniform.
		const panels: SolverPanelInput[] = [0, 1, 2].map((_, c) => ({
			key: `col-${c}`,
			row: 0,
			col: c,
			xLabels: ["a", "b", "c"],
			yLabels: [],
			xLabelAngleDeg: 0,
			xLabelFontSize: 12,
			yLabelFontSize: 12,
			xWeight: 3, // ← uniform across panels (PlotCanvas behavior under shareY)
			yWeight: 1,
		}))
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 1200,
				containerHeight: 600,
				rows: 1,
				cols: 3,
				panels,
				proportionalSizing: true,
				shareY: true,
			})
		)
		const widths = new Set(spec.panels.map((p) => p.inner.width))
		expect(widths.size).toBe(1)
	})

	it("proportional row heights work under shareX (1-col case)", () => {
		// Regression guard for the original "1-col tall stack with
		// proportional row heights" feature. Default shareX=true; rows
		// should still distribute by yWeight (because PlotCanvas
		// uniforms WEIGHTS only on the shared axis, and shareX is the
		// X axis — leaves yWeight alone per panel).
		const panels: SolverPanelInput[] = [1, 2, 3, 6].map((w, r) => ({
			key: `row-${r}`,
			row: r,
			col: 0,
			xLabels: [],
			yLabels: Array.from({ length: w }, (_, i) => `cat-${i}`),
			xLabelAngleDeg: 0,
			xLabelFontSize: 12,
			yLabelFontSize: 12,
			xWeight: 1,
			yWeight: w,
		}))
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 800,
				containerHeight: 1200,
				rows: 4,
				cols: 1,
				panels,
				proportionalSizing: true,
				shareX: true,
			})
		)
		const heights = spec.panels.map((p) => p.inner.height)
		expect(heights[3]! / heights[0]!).toBeGreaterThan(4)
	})

	it("shareX leaves col widths free to vary by xWeight (axis-aware override is one-sided)", () => {
		// shareX shares the x-axis across rows — it should NOT affect
		// col widths. With xWeights [1, 6] in a 1-row layout, cols
		// should still distribute 1:6 even when shareX=true.
		const panels: SolverPanelInput[] = [1, 6].map((w, c) => ({
			key: `col-${c}`,
			row: 0,
			col: c,
			xLabels: Array.from({ length: w }, (_, i) => `cat-${i}`),
			yLabels: [],
			xLabelAngleDeg: 0,
			xLabelFontSize: 12,
			yLabelFontSize: 12,
			xWeight: w,
			yWeight: 1,
		}))
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 1200,
				containerHeight: 600,
				rows: 1,
				cols: 2,
				panels,
				proportionalSizing: true,
				shareX: true,
				shareY: false,
			})
		)
		const innerWs = spec.panels.map((p) => p.inner.width)
		// col 1 should be much wider than col 0 (weight 6 vs 1).
		expect(innerWs[1]! / innerWs[0]!).toBeGreaterThan(4)
	})

	it("proportionalSizing=false yields equal-sized panels regardless of weights", () => {
		// Same uneven yWeights as the prop-on test above, but the flag is
		// off — the solver must give every panel the same inner height
		// (regression guard so uniform mode keeps current behavior).
		const panels: SolverPanelInput[] = [1, 2, 3, 6].map((w, r) => ({
			key: `row-${r}`,
			row: r,
			col: 0,
			xLabels: [],
			yLabels: [],
			xLabelAngleDeg: 0,
			xLabelFontSize: 12,
			yLabelFontSize: 12,
			xWeight: 1,
			yWeight: w,
		}))
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 800,
				containerHeight: 1200,
				rows: 4,
				cols: 1,
				panels,
				proportionalSizing: false,
			})
		)
		const heights = new Set(spec.panels.map((p) => p.inner.height))
		expect(heights.size).toBe(1)
	})

	it("proportional sizing grows the natural canvas for high-weight panels", () => {
		const heavy = solveFacetLayout(
			baseline({
				containerWidth: 100,
				containerHeight: 100,
				rows: 1,
				cols: 2,
				panels: makePanels(1, 2, { xWeight: 50, yWeight: 50 }),
				proportionalSizing: true,
				minPxPerCategory: 20,
			})
		)
		const light = solveFacetLayout(
			baseline({
				containerWidth: 100,
				containerHeight: 100,
				rows: 1,
				cols: 2,
				panels: makePanels(1, 2, { xWeight: 1, yWeight: 1 }),
				proportionalSizing: true,
				minPxPerCategory: 20,
			})
		)
		expect(heavy.canvas.width).toBeGreaterThan(light.canvas.width)
	})
})

describe("solveFacetLayout — unmeasured render (0×0)", () => {
	it("returns sane positive canvas dims when container is 0×0", () => {
		const spec = solveFacetLayout(
			baseline({ containerWidth: 0, containerHeight: 0 })
		)
		expect(spec.canvas.width).toBeGreaterThan(0)
		expect(spec.canvas.height).toBeGreaterThan(0)
	})

	it("inner rects are non-negative when container is 0×0", () => {
		const spec = solveFacetLayout(
			baseline({ containerWidth: 0, containerHeight: 0 })
		)
		for (const p of spec.panels) {
			expect(p.inner.width).toBeGreaterThanOrEqual(0)
			expect(p.inner.height).toBeGreaterThanOrEqual(0)
		}
	})
})

describe("solveFacetLayout — title positioning vs tick labels", () => {
	it("y-title is positioned LEFT of the tick label area (no horizontal overlap)", () => {
		// User-reported: in a 6×1 bars-y chart with long categorical labels
		// ("Skateboarding", "Salsa Dancing"), the rotated y-title visually
		// landed on top of the tick labels. The solver must position the
		// y-title BEFORE the leftmost edge of the tick labels.
		const longLabels = ["Yoga", "Skateboarding", "Karaoke", "Knitting", "Salsa Dancing"]
		const panels: SolverPanelInput[] = Array.from({ length: 6 }, (_, i) => ({
			key: `p${i}`,
			row: i,
			col: 0,
			xLabels: [],
			yLabels: longLabels,
			xLabelAngleDeg: 0,
			xLabelFontSize: 12,
			yLabelFontSize: 12,
			xWeight: 5,
			yWeight: 5,
		}))
		const spec = solveFacetLayout({
			containerWidth: 700,
			containerHeight: 1200,
			rows: 6,
			cols: 1,
			panels,
			facetLabel: FACET_LABEL,
			yTitle: { text: "activity", fontSize: 14, align: "center", horizontal: false },
			xTitle: { text: "silliness_score", fontSize: 14, align: "center" },
			gapX: 30,
			gapY: 60,
			shareX: true,
			shareY: true,
			proportionalSizing: true,
		})
		const yTitle = spec.yTitle!
		// y-title is rotated -90°. Its rendered horizontal extent is roughly
		// [yTitle.x - fontSize/2, yTitle.x + fontSize/2].
		const titleRightEdge = yTitle.x + 14 / 2
		// Leftmost panel's plot x0 = leftmost edge of plot rect. Tick labels
		// render to the LEFT of this (right-anchored), with width = longest
		// label estimate (13 chars × 12px × 0.55 + 4 ≈ 90px).
		const leftmost = spec.panels[0]!
		const longestPx = 13 * 12 * 0.55 + 4
		const tickLabelsLeftEdge = leftmost.inner.x - longestPx - 6
		expect(titleRightEdge).toBeLessThanOrEqual(tickLabelsLeftEdge)
	})

	it("x-title sits BELOW every panel's plot rect AND below the last facet label", () => {
		const panels: SolverPanelInput[] = Array.from({ length: 6 }, (_, i) => ({
			key: `p${i}`,
			row: i,
			col: 0,
			xLabels: [],
			yLabels: ["Yoga", "Salsa Dancing"],
			xLabelAngleDeg: 0,
			xLabelFontSize: 12,
			yLabelFontSize: 12,
			xWeight: 2,
			yWeight: 2,
		}))
		const spec = solveFacetLayout({
			containerWidth: 700,
			containerHeight: 1200,
			rows: 6,
			cols: 1,
			panels,
			facetLabel: FACET_LABEL,
			xTitle: { text: "silliness_score", fontSize: 14, align: "center" },
			yTitle: { text: "activity", fontSize: 14, align: "center", horizontal: false },
			gapX: 30,
			gapY: 60,
			shareX: true,
			shareY: true,
			proportionalSizing: true,
		})
		for (const p of spec.panels) {
			expect(spec.xTitle!.y).toBeGreaterThan(p.inner.y + p.inner.height)
		}
		const lastPanel = spec.panels[spec.panels.length - 1]!
		expect(spec.xTitle!.y).toBeGreaterThan(lastPanel.facetLabel!.y)
	})
})

describe("solveFacetLayout — margin estimation flows through", () => {
	it("long y-axis tick labels grow the leftmost cell's chrome", () => {
		const shortLabels = solveFacetLayout(
			baseline({
				panels: makePanels(1, 1, { yLabels: ["1", "2", "3"] }),
			})
		)
		const longLabels = solveFacetLayout(
			baseline({
				panels: makePanels(1, 1, {
					yLabels: ["Cardiothoracic Surgery", "Family Medicine"],
				}),
			})
		)
		expect(longLabels.panels[0]!.inner.x).toBeGreaterThan(
			shortLabels.panels[0]!.inner.x
		)
	})

	it("rotated x-axis labels grow the bottom row's chrome", () => {
		const flat = solveFacetLayout(
			baseline({
				panels: makePanels(1, 1, {
					xLabels: ["a-long-category-name"],
					xLabelAngleDeg: 0,
				}),
			})
		)
		const tilted = solveFacetLayout(
			baseline({
				panels: makePanels(1, 1, {
					xLabels: ["a-long-category-name"],
					xLabelAngleDeg: 45,
				}),
			})
		)
		const flatHeight = flat.panels[0]!.inner.height
		const tiltedHeight = tilted.panels[0]!.inner.height
		expect(tiltedHeight).toBeLessThan(flatHeight)
	})

	it("each column sizes its own left chrome to its panel's labels (no global inflation)", () => {
		// Three panels in a row, one has long labels. Under shareY=OFF
		// (baseline default), each column has its OWN y-axis — so the
		// column with short labels reserves only the chrome its labels
		// need. A long label in col-2 should NOT inflate cols 0/1's chrome
		// (the previous "global floor" behavior wasted space).
		const panels: SolverPanelInput[] = [
			{
				key: "0-0",
				row: 0,
				col: 0,
				xLabels: [],
				yLabels: ["short"],
				xLabelAngleDeg: 0,
				xLabelFontSize: 12,
				yLabelFontSize: 12,
				xWeight: 1,
				yWeight: 1,
			},
			{
				key: "0-1",
				row: 0,
				col: 1,
				xLabels: [],
				yLabels: ["short"],
				xLabelAngleDeg: 0,
				xLabelFontSize: 12,
				yLabelFontSize: 12,
				xWeight: 1,
				yWeight: 1,
			},
			{
				key: "0-2",
				row: 0,
				col: 2,
				xLabels: [],
				yLabels: ["A REALLY LONG CATEGORY NAME THAT TAKES MUCH WIDTH"],
				xLabelAngleDeg: 0,
				xLabelFontSize: 12,
				yLabelFontSize: 12,
				xWeight: 1,
				yWeight: 1,
			},
		]
		const spec = solveFacetLayout(baseline({ rows: 1, cols: 3, panels }))
		const leftMargins = spec.panels.map((p) => p.inner.x - p.cell.x)
		// Leftmost col reserves BASE_MARGIN.left (holds the shared y-title
		// if any) plus its own label space — at least as much as an
		// interior col with the same labels.
		expect(leftMargins[0]!).toBeGreaterThanOrEqual(leftMargins[1]!)
		// Col 2's long label inflates its own chrome but NOT col 0's or 1's.
		expect(leftMargins[2]!).toBeGreaterThan(leftMargins[0]!)
		expect(leftMargins[2]!).toBeGreaterThan(leftMargins[1]!)
	})
})

describe("solveFacetLayout — pixel-precise panel size overrides", () => {
	it("panelWidthOverride sets every panel's inner.width to the exact value", () => {
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 2000,
				containerHeight: 600,
				rows: 1,
				cols: 4,
				panels: makePanels(1, 4),
				panelWidthOverride: 200,
			}),
		)
		for (const p of spec.panels) {
			expect(p.inner.width).toBeCloseTo(200, 3)
		}
	})

	it("panelHeightOverride sets every panel's inner.height to the exact value", () => {
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 800,
				containerHeight: 2000,
				rows: 4,
				cols: 1,
				panels: makePanels(4, 1),
				panelHeightOverride: 150,
			}),
		)
		for (const p of spec.panels) {
			expect(p.inner.height).toBeCloseTo(150, 3)
		}
	})

	it("panelHeightOverride + negative gap (ridgeline) sizes the canvas to the overlapped stack, not rows × panel", () => {
		// 4 × 242px panels pulled together by a −191px gap stack into far less
		// than four full panels. In fit mode with room in the container the
		// canvas must stay at the container — no scroll viewport. The floor
		// used to be rows × (panel + full x-axis chrome) with the gap clamped
		// to 0, which grew the canvas to ~2× the figure: scrollbars plus a
		// band of empty canvas under the last ridge.
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 1000,
				containerHeight: 700,
				rows: 4,
				cols: 1,
				panels: makePanels(4, 1),
				shareX: true,
				gapY: -191,
				panelHeightOverride: 242,
				minPanelPx: 0,
			}),
		)
		expect(spec.scroll).toBeNull()
		expect(spec.canvas.height).toBeCloseTo(700, 3)
		for (const p of spec.panels) {
			expect(p.inner.height).toBeCloseTo(242, 3)
		}
	})

	it("panelHeightOverride: a canvas that must grow ends at the laid-out grid's far edge", () => {
		// No chart / axis titles in the baseline, so the outer reserves are 0
		// and the canvas should be exactly the grid's extent — the last cell's
		// bottom edge — whether the rows overlap (ridgeline) or sit apart.
		// Interior rows under shareX carry a 4px spine reserve, not the full
		// x-axis band, so an estimate built from the bottom row's chrome
		// would leave empty canvas under the figure.
		for (const gapY of [-191, 0, 20]) {
			const spec = solveFacetLayout(
				baseline({
					containerWidth: 800,
					containerHeight: 200,
					rows: 4,
					cols: 1,
					panels: makePanels(4, 1),
					shareX: true,
					gapY,
					panelHeightOverride: 242,
					minPanelPx: 0,
				}),
			)
			expect(spec.scroll).not.toBeNull()
			const farEdge = Math.max(
				...spec.panels.map((p) => p.cell.y + p.cell.height),
			)
			expect(spec.canvas.height).toBeCloseTo(farEdge, 3)
		}
	})

	describe("row titles under ridgeline overlap", () => {
		// A 4-row ridgeline: 242px panels, −191px gap, so each row's plot
		// rect overlaps its neighbours and only the ~71px slice above its
		// own baseline is its alone. Row titles align within that slice.
		const ridge = (verticalAlign?: VerticalAlignment, gapY = -191) =>
			solveFacetLayout(
				baseline({
					containerWidth: 1000,
					containerHeight: 700,
					rows: 4,
					cols: 1,
					panels: makePanels(4, 1),
					shareX: true,
					gapY,
					panelHeightOverride: 242,
					minPanelPx: 0,
					rowHeaders: ["A", "B", "C", "D"].map((text) => ({
						text,
						fontSize: 14,
						align: "center" as const,
						verticalAlign,
					})),
				}),
			)
		const baselineOf = (spec: ReturnType<typeof solveFacetLayout>, row: number) => {
			const p = spec.panels.find((pp) => pp.row === row)!
			return p.inner.y + p.inner.height
		}

		it("default (middle) sits in the row's own slice, above its baseline and below the ridge above", () => {
			const spec = ridge()
			const step = baselineOf(spec, 1) - baselineOf(spec, 0)
			expect(step).toBeGreaterThan(0)
			expect(step).toBeLessThan(242)
			spec.rowHeaders.forEach((h, row) => {
				const own = baselineOf(spec, row)
				expect(h.y).toBeCloseTo(own - step / 2, 3)
				if (row > 0) expect(h.y).toBeGreaterThan(baselineOf(spec, row - 1))
				expect(h.verticalAnchor).toBe("middle")
			})
		})

		it("bottom sits on the ridge's baseline; top hangs just under the ridge above", () => {
			const bottom = ridge("bottom")
			bottom.rowHeaders.forEach((h, row) => {
				expect(h.y).toBeCloseTo(baselineOf(bottom, row), 3)
				expect(h.verticalAnchor).toBe("bottom")
			})
			const top = ridge("top")
			const step = baselineOf(top, 1) - baselineOf(top, 0)
			top.rowHeaders.forEach((h, row) => {
				expect(h.y).toBeCloseTo(baselineOf(top, row) - step, 3)
				expect(h.verticalAnchor).toBe("top")
			})
		})

		it("a gap that leaves the plot rects apart keeps the full-rect placement", () => {
			const spec = ridge(undefined, 20)
			spec.rowHeaders.forEach((h, row) => {
				const p = spec.panels.find((pp) => pp.row === row)!
				expect(h.y).toBeCloseTo(p.inner.y + p.inner.height / 2, 3)
				expect(h.verticalAnchor).toBe("middle")
			})
		})
	})

	it("panelWidthOverride: a canvas that must grow ends at the laid-out grid's right edge", () => {
		for (const gapX of [-120, 0, 30]) {
			const spec = solveFacetLayout(
				baseline({
					containerWidth: 300,
					containerHeight: 600,
					rows: 1,
					cols: 4,
					panels: makePanels(1, 4),
					shareY: true,
					gapX,
					panelWidthOverride: 200,
					minPanelPx: 0,
				}),
			)
			expect(spec.scroll).not.toBeNull()
			const farEdge = Math.max(
				...spec.panels.map((p) => p.cell.x + p.cell.width),
			)
			expect(spec.canvas.width).toBeCloseTo(farEdge, 3)
		}
	})

	it("canvas grows + emits scroll when override > container", () => {
		// 4 cols × 500px wide = 2000+ chrome, but container is only 800.
		// Canvas should grow; scroll wrapper appears.
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 800,
				containerHeight: 600,
				rows: 1,
				cols: 4,
				panels: makePanels(1, 4),
				panelWidthOverride: 500,
			}),
		)
		expect(spec.canvas.width).toBeGreaterThan(800)
		expect(spec.scroll).not.toBeNull()
		expect(spec.scroll!.width).toBe(800)
	})

	it("override overrides proportional sizing", () => {
		// Even with proportional + varying weights, the override wins.
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 2000,
				containerHeight: 600,
				rows: 1,
				cols: 3,
				panels: [1, 2, 6].map((w, c) => ({
					key: `col-${c}`,
					row: 0,
					col: c,
					xLabels: Array.from({ length: w }, (_, i) => `${i}`),
					yLabels: [],
					xLabelAngleDeg: 0,
					xLabelFontSize: 12,
					yLabelFontSize: 12,
					xWeight: w,
					yWeight: 1,
				})),
				proportionalSizing: true,
				panelWidthOverride: 250,
			}),
		)
		const widths = new Set(spec.panels.map((p) => p.inner.width.toFixed(3)))
		expect(widths.size).toBe(1)
		expect(spec.panels[0]!.inner.width).toBeCloseTo(250, 3)
	})

	it("null override falls back to auto distribution (regression guard)", () => {
		const spec = solveFacetLayout(
			baseline({
				containerWidth: 1200,
				containerHeight: 600,
				rows: 1,
				cols: 3,
				panels: makePanels(1, 3),
				panelWidthOverride: null,
			}),
		)
		// Should auto-distribute. No assertion on exact value; just confirm
		// it doesn't crash and produces positive widths.
		for (const p of spec.panels) {
			expect(p.inner.width).toBeGreaterThan(0)
		}
	})
})

describe("solveFacetLayout — 10px viewport buffer (LAYOUT.md §8)", () => {
	const tt = { text: "Title", fontSize: 18, align: "center" as const }
	const xt = { text: "x", fontSize: 14, align: "center" as const }

	it("chart title with extreme negative offsetY clamps to top buffer", () => {
		// User offsets title way off the top of the canvas. Without the
		// clamp it would render at negative y (clipping into the
		// browser's SVG bounds). With the clamp it sits at
		// BUFFER + ascender ≈ 10 + 14 = ~24 px from the top.
		const spec = solveFacetLayout(
			baseline({
				chartTitle: { ...tt, offsetY: -10000 },
			}),
		)
		expect(spec.title!.y).toBeGreaterThanOrEqual(10) // at least the buffer
		expect(spec.title!.y).toBeLessThan(50) // close to the top edge
	})

	it("chart title with extreme positive offsetY clamps to bottom buffer", () => {
		const spec = solveFacetLayout(
			baseline({
				chartTitle: { ...tt, offsetY: 100000 },
				containerHeight: 600,
			}),
		)
		// Baseline + descender <= canvasH - BUFFER.
		expect(spec.title!.y).toBeLessThanOrEqual(spec.canvas.height - 10)
	})

	it("x-title with extreme positive offsetY clamps to bottom buffer", () => {
		const spec = solveFacetLayout(
			baseline({
				xTitle: { ...xt, offsetY: 100000 },
				containerHeight: 600,
			}),
		)
		// x-title baseline + descender <= canvasH - BUFFER
		expect(spec.xTitle!.y).toBeLessThanOrEqual(spec.canvas.height - 10)
	})

	it("y-title rotated with extreme negative offsetX clamps to left buffer", () => {
		const spec = solveFacetLayout(
			baseline({
				yTitle: {
					text: "y",
					fontSize: 14,
					align: "center" as const,
					horizontal: false,
					offsetX: -10000,
				},
				containerWidth: 800,
			}),
		)
		// Rotated text bbox left = center.x - fontSize/2. Clamped so
		// left edge >= BUFFER → center.x >= BUFFER + fontSize/2 = 17.
		expect(spec.yTitle!.x).toBeGreaterThanOrEqual(10)
	})

	it("normal layouts (no extreme offset) unaffected by buffer clamp", () => {
		const without = solveFacetLayout(baseline({ chartTitle: tt }))
		const withClamp = solveFacetLayout(
			baseline({ chartTitle: { ...tt, offsetY: 0 } }),
		)
		// Identical positions — buffer is a no-op for sane offsets.
		expect(withClamp.title!.y).toBeCloseTo(without.title!.y, 3)
	})
})

describe("solveFacetLayout — grid mode header strips", () => {
	it("emits column header rects above row 0, one per column", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 2,
				panels: makePanels(2, 2),
				columnHeaders: [
					{
						text: "2024",
						fontSize: 13,
						align: "center" as const,
						offsetX: 0,
						offsetY: 0,
					},
					{
						text: "2025",
						fontSize: 13,
						align: "center" as const,
						offsetX: 0,
						offsetY: 0,
					},
				],
			})
		)
		expect(spec.columnHeaders).toHaveLength(2)
		expect(spec.columnHeaders[0]!.text).toBe("2024")
		expect(spec.columnHeaders[1]!.text).toBe("2025")
		// Column 0's header sits above col-0's cell.
		const col0Panel = spec.panels.find((p) => p.col === 0 && p.row === 0)!
		expect(spec.columnHeaders[0]!.y).toBeLessThan(col0Panel.cell.y)
		// Column 0's header x aligns with the horizontal center of col 0's
		// INNER rect (where the plot actually sits), not the cell center —
		// asymmetric chrome (e.g. wider left chrome for the y-axis) would
		// otherwise put the header off-axis from the plot.
		const col0InnerCenter = col0Panel.inner.x + col0Panel.inner.width / 2
		expect(spec.columnHeaders[0]!.x).toBeCloseTo(col0InnerCenter, 0)
	})

	it("emits row header rects left of col 0, one per row", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 2,
				panels: makePanels(2, 2),
				rowHeaders: [
					{
						text: "N",
						fontSize: 13,
						align: "center" as const,
						offsetX: 0,
						offsetY: 0,
					},
					{
						text: "S",
						fontSize: 13,
						align: "center" as const,
						offsetX: 0,
						offsetY: 0,
					},
				],
			})
		)
		expect(spec.rowHeaders).toHaveLength(2)
		expect(spec.rowHeaders[0]!.text).toBe("N")
		expect(spec.rowHeaders[1]!.text).toBe("S")
		// Row 0's header sits left of col-0-row-0's cell.
		const row0Panel = spec.panels.find((p) => p.col === 0 && p.row === 0)!
		expect(spec.rowHeaders[0]!.x).toBeLessThan(row0Panel.cell.x)
	})

	it("draws the shared y-title outside (left of) the row header strip", () => {
		const rowHeaders = [
			{ text: "North", fontSize: 13, align: "center" as const },
			{ text: "South", fontSize: 13, align: "center" as const },
		]
		const yTitle = { text: "Revenue", fontSize: 12, align: "center" as const }
		for (const horizontal of [false, true]) {
			const spec = solveFacetLayout(
				baseline({
					rows: 2,
					cols: 2,
					panels: makePanels(2, 2),
					rowHeaders,
					rowHeaderWidth: 80,
					yTitle: { ...yTitle, horizontal },
				})
			)
			const header = spec.rowHeaders[0]!
			const stripLeft = header.x - header.width / 2
			const t = spec.yTitle!
			// Rotated: anchor is the title's center; horizontal: anchor is
			// the block's center (align "center"). Either way the whole title
			// ends left of the strip and stays on-canvas.
			const titleRight = horizontal
				? t.x + estimateLongestLineWidth("Revenue", 12) / 2
				: t.x + 6
			expect(titleRight).toBeLessThanOrEqual(stripLeft)
			expect(t.x).toBeGreaterThan(0)
		}
	})

	it("aligns a quantitative-y row header to the plot edges (no inset)", () => {
		// Quantitative y (empty yLabels) lands its extreme ticks at the plot
		// edges, so top/bottom sit exactly at the inner rect's top/bottom and
		// every header is centred on its y (matches the y-tick label baseline).
		const rowHeaderFor = (verticalAlign: "top" | "middle" | "bottom") =>
			solveFacetLayout(
				baseline({
					rows: 2,
					cols: 2,
					panels: makePanels(2, 2), // yLabels: [] → quantitative
					rowHeaders: [
						{ text: "N", fontSize: 13, align: "center", verticalAlign },
						{ text: "S", fontSize: 13, align: "center", verticalAlign },
					],
				})
			).rowHeaders[0]!
		const top = rowHeaderFor("top")
		const middle = rowHeaderFor("middle")
		const bottom = rowHeaderFor("bottom")
		const row0Inner = solveFacetLayout(
			baseline({ rows: 2, cols: 2, panels: makePanels(2, 2) })
		).panels.find((p) => p.col === 0 && p.row === 0)!.inner

		expect(top.y).toBeCloseTo(row0Inner.y, 0)
		expect(middle.y).toBeCloseTo(row0Inner.y + row0Inner.height / 2, 0)
		expect(bottom.y).toBeCloseTo(row0Inner.y + row0Inner.height, 0)
		// Centred on the tick position, like the y-tick labels themselves.
		expect(top.verticalAnchor).toBe("middle")
		expect(middle.verticalAnchor).toBe("middle")
		expect(bottom.verticalAnchor).toBe("middle")
	})

	it("insets a categorical-y row header to the extreme category labels", () => {
		// A categorical y-axis (scalePoint, padding 0.5) places its N labels
		// half a step (height / 2N) inside each plot edge. Top/bottom-aligned
		// row titles must land on those extreme labels, not the plot edge — so
		// the title reads level with the top-most / bottom-most category label.
		const cats = ["Other", "Cardiology", "Oncology", "Immunology", "Rare"]
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 1,
				panels: makePanels(2, 1, { yLabels: cats }),
				rowHeaders: [
					{ text: "N", fontSize: 13, align: "center", verticalAlign: "top" },
					{ text: "S", fontSize: 13, align: "center", verticalAlign: "top" },
				],
			})
		)
		const specBottom = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 1,
				panels: makePanels(2, 1, { yLabels: cats }),
				rowHeaders: [
					{ text: "N", fontSize: 13, align: "center", verticalAlign: "bottom" },
					{ text: "S", fontSize: 13, align: "center", verticalAlign: "bottom" },
				],
			})
		)
		const inner = spec.panels.find((p) => p.row === 0 && p.col === 0)!.inner
		const expectedInset = inner.height / (2 * cats.length)
		// Top row header sits half a step below the plot's top edge.
		expect(spec.rowHeaders[0]!.y).toBeCloseTo(inner.y + expectedInset, 0)
		// Bottom-aligned header sits half a step above the plot's bottom edge.
		expect(specBottom.rowHeaders[0]!.y).toBeCloseTo(
			inner.y + inner.height - expectedInset,
			0
		)
		expect(expectedInset).toBeGreaterThan(1)
	})

	it("combines per-panel facetLabel bands with a column-header strip (hide-empty grid mode)", () => {
		// Grid mode historically passed EITHER facetLabel OR strip headers,
		// never both. Hide-empty-panels compaction passes one surviving strip
		// PLUS per-panel labels (the panel titles carry the compacted
		// dimension's value) — prove the two bands reserve space independently.
		const facetLabel: FacetLabelInput = {
			fontSize: 11,
			height: 20,
			align: "center",
		}
		const columnHeaderHeight = 20
		const header = (text: string) => ({
			text,
			fontSize: 13,
			align: "center" as const,
			offsetX: 0,
			offsetY: 0,
		})
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 3,
				panels: makePanels(2, 3),
				facetLabel,
				columnHeaders: [header("x"), header("y"), header("z")],
				columnHeaderHeight,
			})
		)
		expect(spec.columnHeaders).toHaveLength(3)
		// Every panel keeps its per-panel label despite the strip.
		for (const p of spec.panels) {
			expect(p.facetLabel).not.toBeNull()
		}
		const row0 = spec.panels.filter((p) => p.row === 0)
		expect(row0).toHaveLength(3)
		for (const p of row0) {
			// Both bands are reserved above the plot rect.
			expect(p.inner.y).toBeGreaterThanOrEqual(
				columnHeaderHeight + facetLabel.height
			)
			// The per-panel label sits BELOW the column-header strip — the
			// bands stack, they don't overlap.
			expect(p.facetLabel!.y).toBeGreaterThan(spec.columnHeaders[p.col]!.y)
		}
	})

	it("when columnHeaders is undefined or empty, spec.columnHeaders is an empty array", () => {
		const spec = solveFacetLayout(baseline({ rows: 1, cols: 1 }))
		expect(spec.columnHeaders).toEqual([])
		expect(spec.rowHeaders).toEqual([])
	})

	it("polar single-column: row header hugs the pie's left edge instead of the far-left strip", () => {
		const header = {
			text: "Watermelon",
			fontSize: 13,
			align: "center" as const,
			offsetX: 0,
			offsetY: 0,
		}
		const polar = solveFacetLayout(
			baseline({
				rows: 4,
				cols: 1,
				panels: makePanels(4, 1),
				isPolar: true,
				rowHeaders: [header, header, header, header],
			})
		)
		const cartesian = solveFacetLayout(
			baseline({
				rows: 4,
				cols: 1,
				panels: makePanels(4, 1),
				rowHeaders: [header, header, header, header],
			})
		)
		const p0 = polar.panels.find((p) => p.row === 0)!
		const markLeft =
			p0.inner.x + p0.inner.width / 2 - Math.min(p0.inner.width, p0.inner.height) * 0.5
		// Right-anchored just outside the mark's bounding box, not centered
		// in the fixed left strip.
		expect(polar.rowHeaders[0]!.textAnchor).toBe("end")
		expect(polar.rowHeaders[0]!.x).toBeCloseTo(markLeft - 8, 0)
		// Materially closer to the pie than the cartesian strip-band position.
		expect(polar.rowHeaders[0]!.x).toBeGreaterThan(cartesian.rowHeaders[0]!.x)
	})

	it("polar single-row: column header drops down to hug the pie's top edge", () => {
		const header = {
			text: "Boiled",
			fontSize: 13,
			align: "center" as const,
			offsetX: 0,
			offsetY: 0,
		}
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 3,
				panels: makePanels(1, 3),
				isPolar: true,
				columnHeaders: [header, header, header],
			})
		)
		const p0 = spec.panels.find((p) => p.col === 0)!
		const markTop =
			p0.inner.y + p0.inner.height / 2 - Math.min(p0.inner.width, p0.inner.height) * 0.5
		// Header centered on the mark, pulled down to just above its top edge.
		expect(spec.columnHeaders[0]!.y).toBeCloseTo(markTop - 8, 0)
		// Below the grid's top reserve (where a cartesian header would sit).
		expect(spec.columnHeaders[0]!.y).toBeGreaterThan(p0.cell.y)
	})

	it("polar multi-column / multi-row keeps the default strip-band header position", () => {
		const header = {
			text: "x",
			fontSize: 13,
			align: "center" as const,
			offsetX: 0,
			offsetY: 0,
		}
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 2,
				panels: makePanels(2, 2),
				isPolar: true,
				rowHeaders: [header, header],
				columnHeaders: [header, header],
			})
		)
		// Multi-column: row headers stay middle-anchored in the strip band.
		expect(spec.rowHeaders[0]!.textAnchor).toBe("middle")
		// Multi-row: column header stays above its cell, not inside the panel.
		const col0 = spec.panels.find((p) => p.col === 0 && p.row === 0)!
		expect(spec.columnHeaders[0]!.y).toBeLessThan(col0.cell.y)
	})
})

describe("solveFacetLayout — polar (radar / pie) cell chrome", () => {
	const xt = { text: "x", fontSize: 14, align: "center" as const }
	const yt = {
		text: "y",
		fontSize: 14,
		align: "center" as const,
		horizontal: false,
	}

	it("collapses cell chrome to POLAR_MARGIN on every side when no shared axis titles", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 2,
				panels: makePanels(2, 2),
				isPolar: true,
			})
		)
		// Bottom-row panel's chrome below inner = cellMargin.bottom = POLAR_MARGIN.bottom
		const bottomPanel = spec.panels.find((p) => p.row === 1 && p.col === 0)!
		const innerBottomToCellBottom =
			bottomPanel.cell.y + bottomPanel.cell.height - (bottomPanel.inner.y + bottomPanel.inner.height)
		expect(innerBottomToCellBottom).toBe(POLAR_MARGIN.bottom)
		// Leftmost-col panel's chrome left of inner = cellMargin.left + facet label gap
		const leftPanel = spec.panels.find((p) => p.col === 0 && p.row === 0)!
		const innerLeftToCellLeft = leftPanel.inner.x - leftPanel.cell.x
		expect(innerLeftToCellLeft).toBe(POLAR_MARGIN.left)
	})

	it("polar panels are larger than cartesian panels in the same container", () => {
		const polar = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 2,
				panels: makePanels(2, 2),
				isPolar: true,
			})
		)
		const cartesian = solveFacetLayout(
			baseline({ rows: 2, cols: 2, panels: makePanels(2, 2) })
		)
		const polarInner = polar.panels[0]!.inner
		const cartInner = cartesian.panels[0]!.inner
		// Saved horizontal chrome: (BASE.left - POLAR.left) + (BASE.right - POLAR.right) per col.
		expect(polarInner.width).toBeGreaterThan(cartInner.width)
		expect(polarInner.height).toBeGreaterThan(cartInner.height)
	})

	it("polar with shared x-title keeps full BASE_MARGIN.bottom (so title fits)", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 2,
				panels: makePanels(1, 2),
				isPolar: true,
				xTitle: xt,
			})
		)
		const p = spec.panels[0]!
		const innerBottomToCellBottom =
			p.cell.y + p.cell.height - (p.inner.y + p.inner.height)
		// Bottom keeps BASE_MARGIN (plus any bottomFloor delta) when xTitle is set.
		expect(innerBottomToCellBottom).toBeGreaterThanOrEqual(BASE_MARGIN.bottom)
		// Left still drops to POLAR_MARGIN because no yTitle.
		expect(p.inner.x - p.cell.x).toBe(POLAR_MARGIN.left)
	})

	it("polar with shared y-title keeps full BASE_MARGIN.left (so title fits)", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 2,
				panels: makePanels(1, 2),
				isPolar: true,
				yTitle: yt,
			})
		)
		// Leftmost col carries the y-title chrome; both panels share its full
		// horizontal reserve via the per-col chrome uniformity rule.
		const left = spec.panels.find((p) => p.col === 0)!
		expect(left.inner.x - left.cell.x).toBeGreaterThanOrEqual(BASE_MARGIN.left)
		// Bottom still drops to POLAR_MARGIN because no xTitle (the bottom row
		// is also the only row, so it carries the full bottom chrome).
		const bottomChrome =
			left.cell.y + left.cell.height - (left.inner.y + left.inner.height)
		expect(bottomChrome).toBe(POLAR_MARGIN.bottom)
	})

	it("isPolar undefined / false preserves existing cartesian chrome", () => {
		const polarOff = solveFacetLayout(
			baseline({ rows: 2, cols: 2, panels: makePanels(2, 2) })
		)
		const explicitFalse = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 2,
				panels: makePanels(2, 2),
				isPolar: false,
			})
		)
		expect(explicitFalse.panels[0]!.inner.width).toBe(
			polarOff.panels[0]!.inner.width
		)
		expect(explicitFalse.panels[0]!.inner.height).toBe(
			polarOff.panels[0]!.inner.height
		)
		// And a sanity check that cartesian cells still apply BASE_MARGIN.left.
		const p = polarOff.panels.find((pp) => pp.col === 0)!
		expect(p.inner.x - p.cell.x).toBeGreaterThanOrEqual(BASE_MARGIN.left)
	})
})

describe("solveFacetLayout — fixed aspect ratio", () => {
	const innerOf = (spec: ReturnType<typeof solveFacetLayout>) =>
		spec.panels[0]!.inner

	it("1:1 in a wide container: width shrinks to match height", () => {
		const free = innerOf(solveFacetLayout(baseline()))
		const spec = solveFacetLayout(baseline({ aspectRatio: 1 }))
		const inner = innerOf(spec)
		expect(inner.width).toBeCloseTo(inner.height, 5)
		// The wide container's height was the binding dimension.
		expect(inner.height).toBeCloseTo(free.height, 5)
		expect(inner.width).toBeLessThan(free.width)
	})

	it("1:1 in a tall container: height shrinks to match width", () => {
		const tall = { containerWidth: 400, containerHeight: 900 }
		const free = innerOf(solveFacetLayout(baseline(tall)))
		const inner = innerOf(
			solveFacetLayout(baseline({ ...tall, aspectRatio: 1 }))
		)
		expect(inner.width).toBeCloseTo(inner.height, 5)
		expect(inner.width).toBeCloseTo(free.width, 5)
		expect(inner.height).toBeLessThan(free.height)
	})

	it("applies the ratio to EVERY panel of a faceted grid (2:3 → h = w·2/3)", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 2,
				panels: makePanels(2, 2),
				aspectRatio: 2 / 3,
			})
		)
		expect(spec.panels).toHaveLength(4)
		for (const p of spec.panels) {
			expect(p.inner.height).toBeCloseTo((p.inner.width * 2) / 3, 5)
		}
	})

	it("ratio wins over pixel panel overrides", () => {
		const inner = innerOf(
			solveFacetLayout(
				baseline({
					aspectRatio: 1,
					panelWidthOverride: 300,
					panelHeightOverride: 100,
				})
			)
		)
		expect(inner.width).toBeCloseTo(inner.height, 5)
		expect(inner.height).not.toBeCloseTo(100, 0)
		// Guard against a half-normalized input (e.g. only the height
		// override nulled): must match the no-override aspect solve exactly.
		const noOverrides = innerOf(solveFacetLayout(baseline({ aspectRatio: 1 })))
		expect(inner.width).toBeCloseTo(noOverrides.width, 5)
		expect(inner.height).toBeCloseTo(noOverrides.height, 5)
	})

	it("ratio wins over proportional sizing weights", () => {
		const panels = makePanels(1, 2)
		// Unequal weights would give unequal columns without the ratio.
		const weighted = panels.map((p, i) => ({ ...p, xWeight: i === 0 ? 1 : 3 }))
		const spec = solveFacetLayout(
			baseline({
				cols: 2,
				panels: weighted,
				proportionalSizing: true,
				aspectRatio: 1,
			})
		)
		const [a, b] = spec.panels
		expect(a!.inner.width).toBeCloseTo(b!.inner.width, 5)
		expect(a!.inner.width).toBeCloseTo(a!.inner.height, 5)
	})

	it("ratio wins over scroll-mode panel minimums (no blank scroll canvas)", () => {
		// Small container + minPanelPx would normally grow the canvas and
		// emit scroll; with a fixed ratio the panels shrink to fit instead.
		const small = { containerWidth: 400, containerHeight: 300 }
		const spec = solveFacetLayout(
			baseline({ ...small, minPanelPx: 600, aspectRatio: 1 })
		)
		expect(spec.scroll).toBeNull()
		expect(spec.canvas.width).toBe(400)
		expect(spec.canvas.height).toBe(300)
		const inner = spec.panels[0]!.inner
		expect(inner.width).toBeCloseTo(inner.height, 5)
	})

	it("absent / non-positive aspectRatio is a no-op", () => {
		const free = solveFacetLayout(baseline())
		const zero = solveFacetLayout(baseline({ aspectRatio: 0 }))
		const nul = solveFacetLayout(baseline({ aspectRatio: null }))
		const neg = solveFacetLayout(baseline({ aspectRatio: -1 }))
		expect(zero).toEqual(free)
		expect(nul).toEqual(free)
		expect(neg).toEqual(free)
	})

	it("centers the shrunk grid: the panel shifts right by half the width reduction", () => {
		const free = solveFacetLayout(baseline())
		const spec = solveFacetLayout(baseline({ aspectRatio: 1 }))
		const freeInner = free.panels[0]!.inner
		const inner = spec.panels[0]!.inner
		// Wide container → width shrank; the freed pixels split evenly.
		const reduction = freeInner.width - inner.width
		expect(reduction).toBeGreaterThan(0)
		expect(inner.x - freeInner.x).toBeCloseTo(reduction / 2, 5)
		// The unshrunk axis doesn't move.
		expect(inner.y).toBeCloseTo(freeInner.y, 5)
	})

	it("centers vertically in a tall container", () => {
		const tall = { containerWidth: 400, containerHeight: 900 }
		const free = solveFacetLayout(baseline(tall))
		const spec = solveFacetLayout(baseline({ ...tall, aspectRatio: 1 }))
		const freeInner = free.panels[0]!.inner
		const inner = spec.panels[0]!.inner
		const reduction = freeInner.height - inner.height
		expect(reduction).toBeGreaterThan(0)
		expect(inner.y - freeInner.y).toBeCloseTo(reduction / 2, 5)
		expect(inner.x).toBeCloseTo(freeInner.x, 5)
	})

	it("centers a faceted grid as one block", () => {
		const grid = { rows: 2, cols: 2, panels: makePanels(2, 2) }
		const free = solveFacetLayout(baseline(grid))
		const spec = solveFacetLayout(baseline({ ...grid, aspectRatio: 1 }))
		// Every column shrank uniformly; the whole block shifts by half the
		// TOTAL width reduction (2 cols × per-panel reduction).
		const perPanel =
			free.panels[0]!.inner.width - spec.panels[0]!.inner.width
		expect(perPanel).toBeGreaterThan(0)
		expect(spec.panels[0]!.cell.x - free.panels[0]!.cell.x).toBeCloseTo(
			perPanel,
			5
		) // 2 * perPanel / 2
		// Relative spacing between panels is preserved (uniform shift + shrink).
		const gapFree = free.panels[1]!.cell.x - free.panels[0]!.cell.x
		const gapSpec = spec.panels[1]!.cell.x - spec.panels[0]!.cell.x
		expect(gapFree - gapSpec).toBeCloseTo(perPanel, 5)
	})

	it("strip headers follow the centered grid", () => {
		// Build the same grid solve twice (ratio off/on) and assert each
		// header band keeps its distance to the grid — i.e. it shifts by
		// exactly the same offset as the panels.
		const header = {
			text: "h",
			fontSize: 13,
			align: "center" as const,
			offsetX: 0,
			offsetY: 0,
		}
		const grid = {
			rows: 2,
			cols: 2,
			panels: makePanels(2, 2),
			columnHeaders: [header, header],
			rowHeaders: [header, header],
		}
		// Wide container → horizontal slack; tall container → vertical slack,
		// so both header bands get exercised on their pinned axis.
		const shapes = [
			{ containerWidth: 800, containerHeight: 600 },
			{ containerWidth: 400, containerHeight: 900 },
		]
		let shiftedAxes = 0
		for (const shape of shapes) {
			const specOff = solveFacetLayout(baseline({ ...grid, ...shape }))
			const specOn = solveFacetLayout(
				baseline({ ...grid, ...shape, aspectRatio: 1 })
			)
			const dx = specOn.panels[0]!.cell.x - specOff.panels[0]!.cell.x
			const dy = specOn.panels[0]!.cell.y - specOff.panels[0]!.cell.y
			if (dx > 0.001) shiftedAxes++
			if (dy > 0.001) shiftedAxes++
			// Column headers follow the grid's vertical shift…
			expect(
				specOn.columnHeaders[0]!.y - specOff.columnHeaders[0]!.y
			).toBeCloseTo(dy, 5)
			// …and row headers follow the grid's horizontal shift.
			expect(specOn.rowHeaders[0]!.x - specOff.rowHeaders[0]!.x).toBeCloseTo(
				dx,
				5
			)
		}
		// Sanity: the ratio actually shifted the grid somewhere.
		expect(shiftedAxes).toBeGreaterThan(0)
	})

	it("exposes figureSlack matching the shrink; zero when the ratio is off", () => {
		const free = solveFacetLayout(baseline())
		const spec = solveFacetLayout(baseline({ aspectRatio: 1 }))
		const reduction = free.panels[0]!.inner.width - spec.panels[0]!.inner.width
		expect(spec.figureSlack.x).toBeCloseTo(reduction, 5)
		expect(spec.figureSlack.y).toBeCloseTo(0, 5)
		expect(free.figureSlack).toEqual({ x: 0, y: 0 })
	})
})

describe("solveFacetLayout — polar mode with a cartesian axis (pies-y / pies-x)", () => {
	it("reserves left margin for long y-tick labels even though the base margin is collapsed to POLAR_MARGIN", () => {
		// pies-y is flagged isPolar (angle mapped) but still draws a real
		// cartesian categorical y-axis. The base left margin collapses to
		// POLAR_MARGIN.left (8), so the label reserve must grow off that 8,
		// not the cartesian 76 — otherwise long category names clip left.
		const labelWidth = 90
		const spec = solveFacetLayout(
			baseline({
				isPolar: true,
				panels: makePanels(1, 1, {
					yLabels: ["Grapefruit", "Cantaloupe", "Watermelon"],
					yLabelMaxWidthPx: labelWidth,
				}),
			})
		)
		// The plot's left edge must sit far enough right that the ~90px labels
		// fit between the canvas edge and the spine. Pre-fix this was ~46px.
		expect(spec.panels[0]!.inner.x).toBeGreaterThanOrEqual(labelWidth)
	})

	it("reserves bottom margin for long x-tick labels under a collapsed polar base", () => {
		const labelWidth = 90
		const spec = solveFacetLayout(
			baseline({
				isPolar: true,
				panels: makePanels(1, 1, {
					xLabels: ["Grapefruit", "Cantaloupe", "Watermelon"],
					xLabelMaxWidthPx: labelWidth,
					xLabelAngleDeg: -90, // rotated → full width projects downward
				}),
			})
		)
		const p = spec.panels[0]!
		const bottomReserve = spec.canvas.height - (p.inner.y + p.inner.height)
		expect(bottomReserve).toBeGreaterThanOrEqual(labelWidth)
	})

	it("does not reserve axis-label margin for a true polar chart with no tick labels", () => {
		// A plain pie / radar has no cartesian axis labels — yLabels/xLabels
		// empty — so the collapsed POLAR_MARGIN stays put (no spurious grow).
		const spec = solveFacetLayout(
			baseline({ isPolar: true, panels: makePanels(1, 1) })
		)
		// inner.x stays at the tiny polar left reserve (POLAR_MARGIN.left = 8),
		// nowhere near a cartesian 76.
		expect(spec.panels[0]!.inner.x).toBeLessThan(20)
	})
})

describe("solveFacetLayout — continuous x-tick right overhang", () => {
	const rightGap = (spec: ReturnType<typeof solveFacetLayout>): number => {
		const p = spec.panels[0]!
		return spec.canvas.width - (p.inner.x + p.inner.width)
	}

	it("reserves room past the plot edge for the centered rightmost x label", () => {
		// A wide continuous-axis label (e.g. "$140,000") is centered on the
		// last tick at inner.x1; half of it must fit in the right margin.
		const wide = solveFacetLayout(
			baseline({
				panels: makePanels(1, 1, {
					xAxisContinuous: true,
					xLabelMaxWidthPx: 100,
					xLabelAngleDeg: 0,
				}),
			})
		)
		// Half the 100px label = 50px must clear inner.x1.
		expect(rightGap(wide)).toBeGreaterThanOrEqual(50)
	})

	it("does not reserve the overhang for categorical (band) x-axes", () => {
		const continuous = solveFacetLayout(
			baseline({
				panels: makePanels(1, 1, {
					xAxisContinuous: true,
					xLabelMaxWidthPx: 100,
					xLabelAngleDeg: 0,
				}),
			})
		)
		const band = solveFacetLayout(
			baseline({
				panels: makePanels(1, 1, {
					xAxisContinuous: false,
					xLabelMaxWidthPx: 100,
					xLabelAngleDeg: 0,
				}),
			})
		)
		// Band axes inset their edge ticks by half a step, so no extra right
		// reserve — the plot stays wider than the continuous case.
		expect(band.panels[0]!.inner.width).toBeGreaterThan(
			continuous.panels[0]!.inner.width
		)
		expect(rightGap(band)).toBeLessThan(rightGap(continuous))
	})

	it("no extra reserve when the label already fits in the base right margin", () => {
		// Half of a 40px label (20px) is under BASE_MARGIN.right (24) → no grow.
		const narrow = solveFacetLayout(
			baseline({
				panels: makePanels(1, 1, {
					xAxisContinuous: true,
					xLabelMaxWidthPx: 40,
					xLabelAngleDeg: 0,
				}),
			})
		)
		expect(rightGap(narrow)).toBeCloseTo(BASE_MARGIN.right, 5)
	})

	it("does not reserve right overhang for up-left rotated labels", () => {
		// Negative angle → end-anchored, leaning away from the right edge.
		const rotated = solveFacetLayout(
			baseline({
				panels: makePanels(1, 1, {
					xAxisContinuous: true,
					xLabelMaxWidthPx: 100,
					xLabelAngleDeg: -45,
				}),
			})
		)
		expect(rightGap(rotated)).toBeCloseTo(BASE_MARGIN.right, 5)
	})
})

describe("solveFacetLayout — data-label reserves (extraLeft/RightMargin)", () => {
	// Fit mode = minPanelPx 0 (what PlotCanvas passes unless scrollMode is
	// "scroll"). The reserve is uncapped upstream, so the solver must be the
	// one that stops it from swallowing the plot.
	const fit = (overrides: Partial<SolverInput> = {}) =>
		baseline({ minPanelPx: 0, ...overrides })

	it("passes a moderate right reserve through unchanged (plot shrinks by exactly that much)", () => {
		const plain = solveFacetLayout(fit())
		const reserved = solveFacetLayout(fit({ extraRightMargin: 250 }))
		expect(reserved.canvas.width).toBe(plain.canvas.width)
		expect(reserved.scroll).toBeNull()
		const p0 = plain.panels[0]!
		const p1 = reserved.panels[0]!
		expect(p1.inner.x).toBe(p0.inner.x)
		expect(p1.inner.width).toBe(p0.inner.width - 250)
	})

	it("honors a right reserve past the old 400px cap when the plot can afford it", () => {
		const plain = solveFacetLayout(fit({ containerWidth: 1400 }))
		const reserved = solveFacetLayout(
			fit({ containerWidth: 1400, extraRightMargin: 700 })
		)
		expect(reserved.canvas.width).toBe(1400)
		expect(reserved.scroll).toBeNull()
		expect(reserved.panels[0]!.inner.width).toBe(
			plain.panels[0]!.inner.width - 700
		)
	})

	it("fit mode: a reserve wider than the container collapses the plot instead of growing the canvas", () => {
		// No floor — like a wide legend, the label wins and the plot may go
		// to zero width. But fit mode never scrolls, so the canvas stays put.
		const plain = solveFacetLayout(fit()).panels[0]!.inner
		const spec = solveFacetLayout(fit({ extraRightMargin: 5000 }))
		expect(spec.canvas.width).toBe(800)
		expect(spec.scroll).toBeNull()
		const inner = spec.panels[0]!.inner
		expect(inner.x).toBe(plain.x)
		expect(inner.width).toBeGreaterThanOrEqual(0)
		expect(inner.width).toBeLessThanOrEqual(2)
	})

	it("fit mode: splits an over-budget pair proportionally between left and right", () => {
		const spec = solveFacetLayout(
			fit({ extraLeftMargin: 1000, extraRightMargin: 3000 })
		)
		expect(spec.canvas.width).toBe(800)
		expect(spec.scroll).toBeNull()
		const inner = spec.panels[0]!.inner
		expect(inner.width).toBeGreaterThanOrEqual(0)
		const plain = solveFacetLayout(fit()).panels[0]!.inner
		const leftGiven = inner.x - plain.x
		const rightGiven = plain.x + plain.width - (inner.x + inner.width)
		expect(leftGiven).toBeGreaterThan(0)
		expect(rightGiven).toBeGreaterThan(0)
		// 1:3 ratio, allowing a px of floor rounding on each side.
		expect(Math.abs(rightGiven - 3 * leftGiven)).toBeLessThanOrEqual(3)
	})

	it("scroll mode: does not clamp — the canvas grows and scroll is emitted", () => {
		const spec = solveFacetLayout(
			baseline({ minPanelPx: 200, extraRightMargin: 1500 })
		)
		expect(spec.canvas.width).toBeGreaterThan(800)
		expect(spec.scroll).not.toBeNull()
		expect(spec.panels[0]!.inner.width).toBeGreaterThanOrEqual(0)
		// Full reserve sits to the right of the panel.
		const inner = spec.panels[0]!.inner
		expect(spec.canvas.width - (inner.x + inner.width)).toBeGreaterThanOrEqual(
			1500 + BASE_MARGIN.right
		)
	})
})

describe("solveFacetLayout — per-panel sizing within a row / column", () => {
	const weighted = (
		rows: number,
		cols: number,
		weights: { x?: number; y?: number }[],
	): SolverPanelInput[] =>
		makePanels(rows, cols).map((p, i) => ({
			...p,
			xWeight: weights[i]?.x ?? 1,
			yWeight: weights[i]?.y ?? 1,
		}))

	it("side-by-side panels with different y weights get proportional heights, bottom-aligned", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 2,
				proportionalSizing: true,
				panels: weighted(1, 2, [{ y: 10 }, { y: 4 }]),
			})
		)
		const [a, b] = spec.panels
		expect(b!.inner.height / a!.inner.height).toBeCloseTo(0.4, 5)
		// Bottom edges line up so the x axes form one baseline.
		expect(b!.inner.y + b!.inner.height).toBeCloseTo(a!.inner.y + a!.inner.height, 5)
		// The cell keeps the row's height; only the plot rect shrinks.
		expect(b!.cell.height).toBe(a!.cell.height)
	})

	it("one px-per-unit across every panel in a 2×2 grid", () => {
		const ys = [10, 4, 2, 8]
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 2,
				proportionalSizing: true,
				panels: weighted(2, 2, ys.map((y) => ({ y }))),
			})
		)
		const perUnit = spec.panels.map((p, i) => p.inner.height / ys[i]!)
		for (const u of perUnit) expect(u).toBeCloseTo(perUnit[0]!, 5)
	})

	it("stacked panels with different x weights get proportional widths, left-aligned", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 1,
				proportionalSizing: true,
				panels: weighted(2, 1, [{ x: 3 }, { x: 6 }]),
			})
		)
		const [a, b] = spec.panels
		expect(a!.inner.width / b!.inner.width).toBeCloseTo(0.5, 5)
		expect(a!.inner.x).toBeCloseTo(b!.inner.x, 5)
	})

	it("wrap facet labels follow a shortened panel's top edge", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 2,
				proportionalSizing: true,
				panels: weighted(1, 2, [{ y: 10 }, { y: 4 }]),
			})
		)
		const [a, b] = spec.panels
		const dropA = a!.inner.y - a!.facetLabel!.y
		const dropB = b!.inner.y - b!.facetLabel!.y
		expect(dropB).toBeCloseTo(dropA, 5)
	})

	it("uniform sizing ignores weights (no shrink)", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 2,
				proportionalSizing: false,
				panels: weighted(1, 2, [{ y: 10 }, { y: 4 }]),
			})
		)
		const [a, b] = spec.panels
		expect(b!.inner.height).toBe(a!.inner.height)
	})
})

/** LAYOUT.md §7 — multi-line titles grow UP. Each extra line adds one 1.2em
 *  line step to the title's band; the rect's `y` is the BOTTOM line, which
 *  keeps the single line's distance to whatever sits below it (subtitle,
 *  plot, panel), and the earlier lines stack into the added room above.
 *  Fit mode keeps the canvas, so the plot gives up the extra lines. */
describe("solveFacetLayout — multi-line titles grow up", () => {
	const tt = { text: "Title", fontSize: 20, align: "center" as const }
	const st = { text: "Sub", fontSize: 14, align: "center" as const }
	const step = 1.2 * 20

	it("a two-line chart title grows the top band by one line step; its bottom line keeps the plot distance", () => {
		const one = solveFacetLayout(baseline({ chartTitle: tt }))
		const two = solveFacetLayout(
			baseline({ chartTitle: { ...tt, text: "Title\nline two" } })
		)
		expect(two.title?.growUp).toBe(true)
		expect(two.title!.height).toBeCloseTo(one.title!.height + step)
		expect(two.title!.y).toBeCloseTo(one.title!.y + step)
		expect(two.panels[0].inner.y).toBeCloseTo(one.panels[0].inner.y + step)
		expect(two.panels[0].inner.y - two.title!.y).toBeCloseTo(
			one.panels[0].inner.y - one.title!.y
		)
		expect(two.panels[0].inner.height).toBeCloseTo(
			one.panels[0].inner.height - step
		)
		// The FIRST line (one step above the bottom line) clears the top
		// buffer plus its ascender.
		expect(two.title!.y - step).toBeGreaterThanOrEqual(10 + 0.8 * 20)
	})

	it("a two-line title pushes the subtitle down by its extra line, keeping their spacing", () => {
		const base = solveFacetLayout(baseline({ chartTitle: tt, chartSubtitle: st }))
		const twoT = solveFacetLayout(
			baseline({ chartTitle: { ...tt, text: "T\nT" }, chartSubtitle: st })
		)
		expect(twoT.subtitle!.y).toBeCloseTo(base.subtitle!.y + step)
		expect(twoT.subtitle!.y - twoT.title!.y).toBeCloseTo(
			base.subtitle!.y - base.title!.y
		)
	})

	it("a two-line subtitle grows its own band, leaves the title alone, and keeps the plot distance", () => {
		const subStep = 1.2 * 14
		const base = solveFacetLayout(baseline({ chartTitle: tt, chartSubtitle: st }))
		const twoS = solveFacetLayout(
			baseline({ chartTitle: tt, chartSubtitle: { ...st, text: "S\nS" } })
		)
		expect(twoS.subtitle?.growUp).toBe(true)
		expect(twoS.title!.y).toBeCloseTo(base.title!.y)
		expect(twoS.subtitle!.y).toBeCloseTo(base.subtitle!.y + subStep)
		expect(twoS.subtitle!.height).toBeCloseTo(base.subtitle!.height + subStep)
		expect(twoS.panels[0].inner.y).toBeCloseTo(base.panels[0].inner.y + subStep)
		expect(twoS.panels[0].inner.y - twoS.subtitle!.y).toBeCloseTo(
			base.panels[0].inner.y - base.subtitle!.y
		)
	})

	it("a two-line facet label grows every panel's band and bottom-anchors the label", () => {
		const grid = { rows: 1, cols: 2, panels: makePanels(1, 2) }
		const one = solveFacetLayout(baseline(grid))
		const two = solveFacetLayout(
			baseline({ ...grid, facetLabel: { ...FACET_LABEL, lines: 2 } })
		)
		const labelStep = 1.2 * FACET_LABEL.fontSize
		for (const [i, p] of two.panels.entries()) {
			const q = one.panels[i]
			expect(p.facetLabel?.growUp).toBe(true)
			expect(p.facetLabel!.height).toBeCloseTo(q.facetLabel!.height + labelStep)
			// The bottom line keeps its distance to the panel's plot top...
			expect(p.inner.y - p.facetLabel!.y).toBeCloseTo(q.inner.y - q.facetLabel!.y)
			// ...and sits one step lower in the cell, in the grown band.
			expect(p.facetLabel!.y - p.cell.y).toBeCloseTo(
				q.facetLabel!.y - q.cell.y + labelStep
			)
		}
	})

	it("single-line titles are unchanged by the grow-up convention", () => {
		const spec = solveFacetLayout(
			baseline({ chartTitle: tt, chartSubtitle: st, facetLabel: FACET_LABEL })
		)
		expect(spec.title!.y).toBeCloseTo(Math.max(0.7 * 36, 10 + 0.8 * 20))
		expect(spec.subtitle!.y).toBeCloseTo(36 + 0.75 * 22)
		expect(spec.panels[0].facetLabel!.y - spec.panels[0].cell.y).toBeCloseTo(
			0.75 * FACET_LABEL.height
		)
	})
})

describe("solveFacetLayout — chart title keep-in-view (horizontal)", () => {
	const tt = { text: "Title", fontSize: 18, align: "center" as const }
	const plotSpan = (spec: ReturnType<typeof solveFacetLayout>) => {
		const p = spec.panels[0]
		return { left: p.inner.x, right: p.inner.x + p.inner.width }
	}
	const BUFFER = 10

	it("an unmeasured title keeps its aligned anchor, overhang or not", () => {
		const spec = solveFacetLayout(
			baseline({ chartTitle: tt, titleOverhang: { left: 0, right: 500 } })
		)
		const { left, right } = plotSpan(spec)
		expect(spec.title?.x).toBeCloseTo((left + right) / 2)
	})

	it("a measured title that fits is not moved", () => {
		const spec = solveFacetLayout(
			baseline({ chartTitle: { ...tt, textWidth: 100 } })
		)
		const { left, right } = plotSpan(spec)
		expect(spec.title?.x).toBeCloseTo((left + right) / 2)
	})

	it("a centered title wider than the canvas slides into a right-legend overhang, keeping the buffer on the left", () => {
		const textWidth = 900
		const spec = solveFacetLayout(
			baseline({
				chartTitle: { ...tt, textWidth },
				titleOverhang: { left: 0, right: 400 },
			})
		)
		expect(spec.title!.x - textWidth / 2).toBeCloseTo(BUFFER)
		expect(spec.title!.x + textWidth / 2).toBeLessThanOrEqual(800 + 400 - BUFFER)
	})

	it("a right-aligned title uses a left-legend overhang WITHOUT moving when it fits there", () => {
		const textWidth = 900
		const spec = solveFacetLayout(
			baseline({
				chartTitle: { ...tt, align: "right", textWidth },
				titleOverhang: { left: 400, right: 0 },
			})
		)
		const { right } = plotSpan(spec)
		expect(spec.title!.x).toBeCloseTo(right)
		expect(spec.title!.x - textWidth).toBeGreaterThanOrEqual(-400 + BUFFER)
	})

	it("without overhang a left-aligned title slides LEFT only as far as it needs, never past the buffer", () => {
		// Wider than plotLeft (76) → canvas edge − buffer, so it must slide.
		const textWidth = 750
		const spec = solveFacetLayout(
			baseline({ chartTitle: { ...tt, align: "left", textWidth } })
		)
		expect(spec.title!.x + textWidth).toBeCloseTo(800 - BUFFER)
		expect(spec.title!.x).toBeGreaterThanOrEqual(BUFFER)
	})

	it("a left-aligned title wider than the whole figure keeps its START in view", () => {
		const spec = solveFacetLayout(
			baseline({ chartTitle: { ...tt, align: "left", textWidth: 2000 } })
		)
		expect(spec.title!.x).toBeCloseTo(BUFFER)
	})

	it("a centered title wider than the whole figure centers on the figure", () => {
		const spec = solveFacetLayout(
			baseline({
				chartTitle: { ...tt, textWidth: 2000 },
				titleOverhang: { left: 0, right: 200 },
			})
		)
		expect(spec.title!.x).toBeCloseTo((BUFFER + (800 + 200 - BUFFER)) / 2)
	})

	it("the subtitle is kept in view the same way", () => {
		const textWidth = 900
		const spec = solveFacetLayout(
			baseline({
				chartTitle: tt,
				chartSubtitle: {
					text: "Sub",
					fontSize: 14,
					align: "center",
					textWidth,
				},
				titleOverhang: { left: 0, right: 400 },
			})
		)
		expect(spec.subtitle!.x - textWidth / 2).toBeCloseTo(BUFFER)
	})

	it("scroll mode ignores the overhang (the scroll box clips at the container)", () => {
		const textWidth = 700
		const spec = solveFacetLayout(
			baseline({
				cols: 3,
				panels: makePanels(1, 3),
				panelWidthOverride: 500,
				chartTitle: { ...tt, align: "left", textWidth },
				titleOverhang: { left: 0, right: 400 },
			})
		)
		expect(spec.scroll).not.toBeNull()
		// Fits the (grown) canvas where it is: anchored at the plot's left.
		const { left } = plotSpan(spec)
		expect(spec.title!.x).toBeCloseTo(left)
		expect(spec.title!.x + textWidth).toBeLessThanOrEqual(spec.canvas.width - BUFFER)
	})
})

// An axis may sit on the opposite plot edge (x on top, y on the right —
// `AxisConfig.side`, LAYOUT.md §17). The solver swaps the axis chrome and
// the far-side pad, draws the shared axis on that edge's row / column, and
// mirrors the title gap / offset / overhang math. Nothing changes while the
// flags are off.
describe("solveFacetLayout — axis sides (LAYOUT.md §17)", () => {
	const xt = { text: "x", fontSize: 14, align: "center" as const }
	const yt = {
		text: "y",
		fontSize: 14,
		align: "center" as const,
		horizontal: false,
	}
	const wideY = () =>
		makePanels(1, 1, { yLabels: ["1,000,000", "2,000,000"], yLabelMaxWidthPx: 70 })
	const right = (over: Partial<SolverInput> = {}) =>
		solveFacetLayout(baseline({ yTitle: yt, panels: wideY(), yAxisRight: true, ...over }))
	const left = (over: Partial<SolverInput> = {}) =>
		solveFacetLayout(baseline({ yTitle: yt, panels: wideY(), ...over }))
	const top = (over: Partial<SolverInput> = {}) =>
		solveFacetLayout(baseline({ xTitle: xt, xAxisTop: true, ...over }))
	const bottom = (over: Partial<SolverInput> = {}) =>
		solveFacetLayout(baseline({ xTitle: xt, ...over }))

	it("flags off: the layout is identical to one without the flags", () => {
		expect(
			solveFacetLayout(
				baseline({ xTitle: xt, yTitle: yt, xAxisTop: false, yAxisRight: false })
			)
		).toEqual(solveFacetLayout(baseline({ xTitle: xt, yTitle: yt })))
	})

	it("yAxisRight mirrors the y chrome: the far pad sits on the left, the label + title band on the right", () => {
		const l = left().panels[0]!.inner
		const spec = right()
		const r = spec.panels[0]!.inner
		expect(r.width).toBeCloseTo(l.width, 5)
		expect(r.x).toBe(BASE_MARGIN.right)
		expect(spec.canvas.width - (r.x + r.width)).toBeCloseTo(l.x, 5)
	})

	it("yAxisRight puts the rotated y title right of the plot at the left side's gap, still reading bottom-to-top", () => {
		const lSpec = left()
		const rSpec = right()
		const lInner = lSpec.panels[0]!.inner
		const rInner = rSpec.panels[0]!.inner
		const gapLeft = lInner.x - lSpec.yTitle!.x
		const gapRight = rSpec.yTitle!.x - (rInner.x + rInner.width)
		expect(gapRight).toBeCloseTo(gapLeft, 5)
		expect(rSpec.yTitle!.rotation).toBe(-90)
		expect(rSpec.yTitle!.y).toBeCloseTo(lSpec.yTitle!.y, 5)
	})

	it("yAxisRight: an upright y title's box starts right of the tick labels and alignment moves only the anchor", () => {
		const horizontal = { ...yt, text: "Sales (USD millions)", horizontal: true }
		const inner = right({ yTitle: horizontal }).panels[0]!.inner
		const plotRight = inner.x + inner.width
		const blockWidth = estimateLongestLineWidth(horizontal.text, horizontal.fontSize)
		const at = (align: "left" | "center" | "right") =>
			right({ yTitle: { ...horizontal, align } }).yTitle!
		expect(at("left").textAnchor).toBe("start")
		expect(at("left").x).toBeGreaterThan(plotRight)
		expect(at("center").x).toBeCloseTo(at("left").x + blockWidth / 2, 5)
		expect(at("right").x).toBeCloseTo(at("left").x + blockWidth, 5)
	})

	it("yAxisRight: a positive (away) title offset shrinks the plot from the right and keeps the title put; negative extends the plot", () => {
		const without = right()
		const away = right({ yTitle: { ...yt, offsetX: 12 } })
		expect(away.panels[0]!.inner.width).toBe(without.panels[0]!.inner.width - 12)
		expect(away.panels[0]!.inner.x).toBe(without.panels[0]!.inner.x)
		expect(away.yTitle!.x).toBeCloseTo(without.yTitle!.x, 5)
		const toward = right({ yTitle: { ...yt, offsetX: -12 } })
		expect(toward.panels[0]!.inner.width).toBe(without.panels[0]!.inner.width + 12)
	})

	it("yAxisRight: a rightward tick-label nudge widens the title gap; a leftward one is ignored", () => {
		const gapFrom = (spec: ReturnType<typeof solveFacetLayout>) => {
			const i = spec.panels[0]!.inner
			return spec.yTitle!.x - (i.x + i.width)
		}
		const base = right()
		expect(gapFrom(right({ yTickLabelDx: 20 }))).toBeCloseTo(gapFrom(base) + 20, 1)
		expect(gapFrom(right({ yTickLabelDx: -20 }))).toBeCloseTo(gapFrom(base), 1)
	})

	it("yAxisRight: shared y ticks draw on each row's rightmost filled panel", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 3,
				panels: makePanels(2, 3).filter((p) => !(p.row === 1 && p.col === 2)),
				shareY: true,
				yAxisRight: true,
			})
		)
		for (const p of spec.panels) {
			const rightmost = p.row === 0 ? 2 : 1
			expect(p.showYTicks).toBe(p.col === rightmost)
		}
	})

	it("yAxisRight: a continuous x axis's edge-label overhang is reserved on the LEFT pad", () => {
		const panels = makePanels(1, 1, {
			xLabels: ["$140,000"],
			xLabelMaxWidthPx: 80,
			xAxisContinuous: true,
		})
		const spec = solveFacetLayout(baseline({ panels, yAxisRight: true }))
		// Half the label (40) + 3px breathing room spills past inner.x0; the
		// 24px pad covers 24 of it, so the plot starts 19px further right.
		expect(spec.panels[0]!.inner.x).toBe(BASE_MARGIN.right + (43 - BASE_MARGIN.right))
	})

	it("xAxisTop mirrors the x chrome: the far pad sits below the plot, the label + title band above it under the facet band", () => {
		const bSpec = bottom()
		const tSpec = top()
		const b = bSpec.panels[0]!.inner
		const t = tSpec.panels[0]!.inner
		expect(t.height).toBeCloseTo(b.height, 5)
		expect(tSpec.canvas.height - (t.y + t.height)).toBe(BASE_MARGIN.top)
		const bottomChrome = bSpec.canvas.height - (b.y + b.height)
		expect(t.y).toBeCloseTo(FACET_LABEL.height + bottomChrome, 5)
		// The facet label stays at the very top of the cell, above the axis.
		expect(tSpec.panels[0]!.facetLabel!.y).toBeLessThan(tSpec.xTitle!.y)
	})

	it("xAxisTop puts the x title above the plot, growing up, at the bottom side's label gap", () => {
		const bSpec = bottom()
		const tSpec = top()
		const t = tSpec.panels[0]!.inner
		expect(tSpec.xTitle!.y).toBeLessThan(t.y)
		expect(tSpec.xTitle!.growUp).toBe(true)
		// Bottom: baseline = plotBottom + pad + labels + gap + fontSize (ascender).
		// Top: baseline = plotTop - (pad + labels + gap + 0.25·fontSize (descender)).
		const b = bSpec.panels[0]!.inner
		const gapBottom = bSpec.xTitle!.y - (b.y + b.height) - xt.fontSize
		const gapTop = t.y - tSpec.xTitle!.y - xt.fontSize * 0.25
		expect(gapTop).toBeCloseTo(gapBottom, 5)
	})

	it("xAxisTop: a negative (away) title offset shrinks the plot from the top and keeps the title put; positive extends the plot", () => {
		const without = top()
		const away = top({ xTitle: { ...xt, offsetY: -12 } })
		expect(away.panels[0]!.inner.height).toBe(without.panels[0]!.inner.height - 12)
		expect(away.panels[0]!.inner.y).toBe(without.panels[0]!.inner.y + 12)
		expect(away.xTitle!.y).toBeCloseTo(without.xTitle!.y, 5)
		// Toward (positive) extends the plot upward — but the facet label
		// band rides the cell top, and with nothing above it the extension
		// would push the label off the canvas; the facet-title keep-in-view
		// pass gives that overshoot back, so the plot grows by the rest.
		const toward = top({ xTitle: { ...xt, offsetY: 12 } })
		expect(toward.panels[0]!.inner.height).toBeGreaterThan(
			without.panels[0]!.inner.height,
		)
		expect(toward.panels[0]!.inner.height).toBeLessThanOrEqual(
			without.panels[0]!.inner.height + 12,
		)
		expect(toward.panels[0]!.facetLabel!.y - FACET_LABEL.fontSize * 0.8).toBeGreaterThanOrEqual(0)
		const towardNoFacet = top({ xTitle: { ...xt, offsetY: 12 }, facetLabel: undefined })
		const withoutNoFacet = top({ facetLabel: undefined })
		expect(towardNoFacet.panels[0]!.inner.height).toBe(
			withoutNoFacet.panels[0]!.inner.height + 12,
		)
	})

	it("xAxisTop: an upward tick-label nudge widens the title gap; a downward one is ignored", () => {
		const gapFrom = (spec: ReturnType<typeof solveFacetLayout>) =>
			spec.panels[0]!.inner.y - spec.xTitle!.y
		const base = top()
		expect(gapFrom(top({ xTickLabelDy: -20 }))).toBeCloseTo(gapFrom(base) + 20, 1)
		expect(gapFrom(top({ xTickLabelDy: 20 }))).toBeCloseTo(gapFrom(base), 1)
	})

	it("xAxisTop: shared x ticks draw on each column's top panel", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 2,
				cols: 3,
				panels: makePanels(2, 3).filter((p) => !(p.row === 1 && p.col === 2)),
				shareX: true,
				xAxisTop: true,
			})
		)
		for (const p of spec.panels) expect(p.showXTicks).toBe(p.row === 0)
	})

	it("xAxisTop with an interior shared row keeps only the spine reserve on that row's top", () => {
		const spec = solveFacetLayout(
			baseline({ rows: 2, cols: 1, panels: makePanels(2, 1), shareX: true, xAxisTop: true })
		)
		const [r0, r1] = [spec.panels[0]!, spec.panels[1]!]
		// Row 0 carries the axis: a tall top chrome. Row 1: facet band + 4px.
		expect(r0.inner.y - r0.cell.y).toBeGreaterThan(FACET_LABEL.height + 40)
		expect(r1.inner.y - r1.cell.y).toBe(FACET_LABEL.height + 4)
	})
})

describe("solveFacetLayout — facet-title placement (side bands)", () => {
	const left = (over: Partial<FacetLabelInput> = {}, input: Partial<SolverInput> = {}) =>
		solveFacetLayout(
			baseline({
				rows: 1,
				cols: 2,
				panels: makePanels(1, 2),
				facetLabel: { ...FACET_LABEL, side: "left", width: 20, ...over },
				...input,
			}),
		)
	const right = (over: Partial<FacetLabelInput> = {}, input: Partial<SolverInput> = {}) =>
		solveFacetLayout(
			baseline({
				rows: 1,
				cols: 2,
				panels: makePanels(1, 2),
				facetLabel: { ...FACET_LABEL, side: "right", width: 20, ...over },
				...input,
			}),
		)
	const topBand = () =>
		solveFacetLayout(
			baseline({ rows: 1, cols: 2, panels: makePanels(1, 2), facetLabel: FACET_LABEL }),
		)

	it("left: the top band is not reserved and the band joins the cell's left chrome at its outer edge", () => {
		const t = topBand()
		const l = left()
		for (const p of l.panels) {
			const tp = t.panels.find((q) => q.key === p.key)!
			// No top band: the plot rect starts BASE_MARGIN.top below the cell.
			expect(p.inner.y - p.cell.y).toBe(BASE_MARGIN.top)
			expect(tp.inner.y - tp.cell.y).toBe(BASE_MARGIN.top + FACET_LABEL.height)
			// 20px more left chrome than the top-band layout.
			expect(p.inner.x - p.cell.x).toBe(tp.inner.x - tp.cell.x + 20)
			// The label sits inside the 20px band at the cell's left edge,
			// rotated -90 (reads bottom-to-top), centered on the plot rect.
			const fl = p.facetLabel!
			expect(fl.rotation).toBe(-90)
			expect(fl.x).toBeGreaterThanOrEqual(p.cell.x)
			expect(fl.x).toBeLessThanOrEqual(p.cell.x + 20)
			expect(fl.y).toBeCloseTo(p.inner.y + p.inner.height / 2, 5)
			expect(fl.textAnchor).toBe("middle")
		}
	})

	it("right: the band joins the cell's right chrome, rotated 90 (reads top-to-bottom)", () => {
		const t = topBand()
		const r = right()
		for (const p of r.panels) {
			const tp = t.panels.find((q) => q.key === p.key)!
			expect(p.inner.x - p.cell.x).toBe(tp.inner.x - tp.cell.x)
			expect(p.cell.x + p.cell.width - (p.inner.x + p.inner.width)).toBe(
				tp.cell.x + tp.cell.width - (tp.inner.x + tp.inner.width) + 20,
			)
			const fl = p.facetLabel!
			expect(fl.rotation).toBe(90)
			expect(fl.x).toBeGreaterThanOrEqual(p.cell.x + p.cell.width - 20)
			expect(fl.x).toBeLessThanOrEqual(p.cell.x + p.cell.width)
		}
	})

	it("vertical align pins which panel edge a vertical side title starts from", () => {
		const lt = left({ verticalAlign: "top" }).panels[0]!
		expect(lt.facetLabel!.y).toBe(lt.inner.y)
		expect(lt.facetLabel!.textAnchor).toBe("end")
		const lb = left({ verticalAlign: "bottom" }).panels[0]!
		expect(lb.facetLabel!.y).toBe(lb.inner.y + lb.inner.height)
		expect(lb.facetLabel!.textAnchor).toBe("start")
		const rt = right({ verticalAlign: "top" }).panels[0]!
		expect(rt.facetLabel!.textAnchor).toBe("start")
		const rb = right({ verticalAlign: "bottom" }).panels[0]!
		expect(rb.facetLabel!.textAnchor).toBe("end")
	})

	it("upright side title: no rotation, aligned inside the padded band, line box anchored to the chosen edge", () => {
		const spec = left({ horizontal: true, width: 100, align: "left", verticalAlign: "top" })
		const p = spec.panels[0]!
		const fl = p.facetLabel!
		expect(fl.rotation).toBe(0)
		expect(fl.verticalAnchor).toBe("top")
		expect(fl.x).toBe(p.cell.x + 8)
		expect(fl.y).toBe(p.inner.y)
		expect(fl.textAnchor).toBe("start")
		expect(p.inner.x - p.cell.x).toBeGreaterThanOrEqual(100)
		const rightAligned = left({ horizontal: true, width: 100, align: "right" }).panels[0]!
		expect(rightAligned.facetLabel!.x).toBe(rightAligned.cell.x + 100 - 8)
		expect(rightAligned.facetLabel!.textAnchor).toBe("end")
	})

	it("offsets are folded into the rect", () => {
		const base = left().panels[0]!.facetLabel!
		const nudged = left({ offsetX: 3, offsetY: -4 }).panels[0]!.facetLabel!
		expect(nudged.x).toBeCloseTo(base.x + 3, 5)
		expect(nudged.y).toBeCloseTo(base.y - 4, 5)
		const t = topBand().panels[0]!.facetLabel!
		const tn = solveFacetLayout(
			baseline({
				rows: 1,
				cols: 2,
				panels: makePanels(1, 2),
				facetLabel: { ...FACET_LABEL, offsetX: 5, offsetY: 6 },
			}),
		).panels[0]!.facetLabel!
		expect(tn.x).toBeCloseTo(t.x + 5, 5)
		expect(tn.y).toBeCloseTo(t.y + 6, 5)
	})

	it("extra lines of a vertical side title widen the band outward", () => {
		const one = left().panels[0]!
		const two = left({ lines: 2 }).panels[0]!
		expect(two.inner.x - two.cell.x).toBeCloseTo(
			one.inner.x - one.cell.x + 1.2 * FACET_LABEL.fontSize,
			5,
		)
	})
})

describe("solveFacetLayout — facet-title keep-in-view (LAYOUT.md §8)", () => {
	const wrap = (over: Partial<FacetLabelInput> = {}, input: Partial<SolverInput> = {}) =>
		solveFacetLayout(
			baseline({
				rows: 2,
				cols: 2,
				panels: makePanels(2, 2),
				facetLabel: { ...FACET_LABEL, textWidth: 60, ...over },
				...input,
			}),
		)

	it("default top band never trips the pass (the untouched layout is unchanged)", () => {
		const measured = wrap()
		const unmeasured = wrap({ textWidth: undefined })
		expect(measured).toEqual(unmeasured)
		const topRow = measured.panels.filter((p) => p.row === 0)
		for (const p of topRow) expect(p.facetLabel!.y - FACET_LABEL.fontSize * 0.8).toBeGreaterThanOrEqual(0)
	})

	it("a label nudged above the canvas grows the top reserve so it stays in view, and the figure shrinks", () => {
		const base = wrap()
		const nudged = wrap({ offsetY: -40 })
		const top = nudged.panels.find((p) => p.row === 0)!
		// The ascender of the top row's label is on the canvas…
		expect(top.facetLabel!.y - FACET_LABEL.fontSize * 0.8).toBeGreaterThanOrEqual(0)
		// …because the grid moved down by the overshoot (canvas size unchanged, fit mode).
		expect(nudged.canvas).toEqual(base.canvas)
		expect(top.cell.y).toBeGreaterThan(base.panels.find((p) => p.row === 0)!.cell.y)
		expect(top.inner.height).toBeLessThan(base.panels.find((p) => p.row === 0)!.inner.height)
	})

	it("a label nudged past the right edge grows the right reserve", () => {
		const base = wrap()
		const nudged = wrap({ offsetX: 300, align: "right" })
		const rightCol = nudged.panels.find((p) => p.col === 1)!
		// Right-aligned label: its right edge is the anchor x.
		expect(rightCol.facetLabel!.x).toBeLessThanOrEqual(nudged.canvas.width)
		expect(rightCol.inner.x + rightCol.inner.width).toBeLessThan(
			base.panels.find((p) => p.col === 1)!.inner.x + base.panels.find((p) => p.col === 1)!.inner.width,
		)
	})

	it("a steeply angled top-band label counts its rotated extent", () => {
		// 90°: a 60px label standing on its anchor reaches 60px UP from
		// the band — well past the canvas top in the first row.
		const spec = wrap({ angleDeg: -90, align: "left" })
		const top = spec.panels.find((p) => p.row === 0)!
		expect(top.facetLabel!.y - 60).toBeGreaterThanOrEqual(0)
	})

	it("a side-placed vertical label that is longer than the panel is tall is kept inside the canvas", () => {
		const spec = solveFacetLayout(
			baseline({
				containerHeight: 160,
				rows: 1,
				cols: 1,
				facetLabel: {
					...FACET_LABEL,
					side: "left",
					width: 20,
					textWidth: 400,
					verticalAlign: "bottom",
				},
			}),
		)
		const p = spec.panels[0]!
		// Bottom-anchored, reads upward 400px from the plot bottom: the
		// top reserve grew to fit it (scroll mode is off → canvas height is
		// the container's, so the plot shrank).
		expect(p.inner.y + p.inner.height - 400).toBeGreaterThanOrEqual(0)
	})

	it("header strips: a column header nudged above the canvas grows the top reserve", () => {
		const hdr = (over: Partial<SharedTitleInput> = {}) =>
			solveFacetLayout(
				baseline({
					rows: 1,
					cols: 2,
					panels: makePanels(1, 2),
					facetLabel: undefined,
					columnHeaders: [
						{ text: "A", fontSize: 14, align: "center", ...over },
						{ text: "B", fontSize: 14, align: "center", ...over },
					],
				}),
			)
		const base = hdr()
		const nudged = hdr({ offsetY: -50 })
		for (const h of nudged.columnHeaders) expect(h.y - 7).toBeGreaterThanOrEqual(0)
		expect(nudged.panels[0]!.inner.y).toBeGreaterThan(base.panels[0]!.inner.y)
	})
})

describe("solveFacetLayout — short last row", () => {
	// 3 × 3 wrap of 7 panels: columns 1 and 2 end on row 1, so rows 1 and 2
	// both carry the x axis.
	const solve = (shareX: boolean, count = 7) =>
		solveFacetLayout(
			baseline({
				rows: 3,
				cols: 3,
				shareX,
				panels: makePanels(3, 3, { xLabels: ["Before", "After"] }).slice(0, count),
			})
		)
	const rowGaps = (spec: ReturnType<typeof solveFacetLayout>) => {
		const col0 = spec.panels.filter((p) => p.col === 0).sort((a, b) => a.row - b.row)
		return col0.slice(1).map((p, i) => {
			const above = col0[i]!
			return p.inner.y - (above.inner.y + above.inner.height)
		})
	}

	it("keeps the row gaps equal", () => {
		const [first, second] = rowGaps(solve(true))
		expect(first).toBeCloseTo(second!, 6)
	})

	it("keeps them equal when each panel draws its own x axis", () => {
		const [first, second] = rowGaps(solve(false))
		expect(first).toBeCloseTo(second!, 6)
	})

	it("widens every boundary alike when the gap is narrower than the text", () => {
		const spec = solveFacetLayout(
			baseline({
				rows: 3,
				cols: 3,
				shareX: true,
				gapY: 0,
				panels: makePanels(3, 3, { xLabels: ["Before", "After"] }).slice(0, 7),
			})
		)
		const [first, second] = rowGaps(spec)
		expect(first).toBeGreaterThan(0)
		expect(first).toBeCloseTo(second!, 6)
	})

	it("still draws tick labels only on each column's last panel", () => {
		const shown = solve(true)
			.panels.filter((p) => p.showXTicks)
			.map((p) => p.key)
			.sort()
		expect(shown).toEqual(["1-1", "1-2", "2-0"])
	})

	it("leaves a full grid at the user's gap", () => {
		for (const gap of rowGaps(solve(true, 9))) expect(gap).toBeCloseTo(60, 6)
	})
})
