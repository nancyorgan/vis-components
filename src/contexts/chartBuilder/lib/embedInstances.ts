import type { EmbedInstance } from "./types"
import {
	visualVersionId,
	visualVersionIds,
	type DatasetVersionsRef,
	type VisualVersionRef,
} from "./visualDataVersions"

/** Embed instances: one record per published link of a visual (plus the
 *  rows a copied snippet left from before publishing existed).
 *
 *  An instance is identified by its OWN id (`ei-<ts>-<rand>`), never by its
 *  pin. Its pin — `versionId`, null for "latest at publish", a version id
 *  for a pinned copy — is a SETTING of the link, changed in place by a
 *  publish onto that instance ({@link recordEmbedPublishOn}): the id, the
 *  `publishId` and so the public URLs stay. A visual published before this
 *  could carry several published instances (a "latest" one and pinned
 *  ones), each with live URLs; they all stay, each republishable on its
 *  own, and two instances may share a pin. */

/** Generate a new instance id. Timestamps + random suffix mirrors the scheme
 * used elsewhere in the app (`dv-<ts>-<rand>`, `ds-<ts>-<rand>`) so all ids
 * are visually distinguishable in dev tools. */
const newEmbedInstanceId = (now = Date.now()): string =>
	`ei-${now}-${Math.random().toString(36).slice(2, 8)}`

/** The visual's instance on this pin, a PUBLISHED one first: a pin changed
 * in place can leave an older never-published row on the same pin, and the
 * link is the one that counts. Undefined when the visual has none on it. */
export const instanceForPin = (
	instances: Record<string, EmbedInstance>,
	visualId: string,
	versionId: string | null
): EmbedInstance | undefined => {
	const onPin = Object.values(instances).filter(
		(i) => i.visualId === visualId && i.versionId === versionId
	)
	return onPin.find(isPublishedInstance) ?? onPin[0]
}

/** Record an embed action. If an instance already exists for this
 * (visualId, versionId) pair, bump `lastExportedAt` but don't duplicate the
 * row. Otherwise append a fresh instance.
 *
 * Returns the updated record. `versionId` is `null` for "Live"
 * (always-latest) embeds and a string for pinned versions. */
export const upsertEmbedInstance = (
	instances: Record<string, EmbedInstance>,
	visualId: string,
	versionId: string | null,
	now: number = Date.now(),
	idFactory: () => string = () => newEmbedInstanceId(now)
): Record<string, EmbedInstance> => {
	const existing = instanceForPin(instances, visualId, versionId)
	if (existing) {
		return {
			...instances,
			[existing.id]: { ...existing, lastExportedAt: now },
		}
	}
	const id = idFactory()
	const fresh: EmbedInstance = {
		id,
		visualId,
		versionId,
		createdAt: now,
		lastExportedAt: now,
	}
	return { ...instances, [id]: fresh }
}

/** The publish bookkeeping recorded onto an instance by a successful
 * publish. Mirrors the optional publish fields on {@link EmbedInstance}. */
export type EmbedPublishRecord = {
	publishId: string
	publishedAt: number
	publishedParts: Array<"full" | "chart" | "legend">
	/** Replaced WHOLE on each publish, so a republish whose picture step
	 * failed drops the previous `image` / `vector`. */
	publishedUrls: {
		full?: string
		chart?: string
		legend?: string
		/** The PNG picture (`image.png`). */
		image?: string
		/** The SVG picture (`image.svg`). */
		vector?: string
	}
	publishedVersionId: string | null
}

/** Record a successful FIRST publish: upsert the (visualId, versionId)
 * instance and stamp the publish fields onto it. A publish onto a link that
 * already exists goes through {@link recordEmbedPublishOn}, by id. */
export const recordEmbedPublish = (
	instances: Record<string, EmbedInstance>,
	visualId: string,
	versionId: string | null,
	publish: EmbedPublishRecord,
	now: number = Date.now(),
	idFactory?: () => string
): Record<string, EmbedInstance> => {
	const upserted = upsertEmbedInstance(instances, visualId, versionId, now, idFactory)
	const instance = instanceForPin(upserted, visualId, versionId)
	if (!instance) return upserted
	return { ...upserted, [instance.id]: { ...instance, ...publish } }
}

