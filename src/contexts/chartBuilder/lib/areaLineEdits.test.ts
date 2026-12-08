import { describe, expect, it } from "vitest"

import { adoptKeptAreaLine, dropKeptAreaLine, keptAreaLineColors } from "./areaLineEdits"
import { applySettings } from "./applySettings"
import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type ColorSlotConfig,
} from "./channelConfig"
import { CATEGORICAL_HUE_PALETTE } from "./scales"
import { LIGHT_THEME_BASE } from "./systemThemes"
import { emptyEncodings, type FieldType, type Visual } from "./types"
import { newVisualDraft } from "./visualDefaults"

/** Color → Line on an area chart over a Line item kept from a line chart:
 *  the rows show what the item draws, the first edit adopts it, a palette
 *  or one line color drops it — in the panel and the settings API alike. */

const rows = [
	{ year: "2019", sales: "5", sex: "Female", tier: "a" },
	{ year: "2020", sales: "7", sex: "Female", tier: "a" },
	{ year: "2019", sales: "6", sex: "Male", tier: "b" },
	{ year: "2020", sales: "9", sex: "Male", tier: "b" },
]
const encodings = { ...emptyEncodings(), hue: { field: "sex" }, connection: { field: "sex" } }

const keptLine = (over: Partial<ColorSlotConfig> = {}): ColorSlotConfig => ({
	field: "sex",
	singleColor: "#000000",
	hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { Female: "#3cc98f", Male: "#8e81ee" } },
	palette: [...CATEGORICAL_HUE_PALETTE],
	...over,
})

const configs = (over: Partial<ChannelConfigs> = {}): ChannelConfigs => ({
	...EMPTY_CHANNEL_CONFIGS,
	categoricalPalette: [...CATEGORICAL_HUE_PALETTE],
	hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { Female: "#daf8ed", Male: "#e8e6fc" } },
	connection: { fill: "area", linePalette: ["#ff8a00", "#3d99ec"], linePaletteId: "th", lineColors: {} } as never,
	colorSlots: { line: keptLine() },
	...over,
})

const kept = (c: ChannelConfigs) => keptAreaLineColors({ configs: c, encodings, hueType: "categorical", rows })

describe("keptAreaLineColors", () => {
	it("each level's color as the kept item draws it", () => {
		expect(kept(configs())).toEqual({ Female: "#3cc98f", Male: "#8e81ee" })
	})

	it("its rules win over its colors", () => {
		const c = configs({ colorSlots: { line: keptLine({ colorRules: [{ condition: '=="Male"', color: "#123456" }] }) } })
		expect(kept(c)).toEqual({ Female: "#3cc98f", Male: "#123456" })
	})

	it("on another variable it reaches the line as its one color", () => {
		const c = configs({ colorSlots: { line: keptLine({ field: "tier", singleColor: "#abcdef" }) } })
		expect(kept(c)).toEqual({ Female: "#abcdef", Male: "#abcdef" })
	})

	it("nothing kept: null", () => {
		expect(kept(configs({ colorSlots: {} }))).toBeNull()
	})
})

describe("adopting and dropping the kept item", () => {
	it("adopting: the drawn colors become the rows' own picks, the item goes", () => {
		const c = configs()
		const next = adoptKeptAreaLine(c, kept(c))
		expect(next.colorSlots?.line).toBeUndefined()
		expect(next.connection?.lineColors).toEqual({ Female: "#3cc98f", Male: "#8e81ee" })
		// The palette stays, so a row's reset goes back to it.
		expect(next.connection?.linePalette).toEqual(["#ff8a00", "#3d99ec"])
	})

	it("dropping: the item goes, the picks stay as they were", () => {
		const next = dropKeptAreaLine(configs())
		expect(next.colorSlots?.line).toBeUndefined()
		expect(next.connection?.lineColors).toEqual({})
	})

	it("nothing kept: unchanged", () => {
		const c = configs({ colorSlots: {} })
		expect(adoptKeptAreaLine(c, {})).toBe(c)
		expect(dropKeptAreaLine(c)).toBe(c)
	})
})

describe("the settings API does what the rows do", () => {
	const theme = LIGHT_THEME_BASE
	const fields: Array<{ name: string; type: FieldType }> = [
		{ name: "year", type: "quantitative" },
		{ name: "sales", type: "quantitative" },
		{ name: "sex", type: "categorical" },
		{ name: "tier", type: "categorical" },
	]
	const area = (): Visual => {
		const draft = newVisualDraft(theme)
		return {
			id: "vs-1",
			name: "Area",
			folderId: null,
			datasetId: "ds-1",
			createdAtVersionId: null,
			...draft,
			thumbnail: null,
			createdAt: 1,
			updatedAt: 1,
			encodings: {
				...draft.encodings,
				x: { field: "year" },
				length: { field: "sales" },
				hue: { field: "sex" },
				connection: { field: "sex" },
			},
			channelConfigs: configs(),
		}
	}
	const apply = (patch: Record<string, unknown>) => {
		const r = applySettings(area(), patch, { theme, fields, rows, mintId: (at) => at })
		expect(r.problems).toEqual([])
		return r.visual.channelConfigs
	}

	it("a pick for one level adopts the item: the other level keeps its drawn color", () => {
		const c = apply({ channelConfigs: { connection: { lineColors: { Female: "#ff0000" } } } })
		expect(c.colorSlots?.line).toBeUndefined()
		expect(c.connection?.lineColors).toEqual({ Female: "#ff0000", Male: "#8e81ee" })
	})

	it("a palette pick drops the item", () => {
		const c = apply({ channelConfigs: { connection: { linePaletteId: "other", linePalette: ["#111111", "#222222"] } } })
		expect(c.colorSlots?.line).toBeUndefined()
		expect(c.connection?.linePalette).toEqual(["#111111", "#222222"])
	})

	it("a patch that sets the item itself keeps it", () => {
		const c = apply({
			channelConfigs: { colorSlots: { line: { singleColor: "#999999" } }, connection: { lineColors: { Female: "#ff0000" } } },
		})
		expect(c.colorSlots?.line).toBeDefined()
	})
})
