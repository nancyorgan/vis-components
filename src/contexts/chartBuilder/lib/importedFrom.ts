/** `DatasetVersion.importedFrom`: the version of another data set an
 *  imported version's rows were copied from, when a visual took it from the
 *  data library (`lib/libraryImport.ts`). Kept apart from that module so the
 *  stores' remaps (dedupe, bundle import) can read it without pulling in the
 *  replay code. Pure. */

/** One version of one data set in the library. */
export type LibraryVersionRef = { datasetId: string; versionId: string }

/** The copy of library version `from` that a data set already holds: its
 *  imported version (no `editedFrom`) recording `from` as `importedFrom`. */
export const findLibraryCopy = <
	V extends { id: string; editedFrom?: string; importedFrom?: LibraryVersionRef },
>(
	versions: readonly V[],
	from: LibraryVersionRef
): V | undefined =>
	versions.find(
		(v) =>
			v.editedFrom === undefined &&
			v.importedFrom?.datasetId === from.datasetId &&
			v.importedFrom.versionId === from.versionId
	)

/** A data set with every version's `importedFrom` passed through `map`: a
 *  dedupe or a bundle import repointing data set and version ids. `map`
 *  returns the new link, or null to drop it; a link that isn't a pair of
 *  ids (hand-edited bundle data) is dropped. Same reference when nothing
 *  changes. */
export const remapImportedFrom = <
	D extends { versions: ReadonlyArray<{ importedFrom?: LibraryVersionRef }> },
>(
	dataset: D,
	map: (ref: LibraryVersionRef) => LibraryVersionRef | null
): D => {
	let changed = false
	const versions = dataset.versions.map((v) => {
		const ref: unknown = v.importedFrom
		if (ref === undefined) return v
		const valid =
			typeof ref === "object" &&
			ref !== null &&
			typeof (ref as LibraryVersionRef).datasetId === "string" &&
			typeof (ref as LibraryVersionRef).versionId === "string"
		const old = ref as LibraryVersionRef
		const next = valid ? map(old) : null
		if (next && next.datasetId === old.datasetId && next.versionId === old.versionId)
			return v
		changed = true
		const { importedFrom: _old, ...rest } = v
		return next ? { ...rest, importedFrom: { ...next } } : rest
	})
	return changed ? { ...dataset, versions } : dataset
}
