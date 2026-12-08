import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { SectionChevron } from "../../../components/ui/Chevron"
import { IconButton } from "../../../components/ui/IconButton"
import { StockEyeButton } from "./StockEyeButton"
import type { DatasetMeta, Folder } from "../../chartBuilder/lib/types"
import {
	dataFoldersAtom,
	datasetIndexAtom,
	libraryCollapsedFoldersAtom,
	libraryStockDataHiddenAtom,
} from "../../chartBuilder/store/atoms"
import {
	DATASETS_DRAG_TYPE,
	decodeDatasetsDrag,
	encodeDatasetsDrag,
} from "../lib/dataDnd"
import {
	datasetRowAncestors,
	folderByDataset,
	lineageTrees,
	moveDatasetsToFolder,
	removeDataFolder,
	sourceIds,
	type LineageNode,
} from "../lib/dataLineage"
import { UNFILED_FOLDER_ID } from "../lib/folderSubtree"
import { isStockDataFolder, stockIdsIn } from "../lib/stockDataFolder"
import { versionLabel, versionMadeFromLabel } from "../../chartBuilder/lib/versionLabel"
import { versionIndentLevels, versionTreeRows } from "../../chartBuilder/lib/versionTree"
import {
	useDataFoldersView,
	useListedDatasets,
} from "../hooks/useDataFoldersView"
import { useVersionUsageByDataset } from "../hooks/useVersionUsage"
import { isVersionUnused } from "../lib/versionUsage"
import {
	UNFILED_BLOCK,
	UNFILED_NAME,
	UnfiledCaption,
	isUnfiledBlockClick,
} from "./UnfiledBlock"

