import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider } from "../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../lib/labelsConfig"
import { emptyEncodings, type Dataset, type Visual } from "../lib/types"
import { WIDE, WIDE_ROWS } from "../lib/versionReplay.fixtures"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentVisualIdAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	visualsAtom,
} from "../store/atoms"

import { AddFromDataLibraryModal } from "./AddFromDataLibraryModal"
import { DataOfferModal } from "./DataOfferModal"

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => vi.fn(),
}))
vi.mock("../store/saveVisual", () => ({
	useSaveVisual: () => vi.fn(async () => "vs-saved"),
}))

/** The whole-library pick and "Update other visualizations?": data taken
 *  from another data set into a visual is new data for its family, so the
 *  other visuals on the bound data set are offered it once the picker has
 *  closed — but a pick that BINDS an empty editor offers nothing. The data
 *  set is picked by clicking its name, so the test doesn't hang on how the
 *  list draws its rows. */

beforeEach(installInMemoryLocalStorage)
afterEach(cleanup)

const bound = (): Dataset => ({
	id: "ds-bound",
	name: "sales",
	fields: WIDE,
	versions: [{ id: "b1", filename: "2024.csv", rows: WIDE_ROWS, createdAt: 1 }],
	latestVersionId: "b1",
	createdAt: 1,
})

/** Same columns plus one: it fits the bound data set. */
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
	],
	latestVersionId: "s1",
	createdAt: 10,
})

const visual = (id: string, datasetId: string): Visual => ({
	id,
	name: id,
	folderId: null,
	datasetId,
	createdAtVersionId: null,
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: DEFAULT_LABELS_CONFIG,
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
	dataVersionIds: datasetId === "ds-bound" ? ["b1"] : ["s1"],
})

const mount = (boundId: string | null, visuals: Visual[], openVisualId: string | null) => {
	const onClose = vi.fn()
	render(
		<TestProvider
			initializeState={(s) => {
				s.set(loadedDatasetsAtom, { "ds-bound": bound(), "ds-src": source() })
				s.set(visualsAtom, visuals)
				s.set(currentVisualIdAtom, openVisualId)
				s.set(currentDatasetIdAtom, boundId)
				s.set(currentDataVersionIdsAtom, boundId ? ["b1"] : null)
				s.set(previewVersionIdAtom, null)
			}}
		>
			<AddFromDataLibraryModal open onClose={onClose} />
			<DataOfferModal />
		</TestProvider>
	)
	return { onClose, picker: screen.getByRole("dialog", { name: "Add from the data library" }) }
}

/** Pick the data set and confirm — "Add" into a bound visual, "Use this
 *  data" (or "Add") for an empty editor. */
const pickAndAdd = (picker: HTMLElement) => {
	fireEvent.click(within(picker).getByText("Sales 2025"))
	fireEvent.click(within(picker).getByRole("button", { name: /^(Add|Use this data)$/ }))
}

describe("a whole-library pick offers the new data to the other visualizations", () => {
	it("opens the offer after a compatible pick into a visual whose data set another uses", async () => {
		const { onClose, picker } = mount(
			"ds-bound",
			[visual("vs-open", "ds-bound"), visual("vs-other", "ds-bound")],
			"vs-open"
		)
		pickAndAdd(picker)
		await waitFor(() => expect(onClose).toHaveBeenCalled())
		const offer = await screen.findByRole("dialog", { name: "Update other visualizations?" })
		// The other visual is offered it, unchecked; the open one never is.
		const row = within(offer).getByRole("checkbox", { name: /vs-other/ }) as HTMLInputElement
		expect(row.checked).toBe(false)
		expect(within(offer).queryByRole("checkbox", { name: /vs-open/ })).toBeNull()
		expect(offer.textContent).toContain("1 other visualization uses data from “sales”.")
	})

	it("offers nothing when the pick bound an empty editor", async () => {
		const { onClose, picker } = mount(null, [visual("vs-other", "ds-src")], null)
		pickAndAdd(picker)
		await waitFor(() => expect(onClose).toHaveBeenCalled())
		expect(screen.queryByRole("dialog", { name: "Update other visualizations?" })).toBeNull()
	})
})
