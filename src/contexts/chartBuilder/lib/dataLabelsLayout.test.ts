import { describe, expect, it } from "vitest"

import {
	CHAR_WIDTH_RATIO,
	alignBoxToAnchorEdge,
	estimateDataLabelMargins,
	estimateLabelInk,
	LABEL_INK_EM,
	keepLastPerSeries,
	labelBlockHeight,
	labelHeight,
	labelWidth,
	leaderLineSegment,
	nudgeOverlaps,
	sampleConnectionPointIndices,
	selectEndpointsPerSeries,
	spreadOverlaps2D,
	type LabelBox,
	type LabelInkMeasure,
} from "./dataLabelsLayout"

const lb = (
	overrides: Partial<LabelBox> & Pick<LabelBox, "index">
): LabelBox => ({
	cx: 0,
	cy: 0,
	text: "abc",
	fontSize: 10,
	series: "",
	...overrides,
})

describe("labelWidth / labelHeight", () => {
	it("scales width by character count and font size (linear in both)", () => {
		const a = lb({ index: 0, text: "abc", fontSize: 10 })
		const b = lb({ index: 0, text: "abcdef", fontSize: 10 })
		expect(labelWidth(b)).toBeCloseTo(labelWidth(a) * 2)
	})

	it("uses the documented CHAR_WIDTH_RATIO so renderer-side estimates stay in sync", () => {
		// Locks the constant so a future tweak (say, switching to 0.55) still
		// reads consistently across helper + UI.
		expect(labelWidth(lb({ index: 0, text: "x", fontSize: 10 }))).toBeCloseTo(
			10 * CHAR_WIDTH_RATIO
		)
	})

	it("height is proportional to font size, not text length", () => {
		expect(labelHeight(lb({ index: 0, fontSize: 12 }))).toBeCloseTo(13.2)
		expect(
			labelHeight(lb({ index: 0, text: "very long text here", fontSize: 12 }))
		).toBeCloseTo(13.2)
	})

	it("width of a wrapped label is its longest line, not the whole string", () => {
		// "aaaa\nbb" → longest line is 4 chars, not 7 (6 letters + newline).
		expect(
			labelWidth(lb({ index: 0, text: "aaaa\nbb", fontSize: 10 }))
		).toBeCloseTo(4 * 10 * CHAR_WIDTH_RATIO)
	})

	it("height of a wrapped label grows one line per newline segment", () => {
		// Three lines at fontSize 12 → 3 * 13.2.
		expect(
			labelHeight(lb({ index: 0, text: "a\nb\nc", fontSize: 12 }))
		).toBeCloseTo(3 * 13.2)
	})
})