const newFolderId = () =>
	`fl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Row metrics shared with the visuals' tree (`FolderTree`): 24px rows,
 *  nothing in a row taller than the 20px text line. */
const TREE_ROW =
	"group/row flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-sm select-none"
const ROW_CHEVRON_BOX = "h-5 w-4 flex-shrink-0"
const ROW_IDLE = "hover:bg-stone-100 dark:hover:bg-stone-800 vc-text"
const DROP_HOVER = "vc-nav-active ring-1 ring-brand-400 dark:ring-brand-500"
const INDENT = 16
/** A folder's name and chevron: brand purple for the user's folders, the
 *  heading ink for the app's stock shelf — as in the visuals' tree. */
const FOLDER_INK = "text-vc-brand-text dark:text-vc-electric-indigo-300"
const RENAME_INPUT =
	"vc-focus-ring min-w-0 flex-1 rounded border border-blue-400 bg-white px-1 py-0 text-sm dark:bg-stone-900"

const byFolderName = (a: Folder, b: Folder) =>
	a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })

const Glyph = ({ d }: { d: string }) => (
	<svg viewBox="0 0 12 12" width={10} height={10} aria-hidden="true">
		<path
			d={d}
			stroke="currentColor"
			strokeWidth={1.5}
			strokeLinecap="round"
			strokeLinejoin="round"
			fill="none"
		/>
	</svg>
)
const PLUS = "M6 2v8M2 6h8"
const CROSS = "M3 3l6 6M9 3l-6 6"

/** The Data tab's rail: the folders the user has named, each listing its
 *  data sets, and the unfiled data sets flat beneath. Within a folder the
 *  data sets read as LINEAGE — a data set made from another (an edit, a
 *  reshape, a derived variable) sits under the one it was made from.
 *
 *  Clicking a folder filters the list beside it; clicking a data set opens
 *  its preview. The unfiled data sets sit in one block, captioned "Not in
 *  a folder", that is a click target of its own, as in the visuals' tree
 *  (`UnfiledBlock`): a click anywhere in it but on
 *  a data set's name, a version's label or a chevron filters the list to
 *  the data sets in no folder (`UNFILED_FOLDER_ID`) — so there only a
 *  name opens a data set, and only a label a version, not the whole row. A
 *  data set dragged from here or from the list onto a folder is filed
 *  there; dropped on "All data sets" or the unfiled block it leaves its
 *  folder. Folders are separate
 *  from the visuals' folders (`dataFoldersAtom`). The stock shelf
 *  (`lib/stockDataFolder.ts`) comes last among the folders and is the
 *  app's: it lists and filters like a folder but takes no rename, delete,
 *  subfolder or drop.
 *
 *  `revealOpen`: the open data set was not picked here or in the list (the
 *  page arrived on it: Back, a reload, a link, the window's "Made from"),
 *  so its row may be folded away or scrolled out of sight. The rail then
 *  opens what hides the row — the folders above it, the data sets it sits
 *  under, its own version list when a version is the one marked — and
 *  scrolls just far enough to show it. */
export const DataFolderTree = ({
	selectedFolderId,
	onSelect,
	onOpenDataset,
	openDatasetId,
	openVersionId = null,
	revealOpen = false,
}: {
	selectedFolderId: string | null
	onSelect: (id: string | null) => void
	/** Open a data set's preview — at one version when a version row was
	 *  clicked, at its latest otherwise. */
	onOpenDataset: (id: string, versionId?: string) => void
	openDatasetId: string | null
	/** The version the open preview was asked for, to mark its row. */
	openVersionId?: string | null
	/** Bring the open data set's row into view (see above). */
	revealOpen?: boolean
}) => {
	// Written: the stored folders. Shown: those plus the stock shelf.
	const setFolders = useSetAtom(dataFoldersAtom)
	const folders = useDataFoldersView()
	const datasets = useListedDatasets()
	// Which versions anything holds, to mark the ones nothing does (null —
	// mark none — until the visuals list is authoritative).
	const usage = useVersionUsageByDataset(datasets)
	// A version copied from another data set reads `from “<its name>”`, as
	// in the editor's version badge — any data set the index knows, the
	// trashed ones included.
	const index = useAtomValue(datasetIndexAtom)
	const datasetName = (id: string) => index[id]?.name
	const treeId = useId()
	const [collapsed, setCollapsed] = useAtom(libraryCollapsedFoldersAtom)
	const [stockHidden, setStockHidden] = useAtom(libraryStockDataHiddenAtom)
	const [renamingId, setRenamingId] = useState<string | null>(null)
	const [dropTarget, setDropTarget] = useState<string | null>(null)

	const sources = useMemo(() => sourceIds(datasets), [datasets])
	const stockIds = useMemo(() => stockIdsIn(folders), [folders])
	const byDataset = useMemo(() => folderByDataset(folders), [folders])
	const membersOf = (folderId: string | null): DatasetMeta[] =>
		Object.values(datasets).filter(
			(d) => (byDataset.get(d.id)?.id ?? null) === folderId
		)

	// The reveal. It waits for the row to exist (in server mode the index
	// and the folders arrive after the first paint), then runs once for the
	// place the row is in: `revealedAt` holds that place, so a re-render
	// doesn't scroll again, and a row that then moves (the folders landing
	// after the data sets) is shown where it now is. Opening is the least
	// that shows the row, and is kept like any expand the user makes.
	const listRef = useRef<HTMLDivElement>(null)
	const revealedAt = useRef<string | null>(null)
	useEffect(() => {
		if (!revealOpen || openDatasetId === null) {
			revealedAt.current = null
			return
		}
		const meta = datasets[openDatasetId]
		const above = datasetRowAncestors(openDatasetId, datasets, folders, sources)
		if (meta === undefined || above === null) return
		// A version has a row of its own only in a history of several.
		const versionRow =
			openVersionId !== null &&
			meta.versions.length > 1 &&
			meta.versions.some((v) => v.id === openVersionId)
		const closed = [...above, ...(versionRow ? [openDatasetId] : [])]
		// In memory only: what the row sits under, then the row.
		const place = [...above, openDatasetId, versionRow ? openVersionId : ""].join("\n")
		if (revealedAt.current === place) return
		if (closed.some((id) => collapsed.has(id))) {
			setCollapsed((prev) => {
				const next = new Set(prev)
				for (const id of closed) next.delete(id)
				return next
			})
			return
		}
		const row = [
			...(listRef.current?.querySelectorAll<HTMLElement>(
				versionRow ? "[data-version-row]" : "[data-dataset-row]"
			) ?? []),
		].find(
			(el) =>
				(versionRow ? el.dataset.versionRow : el.dataset.datasetRow) ===
				(versionRow ? openVersionId : openDatasetId)
		)
		if (!row) return
		revealedAt.current = place
		// The least scroll that shows it — none when it already shows — and
		// a jump, not a glide. happy-dom has no scrollIntoView.
		row.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "instant" })
	}, [
		revealOpen,
		openDatasetId,
		openVersionId,
		datasets,
		folders,
		sources,
		collapsed,
		setCollapsed,
	])

	const toggle = (id: string) =>
		setCollapsed((prev) => {
			const next = new Set(prev)
			if (next.has(id)) next.delete(id)
			else next.add(id)
			return next
		})

	const createFolder = (parentId: string | null) => {
		const id = newFolderId()
		void setFolders((prev) => [
			...prev,
			{
				id,
				name: "New folder",
				parentId,
				createdAt: Date.now(),
				kind: "data",
				datasetIds: [],
			},
		])
		if (parentId !== null && collapsed.has(parentId)) toggle(parentId)
		setRenamingId(id)
	}
	const renameFolder = (id: string, raw: string) => {
		const name = raw.trim()
		setRenamingId(null)
		if (name === "") return
		void setFolders((prev) =>
			prev.map((f) => (f.id === id && f.name !== name ? { ...f, name } : f))
		)
	}
	const deleteFolder = (folder: Folder) => {
		void setFolders((prev) => removeDataFolder(prev, folder.id))
		if (selectedFolderId === folder.id) onSelect(folder.parentId)
	}

	/** Drop handlers for a row that files data sets in `folderId` (null =
	 *  out of every folder). `key` names the row for the hover highlight. */
	const dropInto = (key: string, folderId: string | null) => ({
		onDragOver: (e: React.DragEvent) => {
			if (!e.dataTransfer.types.includes(DATASETS_DRAG_TYPE)) return
			e.preventDefault()
			e.dataTransfer.dropEffect = "move"
			if (dropTarget !== key) setDropTarget(key)
		},
		onDragLeave: () => setDropTarget((prev) => (prev === key ? null : prev)),
		onDrop: (e: React.DragEvent) => {
			const ids = decodeDatasetsDrag(e.dataTransfer.getData(DATASETS_DRAG_TYPE))
			setDropTarget(null)
			if (!ids) return
			e.preventDefault()
			e.stopPropagation()
			// Stock data sets stay on their shelf.
			const movable = ids.filter((id) => !stockIds.has(id))
			if (movable.length === 0) return
			void setFolders((prev) => moveDatasetsToFolder(prev, movable, folderId))
		},
	})

	/** A data set row, then its version rows. `unfiled`: it sits in the
	 *  unfiled block, which is one click target (see the block below) — there
	 *  only the name opens the data set (a version's label, that version), a
	 *  click on the rest of a row falls through to the block, and a row takes
	 *  no hover highlight of its own (the block's is the one). Elsewhere the
	 *  whole row opens it. */
	const renderDataset = (
		node: LineageNode,
		depth: number,
		derived: boolean,
		unfiled = false
	) => {
		const { meta, children } = node
		const open = !collapsed.has(meta.id)
		// A data set with a history lists it: every version — new data at the
		// top level, oldest first, a change under the version it was made
		// from (`versionTreeRows`) — then the data sets made from it.
		const versions = meta.versions.length > 1 ? versionTreeRows(meta.versions) : []
		const expandable = versions.length > 0 || children.length > 0
		const active = openDatasetId === meta.id && openVersionId === null
		return (
			<div key={meta.id}>
				{/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- pointer convenience; the name button is the keyboard path */}
				<div
					className={`${TREE_ROW} ${
						active ? "vc-nav-active" : unfiled ? "vc-text" : ROW_IDLE
					}`}
					style={{ paddingLeft: 4 + depth * INDENT }}
					data-dataset-row={meta.id}
					draggable
					onDragStart={(e) => {
						e.dataTransfer.setData(
							DATASETS_DRAG_TYPE,
							encodeDatasetsDrag([meta.id])
						)
						e.dataTransfer.effectAllowed = "move"
					}}
					// In the unfiled block the click goes on to the block's handler.
					onClick={() => {
						if (!unfiled) onOpenDataset(meta.id)
					}}
				>
					{expandable ? (
						<button
							type="button"
							className={`${ROW_CHEVRON_BOX} flex items-center justify-center ${FOLDER_INK}`}
							aria-label={`${open ? "Collapse" : "Expand"} the versions of ${meta.name}`}
							aria-expanded={open}
							onClick={(e) => {
								e.stopPropagation()
								toggle(meta.id)
							}}
						>
							<SectionChevron open={open} />
						</button>
					) : (
						<span className={`${ROW_CHEVRON_BOX} text-center vc-faint`} aria-hidden="true">
							{derived ? "↳" : ""}
						</span>
					)}
					<button
						type="button"
						// A row that opens (versions, or data sets made from it) reads
						// as a header: bold brand purple, like a folder. In the
						// unfiled block the name is sized to its text and is the only
						// part that opens the data set, so it underlines on hover.
						className={`${
							unfiled ? UNFILED_NAME : "min-w-0 flex-1 truncate text-left"
						} ${expandable ? `font-bold ${FOLDER_INK}` : ""}`}
						// The indent (and "↳") says it on screen.
						aria-label={derived ? `${meta.name} — made from the data set above` : undefined}
						onClick={unfiled ? () => onOpenDataset(meta.id) : undefined}
					>
						{meta.name}
					</button>
				</div>
				{open &&
					versions.map(({ version: v, number, depth: versionDepth, parent }) => {
						const label = versionLabel(v, { number, datasetName })
						// The indent in words, for a screen reader: a nested row's
						// button is DESCRIBED by the version it was made from (its
						// name stays the label). These rows are plain buttons, not
						// tree items, so there is no `aria-level` to set.
						const madeFromId = parent ? `${treeId}-${meta.id}-v${number}` : undefined
						const active = openDatasetId === meta.id && openVersionId === v.id
						// A version no visualization holds reads fainter, and says
						// so: what the preview's cleanup can delete.
						const unused =
							usage !== null && isVersionUnused(usage.get(meta.id)?.get(v.id))
						return (
							<Fragment key={v.id}>
								{/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- pointer convenience; the label button is the keyboard path */}
								<div
									// In the unfiled block, as a data set row there: no hover
									// highlight of its own, and only the label opens it.
									className={`${TREE_ROW} ${
										active ? "vc-nav-active" : unfiled ? "vc-text" : ROW_IDLE
									}`}
									// A step in per version made from another, to a cap.
									style={{
										paddingLeft:
											4 + (depth + 1 + versionIndentLevels(versionDepth)) * INDENT,
									}}
									data-version-row={v.id}
									data-depth={versionDepth}
									// In the unfiled block the click goes on to the block's handler.
									onClick={() => {
										if (!unfiled) onOpenDataset(meta.id, v.id)
									}}
								>
									<span className={ROW_CHEVRON_BOX} />
									<button
										type="button"
										className={`${
											unfiled ? UNFILED_NAME : "min-w-0 flex-1 truncate text-left"
										} ${unused ? "vc-faint" : "vc-muted"}`}
										data-unused={unused || undefined}
										aria-describedby={madeFromId}
										onClick={unfiled ? () => onOpenDataset(meta.id, v.id) : undefined}
									>
										{label}
										{unused ? " · unused" : ""}
									</button>
								</div>
								{parent && (
									// Hidden: read only as the button's description.
									<span id={madeFromId} hidden>
										{versionMadeFromLabel(parent, datasetName)}
									</span>
								)}
							</Fragment>
						)
					})}
				{open &&
					children.map((child) => renderDataset(child, depth + 1, true, unfiled))}
			</div>
		)
	}

	const renderFolder = (folder: Folder, depth: number) => {
		const open = !collapsed.has(folder.id)
		const subfolders = folders.filter((f) => f.parentId === folder.id).sort(byFolderName)
		const trees = lineageTrees(membersOf(folder.id), sources)
		const selected = selectedFolderId === folder.id
		const stock = isStockDataFolder(folder)
		return (
			<div key={folder.id}>
				{/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- pointer convenience; the name button is the keyboard path */}
				<div
					className={`${TREE_ROW} ${
						dropTarget === folder.id ? DROP_HOVER : selected ? "vc-nav-active" : ROW_IDLE
					}`}
					style={{ paddingLeft: 4 + depth * INDENT }}
					data-folder-row={folder.id}
					{...(stock ? {} : dropInto(folder.id, folder.id))}
					onClick={() => onSelect(folder.id)}
				>
					<button
						type="button"
						className={`${ROW_CHEVRON_BOX} flex items-center justify-center ${
							stock ? "vc-heading" : FOLDER_INK
						}`}
						aria-label={`${open ? "Collapse" : "Expand"} ${folder.name}`}
						aria-expanded={open}
						onClick={(e) => {
							e.stopPropagation()
							toggle(folder.id)
						}}
					>
						<SectionChevron open={open} />
					</button>
					{renamingId === folder.id ? (
						<input
							// eslint-disable-next-line jsx-a11y/no-autofocus -- the user just asked to name this folder
							autoFocus
							defaultValue={folder.name}
							aria-label="Folder name"
							className={RENAME_INPUT}
							onClick={(e) => e.stopPropagation()}
							onFocus={(e) => e.target.select()}
							onBlur={(e) => renameFolder(folder.id, e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter") renameFolder(folder.id, e.currentTarget.value)
								if (e.key === "Escape") setRenamingId(null)
							}}
						/>
					) : (
						<>
							<button
								type="button"
								className={`min-w-0 flex-1 truncate text-left font-bold ${
									stock ? "vc-heading" : FOLDER_INK
								}`}
								aria-current={selected ? "true" : undefined}
								onDoubleClick={
									stock ? undefined : () => setRenamingId(folder.id)
								}
							>
								{folder.name}
							</button>
							{stock && (
								<StockEyeButton
									hidden={stockHidden}
									onToggle={() => setStockHidden((prev) => !prev)}
									listing="All data sets"
									revealClass="group-hover/row:opacity-100 kbd:group-has-focus-visible/row:opacity-100 pointer-coarse:opacity-100"
								/>
							)}
							{!stock && (
							<span
								className="flex gap-1.5 opacity-0 group-hover/row:opacity-100 kbd:group-has-focus-visible/row:opacity-100 pointer-coarse:opacity-100">
								<IconButton
									quiet
									className="p-1"
									title="New subfolder"
									aria-label={`New subfolder in ${folder.name}`}
									onClick={(e) => {
										e.stopPropagation()
										createFolder(folder.id)
									}}
								>
									<Glyph d={PLUS} />
								</IconButton>
								<IconButton
									quiet
									className="p-1"
									title="Rename"
									aria-label={`Rename ${folder.name}`}
									onClick={(e) => {
										e.stopPropagation()
										setRenamingId(folder.id)
									}}
								>
									<svg viewBox="0 0 16 16" width={11} height={11} aria-hidden="true">
										<path
											d="M11.7 1.6l2.7 2.7-9.2 9.2-3.4.7.7-3.4 9.2-9.2z"
											fill="currentColor"
										/>
									</svg>
								</IconButton>
								<IconButton
									quiet
									className="p-1"
									title="Delete folder"
									aria-label={`Delete folder ${folder.name}`}
									onClick={(e) => {
										e.stopPropagation()
										deleteFolder(folder)
									}}
								>
									<Glyph d={CROSS} />
								</IconButton>
							</span>
							)}
						</>
					)}
				</div>
				{open && (
					<>
						{subfolders.map((f) => renderFolder(f, depth + 1))}
						{trees.map((node) => renderDataset(node, depth + 1, false))}
						{subfolders.length === 0 && trees.length === 0 && (
							<p
								className="py-0.5 text-xs italic vc-faint"
								style={{ paddingLeft: 24 + (depth + 1) * INDENT }}
							>
								Empty folder
							</p>
						)}
					</>
				)}
			</div>
		)
	}

	// The stock shelf last, whatever it is called.
	const rootFolders = folders
		.filter((f) => f.parentId === null || !folders.some((p) => p.id === f.parentId))
		.sort(
			(a, b) =>
				Number(isStockDataFolder(a)) - Number(isStockDataFolder(b)) ||
				byFolderName(a, b)
		)
	const unfiled = lineageTrees(membersOf(null), sources)
	const newFolderParent =
		selectedFolderId !== null &&
		folders.some((f) => f.id === selectedFolderId && !isStockDataFolder(f))
			? selectedFolderId
			: null

	return (
		<div className="flex h-full w-full flex-col bg-white dark:bg-stone-900">
			<div className="flex items-center justify-between border-b border-stone-200 px-3 py-2 dark:border-stone-700">
				<svg
					viewBox="0 0 16 16"
					width={16}
					height={16}
					role="img"
					aria-label="Folders"
					fill="none"
					stroke="currentColor"
					strokeWidth={1.4}
					strokeLinejoin="round"
					className="vc-muted"
				>
					<path d="M1.75 4.25a1 1 0 0 1 1-1h3l1.5 1.5h6a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1z" />
				</svg>
				<IconButton
					onClick={() => createFolder(newFolderParent)}
					className="-m-0.5 p-1.5 pointer-coarse:p-2"
					title="New folder"
					aria-label="New data folder"
				>
					<svg viewBox="0 0 12 12" width={12} height={12} aria-hidden="true">
						<path d={PLUS} stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
					</svg>
				</IconButton>
			</div>
			{/* As in the visuals' tree: a click on the panel's own whitespace
			 *  filters to the data sets in no folder. A pointer shortcut on the
			 *  background, not a control (`?folder=unfiled` reaches the same). */}
			{/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- background shortcut, see above */}
			<div
				ref={listRef}
				className="flex flex-1 cursor-pointer flex-col overflow-y-auto px-1 py-1"
				data-testid="data-folder-tree"
				onClick={(e) => {
					if (e.target === e.currentTarget) onSelect(UNFILED_FOLDER_ID)
				}}
			>
				{/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- pointer convenience; the label button is the keyboard path */}
				<div
					className={`${TREE_ROW} ${
						dropTarget === "all" ? DROP_HOVER : selectedFolderId === null ? "vc-nav-active" : ROW_IDLE
					}`}
					{...dropInto("all", null)}
					onClick={() => onSelect(null)}
				>
					<span className={ROW_CHEVRON_BOX} />
					<button
						type="button"
						className="flex-1 text-left"
						aria-current={selectedFolderId === null ? "true" : undefined}
					>
						All data sets
					</button>
				</div>
				{rootFolders.map((f) => renderFolder(f, 0))}
				{/* Data sets in no folder, flat below the folders, under a quiet
				 *  "Not in a folder" caption (a line of text, not a row). The
				 *  block is one click target, shared with the visuals' tree
				 *  (`UnfiledBlock`), and one drop target, which takes a data set
				 *  out of its folder. A click anywhere in it filters to the data
				 *  sets in no folder, the caption and the empty part of a data
				 *  set's or a version's row included; only a control keeps its
				 *  click: a name (which opens that data set), a version's label
				 *  (that version), a chevron. */}
				{/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- background shortcut, see above */}
				<div
					className={`${UNFILED_BLOCK} ${
						dropTarget === "unfiled" ? DROP_HOVER : ""
					}`}
					data-unfiled-area
					{...dropInto("unfiled", null)}
					onClick={(e) => {
						if (isUnfiledBlockClick(e)) onSelect(UNFILED_FOLDER_ID)
					}}
				>
					{unfiled.length > 0 && <UnfiledCaption />}
					{unfiled.map((node) => renderDataset(node, 0, false, true))}
				</div>
			</div>
		</div>
	)
}
