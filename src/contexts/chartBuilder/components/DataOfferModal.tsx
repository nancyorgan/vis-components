import { useState } from "react"
import { useAtom } from "jotai"
import {
	OFFER_NO_FOLDER,
	dataOfferLead,
	describeOfferPublish,
	describeOfferRelation,
} from "../lib/dataOffer"
import { dataOfferAtom, useAcceptDataOffer, type DataOffer } from "../store/dataOffer"

import { Button } from "../../../components/ui/Button"
import { Checkbox } from "../../../components/ui/Checkbox"
import { Modal } from "../../../components/ui/Modal"

/** "Update other visualizations?" — shown right after the open visual got
 *  new data (a hand edit saved, a file added), when other visualizations on
 *  the same data set could take it (`store/dataOffer.ts`). One row per such
 *  visual, every box unchecked: nothing changes unless the user checks it.
 *  Each row says where the visual sits in the library, which version it
 *  draws relative to the change (or, for one that picked an older version,
 *  that it keeps showing it), what accepting would re-apply over the new
 *  data, and how its published copies fare (a pin is always respected).
 *  Mounted once, by the editor layout. */
export const DataOfferModal = () => {
	const [offer, setOffer] = useAtom(dataOfferAtom)
	return (
		<Modal
			open={offer !== null}
			onClose={() => setOffer(null)}
			title="Update other visualizations?"
			widthClass="max-w-lg"
		>
			{offer && (
				<DataOfferForm
					// A fresh form (no boxes checked) for every offer.
					key={`${offer.datasetId}:${offer.versionId}`}
					offer={offer}
					onClose={() => setOffer(null)}
				/>
			)}
		</Modal>
	)
}

const DataOfferForm = ({
	offer,
	onClose,
}: {
	offer: DataOffer
	onClose: () => void
}) => {
	const accept = useAcceptDataOffer()
	const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set())
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const picked = offer.rows.filter((r) => checked.has(r.visualId)).map((r) => r.visualId)

	const onUpdate = async () => {
		if (picked.length === 0) return
		setBusy(true)
		setError(null)
		const result = await accept(offer, picked)
		setBusy(false)
		if (!result.ok) {
			setError(result.error)
			return
		}
		onClose()
	}

	return (
		<div className="flex flex-col gap-3">
			<div className="text-sm vc-muted">
				{dataOfferLead(offer.rows.length, offer.datasetName)}
			</div>
			<ul className="flex flex-col gap-2">
				{offer.rows.map((row) => (
					<li key={row.visualId}>
						<Checkbox
							checked={checked.has(row.visualId)}
							onChange={(on) => {
								setChecked((prev) => {
									const next = new Set(prev)
									if (on) next.add(row.visualId)
									else next.delete(row.visualId)
									return next
								})
							}}
							label={
								<span className="flex flex-col">
									<span className="font-medium">{row.name}</span>
									<span className="vc-muted">
										{row.folderPath || OFFER_NO_FOLDER} ·{" "}
										{describeOfferRelation(row)}
									</span>
									{row.reapplies.length > 0 && (
										<span className="vc-muted">
											Will re-apply: {row.reapplies.join(", ")}.
										</span>
									)}
									{describeOfferPublish(
										row.publish,
										row.keepsShowing !== null
									).map((line) => (
										<span key={line} className="vc-muted">
											{line}
										</span>
									))}
								</span>
							}
						/>
					</li>
				))}
			</ul>
			{error && <div className="vc-notice-error">{error}</div>}
			<div className="flex justify-end gap-2">
				<Button compact onClick={onClose}>
					Leave them as they are
				</Button>
				<Button
					compact
					onClick={() => void onUpdate()}
					disabled={picked.length === 0 || busy}
				>
					Update checked
				</Button>
			</div>
		</div>
	)
}
