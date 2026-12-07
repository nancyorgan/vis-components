import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import type { Dataset, Folder } from "../../chartBuilder/lib/types"
import {
	dataFoldersAtom,
	libraryCollapsedFoldersAtom,
	loadedDatasetsAtom,
	visualsAtom,
} from "../../chartBuilder/store/atoms"
import { DATASETS_DRAG_TYPE, encodeDatasetsDrag } from "../lib/dataDnd"
import { UNFILED_FOLDER_ID } from "../lib/folderSubtree"
import { DataFolderTree } from "./DataFolderTree"

/** The Data tab's rail: the data sets in no folder list flat in one block,
 *  under a quiet "Not in a folder" caption (text, not a row), that is a
 *  click target of its own, as in the visuals' tree — a click
 *  anywhere in it filters the list to them, and there only a data set's
 *  name opens it — and that takes a data set out of its folder. A data set
 *  in a folder opens on a click anywhere on its row. */

const FIELDS = [
	{ name: "city", inferredType: "categorical" as const },
	{ name: "sales", inferredType: "quantitative" as const },
]

const ds = (id: string, name: string): Dataset =>
	buildDataset({
		id,
		name,
		fields: FIELDS,
		versions: [{ id: `${id}-v1`, filename: `${name}.csv`, rows: [{ city: "A", sales: "1" }], createdAt: 1 }],
	})

const folder = (id: string, name: string, datasetIds: string[]): Folder => ({
	id,
	name,
	parentId: null,
	createdAt: 1,
	kind: "data",
	datasetIds,
})

let store: TestStore | null = null
const onSelect = vi.fn()
const onOpenDataset = vi.fn()

const mount = ({
	datasets = [ds("ds-a", "alpha"), ds("ds-b", "beta"), ds("ds-c", "gamma")],
	folders = [folder("fl-mine", "Mine", ["ds-c"])],
	selectedFolderId = null,
	openDatasetId = null,
	openVersionId = null,
	revealOpen = false,
	collapsed = [],
}: {
	datasets?: Dataset[]
	folders?: Folder[]
	selectedFolderId?: string | null
	openDatasetId?: string | null
	openVersionId?: string | null
	revealOpen?: boolean
	collapsed?: string[]
} = {}) => {
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(visualsAtom, [])
				s.set(loadedDatasetsAtom, Object.fromEntries(datasets.map((d) => [d.id, d])))
				s.set(dataFoldersAtom, folders)
				s.set(libraryCollapsedFoldersAtom, new Set(collapsed))
			}}
		>
			<DataFolderTree
				selectedFolderId={selectedFolderId}
				onSelect={onSelect}
				onOpenDataset={onOpenDataset}
				openDatasetId={openDatasetId}
				openVersionId={openVersionId}
				revealOpen={revealOpen}
			/>
		</TestProvider>
	)
	return screen.getByTestId("data-folder-tree")
}

const unfiledArea = (tree: HTMLElement) =>
	tree.querySelector("[data-unfiled-area]") as HTMLElement

const datasetRow = (tree: HTMLElement, id: string) =>
	tree.querySelector(`[data-dataset-row="${id}"]`) as HTMLElement

const versionRow = (tree: HTMLElement, id: string) =>
	tree.querySelector(`[data-version-row="${id}"]`) as HTMLElement

/** A data set with two versions, which list under it (open by default). */
const history = (): Dataset =>
	buildDataset({
		id: "ds-h",
		name: "history",
		fields: FIELDS,
		versions: [
			{ id: "h1", filename: "h1.csv", rows: [{ city: "A", sales: "1" }], createdAt: 1 },
			{ id: "h2", filename: "h2.csv", rows: [{ city: "B", sales: "2" }], createdAt: 2 },
		],
	})

const unfiledNames = (tree: HTMLElement) =>
	[...tree.querySelectorAll("[data-unfiled-area] [data-dataset-row]")].map(
		(row) => row.textContent
	)

beforeEach(() => {
	installInMemoryLocalStorage()
	store = null
	onSelect.mockClear()
	onOpenDataset.mockClear()
})
afterEach(cleanup)

