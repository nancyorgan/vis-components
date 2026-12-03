import { act, cleanup, render } from "@testing-library/react"
import { useAtomValue } from "jotai"
import { useEffect, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { stringifyJsonDangerous } from "../../../lib/json"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { loadVisuals, saveVisuals } from "../lib/storage"
import { localStorageAdapter } from "../lib/storage/adapter"
import { createHttpStorageAdapter } from "../lib/storage/httpAdapter"
import { CONTENT_MIGRATIONS } from "../lib/storage/migrations"
import { setStorageAdapter } from "../lib/storage/registry"
import { SYSTEM_LIGHT_THEME } from "../lib/systemThemes"
import { labelsFromTheme } from "../lib/themeConfig"
import { emptyEncodings, type Visual } from "../lib/types"
import {
	currentDataVersionIdsAtom,
	currentVisualIdAtom,
	currentVisualNameAtom,
	previewVersionIdAtom,
	saveStatusAtom,
	visualsAtom,
	visualsHydratedAtom,
} from "./atoms"
import { useEditorHistory, useUndo } from "./editorHistory"
import { useLoadVisual, useRefreshStoredVisual } from "./saveVisual"
import { useAutoSave } from "./useAutoSave"

/** Autosave in server mode, end to end through the real save, the real
 *  loader steps and the real HTTP adapter (fetch stubbed): only a REAL
 *  change of the draft writes. The loader is the PARENT of the component
 *  running autosave, exactly as VisualLoaderForExisting is EditorLayout's
 *  — so the child's effects run first and the hydration lands after
 *  autosave mounted, which is what used to look like an edit. */

/** The route the editor is on (`useRouterState`'s location): the router
 *  moves it before the loader, a parent, re-hydrates. */
let routePath = "/editor/v1"
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => vi.fn(),
	useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => unknown }) =>
		select({ location: { pathname: routePath } }),
}))
vi.mock("./republishVisual", () => ({ useRepublishVisual: () => vi.fn() }))
vi.mock("./useEffectiveGeographyLevel", () => ({
	useEffectiveGeographyLevel: () => "states",
}))
/** The picture capture a (non-leaving) save awaits; a test may hold it. */
let capture: () => Promise<string | null> = async () => null
vi.mock("../lib/captureThumbnail", () => ({ captureThumbnail: () => capture() }))

const stored = (over: Partial<Visual> = {}): Visual => ({
	id: "v1",
	name: "Chart",
	folderId: null,
	datasetId: "ds-1",
	createdAtVersionId: "dv-1",
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: labelsFromTheme(SYSTEM_LIGHT_THEME),
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
	...over,
})

const json = (body: unknown) =>
	({
		ok: true,
		status: 200,
		json: async () => body,
		text: async () => stringifyJsonDangerous(body as never),
	}) as unknown as Response

const status = (code: number) => ({ ok: code < 300, status: code }) as unknown as Response

const VERSIONS = Object.fromEntries(
	Object.entries(CONTENT_MIGRATIONS).map(([c, spec]) => [c, spec.currentVersion])
)

/** The server: `list` is what the session's list load saw, `fresh` what
 *  `GET /api/visuals/v1` answers now (a number = that status; any other
 *  visual answers 405, an older server: it opens from the list). Visual
 *  PUTs answer `putResult()` — a status, or a promise the test settles. */
const serve = (opts: {
	list: Visual[]
	fresh: Visual | number
	putResult?: () => number | Promise<number>
}) => {
	type Put = { id: string; name: string; dataVersionIds?: string[]; dataVersionId?: string }
	const puts: Put[] = []
	const mock = vi.fn(async (path: string, init?: RequestInit) => {
		const method = init?.method ?? "GET"
		if (method === "GET") {
			if (path === "/api/content-versions") return json(VERSIONS)
			if (path.startsWith("/api/visuals/v1"))
				return typeof opts.fresh === "number" ? status(opts.fresh) : json(opts.fresh)
			if (path.startsWith("/api/visuals/")) return status(405)
			if (path.startsWith("/api/visuals")) return json(opts.list)
			if (path.startsWith("/api/datasets")) return json({})
			if (path.startsWith("/api/embed-instances")) return json({})
			return json([])
		}
		if (method === "PUT" && /^\/api\/visuals\/[^/]+$/.test(path)) {
			puts.push(JSON.parse(init?.body as string) as Put)
			return status(await (opts.putResult?.() ?? 204))
		}
		return status(204)
	})
	vi.stubGlobal("fetch", mock)
	return { mock, puts }
}

