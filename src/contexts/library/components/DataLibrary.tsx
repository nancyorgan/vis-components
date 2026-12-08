import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { useAtomValue, useSetAtom } from "jotai"
import { Button } from "../../../components/ui/Button"
import { SearchInput } from "../../../components/ui/SearchInput"
import { ResetLink } from "../../../components/ui/ResetLink"
import {
	dataFoldersAtom,
	datasetIndexReadyAtom,
	libraryStockDataHiddenAtom,
} from "../../chartBuilder/store/atoms"
import {
	useDataFoldersView,
	useDatasetUseCounts,
	useListedDatasets,
} from "../hooks/useDataFoldersView"
import {
	useDownloadDatasets,
	useDuplicateDatasets,
	useMoveDatasetsToTrash,
} from "../hooks/useDatasetActions"
import { DataTrashButton } from "./DataTrashButton"
import {
	UploadDatasetButton,
	type UploadNotice,
} from "./UploadDatasetButton"
import { useDatasetSizes } from "../hooks/useDatasetSizes"
import { DATASETS_DRAG_TYPE, encodeDatasetsDrag } from "../lib/dataDnd"
import {
	dataFolderPredicate,
	dataRowFor,
	folderByDataset,
	formatBytes,
	moveDatasetsToFolder,
	parseDataSort,
	sortDataRows,
	sourceIds,
	type DataRow,
	type DataSortField,
} from "../lib/dataLineage"
import { UNFILED_FOLDER_ID } from "../lib/folderSubtree"
import type { LibraryKind } from "../lib/libraryKind"
import { isStockDataFolder, stockIdsIn } from "../lib/stockDataFolder"
import { DataFolderTree } from "./DataFolderTree"
import { DataPreviewModal } from "./DataPreviewModal"
import { FolderPickerModal } from "./FolderPickerModal"
import { KindToggle } from "./KindToggle"
import { LibraryRailLayout } from "./LibraryRailLayout"

const formatDate = (ts: number): string =>
	new Date(ts).toLocaleDateString(undefined, {
		year: "numeric",
		month: "short",
		day: "numeric",
	})

const TH =
	"border-b border-stone-200 px-3 py-2 text-left text-sm font-medium text-stone-600 dark:border-stone-700 dark:text-stone-300"
const TD = "border-b border-stone-100 px-3 py-2 dark:border-stone-700/60"

/** The library's Data tab: every data set as a list (name, created, last
 *  edited, folder, dimensions, size), with the data folders and each data
 *  set's lineage in the rail (`DataFolderTree`). Clicking a data set opens
 *  it as a spreadsheet (`DataPreviewModal`) to scan, sort, edit into a new
 *  version, or start a visualization from. List only — there is no grid of
 *  data sets. Reads the same `?folder=`, `?q=` and `?sort=` params as the
 *  visuals' listing, with its own folder ids and sort fields. */
