import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { stringifyJsonDangerous } from "../../../../lib/json"
import type { Dataset } from "../types"
import { datasetContentHash } from "../datasetDedupe"
import { approxCsvBytes } from "../datasetMeta"
import { clearExampleOverlay, installExampleOverlay } from "../exampleOverlay"
import {
	startRealDatasetServer,
	type RealDatasetServer,
} from "../../../../testSupport/realDatasetServer"
import { createHttpStorageAdapter } from "./httpAdapter"
import { CONTENT_MIGRATIONS } from "./migrations"
import { CONTENT_VERSION_HEADER } from "./contentVersionHeader"
import {
	contentVersionHeader,
	isStaleBuild,
	resetStaleBuildForTests,
} from "./staleBuild"

/** The content-version stamps a server written by THIS build carries — i.e.
 *  nothing to migrate. Tests about diffing shouldn't also be tests about
 *  migration, so the default stub serves these. */
const currentVersions = (): Record<string, number> =>
	Object.fromEntries(
		Object.entries(CONTENT_MIGRATIONS).map(([c, spec]) => [
			c,
			spec.currentVersion,
		])
	)

/** Every call fetch received, as "<METHOD> <path>". */
const calls = (mock: ReturnType<typeof vi.fn>): string[] =>
	mock.mock.calls.map(
		([path, init]) => `${(init as RequestInit | undefined)?.method ?? "GET"} ${path}`
	)

const okJson = (body: unknown) =>
	({
		ok: true,
		status: 200,
		json: async () => body,
		// `loadWholeDataset` reads the raw text (it doubles as the diff
		// baseline) and parses it itself.
		text: async () => stringifyJsonDangerous(body as never),
	}) as unknown as Response

const okEmpty = () => ({ ok: true, status: 204 }) as unknown as Response

const failed = () => ({ ok: false, status: 500 }) as unknown as Response

/** `versions` is what GET /api/content-versions answers; pass a partial
 *  record (or `{}`) to exercise the migration paths. */
const stubFetch = (
	impl: (path: string, init?: RequestInit) => Response | Promise<Response>,
	versions: Record<string, number> = currentVersions()
) => {
	const mock = vi.fn(async (path: string, init?: RequestInit) =>
		path === "/api/content-versions" ? okJson(versions) : impl(path, init)
	)
	vi.stubGlobal("fetch", mock)
	return mock
}

afterEach(() => {
	vi.unstubAllGlobals()
})

