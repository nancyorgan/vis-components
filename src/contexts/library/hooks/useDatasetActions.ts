import { useCallback } from "react"
import { useAtomCallback } from "jotai/utils"
import {
	datasetsEqual,
	findDuplicateByHash,
	withFreshContentHash,
} from "../../chartBuilder/lib/datasetDedupe"
import {
	inferFields,
	newDatasetRecord,
} from "../../chartBuilder/lib/datasetFromRows"
import {
	datasetPerformanceWarning,
	datasetRejectMessage,
	datasetSizeIssue,
	datasetWarnMessage,
} from "../../chartBuilder/lib/datasetLimits"
import { parseCsvFile } from "../../chartBuilder/lib/parseCsv"
import {
	datasetCsvFilename,
	datasetViewToCsv,
	downloadDatasetCsv,
} from "../../chartBuilder/lib/downloadDataset"
import { CSV_BOM } from "../../chartBuilder/lib/csvBom"
import { withoutDatasetVersions } from "../../chartBuilder/lib/deleteDatasetVersions"
import { resolveDatasetView } from "../../chartBuilder/lib/resolveDatasetVersion"
import { downloadBlob } from "../../chartBuilder/lib/saveFile"
import {
	DatasetGoneError,
	DatasetInUseError,
	DatasetUncheckedError,
} from "../../chartBuilder/lib/storage/datasetConflict"
import { getStorageAdapter } from "../../chartBuilder/lib/storage/registry"
import {
	findStoredCopy,
	type StoredCopyRef,
} from "../../chartBuilder/lib/storedCopy"
import type { Dataset, DatasetMeta } from "../../chartBuilder/lib/types"
import {
	addNewDatasetsAtom,
	dataFoldersAtom,
	datasetIndexAtom,
	deleteDatasetsAtom,
	embedInstancesAtom,
	getDatasetBody,
	loadedDatasetsAtom,
	mutateDatasetBodyAtom,
	visualsAtom,
	visualsHydratedAtom,
} from "../../chartBuilder/store/atoms"
import {
	newDatasetId,
	newDatasetVersionId,
} from "../../chartBuilder/store/useCreateNewDataset"
import { moveDatasetsToFolder } from "../lib/dataLineage"
import { datasetUseCounts, trashDatasets } from "../lib/dataTrash"
import { datasetVersionUsage, deletableVersionIds } from "../lib/versionUsage"
import { editorDraftRefAtom } from "./useVersionUsage"

/** Move to trash: data sets into the Data tab's trash (`trashDatasets`),
 *  where they wait to be restored or deleted for good. Only a data set
 *  nothing uses goes, checked against the store as it is NOW
 *  (`datasetUseCounts`: the visuals' Trash counts, and so does the editor's
 *  draft when it is unsaved), and nothing goes while the visuals list isn't
 *  authoritative — before then every data set would look unused. Shared by
 *  the Data tab's bulk Move to trash and the Trash's purge confirmation
 *  (`TrashButton`). Returns the ids moved. */
export const useMoveDatasetsToTrash = () =>
	useAtomCallback(
		useCallback((get, set, datasetIds: readonly string[]): string[] => {
			if (!get(visualsHydratedAtom)) return []
			const used = datasetUseCounts(get(visualsAtom), get(editorDraftRefAtom))
			const free = datasetIds.filter((id) => !used.has(id))
			if (free.length > 0) void set(dataFoldersAtom, (prev) => trashDatasets(prev, free))
			return free
		}, [])
	)

/** What deleting data sets for good came to, by id. */
export type DeleteDatasetsResult = {
	/** Gone from the store, and from this tab. */
	deleted: string[]
	/** Refused: a visualization or a published copy uses it. A shared store
	 *  judges that from every saved chart, so it may be one this tab did not
	 *  load. */
	inUse: string[]
	/** Refused: it changed since this page loaded (someone else saved it),
	 *  or this page never learned which copy is stored. */
	changed: string[]
	/** Refused: this page could not learn which copy is stored, because
	 *  reading the stored copies' tags failed. Reloading the page reads
	 *  them again. */
	untagged: string[]
	/** Refused: the store could not tell what uses it, because its list of
	 *  versions is not stored (a save was cut off). Reloading the page
	 *  repairs the list. */
	unchecked: string[]
	/** Not deleted for another reason, such as the server not answering. */
	failed: string[]
}

