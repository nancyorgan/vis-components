import { ColorInput as UiColorInput } from "../../../../components/ui/ColorInput"
import { NumberInput as UiNumberInput } from "../../../../components/ui/NumberInput"
import { intervalAutoColors } from "../../../chartBuilder/lib/colorSlotDefaults"
import { intervalLineDefaultWidth } from "../../../chartBuilder/lib/intervals"
import { OVERLAY_LINE_THICKNESS_MAX } from "../../../chartBuilder/lib/thicknessRanges"
import { ColorInput, Section, SectionGroup, THEME_LABEL_CLASS } from "./controls"
import type { ThemeSectionProps } from "./types"

/** An Interval color the theme may leave empty: empty follows the marks'
 *  color (the placeholder shows what it becomes for a chart in the theme's
 *  own fill color). No palette picker, as on the rest of this page. */
const IntervalColorRow = ({
	label,
	field,
	placeholder,
	theme,
	set,
}: {
	label: string
	field: "intervalLineColor" | "intervalFillColor"
	placeholder: string
	theme: ThemeSectionProps["theme"]
	set: ThemeSectionProps["set"]
}) => (
	<UiColorInput
		label={label}
		labelClassName={THEME_LABEL_CLASS}
		showPalettePicker={false}
		value={theme[field] ?? null}
		placeholder={placeholder.toUpperCase()}
		onChange={(c) => set(field, c)}
		onClear={() => set(field, undefined)}
	/>
)

/** An Interval thickness the theme may leave empty: empty is the built-in
 *  default for its kind (the placeholder) — what `intervalLineDefaultWidth`
 *  returns with no theme value. */
const IntervalThicknessRow = ({
	label,
	field,
	placeholder,
	theme,
	set,
}: {
	label: string
	field: "intervalLineThickness" | "intervalOutlineThickness"
	placeholder: number
	theme: ThemeSectionProps["theme"]
	set: ThemeSectionProps["set"]
}) => (
	<UiNumberInput
		label={label}
		labelClassName={THEME_LABEL_CLASS}
		value={theme[field] ?? null}
		placeholder={String(placeholder)}
		stepBase={placeholder}
		onChange={(v) => set(field, v)}
		onClear={() => set(field, undefined)}
		min={0}
		max={OVERLAY_LINE_THICKNESS_MAX}
		step={0.5}
		clamp
		suffix="px"
		inputClassName="w-20"
	/>
)

export const DistributionRegressionSection = ({
	theme,
	set,
	isReadOnly,
}: ThemeSectionProps) => {
	// What the Interval rows become while empty, for a chart whose marks
	// draw in the theme's fill color: the same derivation the chart uses
	// (a box's or a bar's body; a band keeps the marks' color at 0.3).
	const auto = intervalAutoColors(theme.defaultFill, "box", {}, theme)
	return (
		<SectionGroup title="Distribution, regression and intervals" isReadOnly={isReadOnly}>
			{/* Distribution overlay defaults */}
			<Section title="Distribution overlay">
				<p className="text-sm vc-muted">
					Stroke and fill used by violin and box-plot overlays when first
					enabled on a chart&apos;s value axis.
				</p>
				<ColorInput
					label="Stroke"
					value={theme.distributionOverlayStroke}
					onChange={(v) => set("distributionOverlayStroke", v)}
				/>
				<ColorInput
					label="Fill"
					value={theme.distributionOverlayFill}
					onChange={(v) => set("distributionOverlayFill", v)}
				/>
			</Section>

			{/* Regression overlay defaults */}
			<Section title="Regression line">
				<p className="text-sm vc-muted">
					Line stroke and confidence-band fill used by the scatter
					regression line when first enabled.
				</p>
				<ColorInput
					label="Line"
					value={theme.regressionStroke}
					onChange={(v) => set("regressionStroke", v)}
				/>
				<ColorInput
					label="Band fill"
					value={theme.regressionCiFill}
					onChange={(v) => set("regressionCiFill", v)}
				/>
			</Section>

			{/* Interval defaults (the Interval row's error bars, bands, boxes,
			    bars, segments and ticks) */}
			<Section title="Intervals">
				<p className="text-sm vc-muted">
					Colors of the Interval row&apos;s marks while nothing is mapped to
					Color: the line draws error bars, segments, ticks and outlines,
					the fill draws bands, bars and boxes. Leave empty to follow the
					marks&apos; color (the fill takes a pale version of it). The
					thicknesses apply while a chart sets none of its own in Size →
					Interval line: one for error bars, segments and ticks, one for
					a box&apos;s or a bar&apos;s outline. Leave empty for 3 px and
					1 px.
				</p>
				<IntervalColorRow
					label="Interval line"
					field="intervalLineColor"
					placeholder={auto.line}
					theme={theme}
					set={set}
				/>
				<IntervalColorRow
					label="Interval fill"
					field="intervalFillColor"
					placeholder={auto.fill}
					theme={theme}
					set={set}
				/>
				<IntervalThicknessRow
					label="Line thickness"
					field="intervalLineThickness"
					placeholder={intervalLineDefaultWidth("errorBars", null)}
					theme={theme}
					set={set}
				/>
				<IntervalThicknessRow
					label="Outline thickness"
					field="intervalOutlineThickness"
					placeholder={intervalLineDefaultWidth("box", null)}
					theme={theme}
					set={set}
				/>
			</Section>
		</SectionGroup>
	)
}
