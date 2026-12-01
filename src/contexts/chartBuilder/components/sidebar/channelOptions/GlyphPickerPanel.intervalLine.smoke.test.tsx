import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { TestProvider } from "../../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { buildDataset as buildDatasetFixture } from "../../../../../testSupport/fixtures"
import { afterEach, describe, expect, it } from "vitest"

import { type ChannelConfigs, type PatternConfig } from "../../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../../../lib/labelsConfig"
import { emptyEncodings, type Dataset, type Encodings } from "../../../lib/types"

import { PatternOptionsPanel } from "./GlyphPickerPanel"

/** The Pattern panel's "Interval line" item — the dash of the intervals'
 *  strokes, shown while they draw one (every Draw as but a band). Its picks
 *  are its own (`pattern.intervalLine*`), with its own Vary by: Auto follows
 *  the Pattern variable, none is one dash, a variable a dash per level. */

const DATASET_ID = "ds-interval-line-panel"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "scores",
		filename: "scores.csv",
		fields: [
			{ name: "group", inferredType: "categorical" },
			{ name: "tier", inferredType: "categorical" },
			{ name: "series", inferredType: "categorical" },
			{ name: "score", inferredType: "quantitative" },
			{ name: "lo", inferredType: "quantitative" },
			{ name: "hi", inferredType: "quantitative" },
		],
		rows: ["A", "B"].map((group, i) => ({
			group,
			tier: i === 0 ? "gold" : "tin",
			series: "s",
			score: String(i + 2),
			lo: String(i + 1),
			hi: String(i + 3),
		})),
	})

const STRIP: Encodings = { ...emptyEncodings(), x: { field: "group" }, y: { field: "score" } }
const PAIRS = (drawAs?: "box" | "bars"): Partial<ChannelConfigs> => ({
	interval: { pairs: [{ from: "lo", to: "hi" }], ...(drawAs ? { drawAs } : {}) },
})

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

type Q = Awaited<ReturnType<typeof mount>>

afterEach(cleanup)

const savedPattern = (store: Map<string, string>): Partial<PatternConfig> => {
	const parsed = JSON.parse(store.get("vis-components:currentChannelConfigs") ?? "{}") as {
		data?: { pattern?: Partial<PatternConfig> }
		pattern?: Partial<PatternConfig>
	}
	return (parsed.data ?? parsed).pattern ?? {}
}

/** The "Interval line" card, scoped. */
const card = (q: Q) => {
	const header = q
		.getAllByRole("button")
		.find((b) => b.hasAttribute("aria-expanded") && b.textContent?.trim() === "Interval line")
	if (!header) throw new Error("no Interval line card")
	return {
		q: within(header.parentElement!.parentElement!),
		dotted: () => !!header.querySelector('[data-tip="customized-dot"]'),
	}
}

describe("Pattern panel — 'Interval line'", () => {
	it("appears while the intervals draw a stroke; never for a band", async () => {
		seed(STRIP, {})
		expect((await mount()).queryByText("Interval line")).toBeNull()
		cleanup()
		for (const drawAs of [undefined, "box", "bars"] as const) {
			seed(STRIP, PAIRS(drawAs))
			expect((await mount()).queryByText("Interval line"), drawAs).not.toBeNull()
			cleanup()
		}
		// Connection mapped: a band, which has no line.
		seed({ ...STRIP, connection: { field: "series" } }, PAIRS())
		expect((await mount()).queryByText("Interval line")).toBeNull()
	})

	it("no variable: one default dash, sparse on the pattern config, with a reset", async () => {
		const store = seed(STRIP, PAIRS())
		const q = await mount()
		const { q: line, dotted } = card(q)
		expect((line.getByLabelText("Vary by") as HTMLSelectElement).value).toBe("__auto__")
		expect(line.getByText(/one dash draws every interval/)).toBeTruthy()
		expect(dotted()).toBe(false)
		fireEvent.click(line.getByLabelText("Interval line dash dotted"))
		expect(savedPattern(store).intervalLineDash).toBe("dotted")
		// The points' and the line chart's dash picks stay alone.
		expect(savedPattern(store).dashOverrides ?? {}).toEqual({})
		expect(card(q).dotted()).toBe(true)
		fireEvent.click(line.getByRole("button", { name: "Reset interval line dash" }))
		expect("intervalLineDash" in savedPattern(store)).toBe(false)
	})

	it("Auto with a Pattern variable: a dash per level, None until picked", async () => {
		const store = seed({ ...STRIP, pattern: { field: "tier" } }, PAIRS())
		const { q: line } = card(await mount())
		expect(line.getByText("The Pattern variable, as for the points.")).toBeTruthy()
		expect(line.getByLabelText("No dash for interval line for gold").getAttribute("aria-pressed")).toBe("true")
		fireEvent.click(line.getByLabelText("Interval line for tin dash dashed"))
		expect(savedPattern(store).intervalLineDashOverrides).toEqual({ tin: 0 })
		// None drops the level's key again.
		fireEvent.click(line.getByLabelText("No dash for interval line for tin"))
		expect(savedPattern(store).intervalLineDashOverrides).toEqual({})
	})

	it("its own Vary by: that variable's levels; none; back to Auto drops the key", async () => {
		const store = seed(STRIP, PAIRS("box"))
		const q = await mount()
		const { q: line } = card(q)
		fireEvent.change(line.getByLabelText("Vary by"), { target: { value: "group" } })
		expect(savedPattern(store).intervalLineField).toBe("group")
		expect(card(q).dotted()).toBe(true)
		fireEvent.click(line.getByLabelText("Interval line for B dash dash-dot"))
		expect(savedPattern(store).intervalLineDashOverrides).toEqual({ B: 2 })
		// Only the discrete variables are offered.
		const options = [...(line.getByLabelText("Vary by") as HTMLSelectElement).options].map((o) => o.value)
		expect(options).toEqual(["__auto__", "", "group", "tier", "series"])
		fireEvent.change(line.getByLabelText("Vary by"), { target: { value: "" } })
		expect(savedPattern(store).intervalLineField).toBeNull()
		// None shows the one default dash again.
		expect(line.getByLabelText("No dash for interval line")).toBeTruthy()
		fireEvent.change(line.getByLabelText("Vary by"), { target: { value: "__auto__" } })
		expect("intervalLineField" in savedPattern(store)).toBe(false)
		// The Interval fill's picks were never touched.
		expect(savedPattern(store).intervalField).toBeUndefined()
	})
})
