import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { buildDataset as buildDatasetFixture } from "../../../../../testSupport/fixtures"
import { DEFAULT_LEGEND_CONFIG, type LegendConfig } from "../../../lib/labelsConfig"
import { emptyEncodings, type Dataset, type Encodings } from "../../../lib/types"
import { currentLegendConfigAtom } from "../../../store/atoms"

import { LegendPanel } from "../LegendPanel"

const DATASET_ID = "ds-legend-shown"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "scores",
		filename: "scores.csv",
		fields: [
			{ name: "Tier", inferredType: "categorical" },
			{ name: "Score", inferredType: "quantitative" },
		],
		rows: [
			{ Tier: "A", Score: "0" },
			{ Tier: "B", Score: "7" },
			{ Tier: "C", Score: "14" },
		],
	})

afterEach(cleanup)

/** Mounts the whole panel (the subsections share one model) with the given
 *  channels mapped, and opens the subsection under test. */
const mount = (
	mapped: Partial<Encodings>,
	open: string | null,
	legend: Partial<LegendConfig> = {}
) => {
	const store = installInMemoryLocalStorage()
	const encodings = { ...emptyEncodings(), ...mapped }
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
		s.set(currentLegendConfigAtom, legendCfg)
	}
	const utils = render(
		<TestProvider initializeState={init}>
			<LegendPanel />
		</TestProvider>
	)
	const openSection = (title: string) => fireEvent.click(utils.getByText(title))
	if (open) openSection(open)
	const cfg = () => (snap as TestStore | null)?.get(currentLegendConfigAtom)
	const input = (label: string) => utils.getByLabelText(label) as HTMLInputElement
	/** The "reset" link in the nearest row around `el`. */
	const resetBeside = (el: HTMLElement): HTMLElement => {
		for (let node = el.parentElement; node; node = node.parentElement) {
			const reset = within(node).queryByText("reset")
			if (reset) return reset
		}
		throw new Error("no reset link beside the control")
	}
	return { ...utils, cfg, input, openSection, resetBeside }
}

