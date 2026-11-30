/**
 * Hand-placed "?" markers for the Info tips board.
 *
 * `markerOffsets.json` holds the placements that ship: per tip anchor, how
 * far (px) its marker sits from the default spot on the control's
 * top-right corner (or, with `"from": "left"`, its top-left corner: a drag
 * records whichever side the marker ends up nearer). The control's box is
 * its visible content (tipDom `targetRect`). An anchor that isn't listed
 * gets the default.
 *
 * To change them, run the dev server (`pnpm dev`) and open any page with
 * `?tips=arrange` (DEV ONLY: a deployed build ignores it): the markers become
 * draggable (TipBoard) and a small bar offers "Copy positions", which
 * copies the whole file's new contents to paste over `markerOffsets.json`.
 * Drags are kept as a draft in this browser until then.
 */
import { stringifyJsonDangerous } from "../lib/json"
import saved from "./markerOffsets.json"

/** `from: "left"` measures from the control's top-left corner instead. */
export type MarkerOffset = { dx: number; dy: number; from?: "left" }
export type MarkerOffsets = Readonly<Record<string, MarkerOffset>>

const ARRANGE_KEY = "vis-components:tipsArrange"
// "2": placements are measured from the control's visible box
// (`targetRect`); a draft dragged before that would land elsewhere.
const DRAFT_KEY = "vis-components:tipMarkerDraft2"

/** Arranging exists on the dev server only, never in a deployed build. */
export const CAN_ARRANGE: boolean = import.meta.env.DEV

/** Whether this tab is arranging markers (`?tips=arrange`, until Done). */
export const isArranging = (): boolean => {
	if (!CAN_ARRANGE) return false
	try {
		return window.sessionStorage.getItem(ARRANGE_KEY) === "1"
	} catch {
		return false
	}
}

export const setArranging = (on: boolean) => {
	if (!CAN_ARRANGE) return
	try {
		if (on) window.sessionStorage.setItem(ARRANGE_KEY, "1")
		else window.sessionStorage.removeItem(ARRANGE_KEY)
	} catch {
		// No session storage: arranging just won't start.
	}
}

/** Keep only well-formed `{ dx, dy }` entries. */
export const parseMarkerOffsets = (raw: string | null): Record<string, MarkerOffset> => {
	const out: Record<string, MarkerOffset> = {}
	if (!raw) return out
	try {
		const v: unknown = JSON.parse(raw)
		if (typeof v !== "object" || v === null) return out
		for (const [anchor, o] of Object.entries(v)) {
			const { dx, dy, from } = (o ?? {}) as { dx?: unknown; dy?: unknown; from?: unknown }
			if (typeof dx === "number" && typeof dy === "number" && isFinite(dx) && isFinite(dy))
				out[anchor] = {
					dx: Math.round(dx),
					dy: Math.round(dy),
					...(from === "left" ? { from } : {}),
				}
		}
	} catch {
		// A broken draft is no draft.
	}
	return out
}

/** The placements that ship. */
export const SAVED_MARKER_OFFSETS: MarkerOffsets = parseMarkerOffsets(
	stringifyJsonDangerous(saved)
)

export const readMarkerDraft = (): Record<string, MarkerOffset> => {
	try {
		return parseMarkerOffsets(window.localStorage.getItem(DRAFT_KEY))
	} catch {
		return {}
	}
}

export const writeMarkerDraft = (draft: MarkerOffsets) => {
	try {
		if (Object.keys(draft).length === 0) window.localStorage.removeItem(DRAFT_KEY)
		else window.localStorage.setItem(DRAFT_KEY, stringifyJsonDangerous(draft))
	} catch {
		// Storage full / private mode: the drags last until the page closes.
	}
}

/** The new contents of `markerOffsets.json`: the shipped placements with
 *  the draft over them, anchors in A–Z order, zero offsets dropped. */
export const markerOffsetsFile = (savedOffsets: MarkerOffsets, draft: MarkerOffsets): string => {
	const all = { ...savedOffsets, ...draft }
	const lines = Object.keys(all)
		.sort()
		.flatMap((anchor) => {
			const o = all[anchor]
			if (!o || (o.dx === 0 && o.dy === 0 && !o.from)) return []
			const from = o.from ? `, "from": "left"` : ""
			return [`\t${stringifyJsonDangerous(anchor)}: { "dx": ${o.dx}, "dy": ${o.dy}${from} }`]
		})
	return lines.length ? `{\n${lines.join(",\n")}\n}\n` : "{}\n"
}
