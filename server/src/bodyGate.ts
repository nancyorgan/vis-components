/** Admission for large request bodies: how many bytes of them the server
 *  holds at once. A body is buffered whole and then copied (decoded,
 *  parsed, re-serialized, gzipped), so a few big uploads arriving together
 *  can take the process past its memory where any one of them alone is
 *  fine. The gate counts each large body's declared size (its route's cap
 *  when it declares none) against a budget; one that doesn't fit waits its
 *  turn, first come first served, without its body being read. A slot is
 *  held until the response closes, not only until the body is read,
 *  because the copies a route makes come after the read. Response close
 *  covers every ending: success, an error answer, an oversize rejection
 *  (the socket is destroyed) and a client that went away. A waiter whose
 *  response closes is dropped from the queue.
 *
 *  Small bodies never wait: a size at or under the threshold passes
 *  straight through without being counted. A body larger than the whole
 *  budget is let in when nothing else large is in flight, so no single
 *  request can wait forever. */

export type BodyGateLimits = {
	/** Bodies of this many bytes or fewer pass without being counted. */
	thresholdBytes: number
	/** The most bytes of large bodies in flight at once. */
	budgetBytes: number
}

/** What the gate needs of a response: whether it has closed, and to hear
 *  when it does. `ServerResponse` is one. */
export type ClosingResponse = {
	readonly closed: boolean
	once(event: "close", listener: () => void): unknown
	off(event: "close", listener: () => void): unknown
}

export type BodyGate = {
	/** Wait until a body of `bytes` may be read for `res`. Resolves true once
	 *  it may (at once for a small body), false when `res` closed first. */
	admit: (bytes: number, res: ClosingResponse) => Promise<boolean>
	/** Declared bytes of the large bodies in flight now. */
	readonly inFlightBytes: number
	/** Large bodies waiting for room now. */
	readonly waiting: number
}

type Waiter = { bytes: number; admit: () => void }

export const createBodyGate = ({
	thresholdBytes,
	budgetBytes,
}: BodyGateLimits): BodyGate => {
	let inFlightBytes = 0
	let inFlight = 0
	const queue: Waiter[] = []

	const fits = (bytes: number): boolean =>
		inFlight === 0 || inFlightBytes + bytes <= budgetBytes

	const admitWaiting = (): void => {
		while (queue.length > 0 && fits(queue[0].bytes)) {
			queue.shift()?.admit()
		}
	}

	const hold = (bytes: number, res: ClosingResponse): void => {
		inFlightBytes += bytes
		inFlight += 1
		res.once("close", () => {
			inFlightBytes -= bytes
			inFlight -= 1
			admitWaiting()
		})
	}

	const admit = (bytes: number, res: ClosingResponse): Promise<boolean> => {
		if (bytes <= thresholdBytes) return Promise.resolve(true)
		if (res.closed) return Promise.resolve(false)
		if (queue.length === 0 && fits(bytes)) {
			hold(bytes, res)
			return Promise.resolve(true)
		}
		return new Promise((resolve) => {
			const waiter: Waiter = {
				bytes,
				admit: () => {
					res.off("close", drop)
					hold(bytes, res)
					resolve(true)
				},
			}
			const drop = (): void => {
				const at = queue.indexOf(waiter)
				if (at !== -1) queue.splice(at, 1)
				resolve(false)
				// The one dropped may have been what held the line up.
				admitWaiting()
			}
			res.once("close", drop)
			queue.push(waiter)
		})
	}

	return {
		admit,
		get inFlightBytes() {
			return inFlightBytes
		},
		get waiting() {
			return queue.length
		},
	}
}
