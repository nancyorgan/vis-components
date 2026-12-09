import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { createStore } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
	startRealDatasetServer,
	type RealDatasetServer,
} from "../../../testSupport/realDatasetServer"
import { buildDataset } from "../../../testSupport/fixtures"
import { localStorageAdapter, type StorageContentAdapter } from "../lib/storage/adapter"
import { createHttpStorageAdapter } from "../lib/storage/httpAdapter"
import { getStorageAdapter, setStorageAdapter } from "../lib/storage/registry"
import type { Dataset, DatasetVersion } from "../lib/types"
import {
	addNewDatasetsAtom,
	datasetIndexAtom,
	datasetSaveProblemsAtom,
	dismissDeletedDatasetProblemsAtom,
	loadedDatasetsAtom,
	mutateDatasetBodyAtom,
	retryDatasetSaveAtom,
} from "./atoms"

/** Two sessions change one data set. Each chart adds its own version to the
 *  data set it shares, so a session whose copy is older than the server's
 *  must never save over it: the other session's versions would be dropped
 *  from the body and their rows deleted by the metadata's purge.
 *
 *  "This session" is a real store over the real HTTP adapter. "The other
 *  session" is a second adapter. Both write to the REAL server handler
 *  (`startRealDatasetServer`), so its checks are the ones that answer. */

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

let server: RealDatasetServer
let store: ReturnType<typeof createStore>
let other: StorageContentAdapter

/** The other session saves a version of its own, made from the server's
 *  current copy. */
const otherSessionAdds = async (id: string): Promise<void> => {
	const current = await other.loadDataset(ID)
	if (!current) throw new Error("no data set to add to")
	await other.saveDatasets({ [ID]: adding(id)(current) }, { [ID]: current })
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
	server = await startRealDatasetServer()
	other = createHttpStorageAdapter()
	await other.saveDatasets({
		[ID]: buildDataset({ id: ID, fields: [], versions: [version("v1")] }),
	})
	setStorageAdapter(createHttpStorageAdapter())
	store = createStore()
})

afterEach(async () => {
	setStorageAdapter(localStorageAdapter)
	await server.close()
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
		expect(versionIds(await server.body(ID))).toEqual(all)
		expect(server.storedVersionIds(ID)).toEqual([...all].sort())
		// Nothing was refused and sent again, because the read came first:
		// one body write per save (the first copy, then the three additions).
		expect(server.requests.filter((r) => r === `PUT /api/datasets/${ID}`)).toHaveLength(4)
	})

	it("asks only whether the data set changed when it has not", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("vMine1"))
		await settled(["v1", "vMine1"])
		// The server holds it; wait for the save's answer too, or the next
		// change finds that save still on its way and asks nothing.
		await vi.waitFor(() => {
			const held = store.get(loadedDatasetsAtom)[ID]
			expect(held && getStorageAdapter().isDatasetSaved?.(held)).toBe(true)
		})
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

	it("holds on to no earlier copy of the data set once later edits are saved", async () => {
		const earlier: WeakRef<Dataset>[] = []
		for (let i = 1; i <= 6; i++) {
			await store.set(mutateDatasetBodyAtom, ID, adding(`e${i}`), { stored: true })
			const held = store.get(loadedDatasetsAtom)[ID]
			if (held) earlier.push(new WeakRef(held))
		}
		const current = earlier.pop()
		setFlagsFromString("--expose-gc")
		const gc = runInNewContext("gc") as () => void
		for (let i = 0; i < 3; i++) {
			await new Promise((resolve) => setTimeout(resolve, 0))
			gc()
		}
		// Neither the store's records of each change nor the adapter's
		// bookkeeping keeps a copy alive once a later one is stored.
		expect(earlier.map((ref) => ref.deref() !== undefined)).toEqual(earlier.map(() => false))
		expect(current?.deref()).toBe(store.get(loadedDatasetsAtom)[ID])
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
		expect(versionIds(await server.body(ID))).toEqual(all)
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
		await vi.waitFor(async () => expect((await server.body(ID))?.name).toBe("Renamed"))
		expect(versionIds(await server.body(ID))).toEqual(all)
		expect(server.storedVersionIds(ID)).toEqual([...all].sort())
	})

	it("a refused save writes nothing", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("vMine1"))
		await settled(["v1", "vMine1"])
		const mine = createHttpStorageAdapter()
		const copy = await mine.loadDataset(ID)
		if (!copy) throw new Error("no data set")
		await otherSessionAdds("vTheirs")

		const late = adding("vLate")(copy)
		await expect(mine.saveDatasets({ [ID]: late }, { [ID]: copy })).rejects.toMatchObject({
			name: "DatasetConflictError",
			datasetIds: [ID],
		})
		expect(versionIds(await server.body(ID))).toEqual(["v1", "vMine1", "vTheirs"])
		expect(server.listedVersionIds(ID)).toEqual(["v1", "vMine1", "vTheirs"])
		expect(server.storedVersionIds(ID)).toEqual(["v1", "vMine1", "vTheirs"])
		// Sending the same copy again is refused again: the tag did not move.
		await expect(mine.saveDatasets({ [ID]: late }, { [ID]: copy })).rejects.toMatchObject({
			name: "DatasetConflictError",
		})
		// A copy that cannot say what it was made from is refused too.
		await expect(mine.saveDatasets({ [ID]: adding("vLate")(copy) })).rejects.toMatchObject({
			name: "DatasetConflictError",
		})
		expect(versionIds(await server.body(ID))).toEqual(["v1", "vMine1", "vTheirs"])
	})
})

