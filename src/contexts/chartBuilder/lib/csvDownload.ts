/** The text of every CSV the app hands the user to save, with spreadsheet
 *  formulas neutralized: the data set download (`downloadDataset.ts`, also
 *  the library's Download), the data table's Download CSV (`dataTable.ts`)
 *  and the data versions' "Export list of changes" (`versionLog.ts`).
 *
 *  A cell that starts with "=", "+", "-", "@", a tab or a carriage return
 *  is a formula to Excel and LibreOffice, which run it when the file is
 *  opened, and the cells are whatever someone uploaded. Such a cell goes
 *  out with a single quote in front ("=SUM(A1)" → "'=SUM(A1)"), which a
 *  spreadsheet reads as text: papaparse's own `escapeFormulae` prefix.
 *  Header cells too, since a field name is a cell like any other.
 *
 *  EXCEPT a cell the upload reads as a number, a date or a blank
 *  (`isNumericCell`, `isTemporalCell`, `isBlankCell`: the tests
 *  `inferFieldType` types a column with). A downloaded file is meant to
 *  come back as a new version, so "-12", "+3.5", "-1,234.5", "-$5", "-12%"
 *  and "-1e5" must re-import as numbers, and a tab-only cell as a missing
 *  value. None of them can carry a formula: what the upload accepts as a
 *  number or a date is digits (a hex literal's too), signs, a decimal
 *  point, an exponent, "$", ",", "%", parentheses around the whole cell,
 *  date punctuation, month names and white space, with no function call,
 *  cell reference or "|".
 *
 *  Not papaparse's `escapeFormulae` option with a pattern of our own: no
 *  RegExp says exactly what `Number()` accepts (white space of every kind,
 *  finite values only), let alone the dollar and percent cells. Calling the
 *  upload's own tests keeps the two from drifting apart.
 *
 *  An escaped cell re-imports WITH its quote ("'=SUM(A1)"); the upload
 *  doesn't strip it.
 *
 *  The Edit dialog's grid text (`gridToCsv` in `editGrid.ts`) doesn't come
 *  here: the app parses it straight back into the saved version, so no
 *  spreadsheet opens it, and an escape there would end up in the data. */

import { unparse as papaUnparse } from "papaparse"
import { isBlankCell, isNumericCell, isTemporalCell } from "./inferFieldType"

/** A cell starting with one of these is a formula to a spreadsheet (the
 *  OWASP CSV-injection list, and papaparse's `escapeFormulae` default).
 *  The first character only: papaparse's own `/^[=+\-@\t\r].*$/` misses a
 *  formula cell with a line break in it. */
export const FORMULA_START = /^[=+\-@\t\r]/

/** The cell as a download writes it: quote-prefixed when it starts a
 *  formula and the upload wouldn't read it as a number, a date or a
 *  blank; otherwise unchanged. */
export const escapeFormulaCell = (cell: string): string =>
	FORMULA_START.test(cell) &&
	!isBlankCell(cell) &&
	!isNumericCell(cell) &&
	!isTemporalCell(cell)
		? `'${cell}`
		: cell

/** A header row and data rows as CSV text for a download: every cell
 *  through `escapeFormulaCell`, quoted by papaparse where needed (commas,
 *  quotes, line breaks), "\n" between lines. */
export const downloadCsvText = (
	fields: readonly string[],
	rows: ReadonlyArray<readonly string[]>
): string =>
	papaUnparse(
		{
			fields: fields.map(escapeFormulaCell),
			data: rows.map((row) => row.map(escapeFormulaCell)),
		},
		{ newline: "\n" }
	)