describe("diffing saves", () => {
	it("PUTs only changed/new items and DELETEs removed ones", async () => {
		const v1 = { id: "v1", name: "One", thumbnail: null }
		const v2 = { id: "v2", name: "Two", thumbnail: null }
		const mock = stubFetch((path) =>
			path === "/api/visuals" ? okJson([v1, v2]) : okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		await adapter.loadVisuals()
		expect(calls(mock)).toEqual([
			"GET /api/visuals",
			"GET /api/content-versions",
		])

		// v1 edited, v2 dropped, v3 added — the stale-but-unchanged case is the
		// point: nothing about v2's absence deletes anything another user made.
		mock.mockClear()
		const v3 = { id: "v3", name: "Three", thumbnail: null }
		await adapter.saveVisuals([{ ...v1, name: "One edited" }, v3] as never)
		expect(calls(mock).sort()).toEqual([
			"DELETE /api/visuals/v2",
			"PUT /api/visuals/v1",
			"PUT /api/visuals/v3",
		])

		// Saving the identical list again transmits nothing.
		mock.mockClear()
		await adapter.saveVisuals([{ ...v1, name: "One edited" }, v3] as never)
		expect(calls(mock)).toEqual([])
	})

	it("uses the id-keyed record shape for embed instances", async () => {
		const mock = stubFetch((path) =>
			path === "/api/embed-instances" ? okJson({ "ei-1": { id: "ei-1" } }) : okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		await adapter.loadEmbedInstances()
		mock.mockClear()
		await adapter.saveEmbedInstances({
			"ei-1": { id: "ei-1" },
			"ei-2": { id: "ei-2" },
		} as never)
		expect(calls(mock)).toEqual(["PUT /api/embed-instances/ei-2"])
	})

	it("retries only what failed: a failed PUT stays out of the baseline", async () => {
		let failPuts = true
		const mock = stubFetch((path, init) => {
			if (path === "/api/folders") return okJson([])
			if (init?.method === "PUT" && failPuts) return failed()
			return okEmpty()
		})
		const adapter = createHttpStorageAdapter()
		await adapter.loadFolders()
		await expect(
			adapter.saveFolders([{ id: "f1", name: "A" }] as never)
		).rejects.toThrow(/500/)

		failPuts = false
		mock.mockClear()
		await adapter.saveFolders([{ id: "f1", name: "A" }] as never)
		expect(calls(mock)).toEqual(["PUT /api/folders/f1"])
	})
})

describe("datasets", () => {
	it("runs two saves of one data set in order, never interleaved", async () => {
		// The first save's body PUT is held open; the second save (one more
		// version) is asked for while it hangs.
		let release: () => void = () => undefined
		const held = new Promise<void>((resolve) => {
			release = resolve
		})
		let holdNext = true
		const mock = stubFetch(async (path, init) => {
			if (holdNext && init?.method === "PUT" && path === "/api/datasets/ds-1") {
				holdNext = false
				await held
			}
			return okEmpty()
		})
		const adapter = createHttpStorageAdapter()
		const v1 = { id: "dv-1", filename: "a.csv", createdAt: 0, rows: [{ a: "1" }] }
		const v2 = { id: "dv-2", filename: "Filtered data", createdAt: 1, rows: [] }
		const first = adapter.saveDatasets({
			"ds-1": { id: "ds-1", name: "One", versions: [v1] },
		} as never)
		const second = adapter.saveDatasets({
			"ds-1": { id: "ds-1", name: "One", versions: [v1, v2] },
		} as never)
		await new Promise((resolve) => setTimeout(resolve, 0))
		release()
		await Promise.all([first, second])
		// The second save's metadata (the one listing dv-2) is the last write.
		expect(calls(mock).filter((c) => c.startsWith("PUT"))).toEqual([
			"PUT /api/datasets/ds-1",
			"PUT /api/datasets/ds-1/versions/dv-1",
			"PUT /api/datasets/ds-1/meta",
			"PUT /api/datasets/ds-1",
			"PUT /api/datasets/ds-1/versions/dv-2",
			"PUT /api/datasets/ds-1/meta",
		])
	})

	it("still runs a queued save after the one before it failed", async () => {
		let failFirst = true
		const mock = stubFetch((_path, init) => {
			if (init?.method === "PUT" && failFirst) {
				failFirst = false
				return failed()
			}
			return okEmpty()
		})
		const adapter = createHttpStorageAdapter()
		const v1 = { id: "dv-1", filename: "a.csv", createdAt: 0, rows: [{ a: "1" }] }
		const first = adapter.saveDatasets({
			"ds-1": { id: "ds-1", name: "One", versions: [v1] },
		} as never)
		const second = adapter.saveDatasets({
			"ds-1": { id: "ds-1", name: "Renamed", versions: [v1] },
		} as never)
		await expect(first).rejects.toThrow(/500/)
		await second
		expect(calls(mock).at(-1)).toBe("PUT /api/datasets/ds-1/meta")
	})

	it("diffs the record and sends uncompressed bodies", async () => {
		const ds1 = { id: "ds-1", name: "One" }
		const mock = stubFetch((path, init) =>
			path === "/api/datasets/ds-1" && !init?.method ? okJson(ds1) : okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		const held = await adapter.loadDataset("ds-1")
		mock.mockClear()
		await adapter.saveDatasets({
			"ds-1": held,
			"ds-2": { id: "ds-2", name: "Two" },
		} as never)
		// The unchanged ds-1 is not transmitted at all. The new ds-2 sends its
		// body and then its metadata — the body write clears the server's
		// stored metadata, so the follow-up is what keeps the index current.
		expect(calls(mock)).toEqual([
			"PUT /api/datasets/ds-2",
			"PUT /api/datasets/ds-2/meta",
		])
	})

	it("sends dataset and version bodies uncompressed, as plain JSON", async () => {
		const ds = {
			id: "ds-1",
			name: "One",
			fields: [],
			versions: [
				{ id: "dv-1", filename: "a.csv", createdAt: 0, rows: [{ a: "1" }] },
			],
		}
		const mock = stubFetch((path) =>
			path === "/api/datasets" ? okJson({}) : okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		await adapter.saveDatasets({ "ds-1": ds } as never)

		const writes = mock.mock.calls.filter(
			([, init]) => (init as RequestInit | undefined)?.method === "PUT"
		)
		expect(writes.length).toBeGreaterThan(0)
		for (const [, init] of writes) {
			const { headers, body } = init as RequestInit
			const names = Object.keys(headers as Record<string, string>).map((h) =>
				h.toLowerCase()
			)
			expect(names).not.toContain("content-encoding")
			expect((headers as Record<string, string>)["content-type"]).toBe(
				"application/json"
			)
			// A string body, not a Blob: nothing re-encoded the JSON.
			expect(typeof body).toBe("string")
			expect(() => JSON.parse(body as string)).not.toThrow()
		}
	})

	it("boots on the metadata index without fetching a single body", async () => {
		const meta = {
			id: "ds-1",
			name: "One",
			fields: [],
			versions: [{ id: "dv-1", filename: "a.csv", createdAt: 0, rowCount: 2 }],
		}
		const mock = stubFetch((path) =>
			path === "/api/datasets?view=index" ? okJson({ "ds-1": meta }) : okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		expect(await adapter.loadDatasetIndex()).toEqual({ "ds-1": meta })
		// The content-version gate runs first — the lazy paths must consult
		// the migration seam — then the body tags and the index; never a body.
		expect(calls(mock)).toEqual([
			"GET /api/content-versions",
			"GET /api/dataset-tags",
			"GET /api/datasets?view=index",
		])
	})

	it("hydrates a dataset the server has no metadata for, and stores the result", async () => {
		const body = {
			id: "ds-old",
			name: "Legacy",
			fields: [],
			versions: [
				{ id: "dv-1", filename: "a.csv", createdAt: 0, rows: [{ a: "1" }] },
			],
		}
		const mock = stubFetch((path) =>
			path === "/api/datasets?view=index"
				? okJson({ "ds-old": null })
				: path === "/api/datasets/ds-old"
					? okJson(body)
					: okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		const index = await adapter.loadDatasetIndex()

		// A null entry is a dataset awaiting hydration, never a missing one.
		// The derived metadata also carries a backfilled contentHash so
		// upload-time dedupe can compare against it without the rows.
		expect(index["ds-old"]).toEqual({
			id: "ds-old",
			name: "Legacy",
			fields: [],
			versions: [
				{
					id: "dv-1",
					filename: "a.csv",
					createdAt: 0,
					rowCount: 1,
					byteSize: approxCsvBytes(body.versions[0].rows),
				},
			],
			contentHash: datasetContentHash(body as never),
		})
		// Derived once and written back — and the stale per-version bodies are
		// re-split from the fresh whole body, since a missing meta means
		// something (an old bundle, a crash) wrote the body without the
		// follow-ups.
		expect(calls(mock)).toEqual([
			"GET /api/content-versions",
			"GET /api/dataset-tags",
			"GET /api/datasets?view=index",
			"GET /api/datasets/ds-old",
			"PUT /api/datasets/ds-old/versions/dv-1",
			"PUT /api/datasets/ds-old/meta",
		])
	})

	it("reads one dataset body by id, and maps a 404 to null", async () => {
		const body = { id: "ds-1", name: "One", fields: [], versions: [] }
		const mock = stubFetch((path) =>
			path === "/api/datasets/ds-1"
				? okJson(body)
				: new Response(null, { status: 404 })
		)
		const adapter = createHttpStorageAdapter()
		expect(await adapter.loadDataset("ds-1")).toEqual(body)
		expect(await adapter.loadDataset("ds-gone")).toBeNull()
		expect(calls(mock)).toEqual([
			"GET /api/content-versions",
			"GET /api/datasets/ds-1",
			"GET /api/datasets/ds-gone",
		])
	})
})

describe("themes", () => {
	it("maps an empty server to null so local first-run seeding applies", async () => {
		stubFetch(() => okJson([]))
		const adapter = createHttpStorageAdapter()
		expect(await adapter.loadThemes()).toBeNull()
	})

	it("returns stored themes as-is", async () => {
		const themes = [{ id: "t1", name: "Custom" }]
		stubFetch(() => okJson(themes))
		const adapter = createHttpStorageAdapter()
		expect(await adapter.loadThemes()).toEqual(themes)
	})
})

// The default-theme pick is SHARED: it seeds every new visualization anyone
// creates on this server, so it must come from the server's settings
// collection, never this browser's localStorage.
describe("the shared default-theme setting", () => {
	it("reads the pick from the settings collection, null when unset", async () => {
		let settings: unknown[] = []
		const mock = stubFetch((path) =>
			path === "/api/settings" ? okJson(settings) : okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		expect(await adapter.loadUserDefaultThemeId()).toBeNull()
		settings = [{ id: "default-theme", themeId: "t-9" }]
		expect(await adapter.loadUserDefaultThemeId()).toBe("t-9")
		expect(calls(mock)).toEqual(["GET /api/settings", "GET /api/settings"])
	})

	it("PUTs the pick to the server so every user's next load sees it", async () => {
		const mock = stubFetch(() => okEmpty())
		const adapter = createHttpStorageAdapter()
		await adapter.saveUserDefaultThemeId("t-9")
		expect(calls(mock)).toEqual(["PUT /api/settings/default-theme"])
		const [, init] = mock.mock.calls[0]
		expect(JSON.parse((init as RequestInit).body as string)).toEqual({
			id: "default-theme",
			themeId: "t-9",
		})
	})
})

describe("content migrations", () => {
	// Themes v1 -> v2 backfills the ordinal-palette fields, so a v1-stamped
	// server is a real, shipped migration to assert against.
	const v1Theme = { id: "t1", name: "Custom" }

	it("migrates server data forward and returns the upgraded shape", async () => {
		stubFetch((path) => (path === "/api/themes" ? okJson([v1Theme]) : okEmpty()), {
			themes: 1,
		})
		const themes = await createHttpStorageAdapter().loadThemes()
		const migrated = themes?.[0] as unknown as Record<string, unknown>
		expect(Array.isArray(migrated.ordinalPalettes)).toBe(true)
		expect(typeof migrated.defaultOrdinalPaletteId).toBe("string")
	})

	it("persists the upgrade and the new stamp, so it happens once per server", async () => {
		const mock = stubFetch(
			(path) => (path === "/api/themes" ? okJson([v1Theme]) : okEmpty()),
			{ themes: 1 }
		)
		await createHttpStorageAdapter().loadThemes()
		expect(calls(mock)).toEqual([
			"GET /api/themes",
			"GET /api/content-versions",
			"PUT /api/themes/t1",
			"PUT /api/content-versions/themes",
		])
		const stamp = mock.mock.calls.at(-1)?.[1] as RequestInit
		expect(stamp.body).toBe(`{"v":${CONTENT_MIGRATIONS.themes.currentVersion}}`)
	})

	it("re-reads as a no-op once the server is stamped current", async () => {
		const mock = stubFetch((path) =>
			path === "/api/themes" ? okJson([v1Theme]) : okEmpty()
		)
		await createHttpStorageAdapter().loadThemes()
		expect(calls(mock)).toEqual(["GET /api/themes", "GET /api/content-versions"])
	})

	// An unstamped server can only hold rows written by a build at the current
	// shape (the stamp shipped with the first server that could outlive an app
	// update). Reading that as v0 would re-run every migration over
	// already-current data, so it must adopt instead — no item writes.
	it("adopts the current version when the server has no stamp", async () => {
		const mock = stubFetch(
			(path) => (path === "/api/themes" ? okJson([v1Theme]) : okEmpty()),
			{}
		)
		const themes = await createHttpStorageAdapter().loadThemes()
		expect(themes).toEqual([v1Theme])
		expect(calls(mock)).toEqual([
			"GET /api/themes",
			"GET /api/content-versions",
			"PUT /api/content-versions/themes",
		])
	})

	it("refuses to load data stamped newer than this build", async () => {
		const ahead = CONTENT_MIGRATIONS.visuals.currentVersion + 1
		stubFetch((path) => (path === "/api/visuals" ? okJson([]) : okEmpty()), {
			visuals: ahead,
		})
		await expect(createHttpStorageAdapter().loadVisuals()).rejects.toThrow(
			/content version/
		)
	})

	it("never writes when it refuses a newer-stamped collection", async () => {
		const mock = stubFetch(
			(path) => (path === "/api/visuals" ? okJson([{ id: "v1" }]) : okEmpty()),
			{ visuals: CONTENT_MIGRATIONS.visuals.currentVersion + 1 }
		)
		await createHttpStorageAdapter().loadVisuals().catch(() => undefined)
		expect(calls(mock).filter((c) => c.startsWith("PUT"))).toEqual([])
	})

	it("refuses rather than persisting a half-migrated collection", async () => {
		// The only unreachable guard otherwise: every shipped migration
		// succeeds on the shapes it's given, so inject one that throws.
		const original = CONTENT_MIGRATIONS.themes
		CONTENT_MIGRATIONS.themes = {
			currentVersion: 2,
			migrations: [
				() => {
					throw new Error("boom")
				},
				(raw) => raw,
			],
		}
		try {
			const mock = stubFetch(
				(path) => (path === "/api/themes" ? okJson([v1Theme]) : okEmpty()),
				{ themes: 0 }
			)
			await expect(createHttpStorageAdapter().loadThemes()).rejects.toThrow(
				/half-migrated/
			)
			expect(calls(mock).filter((c) => c.startsWith("PUT"))).toEqual([])
		} finally {
			CONTENT_MIGRATIONS.themes = original
		}
	})

	it("still returns migrated data when the stamp write fails", async () => {
		stubFetch(
			(path) => {
				if (path === "/api/themes") return okJson([v1Theme])
				if (path.startsWith("/api/content-versions/")) return failed()
				return okEmpty()
			},
			{ themes: 1 }
		)
		const themes = await createHttpStorageAdapter().loadThemes()
		const migrated = themes?.[0] as unknown as Record<string, unknown>
		expect(Array.isArray(migrated.ordinalPalettes)).toBe(true)
	})

	// A server binary older than this bundle has no such route. Same answer as
	// an unstamped server: adopt current. Stubs fetch directly because
	// `stubFetch` always answers the route.
	it("treats a server with no content-versions route as unstamped", async () => {
		const mock = vi.fn(async (path: string) => {
			if (path === "/api/content-versions") {
				return { ok: false, status: 404 } as unknown as Response
			}
			return path === "/api/themes" ? okJson([v1Theme]) : okEmpty()
		})
		vi.stubGlobal("fetch", mock)
		const themes = await createHttpStorageAdapter().loadThemes()
		expect(themes).toEqual([v1Theme])
		expect(calls(mock)).toContain("PUT /api/content-versions/themes")
	})

	// Folders are the one collection the frontend never versioned.
	it("leaves the unversioned folders collection alone", async () => {
		const mock = stubFetch((path) =>
			path === "/api/folders" ? okJson([{ id: "f1" }]) : okEmpty()
		)
		await createHttpStorageAdapter().loadFolders()
		expect(calls(mock)).toEqual(["GET /api/folders"])
	})
})

describe("capabilities", () => {
	it("declares remoteLoad so the atoms perform authoritative loads on mount", () => {
		expect(createHttpStorageAdapter().capabilities.remoteLoad).toBe(true)
	})
})

describe("per-version dataset bodies", () => {
	it("fetches only the version being drawn", async () => {
		const mock = stubFetch((path) =>
			path === "/api/datasets/ds-1/versions/dv-2"
				? okJson({ id: "dv-2", rows: [{ a: "1" }] })
				: okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		expect(await adapter.loadDatasetVersion("ds-1", "dv-2")).toEqual([
			{ a: "1" },
		])
		// Never the whole dataset — that is the entire point.
		expect(calls(mock)).toEqual([
			"GET /api/content-versions",
			"GET /api/datasets/ds-1/versions/dv-2",
		])
	})

	it("falls back to the whole body for a dataset stored before the split, and splits it", async () => {
		const whole = {
			id: "ds-old",
			name: "Legacy",
			fields: [],
			versions: [
				{ id: "dv-1", filename: "a.csv", createdAt: 0, rows: [{ a: "1" }] },
				{ id: "dv-2", filename: "b.csv", createdAt: 1, rows: [{ a: "2" }] },
			],
		}
		// Only the READ 404s — that is what "no per-version body stored yet"
		// looks like. The split's writes succeed, as they would on a real
		// server.
		const mock = stubFetch((path, init) =>
			path.startsWith("/api/datasets/ds-old/versions/")
				? (init?.method ?? "GET") === "GET"
					? new Response(null, { status: 404 })
					: okEmpty()
				: path === "/api/datasets/ds-old"
					? okJson(whole)
					: okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		expect(await adapter.loadDatasetVersion("ds-old", "dv-2")).toEqual([
			{ a: "2" },
		])

		const made = calls(mock)
		expect(made).toContain("GET /api/datasets/ds-old/versions/dv-2")
		expect(made).toContain("GET /api/datasets/ds-old")
		// Split on the way through, so the next open costs one version.
		expect(made).toContain("PUT /api/datasets/ds-old/versions/dv-1")
		expect(made).toContain("PUT /api/datasets/ds-old/versions/dv-2")
	})

	it("reports a version of a dataset the server does not have as null", async () => {
		const mock = stubFetch(() => new Response(null, { status: 404 }))
		const adapter = createHttpStorageAdapter()
		expect(await adapter.loadDatasetVersion("ds-gone", "dv-1")).toBeNull()
		expect(calls(mock)).toEqual([
			"GET /api/content-versions",
			"GET /api/datasets/ds-gone/versions/dv-1",
			"GET /api/datasets/ds-gone",
		])
	})

	// The regression that shipped in the first cut: the save updated its
	// record of what the server holds BEFORE diffing against it, so the
	// removed set was always empty and deleted versions' rows stayed on the
	// server (servable) forever.
	it("DELETEs a removed version's body first, and the metadata last", async () => {
		const v = (id: string) => ({ id, filename: `${id}.csv`, createdAt: 0, rows: [{ a: id }] })
		const stored = {
			id: "ds-1",
			name: "One",
			fields: [],
			latestVersionId: "dv-1",
			versions: [v("dv-1"), v("dv-2")],
		}
		const mock = stubFetch((path, init) =>
			path === "/api/datasets/ds-1" && !init?.method ? okJson(stored) : okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		const held = (await adapter.loadDataset("ds-1")) as never as typeof stored
		mock.mockClear()
		const without = { ...held, versions: held.versions.slice(0, 1) }
		await adapter.saveDatasets({ "ds-1": without } as never, { "ds-1": held } as never)
		const made = calls(mock)
		// The delete goes BEFORE the body: the server may refuse it (a chart
		// still uses the version), and nothing must have been replaced then.
		expect(made[0]).toBe("DELETE /api/datasets/ds-1/versions/dv-2")
		expect(made[1]).toBe("PUT /api/datasets/ds-1")
		// Metadata still goes LAST — a crash mid-sequence must read as
		// un-hydrated, never as stale.
		expect(made[made.length - 1]).toBe("PUT /api/datasets/ds-1/meta")
	})

	it("stops a save whose version delete the server refuses, before the body", async () => {
		const v = (id: string) => ({ id, filename: `${id}.csv`, createdAt: 0, rows: [{ a: id }] })
		const stored = { id: "ds-1", name: "One", fields: [], versions: [v("dv-1"), v("dv-2")] }
		const mock = stubFetch((path, init) => {
			if (path === "/api/datasets/ds-1" && !init?.method) return okJson(stored)
			if (init?.method === "DELETE") return { ok: false, status: 423 } as unknown as Response
			return okEmpty()
		})
		const adapter = createHttpStorageAdapter()
		const held = (await adapter.loadDataset("ds-1")) as never as typeof stored
		mock.mockClear()
		const without = { ...held, versions: held.versions.slice(0, 1) }
		await expect(
			adapter.saveDatasets({ "ds-1": without } as never, { "ds-1": held } as never)
		).rejects.toMatchObject({ name: "DatasetInUseError" })
		expect(calls(mock)).toEqual(["DELETE /api/datasets/ds-1/versions/dv-2"])
		expect(adapter.isDatasetSaved?.(without as never)).toBe(false)
	})

	it("names every version the server refused, and none when one refusal named none", async () => {
		const v = (id: string) => ({ id, filename: `${id}.csv`, createdAt: 0, rows: [{ a: id }] })
		const stored = {
			id: "ds-1",
			name: "One",
			fields: [],
			versions: [v("dv-1"), v("dv-2"), v("dv-3"), v("dv-4")],
		}
		const refuse = (named: boolean) => {
			stubFetch((path, init) => {
				if (path === "/api/datasets/ds-1" && !init?.method) return okJson(stored)
				if (init?.method !== "DELETE") return okEmpty()
				const versionId = path.split("/").pop() ?? ""
				// dv-4 goes; the server keeps the other two, each naming itself
				// (or, from an older server, naming nothing).
				if (versionId === "dv-4") return okEmpty()
				return {
					ok: false,
					status: 423,
					json: async () => (named ? { error: "in use", versionIds: [versionId] } : {}),
				} as unknown as Response
			})
		}
		refuse(true)
		const adapter = createHttpStorageAdapter()
		const held = (await adapter.loadDataset("ds-1")) as never as typeof stored
		const without = { ...held, versions: held.versions.slice(0, 1) }
		const error = await adapter
			.saveDatasets({ "ds-1": without } as never, { "ds-1": held } as never)
			.catch((e: unknown) => e)
		expect(error).toMatchObject({ name: "DatasetInUseError" })
		expect([...(error as { versionIds: string[] }).versionIds].sort()).toEqual(["dv-2", "dv-3"])

		refuse(false)
		const again = createHttpStorageAdapter()
		const copy = (await again.loadDataset("ds-1")) as never as typeof stored
		await expect(
			again.saveDatasets(
				{ "ds-1": { ...copy, versions: copy.versions.slice(0, 1) } } as never,
				{ "ds-1": copy } as never
			)
		).rejects.toMatchObject({ name: "DatasetInUseError", versionIds: [] })
	})

	it("re-uploads no rows for a metadata-only version edit", async () => {
		const rows = [{ a: "1" }]
		const v1 = { id: "dv-1", filename: "a.csv", createdAt: 0, rows }
		const ds = {
			id: "ds-1",
			name: "One",
			fields: [],
			latestVersionId: "dv-1",
			versions: [v1],
		}
		const mock = stubFetch(() => okEmpty())
		const adapter = createHttpStorageAdapter()
		await adapter.saveDatasets({ "ds-1": ds } as never)
		mock.mockClear()
		// A note edit maps the version into a NEW object around the SAME rows
		// array — the skip-cache must key on the rows, or this re-uploads the
		// full row payload to persist a one-line note.
		const noted = { ...ds, versions: [{ ...v1, note: "checked" }] }
		await adapter.saveDatasets({ "ds-1": noted } as never)
		const made = calls(mock)
		expect(made).toContain("PUT /api/datasets/ds-1")
		expect(made).not.toContain("PUT /api/datasets/ds-1/versions/dv-1")
	})

	it("does not write metadata over a failed version sync", async () => {
		let failVersionPuts = true
		const ds = {
			id: "ds-1",
			name: "One",
			fields: [],
			latestVersionId: "dv-1",
			versions: [
				{ id: "dv-1", filename: "a.csv", createdAt: 0, rows: [{ a: "1" }] },
			],
		}
		const mock = stubFetch((path, init) =>
			failVersionPuts &&
			path.includes("/versions/") &&
			init?.method === "PUT"
				? failed()
				: okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		// The body PUT nulled the server's meta; writing fresh meta over the
		// FAILED version sync would mask the stale version bodies from every
		// future repair pass — leaving meta null keeps the dataset flagged
		// for hydration instead.
		await expect(
			adapter.saveDatasets({ "ds-1": ds } as never)
		).rejects.toThrow(/500/)
		expect(calls(mock)).not.toContain("PUT /api/datasets/ds-1/meta")

		expect(adapter.isDatasetSaved?.(ds as never)).toBe(false)

		// And the failed save stayed out of the baseline: the retry of the
		// same copy finishes it — its body is the stored one already, so the
		// version rows and the metadata go, and the body is not sent again.
		failVersionPuts = false
		mock.mockClear()
		await adapter.saveDatasets({ "ds-1": ds } as never)
		expect(calls(mock)).toEqual([
			"PUT /api/datasets/ds-1/versions/dv-1",
			"PUT /api/datasets/ds-1/meta",
		])
		expect(adapter.isDatasetSaved?.(ds as never)).toBe(true)
	})

	it("marks body PUTs as versions-managed so the server keeps version rows", async () => {
		const mock = stubFetch(() => okEmpty())
		const adapter = createHttpStorageAdapter()
		await adapter.saveDatasets({
			"ds-1": { id: "ds-1", name: "One", fields: [], versions: [] },
		} as never)
		const put = mock.mock.calls.find(
			([path, init]) =>
				path === "/api/datasets/ds-1" &&
				(init as RequestInit | undefined)?.method === "PUT"
		)
		expect((put?.[1] as RequestInit).headers).toMatchObject({
			"x-vis-versions-managed": "1",
		})
	})

	it("retries a failed hydration read once instead of dropping the dataset", async () => {
		let first = true
		const body = { id: "ds-1", name: "One", fields: [], versions: [] }
		stubFetch((path) => {
			if (path === "/api/datasets?view=index") return okJson({ "ds-1": null })
			if (path === "/api/datasets/ds-1") {
				if (first) {
					first = false
					return failed()
				}
				return okJson(body)
			}
			return okEmpty()
		})
		const adapter = createHttpStorageAdapter()
		// One transient blip must not remove the dataset from the session's
		// whole index — an embed validating a pinned version against the index
		// would render a false "version no longer exists" for the visual.
		const index = await adapter.loadDatasetIndex()
		expect(index["ds-1"]).toMatchObject({ id: "ds-1", name: "One" })
	})
})

describe("a save that removes many versions (the real server)", () => {
	let real: RealDatasetServer
	beforeEach(async () => {
		real = await startRealDatasetServer()
	})
	afterEach(async () => {
		await real.close()
	})

	it("removes 600 versions in one save, naming the save once however many it removes", { timeout: 60_000 }, async () => {
		const ver = (id: string) => ({ id, filename: `${id}.csv`, createdAt: 0, rows: [{ a: id }] })
		const all = Array.from({ length: 601 }, (_, i) => ver(`v${i}`))
		const full = {
			id: "ds-many",
			name: "Many",
			fields: [],
			latestVersionId: "v600",
			versions: all,
		} as never as Dataset
		const adapter = createHttpStorageAdapter()
		await adapter.saveDatasets({ "ds-many": full })
		expect(real.listedVersionIds("ds-many")).toHaveLength(601)

		// Version DELETEs in flight at once, and the body PUT's headers.
		let deleting = 0
		let mostDeleting = 0
		let bodyHeaders: Record<string, string> = {}
		real.hooks.before = (method, path, init) => {
			if (method === "DELETE") mostDeleting = Math.max(mostDeleting, ++deleting)
			if (method === "PUT" && path === "/api/datasets/ds-many") {
				bodyHeaders = (init?.headers ?? {}) as Record<string, string>
			}
		}
		real.hooks.after = (method) => {
			if (method === "DELETE") deleting--
		}
		const kept = { ...full, latestVersionId: "v0", versions: all.slice(0, 1) } as never as Dataset
		await adapter.saveDatasets({ "ds-many": kept }, { "ds-many": full })

		expect(real.statuses.filter((s) => s.status >= 400)).toEqual([])
		expect((await real.body("ds-many"))?.versions.map((v) => v.id)).toEqual(["v0"])
		expect(real.listedVersionIds("ds-many")).toEqual(["v0"])
		expect(real.storedVersionIds("ds-many")).toEqual(["v0"])
		expect(adapter.isDatasetSaved?.(kept)).toBe(true)
		// One short value names the save's removals, however many there are.
		const removalHeaders = Object.entries(bodyHeaders).filter(([name]) => name.startsWith("x-vis-"))
		expect(removalHeaders.reduce((n, [name, value]) => n + name.length + value.length, 0)).toBeLessThan(
			120
		)
		// Not hundreds at once.
		expect(mostDeleting).toBeGreaterThan(1)
		expect(mostDeleting).toBeLessThanOrEqual(8)
	})
})

describe("the migration gate on lazy reads", () => {
	it("refuses a lazy read when the server's datasets are stamped newer", async () => {
		stubFetch(() => okEmpty(), { datasets: 999 })
		const adapter = createHttpStorageAdapter()
		await expect(adapter.loadDatasetIndex()).rejects.toThrow(/newer/i)
		await expect(adapter.loadDatasetVersion("ds-1", "dv-1")).rejects.toThrow(
			/newer/i
		)
	})

	it("stamps an unstamped server as current, once, and proceeds", async () => {
		const mock = stubFetch((path) =>
			path === "/api/datasets?view=index" ? okJson({}) : okEmpty()
		, {})
		const adapter = createHttpStorageAdapter()
		await adapter.loadDatasetIndex()
		await adapter.loadDatasetIndex()
		const stamps = calls(mock).filter((c) =>
			c.startsWith("PUT /api/content-versions/datasets")
		)
		expect(stamps).toHaveLength(1)
	})
})

describe("data set content migrations write back one data set at a time", () => {
	// No data set migration has shipped since the format was versioned, so a
	// temporary one stands in: v1 → v2 adds " (v2)" to the name, and leaves a
	// name that has it alone (idempotent, as `migrations.ts` asks).
	const original = CONTENT_MIGRATIONS.datasets
	const renaming = (raw: unknown): unknown =>
		Object.fromEntries(
			Object.entries(raw as Record<string, { name: string }>).map(([id, d]) => [
				id,
				d.name.endsWith(" (v2)") ? d : { ...d, name: `${d.name} (v2)` },
			])
		)
	beforeEach(() => {
		CONTENT_MIGRATIONS.datasets = { currentVersion: 2, migrations: [(raw) => raw, renaming] }
	})
	afterEach(() => {
		CONTENT_MIGRATIONS.datasets = original
	})

	const v1 = { id: "dv-1", filename: "a.csv", createdAt: 0, rows: [{ a: "1" }] }
	const tagged = (body: unknown, etag: string, status = 200) =>
		({
			ok: status >= 200 && status < 300,
			status,
			headers: new Headers({ etag }),
			json: async () => body,
			text: async () => stringifyJsonDangerous(body as never),
		}) as unknown as Response

	/** A server holding three data sets stamped at v1; "c" is already in the
	 *  v2 shape. A body PUT is stored and answers a new tag; `refuse` names a
	 *  data set whose next body PUT fails (500). */
	const server = () => {
		const held: Record<string, { body: { id: string; name: string }; tag: string }> = {
			a: { body: { id: "a", name: "A", versions: [v1] } as never, tag: '"ta"' },
			b: { body: { id: "b", name: "B", versions: [v1] } as never, tag: '"tb"' },
			c: { body: { id: "c", name: "C (v2)", versions: [v1] } as never, tag: '"tc"' },
		}
		const refuse = new Set<string>()
		let n = 0
		const mock = stubFetch(
			(path, init) => {
				if (path === "/api/datasets?view=index") {
					return okJson(Object.fromEntries(Object.keys(held).map((id) => [id, null])))
				}
				const body = /^\/api\/datasets\/([^/?]+)$/.exec(path)
				const entry = body ? held[body[1]!] : undefined
				if (!body || !entry) return okEmpty()
				if (!init?.method) return tagged(entry.body, entry.tag)
				if (init.method !== "PUT") return okEmpty()
				if (refuse.delete(body[1]!)) return failed()
				entry.body = JSON.parse(init.body as string) as never
				entry.tag = `"new-${++n}"`
				return tagged(null, entry.tag, 204)
			},
			{ datasets: 1 }
		)
		const ifMatchOf = (call: string): string | undefined => {
			const found = mock.mock.calls.find(
				([path, init]) => `${(init as RequestInit | undefined)?.method ?? "GET"} ${path}` === call
			)
			return ((found?.[1] as RequestInit | undefined)?.headers as Record<string, string>)?.[
				"if-match"
			]
		}
		return { held, refuse, mock, ifMatchOf }
	}

	it("saves each migrated data set under the tag of the body it read, then stamps", async () => {
		const { held, mock, ifMatchOf } = server()
		const adapter = createHttpStorageAdapter()
		const read = await adapter.loadDataset("a")
		expect(read?.name).toBe("A (v2)")
		expect(ifMatchOf("PUT /api/datasets/a")).toBe('"ta"')
		expect(ifMatchOf("PUT /api/datasets/b")).toBe('"tb"')
		expect(held.b.body.name).toBe("B (v2)")
		// "c" was already in shape: read, and not written.
		expect(calls(mock)).toContain("GET /api/datasets/c")
		expect(calls(mock)).not.toContain("PUT /api/datasets/c")
		// One data set at a time, never the whole corpus; the stamp comes
		// after every write.
		expect(calls(mock)).not.toContain("GET /api/datasets")
		const stamp = calls(mock).indexOf("PUT /api/content-versions/datasets")
		expect(stamp).toBeGreaterThan(calls(mock).lastIndexOf("PUT /api/datasets/b/meta"))
		expect(stamp).toBeGreaterThan(calls(mock).lastIndexOf("PUT /api/datasets/a/meta"))
	})

	it("does not stamp while a write failed, and tries again on the next read", async () => {
		const { held, refuse, mock, ifMatchOf } = server()
		refuse.add("b")
		const adapter = createHttpStorageAdapter()
		const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
		await expect(adapter.loadDataset("a")).rejects.toThrow(/not stamped/)
		quiet.mockRestore()
		expect(calls(mock)).not.toContain("PUT /api/content-versions/datasets")
		expect(held.a.body.name).toBe("A (v2)")
		expect(held.b.body.name).toBe("B")

		mock.mockClear()
		await adapter.loadDataset("a")
		// "a" landed the first time and is not sent again; "b" is, under the
		// tag of the body this pass read.
		expect(calls(mock)).not.toContain("PUT /api/datasets/a")
		expect(ifMatchOf("PUT /api/datasets/b")).toBe('"tb"')
		expect(held.b.body.name).toBe("B (v2)")
		expect(calls(mock)).toContain("PUT /api/content-versions/datasets")
	})

	describe("two tabs bringing the data sets forward at once (the real server)", () => {
		const v1Body = (id: string, name: string) => ({
			id,
			name,
			fields: [],
			createdAt: 0,
			latestVersionId: "dv-1",
			versions: [v1],
		})
		let real: RealDatasetServer
		beforeEach(async () => {
			real = await startRealDatasetServer()
			// Two data sets in the old shape, on a server stamped at v1.
			await createHttpStorageAdapter().saveDatasets({
				a: v1Body("a", "A") as never,
				b: v1Body("b", "B") as never,
			})
			const stamped = await fetch("/api/content-versions/datasets", {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: '{"v":1}',
			})
			expect(stamped.status).toBe(204)
		})
		afterEach(async () => {
			await real.close()
		})

		it("the tab refused because the other brought a data set forward first counts it done", async () => {
			const first = createHttpStorageAdapter()
			const second = createHttpStorageAdapter()
			// The second tab's whole pass runs just before the first tab's
			// write of "a" reaches the server, so that write names a body the
			// second tab has replaced.
			let raced = false
			real.hooks.before = async (method, path) => {
				if (raced || method !== "PUT" || path !== "/api/datasets/a") return
				raced = true
				await second.loadDatasetIndex()
			}
			const index = await first.loadDatasetIndex()
			expect(raced).toBe(true)
			expect(real.statuses).toContainEqual({ request: "PUT /api/datasets/a", status: 412 })
			expect(Object.keys(index).sort()).toEqual(["a", "b"])
			expect((await real.body("a"))?.name).toBe("A (v2)")
			expect((await real.body("b"))?.name).toBe("B (v2)")
			const stamps = (await (await fetch("/api/content-versions")).json()) as Record<string, number>
			expect(stamps.datasets).toBe(2)
		})

		it("a body still in the old shape after a refusal is brought forward and saved again", async () => {
			const tab = createHttpStorageAdapter()
			// An older build saves "a" (still the old shape, with a version of
			// its own) between this tab's read and its write.
			const old = createHttpStorageAdapter()
			let raced = false
			real.hooks.before = async (method, path) => {
				if (raced || method !== "PUT" || path !== "/api/datasets/a") return
				raced = true
				const current = await old.loadDataset("a")
				if (!current) throw new Error("no a")
				const added = {
					...current,
					name: "A",
					versions: [...current.versions, { ...v1, id: "dv-old" }],
				}
				await old.saveDatasets({ a: added }, { a: current })
			}
			await tab.loadDatasetIndex()
			expect(raced).toBe(true)
			const a = await real.body("a")
			expect(a?.name).toBe("A (v2)")
			expect(a?.versions.map((v) => v.id)).toEqual(["dv-1", "dv-old"])
		})

		it("a data set whose save stays refused is left behind, and the library still loads", async () => {
			// A step that also drops version "dv-drop", which a chart holds:
			// that data set's save is refused (423) every time it is tried.
			CONTENT_MIGRATIONS.datasets = {
				currentVersion: 2,
				migrations: [
					(raw) => raw,
					(raw) =>
						Object.fromEntries(
							Object.entries(renaming(raw) as Record<string, { versions: { id: string }[] }>).map(
								([id, d]) => [id, { ...d, versions: d.versions.filter((v) => v.id !== "dv-drop") }]
							)
						),
				],
			}
			await createHttpStorageAdapter().saveDatasets({
				c: { ...v1Body("c", "C"), versions: [v1, { ...v1, id: "dv-drop" }] } as never,
			})
			await real.putVisual({ id: "vs-drop", name: "Holds it", datasetId: "c", dataVersionIds: ["dv-drop"] })

			const tab = createHttpStorageAdapter()
			const errors: unknown[] = []
			const quiet = vi.spyOn(console, "error").mockImplementation((...args) => {
				errors.push(args)
			})
			const index = await tab.loadDatasetIndex()
			quiet.mockRestore()
			// Every data set is listed; the two that could be brought forward
			// were, and the one refused each time is left as it was.
			expect(Object.keys(index).sort()).toEqual(["a", "b", "c"])
			expect((await real.body("a"))?.name).toBe("A (v2)")
			expect((await real.body("b"))?.name).toBe("B (v2)")
			expect((await real.body("c"))?.versions.map((v) => v.id)).toEqual(["dv-1", "dv-drop"])
			// Tried a few times, each a fresh read; no more.
			const tries = real.statuses.filter((s) => s.request === "DELETE /api/datasets/c/versions/dv-drop")
			expect(tries.map((s) => s.status)).toEqual([423, 423, 423])
			expect(
				errors.some((args) => String((args as unknown[])[0]).includes("data set c could not"))
			).toBe(true)
			// Not stamped current: the next session tries again.
			const stamps = (await (await fetch("/api/content-versions")).json()) as Record<string, number>
			expect(stamps.datasets).toBe(1)
			// The others open; the one left behind is not handed out in a shape
			// this build does not read.
			expect((await tab.loadDataset("a"))?.name).toBe("A (v2)")
			await expect(tab.loadDataset("c")).rejects.toThrow(/older format/)
		})
	})

	it("snapshot.datasets migrates in memory and writes nothing", async () => {
		const mock = stubFetch(
			(path) =>
				path === "/api/datasets"
					? okJson({ a: { id: "a", name: "A", versions: [v1] } })
					: okEmpty(),
			{ datasets: 1 }
		)
		const all = await createHttpStorageAdapter().snapshot.datasets()
		expect(all.a?.name).toBe("A (v2)")
		expect(calls(mock)).toEqual(["GET /api/datasets", "GET /api/content-versions"])
	})
})

describe("the example sandbox in server mode", () => {
	const seedDs = {
		id: "ds-seed",
		name: "Seed data",
		fields: [],
		versions: [{ id: "dv-seed", filename: "seed.csv", createdAt: 0, rows: [{ a: "1" }] }],
	}
	const seedDsMeta = {
		id: "ds-seed",
		name: "Seed data",
		fields: [],
		versions: [{ id: "dv-seed", filename: "seed.csv", createdAt: 0, rowCount: 1 }],
	}
	const seedVisual = {
		id: "seed-1",
		name: "Example",
		datasetId: "ds-seed",
		themeId: "th-seed",
		folderId: "f-seed",
		// The eight PNG signature bytes — anything less is never uploaded.
		thumbnail: "data:image/png;base64,iVBORw0KGgo=",
	}
	const seedTheme = { id: "th-seed", name: "Seed theme", isSystem: false }
	const seedFolder = { id: "f-seed", name: "Examples", parentId: null, createdAt: 0 }

	/** As main.tsx installs it in server mode: nothing adopted up front. */
	const installSandbox = () =>
		installExampleOverlay(
			{
				visuals: [seedVisual],
				folders: [seedFolder],
				datasets: { "ds-seed": seedDs },
				themes: [seedTheme],
				userDefaultThemeId: "th-seed",
			} as never,
			[]
		)

	/** A server holding the given rows; everything else answers empty. */
	const server = (held: {
		visuals?: unknown[]
		folders?: unknown[]
		themes?: unknown[]
		index?: Record<string, unknown>
		bodies?: Record<string, unknown>
	}) =>
		stubFetch((path) => {
			if (path === "/api/visuals") return okJson(held.visuals ?? [])
			if (path === "/api/folders") return okJson(held.folders ?? [])
			if (path === "/api/themes") return okJson(held.themes ?? [])
			if (path === "/api/datasets?view=index") return okJson(held.index ?? {})
			const body = /^\/api\/datasets\/([^/?]+)$/.exec(path)
			if (body && held.bodies?.[body[1]!]) return okJson(held.bodies[body[1]!])
			return okEmpty()
		})

	/** What the atoms do at boot: the four collection loads. */
	const boot = async (adapter: ReturnType<typeof createHttpStorageAdapter>) => {
		await adapter.loadVisuals()
		await adapter.loadFolders()
		await adapter.loadThemes()
		await adapter.loadDatasetIndex()
	}

	afterEach(() => {
		clearExampleOverlay()
	})

	it("merges the examples into every load, and serves their rows from memory", async () => {
		installSandbox()
		const own = { id: "v1", name: "Mine", thumbnail: null }
		const mock = server({ visuals: [own] })
		const adapter = createHttpStorageAdapter()
		expect((await adapter.loadVisuals()).map((v) => v.id)).toEqual(["v1", "seed-1"])
		expect((await adapter.loadFolders()).map((f) => f.id)).toEqual(["f-seed"])
		expect(await adapter.loadThemes()).toBeNull()
		expect(Object.keys(await adapter.loadDatasetIndex())).toEqual(["ds-seed"])
		// The server has never heard of a seed dataset: no request for one.
		mock.mockClear()
		expect(await adapter.loadDataset("ds-seed")).toEqual(seedDs)
		expect(await adapter.loadDatasetVersion("ds-seed", "dv-seed")).toEqual([{ a: "1" }])
		expect(calls(mock)).toEqual([])
	})

	it("a snapshot that finds an example on the server adopts nothing a save would act on", async () => {
		installSandbox()
		const mock = server({})
		const adapter = createHttpStorageAdapter()
		await boot(adapter)
		const list = await adapter.loadVisuals()
		// Another tab has since kept the example as its own, and edited it.
		const theirs = { ...seedVisual, name: "Edited elsewhere" }
		server({ visuals: [theirs], folders: [seedFolder], themes: [seedTheme] })
		expect((await adapter.snapshot.visuals()).find((v) => v.id === "seed-1")?.name).toBe(
			"Edited elsewhere"
		)
		await adapter.snapshot.folders()
		await adapter.snapshot.themes()
		// This session's copy of the example is still its own sandbox copy:
		// a save never sends it over theirs.
		const sent = server({ visuals: [theirs], folders: [seedFolder], themes: [seedTheme] })
		await adapter.saveVisuals(list)
		expect(calls(sent).filter((c) => !c.startsWith("GET"))).toEqual([])
		void mock
	})

	it("a snapshot of folders does not stand in for the read a save needs first", async () => {
		installSandbox()
		const mock = server({ folders: [seedFolder] })
		const adapter = createHttpStorageAdapter()
		await adapter.snapshot.folders()
		mock.mockClear()
		await adapter.saveFolders([])
		// The save first reads what the server holds (the boot read), which
		// the snapshot did not count as.
		expect(calls(mock)).toContain("GET /api/folders")
	})

	it("never writes an edited or deleted example to the server", async () => {
		installSandbox()
		const mock = server({})
		const adapter = createHttpStorageAdapter()
		await boot(adapter)
		mock.mockClear()
		await adapter.saveVisuals([{ ...seedVisual, name: "Edited" }] as never)
		await adapter.saveVisuals([] as never)
		await adapter.saveFolders([{ ...seedFolder, name: "Edited" }] as never)
		await adapter.saveDatasets({ "ds-seed": { ...seedDs, name: "Edited" } } as never)
		await adapter.deleteDatasets(["ds-seed"])
		await adapter.saveThemes([{ ...seedTheme, name: "Edited" }] as never)
		expect(calls(mock)).toEqual([])
	})

	it("persists a copy of an example together with the seed rows it points at", async () => {
		installSandbox()
		const mock = server({})
		const adapter = createHttpStorageAdapter()
		await boot(adapter)
		mock.mockClear()
		const copy = { ...seedVisual, id: "v-copy", name: "Example (copy)" }
		await adapter.saveVisuals([seedVisual, copy] as never)
		const made = calls(mock)
		expect(made).toContain("PUT /api/visuals/v-copy")
		expect(made).not.toContain("PUT /api/visuals/seed-1")
		// The dataset goes up as the usual triplet, plus the theme and folder.
		expect(made).toContain("PUT /api/datasets/ds-seed")
		expect(made).toContain("PUT /api/datasets/ds-seed/versions/dv-seed")
		expect(made).toContain("PUT /api/datasets/ds-seed/meta")
		expect(made).toContain("PUT /api/themes/th-seed")
		expect(made).toContain("PUT /api/folders/f-seed")

		// Promoted rows are the user's now: unchanged, they are not re-sent;
		// edited, they sync like anything else.
		mock.mockClear()
		await adapter.saveThemes([seedTheme] as never)
		await adapter.saveFolders([seedFolder] as never)
		expect(calls(mock)).toEqual([])
		await adapter.saveThemes([{ ...seedTheme, name: "Renamed" }] as never)
		expect(calls(mock)).toEqual(["PUT /api/themes/th-seed"])
	})

	it("adopts examples a library already holds from the old persist-once seeding", async () => {
		installSandbox()
		const persisted = { ...seedVisual, name: "Mine now" }
		const mock = server({
			visuals: [persisted],
			folders: [seedFolder],
			themes: [seedTheme],
			index: { "ds-seed": seedDsMeta },
		})
		const adapter = createHttpStorageAdapter()
		const loaded = await adapter.loadVisuals()
		// One copy — the server's — not a second from the bundle.
		expect(loaded.map((v) => v.id)).toEqual(["seed-1"])
		expect(loaded[0]!.name).toBe("Mine now")
		await adapter.loadFolders()
		await adapter.loadThemes()
		await adapter.loadDatasetIndex()
		mock.mockClear()
		// Theirs to edit and to delete, like any other row.
		await adapter.saveVisuals([{ ...persisted, name: "Edited" }] as never)
		expect(calls(mock)).toEqual(["PUT /api/visuals/seed-1"])
		mock.mockClear()
		await adapter.saveVisuals([] as never)
		expect(calls(mock)).toEqual(["DELETE /api/visuals/seed-1"])
	})

	it("learns what the server holds before promoting, even ahead of the boot loads", async () => {
		installSandbox()
		const mock = server({
			folders: [seedFolder],
			themes: [seedTheme],
			index: { "ds-seed": seedDsMeta },
		})
		const adapter = createHttpStorageAdapter()
		// Only the visuals have loaded when the copy is saved.
		await adapter.loadVisuals()
		mock.mockClear()
		const copy = { ...seedVisual, id: "v-copy", name: "Example (copy)" }
		await adapter.saveVisuals([seedVisual, copy] as never)
		const made = calls(mock)
		expect(made).toContain("GET /api/folders")
		expect(made).toContain("GET /api/themes")
		expect(made).toContain("GET /api/datasets?view=index")
		expect(made).toContain("PUT /api/visuals/v-copy")
		// The library's own copies of the seed rows are NOT overwritten; the
		// only writes are the copy itself and its preview (a multipart file).
		expect(made.filter((c) => c.startsWith("PUT "))).toEqual([
			"PUT /api/visuals/v-copy",
			"PUT /api/visuals/v-copy/thumbnail",
		])
	})

	it("reads a seed dataset from the server when the library holds its own copy", async () => {
		installSandbox()
		const theirs = { ...seedDs, name: "Seed data, edited" }
		server({ index: { "ds-seed": seedDsMeta }, bodies: { "ds-seed": theirs } })
		const adapter = createHttpStorageAdapter()
		await adapter.loadVisuals()
		// No index load yet — the adapter must find out rather than assume.
		expect(await adapter.loadDataset("ds-seed")).toEqual(theirs)
	})

	it("joins an in-flight index load instead of issuing a second one", async () => {
		installSandbox()
		const mock = server({})
		const adapter = createHttpStorageAdapter()
		await Promise.all([adapter.loadDatasetIndex(), adapter.loadDatasetIndex()])
		expect(calls(mock).filter((c) => c === "GET /api/datasets?view=index")).toHaveLength(1)
	})
})

describe("multipart thumbnail uploads", () => {
	/** base64 of the eight PNG signature bytes — a valid PNG data URL prefix. */
	const PNG_A = "data:image/png;base64,iVBORw0KGgo="
	const PNG_B = "data:image/png;base64,iVBORw0KGgoAAAA="

	const bodyOf = (mock: ReturnType<typeof vi.fn>, path: string): unknown =>
		(mock.mock.calls.find(([p]) => p === path)?.[1] as RequestInit | undefined)?.body

	const loadAdapter = async (visuals: unknown[]) => {
		const mock = stubFetch((path) =>
			path === "/api/visuals" ? okJson(visuals) : okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		await adapter.loadVisuals()
		mock.mockClear()
		return { mock, adapter }
	}

	it("sends the thumbnail as a multipart PNG file, never inside the JSON", async () => {
		const v1 = { id: "v1", name: "One", thumbnail: null }
		const { mock, adapter } = await loadAdapter([v1])
		await adapter.saveVisuals([
			{ ...v1, name: "Renamed", thumbnail: PNG_A, thumbnailAt: 5 },
		] as never)
		expect(calls(mock)).toEqual([
			"PUT /api/visuals/v1",
			"PUT /api/visuals/v1/thumbnail",
		])

		const json = bodyOf(mock, "/api/visuals/v1") as string
		expect(JSON.parse(json)).toEqual({ id: "v1", name: "Renamed", thumbnailAt: 5 })
		expect(json).not.toContain("thumbnail\"")

		const [, init] = mock.mock.calls[1] as [string, RequestInit]
		// No content-type: the browser sets the multipart boundary itself. The
		// write still names the content version like every visuals write, and
		// carries the capture stamp.
		expect(init.headers).toEqual({
			[CONTENT_VERSION_HEADER]: String(CONTENT_MIGRATIONS.visuals.currentVersion),
			"x-vis-thumbnail-at": "5",
		})
		expect(init.body).toBeInstanceOf(FormData)
		const part = (init.body as FormData).get("thumbnail") as File
		expect(part.type).toBe("image/png")
		expect(part.name).toBe("thumbnail.png")
	})

	it("re-saves the JSON alone while the thumbnail is unchanged", async () => {
		const v1 = { id: "v1", name: "One", thumbnail: PNG_A }
		const { mock, adapter } = await loadAdapter([v1])
		await adapter.saveVisuals([{ ...v1, name: "Renamed" }] as never)
		expect(calls(mock)).toEqual(["PUT /api/visuals/v1"])
		expect(JSON.parse(bodyOf(mock, "/api/visuals/v1") as string)).toEqual({
			id: "v1",
			name: "Renamed",
		})

		// A new capture alone sends only the picture; a later save of the same
		// capture does not send it again.
		mock.mockClear()
		await adapter.saveVisuals([{ ...v1, name: "Renamed", thumbnail: PNG_B }] as never)
		expect(calls(mock)).toEqual(["PUT /api/visuals/v1/thumbnail"])
		mock.mockClear()
		await adapter.saveVisuals([
			{ ...v1, name: "Renamed again", thumbnail: PNG_B },
		] as never)
		expect(calls(mock)).toEqual(["PUT /api/visuals/v1"])
	})

	it("clears with an explicit null in the JSON and no upload", async () => {
		const v1 = { id: "v1", name: "One", thumbnail: PNG_A }
		const { mock, adapter } = await loadAdapter([v1])
		await adapter.saveVisuals([{ ...v1, thumbnail: null }] as never)
		expect(calls(mock)).toEqual(["PUT /api/visuals/v1"])
		expect(JSON.parse(bodyOf(mock, "/api/visuals/v1") as string)).toEqual({
			id: "v1",
			name: "One",
			thumbnail: null,
		})

		// Cleared on the server, so re-capturing the same bytes uploads again
		// (the picture alone: nothing else changed).
		mock.mockClear()
		await adapter.saveVisuals([{ ...v1, thumbnail: PNG_A }] as never)
		expect(calls(mock)).toEqual(["PUT /api/visuals/v1/thumbnail"])
	})

	it("retries a failed upload on the next save, JSON included", async () => {
		const v1 = { id: "v1", name: "One", thumbnail: null }
		let failUploads = true
		const mock = stubFetch((path) => {
			if (path === "/api/visuals") return okJson([v1])
			if (path.endsWith("/thumbnail") && failUploads) return failed()
			return okEmpty()
		})
		const adapter = createHttpStorageAdapter()
		await adapter.loadVisuals()
		mock.mockClear()

		const next = [{ ...v1, name: "Renamed", thumbnail: PNG_A }] as never
		await expect(adapter.saveVisuals(next)).rejects.toThrow(/thumbnail failed: 500/)

		failUploads = false
		mock.mockClear()
		await adapter.saveVisuals(next)
		expect(calls(mock)).toEqual([
			"PUT /api/visuals/v1",
			"PUT /api/visuals/v1/thumbnail",
		])

		mock.mockClear()
		await adapter.saveVisuals(next)
		expect(calls(mock)).toEqual([])
	})

	it("sends no preview at all for a thumbnail that is not a decodable PNG", async () => {
		const v1 = { id: "v1", name: "One", thumbnail: null }
		const { mock, adapter } = await loadAdapter([v1])
		for (const [i, odd] of [
			"data:image/jpeg;base64,/9j/4AAQ",
			"data:image/png;base64,!!!not base64!!!",
			"data:image/png;base64,R0lGODlh",
		].entries()) {
			mock.mockClear()
			await adapter.saveVisuals([{ ...v1, name: `Edit ${i}`, thumbnail: odd }] as never)
			// Never inline (the WAF's shape), never uploaded (the server 400s).
			expect(calls(mock)).toEqual(["PUT /api/visuals/v1"])
			expect(JSON.parse(bodyOf(mock, "/api/visuals/v1") as string)).not.toHaveProperty(
				"thumbnail"
			)
		}
		// A preview-only change to one of those sends nothing at all.
		mock.mockClear()
		await adapter.saveVisuals([
			{ ...v1, name: "Edit 2", thumbnail: "data:image/jpeg;base64,/9j/4AAQ" },
		] as never)
		expect(calls(mock)).toEqual([])
	})

	it("forgets a deleted visual's thumbnail so a re-created one uploads", async () => {
		const v1 = { id: "v1", name: "One", thumbnail: PNG_A }
		const { mock, adapter } = await loadAdapter([v1])
		await adapter.saveVisuals([] as never)
		expect(calls(mock)).toEqual(["DELETE /api/visuals/v1"])
		mock.mockClear()
		await adapter.saveVisuals([v1] as never)
		expect(calls(mock)).toEqual([
			"PUT /api/visuals/v1",
			"PUT /api/visuals/v1/thumbnail",
		])
	})
})

describe("what a visual's change sends", () => {
	const PNG_A = "data:image/png;base64,iVBORw0KGgo="
	const PNG_B = "data:image/png;base64,iVBORw0KGgoAAAA="

	const loadAdapter = async (visuals: unknown[]) => {
		const mock = stubFetch((path) =>
			path === "/api/visuals" ? okJson(visuals) : okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		await adapter.loadVisuals()
		mock.mockClear()
		return { mock, adapter }
	}

	it("sends nothing for a body that differs only in updatedAt / updatedBy", async () => {
		const v1 = { id: "v1", name: "One", thumbnail: PNG_A, updatedAt: 1 }
		const { mock, adapter } = await loadAdapter([v1])
		await adapter.saveVisuals([
			{ ...v1, updatedAt: 99, updatedBy: { id: "u", name: "U" } },
		] as never)
		expect(calls(mock)).toEqual([])
	})

	it("ignores key order: a row read from the server and one built by a save compare equal", async () => {
		const v1 = { id: "v1", name: "One", thumbnail: null, updatedAt: 1 }
		const { mock, adapter } = await loadAdapter([v1])
		await adapter.saveVisuals([
			{ updatedAt: 2, thumbnail: null, name: "One", id: "v1" },
		] as never)
		expect(calls(mock)).toEqual([])
	})

	it("a preview-only change sends only the picture, stamped, and no body", async () => {
		const v1 = { id: "v1", name: "One", thumbnail: PNG_A, thumbnailAt: 1, updatedAt: 1 }
		const { mock, adapter } = await loadAdapter([v1])
		await adapter.saveVisuals([
			{ ...v1, thumbnail: PNG_B, thumbnailAt: 1234, updatedAt: 7 },
		] as never)
		expect(calls(mock)).toEqual(["PUT /api/visuals/v1/thumbnail"])
		const [, init] = mock.mock.calls[0] as [string, RequestInit]
		expect(init.body).toBeInstanceOf(FormData)
		expect(init.headers).toEqual({
			[CONTENT_VERSION_HEADER]: String(CONTENT_MIGRATIONS.visuals.currentVersion),
			"x-vis-thumbnail-at": "1234",
		})

		// The baseline moved with it: saving the same again sends nothing.
		mock.mockClear()
		await adapter.saveVisuals([
			{ ...v1, thumbnail: PNG_B, thumbnailAt: 1234, updatedAt: 7 },
		] as never)
		expect(calls(mock)).toEqual([])
	})

	it("a body change with a new preview keeps today's order: JSON, then the picture", async () => {
		const v1 = { id: "v1", name: "One", thumbnail: PNG_A }
		const { mock, adapter } = await loadAdapter([v1])
		await adapter.saveVisuals([
			{ ...v1, name: "Two", thumbnail: PNG_B, thumbnailAt: 3 },
		] as never)
		expect(calls(mock)).toEqual([
			"PUT /api/visuals/v1",
			"PUT /api/visuals/v1/thumbnail",
		])
	})
})

describe("reading one visual fresh", () => {
	const PNG_A = "data:image/png;base64,iVBORw0KGgo="
	const listed = {
		id: "v1",
		name: "Listed",
		thumbnail: PNG_A,
		thumbnailAt: 10,
		updatedAt: 10,
	}

	const setup = (single: (path: string) => Response | Promise<Response>) => {
		const mock = stubFetch((path, init) => {
			if (path === "/api/visuals") return okJson([listed])
			if (path === "/api/visuals/v1" && (init?.method ?? "GET") === "GET")
				return single(path)
			return okEmpty()
		})
		return mock
	}

	it("returns the server's latest copy with the local preview, and no PUT follows", async () => {
		const mock = setup(() =>
			okJson({ id: "v1", name: "Edited elsewhere", thumbnailAt: 40, updatedAt: 40 })
		)
		const adapter = createHttpStorageAdapter()
		const [local] = await adapter.loadVisuals()
		mock.mockClear()
		const fresh = await adapter.refreshVisual!(local!)
		expect(calls(mock)).toEqual(["GET /api/visuals/v1"])
		expect(fresh).toEqual({
			id: "v1",
			name: "Edited elsewhere",
			updatedAt: 40,
			// The picture in hand, with the stamp that describes it.
			thumbnail: PNG_A,
			thumbnailAt: 10,
		})

		mock.mockClear()
		await adapter.saveVisuals([fresh] as never)
		expect(calls(mock)).toEqual([])
	})

	it.each([404, 405, 500])("falls back to the in-memory copy on a %i", async (code) => {
		const mock = setup(() => ({ ok: false, status: code }) as unknown as Response)
		const adapter = createHttpStorageAdapter()
		const [local] = await adapter.loadVisuals()
		mock.mockClear()
		expect(await adapter.refreshVisual!(local!)).toBe(local)
	})

	it("falls back when the read itself throws", async () => {
		const mock = setup(() => {
			throw new Error("offline")
		})
		const adapter = createHttpStorageAdapter()
		const [local] = await adapter.loadVisuals()
		mock.mockClear()
		expect(await adapter.refreshVisual!(local!)).toBe(local)
	})

	it("keeps an unsynced local edit rather than reading over it", async () => {
		const mock = setup(() => okJson({ id: "v1", name: "Server" }))
		const adapter = createHttpStorageAdapter()
		const [local] = await adapter.loadVisuals()
		mock.mockClear()
		const edited = { ...local!, name: "Unsaved edit" }
		expect(await adapter.refreshVisual!(edited)).toBe(edited)
		expect(calls(mock)).toEqual([])
	})
})

describe("writes from a build behind the server's content schema", () => {
	afterEach(() => {
		resetStaleBuildForTests()
	})

	it("every write to a versioned collection names the content version this build writes", async () => {
		const mock = stubFetch((path) =>
			path === "/api/visuals" ? okJson([]) : okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		await adapter.loadVisuals()
		await adapter.saveVisuals([{ id: "v1", name: "One", thumbnail: null }] as never)
		const put = mock.mock.calls.find(([p, init]) =>
			p === "/api/visuals/v1" && (init as RequestInit).method === "PUT"
		)
		expect((put?.[1] as RequestInit).headers).toMatchObject({
			[CONTENT_VERSION_HEADER]: String(CONTENT_MIGRATIONS.visuals.currentVersion),
		})
		expect(contentVersionHeader("datasets/ds-1")).toEqual({
			[CONTENT_VERSION_HEADER]: String(CONTENT_MIGRATIONS.datasets.currentVersion),
		})
		expect(contentVersionHeader("embeds")).toEqual({
			[CONTENT_VERSION_HEADER]: String(CONTENT_MIGRATIONS.visuals.currentVersion),
		})
		// Unversioned collections carry nothing.
		expect(contentVersionHeader("folders")).toEqual({})
		expect(contentVersionHeader("content-versions")).toEqual({})
	})

	it("a 409 marks this build stale, and no later write is even attempted", async () => {
		const mock = stubFetch((path, init) =>
			path === "/api/visuals"
				? okJson([])
				: init?.method === "PUT"
					? ({ ok: false, status: 409 } as unknown as Response)
					: okEmpty()
		)
		const adapter = createHttpStorageAdapter()
		await adapter.loadVisuals()
		expect(isStaleBuild()).toBe(false)
		await expect(
			adapter.saveVisuals([{ id: "v1", name: "One", thumbnail: null }] as never)
		).rejects.toThrow(/behind the server's content schema/)
		expect(isStaleBuild()).toBe(true)
		mock.mockClear()
		await expect(
			adapter.saveVisuals([{ id: "v2", name: "Two", thumbnail: null }] as never)
		).rejects.toThrow(/behind the server's content schema/)
		expect(calls(mock)).toEqual([])
	})

	it("any other failure is reported as before and does not mark the build stale", async () => {
		const mock = stubFetch((path) =>
			path === "/api/visuals" ? okJson([]) : failed()
		)
		const adapter = createHttpStorageAdapter()
		await adapter.loadVisuals()
		await expect(
			adapter.saveVisuals([{ id: "v1", name: "One", thumbnail: null }] as never)
		).rejects.toThrow(/500/)
		expect(isStaleBuild()).toBe(false)
		expect(mock).toHaveBeenCalled()
	})
})

// A data set is shared by every chart drawn from it, so its saves are
// conditional on the stored body this session's copy came from.
describe("conditional data set saves", () => {
	const withEtag = (body: unknown, etag: string, status = 200) =>
		({
			ok: status >= 200 && status < 300,
			status,
			headers: new Headers({ etag }),
			json: async () => body,
			text: async () => stringifyJsonDangerous(body as never),
		}) as unknown as Response
	const refused = () => ({ ok: false, status: 412 }) as unknown as Response
	const ifMatch = (mock: ReturnType<typeof vi.fn>, call: string): string | undefined => {
		const found = mock.mock.calls.find(
			([path, init]) => `${(init as RequestInit | undefined)?.method ?? "GET"} ${path}` === call
		)
		return ((found?.[1] as RequestInit | undefined)?.headers as Record<string, string>)?.[
			"if-match"
		]
	}
	const v1 = { id: "dv-1", filename: "a.csv", createdAt: 0, rows: [{ a: "1" }] }
	const v2 = { id: "dv-2", filename: "b.csv", createdAt: 1, rows: [{ a: "2" }] }
	const ds = (versions: unknown[], name = "One") => ({ id: "ds-1", name, versions })

	it("names the tag of the body it read, then the tag each save returns", async () => {
		let tag = 1
		const mock = stubFetch((path, init) => {
			if (path !== "/api/datasets/ds-1") return okEmpty()
			if (init?.method === "PUT") return withEtag(null, `"t${++tag}"`, 204)
			return withEtag(ds([v1]), `"t${tag}"`)
		})
		const adapter = createHttpStorageAdapter()
		const loaded = await adapter.loadDataset("ds-1")

		mock.mockClear()
		const first = { ...loaded, versions: [v1, v2] }
		await adapter.saveDatasets({ "ds-1": first } as never, { "ds-1": loaded } as never)
		// The body lands only over the body that was read; the new version's
		// rows and the meta only while the body just written is still the
		// stored one.
		expect(ifMatch(mock, "PUT /api/datasets/ds-1")).toBe('"t1"')
		expect(ifMatch(mock, "PUT /api/datasets/ds-1/versions/dv-2")).toBe('"t2"')
		expect(ifMatch(mock, "PUT /api/datasets/ds-1/meta")).toBe('"t2"')

		mock.mockClear()
		const second = { ...first, name: "Two" }
		await adapter.saveDatasets({ "ds-1": second } as never, { "ds-1": first } as never)
		expect(ifMatch(mock, "PUT /api/datasets/ds-1")).toBe('"t2"')
		expect(ifMatch(mock, "PUT /api/datasets/ds-1/meta")).toBe('"t3"')
	})

	it("names a tag a proxy marked weak in its strong form", async () => {
		const mock = stubFetch((path, init) => {
			if (path !== "/api/datasets/ds-1") return okEmpty()
			return init?.method === "PUT" ? withEtag(null, 'W/"t2"', 204) : withEtag(ds([v1]), 'W/"t1"')
		})
		const adapter = createHttpStorageAdapter()
		const loaded = await adapter.loadDataset("ds-1")
		await adapter.saveDatasets(
			{ "ds-1": { ...loaded, versions: [v1, v2] } } as never,
			{ "ds-1": loaded } as never
		)
		expect(ifMatch(mock, "PUT /api/datasets/ds-1")).toBe('"t1"')
		expect(ifMatch(mock, "PUT /api/datasets/ds-1/meta")).toBe('"t2"')
	})

	it("names the body it was made from, not the last body read", async () => {
		// The session holds the copy read at t1. A second whole-body read
		// that never reaches the session's memory (the fallback for a version
		// with no rows of its own, a publish) sees t2. A change to the copy
		// the session holds was made from t1, and must say so: under t2 it
		// would land over the other person's body.
		const held = { body: ds([v1]) as unknown, tag: '"t1"' }
		const mock = stubFetch((path, init) => {
			if (path !== "/api/datasets/ds-1") return okEmpty()
			if (init?.method === "PUT") return withEtag(null, '"t3"', 204)
			return withEtag(held.body, held.tag)
		})
		const adapter = createHttpStorageAdapter()
		const inMemory = await adapter.loadDataset("ds-1")
		held.body = ds([v1, v2])
		held.tag = '"t2"'
		await adapter.loadDataset("ds-1")
		mock.mockClear()
		await adapter.saveDatasets(
			{ "ds-1": { ...inMemory, name: "Renamed" } } as never,
			{ "ds-1": inMemory } as never
		)
		expect(ifMatch(mock, "PUT /api/datasets/ds-1")).toBe('"t1"')
	})

	it("retries a save whose body landed under that body's tag", async () => {
		let failMeta = true
		const mock = stubFetch((path, init) => {
			if (path === "/api/datasets/ds-1/meta") {
				if (!failMeta) return okEmpty()
				failMeta = false
				return failed()
			}
			if (path !== "/api/datasets/ds-1") return okEmpty()
			return init?.method === "PUT" ? withEtag(null, '"t2"', 204) : withEtag(ds([v1]), '"t1"')
		})
		const adapter = createHttpStorageAdapter()
		const loaded = await adapter.loadDataset("ds-1")
		const edited = { ...loaded, versions: [v1, v2] }
		await expect(
			adapter.saveDatasets({ "ds-1": edited } as never, { "ds-1": loaded } as never)
		).rejects.toThrow()
		expect(adapter.isDatasetSaved?.(edited as never)).toBe(false)
		// The stored body is now this copy's. The retry, and a change made
		// from this copy, name it — the tag read at the start would be refused.
		mock.mockClear()
		const again = { ...edited, name: "Two" }
		await adapter.saveDatasets({ "ds-1": again } as never, { "ds-1": edited } as never)
		expect(ifMatch(mock, "PUT /api/datasets/ds-1")).toBe('"t2"')
		expect(adapter.isDatasetSaved?.(again as never)).toBe(true)
	})

	it("saves a data set it has no tag for without a condition", async () => {
		const mock = stubFetch(() => okEmpty())
		const adapter = createHttpStorageAdapter()
		await adapter.saveDatasets({ "ds-1": ds([v1]) } as never)
		expect(ifMatch(mock, "PUT /api/datasets/ds-1")).toBeUndefined()
		expect(ifMatch(mock, "PUT /api/datasets/ds-1/meta")).toBeUndefined()
	})

	it("reports a refused save as a conflict and keeps it out of the baseline", async () => {
		const mock = stubFetch((path, init) => {
			if (path !== "/api/datasets/ds-1") return okEmpty()
			return init?.method === "PUT" ? refused() : withEtag(ds([v1]), '"t1"')
		})
		const adapter = createHttpStorageAdapter()
		const loaded = (await adapter.loadDataset("ds-1")) as never as Record<string, unknown>
		const edited = { ...loaded, versions: [v1, v2] }

		await expect(adapter.saveDatasets({ "ds-1": edited } as never)).rejects.toMatchObject({
			name: "DatasetConflictError",
			datasetIds: ["ds-1"],
		})
		// Refused at the first write: no version rows, no meta.
		expect(calls(mock).filter((c) => c.startsWith("PUT"))).toEqual(["PUT /api/datasets/ds-1"])
		expect(adapter.isDatasetSaved?.(edited as never)).toBe(false)
		expect(isStaleBuild()).toBe(false)
	})

	it("hydrates metadata only for the body it read", async () => {
		const mock = stubFetch((path) => {
			if (path === "/api/datasets?view=index") return okJson({ "ds-1": null })
			if (path === "/api/datasets/ds-1") return withEtag(ds([v1]), '"t7"')
			return okEmpty()
		})
		const adapter = createHttpStorageAdapter()
		await adapter.loadDatasetIndex()
		expect(ifMatch(mock, "PUT /api/datasets/ds-1/meta")).toBe('"t7"')
	})

	describe("what a save remembers of a data set's earlier copies", () => {
		/** A full collection, between macrotasks: a WeakRef holds its target
		 *  until the job that last read it ends. */
		const collectGarbage = async (): Promise<void> => {
			setFlagsFromString("--expose-gc")
			const gc = runInNewContext("gc") as () => void
			for (let i = 0; i < 3; i++) {
				await new Promise((resolve) => setTimeout(resolve, 0))
				gc()
			}
		}
		let real: RealDatasetServer
		beforeEach(async () => {
			real = await startRealDatasetServer()
		})
		afterEach(async () => {
			await real.close()
		})

		it("lets every earlier copy go once a later one is stored, however many edits", async () => {
			const adapter = createHttpStorageAdapter()
			const ver = (id: string) => ({ id, filename: `${id}.csv`, createdAt: 0, rows: [{ a: id }] })
			let copy = { id: "ds-mem", name: "Mem", fields: [], versions: [ver("v0")] } as never as Dataset
			await adapter.saveDatasets({ "ds-mem": copy })
			const earlier: WeakRef<Dataset>[] = []
			for (let i = 1; i <= 8; i++) {
				// What the editor does before each change: ask whether its
				// copy is current (a 304), then change it and save.
				expect(await adapter.refreshDataset?.(copy)).toBe(copy)
				const next = { ...copy, versions: [...copy.versions, ver(`v${i}`)] }
				await adapter.saveDatasets({ "ds-mem": next }, { "ds-mem": copy })
				earlier.push(new WeakRef(copy))
				copy = next
			}
			expect(adapter.isDatasetSaved?.(copy)).toBe(true)
			expect(real.listedVersionIds("ds-mem")).toHaveLength(9)
			await collectGarbage()
			// Nothing behind the stored copy is consulted again, so nothing
			// behind it is kept: not a chain of copies, each with its text.
			expect(earlier.map((ref) => ref.deref() !== undefined)).toEqual(earlier.map(() => false))
			// And the copy in hand still saves as a change from itself.
			const last = { ...copy, name: "Mem 2" }
			await adapter.saveDatasets({ "ds-mem": last }, { "ds-mem": copy })
			expect((await real.body("ds-mem"))?.name).toBe("Mem 2")
		})

		const ver = (id: string) => ({ id, filename: `${id}.csv`, createdAt: 0, rows: [{ a: id }] })

		it("while saves keep failing, keeps no copy between the one in hand and the stored body", async () => {
			const adapter = createHttpStorageAdapter()
			const stored = { id: "ds-off", name: "Off", fields: [], versions: [ver("v0")] } as never as Dataset
			await adapter.saveDatasets({ "ds-off": stored })
			let offline = true
			real.hooks.before = (method) => {
				if (offline && method !== "GET") throw new TypeError("Failed to fetch")
			}
			const earlier: WeakRef<Dataset>[] = []
			let copy = stored
			for (let i = 1; i <= 8; i++) {
				const next = { ...copy, versions: [...copy.versions, ver(`v${i}`)] }
				// Caught by hand: `expect(…).rejects` keeps what it was given.
				const failure = await adapter
					.saveDatasets({ "ds-off": next }, { "ds-off": copy })
					.then(() => null, (error: unknown) => String(error))
				expect(failure).toMatch(/Failed to fetch/)
				if (copy !== stored) earlier.push(new WeakRef(copy))
				copy = next
			}
			await collectGarbage()
			// Each failed copy was replaced by a newer one that holds all it
			// held: none is needed, with or without its text.
			expect(earlier.map((ref) => ref.deref() !== undefined)).toEqual(earlier.map(() => false))
			// The copy in hand still saves as a change from the stored body.
			offline = false
			await adapter.saveDatasets({ "ds-off": copy })
			expect(real.statuses.filter((s) => s.status >= 400)).toEqual([])
			expect(real.listedVersionIds("ds-off")).toHaveLength(9)
			expect(adapter.isDatasetSaved?.(copy)).toBe(true)
		})

		it("a queued save of an older copy still names its body, and a copy equal to the stored one is not taken as stored before it lands", async () => {
			const adapter = createHttpStorageAdapter()
			const stored = { id: "ds-queue", name: "Q", fields: [], versions: [ver("v0")] } as never as Dataset
			await adapter.saveDatasets({ "ds-queue": stored })
			// The first save's body waits until two later changes are asked.
			let release: () => void = () => undefined
			const held = new Promise<void>((resolve) => {
				release = resolve
			})
			let first = true
			real.hooks.before = async (method, path) => {
				if (first && method === "PUT" && path === "/api/datasets/ds-queue") {
					first = false
					await held
				}
			}
			const added = { ...stored, versions: [...stored.versions, ver("v1")] } as never as Dataset
			const adding = adapter.saveDatasets({ "ds-queue": added }, { "ds-queue": stored })
			const renamed = { ...added, name: "Q2" } as never as Dataset
			const renaming = adapter.saveDatasets({ "ds-queue": renamed }, { "ds-queue": added })
			// Back to the stored body's text: an undo of both.
			const undone = { ...stored } as never as Dataset
			const undoing = adapter.saveDatasets({ "ds-queue": undone }, { "ds-queue": renamed })
			// Not stored: the saves ahead of it will change what is.
			expect(adapter.isDatasetSaved?.(undone)).toBe(false)
			release()
			await Promise.all([adding, renaming, undoing])
			expect(real.statuses.filter((s) => s.status >= 400)).toEqual([])
			const body = await real.body("ds-queue")
			expect(body?.name).toBe("Q")
			expect(body?.versions.map((v) => v.id)).toEqual(["v0"])
			expect(real.listedVersionIds("ds-queue")).toEqual(["v0"])
			expect(adapter.isDatasetSaved?.(undone)).toBe(true)
		})
	})

	describe("deleting data sets", () => {
		it("names the tag of the body it last read or saved, else the library index's", async () => {
			const mock = stubFetch((path, init) => {
				if (path === "/api/dataset-tags")
					return okJson({ "ds-1": '"i1"', "ds-2": '"i2"', "ds-3": '"i3"' })
				if (path === "/api/datasets?view=index") return okJson({})
				if (path === "/api/datasets/ds-1" && !init?.method) return withEtag(ds([v1]), '"t1"')
				if (path === "/api/datasets/ds-1" && init?.method === "PUT")
					return withEtag(null, '"t2"', 204)
				if (path === "/api/datasets/ds-3" && !init?.method)
					return withEtag({ ...ds([v1]), id: "ds-3" }, '"t3"')
				return okEmpty()
			})
			const adapter = createHttpStorageAdapter()
			await adapter.loadDatasetIndex()
			const loaded = await adapter.loadDataset("ds-1")
			await adapter.saveDatasets(
				{ "ds-1": { ...loaded, name: "Two" } } as never,
				{ "ds-1": loaded } as never
			)
			await adapter.loadDataset("ds-3")

			expect(await adapter.deleteDatasets(["ds-1", "ds-2", "ds-3"])).toEqual({
				"ds-1": "deleted",
				"ds-2": "deleted",
				"ds-3": "deleted",
			})
			// Saved: the tag its save answered, not the read's or the index's.
			expect(ifMatch(mock, "DELETE /api/datasets/ds-1")).toBe('"t2"')
			// Never opened: the index's.
			expect(ifMatch(mock, "DELETE /api/datasets/ds-2")).toBe('"i2"')
			// Read: the read's.
			expect(ifMatch(mock, "DELETE /api/datasets/ds-3")).toBe('"t3"')
		})

		it("on a server from before the tags path: one cheap 404, no corpus read, and deletes of unopened data sets refused", async () => {
			// The previous server answers an unknown path 404, and answers any
			// view of `/api/datasets` it does not know with every body.
			const mock = stubFetch((path, init) => {
				if (path === "/api/dataset-tags") return { ok: false, status: 404 } as unknown as Response
				if (path === "/api/datasets?view=index") return okJson({ "ds-2": null })
				if (path === "/api/datasets/ds-2" && !init?.method) return withEtag(ds([v1]), '"t2"')
				if (path.startsWith("/api/datasets?") || path === "/api/datasets") {
					throw new Error(`the whole corpus was read: ${path}`)
				}
				if (init?.method === "DELETE") return { ok: false, status: 428 } as unknown as Response
				return okEmpty()
			})
			const adapter = createHttpStorageAdapter()
			expect(Object.keys(await adapter.loadDatasetIndex())).toEqual(["ds-2"])
			expect(calls(mock).filter((c) => c.startsWith("GET /api/dataset"))).toEqual([
				"GET /api/dataset-tags",
				"GET /api/datasets?view=index",
				"GET /api/datasets/ds-2",
			])
			// Never opened, and no tag from the index: the delete names none,
			// and the server keeps it. A reload against a current server fixes it.
			expect(await adapter.deleteDatasets(["ds-9"])).toEqual({ "ds-9": "untagged" })
			expect(ifMatch(mock, "DELETE /api/datasets/ds-9")).toBeUndefined()
		})

		it("when the tags could not be read, a refused delete is one this page could not check, not one that changed", async () => {
			let tagsDown = true
			stubFetch((path, init) => {
				if (path === "/api/dataset-tags") return tagsDown ? failed() : okJson({ "ds-9": '"i9"' })
				if (path === "/api/datasets?view=index") return okJson({})
				if (init?.method === "DELETE") {
					const named = (init.headers as Record<string, string> | undefined)?.["if-match"]
					return named === '"i9"' ? okEmpty() : ({ ok: false, status: 428 } as unknown as Response)
				}
				return okEmpty()
			})
			const adapter = createHttpStorageAdapter()
			await adapter.loadDatasetIndex()
			expect(await adapter.deleteDatasets(["ds-9"])).toEqual({ "ds-9": "untagged" })
			// Once a read of the tags lands, the delete names the tag.
			tagsDown = false
			const again = createHttpStorageAdapter()
			await again.loadDatasetIndex()
			expect(await again.deleteDatasets(["ds-9"])).toEqual({ "ds-9": "deleted" })
		})

		it("sends no tag for a data set it knows none for, and the refusal comes back as changed", async () => {
			const mock = stubFetch((_path, init) =>
				init?.method === "DELETE"
					? ({ ok: false, status: 428 } as unknown as Response)
					: okEmpty()
			)
			const adapter = createHttpStorageAdapter()
			expect(await adapter.deleteDatasets(["ds-9"])).toEqual({ "ds-9": "changed" })
			expect(calls(mock)).toEqual(["DELETE /api/datasets/ds-9"])
			expect(ifMatch(mock, "DELETE /api/datasets/ds-9")).toBeUndefined()
		})

		it("answers each data set's outcome, one request each, and never rejects", async () => {
			const status: Record<string, number> = { a: 204, b: 423, c: 412, d: 500, e: 424 }
			const mock = stubFetch((path, init) => {
				const code = status[path.split("/").at(-1) ?? ""] ?? 204
				return init?.method === "DELETE"
					? ({
							ok: code < 300,
							status: code,
							json: async () => ({ error: "in use" }),
						} as unknown as Response)
					: okEmpty()
			})
			const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined)
			const outcomes = await createHttpStorageAdapter().deleteDatasets(["a", "b", "c", "d", "e"])
			quiet.mockRestore()
			// 424: the server cannot list the data set's versions to check.
			expect(outcomes).toEqual({
				a: "deleted",
				b: "in-use",
				c: "changed",
				d: "failed",
				e: "unchecked",
			})
			expect(calls(mock).sort()).toEqual([
				"DELETE /api/datasets/a",
				"DELETE /api/datasets/b",
				"DELETE /api/datasets/c",
				"DELETE /api/datasets/d",
				"DELETE /api/datasets/e",
			])
		})
	})

	describe("refreshDataset", () => {
		/** A server holding `held.body` at `held.tag`, answering 304 to a
		 *  read that names that tag. */
		const serve = (held: { body: unknown; tag: string }) =>
			stubFetch((path, init) => {
				if (path !== "/api/datasets/ds-1") return okEmpty()
				if (init?.method === "PUT") return withEtag(null, held.tag, 204)
				const asked = (init?.headers as Record<string, string> | undefined)?.["if-none-match"]
				return asked === held.tag
					? ({ ok: false, status: 304, headers: new Headers() } as unknown as Response)
					: withEtag(held.body, held.tag)
			})

		it("keeps the local copy when the server still holds the body it came from", async () => {
			const held = { body: ds([v1]), tag: '"t1"' }
			const mock = serve(held)
			const adapter = createHttpStorageAdapter()
			const local = (await adapter.loadDataset("ds-1")) as never
			mock.mockClear()
			expect(await adapter.refreshDataset?.(local)).toBe(local)
			expect(calls(mock)).toEqual(["GET /api/datasets/ds-1"])
		})

		it("answers the server's copy when it is newer, as what is now stored", async () => {
			const held = { body: ds([v1]) as unknown, tag: '"t1"' }
			const mock = serve(held)
			const adapter = createHttpStorageAdapter()
			const local = (await adapter.loadDataset("ds-1")) as never
			held.body = ds([v1, v2])
			held.tag = '"t2"'

			const fresh = await adapter.refreshDataset?.(local)
			expect(fresh).toEqual(ds([v1, v2]))
			expect(adapter.isDatasetSaved?.(fresh as never)).toBe(true)

			// Putting it in memory sends nothing, and the copy it replaced is
			// never sent again, even by a save asked for before the refresh.
			mock.mockClear()
			await adapter.saveDatasets({ "ds-1": fresh } as never)
			await adapter.saveDatasets({ "ds-1": local } as never)
			expect(calls(mock)).toEqual([])

			// A change to it is conditional on the newer body.
			await adapter.saveDatasets(
				{ "ds-1": { ...(fresh as object), name: "Two" } } as never,
				{ "ds-1": fresh } as never
			)
			expect(ifMatch(mock, "PUT /api/datasets/ds-1")).toBe('"t2"')
		})

		it("keeps a local copy with a change not saved yet", async () => {
			const held = { body: ds([v1]) as unknown, tag: '"t1"' }
			let down = false
			const mock = stubFetch((path, init) => {
				if (init?.method === "PUT") return down ? failed() : okEmpty()
				if (path !== "/api/datasets/ds-1") return okEmpty()
				return withEtag(held.body, held.tag)
			})
			const adapter = createHttpStorageAdapter()
			const loaded = (await adapter.loadDataset("ds-1")) as never as Record<string, unknown>
			const edited = { ...loaded, name: "Edited here" } as never
			// Its save fails: the change is in memory only.
			down = true
			await expect(
				adapter.saveDatasets({ "ds-1": edited }, { "ds-1": loaded as never })
			).rejects.toThrow()
			held.body = ds([v1, v2])
			held.tag = '"t2"'
			mock.mockClear()
			expect(await adapter.refreshDataset?.(edited)).toBe(edited)
			expect(calls(mock)).toEqual([])
		})

		it("reads a copy of unknown origin again, whole", async () => {
			// A copy that reached memory without the body it came from being
			// known (nothing in the app makes one now; a whole-corpus read put
			// into memory used to). A change must not be made on it.
			const held = { body: ds([v1, v2]) as unknown, tag: '"t2"' }
			const mock = serve(held)
			const adapter = createHttpStorageAdapter()
			const unknown = ds([v1]) as never
			const fresh = await adapter.refreshDataset?.(unknown)
			expect(calls(mock)).toContain("GET /api/datasets/ds-1")
			expect(fresh).toEqual(ds([v1, v2]))
			expect(adapter.isDatasetSaved?.(fresh as never)).toBe(true)
		})

		it("keeps the local copy when the read fails, and rejects when forced", async () => {
			let down = false
			stubFetch((path) => {
				if (path !== "/api/datasets/ds-1") return okEmpty()
				return down ? failed() : withEtag(ds([v1]), '"t1"')
			})
			const adapter = createHttpStorageAdapter()
			const local = (await adapter.loadDataset("ds-1")) as never
			down = true
			expect(await adapter.refreshDataset?.(local)).toBe(local)
			await expect(adapter.refreshDataset?.(local, { force: true })).rejects.toThrow(/500/)
		})

		it("forced, reads the server's copy over an unsaved one and stops sending that one", async () => {
			const held = { body: ds([v1]) as unknown, tag: '"t1"' }
			const mock = serve(held)
			const adapter = createHttpStorageAdapter()
			const loaded = (await adapter.loadDataset("ds-1")) as never as Record<string, unknown>
			const edited = { ...loaded, name: "Edited here" } as never
			held.body = ds([v1, v2])
			held.tag = '"t2"'

			const fresh = await adapter.refreshDataset?.(edited, { force: true })
			expect(fresh).toEqual(ds([v1, v2]))
			mock.mockClear()
			await adapter.saveDatasets({ "ds-1": edited } as never)
			expect(calls(mock)).toEqual([])
		})
	})
})

describe("snapshot reads never change what a save is compared against", () => {
	const mine = { id: "mine", name: "Mine", thumbnail: null }
	const theirs = { id: "theirs", name: "Theirs", thumbnail: null }

	/** A server holding one list per collection, which the test replaces to
	 *  stand for what someone else did. `sent` is every write it was asked
	 *  for. */
	const library = (versions: Record<string, number> = currentVersions()) => {
		const held: Record<string, unknown> = {
			"/api/visuals": [mine],
			"/api/folders": [mine],
			"/api/themes": [mine],
			"/api/datasets": {},
			"/api/embed-instances": { mine },
		}
		const sent: string[] = []
		stubFetch((path, init) => {
			const method = init?.method ?? "GET"
			if (method !== "GET") {
				sent.push(`${method} ${path}`)
				return okEmpty()
			}
			const collection = path.split("?")[0] ?? path
			return collection in held ? okJson(held[collection]) : okEmpty()
		}, versions)
		return { held, sent }
	}

	it("visuals: a chart someone else created is not deleted by the next save", async () => {
		const { held, sent } = library()
		const adapter = createHttpStorageAdapter()
		const list = await adapter.loadVisuals()
		held["/api/visuals"] = [mine, theirs]
		expect((await adapter.snapshot.visuals()).map((v) => v.id)).toEqual([
			"mine",
			"theirs",
		])
		await adapter.saveVisuals(
			list.map((v) => ({ ...v, name: "Mine, edited" })) as never
		)
		expect(sent).toEqual(["PUT /api/visuals/mine"])
	})

	it("visuals: a chart someone else edited is not put back to this session's copy", async () => {
		const { held, sent } = library()
		const adapter = createHttpStorageAdapter()
		const list = await adapter.loadVisuals()
		held["/api/visuals"] = [{ ...mine, name: "Edited elsewhere" }]
		await adapter.snapshot.visuals()
		await adapter.saveVisuals(list)
		expect(sent).toEqual([])
	})

	it("folders and themes: the same", async () => {
		const { held, sent } = library()
		const adapter = createHttpStorageAdapter()
		const folders = await adapter.loadFolders()
		const themes = (await adapter.loadThemes()) ?? []
		held["/api/folders"] = [{ ...mine, name: "Renamed elsewhere" }, theirs]
		held["/api/themes"] = [{ ...mine, name: "Renamed elsewhere" }, theirs]
		await adapter.snapshot.folders()
		await adapter.snapshot.themes()
		await adapter.saveFolders(folders)
		await adapter.saveThemes(themes)
		expect(sent).toEqual([])
	})

	it("published-link records: one published elsewhere is seen, and neither deleted nor kept", async () => {
		const { held, sent } = library()
		const adapter = createHttpStorageAdapter()
		const records = await adapter.loadEmbedInstances()
		held["/api/embed-instances"] = { mine, theirs }
		expect(Object.keys(await adapter.snapshot.embedInstances())).toEqual(["mine", "theirs"])
		// A save of what this session holds neither deletes theirs (it is not
		// in this session's baseline) nor writes anything else.
		await adapter.saveEmbedInstances(records)
		expect(sent).toEqual([])
		// Entered into what the session holds, its removal is then sent.
		await adapter.saveEmbedInstances({ ...records, theirs } as never)
		await adapter.saveEmbedInstances(records)
		expect(sent).toEqual(["PUT /api/embed-instances/theirs", "DELETE /api/embed-instances/theirs"])
	})

	it("visuals: a snapshot leaves alone which previews the server is known to hold", async () => {
		const png = "data:image/png;base64,iVBORw0KGgo="
		const newer = "data:image/png;base64,iVBORw0KGgoAAAA="
		const { held, sent } = library()
		held["/api/visuals"] = [{ ...mine, thumbnail: png }]
		const adapter = createHttpStorageAdapter()
		const list = await adapter.loadVisuals()
		// A read without previews (what `?thumbnails=0` answers), then one
		// carrying a newer preview another tab uploaded.
		held["/api/visuals"] = [mine]
		await adapter.snapshot.visuals()
		held["/api/visuals"] = [{ ...mine, thumbnail: newer }]
		await adapter.snapshot.visuals()
		// Renaming this session's chart sends the chart, and not this
		// session's preview: the server holds it as far as this session
		// knows, and sending it would put it over the newer one.
		await adapter.saveVisuals(list.map((v) => ({ ...v, name: "Renamed" })) as never)
		expect(sent).toEqual(["PUT /api/visuals/mine"])
	})

	it("a collection not stamped, or stamped behind: the snapshot writes no migration and no stamp", async () => {
		const { held, sent } = library({})
		const adapter = createHttpStorageAdapter()
		await adapter.snapshot.visuals()
		await adapter.snapshot.themes()
		await adapter.snapshot.embedInstances()
		await adapter.snapshot.folders()
		expect(sent).toEqual([])

		// Behind: brought forward in memory only.
		const spec = CONTENT_MIGRATIONS["embed-instances"]
		if (!spec) throw new Error("embed-instances has no migrations")
		CONTENT_MIGRATIONS["embed-instances"] = {
			currentVersion: spec.currentVersion + 1,
			migrations: [
				...spec.migrations,
				(raw: unknown) =>
					Object.fromEntries(
						Object.entries(raw as Record<string, object>).map(([id, r]) => [
							id,
							{ ...r, name: "migrated" },
						])
					),
			],
		}
		try {
			library({ "embed-instances": spec.currentVersion })
			const behind = createHttpStorageAdapter()
			held["/api/embed-instances"] = { mine }
			const read = await behind.snapshot.embedInstances()
			expect((read.mine as unknown as { name: string }).name).toBe("migrated")
		} finally {
			CONTENT_MIGRATIONS["embed-instances"] = spec
		}
		expect(sent).toEqual([])
	})

	it("data sets: the whole-corpus read leaves an opened data set's baseline alone", async () => {
		const ds = { id: "ds-1", name: "One", fields: [], versions: [] }
		const sent: string[] = []
		let stored: unknown = ds
		stubFetch((path, init) => {
			const method = init?.method ?? "GET"
			if (method !== "GET") {
				sent.push(`${method} ${path}`)
				return okEmpty()
			}
			if (path === "/api/datasets/ds-1") return okJson(stored)
			if (path === "/api/datasets") return okJson({ "ds-1": stored })
			return okEmpty()
		})
		const adapter = createHttpStorageAdapter()
		const held = await adapter.loadDataset("ds-1")
		stored = { ...ds, name: "Renamed elsewhere" }
		await adapter.snapshot.datasets()
		await adapter.saveDatasets({ "ds-1": held } as never)
		expect(sent).toEqual([])
	})
})
