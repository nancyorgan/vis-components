import { useRef, useState } from "react"
import { atom, useSetAtom } from "jotai"
import { uploadNoticeAtom } from "../store/atoms"
import { useHandleCsvUpload } from "../store/useCreateNewDataset"

/** Why the last CSV dropped on the editor wasn't taken (not a CSV, too big,
 *  unparseable); null = nothing to say. The data tray's header shows it, as
 *  it always showed a failed drop. Cleared by the next drop. Session-only. */
export const csvDropErrorAtom = atom<string | null>(null)

/** Whether a drag carries files from outside the page. Field reorders,
 *  folder and palette drags carry text payloads only, so they never count. */
export const isFileDrag = (e: Pick<React.DragEvent, "dataTransfer">): boolean =>
	[...(e.dataTransfer?.types ?? [])].includes("Files")

/** A drag this handler should leave alone: one that reached the editor
 *  through a portal (a dialog's DOM lives under <body>, but React bubbles its
 *  events up the component tree), or any drag while a modal dialog is open. */
const outsideEditor = (e: React.DragEvent<HTMLElement>): boolean =>
	!(e.target instanceof Node && e.currentTarget.contains(e.target)) ||
	document.querySelector('[role="dialog"][aria-modal="true"]') !== null

/** Dropping a CSV file anywhere on the editor — chart, sidebar, data tray —
 *  uploads it exactly as the upload button does (`useHandleCsvUpload`: the
 *  Add-data prompt with a visual open, a new data set otherwise), with the
 *  size note in the root-level notice modal and a refusal in the tray
 *  header (`csvDropErrorAtom`). Spread `handlers` on the editor's root and
 *  show the "Drop the CSV to upload" overlay while `dragOver`.
 *
 *  Only drags carrying files count, so the editor's own drags (field
 *  reorder, folders, palettes) pass through untouched; a drop a nested
 *  handler already took (`defaultPrevented` — an image drop target, should
 *  one be added) is left to it. */
export const useCsvFileDrop = () => {
	const handleCsvUpload = useHandleCsvUpload()
	const setError = useSetAtom(csvDropErrorAtom)
	const setUploadNotice = useSetAtom(uploadNoticeAtom)
	const [dragOver, setDragOver] = useState(false)
	// Counts nested enters / leaves (child elements) so the overlay doesn't
	// flicker; it hides when the count returns to zero.
	const depthRef = useRef(0)

	const reset = () => {
		depthRef.current = 0
		setDragOver(false)
	}

	const handlers = {
		onDragEnter: (e: React.DragEvent<HTMLElement>) => {
			if (!isFileDrag(e) || outsideEditor(e)) return
			e.preventDefault()
			depthRef.current += 1
			setDragOver(true)
		},
		onDragOver: (e: React.DragEvent<HTMLElement>) => {
			if (!isFileDrag(e) || e.defaultPrevented || outsideEditor(e)) return
			e.preventDefault()
			e.dataTransfer.dropEffect = "copy"
		},
		onDragLeave: (e: React.DragEvent<HTMLElement>) => {
			if (!isFileDrag(e) || outsideEditor(e)) return
			depthRef.current = Math.max(0, depthRef.current - 1)
			if (depthRef.current === 0) setDragOver(false)
		},
		onDrop: async (e: React.DragEvent<HTMLElement>) => {
			if (!isFileDrag(e)) return
			reset()
			if (e.defaultPrevented || outsideEditor(e)) return
			e.preventDefault()
			setError(null)
			setUploadNotice(null)
			const file = e.dataTransfer.files?.[0]
			if (!file) return
			if (!file.name.toLowerCase().endsWith(".csv")) {
				setError("Only CSV files can be dropped.")
				return
			}
			const result = await handleCsvUpload(file)
			if (!result.ok) setError(result.error)
			else if (result.warning) setUploadNotice(result.warning)
		},
	}

	return { dragOver, handlers }
}
