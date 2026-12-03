import { useAtomCallback } from "jotai/utils"
import { useCallback } from "react"
import {
	FILTERED_DATA_FILENAME,
	UNFILTERED_DATA_FILENAME,
	filterRows,
	type FieldFilter,
} from "../lib/columnFilter"
import {
	EDITED_DATA_FILENAME,
	planEditedFields,
	type PlanOptions,
} from "../lib/datasetEdits"
import { datasetRejectMessage, datasetSizeIssue } from "../lib/datasetLimits"
import { storedFields } from "../lib/materializeTransforms"
import { resolveDatasetView } from "../lib/resolveDatasetVersion"
import type { DatasetView } from "../lib/types"

import { currentDatasetIdAtom, getDatasetBody } from "./atoms"
import { commitDatasetVersion, type CommitOptions } from "./commitDatasetVersion"
import { parsePastedData } from "./useCreateNewDataset"
import { currentRawDatasetViewAtom } from "./useCurrentDatasetView"

export type EditDataResult =
	| {
			ok: true
			datasetId: string
			/** The version the save ends on — the filtered one when filters
			 *  were saved on top of the edit. */
			versionId: string
			/** The hand-edited version, when the save made one (not for a
			 *  save of filters alone): the NEW DATA another visualization may
			 *  be offered (`store/dataOffer.ts`). */
			editedVersionId?: string
	  }
	| { ok: false; error: string }

/** How `planEditedFields` matches the Edit dialog's columns. Every edit
 *  appends a version, and the versions before it keep the columns they had
 *  (`lib/versionFields.ts`), so a column deleted in the dialog leaves the
 *  field list — the new version simply doesn't have it — while a matched
 *  field keeps its stored type: a stray text cell doesn't retype a column
 *  the other versions share (the type is changed under Fields). */
export const EDIT_PLAN_OPTIONS: PlanOptions = { keepDropped: false, keepTypes: true }

/** What the Edit dialog saves beyond the text. */
export type EditSaveOptions = {
	/** The view edited, when it isn't the version the editor draws — a
	 *  filtered version reopened over the rows it was filtered from, or the
	 *  library's Data tab's version (with `detached`). */
	source?: DatasetView
	/** The library's Data tab: the versions made join no visual's list. */
	detached?: boolean
	/** The columns' filters (`gridFieldFilters`), saved as a version of
	 *  their own on top of the hand edits. */
	filters?: FieldFilter[]
	/** False when the text is the data as opened — only the filters are
	 *  saved, and no hand-edited version is made. */
	edited?: boolean
	/** True when the grid was a filtered version reopened over the rows it
	 *  was filtered from (`source` is that source version) and every filter
	 *  has been taken off: with no hand edit to carry them, the full rows
	 *  are saved as a version of their own. */
	unfilter?: boolean
	/** Which column of the version shown each column of the text is, in
	 *  order (`gridColumnOrigins`), so a renamed column is matched by what
	 *  it was, not by name. Omitted = matched by name and position. */
	origins?: ReadonlyArray<string | null>
}

/** Save the Edit dialog's text as the data the visualization draws: a new
 *  data version, appended through `commitDatasetVersion` for the open
 *  visual (or, `detached`, for none). The edited rows are stored as typed,
 *  keyed by the edited headers; a changed header is a variable rename the
 *  field remembers (`sourceNames`), and the plan's renames ride along so the
 *  editor's atoms and every visual on the data set follow it.
 *
 *  Filters are saved as a SECOND version made from the edited one: the
 *  hand edit keeps every row (so its changed cells stay outlined against
 *  the import), and the filtered version on top records the filters
 *  (`transform.filter`) and holds the rows they keep — a function of the
 *  data, which a later import of fresher data re-runs.
 *
 *  A filtered version reopens over the rows it was filtered FROM, with its
 *  filters set (`EditDataModal`); `source` is then that version, so what is
 *  saved — the edits, the changed filters, or the full rows when the
 *  filters were taken off — is made from it, not from the filtered rows.
 *  It is still the open visual's change: its versions join its list. */
export const useSaveEditedData = () =>
	useAtomCallback(
		useCallback(
			async (
				get,
				set,
				text: string,
				{
					source,
					detached = false,
					filters = [],
					edited = true,
					unfilter = false,
					origins,
				}: EditSaveOptions = {}
			): Promise<EditDataResult> => {
				if (!edited && filters.length === 0 && !unfilter)
					return { ok: false, error: "Nothing has changed." }
				const bytes = new TextEncoder().encode(text).byteLength
				if (datasetSizeIssue(bytes) === "reject")
					return { ok: false, error: datasetRejectMessage(bytes) }
				const datasetId = source?.id ?? get(currentDatasetIdAtom)
				const view = source ?? get(currentRawDatasetViewAtom)
				if (!datasetId || !view)
					return { ok: false, error: "No data set is loaded." }

				let parsed
				try {
					parsed = parsePastedData(text)
				} catch (error) {
					return {
						ok: false,
						error:
							error instanceof Error
								? error.message
								: "Couldn't parse the edited data.",
					}
				}

				// Planned against the columns of the version SHOWN (what the grid
				// held), stripped of their view-time annotations.
				const plan = planEditedFields(
					storedFields(view.fields),
					parsed.fields,
					EDIT_PLAN_OPTIONS,
					origins
				)
				// The version the filters read, and where their version lands:
				// the version shown when nothing else changed, else the hand
				// edit about to be saved.
				let base: DatasetView | undefined = view
				let options: CommitOptions = {
					detached,
					...(source ? { from: { datasetId: source.id, versionId: source.versionId } } : {}),
				}
				if (!edited && filters.length === 0)
					return commitDatasetVersion(
						get,
						set,
						{
							fields: storedFields(view.fields),
							rows: view.rows,
							filename: UNFILTERED_DATA_FILENAME,
							transform: { filter: [] },
						},
						options
					)
				let saved: EditDataResult | null = null
				if (edited) {
					const committed = await commitDatasetVersion(
						get,
						set,
						{
							fields: plan.fields,
							rows: parsed.rows,
							filename: EDITED_DATA_FILENAME,
							renames: plan.renames,
						},
						options
					)
					if (!committed.ok) return committed
					saved = { ...committed, editedVersionId: committed.versionId }
					if (filters.length === 0) return saved
					// The filters read the hand edit just saved — by its id, not
					// "the data set's latest".
					const body = await getDatasetBody(get, committed.datasetId).catch(() => null)
					base = resolveDatasetView(body ?? undefined, committed.versionId)
					if (base)
						options = {
							detached,
							from: { datasetId: committed.datasetId, versionId: base.versionId },
						}
				}
				const present = new Set(base?.fields.map((f) => f.name))
				const usable = filters.filter((f) => present.has(f.field))
				if (!base || usable.length === 0)
					return (
						saved ?? { ok: false, error: "The filtered columns are no longer in the data." }
					)
				const filtered = await commitDatasetVersion(
					get,
					set,
					{
						fields: storedFields(base.fields),
						rows: filterRows(base.rows, usable),
						filename: FILTERED_DATA_FILENAME,
						transform: { filter: usable },
					},
					options
				)
				if (!filtered.ok && saved)
					return {
						ok: false,
						error: `Your edits were saved, but the filters were not. ${filtered.error}`,
					}
				if (!filtered.ok) return filtered
				return saved?.ok && saved.editedVersionId
					? { ...filtered, editedVersionId: saved.editedVersionId }
					: filtered
			},
			[]
		)
	)
