import { Fragment, useId, useMemo, useState } from "react"
import { describeAddedColumns, describeDiff } from "../lib/datasetCompat"
import type { LibraryPickPlan, LibraryVersionRef } from "../lib/libraryImport"
import type { DatasetMeta, DatasetVersionMeta, Folder } from "../lib/types"
import { fieldsOfVersion } from "../lib/versionFields"
import { describeReplayApplied, describeReplaySkipped } from "../lib/versionReplay"
import { versionLabelParts, versionMadeFromLabel } from "../lib/versionLabel"
import { versionIndentLevels, versionTreeRows, type VersionTreeRow } from "../lib/versionTree"
import {
	folderByDataset,
	lineageTrees,
	sourceIds,
	type LineageNode,
} from "../../library/lib/dataLineage"
import { isStockDataFolder } from "../../library/lib/stockDataFolder"

import { SectionChevron } from "../../../components/ui/Chevron"
import { Input } from "../../../components/ui/Input"
import { formatVersionTime } from "./versionTime"

/** "The whole library" part of the Add from the data library dialog (and
 *  the whole dialog while no data set is bound): every data set the Data
 *  tab lists, as the Data tab's rail shows them — a tree of data folders —
 *  one data set (or one of its versions) picked at a time, and what picking
 *  it does to the open visual. The pick and the add live in
 *  `AddFromDataLibraryModal`. */

/** A data folder in the picker's tree: its subfolders, then its data sets
 *  as lineage trees (`lineageTrees`). Only folders with something to offer
 *  are in it; `count` is how many data sets it offers, its subfolders'
 *  included. */
export type LibraryPickerFolder = {
	folder: Folder
	subfolders: LibraryPickerFolder[]
	datasets: LineageNode[]
	count: number
}

/** The picker's tree, top to bottom: the user's data folders, the stock
 *  shelf as the last folder, then the data sets in no folder. */
export type LibraryPickerTree = {
	folders: LibraryPickerFolder[]
	unfiled: LineageNode[]
	stock: LibraryPickerFolder | null
}

/** The header row of the data sets in no folder. */
export const UNFILED_GROUP_LABEL = "Not in a folder"

/** "Not in a folder" and the stock shelf start open only when they offer
 *  this many data sets or fewer, or are the only thing at the tree's top
 *  level; a long one beside others would push their data out of the box. */
const SHORT_GROUP = 8

const byFolderName = (a: Folder, b: Folder) =>
	a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })

const countNodes = (nodes: readonly LineageNode[]): number =>
	nodes.reduce((n, node) => n + 1 + countNodes(node.children), 0)

/** The data sets to offer, filed as the Data tab's rail files them: the
 *  user's data folders NESTED (top level and subfolders by name, as the rail
 *  orders them), each with its subfolders and then its data sets — a data
 *  set made from another under it — then the stock shelf, the last folder,
 *  then the data sets in no folder. `datasets` is what the Data tab lists
 *  (its trash left out) and `folders` the folders it shows (the stock shelf
 *  included) — `useListedDatasets` and `useDataFoldersView`. `excludeId`
 *  (the bound data set) is left out: one made from it then stands on its
 *  own. `query` keeps
 *  the data sets whose name contains it, ignoring case, and lists them flat
 *  in their folders (a match isn't hidden under a source that doesn't
 *  match). A folder with nothing to offer is left out. */
