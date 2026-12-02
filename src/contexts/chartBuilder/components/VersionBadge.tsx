import { useEffect, useRef, useState } from "react"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { publishedInstancesOf } from "../lib/embedInstances"
import type { Dataset, DatasetMeta, EmbedInstance } from "../lib/types"
import { downloadVersionLog } from "../lib/versionLog"
import { describeVersionOrigin } from "../lib/versionTransforms"
import {
	currentDrawnVersionIdAtom,
	currentVisualIdAtom,
	currentVisualVersionIdsAtom,
	datasetIndexAtom,
	embedInstancesAtom,
	mutateDatasetBodyAtom,
	previewVersionIdAtom,
} from "../store/atoms"
import { useCurrentDatasetView } from "../store/useCurrentDatasetView"
import { useRemoveDataVersionFromVisual } from "../store/visualDataVersionActions"

import { Input } from "../../../components/ui/Input"
import {
	AddFromDataLibraryModal,
	formatVersionTime,
} from "./AddFromDataLibraryModal"

/** The remove-from-this-visualization confirm text. Nothing is deleted —
 *  the entry leaves this visual's list and the data stays stored — so the
 *  only thing worth warning about is a published copy of THIS visual
 *  pinned to that version, which can no longer be republished. */
export const removeVersionMessage = (
	versionNumber: number,
	pinnedByPublished: boolean
): string => {
	const base = `Remove v${versionNumber} from this visualization? Other visualizations are not affected, and the data stays in the data library.`
	return pinnedByPublished
		? `${base} A published copy of this visualization is pinned to this version and can no longer be republished.`
		: base
}

/** True when a published embed instance of `visualId` is pinned to
 *  `versionId` (a "latest" instance, `versionId` null, follows the visual
 *  and isn't pinned to anything). */
export const publishedPinTo = (
	instances: Record<string, EmbedInstance>,
	visualId: string | null,
	versionId: string
): boolean =>
	visualId !== null &&
	publishedInstancesOf(instances, visualId).some((i) => i.versionId === versionId)

/** The header's data version chip and its popover: the versions THIS
 *  visual holds (`currentVisualVersionIdsAtom` — its own list, not the
 *  data set's), numbered by position in that list, newest entry first.
 *  Picking a row is the visual's saved pick (`previewVersionIdAtom`, null =
 *  its last entry); Remove takes an entry off the list and never touches
 *  the data set (`useRemoveDataVersionFromVisual`).
 *
 *  `compact` (narrow layouts): drop the data set name so the chip fits on
 *  a phone row beside the action buttons; the version label stays. */
