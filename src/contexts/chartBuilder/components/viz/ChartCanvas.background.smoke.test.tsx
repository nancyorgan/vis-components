import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TestProvider } from "../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { buildDataset as buildDatasetFixture } from "../../../../testSupport/fixtures"
import type { ChannelConfigs } from "../../lib/channelConfig"
import { SYSTEM_LIGHT_THEME } from "../../lib/systemThemes"
import { emptyEncodings, type Dataset, type SavedTheme } from "../../lib/types"
import { currentThemeIdAtom, themesAtom } from "../../store/atoms"

import { ChartCanvas } from "./ChartCanvas"

/** The chart background paints ONCE, on the outermost chart element: the
 *  legend layout and the frame, the body and the plot under it would
 *  otherwise each paint it, and a translucent background stacked on itself
 *  darkens. On "Theme default" it is the theme's, live. */

const DATASET_ID = "ds-chart-background"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "bars",
		filename: "bars.csv",
		fields: [
			{ name: "category", inferredType: "categorical" },
			{ name: "value", inferredType: "quantitative" },
		],
		rows: [
			{ category: "A", value: "10" },
			{ category: "B", value: "4" },
		],
	})

afterEach(cleanup)

const mount = (configs: Partial<ChannelConfigs>, themePatch: Partial<SavedTheme> = {}) => {
	const theme: SavedTheme = { ...SYSTEM_LIGHT_THEME, ...themePatch }
	const store = installInMemoryLocalStorage()
	/* eslint-disable @vc/use-wrapped-json-functions */
	store.set("vis-components:datasets", JSON.stringify({ [DATASET_ID]: buildDataset() }))
	store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
	store.set("vis-components:previewVersionId", JSON.stringify(null))
	store.set(
		"vis-components:currentEncodings",
		JSON.stringify({ ...emptyEncodings(), x: { field: "category" }, length: { field: "value" } })
	)
	store.set("vis-components:currentChannelConfigs", JSON.stringify(configs))
	/* eslint-enable @vc/use-wrapped-json-functions */
	const { container } = render(
		<TestProvider
			initializeState={(s) => {
				s.set(themesAtom, [theme])
				s.set(currentThemeIdAtom, theme.id)
			}}
		>
			<div style={{ width: 800, height: 600 }}>
				<ChartCanvas />
			</div>
		</TestProvider>
	)
	return [...container.querySelectorAll<HTMLElement>("[style]")]
		.map((el) => el.style.backgroundColor)
		.filter((c) => c !== "")
}

describe("ChartCanvas — chart background", () => {
	it("a translucent Custom paints once", () => {
		expect(mount({ background: { color: "#000000", opacity: 0.4 } })).toEqual([
			"rgba(0, 0, 0, 0.4)",
		])
	})

	it("once inside a fixed canvas too (the frame paints it)", () => {
		const painted = mount({
			background: { color: "#000000", opacity: 0.4 },
			canvasSize: { enabled: true, width: 600, height: 400 },
		})
		expect(painted).toEqual(["rgba(0, 0, 0, 0.4)"])
	})

	it("Theme default paints the theme's; a transparent theme paints nothing", () => {
		expect(mount({}, { chartBackgroundColor: "#0a1e33", chartBackgroundOpacity: 1 })).toEqual([
			"#0a1e33",
		])
		expect(mount({})).toEqual([])
	})
})
