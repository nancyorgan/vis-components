import { describe, expect, it } from "vitest"
import {
	DEFAULT_DATA_LABELS_CONFIG,
	type ChannelConfigs,
	type DataLabelsConfig,
} from "../../../lib/channelConfig"
import { BAR_LABEL_EDGE_PAD_PX } from "../../../lib/dataLabelsLayout"
import { ptToPx } from "../../../lib/fontUnit"
import { DEFAULT_MAP_CONFIG } from "../../../lib/mapConfig"
import { BASE_MARGIN } from "../../../lib/plotLayout"
import {
	emptyDataLabelsEncodings,
	emptyEncodings,
	type DataLabelsEncodings,
	type DatasetView,
	type Encodings,
	type FieldType,
} from "../../../lib/types"
import { LABEL_RESERVE_PAD_PX, computeDataLabelOverflow } from "./dataLabelReserve"
import { measureMaxLabelWidth } from "./measureText"

/** The edge reserve for labels on a chart's intervals: it draws them where
 *  the layer does — with nothing on the measure axis too — measures the ±
 *  bounds' text, and follows a Placement that hangs the text sideways. */

const view = (
	fields: Record<string, FieldType>,
	rows: Array<Record<string, string>>
): DatasetView => ({
	id: "ds",
	name: "d",
	filename: "d.csv",
	fields: Object.entries(fields).map(([name, inferredType]) => ({ name, inferredType })),
	rows,
	createdAt: 0,
	versionCreatedAt: 0,
	versionId: "v1",
	versionIndex: 1,
	totalVersions: 1,
	isLatest: true,
})

const enc = (over: Partial<Record<keyof Encodings, string>>): Encodings => {
	const out = emptyEncodings()
	for (const [ch, field] of Object.entries(over)) out[ch as keyof Encodings] = { field: field ?? null }
	return out
}
const pairs = (list: Array<[string, string]>): ChannelConfigs => ({
	interval: { pairs: list.map(([from, to]) => ({ from, to })) },
})
const labels = (over: Partial<DataLabelsEncodings>): DataLabelsEncodings => ({
	...emptyDataLabelsEncodings(),
	...over,
})
const cfg = (over: Partial<DataLabelsConfig> = {}): DataLabelsConfig => ({
	...DEFAULT_DATA_LABELS_CONFIG,
	...over,
})
const labelPx = (text: string, dataLabels: DataLabelsConfig): number => {
	const fontPx = ptToPx(dataLabels.fontSize)
	const measured = measureMaxLabelWidth(
		[text],
		dataLabels.fontFamily,
		fontPx,
		dataLabels.fontWeight,
		dataLabels.italic
	)
	return measured > 0 ? measured : text.length * fontPx * 0.55
}
const cap = (n: number) => Math.max(0, Math.ceil(n))
const reserveAt = (text: string, dataLabels: DataLabelsConfig, fraction: number, side: "left" | "right") =>
	cap(labelPx(text, dataLabels) * fraction + LABEL_RESERVE_PAD_PX - BASE_MARGIN[side])

const base = { overrides: {}, mapConfig: DEFAULT_MAP_CONFIG }

const LONG_LO = "1111111111111111111"
const LONG_HI = "9999999999999999999"
const RANGE = view({ city: "categorical", lo: "quantitative", hi: "quantitative" }, [
	{ city: "a", lo: LONG_LO, hi: LONG_HI },
])

