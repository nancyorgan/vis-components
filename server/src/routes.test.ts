// @vitest-environment node
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { constants as bufferConstants } from "node:buffer"
import {
	createServer,
	request,
	type IncomingHttpHeaders,
	type Server,
} from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomBytes } from "node:crypto"
import { gzipSync } from "node:zlib"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { openDb } from "./db.js"
import { PAYLOAD_MARKER } from "./embedFiles.js"
import {
	EMBED_BODY_CAP_BYTES,
	EMBED_IMAGE_BODY_CAP_BYTES,
	THUMBNAIL_BODY_CAP_BYTES,
} from "./limits.js"
import { identifyFromForwardedHeaders } from "./identity.js"
import { toPublicPayload } from "./publicEmbed.js"
import { createHandler } from "./routes.js"

let server: Server
let base: string
let dataDir: string
let publishDir: string

beforeAll(async () => {
	const dbDir = mkdtempSync(join(tmpdir(), "vis-routes-db-"))
	dataDir = mkdtempSync(join(tmpdir(), "vis-routes-data-"))
	publishDir = mkdtempSync(join(tmpdir(), "vis-routes-publish-"))
	const distDir = mkdtempSync(join(tmpdir(), "vis-routes-dist-"))
	writeFileSync(join(distDir, "index.html"), "<title>spa</title>")
	writeFileSync(
		join(distDir, "embed-runtime.html"),
		`<html><script type="application/json" id="embed-payload">${PAYLOAD_MARKER}</script></html>`
	)

	const handler = createHandler({
		config: {
			baseUrl: "https://charts.example.com",
			dbDir,
			dataDir,
			port: 0,
			publishDir,
			publishBaseUrl: "https://embeds.example.com",
			authMode: "none",
		},
		db: openDb(dbDir),
		distDir,
	})
	server = createServer((req, res) => void handler(req, res))
	await new Promise<void>((resolve) => server.listen(0, resolve))
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => {
	server.close()
})

const rawFetch = globalThis.fetch

/** `fetch` for the tests that are not about conditional saves: a write to a
 *  STORED data set must name the body it was made from (If-Match), so this
 *  reads the data set's tag first and sends it, as a client that had just
 *  read the data set would. Requests that carry their own If-Match, and
 *  everything that is not a data set write, go out untouched. The
 *  conditional rules themselves are tested with `rawFetch`. */
const fetch = async (input: string, init?: RequestInit): Promise<Response> => {
	const method = init?.method ?? "GET"
	const id = /\/api\/datasets\/([^/?]+)/.exec(input)?.[1]
	const headers = (init?.headers ?? {}) as Record<string, string>
	if (id === undefined || (method !== "PUT" && method !== "DELETE") || "if-match" in headers) {
		return rawFetch(input, init)
	}
	const held = await rawFetch(`${base}/api/datasets/${id}`)
	await held.arrayBuffer()
	const tag = held.headers.get("etag")
	return rawFetch(input, {
		...init,
		headers: { ...headers, ...(held.status === 200 && tag ? { "if-match": tag } : {}) },
	})
}

/** A PUT whose headers declare `length` body bytes, of which one goes out:
 *  how to see the answer to a request refused before its body is read
 *  without sending the body. */
const declaredPut = (
	path: string,
	length: number
): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> =>
	new Promise((resolve, reject) => {
		const req = request(
			`${base}${path}`,
			{ method: "PUT", headers: { "content-length": String(length) } },
			(res) => {
				let body = ""
				res.setEncoding("utf-8")
				res.on("data", (chunk: string) => (body += chunk))
				res.on("end", () => {
					resolve({ status: res.statusCode ?? 0, headers: res.headers, body })
					req.destroy()
				})
			}
		)
		req.on("error", reject)
		req.write("{")
	})

describe("liveness and config", () => {
	it("GET /alive answers 200 without touching storage", async () => {
		const res = await fetch(`${base}/alive`)
		expect(res.status).toBe(200)
		expect(await res.text()).toBe("ok")
	})

	it("GET /api/config serves the runtime config the boot probe validates", async () => {
		const res = await fetch(`${base}/api/config`)
		expect(res.status).toBe(200)
		expect(res.headers.get("content-type")).toContain("application/json")
		expect(await res.json()).toEqual({
			v: 1,
			baseUrl: "https://charts.example.com",
		})
	})
})

describe("JSON collections over HTTP", () => {
	it("round-trips visuals as an array, thumbnails intact", async () => {
		const visual = { id: "v1", name: "Chart", thumbnail: "data:image/png;base64,AA" }
		const put = await fetch(`${base}/api/visuals/v1`, {
			method: "PUT",
			body: JSON.stringify(visual),
		})
		expect(put.status).toBe(204)
		const list = await (await fetch(`${base}/api/visuals`)).json()
		expect(list).toEqual([visual])
	})

	it("round-trips the fonts collection (user font library) as an array", async () => {
		const font = { id: "gf-lora", family: "Lora", weights: [400, 700] }
		const put = await fetch(`${base}/api/fonts/gf-lora`, {
			method: "PUT",
			body: JSON.stringify(font),
		})
		expect(put.status).toBe(204)
		expect(await (await fetch(`${base}/api/fonts`)).json()).toEqual([font])
	})

	it("round-trips the shared settings collection as an array", async () => {
		const setting = { id: "default-theme", themeId: "theme-abc" }
		const put = await fetch(`${base}/api/settings/default-theme`, {
			method: "PUT",
			body: JSON.stringify(setting),
		})
		expect(put.status).toBe(204)
		expect(await (await fetch(`${base}/api/settings`)).json()).toEqual([setting])
	})

	it("serves embed-instances as an id-keyed record", async () => {
		const instance = { id: "ei-1", visualId: "v1" }
		await fetch(`${base}/api/embed-instances/ei-1`, {
			method: "PUT",
			body: JSON.stringify(instance),
		})
		const record = await (await fetch(`${base}/api/embed-instances`)).json()
		expect(record).toEqual({ "ei-1": instance })
	})

	it("stores a visual's inline thumbnail only when it is a picture held as data", async () => {
		const put = (thumbnail: unknown) =>
			fetch(`${base}/api/visuals/v-thumb`, {
				method: "PUT",
				body: JSON.stringify({ id: "v-thumb", name: "T", thumbnail }),
			})
		expect((await put("https://evil.example/pixel.png")).status).toBe(400)
		expect((await put("/api/datasets")).status).toBe(400)
		expect((await put("data:text/html,<script>1</script>")).status).toBe(400)
		expect((await put("data:image/png;base64,iVBORw0KGgo=")).status).toBe(204)
		expect((await put(null)).status).toBe(204)
		await fetch(`${base}/api/visuals/v-thumb`, { method: "DELETE" })
	})

	it("states an embed instance's published links itself, whatever the body says", async () => {
		const publishId = "3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5b"
		const put = (body: unknown) =>
			fetch(`${base}/api/embed-instances/ei-links`, {
				method: "PUT",
				body: JSON.stringify(body),
			})
		// A swapped link, a script link and an attribute break-out all come
		// back as this deployment's own address for that publish id.
		const res = await put({
			id: "ei-links",
			visualId: "v1",
			publishId,
			publishedUrls: {
				full: "https://evil.example/embeds/x/index.html",
				image: "javascript:alert(1)",
				vector: 'https://embeds.example.com/x" onload="alert(1)',
			},
		})
		expect(res.status).toBe(204)
		const record = (await (await fetch(`${base}/api/embed-instances`)).json()) as Record<
			string,
			{ publishedUrls?: Record<string, string> }
		>
		const root = `https://embeds.example.com/embeds/${publishId}`
		expect(record["ei-links"]?.publishedUrls).toEqual({
			full: `${root}/index.html`,
			image: `${root}/image.png`,
			vector: `${root}/image.svg`,
		})

		// What can't be a published instance is refused outright.
		const bad = [
			{ id: "ei-links", publishId: "../../etc", publishedUrls: {} },
			{ id: "ei-links", publishedUrls: { full: "https://embeds.example.com/a" } },
			{ id: "ei-links", publishId, publishedUrls: { other: "https://embeds.example.com/a" } },
			{ id: "ei-links", publishId, publishedUrls: { full: 7 } },
			{ id: "ei-links", publishId, publishedUrls: "https://evil.example" },
			{ id: "ei-links", publishId, publishedUrls: JSON.parse('{"__proto__":"x"}') as unknown },
		]
		for (const body of bad) expect((await put(body)).status).toBe(400)
		await fetch(`${base}/api/embed-instances/ei-links`, { method: "DELETE" })
	})

	it("DELETE removes an item and is a no-op on a missing id", async () => {
		await fetch(`${base}/api/folders/f1`, {
			method: "PUT",
			body: JSON.stringify({ id: "f1" }),
		})
		expect(
			(await fetch(`${base}/api/folders/f1`, { method: "DELETE" })).status
		).toBe(204)
		expect(
			(await fetch(`${base}/api/folders/f1`, { method: "DELETE" })).status
		).toBe(204)
		expect(await (await fetch(`${base}/api/folders`)).json()).toEqual([])
	})

	it("rejects malformed bodies and id mismatches with 400", async () => {
		const notJson = await fetch(`${base}/api/themes/t1`, {
			method: "PUT",
			body: "not json",
		})
		expect(notJson.status).toBe(400)
		const mismatch = await fetch(`${base}/api/themes/t1`, {
			method: "PUT",
			body: JSON.stringify({ id: "t2" }),
		})
		expect(mismatch.status).toBe(400)
	})

	it("rejects unknown collections and unsafe ids", async () => {
		expect((await fetch(`${base}/api/nope`)).status).toBe(404)
		expect(
			(await fetch(`${base}/api/themes/..%2Fescape`, { method: "PUT", body: "{}" }))
				.status
		).toBe(400)
	})
})

describe("content versions over HTTP", () => {
	it("starts empty, so a client reads an unstamped server", async () => {
		const res = await fetch(`${base}/api/content-versions`)
		expect(res.status).toBe(200)
		expect(await res.json()).toEqual({})
	})

	// Stamped collections refuse header-less writes from then on (see the
	// "behind the content schema" block), so this stamps only collections no
	// later block writes to through the shared server.
	it("stores a stamp per collection and reads them all back", async () => {
		for (const [collection, v] of [
			["embed-instances", 4],
			["themes", 2],
		] as const) {
			const put = await fetch(`${base}/api/content-versions/${collection}`, {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: `{"v":${v}}`,
			})
			expect(put.status).toBe(204)
		}
		expect(await (await fetch(`${base}/api/content-versions`)).json()).toEqual({
			"embed-instances": 4,
			themes: 2,
		})
	})

	it("overwrites a collection's stamp rather than accumulating rows", async () => {
		await fetch(`${base}/api/content-versions/fonts`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: '{"v":1}',
		})
		await fetch(`${base}/api/content-versions/fonts`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: '{"v":2}',
		})
		const all = (await (await fetch(`${base}/api/content-versions`)).json()) as
			Record<string, number>
		expect(all.fonts).toBe(2)
	})

	// The id segment is a collection NAME, so it comes from a whitelist —
	// a typo must not quietly create a stamp nothing will ever read.
	it("404s an unknown collection", async () => {
		const res = await fetch(`${base}/api/content-versions/nope`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: '{"v":1}',
		})
		expect(res.status).toBe(404)
	})

	it("rejects bodies that aren't a non-negative integer version", async () => {
		for (const body of ['{"v":"4"}', '{"v":-1}', '{"v":1.5}', "{}", "nope"]) {
			const res = await fetch(`${base}/api/content-versions/visuals`, {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body,
			})
			expect(res.status).toBe(400)
		}
	})

	it("rejects DELETE and a collection-level write", async () => {
		expect(
			(
				await fetch(`${base}/api/content-versions/visuals`, {
					method: "DELETE",
				})
			).status
		).toBe(405)
		expect(
			(await fetch(`${base}/api/content-versions`, { method: "PUT" })).status
		).toBe(405)
	})
})

describe("datasets over HTTP", () => {
	it("round-trips an uncompressed body", async () => {
		const dataset = { id: "ds-1", name: "Numbers", rows: [{ a: 1 }, { a: 2 }] }
		const put = await fetch(`${base}/api/datasets/ds-1`, {
			method: "PUT",
			body: JSON.stringify(dataset),
		})
		expect(put.status).toBe(204)
		const record = await (await fetch(`${base}/api/datasets`)).json()
		expect(record).toEqual({ "ds-1": dataset })
	})

	it("stores an uncompressed body by compressing it server-side", async () => {
		const dataset = { id: "ds-2", name: "Plain" }
		await fetch(`${base}/api/datasets/ds-2`, {
			method: "PUT",
			body: JSON.stringify(dataset),
		})
		const record = (await (
			await fetch(`${base}/api/datasets`)
		).json()) as Record<string, unknown>
		expect(record["ds-2"]).toEqual(dataset)
	})

	it("refuses a compressed body with 415, valid gzip or not, and stores nothing", async () => {
		const dataset = { id: "ds-gz", name: "Zipped" }
		const bodies = [gzipSync(JSON.stringify(dataset)), Buffer.from("definitely not gzip")]
		for (const body of bodies) {
			for (const path of ["ds-gz", "ds-gz/versions/dv-gz"]) {
				const res = await fetch(`${base}/api/datasets/${path}`, {
					method: "PUT",
					headers: { "content-encoding": "gzip" },
					body,
				})
				expect(res.status).toBe(415)
				expect(res.headers.get("accept-encoding")).toBe("identity")
				expect(((await res.json()) as { error: string }).error).toMatch(
					/not accepted.*uncompressed/
				)
			}
		}
		const record = (await (
			await fetch(`${base}/api/datasets`)
		).json()) as Record<string, unknown>
		expect(record["ds-gz"]).toBeUndefined()
		expect(existsSync(join(dataDir, "ds-gz.json.gz"))).toBe(false)
	})

	it("takes Content-Encoding: identity as uncompressed", async () => {
		const put = await fetch(`${base}/api/datasets/ds-id`, {
			method: "PUT",
			headers: { "content-encoding": "identity" },
			body: JSON.stringify({ id: "ds-id" }),
		})
		expect(put.status).toBe(204)
		await fetch(`${base}/api/datasets/ds-id`, { method: "DELETE" })
	})

	it("deletes datasets idempotently", async () => {
		await fetch(`${base}/api/datasets/ds-1`, { method: "DELETE" })
		await fetch(`${base}/api/datasets/ds-1`, { method: "DELETE" })
		const record = (await (
			await fetch(`${base}/api/datasets`)
		).json()) as Record<string, unknown>
		expect(record["ds-1"]).toBeUndefined()
	})
})

