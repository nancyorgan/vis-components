/** Keep one dataset's per-version bodies in step with its whole body — the
 *  ONE implementation shared by the IndexedDB layer (storage.ts) and the HTTP
 *  adapter. The two used to carry near-twin copies of this logic and drifted
 *  apart twice: one keyed its skip-cache on the version OBJECT (so a note
 *  edit re-uploaded megabytes of unchanged rows) and one computed the
 *  removed-version set AFTER overwriting its record of the prior set (so
 *  deleted versions were never deleted from the server). Every rule below is
 *  load-bearing:
 *
 *   - Writes are weak-identity diffed on the ROWS array, not the version
 *     object: the atoms treat datasets immutably, so an unchanged rows
 *     reference means the stored body is current — and metadata-only edits
 *     (a version note) must not re-write the rows.
 *   - `priorVersionIds` is the version set the store held BEFORE this write,
 *     captured by the CALLER before anything is overwritten. Versions in it
 *     but absent from `dataset` are deleted — without that, removed
 *     versions' rows sit in storage forever, servable long after the user
 *     believes them gone.
 *   - Failures propagate (unless the IO callback maps them to a soft
 *     `false`). Callers own the failure policy — the HTTP adapter must NOT
 *     write fresh metadata over a failed sync, or the non-null meta masks
 *     the stale version bodies from every future repair pass. */

export type DatasetVersionBody = {
	id: string
	rows: Array<Record<string, string>>
}

export type VersionSyncIO = {
	/** Write one version's body. Return false for a soft failure (nothing is
	 *  recorded, so the next save retries this version); throw to abort the
	 *  whole sync. */
	putVersion: (version: DatasetVersionBody) => Promise<boolean>
	deleteVersion: (versionId: string) => Promise<void>
}

type VersionedDataset = { id: string; versions?: readonly DatasetVersionBody[] }

/** How many of one save's version writes or deletes are on their way at
 *  once. A data set can hold hundreds of versions; a request for each at
 *  once is a burst of connections the server answers one at a time anyway
 *  (one data set's requests take turns), and more than a proxy or the
 *  server's listen queue may take. A browser allows about this many per
 *  host. */
export const VERSION_REQUESTS_AT_ONCE = 6

/** Run `work` on every item, at most `limit` at once, and settle every one
 *  started. Once one fails, no further item is started; the first failure
 *  is thrown after every request already on its way has answered, so none
 *  is left in flight behind the caller. */
const eachBounded = async <T>(
	items: readonly T[],
	limit: number,
	work: (item: T) => Promise<void>,
	{ stopOnFailure }: { stopOnFailure: boolean }
): Promise<void> => {
	let next = 0
	let failure: { error: unknown } | null = null
	const worker = async (): Promise<void> => {
		while (next < items.length && !(stopOnFailure && failure)) {
			const item = items[next++] as T
			try {
				await work(item)
			} catch (error) {
				failure ??= { error }
			}
		}
	}
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
	if (failure) throw (failure as { error: unknown }).error
}

/** Write the versions whose rows changed since `written` last recorded them
 *  (see the module header for the diff rule), a few at a time
 *  (`VERSION_REQUESTS_AT_ONCE`). */
export const putChangedVersions = async (
	dataset: VersionedDataset,
	putVersion: VersionSyncIO["putVersion"],
	written: Map<string, WeakRef<object>>
): Promise<void> => {
	await eachBounded(
		dataset.versions ?? [],
		VERSION_REQUESTS_AT_ONCE,
		async (version) => {
			const key = `${dataset.id}:${version.id}`
			if (written.get(key)?.deref() === version.rows) return
			const wrote = await putVersion(version)
			if (wrote) written.set(key, new WeakRef(version.rows))
		},
		{ stopOnFailure: true }
	)
}

/** The versions in `priorVersionIds` that `dataset` no longer has, each
 *  once. */
export const removedVersionIds = (
	dataset: VersionedDataset,
	priorVersionIds: Iterable<string> | undefined
): string[] => {
	if (!priorVersionIds) return []
	const current = new Set((dataset.versions ?? []).map((v) => v.id))
	return [...new Set(priorVersionIds)].filter((id) => !current.has(id))
}

/** Delete the stored bodies of the versions `dataset` no longer has, a few
 *  at a time (`VERSION_REQUESTS_AT_ONCE`). Every delete is sent and let
 *  finish before this throws the first failure: a store that refuses some
 *  deletes (the server, for versions in use) has then answered every one,
 *  so the caller learns all it refused from the one save and no request of
 *  the failed save is still on its way. */
export const deleteRemovedVersions = async (
	dataset: VersionedDataset,
	priorVersionIds: Iterable<string> | undefined,
	deleteVersion: VersionSyncIO["deleteVersion"],
	written: Map<string, WeakRef<object>>
): Promise<void> => {
	await eachBounded(
		removedVersionIds(dataset, priorVersionIds),
		VERSION_REQUESTS_AT_ONCE,
		async (versionId) => {
			await deleteVersion(versionId)
			written.delete(`${dataset.id}:${versionId}`)
		},
		{ stopOnFailure: false }
	)
}

/** Both halves, writes first: the order for a store with one writer (the
 *  IndexedDB layer). The HTTP path runs the halves itself, deletes FIRST
 *  (`datasetTriplet.ts`), because there the server may refuse a delete. */
export const syncDatasetVersions = async (
	dataset: VersionedDataset,
	priorVersionIds: Iterable<string> | undefined,
	io: VersionSyncIO,
	/** The rows arrays last written per `<datasetId>:<versionId>`, held weakly
	 *  so merely opening datasets never pins their rows for the tab's life. A
	 *  GC'd entry just re-writes, which is harmless. Owned by the caller — it
	 *  outlives individual syncs. */
	written: Map<string, WeakRef<object>>
): Promise<void> => {
	await putChangedVersions(dataset, io.putVersion, written)
	await deleteRemovedVersions(dataset, priorVersionIds, io.deleteVersion, written)
}
