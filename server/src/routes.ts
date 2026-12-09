/** The request handler: /alive, /api/*, and static fallback.
 *
 *  API semantics (mirrors the frontend's diffing HTTP storage adapter):
 *   - per-item PUT/DELETE; PUT is a full-item replace; DELETE of a missing
 *     id is a 204 no-op
 *   - collection GET returns everything (bodies included for datasets)
 *   - an embed instance's `publishedUrls` are stated by the server on every
 *     PUT (`withServerPublishedUrls`), so a stored link always names this
 *     deployment's publish host and the instance's own publish id
 *   - visuals are the one collection with a single-item read and
 *     conditional saves. GET /api/visuals/:id answers the stored visual
 *     (never its thumbnail) with a strong ETag: the sha256 of the stored
 *     body minus `thumbnail` and `thumbnailAt`, so identical bodies share a
 *     tag and a thumbnail upload never changes it. A PUT with
 *     `If-Match: "<tag>"` lands only over a stored visual at that tag, and
 *     `If-Match: *` only over an existing one; anything else is a 412 with
 *     nothing written (a weak `W/` tag never matches). The compare and the
 *     write are one synchronous step, so of two saves at one tag exactly one
 *     lands. A visual PUT without If-Match is last-write-wins. Every landed
 *     visual PUT answers 204 with the new body's ETag. Items other than
 *     visuals and datasets keep item-level last-write-wins with no ETags.
 *   - every write to a STORED dataset is conditional, so a session holding
 *     an older copy cannot overwrite a newer one (and so delete the
 *     versions it never saw). GET /api/datasets/:id answers the body with a
 *     strong ETag that every body write changes (GET /api/dataset-tags lists
 *     every dataset's, without opening a file) and says whether its metadata
 *     is stored (`x-vis-dataset-meta`). The body PUT, the meta PUT, each
 *     version PUT and DELETE, and the dataset DELETE must name in
 *     `If-Match: "<tag>"` the stored body the change was made from
 *     (`assertDatasetAt`): without the header 428, with any other tag 412,
 *     nothing written or deleted either way. A body PUT answers 204 with
 *     the new body's ETag. A dataset that is not stored needs no tag: a
 *     body PUT creates it. One dataset's requests run one at a time
 *     (`inDatasetTurn`), so of two saves at one tag exactly one lands. A
 *     delete of a version, or of the dataset, that a stored chart or a
 *     published copy uses is refused with 423 (`datasetUse.ts`). A version
 *     DELETE deletes nothing: it is accepted under the save it names
 *     (`x-vis-save`), and the body PUT of that save, naming it and how many
 *     removals it asked for (`x-vis-removal-count`), is refused with 423
 *     too if a chart took one of them up in between; the rows go with the
 *     metadata PUT that no longer lists the version.
 *     APPLICATION.md §2.4b has the rules.
 *   - a visual's thumbnail travels as a multipart PNG file
 *     (PUT /api/visuals/:id/thumbnail), never as base64 inside the JSON —
 *     the base64 run trips the WAF's SQL-injection rules in front of the
 *     hosted deployment. An inline `thumbnail` string is still accepted for
 *     a browser running the previous bundle. An optional
 *     `x-vis-thumbnail-at: <epoch ms>` header on that upload stamps the
 *     body's `thumbnailAt` in the same write (not part of the ETag). */

import { constants as bufferConstants } from "node:buffer"
import { createHash } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import { Readable } from "node:stream"
import { promisify } from "node:util"
import { createGunzip, createGzip, gzip } from "node:zlib"

import { createBodyGate, type BodyGate } from "./bodyGate.js"
import type { ServerConfig } from "./config.js"
import {
	clearDatasetVersionRows,
	datasetStamp,
	datasetVersionStamp,
	deleteBody,
	deleteDatasetRow,
	getBody,
	getDatasetMeta,
	listEmbedInstanceBodies,
	listVisualBodiesOnDataset,
	isContentVersionCollection,
	isJsonCollection,
	listContentVersions,
	listDatasetIds,
	listDatasetMeta,
	listDatasetStamps,
	listDatasetVersionIds,
	listEveryDatasetVersionId,
	listRows,
	setContentVersion,
	setVisualThumbnail,
	upsertBody,
	deleteDatasetVersionRow,
	upsertDatasetMeta,
	upsertDatasetRow,
	upsertDatasetVersionRow,
	type JsonCollection,
} from "./db.js"
import type { DatabaseSync } from "node:sqlite"
import {
	heldVersionIds,
	pinnedVersionIds,
	versionHolds,
	visualsOnDataset,
	type UseInstance,
	type UseVersion,
	type UseVisual,
} from "./datasetUse.js"
import {
	deleteDatasetFile,
	deleteDatasetVersionFile,
	isSafeId,
	readDatasetFile,
	readDatasetVersionFile,
	writeDatasetFile,
	writeDatasetVersionFile,
} from "./datasetFiles.js"
import {
	isEmbedPart,
	isPublishId,
	publishEmbedFiles,
	publishEmbedImage,
	publishEmbedVector,
	readEmbedTemplate,
	unpublishEmbedFiles,
	withServerPublishedUrls,
	type EmbedPart,
} from "./embedFiles.js"
import { prepareEmbedTemplate } from "./embedRuntimeFiles.js"
import { validatePublicPayload } from "./publicEmbed.js"
import { isSafeSvg } from "./svgCheck.js"
import { HttpError, readBody, sendEmpty, sendError, sendJson } from "./http.js"
import {
	requestUser,
	stampSaver,
	type AppUser,
	type IdentifyUser,
} from "./identity.js"
import {
	DATASET_BODY_CAP_BYTES,
	EMBED_BODY_CAP_BYTES,
	EMBED_IMAGE_BODY_CAP_BYTES,
	JSON_BODY_CAP_BYTES,
	LARGE_BODY_BUDGET_BYTES,
	LARGE_BODY_THRESHOLD_BYTES,
	THUMBNAIL_BODY_CAP_BYTES,
} from "./limits.js"
import { logError } from "./log.js"
import { multipartBoundary, parseMultipart } from "./multipart.js"
import { createPresenceTracker, type PresenceTracker } from "./presence.js"
import { setSecurityHeaders } from "./securityHeaders.js"
import { serveStatic } from "./staticFiles.js"

export type HandlerDeps = {
	config: ServerConfig
	db: DatabaseSync
	distDir: string
	/** Optional, from a host with its own sign-in: who a request is from.
	 *  With it, /api/config names the signed-in user, /api/presence tracks
	 *  who is in which editor, and a visual's `updatedBy` is stamped from it.
	 *  Without it (the standalone server) all three stay off. */
	identify?: IdentifyUser
	/** With `identify`: refuse every request `identify` can't name with a
	 *  plain 401 (no redirect, no page — the proxy in front owns sign-in).
	 *  `GET /alive` is exempt: liveness probes carry no identity. Set by
	 *  `VIS_AUTH_MODE=header`, where the sign-in proxy guarantees headers on
	 *  every request, so a bare one means the session lapsed. */
	requireUser?: boolean
	/** Admission for large bodies (bodyGate.ts): the data set and publish
	 *  routes wait here for room before they read. Defaults to the limits in
	 *  limits.ts; tests pass one with small numbers. */
	bodyGate?: BodyGate
	/** The clock accepted removals expire by (`AcceptedRemovals`). Defaults
	 *  to `Date.now`; tests pass their own. */
	now?: () => number
}

type ApiDeps = HandlerDeps & {
	presence: PresenceTracker
	gate: BodyGate
	datasetTurns: DatasetTurns
	removals: AcceptedRemovals
	lastBodyWrites: LastBodyWrites
	now: () => number
}

/** The end of each dataset's queue of body and meta writes. An entry is
 *  dropped once its queue drains. */
type DatasetTurns = Map<string, Promise<void>>

/** Version removals the server has accepted but not carried out, grouped
 *  by the save that asked for them. A client names each save with an id of
 *  its own making (`x-vis-save`, 32 hex digits, fresh for every save) on
 *  every version DELETE of that save and on its body PUT. A version DELETE
 *  only checks and records here, under (that save, the dataset, the body
 *  tag it was asked at); the body PUT of the SAME save names it again, with
 *  how many removals the save asked for (`x-vis-removal-count`), and those
 *  removals, and only those, are checked again in the dataset's turn before
 *  the body is written, because a chart may take a version up between the
 *  two requests (and the body's upload can take minutes). The rows go only
 *  with the metadata write that no longer lists the version. However many
 *  versions a save removes, its body PUT carries the same two short
 *  headers: one value per removed version did not fit in a request's
 *  headers past a few hundred (431).
 *
 *  A save's removals are used once: the body PUT that names the save takes
 *  them out as soon as the request arrives, whatever then becomes of that
 *  request. A group never claimed lapses `REMOVAL_LIFETIME_MS` after its
 *  first DELETE (swept on every version DELETE and body PUT), so a save
 *  that never sends its body (a closed tab, a body refused for its size)
 *  leaves nothing that could refuse anyone else's body; no other client
 *  knows the id, so no one else's body is checked against it. A body PUT
 *  that counts no removals is checked against none. One whose count the
 *  server cannot match — no group held for that save, or one of another
 *  data set or tag, or one holding fewer removals than counted (some
 *  lapsed, or a restart lost them) — is refused (412) with nothing
 *  written: its removals can no longer all be checked, so the client reads
 *  again and asks again.
 *
 *  In memory, like the turns. */
