import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { TestProvider } from "../../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { buildDataset as buildDatasetFixture } from "../../../../../testSupport/fixtures"
import { afterEach, describe, expect, it } from "vitest"

import { type ChannelConfigs, type PatternConfig } from "../../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../../../lib/labelsConfig"
import { emptyEncodings, type Dataset, type Encodings } from "../../../lib/types"

import { PatternOptionsPanel } from "./GlyphPickerPanel"

/** The Pattern panel's "Interval fill" subsection — shown while the
 *  intervals draw a body (a band, bars, a box). Its picks are SEPARATE from
 *  the Point-fill ones and from the Violin / box fill's: they write
 *  `pattern.defaultIntervalPattern` / `pattern.intervalOverrides`, with its
 *  own Vary by (`pattern.intervalField`). */

const DATASET_ID = "ds-interval-fill-panel"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "scores",
		filename: "scores.csv",
		fields: [
			{ name: "group", inferredType: "categorical" },
			{ name: "score", inferredType: "quantitative" },
			{ name: "lo", inferredType: "quantitative" },
			{ name: "hi", inferredType: "quantitative" },
		],
		rows: ["A", "B"].map((group, i) => ({
			group,
			score: String(i + 2),
			lo: String(i + 1),
			hi: String(i + 3),
		})),
	})

const STRIP: Encodings = {
	...emptyEncodings(),
	x: { field: "group" },
	y: { field: "score" },
}

const BOX: Partial<ChannelConfigs> = {
	interval: { pairs: [{ from: "lo", to: "hi" }], drawAs: "box" },
}
const BARS: Partial<ChannelConfigs> = {
	interval: { pairs: [{ from: "lo", to: "hi" }], drawAs: "bars" },
}

const seed = (encodings: Encodings, configs: Partial<ChannelConfigs>) => {
	const store = installInMemoryLocalStorage()
	/* eslint-disable no-restricted-globals, @vc/no-storage-outside-try, @vc/use-wrapped-json-functions */
	const set = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v))
	set("vis-components:datasets", { [DATASET_ID]: buildDataset() })
	set("vis-components:currentDatasetId", DATASET_ID)
	set("vis-components:previewVersionId", null)
	set("vis-components:currentEncodings", encodings)
	set("vis-components:currentChannelConfigs", configs)
	set("vis-components:currentLabels", { _v: 1, data: DEFAULT_LABELS_CONFIG })
	/* eslint-enable no-restricted-globals, @vc/no-storage-outside-try, @vc/use-wrapped-json-functions */
	return store
}

// Datasets hydrate asynchronously — settle a tick before asserting.
const mount = async () => {
	const { container } = render(
		<TestProvider>
			<PatternOptionsPanel />
		</TestProvider>
	)
	await new Promise((r) => setTimeout(r, 50))
	return within(container)
}

afterEach(cleanup)

type SavedConfigs = { defaultPattern?: number | null; pattern?: Partial<PatternConfig> }
const readSavedConfigs = (store: Map<string, string>): SavedConfigs => {
	const parsed = JSON.parse(
		store.get("vis-components:currentChannelConfigs") ?? "{}"
	) as { _v?: number; data?: SavedConfigs }
	return parsed.data ?? (parsed as SavedConfigs)
}

// The body's Vary by is the last but one: Point fill's (shelf-bound) comes
// first, the Interval line's (its dash) last.
const varyBySelect = (q: ReturnType<typeof within>) =>
	q.getAllByLabelText("Vary by").at(-2) as HTMLSelectElement

describe("Pattern panel — 'Interval fill'", () => {
	it("appears only while the intervals draw a body; never the Violin / box fill", async () => {
		seed(STRIP, {})
		let q = await mount()
		expect(q.queryByText("Interval fill")).toBeNull()
		cleanup()
		seed(STRIP, { interval: { pairs: [{ from: "lo", to: "hi" }] } })
		q = await mount()
		// Error bars: strokes only.
		expect(q.queryByText("Interval fill")).toBeNull()
		cleanup()
		seed(STRIP, BOX)
		q = await mount()
		expect(q.queryByText("Interval fill")).not.toBeNull()
		expect(q.queryByText("Violin / box fill")).toBeNull()
	})

	it("an interval swatch writes pattern.defaultIntervalPattern; the points' and the violin's picks stay alone", async () => {
		const store = seed(STRIP, BARS)
		const q = await mount()
		// Beside it, the points' picks sit in their own titled subsection.
		expect(q.queryByText("Point fill")).not.toBeNull()
		fireEvent.click(q.getByLabelText("Interval pattern option 3"))
		const configs = readSavedConfigs(store)
		expect(configs.pattern?.defaultIntervalPattern).toBe(2)
		expect(configs.defaultPattern ?? null).toBeNull()
		expect(configs.pattern?.defaultViolinPattern ?? null).toBeNull()
	})

	it("its own Vary by: per-level rows for that variable, stored on intervalField", async () => {
		const store = seed(STRIP, BOX)
		const q = await mount()
		expect(varyBySelect(q).value).toBe("__auto__")
		expect("intervalField" in (readSavedConfigs(store).pattern ?? {})).toBe(false)
		fireEvent.change(varyBySelect(q), { target: { value: "group" } })
		expect(readSavedConfigs(store).pattern?.intervalField).toBe("group")
		fireEvent.click(q.getAllByLabelText("Interval pattern option 2")[0]!)
		expect(readSavedConfigs(store).pattern?.intervalOverrides).toEqual({ A: 1 })
		expect(readSavedConfigs(store).pattern?.violinOverrides ?? {}).toEqual({})
		fireEvent.change(varyBySelect(q), { target: { value: "__auto__" } })
		expect("intervalField" in (readSavedConfigs(store).pattern ?? {})).toBe(false)
	})
})