describe("computeDataLabelOverflow — on a chart's intervals", () => {
	it("x + interval: labels at interval values reserve, with nothing on Y", () => {
		const dataLabels = cfg()
		const r = computeDataLabelOverflow({
			...base,
			dataset: RANGE,
			encodings: enc({ x: "city" }),
			channelConfigs: pairs([["lo", "hi"]]),
			dataLabels,
			dataLabelsEncodings: labels({ x: { field: "city" }, value: { field: "hi" } }),
		})
		expect(r.right).toBe(reserveAt(LONG_HI, dataLabels, 0.5, "right"))
	})

	it("'— none —' on the measure row draws no labels, so it reserves nothing", () => {
		const r = computeDataLabelOverflow({
			...base,
			dataset: RANGE,
			encodings: enc({ x: "city" }),
			channelConfigs: pairs([["lo", "hi"]]),
			dataLabels: cfg(),
			dataLabelsEncodings: labels({
				x: { field: "city" },
				y: { field: null, none: true },
				value: { field: "hi" },
			}),
		})
		expect(r).toEqual({ left: 0, right: 0 })
	})

	it("horizontal, Outside the end: the high end's text starts past it (right), the low end's ends before it (left)", () => {
		const dataLabels = cfg({
			composedLabels: [
				{ id: "lo", template: "{lo}" },
				{ id: "hi", template: "{hi}" },
			],
			fieldBarPlacements: { hi: { position: "outside-end" } },
		})
		const only = (key: "lo" | "hi") =>
			computeDataLabelOverflow({
				...base,
				dataset: RANGE,
				encodings: enc({ y: "city" }),
				channelConfigs: pairs([["lo", "hi"]]),
				dataLabels: {
					...dataLabels,
					composedLabels: [{ id: key, template: `{${key}}` }],
					fieldBarPlacements: { [key]: { position: "outside-end" } },
				},
				dataLabelsEncodings: labels({
					y: { field: "city" },
					value: { field: null, multiField: true, fields: [key] },
				}),
			})
		const hi = only("hi")
		expect(hi.left).toBe(0)
		expect(hi.right).toBe(
			cap(BAR_LABEL_EDGE_PAD_PX + labelPx(LONG_HI, dataLabels) + LABEL_RESERVE_PAD_PX - BASE_MARGIN.right)
		)
		const lo = only("lo")
		expect(lo.right).toBe(0)
		expect(lo.left).toBe(
			cap(BAR_LABEL_EDGE_PAD_PX + labelPx(LONG_LO, dataLabels) + LABEL_RESERVE_PAD_PX - BASE_MARGIN.left)
		)
	})

	it("a ± bound's text is measured as though it were a column", () => {
		const dataLabels = cfg({ alignment: "left" })
		const r = computeDataLabelOverflow({
			...base,
			dataset: view({ g: "categorical", score: "quantitative", margin: "quantitative" }, [
				{ g: "a", score: "123456789012345", margin: "1" },
			]),
			encodings: enc({ x: "g", y: "score", interval: "margin" }),
			channelConfigs: {},
			dataLabels,
			dataLabelsEncodings: labels({
				x: { field: "g" },
				y: { field: "score" },
				value: { field: "score high" },
			}),
		})
		expect(r.right).toBe(reserveAt("123456789012346", dataLabels, 1, "right"))
	})
})

describe("computeDataLabelOverflow — horizontal bars, Outside the end", () => {
	const bars = (rows: Array<Record<string, string>>) =>
		view({ cat: "categorical", val: "quantitative" }, rows)
	const run = (rows: Array<Record<string, string>>) => {
		const dataLabels = cfg({ alignment: "center", barLabelPosition: "outside-end" })
		return {
			dataLabels,
			r: computeDataLabelOverflow({
				...base,
				dataset: bars(rows),
				encodings: enc({ y: "cat", length: "val" }),
				channelConfigs: {},
				dataLabels,
				dataLabelsEncodings: labels({
					y: { field: "cat" },
					x: { field: "val" },
					value: { field: "cat" },
				}),
			}),
		}
	}
	const NAME = "a long category name here"
	it("positive bars: the text starts past the tip — the whole width on the right, none on the left", () => {
		const { dataLabels, r } = run([{ cat: NAME, val: "5" }])
		expect(r.left).toBe(0)
		expect(r.right).toBe(
			cap(BAR_LABEL_EDGE_PAD_PX + labelPx(NAME, dataLabels) + LABEL_RESERVE_PAD_PX - BASE_MARGIN.right)
		)
	})
	it("a negative bar's label ends before its tip, so the left reserves too", () => {
		const { r } = run([
			{ cat: NAME, val: "5" },
			{ cat: "b", val: "-5" },
		])
		expect(r.left).toBeGreaterThan(0)
	})
})
