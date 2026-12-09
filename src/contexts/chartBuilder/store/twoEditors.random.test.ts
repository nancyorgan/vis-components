import { createStore } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
	startRealDatasetServer,
	type RealDatasetServer,
} from "../../../testSupport/realDatasetServer"
import { buildDataset } from "../../../testSupport/fixtures"
import { localStorageAdapter } from "../lib/storage/adapter"
import { DatasetConflictError, DatasetInUseError } from "../lib/storage/datasetConflict"
import { createHttpStorageAdapter } from "../lib/storage/httpAdapter"
import { getStorageAdapter, setStorageAdapter } from "../lib/storage/registry"
import type { Dataset, DatasetVersion } from "../lib/types"
import {
	datasetSaveProblemsAtom,
	loadedDatasetsAtom,
	mutateDatasetBodyAtom,
	retryDatasetSaveAtom,
} from "./atoms"

/** Two editors change one shared data set at random, against the REAL
 *  server handler, with the second editor's saves landing at random points
 *  inside the first one's (between its read and its write, between the
 *  requests of one save). Whatever the order:
 *
 *   - every version either editor added, and nobody deleted, is stored,
 *     once (rule 1: no save overwrites another's; rule 2: no repeat);
 *   - the body, the metadata's list and the stored rows agree;
 *   - a version a chart holds is never deleted, though both editors keep
 *     trying (rule 3), and the refusal takes back that removal only: a
 *     removal of a version nobody holds, saved alongside it, still goes,
 *     and its caller is not told of a refusal that was not its own;
 *   - that includes a version B puts on a chart while A's removal of it is
 *     on its way (after A's version DELETE was accepted, before the body
 *     that drops it lands).
 *
 *  Editor A is the editor's own store over the HTTP adapter. Editor B is a
 *  second adapter doing what a second browser does: read, change, save,
 *  and on a refusal read again and make the change again. */

const HELD = "held"

const version = (id: string): DatasetVersion => ({
	id,
	filename: `${id}.csv`,
	rows: [{ a: id }],
	createdAt: 0,
	scoped: true,
})

const adding =
	(id: string) =>
	(d: Dataset): Dataset => ({ ...d, versions: [...d.versions, version(id)], latestVersionId: id })

const removing =
	(id: string) =>
	(d: Dataset): Dataset => {
		const versions = d.versions.filter((v) => v.id !== id)
		return { ...d, versions, latestVersionId: versions.at(-1)?.id ?? d.latestVersionId }
	}

const renaming =
	(name: string) =>
	(d: Dataset): Dataset => ({ ...d, name })

/** A small seeded generator (mulberry32), so a failing run can be replayed. */
const seeded = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

let server: RealDatasetServer

beforeEach(async () => {
	server = await startRealDatasetServer()
})

afterEach(async () => {
	setStorageAdapter(localStorageAdapter)
	await server.close()
})

