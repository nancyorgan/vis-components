import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { paleTint } from "../../../chartBuilder/lib/colorSlotDefaults"
import { SYSTEM_LIGHT_THEME, themeOf } from "../../../chartBuilder/lib/systemThemes"
import type { Theme } from "../../../chartBuilder/lib/types"

import { DistributionRegressionSection } from "./DistributionRegressionSection"
import type { ThemeSetter } from "./types"

afterEach(cleanup)

const THEME: Theme = themeOf(SYSTEM_LIGHT_THEME)

const mount = (theme: Theme = THEME) => {
	const set = vi.fn() as unknown as ThemeSetter
	render(<DistributionRegressionSection theme={theme} set={set} isReadOnly={false} />)
	// The section group starts collapsed; open it like the user would.
	fireEvent.click(
		screen.getByRole("button", { name: /Distribution, regression and intervals/, expanded: false })
	)
	return set as unknown as ReturnType<typeof vi.fn>
}

const hexBox = (label: string) => screen.getByLabelText(`${label} hex`) as HTMLInputElement

describe("DistributionRegressionSection — Intervals", () => {
	it("empty by default, showing the marks-derived colors as placeholders", () => {
		mount()
		expect(hexBox("Interval line").value).toBe("")
		expect(hexBox("Interval line").placeholder).toBe(THEME.defaultFill.toUpperCase())
		expect(hexBox("Interval fill").value).toBe("")
		expect(hexBox("Interval fill").placeholder).toBe(paleTint(THEME.defaultFill).toUpperCase())
	})

	it("writes a typed color, and emptying the box clears the field", () => {
		const set = mount()
		fireEvent.change(hexBox("Interval line"), { target: { value: "#222222" } })
		expect(set).toHaveBeenCalledWith("intervalLineColor", "#222222")
		cleanup()
		const clear = mount({ ...THEME, intervalFillColor: "#EEEEEE" })
		expect(hexBox("Interval fill").value).toBe("#EEEEEE")
		fireEvent.change(hexBox("Interval fill"), { target: { value: "" } })
		expect(clear).toHaveBeenCalledWith("intervalFillColor", undefined)
	})
})

describe("DistributionRegressionSection — Interval thicknesses", () => {
	const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement

	it("empty by default, the built-in 3 px stroke and 1 px outline as placeholders", () => {
		mount()
		expect(box("Line thickness").value).toBe("")
		expect(box("Line thickness").placeholder).toBe("3")
		expect(box("Outline thickness").value).toBe("")
		expect(box("Outline thickness").placeholder).toBe("1")
	})

	it("writes a typed thickness, each to its own field; emptying clears it", () => {
		const set = mount()
		fireEvent.change(box("Line thickness"), { target: { value: "2" } })
		expect(set).toHaveBeenCalledWith("intervalLineThickness", 2)
		fireEvent.change(box("Outline thickness"), { target: { value: "1.5" } })
		expect(set).toHaveBeenCalledWith("intervalOutlineThickness", 1.5)
		cleanup()
		const clear = mount({ ...THEME, intervalLineThickness: 4 })
		expect(box("Line thickness").value).toBe("4")
		fireEvent.change(box("Line thickness"), { target: { value: "" } })
		expect(clear).toHaveBeenCalledWith("intervalLineThickness", undefined)
	})
})
