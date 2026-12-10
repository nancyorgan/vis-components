import { cleanup, fireEvent, render } from "@testing-library/react"
import { rgb as d3Rgb } from "d3-color"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { buildDataset as buildDatasetFixture } from "../../../../testSupport/fixtures"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** Controllable stand-in for the canvas text measurer the legend planner
 *  budgets its column from. `pxPerChar` 0 (the default for every other
 *  block in this file) reports "no canvas" so the planner falls back to its
 *  character heuristic — the same path happy-dom takes without the mock. */
const measureMock = vi.hoisted(() => ({ pxPerChar: 0 }))
vi.mock("./plotCanvas/measureText", () => ({
	measureMaxLabelWidth: (texts: readonly string[]) =>
		measureMock.pxPerChar > 0
			? Math.max(0, ...texts.map((t) => t.length)) * measureMock.pxPerChar
			: 0,
}))
import {
	EMPTY_CHANNEL_CONFIGS,
	DEFAULT_AXIS_CONFIG,
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	DEFAULT_HISTOGRAM_CONFIG,
	DEFAULT_SHAPE_CONFIG,
} from "../../lib/channelConfig"
import {
	DEFAULT_LABELS_CONFIG,
	DEFAULT_LEGEND_CONFIG,
	type LegendConfig,
} from "../../lib/labelsConfig"
import { INTERVAL_ENDS_KEY } from "../../lib/intervalEnds"
import { ptToPx } from "../../lib/fontUnit"
import { applyHueScale, makeHueScale } from "../../lib/scales"
import { SYSTEM_LIGHT_THEME, themeOf } from "../../lib/systemThemes"
import { emptyEncodings, type Dataset, type Theme } from "../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentLegendConfigAtom,
	hoveredLegendEntryAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	themeAtom,
} from "../../store/atoms"

import { Legend } from "./Legend"

describe("Legend — hexbin Point count section", () => {
	// Full-Legend mount (unlike the sub-component tests above): the hexbin
	// section is built inside Legend's sections loop from Jotai state, so
	// this needs the dataset/encodings scaffolding.
	const DATASET_ID = "ds-hexbin-legend-test"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "points",
			filename: "points.csv",
			fields: [
				{ name: "X", inferredType: "quantitative" },
				{ name: "Y", inferredType: "quantitative" },
			],
			rows: [
				{ X: "1", Y: "1" },
				{ X: "1", Y: "1" },
				{ X: "9", Y: "9" },
			],
		})

	const mountLegend = (opts?: { dropY?: boolean }) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			x: { field: "X" },
			...(opts?.dropY ? {} : { y: { field: "Y" } }),
			hue: { field: null, measureSource: "hexCount" as const },
		}
		// Persist-effect-backed atoms re-read localStorage on init, so the
		// store must carry the same state as the snapshot (see the mount
		// helpers in the other renderer smoke tests).
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(EMPTY_CHANNEL_CONFIGS)
		)
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, EMPTY_CHANNEL_CONFIGS)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	it("shows a quantitative 'Point count' section when hexbin is active", () => {
		const { container } = mountLegend()
		expect(container.textContent).toContain("Point count")
	})

	it("shows nothing hexbin-flavored when the gating is lost (y unmapped)", () => {
		const { container } = mountLegend({ dropY: true })
		expect(container.textContent ?? "").not.toContain("Point count")
	})
})

describe("Legend — Interval ends", () => {
	// A dumbbell from two columns (x + a From / To pair drawn as Segment)
	// with Color and Shape varying its ends by Interval ends: one legend,
	// titled with the derived variable's name, listing the variables at the
	// ends From then To; hovering an entry publishes the derived key.
	const DATASET_ID = "ds-interval-ends-legend-test"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "waits",
			filename: "waits.csv",
			fields: [
				{ name: "clinic", inferredType: "categorical" },
				{ name: "wait_2019", inferredType: "quantitative" },
				{ name: "wait_2024", inferredType: "quantitative" },
			],
			rows: [
				{ clinic: "A", wait_2019: "20", wait_2024: "30" },
				{ clinic: "B", wait_2019: "25", wait_2024: "15" },
			],
		})
	const ENDS = { field: null, measureSource: "intervalEnds" as const }
	const mountLegend = (drawAs: "segment" | "bars") => {
		const store = installInMemoryLocalStorage()
		const encodings = { ...emptyEncodings(), x: { field: "clinic" }, hue: ENDS, shape: ENDS }
		const configs = {
			...EMPTY_CHANNEL_CONFIGS,
			interval: { pairs: [{ from: "wait_2019", to: "wait_2024" }], drawAs },
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set("vis-components:datasets", JSON.stringify({ [DATASET_ID]: buildDataset() }))
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set("vis-components:currentChannelConfigs", JSON.stringify(configs))
		/* eslint-enable @vc/use-wrapped-json-functions */
		let jotai: TestStore | null = null
		const init = (snap: TestStore) => {
			jotai = snap
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, configs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		const view = render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
		return { ...view, hovered: () => jotai?.get(hoveredLegendEntryAtom) ?? null }
	}
	const labels = (container: HTMLElement) =>
		[...container.querySelectorAll<HTMLElement>("span[data-legend-label]")].map((el) =>
			el.getAttribute("data-legend-label")
		)

	it("one legend over the variables at the ends, titled Interval ends", () => {
		const { container } = mountLegend("segment")
		expect(container.querySelectorAll("[data-legend-title]")).toHaveLength(1)
		expect(container.querySelector("[data-legend-title]")?.textContent).toBe("Interval ends")
		expect(labels(container)).toEqual(["wait_2019", "wait_2024"])
	})

	it("hovering an entry publishes the derived key, never a column name", () => {
		const { container, hovered } = mountLegend("segment")
		const entry = container.querySelector<HTMLElement>('span[data-legend-label="wait_2024"]')
		fireEvent.mouseEnter(entry ?? document.body)
		expect(hovered()).toMatchObject({ field: INTERVAL_ENDS_KEY, value: "wait_2024" })
	})

	it("no legend while no Segment draws", () => {
		const { container } = mountLegend("bars")
		expect(labels(container)).toEqual([])
	})
})

