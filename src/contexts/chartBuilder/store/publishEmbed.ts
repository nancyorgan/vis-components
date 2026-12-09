/** Publish / unpublish actions for published embeds (the 0016 contract).
 *
 *  `usePublishEmbed` assembles the whole payload from the store — the SAVED
 *  visual, the one dataset version the embed will draw, the theme it renders
 *  under, and the user-font faces the on-screen chart uses — PUTs it, and
 *  records the returned public URLs on the embed instance it published.
 *  Republishing an instance reuses its publishId, so the public URLs never
 *  change once copied — including when the publish changes the instance's
 *  pin ("latest" ↔ a pinned version, or a pin moved): one link per chart,
 *  its data setting changed in place. */

import { useCallback } from "react"
import { atom } from "jotai"
import { useAtomCallback } from "jotai/utils"

import {
	clearEmbedPublish,
	instanceForPin,
	isPinMismatchKept,
	pinMismatchOf,
	publishedLinksOf,
	recordEmbedPublish,
	recordEmbedPublishOn,
	type PinMismatch,
} from "../lib/embedInstances"
import {
	buildEmbedDataset,
	collectEmbedFonts,
	newPublishId,
	publishEmbedImageRequest,
	publishEmbedRequest,
	publishEmbedVectorRequest,
	unpublishEmbedRequest,
	type EmbedPublishUrls,
} from "../lib/embedPublish"
import { aggregateEmbedRecords } from "../lib/embedAggregate"
import { pruneEmbedRecords } from "../lib/embedColumns"
import {
	DEFAULT_HEIGHT,
	DEFAULT_WIDTH,
	MAX_EXPORT_DIM,
	MIN_EXPORT_DIM,
	clampPixelRatio,
	renderExport,
	type ExportSource,
} from "../lib/exportImage"
import { loadZctaTopology } from "../lib/geo/zctaTopology"
import { withOffscreenEmbed } from "../lib/offscreenEmbed"
import { announceUsage } from "../../../lib/usageEvents"
import type { ExportSize } from "../lib/storage"
import type { Visual } from "../lib/types"
import { getStorageAdapter } from "../lib/storage/registry"
import type { Dataset, EmbedInstance, SavedTheme } from "../lib/types"
import {
	NO_DATA_VERSIONS_HINT,
	NO_DATA_VERSIONS_TITLE,
	visualVersionId,
} from "../lib/visualDataVersions"
import { isTemplate } from "../lib/visualTrash"
import { buildPublicEmbedPayload, type EmbedPart } from "../../../embedRuntime/payload"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentVisualIdAtom,
	datasetIndexAtom,
	embedInstancesAtom,
	exportSizesAtom,
	keptPublishedPinsAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	themeAtom,
	themesAtom,
	visualsAtom,
} from "./atoms"

/** One published link of the open visual, with how its pin stands against
 *  the version the editor draws. */
export type CurrentPublishedLink = {
	link: EmbedInstance
	/** Pinned to a version other than the one drawn (`pinMismatchOf` over
	 *  the editor's draft list and pick); null otherwise. */
	mismatch: PinMismatch | null
	/** This user answered that mismatch "Keep it published" on this
	 *  browser (`keptPublishedPinsAtom`), so its note stays away. */
	kept: boolean
}

/** The open visual's published links, oldest first, each against the
 *  version the editor draws — what the Publish tab and the header's
 *  republish status slot say about pins. Empty for an unsaved visual. */
export const currentPublishedLinksAtom = atom((get): CurrentPublishedLink[] => {
	const visualId = get(currentVisualIdAtom)
	if (visualId === null) return []
	const links = publishedLinksOf(get(embedInstancesAtom), visualId)
	if (links.length === 0) return []
	const datasetId = get(currentDatasetIdAtom)
	const dataset = datasetId
		? (get(datasetIndexAtom)[datasetId] ?? get(loadedDatasetsAtom)[datasetId])
		: undefined
	const draft = {
		dataVersionIds: get(currentDataVersionIdsAtom),
		dataVersionId: get(previewVersionIdAtom),
	}
	const kept = get(keptPublishedPinsAtom)
	return links.map((link) => {
		const mismatch = pinMismatchOf(link, draft, dataset)
		return {
			link,
			mismatch,
			kept: mismatch !== null && isPinMismatchKept(kept, link.id, mismatch),
		}
	})
})

