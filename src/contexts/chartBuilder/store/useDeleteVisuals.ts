import { atom } from "jotai"
import { selectAtom, useAtomCallback } from "jotai/utils"
import { useCallback } from "react"
import { unpublishEmbedRequest } from "../lib/embedPublish"
import { getStorageAdapter } from "../lib/storage/registry"
import type { EmbedInstance } from "../lib/types"
import { restoreVisuals, trashVisuals } from "../lib/visualTrash"

import {
	currentVisualIdAtom,
	embedInstancesAtom,
	embedInstancesReadFromStoreAtom,
	foldersAtom,
	republishOnSaveVisualsAtom,
	visualsAtom,
	visualsReadFromStoreAtom,
	withRepublishOnSave,
} from "./atoms"
import { resetEditorDraft } from "./saveVisual"

/** Move visuals to the Trash. Nothing cascades: the visual keeps its row,
 * thumbnail, embed instances, published files and data set, so Restore can
 * bring it back whole. The library hides it (`liveVisualsAtom`) and the
 * editor refuses to open it (`useLoadVisual`). Shared by the card's trash
 * icon, the table row's Delete and the library's bulk Delete. */
export const useTrashVisuals = () =>
	useAtomCallback(
		useCallback((_get, set, visualIds: Iterable<string>) => {
			set(visualsAtom, (prev) => trashVisuals(prev, visualIds))
		}, [])
	)

/** Bring trashed visuals back into the library, at the root if their
 * folder is gone and with a "(restored)" suffix if a live visual has
 * taken their name since (see `restoreVisuals`). */
export const useRestoreVisuals = () =>
	useAtomCallback(
		useCallback((get, set, visualIds: Iterable<string>) => {
			const folders = get(foldersAtom)
			set(visualsAtom, (prev) => restoreVisuals(prev, visualIds, folders))
		}, [])
	)

/** A published link whose public files a purge could not remove. Its
 * instance record is KEPT (the `publishId` is the only handle on those
 * files), so `useRetryUnpublish` can try again. */
export type LinkLeftPublic = {
	instanceId: string
	publishId: string
	visualId: string
	/** The purged visual's name, for saying which page is still online. */
	visualName: string
}

export type PurgeOutcome = {
	/** Empty when every published link of the purged visuals came down. */
	linksLeftPublic: LinkLeftPublic[]
}

/** Unpublish each instance; the publish ids whose request failed. Never
 * rejects. */
const unpublishAll = async (
	instances: readonly EmbedInstance[]
): Promise<Set<string>> => {
	const failed = new Set<string>()
	await Promise.all(
		instances.map(async (instance) => {
			if (instance.publishId === undefined) return
			try {
				await unpublishEmbedRequest(instance.publishId)
			} catch {
				failed.add(instance.publishId)
			}
		})
	)
	return failed
}

/** The stored records of `ids`' published links that this tab's own do not
 * carry: published from another tab since this one loaded, or republished
 * there under another publish id. Empty when the store cannot be read. */
const publishedElsewhere = async (
	ids: ReadonlySet<string>,
	held: Readonly<Record<string, EmbedInstance>>
): Promise<EmbedInstance[]> => {
	let stored: Record<string, EmbedInstance>
	try {
		stored = await getStorageAdapter().snapshot.embedInstances()
	} catch {
		return []
	}
	return Object.values(stored).filter(
		(i) =>
			ids.has(i.visualId) &&
			i.publishId !== undefined &&
			held[i.id]?.publishId !== i.publishId
	)
}

