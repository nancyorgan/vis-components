import { renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import type { ReactNode } from "react"
import type { Dataset } from "../lib/types"
import { WIDE, WIDE_ROWS, chainDataset } from "../lib/versionReplay.fixtures"
import { visualVersionIds } from "../lib/visualDataVersions"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"

import { useAddLibraryData } from "./addLibraryData"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentVisualVersionIdsAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "./atoms"
import { currentRawDatasetViewAtom } from "./useCurrentDatasetView"

/** Taking a version from the data library into the open visual: from
 *  another data set it joins as an upload would — a scoped copy recording
 *  `importedFrom`, on this visual's list only — a second pick reuses that
 *  copy, columns that don't fit are refused, and with no data set bound the
 *  editor binds to the picked data set itself. */

beforeEach(() => {
	installInMemoryLocalStorage()
})

/** The chart's own data set: one wide import. */
const bound = (): Dataset => ({
	id: "ds-bound",
	name: "sales",
	fields: WIDE,
	versions: [{ id: "b1", filename: "2024.csv", rows: WIDE_ROWS, createdAt: 1 }],
	latestVersionId: "b1",
	createdAt: 1,
})

/** Another data set of the same shape, with a renamed column (its rows keep
 *  the old key) and a net-new one; its latest version is scoped to some
 *  other visual. */
const source = (): Dataset => ({
	id: "ds-src",
	name: "Sales 2025",
	fields: [
		{ name: "Year", inferredType: "categorical" },
		{ name: "Jan", inferredType: "quantitative", sourceNames: ["January"] },
		{ name: "Feb", inferredType: "quantitative" },
		{ name: "Region", inferredType: "categorical" },
	],
	versions: [
		{
			id: "s1",
			filename: "2025.csv",
			rows: [{ Year: "2025", January: "10", Feb: "20", Region: "N" }],
			createdAt: 10,
		},
		{
			id: "s2",
			filename: "2025-final.csv",
			rows: [{ Year: "2025", January: "11", Feb: "21", Region: "S" }],
			createdAt: 11,
			scoped: true,
		},
	],
	latestVersionId: "s2",
	createdAt: 10,
})

/** A data set with other columns entirely. */
const other = (): Dataset => ({
	id: "ds-other",
	name: "cities",
	fields: [{ name: "City", inferredType: "categorical" }],
	versions: [{ id: "o1", filename: "cities.csv", rows: [{ City: "Oslo" }], createdAt: 20 }],
	latestVersionId: "o1",
	createdAt: 20,
})

const setup = (
	boundDataset: Dataset | null,
	opts: { list?: string[] | null; pick?: string | null } = {}
) => {
	let store: TestStore | null = null
	const datasets = [boundDataset, source(), other()].filter((d): d is Dataset => d !== null)
	const wrapper = ({ children }: { children: ReactNode }) => (
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(loadedDatasetsAtom, Object.fromEntries(datasets.map((d) => [d.id, d])))
				s.set(currentDatasetIdAtom, boundDataset?.id ?? null)
				s.set(currentDataVersionIdsAtom, opts.list ?? null)
				s.set(previewVersionIdAtom, opts.pick ?? null)
			}}
		>
			{children}
		</TestProvider>
	)
	const { result } = renderHook(() => useAddLibraryData(), { wrapper })
	return { add: result.current, store: store! }
}

