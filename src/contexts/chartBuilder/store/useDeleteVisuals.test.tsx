import { act, cleanup, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { startRealDatasetServer } from "../../../testSupport/realDatasetServer"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../lib/labelsConfig"
import { UNTITLED_VISUAL_NAME } from "../lib/nameUniqueness"
import { localStorageAdapter, type StorageContentAdapter } from "../lib/storage/adapter"
import { createHttpStorageAdapter } from "../lib/storage/httpAdapter"
import { setStorageAdapter } from "../lib/storage/registry"
import {
	emptyEncodings,
	type EmbedInstance,
	type Encodings,
	type Visual,
} from "../lib/types"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentVisualIdAtom,
	currentVisualNameAtom,
	embedInstancesAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	visualsAtom,
} from "./atoms"
import {
	usePurgeVisuals,
	useRetryUnpublish,
	useTrashVisuals,
} from "./useDeleteVisuals"

beforeEach(() => {
	installInMemoryLocalStorage()
})
afterEach(() => {
	cleanup()
	vi.unstubAllGlobals()
	setStorageAdapter(localStorageAdapter)
})

const visual = (id: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name: id,
	folderId: null,
	datasetId: `ds-${id}`,
	createdAtVersionId: null,
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: DEFAULT_LABELS_CONFIG,
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
	...over,
})

const ENCODINGS: Encodings = {
	...emptyEncodings(),
	x: { field: "fruit" },
	length: { field: "count" },
}

/** The editor's draft as it is left behind on the way to the library: a
 *  draft of `visualId` (null = never saved) bound to `datasetId`. */
const leaveDraft = (s: TestStore, visualId: string | null, datasetId: string) => {
	s.set(currentVisualIdAtom, visualId)
	s.set(currentVisualNameAtom, visualId ?? "Unsaved")
	s.set(currentDatasetIdAtom, datasetId)
	s.set(currentDataVersionIdsAtom, ["v1", "v2"])
	s.set(previewVersionIdAtom, "v1")
	s.set(currentEncodingsAtom, ENCODINGS)
}

const renderInStore = <T,>(hook: () => T, seed: (s: TestStore) => void) => {
	const captured: { store?: TestStore } = {}
	const { result } = renderHook(hook, {
		wrapper: ({ children }: { children: ReactNode }) => (
			<TestProvider
				initializeState={(s) => {
					captured.store = s
					seed(s)
				}}
			>
				{children}
			</TestProvider>
		),
	})
	return { result, store: captured.store! }
}

const draftOf = (store: TestStore) => ({
	visualId: store.get(currentVisualIdAtom),
	name: store.get(currentVisualNameAtom),
	datasetId: store.get(currentDatasetIdAtom),
	versionIds: store.get(currentDataVersionIdsAtom),
	pick: store.get(previewVersionIdAtom),
	encodings: store.get(currentEncodingsAtom),
})

describe("usePurgeVisuals and the editor's draft", () => {
	it("starts the draft over when its visual is deleted for good", async () => {
		const { result, store } = renderInStore(() => usePurgeVisuals(), (s) => {
			s.set(visualsAtom, [visual("A", { deletedAt: 5 }), visual("B")])
			leaveDraft(s, "A", "ds-A")
		})
		await act(async () => {
			await result.current(["A"])
		})
		expect(store.get(visualsAtom).map((v) => v.id)).toEqual(["B"])
		// As "New visualization" leaves it: no visual, no data set, no list.
		expect(draftOf(store)).toEqual({
			visualId: null,
			name: UNTITLED_VISUAL_NAME,
			datasetId: null,
			versionIds: null,
			pick: null,
			encodings: emptyEncodings(),
		})
	})

	it("leaves the draft of a visual that stays alone", async () => {
		const { result, store } = renderInStore(() => usePurgeVisuals(), (s) => {
			s.set(visualsAtom, [visual("A", { deletedAt: 5 }), visual("B")])
			leaveDraft(s, "B", "ds-B")
		})
		const before = draftOf(store)
		await act(async () => {
			await result.current(["A"])
		})
		expect(draftOf(store)).toEqual(before)
		expect(before.visualId).toBe("B")
	})

	it("leaves an unsaved draft alone", async () => {
		const { result, store } = renderInStore(() => usePurgeVisuals(), (s) => {
			s.set(visualsAtom, [visual("A", { deletedAt: 5 })])
			leaveDraft(s, null, "ds-A")
		})
		const before = draftOf(store)
		await act(async () => {
			await result.current(["A"])
		})
		expect(draftOf(store)).toEqual(before)
		expect(before.datasetId).toBe("ds-A")
	})
})

