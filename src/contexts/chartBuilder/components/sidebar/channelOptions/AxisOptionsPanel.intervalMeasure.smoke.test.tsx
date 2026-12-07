import { act, cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { buildDataset as buildDatasetFixture } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { TestProvider } from "../../../../../testSupport/TestProvider"
import type { ChannelConfigs } from "../../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../../../lib/labelsConfig"
import { emptyEncodings, type Dataset, type Encodings } from "../../../lib/types"

import { AxisOptionsPanel } from "./AxisOptionsPanel"

/** `x + interval`: the y axis has no variable, but the intervals run along
 *  it and give it its values. Its panel is a quantitative axis's — Count,
 *  Min / Max, Custom breaks, Label format — without the options that need
 *  a variable of its own (distribution, regression). */

const DATASET_ID = "ds-interval-measure-axis"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "rates",
		filename: "rates.csv",
		fields: [
			{ name: "payer", inferredType: "categorical" },
			{ name: "size", inferredType: "quantitative" },
			{ name: "rate_low", inferredType: "quantitative" },
			{ name: "rate_high", inferredType: "quantitative" },
			{ name: "temp_low", inferredType: "quantitative" },
			{ name: "temp_high", inferredType: "quantitative" },
		],
		rows: Array.from({ length: 4 }, (_, i) => ({
			payer: `P${i}`,
			size: String(i),
			rate_low: String(10 + i),
			rate_high: String(20 + i),
			temp_low: String(i - 3), // -3..0 — reaches below zero
			temp_high: String(10 + i),
		})),
	})

const seed = (encodings: Partial<Encodings>, configs: ChannelConfigs = {}) => {
	installInMemoryLocalStorage()
	/* eslint-disable no-restricted-globals, @vc/no-storage-outside-try, @vc/use-wrapped-json-functions */
	const set = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v))
	set("vis-components:datasets", { [DATASET_ID]: buildDataset() })
	set("vis-components:currentDatasetId", DATASET_ID)
	set("vis-components:previewVersionId", null)
	set("vis-components:currentEncodings", { ...emptyEncodings(), ...encodings })
	set("vis-components:currentChannelConfigs", configs)
	set("vis-components:currentLabels", { _v: 1, data: DEFAULT_LABELS_CONFIG })
	/* eslint-enable no-restricted-globals, @vc/no-storage-outside-try, @vc/use-wrapped-json-functions */
}

const mount = async (channel: "x" | "y") => {
	const { container } = render(
		<TestProvider>
			<AxisOptionsPanel channel={channel} />
		</TestProvider>
	)
	await act(async () => {
		await new Promise((r) => setTimeout(r, 50))
	})
	return within(container)
}

const RANGE: ChannelConfigs = {
	interval: { pairs: [{ from: "rate_low", to: "rate_high" }] },
}

afterEach(cleanup)

describe("AxisOptionsPanel — an interval measure axis with no variable", () => {
	it("is a quantitative axis: Count, Min / Max and Custom breaks", async () => {
		seed({ x: { field: "payer" } }, RANGE)
		const q = await mount("y")
		fireEvent.click(q.getByText("Ticks"))
		expect(q.queryByText("Count")).not.toBeNull()
		expect(q.queryByText("Tick every")).toBeNull()
		fireEvent.click(q.getByText("Scale"))
		expect(q.queryByText("Min")).not.toBeNull()
		expect(q.queryByText("Max")).not.toBeNull()
		expect(q.queryByText("Custom breaks")).not.toBeNull()
		// No variable of its own to summarize or fit.
		expect(q.queryByText("Distribution")).toBeNull()
		expect(q.queryByText("Regression")).toBeNull()
	})

	it("horizontal (y + interval): the x axis, with no regression even over a quantitative y", async () => {
		seed({ y: { field: "size" } }, RANGE)
		const q = await mount("x")
		expect(q.queryByText("Scale")).not.toBeNull()
		expect(q.queryByText("Regression")).toBeNull()
		expect(q.queryByText("Distribution")).toBeNull()
	})

	it("the intervals' Width doesn't dot the measure axis's Distribution (the Interval row dots it)", async () => {
		const dotted = (q: Awaited<ReturnType<typeof mount>>) =>
			q.getByText("Distribution").querySelector('[data-tip="customized-dot"]') !== null
		const overlay = (more: Record<string, unknown>) => ({
			distributionOverlay: { boxWidthScale: 2, ...more },
		})
		// Bars on a measure axis with a variable: its Distribution shows,
		// with no Box width of its own while the axis draws no box.
		seed(
			{ x: { field: "payer" }, y: { field: "size" } },
			{ ...RANGE, y: overlay({}) as unknown as ChannelConfigs["y"] }
		)
		expect(dotted(await mount("y"))).toBe(false)
		cleanup()
		// With the axis's own box on, its Box width shows and dots as before.
		seed(
			{ x: { field: "payer" }, y: { field: "size" } },
			{ y: overlay({ showBoxPlot: true }) as unknown as ChannelConfigs["y"] }
		)
		expect(dotted(await mount("y"))).toBe(true)
	})

	it("offers Set spine at 0 on the category axis when the intervals reach below zero", async () => {
		const offered = (q: Awaited<ReturnType<typeof mount>>) => {
			fireEvent.click(q.getByText("Spine"))
			return q.queryByText("Set spine at 0") !== null
		}
		const below: ChannelConfigs = { interval: { pairs: [{ from: "temp_low", to: "temp_high" }] } }
		// Horizontal intervals, no X position: the y spine can sit at x = 0.
		seed({ y: { field: "payer" } }, below)
		expect(offered(await mount("y"))).toBe(true)
		cleanup()
		// Vertical: the x spine.
		seed({ x: { field: "payer" } }, below)
		expect(offered(await mount("x"))).toBe(true)
		cleanup()
		// A measure variable that stays above zero, intervals that don't.
		seed({ y: { field: "payer" }, x: { field: "size" } }, below)
		expect(offered(await mount("y"))).toBe(true)
		cleanup()
		// Intervals that never go below zero: nothing to move to.
		seed({ y: { field: "payer" } }, RANGE)
		expect(offered(await mount("y"))).toBe(false)
	})

	it("without intervals that draw, the empty axis stays as it was (no Scale)", async () => {
		seed({ x: { field: "payer" } }, { interval: { pairs: [{ from: "rate_low", to: null }] } })
		const q = await mount("y")
		expect(q.queryByText("Scale")).toBeNull()
	})
})