/** Record a successful publish onto ONE instance, by id: stamp the publish
 * fields and set its pin to `versionId`, the pin it was published with. This
 * is how a link changes between "latest" and a pinned version, or moves its
 * pin: in place, so its id, its `publishId` (the publish passes the
 * instance's own) and its public URLs stay. `instance` is the row as read
 * when the publish started; should it have gone meanwhile it is written
 * back, so public files that were just written always have a record. */
export const recordEmbedPublishOn = (
	instances: Record<string, EmbedInstance>,
	instance: EmbedInstance,
	versionId: string | null,
	publish: EmbedPublishRecord,
	now: number = Date.now()
): Record<string, EmbedInstance> => {
	const current = instances[instance.id] ?? instance
	return {
		...instances,
		[instance.id]: { ...current, versionId, lastExportedAt: now, ...publish },
	}
}

/** A snippet of this instance was copied: bump its `lastExportedAt` (the
 * library's Data set column shows when). Same record when the id is
 * unknown. */
export const markEmbedExported = (
	instances: Record<string, EmbedInstance>,
	instanceId: string,
	now: number = Date.now()
): Record<string, EmbedInstance> => {
	const instance = instances[instanceId]
	if (!instance) return instances
	return { ...instances, [instanceId]: { ...instance, lastExportedAt: now } }
}

/** Clear an instance's publish fields after an unpublish. The row itself
 * stays — the landing page then shows it as "not published". */
export const clearEmbedPublish = (
	instances: Record<string, EmbedInstance>,
	instanceId: string
): Record<string, EmbedInstance> => {
	const instance = instances[instanceId]
	if (!instance) return instances
	const {
		publishId: _publishId,
		publishedAt: _publishedAt,
		publishedParts: _publishedParts,
		publishedUrls: _publishedUrls,
		publishedVersionId: _publishedVersionId,
		...rest
	} = instance
	return { ...instances, [instanceId]: rest }
}

/** True for an instance that is published (a publish id AND public urls)
 * — the same test `currentVisualPublishedAtom` and the Embed tab apply.
 * A copied-but-never-published row does not count. */
export const isPublishedInstance = (instance: EmbedInstance): boolean =>
	instance.publishId !== undefined && instance.publishedUrls !== undefined

/** Every published instance of one visual, in record order. */
export const publishedInstancesOf = (
	instances: Record<string, EmbedInstance>,
	visualId: string
): EmbedInstance[] =>
	Object.values(instances).filter(
		(i) => i.visualId === visualId && isPublishedInstance(i)
	)

/** A visual's published links — its published instances — oldest first:
 * the order the Publish tab lists them in when there are several. */
