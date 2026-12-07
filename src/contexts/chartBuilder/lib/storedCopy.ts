/** Is an upload already in the data library?
 *
 *  A file (or paste) about to become a NEW data set is checked against every
 *  version the library stores, whatever data set holds it and whatever that
 *  data set is called: the same rows already stored once are offered for use
 *  instead of being stored a second time. (The older check,
 *  `datasetDedupe.findDuplicateByHash`, only recognises the same NAME over
 *  the same WHOLE data set, so it misses a renamed file and any data set
 *  that has gained a version since.)
 *
 *  The session normally holds no rows, only the index, so this works in two
 *  steps:
 *
 *  1. {@link storedCopyCandidates} narrows on what the index already knows
 *     about each version: its row count, its columns, and its `byteSize`
 *     where the metadata has one. No rows are read.
 *  2. {@link findStoredCopy} reads the rows of the few versions left (at
 *     most {@link STORED_COPY_LOAD_CAP} reads; rows already in memory are
 *     free) and confirms each with {@link isStoredCopy}, cell for cell.
 *     Step 1 alone never names a copy.
 *
 *  What counts as the same: the same columns in the same order, the same
 *  number of rows, and every cell's text identical. Column TYPES don't
 *  count (they are how the app reads a column, not what the file holds),
 *  and neither does a rename made in the app: stored rows keep the file's
 *  own headers (`Field.sourceNames`), so the file still matches after its
 *  columns were renamed here. (The same table re-typed under the NEW names
 *  is a different file and is not matched.)
 *
 *  Which versions can be one: imported ones (an upload, a paste, a copy
 *  from the library). A version made by a hand edit, a reshape or a derived
 *  variable (`editedFrom`) is the app's work, not a file anyone holds, and a
 *  version with `keyAliases` reads its columns through a per-version
 *  mapping; neither is offered.
 *
 *  Pure: no React, no store. The caller supplies the row readers. */

import { approxCsvBytes } from "./datasetMeta"
import type { DatasetMeta, Field } from "./types"
import { versionLabel } from "./versionLabel"

type Row = Record<string, string>

/** The parsed upload, as far as the comparison reads it. */
export type UploadedTable = {
	fields: ReadonlyArray<Pick<Field, "name">>
	rows: Row[]
}

export type StoredCopyRef = { datasetId: string; versionId: string }

type StoredFields = ReadonlyArray<Pick<Field, "name" | "sourceNames">>

export type StoredCopyCandidate = StoredCopyRef & {
	/** The version's columns (its own list, else its data set's). */
	fields: StoredFields
	/** Its data set is in the Data trash. */
	trashed: boolean
}

/** How many versions' rows one upload may READ FROM THE STORE to confirm a
 *  copy. Versions whose rows are already in memory don't count. */
export const STORED_COPY_LOAD_CAP = 3

/** Column for column, the upload's headers are names the stored columns
 *  answer to: the current name, or one it had before a rename. */
const columnsAnswerTo = (fields: StoredFields, names: readonly string[]): boolean =>
	fields.length === names.length &&
	fields.every(
		(f, i) => f.name === names[i] || (f.sourceNames?.includes(names[i]) ?? false)
	)

/** Step 1: the stored versions an upload COULD be a copy of, judged on the
 *  index alone, best first. A candidate is an imported version with the
 *  upload's row count and columns whose stored size, when the metadata has
 *  one, is the upload's.
 *
 *  Order (the first one confirmed is the one offered): a data set in the
 *  library before one in the Data trash; a version uploaded or pasted
 *  before one that is itself a copy taken from the library; a version whose
 *  size is known (and equal) before one with no size on record; the oldest
 *  data set; then the earliest version in it. */
export const storedCopyCandidates = (
	index: Record<string, DatasetMeta>,
	upload: UploadedTable,
	trashedIds: ReadonlySet<string> = new Set()
): StoredCopyCandidate[] => {
	const names = upload.fields.map((f) => f.name)
	const rowCount = upload.rows.length
	// Measured only once a version has passed the cheaper checks: it reads
	// every cell of the upload.
	let bytes: number | null = null
	const found: Array<{
		candidate: StoredCopyCandidate
		copied: boolean
		sized: boolean
		createdAt: number
		position: number
	}> = []
	for (const meta of Object.values(index)) {
		const trashed = trashedIds.has(meta.id)
		meta.versions.forEach((v, position) => {
			if (v.editedFrom !== undefined || v.keyAliases !== undefined) return
			if (v.rowCount !== rowCount) return
			const fields = v.fields ?? meta.fields
			if (!columnsAnswerTo(fields, names)) return
			if (v.byteSize !== undefined) {
				bytes ??= approxCsvBytes(upload.rows)
				if (v.byteSize !== bytes) return
			}
			found.push({
				candidate: { datasetId: meta.id, versionId: v.id, fields, trashed },
				copied: v.importedFrom !== undefined,
				sized: v.byteSize !== undefined,
				createdAt: meta.createdAt,
				position,
			})
		})
	}
	return found
		.sort(
			(a, b) =>
				Number(a.candidate.trashed) - Number(b.candidate.trashed) ||
				Number(a.copied) - Number(b.copied) ||
				Number(b.sized) - Number(a.sized) ||
				a.createdAt - b.createdAt ||
				(a.candidate.datasetId === b.candidate.datasetId
					? a.position - b.position
					: a.candidate.datasetId < b.candidate.datasetId
						? -1
						: 1)
		)
		.map((f) => f.candidate)
}