/** Delete visuals for good, with full cascade: their published embed files
 * go (public URLs must not outlive the visual they render), and so do
 * their embed instances (the landing page must not refer to missing ids)
 * — EXCEPT an instance whose unpublish failed: its public files are still
 * up, so its record stays (it is the only way to remove them later) and
 * the outcome names it for the caller to tell the user. The visual rows go
 * at once either way: a failed unpublish never blocks the delete the user
 * asked for.
 * The data set STAYS: it lives in the library's Data tab, where another
 * visualization can be started from it and where it is deleted by hand —
 * Empty trash's confirmation may offer to move one nothing else uses to the
 * Data trash, which it does itself once this resolves (`TrashButton`).
 * The links taken down are every one the store holds for the purged
 * visuals, not only the ones this tab loaded: a link published from another
 * tab since would otherwise stay public with no record left to find it by.
 * When the store cannot be read, the purge goes ahead with the links this
 * tab holds.
 * The editor's draft, which outlives the visit to the editor, starts over
 * as a fresh one (`resetEditorDraft`) when it is a draft of a purged visual,
 * so nothing ever sees a draft of a visual that no longer exists.
 * Reached only from the Trash panel (Delete forever / Empty trash).
 * Resolves, with what could not be unpublished, when the unpublish
 * requests have settled and the visuals' save has landed; rejects when
 * that save fails (the instance bookkeeping is done by then regardless). */
export const usePurgeVisuals = () =>
	useAtomCallback(
		useCallback(
			async (get, set, visualIds: Iterable<string>): Promise<PurgeOutcome> => {
				const ids = new Set(visualIds)
				const all = get(visualsAtom)
				const names = new Map(all.map((v) => [v.id, v.name]))
				const remaining = all.filter((v) => !ids.has(v.id))
				const draftOf = get(currentVisualIdAtom)
				if (draftOf !== null && ids.has(draftOf)) resetEditorDraft(get, set)
				// The published links to take down: the ones this tab holds at
				// once, and the store's (read-only; it moves nothing a later
				// save compares against) for any published from another tab.
				const held = get(embedInstancesAtom)
				const elsewhere = publishedElsewhere(ids, held)
				const published = Object.values(held).filter(
					(i) => ids.has(i.visualId) && i.publishId !== undefined
				)
				// Started before the rows go, awaited after: the local delete is
				// immediate, as it always was.
				const unpublishing = unpublishAll(published)
				const saved = set(visualsAtom, remaining)
				// Handled below; this only keeps a failed save from surfacing as
				// unhandled while the unpublish requests are still out.
				saved.catch(() => undefined)
				// This device's "Republish on every save" choices for the purged
				// visuals have nothing left to apply to.
				set(republishOnSaveVisualsAtom, (prev) =>
					[...ids].reduce((acc, id) => withRepublishOnSave(acc, id, false), prev)
				)
				const others = await elsewhere
				if (others.length > 0) {
					// Into this tab's records first, as the store holds them: a
					// record the tab never loaded gets no DELETE from merely being
					// left out below, so its removal would never reach the store.
					set(embedInstancesAtom, (prev) => {
						const next = { ...prev }
						for (const instance of others) next[instance.id] = instance
						return next
					})
				}
				const failed = new Set([
					...(await unpublishing),
					...(await unpublishAll(others)),
				])
				// A record stays exactly when the files it points at are still
				// up: it is the only handle on them.
				set(embedInstancesAtom, (prev) => {
					const next: Record<string, EmbedInstance> = {}
					for (const [id, instance] of Object.entries(prev)) {
						const stillUp =
							instance.publishId !== undefined && failed.has(instance.publishId)
						if (!ids.has(instance.visualId) || stillUp) next[id] = instance
					}
					return next
				})
				await saved
				return {
					linksLeftPublic: [...published, ...others].flatMap((i) =>
						i.publishId !== undefined && failed.has(i.publishId)
							? [
									{
										instanceId: i.id,
										publishId: i.publishId,
										visualId: i.visualId,
										visualName: names.get(i.visualId) ?? "",
									},
								]
							: []
					),
				}
			},
			[]
		)
	)

/** Try again to take down links a purge left public (`PurgeOutcome`). A
 * link that comes down loses its instance record; one that fails again
 * keeps it. Resolves with the links still public. */
export const useRetryUnpublish = () =>
	useAtomCallback(
		useCallback(
			async (
				_get,
				set,
				links: readonly LinkLeftPublic[]
			): Promise<LinkLeftPublic[]> => {
				const stillPublic: LinkLeftPublic[] = []
				const removed = new Set<string>()
				await Promise.all(
					links.map(async (link) => {
						try {
							await unpublishEmbedRequest(link.publishId)
							removed.add(link.instanceId)
						} catch {
							stillPublic.push(link)
						}
					})
				)
				if (removed.size > 0)
					set(embedInstancesAtom, (prev) => {
						const next: Record<string, EmbedInstance> = {}
						for (const [id, instance] of Object.entries(prev)) {
							// Only the record of the very publish that came down: the
							// id could have been published anew since.
							const gone =
								removed.has(id) &&
								links.some(
									(l) => l.instanceId === id && l.publishId === instance.publishId
								)
							if (!gone) next[id] = instance
						}
						return next
					})
				// In the order they were given.
				return links.filter((l) => stillPublic.includes(l))
			},
			[]
		)
	)