export const libraryPickerTree = (
	datasets: Record<string, DatasetMeta>,
	folders: readonly Folder[],
	excludeId: string | null,
	query: string
): LibraryPickerTree => {
	const q = query.trim().toLocaleLowerCase()
	const matches = Object.values(datasets).filter(
		(d) => d.id !== excludeId && (q === "" || d.name.toLocaleLowerCase().includes(q))
	)
	const sources = q === "" ? sourceIds(datasets) : new Map<string, string>()
	const byDataset = folderByDataset(folders)
	const membersOf = (folderId: string | null) =>
		matches.filter((d) => (byDataset.get(d.id)?.id ?? null) === folderId)
	const build = (folder: Folder): LibraryPickerFolder => {
		const subfolders = folders
			.filter((f) => f.parentId === folder.id)
			.sort(byFolderName)
			.map(build)
			.filter((f) => f.count > 0)
		const trees = lineageTrees(membersOf(folder.id), sources)
		return {
			folder,
			subfolders,
			datasets: trees,
			count: countNodes(trees) + subfolders.reduce((n, f) => n + f.count, 0),
		}
	}
	// The rail's top level: a folder whose parent is gone lists there too.
	const roots = folders
		.filter(
			(f) =>
				!isStockDataFolder(f) &&
				(f.parentId === null || !folders.some((p) => p.id === f.parentId))
		)
		.sort(byFolderName)
		.map(build)
		.filter((f) => f.count > 0)
	const shelf = folders.find(isStockDataFolder)
	const stock = shelf ? build(shelf) : null
	return {
		folders: roots,
		unfiled: lineageTrees(membersOf(null), sources),
		stock: stock && stock.count > 0 ? stock : null,
	}
}

const latestOf = (meta: DatasetMeta) =>
	meta.versions.find((v) => v.id === meta.latestVersionId) ?? meta.versions.at(-1)

/** "120 rows × 4 columns · 3 versions": the picked version's size, and how
 *  many versions its data set has. */
export const libraryPickFacts = (meta: DatasetMeta, versionId: string): string => {
	const version = meta.versions.find((v) => v.id === versionId)
	const rows = version?.rowCount ?? 0
	const columns = fieldsOfVersion(meta, versionId).length
	const versions = meta.versions.length
	return `${rows.toLocaleString()} row${rows === 1 ? "" : "s"} × ${columns} column${
		columns === 1 ? "" : "s"
	}${versions > 1 ? ` · ${versions} versions` : ""}`
}

/** Row metrics and inks of the Data tab's rail (`DataFolderTree`): 24px
 *  rows, 16px a level, a chevron box; folder names and rows that open in
 *  bold brand purple, the stock shelf in the heading ink. Keep in step with
 *  it — the picker is meant to read as the same tree. */
const TREE_ROW =
	"flex w-full cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-left text-sm select-none"
const ROW_CHEVRON_BOX = "h-5 w-4 flex-shrink-0"
const ROW_IDLE = "hover:bg-stone-100 dark:hover:bg-stone-800 vc-text"
const INDENT = 16
const FOLDER_INK = "text-vc-brand-text dark:text-vc-electric-indigo-300"
const indent = (depth: number) => ({ paddingLeft: 4 + depth * INDENT })

/** A row that only opens and closes what is under it: a folder, "Not in a
 *  folder", the stock shelf. The whole row is the one button. */
const GroupRow = ({
	label,
	open,
	onToggle,
	depth,
	ink,
	rowId,
}: {
	label: string
	open: boolean
	onToggle: () => void
	depth: number
	ink: string
	rowId: string
}) => (
	<button
		type="button"
		className={`${TREE_ROW} ${ROW_IDLE}`}
		style={indent(depth)}
		aria-expanded={open}
		data-picker-folder={rowId}
		onClick={onToggle}
	>
		<span className={`${ROW_CHEVRON_BOX} flex items-center justify-center ${ink}`}>
			<SectionChevron open={open} />
		</span>
		<span className={`min-w-0 flex-1 truncate font-bold ${ink}`}>{label}</span>
	</button>
)

/** Which row the pick came from: a data set row picks its latest version,
 *  and so may its latest version's row — only the clicked one is marked. */
type PickedRow = "dataset" | "version"

