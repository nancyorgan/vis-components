import { Fragment, useState } from "react"
import { Checkbox } from "../../../../../components/ui/Checkbox"
import { SectionChevron } from "../../../../../components/ui/Chevron"
import { CollapsibleSubsection } from "../../../../../components/ui/CollapsibleSubsection"
import { IconButton } from "../../../../../components/ui/IconButton"
import type { LegendChannel } from "../../../lib/labelsConfig"
import type { ShownRow } from "./useLegendPanelBase"
import { type LegendPanelModel } from "./useLegendPanelModel"

/** As the level rows' arrows in Fields (FieldList): the same box, and the
 *  same `text-xs` glyph those rows give them. */
const ARROW_CLASS =
	"flex h-5 w-5 items-center justify-center text-xs pointer-coarse:h-8 pointer-coarse:w-8"

/** A combined legend's name, its parts "·"-joined. While some parts show
 *  and some don't, the ones switched off are struck through, so the closed
 *  row still says which. */
const PartsName = ({
	parts,
	hidden,
}: {
	parts: ShownRow["parts"]
	hidden: Partial<Record<LegendChannel, boolean>>
}) => {
	const someShown = parts.some((p) => !hidden[p.key])
	return (
		<>
			{parts.map((p, i) => (
				<Fragment key={p.key}>
					{i > 0 && " · "}
					{someShown && hidden[p.key] ? <s className="vc-muted">{p.label}</s> : p.label}
				</Fragment>
			))}
		</>
	)
}

/** "Legends shown" — which legends draw at all, the order they draw in,
 *  whether same-variable legends combine, and whether each legend is
 *  formatted on its own. One row per legend: a combined legend is ONE row
 *  (its box shows or hides the whole legend, its arrows move it whole),
 *  and its chevron opens a checkbox per part. Every other subsection is
 *  downstream. */
export const LegendsShownSection = ({ m }: { m: LegendPanelModel }) => {
	const {
		update,
		groupChanged,
		effHidden,
		setHidden,
		setPartsHidden,
		shownRows,
		moveShownRow,
		separate,
		combineLegendSections,
		sharedVariableExists,
	} = m
	// Which combined legends have their parts open, by lead key. Not saved.
	const [openRows, setOpenRows] = useState<ReadonlySet<LegendChannel>>(() => new Set())
	const toggleOpen = (key: LegendChannel) =>
		setOpenRows((prev) => {
			const next = new Set(prev)
			if (next.has(key)) next.delete(key)
			else next.add(key)
			return next
		})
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
			{shownRows.map(({ key, label, parts }, i) => {
				const combined = parts.length > 1
				const shownCount = parts.filter((p) => !effHidden[p.key]).length
				const open = combined && openRows.has(key)
				return (
					<Fragment key={key}>
						<div className="flex items-center gap-1" data-legend-shown-row={key}>
							<Checkbox
								className="min-w-0"
								label={combined ? <PartsName parts={parts} hidden={effHidden} /> : label}
								checked={shownCount === parts.length}
								indeterminate={shownCount > 0 && shownCount < parts.length}
								onChange={(show) =>
									setPartsHidden(
										parts.map((p) => p.key),
										!show
									)
								}
							/>
							{combined && (
								<IconButton
									onClick={() => toggleOpen(key)}
									aria-expanded={open}
									aria-label={`Parts of ${label}`}
									className={ARROW_CLASS}
								>
									<SectionChevron open={open} />
								</IconButton>
							)}
							<span className="flex-1" />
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
						{/* The parts sit under the legend's name, on a hairline
						 *  from its box: they belong to that row (asked for in
						 *  the 2026-12-08 sketch). */}
						{open && (
							<div
								className="ml-1.5 flex flex-col gap-2 border-l border-(--vc-divider-color) pl-3.5"
								data-legend-shown-parts={key}
							>
								{parts.map((p) => (
									<Checkbox
										key={p.key}
										label={p.label}
										checked={!effHidden[p.key]}
										onChange={(show) => setHidden(p.key, !show)}
									/>
								))}
							</div>
						)}
					</Fragment>
				)
			})}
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