export const VersionBadge = ({ compact = false }: { compact?: boolean }) => {
	const view = useCurrentDatasetView()
	const setPreviewVersionId = useSetAtom(previewVersionIdAtom)
	const listIds = useAtomValue(currentVisualVersionIdsAtom)
	const drawnId = useAtomValue(currentDrawnVersionIdAtom)
	const visualId = useAtomValue(currentVisualIdAtom)
	const embedInstances = useAtomValue(embedInstancesAtom)
	const removeFromVisual = useRemoveDataVersionFromVisual()
	const mutateDatasetBody = useSetAtom(mutateDatasetBodyAtom)
	const [open, setOpen] = useState(false)
	const [pickerOpen, setPickerOpen] = useState(false)
	// Editing a note may first LOAD the full body (lazily, possibly over the
	// network) — a failure there must say so, or the edit just silently does
	// nothing. A refused Remove says so here too.
	const [error, setError] = useState<string | null>(null)
	const popoverRef = useRef<HTMLDivElement>(null)
	const datasetMeta = useDatasetById(view?.id ?? "")

	useEffect(() => {
		if (!open) return
		const onClick = (e: MouseEvent) => {
			const target = e.target as Node
			// Skip targets that React already detached from the DOM during this
			// event's bubble (e.g. clicking the "Add a note…" button replaces it
			// with an Input mid-bubble; without this guard, contains() returns
			// false and we'd incorrectly close the popover).
			if (!target.isConnected) return
			if (popoverRef.current && !popoverRef.current.contains(target)) {
				setOpen(false)
			}
		}
		// Defer one tick so the click that opened us doesn't immediately close it
		const id = window.setTimeout(
			() => window.addEventListener("click", onClick),
			0
		)
		return () => {
			window.clearTimeout(id)
			window.removeEventListener("click", onClick)
		}
	}, [open])

	if (!view) return null

	/** Apply `mutate` to the full dataset body, loading it first if this
	 * session only has the lazy per-version rows (the shared
	 * `mutateDatasetBodyAtom` owns the load and the prev-wins merge). The
	 * version list itself renders from metadata; only a note edit needs
	 * every row. Notes are the data set's (shared) metadata. */
	const mutateDataset = async (
		id: string,
		mutate: (d: Dataset) => Dataset
	): Promise<void> => {
		try {
			await mutateDatasetBody(id, mutate)
			setError(null)
		} catch {
			setError(
				"Couldn't load this data set to update it. Check your connection and try again."
			)
		}
	}

	const removeVersion = (versionId: string, versionNumber: number) => {
		const result = removeFromVisual(versionId)
		setError(
			result.ok ? null : `Couldn't remove v${versionNumber} from this visualization.`
		)
	}

	const editVersionNote = (versionId: string, note: string) => {
		void mutateDataset(view.id, (d) => ({
			...d,
			versions: d.versions.map((v) =>
				v.id === versionId
					? {
							...v,
							...(note.trim() ? { note: note.trim() } : { note: undefined }),
						}
					: v
			),
		}))
	}

	// Compact drops "· latest" too (the amber styling already flags a
	// pick other than the last entry) so the chip plus the action group fit
	// a 320px row.
	const badgeLabel =
		view.isLatest && !compact
			? `v${view.versionIndex} of ${view.totalVersions} · latest`
			: `v${view.versionIndex} of ${view.totalVersions}`

	return (
		<div className="relative" ref={popoverRef}>
			<button
				type="button"
				onClick={() => setOpen((v) => !v)}
				data-testid="version-badge"
				aria-expanded={open}
				className={`flex items-center gap-2 rounded-control border px-2 py-1 text-sm transition-colors ${
					view.isLatest
						? "border-stone-200 bg-white text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:bg-stone-800"
						: "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
				}`}
			>
				{!compact && (
					<span className="truncate font-medium">{view.name}</span>
				)}
				<span className="text-sm whitespace-nowrap">{badgeLabel}</span>
			</button>
			{open && (
				<div className="absolute top-full right-0 z-20 mt-1 w-80 rounded-md border border-stone-200 bg-white shadow-lg dark:border-stone-700 dark:bg-stone-800">
					<div className="border-b border-stone-200 px-3 py-2 dark:border-stone-700">
						<div className="truncate text-sm font-medium vc-heading">
							{view.name}
						</div>
						{/* The version in use right now: its upload time and note, so
						    the header answers "which data am I looking at?" without
						    scanning the list below. */}
						<div className="truncate text-xs vc-muted">
							v{view.versionIndex} · {formatVersionTime(view.versionCreatedAt)}
							{view.versionNote ? ` · ${view.versionNote}` : ""}
						</div>
					</div>
					{error && (
						<div className="border-b border-stone-200 px-3 py-2 text-sm text-red-700 dark:border-stone-700 dark:text-red-300">
							{error}
						</div>
					)}
					{!view.isLatest && (
						<button
							type="button"
							onClick={() => {
								setPreviewVersionId(null)
								setOpen(false)
							}}
							className="block w-full border-b border-stone-200 px-3 py-2 text-left text-sm text-blue-700 hover:bg-blue-50 dark:border-stone-700 dark:text-blue-300 dark:hover:bg-blue-900/30"
						>
							← Back to latest
						</button>
					)}
					<ul className="max-h-72 overflow-y-auto py-1">
						{datasetMeta && (
							<VersionList
								dataset={datasetMeta}
								listIds={listIds}
								drawnId={drawnId}
								onPick={(id) => {
									setPreviewVersionId(id)
									setOpen(false)
								}}
								onEditNote={editVersionNote}
								onRemove={removeVersion}
								pinnedByPublished={(id) =>
									publishedPinTo(embedInstances, visualId, id)
								}
							/>
						)}
					</ul>
					{datasetMeta && (
						<button
							type="button"
							onClick={() => {
								setOpen(false)
								setPickerOpen(true)
							}}
							className="block w-full border-t border-stone-200 px-3 py-2 text-left text-sm text-blue-700 hover:bg-blue-50 dark:border-stone-700 dark:text-blue-300 dark:hover:bg-blue-900/30"
						>
							Add from the data library…
						</button>
					)}
					{datasetMeta && (
						<button
							type="button"
							onClick={() => {
								// The visual's own entries, numbered as listed here.
								void downloadVersionLog(datasetMeta, listIds)
								setOpen(false)
							}}
							className="block w-full border-t border-stone-200 px-3 py-2 text-left text-sm text-blue-700 hover:bg-blue-50 dark:border-stone-700 dark:text-blue-300 dark:hover:bg-blue-900/30"
						>
							Export list of changes
						</button>
					)}
				</div>
			)}
			<AddFromDataLibraryModal
				open={pickerOpen}
				onClose={() => setPickerOpen(false)}
			/>
		</div>
	)
}