describe("static serving", () => {
	it("serves files and falls back to index.html for SPA routes", async () => {
		const index = await fetch(`${base}/`)
		expect(await index.text()).toContain("spa")
		const spaRoute = await fetch(`${base}/editor/new`)
		expect(await spaRoute.text()).toContain("spa")
	})

	it("keeps traversal attempts inside the dist root", async () => {
		const res = await fetch(`${base}/..%2F..%2Fetc%2Fpasswd`)
		expect(res.status).toBe(200)
		expect(await res.text()).toContain("spa")
	})
})

describe("dataset metadata index and per-dataset reads", () => {
	const put = (id: string, body: unknown) =>
		fetch(`${base}/api/datasets/${id}`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		})

	const putMeta = (id: string, body: unknown) =>
		fetch(`${base}/api/datasets/${id}/meta`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		})

	const dataset = (id: string) => ({
		id,
		name: `Set ${id}`,
		fields: [{ name: "a", inferredType: "quantitative" }],
		versions: [{ id: `${id}-v1`, filename: "a.csv", rows: [{ a: "1" }] }],
	})

	const meta = (id: string) => ({
		id,
		name: `Set ${id}`,
		fields: [{ name: "a", inferredType: "quantitative" }],
		versions: [{ id: `${id}-v1`, filename: "a.csv", rowCount: 1 }],
	})

	it("keeps the bare collection GET returning full bodies for older clients", async () => {
		await put("ds-compat", dataset("ds-compat"))
		const res = await fetch(`${base}/api/datasets`)
		expect(res.status).toBe(200)
		const all = (await res.json()) as Record<string, { versions: unknown[] }>
		// A browser still running the previous bundle depends on this shape.
		expect(all["ds-compat"]).toEqual(dataset("ds-compat"))
	})

	it("serves un-hydrated datasets as null rather than omitting them", async () => {
		await put("ds-nometa", dataset("ds-nometa"))
		const res = await fetch(`${base}/api/datasets?view=index`)
		expect(res.status).toBe(200)
		const index = (await res.json()) as Record<string, unknown>
		// Present-but-null is what tells the client to hydrate. Omitting the id
		// would read as "this dataset was deleted".
		expect(Object.keys(index)).toContain("ds-nometa")
		expect(index["ds-nometa"]).toBeNull()
	})

	it("returns stored meta on the index and carries no row data", async () => {
		await put("ds-meta", dataset("ds-meta"))
		expect((await putMeta("ds-meta", meta("ds-meta"))).status).toBe(204)

		const res = await fetch(`${base}/api/datasets?view=index`)
		const index = (await res.json()) as Record<string, unknown>
		expect(index["ds-meta"]).toEqual(meta("ds-meta"))
		const versions = (index["ds-meta"] as { versions: object[] }).versions
		expect(versions.every((v) => !("rows" in v))).toBe(true)
	})

	it("invalidates meta when a new body lands", async () => {
		await put("ds-churn", dataset("ds-churn"))
		await putMeta("ds-churn", meta("ds-churn"))
		await put("ds-churn", dataset("ds-churn"))

		const index = (await (await fetch(`${base}/api/datasets?view=index`)).json()) as Record<string, unknown>
		expect(index["ds-churn"]).toBeNull()
	})

	it("rejects a meta body carrying version rows", async () => {
		await put("ds-fat", dataset("ds-fat"))
		const res = await putMeta("ds-fat", dataset("ds-fat"))
		expect(res.status).toBe(400)
	})

	it("rejects a meta body whose id contradicts the URL", async () => {
		await put("ds-mismatch", dataset("ds-mismatch"))
		const res = await putMeta("ds-mismatch", meta("ds-other"))
		expect(res.status).toBe(400)
	})

	it("serves one dataset body by id", async () => {
		await put("ds-one", dataset("ds-one"))
		const res = await fetch(`${base}/api/datasets/ds-one`)
		expect(res.status).toBe(200)
		expect(await res.json()).toEqual(dataset("ds-one"))
	})

	it("answers 304 when the client already has the current body", async () => {
		await put("ds-etag", dataset("ds-etag"))
		const first = await fetch(`${base}/api/datasets/ds-etag`)
		const etag = first.headers.get("etag")
		expect(etag).toBeTruthy()
		await first.arrayBuffer()

		const second = await fetch(`${base}/api/datasets/ds-etag`, {
			headers: { "if-none-match": etag as string },
		})
		expect(second.status).toBe(304)
	})

	it("404s an unknown dataset id and an unknown sub-resource", async () => {
		expect((await fetch(`${base}/api/datasets/ds-missing`)).status).toBe(404)
		await put("ds-sub", dataset("ds-sub"))
		expect((await fetch(`${base}/api/datasets/ds-sub/nonsense`)).status).toBe(404)
	})

	it("rejects an unsafe id on the meta route", async () => {
		const res = await fetch(`${base}/api/datasets/..%2Fescape/meta`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: "{}",
		})
		expect(res.status).toBe(400)
	})
})

describe("thumbnail-free visuals reads", () => {
	const putVisual = (id: string, body: unknown) =>
		fetch(`${base}/api/visuals/${id}`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		})

	const getVisuals = async (query = "") =>
		(await (await fetch(`${base}/api/visuals${query}`)).json()) as {
			id: string
			thumbnail?: string | null
		}[]

	type StoredVisual = { id: string; name?: string; thumbnail?: string | null }
	const find = (list: StoredVisual[], id: string): StoredVisual | undefined =>
		list.find((v) => v.id === id)

	it("omits thumbnails when asked, and includes them by default", async () => {
		await putVisual("v-thumb", {
			id: "v-thumb",
			name: "Chart",
			thumbnail: "data:image/png;base64,AA",
		})

		expect(find(await getVisuals(), "v-thumb")?.thumbnail).toBe(
			"data:image/png;base64,AA"
		)
		expect(find(await getVisuals("?thumbnails=0"), "v-thumb")).not.toHaveProperty(
			"thumbnail"
		)
	})

	// The rule that makes the flag safe to save back through: a session that
	// read visuals without thumbnails must not blank the stored preview of
	// whatever it saves.
	it("keeps the stored thumbnail when a save omits the key entirely", async () => {
		await putVisual("v-keep", {
			id: "v-keep",
			name: "Chart",
			thumbnail: "data:image/png;base64,AA",
		})
		await putVisual("v-keep", { id: "v-keep", name: "Renamed" })

		const stored = find(await getVisuals(), "v-keep")
		expect(stored?.name).toBe("Renamed")
		expect(stored?.thumbnail).toBe("data:image/png;base64,AA")
	})

	it("clears the thumbnail when a save sets it to null explicitly", async () => {
		await putVisual("v-clear", {
			id: "v-clear",
			name: "Chart",
			thumbnail: "data:image/png;base64,AA",
		})
		await putVisual("v-clear", { id: "v-clear", name: "Chart", thumbnail: null })

		expect(find(await getVisuals(), "v-clear")?.thumbnail).toBeNull()
	})
})

describe("per-version dataset bodies", () => {
	const rows = (n: number) =>
		Array.from({ length: n }, (_, i) => ({ a: String(i) }))

	const putVersion = (dsId: string, vId: string, body: unknown) =>
		fetch(`${base}/api/datasets/${dsId}/versions/${vId}`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		})

	// The managed header is what the real client sends: it means "I issue the
	// per-version PUTs/DELETEs myself", so the server keeps the version rows.
	// Without it (an old-bundle client) a body PUT purges them — see the
	// dedicated tests below.
	const putDataset = (id: string, body: unknown, managed = true) =>
		fetch(`${base}/api/datasets/${id}`, {
			method: "PUT",
			headers: {
				"content-type": "application/json",
				...(managed ? { "x-vis-versions-managed": "1" } : {}),
			},
			body: JSON.stringify(body),
		})

	it("round-trips one version's rows without touching the others", async () => {
		await putDataset("ds-pv", { id: "ds-pv", versions: [] })
		await putVersion("ds-pv", "dv-1", { id: "dv-1", rows: rows(2) })
		await putVersion("ds-pv", "dv-2", { id: "dv-2", rows: rows(5) })

		const one = await fetch(`${base}/api/datasets/ds-pv/versions/dv-1`)
		expect(one.status).toBe(200)
		expect(await one.json()).toEqual({ id: "dv-1", rows: rows(2) })
	})

	// Every version of every dataset written before the split lands here. It
	// is the signal to fall back to the whole-dataset body, not an error.
	it("404s a version with no stored body of its own", async () => {
		await putDataset("ds-legacy", {
			id: "ds-legacy",
			versions: [{ id: "dv-old", rows: rows(1) }],
		})
		const res = await fetch(`${base}/api/datasets/ds-legacy/versions/dv-old`)
		expect(res.status).toBe(404)
		// …while the whole-dataset body still answers, so nothing is stranded.
		expect((await fetch(`${base}/api/datasets/ds-legacy`)).status).toBe(200)
	})

	it("answers 304 for a version the client already holds", async () => {
		await putDataset("ds-etag2", { id: "ds-etag2", versions: [] })
		await putVersion("ds-etag2", "dv-1", { id: "dv-1", rows: rows(1) })
		const first = await fetch(`${base}/api/datasets/ds-etag2/versions/dv-1`)
		const etag = first.headers.get("etag")
		await first.arrayBuffer()
		const second = await fetch(`${base}/api/datasets/ds-etag2/versions/dv-1`, {
			headers: { "if-none-match": etag as string },
		})
		expect(second.status).toBe(304)
	})

	it("a version delete is accepted without touching any version's rows", async () => {
		await putDataset("ds-del", { id: "ds-del", versions: [] })
		await putVersion("ds-del", "dv-1", { id: "dv-1", rows: rows(1) })
		await putVersion("ds-del", "dv-2", { id: "dv-2", rows: rows(1) })

		const accepted = await fetch(`${base}/api/datasets/ds-del/versions/dv-1`, {
			method: "DELETE",
			headers: { "x-vis-save": "0123456789abcdef0123456789abcdef" },
		})
		expect(accepted.status).toBe(204)
		// The rows go with the metadata that no longer lists them (below).
		for (const v of ["dv-1", "dv-2"]) {
			expect((await fetch(`${base}/api/datasets/ds-del/versions/${v}`)).status).toBe(200)
		}
	})

	it("takes every version body with the dataset when it is deleted", async () => {
		await putDataset("ds-cascade", { id: "ds-cascade", versions: [] })
		await putVersion("ds-cascade", "dv-1", { id: "dv-1", rows: rows(1) })
		await putVersion("ds-cascade", "dv-2", { id: "dv-2", rows: rows(1) })

		await fetch(`${base}/api/datasets/ds-cascade`, { method: "DELETE" })

		for (const v of ["dv-1", "dv-2"]) {
			expect(
				(await fetch(`${base}/api/datasets/ds-cascade/versions/${v}`)).status
			).toBe(404)
		}
		// And the dataset is not listed any more.
		const index = (await (
			await fetch(`${base}/api/datasets?view=index`)
		).json()) as Record<string, unknown>
		expect(index).not.toHaveProperty("ds-cascade")
	})

	it("rejects an unsafe version id", async () => {
		const res = await fetch(
			`${base}/api/datasets/ds-pv/versions/..%2Fescape`,
			{ method: "GET" }
		)
		expect(res.status).toBe(400)
	})

	it("does not mistake a version file for a dataset in the index", async () => {
		await putDataset("ds-index", { id: "ds-index", versions: [] })
		await putVersion("ds-index", "dv-1", { id: "dv-1", rows: rows(1) })
		const index = (await (
			await fetch(`${base}/api/datasets?view=index`)
		).json()) as Record<string, unknown>
		expect(Object.keys(index)).not.toContain("ds-index.dv-1")
	})

	// A version PUT racing (or trailing) the dataset's DELETE must not
	// resurrect deleted rows: without an index row for the parent, the write
	// is refused and nothing is left servable — mirroring the meta route's
	// anti-resurrection no-op.
	it("no-ops a version PUT whose dataset does not exist", async () => {
		const res = await putVersion("ds-ghost", "dv-1", {
			id: "dv-1",
			rows: rows(1),
		})
		expect(res.status).toBe(204)
		expect(
			(await fetch(`${base}/api/datasets/ds-ghost/versions/dv-1`)).status
		).toBe(404)
	})

	// An old-bundle client (rolling deploy) writes the whole body with no
	// version follow-ups, so the stored per-version bodies describe the
	// PREVIOUS rows — possibly versions the write removed. The server purges
	// them; readers fall back to the whole body until the next re-split.
	it("purges stored versions on a body PUT without the managed header", async () => {
		await putDataset("ds-old", { id: "ds-old", versions: [] })
		await putVersion("ds-old", "dv-1", { id: "dv-1", rows: rows(1) })
		await putDataset(
			"ds-old",
			{ id: "ds-old", versions: [] },
			/* managed */ false
		)
		expect(
			(await fetch(`${base}/api/datasets/ds-old/versions/dv-1`)).status
		).toBe(404)
		// The whole body still answers — nothing is stranded.
		expect((await fetch(`${base}/api/datasets/ds-old`)).status).toBe(200)
	})

	it("keeps stored versions on a body PUT with the managed header", async () => {
		await putDataset("ds-new", { id: "ds-new", versions: [] })
		await putVersion("ds-new", "dv-1", { id: "dv-1", rows: rows(1) })
		await putDataset("ds-new", { id: "ds-new", versions: [] })
		expect(
			(await fetch(`${base}/api/datasets/ds-new/versions/dv-1`)).status
		).toBe(200)
	})

	const putMeta = (dsId: string, versionIds: string[]) =>
		fetch(`${base}/api/datasets/${dsId}/meta`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				id: dsId,
				name: `Set ${dsId}`,
				versions: versionIds.map((id) => ({ id, filename: "a.csv", rowCount: 1 })),
			}),
		})

	// The meta PUT is the last write of a sync, so its version list is the
	// authority: a stored version it does not list was deleted by some session
	// (possibly one whose DELETE request never landed) and a fresh session
	// hydrating from the whole body can never know to remove it. The server
	// must purge it here — row AND file — or it is served forever.
	it("purges stored versions the meta PUT does not list", async () => {
		await putDataset("ds-reconcile", { id: "ds-reconcile", versions: [] })
		await putVersion("ds-reconcile", "dv-keep", { id: "dv-keep", rows: rows(1) })
		await putVersion("ds-reconcile", "dv-orphan", {
			id: "dv-orphan",
			rows: rows(1),
		})

		expect((await putMeta("ds-reconcile", ["dv-keep"])).status).toBe(204)

		expect(
			(await fetch(`${base}/api/datasets/ds-reconcile/versions/dv-orphan`)).status
		).toBe(404)
		expect(readdirSync(dataDir)).not.toContain("ds-reconcile.dv-orphan.json.gz")
	})

	it("keeps every version the meta PUT lists", async () => {
		await putDataset("ds-listed", { id: "ds-listed", versions: [] })
		await putVersion("ds-listed", "dv-1", { id: "dv-1", rows: rows(1) })
		await putVersion("ds-listed", "dv-2", { id: "dv-2", rows: rows(2) })

		expect((await putMeta("ds-listed", ["dv-1", "dv-2"])).status).toBe(204)

		for (const v of ["dv-1", "dv-2"]) {
			expect(
				(await fetch(`${base}/api/datasets/ds-listed/versions/${v}`)).status
			).toBe(200)
		}
		expect(readdirSync(dataDir)).toContain("ds-listed.dv-1.json.gz")
		expect(readdirSync(dataDir)).toContain("ds-listed.dv-2.json.gz")
	})

	// The purge trusts each listed version's id, so an entry without a string
	// id is malformed meta — rejected before anything is stored or purged.
	it("rejects meta whose versions lack a string id, purging nothing", async () => {
		await putDataset("ds-badmeta", { id: "ds-badmeta", versions: [] })
		await putVersion("ds-badmeta", "dv-1", { id: "dv-1", rows: rows(1) })

		const res = await fetch(`${base}/api/datasets/ds-badmeta/meta`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ id: "ds-badmeta", versions: [{ filename: "a.csv" }] }),
		})
		expect(res.status).toBe(400)
		expect(
			(await fetch(`${base}/api/datasets/ds-badmeta/versions/dv-1`)).status
		).toBe(200)
	})
})

