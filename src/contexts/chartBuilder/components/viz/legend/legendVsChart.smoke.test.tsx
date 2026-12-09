import { vi } from "vitest"

import { legendVsChartSuite } from "../../../../../testSupport/legendVsChartSuite"

// happy-dom does no layout, so every measured box is 0 × 0 and the chart
// falls back to a box too small for some layouts (a chord draws nothing).
// Every measurement here answers 800 × 500.
vi.mock("react-use-measure", () => ({
	default: () => [
		() => undefined,
		{ width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0 },
		() => undefined,
	],
}))

/** The legend against the chart, as the legend draws today (the old
 *  planner), with its ledger of known failures. The checks are in
 *  `testSupport/legendVsChartSuite`; `legendVsChart.v2` runs them on the
 *  rebuilt planner. */
legendVsChartSuite({ pipeline: "old", ledgerFile: "legendVsChart.ledger.json" })
