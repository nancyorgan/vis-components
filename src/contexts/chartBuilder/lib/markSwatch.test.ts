import { describe, expect, it } from "vitest"

import {
	markSwatchSize,
	reshapeMarkSwatch,
	withSwatchOutline,
	type MarkSwatchSpec,
} from "./markSwatch"

/** A mark legend's swatch: the mark as it looks, or reshaped to the form
 *  the user picked — the fill fills it, the stroke draws it. */

const glyphOf = (idx: number) => ({ kind: "symbol" as const, idx })
const LINE: MarkSwatchSpec = {
	size: 5,
	lines: [{ stroke: "#123456", opacity: 0.5, width: 6, dash: "4 2", cap: "round" }],
}
const BODY: MarkSwatchSpec = {
	size: 5,
	body: { fill: "#abcdef", fillOpacity: 0.8, stroke: "#123456", strokeWidth: 3 },
}

describe("reshapeMarkSwatch", () => {
	it("a line as a glyph: hollow, outlined in the line at its width, dash and opacity", () => {
		expect(reshapeMarkSwatch(LINE, 1, glyphOf)).toEqual({
			size: 5,
			glyph: {
				idx: 1,
				glyph: { kind: "symbol", idx: 1 },
				r: 5,
				fill: "none",
				fillOpacity: 0,
				stroke: "#123456",
				strokeWidth: 6,
				strokeOpacity: 0.5,
				dash: "4 2",
			},
		})
	})

	it("a line as a rectangle; a body as a line (its stroke), as text (its fill)", () => {
		expect(reshapeMarkSwatch(LINE, null, glyphOf).body).toMatchObject({ fill: "none", stroke: "#123456", strokeWidth: 6 })
		expect(reshapeMarkSwatch(BODY, "line", glyphOf).lines).toEqual([
			{ stroke: "#123456", opacity: 1, width: 3, dash: null, gap: null },
		])
		expect(reshapeMarkSwatch(BODY, "text", glyphOf)).toEqual({ size: 5, text: { color: "#abcdef", opacity: 0.8 } })
	})

	it("a fill with no stroke as a line draws the fill's color", () => {
		const fill: MarkSwatchSpec = { size: 5, body: { fill: "#abcdef", fillOpacity: 1 } }
		expect(reshapeMarkSwatch(fill, "line", glyphOf).lines?.[0]).toMatchObject({ stroke: "#abcdef" })
	})

	it("a line through a glyph stays across whatever shape is picked", () => {
		const through: MarkSwatchSpec = {
			size: 5,
			glyph: { idx: 0, glyph: glyphOf(0), r: 5, fill: "#ff0000", fillOpacity: 1 },
			lines: [{ stroke: "#00ff00", opacity: 1, width: 2, dash: null }],
		}
		const square = reshapeMarkSwatch(through, 1, glyphOf)
		expect(square.glyph).toMatchObject({ idx: 1, fill: "#ff0000" })
		expect(square.lines).toEqual(through.lines)
		expect(reshapeMarkSwatch(through, "line", glyphOf)).toEqual({ size: 5, lines: through.lines })
	})
})

describe("markSwatchSize", () => {
	it("is the historical 24 × 16 at size 5, scaled by the size", () => {
		expect(markSwatchSize({})).toEqual({ w: 24, h: 16 })
		expect(markSwatchSize({ size: 10 })).toEqual({ w: 48, h: 32 })
	})
	it("grows for a thick stroke — no cap — and keeps a line longer than it is thick", () => {
		const thick = markSwatchSize({ lines: [{ stroke: "#000", opacity: 1, width: 40, dash: null }] })
		expect(thick.h).toBeGreaterThanOrEqual(44)
		expect(thick.w).toBeGreaterThanOrEqual(60)
		expect(markSwatchSize({ body: { fill: "#000", fillOpacity: 1, stroke: "#000", strokeWidth: 20 } }).w).toBeGreaterThanOrEqual(42)
	})
})

describe("withSwatchOutline", () => {
	it("outlines a body or glyph that draws no stroke of its own; width 0 adds nothing", () => {
		const fill: MarkSwatchSpec = { body: { fill: "#abcdef", fillOpacity: 1 } }
		expect(withSwatchOutline(fill, { color: "#000", width: 2 }).body).toMatchObject({ stroke: "#000", strokeWidth: 2 })
		expect(withSwatchOutline(fill, { color: "#000", width: 0 })).toBe(fill)
		expect(withSwatchOutline(BODY, { color: "#000", width: 2 })).toBe(BODY)
		expect(withSwatchOutline(LINE, { color: "#000", width: 2 })).toBe(LINE)
	})
})
