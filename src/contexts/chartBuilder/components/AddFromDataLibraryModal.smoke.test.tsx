import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { clearStockFolders, setStockFolders } from "../lib/stockFolders"
import type { Dataset, DatasetMeta, Folder, Visual } from "../lib/types"
import { WIDE, WIDE_ROWS } from "../lib/versionReplay.fixtures"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	dataFoldersAtom,
	foldersAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	visualsAtom,
} from "../store/atoms"
import { withStockDataFolder } from "../../library/lib/stockDataFolder"

import { AddFromDataLibraryModal } from "./AddFromDataLibraryModal"
import { libraryPickFacts, libraryPickerTree } from "./LibraryDataPicker"

const navigate = vi.fn()
const saveVisual = vi.fn(async () => "vs-saved")

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => navigate,
}))
vi.mock("../store/saveVisual", () => ({
	useSaveVisual: () => saveVisual,
}))

/** The Add from the data library dialog: the chart's own versions first,
 *  then the whole library as the Data tab's rail shows it — a collapsible
 *  tree of data folders, searchable, one data set (or one of its versions)
 *  picked at a time, with its size and what the pick will do shown before
 *  Add. */

const STOCK_VISUAL_FOLDER = { id: "fl-stock", name: "Stock Examples", parentId: null, createdAt: 1 }

beforeEach(() => {
	installInMemoryLocalStorage()
	navigate.mockClear()
	saveVisual.mockClear()
	setStockFolders([STOCK_VISUAL_FOLDER])
})
afterEach(() => {
	cleanup()
	clearStockFolders()
})

const bound = (): Dataset => ({
	id: "ds-bound",
	name: "sales",
	fields: WIDE,
	versions: [
		{ id: "b1", filename: "2024.csv", rows: WIDE_ROWS, createdAt: 1 },
		{ id: "b2", filename: "theirs.csv", rows: WIDE_ROWS, createdAt: 2, scoped: true },
	],
	latestVersionId: "b2",
	createdAt: 1,
})

const source = (): Dataset => ({
	id: "ds-src",
	name: "Sales 2025",
	fields: [...WIDE, { name: "Region", inferredType: "categorical" }],
	versions: [
		{
			id: "s1",
			filename: "2025.csv",
			rows: [{ Year: "2025", Jan: "10", Feb: "20", Region: "N" }],
			createdAt: 10,
		},
		{
			id: "s2",
			filename: "2025-final.csv",
			rows: [
				{ Year: "2025", Jan: "11", Feb: "21", Region: "S" },
				{ Year: "2025", Jan: "12", Feb: "22", Region: "E" },
			],
			createdAt: 11,
		},
	],
	latestVersionId: "s2",
	createdAt: 10,
})

const cities = (): Dataset => ({
	id: "ds-cities",
	name: "cities",
	fields: [{ name: "City", inferredType: "categorical" }],
	versions: [{ id: "c1", filename: "cities.csv", rows: [{ City: "Oslo" }], createdAt: 20 }],
	latestVersionId: "c1",
	createdAt: 20,
})

const loose = (id = "ds-loose", name = "budget"): Dataset => ({
	id,
	name,
	fields: WIDE,
	versions: [{ id: `${id}-1`, filename: "budget.csv", rows: WIDE_ROWS, createdAt: 30 }],
	latestVersionId: `${id}-1`,
	createdAt: 30,
})

const stockData = (): Dataset => ({
	id: "ds-stock",
	name: "penguins",
	fields: [{ name: "Species", inferredType: "categorical" }],
	versions: [{ id: "p1", filename: "penguins.csv", rows: [{ Species: "Adelie" }], createdAt: 5 }],
	latestVersionId: "p1",
	createdAt: 5,
})

const FOLDERS: Folder[] = [
	{ id: "fl-reports", name: "Reports", parentId: null, createdAt: 1, kind: "data", datasetIds: ["ds-src", "ds-bound"] },
	{ id: "fl-2026", name: "2026", parentId: "fl-reports", createdAt: 2, kind: "data", datasetIds: ["ds-cities"] },
]

