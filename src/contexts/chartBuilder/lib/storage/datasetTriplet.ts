/** The dataset write sequence, parameterized by the caller's request
 *  function: the ONE implementation shared by the HTTP storage adapter
 *  (httpAdapter.ts) and any outside program (an MCP client), so the order and
 *  headers below can't drift between the editor and a program writing
 *  through the same API.
 *
 *  Order, load-bearing:
 *   1. DELETE each version the save removes, a few at a time, each naming
 *      the save (`x-vis-save`: an id this module mints for every save).
 *      This only asks: the server refuses a version a chart or a published
 *      copy still uses (423), or one it cannot check (424: the data set's
 *      metadata is missing and a chart with no list is on it), and
 *      otherwise accepts the removal under that save and deletes nothing
 *      yet. First, so a refusal stops the save before anything has been
 *      replaced.
 *   2. The whole body (old clients and the export path read that file),
 *      naming the same save and how many removals it asked for
 *      (`x-vis-removal-count`): two short headers however many versions it
 *      removes. The server checks those removals, this save's and no one
 *      else's, again, and refuses this too (423) if a chart took one up in
 *      between; removals it no longer holds in full (lapsed after ten
 *      minutes, or lost in a restart) are a 412.
 *   3. PUT the rows of each version that changed, a few at a time.
 *   4. The metadata LAST — a crash or a failed version write (which throws
 *      past the meta write) then reads as un-hydrated, repaired on the next
 *      boot, never as fresh-meta-over-stale-versions. Its write is where
 *      the server deletes the rows of the versions it no longer lists, so
 *      a save stopped before here has deleted no rows.
 *
 *  Every request names the stored body the save was made from. The server
 *  refuses any write to a STORED data set that carries no `If-Match` (428)
 *  or whose tag is no longer the stored body's (412), with nothing written:
 *   - steps 1 and 2 carry `baseTag`: the `ETag` of the `GET
 *     /api/datasets/<id>` this copy came from, or what the last save here
 *     returned. Omit it only for a data set that is not stored yet.
 *   - the body PUT answers with the new body's tag, which steps 3 and 4
 *     carry, so neither lands over a body someone else has since written.
 *  After a refusal before the body landed: read the data set again, make
 *  the change again on that copy, save again (a new save, a new save id).
 *  Making it again must not add what is already there (a body whose answer
 *  was lost may have landed), and the server refuses metadata that lists a
 *  version id twice. After the body landed (`onBodyStored`), the change is
 *  stored: finish the rows and metadata under that body's tag, and a 412
 *  there means someone saved over it since, from it — never make the change
 *  again on their copy. */

import { stringifyJsonDangerous } from "../../../../lib/json"
import { datasetMetaFrom } from "../datasetMeta"
import type { Dataset, DatasetMeta } from "../types"
import { deleteRemovedVersions, putChangedVersions } from "./syncDatasetVersions"

/** What a write's answer carries that the sequence needs: the response's
 *  `ETag` (`etag`, with any `W/` prefix removed). */
export type StorageAnswer = { etag?: string | null }

/** One write to `/api/<collection>/<id>`. The caller's implementation owns
 *  the content-version header and the failure policy. It resolves what the
 *  answer carries (`StorageAnswer`); a bare string is taken as the `ETag`.
 *  An implementation that resolves no tag cannot save a stored data set:
 *  the version rows and metadata that follow the body would name no copy,
 *  and be refused. It must pass the headers it is given as they are: the
 *  save id ties a save's removals to its body. */
export type StorageRequest = (
	method: "PUT" | "DELETE",
	collection: string,
	id: string,
	body?: string,
	headers?: Record<string, string>
) => Promise<StorageAnswer | string | null | undefined | void>

const answerOf = (answer: StorageAnswer | string | null | undefined | void): StorageAnswer =>
	typeof answer === "string" ? { etag: answer } : (answer ?? {})

const ifMatch = (tag: string | null | undefined): Record<string, string> =>
	tag ? { "if-match": tag } : {}

const JSON_HEADERS = { "content-type": "application/json" }

/** The header naming the save, on each of its version DELETEs and on its
 *  body PUT: the server groups the removals a save asked for under it. */
export const SAVE_HEADER = "x-vis-save"

/** The header on the body PUT saying how many versions its save asked to
 *  remove: the server refuses the body (412) unless it holds that many
 *  accepted removals for the save. */
export const REMOVAL_COUNT_HEADER = "x-vis-removal-count"

/** A save's id: 32 hex digits, fresh for every save, known only to the
 *  client making it, so no one else's body is ever checked against its
 *  removals. */
export const newSaveId = (): string =>
	// eslint-disable-next-line no-restricted-globals -- one random id per save, in a module that runs in browsers and in Node programs alike
	Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(
		""
	)

/** What a body PUT says of the removals its save asked for. */
export type SaveRemovals = { saveId: string; count: number }