describe("Legend — flow modes list hue nodes over the endpoint UNION domain", () => {
	// Full-Legend mount over the city-flows fixture (same rows as
	// FlowLayouts.smoke.test.tsx). In chord/sankey mode with hue on the
	// SOURCE column (Start), the renderers color nodes from a categorical
	// scale whose domain is the UNION of both endpoint columns in
	// first-appearance order (useFlowScaffold's `scaleDomainNodes`) — so
	// Memphis, which only ever appears in the Stop column, still gets a
	// palette slot. The legend must list the SAME nodes in the SAME order
	// or it disagrees with the chart (Memphis missing, later nodes shifted
	// onto the wrong colors).
	const DATASET_ID = "ds-flow-legend-test"
	// `Region` is a NON-endpoint categorical column — hue mapped there must
	// keep its own 2-value domain, not the node union (the negative case).
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "flows",
			filename: "flows.csv",
			fields: [
				{ name: "Start", inferredType: "categorical" },
				{ name: "Stop", inferredType: "categorical" },
				{ name: "Value", inferredType: "quantitative" },
				{ name: "Region", inferredType: "categorical" },
			],
			rows: [
				{ Start: "Nashville", Stop: "Memphis", Value: "5", Region: "South" },
				{ Start: "New York", Stop: "Miami", Value: "8", Region: "North" },
				{ Start: "Miami", Stop: "Miami", Value: "2", Region: "South" },
				{ Start: "New York", Stop: "Nashville", Value: "3", Region: "North" },
				{ Start: "Nashville", Stop: "New York", Value: "1", Region: "South" },
				{ Start: "Seattle", Stop: "New York", Value: "4", Region: "North" },
				{ Start: "Seattle", Stop: "Miami", Value: "2", Region: "North" },
			],
		})

	// Union of Start/Stop in first-appearance order (source before target
	// within a row) — Memphis is second because row 1's Stop introduces it.
	const UNION_ORDER = ["Nashville", "Memphis", "New York", "Miami", "Seattle"]

	const mountLegend = (hueField = "Start") => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			connection: { field: "Start" },
			area: { field: "Value" },
			hue: { field: hueField },
		}
		// Target column (Stop) deliberately left null so auto-detection
		// resolves it — the same path the renderer scaffold takes.
		const configs = {
			...EMPTY_CHANNEL_CONFIGS,
			connection: { hierarchyLayout: "chord" },
		} as typeof EMPTY_CHANNEL_CONFIGS
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set("vis-components:currentChannelConfigs", JSON.stringify(configs))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, configs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	it("lists all five nodes — including destination-only Memphis — in union first-appearance order", () => {
		const { container } = mountLegend()
		const nodeSet = new Set(UNION_ORDER)
		const labels = [
			...container.querySelectorAll<HTMLElement>("span[data-legend-label]"),
		]
			.map((el) => el.getAttribute("data-legend-label") ?? "")
			.filter((t) => nodeSet.has(t))
		expect(labels).toEqual(UNION_ORDER)
	})

	it("colors Memphis's swatch from the union-domain scale (palette slot 1 — same as the chart)", () => {
		const { container } = mountLegend()
		// The renderer's node scale: makeHueScale over the union domain with
		// no hue config / palette override — identical inputs to
		// useFlowScaffold's `nodeHueScale`, so this IS the chart's color.
		const expected = applyHueScale(
			makeHueScale(UNION_ORDER, "categorical", undefined, undefined),
			"Memphis",
			"categorical"
		)
		expect(expected).toBeTruthy()
		const rows = [
			...container.querySelectorAll<HTMLElement>("div.flex.items-center.gap-2"),
		]
		const memphisRow = rows.find(
			(r) =>
				r.querySelector("span[data-legend-label]")?.getAttribute("data-legend-label") === "Memphis"
		)
		expect(memphisRow).toBeDefined()
		// The node's bar in the swatch: the part the chart's nodes paint.
		const swatch = memphisRow?.querySelector('[data-vc-swatch-part="markFill"]')
		const norm = (c: string | null | undefined) =>
			d3Rgb(c ?? "").formatHex()
		expect(norm(swatch?.getAttribute("fill"))).toBe(norm(expected))
	})

	it("hue on the TARGET column (Stop) gets the same union domain", () => {
		const { container } = mountLegend("Stop")
		const nodeSet = new Set(UNION_ORDER)
		const labels = [...container.querySelectorAll<HTMLElement>("span[data-legend-label]")]
			.map((el) => el.getAttribute("data-legend-label") ?? "")
			.filter((t) => nodeSet.has(t))
		expect(labels).toEqual(UNION_ORDER)
	})

	it("hue on a NON-endpoint column keeps its own domain (no union leak)", () => {
		const { container } = mountLegend("Region")
		const titles = [...container.querySelectorAll<HTMLElement>("span[data-legend-label]")]
			.map((el) => el.getAttribute("data-legend-label") ?? "")
		expect(titles.filter((t) => t === "South" || t === "North")).toEqual([
			"South",
			"North",
		])
		// Node names must NOT appear — the override is endpoint-hue only.
		for (const node of UNION_ORDER)
			expect(titles).not.toContain(node)
	})
})

