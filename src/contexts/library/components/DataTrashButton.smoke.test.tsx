import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../../chartBuilder/lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../../chartBuilder/lib/labelsConfig"
import type { DatasetDeleteOutcome } from "../../chartBuilder/lib/storage/adapter"
import { getStorageAdapter } from "../../chartBuilder/lib/storage/registry"
import { emptyEncodings, type Visual } from "../../chartBuilder/lib/types"
import {
	dataFoldersAtom,
	datasetIndexAtom,
	loadedDatasetsAtom,
	visualsAtom,
} from "../../chartBuilder/store/atoms"
import { trashDatasets, trashedDatasetIds } from "../lib/dataTrash"
import { DataTrashButton, notDeletedText } from "./DataTrashButton"

const NAMES: Record<string, string> = { a: "Sales", b: "Costs", c: "Staff", d: "Used" }

const dataset = (id: string) =>
	buildDataset({
		id,
		name: NAMES[id] ?? id,
		fields: [{ name: "city", inferredType: "categorical" }],
		rows: [{ city: "x" }],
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
})

let store: TestStore | null = null
let remove: MockInstance<
	(ids: readonly string[]) => Promise<Record<string, DatasetDeleteOutcome>>
>

/** The store's answer per data set: deleted unless named here. */
const refusals: Record<string, DatasetDeleteOutcome> = {}

const mount = (trashed: string[], visuals: Visual[] = []) => {
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				void s.set(loadedDatasetsAtom, Object.fromEntries(trashed.map((id) => [id, dataset(id)])))
				void s.set(dataFoldersAtom, trashDatasets([], trashed))
				void s.set(visualsAtom, visuals)
			}}
		>
			<DataTrashButton />
		</TestProvider>
	)
	fireEvent.click(screen.getByRole("button", { name: /^Open trash/ }))
	return screen.getByRole("dialog")
}

const inTrash = () => trashedDatasetIds(store!.get(dataFoldersAtom))
const asked = () => remove.mock.calls.map(([ids]) => [...ids])

beforeEach(() => {
	installInMemoryLocalStorage()
	for (const id of Object.keys(refusals)) delete refusals[id]
	remove = vi
		.spyOn(getStorageAdapter(), "deleteDatasets")
		.mockImplementation(async (ids) =>
			Object.fromEntries(ids.map((id) => [id, refusals[id] ?? "deleted"]))
		)
})
afterEach(() => {
	cleanup()
	remove.mockRestore()
	store = null
})

describe("the Data trash deletes for good", () => {
	it("Delete forever: once the store has deleted it, it leaves the trash", async () => {
		const dialog = mount(["a", "b"])
		const row = within(dialog).getByText("Sales").closest("li")!
		fireEvent.click(within(row).getByRole("button", { name: "Delete forever" }))
		await waitFor(() => expect(inTrash()).toEqual(["b"]))
		// Asked once: no second request for what is already gone.
		expect(asked()).toEqual([["a"]])
		expect(store!.get(datasetIndexAtom).a).toBeUndefined()
		expect(within(dialog).queryByText("Sales")).toBeNull()
		expect(within(dialog).queryByRole("alert")).toBeNull()
	})

	it("Empty trash: keeps what the store refused, says why, and stays open", async () => {
		refusals.b = "in-use"
		refusals.c = "changed"
		// "d" is used by a chart this tab knows: never asked for, taken out
		// of the trash instead (as before).
		const dialog = mount(["a", "b", "c", "d"], [visual("chart", "d")])
		fireEvent.click(within(dialog).getByRole("button", { name: "Empty trash…" }))
		fireEvent.click(within(dialog).getByRole("button", { name: "Yes, empty the trash" }))
		const note = await within(dialog).findByRole("alert")
		expect(note.className).toContain("vc-notice-warning")
		expect(note.textContent).toBe(
			"“Costs” was not deleted because a visualization or a published copy uses it. " +
				"“Staff” was not deleted because it changed since this page was loaded. Reload the page and try again."
		)
		// One call, once: the answer says what each came to.
		expect(asked()).toEqual([["a", "b", "c"]])
		expect(inTrash()).toEqual(["b", "c"])
		expect(Object.keys(store!.get(datasetIndexAtom)).sort()).toEqual(["b", "c", "d"])
		// Still open, listing the two it kept.
		expect(screen.getByRole("dialog")).toBe(dialog)
		expect(within(dialog).getByText("Costs")).toBeTruthy()
		expect(within(dialog).getByText("Staff")).toBeTruthy()
	})

	it("Empty trash closes once every data set is gone", async () => {
		mount(["a", "b"])
		fireEvent.click(screen.getByRole("button", { name: "Empty trash…" }))
		fireEvent.click(screen.getByRole("button", { name: "Yes, empty the trash" }))
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
		expect(inTrash()).toEqual([])
	})

	it("a delete that did not reach the server keeps the data set and says to try again", async () => {
		refusals.a = "failed"
		const dialog = mount(["a"])
		fireEvent.click(within(dialog).getByRole("button", { name: "Delete forever" }))
		expect(
			(await within(dialog).findByRole("alert")).textContent
		).toBe("“Sales” was not deleted because the server could not be reached. Try again.")
		expect(inTrash()).toEqual(["a"])
		expect(store!.get(datasetIndexAtom).a).toBeDefined()
	})

	it("names several data sets in one sentence per reason", () => {
		expect(
			notDeletedText(
				{ inUse: ["a", "b", "c"], changed: [], failed: [] },
				(id) => NAMES[id] ?? id
			)
		).toBe(
			"“Sales”, “Costs” and “Staff” were not deleted because a visualization or a published copy uses them."
		)
		expect(notDeletedText({ inUse: [], changed: [], failed: [] }, (id) => id)).toBeNull()
	})

	it("says when the server could not check what uses a data set, and what to do", () => {
		expect(
			notDeletedText(
				{ inUse: [], changed: [], unchecked: ["a"], failed: [] },
				(id) => NAMES[id] ?? id
			)
		).toBe(
			"“Sales” was not deleted because the server could not check what uses it. Reload the page and try again."
		)
	})

	it("says when this page could not check which copy is stored, not that it changed", () => {
		expect(
			notDeletedText(
				{ inUse: [], changed: [], untagged: ["a", "b"], failed: [] },
				(id) => NAMES[id] ?? id
			)
		).toBe(
			"“Sales” and “Costs” were not deleted because this page could not check which copy of them is stored. Reload the page and try again."
		)
	})
})
