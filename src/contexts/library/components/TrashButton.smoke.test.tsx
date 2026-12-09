import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { EMPTY_CHANNEL_CONFIGS } from "../../chartBuilder/lib/channelConfig"
import { SYSTEM_LIGHT_THEME } from "../../chartBuilder/lib/systemThemes"
import { labelsFromTheme } from "../../chartBuilder/lib/themeConfig"
import { emptyEncodings, type Visual } from "../../chartBuilder/lib/types"
import {
	currentDatasetIdAtom,
	currentVisualIdAtom,
	dataFoldersAtom,
	datasetIndexAtom,
	embedInstancesAtom,
	loadedDatasetsAtom,
	visualsAtom,
} from "../../chartBuilder/store/atoms"
import { saveVisuals } from "../../chartBuilder/lib/storage"
import { localStorageAdapter } from "../../chartBuilder/lib/storage/adapter"
import { setStorageAdapter } from "../../chartBuilder/lib/storage/registry"
import { trashedDatasetIds } from "../lib/dataTrash"
import {
	TrashButton,
	deletedNoteText,
	linksLeftPublicText,
	movedNoteText,
} from "./TrashButton"

beforeEach(() => {
	installInMemoryLocalStorage()
})
afterEach(() => {
	cleanup()
	vi.unstubAllGlobals()
})

