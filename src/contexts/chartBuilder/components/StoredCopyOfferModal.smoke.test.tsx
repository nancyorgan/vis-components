import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { trashDatasets, trashedDatasetIds } from "../../library/lib/dataTrash"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { SYSTEM_LIGHT_THEME } from "../lib/systemThemes"
import { labelsFromTheme } from "../lib/themeConfig"
import { emptyEncodings, type Dataset, type Visual } from "../lib/types"
import {
	currentDatasetIdAtom,
	currentDrawnVersionIdAtom,
	currentVisualIdAtom,
	dataFoldersAtom,
	drawerOpenAtom,
	loadedDatasetsAtom,
	pendingUploadAtom,
	visualsAtom,
} from "../store/atoms"
import { storedCopyOfferAtom } from "../store/storedCopyOffer"

import { DataDrawer } from "./drawer/DataDrawer"
import { DataUpload } from "./sidebar/DataUpload"
import { StoredCopyOfferModal } from "./StoredCopyOfferModal"

const navigate = vi.fn()
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => navigate,
}))

/** An upload whose rows the library already stores — under another name, or
 *  in a data set that has gained versions since — is not stored again
 *  without asking: the offer names the data set, "Use that data set" binds
 *  it at the matching version and stores nothing, "Upload anyway" stores
 *  the copy as before. Any other upload never sees the dialog. */

beforeEach(() => {
	installInMemoryLocalStorage()
	navigate.mockClear()
})
afterEach(cleanup)

const CSV = "region,sales\nNorth,10\nSouth,20\nWest,30"
const ROWS = [
	{ region: "North", sales: "10" },
	{ region: "South", sales: "20" },
	{ region: "West", sales: "30" },
]

/** "survey-2025": the file as imported, then a hand edit on top. */
const stored = (): Dataset => ({
	id: "ds-survey",
	name: "survey-2025",
	fields: [
		{ name: "region", inferredType: "categorical" },
		{ name: "sales", inferredType: "quantitative" },
	],
	versions: [
		{ id: "v-import", filename: "survey.csv", rows: ROWS, createdAt: 1 },
		{
			id: "v-edit",
			filename: "survey.csv",
			rows: [{ region: "North", sales: "11" }, ...ROWS.slice(1)],
			createdAt: 2,
			editedFrom: "v-import",
		},
	],
	latestVersionId: "v-edit",
	createdAt: 1,
})

const mount = (init?: (store: TestStore) => void, datasets: Dataset[] = [stored()]) => {
	let store: TestStore | null = null
	const utils = render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(loadedDatasetsAtom, Object.fromEntries(datasets.map((d) => [d.id, d])))
				s.set(drawerOpenAtom, true)
				init?.(s)
			}}
		>
			<DataUpload />
			<DataDrawer />
			<StoredCopyOfferModal />
		</TestProvider>
	)
	return { ...utils, store: store! }
}

const upload = (container: HTMLElement, csv: string, filename: string) => {
	const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
	const file = new File([csv], filename, { type: "text/csv" })
	Object.defineProperty(input, "files", { value: [file], configurable: true })
	fireEvent.change(input)
}

const offerDialog = () =>
	waitFor(() => screen.getByRole("dialog", { name: "Already in the data library" }))

