// @vitest-environment node
import { describe, expect, it } from "vitest"

import catalog from "../settingCatalog.json"
import { describePath } from "./templateDiff"
import { readableKey, settingName } from "./templateSettingNames"

/** A stand-in for a key that is the user's own word (a category value, a
 *  variable name); it must come through untouched. */
const USER_KEY = "North East_fieldHue"

/** Every stored setting path, as the diff would hand it to `describePath`:
 *  the root (a body key, or a `channelConfigs` key) and the keys below. */
const catalogRows = (): Array<{ path: string; label: string }> =>
	Object.keys(catalog.paths).flatMap((path) => {
		const keys = path
			.replace(/\[\]/g, ".0")
			.split(".")
			.map((k) => (k === "*" ? USER_KEY : k))
		const [root, ...rest] = keys[0] === "channelConfigs" ? keys.slice(1) : keys
		if (root === undefined) return []
		return [{ path, label: describePath(rest, root, true) }]
	})

describe("template setting names", () => {
	it("names the encoding shelf's rows as the shelf does", () => {
		expect(describePath(["hue", "field"], "encodings", true)).toBe("Color › Variable")
		expect(describePath(["area", "field"], "encodings", true)).toBe("Size › Variable")
		expect(describePath(["x", "field"], "encodings", true)).toBe("X position › Variable")
		expect(describePath(["value", "fields"], "dataLabelsEncodings", true)).toBe("Value › Variables")
	})

	it("uses the panels' labels for titles, legends and axes", () => {
		expect(describePath(["fontOverrides", "xAxisTitle", "size"], "labelsConfig", false)).toBe(
			"Font › X-axis title › Size"
		)
		expect(describePath(["fontOverrides", "legend:hue", "weight"], "labelsConfig", false)).toBe(
			"Font › Color legend › Weight"
		)
		expect(describePath(["hidden", "outlineHue"], "legendConfig", false)).toBe(
			"Legends shown › Outline color"
		)
		expect(describePath(["gridlines", "color"], "y", false)).toBe("Gridlines › Color")
		expect(describePath(["max"], "y", false)).toBe("Scale range max")
		expect(describePath(["max"], "opacity", true)).toBe("Opacity › Max")
		expect(describePath(["enabled"], "canvasSize", true)).toBe("Canvas size › Set canvas size")
	})

	it("prints the user's own keys as they are", () => {
		expect(describePath(["colors", "hueField"], "hue", true)).toBe("Colors › hueField")
		expect(describePath(["hueField"], "fieldTypeOverrides", true)).toBe("Variable types › hueField")
		expect(
			describePath(["gridPanelAxisOverrides", "rowA", "colB", "min"], "facet", false)
		).toBe("Axis range per panel › rowA › colB › Min")
		expect(describePath(["lineSegments", "1", "lineColor"], "annotationsConfig", false)).toBe(
			"Line segments › #2 › Line color"
		)
	})

	it("falls back to plain words, never the stored key", () => {
		expect(readableKey("thicknessField")).toBe("Thickness variable")
		expect(readableKey("regressionCiFill")).toBe("Regression confidence interval fill")
		expect(settingName("hideEmptyPanels", "facet", "facet")).toBe("Hide empty panels")
	})

	it("leaks no stored key or jargon for any setting in the catalog", () => {
		const rows = catalogRows()
		expect(rows.length).toBeGreaterThan(3000)
		const rough = rows.filter(({ label }) =>
			label
				.split(" › ")
				.filter((part) => part !== USER_KEY)
				.some(
					(part) =>
						/[a-z][A-Z]/.test(part) ||
						/[_:]/.test(part) ||
						/\b(hue|fields?|stroke)\b/i.test(part.replace("Fields shown", "")) ||
						!/^[A-Z#]/.test(part)
				)
		)
		expect(rough).toEqual([])
		// Every `*` of the catalog is a user key, kept verbatim.
		const lost = rows.filter(({ path, label }) => path.includes("*") && !label.includes(USER_KEY))
		expect(lost).toEqual([])
	})
})
