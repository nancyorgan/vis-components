import {
	useCallback,
	useDeferredValue,
	useEffect,
	useMemo,
	useState,
	type ReactNode,
} from "react"
import { useAtomValue } from "jotai"
import { useAtomCallback } from "jotai/utils"
import { sameFieldFilters, type FieldFilter } from "../../lib/columnFilter"
import {
	alignEditedRows,
	planEditedFields,
	rowsAfterRenames,
	rowsUnderFieldNames,
	type EditedCells,
	type FieldPlan,
} from "../../lib/datasetEdits"
import {
	filteredOutCount,
	gridFieldFilters,
	gridFromView,
	gridIssue,
	gridColumnOrigins,
	gridToCsv,
	withFieldFilters,
	type Grid,
} from "../../lib/editGrid"
import { resolveDatasetView } from "../../lib/resolveDatasetVersion"
import type { DatasetView } from "../../lib/types"
import {
	currentFieldOrderAtom,
	datasetIndexAtom,
	getDatasetBody,
} from "../../store/atoms"
import { useOfferNewDataToOtherVisuals } from "../../store/dataOffer"
import { parsePastedData } from "../../store/useCreateNewDataset"
import { currentRawDatasetViewAtom } from "../../store/useCurrentDatasetView"
import { EDIT_PLAN_OPTIONS, useSaveEditedData } from "../../store/useEditDataset"

import { Button } from "../../../../components/ui/Button"
import { Modal } from "../../../../components/ui/Modal"
import { EditDataGrid, GridHistoryButtons, useGridHistory } from "./EditDataGrid"

type Props = {
	open: boolean
	onClose: () => void
}

/** The data tray's Edit dialog: the version shown as a grid of cells the
 *  user changes in place (`EditDataGrid`), saved as hand-edited data — a
 *  new version of the data set that THIS visualization holds and draws
 *  (stored rows are never touched, and no other visualization changes).
 *  Column filters are saved as one more version on top, holding the rows
 *  they keep. After a hand edit is saved, the other visualizations on the
 *  data set that could take it are offered it (`store/dataOffer.ts`). The
 *  grid serializes to the same CSV text the dialog's text box used to hold,
 *  so the save path (`store/useEditDataset.ts`) is unchanged. */
export const EditDataModal = ({ open, onClose }: Props) => (
	<Modal
		open={open}
		onClose={onClose}
		title="Edit data"
		widthClass="max-w-5xl"
		tipDialog="edit-data"
	>
		{/* The Modal renders nothing while closed, so the form (and its draft
		 *  grid, undo history and errors) remounts fresh on every open. */}
		<EditDataForm onClose={onClose} />
	</Modal>
)

const EditDataForm = ({ onClose }: { onClose: () => void }) => {
	const view = useAtomValue(currentRawDatasetViewAtom)
	// The grid seeds ONCE from the view as the dialog opened (the Modal
	// remounts the form on every open), so a background refresh of the
	// data set can't wipe the edits in progress.
	// Columns sit where the visual has them (a drag under Fields or in the
	// tray); the save still writes the data set's own column order.
	const fieldOrder = useAtomValue(currentFieldOrderAtom)
	const [seedGrid] = useState(() =>
		view ? gridFromView(view, fieldOrder) : null
	)
	if (!view || !seedGrid) {
		return <div className="text-sm vc-muted">No data set is loaded.</div>
	}
	return (
		<EditDataBody
			view={view}
			seedGrid={seedGrid}
			shownOrder={fieldOrder}
			onClose={onClose}
		/>
	)
}

/** The grid, its change summary and the save. The editor's dialog edits
 *  the version the visualization shows; the library's Data tab passes
 *  `detached` and edits `view` without the editor (the save then adds a
 *  version no visualization holds and leaves the open one alone). `intro`
 *  replaces the explanatory line above the grid. `quietUntilEdited` (the
 *  Data tab) drops that line and keeps the editing chrome — Undo / Redo,
 *  the change summary, Save — out of sight until the first change: before
 *  it the footer is a one-line hint and Close.
 *
 *  A version that column filters made opens over the rows it was filtered
 *  FROM, with those filters set — so a filter can be loosened or taken off
 *  and the rows it removed come back. */
