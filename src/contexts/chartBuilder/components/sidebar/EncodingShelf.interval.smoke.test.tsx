import { act, cleanup, fireEvent, render, within } from "@testing-library/react"
import { useAtomValue } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDataset as buildDatasetFixture } from "../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { TestProvider } from "../../../../testSupport/TestProvider"
import type { ChannelConfigs } from "../../lib/channelConfig"
import { INTERVAL_PAIR_OPTION_VALUE } from "../../lib/intervalEncoding"
import { emptyEncodings, type Dataset, type Encodings } from "../../lib/types"
import { currentChannelConfigsAtom, currentEncodingsAtom } from "../../store/atoms"
import { COALESCE_MS, useEditorHistory, useRedo, useUndo } from "../../store/editorHistory"

import { EncodingShelf } from "./EncodingShelf"

/** The Interval row is ONE encoding over two stored shapes: a variable
 *  maps the single ± variable (`encodings.interval`, listed only while a
 *  quantitative measure position is mapped), "Two variables…" stores
 *  ordered From / To pairs in `channelConfigs.interval` and opens the
 *  row's options panel on its pickers. The two never coexist. */

const DATASET_ID = "ds-interval-row"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "rates",
		filename: "rates.csv",
		fields: [
			{ name: "hospital", inferredType: "categorical" },
			{ name: "rate", inferredType: "quantitative" },
			{ name: "margin", inferredType: "quantitative" },
			{ name: "ci_low", inferredType: "quantitative" },
			{ name: "ci_high", inferredType: "quantitative" },
		],
		rows: Array.from({ length: 4 }, (_, i) => ({
			hospital: `H${i}`,
			rate: String(10 + i),
			margin: String(1 + i / 2),
			ci_low: String(9 + i),
			ci_high: String(11 + i),
		})),
	})

