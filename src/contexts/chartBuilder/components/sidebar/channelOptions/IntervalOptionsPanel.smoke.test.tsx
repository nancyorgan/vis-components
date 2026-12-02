import { act, cleanup, fireEvent, render, within } from "@testing-library/react"
import { useAtomValue } from "jotai"
import { afterEach, describe, expect, it } from "vitest"

import { buildDataset as buildDatasetFixture } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { TestProvider } from "../../../../../testSupport/TestProvider"
import type { ChannelConfigs, IntervalPair } from "../../../lib/channelConfig"
import { INTERVAL_INERT_HELP } from "../../../lib/intervals"
import { emptyEncodings, type Dataset, type Encodings, type FieldType } from "../../../lib/types"
import { currentChannelConfigsAtom } from "../../../store/atoms"

import { IntervalOptionsPanel } from "./IntervalOptionsPanel"

/** The Interval panel: Draw as (a toggle over only what fits; hidden under
 *  Connection), Width (the measure axis's box width scale, for the kinds
 *  that have one), one From / To group per pair with "+ Add interval" up to
 *  three, and help saying what the intervals span and which menu items
 *  style them — or, while they draw nothing, why. */

const DATASET_ID = "ds-interval-panel"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "rates",
		filename: "rates.csv",
		fields: [
			{ name: "day", inferredType: "categorical" },
			{ name: "series", inferredType: "categorical" },
			{ name: "rate", inferredType: "quantitative" },
			{ name: "margin", inferredType: "quantitative" },
			{ name: "open", inferredType: "quantitative" },
			{ name: "close", inferredType: "quantitative" },
			{ name: "low", inferredType: "quantitative" },
			{ name: "high", inferredType: "quantitative" },
		],
		rows: Array.from({ length: 4 }, (_, i) => ({
			day: `D${i}`,
			series: i % 2 === 0 ? "A" : "B",
			rate: String(10 + i),
			margin: "1",
			open: String(10 + i),
			close: String(11 + i),
			low: String(9 + i),
			high: String(12 + i),
		})),
	})

const seed = (
	encodings: Partial<Encodings>,
	configs: ChannelConfigs = {},
	typeOverrides: Record<string, FieldType> = {}
) => {
	const store = installInMemoryLocalStorage()
	/* eslint-disable @vc/use-wrapped-json-functions */
	store.set("vis-components:currentFieldOverrides", JSON.stringify(typeOverrides))
	store.set("vis-components:datasets", JSON.stringify({ [DATASET_ID]: buildDataset() }))
	store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
	store.set("vis-components:previewVersionId", JSON.stringify(null))
	store.set(
		"vis-components:currentEncodings",
		JSON.stringify({ ...emptyEncodings(), ...encodings })
	)
	store.set("vis-components:currentChannelConfigs", JSON.stringify(configs))
	/* eslint-enable @vc/use-wrapped-json-functions */
}

const withPairs = (
	list: Array<[string | null, string | null]>,
	extra: ChannelConfigs["interval"] = {}
): ChannelConfigs => ({
	interval: { ...extra, pairs: list.map(([from, to]): IntervalPair => ({ from, to })) },
})

/** The stored interval config and the y axis's box width scale. */
const Probe = () => {
	const cfg = useAtomValue(currentChannelConfigsAtom)
	return (
		<>
			{/* eslint-disable-next-line @vc/use-wrapped-json-functions */}
			<div data-testid="interval">{JSON.stringify(cfg.interval ?? null)}</div>
			<div data-testid="width">{String(cfg.y?.distributionOverlay?.boxWidthScale ?? "")}</div>
		</>
	)
}

const mount = async () => {
	const { container } = render(
		<TestProvider>
			<IntervalOptionsPanel />
			<Probe />
		</TestProvider>
	)
	await act(async () => {
		await new Promise((r) => setTimeout(r, 50))
	})
	return within(container)
}

type Q = Awaited<ReturnType<typeof mount>>
const stored = (q: Q) => JSON.parse(q.getByTestId("interval").textContent ?? "null")
/** A select's options. */
const optionsOf = (select: HTMLElement) =>
	Array.from((select as HTMLSelectElement).options).map((o) => o.textContent)
/** The Draw as toggle's options, and the one picked. */
const labelsOf = (toggle: HTMLElement) =>
	within(toggle)
		.getAllByRole("radio")
		.map((o) => o.textContent)
