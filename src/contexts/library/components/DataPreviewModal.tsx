import { useEffect, useId, useMemo, useRef, useState } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { useAtom, useAtomValue } from "jotai"
import { Button } from "../../../components/ui/Button"
import { DisclosureChevron } from "../../../components/ui/Chevron"
import { GatedMenuItem, NO_TEMPLATES_REASON } from "../../../components/ui/GatedMenuItem"
import { IconButton } from "../../../components/ui/IconButton"
import {
	MENU_HINT,
	MENU_ITEM,
	MENU_ITEM_DIVIDED,
	MENU_ITEM_UNAVAILABLE,
	MENU_ITEM_UNAVAILABLE_DIVIDED,
	MENU_PANEL,
	MENU_TITLE,
	MENU_TITLE_DANGER,
} from "../../../components/ui/menuStyles"
import { Modal } from "../../../components/ui/Modal"
import { Select } from "../../../components/ui/Select"
import { useSplitMenu } from "../../../components/ui/useSplitMenu"
import { combine as c } from "../../../lib/cls"
import {
	DatasetNameEditor,
	type DatasetNameEditorHandle,
} from "../../chartBuilder/components/DatasetNameEditor"
import { EditDataBody } from "../../chartBuilder/components/drawer/EditDataModal"
import { downloadDatasetCsv } from "../../chartBuilder/lib/downloadDataset"
import { gridFromView } from "../../chartBuilder/lib/editGrid"
import {
	newVisualSearch,
	type NewVisualSearch,
} from "../../chartBuilder/lib/newVisualSearch"
import {
	resolveDatasetView,
	resolveDatasetViewFromMeta,
} from "../../chartBuilder/lib/resolveDatasetVersion"
import { getStorageAdapter } from "../../chartBuilder/lib/storage/registry"
import type { DatasetMeta, DatasetView, Visual } from "../../chartBuilder/lib/types"
import { versionLabel } from "../../chartBuilder/lib/versionLabel"
import { isTemplate, isTrashed } from "../../chartBuilder/lib/visualTrash"
import {
	dataFoldersAtom,
	datasetIndexAtom,
	liveVisualsAtom,
	loadedDatasetsAtom,
	visualsAtom,
} from "../../chartBuilder/store/atoms"
import {
	folderByDataset,
	formatBytes,
	moveDatasetsToFolder,
	sourceIds,
} from "../lib/dataLineage"
import { folderTreeOrder } from "../lib/folderOrder"
import { isStockDataFolder } from "../lib/stockDataFolder"
import { isDataTrashFolder } from "../lib/dataTrash"
import { editorDraftDatasetId } from "../lib/editorDraftUse"
import { useMoveDatasetsToTrash } from "../hooks/useDatasetActions"
import { useDataFoldersView, useDatasetUseCounts } from "../hooks/useDataFoldersView"
import { editorDraftRefAtom, useDatasetVersionUsage } from "../hooks/useVersionUsage"
import { NewVisualDetailsModal } from "./NewVisualDetailsModal"
import { TemplatePickerModal } from "./TemplatePickerModal"
import {
	TEXT_ACTION,
	VersionCleanupNotice,
	VersionUsageLines,
	useVersionCleanup,
} from "./VersionUsage"

/** A data set opened from the Data tab: its rows as a spreadsheet to scan
 *  and sort, and to edit — saving adds a new version to the data set that
 *  no visualization holds (the Edit data dialog's save, `detached`: no
 *  visualization changes; the editor's pickers can add it to one).
 *
 *  Laid out to stay quiet until asked:
 *   - the header: the name (click to rename — `DatasetNameEditor`, as in the
 *     editor's Upload data panel — except a stock data set's, which is the
 *     app's) with its size beside it; Download CSV, New visualization (the
 *     one filled button — a split button whose arrow offers "Combine with
 *     a template": the template picker, then the header's name-and-folder
 *     step, each laid over this window),
 *     More, and close. More holds Rename… and the
 *     destructive actions — deleting versions nothing holds
 *     (`VersionUsage`), and Move data set to trash once nothing draws from
 *     it — each disabled with its reason when it can't run;
 *   - a delete's question, under the header;
 *   - the version shown, the folder and what the data set was made from,
 *     then who uses the version (thumbnail cards);
 *   - the grid, whose Undo / Redo, change summary and Save appear with the
 *     first change (`quietUntilEdited`). */
