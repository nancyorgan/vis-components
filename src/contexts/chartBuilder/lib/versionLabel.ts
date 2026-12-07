/** One way to write a version's label wherever versions are named by their
 *  place in their data set — the Data tab's rail, the data set window's
 *  Version dropdown, the Add from the data library picker:
 *  "v2 · <what made it, else the file name>", then, where the surface shows
 *  them, " · <date>" and " · latest" LAST
 *  ("v2 · Pasted data · Dec 2, 2026, 9:25 AM · latest").
 *
 *  The editor's version badge numbers versions per visual, so its rows and
 *  its Remove confirm use {@link visualEntryLabelParts} /
 *  {@link visualEntryName} below instead. */

import type { DatasetVersionMeta } from "./types"
import { describeVersionOrigin } from "./versionTransforms"

type LabelledVersion = Pick<
	DatasetVersionMeta,
	"filename" | "editedFrom" | "transform" | "importedFrom"
>

export type VersionLabelOptions = {
	/** The version's place in its data set, from 1; null leaves the number
	 *  out (a list of the bound data set's versions in the editor, where
	 *  numbers count within a visual's own list). */
	number: number | null
	/** id → name, so a version copied from another data set reads
	 *  `from “<its name>”` (`describeVersionOrigin`). */
	datasetName?: (datasetId: string) => string | undefined
	/** The version's time, as the surface writes it; no date part without. */
	date?: string
	/** Whether it is its data set's latest version: " · latest", last. */
	latest?: boolean
}

export type VersionLabelParts = {
	/** "v2 · Pasted data": the number, then what made the version, else its
	 *  file name. */
	name: string
	/** What follows the name, each part led by " · ": the date, then
	 *  "latest". "" when neither is asked for. Apart from `name` so a row can
	 *  truncate a long file name and keep these in view. */
	tail: string
}

export const versionLabelParts = (
	v: LabelledVersion,
	{ number, datasetName, date, latest = false }: VersionLabelOptions
): VersionLabelParts => {
	const what = describeVersionOrigin(v, datasetName) ?? v.filename
	return {
		name: number === null ? what : `v${number} · ${what}`,
		tail: `${date !== undefined ? ` · ${date}` : ""}${latest ? " · latest" : ""}`,
	}
}

/** The whole label on one line (`versionLabelParts`, joined). */
export const versionLabel = (v: LabelledVersion, options: VersionLabelOptions): string => {
	const { name, tail } = versionLabelParts(v, options)
	return `${name}${tail}`
}

/** What a version row nested under another says to a screen reader, as its
 *  DESCRIPTION (never its name): "made from v1 · survey-2025.csv", the
 *  parent written as its own row's label is. The trees indent such a row
 *  under its parent; this is that indent in words. */
export const versionMadeFromLabel = (
	parent: { version: LabelledVersion; number: number },
	datasetName?: (datasetId: string) => string | undefined
): string =>
	`made from ${versionLabel(parent.version, { number: parent.number, datasetName })}`

export type VisualEntryLabelOptions = {
	/** The entry's place in the visual's own list, from 1. */
	position: number
	/** How many entries the visual's list holds. */
	count: number
	/** id → name, as for {@link VersionLabelOptions}. */
	datasetName?: (datasetId: string) => string | undefined
	/** The entry's time, as the surface writes it; left out without. */
	date?: string
	/** The version's note; left out without (a row edits it on its own
	 *  line). */
	note?: string
}

export type VisualEntryLabelParts = {
	/** What the entry IS: what made it, else its file name
	 *  ("edited by hand", "from “Budget”", "harvest-c.csv"). Shown first,
	 *  in bold. */
	name: string
	/** Then, secondary: its place in the visual's list ("2 of 3"),
	 *  "latest" on its last entry, the date and the note, joined by " · "
	 *  ("2 of 3 · latest · Dec 2, 2026, 9:25 AM · checked"). */
	detail: string
}

/** How the editor's version badge popover names one entry of a visual's
 *  list: by what it is, then — secondary — its place in THAT visual's
 *  list. The number never leads, because the same stored version can be
 *  2 of 3 in one visual and 3 of 4 in another (the Data tab's labels,
 *  {@link versionLabel}, number by place in the data set instead). */
export const visualEntryLabelParts = (
	v: LabelledVersion,
	{ position, count, datasetName, date, note }: VisualEntryLabelOptions
): VisualEntryLabelParts => ({
	name: describeVersionOrigin(v, datasetName) ?? v.filename,
	detail: [
		`${position} of ${count}`,
		...(position === count ? ["latest"] : []),
		...(date !== undefined ? [date] : []),
		...(note ? [note] : []),
	].join(" · "),
})

/** An entry named in a sentence (the badge's Remove confirm):
 *  `“harvest-c.csv” (2 of 3)` — its {@link visualEntryLabelParts} name in
 *  quotes, then its place in the visual's list. Quotes inside the name
 *  (`from “Budget”`) nest as single quotes: `“from ‘Budget’” (2 of 3)`. */
export const visualEntryName = (
	v: LabelledVersion,
	{ position, count, datasetName }: Pick<VisualEntryLabelOptions, "position" | "count" | "datasetName">
): string => {
	const { name } = visualEntryLabelParts(v, { position, count, datasetName })
	const nested = name.replaceAll("“", "‘").replaceAll("”", "’")
	return `“${nested}” (${position} of ${count})`
}
