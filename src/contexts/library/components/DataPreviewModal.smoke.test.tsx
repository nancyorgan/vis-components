import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../../chartBuilder/lib/channelConfig"
import { datasetContentHash } from "../../chartBuilder/lib/datasetDedupe"
import { DEFAULT_LABELS_CONFIG } from "../../chartBuilder/lib/labelsConfig"
import { clearStockFolders, setStockFolders } from "../../chartBuilder/lib/stockFolders"
import {
	emptyEncodings,
	type Dataset,
	type DatasetVersion,
	type Visual,
} from "../../chartBuilder/lib/types"
import {
	currentDatasetIdAtom,
	currentVisualIdAtom,
	dataFoldersAtom,
	datasetIndexAtom,
	foldersAtom,
	loadedDatasetsAtom,
	visualsAtom,
} from "../../chartBuilder/store/atoms"
import { DataPreviewModal } from "./DataPreviewModal"

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children }: React.PropsWithChildren) => <>{children}</>,
}))
// The grid is the Edit-data dialog's body; these tests are about its title
// and the version picker.
vi.mock("../../chartBuilder/components/drawer/EditDataModal", () => ({
	EditDataBody: () => <div role="grid" />,
}))

/** The Data tab's preview: its header (name, facts, Download CSV, New
 *  visualization, More, close), the More menu and its disabled reasons; the
 *  data set's name renames it (the editor's own control and rules) from the
 *  header or More → Rename…, except a stock data set's; the version picker
 *  names a version copied from another data set. */

const STOCK_FOLDER = "fl-stock-test"

const version = (id: string, over: Partial<DatasetVersion> = {}): DatasetVersion => ({
	id,
	filename: `${id}.csv`,
	rows: [{ city: id, sales: "1" }],
	createdAt: Number(id.replace(/\D/g, "")) || 1,
	...over,
})

const FIELDS = [
	{ name: "city", inferredType: "categorical" as const },
	{ name: "sales", inferredType: "quantitative" as const },
]

const sales = (versions: DatasetVersion[] = [version("v1")]): Dataset =>
	buildDataset({ id: "ds", name: "sales", fields: FIELDS, versions })

const budget = (): Dataset =>
	buildDataset({
		id: "ds-budget",
		name: "budget",
		fields: FIELDS,
		versions: [version("b1")],
	})

const visual = (id: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name: id,
	folderId: null,
	datasetId: "ds",
	createdAtVersionId: null,
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: DEFAULT_LABELS_CONFIG,
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
	...over,
})

let store: TestStore | null = null
const onClose = vi.fn()

const mount = ({
	datasets = [sales()],
	visuals = [],
	versionId = null,
	setup,
}: {
	datasets?: Dataset[]
	visuals?: Visual[]
	versionId?: string | null
	setup?: (s: TestStore) => void
} = {}) => {
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(visualsAtom, visuals)
				s.set(loadedDatasetsAtom, Object.fromEntries(datasets.map((d) => [d.id, d])))
				setup?.(s)
			}}
		>
			<DataPreviewModal
				datasetId="ds"
				versionId={versionId}
				onClose={onClose}
				onOpenDataset={() => {}}
			/>
		</TestProvider>
	)
	return screen.getByRole("dialog")
}

const renameButton = (dialog: HTMLElement) =>
	within(dialog).getByRole("button", { name: /rename data set/i })

beforeEach(() => {
	installInMemoryLocalStorage()
	store = null
	onClose.mockClear()
})
afterEach(() => {
	cleanup()
	clearStockFolders()
})