type AcceptedRemovals = Map<
	string,
	{ datasetId: string; tag: string; versionIds: Set<string>; expires: number }
>

/** How long a save's accepted removals wait for the body PUT that names
 *  that save. Counted from the first of its DELETEs to that request's
 *  arrival, not to the end of its upload. */
const REMOVAL_LIFETIME_MS = 10 * 60 * 1000

/** Drop every save's accepted removals that have lapsed. */
const sweepRemovals = (removals: AcceptedRemovals, now: number): void => {
	for (const [saveId, group] of removals) {
		if (group.expires <= now) removals.delete(saveId)
	}
}

/** The header naming the save a version DELETE belongs to, on each DELETE
 *  and on that save's body PUT; and the one on the body PUT saying how many
 *  versions that save asked to remove. */
const SAVE_HEADER = "x-vis-save"
const REMOVAL_COUNT_HEADER = "x-vis-removal-count"

/** A save id: what a client mints per save. Anything else is refused, so a
 *  header cannot grow the server's memory past one short key per save. */
const SAVE_ID = /^[0-9a-f]{32}$/

/** The save a request names (`x-vis-save`), null when it names none;
 *  400 for one that is not a save id. */
const saveIdOf = (req: IncomingMessage): string | null => {
	const raw = req.headers[SAVE_HEADER]
	if (raw === undefined) return null
	if (typeof raw !== "string" || !SAVE_ID.test(raw)) {
		throw new HttpError(400, `${SAVE_HEADER} must be 32 hexadecimal digits`)
	}
	return raw
}

/** How many removals a body PUT says its save asked for; 0 when it says
 *  nothing. 400 for anything that is not a count. */
const removalCountOf = (req: IncomingMessage): number => {
	const raw = req.headers[REMOVAL_COUNT_HEADER]
	if (raw === undefined) return 0
	if (typeof raw !== "string" || !/^\d{1,9}$/.test(raw)) {
		throw new HttpError(400, `${REMOVAL_COUNT_HEADER} must be a count`)
	}
	return Number(raw)
}

/** What the last body write of each dataset took out on purpose, for the
 *  metadata write that follows it (`PUT …/meta`, the only place rows are
 *  deleted): the tag that body write answered; the versions its save's
 *  accepted removals took out, checked again in that write's turn, whose
 *  rows the metadata write at that tag deletes; and the versions the
 *  metadata listed just before that write (which clears it), so a version
 *  the new metadata no longer lists is judged from what was true of it —
 *  scoped or not — rather than from nothing. In memory: after a restart,
 *  a version the metadata drops is judged with what is stored, and kept
 *  when that is not enough to tell. */
type LastBodyWrites = Map<
	string,
	{ tag: string; removed: ReadonlySet<string>; previous: readonly UseVersion[] | null }
>

/** The status of a removal the server cannot check right now: the data
 *  set's metadata is missing (a save was cut off after its body, or one is
 *  between its body and its metadata), so whether a version is scoped is
 *  unknown, and a chart with no list of its own may hold it. A reload
 *  repairs the metadata (the boot's index read). Also what a data set
 *  delete answers when its versions cannot be listed. */
const DATASET_VERSIONS_UNKNOWN_STATUS = 424

/** On a dataset GET: whether the stored body's metadata is stored too
 *  ("stored") or not ("missing": a save cut off after its body, or one whose
 *  last step is still on its way). A client that wrote that body, or may
 *  have, finishes the save when it is missing. */
const DATASET_META_HEADER = "x-vis-dataset-meta"

/** Run `work` once every earlier body or meta write of dataset `id` has
 *  finished. A body write is a compare, a file write and an index write with
 *  awaits between them; taking turns is what makes the three one step, so a
 *  conditional save compares against the write before it and never against
 *  one half applied. This server is the only writer of its data dir (one
 *  replica), so an in-process queue is enough. */
const inDatasetTurn = <T>(
	turns: DatasetTurns,
	id: string,
	work: () => Promise<T>
): Promise<T> => {
	const run = (turns.get(id) ?? Promise.resolve()).then(work)
	const tail = run.then(
		() => undefined,
		() => undefined
	)
	turns.set(id, tail)
	void tail.then(() => {
		if (turns.get(id) === tail) turns.delete(id)
	})
	return run
}

/** A stored gzip file's strong ETag, quoted, from its index stamp. For a
 *  dataset body this is also the tag conditional saves compare
 *  (`assertDatasetAt`); `upsertDatasetRow` keeps it distinct per write. */
const stampTag = (stamp: { updated_at: string; byte_size: number }): string =>
	`"${stamp.updated_at}-${stamp.byte_size}"`

/** The check every write to a STORED dataset passes first: the request
 *  names, in If-Match, the stored body it was made from.
 *
 *   - No such dataset: nothing to compare. Returns false. (With an If-Match
 *     the caller believed one was stored: 412.)
 *   - Stored, no If-Match: 428. A save that cannot say which copy it was
 *     made from is refused, because it may have been made from an old one
 *     and this write replaces the whole body.
 *   - Stored, If-Match: one STRONG tag in its comma-separated list must
 *     equal the body's, else 412. `*` and a weak tag (`W/"…"`) never match,
 *     because the point is to name the exact body the caller read.
 *
 *  Nothing is written before it throws. Synchronous, so inside a dataset's
 *  turn nothing can land between this and the write. Every route that
 *  writes or deletes any part of a dataset calls it: the body, the
 *  metadata, each version, and the dataset's own delete. */
const assertDatasetAt = (req: IncomingMessage, db: DatabaseSync, id: string): boolean => {
	const ifMatch = req.headers["if-match"]
	const stamp = datasetStamp(db, id)
	if (stamp === null) {
		if (ifMatch === undefined) return false
		throw new HttpError(412, "No such data set is stored; the save was not applied.")
	}
	if (ifMatch === undefined) {
		throw new HttpError(
			428,
			"This save does not say which copy of the data set it was made from, " +
				"so it was not applied. Reload the page and make the change again."
		)
	}
	const current = stampTag(stamp)
	if (ifMatch.split(",").some((entry) => entry.trim() === current)) return true
	throw new HttpError(
		412,
		"The data set changed since this copy was read; the save was not applied."
	)
}

/** The status of a delete refused because the data is in use. Not 409:
 *  the browser reads every 409 from this API as "this build is behind the
 *  stored content" and asks for a reload (`assertClientCurrent`). */
const DATASET_IN_USE_STATUS = 423

/** A delete refused because the data is in use. A version delete names its
 *  version, sent as `{ error, versionIds }`: one client save carries every
 *  change that tab has not saved yet, and the client takes back only the
 *  removal that was refused, keeping the rest. A whole data set's delete
 *  names none. */
const inUse = (message: string, versionIds?: readonly string[]): HttpError =>
	new HttpError(
		DATASET_IN_USE_STATUS,
		message,
		versionIds === undefined ? undefined : { versionIds }
	)

const parseRecord = (body: string): Record<string, unknown> | null => {
	try {
		const parsed: unknown = JSON.parse(body)
		return typeof parsed === "object" && parsed !== null
			? (parsed as Record<string, unknown>)
			: null
	} catch {
		return null
	}
}

/** The versions a dataset's stored metadata lists, null when it has none
 *  stored (an interrupted save) or it cannot be read. */
const storedVersions = (db: DatabaseSync, id: string): UseVersion[] | null => {
	const raw = getDatasetMeta(db, id)
	const versions = raw === null ? null : parseRecord(raw)?.versions
	if (!Array.isArray(versions)) return null
	return versions.filter(
		(v): v is UseVersion =>
			typeof v === "object" && v !== null && typeof (v as UseVersion).id === "string"
	)
}

/** Every version id another data set's metadata lists or holds rows for. */
const versionsOfOtherDatasets = (db: DatabaseSync, datasetId: string): Set<string> => {
	const out = new Set<string>()
	for (const row of listDatasetMeta(db)) {
		if (row.id === datasetId) continue
		const versions = row.meta === null ? null : parseRecord(row.meta)?.versions
		if (!Array.isArray(versions)) continue
		for (const v of versions) {
			if (typeof v === "object" && v !== null && typeof (v as UseVersion).id === "string") {
				out.add((v as UseVersion).id)
			}
		}
	}
	for (const row of listEveryDatasetVersionId(db)) {
		if (row.dataset_id !== datasetId) out.add(row.version_id)
	}
	return out
}

