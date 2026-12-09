import { useEffect, useMemo, useState } from "react"
import { useAtomValue } from "jotai"
import type { DatasetMeta, Folder, Visual } from "../../chartBuilder/lib/types"
import {
	dataFoldersAtom,
	datasetIndexAtom,
	embedInstancesAtom,
	foldersAtom,
	trashedVisualsAtom,
	visualsAtom,
} from "../../chartBuilder/store/atoms"
import {
	confirmOrphanedLinks,
	orphanedLinkCandidatesAtom,
	usePurgeVisuals,
	useRemoveOrphanedLinks,
	useRestoreVisuals,
	type OrphanedLink,
	type PurgeOutcome,
} from "../../chartBuilder/store/useDeleteVisuals"

import { Button } from "../../../components/ui/Button"
import { Checkbox } from "../../../components/ui/Checkbox"
import { Modal } from "../../../components/ui/Modal"
import { useMoveDatasetsToTrash } from "../hooks/useDatasetActions"
import { editorDraftRefAtom } from "../hooks/useVersionUsage"
import { formatBytes, latestVersionOf } from "../lib/dataLineage"
import { datasetsFreedByPurge } from "../lib/dataTrash"
import type { EditorDraftRef } from "../lib/editorDraftUse"
import { TrashIcon } from "./DeleteVisualButton"
import { TEXT_ACTION } from "./VersionUsage"
import { VisualThumbnail } from "./VisualThumbnail"

const formatDeletedAt = (ts: number): string =>
	new Date(ts).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	})

const plural = (n: number, word: string) =>
	`${n} ${word}${n === 1 ? "" : "s"}`

/** A data set's latest version as the Data tab's trash describes it:
 *  "1,204 rows × 6 columns · 88 KB" (no size when none is stored). */
const datasetFacts = (meta: DatasetMeta): string => {
	const latest = latestVersionOf(meta)
	const shape = `${(latest?.rowCount ?? 0).toLocaleString()} rows × ${(latest?.fields ?? meta.fields).length.toLocaleString()} columns`
	return latest?.byteSize === undefined
		? shape
		: `${shape} · ${formatBytes(latest.byteSize)}`
}

/** The data sets deleting `purgedIds` for good would leave unused
 *  (`datasetsFreedByPurge`), as their index entries. Worked out BEFORE the
 *  purge: afterwards the visuals that named them are gone. */
const freedDatasets = (
	purgedIds: readonly string[],
	{
		visuals,
		editorDraft,
		datasets,
		dataFolders,
		visualFolders,
	}: {
		visuals: readonly Visual[]
		editorDraft: EditorDraftRef
		datasets: Readonly<Record<string, DatasetMeta>>
		dataFolders: readonly Folder[]
		visualFolders: readonly Folder[]
	}
): DatasetMeta[] =>
	datasetsFreedByPurge({
		purgedIds,
		visuals,
		editorDraft,
		datasetIds: Object.keys(datasets),
		dataFolders,
		visualFolders,
	}).flatMap((id) => (datasets[id] ? [datasets[id]] : []))

const quoted = (names: readonly string[]) =>
	names.map((n) => `“${n}”`).join(", ")

/** The status line after a single row's Delete forever: what was deleted
 *  and, when the purge left data sets nothing else uses, which. */
export const deletedNoteText = (
	visualName: string,
	freedNames: readonly string[]
): string => {
	const deleted = `Deleted “${visualName}”.`
	if (freedNames.length === 0) return deleted
	if (freedNames.length === 1)
		return `${deleted} “${freedNames[0]}” is no longer used by any visualization.`
	return `${deleted} ${freedNames.length} data sets are no longer used by any visualization: ${quoted(freedNames)}.`
}

/** The same line once its "Move … to the Data trash" has run: `moved` went;
 *  `kept` had come into use by then (the move checks at that moment). */
