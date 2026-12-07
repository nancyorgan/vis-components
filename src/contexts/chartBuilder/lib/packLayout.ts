// Circle packing that fills a RECTANGLE.
//
// d3's `pack()` always arranges circles into one enclosing circle, then
// fits that circle to the shorter side of the panel — so a wide, short
// chart (or a tall, narrow one) leaves most of its long side empty.
//
// `packIntoRect` keeps d3's packing inside every group (a group IS a
// circle), but arranges the TOP-LEVEL circles to suit the panel's shape
// and scales the result to the panel by its bounding box:
//  - up to GREEDY_LIMIT circles: each circle goes to the free spot that
//    leaves the cluster's bounding box fitting the panel best
//    (`packSiblingsToAspect`);
//  - beyond that: d3's front-chain packer with its "closest to the center"
//    rule stretched along the long side, so the cluster grows as an
//    ellipse rather than a disc (`packSiblingsStretched`).

import {
	pack,
	type HierarchyCircularNode,
	type HierarchyNode,
} from "d3-hierarchy"

type Circle = { x: number; y: number; r: number }

type ChainNode = { c: Circle; next: ChainNode; previous: ChainNode }

const link = (c: Circle): ChainNode => {
	const node = { c } as ChainNode
	node.next = node
	node.previous = node
	return node
}

/** Positions `c` tangent to both `a` and `b` (d3-hierarchy's `place`). */
const place = (b: Circle, a: Circle, c: Circle): void => {
	const dx = b.x - a.x
	const dy = b.y - a.y
	const d2 = dx * dx + dy * dy
	if (d2) {
		let a2 = a.r + c.r
		a2 *= a2
		let b2 = b.r + c.r
		b2 *= b2
		if (a2 > b2) {
			const x = (d2 + b2 - a2) / (2 * d2)
			const y = Math.sqrt(Math.max(0, b2 / d2 - x * x))
			c.x = b.x - x * dx - y * dy
			c.y = b.y - x * dy + y * dx
		} else {
			const x = (d2 + a2 - b2) / (2 * d2)
			const y = Math.sqrt(Math.max(0, a2 / d2 - x * x))
			c.x = a.x + x * dx - y * dy
			c.y = a.y + x * dy + y * dx
		}
	} else {
		c.x = a.x + c.r
		c.y = a.y
	}
}

const intersects = (a: Circle, b: Circle): boolean => {
	const dr = a.r + b.r - 1e-6
	const dx = b.x - a.x
	const dy = b.y - a.y
	return dr > 0 && dr * dr > dx * dx + dy * dy
}

/**
 * d3-hierarchy's `packSiblings` front-chain algorithm with one change: the
 * next circle goes to the chain pair nearest the center under a metric that
 * counts distance along y `stretch` times as much as along x. `stretch` 1
 * is d3's round cluster; larger values spread the cluster along x.
 * Writes `x` / `y` on each circle (origin = the first circles' centroid).
 */
export const packSiblingsStretched = (
	circles: Circle[],
	stretch: number
): void => {
	const n = circles.length
	if (n === 0) return
	const first = circles[0]
	first.x = 0
	first.y = 0
	if (n === 1) return
	const second = circles[1]
	first.x = -second.r
	second.x = first.r
	second.y = 0
	if (n === 2) return
	place(second, first, circles[2])

	const s2 = stretch * stretch
	const score = (node: ChainNode): number => {
		const a = node.c
		const b = node.next.c
		const ab = a.r + b.r
		const dx = (a.x * b.r + b.x * a.r) / ab
		const dy = (a.y * b.r + b.y * a.r) / ab
		return dx * dx + s2 * dy * dy
	}

	// The front chain starts as the first three circles.
	let a = link(first)
	let b = link(second)
	const third = link(circles[2])
	a.next = third.previous = b
	b.next = a.previous = third
	third.next = b.previous = a

	let i = 3
	while (i < n) {
		const circle = circles[i]
		place(a.c, b.c, circle)

		// The nearest chain circle the new one would overlap, if any: cut
		// the chain back to it and try again between the new pair.
		let j = b.next
		let k = a.previous
		let sj = b.c.r
		let sk = a.c.r
		let hit = false
		do {
			if (sj <= sk) {
				if (intersects(j.c, circle)) {
					b = j
					a.next = b
					b.previous = a
					hit = true
					break
				}
				sj += j.c.r
				j = j.next
			} else {
				if (intersects(k.c, circle)) {
					a = k
					a.next = b
					b.previous = a
					hit = true
					break
				}
				sk += k.c.r
				k = k.previous
			}
		} while (j !== k.next)
		if (hit) continue

		// Insert the new circle between a and b.
		const node = link(circle)
		node.previous = a
		node.next = b
		a.next = node
		b.previous = node
		b = node

		// The next circle goes beside the pair nearest the center.
		let bestScore = score(a)
		let walk = b.next
		while (walk !== b) {
			const sc = score(walk)
			if (sc < bestScore) {
				a = walk
				bestScore = sc
			}
			walk = walk.next
		}
		b = a.next
		i += 1
	}
}