const visualsOn = (db: DatabaseSync, datasetId: string): UseVisual[] =>
	listVisualBodiesOnDataset(db, datasetId)
		.map(parseRecord)
		.filter((v): v is Record<string, unknown> => v !== null)

const embedInstances = (db: DatabaseSync): UseInstance[] =>
	listEmbedInstanceBodies(db)
		.map(parseRecord)
		.filter((v): v is Record<string, unknown> => v !== null)

/** Which of `versionIds` of a dataset a stored chart or a published copy
 *  still holds (`datasetUse.ts`), judged from what is stored right now
 *  (`versions`: what the metadata lists, by default the stored metadata). */
const heldVersions = (
	db: DatabaseSync,
	datasetId: string,
	versionIds: readonly string[],
	versions: readonly UseVersion[] | null = storedVersions(db, datasetId)
): Set<string> =>
	versionIds.length === 0
		? new Set()
		: heldVersionIds(
				datasetId,
				versions,
				versionIds,
				visualsOn(db, datasetId),
				embedInstances(db)
			)

/** A removal of `versionIds` asked now: 423 naming every one something
 *  holds; else 424 when one is held only because the metadata is missing
 *  (a chart with no list of its own holds every unscoped version, and
 *  without the metadata the server cannot tell which are scoped). Passes
 *  when nothing holds any of them. */
const assertRemovable = (
	db: DatabaseSync,
	datasetId: string,
	versionIds: readonly string[],
	heldMessage: string
): void => {
	if (versionIds.length === 0) return
	const { held, unknown } = versionHolds(
		datasetId,
		storedVersions(db, datasetId),
		versionIds,
		visualsOn(db, datasetId),
		embedInstances(db)
	)
	if (held.size > 0) throw inUse(heldMessage, [...held])
	if (unknown.size > 0) {
		throw new HttpError(
			DATASET_VERSIONS_UNKNOWN_STATUS,
			"This data set's list of versions is not stored, so the server cannot tell " +
				"whether a visualization uses this data version. It was not deleted. " +
				"Reload the page and try again.",
			{ versionIds: [...unknown] }
		)
	}
}

export const createHandler = (deps: HandlerDeps) => {
	const { config } = deps
	const apiDeps: ApiDeps = {
		...deps,
		presence: createPresenceTracker(),
		datasetTurns: new Map(),
		removals: new Map(),
		lastBodyWrites: new Map(),
		now: deps.now ?? Date.now,
		gate:
			deps.bodyGate ??
			createBodyGate({
				thresholdBytes: LARGE_BODY_THRESHOLD_BYTES,
				budgetBytes: LARGE_BODY_BUDGET_BYTES,
			}),
	}
	return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
		// Before anything is written, so every answer below carries them.
		setSecurityHeaders(res)
		const method = req.method ?? "GET"
		const path = (req.url ?? "/").split("?")[0]
		try {
			if (path === "/alive") {
				if (method !== "GET") return sendError(res, 405, "Method not allowed")
				res.writeHead(200, { "content-type": "text/plain" })
				res.end("ok")
				return
			}
			if (deps.requireUser && requestUser(deps.identify, req) === null) {
				return sendError(res, 401, "Unauthorized")
			}
			if (path === "/api/config" || path === "/api/config/") {
				if (method !== "GET") return sendError(res, 405, "Method not allowed")
				const user = requestUser(deps.identify, req)
				return sendJson(
					res,
					200,
					JSON.stringify({
						v: 1,
						baseUrl: config.baseUrl,
						signOutUrl: config.signOutUrl,
						...(user ? { user } : {}),
					})
				)
			}
			if (path.startsWith("/api/")) return await handleApi(req, res, apiDeps)
			if (method !== "GET") return sendError(res, 405, "Method not allowed")
			return await serveStatic(deps.distDir, path, res)
		} catch (error) {
			if (error instanceof HttpError) {
				if (!res.headersSent) sendError(res, error.status, error.message, error.detail)
				return
			}
			logError(`${method} ${path} failed: ${String(error)}`)
			if (!res.headersSent) sendError(res, 500, "Internal error")
			else res.destroy()
		}
	}
}

