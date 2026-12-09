/** Which stored data a chart or a published copy still uses: the server's
 *  side of "a version in use is never deleted".
 *
 *  The browser makes the same judgement before it offers a delete
 *  (`src/contexts/library/lib/versionUsage.ts`, over
 *  `lib/visualDataVersions.ts`), but only from the charts loaded in that
 *  tab, which can be hours old. The server judges from what is stored at
 *  the moment of the delete, so a version another person attached to a
 *  chart a second ago is held. The server may hold more than the browser
 *  (a data set whose metadata is missing: every version, for a chart with
 *  no list), never less; `src/contexts/chartBuilder/lib/storage/
 *  datasetUse.parity.test.ts` checks that over random libraries. The
 *  browser's check stays for the one thing the server cannot see: the
 *  editor's unsaved draft.
 *
 *  Pure: the routes hand it rows. */

/** What this reads of a stored visual. */
export type UseVisual = {
	datasetId?: unknown
	dataVersionIds?: unknown
	template?: unknown
}

/** What this reads of a stored published-embed record. */
export type UseInstance = {
	versionId?: unknown
	publishId?: unknown
	publishedUrls?: unknown
}

/** A stored version as the data set's metadata lists it. */
export type UseVersion = { id: string; scoped?: unknown }

const ownList = (visual: UseVisual): string[] =>
	Array.isArray(visual.dataVersionIds)
		? visual.dataVersionIds.filter((id): id is string => typeof id === "string")
		: []

/** The version ids a published copy is pinned to (a "latest" copy pins
 *  none: it draws what its visual holds). */
export const pinnedVersionIds = (instances: readonly UseInstance[]): Set<string> => {
	const out = new Set<string>()
	for (const instance of instances) {
		if (
			typeof instance.versionId === "string" &&
			instance.publishId !== undefined &&
			instance.publishedUrls !== undefined
		) {
			out.add(instance.versionId)
		}
	}
	return out
}

/** The versions of data set `datasetId` that something holds:
 *   - every version a chart on the data set names in its own list (a chart
 *     in the Trash still holds its data; a template holds none);
 *   - for a chart with no list of its own, every version not `scoped` to
 *     another chart;
 *   - every version a published copy is pinned to.
 *  `versions` null means the data set's metadata is not stored (a save was
 *  interrupted): what is scoped is then unknown, so a chart with no list
 *  holds every version in `candidates`. */
export const heldVersionIds = (
	datasetId: string,
	versions: readonly UseVersion[] | null,
	candidates: readonly string[],
	visuals: readonly UseVisual[],
	instances: readonly UseInstance[]
): Set<string> => {
	const { held, unknown } = versionHolds(datasetId, versions, candidates, visuals, instances)
	for (const id of unknown) held.add(id)
	return held
}

/** `heldVersionIds`, split by how sure it is: `held`, the versions
 *  something is known to hold (a pin, a chart's own list, or a chart with
 *  no list and a version the metadata does not mark `scoped`); `unknown`,
 *  the rest that a chart with no list would hold if they are not scoped,
 *  when there is no metadata to say (`versions` null). A removal of an
 *  `unknown` one is not refused as "in use" — nothing is known to use it
 *  — but the server cannot check it either. */
export const versionHolds = (
	datasetId: string,
	versions: readonly UseVersion[] | null,
	candidates: readonly string[],
	visuals: readonly UseVisual[],
	instances: readonly UseInstance[]
): { held: Set<string>; unknown: Set<string> } => {
	const held = new Set<string>()
	const unknown = new Set<string>()
	const asked = new Set(candidates)
	const pinned = pinnedVersionIds(instances)
	for (const id of asked) if (pinned.has(id)) held.add(id)
	const scoped = new Set(
		(versions ?? []).filter((v) => v.scoped === true).map((v) => v.id)
	)
	let unlisted = false
	for (const visual of visuals) {
		if (visual.template !== undefined || visual.datasetId !== datasetId) continue
		const own = ownList(visual)
		if (own.length > 0) {
			for (const id of own) if (asked.has(id)) held.add(id)
			continue
		}
		unlisted = true
		if (versions === null) continue
		for (const id of asked) if (!scoped.has(id)) held.add(id)
	}
	if (unlisted && versions === null) {
		for (const id of asked) if (!held.has(id)) unknown.add(id)
	}
	return { held, unknown }
}

/** How many charts (Trash included, templates not) are on the data set. */
export const visualsOnDataset = (
	datasetId: string,
	visuals: readonly UseVisual[]
): number =>
	visuals.filter((v) => v.template === undefined && v.datasetId === datasetId).length
