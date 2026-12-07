import { useRouterState } from "@tanstack/react-router"
import { useAtomValue } from "jotai"

import {
	UNTITLED_VISUAL_NAME,
	nameCollides,
} from "../../chartBuilder/lib/nameUniqueness"
import {
	currentVisualIdAtom,
	foldersAtom,
	liveVisualsAtom,
	visualsAtom,
} from "../../chartBuilder/store/atoms"
import { UNFILED_FOLDER_ID } from "../lib/folderSubtree"
import { FolderPickerModal } from "./FolderPickerModal"

/** The folder the header offers a new visualization first: the open
 *  visual's folder in the editor, the folder being browsed on the library
 *  page (its `?folder=` param; the "unfiled" pseudo-folder means the root).
 *  Anything that isn't one of the visuals' folders is the root — so on the
 *  Data tab, where `folder` names a DATA folder, the answer is "no folder".
 *  Id lookup on the full list — the editor's own visual. */
export const useNewVisualDefaultFolderId = (): string | null => {
	const pathname = useRouterState({ select: (s) => s.location.pathname })
	const libraryFolder = useRouterState({
		select: (s) =>
			(s.location.search as Record<string, unknown> | undefined)?.folder,
	})
	const folders = useAtomValue(foldersAtom)
	const currentVisualId = useAtomValue(currentVisualIdAtom)
	const visuals = useAtomValue(visualsAtom)
	const candidate = pathname.startsWith("/editor")
		? visuals.find((v) => v.id === currentVisualId)?.folderId
		: pathname === "/" && typeof libraryFolder === "string"
			? libraryFolder
			: null
	return candidate &&
		candidate !== UNFILED_FOLDER_ID &&
		folders.some((f) => f.id === candidate)
		? candidate
		: null
}

/** THE name-and-folder step of starting a new visualization: what to call
 *  it and where it should go (the Move/Duplicate folder picker plus a name
 *  box). Shared by the header's "New visualization" menu and the Data tab's
 *  data set window ("Combine with a template"), so the two ask the same
 *  question the same way. With a `templateId` the title names the template.
 *
 *  New visuals must not take a live name (the Save button refuses one). The
 *  box starts with the name the visual would get anyway — "Untitled" — and
 *  that default is let through even beside an existing "Untitled", exactly
 *  as the editor's reset + autosave would have filed it. */
export const NewVisualDetailsModal = ({
	open,
	templateId,
	defaultFolderId,
	onCancel,
	onConfirm,
}: {
	open: boolean
	/** The template the visual starts from, if any. */
	templateId?: string | null
	/** The folder selected when the step opens (null = the root). */
	defaultFolderId: string | null
	onCancel: () => void
	/** `name` is null when the box was left empty. */
	onConfirm: (folderId: string | null, name: string | null) => void
}) => {
	// Live visuals only, like the Save button: a name in the Trash is free.
	const liveVisuals = useAtomValue(liveVisualsAtom)
	return (
		<FolderPickerModal
			open={open}
			title={
				templateId
					? `New from template: ${
							liveVisuals.find((v) => v.id === templateId)?.name ?? "template"
						}`
					: "New visualization"
			}
			confirmLabel="Start"
			initialTarget={defaultFolderId}
			nameField={{
				label: "Name",
				// A template draft starts "Untitled" too: templates share the
				// namespace, so defaulting to the template's own name would
				// block Start every time. The template is named in the title.
				initial: UNTITLED_VISUAL_NAME,
				collision: {
					test: (n) =>
						n !== UNTITLED_VISUAL_NAME && nameCollides(n, liveVisuals),
					message: "A visualization with this name already exists.",
					blocks: true,
				},
			}}
			onCancel={onCancel}
			onConfirm={(folderId, name) => onConfirm(folderId, name || null)}
		/>
	)
}
