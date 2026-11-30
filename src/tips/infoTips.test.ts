import { describe, expect, it } from "vitest"

import { MARKER_SIZE, layoutMarkers, markerOffsetFor } from "./bubbleLayout"
import { markerOffsetsFile, parseMarkerOffsets } from "./markerArrange"
import { nextInfoTipsMode } from "./infoTips"
import { tipsForView, type TipView } from "./tipEngine"
import { TIP_MOMENTS, type TipMoment } from "./tips"

/** The header's Info tips toggle: a marker for every tip in the view. */

const view = (over: Partial<TipView> = {}): TipView => ({
	page: "library",
	pathname: "/",
	dialog: null,
	hasData: false,
	hasChart: false,
	...over,
})

describe("nextInfoTipsMode", () => {
	it("goes out from paced to all first, back to paced, then out to off", () => {
		expect(nextInfoTipsMode("paced", "off")).toBe("all")
		expect(nextInfoTipsMode("all", "all")).toBe("paced")
		expect(nextInfoTipsMode("paced", "all")).toBe("off")
		expect(nextInfoTipsMode("off", "off")).toBe("paced")
	})
})

describe("tipsForView", () => {
	it("lists the landing page's tips, ignoring pacing and milestones", () => {
		const anchors = tipsForView(TIP_MOMENTS, view()).map((t) => t.anchor)
		// Day-one tips and later-arrival ones (gated on "has made a chart")
		// alike.
		expect(anchors).toEqual(
			expect.arrayContaining(["new-visual", "new-folder", "library-card", "trash", "settings"])
		)
		expect(anchors).not.toContain("upload-data")
	})

	it("merges tips that share an anchor into one bubble, in catalog order", () => {
		const menu = tipsForView(TIP_MOMENTS, view()).find(
			(t) => t.anchor === "new-visual-menu"
		)
		expect(menu?.bodies).toHaveLength(2)
		expect(menu?.bodies[0]).toMatch(/saved template/)
		expect(menu?.bodies[1]).toMatch(/Import from JSON/)
		expect(menu?.placement).toBe("bottom")
	})

	it("judges `when` on the view as it stands", () => {
		const empty = tipsForView(TIP_MOMENTS, view({ page: "editor", pathname: "/editor/v1" }))
		expect(empty.map((t) => t.anchor)).toContain("upload-data")
		expect(empty.map((t) => t.anchor)).not.toContain("section-fields")

		const charted = tipsForView(
			TIP_MOMENTS,
			view({ page: "editor", pathname: "/editor/v1", hasData: true, hasChart: true })
		).map((t) => t.anchor)
		expect(charted).not.toContain("upload-data")
		expect(charted).toEqual(
			expect.arrayContaining(["section-fields", "encoding-options", "export", "undo"])
		)
	})

	it("shows a dialog's tips only while that dialog is open, and no page tips over it", () => {
		const editor = view({ page: "editor", pathname: "/editor/v1", hasData: true })
		expect(tipsForView(TIP_MOMENTS, editor).map((t) => t.anchor)).not.toContain("edit-grid")
		const inDialog = tipsForView(TIP_MOMENTS, { ...editor, dialog: "edit-data" })
		expect(inDialog.map((t) => t.anchor)).toEqual([
			"edit-grid",
			"edit-add-column",
			"edit-data-name",
		])
		expect(tipsForView(TIP_MOMENTS, { ...editor, dialog: "other" })).toEqual([])
	})

	it("honors a moment's sub-page path", () => {
		const fonts = tipsForView(
			TIP_MOMENTS,
			view({ page: "settings", pathname: "/settings/fonts" })
		).map((t) => t.anchor)
		expect(fonts).toContain("font-name")
		expect(fonts).not.toContain("theme-card")
	})

	it("drops a repeated body on the same anchor", () => {
		const catalog: TipMoment[] = [
			{ id: "a", page: "library", pace: "now", tips: [{ id: "1", anchor: "x", body: "Same" }] },
			{ id: "b", page: "library", pace: "later", tips: [{ id: "2", anchor: "x", body: "Same" }] },
		]
		expect(tipsForView(catalog, view())).toEqual([
			{ anchor: "x", placement: "bottom", bodies: ["Same"] },
		])
	})
})