export const DataLibrary = () => {
	// Everything not in the Data trash.
	const datasets = useListedDatasets()
	const indexReady = useAtomValue(datasetIndexReadyAtom)
	const folders = useDataFoldersView()
	const useCounts = useDatasetUseCounts()
	const search = useSearch({ from: "/" })
	const navigate = useNavigate({ from: "/" })
	// The data set open in the preview and the version shown (null = its
	// latest) live in the URL (`?open=`, `?version=`), so the browser's Back
	// from a visual opened out of the window returns to the window. Opening,
	// closing and picking a version REPLACE the entry: Back from the Data
	// tab never steps through windows already closed. The one exception is
	// the window's "Made from" link (`push`): it leads from one data set to
	// another, so it ADDS an entry and Back returns to the data set it was
	// followed from, on the version that window showed.
	const setOpened = (
		next: { id: string; versionId: string | null } | null,
		history: "replace" | "push" = "replace"
	) =>
		void navigate({
			search: (prev) => ({
				...prev,
				open: next?.id,
				version: next?.versionId ?? undefined,
			}),
			replace: history === "replace",
		})
	// A data set not listed (yet) opens nothing: one still loading opens
	// when the index has it; one that is gone or in the Data trash never
	// does, and its id is dropped from the URL below.
	const opened =
		search.open !== undefined && datasets[search.open] !== undefined
			? { id: search.open, versionId: search.version ?? null }
			: null
	const openDatasetId = opened?.id ?? null
	const openVersionId = opened?.versionId ?? null
	// Should the rail bring the open data set's row into view? Yes when the
	// page ARRIVED on it — Back or Forward, a reload, a link, the window's
	// "Made from" — since the rail is then wherever the page left it. No
	// when the user picked it here: a click on its row in the rail or the
	// list (they are looking at it), or a version picked in the window.
	// `pickedHere` names what such a pick is about to open; the effect
	// reads it once the URL has caught up.
	const pickedHere = useRef<{ id: string; versionId: string | null } | null>(null)
	const pick = (id: string, versionId: string | null) => {
		// A pick of what is already open changes nothing, so leaves no note.
		if (id !== openDatasetId || versionId !== openVersionId)
			pickedHere.current = { id, versionId }
		setOpened({ id, versionId })
	}
	const [revealOpen, setRevealOpen] = useState(false)
	useEffect(() => {
		const picked = pickedHere.current
		pickedHere.current = null
		setRevealOpen(
			openDatasetId !== null &&
				!(picked?.id === openDatasetId && picked.versionId === openVersionId)
		)
	}, [openDatasetId, openVersionId])
	const setOpenDatasetId = (id: string | null) =>
		id === null ? setOpened(null) : pick(id, null)
	const staleOpen =
		indexReady && search.open !== undefined && opened === null
	const clearOpenRef = useRef(() => setOpened(null))
	useEffect(() => {
		clearOpenRef.current = () => setOpened(null)
	})
	useEffect(() => {
		if (staleOpen) clearOpenRef.current()
	}, [staleOpen])

	const query = search.q ?? ""
	const sort = parseDataSort(search.sort)
	// A folder id carried over from the visuals' listing isn't one of ours.
	const selectedFolderId =
		search.folder === UNFILED_FOLDER_ID ||
		folders.some((f) => f.id === search.folder)
			? (search.folder ?? null)
			: null

	const setSelectedFolderId = (id: string | null) =>
		void navigate({ search: (prev) => ({ ...prev, folder: id ?? undefined }) })
	const setQuery = (next: string) =>
		void navigate({ search: (prev) => ({ ...prev, q: next || undefined }) })
	const setKind = (next: LibraryKind | undefined) =>
		// Leaving for the visuals: their folders and sort fields are their own.
		void navigate({
			search: (prev) => ({
				...prev,
				kind: next,
				folder: undefined,
				sort: undefined,
				open: undefined,
				version: undefined,
			}),
		})
	const onSort = (field: DataSortField) => {
		const dir = sort.field === field && sort.dir === "desc" ? "asc" : "desc"
		const value = `${field}:${dir}`
		void navigate({
			search: (prev) => ({
				...prev,
				sort: value === "updatedAt:desc" ? undefined : value,
			}),
		})
	}

	const sizes = useDatasetSizes(datasets)
	const sources = useMemo(() => sourceIds(datasets), [datasets])
	// "All data sets" leaves the stock data sets out while the eye on their
	// shelf (DataFolderTree) is closed. Any folder selection lists as ever —
	// the shelf itself included, which is how they are still reached.
	const stockDataHidden = useAtomValue(libraryStockDataHiddenAtom)
	const rows = useMemo(() => {
		const byDataset = folderByDataset(folders)
		const inFolder = dataFolderPredicate(folders, selectedFolderId)
		const hiddenStock =
			stockDataHidden && selectedFolderId === null
				? stockIdsIn(folders)
				: null
		const needle = query.trim().toLowerCase()
		return sortDataRows(
			Object.values(datasets)
				.filter((d) => inFolder(d.id))
				.filter((d) => !hiddenStock?.has(d.id))
				.filter((d) => needle === "" || d.name.toLowerCase().includes(needle))
				.map((meta) =>
					dataRowFor(meta, {
						datasets,
						folders,
						byDataset,
						sources,
						sizes,
						useCounts,
					})
				),
			{ field: sort.field, dir: sort.dir }
		)
	}, [
		datasets,
		folders,
		useCounts,
		sources,
		sizes,
		selectedFolderId,
		stockDataHidden,
		query,
		sort.field,
		sort.dir,
	])

	// Checked rows, for the bulk Move. Ids that stop being listed (a search,
	// another folder) are dropped, so a move never catches a hidden row.
	const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set())
	const [moveOpen, setMoveOpen] = useState(false)
	const setDataFolders = useSetAtom(dataFoldersAtom)
	// The user's own folders: the stock shelf takes nothing.
	const ownFolders = useMemo(
		() => folders.filter((f) => !isStockDataFolder(f)),
		[folders]
	)
	const visibleIds = rows.map((r) => r.meta.id)
	const visibleKey = visibleIds.join("|")
	useEffect(() => {
		const visible = new Set(visibleKey.split("|"))
		setSelectedIds((prev) => {
			const next = new Set([...prev].filter((id) => visible.has(id)))
			return next.size === prev.size ? prev : next
		})
	}, [visibleKey])
	const selectedCount = selectedIds.size
	// Stock data sets stay on their shelf: a move takes the rest.
	const stockIds = useMemo(() => stockIdsIn(folders), [folders])
	const movableIds = [...selectedIds].filter((id) => !stockIds.has(id))
	const stockSelected = selectedCount - movableIds.length
	const allSelected = rows.length > 0 && selectedCount === rows.length
	// The last box clicked: where a shift-click's range starts.
	const anchorRef = useRef<string | null>(null)
	const onToggleRow = (id: string, shift: boolean) => {
		const selecting = !selectedIds.has(id)
		const from = anchorRef.current ? visibleIds.indexOf(anchorRef.current) : -1
		const to = visibleIds.indexOf(id)
		const range =
			shift && from >= 0
				? visibleIds.slice(Math.min(from, to), Math.max(from, to) + 1)
				: [id]
		setSelectedIds((prev) => {
			const next = new Set(prev)
			for (const each of range) {
				if (selecting) next.add(each)
				else next.delete(each)
			}
			return next
		})
		anchorRef.current = id
	}
	const moveTo = (ids: readonly string[], folderId: string | null) =>
		void setDataFolders((prev) => moveDatasetsToFolder(prev, ids, folderId))
	const selectedFolders = new Set(
		rows.filter((r) => movableIds.includes(r.meta.id)).map((r) => r.folderId)
	)
	const sharedFolder =
		selectedFolders.size === 1 ? [...selectedFolders][0] : null

	// Duplicate takes any checked data set, stock ones included: the copy is
	// the user's own. With folders it asks where the copies go.
	const duplicateDatasets = useDuplicateDatasets()
	const [duplicateOpen, setDuplicateOpen] = useState(false)
	const onDuplicate = (folderId: string | null) => {
		void duplicateDatasets([...selectedIds], folderId)
		setDuplicateOpen(false)
		setSelectedIds(new Set())
	}
	const downloadDatasets = useDownloadDatasets()
	const [downloading, setDownloading] = useState(false)
	const [actionError, setActionError] = useState<string | null>(null)
	const onDownload = async () => {
		if (downloading) return
		setDownloading(true)
		setActionError(null)
		try {
			await downloadDatasets([...selectedIds])
		} catch (e) {
			setActionError(
				`Download failed: ${e instanceof Error ? e.message : String(e)}`
			)
		} finally {
			setDownloading(false)
		}
	}
	// Only a data set no visualization draws from can go to the trash.
	const trashableIds = [...selectedIds].filter((id) => !useCounts.has(id))
	const inUseSelected = selectedCount - trashableIds.length
	// Why an action of the bulk bar is off, or which checked data sets it
	// skips, said beside it (null = nothing to say).
	const trashNote =
		trashableIds.length === 0
			? "Used by a visualization, so it can't go to the trash."
			: inUseSelected > 0
				? `${inUseSelected} of these ${inUseSelected === 1 ? "is" : "are"} used by a visualization and will stay.`
				: null
	const moveNote =
		ownFolders.length === 0
			? "Make a folder with the + in the left menu first."
			: stockSelected > 0
				? stockSelected === 1
					? "1 stock data set stays on its shelf."
					: `${stockSelected} stock data sets stay on their shelf.`
				: null
	const moveDatasetsToTrash = useMoveDatasetsToTrash()
	const onTrash = () => {
		moveDatasetsToTrash(trashableIds)
		setSelectedIds(new Set())
	}

	// What the last upload did, said under the header until dismissed.
	const [uploadNotices, setUploadNotices] = useState<UploadNotice[]>([])

	const title =
		selectedFolderId === null
			? "All data sets"
			: selectedFolderId === UNFILED_FOLDER_ID
				? "Not in a folder"
				: (folders.find((f) => f.id === selectedFolderId)?.name ?? "Data sets")

	const header = (field: DataSortField, label: string, right = false) => (
		<th
			className={TH}
			aria-sort={
				sort.field === field
					? sort.dir === "asc"
						? "ascending"
						: "descending"
					: undefined
			}
		>
			<button
				type="button"
				onClick={() => onSort(field)}
				className={`flex items-center gap-1 hover:text-stone-900 dark:hover:text-white ${right ? "ml-auto" : ""}`}
			>
				{label}
				{sort.field === field && (
					<span aria-hidden="true" className="text-sm">
						{sort.dir === "asc" ? "▲" : "▼"}
					</span>
				)}
			</button>
		</th>
	)

	return (
		<>
			<LibraryRailLayout
				rail={(onPicked) => (
					<DataFolderTree
						selectedFolderId={selectedFolderId}
						openDatasetId={openDatasetId}
						openVersionId={openVersionId}
						revealOpen={revealOpen}
						onSelect={(id) => {
							setSelectedFolderId(id)
							onPicked()
						}}
						onOpenDataset={(id, versionId) => {
							pick(id, versionId ?? null)
							onPicked()
						}}
					/>
				)}
			>
				<div className="mx-auto max-w-6xl px-4 py-6 pl-10 sm:px-6 sm:py-10 sm:pl-10">
					<div className="mb-3 flex flex-wrap items-center gap-3">
						<h1 className="mr-auto text-xl vc-heading">{title}</h1>
						<UploadDatasetButton
							folders={ownFolders}
							// Starts on the folder being looked at, when it is one of
							// the user's.
							initialFolderId={
								ownFolders.some((f) => f.id === selectedFolderId)
									? selectedFolderId
									: null
							}
							listed={datasets}
							onNotices={setUploadNotices}
						/>
						<SearchInput
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder="Search data sets…"
							aria-label="Search data sets"
							className="w-full sm:w-64"
						/>
					</div>
					<div className="mb-6 flex flex-wrap items-end gap-3 border-b border-stone-200 dark:border-stone-700">
						<KindToggle kind="data" onChange={setKind} />
					</div>
					{uploadNotices.length > 0 && (
						<div className="mb-4 flex items-start gap-3" role="status">
							<div className="flex flex-1 flex-col gap-1">
								{uploadNotices.map((n) => (
									<p
										key={n.text}
										className={
											n.kind === "error"
												? "vc-notice-error"
												: n.kind === "warning"
													? "vc-notice-warning"
													: "text-sm vc-text"
										}
									>
										{n.text}
									</p>
								))}
							</div>
							<ResetLink label="Dismiss" onClick={() => setUploadNotices([])} />
						</div>
					)}
					{selectedCount > 0 && (
						<div className="mb-4 flex flex-wrap items-center gap-2 rounded-card border border-brand-200 bg-brand-50 px-3 py-2 dark:border-brand-800 dark:bg-brand-900/20">
							<span className="text-sm font-medium text-brand-900 dark:text-brand-200">
								{selectedCount} selected
							</span>
							<div className="ml-auto flex flex-wrap items-center gap-2">
								{actionError !== null && (
									<span className="text-sm text-red-700 dark:text-red-300">
										{actionError}
									</span>
								)}
								{/* An action that is off says why in a muted line beside
								 *  it, as the preview's menu does; one that covers only
								 *  part of the selection counts it in its label
								 *  ("Move 2 to trash") and says beside it which of the
								 *  checked data sets stay. */}
								<Button
									compact
									disabled={ownFolders.length === 0 || movableIds.length === 0}
									onClick={() => setMoveOpen(true)}
								>
									{movableIds.length > 0 && stockSelected > 0
										? `Move ${movableIds.length}…`
										: "Move…"}
								</Button>
								{moveNote !== null && (
									<span className="text-sm vc-muted">{moveNote}</span>
								)}
								<Button
									compact
									onClick={() =>
										ownFolders.length === 0
											? onDuplicate(null)
											: setDuplicateOpen(true)
									}
								>
									{ownFolders.length === 0 ? "Duplicate" : "Duplicate…"}
								</Button>
								<Button
									compact
									disabled={downloading}
									onClick={() => void onDownload()}
								>
									{downloading ? "Downloading…" : "Download"}
								</Button>
								<Button
									compact
									danger
									disabled={trashableIds.length === 0}
									onClick={onTrash}
								>
									{trashableIds.length > 0 && inUseSelected > 0
										? `Move ${trashableIds.length} to trash`
										: "Move to trash"}
								</Button>
								{trashNote !== null && (
									<span className="text-sm vc-muted">{trashNote}</span>
								)}
								<ResetLink label="Clear" onClick={() => setSelectedIds(new Set())} />
							</div>
						</div>
					)}
					{rows.length === 0 ? (
						<div className="flex flex-col items-center gap-4 rounded-card border border-dashed border-stone-300 bg-white px-8 py-20 text-center dark:border-stone-700 dark:bg-stone-800">
							<p className="max-w-md text-sm vc-muted">
								{!indexReady
									? "Loading data sets…"
									: query
										? `No data sets match "${query}".`
										: selectedFolderId === UNFILED_FOLDER_ID
											? "Every data set is in a folder."
											: selectedFolderId
												? "This folder is empty. Drag data sets onto it to file them here."
												: "No data sets yet. Start a new visualization to upload one."}
							</p>
						</div>
					) : (
						<div className="overflow-x-auto rounded-card border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-800">
							<table className="min-w-full text-sm" data-testid="data-table">
								<thead>
									<tr>
										<th className={TH}>
											<input
												type="checkbox"
												checked={allSelected}
												ref={(el) => {
													if (el)
														el.indeterminate = selectedCount > 0 && !allSelected
												}}
												onChange={() =>
													setSelectedIds(
														allSelected ? new Set() : new Set(visibleIds)
													)
												}
												aria-label={
													allSelected
														? "Deselect all listed data sets"
														: "Select all listed data sets"
												}
												className="h-4 w-4 cursor-pointer"
											/>
										</th>
										{header("name", "Name")}
										{header("createdAt", "Created")}
										{header("updatedAt", "Last edited")}
										{header("folder", "Folder")}
										{header("dimensions", "Dimension", true)}
										{header("size", "Size", true)}
									</tr>
								</thead>
								<tbody>
									{rows.map((row) => (
										<DataTableRow
											key={row.meta.id}
											row={row}
											active={openDatasetId === row.meta.id}
											selected={selectedIds.has(row.meta.id)}
											onToggle={(shift) => onToggleRow(row.meta.id, shift)}
											// A checked row drags the whole selection along.
											dragIds={
												selectedIds.has(row.meta.id)
													? [...selectedIds]
													: [row.meta.id]
											}
											onOpen={() => setOpenDatasetId(row.meta.id)}
										/>
									))}
								</tbody>
							</table>
						</div>
					)}
				</div>
			</LibraryRailLayout>
			<FolderPickerModal
				open={moveOpen}
				title={`Move ${movableIds.length} data set${movableIds.length === 1 ? "" : "s"}`}
				confirmLabel="Move"
				folders={ownFolders}
				rootLabel="Not in a folder"
				initialTarget={
					ownFolders.some((f) => f.id === sharedFolder) ? sharedFolder : null
				}
				onCancel={() => setMoveOpen(false)}
				onConfirm={(folderId) => {
					moveTo(movableIds, folderId)
					setMoveOpen(false)
					setSelectedIds(new Set())
				}}
			/>
			<FolderPickerModal
				open={duplicateOpen}
				title={`Duplicate ${selectedCount} data set${selectedCount === 1 ? "" : "s"}`}
				confirmLabel="Duplicate"
				folders={ownFolders}
				rootLabel="Not in a folder"
				initialTarget={
					ownFolders.some((f) => f.id === sharedFolder) ? sharedFolder : null
				}
				onCancel={() => setDuplicateOpen(false)}
				onConfirm={onDuplicate}
			/>
			{/* Floating trash can, bottom-right: what Move to trash fills. */}
			<DataTrashButton />
			<DataPreviewModal
				datasetId={openDatasetId}
				versionId={openVersionId}
				onClose={() => setOpenDatasetId(null)}
				// Only "Made from" opens another data set from inside the window.
				onOpenDataset={(id) => setOpened({ id, versionId: null }, "push")}
				onVersionChange={(versionId) => {
					if (opened) pick(opened.id, versionId)
				}}
			/>
		</>
	)
}

