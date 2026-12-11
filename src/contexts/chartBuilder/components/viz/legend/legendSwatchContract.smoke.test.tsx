import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { DEFAULT_CATEGORICAL_HUE_CONFIG, EMPTY_CHANNEL_CONFIGS, type ChannelConfigs } from "../../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG, DEFAULT_LEGEND_CONFIG, type LegendConfig } from "../../../lib/labelsConfig"
import { CATEGORICAL_HUE_PALETTE } from "../../../lib/scales"
import { emptyEncodings, type Encodings } from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentLegendConfigAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "../../../store/atoms"
import { LegendPanel } from "../../sidebar/LegendPanel"
import { Legend } from "../Legend"

/** THE swatch contract (APPLICATION.md §8, "Swatch"): a swatch is a small
 *  copy of what the chart draws for that level. For every chart below, with
 *  the Legend and the Legend panel mounted together:
 *
 *  - the panel's Swatch entries are exactly the drawn legends that have
 *    discrete swatches (an entry per drawn legend, keyed alike — or none
 *    where nothing is free to set);
 *  - every row an entry offers, in each element's group (Patch, Line,
 *    Point, Label), changes the drawn legend;
 *  - no row makes a property that tells the levels apart (form, fill,
 *    outline) the same for every level — what is encoded is never offered;
 *  - Outline color shows only while Outline thickness is above 0.
 *
 *  Add a chart here whenever a legend learns a new way to draw. */

const ID = "ds-swatch-contract"
const CATS = ["A", "B", "C", "D"]
const ROWS = CATS.flatMap((c, i) => [
	{ year: "2016", value: String(10 + i * 7), cat: c, other: i % 2 ? "x" : "y" },
	{ year: "2017", value: String(12 + i * 5), cat: c, other: i % 2 ? "x" : "y" },
])

const mount = (encodings: Partial<Encodings>, configs: Record<string, unknown>, legend: Partial<LegendConfig> = {}) => {
	installInMemoryLocalStorage()
	const init = (s: TestStore) => {
		s.set(loadedDatasetsAtom, {
			[ID]: buildDataset({
				id: ID,
				name: "d",
				fields: [
					{ name: "year", inferredType: "categorical" },
					{ name: "value", inferredType: "quantitative" },
					{ name: "cat", inferredType: "categorical" },
					{ name: "other", inferredType: "categorical" },
				],
				rows: ROWS,
			}),
		})
		s.set(currentDatasetIdAtom, ID)
		s.set(previewVersionIdAtom, null)
		s.set(currentEncodingsAtom, { ...emptyEncodings(), ...encodings })
		s.set(currentChannelConfigsAtom, {
			...EMPTY_CHANNEL_CONFIGS,
			categoricalPalette: [...CATEGORICAL_HUE_PALETTE],
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
			...configs,
		} as ChannelConfigs)
		s.set(currentFieldOverridesAtom, {})
		s.set(currentFieldLevelOrdersAtom, {})
		s.set(currentLabelsAtom, { ...DEFAULT_LABELS_CONFIG, legendTitles: {} })
		s.set(currentLegendConfigAtom, { ...DEFAULT_LEGEND_CONFIG, ...legend })
	}
	const { container } = render(
		<TestProvider initializeState={init}>
			<div data-contract-legend>
				<Legend />
			</div>
			<div data-contract-panel>
				<LegendPanel />
			</div>
		</TestProvider>
	)
	return container
}

/** One entry's swatch, read as its form, fill and outline. */
type Look = { form: string; fill: string; outline: string }
const lookOf = (label: Element): Look => {
	const row = label.parentElement as HTMLElement
	const form: string[] = []
	const fill: string[] = []
	const outline: string[] = []
	for (const e of row.querySelectorAll("*")) {
		if (e === label || label.contains(e)) continue
		const a = (n: string) => e.getAttribute(n) ?? ""
		const st = (e as HTMLElement).style
		// An svg's own box follows what it holds (a thicker stroke widens
		// it), so it isn't read as the swatch's form.
		const box = e.tagName.toLowerCase() === "svg" ? "" : `${a("width")}x${a("height")}:${st?.width}x${st?.height}`
		// A segment's own length and turn, and a shape's turn, are its form
		// (a thicker line's ends move in by its cap, which is no form).
		const turn = /rotate\([^)]*\)/.exec(a("transform"))?.[0] ?? ""
		form.push(`${e.tagName}:${a("d")}:${a("points")}:${a("r")}:${a("rx")}:${box}:${st?.borderRadius}:${a("data-vc-swatch-segment")}:${turn}`)
		fill.push(`${a("fill")}|${st?.backgroundColor ?? ""}`)
		outline.push(`${a("stroke")}|${a("stroke-width")}|${st?.borderColor ?? ""}|${st?.borderWidth ?? ""}`)
	}
	return { form: form.join(";"), fill: fill.join(";"), outline: outline.join(";") }
}