const handleApi = async (
	req: IncomingMessage,
	res: ServerResponse,
	{
		config,
		db,
		distDir,
		identify,
		presence,
		gate,
		datasetTurns,
		removals,
		lastBodyWrites,
		now,
	}: ApiDeps
): Promise<void> => {
	const method = req.method ?? "GET"
	const [rawPath, rawQuery] = (req.url ?? "/").split("?")
	const [, , collection, id, ...rest] = rawPath.split("/")
	if (!collection) throw new HttpError(404, "Not found")
	// Every dataset's body tag, without opening a file: what a client that
	// has only the index names when it deletes a dataset. Its own path, not
	// a view of `/api/datasets`: a server from before it answers this path
	// 404, where it would answer an unknown view of the collection with
	// every body, rows and all.
	if (collection === "dataset-tags") {
		if (id || rest.length > 0) throw new HttpError(404, "Not found")
		if (method !== "GET") throw new HttpError(405, "Method not allowed")
		return sendJson(
			res,
			200,
			JSON.stringify(
				Object.fromEntries(listDatasetStamps(db).map((row) => [row.id, stampTag(row)]))
			)
		)
	}
	// A write from a build BEHIND the collection's content schema is refused
	// outright — see `assertClientCurrent`. Published embeds carry a visual
	// as their payload, so they are judged against the visuals stamp.
	if (method === "PUT" || method === "DELETE") {
		const guarded = collection === "embeds" ? "visuals" : collection
		if (isContentVersionCollection(guarded)) {
			assertClientCurrent(db, req, guarded)
		}
	}
	// Sub-resources: the datasets collection has several, visuals exactly
	// one (the thumbnail upload); every other collection keeps the original
	// flat shape.
	if (collection === "visuals" && rest.length === 1 && rest[0] === "thumbnail") {
		if (!id || !isSafeId(id)) throw new HttpError(400, "Invalid id")
		if (method !== "PUT") throw new HttpError(405, "Method not allowed")
		return await putVisualThumbnail(req, res, db, id)
	}
	if (collection === "presence") {
		return await handlePresence(req, res, identify, presence, id, rest)
	}
	if (rest.length > 0 && collection !== "datasets" && collection !== "embeds") {
		throw new HttpError(404, "Not found")
	}

	if (collection === "datasets") {
		if (!id) {
			if (rest.length > 0) throw new HttpError(404, "Not found")
			if (method !== "GET") throw new HttpError(405, "Method not allowed")
			// `?view=index` is the metadata-only listing. The bare route keeps
			// returning full bodies, unchanged, so a browser still running the
			// previous bundle is unaffected by this deploy. Retire it only once
			// no such client can remain.
			const view = new URLSearchParams(rawQuery ?? "").get("view")
			if (view === "index") {
				return sendJson(res, 200, composeDatasetIndex(db))
			}
			return listDatasets(req, res, db, config.dataDir)
		}
		if (!isSafeId(id)) throw new HttpError(400, "Invalid id")

		if (rest.length > 0) {
			if (rest.length === 1 && rest[0] === "meta") {
				if (method !== "PUT") throw new HttpError(405, "Method not allowed")
				const raw = (await readBody(req, res, JSON_BODY_CAP_BYTES)).toString("utf-8")
				const listedVersionIds = assertDatasetMetaJson(raw, id)
				await inDatasetTurn(datasetTurns, id, async () => {
					// Only while the stored body is still the one this metadata
					// describes. Metadata derived from a body that has since been
					// replaced lists that older body's versions, and the purge
					// below would delete the versions the newer body added.
					// (No such dataset: the write below is a no-op.)
					const stored = assertDatasetAt(req, db, id)
					upsertDatasetMeta(db, id, raw)
					// The meta PUT is the LAST write of a client's sync, so its
					// version list is authoritative: any stored version it does not
					// list was removed — possibly by a session whose DELETE never
					// landed, which a later hydration (it re-splits the whole body
					// without knowing the prior version set) can never repair. Purge
					// those here or the server serves the deleted rows forever.
					//
					// This is where a removed version's rows go: the version
					// DELETE before the body only asks (`handleDatasetVersion`).
					// A version the body write at this tag took out through its
					// save's accepted removals, checked again in that write's
					// turn, goes. Any other unlisted version something still
					// holds is kept, and the gap logged: a client skipped the
					// delete (or the save id that ties it to its body), so no
					// check was made. Refusing the whole metadata would leave
					// the dataset without any. Whether a chart with no list
					// holds it depends on whether it is scoped, which the
					// metadata just written no longer says: that is taken from
					// the metadata as it stood when the body was written.
					const last = lastBodyWrites.get(id)
					const tag = stored ? datasetStamp(db, id) : null
					const ofThisBody = last !== undefined && tag !== null && last.tag === stampTag(tag)
					if (listedVersionIds !== null) {
						const listed = new Set(listedVersionIds)
						const unlisted = listDatasetVersionIds(db, id).filter(
							(versionId) => !listed.has(versionId)
						)
						const removed = ofThisBody ? last.removed : new Set<string>()
						const listedNow = storedVersions(db, id) ?? []
						const listedNowIds = new Set(listedNow.map((v) => v.id))
						// A version neither list names is taken as not scoped, so a
						// chart with no list holds it: never less than the truth.
						const known = [
							...listedNow,
							...(ofThisBody ? (last.previous ?? []) : []).filter(
								(v) => !listedNowIds.has(v.id)
							),
						]
						const held = heldVersions(
							db,
							id,
							unlisted.filter((versionId) => !removed.has(versionId)),
							known
						)
						if (held.size > 0) {
							logError(
								`dataset ${id}: metadata no longer lists version(s) ` +
									`${[...held].join(", ")} that a chart or published copy ` +
									`holds; their rows were kept`
							)
						}
						const stale = unlisted.filter((versionId) => !held.has(versionId))
						for (const versionId of stale) {
							deleteDatasetVersionRow(db, id, versionId)
						}
						await Promise.all(
							stale.map((versionId) =>
								deleteDatasetVersionFile(config.dataDir, id, versionId)
							)
						)
						// What that body write took out is gone now; nothing later
						// needs it.
						if (ofThisBody) lastBodyWrites.delete(id)
					}
				})
				return sendEmpty(res, 204)
			}
			if (rest.length === 2 && rest[0] === "versions") {
				const versionId = rest[1]
				if (!versionId || !isSafeId(versionId)) {
					throw new HttpError(400, "Invalid version id")
				}
				return await handleDatasetVersion(
					req,
					res,
					db,
					config.dataDir,
					id,
					versionId,
					gate,
					datasetTurns,
					removals,
					now
				)
			}
			throw new HttpError(404, "Not found")
		}

		if (method === "GET") return await getDataset(req, res, db, config.dataDir, id)
		if (method === "PUT") {
			// The removals this save asked for (its version DELETEs, grouped
			// under the save id it names), taken out as the request arrives:
			// they are this save's alone and used once, whatever becomes of
			// the request, and their lifetime ends here, not when the upload
			// below finishes.
			const at = now()
			sweepRemovals(removals, at)
			const saveId = saveIdOf(req)
			const counted = removalCountOf(req)
			if (counted > 0 && saveId === null) {
				throw new HttpError(400, `${REMOVAL_COUNT_HEADER} needs ${SAVE_HEADER}`)
			}
			const claimed = saveId === null ? undefined : removals.get(saveId)
			if (saveId !== null) removals.delete(saveId)
			const gzipped = await readGzippedDatasetBody(req, res, gate)
			const written = await inDatasetTurn(datasetTurns, id, async () => {
				// Only over the body the caller read: a save made from an older
				// copy, or one that names no copy, is refused whole, before
				// anything is written. A dataset not stored yet is created.
				const stored = assertDatasetAt(req, db, id)
				const stamp = stored ? datasetStamp(db, id) : null
				// Removals this save asked for that the server does not hold
				// in full (some lapsed, a restart lost them, or they were
				// asked of another data set or another copy) cannot be
				// checked: the body is refused, and the client reads again
				// and asks again.
				if (
					(counted > 0 || claimed !== undefined) &&
					(claimed === undefined ||
						claimed.datasetId !== id ||
						stamp === null ||
						claimed.tag !== stampTag(stamp) ||
						claimed.versionIds.size !== counted)
				) {
					throw new HttpError(
						412,
						"The removal of a data version this save asked for is no longer on record, " +
							"so the save was not applied. Read the data set again and make the change again."
					)
				}
				const asked = claimed?.versionIds ?? new Set<string>()
				// This save's removals, checked again now against what is
				// stored: a chart may have taken one up since its DELETE, while
				// this body was on its way. Nothing is written when one is
				// held (or when the server cannot tell, 424), and nothing else
				// changes: the tag stays, so no one else's save is refused for
				// this one.
				assertRemovable(
					db,
					id,
					[...asked],
					"A visualization or a published copy started using this data version, " +
						"so it was not deleted."
				)
				// What the metadata write after this body needs (see
				// `LastBodyWrites`), read before the write below clears the
				// metadata. A body written over one whose metadata never came
				// carries that one's forward: its removals were checked when
				// it landed, and this body, made from it, lacks them too.
				const replacing = lastBodyWrites.get(id)
				const carried =
					replacing !== undefined && stamp !== null && replacing.tag === stampTag(stamp)
						? replacing
						: undefined
				const previousMeta = storedVersions(db, id)
				const previous =
					previousMeta === null
						? (carried?.previous ?? null)
						: previousMeta.map((v) => ({ id: v.id, scoped: v.scoped }))
				const removed = new Set([...(carried?.removed ?? []), ...asked])
				await writeDatasetFile(config.dataDir, id, gzipped)
				upsertDatasetRow(db, id, gzipped.length)
				const landed = datasetStamp(db, id)
				if (landed !== null) {
					lastBodyWrites.set(id, { tag: stampTag(landed), removed, previous })
				}
				// A body write from a client that does NOT manage the per-version
				// bodies (no x-vis-versions-managed header — the previous bundle
				// during a rolling deploy) leaves the stored per-version rows
				// describing the PREVIOUS body, including versions that write may
				// have removed. They are derived caches, so purge them: readers
				// fall back to the whole body and the next hydration re-splits.
				// A managed client issues its own version PUTs/DELETEs right after
				// this request instead.
				if (!req.headers["x-vis-versions-managed"]) {
					const stale = listDatasetVersionIds(db, id)
					clearDatasetVersionRows(db, id)
					await Promise.all(
						stale.map((versionId) =>
							deleteDatasetVersionFile(config.dataDir, id, versionId)
						)
					)
				}
				return datasetStamp(db, id)
			})
			// The new body's tag: what the caller's meta PUT, and its next
			// save, name in If-Match.
			res.writeHead(204, written === null ? {} : { etag: stampTag(written) })
			res.end()
			return
		}
		if (method === "DELETE") {
			await inDatasetTurn(datasetTurns, id, async () => {
				// Nothing stored: already gone, and deleting it again is fine.
				if (!assertDatasetAt(req, db, id)) return
				// The server decides: a dataset a stored chart is on (Trash
				// included) or a published copy is pinned to stays, whatever
				// the tab that asked believed.
				const visuals = visualsOn(db, id)
				const charts = visualsOnDataset(id, visuals)
				if (charts > 0) {
					throw inUse(
						`${charts} visualization${charts === 1 ? " uses" : "s use"} this data set, ` +
							"so it was not deleted."
					)
				}
				const listed = storedVersions(db, id)
				const known = [
					...new Set([...(listed ?? []).map((v) => v.id), ...listDatasetVersionIds(db, id)]),
				]
				const instances = embedInstances(db)
				if (heldVersionIds(id, null, known, [], instances).size > 0) {
					throw inUse(
						"A published copy is pinned to a version of this data set, so it was not deleted."
					)
				}
				// Without its metadata the data set's versions are not all
				// known: the server does not read bodies, and a version whose
				// rows were never split has no row of its own. A pin on one of
				// those would be missed, so unless every pin is placed in
				// another data set (version ids are unique in a library), the
				// delete waits for the metadata, which the next boot repairs.
				if (listed === null) {
					const pins = pinnedVersionIds(instances)
					const elsewhere = pins.size === 0 ? new Set<string>() : versionsOfOtherDatasets(db, id)
					if ([...pins].some((versionId) => !elsewhere.has(versionId))) {
						throw new HttpError(
							DATASET_VERSIONS_UNKNOWN_STATUS,
							"This data set's list of versions is not stored, so the server cannot " +
								"tell whether a published copy uses one of them. It was not deleted. " +
								"Reload the page and try again."
						)
					}
				}
				// Every per-version body goes with the dataset. Collected BEFORE
				// the index rows are cleared, or the file names would be
				// unknowable and the bodies would linger in the data dir forever.
				const versionIds = listDatasetVersionIds(db, id)
				deleteDatasetRow(db, id)
				// Removals asked of it, and what its last body write took out,
				// go with it: a data set stored under this id later starts
				// with none.
				for (const [saveId, group] of removals) {
					if (group.datasetId === id) removals.delete(saveId)
				}
				lastBodyWrites.delete(id)
				await deleteDatasetFile(config.dataDir, id)
				await Promise.all(
					versionIds.map((versionId) =>
						deleteDatasetVersionFile(config.dataDir, id, versionId)
					)
				)
			})
			return sendEmpty(res, 204)
		}
		throw new HttpError(405, "Method not allowed")
	}

	// Published embeds (the 0016 public embed contract). RPC on the publish
	// dir's filesystem, deliberately NOT a JSON collection: nothing is stored
	// in SQLite here — the embed's metadata lives in the embed-instances
	// collection like always, and these routes only write/delete the public
	// files. The response carries the finished public URLs, so the frontend
	// never needs VIS_PUBLISH_BASE_URL (and /api/config stays untouched).
	if (collection === "embeds") {
		if (!id) throw new HttpError(404, "Not found")
		const picture = rest.length === 1 && (rest[0] === "image" || rest[0] === "vector") ? rest[0] : null
		if (rest.length > 0 && picture === null) {
			throw new HttpError(404, "Not found")
		}
		if (!isPublishId(id)) throw new HttpError(400, "Invalid publish id")
		if (picture !== null) {
			if (method !== "PUT") throw new HttpError(405, "Method not allowed")
			return picture === "image"
				? await putEmbedImage(req, res, config, id)
				: await putEmbedVector(req, res, config, id)
		}
		if (method === "PUT") {
			return await publishEmbed(req, res, config, distDir, id, gate)
		}
		if (method === "DELETE") {
			await unpublishEmbedFiles(config.publishDir, id)
			return sendEmpty(res, 204)
		}
		throw new HttpError(405, "Method not allowed")
	}

	// Content-schema versions. Deliberately its own branch rather than a
	// JSON collection: the ids are collection NAMES from a fixed whitelist,
	// not user-generated item ids, and the bodies are a single number.
	if (collection === "content-versions") {
		if (!id) {
			if (method !== "GET") throw new HttpError(405, "Method not allowed")
			return sendJson(res, 200, JSON.stringify(listContentVersions(db)))
		}
		if (method !== "PUT") throw new HttpError(405, "Method not allowed")
		if (!isContentVersionCollection(id)) throw new HttpError(404, "Not found")
		const raw = (await readBody(req, res, JSON_BODY_CAP_BYTES)).toString("utf-8")
		const version = parseVersionBody(raw)
		// A stamp only moves forward: a build behind the stored schema must
		// not be able to wind it back and so re-open the collection to its
		// own writes.
		const stored = listContentVersions(db)[id]
		if (stored !== undefined && version < stored) {
			throw new HttpError(
				409,
				`"${id}" is at content version ${stored}; a build writing ` +
					`version ${version} is behind it. Reload to pick up the current build.`
			)
		}
		setContentVersion(db, id, version)
		return sendEmpty(res, 204)
	}

	if (!isJsonCollection(collection)) throw new HttpError(404, "Not found")

	if (!id) {
		if (method !== "GET") throw new HttpError(405, "Method not allowed")
		const thumbnails =
			new URLSearchParams(rawQuery ?? "").get("thumbnails") !== "0"
		return sendJson(res, 200, composeCollection(collection, db, thumbnails))
	}
	if (!isSafeId(id)) throw new HttpError(400, "Invalid id")
	if (method === "GET" && collection === "visuals") return getVisual(res, db, id)
	if (method === "PUT") {
		const body = (await readBody(req, res, JSON_BODY_CAP_BYTES)).toString("utf-8")
		const parsed = assertItemJson(body, id)
		if (collection === "visuals") return putVisual(req, res, db, identify, id, body, parsed)
		if (collection === "embed-instances") {
			// The published links are stated here, never kept as the client
			// sent them (see `withServerPublishedUrls`).
			const stated = withServerPublishedUrls(parsed, config.publishBaseUrl)
			if (typeof stated === "string") throw new HttpError(400, stated)
			upsertBody(db, collection, id, stated === parsed ? body : JSON.stringify(stated))
			return sendEmpty(res, 204)
		}
		upsertBody(db, collection, id, body)
		return sendEmpty(res, 204)
	}
	if (method === "DELETE") {
		deleteBody(db, collection, id)
		return sendEmpty(res, 204)
	}
	throw new HttpError(405, "Method not allowed")
}