const DataTableRow = ({
	row,
	active,
	selected,
	dragIds,
	onToggle,
	onOpen,
}: {
	row: DataRow
	active: boolean
	selected: boolean
	dragIds: string[]
	onToggle: (shift: boolean) => void
	onOpen: () => void
}) => (
	<tr
		className={`cursor-pointer ${
			active
				? "vc-nav-active"
				: selected
					? "bg-brand-50 hover:bg-brand-100 dark:bg-brand-900/20 dark:hover:bg-brand-900/30"
					: "hover:bg-stone-50 dark:hover:bg-stone-700/40"
		}`}
		data-selected={selected || undefined}
		data-dataset-id={row.meta.id}
		draggable
		onDragStart={(e) => {
			e.dataTransfer.setData(
				DATASETS_DRAG_TYPE,
				encodeDatasetsDrag(dragIds)
			)
			e.dataTransfer.effectAllowed = "move"
		}}
		onClick={onOpen}
	>
		{/* The box's cell takes its own clicks: checking a row doesn't open it. */}
		<td className={`${TD} w-px`} onClick={(e) => e.stopPropagation()}>
			<input
				type="checkbox"
				checked={selected}
				onMouseDown={(e) => {
					// Keep shift-click from also selecting page text.
					if (e.shiftKey) e.preventDefault()
				}}
				onChange={(e) => onToggle((e.nativeEvent as MouseEvent).shiftKey)}
				aria-label={`Select ${row.meta.name}`}
				className="h-4 w-4 cursor-pointer"
			/>
		</td>
		<td className={`${TD} max-w-xs`}>
			<button
				type="button"
				className="block max-w-full truncate text-left font-medium vc-heading"
			>
				{row.meta.name}
			</button>
			{row.source && (
				<div className="truncate text-sm vc-muted">
					Made from {row.source.name}
				</div>
			)}
		</td>
		<td className={`${TD} whitespace-nowrap vc-text`}>
			{formatDate(row.createdAt)}
		</td>
		<td className={`${TD} whitespace-nowrap vc-text`}>
			{formatDate(row.updatedAt)}
		</td>
		<td className={`${TD} vc-text`}>
			{row.folderPath || <span className="vc-faint">—</span>}
		</td>
		<td className={`${TD} text-right whitespace-nowrap tabular-nums vc-text`}>
			{row.rows.toLocaleString()} × {row.columns.toLocaleString()}
		</td>
		<td className={`${TD} text-right whitespace-nowrap tabular-nums vc-text`}>
			{row.bytes === null ? (
				<span className="vc-faint">—</span>
			) : (
				formatBytes(row.bytes)
			)}
		</td>
	</tr>
)
