import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import {
	DEFAULT_DATA_LABELS_CONFIG,
	DEFAULT_RADIUS,
	DEFAULT_SHAPE_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type DataLabelsConfig,
	type IntervalPair,
	type StoredIntervalDrawAs,
} from "../../lib/channelConfig"
import { estimateLabelInk } from "../../lib/dataLabelsLayout"
import { ptToPx } from "../../lib/fontUnit"
import { INTERVAL_ENDS_KEY } from "../../lib/intervalEnds"
import { intervalLineDefaultWidth } from "../../lib/intervals"
import { DEFAULT_LABELS_CONFIG, DEFAULT_TOOLTIP_CONFIG } from "../../lib/labelsConfig"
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
	currentTooltipConfigAtom,
	hoveredLegendEntryAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "../../store/atoms"

import { ScatterPlot } from "./ScatterPlot"

/** Data labels on a chart's intervals (`lib/intervalLabels.ts`): an interval
 *  label is an ORDINARY data label — every control applies as it does to a
 *  point label — and only its anchor differs: a label showing a plotted
 *  interval value sits at that value in each row, placed against its mark by
 *  the bars' Placement pair. */

const DATASET_ID = "ds-interval-labels"
// inner width 400 (100..500), height 300 (y range 350 → 50).
const INNER = { x0: 100, y0: 50, x1: 500, y1: 350 }
const PAD = 4
const FONT_PX = ptToPx(DEFAULT_DATA_LABELS_CONFIG.fontSize)
/** A label's INK top / bottom (the headless DOM has no canvas: the layer
 *  hangs labels by the estimate, `estimateLabelInk`). */
const inkTop = (l: { text: string; y: number }) => l.y - estimateLabelInk(l.text, FONT_PX).above
const inkBottom = (l: { text: string; y: number }) =>
	l.y + estimateLabelInk(l.text, FONT_PX).below
/** How far each mark is DRAWN past its value: half the Interval line (a
 *  cap, a bar's or box's edge), a dot's radius plus half its outline. */
const CAP_REACH = intervalLineDefaultWidth("errorBars", null) / 2
const BODY_REACH = intervalLineDefaultWidth("bars", null) / 2
const DOT_REACH = DEFAULT_RADIUS + DEFAULT_SHAPE_CONFIG.outlineWidth / 2

type Rows = Array<Record<string, string>>

