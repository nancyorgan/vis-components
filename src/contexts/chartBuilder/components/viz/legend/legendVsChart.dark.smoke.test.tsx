import { vi } from "vitest"

import { DARK } from "../../../../../testSupport/legendMatrix"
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

/** The legend against the chart on the system dark theme, Color on its own
 *  palette: its neutrals, ink and backgrounds differ from the light theme's
 *  everywhere. Its own ledger: `legendVsChart.dark.ledger.json`. */
legendVsChartSuite(DARK)