describe("renaming a data set from the Data tab's preview", () => {
	it("renames from the title on Enter, through the body and the index", async () => {
		const dialog = mount()
		expect(renameButton(dialog).textContent).toBe("sales")
		fireEvent.click(renameButton(dialog))
		const input = within(dialog).getByLabelText("New data set name") as HTMLInputElement
		expect(input.value).toBe("sales")
		fireEvent.change(input, { target: { value: "  Sales by city  " } })
		fireEvent.keyDown(input, { key: "Enter" })
		await waitFor(() =>
			expect(store!.get(loadedDatasetsAtom).ds!.name).toBe("Sales by city")
		)
		const renamed = store!.get(loadedDatasetsAtom).ds!
		// The hash covers the name, so it follows.
		expect(renamed.contentHash).toBe(datasetContentHash(renamed))
		expect(store!.get(datasetIndexAtom).ds!.name).toBe("Sales by city")
		await waitFor(() =>
			expect(within(dialog).queryByLabelText("New data set name")).toBeNull()
		)
		expect(renameButton(dialog).textContent).toBe("Sales by city")
	})

	it("Escape cancels the rename and leaves the dialog open; an emptied box cancels", () => {
		const dialog = mount()
		fireEvent.click(renameButton(dialog))
		let input = within(dialog).getByLabelText("New data set name")
		fireEvent.change(input, { target: { value: "Something else" } })
		fireEvent.keyDown(input, { key: "Escape" })
		expect(within(dialog).queryByLabelText("New data set name")).toBeNull()
		expect(onClose).not.toHaveBeenCalled()
		expect(screen.getByRole("dialog")).toBe(dialog)
		expect(store!.get(loadedDatasetsAtom).ds!.name).toBe("sales")

		fireEvent.click(renameButton(dialog))
		input = within(dialog).getByLabelText("New data set name")
		fireEvent.change(input, { target: { value: "  " } })
		fireEvent.keyDown(input, { key: "Enter" })
		expect(within(dialog).queryByLabelText("New data set name")).toBeNull()
		expect(store!.get(loadedDatasetsAtom).ds!.name).toBe("sales")
	})

	it("a name another data set carries only warns", async () => {
		const dialog = mount({ datasets: [sales(), budget()] })
		fireEvent.click(renameButton(dialog))
		const input = within(dialog).getByLabelText("New data set name")
		fireEvent.change(input, { target: { value: "Budget" } })
		expect(dialog.textContent).toContain("A data set named “Budget” already exists.")
		fireEvent.keyDown(input, { key: "Enter" })
		await waitFor(() => expect(store!.get(loadedDatasetsAtom).ds!.name).toBe("Budget"))
		expect(store!.get(loadedDatasetsAtom)["ds-budget"]!.name).toBe("budget")
	})

	it("a stock data set keeps its name: no rename", () => {
		const shelf = { id: STOCK_FOLDER, name: "Examples", parentId: null, createdAt: 0 }
		setStockFolders([shelf])
		// The data set is stock because a stock example draws from it.
		const dialog = mount({
			visuals: [visual("Example", { folderId: STOCK_FOLDER })],
			setup: (s) => {
				s.set(foldersAtom, [shelf])
				s.set(dataFoldersAtom, [
					{ id: "fl-mine", name: "Mine", parentId: null, createdAt: 1, kind: "data", datasetIds: [] },
				])
			},
		})
		expect(within(dialog).queryByRole("button", { name: /rename data set/i })).toBeNull()
		expect(within(dialog).getByText("sales")).toBeTruthy()
		// Nor in the menu.
		fireEvent.click(within(dialog).getByRole("button", { name: "More" }))
		expect(within(dialog).queryByRole("menuitem", { name: "Rename…" })).toBeNull()
		// As for the folder picker: a stock data set stays where it is.
		expect(within(dialog).queryByRole("combobox", { name: "Folder" })).toBeNull()
	})

	it("More → Rename… opens the same box", async () => {
		const dialog = mount()
		fireEvent.click(within(dialog).getByRole("button", { name: "More" }))
		fireEvent.click(within(dialog).getByRole("menuitem", { name: "Rename…" }))
		expect(within(dialog).queryByRole("menu")).toBeNull()
		const input = within(dialog).getByLabelText("New data set name") as HTMLInputElement
		expect(input.value).toBe("sales")
		fireEvent.change(input, { target: { value: "Sales by city" } })
		fireEvent.keyDown(input, { key: "Enter" })
		await waitFor(() =>
			expect(store!.get(loadedDatasetsAtom).ds!.name).toBe("Sales by city")
		)
	})
})

