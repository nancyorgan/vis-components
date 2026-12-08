import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { buildDataset as buildDatasetFixture } from "../../../../testSupport/fixtures"
import { afterEach, describe, expect, it } from "vitest"
import {
	DEFAULT_LABELS_CONFIG,
	DEFAULT_LEGEND_CONFIG,
	type LabelsConfig,
	type LegendConfig,
} from "../../lib/labelsConfig"
import { emptyEncodings, type Dataset, type Encodings } from "../../lib/types"
import { currentLabelsAtom, currentLegendConfigAtom } from "../../store/atoms"

import { LegendPanel } from "./LegendPanel"

/** "Legend text" (Legend panel, below Position and arrangement): font family /
 *  color / size / weight / style + alignment for the labels beside each
 *  swatch. Sparse — blank fields inherit the theme's legend-text defaults,
 *  which the controls surface as their placeholders. */

const DATASET_ID = "ds-legendpanel-text"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "tiers",
		filename: "tiers.csv",
		fields: [
			{ name: "Tier", inferredType: "categorical" },
			{ name: "Score", inferredType: "quantitative" },
		],
		rows: [
			{ Tier: "A", Score: "0" },
			{ Tier: "B", Score: "7" },
		],
	})

/** A theme whose legend-text slot differs from the shared body text, so the
 *  tests can tell which rung of the fallback chain the panel reads. */
const labelsWithLegendText = (): LabelsConfig => ({
	...DEFAULT_LABELS_CONFIG,
	baseFont: {
		...DEFAULT_LABELS_CONFIG.baseFont,
		text: {
			...DEFAULT_LABELS_CONFIG.baseFont.text,
			family: "system-ui, sans-serif",
			size: 12,
			color: "#111111",
			legendSize: 10,
			legendColor: "#0000aa",
			legendWeight: 600,
			legendFamily: "Inter, system-ui, sans-serif",
		},
	},
})

afterEach(cleanup)

const mount = (
	legend: Partial<LegendConfig> = {},
	text: Partial<LabelsConfig["baseFont"]["text"]> = {},
	mapped: Partial<Encodings> = { hue: { field: "Tier" } }
) => {
	const store = installInMemoryLocalStorage()
	const encodings = { ...emptyEncodings(), ...mapped }
	const legendCfg: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...legend }
	const base = labelsWithLegendText()
	const labels: LabelsConfig = {
		...base,
		baseFont: { ...base.baseFont, text: { ...base.baseFont.text, ...text } },
	}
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
		s.set(currentLabelsAtom, labels)
	}
	const utils = render(
		<TestProvider initializeState={init}>
			<LegendPanel />
		</TestProvider>
	)
	// Subsections start collapsed — open "Legend text".
	fireEvent.click(within(utils.container).getByText("Legend text"))
	const cfg = () => (snap as TestStore | null)?.get(currentLegendConfigAtom)
	return { ...utils, cfg }
}