/** Above this many top-level circles the greedy packer (cubic in the
 * count: ~30ms at 100) hands over to the stretched front chain. */
const GREEDY_LIMIT = 100

/**
 * Greedy packer for a `long` × `short` panel (long side along x). Circles
 * are placed in the order given; each goes to whichever free spot leaves
 * the cluster's bounding box fitting the panel best — ties go to the spot
 * nearest the cluster's center, measured in panel proportions. A cluster
 * therefore fills a row along the long side before it grows across the
 * short one. Candidate spots: tangent to two placed circles (either side),
 * or beside one placed circle — level with it, or flush with the cluster's
 * top or bottom edge.
 */
export const packSiblingsToAspect = (
	circles: Circle[],
	long: number,
	short: number
): void => {
	const n = circles.length
	if (n === 0) return
	const first = circles[0]
	first.x = 0
	first.y = 0
	let x0 = -first.r
	let x1 = first.r
	let y0 = -first.r
	let y1 = first.r

	type Spot = { x: number; y: number; fit: number; center: number }
	const probe: Circle = { x: 0, y: 0, r: 0 }
	for (let i = 1; i < n; i++) {
		const circle = circles[i]
		const r = circle.r
		probe.r = r
		const mx = (x0 + x1) / 2
		const my = (y0 + y1) / 2
		const spots: Spot[] = []
		const add = (x: number, y: number) => {
			const fit = Math.max(
				(Math.max(x1, x + r) - Math.min(x0, x - r)) / long,
				(Math.max(y1, y + r) - Math.min(y0, y - r)) / short
			)
			const center = ((x - mx) / long) ** 2 + ((y - my) / short) ** 2
			spots.push({ x, y, fit, center })
		}
		for (let j = 0; j < i; j++) {
			const a = circles[j]
			const reach = a.r + r
			// Beside one circle: level with it, or flush with the cluster's
			// top / bottom edge where that still touches it.
			for (const y of [a.y, y0 + r, y1 - r]) {
				const dy = y - a.y
				if (Math.abs(dy) > reach) continue
				const dx = Math.sqrt(reach * reach - dy * dy)
				add(a.x - dx, y)
				add(a.x + dx, y)
			}
			// Tangent to two circles, on either side of the pair.
			for (let m = j + 1; m < i; m++) {
				const b = circles[m]
				if (Math.hypot(b.x - a.x, b.y - a.y) > a.r + b.r + 2 * r) continue
				place(a, b, probe)
				add(probe.x, probe.y)
				place(b, a, probe)
				add(probe.x, probe.y)
			}
		}
		spots.sort((p, q) =>
			Math.abs(p.fit - q.fit) > 1e-9 * Math.max(p.fit, q.fit)
				? p.fit - q.fit
				: p.center - q.center
		)
		// No free spot (cannot happen — the level spot beside the outermost
		// circle is always free): park it clear of the cluster.
		circle.x = x1 + r
		circle.y = my
		for (const spot of spots) {
			probe.x = spot.x
			probe.y = spot.y
			let free = true
			for (let j = 0; j < i; j++) {
				if (intersects(circles[j], probe)) {
					free = false
					break
				}
			}
			if (free) {
				circle.x = spot.x
				circle.y = spot.y
				break
			}
		}
		x0 = Math.min(x0, circle.x - r)
		x1 = Math.max(x1, circle.x + r)
		y0 = Math.min(y0, circle.y - r)
		y1 = Math.max(y1, circle.y + r)
	}
}

type Arrangement = {
	packer: (circles: Circle[]) => void
	k: number
	circles: Circle[]
	x0: number
	y0: number
	bw: number
	bh: number
}

