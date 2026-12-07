import { hierarchy, pack, type HierarchyCircularNode } from "d3-hierarchy"
import { describe, expect, it } from "vitest"

import { packIntoRect } from "./packLayout"

type Datum = { value?: number; children?: Datum[] }

const PAD = 3

const layout = (data: Datum, w: number, h: number) =>
	packIntoRect(
		hierarchy<Datum>(data)
			.sum((d) => (d.children ? 0 : (d.value ?? 0)))
			.sort((a, b) => (b.value ?? 0) - (a.value ?? 0)),
		w,
		h,
		() => PAD
	)

const flat = (values: number[]): Datum => ({
	children: values.map((value) => ({ value })),
})

const SCORES = [7, 7, 2, 1, 10, 10, 2, 8, 2]

const leavesOf = (root: HierarchyCircularNode<Datum>) =>
	root.leaves().filter((n) => n.r > 0)

const expectInside = (
	root: HierarchyCircularNode<Datum>,
	w: number,
	h: number
) => {
	for (const n of root.descendants()) {
		if (n.depth === 0 || n.r <= 0) continue
		expect(n.x - n.r).toBeGreaterThanOrEqual(-0.01)
		expect(n.y - n.r).toBeGreaterThanOrEqual(-0.01)
		expect(n.x + n.r).toBeLessThanOrEqual(w + 0.01)
		expect(n.y + n.r).toBeLessThanOrEqual(h + 0.01)
	}
}

const expectNoOverlap = (root: HierarchyCircularNode<Datum>) => {
	const leaves = leavesOf(root)
	for (let i = 0; i < leaves.length; i++) {
		for (let j = i + 1; j < leaves.length; j++) {
			const a = leaves[i]
			const b = leaves[j]
			expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(
				a.r + b.r - 0.01
			)
		}
	}
}

describe("packIntoRect", () => {
	it.each([
		[900, 200],
		[200, 900],
		[400, 400],
		[1200, 90],
	])("fits a %i×%i panel without overlaps", (w, h) => {
		const root = layout(flat(SCORES), w, h)
		expectInside(root, w, h)
		expectNoOverlap(root)
	})

	it("spreads along a wide panel: circles draw larger than d3's round pack", () => {
		const w = 900
		const h = 200
		const root = layout(flat(SCORES), w, h)
		const round = pack<Datum>().size([w, h]).padding(PAD)(
			hierarchy<Datum>(flat(SCORES))
				.sum((d) => d.value ?? 0)
				.sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
		)
		const biggest = (r: HierarchyCircularNode<Datum>) =>
			Math.max(...r.leaves().map((n) => n.r))
		expect(biggest(root)).toBeGreaterThan(biggest(round) * 1.4)
		const xs = leavesOf(root).map((n) => n.x)
		expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(w * 0.6)
	})

	it("spreads down a tall panel the same way it spreads across a wide one", () => {
		const wide = layout(flat(SCORES), 900, 200)
		const tall = layout(flat(SCORES), 200, 900)
		const wideLeaves = wide.leaves()
		tall.leaves().forEach((n, i) => {
			expect(n.r).toBeCloseTo(wideLeaves[i].r, 6)
			expect(n.y).toBeCloseTo(wideLeaves[i].x, 6)
			expect(n.x).toBeCloseTo(wideLeaves[i].y, 6)
		})
	})

	it("keeps circle area proportional to value", () => {
		const root = layout(flat(SCORES), 900, 200)
		const leaves = leavesOf(root)
		const ratio = leaves[0].r ** 2 / (leaves[0].value ?? 1)
		for (const n of leaves) {
			expect(n.r ** 2 / (n.value ?? 1)).toBeCloseTo(ratio, 6)
		}
	})

	it("keeps children inside their group and groups apart", () => {
		const data: Datum = {
			children: [
				{ children: [{ value: 5 }, { value: 3 }, { value: 1 }] },
				{ children: [{ value: 4 }, { value: 4 }] },
				{ children: [{ value: 9 }] },
				{ value: 2 },
			],
		}
		const w = 800
		const h = 240
		const root = layout(data, w, h)
		expectInside(root, w, h)
		expectNoOverlap(root)
		for (const n of root.descendants()) {
			if (n.depth < 2 || n.r <= 0 || !n.parent) continue
			const p = n.parent
			expect(Math.hypot(n.x - p.x, n.y - p.y) + n.r).toBeLessThanOrEqual(
				p.r + 0.01
			)
		}
	})

	it("survives all-zero and single-circle data", () => {
		const zero = layout(flat([0, 0]), 300, 100)
		expect(zero.leaves().every((n) => n.r === 0)).toBe(true)
		const one = layout(flat([4]), 300, 100)
		expect(one.leaves()[0].r).toBeCloseTo(50 - PAD / 2, 1)
		expect(one.leaves()[0].x).toBeCloseTo(150, 6)
	})
})
