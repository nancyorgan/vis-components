import { createStore } from "jotai"
import { describe, expect, it } from "vitest"

import {
	CHARTS,
	casesOf,
	compose,
	composeBase,
	DARK,
	DEPS,
	FILL_PALETTE,
	init,
	LIGHT,
	ROWS,
	type MatrixTheme,
} from "../../../../testSupport/legendMatrix"
import { legendPlanOpenAtom, legendPlanSeparateAtom, legendPlanV2Atom, partsContextAtom } from "../../store/legendPlan"
import { editVisual } from "../chartSpec"
import type { LegendChannel } from "../labelsConfig"
import { legendView } from "../legendView"
import { legendPlanOfVisual, legendTitleGroups } from "./visualLegends"

/** THE PURE LEGEND PLAN AGAINST THE EDITOR'S. `legendPlanOfVisual` composes
 *  what the store composes, for the settings API; over every chart and
 *  "Vary by" of the legend matrix, each title row the sidebar shows must be
 *  one pure legend's keys, less only keys the chart draws no legend for (the
 *  pure plan counts every entry live). */

const titleRowsOf = (visual: NonNullable<ReturnType<typeof composeBase>["visual"]>, mt: MatrixTheme) => {
	const s = createStore()
	init(visual, mt)(s)
	const view = legendView({
		drawn: s.get(legendPlanV2Atom),
		open: s.get(legendPlanOpenAtom),
		separate: s.get(legendPlanSeparateAtom),
		parts: s.get(partsContextAtom),
	})
	return view.titles.map((t) => t.keys)
}

const mismatches = (mt: MatrixTheme): { out: string[]; checked: number } => {
	const out: string[] = []
	let checked = 0
	for (const chart of CHARTS) {
		const base = composeBase(chart, mt).visual
		if (!base) continue
		for (const c of [{ id: "base" }, ...casesOf(chart)]) {
			const v = c.id === "base" ? base : compose(base, c, mt).visual
			if (!v) continue
			const rows = titleRowsOf(v, mt)
			const drawn = new Set(rows.flat())
			const pure = legendTitleGroups(legendPlanOfVisual(v, { rows: ROWS, fields: DEPS.fields, theme: mt.theme }))
			for (const row of rows) {
				checked += 1
				const want = [...row].sort().join(" ")
				const match = pure.find((g) => g.filter((k) => drawn.has(k)).sort().join(" ") === want)
				if (!match) out.push(`${chart.id} › ${c.id}: the sidebar's title row [${want}]; pure groups ${pure.map((g) => `[${g.join(" ")}]`).join(" ")}`)
			}
		}
	}
	return { out, checked }
}

describe("legendPlanOfVisual holds to the editor's legends", () => {
	for (const mt of [LIGHT, FILL_PALETTE, DARK])
		it(`every sidebar title row is one pure legend's keys (${mt.id})`, () => {
			const { out, checked } = mismatches(mt)
			expect(out).toEqual([])
			// Not vacuous: the matrix draws hundreds of legends.
			expect(checked).toBeGreaterThan(400)
		})
})

describe("a program titles a combined legend as the sidebar does", () => {
	it("clearing the title reaches every key of the legend, a part's Vary by too", () => {
		// Find a combined legend holding a part's key (`color:line`, …).
		let found: { v: NonNullable<ReturnType<typeof composeBase>["visual"]>; group: LegendChannel[] } | null = null
		for (const chart of CHARTS) {
			const v = composeBase(chart).visual
			if (!v) continue
			for (const c of casesOf(chart)) {
				const cv = compose(v, c).visual
				if (!cv) continue
				const group = titleRowsOf(cv, LIGHT).find((g) => g.length > 1 && g.some((k) => k.includes(":")))
				if (group) {
					found = { v: cv, group }
					break
				}
			}
			if (found) break
		}
		expect(found).not.toBeNull()
		const { v, group } = found as NonNullable<typeof found>
		const part = group.find((k) => k.includes(":")) as LegendChannel
		const shelf = group.find((k) => !k.includes(":")) ?? group[0]
		// An older title on the part's key, then the program clears the legend's.
		const titled = { ...v, labelsConfig: { ...v.labelsConfig, legendTitles: { [part]: "Old" } } }
		const { visual, problems } = editVisual(titled, { settings: { labelsConfig: { legendTitles: { [shelf as string]: "" } } } } as never, DEPS)
		expect(problems).toEqual([])
		for (const k of group) expect(visual.labelsConfig.legendTitles[k], k).toBe("")
	})
})
