import { useAtomValue } from "jotai"
import { CollapsibleSubsection } from "../../../../../components/ui/CollapsibleSubsection"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { NumberInput } from "../../../../../components/ui/NumberInput"
import { ResetLink } from "../../../../../components/ui/ResetLink"
import { Segmented } from "../../../../../components/ui/Segmented"
import { Select } from "../../../../../components/ui/Select"
import { SelectInput } from "../../../../../components/ui/SelectInput"
import {
	PX_PER_UNIT,
	UNIT_OPTIONS,
	UNIT_STEP,
	pxToUnit,
	type DisplayUnit,
} from "../../../lib/displayUnits"
import {
	DEFAULT_LEGEND_CONFIG,
	LEGEND_ORIENTATION_OPTIONS,
	LEGEND_POSITION_OPTIONS,
	legendStartingPosition,
	type LegendConfig,
	type LegendOwnConfig,
} from "../../../lib/labelsConfig"
import {
	legendCoordinateChanged,
	legendCoordinatePatch,
	legendCoordinateResetPatch,
	legendStartPatch,
} from "../../../lib/legendEdits"
import { legendBoxMeasures } from "../../../store/atoms"
import { type LegendPanelModel } from "./useLegendPanelModel"

/** The settings under "Position and arrangement" that light a legend's own
 *  changed dot while legends are formatted separately. */
const OWN_PROPERTY_FIELDS = [
	// A typed X / Y floats the legend, which sets its position too.
	"position",
	"width",
	"height",
	"orientation",
	"columns",
	"columnGap",
] as const satisfies ReadonlyArray<keyof LegendOwnConfig>

/** "Position and arrangement" — where the legend sits, its box size, and
 *  how its entries run. While legends are formatted separately, one
 *  sub-heading per legend, each with the same controls for its own box. */
export const LegendPropertiesSection = ({ m }: { m: LegendPanelModel }) => {
	const { merged, update, groupChanged, separate, legendBoxes } = m
	return (
		<CollapsibleSubsection
			title="Position and arrangement"
			changed={groupChanged("properties")}
		>
			{separate ? (
				legendBoxes.map((box) => (
					<CollapsibleSubsection
						key={box.key}
						title={box.title}
						changed={OWN_PROPERTY_FIELDS.some((f) => box.own[f] !== undefined)}
					>
						<LegendPropertiesControls
							merged={box.merged}
							update={box.update}
							boxKey={box.key}
						/>
					</CollapsibleSubsection>
				))
			) : (
				<LegendPropertiesControls merged={merged} update={update} boxKey="" />
			)}
		</CollapsibleSubsection>
	)
}

/** The controls for one legend box: the shared one (`boxKey` `""`), or one
 *  legend's own. */