const run = async (seed: number): Promise<void> => {
	// Its own data set per run: a request still in flight when a run ends
	// then cannot touch the next run's.
	const ID = `ds-shared-${seed}`
	const random = seeded(seed)
	const chance = (p: number) => random() < p

	// The data set, with one version a chart holds from the start.
	const setup = createHttpStorageAdapter()
	await setup.saveDatasets({
		[ID]: buildDataset({ id: ID, fields: [], versions: [version("v1"), version(HELD)] }),
	})
	await server.putVisual({ id: "vs-holder", name: "Holder", datasetId: ID, dataVersionIds: [HELD] })

	/** Ids each editor added and has not itself deleted. */
	const expected = new Set<string>(["v1", HELD])
	/** Versions a chart holds: HELD, and any of A's that B put on a chart
	 *  while A was removing it. */
	const held = new Set<string>([HELD])
	/** The version A's current removal takes out, while it is under way. */
	let aRemoving: string | null = null
	let attaches = 0
	let refusedDeletes = 0

	// Editor B: a second browser.
	const b = createHttpStorageAdapter()
	let bCount = 0
	const bChange = async (): Promise<void> => {
		const roll = random()
		const mine = [...expected].filter((id) => id.startsWith("b"))
		let change: (d: Dataset) => Dataset
		let after: () => void = () => undefined
		if (roll < 0.15) {
			change = removing(HELD)
		} else if (roll < 0.3 && mine.length > 0) {
			const gone = mine[Math.floor(random() * mine.length)] as string
			change = removing(gone)
			after = () => expected.delete(gone)
		} else if (roll < 0.4) {
			change = renaming(`renamed by b ${bCount}`)
		} else {
			const id = `b${++bCount}`
			change = adding(id)
			after = () => expected.add(id)
		}
		for (let attempt = 0; attempt < 50; attempt++) {
			const current = await b.loadDataset(ID)
			if (!current) throw new Error("the data set is gone")
			const next = change(current)
			// A second browser makes its change again on a copy that may
			// already hold it (a save refused after its body was stored).
			const seen = new Set<string>()
			const deduped = {
				...next,
				versions: next.versions.filter((v) => !seen.has(v.id) && seen.add(v.id)),
			}
			try {
				await b.saveDatasets({ [ID]: deduped }, { [ID]: current })
				after()
				return
			} catch (error) {
				if (error instanceof DatasetInUseError) {
					refusedDeletes++
					return
				}
				if (!(error instanceof DatasetConflictError)) throw error
			}
		}
		throw new Error("editor B never got a save in")
	}

	/** B puts the version A is removing on a chart of its own, just before
	 *  one of A's body writes, while the stored body still has it: between
	 *  A's version DELETE (accepted) and the body that drops it. */
	const bAttaches = async (): Promise<void> => {
		const target = aRemoving
		if (target === null || held.has(target)) return
		const stored = await server.body(ID)
		if (!stored?.versions.some((v) => v.id === target)) return
		held.add(target)
		await server.putVisual({
			id: `vs-b-${++attaches}`,
			name: "B's chart",
			datasetId: ID,
			dataVersionIds: [target],
		})
	}

	// B's saves land at random points inside A's requests.
	let bBusy = false
	let injections = 0
	server.hooks.before = async (method, path) => {
		if (bBusy || injections >= 12 || !path.includes(`/api/datasets/${ID}`)) return
		const attach = aRemoving !== null && method === "PUT" && path === `/api/datasets/${ID}` && chance(0.7)
		const inject = chance(0.25)
		if (!attach && !inject) return
		bBusy = true
		injections++
		try {
			if (attach) await bAttaches()
			if (inject) await bChange()
		} finally {
			bBusy = false
		}
	}

	// Editor A: the editor's store.
	setStorageAdapter(createHttpStorageAdapter())
	const store = createStore()
	let aCount = 0
	/** A change the editor waits on. When the editor gives up on a save
	 *  (three refusals in a row) the change stays in memory, flagged, and
	 *  the user's "Try again" comes at the end of the run. A refused delete
	 *  is passed on, failing the run: none of these changes removes a
	 *  version anything holds, so the refusal was another change's, told to
	 *  the wrong caller. */
	const waited = async (change: Promise<unknown>): Promise<void> => {
		try {
			await change
		} catch (error) {
			if (error instanceof DatasetInUseError) throw error
		}
	}
	for (let step = 0; step < 14; step++) {
		const roll = random()
		const mine = [...expected].filter((id) => id.startsWith("a"))
		if (roll < 0.12) {
			// A believes nothing holds the version (its list of charts is old).
			// The store never reports that removal stored. It refuses it, or
			// the editor gives up first (the change stays flagged in memory,
			// and the "Try again" at the end has it refused).
			await store.set(mutateDatasetBodyAtom, ID, removing(HELD), { stored: true }).then(
				() => {
					throw new Error("the removal of a held version was reported stored")
				},
				(error: unknown) => {
					if (error instanceof DatasetInUseError) refusedDeletes++
				}
			)
		} else if (roll < 0.27 && mine.length > 0) {
			const gone = mine[Math.floor(random() * mine.length)] as string
			// B may put it on a chart while this removal is on its way (or
			// already has): then the store must never report it stored.
			aRemoving = gone
			try {
				await store.set(mutateDatasetBodyAtom, ID, removing(gone), { stored: true })
				if (held.has(gone)) throw new Error(`the removal of ${gone}, which a chart holds, was reported stored`)
				expected.delete(gone)
			} catch (error) {
				if (held.has(gone)) {
					if (error instanceof DatasetInUseError) refusedDeletes++
					else if (!(error instanceof Error) || error.message.includes("reported stored")) throw error
				} else if (error instanceof DatasetInUseError) {
					throw error
				} else {
					// The editor gave up; the change stays flagged, and the
					// "Try again" at the end stores it.
					expected.delete(gone)
				}
			} finally {
				aRemoving = null
			}
		} else if (roll < 0.37) {
			await store.set(mutateDatasetBodyAtom, ID, renaming(`renamed by a ${step}`))
		} else {
			const id = `a${++aCount}`
			expected.add(id)
			// Sometimes the next change is made before this one's save is back.
			await waited(
				store.set(mutateDatasetBodyAtom, ID, adding(id), { stored: chance(0.5) })
			)
		}
	}

	// Everything A started has landed, with B no longer interfering.
	injections = Number.POSITIVE_INFINITY
	let want: string[] = []
	await vi.waitFor(
		async () => {
			// A change of B's already under way when the injections stop
			// still finishes, and only then says what it stored.
			expect(bBusy).toBe(false)
			want = [...expected].sort()
			// Three refusals in a row and the editor stops and says so; the
			// user's "Try again" is this.
			if (store.get(datasetSaveProblemsAtom)[ID]) {
				await store.set(retryDatasetSaveAtom, ID).catch(() => undefined)
			}
			expect(store.get(datasetSaveProblemsAtom)[ID]).toBeUndefined()
			const body = await server.body(ID)
			expect([...(body?.versions ?? []).map((v) => v.id)].sort()).toEqual(want)
			// The save's last step: the metadata. Until it lands the save
			// is still under way.
			expect([...(server.listedVersionIds(ID) ?? [])].sort()).toEqual(want)
			expect(server.storedVersionIds(ID)).toEqual(want)
			// A is done: what it holds is what is stored, and nothing of its
			// is still on the way (so nothing outlives this run).
			const held = store.get(loadedDatasetsAtom)[ID]
			expect(held && getStorageAdapter().isDatasetSaved?.(held)).toBe(true)
			expect(server.inFlight()).toBe(0)
		},
		{ timeout: 10_000, interval: 25 }
	)

	const body = await server.body(ID)
	const stored = (body?.versions ?? []).map((v) => v.id)
	// Once each.
	expect(new Set(stored).size).toBe(stored.length)
	// Body, metadata and rows agree, and so does A's copy in memory.
	expect([...(server.listedVersionIds(ID) ?? [])].sort()).toEqual(want)
	expect(server.storedVersionIds(ID)).toEqual(want)
	expect((store.get(loadedDatasetsAtom)[ID]?.versions ?? []).map((v) => v.id).sort()).toEqual(
		want
	)
	// Every held version survived every attempt on it, B's late charts'
	// included.
	for (const id of held) expect(stored).toContain(id)
	expect(server.statuses.filter((s) => s.status >= 500)).toEqual([])
	void refusedDeletes
}

describe("two editors, one data set, random order, the real server", () => {
	for (const seed of [
		1, 2, 3, 7, 11, 19, 42, 101, 2026, 31337, 65521, 99991, 5, 13, 23, 404, 271828, 8675309,
	]) {
		it(`seed ${seed}`, { timeout: 30_000 }, () => run(seed))
	}
})
