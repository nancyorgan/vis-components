import { useId } from "react"
import { Checkbox } from "../../../../../components/ui/Checkbox"
import { CollapsibleSubsection } from "../../../../../components/ui/CollapsibleSubsection"
import { ColorInput } from "../../../../../components/ui/ColorInput"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { NumberInput } from "../../../../../components/ui/NumberInput"
import { Radio } from "../../../../../components/ui/RadioGroup"
import { ResetLink } from "../../../../../components/ui/ResetLink"
import { rowGroup } from "../../../../../components/ui/rowGroup"
import {
	LEGEND_SIDES,
	inheritedLegendPadding,
	legendPaddingPosition,
	themeLegendBackground,
	themeLegendBackgroundPatch,
	type LegendConfig,
	type LegendOwnConfig,
	type LegendSide,
	withLegendPadding,
} from "../../../lib/labelsConfig"
import { withCustomBackground } from "../../../lib/backgroundFill"
import { ThemeDefaultBackgroundLabel } from "../ThemeDefaultBackgroundLabel"
import { type LegendPanelModel } from "./useLegendPanelModel"

const LEGEND_SIDE_LABEL: Record<LegendSide, string> = {
	top: "Top",
	right: "Right",
	bottom: "Bottom",
	left: "Left",
}

/** The settings under "Box" that light a legend's own changed dot while
 *  legends are formatted separately. */
const ownBoxChanged = (own: LegendOwnConfig): boolean =>
	own.showBorder !== undefined ||
	own.borderColor !== undefined ||
	own.borderRadius !== undefined ||
	own.background !== undefined ||
	Object.keys(own.padding ?? {}).length > 0

/** "Box" — the legend box's fill, border and per-side margins. While legends
 *  are formatted separately, one sub-heading per legend, each with the same
 *  controls for its own box. */
export const LegendBoxSection = ({ m }: { m: LegendPanelModel }) => {
	const { merged, update, theme, themeLegend, groupChanged, separate, legendBoxes } = m
	return (
		<CollapsibleSubsection title="Box" changed={groupChanged("box")}>
			{separate ? (
				legendBoxes.map((box) => (
					<CollapsibleSubsection
						key={box.key}
						title={box.title}
						changed={ownBoxChanged(box.own)}
					>
						<LegendBoxControls
							merged={box.merged}
							update={box.update}
							theme={theme}
							themeLegend={themeLegend}
							shared={merged}
						/>
					</CollapsibleSubsection>
				))
			) : (
				<LegendBoxControls
					merged={merged}
					update={update}
					theme={theme}
					themeLegend={themeLegend}
				/>
			)}
		</CollapsibleSubsection>
	)
}

/** The controls for one legend box: the shared one, or one legend's own
 *  (then `shared` is the shared config its unset settings come from). */
const LegendBoxControls = ({
	merged,
	update,
	theme,
	themeLegend,
	shared,
}: {
	merged: LegendConfig
	update: (next: Partial<LegendConfig>) => void
	theme: LegendPanelModel["theme"]
	themeLegend: LegendPanelModel["themeLegend"]
	shared?: LegendConfig
}) => {
	const bgName = useId()
	// Box "Margins": blank = inherit — the theme's margin, else automatic for
	// the current position (shown as the placeholder); a cleared side drops
	// out of the sparse record.
	const setPadding = (side: LegendSide, px: number | null) =>
		update({ padding: withLegendPadding(merged.padding, side, px) })
	// Background: "Theme default" follows Settings → Themes → Legend → Box
	// live (no stored value); "Custom" stores this chart's color + opacity.
	const themeBg = themeLegendBackground(theme)
	const custom = merged.background ?? null
	const setCustom = (next: Partial<NonNullable<LegendConfig["background"]>>) =>
		update({ background: withCustomBackground(custom, next, themeBg) })

	return (
		<>
			<fieldset className="flex flex-col gap-1 text-sm">
				<legend className="mb-1 vc-text">Background</legend>
				<Radio
					name={bgName}
					label={<ThemeDefaultBackgroundLabel fill={themeBg} />}
					checked={custom === null}
					onChange={() => update(themeLegendBackgroundPatch(shared ?? {}, !!shared))}
				/>
				<Radio
					name={bgName}
					label="Custom"
					checked={custom !== null}
					onChange={() => setCustom({})}
				/>
			</fieldset>
			{custom && (
				<>
					<ColorInput
						label="Color"
						labelClassName={LABEL_COL}
						value={custom.color}
						onChange={(color) => setCustom({ color })}
					/>
					<NumberInput
						label="Opacity"
						labelClassName={LABEL_COL}
						value={custom.opacity}
						min={0}
						max={1}
						step={0.05}
						clamp
						onChange={(opacity) => setCustom({ opacity: Math.min(Math.max(opacity, 0), 1) })}
						inputClassName="w-16"
					/>
				</>
			)}

			{/* Border alone is one row and joins the Background rows; its
			 *  radius, thickness and color make it a group of its own. */}
			<div className={rowGroup(merged.showBorder)}>
				<Checkbox
					label="Border"
					checked={merged.showBorder}
					onChange={(showBorder) => update({ showBorder })}
				/>
				{merged.showBorder && (
					<>
						<div className="flex items-center gap-2">
							<NumberInput
								label="Corner radius"
								labelClassName={LABEL_COL}
								value={merged.borderRadius}
								min={0}
								step={1}
								onChange={(borderRadius) => update({ borderRadius })}
								inputClassName="w-16"
								suffix="px"
							/>
							{merged.borderRadius !== themeLegend.borderRadius && (
								<ResetLink
									onClick={() =>
										update({ borderRadius: themeLegend.borderRadius })
									}
								/>
							)}
						</div>
						<div className="flex flex-wrap items-center gap-2">
							<ColorInput
								label="Border color"
								labelClassName={LABEL_COL}
								value={merged.borderColor}
								onChange={(borderColor) => update({ borderColor })}
							/>
							{merged.borderColor !== themeLegend.borderColor && (
								<ResetLink
									onClick={() =>
										update({ borderColor: themeLegend.borderColor })
									}
								/>
							)}
						</div>
					</>
				)}
			</div>

			{/* Margins — space between the box's edge and its contents,
			 *  per side. Blank = the theme's margin, else automatic (12 px
			 *  inside the plot, 16 px outside), shown as the placeholder. */}
			<div className="vc-divider-group" data-legend-margins>
				<span className="vc-group-header">Margins</span>
				{LEGEND_SIDES.map((side) => {
					const px = merged.padding?.[side]
					return (
						<div key={side} className="flex items-center gap-2">
							<NumberInput
								label={LEGEND_SIDE_LABEL[side]}
								labelClassName={LABEL_COL}
								value={px ?? null}
								onChange={(v) => setPadding(side, v)}
								onClear={() => setPadding(side, null)}
								placeholder={String(
									inheritedLegendPadding(
										legendPaddingPosition(merged),
										theme.legendPadding,
										side,
									),
								)}
								min={0}
								step={1}
								clamp
								inputClassName="w-16"
								suffix="px"
							/>
							{px != null && (
								<ResetLink
									ariaLabel={`Reset ${side} margin`}
									onClick={() => setPadding(side, null)}
								/>
							)}
						</div>
					)
				})}
			</div>
		</>
	)
}
