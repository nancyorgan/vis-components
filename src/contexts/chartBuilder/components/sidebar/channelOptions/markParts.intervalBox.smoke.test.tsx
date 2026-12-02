import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { createElement } from "react"
import { afterEach, describe, expect, it } from "vitest"

import { buildDataset as buildDatasetFixture } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import {
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type StoredIntervalDrawAs,
} from "../../../lib/channelConfig"
import { paleTint } from "../../../lib/colorSlotDefaults"
import { LIGHT_THEME_BASE } from "../../../lib/systemThemes"
import { emptyEncodings, type EncodingChannel, type Encodings, type Theme } from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	themeAtom,
} from "../../../store/atoms"

import { CHANNEL_PANELS } from "./channelPanels"

/** The intervals' own parts, Interval fill and Interval line, in the menus
 *  that style parts — each only while what it styles is drawn. Intervals
 *  drawn as a Box hide the points (each box's median line stands in for
 *  them), so the menus that style points offer nothing for them — only the
 *  Interval parts that style the boxes. Every other Draw as keeps the
 *  points, and their sections. */

const ID = "ds-interval-box-parts"

const ENC: Encodings = { ...emptyEncodings(), x: { field: "svc" }, y: { field: "median" } }

/** The store of the last mount, to read what a control stored. */
let store: TestStore | null = null

const mount = (
	channel: EncodingChannel,
	drawAs: StoredIntervalDrawAs,
	more: Partial<ChannelConfigs> = {},
	encodings: Encodings = ENC,
	theme?: Theme
) => {
	installInMemoryLocalStorage()
	const dataset = buildDatasetFixture({
		id: ID,
		name: "summary",
		filename: "summary.csv",
		fields: [
			{ name: "svc", inferredType: "categorical" },
			{ name: "median", inferredType: "quantitative" },
			{ name: "q1", inferredType: "quantitative" },
			{ name: "q3", inferredType: "quantitative" },
			{ name: "series", inferredType: "categorical" },
		],
		rows: [
			{ svc: "A", median: "4", q1: "3", q3: "6", series: "s" },
			{ svc: "B", median: "3", q1: "2", q3: "4", series: "s" },
		],
	})
	const configs: ChannelConfigs = {
		...EMPTY_CHANNEL_CONFIGS,
		...more,
		interval: { pairs: [{ from: "q1", to: "q3" }], drawAs },
	}
	const init = (snap: TestStore) => {
		store = snap
		snap.set(loadedDatasetsAtom, { [ID]: dataset })
		snap.set(currentDatasetIdAtom, ID)
		snap.set(previewVersionIdAtom, null)
		snap.set(currentEncodingsAtom, encodings)
		snap.set(currentChannelConfigsAtom, configs)
		snap.set(currentFieldOverridesAtom, {})
		snap.set(currentFieldLevelOrdersAtom, {})
		if (theme) snap.set(themeAtom, theme)
	}
	return render(
		<TestProvider initializeState={init}>{createElement(CHANNEL_PANELS[channel])}</TestProvider>
	).container
}

/** The panel's subsection titles, in order (an unlabeled disclosure — a
 *  palette picker's — is not a subsection). */
const sections = (c: HTMLElement): string[] =>
	[...c.querySelectorAll("button[aria-expanded]")]
		.map((b) => b.textContent?.trim() ?? "")
		.filter((t) => t !== "")

afterEach(cleanup)