export const DataPreviewModal = ({
	datasetId,
	versionId = null,
	onClose,
	onOpenDataset,
	onVersionChange,
}: {
	datasetId: string | null
	/** The version to open on (null = the latest). */
	versionId?: string | null
	onClose: () => void
	onOpenDataset: (id: string) => void
	/** The picker chose another version: the owner may keep it (the Data
	 *  tab's URL does) and hand it back as `versionId`. */
	onVersionChange?: (versionId: string) => void
}) => {
	const datasets = useAtomValue(datasetIndexAtom)
	const meta = datasetId ? datasets[datasetId] : undefined
	// "Combine with a template" lays its two dialogs — the template picker,
	// then the name-and-folder step — OVER this window (which may hold
	// unsaved edits), and every open Modal hears Escape: while either is up,
	// Escape is that dialog's alone, so cancelling it lands back here.
	const [templateStart, setTemplateStart] = useState<TemplateStart>(null)
	return (
		<Modal
			open={meta !== undefined}
			onClose={templateStart !== null ? ignoreClose : onClose}
			// No title bar: the panel's own header carries the name, the
			// actions and the close button, and names the dialog.
			aria-label={meta?.name}
			widthClass="max-w-6xl"
		>
			{meta && (
				<DataPreview
					// A fresh panel per data set: version pick, edits and all.
					// Another version asked for on the same data set is adopted
					// in place (below), so the picker keeps focus.
					key={meta.id}
					meta={meta}
					initialVersionId={versionId}
					onClose={onClose}
					onOpenDataset={onOpenDataset}
					onVersionChange={onVersionChange}
					templateStart={templateStart}
					setTemplateStart={setTemplateStart}
				/>
			)}
		</Modal>
	)
}

const ignoreClose = () => {}

/** Where "Combine with a template" stands: not started (null), choosing
 *  the template, or — with one chosen — naming the visualization and
 *  picking its folder. The same order as the header's "New from
 *  template…". */
type TemplateStart = null | "picking" | { templateId: string }

/** Whether the data set sits on the stock shelf (`lib/stockDataFolder.ts`):
 *  the app's, so it stays there and keeps its name. */
const useOnStockShelf = (datasetId: string): boolean =>
	isStockDataFolder({
		id: folderByDataset(useDataFoldersView()).get(datasetId)?.id ?? "",
	})

/** One item of the More menu: a destructive one reads in the danger color;
 *  one that can't run now (`reason`) stays listed, disabled, with the
 *  reason as its second line. */
type MoreMenuEntry = {
	key: string
	label: string
	reason: string | null
	danger: boolean
	onSelect: () => void
}

const MoreMenuItem = ({
	entry,
	divided,
	onChosen,
}: {
	entry: MoreMenuEntry
	/** The first item of a group after the first: a hairline above it. */
	divided: boolean
	onChosen: () => void
}) => {
	const labelId = useId()
	const reasonId = useId()
	const unavailable = entry.reason !== null
	return (
		<button
			type="button"
			role="menuitem"
			// Focusable while unavailable, so the reason can be read.
			aria-disabled={unavailable || undefined}
			aria-labelledby={labelId}
			aria-describedby={unavailable ? reasonId : undefined}
			className={
				unavailable
					? divided
						? MENU_ITEM_UNAVAILABLE_DIVIDED
						: MENU_ITEM_UNAVAILABLE
					: divided
						? MENU_ITEM_DIVIDED
						: MENU_ITEM
			}
			onClick={() => {
				if (unavailable) return
				onChosen()
				entry.onSelect()
			}}
		>
			<div
				id={labelId}
				className={c(entry.danger ? MENU_TITLE_DANGER : MENU_TITLE, unavailable && "opacity-60")}
			>
				{entry.label}
			</div>
			{unavailable && (
				<div id={reasonId} className={MENU_HINT}>
					{entry.reason}
				</div>
			)}
		</button>
	)
}

/** The header's More: a dropdown in the split-button menus' look
 *  (`menuStyles`, `useSplitMenu`). Groups are split by a hairline; empty
 *  groups are dropped, and with nothing to offer there is no button. */
