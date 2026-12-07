/** "This file is already in the data library" — the store side.
 *
 *  An upload, a dropped CSV or a paste that is about to become a NEW data
 *  set is first looked for among the versions the library already stores
 *  (`lib/storedCopy.ts`: narrowed on the index, confirmed against the rows).
 *  When it is found, nothing is created: the offer below is raised, and the
 *  root-level `StoredCopyOfferModal` asks whether to use the stored data set
 *  or store the upload as a new one anyway.
 *
 *  The older, silent reuse stays first in line: an upload under the same
 *  name as a data set whose whole content it matches is reused by
 *  `useCreateNewDataset` without a question, so this check stands down
 *  whenever that one applies. */

import { atom, type Getter } from "jotai"
import { useAtomCallback } from "jotai/utils"
import { useCallback } from "react"
import { trashedDatasetIds } from "../../library/lib/dataTrash"
import { findDuplicateByHash } from "../lib/datasetDedupe"
import { findStoredCopy, type StoredCopyRef } from "../lib/storedCopy"
import { getStorageAdapter } from "../lib/storage/registry"
import type { ParsedUpload } from "../lib/types"

import {
	dataFoldersAtom,
	datasetIndexAtom,
	loadedDatasetsAtom,
} from "./atoms"

export type StoredCopyMatch = StoredCopyRef & {
	/** The data set is in the Data trash: using it restores it first. */
	trashed: boolean
}

export type StoredCopyOffer = {
	/** The upload, kept so "upload anyway" can still store it. */
	parsed: ParsedUpload
	/** The name the new data set would get. */
	name: string
	match: StoredCopyMatch
	/** From the Add-data prompt's "Start a new visualization" branch: either
	 *  answer saves the open visualization and opens a fresh editor. False
	 *  for an upload into an editor with no visualization open, where the
	 *  answer binds the draft in place. */
	startsNewVisualization: boolean
	/** The upload's size / cost note, shown once the offer is answered
	 *  (two dialogs at once would bury one). */
	warning?: string
}

/** The offer on screen; null = none. Session-only. */
export const storedCopyOfferAtom = atom<StoredCopyOffer | null>(null)

/** The stored version `parsed` is an exact copy of, or null — including
 *  when the same-name whole-data-set reuse already covers this upload
 *  (`findDuplicateByHash`), which needs no question. Reads at most
 *  `STORED_COPY_LOAD_CAP` versions' rows from the store; a version that
 *  can't be read is passed over, so a failed read never blocks an upload. */
export const findStoredCopyOfUpload = async (
	get: Getter,
	parsed: ParsedUpload,
	name: string
): Promise<StoredCopyMatch | null> => {
	const index = get(datasetIndexAtom)
	const silentReuse = findDuplicateByHash(index, {
		name: name.trim() || parsed.filename,
		fields: parsed.fields,
		versions: [
			{ id: "candidate", filename: parsed.filename, rows: parsed.rows, createdAt: 0 },
		],
	})
	if (silentReuse !== null) return null
	const found = await findStoredCopy(index, parsed, {
		trashedIds: new Set(trashedDatasetIds(get(dataFoldersAtom))),
		rowsInMemory: ({ datasetId, versionId }) =>
			get(loadedDatasetsAtom)[datasetId]?.versions.find((v) => v.id === versionId)
				?.rows,
		loadRows: ({ datasetId, versionId }) =>
			getStorageAdapter().loadDatasetVersion(datasetId, versionId),
	})
	return found
		? { datasetId: found.datasetId, versionId: found.versionId, trashed: found.trashed }
		: null
}

export const useFindStoredCopyOfUpload = () =>
	useAtomCallback(
		useCallback(
			(get, _set, parsed: ParsedUpload, name: string) =>
				findStoredCopyOfUpload(get, parsed, name),
			[]
		)
	)
