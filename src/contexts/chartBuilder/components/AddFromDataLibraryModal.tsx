import { useState } from "react"
import { useAtomValue } from "jotai"
import { describeVersionOrigin } from "../lib/versionTransforms"
import {
	currentDatasetIdAtom,
	currentVisualVersionIdsAtom,
	datasetIndexAtom,
} from "../store/atoms"
import {
	useAddDataVersionsToVisual,
	type AddDataVersionsResult,
} from "../store/visualDataVersionActions"

import { Button } from "../../../components/ui/Button"
import { Checkbox } from "../../../components/ui/Checkbox"
import { Modal } from "../../../components/ui/Modal"

/** A data version's time as the version lists show it ("Dec 2, 2026,
 *  9:25 AM"). */
export const formatVersionTime = (ts: number): string =>
	new Date(ts).toLocaleString(undefined, {
		year: "numeric",
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	})

const ADD_ERROR: Record<
	Extract<AddDataVersionsResult, { ok: false }>["reason"],
	string
> = {
	"no-data": "This data set hasn't loaded yet. Try again in a moment.",
	unknown: "Those versions are no longer stored for this data set.",
}

/** "Add from the data library": put versions the bound data set already
 *  stores on the OPEN visual's list (`useAddDataVersionsToVisual`). Lists
 *  the versions of the chart's own data set that the visual doesn't hold —
 *  ones it removed, edits made in the Data tab, data another visualization
 *  added — labelled the way the Data tab's rail labels them (what made it,
 *  else the file name) with the date and note, and no version number:
 *  numbers count within a visual's own list. Nothing is copied or stored;
 *  columns aren't re-checked (same data set, and a version with other
 *  columns draws like a reshaped version does). Opened from the version
 *  badge and from the sidebar upload button's menu, each with its own
 *  instance. */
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
		widthClass="max-w-lg"
	>
		{/* The Modal renders nothing while closed, so the checks start
		 *  clear on every open. */}
		<AddFromDataLibraryForm onClose={onClose} />
	</Modal>
)

const AddFromDataLibraryForm = ({ onClose }: { onClose: () => void }) => {
	const datasetId = useAtomValue(currentDatasetIdAtom)
	const index = useAtomValue(datasetIndexAtom)
	const held = useAtomValue(currentVisualVersionIdsAtom)
	const add = useAddDataVersionsToVisual()
	const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set())
	const [error, setError] = useState<string | null>(null)

	const meta = datasetId ? index[datasetId] : undefined
	if (!meta) {
		return (
			<div className="text-sm vc-faint">
				No data set is attached to this visualization.
			</div>
		)
	}
	const heldSet = new Set(held)
	// Data set order (oldest first) is the order they join the list in;
	// shown newest first, like the version badge.
	const unheld = meta.versions.filter((v) => !heldSet.has(v.id))
	const picked = unheld.filter((v) => checked.has(v.id)).map((v) => v.id)

	const onAdd = () => {
		const last = picked.at(-1)
		if (!last) return
		// Draw the last one added, so the chart shows what was just picked.
		const result = add(picked, last)
		if (!result.ok) {
			setError(ADD_ERROR[result.reason])
			return
		}
		onClose()
	}

	return (
		<div className="flex flex-col gap-3">
			{unheld.length === 0 ? (
				<div className="text-sm vc-faint">
					This visualization already holds all the data stored for &ldquo;
					{meta.name}&rdquo;.
				</div>
			) : (
				<>
					<div className="text-sm vc-muted">
						Data stored for &ldquo;{meta.name}&rdquo; that this visualization
						doesn&rsquo;t hold: versions it removed, edits made in the data
						library, and data other visualizations added.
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
									}}
									label={
										<span className="flex flex-col">
											<span>{describeVersionOrigin(v) ?? v.filename}</span>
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
			{error && <div className="vc-notice-error">{error}</div>}
			<div className="flex justify-end gap-2">
				<Button compact onClick={onClose}>
					{unheld.length === 0 ? "Close" : "Cancel"}
				</Button>
				{unheld.length > 0 && (
					<Button compact onClick={onAdd} disabled={picked.length === 0}>
						Add
					</Button>
				)}
			</div>
		</div>
	)
}
