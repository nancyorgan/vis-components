/** Which data versions a visual holds, and which one it draws.
 *
 *  Data is stored once, in the data set (`Dataset.versions`), but each
 *  visual keeps its OWN list of the versions it holds
 *  (`Visual.dataVersionIds`, oldest entry first) and remembers which entry it
 *  draws (`Visual.dataVersionId`). Adding data to one visual appends a
 *  `scoped` version to the data set and its id to that visual's list only;
 *  removing an entry takes it off that visual's list and never touches the
 *  data set. So no visual, a duplicate included, ever changes another.
 *
 *  Visuals saved before lists existed carry none: they hold every version of
 *  their data set that is NOT `scoped` — every version a data set had before
 *  this model, and the ones it is created with — so they draw exactly what
 *  they drew before, and nothing another visual adds ever reaches them.
 *
 *  THE rule, in one place. The editor, publishing, thumbnails, embeds and
 *  library rows all resolve through {@link visualVersionIds} and
 *  {@link visualVersionId}; nothing else re-derives it. Pure: no React, no
 *  DOM, no store. */

/** What the rule reads of a visual: a saved `Visual`, or the editor's draft
 * (`currentDataVersionIdsAtom` / `previewVersionIdAtom`, where null means
 * absent). */
export type VisualVersionRef = {
	dataVersionIds?: readonly string[] | null
	dataVersionId?: string | null
}

/** What the rule reads of a data set: a full body or its metadata. */
export type DatasetVersionsRef = {
	versions: ReadonlyArray<{ id: string; scoped?: boolean }>
	latestVersionId: string
}

/** A visual's list and pick after a change, in the editor atoms' shape:
 * `dataVersionId` null = draw the last entry. */
export type VisualVersionSelection = {
	dataVersionIds: string[]
	dataVersionId: string | null
}

/** The versions a visual holds, oldest entry first, every one a version the
 * data set still has:
 *  - its own list, in list order, minus ids the data set no longer has (and
 *    any repeat);
 *  - with no list — or a list none of whose versions survive — every
 *    version of the data set that isn't `scoped`, in data set order;
 *  - and when not even one of those survives, the data set's latest
 *    version, so a data set with versions never leaves a visual drawing
 *    nothing.
 * Empty only when the data set is missing or has no versions. */
export const visualVersionIds = (
	visual: VisualVersionRef,
	dataset: DatasetVersionsRef | null | undefined
): string[] => {
	if (!dataset || dataset.versions.length === 0) return []
	const own = visual.dataVersionIds
	if (own && own.length > 0) {
		const existing = new Set(dataset.versions.map((v) => v.id))
		const seen = new Set<string>()
		const kept: string[] = []
		for (const id of own) {
			if (!existing.has(id) || seen.has(id)) continue
			seen.add(id)
			kept.push(id)
		}
		if (kept.length > 0) return kept
	}
	const unscoped = dataset.versions.filter((v) => !v.scoped).map((v) => v.id)
	if (unscoped.length > 0) return unscoped
	const latest =
		dataset.versions.find((v) => v.id === dataset.latestVersionId) ??
		dataset.versions.at(-1)
	return latest ? [latest.id] : []
}

/** The version a visual draws: its pick when that is one of the versions it
 * holds, else the last entry of its list. Undefined only when the data set is
 * missing or has no versions. Pass a saved `Visual` and its data set's
 * `DatasetMeta` (or body) to answer "which version does this saved chart
 * draw" — publishing's "latest", thumbnails, the in-app embed, library
 * rows. */
export const visualVersionId = (
	visual: VisualVersionRef,
	dataset: DatasetVersionsRef | null | undefined
): string | undefined => {
	const list = visualVersionIds(visual, dataset)
	const pick = visual.dataVersionId
	if (pick && list.includes(pick)) return pick
	return list.at(-1)
}

/** Add `ids` to a visual's list — its legacy list materialized first — after
 * its last entry, in the order given. An id already in the list keeps its
 * place; an id the data set doesn't have is ignored, so pass the data set
 * as it is AFTER any versions being added were appended to it.
 *
 * `draw` says what the visual draws afterwards: `"last"` its (new) last
 * entry; a version id that entry (the last entry when it isn't in the
 * list); omitted, the entry it drew before the add. */
