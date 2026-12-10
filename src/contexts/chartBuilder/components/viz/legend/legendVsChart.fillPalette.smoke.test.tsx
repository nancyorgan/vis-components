import { vi } from "vitest"

import { FILL_PALETTE } from "../../../../../testSupport/legendMatrix"
import { legendVsChartSuite } from "../../../../../testSupport/legendVsChartSuite"

// happy-dom does no layout: every measurement answers 800 × 500 (see
// legendVsChart.smoke.test.tsx).
vi.mock("react-use-measure", () => ({
	default: () => [
		() => undefined,
		{ width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0 },
		() => undefined,
	],
}))

/** The legend against the chart on a theme with a fill palette of its own,
 *  Color on the theme's palette: the bodies that take the fill palette on
 *  Auto do, and the parts that follow them must say so. Its own ledger:
 *  `legendVsChart.fill-palette.ledger.json`. */
legendVsChartSuite(FILL_PALETTE)
