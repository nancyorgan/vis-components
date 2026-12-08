import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import type { ChannelConfigs } from "../../lib/channelConfig"
import { SYSTEM_LIGHT_THEME } from "../../lib/systemThemes"
import type { SavedTheme } from "../../lib/types"
import { currentChannelConfigsAtom, currentThemeIdAtom, themesAtom } from "../../store/atoms"
import { chartBackgroundAtom } from "../../store/renderConfigs"

import { AestheticsPanel } from "./AestheticsPanel"

/** Aesthetics → Chart background: "Theme default" (nothing stored; the
 *  theme's color and opacity, followed live) or "Custom" (this chart's
 *  color + opacity). */

afterEach(cleanup)

const mount = (patch: Partial<ChannelConfigs> = {}, themePatch: Partial<SavedTheme> = {}) => {
	const theme: SavedTheme = { ...SYSTEM_LIGHT_THEME, ...themePatch }
	installInMemoryLocalStorage()
	let snap: TestStore | undefined
	const init = (s: TestStore) => {
		snap = s
		s.set(themesAtom, [theme])
		s.set(currentThemeIdAtom, theme.id)
		s.set(currentChannelConfigsAtom, { ...s.get(currentChannelConfigsAtom), ...patch })
	}
	const utils = render(
		<TestProvider initializeState={init}>
			<AestheticsPanel />
		</TestProvider>
	)
	fireEvent.click(utils.getByText("Chart background"))
	const group = utils.getByRole("group", { name: "Chart background" })
	const radio = (name: RegExp) => within(group).getByRole("radio", { name }) as HTMLInputElement
	const configs = () => snap!.get(currentChannelConfigsAtom)
	const drawn = () => snap!.get(chartBackgroundAtom)
	return { ...utils, group, radio, configs, drawn }
}

describe("AestheticsPanel — chart background", () => {
	it("offers exactly Theme default and Custom; an untouched chart is on Theme default", () => {
		const { group, radio, queryByRole } = mount()
		expect(within(group).getAllByRole("radio")).toHaveLength(2)
		expect(radio(/Theme default/).checked).toBe(true)
		expect(radio(/Theme default/).labels?.[0]?.textContent).toContain("(transparent)")
		expect(queryByRole("textbox", { name: "Opacity" })).toBeNull()
	})

	it("Theme default draws the theme's color and opacity, live", () => {
		const { drawn } = mount({}, { chartBackgroundColor: "#0a1e33", chartBackgroundOpacity: 0.5 })
		expect(drawn()).toEqual({ color: "#0a1e33", opacity: 0.5 })
	})

	it("Custom starts from the theme's look (opaque if it's transparent) and stores color + opacity", () => {
		const { radio, configs, getByRole } = mount()
		fireEvent.click(radio(/Custom/))
		expect(configs().background).toEqual({ color: "#ffffff", opacity: 1 })
		fireEvent.change(getByRole("textbox", { name: "Opacity" }), { target: { value: "0.3" } })
		expect(configs().background).toEqual({ color: "#ffffff", opacity: 0.3 })
	})

	it("Theme default drops the chart's pick", () => {
		const { radio, configs } = mount({ background: { color: "#ff0000", opacity: 1 } })
		expect(radio(/Custom/).checked).toBe(true)
		fireEvent.click(radio(/Theme default/))
		expect("background" in configs()).toBe(false)
	})
})
