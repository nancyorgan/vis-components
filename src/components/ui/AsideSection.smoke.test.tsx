import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
	sectionTintsAtom,
	sidebarCollapsedAtom,
} from "../../contexts/chartBuilder/store/atoms"
import { installInMemoryLocalStorage } from "../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../testSupport/TestProvider"
import { AsideSection, SECTION_COLOR_HOLD_MS } from "./AsideSection"

/** A sidebar section: a quick click on its name opens / closes it; pressing
 *  and holding the name (or its context menu) opens the "Section color"
 *  popover, whose pick recolors the section and is kept for the person in
 *  localStorage — not with the visual. */

const TINTS_KEY = "vis-components:sectionTints"

let saved = new Map<string, string>()
beforeEach(() => {
	saved = installInMemoryLocalStorage()
	vi.useFakeTimers()
})
afterEach(() => {
	cleanup()
	vi.useRealTimers()
})

const mount = () => {
	let store: TestStore | undefined
	const { container } = render(
		<TestProvider initializeState={(s) => (store = s)}>
			<AsideSection title="Legend">
				<p>Legend options</p>
			</AsideSection>
			<button type="button">Elsewhere</button>
		</TestProvider>
	)
	return {
		wrapper: () => container.firstElementChild as HTMLElement,
		tints: () => store?.get(sectionTintsAtom),
		collapsed: () => store?.get(sidebarCollapsedAtom),
	}
}

const header = () => screen.getByRole("button", { name: "Legend" })
const isOpen = () => header().getAttribute("aria-expanded") === "true"
const picker = () => screen.queryByRole("group", { name: "Legend section color" })
const chip = (name: string) => screen.getByRole("button", { name })

/** A quick click as a browser sends it: down, up, click. */
const quickClick = (el: HTMLElement) => {
	fireEvent.pointerDown(el, { button: 0, clientX: 5, clientY: 5 })
	act(() => vi.advanceTimersByTime(80))
	fireEvent.pointerUp(el, { button: 0, clientX: 5, clientY: 5 })
	fireEvent.click(el)
}

/** Press and keep the button down for the full hold. */
const holdDown = (el: HTMLElement) => {
	fireEvent.pointerDown(el, { button: 0, clientX: 5, clientY: 5 })
	act(() => vi.advanceTimersByTime(SECTION_COLOR_HOLD_MS))
}