export const LibraryDataTree = ({
	datasets,
	folders,
	excludeId,
	pick,
	onPick,
	datasetName,
	hasAny,
	emptyText,
}: {
	/** What the Data tab lists (`useListedDatasets`). */
	datasets: Record<string, DatasetMeta>
	/** The folders it shows (`useDataFoldersView`). */
	folders: readonly Folder[]
	/** The bound data set, offered in the dialog's first part instead. */
	excludeId: string | null
	pick: LibraryVersionRef | null
	onPick: (pick: LibraryVersionRef) => void
	datasetName: (id: string) => string | undefined
	/** Whether the library has any data set to offer before the search. */
	hasAny: boolean
	/** What to say when it has none. */
	emptyText: string
}) => {
	const [query, setQuery] = useState("")
	// Open/closed is kept as the rows flipped away from where they start;
	// a search keeps its own, started over on every keystroke, so clearing
	// the search brings back the tree as the user left it. Local to the
	// dialog: the Data tab's own collapse state is not touched.
	const [flipped, setFlipped] = useState<ReadonlySet<string>>(() => new Set())
	const [searchFlipped, setSearchFlipped] = useState<ReadonlySet<string>>(
		() => new Set()
	)
	const [pickedRow, setPickedRow] = useState<PickedRow>("dataset")
	const treeId = useId()
	const tree = useMemo(
		() => libraryPickerTree(datasets, folders, excludeId, query),
		[datasets, folders, excludeId, query]
	)
	if (!hasAny) return <div className="text-sm vc-faint">{emptyText}</div>

	const searching = query.trim() !== ""
	const isOpen = (key: string, byDefault: boolean) =>
		byDefault !== (searching ? searchFlipped : flipped).has(key)
	const toggle = (key: string) =>
		(searching ? setSearchFlipped : setFlipped)((prev) => {
			const next = new Set(prev)
			if (next.has(key)) next.delete(key)
			else next.add(key)
			return next
		})
	// While searching, every row holding a match starts open; so does a
	// group that is the tree's only top-level row, whatever its size — the
	// box never opens on one closed row.
	const topLevelRows =
		tree.folders.length + (tree.stock ? 1 : 0) + (tree.unfiled.length > 0 ? 1 : 0)
	const groupStartsOpen = (count: number) =>
		searching || topLevelRows === 1 || count <= SHORT_GROUP

	/** A version's row, `depth` being its data set's version column: a
	 *  version made from another steps in from there, to a cap. */
	const renderVersion = (
		meta: DatasetMeta,
		{ version: v, number, depth: versionDepth, parent }: VersionTreeRow<DatasetVersionMeta>,
		depth: number
	) => {
		// The indent in words, for a screen reader, as in the rail: a nested
		// row is DESCRIBED by the version it was made from (its name stays
		// the label). Plain buttons, not tree items: no `aria-level`.
		const madeFromId = parent ? `${treeId}-${meta.id}-v${number}` : undefined
		const label = versionLabelParts(v, {
			number,
			datasetName,
			date: formatVersionTime(v.createdAt),
			latest: v.id === meta.latestVersionId,
		})
		const active =
			pickedRow === "version" && pick?.datasetId === meta.id && pick.versionId === v.id
		return (
			<Fragment key={v.id}>
				<button
					type="button"
					className={`${TREE_ROW} ${active ? "vc-nav-active" : ROW_IDLE}`}
					style={indent(depth + versionIndentLevels(versionDepth))}
					aria-current={active ? "true" : undefined}
					aria-describedby={madeFromId}
					data-version-row={v.id}
					data-depth={versionDepth}
					onClick={() => {
						setPickedRow("version")
						onPick({ datasetId: meta.id, versionId: v.id })
					}}
				>
					<span className={ROW_CHEVRON_BOX} aria-hidden="true" />
					<span className="flex min-w-0 flex-1 vc-muted">
						{/* As the rail and the data set window write a version
						 *  (`versionLabelParts`), with the date; the date and
						 *  "latest" stay in view while a long file name
						 *  truncates. */}
						<span className="truncate">{label.name}</span>
						<span className="shrink-0 whitespace-pre">{label.tail}</span>
					</span>
				</button>
				{parent && (
					// Hidden: read only as the button's description.
					<span id={madeFromId} hidden>
						{versionMadeFromLabel(parent, datasetName)}
					</span>
				)}
			</Fragment>
		)
	}

	const renderDataset = (node: LineageNode, depth: number, derived: boolean) => {
		const { meta, children } = node
		const key = `dataset:${meta.id}`
		const open = isOpen(key, false)
		// New data at the top level, oldest first; a change under the version
		// it was made from, as in the rail (`versionTreeRows`).
		const versions = meta.versions.length > 1 ? versionTreeRows(meta.versions) : []
		const expandable = versions.length > 0 || children.length > 0
		const active = pickedRow === "dataset" && pick?.datasetId === meta.id
		const pickLatest = () => {
			const latest = latestOf(meta)
			if (!latest) return
			setPickedRow("dataset")
			onPick({ datasetId: meta.id, versionId: latest.id })
		}
		return (
			<div key={meta.id}>
				{/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- pointer convenience; the name button is the keyboard path */}
				<div
					className={`${TREE_ROW} ${active ? "vc-nav-active" : ROW_IDLE}`}
					style={indent(depth)}
					data-dataset-row={meta.id}
					onClick={pickLatest}
				>
					{expandable ? (
						<button
							type="button"
							className={`${ROW_CHEVRON_BOX} flex items-center justify-center ${FOLDER_INK}`}
							aria-label={`${open ? "Collapse" : "Expand"} the versions of ${meta.name}`}
							aria-expanded={open}
							onClick={(e) => {
								e.stopPropagation()
								toggle(key)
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
						// A row that opens reads as a header, as in the rail.
						className={`min-w-0 flex-1 truncate text-left ${
							expandable ? `font-bold ${FOLDER_INK}` : ""
						}`}
						aria-current={active ? "true" : undefined}
					>
						{meta.name}
					</button>
				</div>
				{open && versions.map((row) => renderVersion(meta, row, depth + 1))}
				{open && children.map((child) => renderDataset(child, depth + 1, true))}
			</div>
		)
	}

	const renderFolder = (node: LibraryPickerFolder, depth: number) => {
		const { folder } = node
		const stock = isStockDataFolder(folder)
		const key = `folder:${folder.id}`
		const open = isOpen(key, stock ? groupStartsOpen(node.count) : true)
		return (
			<div key={folder.id}>
				<GroupRow
					label={folder.name}
					open={open}
					onToggle={() => toggle(key)}
					depth={depth}
					ink={stock ? "vc-heading" : FOLDER_INK}
					rowId={folder.id}
				/>
				{open && (
					<>
						{node.subfolders.map((f) => renderFolder(f, depth + 1))}
						{node.datasets.map((d) => renderDataset(d, depth + 1, false))}
					</>
				)}
			</div>
		)
	}

	const unfiledOpen = isOpen("unfiled", groupStartsOpen(countNodes(tree.unfiled)))
	const empty = tree.folders.length === 0 && tree.unfiled.length === 0 && !tree.stock

	return (
		<div className="flex flex-col gap-2">
			<Input
				type="search"
				value={query}
				onChange={(e) => {
					setQuery(e.target.value)
					setSearchFlipped(new Set())
				}}
				placeholder="Search data sets"
				aria-label="Search data sets"
				className="w-full"
			/>
			{/* A long library scrolls here, so the outcome and the buttons
			 *  below stay in view. */}
			<div
				className="flex max-h-64 flex-col overflow-y-auto rounded border border-stone-200 p-1 dark:border-stone-700"
				data-testid="library-data-list"
			>
				{empty ? (
					<div className="px-1 py-0.5 text-sm vc-faint">
						{searching ? <>No data set matches &ldquo;{query.trim()}&rdquo;.</> : emptyText}
					</div>
				) : (
					<>
						{tree.folders.map((f) => renderFolder(f, 0))}
						{/* As in the Data tab's rail: the stock shelf is the last
						    folder, and the data sets in no folder come after it. */}
						{tree.stock && renderFolder(tree.stock, 0)}
						{tree.unfiled.length > 0 && (
							// Set a little apart from the folders, as in the rail.
							<div className={tree.folders.length > 0 || tree.stock ? "mt-1" : undefined}>
								<GroupRow
									label={UNFILED_GROUP_LABEL}
									open={unfiledOpen}
									onToggle={() => toggle("unfiled")}
									depth={0}
									ink={FOLDER_INK}
									rowId="unfiled"
								/>
								{unfiledOpen && tree.unfiled.map((d) => renderDataset(d, 1, false))}
							</div>
						)}
					</>
				)}
			</div>
		</div>
	)
}

/** The Add data dialog's look for a note that only informs (net-new
 *  columns, what will be re-applied). */
const INFO_NOTE =
	"rounded-sm border border-emerald-300 bg-emerald-50 px-2 py-2 text-sm text-emerald-900 dark:border-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-200"

/** What adding the picked version will do, worked out before the user
 *  confirms (`planLibraryPick`), under the picked version's size
 *  (`libraryPickFacts`). */
export const LibraryPickOutcome = ({
	plan,
	pickedName,
	boundName,
	templatePending,
	facts,
}: {
	plan: LibraryPickPlan
	pickedName: string
	boundName: string | null
	templatePending: boolean
	/** "18 rows × 4 columns · 4 versions", of the picked version. */
	facts: string
}) => {
	const bound = boundName ?? "this data set"
	let body
	switch (plan.kind) {
		case "bind":
			body = (
				<div className="text-sm vc-text">
					This visualization will use &ldquo;{pickedName}&rdquo;
					{templatePending
						? ", with the template’s settings matched to its columns."
						: "."}
				</div>
			)
			break
		case "same":
			body = <div className="text-sm vc-text">Adds it to this visualization.</div>
			break
		case "reuse":
			body = (
				<div className="text-sm vc-text">
					{plan.held
						? "This visualization already holds this data. Add shows it."
						: `Adds it to this visualization. A copy is already stored with “${bound}”, so nothing is stored again.`}
				</div>
			)
			break
		case "import": {
			const { preview } = plan
			if (!preview.compatible) {
				body = (
					<div className="vc-notice-warning py-2">
						Can&rsquo;t add it to this visualization: {describeDiff(preview.diff)}.
						Data added to a visualization must keep its columns and their types
						(new columns may be added). Start a new visualization with it
						instead.
					</div>
				)
				break
			}
			const willReapply = describeReplayApplied(preview.plan)
			const cantReapply = describeReplaySkipped(preview.plan)
			body = (
				<>
					<div className="text-sm vc-text">
						Adds it to this visualization as a new data version: a copy of its
						rows, stored with &ldquo;{bound}&rdquo;. Other visualizations that
						use &ldquo;{bound}&rdquo; don&rsquo;t change.
					</div>
					{preview.diff.added.length > 0 && (
						<div className={INFO_NOTE}>
							{describeAddedColumns(preview.diff)} Earlier versions won&rsquo;t
							have data for{" "}
							{preview.diff.added.length === 1 ? "this column" : "these columns"}.
						</div>
					)}
					{willReapply.length > 0 && (
						<div className={INFO_NOTE}>Will re-apply: {willReapply.join(", ")}.</div>
					)}
					{cantReapply.length > 0 && (
						<div className="vc-notice-warning py-2">
							Can&rsquo;t re-apply: {cantReapply.join("; ")}. Make{" "}
							{cantReapply.length === 1 ? "it" : "them"} again on the new version
							if you still need {cantReapply.length === 1 ? "it" : "them"}.
						</div>
					)}
				</>
			)
			break
		}
	}
	return (
		<div className="flex flex-col gap-2" role="status">
			<div className="text-sm vc-muted" data-testid="library-pick-facts">
				{facts}
			</div>
			<div className="flex flex-col gap-2" data-testid="library-pick-outcome">
				{body}
			</div>
		</div>
	)
}

/** Whether the plan can't be added and only offers a new visualization. */
export const planIsIncompatible = (plan: LibraryPickPlan | null): boolean =>
	plan?.kind === "import" && !plan.preview.compatible