/** Delete data sets for good: the Data trash's Delete forever and Empty
 *  trash, the only place a data set's rows are removed. One request per
 *  data set (`deleteDatasetsAtom`), because a shared store may keep some
 *  and delete others; this tab forgets only the ones that went. Never
 *  rejects. */
export const useDeleteDatasetsForGood = () =>
	useAtomCallback(
		useCallback(
			async (_get, set, datasetIds: readonly string[]): Promise<DeleteDatasetsResult> => {
				const result: DeleteDatasetsResult = {
					deleted: [],
					inUse: [],
					changed: [],
					untagged: [],
					unchecked: [],
					failed: [],
				}
				if (datasetIds.length === 0) return result
				const outcomes = await set(deleteDatasetsAtom, datasetIds)
				for (const id of datasetIds) {
					const outcome = outcomes[id]
					if (outcome === "deleted") result.deleted.push(id)
					else if (outcome === "in-use") result.inUse.push(id)
					else if (outcome === "changed") result.changed.push(id)
					else if (outcome === "untagged") result.untagged.push(id)
					else if (outcome === "unchecked") result.unchecked.push(id)
					else result.failed.push(id)
				}
				return result
			},
			[]
		)
	)

/** A copy of a data set that is a data set of its own: a new id, new
 *  version ids (so nothing pinned to the original's versions resolves to
 *  the copy), the whole version history, and "(copy)" on the name. It is
 *  not marked as made from the original — it is the same data, not a change
 *  to it — though a copy of a data set forked in the past keeps that one's
 *  own source (`derivedFrom`).
 *
 *  Every version of the copy is one it is CREATED with, so none is
 *  `scoped`: no visual lists the copy's new ids, and a scoped version is
 *  held only by visuals that list it — kept scoped, a visual started from
 *  the copy would hold none of them but the fallback
 *  (`lib/visualDataVersions.ts`). */
export const duplicateDataset = (source: Dataset, now: number): Dataset => {
	const versionIds = new Map(
		source.versions.map((v) => [v.id, newDatasetVersionId()])
	)
	const renamed = (id: string) => versionIds.get(id) ?? id
	return withFreshContentHash({
		...source,
		id: newDatasetId(),
		name: `${source.name} (copy)`,
		createdAt: now,
		latestVersionId: renamed(source.latestVersionId),
		versions: source.versions.map(({ scoped: _scoped, ...v }) => ({
			...v,
			id: renamed(v.id),
			...(v.editedFrom !== undefined ? { editedFrom: renamed(v.editedFrom) } : {}),
		})),
	})
}

/** Duplicate data sets into `folderId` (null = no folder). This is how a
 *  stock data set becomes the user's: the copy is an ordinary data set that
 *  files, edits and trashes like any other. Resolves the number copied; a
 *  data set whose rows can't be read is skipped. */
export const useDuplicateDatasets = () =>
	useAtomCallback(
		useCallback(
			async (
				get,
				set,
				datasetIds: readonly string[],
				folderId: string | null
			): Promise<number> => {
				const copies: Dataset[] = []
				for (const id of datasetIds) {
					const body = await getDatasetBody(get, id).catch(() => null)
					if (body) copies.push(duplicateDataset(body, Date.now()))
				}
				if (copies.length === 0) return 0
				// A failed save is flagged for the page's banner, whose Try
				// again saves the copies again; nothing waits on it here.
				void set(addNewDatasetsAtom, copies).catch(() => undefined)
				if (folderId !== null) {
					void set(dataFoldersAtom, (prev) =>
						moveDatasetsToFolder(
							prev,
							copies.map((c) => c.id),
							folderId
						)
					)
				}
				return copies.length
			},
			[]
		)
	)