/** Where the publish pictures are captured from: a mounted embed (the
 *  Export dialog's preview iframe) laid out at `width` × `height` CSS px.
 *  Absent, the publish boots the embed off-screen at the visual's publish
 *  size ({@link publishSizeFor}) and captures that. */
export type PublishCapture = {
	source: ExportSource
	width: number
	height: number
}

/** The size a visual publishes at when no dialog preview is open: the
 *  size it was last exported or published at, else its fixed canvas size,
 *  else the export default — the same seeding order the Export dialog
 *  uses, so a header Republish matches what the dialog showed. */
export const publishSizeFor = (
	visual: Pick<Visual, "id" | "channelConfigs">,
	exportSizes: Record<string, ExportSize>
): { width: number; height: number } => {
	const clamp = (n: number) =>
		Math.min(MAX_EXPORT_DIM, Math.max(MIN_EXPORT_DIM, Math.round(n)))
	const saved = exportSizes[visual.id]
	if (saved) return { width: clamp(saved.width), height: clamp(saved.height) }
	const canvas = visual.channelConfigs.canvasSize
	if (canvas?.enabled) return { width: clamp(canvas.width), height: clamp(canvas.height) }
	return { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT }
}

export type PublishEmbedArgs = {
	visualId: string
	/** Pinned dataset version, or null for "latest at publish time": the
	 *  version the saved visual draws when it publishes (`visualVersionId`
	 *  over its own list), not the data set's latest. */
	versionId: string | null
	/** The published link (embed instance) to publish. Its publishId — so
	 *  its public URLs — is kept, and its pin is SET to `versionId`: this is
	 *  how a link switches between "latest" and pinned, or moves its pin, in
	 *  place. Absent: the visual's instance on `versionId` (a first publish,
	 *  which creates it when there is none). */
	instanceId?: string
	/** Publish the chart/legend split files instead of the combined page. */
	split: boolean
	/** Inline the ZCTA boundary topology (ZIP-level maps). The caller decides
	 *  — it sits in the editor, where the effective geography level is a
	 *  hook over the live atoms. */
	includeZctaTopology?: boolean
	/** The mounted embed to capture the pictures from (the dialog's
	 *  preview). Absent: an off-screen embed at the visual's publish size. */
	capture?: PublishCapture
}

/** Why a linked picture of a visual's last publish didn't make it, per
 *  format. */
export type PictureFailures = { image?: string; vector?: string }

/** The picture failures of each visual's last publish, by visual id —
 *  session-only, never saved. The Export tab shows them under the retry
 *  hints so a silent failure (capture or upload) has a cause attached. A
 *  publish that lands both pictures clears the visual's entry. */
export const embedPictureFailuresAtom = atom<Record<string, PictureFailures>>({})

