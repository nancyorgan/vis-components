// @vitest-environment node
import { EventEmitter } from "node:events"
import { existsSync, mkdtempSync, writeFileSync } from "node:fs"
import { createServer, request, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createBodyGate, type BodyGate } from "./bodyGate.js"
import { openDb } from "./db.js"
import { PAYLOAD_MARKER } from "./embedFiles.js"
import { DATASET_BODY_CAP_BYTES } from "./limits.js"
import { createHandler } from "./routes.js"

/** A stand-in response: all the gate reads of one is `closed` and its
 *  close event. */
class FakeResponse extends EventEmitter {
	closed = false
	close(): void {
		this.closed = true
		this.emit("close")
	}
}

/** Whether `promise` has settled by the time already-queued work has run. */
const settled = async (promise: Promise<unknown>): Promise<boolean> => {
	let done = false
	void promise.then(() => (done = true))
	await new Promise((resolve) => setImmediate(resolve))
	return done
}

describe("createBodyGate", () => {
	it("lets a body at or under the threshold straight through, uncounted", async () => {
		const gate = createBodyGate({ thresholdBytes: 10, budgetBytes: 20 })
		const big = new FakeResponse()
		expect(await gate.admit(20, big)).toBe(true)
		expect(await gate.admit(10, new FakeResponse())).toBe(true)
		expect(gate.inFlightBytes).toBe(20)
		big.close()
		expect(gate.inFlightBytes).toBe(0)
	})

	it("holds a body that doesn't fit until room frees, first come first served", async () => {
		const gate = createBodyGate({ thresholdBytes: 1, budgetBytes: 10 })
		const a = new FakeResponse()
		expect(await gate.admit(6, a)).toBe(true)
		const b = gate.admit(6, new FakeResponse())
		// 3 would fit beside A, but it does not jump the line behind B.
		const c = gate.admit(3, new FakeResponse())
		expect(await settled(b)).toBe(false)
		expect(await settled(c)).toBe(false)
		expect(gate.waiting).toBe(2)
		a.close()
		expect(await b).toBe(true)
		expect(await c).toBe(true)
		expect(gate.inFlightBytes).toBe(9)
		expect(gate.waiting).toBe(0)
	})

	it("lets a body larger than the whole budget in alone", async () => {
		const gate = createBodyGate({ thresholdBytes: 1, budgetBytes: 10 })
		const a = new FakeResponse()
		await gate.admit(5, a)
		const huge = gate.admit(50, new FakeResponse())
		expect(await settled(huge)).toBe(false)
		a.close()
		expect(await huge).toBe(true)
		expect(gate.inFlightBytes).toBe(50)
	})

	it("drops a waiter whose response closes, and lets the line behind it move", async () => {
		const gate = createBodyGate({ thresholdBytes: 1, budgetBytes: 10 })
		await gate.admit(6, new FakeResponse())
		const gone = new FakeResponse()
		const blocked = gate.admit(8, gone)
		const behind = gate.admit(4, new FakeResponse())
		expect(gate.waiting).toBe(2)
		gone.close()
		expect(await blocked).toBe(false)
		expect(await behind).toBe(true)
		expect(gate.waiting).toBe(0)
		expect(gate.inFlightBytes).toBe(10)
	})

	it("refuses a response that is already closed, and frees a slot once", async () => {
		const gate = createBodyGate({ thresholdBytes: 1, budgetBytes: 10 })
		const closed = new FakeResponse()
		closed.close()
		expect(await gate.admit(5, closed)).toBe(false)
		expect(gate.inFlightBytes).toBe(0)
		const a = new FakeResponse()
		await gate.admit(5, a)
		a.close()
		a.emit("close")
		expect(gate.inFlightBytes).toBe(0)
	})
})

