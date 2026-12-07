import { useRef, useState } from "react"
import { Button } from "../../../components/ui/Button"
import { Modal } from "../../../components/ui/Modal"
import { describeStoredCopy } from "../../chartBuilder/lib/storedCopy"
import type { DatasetMeta, Folder } from "../../chartBuilder/lib/types"
import {
	useUploadDatasetToLibrary,
	type LibraryUploadResult,
} from "../hooks/useDatasetActions"
import { folderAncestors } from "../lib/folderSubtree"
import { FolderPickerModal } from "./FolderPickerModal"

/** One line about an upload, shown under the Data tab's header. */
export type UploadNotice = { kind: "done" | "warning" | "error"; text: string }

/** Files whose rows the library already stores, waiting for the user's
 *  answer: leave them out, or upload them anyway. */
type HeldBack = {
	files: Array<{ file: File; name: string; stored: string }>
	folderId: string | null
	where: string
	/** The lines for the files of the same pick that weren't held back. */
	notices: UploadNotice[]
}

/** The Data tab's "Upload data set": pick one or more CSV files, pick the
 *  folder they go in, and they join the library as data sets — no
 *  visualization needed. With no folders of the user's there is nothing to
 *  pick, so the files upload straight into "not in a folder". `onNotices`
 *  gets a line per file: where it went, a size or performance warning, or
 *  why it wasn't stored.
 *
 *  A file whose rows are already a version of a listed data set, whatever
 *  its name, isn't stored at once: after the others have gone in, a dialog
 *  names the data set each one is already in and asks whether to leave
 *  them out or upload them anyway. */
export const UploadDatasetButton = ({
	folders,
	initialFolderId,
	listed,
	onNotices,
}: {
	/** The user's own data folders — the stock shelf and the trash excluded. */
	folders: readonly Folder[]
	initialFolderId: string | null
	/** The data sets the Data tab lists, for the same-file check. */
	listed: Record<string, DatasetMeta>
	onNotices: (notices: UploadNotice[]) => void
}) => {
	const upload = useUploadDatasetToLibrary()
	const inputRef = useRef<HTMLInputElement>(null)
	// Files picked and waiting for a destination.
	const [pending, setPending] = useState<File[] | null>(null)
	const [busy, setBusy] = useState(false)
	const [heldBack, setHeldBack] = useState<HeldBack | null>(null)

	/** The lines one stored (or refused) file adds. */
	const noticesFor = (
		result: Exclude<LibraryUploadResult, { storedAs: unknown }>,
		where: string
	): UploadNotice[] => {
		if (result.ok)
			return [
				{ kind: "done", text: `Uploaded “${result.name}” to ${where}.` },
				...(result.warning
					? [{ kind: "warning" as const, text: result.warning }]
					: []),
			]
		if ("duplicateOf" in result)
			return [
				{
					kind: "warning",
					text: `“${result.name}” is already in the library with the same contents, so it wasn't uploaded again.`,
				},
			]
		return [
			{ kind: "error", text: `Couldn't upload “${result.name}”: ${result.error}` },
		]
	}

	const run = async (files: File[], folderId: string | null) => {
		setPending(null)
		setBusy(true)
		const where =
			folderId === null
				? "Not in a folder"
				: folderAncestors(folders, folderId)
						.map((f) => f.name)
						.join(" / ")
		const notices: UploadNotice[] = []
		const held: HeldBack["files"] = []
		for (const file of files) {
			const result = await upload(file, folderId, listed)
			if ("storedAs" in result) {
				const dataset = listed[result.storedAs.datasetId]
				held.push({
					file,
					name: result.name,
					stored: dataset
						? describeStoredCopy(
								dataset,
								result.storedAs.versionId,
								(id) => listed[id]?.name
							)
						: "another data set",
				})
			} else for (const notice of noticesFor(result, where)) notices.push(notice)
		}
		setBusy(false)
		onNotices(notices)
		if (held.length > 0) setHeldBack({ files: held, folderId, where, notices })
	}

	const leaveOut = (held: HeldBack) => {
		setHeldBack(null)
		onNotices([
			...held.notices,
			...held.files.map(
				(f): UploadNotice => ({
					kind: "warning",
					text: `“${f.name}” is already in the library as ${f.stored}, so it wasn't uploaded again.`,
				})
			),
		])
	}

	const uploadAnyway = async (held: HeldBack) => {
		setHeldBack(null)
		setBusy(true)
		const notices = [...held.notices]
		for (const { file, name } of held.files) {
			const result = await upload(file, held.folderId, listed, { storeCopy: true })
			// `storeCopy` never answers `storedAs`; the guard is for the type.
			if ("storedAs" in result)
				notices.push({ kind: "error", text: `Couldn't upload “${name}”.` })
			else for (const notice of noticesFor(result, held.where)) notices.push(notice)
		}
		setBusy(false)
		onNotices(notices)
	}

	return (
		<>
			<input
				ref={inputRef}
				type="file"
				accept=".csv,text/csv"
				multiple
				hidden
				aria-label="CSV files to upload"
				onChange={(e) => {
					const files = [...(e.target.files ?? [])]
					// Cleared so picking the same file again fires a change.
					e.target.value = ""
					if (files.length === 0) return
					if (folders.length === 0) void run(files, null)
					else setPending(files)
				}}
			/>
			<Button compact disabled={busy} onClick={() => inputRef.current?.click()}>
				{busy ? "Uploading…" : "Upload data set"}
			</Button>
			<FolderPickerModal
				open={pending !== null}
				title={
					pending?.length === 1
						? `Upload ${pending[0].name}`
						: `Upload ${pending?.length ?? 0} data sets`
				}
				confirmLabel="Upload"
				folders={folders}
				rootLabel="Not in a folder"
				initialTarget={initialFolderId}
				onCancel={() => setPending(null)}
				onConfirm={(folderId) => {
					if (pending) void run(pending, folderId)
				}}
			/>
			<Modal
				open={heldBack !== null}
				onClose={() => heldBack && leaveOut(heldBack)}
				title="Already in the data library"
				widthClass="max-w-lg"
			>
				{heldBack && (
					<div className="flex flex-col gap-4">
						<div className="flex flex-col gap-1">
							{heldBack.files.map((f) => (
								<div key={f.file.name} className="vc-notice-warning py-2">
									<span className="font-medium">{f.file.name}</span> is already
									in the data library as {f.stored}.
								</div>
							))}
						</div>
						<div className="text-sm vc-text">
							{heldBack.files.length === 1
								? "It hasn't been uploaded. Uploading it anyway stores a second copy."
								: "They haven't been uploaded. Uploading them anyway stores a second copy of each."}
						</div>
						{/* The same labels, in the same order, as the editor's offer
						    (`StoredCopyOfferModal`), which adds "Use that data set". */}
						<div className="flex flex-wrap justify-end gap-2">
							<Button
								compact
								onClick={() => leaveOut(heldBack)}
								// eslint-disable-next-line jsx-a11y/no-autofocus -- the suggested answer in a dialog the app raised
								autoFocus
							>
								Don&rsquo;t upload
							</Button>
							<Button compact onClick={() => void uploadAnyway(heldBack)}>
								Upload anyway
							</Button>
						</div>
					</div>
				)}
			</Modal>
		</>
	)
}
