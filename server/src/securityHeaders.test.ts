// @vitest-environment node
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { openDb } from "./db.js"
import { identifyFromForwardedHeaders } from "./identity.js"
import { createHandler, type HandlerDeps } from "./routes.js"
import {
	CONTENT_SECURITY_POLICY,
	CONTENT_SECURITY_POLICY_HEADER,
	ENFORCE_CONTENT_SECURITY_POLICY,
	SECURITY_HEADERS,
} from "./securityHeaders.js"

const servers: Server[] = []
let base: string
let signInBase: string

const listen = async (deps: Partial<HandlerDeps> = {}): Promise<string> => {
	const dbDir = mkdtempSync(join(tmpdir(), "vis-sec-db-"))
	const distDir = mkdtempSync(join(tmpdir(), "vis-sec-dist-"))
	// The real shell inlines the app as one module script; so does this one.
	writeFileSync(
		join(distDir, "index.html"),
		'<!doctype html><title>spa</title><script type="module">void 0</script>'
	)
	writeFileSync(join(distDir, "site.webmanifest"), "{}")
	mkdirSync(join(distDir, "icons"))
	writeFileSync(join(distDir, "icons", "icon.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
	const handler = createHandler({
		config: {
			baseUrl: "https://charts.example.com",
			dbDir,
			dataDir: mkdtempSync(join(tmpdir(), "vis-sec-data-")),
			port: 0,
			publishDir: mkdtempSync(join(tmpdir(), "vis-sec-publish-")),
			publishBaseUrl: "https://embeds.example.com",
			authMode: "none",
		},
		db: openDb(dbDir),
		distDir,
		...deps,
	})
	const server = createServer((req, res) => void handler(req, res))
	servers.push(server)
	await new Promise<void>((resolve) => server.listen(0, resolve))
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

beforeAll(async () => {
	base = await listen()
	signInBase = await listen({ identify: identifyFromForwardedHeaders, requireUser: true })
})

afterAll(() => {
	for (const server of servers) server.close()
})

/** The three headers, exactly, on `res`. (Which CSP header name is pinned
 *  once, below.) */
const expectSecurityHeaders = (res: Response): void => {
	expect(res.headers.get("x-content-type-options")).toBe("nosniff")
	expect(res.headers.get("referrer-policy")).toBe("same-origin")
	expect(res.headers.get(CONTENT_SECURITY_POLICY_HEADER)).toBe(CONTENT_SECURITY_POLICY)
}

describe("security headers on every response", () => {
	it("are on a static file", async () => {
		for (const path of ["/icons/icon.png", "/site.webmanifest"]) {
			const res = await fetch(`${base}${path}`)
			expect(res.status).toBe(200)
			expect(res.headers.get("content-type")).not.toContain("text/html")
			expectSecurityHeaders(res)
		}
	})

	it("are on the HTML shell, at / and at every route it answers for", async () => {
		for (const path of ["/", "/index.html", "/editor/v1", "/embed/v1?part=chart"]) {
			const res = await fetch(`${base}${path}`)
			expect(res.status).toBe(200)
			expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8")
			expectSecurityHeaders(res)
		}
	})

	it("are on JSON answers, including ones that set their own headers", async () => {
		const config = await fetch(`${base}/api/config`)
		expect(config.status).toBe(200)
		expect(config.headers.get("content-type")).toContain("application/json")
		expectSecurityHeaders(config)

		const put = await fetch(`${base}/api/visuals/v-sec`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ id: "v-sec", name: "Chart" }),
		})
		expect(put.status).toBe(204)
		expect(put.headers.get("etag")).toMatch(/^"[0-9a-f]{64}"$/)
		expectSecurityHeaders(put)

		const visual = await fetch(`${base}/api/visuals/v-sec`)
		expect(visual.status).toBe(200)
		expect(visual.headers.get("etag")).toBe(put.headers.get("etag"))
		expect(visual.headers.get("cache-control")).toBe("no-store")
		expectSecurityHeaders(visual)
	})

	it("are on error answers", async () => {
		const missing = await fetch(`${base}/api/no-such-collection`)
		expect(missing.status).toBe(404)
		expect(missing.headers.get("content-type")).toContain("application/json")
		expectSecurityHeaders(missing)

		const wrongMethod = await fetch(`${base}/editor/v1`, { method: "POST" })
		expect(wrongMethod.status).toBe(405)
		expectSecurityHeaders(wrongMethod)

		const badBody = await fetch(`${base}/api/visuals/v-bad`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: "not json",
		})
		expect(badBody.status).toBe(400)
		expectSecurityHeaders(badBody)

		const signedOut = await fetch(`${signInBase}/`)
		expect(signedOut.status).toBe(401)
		expectSecurityHeaders(signedOut)
	})

	it("are on /alive", async () => {
		const res = await fetch(`${signInBase}/alive`)
		expect(res.status).toBe(200)
		expectSecurityHeaders(res)
	})
})

describe("the content security policy", () => {
	// Deliberately pinned to report-only: flipping
	// ENFORCE_CONTENT_SECURITY_POLICY must update this test in the same
	// change, so an enforced policy never ships by accident.
	it("is sent report-only, never enforced", async () => {
		expect(ENFORCE_CONTENT_SECURITY_POLICY).toBe(false)
		expect(CONTENT_SECURITY_POLICY_HEADER).toBe("content-security-policy-report-only")
		const res = await fetch(`${base}/`)
		expect(res.headers.get("content-security-policy-report-only")).toBe(
			CONTENT_SECURITY_POLICY
		)
		expect(res.headers.has("content-security-policy")).toBe(false)
	})

	it("names each directive once and allows only the expected outside hosts", () => {
		const directives = CONTENT_SECURITY_POLICY.split("; ")
		const names = directives.map((d) => d.split(" ")[0])
		expect(new Set(names).size).toBe(names.length)
		expect(Object.fromEntries(directives.map((d) => [d.split(" ")[0], d]))).toMatchObject({
			"script-src": "script-src 'self'",
			"frame-ancestors": "frame-ancestors 'self'",
			"frame-src": "frame-src 'self'",
			"object-src": "object-src 'none'",
		})
		const hosts = new Set(CONTENT_SECURITY_POLICY.match(/https:\/\/[^\s;]+/g))
		expect([...hosts].sort()).toEqual([
			"https://fonts.googleapis.com",
			"https://fonts.gstatic.com",
		])
		expect(CONTENT_SECURITY_POLICY).not.toMatch(/'unsafe-eval'|[\r\n]/)
	})

	it("is the only policy header, with nosniff and the referrer policy beside it", () => {
		expect(Object.keys(SECURITY_HEADERS).sort()).toEqual(
			[CONTENT_SECURITY_POLICY_HEADER, "referrer-policy", "x-content-type-options"].sort()
		)
	})
})