describe("layoutMarkers", () => {
	const VW = 1400
	const VH = 900

	it("puts the marker on the anchor's top-right corner", () => {
		const [m] = layoutMarkers(
			[{ anchor: { top: 200, left: 400, width: 80, height: 30 }, minTop: 0 }],
			VW,
			VH
		)
		expect(m).toEqual({ top: 186, left: 470 })
	})

	it("keeps the marker inside the window and below the floor", () => {
		const [edge, floored] = layoutMarkers(
			[
				{ anchor: { top: 0, left: 1300, width: 100, height: 30 }, minTop: 0 },
				{ anchor: { top: 40, left: 0, width: 360, height: 300 }, minTop: 56 },
			],
			VW,
			VH
		)
		expect(edge).toEqual({ top: 2, left: VW - MARKER_SIZE - 2 })
		expect(floored?.top).toBe(56)
	})

	it("puts a hand-placed marker at its offset from the default spot", () => {
		const anchor = { top: 200, left: 400, width: 80, height: 30 }
		const [m, other] = layoutMarkers(
			[
				{ anchor, minTop: 0, offset: { dx: -30, dy: 12 } },
				// Same control, default spot: unaffected by the moved one.
				{ anchor, minTop: 0 },
			],
			VW,
			VH
		)
		expect(m).toEqual({ top: 198, left: 440 })
		expect(other).toEqual({ top: 186, left: 470 })
	})

	it("measures a hand placement from the side of the control it's nearer", () => {
		const anchor = { top: 200, left: 100, width: 900, height: 30 }
		// Near the left end: measured from the left corner, so it holds
		// when the control gets wider.
		const nearLeft = markerOffsetFor(anchor, { top: 205, left: 150 })
		expect(nearLeft).toEqual({ dx: 60, dy: 19, from: "left" })
		const wider = { ...anchor, width: 1400 }
		expect(layoutMarkers([{ anchor: wider, minTop: 0, offset: nearLeft }], 2000, VH)).toEqual([
			{ top: 205, left: 150 },
		])
		// Near the right end: from the right corner, as the default is.
		const nearRight = markerOffsetFor(anchor, { top: 186, left: 980 })
		expect(nearRight).toEqual({ dx: -10, dy: 0 })
		expect(layoutMarkers([{ anchor, minTop: 0, offset: nearRight }], VW, VH)).toEqual([
			{ top: 186, left: 980 },
		])
	})

	it("moves to another corner when a marker is already there", () => {
		// A panel and the control in its top-right corner.
		const [panel, control] = layoutMarkers(
			[
				{ anchor: { top: 100, left: 0, width: 360, height: 200 }, minTop: 0 },
				{ anchor: { top: 104, left: 300, width: 56, height: 24 }, minTop: 0 },
			],
			VW,
			VH
		)
		expect(panel).toEqual({ top: 86, left: 350 })
		expect(control).toEqual({ top: 90, left: 290 })
	})
})

describe("marker placements file", () => {
	it("merges the draft over the shipped placements, sorted, zeros dropped", () => {
		expect(
			markerOffsetsFile(
				{ save: { dx: 1, dy: 2 }, publish: { dx: 3, dy: 4 } },
				{ publish: { dx: 0, dy: 0 }, "data-section": { dx: -5, dy: 9, from: "left" } }
			)
		).toBe(
			'{\n\t"data-section": { "dx": -5, "dy": 9, "from": "left" },\n\t"save": { "dx": 1, "dy": 2 }\n}\n'
		)
		expect(markerOffsetsFile({}, {})).toBe("{}\n")
	})

	it("reads back what it writes, and ignores malformed entries", () => {
		const placed = { a: { dx: 4, dy: -7 }, b: { dx: 0, dy: 0, from: "left" as const } }
		expect(parseMarkerOffsets(markerOffsetsFile({}, placed))).toEqual(placed)
		expect(parseMarkerOffsets('{"a":{"dx":"4"},"b":3,"c":{"dx":1.4,"dy":2}}')).toEqual({
			c: { dx: 1, dy: 2 },
		})
		expect(parseMarkerOffsets("not json")).toEqual({})
	})
})