describe("Legend — solo saturation / brightness sections", () => {
	// Full-Legend mount: saturation / brightness on their OWN field now emit
	// a legend section (they're legend candidates, routed through
	// CombinedGroupLegend like solo opacity). Before this they rendered no
	// legend at all — the only way to key the shades was a ghost encoding.
	const DATASET_ID = "ds-solo-modulation-legend-test"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "tiers",
			filename: "tiers.csv",
			fields: [
				{ name: "Tier", inferredType: "categorical" },
				{ name: "Value", inferredType: "quantitative" },
			],
			rows: [
				{ Tier: "A", Value: "1" },
				{ Tier: "B", Value: "2" },
				{ Tier: "C", Value: "3" },
			],
		})

	const mountLegend = (opts?: {
		channel?: "saturation" | "brightness"
		legend?: Partial<LegendConfig>
		configs?: typeof EMPTY_CHANNEL_CONFIGS
		theme?: Theme
	}) => {
		const channel = opts?.channel ?? "brightness"
		const channelConfigs = opts?.configs ?? EMPTY_CHANNEL_CONFIGS
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			[channel]: { field: "Tier" },
		}
		const legendCfg: LegendConfig = {
			...DEFAULT_LEGEND_CONFIG,
			...(opts?.legend ?? {}),
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(channelConfigs)
		)
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, channelConfigs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
			// `currentThemeIdAtom` defaults to null, so the legend reads the
			// legacy `themeAtom` — override it to test theme defaults.
			if (opts?.theme) snap.set(themeAtom, opts.theme)
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	// The chart is a scatter (nothing else mapped): its swatches start as
	// the marks' glyphs — SVG paths — not rectangles (lib/legendSwatch).
	const swatchGlyphs = (container: HTMLElement): SVGPathElement[] => [
		...container.querySelectorAll<SVGPathElement>("svg path"),
	]
	const swatchColors = (container: HTMLElement): string[] =>
		swatchGlyphs(container).map((p) => p.getAttribute("fill") ?? "")

	it("brightness on its own field emits a section with per-category modulated swatches", () => {
		const { container } = mountLegend()
		expect(container.textContent).toContain("Tier")
		const colors = swatchColors(container)
		expect(colors.length).toBe(3)
		// Per-category brightness modulation → the shades must differ.
		expect(new Set(colors).size).toBe(3)
	})

	it("saturation on its own field emits a section too", () => {
		const { container } = mountLegend({ channel: "saturation" })
		expect(container.textContent).toContain("Tier")
		expect(swatchColors(container).length).toBe(3)
	})

	it("the aux swatch color drives the shades", () => {
		const base = mountLegend()
		const tinted = mountLegend({
			legend: { auxLegendSwatchColor: "#00ff00" },
		})
		expect(swatchColors(tinted.container)).not.toEqual(
			swatchColors(base.container)
		)
	})

	it("the 'Legends shown' hide toggle removes the section", () => {
		const { container } = mountLegend({
			legend: { hidden: { brightness: true } },
		})
		expect(container.textContent ?? "").not.toContain("Tier")
	})

	it("swatch outline defaults to the legend-swatch outline, NOT the marks' outline", () => {
		// Regression (Nancy report): with a legacy global outline width set,
		// the new sat/bri sections piped the MARKS' outline color (Color menu
		// → Outline / theme.outlineColor) into their swatch borders — a red
		// mark stroke painted red rings on swatches that aren't mark
		// stand-ins. Aux-painted sections must stroke with the legend-swatch
		// outline chain (auxLegendSwatchStroke ?? theme.legendSwatchStroke)
		// instead.
		const { container } = mountLegend({
			legend: {
				swatchOutlineWidth: 2,
				auxLegendSwatchStroke: "#123456",
			},
			configs: {
				...EMPTY_CHANNEL_CONFIGS,
				shape: { ...DEFAULT_SHAPE_CONFIG, outlineColor: "#f52929" },
			},
		})
		const bordered = swatchGlyphs(container).filter((p) => p.getAttribute("stroke"))
		expect(bordered.length).toBe(3)
		expect(
			bordered.every(
				(p) => d3Rgb(p.getAttribute("stroke") ?? "").formatHex() === "#123456"
			)
		).toBe(true)
	})

	it("an untouched visual takes the theme's swatch outline, shape, and size", () => {
		// Theme defaults (Settings → Themes → Legend → Legend swatches): a
		// visual with no swatch entries of its own renders the theme's
		// outline width + color and glyph, and a per-visual entry still
		// wins — explicit 0 width switches the theme's outline off.
		const themed = {
			...themeOf(SYSTEM_LIGHT_THEME),
			legendSwatchOutlineWidth: 2,
			legendSwatchOutlineColor: "#0000ff",
			legendSwatchShape: 0,
			legendSwatchSize: 9,
		}
		const { container } = mountLegend({ theme: themed })
		const bordered = [
			...container.querySelectorAll<HTMLElement>("span"),
		].filter((s) => s.style.borderColor !== "")
		expect(bordered.length).toBe(0)
		// Glyph swatches are <path>s (not the default rectangle spans) at the
		// theme's size.
		const glyphs = container.querySelectorAll("path")
		expect(glyphs.length).toBe(3)
		const stroked = [...container.querySelectorAll<SVGElement>("path")].filter(
			(p) => p.getAttribute("stroke") === "#0000ff"
		)
		expect(stroked.length).toBe(3)
		expect(stroked[0]!.getAttribute("stroke-width")).toBe("2")

		const { container: pinned } = mountLegend({
			theme: themed,
			legend: {
				swatchShapes: { brightness: "rect" },
				swatchOutlineWidths: { brightness: 0 },
			},
		})
		expect(pinned.querySelectorAll("path").length).toBe(0)
		expect(
			[...pinned.querySelectorAll<HTMLElement>("span")].filter(
				(s) => s.style.borderColor !== ""
			).length
		).toBe(0)
	})
})

