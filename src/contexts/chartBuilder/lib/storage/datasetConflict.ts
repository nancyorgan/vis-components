/** Thrown by a data set save the store refused because the stored copy
 *  changed since this session read it: someone else (or another tab) saved
 *  the data set in between. Nothing of the refused save was applied. The
 *  way out is to read the data set again and make the change on that copy
 *  (`mutateDatasetBodyAtom` does), never to send the same body again. */
export class DatasetConflictError extends Error {
	/** The data sets whose save was refused. */
	readonly datasetIds: readonly string[]

	constructor(datasetIds: readonly string[]) {
		super(
			`The stored copy of ${datasetIds.join(", ")} changed since it was read; ` +
				`the save was not applied.`
		)
		this.name = "DatasetConflictError"
		this.datasetIds = datasetIds
	}
}
