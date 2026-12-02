import { ColorInput as UiColorInput } from "../../../../components/ui/ColorInput"
import { intervalAutoColors } from "../../../chartBuilder/lib/colorSlotDefaults"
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
					marks&apos; color (the fill takes a pale version of it).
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
			</Section>
		</SectionGroup>
	)
}
