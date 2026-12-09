import { describe, expect, it } from "vitest"

import { EMPTY_CHANNEL_CONFIGS } from "./channelConfig"
import { DEFAULT_LEGEND_CONFIG, type LegendConfig } from "./labelsConfig"
import { swatchColorPatch, swatchOutlineWidthPatch, swatchShapePatch } from "./legendEdits"
import type { CombinedSection, PartSection, SectionInfo, SingleSection } from "./legendSections"
import { DEFAULT_SHAPE_SWATCH_FILL, resolveSectionSwatch, type SwatchDrawContext } from "./legendSwatch"
import { LIGHT_THEME_BASE } from "./systemThemes"
import { emptyEncodings } from "./types"

const theme = { ...LIGHT_THEME_BASE, legendSwatchOutlineWidth: 0 }
const ctx = (cfg: Partial<LegendConfig> = {}, more: Partial<SwatchDrawContext> = {}): SwatchDrawContext => ({
	cfg: { ...DEFAULT_LEGEND_CONFIG, ...cfg },
	theme,
	configs: EMPTY_CHANNEL_CONFIGS,
	encodings: emptyEncodings(),
	glyphMarks: true,
	connection: false,
	areaEdge: false,
	polygonPatternFill: false,
	segments: false,
	chartMark: { kind: "other", points: false },
	pointsOnLine: false,
	...more,
})
const values = ["A", "B"]
const combined = (channels: CombinedSection["channels"]): CombinedSection => ({
	kind: "combined",
	channels,
	field: "cat",
	type: "categorical",
	values,
})
const single = (channel: SingleSection["channel"], type: SingleSection["type"] = "categorical"): SingleSection => ({
	kind: "single",
	channel,
	field: "cat",
	type,
	values: type === "quantitative" ? [1, 9] : values,
})

describe("resolveSectionSwatch", () => {
	it("a Color legend: its fill is encoded, the rest free; its outline color waits for a thickness", () => {
		const sw = resolveSectionSwatch(combined(["hue"]), ctx())
		expect([sw.shape.offered, sw.size.offered, sw.color.offered]).toEqual([true, true, false])
		expect(sw.outlineWidth).toMatchObject({ offered: true, value: 0 })
		expect(sw.outlineColor.offered).toBe(false)
		expect(sw.draw.swatchOutline).toBeNull()
		const outlined = resolveSectionSwatch(combined(["hue"]), ctx({ swatchOutlineWidths: { hue: 2 } }))
		expect(outlined.outlineColor.offered).toBe(true)
		expect(outlined.draw.swatchOutline?.width).toBe(2)
	})

	it("a line form carries no outline: no rows, nothing drawn", () => {
		const sw = resolveSectionSwatch(
			combined(["hue"]),
			ctx({ swatchShapes: { hue: "line" }, swatchOutlineWidths: { hue: 3 } })
		)
		expect(sw.shape.value).toBe("line")
		expect(sw.outlineWidth.offered).toBe(false)
		expect(sw.outlineColor.offered).toBe(false)
		expect(sw.draw.swatchOutline).toBeNull()
	})

	it("legacy fields are the fallback of an absent entry; null is the default past them", () => {
		const shape = single("shape")
		const legacy = { shapeLegendFillColor: "#123456", shapeLegendStrokeWidth: 2.5 }
		const sw = resolveSectionSwatch(shape, ctx(legacy))
		expect(sw.color).toMatchObject({ value: "#123456", stored: true, legacy: true })
		expect(sw.draw.legendFillColor).toBe("#123456")
		expect(sw.draw.legendStrokeWidth).toBe(2.5)
		const reset = resolveSectionSwatch(shape, ctx({ ...legacy, swatchColors: { shape: null } }))
		expect(reset.color).toMatchObject({ value: DEFAULT_SHAPE_SWATCH_FILL, stored: false, legacy: true })
		// The Size legend: the old shared aux fields.
		const size = resolveSectionSwatch(
			single("area", "quantitative"),
			ctx({ auxLegendSwatchColor: "#ff0000", auxLegendSwatchShape: 3, auxLegendSwatchStrokeWidth: 2 })
		)
		expect(size.color.value).toBe("#ff0000")
		expect(size.shape.value).toBe(3)
		expect(size.draw.swatchOutline?.width).toBe(2)
		expect(size.size.offered).toBe(false)
	})

	it("each legend has its own swatch color", () => {
		const cfg = { swatchColors: { area: "#00ff00" } }
		expect(resolveSectionSwatch(single("area", "quantitative"), ctx(cfg)).draw.auxSwatchColor).toBe("#00ff00")
		expect(resolveSectionSwatch(single("length", "quantitative"), ctx(cfg)).draw.auxSwatchColor).toBe(
			theme.legendSwatchColor
		)
	})

	it("an area chart's points section: Shape and Size styling its points are encoded, a stored form ignored", () => {
		const points: PartSection = {
			kind: "part",
			legendKey: "color:areaPointFill",
			legendKeys: ["color:areaPointFill"],
			field: "cat",
			type: "categorical",
			values,
			highlightField: "cat",
			members: [],
			pointShapes: true,
			pointSizes: true,
		}
		const sw = resolveSectionSwatch(points, ctx({ swatchShapes: { "color:areaPointFill": "rect" } }))
		expect(sw.members).toEqual(expect.arrayContaining(["shape", "area"]))
		expect([sw.shape.offered, sw.size.offered]).toEqual([false, false])
		expect(sw.draw.markSwatch?.form).toBe(sw.draw.markSwatch?.natural)
	})

	it("a gradient bar draws no swatches", () => {
		const bar: SectionInfo = { ...combined(["hue"]), type: "quantitative", values: [1, 9] }
		expect(resolveSectionSwatch(bar, ctx()).discrete).toBe(false)
		expect(resolveSectionSwatch(bar, ctx({ gradientLegendStyle: "swatches" })).discrete).toBe(true)
	})
})

describe("swatch patches", () => {
	it("store sparse against the section's default, and null past a legacy field", () => {
		expect(swatchColorPatch({}, "area", "#4f8eda", "#4f8eda").swatchColors).toEqual({})
		expect(swatchColorPatch({ auxLegendSwatchColor: "#f00" }, "area", null).swatchColors).toEqual({ area: null })
		expect(swatchColorPatch({}, "area", "#abcdef").swatchColors).toEqual({ area: "#abcdef" })
		expect(swatchOutlineWidthPatch({ swatchOutlineWidth: 2 }, "hue", 0, theme).swatchOutlineWidths).toEqual({
			hue: null,
		})
		expect(swatchShapePatch({ auxLegendSwatchShape: 3 }, "area", 0, theme, 0).swatchShapes).toEqual({ area: null })
	})
})