/** A stored visual body parsed, or null when there is none. A stored body
 *  that won't parse reads as a visual with no saver, not as a create. */
const parseStoredVisual = (stored: string | null): Record<string, unknown> | null => {
	if (stored === null) return null
	try {
		return JSON.parse(stored) as Record<string, unknown>
	} catch {
		return {}
	}
}

/** The keys a visual's ETag ignores: the preview and its capture stamp,
 *  which a thumbnail upload changes without the chart changing. */
const UNTAGGED_VISUAL_KEYS = ["thumbnail", "thumbnailAt"] as const

/** A stored visual body's strong ETag, quoted: the sha256 hex of the body
 *  with `UNTAGGED_VISUAL_KEYS` removed and re-serialized. A body that won't
 *  parse is hashed as stored. */
const visualTag = (stored: string): string => {
	let canonical = stored
	try {
		const parsed = JSON.parse(stored) as Record<string, unknown>
		for (const key of UNTAGGED_VISUAL_KEYS) delete parsed[key]
		canonical = JSON.stringify(parsed)
	} catch {
		// hashed as stored
	}
	return `"${createHash("sha256").update(canonical).digest("hex")}"`
}

/** Whether an If-Match header lets a save land over `stored` (the stored
 *  body, null when there is none). `*` matches any stored visual; otherwise
 *  the header is a comma-separated list of entity tags and one STRONG tag
 *  must equal the stored body's. A weak tag (`W/"…"`) never matches. */
const ifMatchAllows = (header: string, stored: string | null): boolean => {
	if (stored === null) return false
	if (header.trim() === "*") return true
	const current = visualTag(stored)
	return header.split(",").some((entry) => entry.trim() === current)
}

/** GET /api/visuals/<id> — one stored visual with its ETag, never its
 *  thumbnail (the column is not read, and an inline key is dropped). */
const getVisual = (res: ServerResponse, db: DatabaseSync, id: string): void => {
	const stored = getBody(db, "visuals", id)
	if (stored === null) throw new HttpError(404, "Not found")
	let body = stored
	try {
		const parsed = JSON.parse(stored) as Record<string, unknown>
		delete parsed.thumbnail
		body = JSON.stringify(parsed)
	} catch {
		// served as stored
	}
	res.writeHead(200, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store",
		etag: visualTag(stored),
	})
	res.end(body)
}

/** PUT /api/visuals/<id>, after the body is read and validated. Runs with
 *  no await from the stored-body read to the write: node:sqlite is
 *  synchronous, so the If-Match compare, the saver stamp and the upsert are
 *  one atomic step and two saves at one tag can't both land. 412 (nothing
 *  written) when If-Match doesn't allow the save; 204 with the new body's
 *  ETag otherwise. */
const putVisual = (
	req: IncomingMessage,
	res: ServerResponse,
	db: DatabaseSync,
	identify: IdentifyUser | undefined,
	id: string,
	body: string,
	parsed: Record<string, unknown>
): void => {
	// A preview is a picture held as data, never an address: every browser
	// that opens the library would otherwise fetch whatever was stored.
	if (typeof parsed.thumbnail === "string" && !/^data:image\/[a-z0-9.+-]+[;,]/i.test(parsed.thumbnail)) {
		throw new HttpError(400, "A visual's thumbnail must be an inline picture (data:image/…)")
	}
	const stored = getBody(db, "visuals", id)
	const ifMatch = req.headers["if-match"]
	if (ifMatch !== undefined && !ifMatchAllows(ifMatch, stored)) {
		throw new HttpError(
			412,
			stored === null
				? "No such visual is stored; the save was not applied."
				: "The visual changed since this copy was read; the save was not applied."
		)
	}
	const stamped = identify
		? stampSaver(parsed, parseStoredVisual(stored), requestUser(identify, req))
		: null
	upsertBody(db, "visuals", id, stamped ? JSON.stringify(stamped) : body)
	const written = getBody(db, "visuals", id)
	res.writeHead(204, written === null ? {} : { etag: visualTag(written) })
	res.end()
}

/** Editor presence, only on a host that identifies users:
 *   PUT    /api/presence/:tabId  {"visualId": "…"}  → {"editors": [AppUser…]}
 *   DELETE /api/presence/:tabId                     → 204
 *  The PUT is the editor's heartbeat AND its read: it answers with everyone
 *  (the caller included) in that visual's editor. 404 without `identify`
 *  so the client can tell "no presence here" from a failure; 401 for an
 *  anonymous request on a host that does identify. */
