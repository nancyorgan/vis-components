/** The header's Info tips toggle has three settings:
 *  - "paced" — the default: helper tips show one moment at a time, as
 *    their time comes (tips.ts explains the pacing).
 *  - "all" — every control in the current view that has a helper tip
 *    gets a "?" marker that opens it (TipBoard), and the paced tips wait.
 *  - "off" — no helper bubbles at all.
 *  Device-local and kept across sessions (`infoTipsModeAtom`). */
export type InfoTipsMode = "paced" | "all" | "off"

export const INFO_TIPS_MODES: readonly InfoTipsMode[] = ["paced", "all", "off"]

/** Click order: paced → all → off → paced → all → off → …  Each click
 *  goes to the next setting in `INFO_TIPS_MODES`, round and round. */
export const nextInfoTipsMode = (mode: InfoTipsMode): InfoTipsMode =>
	INFO_TIPS_MODES[(INFO_TIPS_MODES.indexOf(mode) + 1) % INFO_TIPS_MODES.length]

/** Marks the header toggle, so TipBoard can find the header. */
export const INFO_TIPS_TOGGLE_ATTR = "data-info-tips-toggle"
