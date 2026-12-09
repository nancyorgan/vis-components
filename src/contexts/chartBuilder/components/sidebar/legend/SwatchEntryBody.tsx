import { ColorInput } from "../../../../../components/ui/ColorInput"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { NumberInput } from "../../../../../components/ui/NumberInput"
import { ResetLink } from "../../../../../components/ui/ResetLink"
import {
	swatchColorPatch,
	swatchOutlineColorPatch,
	swatchOutlineWidthPatch,
	swatchShapePatch,
	swatchSizePatch,
} from "../../../lib/legendEdits"
import { SwatchShapePicker } from "../SwatchShapePicker"
import { SwatchBreaksRows } from "./LegendBreaksRows"
import { type SwatchEntryPlan } from "./legendSwatchPlan"
import { PatternFillRows } from "./PatternFillRows"
import { type LegendPanelModel } from "./useLegendPanelModel"

/** One drawn legend's rows under "Swatch" — exactly the swatch properties
 *  its resolver (`lib/legendSwatch`) offers, each showing what the legend
 *  draws, with the default as its placeholder: Swatch shape, Swatch size,
 *  Swatch color, Background / Pattern color, Outline thickness, Outline
 *  color, and a quantitative legend's Swatches (its breaks). Every row
 *  writes the legend's own entry, keyed by its lead key. */
export const SwatchEntryBody = ({ m, entry }: { m: LegendPanelModel; entry: SwatchEntryPlan }) => {
	const { merged, update, theme } = m
	const { swatch, breaksField, section } = entry
	const { key, shape, size, color, outlineWidth, outlineColor } = swatch
	const setColor = (c: string | null) => update(swatchColorPatch(merged, key, c, color.auto, color.legacy))
	const setOutlineColor = (c: string | null) =>
		update(swatchOutlineColorPatch(merged, key, c, outlineColor.auto, outlineColor.legacy))
	const setOutlineWidth = (w: number | null) =>
		update(swatchOutlineWidthPatch(merged, key, w, theme, outlineWidth.auto, outlineWidth.legacy))
	const setSize = (n: number | null) => update(swatchSizePatch(merged, key, n, theme, size.legacy))
	// The Size legend draws at least 3 stops.
	const sizeOnly = section.kind === "single" && section.channel === "area"
	return (
		<div className="flex flex-col gap-1 text-sm">
			{shape.offered && (
				<div className="flex items-start gap-2">
					<span className={`${LABEL_COL} shrink-0 pt-1 text-sm`}>Swatch shape</span>
					{/* Chips start on the label's row and wrap onto the control
					 *  column (MapsSection's no-data pattern row). */}
					<SwatchShapePicker
						value={shape.value}
						defaultShape={shape.auto}
						defaultNote={shape.note === "mark" ? "as the mark" : "theme default"}
						options={shape.options}
						onChange={(next) => update(swatchShapePatch(merged, key, next, theme, shape.auto, shape.legacy))}
					/>
				</div>
			)}
			{size.offered && (
				<div className="flex items-center gap-2">
					<NumberInput
						label="Swatch size"
						labelClassName={LABEL_COL}
						value={size.value}
						min={3}
						max={20}
						step={1}
						clamp
						onChange={setSize}
						suffix="px"
					/>
					{size.stored && <ResetLink onClick={() => setSize(null)} />}
				</div>
			)}
			{color.offered && (
				<div className="flex flex-wrap items-center gap-2">
					{/* Empty follows the legend's default (its placeholder). */}
					<ColorInput
						label="Swatch color"
						labelClassName={LABEL_COL}
						value={color.stored ? color.value : null}
						placeholder={color.auto.toUpperCase()}
						onClear={() => setColor(null)}
						onChange={setColor}
						showHexInput
					/>
					{color.stored && <ResetLink onClick={() => setColor(null)} />}
				</div>
			)}
			{/* No Color in the legend, Pattern tiles fill it: the tiles'
			 *  Background and Pattern color (per-level picks from the Pattern
			 *  menu still win). */}
			{swatch.pattern && <PatternFillRows m={m} />}
			{outlineWidth.offered && (
				<div className="flex items-center gap-2">
					<NumberInput
						label="Outline thickness"
						labelClassName={LABEL_COL}
						value={outlineWidth.value}
						min={0}
						max={10}
						step={0.5}
						clamp
						onChange={setOutlineWidth}
						inputClassName="w-16"
						suffix="px"
					/>
					{outlineWidth.stored && <ResetLink onClick={() => setOutlineWidth(null)} />}
				</div>
			)}
			{outlineColor.offered && (
				<div className="flex flex-wrap items-center gap-2">
					<ColorInput
						label="Outline color"
						labelClassName={LABEL_COL}
						value={outlineColor.stored ? outlineColor.value : null}
						placeholder={outlineColor.auto.toUpperCase()}
						onClear={() => setOutlineColor(null)}
						onChange={setOutlineColor}
						showHexInput
					/>
					{outlineColor.stored && <ResetLink onClick={() => setOutlineColor(null)} />}
				</div>
			)}
			{breaksField && (
				<SwatchBreaksRows m={m} field={breaksField} countLabel="Swatches" floorCount={sizeOnly ? 3 : 2} />
			)}
		</div>
	)
}