/** VisualLoaderForExisting's open, minus the router: it re-runs when the
 *  route's visual id changes, with the editor (its child) still mounted. */
const Loader = ({ visualId, children }: { visualId: string; children: ReactNode }) => {
	const hydrated = useAtomValue(visualsHydratedAtom)
	const refresh = useRefreshStoredVisual()
	const load = useLoadVisual()
	useEffect(() => {
		if (!hydrated) return
		let cancelled = false
		void (async () => {
			await refresh(visualId)
			if (cancelled) return
			await load(visualId)
		})()
		return () => {
			cancelled = true
		}
	}, [hydrated, visualId, refresh, load])
	return <>{children}</>
}

const handles: { undo: () => boolean } = { undo: () => false }
const Editor = () => {
	useEditorHistory()
	useAutoSave()
	const undo = useUndo()
	useEffect(() => {
		handles.undo = undo
	}, [undo])
	return null
}

const flush = async (ms = 0) => {
	await act(async () => {
		await vi.advanceTimersByTimeAsync(ms)
	})
}

/** Open `v1` in the editor. `switchTo` follows a link to another visual
 *  (the route moves; the editor stays mounted), `unmount` leaves it. */
const openEditor = async () => {
	let store!: TestStore
	const init = (s: TestStore) => (store = s)
	const tree = (visualId: string) => (
		<TestProvider initializeState={init}>
			<Loader visualId={visualId}>
				<Editor />
			</Loader>
		</TestProvider>
	)
	routePath = "/editor/v1"
	const view = render(tree("v1"))
	// List load, fresh read, hydration.
	await flush(10)
	const switchTo = async (visualId: string) => {
		routePath = `/editor/${visualId}`
		view.rerender(tree(visualId))
		await flush(10)
	}
	return { store, unmount: view.unmount, switchTo }
}

const open = async () => (await openEditor()).store

const rename = (store: TestStore, name: string) =>
	act(() => {
		store.set(currentVisualNameAtom, name)
	})

beforeEach(() => {
	installInMemoryLocalStorage()
	vi.useFakeTimers()
	setStorageAdapter(createHttpStorageAdapter())
	capture = async () => null
})

afterEach(() => {
	cleanup()
	setStorageAdapter(localStorageAdapter)
	vi.useRealTimers()
	vi.unstubAllGlobals()
})