describe("keepLastPerSeries", () => {
	it("keeps the rightmost (largest cx) anchor per series", () => {
		// Three rows for series "A", three for series "B", interleaved.
		// Position (cx) — not index — drives the ordering: in real data
		// the rows are often unsorted but the visual "last" is always
		// the rightmost cx.
		const boxes: LabelBox[] = [
			{ cx: 10, cy: 0, text: "a-mid", fontSize: 10, series: "A", index: 0 },
			{ cx: 5, cy: 0, text: "b-mid", fontSize: 10, series: "B", index: 1 },
			{
				cx: 30,
				cy: 0,
				text: "a-rightmost",
				fontSize: 10,
				series: "A",
				index: 2,
			},
			{
				cx: 25,
				cy: 0,
				text: "b-rightmost",
				fontSize: 10,
				series: "B",
				index: 3,
			},
			{ cx: 20, cy: 0, text: "a-middle", fontSize: 10, series: "A", index: 4 },
		]
		const out = keepLastPerSeries(boxes)
		// `a-rightmost` (cx=30) wins for series A even though it's NOT
		// the highest index — that's the regression fix for line charts
		// where row order doesn't match cx order.
		const labels = out.map((b) => b.text).sort()
		expect(labels).toEqual(["a-rightmost", "b-rightmost"].sort())
	})

	it("with axis='y', keeps the bottom-most (largest cy) anchor per series — for horizontal bar charts", () => {
		// Horizontal bars put the category axis on y, so "last category"
		// = largest cy. Without the axis="y" hint, the helper would pick
		// the largest-measure slice instead of the last category.
		const boxes: LabelBox[] = [
			{ cx: 5, cy: 10, text: "a-top", fontSize: 10, series: "A", index: 0 },
			{
				cx: 100,
				cy: 20,
				text: "a-bigval-mid",
				fontSize: 10,
				series: "A",
				index: 1,
			},
			{ cx: 30, cy: 50, text: "a-bottom", fontSize: 10, series: "A", index: 2 },
		]
		const out = keepLastPerSeries(boxes, "y")
		expect(out.map((b) => b.text)).toEqual(["a-bottom"])
	})

	it("ties on primary axis: tiebreak on perpendicular axis", () => {
		// Stacked bar slices share the same cx (one category column). The
		// "last" slice should be the one nearest the visual end of the
		// stack — the lowest cy in a vertical chart (highest stack
		// position), or the highest cy if the stack grows downward. The
		// helper just picks the larger perpendicular value; callers can
		// adapt by reversing input order if they need the other end.
		const boxes: LabelBox[] = [
			{ cx: 100, cy: 50, text: "bottom", fontSize: 10, series: "S", index: 0 },
			{ cx: 100, cy: 30, text: "middle", fontSize: 10, series: "S", index: 1 },
			{ cx: 100, cy: 10, text: "top", fontSize: 10, series: "S", index: 2 },
		]
		// All cx tied; tiebreak picks the largest cy (bottom).
		const out = keepLastPerSeries(boxes)
		expect(out.map((b) => b.text)).toEqual(["bottom"])
	})

	it("treats anchors with no series key as one implicit 'unsorted' group", () => {
		// When neither hue nor connection is mapped, we still want "only show
		// last" to render exactly one label rather than silently emitting
		// zero. The empty-string series gives us that single-survivor behavior.
		const boxes: LabelBox[] = [
			{ cx: 5, cy: 0, text: "x", fontSize: 10, series: "", index: 0 },
			{
				cx: 30,
				cy: 0,
				text: "y-rightmost",
				fontSize: 10,
				series: "",
				index: 1,
			},
			{ cx: 15, cy: 0, text: "z", fontSize: 10, series: "", index: 2 },
		]
		expect(keepLastPerSeries(boxes).map((b) => b.text)).toEqual(["y-rightmost"])
	})

	it("is a no-op for 0- and 1-element lists", () => {
		expect(keepLastPerSeries([])).toEqual([])
		const single: LabelBox[] = [
			{ cx: 0, cy: 0, text: "only", fontSize: 10, series: "", index: 0 },
		]
		expect(keepLastPerSeries(single)).toEqual(single)
	})
})

