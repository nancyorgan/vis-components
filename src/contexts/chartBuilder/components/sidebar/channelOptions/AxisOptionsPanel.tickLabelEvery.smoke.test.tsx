import { act, cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { buildDataset as buildDatasetFixture } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { TestProvider } from "../../../../../testSupport/TestProvider"
import { DEFAULT_AXIS_CONFIG, type ChannelConfigs } from "../../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../../../lib/labelsConfig"
import { emptyEncodings, type Encodings } from "../../../lib/types"

import { AxisOptionsPanel } from "./AxisOptionsPanel"

/** Tick labels → "Label every tick": checked by default on a continuous
 *  x / y axis; unchecked, a number picks every Nth tick to label. */

const DATASET_ID = "ds-tick-label-every"

const seed = (encodings: Partial<Encodings>, configs: ChannelConfigs = {}) => {
	installInMemoryLocalStorage()
	/* eslint-disable no-restricted-globals, @vc/no-storage-outside-try, @vc/use-wrapped-json-functions */
	const set = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v))
	set("vis-components:datasets", {
		[DATASET_ID]: buildDatasetFixture({
			id: DATASET_ID,
			name: "sizes",
			filename: "sizes.csv",
			fields: [
				{ name: "group", inferredType: "categorical" },
				{ name: "size", inferredType: "quantitative" },
			],
			rows: Array.from({ length: 4 }, (_, i) => ({
				group: `G${i}`,
				size: String(i * 10),
			})),
		}),
	})
	set("vis-components:currentDatasetId", DATASET_ID)
	set("vis-components:previewVersionId", null)
	set("vis-components:currentEncodings", { ...emptyEncodings(), ...encodings })
	set("vis-components:currentChannelConfigs", configs)
	set("vis-components:currentLabels", { _v: 1, data: DEFAULT_LABELS_CONFIG })
	/* eslint-enable no-restricted-globals, @vc/no-storage-outside-try, @vc/use-wrapped-json-functions */
}

const everyBox = (q: ReturnType<typeof within>): HTMLInputElement | null =>
	q.queryByLabelText("Label every") as HTMLInputElement | null

const mount = async (channel: "x" | "y") => {
	const { container } = render(
		<TestProvider>
			<AxisOptionsPanel channel={channel} />
		</TestProvider>
	)
	await act(async () => {
		await new Promise((r) => setTimeout(r, 50))
	})
	const q = within(container)
	fireEvent.click(q.getByText("Tick labels"))
	return q
}

afterEach(cleanup)

describe("AxisOptionsPanel — Label every tick", () => {
	const both = { x: { field: "group" }, y: { field: "size" } }

	it("is checked by default, with no number under it", async () => {
		seed(both)
		const q = await mount("y")
		const box = q.getByLabelText("Label every tick") as HTMLInputElement
		expect(box.checked).toBe(true)
		expect(everyBox(q)).toBeNull()
	})

	it("unchecking labels every 2nd tick and shows the number; checking clears it", async () => {
		seed(both)
		const q = await mount("y")
		fireEvent.click(q.getByLabelText("Label every tick"))
		await act(async () => {
			await new Promise((r) => setTimeout(r, 20))
		})
		expect(everyBox(q)?.value).toBe("2")
		fireEvent.click(q.getByLabelText("Label every tick"))
		await act(async () => {
			await new Promise((r) => setTimeout(r, 20))
		})
		expect(everyBox(q)).toBeNull()
		expect((q.getByLabelText("Label every tick") as HTMLInputElement).checked).toBe(true)
	})

	it("shows a stored value", async () => {
		seed(both, { y: { ...DEFAULT_AXIS_CONFIG, tickLabelEvery: 10 } })
		const q = await mount("y")
		expect((q.getByLabelText("Label every tick") as HTMLInputElement).checked).toBe(false)
		expect(everyBox(q)?.value).toBe("10")
	})

	it("is not offered on a categorical axis", async () => {
		seed(both)
		const q = await mount("x")
		expect(q.queryByLabelText("Label every tick")).toBeNull()
	})
})