const visual = (id: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name: id,
	folderId: null,
	datasetId: null,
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

const FIELDS = [{ name: "city", inferredType: "categorical" as const }]
const dataset = (id: string, rowCount = 2) =>
	buildDataset({
		id,
		name: `Data ${id}`,
		fields: FIELDS,
		rows: Array.from({ length: rowCount }, (_, i) => ({ city: `c${i}` })),
	})

const mount = (
	visuals: Visual[],
	{
		datasetIds = [],
		editorDatasetId = null,
		editorVisualId = null,
	}: {
		datasetIds?: string[]
		/** The editor's draft left behind: its data set and the saved visual
		 *  it belongs to (null = an unsaved draft). */
		editorDatasetId?: string | null
		editorVisualId?: string | null
	} = {}
) => {
	const captured: { store?: TestStore } = {}
	render(
		<TestProvider
			initializeState={(s) => {
				captured.store = s
				s.set(visualsAtom, visuals)
				s.set(
					loadedDatasetsAtom,
					Object.fromEntries(datasetIds.map((id) => [id, dataset(id)]))
				)
				s.set(currentDatasetIdAtom, editorDatasetId)
				s.set(currentVisualIdAtom, editorVisualId)
			}}
		>
			<TrashButton />
		</TestProvider>
	)
	return captured.store!
}

describe("TrashButton", () => {
	it("shows no badge and an empty panel when nothing is trashed", () => {
		mount([visual("live")])
		const button = screen.getByRole("button", { name: /open trash/i })
		expect(button.textContent).toBe("")
		fireEvent.click(button)
		expect(screen.getByText(/nothing in the trash/i)).toBeTruthy()
		expect(screen.queryByText("live")).toBeNull()
	})

	it("counts trashed visuals and lists only them", () => {
		mount([visual("live"), visual("gone", { deletedAt: 5 })])
		const button = screen.getByRole("button", { name: /open trash, 1 item/i })
		expect(button.textContent).toBe("1")
		fireEvent.click(button)
		expect(screen.getByText("gone")).toBeTruthy()
		expect(screen.queryByText("live")).toBeNull()
	})

	it("Restore brings the visual back to the library", () => {
		const store = mount([visual("gone", { deletedAt: 5 })])
		fireEvent.click(screen.getByRole("button", { name: /open trash/i }))
		fireEvent.click(screen.getByRole("button", { name: "Restore" }))
		const [restored] = store.get(visualsAtom)
		expect(restored.id).toBe("gone")
		expect(restored.deletedAt).toBeUndefined()
		expect(screen.getByText(/nothing in the trash/i)).toBeTruthy()
	})

	it("Delete forever removes the row outright", () => {
		const store = mount([visual("gone", { deletedAt: 5 }), visual("live")])
		fireEvent.click(screen.getByRole("button", { name: /open trash/i }))
		fireEvent.click(screen.getByRole("button", { name: "Delete forever" }))
		expect(store.get(visualsAtom).map((v) => v.id)).toEqual(["live"])
	})

	it("Empty trash asks once, then purges everything trashed", () => {
		const store = mount([
			visual("a", { deletedAt: 5 }),
			visual("b", { deletedAt: 6 }),
			visual("live"),
		])
		fireEvent.click(screen.getByRole("button", { name: /open trash/i }))
		fireEvent.click(screen.getByRole("button", { name: /empty trash/i }))
		// Nothing purged yet — the inline confirm is showing.
		expect(store.get(visualsAtom)).toHaveLength(3)
		fireEvent.click(screen.getByRole("button", { name: /yes, empty the trash/i }))
		expect(store.get(visualsAtom).map((v) => v.id)).toEqual(["live"])
	})
})

/** Empty trash names the data sets only the trashed visualizations use and
 *  offers — unchecked — to move them to the Data trash too. */
describe("TrashButton: data sets left unused by Empty trash", () => {
	const openConfirm = () => {
		fireEvent.click(screen.getByRole("button", { name: /open trash/i }))
		fireEvent.click(screen.getByRole("button", { name: /empty trash/i }))
	}
	const confirm = () =>
		fireEvent.click(screen.getByRole("button", { name: /yes, empty the trash/i }))

	it("shows no section when every data set is still used elsewhere", () => {
		mount(
			[
				visual("gone", { deletedAt: 5, datasetId: "ds-1" }),
				visual("live", { datasetId: "ds-1" }),
				visual("draft-data", { deletedAt: 6, datasetId: "ds-2" }),
			],
			{ datasetIds: ["ds-1", "ds-2"], editorDatasetId: "ds-2" }
		)
		openConfirm()
		expect(screen.getByText(/their data sets stay in the library/i)).toBeTruthy()
		expect(screen.queryByTestId("trash-freed-datasets")).toBeNull()
		expect(screen.queryByRole("checkbox")).toBeNull()
	})

	it("offers the data set of a visual trashed straight after editing it, and starts the editor over", async () => {
		// The editor's draft still belongs to the trashed visual: it adds no
		// use of its own, and the purge leaves no draft of a deleted visual.
		const store = mount([visual("a", { deletedAt: 5, datasetId: "ds-1" })], {
			datasetIds: ["ds-1"],
			editorDatasetId: "ds-1",
			editorVisualId: "a",
		})
		openConfirm()
		expect(
			screen.getByText("1 data set is used only by the visualization being deleted:")
		).toBeTruthy()
		expect(
			(screen.getByRole("checkbox", {
				name: "Also move this data set to the Data trash",
			}) as HTMLInputElement).checked
		).toBe(false)
		fireEvent.click(screen.getByRole("checkbox"))
		confirm()
		expect(store.get(visualsAtom)).toEqual([])
		expect(store.get(currentVisualIdAtom)).toBeNull()
		expect(store.get(currentDatasetIdAtom)).toBeNull()
		await waitFor(() =>
			expect(trashedDatasetIds(store.get(dataFoldersAtom))).toEqual(["ds-1"])
		)
	})

	it("names a data set only the trash uses, unchecked by default", () => {
		mount(
			[
				visual("a", { deletedAt: 5, datasetId: "ds-1" }),
				visual("b", { deletedAt: 6, datasetId: "ds-1" }),
			],
			{ datasetIds: ["ds-1"] }
		)
		openConfirm()
		expect(
			screen.getByText("1 data set is used only by the visualizations being deleted:")
		).toBeTruthy()
		expect(screen.getByText("Data ds-1")).toBeTruthy()
		expect(screen.getByText("· 2 rows × 1 columns · 11 B")).toBeTruthy()
		const box = screen.getByRole("checkbox", {
			name: "Also move this data set to the Data trash",
		}) as HTMLInputElement
		expect(box.checked).toBe(false)
		expect(
			screen.getByText("Data sets in the Data trash can be restored from the Data tab.")
		).toBeTruthy()
	})

	it("an unchecked confirm deletes the visuals and leaves the data set", async () => {
		const store = mount([visual("a", { deletedAt: 5, datasetId: "ds-1" })], {
			datasetIds: ["ds-1"],
		})
		openConfirm()
		expect(screen.getByText(/used only by the visualization being deleted/)).toBeTruthy()
		confirm()
		expect(store.get(visualsAtom)).toEqual([])
		// Past the purge's save, when a checked box would have moved it.
		await new Promise((resolve) => setTimeout(resolve, 20))
		expect(trashedDatasetIds(store.get(dataFoldersAtom))).toEqual([])
		expect(Object.keys(store.get(datasetIndexAtom))).toEqual(["ds-1"])
	})

	it("a checked confirm moves exactly the chosen data sets to the Data trash", async () => {
		const store = mount(
			[
				visual("a", { deletedAt: 5, datasetId: "ds-1" }),
				visual("b", { deletedAt: 6, datasetId: "ds-2" }),
				visual("c", { deletedAt: 7, datasetId: "ds-3" }),
				visual("live", { datasetId: "ds-3" }),
			],
			{ datasetIds: ["ds-1", "ds-2", "ds-3"] }
		)
		openConfirm()
		expect(
			screen.getByText(
				/2 data sets are used only by the visualizations being deleted\. Also move to the Data trash:/
			)
		).toBeTruthy()
		const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[]
		expect(boxes).toHaveLength(2)
		expect(boxes.every((b) => !b.checked)).toBe(true)
		// The data set the live visual draws from is never offered.
		expect(screen.queryByRole("checkbox", { name: /Data ds-3/ })).toBeNull()
		fireEvent.click(screen.getByRole("checkbox", { name: /Data ds-2/ }))
		confirm()
		expect(store.get(visualsAtom).map((v) => v.id)).toEqual(["live"])
		await waitFor(() =>
			expect(trashedDatasetIds(store.get(dataFoldersAtom))).toEqual(["ds-2"])
		)
		// Trashed, not deleted: the data sets all still exist.
		expect(Object.keys(store.get(datasetIndexAtom)).sort()).toEqual([
			"ds-1",
			"ds-2",
			"ds-3",
		])
	})

	it("Cancel forgets the choice", () => {
		mount([visual("a", { deletedAt: 5, datasetId: "ds-1" })], {
			datasetIds: ["ds-1"],
		})
		openConfirm()
		fireEvent.click(screen.getByRole("checkbox"))
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
		fireEvent.click(screen.getByRole("button", { name: /empty trash/i }))
		expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false)
	})
})