describe("useTrashVisuals and the editor's draft", () => {
	it("keeps the draft of a visual moved to the Trash (Restore brings it back whole)", () => {
		const { result, store } = renderInStore(() => useTrashVisuals(), (s) => {
			s.set(visualsAtom, [visual("A")])
			leaveDraft(s, "A", "ds-A")
		})
		const before = draftOf(store)
		act(() => {
			result.current(["A"])
		})
		expect(store.get(visualsAtom)[0]!.deletedAt).toEqual(expect.any(Number))
		expect(draftOf(store)).toEqual(before)
	})
})

const instance = (
	id: string,
	visualId: string,
	publishId?: string
): EmbedInstance => ({
	id,
	visualId,
	versionId: null,
	createdAt: 1,
	lastExportedAt: 1,
	...(publishId === undefined
		? {}
		: {
				publishId,
				publishedAt: 2,
				publishedParts: ["full"],
				publishedUrls: {
					full: `https://pub.example/embeds/${publishId}/index.html`,
				},
				publishedVersionId: null,
			}),
})

/** A server whose unpublish DELETE answers `ok(publishId)`; the publish ids
 *  it was asked to take down, in order. */
const stubUnpublish = (ok: (publishId: string) => boolean) => {
	const asked: string[] = []
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			expect(init?.method).toBe("DELETE")
			const publishId = decodeURIComponent(url.split("/").pop() ?? "")
			asked.push(publishId)
			return new Response(null, { status: ok(publishId) ? 204 : 500 })
		})
	)
	return asked
}

const seedPublished = (s: TestStore) => {
	s.set(visualsAtom, [
		visual("A", { name: "Sales", deletedAt: 5 }),
		visual("B", { name: "Costs", deletedAt: 6 }),
		visual("C"),
	])
	s.set(embedInstancesAtom, {
		"ei-a1": instance("ei-a1", "A", "pub-a1"),
		"ei-a2": instance("ei-a2", "A"),
		"ei-b1": instance("ei-b1", "B", "pub-b1"),
		"ei-c1": instance("ei-c1", "C", "pub-c1"),
	})
}

describe("usePurgeVisuals and published links", () => {
	it("unpublishes the purged visuals' links, waits for them, and drops their records", async () => {
		const asked = stubUnpublish(() => true)
		const { result, store } = renderInStore(() => usePurgeVisuals(), seedPublished)
		let outcome: Awaited<ReturnType<typeof result.current>> | undefined
		await act(async () => {
			outcome = await result.current(["A", "B"])
		})
		expect(asked.sort()).toEqual(["pub-a1", "pub-b1"])
		expect(outcome).toEqual({ linksLeftPublic: [] })
		// Another visual's link is neither unpublished nor forgotten.
		expect(Object.keys(store.get(embedInstancesAtom))).toEqual(["ei-c1"])
		expect(store.get(visualsAtom).map((v) => v.id)).toEqual(["C"])
	})

	it("keeps the record of a link whose unpublish failed, names it, and still deletes the visual", async () => {
		stubUnpublish((publishId) => publishId !== "pub-a1")
		const { result, store } = renderInStore(() => usePurgeVisuals(), seedPublished)
		let outcome: Awaited<ReturnType<typeof result.current>> | undefined
		await act(async () => {
			outcome = await result.current(["A", "B"])
		})
		expect(outcome).toEqual({
			linksLeftPublic: [
				{
					instanceId: "ei-a1",
					publishId: "pub-a1",
					visualId: "A",
					visualName: "Sales",
				},
			],
		})
		const kept = store.get(embedInstancesAtom)
		// The failed link keeps its whole record (publish id and urls); the
		// visual's unpublished row and the other visual's link are gone.
		expect(Object.keys(kept).sort()).toEqual(["ei-a1", "ei-c1"])
		expect(kept["ei-a1"]).toEqual(instance("ei-a1", "A", "pub-a1"))
		expect(store.get(visualsAtom).map((v) => v.id)).toEqual(["C"])
	})

	it("removes the visual rows at once, before the unpublish answers", async () => {
		let release: () => void = () => {}
		vi.stubGlobal(
			"fetch",
			vi.fn(
				() =>
					new Promise<Response>((resolve) => {
						release = () => resolve(new Response(null, { status: 204 }))
					})
			)
		)
		const { result, store } = renderInStore(() => usePurgeVisuals(), seedPublished)
		let purged: Promise<unknown> = Promise.resolve()
		act(() => {
			purged = result.current(["A"])
		})
		expect(store.get(visualsAtom).map((v) => v.id)).toEqual(["B", "C"])
		// Until the server answers, the record is the only handle on the files.
		expect(store.get(embedInstancesAtom)["ei-a1"]).toBeDefined()
		await act(async () => {
			release()
			await purged
		})
		expect(store.get(embedInstancesAtom)["ei-a1"]).toBeUndefined()
	})

	it("never deletes a data set", async () => {
		stubUnpublish(() => true)
		const { result, store } = renderInStore(() => usePurgeVisuals(), seedPublished)
		const before = store.get(loadedDatasetsAtom)
		await act(async () => {
			await result.current(["A", "B"])
		})
		expect(store.get(loadedDatasetsAtom)).toBe(before)
	})
})