/** A published link whose visual is gone: its record is kept because its
 * public files could not be removed (a purge whose unpublish failed, in
 * this tab or another, before or after a reload). It still serves its page
 * and, when pinned, holds its data version on the server. */
export type OrphanedLink = {
	instanceId: string
	publishId: string
	visualId: string
	/** The page's public address, to tell the user which page it is. */
	url: string | null
}

/** The published links this tab holds whose visual is in no list this tab
 * holds (Trash included). Only once both the visuals and the link records
 * are what the store holds: before that, a visual missing from the list
 * says nothing. Candidates only — a visual created in another tab since
 * this one loaded is missing here too (`confirmOrphanedLinks`). */
const candidateLinksAtom = atom((get): OrphanedLink[] => {
	if (!get(visualsReadFromStoreAtom) || !get(embedInstancesReadFromStoreAtom)) return []
	const visualIds = new Set(get(visualsAtom).map((v) => v.id))
	return Object.values(get(embedInstancesAtom)).flatMap((i) =>
		i.publishId !== undefined && !visualIds.has(i.visualId)
			? [
					{
						instanceId: i.id,
						publishId: i.publishId,
						visualId: i.visualId,
						url: i.publishedUrls?.full ?? i.publishedUrls?.chart ?? null,
					},
				]
			: []
	)
})

const sameLinks = (a: readonly OrphanedLink[], b: readonly OrphanedLink[]): boolean =>
	a.length === b.length &&
	a.every(
		(l, i) =>
			l.instanceId === b[i]?.instanceId &&
			l.publishId === b[i]?.publishId &&
			l.visualId === b[i]?.visualId &&
			l.url === b[i]?.url
	)

/** `candidateLinksAtom`, kept as the same list while its links are the
 * same: it is recomputed on every change to any visual, and each new list
 * would otherwise ask the store again (`confirmOrphanedLinks`). */
export const orphanedLinkCandidatesAtom = selectAtom(candidateLinksAtom, (links) => links, sameLinks)

/** Of `links`, the ones whose visual the store does not hold either, read
 * now (`snapshot.visuals`, which changes nothing a save is compared
 * against). A visual created in another tab since this one loaded looks
 * orphaned from here, and removing its link would take down a live page.
 * None when the store cannot be read. */
export const confirmOrphanedLinks = async (
	links: readonly OrphanedLink[]
): Promise<OrphanedLink[]> => {
	if (links.length === 0) return []
	let stored: readonly { id: string }[]
	try {
		stored = await getStorageAdapter().snapshot.visuals()
	} catch {
		return []
	}
	const ids = new Set(stored.map((v) => v.id))
	return links.filter((l) => !ids.has(l.visualId))
}

/** "Remove link" on a published link whose visual is gone: checked against
 * the store once more, then unpublished, and its record dropped once the
 * page is down (`useRetryUnpublish`). Resolves with the links still up: a
 * failed unpublish, and any whose visual turned out to exist. */
export const useRemoveOrphanedLinks = () => {
	const retryUnpublish = useRetryUnpublish()
	return useCallback(
		async (links: readonly OrphanedLink[]): Promise<OrphanedLink[]> => {
			const confirmed = await confirmOrphanedLinks(links)
			const stillUp = await retryUnpublish(
				confirmed.map((l) => ({
					instanceId: l.instanceId,
					publishId: l.publishId,
					visualId: l.visualId,
					visualName: "",
				}))
			)
			const up = new Set(stillUp.map((l) => l.instanceId))
			const checked = new Set(confirmed.map((l) => l.instanceId))
			return links.filter((l) => up.has(l.instanceId) || !checked.has(l.instanceId))
		},
		[retryUnpublish]
	)
}