const handlePresence = async (
	req: IncomingMessage,
	res: ServerResponse,
	identify: IdentifyUser | undefined,
	presence: PresenceTracker,
	tabId: string | undefined,
	rest: string[]
): Promise<void> => {
	if (!identify) throw new HttpError(404, "Not found")
	if (!tabId || rest.length > 0) throw new HttpError(404, "Not found")
	if (!isSafeId(tabId)) throw new HttpError(400, "Invalid tab id")
	const user: AppUser | null = requestUser(identify, req)
	if (!user) throw new HttpError(401, "Not signed in")
	const method = req.method ?? "GET"
	if (method === "DELETE") {
		presence.leave(tabId, user)
		return sendEmpty(res, 204)
	}
	if (method !== "PUT") throw new HttpError(405, "Method not allowed")
	const raw = (await readBody(req, res, PRESENCE_BODY_CAP_BYTES)).toString("utf-8")
	let visualId: unknown
	try {
		visualId = (JSON.parse(raw) as Record<string, unknown> | null)?.visualId
	} catch {
		throw new HttpError(400, "Body must be valid JSON")
	}
	if (typeof visualId !== "string" || !isSafeId(visualId)) {
		throw new HttpError(400, "Body must name a valid visualId")
	}
	presence.beat(tabId, user, visualId)
	return sendJson(res, 200, JSON.stringify({ editors: presence.editorsOf(visualId) }))
}

/** A heartbeat body is one short id. */
const PRESENCE_BODY_CAP_BYTES = 1024

/** The content version a writing client was built for, from its
 *  `x-vis-content-version` header; `null` when absent or malformed. */
const clientContentVersion = (req: IncomingMessage): number | null => {
	const raw = req.headers["x-vis-content-version"]
	return typeof raw === "string" && /^\d{1,9}$/.test(raw) ? Number(raw) : null
}

/** Refuse a write to a versioned collection from a build BEHIND the
 *  collection's stored content schema (or one that names no version at all
 *  — every build before the header existed). Chart saves carry no version
 *  of their own, so such a write would put a previous shape back over
 *  migrated content, and nothing would migrate it again: the stamp already
 *  says the collection is current. An unstamped collection (a server no
 *  build has written yet) is open to any build — the first load stamps it.
 *  A build AHEAD of the stamp is the current build migrating the collection
 *  before it moves the stamp, so it passes. 409 so the client can tell it
 *  from a bad request and ask the user to reload. */
const assertClientCurrent = (
	db: DatabaseSync,
	req: IncomingMessage,
	collection: string
): void => {
	const stored = listContentVersions(db)[collection]
	if (stored === undefined) return
	const sent = clientContentVersion(req)
	if (sent !== null && sent >= stored) return
	throw new HttpError(
		409,
		`"${collection}" is at content version ${stored}; this build writes ` +
			`${sent === null ? "an unversioned shape" : `version ${sent}`} and is ` +
			`behind it. Reload to pick up the current build.`
	)
}

/** The eight bytes every PNG starts with. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Whether `data` starts with the PNG signature. Only the signature is
 *  checked — a part's declared type is client-controlled and says nothing a
 *  WAF or a reader can rely on. */
const isPng = (data: Buffer): boolean =>
	data.length >= PNG_SIGNATURE.length &&
	data.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)

/** The one file part a multipart upload route accepts: a well-formed
 *  multipart/form-data body (capped at `capBytes`) holding exactly one file
 *  part named `name`. An extra part is not ignored — it is a request these
 *  routes do not accept. 400 for anything else. */
const readSingleFilePart = async (
	req: IncomingMessage,
	res: ServerResponse,
	capBytes: number,
	name: string
): Promise<Buffer> => {
	const boundary = multipartBoundary(req.headers["content-type"])
	if (boundary === null) {
		throw new HttpError(400, "Expected a multipart/form-data body")
	}
	const body = await readBody(req, res, capBytes)
	let parts
	try {
		parts = parseMultipart(body, boundary)
	} catch {
		throw new HttpError(400, "Body is not well-formed multipart/form-data")
	}
	const [part] = parts
	if (parts.length !== 1 || part?.name !== name || part.filename === null) {
		throw new HttpError(400, `Expected exactly one "${name}" file part`)
	}
	return part.data
}

/** PUT /api/visuals/<id>/thumbnail — exactly one `thumbnail` file part in
 *  a well-formed multipart/form-data body, a PNG. Stored as the same `data:image/png;base64`
 *  URL the inline JSON path always kept in the thumbnail column, so every
 *  reader (the collection GET, `?thumbnails=0`, the browser-local mirror of
 *  the shape) is untouched. Only the signature is checked — the part's
 *  declared type is client-controlled and says nothing a WAF or a reader
 *  can rely on. 404 when the visual is not stored: the client saves the
 *  visual's JSON first, and a thumbnail that trails a DELETE must not
 *  recreate the row. With `x-vis-thumbnail-at`, the body's `thumbnailAt`
 *  is set to it in the same write (the ETag ignores it). */
const putVisualThumbnail = async (
	req: IncomingMessage,
	res: ServerResponse,
	db: DatabaseSync,
	id: string
): Promise<void> => {
	const thumbnailAt = thumbnailAtHeader(req)
	const png = await readSingleFilePart(req, res, THUMBNAIL_BODY_CAP_BYTES, "thumbnail")
	if (!isPng(png)) throw new HttpError(400, "Thumbnail must be a PNG")
	const dataUrl = `data:image/png;base64,${png.toString("base64")}`
	if (!setVisualThumbnail(db, id, dataUrl, thumbnailAt)) {
		throw new HttpError(404, "Not found")
	}
	return sendEmpty(res, 204)
}

/** The optional `x-vis-thumbnail-at` header: when the uploaded preview was
 *  captured, in epoch milliseconds (a non-negative integer). Undefined when
 *  absent; 400 when present but malformed, checked before anything is read
 *  or written. Older stamps are not refused. */
const thumbnailAtHeader = (req: IncomingMessage): number | undefined => {
	const raw = req.headers["x-vis-thumbnail-at"]
	if (raw === undefined) return undefined
	const value = typeof raw === "string" && /^\d{1,16}$/.test(raw) ? Number(raw) : NaN
	if (!Number.isSafeInteger(value)) {
		throw new HttpError(400, "x-vis-thumbnail-at must be epoch milliseconds")
	}
	return value
}

/** PUT /api/embeds/<publishId>/image — the embed's picture, uploaded by the
 *  client right after the HTML publish: exactly one `image` file part, a
 *  PNG. Written as `image.png` beside the HTML parts and answered with its
 *  public URL, `{ v: 1, url }`. 404 when the embed is not published — an
 *  upload that trails an unpublish must not resurrect the embed's folder. */
const putEmbedImage = async (
	req: IncomingMessage,
	res: ServerResponse,
	config: ServerConfig,
	publishId: string
): Promise<void> => {
	const png = await readSingleFilePart(req, res, EMBED_IMAGE_BODY_CAP_BYTES, "image")
	if (!isPng(png)) throw new HttpError(400, "Image must be a PNG")
	const path = await publishEmbedImage(config.publishDir, publishId, png)
	if (path === null) throw new HttpError(404, "Not found")
	return sendJson(
		res,
		200,
		JSON.stringify({ v: 1, url: `${config.publishBaseUrl}/${path}` })
	)
}

/** PUT /api/embeds/<publishId>/vector — the embed's vector picture, the
 *  export pipeline's portable SVG of the same figure: exactly one `vector`
 *  file part. Gated by `isSafeSvg` (the publish dir serves it as a document,
 *  so nothing that scripts or fetches is stored), written as `image.svg`
 *  beside the PNG and answered with its public URL, `{ v: 1, url }`. 404
 *  when the embed is not published. */
const putEmbedVector = async (
	req: IncomingMessage,
	res: ServerResponse,
	config: ServerConfig,
	publishId: string
): Promise<void> => {
	const svg = await readSingleFilePart(req, res, EMBED_IMAGE_BODY_CAP_BYTES, "vector")
	if (!isSafeSvg(svg)) throw new HttpError(400, "Vector must be a plain SVG")
	const path = await publishEmbedVector(config.publishDir, publishId, svg)
	if (path === null) throw new HttpError(404, "Not found")
	return sendJson(
		res,
		200,
		JSON.stringify({ v: 1, url: `${config.publishBaseUrl}/${path}` })
	)
}

/** PUT /api/embeds/<publishId> — write the embed's public files and answer
 *  with their final URLs. The body, uncompressed (a compressed one is a 415,
 *  see `readBody`), is:
 *
 *    { v: 1, parts: ["full" | "chart" | "legend", ...], payload: {...} }
 *
 *  `payload` is opaque to the server beyond being valid JSON; it is injected
 *  into the built runtime template once per requested part. The part list is
 *  authoritative — parts it omits are unpublished. Any failure (bad body,
 *  missing template, write or read-back error) answers before a URL exists
 *  in the response, so a URL in a 200 always names a fully-written, loadable
 *  public file — the client shows nothing but a retryable error otherwise.
 *
 *  Memory: the body is the largest thing the server holds, so it is reduced
 *  to the re-serialized payload before the template and file work starts.
 *  The bytes, their text and the parsed tree all live only inside
 *  `parsePublishBody` / `checkPublishBody` and are garbage once those return,
 *  instead of staying reachable until the response. */
