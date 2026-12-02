import { afterEach, describe, expect, it, vi } from "vitest"

import { USAGE_EVENT, announceUsage } from "./usageEvents"

describe("announceUsage", () => {
	afterEach(() => vi.restoreAllMocks())

	it("dispatches one window event carrying the detail", () => {
		const seen: unknown[] = []
		const listener = (e: Event) => seen.push((e as CustomEvent).detail)
		window.addEventListener(USAGE_EVENT, listener)
		announceUsage({ name: "export", kind: "png" })
		window.removeEventListener(USAGE_EVENT, listener)
		expect(seen).toEqual([{ name: "export", kind: "png" }])
	})

	it("is silent with no listener, and never throws", () => {
		expect(() => announceUsage({ name: "publish" })).not.toThrow()
		vi.spyOn(window, "dispatchEvent").mockImplementation(() => {
			throw new Error("nope")
		})
		expect(() => announceUsage({ name: "visual-created" })).not.toThrow()
	})
})
