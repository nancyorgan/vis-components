import { useMemo, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import { useAtomValue } from "jotai"
import { planLibraryPick, type LibraryVersionRef } from "../lib/libraryImport"
import { versionLabel } from "../lib/versionLabel"
import { visualVersionId } from "../lib/visualDataVersions"
import {
	currentDatasetIdAtom,
	currentDrawnVersionIdAtom,
	currentVisualVersionIdsAtom,
	datasetIndexAtom,
	templatePendingAtom,
} from "../store/atoms"
import { useAddLibraryData } from "../store/addLibraryData"
import { useOfferNewDataToOtherVisuals } from "../store/dataOffer"
import { useSaveVisual } from "../store/saveVisual"
import {
	useAddDataVersionsToVisual,
	type AddDataVersionsResult,
} from "../store/visualDataVersionActions"
import {
	useDataFoldersView,
	useListedDatasets,
} from "../../library/hooks/useDataFoldersView"

import { Button } from "../../../components/ui/Button"
import { Checkbox } from "../../../components/ui/Checkbox"
import { Modal } from "../../../components/ui/Modal"
import {
	LibraryDataTree,
	LibraryPickOutcome,
	libraryPickFacts,
	planIsIncompatible,
} from "./LibraryDataPicker"
import { formatVersionTime } from "./versionTime"

export { formatVersionTime }

const ADD_ERROR: Record<
	Extract<AddDataVersionsResult, { ok: false }>["reason"],
	string
> = {
	"no-data": "This data set hasn't loaded yet. Try again in a moment.",
	unknown: "Those versions are no longer stored for this data set.",
}

/** "Add from the data library": the data the user has stored, offered to
 *  the OPEN visual in two parts.
 *
 *  - This visualization's data (only while a data set is bound): versions of
 *    the chart's own data set that the visual doesn't hold — ones it
 *    removed, edits made in the Data tab, data another visualization added —
 *    labelled the way the Data tab's rail labels them (what made it, else the
 *    file name) with the date and note, and no version number: numbers count
 *    within a visual's own list. Checked ones join its list
 *    (`useAddDataVersionsToVisual`); nothing is copied or stored, and columns
 *    aren't re-checked (same data set).
 *  - The whole library (the whole dialog while no data set is bound): every
 *    data set the Data tab lists, the bound one left out, as the Data tab's
 *    rail shows them — a collapsible tree of the user's data folders, the
 *    stock shelf as the last folder, then "Not in a folder"
 *    (`LibraryDataTree`) — searchable by name. One
 *    thing is picked at a time: a data set (its latest version) or, under an
 *    opened data set, one of its versions. Its size and what picking it does
 *    are shown before the user confirms (`planLibraryPick`): with no data
 *    set bound the visual binds to it (the button reads "Use this data");
 *    otherwise it joins the way an uploaded file does (`useAddLibraryData`)
 *    — or, when its columns don't fit, the reason and "Start a new
 *    visualization with it", which saves the open visual and opens a new one
 *    on it (offered quietly for data that fits, too).
 *
 *  A pick in one part clears the other, so the footer's Add acts on one.
 *  Opened from the version badge and from the sidebar upload button's menu,
 *  each with its own instance. */
export const AddFromDataLibraryModal = ({
	open,
	onClose,
}: {
	open: boolean
	onClose: () => void
}) => (
	<Modal
		open={open}
		onClose={onClose}
		title="Add from the data library"
		widthClass="max-w-xl"
	>
		{/* The Modal renders nothing while closed, so the picks start clear on
		 *  every open. */}
		<AddFromDataLibraryForm onClose={onClose} />
	</Modal>
)

const AddFromDataLibraryForm = ({ onClose }: { onClose: () => void }) => {
	const datasetId = useAtomValue(currentDatasetIdAtom)
	const index = useAtomValue(datasetIndexAtom)
	const held = useAtomValue(currentVisualVersionIdsAtom)
	const drawnId = useAtomValue(currentDrawnVersionIdAtom)
	const templatePending = useAtomValue(templatePendingAtom)
	const listed = useListedDatasets()
	const folders = useDataFoldersView()
	const add = useAddDataVersionsToVisual()
	const addLibraryData = useAddLibraryData()
	const saveVisual = useSaveVisual()
	const navigate = useNavigate()
	const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set())
	const [pick, setPick] = useState<LibraryVersionRef | null>(null)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	// Bound = a data set the index knows; a dangling id reads as none, so a
	// pick binds the visual to the data set picked.
	const meta = datasetId ? index[datasetId] : undefined
	const datasetName = (id: string) => index[id]?.name
	const heldSet = new Set(held)
	// Data set order (oldest first) is the order they join the list in;
	// shown newest first, like the version badge.
	const unheld = meta ? meta.versions.filter((v) => !heldSet.has(v.id)) : []
	const checkedIds = unheld.filter((v) => checked.has(v.id)).map((v) => v.id)

	const hasAny = useMemo(
		() => Object.keys(listed).some((id) => id !== meta?.id),
		[listed, meta?.id]
	)
	// A pick whose data set or version went away meanwhile is no pick.
	const pickMeta = pick ? listed[pick.datasetId] : undefined
	const livePick =
		pick && pickMeta?.versions.some((v) => v.id === pick.versionId) ? pick : null
	const plan = useMemo(
		() =>
			livePick && pickMeta
				? planLibraryPick(meta, pickMeta, livePick.versionId, drawnId, held)
				: null,
		[livePick, pickMeta, meta, drawnId, held]
	)
	const incompatible = planIsIncompatible(plan)
	// "Start a new visualization with it" is offered for data a bound
	// visual could take too, quietly; with nothing bound, the pick IS the
	// start of this one.
	const canStartNew = meta !== undefined && plan !== null && plan.kind !== "same"

	const offerToOtherVisuals = useOfferNewDataToOtherVisuals()
	const onAdd = async () => {
		setError(null)
		if (livePick) {
			setBusy(true)
			const result = await addLibraryData(livePick)
			setBusy(false)
			if (!result.ok) {
				setError(result.error)
				return
			}
			onClose()
			// Library data added to this visualization is new data for its
			// family: the other visualizations that could take it are offered
			// it (`store/dataOffer.ts`), once this dialog has closed. A pick
			// that BOUND an empty editor added nothing to an existing family.
			if (result.how !== "bound")
				offerToOtherVisuals({
					datasetId: result.datasetId,
					versionId: result.importedVersionId,
					kind: "import",
					fromVersionId: result.fromVersionId,
				})
			return
		}
		const last = checkedIds.at(-1)
		if (!last) return
		// Draw the last one added, so the chart shows what was just picked.
		const result = add(checkedIds, last)
		if (!result.ok) {
			setError(ADD_ERROR[result.reason])
			return
		}
		onClose()
	}

	const startNewVisualization = async () => {
		if (!livePick || !pickMeta) return
		setError(null)
		setBusy(true)
		try {
			// The open visual is kept, as the Add data dialog's "Start a new
			// visualization" keeps it.
			await saveVisual()
		} catch {
			setBusy(false)
			setError("Couldn't save this visualization. Check your connection and try again.")
			return
		}
		// The version rides the route unless it is what a new visual (no
		// list of its own) draws anyway, as the Data tab's preview does.
		const search =
			livePick.versionId === visualVersionId({}, pickMeta)
				? { datasetId: pickMeta.id }
				: { datasetId: pickMeta.id, versionId: livePick.versionId }
		onClose()
		await navigate({ to: "/editor/new", search })
	}

	const nothingPicked = checkedIds.length === 0 && livePick === null
	// No Add at all when neither part offers anything.
	const anythingToPick = unheld.length > 0 || hasAny

	return (
		<div className="flex flex-col gap-4">
			{meta && (
				<section className="flex flex-col gap-2">
					<h3 className="vc-group-header">This visualization&rsquo;s data</h3>
					{unheld.length === 0 ? (
						<div className="text-sm vc-faint">
							This visualization already holds all the data stored for &ldquo;
							{meta.name}&rdquo;.
						</div>
					) : (
						<>
							<div className="text-sm vc-muted">
								Data stored for &ldquo;{meta.name}&rdquo; that this
								visualization doesn&rsquo;t hold: versions it removed, edits
								made in the data library, and data other visualizations added.
							</div>
							<ul className="flex flex-col gap-2">
								{[...unheld].reverse().map((v) => (
									<li key={v.id}>
										<Checkbox
											checked={checked.has(v.id)}
											onChange={(on) => {
												setChecked((prev) => {
													const next = new Set(prev)
													if (on) next.add(v.id)
													else next.delete(v.id)
													return next
												})
												if (on) setPick(null)
											}}
											label={
												<span className="flex flex-col">
													<span>
														{/* No number: numbers count within a
														 *  visual's own list. */}
														{versionLabel(v, { number: null, datasetName })}
													</span>
													<span className="vc-muted">
														{formatVersionTime(v.createdAt)}
														{v.note ? ` · ${v.note}` : ""}
													</span>
												</span>
											}
										/>
									</li>
								))}
							</ul>
						</>
					)}
				</section>
			)}
			<section
				className={`flex flex-col gap-2${
					meta ? " border-t border-stone-200 pt-3 dark:border-stone-700" : ""
				}`}
			>
				{meta ? (
					<>
						<h3 className="vc-group-header">The whole library</h3>
						<div className="text-sm vc-muted">
							Or take data from another data set. It is checked against this
							visualization&rsquo;s columns, like an uploaded file.
						</div>
					</>
				) : (
					<div className="text-sm vc-muted">
						Pick a data set to make this visualization with.
					</div>
				)}
				<LibraryDataTree
					datasets={listed}
					folders={folders}
					excludeId={meta?.id ?? null}
					pick={livePick}
					onPick={(next) => {
						setPick(next)
						setChecked(new Set())
						setError(null)
					}}
					datasetName={datasetName}
					hasAny={hasAny}
					emptyText={
						meta
							? "There are no other data sets in the data library."
							: "There are no data sets in the data library yet."
					}
				/>
				{plan && pickMeta && livePick && (
					<LibraryPickOutcome
						plan={plan}
						pickedName={pickMeta.name}
						boundName={meta?.name ?? null}
						templatePending={templatePending}
						facts={libraryPickFacts(pickMeta, livePick.versionId)}
					/>
				)}
			</section>
			{error && <div className="vc-notice-error">{error}</div>}
			<div className="flex flex-wrap items-center justify-end gap-2">
				{canStartNew && !incompatible && (
					<button
						type="button"
						onClick={() => void startNewVisualization()}
						disabled={busy}
						className="mr-auto py-0.5 text-sm text-brand-500 underline hover:text-brand-600 disabled:opacity-60 dark:text-indigo-400"
					>
						Start a new visualization with it
					</button>
				)}
				<Button compact onClick={onClose}>
					{unheld.length === 0 && livePick === null ? "Close" : "Cancel"}
				</Button>
				{incompatible ? (
					<Button
						compact
						onClick={() => void startNewVisualization()}
						disabled={busy}
					>
						Start a new visualization with it
					</Button>
				) : (
					anythingToPick && (
						<Button
							compact
							onClick={() => void onAdd()}
							disabled={nothingPicked || busy}
						>
							{/* With nothing bound, the pick becomes this
							 *  visualization's data set. */}
							{meta ? "Add" : "Use this data"}
						</Button>
					)
				)}
			</div>
		</div>
	)
}