/** Custom shape glyphs in the shape legend: a per-category override past
 *  the built-in palette resolves into `shape.customGlyphs` and draws the
 *  text / image glyph in the swatch — and a deleted (tombstoned) glyph
 *  degrades to a symbol path instead of an empty swatch. */
describe("Legend — columns arrange sections, orientation flows entries", () => {
	const DATASET_ID = "ds-legend-columns-vs-orientation"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "tiers",
			filename: "tiers.csv",
			fields: [
				{ name: "Tier", inferredType: "categorical" },
				{ name: "Region", inferredType: "categorical" },
			],
			rows: [
				{ Tier: "A", Region: "east" },
				{ Tier: "B", Region: "west" },
				{ Tier: "C", Region: "north" },
			],
		})

	/** `twoLegends: false` maps hue only — the single-section case, where
	 *  columns wrap that legend's ENTRIES instead of packing sections. */
	const mountLegend = (
		legend: Partial<LegendConfig>,
		twoLegends = true
	) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			hue: { field: "Tier" },
			...(twoLegends ? { shape: { field: "Region" } } : {}),
		}
		const channelConfigs = {
			...EMPTY_CHANNEL_CONFIGS,
			shape: DEFAULT_SHAPE_CONFIG,
		}
		const legendCfg: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...legend }
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(channelConfigs)
		)
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, channelConfigs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	/** The wrapper the section nodes are rendered into: `[data-legend-root]`
	 *  → the padded inner box → the section container. */
	const sectionContainer = (container: HTMLElement): HTMLElement =>
		container.querySelector<HTMLElement>(
			"[data-legend-root] > div > div"
		) as HTMLElement

	/** Horizontal entry lists render `flex-row flex-nowrap`; the column
	 *  packer renders `flex-row items-start`, so the two never collide. */
	const horizontalEntryRows = (container: HTMLElement): number =>
		container.querySelectorAll("div.flex.flex-row.flex-nowrap").length

	it("stacks two horizontal legends in one column (columns = 1)", () => {
		const { container } = mountLegend({
			orientation: "horizontal",
			columns: 1,
			position: "right",
		})
		const sections = sectionContainer(container)
		// One column: the sections stack, they don't flow side by side.
		expect(sections.className).toContain("flex-col")
		expect(sections.className).not.toContain("flex-row")
		expect(sections.children.length).toBe(2)
		// ...and each legend still lays its own entries out horizontally.
		expect(horizontalEntryRows(container)).toBeGreaterThanOrEqual(2)
	})

	it("a top legend honors columns = 1 (was always a row of sections)", () => {
		const { container } = mountLegend({ columns: 1, position: "top" })
		const sections = sectionContainer(container)
		expect(sections.className).toContain("flex-col")
		expect(sections.className).not.toContain("flex-row")
		expect(sections.children.length).toBe(2)
	})

	it("a top legend honors columns = 2 by packing the sections into columns", () => {
		const { container } = mountLegend({ columns: 2, position: "top" })
		const sections = sectionContainer(container)
		expect(sections.className).toContain("flex-row")
		expect(sections.className).toContain("items-start")
		expect(sections.children.length).toBe(2)
	})

	it("keeps horizontal entries when columns > 1 packs the sections", () => {
		const { container } = mountLegend({
			orientation: "horizontal",
			columns: 2,
			position: "right",
		})
		expect(sectionContainer(container).children.length).toBe(2)
		// Regression: packing used to force every section back to vertical.
		expect(horizontalEntryRows(container)).toBeGreaterThanOrEqual(2)
	})

	it("still stacks entries for the single-legend entry-wrap case", () => {
		// The one place columns must override orientation: wrapping ONE
		// legend's rows across columns needs rows to wrap.
		const { container } = mountLegend(
			{ orientation: "horizontal", columns: 2, position: "right" },
			false
		)
		expect(horizontalEntryRows(container)).toBe(0)
		// The entry rows sit in two stacked columns (the `LegendColumns`
		// packer), not in one wide row.
		const colRow = container.querySelector<HTMLElement>(
			"div.flex.flex-row.items-start"
		) as HTMLElement
		expect(colRow).not.toBeNull()
		expect(colRow.children.length).toBe(2)
		expect(
			[...colRow.children].every((c) =>
				(c as HTMLElement).className.includes("flex-col")
			)
		).toBe(true)
	})
})

/** Legend-hover highlight from the STANDALONE shape / pattern sections.
 *  Regression: only the color / combined legends wrapped their entries in
 *  `EntryHoverWrap`, so hovering a shape or pattern legend entry never
 *  published to `hoveredLegendEntryAtom` — the chart didn't light up. */
