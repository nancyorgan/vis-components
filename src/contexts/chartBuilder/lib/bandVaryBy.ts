/** What can vary an interval BAND.
 *
 * A band is one shape per Connection series per interval: it can take one
 * color, opacity, level or pattern for the whole series, never one that
 * changes along the line. So a band's part (the Interval fill) can vary
 * only by a variable that holds ONE value within every series — the
 * Connection variable itself, or anything constant per series — or by
 * "Intervals" (`lib/intervalsVariable`). That is the rule a flow diagram's
 * parts follow (`useVaryByFieldFilter`: only the columns with one value per
 * node are offered), and the current pick always stays listed so it shows
 * and can be cleared.
 *
 * A pick that does change along a series (chosen while the chart was
 * another shape, or before Connection was mapped) draws as every multi-row
 * mark does — off its FIRST row (§4: a line, an area, a violin / box), as
 * the band always did — so only the levels some band actually takes can
 * show; the panels list just those (`bandDrawnLevels`) and say why.
 * Pure. */

type Row = Readonly<Record<string, unknown>>

const keyOf = (v: unknown): string | null =>
	v === undefined || v === null || String(v) === "" ? null : String(v)

/** A row's series, per facet panel (`panelFields`, `facetPanelFields`: each
 *  panel draws its own): null where the row has no series value. In memory
 *  only, never stored. */
const seriesKeyOf = (row: Row, seriesField: string, panelFields: readonly string[]): string | null => {
	const series = keyOf(row[seriesField])
	if (series === null || panelFields.length === 0) return series
	return [series, ...panelFields.map((f) => keyOf(row[f]) ?? "\u0000")].join("\u0001")
}

/** Every variable in `fields` holding one value within each series of
 * `seriesField` (blank cells count as a value of their own; rows with no
 * series value are no series), a series counted once per facet panel
 * (`panelFields`). The series variable itself always does. One pass over
 * the rows. */
export const fieldsConstantPerSeries = (
	rows: ReadonlyArray<Row>,
	seriesField: string,
	fields: readonly string[],
	panelFields: readonly string[] = []
): Set<string> => {
	const first = new Map<string, Row>()
	const varying = new Set<string>()
	for (const row of rows) {
		const series = seriesKeyOf(row, seriesField, panelFields)
		if (series === null) continue
		const head = first.get(series)
		if (!head) {
			first.set(series, row)
			continue
		}
		for (const f of fields) {
			if (varying.has(f)) continue
			if (keyOf(row[f]) !== keyOf(head[f])) varying.add(f)
		}
	}
	const out = new Set<string>()
	for (const f of fields) if (!varying.has(f)) out.add(f)
	out.add(seriesField)
	return out
}

/** Every variable in `fields` holding one value within each series, where
 *  a series is one combination of `splitFields`' values (an area chart's
 *  layers split by every channel that splits them). No split fields: the
 *  whole data set is one series. The split variables themselves always do.
 *  One pass over the rows. */
export const fieldsConstantPerSplit = (
	rows: ReadonlyArray<Row>,
	splitFields: readonly string[],
	fields: readonly string[]
): Set<string> => {
	const first = new Map<string, Row>()
	const varying = new Set<string>()
	for (const row of rows) {
		// In memory only: the series' key, never stored.
		const series = splitFields.map((f) => keyOf(row[f]) ?? "\u0000").join("\u0001")
		const head = first.get(series)
		if (!head) {
			first.set(series, row)
			continue
		}
		for (const f of fields) {
			if (varying.has(f)) continue
			if (keyOf(row[f]) !== keyOf(head[f])) varying.add(f)
		}
	}
	const out = new Set<string>()
	for (const f of fields) if (!varying.has(f)) out.add(f)
	for (const f of splitFields) out.add(f)
	return out
}

/** The levels of `field` a band draws: each series' FIRST row's value, in
 * first-seen order — what the band's part resolves off (`renderIntervalMarks`
 * styles a band by its series' first row). */
export const bandDrawnLevels = (
	rows: ReadonlyArray<Row>,
	seriesField: string,
	field: string,
	panelFields: readonly string[] = []
): string[] => {
	const seen = new Set<string>()
	const out: string[] = []
	for (const row of rows) {
		const series = seriesKeyOf(row, seriesField, panelFields)
		if (series === null || seen.has(series)) continue
		seen.add(series)
		const level = keyOf(row[field])
		if (level !== null && !out.includes(level)) out.push(level)
	}
	return out
}

/** The line a band's part shows under a pick that changes along its series. */
export const bandVaryingNote = (field: string, seriesField: string): string =>
	`${field} changes along each ${seriesField} line, so a band can't show all its values: each band takes its first row's. Pick ${seriesField}, a variable with one value per line, or Intervals.`
