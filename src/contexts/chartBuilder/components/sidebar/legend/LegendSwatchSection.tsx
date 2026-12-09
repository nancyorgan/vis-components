import { CollapsibleSubsection } from "../../../../../components/ui/CollapsibleSubsection"
import { type SwatchEntryPlan } from "./legendSwatchPlan"
import { SwatchEntryBody } from "./SwatchEntryBody"
import { type LegendPanelModel } from "./useLegendPanelModel"

/** An entry's changed dot: a row it offers holds a stored value — its
 *  pattern tiles' colors, its breaks included. */
const entryChanged = (m: LegendPanelModel, entry: SwatchEntryPlan): boolean =>
	entry.swatch.changed ||
	(entry.swatch.pattern && (m.merged.patternLegendBgColor != null || m.merged.patternLegendInkColor != null)) ||
	(entry.breaksField !== null && m.breaksSet(entry.breaksField))

/** "Swatch" — the swatch settings of every DRAWN legend with discrete
 *  swatches and something to set (`swatchEntries`, in the order the legends
 *  draw — the "Legends shown" arrows' order), one sub-heading per legend as
 *  Box and Position and arrangement have while legends are formatted
 *  separately, named as its "Legends shown" row is. With one such legend,
 *  it opens straight onto that legend's rows. */
export const LegendSwatchSection = ({ m }: { m: LegendPanelModel }) => {
	const entries = m.swatchEntries
	if (entries.length === 0) return null
	const only = entries.length === 1 ? entries[0] : null
	return (
		<CollapsibleSubsection title="Swatch" changed={entries.some((e) => entryChanged(m, e))}>
			{/* data-swatch-entry-key: the drawn section's own key
			 *  (`data-legend-section-key`), for the swatch contract test. */}
			{only ? (
				<div className="contents" data-swatch-entry-key={only.key}>
					<SwatchEntryBody m={m} entry={only} />
				</div>
			) : (
				entries.map((entry) => (
					<div key={entry.key} className="contents" data-swatch-entry-key={entry.key}>
						<CollapsibleSubsection title={entry.title} changed={entryChanged(m, entry)}>
							<SwatchEntryBody m={m} entry={entry} />
						</CollapsibleSubsection>
					</div>
				))
			)}
		</CollapsibleSubsection>
	)
}
