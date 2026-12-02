import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import {
	DEFAULT_AXIS_CONFIG,
	DEFAULT_DATA_LABELS_CONFIG,
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type PatternConfig,
} from "../../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG, DEFAULT_TOOLTIP_CONFIG } from "../../../lib/labelsConfig"
import { emptyDataLabelsEncodings, emptyEncodings, type Encodings } from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDataLabelsConfigAtom,
	currentDataLabelsEncodingsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentTooltipConfigAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "../../../store/atoms"
import { ScatterPlot } from "../../viz/ScatterPlot"

import { PatternOptionsPanel } from "./PatternOptionsPanel"

/** The Pattern menu's body cards — Interval fill, Violin / box fill —
 *  preview each level's swatches on the fill THAT level's bodies draw, with
 *  the ink the chart pairs on it: with Color and Pattern on the same
 *  variable, one color per level, exactly the chart's tile for that level
 *  (`bodyPatternPreview`). The panel and the chart are mounted together and
 *  compared. */

const DATASET_ID = "ds-body-preview"
const LEVELS = ["A", "B", "C"]

const mount = (encodings: Partial<Record<keyof Encodings, string>>, configs: Partial<ChannelConfigs>) => {
	installInMemoryLocalStorage()
	const enc = emptyEncodings()
	for (const [ch, field] of Object.entries(encodings)) enc[ch as keyof Encodings] = { field: field ?? null }
	const ds = buildDataset({
		id: DATASET_ID,
		name: "summary",
		fields: [
			{ name: "svc", inferredType: "categorical" },
			{ name: "tier", inferredType: "categorical" },
			{ name: "median", inferredType: "quantitative" },
			{ name: "q1", inferredType: "quantitative" },
			{ name: "q3", inferredType: "quantitative" },
		],
		// Two rows per category (a box overlay has a spread to draw); the
		// second variable, `tier`, is constant within a category.
		rows: LEVELS.flatMap((svc, i) =>
			[0, 1].map((k) => ({
				svc,
				tier: i === 0 ? "top" : "rest",
				median: String(4 + i + k),
				q1: String(2 + i + k),
				q3: String(7 + i + k),
			}))
		),
	})
	const init = (snap: TestStore) => {
		snap.set(loadedDatasetsAtom, { [DATASET_ID]: ds })
		snap.set(currentDatasetIdAtom, DATASET_ID)
		snap.set(previewVersionIdAtom, null)
		snap.set(currentEncodingsAtom, enc)
		snap.set(currentChannelConfigsAtom, { ...EMPTY_CHANNEL_CONFIGS, ...configs })
		snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
		snap.set(currentDataLabelsConfigAtom, DEFAULT_DATA_LABELS_CONFIG)
		snap.set(currentDataLabelsEncodingsAtom, emptyDataLabelsEncodings())
		snap.set(currentFieldOverridesAtom, {})
		snap.set(currentFieldLevelOrdersAtom, {})
		snap.set(currentTooltipConfigAtom, { ...DEFAULT_TOOLTIP_CONFIG, visibleFields: [] })
	}
	return render(
		<TestProvider initializeState={init}>
			<div style={{ width: 600, height: 400 }}>
				<ScatterPlot inner={{ x0: 100, y0: 50, x1: 500, y1: 350 }} />
			</div>
			<PatternOptionsPanel />
		</TestProvider>
	).container
}

afterEach(cleanup)

type Tile = { bg: string | null; ink: string | null }

/** A `<pattern>`'s tile: its background rect's fill and its ink. */
const tileOf = (pattern: Element | null | undefined): Tile => {
	const rect = pattern?.querySelector("rect")
	const ink = pattern?.querySelector("[fill]:not(rect), [stroke]")
	return {
		bg: rect?.getAttribute("fill")?.toLowerCase() ?? null,
		ink: (ink?.getAttribute("fill") ?? ink?.getAttribute("stroke"))?.toLowerCase() ?? null,
	}
}

/** The tile each level's row of swatches previews (its 2nd chip's). */
const chipTiles = (c: HTMLElement, noun: string): Record<string, Tile> =>
	Object.fromEntries(
		LEVELS.map((v) => {
			const none = c.querySelector(`button[aria-label="No ${noun} pattern for ${v}"]`)
			const chip = none?.parentElement?.querySelector(
				`button[aria-label="${noun[0]?.toUpperCase()}${noun.slice(1)} pattern option 2"] pattern`
			)
			return [v, tileOf(chip)]
		})
	)

/** The tile the chart draws each patterned body with, in category order
 *  (left to right). */
