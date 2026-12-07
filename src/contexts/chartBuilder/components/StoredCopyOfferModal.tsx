import { useState } from "react"
import { useAtom, useAtomValue, useSetAtom } from "jotai"

import { Button } from "../../../components/ui/Button"
import { Modal } from "../../../components/ui/Modal"
import { PASTED_DATA_FILENAME } from "../lib/datasetFromRows"
import { describeStoredCopy } from "../lib/storedCopy"
import { useBindStoredCopy } from "../store/addLibraryData"
import { datasetIndexAtom, uploadNoticeAtom } from "../store/atoms"
import { storedCopyOfferAtom, type StoredCopyOffer } from "../store/storedCopyOffer"
import { useCreateNewDataset } from "../store/useCreateNewDataset"

import { useStartNewVisualization } from "./useStartNewVisualization"

/** "This file is already in the data library." Raised when an upload, a
 *  dropped CSV or a paste that would become a NEW data set turns out to be
 *  an exact copy of a version the library already stores
 *  (`store/storedCopyOffer.ts`); never for any other upload. Two answers:
 *  use the stored data set (bound at the matching version, as picking it
 *  from the data library binds it; nothing is stored), or store the upload
 *  as a new data set anyway. Closing it does neither.
 *
 *  Rendered from RootLayout, like `UploadNoticeModal`: starting a new
 *  visualization navigates, and the sidebar that began the upload remounts. */
export const StoredCopyOfferModal = () => {
	const [offer, setOffer] = useAtom(storedCopyOfferAtom)
	return (
		<Modal
			open={offer !== null}
			onClose={() => setOffer(null)}
			title="Already in the data library"
			widthClass="max-w-lg"
		>
			{/* Remounts per offer, so a second upload starts with no error. */}
			{offer && <OfferBody offer={offer} onDone={() => setOffer(null)} />}
		</Modal>
	)
}

const OfferBody = ({ offer, onDone }: { offer: StoredCopyOffer; onDone: () => void }) => {
	const datasetIndex = useAtomValue(datasetIndexAtom)
	const setUploadNotice = useSetAtom(uploadNoticeAtom)
	const bindStoredCopy = useBindStoredCopy()
	const createNewDataset = useCreateNewDataset()
	const { startWithUpload, startWithStoredCopy } = useStartNewVisualization()
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const { match, parsed, name } = offer
	const dataset = datasetIndex[match.datasetId]
	const subject = parsed.filename === PASTED_DATA_FILENAME ? "This data" : "This file"
	const stored = dataset
		? describeStoredCopy(dataset, match.versionId, (id) => datasetIndex[id]?.name)
		: "a data set"

	const finish = () => {
		if (offer.warning) setUploadNotice(offer.warning)
		onDone()
	}
	const run = async (action: () => Promise<boolean>, gone: string) => {
		setBusy(true)
		setError(null)
		try {
			if (await action()) finish()
			else setError(gone)
		} catch (e) {
			setError(
				e instanceof Error && e.name === "DatasetCompareError"
					? e.message
					: "That didn't work. Check your connection and try again."
			)
		} finally {
			setBusy(false)
		}
	}
	const acceptStored = () =>
		run(
			() =>
				offer.startsNewVisualization
					? startWithStoredCopy(match)
					: bindStoredCopy(match),
			"That data set is no longer in the data library. You can still upload this as a new data set."
		)
	const uploadAnyway = () =>
		run(async () => {
			if (offer.startsNewVisualization) await startWithUpload(parsed, name)
			else await createNewDataset(parsed, name)
			return true
		}, "")

	return (
		<div className="flex flex-col gap-4">
			<div className="vc-notice-warning py-2">
				{match.trashed
					? `${subject} is already stored as ${stored}, which is in the trash.`
					: `${subject} is already in the data library as ${stored}.`}
			</div>
			<div className="text-sm vc-text">
				{match.trashed
					? "Use that data set to restore it from the trash instead of storing a second copy."
					: "Use that data set instead of storing a second copy."}
				{offer.startsNewVisualization &&
					" Either way, the open visualization is saved to your library and a fresh editor opens."}
			</div>
			{error && (
				<div role="alert" className="vc-notice-error">
					{error}
				</div>
			)}
			<div className="flex flex-wrap justify-end gap-2">
				<Button compact onClick={onDone} disabled={busy}>
					Cancel
				</Button>
				<Button compact onClick={() => void uploadAnyway()} disabled={busy}>
					Upload as a new data set
				</Button>
				<Button
					compact
					onClick={() => void acceptStored()}
					disabled={busy || !dataset}
					// eslint-disable-next-line jsx-a11y/no-autofocus -- the suggested answer in a dialog the app raised
					autoFocus
				>
					Use that data set
				</Button>
			</div>
		</div>
	)
}
