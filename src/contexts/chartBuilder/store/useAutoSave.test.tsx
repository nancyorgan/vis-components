import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ReactNode } from "react"

import type { EmbedInstance } from "../lib/types"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import {
	currentDatasetIdAtom,
	currentVisualIdAtom,
	currentVisualNameAtom,
	embedInstancesAtom,
	republishOnSaveVisualsAtom,
	saveStatusAtom,
} from "./atoms"
import type { SaveVisualOptions } from "./saveVisual"
import { useAutoSave } from "./useAutoSave"

/** "Republish on every save": a save of a visual this user flagged on this
 *  browser (`republishOnSaveVisualsAtom`) that has a published pin goes
 *  through the shared republish once the save lands; a plain save (no
 *  flag, or a flag on a visual with nothing published) republishes
 *  nothing. */

const navigate = vi.fn()
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => navigate,
	useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => unknown }) =>
		select({ location: { pathname: "/editor/dv-1" } }),
}))
const saveVisual = vi.fn(async (_opts?: SaveVisualOptions) => "dv-1")
vi.mock("./saveVisual", async (importOriginal) => ({
	...(await importOriginal<typeof import("./saveVisual")>()),
	useSaveVisual: () => saveVisual,
}))
const republish = vi.fn(async () => 1)
vi.mock("./republishVisual", () => ({ useRepublishVisual: () => republish }))
vi.mock("./useEffectiveGeographyLevel", () => ({
	useEffectiveGeographyLevel: () => "states",
}))

const instance = (extra: Partial<EmbedInstance>): EmbedInstance => ({
	id: "ei-1",
	visualId: "dv-1",
	versionId: null,
	createdAt: 1,
	lastExportedAt: 1,
	...extra,
})
const PUBLISHED = instance({
	publishId: "pub-1",
	publishedAt: 2,
	publishedParts: ["full"],
	publishedUrls: { full: "https://example.test/embeds/pub-1/index.html" },
	publishedVersionId: null,
})

beforeEach(() => {
	installInMemoryLocalStorage()
	vi.useFakeTimers()
	saveVisual.mockReset()
	saveVisual.mockImplementation(async () => "dv-1")
	republish.mockClear()
	navigate.mockClear()
})
afterEach(() => {
	vi.useRealTimers()
})

const advance = async (ms: number) => {
	await act(async () => {
		await vi.advanceTimersByTimeAsync(ms)
	})
}

/** Mount the hook on an open visual (`visualId` null = a new, never-saved
 *  one) with a data set bound. */
const mount = (
	instances: EmbedInstance[] = [],
	flagged: string[] = [],
	visualId: string | null = "dv-1"
) => {
	let store!: TestStore
	const wrapper = ({ children }: { children: ReactNode }) => (
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(currentVisualIdAtom, visualId)
				s.set(currentDatasetIdAtom, "ds-1")
				s.set(embedInstancesAtom, Object.fromEntries(instances.map((i) => [i.id, i])))
				s.set(
					republishOnSaveVisualsAtom,
					Object.fromEntries(flagged.map((id) => [id, true as const]))
				)
			}}
		>
			{children}
		</TestProvider>
	)
	const { unmount } = renderHook(() => useAutoSave(), { wrapper })
	return { store, unmount }
}

/** Mount the hook on an open, saved visual and make one edit (a rename) so
 *  the debounce fires one save. */
const editAndSave = async (instances: EmbedInstance[], flagged: string[] = []) => {
	const { store } = mount(instances, flagged)
	act(() => store.set(currentVisualNameAtom, "Renamed"))
	await advance(800)
	expect(saveVisual).toHaveBeenCalledTimes(1)
}

describe("useAutoSave republish-on-save", () => {
	it("republishes once after a save when the visual is flagged and published", async () => {
		await editAndSave([PUBLISHED], ["dv-1"])
		expect(republish).toHaveBeenCalledTimes(1)
		expect(republish).toHaveBeenCalledWith("dv-1", { includeZctaTopology: false })
		expect(navigate).not.toHaveBeenCalled()
	})

	it("a plain save republishes nothing", async () => {
		await editAndSave([PUBLISHED])
		expect(republish).not.toHaveBeenCalled()
	})

	it("ignores the flag when nothing of the visual is published", async () => {
		await editAndSave([instance({})], ["dv-1"])
		expect(republish).not.toHaveBeenCalled()
	})
})

/** Leaving the editor flushes the pending save of an existing visual at
 *  once (`leaving`: no picture capture), without republishing — the
 *  publish reads fonts off the on-screen chart, which is gone by then. */
describe("useAutoSave on leaving the editor", () => {
	it("flushes the pending change at once, as a leaving save, and republishes nothing", async () => {
		const { store, unmount } = mount([PUBLISHED], ["dv-1"])
		act(() => store.set(currentVisualNameAtom, "Renamed"))
		await advance(300)
		expect(store.get(saveStatusAtom)).toBe("saving")
		unmount()
		expect(saveVisual).toHaveBeenCalledTimes(1)
		expect(saveVisual).toHaveBeenCalledWith({ leaving: true })
		// The flush leaves the status to autosave, which clears it.
		expect(store.get(saveStatusAtom)).toBe("idle")
		await advance(3000)
		expect(saveVisual).toHaveBeenCalledTimes(1)
		expect(republish).not.toHaveBeenCalled()
		expect(navigate).not.toHaveBeenCalled()
	})

	it("a save that lands after the editor was left doesn't republish", async () => {
		let land!: () => void
		saveVisual.mockImplementation(
			() =>
				new Promise<string>((resolve) => {
					land = () => resolve("dv-1")
				})
		)
		const { store, unmount } = mount([PUBLISHED], ["dv-1"])
		act(() => store.set(currentVisualNameAtom, "Renamed"))
		await advance(800)
		expect(saveVisual).toHaveBeenCalledWith()
		unmount()
		await act(async () => {
			land()
		})
		await advance(3000)
		expect(saveVisual).toHaveBeenCalledTimes(1)
		expect(republish).not.toHaveBeenCalled()
	})

	it("a new visual's first save stays on the timer: leaving creates nothing", async () => {
		const { store, unmount } = mount([], [], null)
		act(() => store.set(currentVisualNameAtom, "Renamed"))
		await advance(300)
		unmount()
		await advance(3000)
		expect(saveVisual).not.toHaveBeenCalled()
		expect(navigate).not.toHaveBeenCalled()
		expect(store.get(saveStatusAtom)).toBe("idle")
	})

	it("a first save that lands after the editor was left doesn't navigate back to it", async () => {
		let land!: () => void
		saveVisual.mockImplementation(
			() =>
				new Promise<string>((resolve) => {
					land = () => resolve("dv-new")
				})
		)
		const { store, unmount } = mount([], [], null)
		act(() => store.set(currentVisualNameAtom, "Renamed"))
		await advance(800)
		expect(saveVisual).toHaveBeenCalledTimes(1)
		unmount()
		await act(async () => {
			land()
		})
		await advance(100)
		expect(navigate).not.toHaveBeenCalled()
	})

	it("a first save that lands with the editor still open navigates to it", async () => {
		saveVisual.mockImplementation(async () => "dv-new")
		const { store } = mount([], [], null)
		act(() => store.set(currentVisualNameAtom, "Renamed"))
		await advance(800)
		expect(navigate).toHaveBeenCalledWith({
			to: "/editor/$visualId",
			params: { visualId: "dv-new" },
		})
	})
})