const chartTiles = (c: HTMLElement, bodies: Element[]): Tile[] =>
	bodies
		.map((r) => ({ x: Number(r.getAttribute("x")), fill: r.getAttribute("fill") ?? "" }))
		.sort((a, b) => a.x - b.x)
		.map(({ fill }) => {
			const id = /^url\(#(.+)\)$/.exec(fill)?.[1]
			return tileOf(id ? c.querySelector(`pattern[id="${id}"]`) : null)
		})

/** Each level picks pattern 2 for the body. */
const picked = (key: "intervalOverrides" | "violinOverrides"): Partial<ChannelConfigs> => ({
	pattern: {
		...EMPTY_CHANNEL_CONFIGS.pattern,
		[key]: { A: 1, B: 1, C: 1 },
	} as PatternConfig,
})

const distinct = (tiles: Tile[]) => new Set(tiles.map((t) => `${t.bg}|${t.ink}`)).size

describe("Pattern → Interval fill: each level previews its own bodies", () => {
	const BOX: Partial<ChannelConfigs> = {
		interval: { pairs: [{ from: "q1", to: "q3" }], drawAs: "box" },
	}
	const intervalBodies = (c: HTMLElement) => [
		...c.querySelectorAll('[data-interval-mark] rect[fill^="url(#"]'),
	]

	it("Color and Pattern on the same variable: a fill and an ink per level, the chart's own", () => {
		const c = mount({ x: "svc", y: "median", hue: "svc", pattern: "svc" }, { ...BOX, ...picked("intervalOverrides") })
		const chips = chipTiles(c, "interval")
		// Two rows per category draw the same tile: the first of each.
		const chart = chartTiles(c, intervalBodies(c)).filter((_, i) => i % 2 === 0)
		expect(chart).toHaveLength(3)
		expect(LEVELS.map((v) => chips[v])).toEqual(chart)
		expect(distinct(chart)).toBe(3)
		for (const t of chart) expect(t.bg).not.toBeNull()
	})

	it("its own Vary by on another variable: each level previews the fill its bodies draw", () => {
		const c = mount(
			{ x: "svc", y: "median", hue: "svc", pattern: "svc" },
			{
				...BOX,
				pattern: {
					...EMPTY_CHANNEL_CONFIGS.pattern,
					intervalField: "tier",
					intervalOverrides: { top: 1, rest: 1 },
				} as PatternConfig,
			}
		)
		const row = (v: string) =>
			tileOf(
				c
					.querySelector(`button[aria-label="No interval pattern for ${v}"]`)
					?.parentElement?.querySelector('button[aria-label="Interval pattern option 2"] pattern')
			)
		const chart = chartTiles(c, intervalBodies(c))
		// "top" is A's bodies (the first two), "rest" first draws on B's.
		expect(row("top")).toEqual(chart[0])
		expect(row("rest")).toEqual(chart[2])
	})

	it("nothing on Color: every level previews the one fill the bodies draw", () => {
		const c = mount({ x: "svc", y: "median", pattern: "svc" }, { ...BOX, ...picked("intervalOverrides") })
		const chips = chipTiles(c, "interval")
		const chart = chartTiles(c, intervalBodies(c))
		expect(distinct(chart)).toBe(1)
		for (const v of LEVELS) expect(chips[v]).toEqual(chart[0])
	})

	it("bars preview their bodies the same way", () => {
		const c = mount(
			{ x: "svc", y: "median", hue: "svc", pattern: "svc" },
			{ interval: { pairs: [{ from: "q1", to: "q3" }], drawAs: "bars" }, ...picked("intervalOverrides") }
		)
		const chips = chipTiles(c, "interval")
		const chart = chartTiles(c, intervalBodies(c)).filter((_, i) => i % 2 === 0)
		expect(LEVELS.map((v) => chips[v])).toEqual(chart)
		expect(distinct(chart)).toBe(3)
	})

	it("a band is one series, previewed on the series' first row", () => {
		// Color and Pattern on the series: one band per level.
		const c = mount(
			{ x: "svc", y: "median", connection: "tier", hue: "tier", pattern: "tier" },
			{
				interval: { pairs: [{ from: "q1", to: "q3" }] },
				pattern: { ...EMPTY_CHANNEL_CONFIGS.pattern, intervalOverrides: { top: 1, rest: 1 } } as PatternConfig,
			}
		)
		const row = (v: string) =>
			tileOf(
				c
					.querySelector(`button[aria-label="No interval pattern for ${v}"]`)
					?.parentElement?.querySelector('button[aria-label="Interval pattern option 2"] pattern')
			)
		const bands = [...c.querySelectorAll('[data-interval-layer="band"] polygon[fill^="url(#"]')]
		const tiles = bands.map((p) => {
			const id = /^url\(#(.+)\)$/.exec(p.getAttribute("fill") ?? "")?.[1]
			return tileOf(id ? c.querySelector(`pattern[id="${id}"]`) : null)
		})
		expect(tiles).toHaveLength(2)
		expect(distinct(tiles)).toBe(2)
		expect(new Set([row("top"), row("rest")].map((t) => `${t.bg}|${t.ink}`))).toEqual(
			new Set(tiles.map((t) => `${t.bg}|${t.ink}`))
		)
	})
})

describe("Pattern → Violin / box fill: each level previews its own body", () => {
	it("Color and Pattern on the category: the chart's tile per level", () => {
		const c = mount(
			{ x: "svc", y: "median", hue: "svc", pattern: "svc" },
			{
				// The points hidden, so only the boxes carry a pattern.
				y: {
					...DEFAULT_AXIS_CONFIG,
					distributionOverlay: { ...DEFAULT_DISTRIBUTION_OVERLAY_CONFIG, showBoxPlot: true, showPoints: false },
				},
				...picked("violinOverrides"),
			}
		)
		const chips = chipTiles(c, "violin / box")
		// The chart's defs are `vc-pat-…` (the chips' are `glyph-pat-…`).
		const bodies = [...c.querySelectorAll('rect[fill^="url(#vc-pat"]')]
		const chart = chartTiles(c, bodies)
		expect(chart).toHaveLength(3)
		expect(LEVELS.map((v) => chips[v])).toEqual(chart)
		expect(distinct(chart)).toBe(3)
	})
})
