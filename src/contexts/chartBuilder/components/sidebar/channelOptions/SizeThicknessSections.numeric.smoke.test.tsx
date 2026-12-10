import { cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CHARTS, compose, composeBase, init } from "../../../../../testSupport/legendMatrix"
import { TestProvider } from "../../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import type { Visual } from "../../../lib/types"
import { ChannelOptionsPanel } from "./ChannelOptionsPanel"

vi.mock("react-use-measure", () => ({
	default: () => [
		() => undefined,
		{ width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0 },
		() => undefined,
	],
}))

afterEach(cleanup)

/** A number on a point ring's thickness Vary by: the Size panel shows the
 *  widths its lowest and highest values draw at, not a row per value. */
describe("the Size panel: a number on a thickness Vary by", () => {
	it("shows Lowest value and Highest value widths", () => {
		const chart = CHARTS.find((c) => c.id === "scatter")!
		const { visual } = compose(composeBase(chart).visual!, {
			id: "num",
			post: ((v: Visual) => {
				const c = v.channelConfigs as unknown as Record<string, Record<string, unknown>>
				c.shape = { ...c.shape, outlineWidth: 1, outlineWidthField: "value_upper", outlineWidthRange: { min: 0.5, max: 4 } }
			}) as (v: Visual) => void,
		})
		installInMemoryLocalStorage()
		const { container } = render(
			<TestProvider initializeState={init(visual!)}>
				<ChannelOptionsPanel channel="area" />
			</TestProvider>
		)
		// Open every subsection.
		for (let i = 0; i < 5; i++)
			for (const b of container.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]')) fireEvent.click(b)
		const labels = [...container.querySelectorAll("label")].map((l) => l.textContent?.trim())
		expect(labels).toContain("Lowest value")
		expect(labels).toContain("Highest value")
		// No row per value.
		expect(container.textContent).not.toContain("No value_upper values")
	})
})

/** A line's thickness Vary by: a line is drawn one way, so it lists the
 *  variables, numbers too, that stay the same along each line. */
describe("the Size panel: a line's thickness Vary by", () => {
	const panel = (post?: (v: Visual) => void) => {
		const chart = CHARTS.find((c) => c.id === "line")!
		const { visual } = compose(composeBase(chart).visual!, { id: "t", post })
		installInMemoryLocalStorage()
		const { container } = render(
			<TestProvider initializeState={init(visual!)}>
				<ChannelOptionsPanel channel="area" />
			</TestProvider>
		)
		for (let i = 0; i < 5; i++)
			for (const b of container.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]')) fireEvent.click(b)
		return container
	}
	const varyByOptions = (container: HTMLElement) => {
		const selects = [...container.querySelectorAll("select")].filter((s) => [...s.options].some((o) => o.value === "grp_n" || o.value === "grp"))
		return [...selects[0]!.options].map((o) => o.value)
	}

	it("lists a number constant along each line, not one that changes along it", () => {
		const options = varyByOptions(panel())
		expect(options).toContain("grp_n")
		expect(options).toContain("grp")
		expect(options).not.toContain("value")
		expect(options).not.toContain("sex")
	})

	it("a number picked: Lowest value and Highest value widths", () => {
		const container = panel(((v: Visual) => {
			const c = v.channelConfigs as unknown as Record<string, Record<string, unknown>>
			c.connection = { ...c.connection, thickness: 2, thicknessField: "grp_n", thicknessByValue: {}, thicknessRange: { min: 1, max: 6 } }
		}) as (v: Visual) => void)
		const labels = [...container.querySelectorAll("label")].map((l) => l.textContent?.trim())
		expect(labels).toContain("Lowest value")
		expect(labels).toContain("Highest value")
	})
})