export const EditDataBody = (props: BodyProps) => {
	const source = useFilterSource(props.view, props.shownOrder ?? NO_ORDER)
	if (source.status === "loading")
		return <div className="text-sm vc-muted">Loading the data…</div>
	if (source.status === "ready")
		return (
			<EditDataInner
				{...props}
				view={source.view}
				seedGrid={source.grid}
				initialFilters={source.filters}
				reopened
			/>
		)
	return <EditDataInner {...props} initialFilters={NO_FILTERS} reopened={false} />
}

type BodyProps = {
	view: DatasetView
	seedGrid: Grid
	/** The visual's column order, for a grid this builds itself (a filtered
	 *  version reopened over its source). */
	shownOrder?: readonly string[]
	onClose: () => void
	detached?: boolean
	intro?: ReactNode
	closeLabel?: string
	quietUntilEdited?: boolean
}

const NO_FILTERS: FieldFilter[] = []
const NO_ORDER: readonly string[] = []

type FilterSource =
	| { status: "none" }
	| { status: "loading" }
	| { status: "ready"; view: DatasetView; grid: Grid; filters: FieldFilter[] }

/** When `view` is a version column filters made: the version it was
 *  filtered from (loaded — its rows may not be in memory) as a grid with
 *  those filters set. "none" for any other version, or when the source
 *  version no longer exists — the filtered rows are then edited as they
 *  are. Decided once, as the dialog opens. */