/** What deleting versions came to. */
export type DeleteVersionsResult =
	/** Stored without them: `ids` are gone for good (none when nothing
	 *  could go). */
	| { outcome: "deleted"; ids: string[] }
	/** The store refused: a visualization or a published copy uses one of
	 *  them now. It knows every saved chart, this tab only the ones it
	 *  loaded, so the use may be one this tab cannot show. Nothing was
	 *  deleted, and the data set in memory is the stored one again. */
	| { outcome: "in-use" }
	/** The store refused because it cannot check right now what uses
	 *  them: the data set's list of versions is not stored (a save was cut
	 *  off), and a visualization with no list of its own is on it. Nothing
	 *  was deleted; a reload repairs the list. */
	| { outcome: "unchecked" }
	/** Gone in this tab but not saved (the server could not be reached, or
	 *  others kept saving the data set): `DatasetSaveBanner` says so and
	 *  offers to try again. */
	| { outcome: "not-saved"; ids: string[] }
	/** Someone else deleted the whole data set meanwhile: there is nothing
	 *  to delete from, and it has left this tab (`DatasetSaveBanner` says
	 *  so). */
	| { outcome: "gone" }

/** Delete stored versions of a data set for good — the Data tab's cleanup
 *  of versions no visualization holds. Every guard is checked again against
 *  the store as it is NOW (a visual may have picked a version up since the
 *  button was drawn): only versions nothing holds go
 *  (`lib/versionUsage.ts`), the data set always keeps one, and nothing goes
 *  while the visuals list isn't authoritative yet. The data set is rewritten
 *  through `mutateDatasetBodyAtom` (`withoutDatasetVersions`), whose save
 *  removes the versions' stored rows in both storage modes. Waits for the
 *  store's answer, since on a shared store it may refuse (see
 *  {@link DeleteVersionsResult}); rejects when the data set's rows can't be
 *  loaded. */
export const useDeleteDatasetVersions = () =>
	useAtomCallback(
		useCallback(
			async (
				get,
				set,
				datasetId: string,
				versionIds: readonly string[]
			): Promise<DeleteVersionsResult> => {
				const none: DeleteVersionsResult = { outcome: "deleted", ids: [] }
				if (!get(visualsHydratedAtom)) return none
				const meta = get(datasetIndexAtom)[datasetId]
				if (!meta) return none
				const usage = datasetVersionUsage(
					meta,
					get(visualsAtom),
					get(embedInstancesAtom),
					get(editorDraftRefAtom)
				)
				const { ids } = deletableVersionIds(meta, usage, versionIds)
				if (ids.length === 0) return none
				let deleted: string[] = []
				// Whether the change was made in memory: a rejection before it
				// is a failed load, after it a save that did not land.
				let made = false
				try {
					const found = await set(
						mutateDatasetBodyAtom,
						datasetId,
						(d) => {
							made = true
							const next = withoutDatasetVersions(d, ids)
							const kept = new Set(next.versions.map((v) => v.id))
							deleted = d.versions.map((v) => v.id).filter((id) => !kept.has(id))
							return next
						},
						{ stored: true }
					)
					return found ? { outcome: "deleted", ids: deleted } : none
				} catch (error) {
					if (error instanceof DatasetUncheckedError) return { outcome: "unchecked" }
					if (error instanceof DatasetInUseError) return { outcome: "in-use" }
					if (error instanceof DatasetGoneError) return { outcome: "gone" }
					if (made) return { outcome: "not-saved", ids: deleted }
					throw error
				}
			},
			[]
		)
	)

/** Download data sets as CSV, each one's latest version. One data set goes
 *  through the Save-as dialog like the preview's download; several land in
 *  the downloads folder as one file each (a same-named pair gets " (2)").
 *  Rejects when a data set's rows can't be read. */
export const useDownloadDatasets = () =>
	useAtomCallback(
		useCallback(async (get, _set, datasetIds: readonly string[]): Promise<void> => {
			const views = []
			for (const id of datasetIds) {
				const body = await getDatasetBody(get, id)
				const view = resolveDatasetView(body ?? undefined, null)
				if (!view || !body) throw new Error("a data set could not be read")
				const imported =
					body.versions.find((v) => v.id === view.versionId)?.editedFrom ===
					undefined
				views.push({ view, imported })
			}
			if (views.length === 1) {
				await downloadDatasetCsv(views[0].view, { imported: views[0].imported })
				return
			}
			const taken = new Map<string, number>()
			for (const { view, imported } of views) {
				const name = datasetCsvFilename(view, { imported })
				const n = (taken.get(name) ?? 0) + 1
				taken.set(name, n)
				const filename = n === 1 ? name : name.replace(/\.csv$/i, ` (${n}).csv`)
				downloadBlob(
					new Blob([CSV_BOM, datasetViewToCsv(view)], {
						type: "text/csv;charset=utf-8",
					}),
					filename
				)
			}
		}, [])
	)

