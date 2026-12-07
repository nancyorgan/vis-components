import { describe, expect, it } from "vitest"

import { labelledTickFlags } from "./tickLabelEvery"

const labelled = (values: unknown[], every?: number) => {
	const flags = labelledTickFlags(values, every)
	return values.filter((_, i) => flags[i])
}

describe("labelledTickFlags", () => {
	it("labels every tick when unset or 1", () => {
		expect(labelled([0, 5, 10])).toEqual([0, 5, 10])
		expect(labelled([0, 5, 10], 1)).toEqual([0, 5, 10])
	})

	it("counts evenly spaced numbers from zero", () => {
		expect(labelled([0, 5, 10, 15, 20], 2)).toEqual([0, 10, 20])
		// The axis starting off a round value still labels the round ones.
		expect(labelled([5, 10, 15, 20, 25], 2)).toEqual([10, 20])
		expect(labelled([-15, -10, -5, 0, 5, 10], 2)).toEqual([-10, 0, 10])
		expect(labelled([0, 0.1, 0.2, 0.30000000000000004, 0.4], 2)).toEqual([0, 0.2, 0.4])
	})

	it("labels every 10th tick", () => {
		const ticks = Array.from({ length: 31 }, (_, i) => i)
		expect(labelled(ticks, 10)).toEqual([0, 10, 20, 30])
	})

	it("counts from the first tick when no tick is a multiple", () => {
		expect(labelled([5, 10, 15], 10)).toEqual([5])
	})

	it("counts dates and uneven ticks from the first tick", () => {
		const dates = [2000, 2001, 2002, 2003].map((y) => new Date(y, 0, 1))
		expect(labelled(dates, 2)).toEqual([dates[0], dates[2]])
		expect(labelled([0, 5, 7, 10, 15], 2)).toEqual([0, 7, 15])
	})
})