/** One row's Delete forever asks nothing; afterwards a status line names
 *  any data set it left unused and offers — only offers — to move it to
 *  the Data trash. */
describe("TrashButton: Delete forever on one row", () => {
	const open = () =>
		fireEvent.click(screen.getByRole("button", { name: /open trash/i }))
	const deleteRow = (name: string) => {
		const row = screen.getByText(name, { selector: "div" }).closest("li")!
		fireEvent.click(within(row).getByRole("button", { name: "Delete forever" }))
	}
	const status = () => screen.getByTestId("trash-deleted-note")

	it("deletes at once, and names the visual when its data set is still used", () => {
		const store = mount(
			[
				visual("gone", { deletedAt: 5, datasetId: "ds-1" }),
				visual("live", { datasetId: "ds-1" }),
			],
			{ datasetIds: ["ds-1"] }
		)
		open()
		deleteRow("gone")
		expect(store.get(visualsAtom).map((v) => v.id)).toEqual(["live"])
		expect(status().getAttribute("role")).toBe("status")
		expect(status().textContent).toBe("Deleted “gone”.")
		expect(screen.queryByRole("button", { name: /Data trash/ })).toBeNull()
	})

	it("names the data set it left unused, and moves nothing until asked", async () => {
		const store = mount([visual("a", { deletedAt: 5, datasetId: "ds-1" })], {
			datasetIds: ["ds-1"],
		})
		open()
		deleteRow("a")
		expect(store.get(visualsAtom)).toEqual([])
		expect(status().textContent).toBe(
			"Deleted “a”. “Data ds-1” is no longer used by any visualization.Move it to the Data trash"
		)
		expect(
			within(status()).getByText(
				"Deleted “a”. “Data ds-1” is no longer used by any visualization."
			)
		).toBeTruthy()
		// Past the purge's save: still nothing moved.
		await new Promise((resolve) => setTimeout(resolve, 20))
		expect(trashedDatasetIds(store.get(dataFoldersAtom))).toEqual([])
		fireEvent.click(
			within(status()).getByRole("button", { name: "Move it to the Data trash" })
		)
		await waitFor(() =>
			expect(trashedDatasetIds(store.get(dataFoldersAtom))).toEqual(["ds-1"])
		)
		expect(status().textContent).toBe(
			"Moved to the Data trash. It can be restored from the Data tab."
		)
		expect(within(status()).queryByRole("button")).toBeNull()
		// Trashed, not deleted.
		expect(Object.keys(store.get(datasetIndexAtom))).toEqual(["ds-1"])
	})

	it("moves nothing a visualization has started using since", async () => {
		const store = mount([visual("a", { deletedAt: 5, datasetId: "ds-1" })], {
			datasetIds: ["ds-1"],
		})
		open()
		deleteRow("a")
		// An unsaved draft in the editor picks the data set up meanwhile.
		act(() => {
			store.set(currentVisualIdAtom, null)
			store.set(currentDatasetIdAtom, "ds-1")
		})
		fireEvent.click(screen.getByRole("button", { name: "Move it to the Data trash" }))
		await waitFor(() =>
			expect(status().textContent).toBe(
				"Nothing was moved: “Data ds-1” is in use now."
			)
		)
		expect(trashedDatasetIds(store.get(dataFoldersAtom))).toEqual([])
	})

	it("another delete replaces the line, and closing the panel clears it", () => {
		mount(
			[
				visual("a", { deletedAt: 5, datasetId: "ds-1" }),
				visual("b", { deletedAt: 6 }),
				visual("c", { deletedAt: 7 }),
			],
			{ datasetIds: ["ds-1"] }
		)
		open()
		deleteRow("a")
		expect(status().textContent).toContain("Deleted “a”.")
		deleteRow("b")
		expect(status().textContent).toBe("Deleted “b”.")
		fireEvent.keyDown(window, { key: "Escape" })
		open()
		expect(screen.queryByTestId("trash-deleted-note")).toBeNull()
		expect(screen.getByText("c")).toBeTruthy()
	})

	it("says it for several data sets too", () => {
		expect(deletedNoteText("Q3", ["A", "B"])).toBe(
			"Deleted “Q3”. 2 data sets are no longer used by any visualization: “A”, “B”."
		)
		expect(deletedNoteText("Q3", [])).toBe("Deleted “Q3”.")
		expect(movedNoteText(["A", "B"], [])).toBe(
			"Moved to the Data trash. They can be restored from the Data tab."
		)
		expect(movedNoteText(["A"], ["B"])).toBe(
			"Moved “A” to the Data trash (“B” is in use now). It can be restored from the Data tab."
		)
	})
})