describe("Legend — bar-mode categorical flip only applies when stacked", () => {
	// The bars-x legend flip exists so a top-down legend read matches the
	// stack (first value = stack BOTTOM). Grouped bars lay out left-to-right
	// in data order, so flipping there made the legend read opposite to the
	// bars. Full-Legend mount: the gate lives in Legend itself, reading the
	// resolved stackMode from the channel configs.
	const DATASET_ID = "ds-bar-legend-order-test"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "bars",
			filename: "bars.csv",
			fields: [
				{ name: "Category", inferredType: "categorical" },
				{ name: "Value", inferredType: "quantitative" },
				{ name: "Group", inferredType: "categorical" },
			],
			rows: [
				{ Category: "a", Value: "1", Group: "Alpha" },
				{ Category: "a", Value: "2", Group: "Beta" },
				{ Category: "b", Value: "3", Group: "Alpha" },
				{ Category: "b", Value: "4", Group: "Beta" },
			],
		})

	const mountLegend = (stackMode: "stack" | "group") => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			x: { field: "Category" },
			length: { field: "Value" },
			hue: { field: "Group" },
		}
		const configs = {
			...EMPTY_CHANNEL_CONFIGS,
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, stackMode },
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set("vis-components:currentChannelConfigs", JSON.stringify(configs))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, configs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	const labelOrder = (container: HTMLElement): string[] =>
		[...container.querySelectorAll<HTMLElement>("span[data-legend-label]")].map(
			(el) => el.getAttribute("data-legend-label") ?? ""
		)

	it("stacked bars keep the flip: legend top matches stack top", () => {
		const { container } = mountLegend("stack")
		expect(labelOrder(container)).toEqual(["Beta", "Alpha"])
	})

	it("grouped bars list entries in data order, matching the bar layout", () => {
		const { container } = mountLegend("group")
		expect(labelOrder(container)).toEqual(["Alpha", "Beta"])
	})
})

/** "Legend width": a user-fixed box width (px truth) replaces the auto
 *  estimate in every position and flips label overflow from truncating /
 *  row-widening to WRAPPING (via the `vc-legend-fixed-width` hook class the
 *  CSS keys on). Blank / ≤ 0 keeps the historical content sizing. */
describe("Legend — fixed legend width", () => {
	const DATASET_ID = "ds-legend-fixed-width"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "tiers",
			filename: "tiers.csv",
			fields: [
				{ name: "Tier", inferredType: "categorical" },
				{ name: "Region", inferredType: "categorical" },
			],
			rows: [
				{ Tier: "A", Region: "east" },
				{ Tier: "B", Region: "west" },
			],
		})

	const mountLegend = (legend: Partial<LegendConfig>) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			hue: { field: "Tier" },
			shape: { field: "Region" },
		}
		const channelConfigs = {
			...EMPTY_CHANNEL_CONFIGS,
			shape: DEFAULT_SHAPE_CONFIG,
		}
		const legendCfg: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...legend }
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(channelConfigs)
		)
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, channelConfigs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	const outer = (container: HTMLElement): HTMLElement =>
		container.querySelector<HTMLElement>("[data-legend-root]") as HTMLElement
	const inner = (container: HTMLElement): HTMLElement =>
		container.querySelector<HTMLElement>(
			"[data-legend-root] > div"
		) as HTMLElement

	it("auto (null) keeps the content-sized box and truncating labels", () => {
		const { container } = mountLegend({ width: null })
		expect(outer(container).style.width).not.toBe("300px")
		expect(inner(container).classList.contains("vc-legend-fixed-width")).toBe(
			false
		)
	})

	it("a fixed width pins the outer box and switches the inner to the wrap hook", () => {
		const { container } = mountLegend({ width: 300 })
		expect(outer(container).style.width).toBe("300px")
		expect(outer(container).style.maxWidth).toBe("")
		const box = inner(container)
		expect(box.classList.contains("vc-legend-fixed-width")).toBe(true)
		expect(box.classList.contains("block")).toBe(true)
		expect(box.style.width).toBe("100%")
	})

	it("applies in every position, including inside and top", () => {
		for (const position of ["inside", "top", "bottom", "left"] as const) {
			const { container, unmount } = mountLegend({ width: 180, position })
			expect(outer(container).style.width).toBe("180px")
			expect(
				inner(container).classList.contains("vc-legend-fixed-width")
			).toBe(true)
			unmount()
		}
	})

	it("wins over the multi-column viewport cap", () => {
		const { container } = mountLegend({ width: 260, columns: 2 })
		expect(outer(container).style.width).toBe("260px")
		expect(outer(container).style.maxWidth).toBe("")
		// Multi-column normally hugs content (`fit-content`); fixed fills.
		expect(inner(container).style.width).toBe("100%")
	})

	it("≤ 0 reads as auto", () => {
		const { container } = mountLegend({ width: 0 })
		expect(inner(container).classList.contains("vc-legend-fixed-width")).toBe(
			false
		)
	})

	it("horizontal entries carry the shrink + wrap marker classes the CSS keys on", () => {
		const { container } = mountLegend({ width: 200, orientation: "horizontal" })
		const entries = container.querySelectorAll(".vc-legend-hentry")
		const labels = container.querySelectorAll(".vc-legend-label")
		// Two hue entries (Swatch) + two shape entries (ShapeLegend).
		expect(entries.length).toBe(4)
		expect(labels.length).toBe(4)
	})
})

