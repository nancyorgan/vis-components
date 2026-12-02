import { describe, expect, it } from "vitest"
import type { ChannelConfigs, OpacityConfig } from "./channelConfig"
import type { Encodings } from "./types"
import {
	mappedStackChannels,
	preserveStackMode,
	resolveStackModes,
	stackHiddenByGrouping,
} from "./stackMode"

const enc = (m: Partial<Record<string, string>>): Encodings =>
	Object.fromEntries(
		Object.entries(m).map(([k, field]) => [k, { field }])
	) as Encodings

describe("resolveStackModes", () => {
	it("returns mapped channels in precedence order with their modes", () => {
		const encodings = enc({ hue: "region", pattern: "year" })
		const configs = {
			hue: { stackMode: "group" },
			pattern: { stackMode: "stack" },
		} as unknown as ChannelConfigs
		expect(resolveStackModes(configs, encodings)).toEqual([
			{ channel: "hue", mode: "group" },
			{ channel: "pattern", mode: "stack" },
		])
	})

	it("defaults an unset channel's mode to stack", () => {
		const encodings = enc({ hue: "region", pattern: "year" })
		const configs = { hue: { stackMode: "group" } } as unknown as ChannelConfigs
		expect(resolveStackModes(configs, encodings)).toEqual([
			{ channel: "hue", mode: "group" },
			{ channel: "pattern", mode: "stack" },
		])
	})

	it("omits unmapped channels", () => {
		const encodings = enc({ hue: "region" })
		const configs = { hue: { stackMode: "overlay" } } as unknown as ChannelConfigs
		expect(resolveStackModes(configs, encodings)).toEqual([
			{ channel: "hue", mode: "overlay" },
		])
	})
})

describe("mappedStackChannels", () => {
	it("returns every mapped stack channel in precedence order", () => {
		const encodings = enc({ pattern: "year", hue: "region" })
		expect(mappedStackChannels(encodings)).toEqual(["hue", "pattern"])
	})

	it("includes BOTH channels even when they share the same field", () => {
		const encodings = enc({ hue: "region", pattern: "region" })
		expect(mappedStackChannels(encodings)).toEqual(["hue", "pattern"])
	})

	it("returns a single channel when only one is mapped", () => {
		expect(mappedStackChannels(enc({ hue: "region" }))).toEqual(["hue"])
	})

	it("returns empty when none mapped", () => {
		expect(mappedStackChannels(enc({}))).toEqual([])
	})
})

describe("preserveStackMode", () => {
	it("carries the stored stackMode onto a rebuilt config that dropped it", () => {
		// The repro: per-category opacity edit rebuilds the config without
		// stackMode — the user's Group choice must survive.
		const prev: OpacityConfig = {
			kind: "categorical",
			overrides: {},
			stackMode: "group",
		}
		const next: OpacityConfig = { kind: "categorical", overrides: { A: 0.5 } }
		expect(preserveStackMode(prev, next)).toEqual({
			kind: "categorical",
			overrides: { A: 0.5 },
			stackMode: "group",
		})
	})

	it("the stored stackMode wins over a stale one on the replacement (stash restore)", () => {
		const prev: OpacityConfig = {
			kind: "categorical",
			overrides: {},
			stackMode: "group",
		}
		const next: OpacityConfig = {
			kind: "quantitative",
			min: 0,
			max: 1,
			stackMode: "stack",
		}
		expect(preserveStackMode(prev, next).stackMode).toBe("group")
	})

	it("survives a kind switch (categorical stackMode onto a quantitative rebuild)", () => {
		const prev: OpacityConfig = {
			kind: "categorical",
			overrides: {},
			stackMode: "overlay",
		}
		const next: OpacityConfig = { kind: "quantitative", min: 0.2, max: 1 }
		expect(preserveStackMode(prev, next)).toEqual({
			kind: "quantitative",
			min: 0.2,
			max: 1,
			stackMode: "overlay",
		})
	})

	it("returns next unchanged when no prior stackMode exists", () => {
		const prev: OpacityConfig = { kind: "categorical", overrides: {} }
		const next: OpacityConfig = { kind: "categorical", overrides: {} }
		expect(preserveStackMode(undefined, next)).toBe(next)
		expect(preserveStackMode(prev, next)).toBe(next)
	})
})

describe("stackHiddenByGrouping", () => {
	const cfg = (m: Record<string, string>) =>
		Object.fromEntries(
			Object.entries(m).map(([k, stackMode]) => [k, { stackMode }])
		) as unknown as ChannelConfigs

	it("is true when the Stack channel shares its variable with a Group channel", () => {
		// Color → Stack and Pattern → Group on one variable: bars sit side by
		// side, one color each, so the legend must not flip to stack order.
		expect(
			stackHiddenByGrouping(
				cfg({ hue: "stack", pattern: "group" }),
				enc({ hue: "category", pattern: "category" })
			)
		).toBe(true)
	})

	it("is false when a Stack channel is on a variable no Group channel carries", () => {
		expect(
			stackHiddenByGrouping(
				cfg({ hue: "stack", pattern: "group" }),
				enc({ hue: "region", pattern: "year" })
			)
		).toBe(false)
		expect(
			stackHiddenByGrouping(cfg({ hue: "stack" }), enc({ hue: "region" }))
		).toBe(false)
	})

	it("is false when the shared variable's other channel overlays rather than groups", () => {
		expect(
			stackHiddenByGrouping(
				cfg({ hue: "stack", pattern: "overlay" }),
				enc({ hue: "category", pattern: "category" })
			)
		).toBe(false)
	})

	it("is false when no channel is in Stack mode", () => {
		expect(stackHiddenByGrouping(cfg({ hue: "group" }), enc({ hue: "region" }))).toBe(false)
		expect(stackHiddenByGrouping({} as ChannelConfigs, enc({}))).toBe(false)
	})
})
