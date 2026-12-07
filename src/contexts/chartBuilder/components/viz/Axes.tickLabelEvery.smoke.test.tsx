import { render } from "@testing-library/react"
import { scaleLinear } from "d3-scale"
import { describe, expect, it } from "vitest"

import { DEFAULT_AXIS_CONFIG } from "../../lib/channelConfig"

import { Axis } from "./Axes"

/** "Label every tick" unchecked (`tickLabelEvery`): a continuous axis keeps
 *  every tick mark and labels only every Nth tick. */

const inner = { x0: 80, y0: 20, x1: 380, y1: 280 }
const TICK_COLOR = "#123456"

const draw = (tickLabelEvery?: number) => {
	const { container } = render(
		<svg width={400} height={300}>
			<Axis
				scale={scaleLinear().domain([0, 100]).range([80, 380])}
				orientation="x"
				inner={inner}
				label=""
				fieldType="quantitative"
				config={{
					...DEFAULT_AXIS_CONFIG,
					tickCount: 10,
					tickmarks: { color: TICK_COLOR, thickness: 1, length: 5 },
					tickLabelEvery,
				}}
			/>
		</svg>
	)
	return {
		labels: [...container.querySelectorAll("[data-vc-tick-label]")].map(
			(t) => t.textContent
		),
		marks: [...container.querySelectorAll("line")].filter(
			(l) => l.getAttribute("stroke") === TICK_COLOR
		).length,
	}
}

describe("Axis: label every Nth tick", () => {
	it("labels every tick by default", () => {
		const { labels, marks } = draw()
		expect(labels).toHaveLength(11)
		expect(marks).toBe(11)
	})

	it("keeps every tick mark and labels every 2nd tick", () => {
		const { labels, marks } = draw(2)
		expect(labels).toEqual(["0", "20", "40", "60", "80", "100"])
		expect(marks).toBe(11)
	})

	it("labels every 5th tick", () => {
		const { labels, marks } = draw(5)
		expect(labels).toEqual(["0", "50", "100"])
		expect(marks).toBe(11)
	})
})

describe("Axis: spine meets a tick mark at its end", () => {
	const spine = (thickness: number, length = 5) => {
		const { container } = render(
			<svg width={400} height={300}>
				<Axis
					scale={scaleLinear().domain([0, 100]).range([80, 380])}
					orientation="x"
					inner={inner}
					label=""
					fieldType="quantitative"
					config={{
						...DEFAULT_AXIS_CONFIG,
						tickmarks: { color: TICK_COLOR, thickness, length },
						spine: { color: "#654321", thickness: 2 },
					}}
				/>
			</svg>
		)
		const line = [...container.querySelectorAll("line")].find(
			(l) => l.getAttribute("stroke") === "#654321"
		)
		return [Number(line?.getAttribute("x1")), Number(line?.getAttribute("x2"))]
	}

	it("runs half a tick width past an end that carries a tick mark", () => {
		// Ticks at 0 and 100 sit exactly on the spine's ends (80 and 380).
		expect(spine(4)).toEqual([78, 382])
	})

	it("stays at the plot edge when no tick marks draw", () => {
		expect(spine(4, 0)).toEqual([80, 380])
		expect(spine(0)).toEqual([80, 380])
	})
})