// A stock example drawn from "penguins" puts it on the stock shelf.
const STOCK_EXAMPLE = {
	id: "vs-example",
	name: "Example",
	folderId: "fl-stock",
	datasetId: "ds-stock",
	createdAt: 1,
	updatedAt: 1,
} as unknown as Visual

const mount = (
	boundId: string | null,
	extra: Dataset[] = [],
	{
		folders = FOLDERS,
		visuals = [STOCK_EXAMPLE],
	}: { folders?: Folder[]; visuals?: Visual[] } = {}
) => {
	let store: TestStore | null = null
	const onClose = vi.fn()
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(
					loadedDatasetsAtom,
					Object.fromEntries(
						[bound(), source(), cities(), loose(), stockData(), ...extra].map((d) => [d.id, d])
					)
				)
				s.set(dataFoldersAtom, folders)
				s.set(foldersAtom, [STOCK_VISUAL_FOLDER])
				s.set(visualsAtom, visuals)
				s.set(currentDatasetIdAtom, boundId)
				s.set(currentDataVersionIdsAtom, null)
				s.set(previewVersionIdAtom, null)
			}}
		>
			<AddFromDataLibraryModal open onClose={onClose} />
		</TestProvider>
	)
	return { store: store!, onClose, dialog: screen.getByRole("dialog") }
}

const list = (dialog: HTMLElement) => within(dialog).getByTestId("library-data-list")

/** The tree's rows top to bottom, as "<indent px> <name>". */
const rows = (dialog: HTMLElement) =>
	[
		...list(dialog).querySelectorAll<HTMLElement>(
			"[data-picker-folder], [data-dataset-row], [data-version-row]"
		),
	].map((row) => {
		const name = row.hasAttribute("data-dataset-row")
			? row.querySelector("button:last-of-type")!.textContent
			: row.textContent
		return `${row.style.paddingLeft} ${name}`
	})

const folderRow = (dialog: HTMLElement, name: string) =>
	within(list(dialog)).getByRole("button", { name })
const datasetButton = (dialog: HTMLElement, name: string) =>
	within(list(dialog)).getByRole("button", { name })
const radios = (dialog: HTMLElement) => dialog.querySelectorAll('input[type="radio"]').length