describe("LegendPanel — Legends shown", () => {
	it("lists a checkbox per mapped legend channel, checked", () => {
		const { getByLabelText, queryByLabelText } = mount(
			{ hue: { field: "Tier" }, pattern: { field: "Score" } },
			"Legends shown"
		)
		expect((getByLabelText("Color") as HTMLInputElement).checked).toBe(true)
		expect((getByLabelText("Pattern") as HTMLInputElement).checked).toBe(true)
		expect(queryByLabelText("Shape")).toBeNull()
	})

	it("unchecking a channel hides its legend; hiding the last one drops the legend's own subsections", () => {
		const { getByLabelText, queryByText, cfg } = mount({ hue: { field: "Tier" } }, "Legends shown")
		expect(queryByText("Position and arrangement")).toBeTruthy()
		fireEvent.click(getByLabelText("Color"))
		expect(cfg()?.hidden?.hue).toBe(true)
		expect(queryByText("Position and arrangement")).toBeNull()
		expect(queryByText("Box")).toBeNull()
		expect(queryByText("Legend text")).toBeNull()
	})

	it("offers the combine toggle only when two legend channels share a variable", () => {
		const alone = mount({ hue: { field: "Tier" } }, "Legends shown")
		expect(alone.queryByLabelText("Combine legends with same variables")).toBeNull()
		cleanup()
		const shared = mount(
			{ hue: { field: "Tier" }, pattern: { field: "Tier" } },
			"Legends shown"
		)
		const combine = shared.getByLabelText(
			"Combine legends with same variables"
		) as HTMLInputElement
		expect(combine.checked).toBe(true)
		fireEvent.click(combine)
		expect(shared.cfg()?.combineSameVariable).toBe(false)
	})

	it("orders the legends with each row's arrows, once there is more than one", () => {
		const alone = mount({ hue: { field: "Tier" } }, "Legends shown")
		expect(alone.queryByLabelText("Move Color up")).toBeNull()
		cleanup()
		const { getByLabelText, container, cfg } = mount(
			{ hue: { field: "Tier" }, pattern: { field: "Score" } },
			"Legends shown"
		)
		const rows = () =>
			[...container.querySelectorAll("[data-legend-shown-row]")].map((el) =>
				el.getAttribute("data-legend-shown-row")
			)
		expect(rows()).toEqual(["hue", "pattern"])
		expect((getByLabelText("Move Color up") as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(getByLabelText("Move Pattern up"))
		expect(cfg()?.order).toEqual(["pattern", "hue"])
		expect(rows()).toEqual(["pattern", "hue"])
		// Back to the automatic order: nothing stays stored.
		fireEvent.click(getByLabelText("Move Pattern down"))
		expect(cfg()?.order).toBeUndefined()
	})

	it("lists a combined legend as one row whose box shows or hides the whole legend", () => {
		const { getByLabelText, queryByLabelText, cfg } = mount(
			{ hue: { field: "Tier" }, shape: { field: "Tier" } },
			"Legends shown"
		)
		const row = getByLabelText("Color · Shape") as HTMLInputElement
		expect(row.checked).toBe(true)
		expect(queryByLabelText("Color")).toBeNull()
		expect(queryByLabelText("Shape")).toBeNull()
		fireEvent.click(row)
		expect(cfg()?.hidden).toMatchObject({ hue: true, shape: true })
		fireEvent.click(getByLabelText("Color · Shape"))
		expect(cfg()?.hidden?.hue).toBeUndefined()
		expect(cfg()?.hidden?.shape).toBeUndefined()
	})

	it("opens a combined legend to a checkbox per part; one switched off shows a dash and is struck through", () => {
		const { getByLabelText, queryByLabelText, container, cfg } = mount(
			{ hue: { field: "Tier" }, shape: { field: "Tier" } },
			"Legends shown"
		)
		const chevron = getByLabelText("Parts of Color · Shape")
		expect(chevron.getAttribute("aria-expanded")).toBe("false")
		fireEvent.click(chevron)
		expect(chevron.getAttribute("aria-expanded")).toBe("true")
		fireEvent.click(getByLabelText("Shape"))
		expect(cfg()?.hidden?.shape).toBe(true)
		expect(cfg()?.hidden?.hue).toBeUndefined()
		const row = getByLabelText("Color · Shape") as HTMLInputElement
		expect(row.checked).toBe(false)
		expect(row.indeterminate).toBe(true)
		const struck = container.querySelector('[data-legend-shown-row="hue"] s')
		expect(struck?.textContent).toBe("Shape")
		// From the dash, the legend's box shows every part again.
		fireEvent.click(row)
		expect(cfg()?.hidden?.shape).toBeUndefined()
		expect((getByLabelText("Color · Shape") as HTMLInputElement).indeterminate).toBe(false)
		// Closed again: the parts' boxes go.
		fireEvent.click(chevron)
		expect(queryByLabelText("Shape")).toBeNull()
	})

	it("moves a combined legend whole; without combining, each encoding is its own row again", () => {
		const { getByLabelText, container, cfg } = mount(
			{ hue: { field: "Tier" }, shape: { field: "Tier" }, pattern: { field: "Score" } },
			"Legends shown"
		)
		const rows = () =>
			[...container.querySelectorAll("[data-legend-shown-row]")].map((el) =>
				el.getAttribute("data-legend-shown-row")
			)
		expect(rows()).toEqual(["hue", "pattern"])
		fireEvent.click(getByLabelText("Move Pattern up"))
		expect(cfg()?.order).toEqual(["pattern", "hue", "shape"])
		expect(rows()).toEqual(["pattern", "hue"])
		// Not combining: a row per encoding, the parts where their legend was.
		fireEvent.click(getByLabelText("Combine legends with same variables"))
		expect(rows()).toEqual(["pattern", "hue", "shape"])
		expect(getByLabelText("Move Shape up")).toBeTruthy()
	})

	it("formats legends separately: one sub-heading per legend under Position and arrangement and Box", () => {
		const alone = mount({ hue: { field: "Tier" } }, "Legends shown")
		expect(alone.queryByLabelText("Format legends separately")).toBeNull()
		cleanup()
		const { getByLabelText, getByText, getAllByText, queryByLabelText, openSection, cfg } = mount(
			{ hue: { field: "Tier" }, pattern: { field: "Score" } },
			"Legends shown"
		)
		const separate = getByLabelText("Format legends separately") as HTMLInputElement
		expect(separate.checked).toBe(false)
		// Unchecked: the one shared box's controls.
		openSection("Position and arrangement")
		expect(queryByLabelText("Position")).toBeTruthy()
		fireEvent.click(separate)
		expect(cfg()?.separate).toBe(true)
		// Checked: a closed sub-heading per legend, in both subsections.
		expect(queryByLabelText("Position")).toBeNull()
		openSection("Box")
		expect(getAllByText("Color")).toHaveLength(3)
		expect(getAllByText("Pattern")).toHaveLength(3)
		// The first "Pattern" after the row label is Position and arrangement's.
		fireEvent.click(getAllByText("Pattern")[1] as HTMLElement)
		fireEvent.change(getByLabelText("Position"), { target: { value: "bottom" } })
		expect(cfg()?.perLegend?.pattern).toMatchObject({ position: "bottom" })
		expect(cfg()?.perLegend?.hue).toBeUndefined()
		expect(cfg()?.position).toBe("right")
		expect(getByText("Position and arrangement")).toBeTruthy()
	})
})