describe("LegendPanel — Legend text", () => {
	it("sits after Position and arrangement and its Box subsection", () => {
		const { container } = mount()
		const text = container.textContent ?? ""
		expect(text.indexOf("Position and arrangement")).toBeLessThan(text.indexOf("Box"))
		expect(text.indexOf("Box")).toBeLessThan(text.indexOf("Legend text"))
	})

	it("starts blank, showing the theme's legend-text defaults as the inherited values", () => {
		const utils = mount()
		const size = utils.getByLabelText("Size") as HTMLInputElement
		expect(size.value).toBe("")
		expect(size.placeholder).toBe("10")
		// Family / Weight name what they inherit in their "(…)" entry.
		const family = utils.getByLabelText("Family") as HTMLSelectElement
		expect(family.value).toBe("")
		expect(family.options[0].text).toBe("(Inter)")
		const weight = utils.getByLabelText("Weight") as HTMLSelectElement
		expect(weight.value).toBe("")
		expect(weight.options[0].text).toBe("(Semibold)")
		// The color swatch previews the inherited legend color.
		// The Color row is a ColorInput: its <label> names the swatch "Color".
		const swatch = utils.getByLabelText("Color") as HTMLButtonElement
		expect(swatch.tagName).toBe("BUTTON")
		expect(swatch.dataset.color).toBe("#0000aa")
	})

	it("size, family, weight and color write into the sparse textFont override", () => {
		const utils = mount()
		fireEvent.change(utils.getByLabelText("Size"), { target: { value: "16" } })
		expect(utils.cfg()?.textFont).toEqual({ size: 16 })
		fireEvent.change(utils.getByLabelText("Family"), {
			target: { value: "Georgia, 'Times New Roman', serif" },
		})
		fireEvent.change(utils.getByLabelText("Weight"), { target: { value: "700" } })
		// The swatch opens the picker popover; its hex field commits the pick.
		fireEvent.click(utils.getByLabelText("Color"))
		fireEvent.change(document.body.querySelector('input[aria-label="Hex code"]')!, {
			target: { value: "#ff0000" },
		})
		expect(utils.cfg()?.textFont).toEqual({
			size: 16,
			family: "Georgia, 'Times New Roman', serif",
			weight: 700,
			// ColorInput normalizes swatch picks to uppercase hex.
			color: "#FF0000",
		})
	})

	it("a size reset drops just that field, leaving the rest of the override", () => {
		const utils = mount({ textFont: { size: 16, color: "#ff0000" } })
		const size = utils.getByLabelText("Size") as HTMLInputElement
		expect(size.value).toBe("16")
		// Both Size and Color are overridden here, so each shows its own
		// "reset" — pick the one sharing a row with the Size input.
		const sizeReset = utils
			.getAllByText("reset")
			.find((b) => b.parentElement?.contains(size))
		fireEvent.click(sizeReset as HTMLElement)
		expect(utils.cfg()?.textFont).toEqual({ color: "#ff0000" })
	})

	it("clearing the last overridden field leaves no stale keys behind", () => {
		const utils = mount({ textFont: { size: 16 } })
		const size = utils.getByLabelText("Size") as HTMLInputElement
		// NumberInput's clear path writes the field back as `undefined`; the
		// panel strips it so the subsection's "changed" dot goes out too.
		fireEvent.change(size, { target: { value: "" } })
		expect(utils.cfg()?.textFont).toEqual({})
		expect(Object.keys(utils.cfg()?.textFont ?? {})).toHaveLength(0)
	})

	it("alignment stores center / right and clears back to null on left", () => {
		const utils = mount()
		fireEvent.click(utils.getByLabelText("Center"))
		expect(utils.cfg()?.textAlign).toBe("center")
		fireEvent.click(utils.getByLabelText("Align right"))
		expect(utils.cfg()?.textAlign).toBe("right")
		// Left IS the historical layout, so it clears rather than storing.
		fireEvent.click(utils.getByLabelText("Align left"))
		expect(utils.cfg()?.textAlign).toBeNull()
	})

	it("formatted separately: a sub-heading per legend, each writing its own text over the shared", () => {
		const utils = mount(
			{ separate: true, textFont: { size: 14 }, textAlign: "center" },
			{},
			{ hue: { field: "Tier" }, pattern: { field: "Score" } }
		)
		// The shared controls give way to a closed sub-heading per legend.
		expect(utils.queryByLabelText("Size")).toBeNull()
		expect(utils.getByText("Color")).toBeTruthy()
		fireEvent.click(utils.getByText("Pattern"))
		// The legend's blank fields show the shared font it follows.
		const size = utils.getByLabelText("Size") as HTMLInputElement
		expect(size.value).toBe("")
		expect(size.placeholder).toBe("14")
		fireEvent.change(size, { target: { value: "18" } })
		fireEvent.click(utils.getByLabelText("Align right"))
		expect(utils.cfg()?.perLegend?.pattern).toEqual({
			textFont: { size: 18 },
			textAlign: "right",
		})
		// The shared settings and the other legend are untouched.
		expect(utils.cfg()?.textFont).toEqual({ size: 14 })
		expect(utils.cfg()?.textAlign).toBe("center")
		expect(utils.cfg()?.perLegend?.hue).toBeUndefined()
	})

	it("Style toggles show the theme's legend italic / underline, and a click overrides it", () => {
		const utils = mount({}, { legendItalic: true, underline: true, legendUnderline: false })
		const italic = utils.getByLabelText("Italic")
		const underline = utils.getByLabelText("Underline")
		expect(italic.getAttribute("aria-pressed")).toBe("true")
		// The legend slot's `false` beats the shared text font's underline.
		expect(underline.getAttribute("aria-pressed")).toBe("false")
		// Turning the inherited italic off stores the override.
		fireEvent.click(italic)
		expect(utils.cfg()?.textFont).toEqual({ italic: false })
	})
})
