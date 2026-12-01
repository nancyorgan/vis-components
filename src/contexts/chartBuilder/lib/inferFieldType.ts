import { parseDollarCell } from "./dollarCells"
import { parsePercentCell } from "./percentCells"
import type { FieldType } from "./types"

const SAMPLE_SIZE = 50

// The per-cell readings (blank, number, date) are exported for the CSV
// downloads' formula escaping (`csvDownload.ts`): a cell the upload reads
// as one of them is written as is, so a downloaded file re-imports with the
// same column types. Change what the upload accepts HERE and the escaping
// follows.

/** A blank cell, which the upload treats as a missing value. */
export const isBlankCell = (value: string): boolean => value.trim() === ""

/** A cell the upload reads as a number. */
export const isNumericCell = (value: string): boolean => {
	if (isBlankCell(value)) return false
	const n = Number(value)
	if (Number.isFinite(n)) return true
	// Dollar/comma-formatted ("$1,234.56", "1,234") and percent-formatted
	// ("14%") numbers count as numeric so those columns infer quantitative;
	// the view-level conversions (`applyPercentConversionToView`,
	// `applyDollarConversionToView`) turn the cells into plain numeric
	// strings before anything downstream parses them. The user can still
	// override such a column back to categorical in the Fields panel, which
	// restores the original "$" / "%" labels.
	return parseDollarCell(value) !== null || parsePercentCell(value) !== null
}

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec"

/** Recognized date shapes. A value must MATCH one of these before we trust
 * `new Date()` — otherwise JS's permissive parser would mis-read any string
 * with a number in it as a date (e.g. `new Date("MS-DRG 235")` → year 235,
 * `"Region 5"` → 2001, `"Sales 2023"` → 2023), tagging plain categories as
 * temporal. */
const DATE_PATTERNS: RegExp[] = [
	// ISO date / datetime: 2024-01, 2024-01-01, 2024-01-01T12:00:00(.123)?(Z|+hh:mm)
	/^\d{4}-\d{2}(-\d{2})?([ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?\s*(z|[+-]\d{2}:?\d{2})?)?$/i,
	// Slash dates: Y/M/D or M/D/Y (2- or 4-digit components)
	/^\d{1,4}\/\d{1,2}\/\d{1,4}$/,
	// Month name + year, optional day: "Mar 2024", "March 1, 2024", "Jan 1 2024"
	new RegExp(`^(${MONTHS})[a-z]*\\.?(\\s+\\d{1,2},?)?\\s+\\d{4}$`, "i"),
	// Day + month name + year: "1 Mar 2024", "1 March 2024"
	new RegExp(`^\\d{1,2}\\s+(${MONTHS})[a-z]*\\.?\\s+\\d{4}$`, "i"),
]

/** A cell the upload reads as a date. */
export const isTemporalCell = (value: string): boolean => {
	const v = value.trim()
	if (v === "") return false
	// Reject pure numbers — they'd otherwise parse as timestamps via Date.
	if (isNumericCell(v)) return false
	// Require a recognized date shape before trusting Date parsing — JS's Date
	// string parser is far too permissive on arbitrary text.
	if (!DATE_PATTERNS.some((re) => re.test(v))) return false
	return !Number.isNaN(new Date(v).getTime())
}

export const inferFieldType = (values: string[]): FieldType => {
	const sample = values
		.filter((v) => v !== null && v !== undefined && !isBlankCell(String(v)))
		.slice(0, SAMPLE_SIZE)

	if (sample.length === 0) return "categorical"

	if (sample.every(isTemporalCell)) return "temporal"
	if (sample.every(isNumericCell)) return "quantitative"
	return "categorical"
}