describe("AsideSection", () => {
	it("opens and closes on a quick click without showing the picker", () => {
		const s = mount()
		expect(isOpen()).toBe(true)
		expect(screen.getByText("Legend options")).toBeTruthy()

		quickClick(header())
		expect(isOpen()).toBe(false)
		expect(screen.queryByText("Legend options")).toBeNull()
		expect(s.collapsed()).toEqual({ Legend: true })
		act(() => vi.advanceTimersByTime(SECTION_COLOR_HOLD_MS * 2))
		expect(picker()).toBeNull()

		quickClick(header())
		expect(isOpen()).toBe(true)
		expect(picker()).toBeNull()
		// Purple by default: no tint attribute, nothing stored.
		expect(s.wrapper().hasAttribute("data-vc-tint")).toBe(false)
		expect(saved.has(TINTS_KEY)).toBe(false)
	})

	it("fills the hold bar while pressed and opens the picker after the hold", () => {
		mount()
		fireEvent.pointerDown(header(), { button: 0, clientX: 5, clientY: 5 })
		expect(header().className).toContain("after:scale-x-100")
		act(() => vi.advanceTimersByTime(SECTION_COLOR_HOLD_MS - 1))
		expect(picker()).toBeNull()
		act(() => vi.advanceTimersByTime(1))
		expect(picker()).not.toBeNull()
		expect(header().className).toContain("after:scale-x-0")

		// The release's click doesn't also close the section.
		fireEvent.pointerUp(header(), { button: 0 })
		fireEvent.click(header())
		expect(isOpen()).toBe(true)
		expect(picker()).not.toBeNull()

		// The next ordinary click toggles again (and closes the picker).
		fireEvent.pointerDown(header(), { button: 0 })
		fireEvent.pointerUp(header(), { button: 0 })
		fireEvent.click(header())
		expect(isOpen()).toBe(false)
		expect(picker()).toBeNull()
	})

	it("calls the hold off when the press moves away or ends early", () => {
		mount()
		fireEvent.pointerDown(header(), { button: 0, clientX: 5, clientY: 5 })
		fireEvent.pointerMove(header(), { clientX: 20, clientY: 5 })
		act(() => vi.advanceTimersByTime(SECTION_COLOR_HOLD_MS))
		expect(picker()).toBeNull()

		fireEvent.pointerDown(header(), { button: 0, clientX: 5, clientY: 5 })
		fireEvent.pointerLeave(header())
		act(() => vi.advanceTimersByTime(SECTION_COLOR_HOLD_MS))
		expect(picker()).toBeNull()

		// A small wobble is still a hold.
		fireEvent.pointerDown(header(), { button: 0, clientX: 5, clientY: 5 })
		fireEvent.pointerMove(header(), { clientX: 9, clientY: 8 })
		act(() => vi.advanceTimersByTime(SECTION_COLOR_HOLD_MS))
		expect(picker()).not.toBeNull()
	})

	it("offers the seven colors in order, the current one pressed", () => {
		mount()
		holdDown(header())
		const group = picker()
		expect(group).not.toBeNull()
		const chips = Array.from(group?.querySelectorAll("button") ?? [])
		expect(chips.map((b) => b.getAttribute("aria-label"))).toEqual([
			"Purple",
			"Bright blue",
			"Emerald",
			"Orange",
			"Hot pink",
			"Maroon",
			"Black",
		])
		expect(chips.map((b) => b.getAttribute("aria-pressed"))).toEqual([
			"true",
			"false",
			"false",
			"false",
			"false",
			"false",
			"false",
		])
		expect(chips.map((b) => b.getAttribute("title"))).toEqual(
			chips.map((b) => b.getAttribute("aria-label"))
		)
		expect(chips[1]?.getAttribute("style")).toContain(
			"var(--vc-tint-swatch-blue)"
		)
		// Rendered outside the (tinted) section, so it stays neutral.
		expect(group?.closest("[data-vc-tint]")).toBeNull()
		// The popover is for the eye only: the header keeps its name, so
		// `getByRole("button", { name: "Legend" })` still finds it.
		expect(header().getAttribute("title")).toBeNull()
	})

	it("picking a color tints the section and keeps the choice", () => {
		const s = mount()
		holdDown(header())
		fireEvent.pointerUp(header(), { button: 0 })
		fireEvent.click(header())

		fireEvent.click(chip("Hot pink"))
		expect(picker()).toBeNull()
		expect(s.wrapper().getAttribute("data-vc-tint")).toBe("pink")
		expect(s.tints()).toEqual({ Legend: "pink" })
		expect(JSON.parse(saved.get(TINTS_KEY) ?? "null")).toEqual({
			Legend: "pink",
		})
		// Picking didn't open / close the section.
		expect(isOpen()).toBe(true)

		// Reopened, the pick is the pressed chip.
		holdDown(header())
		expect(chip("Hot pink").getAttribute("aria-pressed")).toBe("true")
		expect(chip("Purple").getAttribute("aria-pressed")).toBe("false")
	})

	it("Purple puts the section back to normal and forgets the choice", () => {
		saved.set(TINTS_KEY, '{"Legend":"green","Caption":"black"}')
		const s = mount()
		expect(s.wrapper().getAttribute("data-vc-tint")).toBe("green")

		holdDown(header())
		fireEvent.click(chip("Purple"))
		expect(s.wrapper().hasAttribute("data-vc-tint")).toBe(false)
		expect(s.tints()).toEqual({ Caption: "black" })
		expect(JSON.parse(saved.get(TINTS_KEY) ?? "null")).toEqual({
			Caption: "black",
		})
	})

	it("reads a stored color it doesn't know as purple", () => {
		saved.set(TINTS_KEY, '{"Legend":"magenta"}')
		const s = mount()
		expect(s.wrapper().hasAttribute("data-vc-tint")).toBe(false)
		saved.set(TINTS_KEY, "not json")
		cleanup()
		const again = mount()
		expect(again.wrapper().hasAttribute("data-vc-tint")).toBe(false)
	})

	it("opens from the context menu without toggling, focus on the current color", () => {
		saved.set(TINTS_KEY, '{"Legend":"orange"}')
		mount()
		header().focus()
		// The Menu key / Shift+F10: a key, then the context menu.
		fireEvent.keyDown(header(), { key: "F10", shiftKey: true })
		const notPrevented = fireEvent.contextMenu(header())
		expect(notPrevented).toBe(false)
		expect(picker()).not.toBeNull()
		expect(isOpen()).toBe(true)
		expect(document.activeElement).toBe(chip("Orange"))

		// Arrows move between the chips, wrapping.
		fireEvent.keyDown(chip("Orange"), { key: "ArrowRight" })
		expect(document.activeElement).toBe(chip("Hot pink"))
		fireEvent.keyDown(chip("Hot pink"), { key: "End" })
		expect(document.activeElement).toBe(chip("Black"))
		fireEvent.keyDown(chip("Black"), { key: "ArrowRight" })
		expect(document.activeElement).toBe(chip("Purple"))
		fireEvent.keyDown(chip("Purple"), { key: "ArrowLeft" })
		expect(document.activeElement).toBe(chip("Black"))

		// A keyboard pick hands focus back to the section's name.
		fireEvent.click(chip("Black"))
		expect(picker()).toBeNull()
		expect(document.activeElement).toBe(header())
		expect(header().closest("[data-vc-tint]")?.getAttribute("data-vc-tint")).toBe(
			"black"
		)
	})

	it("a right-click opens it and leaves focus where it was", () => {
		mount()
		fireEvent.pointerDown(header(), { button: 2 })
		fireEvent.contextMenu(header())
		expect(picker()).not.toBeNull()
		expect(document.activeElement).not.toBe(chip("Purple"))
		// No click follows a right-click; the next real click toggles.
		quickClick(header())
		expect(isOpen()).toBe(false)
	})

	it("Escape closes it and returns focus to the section's name", () => {
		mount()
		fireEvent.keyDown(header(), { key: "ContextMenu" })
		fireEvent.contextMenu(header())
		expect(document.activeElement).toBe(chip("Purple"))

		fireEvent.keyDown(chip("Purple"), { key: "Escape" })
		expect(picker()).toBeNull()
		expect(document.activeElement).toBe(header())
		expect(isOpen()).toBe(true)
	})

	it("a press outside closes it without picking", () => {
		const s = mount()
		holdDown(header())
		fireEvent.pointerUp(header(), { button: 0 })
		fireEvent.click(header())
		expect(picker()).not.toBeNull()

		fireEvent.pointerDown(screen.getByRole("button", { name: "Elsewhere" }))
		expect(picker()).toBeNull()
		expect(s.wrapper().hasAttribute("data-vc-tint")).toBe(false)
		expect(saved.has(TINTS_KEY)).toBe(false)
	})

	it("Tab past the last color closes it onto the section's name", () => {
		mount()
		fireEvent.keyDown(header(), { key: "ContextMenu" })
		fireEvent.contextMenu(header())
		fireEvent.keyDown(chip("Purple"), { key: "End" })
		fireEvent.keyDown(chip("Black"), { key: "Tab" })
		expect(picker()).toBeNull()
		expect(document.activeElement).toBe(header())
	})

	it("a non-collapsible section has no gesture but shows a stored color", () => {
		saved.set(TINTS_KEY, '{"Notes":"blue"}')
		const { container } = render(
			<TestProvider>
				<AsideSection title="Notes" collapsible={false}>
					<p>Body</p>
				</AsideSection>
			</TestProvider>
		)
		expect(screen.queryByRole("button")).toBeNull()
		expect(
			(container.firstElementChild as HTMLElement).getAttribute("data-vc-tint")
		).toBe("blue")
	})
})