/** Remove versions, as "Delete unused versions" does. */
const removing =
	(...ids: string[]) =>
	(d: Dataset): Dataset => ({
		...d,
		versions: d.versions.filter((v) => !ids.includes(v.id)),
		latestVersionId: d.versions.filter((v) => !ids.includes(v.id)).at(-1)?.id ?? "",
	})

describe("the cases the second review found", () => {
	it("names the copy it holds after a separate whole-body read", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("first"))
		await settled(["v1", "first"])
		await otherSessionAdds("theirs")
		// A whole-body read that never reaches the store's memory.
		await getStorageAdapter().loadDataset(ID)
		await store.set(mutateDatasetBodyAtom, ID, adding("second"))
		await settled(["v1", "first", "theirs", "second"])
		expect(versionIds(await server.body(ID))).toEqual(["v1", "first", "theirs", "second"])
	})

	it("stores each version once when another edit lands before the metadata save", async () => {
		let intervened = false
		server.hooks.before = async (method, path) => {
			if (intervened || method !== "PUT" || path !== `/api/datasets/${ID}/meta`) return
			intervened = true
			await otherSessionAdds("theirs")
		}
		await store.set(mutateDatasetBodyAtom, ID, adding("mine"))
		await settled(["v1", "mine", "theirs"])
		expect(versionIds(await server.body(ID))).toEqual(["v1", "mine", "theirs"])
		// The other session's metadata is what `settled` saw land; this
		// session's catch-up (the read of their copy) can still be on its way.
		await vi.waitFor(() =>
			expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(["v1", "mine", "theirs"])
		)
		expect(server.storedVersionIds(ID)).toEqual(["mine", "theirs", "v1"])
	})

	it("refuses a copy of unknown origin, and reads it again before a change", async () => {
		// What a library import used to do: put a whole-corpus read into
		// memory. Such a copy cannot name the stored body it came from.
		const corpus = await getStorageAdapter().snapshot.datasets()
		await expect(store.set(loadedDatasetsAtom, corpus)).rejects.toMatchObject({
			name: "DatasetConflictError",
		})
		expect(versionIds(await server.body(ID))).toEqual(["v1"])
		await otherSessionAdds("theirs")
		await store.set(mutateDatasetBodyAtom, ID, adding("mine"))
		await settled(["v1", "theirs", "mine"])
		expect(versionIds(await server.body(ID))).toEqual(["v1", "theirs", "mine"])
	})

	it("does not delete a version another person just attached to a chart", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("spare"))
		await settled(["v1", "spare"])
		// Attaching writes only the chart: the data set does not change, so
		// this session's copy is current and its tag still matches.
		await server.putVisual({ id: "vs-theirs", name: "Theirs", datasetId: ID, dataVersionIds: ["spare"] })

		await expect(
			store.set(mutateDatasetBodyAtom, ID, removing("spare"), { stored: true })
		).rejects.toMatchObject({ name: "DatasetInUseError" })

		// Nothing was removed anywhere, and the version is back in memory.
		expect(versionIds(await server.body(ID))).toEqual(["v1", "spare"])
		expect(server.listedVersionIds(ID)).toEqual(["v1", "spare"])
		expect(server.storedVersionIds(ID)).toEqual(["spare", "v1"])
		await vi.waitFor(() =>
			expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(["v1", "spare"])
		)
		// A version nothing holds still goes.
		await store.set(mutateDatasetBodyAtom, ID, adding("unused"))
		await settled(["v1", "spare", "unused"])
		await store.set(mutateDatasetBodyAtom, ID, removing("unused"), { stored: true })
		expect(versionIds(await server.body(ID))).toEqual(["v1", "spare"])
		expect(server.storedVersionIds(ID)).toEqual(["spare", "v1"])
	})

	it("does not delete a version a chart takes up while the removal's save is on its way", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("spare"))
		await settled(["v1", "spare"])
		// The removal's version DELETE is accepted (nothing holds `spare`
		// yet); another person's chart takes it up before the body arrives.
		let attached = false
		server.hooks.before = async (method, path) => {
			if (attached || method !== "PUT" || path !== `/api/datasets/${ID}`) return
			attached = true
			expect(server.requests).toContain(`DELETE /api/datasets/${ID}/versions/spare`)
			await server.putVisual({
				id: "vs-theirs",
				name: "Theirs",
				datasetId: ID,
				dataVersionIds: ["spare"],
			})
		}
		await expect(
			store.set(mutateDatasetBodyAtom, ID, removing("spare"), { stored: true })
		).rejects.toMatchObject({ name: "DatasetInUseError", versionIds: ["spare"] })
		expect(attached).toBe(true)
		// Nothing was removed anywhere; their chart still holds it.
		expect(versionIds(await server.body(ID))).toEqual(["v1", "spare"])
		expect(server.listedVersionIds(ID)).toEqual(["v1", "spare"])
		expect(server.storedVersionIds(ID)).toEqual(["spare", "v1"])
		const theirs = (await (await fetch("/api/visuals/vs-theirs")).json()) as {
			dataVersionIds: string[]
		}
		expect(theirs.dataVersionIds).toEqual(["spare"])
		await vi.waitFor(() =>
			expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(["v1", "spare"])
		)
	})

	it("a removal the server cannot check is taken back, and its caller told so, not that it is in use", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("spare"), { stored: true })
		// The other session's save is cut off after its body: no metadata.
		let metaDown = true
		server.hooks.before = (method, path) => {
			if (metaDown && method === "PUT" && path === `/api/datasets/${ID}/meta`) {
				throw new TypeError("Failed to fetch")
			}
		}
		const theirs = await other.loadDataset(ID)
		if (!theirs) throw new Error("no data set")
		await other
			.saveDatasets({ [ID]: { ...theirs, name: "Theirs" } }, { [ID]: theirs })
			.catch(() => undefined)
		metaDown = false
		expect(server.listedVersionIds(ID)).toBeNull()
		// A chart with no list of its own is on the data set.
		await server.putVisual({ id: "vs-nolist", name: "No list", datasetId: ID })
		await expect(
			store.set(mutateDatasetBodyAtom, ID, removing("spare"), { stored: true })
		).rejects.toMatchObject({ name: "DatasetUncheckedError", versionIds: ["spare"] })
		expect(versionIds(await server.body(ID))).toEqual(["v1", "spare"])
		expect(server.storedVersionIds(ID)).toEqual(["spare", "v1"])
		await vi.waitFor(() =>
			expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(["v1", "spare"])
		)
	})

	it("a removal refused in part keeps every version's rows, and the rest still goes", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("spare"))
		await store.set(mutateDatasetBodyAtom, ID, adding("unused"))
		await settled(["v1", "spare", "unused"])
		await server.putVisual({ id: "vs-theirs", name: "Theirs", datasetId: ID, dataVersionIds: ["spare"] })
		// One change removes both: one of its deletes is accepted, the other
		// refused, and the save stops. The accepted one removed no rows.
		let rowsAfterRefusal: string[] | null = null
		server.hooks.before = (method, path) => {
			if (rowsAfterRefusal === null && method === "GET" && path === `/api/datasets/${ID}`) {
				rowsAfterRefusal = server.storedVersionIds(ID)
			}
		}
		await expect(
			store.set(mutateDatasetBodyAtom, ID, removing("spare", "unused"), { stored: true })
		).rejects.toMatchObject({ name: "DatasetInUseError", versionIds: ["spare"] })
		expect(rowsAfterRefusal).toEqual(["spare", "unused", "v1"])
		expect(versionIds(await server.body(ID))).toEqual(["v1", "spare", "unused"])
		expect(server.storedVersionIds(ID)).toEqual(["spare", "unused", "v1"])
		// Made again without the refused part, the unused version goes.
		await store.set(mutateDatasetBodyAtom, ID, removing("unused"), { stored: true })
		expect(versionIds(await server.body(ID))).toEqual(["v1", "spare"])
		expect(server.storedVersionIds(ID)).toEqual(["spare", "v1"])
	})

	it("takes back only the refused removal when another removal is saved with it", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("spare"))
		await store.set(mutateDatasetBodyAtom, ID, adding("unused"))
		await settled(["v1", "spare", "unused"])
		await server.putVisual({ id: "vs-theirs", name: "Theirs", datasetId: ID, dataVersionIds: ["spare"] })
		// The other session saves just before this session's first body
		// write, so both removals are refused and made again in ONE save.
		let raced = false
		server.hooks.before = async (method, path) => {
			if (raced || method !== "PUT" || path !== `/api/datasets/${ID}`) return
			raced = true
			await otherSessionAdds("theirs")
		}
		const unusedGone = store.set(mutateDatasetBodyAtom, ID, removing("unused"), { stored: true })
		const spareGone = store.set(mutateDatasetBodyAtom, ID, removing("spare"), { stored: true })

		// Only the removal of the version a chart holds is refused, and only
		// its caller hears of it; the other removal is stored.
		await expect(spareGone).rejects.toMatchObject({
			name: "DatasetInUseError",
			versionIds: ["spare"],
		})
		await expect(unusedGone).resolves.toBe(true)
		const left = ["v1", "spare", "theirs"]
		expect(versionIds(await server.body(ID))).toEqual(left)
		await settled(left)
		expect(server.storedVersionIds(ID)).toEqual(["spare", "theirs", "v1"])
		await vi.waitFor(() => expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(left))
	})

	describe("one save carrying two data sets answers each on its own", () => {
		const Y = "ds-other"

		/** Data set Y, changed in this tab but not saved (a write failed),
		 *  then changed by someone else: every later save of ANY data set
		 *  sends this tab's Y again, and the server refuses it (412). */
		const unsavedY = async (): Promise<void> => {
			await other.saveDatasets({
				[Y]: buildDataset({ id: Y, name: "Y", fields: [], versions: [version("y1")] }),
			})
			let failing = true
			server.hooks.before = (method, path) => {
				if (failing && method === "PUT" && path === `/api/datasets/${Y}`) {
					throw new TypeError("Failed to fetch")
				}
			}
			const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
			await store.set(mutateDatasetBodyAtom, Y, adding("yMine"), { stored: true }).catch(() => undefined)
			quiet.mockRestore()
			expect(store.get(datasetSaveProblemsAtom)[Y]).toMatchObject({ kind: "error" })
			failing = false
			server.hooks.before = undefined
			const current = await other.loadDataset(Y)
			if (!current) throw new Error("no Y")
			await other.saveDatasets({ [Y]: adding("yTheirs")(current) }, { [Y]: current })
		}

		it("a refused removal of X is answered though Y's save was refused as older", async () => {
			await store.set(mutateDatasetBodyAtom, ID, adding("spare"))
			await settled(["v1", "spare"])
			await unsavedY()
			await server.putVisual({ id: "vs-theirs", name: "Theirs", datasetId: ID, dataVersionIds: ["spare"] })

			const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
			await expect(
				store.set(mutateDatasetBodyAtom, ID, removing("spare"), { stored: true })
			).rejects.toMatchObject({ name: "DatasetInUseError", versionIds: ["spare"] })
			await vi.waitFor(() =>
				expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(["v1", "spare"])
			)
			// Y was caught up on its own: its change made again on their copy.
			await vi.waitFor(async () =>
				expect(versionIds(await server.body(Y))).toEqual(["y1", "yTheirs", "yMine"])
			)
			await vi.waitFor(() => expect(store.get(datasetSaveProblemsAtom)).toEqual({}))
			quiet.mockRestore()
			expect(versionIds(await server.body(ID))).toEqual(["v1", "spare"])
		})

		it("a failed save of X is shown though Y's save was refused as older", async () => {
			await store.set(mutateDatasetBodyAtom, ID, adding("first"))
			await settled(["v1", "first"])
			await unsavedY()
			server.hooks.before = (method, path) => {
				if (method === "PUT" && path === `/api/datasets/${ID}`) throw new TypeError("Failed to fetch")
			}
			const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
			await expect(
				store.set(mutateDatasetBodyAtom, ID, adding("mine"), { stored: true })
			).rejects.toThrow(/Failed to fetch/)
			expect(store.get(datasetSaveProblemsAtom)[ID]).toEqual({ kind: "error", reason: "unreachable" })
			await vi.waitFor(async () =>
				expect(versionIds(await server.body(Y))).toEqual(["y1", "yTheirs", "yMine"])
			)
			await vi.waitFor(() => expect(store.get(datasetSaveProblemsAtom)[Y]).toBeUndefined())
			quiet.mockRestore()
			expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(["v1", "first", "mine"])
		})
	})

	it("drops a change to a data set someone else deleted, says so, and forgets the data set", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("mine1"))
		await settled(["v1", "mine1"])
		const name = store.get(loadedDatasetsAtom)[ID]?.name
		// The other session deletes it (nothing uses it).
		await other.loadDataset(ID)
		expect(await other.deleteDatasets([ID])).toEqual({ [ID]: "deleted" })

		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		await expect(
			store.set(mutateDatasetBodyAtom, ID, adding("mine2"), { stored: true })
		).rejects.toMatchObject({ name: "DatasetGoneError" })
		expect(store.get(datasetSaveProblemsAtom)[ID]).toEqual({ kind: "deleted", name })
		expect(store.get(loadedDatasetsAtom)[ID]).toBeUndefined()
		expect(store.get(datasetIndexAtom)[ID]).toBeUndefined()
		// Nothing brought it back.
		expect(await server.body(ID)).toBeNull()

		// Try again has nothing to do; Dismiss clears it.
		const before = server.requests.length
		await store.set(retryDatasetSaveAtom, ID)
		expect(server.requests.length).toBe(before)
		store.set(dismissDeletedDatasetProblemsAtom)
		quiet.mockRestore()
		expect(store.get(datasetSaveProblemsAtom)).toEqual({})
		expect(await server.body(ID)).toBeNull()
	})

	it("flags a new data set whose first save failed, and Try again saves it", async () => {
		let down = true
		server.hooks.before = (method, path) => {
			if (down && method === "PUT" && path.startsWith("/api/datasets/ds-new")) {
				throw new TypeError("Failed to fetch")
			}
		}
		const fresh = buildDataset({ id: "ds-new", name: "New", fields: [], versions: [version("n1")] })
		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		await expect(store.set(addNewDatasetsAtom, [fresh])).rejects.toThrow(/Failed to fetch/)
		await vi.waitFor(() =>
			expect(store.get(datasetSaveProblemsAtom)["ds-new"]).toEqual({
				kind: "error",
				reason: "unreachable",
			})
		)
		// Still down: the flag stays.
		await expect(store.set(retryDatasetSaveAtom, "ds-new")).rejects.toThrow(/Failed to fetch/)
		expect(store.get(datasetSaveProblemsAtom)["ds-new"]).toMatchObject({ kind: "error" })
		expect(await server.body("ds-new")).toBeNull()

		down = false
		await store.set(retryDatasetSaveAtom, "ds-new")
		quiet.mockRestore()
		expect(versionIds(await server.body("ds-new"))).toEqual(["n1"])
		expect(server.listedVersionIds("ds-new")).toEqual(["n1"])
		await vi.waitFor(() => expect(store.get(datasetSaveProblemsAtom)["ds-new"]).toBeUndefined())
	})

	it("flags a change it could not save, and saves it on a retry", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("first"))
		await settled(["v1", "first"])
		// Someone else saves just before every body write of this session.
		let others = 0
		let busy = false
		server.hooks.before = async (method, path) => {
			if (busy || others >= 20 || method !== "PUT" || path !== `/api/datasets/${ID}`) return
			busy = true
			await otherSessionAdds(`theirs${++others}`)
			busy = false
		}
		await store.set(mutateDatasetBodyAtom, ID, adding("mine"))
		await vi.waitFor(() =>
			expect(store.get(datasetSaveProblemsAtom)[ID]).toEqual({ kind: "conflict" })
		)
		expect(versionIds(await server.body(ID))).not.toContain("mine")

		// The other person stops; the retry lands the change on their copy.
		others = 20
		await store.set(retryDatasetSaveAtom, ID)
		expect(versionIds(await server.body(ID))).toContain("mine")
		expect(store.get(datasetSaveProblemsAtom)[ID]).toBeUndefined()
		const stored = versionIds(await server.body(ID))
		expect(new Set(stored).size).toBe(stored.length)
	})

	it("a save whose body landed and whose metadata did not ends with the metadata written", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("first"))
		await settled(["v1", "first"])
		let metaDown = true
		server.hooks.before = (method, path) => {
			if (metaDown && method === "PUT" && path === `/api/datasets/${ID}/meta`) {
				throw new TypeError("Failed to fetch")
			}
		}
		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		// The change is stored once its body is: a caller waiting for that
		// hears so, and the page says the save did not finish.
		await expect(
			store.set(mutateDatasetBodyAtom, ID, adding("mine"), { stored: true })
		).resolves.toBe(true)
		expect(store.get(datasetSaveProblemsAtom)[ID]).toEqual({
			kind: "error",
			reason: "unreachable",
			bodyStored: true,
		})
		// The body is stored; its metadata is not.
		expect(versionIds(await server.body(ID))).toEqual(["v1", "first", "mine"])
		expect(server.listedVersionIds(ID)).toBeNull()

		// Try again reads the stored copy, which is this tab's own: nothing
		// is left to make again, but the save is not finished until the
		// metadata is written.
		metaDown = false
		await store.set(retryDatasetSaveAtom, ID)
		quiet.mockRestore()
		await vi.waitFor(() => expect(store.get(datasetSaveProblemsAtom)[ID]).toBeUndefined())
		expect(server.listedVersionIds(ID)).toEqual(["v1", "first", "mine"])
		expect(server.storedVersionIds(ID)).toEqual(["first", "mine", "v1"])
		expect(versionIds(await server.body(ID))).toEqual(["v1", "first", "mine"])
	})

	it("a Try again whose read fails still says the change is stored", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("first"), { stored: true })
		let down: "meta" | "reads" | null = "meta"
		server.hooks.before = (method, path) => {
			if (down === "meta" && method === "PUT" && path === `/api/datasets/${ID}/meta`) {
				throw new TypeError("Failed to fetch")
			}
			if (down === "reads" && method === "GET" && path === `/api/datasets/${ID}`) {
				throw new TypeError("Failed to fetch")
			}
		}
		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		await store.set(mutateDatasetBodyAtom, ID, adding("mine"), { stored: true })
		const partly = { kind: "error", reason: "unreachable", bodyStored: true }
		expect(store.get(datasetSaveProblemsAtom)[ID]).toEqual(partly)
		down = "reads"
		await expect(store.set(retryDatasetSaveAtom, ID)).rejects.toThrow(/Failed to fetch/)
		// The read stored nothing and lost nothing: a reload still keeps it.
		expect(store.get(datasetSaveProblemsAtom)[ID]).toEqual(partly)
		down = null
		await store.set(retryDatasetSaveAtom, ID)
		quiet.mockRestore()
		await vi.waitFor(() => expect(store.get(datasetSaveProblemsAtom)[ID]).toBeUndefined())
		expect(server.listedVersionIds(ID)).toEqual(["v1", "first", "mine"])
	})

	it("a change whose body landed is not made again over someone else's later edit", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("first"), { stored: true })
		// This tab renames the data set: its body lands, its metadata does not.
		let metaDown = true
		server.hooks.before = (method, path) => {
			if (metaDown && method === "PUT" && path === `/api/datasets/${ID}/meta`) {
				throw new TypeError("Failed to fetch")
			}
		}
		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		await store.set(mutateDatasetBodyAtom, ID, (d) => ({ ...d, name: "A's name" }))
		await vi.waitFor(() =>
			expect(store.get(datasetSaveProblemsAtom)[ID]).toEqual({
				kind: "error",
				reason: "unreachable",
				bodyStored: true,
			})
		)
		expect((await server.body(ID))?.name).toBe("A's name")
		// The other person reads it, sees this tab's name, and renames it.
		metaDown = false
		const theirs = await other.loadDataset(ID)
		if (!theirs) throw new Error("no data set")
		expect(theirs.name).toBe("A's name")
		await other.saveDatasets({ [ID]: { ...theirs, name: "B's name" } }, { [ID]: theirs })

		// Try again: the rename is stored already, and theirs came after it.
		server.requests.length = 0
		await store.set(retryDatasetSaveAtom, ID)
		quiet.mockRestore()
		await vi.waitFor(() => expect(store.get(datasetSaveProblemsAtom)[ID]).toBeUndefined())
		expect((await server.body(ID))?.name).toBe("B's name")
		expect(store.get(loadedDatasetsAtom)[ID]?.name).toBe("B's name")
		expect(server.listedVersionIds(ID)).toEqual(["v1", "first"])
		// One read, and nothing sent: their save wrote its own metadata.
		expect(server.requests).toEqual([`GET /api/datasets/${ID}`])
	})

	it("of a run of changes, makes again only those whose body never landed", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("first"), { stored: true })
		// The rename's body lands and its metadata does not; the next change
		// (a version) is cut off before its body.
		let down: "meta" | "all" | null = "meta"
		server.hooks.before = (method, path) => {
			if (down === null || method !== "PUT" || !path.startsWith(`/api/datasets/${ID}`)) return
			if (down === "all" || path === `/api/datasets/${ID}/meta`) {
				down = "all"
				throw new TypeError("Failed to fetch")
			}
		}
		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		await store.set(mutateDatasetBodyAtom, ID, (d) => ({ ...d, name: "A's name" }))
		await vi.waitFor(() =>
			expect(store.get(datasetSaveProblemsAtom)[ID]).toMatchObject({ bodyStored: true })
		)
		await store.set(mutateDatasetBodyAtom, ID, adding("mine"))
		await vi.waitFor(() =>
			expect(store.get(datasetSaveProblemsAtom)[ID]).toEqual({ kind: "error", reason: "unreachable" })
		)
		// The other person renames it over this tab's stored rename.
		down = null
		const theirs = await other.loadDataset(ID)
		if (!theirs) throw new Error("no data set")
		expect(theirs.name).toBe("A's name")
		await other.saveDatasets({ [ID]: { ...theirs, name: "B's name" } }, { [ID]: theirs })

		await store.set(retryDatasetSaveAtom, ID)
		quiet.mockRestore()
		await vi.waitFor(() => expect(store.get(datasetSaveProblemsAtom)[ID]).toBeUndefined())
		// Their name stays; the version whose body never landed is made again.
		await vi.waitFor(() => expect(server.listedVersionIds(ID)).toEqual(["v1", "first", "mine"]))
		expect((await server.body(ID))?.name).toBe("B's name")
		expect(store.get(loadedDatasetsAtom)[ID]?.name).toBe("B's name")
		expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(["v1", "first", "mine"])
	})

	it("finishes a save whose body a retrying proxy sent twice, though the second was refused", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("first"), { stored: true })
		// The proxy sends this tab's body on, the body lands, and its retry
		// of the same request is what this tab hears: a 412.
		let replayed = false
		server.hooks.before = async (method, path, init) => {
			if (replayed || method !== "PUT" || path !== `/api/datasets/${ID}`) return
			replayed = true
			expect((await server.sendDirect(path, init)).status).toBe(204)
		}
		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		server.statuses.length = 0
		await store.set(mutateDatasetBodyAtom, ID, adding("mine"))
		await vi.waitFor(() => expect(server.listedVersionIds(ID)).toEqual(["v1", "first", "mine"]))
		quiet.mockRestore()
		expect(server.storedVersionIds(ID)).toEqual(["first", "mine", "v1"])
		await vi.waitFor(() => {
			const held = store.get(loadedDatasetsAtom)[ID]
			expect(held && getStorageAdapter().isDatasetSaved?.(held)).toBe(true)
		})
		expect(store.get(datasetSaveProblemsAtom)).toEqual({})
		// The refusal, a read that finds this tab's own body stored without
		// its metadata, and the rest of the save: never the body again.
		expect(server.statuses.filter((s) => !s.request.startsWith("GET")).map((s) => s.request)).toEqual([
			`PUT /api/datasets/${ID}`,
			`PUT /api/datasets/${ID}/versions/mine`,
			`PUT /api/datasets/${ID}/meta`,
		])
		expect(server.statuses.find((s) => s.request === `PUT /api/datasets/${ID}`)?.status).toBe(412)
	})

	it("Try again clears the flag once memory is the stored copy, even with nothing left to save", async () => {
		await store.set(mutateDatasetBodyAtom, ID, adding("spare"))
		await settled(["v1", "spare"])
		await server.putVisual({ id: "vs-theirs", name: "Theirs", datasetId: ID, dataVersionIds: ["spare"] })
		// The removal is refused and taken back, and the read that should
		// put the stored copy back in memory fails: memory still lacks the
		// version, and the data set is flagged.
		let readsFail = false
		server.hooks.before = (method, path) => {
			if (method === "DELETE" && path === `/api/datasets/${ID}/versions/spare`) readsFail = true
			if (readsFail && method === "GET" && path === `/api/datasets/${ID}`) {
				throw new Error("offline")
			}
		}
		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		await expect(
			store.set(mutateDatasetBodyAtom, ID, removing("spare"), { stored: true })
		).rejects.toMatchObject({ name: "DatasetInUseError" })
		await vi.waitFor(() =>
			expect(store.get(datasetSaveProblemsAtom)[ID]).toEqual({ kind: "error", reason: "unknown" })
		)
		expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(["v1"])

		// Still offline: the flag stays.
		await expect(store.set(retryDatasetSaveAtom, ID)).rejects.toThrow(/offline/)
		expect(store.get(datasetSaveProblemsAtom)[ID]).toEqual({ kind: "error", reason: "unknown" })

		// Back: the stored copy is read, there is nothing to make again, and
		// the flag goes.
		readsFail = false
		await store.set(retryDatasetSaveAtom, ID)
		quiet.mockRestore()
		expect(versionIds(store.get(loadedDatasetsAtom)[ID])).toEqual(["v1", "spare"])
		expect(store.get(datasetSaveProblemsAtom)[ID]).toBeUndefined()
		expect(versionIds(await server.body(ID))).toEqual(["v1", "spare"])
	})
})

