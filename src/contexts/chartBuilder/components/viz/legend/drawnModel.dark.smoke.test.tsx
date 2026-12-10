import { vi } from "vitest"

import { drawnModelSuite } from "../../../../../testSupport/drawnModelSuite"
import { DARK } from "../../../../../testSupport/legendMatrix"

// happy-dom does no layout: every measurement answers 800 × 500.
vi.mock("react-use-measure", () => ({
	default: () => [
		() => undefined,
		{ width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0 },
		() => undefined,
	],
}))

/** The drawn model against the canvas on the system dark theme, Color on
 *  its own palette (`testSupport/drawnModelSuite`). */
drawnModelSuite(DARK)