describe("the rail's unfiled block", () => {
	it("lists the unfiled data sets flat, with no header row of its own", () => {
		const tree = mount()
		expect(tree.querySelector("[data-unfiled-row]")).toBeNull()
		expect(unfiledNames(tree)).toEqual(["alpha", "beta"])
		expect(datasetRow(tree, "ds-a").style.paddingLeft).toBe("4px")
	})

	it("is captioned by a quiet line of text, not a row", () => {
		const tree = mount()
		const caption = within(unfiledArea(tree)).getByText("Not in a folder")
		// The block's first line.
		expect(unfiledArea(tree).firstElementChild).toBe(caption)
		expect(caption.tagName).toBe("P")
		expect(caption.className).toContain("text-xs")
		expect(caption.className).toContain("vc-muted")
		// Not a folder row's look: no bold brand purple, no hover of its own.
		expect(caption.className).not.toContain("font-bold")
		expect(caption.className).not.toContain("text-vc-brand-text")
		expect(caption.className).not.toContain("hover:")
		// Not a control: no button, no chevron, no tab stop.
		expect(caption.querySelector("button, svg")).toBeNull()
		expect(caption.hasAttribute("tabindex")).toBe(false)
		expect(caption.hasAttribute("role")).toBe(false)
		expect(within(tree).queryByRole("button", { name: /Not in a folder/ })).toBeNull()
	})

	it("a click on the caption selects the unfiled view", () => {
		const tree = mount()
		fireEvent.click(within(unfiledArea(tree)).getByText("Not in a folder"))
		expect(onSelect).toHaveBeenCalledWith(UNFILED_FOLDER_ID)
		expect(onOpenDataset).not.toHaveBeenCalled()
	})

	it("has no caption while every data set is in a folder", () => {
		const tree = mount({ folders: [folder("fl-mine", "Mine", ["ds-a", "ds-b", "ds-c"])] })
		expect(unfiledArea(tree).childElementCount).toBe(0)
		expect(within(tree).queryByText("Not in a folder")).toBeNull()
	})

	it("a click on a data set's name opens it, and selects nothing", () => {
		const tree = mount()
		fireEvent.click(within(datasetRow(tree, "ds-a")).getByRole("button", { name: "alpha" }))
		expect(onOpenDataset).toHaveBeenCalledWith("ds-a")
		expect(onSelect).not.toHaveBeenCalled()
	})

	it("a click on the rest of a data set's row selects the unfiled view and opens nothing", () => {
		const tree = mount()
		fireEvent.click(datasetRow(tree, "ds-a"))
		expect(onSelect).toHaveBeenCalledWith(UNFILED_FOLDER_ID)
		expect(onOpenDataset).not.toHaveBeenCalled()
	})

	it("its name is sized to its text, and the row takes no hover highlight of its own", () => {
		const tree = mount()
		const row = datasetRow(tree, "ds-a")
		const name = within(row).getByRole("button", { name: "alpha" })
		expect(name.className).not.toContain("flex-1")
		expect(name.className).toContain("hover:underline")
		expect(row.className).not.toContain("hover:bg-stone-100")
		// The block is the one target that highlights.
		expect(unfiledArea(tree).className).toContain("hover:bg-stone-100")
	})

	it("a click on the block's background selects the unfiled view", () => {
		const tree = mount()
		fireEvent.click(unfiledArea(tree))
		expect(onSelect).toHaveBeenCalledWith(UNFILED_FOLDER_ID)
		expect(onOpenDataset).not.toHaveBeenCalled()
	})

	it("a chevron there only expands, and only a version's label opens that version", () => {
		const tree = mount({ datasets: [history()], folders: [] })
		fireEvent.click(within(tree).getByRole("button", { name: "Collapse the versions of history" }))
		expect(tree.querySelectorAll("[data-version-row]")).toHaveLength(0)
		fireEvent.click(within(tree).getByRole("button", { name: "Expand the versions of history" }))
		expect(onSelect).not.toHaveBeenCalled()
		expect(onOpenDataset).not.toHaveBeenCalled()
		const row = versionRow(tree, "h1")
		const label = within(row).getByRole("button", { name: /^v1 · h1\.csv/ })
		fireEvent.click(label)
		expect(onOpenDataset).toHaveBeenCalledWith("ds-h", "h1")
		expect(onSelect).not.toHaveBeenCalled()
	})

	it("a click on the rest of a version's row selects the unfiled view and opens nothing", () => {
		const tree = mount({ datasets: [history()], folders: [] })
		fireEvent.click(versionRow(tree, "h2"))
		expect(onSelect).toHaveBeenCalledWith(UNFILED_FOLDER_ID)
		expect(onOpenDataset).not.toHaveBeenCalled()
	})

	it("a version's label is sized to its text, and its row takes no hover highlight of its own", () => {
		const tree = mount({ datasets: [history()], folders: [] })
		const row = versionRow(tree, "h1")
		const label = within(row).getByRole("button", { name: /^v1 · h1\.csv/ })
		expect(label.className).not.toContain("flex-1")
		expect(label.className).toContain("hover:underline")
		expect(row.className).not.toContain("hover:bg-stone-100")
	})

	it("a data set in a folder opens on a click anywhere on its row", () => {
		const tree = mount()
		fireEvent.click(datasetRow(tree, "ds-c"))
		expect(onOpenDataset).toHaveBeenCalledWith("ds-c")
		expect(onSelect).not.toHaveBeenCalled()
	})

	it("a version in a folder opens on a click anywhere on its row, which highlights", () => {
		const tree = mount({
			datasets: [history()],
			folders: [folder("fl-mine", "Mine", ["ds-h"])],
		})
		const row = versionRow(tree, "h2")
		expect(row.className).toContain("hover:bg-stone-100")
		expect(within(row).getByRole("button", { name: /^v2 · h2\.csv/ }).className).toContain(
			"flex-1"
		)
		fireEvent.click(row)
		expect(onOpenDataset).toHaveBeenCalledWith("ds-h", "h2")
		expect(onSelect).not.toHaveBeenCalled()
	})

	it("lists a data set's versions as a tree: a change under the version it was made from", () => {
		const row = { city: "A", sales: "1" }
		const v = (id: string, filename: string, editedFrom?: string) => ({
			id,
			filename,
			rows: [row],
			createdAt: 1,
			...(editedFrom ? { editedFrom } : {}),
		})
		const branched = buildDataset({
			id: "ds-t",
			name: "branched",
			fields: FIELDS,
			versions: [
				v("a", "a.csv"),
				v("a-edit", "Edited data", "a"),
				v("a-edit2", "Edited data", "a-edit"),
				v("b", "b.csv"),
				v("b-edit", "Edited data", "b"),
				// A second, separate change to the first file.
				v("a-other", "Edited data", "a"),
				// Four more deep: past the indent cap.
				v("a-edit3", "Edited data", "a-edit2"),
				v("a-edit4", "Edited data", "a-edit3"),
				// Made from a version that was deleted since.
				v("orphan", "Edited data", "gone"),
			],
		})
		const tree = mount({
			datasets: [branched],
			folders: [folder("fl-mine", "Mine", ["ds-t"])],
		})
		const drawn = [...tree.querySelectorAll<HTMLElement>("[data-version-row]")].map(
			(el) =>
				`${el.dataset.depth} ${el.style.paddingLeft} ${el.textContent!.replace(" · unused", "")}`
		)
		// The data set's row is at 20px (in a folder); its top-level versions
		// one step in, 16px a level after that, held at three levels.
		expect(drawn).toEqual([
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
		// The indent in words, for a screen reader: a nested row's button is
		// described by the version it was made from — the true parent, past
		// the indent cap too — and its name is still its label alone.
		const described = [...tree.querySelectorAll<HTMLElement>("[data-version-row]")].map(
			(el) => {
				const button = within(el).getByRole("button")
				const id = button.getAttribute("aria-describedby")
				const note = id === null ? null : document.getElementById(id)
				// Hidden: heard as the description, never as text of its own.
				if (note) expect(note.hidden).toBe(true)
				expect(button.getAttribute("aria-level")).toBeNull()
				return note?.textContent ?? null
			}
		)
		expect(described).toEqual([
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
		expect(
			within(versionRow(tree, "a-edit")).getByRole("button", {
				name: "v2 · edited by hand · unused",
			})
		).toBeTruthy()
		// A row opens its own version, wherever it sits in the tree.
		fireEvent.click(versionRow(tree, "a-other"))
		expect(onOpenDataset).toHaveBeenCalledWith("ds-t", "a-other")
	})

	it("lists versions that are all new data as before: one column, oldest first", () => {
		const tree = mount({
			datasets: [history()],
			folders: [folder("fl-mine", "Mine", ["ds-h"])],
		})
		expect(
			[...tree.querySelectorAll<HTMLElement>("[data-version-row]")].map(
				(el) => `${el.dataset.depth} ${el.style.paddingLeft} ${el.dataset.versionRow}`
			)
		).toEqual(["0 36px h1", "0 36px h2"])
	})

	it("a row there still drags", () => {
		const tree = mount()
		const row = datasetRow(tree, "ds-a")
		expect(row.getAttribute("draggable")).toBe("true")
		const setData = vi.fn()
		fireEvent.dragStart(row, { dataTransfer: { setData, effectAllowed: "none" } })
		expect(setData).toHaveBeenCalledWith(DATASETS_DRAG_TYPE, encodeDatasetsDrag(["ds-a"]))
	})

	it("the block takes a data set out of its folder", () => {
		const tree = mount()
		const area = unfiledArea(tree)
		const dataTransfer = {
			types: [DATASETS_DRAG_TYPE],
			getData: () => encodeDatasetsDrag(["ds-c"]),
			dropEffect: "none",
		}
		fireEvent.dragOver(area, { dataTransfer })
		fireEvent.drop(area, { dataTransfer })
		expect(store!.get(dataFoldersAtom)[0]!.datasetIds).toEqual([])
		expect(unfiledNames(tree)).toEqual(["alpha", "beta", "gamma"])
	})
})

describe("the rail's hover labels", () => {
	it("names only icon controls: no title on a data set's name or a version row", () => {
		const tree = mount({
			datasets: [history(), ds("ds-a", "alpha")],
			folders: [folder("fl-mine", "Mine", ["ds-h"])],
		})
		expect(within(datasetRow(tree, "ds-a")).getByRole("button", { name: "alpha" }).hasAttribute("title")).toBe(false)
		expect(datasetRow(tree, "ds-h").querySelector("[title]")).toBeNull()
		expect(versionRow(tree, "h1").querySelector("[title]")).toBeNull()
		expect(versionRow(tree, "h1").hasAttribute("title")).toBe(false)
		const remove = within(tree).getByRole("button", { name: "Delete folder Mine" })
		expect(remove.getAttribute("title")).toBe("Delete folder")
		expect(remove.className).toContain("vc-icon-button-quiet")
	})

	it("tells a screen reader that a data set was made from the one above", () => {
		const source = ds("ds-s", "source")
		const copy = { ...ds("ds-d", "copy"), derivedFrom: { datasetId: "ds-s", versionId: "ds-s-v1" } }
		const tree = mount({ datasets: [source, copy], folders: [] })
		expect(
			within(datasetRow(tree, "ds-d")).getByRole("button", {
				name: "copy — made from the data set above",
			})
		).toBeTruthy()
		expect(datasetRow(tree, "ds-d").textContent).toBe("↳copy")
	})
})

/** The page arrived on an open data set (Back, a reload, a link): the rail
 *  opens what hides its row and scrolls just far enough to show it. A data
 *  set picked in the rail or the list is where the user is looking, and
 *  moves nothing. */
describe("the rail brings the open data set's row into view", () => {
	const scrolled = vi.fn<(this: Element, options?: ScrollIntoViewOptions) => void>()
	beforeEach(() => {
		scrolled.mockClear()
		Element.prototype.scrollIntoView = function (this: Element, options) {
			scrolled.call(this, options as ScrollIntoViewOptions)
		}
	})
	const scrolledRows = () => scrolled.mock.contexts

	it("scrolls to the row once, by the least that shows it, without animation", () => {
		const tree = mount({ openDatasetId: "ds-b", revealOpen: true })
		expect(scrolledRows()).toEqual([datasetRow(tree, "ds-b")])
		expect(scrolled).toHaveBeenCalledWith({
			block: "nearest",
			inline: "nearest",
			behavior: "instant",
		})
		// Later renders and snapshots don't scroll again.
		act(() => {
			store!.set(visualsAtom, [])
		})
		act(() => {
			store!.set(dataFoldersAtom, (prev) => prev.map((f) => ({ ...f })))
		})
		expect(scrolled).toHaveBeenCalledTimes(1)
	})

	it("leaves the rail alone for a data set picked here", () => {
		mount({ openDatasetId: "ds-b", collapsed: ["fl-mine"] })
		expect(scrolled).not.toHaveBeenCalled()
		expect(store!.get(libraryCollapsedFoldersAtom).has("fl-mine")).toBe(true)
	})

	it("opens the folders above the row, and no others", () => {
		const tree = mount({
			datasets: [ds("ds-a", "alpha"), ds("ds-c", "gamma")],
			folders: [
				folder("fl-top", "Top", []),
				{ ...folder("fl-inner", "Inner", ["ds-c"]), parentId: "fl-top" },
				folder("fl-other", "Other", ["ds-a"]),
			],
			collapsed: ["fl-top", "fl-inner", "fl-other"],
			openDatasetId: "ds-c",
			revealOpen: true,
		})
		expect(scrolledRows()).toEqual([datasetRow(tree, "ds-c")])
		expect([...store!.get(libraryCollapsedFoldersAtom)]).toEqual(["fl-other"])
		expect(datasetRow(tree, "ds-a")).toBeNull()
	})

	it("opens the version list when a version is the one marked", () => {
		const tree = mount({
			datasets: [history()],
			folders: [],
			collapsed: ["ds-h"],
			openDatasetId: "ds-h",
			openVersionId: "h1",
			revealOpen: true,
		})
		expect(scrolledRows()).toEqual([versionRow(tree, "h1")])
	})

	it("keeps a closed version list closed when the data set's own row is marked", () => {
		const tree = mount({
			datasets: [history()],
			folders: [],
			collapsed: ["ds-h"],
			openDatasetId: "ds-h",
			revealOpen: true,
		})
		expect(scrolledRows()).toEqual([datasetRow(tree, "ds-h")])
		expect(store!.get(libraryCollapsedFoldersAtom).has("ds-h")).toBe(true)
	})

	it("opens the data set a copy sits under", () => {
		const copy: Dataset = {
			...ds("ds-copy", "alpha (edited)"),
			derivedFrom: { datasetId: "ds-a", versionId: "ds-a-v1" },
		}
		const tree = mount({
			datasets: [ds("ds-a", "alpha"), copy],
			folders: [],
			collapsed: ["ds-a"],
			openDatasetId: "ds-copy",
			revealOpen: true,
		})
		expect(scrolledRows()).toEqual([datasetRow(tree, "ds-copy")])
	})

	// Server mode: the index and the folders land after the first paint.
	it("waits for the row, then follows it into its folder when the folders land", () => {
		const tree = mount({
			datasets: [],
			folders: [],
			collapsed: ["fl-late"],
			openDatasetId: "ds-c",
			revealOpen: true,
		})
		expect(scrolled).not.toHaveBeenCalled()
		act(() => {
			store!.set(loadedDatasetsAtom, { "ds-c": ds("ds-c", "gamma") })
		})
		expect(scrolled).toHaveBeenCalledTimes(1)
		act(() => {
			store!.set(dataFoldersAtom, [folder("fl-late", "Late", ["ds-c"])])
		})
		expect(scrolled).toHaveBeenCalledTimes(2)
		expect(scrolledRows()[1]).toBe(datasetRow(tree, "ds-c"))
		expect(store!.get(libraryCollapsedFoldersAtom).has("fl-late")).toBe(false)
	})
})
