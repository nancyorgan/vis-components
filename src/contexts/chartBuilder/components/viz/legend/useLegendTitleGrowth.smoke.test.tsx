import { useRef } from "react"
import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { useLegendTitleGrowth } from "./useLegendTitleGrowth"

const Probe = ({
	measure,
	onGrowth,
}: {
	measure: (growth: number) => number
	onGrowth: (growth: number) => void
}) => {
	const ref = useRef<HTMLDivElement | null>(null)
	// The DOM carries the lift to the measure, as the real legend's does.
	const growth = useLegendTitleGrowth(ref, (el) =>
		measure(Number(el.getAttribute("data-lift"))),
	)
	onGrowth(growth)
	return <div ref={ref} data-lift={growth} />
}

describe("useLegendTitleGrowth", () => {
	it("returns a measure that holds still", () => {
		const seen: number[] = []
		render(<Probe measure={() => 18} onGrowth={(g) => seen.push(g)} />)
		expect(seen.at(-1)).toBe(18)
	})

	it("settles on the smaller lift when the measure flips with the lift", () => {
		// Lifted → the title unwraps (0); not lifted → it wraps (18).
		const seen: number[] = []
		expect(() =>
			render(
				<Probe
					measure={(growth) => (growth > 0 ? 0 : 18)}
					onGrowth={(g) => seen.push(g)}
				/>,
			),
		).not.toThrow()
		expect(seen.at(-1)).toBe(0)
		expect(seen.length).toBeLessThan(10)
	})
})