describe("selectEndpointsPerSeries", () => {
	it("tags each series' leftmost box 'first' and rightmost 'last' (position, not index)", () => {
		const boxes: LabelBox[] = [
			{ cx: 10, cy: 0, text: "a-mid", fontSize: 10, series: "A", index: 0 },
			{ cx: 5, cy: 0, text: "b-first", fontSize: 10, series: "B", index: 1 },
			{ cx: 30, cy: 0, text: "a-last", fontSize: 10, series: "A", index: 2 },
			{ cx: 25, cy: 0, text: "b-last", fontSize: 10, series: "B", index: 3 },
			// Leftmost for A despite the HIGHEST index — position drives it.
			{ cx: 2, cy: 0, text: "a-first", fontSize: 10, series: "A", index: 4 },
		]
		const tags = selectEndpointsPerSeries(boxes)
		const byText = new Map(
			[...tags.entries()].map(([b, t]) => [b.text, t] as const)
		)
		expect(byText.get("a-first")).toBe("first")
		expect(byText.get("a-last")).toBe("last")
		expect(byText.get("b-first")).toBe("first")
		expect(byText.get("b-last")).toBe("last")
		// Interior anchors are absent from the map entirely.
		expect(byText.has("a-mid")).toBe(false)
	})

	it("with axis='y', ranks by cy — topmost 'first', bottom-most 'last'", () => {
		const boxes: LabelBox[] = [
			{ cx: 100, cy: 20, text: "mid", fontSize: 10, series: "A", index: 0 },
			{ cx: 5, cy: 10, text: "top", fontSize: 10, series: "A", index: 1 },
			{ cx: 30, cy: 50, text: "bottom", fontSize: 10, series: "A", index: 2 },
		]
		const tags = selectEndpointsPerSeries(boxes, "y")
		const byText = new Map(
			[...tags.entries()].map(([b, t]) => [b.text, t] as const)
		)
		expect(byText.get("top")).toBe("first")
		expect(byText.get("bottom")).toBe("last")
	})

	it("ties on the primary axis break on the perpendicular axis, then index", () => {
		// All cx tied (stacked slices in one category): largest cy is "last",
		// smallest is "first" — mirroring keepLastPerSeries' comparator.
		const boxes: LabelBox[] = [
			{ cx: 100, cy: 50, text: "bottom", fontSize: 10, series: "S", index: 0 },
			{ cx: 100, cy: 30, text: "middle", fontSize: 10, series: "S", index: 1 },
			{ cx: 100, cy: 10, text: "top", fontSize: 10, series: "S", index: 2 },
		]
		const tags = selectEndpointsPerSeries(boxes)
		const byText = new Map(
			[...tags.entries()].map(([b, t]) => [b.text, t] as const)
		)
		expect(byText.get("bottom")).toBe("last")
		expect(byText.get("top")).toBe("first")
	})

	it("empty series keys form one implicit group", () => {
		const boxes: LabelBox[] = [
			{ cx: 5, cy: 0, text: "first", fontSize: 10, series: "", index: 0 },
			{ cx: 30, cy: 0, text: "last", fontSize: 10, series: "", index: 1 },
			{ cx: 15, cy: 0, text: "mid", fontSize: 10, series: "", index: 2 },
		]
		const tags = selectEndpointsPerSeries(boxes)
		expect(tags.size).toBe(2)
		const byText = new Map(
			[...tags.entries()].map(([b, t]) => [b.text, t] as const)
		)
		expect(byText.get("first")).toBe("first")
		expect(byText.get("last")).toBe("last")
	})

	it("a single-anchor series tags 'both'", () => {
		const boxes: LabelBox[] = [
			{ cx: 5, cy: 0, text: "solo", fontSize: 10, series: "A", index: 0 },
			{ cx: 1, cy: 0, text: "b1", fontSize: 10, series: "B", index: 1 },
			{ cx: 9, cy: 0, text: "b2", fontSize: 10, series: "B", index: 2 },
		]
		const tags = selectEndpointsPerSeries(boxes)
		const byText = new Map(
			[...tags.entries()].map(([b, t]) => [b.text, t] as const)
		)
		expect(byText.get("solo")).toBe("both")
	})

	it("keepLastPerSeries delegates: 'last' + 'both' survive, matching its old behavior", () => {
		const boxes: LabelBox[] = [
			{ cx: 5, cy: 0, text: "a1", fontSize: 10, series: "A", index: 0 },
			{ cx: 30, cy: 0, text: "a2", fontSize: 10, series: "A", index: 1 },
			{ cx: 7, cy: 0, text: "solo", fontSize: 10, series: "B", index: 2 },
		]
		expect(keepLastPerSeries(boxes).map((b) => b.text)).toEqual(["a2", "solo"])
	})
})