describe("autosave saves only a real change (server mode)", () => {
	it("opening an existing visual writes nothing, and opens the server's latest copy", async () => {
		const { mock, puts } = serve({
			list: [stored({ name: "Old name" })],
			fresh: stored({ name: "Edited elsewhere", updatedAt: 50 }),
		})
		const store = await open()
		expect(store.get(currentVisualNameAtom)).toBe("Edited elsewhere")
		await flush(3000)
		expect(puts).toEqual([])
		expect(
			mock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method)
		).toEqual([])
	})

	it("falls back to the in-memory copy on an older server (405) and still writes nothing", async () => {
		const { puts } = serve({ list: [stored({ name: "Listed" })], fresh: 405 })
		const store = await open()
		expect(store.get(currentVisualNameAtom)).toBe("Listed")
		await flush(3000)
		expect(puts).toEqual([])
	})

	it("one change saves exactly once", async () => {
		const { puts } = serve({ list: [stored()], fresh: stored() })
		const store = await open()
		rename(store, "Renamed")
		await flush(3000)
		expect(puts.map((p) => p.name)).toEqual(["Renamed"])
	})

	it("a change to the visual's data versions, or the one it draws, saves by itself", async () => {
		const { puts } = serve({ list: [stored()], fresh: stored() })
		const store = await open()
		act(() => {
			store.set(currentDataVersionIdsAtom, ["dv-a", "dv-b"])
		})
		await flush(3000)
		expect(puts.map((p) => p.dataVersionIds)).toEqual([["dv-a", "dv-b"]])
		act(() => {
			store.set(previewVersionIdAtom, "dv-a")
		})
		await flush(3000)
		expect(puts.map((p) => p.dataVersionId)).toEqual([undefined, "dv-a"])
	})

	it("a change put back before the debounce saves nothing", async () => {
		const { puts } = serve({ list: [stored()], fresh: stored() })
		const store = await open()
		rename(store, "Renamed")
		await flush(300)
		rename(store, "Chart")
		await flush(3000)
		expect(puts).toEqual([])
	})

	it("an edit undone back to the saved state saves nothing", async () => {
		const { puts } = serve({ list: [stored()], fresh: stored() })
		const store = await open()
		rename(store, "Renamed")
		await flush(100)
		act(() => {
			expect(handles.undo()).toBe(true)
		})
		expect(store.get(currentVisualNameAtom)).toBe("Chart")
		await flush(3000)
		expect(puts).toEqual([])
	})

	it("a failed save is not counted: returning to that draft later saves it", async () => {
		let failing = true
		const { puts } = serve({
			list: [stored()],
			fresh: stored(),
			putResult: () => (failing ? 500 : 204),
		})
		vi.spyOn(console, "error").mockImplementation(() => {})
		const store = await open()
		rename(store, "Renamed")
		await flush(3000)
		expect(puts.map((p) => p.name)).toEqual(["Renamed"])

		failing = false
		rename(store, "Something else")
		await flush(200)
		rename(store, "Renamed")
		await flush(3000)
		expect(puts.map((p) => p.name)).toEqual(["Renamed", "Renamed"])
	})

	it("an edit undone while its save is in flight saves the undone state", async () => {
		let release!: () => void
		let first = true
		const { puts } = serve({
			list: [stored()],
			fresh: stored(),
			putResult: () => {
				if (!first) return 204
				first = false
				return new Promise<number>((resolve) => {
					release = () => resolve(204)
				})
			},
		})
		const store = await open()
		rename(store, "Renamed")
		await flush(1000)
		expect(puts.map((p) => p.name)).toEqual(["Renamed"])

		// Undo while the PUT is still out.
		act(() => {
			expect(handles.undo()).toBe(true)
		})
		await flush(3000)
		expect(puts).toHaveLength(1)

		// It lands; the draft no longer matches what it wrote, so it saves.
		await act(async () => {
			release()
		})
		await flush(3000)
		expect(puts.map((p) => p.name)).toEqual(["Renamed", "Chart"])
	})
})

/** Hold the next picture capture (only that one) until the test lets it go. */
const holdCapture = () => {
	let release!: () => void
	capture = () => {
		capture = async () => null
		return new Promise<string | null>((resolve) => {
			release = () => resolve(null)
		})
	}
	return () => release()
}

