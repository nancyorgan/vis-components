import { useId } from "react"
import { useAtom, useAtomValue, useSetAtom } from "jotai"

import { IconButton } from "../../../../../components/ui/IconButton"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { rowGroup } from "../../../../../components/ui/rowGroup"
import { SelectInput } from "../../../../../components/ui/SelectInput"
import type { IntervalPair } from "../../../lib/channelConfig"
import { withIntervalPairRemoved, withIntervalPairSide } from "../../../lib/intervalEncoding"
import {
	INTERVAL_ROLE_LABELS,
	intervalPairOptions,
	type IntervalPlan,
} from "../../../lib/intervals"
import {
	currentChannelConfigsAtom,
	currentFieldOverridesAtom,
	quickStartStateAtom,
} from "../../../store/atoms"
import { useCurrentDatasetView } from "../../../store/useCurrentDatasetView"

/** The Interval panel's "Two variables…" intervals: one group per stored
 *  pair, in stored order (never sorted), headed "Interval N" and the role
 *  its position gives it in what the chart draws ("Interval 1 · Box"),
 *  with a remove button and a From and a To picker over the quantitative
 *  variables. Neither side offers the other side's variable. Every edit
 *  goes through `lib/intervalEncoding`; removing the last pair leaves
 *  "Two variables…" and the row reads "— none —" again.
 *
 *  `dividerAbove`: controls sit above the first group (Draw as, Width), so
 *  it takes the divider too; nothing puts one at the top of a card. */
export const IntervalPairPickers = ({
	plan,
	dividerAbove,
}: {
	/** The chart's intervals as they draw, for each pair's role; null while
	 *  none draw (no roles shown). */
	plan: IntervalPlan | null
	dividerAbove: boolean
}) => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const setQuickStartState = useSetAtom(quickStartStateAtom)
	const dataset = useCurrentDatasetView()
	const fields = intervalPairOptions(
		(dataset?.fields ?? []).map((f) => ({
			name: f.name,
			type: overrides[f.name] ?? f.inferredType,
		}))
	)
	const pairs = configs.interval?.pairs ?? []
	// The pairs are the encoding: an edit means the chart is no longer a
	// pristine quick-start scaffold (the flag the shelf rows clear too).
	const edited = () =>
		setQuickStartState((prev) =>
			prev.lastSetByScaffold ? { ...prev, lastSetByScaffold: false } : prev
		)
	const pick = (index: number, side: "from" | "to", next: string) => {
		setConfigs((prev) => withIntervalPairSide(prev, index, side, next === "" ? null : next))
		edited()
	}
	const remove = (index: number) => {
		setConfigs((prev) => withIntervalPairRemoved(prev, index))
		edited()
	}
	// A role belongs to an interval that draws: a pair still missing a side
	// has none yet.
	const roleOf = (index: number): string => {
		if (!plan) return ""
		const at = plan.specs.findIndex((s) => s.kind === "pair" && s.index === index)
		return at < 0 ? "" : INTERVAL_ROLE_LABELS[plan.roles[at]]
	}
	return (
		<>
			{pairs.map((pair, i) => (
				<PairGroup
					// Index key is stable here: pairs are ordered, identity ==
					// position (the order IS the role), and the pickers are
					// controlled, so a removal re-renders the right values.
					// eslint-disable-next-line react/no-array-index-key
					key={i}
					index={i}
					pair={pair}
					role={roleOf(i)}
					fields={fields}
					divided={dividerAbove || i > 0}
					disabled={!dataset}
					onPick={(side, next) => pick(i, side, next)}
					onRemove={() => remove(i)}
				/>
			))}
		</>
	)
}

const PairGroup = ({
	index,
	pair,
	role,
	fields,
	divided,
	disabled,
	onPick,
	onRemove,
}: {
	index: number
	pair: IntervalPair
	role: string
	fields: readonly string[]
	divided: boolean
	disabled: boolean
	onPick: (side: "from" | "to", next: string) => void
	onRemove: () => void
}) => {
	const headerId = useId()
	const n = index + 1
	const options = (own: string | null, other: string | null) => [
		{ value: "", label: "— none —" },
		...fields.filter((f) => f !== other).map((f) => ({ value: f, label: f })),
		// A picked variable that stopped qualifying (its type was changed)
		// stays listed, so the picker shows it and it can be changed.
		...(own && own !== other && !fields.includes(own) ? [{ value: own, label: own }] : []),
	]
	const mappedClass = "text-vc-section-header font-semibold"
	return (
		<div role="group" aria-labelledby={headerId} className={rowGroup(divided)}>
			<div className="flex items-center justify-between gap-2">
				<span id={headerId} className="vc-group-header">
					Interval {n}
					{role && ` · ${role}`}
				</span>
				<IconButton
					onClick={onRemove}
					className="px-1"
					title="Remove"
					aria-label={`Remove interval ${n}`}
				>
					×
				</IconButton>
			</div>
			<SelectInput
				label="From"
				labelClassName={LABEL_COL}
				value={pair.from ?? ""}
				options={options(pair.from, pair.to)}
				onChange={(next) => onPick("from", next)}
				disabled={disabled}
				selectClassName={`min-w-0 flex-1 ${pair.from ? mappedClass : "vc-text"}`}
			/>
			<SelectInput
				label="To"
				labelClassName={LABEL_COL}
				value={pair.to ?? ""}
				options={options(pair.to, pair.from)}
				onChange={(next) => onPick("to", next)}
				disabled={disabled}
				selectClassName={`min-w-0 flex-1 ${pair.to ? mappedClass : "vc-text"}`}
			/>
		</div>
	)
}
