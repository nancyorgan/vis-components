import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createPortal } from "react-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { uploadNoticeAtom } from "../store/atoms"
import type { UploadResult } from "../store/useCreateNewDataset"

import { DataDrawer } from "./drawer/DataDrawer"
import { csvDropErrorAtom, useCsvFileDrop } from "./useCsvFileDrop"

const upload = vi.fn(async (_file: File): Promise<UploadResult> => ({ ok: true }))

vi.mock("../store/useCreateNewDataset", async (importOriginal) => ({
	...(await importOriginal<typeof import("../store/useCreateNewDataset")>()),
	useHandleCsvUpload: () => upload,
}))

/** A CSV dropped anywhere on the editor uploads through the upload button's
 *  handler; other drags, other files, drops inside a dialog and drops a
 *  nested target took are left alone. */

beforeEach(() => {
	installInMemoryLocalStorage()
	upload.mockClear()
	upload.mockImplementation(async () => ({ ok: true }))
})
afterEach(cleanup)

/** The editor root in miniature: the hook's handlers on a box holding a
 *  plain child, a child that takes its own drops, and a portal. */
const Harness = () => {
	const { dragOver, handlers } = useCsvFileDrop()
	return (
		<div data-testid="root" {...handlers}>
			{dragOver && <div data-testid="overlay">Drop the CSV to upload</div>}
			<div data-testid="chart">chart</div>
			<div data-testid="own-target" onDrop={(e) => e.preventDefault()}>
				image slot
			</div>
			{createPortal(<div data-testid="portaled">dialog body</div>, document.body)}
		</div>
	)
}

const mount = () => {
	let store: TestStore | null = null
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
			}}
		>
			<Harness />
		</TestProvider>
	)
	return store!
}

const csv = () => new File(["a,b\n1,2"], "sales.csv", { type: "text/csv" })
const files = (...list: File[]) => ({ dataTransfer: { types: ["Files"], files: list } })
const text = () => ({ dataTransfer: { types: ["text/plain"], files: [] } })

describe("useCsvFileDrop", () => {
	it("shows the overlay over the editor and uploads a dropped CSV", async () => {
		mount()
		const chart = screen.getByTestId("chart")
		fireEvent.dragEnter(chart, files(csv()))
		expect(screen.getByTestId("overlay")).toBeTruthy()
		const file = csv()
		fireEvent.drop(chart, files(file))
		expect(screen.queryByTestId("overlay")).toBeNull()
		await waitFor(() => expect(upload).toHaveBeenCalledWith(file))
	})

	it("hides the overlay when the drag leaves", () => {
		mount()
		const chart = screen.getByTestId("chart")
		fireEvent.dragEnter(screen.getByTestId("root"), files(csv()))
		fireEvent.dragEnter(chart, files(csv()))
		fireEvent.dragLeave(screen.getByTestId("root"), files(csv()))
		expect(screen.getByTestId("overlay")).toBeTruthy()
		fireEvent.dragLeave(chart, files(csv()))
		expect(screen.queryByTestId("overlay")).toBeNull()
	})

	it("ignores drags that carry no files (field reorder, folders, palettes)", () => {
		mount()
		const chart = screen.getByTestId("chart")
		fireEvent.dragEnter(chart, text())
		expect(screen.queryByTestId("overlay")).toBeNull()
		fireEvent.drop(chart, text())
		expect(upload).not.toHaveBeenCalled()
	})

	it("refuses a file that isn't a CSV, saying so in the tray", () => {
		const store = mount()
		fireEvent.drop(
			screen.getByTestId("chart"),
			files(new File(["x"], "logo.png", { type: "image/png" }))
		)
		expect(upload).not.toHaveBeenCalled()
		expect(store.get(csvDropErrorAtom)).toBe("Only CSV files can be dropped.")
	})

	it("passes the upload's refusal and its size note on", async () => {
		const store = mount()
		upload.mockImplementationOnce(async () => ({ ok: false, error: "Too big." }))
		fireEvent.drop(screen.getByTestId("chart"), files(csv()))
		await waitFor(() => expect(store.get(csvDropErrorAtom)).toBe("Too big."))
		upload.mockImplementationOnce(async () => ({ ok: true, warning: "Charts may be slow." }))
		fireEvent.drop(screen.getByTestId("chart"), files(csv()))
		await waitFor(() => expect(store.get(uploadNoticeAtom)).toBe("Charts may be slow."))
		expect(store.get(csvDropErrorAtom)).toBeNull()
	})

	it("leaves a drop a nested target took, one through a portal, and any while a dialog is open", () => {
		mount()
		fireEvent.drop(screen.getByTestId("own-target"), files(csv()))
		fireEvent.drop(screen.getByTestId("portaled"), files(csv()))
		const modal = document.createElement("div")
		modal.setAttribute("role", "dialog")
		modal.setAttribute("aria-modal", "true")
		document.body.append(modal)
		try {
			fireEvent.dragEnter(screen.getByTestId("chart"), files(csv()))
			expect(screen.queryByTestId("overlay")).toBeNull()
			fireEvent.drop(screen.getByTestId("chart"), files(csv()))
		} finally {
			modal.remove()
		}
		expect(upload).not.toHaveBeenCalled()
	})
})

describe("the data tray and a refused drop", () => {
	it("shows why in its header, and takes no drops of its own", () => {
		render(
			<TestProvider initializeState={(s) => s.set(csvDropErrorAtom, "Only CSV files can be dropped.")}>
				<DataDrawer />
			</TestProvider>
		)
		expect(screen.getByRole("alert").textContent).toBe("Only CSV files can be dropped.")
		// The tray no longer handles drops itself (the editor's root does), so
		// a CSV over it is handled exactly once.
		fireEvent.drop(screen.getByText("Data table"), files(csv()))
		expect(upload).not.toHaveBeenCalled()
	})
})