export const publishedLinksOf = (
	instances: Record<string, EmbedInstance>,
	visualId: string
): EmbedInstance[] =>
	publishedInstancesOf(instances, visualId).sort(
		(a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
	)

/** The link the Publish tab manages: `preferredId` when that is one of
 * `links`, else the one published most recently (a visual published before
 * one link per chart may have several). Undefined when there is none. */
export const managedPublishedLink = (
	links: readonly EmbedInstance[],
	preferredId?: string | null
): EmbedInstance | undefined => {
	const preferred = preferredId ? links.find((l) => l.id === preferredId) : undefined
	if (preferred) return preferred
	let latest: EmbedInstance | undefined
	for (const link of links) {
		if (!latest || (link.publishedAt ?? 0) > (latest.publishedAt ?? 0)) latest = link
	}
	return latest
}

/** A pinned link whose version is not the one its visual now draws. The
 * published copy keeps showing its pin — nothing but the user moving the
 * pin changes that — so wherever publish state is shown, this is said, and
 * the user chooses. */
export type PinMismatch = {
	pinnedVersionId: string
	drawnVersionId: string
	/** 1-based place of the pinned version in the visual's own list; null
	 * when the visual no longer lists it (or the data set no longer has
	 * it). */
	pinnedPosition: number | null
	/** 1-based place of the drawn version in the visual's own list. */
	drawnPosition: number
	/** The data set no longer stores the pinned version: the published copy
	 * still works (it is a snapshot), but that pin can't be republished. */
	pinDeleted: boolean
}

/** How `instance`'s pin stands against the version `visual` draws
 * (`visualVersionId` — a saved visual, or the editor's draft list and
 * pick). Null for a "latest" link, a pin the visual still draws, or when
 * the data set isn't known. */
export const pinMismatchOf = (
	instance: Pick<EmbedInstance, "versionId">,
	visual: VisualVersionRef,
	dataset: DatasetVersionsRef | null | undefined
): PinMismatch | null => {
	const pinned = instance.versionId
	if (pinned === null || !dataset) return null
	const drawn = visualVersionId(visual, dataset)
	if (drawn === undefined || drawn === pinned) return null
	const listed = visualVersionIds(visual, dataset)
	const pinnedIndex = listed.indexOf(pinned)
	return {
		pinnedVersionId: pinned,
		drawnVersionId: drawn,
		pinnedPosition: pinnedIndex === -1 ? null : pinnedIndex + 1,
		drawnPosition: listed.indexOf(drawn) + 1,
		pinDeleted: !dataset.versions.some((v) => v.id === pinned),
	}
}

/** The pin mismatches the user answered "Keep it published", by instance
 * id: the pinned and the drawn version at the time. Device-local. The note
 * stays away until either changes (the visual draws another version, or the
 * pin moves). Structured, never a joined key. */
export type KeptPublishedPins = Record<string, { pinned: string; drawn: string }>

export const isPinMismatchKept = (
	kept: KeptPublishedPins,
	instanceId: string,
	mismatch: Pick<PinMismatch, "pinnedVersionId" | "drawnVersionId">
): boolean => {
	const entry = kept[instanceId]
	return (
		entry !== undefined &&
		entry.pinned === mismatch.pinnedVersionId &&
		entry.drawn === mismatch.drawnVersionId
	)
}

export const withKeptPin = (
	kept: KeptPublishedPins,
	instanceId: string,
	mismatch: Pick<PinMismatch, "pinnedVersionId" | "drawnVersionId">
): KeptPublishedPins =>
	isPinMismatchKept(kept, instanceId, mismatch)
		? kept
		: {
				...kept,
				[instanceId]: {
					pinned: mismatch.pinnedVersionId,
					drawn: mismatch.drawnVersionId,
				},
			}

/** Drop every instance belonging to a given visual. Used on Visual delete
 * so the landing page doesn't keep referring to a now-missing id. */
export const removeInstancesForVisual = (
	instances: Record<string, EmbedInstance>,
	visualId: string
): Record<string, EmbedInstance> => {
	const next: Record<string, EmbedInstance> = {}
	for (const [id, instance] of Object.entries(instances)) {
		if (instance.visualId !== visualId) next[id] = instance
	}
	return next
}

/** The file each published link names, by its key in `publishedUrls`
 *  (the server's closed set, `server/src/embedFiles.ts`). */
const PUBLISHED_URL_FILES = {
	full: "index.html",
	chart: "chart.html",
	legend: "legend.html",
	image: "image.png",
	vector: "image.svg",
} as const

type PublishedUrls = NonNullable<EmbedInstance["publishedUrls"]>

/** An instance's published links, keeping only the ones that are what a
 *  publish makes: an http(s) address ending in
 *  `/embeds/<this instance's publish id>/<that link's file>`.
 *
 *  The links are shown, opened and pasted into other sites as an iframe
 *  snippet, and the stored record is one every signed-in person can write.
 *  The server states them on every save; this is the same rule on the
 *  reading side, for a record stored before it did. Anything else (another
 *  path, a `javascript:` address, another embed's id) is dropped, and the
 *  tab shows that link as not published. */
export const trustedPublishedUrls = (instance: EmbedInstance): PublishedUrls => {
	const { publishId, publishedUrls } = instance
	const out: PublishedUrls = {}
	if (publishId === undefined || publishedUrls === undefined) return out
	for (const key of Object.keys(PUBLISHED_URL_FILES) as Array<keyof typeof PUBLISHED_URL_FILES>) {
		const url = publishedUrls[key]
		if (typeof url !== "string") continue
		let parsed: URL
		try {
			parsed = new URL(url)
		} catch {
			continue
		}
		if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue
		if (parsed.search !== "" || parsed.hash !== "" || parsed.username !== "") continue
		if (!parsed.pathname.endsWith(`/embeds/${publishId}/${PUBLISHED_URL_FILES[key]}`)) continue
		if (parsed.href !== url) continue
		out[key] = url
	}
	return out
}
