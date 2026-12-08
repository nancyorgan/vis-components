import { getCurrentUser } from "../../../lib/currentUser"
import type { Visual } from "./types"
import { nameCollides } from "./nameUniqueness"
import { newVisualId } from "./visualDefaults"

/** The name a copy is offered: "X (copy)", or "X (copy 2)", "X (copy 3)", …
 *  when `taken` already holds the earlier ones — so the name box of a
 *  one-visual Duplicate never opens on a name it would refuse. */
export const copyName = (
	name: string,
	taken: readonly { id: string; name: string }[] = []
): string => {
	const first = `${name} (copy)`
	if (!nameCollides(first, taken)) return first
	for (let n = 2; ; n++) {
		const candidate = `${name} (copy ${n})`
		if (!nameCollides(candidate, taken)) return candidate
	}
}

/**
 * Make an independent copy of a visual: a fresh id, a "(copy)" name, and
 * reset timestamps so it sorts as just-created. Every nested config blob is
 * deep-cloned so editing the copy can never mutate the original (and vice
 * versa). Embed instances are intentionally NOT copied — a duplicate starts
 * life unexported, exactly like a brand-new visual. `folderId` places the
 * copy elsewhere; omitted, it lands beside the original. `name` is what
 * the user typed for the copy; omitted or blank, it is "<name> (copy)".
 */
export const duplicateVisual = (
	visual: Visual,
	now = Date.now(),
	folderId: string | null = visual.folderId ?? null,
	name?: string
): Visual => {
	// The copy is a new save, by whoever made it — never the original's saver.
	const { updatedBy: _originalSaver, ...source } = window.structuredClone(visual)
	const user = getCurrentUser()
	return {
	...source,
	id: newVisualId(),
	folderId,
	name: name?.trim() || copyName(visual.name),
	createdAt: now,
	updatedAt: now,
	// The copied thumbnail is exactly as current as the copy itself: the
	// stamp moves with `updatedAt`, or the library would read the copy as
	// stale (stamp < updatedAt) and re-render an identical preview. A
	// never-stamped original stays never-stamped.
	...(visual.thumbnailAt !== undefined ? { thumbnailAt: now } : {}),
	...(user ? { updatedBy: user } : {}),
	}
}