describe("AddFromDataLibraryModal — the whole library", () => {
	it("shows every other data set in the Data tab's tree: folders nested, the stock shelf last among them, then the unfiled", () => {
		const { dialog } = mount("ds-bound")
		// The chart's own part first: v2 is another visual's, so it's offered.
		expect(within(dialog).getByRole("checkbox", { name: /theirs\.csv/ })).toBeTruthy()
		// Subfolders before a folder's own data sets, as in the rail; the
		// bound data set is not repeated; data sets show only their names.
		expect(rows(dialog)).toEqual([
			"4px Reports",
			"20px 2026",
			"36px cities",
			"20px Sales 2025",
			"4px Stock Data Sets",
			"20px penguins",
			"4px Not in a folder",
			"20px budget",
		])
		expect(within(list(dialog)).queryByRole("button", { name: "sales" })).toBeNull()
		expect(list(dialog).textContent).not.toContain("rows")
		// Folders open, data sets closed.
		expect(folderRow(dialog, "Reports").getAttribute("aria-expanded")).toBe("true")
		expect(
			within(dialog).getByRole("button", { name: "Expand the versions of Sales 2025" }).getAttribute("aria-expanded")
		).toBe("false")
		expect(radios(dialog)).toBe(0)
		// Nothing picked yet.
		expect(
			(within(dialog).getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled
		).toBe(true)
		expect(within(dialog).queryByTestId("library-pick-facts")).toBeNull()
	})

	it("opens and closes folders and data sets without picking anything", () => {
		const { dialog } = mount("ds-bound")
		const reports = folderRow(dialog, "Reports")
		fireEvent.click(reports)
		expect(reports.getAttribute("aria-expanded")).toBe("false")
		expect(rows(dialog)).toEqual([
			"4px Reports",
			"4px Stock Data Sets",
			"20px penguins",
			"4px Not in a folder",
			"20px budget",
		])
		fireEvent.click(reports)
		const chevron = within(dialog).getByRole("button", { name: "Expand the versions of Sales 2025" })
		fireEvent.click(chevron)
		expect(chevron.getAttribute("aria-expanded")).toBe("true")
		expect(chevron.getAttribute("aria-label")).toBe("Collapse the versions of Sales 2025")
		// Its versions, oldest first, labelled as the rail labels them.
		const versions = within(list(dialog))
			.getAllByRole("button")
			.filter((b) => b.hasAttribute("data-version-row"))
		expect(versions.map((b) => b.textContent)).toEqual([
			expect.stringMatching(/^v1 · 2025\.csv · (?!.*latest)/),
			expect.stringMatching(/^v2 · 2025-final\.csv · .* · latest$/),
		])
		expect(versions.map((b) => b.style.paddingLeft)).toEqual(["36px", "36px"])
		expect(within(dialog).queryByTestId("library-pick-outcome")).toBeNull()
		expect(list(dialog).querySelector('[aria-current="true"]')).toBeNull()
		fireEvent.click(chevron)
		expect(list(dialog).querySelector("[data-version-row]")).toBeNull()
	})

	it("lists an opened data set's versions as a tree: a change under the version it was made from", () => {
		const row = { Year: "2025", Jan: "10", Feb: "20" }
		const v = (id: string, filename: string, editedFrom?: string) => ({
			id,
			filename,
			rows: [row],
			createdAt: 40,
			...(editedFrom ? { editedFrom } : {}),
		})
		const branched: Dataset = {
			id: "ds-branched",
			name: "branched",
			fields: WIDE,
			versions: [
				v("t-a", "a.csv"),
				v("t-a-edit", "Edited data", "t-a"),
				v("t-a-edit2", "Edited data", "t-a-edit"),
				v("t-b", "b.csv"),
				v("t-b-edit", "Edited data", "t-b"),
				// A second, separate change to the first file.
				v("t-a-other", "Edited data", "t-a"),
				// Past the indent cap.
				v("t-a-edit3", "Edited data", "t-a-edit2"),
				v("t-a-edit4", "Edited data", "t-a-edit3"),
				// Made from a version that was deleted since.
				v("t-orphan", "Edited data", "gone"),
			],
			latestVersionId: "t-orphan",
			createdAt: 40,
		}
		const { dialog } = mount("ds-bound", [branched])
		fireEvent.click(within(dialog).getByRole("button", { name: "Expand the versions of branched" }))
		const versions = [...list(dialog).querySelectorAll<HTMLElement>("[data-version-row]")]
		// "branched" sits under "Not in a folder" at 20px; its top-level
		// versions one step in, 16px a level after that, held at three levels.
		expect(
			versions.map(
				(el) =>
					`${el.dataset.depth} ${el.style.paddingLeft} ${el.textContent!.split(" · ").slice(0, 2).join(" · ")}`
			)
		).toEqual([
			"0 36px v1 · a.csv",
			"1 52px v2 · edited by hand",
			"2 68px v3 · edited by hand",
			"3 84px v7 · edited by hand",
			"4 84px v8 · edited by hand",
			"1 52px v6 · edited by hand",
			"0 36px v4 · b.csv",
			"1 52px v5 · edited by hand",
			"0 36px v9 · edited by hand",
		])
		// The indent in words, for a screen reader: a nested row is described
		// by the version it was made from (the true parent, past the indent
		// cap too), in a hidden note outside the button, so its name is
		// still its label alone.
		expect(
			versions.map((el) => {
				const id = el.getAttribute("aria-describedby")
				const note = id === null ? null : document.getElementById(id)
				if (note) {
					expect(note.hidden).toBe(true)
					expect(el.contains(note)).toBe(false)
				}
				expect(el.getAttribute("aria-level")).toBeNull()
				return note?.textContent ?? null
			})
		).toEqual([
			null,
			"made from v1 · a.csv",
			"made from v2 · edited by hand",
			"made from v3 · edited by hand",
			"made from v7 · edited by hand",
			"made from v1 · a.csv",
			null,
			"made from v4 · b.csv",
			null,
		])
		expect(versions.at(-1)!.textContent).toMatch(/ · latest$/)
		// A nested row picks its own version, and only it is marked.
		const nested = versions.find((el) => el.dataset.versionRow === "t-a-other")!
		fireEvent.click(nested)
		expect(nested.getAttribute("aria-current")).toBe("true")
		expect(list(dialog).querySelectorAll('[aria-current="true"]')).toHaveLength(1)
		expect(within(dialog).getByTestId("library-pick-facts").textContent).toContain("9 versions")
	})

	it("picks a data set on its latest version and shows its size and what Add does", async () => {
		const { dialog, store, onClose } = mount("ds-bound")
		fireEvent.click(datasetButton(dialog, "Sales 2025"))
		expect(datasetButton(dialog, "Sales 2025").getAttribute("aria-current")).toBe("true")
		expect(
			list(dialog).querySelector('[data-dataset-row="ds-src"]')!.className
		).toContain("vc-nav-active")
		expect(within(dialog).getByTestId("library-pick-facts").textContent).toBe(
			"2 rows × 4 columns · 2 versions"
		)
		const outcome = within(dialog).getByTestId("library-pick-outcome")
		expect(outcome.textContent).toContain("Adds it to this visualization as a new data version")
		expect(outcome.textContent).toContain("stored with “sales”")
		expect(outcome.textContent).toContain("Region")
		// The quiet way out, too.
		expect(
			within(dialog).getByRole("button", { name: "Start a new visualization with it" })
		).toBeTruthy()
		const add = within(dialog).getByRole("button", { name: "Add" }) as HTMLButtonElement
		expect(add.disabled).toBe(false)
		fireEvent.click(add)
		await waitFor(() => expect(onClose).toHaveBeenCalled())
		const copy = store.get(loadedDatasetsAtom)["ds-bound"]!.versions.at(-1)!
		expect(copy).toMatchObject({
			filename: "2025-final.csv",
			importedFrom: { datasetId: "ds-src", versionId: "s2" },
		})
	})

	it("picks one version from an opened data set and adds that one", async () => {
		const { dialog, store, onClose } = mount("ds-bound")
		fireEvent.click(datasetButton(dialog, "Sales 2025"))
		fireEvent.click(within(dialog).getByRole("button", { name: "Expand the versions of Sales 2025" }))
		const v1 = within(list(dialog)).getByRole("button", { name: /^v1 · 2025\.csv/ })
		fireEvent.click(v1)
		// One thing picked: the version row, not its data set.
		expect(v1.getAttribute("aria-current")).toBe("true")
		expect(v1.className).toContain("vc-nav-active")
		expect(datasetButton(dialog, "Sales 2025").getAttribute("aria-current")).toBeNull()
		expect(list(dialog).querySelectorAll('[aria-current="true"]')).toHaveLength(1)
		expect(within(dialog).getByTestId("library-pick-facts").textContent).toBe(
			"1 row × 4 columns · 2 versions"
		)
		fireEvent.click(within(dialog).getByRole("button", { name: "Add" }))
		await waitFor(() => expect(onClose).toHaveBeenCalled())
		const ds = store.get(loadedDatasetsAtom)["ds-bound"]!
		const copy = ds.versions.at(-1)!
		expect(copy).toMatchObject({
			filename: "2025.csv",
			scoped: true,
			importedFrom: { datasetId: "ds-src", versionId: "s1" },
		})
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["b1", copy.id])
	})

	it("says a stored copy is reused", async () => {
		const { dialog, store } = mount("ds-bound")
		store.set(loadedDatasetsAtom, (prev) => ({
			...prev,
			"ds-bound": {
				...prev["ds-bound"]!,
				versions: [
					...prev["ds-bound"]!.versions,
					{
						id: "b3",
						filename: "2025.csv",
						rows: [],
						createdAt: 3,
						scoped: true,
						importedFrom: { datasetId: "ds-src", versionId: "s2" },
					},
				],
			},
		}))
		fireEvent.click(datasetButton(dialog, "Sales 2025"))
		expect(within(dialog).getByTestId("library-pick-outcome").textContent).toContain(
			"A copy is already stored with “sales”, so nothing is stored again."
		)
	})

	it("shows why an incompatible pick can't be added and offers a new visualization", async () => {
		const { dialog, onClose } = mount("ds-bound")
		fireEvent.click(datasetButton(dialog, "cities"))
		expect(within(dialog).getByTestId("library-pick-facts").textContent).toBe(
			"1 row × 1 column"
		)
		expect(within(dialog).getByTestId("library-pick-outcome").textContent).toMatch(
			/Can’t add it to this visualization: missing columns?: /
		)
		expect(within(dialog).queryByRole("button", { name: "Add" })).toBeNull()
		const start = within(dialog).getAllByRole("button", {
			name: "Start a new visualization with it",
		})
		expect(start).toHaveLength(1)
		fireEvent.click(start[0]!)
		await waitFor(() => expect(navigate).toHaveBeenCalled())
		expect(saveVisual).toHaveBeenCalledTimes(1)
		expect(onClose).toHaveBeenCalled()
		expect(navigate).toHaveBeenCalledWith({
			to: "/editor/new",
			search: { datasetId: "ds-cities" },
		})
	})

	it("passes a version a new visual wouldn't draw on the route", async () => {
		const { dialog } = mount("ds-bound")
		fireEvent.click(within(dialog).getByRole("button", { name: "Expand the versions of Sales 2025" }))
		fireEvent.click(within(list(dialog)).getByRole("button", { name: /^v1 · 2025\.csv/ }))
		fireEvent.click(within(dialog).getByRole("button", { name: "Start a new visualization with it" }))
		await waitFor(() => expect(navigate).toHaveBeenCalled())
		expect(navigate).toHaveBeenCalledWith({
			to: "/editor/new",
			search: { datasetId: "ds-src", versionId: "s1" },
		})
	})

	it("searches by name, opening the folders that hold a match", () => {
		const { dialog } = mount("ds-bound")
		const search = within(dialog).getByRole("searchbox", { name: "Search data sets" })
		// Closed by hand, opened by the search, closed again after it.
		fireEvent.click(folderRow(dialog, "Reports"))
		fireEvent.change(search, { target: { value: "CIT" } })
		expect(rows(dialog)).toEqual(["4px Reports", "20px 2026", "36px cities"])
		expect(folderRow(dialog, "Reports").getAttribute("aria-expanded")).toBe("true")
		fireEvent.change(search, { target: { value: "" } })
		expect(folderRow(dialog, "Reports").getAttribute("aria-expanded")).toBe("false")
		fireEvent.change(search, { target: { value: "zzz" } })
		expect(rows(dialog)).toEqual([])
		expect(list(dialog).textContent).toContain("No data set matches “zzz”.")
	})

	it("keeps one pick: a checked version clears the library pick and back", () => {
		const { dialog } = mount("ds-bound")
		const box = within(dialog).getByRole("checkbox", { name: /theirs\.csv/ }) as HTMLInputElement
		fireEvent.click(datasetButton(dialog, "Sales 2025"))
		expect(datasetButton(dialog, "Sales 2025").getAttribute("aria-current")).toBe("true")
		fireEvent.click(box)
		expect(box.checked).toBe(true)
		expect(datasetButton(dialog, "Sales 2025").getAttribute("aria-current")).toBeNull()
		expect(within(dialog).queryByTestId("library-pick-outcome")).toBeNull()
		fireEvent.click(datasetButton(dialog, "Sales 2025"))
		expect(box.checked).toBe(false)
	})

	it("starts a long unfiled list and stock shelf closed", () => {
		const many = Array.from({ length: 9 }, (_, i) => loose(`ds-extra-${i}`, `extra ${i}`))
		const { dialog } = mount("ds-bound", many)
		const unfiled = folderRow(dialog, "Not in a folder")
		expect(unfiled.getAttribute("aria-expanded")).toBe("false")
		expect(within(list(dialog)).queryByRole("button", { name: "budget" })).toBeNull()
		// The short stock shelf starts open.
		expect(folderRow(dialog, "Stock Data Sets").getAttribute("aria-expanded")).toBe("true")
		fireEvent.click(unfiled)
		expect(datasetButton(dialog, "budget")).toBeTruthy()
	})

	it("starts a long group open when it is all the tree holds", () => {
		const many = Array.from({ length: 9 }, (_, i) => loose(`ds-extra-${i}`, `extra ${i}`))
		// No folders, and no stock example: every data set is unfiled.
		const unfiledOnly = mount("ds-bound", many, { folders: [], visuals: [] })
		const unfiled = folderRow(unfiledOnly.dialog, "Not in a folder")
		expect(unfiled.getAttribute("aria-expanded")).toBe("true")
		expect(datasetButton(unfiledOnly.dialog, "budget")).toBeTruthy()
		expect(rows(unfiledOnly.dialog)[0]).toBe("4px Not in a folder")
		cleanup()

		// Every data set drawn by a stock example: the shelf alone.
		const all = [bound(), source(), cities(), loose(), stockData(), ...many]
		const examples = all.map(
			(d) => ({ ...STOCK_EXAMPLE, id: `vs-${d.id}`, datasetId: d.id }) as Visual
		)
		const shelfOnly = mount(null, many, { folders: [], visuals: examples })
		expect(rows(shelfOnly.dialog)[0]).toBe("4px Stock Data Sets")
		expect(
			folderRow(shelfOnly.dialog, "Stock Data Sets").getAttribute("aria-expanded")
		).toBe("true")
		expect(within(list(shelfOnly.dialog)).queryByRole("button", { name: "Not in a folder" })).toBeNull()
		expect(datasetButton(shelfOnly.dialog, "extra 8")).toBeTruthy()
	})

	it("with no data set bound, offers the same tree alone and binds the pick directly", async () => {
		const { dialog, store, onClose } = mount(null)
		expect(within(dialog).queryByRole("checkbox")).toBeNull()
		expect(radios(dialog)).toBe(0)
		expect(dialog.textContent).not.toContain("This visualization’s data")
		expect(dialog.textContent).toContain("Pick a data set to make this visualization with.")
		// Nothing bound, so nothing is left out.
		expect(rows(dialog)).toEqual([
			"4px Reports",
			"20px 2026",
			"36px cities",
			"20px sales",
			"20px Sales 2025",
			"4px Stock Data Sets",
			"20px penguins",
			"4px Not in a folder",
			"20px budget",
		])
		fireEvent.click(datasetButton(dialog, "Sales 2025"))
		expect(within(dialog).getByTestId("library-pick-facts").textContent).toBe(
			"2 rows × 4 columns · 2 versions"
		)
		expect(within(dialog).getByTestId("library-pick-outcome").textContent).toBe(
			"This visualization will use “Sales 2025”."
		)
		expect(
			within(dialog).queryByRole("button", { name: "Start a new visualization with it" })
		).toBeNull()
		// The pick becomes this visualization's data set.
		expect(within(dialog).queryByRole("button", { name: "Add" })).toBeNull()
		const before = store.get(loadedDatasetsAtom)["ds-src"]
		fireEvent.click(within(dialog).getByRole("button", { name: "Use this data" }))
		await waitFor(() => expect(onClose).toHaveBeenCalled())
		expect(store.get(currentDatasetIdAtom)).toBe("ds-src")
		expect(store.get(loadedDatasetsAtom)["ds-src"]).toBe(before)
	})
})