describe("the gate on the data set and publish routes", () => {
	const THRESHOLD = 1024
	const LARGE = 3000
	let server: Server
	let base: string
	let dataDir: string
	let gate: BodyGate

	beforeAll(async () => {
		const dbDir = mkdtempSync(join(tmpdir(), "vis-gate-db-"))
		dataDir = mkdtempSync(join(tmpdir(), "vis-gate-data-"))
		const publishDir = mkdtempSync(join(tmpdir(), "vis-gate-publish-"))
		const distDir = mkdtempSync(join(tmpdir(), "vis-gate-dist-"))
		writeFileSync(
			join(distDir, "embed-runtime.html"),
			`<html><script type="application/json" id="embed-payload">${PAYLOAD_MARKER}</script></html>`
		)
		// Two large bodies (3000 + 3000) don't fit the budget together; one does.
		gate = createBodyGate({ thresholdBytes: THRESHOLD, budgetBytes: 4096 })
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
			bodyGate: gate,
		})
		server = createServer((req, res) => void handler(req, res))
		await new Promise<void>((resolve) => server.listen(0, resolve))
		base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
	})

	afterAll(() => {
		server.close()
	})

	/** A JSON body of exactly `bytes` bytes. */
	const bodyOf = (id: string, bytes: number): Buffer => {
		const head = `{"id":"${id}","pad":"`
		return Buffer.from(`${head}${"x".repeat(bytes - head.length - 2)}"}`)
	}

	/** A PUT the test feeds by hand: `send` writes more of the body, `end`
	 *  the rest, `abort` hangs up. Without `length` it goes chunked. */
	const openPut = (path: string, length?: number) => {
		const req = request(`${base}${path}`, {
			method: "PUT",
			headers:
				length === undefined
					? { "transfer-encoding": "chunked" }
					: { "content-length": String(length) },
		})
		const answer = new Promise<number>((resolve, reject) => {
			req.on("response", (res) => {
				res.resume()
				res.on("end", () => resolve(res.statusCode ?? 0))
			})
			req.on("error", reject)
		})
		// An aborted request's rejection is expected; keep it from going unhandled.
		answer.catch(() => {})
		return {
			answer,
			send: (chunk: Buffer) => req.write(chunk),
			end: (chunk?: Buffer) => req.end(chunk),
			abort: () => req.destroy(),
		}
	}

	const until = async (check: () => boolean): Promise<void> => {
		for (let i = 0; i < 400; i += 1) {
			if (check()) return
			await new Promise((resolve) => setTimeout(resolve, 5))
		}
		throw new Error("condition never held")
	}

	const stored = (id: string) => existsSync(join(dataDir, `${id}.json.gz`))

	it("serialises two large bodies: the second is read once the first is done", async () => {
		const bodyA = bodyOf("ds-a", LARGE)
		const a = openPut("/api/datasets/ds-a", LARGE)
		a.send(bodyA.subarray(0, 100))
		await until(() => gate.inFlightBytes === LARGE)

		const b = openPut("/api/datasets/ds-b", LARGE)
		b.end(bodyOf("ds-b", LARGE))
		await until(() => gate.waiting === 1)
		expect(await settled(b.answer)).toBe(false)
		expect(stored("ds-b")).toBe(false)

		a.end(bodyA.subarray(100))
		expect(await a.answer).toBe(204)
		expect(await b.answer).toBe(204)
		expect(stored("ds-b")).toBe(true)
		await until(() => gate.inFlightBytes === 0 && gate.waiting === 0)
	})

	it("frees the slot when the client holding it hangs up", async () => {
		const a = openPut("/api/datasets/ds-c", LARGE)
		a.send(bodyOf("ds-c", LARGE).subarray(0, 100))
		await until(() => gate.inFlightBytes === LARGE)
		const b = openPut("/api/datasets/versions-wait/versions/dv-1", LARGE)
		b.end(bodyOf("dv-1", LARGE))
		await until(() => gate.waiting === 1)

		a.abort()
		// The version PUT has no parent data set, so it is a 204 no-op; what
		// counts is that it got in.
		expect(await b.answer).toBe(204)
		expect(stored("ds-c")).toBe(false)
		await until(() => gate.inFlightBytes === 0 && gate.waiting === 0)
	})

	it("frees the slot when the request holding it is answered with an error", async () => {
		const id = "3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5b"
		const bad = Buffer.from("x".repeat(LARGE))
		const a = openPut(`/api/embeds/${id}`, LARGE)
		a.send(bad.subarray(0, 100))
		await until(() => gate.inFlightBytes === LARGE)
		const b = openPut("/api/datasets/ds-d", LARGE)
		b.end(bodyOf("ds-d", LARGE))
		await until(() => gate.waiting === 1)

		a.end(bad.subarray(100))
		expect(await a.answer).toBe(400)
		expect(await b.answer).toBe(204)
		await until(() => gate.inFlightBytes === 0 && gate.waiting === 0)
	})

	it("drops a waiting request whose client hangs up, without leaking its slot", async () => {
		const bodyA = bodyOf("ds-e", LARGE)
		const a = openPut("/api/datasets/ds-e", LARGE)
		a.send(bodyA.subarray(0, 100))
		await until(() => gate.inFlightBytes === LARGE)
		const gone = openPut("/api/datasets/ds-gone", LARGE)
		gone.send(bodyOf("ds-gone", LARGE).subarray(0, 100))
		await until(() => gate.waiting === 1)

		gone.abort()
		await until(() => gate.waiting === 0)
		expect(gate.inFlightBytes).toBe(LARGE)

		a.end(bodyA.subarray(100))
		expect(await a.answer).toBe(204)
		await until(() => gate.inFlightBytes === 0)
		expect(stored("ds-gone")).toBe(false)
	})

	it("counts a body with no Content-Length as its route's cap", async () => {
		const bodyA = bodyOf("ds-f", LARGE)
		const a = openPut("/api/datasets/ds-f", LARGE)
		a.send(bodyA.subarray(0, 100))
		await until(() => gate.inFlightBytes === LARGE)
		const chunked = openPut("/api/datasets/ds-chunked")
		chunked.end(bodyOf("ds-chunked", 200))
		// Small on the wire, but it can't say so up front: it waits.
		await until(() => gate.waiting === 1)

		a.end(bodyA.subarray(100))
		expect(await a.answer).toBe(204)
		// Larger than the whole budget, it gets in alone.
		await until(() => gate.inFlightBytes === DATASET_BODY_CAP_BYTES || stored("ds-chunked"))
		expect(await chunked.answer).toBe(204)
		await until(() => gate.inFlightBytes === 0 && gate.waiting === 0)
	})

	it("never holds up small bodies: small data sets and JSON saves pass a full gate", async () => {
		const bodyA = bodyOf("ds-g", LARGE)
		const a = openPut("/api/datasets/ds-g", LARGE)
		a.send(bodyA.subarray(0, 100))
		await until(() => gate.inFlightBytes === LARGE)
		const b = openPut("/api/datasets/ds-h", LARGE)
		b.end(bodyOf("ds-h", LARGE))
		await until(() => gate.waiting === 1)

		const small = await fetch(`${base}/api/datasets/ds-small`, {
			method: "PUT",
			body: bodyOf("ds-small", THRESHOLD),
		})
		expect(small.status).toBe(204)
		const visual = await fetch(`${base}/api/visuals/v-gate`, {
			method: "PUT",
			body: JSON.stringify({ id: "v-gate", name: "Chart", pad: "x".repeat(LARGE) }),
		})
		expect(visual.status).toBe(204)
		expect(gate.inFlightBytes).toBe(LARGE)
		expect(gate.waiting).toBe(1)

		a.end(bodyA.subarray(100))
		expect(await a.answer).toBe(204)
		expect(await b.answer).toBe(204)
		await until(() => gate.inFlightBytes === 0 && gate.waiting === 0)
	})
})