describe("nudgeOverlaps", () => {
	it("leaves non-overlapping boxes untouched", () => {
		// Two labels far apart on x — no collision, no nudging.
		const boxes: LabelBox[] = [
			{ cx: 0, cy: 0, text: "a", fontSize: 10, series: "", index: 0 },
			{ cx: 200, cy: 0, text: "b", fontSize: 10, series: "", index: 1 },
		]
		const out = nudgeOverlaps(boxes)
		expect(out[0].cy).toBe(0)
		expect(out[1].cy).toBe(0)
	})

	it("separates colliding labels vertically, splitting the displacement between them", () => {
		// Two labels at the same position. They should end up at least one
		// full label height apart (sum of the two half-heights) — and the
		// least-displacement solve balances the pair around the shared
		// anchor rather than making the second label absorb the whole shift.
		const boxes: LabelBox[] = [
			{ cx: 0, cy: 0, text: "a", fontSize: 10, series: "", index: 0 },
			{ cx: 0, cy: 0, text: "a", fontSize: 10, series: "", index: 1 },
		]
		const out = nudgeOverlaps(boxes)
		expect(out[1].cy - out[0].cy).toBeGreaterThanOrEqual(labelHeight(boxes[0]))
		expect(out[0].cy).toBeLessThan(0)
		expect(out[1].cy).toBeGreaterThan(0)
	})

	it("moves a label UP when its anchor sits above its collider's (end-of-line stack)", () => {
		// User-reported: line-chart end labels. Medicare Advantage's line ends
		// ABOVE Direct Purchase's, but the old down-only sweep (input = data
		// order, not spatial order) rammed its label below Direct Purchase —
		// then cascaded Medicare Traditional under CHIP, two lines away from
		// its own anchor. The stack solve must keep anchor order: labels above
		// stay above, and a label with free space overhead moves up into it.
		const two = "12% Medicare\nAdvantage" // 2-line wrapped label
		const boxes: LabelBox[] = [
			{ cx: 865, cy: 565, text: "9% Direct Purchase", fontSize: 16, series: "dp", index: 0 },
			{ cx: 865, cy: 543, text: two, fontSize: 16, series: "ma", index: 1 },
			{ cx: 865, cy: 566, text: "9% Medicare\nTraditional", fontSize: 16, series: "mt", index: 2 },
			{ cx: 865, cy: 639, text: "2% CHIP", fontSize: 16, series: "chip", index: 3 },
		]
		const out = nudgeOverlaps(boxes)
		const cy = (series: string): number =>
			(out.find((b) => b.series === series) as LabelBox).cy
		// Anchor order preserved: MA above DP above MT above CHIP.
		expect(cy("ma")).toBeLessThan(cy("dp"))
		expect(cy("dp")).toBeLessThan(cy("mt"))
		expect(cy("mt")).toBeLessThan(cy("chip"))
		// MA moved up from its anchor into the free space above the cluster.
		expect(cy("ma")).toBeLessThan(543)
		// CHIP had no conflict below the cluster and stays on its anchor.
		expect(cy("chip")).toBeCloseTo(639)
		// And nothing overlaps: neighbors sit at least their half-height sum apart.
		const sorted = [...out].sort((a, b) => a.cy - b.cy)
		for (let i = 1; i < sorted.length; i++) {
			expect(sorted[i].cy - sorted[i - 1].cy).toBeGreaterThanOrEqual(
				labelHeight(sorted[i]) / 2 + labelHeight(sorted[i - 1]) / 2
			)
		}
	})

	it("reserves the taller footprint for a wrapped (multi-line) label", () => {
		// A label wrapped to two lines is taller than its single-line form, so
		// the colliding label below must be pushed down further. Encode the
		// wrap as `\n` in `text` (matching how DataLabelsLayer feeds the pass).
		const single: LabelBox[] = [
			{ cx: 0, cy: 0, text: "hello world", fontSize: 10, series: "", index: 0 },
			{ cx: 0, cy: 0, text: "x", fontSize: 10, series: "", index: 1 },
		]
		const wrapped: LabelBox[] = [
			{ cx: 0, cy: 0, text: "hello\nworld", fontSize: 10, series: "", index: 0 },
			{ cx: 0, cy: 0, text: "x", fontSize: 10, series: "", index: 1 },
		]
		const singleGap = nudgeOverlaps(single)[1].cy
		const wrappedGap = nudgeOverlaps(wrapped)[1].cy
		expect(wrappedGap).toBeGreaterThan(singleGap)
	})

	it("does not over-separate on the narrower width of a wrapped label", () => {
		// Two wrapped labels offset horizontally by more than their longest
		// line but less than the unwrapped string: with wrap-aware width they
		// no longer overlap, so neither is nudged.
		const boxes: LabelBox[] = [
			{ cx: 0, cy: 0, text: "aaaa\nbbbb", fontSize: 10, series: "", index: 0 },
			{ cx: 40, cy: 0, text: "aaaa\nbbbb", fontSize: 10, series: "", index: 1 },
		]
		// Longest line = 4 chars → width 4*10*0.6 = 24px; centers 40px apart
		// clear each other (24/2 + 24/2 = 24 < 40).
		const out = nudgeOverlaps(boxes)
		expect(out[1].cy).toBe(0)
	})

	it("two labels nudged below the same collider don't stack on each other (float tangency)", () => {
		// Regression: user's line chart had three wrapped end-of-line labels
		// clustered near the bottom (cys from the real chart). The 2nd and 3rd
		// each collided with the 1st and were nudged to EXACT tangency below
		// it — but the resulting gap float-computes to 35.19999999999999
		// (< 35.2), so the strict `<` overlap test kept re-firing against the
		// 1st box with dy ≈ 1e-14 until the safety bound ran out. Both labels
		// exited at the identical cy, fully overlapping each other. The
		// clearance in the nudge makes each iteration definitively clear its
		// collider, so the 3rd label goes on to resolve against the 2nd.
		const wrapped = "0.0827 Medicare\nAdvantage"
		const boxes: LabelBox[] = [
			{ cx: 865, cy: 493.478, text: wrapped, fontSize: 16, series: "a", index: 0 },
			{ cx: 865, cy: 500.667, text: wrapped, fontSize: 16, series: "b", index: 1 },
			{ cx: 865, cy: 516.072, text: wrapped, fontSize: 16, series: "c", index: 2 },
		]
		const out = nudgeOverlaps(boxes)
		const h = labelHeight(boxes[0])
		for (let i = 0; i < out.length; i++) {
			for (let j = i + 1; j < out.length; j++) {
				expect(Math.abs(out[i].cy - out[j].cy)).toBeGreaterThanOrEqual(h)
			}
		}
	})

	it("preserves the input array (no mutation)", () => {
		// Regression guard: mutating the caller's array would silently change
		// chart anchors elsewhere on the page. The helper returns a fresh
		// copy.
		const boxes: LabelBox[] = [
			{ cx: 0, cy: 0, text: "a", fontSize: 10, series: "", index: 0 },
			{ cx: 0, cy: 0, text: "a", fontSize: 10, series: "", index: 1 },
		]
		nudgeOverlaps(boxes)
		expect(boxes[1].cy).toBe(0)
	})
})

