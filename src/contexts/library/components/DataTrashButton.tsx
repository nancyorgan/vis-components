import { useState } from "react"
import { useAtom, useAtomValue } from "jotai"
import { Button } from "../../../components/ui/Button"
import { Modal } from "../../../components/ui/Modal"
import {
	dataFoldersAtom,
	datasetIndexAtom,
} from "../../chartBuilder/store/atoms"
import {
	useDeleteDatasetsForGood,
	type DeleteDatasetsResult,
} from "../hooks/useDatasetActions"
import { useDatasetUseCounts } from "../hooks/useDataFoldersView"
import { latestVersionOf } from "../lib/dataLineage"
import {
	restoreDatasets,
	trashedDatasetIds,
	untrashDatasets,
} from "../lib/dataTrash"
import { folderAncestors } from "../lib/folderSubtree"
import { TrashIcon } from "./DeleteVisualButton"

const plural = (n: number, word: string) =>
	`${n} ${word}${n === 1 ? "" : "s"}`

/** "“A”", "“A” and “B”", "“A”, “B” and “C”". */
const nameList = (names: readonly string[]): string => {
	const quoted = names.map((n) => `“${n}”`)
	return quoted.length <= 1
		? (quoted[0] ?? "")
		: `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}`
}

/** What the Data trash says when the store kept some of the data sets it
 *  was asked to delete for good: one sentence per reason, naming them.
 *  null when every one went. */
export const notDeletedText = (
	result: Pick<DeleteDatasetsResult, "inUse" | "changed" | "failed"> &
		Partial<Pick<DeleteDatasetsResult, "unchecked" | "untagged">>,
	nameOf: (id: string) => string
): string | null => {
	const sentence = (ids: readonly string[], why: (one: boolean) => string) => {
		if (ids.length === 0) return []
		const one = ids.length === 1
		return [`${nameList(ids.map(nameOf))} ${one ? "was" : "were"} not deleted because ${why(one)}`]
	}
	const sentences = [
		...sentence(
			result.inUse,
			(one) => `a visualization or a published copy uses ${one ? "it" : "them"}.`
		),
		...sentence(
			result.changed,
			(one) =>
				`${one ? "it" : "they"} changed since this page was loaded. Reload the page and try again.`
		),
		...sentence(
			result.untagged ?? [],
			(one) =>
				`this page could not check which copy of ${one ? "it" : "them"} is stored. Reload the page and try again.`
		),
		...sentence(
			result.unchecked ?? [],
			() => "the server could not check what uses it. Reload the page and try again."
		),
		...sentence(result.failed, () => "the server could not be reached. Try again."),
	]
	return sentences.length === 0 ? null : sentences.join(" ")
}

/** The Data tab's Trash: the same floating can the visuals' listing has
 *  (`TrashButton`), holding data sets instead. "Move to trash" puts a data
 *  set here (`lib/dataTrash.ts`); the panel restores it — to the folder it
 *  was in, and says where it went — or deletes it for good, which is the
 *  only place a data set's rows are removed. A trashed data set that has
 *  come into use since, by a chart this tab knows (only an old tab could do
 *  it), is restored rather than deleted. A data set leaves the trash only
 *  once the store has deleted it: one the store keeps (a chart this tab
 *  never loaded uses it, or it changed since the page loaded) stays, and
 *  the panel says why. */