export const usePublishEmbed = () =>
	useAtomCallback(
		useCallback(
			async (get, set, args: PublishEmbedArgs): Promise<EmbedPublishUrls> => {
				const visual = get(visualsAtom).find((v) => v.id === args.visualId)
				if (!visual) {
					throw new Error("Save the visualization before publishing.")
				}
				if (isTemplate(visual)) {
					throw new Error(
						"Templates can't be published. Start a visualization from it first."
					)
				}

				// The instance this publish lands on: the named link, or the
				// visual's instance on this pin. Its publishId is reused, so a
				// republish — even one that changes the pin — keeps the URLs.
				const instances = get(embedInstancesAtom)
				const target: EmbedInstance | undefined =
					args.instanceId !== undefined
						? instances[args.instanceId]
						: instanceForPin(instances, args.visualId, args.versionId)
				if (
					args.instanceId !== undefined &&
					(target === undefined || target.visualId !== args.visualId)
				) {
					throw new Error("This published link no longer exists.")
				}

				// The one dataset version the embed draws — the payload carries it
				// whole, because a published embed fetches nothing.
				let dataset: Dataset | null = null
				let publishedVersionId: string | null = null
				if (visual.datasetId) {
					const meta = get(datasetIndexAtom)[visual.datasetId]
					if (!meta) {
						throw new Error("The data set could not be loaded. Try again.")
					}
					// "Latest" is the visual's: the entry it draws from its own
					// list. The data set's latest may belong to another visual,
					// so a visual that holds nothing publishes NOTHING — never
					// `meta.latestVersionId` under its public link.
					const versionId = args.versionId ?? visualVersionId(visual, meta)
					if (versionId === undefined) {
						throw new Error(
							meta.versions.length === 0
								? "This data set has no data to publish."
								: `${NO_DATA_VERSIONS_TITLE} ${NO_DATA_VERSIONS_HINT}`
						)
					}
					publishedVersionId = versionId
					const adapter = getStorageAdapter()
					let rows = await adapter.loadDatasetVersion(visual.datasetId, versionId)
					if (rows === null) {
						// Pre-split stores have no per-version body — fall back to the
						// whole dataset, same as the render path does.
						const whole = await adapter.loadDataset(visual.datasetId)
						rows = whole?.versions.find((v) => v.id === versionId)?.rows ?? null
					}
					if (rows === null) {
						throw new Error("The data version could not be loaded. Try again.")
					}
					dataset = buildEmbedDataset(meta, versionId, rows)
					if (dataset === null) {
						throw new Error("The pinned version no longer exists.")
					}
				}

				// The theme the embed renders under: the visual's saved theme when it
				// still exists, else a snapshot of the live editor theme — the embed
				// viewer has no theme library to fall back to.
				const themes = get(themesAtom)
				const saved = visual.themeId
					? (themes.find((t) => t.id === visual.themeId) ?? null)
					: null
				const theme: SavedTheme = saved ?? {
					id: "embedded-theme",
					name: "Embedded theme",
					isSystem: false,
					...get(themeAtom),
				}

				const fonts = await collectEmbedFonts()

				// ZIP-level maps carry their boundary topology — the runtime has no
				// fetch path for it. Failure to load it degrades exactly like the
				// editor does (the level reports unavailable), so it never blocks.
				const zctaTopology = args.includeZctaTopology
					? await loadZctaTopology().catch(() => undefined)
					: undefined

				const publishId = target?.publishId ?? newPublishId()
				const parts: EmbedPart[] = args.split ? ["chart", "legend"] : ["full"]

				// Only the columns the chart shows are published
				// (lib/embedColumns.ts), and only the public fields of each record
				// leave here (the public boundary: server/src/publicEmbed.ts).
				const pruned = dataset
					? pruneEmbedRecords(visual, dataset)
					: { visual, dataset }
				// A chart that adds up a measure is published as its totals, one
				// row per mark, not as the rows behind them (lib/embedAggregate.ts).
				const published = pruned.dataset
					? {
							visual: pruned.visual,
							dataset: aggregateEmbedRecords(pruned.visual, pruned.dataset).dataset,
						}
					: pruned
				const htmlUrls = await publishEmbedRequest(
					publishId,
					parts,
					buildPublicEmbedPayload({
						visual: published.visual,
						dataset: published.dataset,
						theme,
						fonts,
						...(zctaTopology !== undefined ? { zctaTopology } : {}),
					})
				)

				// The linked pictures ride further requests (the server 404s them
				// until the HTML publish exists). Best-effort: the embed is already
				// live, so a failed capture or upload records the publish without
				// that url (the Export tab offers a retry) rather than failing it.
				// The urls object is built fresh, so a stale picture url from an
				// earlier publish never survives a failed picture step.
				const size = args.capture
					? { width: args.capture.width, height: args.capture.height }
					: publishSizeFor(visual, get(exportSizesAtom))
				const pictures = args.capture
					? await publishEmbedPictures(publishId, args.capture)
					: await withOffscreenEmbed(args.visualId, publishedVersionId, size, (iframe) =>
							publishEmbedPictures(publishId, { source: iframe, ...size })
						)
				// The size this publish went out at becomes the visual's size: the
				// dialog reopens on it, and the next header or autosave republish
				// renders at it, so every path publishes the same figure.
				set(exportSizesAtom, (prev) => ({
					...prev,
					[args.visualId]: {
						...size,
						aspectLocked: prev[args.visualId]?.aspectLocked ?? false,
					},
				}))
				const urls: EmbedPublishUrls = {
					...htmlUrls,
					...("url" in pictures.image ? { image: pictures.image.url } : {}),
					...("url" in pictures.vector ? { vector: pictures.vector.url } : {}),
				}
				const failures: PictureFailures = {
					...("failure" in pictures.image ? { image: pictures.image.failure } : {}),
					...("failure" in pictures.vector ? { vector: pictures.vector.failure } : {}),
				}
				set(embedPictureFailuresAtom, (prev) => {
					if (Object.keys(failures).length === 0) {
						if (!(args.visualId in prev)) return prev
						const { [args.visualId]: _cleared, ...rest } = prev
						return rest
					}
					return { ...prev, [args.visualId]: failures }
				})

				// Only a first publish is announced: republishing on every save
				// would count one chart many times.
				if (!target?.publishId) announceUsage({ name: "publish" })

				const record = {
					publishId,
					publishedAt: Date.now(),
					publishedParts: parts,
					publishedUrls: urls,
					publishedVersionId,
				}
				set(embedInstancesAtom, (prev) =>
					target
						? recordEmbedPublishOn(prev, target, args.versionId, record)
						: recordEmbedPublish(prev, args.visualId, args.versionId, record)
				)
				return urls
			},
			[]
		)
	)

