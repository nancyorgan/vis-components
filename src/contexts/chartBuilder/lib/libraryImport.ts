/** Taking data from the data library into the open visual.
 *
 *  A visual is bound to ONE data set, and its list holds versions of that
 *  data set (`lib/visualDataVersions.ts`). So a version of ANOTHER data set
 *  joins it the way an uploaded file does: the picked version, as its view
 *  shows it (current column names, its own columns), is checked against the
 *  visual's columns and appended to the visual's own data set as an imported
 *  version that records where it came from (`DatasetVersion.importedFrom`).
 *  That stores a second copy of the rows, inside the visual's data set; a
 *  later pick of the same version reuses that copy instead of storing a
 *  third. With no data set bound there is nothing to join: the visual binds
 *  to the picked data set itself, no copy.
 *
 *  Pure. The store side is `store/addLibraryData.ts`; the picker is
 *  `components/AddFromDataLibraryModal.tsx`. */

import type { DatasetLike } from "./datasetMeta"
import { findLibraryCopy, type LibraryVersionRef } from "./importedFrom"
import type { DatasetView, Field } from "./types"
import { fieldsOfVersion } from "./versionFields"
import { importRootId, previewImport, type ImportPreview } from "./versionReplay"

export { findLibraryCopy, type LibraryVersionRef }

/** A library version's columns as an upload of it would carry them: current
 *  names and stored types — nothing view-time (`derived`, `formatHint`) and
 *  no former names, since its rows are read under the current names. */
export const libraryUploadFields = (fields: readonly Field[]): Field[] =>
	fields.map((f) => ({ name: f.name, inferredType: f.inferredType }))

/** The table a library version adds, from its view: the columns as
 *  {@link libraryUploadFields} and each row cut to those columns, so no
 *  former-name or aliased key of the source data set rides along into the
 *  data set it joins. */
export const libraryImportTable = (
	view: Pick<DatasetView, "fields" | "rows">
): { fields: Field[]; rows: Array<Record<string, string>> } => {
	const fields = libraryUploadFields(view.fields)
	const names = fields.map((f) => f.name)
	const rows = view.rows.map((row) => {
		const out: Record<string, string> = {}
		for (const name of names) if (name in row) out[name] = row[name] ?? ""
		return out
	})
	return { fields, rows }
}

/** The newest version among `held` (a visual's entries) that is the copy
 *  `copyId` or was made from it — a version the upload replay or a later
 *  change made over it — in data set order; null when the visual holds none
 *  of them. A second pick of a copy the visual already holds draws this, so
 *  it lands where the first pick left it rather than on the raw rows. */
export const heldVersionFromCopy = (
	versions: ReadonlyArray<{ id: string; filename: string; editedFrom?: string }>,
	copyId: string,
	held: readonly string[]
): string | null => {
	const heldSet = new Set(held)
	let found: string | null = null
	for (const v of versions) {
		if (heldSet.has(v.id) && importRootId(versions, v.id) === copyId) found = v.id
	}
	return found
}

/** What picking a library version does to the open visual, worked out
 *  before anything is loaded — the picker shows it before the user
 *  confirms:
 *  - `bind`: no data set is bound; the visual binds to the picked one.
 *  - `same`: the picked version belongs to the bound data set; it joins the
 *    list as "Add from the data library" always did.
 *  - `reuse`: the bound data set already holds a copy of it (`copyId`);
 *    that copy joins the list (`held`: the visual holds it, or a version
 *    made from it, already). Nothing is stored.
 *  - `import`: a copy is appended through the upload path; `preview` is the
 *    upload's verdict (`previewImport`): compatibility, net-new columns, the
 *    reshape / derived variables it re-applies and what it can't. */
export type LibraryPickPlan =
	| { kind: "bind" }
	| { kind: "same" }
	| { kind: "reuse"; copyId: string; held: boolean }
	| { kind: "import"; preview: ImportPreview }

/** The bound data set as the plan reads it: a body or its metadata. */
type BoundLike = Pick<DatasetLike, "id" | "name" | "fields" | "latestVersionId"> & {
	versions: ReadonlyArray<
		DatasetLike["versions"][number] & { importedFrom?: LibraryVersionRef }
	>
}

export const planLibraryPick = (
	bound: BoundLike | undefined,
	source: Pick<DatasetLike, "id" | "fields" | "versions">,
	versionId: string,
	/** The version the open visual draws (`currentDrawnVersionIdAtom`). */
	headVersionId: string | null,
	/** The visual's entries (`currentVisualVersionIdsAtom`). */
	held: readonly string[]
): LibraryPickPlan => {
	if (!bound) return { kind: "bind" }
	if (bound.id === source.id) return { kind: "same" }
	const copy = findLibraryCopy(bound.versions, { datasetId: source.id, versionId })
	if (copy)
		return {
			kind: "reuse",
			copyId: copy.id,
			held: heldVersionFromCopy(bound.versions, copy.id, held) !== null,
		}
	const upload = { fields: libraryUploadFields(fieldsOfVersion(source, versionId)) }
	return { kind: "import", preview: previewImport(bound, upload, headVersionId) }
}
