import { createStore } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installFakeDatasetServer } from "../../../testSupport/fakeDatasetServer"
import { buildDataset } from "../../../testSupport/fixtures"
import { localStorageAdapter, type StorageContentAdapter } from "../lib/storage/adapter"
import { createHttpStorageAdapter } from "../lib/storage/httpAdapter"
import { setStorageAdapter } from "../lib/storage/registry"
import type { Dataset, DatasetVersion } from "../lib/types"
import { loadedDatasetsAtom, mutateDatasetBodyAtom } from "./atoms"

/** Two sessions change one data set. Each chart adds its own version to the
 *  data set it shares, so a session whose copy is older than the server's
 *  must never save over it: the other session's versions would be dropped
 *  from the body and their rows deleted by the metadata's purge.
 *
 *  "This session" is a real store over the real HTTP adapter. "The other
 *  session" is a second adapter writing to the same (fake) server. */

const ID = "ds-shared"

const version = (id: string): DatasetVersion => ({
	id,
	filename: `${id}.csv`,
	rows: [{ a: id }],
	createdAt: 0,
	scoped: true,
})

const adding =
	(id: string) =>
	(d: Dataset): Dataset => ({
		...d,
		versions: [...d.versions, version(id)],
		latestVersionId: id,
	})

let server: ReturnType<typeof installFakeDatasetServer>
let store: ReturnType<typeof createStore>
let other: StorageContentAdapter

/** The other session saves a version of its own, made from the server's
 *  current copy. */
const otherSessionAdds = async (id: string): Promise<void> => {
	const current = await other.loadDataset(ID)
	if (!current) throw new Error("no data set to add to")
	await other.saveDatasets({ [ID]: adding(id)(current) })
}

const versionIds = (dataset: Dataset | null | undefined): string[] =>
	(dataset?.versions ?? []).map((v) => v.id)

/** Every save and catch-up this session started has finished. */
const settled = async (expected: string[]): Promise<void> => {
	await vi.waitFor(() => {
		expect(server.listedVersionIds(ID)).toEqual(expected)
	})
}

beforeEach(async () => {
	server = installFakeDatasetServer()
	other = createHttpStorageAdapter()
	await other.saveDatasets({
		[ID]: buildDataset({ id: ID, fields: [], versions: [version("v1")] }),
	})
	setStorageAdapter(createHttpStorageAdapter())
	store = createStore()
})

afterEach(() => {
	setStorageAdapter(localStorageAdapter)
	vi.unstubAllGlobals()
})

describe("two sessions adding versions to one data set", () => {
	it("keeps both when this session's copy is older than the server's", async () => {
		// This session reads the data set (and holds it from here on).
		expect(await store.set(mutateDatasetBodyAtom, ID, adding("vMine1"))).toBe(true)
		await settled(["v1", "vMine1"])

		// Later, the other session adds a version. This session's copy in
		// memory now lacks it.
		await otherSessionAdds("vTheirs")
		expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(["v1", "vMine1"])

		// This session adds another: on the server's copy, not its own.
		expect(await store.set(mutateDatasetBodyAtom, ID, adding("vMine2"))).toBe(true)
		const all = ["v1", "vMine1", "vTheirs", "vMine2"]
		expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(all)
		await settled(all)
		expect(versionIds(server.body(ID))).toEqual(all)
		expect(server.storedVersionIds(ID)).toEqual([...all].sort())
		// Nothing was refused and sent again, because the read came first:
		// one body write per save (the first copy, then the three additions).
		expect(server.requests.filter((r) => r === `PUT /api/datasets/${ID}`)).toHaveLength(4)
	})

	it("asks only whether the data set changed when it has not", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("vMine1"))
		await settled(["v1", "vMine1"])
		server.requests.length = 0
		await store.set(mutateDatasetBodyAtom, ID, adding("vMine2"))
		await settled(["v1", "vMine1", "vMine2"])
		// One conditional read (a 304), then the save.
		expect(server.requests).toEqual([
			`GET /api/datasets/${ID}`,
			`PUT /api/datasets/${ID}`,
			`PUT /api/datasets/${ID}/versions/vMine2`,
			`PUT /api/datasets/${ID}/meta`,
		])
	})

	it("keeps both when the other session's save lands between this one's read and write", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("vMine1"))
		await settled(["v1", "vMine1"])

		// The other session's whole save lands just as this session's body
		// PUT reaches the server.
		let raced = false
		server.hooks.before = async (method, path) => {
			if (raced || method !== "PUT" || path !== `/api/datasets/${ID}`) return
			raced = true
			await otherSessionAdds("vTheirs")
		}
		expect(await store.set(mutateDatasetBodyAtom, ID, adding("vMine2"))).toBe(true)
		// In memory at once, as ever.
		expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(["v1", "vMine1", "vMine2"])

		// The server refuses the save, and this session makes its change
		// again on what the server holds.
		const all = ["v1", "vMine1", "vTheirs", "vMine2"]
		await settled(all)
		expect(versionIds(server.body(ID))).toEqual(all)
		expect(server.storedVersionIds(ID)).toEqual([...all].sort())
		expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(all)
	})

	it("makes every change not yet saved again, in order, after a refusal", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("vMine1"))
		await settled(["v1", "vMine1"])

		let raced = false
		server.hooks.before = async (method, path) => {
			if (raced || method !== "PUT" || path !== `/api/datasets/${ID}`) return
			raced = true
			await otherSessionAdds("vTheirs")
		}
		// Two changes in a row; the second is made before the first's save
		// comes back refused.
		const first = store.set(mutateDatasetBodyAtom, ID, adding("vMine2"))
		const second = store.set(mutateDatasetBodyAtom, ID, (d) => ({ ...d, name: "Renamed" }))
		expect(await first).toBe(true)
		expect(await second).toBe(true)

		const all = ["v1", "vMine1", "vTheirs", "vMine2"]
		await settled(all)
		await vi.waitFor(() => expect(server.body(ID)?.name).toBe("Renamed"))
		expect(versionIds(server.body(ID))).toEqual(all)
		expect(server.storedVersionIds(ID)).toEqual([...all].sort())
	})

	it("a refused save writes nothing", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("vMine1"))
		await settled(["v1", "vMine1"])
		const mine = createHttpStorageAdapter()
		const copy = await mine.loadDataset(ID)
		if (!copy) throw new Error("no data set")
		await otherSessionAdds("vTheirs")

		await expect(mine.saveDatasets({ [ID]: adding("vLate")(copy) })).rejects.toMatchObject({
			name: "DatasetConflictError",
			datasetIds: [ID],
		})
		expect(versionIds(server.body(ID))).toEqual(["v1", "vMine1", "vTheirs"])
		expect(server.listedVersionIds(ID)).toEqual(["v1", "vMine1", "vTheirs"])
		expect(server.storedVersionIds(ID)).toEqual(["v1", "vMine1", "vTheirs"])
		// Sending the same copy again is refused again: the tag did not move.
		await expect(mine.saveDatasets({ [ID]: adding("vLate")(copy) })).rejects.toMatchObject({
			name: "DatasetConflictError",
		})
	})
})