export const movedNoteText = (
	moved: readonly string[],
	kept: readonly string[]
): string => {
	const restorable = `${moved.length === 1 ? "It" : "They"} can be restored from the Data tab.`
	if (kept.length === 0) return `Moved to the Data trash. ${restorable}`
	const inUse = `${kept.length === 1 ? "is" : "are"} in use now`
	if (moved.length === 0)
		return `Nothing was moved: ${quoted(kept)} ${inUse}.`
	return `Moved ${quoted(moved)} to the Data trash (${quoted(kept)} ${inUse}). ${restorable}`
}

/** The warning over the published links whose visualization was deleted
 *  for good but whose page could not be taken down: they are still online
 *  until their links are removed. */
export const linksLeftPublicText = (count: number): string =>
	count === 1
		? "The published page of a deleted visualization is still online. Remove its link to take it down."
		: `${count} published pages of deleted visualizations are still online. Remove their links to take them down.`

/** What the last single-row Delete forever did, said in the panel until it
 *  closes or another delete happens. */
type DeletedNote = {
	visualId: string
	visualName: string
	/** The data sets that purge left unused, worked out before it. */
	freed: DatasetMeta[]
	/** The purge's save: the move waits for it, as Empty trash's does. */
	purged: Promise<unknown>
	/** null until "Move … to the Data trash" is pressed; "moving" while it
	 *  waits on the purge's save; "failed" when that save failed (nothing
	 *  moves); then the ids it moved. */
	move: null | "moving" | "failed" | readonly string[]
}

/** The library's Trash: a floating can in the page's bottom-right corner
 * (badge = how many visuals it holds) that opens the Trash panel. Deleting
 * a visual anywhere in the library moves it here; the panel restores it or
 * purges it for good — purge is the only place the old delete cascade
 * (unpublish embeds) still runs; a public link it could not take down keeps
 * its record, and every such record (whatever tab or session the purge ran
 * in) is listed in a warning with "Remove link". Data sets stay, in the Data tab: Empty
 * trash's confirmation names any that only the trashed visualizations use
 * (`datasetsFreedByPurge`) and offers, unchecked, to move them to the Data
 * trash as well — the Data tab's own Move to trash, restorable there. A
 * single row's Delete forever asks nothing; afterwards a status line names
 * any data set it left unused, with a button that moves it the same way. */