const pickedOf = (toggle: HTMLElement) =>
	within(toggle)
		.getAllByRole("radio")
		.find((o) => o.getAttribute("aria-checked") === "true")?.textContent

afterEach(cleanup)

const CAT_Y = { x: { field: "day" }, y: { field: "rate" } }
const CAT_ONLY = { x: { field: "day" } }

describe("IntervalOptionsPanel — nothing mapped", () => {
	it("says what the row does, with no controls", async () => {
		seed(CAT_Y)
		const q = await mount()
		expect(q.queryByLabelText("Draw as")).toBeNull()
		expect(q.queryByText("+ Add interval")).toBeNull()
		expect(q.getByText(/Two variables…/)).toBeTruthy()
	})
})

describe("IntervalOptionsPanel — Draw as", () => {
	it("offers only what fits: Segment with one complete pair, Ticks with two", async () => {
		seed(CAT_Y, withPairs([["open", "close"]]))
		const q = await mount()
		// A toggle (one line of buttons across the panel, under its label).
		expect(q.getByRole("radiogroup", { name: "Draw as" })).toBeTruthy()
		expect(labelsOf(q.getByLabelText("Draw as"))).toEqual(["Error bars", "Box", "Bars", "Segment"])
		cleanup()
		seed(CAT_Y, withPairs([["open", "close"], ["low", "high"]]))
		const q2 = await mount()
		expect(labelsOf(q2.getByLabelText("Draw as"))).toEqual([
			"Error bars",
			"Box",
			"Bars",
			"Segment",
			"Ticks",
		])
	})

	it("a pick is stored and marks the label changed; the auto value does not", async () => {
		seed(CAT_Y, withPairs([["open", "close"]]))
		const q = await mount()
		const toggle = q.getByLabelText("Draw as")
		expect(pickedOf(toggle)).toBe("Error bars")
		const label = () => q.getByText("Draw as")
		expect(label().className).not.toContain("font-semibold")
		fireEvent.click(within(toggle).getByRole("radio", { name: "Box" }))
		expect(stored(q).drawAs).toBe("box")
		expect(pickedOf(q.getByLabelText("Draw as"))).toBe("Box")
		expect(label().className).toContain("font-semibold")
	})

	it("is hidden with Connection mapped: every interval is a band", async () => {
		seed({ ...CAT_Y, connection: { field: "series" } }, withPairs([["open", "close"]], { drawAs: "box" }))
		const q = await mount()
		expect(q.queryByLabelText("Draw as")).toBeNull()
		expect(q.queryByLabelText("Width")).toBeNull()
		expect(q.getByText(/Style the bands under/)).toBeTruthy()
	})
})

describe("IntervalOptionsPanel — the pairs", () => {
	it("adds intervals up to three, then hides the link; removing keeps the others' order", async () => {
		seed(CAT_ONLY, withPairs([["open", "close"]]))
		const q = await mount()
		fireEvent.click(q.getByText("+ Add interval"))
		fireEvent.click(q.getByText("+ Add interval"))
		expect(stored(q).pairs).toHaveLength(3)
		expect(q.queryByText("+ Add interval")).toBeNull()
		const froms = q.getAllByLabelText("From")
		fireEvent.change(froms[1], { target: { value: "low" } })
		fireEvent.change(q.getAllByLabelText("To")[1], { target: { value: "high" } })
		fireEvent.click(q.getByRole("button", { name: "Remove interval 1" }))
		expect(stored(q).pairs).toEqual([
			{ from: "low", to: "high" },
			{ from: null, to: null },
		])
		expect(q.getByText("+ Add interval")).toBeTruthy()
	})

	it("removing the last pair leaves Two variables… (nothing stored)", async () => {
		seed(CAT_ONLY, withPairs([["open", "close"]]))
		const q = await mount()
		fireEvent.click(q.getByRole("button", { name: "Remove interval 1" }))
		expect(stored(q)).toBeNull()
		expect(q.queryByLabelText("From")).toBeNull()
	})

	it("keeps From / To in the order given, and neither side offers the other's variable", async () => {
		seed(CAT_ONLY, withPairs([[null, null]]))
		const q = await mount()
		// Incomplete: nothing draws yet, and the panel says why.
		expect(q.getByText(INTERVAL_INERT_HELP.incomplete)).toBeTruthy()
		fireEvent.change(q.getByLabelText("From"), { target: { value: "high" } })
		fireEvent.change(q.getByLabelText("To"), { target: { value: "low" } })
		expect(stored(q).pairs).toEqual([{ from: "high", to: "low" }])
		expect(optionsOf(q.getByLabelText("From"))).not.toContain("low")
		expect(optionsOf(q.getByLabelText("To"))).not.toContain("high")
		// Only quantitative variables are offered.
		expect(optionsOf(q.getByLabelText("From"))).toEqual(["— none —", "rate", "margin", "open", "close", "high"])
		expect(q.getByText(/along the Y axis/)).toBeTruthy()
	})

	it("heads each interval with its role in what the chart draws", async () => {
		seed(CAT_ONLY, withPairs([["open", "close"], ["low", "high"], [null, null]], { drawAs: "box" }))
		const q = await mount()
		expect(q.getByText("Interval 1 · Box")).toBeTruthy()
		expect(q.getByText("Interval 2 · Whiskers")).toBeTruthy()
		// Not complete, so it has no role yet.
		expect(q.getByText("Interval 3")).toBeTruthy()
	})
})

