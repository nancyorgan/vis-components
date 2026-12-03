import type { DatasetLike } from "./datasetMeta"
import { pinMismatchOf } from "./embedInstances"
import type { EmbedInstance, Visual } from "./types"
import { visualVersionId, visualVersionIds } from "./visualDataVersions"

/** One row of the landing-page table. A `Visual` with no embed instances
 * appears as a single `"unexported"` row (so the user can see the work);
 * once they've copied at least one embed snippet, the unexported row is
 * replaced by one `"instance"` row per snippet. */
/** Publish reality for one instance row (the 0016 contract). Null = never
 * published, or unpublished — including legacy rows from the app-served
 * embed era, whose copied snippet URLs are dead. */
export type LandingRowPublish = {
	publishedAt: number
	/** Label of the version the publish actually drew (`"v3"`): its position
	 * in the VISUAL's own list of versions (`visualVersionIds`). Null when
	 * that version is not on the visual's list (taken off it, or deleted). */
	resolvedVersionLabel: string | null
	/** True for a "latest" embed whose visual now draws a different version
	 * than the one published (`visualVersionId` — the visual's own pick, not
	 * the data set's latest, which may belong to another visual): a
	 * republish would change what viewers see. */
	behind: boolean
	/** For a PINNED embed whose visual now draws another version: that
	 * version's label in the visual's own list (`"v3"`). The published copy
	 * stays on its pin (only the user moves it), so the row states the
	 * difference. Null for a "latest" embed, a pin the visual still draws,
	 * and a dangling pin (whose row already says the pin is deleted). */
	drawnVersionLabel: string | null
}

export type LandingRow =
	| {
			kind: "instance"
			visual: Visual
			instance: EmbedInstance
			/** Resolved dataset lookup. `null` when the visual's datasetId is
			 * unset or points to a dataset that's since been deleted. */
			dataset: DatasetLike | null
			/** Human-readable version label: `"latest"`; `"v3"` — the pinned
			 * version's position in the visual's own list; `"unlisted
			 * version"` for one the data set still stores but the visual no
			 * longer lists (still a valid pin); `"v? (deleted)"` once the data
			 * set no longer has it. */
			versionLabel: string
			pinState: "live" | "pinned" | "dangling"
			publish: LandingRowPublish | null
	  }
	| {
			kind: "unexported"
			visual: Visual
			dataset: DatasetLike | null
			pinState: "unexported"
	  }

/** Label for a pinned version: its 1-based position in `listed` (the
 * visual's own list), or null when the visual doesn't list it. */
const positionLabel = (listed: readonly string[], versionId: string): string | null => {
	const idx = listed.indexOf(versionId)
	return idx === -1 ? null : `v${idx + 1}`
}

/** The label and pin state of one instance's pin. A pinned version the
 * visual no longer lists but the data set still stores is still a valid
 * pin — its snapshot keeps working and a republish re-snapshots it — so
 * only a version missing from the data set reads as dangling. */
const versionLabelFor = (
	dataset: DatasetLike | null,
	listed: readonly string[],
	versionId: string | null
): { label: string; pinState: "live" | "pinned" | "dangling" } => {
	if (versionId === null) return { label: "latest", pinState: "live" }
	if (!dataset || !dataset.versions.some((v) => v.id === versionId))
		return { label: "v? (deleted)", pinState: "dangling" }
	return {
		label: positionLabel(listed, versionId) ?? "unlisted version",
		pinState: "pinned",
	}
}

/** Publish reality for one instance. Pure derivation — no new persistence:
 * `publishedVersionId` (recorded at publish time) is compared against the
 * version the visual draws NOW (`visualVersionId` over its own list) to
 * flag a "latest" embed as behind — a version another visual added to the
 * same data set never makes this one behind. A dangling pin does NOT mean
 * the published embed is broken — the public file is a snapshot and keeps
 * working; it only means the same pin can't be re-snapshotted. */
const publishFor = (
	instance: EmbedInstance,
	visual: Visual,
	dataset: DatasetLike | null,
	listed: readonly string[]
): LandingRowPublish | null => {
	if (instance.publishId === undefined || instance.publishedAt === undefined) {
		return null
	}
	const publishedVersionId = instance.publishedVersionId ?? null
	const drawn = dataset ? visualVersionId(visual, dataset) : undefined
	const behind =
		instance.versionId === null &&
		publishedVersionId !== null &&
		drawn !== undefined &&
		drawn !== publishedVersionId
	const mismatch = pinMismatchOf(instance, visual, dataset)
	return {
		publishedAt: instance.publishedAt,
		resolvedVersionLabel:
			publishedVersionId === null ? null : positionLabel(listed, publishedVersionId),
		behind,
		drawnVersionLabel:
			mismatch === null || mismatch.pinDeleted ? null : `v${mismatch.drawnPosition}`,
	}
}

/** Build the landing-page row list. Output order:
 *   1. Rows grouped by Visual (preserving input visual order).
 *   2. Within a Visual, instance rows appear in `createdAt` ascending order
 *      so the first-ever embed for that Visual is on top.
 *
 * Sorting / filtering happens upstream of this function. */
export const deriveLandingRows = (
	visuals: readonly Visual[],
	instancesById: Record<string, EmbedInstance>,
	datasetsById: Record<string, DatasetLike>
): LandingRow[] => {
	const instancesByVisual = new Map<string, EmbedInstance[]>()
	for (const instance of Object.values(instancesById)) {
		const list = instancesByVisual.get(instance.visualId) ?? []
		list.push(instance)
		instancesByVisual.set(instance.visualId, list)
	}

	const rows: LandingRow[] = []
	for (const visual of visuals) {
		const dataset = visual.datasetId
			? (datasetsById[visual.datasetId] ?? null)
			: null
		const instances = instancesByVisual.get(visual.id) ?? []
		if (instances.length === 0) {
			rows.push({ kind: "unexported", visual, dataset, pinState: "unexported" })
			continue
		}
		const sorted = [...instances].sort((a, b) => a.createdAt - b.createdAt)
		// Versions are labelled by their place in the VISUAL's own list.
		const listed = visualVersionIds(visual, dataset)
		for (const instance of sorted) {
			const { label, pinState } = versionLabelFor(
				dataset,
				listed,
				instance.versionId
			)
			rows.push({
				kind: "instance",
				visual,
				instance,
				dataset,
				versionLabel: label,
				pinState,
				publish: publishFor(instance, visual, dataset, listed),
			})
		}
	}
	return rows
}
