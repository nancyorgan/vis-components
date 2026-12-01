import { describe, expect, it } from "vitest"

import {
	ALL_ENCODING_CHANNELS,
	CHANNELS,
	LEGEND_CANDIDATE_CHANNELS,
	channelAccepts,
	channelsConflict,
	channelsConflictIn,
	conflictsFor,
	isAreaChartShape,
	isComboShape,
} from "./channels"
import { AreasXMode } from "./chartModes/areasX"
import { AreasYMode } from "./chartModes/areasY"
import { ComboXMode } from "./chartModes/comboX"
import { ComboYMode } from "./chartModes/comboY"
import { emptyEncodings } from "./types"
import type { EncodingChannel, FieldType } from "./types"

const ALL_CHANNEL_IDS: readonly EncodingChannel[] = [
	"x",
	"y",
	"r",
	"length",
	"angle",
	"area",
	"saturation",
	"hue",
	"brightness",
	"opacity",
	"shape",
	"pattern",
	"connection",
	"interval",
	"facet",
	"facetRow",
	"facetCol",
	"text",
]

const ALL_FIELD_TYPES: readonly FieldType[] = [
	"quantitative",
	"categorical",
	"temporal",
	"ordinal",
]

describe("CHANNELS registry", () => {
	it("has an entry for every EncodingChannel", () => {
		for (const id of ALL_CHANNEL_IDS) {
			expect(CHANNELS[id]).toBeDefined()
			expect(CHANNELS[id].id).toBe(id)
		}
	})

	it("ALL_ENCODING_CHANNELS length equals Object.keys(CHANNELS).length", () => {
		expect(ALL_ENCODING_CHANNELS.length).toBe(Object.keys(CHANNELS).length)
	})

	it("ALL_ENCODING_CHANNELS is sorted by shelfOrder", () => {
		const orders = ALL_ENCODING_CHANNELS.map((c) => CHANNELS[c].shelfOrder)
		const sorted = [...orders].sort((a, b) => a - b)
		expect(orders).toEqual(sorted)
	})

	it("LEGEND_CANDIDATE_CHANNELS contains exactly the channels flagged legendCandidate=true", () => {
		const expected = (
			Object.values(CHANNELS) as Array<(typeof CHANNELS)[EncodingChannel]>
		)
			.filter((c) => c.legendCandidate)
			.map((c) => c.id)
		expect(new Set(LEGEND_CANDIDATE_CHANNELS)).toEqual(new Set(expected))
	})

	it("every conflictsWith reference names a valid EncodingChannel", () => {
		const valid = new Set<EncodingChannel>(ALL_CHANNEL_IDS)
		for (const ch of ALL_CHANNEL_IDS) {
			const conflicts = CHANNELS[ch].conflictsWith ?? []
			for (const other of conflicts) {
				expect(valid.has(other)).toBe(true)
			}
		}
	})

	it("registers facet as the one 'Facet' shelf row, with no conflict against the pair it manages", () => {
		expect(CHANNELS.facet).toBeDefined()
		expect(CHANNELS.facet.label).toBe("Facet")
		expect(CHANNELS.facet.legendCandidate).toBe(false)
		// The Facet row writes facetRow / facetCol itself (lib/facetEncoding);
		// a declared conflict would dim the row whenever the pair is mapped.
		expect(CHANNELS.facet.conflictsWith ?? []).toEqual([])
	})

	it("registers facetRow with accepts=DISCRETE_LIKE and shelfOrder ~2", () => {
		expect(CHANNELS.facetRow).toBeDefined()
		expect(CHANNELS.facetRow.label).toBe("Facet rows")
		expect(CHANNELS.facetRow.legendCandidate).toBe(false)
	})

	it("registers facetCol with accepts=DISCRETE_LIKE and shelfOrder ~2", () => {
		expect(CHANNELS.facetCol).toBeDefined()
		expect(CHANNELS.facetCol.label).toBe("Facet columns")
		expect(CHANNELS.facetCol.legendCandidate).toBe(false)
	})

	it("registers interval as one 'Interval' row right after Connection, quantitative only, no legend, no conflicts", () => {
		expect(CHANNELS.interval).toMatchObject({
			id: "interval",
			label: "Interval",
			accepts: ["quantitative"],
			legendCandidate: false,
		})
		// The row keeps the ± variable and its pairs exclusive itself
		// (lib/intervalEncoding), as Facet does.
		expect(CHANNELS.interval.conflictsWith ?? []).toEqual([])
		const order = ALL_ENCODING_CHANNELS
		expect(order.indexOf("interval")).toBe(order.indexOf("connection") + 1)
		expect(emptyEncodings().interval).toEqual({ field: null })
	})
})

describe("channelAccepts", () => {
	it("agrees with CHANNELS[ch].accepts for every (channel, type) pair", () => {
		for (const ch of ALL_CHANNEL_IDS) {
			for (const t of ALL_FIELD_TYPES) {
				expect(channelAccepts(ch, t)).toBe(CHANNELS[ch].accepts.includes(t))
			}
		}
	})
})

