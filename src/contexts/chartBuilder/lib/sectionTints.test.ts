import { describe, expect, it } from "vitest"

import {
	SECTION_COLORS,
	isSectionTintId,
	sanitizeSectionTints,
	sectionColorOf,
	sectionColorSwatch,
	withSectionColor,
} from "./sectionTints"

describe("SECTION_COLORS", () => {
	it("offers purple first, then the six tints in the picker's order", () => {
		expect(SECTION_COLORS.map((c) => c.id)).toEqual([
			"purple",
			"blue",
			"green",
			"orange",
			"pink",
			"maroon",
			"black",
		])
		expect(SECTION_COLORS.map((c) => c.name)).toEqual([
			"Purple",
			"Bright blue",
			"Emerald",
			"Orange",
			"Hot pink",
			"Maroon",
			"Black",
		])
	})
})

describe("isSectionTintId", () => {
	it("accepts the stored tints only — purple is never stored", () => {
		expect(isSectionTintId("blue")).toBe(true)
		expect(isSectionTintId("black")).toBe(true)
		expect(isSectionTintId("purple")).toBe(false)
		expect(isSectionTintId("magenta")).toBe(false)
		expect(isSectionTintId(3)).toBe(false)
		expect(isSectionTintId(null)).toBe(false)
	})
})

describe("sanitizeSectionTints", () => {
	it("keeps known tints keyed by section title", () => {
		expect(sanitizeSectionTints({ Legend: "pink", "Data table": "black" })).toEqual({
			Legend: "pink",
			"Data table": "black",
		})
	})

	it("drops unknown ids, purple and non-strings (they read as purple)", () => {
		expect(
			sanitizeSectionTints({
				Legend: "magenta",
				Caption: "purple",
				Titles: 7,
				Maps: null,
				Fields: { id: "blue" },
				Encodings: "green",
			})
		).toEqual({ Encodings: "green" })
	})

	it("reads anything but a plain object as no choices", () => {
		for (const raw of [null, undefined, "pink", 4, true, ["blue"]])
			expect(sanitizeSectionTints(raw)).toEqual({})
	})
})

describe("sectionColorOf", () => {
	it("is the stored tint, else purple", () => {
		const tints = { Legend: "pink" } as const
		expect(sectionColorOf(tints, "Legend")).toBe("pink")
		expect(sectionColorOf(tints, "Caption")).toBe("purple")
		// Inherited object keys are not choices.
		expect(sectionColorOf(tints, "toString")).toBe("purple")
	})
})

describe("withSectionColor", () => {
	it("stores a tint under the section's title", () => {
		expect(withSectionColor({}, "Legend", "orange")).toEqual({
			Legend: "orange",
		})
		expect(
			withSectionColor({ Legend: "orange" }, "Legend", "maroon")
		).toEqual({ Legend: "maroon" })
	})

	it("removes the entry for purple instead of storing it", () => {
		const next = withSectionColor(
			{ Legend: "orange", Caption: "blue" },
			"Legend",
			"purple"
		)
		expect(next).toEqual({ Caption: "blue" })
		expect(Object.hasOwn(next, "Legend")).toBe(false)
	})

	it("returns the same object when nothing changes", () => {
		const tints = { Legend: "orange" } as const
		expect(withSectionColor(tints, "Legend", "orange")).toBe(tints)
		expect(withSectionColor(tints, "Caption", "purple")).toBe(tints)
	})

	it("leaves the input untouched", () => {
		const tints = { Legend: "orange" } as const
		withSectionColor(tints, "Legend", "purple")
		expect(tints).toEqual({ Legend: "orange" })
	})
})

describe("sectionColorSwatch", () => {
	it("names the chip's CSS variable", () => {
		expect(sectionColorSwatch("purple")).toBe("var(--vc-tint-swatch-purple)")
		expect(sectionColorSwatch("green")).toBe("var(--vc-tint-swatch-green)")
	})
})
