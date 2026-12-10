import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { NumberInput } from "../../../../../components/ui/NumberInput"
import { ResetLink } from "../../../../../components/ui/ResetLink"

/** One number per level of a category, each showing what that level draws
 *  with: its own value where one is set (the row's changed dot and Reset),
 *  else the spread every unset level takes. Size's "Size per category"
 *  and Angle's "Angle per category" are this one control. */
export const LevelValueRows = ({
	title,
	levels,
	spreadFor,
	overrides,
	setOverride,
	min,
	max,
	step,
	suffix,
}: {
	title: string
	/** The levels in rank order (the pinned order, else first seen). */
	levels: readonly string[]
	/** What a level with no value of its own draws with. */
	spreadFor: (level: string) => number
	overrides: Readonly<Record<string, number>>
	/** `null` clears a level's own value. */
	setOverride: (level: string, value: number | null) => void
	min: number
	max: number
	step: number
	suffix: string
}) => (
	<div className="flex flex-col gap-2">
		<span className="vc-group-header">{title}</span>
		{levels.map((value) => {
			const overridden = overrides[value] !== undefined
			const current = overrides[value] ?? Math.round(spreadFor(value) * 10) / 10
			return (
				<div key={value} className="flex items-center gap-2 text-sm">
					<NumberInput
						label={value}
						labelClassName={`${LABEL_COL} truncate`}
						changed={overridden}
						value={current}
						min={min}
						max={max}
						step={step}
						onChange={(n) => {
							if (n >= min && n <= max) setOverride(value, n)
						}}
						inputClassName="w-20"
						suffix={suffix}
					/>
					{overridden && <ResetLink onClick={() => setOverride(value, null)} />}
				</div>
			)
		})}
	</div>
)
