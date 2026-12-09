import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer, request as httpRequest, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { gunzipSync } from "node:zlib"
import { vi } from "vitest"

import { stringifyJsonDangerous } from "../lib/json"
import { readDatasetFile } from "../../server/src/datasetFiles.js"
import { getDatasetMeta, listDatasetVersionIds, openDb } from "../../server/src/db.js"
import { createHandler } from "../../server/src/routes.js"
import type { Dataset } from "../contexts/chartBuilder/lib/types"

/** One request to the real server over a local socket, answered as the
 *  `Response` the app's `fetch` calls expect. No `accept-encoding`, so the
 *  server sends stored bodies uncompressed. */
const send = (base: string, path: string, init?: RequestInit): Promise<Response> =>
	new Promise((resolve, reject) => {
		const body = init?.body
		if (body !== undefined && body !== null && typeof body !== "string") {
			reject(new Error("realDatasetServer: only string bodies are supported"))
			return
		}
		const req = httpRequest(
			`${base}${path}`,
			{
				method: init?.method ?? "GET",
				headers: (init?.headers ?? {}) as Record<string, string>,
			},
			(res) => {
				const chunks: Buffer[] = []
				res.on("data", (chunk: Buffer) => chunks.push(chunk))
				res.on("end", () => {
					const status = res.statusCode ?? 0
					const headers = new Headers()
					for (const [name, value] of Object.entries(res.headers)) {
						if (typeof value === "string") headers.set(name, value)
					}
					const text = Buffer.concat(chunks).toString("utf-8")
					resolve({
						ok: status >= 200 && status < 300,
						status,
						headers,
						text: async () => text,
						json: async () => JSON.parse(text) as unknown,
					} as unknown as Response)
				})
			}
		)
		req.on("error", reject)
		req.end(body ?? undefined)
	})

/** The REAL self-host server (`server/src/routes.ts`, its SQLite index and
 *  its files, in temp dirs) behind the global `fetch`, for tests where the
 *  editor's store and HTTP adapter write data sets the way a browser does —
 *  so the server's own checks are what answer, not a stand-in's idea of
 *  them. Call `close()` afterwards (it also restores `fetch`). */
export const startRealDatasetServer = async () => {
	const dirs = ["db", "data", "publish", "dist"].map((name) =>
		mkdtempSync(join(tmpdir(), `vis-real-${name}-`))
	)
	const [dbDir, dataDir, publishDir, distDir] = dirs as [string, string, string, string]
	writeFileSync(join(distDir, "index.html"), "<title>spa</title>")
	const db = openDb(dbDir)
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
		db,
		distDir,
	})
	const server: Server = createServer((req, res) => void handler(req, res))
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

	/** Every request, as "<METHOD> <path>", and how the server answered. */
	const requests: string[] = []
	const statuses: Array<{ request: string; status: number }> = []
	/** Requests sent and not answered yet (`before` hooks included). */
	let inFlight = 0
	const hooks: {
		/** Runs before a request reaches the server; may itself write (a
		 *  second client's save landing first, or the same request sent
		 *  ahead of it, as a retrying proxy would, through `sendDirect`). */
		before?: (method: string, path: string, init?: RequestInit) => Promise<void> | void
		/** Runs once the server has answered, before the caller sees the
		 *  answer. Throwing here loses the answer: the server acted, and
		 *  the caller only learns that nothing came back. */
		after?: (method: string, path: string, response: Response) => Promise<void> | void
	} = {}

	vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
		const method = init?.method ?? "GET"
		requests.push(`${method} ${path}`)
		inFlight++
		try {
			await hooks.before?.(method, path, init)
			const response = await send(base, path, init)
			statuses.push({ request: `${method} ${path}`, status: response.status })
			await hooks.after?.(method, path, response)
			return response
		} finally {
			inFlight--
		}
	})

	return {
		requests,
		statuses,
		hooks,
		/** How many requests are on their way: 0 once every client is idle. */
		inFlight: (): number => inFlight,
		/** The stored whole body, read from the server's own file. */
		body: async (id: string): Promise<Dataset | null> => {
			const gzipped = await readDatasetFile(dataDir, id)
			return gzipped === null
				? null
				: (JSON.parse(gunzipSync(gzipped).toString("utf-8")) as Dataset)
		},
		/** The version ids the stored metadata lists; null when it has none. */
		listedVersionIds: (id: string): string[] | null => {
			const meta = getDatasetMeta(db, id)
			return meta === null
				? null
				: (JSON.parse(meta) as { versions: { id: string }[] }).versions.map((v) => v.id)
		},
		/** The version ids with stored rows of their own, sorted. */
		storedVersionIds: (id: string): string[] => listDatasetVersionIds(db, id).sort(),
		/** One request straight to the server: no hooks, not logged. */
		sendDirect: (path: string, init?: RequestInit): Promise<Response> => send(base, path, init),
		/** Store a visual as another person's save would. */
		putVisual: (visual: { id: string } & Record<string, unknown>): Promise<Response> =>
			send(base, `/api/visuals/${visual.id}`, {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: stringifyJsonDangerous(visual as never),
			}),
		close: async (): Promise<void> => {
			vi.unstubAllGlobals()
			await new Promise<void>((resolve) => server.close(() => resolve()))
			db.close()
			for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
		},
	}
}

export type RealDatasetServer = Awaited<ReturnType<typeof startRealDatasetServer>>