const mount = (opts: {
	fields: Record<string, FieldType>
	rows: Rows
	encodings: Partial<Record<keyof Encodings, string>>
	pairs?: Array<[string, string]>
	drawAs?: StoredIntervalDrawAs
	labels: Partial<DataLabelsEncodings>
	cfg?: Partial<DataLabelsConfig>
	hovered?: { field: string; value: string }
	/** Field type overrides (a type changed after it was picked). */
	overrides?: Record<string, FieldType>
}) => {
	installInMemoryLocalStorage()
	const encodings = emptyEncodings()
	for (const [ch, field] of Object.entries(opts.encodings))
		encodings[ch as keyof Encodings] = { field: field ?? null }
	const ds = buildDataset({
		id: DATASET_ID,
		name: "iv",
		fields: Object.entries(opts.fields).map(([name, inferredType]) => ({ name, inferredType })),
		rows: opts.rows,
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
	const init = (snap: TestStore) => {
		snap.set(loadedDatasetsAtom, { [DATASET_ID]: ds })
		snap.set(currentDatasetIdAtom, DATASET_ID)
		snap.set(previewVersionIdAtom, null)
		snap.set(currentEncodingsAtom, encodings)
		snap.set(currentChannelConfigsAtom, configs)
		snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
		snap.set(currentDataLabelsConfigAtom, { ...DEFAULT_DATA_LABELS_CONFIG, ...opts.cfg })
		snap.set(currentDataLabelsEncodingsAtom, {
			...emptyDataLabelsEncodings(),
			...opts.labels,
		})
		snap.set(currentFieldOverridesAtom, opts.overrides ?? {})
		snap.set(currentFieldLevelOrdersAtom, {})
		snap.set(currentTooltipConfigAtom, DEFAULT_TOOLTIP_CONFIG)
		if (opts.hovered) snap.set(hoveredLegendEntryAtom, opts.hovered)
	}
	const { container } = render(
		<TestProvider initializeState={init}>
			<div style={{ width: 600, height: 400 }}>
				<ScatterPlot inner={INNER} />
			</div>
		</TestProvider>
	)
	return container
}

afterEach(cleanup)

const num = (el: Element | null | undefined, attr: string) => Number(el?.getAttribute(attr))
type Drawn = {
	text: string
	x: number
	y: number
	anchor: string | null
	fill: string | null
	opacity: number
}
const labelsOf = (c: HTMLElement): Drawn[] =>
	[...c.querySelectorAll("[data-vc-data-labels] text")].map((t) => ({
		text: t.textContent ?? "",
		x: num(t, "x"),
		y: num(t, "y"),
		anchor: t.getAttribute("text-anchor"),
		fill: t.getAttribute("fill"),
		opacity: Number(t.parentElement?.getAttribute("opacity") ?? 1),
	}))
const labelNamed = (c: HTMLElement, text: string): Drawn => {
	const hit = labelsOf(c).filter((l) => l.text === text)
	expect(hit, `one label "${text}"`).toHaveLength(1)
	return hit[0] as Drawn
}
const marksOf = (c: HTMLElement, kind: string) => [
	...c.querySelectorAll<SVGGElement>(`[data-interval-mark="${kind}"]`),
]
/** An error bar's main line: (x, y at From) → (x, y at To). */
const errorBarLine = (g: Element | undefined) => g?.querySelector("g > line") ?? null
const translateOf = (el: Element | null | undefined) => {
	const m = /^translate\(([-\d.]+),([-\d.]+)\)/.exec(el?.getAttribute("transform") ?? "")
	return m ? { x: Number(m[1]), y: Number(m[2]) } : null
}

/** Error bars from two columns, by clinic. */
const CI = {
	fields: {
		clinic: "categorical",
		rate: "quantitative",
		lo: "quantitative",
		hi: "quantitative",
		region: "categorical",
	} as Record<string, FieldType>,
	rows: [
		{ clinic: "A", rate: "50", lo: "40", hi: "60", region: "north" },
		{ clinic: "B", rate: "70", lo: "65", hi: "90", region: "north" },
		{ clinic: "C", rate: "30", lo: "20", hi: "45", region: "south" },
	],
	encodings: { x: "clinic", y: "rate" },
	pairs: [["lo", "hi"]] as Array<[string, string]>,
}
/** Both bounds labelled: Multiple variables… → tick lo and hi. */
const BOTH_BOUNDS = {
	labels: {
		x: { field: "clinic" },
		y: { field: "rate" },
		value: { field: null, multiField: true, fields: ["lo", "hi"] },
	},
	composedLabels: [
		{ id: "lo", template: "{lo}" },
		{ id: "hi", template: "{hi}" },
	],
}

describe("interval labels — at the value they show", () => {
	it("each bound sits at its own value on its own error bar, centered on it", () => {
		const c = mount({
			...CI,
			labels: BOTH_BOUNDS.labels,
			cfg: { composedLabels: BOTH_BOUNDS.composedLabels },
		})
		const bars = marksOf(c, "errorBars")
		CI.rows.forEach((row, i) => {
			const line = errorBarLine(bars[i])
			const lo = labelNamed(c, row.lo)
			const hi = labelNamed(c, row.hi)
			expect(lo.x).toBeCloseTo(num(line, "x1"), 5)
			expect(lo.y).toBeCloseTo(num(line, "y1"), 5)
			expect(hi.y).toBeCloseTo(num(line, "y2"), 5)
			expect(lo.anchor).toBe("middle")
		})
	})

	it("a label showing the measure stays on the point, even with the bounds in its text", () => {
		const c = mount({
			...CI,
			labels: {
				x: { field: "clinic" },
				y: { field: "rate" },
				value: { field: null, multiField: true, fields: ["rate", "lo", "hi"] },
			},
			cfg: { composedLabels: [{ id: "lbl-1", template: "{rate} ({lo}–{hi})" }] },
		})
		const bars = marksOf(c, "errorBars")
		const line = errorBarLine(bars[0])
		const at = labelNamed(c, "50 (40–60)")
		// rate 50 sits halfway between 40 and 60 on this bar.
		expect(at.y).toBeCloseTo((num(line, "y1") + num(line, "y2")) / 2, 5)
	})

	it("Outside the end hangs each bound clear of its own cap — the same gap below as above", () => {
		const c = mount({
			...CI,
			labels: BOTH_BOUNDS.labels,
			cfg: {
				composedLabels: BOTH_BOUNDS.composedLabels,
				fieldBarPlacements: { lo: { position: "outside-end" }, hi: { position: "outside-end" } },
			},
		})
		const bars = marksOf(c, "errorBars")
		CI.rows.forEach((row, i) => {
			const line = errorBarLine(bars[i])
			// The low bound below its cap: from the cap's drawn bottom (its
			// stroke included) to the label's ink top. The high bound above:
			// from its ink bottom to the cap's drawn top. Both exactly the pad.
			const below = inkTop(labelNamed(c, row.lo)) - (num(line, "y1") + CAP_REACH)
			const above = num(line, "y2") - CAP_REACH - inkBottom(labelNamed(c, row.hi))
			expect(below).toBeCloseTo(PAD, 5)
			expect(above).toBeCloseTo(PAD, 5)
		})
	})

	it("Inside the end hangs each bound into its bar, clear of its cap by the pad — never across it", () => {
		const c = mount({
			...CI,
			labels: BOTH_BOUNDS.labels,
			cfg: {
				composedLabels: BOTH_BOUNDS.composedLabels,
				fieldBarPlacements: { lo: { position: "inside-end" }, hi: { position: "inside-end" } },
			},
		})
		const bars = marksOf(c, "errorBars")
		CI.rows.forEach((row, i) => {
			const line = errorBarLine(bars[i])
			// The high bound under its cap: from the cap's drawn bottom to the
			// label's ink top. The low bound above its cap. Both exactly the pad,
			// as Outside the end is on the other side of the same edge.
			const underHigh = inkTop(labelNamed(c, row.hi)) - (num(line, "y2") + CAP_REACH)
			const overLow = num(line, "y1") - CAP_REACH - inkBottom(labelNamed(c, row.lo))
			expect(underHigh).toBeCloseTo(PAD, 5)
			expect(overLow).toBeCloseTo(PAD, 5)
		})
	})

	it("Adjust position adds to the placement; a matching position rule replaces the nudge, not the placement", () => {
		const c = mount({
			...CI,
			labels: BOTH_BOUNDS.labels,
			cfg: {
				composedLabels: BOTH_BOUNDS.composedLabels,
				fieldBarPlacements: { hi: { position: "outside-end" } },
				fieldOffsets: { hi: { xOffset: 7, yOffset: -3 } },
				// Compared against THAT bound's value: only hi > 80 (clinic B).
				fieldPositionRules: { hi: [{ condition: "> 80", xOffset: 0, yOffset: -20 }] },
			},
		})
		const bars = marksOf(c, "errorBars")
		const a = errorBarLine(bars[0])
		const b = errorBarLine(bars[1])
		const hiA = labelNamed(c, "60")
		expect(hiA.x).toBeCloseTo(num(a, "x2") + 7, 5)
		expect(inkBottom(hiA)).toBeCloseTo(num(a, "y2") - CAP_REACH - PAD - 3, 5)
		const hiB = labelNamed(c, "90")
		expect(hiB.x).toBeCloseTo(num(b, "x2"), 5)
		expect(inkBottom(hiB)).toBeCloseTo(num(b, "y2") - CAP_REACH - PAD - 20, 5)
	})

	it("Which labels per label: the low bound on Last, the high bound on All", () => {
		const c = mount({
			...CI,
			labels: BOTH_BOUNDS.labels,
			cfg: {
				composedLabels: BOTH_BOUNDS.composedLabels,
				fieldLabelPoints: { lo: "last", hi: "all" },
			},
		})
		const texts = labelsOf(c).map((l) => l.text)
		// One series (no Color, no Connection): the right-most clinic's low.
		expect(texts.filter((t) => ["40", "65", "20"].includes(t))).toEqual(["20"])
		expect(texts.filter((t) => ["60", "90", "45"].includes(t)).sort()).toEqual(["45", "60", "90"])
	})

	it("First and last per series, a series per label Color value (as for point labels)", () => {
		const c = mount({
			...CI,
			labels: {
				...BOTH_BOUNDS.labels,
				hue: { field: "region" },
				value: { field: "lo", multiField: false },
			},
			cfg: { labelPoints: "first-last" },
		})
		// north: A (first) and B (last); south: C alone (both).
		expect(labelsOf(c).map((l) => l.text).sort()).toEqual(["20", "40", "65"])
	})

	it("per-label color: the low bound one color, the high another; a rule on one bound", () => {
		const c = mount({
			...CI,
			labels: BOTH_BOUNDS.labels,
			cfg: {
				composedLabels: BOTH_BOUNDS.composedLabels,
				fieldColors: {
					lo: { field: null, singleColor: "#0000ff" },
					hi: { field: null, singleColor: "#ff0000" },
				},
				fieldColorRules: { hi: [{ condition: ">= 90", color: "#00aa00" }] },
			},
		})
		const fillOf = (t: string) =>
			[...c.querySelectorAll("[data-vc-data-labels] text")]
				.find((el) => el.textContent === t)
				?.querySelector("tspan")
				?.getAttribute("fill") ??
			[...c.querySelectorAll("[data-vc-data-labels] text")]
				.find((el) => el.textContent === t)
				?.getAttribute("fill")
		expect(fillOf("40")?.toLowerCase()).toBe("#0000ff")
		expect(fillOf("60")?.toLowerCase()).toBe("#ff0000")
		expect(fillOf("90")?.toLowerCase()).toBe("#00aa00")
	})

	it("each bound prints in its own label format", () => {
		const c = mount({
			...CI,
			labels: BOTH_BOUNDS.labels,
			cfg: {
				composedLabels: BOTH_BOUNDS.composedLabels,
				fieldFormats: { lo: ".1f", hi: "$,.0f" },
			},
		})
		expect(labelsOf(c).map((l) => l.text)).toEqual(
			expect.arrayContaining(["40.0", "$60", "65.0", "$90"])
		)
	})

	it("the measure row naming another field moves every label there, as on any chart", () => {
		const c = mount({
			...CI,
			labels: { ...BOTH_BOUNDS.labels, y: { field: "hi" } },
			cfg: { composedLabels: BOTH_BOUNDS.composedLabels },
		})
		const line = errorBarLine(marksOf(c, "errorBars")[0])
		expect(labelNamed(c, "40").y).toBeCloseTo(num(line, "y2"), 5)
		expect(labelNamed(c, "60").y).toBeCloseTo(num(line, "y2"), 5)
	})

	it("'— none —' on the measure row hides the labels, as on any chart", () => {
		const c = mount({
			...CI,
			labels: { ...BOTH_BOUNDS.labels, y: { field: null, none: true } },
			cfg: { composedLabels: BOTH_BOUNDS.composedLabels },
		})
		expect(labelsOf(c)).toHaveLength(0)
	})
})

describe("interval labels — a label shows its own value", () => {
	/** Neurology: ci_high blank, so its error bar is skipped. */
	const SKIPPED = {
		...CI,
		rows: [...CI.rows, { clinic: "D", rate: "4.9", lo: "4.3", hi: "", region: "south" }],
		labels: BOTH_BOUNDS.labels,
	}
	/** The y of a value, read off clinic A's bar (a linear scale). */
	const yAt = (c: HTMLElement, v: number) => {
		const a = errorBarLine(marksOf(c, "errorBars")[0])
		const perUnit = (num(a, "y2") - num(a, "y1")) / (60 - 40)
		return num(a, "y1") + perUnit * (v - 40)
	}
	it("a row whose interval is skipped (a blank end) still labels the end that has a value, at that value", () => {
		const c = mount({ ...SKIPPED, cfg: { composedLabels: BOTH_BOUNDS.composedLabels } })
		// The mark is skipped; the label for the blank end draws nothing.
		expect(marksOf(c, "errorBars")).toHaveLength(3)
		expect(labelsOf(c).map((l) => l.text).sort()).toEqual(["20", "4.3", "40", "45", "60", "65", "90"])
		const lone = labelNamed(c, "4.3")
		expect(lone.y).toBeCloseTo(yAt(c, 4.3), 5)
		// At D's category: the points' even spacing, one step past C.
		const b = errorBarLine(marksOf(c, "errorBars")[1])
		const cc = errorBarLine(marksOf(c, "errorBars")[2])
		expect(lone.x).toBeCloseTo(2 * num(cc, "x1") - num(b, "x1"), 5)
	})
	it("…placed as against a mark of no extent: Outside the end hangs it the pad past its value, on the From side", () => {
		const c = mount({
			...SKIPPED,
			cfg: {
				composedLabels: BOTH_BOUNDS.composedLabels,
				fieldBarPlacements: { lo: { position: "outside-end" }, hi: { position: "outside-end" } },
			},
		})
		// No cap to clear: the pad from the value itself, below (From's side).
		expect(inkTop(labelNamed(c, "4.3")) - yAt(c, 4.3)).toBeCloseTo(PAD, 5)
		// A drawn bar's low end still clears its cap.
		const a = errorBarLine(marksOf(c, "errorBars")[0])
		expect(inkTop(labelNamed(c, "40")) - (num(a, "y1") + CAP_REACH)).toBeCloseTo(PAD, 5)
	})
	it("…and Inside the end hangs it the pad back toward where the mark would run", () => {
		const c = mount({
			...SKIPPED,
			cfg: {
				composedLabels: BOTH_BOUNDS.composedLabels,
				fieldBarPlacements: { lo: { position: "inside-end" } },
			},
		})
		expect(yAt(c, 4.3) - inkBottom(labelNamed(c, "4.3"))).toBeCloseTo(PAD, 5)
	})
	it("a composed label naming the blank end prints it empty, as any label does, at the value it has", () => {
		const c = mount({
			...SKIPPED,
			cfg: { composedLabels: [{ id: "lbl-r", template: "{lo}–{hi}" }] },
		})
		expect(labelNamed(c, "4.3–").y).toBeCloseTo(yAt(c, 4.3), 5)
	})
	it("a box whose first pair stops drawing: its labels don't fall onto the median, the whiskers' stay at their ends", () => {
		const c = mount({
			fields: {
				g: "categorical",
				med: "quantitative",
				q1: "quantitative",
				q3: "quantitative",
				min: "quantitative",
				max: "quantitative",
			},
			rows: [{ g: "A", med: "50", q1: "40", q3: "62", min: "20", max: "90" }],
			encodings: { x: "g", y: "med" },
			pairs: [
				["q1", "q3"],
				["min", "max"],
			],
			drawAs: "box",
			overrides: { q1: "categorical" },
			labels: {
				x: { field: "g" },
				y: { field: "med" },
				value: { field: null, multiField: true, fields: ["min", "q1", "med", "q3", "max"] },
			},
			cfg: {
				composedLabels: ["min", "q1", "med", "q3", "max"].map((f) => ({ id: f, template: `{${f}}` })),
			},
		})
		// q1 and q3 have no box to sit on; the median and the whiskers' ends do.
		expect(labelsOf(c).map((l) => l.text).sort()).toEqual(["20", "50", "90"])
		const stem = marksOf(c, "box")[0]?.querySelector("line")
		const ends = [num(stem, "y1"), num(stem, "y2")].sort((a, b) => a - b)
		expect(labelNamed(c, "90").y).toBeCloseTo(ends[0] ?? NaN, 5)
		expect(labelNamed(c, "20").y).toBeCloseTo(ends[1] ?? NaN, 5)
	})
})

describe("interval labels — the ± variable's computed bounds", () => {
	it("print like the measure: no float noise (4.9 ± 0.6 reads 4.3 and 5.5)", () => {
		const c = mount({
			fields: { clinic: "categorical", los: "quantitative", margin: "quantitative" },
			rows: [
				{ clinic: "Neuro", los: "4.9", margin: "0.6" },
				{ clinic: "Peds", los: "3.8", margin: "0.6" },
			],
			encodings: { x: "clinic", y: "los", interval: "margin" },
			labels: {
				x: { field: "clinic" },
				y: { field: "los" },
				value: { field: null, multiField: true, fields: ["los low", "los high"] },
			},
			cfg: {
				composedLabels: [
					{ id: "los low", template: "{los low}" },
					{ id: "los high", template: "{los high}" },
				],
			},
		})
		expect(labelsOf(c).map((l) => l.text).sort()).toEqual(["3.2", "4.3", "4.4", "5.5"])
	})
	const PM = {
		fields: { clinic: "categorical", score: "quantitative", margin: "quantitative" } as Record<
			string,
			FieldType
		>,
		rows: [
			{ clinic: "A", score: "78", margin: "4" },
			{ clinic: "B", score: "84", margin: "-3" },
		],
		encodings: { x: "clinic", y: "score", interval: "margin" },
	}
	it("'score low' / 'score high' label each bar's ends, in the measure's format", () => {
		const c = mount({
			...PM,
			labels: {
				x: { field: "clinic" },
				y: { field: "score" },
				value: { field: null, multiField: true, fields: ["score low", "score high"] },
			},
			cfg: {
				composedLabels: [
					{ id: "score low", template: "{score low}" },
					{ id: "score high", template: "{score high}" },
				],
				fieldFormats: { score: ".1f" },
			},
		})
		const bars = marksOf(c, "errorBars")
		const a = errorBarLine(bars[0])
		expect(labelNamed(c, "74.0").y).toBeCloseTo(num(a, "y1"), 5)
		expect(labelNamed(c, "82.0").y).toBeCloseTo(num(a, "y2"), 5)
		expect(labelNamed(c, "81.0").y).toBeCloseTo(num(errorBarLine(bars[1]), "y1"), 5)
	})
	it("outside the ends, both bounds clear their caps by the same pad", () => {
		const c = mount({
			...PM,
			labels: {
				x: { field: "clinic" },
				y: { field: "score" },
				value: { field: null, multiField: true, fields: ["score low", "score high"] },
			},
			cfg: {
				composedLabels: [
					{ id: "score low", template: "{score low}" },
					{ id: "score high", template: "{score high}" },
				],
				barLabelPosition: "outside-end",
			},
		})
		const line = errorBarLine(marksOf(c, "errorBars")[0])
		expect(inkTop(labelNamed(c, "74")) - (num(line, "y1") + CAP_REACH)).toBeCloseTo(PAD, 5)
		expect(num(line, "y2") - CAP_REACH - inkBottom(labelNamed(c, "82"))).toBeCloseTo(PAD, 5)
	})
	it("a single Value of 'score high' draws at the high end", () => {
		const c = mount({
			...PM,
			labels: { x: { field: "clinic" }, y: { field: "score" }, value: { field: "score high" } },
		})
		const line = errorBarLine(marksOf(c, "errorBars")[1])
		expect(labelNamed(c, "87").y).toBeCloseTo(num(line, "y2"), 5)
	})
})

describe("interval labels — nothing on the measure axis (x + interval)", () => {
	const RANGE = {
		fields: { city: "categorical", tmin: "quantitative", tmax: "quantitative" } as Record<
			string,
			FieldType
		>,
		rows: [
			{ city: "Oslo", tmin: "-4", tmax: "18" },
			{ city: "Rome", tmin: "8", tmax: "31" },
		],
		encodings: { x: "city" },
		pairs: [["tmin", "tmax"]] as Array<[string, string]>,
	}
	it("labels draw at the interval values they show (they used to draw nothing)", () => {
		const c = mount({
			...RANGE,
			labels: { value: { field: null, multiField: true, fields: ["tmin", "tmax"] } },
			cfg: {
				composedLabels: [
					{ id: "tmin", template: "{tmin}" },
					{ id: "tmax", template: "{tmax}" },
				],
			},
		})
		const rect = marksOf(c, "bars")[1]?.querySelector("rect")
		expect(labelNamed(c, "8").y).toBeCloseTo(num(rect, "y") + num(rect, "height"), 5)
		expect(labelNamed(c, "31").y).toBeCloseTo(num(rect, "y"), 5)
	})
	it("a range label centers on its bar and moves to Outside / Inside the end", () => {
		const range = (position?: "outside-end" | "inside-end") =>
			mount({
				...RANGE,
				labels: { value: { field: null, multiField: true, fields: ["tmin", "tmax"] } },
				cfg: {
					composedLabels: [{ id: "lbl-r", template: "{tmin}–{tmax}" }],
					...(position ? { fieldBarPlacements: { "lbl-r": { position } } } : {}),
				},
			})
		let c = range()
		let rect = marksOf(c, "bars")[1]?.querySelector("rect")
		const top = num(rect, "y")
		const bottom = top + num(rect, "height")
		expect(labelNamed(c, "8–31").y).toBeCloseTo((top + bottom) / 2, 5)
		expect(labelNamed(c, "8–31").x).toBeCloseTo(num(rect, "x") + num(rect, "width") / 2, 5)
		cleanup()
		c = range("outside-end")
		rect = marksOf(c, "bars")[1]?.querySelector("rect")
		// The bar's outline is drawn half a line past its top.
		expect(inkBottom(labelNamed(c, "8–31"))).toBeCloseTo(num(rect, "y") - BODY_REACH - PAD, 5)
		cleanup()
		c = range("inside-end")
		rect = marksOf(c, "bars")[1]?.querySelector("rect")
		// Hung into the bar: its ink top the pad under the bar's drawn top.
		expect(inkTop(labelNamed(c, "8–31"))).toBeCloseTo(num(rect, "y") + BODY_REACH + PAD, 5)
	})
	it("a label showing nothing plotted has no position there and draws nothing", () => {
		const c = mount({
			...RANGE,
			labels: { value: { field: null, multiField: true, fields: ["city", "tmax"] } },
			cfg: {
				composedLabels: [
					{ id: "city", template: "{city}" },
					{ id: "tmax", template: "{tmax}" },
				],
			},
		})
		const texts = labelsOf(c).map((l) => l.text)
		expect(texts.sort()).toEqual(["18", "31"])
	})
	it("…until the measure row names a variable, which positions every label as today", () => {
		const c = mount({
			...RANGE,
			labels: { y: { field: "tmax" }, value: { field: "city" } },
		})
		const rect = marksOf(c, "bars")[0]?.querySelector("rect")
		expect(labelNamed(c, "Oslo").y).toBeCloseTo(num(rect, "y"), 5)
	})
})

describe("interval labels — a dumbbell (Segment)", () => {
	const DB = {
		fields: { s: "categorical", y19: "quantitative", y24: "quantitative" } as Record<string, FieldType>,
		rows: [
			{ s: "Up", y19: "20", y24: "40" },
			{ s: "Down", y19: "30", y24: "10" },
		],
		encodings: { x: "s" },
		pairs: [["y19", "y24"]] as Array<[string, string]>,
		drawAs: "segment" as const,
	}
	const ENDS = {
		labels: { value: { field: null, multiField: true, fields: ["y19", "y24"] } },
		composedLabels: [
			{ id: "y19", template: "{y19}" },
			{ id: "y24", template: "{y24}" },
		],
	}
	it("Outside the end puts each value outside its own dot, rising or falling", () => {
		const c = mount({
			...DB,
			labels: ENDS.labels,
			cfg: { composedLabels: ENDS.composedLabels, barLabelPosition: "outside-end" },
		})
		const segs = marksOf(c, "segment")
		const dot = (i: number, side: "from" | "to") =>
			translateOf(segs[i]?.querySelector(`[data-interval-end="${side}"] path`))
		// Every gap runs from the dot's drawn edge (radius + half its
		// outline) to the label's ink, and is exactly the pad, below or above.
		const below = (text: string, at: { y: number } | null) =>
			inkTop(labelNamed(c, text)) - ((at?.y ?? NaN) + DOT_REACH)
		const above = (text: string, at: { y: number } | null) =>
			(at?.y ?? NaN) - DOT_REACH - inkBottom(labelNamed(c, text))
		// Up: 2019 (20) is the low end, below; 2024 (40) above.
		expect(below("20", dot(0, "from"))).toBeCloseTo(PAD, 5)
		expect(above("40", dot(0, "to"))).toBeCloseTo(PAD, 5)
		// Down: 2019 (30) is now the high end, above; 2024 (10) below.
		expect(above("30", dot(1, "from"))).toBeCloseTo(PAD, 5)
		expect(below("10", dot(1, "to"))).toBeCloseTo(PAD, 5)
	})
	it("Right of the mark clears the dot by its own radius plus the pad, the text hanging right", () => {
		const c = mount({
			...DB,
			labels: ENDS.labels,
			cfg: { composedLabels: ENDS.composedLabels, barLabelSide: "after" },
		})
		const dotPath = marksOf(c, "segment")[0]?.querySelector('[data-interval-end="to"] path')
		const at = translateOf(dotPath)
		const lbl = labelNamed(c, "40")
		expect(lbl.anchor).toBe("start")
		// Past the dot's drawn edge (its radius and half its outline), plus
		// the pad.
		expect(lbl.x).toBeCloseTo((at?.x ?? 0) + DOT_REACH + PAD, 5)
		expect(lbl.y).toBeCloseTo(at?.y ?? 0, 5)
	})
	it("First per label: one end labelled on the first category only", () => {
		const c = mount({
			...DB,
			labels: ENDS.labels,
			cfg: { composedLabels: ENDS.composedLabels, fieldLabelPoints: { y19: "first" } },
		})
		const texts = labelsOf(c).map((l) => l.text)
		expect(texts.filter((t) => t === "20" || t === "30")).toEqual(["20"])
	})
	it("a hover on an Interval ends entry fades the other end's labels with its dots", () => {
		const c = mount({
			...DB,
			labels: ENDS.labels,
			cfg: { composedLabels: ENDS.composedLabels },
			hovered: { field: INTERVAL_ENDS_KEY, value: "y24" },
		})
		expect(labelNamed(c, "40").opacity).toBe(1)
		expect(labelNamed(c, "20").opacity).toBeLessThan(1)
	})
})

describe("interval labels — a box from summary columns", () => {
	it("five labels Right of the mark line up in a column beside the box", () => {
		const c = mount({
			fields: {
				g: "categorical",
				med: "quantitative",
				q1: "quantitative",
				q3: "quantitative",
				min: "quantitative",
				max: "quantitative",
			},
			rows: [{ g: "A", med: "50", q1: "40", q3: "62", min: "20", max: "90" }],
			encodings: { x: "g", y: "med" },
			pairs: [
				["q1", "q3"],
				["min", "max"],
			],
			drawAs: "box",
			labels: {
				x: { field: "g" },
				y: { field: "med" },
				value: { field: null, multiField: true, fields: ["min", "q1", "med", "q3", "max"] },
			},
			cfg: {
				composedLabels: ["min", "q1", "med", "q3", "max"].map((f) => ({ id: f, template: `{${f}}` })),
				barLabelSide: "after",
			},
		})
		const body = c.querySelector('[data-interval-mark="box"] rect')
		const edge = num(body, "x") + num(body, "width")
		const drawn = labelsOf(c)
		expect(drawn.map((l) => l.text).sort()).toEqual(["20", "40", "50", "62", "90"])
		for (const l of drawn) {
			// The box's outline is drawn half a line past its edge.
			expect(l.x).toBeCloseTo(edge + BODY_REACH + PAD, 5)
			expect(l.anchor).toBe("start")
		}
		// Each at its own height; the median on the box's median line.
		expect(labelNamed(c, "40").y).toBeCloseTo(num(body, "y") + num(body, "height"), 5)
		expect(labelNamed(c, "62").y).toBeCloseTo(num(body, "y"), 5)
	})
})

describe("interval labels — a band (Connection) and a fan chart's ends", () => {
	it("bounds on Last label each line's last point, at their own values", () => {
		const c = mount({
			fields: {
				m: "quantitative",
				v: "quantitative",
				lo: "quantitative",
				hi: "quantitative",
				s: "categorical",
			},
			rows: [
				{ m: "1", v: "10", lo: "8", hi: "12", s: "a" },
				{ m: "2", v: "12", lo: "9", hi: "15", s: "a" },
				{ m: "3", v: "14", lo: "10", hi: "18", s: "a" },
				{ m: "1", v: "20", lo: "17", hi: "23", s: "b" },
				{ m: "2", v: "21", lo: "18", hi: "26", s: "b" },
			],
			encodings: { x: "m", y: "v", connection: "s" },
			pairs: [["lo", "hi"]],
			labels: {
				x: { field: "m" },
				y: { field: "v" },
				value: { field: null, multiField: true, fields: ["lo", "hi"] },
			},
			cfg: {
				composedLabels: [
					{ id: "lo", template: "{lo}" },
					{ id: "hi", template: "{hi}" },
				],
				labelPoints: "last",
				fieldLabelPoints: { lo: "last", hi: "last" },
			},
		})
		expect(labelsOf(c).map((l) => l.text).sort()).toEqual(["10", "18", "18", "26"])
		// a's last point (m 3) is right of b's (m 2).
		const tens = labelsOf(c).find((l) => l.text === "10")
		const twentySixes = labelsOf(c).find((l) => l.text === "26")
		expect(tens?.x).toBeGreaterThan(twentySixes?.x ?? Infinity)
		// The low bound below the high one.
		expect(tens?.y).toBeGreaterThan(labelsOf(c).find((l) => l.text === "18" && l.x === tens?.x)?.y ?? 0)
	})
})

describe("interval labels — horizontal charts mirror", () => {
	const H = {
		fields: { clinic: "categorical", rate: "quantitative", lo: "quantitative", hi: "quantitative" } as Record<
			string,
			FieldType
		>,
		rows: [
			{ clinic: "A", rate: "50", lo: "40", hi: "60" },
			{ clinic: "B", rate: "70", lo: "65", hi: "90" },
		],
		encodings: { y: "clinic", x: "rate" },
		pairs: [["lo", "hi"]] as Array<[string, string]>,
	}
	it("Outside the end: left of the low end (text ending there), right of the high end (starting there)", () => {
		const c = mount({
			...H,
			labels: {
				x: { field: "rate" },
				y: { field: "clinic" },
				value: { field: null, multiField: true, fields: ["lo", "hi"] },
			},
			cfg: {
				composedLabels: [
					{ id: "lo", template: "{lo}" },
					{ id: "hi", template: "{hi}" },
				],
				barLabelPosition: "outside-end",
			},
		})
		const line = errorBarLine(marksOf(c, "errorBars")[0])
		const lo = labelNamed(c, "40")
		const hi = labelNamed(c, "60")
		// The same pad from each cap's drawn edge, left and right.
		expect(num(line, "x1") - CAP_REACH - lo.x).toBeCloseTo(PAD, 5)
		expect(lo.anchor).toBe("end")
		expect(hi.x - (num(line, "x2") + CAP_REACH)).toBeCloseTo(PAD, 5)
		expect(hi.anchor).toBe("start")
		expect(lo.y).toBeCloseTo(num(line, "y1"), 5)
	})
	it("First / Last run along the category axis in its DATA order, even when it holds dates running up", () => {
		const at = (labelPoints: "first" | "last") =>
			mount({
				fields: { day: "temporal", rate: "quantitative", lo: "quantitative", hi: "quantitative" },
				rows: [
					{ day: "2024-01-01", rate: "50", lo: "40", hi: "60" },
					// The right-most along the measure: what ranking along X picked.
					{ day: "2024-02-01", rate: "70", lo: "65", hi: "90" },
					{ day: "2024-03-01", rate: "20", lo: "10", hi: "30" },
				],
				encodings: { y: "day", x: "rate" },
				pairs: [["lo", "hi"]],
				labels: { x: { field: "rate" }, y: { field: "day" }, value: { field: "hi" } },
				cfg: { labelPoints },
			})
		let c = at("last")
		const line = (i: number) => errorBarLine(marksOf(c, "errorBars")[i])
		// The dates run UP the axis: March, the last date, is the top-most.
		expect(num(line(2), "y1")).toBeLessThan(num(line(0), "y1"))
		// Last = the latest date, not the bottom-most, nor the right-most.
		expect(labelsOf(c).map((l) => l.text)).toEqual(["30"])
		cleanup()
		c = at("first")
		expect(labelsOf(c).map((l) => l.text)).toEqual(["60"])
	})
	it("…and categories, which run DOWN a horizontal chart, keep the first one on top", () => {
		const c = mount({
			...H,
			labels: { x: { field: "rate" }, y: { field: "clinic" }, value: { field: "hi" } },
			cfg: { labelPoints: "last" },
		})
		// B is the second (last) category, drawn below A.
		expect(labelsOf(c).map((l) => l.text)).toEqual(["90"])
	})
})

describe("ordinary labels are unchanged", () => {
	it("a scatter with no intervals labels each point at its (x, y)", () => {
		const c = mount({
			fields: { a: "quantitative", b: "quantitative" },
			rows: [
				{ a: "1", b: "10" },
				{ a: "2", b: "20" },
			],
			encodings: { x: "a", y: "b" },
			labels: { x: { field: "a" }, y: { field: "b" }, value: { field: "b" } },
			cfg: { barLabelPosition: "outside-end", barLabelSide: "after" },
		})
		const pts = [...c.querySelectorAll("path[transform]")].map(translateOf)
		const ten = labelNamed(c, "10")
		const p = pts.find((q) => Math.abs((q?.x ?? 0) - ten.x) < 0.01)
		// The stored bar placements don't reach a plain scatter.
		expect(ten.y).toBeCloseTo(p?.y ?? NaN, 5)
		expect(ten.anchor).toBe("middle")
	})
})
