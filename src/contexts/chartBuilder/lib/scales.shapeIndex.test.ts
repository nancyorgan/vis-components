import { describe, expect, it } from "vitest"

import { DEFAULT_SHAPE_CONFIG, type ShapeConfig } from "./channelConfig"
import { CUSTOM_GLYPH_BASE, resolveGlyph } from "./customGlyphs"
import {
	SHAPE_PALETTE,
	defaultShapeIndex,
	makeShapeIndexer,
	shapeIndexForLevel,
} from "./scales"
import type { FieldType } from "./types"

// The report's chart: `year` (2019 … 2031, thirteen levels) on Shape, with
// 2027 and 2028 picked by hand. Two custom glyphs exist; 2028's pick is the
// second one, so a custom glyph is both present and picked.
const YEARS = Array.from({ length: 13 }, (_, i) => 2019 + i)
const STAR = { kind: "text" as const, text: "★" }
const FIRE = { kind: "text" as const, text: "🔥" }
const shapeCfg: ShapeConfig = {
	...DEFAULT_SHAPE_CONFIG,
	overrides: { "2027": 2, "2028": CUSTOM_GLYPH_BASE + 1 },
	customGlyphs: [STAR, FIRE],
}

describe("defaultShapeIndex", () => {
	it("takes the built-in symbols in turn and cycles past the last", () => {
		expect(SHAPE_PALETTE).toHaveLength(6)
		expect(YEARS.map((_, i) => defaultShapeIndex(i))).toEqual([
			0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5, 0,
		])
	})

	it("never lands in the gap between the built-ins and the custom glyphs", () => {
		for (let i = 0; i < 40; i++) {
			const idx = defaultShapeIndex(i)
			expect(idx).toBeGreaterThanOrEqual(0)
			expect(idx).toBeLessThan(SHAPE_PALETTE.length)
		}
	})
})

describe("shapeIndexForLevel", () => {
	it("returns the user's pick, built-in or custom, else the cycled default", () => {
		expect(shapeIndexForLevel("2027", 8, shapeCfg.overrides)).toBe(2)
		expect(shapeIndexForLevel("2028", 9, shapeCfg.overrides)).toBe(
			CUSTOM_GLYPH_BASE + 1
		)
		expect(shapeIndexForLevel("2030", 11, shapeCfg.overrides)).toBe(5)
		expect(shapeIndexForLevel("2030", 11, undefined)).toBe(5)
	})
})

describe("makeShapeIndexer draws what the Shape panel shows", () => {
	// What the panel shows selected for each level: the shared rule over the
	// levels' discovery order.
	const panelIdx = (values: readonly string[]) =>
		values.map((v, i) => shapeIndexForLevel(v, i, shapeCfg.overrides))

	const cases: Array<{ label: string; cells: unknown[]; type: FieldType }> = [
		{ label: "numeric cells, quantitative", cells: YEARS, type: "quantitative" },
		{ label: "numeric cells, ordinal", cells: YEARS, type: "ordinal" },
		{ label: "text cells, ordinal", cells: YEARS.map(String), type: "ordinal" },
		{ label: "text cells, categorical", cells: YEARS.map(String), type: "categorical" },
	]

	for (const { label, cells, type } of cases) {
		it(`${label}: every one of 13 levels`, () => {
			// Repeated rows (as with several points per level) keep discovery order.
			const indexer = makeShapeIndexer([...cells, ...cells], type, shapeCfg)
			const levels = YEARS.map(String)
			const drawn = cells.map((c) => indexer(c))
			expect(drawn).toEqual(panelIdx(levels))
			expect(drawn).toEqual([
				0, 1, 2, 3, 4, 5, 0, 1, 2, CUSTOM_GLYPH_BASE + 1, 4, 5, 0,
			])
		})
	}

	it("resolves each level to the glyph the picker highlights (custom glyphs present)", () => {
		const indexer = makeShapeIndexer(YEARS, "quantitative", shapeCfg)
		const glyphs = YEARS.map((y) => resolveGlyph(indexer(y), shapeCfg.customGlyphs))
		YEARS.forEach((y, i) => {
			if (y === 2028) {
				expect(glyphs[i]).toEqual(FIRE)
				return
			}
			// 2030 used to fall into the gap past the built-ins and draw a circle
			// while the picker showed a star.
			expect(glyphs[i]).toEqual({
				kind: "symbol",
				idx: y === 2027 ? 2 : i % SHAPE_PALETTE.length,
			})
		})
		expect(glyphs[11]).toEqual({ kind: "symbol", idx: 5 })
	})

	it("blank cells and unpicked values outside the domain draw the circle", () => {
		const indexer = makeShapeIndexer(YEARS, "quantitative", shapeCfg)
		expect(indexer(null)).toBe(0)
		expect(indexer(1999)).toBe(0)
	})
})
