import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import { buildDataset } from "../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import {
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_DATA_LABELS_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type ConnectionPointSampling,
} from "../../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG, DEFAULT_TOOLTIP_CONFIG } from "../../lib/labelsConfig"
import { emptyDataLabelsEncodings, emptyEncodings, type Encodings, type FieldType } from "../../lib/types"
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
} from "../../store/atoms"

import { ScatterPlot } from "./ScatterPlot"

/** Connection → "Show points" First / Last on a chart with intervals (with
 *  Connection mapped they draw as a band): the
 *  points are picked in the line axis's DATA order — the same order the
 *  interval data labels' First / Last follow — so the shown "last" point
 *  and the labelled "last" point are one point, even on a horizontal band
 *  chart whose dates run UP the Y axis. Charts without intervals keep pixel
 *  order. */

const DATASET_ID = "ds-show-points-intervals"
const INNER = { x0: 100, y0: 50, x1: 500, y1: 350 }

const FIELDS: Record<string, FieldType> = {
	day: "temporal",
	rate: "quantitative",
	lo: "quantitative",
	hi: "quantitative",
	series: "categorical",
}
const ROWS = [
	{ day: "2024-01-01", rate: "50", lo: "40", hi: "60", series: "s" },
	{ day: "2024-02-01", rate: "70", lo: "65", hi: "90", series: "s" },
	{ day: "2024-03-01", rate: "20", lo: "10", hi: "30", series: "s" },
]

const mount = (opts: {
	encodings: Partial<Record<keyof Encodings, string>>
	sampling: ConnectionPointSampling
	intervals: boolean
	labelLast?: boolean
}) => {
	installInMemoryLocalStorage()
	const encodings = emptyEncodings()
	for (const [ch, field] of Object.entries(opts.encodings))
		encodings[ch as keyof Encodings] = { field: field ?? null }
	const ds = buildDataset({
		id: DATASET_ID,
		name: "sp",
		fields: Object.entries(FIELDS).map(([name, inferredType]) => ({ name, inferredType })),
		rows: ROWS,
	})
	const configs: ChannelConfigs = {
		...EMPTY_CHANNEL_CONFIGS,
		connection: { ...DEFAULT_CONNECTION_CONFIG, pointSampling: opts.sampling },
		...(opts.intervals ? { interval: { pairs: [{ from: "lo", to: "hi" }] } } : {}),
	}
	const init = (snap: TestStore) => {
		snap.set(loadedDatasetsAtom, { [DATASET_ID]: ds })
		snap.set(currentDatasetIdAtom, DATASET_ID)
		snap.set(previewVersionIdAtom, null)
		snap.set(currentEncodingsAtom, encodings)
		snap.set(currentChannelConfigsAtom, configs)
		snap.set(currentLabelsAtom, DEFAULT_LABELS_CONFIG)
		snap.set(currentDataLabelsConfigAtom, {
			...DEFAULT_DATA_LABELS_CONFIG,
			...(opts.labelLast ? { labelPoints: "last" as const } : {}),
		})
		snap.set(currentDataLabelsEncodingsAtom, {
			...emptyDataLabelsEncodings(),
			...(opts.labelLast
				? { x: { field: "rate" }, y: { field: "day" }, value: { field: "rate" } }
				: {}),
		})
		snap.set(currentFieldOverridesAtom, {})
		snap.set(currentFieldLevelOrdersAtom, {})
		snap.set(currentTooltipConfigAtom, DEFAULT_TOOLTIP_CONFIG)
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

/** The point markers drawn (each a glyph path placed by translate). */
const pointsOf = (c: HTMLElement) =>
	[...c.querySelectorAll("path[transform]")]
		.map((el) => /^translate\(([-\d.]+),([-\d.]+)\)/.exec(el.getAttribute("transform") ?? ""))
		.filter((m): m is RegExpExecArray => m !== null)
		.map((m) => ({ x: Number(m[1]), y: Number(m[2]) }))

describe("Show points First / Last on a chart with intervals", () => {
	const band = { y: "day", x: "rate", connection: "series" }

	it("a horizontal band chart picks the LAST DATE, the top-most point, as Last", () => {
		const c = mount({ encodings: band, sampling: "last-only", intervals: true })
		const shown = pointsOf(c)
		expect(shown).toHaveLength(1)
		// March is the latest date; dates run up, so it is the top-most row.
		// Its rate (20) sits left-most along X.
		const all = pointsOf(mount({ encodings: band, sampling: "all", intervals: true }))
		const minY = Math.min(...all.map((p) => p.y))
		expect(shown[0]?.y).toBeCloseTo(minY, 5)
	})

	it("…and the earliest date, the bottom-most point, as First", () => {
		const c = mount({ encodings: band, sampling: "first-only", intervals: true })
		const shown = pointsOf(c)
		const all = pointsOf(mount({ encodings: band, sampling: "all", intervals: true }))
		expect(shown).toHaveLength(1)
		expect(shown[0]?.y).toBeCloseTo(Math.max(...all.map((p) => p.y)), 5)
	})

	it("the shown last point is the labelled last point", () => {
		const c = mount({ encodings: band, sampling: "last-only", intervals: true, labelLast: true })
		const labels = [...c.querySelectorAll("[data-vc-data-labels] text")].map((t) => t.textContent)
		expect(labels).toEqual(["20"])
		const [shown] = pointsOf(c)
		const all = pointsOf(mount({ encodings: band, sampling: "all", intervals: true }))
		expect(shown?.y).toBeCloseTo(Math.min(...all.map((p) => p.y)), 5)
	})

	it("a chart without intervals keeps pixel order (left to right)", () => {
		const c = mount({ encodings: { x: "day", y: "rate", connection: "series" }, sampling: "last-only", intervals: false })
		const shown = pointsOf(c)
		const all = pointsOf(mount({ encodings: { x: "day", y: "rate", connection: "series" }, sampling: "all", intervals: false }))
		expect(shown).toHaveLength(1)
		expect(shown[0]?.x).toBeCloseTo(Math.max(...all.map((p) => p.x)), 5)
	})
})
