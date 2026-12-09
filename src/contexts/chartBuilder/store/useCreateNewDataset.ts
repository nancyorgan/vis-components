import { useAtomCallback } from "jotai/utils"
import { useCallback } from "react"
import { datasetsEqual, findDuplicateByHash } from "../lib/datasetDedupe"
import {
	inferFields,
	newDatasetRecord,
	PASTED_DATA_FILENAME,
} from "../lib/datasetFromRows"
import {
	datasetPerformanceWarning,
	datasetRejectMessage,
	datasetSizeIssue,
	datasetWarnMessage,
} from "../lib/datasetLimits"
import { parseCsvFile, parseCsvText } from "../lib/parseCsv"
import type { ParsedUpload } from "../lib/types"

import {
	addNewDatasetsAtom,
	datasetIndexAtom,
	currentVisualIdAtom,
	getDatasetBody,
	pendingUploadAtom,
} from "./atoms"
import { bindDatasetToDraft } from "./bindDatasetToDraft"
import { findStoredCopyOfUpload, storedCopyOfferAtom } from "./storedCopyOffer"

/** Thrown when an upload probably duplicates an existing dataset (same name,
 *  same content hash) but the stored body couldn't be loaded to confirm it.
 *  The name identifies the error to UI catch blocks, whose message is shown
 *  to the user verbatim (unlike arbitrary network errors). */
const datasetCompareError = (message: string): Error => {
	const error = new Error(message)
	error.name = "DatasetCompareError"
	return error
}

export type { ParsedUpload }

export {
	newDatasetId,
	newDatasetVersionId,
	PASTED_DATA_FILENAME,
} from "../lib/datasetFromRows"

/** Parse a CSV file into the shape consumed by `useCreateNewDataset`. */
const parseUpload = async (file: File): Promise<ParsedUpload> => {
	const { fieldNames, rows } = await parseCsvFile(file)
	return { filename: file.name, fields: inferFields(fieldNames, rows), rows }
}

/** Parse delimited text the user pasted (from a spreadsheet, a terminal, an
 *  email…) into the same shape a CSV upload produces. The delimiter is
 *  auto-detected — a spreadsheet copy arrives tab-separated, a CSV file's
 *  contents comma-separated — and the first row is always the header, as
 *  with a file. Throws on a malformed paste, or one with no data rows, with
 *  a message fit to show the user. */
export const parsePastedData = (text: string): ParsedUpload => {
	const trimmed = text.trim()
	if (trimmed === "") throw new Error("Paste a header row and at least one data row.")
	const { fieldNames, rows } = parseCsvText(trimmed)
	if (fieldNames.length === 0 || rows.length === 0) {
		throw new Error("Paste a header row and at least one data row.")
	}
	return {
		filename: PASTED_DATA_FILENAME,
		fields: inferFields(fieldNames, rows),
		rows,
	}
}

/** Create a brand new Dataset from a parsed upload, bind it to the current
 * editor (`bindDatasetToDraft`: a pending template draft snaps onto it,
 * anything else has its encodings reset), and clear any preview-version pin. Shared between
 * the sidebar Upload button and the drawer's drag-and-drop handler.
 * Returns the new dataset's id so callers can stash it in URL params before
 * navigating (avoids losing the binding to a downstream `useResetVisual`). */
export const useCreateNewDataset = () =>
	useAtomCallback(
		useCallback(async (get, set, parsed: ParsedUpload, name: string): Promise<string> => {
			const finalName = name.trim() || parsed.filename
			// The record a new data set is stored as (`lib/datasetFromRows`,
			// shared with the API path); it is also the dedupe candidate,
			// whose ids and timestamps the comparison ignores.
			const candidate = newDatasetRecord(
				finalName,
				parsed.filename,
				parsed.fields,
				parsed.rows
			)
			// Dedupe against the INDEX — the loaded-bodies map only holds what
			// this session opened, so checking it alone re-stored byte-identical
			// uploads after every reload. The hash match is then confirmed
			// against that one dataset's actual rows: a hash names a probable
			// duplicate, `datasetsEqual` proves it.
			const hashMatch = findDuplicateByHash(get(datasetIndexAtom), candidate)
			const matchedBody = hashMatch
				? await getDatasetBody(get, hashMatch).catch(() => null)
				: null
			const existingId =
				matchedBody && datasetsEqual(matchedBody, candidate)
					? matchedBody.id
					: null
			if (existingId) {
				// The body just loaded for the comparison is the one a pending
				// template snaps onto.
				bindDatasetToDraft(get, set, existingId, matchedBody)
				return existingId
			}
			if (hashMatch && !matchedBody) {
				// The hash hint named a probable duplicate — the same file under
				// the same name — but its body couldn't be loaded to confirm.
				// Storing a copy now is exactly what dedupe exists to prevent (and
				// a store that can't read is unlikely to write), so refuse and let
				// the user retry. A loaded body that merely DIFFERS falls through:
				// same-named data sets are allowed, the id is the identity.
				throw datasetCompareError(
					`A data set named "${finalName}" already exists and this upload ` +
						`couldn't be compared against it. Check your connection and try again.`
				)
			}
			// A failed save is flagged for the page's banner, whose Try again
			// saves it again; the draft binds to it at once either way.
			void set(addNewDatasetsAtom, [candidate]).catch(() => undefined)
			bindDatasetToDraft(get, set, candidate.id, candidate)
			return candidate.id
		}, [])
	)

