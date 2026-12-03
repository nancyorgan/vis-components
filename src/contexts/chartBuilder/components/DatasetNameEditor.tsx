import { forwardRef, useId, useImperativeHandle, useState } from "react"
import { useAtomValue, useSetAtom } from "jotai"
import { withFreshContentHash } from "../lib/datasetDedupe"
import { nameCollides } from "../lib/nameUniqueness"
import { datasetIndexAtom, mutateDatasetBodyAtom } from "../store/atoms"

/** Click-to-edit rename control for a data set — the same hover-pencil
 *  affordance the Fields panel gives a column. Enter/blur commits, Escape
 *  cancels, and an emptied box cancels too (a data set always has a name).
 *  Same-named data sets are allowed — the id is the identity — so a name
 *  another data set already carries only warns while typing. The rename
 *  goes through `mutateDatasetBodyAtom` (which loads the body first when this
 *  session only holds the lazy per-version rows) and refreshes the content
 *  hash, which covers the name: a stale hash would make the next upload of
 *  this file under its new name miss the reuse hint. The index derives from
 *  the loaded body, so the library table/grid and the version badge pick the
 *  new name up without any further write.
 *
 *  Used by the editor's Upload data panel (the bound data set) and by the
 *  Data tab's preview, where it is the name in the preview's own header
 *  (`heading`: the heading ink, and no extra height in that header's row).
 *  Escape stops at the box, so it cancels the rename without closing a
 *  dialog around it. A ref
 *  (`DatasetNameEditorHandle`) opens the box from elsewhere — the preview's
 *  More menu → Rename…. */
export type DatasetNameEditorHandle = { startEditing: () => void }

export const DatasetNameEditor = forwardRef<
	DatasetNameEditorHandle,
	{
		id: string
		name: string
		heading?: boolean
	}
>(function DatasetNameEditor({ id, name, heading = false }, ref) {
	const mutateDatasetBody = useSetAtom(mutateDatasetBodyAtom)
	const datasetIndex = useAtomValue(datasetIndexAtom)
	const [editing, setEditing] = useState(false)
	const [draft, setDraft] = useState(name)
	const [error, setError] = useState<string | null>(null)
	const noteId = useId()
	const collides =
		editing && nameCollides(draft, Object.values(datasetIndex), id)
	const ink = heading ? "vc-heading" : "vc-text"

	const startEditing = () => {
		setDraft(name)
		setError(null)
		setEditing(true)
	}
	useImperativeHandle(ref, () => ({ startEditing }))

	const cancel = () => {
		setDraft(name)
		setError(null)
		setEditing(false)
	}

	const commit = async () => {
		const trimmed = draft.trim()
		if (trimmed === "" || trimmed === name) {
			cancel()
			return
		}
		try {
			const found = await mutateDatasetBody(id, (d) =>
				withFreshContentHash({ ...d, name: trimmed })
			)
			if (!found) throw new Error("dataset not found")
			setError(null)
			setEditing(false)
		} catch {
			setError(
				"Couldn't load this data set to rename it. Check your connection and try again."
			)
		}
	}

	if (!editing) {
		return (
			<button
				type="button"
				onClick={startEditing}
				// No hover label: the button shows a word, the name.
				aria-label={`${name} — rename data set`}
				className={`group flex w-full min-w-0 items-center gap-1 py-0.5 text-left font-medium ${
					heading ? "-my-0.5" : "-mt-0.5"
				} ${ink}`}
			>
				<span className="min-w-0 truncate">{name}</span>
				<svg
					viewBox="0 0 16 16"
					width={11}
					height={11}
					aria-hidden
					className="flex-shrink-0 opacity-0 group-hover:opacity-100 vc-muted"
				>
					<path
						d="M11.7 1.6l2.7 2.7-9.2 9.2-3.4.7.7-3.4 9.2-9.2z"
						fill="currentColor"
					/>
				</svg>
			</button>
		)
	}

	return (
		<div className="flex min-w-0 flex-col gap-0.5">
			<input
				type="text"
				value={draft}
				onChange={(e) => setDraft(e.target.value)}
				onBlur={() => void commit()}
				onKeyDown={(e) => {
					if (e.key === "Enter") void commit()
					if (e.key === "Escape") {
						// The rename's Escape, not a dialog's.
						e.stopPropagation()
						cancel()
					}
				}}
				aria-label="New data set name"
				aria-invalid={error ? true : undefined}
				aria-describedby={collides || error ? noteId : undefined}
				// eslint-disable-next-line jsx-a11y/no-autofocus -- initial focus for the inline rename editor the user just opened
				autoFocus
				onFocus={(e) => e.target.select()}
				className={`vc-focus-ring min-w-0 rounded border border-blue-400 bg-white px-1 py-0 text-sm font-medium dark:bg-stone-900 ${ink}`}
			/>
			<div id={noteId} className="contents">
				{collides && (
					<p className="text-xs font-normal text-amber-800 dark:text-amber-300">
						A data set named &ldquo;{draft.trim()}&rdquo; already exists.
					</p>
				)}
				{error && (
					<p className="text-xs font-normal text-red-700 dark:text-red-300">
						{error}
					</p>
				)}
			</div>
		</div>
	)
})
