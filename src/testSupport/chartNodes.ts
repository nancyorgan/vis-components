/** The chart's own nodes matching `selector`: those outside the legend.
 *  The legend draws its swatches in SVG too (`LegendSwatch`), so a test
 *  that counts the chart's rects or paths must leave the legend's out. */
export const chartNodes = <E extends Element = Element>(container: ParentNode, selector: string): E[] =>
	[...container.querySelectorAll<E>(selector)].filter((el) => el.closest("[data-legend-root]") === null)
