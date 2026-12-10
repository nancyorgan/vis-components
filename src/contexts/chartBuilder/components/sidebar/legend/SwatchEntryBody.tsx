import { Checkbox } from "../../../../../components/ui/Checkbox"
import { ColorInput } from "../../../../../components/ui/ColorInput"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { NumberInput } from "../../../../../components/ui/NumberInput"
import { ResetLink } from "../../../../../components/ui/ResetLink"
import type { SwatchElementSettings, SwatchForm, SwatchGroupKey } from "../../../lib/labelsConfig"
import { swatchGroupPatch } from "../../../lib/legendEdits"
import type { SwatchElementResolved } from "../../../lib/legend/swatchSettings"
import { SwatchShapePicker } from "../SwatchShapePicker"
import { SwatchBreaksRows } from "./LegendBreaksRows"
import { type SwatchEntryPlan } from "./legendSwatchPlan"
import { PatternFillRows } from "./PatternFillRows"
import { type LegendPanelModel } from "./useLegendPanelModel"

const GROUP_TITLE: Record<SwatchGroupKey, string> = {
	patch: "Patch",
	line: "Line",
	point: "Point",
	label: "Label",
}

/** An element has a row to show. */
const hasRows = (e: SwatchElementResolved): boolean =>
	!!(e.shown || e.shape || e.size || e.color || e.outlineWidth || e.outlineColor || e.length)

/** A rider's switch: what the chart draws on what the legend decodes. */
const SHOWN_LABEL: Record<SwatchGroupKey, string> = {
	patch: "Show the fill",
	line: "Show the line",
	point: "Show the points",
	label: "Show the labels",
}

/** One element's rows: Swatch shape, size, color, outline thickness and
 *  color, a line's length — exactly those its resolver offers
 *  (`lib/legend/swatchSettings`), each showing what the legend draws, its
 *  default as the placeholder. */
