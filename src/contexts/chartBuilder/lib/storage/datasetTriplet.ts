/** The dataset write triplet, parameterized by the caller's request
 *  function: the ONE implementation shared by the HTTP storage adapter
 *  (httpAdapter.ts) and any outside program (an MCP client), so the order and
 *  headers below can't drift between the editor and a program writing
 *  through the same API.
 *
 *  Order, load-bearing: the whole body (old clients and the export path read
 *  that file), the per-version sync, and the metadata LAST — a crash or a
 *  failed version sync (which throws past the meta write) then reads as
 *  un-hydrated, repaired on the next boot, never as
 *  fresh-meta-over-stale-versions.
 *
 *  Conditional, so a writer holding an older copy can't overwrite a newer
 *  one: pass the entity tag of the stored body the save was made from
 *  (`baseTag` — the `ETag` of `GET /api/datasets/<id>`, or what the last
 *  save here returned) and the body lands only over that body. The server
 *  answers the body PUT with the new body's tag, which the meta PUT then
 *  names, so metadata never lands over a body someone else has since
 *  replaced. A refused write is a 412 with nothing written: read the data
 *  set again, make the change again on that copy, save again. */

import { stringifyJsonDangerous } from "../../../../lib/json"
import { datasetMetaFrom } from "../datasetMeta"
import type { Dataset, DatasetMeta } from "../types"
import { syncDatasetVersions } from "./syncDatasetVersions"

/** One write to `/api/<collection>/<id>`. The caller's implementation owns
 *  the content-version header and the failure policy. It resolves the
 *  response's `ETag` header when there is one; an implementation that
 *  resolves nothing still works, its saves are just not conditional past
 *  the body write. */
export type StorageRequest = (
	method: "PUT" | "DELETE",
	collection: string,
	id: string,
	body?: string,
	headers?: Record<string, string>
) => Promise<string | null | undefined | void>

const ifMatch = (tag: string | null | undefined): Record<string, string> =>
	tag ? { "if-match": tag } : {}

const JSON_HEADERS = { "content-type": "application/json" }

/** The whole body. The header tells the server this client manages the
 *  per-version bodies itself (the PUTs/DELETEs that follow this write).
 *  Without it — a body PUT from the previous bundle during a rolling
 *  deploy — the server purges the stored per-version rows, because they
 *  describe the PREVIOUS body. With `baseTag`, lands only over the stored
 *  body at that tag. Resolves the new body's tag, null when the server
 *  names none. */
export const putDatasetBody = async (
	request: StorageRequest,
	id: string,
	serialized: string,
	baseTag?: string | null
): Promise<string | null> =>
	(await request("PUT", "datasets", id, serialized, {
		...JSON_HEADERS,
		"x-vis-versions-managed": "1",
		...ifMatch(baseTag),
	})) ?? null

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

/** The per-version sync (`syncDatasetVersions`) wired to the API: PUT each
 *  version whose rows changed, DELETE the versions in `priorVersionIds`
 *  that no longer exist. Throws on failure. */
export const syncDatasetVersionsVia = (
	request: StorageRequest,
	dataset: Dataset,
	priorVersionIds: Iterable<string> | undefined,
	written: Map<string, WeakRef<object>>
): Promise<void> => {
	const versions = `datasets/${encodeURIComponent(dataset.id)}/versions`
	return syncDatasetVersions(
		dataset,
		priorVersionIds,
		{
			putVersion: async (version) => {
				await request(
					"PUT",
					versions,
					version.id,
					stringifyJsonDangerous(version as never),
					JSON_HEADERS
				)
				return true
			},
			deleteVersion: async (versionId) => {
				await request("DELETE", versions, versionId)
			},
		},
		written
	)
}

/** Body, then `splitVersions`, then meta. With `baseTag`, only over the
 *  stored body at that tag. Resolves the tag of the body just written (the
 *  next save's `baseTag`), null when the server names none. */
export const writeDatasetTriplet = async (
	request: StorageRequest,
	dataset: Dataset,
	serialized: string,
	splitVersions: (dataset: Dataset) => Promise<void>,
	baseTag?: string | null
): Promise<string | null> => {
	const tag = await putDatasetBody(request, dataset.id, serialized, baseTag)
	await splitVersions(dataset)
	await putDatasetMeta(request, dataset.id, datasetMetaFrom(dataset), tag)
	return tag
}
