import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { useAtomValue } from "jotai"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import type { Dataset } from "../../chartBuilder/lib/types"
import { datasetIndexAtom, loadedDatasetsAtom } from "../../chartBuilder/store/atoms"

import { UploadDatasetButton, type UploadNotice } from "./UploadDatasetButton"

/** The Data tab's upload holds back a file whose rows the library already
 *  stores under another name, says where they are, and stores the copy only
 *  when asked to. */

beforeEach(() => installInMemoryLocalStorage())
afterEach(cleanup)

const CSV = "region,sales\nNorth,10\nSouth,20"
const stored: Dataset = {
	id: "ds-survey",
	name: "survey-2025",
	fields: [
		{ name: "region", inferredType: "categorical" },
		{ name: "sales", inferredType: "quantitative" },
	],
	versions: [
		{
			id: "v1",
			filename: "survey.csv",
			rows: [
				{ region: "North", sales: "10" },
				{ region: "South", sales: "20" },
			],
			createdAt: 1,
		},
	],
	latestVersionId: "v1",
	createdAt: 1,
}

const Harness = () => {
	const listed = useAtomValue(datasetIndexAtom)
	const [notices, setNotices] = useState<UploadNotice[]>([])
	return (
		<>
			<UploadDatasetButton
				folders={[]}
				initialFolderId={null}
				listed={listed}
				onNotices={setNotices}
			/>
			<ul>
				{notices.map((n) => (
					<li key={n.text}>{n.text}</li>
				))}
			</ul>
		</>
	)
}

const mount = () => {
	let store: TestStore | null = null
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(loadedDatasetsAtom, { [stored.id]: stored })
			}}
		>
			<Harness />
		</TestProvider>
	)
	return store!
}

const pick = (csv: string, filename: string) => {
	const input = screen.getByLabelText<HTMLInputElement>("CSV files to upload")
	Object.defineProperty(input, "files", {
		value: [new File([csv], filename, { type: "text/csv" })],
		configurable: true,
	})
	fireEvent.change(input)
}

describe("the Data tab's upload of a file the library already stores", () => {
	it("holds it back and says where it is", async () => {
		const store = mount()
		pick(CSV, "my copy.csv")
		const dialog = await waitFor(() =>
			screen.getByRole("dialog", { name: "Already in the data library" })
		)
		expect(dialog.textContent).toContain(
			"my copy.csv is already in the data library as “survey-2025”."
		)
		expect(Object.keys(store.get(loadedDatasetsAtom))).toEqual(["ds-survey"])
		fireEvent.click(within(dialog).getByRole("button", { name: "Don’t upload" }))
		expect(screen.queryByRole("dialog")).toBeNull()
		expect(
			screen.getByText(
				"“my copy” is already in the library as “survey-2025”, so it wasn't uploaded again."
			)
		).toBeTruthy()
		expect(Object.keys(store.get(loadedDatasetsAtom))).toEqual(["ds-survey"])
	})

	it("asks Don’t upload, which has the focus, then Upload anyway", async () => {
		mount()
		pick(CSV, "my copy.csv")
		const dialog = await waitFor(() =>
			screen.getByRole("dialog", { name: "Already in the data library" })
		)
		// The same two, in the same order, as the editor's offer.
		expect(within(dialog).getAllByRole("button").map((b) => b.textContent)).toEqual([
			"Don’t upload",
			"Upload anyway",
		])
		await waitFor(() =>
			expect(document.activeElement).toBe(
				within(dialog).getByRole("button", { name: "Don’t upload" })
			)
		)
	})

	it("stores the copy when asked to anyway", async () => {
		const store = mount()
		pick(CSV, "my copy.csv")
		const dialog = await waitFor(() =>
			screen.getByRole("dialog", { name: "Already in the data library" })
		)
		fireEvent.click(within(dialog).getByRole("button", { name: "Upload anyway" }))
		await waitFor(() =>
			expect(Object.keys(store.get(loadedDatasetsAtom))).toHaveLength(2)
		)
		expect(screen.getByText("Uploaded “my copy” to Not in a folder.")).toBeTruthy()
	})

	it("uploads a file the library doesn't hold without a question", async () => {
		const store = mount()
		pick(CSV.replace("South,20", "South,21"), "other.csv")
		await waitFor(() =>
			expect(Object.keys(store.get(loadedDatasetsAtom))).toHaveLength(2)
		)
		expect(screen.queryByRole("dialog")).toBeNull()
	})
})
