import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { buildDataset as buildDatasetFixture } from "../../../../../testSupport/fixtures"
import { DEFAULT_LEGEND_CONFIG, type LegendConfig } from "../../../lib/labelsConfig"
import { emptyEncodings, type Dataset, type Encodings } from "../../../lib/types"
import { currentLegendConfigAtom } from "../../../store/atoms"

import { LegendPanel } from "../LegendPanel"

const DATASET_ID = "ds-legend-swatches"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "scores",
		filename: "scores.csv",
		fields: [
			{ name: "Tier", inferredType: "categorical" },
			{ name: "Kind", inferredType: "categorical" },
			{ name: "Score", inferredType: "quantitative" },
		],
		rows: [
			{ Tier: "A", Kind: "x", Score: "0" },
			{ Tier: "B", Kind: "y", Score: "7" },
			{ Tier: "C", Kind: "x", Score: "14" },
		],
	})

afterEach(cleanup)

/** A legend's stored swatch setting, on whichever element holds it
 *  (`LegendConfig.swatchGroups[key][element]`). */
const stored = (cfg: LegendConfig | undefined, key: string, prop: string): unknown => {
	const groups = cfg?.swatchGroups?.[key] ?? {}
	for (const g of Object.values(groups)) if (g && prop in g) return (g as Record<string, unknown>)[prop]
	return undefined
}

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
	/** The sub-headings inside the open "Swatch" subsection, in order
	 *  (untitled entries are the swatch shape pickers' own disclosures). */
	const swatchHeadings = (): string[] => {
		const swatch = utils.getByText(/^Swatch(es)?$/).closest(".vc-jump-target") as HTMLElement
		return [...swatch.querySelectorAll("button[aria-expanded]")]
			.slice(1)
			.map((b) => b.textContent?.trim() ?? "")
			.filter((t) => t !== "")
	}
	return { ...utils, cfg, input, openSection, resetBeside, swatchHeadings }
}