const LegendPropertiesControls = ({
	merged,
	update,
	boxKey,
}: {
	merged: LegendConfig
	update: (next: Partial<LegendConfig>) => void
	/** Which box's rendered measurements the placeholders read
	 *  (`legendBoxMeasures`). */
	boxKey: string
}) => {
	const measures = legendBoxMeasures(boxKey)
	// "Legend width": px-truth (`merged.width`) shown in the user's display
	// unit. Blank = auto, with the RENDERED auto width (published by Legend
	// after each render) as the placeholder, so the first spinner click or
	// arrow key steps from the visible number instead of jumping to 0
	// ([[auto-input-step-from-displayed]] — NumberInput steps from a numeric
	// placeholder). The px value is stored UNROUNDED (7.5 cm = 283.46px) and
	// converted back at 4 decimals, so anything a user would type in cm / in
	// round-trips to the same number and NumberInput keeps the in-progress
	// text ("1.", "7.567") — it drops its draft whenever the value it gets
	// back differs from what was typed. The placeholder (auto width) shows
	// the friendlier 2-decimal form; the renderer rounds the px.
	const widthUnit: DisplayUnit = merged.widthUnit ?? "px"
	const autoLegendWidth = useAtomValue(measures.width)
	const widthToUnit = (px: number): number =>
		widthUnit === "px"
			? Math.round(px)
			: Number((px / PX_PER_UNIT[widthUnit]).toFixed(4))
	const widthValue = merged.width != null ? widthToUnit(merged.width) : null
	const widthPlaceholder =
		autoLegendWidth != null
			? String(
					widthUnit === "px"
						? Math.round(autoLegendWidth)
						: pxToUnit(autoLegendWidth, widthUnit)
				)
			: "Auto"
	// Stepper floor: the narrowest width the legend can still shrink to
	// (measured by Legend). Rounded UP in the display unit so a step never
	// lands below it. Typing stays unclamped.
	const minLegendWidth = useAtomValue(measures.minWidth)
	const toUnitCeil = (px: number, unit: DisplayUnit): number =>
		unit === "px"
			? Math.ceil(px)
			: Math.ceil((px / PX_PER_UNIT[unit]) * 10000) / 10000
	const widthMin =
		minLegendWidth != null ? toUnitCeil(minLegendWidth, widthUnit) : 0
	const commitWidthUnit = (n: number) =>
		update({ width: Math.max(0, n * PX_PER_UNIT[widthUnit]) })

	// "Legend height": same px-truth / display-unit / auto-placeholder scheme
	// as the width. The placeholder is the legend's natural height (default
	// row spacing); a typed height re-spaces the entry rows to fill it.
	const heightUnit: DisplayUnit = merged.heightUnit ?? "px"
	const autoLegendHeight = useAtomValue(measures.height)
	const heightValue =
		merged.height != null
			? heightUnit === "px"
				? Math.round(merged.height)
				: Number((merged.height / PX_PER_UNIT[heightUnit]).toFixed(4))
			: null
	const heightPlaceholder =
		autoLegendHeight != null
			? String(
					heightUnit === "px"
						? Math.round(autoLegendHeight)
						: pxToUnit(autoLegendHeight, heightUnit)
				)
			: "Auto"
	const minLegendHeight = useAtomValue(measures.minHeight)
	const heightMin =
		minLegendHeight != null ? toUnitCeil(minLegendHeight, heightUnit) : 0
	const commitHeightUnit = (n: number) =>
		update({ height: Math.max(0, n * PX_PER_UNIT[heightUnit]) })
	// X / Y. A preset legend (Right / Left / Top / Bottom) shows where it
	// sits as the placeholders — published by ChartCanvas after each layout —
	// and the first X or Y typed (or stepped: NumberInput steps from a
	// numeric placeholder) floats the legend from that spot. An old "Custom
	// coordinates" legend with X on auto (null = hug the plot's upper-right
	// corner) shows its own published X instead. 3 decimals keeps the
	// takeover shift sub-pixel at typical plot widths.
	const placed = useAtomValue(measures.placed)
	const autoInsideX = useAtomValue(measures.autoX)
	const floating = merged.position === "inside"
	const autoX = floating
		? autoInsideX != null
			? Math.round(autoInsideX * 1000) / 1000
			: null
		: (placed?.x ?? null)
	const autoY = floating ? null : (placed?.y ?? null)
	const setCoordinate = (axis: "x" | "y") => (value: number) =>
		update(legendCoordinatePatch(merged, axis, value, placed))
	const resetCoordinate = (axis: "x" | "y") => () =>
		update(legendCoordinateResetPatch(merged, axis))

	return (
		<>
			{/* Three groups: where the legend sits (Position, then X / Y to
			 *  move it from there), its box (width, height), and how its
			 *  entries run (orientation, columns). */}
			<div className="flex flex-col gap-2">
				<SelectInput
					label="Position"
					labelClassName={LABEL_COL}
					value={legendStartingPosition(merged)}
					options={LEGEND_POSITION_OPTIONS}
					onChange={(position) => update(legendStartPatch(position))}
					selectClassName="flex-1"
				/>
				<div className="flex items-center gap-2">
					<NumberInput
						label="X"
						labelClassName={LABEL_COL}
						value={floating ? (merged.insideX ?? null) : null}
						step={0.02}
						placeholder={autoX != null ? String(autoX) : "Auto"}
						onChange={setCoordinate("x")}
						onClear={resetCoordinate("x")}
						inputClassName="w-16"
					/>
					{legendCoordinateChanged(merged, "x") && (
						<ResetLink onClick={resetCoordinate("x")} />
					)}
				</div>
				<div className="flex items-center gap-2">
					<NumberInput
						label="Y"
						labelClassName={LABEL_COL}
						value={floating ? merged.insideY : null}
						step={0.02}
						placeholder={autoY != null ? String(autoY) : "Auto"}
						onChange={setCoordinate("y")}
						onClear={resetCoordinate("y")}
						inputClassName="w-16"
					/>
					{legendCoordinateChanged(merged, "y") && (
						<ResetLink onClick={resetCoordinate("y")} />
					)}
				</div>
			</div>

			{/* The box: a fixed width (px truth, shown in px / in / cm;
			 *  blank = auto; labels that stop fitting wrap onto extra lines
			 *  in the render) and a fixed height (the gap between stacked
			 *  entries stretches or tightens to fill it). */}
			<div className="vc-divider-group">
				<div className="flex items-center gap-2">
					<NumberInput
						label="Legend width"
						labelClassName={LABEL_COL}
						min={widthMin}
						step={UNIT_STEP[widthUnit]}
						value={widthValue}
						placeholder={widthPlaceholder}
						onChange={commitWidthUnit}
						onClear={() => update({ width: null })}
						inputClassName="w-20"
					/>
					<Select
						aria-label="Legend width unit"
						value={widthUnit}
						onChange={(e) =>
							update({ widthUnit: e.target.value as DisplayUnit })
						}
					>
						{UNIT_OPTIONS.map((u) => (
							<option key={u} value={u}>
								{u}
							</option>
						))}
					</Select>
					{merged.width != null && (
						<ResetLink onClick={() => update({ width: null })} />
					)}
				</div>
				<div className="flex items-center gap-2">
					<NumberInput
						label="Legend height"
						labelClassName={LABEL_COL}
						min={heightMin}
						step={UNIT_STEP[heightUnit]}
						value={heightValue}
						placeholder={heightPlaceholder}
						onChange={commitHeightUnit}
						onClear={() => update({ height: null })}
						inputClassName="w-20"
					/>
					<Select
						aria-label="Legend height unit"
						value={heightUnit}
						onChange={(e) =>
							update({ heightUnit: e.target.value as DisplayUnit })
						}
					>
						{UNIT_OPTIONS.map((u) => (
							<option key={u} value={u}>
								{u}
							</option>
						))}
					</Select>
					{merged.height != null && (
						<ResetLink onClick={() => update({ height: null })} />
					)}
				</div>
			</div>

			<div className="vc-divider-group">
				<div className="flex items-center gap-2 text-sm">
					<span className={LABEL_COL}>Orientation</span>
					<Segmented
						ariaLabel="Orientation"
						value={merged.orientation}
						segments={LEGEND_ORIENTATION_OPTIONS.map((o) => ({
							key: o.value,
							label: o.label,
						}))}
						onChange={(orientation) => update({ orientation })}
					/>
				</div>
				<div className="flex items-center gap-2">
					<NumberInput
						label="Legend columns"
						labelClassName={LABEL_COL}
						value={merged.columns ?? 1}
						min={1}
						max={6}
						step={1}
						clamp
						onChange={(columns) => update({ columns })}
						inputClassName="w-16"
					/>
					{(merged.columns ?? 1) !== (DEFAULT_LEGEND_CONFIG.columns ?? 1) && (
						<ResetLink
							onClick={() =>
								update({ columns: DEFAULT_LEGEND_CONFIG.columns })
							}
						/>
					)}
				</div>
				{(merged.columns ?? 1) > 1 && (
					<div className="flex items-center gap-2">
						<NumberInput
							label="Column gap"
							labelClassName={LABEL_COL}
							value={merged.columnGap ?? DEFAULT_LEGEND_CONFIG.columnGap ?? 24}
							min={-48}
							max={96}
							step={2}
							clamp
							onChange={(columnGap) => update({ columnGap })}
							inputClassName="w-16"
							suffix="px"
						/>
						{(merged.columnGap ?? DEFAULT_LEGEND_CONFIG.columnGap) !==
							DEFAULT_LEGEND_CONFIG.columnGap && (
							<ResetLink
								onClick={() =>
									update({ columnGap: DEFAULT_LEGEND_CONFIG.columnGap })
								}
							/>
						)}
					</div>
				)}
			</div>
		</>
	)
}