describe("menus while intervals draw as a Box", () => {
	const BOX_PARTS = ["Interval fill", "Interval line"]

	it("Color, Opacity and Saturation list only the Interval parts", () => {
		for (const channel of ["hue", "opacity", "saturation"] as const) {
			expect(sections(mount(channel, "box")), channel).toEqual(BOX_PARTS)
			cleanup()
		}
	})

	it("Size has no point size and no point outline, only the Interval line", () => {
		const c = mount("area", "box")
		expect(sections(c)).toEqual(["Interval line"])
		expect(c.textContent).toContain("This chart draws no points")
	})

	it("Pattern lists only the Interval fill and the Interval line", () => {
		expect(sections(mount("pattern", "box"))).toEqual(["Interval fill", "Interval line"])
	})

	it("Shape has no glyph to pick", () => {
		expect(mount("shape", "box").textContent).toContain("no shape to pick")
	})

	it("Connection offers no stems (no points to run them from), but still says what mapping it does", () => {
		const c = mount("connection", "box")
		expect(sections(c)).not.toContain("Connect points to axis")
		expect(c.textContent).toContain("Map a variable to Connection")
	})
})

describe("menus with nothing on the measure axis (range bars): the intervals draw alone", () => {
	const ALONE: Encodings = { ...emptyEncodings(), x: { field: "svc" } }

	// (Ticks need two pairs; lib/markParts.test.ts covers them.)
	it("Bars and Error bars draw no points: Color, Size and Shape offer none", () => {
		for (const drawAs of ["bars", "errorBars"] as const) {
			const color = sections(mount("hue", drawAs, {}, ALONE))
			expect(color, drawAs).not.toContain("Point fill")
			expect(color, drawAs).not.toContain("Point outline")
			expect(color, drawAs).toContain("Interval line")
			cleanup()
			const size = mount("area", drawAs, {}, ALONE)
			expect(sections(size), drawAs).toEqual(["Interval line"])
			expect(size.textContent, drawAs).toContain("This chart draws no points")
			expect(size.querySelector('input[aria-label="Size"]'), drawAs).toBeNull()
			cleanup()
			expect(mount("shape", drawAs, {}, ALONE).textContent, drawAs).toContain("no shape to pick")
			cleanup()
		}
	})

	it("a Segment's ends are points: their items stay, but for a pattern and a turn they don't take", () => {
		expect(sections(mount("hue", "segment", {}, ALONE)).slice(0, 2)).toEqual(["Point fill", "Point outline"])
		cleanup()
		expect(mount("shape", "segment", {}, ALONE).textContent).not.toContain("no shape to pick")
		cleanup()
		expect(sections(mount("pattern", "segment", {}, ALONE))).toEqual(["Interval line"])
		cleanup()
		expect(mount("angle", "segment", {}, ALONE).textContent).toContain("marks don't turn")
		cleanup()
		// With a measure position the chart's points draw too, and turn.
		expect(mount("angle", "segment").textContent).not.toContain("marks don't turn")
	})
})

describe("menus by Draw as", () => {
	it("Bars keep the points' parts beside both Interval parts", () => {
		expect(sections(mount("hue", "bars"))).toEqual(["Point fill", "Point outline", "Interval fill", "Interval line"])
		cleanup()
		expect(sections(mount("area", "bars"))).toEqual(expect.arrayContaining(["Point outline", "Interval line"]))
	})

	it("error bars, a segment and ticks have no body: only the Interval line", () => {
		for (const drawAs of ["errorBars", "segment"] as const) {
			expect(sections(mount("hue", drawAs)), drawAs).toEqual(["Point fill", "Point outline", "Interval line"])
			cleanup()
			expect(sections(mount("pattern", drawAs)), drawAs).not.toContain("Interval fill")
			cleanup()
		}
	})
})

