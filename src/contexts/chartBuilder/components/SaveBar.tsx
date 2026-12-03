import { Fragment, useId, useState } from "react"
import { Link } from "@tanstack/react-router"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import type { PinMismatch } from "../lib/embedInstances"
import { nameCollides } from "../lib/nameUniqueness"
import type { Visual } from "../lib/types"
import { firstName } from "../../../lib/currentUser"
import {
	currentVisualIdAtom,
	currentVisualNameAtom,
	currentVisualPublishedAtom,
	foldersAtom,
	newVisualFolderIdAtom,
	liveVisualsAtom,
	republishOnSaveFor,
	republishOnSaveVisualsAtom,
	saveStatusAtom,
	visualsAtom,
} from "../store/atoms"
import {
	currentPublishedLinksAtom,
	type CurrentPublishedLink,
} from "../store/publishEmbed"
import { exportModalAtom, republishStateAtom } from "../store/republishVisual"
import { getStorageAdapter } from "../lib/storage/registry"
import { folderAncestors } from "../../library/lib/folderSubtree"
import { useMediaQuery, useNarrowLayout } from "../../../lib/useMediaQuery"
import { pageTitle, useDocumentTitle } from "../../../lib/documentTitle"

import { DisclosureChevron } from "../../../components/ui/Chevron"
import { EditorActions } from "./EditorActions"
import { UpdateTemplateButton } from "./UpdateTemplateButton"
import { VersionBadge } from "./VersionBadge"
import { IconButton } from "../../../components/ui/IconButton"

/** "9:25 AM" for a save today, "Oct 14" for an earlier one this year,
 *  "Oct 14, 2025" before that. */
