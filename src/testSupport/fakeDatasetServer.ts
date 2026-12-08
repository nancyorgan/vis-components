import { vi } from "vitest"

import { stringifyJsonDangerous } from "../lib/json"
import { CONTENT_MIGRATIONS } from "../contexts/chartBuilder/lib/storage/migrations"
import type { Dataset } from "../contexts/chartBuilder/lib/types"

type Stored = {
	/** The whole body, as PUT. */
	text: string
	/** Bumped by every body write; the body's entity tag is `"<tag>"`. */
	tag: number
	meta: string | null
	/** Version ids with a stored body of their own. */
	versionIds: Set<string>
}

const response = (status: number, text = "", etag?: string): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		headers: new Headers(etag === undefined ? {} : { etag }),
		text: async () => text,
		json: async () => JSON.parse(text) as unknown,
	}) as unknown as Response

/** The self-host server's data set routes, in memory, behind a stubbed
 *  `fetch`: body, per-version bodies and metadata, with the conditional
 *  saves (`If-Match` → 412) and the metadata's purge of unlisted versions.
 *  For tests where more than one client writes one data set. Remember
 *  `vi.unstubAllGlobals()` afterwards. */
export const installFakeDatasetServer = () => {
	const stored = new Map<string, Stored>()
	/** Every request, as "<METHOD> <path>". */
	const requests: string[] = []
	const hooks: {
		/** Runs before a request is answered; may itself write (a second
		 *  client's save landing first). */
		before?: (method: string, path: string) => Promise<void> | void
	} = {}

	const allows = (init: RequestInit | undefined, entry: Stored | undefined): boolean => {
		const ifMatch = (init?.headers as Record<string, string> | undefined)?.["if-match"]
		if (ifMatch === undefined) return true
		return entry !== undefined && ifMatch === `"${entry.tag}"`
	}

	const answer = (path: string, init?: RequestInit): Response => {
		const method = init?.method ?? "GET"
		if (path === "/api/content-versions") {
			return response(
				200,
				stringifyJsonDangerous(
					Object.fromEntries(
						Object.entries(CONTENT_MIGRATIONS).map(([c, spec]) => [c, spec.currentVersion])
					)
				)
			)
		}
		if (method === "PUT" && path.startsWith("/api/content-versions/")) return response(204)
		if (path === "/api/datasets?view=index") {
			return response(
				200,
				`{${[...stored]
					.map(([id, entry]) => `${stringifyJsonDangerous(id)}:${entry.meta ?? "null"}`)
					.join(",")}}`
			)
		}
		const match = /^\/api\/datasets\/([^/?]+)(?:\/(meta|versions)(?:\/([^/?]+))?)?$/.exec(path)
		if (!match) return response(404)
		const [, id = "", sub, versionId] = match
		const entry = stored.get(id)
		if (sub === undefined) {
			if (method === "GET") {
				if (!entry) return response(404)
				const etag = `"${entry.tag}"`
				const asked = (init?.headers as Record<string, string> | undefined)?.["if-none-match"]
				return asked === etag ? response(304, "", etag) : response(200, entry.text, etag)
			}
			if (method === "PUT") {
				if (!allows(init, entry)) return response(412)
				const next: Stored = {
					text: String(init?.body),
					tag: (entry?.tag ?? 0) + 1,
					meta: null,
					versionIds: entry?.versionIds ?? new Set(),
				}
				stored.set(id, next)
				return response(204, "", `"${next.tag}"`)
			}
			if (method === "DELETE") {
				stored.delete(id)
				return response(204)
			}
		}
		if (sub === "meta" && method === "PUT") {
			if (!allows(init, entry)) return response(412)
			if (!entry) return response(204)
			entry.meta = String(init?.body)
			const listed = new Set(
				(JSON.parse(entry.meta) as { versions: { id: string }[] }).versions.map((v) => v.id)
			)
			for (const v of entry.versionIds) if (!listed.has(v)) entry.versionIds.delete(v)
			return response(204)
		}
		if (sub === "versions" && versionId) {
			if (method === "PUT") {
				entry?.versionIds.add(versionId)
				return response(204)
			}
			if (method === "DELETE") {
				entry?.versionIds.delete(versionId)
				return response(204)
			}
			if (method === "GET") {
				if (!entry?.versionIds.has(versionId)) return response(404)
				const version = (JSON.parse(entry.text) as Dataset).versions.find(
					(v) => v.id === versionId
				)
				return response(200, stringifyJsonDangerous({ id: versionId, rows: version?.rows ?? [] }))
			}
		}
		return response(404)
	}

	vi.stubGlobal(
		"fetch",
		vi.fn(async (path: string, init?: RequestInit) => {
			const method = init?.method ?? "GET"
			requests.push(`${method} ${path}`)
			await hooks.before?.(method, path)
			return answer(path, init)
		})
	)

	return {
		requests,
		hooks,
		/** The stored body of a data set, parsed. */
		body: (id: string): Dataset | null => {
			const entry = stored.get(id)
			return entry ? (JSON.parse(entry.text) as Dataset) : null
		},
		/** The version ids the stored metadata lists, null when there is none. */
		listedVersionIds: (id: string): string[] | null => {
			const meta = stored.get(id)?.meta
			return meta
				? (JSON.parse(meta) as { versions: { id: string }[] }).versions.map((v) => v.id)
				: null
		},
		/** The version ids with a stored body of their own, sorted. */
		storedVersionIds: (id: string): string[] => [...(stored.get(id)?.versionIds ?? [])].sort(),
	}
}
