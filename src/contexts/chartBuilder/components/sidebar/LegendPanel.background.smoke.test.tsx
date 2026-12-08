import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { buildDataset as buildDatasetFixture } from "../../../../testSupport/fixtures"
import { afterEach, describe, expect, it } from "vitest"
import { DEFAULT_LEGEND_CONFIG, type LegendConfig } from "../../lib/labelsConfig"
import { SYSTEM_LIGHT_THEME } from "../../lib/systemThemes"
import { emptyEncodings, type Dataset, type SavedTheme } from "../../lib/types"
import { currentLegendConfigAtom, currentThemeIdAtom, themesAtom } from "../../store/atoms"

import { LegendPanel } from "./LegendPanel"

/** Box → Background: "Theme default" (nothing stored; the theme's color and
 *  opacity, followed live) or "Custom" (this chart's color + opacity). */

const DATASET_ID = "ds-legendpanel-background"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "tiers",
		filename: "tiers.csv",
		fields: [{ name: "Tier", inferredType: "categorical" }],
		rows: [{ Tier: "A" }, { Tier: "B" }],
	})

afterEach(cleanup)

const mount = (legend: Partial<LegendConfig> = {}, themePatch: Partial<SavedTheme> = {}) => {
	const theme: SavedTheme = { ...SYSTEM_LIGHT_THEME, ...themePatch }
	const store = installInMemoryLocalStorage()
	const encodings = { ...emptyEncodings(), hue: { field: "Tier" } }
	const legendCfg: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...legend }
	/* eslint-disable @vc/use-wrapped-json-functions */
	store.set("vis-components:datasets", JSON.stringify({ [DATASET_ID]: buildDataset() }))
	store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
	store.set("vis-components:previewVersionId", JSON.stringify(null))
	store.set("vis-components:currentEncodings", JSON.stringify(encodings))
	store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
	/* eslint-enable @vc/use-wrapped-json-functions */
	let snap: TestStore | null = null
	const init = (s: TestStore) => {
		snap = s
		s.set(themesAtom, [theme])
		s.set(currentThemeIdAtom, theme.id)
		s.set(currentLegendConfigAtom, legendCfg)
	}
	const utils = render(
		<TestProvider initializeState={init}>
			<LegendPanel />
		</TestProvider>
	)
	// Subsections start collapsed — open "Box".
	fireEvent.click(within(utils.container).getByText("Box"))
	const bg = utils.getByRole("group", { name: "Background" })
	const radio = (name: RegExp) => within(bg).getByRole("radio", { name }) as HTMLInputElement
	const cfg = () => (snap as TestStore | null)?.get(currentLegendConfigAtom)
	return { ...utils, radio, cfg }
}

describe("LegendPanel — Box background", () => {
	it("offers exactly Theme default and Custom; an untouched chart is on Theme default", () => {
		const { radio, queryByLabelText, getByRole } = mount()
		const bg = getByRole("group", { name: "Background" })
		expect(within(bg).getAllByRole("radio")).toHaveLength(2)
		expect(radio(/Theme default/).checked).toBe(true)
		expect(radio(/Custom/).checked).toBe(false)
		// Custom's color and opacity show only while Custom is picked.
		expect(queryByLabelText("Opacity")).toBeNull()
	})

	it("a transparent theme says so beside Theme default", () => {
		const { radio } = mount({}, { legendBackgroundColor: null })
		expect(radio(/Theme default/).labels?.[0]?.textContent).toContain("(transparent)")
	})

	it("Custom starts from the theme's look and stores color + opacity", () => {
		const { radio, cfg, getByLabelText } = mount(
			{},
			{ legendBackgroundColor: "#fafafa", legendBackgroundOpacity: 0.6 }
		)
		fireEvent.click(radio(/Custom/))
		expect(cfg()?.background).toEqual({ color: "#fafafa", opacity: 0.6 })
		const opacity = getByLabelText("Opacity") as HTMLInputElement
		fireEvent.change(opacity, { target: { value: "0.25" } })
		expect(cfg()?.background).toEqual({ color: "#fafafa", opacity: 0.25 })
	})

	it("Custom on a transparent theme starts opaque, so the pick shows", () => {
		const { radio, cfg } = mount({}, { legendBackgroundColor: null })
		fireEvent.click(radio(/Custom/))
		expect(cfg()?.background).toEqual({ color: "#ffffff", opacity: 1 })
	})

	it("Theme default drops the chart's pick", () => {
		const { radio, cfg } = mount({ background: { color: "#ff0000", opacity: 1 } })
		expect(radio(/Custom/).checked).toBe(true)
		fireEvent.click(radio(/Theme default/))
		expect(cfg()?.background).toBeUndefined()
	})
})
