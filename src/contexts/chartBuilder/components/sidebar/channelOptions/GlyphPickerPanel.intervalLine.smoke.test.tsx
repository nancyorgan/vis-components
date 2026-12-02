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

/** The interval config as stored. */
const savedInterval = (store: Map<string, string>): NonNullable<ChannelConfigs["interval"]> => {
	const parsed = JSON.parse(store.get("vis-components:currentChannelConfigs") ?? "{}") as {
		data?: { interval?: ChannelConfigs["interval"] }
		interval?: ChannelConfigs["interval"]
	}
	return (parsed.data ?? parsed).interval ?? {}
}

describe("Pattern panel — 'Interval line': the dash's range and gap fill", () => {
	const DASHED: Partial<ChannelConfigs> = {
		...PAIRS(),
		pattern: { overrides: {}, dashOverrides: {}, customDashOverrides: {}, inkColors: {}, backgroundColor: null, stackMode: "stack", intervalLineDash: "dashed" },
	}

	it("solid: neither is offered — there is no dash to window or gaps to fill", async () => {
		seed(STRIP, PAIRS())
		const { q: line } = card(await mount())
		expect(line.queryByLabelText("Apply pattern to range")).toBeNull()
		expect(line.queryByLabelText("Fill dash gaps")).toBeNull()
	})

	it("a dash picked: 'Apply pattern to range' with From / To, stored on the interval config", async () => {
		const store = seed(STRIP, DASHED)
		const q = await mount()
		const { q: line } = card(q)
		fireEvent.click(line.getByLabelText("Apply pattern to range"))
		expect(savedInterval(store).dashRange).toEqual({ enabled: true, min: null, max: null })
		// A category axis takes its categories' names.
		fireEvent.change(line.getByLabelText("Pattern range from"), { target: { value: "B" } })
		expect(savedInterval(store).dashRange).toEqual({ enabled: true, min: "B", max: null })
		// The pairs stay; the connecting line's own window is untouched.
		expect(savedInterval(store).pairs).toEqual([{ from: "lo", to: "hi" }])
		expect(card(q).dotted()).toBe(true)
	})

	it("a dash picked: 'Fill dash gaps', off untouched, and one Gap color with no Color variable", async () => {
		const store = seed(STRIP, DASHED)
		const { q: line } = card(await mount())
		const box = line.getByLabelText("Fill dash gaps") as HTMLInputElement
		expect(box.checked).toBe(false)
		expect(line.queryByText("Gap color")).toBeNull()
		fireEvent.click(box)
		expect(savedInterval(store).dashGapFill).toBe(true)
		expect(line.getByText("Gap color")).toBeTruthy()
		// Unchecked again: nothing stored.
		fireEvent.click(line.getByLabelText("Fill dash gaps"))
		expect(savedInterval(store)).not.toHaveProperty("dashGapFill")
	})

	it("with a Color variable: a gap color per category, keyed by its value", async () => {
		const store = seed(
			{ ...STRIP, hue: { field: "tier" } },
			{ ...DASHED, interval: { ...DASHED.interval, dashGapFill: true } }
		)
		const { q: line } = card(await mount())
		expect(line.getByText("gold")).toBeTruthy()
		expect(line.getByText("tin")).toBeTruthy()
		fireEvent.change(line.getByLabelText("tin hex"), { target: { value: "#00ff00" } })
		expect(savedInterval(store).dashAlternateColors).toEqual({ tin: "#00FF00" })
	})

	it("the dash varying by a variable: gap fill once a level has a dash, no range (the variable says where)", async () => {
		const base = { ...PAIRS(), pattern: { ...DASHED.pattern!, intervalLineDash: undefined } } as Partial<ChannelConfigs>
		seed({ ...STRIP, pattern: { field: "tier" } }, base)
		let line = card(await mount()).q
		expect(line.queryByLabelText("Fill dash gaps")).toBeNull()
		cleanup()
		seed(
			{ ...STRIP, pattern: { field: "tier" } },
			{ ...base, pattern: { ...base.pattern!, intervalLineDashOverrides: { tin: 0 } } }
		)
		line = card(await mount()).q
		expect(line.getByLabelText("Fill dash gaps")).toBeTruthy()
		expect(line.queryByLabelText("Apply pattern to range")).toBeNull()
	})
})