const ElementRows = ({
	m,
	entry,
	el,
}: {
	m: LegendPanelModel
	entry: SwatchEntryPlan
	el: SwatchElementResolved
}) => {
	const { merged, update } = m
	const set = <P extends keyof SwatchElementSettings>(
		prop: P,
		value: SwatchElementSettings[P] | null,
		opts: { auto?: SwatchElementSettings[P] | null; legacy?: boolean } = {}
	) => update(swatchGroupPatch(merged, entry.key, el.group, prop, value, opts))
	const autoColor = entry.autoColor(el.group)
	const { shape, size, color, outlineWidth, outlineColor, length, shown } = el
	return (
		<>
			{shown && (
				<Checkbox
					label={SHOWN_LABEL[el.group]}
					checked={shown.value}
					changed={shown.stored}
					onChange={(next) => set("shown", next, { auto: shown.auto })}
				/>
			)}
			{shape && (
				<div className="flex items-start gap-2">
					<span className={`${LABEL_COL} shrink-0 pt-1 text-sm`}>Swatch shape</span>
					{/* Chips start on the label's row and wrap onto the control
					 *  column (MapsSection's no-data pattern row). */}
					<SwatchShapePicker
						value={shape.value}
						defaultShape={shape.auto}
						defaultNote={shape.note === "mark" ? "as the mark" : "theme default"}
						options={shape.options}
						onChange={(next: SwatchForm) =>
							set("shape", next === null ? "rect" : next, {
								auto: shape.auto === null ? "rect" : shape.auto,
								legacy: shape.legacy,
							})
						}
					/>
				</div>
			)}
			{size && (
				<div className="flex items-center gap-2">
					<NumberInput
						label="Swatch size"
						labelClassName={LABEL_COL}
						value={size.value}
						min={3}
						max={20}
						step={1}
						clamp
						onChange={(n) => set("size", n, { legacy: size.legacy })}
						suffix="px"
					/>
					{size.stored && <ResetLink onClick={() => set("size", null, { legacy: size.legacy })} />}
				</div>
			)}
			{color && (
				<div className="flex flex-wrap items-center gap-2">
					{/* Empty follows the legend's default (its placeholder). */}
					<ColorInput
						label="Swatch color"
						labelClassName={LABEL_COL}
						value={color.stored ? color.value : null}
						placeholder={autoColor.toUpperCase()}
						onClear={() => set("color", null, { legacy: color.legacy })}
						onChange={(c) => set("color", c, { legacy: color.legacy })}
						showHexInput
					/>
					{color.stored && <ResetLink onClick={() => set("color", null, { legacy: color.legacy })} />}
				</div>
			)}
			{length && (
				<div className="flex items-center gap-2">
					<NumberInput
						label="Line length"
						labelClassName={LABEL_COL}
						value={length.value}
						placeholder="Auto"
						min={4}
						max={60}
						step={1}
						clamp
						onChange={(n) => set("length", n)}
						suffix="px"
					/>
					{length.stored && <ResetLink onClick={() => set("length", null)} />}
				</div>
			)}
			{outlineWidth && (
				<div className="flex items-center gap-2">
					<NumberInput
						label="Outline thickness"
						labelClassName={LABEL_COL}
						value={outlineWidth.value}
						min={0}
						max={10}
						step={0.5}
						clamp
						onChange={(w) => set("outlineWidth", w, { auto: outlineWidth.auto, legacy: outlineWidth.legacy })}
						inputClassName="w-16"
						suffix="px"
					/>
					{outlineWidth.stored && (
						<ResetLink onClick={() => set("outlineWidth", null, { legacy: outlineWidth.legacy })} />
					)}
				</div>
			)}
			{outlineColor && (
				<div className="flex flex-wrap items-center gap-2">
					<ColorInput
						label="Outline color"
						labelClassName={LABEL_COL}
						value={outlineColor.stored ? outlineColor.value : null}
						placeholder={outlineColor.auto.toUpperCase()}
						onClear={() => set("outlineColor", null, { legacy: outlineColor.legacy })}
						onChange={(c) => set("outlineColor", c, { auto: outlineColor.auto, legacy: outlineColor.legacy })}
						showHexInput
					/>
					{outlineColor.stored && (
						<ResetLink onClick={() => set("outlineColor", null, { legacy: outlineColor.legacy })} />
					)}
				</div>
			)}
		</>
	)
}

/** One drawn legend's rows under "Swatch": a group per element the swatch
 *  draws — Patch, Line, Point, Label (Nancy, 2026-12-09) — each with the
 *  settings that change it and decode nothing; with one element, its rows
 *  alone. Then pattern tiles' colors where they are the fill, and a
 *  quantitative legend's Swatches (its breaks). */
export const SwatchEntryBody = ({ m, entry }: { m: LegendPanelModel; entry: SwatchEntryPlan }) => {
	const { swatch, breaksField, content } = entry
	const shown = swatch.elements.filter(hasRows)
	// The Size legend draws at least 3 stops.
	const sizeOnly = content.legend.entries.length === 1 && content.legend.entries[0]?.key === "area"
	return (
		<div className="flex flex-col gap-1 text-sm">
			{shown.length === 1 && shown[0] ? (
				<ElementRows m={m} entry={entry} el={shown[0]} />
			) : (
				shown.map((el) => (
					<div key={el.group} className="vc-divider-group" data-swatch-group={el.group}>
						<span className="vc-group-header">{GROUP_TITLE[el.group]}</span>
						<ElementRows m={m} entry={entry} el={el} />
					</div>
				))
			)}
			{/* No Color in the legend, Pattern tiles fill it: the tiles'
			 *  Background and Pattern color (per-level picks from the Pattern
			 *  menu still win). */}
			{swatch.patternRows && <PatternFillRows m={m} />}
			{breaksField && (
				<SwatchBreaksRows m={m} field={breaksField} countLabel="Swatches" floorCount={sizeOnly ? 3 : 2} />
			)}
		</div>
	)
}
