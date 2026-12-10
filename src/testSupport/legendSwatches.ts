/** Reading the legend's swatches in a test. Every swatch node names the
 *  chart part it stands for (`LegendSwatch`): `data-vc-swatch-part` on a
 *  patch, line, glyph, tick or "Aa"; `data-vc-swatch-stroke-part` on a
 *  patch or glyph stroked by a part's outline. Nodes come in entry order. */

/** The legend's nodes drawing `part` (a glyph's are its `<g>` wrapper). */
export const swatchNodes = (c: ParentNode, part: string): Element[] =>
	[...c.querySelectorAll(`[data-vc-swatch-part="${part}"]`)].filter((el) => el.closest("[data-legend-root]") !== null)

/** The legend's nodes stroked by `part`'s outline (a glyph's: its path). */
export const swatchStrokes = (c: ParentNode, part: string): Element[] =>
	[...c.querySelectorAll(`[data-vc-swatch-stroke-part="${part}"]`)]
		.filter((el) => el.closest("[data-legend-root]") !== null)
		.map((el) =>
		el.tagName.toLowerCase() === "g" ? (el.querySelector("path, text, circle, rect") ?? el) : el
	)

/** An attribute of each node, in order. */
export const attrs = (nodes: readonly Element[], name: string): Array<string | null> =>
	nodes.map((n) => n.getAttribute(name))

/** The swatch `<svg>` beside a level's label. */
export const entrySwatch = (c: ParentNode, label: string): SVGSVGElement | null =>
	(c.querySelector(`[data-legend-label='${label}']`)?.parentElement?.querySelector("svg") as SVGSVGElement | null) ?? null

/** The legend (its section) whose entries include `entryKey`. */
export const legendSection = (c: ParentNode, entryKey: string): Element | null =>
	[...c.querySelectorAll("[data-legend-entries]")].find((el) =>
		(el.getAttribute("data-legend-entries") ?? "").split(" ").includes(entryKey)
	) ?? null