/** The exact comparison: a stored version's rows against the upload's, cell
 *  for cell, stopping at the first difference. `fields` are the stored
 *  version's columns; each is read from the row key that carries it (its
 *  current name, else the header it was stored under), as the app's own
 *  view reads it, and that key must be the upload's header for the column.
 *  A stored row with any column the upload lacks is a difference. */
export const isStoredCopy = (
	fields: StoredFields,
	storedRows: ReadonlyArray<Row>,
	upload: UploadedTable
): boolean => {
	const names = upload.fields.map((f) => f.name)
	if (!columnsAnswerTo(fields, names)) return false
	if (storedRows.length !== upload.rows.length) return false
	const first = storedRows[0]
	if (!first) return true
	// Where each column lives in the stored rows.
	const keys: string[] = []
	for (const f of fields) {
		const key = f.name in first ? f.name : f.sourceNames?.find((n) => n in first)
		if (key === undefined || key !== names[keys.length]) return false
		keys.push(key)
	}
	if (new Set(keys).size !== keys.length) return false
	const width = keys.length
	for (let r = 0; r < storedRows.length; r++) {
		const stored = storedRows[r]
		const uploaded = upload.rows[r]
		for (let c = 0; c < width; c++) {
			if (stored[keys[c]] !== uploaded[keys[c]]) return false
		}
		let storedWidth = 0
		for (const _key in stored) storedWidth++
		if (storedWidth > width) return false
	}
	return true
}

export type StoredCopyReaders = {
	/** A version's rows when this session already holds them. */
	rowsInMemory: (ref: StoredCopyRef) => ReadonlyArray<Row> | undefined
	/** A version's rows from the store; null when it isn't there. May
	 *  reject: a version that can't be read is passed over. */
	loadRows: (ref: StoredCopyRef) => Promise<ReadonlyArray<Row> | null>
	/** The data sets in the Data trash. */
	trashedIds?: ReadonlySet<string>
	/** Reads allowed (default {@link STORED_COPY_LOAD_CAP}). */
	cap?: number
}

/** Steps 1 and 2: the stored version the upload is an exact copy of, or
 *  null. Candidates are tried best first ({@link storedCopyCandidates}) and
 *  the first confirmed one is returned, so a data set in the trash is only
 *  ever named when no data set in the library matched. Once the reads are
 *  used up, only candidates already in memory are still compared. A version
 *  that can't be read is not a match: the upload is then stored as it
 *  always was. */
export const findStoredCopy = async (
	index: Record<string, DatasetMeta>,
	upload: UploadedTable,
	{ rowsInMemory, loadRows, trashedIds, cap = STORED_COPY_LOAD_CAP }: StoredCopyReaders
): Promise<StoredCopyCandidate | null> => {
	let reads = 0
	for (const candidate of storedCopyCandidates(index, upload, trashedIds)) {
		let rows = rowsInMemory(candidate)
		if (!rows) {
			if (reads >= cap) continue
			reads += 1
			rows = (await loadRows(candidate).catch(() => null)) ?? undefined
		}
		if (rows && isStoredCopy(candidate.fields, rows, upload)) return candidate
	}
	return null
}

/** How the offer names what it found: `“survey-2025”`, and, when that data
 *  set holds several versions, which one, as the Data tab labels it
 *  (`versionLabel`): `“survey-2025” (v1 · survey.csv)`. */
export const describeStoredCopy = (
	dataset: DatasetMeta,
	versionId: string,
	datasetName?: (datasetId: string) => string | undefined
): string => {
	const position = dataset.versions.findIndex((v) => v.id === versionId)
	const version = dataset.versions[position]
	return version && dataset.versions.length > 1
		? `“${dataset.name}” (${versionLabel(version, { number: position + 1, datasetName })})`
		: `“${dataset.name}”`
}