describe("TrashButton: a public link that could not be removed", () => {
	const record = (visualId: string, id = "ei-1", publishId = "pub-1") => ({
		id,
		visualId,
		versionId: null,
		createdAt: 1,
		lastExportedAt: 1,
		publishId,
		publishedAt: 2,
		publishedParts: ["full" as const],
		publishedUrls: { full: `https://pub.example/embeds/${publishId}/index.html` },
		publishedVersionId: null,
	})
	const published = (store: TestStore, visualId: string) => {
		void store.set(embedInstancesAtom, { "ei-1": record(visualId) })
	}
	const serverAnswers = (status: () => number) => {
		const mock = vi.fn(async () => new Response(null, { status: status() }))
		vi.stubGlobal("fetch", mock)
		return mock
	}

	it("words the warning for one link and for several", () => {
		expect(linksLeftPublicText(1)).toBe(
			"The published page of a deleted visualization is still online. Remove its link to take it down."
		)
		expect(linksLeftPublicText(3)).toBe(
			"3 published pages of deleted visualizations are still online. Remove their links to take them down."
		)
	})

	it("Empty trash reopens the panel with the warning; Remove link clears it once the link comes down", async () => {
		let status = 500
		serverAnswers(() => status)
		const store = mount([visual("Sales", { deletedAt: 5 })])
		act(() => published(store, "Sales"))
		fireEvent.click(screen.getByRole("button", { name: /open trash/i }))
		fireEvent.click(screen.getByRole("button", { name: "Empty trash…" }))
		fireEvent.click(screen.getByRole("button", { name: "Yes, empty the trash" }))
		const notice = await screen.findByTestId("trash-links-left-public")
		expect(notice.className).toContain("vc-notice-warning")
		expect(notice.textContent).toContain("The published page of a deleted visualization is still online.")
		expect(notice.textContent).toContain("“Sales”")
		expect(store.get(visualsAtom)).toEqual([])
		expect(store.get(embedInstancesAtom)["ei-1"]?.publishId).toBe("pub-1")

		// Still failing: it stays, and says so.
		fireEvent.click(within(notice).getByRole("button", { name: "Remove link" }))
		await within(notice).findByText("It could not be removed. Try again.")
		expect(store.get(embedInstancesAtom)["ei-1"]).toBeDefined()

		status = 204
		fireEvent.click(within(notice).getByRole("button", { name: "Remove link" }))
		await waitFor(() =>
			expect(screen.queryByTestId("trash-links-left-public")).toBeNull()
		)
		expect(store.get(embedInstancesAtom)).toEqual({})
	})

	it("lists a link an earlier purge left online from its stored record, after a reload", async () => {
		const fetchMock = serverAnswers(() => 204)
		// What a reload finds: the record is stored, its visual is not.
		const store = mount([visual("Kept")])
		act(() => {
			void store.set(embedInstancesAtom, { "ei-1": record("vs-purged") })
		})
		fireEvent.click(screen.getByRole("button", { name: /open trash/i }))
		const notice = await screen.findByTestId("trash-links-left-public")
		expect(notice.textContent).toContain("https://pub.example/embeds/pub-1/index.html")
		fireEvent.click(within(notice).getByRole("button", { name: "Remove link" }))
		await waitFor(() => expect(store.get(embedInstancesAtom)).toEqual({}))
		expect(fetchMock).toHaveBeenCalled()
		expect(screen.queryByTestId("trash-links-left-public")).toBeNull()
	})

	it("never offers a link whose visual the store holds, though this tab does not", async () => {
		const fetchMock = serverAnswers(() => 204)
		const store = mount([visual("Kept")])
		// Another tab created "Theirs" and published it; this tab's list of
		// visuals is older than that.
		saveVisuals([visual("Kept"), visual("Theirs")])
		act(() => {
			void store.set(embedInstancesAtom, { "ei-1": record("Theirs") })
		})
		fireEvent.click(screen.getByRole("button", { name: /open trash/i }))
		// Give the check against the store time to answer.
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 20))
		})
		expect(screen.queryByTestId("trash-links-left-public")).toBeNull()
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("offers nothing until the visuals have come from the store", async () => {
		serverAnswers(() => 204)
		const records = { "ei-1": record("vs-purged") }
		setStorageAdapter({
			...localStorageAdapter,
			capabilities: { remoteLoad: true },
			// The server's list never arrives.
			loadVisuals: () => new Promise(() => undefined),
			loadEmbedInstances: async () => records,
			snapshot: { ...localStorageAdapter.snapshot, visuals: async () => [] },
		})
		try {
			mount([])
			fireEvent.click(screen.getByRole("button", { name: /open trash/i }))
			await act(async () => {
				await new Promise((resolve) => setTimeout(resolve, 20))
			})
			expect(screen.queryByTestId("trash-links-left-public")).toBeNull()
		} finally {
			setStorageAdapter(localStorageAdapter)
		}
	})

	it("shows no warning when the link comes down", async () => {
		serverAnswers(() => 204)
		const store = mount([visual("Sales", { deletedAt: 5 })])
		act(() => published(store, "Sales"))
		fireEvent.click(screen.getByRole("button", { name: /open trash/i }))
		fireEvent.click(screen.getByRole("button", { name: "Delete forever" }))
		await waitFor(() => expect(store.get(embedInstancesAtom)).toEqual({}))
		expect(screen.queryByTestId("trash-links-left-public")).toBeNull()
	})
})