/** Auto legend width is budgeted from MEASURED text (canvas `measureText`
 *  at the rendered font), not the 0.55-em character heuristic alone — wide
 *  faces (Quicksand) clipped the last letter of titles like "Semester". A
 *  LEFT-aligned title is indented to the label column, so its budget also
 *  carries the swatch + gap indent. */
describe("Legend — fixed legend height", () => {
	const DATASET_ID = "ds-legend-fixed-height"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "tiers",
			filename: "tiers.csv",
			fields: [
				{ name: "Tier", inferredType: "categorical" },
				{ name: "Region", inferredType: "categorical" },
			],
			rows: [
				{ Tier: "A", Region: "east" },
				{ Tier: "B", Region: "west" },
			],
		})

	const mountLegend = (legend: Partial<LegendConfig>) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			hue: { field: "Tier" },
			shape: { field: "Region" },
		}
		const channelConfigs = {
			...EMPTY_CHANNEL_CONFIGS,
			shape: DEFAULT_SHAPE_CONFIG,
		}
		const legendCfg: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...legend }
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(channelConfigs)
		)
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, channelConfigs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	const inner = (container: HTMLElement): HTMLElement =>
		container.querySelector<HTMLElement>(
			"[data-legend-root] > div"
		) as HTMLElement

	// happy-dom has no layout, so stand in a linear content model for the
	// solve: the box's content is 100px plus 3 entry-row gaps, rows are 20px.
	const GAP_VAR = "--vc-legend-row-gap"
	const realOffsetHeight = Object.getOwnPropertyDescriptor(
		HTMLElement.prototype,
		"offsetHeight"
	)
	beforeEach(() => {
		Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
			configurable: true,
			get(this: HTMLElement) {
				if (this.classList.contains("vc-legend-fixed-height")) {
					if (this.style.height && this.style.height !== "auto")
						return parseFloat(this.style.height)
					return 100 + 3 * parseFloat(this.style.getPropertyValue(GAP_VAR) || "4")
				}
				if (this.parentElement?.classList.contains("vc-legend-rows")) return 20
				return 0
			},
		})
	})
	afterEach(() => {
		if (realOffsetHeight)
			Object.defineProperty(HTMLElement.prototype, "offsetHeight", realOffsetHeight)
	})

	it("auto (null) leaves the box unpinned and the row gap unset", () => {
		const { container } = mountLegend({ height: null })
		const box = inner(container)
		expect(box.classList.contains("vc-legend-fixed-height")).toBe(false)
		expect(box.style.height).toBe("")
		expect(box.style.getPropertyValue(GAP_VAR)).toBe("")
	})

	it("entry lists carry the row-list marker the CSS keys on", () => {
		const { container } = mountLegend({ height: 120 })
		expect(container.querySelectorAll(".vc-legend-rows").length).toBeGreaterThan(0)
	})

	it("pins the box and solves the row gap so the content fills it", () => {
		// 112px natural (gap 4) → 88px: 3 gaps shed 24px → gap -4.
		const { container } = mountLegend({ height: 88 })
		const box = inner(container)
		expect(box.classList.contains("vc-legend-fixed-height")).toBe(true)
		expect(box.style.height).toBe("88px")
		expect(box.style.getPropertyValue(GAP_VAR)).toBe("-4px")
	})

	it("a taller box spreads the rows out", () => {
		const { container } = mountLegend({ height: 142 })
		expect(inner(container).style.getPropertyValue(GAP_VAR)).toBe("14px")
	})

	it("never pulls rows tighter than 30% of one text line", () => {
		// happy-dom: line-height "normal" → 16px font × 1.2 = 19.2px line.
		const { container } = mountLegend({ height: 20 })
		expect(inner(container).style.getPropertyValue(GAP_VAR)).toBe("-5.76px")
	})
})

describe("Legend — auto width from measured text", () => {
	const DATASET_ID = "ds-legend-measured-width"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "grades",
			filename: "grades.csv",
			fields: [{ name: "Semester", inferredType: "categorical" }],
			rows: [{ Semester: "Fall" }, { Semester: "Spring" }],
		})

	const mountLegend = (legendAlignment?: "left" | "center" | "right") => {
		const store = installInMemoryLocalStorage()
		const encodings = { ...emptyEncodings(), hue: { field: "Semester" } }
		const labels = {
			...DEFAULT_LABELS_CONFIG,
			baseFont: {
				...DEFAULT_LABELS_CONFIG.baseFont,
				titles: {
					...DEFAULT_LABELS_CONFIG.baseFont.titles,
					...(legendAlignment ? { legendAlignment } : {}),
				},
			},
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, EMPTY_CHANNEL_CONFIGS)
			snap.set(currentLabelsAtom, labels)
			snap.set(currentLegendConfigAtom, {
				...DEFAULT_LEGEND_CONFIG,
				position: "right",
			})
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}
	const outerWidth = (container: HTMLElement): number =>
		Number.parseFloat(
			(container.querySelector<HTMLElement>("[data-legend-root]") as HTMLElement)
				.style.width
		)
	const withMeasurer = <T,>(pxPerChar: number, run: () => T): T => {
		measureMock.pxPerChar = pxPerChar
		try {
			return run()
		} finally {
			measureMock.pxPerChar = 0
		}
	}

	it("a wide measured face grows the column past the character heuristic", () => {
		const heuristic = mountLegend("center")
		const w0 = outerWidth(heuristic.container)
		heuristic.unmount()
		// 20 px per glyph is far wider than 0.55 em at any default size.
		const measured = withMeasurer(20, () => mountLegend("center"))
		const w1 = outerWidth(measured.container)
		expect(w0).toBeGreaterThan(0)
		expect(w1).toBeGreaterThan(w0)
		// Title "Semester" (8 glyphs → 160 px) is the widest element; the box
		// is that plus the inner padding + safety pad (32 + 6).
		expect(w1).toBe(160 + 38)
	})

	it("a left-aligned title also reserves the swatch-column indent it is pushed by", () => {
		const centered = withMeasurer(20, () => mountLegend("center"))
		const wCenter = outerWidth(centered.container)
		centered.unmount()
		const left = withMeasurer(20, () => mountLegend("left"))
		const wLeft = outerWidth(left.container)
		// Indent = swatch column (≥ 22 px) + the 8 px row gap.
		expect(wLeft - wCenter).toBeGreaterThanOrEqual(30)
	})
})