const legendRoot = (c: HTMLElement) => c.querySelector("[data-contract-legend]") as HTMLElement
/** The drawn sections with discrete swatches (an entry per level), by key. */
const drawnSections = (c: HTMLElement) =>
	[...legendRoot(c).querySelectorAll<HTMLElement>("[data-legend-section-key]")]
		.map((el) => ({
			key: el.dataset.legendSectionKey ?? "",
			looks: [...el.querySelectorAll("[data-legend-label]")].map(lookOf),
		}))
		.filter((s) => s.looks.length > 0)
const varies = (looks: Look[], k: keyof Look) => new Set(looks.map((l) => l[k])).size > 1

/** Which part of the swatch each row sets. */
const PART_OF: Record<string, keyof Look> = {
	"Swatch size": "form",
	"Line length": "form",
	"Swatch color": "fill",
	"Outline thickness": "outline",
	"Outline color": "outline",
}

/** Changes one row and reports a broken contract, or null. `erase`: also
 *  report a row that makes a property telling the levels apart uniform. */
const check = (c: HTMLElement, row: string, act: () => void, erase = true): string | null => {
	const before = drawnSections(c)
	const beforeHtml = legendRoot(c).innerHTML
	act()
	if (legendRoot(c).innerHTML === beforeHtml) return `${row} changes nothing`
	if (!erase) return null
	const after = drawnSections(c)
	const part = row.startsWith("Swatch shape") ? "form" : PART_OF[row]
	for (const b of before) {
		const a = after.find((s) => s.key === b.key)
		if (a && part && varies(b.looks, part) && !varies(a.looks, part))
			return `${row} erases the ${part} that tells "${b.key}"'s levels apart`
	}
	return null
}

/** Opens Swatch and every entry under it, by key. */
const openEntries = (panel: HTMLElement): Map<string, HTMLElement> => {
	const out = new Map<string, HTMLElement>()
	const swatch = within(panel).queryByText(/^Swatch(es)?$/)
	if (!swatch) return out
	fireEvent.click(swatch)
	for (const el of panel.querySelectorAll<HTMLElement>("[data-swatch-entry-key]")) {
		const header = el.querySelector<HTMLButtonElement>(":scope > div > div > button[aria-expanded='false']")
		if (header) fireEvent.click(header)
		out.set(el.dataset.swatchEntryKey ?? "", el)
	}
	return out
}

const numberInput = (root: HTMLElement, row: string) =>
	within(root).queryAllByLabelText(row).find((x): x is HTMLInputElement => x.tagName === "INPUT")
const colorButton = (root: HTMLElement, row: string) =>
	within(root).queryAllByLabelText(row).find((x) => x.tagName === "BUTTON")
const pickColor = (button: HTMLElement, hex: string) => {
	fireEvent.click(button)
	const input = document.querySelector<HTMLInputElement>('input[aria-label="Hex code"]')
	if (input) fireEvent.change(input, { target: { value: hex } })
	fireEvent.click(button)
}

/** A color no row holds yet: each pick differs from the last. */
let picks = 0
const nextColor = () => `#${((0x123456 + ++picks * 0x0a1b2c) & 0xffffff).toString(16).padStart(6, "0")}`

/** Changes every number and color row an entry offers, in turn. A number
 *  steps by `bump`, the other way where that would go below 0. */
const tryRows = (c: HTMLElement, root: HTMLElement, at: (p: string | null) => void, erase: boolean, bump: number) => {
	for (const row of ["Swatch size", "Line length", "Outline thickness"]) {
		const input = numberInput(root, row)
		const now = Number(input?.value || 0)
		// Line length clamps at its 4 px floor: it only steps up.
		const step = row === "Line length" ? Math.abs(bump) : bump
		const next = now + step < 0 ? now - step : now + step
		if (input) at(check(c, row, () => fireEvent.change(input, { target: { value: String(next) } }), erase))
	}
	for (const row of ["Swatch color", "Outline color"]) {
		const button = colorButton(root, row)
		if (button) at(check(c, row, () => pickColor(button, nextColor()), erase))
	}
}

