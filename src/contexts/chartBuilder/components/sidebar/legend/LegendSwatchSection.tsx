import { type ReactNode } from "react"
import { CollapsibleSubsection } from "../../../../../components/ui/CollapsibleSubsection"
import { auxSwatchEntry } from "./AuxSwatchSection"
import { shapeSwatchEntry } from "./ShapeSwatchSection"
import { swatchSectionEntry } from "./SwatchSection"
import { type LegendPanelModel } from "./useLegendPanelModel"

/** One legend's swatch controls under "Swatch": named for the legend(s) it
 *  draws ("Color", "Size · Shape", "Line thickness"), its changed dot, and
 *  its rows. */
export type SwatchEntry = {
	key: string
	title: string
	changed: boolean
	/** The legend keys its swatches stand for: it takes the place of the
	 *  first "Legends shown" row that shows one of them. */
	legendKeys: readonly string[]
	body: ReactNode
}

/** Every legend with swatch settings to choose, in the legends' order (the
 *  "Legends shown" rows, arrows included). An entry no row shows keeps its
 *  place after the rest. */
const swatchEntries = (m: LegendPanelModel): SwatchEntry[] => {
	const entries: SwatchEntry[] = []
	if (m.showAuxSwatchColor) entries.push(auxSwatchEntry(m))
	for (const ch of m.swatchShapeSections) {
		const entry = swatchSectionEntry(m, ch)
		if (entry) entries.push(entry)
	}
	if (m.showShapeSwatch) entries.push(shapeSwatchEntry(m))
	// The mark legends drawn as sections of their own (an interval's, a
	// thickness's, a part's look) take the same swatch rows as any legend,
	// starting from the mark's own form.
	for (const sec of m.markSwatchSections) {
		const entry = swatchSectionEntry(m, sec.key)
		if (entry) entries.push(entry)
	}
	const rowOf = new Map<string, number>()
	m.shownRows.forEach((row, i) => {
		for (const part of row.parts) if (!rowOf.has(part.key)) rowOf.set(part.key, i)
	})
	const placeOf = (entry: SwatchEntry): number => {
		let place = Number.POSITIVE_INFINITY
		for (const key of entry.legendKeys) place = Math.min(place, rowOf.get(key) ?? place)
		return place
	}
	return entries
		.map((entry, i) => ({ entry, i, place: placeOf(entry) }))
		.sort((a, b) => a.place - b.place || a.i - b.i)
		.map(({ entry }) => entry)
}

/** "Swatch" — the swatch settings of every legend that has some, one
 *  sub-heading per legend as Box and Position and arrangement have while
 *  legends are formatted separately. With one such legend, it opens
 *  straight onto that legend's rows. */
export const LegendSwatchSection = ({ m }: { m: LegendPanelModel }) => {
	const entries = swatchEntries(m)
	if (entries.length === 0) return null
	const only = entries.length === 1 ? entries[0] : null
	return (
		<CollapsibleSubsection title="Swatch" changed={entries.some((e) => e.changed)}>
			{only
				? only.body
				: entries.map((entry) => (
						<CollapsibleSubsection
							key={entry.key}
							title={entry.title}
							changed={entry.changed}
						>
							{entry.body}
						</CollapsibleSubsection>
					))}
		</CollapsibleSubsection>
	)
}
