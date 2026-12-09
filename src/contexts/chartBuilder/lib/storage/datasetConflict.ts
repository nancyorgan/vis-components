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

/** Thrown by a data set save or delete the store refused because it would
 *  remove data a visualization or a published copy still uses. The store
 *  judges that from every saved chart, not from the charts this tab has
 *  loaded, so it can know of a use this tab does not. What it refused was
 *  not removed. Making the same change again cannot help; the way out is to
 *  look again at what uses the data. */
export class DatasetInUseError extends Error {
	/** The versions whose removal was refused. One save carries every change
	 *  not saved yet, so this is what tells the refused removal from the
	 *  others, which can still be made. Empty when the store did not say
	 *  (a whole data set's delete, or an older server): then any removal the
	 *  save carried may be the one. */
	readonly versionIds: readonly string[]

	constructor(
		message = "A visualization or a published copy still uses this data.",
		versionIds: readonly string[] = []
	) {
		super(message)
		this.name = "DatasetInUseError"
		this.versionIds = versionIds
	}
}

/** Thrown by a save the store refused because it cannot check, right now,
 *  whether a version it removes is in use: the data set's list of versions
 *  is not stored (a save was cut off after its body), so whether a version
 *  is scoped is unknown, and a chart with no list of its own is on the data
 *  set. Nothing is known to use it, and nothing was removed. A reload
 *  repairs the list (the library index's read); then the removal can be
 *  asked again. A kind of `DatasetInUseError`, so a save takes back only
 *  the removal refused, the same way. */
export class DatasetUncheckedError extends DatasetInUseError {
	constructor(
		message = "The server could not check whether a visualization uses this data.",
		versionIds: readonly string[] = []
	) {
		super(message, versionIds)
		this.name = "DatasetUncheckedError"
	}
}

/** Thrown by a read of a data set that this session had read or saved
 *  before and that the store no longer holds: someone else deleted it. */
export class DatasetGoneError extends Error {
	readonly datasetId: string

	constructor(datasetId: string) {
		super(`The data set ${datasetId} is no longer stored; someone else deleted it.`)
		this.name = "DatasetGoneError"
		this.datasetId = datasetId
	}
}

/** Thrown by a request the server answered with an error status that no
 *  more particular error covers (not a conflict, an in-use refusal or a
 *  build behind the server): the server was reached and said no. */
export class ServerRefusedError extends Error {
	readonly status: number

	constructor(what: string, status: number) {
		super(`${what} failed: ${status}`)
		this.name = "ServerRefusedError"
		this.status = status
	}
}

/** One data set's answer from a save of several (`saveDatasets`):
 *   - `stored`: all of its save landed;
 *   - `conflict`: refused as made from a copy that is no longer the stored
 *     one, nothing written;
 *   - `in-use`: refused because it removes versions something uses
 *     (`versionIds`, empty when the store did not name them), nothing
 *     removed; `unchecked` when every refusal was the store saying it
 *     cannot check them right now (`DatasetUncheckedError`);
 *   - `failed`: anything else.
 *  `bodyStored` (on `conflict` and `failed`) when this copy's body landed
 *  and a later step (a version's rows, the metadata) did not: the change
 *  itself is then stored, and a reload keeps it. A refusal there (412)
 *  means someone has written a body over it since, made from it. */
export type DatasetSaveOutcome =
	| { kind: "stored" }
	| { kind: "conflict"; bodyStored?: boolean }
	| { kind: "in-use"; versionIds: readonly string[]; unchecked?: boolean }
	| { kind: "failed"; error: unknown; bodyStored: boolean }

export type DatasetSaveOutcomes = Readonly<Record<string, DatasetSaveOutcome>>

/** The answers a rejected save carried, by the error it rejected with. */
const saveOutcomes = new WeakMap<object, DatasetSaveOutcomes>()

/** Attach every data set's answer to the error a save rejects with. One
 *  save sends every data set in memory that is not stored, so its single
 *  error cannot say what happened to each: this does. Returns `error`. */
export const withSaveOutcomes = <E>(error: E, outcomes: DatasetSaveOutcomes): E => {
	if (typeof error === "object" && error !== null) saveOutcomes.set(error, outcomes)
	return error
}

/** Every data set's answer from the save that rejected with `error`; null
 *  when it carries none (an adapter that saves one data set at a time). */
export const saveOutcomesOf = (error: unknown): DatasetSaveOutcomes | null =>
	typeof error === "object" && error !== null ? (saveOutcomes.get(error) ?? null) : null
