import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CHARTS, compose, composeBase, init, ownHue } from "../../../../testSupport/legendMatrix"
import { TestProvider } from "../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { EncodingShelf } from "./EncodingShelf"

vi.mock("react-use-measure", () => ({
	default: () => [
		() => undefined,
		{ width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0 },
		() => undefined,
	],
}))

afterEach(cleanup)

/** A variable the chart can't show stays on the shelf, NOT IN EFFECT
 *  (Nancy, 2026-12-10): any variable can go on any channel, in any order,
 *  so the list isn't trimmed; the row says why instead. Today: Saturation
 *  or Brightness on a flow by a variable that names no node. */
describe("a shelf row not in effect", () => {
	const mount = (chartId: string, enc: Record<string, string>) => {
		const chart = CHARTS.find((c) => c.id === chartId)
		if (!chart) throw new Error(chartId)
		const { visual } = compose(composeBase(chart).visual!, { id: "shelf", enc, post: ownHue("grp") })
		installInMemoryLocalStorage()
		const { container } = render(
			<TestProvider initializeState={init(visual!)}>
				<EncodingShelf channel="saturation" />
			</TestProvider>
		)
		return {
			note: container.querySelector("[data-not-in-effect]")?.textContent ?? null,
			label: container.querySelector("label"),
			options: [...container.querySelectorAll("option")].map((o) => o.value),
		}
	}

	it("on a chord, Saturation by a variable that names no node says so, and keeps the pick", () => {
		const row = mount("chord", { hue: "grp", saturation: "sex" })
		expect(row.note).toBe("Not in effect on a chord: its nodes are named by grp and grp_to, not sex.")
		expect(row.label?.className).toContain("italic")
		// The list isn't trimmed: every variable is still offered.
		expect(row.options).toContain("sex")
	})

	it("on a sankey, a variable that names nodes is in effect", () => {
		expect(mount("sankey", { hue: "grp", saturation: "sex" }).note).toBeNull()
		expect(mount("sankey", { hue: "grp", saturation: "region" }).note).toBe(
			"Not in effect on a sankey: its nodes are named by grp and sex, not region."
		)
	})

	it("off a flow, nothing is marked", () => {
		expect(mount("scatter", { hue: "grp", saturation: "sex" }).note).toBeNull()
	})
})
