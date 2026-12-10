import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CHARTS, compose, composeBase, init, labelsBy, ownHue, setSlot } from "../../../../testSupport/legendMatrix"
import { DataLabelsPanel } from "./DataLabelsPanel"
import type { Visual } from "../../lib/types"
import { ChannelOptionsPanel } from "./channelOptions/ChannelOptionsPanel"
import { TestProvider } from "../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { EncodingShelf } from "./EncodingShelf"

vi.mock("react-use-measure", () => ({
	default: () => [
		() => undefined,
		{ width: 800, height: 500, top: 0, left: 0, right: 800, bottom: 500, x: 0, y: 0 },
		() => undefined,
	],
}))

afterEach(cleanup)

/** A variable the chart can't show isn't offered on the shelf, and one
 *  picked before stays, NOT IN EFFECT (Nancy, 2026-12-10): the row says
 *  why. E.g. Saturation or Brightness on a flow by a variable that names
 *  no node. */
describe("a shelf row not in effect", () => {
	const mount = (chartId: string, enc: Record<string, string>, channel: "saturation" | "shape" = "saturation") => {
		const chart = CHARTS.find((c) => c.id === chartId)
		if (!chart) throw new Error(chartId)
		const { visual } = compose(composeBase(chart).visual!, { id: "shelf", enc, post: ownHue("grp") })
		installInMemoryLocalStorage()
		const { container } = render(
			<TestProvider initializeState={init(visual!)}>
				<EncodingShelf channel={channel} />
			</TestProvider>
		)
		return {
			note: container.querySelector("[data-not-in-effect]")?.textContent ?? null,
			label: container.querySelector("label"),
			options: [...container.querySelectorAll("option")].map((o) => o.value),
		}
	}

	it("on a chord, Saturation by a variable that names no node says so, and keeps the pick", () => {
		const row = mount("chord", { hue: "grp", saturation: "sex" })
		expect(row.note).toBe("Not in effect on a chord: its nodes are named by grp and grp_to, not sex.")
		expect(row.label?.className).toContain("italic")
		// Kept, it stays listed; the others that name no node aren't offered.
		expect(row.options).toContain("sex")
		expect(row.options).toContain("grp_to")
		expect(row.options).not.toContain("region")
	})

	it("the list leaves out what the chart can't show there", () => {
		// A chord's nodes are named by grp and grp_to.
		const chord = mount("chord", { hue: "grp" }).options
		expect(chord).toContain("grp")
		expect(chord).toContain("grp_to")
		expect(chord).not.toContain("sex")
		// An area's points by region (on Color): Shape takes what stays the
		// same within a point, not what changes in it.
		const area = mount("area-overlay", { hue: "grp" }, "shape").options
		expect(area).toContain("grp")
		expect(area).toContain("year")
		expect(area).not.toContain("sex")
		// Off those charts, any.
		expect(mount("scatter", { hue: "grp" }).options).toContain("sex")
	})

	it("on a sankey, a variable that names nodes is in effect", () => {
		expect(mount("sankey", { hue: "grp", saturation: "sex" }).note).toBeNull()
		expect(mount("sankey", { hue: "grp", saturation: "region" }).note).toBe(
			"Not in effect on a sankey: its nodes are named by grp and sex, not region."
		)
	})

	it("off a flow, nothing is marked", () => {
		expect(mount("scatter", { hue: "grp", saturation: "sex" }).note).toBeNull()
	})

	it("an area point's Shape by a variable that changes within one point", () => {
		expect(mount("area-overlay", { shape: "sex" }, "shape").note).toBe(
			"Not in effect: an area draws one point per layer at each year, and sex changes within one."
		)
		// By the layers' own variable: in effect.
		expect(mount("area-overlay", { shape: "grp" }, "shape").note).toBeNull()
	})
})

/** A part's own pick kept from before (a Line color by a variable that
 *  changes along each line, which its menu no longer offers) says so under
 *  its "Vary by". */
describe("a part's Vary by not in effect", () => {
	it("a line chart's Line color by a variable that changes along a line", () => {
		const chart = CHARTS.find((c) => c.id === "line")!
		const { visual } = compose(composeBase(chart).visual!, {
			id: "stale",
			post: setSlot("line", "sex", { stored: true }) as (v: Visual) => void,
		})
		installInMemoryLocalStorage()
		const { container } = render(
			<TestProvider initializeState={init(visual!)}>
				<ChannelOptionsPanel channel="hue" />
			</TestProvider>
		)
		// The Line subsection's header: its title is the button's only text.
		const header = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
			(b) => b.getAttribute("aria-expanded") !== null && b.textContent?.trim() === "Line"
		)
		expect(header, "the Line subsection").toBeDefined()
		if (header?.getAttribute("aria-expanded") === "false") fireEvent.click(header)
		const notes = [...container.querySelectorAll(".vc-help")].map((p) => p.textContent)
		expect(notes).toContain("Not in effect: each line is drawn one way, and sex changes along a line.")
	})
})

/** A bar has one data label, drawn from the first of its rows: its Color
 *  row offers only what stays the same within a bar, and a pick kept from
 *  before by one that changes within a bar says it's not in effect. */
describe("a data label's Color by a variable that changes within a bar", () => {
	const panel = (labelHue: string, stored = false) => {
		const chart = CHARTS.find((c) => c.id === "bar-labels")!
		const { visual } = compose(composeBase(chart).visual!, { id: "labels", post: labelsBy(labelHue, { stored }) })
		installInMemoryLocalStorage()
		const { container } = render(
			<TestProvider initializeState={init(visual!)}>
				<DataLabelsPanel />
			</TestProvider>
		)
		const notes = [...container.querySelectorAll("[data-not-in-effect]")].map((p) => p.textContent)
		const select = screen.getAllByLabelText("Color")[0] as HTMLSelectElement
		const options = [...select.options].map((o) => o.value)
		cleanup()
		return { notes, options }
	}

	it("isn't offered", () => {
		const { notes, options } = panel("region")
		expect(notes).toEqual([])
		expect(options).toContain("region")
		expect(options).not.toContain("grp")
	})

	it("kept from before: listed, and not in effect", () => {
		const { notes, options } = panel("grp", true)
		expect(options).toContain("grp")
		expect(notes).toEqual(["Not in effect: each bar has one label, and grp changes within one."])
	})
})