describe("estimateDataLabelMargins", () => {
	it("returns all zeros when labels are disabled (no padding cost)", () => {
		const out = estimateDataLabelMargins({
			enabled: false,
			xOffset: 50,
			yOffset: -30,
			fontSize: 12,
		})
		expect(out).toEqual({ left: 0, right: 0, top: 0, bottom: 0 })
	})

	it("returns ZERO when the offset is within the chart's base margin (no chart-shift)", () => {
		// User-reported regression: dialing a small offset visibly shifted
		// the chart instead of moving the labels. Cause: estimate added
		// margin even for offsets that fit in the existing BASE_MARGIN
		// reserve (24px right, 76px left, 16px top, 64px bottom). Now
		// the helper only requests EXTRA margin for offsets that exceed
		// those built-in reserves.
		const small = estimateDataLabelMargins({
			enabled: true,
			xOffset: 20, // well within BASE_RIGHT (24)
			yOffset: -10, // well within BASE_TOP (16)
			fontSize: 12,
		})
		expect(small).toEqual({ left: 0, right: 0, top: 0, bottom: 0 })
	})

	it("only adds margin for the PORTION of the offset that exceeds the base reserve", () => {
		// xOffset 50 → 50 - BASE_RIGHT (24) = 26 of extra right margin.
		// yOffset -100 → 100 - BASE_TOP (16) = 84 of extra top margin.
		const out = estimateDataLabelMargins({
			enabled: true,
			xOffset: 50,
			yOffset: -100,
			fontSize: 12,
		})
		expect(out.right).toBe(26)
		expect(out.top).toBe(84)
		expect(out.left).toBe(0)
		expect(out.bottom).toBe(0)
	})

	it("zero offsets produce zero margins (no padding when not nudged)", () => {
		const out = estimateDataLabelMargins({
			enabled: true,
			xOffset: 0,
			yOffset: 0,
			fontSize: 12,
		})
		expect(out).toEqual({ left: 0, right: 0, top: 0, bottom: 0 })
	})
})

describe("sampleConnectionPointIndices", () => {
	it("returns every index for 'all'", () => {
		expect(sampleConnectionPointIndices(5, "all", 1)).toEqual([0, 1, 2, 3, 4])
	})

	it("'first-only' / 'last-only' / 'first-and-last' return the named anchors", () => {
		expect(sampleConnectionPointIndices(5, "first-only", 1)).toEqual([0])
		expect(sampleConnectionPointIndices(5, "last-only", 1)).toEqual([4])
		expect(sampleConnectionPointIndices(5, "first-and-last", 1)).toEqual([0, 4])
	})

	it("'every-n' walks by stride and ALWAYS includes the last index even when stride doesn't land on it", () => {
		// 10 points, stride 3 → walks 0, 3, 6, 9. Already lands on last.
		expect(sampleConnectionPointIndices(10, "every-n", 3)).toEqual([0, 3, 6, 9])
		// 10 points, stride 4 → walks 0, 4, 8. Last anchor (9) is added on
		// top so endpoints stay visible. Without this anchor, dense-point
		// lines lose their visual end-of-line marker.
		expect(sampleConnectionPointIndices(10, "every-n", 4)).toEqual([0, 4, 8, 9])
	})

	it("clamps fractional or zero strides to 1 (every point)", () => {
		// Defensive: the panel input could theoretically push 0 or 0.5
		// through; the helper coerces it to a valid step instead of dividing
		// by zero or producing duplicate indices.
		expect(sampleConnectionPointIndices(4, "every-n", 0)).toEqual([0, 1, 2, 3])
		expect(sampleConnectionPointIndices(4, "every-n", 0.5)).toEqual([
			0, 1, 2, 3,
		])
	})

	it("'custom' maps 1-based positions to 0-based, sorted + deduped, dropping out-of-range", () => {
		expect(sampleConnectionPointIndices(10, "custom", 1, [7, 1, 4, 7])).toEqual([
			0, 3, 6,
		])
		// No endpoint anchors: only what the user named.
		expect(sampleConnectionPointIndices(10, "custom", 1, [3])).toEqual([2])
		// Past the end of a shorter line → ignored; 0 and negatives too.
		expect(sampleConnectionPointIndices(3, "custom", 1, [0, -1, 2, 5])).toEqual([
			1,
		])
		expect(sampleConnectionPointIndices(3, "custom", 1, [])).toEqual([])
		// A 1-point line shows its point only when position 1 is listed.
		expect(sampleConnectionPointIndices(1, "custom", 1, [2])).toEqual([])
		expect(sampleConnectionPointIndices(1, "custom", 1, [1])).toEqual([0])
	})

	it("'none' returns nothing", () => {
		expect(sampleConnectionPointIndices(5, "none", 1)).toEqual([])
		expect(sampleConnectionPointIndices(1, "none", 1)).toEqual([])
	})

	it("handles the 0- and 1-point edge cases without throwing", () => {
		expect(sampleConnectionPointIndices(0, "all", 1)).toEqual([])
		expect(sampleConnectionPointIndices(1, "all", 1)).toEqual([0])
		expect(sampleConnectionPointIndices(1, "first-and-last", 1)).toEqual([0])
	})
})