describe("leaving the editor flushes a pending save (server mode)", () => {
	it("a change left before the debounce saves at once, exactly once", async () => {
		const { puts } = serve({ list: [stored()], fresh: stored() })
		const { store, unmount } = await openEditor()
		rename(store, "Renamed")
		await flush(300)
		unmount()
		await flush(0)
		expect(puts.map((p) => [p.id, p.name])).toEqual([["v1", "Renamed"]])
		expect(store.get(saveStatusAtom)).toBe("idle")
		await flush(3000)
		expect(puts).toHaveLength(1)
	})

	it("a change to the visual's data versions left before the debounce saves", async () => {
		const { puts } = serve({ list: [stored()], fresh: stored() })
		const { store, unmount } = await openEditor()
		act(() => {
			store.set(currentDataVersionIdsAtom, ["dv-a", "dv-b"])
			store.set(previewVersionIdAtom, "dv-b")
		})
		await flush(100)
		unmount()
		await flush(3000)
		expect(puts.map((p) => [p.dataVersionIds, p.dataVersionId])).toEqual([
			[["dv-a", "dv-b"], "dv-b"],
		])
	})

	it("leaving with nothing pending writes nothing", async () => {
		const { mock, puts } = serve({ list: [stored()], fresh: stored() })
		const { unmount } = await openEditor()
		unmount()
		await flush(3000)
		expect(puts).toEqual([])
		expect(
			mock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method)
		).toEqual([])
	})

	it("leaving after the debounce already fired doesn't save twice", async () => {
		const { puts } = serve({ list: [stored()], fresh: stored() })
		const { store, unmount } = await openEditor()
		rename(store, "Renamed")
		await flush(1000)
		expect(puts).toHaveLength(1)
		unmount()
		await flush(3000)
		expect(puts.map((p) => p.name)).toEqual(["Renamed"])
	})

	it("a change put back, then leaving, writes nothing", async () => {
		const { puts } = serve({ list: [stored()], fresh: stored() })
		const { store, unmount } = await openEditor()
		rename(store, "Renamed")
		await flush(300)
		rename(store, "Chart")
		unmount()
		await flush(3000)
		expect(puts).toEqual([])
	})

	it("opening another visual within the debounce saves the change under the first visual, nothing to the second", async () => {
		const { puts } = serve({
			list: [stored(), stored({ id: "v2", name: "Other" })],
			fresh: stored(),
		})
		const { store, switchTo } = await openEditor()
		rename(store, "Renamed")
		await flush(300)
		await switchTo("v2")
		expect(store.get(currentVisualIdAtom)).toBe("v2")
		expect(store.get(currentVisualNameAtom)).toBe("Other")
		await flush(3000)
		expect(puts.map((p) => [p.id, p.name])).toEqual([["v1", "Renamed"]])
		const rows = store.get(visualsAtom)
		expect(rows.find((v) => v.id === "v1")?.name).toBe("Renamed")
		expect(rows.find((v) => v.id === "v2")?.name).toBe("Other")
	})

	it("pagehide flushes the pending change at once, and the timer doesn't save it again", async () => {
		const { puts } = serve({ list: [stored()], fresh: stored() })
		const { store } = await openEditor()
		rename(store, "Renamed")
		await flush(100)
		act(() => {
			window.dispatchEvent(new Event("pagehide"))
		})
		await flush(0)
		expect(puts.map((p) => p.name)).toEqual(["Renamed"])
		await flush(3000)
		expect(puts).toHaveLength(1)
	})

	it("pagehide flushes a save still capturing its picture, which then doesn't write over it", async () => {
		const { puts } = serve({ list: [stored()], fresh: stored() })
		const { store } = await openEditor()
		const release = holdCapture()
		rename(store, "Renamed")
		await flush(800)
		expect(puts).toEqual([])
		act(() => {
			window.dispatchEvent(new Event("pagehide"))
		})
		await flush(0)
		expect(puts.map((p) => p.name)).toEqual(["Renamed"])
		await act(async () => {
			release()
		})
		await flush(3000)
		expect(puts).toHaveLength(1)
	})

	it("a change made while the last save captures its picture, then left, isn't overwritten by that older save", async () => {
		const { puts } = serve({ list: [stored()], fresh: stored() })
		const { store, unmount } = await openEditor()
		const release = holdCapture()
		rename(store, "First")
		await flush(800)
		rename(store, "Second")
		await flush(100)
		unmount()
		await flush(0)
		expect(puts.map((p) => p.name)).toEqual(["Second"])
		await act(async () => {
			release()
		})
		await flush(3000)
		expect(puts.map((p) => p.name)).toEqual(["Second"])
		expect(store.get(visualsAtom).find((v) => v.id === "v1")?.name).toBe("Second")
	})

	it("browser-local: the pagehide flush is in storage before the handler returns", async () => {
		setStorageAdapter(localStorageAdapter)
		void saveVisuals([stored()])
		const { store } = await openEditor()
		expect(store.get(currentVisualNameAtom)).toBe("Chart")
		rename(store, "Renamed")
		await flush(100)
		// No microtask between the event and the read: the write is synchronous.
		window.dispatchEvent(new Event("pagehide"))
		expect(loadVisuals().find((v) => v.id === "v1")?.name).toBe("Renamed")
	})

	it("a save still capturing when another visual opens keeps that visual's identity", async () => {
		const { puts } = serve({
			list: [stored(), stored({ id: "v2", name: "Other" })],
			fresh: stored(),
		})
		const { store, switchTo } = await openEditor()
		const release = holdCapture()
		rename(store, "Renamed")
		await flush(800)
		await switchTo("v2")
		await act(async () => {
			release()
		})
		expect(store.get(currentVisualIdAtom)).toBe("v2")
		expect(store.get(currentVisualNameAtom)).toBe("Other")
		// An edit of v2 saves to v2, not over v1.
		rename(store, "Other edited")
		await flush(3000)
		expect(puts.map((p) => [p.id, p.name])).toEqual([
			["v1", "Renamed"],
			["v2", "Other edited"],
		])
	})
})
