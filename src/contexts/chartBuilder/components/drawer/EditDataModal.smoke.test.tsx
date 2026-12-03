import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { buildDataset as buildDatasetFixture } from "../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import {
	TestProvider,
	type TestStore,
} from "../../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../../lib/channelConfig"
import { SYSTEM_LIGHT_THEME } from "../../lib/systemThemes"
import { labelsFromTheme } from "../../lib/themeConfig"
import {
	emptyEncodings,
	type Dataset,
	type Field,
	type Visual,
} from "../../lib/types"
import { dataOfferAtom } from "../../store/dataOffer"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	drawerOpenAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	visualsAtom,
} from "../../store/atoms"

import { DataDrawer } from "./DataDrawer"

/** The tray's Edit dialog: every edit — of imported data too — appends a
 *  version to the bound data set that this visualization holds and draws
 *  (no data set is forked), the table outlines the changed cells, and the
 *  other visualizations on the data set are offered the edit. A column
 *  name is renamed by a double-click on it. The data is edited in a grid of
 *  cells: see the "grid" block below for its selection, clipboard, sort and
 *  row / column manners. */

afterEach(cleanup)

const ID = "ds-edit-tray"

const FIELDS: Field[] = [
	{ name: "city", inferredType: "categorical" },
	{ name: "sales", inferredType: "quantitative" },
]

const ROWS = [
	{ city: "Lima", sales: "10" },
	{ city: "Quito", sales: "20" },
	{ city: "Bogotá", sales: "30" },
]

const imported = (): Dataset =>
	buildDatasetFixture({
		id: ID,
		name: "sales",
		filename: "sales.csv",
		fields: FIELDS,
		rows: ROWS,
	})

const handEdited = (): Dataset =>
	buildDatasetFixture({
		id: ID,
		name: "sales (edited)",
		fields: FIELDS,
		versions: [
			{ id: "v1", filename: "sales.csv", rows: ROWS, createdAt: 0 },
			{
				id: "v2",
				filename: "Edited data",
				rows: [ROWS[0]!, { city: "Quito", sales: "25" }, ROWS[2]!],
				createdAt: 1,
				editedFrom: "v1",
			},
		],
	})

const mount = (dataset: Dataset, visuals: Visual[] = []) => {
	const storage = installInMemoryLocalStorage()
	/* eslint-disable @vc/use-wrapped-json-functions */
	storage.set("vis-components:datasets", JSON.stringify({ [ID]: dataset }))
	storage.set("vis-components:currentDatasetId", JSON.stringify(ID))
	/* eslint-enable @vc/use-wrapped-json-functions */
	let store: TestStore | null = null
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(drawerOpenAtom, true)
				s.set(loadedDatasetsAtom, { [ID]: dataset })
				s.set(currentDatasetIdAtom, ID)
				s.set(previewVersionIdAtom, null)
				s.set(currentEncodingsAtom, {
					...emptyEncodings(),
					x: { field: "city" },
					y: { field: "sales" },
				})
				if (visuals.length > 0) s.set(visualsAtom, visuals)
			}}
		>
			<DataDrawer />
		</TestProvider>
	)
	return store!
}

/** The bound data set once the save appended a version to it. */
const saved = (store: TestStore): Dataset | undefined => {
	const ds = store.get(loadedDatasetsAtom)[ID]
	return ds && ds.versions.length > imported().versions.length ? ds : undefined
}

const visual = (id: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name: id,
	folderId: null,
	datasetId: ID,
	createdAtVersionId: null,
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: labelsFromTheme(SYSTEM_LIGHT_THEME),
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
	...over,
})

const openDialog = () => {
	fireEvent.click(screen.getByText("Edit"))
	return screen.getByRole("dialog")
}

/** The grid's data rows (not the blank "add a row" line under them). */
const dataRows = (): HTMLElement[] =>
	[...screen.getByRole("grid").querySelectorAll("tbody tr[role=row]")].filter(
		(tr) => tr.querySelector("td[role=gridcell]") !== null
	) as HTMLElement[]

/** The grid's cells in shown order, as rows of text. */
const gridRows = (): string[][] =>
	dataRows().map((tr) =>
		[...tr.querySelectorAll("td[role=gridcell]")].map((td) => td.textContent ?? "")
	)

const cell = (pos: number, col: number): HTMLElement => {
	const td = dataRows()[pos]?.querySelectorAll("td[role=gridcell]")[col]
	if (!td) throw new Error(`no cell at ${pos},${col}`)
	return td as HTMLElement
}

const proxy = () => screen.getByLabelText("Selected cells") as HTMLTextAreaElement

/** The grid's header cell for a column. */
const header = (name: string): HTMLElement =>
	within(screen.getByRole("grid"))
		.getAllByRole("columnheader")
		.find((h) => h.querySelector("span")?.textContent === name) ??
	(() => {
		throw new Error(`no column header "${name}"`)
	})()

const menuItems = () =>
	within(screen.getByRole("menu"))
		.getAllByRole("menuitem")
		.map((b) => b.textContent)

