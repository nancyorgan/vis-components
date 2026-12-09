import { act, renderHook } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import {
	startRealDatasetServer,
	type RealDatasetServer,
} from "../../../testSupport/realDatasetServer"
import { localStorageAdapter, type StorageContentAdapter } from "../../chartBuilder/lib/storage/adapter"
import { createHttpStorageAdapter } from "../../chartBuilder/lib/storage/httpAdapter"
import { setStorageAdapter } from "../../chartBuilder/lib/storage/registry"
import type { Dataset, DatasetVersion } from "../../chartBuilder/lib/types"
import {
	datasetIndexAtom,
	datasetSaveProblemsAtom,
	loadedDatasetsAtom,
	mutateDatasetBodyAtom,
	retryDatasetSaveAtom,
	visualsAtom,
} from "../../chartBuilder/store/atoms"
import {
	useDeleteDatasetVersions,
	useDuplicateDatasets,
	useDeleteDatasetsForGood,
	type DeleteDatasetsResult,
	type DeleteVersionsResult,
} from "./useDatasetActions"

/** The Data tab's deletes against the REAL server (`startRealDatasetServer`):
 *  it, not this tab, decides whether data is in use, from every saved chart,
 *  including one another person saved after this tab loaded. */

const version = (id: string): DatasetVersion => ({
	id,
	filename: `${id}.csv`,
	rows: [{ a: id }],
	createdAt: 0,
	scoped: true,
})

const dataset = (id: string): Dataset =>
	buildDataset({ id, name: id, fields: [], versions: [version("v1")] })

const versionIds = (d: Dataset | null | undefined): string[] =>
	(d?.versions ?? []).map((v) => v.id)

let server: RealDatasetServer
let other: StorageContentAdapter
let mine: StorageContentAdapter
let store: ReturnType<typeof createStore>

const wrapper = ({ children }: { children: ReactNode }) => (
	<Provider store={store}>{children}</Provider>
)

beforeEach(async () => {
	server = await startRealDatasetServer()
	other = createHttpStorageAdapter()
	mine = createHttpStorageAdapter()
	setStorageAdapter(mine)
	store = createStore()
	// This tab's visuals list is loaded (and holds nothing).
	await store.set(visualsAtom, [])
})

afterEach(async () => {
	setStorageAdapter(localStorageAdapter)
	await server.close()
})

describe("deleting data sets for good", () => {
	it("deletes what it may, and says which the server kept and why", async () => {
		await other.saveDatasets({ a: dataset("a"), b: dataset("b"), c: dataset("c") })
		// The page loads its list of data sets.
		await mine.loadDatasetIndex()
		// Since then another person saved a chart on "b", and changed "c".
		await server.putVisual({ id: "theirs", name: "Theirs", datasetId: "b" })
		const c = await other.loadDataset("c")
		await other.saveDatasets(
			{ c: { ...c!, versions: [...c!.versions, version("v2")] } },
			{ c: c! }
		)

		const { result } = renderHook(() => useDeleteDatasetsForGood(), { wrapper })
		let outcome: DeleteDatasetsResult | null = null
		await act(async () => {
			outcome = await result.current(["a", "b", "c"])
		})
		expect(outcome).toEqual({
			deleted: ["a"],
			inUse: ["b"],
			changed: ["c"],
			untagged: [],
			unchecked: [],
			failed: [],
		})
		expect(await server.body("a")).toBeNull()
		expect(versionIds(await server.body("b"))).toEqual(["v1"])
		expect(versionIds(await server.body("c"))).toEqual(["v1", "v2"])
		// This tab forgets only the one that went, and each data set was
		// asked about exactly once.
		expect(store.get(datasetIndexAtom).a).toBeUndefined()
		expect(
			server.statuses
				.filter((s) => s.request.startsWith("DELETE"))
				.sort((x, y) => x.request.localeCompare(y.request))
		).toEqual([
			{ request: "DELETE /api/datasets/a", status: 204 },
			{ request: "DELETE /api/datasets/b", status: 423 },
			{ request: "DELETE /api/datasets/c", status: 412 },
		])
	})
})

describe("deleting unused versions", () => {
	it("deletes nothing when another person's chart took a version up since", async () => {
		await other.saveDatasets({ ds: dataset("ds") })
		await store.set(mutateDatasetBodyAtom, "ds", (d) => ({
			...d,
			versions: [...d.versions, version("spare")],
			latestVersionId: "spare",
		}))
		await vi.waitFor(() => expect(server.listedVersionIds("ds")).toEqual(["v1", "spare"]))
		await server.putVisual({
			id: "theirs",
			name: "Theirs",
			datasetId: "ds",
			dataVersionIds: ["spare"],
		})

		const { result } = renderHook(() => useDeleteDatasetVersions(), { wrapper })
		let outcome: DeleteVersionsResult | null = null
		await act(async () => {
			outcome = await result.current("ds", ["spare"])
		})
		expect(outcome).toEqual({ outcome: "in-use" })
		expect(versionIds(await server.body("ds"))).toEqual(["v1", "spare"])
		await vi.waitFor(() =>
			expect(versionIds(store.get(loadedDatasetsAtom).ds)).toEqual(["v1", "spare"])
		)
	})
})

describe("a new data set whose first save fails", () => {
	it("a copy is flagged, not only logged, and Try again saves it", async () => {
		await other.saveDatasets({ a: dataset("a") })
		await mine.loadDatasetIndex()
		// Writes cannot get through; reads can.
		let down = true
		server.hooks.before = (method) => {
			if (down && method !== "GET") throw new TypeError("Failed to fetch")
		}
		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		const { result } = renderHook(() => useDuplicateDatasets(), { wrapper })
		let copied = 0
		await act(async () => {
			copied = await result.current(["a"], null)
		})
		expect(copied).toBe(1)
		const copyId = Object.keys(store.get(loadedDatasetsAtom)).find((id) => id !== "a")
		if (!copyId) throw new Error("no copy in memory")
		await vi.waitFor(() =>
			expect(store.get(datasetSaveProblemsAtom)[copyId]).toEqual({
				kind: "error",
				reason: "unreachable",
			})
		)
		expect(await server.body(copyId)).toBeNull()

		down = false
		await act(async () => {
			await store.set(retryDatasetSaveAtom, copyId)
		})
		quiet.mockRestore()
		expect(versionIds(await server.body(copyId))).toHaveLength(1)
		expect(store.get(datasetSaveProblemsAtom)[copyId]).toBeUndefined()
	})
})