/** Every way the contract can break on one chart. */
const contractBreaks = (
	encodings: Partial<Encodings>,
	configs: Record<string, unknown> = {},
	legend: Partial<LegendConfig> = {}
): string[] => {
	const c = mount(encodings, configs, legend)
	const panel = c.querySelector("[data-contract-panel]") as HTMLElement
	const problems: string[] = []
	const entries = openEntries(panel)
	const drawn = new Set(drawnSections(c).map((s) => s.key))
	for (const key of entries.keys())
		if (!drawn.has(key)) problems.push(`a Swatch entry "${key}" for a legend that isn't drawn`)
	for (const [key, entryRoot] of entries) {
		// Each element's rows on their own (Patch / Line / Point / Label):
		// rows of the same name sit in each.
		const groups = [...entryRoot.querySelectorAll<HTMLElement>("[data-swatch-group]")].map((g) => g.dataset.swatchGroup ?? null)
		for (const group of groups.length > 0 ? groups : [null]) {
		// The group as the panel draws it NOW: a pick can hide another group
		// (a patch drawn as a shape leaves out a point that only repeats it),
		// and one group left draws its rows with no group wrapper.
		const rootNow = (): HTMLElement | null => {
			if (group === null) return entryRoot
			const el = entryRoot.querySelector<HTMLElement>(`[data-swatch-group="${group}"]`)
			if (el) return el
			return entryRoot.querySelector("[data-swatch-group]") === null && entryRoot.isConnected ? entryRoot : null
		}
		const at = (p: string | null) => {
			if (p) problems.push(`"${key}"${group ? ` ${group}` : ""}: ${p}`)
		}
		const root = rootNow()
		if (!root) continue
		if (colorButton(root, "Outline color") && Number(numberInput(root, "Outline thickness")?.value ?? 1) === 0)
			problems.push(`"${key}": Outline color shows while Outline thickness is 0`)
		// On the starting shape: every row changes the legend and none
		// erases what tells the levels apart.
		tryRows(c, root, at, true, 3)
		// Then each shape it offers: picking it changes the legend, and
		// every row still showing still does something with that shape.
		const chips = () => [...(rootNow()?.querySelectorAll<HTMLButtonElement>("button[aria-pressed]") ?? [])]
		const labels = chips().map((b) => b.getAttribute("aria-label") ?? "")
		// Each shape steps the numbers back and forth (up one, down one), so
		// no input walks into its bounds.
		let turn = 0
		for (const label of labels) {
			// Hidden by another group's pick: nothing of it to set.
			if (!rootNow()) break
			const chip = chips().find((b) => b.getAttribute("aria-label") === label)
			if (!chip || chip.getAttribute("aria-pressed") === "true") continue
			at(check(c, `Swatch shape → ${label}`, () => fireEvent.click(chip)))
			const now = rootNow()
			if (!now) continue
			const shapeProblems: string[] = []
			tryRows(c, now, (p) => {
				if (p) shapeProblems.push(p)
			}, false, turn++ % 2 === 0 ? 1 : -1)
			for (const p of shapeProblems) at(`with ${label}, ${p}`)
		}
		}
	}
	cleanup()
	return problems
}

/** Drawn legends with discrete swatches but nothing free to set: no entry. */
const entryKeysFor = (encodings: Partial<Encodings>, configs: Record<string, unknown> = {}) => {
	const c = mount(encodings, configs)
	const panel = c.querySelector("[data-contract-panel]") as HTMLElement
	const keys = { drawn: drawnSections(c).map((s) => s.key).sort(), entries: [...openEntries(panel).keys()].sort() }
	cleanup()
	return keys
}

afterEach(cleanup)