const seed = (encodings: Partial<Encodings> = {}, configs: ChannelConfigs = {}) => {
	const store = installInMemoryLocalStorage()
	/* eslint-disable @vc/use-wrapped-json-functions */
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

/** "single | pairs" as the store holds them: the ± variable, then each
 *  pair as from→to ("_" for a side not picked). */
const Probe = () => {
	const enc = useAtomValue(currentEncodingsAtom)
	const cfg = useAtomValue(currentChannelConfigsAtom)
	const pairs = (cfg.interval?.pairs ?? [])
		.map((p) => `${p.from ?? "_"}→${p.to ?? "_"}`)
		.join(",")
	return <div data-testid="stored">{`${enc.interval?.field ?? ""}|${pairs}`}</div>
}

const History = () => {
	useEditorHistory()
	const undo = useUndo()
	const redo = useRedo()
	return (
		<>
			<button type="button" onClick={() => undo()}>
				test-undo
			</button>
			<button type="button" onClick={() => redo()}>
				test-redo
			</button>
		</>
	)
}

const mount = async (channels: Array<"x" | "y" | "interval"> = ["interval"], history = false) => {
	const { container } = render(
		<TestProvider>
			{history && <History />}
			{channels.map((ch) => (
				<EncodingShelf key={ch} channel={ch} />
			))}
			<Probe />
		</TestProvider>
	)
	// Datasets hydrate asynchronously — settle a tick before asserting.
	await act(async () => {
		await new Promise((r) => setTimeout(r, 50))
	})
	return within(container)
}

const intervalSelect = (q: ReturnType<typeof within>) =>
	q.getByLabelText("Interval") as HTMLSelectElement
const optionLabels = (select: HTMLSelectElement) =>
	Array.from(select.options).map((o) => o.textContent)

beforeEach(() => {
	vi.spyOn(Date, "now").mockReturnValue(100_000)
})

afterEach(() => {
	cleanup()
	vi.restoreAllMocks()
})

describe("EncodingShelf — the Interval row's options", () => {
	it("lists single variables only while a quantitative measure position is mapped, never the measure itself", async () => {
		seed({ x: { field: "hospital" } })
		const q = await mount()
		// x alone: the measure axis has no variable for one to sit around.
		expect(optionLabels(intervalSelect(q))).toEqual(["— none —", "Two variables…"])
		cleanup()

		seed({ x: { field: "hospital" }, y: { field: "rate" } })
		const q2 = await mount()
		expect(optionLabels(intervalSelect(q2))).toEqual([
			"— none —",
			"margin",
			"ci_low",
			"ci_high",
			"Two variables…",
		])
		fireEvent.change(intervalSelect(q2), { target: { value: "margin" } })
		expect(q2.getByTestId("stored").textContent).toBe("margin|")
	})

	it("on a scatter, leaves the X variable out too; one stored earlier still shows and is kept", async () => {
		seed({ x: { field: "ci_low" }, y: { field: "rate" } })
		const q = await mount()
		// Numbers on both axes: y is the measure, x the position the intervals
		// are laid out along — neither is a ± amount.
		expect(optionLabels(intervalSelect(q))).toEqual(["— none —", "margin", "ci_high", "Two variables…"])
		cleanup()

		seed({ x: { field: "ci_low" }, y: { field: "rate" }, interval: { field: "ci_low" } })
		const q2 = await mount()
		const select = intervalSelect(q2)
		expect(select.value).toBe("ci_low")
		expect(optionLabels(select)).toEqual(["— none —", "margin", "ci_high", "ci_low", "Two variables…"])
		expect(q2.getByTestId("stored").textContent).toBe("ci_low|")
	})

	it("keeps a single variable that lost its measure listed, so it shows and can be cleared", async () => {
		seed({ x: { field: "hospital" }, interval: { field: "margin" } })
		const q = await mount()
		const select = intervalSelect(q)
		expect(optionLabels(select)).toEqual(["— none —", "margin", "Two variables…"])
		expect(select.value).toBe("margin")
		fireEvent.change(select, { target: { value: "" } })
		expect(q.getByTestId("stored").textContent).toBe("|")
	})
})

describe("EncodingShelf — Two variables…", () => {
	it("clears the single variable, seeds one empty pair, and opens the panel on its pickers", async () => {
		seed({ x: { field: "hospital" }, y: { field: "rate" }, interval: { field: "margin" } })
		const q = await mount()
		const select = intervalSelect(q)
		fireEvent.change(select, { target: { value: INTERVAL_PAIR_OPTION_VALUE } })
		expect(q.getByTestId("stored").textContent).toBe("|_→_")
		expect(select.value).toBe(INTERVAL_PAIR_OPTION_VALUE)
		expect(
			q.getByRole("button", { name: "Toggle options for Interval" }).getAttribute("aria-expanded")
		).toBe("true")
		expect(q.getByLabelText("From")).toBeTruthy()
		expect(q.getByLabelText("To")).toBeTruthy()
	})

	it("a saved pair reads Two variables…; a variable picked from the row replaces it", async () => {
		seed(
			{ x: { field: "hospital" }, y: { field: "rate" } },
			{ interval: { pairs: [{ from: "ci_low", to: "ci_high" }] } }
		)
		const q = await mount()
		const select = intervalSelect(q)
		expect(select.value).toBe(INTERVAL_PAIR_OPTION_VALUE)
		fireEvent.change(select, { target: { value: "margin" } })
		expect(q.getByTestId("stored").textContent).toBe("margin|")
		fireEvent.change(select, { target: { value: INTERVAL_PAIR_OPTION_VALUE } })
		expect(q.getByTestId("stored").textContent).toBe("|_→_")
		fireEvent.change(select, { target: { value: "" } })
		expect(q.getByTestId("stored").textContent).toBe("|")
	})

	it("works with no measure position at all (x + interval draws floating ranges)", async () => {
		seed({ x: { field: "hospital" } })
		const q = await mount()
		fireEvent.change(intervalSelect(q), { target: { value: INTERVAL_PAIR_OPTION_VALUE } })
		fireEvent.change(q.getByLabelText("From"), { target: { value: "ci_high" } })
		fireEvent.change(q.getByLabelText("To"), { target: { value: "ci_low" } })
		// Stored in the order given, never sorted.
		expect(q.getByTestId("stored").textContent).toBe("|ci_high→ci_low")
	})

	it("is one undo step across both slices, and redo re-applies it", async () => {
		seed({ x: { field: "hospital" }, y: { field: "rate" }, interval: { field: "margin" } })
		const q = await mount(["interval"], true)
		vi.spyOn(Date, "now").mockReturnValue(100_000 + COALESCE_MS + 1)
		fireEvent.change(intervalSelect(q), { target: { value: INTERVAL_PAIR_OPTION_VALUE } })
		expect(q.getByTestId("stored").textContent).toBe("|_→_")
		fireEvent.click(q.getByText("test-undo"))
		expect(q.getByTestId("stored").textContent).toBe("margin|")
		expect(intervalSelect(q).value).toBe("margin")
		fireEvent.click(q.getByText("test-redo"))
		expect(q.getByTestId("stored").textContent).toBe("|_→_")
		expect(intervalSelect(q).value).toBe(INTERVAL_PAIR_OPTION_VALUE)
	})
})

describe("EncodingShelf — the Interval row's changed dot", () => {
	const dot = (q: ReturnType<typeof within>) =>
		q
			.getByRole("button", { name: "Toggle options for Interval" })
			.querySelector('[data-tip="customized-dot"]')
	it("lights for a Draw-as pick off auto, not for the pairs themselves", async () => {
		const pairs = [{ from: "ci_low", to: "ci_high" }]
		seed({ x: { field: "hospital" }, y: { field: "rate" } }, { interval: { pairs } })
		const q = await mount()
		expect(dot(q)).toBeNull()
		cleanup()
		seed({ x: { field: "hospital" }, y: { field: "rate" } }, { interval: { pairs, drawAs: "box" } })
		const q2 = await mount()
		expect(dot(q2)).not.toBeNull()
		cleanup()
		// Connection: always a band, the Draw-as control is hidden — no dot.
		seed(
			{ x: { field: "hospital" }, y: { field: "rate" }, connection: { field: "hospital" } },
			{ interval: { pairs, drawAs: "box" } }
		)
		const q3 = await mount()
		expect(dot(q3)).toBeNull()
	})

	it("Width dots the Interval row, not the measure axis's row", async () => {
		const rowDot = (q: ReturnType<typeof within>, label: string) =>
			q
				.getByRole("button", { name: `Toggle options for ${label}` })
				.querySelector('[data-tip="customized-dot"]')
		seed(
			{ x: { field: "hospital" } },
			{
				interval: { pairs: [{ from: "ci_low", to: "ci_high" }] },
				y: { distributionOverlay: { boxWidthScale: 2 } } as unknown as ChannelConfigs["y"],
			}
		)
		const q = await mount(["x", "y", "interval"])
		expect(rowDot(q, "Interval")).not.toBeNull()
		expect(rowDot(q, "Y position")).toBeNull()
	})
})

describe("EncodingShelf — the interval's measure axis", () => {
	it("an X / Y row with no variable gets an options panel while the intervals run along it", async () => {
		seed({ x: { field: "hospital" } }, { interval: { pairs: [{ from: "ci_low", to: null }] } })
		const q = await mount(["x", "y", "interval"])
		// Incomplete: nothing draws yet, so the empty Y row has no panel.
		expect(q.queryByRole("button", { name: "Toggle options for Y position" })).toBeNull()
		const toggle = q.getByRole("button", { name: "Toggle options for Interval" })
		fireEvent.click(toggle)
		fireEvent.change(q.getByLabelText("To"), { target: { value: "ci_high" } })
		expect(q.getByRole("button", { name: "Toggle options for Y position" })).toBeTruthy()
	})
})