describe("the preview's header and More menu", () => {
	const menu = (dialog: HTMLElement) => {
		fireEvent.click(within(dialog).getByRole("button", { name: "More" }))
		return within(dialog).getByRole("menu")
	}
	const reasonOf = (item: HTMLElement) =>
		document.getElementById(item.getAttribute("aria-describedby") ?? "")?.textContent ??
		null

	it("names the data set and its size, with the actions beside them", () => {
		const dialog = mount()
		// The dialog is named for the data set (no title bar of its own).
		expect(screen.getByRole("dialog", { name: "sales" })).toBe(dialog)
		expect(dialog.textContent).toContain("1 rows × 2 columns")
		expect(within(dialog).getByRole("button", { name: "Download CSV" })).toBeTruthy()
		expect(within(dialog).getByRole("button", { name: "New visualization" })).toBeTruthy()
		const more = within(dialog).getByRole("button", { name: "More" })
		expect(more.getAttribute("aria-haspopup")).toBe("menu")
		expect(more.getAttribute("aria-expanded")).toBe("false")
		// The quiet ones aren't filled buttons; New visualization is.
		expect(more.className).not.toContain("bg-brand-text-aa")
		expect(
			within(dialog).getByRole("button", { name: "Download CSV" }).className
		).not.toContain("bg-brand-text-aa")
		expect(
			within(dialog).getByRole("button", { name: "New visualization" }).className
		).toContain("bg-brand-text-aa")
		// No help sentence above the grid.
		expect(dialog.textContent).not.toContain("Sort a column")
	})

	it("closes from the header's ×", () => {
		const dialog = mount()
		fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" })[0]!)
		expect(onClose).toHaveBeenCalled()
	})

	it("lists Rename… apart from the destructive items, which read in the danger color", () => {
		const dialog = mount({ datasets: [sales([version("v1"), version("v2")])] })
		const items = within(menu(dialog)).getAllByRole("menuitem")
		expect(items.map((i) => i.firstElementChild!.textContent)).toEqual([
			"Rename…",
			"Delete this version…",
			"Delete all but the latest…",
			"Move data set to trash",
		])
		// A hairline between the groups.
		expect(items[1]!.className).toContain("border-t")
		expect(items[2]!.className).not.toContain("border-t")
		expect(items[1]!.firstElementChild!.className).toContain("text-red-700")
		expect(items[0]!.firstElementChild!.className).not.toContain("text-red-700")
		// No filled red button anywhere until a delete is confirmed.
		expect(dialog.querySelector(".bg-error-text-aa")).toBeNull()
		// Escape closes the menu, not the dialog.
		fireEvent.keyDown(within(dialog).getByRole("menu"), { key: "Escape" })
		expect(within(dialog).queryByRole("menu")).toBeNull()
		expect(onClose).not.toHaveBeenCalled()
	})

	it("a data set a visualization uses stays out of the trash, and says why", () => {
		const dialog = mount({ visuals: [visual("Chart")] })
		const item = within(menu(dialog)).getByRole("menuitem", {
			name: "Move data set to trash",
		})
		expect(item.getAttribute("aria-disabled")).toBe("true")
		expect(reasonOf(item)).toBe("A visualization uses this data set.")
		fireEvent.click(item)
		expect(onClose).not.toHaveBeenCalled()
		expect(store!.get(dataFoldersAtom)).toEqual([])
	})

	it("one only the Trash's visualizations use says so too", () => {
		const dialog = mount({
			visuals: [visual("Old", { deletedAt: 5 }), visual("Older", { deletedAt: 6 })],
		})
		expect(
			reasonOf(within(menu(dialog)).getByRole("menuitem", { name: "Move data set to trash" }))
		).toBe("2 visualizations in the Trash use this data set.")
	})

	it("one the editor has bound stays out too", () => {
		const dialog = mount({ setup: (s) => s.set(currentDatasetIdAtom, "ds") })
		const item = within(menu(dialog)).getByRole("menuitem", {
			name: "Move data set to trash",
		})
		expect(item.getAttribute("aria-disabled")).toBe("true")
		expect(reasonOf(item)).toBe("The editor is using this data set.")
	})

	it("the draft of a deleted visual, left in the editor, holds nothing", () => {
		// The draft atoms outlive the editor: they still name a visual that
		// was deleted for good. It is no unsaved visualization and no user.
		const dialog = mount({
			setup: (s) => {
				s.set(currentVisualIdAtom, "vs-purged")
				s.set(currentDatasetIdAtom, "ds")
			},
		})
		expect(dialog.textContent).not.toContain("unsaved visualization")
		const item = within(menu(dialog)).getByRole("menuitem", {
			name: "Move data set to trash",
		})
		expect(item.getAttribute("aria-disabled")).toBeNull()
		fireEvent.click(item)
		expect(store!.get(dataFoldersAtom).some((f) => f.datasetIds?.includes("ds"))).toBe(true)
	})

	it("a saved visual's draft left in the editor is that visualization, not the editor", () => {
		const dialog = mount({
			visuals: [visual("Chart", { deletedAt: 5 })],
			setup: (s) => {
				s.set(currentVisualIdAtom, "Chart")
				s.set(currentDatasetIdAtom, "ds")
			},
		})
		expect(
			reasonOf(within(menu(dialog)).getByRole("menuitem", { name: "Move data set to trash" }))
		).toBe("A visualization in the Trash uses this data set.")
	})

	it("a free data set goes to the trash from the menu", () => {
		const dialog = mount()
		const item = within(menu(dialog)).getByRole("menuitem", {
			name: "Move data set to trash",
		})
		expect(item.getAttribute("aria-disabled")).toBeNull()
		fireEvent.click(item)
		expect(onClose).toHaveBeenCalled()
		expect(store!.get(dataFoldersAtom).some((f) => f.datasetIds?.includes("ds"))).toBe(true)
	})

	it("labels the version and folder pickers", () => {
		const dialog = mount({
			datasets: [sales([version("v1"), version("v2")])],
			setup: (s) =>
				s.set(dataFoldersAtom, [
					{ id: "fl-mine", name: "Mine", parentId: null, createdAt: 1, kind: "data", datasetIds: [] },
				]),
		})
		const versionPicker = within(dialog).getByLabelText("Version")
		expect(versionPicker.tagName).toBe("SELECT")
		expect(within(dialog).getByText("Version").tagName).toBe("LABEL")
		const folderPicker = within(dialog).getByLabelText("Folder") as HTMLSelectElement
		expect(folderPicker.value).toBe("")
		expect(within(dialog).getByText("Folder").tagName).toBe("LABEL")
	})

	it("a single-version data set has no version picker", () => {
		const dialog = mount()
		expect(within(dialog).queryByLabelText("Version")).toBeNull()
	})
})

describe("the preview's version picker", () => {
	it("names a version copied from another data set", () => {
		const dialog = mount({
			datasets: [
				sales([
					version("v1"),
					version("v2", {
						filename: "b1.csv",
						scoped: true,
						importedFrom: { datasetId: "ds-budget", versionId: "b1" },
					}),
				]),
				budget(),
			],
		})
		const picker = within(dialog).getByLabelText("Version") as HTMLSelectElement
		expect([...picker.options].map((o) => o.textContent)).toEqual([
			"v2 · from “budget” · latest",
			"v1 · v1.csv",
		])
	})
})
