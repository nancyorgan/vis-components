import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { SYSTEM_LIGHT_THEME } from "../lib/systemThemes"
import { labelsFromTheme } from "../lib/themeConfig"
import { emptyEncodings, type Field, type Visual } from "../lib/types"
import { loadedDatasetsAtom, visualsAtom } from "../store/atoms"
import { dataOfferAtom, type DataOffer } from "../store/dataOffer"

import { DataOfferModal } from "./DataOfferModal"

/** "Update other visualizations?": one unchecked row per visualization that
 *  could take the new data, saying where it is, which version it draws and
 *  how its published copies fare; "Update checked" stays off until a box is
 *  checked and gives only the checked ones the data; "Leave them as they
 *  are" changes nothing. */

afterEach(cleanup)

const ID = "ds-offer-modal"
const FIELDS: Field[] = [
	{ name: "city", inferredType: "categorical" },
	{ name: "sales", inferredType: "quantitative" },
]

const dataset = () =>
	buildDataset({
		id: ID,
		name: "sales",
		fields: FIELDS,
		versions: [
			{ id: "v1", filename: "sales.csv", rows: [{ city: "Lima", sales: "1" }], createdAt: 0 },
			{
				id: "w",
				filename: "2024.csv",
				rows: [{ city: "Lima", sales: "3" }],
				createdAt: 1,
				scoped: true,
			},
			{
				id: "n",
				filename: "2025.csv",
				rows: [{ city: "Lima", sales: "2" }],
				createdAt: 2,
				scoped: true,
			},
		],
	})

const visual = (id: string, name: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name,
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

const OFFER: DataOffer = {
	datasetId: ID,
	versionId: "n",
	kind: "import",
	datasetName: "sales",
	rows: [
		{
			visualId: "vs-a",
			name: "Alpha",
			folderPath: "Marketing / Q1",
			relation: "edited",
			publish: { latest: true, pinned: true },
			reapplies: ["reshape (wide → long)"],
			keepsShowing: null,
		},
		{
			visualId: "vs-b",
			name: "Bravo",
			folderPath: "",
			relation: "earlier",
			publish: { latest: false, pinned: false },
			reapplies: [],
			keepsShowing: null,
		},
	],
}

const mount = (
	offer: DataOffer | null,
	visuals: Visual[] = [visual("vs-a", "Alpha"), visual("vs-b", "Bravo")]
) => {
	installInMemoryLocalStorage()
	let store: TestStore | null = null
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(loadedDatasetsAtom, { [ID]: dataset() })
				s.set(visualsAtom, visuals)
				s.set(dataOfferAtom, offer)
			}}
		>
			<DataOfferModal />
		</TestProvider>
	)
	return store!
}

describe("DataOfferModal", () => {
	it("renders nothing without an offer", () => {
		mount(null)
		expect(screen.queryByRole("dialog")).toBeNull()
	})

	it("lists each visualization, unchecked, with where it is and what it keeps", () => {
		mount(OFFER)
		const dialog = screen.getByRole("dialog")
		expect(screen.getByText("Update other visualizations?")).toBeTruthy()
		expect(dialog.textContent).toContain(
			"2 other visualizations use data from “sales”. They stay as they are unless you check them."
		)
		expect(dialog.textContent).toContain("Marketing / Q1 · on the version you edited")
		expect(dialog.textContent).toContain("Not in a folder · on an earlier version")
		expect(dialog.textContent).toContain("Will re-apply: reshape (wide → long).")
		expect(dialog.textContent).toContain(
			"published · its next republish will show the new data"
		)
		expect(dialog.textContent).toContain(
			"published, pinned: the published copy will not change"
		)
		const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[]
		expect(boxes.map((b) => b.checked)).toEqual([false, false])
		const update = screen.getByText("Update checked").closest("button")!
		expect(update.disabled).toBe(true)
		fireEvent.click(boxes[0]!)
		expect(update.disabled).toBe(false)
		fireEvent.click(boxes[0]!)
		expect(update.disabled).toBe(true)
	})

	it("gives only the checked visualizations the new data, then closes", async () => {
		const store = mount(OFFER)
		fireEvent.click(screen.getByLabelText(/Bravo/))
		fireEvent.click(screen.getByText("Update checked"))
		await waitFor(() => expect(store.get(dataOfferAtom)).toBeNull())
		expect(screen.queryByRole("dialog")).toBeNull()
		const [alpha, bravo] = store.get(visualsAtom)
		expect(alpha!.dataVersionIds).toBeUndefined()
		expect(bravo!.dataVersionIds).toEqual(["v1", "n"])
	})

	it("says a visualization that picked an older version keeps showing it, and keeps its pick", async () => {
		// The amber "v1 of 2": it picked sales.csv over 2024.csv.
		const charlie = visual("vs-c", "Charlie", {
			dataVersionIds: ["v1", "w"],
			dataVersionId: "v1",
		})
		const store = mount(
			{
				...OFFER,
				rows: [
					{
						visualId: "vs-c",
						name: "Charlie",
						folderPath: "",
						relation: "earlier",
						publish: { latest: true, pinned: false },
						reapplies: [],
						keepsShowing: "“sales.csv” (1 of 3)",
					},
				],
			},
			[charlie]
		)
		const dialog = screen.getByRole("dialog")
		expect(dialog.textContent).toContain(
			"Not in a folder · has picked an older version · the new data is added, and it keeps showing “sales.csv” (1 of 3)"
		)
		expect(dialog.textContent).not.toContain("on an earlier version")
		// It publishes what it shows, so a latest link won't show the new data.
		expect(dialog.textContent).toContain(
			"published · it keeps publishing the version it shows"
		)
		expect(dialog.textContent).not.toContain("its next republish will show the new data")

		fireEvent.click(screen.getByLabelText(/Charlie/))
		fireEvent.click(screen.getByText("Update checked"))
		await waitFor(() => expect(store.get(dataOfferAtom)).toBeNull())
		const [after] = store.get(visualsAtom)
		expect(after).toEqual({ ...charlie, dataVersionIds: ["v1", "w", "n"] })
	})

	it("“Leave them as they are” closes and changes nothing", () => {
		const store = mount(OFFER)
		fireEvent.click(screen.getByLabelText(/Alpha/))
		fireEvent.click(screen.getByText("Leave them as they are"))
		expect(store.get(dataOfferAtom)).toBeNull()
		expect(store.get(visualsAtom).map((v) => v.dataVersionIds)).toEqual([
			undefined,
			undefined,
		])
	})
})