describe("Hierarchy-derived Color legend (Top-level group / Nesting depth)", () => {
	const DATASET_ID = "ds-legend-derived-hue"
	// Same fruit tree as the hierarchy renderer suites: id auto-detects to
	// Child, so Watermelon nests inside Melon (three depth levels).
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "fruit",
			filename: "fruit.csv",
			fields: [
				{ name: "Parent", inferredType: "categorical" },
				{ name: "Child", inferredType: "categorical" },
				{ name: "Value", inferredType: "quantitative" },
			],
			rows: [
				{ Parent: "Pome", Child: "Apple", Value: "7" },
				{ Parent: "Pome", Child: "Pear", Value: "7" },
				{ Parent: "Citrus", Child: "Lemon", Value: "8" },
				{ Parent: "Melon", Child: "Watermelon", Value: "" },
				{ Parent: "Watermelon", Child: "Mini", Value: "1" },
				{ Parent: "Watermelon", Child: "Seedless", Value: "6" },
			],
		})

	const mountLegend = (opts: {
		source: "rootGroup" | "depth"
		layout?: "sunburst" | "treemap" | "packed-circles"
		hidden?: LegendConfig["hidden"]
		dropConnection?: boolean
	}) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			...(opts.dropConnection ? {} : { connection: { field: "Parent" } }),
			area: { field: "Value" },
			hue: { field: null, measureSource: opts.source },
		}
		const configs = {
			...EMPTY_CHANNEL_CONFIGS,
			connection: { hierarchyLayout: opts.layout ?? "sunburst" },
		} as typeof EMPTY_CHANNEL_CONFIGS
		const legendCfg: LegendConfig = {
			...DEFAULT_LEGEND_CONFIG,
			hidden: opts.hidden ?? {},
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set("vis-components:currentChannelConfigs", JSON.stringify(configs))
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, configs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	it("sunburst colored by Top-level group shows a 'Top-level group' Color section listing the root groups", () => {
		const { container } = mountLegend({ source: "rootGroup" })
		expect(container.textContent).toContain("Top-level group")
		for (const g of ["Pome", "Citrus", "Melon"])
			expect(container.textContent).toContain(g)
		// Nested / leaf names are not groups.
		expect(container.textContent).not.toContain("Watermelon")
		expect(container.textContent).not.toContain("Apple")
	})

	it("colored by Nesting depth lists one entry per level drawn", () => {
		const labelsOf = (layout: "sunburst" | "treemap") => {
			const { container } = mountLegend({ source: "depth", layout })
			expect(container.textContent).toContain("Nesting depth")
			const labels = Array.from(container.querySelectorAll("span")).map((el) => el.textContent?.trim())
			cleanup()
			return labels
		}
		// A sunburst draws every ring.
		const ring = labelsOf("sunburst")
		for (const lvl of ["1", "2", "3"]) expect(ring).toContain(lvl)
		// A treemap paints only its leaves (Apple, Lemon at 2; Mini at 3): its
		// top-level groups are covered by their children.
		const tiles = labelsOf("treemap")
		for (const lvl of ["2", "3"]) expect(tiles).toContain(lvl)
		expect(tiles).not.toContain("1")
	})

	it("honors the 'Legends shown' Color toggle", () => {
		const { container } = mountLegend({
			source: "rootGroup",
			hidden: { hue: true },
		})
		expect(container.textContent ?? "").not.toContain("Top-level group")
	})

	it("renders nothing for the derived source without a mapped connection (no tree to derive from)", () => {
		const { container } = mountLegend({
			source: "rootGroup",
			dropConnection: true,
		})
		expect(container.textContent ?? "").not.toContain("Top-level group")
	})
})

/** Filled radar: legend swatches stand for the series POLYGON, so they
 *  mirror the Pattern menu's separate "Polygon fill" picks — not the point
 *  fill — and drop the line-dash overlay (radar polygons don't dash). */