export const DataTrashButton = () => {
	const datasets = useAtomValue(datasetIndexAtom)
	const [folders, setFolders] = useAtom(dataFoldersAtom)
	const deleteForGood = useDeleteDatasetsForGood()
	const useCounts = useDatasetUseCounts()
	const [open, setOpen] = useState(false)
	const [confirmEmpty, setConfirmEmpty] = useState(false)
	// Where the last restore put its data set, said in the panel.
	const [restoredNote, setRestoredNote] = useState<string | null>(null)
	// Which data sets the last delete could not take, and why.
	const [notDeletedNote, setNotDeletedNote] = useState<string | null>(null)
	// A delete is waiting for the store's answer.
	const [busy, setBusy] = useState(false)

	// Ids whose data set is gone (deleted from another tab) just drop out.
	const trashed = trashedDatasetIds(folders)
		.map((id) => datasets[id])
		.filter((meta) => meta !== undefined)
	const count = trashed.length

	const close = () => {
		setOpen(false)
		setConfirmEmpty(false)
		setRestoredNote(null)
		setNotDeletedNote(null)
	}
	const restore = (id: string, name: string) => {
		setNotDeletedNote(null)
		const result = restoreDatasets(folders, [id])
		void setFolders(result.folders)
		const home = result.restoredTo.get(id) ?? null
		setRestoredNote(
			home
				? `Restored “${name}” to ${folderAncestors(result.folders, home.id)
						.map((f) => f.name)
						.join(" / ")}.`
				: result.folderGone.includes(id)
					? `Restored “${name}” to Not in a folder. The folder it was in has been deleted.`
					: `Restored “${name}” to Not in a folder.`
		)
	}
	/** Delete for good; resolves true when every one went. */
	const purge = async (ids: string[]): Promise<boolean> => {
		setRestoredNote(null)
		setNotDeletedNote(null)
		const names = new Map(ids.map((id) => [id, datasets[id]?.name ?? id]))
		const used = ids.filter((id) => useCounts.has(id))
		if (used.length > 0) void setFolders((prev) => untrashDatasets(prev, used))
		setBusy(true)
		try {
			const result = await deleteForGood(ids.filter((id) => !useCounts.has(id)))
			if (result.deleted.length > 0) {
				void setFolders((prev) => untrashDatasets(prev, result.deleted))
			}
			const note = notDeletedText(result, (id) => names.get(id) ?? id)
			setNotDeletedNote(note)
			return note === null
		} finally {
			setBusy(false)
		}
	}

	return (
		<>
			<button
				type="button"
				onClick={() => setOpen(true)}
				title="Trash"
				aria-label={
					count === 0
						? "Open trash (empty)"
						: `Open trash, ${plural(count, "data set")}`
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
				title={count === 0 ? "Trash" : `Trash · ${plural(count, "data set")}`}
				widthClass="max-w-lg"
			>
				<div className="flex flex-col gap-4">
					{restoredNote !== null && (
						<p role="status" className="text-sm vc-text">
							{restoredNote}
						</p>
					)}
					{notDeletedNote !== null && (
						<p role="alert" className="vc-notice-warning">
							{notDeletedNote}
						</p>
					)}
					{count === 0 ? (
						<p className="text-sm vc-muted">
							Nothing in the trash. Data sets you move to the trash wait here
							until you restore them or empty the trash.
						</p>
					) : (
						<ul className="flex flex-col divide-y divide-stone-200 dark:divide-stone-700">
							{trashed.map((meta) => {
								const latest = latestVersionOf(meta)
								return (
									<li key={meta.id} className="flex items-center gap-3 py-2">
										<div className="min-w-0 flex-1">
											<div className="truncate text-sm font-medium vc-heading">
												{meta.name}
											</div>
											<div className="truncate text-xs vc-muted">
												{(latest?.rowCount ?? 0).toLocaleString()} rows ×{" "}
												{(latest?.fields ?? meta.fields).length} columns ·{" "}
												{plural(meta.versions.length, "version")}
											</div>
										</div>
										<Button
											compact
											disabled={busy}
											onClick={() => restore(meta.id, meta.name)}
										>
											Restore
										</Button>
										<button
											type="button"
											disabled={busy}
											onClick={() => void purge([meta.id])}
											className="text-sm whitespace-nowrap hover:text-red-700 dark:hover:text-red-300 vc-muted"
										>
											Delete forever
										</button>
									</li>
								)
							})}
						</ul>
					)}
					{count > 0 &&
						(confirmEmpty ? (
							<div className="flex flex-col gap-3 rounded-card border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-900/20">
								<p className="text-sm vc-text">
									Permanently delete {plural(count, "data set")} and every
									version of {count === 1 ? "it" : "them"}? This can&rsquo;t be
									undone.
								</p>
								<div className="flex justify-end gap-2">
									<Button
										compact
										disabled={busy}
										onClick={() => setConfirmEmpty(false)}
									>
										Cancel
									</Button>
									<Button
										compact
										danger
										disabled={busy}
										onClick={async () => {
											if (await purge(trashed.map((m) => m.id))) close()
											else setConfirmEmpty(false)
										}}
									>
										{busy ? "Deleting…" : "Yes, empty the trash"}
									</Button>
								</div>
							</div>
						) : (
							<div className="flex justify-end">
								<Button
									compact
									danger
									disabled={busy}
									onClick={() => setConfirmEmpty(true)}
								>
									Empty trash…
								</Button>
							</div>
						))}
				</div>
			</Modal>
		</>
	)
}
