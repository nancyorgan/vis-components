import { useEffect, useState } from "react"
import { useAtomValue } from "jotai"
import { nameCollides } from "../lib/nameUniqueness"
import { isTemplate, isTrashed } from "../lib/visualTrash"
import type { Visual } from "../lib/types"
import {
	currentTemplateIdAtom,
	liveVisualsAtom,
	templatePendingAtom,
	visualsAtom,
} from "../store/atoms"
import { useSaveTemplate, type SaveTemplateArgs } from "../store/useSaveTemplate"
import { FolderPickerModal } from "../../library/components/FolderPickerModal"

import { UpdateTemplateModal } from "./UpdateTemplateModal"

/** How long the "Saved as template" note stays beside the button. */
const CONFIRMATION_MS = 3000

/** What the Save menu needs to draw its two template items. */
export type SaveTemplateActions = {
	/** Opens "Save as new template": the name + folder dialog. */
	openNew: () => void
	/** Opens the section-by-section update dialog for `template`; null when
	 *  there is no template to update (the item is then not shown). */
	openUpdate: (() => void) | null
	/** The live template the open visual is tied to, if any. */
	template: Visual | null
}

/** The editor's Save menu → its two template actions, and their dialogs.
 *  "Save as new template" asks for a name and a folder through the dialog
 *  New uses and always writes a separate template. "Save changes to this
 *  template" exists only while the open visual came from (or was last saved
 *  as) a template that still exists live and the draft has its data set; it
 *  opens the section-by-section update dialog. A short confirmation shows
 *  beside the trigger after either. `trigger` renders the controls (the
 *  menu items). */
export const SaveTemplateButton = ({
	visualId,
	trigger,
}: {
	visualId: string
	trigger: (actions: SaveTemplateActions) => React.ReactNode
}) => {
	const visuals = useAtomValue(visualsAtom)
	// Templates share the visual namespace; a trashed name is free to reuse.
	const liveVisuals = useAtomValue(liveVisualsAtom)
	const templateId = useAtomValue(currentTemplateIdAtom)
	const pending = useAtomValue(templatePendingAtom)
	const saveTemplate = useSaveTemplate()
	const [open, setOpen] = useState(false)
	const [updateOpen, setUpdateOpen] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [confirmation, setConfirmation] = useState<string | null>(null)

	useEffect(() => {
		if (confirmation === null) return
		const t = setTimeout(() => setConfirmation(null), CONFIRMATION_MS)
		return () => clearTimeout(t)
	}, [confirmation])

	const visual = visuals.find((v) => v.id === visualId)
	const template =
		templateId === null || pending
			? undefined
			: visuals.find(
					(v) => v.id === templateId && isTemplate(v) && !isTrashed(v)
				)

	const run = async (args: SaveTemplateArgs, done: string) => {
		if (busy) return
		setBusy(true)
		setError(null)
		try {
			await saveTemplate(args)
			setOpen(false)
			setConfirmation(done)
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e))
		} finally {
			setBusy(false)
		}
	}

	const openDialog = () => {
		setError(null)
		setOpen(true)
	}

	return (
		<>
			{trigger({
				openNew: openDialog,
				openUpdate: template ? () => setUpdateOpen(true) : null,
				template: template ?? null,
			})}
			{confirmation !== null && (
				<span role="status" className="self-center text-sm vc-muted">
					{confirmation}
				</span>
			)}
			<FolderPickerModal
				open={open}
				title="Save as new template"
				confirmLabel="Save template"
				initialTarget={visual?.folderId ?? null}
				nameField={{
					label: "Template name",
					// The visual's own name would collide with the visual itself.
					initial: `${visual?.name ?? "Untitled"} template`,
					collision: {
						test: (n) => nameCollides(n, liveVisuals),
						message: "A visualization or template with this name already exists.",
						blocks: true,
					},
				}}
				error={error}
				onCancel={() => setOpen(false)}
				onConfirm={(folderId, name) => {
					void run(
						{ kind: "new", name: name ?? "", folderId },
						"Saved as template"
					)
				}}
			/>
			{template && (
				<UpdateTemplateModal
					open={updateOpen}
					onClose={() => setUpdateOpen(false)}
					template={template}
					onUpdated={() => setConfirmation("Template updated")}
				/>
			)}
		</>
	)
}
