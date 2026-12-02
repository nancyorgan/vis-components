import { coerceCategory } from "../../../lib/aggregators/distributions"
import {
	DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
	type ChannelConfigs,
} from "../../../lib/channelConfig"
import type { ComputedOverlay } from "../../../lib/computedOverlay"
import { intervalDrawsFill, type IntervalPlan } from "../../../lib/intervals"
import { fillTargetPreview, type PatternDefItem } from "../../../lib/resolveLayerColor"
import type { AestheticScales } from "../../../store/useAestheticScales"

import { overlayStyler } from "./distributions"
import { intervalLevels } from "../../../lib/intervalsVariable"
import { intervalPainter } from "./intervals"

type Row = Record<string, unknown>

/** What one body's swatches preview (`fillTargetPreview`). */
export type BodyPreview = ReturnType<typeof fillTargetPreview>

/** The Pattern menu's previews for a body target — the violin / box
 *  overlay's bodies or the intervals' — resolved through the SAME paint the
 *  chart draws them with (`overlayStyler`, `intervalStyler`) and the same
 *  tile and ink rules (`fillTargetPreview`), so each level's chips show the
 *  body that level styles: its own fill (a Color-following Interval fill or
 *  Violin / box fill draws one color per Color level), and the ink the chart
 *  pairs on it.
 *
 *  A body's pattern category reads off its row, as the chart's does: an
 *  interval's own row, a violin / box's first row of its category. A level
 *  previews on the FIRST body whose row holds it ("a mark built from many
 *  rows reads its first"); the default (no-variable) row on the first body.
 *  Null where the chart draws no such body. */
export type BodyPatternPreview = {
	forLevel: (field: string, level: string) => BodyPreview | null
	first: BodyPreview | null
}

type Paint = Pick<PatternDefItem, "fill" | "satUnit" | "briUnit"> & { preModulationFill: string }

const keyOf = (v: unknown): string | null =>
	v === undefined || v === null || String(v) === "" ? null : String(v)

export const bodyPatternPreview = (args: {
	kind: "violinFill" | "intervalFill"
	rows: ReadonlyArray<Row>
	/** RENDER-side configs (`renderChannelConfigsAtom`): the slots'
	 *  Color-following defaults folded in, as the chart reads them. */
	channelConfigs: ChannelConfigs
	aestheticScales: AestheticScales
	interval: IntervalPlan | null
	overlay: ComputedOverlay | null
}): BodyPatternPreview | null => {
	const { kind, rows, channelConfigs, aestheticScales } = args
	// Each body: the row its pattern category reads off, and its paint.
	let bodyRows: ReadonlyArray<Row>
	let paintOf: (row: Row) => Paint
	if (kind === "intervalFill") {
		const plan = args.interval
		if (!plan || !intervalDrawsFill(plan.drawAs)) return null
		// A bar or a box is one row; a band is one series, styled by its
		// first row (`renderIntervalMarks`).
		const series = plan.drawAs === "band" ? plan.seriesField : null
		if (series) {
			const seen = new Set<string>()
			const firsts: Row[] = []
			for (const r of rows) {
				const k = keyOf(r[series])
				if (k === null || seen.has(k)) continue
				seen.add(k)
				firsts.push(r)
			}
			bodyRows = firsts
		} else bodyRows = rows
		// While a part varies by "Intervals" each interval's body is its own
		// (its row's stand-in per interval, `intervalPainter`), so a level of
		// Intervals previews the first body of that interval.
		const painter = intervalPainter({ plan, channelConfigs, aestheticScales })
		if (painter.byIntervals) {
			const slots = intervalLevels(plan, "fill").map((l) => l.slot)
			const stands: Row[] = []
			for (const r of bodyRows) for (const slot of slots) stands.push(painter.markRow(r, slot))
			bodyRows = stands
		}
		paintOf = painter.paintOf
	} else {
		const overlay = args.overlay
		if (!overlay) return null
		const categoryField = overlay.categoryField ?? ""
		const style = overlayStyler({
			rowsForChart: rows,
			categoryField,
			overlay: {
				...DEFAULT_DISTRIBUTION_OVERLAY_CONFIG,
				...channelConfigs[overlay.valueAxis]?.distributionOverlay,
			},
			channelConfigs,
			aestheticScales,
		})
		// One body per category, in first-seen order (the single-variable
		// shape: one body, the first row's).
		const firsts: Row[] = []
		if (categoryField) {
			const seen = new Set<string>()
			for (const r of rows) {
				const cat = coerceCategory(r[categoryField])
				if (cat === null || seen.has(cat)) continue
				seen.add(cat)
				firsts.push(r)
			}
		} else if (rows[0]) firsts.push(rows[0])
		bodyRows = firsts
		paintOf = (row) => style(categoryField ? (coerceCategory(row[categoryField]) ?? "") : "")
	}
	const preview = (row: Row): BodyPreview => {
		const paint = paintOf(row)
		return fillTargetPreview(
			{
				fill: paint.fill,
				preModulationHue: paint.preModulationFill,
				satUnit: paint.satUnit,
				briUnit: paint.briUnit,
			},
			aestheticScales,
			channelConfigs
		)
	}
	// The first body per level of a field, built once per field asked.
	const byField = new Map<string, Map<string, Row>>()
	const firstByLevel = (field: string): Map<string, Row> => {
		let map = byField.get(field)
		if (!map) {
			map = new Map()
			for (const r of bodyRows) {
				const k = keyOf(r[field])
				if (k !== null && !map.has(k)) map.set(k, r)
			}
			byField.set(field, map)
		}
		return map
	}
	const first = bodyRows[0]
	return {
		forLevel: (field, level) => {
			const row = firstByLevel(field).get(level)
			return row ? preview(row) : null
		},
		first: first ? preview(first) : null,
	}
}