describe("IntervalOptionsPanel — Width", () => {
	it("Bars: writes the measure axis's box width scale", async () => {
		seed(CAT_ONLY, withPairs([["open", "close"]]))
		const q = await mount()
		const value = q.getByLabelText("Width value") as HTMLInputElement
		expect(value.value).toBe("1")
		fireEvent.change(q.getByLabelText("Width"), { target: { value: "2" } })
		expect(q.getByTestId("width").textContent).toBe("2")
		expect(q.getByRole("button", { name: "Reset width" })).toBeTruthy()
	})

	it("a segment has no width", async () => {
		seed(CAT_ONLY, withPairs([["open", "close"]], { drawAs: "segment" }))
		const q = await mount()
		expect(q.queryByLabelText("Width")).toBeNull()
		// Its ends are points: styled under Color, Shape and Size, where
		// Interval ends gives each end its own look.
		expect(q.getByText(/by Interval ends there/)).toBeTruthy()
	})

	it("a horizontal chart calls it Height", async () => {
		seed({ y: { field: "day" } }, withPairs([["open", "close"]]))
		const q = await mount()
		expect(q.getByLabelText("Height")).toBeTruthy()
		expect(q.getByText(/along the X axis/)).toBeTruthy()
	})
})

describe("IntervalOptionsPanel — Line cap", () => {
	it("error bars: Round untouched; Square is stored on the interval config and marks the label changed", async () => {
		seed(CAT_Y, withPairs([["open", "close"]]))
		const q = await mount()
		const toggle = q.getByLabelText("Line cap")
		expect(labelsOf(toggle)).toEqual(["Round", "Square"])
		expect(pickedOf(toggle)).toBe("Round")
		const label = () => q.getByText("Line cap")
		expect(label().className).not.toContain("font-semibold")
		fireEvent.click(within(toggle).getByRole("radio", { name: "Square" }))
		expect(stored(q).lineCap).toBe("square")
		expect(label().className).toContain("font-semibold")
		// Back to Round: nothing stored (an untouched chart stores no cap).
		fireEvent.click(within(q.getByLabelText("Line cap")).getByRole("radio", { name: "Round" }))
		expect(stored(q)).not.toHaveProperty("lineCap")
	})

	it("ticks show it too: their ends are free", async () => {
		seed(CAT_Y, withPairs([["open", "close"], ["low", "high"]], { drawAs: "ticks" }))
		const q = await mount()
		expect(q.getByLabelText("Line cap")).toBeTruthy()
	})

	it("hidden where it would do nothing: a Segment's line ends under its points, a box and bars have closed outlines, a band no line", async () => {
		for (const drawAs of ["segment", "box", "bars"] as const) {
			seed(CAT_Y, withPairs([["open", "close"], ["low", "high"]], { drawAs, lineCap: "square" }))
			const q = await mount()
			expect(q.queryByLabelText("Line cap")).toBeNull()
			cleanup()
		}
		seed({ ...CAT_Y, connection: { field: "series" } }, withPairs([["open", "close"]]))
		const q = await mount()
		expect(q.queryByLabelText("Line cap")).toBeNull()
	})
})