describe("published embeds over HTTP", () => {
	const uuid = (suffix: string): string =>
		`01234567-89ab-4cde-8f01-2345678${suffix}`

	/** The smallest payload inside the public boundary (publicEmbed.ts). */
	const PUBLIC_PAYLOAD = {
		visual: { id: "embed", name: "Sales", datasetId: null, themeId: null },
		dataset: null,
		theme: null,
		fonts: [],
	}

	/** What the editor holds for a visual: stored records, private fields
	 *  and all. */
	const STORED = {
		visual: {
			id: "vis-internal-1",
			name: "Sales",
			folderId: "fl-internal-1",
			datasetId: "ds-internal-1",
			createdAtVersionId: "dv-internal-1",
			themeId: "th-internal-1",
			encodings: { x: "Region" },
			thumbnail: "data:image/png;base64,THUMBNAIL",
			createdAt: 1790000000001,
			updatedAt: 1790000000002,
			updatedBy: { id: "user-internal-1", name: "someone@example.com" },
			sentinelField: "SENTINEL-VISUAL",
		},
		dataset: {
			id: "ds-internal-1",
			name: "Quarterly numbers",
			fields: [{ name: "Region", inferredType: "categorical", sentinelField: "SENTINEL-FIELD" }],
			versions: [
				{
					id: "dv-internal-1",
					filename: "private file.csv",
					note: "version note",
					createdAt: 1790000000003,
					rows: [{ Region: "North" }],
					sentinelField: "SENTINEL-VERSION",
				},
			],
			latestVersionId: "dv-internal-1",
			createdAt: 1790000000004,
			sentinelField: "SENTINEL-DATASET",
		},
		theme: {
			id: "th-internal-1",
			name: "House theme",
			isSystem: false,
			defaultFill: "#123456",
			sentinelField: "SENTINEL-THEME",
		},
		fonts: [],
		sentinelField: "SENTINEL-PAYLOAD",
	}
	const PRIVATE_TEXT = [
		"someone@example.com",
		"user-internal-1",
		"updatedBy",
		"SENTINEL",
		"vis-internal-1",
		"fl-internal-1",
		"ds-internal-1",
		"dv-internal-1",
		"th-internal-1",
		"private file.csv",
		"version note",
		"Quarterly numbers",
		"House theme",
		"THUMBNAIL",
		"179000000000",
	]

	it("refuses a payload holding a field that isn't public", async () => {
		const id = uuid("0eeee")
		const put = (payload: unknown) =>
			fetch(`${base}/api/embeds/${id}`, {
				method: "PUT",
				body: JSON.stringify({ v: 1, parts: ["full"], payload }),
			})
		const stored = await put(STORED)
		expect(stored.status).toBe(400)
		expect(JSON.stringify(await stored.json())).toContain("isn't public")
		expect(
			(await put({ ...PUBLIC_PAYLOAD, visual: { ...PUBLIC_PAYLOAD.visual, updatedBy: {} } }))
				.status
		).toBe(400)
		expect(
			(await put({ ...PUBLIC_PAYLOAD, visual: { ...PUBLIC_PAYLOAD.visual, id: "vis-internal-1" } }))
				.status
		).toBe(400)
		expect(existsSync(join(publishDir, "embeds", id))).toBe(false)
	})

	it("a stored visual published through the public builder leaves its private fields behind", async () => {
		const id = uuid("0ffff")
		const res = await fetch(`${base}/api/embeds/${id}`, {
			method: "PUT",
			body: JSON.stringify({ v: 1, parts: ["full"], payload: toPublicPayload(STORED) }),
		})
		expect(res.status).toBe(200)
		const html = readFileSync(join(publishDir, "embeds", id, "index.html"), "utf-8")
		for (const text of PRIVATE_TEXT) expect(html).not.toContain(text)
		// …and what the chart draws from is there.
		expect(html).toContain('"encodings":{"x":"Region"}')
		expect(html).toContain('"rows":[{"Region":"North"}]')
		expect(html).toContain('"defaultFill":"#123456"')
	})

	it("PUT publishes the requested parts and answers with public file URLs", async () => {
		const id = uuid("0aaaa")
		const res = await fetch(`${base}/api/embeds/${id}`, {
			method: "PUT",
			body: JSON.stringify({
				v: 1,
				parts: ["full", "chart"],
				payload: PUBLIC_PAYLOAD,
			}),
		})
		expect(res.status).toBe(200)
		expect(await res.json()).toEqual({
			v: 1,
			urls: {
				full: `https://embeds.example.com/embeds/${id}/index.html`,
				chart: `https://embeds.example.com/embeds/${id}/chart.html`,
			},
		})
		const html = readFileSync(
			join(publishDir, "embeds", id, "index.html"),
			"utf-8"
		)
		expect(html).toContain('"part":"full"')
		expect(html).toContain('"visual":{"id":"embed","name":"Sales"')
	})

	it("refuses a compressed publish body with 415 and publishes nothing", async () => {
		const id = uuid("0bbbb")
		const body = gzipSync(
			JSON.stringify({ v: 1, parts: ["full"], payload: PUBLIC_PAYLOAD })
		)
		const res = await fetch(`${base}/api/embeds/${id}`, {
			method: "PUT",
			headers: { "content-encoding": "gzip" },
			body,
		})
		expect(res.status).toBe(415)
		expect(((await res.json()) as { error: string }).error).toMatch(
			/Compressed request bodies are not accepted/
		)
		expect(existsSync(join(publishDir, "embeds", id))).toBe(false)
	})

	it("413s a body declared over the publish cap before reading it, saying so", async () => {
		// The cap is the longest string the server can decode; past it the old
		// route answered "Body is not valid gzip". Only the headers and one
		// byte go out: the answer must come before the body is read.
		expect(EMBED_BODY_CAP_BYTES).toBeLessThanOrEqual(bufferConstants.MAX_STRING_LENGTH)
		const id = uuid("0bbbc")
		const res = await declaredPut(`/api/embeds/${id}`, EMBED_BODY_CAP_BYTES + 1)
		expect(res.status).toBe(413)
		expect(res.headers.connection).toBe("close")
		expect((JSON.parse(res.body) as { error: string }).error).toBe(
			`The request body is larger than this request accepts (${EMBED_BODY_CAP_BYTES} bytes at most).`
		)
		expect(existsSync(join(publishDir, "embeds", id))).toBe(false)
	})

	it("republish drops parts the request omits", async () => {
		const id = uuid("0cccc")
		const put = (parts: string[]) =>
			fetch(`${base}/api/embeds/${id}`, {
				method: "PUT",
				body: JSON.stringify({ v: 1, parts, payload: PUBLIC_PAYLOAD }),
			})
		await put(["full", "legend"])
		await put(["full"])
		const dir = join(publishDir, "embeds", id)
		expect(existsSync(join(dir, "index.html"))).toBe(true)
		expect(existsSync(join(dir, "legend.html"))).toBe(false)
	})

	it("DELETE unpublishes, idempotently", async () => {
		const id = uuid("0dddd")
		await fetch(`${base}/api/embeds/${id}`, {
			method: "PUT",
			body: JSON.stringify({ v: 1, parts: ["full"], payload: PUBLIC_PAYLOAD }),
		})
		expect(
			(await fetch(`${base}/api/embeds/${id}`, { method: "DELETE" })).status
		).toBe(204)
		expect(existsSync(join(publishDir, "embeds", id))).toBe(false)
		expect(
			(await fetch(`${base}/api/embeds/${id}`, { method: "DELETE" })).status
		).toBe(204)
	})

	it("rejects non-UUID publish ids and malformed bodies with 400", async () => {
		expect(
			(
				await fetch(`${base}/api/embeds/ei-123-abc`, {
					method: "PUT",
					body: JSON.stringify({ v: 1, parts: ["full"], payload: PUBLIC_PAYLOAD }),
				})
			).status
		).toBe(400)
		const bad = async (body: string) =>
			(
				await fetch(`${base}/api/embeds/${uuid("0eeee")}`, {
					method: "PUT",
					body,
				})
			).status
		expect(await bad("not json")).toBe(400)
		expect(await bad(JSON.stringify({ v: 1, parts: [], payload: PUBLIC_PAYLOAD }))).toBe(400)
		expect(
			await bad(JSON.stringify({ v: 1, parts: ["nope"], payload: PUBLIC_PAYLOAD }))
		).toBe(400)
		expect(await bad(JSON.stringify({ v: 2, parts: ["full"], payload: PUBLIC_PAYLOAD }))).toBe(
			400
		)
		expect(await bad(JSON.stringify({ v: 1, parts: ["full"] }))).toBe(400)
	})

	it("answers 405 for methods other than PUT/DELETE and 404 without an id", async () => {
		expect(
			(await fetch(`${base}/api/embeds/${uuid("0ffff")}`)).status
		).toBe(405)
		expect((await fetch(`${base}/api/embeds`)).status).toBe(404)
	})

	describe("picture upload (PUT /api/embeds/<id>/image)", () => {
		const PNG = Buffer.from([
			0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02,
		])

		const publish = (id: string) =>
			fetch(`${base}/api/embeds/${id}`, {
				method: "PUT",
				body: JSON.stringify({ v: 1, parts: ["full"], payload: PUBLIC_PAYLOAD }),
			})

		const upload = (id: string, bytes: Buffer, name = "image") => {
			const form = new FormData()
			form.append(name, new Blob([new Uint8Array(bytes)], { type: "image/png" }), "image.png")
			return fetch(`${base}/api/embeds/${id}/image`, { method: "PUT", body: form })
		}

		const imageFile = (id: string) => join(publishDir, "embeds", id, "image.png")

		it("writes image.png and answers with its public URL", async () => {
			const id = uuid("1aaaa")
			await publish(id)
			const res = await upload(id, PNG)
			expect(res.status).toBe(200)
			expect(await res.json()).toEqual({
				v: 1,
				url: `https://embeds.example.com/embeds/${id}/image.png`,
			})
			expect(readFileSync(imageFile(id)).equals(PNG)).toBe(true)
		})

		it("rejects a wrong part name, a non-PNG, and extra parts with 400", async () => {
			const id = uuid("1bbbb")
			await publish(id)
			expect((await upload(id, PNG, "thumbnail")).status).toBe(400)
			expect((await upload(id, Buffer.from("GIF89a....."))).status).toBe(400)
			const form = new FormData()
			form.append("image", new Blob([new Uint8Array(PNG)], { type: "image/png" }), "image.png")
			form.append("image", new Blob([new Uint8Array(PNG)], { type: "image/png" }), "again.png")
			const two = await fetch(`${base}/api/embeds/${id}/image`, {
				method: "PUT",
				body: form,
			})
			expect(two.status).toBe(400)
			const json = await fetch(`${base}/api/embeds/${id}/image`, {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: "{}",
			})
			expect(json.status).toBe(400)
			expect(existsSync(imageFile(id))).toBe(false)
		})

		it("404s for an embed that is not published and creates nothing", async () => {
			const id = uuid("1cccc")
			expect((await upload(id, PNG)).status).toBe(404)
			expect(existsSync(join(publishDir, "embeds", id))).toBe(false)
		})

		it("413s past the picture cap", async () => {
			const id = uuid("1dddd")
			await publish(id)
			const big = Buffer.concat([PNG, Buffer.alloc(EMBED_IMAGE_BODY_CAP_BYTES)])
			const res = await upload(id, big).catch(() => null)
			// As with thumbnails: a 413 or a reset connection; nothing lands.
			if (res) expect(res.status).toBe(413)
			expect(existsSync(imageFile(id))).toBe(false)
		})

		it("405s methods other than PUT, 400s a bad id, 404s other sub-paths", async () => {
			const id = uuid("1eeee")
			await publish(id)
			expect((await fetch(`${base}/api/embeds/${id}/image`)).status).toBe(405)
			expect(
				(await fetch(`${base}/api/embeds/${id}/image`, { method: "DELETE" })).status
			).toBe(405)
			expect((await upload("not-a-uuid", PNG)).status).toBe(400)
			expect(
				(await fetch(`${base}/api/embeds/${id}/other`, { method: "PUT" })).status
			).toBe(404)
		})

		it("a republish retires the picture; an unpublish removes it with the folder", async () => {
			const id = uuid("1ffff")
			await publish(id)
			await upload(id, PNG)
			await publish(id)
			expect(existsSync(imageFile(id))).toBe(false)
			await upload(id, PNG)
			expect(
				(await fetch(`${base}/api/embeds/${id}`, { method: "DELETE" })).status
			).toBe(204)
			expect(existsSync(join(publishDir, "embeds", id))).toBe(false)
		})
	})

	describe("vector picture upload (PUT /api/embeds/<id>/vector)", () => {
		const SVG = Buffer.from(
			'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4"/></svg>',
			"utf-8"
		)

		const publish = (id: string) =>
			fetch(`${base}/api/embeds/${id}`, {
				method: "PUT",
				body: JSON.stringify({ v: 1, parts: ["full"], payload: PUBLIC_PAYLOAD }),
			})

		const upload = (id: string, bytes: Buffer, name = "vector") => {
			const form = new FormData()
			form.append(name, new Blob([new Uint8Array(bytes)], { type: "image/svg+xml" }), "image.svg")
			return fetch(`${base}/api/embeds/${id}/vector`, { method: "PUT", body: form })
		}

		const vectorFile = (id: string) => join(publishDir, "embeds", id, "image.svg")

		it("writes image.svg and answers with its public URL", async () => {
			const id = uuid("2aaaa")
			await publish(id)
			const res = await upload(id, SVG)
			expect(res.status).toBe(200)
			expect(await res.json()).toEqual({
				v: 1,
				url: `https://embeds.example.com/embeds/${id}/image.svg`,
			})
			expect(readFileSync(vectorFile(id)).equals(SVG)).toBe(true)
		})

		it("refuses a scripted or fetching SVG, a PNG, and a wrong part name with 400", async () => {
			const id = uuid("2bbbb")
			await publish(id)
			expect((await upload(id, SVG, "image")).status).toBe(400)
			expect((await upload(id, Buffer.from([0x89, 0x50, 0x4e, 0x47]))).status).toBe(400)
			expect(
				(await upload(id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'))).status
			).toBe(400)
			expect(
				(
					await upload(
						id,
						Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><image href="https://x/y.png"/></svg>')
					)
				).status
			).toBe(400)
			expect(existsSync(vectorFile(id))).toBe(false)
		})

		it("404s for an embed that is not published; a republish retires the vector", async () => {
			const id = uuid("2cccc")
			expect((await upload(id, SVG)).status).toBe(404)
			expect(existsSync(join(publishDir, "embeds", id))).toBe(false)
			await publish(id)
			await upload(id, SVG)
			await publish(id)
			expect(existsSync(vectorFile(id))).toBe(false)
		})

		it("405s methods other than PUT", async () => {
			const id = uuid("2dddd")
			await publish(id)
			expect((await fetch(`${base}/api/embeds/${id}/vector`)).status).toBe(405)
		})
	})
})

describe("multipart thumbnail uploads", () => {
	const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02])

	const putVisual = (id: string, body: unknown) =>
		fetch(`${base}/api/visuals/${id}`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		})

	const upload = (id: string, bytes: Buffer, name = "thumbnail") => {
		const form = new FormData()
		form.append(name, new Blob([new Uint8Array(bytes)], { type: "image/png" }), "thumbnail.png")
		return fetch(`${base}/api/visuals/${id}/thumbnail`, { method: "PUT", body: form })
	}

	const stored = async (id: string) =>
		(
			(await (await fetch(`${base}/api/visuals`)).json()) as {
				id: string
				name?: string
				thumbnail?: string | null
			}[]
		).find((v) => v.id === id)

	it("stores the PNG as the same data URL the inline path kept", async () => {
		await putVisual("v-mp", { id: "v-mp", name: "Chart" })
		const res = await upload("v-mp", PNG)
		expect(res.status).toBe(204)

		const row = await stored("v-mp")
		expect(row?.name).toBe("Chart")
		expect(row?.thumbnail).toBe(`data:image/png;base64,${PNG.toString("base64")}`)
	})

	it("a later thumbnail-free JSON save keeps it; an explicit null clears it", async () => {
		await putVisual("v-mp-keep", { id: "v-mp-keep", name: "Chart" })
		await upload("v-mp-keep", PNG)
		await putVisual("v-mp-keep", { id: "v-mp-keep", name: "Renamed" })
		expect((await stored("v-mp-keep"))?.thumbnail).toBe(
			`data:image/png;base64,${PNG.toString("base64")}`
		)
		await putVisual("v-mp-keep", { id: "v-mp-keep", name: "Renamed", thumbnail: null })
		expect((await stored("v-mp-keep"))?.thumbnail).toBeNull()
	})

	it("404s for a visual that is not stored rather than inventing a row", async () => {
		const res = await upload("v-mp-missing", PNG)
		expect(res.status).toBe(404)
		expect(await stored("v-mp-missing")).toBeUndefined()
	})

	it("rejects a part that is not a PNG", async () => {
		await putVisual("v-mp-bad", { id: "v-mp-bad", name: "Chart" })
		const res = await upload("v-mp-bad", Buffer.from("GIF89a....."))
		expect(res.status).toBe(400)
		expect((await stored("v-mp-bad"))?.thumbnail).toBeNull()
	})

	it("rejects a body without a thumbnail file part", async () => {
		await putVisual("v-mp-nopart", { id: "v-mp-nopart", name: "Chart" })
		expect((await upload("v-mp-nopart", PNG, "other")).status).toBe(400)
		const form = new FormData()
		form.append("thumbnail", "a plain field, not a file")
		const res = await fetch(`${base}/api/visuals/v-mp-nopart/thumbnail`, {
			method: "PUT",
			body: form,
		})
		expect(res.status).toBe(400)
	})

	it("rejects extra parts and a malformed ending", async () => {
		await putVisual("v-mp-extra", { id: "v-mp-extra", name: "Chart" })
		const form = new FormData()
		form.append("thumbnail", new Blob([new Uint8Array(PNG)], { type: "image/png" }), "thumbnail.png")
		form.append("note", "an extra part")
		const extra = await fetch(`${base}/api/visuals/v-mp-extra/thumbnail`, {
			method: "PUT",
			body: form,
		})
		expect(extra.status).toBe(400)

		const head = Buffer.from(
			'--b\r\nContent-Disposition: form-data; name="thumbnail"; filename="thumbnail.png"\r\n\r\n',
			"latin1"
		)
		for (const tail of ["\r\n--b--\r\ntrailing junk", "\r\n--b", ""]) {
			const res = await fetch(`${base}/api/visuals/v-mp-extra/thumbnail`, {
				method: "PUT",
				headers: { "content-type": "multipart/form-data; boundary=b" },
				body: Buffer.concat([head, PNG, Buffer.from(tail, "latin1")]),
			})
			expect(res.status).toBe(400)
		}
		expect((await stored("v-mp-extra"))?.thumbnail).toBeNull()
	})

	it("rejects a non-multipart body and a non-PUT method", async () => {
		await putVisual("v-mp-json", { id: "v-mp-json", name: "Chart" })
		const json = await fetch(`${base}/api/visuals/v-mp-json/thumbnail`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ thumbnail: "data:image/png;base64,AA" }),
		})
		expect(json.status).toBe(400)
		const get = await fetch(`${base}/api/visuals/v-mp-json/thumbnail`)
		expect(get.status).toBe(405)
		expect((await stored("v-mp-json"))?.thumbnail).toBeNull()
	})

	it("413s past the thumbnail cap", async () => {
		await putVisual("v-mp-big", { id: "v-mp-big", name: "Chart" })
		const big = Buffer.concat([PNG, Buffer.alloc(THUMBNAIL_BODY_CAP_BYTES)])
		const res = await upload("v-mp-big", big).catch(() => null)
		// The server destroys the socket on overflow; depending on timing the
		// client sees the 413 or a reset connection. Either way nothing lands.
		if (res) expect(res.status).toBe(413)
		expect((await stored("v-mp-big"))?.thumbnail).toBeNull()
	})

	it("other visual sub-resources stay 404", async () => {
		const res = await fetch(`${base}/api/visuals/v-mp/other`, { method: "PUT" })
		expect(res.status).toBe(404)
	})
})