describe("addLibraryDataToVisual", () => {
	it("appends another data set's version as a scoped copy on this visual's list", async () => {
		const { add, store } = setup(bound())
		const result = await add({ datasetId: "ds-src", versionId: "s1" })
		const ds = store.get(loadedDatasetsAtom)["ds-bound"]!
		const copy = ds.versions[1]!
		expect(result).toEqual({
			ok: true,
			datasetId: "ds-bound",
			importedVersionId: copy.id,
			reused: false,
			how: "imported",
			replayed: 0,
			skipped: [],
			fromVersionId: "b1",
		})
		expect(ds.versions).toHaveLength(2)
		// An import of the bound data set, named after the source version's
		// file, its rows under the CURRENT names only, recording its origin.
		expect(copy).toMatchObject({
			filename: "2025.csv",
			scoped: true,
			importedFrom: { datasetId: "ds-src", versionId: "s1" },
			rows: [{ Year: "2025", Jan: "10", Feb: "20", Region: "N" }],
		})
		expect(copy.editedFrom).toBeUndefined()
		// The net-new column joins the data set's fields.
		expect(ds.fields.map((f) => f.name)).toEqual(["Year", "Jan", "Feb", "Region"])
		expect(ds.fields.some((f) => f.sourceNames)).toBe(false)
		// This visual's list gains it and draws it; a visual with no list of
		// its own doesn't hold it.
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["b1", copy.id])
		expect(store.get(currentRawDatasetViewAtom)?.versionId).toBe(copy.id)
		expect(visualVersionIds({}, ds)).toEqual(["b1"])
		// The source data set is untouched.
		expect(store.get(loadedDatasetsAtom)["ds-src"]).toEqual(source())
	})

	it("reuses the copy when the same version is picked twice", async () => {
		const { add, store } = setup(bound())
		const first = await add({ datasetId: "ds-src", versionId: "s1" })
		expect(first.ok).toBe(true)
		const copyId = first.ok ? first.importedVersionId : ""
		// Draw the original again, then pick the same library version.
		store.set(previewVersionIdAtom, "b1")
		const second = await add({ datasetId: "ds-src", versionId: "s1" })
		expect(second).toMatchObject({
			ok: true,
			importedVersionId: copyId,
			reused: true,
			how: "reused",
		})
		expect(store.get(loadedDatasetsAtom)["ds-bound"]!.versions).toHaveLength(2)
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["b1", copyId])
		expect(store.get(currentRawDatasetViewAtom)?.versionId).toBe(copyId)
	})

	it("puts a stored copy back on a list that doesn't hold it", async () => {
		const { add, store } = setup(bound())
		const first = await add({ datasetId: "ds-src", versionId: "s1" })
		const copyId = first.ok ? first.importedVersionId : ""
		// Another visual on the data set: no list of its own.
		store.set(currentDataVersionIdsAtom, null)
		store.set(previewVersionIdAtom, null)
		const again = await add({ datasetId: "ds-src", versionId: "s1" })
		expect(again).toMatchObject({ ok: true, reused: true, importedVersionId: copyId })
		expect(store.get(loadedDatasetsAtom)["ds-bound"]!.versions).toHaveLength(2)
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["b1", copyId])
	})

	it("re-applies this visual's reshape, and a second pick lands on the re-applied table", async () => {
		const chain = chainDataset()
		const { add, store } = setup(chain, { pick: "v5" })
		const result = await add({ datasetId: "ds-src", versionId: "s1" })
		expect(result).toMatchObject({ ok: true, how: "imported", replayed: 2 })
		const drawn = store.get(currentRawDatasetViewAtom)!
		expect(drawn.fields.map((f) => f.name)).toContain("month")
		const listAfterFirst = store.get(currentVisualVersionIdsAtom)
		// Back to the old table; the same pick returns to the re-applied one.
		store.set(previewVersionIdAtom, "v5")
		const again = await add({ datasetId: "ds-src", versionId: "s1" })
		expect(again).toMatchObject({ ok: true, how: "reused" })
		expect(store.get(currentVisualVersionIdsAtom)).toEqual(listAfterFirst)
		expect(store.get(currentRawDatasetViewAtom)?.versionId).toBe(drawn.versionId)
	})

	it("refuses data whose columns don't fit, storing nothing", async () => {
		const { add, store } = setup(bound())
		const result = await add({ datasetId: "ds-other", versionId: "o1" })
		expect(result.ok).toBe(false)
		if (!result.ok) expect(result.error).toMatch(/^Cannot add as a new version: missing column/)
		expect(store.get(loadedDatasetsAtom)["ds-bound"]!.versions).toHaveLength(1)
		expect(store.get(currentDataVersionIdsAtom)).toBeNull()
	})

	it("with no data set bound, binds the picked data set itself and starts on the version", async () => {
		const { add, store } = setup(null)
		const before = store.get(loadedDatasetsAtom)["ds-src"]
		const result = await add({ datasetId: "ds-src", versionId: "s2" })
		expect(result).toMatchObject({
			ok: true,
			datasetId: "ds-src",
			importedVersionId: "s2",
			how: "bound",
			fromVersionId: null,
		})
		expect(store.get(currentDatasetIdAtom)).toBe("ds-src")
		// No copy: the data set is exactly as it was.
		expect(store.get(loadedDatasetsAtom)["ds-src"]).toBe(before)
		// s2 is scoped, so it joins the draft's list and is drawn.
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["s1", "s2"])
		expect(store.get(currentRawDatasetViewAtom)?.versionId).toBe("s2")
	})

	it("with no data set bound, a version a list-less visual draws needs no list", async () => {
		const { add, store } = setup(null)
		await add({ datasetId: "ds-src", versionId: "s1" })
		expect(store.get(currentDatasetIdAtom)).toBe("ds-src")
		expect(store.get(currentDataVersionIdsAtom)).toBeNull()
		expect(store.get(currentRawDatasetViewAtom)?.versionId).toBe("s1")
	})

	it("says so when the picked data set is gone", async () => {
		const { add } = setup(bound())
		expect(await add({ datasetId: "ds-gone", versionId: "x" })).toEqual({
			ok: false,
			error: "That data set is no longer in the data library.",
		})
	})
})