/** The whole body. The header tells the server this client manages the
 *  per-version bodies itself (the PUTs/DELETEs that follow this write).
 *  Without it — a body PUT from the previous bundle during a rolling
 *  deploy — the server purges the stored per-version rows, because they
 *  describe the PREVIOUS body. With `baseTag`, lands only over the stored
 *  body at that tag. `removals` names this save and how many versions its
 *  DELETEs asked to remove: the server checks those removals, and only
 *  those, again before it writes the body. Resolves the new body's tag,
 *  null when the server names none. */
export const putDatasetBody = async (
	request: StorageRequest,
	id: string,
	serialized: string,
	baseTag?: string | null,
	removals?: SaveRemovals
): Promise<string | null> =>
	answerOf(
		await request("PUT", "datasets", id, serialized, {
			...JSON_HEADERS,
			"x-vis-versions-managed": "1",
			...ifMatch(baseTag),
			...(removals && removals.count > 0
				? {
						[SAVE_HEADER]: removals.saveId,
						[REMOVAL_COUNT_HEADER]: String(removals.count),
					}
				: {}),
		})
	).etag ?? null

/** One dataset's derived metadata, through the sub-resource route. With
 *  `bodyTag` (the tag of the stored body it was derived from), lands only
 *  while that body is still the stored one. */
export const putDatasetMeta = async (
	request: StorageRequest,
	id: string,
	meta: DatasetMeta,
	bodyTag?: string | null
): Promise<void> => {
	await request(
		"PUT",
		`datasets/${encodeURIComponent(id)}`,
		"meta",
		stringifyJsonDangerous(meta as never),
		{ ...JSON_HEADERS, ...ifMatch(bodyTag) }
	)
}

const versionsOf = (id: string): string => `datasets/${encodeURIComponent(id)}/versions`

/** Ask the server to remove each version in `priorVersionIds` that
 *  `dataset` no longer has, under `baseTag`, as part of save `saveId`: the
 *  removal is accepted under that save, and the rows go with the metadata
 *  write. Resolves how many versions it asked to remove, for this save's
 *  body PUT to say. Throws on failure; a 423 means a chart or published
 *  copy still uses one (a 424, that the server cannot check right now),
 *  and nothing else of the save must follow. */
export const deleteRemovedVersionsVia = async (
	request: StorageRequest,
	dataset: Dataset,
	priorVersionIds: Iterable<string> | undefined,
	written: Map<string, WeakRef<object>>,
	baseTag: string | null | undefined,
	saveId: string
): Promise<number> => {
	let count = 0
	await deleteRemovedVersions(
		dataset,
		priorVersionIds,
		async (versionId) => {
			await request("DELETE", versionsOf(dataset.id), versionId, undefined, {
				...ifMatch(baseTag),
				[SAVE_HEADER]: saveId,
			})
			count++
		},
		written
	)
	return count
}

/** PUT each version whose rows changed since `written` last recorded them,
 *  under `bodyTag` (the tag of the stored body they belong to). Throws on
 *  failure. */
export const putChangedVersionsVia = (
	request: StorageRequest,
	dataset: Dataset,
	written: Map<string, WeakRef<object>>,
	bodyTag?: string | null
): Promise<void> =>
	putChangedVersions(
		dataset,
		async (version) => {
			await request(
				"PUT",
				versionsOf(dataset.id),
				version.id,
				stringifyJsonDangerous(version as never),
				{ ...JSON_HEADERS, ...ifMatch(bodyTag) }
			)
			return true
		},
		written
	)

/** What a save needs to know about the copy it is replacing. */
export type DatasetSaveBase = {
	/** The tag of the stored body this save was made from; omit only for a
	 *  data set that is not stored yet. */
	baseTag?: string | null
	/** The version ids the stored copy holds, so the ones this save removes
	 *  can be deleted. */
	priorVersionIds?: Iterable<string>
	/** The rows arrays already stored, per `<datasetId>:<versionId>` (see
	 *  `syncDatasetVersions`). A fresh map re-sends every version. */
	written?: Map<string, WeakRef<object>>
	/** Called with the new body's tag as soon as the body has landed, before
	 *  the version rows and metadata follow: the stored body is this save's
	 *  from that moment, even if a later step fails. */
	onBodyStored?: (tag: string | null) => void
}

/** One whole save, in the order the module header gives. Resolves the tag
 *  of the body just written (the next save's `baseTag`), null when the
 *  server names none. */
export const writeDatasetTriplet = async (
	request: StorageRequest,
	dataset: Dataset,
	serialized: string,
	base: DatasetSaveBase = {}
): Promise<string | null> => {
	const written = base.written ?? new Map<string, WeakRef<object>>()
	const saveId = newSaveId()
	const count = await deleteRemovedVersionsVia(
		request,
		dataset,
		base.priorVersionIds,
		written,
		base.baseTag,
		saveId
	)
	const tag = await putDatasetBody(request, dataset.id, serialized, base.baseTag, {
		saveId,
		count,
	})
	base.onBodyStored?.(tag)
	await putChangedVersionsVia(request, dataset, written, tag)
	await putDatasetMeta(request, dataset.id, datasetMetaFrom(dataset), tag)
	return tag
}