/**
 * Packs `root` (already `.sum()`-ed and sorted) into a `width` × `height`
 * rectangle. Leaf circle AREA stays proportional to `value`; every circle
 * shares one scale. `padding` is the px gap between a node's children
 * (and inside its rim), as in d3's `pack().padding`.
 *
 * A few arrangements of the top-level circles are tried (d3's round one
 * always among them); the one that lets the circles draw largest wins.
 */
export const packIntoRect = <T>(
	root: HierarchyNode<T>,
	width: number,
	height: number,
	padding: (node: HierarchyNode<T>) => number
): HierarchyCircularNode<T> => {
	const long = Math.max(width, height)
	const short = Math.min(width, height)
	const tall = height > width
	const aspect = short > 0 ? long / short : 1
	type Packer = (circles: Circle[]) => void
	const stretched =
		(stretch: number): Packer =>
		(circles) =>
			packSiblingsStretched(circles, stretch)
	const packersFor = (count: number): Packer[] =>
		count <= GREEDY_LIMIT
			? [stretched(1), (circles) => packSiblingsToAspect(circles, long, short)]
			: aspect < 1.02
				? [stretched(1)]
				: [1, aspect ** 0.5, aspect, aspect ** 1.5, aspect ** 2].map(stretched)

	// Padding is in px but the layout runs in value units, and the scale
	// between them is only known once the circles are placed — so settle
	// it over a few passes (d3's own pack does the same in two).
	let unitsPerPx = 0
	let packed = root as HierarchyCircularNode<T>
	let tops: Array<HierarchyCircularNode<T>> = []
	let best: Arrangement | null = null
	for (let passIdx = 0; passIdx < 3; passIdx++) {
		const scale = unitsPerPx
		packed = pack<T>()
			.radius((n) => Math.sqrt(Math.max(n.value ?? 0, 0)))
			.padding((n) => (n.depth === 0 ? 0 : padding(n) * scale))(root)
		tops = (packed.children ?? []).filter((c) => c.r > 0)
		const halfGap = (padding(root) * scale) / 2
		let passBest: Arrangement | null = null
		// The first pass picks the arrangement; later passes only re-settle
		// the padding scale for it.
		const packers: Packer[] = best ? [best.packer] : packersFor(tops.length)
		for (const packSiblings of packers) {
			const circles = tops.map((c) => ({ x: 0, y: 0, r: c.r + halfGap }))
			packSiblings(circles)
			let x0 = Infinity
			let y0 = Infinity
			let x1 = -Infinity
			let y1 = -Infinity
			for (const c of circles) {
				x0 = Math.min(x0, c.x - c.r)
				y0 = Math.min(y0, c.y - c.r)
				x1 = Math.max(x1, c.x + c.r)
				y1 = Math.max(y1, c.y + c.r)
			}
			const bw = x1 - x0
			const bh = y1 - y0
			if (!(bw > 0 && bh > 0)) continue
			const k = Math.min(long / bw, short / bh)
			if (!passBest || k > passBest.k) {
				passBest = { packer: packSiblings, k, circles, x0, y0, bw, bh }
			}
		}
		best = passBest
		if (!best) break
		unitsPerPx = 1 / best.k
	}

	// Nothing has a size: collapse everything to the panel center.
	packed.each((n) => {
		if (best && n.depth > 0) return
		n.x = width / 2
		n.y = height / 2
		n.r = n.depth === 0 ? short / 2 : 0
	})
	if (!best) return packed

	const { k, circles, x0, y0, bw, bh } = best
	const placed = new Set(tops)
	for (const child of packed.children ?? []) {
		if (placed.has(child)) continue
		child.each((n) => {
			n.x = width / 2
			n.y = height / 2
			n.r = 0
		})
	}
	tops.forEach((top, idx) => {
		const c = circles[idx]
		// Along the long side / across the short side, centered.
		const alongLong = (c.x - x0 - bw / 2) * k + long / 2
		const acrossShort = (c.y - y0 - bh / 2) * k + short / 2
		const nx = tall ? acrossShort : alongLong
		const ny = tall ? alongLong : acrossShort
		const ox = top.x
		const oy = top.y
		top.each((n) => {
			n.x = nx + (n.x - ox) * k
			n.y = ny + (n.y - oy) * k
			n.r *= k
		})
	})
	return packed
}
