import type { ChannelConfigs, StackMode } from "./channelConfig"
import type { Encodings } from "./types"

/** Color-like channels in precedence order. The highest-precedence
 *  MAPPED channel owns the chart's stack/group/overlay layout (§15.9
 *  in APPLICATION.md). When that channel's config exposes a `stackMode`
 *  field, the resolver uses it; otherwise it falls through to the next
 *  mapped channel, finally to the default. */
export const STACK_PRECEDENCE = [
	"hue",
	"pattern",
	"brightness",
	"opacity",
	"saturation",
] as const

export type StackChannel = (typeof STACK_PRECEDENCE)[number]

/** Returns the highest-precedence mapped color channel, or `null` when
 *  none of the color-like channels is mapped. UI panels use this to
 *  decide whether to render the Stack/Group/Overlay toggle: a panel
 *  shows the toggle only when its own channel === primaryStackChannel. */
export const primaryStackChannel = (
	encodings: Encodings,
): StackChannel | null => {
	for (const ch of STACK_PRECEDENCE) {
		if (encodings[ch]?.field) return ch
	}
	return null
}

/** Resolve the chart's stack/group/overlay layout. Walks the precedence
 *  chain and returns the first MAPPED channel's `stackMode` (if its
 *  config exposes one). Falls back to "stack" — the unified default
 *  for bar and area charts. */
export const resolveStackMode = (
	channelConfigs: ChannelConfigs,
	encodings: Encodings,
): StackMode => {
	for (const ch of STACK_PRECEDENCE) {
		if (!encodings[ch]?.field) continue
		const cfg = channelConfigs[ch] as { stackMode?: StackMode } | undefined
		if (cfg && cfg.stackMode) return cfg.stackMode
	}
	return "stack"
}

/** Carry the stored `stackMode` onto a rebuilt channel config. Option panels
 *  often REPLACE a stack channel's config wholesale (palette change, per-value
 *  override writes, kind switches); without this an explicit Group/Overlay
 *  choice silently snaps back to Stack. The PREVIOUS config's stackMode always
 *  wins — the only intentional stackMode writer is `writeStackMode`, which
 *  patches in place and never goes through a wholesale replace. */
export const preserveStackMode = <T extends { stackMode?: StackMode }>(
	prev: { stackMode?: StackMode } | undefined,
	next: T,
): T =>
	prev?.stackMode !== undefined && prev.stackMode !== next.stackMode
		? { ...next, stackMode: prev.stackMode }
		: next

export type StackModeEntry = { channel: StackChannel; mode: StackMode }

/** The layout mode for every MAPPED stack channel, in precedence order.
 *  A mapped channel with no stored `stackMode` defaults to "stack" — so a
 *  newly-added inner channel (e.g. pattern on a color-grouped chart) stacks. */
export const resolveStackModes = (
	channelConfigs: ChannelConfigs,
	encodings: Encodings,
): StackModeEntry[] => {
	const out: StackModeEntry[] = []
	for (const ch of STACK_PRECEDENCE) {
		if (!encodings[ch]?.field) continue
		const cfg = channelConfigs[ch] as { stackMode?: StackMode } | undefined
		out.push({ channel: ch, mode: cfg?.stackMode ?? "stack" })
	}
	return out
}

/** True when every Stack-mode channel sits on a variable that a Group-mode
 *  channel also carries (Color → Stack and Pattern → Group, both on
 *  `category`). Grouping then splits the bars one per level, so the Stack
 *  channel has a single slice per bar and nothing visibly stacks. The legend
 *  reads this so it doesn't flip its entries to "stack order" on a chart
 *  whose bars sit side by side. False when no channel is in Stack mode. */
export const stackHiddenByGrouping = (
	channelConfigs: ChannelConfigs,
	encodings: Encodings,
): boolean => {
	const modes = resolveStackModes(channelConfigs, encodings)
	const groupFields = new Set(
		modes.filter((m) => m.mode === "group").map((m) => encodings[m.channel]?.field),
	)
	const stackers = modes.filter((m) => m.mode === "stack")
	return (
		stackers.length > 0 &&
		stackers.every((m) => groupFields.has(encodings[m.channel]?.field))
	)
}

/** Every mapped stack channel, in precedence order (one entry per mapped
 *  channel — no configs needed, unlike `resolveStackModes`). The UI uses this
 *  to decide whether to offer per-channel layout toggles and how to label them.
 *  Channels sharing a field are all included: each still gets its own toggle,
 *  since a user may want e.g. color→group and pattern→stack on the same var. */
export const mappedStackChannels = (encodings: Encodings): StackChannel[] =>
	STACK_PRECEDENCE.filter((ch) => !!encodings[ch]?.field)