const MoreMenu = ({ groups }: { groups: MoreMenuEntry[][] }) => {
	const { open, setOpen, ref, onKeyDown } = useSplitMenu()
	const shown = groups.filter((group) => group.length > 0)
	if (shown.length === 0) return null
	return (
		// eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape-to-close for the menu below; the interactive elements are the buttons inside
		<div className="relative" ref={ref} onKeyDown={onKeyDown}>
			<button
				type="button"
				className={TEXT_ACTION}
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={() => setOpen((v) => !v)}
			>
				More
				<DisclosureChevron open={open} />
			</button>
			{open && (
				<div className={MENU_PANEL} role="menu">
					{shown.map((group, g) =>
						group.map((entry, i) => (
							<MoreMenuItem
								key={entry.key}
								entry={entry}
								divided={g > 0 && i === 0}
								onChosen={() => setOpen(false)}
							/>
						))
					)}
				</div>
			)}
		</div>
	)
}

/** The header's New visualization: a split button in the app header's own
 *  look. The main segment opens an empty editor on this data set at the
 *  version shown; the arrow's menu holds "Combine with a template",
 *  unavailable (faded, its second line saying why, but still reachable by
 *  keyboard: `aria-disabled`) until a template exists. */
const NewVisualizationButton = ({
	search,
	hasTemplates,
	onUseTemplate,
}: {
	search: NewVisualSearch
	hasTemplates: boolean
	onUseTemplate: () => void
}) => {
	const { open, setOpen, ref, onKeyDown } = useSplitMenu()
	return (
		// eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape-to-close for the menu below; the interactive elements are the buttons inside
		<div className="relative" ref={ref} onKeyDown={onKeyDown}>
			<div className="flex">
				<Link to="/editor/new" search={search}>
					<Button compact className="rounded-r-none whitespace-nowrap">
						New visualization
					</Button>
				</Link>
				<Button
					compact
					className="rounded-l-none border-l border-l-white/30 px-2"
					onClick={() => setOpen((v) => !v)}
					aria-label="More ways to start"
					title="More ways to start"
					aria-haspopup="menu"
					aria-expanded={open}
				>
					<DisclosureChevron open={open} />
				</Button>
			</div>
			{open && (
				<div className={MENU_PANEL} role="menu">
					<GatedMenuItem
						title="Combine with a template"
						hint="Start from a saved design, matched to this data."
						unavailableReason={hasTemplates ? null : NO_TEMPLATES_REASON}
						onSelect={() => {
							setOpen(false)
							// Focus goes to the arrow before the picker opens, so
							// cancelling the picker — or the name step after it —
							// hands it back there (the menu item itself is gone by
							// then).
							ref.current
								?.querySelector<HTMLElement>("[aria-haspopup=menu]")
								?.focus()
							onUseTemplate()
						}}
					/>
				</div>
			)}
		</div>
	)
}

/** Why a data set can't go to the trash, for one `datasetUseCounts` says is
 *  used (null = nothing uses it): a visualization draws from it — the
 *  Trash's too — or the editor's unsaved draft has it bound
 *  (`editorDraftUse`). */
const trashBlock = (
	users: readonly Pick<Visual, "deletedAt">[],
	inEditor: boolean
): string | null => {
	const live = users.filter((v) => !isTrashed(v)).length
	const trashed = users.length - live
	if (live > 0)
		return live === 1
			? "A visualization uses this data set."
			: `${live} visualizations use this data set.`
	if (trashed > 0)
		return trashed === 1
			? "A visualization in the Trash uses this data set."
			: `${trashed} visualizations in the Trash use this data set.`
	if (inEditor) return "The editor is using this data set."
	return null
}

/** The outcome of the last fetch, tagged with the version it was for;
 *  `rows: null` = it failed. Anything for another version reads as
 *  "still loading". */
type RowsState = {
	key: string
	rows: Array<Record<string, string>> | null
} | null

/** The view of one version: from a body already in memory, else that one
 *  version's rows fetched for this panel (and not kept past it). */
