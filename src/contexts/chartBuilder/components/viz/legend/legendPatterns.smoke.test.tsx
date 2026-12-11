import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TestProvider } from "../../../../../testSupport/TestProvider"
import { CHARTS, composeBase, init } from "../../../../../testSupport/legendMatrix"
import type { Visual } from "../../../lib/types"
import { Legend } from "../Legend"

/** A LEVEL'S PATTERN IN THE LEGEND IS THE ONE ITS MARKS WEAR, whichever
 *  picks the chart reads it from. Each was found drawing differently from
 *  prod (Nancy, 2026-12-11): a radar's polygons read their own picks
 *  (`polygonOverrides`), a line reads the Pattern menu's line picks
 *  (`dashOverrides`), and a hierarchy's Pattern can follow its top-level
 *  group (a derived variable, no column). */

afterEach(cleanup)

const draw = (visual: Visual) =>
	render(
		<TestProvider initializeState={init(visual)}>
			<Legend />
		</TestProvider>
	).container

/** Each level's swatch, by its label: the pattern tile ids it fills with
 *  and its line's dash. */
const swatchOf = (c: HTMLElement, level: string) => {
	const svg = c.querySelector(`[data-legend-label="${level}"]`)?.parentElement?.querySelector("svg") ?? null
	return {
		tiles: [...(svg?.querySelectorAll("pattern") ?? [])].map((p) => p.id),
		dash: svg?.querySelector('line[data-vc-swatch-part="line"]')?.getAttribute("stroke-dasharray") ?? null,
	}
}

const chart = (id: string) => {
	const c = CHARTS.find((x) => x.id === id)
	if (!c) throw new Error(`no matrix chart ${id}`)
	const v = composeBase(c).visual
	if (!v) throw new Error(`${id} didn't compose`)
	return v
}
const withConfigs = (v: Visual, patch: (cc: Record<string, unknown>) => void, enc: Record<string, unknown> = {}): Visual => {
	// Top-level keys only are replaced, so a shallow copy keeps the base untouched.
	const configs = { ...v.channelConfigs } as unknown as Record<string, unknown>
	patch(configs)
	return { ...v, encodings: { ...v.encodings, ...enc } as Visual["encodings"], channelConfigs: configs as unknown as Visual["channelConfigs"] }
}

describe("a level's pattern in the legend is its marks'", () => {
	it("a treemap's Pattern by its top-level group tiles each level as the chart does", () => {
		const v = withConfigs(chart("treemap"), () => {}, {
			hue: { field: null, measureSource: "rootGroup" },
			pattern: { field: null, measureSource: "rootGroup" },
		})
		const c = draw(v)
		const levels = [...c.querySelectorAll("[data-legend-label]")].map((l) => l.getAttribute("data-legend-label") ?? "")
		expect(levels.length).toBeGreaterThan(1)
		// Every level draws a tile; the first two levels' differ (each by its place).
		for (const l of levels) expect(swatchOf(c, l).tiles, l).toHaveLength(1)
		expect(swatchOf(c, levels[0] ?? "").tiles[0]).not.toBe(swatchOf(c, levels[1] ?? "").tiles[0])
	})

	it("a filled radar's polygons wear their own picks (`polygonOverrides`), not the default by order", () => {
		// "Chartwiz vs Graphtron": A takes the stripes, B the dots — the
		// default by order is the other way round.
		const v = withConfigs(
			chart("radar-filled"),
			(cc) => {
				cc.pattern = { ...(cc.pattern as object), overrides: {}, polygonOverrides: { A: 1, B: 0 } }
			},
			{ hue: { field: "grp" }, pattern: { field: "grp" } }
		)
		const c = draw(v)
		expect(swatchOf(c, "A").tiles.join(" ")).toMatch(/vc-pat-1-/)
		expect(swatchOf(c, "B").tiles.join(" ")).toMatch(/vc-pat-0-/)
	})

	it("a line's dash is the Pattern menu's line pick (`dashOverrides`), not its fill pick", () => {
		// "Bus delays lines": every fill pick "none", no line picks — the lines
		// draw the dash cycle by order, the legend's line too.
		const v = withConfigs(
			chart("line"),
			(cc) => {
				cc.pattern = { ...(cc.pattern as object), overrides: { A: "none", B: "none", C: "none" }, dashOverrides: {} }
			},
			{ hue: { field: "grp" }, pattern: { field: "grp" } }
		)
		const c = draw(v)
		const dashes = ["A", "B", "C"].map((l) => swatchOf(c, l).dash)
		expect(dashes.some((d) => d !== null)).toBe(true)
		// Each level its own dash, as the lines tell them apart.
		expect(new Set(dashes).size).toBe(3)
	})
})
