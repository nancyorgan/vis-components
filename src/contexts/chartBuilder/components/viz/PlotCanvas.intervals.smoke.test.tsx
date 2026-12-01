import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TestProvider } from "../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { DEFAULT_AXIS_CONFIG, type ChannelConfigs } from "../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../../lib/labelsConfig"
import { emptyEncodings, type Encodings } from "../../lib/types"

import { ChartCanvas } from "./ChartCanvas"

/** The interval channel through the whole canvas (PlotCanvas → the panel
 *  render inputs → ScatterPlot): a measure axis with no field of its own
 *  (`x + interval`) is a real quantitative axis — its Scale range applies
 *  and it gets a default title — and an interval Box following Color adds
 *  no legend of its own. */

const DATASET_ID = "ds-interval-canvas"

const OHLC_ROWS = [
	{ date: "Mar 2", open: "42", high: "44", low: "41", close: "43", direction: "up" },
	{ date: "Mar 3", open: "43", high: "44", low: "41", close: "42", direction: "down" },
	{ date: "Mar 4", open: "42", high: "45", low: "41.5", close: "44", direction: "up" },
]

const seed = (opts: {
	encodings: Partial<Record<keyof Encodings, string>>
	configs?: ChannelConfigs
}) => {
	const store = installInMemoryLocalStorage()
	const ds = buildDataset({
		id: DATASET_ID,
		name: "ohlc",
		fields: [
			{ name: "date", inferredType: "categorical" },
			{ name: "open", inferredType: "quantitative" },
			{ name: "high", inferredType: "quantitative" },
			{ name: "low", inferredType: "quantitative" },
			{ name: "close", inferredType: "quantitative" },
			{ name: "direction", inferredType: "categorical" },
		],
		rows: OHLC_ROWS,
	})
	const encodings = emptyEncodings()
	for (const [ch, field] of Object.entries(opts.encodings))
		encodings[ch as keyof Encodings] = { field: field ?? null }
	/* eslint-disable @vc/use-wrapped-json-functions */
	store.set("vis-components:datasets", JSON.stringify({ [DATASET_ID]: ds }))
	store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
	store.set("vis-components:previewVersionId", JSON.stringify(null))
	store.set("vis-components:currentEncodings", JSON.stringify(encodings))
	store.set(
		"vis-components:currentChannelConfigs",
		JSON.stringify({
			interval: {
				pairs: [
					{ from: "open", to: "close" },
					{ from: "low", to: "high" },
				],
				drawAs: "box",
			},
			...opts.configs,
		})
	)
	store.set(
		"vis-components:currentLabels",
		JSON.stringify({ _v: 1, data: { ...DEFAULT_LABELS_CONFIG, hiddenTitles: undefined } })
	)
	/* eslint-enable @vc/use-wrapped-json-functions */
}

const mount = () =>
	render(
		<TestProvider>
			<div style={{ width: 800, height: 600 }}>
				<ChartCanvas />
			</div>
		</TestProvider>
	)

/** The numeric tick labels in the panel — the y axis's (the categorical x
 *  labels are dates). happy-dom never measures, so the plot is small and
 *  the axis draws only a tick or two. */
const yTicks = (c: HTMLElement): string[] =>
	[...c.querySelectorAll("[data-panel] text")]
		.map((t) => t.textContent ?? "")
		.filter((t) => t !== "" && Number.isFinite(Number(t)))

afterEach(cleanup)

describe("PlotCanvas — an interval's measure axis with no field", () => {
	it("draws a quantitative y axis over the intervals, titled by their variables", () => {
		seed({ encodings: { x: "date" } })
		const { container } = mount()
		expect(container.querySelectorAll('[data-interval-mark="box"]')).toHaveLength(3)
		// Ticks inside the intervals' reach (41..45), none pinned to 0.
		const ticks = yTicks(container).map(Number)
		expect(ticks.length).toBeGreaterThan(0)
		for (const t of ticks) {
			expect(t).toBeGreaterThanOrEqual(40)
			expect(t).toBeLessThanOrEqual(46)
		}
		const texts = [...container.querySelectorAll("text")].map((t) => t.textContent)
		expect(texts).toContain("open, close, low, high")
	})

	it("honors that axis's pinned min", () => {
		seed({
			encodings: { x: "date" },
			configs: { y: { ...DEFAULT_AXIS_CONFIG, min: 0 } },
		})
		const { container } = mount()
		expect(yTicks(container)).toContain("0")
	})

	it("an interval Box following Color adds no legend section of its own", () => {
		seed({ encodings: { x: "date", hue: "direction" } })
		const { container } = mount()
		// The Color legend lists each direction once — a second, violin-slot
		// section would list them again.
		const labels = [...container.querySelectorAll("span")]
			.map((s) => s.textContent?.trim())
			.filter((t) => t === "up" || t === "down")
		expect(labels.sort()).toEqual(["down", "up"])
	})
})