const BAR = { x: { field: "year" }, length: { field: "value" } }
const SCATTER = { x: { field: "value" }, y: { field: "value" } }
const LINE = { x: { field: "year" }, y: { field: "value" }, connection: { field: "cat" } }
const AREA = { x: { field: "year" }, length: { field: "value" }, connection: { field: "cat" } }
const CHARTS: [string, Partial<Encodings>][] = [
	["bar", BAR],
	["scatter", SCATTER],
	["line", LINE],
	["area", AREA],
]
const VARIABLES: [string, Partial<Encodings>][] = [
	["Color", { hue: { field: "cat" } }],
	["Shape", { shape: { field: "cat" } }],
	["Pattern", { pattern: { field: "cat" } }],
	["Outline color", { outlineHue: { field: "cat" } }],
	["Color + Shape on one variable", { hue: { field: "cat" }, shape: { field: "cat" } }],
	["Color + Shape on two variables", { hue: { field: "cat" }, shape: { field: "other" } }],
	["Color + Outline color on one variable", { hue: { field: "cat" }, outlineHue: { field: "cat" } }],
	["Color + Pattern on one variable", { hue: { field: "cat" }, pattern: { field: "cat" } }],
	["Color + Opacity on one variable", { hue: { field: "cat" }, opacity: { field: "cat" } }],
	["Shape + Outline color on one variable", { shape: { field: "cat" }, outlineHue: { field: "cat" } }],
	["Color + Size by a number", { hue: { field: "cat" }, area: { field: "value" } }],
]
const categorical = (colors: Record<string, string>) => ({ kind: "categorical", colors, stackMode: "stack" })
const POINT_FILL = {
	colorSlots: {
		areaPointFill: { field: "cat", singleColor: "#000000", hue: categorical({ A: "#112233", B: "#445566", C: "#778899", D: "#aabbcc" }) },
	},
}
const LINE_COLOR = {
	colorSlots: {
		line: {
			field: "cat",
			singleColor: "#000000",
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
			palette: ["#111111", "#222222", "#333333", "#444444"],
		},
	},
}
const POINTS_OFF = { connection: { ...EMPTY_CHANNEL_CONFIGS.connection, pointSampling: "none" } }
const COMBO = { length: { ...EMPTY_CHANNEL_CONFIGS.length, render: "bars" } }
const RADAR = { r: { field: "value" }, angle: { field: "year" }, connection: { field: "cat" } }
const STEMS = { connection: { ...EMPTY_CHANNEL_CONFIGS.connection, axisStem: "x-axis" } }
const STEM_COLOR = {
	colorSlots: { stem: { field: "cat", singleColor: "#000000", hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} } } },
}
const FILLED_RADAR = { connection: { ...EMPTY_CHANNEL_CONFIGS.connection, fillPolygon: true } }
const POLYGON_FILL = {
	colorSlots: {
		polygonFill: { field: "cat", singleColor: "#000000", hue: categorical({ A: "#102030", B: "#405060", C: "#708090", D: "#a0b0c0" }) },
	},
}
const THICKNESS = {
	connection: { ...EMPTY_CHANNEL_CONFIGS.connection, thickness: 2, thicknessField: "cat", thicknessByValue: { A: 1, B: 3, C: 5, D: 8 } },
}
const MORE: [string, Partial<Encodings>, Record<string, unknown>][] = [
	["area: Color + Shape on one variable, the points' fill varied by it", { ...AREA, hue: { field: "cat" }, shape: { field: "cat" } }, POINT_FILL],
	["area: Color, the points' fill varied by its variable", { ...AREA, hue: { field: "cat" } }, POINT_FILL],
	["line: Color, the line's color varied by its variable", { ...LINE, hue: { field: "cat" } }, LINE_COLOR],
	["line: Color + Shape, the line's color varied by their variable", { ...LINE, hue: { field: "cat" }, shape: { field: "cat" } }, LINE_COLOR],
	["line: the line's thickness varied by a variable", { ...LINE }, THICKNESS],
	["scatter: Color + Shape + Size on one variable", { ...SCATTER, hue: { field: "cat" }, shape: { field: "cat" }, area: { field: "cat" } }, {}],
	// An area chart: one legend per variable — the patch, its edge (the
	// Line), the point on top while points are drawn.
	["area: Color + Size on one variable", { ...AREA, hue: { field: "cat" }, area: { field: "cat" } }, {}],
	["area: Color, the Line in its own colors", { ...AREA, hue: { field: "cat" } }, LINE_COLOR],
	["area: Color, the Line and the points' fill in colors of their own", { ...AREA, hue: { field: "cat" } }, { ...LINE_COLOR, ...POINT_FILL, colorSlots: { ...LINE_COLOR.colorSlots, ...POINT_FILL.colorSlots } }],
	["area, points off: Color + Shape on one variable", { ...AREA, hue: { field: "cat" }, shape: { field: "cat" } }, POINTS_OFF],
	["area, points off: Color, the points' fill varied by its variable", { ...AREA, hue: { field: "cat" } }, { ...POINT_FILL, ...POINTS_OFF }],
	["area, points off: Color + Shape on two variables", { ...AREA, hue: { field: "cat" }, shape: { field: "other" } }, POINTS_OFF],
	// Each kind of chart's plain Color legend, its swatches starting as the
	// chart's mark (a line, the line with its point, the marks' glyph) or
	// the theme's swatch shape.
	["line, points off: Color", { ...LINE, hue: { field: "cat" } }, POINTS_OFF],
	["heatmap: Color", { x: { field: "year" }, y: { field: "other" }, hue: { field: "cat" } }, {}],
	["pie: Color", { angle: { field: "value" }, hue: { field: "cat" } }, {}],
	["radar: Color", { r: { field: "value" }, angle: { field: "year" }, connection: { field: "cat" }, hue: { field: "cat" } }, {}],
	["combo: Color", { x: { field: "year" }, y: { field: "value" }, length: { field: "value" }, hue: { field: "cat" } }, COMBO],
	// The chart's line at its own thickness; a thickness legend starting as
	// the line; a filled radar drawn as its layers (the patch, its edge, the
	// point on top).
	["line: Color, a thick line", { ...LINE, hue: { field: "cat" } }, { connection: { ...EMPTY_CHANNEL_CONFIGS.connection, thickness: 6 } }],
	["line: Color, the line's thickness varied by its variable", { ...LINE, hue: { field: "cat" } }, THICKNESS],
	["filled radar: Color", { ...RADAR, hue: { field: "cat" } }, FILLED_RADAR],
	["filled radar: Color + Shape + Outline color on one variable", { ...RADAR, hue: { field: "cat" }, shape: { field: "cat" }, outlineHue: { field: "cat" } }, FILLED_RADAR],
	["filled radar: Color + Shape, the polygons' fill in colors of their own", { ...RADAR, hue: { field: "cat" }, shape: { field: "cat" } }, { ...FILLED_RADAR, ...POLYGON_FILL }],
	// A part drawn alike for every level stays out of the swatch.
	["dumbbell: Color, its connector one color", { x: { field: "value" }, y: { field: "cat" }, connection: { field: "cat" }, hue: { field: "year" } }, {}],
	["lollipop: Color, its stems one color", { x: { field: "year" }, y: { field: "value" }, hue: { field: "cat" } }, STEMS],
	["lollipop: Color, its stems in Color's colors", { x: { field: "year" }, y: { field: "value" }, hue: { field: "cat" } }, { ...STEMS, ...STEM_COLOR }],
	["line: the line's color varied by a variable, its points one color", { ...LINE }, LINE_COLOR],
	["area: Color, the points' fill one color", { ...AREA, hue: { field: "cat" } }, { colorSlots: { areaPointFill: { field: null, singleColor: "#123456" } } }],
	["filled radar, points off: Color + Shape on one variable", { ...RADAR, hue: { field: "cat" }, shape: { field: "cat" } }, { connection: { ...EMPTY_CHANNEL_CONFIGS.connection, fillPolygon: true, pointSampling: "none" } }],
]
/** Charts saved before swatches started as the chart's mark: pinned to the
 *  old start, every swatch from the theme's shape. */