export const TrashButton = () => {
	const trashed = useAtomValue(trashedVisualsAtom)
	const datasets = useAtomValue(datasetIndexAtom)
	const instances = useAtomValue(embedInstancesAtom)
	const visuals = useAtomValue(visualsAtom)
	const editorDraft = useAtomValue(editorDraftRefAtom)
	const dataFolders = useAtomValue(dataFoldersAtom)
	const visualFolders = useAtomValue(foldersAtom)
	const restoreVisuals = useRestoreVisuals()
	const purgeVisuals = usePurgeVisuals()
	const removeOrphanedLinks = useRemoveOrphanedLinks()
	const moveDatasetsToTrash = useMoveDatasetsToTrash()
	const candidates = useAtomValue(orphanedLinkCandidatesAtom)
	const [open, setOpen] = useState(false)
	const [confirmEmpty, setConfirmEmpty] = useState(false)
	// The data sets checked to go to the Data trash with the purge. None by
	// default: keeping the data is what a purge does.
	const [alsoTrash, setAlsoTrash] = useState<ReadonlySet<string>>(new Set())
	const [deletedNote, setDeletedNote] = useState<DeletedNote | null>(null)
	// Published links whose visualization is gone (a purge, in any tab and
	// at any time, could not take their page down). Worked out from the
	// stored records, not remembered here, so a reload or another page
	// loses none of them; offered only once the store confirms no visual of
	// theirs exists (`confirmOrphanedLinks`).
	const [confirmed, setConfirmed] = useState<readonly OrphanedLink[]>([])
	const [recheck, setRecheck] = useState(0)
	// The names of visualizations this tab purged, to say which page is
	// which; a link found after a reload is named by its address.
	const [purgedNames, setPurgedNames] = useState<ReadonlyMap<string, string>>(new Map())
	const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set())
	const [notRemoved, setNotRemoved] = useState<ReadonlySet<string>>(new Set())

	useEffect(() => {
		if (candidates.length === 0) return
		let current = true
		void confirmOrphanedLinks(candidates).then((links) => {
			if (current) setConfirmed(links)
		})
		return () => {
			current = false
		}
	}, [candidates, recheck, open])
	// Confirmed AND still a candidate: a link whose record is gone (removed
	// here or elsewhere) leaves at once, before the store is asked again.
	const leftPublic = useMemo(() => {
		const stillCandidates = new Set(candidates.map((c) => c.instanceId))
		return confirmed.filter((l) => stillCandidates.has(l.instanceId))
	}, [candidates, confirmed])

	const count = trashed.length
	const publishedCount = trashed.filter((v) =>
		Object.values(instances).some(
			(i) => i.visualId === v.id && i.publishId !== undefined
		)
	).length

	// Worked out while the confirmation shows, so it is what the user sees
	// at the moment they confirm.
	const freed = useMemo(
		() =>
			confirmEmpty
				? freedDatasets(
						trashed.map((v) => v.id),
						{ visuals, editorDraft, datasets, dataFolders, visualFolders }
					)
				: [],
		[
			confirmEmpty,
			trashed,
			visuals,
			editorDraft,
			datasets,
			dataFolders,
			visualFolders,
		]
	)

	const setConfirming = (next: boolean) => {
		setConfirmEmpty(next)
		setAlsoTrash(new Set())
	}

	const close = () => {
		setOpen(false)
		setConfirming(false)
		setDeletedNote(null)
	}

	/** When a purge left public links online, open the panel again (Empty
	 *  trash has closed it: the warning must be seen) and ask the store
	 *  again, now that the purged visuals are gone from it too. */
	const reportLeftPublic = ({ linksLeftPublic }: PurgeOutcome) => {
		if (linksLeftPublic.length === 0) return
		setPurgedNames((prev) => {
			const next = new Map(prev)
			for (const l of linksLeftPublic) next.set(l.visualId, l.visualName)
			return next
		})
		setRecheck((n) => n + 1)
		setOpen(true)
	}

	const removeLink = (link: OrphanedLink) => {
		const id = link.instanceId
		setRemoving((prev) => new Set(prev).add(id))
		setNotRemoved((prev) => {
			const next = new Set(prev)
			next.delete(id)
			return next
		})
		void removeOrphanedLinks([link])
			.then((stillUp) => {
				if (stillUp.length > 0) setNotRemoved((prev) => new Set(prev).add(id))
			})
			.finally(() => {
				setRemoving((prev) => {
					const next = new Set(prev)
					next.delete(id)
					return next
				})
				setRecheck((n) => n + 1)
			})
	}

	const linkLabel = (link: OrphanedLink): string => {
		const name = purgedNames.get(link.visualId)
		if (name) return `“${name}”`
		return link.url ?? "A published page"
	}

	/** One row's Delete forever: no question asked. What it left unused is
	 *  worked out first and said after, with a button to move it on — never
	 *  moved without that press. */
	const deleteForever = (visual: Visual) => {
		const left = freedDatasets([visual.id], {
			visuals,
			editorDraft,
			datasets,
			dataFolders,
			visualFolders,
		})
		const purged = purgeVisuals([visual.id])
		// Handled here; the move reads the outcome again if it is pressed.
		purged.then(reportLeftPublic, () => undefined)
		setDeletedNote({
			visualId: visual.id,
			visualName: visual.name,
			freed: left,
			purged,
			move: null,
		})
	}

	const moveFreedToDataTrash = () => {
		if (deletedNote === null || deletedNote.move !== null) return
		const { visualId, freed: left, purged } = deletedNote
		const settle = (move: DeletedNote["move"]) =>
			setDeletedNote((prev) =>
				prev?.visualId === visualId ? { ...prev, move } : prev
			)
		settle("moving")
		// Only once the visual is really gone, and only the ones nothing uses
		// even then (the move checks again), as Empty trash does.
		void purged.then(
			() => settle(moveDatasetsToTrash(left.map((d) => d.id))),
			() => settle("failed")
		)
	}

	const onEmpty = () => {
		const chosen = freed.filter((d) => alsoTrash.has(d.id)).map((d) => d.id)
		const purged = purgeVisuals(trashed.map((v) => v.id))
		// Only once the visuals are really gone, and only the ones nothing
		// uses even then (the move checks again). A failed purge moves none.
		void purged.then(
			(outcome) => {
				if (chosen.length > 0) moveDatasetsToTrash(chosen)
				reportLeftPublic(outcome)
			},
			() => undefined
		)
		close()
	}

	const toggleAlsoTrash = (id: string, on: boolean) =>
		setAlsoTrash((prev) => {
			const next = new Set(prev)
			if (on) next.add(id)
			else next.delete(id)
			return next
		})

	const deleting = count === 1 ? "the visualization" : "the visualizations"
	const freedSection = freed.length > 0 && (
		<div
			className="flex flex-col gap-2 border-t border-red-200 pt-3 dark:border-red-900"
			data-testid="trash-freed-datasets"
		>
			{freed.length === 1 ? (
				<>
					<p className="text-sm vc-text">
						1 data set is used only by {deleting} being deleted:
					</p>
					<p className="text-sm">
						<span className="font-medium vc-heading">{freed[0].name}</span>{" "}
						<span className="vc-muted">· {datasetFacts(freed[0])}</span>
					</p>
					<Checkbox
						label="Also move this data set to the Data trash"
						checked={alsoTrash.has(freed[0].id)}
						onChange={(on) => toggleAlsoTrash(freed[0].id, on)}
					/>
				</>
			) : (
				<>
					<p className="text-sm vc-text">
						{freed.length} data sets are used only by {deleting} being deleted.
						Also move to the Data trash:
					</p>
					{freed.map((meta) => (
						<Checkbox
							key={meta.id}
							label={
								<>
									{meta.name}{" "}
									<span className="vc-muted">· {datasetFacts(meta)}</span>
								</>
							}
							checked={alsoTrash.has(meta.id)}
							onChange={(on) => toggleAlsoTrash(meta.id, on)}
						/>
					))}
				</>
			)}
			<p className="text-xs vc-muted">
				Data sets in the Data trash can be restored from the Data tab.
			</p>
		</div>
	)

	const deletedLine = (note: DeletedNote): string => {
		const { move, freed: left, visualName } = note
		if (move === null || move === "moving")
			return deletedNoteText(
				visualName,
				left.map((d) => d.name)
			)
		if (move === "failed")
			return `Nothing was moved: deleting “${visualName}” didn’t save.`
		const went = new Set(move)
		return movedNoteText(
			left.filter((d) => went.has(d.id)).map((d) => d.name),
			left.filter((d) => !went.has(d.id)).map((d) => d.name)
		)
	}

	return (
		<>
			<button
				type="button"
				onClick={() => setOpen(true)}
				title="Trash"
				data-tip="trash"
				aria-label={
					count === 0 ? "Open trash (empty)" : `Open trash, ${plural(count, "item")}`
				}
				className="bg-brand-text-aa fixed right-6 bottom-6 z-40 flex h-12 w-12 items-center justify-center rounded-full shadow-lg transition-all hover:shadow-xl"
			>
				<TrashIcon size={20} />
				{count > 0 && (
					<span
						className="absolute -top-1 -right-1 min-w-5 rounded-full bg-red-600 px-1.5 text-center text-xs leading-5 font-semibold text-white ring-2 ring-white dark:ring-stone-900"
						aria-hidden="true"
					>
						{count}
					</span>
				)}
			</button>
			<Modal
				open={open}
				onClose={close}
				title={count === 0 ? "Trash" : `Trash · ${plural(count, "visualization")}`}
				widthClass="max-w-lg"
			>
				<div className="flex flex-col gap-4">
					{leftPublic.length > 0 && (
						<div
							role="alert"
							className="vc-notice-warning flex flex-col gap-1"
							data-testid="trash-links-left-public"
						>
							<span>{linksLeftPublicText(leftPublic.length)}</span>
							<ul className="flex flex-col gap-1">
								{leftPublic.map((link) => (
									<li
										key={link.instanceId}
										className="flex min-w-0 flex-wrap items-center gap-x-2"
									>
										<span className="min-w-0 truncate">{linkLabel(link)}</span>
										<button
											type="button"
											className={TEXT_ACTION}
											disabled={removing.has(link.instanceId)}
											onClick={() => removeLink(link)}
										>
											Remove link
										</button>
										{notRemoved.has(link.instanceId) && (
											<span>It could not be removed. Try again.</span>
										)}
									</li>
								))}
							</ul>
						</div>
					)}
					{deletedNote !== null && (
						<div
							role="status"
							className="flex flex-wrap items-center gap-x-2 text-sm vc-text"
							data-testid="trash-deleted-note"
						>
							<span>{deletedLine(deletedNote)}</span>
							{/* Until it is pressed (and while it waits on the
							 *  purge's save): nothing moves without it. */}
							{deletedNote.freed.length > 0 &&
								(deletedNote.move === null ||
									deletedNote.move === "moving") && (
									<button
										type="button"
										className={TEXT_ACTION}
										disabled={deletedNote.move === "moving"}
										onClick={moveFreedToDataTrash}
									>
										{deletedNote.freed.length === 1
											? "Move it to the Data trash"
											: "Move them to the Data trash"}
									</button>
								)}
						</div>
					)}
					{count === 0 ? (
						<p className="text-sm vc-muted">
							Nothing in the trash. Deleted visualizations wait here until you
							restore them or empty the trash.
						</p>
					) : (
						<ul className="flex flex-col divide-y divide-stone-200 dark:divide-stone-700">
							{trashed.map((v) => (
								<li key={v.id} className="flex items-center gap-3 py-2">
									<VisualThumbnail
										visual={v}
										className="h-12 w-16 flex-shrink-0 rounded"
									/>
									<div className="min-w-0 flex-1">
										<div className="truncate text-sm font-medium vc-heading">
											{v.name}
										</div>
										<div className="truncate text-xs vc-muted">
											{v.datasetId && datasets[v.datasetId]
												? `Data set: ${datasets[v.datasetId].name} · `
												: ""}
											Deleted {formatDeletedAt(v.deletedAt ?? 0)}
										</div>
									</div>
									<Button compact onClick={() => restoreVisuals([v.id])}>
										Restore
									</Button>
									<button
										type="button"
										onClick={() => deleteForever(v)}
										className="text-sm whitespace-nowrap hover:text-red-700 dark:hover:text-red-300 vc-muted"
									>
										Delete forever
									</button>
								</li>
							))}
						</ul>
					)}
					{count > 0 &&
						(confirmEmpty ? (
							<div className="flex flex-col gap-3 rounded-card border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-900/20">
								<p className="text-sm vc-text">
									Permanently delete {plural(count, "visualization")}? This
									can&rsquo;t be undone.
									{publishedCount > 0
										? ` ${plural(publishedCount, "visualization")} ${
												publishedCount === 1 ? "has" : "have"
											} published embeds — their public embed URLs will stop working.`
										: ""}{" "}
									Their data sets stay in the library&rsquo;s Data tab.
								</p>
								{freedSection}
								<div className="flex justify-end gap-2">
									<Button compact onClick={() => setConfirming(false)}>
										Cancel
									</Button>
									<Button compact danger onClick={onEmpty}>
										Yes, empty the trash
									</Button>
								</div>
							</div>
						) : (
							<div className="flex justify-end">
								<Button compact danger onClick={() => setConfirming(true)}>
									Empty trash…
								</Button>
							</div>
						))}
				</div>
			</Modal>
		</>
	)
}