describe("LegendPanel — swatch subsections", () => {
	it("one legend: Swatch (singular) opens straight onto its rows, with no sub-heading", () => {
		const { input, swatchHeadings } = mount({ hue: { field: "Tier" } }, "Swatch")
		expect(swatchHeadings()).toEqual([])
		expect(input("Swatch size")).toBeTruthy()
	})

	it("several legends: one sub-heading each under Swatches, in the legends' order", () => {
		const mapped = { hue: { field: "Tier" }, pattern: { field: "Kind" } }
		const { swatchHeadings, queryByLabelText, openSection, input, unmount } = mount(mapped, "Swatches")
		expect(swatchHeadings()).toEqual(["Color", "Pattern"])
		// Closed until opened, as Box's per-legend sub-headings are.
		expect(queryByLabelText("Swatch size")).toBeNull()
		openSection("Pattern")
		expect(input("Swatch size")).toBeTruthy()
		unmount()
		// The "Legends shown" arrows' order is the sub-headings' order too.
		const moved = mount(mapped, "Swatches", { order: ["pattern", "hue"] })
		expect(moved.swatchHeadings()).toEqual(["Pattern", "Color"])
	})

	it("a categorical Color legend gets the Color swatch rows; size is sparse against the theme", () => {
		const { input, cfg, resetBeside } = mount({ hue: { field: "Tier" } }, "Swatch")
		const themeSize = Number(input("Swatch size").value)
		fireEvent.change(input("Swatch size"), { target: { value: String(themeSize + 4) } })
		expect(stored(cfg(), "hue", "size")).toBe(themeSize + 4)
		fireEvent.click(resetBeside(input("Swatch size")))
		expect(stored(cfg(), "hue", "size")).toBeUndefined()
	})

	it("Outline thickness on a Color swatch stores per section and resets", () => {
		const { input, resetBeside } = mount({ hue: { field: "Tier" } }, "Swatch")
		const auto = input("Outline thickness").value
		fireEvent.change(input("Outline thickness"), { target: { value: "3" } })
		expect(input("Outline thickness").value).toBe("3")
		fireEvent.click(resetBeside(input("Outline thickness")))
		expect(input("Outline thickness").value).toBe(auto)
	})

	it("channels sharing a variable fold into one sub-heading named for both", () => {
		const { swatchHeadings } = mount(
			{ hue: { field: "Tier" }, pattern: { field: "Tier" }, shape: { field: "Kind" } },
			"Swatches"
		)
		expect(swatchHeadings()).toEqual(["Color · Pattern", "Shape"])
	})

	it("a standalone Pattern legend offers the tile Background and Pattern color, each resettable", () => {
		const { getByText, cfg, getAllByText, resetBeside } = mount(
			{ pattern: { field: "Tier" } },
			"Swatch",
			{ patternLegendBgColor: "#123456", patternLegendInkColor: "#654321" }
		)
		expect(getByText("Background")).toBeTruthy()
		expect(getByText("Pattern color")).toBeTruthy()
		fireEvent.click(resetBeside(getByText("Background")))
		expect(cfg()?.patternLegendBgColor).toBeNull()
		expect(cfg()?.patternLegendInkColor).toBe("#654321")
		fireEvent.click(resetBeside(getByText("Pattern color")))
		expect(cfg()?.patternLegendInkColor).toBeNull()
		expect(getAllByText("Background")).toHaveLength(1)
	})

	it("a quantitative Size legend gets the Size swatch rows with its outline and break rows", () => {
		const { input, getByText, cfg, resetBeside } = mount(
			{ area: { field: "Score" } },
			"Swatch",
			// Size starts hidden in some chart modes; show it explicitly.
			{ hidden: { area: false } }
		)
		expect(getByText("Swatch shape")).toBeTruthy()
		// Stored under the Size legend's own key, never the old shared field.
		fireEvent.change(input("Outline thickness"), { target: { value: "2" } })
		expect(stored(cfg(), "area", "outlineWidth")).toBe(2)
		expect(cfg()?.auxLegendSwatchStrokeWidth ?? null).toBeNull()
		fireEvent.click(resetBeside(input("Outline thickness")))
		expect(stored(cfg(), "area", "outlineWidth")).toBeUndefined()
		// The Size legend draws at least 3 stops; its breaks live here, not
		// under Label format.
		expect(Number(input("Swatches").value)).toBeGreaterThanOrEqual(3)
		fireEvent.change(input("Swatches"), { target: { value: "5" } })
		expect(cfg()?.channels?.area?.breaks).toHaveLength(5)
	})

	it("each legend's Swatch color is its own: stored under its key, the old shared color its fallback", () => {
		const { getByText, cfg, resetBeside } = mount(
			{ area: { field: "Score" } },
			"Swatch",
			{ hidden: { area: false }, auxLegendSwatchColor: "#ff0000" }
		)
		const hex = () =>
			getByText("Swatch color").closest("div")?.parentElement?.querySelector("input[type=text]") as HTMLInputElement
		// The saved chart's old shared color still shows, as the stored value.
		expect(hex().value.toLowerCase()).toBe("#ff0000")
		// Reset: back to the legend's default, past the old field — which is
		// never written.
		fireEvent.click(resetBeside(getByText("Swatch color")))
		expect(stored(cfg(), "area", "color")).toBeNull()
		expect(cfg()?.auxLegendSwatchColor).toBe("#ff0000")
		expect(hex().value).toBe("")
	})

	it("Length alone is a line swatch: a color, but no shape or outline rows", () => {
		const { getByText, queryByText, queryByLabelText } = mount(
			{ length: { field: "Score" } },
			"Swatch"
		)
		expect(getByText("Swatch color")).toBeTruthy()
		expect(queryByText("Swatch shape")).toBeNull()
		expect(queryByLabelText("Outline thickness")).toBeNull()
	})

	it("the Shape legend gets its own swatch rows; outline thickness stores and resets", () => {
		const { input, cfg, resetBeside } = mount({ shape: { field: "Tier" } }, "Swatch")
		expect(input("Outline thickness").value).toBe("1")
		fireEvent.change(input("Outline thickness"), { target: { value: "2.5" } })
		expect(stored(cfg(), "shape", "outlineWidth")).toBe(2.5)
		expect(cfg()?.shapeLegendStrokeWidth ?? null).toBeNull()
		fireEvent.click(resetBeside(input("Outline thickness")))
		expect(stored(cfg(), "shape", "outlineWidth")).toBeUndefined()
		fireEvent.change(input("Swatch size"), { target: { value: "11" } })
		expect(stored(cfg(), "shape", "size")).toBe(11)
	})

	it("Size on the Shape variable folds into one Shape · Size sub-heading, which drops the swatch size", () => {
		// A scatter: its points draw the Shape legend.
		const { swatchHeadings, openSection, queryByLabelText } = mount(
			{
				x: { field: "Score" },
				y: { field: "Score" },
				shape: { field: "Tier" },
				area: { field: "Tier" },
				pattern: { field: "Kind" },
			},
			"Swatches",
			{ hidden: { area: false } }
		)
		expect(swatchHeadings()).toContain("Shape · Size")
		expect(swatchHeadings()).not.toContain("Size")
		openSection("Shape · Size")
		// The pattern sub-heading is still closed, so any Swatch size row
		// would be the Shape · Size one.
		expect(queryByLabelText("Swatch size")).toBeNull()
	})
})