describe("Legend — Legend text", () => {
	const DATASET_ID = "ds-legend-text"

	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "tiers",
			filename: "tiers.csv",
			fields: [{ name: "Tier", inferredType: "categorical" }],
			rows: [{ Tier: "A" }, { Tier: "Bbbbbbbbbb" }],
		})

	const mountLegend = (legend: Partial<LegendConfig> = {}) => {
		const store = installInMemoryLocalStorage()
		const encodings = { ...emptyEncodings(), hue: { field: "Tier" } }
		const legendCfg: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...legend }
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set("vis-components:currentLegend", JSON.stringify(legendCfg))
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, EMPTY_CHANNEL_CONFIGS)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentLegendConfigAtom, legendCfg)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}

	/** The section's entry block — the div the section applies the text font
	 *  and alignment to, right after the (here absent) title. */
	const entries = (container: HTMLElement): HTMLElement =>
		container.querySelector<HTMLElement>(
			"[data-legend-root] .vc-legend-entries"
		) as HTMLElement

	it("leaves the entry block unaligned by default", () => {
		const { container } = mountLegend()
		const block = entries(container)
		expect(block.style.textAlign).toBe("")
		expect(block.className).not.toContain("vc-legend-text-align")
	})

	it("an alignment sets text-align and the label-grow class", () => {
		const { container } = mountLegend({ textAlign: "right" })
		const block = entries(container)
		expect(block.style.textAlign).toBe("right")
		expect(block.className).toContain("vc-legend-text-align")
	})

	it("the textFont override drives entry size / weight / style", () => {
		const { container } = mountLegend({
			textFont: { size: 18, weight: 700, italic: true, underline: true },
		})
		const block = entries(container)
		// Configured in points, rendered in px.
		expect(block.style.fontSize).toBe(`${ptToPx(18)}px`)
		expect(block.style.fontWeight).toBe("700")
		expect(block.style.fontStyle).toBe("italic")
		expect(block.style.textDecoration).toBe("underline")
	})

	it("family and color land on the legend body, which the entries inherit", () => {
		const { container } = mountLegend({
			textFont: { family: "Georgia, 'Times New Roman', serif", color: "#ff0000" },
		})
		const body = container.querySelector<HTMLElement>(
			"[data-legend-root] > div"
		) as HTMLElement
		expect(body.style.fontFamily).toContain("Georgia")
		expect(d3Rgb(body.style.color).formatHex()).toBe("#ff0000")
	})
})

describe("Legend — rug + density curve colored by the Color field", () => {
	// Full-Legend mount: the slot sections and the pass that folds them into
	// a same-field legend live in the planner, so this needs the dataset /
	// encodings scaffolding (same shape as the hexbin block above).
	const DATASET_ID = "ds-density-slots-legend-test"
	const buildDataset = (): Dataset =>
		buildDatasetFixture({
			id: DATASET_ID,
			name: "groups",
			filename: "groups.csv",
			fields: [
				{ name: "group", inferredType: "categorical" },
				{ name: "value", inferredType: "quantitative" },
			],
			rows: [
				{ group: "A", value: "1" },
				{ group: "B", value: "5" },
				{ group: "C", value: "9" },
			],
		})
	const byGroup = { field: "group", singleColor: "#000000" }

	const mountLegend = (opts: { colorByGroup: boolean }) => {
		const store = installInMemoryLocalStorage()
		const encodings = {
			...emptyEncodings(),
			x: { field: "value" },
			...(opts.colorByGroup ? { hue: { field: "group" } } : {}),
		}
		// A filled density curve with a rug, every part colored by `group`.
		const channelConfigs = {
			...EMPTY_CHANNEL_CONFIGS,
			x: {
				...DEFAULT_AXIS_CONFIG,
				histogram: { ...DEFAULT_HISTOGRAM_CONFIG, showRug: true, densityFill: true },
				distributionOverlay: {
					...DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
					showDensityCurve: true,
				},
			},
			colorSlots: {
				rug: byGroup,
				densityCurveFill: byGroup,
				densityCurveStroke: byGroup,
			},
		}
		/* eslint-disable @vc/use-wrapped-json-functions */
		store.set(
			"vis-components:datasets",
			JSON.stringify({ [DATASET_ID]: buildDataset() })
		)
		store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
		store.set("vis-components:previewVersionId", JSON.stringify(null))
		store.set("vis-components:currentEncodings", JSON.stringify(encodings))
		store.set(
			"vis-components:currentChannelConfigs",
			JSON.stringify(channelConfigs)
		)
		/* eslint-enable @vc/use-wrapped-json-functions */
		const init = (snap: TestStore) => {
			snap.set(loadedDatasetsAtom, { [DATASET_ID]: buildDataset() })
			snap.set(currentDatasetIdAtom, DATASET_ID)
			snap.set(previewVersionIdAtom, null)
			snap.set(currentEncodingsAtom, encodings)
			snap.set(currentChannelConfigsAtom, channelConfigs)
			snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
			snap.set(currentFieldOverridesAtom, {})
			snap.set(currentFieldLevelOrdersAtom, {})
		}
		return render(
			<TestProvider initializeState={init}>
				<Legend />
			</TestProvider>
		)
	}
	const sectionTitles = (container: HTMLElement) =>
		[...container.querySelectorAll("div.font-medium")].map((el) => el.textContent)

	it("draws ONE legend titled by the field — not a Rug and a Density curve legend beside it", () => {
		const { container } = mountLegend({ colorByGroup: true })
		expect(sectionTitles(container)).toEqual(["group"])
		expect(container.textContent).not.toContain("Rug")
		expect(container.textContent).not.toContain("Density curve")
	})

	it("without a Color mapping the two slot legends still read as one, titled by the field", () => {
		const { container } = mountLegend({ colorByGroup: false })
		expect(sectionTitles(container)).toEqual(["group"])
		// Every category is listed exactly once — one swatch row each.
		expect(container.querySelectorAll(".vc-swatch-cell")).toHaveLength(3)
	})
})

