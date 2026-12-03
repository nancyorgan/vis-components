/** Deleting stored versions from a data set for good — the Data tab's
 *  cleanup of versions no visualization holds. Which versions MAY go is the
 *  library's call (`library/lib/versionUsage.ts`); this is only the data set
 *  mutation, the one the editor's Delete did before each visual kept its own
 *  list (`lib/visualDataVersions.ts`). Pure: no React, no DOM, no store.
 *
 *  Saved through `mutateDatasetBodyAtom`, the removed versions' stored rows
 *  go with them: the storage layers diff the version set against what they
 *  held (`storage/syncDatasetVersions.ts`) and delete the rest. */

import { pruneOrphanFields } from "./datasetCompat"
import { withFreshContentHash } from "./datasetDedupe"
import type { Dataset } from "./types"
import { normalizeVersionFields } from "./versionFields"

/** The data set without the versions `ids` names. `latestVersionId` moves
 *  to the newest remaining version when the latest is among them; then the
 *  data set's columns become its (new) latest version's
 *  (`normalizeVersionFields`), columns only a deleted version carried are
 *  dropped (`pruneOrphanFields`), and the content hash follows the content
 *  (`withFreshContentHash`). A data set always keeps a version — deleting
 *  all of it is the Data trash's job — so a request that would remove every
 *  version, or names none of them, returns the data set unchanged (same
 *  reference). A version made from a deleted one keeps its `editedFrom`,
 *  which then dangles: its outlines compare against the nearest surviving
 *  ancestor. */
export const withoutDatasetVersions = (
	dataset: Dataset,
	ids: Iterable<string>
): Dataset => {
	const doomed = new Set(ids)
	const remaining = dataset.versions.filter((v) => !doomed.has(v.id))
	const newest = remaining.at(-1)
	if (!newest || remaining.length === dataset.versions.length) return dataset
	const latestVersionId = remaining.some((v) => v.id === dataset.latestVersionId)
		? dataset.latestVersionId
		: newest.id
	return withFreshContentHash(
		pruneOrphanFields(
			normalizeVersionFields({ ...dataset, versions: remaining, latestVersionId })
		)
	)
}

/** The numbers (1-based, in data set order — as the Data tab's version
 *  picker labels them) of the versions made from one of `ids` that are not
 *  themselves being deleted: the ones that lose their source. */
export const dependentVersionNumbers = (
	versions: ReadonlyArray<{ id: string; editedFrom?: string }>,
	ids: Iterable<string>
): number[] => {
	const doomed = new Set(ids)
	return versions.flatMap((v, i) =>
		v.editedFrom !== undefined && doomed.has(v.editedFrom) && !doomed.has(v.id)
			? [i + 1]
			: []
	)
}