describe("leaderLineSegment", () => {
	// A 20×10 box centered at (10, 5).
	const box = { left: 0, right: 20, top: 0, bottom: 10 }

	it("returns null when the anchor sits inside (or on the edge of) the box — an undisplaced label needs no leader", () => {
		expect(leaderLineSegment({ anchorX: 10, anchorY: 5, ...box })).toBeNull()
		expect(leaderLineSegment({ anchorX: 1, anchorY: 9, ...box })).toBeNull()
		// Exactly on the edge still counts as touching the label.
		expect(leaderLineSegment({ anchorX: 0, anchorY: 5, ...box })).toBeNull()
	})

	it("clips a horizontal approach at the box's near vertical edge", () => {
		const seg = leaderLineSegment({ anchorX: -10, anchorY: 5, ...box })
		expect(seg).toEqual({ x1: -10, y1: 5, x2: 0, y2: 5 })
	})

	it("clips a vertical approach at the box's near horizontal edge", () => {
		const seg = leaderLineSegment({ anchorX: 10, anchorY: 25, ...box })
		expect(seg).toEqual({ x1: 10, y1: 25, x2: 10, y2: 10 })
	})

	it("clips a diagonal approach at whichever edge the anchor→center segment crosses first", () => {
		// Anchor below-right; heading to center (10, 5) it crosses the bottom
		// edge (y=10) before the right edge (x=20): entering the y-slab needs
		// t=0.75, the x-slab only t=0.5 — the LATER entry wins.
		const seg = leaderLineSegment({ anchorX: 30, anchorY: 25, ...box })
		expect(seg?.x1).toBe(30)
		expect(seg?.y1).toBe(25)
		expect(seg?.y2).toBeCloseTo(10)
		expect(seg?.x2).toBeCloseTo(15)
	})
})

describe("spreadOverlaps2D", () => {
	const overlapping = (a: LabelBox, b: LabelBox): boolean =>
		Math.abs(a.cx - b.cx) < labelWidth(a) / 2 + labelWidth(b) / 2 &&
		Math.abs(a.cy - b.cy) < labelHeight(a) / 2 + labelHeight(b) / 2

	it("leaves non-colliding labels exactly where they are", () => {
		const boxes = [
			lb({ index: 0, cx: 0, cy: 0 }),
			lb({ index: 1, cx: 200, cy: 0 }),
			lb({ index: 2, cx: 0, cy: 200 }),
		]
		const out = spreadOverlaps2D(boxes)
		expect(out.map((b) => [b.cx, b.cy])).toEqual([
			[0, 0],
			[200, 0],
			[0, 200],
		])
	})

	it("spreads a colliding pile in MULTIPLE directions (up, down, sideways), not a downward column", () => {
		// Four narrow labels stacked on one point — the map case the 1-D nudge
		// handles worst. Expect: first stays, and the rest fan out around it
		// (closest ring first: verticals, then a horizontal) instead of all
		// marching down.
		const boxes = Array.from({ length: 4 }, (_, i) =>
			lb({ index: i, text: "a", cx: 0, cy: 0 })
		)
		const out = spreadOverlaps2D(boxes)
		// The first label never moves.
		expect([out[0].cx, out[0].cy]).toEqual([0, 0])
		// No pair still collides.
		for (let i = 0; i < out.length; i++) {
			for (let j = i + 1; j < out.length; j++) {
				expect(overlapping(out[i], out[j])).toBe(false)
			}
		}
		const moved = out.slice(1)
		// At least one went UP and one went DOWN...
		expect(moved.some((b) => b.cy < 0)).toBe(true)
		expect(moved.some((b) => b.cy > 0)).toBe(true)
		// ...and one resolved HORIZONTALLY once both verticals were taken.
		expect(moved.some((b) => b.cx !== 0 && b.cy === 0)).toBe(true)
	})

	it("prefers the cheapest clear — a wide label pair separates vertically at one ring", () => {
		// Wide boxes need several rings to clear horizontally but only one
		// vertically, so the second label lands straight above the first.
		const boxes = [
			lb({ index: 0, text: "abcdefghij", cx: 0, cy: 0 }),
			lb({ index: 1, text: "abcdefghij", cx: 0, cy: 0 }),
		]
		const out = spreadOverlaps2D(boxes)
		expect([out[0].cx, out[0].cy]).toEqual([0, 0])
		expect(out[1].cx).toBe(0)
		expect(out[1].cy).toBeLessThan(0)
		expect(overlapping(out[0], out[1])).toBe(false)
	})

	it("does not mutate the input boxes", () => {
		const boxes = [
			lb({ index: 0, cx: 0, cy: 0 }),
			lb({ index: 1, cx: 0, cy: 0 }),
		]
		spreadOverlaps2D(boxes)
		expect(boxes.map((b) => [b.cx, b.cy])).toEqual([
			[0, 0],
			[0, 0],
		])
	})
})

