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