/** Capture the on-screen figure (chart + legend + canvas colour) through
 *  the export pipeline and upload them as the embed's pictures: a PNG of
 *  the figure at the capture's size, 2 raster px per CSS px so it stays
 *  crisp projected, stamped with that resolution so a consumer places it at
 *  its true size — 12pt in the app is 12pt on the slide — and the portable
 *  SVG of the same figure, which stays sharp at any zoom and in print. The
 *  capture source is an embed laid out at that size: the Export dialog's
 *  preview, or an off-screen one. The export capture waits for its layout
 *  to settle. Each format resolves to its public url or to the reason it
 *  failed (a capture that never settled, an upload that failed) — a
 *  reason, never a throw, so the publish itself still lands and the Export
 *  tab can say what went wrong; one format failing never costs the other. */
const EMBED_IMAGE_SCALE = 2
type PictureOutcome = { url: string } | { failure: string }
type PictureOutcomes = { image: PictureOutcome; vector: PictureOutcome }

const attemptPicture = async (run: () => Promise<string>): Promise<PictureOutcome> => {
	try {
		return { url: await run() }
	} catch (error) {
		return { failure: error instanceof Error && error.message ? error.message : String(error) }
	}
}

const publishEmbedPictures = async (
	publishId: string,
	capture: PublishCapture
): Promise<PictureOutcomes> => {
	const { source, width, height } = capture
	const image = await attemptPicture(async () => {
		const blob = await renderExport(
			source,
			"png",
			width,
			height,
			clampPixelRatio(width, height, EMBED_IMAGE_SCALE),
			{ opaqueBackground: true }
		)
		return publishEmbedImageRequest(publishId, new File([blob], "image.png", { type: "image/png" }))
	})
	const vector = await attemptPicture(async () => {
		const blob = await renderExport(source, "svg", width, height, 1)
		return publishEmbedVectorRequest(
			publishId,
			new File([blob], "image.svg", { type: "image/svg+xml" })
		)
	})
	return { image, vector }
}

/** Unpublish one instance: delete its public files, then clear its publish
 *  fields (the landing row stays, shown as not published). */
export const useUnpublishEmbed = () =>
	useAtomCallback(
		useCallback(async (get, set, instanceId: string): Promise<void> => {
			const instance = get(embedInstancesAtom)[instanceId]
			if (!instance?.publishId) return
			await unpublishEmbedRequest(instance.publishId)
			set(embedInstancesAtom, (prev) => clearEmbedPublish(prev, instanceId))
		}, [])
	)
