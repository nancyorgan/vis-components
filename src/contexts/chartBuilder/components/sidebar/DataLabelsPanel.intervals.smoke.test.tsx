import { cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { buildDataset } from "../../../../testSupport/fixtures"

import {
	DEFAULT_DATA_LABELS_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type DataLabelsConfig,
	type IntervalPair,
	type StoredIntervalDrawAs,
} from "../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../../lib/labelsConfig"
import {
	emptyDataLabelsEncodings,
	emptyEncodings,
	type DataLabelsEncodings,
	type Encodings,
	type FieldType,
} from "../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDataLabelsConfigAtom,
	currentDataLabelsEncodingsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "../../store/atoms"

import { DataLabelsPanel } from "./DataLabelsPanel"

/** The Data Labels panel on a chart's intervals: nothing new to learn — the
 *  bars' Placement pair (worded for marks), the measure row reading "Its own
 *  value", the ± bounds offered like Bar total, and a line when a label has
 *  no position. */

const DATASET_ID = "ds-interval-label-panel"

const mountPanel = (opts: {
	fields: Record<string, FieldType>
	encodings: Partial<Record<keyof Encodings, string>>
	pairs?: Array<[string, string]>
	drawAs?: StoredIntervalDrawAs
	labels: Partial<DataLabelsEncodings>
	cfg?: Partial<DataLabelsConfig>
}) => {
	installInMemoryLocalStorage()
	const encodings = emptyEncodings()
	for (const [ch, field] of Object.entries(opts.encodings))
		encodings[ch as keyof Encodings] = { field: field ?? null }
	const ds = buildDataset({
		id: DATASET_ID,
		name: "iv",
		fields: Object.entries(opts.fields).map(([name, inferredType]) => ({ name, inferredType })),
		rows: [Object.fromEntries(Object.keys(opts.fields).map((f, i) => [f, String(10 + i)]))],
	})
	const configs: ChannelConfigs = {
		...EMPTY_CHANNEL_CONFIGS,
		...(opts.pairs
			? {
					interval: {
						pairs: opts.pairs.map(([from, to]): IntervalPair => ({ from, to })),
						...(opts.drawAs ? { drawAs: opts.drawAs } : {}),
					},
				}
			: {}),
	}
	let snapRef: TestStore | null = null
	const init = (snap: TestStore) => {
		snapRef = snap
		snap.set(loadedDatasetsAtom, { [DATASET_ID]: ds })
		snap.set(currentDatasetIdAtom, DATASET_ID)
		snap.set(previewVersionIdAtom, null)
		snap.set(currentEncodingsAtom, encodings)
		snap.set(currentChannelConfigsAtom, configs)
		snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
		snap.set(currentDataLabelsConfigAtom, { ...DEFAULT_DATA_LABELS_CONFIG, ...opts.cfg })
		snap.set(currentDataLabelsEncodingsAtom, { ...emptyDataLabelsEncodings(), ...opts.labels })
		snap.set(currentFieldOverridesAtom, {})
		snap.set(currentFieldLevelOrdersAtom, {})
	}
	const { container } = render(
		<TestProvider initializeState={init}>
			<DataLabelsPanel />
		</TestProvider>
	)
	return {
		container,
		readCfg: () => snapRef!.get(currentDataLabelsConfigAtom),
		readEncodings: () => snapRef!.get(currentDataLabelsEncodingsAtom),
	}
}

afterEach(cleanup)

const selectFor = (c: HTMLElement, label: string) => {
	const lbl = [...c.querySelectorAll("label")].find((l) => l.textContent?.trim() === label)
	const id = lbl?.getAttribute("for")
	return id ? c.querySelector<HTMLSelectElement>(`select[id="${CSS.escape(id)}"]`) : null
}
const optionLabels = (sel: HTMLSelectElement | null) =>
	[...(sel?.options ?? [])].map((o) => o.textContent)
const shownLabel = (sel: HTMLSelectElement | null) =>
	sel ? sel.options[sel.selectedIndex]?.textContent : null
const header = (c: HTMLElement, title: string) =>
	[...c.querySelectorAll<HTMLButtonElement>("button")].find(
		(b) => b.getAttribute("aria-expanded") !== null && b.textContent?.trim() === title
	) ?? null
const expand = (c: HTMLElement, title: string) => {
	const h = header(c, title)
	expect(h, `subsection "${title}"`).not.toBeNull()
	if (h!.getAttribute("aria-expanded") !== "true") fireEvent.click(h!)
}
const hasDot = (c: HTMLElement, title: string) =>
	header(c, title)?.querySelector('[data-tip="customized-dot"]') != null
const alignShown = (c: HTMLElement) =>
	[...c.querySelectorAll("span")].some((s) => s.textContent?.trim() === "Align")

const CI = {
	fields: {
		clinic: "categorical",
		rate: "quantitative",
		lo: "quantitative",
		hi: "quantitative",
	} as Record<string, FieldType>,
	encodings: { x: "clinic", y: "rate" },
	pairs: [["lo", "hi"]] as Array<[string, string]>,
}

describe("Data Labels panel — on a chart's intervals", () => {
	it("the untouched measure row reads 'Its own value', stores nothing, and lists no measure", () => {
		const { container, readEncodings } = mountPanel({ ...CI, labels: { value: { field: "hi" } } })
		const y = selectFor(container, "Y position")
		expect(shownLabel(y)).toBe("Its own value")
		expect(optionLabels(y)).not.toContain("rate")
		expect(readEncodings().y).toEqual({ field: null })
		// Another variable overrides, as on any chart; "Its own value" clears it.
		fireEvent.change(y!, { target: { value: "hi" } })
		expect(readEncodings().y).toEqual({ field: "hi" })
		expect(shownLabel(selectFor(container, "Y position"))).toBe("hi")
		fireEvent.change(selectFor(container, "Y position")!, { target: { value: "__own_value__" } })
		expect(readEncodings().y).toEqual({ field: null })
		// The category row is an ordinary row.
		expect(shownLabel(selectFor(container, "X position"))).toBe("clinic")
	})

	it("the program-stored measure reads as untouched too", () => {
		const { container } = mountPanel({
			...CI,
			labels: { y: { field: "rate" }, value: { field: "hi" } },
		})
		expect(shownLabel(selectFor(container, "Y position"))).toBe("Its own value")
	})

	it("offers the Placement pair, worded for marks, with no 'near base'", () => {
		const { container, readCfg } = mountPanel({ ...CI, labels: { value: { field: "hi" } } })
		expand(container, "Position and alignment")
		const vertical = selectFor(container, "Vertical")
		const horizontal = selectFor(container, "Horizontal")
		expect(optionLabels(vertical)).toEqual([
			"On its value (default)",
			"Inside the end",
			"Outside the end",
		])
		expect(optionLabels(horizontal)).toEqual([
			"Centered on the mark (default)",
			"Left of the mark",
			"Right of the mark",
		])
		expect(hasDot(container, "Position and alignment")).toBe(false)
		fireEvent.change(vertical!, { target: { value: "outside-end" } })
		expect(readCfg().barLabelPosition).toBe("outside-end")
		expect(hasDot(container, "Position and alignment")).toBe(true)
		// Past a vertical end the Align control still applies…
		expect(alignShown(container)).toBe(true)
		// …beside the mark it hangs the text, so Align hides — as on bars.
		fireEvent.change(selectFor(container, "Horizontal")!, { target: { value: "after" } })
		expect(readCfg().barLabelSide).toBe("after")
		expect(alignShown(container)).toBe(false)
	})

	it("a leftover 'inside, near base' reads as on its value", () => {
		const { container } = mountPanel({
			...CI,
			labels: { value: { field: "hi" } },
			cfg: { barLabelPosition: "inside-base" },
		})
		expand(container, "Position and alignment")
		expect(selectFor(container, "Vertical")?.value).toBe("center")
		expect(hasDot(container, "Position and alignment")).toBe(false)
	})

	it("horizontal: the pair swaps, and Outside the end hides Align", () => {
		const { container } = mountPanel({
			...CI,
			encodings: { y: "clinic", x: "rate" },
			labels: { value: { field: "hi" } },
			cfg: { barLabelPosition: "outside-end" },
		})
		expand(container, "Position and alignment")
		expect(optionLabels(selectFor(container, "Vertical"))).toEqual([
			"Centered on the mark (default)",
			"Above the mark",
			"Below the mark",
		])
		expect(shownLabel(selectFor(container, "Horizontal"))).toBe("Outside the end")
		expect(alignShown(container)).toBe(false)
		// X is the measure row here.
		expect(shownLabel(selectFor(container, "X position"))).toBe("Its own value")
	})

	it("each label of Multiple variables… gets its own Placement", () => {
		const { container, readCfg } = mountPanel({
			...CI,
			labels: { value: { field: null, multiField: true, fields: ["lo", "hi"] } },
			cfg: {
				composedLabels: [
					{ id: "lo", template: "{lo}" },
					{ id: "hi", template: "{hi}" },
				],
			},
		})
		expand(container, "Position and alignment")
		expand(container, "lo")
		fireEvent.change(selectFor(container, "Vertical")!, { target: { value: "outside-end" } })
		expect(readCfg().fieldBarPlacements).toEqual({ lo: { position: "outside-end" } })
	})

	it("an ordinary scatter has no Placement and no 'Its own value'", () => {
		const { container } = mountPanel({
			fields: { a: "quantitative", b: "quantitative" },
			encodings: { x: "a", y: "b" },
			labels: { value: { field: "b" } },
		})
		expand(container, "Position and alignment")
		expect(selectFor(container, "Vertical")).toBeNull()
		expect(shownLabel(selectFor(container, "Y position"))).toBe("b")
		expect(optionLabels(selectFor(container, "Y position"))).not.toContain("Its own value")
	})
})

describe("Data Labels panel — the ± variable's bounds", () => {
	const PM = {
		fields: { clinic: "categorical", score: "quantitative", margin: "quantitative" } as Record<
			string,
			FieldType
		>,
		encodings: { x: "clinic", y: "score", interval: "margin" },
	}
	it("Value offers 'score low' / 'score high', named from the measure", () => {
		const { container } = mountPanel({ ...PM, labels: {} })
		const opts = optionLabels(selectFor(container, "Value"))
		expect(opts).toEqual(expect.arrayContaining(["score low", "score high"]))
		expect(opts).not.toContain("Low")
		expect(opts).not.toContain("High")
	})
	it("…and the Multiple variables… checklist lists them; a check adds its own label", () => {
		const { container, readCfg, readEncodings } = mountPanel({
			...PM,
			labels: { value: { field: null, multiField: true, fields: [] } },
		})
		fireEvent.click(container.querySelector('button[aria-label="Toggle settings for Value"]')!)
		const box = [...container.querySelectorAll("label")].find(
			(l) => l.textContent?.trim() === "score high"
		)
		expect(box).toBeDefined()
		fireEvent.click(container.querySelector<HTMLInputElement>(`#${CSS.escape(box!.htmlFor)}`)!)
		expect(readEncodings().value.fields).toEqual(["score high"])
		expect(readCfg().composedLabels).toEqual([{ id: "score high", template: "{score high}" }])
	})
	it("a column already named so wins: the computed bound isn't offered", () => {
		const { container } = mountPanel({
			...PM,
			fields: { ...PM.fields, "score low": "quantitative" },
			labels: {},
		})
		const opts = optionLabels(selectFor(container, "Value"))
		expect(opts.filter((o) => o === "score low")).toHaveLength(1)
		expect(opts).toContain("score high")
	})
	it("pairs offer no computed bounds", () => {
		const { container } = mountPanel({ ...CI, labels: {} })
		expect(optionLabels(selectFor(container, "Value")).some((o) => / (low|high)$/.test(o ?? ""))).toBe(
			false
		)
	})
})

describe("Data Labels panel — a label with no position says so", () => {
	const RANGE = {
		fields: { city: "categorical", tmin: "quantitative", tmax: "quantitative" } as Record<
			string,
			FieldType
		>,
		encodings: { x: "city" },
		pairs: [["tmin", "tmax"]] as Array<[string, string]>,
	}
	const NOTE = "Labels sit at the interval values they show"
	it("on x + interval, a label showing nothing plotted gets a line under the measure row", () => {
		const { container } = mountPanel({ ...RANGE, labels: { value: { field: "city" } } })
		expect(shownLabel(selectFor(container, "Y position"))).toBe("Its own value")
		expect(container.textContent).toContain(NOTE)
		expect(container.textContent).toContain("Y position names a variable")
	})
	it("no line while every label shows an interval value, or the row names a variable", () => {
		let { container } = mountPanel({ ...RANGE, labels: { value: { field: "tmax" } } })
		expect(container.textContent).not.toContain(NOTE)
		cleanup()
		;({ container } = mountPanel({
			...RANGE,
			labels: { y: { field: "tmax" }, value: { field: "city" } },
		}))
		expect(container.textContent).not.toContain(NOTE)
	})
	it("no line with a measure on the chart: the label sits on the point", () => {
		const { container } = mountPanel({ ...CI, labels: { value: { field: "clinic" } } })
		expect(container.textContent).not.toContain(NOTE)
	})
})