const useVersionView = (
	meta: DatasetMeta,
	versionId: string
): { view: DatasetView | undefined; failed: boolean } => {
	const whole = useAtomValue(loadedDatasetsAtom)[meta.id]
	const [state, setState] = useState<RowsState>(null)
	const key = `${meta.id}:${versionId}`
	const needFetch = whole === undefined
	const datasetId = meta.id
	useEffect(() => {
		if (!needFetch) return
		let cancelled = false
		const adapter = getStorageAdapter()
		const load = async () =>
			(await adapter.loadDatasetVersion(datasetId, versionId)) ??
			(await adapter.loadDataset(datasetId))?.versions.find(
				(v) => v.id === versionId
			)?.rows ??
			null
		load()
			.then((rows) => {
				if (!cancelled) setState({ key, rows })
			})
			.catch(() => {
				if (!cancelled) setState({ key, rows: null })
			})
		return () => {
			cancelled = true
		}
	}, [needFetch, datasetId, versionId, key])

	const view = useMemo(() => {
		if (whole) return resolveDatasetView(whole, versionId)
		if (state?.key !== key || state.rows === null) return undefined
		return resolveDatasetViewFromMeta(meta, state.rows, versionId)
	}, [whole, state, key, meta, versionId])
	return { view, failed: !whole && state?.key === key && state.rows === null }
}

/** The spreadsheet for one version. Its grid seeds ONCE per mount (keyed by
 *  version above), so a background refresh of the data set can't wipe the
 *  edits in progress. */
const PreviewGrid = ({
	view,
	onClose,
}: {
	view: DatasetView
	onClose: () => void
}) => {
	const [seedGrid] = useState(() => gridFromView(view))
	return (
		<EditDataBody
			view={view}
			seedGrid={seedGrid}
			onClose={onClose}
			detached
			closeLabel="Close"
			quietUntilEdited
		/>
	)
}