const publishEmbed = async (
	req: IncomingMessage,
	res: ServerResponse,
	config: ServerConfig,
	distDir: string,
	publishId: string,
	gate: BodyGate
): Promise<void> => {
	const { parts, payloadJson, title } = checkPublishBody(
		parsePublishBody(await readBody(req, res, EMBED_BODY_CAP_BYTES, gate))
	)
	const template = await readEmbedTemplate(distDir)
	if (template === null) {
		// A deploy gap, not a client mistake: the frontend build didn't ship
		// the runtime. Loud 500 so it reads as retryable-after-a-fix.
		throw new HttpError(500, "The embed runtime is not built")
	}
	// The app goes out as shared files, installed and verified before any
	// page that points at them is written (embedRuntimeFiles.ts).
	const sharedTemplate = await prepareEmbedTemplate(config.publishDir, template)
	let paths: Record<string, string>
	try {
		paths = await publishEmbedFiles(
			config.publishDir,
			publishId,
			sharedTemplate,
			payloadJson,
			parts,
			title
		)
	} catch (error) {
		// A body under the cap can still make a page past the longest string
		// (the page wraps the payload and escapes every "<" into 6 chars).
		if (isStringTooLong(error)) throw new HttpError(413, PUBLISH_TOO_LARGE)
		throw error
	}
	const urls: Record<string, string> = {}
	for (const [part, path] of Object.entries(paths)) {
		urls[part] = `${config.publishBaseUrl}/${path}`
	}
	return sendJson(res, 200, JSON.stringify({ v: 1, urls }))
}

/** The publish body's bytes as parsed JSON. The cap keeps the bytes within
 *  the longest string the server can decode, so a decode failure here would
 *  mean the cap was raised past it: still answered as too large, not as
 *  bad JSON. */
const parsePublishBody = (raw: Buffer): unknown => {
	try {
		return JSON.parse(raw.toString("utf-8"))
	} catch (error) {
		if (isStringTooLong(error)) throw new HttpError(413, PUBLISH_TOO_LARGE)
		throw new HttpError(400, "Body is not valid JSON")
	}
}

type PublishRequest = {
	parts: EmbedPart[]
	/** The payload, re-serialized: all the file writes need of it. */
	payloadJson: string
	/** The visual's name, for the page <title>. */
	title: string | undefined
}

/** Check a parsed publish body and reduce it to what the files need. */
const checkPublishBody = (body: unknown): PublishRequest => {
	const record = body as { v?: unknown; parts?: unknown; payload?: unknown }
	if (
		typeof body !== "object" ||
		body === null ||
		record.v !== 1 ||
		!Array.isArray(record.parts) ||
		record.parts.length === 0 ||
		!record.parts.every(isEmbedPart) ||
		typeof record.payload !== "object" ||
		record.payload === null
	) {
		throw new HttpError(400, 'Expected { v: 1, parts: [...], payload: {...} }')
	}
	const parts = [...new Set(record.parts as EmbedPart[])]
	// The public boundary (publicEmbed.ts): a field that isn't on the public
	// list is refused, whoever is calling.
	const notPublic = validatePublicPayload(record.payload)
	if (notPublic !== null) {
		throw new HttpError(
			400,
			`This can't be published: ${notPublic}. If you are in the editor, reload the page and publish again.`
		)
	}
	const visual = (record.payload as { visual?: { name?: unknown } }).visual
	let payloadJson: string
	try {
		payloadJson = JSON.stringify(record.payload)
	} catch (error) {
		if (isStringTooLong(error)) throw new HttpError(413, PUBLISH_TOO_LARGE)
		throw error
	}
	return {
		parts,
		payloadJson,
		title: typeof visual?.name === "string" ? visual.name : undefined,
	}
}

const PUBLISH_TOO_LARGE =
	"This chart is too large to publish: its page would be longer than the " +
	`longest text the server can hold (${bufferConstants.MAX_STRING_LENGTH} characters).`

/** Whether `error` is the engine refusing a string past
 *  `buffer.constants.MAX_STRING_LENGTH`: V8's RangeError from building one,
 *  or Node's ERR_STRING_TOO_LONG from decoding bytes into one. */
const isStringTooLong = (error: unknown): boolean =>
	(error instanceof RangeError && /invalid string length/i.test(error.message)) ||
	(error as { code?: unknown } | null)?.code === "ERR_STRING_TOO_LONG"

/** Arrays for the list-shaped collections, id-keyed records for the rest —
 *  matching the shapes the StorageContentAdapter trades in. */
const composeCollection = (
	collection: JsonCollection,
	db: DatabaseSync,
	thumbnails = true
): string => {
	const rows = listRows(db, collection, { thumbnails })
	if (collection === "embed-instances") {
		return `{${rows
			.map(({ id, body }) => `${JSON.stringify(id)}:${body}`)
			.join(",")}}`
	}
	return `[${rows.map((r) => r.body).join(",")}]`
}

/** One dataset VERSION's rows: read, write, or delete.
 *
 *  GET answers 404 when this version has no stored body of its own — which is
 *  every version of every dataset written before the split. That is not an
 *  error condition: the client falls back to the whole-dataset body, and
 *  splits it as it goes, the same way a null `meta` is repaired on read. */
const handleDatasetVersion = async (
	req: IncomingMessage,
	res: ServerResponse,
	db: DatabaseSync,
	dataDir: string,
	datasetId: string,
	versionId: string,
	gate: BodyGate,
	datasetTurns: DatasetTurns,
	removals: AcceptedRemovals,
	now: () => number
): Promise<void> => {
	const method = req.method ?? "GET"

	if (method === "GET") {
		const stamp = datasetVersionStamp(db, datasetId, versionId)
		if (!stamp) throw new HttpError(404, "Not found")
		return sendStoredGzip(
			req,
			res,
			stamp,
			`dataset ${datasetId} version ${versionId}`,
			() => readDatasetVersionFile(dataDir, datasetId, versionId)
		)
	}

	// A version's rows are part of its dataset: written and deleted in the
	// dataset's turn, and only by a request naming the dataset's stored body
	// (`assertDatasetAt`). The tag is the BODY's; version writes don't move it.
	if (method === "PUT") {
		const gzipped = await readGzippedDatasetBody(req, res, gate)
		await inDatasetTurn(datasetTurns, datasetId, async () => {
			// No such dataset: this PUT is racing (or trailing) the dataset's
			// DELETE, and indexing it would resurrect rows the user deleted.
			// Nothing is written; a 204, mirroring the meta route's
			// anti-resurrection rule.
			if (!assertDatasetAt(req, db, datasetId)) return
			await writeDatasetVersionFile(dataDir, datasetId, versionId, gzipped)
			if (!upsertDatasetVersionRow(db, datasetId, versionId, gzipped.length)) {
				await deleteDatasetVersionFile(dataDir, datasetId, versionId)
			}
		})
		return sendEmpty(res, 204)
	}

	// Asks to remove a version; removes nothing. The server decides: a
	// version a stored chart holds or a published copy is pinned to stays,
	// whatever the tab that asked believed (423, naming it); one it cannot
	// check (no metadata, and a chart with no list on the data set) stays
	// too (424). Otherwise the removal is accepted at this body's tag, under
	// the save the request names (`x-vis-save`); the body PUT of that save
	// names it again, and its removals are checked again before that body is
	// written (see `AcceptedRemovals`). The rows themselves go with the
	// metadata write that no longer lists the version, so a save stopped
	// anywhere before its end has lost no rows.
	if (method === "DELETE") {
		const saveId = saveIdOf(req)
		if (saveId === null) {
			throw new HttpError(
				400,
				`A version removal names the save it belongs to (${SAVE_HEADER}), ` +
					"so that save's body can have it checked again."
			)
		}
		await inDatasetTurn(datasetTurns, datasetId, async () => {
			// No such dataset: nothing to remove.
			if (!assertDatasetAt(req, db, datasetId)) return
			assertRemovable(
				db,
				datasetId,
				[versionId],
				"A visualization or a published copy uses this data version, so it was not deleted."
			)
			const stamp = datasetStamp(db, datasetId)
			if (stamp === null) return
			const at = now()
			sweepRemovals(removals, at)
			const tag = stampTag(stamp)
			const group = removals.get(saveId)
			if (group === undefined) {
				removals.set(saveId, {
					datasetId,
					tag,
					versionIds: new Set([versionId]),
					expires: at + REMOVAL_LIFETIME_MS,
				})
			} else if (group.datasetId === datasetId && group.tag === tag) {
				group.versionIds.add(versionId)
			} else {
				// One save is of one data set at one tag. A save id reused for
				// another is a client fault: its body could not be checked.
				removals.delete(saveId)
				throw new HttpError(400, `${SAVE_HEADER} names a save of another data set or copy`)
			}
		})
		return sendEmpty(res, 204)
	}

	throw new HttpError(405, "Method not allowed")
}

