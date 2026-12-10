import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CHARTS, compose, composeBase, init } from "../../../../../testSupport/legendMatrix"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { TestProvider } from "../../../../../testSupport/TestProvider"
import { ChannelOptionsPanel } from "./ChannelOptionsPanel"

vi.mock("react-use-measure", () => ({
	default: () => [
		() => undefined,
		{ width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0 },
		() => undefined,
	],
}))

afterEach(cleanup)

/** Angle on a category: one angle per level, as Size gives one size per
 *  level (Nancy, 2026-12-10). A number keeps Min and Max. */
describe("the Angle panel", () => {
	const mount = (field: string) => {
		const chart = CHARTS.find((c) => c.id === "scatter")!
		const { visual } = compose(composeBase(chart).visual!, { id: "a", enc: { angle: field } })
		installInMemoryLocalStorage()
		return render(
			<TestProvider initializeState={init(visual!)}>
				<ChannelOptionsPanel channel="angle" />
			</TestProvider>
		)
	}

	it("a category: one row per level, spread over the turn, each its own once set", () => {
		const { container } = mount("grp")
		expect(screen.getByText("Angle per category")).toBeTruthy()
		const input = (level: string) => screen.getByLabelText(level) as HTMLInputElement
		expect(["A", "B", "C"].map((l) => input(l).value)).toEqual(["-180", "-60", "60"])
		fireEvent.change(input("B"), { target: { value: "90" } })
		fireEvent.blur(input("B"))
		expect(input("B").value).toBe("90")
		expect(container.textContent?.toLowerCase()).toContain("reset")
	})

	it("a number: Min and Max", () => {
		mount("value")
		expect(screen.queryByText("Angle per category")).toBeNull()
		expect(screen.getByLabelText("Min")).toBeTruthy()
		expect(screen.getByLabelText("Max")).toBeTruthy()
	})
})