const useFilterSource = (
	view: DatasetView,
	shownOrder: readonly string[]
): FilterSource => {
	const datasetIndex = useAtomValue(datasetIndexAtom)
	const [plan] = useState(() => {
		const version = datasetIndex[view.id]?.versions.find(
			(v) => v.id === view.versionId
		)
		const filters = version?.transform?.filter
		return version?.editedFrom && filters && filters.length > 0
			? { sourceId: version.editedFrom, filters }
			: null
	})
	const loadVersion = useAtomCallback(
		useCallback(async (get, _set, datasetId: string, versionId: string) => {
			const body = await getDatasetBody(get, datasetId).catch(() => null)
			const found = resolveDatasetView(body ?? undefined, versionId)
			return found?.versionId === versionId ? found : undefined
		}, [])
	)
	const [state, setState] = useState<FilterSource>(
		plan ? { status: "loading" } : { status: "none" }
	)
	useEffect(() => {
		if (!plan) return
		let live = true
		void loadVersion(view.id, plan.sourceId).then((source) => {
			if (!live) return
			setState(
				source
					? {
							status: "ready",
							view: source,
							grid: withFieldFilters(
								gridFromView(source, shownOrder),
								plan.filters
							),
							filters: plan.filters,
						}
					: { status: "none" }
			)
		})
		return () => {
			live = false
		}
		// Once, for the version the dialog opened on.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])
	return state
}

const EditDataInner = ({
	view,
	seedGrid,
	onClose,
	detached = false,
	intro,
	closeLabel = "Cancel",
	quietUntilEdited = false,
	initialFilters,
	reopened,
}: BodyProps & {
	/** The filters the grid opened with (a filtered version reopened). */
	initialFilters: FieldFilter[]
	/** `view` is the version a filtered one was made from, not the one
	 *  shown: the save is made from it. */
	reopened: boolean
}) => {
	const history = useGridHistory(seedGrid)
	const seed = useMemo(() => gridToCsv(seedGrid), [seedGrid])
	// What the grid would save: the same CSV text the dialog's text box once
	// held, so the summary and the save path read it exactly as before.
	const issue = gridIssue(history.grid)
	const text = useMemo(
		() => (issue ? null : gridToCsv(history.grid)),
		[history.grid, issue]
	)
	// Which opened column each column of that text is, so a rename is
	// matched by column, not guessed from names.
	const origins = useMemo(
		() => gridColumnOrigins(history.grid, seedGrid),
		[history.grid, seedGrid]
	)
	// The columns' filters, saved as a version of their own.
	const filters = useMemo(() => gridFieldFilters(history.grid), [history.grid])
	const filteredOut = useMemo(() => filteredOutCount(history.grid), [history.grid])
	const filtersChanged = !sameFieldFilters(filters, initialFilters)
	const [submitError, setSubmitError] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)
	const saveEditedData = useSaveEditedData()
	const offerToOtherVisuals = useOfferNewDataToOtherVisuals()

	// The summary re-parses and re-aligns the whole table; deferring it keeps
	// editing a large one responsive.
	const deferredText = useDeferredValue(text)
	const deferredOrigins = useDeferredValue(origins)
	const preview = useMemo<EditPreview>(
		() =>
			issue
				? { kind: "error", error: issue }
				: deferredText === null
					? { kind: "unchanged" }
					: previewEdits(view, seed, deferredText, deferredOrigins),
		[view, seed, deferredText, deferredOrigins, issue]
	)

	const canSave =
		!busy &&
		text !== null &&
		(preview.kind === "changed" ||
			(preview.kind === "unchanged" && filtersChanged)) &&
		// The deferred summary lags the text; don't save a stale read.
		deferredText === text &&
		deferredOrigins === origins

	const onSave = async () => {
		if (!canSave || text === null) return
		setBusy(true)
		setSubmitError(null)
		const edited = preview.kind === "changed"
		const result = await saveEditedData(text, {
			...(detached || reopened ? { source: view } : {}),
			detached,
			filters,
			edited,
			unfilter: !edited && filters.length === 0 && filtersChanged,
			origins,
		})
		setBusy(false)
		if (!result.ok) {
			setSubmitError(result.error)
			return
		}
		onClose()
		// New data for this visualization: the other visualizations on the
		// data set that could take it are offered it. A filter (or taking
		// one off) is a function of the data, like a reshape: never offered.
		if (!detached && result.editedVersionId)
			offerToOtherVisuals({
				datasetId: result.datasetId,
				versionId: result.editedVersionId,
				kind: "edit",
			})
	}

	// The status line: the parse complaint, the change summary, or "No
	// changes yet."
	const summary =
		preview.kind === "error"
			? preview.error
			: preview.kind === "unchanged"
				? !filtersChanged
					? "No changes yet."
					: filters.length > 0
						? describeFilters(filters.length, filteredOut)
						: `Filters removed · all ${plural(seedGrid.rows.length, "row")} restored`
				: describeEdits(preview) +
					(filters.length > 0
						? ` · ${describeFilters(filters.length, filteredOut)}`
						: "")

	if (quietUntilEdited) {
		// Anything to undo or redo (a sort too), a filter moved, or a grid
		// the summary reads as changed or broken.
		const edited =
			history.canUndo ||
			history.canRedo ||
			filtersChanged ||
			preview.kind !== "unchanged"
		return (
			<div className="flex flex-col gap-3">
				<EditDataGrid
					grid={history.grid}
					seed={seedGrid}
					commit={history.commit}
					undo={history.undo}
					redo={history.redo}
					canUndo={history.canUndo}
					canRedo={history.canRedo}
					showHistory={false}
				/>
				{preview.kind === "error" && (
					<div role="status" className="vc-notice-error">
						{summary}
					</div>
				)}
				{submitError && <div className="vc-notice-error">{submitError}</div>}
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
					{edited ? (
						<>
							<GridHistoryButtons
								undo={history.undo}
								redo={history.redo}
								canUndo={history.canUndo}
								canRedo={history.canRedo}
							/>
							{preview.kind !== "error" && (
								<div role="status" className="min-w-0 text-sm vc-muted">
									{summary}
								</div>
							)}
						</>
					) : (
						<p className="min-w-0 text-sm vc-muted">
							Click a cell to edit. Edits are saved as a new version of this{" "}
							{detached ? "data set" : "visualization"}.
						</p>
					)}
					<div className="ml-auto flex gap-2">
						<Button compact onClick={onClose}>
							{closeLabel}
						</Button>
						{edited && (
							<Button compact onClick={() => void onSave()} disabled={!canSave}>
								Save new version
							</Button>
						)}
					</div>
				</div>
			</div>
		)
	}

	return (
		<div className="flex flex-col gap-3">
			{intro ?? (
				<div className="text-sm vc-muted">
					Edited cells will be highlighted in the table so that you can track
					what changed. Use a column&rsquo;s filter icon to remove rows.
					Double-click a column name to rename it.
				</div>
			)}
			<EditDataGrid
				grid={history.grid}
				seed={seedGrid}
				commit={history.commit}
				undo={history.undo}
				redo={history.redo}
				canUndo={history.canUndo}
				canRedo={history.canRedo}
			/>
			<div
				role="status"
				className={
					preview.kind === "error"
						? "vc-notice-error"
						: "text-sm vc-muted"
				}
			>
				{summary}
			</div>
			{/* Where the save lands. The anchor keeps the dialog's helper tip
			 *  ("edit-data-name", once on the name box) where it explains the
			 *  same thing. */}
			<div className="text-sm vc-muted" data-tip="edit-data-name">
				{detached
					? "Saving adds a new version to this data set."
					: "Saving adds a new version to this visualization."}
			</div>
			{submitError && (
				<div className="vc-notice-error">
					{submitError}
				</div>
			)}
			<div className="flex justify-end gap-2">
				<Button compact onClick={onClose}>
					{closeLabel}
				</Button>
				<Button compact onClick={() => void onSave()} disabled={!canSave}>
					Save new version
				</Button>
			</div>
		</div>
	)
}

type EditPreview =
	| { kind: "unchanged" }
	| { kind: "error"; error: string }
	| {
			kind: "changed"
			rows: number
			columns: number
			plan: FieldPlan
			cells: EditedCells
	  }

/** What the text would save as, against the version shown: the parse
 *  complaint, "unchanged", or the counts the summary line reads out. */
const previewEdits = (
	view: DatasetView,
	seed: string,
	text: string,
	origins: ReadonlyArray<string | null>
): EditPreview => {
	if (text.trim() === seed.trim()) return { kind: "unchanged" }
	try {
		const parsed = parsePastedData(text)
		const plan = planEditedFields(view.fields, parsed.fields, EDIT_PLAN_OPTIONS, origins)
		const names = plan.fields
			.filter((f) => plan.headerOf[f.name] !== undefined)
			.map((f) => f.name)
		const cells = alignEditedRows(
			rowsAfterRenames(plan, view.rows),
			rowsUnderFieldNames(plan, parsed.rows),
			names
		)
		return {
			kind: "changed",
			rows: parsed.rows.length,
			columns: parsed.fields.length,
			plan,
			cells,
		}
	} catch (error) {
		return {
			kind: "error",
			error:
				error instanceof Error ? error.message : "Couldn't parse the edited data",
		}
	}
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`

const describeFilters = (filters: number, rowsOut: number): string =>
	`${plural(filters, "filter")} ${filters === 1 ? "removes" : "remove"} ${plural(rowsOut, "row")}`

const describeEdits = (p: Extract<EditPreview, { kind: "changed" }>): string => {
	const parts = [plural(p.rows, "row"), plural(p.columns, "column")]
	if (p.cells.changedCellCount > 0)
		parts.push(`${plural(p.cells.changedCellCount, "cell")} changed`)
	if (p.cells.addedRowCount > 0)
		parts.push(`${plural(p.cells.addedRowCount, "row")} added`)
	if (p.cells.removedRowCount > 0)
		parts.push(`${plural(p.cells.removedRowCount, "row")} removed`)
	if (p.plan.added.length > 0) parts.push(`added: ${p.plan.added.join(", ")}`)
	if (p.plan.dropped.length > 0) parts.push(`dropped: ${p.plan.dropped.join(", ")}`)
	if (p.plan.renames.length > 0)
		parts.push(
			`renamed: ${p.plan.renames.map((r) => `${r.from} → ${r.to}`).join(", ")}`
		)
	if (parts.length === 2) parts.push("no cells changed")
	return parts.join(" · ")
}
