import { Checkbox } from "../../../../../components/ui/Checkbox"
import { CollapsibleSubsection } from "../../../../../components/ui/CollapsibleSubsection"
import { IconButton } from "../../../../../components/ui/IconButton"
import { type LegendPanelModel } from "./useLegendPanelModel"

/** As the level rows' arrows in Fields (FieldList): the same box, and the
 *  same `text-xs` glyph those rows give them. */
const ARROW_CLASS =
	"flex h-5 w-5 items-center justify-center text-xs pointer-coarse:h-8 pointer-coarse:w-8"

/** "Legends shown" — which legend channels draw at all, the order they
 *  draw in, whether same-variable legends combine, and whether each legend
 *  is formatted on its own. Every other subsection is downstream. */
export const LegendsShownSection = ({ m }: { m: LegendPanelModel }) => {
	const {
		update,
		groupChanged,
		effHidden,
		setHidden,
		shownRows,
		moveShownRow,
		separate,
		combineLegendSections,
		sharedVariableExists,
	} = m
	// With one legend there is nothing to put in order or to tell apart. A
	// chart that already formats them separately keeps the switch, so it
	// can be turned back off.
	const several = shownRows.length > 1
	const offerSeparate = several || separate
	return (
		<CollapsibleSubsection
				title="Legends shown"
				changed={groupChanged("shown")}
			>
			{shownRows.map(({ key, label }, i) => (
				<div key={key} className="flex items-center gap-1" data-legend-shown-row={key}>
					<Checkbox
						className="min-w-0 flex-1"
						label={label}
						checked={!effHidden[key]}
						onChange={(show) => setHidden(key, !show)}
					/>
					{several && (
						<>
							<IconButton
								onClick={() => moveShownRow(i, -1)}
								disabled={i === 0}
								aria-label={`Move ${label} up`}
								className={ARROW_CLASS}
							>
								↑
							</IconButton>
							<IconButton
								onClick={() => moveShownRow(i, 1)}
								disabled={i === shownRows.length - 1}
								aria-label={`Move ${label} down`}
								className={ARROW_CLASS}
							>
								↓
							</IconButton>
						</>
					)}
				</div>
			))}
			{(sharedVariableExists || offerSeparate) && (
				// data-vc-lone-divider: the line stays over "Format legends
				// separately" when that is the block's only row (asked for).
				<div className="vc-divider-group" data-vc-lone-divider>
					{/* Merge legends for encodings that share a field into one
					 *  section + one title, instead of a legend per channel. Only
					 *  offered when there's actually a shared field to combine. */}
					{sharedVariableExists && (
						<>
							<Checkbox
								label="Combine legends with same variables"
								checked={combineLegendSections}
								onChange={(combineSameVariable) =>
									update({ combineSameVariable })
								}
							/>
							<p className="vc-help">
								When more than one encoding maps to the same field, show one
								combined legend.
							</p>
						</>
					)}
					{/* A box per legend, each with its own position, arrangement
					 *  and box settings (one sub-heading each in those
					 *  subsections) instead of one box holding them all. */}
					{offerSeparate && (
						<Checkbox
							label="Format legends separately"
							checked={separate}
							onChange={(on) => update({ separate: on ? true : undefined })}
						/>
					)}
				</div>
			)}
		</CollapsibleSubsection>
	)
}
