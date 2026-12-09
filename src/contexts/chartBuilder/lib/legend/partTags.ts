/** The tag every renderer puts on what it paints, so the chart can be asked
 *  what it DREW: `data-vc-part` names the part (or parts) of the chart a
 *  painted node is. The legend-against-chart test
 *  (`components/viz/legend/legendVsChart.smoke.test.tsx`) reads the tags to
 *  check a legend against the canvas; nothing in the app reads them.
 *
 *  The vocabulary is the menus' own (`PartId` in `partTargets`): a legend
 *  decodes exactly the parts a "Vary by" styles, so the two never need
 *  translating. Two parts beyond the menus' are painted and can carry a
 *  "Vary by": a scatter's `segment` marks (Length) and a data `label`.
 *
 *  Which SVG attribute carries a part's color follows from the part:
 *  `partPaint` says `fill` or `stroke`. One node often paints two parts (a
 *  bar is `markFill` on its fill and `markOutline` on its stroke), so a tag
 *  holds a space-separated list — query it with `[data-vc-part~="line"]`.
 *
 *  Pure: no React, no DOM types. */

import type { PartId } from "../partTargets"

/** A painted unit of the chart a "Vary by" can style. */
export type ModelPart = PartId | "segment" | "label"

export const PART_TAG = "data-vc-part"

export type PartTag = { "data-vc-part": string }

/** The attributes for a node that paints `parts`. Spread onto the node that
 *  carries the paint (`<rect {...partAttrs("markFill", "markOutline")} />`),
 *  or onto the group around a shared painter that takes no extra props. */
export const partAttrs = (...parts: ModelPart[]): PartTag => ({
	"data-vc-part": parts.join(" "),
})

/** The attribute a part's color is painted in. Bodies and point fills paint
 *  `fill`; outlines, lines and ticks paint `stroke`. A text label paints
 *  `fill`. */
export const partPaint = (part: ModelPart): "fill" | "stroke" => {
	switch (part) {
		case "markFill":
		case "body":
		case "pointFill":
		case "intervalFill":
		case "regressionBand":
		case "violinFill":
		case "densityFill":
		case "ribbon":
		case "label":
			return "fill"
		case "markOutline":
		case "line":
		case "pointOutline":
		case "stem":
		case "intervalLine":
		case "regressionLine":
		case "violinOutline":
		case "densityOutline":
		case "rug":
		case "segment":
			return "stroke"
	}
}

/** Every part, for a test that sweeps them. */
export const MODEL_PARTS: readonly ModelPart[] = [
	"markFill",
	"markOutline",
	"ribbon",
	"line",
	"body",
	"pointFill",
	"pointOutline",
	"stem",
	"intervalFill",
	"intervalLine",
	"regressionLine",
	"regressionBand",
	"violinFill",
	"violinOutline",
	"densityFill",
	"densityOutline",
	"rug",
	"segment",
	"label",
]
