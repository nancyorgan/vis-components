// @vitest-environment node
import { createServer, request, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { HttpError, readBody } from "./http.js"

/** The cap every request below is read against. */
const CAP = 16

let server: Server
let base: string
/** How the server's last `readBody` ended: the bytes, or the error. */
let lastRead: Promise<Buffer | unknown>

beforeAll(async () => {
	server = createServer((req, res) => {
		const read = readBody(req, res, CAP)
		lastRead = read.catch((error: unknown) => error)
		read.then(
			(body) => {
				res.writeHead(200, { "content-type": "application/octet-stream" })
				res.end(body)
			},
			(error: unknown) => {
				res.writeHead(error instanceof HttpError ? error.status : 500)
				res.end(error instanceof Error ? error.message : "")
			}
		)
	})
	await new Promise<void>((resolve) => server.listen(0, resolve))
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => {
	server.close()
})

type Answer = { status: number; headers: Record<string, unknown>; body: Buffer }

/** One PUT, its body sent as the given chunks. A header set for
 *  `content-length` declares it; without one the body goes chunked. */
const put = (chunks: Buffer[], headers: Record<string, string> = {}): Promise<Answer> =>
	new Promise((resolve, reject) => {
		const req = request(
			`${base}/`,
			{
				method: "PUT",
				headers: "content-length" in headers ? headers : { ...headers, "transfer-encoding": "chunked" },
			},
			(res) => {
				const got: Buffer[] = []
				res.on("data", (chunk: Buffer) => got.push(chunk))
				res.on("end", () =>
					resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(got) })
				)
			}
		)
		req.on("error", reject)
		for (const chunk of chunks) req.write(chunk)
		req.end()
	})

describe("readBody", () => {
	it("returns a declared-length body byte for byte", async () => {
		const body = Buffer.from([0, 1, 2, 0xff, 0xfe, 10, 13, 65])
		const res = await put([body.subarray(0, 3), body.subarray(3)], {
			"content-length": String(body.length),
		})
		expect(res.status).toBe(200)
		expect(res.body.equals(body)).toBe(true)
	})

	it("returns a chunked body byte for byte, and an empty one as empty", async () => {
		const body = Buffer.from("abcdefghij")
		const res = await put([body.subarray(0, 4), body.subarray(4)])
		expect(res.body.equals(body)).toBe(true)
		const empty = await put([], { "content-length": "0" })
		expect(empty.status).toBe(200)
		expect(empty.body.length).toBe(0)
	})

	it("takes a body exactly at the cap", async () => {
		const body = Buffer.alloc(CAP, 7)
		expect((await put([body], { "content-length": String(CAP) })).status).toBe(200)
		expect((await put([body])).status).toBe(200)
	})

	it("413s a declared body over the cap before reading it, and closes the connection", async () => {
		const res = await put([Buffer.alloc(CAP + 1)], { "content-length": String(CAP + 1) })
		expect(res.status).toBe(413)
		expect(res.headers.connection).toBe("close")
		expect(res.body.toString()).toBe(
			`The request body is larger than this request accepts (${CAP} bytes at most).`
		)
	})

	it("413s a chunked body once it runs past the cap", async () => {
		const res = await put([Buffer.alloc(CAP), Buffer.alloc(1)]).catch(() => null)
		// The server destroys the socket on overflow; the client sees the 413
		// or a reset, depending on timing. The read itself always refuses.
		if (res) expect(res.status).toBe(413)
		const error = await lastRead
		expect(error).toBeInstanceOf(HttpError)
		expect((error as HttpError).status).toBe(413)
	})

	it("415s any compressed body, unread, naming the fix; identity is uncompressed", async () => {
		for (const coding of ["gzip", "deflate", "br", "GZIP", "x-gzip"]) {
			const res = await put([Buffer.from("{}")], {
				"content-length": "2",
				"content-encoding": coding,
			})
			expect(res.status).toBe(415)
			expect(res.headers["accept-encoding"]).toBe("identity")
			expect(res.body.toString()).toMatch(/no Content-Encoding header/)
		}
		const identity = await put([Buffer.from("{}")], {
			"content-length": "2",
			"content-encoding": "identity",
		})
		expect(identity.status).toBe(200)
	})

	it("refuses when the client hangs up mid-body", async () => {
		await new Promise<void>((resolve) => {
			const req = request(`${base}/`, {
				method: "PUT",
				headers: { "content-length": String(CAP) },
			})
			req.on("error", () => resolve())
			req.write(Buffer.alloc(4))
			setTimeout(() => req.destroy(), 20)
		})
		const error = await lastRead
		expect(error).toBeInstanceOf(Error)
	})
})