const formatSavedWhen = (ts: number, now = Date.now()) => {
	const d = new Date(ts)
	const today = new Date(now)
	if (d.toDateString() === today.toDateString()) {
		return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
	}
	return d.toLocaleDateString(undefined, {
		month: "short",
		day: "numeric",
		...(d.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
	})
}

/** The status beside the name: "Saving…" mid-save, else the stored visual's
 *  last save — "Saved by Nancy at 9:25 AM" when the server named the saver,
 *  "Saved · 9:25 AM" when it didn't (local mode, older visuals). Read off
 *  the stored visual, so it's right from the moment a visual opens, not
 *  only after this session saves it. Exported for tests. */
export const saveIndicatorText = (
	saving: boolean,
	saved: Pick<Visual, "updatedAt" | "updatedBy"> | undefined,
	now = Date.now()
): string | null => {
	if (saving) return "Saving…"
	if (!saved) return null
	const when = formatSavedWhen(saved.updatedAt, now)
	if (!saved.updatedBy) return `Saved · ${when}`
	const today = new Date(saved.updatedAt).toDateString() === new Date(now).toDateString()
	return `Saved by ${firstName(saved.updatedBy.name)} ${today ? "at" : "on"} ${when}`
}

/** How the header names a pinned version in its pinned-copy note: its place
 *  in the visual's own list ("v2"), else what became of it. */
const pinnedVersionShort = (mismatch: PinMismatch): string =>
	mismatch.pinDeleted
		? "a deleted version"
		: mismatch.pinnedPosition === null
			? "an unlisted version"
			: `v${mismatch.pinnedPosition}`

/** The header's quiet pinned-copy note, or null: "Published copy is pinned
 *  to v1" while a published link is pinned to a version other than the one
 *  the visual draws and this user hasn't answered "Keep … published" for
 *  that pair (several such links: "Published copies are pinned to v1,
 *  v2"). Exported for tests. */
export const pinnedCopyNoteText = (links: readonly CurrentPublishedLink[]): string | null => {
	const open = links.filter((l) => l.mismatch !== null && !l.kept)
	if (open.length === 0) return null
	const labels: string[] = []
	for (const { mismatch } of open) {
		if (mismatch === null) continue
		const label = pinnedVersionShort(mismatch)
		if (!labels.includes(label)) labels.push(label)
	}
	return open.length === 1
		? `Published copy is pinned to ${labels.join(", ")}`
		: `Published copies are pinned to ${labels.join(", ")}`
}

/** What the Publish menu's one-click Republish last did (the button itself
 *  lives in EditorActions): "Publishing…" while a pass runs, then
 *  "Republished · 9:25 AM" after one that pushed at least one pin, or the
 *  first error of a failed pass — and a "Republishes on save" chip when
 *  this user has set the visual to republish on every save here (the
 *  library's Template chip, restyled as a status). After them, the
 *  pinned-copy note (`pinnedCopyNoteText`), which opens the Publish tab on
 *  that link. Shown only when the visual is published AND this session
 *  runs in server mode. */
const RepublishStatus = ({ visualId }: { visualId: string }) => {
	const { busy, error, lastAt } = useAtomValue(republishStateAtom)
	const republishOnSave = republishOnSaveFor(
		useAtomValue(republishOnSaveVisualsAtom),
		visualId
	)
	const links = useAtomValue(currentPublishedLinksAtom)
	const setExportModal = useSetAtom(exportModalAtom)
	const pinnedNote = pinnedCopyNoteText(links)
	const firstPinned = links.find((l) => l.mismatch !== null && !l.kept)?.link.id ?? null
	const text = busy
		? "Publishing…"
		: error !== null
			? error
			: lastAt !== null
				? `Republished · ${formatSavedWhen(lastAt)}`
				: null
	return (
		<div className="flex min-w-0 items-center gap-2">
			{republishOnSave && (
				<span
					className="inline-flex flex-shrink-0 items-center rounded bg-brand-100 px-1.5 py-0.5 text-xs font-semibold tracking-wide text-brand-800 uppercase dark:bg-brand-900/40 dark:text-brand-200"
				>
					Republishes on save
				</span>
			)}
			<span
				role="status"
				className={
					text === null
						? "sr-only"
						: !busy && error !== null
							? "truncate text-xs text-red-700 dark:text-red-300"
							: "truncate text-xs vc-muted"
				}
			>
				{text}
			</span>
			{pinnedNote !== null && (
				<button
					type="button"
					onClick={() => setExportModal({ tab: "publish", linkId: firstPinned })}
					className="truncate text-xs vc-muted underline hover:text-stone-900 dark:hover:text-white"
				>
					{pinnedNote}
				</button>
			)}
		</div>
	)
}

/** The visual's folder path, each crumb a link back to that folder's
 *  library view. A saved visual's crumbs come off the stored record; a
 *  never-saved one shows the destination the header's "New…" menu picked
 *  (`newVisualFolderIdAtom`), so the choice is visible before the first
 *  save files it. Renders nothing at the root. */
const FolderBreadcrumbs = ({ visualId }: { visualId: string | null }) => {
	// Id lookup, so the full list (a trashed visual still has a folder).
	const visuals = useAtomValue(visualsAtom)
	const folders = useAtomValue(foldersAtom)
	const pendingFolderId = useAtomValue(newVisualFolderIdAtom)
	const saved = visuals.find((v) => v.id === visualId)
	const folderId = saved ? (saved.folderId ?? null) : pendingFolderId
	const path = folderAncestors(folders, folderId)
	if (path.length === 0) return null
	return (
		<nav aria-label="Folder" className="flex min-w-0 shrink items-center">
			{path.map((folder) => (
				<Fragment key={folder.id}>
					<Link
						to="/"
						search={{ folder: folder.id }}
						className="max-w-40 min-w-0 truncate rounded px-1 text-sm vc-muted hover:text-brand-700 hover:underline dark:hover:text-brand-300"
					>
						{folder.name}
					</Link>
					<span aria-hidden className="flex-shrink-0 px-0.5 text-sm vc-muted">
						›
					</span>
				</Fragment>
			))}
		</nav>
	)
}

export const SaveBar = () => {
	const [name, setName] = useAtom(currentVisualNameAtom)
	const [visualId] = useAtom(currentVisualIdAtom)
	// Live visuals only: a name sitting in the Trash is free to reuse (a
	// restore renames the trashed one if it still collides).
	const visuals = useAtomValue(liveVisualsAtom)
	// Id lookup, so the full list — the editor's own visual.
	const savedVisual = useAtomValue(visualsAtom).find((v) => v.id === visualId)
	const saveStatus = useAtomValue(saveStatusAtom)
	const published = useAtomValue(currentVisualPublishedAtom)
	// NARROW: the bar collapses up into a slim strip (name in small type +
	// chevron) so the chart can take the height back. Starts expanded;
	// transient. Below `sm` (portrait phones) the expanded bar is two rows —
	// the name, then version chip + action group; from `sm` up (landscape
	// phones, tablets in portrait) everything fits one row.
	const narrow = useNarrowLayout()
	const oneRow = useMediaQuery("(min-width: 640px)")
	const [barOpen, setBarOpen] = useState(true)

	// Live collision check against every other saved visual (the red border
	// here; the Save button and ⌘S in EditorActions run the same check).
	const nameTaken = nameCollides(name, visuals, visualId ?? undefined)

	const indicator = saveIndicatorText(saveStatus === "saving", savedVisual)
	const nameErrorId = useId()
	const displayName = name.trim() || "Untitled visualization"
	useDocumentTitle(pageTitle(displayName))
	// The editor's page heading for assistive tech; the visible title is the
	// editable box below. sr-only = absolutely positioned, so it takes no
	// space in the bar's flex rows.
	const pageHeading = <h1 className="sr-only">{displayName}</h1>

	const nameField = (
		<div className="flex min-w-32 flex-1 flex-col">
			<div className="flex min-w-0 items-center">
				<FolderBreadcrumbs visualId={visualId} />
				<input
					type="text"
					value={name}
					onChange={(e) => setName(e.target.value)}
					placeholder="Untitled visualization"
					aria-label="Visualization title"
					data-tip="visual-title"
					aria-invalid={nameTaken ? true : undefined}
					aria-describedby={nameTaken ? nameErrorId : undefined}
					className={`vc-focus-ring min-w-24 flex-1 rounded-control border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-stone-900 transition-colors hover:border-stone-200 focus:border-stone-600 dark:text-white dark:hover:border-stone-700 dark:focus:border-stone-500 ${
						nameTaken ? "border-red-400 dark:border-red-500" : ""
					}`}
				/>
			</div>
			{nameTaken && (
				<span
					id={nameErrorId}
					className="px-2 text-xs text-red-700 dark:text-red-300"
				>
					A visualization named &ldquo;{name.trim()}&rdquo; already exists.
				</span>
			)}
		</div>
	)

	// Server mode only: `remoteLoad` is true exactly when the boot probe found
	// the self-host server and installed the HTTP adapter.
	const republishStatus =
		published && visualId !== null && getStorageAdapter().capabilities.remoteLoad ? (
			<RepublishStatus visualId={visualId} />
		) : null

	const collapseButton = (
		<IconButton
			onClick={() => setBarOpen(false)}
			aria-expanded
			aria-label="Collapse title and actions"
			className="flex h-8 w-8 flex-shrink-0 items-center justify-center"
		>
			<DisclosureChevron open />
		</IconButton>
	)

	if (narrow) {
		return (
			<div className="border-b border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
				{pageHeading}
				{barOpen && oneRow ? (
					<div className="flex flex-wrap items-center gap-3 px-4 py-2">
						{nameField}
						<UpdateTemplateButton />
						<VersionBadge compact />
						{republishStatus}
						<EditorActions />
						{collapseButton}
					</div>
				) : barOpen ? (
					<div className="flex flex-col gap-1.5 px-4 py-2">
						<div className="flex items-center gap-2">
							{nameField}
							{collapseButton}
						</div>
						{/* `flex-wrap` is a safety net: an overflowing row would widen
						 *  the mobile layout viewport and let the page pan into blank
						 *  space. */}
						<div className="flex flex-wrap items-center justify-between gap-2">
							<UpdateTemplateButton />
							<VersionBadge compact />
							{republishStatus}
							<EditorActions compact />
						</div>
					</div>
				) : (
					<button
						type="button"
						onClick={() => setBarOpen(true)}
						aria-expanded={false}
						aria-label="Show title and actions"
						className="flex w-full items-center justify-between gap-2 px-4 py-1 text-left"
					>
						<span className="truncate text-xs vc-muted">
							{name.trim() || "Untitled visualization"}
						</span>
						<DisclosureChevron open={false} />
					</button>
				)}
			</div>
		)
	}

	return (
		// `flex-wrap` is a safety net: an overflowing row would widen the
		// mobile layout viewport and let the whole page pan into blank space.
		<div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-stone-200 bg-white px-4 py-2 dark:border-stone-800 dark:bg-stone-900">
			{pageHeading}
			{nameField}
			<UpdateTemplateButton />
			<VersionBadge />
			{/* Always mounted so screen readers hear "Saving…" / "Saved" as
			 *  it changes; screen-reader-only below `sm` (where it used to be
			 *  display:none) and while empty, so it takes no room there. */}
			<span
				role="status"
				className={
					indicator ? "sr-only text-sm sm:not-sr-only vc-muted" : "sr-only"
				}
			>
				{indicator}
			</span>
			{republishStatus}
			<div className="ml-auto">
				<EditorActions />
			</div>
		</div>
	)
}