describe("single visual reads and conditional saves", () => {
	const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02])

	const put = (id: string, body: unknown, headers: Record<string, string> = {}) =>
		fetch(`${base}/api/visuals/${id}`, {
			method: "PUT",
			headers: { "content-type": "application/json", ...headers },
			body: JSON.stringify(body),
		})

	const read = (id: string) => fetch(`${base}/api/visuals/${id}`)

	const tagOf = async (id: string) => (await read(id)).headers.get("etag")

	const upload = (id: string, headers: Record<string, string> = {}) => {
		const form = new FormData()
		form.append("thumbnail", new Blob([new Uint8Array(PNG)], { type: "image/png" }), "thumbnail.png")
		return fetch(`${base}/api/visuals/${id}/thumbnail`, { method: "PUT", body: form, headers })
	}

	const listed = async (id: string) =>
		(
			(await (await fetch(`${base}/api/visuals`)).json()) as {
				id: string
				thumbnail?: string | null
				[key: string]: unknown
			}[]
		).find((v) => v.id === id)

	it("GET answers one visual without its thumbnail, with a strong ETag", async () => {
		await put("v-get", { id: "v-get", name: "Chart", thumbnail: "data:image/png;base64,AA" })
		const res = await read("v-get")
		expect(res.status).toBe(200)
		expect(res.headers.get("etag")).toMatch(/^"[0-9a-f]{64}"$/)
		expect(await res.json() as Record<string, unknown>).toEqual({ id: "v-get", name: "Chart" })

		await upload("v-get")
		const after = await read("v-get")
		expect(await after.json() as Record<string, unknown>).toEqual({ id: "v-get", name: "Chart" })
	})

	it("GET 404s a missing visual and 400s an unsafe id", async () => {
		expect((await read("v-nobody")).status).toBe(404)
		expect((await fetch(`${base}/api/visuals/..%2Fescape`)).status).toBe(400)
		// Other collections still have no single-item read.
		expect((await fetch(`${base}/api/folders/f-any`)).status).toBe(405)
	})

	it("two identical bodies share a tag; a different body does not", async () => {
		const first = await put("v-same", { id: "v-same", name: "A" })
		const second = await put("v-same", { id: "v-same", name: "A" })
		expect(first.headers.get("etag")).toBe(second.headers.get("etag"))
		const third = await put("v-same", { id: "v-same", name: "B" })
		expect(third.headers.get("etag")).not.toBe(first.headers.get("etag"))
	})

	it("a landed save answers the new body's ETag, untagged or tagged", async () => {
		const created = await put("v-tag", { id: "v-tag", name: "One" })
		expect(created.status).toBe(204)
		expect(created.headers.get("etag")).toBe(await tagOf("v-tag"))
		const tag = created.headers.get("etag") as string
		const next = await put("v-tag", { id: "v-tag", name: "Two" }, { "if-match": tag })
		expect(next.status).toBe(204)
		expect(next.headers.get("etag")).toBe(await tagOf("v-tag"))
		expect(next.headers.get("etag")).not.toBe(tag)
	})

	it("of two saves at one tag exactly one lands; the stored body is the winner's", async () => {
		const tag = (await put("v-race", { id: "v-race", name: "Base" })).headers.get("etag") as string
		const [a, b] = await Promise.all([
			put("v-race", { id: "v-race", name: "A" }, { "if-match": tag }),
			put("v-race", { id: "v-race", name: "B" }, { "if-match": tag }),
		])
		expect([a.status, b.status].sort()).toEqual([204, 412])
		const winner = a.status === 204 ? "A" : "B"
		const landed = a.status === 204 ? a : b
		const res = await read("v-race")
		expect((await res.json() as Record<string, unknown>).name).toBe(winner)
		expect(res.headers.get("etag")).toBe(landed.headers.get("etag"))
	})

	it("a later save at a stale tag is 412 and writes nothing; an untagged one lands", async () => {
		const stale = (await put("v-stale", { id: "v-stale", name: "Old" })).headers.get("etag") as string
		await put("v-stale", { id: "v-stale", name: "Newer" })
		const refused = await put("v-stale", { id: "v-stale", name: "Mine" }, { "if-match": stale })
		expect(refused.status).toBe(412)
		expect(refused.headers.get("etag")).toBeNull()
		expect((await (await read("v-stale")).json() as Record<string, unknown>).name).toBe("Newer")

		const untagged = await put("v-stale", { id: "v-stale", name: "Last write" })
		expect(untagged.status).toBe(204)
		expect((await (await read("v-stale")).json() as Record<string, unknown>).name).toBe("Last write")
	})

	it("If-Match lists: one matching strong tag lands; a weak tag never matches", async () => {
		const tag = (await put("v-list", { id: "v-list", name: "One" })).headers.get("etag") as string
		const weak = await put("v-list", { id: "v-list", name: "Weak" }, { "if-match": `W/${tag}` })
		expect(weak.status).toBe(412)
		const listedTags = await put(
			"v-list",
			{ id: "v-list", name: "Two" },
			{ "if-match": `"0000", ${tag}` }
		)
		expect(listedTags.status).toBe(204)
		expect((await (await read("v-list")).json() as Record<string, unknown>).name).toBe("Two")
	})

	it("If-Match: * lands over an existing visual; on a missing one it is 412 and stores nothing", async () => {
		await put("v-star", { id: "v-star", name: "One" })
		expect((await put("v-star", { id: "v-star", name: "Two" }, { "if-match": "*" })).status).toBe(204)
		expect((await (await read("v-star")).json() as Record<string, unknown>).name).toBe("Two")

		const missing = await put("v-star-new", { id: "v-star-new", name: "New" }, { "if-match": "*" })
		expect(missing.status).toBe(412)
		expect((await read("v-star-new")).status).toBe(404)
		expect(await listed("v-star-new")).toBeUndefined()
		const tagged = await put("v-star-new", { id: "v-star-new" }, { "if-match": '"abc"' })
		expect(tagged.status).toBe(412)
		expect((await read("v-star-new")).status).toBe(404)
	})

	it("a thumbnail upload leaves the tag alone and stamps thumbnailAt from its header", async () => {
		const tag = (await put("v-thumb-at", { id: "v-thumb-at", name: "Chart", thumbnailAt: 5 })).headers.get("etag")
		expect((await upload("v-thumb-at", { "x-vis-thumbnail-at": "1700000000000" })).status).toBe(204)
		const res = await read("v-thumb-at")
		expect(res.headers.get("etag")).toBe(tag)
		expect(await res.json() as Record<string, unknown>).toEqual({ id: "v-thumb-at", name: "Chart", thumbnailAt: 1700000000000 })
		expect((await listed("v-thumb-at"))?.thumbnail).toBe(`data:image/png;base64,${PNG.toString("base64")}`)

		// An older stamp is not refused.
		expect((await upload("v-thumb-at", { "x-vis-thumbnail-at": "0" })).status).toBe(204)
		expect((await (await read("v-thumb-at")).json() as Record<string, unknown>).thumbnailAt).toBe(0)

		// Without the header, the stamp is untouched; the tag still holds.
		expect((await upload("v-thumb-at")).status).toBe(204)
		const plain = await read("v-thumb-at")
		expect((await plain.json() as Record<string, unknown>).thumbnailAt).toBe(0)
		expect(plain.headers.get("etag")).toBe(tag)
		expect(
			(await put("v-thumb-at", { id: "v-thumb-at", name: "Mine" }, { "if-match": tag as string })).status
		).toBe(204)
	})

	it("a malformed thumbnail-at header is 400 and writes neither the PNG nor the stamp", async () => {
		await put("v-thumb-bad", { id: "v-thumb-bad", name: "Chart" })
		for (const value of ["-1", "1.5", "soon", "", "99999999999999999"]) {
			const res = await upload("v-thumb-bad", { "x-vis-thumbnail-at": value })
			expect(res.status, value).toBe(400)
		}
		expect(await read("v-thumb-bad").then((r) => r.json())).toEqual({ id: "v-thumb-bad", name: "Chart" })
		expect((await listed("v-thumb-bad"))?.thumbnail).toBeNull()
	})
})