export type LibraryUploadResult =
	| { ok: true; datasetId: string; name: string; warning?: string }
	/** The same file under the same name is already in the library. */
	| { ok: false; duplicateOf: string; name: string }
	/** The file's rows are already stored, as this version of a listed data
	 *  set (any name). Nothing was stored; the caller may ask again with
	 *  `storeCopy`. */
	| { ok: false; storedAs: StoredCopyRef; name: string }
	| { ok: false; error: string; name: string }

/** Upload a CSV straight into the library, into `folderId` (null = no
 *  folder) — the Data tab's upload, with no visualization involved: the
 *  editor's draft and its bound data set are left alone. The same size gate,
 *  parse and type inference as the editor's upload
 *  (`store/useCreateNewDataset.ts`), and the same dedupe: a file whose name
 *  and contents match a listed data set is not stored twice. A file whose
 *  rows are already a version of a listed data set under ANY name
 *  (`lib/storedCopy.ts`) is held back too, as `storedAs`, unless
 *  `storeCopy` says to store it regardless — the user's "upload anyway".
 *  `listed` is what the Data tab shows — a twin sitting in the trash
 *  doesn't count. */
export const useUploadDatasetToLibrary = () =>
	useAtomCallback(
		useCallback(
			async (
				get,
				set,
				file: File,
				folderId: string | null,
				listed: Record<string, DatasetMeta>,
				{ storeCopy = false }: { storeCopy?: boolean } = {}
			): Promise<LibraryUploadResult> => {
				const name = file.name.replace(/\.csv$/i, "")
				if (datasetSizeIssue(file.size) === "reject")
					return { ok: false, error: datasetRejectMessage(file.size), name }
				let candidate: Dataset
				try {
					const { fieldNames, rows } = await parseCsvFile(file)
					if (fieldNames.length === 0 || rows.length === 0)
						return {
							ok: false,
							error: "needs a header row and at least one data row.",
							name,
						}
					candidate = newDatasetRecord(
						name,
						file.name,
						inferFields(fieldNames, rows),
						rows
					)
				} catch (error) {
					return {
						ok: false,
						error: error instanceof Error ? error.message : "couldn't be read as CSV.",
						name,
					}
				}
				const hashMatch = findDuplicateByHash(listed, candidate)
				if (hashMatch) {
					const body = await getDatasetBody(get, hashMatch).catch(() => null)
					// Unreadable counts as a match: storing a probable copy is what
					// dedupe exists to prevent (as in the editor's upload).
					if (!body || datasetsEqual(body, candidate))
						return { ok: false, duplicateOf: hashMatch, name }
				}
				if (!storeCopy) {
					const storedAs = await findStoredCopy(
						listed,
						{ fields: candidate.fields, rows: candidate.versions[0].rows },
						{
							rowsInMemory: ({ datasetId, versionId }) =>
								get(loadedDatasetsAtom)[datasetId]?.versions.find(
									(v) => v.id === versionId
								)?.rows,
							loadRows: ({ datasetId, versionId }) =>
								getStorageAdapter().loadDatasetVersion(datasetId, versionId),
						}
					)
					if (storedAs)
						return {
							ok: false,
							storedAs: {
								datasetId: storedAs.datasetId,
								versionId: storedAs.versionId,
							},
							name,
						}
				}
				// A failed save is flagged for the page's banner, whose Try
				// again saves it again; nothing waits on it here.
				void set(addNewDatasetsAtom, [candidate]).catch(() => undefined)
				if (folderId !== null) {
					void set(dataFoldersAtom, (prev) =>
						moveDatasetsToFolder(prev, [candidate.id], folderId)
					)
				}
				const warnings = [
					datasetSizeIssue(file.size) === "warn"
						? datasetWarnMessage(file.size)
						: null,
					datasetPerformanceWarning(candidate.fields, candidate.versions[0].rows),
				].filter((w): w is string => w !== null)
				return {
					ok: true,
					datasetId: candidate.id,
					name,
					...(warnings.length > 0 ? { warning: warnings.join(" ") } : {}),
				}
			},
			[]
		)
	)
