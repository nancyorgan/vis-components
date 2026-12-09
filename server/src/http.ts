/** Minimal HTTP plumbing over node:http — just enough request/response
 *  helpers that routes.ts stays readable. No framework by design: the API is
 *  a dozen routes, and this is the security-relevant part of the repo. */

import type { IncomingMessage, ServerResponse } from "node:http"

import type { BodyGate } from "./bodyGate.js"

export class HttpError extends Error {
	readonly status: number
	/** Fields sent beside `error` in the JSON answer, for a client that
	 *  acts on more than the status (which version a 423 refused, say). */
	readonly detail: Readonly<Record<string, unknown>> | undefined
	constructor(status: number, message: string, detail?: Readonly<Record<string, unknown>>) {
		super(message)
		this.status = status
		this.detail = detail
	}
}

/** Buffer a request body of at most `maxBytes`.
 *
 *  Refused before a byte is read: a compressed body (any Content-Encoding
 *  but identity) with 415 — no client sends one, and inflating one is
 *  unbounded memory from a small upload — and a body whose declared
 *  Content-Length is over `maxBytes` with 413. Both answers close the
 *  connection after they are sent rather than drain the unread body.
 *
 *  With a `gate`, a large body waits for room before it is read (see
 *  bodyGate.ts); its slot is held until `res` closes. A body with no
 *  Content-Length counts as `maxBytes` there.
 *
 *  A body that runs past `maxBytes` mid-stream (only possible without a
 *  Content-Length) is a 413 too, and the connection is destroyed so the
 *  client can't keep streaming into the void. */
export const readBody = async (
	req: IncomingMessage,
	res: ServerResponse,
	maxBytes: number,
	gate?: BodyGate
): Promise<Buffer> => {
	const encoding = String(req.headers["content-encoding"] ?? "").trim().toLowerCase()
	if (encoding !== "" && encoding !== "identity") {
		res.setHeader("accept-encoding", "identity")
		res.setHeader("connection", "close")
		throw new HttpError(
			415,
			"Compressed request bodies are not accepted. Send the body uncompressed, with no Content-Encoding header."
		)
	}
	const declared = declaredLength(req)
	if (declared !== null && declared > maxBytes) {
		res.setHeader("connection", "close")
		throw new HttpError(413, bodyTooLarge(maxBytes))
	}
	if (gate && !(await gate.admit(declared ?? maxBytes, res))) {
		throw new HttpError(400, "The request closed before its body was read")
	}
	return collectBody(req, maxBytes, declared)
}

const bodyTooLarge = (maxBytes: number): string =>
	`The request body is larger than this request accepts (${maxBytes} bytes at most).`

/** The request's Content-Length, or null when it sends none (chunked).
 *  node:http has already refused a malformed one. */
const declaredLength = (req: IncomingMessage): number | null => {
	const raw = req.headers["content-length"]
	if (raw === undefined) return null
	const bytes = Number(raw)
	return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null
}

/** Read the body off the wire. With a declared length each chunk is copied
 *  into one buffer of that size as it arrives, so the body is held once,
 *  not as a chunk list AND its concatenation. `declared` is at most
 *  `maxBytes` here, and node:http never delivers more than it. */
const collectBody = (
	req: IncomingMessage,
	maxBytes: number,
	declared: number | null
): Promise<Buffer> =>
	new Promise((resolve, reject) => {
		if (req.destroyed) {
			// Gone already (say, while it waited at the gate): no event is coming.
			reject(new HttpError(400, "The request closed before its body arrived"))
			return
		}
		const whole = declared === null ? null : Buffer.allocUnsafe(declared)
		const chunks: Buffer[] = []
		const limit = declared ?? maxBytes
		let total = 0
		let settled = false
		req.on("data", (chunk: Buffer) => {
			if (settled) return
			if (total + chunk.length > limit) {
				settled = true
				req.destroy()
				reject(new HttpError(413, bodyTooLarge(maxBytes)))
				return
			}
			if (whole) chunk.copy(whole, total)
			else chunks.push(chunk)
			total += chunk.length
		})
		req.on("end", () => {
			if (settled) return
			settled = true
			// `whole` is full here; the subarray only guards an unwritten tail.
			resolve(whole ? whole.subarray(0, total) : Buffer.concat(chunks, total))
		})
		req.on("error", (error) => {
			if (settled) return
			settled = true
			reject(error)
		})
		req.on("close", () => {
			if (settled) return
			settled = true
			reject(new HttpError(400, "The request closed before its body arrived"))
		})
	})

export const sendJson = (
	res: ServerResponse,
	status: number,
	body: string
): void => {
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store",
	})
	res.end(body)
}

export const sendEmpty = (res: ServerResponse, status: number): void => {
	res.writeHead(status)
	res.end()
}

/** `{ error: message, ...detail }`. `error` is always the message: a detail
 *  never replaces it. */
export const sendError = (
	res: ServerResponse,
	status: number,
	message: string,
	detail?: Readonly<Record<string, unknown>>
): void => {
	sendJson(res, status, JSON.stringify({ ...detail, error: message }))
}