type VersionListProps = {
	dataset: DatasetMeta
	/** The visual's entries, oldest first (`currentVisualVersionIdsAtom`). */
	listIds: readonly string[]
	/** The entry the visual draws. */
	drawnId: string | null
	/** Draw this entry; null = the last entry. */
	onPick: (versionId: string | null) => void
	onEditNote: (versionId: string, note: string) => void
	onRemove: (versionId: string, versionNumber: number) => void
	pinnedByPublished: (versionId: string) => boolean
}

const VersionList = ({
	dataset,
	listIds,
	drawnId,
	onPick,
	onEditNote,
	onRemove,
	pinnedByPublished,
}: VersionListProps) => {
	const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
	const [noteDraft, setNoteDraft] = useState("")
	const byId = new Map(dataset.versions.map((v) => [v.id, v]))
	// Remove is offered while more than one entry remains (a visual always
	// holds at least one version), for any entry but the one drawn.
	const canRemove = listIds.length > 1
	const entries = listIds.flatMap((id, i) => {
		const v = byId.get(id)
		return v ? [{ v, versionNumber: i + 1, isLast: i === listIds.length - 1 }] : []
	})
	return (
		<>
			{entries.reverse().map(({ v, versionNumber, isLast }) => {
				const isActive = v.id === drawnId
				// How the version came to be: a hand edit, a reshape, a derived
				// variable — nothing for an import.
				const origin = describeVersionOrigin(v)
				return (
					<li
						key={v.id}
						className={`group/v px-3 py-2 text-sm transition-colors ${
							isActive
								? "bg-blue-50 dark:bg-blue-900/20"
								: "hover:bg-stone-100 dark:hover:bg-stone-700/50"
						}`}
					>
						<div className="flex items-center justify-between gap-2">
							<button
								type="button"
								onClick={() => onPick(isLast ? null : v.id)}
								className="min-w-0 flex-1 text-left"
							>
								<div className="flex items-center gap-2">
									<span className="font-medium text-stone-900 dark:text-stone-100">
										v{versionNumber}
									</span>
									{isLast && (
										<span className="text-sm vc-muted">latest</span>
									)}
								</div>
								<div className="text-sm vc-muted">
									{formatVersionTime(v.createdAt)} · {v.filename}
									{origin !== null && ` · ${origin}`}
								</div>
							</button>
							{canRemove && !isActive && (
								<button
									type="button"
									onClick={() => {
										const ok = globalThis.confirm(
											removeVersionMessage(versionNumber, pinnedByPublished(v.id))
										)
										if (ok) onRemove(v.id, versionNumber)
									}}
									className="text-sm opacity-0 transition-opacity group-hover/v:opacity-100 hover:text-red-600 focus-visible:opacity-100 vc-muted"
								>
									Remove
								</button>
							)}
						</div>
						{editingNoteId === v.id ? (
							<Input
								// eslint-disable-next-line jsx-a11y/no-autofocus -- initial focus for the inline note editor the user just opened
								autoFocus
								value={noteDraft}
								onChange={(e) => setNoteDraft(e.target.value)}
								onBlur={() => {
									onEditNote(v.id, noteDraft)
									setEditingNoteId(null)
								}}
								onKeyDown={(e) => {
									if (e.key === "Enter") {
										onEditNote(v.id, noteDraft)
										setEditingNoteId(null)
									}
									if (e.key === "Escape") setEditingNoteId(null)
								}}
								className="mt-1 w-full"
							/>
						) : (
							<button
								type="button"
								onClick={() => {
									setNoteDraft(v.note ?? "")
									setEditingNoteId(v.id)
								}}
								className="mt-1 w-full text-left text-sm italic hover:text-stone-700 dark:hover:text-stone-200 vc-muted"
							>
								{v.note || "Add a note…"}
							</button>
						)}
					</li>
				)
			})}
		</>
	)
}

// The version list is pure metadata (id, filename, createdAt, note), so it
// reads the INDEX — present for every dataset — rather than the loaded-bodies
// map, which is empty for a dataset opened lazily and left the popover blank.
const useDatasetById = (id: string): DatasetMeta | undefined => {
	const [index] = useAtom(datasetIndexAtom)
	return index[id]
}
