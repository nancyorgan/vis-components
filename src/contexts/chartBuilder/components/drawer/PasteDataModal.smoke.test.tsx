import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import {
	currentDatasetIdAtom,
	currentVisualIdAtom,
	drawerOpenAtom,
	loadedDatasetsAtom,
	pasteDataDialogAtom,
	pendingUploadAtom,
} from "../../store/atoms"
import { DataDrawer } from "./DataDrawer"

/** The data tray takes pasted text as an alternative to a CSV file. With no
 *  Visual open the dialog asks for a name and creates the data set itself;
 *  with one open it hands the parsed rows to the Add-data prompt exactly as
 *  a dropped file would. */

afterEach(cleanup)

const TSV = "city\tsales\nLima\t10\nQuito\t20\nBogotá\t30"

const mount = (init?: (store: TestStore) => void) => {
	let store: TestStore | null = null
	const utils = render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(drawerOpenAtom, true)
				init?.(s)
			}}
		>
			<DataDrawer />
		</TestProvider>
	)
	return { ...utils, store: store! }
}

const openDialog = () => {
	fireEvent.click(screen.getByText("Paste or type data"))
	return screen.getByRole("dialog")
}

describe("Paste data into the tray", () => {
	it("previews the paste, requires a name, and creates the data set", async () => {
		const { store } = mount()
		// The empty tray points at pasting as one way in.
		expect(
			screen.getByText(/Copy-paste or drag and drop a CSV here/).textContent
		).toContain("upload a data set")
		const dialog = openDialog()
		const addButton = screen.getByText("Add data").closest("button")!
		expect(addButton.disabled).toBe(true)

		fireEvent.change(screen.getByLabelText("Pasted data"), {
			target: { value: TSV },
		})
		expect(dialog.textContent).toContain("3 rows · 2 columns")
		// The preview is a real table: a header row, then the data rows.
		const headers = dialog.querySelectorAll("th")
		expect([...headers].map((h) => h.textContent)).toEqual(["city", "sales"])
		expect(dialog.querySelectorAll("tbody tr")).toHaveLength(3)
		expect(dialog.querySelector("tbody")?.textContent).toContain("Quito20")
		// Parsed fine, but a new data set needs a name first.
		expect(addButton.disabled).toBe(true)

		fireEvent.change(screen.getByLabelText("Data set name"), {
			target: { value: "Andes sales" },
		})
		expect(addButton.disabled).toBe(false)
		fireEvent.click(addButton)

		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
		const id = store.get(currentDatasetIdAtom)
		expect(id).not.toBeNull()
		const dataset = store.get(loadedDatasetsAtom)[id!]
		expect(dataset.name).toBe("Andes sales")
		expect(dataset.fields).toEqual([
			{ name: "city", inferredType: "categorical" },
			{ name: "sales", inferredType: "quantitative" },
		])
		expect(dataset.versions[0].filename).toBe("Pasted data")
		expect(dataset.versions[0].rows).toHaveLength(3)
		// The tray now shows the pasted rows.
		await waitFor(() => expect(screen.getByText("Bogotá")).toBeTruthy())
	})

	it("explains a paste it cannot use", () => {
		mount()
		const dialog = openDialog()
		fireEvent.change(screen.getByLabelText("Pasted data"), {
			target: { value: "just a header" },
		})
		expect(dialog.textContent).toContain(
			"Paste a header row and at least one data row."
		)
		expect(screen.getByText("Add data").closest("button")!.disabled).toBe(true)
	})

	it("warns about a name another data set already has, but still creates a separate one", async () => {
		const { store } = mount((s) => {
			s.set(loadedDatasetsAtom, {
				"ds-1": {
					id: "ds-1",
					name: "Andes sales",
					fields: [],
					versions: [],
					latestVersionId: "",
					createdAt: 0,
				},
			})
		})
		const dialog = openDialog()
		fireEvent.change(screen.getByLabelText("Pasted data"), {
			target: { value: TSV },
		})
		fireEvent.change(screen.getByLabelText("Data set name"), {
			target: { value: "andes sales" },
		})
		expect(dialog.textContent).toContain("already exists")
		const addButton = screen.getByText("Add data").closest("button")!
		// Same-named data sets are allowed: the id is the identity.
		expect(addButton.disabled).toBe(false)
		fireEvent.click(addButton)
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
		const id = store.get(currentDatasetIdAtom)
		expect(id).not.toBeNull()
		expect(id).not.toBe("ds-1")
		const datasets = store.get(loadedDatasetsAtom)
		expect(Object.keys(datasets).sort()).toEqual(["ds-1", id!].sort())
		expect(datasets["ds-1"].name).toBe("Andes sales")
		expect(datasets[id!].name).toBe("andes sales")
	})

	it("hands off to the Add-data prompt when a Visual is open, with no name field", async () => {
		const { store } = mount((s) => {
			s.set(currentVisualIdAtom, "vis-1")
			// Persisted atoms bootstrap from localStorage, which an earlier test
			// in this file wrote to; pin the starting point.
			s.set(currentDatasetIdAtom, null)
			s.set(loadedDatasetsAtom, {})
		})
		openDialog()
		expect(screen.queryByLabelText("Data set name")).toBeNull()
		fireEvent.change(screen.getByLabelText("Pasted data"), {
			target: { value: TSV },
		})
		fireEvent.click(screen.getByText("Add data"))
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
		const pending = store.get(pendingUploadAtom)
		expect(pending?.filename).toBe("Pasted data")
		expect(pending?.rows).toHaveLength(3)
		// Nothing was created directly — that's the prompt's decision.
		expect(store.get(currentDatasetIdAtom)).toBeNull()
		expect(store.get(loadedDatasetsAtom)).toEqual({})
	})

	it("opens pre-filled when tabular text is pasted onto the page", () => {
		mount()
		expect(screen.queryByRole("dialog")).toBeNull()
		const clipboardData = { getData: () => TSV }
		fireEvent.paste(document.body, { clipboardData })
		const dialog = screen.getByRole("dialog")
		expect((screen.getByLabelText("Pasted data") as HTMLTextAreaElement).value).toBe(TSV)
		expect(dialog.textContent).toContain("3 rows · 2 columns")
	})

	it("previews only the first rows of a long paste, and says so", () => {
		mount()
		const dialog = openDialog()
		const long = ["n", ...Array.from({ length: 40 }, (_, i) => String(i))].join("\n")
		fireEvent.change(screen.getByLabelText("Pasted data"), { target: { value: long } })
		expect(dialog.textContent).toContain("40 rows · 1 column · first 6 shown")
		expect(dialog.querySelectorAll("tbody tr")).toHaveLength(6)
	})

	it("is one dialog driven by its atom, whoever opens it (the upload button's menu too)", () => {
		const { store } = mount()
		expect(screen.queryByRole("dialog")).toBeNull()
		act(() => store.set(pasteDataDialogAtom, ""))
		expect(screen.getByRole("dialog")).toBeTruthy()
		expect((screen.getByLabelText("Pasted data") as HTMLTextAreaElement).value).toBe("")
		fireEvent.click(screen.getByText("Cancel"))
		expect(screen.queryByRole("dialog")).toBeNull()
		expect(store.get(pasteDataDialogAtom)).toBeNull()
		// The header button and a page paste write the same atom.
		openDialog()
		expect(store.get(pasteDataDialogAtom)).toBe("")
	})

	it("leaves a one-word paste alone", () => {
		mount()
		fireEvent.paste(document.body, { clipboardData: { getData: () => "hello" } })
		expect(screen.queryByRole("dialog")).toBeNull()
	})
})

describe("Tray header prompt", () => {
	it("hides the drop / paste invitation once a data set is loaded", () => {
		mount((s) => {
			s.set(currentDatasetIdAtom, "ds-1")
			s.set(loadedDatasetsAtom, {
				"ds-1": {
					id: "ds-1",
					name: "Andes sales",
					fields: [{ name: "city", inferredType: "categorical" }],
					versions: [
						{
							id: "v1",
							filename: "andes.csv",
							rows: [{ city: "Lima" }],
							createdAt: 0,
						},
					],
					latestVersionId: "v1",
					createdAt: 0,
				},
			})
		})
		expect(screen.queryByText("Paste or type data")).toBeNull()
		expect(screen.queryByText(/Drop a CSV to upload/)).toBeNull()
		// The empty tray still invites.
		cleanup()
		mount()
		expect(screen.getByText("Paste or type data")).toBeTruthy()
	})
})
