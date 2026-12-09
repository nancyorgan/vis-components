/** HTTP storage adapter for server mode (the self-host server).
 *
 *  The `StorageContentAdapter` contract is whole-collection save — exactly
 *  right for the single-user local build, but on a shared backend a stale
 *  whole-collection write from one user would clobber another's items. This
 *  adapter closes that gap WITHOUT touching the contract or the atoms: it
 *  remembers a baseline (id → serialized item) from its last load/save and
 *  turns each whole-collection save into per-item requests —
 *
 *      changed or new vs baseline → PUT    /api/<collection>/<id>
 *      in baseline, absent now    → DELETE /api/<collection>/<id>
 *
 *  so a save only ever transmits what this session actually changed.
 *  Visuals are finer still (`classifyVisualChange`): a change that is only
 *  `updatedAt` / `updatedBy` sends nothing, and one that is only the
 *  preview sends only the picture, never a possibly-old body.
 *  Semantics are item-level last-write-wins (no accounts, no locks). Known
 *  residual, accepted for v1: if another user deletes an item this session
 *  still holds and this session then edits it, the PUT resurrects it.
 *
 *  DATASETS ARE THE EXCEPTION to last-write-wins. A data set is shared by
 *  every chart drawn from it and each chart adds versions to it, so a save
 *  made from an older copy would drop the versions other sessions added
 *  since. Every write to a stored data set therefore names, in `If-Match`,
 *  the stored body the copy being written was made from (`baseOf`); the
 *  server refuses a save from an older copy whole (412), and one that names
 *  no copy (428), and `saveDatasets` reports both as a
 *  `DatasetConflictError`. `refreshDataset` is how the atoms get the newer
 *  copy: before a change, and again after a refusal, when the change is
 *  made anew on what the server holds. APPLICATION.md §2.4b has the rules.
 *
 *  All requests are same-origin relative — the server that served the page
 *  is the API; the configured base URL is never used for reaching it.
 *
 *  CONTENT MIGRATIONS. The localStorage path gets these for free: every key
 *  holds a `{_v,data}` envelope and `loadVersioned` walks it forward. A
 *  backend stores bare items, so this adapter carries the version out of band
 *  — `/api/content-versions` holds one number per collection — and applies
 *  `CONTENT_MIGRATIONS` on load, persisting the upgrade once. That is what
 *  lets an app update reshape visuals that are already sitting on a server.
 *  Two refusals are deliberate: data stamped NEWER than this build, and a
 *  migration that throws, both fail the load rather than write something
 *  half-migrated over the user's work.
 *
 *  THE EXAMPLE SANDBOX. When the ephemeral example overlay is installed (the
 *  public seed; see ../exampleOverlay.ts) this adapter is its server-mode
 *  seam: every load merges the bundled rows in on top of the server's, every
 *  save strips them out again, and seed ids the server turns out to hold are
 *  adopted on load so an older persist-once library keeps its copies. A
 *  user's own visual that points at a seed dataset, theme or folder promotes
 *  those rows to the server first (`persistSeedPromotions`). */

import { deepEqual } from "../../../../lib/deepEqual"
import { isEmbedDocument } from "../../../../lib/embedPath"
import { stringifyJsonDangerous } from "../../../../lib/json"
import { datasetMetaFrom, isDatasetMeta } from "../datasetMeta"
import {
	adoptPersistedSeedIds,
	exampleOverlayInstalled,
	isEphemeralSeedId,
	overlayDatasetIndex,
	overlayDatasets,
	overlayFolders,
	overlayVisuals,
	promoteSeedReferences,
	seedDataset,
	stripSeedDatasets,
	stripSeedFolders,
	stripSeedThemes,
	stripSeedVisuals,
	type SeedPromotions,
} from "../exampleOverlay"
import type { UserFont } from "../fontLibrary"
import { withStockFolderNames } from "../stockFolders"
import type {
	Dataset,
	DatasetMeta,
	EmbedInstance,
	Folder,
	SavedTheme,
	Visual,
} from "../types"
import type { DatasetDeleteOutcome, StorageContentAdapter } from "./adapter"
import {
	DatasetConflictError,
	DatasetGoneError,
	DatasetInUseError,
	DatasetUncheckedError,
	ServerRefusedError,
	withSaveOutcomes,
	type DatasetSaveOutcome,
} from "./datasetConflict"
import {
	putDatasetMeta,
	putChangedVersionsVia,
	writeDatasetTriplet,
	type StorageAnswer,
	type StorageRequest,
} from "./datasetTriplet"
import { CONTENT_MIGRATIONS } from "./migrations"
import { noteSignIn } from "./signInLapsed"
import {
	assertNotStale,
	contentVersionHeader,
	StaleBuildError,
	staleBuildErrorFrom,
} from "./staleBuild"
import { pngFileFromDataUrl, thumbnailFormData } from "./thumbnailUpload"
import { migrateVersioned } from "./versioning"

type Baseline = Map<string, string>

/** The one row the shared `settings` collection holds today: which theme
 *  seeds new visualizations, for every user of this server. */
const DEFAULT_THEME_SETTING_ID = "default-theme"

const serialize = (value: unknown): string =>
	stringifyJsonDangerous(value as never)

/** Every call to the API goes through here so a 401 — the sign-in proxy
 *  saying the session lapsed — raises the banner (`signInLapsed.ts`),
 *  whatever the caller then does with the failure. */
const apiFetch = async (input: string, init?: RequestInit): Promise<Response> =>
	noteSignIn(await fetch(input, init))

/** A conditional write the server refused: what it holds is no longer what
 *  the `If-Match` tag named (412), or the write named no copy of a data set
 *  the server holds (428). Either way nothing was written and the copy the
 *  write was made from is not the one to change. Only data set writes are
 *  conditional, and `saveDatasets` reports this as a `DatasetConflictError`. */
class PreconditionFailedError extends Error {}

/** The status the server refuses a delete of data in use with (see
 *  `DATASET_IN_USE_STATUS` in server/src/routes.ts). */
const IN_USE_STATUS = 423

/** The status the server refuses a removal or a data set delete with when
 *  it cannot check what uses it: the data set's metadata is missing
 *  (`DATASET_VERSIONS_UNKNOWN_STATUS`). */
const DATASET_VERSIONS_UNKNOWN_STATUS = 424

/** A response's entity tag, null when it carries none. Without a `W/`
 *  prefix: a proxy that re-compresses a response marks its tag weak, and the
 *  server matches `If-Match` and `If-None-Match` against the strong form
 *  only, so a tag sent back as received would never match again. */