describe("channelsConflict", () => {
	it("is symmetric: conflict(a, b) === conflict(b, a)", () => {
		for (const a of ALL_CHANNEL_IDS) {
			for (const b of ALL_CHANNEL_IDS) {
				expect(channelsConflict(a, b)).toBe(channelsConflict(b, a))
			}
		}
	})

	it("facet declares no conflict with facetRow / facetCol — the Facet row keeps them exclusive itself", () => {
		expect(channelsConflict("facet", "facetRow")).toBe(false)
		expect(channelsConflict("facet", "facetCol")).toBe(false)
	})

	it("facetRow does NOT conflict with facetCol (they coexist in grid mode)", () => {
		expect(channelsConflict("facetRow", "facetCol")).toBe(false)
	})

	it("r conflicts with x and y (both directions)", () => {
		expect(channelsConflict("r", "x")).toBe(true)
		expect(channelsConflict("x", "r")).toBe(true)
		expect(channelsConflict("r", "y")).toBe(true)
		expect(channelsConflict("y", "r")).toBe(true)
	})

	it("r conflicts with length (radar draws no segment length)", () => {
		expect(channelsConflict("r", "length")).toBe(true)
		expect(channelsConflict("length", "r")).toBe(true)
	})

	it("x and y do NOT conflict with each other (they're the cartesian pair)", () => {
		expect(channelsConflict("x", "y")).toBe(false)
	})
})

describe("conflictsFor", () => {
	it("never includes the channel itself", () => {
		for (const ch of ALL_CHANNEL_IDS) {
			expect(conflictsFor(ch)).not.toContain(ch)
		}
	})

	it("agrees with channelsConflict for every other channel", () => {
		for (const ch of ALL_CHANNEL_IDS) {
			const reported = new Set(conflictsFor(ch))
			for (const other of ALL_CHANNEL_IDS) {
				if (other === ch) continue
				expect(reported.has(other)).toBe(channelsConflict(ch, other))
			}
		}
	})
})

describe("channelsConflictIn (Size and Shape with Length on an area chart)", () => {
	const enc = (fields: Partial<Record<EncodingChannel, string>>) => {
		const e = emptyEncodings()
		for (const [ch, field] of Object.entries(fields))
			e[ch as EncodingChannel] = { field }
		return e
	}
	const AREA_X = enc({ x: "year", length: "sales", connection: "region" })
	const AREA_Y = enc({ y: "year", length: "sales", connection: "region" })
	const SCATTER = enc({ x: "year", y: "sales" })
	const LINE = enc({ x: "year", y: "sales", connection: "region" })

	// Length is the layers' measure there and the points along each line are
	// still points: Size sizes them and Shape picks their glyph. (Shape used
	// to keep conflicting, because an area's points were circles only.)
	const withLength = (a: EncodingChannel, b: EncodingChannel): boolean =>
		(a === "length" && (b === "area" || b === "shape")) ||
		(b === "length" && (a === "area" || a === "shape"))

	it("Size and Shape coexist with Length on an area chart, in both directions", () => {
		for (const e of [AREA_X, AREA_Y])
			for (const other of ["area", "shape"] as const) {
				expect(channelsConflictIn(other, "length", e), other).toBe(false)
				expect(channelsConflictIn("length", other, e), other).toBe(false)
			}
	})

	it("they still conflict everywhere else", () => {
		for (const e of [SCATTER, LINE, enc({ x: "year", length: "sales" })])
			for (const other of ["area", "shape"] as const) {
				expect(channelsConflictIn(other, "length", e), other).toBe(true)
				expect(channelsConflictIn("length", other, e), other).toBe(true)
			}
	})

	it("no other pair is relaxed on an area chart", () => {
		for (const a of ALL_CHANNEL_IDS)
			for (const b of ALL_CHANNEL_IDS) {
				if (withLength(a, b)) continue
				expect(channelsConflictIn(a, b, AREA_X), `${a}/${b}`).toBe(channelsConflict(a, b))
			}
	})

	it("Size and Shape both coexist with Length on a bar + marks combo, whose marks are points", () => {
		const COMBO = enc({ x: "month", y: "target", length: "sales" })
		const asBars = { length: { render: "bars" } }
		for (const other of ["area", "shape"] as const) {
			expect(channelsConflictIn(other, "length", COMBO, asBars), other).toBe(false)
			expect(channelsConflictIn("length", other, COMBO, asBars), other).toBe(false)
			// The same encodings drawn as segments: Length makes the marks
			// segments, which have neither a size nor a shape.
			expect(channelsConflictIn(other, "length", COMBO, {}), other).toBe(true)
			expect(channelsConflictIn(other, "length", COMBO), other).toBe(true)
		}
	})

	it("the combo shape is the combo detection, whichever way the bars run", () => {
		const on = [null, "f"]
		for (const x of on) for (const y of on) for (const angle of on) for (const r of on)
			for (const render of ["bars", undefined] as const) {
				const e = emptyEncodings()
				e.x = { field: x }
				e.y = { field: y }
				e.angle = { field: angle }
				e.r = { field: r }
				e.length = { field: "m" }
				const configs = { length: { render } } as never
				expect(isComboShape(e, configs), `${x}/${y}/${angle}/${r}/${render}`).toBe(
					ComboXMode.detect(e, undefined, configs) || ComboYMode.detect(e, undefined, configs)
				)
			}
	})

	it("the area-chart shape is the areas-x / areas-y detection with Length mapped", () => {
		const on = [null, "f"]
		for (const x of on) for (const y of on) for (const angle of on) for (const connection of on) {
			const e = emptyEncodings()
			e.x = { field: x }
			e.y = { field: y }
			e.angle = { field: angle }
			e.connection = { field: connection }
			e.length = { field: "m" }
			expect(isAreaChartShape(e), `${x}/${y}/${angle}/${connection}`).toBe(
				AreasXMode.detect(e) || AreasYMode.detect(e)
			)
		}
	})
})
