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

/** The legend against the chart, as the REBUILT planner draws it (rebuild
 *  stage 4: `lib/legend/plan`, `swatchSpec`, behind the development switch).
 *  Its ledger (`legendVsChart.v2.ledger.json`) must stay empty: the rebuild
 *  is held to every rule the old legend's ledger lists as broken. */
legendVsChartSuite({ pipeline: "new", ledgerFile: "legendVsChart.v2.ledger.json" })