describe("IntervalOptionsPanel — one variable, and inert intervals", () => {
	it("a single variable says what it spans and offers no pairs", async () => {
		seed({ ...CAT_Y, interval: { field: "margin" } })
		const q = await mount()
		expect(q.getByText("Runs from rate minus margin to rate plus margin.")).toBeTruthy()
		expect(labelsOf(q.getByLabelText("Draw as"))).toEqual(["Error bars", "Box", "Bars"])
		expect(q.queryByText("+ Add interval")).toBeNull()
		expect(q.queryByLabelText("From")).toBeNull()
	})

	it("a chart type that draws no intervals: the reason, and no Draw as or Width", async () => {
		seed({ x: { field: "day" }, length: { field: "rate" } }, withPairs([["open", "close"]]))
		const q = await mount()
		expect(q.getByText(INTERVAL_INERT_HELP.unsupportedChart)).toBeTruthy()
		expect(q.queryByLabelText("Draw as")).toBeNull()
		expect(q.queryByLabelText("Width")).toBeNull()
		// The pairs are the encoding: still editable.
		expect(q.getByLabelText("From")).toBeTruthy()
	})

	it("a pair whose variable was switched to categorical draws nothing: the reason, no role, the pair kept", async () => {
		seed(CAT_Y, withPairs([["open", "close"]], { drawAs: "box" }), { open: "categorical" })
		const q = await mount()
		expect(q.getByText(INTERVAL_INERT_HELP.incomplete)).toBeTruthy()
		expect(q.queryByLabelText("Draw as")).toBeNull()
		expect(q.queryByLabelText("Width")).toBeNull()
		expect(q.getByText("Interval 1")).toBeTruthy()
		// Shown as picked (so it can be changed), and never rewritten.
		expect((q.getByLabelText("From") as HTMLSelectElement).value).toBe("open")
		expect(stored(q).pairs).toEqual([{ from: "open", to: "close" }])
	})

	it("a ± variable switched to categorical draws nothing, as a pair does: the reason, the pick kept", async () => {
		seed({ ...CAT_Y, interval: { field: "margin" } }, {}, { margin: "categorical" })
		const q = await mount()
		expect(q.getByText(INTERVAL_INERT_HELP.singleNotQuantitative)).toBeTruthy()
		expect(q.queryByText(/^Runs from/)).toBeNull()
		expect(q.queryByLabelText("Draw as")).toBeNull()
		expect(q.queryByLabelText("Width")).toBeNull()
		expect(q.queryByText(/Interval line/)).toBeNull()
	})

	it("a single variable with no measure position says to map one", async () => {
		seed({ x: { field: "day" }, interval: { field: "margin" } })
		const q = await mount()
		expect(q.getByText(INTERVAL_INERT_HELP.singleNeedsMeasure)).toBeTruthy()
		expect(q.queryByLabelText("Draw as")).toBeNull()
	})
})

describe("IntervalOptionsPanel — where the intervals are styled", () => {
	/** The help's jump links, by their text. */
	const links = (q: Q) =>
		q
			.getAllByRole("button")
			.map((b) => b.textContent ?? "")
			.filter((t) => t.includes("→"))

	it("error bars: the Interval line's items", async () => {
		seed(CAT_Y, withPairs([["open", "close"]]))
		const q = await mount()
		expect(links(q)).toEqual([
			"Color → Interval line",
			"Opacity → Interval line",
			"Pattern → Interval line",
			"Size → Interval line",
		])
		expect(q.queryByText(/Violin/)).toBeNull()
	})

	it("a band: the Interval fill's", async () => {
		seed({ ...CAT_Y, connection: { field: "series" } }, withPairs([["open", "close"]]))
		const q = await mount()
		expect(links(q)).toEqual([
			"Color → Interval fill",
			"Opacity → Interval fill",
			"Pattern → Interval fill",
		])
	})

	it("a Box: both, never the Violin / box items", async () => {
		seed(CAT_Y, withPairs([["open", "close"]], { drawAs: "box" }))
		const q = await mount()
		expect(links(q)).toEqual([
			"Color → Interval fill",
			"Opacity → Interval fill",
			"Pattern → Interval fill",
			"Color → Interval line",
			"Opacity → Interval line",
			"Pattern → Interval line",
			"Size → Interval line",
		])
		expect(q.getByText(/rate draws as each box's median line/)).toBeTruthy()
		expect(q.queryByText(/Violin/)).toBeNull()
	})
})