/** The browser-local store, but its read-only read of the published-link
 *  records answers `stored` (or fails): what the server would say after
 *  another tab published. Every save of the records, in order (the seeding
 *  saves too: clear them after rendering). */
const storeHolding = (stored: () => Promise<Record<string, EmbedInstance>>) => {
	const saves: Record<string, EmbedInstance>[] = []
	const adapter: StorageContentAdapter = {
		...localStorageAdapter,
		snapshot: { ...localStorageAdapter.snapshot, embedInstances: stored },
		saveEmbedInstances: async (instances) => {
			saves.push(instances)
			await localStorageAdapter.saveEmbedInstances(instances)
		},
	}
	setStorageAdapter(adapter)
	return saves
}

/** What `seedPublished` leaves, plus a link of A's and one of C's that
 *  another tab published since. */
const storedElsewhere = (): Record<string, EmbedInstance> => ({
	"ei-a1": instance("ei-a1", "A", "pub-a1"),
	"ei-a2": instance("ei-a2", "A"),
	"ei-b1": instance("ei-b1", "B", "pub-b1"),
	"ei-c1": instance("ei-c1", "C", "pub-c1"),
	"ei-a3": instance("ei-a3", "A", "pub-a3"),
	"ei-c2": instance("ei-c2", "C", "pub-c2"),
})