describe("the offer for an upload the library already stores", () => {
	it("names the data set and the version, and uses it without storing anything", async () => {
		const { container, store } = mount()
		upload(container, CSV, "my copy.csv")
		const dialog = await offerDialog()
		expect(dialog.textContent).toContain(
			"This file is already in the data library as “survey-2025” (v1 · survey.csv)."
		)
		// Nothing was created while the question is open.
		expect(Object.keys(store.get(loadedDatasetsAtom))).toEqual(["ds-survey"])
		expect(store.get(currentDatasetIdAtom)).toBeNull()

		fireEvent.click(within(dialog).getByRole("button", { name: "Use that data set" }))
		await waitFor(() => expect(store.get(storedCopyOfferAtom)).toBeNull())
		expect(store.get(currentDatasetIdAtom)).toBe("ds-survey")
		// The matching version, not the data set's latest.
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v-import")
		expect(Object.keys(store.get(loadedDatasetsAtom))).toEqual(["ds-survey"])
		expect(store.get(loadedDatasetsAtom)["ds-survey"]!.versions).toHaveLength(2)
		expect(screen.queryByRole("dialog")).toBeNull()
	})

	it("asks Don’t upload, Upload anyway, then Use that data set, which has the focus", async () => {
		const { container } = mount()
		upload(container, CSV, "my copy.csv")
		const dialog = await offerDialog()
		// The Data tab's held-back upload asks with the same two first.
		expect(within(dialog).getAllByRole("button").map((b) => b.textContent)).toEqual([
			"Don’t upload",
			"Upload anyway",
			"Use that data set",
		])
		await waitFor(() =>
			expect(document.activeElement).toBe(
				within(dialog).getByRole("button", { name: "Use that data set" })
			)
		)
	})

	it("uploads it anyway as a second data set", async () => {
		const { container, store } = mount()
		upload(container, CSV, "my copy.csv")
		const dialog = await offerDialog()
		fireEvent.click(within(dialog).getByRole("button", { name: "Upload anyway" }))
		await waitFor(() => expect(store.get(storedCopyOfferAtom)).toBeNull())
		const all = store.get(loadedDatasetsAtom)
		expect(Object.keys(all)).toHaveLength(2)
		const made = Object.values(all).find((d) => d.id !== "ds-survey")!
		expect(made.name).toBe("my copy")
		expect(made.versions[0]!.rows).toEqual(ROWS)
		expect(store.get(currentDatasetIdAtom)).toBe(made.id)
	})

	it("does neither when closed", async () => {
		const { container, store } = mount()
		upload(container, CSV, "my copy.csv")
		const dialog = await offerDialog()
		fireEvent.click(within(dialog).getByRole("button", { name: "Don’t upload" }))
		expect(screen.queryByRole("dialog")).toBeNull()
		expect(Object.keys(store.get(loadedDatasetsAtom))).toEqual(["ds-survey"])
		expect(store.get(currentDatasetIdAtom)).toBeNull()
	})

	it("never appears for a file the library doesn't hold", async () => {
		const { container, store } = mount()
		upload(container, CSV.replace("West,30", "West,31"), "my copy.csv")
		await waitFor(() => expect(Object.keys(store.get(loadedDatasetsAtom))).toHaveLength(2))
		expect(store.get(storedCopyOfferAtom)).toBeNull()
		expect(screen.queryByRole("dialog")).toBeNull()
	})

	it("stays out of the way of the same-name whole-data-set reuse, which asks nothing", async () => {
		const only: Dataset = {
			...stored(),
			name: "survey",
			versions: [stored().versions[0]!],
			latestVersionId: "v-import",
		}
		const { container, store } = mount(undefined, [only])
		upload(container, CSV, "survey.csv")
		await waitFor(() => expect(store.get(currentDatasetIdAtom)).toBe("ds-survey"))
		expect(store.get(storedCopyOfferAtom)).toBeNull()
		expect(screen.queryByRole("dialog")).toBeNull()
		expect(Object.keys(store.get(loadedDatasetsAtom))).toEqual(["ds-survey"])
	})

	it("asks about pasted data too", async () => {
		const { store } = mount()
		fireEvent.click(screen.getByText("Paste or type data"))
		fireEvent.change(screen.getByLabelText("Pasted data"), {
			target: { value: CSV },
		})
		fireEvent.change(screen.getByLabelText("Data set name"), {
			target: { value: "Pasted survey" },
		})
		fireEvent.click(screen.getByText("Add data").closest("button")!)
		const dialog = await offerDialog()
		expect(dialog.textContent).toContain(
			"This data is already in the data library as “survey-2025” (v1 · survey.csv)."
		)
		fireEvent.click(within(dialog).getByRole("button", { name: "Use that data set" }))
		await waitFor(() => expect(store.get(currentDatasetIdAtom)).toBe("ds-survey"))
		expect(Object.keys(store.get(loadedDatasetsAtom))).toEqual(["ds-survey"])
	})

	it("restores a data set from the trash when that is the one used", async () => {
		const { container, store } = mount((s) => {
			void s.set(dataFoldersAtom, trashDatasets([], ["ds-survey"]))
		})
		upload(container, CSV, "my copy.csv")
		const dialog = await offerDialog()
		expect(dialog.textContent).toContain(
			"This file is already stored as “survey-2025” (v1 · survey.csv), which is in the trash."
		)
		fireEvent.click(within(dialog).getByRole("button", { name: "Use that data set" }))
		await waitFor(() => expect(store.get(currentDatasetIdAtom)).toBe("ds-survey"))
		expect(trashedDatasetIds(store.get(dataFoldersAtom))).toEqual([])
	})
})