const DataPreview = ({
	meta,
	initialVersionId,
	onClose,
	onOpenDataset,
	onVersionChange,
	templateStart,
	setTemplateStart,
}: {
	meta: DatasetMeta
	initialVersionId: string | null
	onClose: () => void
	onOpenDataset: (id: string) => void
	onVersionChange?: (versionId: string) => void
	/** How far "Combine with a template" has got (held by the window so it
	 *  can sit out Escape while one of its dialogs is up). */
	templateStart: TemplateStart
	setTemplateStart: (next: TemplateStart) => void
}) => {
	const datasets = useAtomValue(datasetIndexAtom)
	const visuals = useAtomValue(visualsAtom)
	const editorDraft = useAtomValue(editorDraftRefAtom)
	// The picker offers the user's folders; the stock shelf is where a stock
	// data set sits until it is filed in one of them.
	const [storedFolders, setFolders] = useAtom(dataFoldersAtom)
	const folders = storedFolders.filter((f) => !isDataTrashFolder(f))
	const onStockShelf = useOnStockShelf(meta.id)
	const [pickedVersionId, setVersionId] = useState(
		initialVersionId ?? meta.latestVersionId
	)
	// The owner asked for another version (a version row of the rail, the
	// URL on Back): show it.
	const [askedVersionId, setAskedVersionId] = useState(initialVersionId)
	if (askedVersionId !== initialVersionId) {
		setAskedVersionId(initialVersionId)
		setVersionId(initialVersionId ?? meta.latestVersionId)
	}
	// A version deleted elsewhere while this is open falls back to the latest.
	const versionId = meta.versions.some((v) => v.id === pickedVersionId)
		? pickedVersionId
		: meta.latestVersionId
	const { view, failed } = useVersionView(meta, versionId)

	const version = meta.versions.find((v) => v.id === versionId)
	// A version copied from another data set reads `from “<its name>”`, as
	// in the editor's version badge.
	const datasetName = (id: string) => datasets[id]?.name
	const sourceId = useMemo(
		() => sourceIds(datasets).get(meta.id),
		[datasets, meta.id]
	)
	const source = sourceId ? datasets[sourceId] : undefined
	const folderId = folderByDataset(folders).get(meta.id)?.id ?? null
	// Who holds each version — named for the version shown — and what may be
	// deleted for good (`lib/versionUsage.ts`).
	const { usage, ready: usageReady } = useDatasetVersionUsage(meta)
	// Free to trash by the Data tab's one test (`datasetUseCounts`): every
	// visual on the data set counts, whatever versions its own list holds,
	// and so does the editor's draft when it is unsaved. Until the visuals
	// list is authoritative the move refuses (`useMoveDatasetsToTrash`), so
	// the item waits too.
	const useCounts = useDatasetUseCounts()
	const moveDatasetsToTrash = useMoveDatasetsToTrash()
	const trashReason = !usageReady
		? "Checking which visualizations use it…"
		: useCounts.has(meta.id)
			? trashBlock(
					visuals.filter((v) => v.datasetId === meta.id),
					editorDraftDatasetId(editorDraft, visuals) === meta.id
				)
			: null
	const cleanup = useVersionCleanup({
		meta,
		versionId,
		usage,
		ready: usageReady,
	})
	const nameEditor = useRef<DatasetNameEditorHandle>(null)
	const versionSelectId = useId()
	const folderSelectId = useId()
	// "New visualization" starts on the version shown, with or without a
	// template: the data set and that version ride the route
	// (`newVisualSearch`, which leaves the version off when a new visual
	// draws it anyway).
	const startSearch = newVisualSearch({ dataset: meta, versionId })
	const hasTemplates = useAtomValue(liveVisualsAtom).some((v) => isTemplate(v))
	const navigate = useNavigate()
	// The picker answers WHICH template; the name + folder step follows, as
	// in the header (`NewVisualDetailsModal`, the header's own). Cancelling
	// either lands back on this window.
	const pickedTemplateId =
		templateStart !== null && templateStart !== "picking"
			? templateStart.templateId
			: null
	const onTemplateStart = (folderId: string | null, name: string | null) => {
		if (pickedTemplateId === null) return
		setTemplateStart(null)
		void navigate({
			to: "/editor/new",
			search: newVisualSearch({
				templateId: pickedTemplateId,
				dataset: meta,
				versionId,
				folderId,
				name,
			}),
		})
	}
	// A window that goes away under the dialogs takes them with it.
	useEffect(() => () => setTemplateStart(null), [setTemplateStart])
	// As the Version picker writes the version shown.
	const shownVersionNumber = meta.versions.findIndex((v) => v.id === versionId) + 1

	const facts = [
		version &&
			`${version.rowCount.toLocaleString()} rows × ${(version.fields ?? meta.fields).length.toLocaleString()} columns`,
		version?.byteSize !== undefined && formatBytes(version.byteSize),
	].filter(Boolean)

	// Restorable from the Data tab's trash, so no confirmation. The move
	// checks again against the store as it is now.
	const onTrash = () => {
		if (moveDatasetsToTrash([meta.id]).length > 0) onClose()
	}

	const menuGroups: MoreMenuEntry[][] = [
		// A stock data set keeps its name.
		onStockShelf
			? []
			: [
					{
						key: "rename",
						label: "Rename…",
						reason: null,
						danger: false,
						onSelect: () => nameEditor.current?.startEditing(),
					},
				],
		[
			...cleanup.actions.map((a) => ({ ...a, danger: true })),
			// Only a data set no visualization draws from can be trashed.
			{
				key: "trash",
				label: "Move data set to trash",
				reason: trashReason,
				danger: true,
				onSelect: onTrash,
			},
		],
	]

	const showVersionPicker = meta.versions.length > 1
	// A stock data set stays on its shelf: nothing to pick.
	const showFolderPicker = folders.length > 0 && !onStockShelf

	return (
		<div className="flex min-w-0 flex-col gap-3">
			{/* The header, in place of a title bar (the body's padding pulled
			 *  back so its hairline runs edge to edge): name and facts, the
			 *  actions, the close ×. Narrow, it wraps — the name, facts and ×
			 *  on the first line, the actions on the next (`order`). */}
			<div className="-mx-4 -mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-stone-200 px-4 py-3 dark:border-stone-700">
				<div className="order-1 flex min-w-0 flex-1 basis-64 flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
					<div className="max-w-full min-w-0">
						{onStockShelf ? (
							<span className="font-medium vc-heading">{meta.name}</span>
						) : (
							<DatasetNameEditor
								ref={nameEditor}
								id={meta.id}
								name={meta.name}
								heading
							/>
						)}
					</div>
					{facts.length > 0 && <span className="vc-muted">{facts.join(" · ")}</span>}
				</div>
				<div className="order-3 ml-auto flex flex-wrap items-center justify-end gap-2 sm:order-2">
					{view && (
						<button
							type="button"
							className={TEXT_ACTION}
							onClick={() =>
								void downloadDatasetCsv(view, {
									imported: version?.editedFrom === undefined,
								})
							}
						>
							Download CSV
						</button>
					)}
					<NewVisualizationButton
						search={startSearch}
						hasTemplates={hasTemplates}
						onUseTemplate={() => setTemplateStart("picking")}
					/>
					<MoreMenu groups={menuGroups} />
				</div>
				<IconButton
					title="Close"
					className="order-2 -mr-1 flex h-7 w-7 shrink-0 items-center justify-center sm:order-3"
					onClick={onClose}
				>
					<svg
						viewBox="0 0 16 16"
						width={12}
						height={12}
						aria-hidden="true"
						fill="none"
						stroke="currentColor"
						strokeWidth={1.75}
						strokeLinecap="round"
					>
						<path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
					</svg>
				</IconButton>
			</div>
			<TemplatePickerModal
				open={templateStart === "picking"}
				onClose={() => setTemplateStart(null)}
				onPick={(templateId) => setTemplateStart({ templateId })}
				forDataset={
					version && meta.versions.length > 1
						? `${meta.name} · ${versionLabel(version, {
								number: shownVersionNumber,
								datasetName,
								latest: version.id === meta.latestVersionId,
							})}`
						: meta.name
				}
			/>
			<NewVisualDetailsModal
				open={pickedTemplateId !== null}
				templateId={pickedTemplateId}
				// The root: the folder browsed on the Data tab is a data
				// folder, not one a visualization can be filed in (the
				// header's own default comes to the root here too).
				defaultFolderId={null}
				onCancel={() => setTemplateStart(null)}
				onConfirm={onTemplateStart}
			/>
			<VersionCleanupNotice cleanup={cleanup} />
			{(showVersionPicker || showFolderPicker || source) && (
				<div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
					{showVersionPicker && (
						<div className="flex max-w-full min-w-0 items-center gap-2">
							<label htmlFor={versionSelectId} className="shrink-0 vc-text">
								Version
							</label>
							<Select
								id={versionSelectId}
								value={versionId}
								onChange={(e) => {
									setVersionId(e.target.value)
									onVersionChange?.(e.target.value)
								}}
								className="w-72"
							>
								{[...meta.versions].reverse().map((v, i) => (
									<option key={v.id} value={v.id}>
										{versionLabel(v, {
											number: meta.versions.length - i,
											datasetName,
											latest: v.id === meta.latestVersionId,
										})}
									</option>
								))}
							</Select>
						</div>
					)}
					{showFolderPicker && (
						<div className="flex max-w-full min-w-0 items-center gap-2">
							<label htmlFor={folderSelectId} className="shrink-0 vc-text">
								Folder
							</label>
							<Select
								id={folderSelectId}
								value={folderId ?? ""}
								onChange={(e) =>
									void setFolders((prev) =>
										moveDatasetsToFolder(prev, [meta.id], e.target.value || null)
									)
								}
								className="w-48"
							>
								<option value="">Not in a folder</option>
								{folderTreeOrder(folders).map(({ folder, depth }) => (
									<option key={folder.id} value={folder.id}>
										{"  ".repeat(depth)}
										{folder.name}
									</option>
								))}
							</Select>
						</div>
					)}
					{source && (
						<span className="vc-muted">
							Made from{" "}
							<button
								type="button"
								className="underline hover:text-stone-900 dark:hover:text-white"
								onClick={() => onOpenDataset(source.id)}
							>
								{source.name}
							</button>
						</span>
					)}
				</div>
			)}
			<VersionUsageLines usage={usage} versionId={versionId} ready={usageReady} />
			{view ? (
				<PreviewGrid key={view.versionId} view={view} onClose={onClose} />
			) : (
				<div className="py-16 text-center text-sm vc-muted">
					{failed
						? "Couldn't load this data set. Check your connection and try again."
						: "Loading data…"}
				</div>
			)}
		</div>
	)
}