const PINNED: [string, Partial<Encodings>, Record<string, unknown>][] = [
	["scatter: Color", { ...SCATTER, hue: { field: "cat" } }, {}],
	["line: Color", { ...LINE, hue: { field: "cat" } }, {}],
	["line: Color + Pattern on one variable", { ...LINE, hue: { field: "cat" }, pattern: { field: "cat" } }, {}],
	["bar: Outline color", { ...BAR, outlineHue: { field: "cat" } }, {}],
	["line: the line's thickness varied by a variable", { ...LINE }, THICKNESS],
]

describe("legend swatch contract", () => {
	for (const [chart, base] of CHARTS)
		for (const [variables, enc] of VARIABLES)
			it(`${chart}: ${variables}`, () => {
				expect(contractBreaks({ ...base, ...enc })).toEqual([])
			})
	for (const [name, enc, configs] of MORE)
		it(name, () => {
			expect(contractBreaks(enc, configs)).toEqual([])
		})
	for (const [name, enc, configs] of PINNED)
		it(`saved before 2026-12 (pinned): ${name}`, () => {
			expect(contractBreaks(enc, configs, { swatchStart: "theme" })).toEqual([])
		})

	it("every drawn legend with something free to set has its entry", () => {
		// Color on a scatter: fill encoded, the rest free.
		const { drawn, entries } = entryKeysFor({ ...SCATTER, hue: { field: "cat" }, shape: { field: "other" } })
		expect(entries).toEqual(drawn)
	})
})