describe("the Interval items' changed dots and defaults", () => {
	/** Whether the subsection titled `title` lights its changed dot. */
	const dotted = (c: HTMLElement, title: string): boolean => {
		const header = [...c.querySelectorAll("button[aria-expanded]")].find(
			(b) => b.textContent?.trim() === title
		)
		return !!header?.querySelector('[data-tip="customized-dot"]')
	}

	it("untouched: no dot; a stored edit: the item's dot", () => {
		const plain = mount("hue", "box")
		expect(dotted(plain, "Interval line")).toBe(false)
		cleanup()
		const edited = mount("hue", "box", {
			colorSlots: { intervalLine: { field: null, singleColor: "#123456" } },
		})
		expect(dotted(edited, "Interval line")).toBe(true)
		expect(dotted(edited, "Interval fill")).toBe(false)
	})

	/** The single-color swatch an Interval item shows, opened. */
	const swatchOf = (c: HTMLElement, title: string): string | null => {
		const header = [...c.querySelectorAll("button[aria-expanded]")].find(
			(b) => b.textContent?.trim() === title
		) as HTMLButtonElement
		if (header.getAttribute("aria-expanded") === "false") fireEvent.click(header)
		const card = header.closest(".vc-jump-target") as HTMLElement
		return card.querySelector("[data-color]")?.getAttribute("data-color") ?? null
	}

	it("untouched, the swatches show the theme's Interval colors, or the marks' color and its pale version", () => {
		const plain = mount("hue", "box", {}, ENC, LIGHT_THEME_BASE)
		expect(swatchOf(plain, "Interval line")).toBe(LIGHT_THEME_BASE.defaultFill)
		expect(swatchOf(plain, "Interval fill")).toBe(paleTint(LIGHT_THEME_BASE.defaultFill))
		cleanup()
		const themed = { ...LIGHT_THEME_BASE, intervalLineColor: "#222222", intervalFillColor: "#eeeeee" }
		const c = mount("hue", "box", {}, ENC, themed)
		expect(swatchOf(c, "Interval line")).toBe("#222222")
		expect(swatchOf(c, "Interval fill")).toBe("#eeeeee")
		// Following the theme is the untouched state: no dot, nothing stored.
		expect(dotted(c, "Interval line")).toBe(false)
		expect(dotted(c, "Interval fill")).toBe(false)
		expect(store?.get(currentChannelConfigsAtom).colorSlots).toBeUndefined()
	})
})

describe("Opacity → Interval fill: its untouched level follows the Draw as", () => {
	const BAND: Encodings = { ...ENC, connection: { field: "series" } }
	/** Open the Interval fill subsection; its slider and value box. */
	const intervalFill = (c: HTMLElement) => {
		const header = [...c.querySelectorAll("button[aria-expanded]")].find(
			(b) => b.textContent?.trim() === "Interval fill"
		) as HTMLButtonElement
		if (header.getAttribute("aria-expanded") === "false") fireEvent.click(header)
		const card = header.closest(".vc-jump-target") as HTMLElement
		return {
			slider: within(card).getByLabelText("Opacity") as HTMLInputElement,
			value: () => Number((within(card).getByLabelText("Opacity value") as HTMLInputElement).value),
			dotted: () => !!header.querySelector('[data-tip="customized-dot"]'),
		}
	}
	const stored = () => store?.get(currentChannelConfigsAtom).opacitySlots?.intervalFill

	it("a band reads 0.3 untouched, a box 1; neither stored", () => {
		const band = mount("opacity", "box", {}, BAND)
		expect(sections(band)).toEqual(["Line", "Point fill", "Point outline", "Interval fill"])
		expect(intervalFill(band).value()).toBeCloseTo(0.3, 5)
		expect(intervalFill(band).dotted()).toBe(false)
		expect(stored()).toBeUndefined()
		cleanup()
		const box = mount("opacity", "box")
		expect(intervalFill(box).value()).toBe(1)
	})

	it("a level of its own is stored and dotted; setting it back to the default stores nothing", () => {
		const c = mount("opacity", "box", {}, BAND)
		fireEvent.change(intervalFill(c).slider, { target: { value: "0.5" } })
		expect(stored()).toEqual({ field: null, level: 0.5 })
		expect(intervalFill(c).dotted()).toBe(true)
		fireEvent.change(intervalFill(c).slider, { target: { value: "0.3" } })
		expect(stored()).toBeUndefined()
		expect(intervalFill(c).dotted()).toBe(false)
	})
})
