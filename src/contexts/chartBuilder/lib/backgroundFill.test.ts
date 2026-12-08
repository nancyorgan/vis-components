import { describe, expect, it } from "vitest"
import {
	backgroundOverWhite,
	backgroundPaint,
	customBackgroundSeed,
	resolveBackgroundFill,
	resolveChartBackground,
	themeBackgroundFill,
	themeChartBackground,
	withCustomBackground,
} from "./backgroundFill"

describe("backgroundFill", () => {
	it("reads a theme's null color as nothing painted", () => {
		expect(themeBackgroundFill(null, 1)).toEqual({ color: "#ffffff", opacity: 0 })
		expect(themeBackgroundFill("#123456", 2)).toEqual({ color: "#123456", opacity: 1 })
		expect(
			themeChartBackground({ chartBackgroundColor: "#0a1e33", chartBackgroundOpacity: 0.4 })
		).toEqual({ color: "#0a1e33", opacity: 0.4 })
	})

	it("paints transparent, the color itself, or an rgba", () => {
		expect(backgroundPaint({ color: "#123456", opacity: 0 })).toBe("transparent")
		expect(backgroundPaint({ color: "#123456", opacity: 1 })).toBe("#123456")
		expect(backgroundPaint({ color: "#fff", opacity: 0.5 })).toBe("rgba(255, 255, 255, 0.5)")
	})

	it("composites over white for text contrast", () => {
		expect(backgroundOverWhite({ color: "#000000", opacity: 0 })).toBe("#ffffff")
		expect(backgroundOverWhite({ color: "#000000", opacity: 1 })).toBe("#000000")
		expect(backgroundOverWhite({ color: "#000000", opacity: 0.5 })).toBe("#808080")
	})

	it("a Custom wins; absent or null is the theme's; a partial one takes the theme's color", () => {
		const theme = { color: "#fafafa", opacity: 0.8 }
		expect(resolveBackgroundFill(undefined, theme)).toBe(theme)
		expect(resolveBackgroundFill(null, theme)).toBe(theme)
		expect(resolveBackgroundFill({ color: "#ff0000", opacity: 0.2 }, theme)).toEqual({
			color: "#ff0000",
			opacity: 0.2,
		})
		expect(resolveBackgroundFill({ opacity: 0.3 }, theme)).toEqual({ color: "#fafafa", opacity: 0.3 })
		expect(
			resolveChartBackground({}, { chartBackgroundColor: null, chartBackgroundOpacity: 1 }).opacity
		).toBe(0)
	})

	it("Custom starts at the theme's look, opaque when that is transparent; a pick completes from it", () => {
		expect(customBackgroundSeed({ color: "#abcdef", opacity: 0.6 })).toEqual({
			color: "#abcdef",
			opacity: 0.6,
		})
		expect(customBackgroundSeed({ color: "#ffffff", opacity: 0 })).toEqual({
			color: "#ffffff",
			opacity: 1,
		})
		const theme = { color: "#abcdef", opacity: 0.6 }
		expect(withCustomBackground(null, { opacity: 0.2 }, theme)).toEqual({ color: "#abcdef", opacity: 0.2 })
		expect(withCustomBackground({ color: "#000000", opacity: 1 }, { opacity: 0.2 }, theme)).toEqual({
			color: "#000000",
			opacity: 0.2,
		})
	})
})
