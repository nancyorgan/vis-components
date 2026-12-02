import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import type { Dataset } from "../../lib/types"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	loadedDatasetsAtom,
	pasteDataDialogAtom,
	previewVersionIdAtom,
} from "../../store/atoms"
import { DataUpload } from "./DataUpload"

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => () => {},
}))

afterEach(cleanup)

/** The sidebar upload button is a split button, like the editor's Save: the
 *  main segment picks a file, the arrow lists the other ways to add data —
 *  Paste data… (the tray's one dialog) and, with a data set bound, Pick
 *  from the data library…. */

const ID = "ds-menu"

const dataset = (): Dataset =>
	buildDataset({
		id: ID,
		name: "sales",
		fields: [{ name: "a", inferredType: "quantitative" }],
		versions: [
			{ id: "v1", filename: "2024.csv", rows: [{ a: "1" }], createdAt: 0 },
			{ id: "v2", filename: "2025.csv", rows: [{ a: "2" }], createdAt: 1, scoped: true },
		],
	})

const mount = (bound: boolean) => {
	installInMemoryLocalStorage()
	let store: TestStore | null = null
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(loadedDatasetsAtom, bound ? { [ID]: dataset() } : {})
				s.set(currentDatasetIdAtom, bound ? ID : null)
				s.set(currentDataVersionIdsAtom, null)
				s.set(previewVersionIdAtom, null)
			}}
		>
			<DataUpload />
		</TestProvider>
	)
	return store!
}

const openMenu = () => {
	const arrow = screen.getByRole("button", { name: "More ways to add data" })
	expect(arrow.getAttribute("aria-haspopup")).toBe("menu")
	fireEvent.click(arrow)
	return screen.getByRole("menu")
}

describe("DataUpload split button", () => {
	it("keeps the main segment as the file picker", () => {
		mount(false)
		const main = screen.getByRole("button", { name: "Upload CSV…" })
		expect(main.getAttribute("data-tip")).toBe("upload-data")
		expect(document.querySelectorAll('input[type="file"][accept*="csv"]')).toHaveLength(1)
		cleanup()
		mount(true)
		expect(screen.getByRole("button", { name: "Upload data…" })).toBeTruthy()
	})

	it("offers Paste data… with no data set, and it opens the tray's paste dialog", () => {
		const store = mount(false)
		const menu = openMenu()
		const items = [...menu.querySelectorAll('[role="menuitem"]')].map(
			(el) => el.querySelector("div")?.textContent
		)
		expect(items).toEqual(["Paste data…"])
		fireEvent.click(screen.getByRole("menuitem", { name: /Paste data…/ }))
		expect(store.get(pasteDataDialogAtom)).toBe("")
		expect(screen.queryByRole("menu")).toBeNull()
	})

	it("adds Pick from the data library… once a data set is bound", () => {
		mount(true)
		const menu = openMenu()
		const items = [...menu.querySelectorAll('[role="menuitem"]')].map(
			(el) => el.querySelector("div")?.textContent
		)
		expect(items).toEqual(["Paste data…", "Pick from the data library…"])
		fireEvent.click(screen.getByRole("menuitem", { name: /Pick from the data library…/ }))
		const dialog = screen.getByRole("dialog")
		// v2 is scoped to another visual, so a visual with no list doesn't
		// hold it.
		expect(dialog.textContent).toContain("2025.csv")
		expect(dialog.querySelectorAll('input[type="checkbox"]')).toHaveLength(1)
	})

	it("closes the menu on Escape", () => {
		mount(true)
		openMenu()
		fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" })
		expect(screen.queryByRole("menu")).toBeNull()
	})
})