describe("writes from a build behind the content schema", () => {
	// Chart saves carry no version of their own, so a tab still running the
	// previous bundle after a deploy would write the previous shape back over
	// migrated content. Every write names the version its build writes; the
	// server refuses one behind the stored stamp — and one naming none.
	//
	// Its own server: the stamps this block sets can only move forward, and
	// would refuse every header-less write the other blocks make.
	let own: Server
	let base: string
	beforeAll(async () => {
		const dbDir = mkdtempSync(join(tmpdir(), "vis-routes-stale-db-"))
		const distDir = mkdtempSync(join(tmpdir(), "vis-routes-stale-dist-"))
		writeFileSync(join(distDir, "index.html"), "<title>spa</title>")
		const handler = createHandler({
			config: {
				baseUrl: "https://charts.example.com",
				dbDir,
				dataDir: mkdtempSync(join(tmpdir(), "vis-routes-stale-data-")),
				port: 0,
				publishDir: mkdtempSync(join(tmpdir(), "vis-routes-stale-publish-")),
				publishBaseUrl: "https://embeds.example.com",
				authMode: "none",
			},
			db: openDb(dbDir),
			distDir,
		})
		own = createServer((req, res) => void handler(req, res))
		await new Promise<void>((resolve) => own.listen(0, resolve))
		base = `http://127.0.0.1:${(own.address() as AddressInfo).port}`
	})
	afterAll(() => {
		own.close()
	})

	const put = (path: string, headers: Record<string, string> = {}) =>
		fetch(`${base}${path}`, {
			method: "PUT",
			headers: { "content-type": "application/json", ...headers },
			body: JSON.stringify({ id: path.split("/").pop(), name: "x" }),
		})
	const stamp = (collection: string, v: number) =>
		fetch(`${base}/api/content-versions/${collection}`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: `{"v":${v}}`,
		})

	it("an unstamped collection takes a write from any build", async () => {
		expect((await put("/api/embed-instances/ei-open")).status).toBe(204)
		expect(
			(await put("/api/embed-instances/ei-open2", { "x-vis-content-version": "1" })).status
		).toBe(204)
	})

	it("once stamped, a write naming no version or an older one is refused with 409", async () => {
		await stamp("embed-instances", 3)
		const unversioned = await put("/api/embed-instances/ei-old")
		expect(unversioned.status).toBe(409)
		expect(await unversioned.text()).toMatch(/content version 3/)
		expect(
			(await put("/api/embed-instances/ei-old", { "x-vis-content-version": "2" })).status
		).toBe(409)
		expect(
			(await put("/api/embed-instances/ei-old", { "x-vis-content-version": "junk" })).status
		).toBe(409)
		// Nothing landed.
		const all = (await (await fetch(`${base}/api/embed-instances`)).json()) as Record<
			string,
			unknown
		>
		expect(all["ei-old"]).toBeUndefined()
	})

	it("a build at or ahead of the stamp writes (ahead = migrating before it moves the stamp)", async () => {
		await stamp("embed-instances", 3)
		expect(
			(await put("/api/embed-instances/ei-cur", { "x-vis-content-version": "3" })).status
		).toBe(204)
		expect(
			(await put("/api/embed-instances/ei-next", { "x-vis-content-version": "4" })).status
		).toBe(204)
		const del = await fetch(`${base}/api/embed-instances/ei-next`, {
			method: "DELETE",
			headers: { "x-vis-content-version": "3" },
		})
		expect(del.status).toBe(204)
		const stale = await fetch(`${base}/api/embed-instances/ei-cur`, { method: "DELETE" })
		expect(stale.status).toBe(409)
	})

	it("guards every versioned route: datasets and their sub-resources, thumbnails, published embeds", async () => {
		await stamp("datasets", 1)
		await stamp("visuals", 7)
		const dataset = await fetch(`${base}/api/datasets/ds-s`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ id: "ds-s", rows: [] }),
		})
		expect(dataset.status).toBe(409)
		expect(
			(
				await fetch(`${base}/api/datasets/ds-s/meta`, {
					method: "PUT",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ id: "ds-s" }),
				})
			).status
		).toBe(409)
		expect(
			(
				await fetch(`${base}/api/visuals/v-s/thumbnail`, {
					method: "PUT",
					headers: { "content-type": "multipart/form-data; boundary=x" },
					body: "--x--",
				})
			).status
		).toBe(409)
		expect(
			(
				await fetch(`${base}/api/embeds/0b7f3c2e-4d1a-4e8b-9c6d-2f1e3a4b5c6d`, {
					method: "PUT",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ v: 1, parts: ["html"], payload: {} }),
				})
			).status
		).toBe(409)
		expect(
			(
				await fetch(`${base}/api/embeds/0b7f3c2e-4d1a-4e8b-9c6d-2f1e3a4b5c6d/image`, {
					method: "PUT",
					headers: { "content-type": "multipart/form-data; boundary=x" },
					body: "--x--",
				})
			).status
		).toBe(409)
		// Unversioned collections are untouched: folders have no schema.
		expect((await put("/api/folders/f-any")).status).toBe(204)
	})

	it("a stamp cannot be wound back by a build behind it", async () => {
		await stamp("themes", 5)
		const back = await stamp("themes", 4)
		expect(back.status).toBe(409)
		expect((await stamp("themes", 5)).status).toBe(204)
		expect((await stamp("themes", 6)).status).toBe(204)
	})
})

describe("identity from the host: config user, presence, saver stamps", () => {
	// Its own server, with the host's `identify` hook. The test host names
	// the user in a header; a real host reads its own session.
	let own: Server
	let base: string
	beforeAll(async () => {
		const dbDir = mkdtempSync(join(tmpdir(), "vis-routes-identity-db-"))
		const distDir = mkdtempSync(join(tmpdir(), "vis-routes-identity-dist-"))
		writeFileSync(join(distDir, "index.html"), "<title>spa</title>")
		const handler = createHandler({
			config: {
				baseUrl: "https://charts.example.com",
				dbDir,
				dataDir: mkdtempSync(join(tmpdir(), "vis-routes-identity-data-")),
				port: 0,
				publishDir: mkdtempSync(join(tmpdir(), "vis-routes-identity-publish-")),
				publishBaseUrl: "https://embeds.example.com",
				authMode: "none",
			},
			db: openDb(dbDir),
			distDir,
			identify: (req) => {
				const raw = req.headers["x-test-user"]
				if (raw === "throw") throw new Error("session store down")
				return typeof raw === "string" ? (JSON.parse(raw) as never) : null
			},
		})
		own = createServer((req, res) => void handler(req, res))
		await new Promise<void>((resolve) => own.listen(0, resolve))
		base = `http://127.0.0.1:${(own.address() as AddressInfo).port}`
	})
	afterAll(() => {
		own.close()
	})

	const JANE = { id: "jane@example.com", name: "Jane Doe" }
	const NANCY = { id: "nancy@example.com", name: "Nancy Organ" }
	const as = (user: { id: string; name: string } | null): Record<string, string> =>
		user ? { "x-test-user": JSON.stringify(user) } : {}

	it("names the signed-in user in /api/config, and nobody when anonymous", async () => {
		const signedIn = await fetch(`${base}/api/config`, { headers: as(JANE) })
		expect(await signedIn.json()).toEqual({
			v: 1,
			baseUrl: "https://charts.example.com",
			user: JANE,
		})
		const anonymous = await fetch(`${base}/api/config`)
		expect(await anonymous.json()).toEqual({ v: 1, baseUrl: "https://charts.example.com" })
		// A hook that throws is anonymous, not a failed boot probe.
		const broken = await fetch(`${base}/api/config`, { headers: { "x-test-user": "throw" } })
		expect(broken.status).toBe(200)
		expect(await broken.json()).toEqual({ v: 1, baseUrl: "https://charts.example.com" })
	})

	const beat = (tabId: string, visualId: string, user: typeof JANE | null) =>
		fetch(`${base}/api/presence/${tabId}`, {
			method: "PUT",
			headers: { "content-type": "application/json", ...as(user) },
			body: JSON.stringify({ visualId }),
		})

	it("presence: a heartbeat answers with everyone in that visual's editor", async () => {
		expect(await (await beat("tab-n1", "v-shared", NANCY)).json()).toEqual({
			editors: [NANCY],
		})
		// Jane, in two tabs on the same chart, appears once; a third person
		// on another chart doesn't appear at all.
		await beat("tab-j1", "v-shared", JANE)
		await beat("tab-o1", "v-other", { id: "o", name: "Otto" })
		const res = await beat("tab-j2", "v-shared", JANE)
		expect(await res.json()).toEqual({ editors: [JANE, NANCY] })

		// Leaving removes the tab — only its owner's DELETE counts.
		await fetch(`${base}/api/presence/tab-n1`, { method: "DELETE", headers: as(JANE) })
		expect(await (await beat("tab-j1", "v-shared", JANE)).json()).toEqual({
			editors: [JANE, NANCY],
		})
		await fetch(`${base}/api/presence/tab-n1`, { method: "DELETE", headers: as(NANCY) })
		expect(await (await beat("tab-j1", "v-shared", JANE)).json()).toEqual({
			editors: [JANE],
		})
	})

	it("presence: refuses anonymous and malformed heartbeats", async () => {
		expect((await beat("tab-a", "v-shared", null)).status).toBe(401)
		expect((await beat("tab-a", "../etc", JANE)).status).toBe(400)
		expect((await beat("bad.id", "v-shared", JANE)).status).toBe(400)
	})

	const putVisual = (body: Record<string, unknown>, user: typeof JANE | null) =>
		fetch(`${base}/api/visuals/${String(body.id)}`, {
			method: "PUT",
			headers: { "content-type": "application/json", ...as(user) },
			body: JSON.stringify(body),
		})
	const storedVisual = async (id: string) =>
		((await (await fetch(`${base}/api/visuals?thumbnails=0`)).json()) as {
			id: string
			updatedBy?: unknown
		}[]).find((v) => v.id === id)

	it("a save is credited to the requester, whatever the client claims", async () => {
		await putVisual({ id: "v-stamp", name: "x", updatedAt: 1, updatedBy: JANE }, NANCY)
		expect((await storedVisual("v-stamp"))?.updatedBy).toEqual(NANCY)
	})

	it("a create with no updatedBy (an API client or agent) is credited to the requester", async () => {
		await putVisual({ id: "v-agent", name: "x", updatedAt: 1 }, NANCY)
		expect((await storedVisual("v-agent"))?.updatedBy).toEqual(NANCY)
		// A later move by someone else still keeps that saver.
		await putVisual({ id: "v-agent", name: "x", folderId: "f1", updatedAt: 1, updatedBy: NANCY }, JANE)
		expect((await storedVisual("v-agent"))?.updatedBy).toEqual(NANCY)
	})

	it("a write that leaves updatedBy alone (move, trash) keeps the saver", async () => {
		await putVisual({ id: "v-move", name: "x", updatedAt: 1, updatedBy: JANE }, JANE)
		// Nancy moves Jane's chart into a folder: same updatedBy as stored.
		await putVisual(
			{ id: "v-move", name: "x", folderId: "f1", updatedAt: 1, updatedBy: JANE },
			NANCY
		)
		expect((await storedVisual("v-move"))?.updatedBy).toEqual(JANE)
	})

	it("a stamped save answers the ETag of the body as stored, saver included", async () => {
		const res = await putVisual({ id: "v-stamp-tag", name: "x", updatedBy: JANE }, NANCY)
		const read = await fetch(`${base}/api/visuals/v-stamp-tag`)
		expect(((await read.json()) as { updatedBy?: unknown }).updatedBy).toEqual(NANCY)
		expect(res.headers.get("etag")).toBe(read.headers.get("etag"))
	})

	it("an anonymous write can't change or invent the saver", async () => {
		await putVisual({ id: "v-anon", name: "x", updatedBy: JANE }, JANE)
		await putVisual({ id: "v-anon", name: "x", updatedBy: { id: "evil", name: "Evil" } }, null)
		expect((await storedVisual("v-anon"))?.updatedBy).toEqual(JANE)
		await putVisual({ id: "v-anon-new", name: "x", updatedBy: JANE }, null)
		expect(await storedVisual("v-anon-new")).not.toHaveProperty("updatedBy")
	})
})

describe("identity off (no identify hook)", () => {
	it("has no presence endpoint", async () => {
		const res = await fetch(`${base}/api/presence/tab-1`, {
			method: "PUT",
			body: JSON.stringify({ visualId: "v1" }),
		})
		expect(res.status).toBe(404)
	})
})

describe("VIS_AUTH_MODE=header: proxy headers name the user, bare requests get 401", () => {
	// The standalone server wired as main.ts wires it in header mode: the
	// forwarded-header hook plus `requireUser`. A proxy in front sets the
	// headers on every request it forwards, so a request without them is a
	// lapsed session — not an anonymous visitor to serve.
	let own: Server
	let base: string
	beforeAll(async () => {
		const dbDir = mkdtempSync(join(tmpdir(), "vis-routes-header-db-"))
		const distDir = mkdtempSync(join(tmpdir(), "vis-routes-header-dist-"))
		writeFileSync(join(distDir, "index.html"), "<title>spa</title>")
		const handler = createHandler({
			config: {
				baseUrl: "https://charts.example.com",
				dbDir,
				dataDir: mkdtempSync(join(tmpdir(), "vis-routes-header-data-")),
				port: 0,
				publishDir: mkdtempSync(join(tmpdir(), "vis-routes-header-publish-")),
				publishBaseUrl: "https://embeds.example.com",
				authMode: "header",
			},
			db: openDb(dbDir),
			distDir,
			identify: identifyFromForwardedHeaders,
			requireUser: true,
		})
		own = createServer((req, res) => void handler(req, res))
		await new Promise<void>((resolve) => own.listen(0, resolve))
		base = `http://127.0.0.1:${(own.address() as AddressInfo).port}`
	})
	afterAll(() => {
		own.close()
	})

	const GUID = "3f2a9c1e-8d4b-4e6f-9a0b-1c2d3e4f5a6b"
	const EMAIL = "jane.doe@example.com"
	const forwarded = { "x-forwarded-user": GUID, "x-forwarded-email": EMAIL }

	it("GET /alive answers without identity; everything else is a plain 401", async () => {
		expect((await fetch(`${base}/alive`)).status).toBe(200)
		for (const path of ["/api/config", "/api/visuals", "/", "/editor/abc"]) {
			const res = await fetch(`${base}${path}`, { redirect: "manual" })
			expect(res.status, path).toBe(401)
			expect(res.headers.get("location")).toBeNull()
		}
		const write = await fetch(`${base}/api/visuals/v1`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ id: "v1", name: "x" }),
		})
		expect(write.status).toBe(401)
		// Nothing was stored by the refused write.
		const listed = await fetch(`${base}/api/visuals?thumbnails=0`, { headers: forwarded })
		expect(await listed.json()).toEqual([])
	})

	it("/api/config names the person from the forwarded headers, with no sign-out", async () => {
		const res = await fetch(`${base}/api/config`, { headers: forwarded })
		expect(res.status).toBe(200)
		expect(await res.json()).toEqual({
			v: 1,
			baseUrl: "https://charts.example.com",
			user: { id: GUID, name: EMAIL },
		})
	})

	it("presence and saver stamps run on the forwarded identity", async () => {
		const beat = await fetch(`${base}/api/presence/tab-1`, {
			method: "PUT",
			headers: { "content-type": "application/json", ...forwarded },
			body: JSON.stringify({ visualId: "v-h" }),
		})
		expect(await beat.json()).toEqual({ editors: [{ id: GUID, name: EMAIL }] })

		await fetch(`${base}/api/visuals/v-h`, {
			method: "PUT",
			headers: { "content-type": "application/json", ...forwarded },
			body: JSON.stringify({
				id: "v-h",
				name: "x",
				updatedAt: 1,
				updatedBy: { id: "client-claim", name: "Someone Else" },
			}),
		})
		const stored = ((await (
			await fetch(`${base}/api/visuals?thumbnails=0`, { headers: forwarded })
		).json()) as { id: string; updatedBy?: unknown }[]).find((v) => v.id === "v-h")
		expect(stored?.updatedBy).toEqual({ id: GUID, name: EMAIL })
	})

	it("static pages serve to an identified request", async () => {
		const res = await fetch(`${base}/editor/abc`, { headers: forwarded })
		expect(res.status).toBe(200)
		expect(await res.text()).toContain("<title>spa</title>")
	})
})