/** Read a dataset (or dataset-version) body and gzip it for storage. Bodies
 *  arrive uncompressed (a compressed one is a 415, see `readBody`), so the
 *  stored file is always this server's own gzip output, valid by
 *  construction: one corrupt file would poison the collection GET that
 *  every session boots from. Compressed off the event loop (zlib's thread
 *  pool), so a big upload doesn't stall every other request while it
 *  compresses. One helper for both PUT arms so a hardening change can't
 *  apply to one and not the other. */
const readGzippedDatasetBody = async (
	req: IncomingMessage,
	res: ServerResponse,
	gate: BodyGate
): Promise<Buffer> => gzipAsync(await readBody(req, res, DATASET_BODY_CAP_BYTES, gate))

const gzipAsync = promisify(gzip)

/** The shared GET tail for a stored gzip file: ETag from the index stamp,
 *  304 on a match, 404 (loudly — an orphaned index row) when the file is
 *  gone, else the bytes via `sendGzipBody`. One helper for the dataset and
 *  dataset-version routes so the caching contract can't drift between them. */
const sendStoredGzip = async (
	req: IncomingMessage,
	res: ServerResponse,
	stamp: { updated_at: string; byte_size: number },
	what: string,
	read: () => Promise<Buffer | null>
): Promise<void> => {
	const etag = stampTag(stamp)
	if (req.headers["if-none-match"] === etag) {
		res.writeHead(304, { etag })
		res.end()
		return
	}
	const gzipped = await read()
	if (gzipped === null) {
		logError(`${what} is indexed but its file is missing`)
		throw new HttpError(404, "Not found")
	}
	return sendGzipBody(req, res, gzipped, etag)
}

/** Send an already-gzipped body, decompressing only for a client that cannot
 *  take gzip (curl, tests). The stored bytes go out untouched otherwise. */
const sendGzipBody = async (
	req: IncomingMessage,
	res: ServerResponse,
	gzipped: Buffer,
	etag: string
): Promise<void> => {
	const acceptsGzip = /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""))
	const headers: Record<string, string> = {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-cache",
		etag,
	}
	if (acceptsGzip) headers["content-encoding"] = "gzip"
	res.writeHead(200, headers)
	if (acceptsGzip) {
		res.end(gzipped)
		return
	}
	await new Promise<void>((resolve, reject) => {
		const gunzip = createGunzip()
		gunzip.on("error", reject)
		gunzip.on("end", resolve)
		gunzip.pipe(res)
		Readable.from(gzipped).pipe(gunzip)
	})
}

/** The metadata index: `{ "<id>": <meta> | null }` for every indexed dataset.
 *  Pure SQLite read — the data dir is never touched, so this stays fast no
 *  matter how much row data the library holds.
 *
 *  A `null` means no client has hydrated that dataset's metadata yet (rows
 *  written before schema v4, or a body PUT whose meta follow-up was lost).
 *  It is NOT an error and must never be read as "this dataset is gone": the
 *  client falls back to fetching the body and PUTs the derived meta back. */
const composeDatasetIndex = (db: DatabaseSync): string => {
	const rows = listDatasetMeta(db)
	return `{${rows
		.map(({ id, meta }) => `${JSON.stringify(id)}:${meta ?? "null"}`)
		.join(",")}}`
}

/** One dataset's body. The stored file is already gzip and every browser
 *  accepts gzip, so the common path pipes the bytes out untouched — no
 *  gunzip, no re-gzip, nothing inflated in memory. Only an identity client
 *  (curl, tests) pays for decompression.
 *
 *  Carries an ETag so a revisit costs a 304 instead of the body; the index
 *  route stays uncached because it is small and must always be current. */
const getDataset = async (
	req: IncomingMessage,
	res: ServerResponse,
	db: DatabaseSync,
	dataDir: string,
	id: string
): Promise<void> => {
	const stamp = datasetStamp(db, id)
	if (!stamp) throw new HttpError(404, "Not found")
	// Merged into whichever answer follows (200 or 304).
	res.setHeader(DATASET_META_HEADER, getDatasetMeta(db, id) === null ? "missing" : "stored")
	return sendStoredGzip(req, res, stamp, `dataset ${id}`, () =>
		readDatasetFile(dataDir, id)
	)
}

/** Stream the full dataset record without ever holding an inflated dataset in
 *  memory: each stored gzip file is decompressed straight into the response
 *  (re-compressed as one stream when the client accepts gzip — every browser
 *  does; the identity path exists for curl and tests). */
const listDatasets = async (
	req: IncomingMessage,
	res: ServerResponse,
	db: DatabaseSync,
	dataDir: string
): Promise<void> => {
	const ids = listDatasetIds(db)
	const acceptsGzip = /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""))
	const headers: Record<string, string> = {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store",
	}
	if (acceptsGzip) headers["content-encoding"] = "gzip"
	res.writeHead(200, headers)
	// Level 1: this response can be hundreds of MB of JSON; favor throughput
	// over ratio (the bulk of the bytes were only just decompressed anyway).
	const out = acceptsGzip ? createGzip({ level: 1 }) : res
	if (out !== res) (out as NodeJS.ReadWriteStream).pipe(res)

	const write = (text: string) =>
		new Promise<void>((resolve, reject) => {
			out.write(text, (error) => (error ? reject(error) : resolve()))
		})

	await write("{")
	let first = true
	for (const id of ids) {
		const gzipped = await readDatasetFile(dataDir, id)
		if (gzipped === null) {
			// Orphaned index row (file missing). Logged, skipped — the boot sweep
			// reports these too; per spec nothing tries to self-heal.
			logError(`dataset ${id} is indexed but its file is missing; skipped`)
			continue
		}
		await write(`${first ? "" : ","}${JSON.stringify(id)}:`)
		first = false
		await new Promise<void>((resolve, reject) => {
			const gunzip = createGunzip()
			gunzip.on("error", reject)
			gunzip.on("end", resolve)
			gunzip.pipe(out, { end: false })
			Readable.from(gzipped).pipe(gunzip)
		})
	}
	await write("}")
	out.end()
}

/** A content-version PUT body is `{ "v": <non-negative integer> }`. Anything
 *  else is a confused client; storing it would make the stamp meaningless. */
const parseVersionBody = (raw: string): number => {
	let parsed: unknown
	try {
		parsed = JSON.parse(raw)
	} catch {
		throw new HttpError(400, "Body must be valid JSON")
	}
	const v = (parsed as { v?: unknown } | null)?.v
	if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
		throw new HttpError(400, "Body must be { v: non-negative integer }")
	}
	return v
}

/** A JSON-collection PUT body must be a JSON object whose `id` (when present)
 *  matches the URL — a mismatch means a confused client, and silently storing
 *  it would corrupt the collection's keying. Returns the parsed object for
 *  validators that layer further rules on top. */
const assertItemJson = (body: string, id: string): Record<string, unknown> => {
	let parsed: unknown
	try {
		parsed = JSON.parse(body)
	} catch {
		throw new HttpError(400, "Body must be valid JSON")
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		throw new HttpError(400, "Body must be a JSON object")
	}
	const bodyId = (parsed as Record<string, unknown>).id
	if (bodyId !== undefined && bodyId !== id) {
		throw new HttpError(400, `Body id ${JSON.stringify(bodyId)} does not match URL id "${id}"`)
	}
	return parsed as Record<string, unknown>
}

/** A dataset meta body must be a JSON object whose `id` matches the URL, and
 *  must NOT carry row data — the whole point of the index is that it holds
 *  none. Rejecting a `rows` key keeps a confused client from quietly turning
 *  the index back into a full-corpus payload. When the body carries a
 *  `versions` array, every entry must be an object with a string `id` —
 *  those ids are what the meta route reconciles the stored versions against —
 *  and they are returned; null means the body listed no such array. */
const assertDatasetMetaJson = (body: string, id: string): string[] | null => {
	const record = assertItemJson(body, id)
	const versions = record.versions
	if (!Array.isArray(versions)) return null
	const ids: string[] = []
	for (const v of versions) {
		if (
			typeof v !== "object" ||
			v === null ||
			typeof (v as Record<string, unknown>).id !== "string"
		) {
			throw new HttpError(400, "Dataset meta versions must carry a string id")
		}
		if ("rows" in v) {
			throw new HttpError(400, "Dataset meta must not carry version rows")
		}
		ids.push((v as { id: string }).id)
	}
	// One version, one entry. A change made again after a refused save must
	// not add what is already there; this is where a client that did is told.
	if (new Set(ids).size !== ids.length) {
		throw new HttpError(400, "Dataset meta lists a version id more than once")
	}
	return ids
}