export type UploadResult =
	| { ok: true; warning?: string }
	| { ok: false; error: string }

/** Common tail of every data-import path once the text is parsed: hand the
 *  upload to the Add-data prompt when a Visual is open (new version vs. new
 *  visualization is the user's call), otherwise create the data set on the
 *  spot — unless the library already stores those exact rows, in which case
 *  the user is offered that data set instead (`store/storedCopyOffer.ts`).
 *  The cost notes are advisory and can fire together: a modest import can
 *  still carry a column too wide to chart quickly. */
const useRouteParsedUpload = () => {
	const createNewDataset = useCreateNewDataset()
	return useAtomCallback(
		useCallback(
			async (
				get,
				set,
				parsed: ParsedUpload,
				name: string,
				bytes: number
			): Promise<UploadResult> => {
				const warnings = [
					datasetSizeIssue(bytes) === "warn" ? datasetWarnMessage(bytes) : null,
					datasetPerformanceWarning(parsed.fields, parsed.rows),
				].filter((w): w is string => w !== null)
				const warning = warnings.length > 0 ? warnings.join(" ") : undefined
				const visualId = get(currentVisualIdAtom)
				if (visualId) {
					set(pendingUploadAtom, parsed)
					return { ok: true, warning }
				}
				// Already in the data library (as a version of any data set,
				// under any name)? Then nothing is created here: the offer asks
				// whether to use the stored one, and carries the cost note so
				// the two dialogs don't open on top of each other.
				const match = await findStoredCopyOfUpload(get, parsed, name)
				if (match) {
					set(storedCopyOfferAtom, {
						parsed,
						name,
						match,
						startsNewVisualization: false,
						warning,
					})
					return { ok: true }
				}
				await createNewDataset(parsed, name)
				return { ok: true, warning }
			},
			[createNewDataset]
		)
	)
}

const importErrorMessage = (error: unknown, fallback: string): string =>
	error instanceof Error ? error.message : fallback

/** Top-level entry point for both the sidebar Upload button and the data-
 * drawer drag-and-drop. Parses the CSV, then either:
 *   - populates `pendingUploadAtom` so the shared upload-prompt modal can
 *     render and let the user choose "add a new version" vs "start a new
 *     visualization" — only when an existing Visual is currently open, OR
 *   - creates a new Dataset immediately (when no Visual is open — fresh
 *     editor or first upload).
 */
export const useHandleCsvUpload = () => {
	const routeParsedUpload = useRouteParsedUpload()
	return useCallback(
		async (file: File): Promise<UploadResult> => {
			// Size gate before any parsing: very large files are slow to
			// parse, render, and (in server mode) transfer — and the server
			// independently rejects bodies over the hard limit.
			if (datasetSizeIssue(file.size) === "reject") {
				return { ok: false, error: datasetRejectMessage(file.size) }
			}
			try {
				const parsed = await parseUpload(file)
				return await routeParsedUpload(
					parsed,
					file.name.replace(/\.csv$/i, ""),
					file.size
				)
			} catch (error) {
				return { ok: false, error: importErrorMessage(error, "Failed to parse CSV") }
			}
		},
		[routeParsedUpload]
	)
}

/** Byte size of pasted text, for the same size gate a file goes through. */
const pastedDataBytes = (text: string): number =>
	new TextEncoder().encode(text).byteLength

/** Entry point for the data tray's Paste data dialog: the pasted text goes
 * through the same gates and routing as a CSV file. `name` is the data set
 * name when no Visual is open (the dialog requires one); with a Visual open
 * the Add-data prompt collects the name itself on its "start a new
 * visualization" branch. */
export const useHandlePastedData = () => {
	const routeParsedUpload = useRouteParsedUpload()
	return useCallback(
		async (text: string, name: string): Promise<UploadResult> => {
			const bytes = pastedDataBytes(text)
			if (datasetSizeIssue(bytes) === "reject") {
				return { ok: false, error: datasetRejectMessage(bytes) }
			}
			try {
				const parsed = parsePastedData(text)
				return await routeParsedUpload(parsed, name, bytes)
			} catch (error) {
				return {
					ok: false,
					error: importErrorMessage(error, "Failed to parse the pasted data"),
				}
			}
		},
		[routeParsedUpload]
	)
}