describe("usePurgeVisuals and links published from another tab", () => {
	it("takes them down too, entering their records first so their removal is saved", async () => {
		const asked = stubUnpublish(() => true)
		const saves = storeHolding(async () => storedElsewhere())
		const { result, store } = renderInStore(() => usePurgeVisuals(), seedPublished)
		saves.length = 0
		let outcome: Awaited<ReturnType<typeof result.current>> | undefined
		await act(async () => {
			outcome = await result.current(["A", "B"])
		})
		// Another visual's link stays up, however it was published.
		expect(asked.sort()).toEqual(["pub-a1", "pub-a3", "pub-b1"])
		expect(outcome).toEqual({ linksLeftPublic: [] })
		expect(Object.keys(store.get(embedInstancesAtom))).toEqual(["ei-c1"])
		// The record went into this tab's list (where a save that drops it
		// sends its DELETE) before it was dropped with the others.
		expect(saves.map((s) => Object.keys(s).sort())).toEqual([
			["ei-a1", "ei-a2", "ei-a3", "ei-b1", "ei-c1"],
			["ei-c1"],
		])
	})

	it("keeps the record of one whose unpublish failed, as stored, and names it", async () => {
		stubUnpublish((publishId) => publishId !== "pub-a3")
		storeHolding(async () => storedElsewhere())
		const { result, store } = renderInStore(() => usePurgeVisuals(), seedPublished)
		let outcome: Awaited<ReturnType<typeof result.current>> | undefined
		await act(async () => {
			outcome = await result.current(["A"])
		})
		expect(outcome).toEqual({
			linksLeftPublic: [
				{ instanceId: "ei-a3", publishId: "pub-a3", visualId: "A", visualName: "Sales" },
			],
		})
		const kept = store.get(embedInstancesAtom)
		expect(Object.keys(kept).sort()).toEqual(["ei-a3", "ei-b1", "ei-c1"])
		expect(kept["ei-a3"]).toEqual(instance("ei-a3", "A", "pub-a3"))
	})

	it("takes down a link republished elsewhere under a new publish id, and this tab's old one", async () => {
		const asked = stubUnpublish(() => true)
		storeHolding(async () => ({
			...storedElsewhere(),
			"ei-a1": instance("ei-a1", "A", "pub-a1-again"),
		}))
		const { result, store } = renderInStore(() => usePurgeVisuals(), seedPublished)
		await act(async () => {
			await result.current(["A"])
		})
		expect(asked.sort()).toEqual(["pub-a1", "pub-a1-again", "pub-a3"])
		expect(Object.keys(store.get(embedInstancesAtom)).sort()).toEqual(["ei-b1", "ei-c1"])
	})

	it("purges with the links this tab holds when the store cannot be read", async () => {
		const asked = stubUnpublish(() => true)
		const saves = storeHolding(() => Promise.reject(new Error("offline")))
		const { result, store } = renderInStore(() => usePurgeVisuals(), seedPublished)
		saves.length = 0
		let outcome: Awaited<ReturnType<typeof result.current>> | undefined
		await act(async () => {
			outcome = await result.current(["A", "B"])
		})
		expect(asked.sort()).toEqual(["pub-a1", "pub-b1"])
		expect(outcome).toEqual({ linksLeftPublic: [] })
		expect(Object.keys(store.get(embedInstancesAtom))).toEqual(["ei-c1"])
		expect(saves).toHaveLength(1)
		expect(store.get(visualsAtom).map((v) => v.id)).toEqual(["C"])
	})

	it("removes the other tab's record from the real server", async () => {
		const server = await startRealDatasetServer()
		try {
			const PUB_MINE = "3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5c"
			const PUB_THEIRS = "9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d"
			// This tab: one trashed visual with a link, loaded as the store
			// boots (the loads are the adapter's baseline).
			const mine = createHttpStorageAdapter()
			setStorageAdapter(mine)
			await mine.saveVisuals([visual("A", { deletedAt: 5 })])
			await mine.saveEmbedInstances({ "ei-a1": instance("ei-a1", "A", PUB_MINE) })
			const visuals = await mine.loadVisuals()
			const instances = await mine.loadEmbedInstances()
			// Another tab publishes the same visual again afterwards.
			const theirs = createHttpStorageAdapter()
			await theirs.loadEmbedInstances()
			await theirs.saveEmbedInstances({
				...instances,
				"ei-a2": instance("ei-a2", "A", PUB_THEIRS),
			})

			const { result, store } = renderInStore(() => usePurgeVisuals(), (s) => {
				s.set(visualsAtom, visuals)
				s.set(embedInstancesAtom, instances)
			})
			await act(async () => {
				await result.current(["A"])
			})
			expect(server.requests).toEqual(
				expect.arrayContaining([
					`DELETE /api/embeds/${PUB_MINE}`,
					`DELETE /api/embeds/${PUB_THEIRS}`,
					"DELETE /api/embed-instances/ei-a1",
					"DELETE /api/embed-instances/ei-a2",
				])
			)
			expect(store.get(embedInstancesAtom)).toEqual({})
			// Nothing of the purged visual's links is left stored.
			expect(await createHttpStorageAdapter().snapshot.embedInstances()).toEqual({})
		} finally {
			await server.close()
		}
	})
})

describe("useRetryUnpublish", () => {
	const LEFT = [
		{ instanceId: "ei-a1", publishId: "pub-a1", visualId: "A", visualName: "Sales" },
		{ instanceId: "ei-b1", publishId: "pub-b1", visualId: "B", visualName: "Costs" },
	]

	it("drops the record of each link that comes down and answers the ones still public", async () => {
		const asked = stubUnpublish((publishId) => publishId === "pub-a1")
		const { result, store } = renderInStore(() => useRetryUnpublish(), seedPublished)
		let still: typeof LEFT = []
		await act(async () => {
			still = await result.current(LEFT)
		})
		expect(asked.sort()).toEqual(["pub-a1", "pub-b1"])
		expect(still).toEqual([LEFT[1]])
		expect(Object.keys(store.get(embedInstancesAtom)).sort()).toEqual([
			"ei-a2",
			"ei-b1",
			"ei-c1",
		])
	})
})

describe("useTrashVisuals and published links", () => {
	it("cascades nothing: no unpublish, every record kept", () => {
		const asked = stubUnpublish(() => true)
		const { result, store } = renderInStore(() => useTrashVisuals(), seedPublished)
		const before = store.get(embedInstancesAtom)
		act(() => {
			result.current(["C"])
		})
		expect(asked).toEqual([])
		expect(store.get(embedInstancesAtom)).toEqual(before)
	})
})