// A session that holds an older copy of a data set must not be able to
// overwrite a newer one: its body would drop the versions it never saw, and
// its meta would have the server delete their rows.
describe("conditional data set saves", () => {
	const json = { "content-type": "application/json" }
	const version = (id: string) => ({ id, rows: [{ a: id }] })
	const body = (id: string, versionIds: string[]) => ({
		id,
		versions: versionIds.map(version),
	})
	const ifMatchOf = (tag: string | undefined): Record<string, string> =>
		tag === undefined ? {} : { "if-match": tag }

	const putBody = (id: string, versionIds: string[], ifMatch?: string) =>
		rawFetch(`${base}/api/datasets/${id}`, {
			method: "PUT",
			headers: { ...json, "x-vis-versions-managed": "1", ...ifMatchOf(ifMatch) },
			body: JSON.stringify(body(id, versionIds)),
		})
	/** A save's id, as a client mints one per save. */
	const newSave = () => randomBytes(16).toString("hex")
	/** A body PUT that names its save and how many versions that save's
	 *  version DELETEs asked to remove. */
	const putBodyAsking = (
		id: string,
		versionIds: string[],
		ifMatch: string,
		saveId: string,
		count: number
	) =>
		rawFetch(`${base}/api/datasets/${id}`, {
			method: "PUT",
			headers: {
				...json,
				"x-vis-versions-managed": "1",
				"if-match": ifMatch,
				"x-vis-save": saveId,
				"x-vis-removal-count": String(count),
			},
			body: JSON.stringify(body(id, versionIds)),
		})
	const putVersion = (id: string, versionId: string, ifMatch?: string) =>
		rawFetch(`${base}/api/datasets/${id}/versions/${versionId}`, {
			method: "PUT",
			headers: { ...json, ...ifMatchOf(ifMatch) },
			body: JSON.stringify(version(versionId)),
		})
	/** A version DELETE of save `saveId` (by default a save of its own). */
	const deleteVersion = (id: string, versionId: string, ifMatch?: string, saveId = newSave()) =>
		rawFetch(`${base}/api/datasets/${id}/versions/${versionId}`, {
			method: "DELETE",
			headers: { ...ifMatchOf(ifMatch), "x-vis-save": saveId },
		})
	const deleteDataset = (id: string, ifMatch?: string) =>
		rawFetch(`${base}/api/datasets/${id}`, { method: "DELETE", headers: ifMatchOf(ifMatch) })
	const putMeta = (
		id: string,
		versionIds: string[],
		ifMatch?: string,
		scoped: string[] = []
	) =>
		rawFetch(`${base}/api/datasets/${id}/meta`, {
			method: "PUT",
			headers: { ...json, ...ifMatchOf(ifMatch) },
			body: JSON.stringify({
				id,
				versions: versionIds.map((v) => ({
					id: v,
					...(scoped.includes(v) ? { scoped: true } : {}),
				})),
			}),
		})
	const read = async (id: string) => {
		const res = await rawFetch(`${base}/api/datasets/${id}`)
		return {
			tag: res.headers.get("etag") ?? "",
			versionIds: ((await res.json()) as { versions: { id: string }[] }).versions.map(
				(v) => v.id
			),
		}
	}
	/** A whole save as the client issues it: body, version rows, meta last,
	 *  the last two under the tag the body write answered with. */
	const save = async (
		id: string,
		versionIds: string[],
		ifMatch?: string,
		scoped: string[] = []
	) => {
		const put = await putBody(id, versionIds, ifMatch)
		if (put.status !== 204) return put.status
		const tag = put.headers.get("etag") ?? undefined
		for (const v of versionIds) await putVersion(id, v, tag)
		return (await putMeta(id, versionIds, tag, scoped)).status
	}
	const storedVersion = async (id: string, versionId: string) =>
		(await rawFetch(`${base}/api/datasets/${id}/versions/${versionId}`)).status
	const listedVersions = async (id: string) => {
		const index = (await (await rawFetch(`${base}/api/datasets?view=index`)).json()) as Record<
			string,
			{ versions: { id: string }[] } | null
		>
		return index[id]?.versions.map((v) => v.id) ?? null
	}
	const putVisual = (id: string, visual: Record<string, unknown>) =>
		rawFetch(`${base}/api/visuals/${id}`, {
			method: "PUT",
			headers: json,
			body: JSON.stringify({ id, name: id, ...visual }),
		})

	it("answers a body PUT with the tag a read of that body carries", async () => {
		const put = await putBody("ds-tag", ["v1"])
		expect(put.status).toBe(204)
		expect(put.headers.get("etag")).toBeTruthy()
		expect((await read("ds-tag")).tag).toBe(put.headers.get("etag"))
	})

	it("gives every body write its own tag, even an identical one", async () => {
		const tags = new Set<string>()
		let tag: string | undefined
		for (let i = 0; i < 5; i++) {
			tag = (await putBody("ds-distinct", ["v1"], tag)).headers.get("etag") ?? ""
			tags.add(tag)
		}
		expect(tags.size).toBe(5)
	})

	it("two clients each add a version from the same copy, and both survive", async () => {
		expect(await save("ds-two", ["v1"])).toBe(204)
		// Both read the data set while it holds only v1.
		const a = await read("ds-two")
		const b = await read("ds-two")
		expect(a.tag).toBe(b.tag)

		// A adds vA.
		expect(await save("ds-two", [...a.versionIds, "vA"], a.tag)).toBe(204)

		// B adds vB to the copy it read, and is refused with nothing written.
		expect(await save("ds-two", [...b.versionIds, "vB"], b.tag)).toBe(412)
		expect((await read("ds-two")).versionIds).toEqual(["v1", "vA"])
		expect(await storedVersion("ds-two", "vA")).toBe(200)

		// B reads again and adds its version to what it finds.
		const again = await read("ds-two")
		expect(await save("ds-two", [...again.versionIds, "vB"], again.tag)).toBe(204)

		expect((await read("ds-two")).versionIds).toEqual(["v1", "vA", "vB"])
		expect(await listedVersions("ds-two")).toEqual(["v1", "vA", "vB"])
		for (const v of ["v1", "vA", "vB"]) {
			expect(await storedVersion("ds-two", v)).toBe(200)
		}
	})

	it("of two saves sent at once from one tag, exactly one lands", async () => {
		expect(await save("ds-race", ["v1"])).toBe(204)
		const { tag } = await read("ds-race")
		const statuses = await Promise.all([
			putBody("ds-race", ["v1", "vA"], tag).then((r) => r.status),
			putBody("ds-race", ["v1", "vB"], tag).then((r) => r.status),
		])
		expect([...statuses].sort()).toEqual([204, 412])
	})

	it("refuses metadata and version rows derived from a body that has since been replaced", async () => {
		// A's body lands, then B's lands over it before A's follow-ups go out.
		const first = await putBody("ds-latemeta", ["v1", "vA"])
		const tagA = first.headers.get("etag") ?? ""
		await putVersion("ds-latemeta", "v1", tagA)
		expect(await save("ds-latemeta", ["v1", "vA", "vB"], tagA)).toBe(204)

		// A's meta lists only what A knew. It must not land, or the purge
		// would delete vB's rows. Neither may A's late version rows or delete.
		expect((await putMeta("ds-latemeta", ["v1", "vA"], tagA)).status).toBe(412)
		expect((await putVersion("ds-latemeta", "vA", tagA)).status).toBe(412)
		expect((await deleteVersion("ds-latemeta", "vB", tagA)).status).toBe(412)
		expect(await listedVersions("ds-latemeta")).toEqual(["v1", "vA", "vB"])
		expect(await storedVersion("ds-latemeta", "vB")).toBe(200)
	})

	it("refuses a conditional save of a data set that is not stored", async () => {
		expect((await putBody("ds-absent", ["v1"], '"nothing"')).status).toBe(412)
		expect((await rawFetch(`${base}/api/datasets/ds-absent`)).status).toBe(404)
		expect((await putMeta("ds-absent", ["v1"], '"nothing"')).status).toBe(412)
	})

	it("matches neither * nor a weak tag", async () => {
		expect(await save("ds-strong", ["v1"])).toBe(204)
		const { tag } = await read("ds-strong")
		expect((await putBody("ds-strong", ["v1", "v2"], "*")).status).toBe(412)
		expect((await putBody("ds-strong", ["v1", "v2"], `W/${tag}`)).status).toBe(412)
		expect((await putBody("ds-strong", ["v1", "v2"], `"other", ${tag}`)).status).toBe(204)
	})

	it("refuses every write to a stored data set that names no copy, writing nothing", async () => {
		expect(await save("ds-plain", ["v1", "v2"])).toBe(204)
		const before = await read("ds-plain")

		expect((await putBody("ds-plain", ["v2"])).status).toBe(428)
		expect((await putMeta("ds-plain", ["v2"])).status).toBe(428)
		expect((await putVersion("ds-plain", "v3")).status).toBe(428)
		expect((await deleteVersion("ds-plain", "v1")).status).toBe(428)
		expect((await deleteDataset("ds-plain")).status).toBe(428)

		expect(await read("ds-plain")).toEqual(before)
		expect(await listedVersions("ds-plain")).toEqual(["v1", "v2"])
		expect(await storedVersion("ds-plain", "v1")).toBe(200)
		expect(await storedVersion("ds-plain", "v3")).toBe(404)
	})

	it("a write for a data set that is not stored creates nothing but the body", async () => {
		// Trailing a delete: neither may bring anything back.
		expect((await putVersion("ds-never", "v1")).status).toBe(204)
		expect((await putMeta("ds-never", ["v1"])).status).toBe(204)
		expect(await storedVersion("ds-never", "v1")).toBe(404)
		expect(await listedVersions("ds-never")).toBeNull()
		expect((await deleteDataset("ds-never")).status).toBe(204)
	})

	it("lists every stored body's tag, the one a read carries, without its rows", async () => {
		const tagsView = async () =>
			(await (await rawFetch(`${base}/api/dataset-tags`)).json()) as Record<string, string>
		await putBody("ds-tags-a", ["v1"])
		await putBody("ds-tags-b", ["v1", "v2"])
		const listed = await tagsView()
		expect(listed["ds-tags-a"]).toBe((await read("ds-tags-a")).tag)
		expect(listed["ds-tags-b"]).toBe((await read("ds-tags-b")).tag)
		// Tags only: no rows, no metadata.
		expect(typeof listed["ds-tags-a"]).toBe("string")

		// A body write moves it; a delete drops the entry.
		const before = listed["ds-tags-a"]
		await putBody("ds-tags-a", ["v1", "v2"], before)
		expect((await tagsView())["ds-tags-a"]).not.toBe(before)
		expect((await tagsView())["ds-tags-a"]).toBe((await read("ds-tags-a")).tag)
		await deleteDataset("ds-tags-b", listed["ds-tags-b"])
		expect("ds-tags-b" in (await tagsView())).toBe(false)
		// What a delete naming the listed tag needs: it lands.
		const now = (await tagsView())["ds-tags-a"]
		expect((await deleteDataset("ds-tags-a", now)).status).toBe(204)
		// Its own path: only GET, nothing under it.
		expect((await rawFetch(`${base}/api/dataset-tags`, { method: "PUT", body: "{}" })).status).toBe(405)
		expect((await rawFetch(`${base}/api/dataset-tags/ds-tags-a`)).status).toBe(404)
	})

	it("says whether a stored body's metadata is stored with it", async () => {
		const metaOf = async (id: string) =>
			(await rawFetch(`${base}/api/datasets/${id}`)).headers.get("x-vis-dataset-meta")
		const put = await putBody("ds-meta-flag", ["v1"])
		const tag = put.headers.get("etag") ?? ""
		// A save cut off after its body, or one whose last step is on its way.
		expect(await metaOf("ds-meta-flag")).toBe("missing")
		expect((await putMeta("ds-meta-flag", ["v1"], tag)).status).toBe(204)
		expect(await metaOf("ds-meta-flag")).toBe("stored")
		// A conditional read that finds the body unchanged says so too.
		const unchanged = await rawFetch(`${base}/api/datasets/ds-meta-flag`, {
			headers: { "if-none-match": tag },
		})
		expect(unchanged.status).toBe(304)
		expect(unchanged.headers.get("x-vis-dataset-meta")).toBe("stored")
	})

	it("refuses metadata that lists a version twice", async () => {
		const put = await putBody("ds-twice", ["v1"])
		const tag = put.headers.get("etag") ?? ""
		expect((await putMeta("ds-twice", ["v1", "mine", "theirs", "mine"], tag)).status).toBe(400)
		expect((await putMeta("ds-twice", ["v1"], tag)).status).toBe(204)
	})

	describe("the server decides what can be deleted", () => {
		/** Data set `id` with versions v1 (shared) and own (scoped to one chart). */
		const stored = async (id: string) => {
			expect(await save(id, ["v1", "own", "spare"], undefined, ["own", "spare"])).toBe(204)
			return (await read(id)).tag
		}

		it("keeps a version on a chart's own list", async () => {
			const tag = await stored("ds-held-list")
			await putVisual("vs-held-list", {
				datasetId: "ds-held-list",
				dataVersionIds: ["v1", "own"],
			})
			const refused = await deleteVersion("ds-held-list", "own", tag)
			expect(refused.status).toBe(423)
			// It names the version it kept: the client takes back that removal
			// and no other change the same save carried.
			expect(await refused.json()).toEqual({
				error: expect.any(String),
				versionIds: ["own"],
			})
			expect(await storedVersion("ds-held-list", "own")).toBe(200)
			// A version nothing holds is accepted for removal; its rows go
			// with the metadata that no longer lists it.
			expect((await deleteVersion("ds-held-list", "spare", tag)).status).toBe(204)
			expect(await save("ds-held-list", ["v1", "own"], tag, ["own"])).toBe(204)
			expect(await storedVersion("ds-held-list", "spare")).toBe(404)
		})

		it("a version delete removes nothing by itself; the metadata that leaves it out does", async () => {
			const tag = await stored("ds-intent-happy")
			expect((await deleteVersion("ds-intent-happy", "spare", tag)).status).toBe(204)
			expect(await storedVersion("ds-intent-happy", "spare")).toBe(200)
			expect((await read("ds-intent-happy")).versionIds).toEqual(["v1", "own", "spare"])
			const put = await putBody("ds-intent-happy", ["v1", "own"], tag)
			expect(put.status).toBe(204)
			expect(await storedVersion("ds-intent-happy", "spare")).toBe(200)
			const next = put.headers.get("etag") ?? ""
			expect((await putMeta("ds-intent-happy", ["v1", "own"], next, ["own"])).status).toBe(204)
			expect(await storedVersion("ds-intent-happy", "spare")).toBe(404)
			expect(await listedVersions("ds-intent-happy")).toEqual(["v1", "own"])
		})

		it("refuses the body that drops a version a chart took up after its delete was accepted", async () => {
			const tag = await stored("ds-intent-race")
			// A asks to remove `spare`; nothing holds it, so the server accepts
			// it under A's save.
			const save1 = newSave()
			const accepted = await deleteVersion("ds-intent-race", "spare", tag, save1)
			expect(accepted.status).toBe(204)
			// B saves a chart on `spare` before A's body arrives.
			await putVisual("vs-intent-race", { datasetId: "ds-intent-race", dataVersionIds: ["spare"] })
			const put = await putBodyAsking("ds-intent-race", ["v1", "own"], tag, save1, 1)
			expect(put.status).toBe(423)
			expect(await put.json()).toEqual({ error: expect.any(String), versionIds: ["spare"] })
			// Nothing was written or removed, and nothing else changed: the
			// tag stays, so no one else's save is refused for this one.
			const after = await read("ds-intent-race")
			expect(after).toEqual({ tag, versionIds: ["v1", "own", "spare"] })
			expect(await listedVersions("ds-intent-race")).toEqual(["v1", "own", "spare"])
			expect(await storedVersion("ds-intent-race", "spare")).toBe(200)
			const chart = (await (await rawFetch(`${base}/api/visuals/vs-intent-race`)).json()) as {
				dataVersionIds: string[]
			}
			expect(chart.dataVersionIds).toEqual(["spare"])
			// The removal was used up: the same body naming that save again is
			// refused, since the server can no longer check it.
			expect((await putBodyAsking("ds-intent-race", ["v1", "own"], tag, save1, 1)).status).toBe(412)
			// Asked again, the removal is refused at its delete.
			expect((await deleteVersion("ds-intent-race", "spare", tag)).status).toBe(423)
			// Made again without the removal, it lands.
			expect(await save("ds-intent-race", ["v1", "own", "spare", "new"], tag, ["own", "spare"])).toBe(204)
		})

		it("another client's body at that tag is checked against no removal but its own", async () => {
			const tag = await stored("ds-intent-other")
			// A asks to remove `spare`; a chart takes it up; then B, who read
			// the same copy and removes nothing, sends its body first. B's
			// save asked for no removal, so it lands.
			const saveA = newSave()
			const accepted = await deleteVersion("ds-intent-other", "spare", tag, saveA)
			expect(accepted.status).toBe(204)
			await putVisual("vs-intent-other", { datasetId: "ds-intent-other", dataVersionIds: ["spare"] })
			expect(
				await save("ds-intent-other", ["v1", "own", "spare", "vB"], tag, ["own", "spare"])
			).toBe(204)
			// A's body, which drops `spare`, names a body no longer stored.
			expect((await putBodyAsking("ds-intent-other", ["v1", "own"], tag, saveA, 1)).status).toBe(412)
			// A reads again; its removal, made again, is refused at its delete.
			const latest = await read("ds-intent-other")
			expect(latest.versionIds).toEqual(["v1", "own", "spare", "vB"])
			expect((await deleteVersion("ds-intent-other", "spare", latest.tag)).status).toBe(423)
			expect(await storedVersion("ds-intent-other", "spare")).toBe(200)
		})

		it("a removal is presented by the save that asked for it, once, for this data set only", async () => {
			const tag = await stored("ds-intent-token")
			const other = await stored("ds-intent-token-2")
			const saveA = newSave()
			expect((await deleteVersion("ds-intent-token", "spare", tag, saveA)).status).toBe(204)
			// Another data set's body naming that save: not a removal of that
			// data set, so it cannot be checked there; refused, nothing written.
			expect((await putBodyAsking("ds-intent-token-2", ["v1", "own"], other, saveA, 1)).status).toBe(
				412
			)
			expect((await read("ds-intent-token-2")).tag).toBe(other)
			// A made-up one: the same.
			expect((await putBodyAsking("ds-intent-token", ["v1", "own"], tag, newSave(), 1)).status).toBe(
				412
			)
			expect((await read("ds-intent-token")).versionIds).toEqual(["v1", "own", "spare"])
			// One that counts more removals than the save asked for (some
			// lapsed, or a restart lost them): the same.
			const saveB = newSave()
			expect((await deleteVersion("ds-intent-token", "spare", tag, saveB)).status).toBe(204)
			expect((await putBodyAsking("ds-intent-token", ["v1"], tag, saveB, 2)).status).toBe(412)
			expect((await read("ds-intent-token")).versionIds).toEqual(["v1", "own", "spare"])
			// A save id used for another data set's removal: refused at once.
			const saveC = newSave()
			expect((await deleteVersion("ds-intent-token", "spare", tag, saveC)).status).toBe(204)
			expect((await deleteVersion("ds-intent-token-2", "spare", other, saveC)).status).toBe(400)
			// And a removal that names no save at all.
			expect(
				(
					await rawFetch(`${base}/api/datasets/ds-intent-token/versions/spare`, {
						method: "DELETE",
						headers: { "if-match": tag },
					})
				).status
			).toBe(400)
		})

		it("one save's removals, however many, are named by its one save id", { timeout: 30_000 }, async () => {
			const versionIds = Array.from({ length: 120 }, (_, i) => `many-${i}`)
			expect(await save("ds-intent-many", ["v1", ...versionIds])).toBe(204)
			const { tag } = await read("ds-intent-many")
			const saveId = newSave()
			for (const versionId of versionIds) {
				expect((await deleteVersion("ds-intent-many", versionId, tag, saveId)).status).toBe(204)
			}
			// A proxy's retry of one of them is the same removal.
			expect((await deleteVersion("ds-intent-many", "many-0", tag, saveId)).status).toBe(204)
			const put = await putBodyAsking("ds-intent-many", ["v1"], tag, saveId, versionIds.length)
			expect(put.status).toBe(204)
			const next = put.headers.get("etag") ?? ""
			expect((await putMeta("ds-intent-many", ["v1"], next)).status).toBe(204)
			expect(await listedVersions("ds-intent-many")).toEqual(["v1"])
			expect(await storedVersion("ds-intent-many", "many-119")).toBe(404)
		})

		it("a removal whose body never comes refuses no one else's body", async () => {
			const tag = await stored("ds-intent-orphan")
			// A asks to remove `spare`, then never sends its body (the tab
			// closed, or the body was refused for its size).
			expect((await deleteVersion("ds-intent-orphan", "spare", tag)).status).toBe(204)
			await putVisual("vs-intent-orphan", { datasetId: "ds-intent-orphan", dataVersionIds: ["spare"] })
			// B read the same copy and removes nothing: its save is not A's
			// removal, and lands.
			expect(
				await save("ds-intent-orphan", ["v1", "own", "spare", "vB"], tag, ["own", "spare"])
			).toBe(204)
			expect((await read("ds-intent-orphan")).versionIds).toEqual(["v1", "own", "spare", "vB"])
			expect(await storedVersion("ds-intent-orphan", "spare")).toBe(200)
		})

		it("a body refused for its own removal leaves the tag, so a save whose body already landed finishes", async () => {
			const tag = await stored("ds-intent-finish")
			// A's body lands; its rows and metadata are still on their way.
			const a = await putBody("ds-intent-finish", ["v1", "own", "spare", "vA"], tag)
			expect(a.status).toBe(204)
			const tagA = a.headers.get("etag") ?? ""
			// B read A's body, asks to remove `spare`, and a chart takes it up
			// before B's body arrives: B's body is refused.
			const saveB = newSave()
			const accepted = await deleteVersion("ds-intent-finish", "spare", tagA, saveB)
			expect(accepted.status).toBe(204)
			await putVisual("vs-intent-finish", { datasetId: "ds-intent-finish", dataVersionIds: ["spare"] })
			const b = await putBodyAsking("ds-intent-finish", ["v1", "own", "vA"], tagA, saveB, 1)
			expect(b.status).toBe(423)
			// Nothing of B's was written, and the stored body is still A's, at
			// A's tag: A's rows and metadata land.
			expect((await read("ds-intent-finish")).tag).toBe(tagA)
			expect((await putVersion("ds-intent-finish", "vA", tagA)).status).toBe(204)
			expect(
				(await putMeta("ds-intent-finish", ["v1", "own", "spare", "vA"], tagA, ["own", "spare"])).status
			).toBe(204)
			expect(await listedVersions("ds-intent-finish")).toEqual(["v1", "own", "spare", "vA"])
		})

		it("a mixed removal refused in part leaves every version's rows stored", async () => {
			const tag = await stored("ds-intent-mixed")
			await putVisual("vs-intent-mixed", { datasetId: "ds-intent-mixed", dataVersionIds: ["own"] })
			// One save removes `spare` (unused) and `own` (held): the client
			// sends both deletes, one is refused, and it stops.
			expect((await deleteVersion("ds-intent-mixed", "spare", tag)).status).toBe(204)
			expect((await deleteVersion("ds-intent-mixed", "own", tag)).status).toBe(423)
			for (const v of ["v1", "own", "spare"]) {
				expect(await storedVersion("ds-intent-mixed", v)).toBe(200)
			}
			expect(await read("ds-intent-mixed")).toEqual({ tag, versionIds: ["v1", "own", "spare"] })
			// Made again without the refused removal, the unused one goes.
			expect((await deleteVersion("ds-intent-mixed", "spare", tag)).status).toBe(204)
			expect(await save("ds-intent-mixed", ["v1", "own"], tag, ["own"])).toBe(204)
			expect(await storedVersion("ds-intent-mixed", "spare")).toBe(404)
			expect(await storedVersion("ds-intent-mixed", "own")).toBe(200)
		})

		it("an accepted delete is checked only against the body it was made at", async () => {
			const tag = await stored("ds-intent-stale")
			expect((await deleteVersion("ds-intent-stale", "spare", tag)).status).toBe(204)
			// Another save lands first (it keeps `spare`), moving the tag.
			expect(await save("ds-intent-stale", ["v1", "own", "spare", "more"], tag, ["own", "spare"])).toBe(204)
			const { tag: now } = await read("ds-intent-stale")
			await putVisual("vs-intent-stale", { datasetId: "ds-intent-stale", dataVersionIds: ["spare"] })
			// A body at the new tag that keeps `spare` is not refused for the
			// old tag's delete.
			expect((await putBody("ds-intent-stale", ["v1", "own", "spare", "more", "x"], now)).status).toBe(
				204
			)
		})

		it("keeps a version a chart attached after the deleting tab loaded", async () => {
			const tag = await stored("ds-held-late")
			// The deleting tab saw no chart on `spare`. Another person then adds
			// it to their chart, which writes only the chart: the data set's
			// tag does not move.
			await putVisual("vs-held-late", { datasetId: "ds-held-late", dataVersionIds: ["spare"] })
			expect((await read("ds-held-late")).tag).toBe(tag)
			expect((await deleteVersion("ds-held-late", "spare", tag)).status).toBe(423)
			expect(await storedVersion("ds-held-late", "spare")).toBe(200)
		})

		it("a chart with no list holds the versions that are not scoped", async () => {
			const tag = await stored("ds-held-legacy")
			await putVisual("vs-held-legacy", { datasetId: "ds-held-legacy" })
			expect((await deleteVersion("ds-held-legacy", "v1", tag)).status).toBe(423)
			expect((await deleteVersion("ds-held-legacy", "own", tag)).status).toBe(204)
		})

		it("a version removed through its save loses its rows, though a chart with no list is on the data set", async () => {
			// v1 unscoped (a chart with no list holds it), v2 scoped (only a
			// chart that lists it does), and a chart with no list.
			expect(await save("ds-unlisted-purge", ["v1", "v2"], undefined, ["v2"])).toBe(204)
			const { tag } = await read("ds-unlisted-purge")
			await putVisual("vs-unlisted-purge", { datasetId: "ds-unlisted-purge" })
			const errors: string[] = []
			const quiet = vi.spyOn(console, "error").mockImplementation((line: unknown) => {
				errors.push(String(line))
			})
			const saveId = newSave()
			expect((await deleteVersion("ds-unlisted-purge", "v2", tag, saveId)).status).toBe(204)
			const put = await putBodyAsking("ds-unlisted-purge", ["v1"], tag, saveId, 1)
			expect(put.status).toBe(204)
			const next = put.headers.get("etag") ?? ""
			expect((await putMeta("ds-unlisted-purge", ["v1"], next)).status).toBe(204)
			// And a later metadata write has nothing to say about it either.
			expect((await putMeta("ds-unlisted-purge", ["v1"], next)).status).toBe(204)
			quiet.mockRestore()
			expect(await storedVersion("ds-unlisted-purge", "v2")).toBe(404)
			expect(await storedVersion("ds-unlisted-purge", "v1")).toBe(200)
			expect(errors.filter((line) => line.includes("ds-unlisted-purge"))).toEqual([])
		})

		it("a version dropped without a removal is judged by whether it was scoped, not kept for not knowing", async () => {
			// A client that skipped the version DELETEs: nothing was checked,
			// so the metadata write judges each dropped version itself, from
			// what the metadata said of it before the body was written.
			expect(await save("ds-unlisted-skip", ["v1", "v2", "v3"], undefined, ["v2"])).toBe(204)
			const { tag } = await read("ds-unlisted-skip")
			await putVisual("vs-unlisted-skip", { datasetId: "ds-unlisted-skip" })
			const errors: string[] = []
			const quiet = vi.spyOn(console, "error").mockImplementation((line: unknown) => {
				errors.push(String(line))
			})
			const put = await putBody("ds-unlisted-skip", ["v1"], tag)
			expect(put.status).toBe(204)
			expect((await putMeta("ds-unlisted-skip", ["v1"], put.headers.get("etag") ?? "")).status).toBe(204)
			quiet.mockRestore()
			// v2 was scoped, so the chart with no list never held it: gone.
			expect(await storedVersion("ds-unlisted-skip", "v2")).toBe(404)
			// v3 was not: the chart holds it, so its rows stay, and that is
			// what the log says.
			expect(await storedVersion("ds-unlisted-skip", "v3")).toBe(200)
			const said = errors.filter((line) => line.includes("ds-unlisted-skip"))
			expect(said).toHaveLength(1)
			expect(said[0]).toContain("v3")
			expect(said[0]).not.toContain("v2")
		})

		it("refuses a removal it cannot check as unchecked, not as in use", async () => {
			// A save cut off after its body: no metadata, so whether a version
			// is scoped is unknown, and a chart with no list is on the data set.
			const put = await putBody("ds-unchecked", ["v1", "v2"])
			const tag = put.headers.get("etag") ?? ""
			await putVisual("vs-unchecked", { datasetId: "ds-unchecked" })
			const refused = await deleteVersion("ds-unchecked", "v2", tag)
			expect(refused.status).toBe(424)
			expect(await refused.json()).toEqual({
				error: expect.stringMatching(/cannot tell/),
				versionIds: ["v2"],
			})
			// Once the metadata is stored (the reload's repair), it is judged.
			expect((await putMeta("ds-unchecked", ["v1", "v2"], tag, ["v2"])).status).toBe(204)
			expect((await deleteVersion("ds-unchecked", "v2", tag)).status).toBe(204)
			expect((await deleteVersion("ds-unchecked", "v1", tag)).status).toBe(423)
		})

		it("a chart in the Trash still holds its data; a template holds none", async () => {
			const tag = await stored("ds-held-trash")
			await putVisual("vs-held-trash", {
				datasetId: "ds-held-trash",
				dataVersionIds: ["own"],
				deletedAt: 1,
			})
			await putVisual("vs-held-template", {
				datasetId: "ds-held-trash",
				dataVersionIds: ["spare"],
				template: {},
			})
			expect((await deleteVersion("ds-held-trash", "own", tag)).status).toBe(423)
			expect((await deleteVersion("ds-held-trash", "spare", tag)).status).toBe(204)
		})

		it("keeps a version a published copy is pinned to", async () => {
			// Its own version id: a pin is matched on the version id alone (ids
			// are unique across data sets in a real library).
			expect(await save("ds-held-pin", ["v1", "pinned"])).toBe(204)
			const { tag } = await read("ds-held-pin")
			// Other tests in this file stamp this collection's content version; a
			// write must come from a build at least that new.
			const stamps = (await (await rawFetch(`${base}/api/content-versions`)).json()) as Record<
				string,
				number
			>
			const published = await rawFetch(`${base}/api/embed-instances/ei-held-pin`, {
				method: "PUT",
				headers: { ...json, "x-vis-content-version": String(stamps["embed-instances"] ?? 0) },
				body: JSON.stringify({
					id: "ei-held-pin",
					visualId: "vs-gone",
					versionId: "pinned",
					publishId: "3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5c",
					publishedUrls: { full: "x" },
				}),
			})
			expect(published.status).toBe(204)
			expect((await deleteVersion("ds-held-pin", "pinned", tag)).status).toBe(423)
			const whole = await deleteDataset("ds-held-pin", tag)
			expect(whole.status).toBe(423)
			// A whole data set's refusal names no version.
			expect(await whole.json()).toEqual({ error: expect.any(String) })
			expect((await rawFetch(`${base}/api/datasets/ds-held-pin`)).status).toBe(200)
		})

		it("does not delete a data set whose versions it cannot list while a pin may be on one", async () => {
			const stamps = (await (await rawFetch(`${base}/api/content-versions`)).json()) as Record<
				string,
				number
			>
			const publish = (instanceId: string, versionId: string) =>
				rawFetch(`${base}/api/embed-instances/${instanceId}`, {
					method: "PUT",
					headers: { ...json, "x-vis-content-version": String(stamps["embed-instances"] ?? 0) },
					body: JSON.stringify({
						id: instanceId,
						visualId: "vs-purged",
						versionId,
						publishId: "6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
						publishedUrls: { full: "x" },
					}),
				})
			// A save cut off after its body: no metadata, no rows of its own.
			const put = await putBody("ds-pin-nometa", ["v1", "pinned-nometa"])
			const tag = put.headers.get("etag") ?? ""
			expect(await listedVersions("ds-pin-nometa")).toBeNull()
			// A published copy whose chart was purged is pinned to one of them.
			expect((await publish("ei-pin-nometa", "pinned-nometa")).status).toBe(204)
			const refused = await deleteDataset("ds-pin-nometa", tag)
			expect(refused.status).toBe(424)
			expect(await refused.json()).toEqual({ error: expect.stringMatching(/Reload the page/) })
			expect((await rawFetch(`${base}/api/datasets/ds-pin-nometa`)).status).toBe(200)

			// Once the metadata is stored, the pin is seen for what it is.
			expect((await putMeta("ds-pin-nometa", ["v1", "pinned-nometa"], tag)).status).toBe(204)
			expect((await deleteDataset("ds-pin-nometa", tag)).status).toBe(423)
		})

		it("a pin another data set's metadata accounts for does not keep one with none", async () => {
			const stamps = (await (await rawFetch(`${base}/api/content-versions`)).json()) as Record<
				string,
				number
			>
			expect(await save("ds-pin-owner", ["v1", "pinned-owned"])).toBe(204)
			await rawFetch(`${base}/api/embed-instances/ei-pin-owned`, {
				method: "PUT",
				headers: { ...json, "x-vis-content-version": String(stamps["embed-instances"] ?? 0) },
				body: JSON.stringify({
					id: "ei-pin-owned",
					visualId: "vs-owner",
					versionId: "pinned-owned",
					publishId: "7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e",
					publishedUrls: { full: "x" },
				}),
			})
			const put = await putBody("ds-pin-free", ["v1"])
			expect(await listedVersions("ds-pin-free")).toBeNull()
			// Every pin stored is accounted for by another data set, except
			// ones this file's other tests left on versions this data set
			// could hold; clear those so only the owned pin is left.
			const pins = (await (await rawFetch(`${base}/api/embed-instances`)).json()) as Record<
				string,
				{ versionId?: string }
			>
			for (const id of Object.keys(pins)) {
				if (id !== "ei-pin-owned") await rawFetch(`${base}/api/embed-instances/${id}`, { method: "DELETE" })
			}
			expect((await deleteDataset("ds-pin-free", put.headers.get("etag") ?? "")).status).toBe(204)
		})

		it("metadata that drops a held version lands, and the version's rows stay", async () => {
			const tag = await stored("ds-held-meta")
			await putVisual("vs-held-meta", { datasetId: "ds-held-meta", dataVersionIds: ["own"] })
			expect((await putMeta("ds-held-meta", ["v1"], tag)).status).toBe(204)
			expect(await storedVersion("ds-held-meta", "own")).toBe(200)
			// The unheld one it also dropped is purged as before.
			expect(await storedVersion("ds-held-meta", "spare")).toBe(404)
		})

		it("after a restart between the delete and the body, the body naming the lost removal is refused", async () => {
			// Accepted deletes live in the server's memory. A restart between a
			// client's delete and its body loses them: the body that presents
			// one is refused, nothing written, and its client asks again. A
			// body that presents none (a client that skips the delete) is not
			// checked; the metadata purge's own check is what keeps the rows.
			const dbDir = mkdtempSync(join(tmpdir(), "vis-routes-restart-db-"))
			const deps = {
				config: {
					baseUrl: "https://charts.example.com",
					dbDir,
					dataDir: mkdtempSync(join(tmpdir(), "vis-routes-restart-data-")),
					port: 0,
					publishDir: mkdtempSync(join(tmpdir(), "vis-routes-restart-publish-")),
					publishBaseUrl: "https://embeds.example.com",
					authMode: "none" as const,
				},
				db: openDb(dbDir),
				distDir: mkdtempSync(join(tmpdir(), "vis-routes-restart-dist-")),
			}
			let current = createHandler(deps)
			const own = createServer((req, res) => void current(req, res))
			await new Promise<void>((resolve) => own.listen(0, resolve))
			const at = `http://127.0.0.1:${(own.address() as AddressInfo).port}`
			try {
				const id = "ds-restart"
				const send = (path: string, init: RequestInit) => rawFetch(`${at}${path}`, init)
				const body = (versionIds: string[]) => JSON.stringify({ id, versions: versionIds.map(version) })
				const meta = (versionIds: string[]) =>
					JSON.stringify({ id, versions: versionIds.map((v) => ({ id: v })) })
				const first = await send(`/api/datasets/${id}`, {
					method: "PUT",
					headers: { ...json, "x-vis-versions-managed": "1" },
					body: body(["v1", "spare"]),
				})
				const tag = first.headers.get("etag") ?? ""
				for (const v of ["v1", "spare"]) {
					await send(`/api/datasets/${id}/versions/${v}`, {
						method: "PUT",
						headers: { ...json, "if-match": tag },
						body: JSON.stringify(version(v)),
					})
				}
				await send(`/api/datasets/${id}/meta`, {
					method: "PUT",
					headers: { ...json, "if-match": tag },
					body: meta(["v1", "spare"]),
				})
				const saveId = newSave()
				const accepted = await send(`/api/datasets/${id}/versions/spare`, {
					method: "DELETE",
					headers: { "if-match": tag, "x-vis-save": saveId },
				})
				expect(accepted.status).toBe(204)
				await send(`/api/visuals/vs-restart`, {
					method: "PUT",
					headers: json,
					body: JSON.stringify({ id: "vs-restart", name: "x", datasetId: id, dataVersionIds: ["spare"] }),
				})

				current = createHandler(deps)
				const asking = await send(`/api/datasets/${id}`, {
					method: "PUT",
					headers: {
						...json,
						"x-vis-versions-managed": "1",
						"if-match": tag,
						"x-vis-save": saveId,
						"x-vis-removal-count": "1",
					},
					body: body(["v1"]),
				})
				expect(asking.status).toBe(412)
				const unchanged = await send(`/api/datasets/${id}`, { method: "GET" })
				expect(unchanged.headers.get("etag")).toBe(tag)

				const errors: string[] = []
				const quiet = vi.spyOn(console, "error").mockImplementation((line: unknown) => {
					errors.push(String(line))
				})
				const put = await send(`/api/datasets/${id}`, {
					method: "PUT",
					headers: { ...json, "x-vis-versions-managed": "1", "if-match": tag },
					body: body(["v1"]),
				})
				expect(put.status).toBe(204)
				const next = put.headers.get("etag") ?? ""
				expect(
					(
						await send(`/api/datasets/${id}/meta`, {
							method: "PUT",
							headers: { ...json, "if-match": next },
							body: meta(["v1"]),
						})
					).status
				).toBe(204)
				quiet.mockRestore()
				expect((await send(`/api/datasets/${id}/versions/spare`, { method: "GET" })).status).toBe(200)
				expect(errors.some((line) => line.includes("spare") && line.includes("rows were kept"))).toBe(
					true
				)
			} finally {
				own.close()
			}
		})

		it("a removal never presented lapses: no one's body is refused for it, and its own late body is", async () => {
			let clock = 1_000_000
			const dirs = ["db", "data", "publish", "dist"].map((n) => mkdtempSync(join(tmpdir(), `vis-lapse-${n}-`)))
			const handler = createHandler({
				config: {
					baseUrl: "https://charts.example.com",
					dbDir: dirs[0]!,
					dataDir: dirs[1]!,
					port: 0,
					publishDir: dirs[2]!,
					publishBaseUrl: "https://embeds.example.com",
					authMode: "none",
				},
				db: openDb(dirs[0]!),
				distDir: dirs[3]!,
				now: () => clock,
			})
			const own = createServer((req, res) => void handler(req, res))
			await new Promise<void>((resolve) => own.listen(0, resolve))
			const at = `http://127.0.0.1:${(own.address() as AddressInfo).port}`
			try {
				const id = "ds-lapse"
				const bodyOf = (versionIds: string[]) => JSON.stringify(body(id, versionIds))
				const first = await rawFetch(`${at}/api/datasets/${id}`, {
					method: "PUT",
					headers: { ...json, "x-vis-versions-managed": "1" },
					body: bodyOf(["v1", "spare"]),
				})
				const tag = first.headers.get("etag") ?? ""
				// A asks to remove `spare` and its body never comes.
				const saveId = newSave()
				const accepted = await rawFetch(`${at}/api/datasets/${id}/versions/spare`, {
					method: "DELETE",
					headers: { "if-match": tag, "x-vis-save": saveId },
				})
				expect(accepted.status).toBe(204)
				await rawFetch(`${at}/api/visuals/vs-lapse`, {
					method: "PUT",
					headers: json,
					body: JSON.stringify({ id: "vs-lapse", name: "x", datasetId: id, dataVersionIds: ["spare"] }),
				})
				// Hours later.
				clock += 3 * 60 * 60 * 1000
				// A's body, at last: its removal lapsed and cannot be checked.
				const late = await rawFetch(`${at}/api/datasets/${id}`, {
					method: "PUT",
					headers: {
						...json,
						"x-vis-versions-managed": "1",
						"if-match": tag,
						"x-vis-save": saveId,
						"x-vis-removal-count": "1",
					},
					body: bodyOf(["v1"]),
				})
				expect(late.status).toBe(412)
				// Someone else's save, which removes nothing, lands.
				const theirs = await rawFetch(`${at}/api/datasets/${id}`, {
					method: "PUT",
					headers: { ...json, "x-vis-versions-managed": "1", "if-match": tag },
					body: bodyOf(["v1", "spare", "vB"]),
				})
				expect(theirs.status).toBe(204)
			} finally {
				own.close()
				for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
			}
		})

		it("a data set's delete drops the removals asked of it", async () => {
			const tag = await stored("ds-drop-removals")
			const other = await stored("ds-drop-removals-2")
			const saveId = newSave()
			expect((await deleteVersion("ds-drop-removals", "spare", tag, saveId)).status).toBe(204)
			expect((await deleteDataset("ds-drop-removals", tag)).status).toBe(204)
			// Nothing of that save is held any more: the id names no save of
			// another data set (a save id the server still held for it would
			// be refused here).
			expect((await deleteVersion("ds-drop-removals-2", "spare", other, saveId)).status).toBe(204)
		})

		it("keeps a data set a chart is on, Trash included", async () => {
			const tag = await stored("ds-held-whole")
			await putVisual("vs-held-whole", { datasetId: "ds-held-whole", deletedAt: 1 })
			expect((await deleteDataset("ds-held-whole", tag)).status).toBe(423)
			expect((await rawFetch(`${base}/api/datasets/ds-held-whole`)).status).toBe(200)
			expect(await storedVersion("ds-held-whole", "v1")).toBe(200)

			await rawFetch(`${base}/api/visuals/vs-held-whole`, { method: "DELETE" })
			expect((await deleteDataset("ds-held-whole", tag)).status).toBe(204)
			expect((await rawFetch(`${base}/api/datasets/ds-held-whole`)).status).toBe(404)
			expect(await storedVersion("ds-held-whole", "v1")).toBe(404)
		})
	})
})
