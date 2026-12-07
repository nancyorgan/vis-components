import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import type { Dataset } from "../../chartBuilder/lib/types"
import { loadedDatasetsAtom, visualsAtom } from "../../chartBuilder/store/atoms"
import { DataPreviewModal } from "./DataPreviewModal"

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children }: React.PropsWithChildren) => <>{children}</>,
	useNavigate: () => () => {},
}))

/** The preview's grid (the real one): the editing chrome — Undo / Redo,
 *  the change summary, Save new version — stays out of sight until the
 *  first change; before it the footer is a hint and Close. */

const ROWS = [
	{ city: "Lima", sales: "10" },
	{ city: "Quito", sales: "20" },
]

const data = (versions = 1): Dataset =>
	buildDataset({
		id: "ds",
		name: "sales",
		fields: [
			{ name: "city", inferredType: "categorical" },
			{ name: "sales", inferredType: "quantitative" },
		],
		versions: Array.from({ length: versions }, (_, i) => ({
			id: `v${i + 1}`,
			filename: `sales-${i + 1}.csv`,
			rows: ROWS,
			createdAt: i + 1,
		})),
	})

let store: TestStore | null = null
const onClose = vi.fn()

const mount = (versions = 1) => {
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(visualsAtom, [])
				s.set(loadedDatasetsAtom, { ds: data(versions) })
			}}
		>
			<DataPreviewModal datasetId="ds" onClose={onClose} onOpenDataset={() => {}} />
		</TestProvider>
	)
	return screen.getByRole("dialog")
}

const cell = (pos: number, col: number): HTMLElement => {
	const rows = [...screen.getByRole("grid").querySelectorAll("tbody tr[role=row]")].filter(
		(tr) => tr.querySelector("td[role=gridcell]") !== null
	)
	const td = rows[pos]?.querySelectorAll("td[role=gridcell]")[col]
	if (!td) throw new Error(`no cell at ${pos},${col}`)
	return td as HTMLElement
}

const typeInto = (pos: number, col: number, value: string) => {
	fireEvent.doubleClick(cell(pos, col))
	const input = screen.getByLabelText("Cell value") as HTMLInputElement
	fireEvent.change(input, { target: { value } })
	fireEvent.keyDown(input, { key: "Enter" })
}

const HINT = "Click a cell to edit. Edits are saved as a new version of this data set."

beforeEach(() => {
	installInMemoryLocalStorage()
	store = null
	onClose.mockClear()
})
afterEach(cleanup)

describe("the preview's editing chrome", () => {
	it("is hidden until the first change, then shows Undo, Redo, the summary and Save", async () => {
		const dialog = mount()
		expect(within(dialog).getByRole("grid")).toBeTruthy()
		expect(dialog.textContent).toContain(HINT)
		expect(within(dialog).queryByRole("button", { name: "Undo" })).toBeNull()
		expect(within(dialog).queryByRole("button", { name: "Redo" })).toBeNull()
		expect(within(dialog).queryByRole("button", { name: "Save new version" })).toBeNull()
		expect(dialog.textContent).not.toContain("No changes yet.")
		expect(dialog.textContent).not.toContain("Saving adds a new version")
		// The footer's Close (the header's × is the other "Close").
		expect(within(dialog).getAllByRole("button", { name: "Close" })).toHaveLength(2)

		typeInto(1, 1, "25")
		expect(dialog.textContent).not.toContain(HINT)
		expect(within(dialog).getByRole("button", { name: "Undo" })).toBeTruthy()
		expect(within(dialog).getByRole("button", { name: "Redo" })).toBeTruthy()
		await waitFor(() => expect(dialog.textContent).toContain("1 cell changed"))
		const save = within(dialog).getByRole("button", {
			name: "Save new version",
		}) as HTMLButtonElement
		await waitFor(() => expect(save.disabled).toBe(false))

		// Undone, the chrome stays (Redo has something to bring back).
		fireEvent.click(within(dialog).getByRole("button", { name: "Undo" }))
		await waitFor(() => expect(dialog.textContent).toContain("No changes yet."))
		expect(
			(within(dialog).getByRole("button", { name: "Redo" }) as HTMLButtonElement).disabled
		).toBe(false)
	})

	it("Save new version adds a version to the data set", async () => {
		const dialog = mount()
		typeInto(0, 1, "11")
		const save = within(dialog).getByRole("button", {
			name: "Save new version",
		}) as HTMLButtonElement
		await waitFor(() => expect(save.disabled).toBe(false))
		fireEvent.click(save)
		await waitFor(() => expect(store!.get(loadedDatasetsAtom).ds!.versions).toHaveLength(2))
		expect(onClose).toHaveBeenCalled()
	})
})

describe("after a delete", () => {
	it("focus lands on the outcome line, not the redrawn grid, so one Escape closes", async () => {
		const dialog = mount(2)
		fireEvent.click(within(dialog).getByRole("button", { name: "More" }))
		fireEvent.click(within(dialog).getByRole("menuitem", { name: "Delete this version…" }))
		fireEvent.click(within(dialog).getByRole("button", { name: "Delete version" }))
		const status = await within(dialog).findByText("Deleted 1 version.")
		// The grid redrew for v1 (its proxy asks for focus as it mounts).
		await waitFor(() => expect(store!.get(loadedDatasetsAtom).ds!.versions).toHaveLength(1))
		expect(document.activeElement).toBe(status)
		fireEvent.keyDown(document.activeElement!, { key: "Escape" })
		expect(onClose).toHaveBeenCalledTimes(1)
	})
})