export const addVisualVersionIds = (
	visual: VisualVersionRef,
	dataset: DatasetVersionsRef,
	ids: readonly string[],
	draw?: "last" | string
): VisualVersionSelection => {
	const before = visualVersionIds(visual, dataset)
	const drawnBefore = visualVersionId(visual, dataset) ?? null
	const existing = new Set(dataset.versions.map((v) => v.id))
	const list = [...before]
	for (const id of ids) {
		if (existing.has(id) && !list.includes(id)) list.push(id)
	}
	if (draw === "last") return { dataVersionIds: list, dataVersionId: null }
	if (draw !== undefined)
		return {
			dataVersionIds: list,
			dataVersionId: list.includes(draw) ? draw : null,
		}
	// Keep what was drawn. The last entry may have moved, so an implicit
	// "draw the last" is pinned to the entry it meant.
	return {
		dataVersionIds: list,
		dataVersionId:
			drawnBefore !== null && drawnBefore !== list.at(-1) ? drawnBefore : null,
	}
}

/** Take one id off a visual's list — its legacy list materialized first.
 * Null (refused) when the id isn't in the list or is its only entry: a
 * visual always holds at least one version. Removing the entry it draws
 * falls back to its last remaining entry; removing any other keeps it
 * drawing the same entry. Never touches the data set. */
export const removeVisualVersionId = (
	visual: VisualVersionRef,
	dataset: DatasetVersionsRef,
	id: string
): VisualVersionSelection | null => {
	const before = visualVersionIds(visual, dataset)
	if (!before.includes(id) || before.length <= 1) return null
	const drawnBefore = visualVersionId(visual, dataset) ?? null
	const list = before.filter((v) => v !== id)
	if (drawnBefore === null || drawnBefore === id)
		return { dataVersionIds: list, dataVersionId: null }
	return {
		dataVersionIds: list,
		dataVersionId: drawnBefore === list.at(-1) ? null : drawnBefore,
	}
}

/** The same visual with another `dataVersionIds` / `dataVersionId`, the
 * optional fields left off when absent (sparse, like every saved row). */
export const withVisualVersionSelection = <V extends VisualVersionRef>(
	visual: V,
	selection: { dataVersionIds: readonly string[] | null; dataVersionId: string | null }
): V => {
	const { dataVersionIds: _ids, dataVersionId: _id, ...rest } = visual
	return {
		...rest,
		...(selection.dataVersionIds && selection.dataVersionIds.length > 0
			? { dataVersionIds: [...selection.dataVersionIds] }
			: {}),
		...(selection.dataVersionId ? { dataVersionId: selection.dataVersionId } : {}),
	} as V
}

/** A saved visual's list and pick with every id passed through `map` (a
 * dedupe or a bundle import repointing version ids), and the ids `keep`
 * rejects dropped (a version the data set doesn't carry). The pick is
 * dropped when it no longer names an entry; the list is dropped when
 * nothing is left, so the visual reads as "no list" rather than empty.
 * Same reference when nothing changes. */
export const remapVisualVersionIds = <V extends VisualVersionRef>(
	visual: V,
	map: (id: string) => string,
	keep: (id: string) => boolean = () => true
): V => {
	const ids = visual.dataVersionIds ?? []
	const pick = visual.dataVersionId
	if (ids.length === 0 && !pick) return visual
	const nextIds: string[] = []
	for (const id of ids) {
		const next = map(id)
		if (keep(next) && !nextIds.includes(next)) nextIds.push(next)
	}
	const mappedPick = pick ? map(pick) : null
	// A pick has to name an entry of the list; with no list at all (a
	// legacy visual's pick) it only has to name a version that is kept.
	const pickHome = ids.length === 0 ? null : nextIds
	const nextPick =
		mappedPick !== null &&
		keep(mappedPick) &&
		(pickHome === null || pickHome.includes(mappedPick))
			? mappedPick
			: null
	const sameIds =
		ids.length === nextIds.length && nextIds.every((id, i) => ids[i] === id)
	if (sameIds && nextPick === (pick ?? null)) return visual
	return withVisualVersionSelection(visual, {
		dataVersionIds: nextIds,
		dataVersionId: nextPick,
	})
}