describe("the offer from the Add-data prompt's Start a new visualization", () => {
	const visual = (): Visual => ({
		id: "vis-open",
		name: "Open chart",
		folderId: null,
		datasetId: "ds-other",
		createdAtVersionId: null,
		encodings: emptyEncodings(),
		channelConfigs: EMPTY_CHANNEL_CONFIGS,
		labels: labelsFromTheme(SYSTEM_LIGHT_THEME),
		fieldOverrides: {},
		createdAt: 1,
		updatedAt: 1,
	} as unknown as Visual)

	const other: Dataset = {
		id: "ds-other",
		name: "other",
		fields: [{ name: "x", inferredType: "categorical" }],
		versions: [{ id: "o-v1", filename: "other.csv", rows: [{ x: "a" }], createdAt: 1 }],
		latestVersionId: "o-v1",
		createdAt: 1,
	}

	const mountWithVisual = () =>
		mount(
			(s) => {
				s.set(visualsAtom, [visual()])
				s.set(currentVisualIdAtom, "vis-open")
				s.set(currentDatasetIdAtom, "ds-other")
				s.set(pendingUploadAtom, {
					filename: "my copy.csv",
					fields: stored().fields,
					rows: ROWS,
				})
			},
			[stored(), other]
		)

	const startNew = () => {
		const prompt = screen.getByRole("dialog", { name: "Add data" })
		// The second of the prompt's two options.
		fireEvent.click(within(prompt).getAllByRole("radio")[1]!)
		fireEvent.click(within(prompt).getByRole("button", { name: "Start new visualization" }))
	}

	it("replaces the prompt with the offer, then opens the fresh editor on the stored data set", async () => {
		const { store } = mountWithVisual()
		startNew()
		const dialog = await offerDialog()
		expect(store.get(pendingUploadAtom)).toBeNull()
		expect(screen.getAllByRole("dialog")).toHaveLength(1)
		// Nothing saved, wiped or stored until the question is answered.
		expect(store.get(currentDatasetIdAtom)).toBe("ds-other")
		expect(navigate).not.toHaveBeenCalled()

		fireEvent.click(within(dialog).getByRole("button", { name: "Use that data set" }))
		await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1))
		expect(navigate).toHaveBeenCalledWith({
			to: "/editor/new",
			search: { datasetId: "ds-survey", versionId: "v-import" },
		})
		expect(store.get(currentDatasetIdAtom)).toBe("ds-survey")
		expect(Object.keys(store.get(loadedDatasetsAtom)).sort()).toEqual([
			"ds-other",
			"ds-survey",
		])
	})

	it("stores the upload as a new data set when asked to anyway", async () => {
		const { store } = mountWithVisual()
		startNew()
		const dialog = await offerDialog()
		fireEvent.click(within(dialog).getByRole("button", { name: "Upload anyway" }))
		await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1))
		const all = store.get(loadedDatasetsAtom)
		expect(Object.keys(all)).toHaveLength(3)
		const made = Object.values(all).find((d) => d.name === "my copy")!
		expect(navigate).toHaveBeenCalledWith({
			to: "/editor/new",
			search: { datasetId: made.id },
		})
	})
})