/** "Not stored yet" is only this tab's guess about a data set it created.
 *  The moment the server answers a save that named no copy with 428 or 412,
 *  the data set IS stored: the tab reads the server's copy and makes its
 *  unsaved changes again on it, like any other catch-up. */
describe("a new data set the server turns out to hold", () => {
	const NEW = "ds-new"
	const fresh = (): Dataset =>
		buildDataset({ id: NEW, name: "New", fields: [], versions: [version("n1")] })
	/** The answer to the first body PUT of `NEW` never comes back, though
	 *  the server stored it. */
	const loseFirstBodyAnswer = (): void => {
		let lost = false
		server.hooks.after = (method, path) => {
			if (!lost && method === "PUT" && path === `/api/datasets/${NEW}`) {
				lost = true
				throw new TypeError("Failed to fetch")
			}
		}
	}

	it("its first save landed though the answer was lost: Try again finds it stored and finishes it", async () => {
		loseFirstBodyAnswer()
		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		await expect(store.set(addNewDatasetsAtom, [fresh()])).rejects.toThrow(/Failed to fetch/)
		await vi.waitFor(() =>
			expect(store.get(datasetSaveProblemsAtom)[NEW]).toEqual({ kind: "error", reason: "unreachable" })
		)
		// The body is stored; nothing after it was sent.
		expect(versionIds(await server.body(NEW))).toEqual(["n1"])
		expect(server.listedVersionIds(NEW)).toBeNull()

		server.hooks.after = undefined
		await store.set(retryDatasetSaveAtom, NEW)
		quiet.mockRestore()
		await vi.waitFor(() => expect(store.get(datasetSaveProblemsAtom)[NEW]).toBeUndefined())
		// The read copy is this tab's: its rows and metadata are written,
		// and no body goes again.
		expect(server.listedVersionIds(NEW)).toEqual(["n1"])
		expect(server.storedVersionIds(NEW)).toEqual(["n1"])
		const bodyWrites = server.statuses.filter((s) => s.request === `PUT /api/datasets/${NEW}`)
		expect(bodyWrites.map((s) => s.status)).toEqual([204, 428])
		expect(versionIds(store.get(loadedDatasetsAtom)[NEW])).toEqual(["n1"])
	})

	it("an edit made while its first save was on its way survives that save's lost answer", async () => {
		loseFirstBodyAnswer()
		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		const created = store.set(addNewDatasetsAtom, [fresh()])
		created.catch(() => undefined)
		// Made at once, while the first save is still on its way.
		const edited = store.set(mutateDatasetBodyAtom, NEW, adding("n2"))
		expect(await edited).toBe(true)
		await expect(created).rejects.toThrow(/Failed to fetch/)
		// The edit is made again on the stored copy and lands.
		await vi.waitFor(async () => expect(versionIds(await server.body(NEW))).toEqual(["n1", "n2"]))
		await vi.waitFor(() => expect(server.listedVersionIds(NEW)).toEqual(["n1", "n2"]))
		await vi.waitFor(() => expect(store.get(datasetSaveProblemsAtom)[NEW]).toBeUndefined())
		// The next edit keeps it.
		await store.set(mutateDatasetBodyAtom, NEW, adding("n3"), { stored: true })
		quiet.mockRestore()
		expect(versionIds(await server.body(NEW))).toEqual(["n1", "n2", "n3"])
		expect(server.listedVersionIds(NEW)).toEqual(["n1", "n2", "n3"])
		expect(versionIds(store.get(loadedDatasetsAtom)[NEW])).toEqual(["n1", "n2", "n3"])
	})

	it("someone else saves it before this tab's queued edit lands: the edit is made on their copy", async () => {
		// The other person saves the new data set just before this tab's edit
		// reaches the server (its second body PUT).
		let bodies = 0
		server.hooks.before = async (method, path) => {
			if (method !== "PUT" || path !== `/api/datasets/${NEW}` || ++bodies !== 2) return
			const theirs = await other.loadDataset(NEW)
			if (!theirs) throw new Error("not stored yet")
			await other.saveDatasets({ [NEW]: adding("theirs")(theirs) }, { [NEW]: theirs })
		}
		const created = store.set(addNewDatasetsAtom, [fresh()])
		const edited = store.set(mutateDatasetBodyAtom, NEW, adding("n2"), { stored: true })
		await created
		await edited
		expect(versionIds(await server.body(NEW))).toEqual(["n1", "theirs", "n2"])
		expect(server.listedVersionIds(NEW)).toEqual(["n1", "theirs", "n2"])
		expect(store.get(datasetSaveProblemsAtom)).toEqual({})
		// Memory and server agree, and the next edit lands too.
		server.hooks.before = undefined
		await store.set(mutateDatasetBodyAtom, NEW, adding("n3"), { stored: true })
		expect(versionIds(await server.body(NEW))).toEqual(["n1", "theirs", "n2", "n3"])
		expect(versionIds(store.get(loadedDatasetsAtom)[NEW])).toEqual(["n1", "theirs", "n2", "n3"])
	})

	it("two tabs importing one bundle: the second finds the data set stored and holds the stored copy", async () => {
		// The first tab's import stored it (fixed ids, as a bundle carries).
		await other.saveDatasets({ [NEW]: fresh() })
		// This tab imports the same bundle a moment later.
		await expect(store.set(addNewDatasetsAtom, [fresh()])).resolves.toBeUndefined()
		expect(store.get(datasetSaveProblemsAtom)).toEqual({})
		const held = store.get(loadedDatasetsAtom)[NEW]
		expect(held && getStorageAdapter().isDatasetSaved?.(held)).toBe(true)
		// One refused body write, then nothing more: the copy read is the one
		// stored.
		expect(
			server.statuses.filter((s) => s.request === `PUT /api/datasets/${NEW}`).map((s) => s.status)
		).toEqual([204, 428])
		// And it can be edited from there.
		await store.set(mutateDatasetBodyAtom, NEW, adding("n2"), { stored: true })
		expect(versionIds(await server.body(NEW))).toEqual(["n1", "n2"])
	})
})