describe("spreadOverlaps2D with an open-space preference", () => {
	// Narrow one-char labels: halfW 3, halfH 5.5 → ring step 12 (one line
	// height + clearance). Two labels stacked on one point; only the second
	// moves, and `prefer` steers where it lands.
	const pile = () => [
		lb({ index: 0, text: "a", cx: 0, cy: 0 }),
		lb({ index: 1, text: "a", cx: 0, cy: 0 }),
	]

	it("picks a preferred candidate over an earlier direction in the SAME ring", () => {
		// Ring 1 up/down are free but not preferred; right (x > 0) is. The
		// spread takes the preferred spot at the same distance.
		const out = spreadOverlaps2D(pile(), { prefer: (x) => x > 0 })
		expect([out[1].cx, out[1].cy]).toEqual([12, 0])
	})

	it("looks a couple rings PAST the first free spot for a preferred one", () => {
		// Nothing preferred on ring 1 (fallback recorded at up), but ring 2's
		// downward candidate reaches preferred territory (y ≥ 24) — within the
		// lookahead, so it wins over the closer non-preferred spot.
		const out = spreadOverlaps2D(pile(), { prefer: (_x, y) => y >= 24 })
		expect([out[1].cx, out[1].cy]).toEqual([0, 24])
	})

	it("settles for the closest free spot when preferred space is beyond the lookahead", () => {
		// Preferred space only 5 rings out (y ≥ 60): too far — the label takes
		// the first plain free candidate (ring 1 up) instead of flying there.
		const out = spreadOverlaps2D(pile(), { prefer: (_x, y) => y >= 60 })
		expect([out[1].cx, out[1].cy]).toEqual([0, -12])
	})

	it("never moves labels that don't collide, whatever `prefer` says", () => {
		const boxes = [
			lb({ index: 0, cx: 0, cy: 0 }),
			lb({ index: 1, cx: 300, cy: 300 }),
		]
		const out = spreadOverlaps2D(boxes, { prefer: () => false })
		expect(out.map((b) => [b.cx, b.cy])).toEqual([
			[0, 0],
			[300, 300],
		])
	})
})

describe("selectEndpointsPerSeries — explicit rank", () => {
	it("ranks by `rank` when every box in the series carries one, ignoring position", () => {
		// A stacked bar's layers share cx; the renderer ranks them by stacking
		// order so "first" = the baseline layer even though pixel-ranking on
		// x would tie and fall through to y.
		const boxes: LabelBox[] = [
			{ cx: 10, cy: 300, text: "top", fontSize: 10, series: "A", index: 0, rank: 2 },
			{ cx: 10, cy: 380, text: "base", fontSize: 10, series: "A", index: 1, rank: 0 },
			{ cx: 10, cy: 340, text: "mid", fontSize: 10, series: "A", index: 2, rank: 1 },
		]
		const tags = selectEndpointsPerSeries(boxes, "y")
		const byText = new Map(
			[...tags.entries()].map(([b, t]) => [b.text, t] as const)
		)
		expect(byText.get("base")).toBe("first")
		expect(byText.get("top")).toBe("last")
		expect(byText.has("mid")).toBe(false)
	})

	it("falls back to position for boxes without a rank", () => {
		const boxes: LabelBox[] = [
			{ cx: 30, cy: 0, text: "right", fontSize: 10, series: "A", index: 0 },
			{ cx: 5, cy: 0, text: "left", fontSize: 10, series: "A", index: 1 },
		]
		const tags = selectEndpointsPerSeries(boxes)
		const byText = new Map(
			[...tags.entries()].map(([b, t]) => [b.text, t] as const)
		)
		expect(byText.get("left")).toBe("first")
		expect(byText.get("right")).toBe("last")
	})
})