/** Double-click a cell, type a value, press Enter. */
const typeInto = (pos: number, col: number, value: string) => {
	fireEvent.doubleClick(cell(pos, col))
	const input = screen.getByLabelText("Cell value") as HTMLInputElement
	fireEvent.change(input, { target: { value } })
	fireEvent.keyDown(input, { key: "Enter" })
}

/** Paste tab-separated text with the given cell as the top-left corner. */
const pasteAt = (pos: number, col: number, tsv: string) => {
	fireEvent.mouseDown(cell(pos, col))
	fireEvent.paste(proxy(), {
		clipboardData: { getData: () => tsv },
	})
}

const selectedCells = (): string[] =>
	[...document.querySelectorAll('td[role=gridcell][aria-selected="true"]')].map(
		(td) => td.textContent ?? ""
	)

/** The data TABLE's hand-edit outlines (the tray behind the dialog). */
const editedCells = () =>
	[...document.querySelectorAll("table:not([role=grid]) td[data-edited]")].map(
		(td) => td.textContent
	)

describe("Edit data in the tray", () => {
	it("adds a cell edit to this visualization as a new version and outlines the changed cell", async () => {
		const store = mount(imported())
		const dialog = openDialog()
		expect(dialog.textContent).toContain(
			"Saving adds a new version to this visualization."
		)
		expect(gridRows()).toEqual([
			["Lima", "10"],
			["Quito", "20"],
			["Bogotá", "30"],
		])
		const save = screen.getByText("Save new version").closest("button")!
		expect(save.disabled).toBe(true)
		expect(dialog.textContent).toContain("No changes yet.")
		expect(screen.queryByLabelText("Data set name")).toBeNull()

		typeInto(1, 1, "25")
		// The dialog outlines the changed cell too.
		expect(cell(1, 1).getAttribute("data-edited")).toBe("true")
		expect(cell(0, 1).getAttribute("data-edited")).toBeNull()
		await waitFor(() =>
			expect(dialog.textContent).toContain(
				"3 rows · 2 columns · 1 cell changed"
			)
		)
		await waitFor(() => expect(save.disabled).toBe(false))
		fireEvent.click(save)

		await waitFor(() => expect(saved(store)).toBeDefined())
		// No data set is forked: the editor stays on the one it had.
		expect(store.get(currentDatasetIdAtom)).toBe(ID)
		expect(Object.keys(store.get(loadedDatasetsAtom))).toEqual([ID])
		const ds = saved(store)!
		expect(ds.name).toBe("sales")
		expect(ds.versions.map((v) => v.filename)).toEqual([
			"sales.csv",
			"Edited data",
		])
		expect(ds.versions[0]).toEqual(imported().versions[0])
		expect(ds.versions[1]!.editedFrom).toBe(ds.versions[0]!.id)
		expect(ds.versions[1]!.scoped).toBe(true)
		expect(ds.latestVersionId).toBe(ds.versions[1]!.id)
		expect(ds.versions[1]!.rows[1]).toEqual({ city: "Quito", sales: "25" })
		expect(store.get(currentDataVersionIdsAtom)).toEqual(ds.versions.map((v) => v.id))
		expect(screen.queryByRole("dialog")).toBeNull()
		// No other visualization uses the data set: nothing is offered.
		expect(store.get(dataOfferAtom)).toBeNull()

		await waitFor(() => expect(editedCells()).toEqual(["25"]))
		expect(document.querySelector("td[data-edited]")!.className).toContain(
			"vc-edited-cell"
		)
	})

	it("refuses unparseable text and cancels cleanly", async () => {
		const store = mount(imported())
		const dialog = openDialog()
		const save = screen.getByText("Save new version").closest("button")!

		// Every cell blanked: no data row to save.
		fireEvent.keyDown(proxy(), { key: "a", metaKey: true })
		fireEvent.keyDown(proxy(), { key: "Delete" })
		expect(gridRows()).toEqual([
			["", ""],
			["", ""],
			["", ""],
		])
		expect(dialog.textContent).toContain("at least one data row")
		expect(save.disabled).toBe(true)
		fireEvent.keyDown(proxy(), { key: "z", metaKey: true })
		expect(gridRows()[1]).toEqual(["Quito", "20"])

		// A real change, then cancelled.
		typeInto(1, 1, "25")
		await waitFor(() => expect(save.disabled).toBe(false))

		fireEvent.click(screen.getByText("Cancel"))
		expect(screen.queryByRole("dialog")).toBeNull()
		expect(store.get(currentDatasetIdAtom)).toBe(ID)
		expect(store.get(loadedDatasetsAtom)[ID]).toEqual(imported())
		expect(editedCells()).toEqual([])
	})

	it("appends a version to a data set that already holds a hand edit", async () => {
		const store = mount(handEdited())
		await waitFor(() => expect(editedCells()).toEqual(["25"]))
		const dialog = openDialog()
		expect(dialog.textContent).toContain(
			"Saving adds a new version to this visualization."
		)
		typeInto(0, 1, "11")
		fireEvent.click(screen.getByLabelText("Add row"))
		expect(gridRows()).toHaveLength(4)
		pasteAt(3, 0, "Cusco\t5")
		expect(gridRows()[3]).toEqual(["Cusco", "5"])
		await waitFor(() =>
			expect(dialog.textContent).toContain("1 cell changed · 1 row added")
		)
		const save = screen.getByText("Save new version").closest("button")!
		await waitFor(() => expect(save.disabled).toBe(false))
		fireEvent.click(save)

		await waitFor(() =>
			expect(store.get(loadedDatasetsAtom)[ID]!.versions).toHaveLength(3)
		)
		expect(store.get(currentDatasetIdAtom)).toBe(ID)
		const v3 = store.get(loadedDatasetsAtom)[ID]!.versions[2]!
		expect(v3.editedFrom).toBe("v2")
		expect(v3.rows).toHaveLength(4)
		// Outlines accumulate against the import: both hand edits plus the
		// added row's two cells.
		await waitFor(() =>
			expect(editedCells()).toEqual(["11", "25", "Cusco", "5"])
		)
	})

	it("offers a saved edit to the other visualizations on the data set, and changes none of them", async () => {
		const store = mount(imported(), [
			visual("vs-sibling", { name: "Sibling chart" }),
			visual("vs-elsewhere", { name: "Elsewhere", datasetId: "ds-other" }),
		])
		openDialog()
		typeInto(1, 1, "25")
		const save = screen.getByText("Save new version").closest("button")!
		await waitFor(() => expect(save.disabled).toBe(false))
		fireEvent.click(save)
		await waitFor(() => expect(store.get(dataOfferAtom)).not.toBeNull())
		const ds = saved(store)!
		const offer = store.get(dataOfferAtom)!
		expect(offer).toMatchObject({
			datasetId: ID,
			datasetName: "sales",
			versionId: ds.versions[1]!.id,
			kind: "edit",
		})
		expect(offer.rows.map((r) => [r.name, r.relation])).toEqual([
			["Sibling chart", "edited"],
		])
		// Nothing changes until the user accepts.
		expect(store.get(visualsAtom).map((v) => v.dataVersionIds)).toEqual([
			undefined,
			undefined,
		])
	})

	describe("grid", () => {
		it("sorts the shown rows by a column without reordering the saved rows", async () => {
			const store = mount(imported())
			const dialog = openDialog()
			const sort = screen.getByLabelText("Sort by sales")
			fireEvent.click(sort)
			expect(gridRows().map((r) => r[0])).toEqual(["Lima", "Quito", "Bogotá"])
			fireEvent.click(sort)
			expect(gridRows().map((r) => r[0])).toEqual(["Bogotá", "Quito", "Lima"])
			expect(
				header("sales").getAttribute("aria-sort")
			).toBe("descending")
			// Edit through the sorted view: the top row is Bogotá now.
			typeInto(0, 1, "31")
			await waitFor(() =>
				expect(dialog.textContent).toContain("1 cell changed")
			)
			fireEvent.click(screen.getByText("Save new version"))
			await waitFor(() => expect(saved(store)).toBeDefined())
			const stored = saved(store)!
			expect(stored.versions[1]!.rows).toEqual([
				{ city: "Lima", sales: "10" },
				{ city: "Quito", sales: "20" },
				{ city: "Bogotá", sales: "31" },
			])
			// A third click goes back to ascending, not to unsorted; Undo is
			// the way back to the order as opened.
			openDialog()
			const sort2 = screen.getByLabelText("Sort by sales")
			fireEvent.click(sort2)
			fireEvent.click(sort2)
			fireEvent.click(sort2)
			expect(gridRows().map((r) => r[0])).toEqual(["Lima", "Quito", "Bogotá"])
			expect(header("sales").getAttribute("aria-sort")).toBe("ascending")
			fireEvent.click(sort2)
			expect(header("sales").getAttribute("aria-sort")).toBe("descending")
			fireEvent.click(screen.getByText("Undo"))
			fireEvent.click(screen.getByText("Undo"))
			fireEvent.click(screen.getByText("Undo"))
			fireEvent.click(screen.getByText("Undo"))
			expect(header("sales").getAttribute("aria-sort")).toBe("none")
		})

		it("selects by drag, row number and column name; Delete clears, ⌘Z undoes", () => {
			mount(imported())
			openDialog()
			// Drag from (0,0) to (1,1).
			fireEvent.mouseDown(cell(0, 0))
			fireEvent.mouseEnter(cell(1, 1))
			fireEvent.mouseUp(window)
			expect(selectedCells()).toEqual(["Lima", "10", "Quito", "20"])
			fireEvent.keyDown(proxy(), { key: "Delete" })
			expect(gridRows()).toEqual([
				["", ""],
				["", ""],
				["Bogotá", "30"],
			])
			fireEvent.keyDown(proxy(), { key: "z", metaKey: true })
			expect(gridRows()[0]).toEqual(["Lima", "10"])
			fireEvent.keyDown(proxy(), { key: "z", metaKey: true, shiftKey: true })
			expect(gridRows()[0]).toEqual(["", ""])
			fireEvent.click(screen.getByText("Undo"))
			expect(gridRows()[0]).toEqual(["Lima", "10"])

			// A row number selects the row; Shift+click on another extends.
			fireEvent.mouseDown(screen.getByText("3"))
			expect(selectedCells()).toEqual(["Bogotá", "30"])
			fireEvent.mouseDown(screen.getByText("2"), { shiftKey: true })
			expect(selectedCells()).toEqual(["Quito", "20", "Bogotá", "30"])
			// Right-click inside the selection: the menu names what it covers —
			// rows from a row number, columns from a column name.
			fireEvent.contextMenu(screen.getByText("2"))
			expect(menuItems()).toEqual(["Delete 2 rows"])
			fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" })
			expect(screen.queryByRole("menu")).toBeNull()
			expect(screen.getByRole("dialog")).toBeTruthy()

			// A column name selects the column.
			fireEvent.mouseDown(header("city"))
			expect(selectedCells()).toEqual(["Lima", "Quito", "Bogotá"])
			fireEvent.contextMenu(header("city"))
			expect(menuItems()).toEqual(["Delete column"])
			fireEvent.mouseDown(document.body)
			expect(screen.queryByRole("menu")).toBeNull()

			// Arrows move the focus; Shift+arrow extends.
			fireEvent.mouseDown(cell(0, 0))
			fireEvent.keyDown(proxy(), { key: "ArrowRight" })
			fireEvent.keyDown(proxy(), { key: "ArrowDown", shiftKey: true })
			expect(selectedCells()).toEqual(["10", "20"])
		})

		it("keeps the focus on the first cell of a whole column, row or table", () => {
			mount(imported())
			openDialog()
			/** Where the next keystroke lands: [row, column] of the cell box. */
			const typedInto = () => {
				fireEvent.keyDown(proxy(), { key: "x" })
				const td = screen.getByLabelText("Cell value").closest("td")!
				const tr = td.closest("tr")!
				const at = [
					dataRows().indexOf(tr as HTMLElement),
					[...tr.querySelectorAll("td[role=gridcell]")].indexOf(td),
				]
				fireEvent.keyDown(screen.getByLabelText("Cell value"), { key: "Escape" })
				return at
			}
			// A column name: the top cell, not the last row's.
			fireEvent.mouseDown(header("sales"))
			expect(selectedCells()).toEqual(["10", "20", "30"])
			expect(typedInto()).toEqual([0, 1])
			// A row number: the row's first cell.
			fireEvent.mouseDown(screen.getByText("3"))
			expect(typedInto()).toEqual([2, 0])
			// Select all: the table's first cell.
			fireEvent.keyDown(proxy(), { key: "a", metaKey: true })
			expect(selectedCells()).toHaveLength(6)
			expect(typedInto()).toEqual([0, 0])
			// Shift+click on a column name from a cell takes the columns whole.
			fireEvent.mouseDown(cell(1, 0))
			fireEvent.mouseDown(header("sales"), { shiftKey: true })
			expect(selectedCells()).toEqual(["Lima", "10", "Quito", "20", "Bogotá", "30"])
			// A sort leaves the selection and its focus where they were.
			fireEvent.mouseDown(header("sales"))
			fireEvent.click(screen.getByLabelText("Sort by sales"))
			fireEvent.click(screen.getByLabelText("Sort by sales"))
			expect(selectedCells()).toEqual(["30", "20", "10"])
			expect(typedInto()).toEqual([0, 1])
		})

		it("copies the selection as TSV, pastes a block (growing rows) and fills a range from one value", () => {
			mount(imported())
			openDialog()
			fireEvent.mouseDown(cell(0, 0))
			fireEvent.mouseEnter(cell(1, 1))
			const setData = vi.fn()
			fireEvent.keyDown(proxy(), { key: "c", metaKey: true })
			fireEvent.copy(proxy(), { clipboardData: { setData } })
			expect(setData).toHaveBeenCalledWith("text/plain", "Lima\t10\nQuito\t20")

			// A block pasted at the last row grows the table.
			pasteAt(2, 0, "Cusco\t5\nArequipa\t7\n")
			expect(gridRows()).toEqual([
				["Lima", "10"],
				["Quito", "20"],
				["Cusco", "5"],
				["Arequipa", "7"],
			])
			expect(selectedCells()).toEqual(["Cusco", "5", "Arequipa", "7"])

			// One value over a range fills it.
			fireEvent.mouseDown(cell(0, 1))
			fireEvent.mouseEnter(cell(3, 1))
			fireEvent.paste(proxy(), { clipboardData: { getData: () => "0" } })
			expect(gridRows().map((r) => r[1])).toEqual(["0", "0", "0", "0"])

			// Cut copies then clears.
			fireEvent.mouseDown(cell(0, 0))
			const cutData = vi.fn()
			fireEvent.cut(proxy(), { clipboardData: { setData: cutData } })
			expect(cutData).toHaveBeenCalledWith("text/plain", "Lima")
			expect(gridRows()[0]).toEqual(["", "0"])
		})

		it("writes a typed number the column's way (commas, dollars, percent)", async () => {
			const store = mount(
				buildDatasetFixture({
					id: ID,
					name: "sales",
					fields: [
						{ name: "city", inferredType: "categorical" },
						{ name: "revenue", inferredType: "quantitative" },
						{ name: "cost", inferredType: "quantitative" },
						{ name: "share", inferredType: "quantitative" },
					],
					rows: [
						{ city: "Lima", revenue: "2,123,123", cost: "$1,234.56", share: "14%" },
						{ city: "Quito", revenue: "45", cost: "$0.50", share: "25%" },
					],
				})
			)
			openDialog()
			typeInto(1, 1, "2222")
			typeInto(1, 2, "7")
			typeInto(1, 3, "5")
			// A pasted block is written the same way; text is left alone.
			pasteAt(0, 1, "1234567\tn/a")
			expect(gridRows()).toEqual([
				["Lima", "1,234,567", "n/a", "14%"],
				["Quito", "2,222", "$7.00", "5%"],
			])
			fireEvent.click(screen.getByText("Save new version"))
			await waitFor(() => expect(saved(store)).toBeDefined())
			const stored = saved(store)!
			expect(stored.versions[1]!.rows[1]).toEqual({
				city: "Quito",
				revenue: "2,222",
				cost: "$7.00",
				share: "5%",
			})
		})

		it("saves a column renamed by double-click as a rename of the variable", async () => {
			const store = mount(imported())
			const dialog = openDialog()
			fireEvent.doubleClick(header("sales"))
			const box = screen.getByLabelText("Column name") as HTMLInputElement
			fireEvent.change(box, { target: { value: "revenue" } })
			fireEvent.keyDown(box, { key: "Enter" })
			await waitFor(() =>
				expect(dialog.textContent).toContain("renamed: sales → revenue")
			)
			fireEvent.click(screen.getByText("Save new version"))
			await waitFor(() => expect(saved(store)).toBeDefined())
			const stored = saved(store)!
			expect(stored.fields.map((f) => f.name)).toEqual(["city", "revenue"])
		})

		it("renames that reuse a name follow the columns, not the names", async () => {
			const store = mount(imported())
			const dialog = openDialog()
			const rename = (from: string, to: string) => {
				fireEvent.doubleClick(header(from))
				const box = screen.getByLabelText("Column name") as HTMLInputElement
				fireEvent.change(box, { target: { value: to } })
				fireEvent.keyDown(box, { key: "Enter" })
			}
			// sales → revenue frees "sales"; city then takes it.
			rename("sales", "revenue")
			rename("city", "sales")
			await waitFor(() =>
				expect(dialog.textContent).toContain(
					"renamed: sales → revenue, city → sales"
				)
			)
			fireEvent.click(screen.getByText("Save new version"))
			await waitFor(() => expect(saved(store)).toBeDefined())
			const stored = saved(store)!
			expect(stored.fields.map((f) => [f.name, f.sourceNames])).toEqual([
				["sales", ["city"]],
				["revenue", ["sales"]],
			])
		})

		it("adds rows and columns from the + cells, deletes them from the right-click menu; typing edits the focus cell", () => {
			mount(imported())
			openDialog()
			fireEvent.click(screen.getByLabelText("Add column"))
			// The new column gets a fresh name and comes in selected, its
			// name box open; Escape keeps the fresh name.
			const fresh = screen.getByLabelText("Column name") as HTMLInputElement
			expect(fresh.value).toBe("Column 3")
			fireEvent.keyDown(fresh, { key: "Escape" })
			expect(screen.queryByLabelText("Column name")).toBeNull()
			expect(header("Column 3")).toBeTruthy()
			expect(selectedCells()).toEqual(["", "", ""])
			expect(gridRows()[0]).toEqual(["Lima", "10", ""])

			// A double-click on a column name renames it; Escape cancels and
			// a blank name keeps the old one.
			const rename = (from: string, to: string, key: string) => {
				fireEvent.doubleClick(header(from))
				const box = screen.getByLabelText("Column name") as HTMLInputElement
				expect(box.value).toBe(from)
				fireEvent.change(box, { target: { value: to } })
				fireEvent.keyDown(box, { key })
				expect(screen.queryByLabelText("Column name")).toBeNull()
			}
			rename("Column 3", "nope", "Escape")
			rename("Column 3", "  ", "Enter")
			expect(header("Column 3")).toBeTruthy()
			rename("Column 3", "region", "Enter")
			expect(header("region")).toBeTruthy()

			// Typing over a selected cell starts an edit with that character.
			fireEvent.mouseDown(cell(0, 2))
			fireEvent.keyDown(proxy(), { key: "S" })
			const input = screen.getByLabelText("Cell value") as HTMLInputElement
			expect(input.value).toBe("S")
			fireEvent.change(input, { target: { value: "South" } })
			fireEvent.keyDown(input, { key: "Tab" })
			expect(gridRows()[0]).toEqual(["Lima", "10", "South"])
			// Escape inside the editor cancels the edit, not the dialog.
			fireEvent.doubleClick(cell(1, 2))
			fireEvent.change(screen.getByLabelText("Cell value"), {
				target: { value: "North" },
			})
			fireEvent.keyDown(screen.getByLabelText("Cell value"), { key: "Escape" })
			expect(gridRows()[1]).toEqual(["Quito", "20", ""])
			expect(screen.getByRole("dialog")).toBeTruthy()

			// Right-clicking a column outside the selection selects it first.
			fireEvent.mouseDown(cell(0, 0))
			fireEvent.contextMenu(header("sales"))
			fireEvent.click(screen.getByRole("menuitem", { name: "Delete column" }))
			expect(screen.queryByRole("menu")).toBeNull()
			expect(gridRows()[0]).toEqual(["Lima", "South"])

			fireEvent.contextMenu(screen.getByText("2"))
			fireEvent.click(screen.getByRole("menuitem", { name: "Delete row" }))
			expect(gridRows()).toEqual([
				["Lima", "South"],
				["Bogotá", ""],
			])
			// The blank line under the data: its + adds a row at the first
			// column, a click in one of its cells adds a row at that column.
			fireEvent.click(screen.getByLabelText("Add row"))
			expect(gridRows()).toHaveLength(3)
			expect(selectedCells()).toEqual([""])
			const blankLine = screen.getByLabelText("Add row").closest("tr")!
			fireEvent.mouseDown(blankLine.querySelectorAll("td")[1]!)
			expect(gridRows()).toHaveLength(4)
			expect(proxy()).toBe(document.activeElement)
			fireEvent.keyDown(proxy(), { key: "E" })
			fireEvent.change(screen.getByLabelText("Cell value"), { target: { value: "East" } })
			fireEvent.keyDown(screen.getByLabelText("Cell value"), { key: "Enter" })
			expect(gridRows()[3]).toEqual(["", "East"])

			// Shift+F10 opens the menu for the keyboard, below the focus cell:
			// a cell is neither a row nor a column, so only its value.
			fireEvent.keyDown(proxy(), { key: "F10", shiftKey: true })
			expect(menuItems()).toEqual(["Delete value"])
			expect(document.activeElement?.getAttribute("role")).toBe("menuitem")
			fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" })
			// Shift+Space takes the row whole (the keyboard's row number), and
			// then the menu offers the row too.
			fireEvent.keyDown(proxy(), { key: " ", shiftKey: true })
			expect(selectedCells()).toHaveLength(2)
			fireEvent.keyDown(proxy(), { key: "F10", shiftKey: true })
			expect(menuItems()).toEqual(["Delete 2 values", "Delete row"])
			fireEvent.click(screen.getByRole("menuitem", { name: "Delete row" }))
			expect(gridRows()).toHaveLength(3)
			// Ctrl+Space takes the column whole.
			fireEvent.mouseDown(cell(1, 1))
			fireEvent.keyDown(proxy(), { key: " ", ctrlKey: true })
			expect(selectedCells()).toHaveLength(3)
			fireEvent.keyDown(proxy(), { key: "F10", shiftKey: true })
			expect(menuItems()).toEqual(["Delete 3 values", "Delete column"])
		})

		it("right-click: a cell deletes values; only a row number or column name deletes rows or columns", () => {
			mount(imported())
			openDialog()
			// One cell: its value, nothing about its row or column.
			fireEvent.contextMenu(cell(1, 1))
			expect(selectedCells()).toEqual(["20"])
			expect(menuItems()).toEqual(["Delete value"])
			fireEvent.click(screen.getByRole("menuitem", { name: "Delete value" }))
			expect(screen.queryByRole("menu")).toBeNull()
			expect(gridRows()).toEqual([
				["Lima", "10"],
				["Quito", ""],
				["Bogotá", "30"],
			])
			fireEvent.click(screen.getByText("Undo"))

			// Several cells: the menu counts them, and blanks them all.
			fireEvent.mouseDown(cell(0, 0))
			fireEvent.mouseEnter(cell(1, 1))
			fireEvent.mouseUp(window)
			fireEvent.contextMenu(cell(1, 0))
			expect(menuItems()).toEqual(["Delete 4 values"])
			fireEvent.click(screen.getByRole("menuitem", { name: "Delete 4 values" }))
			expect(gridRows()).toEqual([
				["", ""],
				["", ""],
				["Bogotá", "30"],
			])
			fireEvent.click(screen.getByText("Undo"))

			// A row number inside a selection of CELLS takes its row whole
			// first: what "Delete row" removes is what is highlighted.
			fireEvent.mouseDown(cell(0, 0))
			fireEvent.mouseEnter(cell(2, 0))
			fireEvent.mouseUp(window)
			expect(selectedCells()).toEqual(["Lima", "Quito", "Bogotá"])
			fireEvent.contextMenu(screen.getByText("2"))
			expect(selectedCells()).toEqual(["Quito", "20"])
			expect(menuItems()).toEqual(["Delete row"])
			fireEvent.mouseDown(document.body)
			// …and a column name likewise.
			fireEvent.mouseDown(cell(0, 0))
			fireEvent.mouseEnter(cell(0, 1))
			fireEvent.mouseUp(window)
			fireEvent.contextMenu(header("sales"))
			expect(selectedCells()).toEqual(["10", "20", "30"])
			expect(menuItems()).toEqual(["Delete column"])
			fireEvent.mouseDown(document.body)

			// A cell of a whole selected row still offers only the values.
			fireEvent.mouseDown(screen.getByText("3"))
			fireEvent.contextMenu(cell(2, 1))
			expect(selectedCells()).toEqual(["Bogotá", "30"])
			expect(menuItems()).toEqual(["Delete 2 values"])
		})
	})

	describe("column filters", () => {
		const filterButton = (name: string) =>
			screen.getByRole("button", { name: `Filter ${name}` }) as HTMLButtonElement
		const popover = (name: string) =>
			screen.getByRole("dialog", { name: `Filter ${name}` })

		it("deselects a category: the row leaves the table and the save adds a filtered version", async () => {
			const store = mount(imported())
			const dialog = openDialog()
			const button = filterButton("city")
			// The hover label, on the app's slow reveal (no instant flag).
			expect(button.getAttribute("title")).toBe("Filter")
			expect(button.hasAttribute("data-vc-title-instant")).toBe(false)
			expect(button.hasAttribute("data-filtered")).toBe(false)

			fireEvent.click(button)
			const boxes = within(popover("city")).getAllByRole("checkbox") as HTMLInputElement[]
			// Every category listed, all selected.
			expect(boxes.map((b) => b.checked)).toEqual([true, true, true])
			fireEvent.click(within(popover("city")).getByLabelText(/Quito/))
			expect(gridRows()).toEqual([
				["Lima", "10"],
				["Bogotá", "30"],
			])
			expect(button.getAttribute("data-filtered")).toBe("true")
			expect(button.className).toContain("text-vc-brand-text")
			await waitFor(() =>
				expect(dialog.textContent).toContain("1 filter removes 1 row")
			)

			// A click outside closes the popover; the filter stays.
			fireEvent.mouseDown(document.body)
			expect(screen.queryByRole("dialog", { name: "Filter city" })).toBeNull()
			expect(gridRows()).toHaveLength(2)

			const save = screen.getByText("Save new version").closest("button")!
			await waitFor(() => expect(save.disabled).toBe(false))
			fireEvent.click(save)
			await waitFor(() => expect(saved(store)).toBeDefined())
			const stored = saved(store)!
			expect(stored.versions.map((v) => v.filename)).toEqual([
				"sales.csv",
				"Filtered data",
			])
			expect(stored.versions[1]!.rows).toEqual([ROWS[0], ROWS[2]])
			expect(stored.versions[1]!.transform).toEqual({
				filter: [{ field: "city", filter: { kind: "values", excluded: ["Quito"] } }],
			})
			// The import is untouched, and a filter is never offered to
			// another visualization.
			expect(stored.versions[0]).toEqual(imported().versions[0])
			expect(store.get(dataOfferAtom)).toBeNull()
		})

		it("sets conditions on a number column, joined by AND or OR, and clears them", async () => {
			mount(imported())
			openDialog()
			fireEvent.click(filterButton("sales"))
			const pop = popover("sales")
			// One condition to start.
			expect(within(pop).getAllByLabelText("Comparison")).toHaveLength(1)
			expect(within(pop).queryByRole("radiogroup")).toBeNull()
			const value = within(pop).getByLabelText("Value") as HTMLInputElement
			fireEvent.change(value, { target: { value: "15" } })
			// Typing alone doesn't filter; Enter does.
			expect(gridRows()).toHaveLength(3)
			fireEvent.keyDown(value, { key: "Enter" })
			expect(gridRows()).toEqual([
				["Quito", "20"],
				["Bogotá", "30"],
			])

			fireEvent.click(within(pop).getByText("+ Add condition"))
			expect(within(pop).getAllByLabelText("Comparison")).toHaveLength(2)
			const second = within(pop).getAllByLabelText("Value")[1] as HTMLInputElement
			fireEvent.change(second, { target: { value: "25" } })
			fireEvent.blur(second)
			// greater than 15 AND less than 25
			expect(gridRows()).toEqual([["Quito", "20"]])
			fireEvent.click(within(pop).getByRole("radio", { name: "OR" }))
			expect(gridRows()).toHaveLength(3)

			// Apply closes the popover and keeps the filter, with a value
			// still being typed.
			fireEvent.click(within(pop).getByRole("radio", { name: "AND" }))
			fireEvent.change(second, { target: { value: "35" } })
			fireEvent.click(within(pop).getByText("apply"))
			expect(screen.queryByRole("dialog", { name: "Filter sales" })).toBeNull()
			expect(gridRows()).toEqual([
				["Quito", "20"],
				["Bogotá", "30"],
			])
			expect(filterButton("sales").getAttribute("data-filtered")).toBe("true")

			// Emptying the values takes the filter off.
			fireEvent.click(filterButton("sales"))
			for (const box of within(popover("sales")).getAllByLabelText("Value"))
				fireEvent.change(box, { target: { value: "" } })
			fireEvent.click(within(popover("sales")).getByText("apply"))
			expect(gridRows()).toHaveLength(3)
			expect(filterButton("sales").hasAttribute("data-filtered")).toBe(false)
		})

		it("applies a typed value when the popover closes, and undoes a filter", () => {
			mount(imported())
			openDialog()
			fireEvent.click(filterButton("sales"))
			fireEvent.change(within(popover("sales")).getByLabelText("Value"), {
				target: { value: "25" },
			})
			fireEvent.keyDown(popover("sales"), { key: "Escape" })
			expect(screen.queryByRole("dialog", { name: "Filter sales" })).toBeNull()
			expect(gridRows()).toEqual([["Bogotá", "30"]])
			fireEvent.click(screen.getByText("Undo"))
			expect(gridRows()).toHaveLength(3)
		})

		const filtered = (): Dataset =>
			buildDatasetFixture({
				id: ID,
				name: "sales (edited)",
				fields: FIELDS,
				versions: [
					{ id: "v1", filename: "sales.csv", rows: ROWS, createdAt: 0 },
					{
						id: "v2",
						filename: "Filtered data",
						rows: [ROWS[0]!, ROWS[2]!],
						createdAt: 1,
						editedFrom: "v1",
						transform: {
							filter: [
								{ field: "city", filter: { kind: "values", excluded: ["Quito"] } },
							],
						},
					},
				],
			})

		it("reopens a filtered version with its filter set, and unfiltering restores the full data", async () => {
			const store = mount(filtered())
			const dialog = openDialog()
			await waitFor(() => expect(screen.getByRole("grid")).toBeTruthy())
			// The filtered rows, the filter lit, nothing to save yet.
			expect(gridRows()).toEqual([
				["Lima", "10"],
				["Bogotá", "30"],
			])
			expect(filterButton("city").getAttribute("data-filtered")).toBe("true")
			expect(dialog.textContent).toContain("No changes yet.")
			const save = screen.getByText("Save new version").closest("button")!
			expect(save.disabled).toBe(true)

			// The removed category is still listed, unchecked.
			fireEvent.click(filterButton("city"))
			const quito = within(popover("city")).getByLabelText(/Quito/) as HTMLInputElement
			expect(quito.checked).toBe(false)
			fireEvent.click(quito)
			fireEvent.click(within(popover("city")).getByText("apply"))
			expect(gridRows()).toEqual([
				["Lima", "10"],
				["Quito", "20"],
				["Bogotá", "30"],
			])
			expect(filterButton("city").hasAttribute("data-filtered")).toBe(false)
			await waitFor(() =>
				expect(dialog.textContent).toContain("Filters removed · all 3 rows restored")
			)
			await waitFor(() => expect(save.disabled).toBe(false))
			fireEvent.click(save)
			await waitFor(() =>
				expect(store.get(loadedDatasetsAtom)[ID]!.versions).toHaveLength(3)
			)
			const restored = store.get(loadedDatasetsAtom)[ID]!.versions[2]!
			expect(restored).toMatchObject({
				filename: "Unfiltered data",
				editedFrom: "v1",
				transform: { filter: [] },
				rows: ROWS,
			})
			expect(store.get(loadedDatasetsAtom)[ID]!.latestVersionId).toBe(restored.id)
			// Made for this visualization: its list gains it and draws it.
			expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", "v2", restored.id])
		})

		it("saves a changed filter, and edits beside it, from the unfiltered rows", async () => {
			const store = mount(filtered())
			openDialog()
			await waitFor(() => expect(screen.getByRole("grid")).toBeTruthy())
			// Swap which city is out, and edit a kept cell.
			fireEvent.click(filterButton("city"))
			fireEvent.click(within(popover("city")).getByLabelText(/Quito/))
			fireEvent.click(within(popover("city")).getByLabelText(/Lima/))
			fireEvent.click(within(popover("city")).getByText("apply"))
			typeInto(0, 1, "25")
			const save = screen.getByText("Save new version").closest("button")!
			await waitFor(() => expect(save.disabled).toBe(false))
			fireEvent.click(save)
			await waitFor(() =>
				expect(store.get(loadedDatasetsAtom)[ID]!.versions).toHaveLength(4)
			)
			const [, , edited, refiltered] = store.get(loadedDatasetsAtom)[ID]!.versions
			expect(edited).toMatchObject({
				filename: "Edited data",
				editedFrom: "v1",
				rows: [ROWS[0], { city: "Quito", sales: "25" }, ROWS[2]],
			})
			expect(refiltered).toMatchObject({
				filename: "Filtered data",
				editedFrom: edited!.id,
				rows: [{ city: "Quito", sales: "25" }, ROWS[2]],
				transform: {
					filter: [{ field: "city", filter: { kind: "values", excluded: ["Lima"] } }],
				},
			})
			expect(store.get(currentDataVersionIdsAtom)).toEqual([
				"v1",
				"v2",
				edited!.id,
				refiltered!.id,
			])
		})
	})
})
