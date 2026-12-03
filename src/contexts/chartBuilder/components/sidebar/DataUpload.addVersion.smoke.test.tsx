import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { EMPTY_CHANNEL_CONFIGS } from "../../lib/channelConfig"
import { SYSTEM_LIGHT_THEME } from "../../lib/systemThemes"
import { labelsFromTheme } from "../../lib/themeConfig"
import { emptyEncodings, type ParsedUpload, type Visual } from "../../lib/types"
import { WIDE, WIDE_ROWS, chainDataset } from "../../lib/versionReplay.fixtures"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentVisualIdAtom,
	loadedDatasetsAtom,
	pendingUploadAtom,
	previewVersionIdAtom,
	visualsAtom,
} from "../../store/atoms"
import { dataOfferAtom } from "../../store/dataOffer"
import { DataUpload } from "./DataUpload"

// The upload-prompt modal calls `useNavigate`; stubbing it beats standing up
// a RouterProvider for a dialog assertion.
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => () => {},
}))

afterEach(cleanup)

/** The Add-data prompt on a working copy: the upload is judged against the
 *  import the copy descends from, the dialog says which of the copy's
 *  reshape / derived variables the new version will inherit and which it
 *  can't, and "Add version" lands the import plus the replayed versions. */

const FRESH: ParsedUpload = {
	filename: "2025.csv",
	fields: [
		{ name: "Year", inferredType: "categorical" },
		{ name: "Jan", inferredType: "quantitative" },
		{ name: "Feb", inferredType: "quantitative" },
	],
	rows: [{ Year: "2025", Jan: "10", Feb: "20" }],
}

const mount = (
	pending: ParsedUpload,
	pick: string | null = null,
	visuals: Visual[] = []
) => {
	installInMemoryLocalStorage()
	let store: TestStore | null = null
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				const ds = chainDataset()
				s.set(loadedDatasetsAtom, { [ds.id]: ds })
				s.set(currentDatasetIdAtom, ds.id)
				s.set(currentDataVersionIdsAtom, null)
				s.set(previewVersionIdAtom, pick)
				s.set(pendingUploadAtom, pending)
				if (visuals.length > 0) {
					s.set(visualsAtom, visuals)
					s.set(currentVisualIdAtom, visuals[0]!.id)
				}
			}}
		>
			<DataUpload />
		</TestProvider>
	)
	return store!
}

describe("DataUpload add-version prompt on a working copy", () => {
	it("says the new version is for this visualization only", () => {
		mount(FRESH)
		expect(screen.getByText("Add as a new data version for this visualization")).toBeTruthy()
		const help = screen.getByText(/Adds it to this visualization only\./)
		expect(help.textContent).toBe(
			"Adds it to this visualization only. Other visualizations that use sales (reshaped) don’t change."
		)
		expect(document.body.textContent).not.toMatch(/iframes/)
	})

	it("accepts the original wide shape and previews what will re-apply", async () => {
		const store = mount(FRESH)
		expect(
			screen.getByText(/Will re-apply: reshape \(wide → long\), “Double”\./)
		).toBeTruthy()
		expect(screen.getByText(/Can.t re-apply: “Tagged” \(needs “Notes”\)/)).toBeTruthy()
		const add = screen.getByRole("button", { name: "Add version" })
		expect(add.hasAttribute("disabled")).toBe(false)
		fireEvent.click(add)
		await waitFor(() =>
			expect(store.get(loadedDatasetsAtom)["ds-chain"]!.versions).toHaveLength(8)
		)
		expect(store.get(pendingUploadAtom)).toBeNull()
		const ds = store.get(loadedDatasetsAtom)["ds-chain"]!
		expect(ds.versions.slice(5).map((v) => v.filename)).toEqual([
			"2025.csv",
			"Reshaped data",
			"Derived data",
		])
		expect(ds.latestVersionId).toBe(ds.versions[7]!.id)
		// This visual's alone: scoped, on its list (legacy list first), and
		// drawn from its new last entry.
		const made = ds.versions.slice(5)
		expect(made.every((v) => v.scoped === true)).toBe(true)
		expect(store.get(currentDataVersionIdsAtom)).toEqual([
			"v1",
			"v2",
			"v3",
			"v4",
			"v5",
			...made.map((v) => v.id),
		])
		expect(store.get(previewVersionIdAtom)).toBeNull()
	})

	it("reads the chain of the version the visual draws, not the data set's latest", () => {
		// Drawing the plain import: nothing on its chain to re-apply.
		mount(FRESH, "v1")
		expect(screen.queryByText(/Will re-apply/)).toBeNull()
		expect(screen.queryByText(/Can.t re-apply/)).toBeNull()
		expect(
			screen.getByRole("button", { name: "Add version" }).hasAttribute("disabled")
		).toBe(false)
	})

	it("puts an exact copy of a stored import on the list instead of storing it again", async () => {
		const store = mount({ filename: "2024.csv", fields: WIDE, rows: WIDE_ROWS }, "v1")
		fireEvent.click(screen.getByRole("button", { name: "Add version" }))
		await waitFor(() => expect(store.get(pendingUploadAtom)).toBeNull())
		expect(store.get(loadedDatasetsAtom)["ds-chain"]!.versions).toHaveLength(5)
		expect(store.get(previewVersionIdAtom)).toBe("v1")
		expect(
			screen.getByText(
				"This file is already stored; it was added to this visualization without storing it again."
			)
		).toBeTruthy()
	})

	it("then offers the raw upload to the other visualizations that can take it", async () => {
		const visual = (id: string, over: Partial<Visual> = {}): Visual => ({
			id,
			name: id,
			folderId: null,
			datasetId: "ds-chain",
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
		const store = mount(FRESH, "v1", [
			// The open visual, drawing the import.
			visual("vs-open"),
			// On the reshape: it takes the file, reshaped again.
			visual("vs-long", { name: "Long", dataVersionIds: ["v1", "v2"] }),
		])
		fireEvent.click(screen.getByRole("button", { name: "Add version" }))
		await waitFor(() => expect(store.get(dataOfferAtom)).not.toBeNull())
		expect(store.get(pendingUploadAtom)).toBeNull()
		const raw = store.get(loadedDatasetsAtom)["ds-chain"]!.versions[5]!
		expect(raw.filename).toBe("2025.csv")
		expect(store.get(dataOfferAtom)).toMatchObject({
			versionId: raw.id,
			kind: "import",
			fromVersionId: "v1",
			rows: [{ visualId: "vs-long", reapplies: ["reshape (wide → long)"] }],
		})
	})

	it("still refuses a file that drops a column of the import", () => {
		mount({ ...FRESH, fields: FRESH.fields.slice(0, 2) })
		expect(
			screen.getByText(/Cannot add as a new version: missing column: “Feb”\./)
		).toBeTruthy()
		expect(screen.queryByText(/Will re-apply/)).toBeNull()
		expect(
			screen.getByRole("button", { name: "Add version" }).hasAttribute("disabled")
		).toBe(true)
	})
})
