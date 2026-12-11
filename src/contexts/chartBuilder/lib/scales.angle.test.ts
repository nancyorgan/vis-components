import { describe, expect, it } from "vitest"

import { angleCategories, angleLevelDegrees, makeAngleScale } from "./scales"

const deg = (rad: number | null) => (rad === null ? null : Math.round((rad * 180) / Math.PI))
const FULL = { minAngle: -180, maxAngle: 180 }

describe("Angle on a category (Nancy, 2026-12-10)", () => {
	it("spreads its levels over a full turn without the last pointing where the first does", () => {
		expect([0, 1, 2].map((i) => angleLevelDegrees(i, 3, -180, 180))).toEqual([-180, -60, 60])
		// A part of a turn: from Min to Max, both ends.
		expect([0, 1, 2].map((i) => angleLevelDegrees(i, 3, 0, 90))).toEqual([0, 45, 90])
		expect(angleLevelDegrees(0, 1, -180, 180)).toBe(-180)
	})

	it("ranks the levels first seen, or by the pinned order", () => {
		expect(angleCategories(["b", "a", "b", "c"], "categorical")).toEqual(["b", "a", "c"])
		expect(angleCategories(["b", "a", "c"], "categorical", ["c", "b", "a"])).toEqual(["c", "b", "a"])
		// Numbers turn by value: no categories.
		expect(angleCategories(["1", "2"], "quantitative")).toBeNull()
		expect(angleCategories(["1", "2"], "ordinal")).toBeNull()
	})

	it("a chart saved before keeps the spread it was made with: first at Min, last at Max (Nancy's round 4: keep)", () => {
		expect([0, 1, 2].map((i) => angleLevelDegrees(i, 3, -180, 180, "ends"))).toEqual([-180, 0, 180])
		const scale = makeAngleScale(["a", "b", "c"], "categorical", { ...FULL, levelSpread: "ends" })
		expect(["a", "b", "c"].map((v) => deg(scale(v)))).toEqual([-180, 0, 180])
	})

	it("a level's own angle wins over the spread", () => {
		const scale = makeAngleScale(["a", "b", "c"], "categorical", { ...FULL, overrides: { b: 90 } })
		expect(["a", "b", "c"].map((v) => deg(scale(v)))).toEqual([-180, 90, 60])
		expect(scale("z")).toBeNull()
	})

	it("a number still turns from Min to Max by value: a full turn's ends are one bearing", () => {
		const scale = makeAngleScale(["0", "5", "10"], "quantitative", FULL)
		expect(["0", "5", "10"].map((v) => deg(scale(v)))).toEqual([-180, 0, 180])
	})
})