describe("libraryPickerTree", () => {
	const meta = (id: string, name: string, extra: Partial<DatasetMeta> = {}): DatasetMeta => ({
		id,
		name,
		fields: [],
		versions: [{ id: `${id}-v1`, filename: "x.csv", createdAt: 1, rowCount: 1 }],
		latestVersionId: `${id}-v1`,
		createdAt: 1,
		...extra,
	})
	const datasets = Object.fromEntries(
		[
			meta("a", "Alpha"),
			meta("a2", "Alpha edited", { createdAt: 2, derivedFrom: { datasetId: "a", versionId: "a-v1" } }),
			meta("b", "beta"),
			meta("c", "Gamma"),
			meta("d", "Delta"),
			meta("s", "Stock cars"),
			meta("o", "Orphaned"),
		].map((m) => [m.id, m])
	)
	const folders = withStockDataFolder(
		[
			{ id: "f-z", name: "Zed", parentId: null, createdAt: 1, kind: "data", datasetIds: ["c"] },
			{ id: "f-a", name: "Archive", parentId: null, createdAt: 1, kind: "data", datasetIds: ["b"] },
			{ id: "f-a10", name: "Q10", parentId: "f-a", createdAt: 1, kind: "data", datasetIds: [] },
			{ id: "f-a2", name: "Q2", parentId: "f-a", createdAt: 1, kind: "data", datasetIds: ["d"] },
			// Its parent is gone: it lists at the top level, as in the rail.
			{ id: "f-x", name: "Lost", parentId: "f-gone", createdAt: 1, kind: "data", datasetIds: ["o"] },
		],
		["s"]
	)
	type Shape = [string, Shape[], string[]]
	const shape = (tree: ReturnType<typeof libraryPickerTree>) => {
		const names = (nodes: { meta: DatasetMeta; children: unknown[] }[]): string[] =>
			nodes.map((n) => n.meta.name)
		const folder = (f: ReturnType<typeof libraryPickerTree>["folders"][number]): Shape => [
			f.folder.name,
			f.subfolders.map(folder),
			names(f.datasets),
		]
		return {
			folders: tree.folders.map(folder),
			unfiled: tree.unfiled.map((n) => [n.meta.name, n.children.map((c) => c.meta.name)]),
			stock: tree.stock && folder(tree.stock),
		}
	}

	it("nests folders by name as the rail does and leaves out folders with nothing to offer", () => {
		expect(shape(libraryPickerTree(datasets, folders, null, ""))).toEqual({
			// Q10 is empty: not shown. Names sort numerically (Q2 before Q10).
			folders: [
				["Archive", [["Q2", [], ["Delta"]]], ["beta"]],
				["Lost", [], ["Orphaned"]],
				["Zed", [], ["Gamma"]],
			],
			// A data set made from another sits under it.
			unfiled: [["Alpha", ["Alpha edited"]]],
			stock: ["Stock Data Sets", [], ["Stock cars"]],
		})
	})

	it("leaves out the bound data set; one made from it then stands on its own", () => {
		const tree = shape(libraryPickerTree(datasets, folders, "a", ""))
		expect(tree.unfiled).toEqual([["Alpha edited", []]])
	})

	it("searches by name, ignoring case, listing matches flat and dropping folders without one", () => {
		expect(shape(libraryPickerTree(datasets, folders, null, " ALPHA "))).toEqual({
			folders: [],
			unfiled: [
				["Alpha", []],
				["Alpha edited", []],
			],
			stock: null,
		})
		expect(shape(libraryPickerTree(datasets, folders, null, "del")).folders).toEqual([
			["Archive", [["Q2", [], ["Delta"]]], []],
		])
	})

	it("states a version's size and its data set's version count", () => {
		const two = meta("t", "Two", {
			fields: [
				{ name: "A", inferredType: "categorical" },
				{ name: "B", inferredType: "quantitative" },
			],
			versions: [
				{
					id: "t1",
					filename: "x.csv",
					createdAt: 1,
					rowCount: 1200,
					fields: [{ name: "A", inferredType: "categorical" }],
				},
				{ id: "t2", filename: "y.csv", createdAt: 2, rowCount: 1 },
			],
			latestVersionId: "t2",
		})
		expect(libraryPickFacts(two, "t1")).toBe(`${(1200).toLocaleString()} rows × 1 column · 2 versions`)
		expect(libraryPickFacts(two, "t2")).toBe("1 row × 2 columns · 2 versions")
	})
})