const etagOf = (response: Response): string | null =>
	(response.headers as Headers | undefined)?.get("etag")?.replace(/^W\//, "") ?? null

/** A data set read's answer says here whether the stored body's metadata is
 *  stored too ("stored") or not ("missing"). */
const DATASET_META_HEADER = "x-vis-dataset-meta"

/** The version ids a 423 answer names as refused (`{ error, versionIds }`),
 *  empty when it names none or its body cannot be read: an older server, or
 *  a whole data set's delete. */
const refusedVersionIds = async (response: Response): Promise<string[]> => {
	try {
		const body = (await response.json()) as { versionIds?: unknown } | null
		const ids = body?.versionIds
		return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []
	} catch {
		return []
	}
}

/** One write. Every write to a versioned collection names the content
 *  version this build writes (`contentVersionHeader`); a 409 is the server
 *  refusing a build behind its schema (`staleBuild.ts`), after which no
 *  further write is attempted until the page reloads. Resolves the
 *  response's `ETag` (null when it has none). */
const request = async (
	method: "PUT" | "DELETE",
	collection: string,
	id: string,
	body?: BodyInit,
	headers?: Record<string, string>
): Promise<StorageAnswer> => {
	const what = `${method} /api/${collection}/${id}`
	assertNotStale(what)
	const response = await apiFetch(
		`/api/${collection}/${encodeURIComponent(id)}`,
		{ method, body, headers: { ...contentVersionHeader(collection), ...headers } }
	)
	if (!response.ok) {
		if (response.status === 412 || response.status === 428) {
			throw new PreconditionFailedError(`${what} refused: the stored copy changed`)
		}
		if (response.status === IN_USE_STATUS) {
			throw new DatasetInUseError(undefined, await refusedVersionIds(response))
		}
		if (response.status === DATASET_VERSIONS_UNKNOWN_STATUS) {
			throw new DatasetUncheckedError(undefined, await refusedVersionIds(response))
		}
		throw staleBuildErrorFrom(response, what) ?? new ServerRefusedError(what, response.status)
	}
	return { etag: etagOf(response) }
}

const loadCollection = async <T>(collection: string): Promise<T> => {
	const response = await apiFetch(`/api/${collection}`)
	if (!response.ok) {
		throw new Error(`GET /api/${collection} failed: ${response.status}`)
	}
	return (await response.json()) as T
}

/** Diff `next` against `baseline` and issue per-item requests. Successful
 *  requests update the baseline immediately (so a partial failure retries
 *  only what actually failed on the next save); the first failure is
 *  rethrown after everything settles.
 *
 *  Without `deleteOne` this PUTs what changed and NOTHING else — no delete
 *  inference. That is the mode for collections whose in-memory copy is a
 *  subset of the store (datasets, whose bodies load on demand), where an
 *  absent id means "not loaded", never "deleted". */
const syncCollection = async (
	baseline: Baseline,
	next: Map<string, string>,
	putOne: (id: string, serialized: string, previous: string | undefined) => Promise<void>,
	deleteOne?: (id: string) => Promise<void>
): Promise<void> => {
	const ops: Promise<void>[] = []
	for (const [id, serialized] of next) {
		const previous = baseline.get(id)
		if (previous === serialized) continue
		ops.push(
			putOne(id, serialized, previous).then(() => {
				baseline.set(id, serialized)
			})
		)
	}
	if (deleteOne) {
		for (const id of baseline.keys()) {
			if (next.has(id)) continue
			ops.push(
				deleteOne(id).then(() => {
					baseline.delete(id)
				})
			)
		}
	}
	const results = await Promise.allSettled(ops)
	const failure = results.find((r) => r.status === "rejected")
	if (failure) throw (failure as PromiseRejectedResult).reason
}

/** Last-serialized object reference per id, per collection. Serializing is
 *  the expensive half of a diff — a dataset body can be hundreds of megabytes
 *  — and the atoms treat content immutably, so an unchanged reference is a
 *  sound proxy for an unchanged serialization. Without this, renaming one
 *  dataset re-stringifies the entire store just to discover that nothing else
 *  moved. */
const serializedCache = new WeakMap<object, string>()

const serializeCached = (item: unknown): string => {
	if (typeof item !== "object" || item === null) return serialize(item)
	const hit = serializedCache.get(item)
	if (hit !== undefined) return hit
	const text = serialize(item)
	serializedCache.set(item, text)
	return text
}

const toMap = (items: { id: string }[]): Map<string, string> =>
	new Map(items.map((item) => [item.id, serializeCached(item)]))

const recordToMap = (record: Record<string, unknown>): Map<string, string> =>
	new Map(Object.entries(record).map(([id, item]) => [id, serializeCached(item)]))

const setBaseline = (baseline: Baseline, entries: Map<string, string>): void => {
	baseline.clear()
	for (const [id, serialized] of entries) baseline.set(id, serialized)
}

const JSON_HEADERS = { "content-type": "application/json" }

/** The header the thumbnail route reads as the picture's capture stamp
 *  (`Visual.thumbnailAt`), stored without touching anything else. */
export const THUMBNAIL_AT_HEADER = "x-vis-thumbnail-at"

const thumbnailAtHeader = (thumbnailAt: unknown): Record<string, string> =>
	typeof thumbnailAt === "number" && Number.isInteger(thumbnailAt) && thumbnailAt >= 0
		? { [THUMBNAIL_AT_HEADER]: String(thumbnailAt) }
		: {}

/** A visual's fields that are NOT its body: the save bookkeeping a save
 *  restamps (`updatedAt`, `updatedBy`) and the preview, which travels on
 *  its own route. */
type VisualExtras = {
	thumbnail?: string | null
	thumbnailAt?: number
	updatedAt?: number
	updatedBy?: unknown
}

const visualBody = (visual: Record<string, unknown>): Record<string, unknown> => {
	const {
		thumbnail: _thumbnail,
		thumbnailAt: _thumbnailAt,
		updatedAt: _updatedAt,
		updatedBy: _updatedBy,
		...body
	} = visual as Record<string, unknown> & VisualExtras
	return body
}

/** What a visual's change against its baseline amounts to:
 *   - "body"  — the chart itself changed (or there is no baseline): PUT it;
 *   - "thumbnail" — only the preview (`thumbnail` / `thumbnailAt`) moved,
 *     so only the picture goes up;
 *   - "none" — nothing but `updatedAt` / `updatedBy`, which never justify
 *     a write: an old in-memory copy restamped by a save that changed
 *     nothing would otherwise overwrite a newer stored chart.
 *  Compared structurally (key order and absent-vs-undefined don't count),
 *  since a row read from the server and one built by a save spell the same
 *  content in different key orders. */
const classifyVisualChange = (
	next: Record<string, unknown> & VisualExtras,
	previous: (Record<string, unknown> & VisualExtras) | undefined
): "body" | "thumbnail" | "none" => {
	if (previous === undefined) return "body"
	if (!deepEqual(visualBody(next), visualBody(previous))) return "body"
	if (next.thumbnail === previous.thumbnail && next.thumbnailAt === previous.thumbnailAt)
		return "none"
	// Clearing a preview is a body write (the explicit null in the JSON);
	// the thumbnail route only ever carries a picture.
	if (typeof next.thumbnail !== "string" && typeof previous.thumbnail === "string")
		return "body"
	return "thumbnail"
}

/** Whether this document will ever render a thumbnail.
 *
 *  An embed is its own document — it shows one chart and never the library —
 *  so it has no use for a single base64 PNG, let alone every one of them.
 *  That covers user-facing embeds AND the hidden capture iframes the
 *  thumbnail pipeline boots, which are the heaviest repeat offenders. The
 *  route knowledge lives in `lib/embedPath` beside the route itself, not
 *  here — a rename can't silently change this adapter's payload shape.
 *
 *  Saving back a visual read this way is safe: the server distinguishes an
 *  absent `thumbnail` key ("leave the stored one alone") from an explicit
 *  null ("clear it"). */
const wantsThumbnails = (): boolean => !isEmbedDocument()

/** The ONE content-version stamp policy, shared by the eager path
 *  (`upgraded`) and the lazy gate (`ensureDatasetsCurrent`) so the two can
 *  never drift on a load-bearing invariant:
 *   - absent stamp → "adopt": the rows were written by a build at the
 *     CURRENT shape, so stamp it. NEVER v0 — reading absent as v0 would
 *     re-run every migration over already-current data.
 *   - stamped ahead → throw: written by a newer build; migrations only run
 *     forward, and saving back what an old build makes of a new shape drops
 *     whatever the new shape added.
 *   - stamped behind → "behind": migrate forward, once per server. */
const stampAction = (
	collection: string,
	stored: number | undefined,
	currentVersion: number
): "current" | "adopt" | "behind" => {
	if (stored === undefined) return "adopt"
	if (stored > currentVersion) {
		throw new Error(
			`Server "${collection}" is at content version ${stored}, but this ` +
				`build only understands ${currentVersion}. Refusing to load ` +
				`rather than risk overwriting newer data — reload to pick up the ` +
				`newer build.`
		)
	}
	return stored === currentVersion ? "current" : "behind"
}

/** `raw`, stored at content version `stored`, brought forward to this
 *  build's. Throws rather than answer a half-migrated value. */
const migrateForward = <T>(collection: string, stored: number, raw: T): T => {
	const spec = CONTENT_MIGRATIONS[collection]
	if (!spec) return raw
	// `migrateVersioned` signals failure by returning the fallback it was
	// given, so hand it an identity no real value can collide with. Never
	// dereferenced — only compared.
	const failed = {} as T
	const next = migrateVersioned<T>(
		{ _v: stored, data: raw },
		spec.currentVersion,
		spec.migrations,
		failed,
		undefined,
		undefined,
		collection
	)
	if (next === failed) {
		throw new Error(
			`Migrating server "${collection}" from content version ${stored} to ` +
				`${spec.currentVersion} failed. Refusing to load rather than write ` +
				`a half-migrated collection.`
		)
	}
	return next
}

/** Every stamped content version, or `{}` when the server has none — which
 *  covers both a brand-new server and one older than this bundle (the route
 *  404s). `upgraded` treats both the same way. */
const fetchContentVersions = async (): Promise<Record<string, number>> => {
	const response = await apiFetch("/api/content-versions")
	if (response.status === 404) return {}
	if (!response.ok) {
		throw new Error(`GET /api/content-versions failed: ${response.status}`)
	}
	return (await response.json()) as Record<string, number>
}

/** Run `work` over `items` at most `limit` at a time. The hydration pass
 *  downloads full dataset bodies — unbounded parallelism would inflate the
 *  whole corpus at once, and strictly serial made the first post-deploy boot
 *  take the sum of every download. */
const boundedMap = async <T, R>(
	items: readonly T[],
	limit: number,
	work: (item: T) => Promise<R>
): Promise<R[]> => {
	const results: R[] = Array.from({ length: items.length })
	let nextIndex = 0
	const workers = Array.from(
		{ length: Math.min(limit, items.length) },
		async () => {
			while (nextIndex < items.length) {
				const i = nextIndex++
				results[i] = await work(items[i] as T)
			}
		}
	)
	await Promise.all(workers)
	return results
}

export const createHttpStorageAdapter = (): StorageContentAdapter => {
	const baselines = {
		visuals: new Map<string, string>(),
		folders: new Map<string, string>(),
		datasets: new Map<string, string>(),
		embedInstances: new Map<string, string>(),
		themes: new Map<string, string>(),
		fonts: new Map<string, string>(),
	}

	/** Version ids the server is known to hold per dataset, maintained from
	 *  every index load, hydration and save. This is what lets a save DELETE
	 *  the per-version bodies of versions the user removed — the upsert diff
	 *  can't infer them, and leaving them meant the server kept serving
	 *  deleted rows forever. */
	const knownVersionIds = new Map<string, Set<string>>()
	/** The end of each data set's queue of saves still in flight
	 *  (`saveDatasets`); an entry is dropped once its queue drains. */
	const datasetWriteTails = new Map<string, Promise<void>>()

	/** Last-written ROWS array per `<datasetId>:<versionId>`, held weakly.
	 *  The atoms treat datasets immutably, so an unchanged rows reference
	 *  means the stored body is current and the PUT can be skipped — keyed on
	 *  the rows rather than the version object so a metadata-only edit (a
	 *  version note) doesn't re-upload them — without pinning row arrays in
	 *  memory for the tab's life. A GC'd entry just re-PUTs. Maintained by
	 *  the shared `syncDatasetVersions`. */
	const writtenVersions = new Map<string, WeakRef<object>>()

	/** The entity tag of the stored body `baselines.datasets` holds the text
	 *  of: the last body of each data set this adapter read or saved. The
	 *  pair is only a content check — a copy whose text equals the baseline
	 *  IS that stored body (`storedCopy`). It is NOT what a save is made
	 *  conditional on: that comes from the copy being saved (`baseOf`),
	 *  because a read that never reached the session's memory moves this
	 *  pair while the session still holds, and edits, an older copy. When a
	 *  save's body lands but the rest of the save fails, the text is dropped
	 *  and the tag is that body's (see `putDatasetTriplet`). */
	const datasetTags = new Map<string, string>()

	/** Each data set's body tag as of this session's read of the library
	 *  index (`GET /api/dataset-tags`): what a delete of a data set this
	 *  session never opened names, so a data set changed since the index was
	 *  read is not deleted on the strength of an old listing. Empty when the
	 *  server does not answer that path (one from before it): every such
	 *  delete then names no tag and is refused (428) until a reload. */
	const indexTags = new Map<string, string>()
	/** The last read of those tags failed (no answer, an error, or a server
	 *  from before the path): a delete that names no tag is refused because
	 *  this session could not learn which copy is stored, not because the
	 *  data set changed (`untagged`). */
	let indexTagsFailed = false

	/** A stored body as one in-memory copy relates to it: its entity tag
	 *  (null when the server named none) and the version ids it holds. */
	type StoredBody = { tag: string | null; versionIds: ReadonlySet<string> }
	/** The copies that ARE a stored body: read from the server, or saved
	 *  whole by this session. */
	const storedAs = new WeakMap<Dataset, StoredBody>()
	/** Copies whose BODY the server took but whose save then failed (a
	 *  version's rows or the metadata). The stored body is this copy's, so
	 *  the retry — and any change made from this copy — names its tag. */
	const bodyStoredAs = new WeakMap<Dataset, StoredBody>()
	/** An unsaved copy → the copy a save of it is made from: the nearest
	 *  copy it descends from (`saveDatasets`' `previous`, and back) that is
	 *  a stored body, or whose body landed, or whose save is still queued or
	 *  on its way (`writesPending`: it may yet become one). Followed back to
	 *  a stored body by `baseOf`. A copy in between — an unsaved copy whose
	 *  save failed, or was never sent, and that a newer copy replaced —
	 *  needs no link and no text of its own: the newer copy holds every
	 *  change it held. So a link skips such copies (`linkChange`, and again
	 *  in `baseOf` once a save ahead of it ends), and is cut the moment a
	 *  copy becomes a stored body (`settled`). Kept, each copy would hold
	 *  the whole chain of earlier copies alive, each with its serialized
	 *  text (`serializedCache`): a full body per edit while saves fail. */
	const changedFrom = new WeakMap<Dataset, Dataset>()

	/** The copies of each data set whose save is queued or on its way, in
	 *  the order they were asked for (a copy asked twice is listed twice).
	 *  One data set's saves run in that order (`datasetWriteTails`). */
	const writesPending = new Map<string, Dataset[]>()
	const writeQueued = (dataset: Dataset): void => {
		const queue = writesPending.get(dataset.id)
		if (queue) queue.push(dataset)
		else writesPending.set(dataset.id, [dataset])
	}
	const writeEnded = (dataset: Dataset): void => {
		const queue = writesPending.get(dataset.id)
		const at = queue?.indexOf(dataset) ?? -1
		if (!queue || at < 0) return
		queue.splice(at, 1)
		if (queue.length === 0) writesPending.delete(dataset.id)
	}
	/** Whether a save of `dataset` itself is queued or on its way. */
	const isWriting = (dataset: Dataset): boolean =>
		writesPending.get(dataset.id)?.includes(dataset) ?? false
	/** Whether a save of another copy of the data set, asked for before any
	 *  of `dataset`'s own, has yet to end: until it does, what is stored can
	 *  still change. */
	const earlierWritePending = (dataset: Dataset): boolean => {
		const queue = writesPending.get(dataset.id)
		if (!queue) return false
		const own = queue.indexOf(dataset)
		return own === -1 ? queue.length > 0 : own > 0
	}
	/** A copy a save may still need: a stored body, one whose body landed,
	 *  or one whose save may yet land. */
	const anchors = (copy: Dataset): boolean =>
		storedAs.has(copy) || bodyStoredAs.has(copy) || isWriting(copy)

	/** Record that `dataset` was changed from `before`, linked to the
	 *  nearest copy at or behind `before` that a save may still need
	 *  (`anchors`); the copies skipped are left to be let go. */
	const linkChange = (dataset: Dataset, before: Dataset): void => {
		let anchor = before
		for (let back = changedFrom.get(anchor); back !== undefined && !anchors(anchor); ) {
			anchor = back
			back = changedFrom.get(anchor)
		}
		changedFrom.set(dataset, anchor)
	}

	/** Data sets whose stored body, at the tag held here, has no stored
	 *  metadata (or rows) that this adapter must finish writing: its own body
	 *  landed and a later step did not, or a save whose answer never came
	 *  turned out to be stored without them (`uncertainSaves`). While the
	 *  copy in memory is that body, it is not saved (`isWhole`), and its
	 *  next save writes the rows and metadata under that tag
	 *  (`finishDatasetSave`) instead of sending nothing. */
	const metaPending = new Map<string, string | null>()
	/** Data sets a save of which failed before this adapter knew whether its
	 *  body landed (no answer, or a refusal after an earlier try may have
	 *  landed). The next read of the data set asks the server whether the
	 *  stored body's metadata is missing (`x-vis-dataset-meta`). */
	const uncertainSaves = new Set<string>()

	const versionIdsOf = (dataset: Dataset): Set<string> =>
		new Set((dataset.versions ?? []).map((v) => v.id))

	/** `dataset` is a stored body now: nothing it was changed from is needed
	 *  again. */
	const settled = (dataset: Dataset): void => {
		changedFrom.delete(dataset)
	}

	/** Record `dataset` as the stored body at `tag`. Whatever an earlier
	 *  half-finished save recorded of it (`bodyStoredAs`) is older than this:
	 *  kept, `baseOf` would name that older tag first. */
	const markStored = (dataset: Dataset, tag: string | null, serialized: string): void => {
		storedAs.set(dataset, { tag, versionIds: versionIdsOf(dataset) })
		bodyStoredAs.delete(dataset)
		settled(dataset)
		baselines.datasets.set(dataset.id, serialized)
		if (tag) datasetTags.set(dataset.id, tag)
		else datasetTags.delete(dataset.id)
		knownVersionIds.set(dataset.id, versionIdsOf(dataset))
	}

	/** The stored body `dataset` is, if it is one: a copy read or saved, or
	 *  one whose text is exactly the last body this adapter saw stored —
	 *  but not while a save of an earlier copy is still to land: that save
	 *  will change what is stored (an edit undone while the edit's own save
	 *  was queued matched the old body, counted as stored, and was never
	 *  sent; the queued save then stored the edit). */
	const storedCopy = (dataset: Dataset): StoredBody | null => {
		const known = storedAs.get(dataset)
		if (known) return known
		if (earlierWritePending(dataset)) return null
		if (baselines.datasets.get(dataset.id) !== serializeCached(dataset)) return null
		const adopted = {
			tag: datasetTags.get(dataset.id) ?? null,
			versionIds: versionIdsOf(dataset),
		}
		storedAs.set(dataset, adopted)
		settled(dataset)
		return adopted
	}

	/** Whether `dataset` is stored whole: it is the stored body, and that
	 *  body's metadata is not one this adapter still has to write. */
	const isWhole = (dataset: Dataset): boolean => {
		const stored = storedCopy(dataset)
		if (stored === null) return false
		return !(metaPending.has(dataset.id) && metaPending.get(dataset.id) === stored.tag)
	}

	/** The stored body a save of `dataset` is made from: the copy itself
	 *  when its body already landed, else the nearest copy it was changed
	 *  from that is a stored body. Null when there is none — a data set new
	 *  to the server, or a copy of unknown origin, whose save then names no
	 *  tag and is refused if the server holds that data set. */
	const baseOf = (dataset: Dataset): StoredBody | null => {
		// A save ahead of this one may have ended since the link was made,
		// leaving its copy one that is no longer needed: link past it.
		const before = changedFrom.get(dataset)
		if (before !== undefined) linkChange(dataset, before)
		for (
			let copy: Dataset | undefined = dataset;
			copy !== undefined;
			copy = changedFrom.get(copy)
		) {
			const stored = bodyStoredAs.get(copy) ?? storedAs.get(copy)
			if (stored) return stored
		}
		return null
	}

	/** Drop what this adapter knows of data set `id`'s stored body, once
	 *  the store no longer holds it (deleted here or by someone else). */
	const forgetStoredDataset = (id: string): void => {
		for (const versionId of knownVersionIds.get(id) ?? []) {
			writtenVersions.delete(`${id}:${versionId}`)
		}
		knownVersionIds.delete(id)
		baselines.datasets.delete(id)
		datasetTags.delete(id)
		indexTags.delete(id)
		metaPending.delete(id)
		uncertainSaves.delete(id)
	}

	/** In-memory data set copies that `refreshDataset` replaced with the
	 *  server's. A whole-record save asked for before the replacement still
	 *  holds the old copy and is skipped: what it carried is made again on
	 *  the server's copy by the caller. */
	const supersededDatasets = new WeakSet<Dataset>()

	const putJson = (collection: string) => async (id: string, serialized: string) => {
		await request("PUT", collection, id, serialized, JSON_HEADERS)
	}
	const deleteFrom = (collection: string) => async (id: string) => {
		await request("DELETE", collection, id)
	}

	/** The thumbnail data URL the server is known to hold per visual, from
	 *  the last load and every upload since. A visual's thumbnail is not in
	 *  the JSON it saves (see `putVisual`), so the diff over serialized
	 *  visuals can't tell "the name changed" from "the preview changed"; this
	 *  is what spares an unchanged preview a re-upload on every rename. */
	const uploadedThumbnails = new Map<string, string>()

	/** Save one visual. Its JSON goes up WITHOUT the thumbnail — the server
	 *  reads an absent key as "leave the stored preview alone" — and the
	 *  preview itself follows as a multipart PNG file when it differs from
	 *  what the server holds. An explicit `thumbnail: null` stays in the
	 *  JSON: that is the clear. The JSON lands first so the thumbnail route
	 *  finds its row (a new visual) and so a failed upload leaves the body
	 *  saved; the baseline only moves when BOTH land (`syncCollection`), so
	 *  a failed upload retries on the next save — the body PUT it repeats is
	 *  idempotent.
	 *
	 *  A thumbnail that is not a decodable PNG data URL (nothing in the app
	 *  produces one, but a bundle could carry one) is left out entirely:
	 *  never inline, which is the shape the WAF rejects, and never uploaded,
	 *  which the server would 400 on every retry. The server keeps whatever
	 *  preview it held, and the library's thumbnail refresh replaces it. */
	const uploadThumbnail = async (
		id: string,
		png: File,
		thumbnail: string,
		thumbnailAt: unknown
	): Promise<void> => {
		await request(
			"PUT",
			`visuals/${encodeURIComponent(id)}`,
			"thumbnail",
			thumbnailFormData(png),
			thumbnailAtHeader(thumbnailAt)
		)
		uploadedThumbnails.set(id, thumbnail)
	}
	/** `previous` is the baseline serialization: a change that is only
	 *  `updatedAt` / `updatedBy` sends nothing, and one that is only the
	 *  preview sends only the picture (its stamp in `x-vis-thumbnail-at`)
	 *  — never the body, which in the library is often a copy older than
	 *  what the server holds (see `classifyVisualChange`). */
	const putVisual = async (
		id: string,
		serialized: string,
		previous?: string
	): Promise<void> => {
		const parsed = JSON.parse(serialized) as Record<string, unknown> & VisualExtras
		const change = classifyVisualChange(
			parsed,
			previous === undefined
				? undefined
				: (JSON.parse(previous) as Record<string, unknown> & VisualExtras)
		)
		if (change === "none") return
		const { thumbnail, ...rest } = parsed
		if (change === "thumbnail") {
			// Not a decodable PNG: nothing the route would take (see below).
			const png = typeof thumbnail === "string" ? pngFileFromDataUrl(thumbnail) : null
			if (png === null || typeof thumbnail !== "string") return
			await uploadThumbnail(id, png, thumbnail, parsed.thumbnailAt)
			return
		}
		if (typeof thumbnail !== "string") {
			await putJson("visuals")(id, serialized)
			if (thumbnail === null) uploadedThumbnails.delete(id)
			return
		}
		await putJson("visuals")(id, serialize(rest))
		const png = pngFileFromDataUrl(thumbnail)
		if (png === null || uploadedThumbnails.get(id) === thumbnail) return
		await uploadThumbnail(id, png, thumbnail, parsed.thumbnailAt)
	}
	const deleteVisual = async (id: string): Promise<void> => {
		await deleteFrom("visuals")(id)
		uploadedThumbnails.delete(id)
	}
	/** What a fresh load says the server holds. Replaces, never merges: a
	 *  stale entry would skip an upload the server actually needs. */
	const adoptUploadedThumbnails = (visuals: Visual[]): void => {
		uploadedThumbnails.clear()
		for (const v of visuals) {
			if (typeof v.thumbnail === "string") uploadedThumbnails.set(v.id, v.thumbnail)
		}
	}
	// One fetch per session, shared by every collection's load.
	let versionsCache: Promise<Record<string, number>> | null = null
	const contentVersions = (): Promise<Record<string, number>> =>
		(versionsCache ??= fetchContentVersions())

	const stampVersion = async (
		collection: string,
		version: number
	): Promise<void> => {
		try {
			await request(
				"PUT",
				"content-versions",
				collection,
				serialize({ v: version }),
				JSON_HEADERS
			)
			;(await contentVersions())[collection] = version
		} catch (error) {
			// Non-fatal: the items in hand are correct either way. Failing to
			// stamp just means the next session re-derives the same answer.
			// eslint-disable-next-line no-console
			console.warn(
				`[vis-components] could not stamp content version for ${collection}`,
				error
			)
		}
	}

	/** The migration gate for every lazy dataset read.
	 *
	 *  The eager path got `CONTENT_MIGRATIONS`, the newer-than-this-build
	 *  refusal, and version stamping for free by flowing through `upgraded()`.
	 *  The lazy paths (index, per-version rows, single body) don't — so they
	 *  all await this first. Cheap in the steady state: the versions record is
	 *  fetched once per session, and matching stamps resolve immediately.
	 *  A behind-stamp triggers ONE migrate-and-write-back pass over every
	 *  stored data set (`migrateStoredDatasets`), stamped only when all of it
	 *  landed, and an ahead-stamp refuses, exactly like `upgraded()`.
	 *  Memoized; reset on failure so a transient error doesn't wedge every
	 *  later read, and the next read runs the pass again. */
	let datasetsCurrentPromise: Promise<void> | null = null
	const ensureDatasetsCurrent = (): Promise<void> => {
		datasetsCurrentPromise ??= (async () => {
			const spec = CONTENT_MIGRATIONS["datasets"]
			if (!spec) return
			const stored = (await contentVersions())["datasets"]
			const action = stampAction("datasets", stored, spec.currentVersion)
			if (action === "adopt") {
				await stampVersion("datasets", spec.currentVersion)
			} else if (action === "behind") {
				// The one expensive case, once per server per version bump.
				const refused = await migrateStoredDatasets(stored as number)
				// One data set refused every time leaves the rest of the
				// library usable: listed, and readable but for that one. Not
				// stamped, so the next session tries again.
				if (refused.length === 0) await stampVersion("datasets", spec.currentVersion)
				else for (const id of refused) leftBehind.add(id)
			}
		})()
		datasetsCurrentPromise.catch(() => {
			datasetsCurrentPromise = null
		})
		return datasetsCurrentPromise
	}

	/** One whole dataset body, or null when the server doesn't have it. Also
	 *  seeds the diff baseline: a body read into memory is exactly what a
	 *  later save will diff against, so recording it here means an unchanged
	 *  dataset is never re-uploaded. */
	const loadWholeDataset = async (id: string): Promise<Dataset | null> => {
		const response = await apiFetch(`/api/datasets/${encodeURIComponent(id)}`)
		if (response.status === 404) return null
		if (!response.ok) {
			throw new Error(`GET /api/datasets/${id} failed: ${response.status}`)
		}
		// The response text IS the serialization to diff against — bodies are
		// written by this client's own serializer, so re-stringifying the parsed
		// object (a second full traversal of a possibly-hundreds-of-MB body, on
		// the interactive open path) only reproduced it. Seeding the cache keeps
		// serializeCached agreeing with the baseline.
		return adoptDatasetBody(response)
	}

	/** Take a `GET /api/datasets/<id>` answer as what the server holds: the
	 *  parsed body, recorded as the stored body at the answer's tag. Whoever
	 *  holds the returned copy holds that tag with it (`storedAs`). When
	 *  `local`, a copy in memory, has exactly the stored text, `local` itself
	 *  is that body and is returned: the rows it was saved with stay the ones
	 *  recorded as written. */
	const adoptDatasetBody = async (response: Response, local?: Dataset): Promise<Dataset> => {
		const tag = etagOf(response)
		const text = await response.text()
		const same = local !== undefined && serializeCached(local) === text
		const dataset = same ? local : (JSON.parse(text) as Dataset)
		if (!same) serializedCache.set(dataset, text)
		markStored(dataset, tag, text)
		// Whether this body's metadata is ours to finish: it is our own body
		// whose last steps did not land, or a save of ours whose answer never
		// came may be what is stored, or the stored text IS the copy in
		// memory (a body of ours that landed though we heard a refusal: a
		// retrying proxy sent it again, and the repeat was refused, 412). The
		// server says whether it is missing; one that does not say (an older
		// server) leaves what we knew.
		const id = dataset.id
		const meta = (response.headers as Headers | undefined)?.get(DATASET_META_HEADER)
		const ownPending = metaPending.has(id) && metaPending.get(id) === tag
		const ours = ownPending || uncertainSaves.has(id) || same
		uncertainSaves.delete(id)
		if (ours && meta !== "stored" && (meta === "missing" || ownPending)) metaPending.set(id, tag)
		else metaPending.delete(id)
		return dataset
	}

	/** One whole save of `dataset`, through the shared write sequence
	 *  (`datasetTriplet.ts`: removed versions asked for first, the whole
	 *  body, the changed versions' rows, the metadata last — the order is
	 *  load-bearing and lives there so it can't drift), made from the stored
	 *  body `baseOf` names. Records the copy as stored when all of it lands;
	 *  when only the body does, records that (`bodyStoredAs`) and throws.
	 *
	 *  The server refuses each version delete on its own (423, naming that
	 *  version), and the body too when a chart took up a removed version
	 *  after its delete was accepted (423, naming every such version).
	 *  Every delete is answered before the save stops, so the one
	 *  `DatasetInUseError` this throws names every version refused, and the
	 *  store takes back just those removals; one that named none makes it
	 *  name none, since then any removal may have been refused. */
	const putDatasetTriplet = async (dataset: Dataset, serialized: string): Promise<void> => {
		const base = baseOf(dataset)
		const refused: string[] = []
		let unnamed = false
		/** A refusal that was "in use", not "cannot check". */
		let held = false
		let bodyStored = false
		const noting: StorageRequest = async (...args) => {
			try {
				return await request(...args)
			} catch (error) {
				if (error instanceof DatasetInUseError) {
					if (error.versionIds.length === 0) unnamed = true
					for (const id of error.versionIds) refused.push(id)
					if (!(error instanceof DatasetUncheckedError)) held = true
				}
				throw error
			}
		}
		let tag: string | null
		try {
			tag = await writeDatasetTriplet(noting, dataset, serialized, {
				baseTag: base?.tag,
				priorVersionIds: base?.versionIds,
				written: writtenVersions,
				onBodyStored: (bodyTag) => {
					bodyStored = true
					bodyStoredAs.set(dataset, { tag: bodyTag, versionIds: versionIdsOf(dataset) })
					settled(dataset)
					// Until the rows and metadata land, they are ours to write.
					metaPending.set(dataset.id, bodyTag)
					uncertainSaves.delete(dataset.id)
					// The body the baseline holds the text of is no longer the
					// stored one, and this copy is not a whole save yet. Left in
					// place, a later copy that undoes this change (add a
					// version, then remove it) matched the OLD text, counted as
					// stored, and was never sent: the server kept the version.
					// No copy is taken as stored by its text until a whole save
					// or a read lands again.
					baselines.datasets.delete(dataset.id)
					if (bodyTag) datasetTags.set(dataset.id, bodyTag)
					else datasetTags.delete(dataset.id)
				},
			})
		} catch (error) {
			// No answer that says nothing was written (none came, or a server
			// error a proxy may have sent after the body landed): whether the
			// body is stored is unknown, and the next read of it asks.
			const answeredUnwritten =
				error instanceof PreconditionFailedError ||
				error instanceof DatasetInUseError ||
				error instanceof StaleBuildError ||
				(error instanceof ServerRefusedError && error.status < 500)
			if (!bodyStored && !answeredUnwritten) uncertainSaves.add(dataset.id)
			if (error instanceof DatasetInUseError) {
				const ids = unnamed ? [] : [...new Set(refused)]
				throw held
					? new DatasetInUseError(error.message, ids)
					: new DatasetUncheckedError(error.message, ids)
			}
			throw error
		}
		markStored(dataset, tag, serialized)
		metaPending.delete(dataset.id)
	}

	/** Finish a save whose body is stored and whose rows or metadata are not
	 *  (`metaPending`): the rows not recorded as written, then the metadata,
	 *  both under that body's tag, so neither lands over a body someone else
	 *  has written since (412: their save writes its own). */
	const finishDatasetSave = async (dataset: Dataset, stored: StoredBody): Promise<void> => {
		await putChangedVersionsVia(request, dataset, writtenVersions, stored.tag)
		await putDatasetMeta(request, dataset.id, datasetMetaFrom(dataset), stored.tag)
		if (metaPending.get(dataset.id) === stored.tag) metaPending.delete(dataset.id)
		markStored(dataset, stored.tag, serializeCached(dataset))
	}

	/** How many times one data set is read and brought forward again after
	 *  its save was refused. */
	const MAX_MIGRATION_ATTEMPTS = 3

	/** Data sets the content-migration pass could not bring forward this
	 *  session because their save was refused every time it was tried
	 *  (`migrateStoredDatasets`). The library still lists them; a read of
	 *  one is refused rather than hand this build a body in a shape it does
	 *  not read. The next session's pass tries again. */
	const leftBehind = new Set<string>()

	const assertBroughtForward = (id: string): void => {
		if (leftBehind.has(id)) {
			throw new Error(
				`The data set ${id} is stored in an older format that this page could not ` +
					`bring forward (saving it was refused each time). Reload the page to try again.`
			)
		}
	}

	/** Read data set `id` and bring it forward from content version
	 *  `stored`, saving the result as a change FROM the body read
	 *  (`changedFrom`), so the save names that body. "done" when the body is
	 *  in this build's shape (it was, the data set is gone, or the save
	 *  landed); "refused" when the server refused the save, so nothing of
	 *  this attempt was written: someone saved it between the read and the
	 *  save (412/428), or it would remove a version in use (423) or one the
	 *  server cannot check (424). Each calls for a fresh read. Throws on any
	 *  other failure. */
	const migrateOneDataset = async (id: string, stored: number): Promise<"done" | "refused"> => {
		const response = await apiFetch(`/api/datasets/${encodeURIComponent(id)}`, {
			cache: "no-store",
		})
		// Deleted since the listing: nothing to bring forward.
		if (response.status === 404) return "done"
		if (!response.ok) {
			throw new ServerRefusedError(`GET /api/datasets/${id}`, response.status)
		}
		const tag = etagOf(response)
		const text = await response.text()
		const read = JSON.parse(text) as Dataset
		const migrated = migrateForward<Record<string, Dataset>>("datasets", stored, {
			[id]: read,
		})[id]
		if (!migrated) throw new Error(`migrating data set ${id} answered nothing`)
		// Already in this build's shape: another tab (or this one, on an
		// earlier pass) brought it forward. Steps leave such a body as it is
		// (`migrations.ts`).
		if (migrated === read) return "done"
		const serialized = serialize(migrated)
		if (serialized === text) return "done"
		storedAs.set(read, { tag, versionIds: versionIdsOf(read) })
		changedFrom.set(migrated, read)
		try {
			await putDatasetTriplet(migrated, serialized)
		} catch (error) {
			// A 424 is a `DatasetUncheckedError`, a kind of in-use refusal.
			if (error instanceof PreconditionFailedError || error instanceof DatasetInUseError) {
				return "refused"
			}
			throw error
		} finally {
			// No copy of it is in memory yet; the read that puts one there
			// records it again. Kept, the whole corpus's text would stay in
			// memory for the session.
			baselines.datasets.delete(id)
		}
		return "done"
	}

	/** The data sets' content-migration write-back, for a server whose
	 *  datasets stamp is behind this build (`ensureDatasetsCurrent`). Each
	 *  stored data set is read on its own, with its tag, and migrated; one
	 *  the migration changed is saved through the usual sequence as a change
	 *  FROM the body read, so the save names that body and is refused if
	 *  someone saved the data set in between (APPLICATION.md §2.4b, rule 1).
	 *  Four at a time: these are whole bodies.
	 *
	 *  Several tabs can run this at once (each finds the stamp behind). A save
	 *  the server refuses is not a failure: the data set is read again, and
	 *  counted done when that body is already in this build's shape (the
	 *  other tab brought it forward), or brought forward and saved again when
	 *  it is not (an older build saved it), a few times at most
	 *  (`MAX_MIGRATION_ATTEMPTS`). A data set still refused after that is
	 *  left behind for this session (`leftBehind`): logged, still listed,
	 *  not handed out by a read. Resolves those ids.
	 *
	 *  Rejects when a data set failed any other way (no answer, a server
	 *  error), and the collection is stamped current only when every data
	 *  set was brought forward, never over a body still in the old shape.
	 *  The next lazy read runs a rejected pass again, and the next session a
	 *  pass that left data sets behind; a body already brought forward comes
	 *  out of the migration unchanged and is not sent again. */
	const migrateStoredDatasets = async (stored: number): Promise<string[]> => {
		const ids = Object.keys(
			await loadCollection<Record<string, unknown>>("datasets?view=index")
		)
		const results = await boundedMap(
			ids,
			4,
			async (id): Promise<"done" | "refused" | "failed"> => {
				try {
					for (let attempt = 1; ; attempt++) {
						if ((await migrateOneDataset(id, stored)) === "done") return "done"
						if (attempt >= MAX_MIGRATION_ATTEMPTS) {
							// eslint-disable-next-line no-console
							console.error(
								`[vis-components] data set ${id} could not be brought forward to this ` +
									`build's format: its save was refused ${attempt} times. It is left as ` +
									`stored for this session.`
							)
							return "refused"
						}
					}
				} catch (error) {
					// eslint-disable-next-line no-console
					console.error(
						`[vis-components] could not bring data set ${id} forward to this build's format`,
						error
					)
					return "failed"
				}
			}
		)
		const failed = ids.filter((_, i) => results[i] === "failed")
		if (failed.length > 0) {
			throw new Error(
				`Data sets ${failed.join(", ")} could not be brought forward to content ` +
					`version ${CONTENT_MIGRATIONS["datasets"]?.currentVersion}; the server ` +
					`is not stamped current, and the next read tries again.`
			)
		}
		return ids.filter((_, i) => results[i] === "refused")
	}

	/** Bring the stored per-version rows in step with `whole`, a body just
	 *  read from the server: PUT the versions whose rows this adapter has
	 *  not written. Under the body's tag, so it lands only while that body
	 *  is still the stored one. Deletes nothing — rows the stored metadata
	 *  no longer lists are purged by the metadata write itself. THROWS on
	 *  failure: a caller that writes metadata afterwards must let this abort
	 *  it, because fresh meta over a failed sync would mask the stale
	 *  version bodies from every repair pass. */
	const splitDatasetVersions = async (whole: Dataset): Promise<void> => {
		await putChangedVersionsVia(request, whole, writtenVersions, storedAs.get(whole)?.tag)
		knownVersionIds.set(whole.id, versionIdsOf(whole))
	}

	/** Repair one dataset's missing metadata: read the body, derive from it,
	 *  and store the result so no later session pays this again. ALSO re-splits
	 *  the per-version bodies: a null meta means something wrote the body
	 *  without the follow-ups — an old bundle during a rolling deploy — so any
	 *  stored version bodies describe the previous rows. A failure to store is
	 *  non-fatal (the metadata in hand is correct either way), but the meta
	 *  PUT only follows a SUCCESSFUL re-split — persisting meta over a failed
	 *  split would mask the stale version bodies from every later repair.
	 *  Null only when the body itself can't be read (retried once: a single
	 *  transient blip here would otherwise drop the dataset from the whole
	 *  session's index). */
	const hydrateDatasetMeta = async (
		id: string
	): Promise<DatasetMeta | null> => {
		let whole: Dataset | null
		try {
			whole = await loadWholeDataset(id).catch(() => loadWholeDataset(id))
		} catch (error) {
			// eslint-disable-next-line no-console
			console.error(
				`[vis-components] could not derive metadata for dataset ${id}`,
				error
			)
			return null
		}
		if (!whole) return null
		const meta = datasetMetaFrom(whole)
		try {
			await splitDatasetVersions(whole)
			// Only while the body just read is still the stored one: metadata
			// derived from a body someone has since replaced must not land.
			await putDatasetMeta(request, id, meta, storedAs.get(whole)?.tag)
		} catch (error) {
			// eslint-disable-next-line no-console
			console.warn(
				`[vis-components] could not store derived metadata for dataset ${id}`,
				error
			)
		}
		return meta
	}

	/** Record the server state as the diff baseline, then bring the collection
	 *  forward to this build's content schema — persisting the upgrade so the
	 *  work happens once per server, not once per page load.
	 *
	 *  `baseline` null is a snapshot read: the collection is brought forward
	 *  in memory only, and nothing is recorded, written or stamped. A write
	 *  here would go through `putOne` with a throwaway baseline, last write
	 *  wins, from a read nobody asked to save; the session's own boot read
	 *  does the write-back. */
	const upgraded = async <T>({
		collection,
		raw,
		baseline,
		entries,
		putOne,
		deleteOne,
	}: {
		collection: string
		raw: T
		baseline: Baseline | null
		entries: (value: T) => Map<string, string>
		putOne: (id: string, serialized: string) => Promise<void>
		deleteOne: (id: string) => Promise<void>
	}): Promise<T> => {
		if (baseline) setBaseline(baseline, entries(raw))
		const spec = CONTENT_MIGRATIONS[collection]
		if (!spec) return raw
		const stored = (await contentVersions())[collection]

		// The stamp policy (adopt an absent stamp — an example of why: the
		// px→pt font reset re-firing over already-current data would visibly
		// wreck every saved visual — refuse a newer one, migrate an older one)
		// is shared with the lazy gate; see `stampAction`.
		const action = stampAction(collection, stored, spec.currentVersion)
		if (baseline === null) {
			return action === "behind" ? migrateForward(collection, stored as number, raw) : raw
		}
		if (action === "adopt") {
			await stampVersion(collection, spec.currentVersion)
			return raw
		}
		if (action === "current") return raw

		// "behind": `stampAction` answers that only for a stored stamp.
		const next = migrateForward(collection, stored as number, raw)
		// Baseline is still the pre-migration server state, so this diff is
		// exactly the items the migration actually changed.
		await syncCollection(baseline, entries(next), putOne, deleteOne)
		await stampVersion(collection, spec.currentVersion)
		return next
	}

	/** Join an in-flight call rather than start a second one. The boot loads
	 *  the atoms issue and the ones `ensureSeedAdoptionsKnown` may issue must
	 *  not double up — the index load can hydrate bodies and the themes load
	 *  can write a migration back. */
	const shared = <T>(load: () => Promise<T>): (() => Promise<T>) => {
		let inFlight: Promise<T> | null = null
		return () => {
			inFlight ??= load().finally(() => {
				inFlight = null
			})
			return inFlight
		}
	}

	/** Which of the three adoption-bearing loads have completed. */
	const loaded = { folders: false, themes: false, datasets: false }

	/** Before anything consults the overlay's adopted set on a write path
	 *  (or reads a seed dataset), make sure the server's own rows are known:
	 *  a library seeded under the older persist-once behaviour holds its own,
	 *  possibly edited, copies of the seed dataset / theme / folders, and
	 *  only the loads reveal that. Without this, a copy of an example made
	 *  before those boot loads land would PUT the pristine bundle rows over
	 *  them, and opening an example would draw the bundle's data instead of
	 *  the library's. The atoms load all three at boot, so this normally
	 *  resolves at once; in a cold tab it performs (or joins) those reads.
	 *  Nothing to do without an overlay. */
	const ensureSeedAdoptionsKnown = async (): Promise<void> => {
		if (!exampleOverlayInstalled()) return
		await Promise.all([
			loaded.folders ? undefined : adapter.loadFolders(),
			loaded.themes ? undefined : adapter.loadThemes(),
			loaded.datasets ? undefined : adapter.loadDatasetIndex(),
		])
	}

	/** Make promoted seed rows durable (see `promoteSeedReferences`): the
	 *  dataset, theme and folder rows a user's own new visual points at in
	 *  the example overlay. Written through the same paths a normal save
	 *  uses and entered into the baselines, so the next diff sees them as
	 *  already on the server. No-op when nothing was promoted. */
	const persistSeedPromotions = async (
		promotions: SeedPromotions | null
	): Promise<void> => {
		if (!promotions) return
		const { datasets, themes, folders } = promotions
		await Promise.all([
			...Object.values(datasets).map(async (dataset) => {
				const serialized = serializeCached(dataset)
				await putDatasetTriplet(dataset, serialized)
				baselines.datasets.set(dataset.id, serialized)
			}),
			...themes.map(async (theme) => {
				const serialized = serializeCached(theme)
				await putJson("themes")(theme.id, serialized)
				baselines.themes.set(theme.id, serialized)
			}),
			...folders.map(async (folder) => {
				const serialized = serializeCached(folder)
				await putJson("folders")(folder.id, serialized)
				baselines.folders.set(folder.id, serialized)
			}),
		])
	}

	/** The whole-collection reads (data sets' is `readDatasets`, below,
	 *  which records nothing). `baseline` is what the read is recorded INTO:
	 *  the session's own baseline when the result becomes what the session
	 *  holds (the `load*` methods the store boots from); null when the caller
	 *  only looks (`snapshot`).
	 *
	 *  That difference is the rule a save's safety rests on: a save sends the
	 *  difference between the baseline and the list the session holds, and
	 *  DELETEs what the baseline has and the list lacks. A read that moved
	 *  the baseline without the list following it made the next save delete
	 *  every item someone else had created since this session loaded, and
	 *  put back this session's older copy of everything they had edited.
	 *
	 *  So a snapshot read changes nothing a later save consults, and writes
	 *  nothing: not the baseline, not which previews the server is known to
	 *  hold (`uploadedThumbnails`: a snapshot without previews would empty it
	 *  and every visual would re-upload its preview, possibly over another
	 *  tab's newer one), not which example rows the server holds
	 *  (`adoptPersistedSeedIds`: an adopted seed row is saved as the user's
	 *  own, so this session's pristine copy would be PUT over the server's),
	 *  not `loaded.*` (which lets a save skip the boot read that records
	 *  those adoptions), and no content-migration write-back or stamp
	 *  (`upgraded`). The overlay merge only reads. */
	const readVisuals = async (baseline: Baseline | null): Promise<Visual[]> => {
		const raw = await loadCollection<Visual[]>(
			wantsThumbnails() ? "visuals" : "visuals?thumbnails=0"
		)
		// Before the migration pass: a migrated visual re-saves through
		// `putVisual`, and knowing its preview is already up keeps that
		// re-save to the JSON alone.
		if (baseline) adoptUploadedThumbnails(raw)
		const visuals = await upgraded({
			collection: "visuals",
			raw,
			baseline,
			entries: toMap,
			putOne: putVisual,
			deleteOne: deleteVisual,
		})
		if (baseline) adoptPersistedSeedIds(visuals.map((v) => v.id))
		return overlayVisuals(visuals)
	}

	const readFolders = async (baseline: Baseline | null): Promise<Folder[]> => {
		const folders = await loadCollection<Folder[]>("folders")
		if (baseline) {
			setBaseline(baseline, toMap(folders))
			adoptPersistedSeedIds(folders.map((f) => f.id))
			loaded.folders = true
		}
		return withStockFolderNames(overlayFolders(folders))
	}

	const readThemes = async (baseline: Baseline | null): Promise<SavedTheme[] | null> => {
		const themes = await upgraded({
			collection: "themes",
			raw: await loadCollection<SavedTheme[]>("themes"),
			baseline,
			entries: toMap,
			putOne: putJson("themes"),
			deleteOne: deleteFrom("themes"),
		})
		if (baseline) {
			adoptPersistedSeedIds(themes.map((t) => t.id))
			loaded.themes = true
		}
		// The overlay's themes join in the themes atom, not here: a hosted
		// first run must still read as empty (see themesAtom).
		return themes.length === 0 ? null : themes
	}

	const readEmbedInstances = async (
		baseline: Baseline | null
	): Promise<Record<string, EmbedInstance>> =>
		upgraded({
			collection: "embed-instances",
			raw: await loadCollection<Record<string, EmbedInstance>>("embed-instances"),
			baseline,
			entries: recordToMap,
			putOne: putJson("embed-instances"),
			deleteOne: deleteFrom("embed-instances"),
		})

	/** EVERY data set, rows included: one request for the whole corpus, for
	 *  `snapshot.datasets` only. A read and nothing else: a corpus stamped
	 *  behind this build is migrated in memory, and nothing is written or
	 *  stamped (the write-back is `migrateStoredDatasets`, one data set at a
	 *  time, under each one's tag). The bodies come without their entity
	 *  tags, so none of them is a copy a change may be made on (see
	 *  `refreshDataset`), and no baseline is recorded from them. */
	const readDatasets = async (): Promise<Record<string, Dataset>> => {
		const raw = await loadCollection<Record<string, Dataset>>("datasets")
		const spec = CONTENT_MIGRATIONS["datasets"]
		const stored = (await contentVersions())["datasets"]
		const datasets =
			spec && stampAction("datasets", stored, spec.currentVersion) === "behind"
				? migrateForward("datasets", stored as number, raw)
				: raw
		// Only `snapshot.datasets` calls this, so, like the other snapshot
		// reads, it adopts no example rows and marks nothing loaded: the
		// index read that does both also records the tags and version ids a
		// save consults, and setting `loaded.datasets` here would skip it.
		return overlayDatasets(datasets)
	}

	const adapter: StorageContentAdapter = {
		capabilities: { remoteLoad: true },

		snapshot: {
			visuals: () => readVisuals(null),
			folders: () => readFolders(null),
			themes: () => readThemes(null),
			datasets: () => readDatasets(),
			embedInstances: () => readEmbedInstances(null),
		},

		loadVisuals: () => readVisuals(baselines.visuals),
		// Server-mode visuals arrive with thumbnails inline (loadVisuals), and
		// the atoms skip the local IndexedDB thumbnail merge under remoteLoad —
		// this read exists only to satisfy the interface.
		loadThumbnails: async () => ({}),
		// The editor's open: the server's latest copy of the one visual, so a
		// chart edited elsewhere since this session's list load opens as it
		// is now. The response carries no thumbnail — the local preview is
		// kept with its own stamp. The result becomes this item's diff
		// baseline, so putting it in the visuals list sends nothing.
		// Falls back to `local` (silently) when: the row is a session-only
		// example; this session holds an unsynced edit of it (a save that
		// failed — replacing it would drop work the next save retries);
		// the read fails; or the server is older than the route (405) or
		// no longer has the row (404).
		refreshVisual: async (local) => {
			const id = local.id
			if (isEphemeralSeedId(id)) return local
			const previous = baselines.visuals.get(id)
			if (previous === undefined) return local
			if (
				!deepEqual(
					visualBody(JSON.parse(previous) as Record<string, unknown>),
					visualBody(JSON.parse(serializeCached(local)) as Record<string, unknown>)
				)
			)
				return local
			let fresh: Visual
			try {
				const response = await apiFetch(`/api/visuals/${encodeURIComponent(id)}`)
				if (!response.ok) return local
				fresh = (await response.json()) as Visual
			} catch {
				return local
			}
			if (fresh === null || typeof fresh !== "object" || fresh.id !== id) return local
			let merged: Visual = fresh
			if (typeof fresh.thumbnail !== "string") {
				const { thumbnailAt: _serverStamp, ...rest } = fresh
				merged = {
					...rest,
					thumbnail: local.thumbnail,
					...(local.thumbnailAt !== undefined ? { thumbnailAt: local.thumbnailAt } : {}),
				}
			} else {
				uploadedThumbnails.set(id, fresh.thumbnail)
			}
			baselines.visuals.set(id, serializeCached(merged))
			return merged
		},
		// Ephemeral seed examples never reach the server: an edited one is
		// dropped here (memory only, back pristine on the next load), while a
		// COPY of one is the user's own and goes up — after whatever it still
		// points at in the overlay has been made durable, or it would dangle.
		saveVisuals: async (visuals) => {
			await ensureSeedAdoptionsKnown()
			const own = stripSeedVisuals(visuals)
			await persistSeedPromotions(promoteSeedReferences({ visuals: own }))
			await syncCollection(baselines.visuals, toMap(own), putVisual, deleteVisual)
		},

		// Folders are the one collection the frontend never versioned (see
		// CONTENT_MIGRATIONS) — nothing to migrate, so no upgrade pass.
		loadFolders: shared(() => readFolders(baselines.folders)),
		saveFolders: async (folders) => {
			await ensureSeedAdoptionsKnown()
			const own = stripSeedFolders(folders)
			await persistSeedPromotions(promoteSeedReferences({ folders: own }))
			await syncCollection(
				baselines.folders,
				toMap(own),
				putJson("folders"),
				deleteFrom("folders")
			)
		},

		// The boot read. `?view=index` is a pure SQLite lookup on the server —
		// no dataset file is opened, so this stays fast however much row data
		// the library holds.
		//
		// A `null` entry means the server holds no metadata for that dataset:
		// rows written before the metadata column existed, or a body write
		// whose metadata follow-up never landed. It NEVER means the dataset is
		// gone. Those are repaired here — fetch the body, derive, PUT it back —
		// so the first load after a deploy costs what today's load costs, and
		// every load after it is cheap. Sequential on purpose: these are the
		// full-size bodies, and inflating all of them at once is the very
		// thing this change exists to stop.
		loadDatasetIndex: shared(async () => {
			await ensureDatasetsCurrent()
			// The tags first: a data set saved between the two reads then has
			// an older tag than its listing, and a delete of it is refused
			// rather than made from a listing that might predate the save.
			// Their own path: a server from before it answers 404 (never the
			// whole corpus, as an unknown view of `/api/datasets` would), and
			// with no tags a delete of a data set this tab never opened names
			// none and is refused until a reload: the safe side.
			const tags = await loadCollection<Record<string, unknown>>("dataset-tags").then(
				(read) => {
					indexTagsFailed = false
					return read
				},
				() => {
					indexTagsFailed = true
					return {}
				}
			)
			const raw = await loadCollection<Record<string, unknown>>(
				"datasets?view=index"
			)
			indexTags.clear()
			for (const [id, tag] of Object.entries(tags)) {
				if (typeof tag === "string") indexTags.set(id, tag)
			}
			const index: Record<string, DatasetMeta> = {}
			const needHydration: string[] = []
			for (const [id, value] of Object.entries(raw)) {
				if (isDatasetMeta(value)) {
					index[id] = value
					knownVersionIds.set(id, new Set(value.versions.map((v) => v.id)))
				} else {
					needHydration.push(id)
				}
			}
			// Bounded, not serial: these are full-body downloads (the first
			// boot after a deploy hydrates the whole library), and one at a
			// time made that wait the sum of every download.
			const hydrated = await boundedMap(needHydration, 4, async (id) =>
				[id, await hydrateDatasetMeta(id)] as const
			)
			for (const [id, meta] of hydrated) {
				if (meta) index[id] = meta
			}
			// A dataset absent from the returned index is invisible for the whole
			// session — the library hides it, and a same-named re-upload then
			// sails past the collision guard. One more delayed round before
			// giving up turns a transient blip into a slow boot instead.
			const failed = hydrated.filter(([, meta]) => !meta).map(([id]) => id)
			if (failed.length > 0) {
				await new Promise((resolve) => setTimeout(resolve, 1500))
				const retried = await boundedMap(failed, 4, async (id) =>
					[id, await hydrateDatasetMeta(id)] as const
				)
				const dropped: string[] = []
				for (const [id, meta] of retried) {
					if (meta) index[id] = meta
					else dropped.push(id)
				}
				if (dropped.length > 0) {
					// eslint-disable-next-line no-console
					console.error(
						`[vis-components] could not hydrate ${dropped.join(", ")} — ` +
							`hidden from the library until the next reload`
					)
				}
			}
			adoptPersistedSeedIds(Object.keys(index))
			loaded.datasets = true
			return overlayDatasetIndex(index)
		}),

		// A 404 here means this version has no stored body of its own — every
		// version of every dataset written before the split. That is the
		// signal to fall back to the whole dataset and split it as we go, so
		// the next open of the same dataset costs one version.
		loadDatasetVersion: async (id, versionId) => {
			// Seed rows live only in memory; the server has never heard of them
			// — unless this library holds its own copy from the older seeding,
			// which only the index load reveals.
			if (isEphemeralSeedId(id)) await ensureSeedAdoptionsKnown()
			if (isEphemeralSeedId(id)) {
				return (
					seedDataset(id)?.versions.find((v) => v.id === versionId)?.rows ?? null
				)
			}
			await ensureDatasetsCurrent()
			assertBroughtForward(id)
			const response = await apiFetch(
				`/api/datasets/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}`
			)
			if (response.ok) {
				const body = (await response.json()) as {
					rows?: Array<Record<string, string>>
				}
				return body.rows ?? []
			}
			if (response.status !== 404) {
				throw new Error(
					`GET /api/datasets/${id}/versions/${versionId} failed: ${response.status}`
				)
			}
			const whole = await loadWholeDataset(id)
			if (!whole) return null
			// Awaited, not fired and forgotten: a split PUT still in flight when
			// the user edits this dataset would land after their save and
			// overwrite fresh rows with the ones it started from. This is
			// already the slow path — it just downloaded the whole dataset —
			// and it runs once per dataset, ever. A failed split is non-fatal
			// HERE (the rows in hand are correct and no meta write follows);
			// the next reader just falls back to the whole body again.
			try {
				await splitDatasetVersions(whole)
			} catch (error) {
				// eslint-disable-next-line no-console
				console.warn(
					`[vis-components] could not split dataset ${id} into per-version bodies`,
					error
				)
			}
			return whole.versions.find((v) => v.id === versionId)?.rows ?? null
		},

		loadDataset: async (id) => {
			if (isEphemeralSeedId(id)) await ensureSeedAdoptionsKnown()
			if (isEphemeralSeedId(id)) return seedDataset(id)
			await ensureDatasetsCurrent()
			assertBroughtForward(id)
			return loadWholeDataset(id)
		},

		// Per changed dataset, the shared triplet: DELETEs asking to remove
		// the versions the user removed, the whole body, the VERSIONS whose
		// rows actually changed (weak-identity diff — a rename re-uploads
		// nothing), and last the metadata, whose write is where the server
		// deletes removed versions' rows (see `putDatasetTriplet` for why the
		// order is load-bearing). No `deleteOne`: bodies load on demand, so this map
		// is a subset of the store and deletion is explicit (`deleteDatasets`).
		saveDatasets: async (datasets, previous) => {
			// Every copy this save may send counts as on its way from the
			// moment it is asked for, before anything is awaited: a copy whose
			// save is asked for after it must not be taken as stored by its
			// text while this one can still change what is stored
			// (`earlierWritePending`). Each is let go once its save ends, or
			// once it turns out not to need one.
			const asked = Object.values(datasets).filter((d) => !supersededDatasets.has(d))
			for (const dataset of asked) writeQueued(dataset)
			const unsent = new Set(asked)
			try {
				await ensureSeedAdoptionsKnown()
			} catch (error) {
				for (const dataset of unsent) writeEnded(dataset)
				throw error
			}
			// An edited seed dataset stays in memory; an adopted one is the
			// user's own and syncs like any other.
			const own = stripSeedDatasets(datasets)
			// One data set's saves run ONE AT A TIME, in the order they were
			// asked for. A save is several requests, and two of them
			// interleaved (a new data set's first save still in flight when the next
			// version is appended) could land the OLDER metadata last — which
			// the server reads as "these are all the versions" and deletes the
			// newer version's rows. What a save is made from is worked out when
			// its turn comes, from what the save before it left on the server.
			//
			// A save the server refuses because the stored copy is not the one
			// this copy was made from (412), or because this copy's origin is
			// unknown (428), writes nothing and records nothing; every such
			// data set is named in the one `DatasetConflictError` this rejects
			// with. Whatever it rejects with carries EVERY data set's answer
			// (`withSaveOutcomes`): one save sends every copy in memory that is
			// not stored, and each needs its own follow-up.
			const ops: Promise<void>[] = []
			const conflicted: string[] = []
			const outcomes: Record<string, DatasetSaveOutcome> = {}
			for (const [id, dataset] of Object.entries(own)) {
				if (!unsent.has(dataset)) continue
				const pending = datasetWriteTails.get(id)
				if (!pending && isWhole(dataset)) continue
				unsent.delete(dataset)
				// What this copy was changed from, so its save can name the
				// stored body that copy came from (`baseOf`). Not for a copy
				// that is a stored body itself: nothing behind it is needed.
				const before = previous?.[id]
				if (
					before &&
					before !== dataset &&
					!changedFrom.has(dataset) &&
					!storedAs.has(dataset) &&
					!bodyStoredAs.has(dataset)
				) {
					linkChange(dataset, before)
				}
				const write = async (): Promise<void> => {
					// Given up for the server's copy: whoever replaced it makes
					// its changes again and answers for them.
					if (supersededDatasets.has(dataset)) return
					if (isWhole(dataset)) {
						outcomes[id] = { kind: "stored" }
						return
					}
					// The stored body already, its rows or metadata still to
					// write: a copy read back after its save's last steps
					// failed, or the very copy whose body landed.
					const ownBody = bodyStoredAs.get(dataset)
					const finishing =
						storedCopy(dataset) ??
						(ownBody && metaPending.has(id) && metaPending.get(id) === ownBody.tag
							? ownBody
							: null)
					try {
						if (finishing) await finishDatasetSave(dataset, finishing)
						else await putDatasetTriplet(dataset, serializeCached(dataset))
						outcomes[id] = { kind: "stored" }
					} catch (error) {
						// This copy's body landed, on this try or an earlier
						// one: its change is stored, whatever failed after.
						const landed = finishing !== null || bodyStoredAs.has(dataset)
						if (error instanceof PreconditionFailedError) {
							conflicted.push(id)
							outcomes[id] = landed ? { kind: "conflict", bodyStored: true } : { kind: "conflict" }
						} else if (error instanceof DatasetInUseError) {
							outcomes[id] = {
								kind: "in-use",
								versionIds: error.versionIds,
								...(error instanceof DatasetUncheckedError ? { unchecked: true } : {}),
							}
						} else {
							outcomes[id] = { kind: "failed", error, bodyStored: landed }
						}
						throw error
					}
				}
				const run = (pending ?? Promise.resolve()).then(write).finally(() => writeEnded(dataset))
				const tail = run.then(
					() => undefined,
					() => undefined
				)
				datasetWriteTails.set(id, tail)
				void tail.then(() => {
					if (datasetWriteTails.get(id) === tail) datasetWriteTails.delete(id)
				})
				ops.push(run)
			}
			// Asked for, and needing no save after all (stored already, or an
			// example's copy, which stays in memory).
			for (const dataset of unsent) writeEnded(dataset)
			const results = await Promise.allSettled(ops)
			if (conflicted.length > 0) {
				throw withSaveOutcomes(new DatasetConflictError(conflicted), outcomes)
			}
			const failure = results.find((r) => r.status === "rejected")
			if (failure) throw withSaveOutcomes((failure as PromiseRejectedResult).reason, outcomes)
		},

		isDatasetSaved: (dataset) => isEphemeralSeedId(dataset.id) || isWhole(dataset),

		// A conditional GET: a 304 when the server still holds the body this
		// session's copy is, the newer body otherwise.
		refreshDataset: async (local, { force = false } = {}) => {
			const id = local.id
			if (isEphemeralSeedId(id)) return local
			let stored: StoredBody | null = null
			if (force) {
				// `local` was refused and is being given up for the server's
				// copy. Marked before anything is awaited, so no save of it
				// still queued (or asked for meanwhile) goes out.
				supersededDatasets.add(local)
				for (let tail = datasetWriteTails.get(id); tail; tail = datasetWriteTails.get(id)) {
					await tail
				}
			} else {
				// A save in flight: replacing the copy would drop work.
				if (datasetWriteTails.has(id)) return local
				stored = storedCopy(local)
				// An edit not saved yet, made from a stored body this adapter
				// knows: replacing it would drop work, and its save names that
				// body, so the server refuses it if the body has moved on.
				if (!stored && baseOf(local)) return local
				// Otherwise `local` is a stored body (ask whether it still is
				// the one), or a copy whose origin is unknown — nothing to ask
				// with, so the whole body is read: a change is never made on a
				// copy that cannot name the stored body it came from.
			}
			const tag = stored?.tag ?? null
			let fresh: Dataset
			try {
				const response = await apiFetch(`/api/datasets/${encodeURIComponent(id)}`, {
					cache: "no-store",
					headers: tag ? { "if-none-match": tag } : {},
				})
				if (response.status === 304) return local
				// Asked for the server's copy of one this session holds, and
				// there is none: someone else deleted it.
				if (force && response.status === 404) {
					forgetStoredDataset(id)
					throw new DatasetGoneError(id)
				}
				if (!response.ok) {
					throw new ServerRefusedError(`GET /api/datasets/${id}`, response.status)
				}
				// A save of `local` begun during the read: the body just read
				// may predate it, so the local copy stands.
				if (!force && datasetWriteTails.has(id)) return local
				fresh = await adoptDatasetBody(response, local)
			} catch (error) {
				if (force) throw error
				return local
			}
			if (fresh === null || typeof fresh !== "object" || fresh.id !== id) {
				if (force) throw new Error(`GET /api/datasets/${id} answered no data set`)
				return local
			}
			// The stored body is exactly the copy in memory (its own save
			// landed, its answer lost or its last steps failed): it is that
			// body, and stays the copy in use.
			if (fresh === local) {
				supersededDatasets.delete(local)
				return local
			}
			supersededDatasets.add(local)
			return fresh
		},

		// One request per data set, naming the last stored body of it this
		// session knows of: one it read or saved (`datasetTags`), else the one
		// the library index was read against (`indexTags`). The server keeps
		// a data set that changed since (412) or that this session knows no
		// tag for (428): "changed" — or "untagged" when it knows none because
		// the read of the tags failed; one a chart or a published copy uses
		// (423): "in-use"; and one it cannot check (424): "unchecked". Never
		// rejects: every data set gets its answer.
		deleteDatasets: async (ids) => {
			const outcomes: Record<string, DatasetDeleteOutcome> = {}
			try {
				await ensureSeedAdoptionsKnown()
			} catch (error) {
				// eslint-disable-next-line no-console
				console.error("[vis-components] data sets could not be deleted:", error)
				for (const id of ids) outcomes[id] = "failed"
				return outcomes
			}
			await Promise.all(
				ids.map(async (id) => {
					// A seed dataset was never on the server; "deleting" one only
					// changes memory, and the overlay restores it on the next load.
					if (isEphemeralSeedId(id)) {
						outcomes[id] = "deleted"
						return
					}
					const tag = datasetTags.get(id) ?? indexTags.get(id)
					try {
						await request(
							"DELETE",
							"datasets",
							id,
							undefined,
							tag ? { "if-match": tag } : {}
						)
					} catch (error) {
						if (error instanceof PreconditionFailedError) {
							// It named no tag because none could be learned: the
							// server refused it unchecked, not because it moved on.
							outcomes[id] = tag === undefined && indexTagsFailed ? "untagged" : "changed"
						}
						else if (error instanceof DatasetUncheckedError) outcomes[id] = "unchecked"
						else if (error instanceof DatasetInUseError) outcomes[id] = "in-use"
						else {
							// eslint-disable-next-line no-console
							console.error(`[vis-components] data set ${id} could not be deleted:`, error)
							outcomes[id] = "failed"
						}
						return
					}
					forgetStoredDataset(id)
					outcomes[id] = "deleted"
				})
			)
			return outcomes
		},

		loadEmbedInstances: () => readEmbedInstances(baselines.embedInstances),
		saveEmbedInstances: (instances) =>
			syncCollection(
				baselines.embedInstances,
				recordToMap(instances),
				putJson("embed-instances"),
				deleteFrom("embed-instances")
			),

		// An empty server means "no themes saved yet", which the themes atom
		// maps to its local first-run seeding — mirroring loadThemes()'s null.
		loadThemes: shared(() => readThemes(baselines.themes)),
		saveThemes: async (themes) => {
			await ensureSeedAdoptionsKnown()
			await syncCollection(
				baselines.themes,
				toMap(stripSeedThemes(themes)),
				putJson("themes"),
				deleteFrom("themes")
			)
		},

		loadUserFonts: async () =>
			upgraded({
				collection: "fonts",
				raw: await loadCollection<UserFont[]>("fonts"),
				baseline: baselines.fonts,
				entries: toMap,
				putOne: putJson("fonts"),
				deleteOne: deleteFrom("fonts"),
			}),
		saveUserFonts: (fonts) =>
			syncCollection(
				baselines.fonts,
				toMap(fonts),
				putJson("fonts"),
				deleteFrom("fonts")
			),

		// The default theme seeds every new visualization ANYONE creates on
		// this server, so the pick lives in the shared `settings` collection.
		// (It was device-local until 2026-09-01, which quietly gave each
		// browser its own default while the visuals themselves were shared.)
		// Upsert-only singleton: no baseline, no delete inference — turning
		// the default off writes the fallback id rather than deleting the row.
		loadUserDefaultThemeId: async () => {
			const items =
				await loadCollection<{ id?: unknown; themeId?: unknown }[]>("settings")
			const item = items.find((s) => s?.id === DEFAULT_THEME_SETTING_ID)
			return typeof item?.themeId === "string" ? item.themeId : null
		},
		saveUserDefaultThemeId: (id) =>
			putJson("settings")(
				DEFAULT_THEME_SETTING_ID,
				serialize({ id: DEFAULT_THEME_SETTING_ID, themeId: id })
			),
	}
	return adapter
}