describe("alignBoxToAnchorEdge — which edge of the label meets the anchor", () => {
	const single = { cx: 50, cy: 100, text: "12", fontSize: 10 }
	const wrapped = { cx: 50, cy: 100, text: "North\nAmerica\nTotal", fontSize: 10 }
	/** A font whose ink reaches 7 up and 4 down from the drawn point, with
	 *  1px / 2px side bearings — far from symmetric, as real digits are. */
	const ink: LabelInkMeasure = () => ({ above: 7, below: 4, startBearing: 1, endBearing: 2 })

	it("single-line block height is the collision height; wrapped steps 1.2em per line", () => {
		expect(labelBlockHeight(single)).toBeCloseTo(11, 5)
		expect(labelBlockHeight(wrapped)).toBeCloseTo(36, 5)
	})

	it("no vAlign / hAlign / 'middle' leaves the box untouched", () => {
		expect(alignBoxToAnchorEdge(wrapped)).toBe(wrapped)
		expect(alignBoxToAnchorEdge({ ...wrapped, vAlign: "middle" as const }).cy).toBe(100)
	})

	it("hung below, the INK's top meets the anchor; stood above, the ink's bottom — the same gap both ways", () => {
		const below = alignBoxToAnchorEdge({ ...single, vAlign: "top" as const }, ink)
		const above = alignBoxToAnchorEdge({ ...single, vAlign: "bottom" as const }, ink)
		expect(below.cy - ink("12", 10).above).toBeCloseTo(100, 5)
		expect(above.cy + ink("12", 10).below).toBeCloseTo(100, 5)
	})

	it("a wrapped block hangs by its first line's ink top / stands on its last line's ink bottom", () => {
		// Lines step 12px around cy: the first line is drawn 12px above it.
		expect(alignBoxToAnchorEdge({ ...wrapped, vAlign: "top" as const }, ink).cy).toBeCloseTo(
			100 + 12 + 7,
			5
		)
		expect(alignBoxToAnchorEdge({ ...wrapped, vAlign: "bottom" as const }, ink).cy).toBeCloseTo(
			100 - 12 - 4,
			5
		)
	})

	it("without a measured font, the estimate keeps digits' ink above the drawn point taller than below", () => {
		const est = estimateLabelInk("12", 10)
		expect(est.above).toBeGreaterThan(est.below)
		expect(est.above + est.below).toBeCloseTo(LABEL_INK_EM.tall * 10, 5)
		// A descender drops the bottom; letters without ascenders lower the top.
		expect(estimateLabelInk("gap", 10).below).toBeGreaterThan(est.below)
		expect(estimateLabelInk("ace", 10).above).toBeLessThan(est.above)
		expect(alignBoxToAnchorEdge({ ...single, vAlign: "top" as const }).cy).toBeCloseTo(
			100 + est.above,
			5
		)
	})

	it("a forced side alignment takes the ink's side bearing off, so the ink meets the anchor", () => {
		expect(alignBoxToAnchorEdge({ ...single, hAlign: "left" as const }, ink).cx).toBeCloseTo(49, 5)
		expect(alignBoxToAnchorEdge({ ...single, hAlign: "right" as const }, ink).cx).toBeCloseTo(52, 5)
	})

	it("a label with a text background meets the anchor with its frame's edge, on both axes", () => {
		const frame = { x: 3, y: 2 }
		expect(
			alignBoxToAnchorEdge({ ...single, frame, vAlign: "top" as const }, ink).cy
		).toBeCloseTo(100 + 5.5 + 2, 5)
		expect(
			alignBoxToAnchorEdge({ ...single, frame, vAlign: "bottom" as const }, ink).cy
		).toBeCloseTo(100 - 5.5 - 2, 5)
		expect(alignBoxToAnchorEdge({ ...single, frame, hAlign: "left" as const }, ink).cx).toBe(53)
		expect(alignBoxToAnchorEdge({ ...single, frame, hAlign: "right" as const }, ink).cx).toBe(47)
	})
})
