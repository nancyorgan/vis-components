import type { Visual } from "../../chartBuilder/lib/types"
import { isTemplate } from "../../chartBuilder/lib/visualTrash"

/** The editor's open draft: its saved visual's id (null = never saved), its
 *  bound data set, its list as it resolves (`currentVisualVersionIdsAtom`)
 *  and the version it draws (`currentDrawnVersionIdAtom`). The draft atoms
 *  are persisted and outlive a visit to the editor, so this may describe a
 *  visual the user left a while ago, or one deleted since. */
export type EditorDraftRef = {
	visualId: string | null
	datasetId: string | null
	versionIds: readonly string[]
	drawnVersionId: string | null
}

/** What the editor's draft counts for when the library asks who uses a data
 *  set or a version. See {@link editorDraftUse}. */
export type EditorDraftUse<V> =
	/** A draft no saved visual stands for: a user of its data set on its own. */
	| { kind: "unsaved"; datasetId: string }
	/** The draft of `visual`, which exists (live or in the Trash). */
	| { kind: "saved"; datasetId: string; visual: V }

/** THE one rule for "does the editor's draft count as a user", read by the
 *  Data tab's use counts and Move to trash (`datasetUseCounts`), Empty
 *  trash's offer (`datasetsFreedByPurge`) and version usage
 *  (`lib/versionUsage.ts`):
 *   - `unsaved`: a draft that is no saved visual (`visualId` null) with a
 *     data set bound uses that data set on its own and holds the versions on
 *     its list. An upload not saved as a visual yet is live work.
 *   - `saved`: the draft of a saved visual that exists, live or in the
 *     Trash, adds no user of its own: that visual already counts through the
 *     visuals list. Only its version list may be ahead of the saved row
 *     until the autosave lands, so the visual also holds what the draft's
 *     list names.
 *   - null: the draft counts for nothing. No data set is bound, or the draft
 *     names a visual that no longer exists or is among the ones being
 *     purged right now (pass the visuals that will remain). A purge also
 *     starts the editor's draft over (`usePurgeVisuals`).
 *  Pure. */
export const editorDraftUse = <V extends Pick<Visual, "id" | "template">>(
	draft: Pick<EditorDraftRef, "visualId" | "datasetId"> | null,
	visuals: readonly V[]
): EditorDraftUse<V> | null => {
	if (!draft?.datasetId) return null
	if (draft.visualId === null) return { kind: "unsaved", datasetId: draft.datasetId }
	const visual = visuals.find((v) => v.id === draft.visualId && !isTemplate(v))
	return visual ? { kind: "saved", datasetId: draft.datasetId, visual } : null
}

/** The data set the editor's draft uses on its own ({@link editorDraftUse}:
 *  an unsaved draft's bound data set), else null. */
export const editorDraftDatasetId = (
	draft: Pick<EditorDraftRef, "visualId" | "datasetId"> | null,
	visuals: readonly Pick<Visual, "id" | "template">[]
): string | null => {
	const use = editorDraftUse(draft, visuals)
	return use?.kind === "unsaved" ? use.datasetId : null
}
