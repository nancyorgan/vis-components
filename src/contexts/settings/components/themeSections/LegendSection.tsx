import { SwatchShapePicker } from "../../../chartBuilder/components/sidebar/SwatchShapePicker"
import {
	DEFAULT_LEGEND_CONFIG,
	DEFAULT_LEGEND_NEUTRAL_STROKE,
	LEGEND_AUTO_PADDING,
	LEGEND_ORIENTATION_OPTIONS,
	LEGEND_POSITION_OPTIONS,
	LEGEND_SIDES,
	legendAutoPadding,
	legendStartingPosition,
	resolveGradientBarStyle,
	themeLegendBackground,
	withLegendPadding,
	type LegendBackground,
	type LegendOrientation,
	type LegendPosition,
	type LegendSide,
} from "../../../chartBuilder/lib/labelsConfig"
import { legendConfigFromTheme } from "../../../chartBuilder/lib/themeConfig"
import { Checkbox } from "../../../../components/ui/Checkbox"
import { ColorInput as UiColorInput } from "../../../../components/ui/ColorInput"
import { NumberInput as UiNumberInput } from "../../../../components/ui/NumberInput"
import {
	AlignmentRow,
	ColorInput,
	NumberInput,
	Section,
	SectionGroup,
	SelectInput,
	THEME_LABEL_CLASS,
} from "./controls"
import type { ThemeSectionProps } from "./types"
import { Radio } from "../../../../components/ui/RadioGroup"

const SIDE_LABEL: Record<LegendSide, string> = {
	top: "Top",
	right: "Right",
	bottom: "Bottom",
	left: "Left",
}

const GRADIENT_STYLE_OPTIONS = [
	{ value: "bar", label: "Show gradient bar" },
	{ value: "swatches", label: "Show swatches" },
]

/** Settings → Themes → Legend. Layout / Border / gradient style are SEEDED
 *  into a chart's legend config when it's created or switched onto the
 *  theme (`legendConfigFromTheme`); the box Background and Margins and the
 *  gradient-bar look follow the theme LIVE (`resolveLegendBackground`,
 *  `resolveLegendPadding`, `resolveGradientBarStyle`). An unset field
 *  shows the built-in default. Labels match the sidebar's Legend panel. */
export const LegendSection = ({ theme, set, isReadOnly }: ThemeSectionProps) => {
	const seed = legendConfigFromTheme(theme)
	const bar = resolveGradientBarStyle(DEFAULT_LEGEND_CONFIG, theme)
	// The break labels with no alignment set: centered under a horizontal
	// bar, left beside a vertical one.
	const autoLabelAlign = seed.orientation === "horizontal" ? "center" : "left"
	// Background: one color at one opacity. A theme with no color (older
	// themes' "Transparent") shows white at 0; an edit writes both.
	const bg = themeLegendBackground(theme)
	const setBg = (next: Partial<LegendBackground>) => {
		const v = { ...bg, ...next }
		set("legendBackgroundColor", v.color)
		set("legendBackgroundOpacity", v.opacity)
	}
	return (
		<SectionGroup title="Legend" isReadOnly={isReadOnly}>
			<Section title="Layout">
				<p className="text-xs vc-muted">
					Where a new chart&apos;s legend sits and how its entries flow. Copied
					in when a chart is created or switched to this theme.
				</p>
				<SelectInput
					label="Position"
					value={legendStartingPosition(seed)}
					options={[...LEGEND_POSITION_OPTIONS]}
					onChange={(v) => set("legendPosition", v as LegendPosition)}
				/>
				<SelectInput
					label="Orientation"
					value={seed.orientation}
					options={[...LEGEND_ORIENTATION_OPTIONS]}
					onChange={(v) => set("legendOrientation", v as LegendOrientation)}
				/>
			</Section>
			<Section title="Box">
				<p className="text-xs vc-muted">
					The legend box&apos;s background. Every chart whose Legend → Box →
					Background is &quot;Theme default&quot; follows these. Opacity 0
					leaves the box transparent.
				</p>
				<ColorInput
					label="Background color"
					value={bg.color}
					onChange={(v) => setBg({ color: v })}
				/>
				<NumberInput
					label="Background opacity"
					value={bg.opacity}
					min={0}
					max={1}
					step={0.05}
					onChange={(v) => setBg({ opacity: Math.min(Math.max(v, 0), 1) })}
				/>
				<Checkbox
					label="Border"
					checked={seed.showBorder}
					onChange={(v) => set("legendShowBorder", v)}
					className="mt-2"
				/>
				{seed.showBorder && (
					<>
						<NumberInput
							label="Corner radius"
							value={seed.borderRadius}
							min={0}
							max={50}
							step={1}
							suffix="px"
							onChange={(v) => set("legendBorderRadius", Math.max(0, v))}
						/>
						<ColorInput
							label="Border color"
							value={seed.borderColor}
							onChange={(v) => set("legendBorderColor", v)}
						/>
					</>
				)}
				<span className="vc-group-header pt-1">Margins</span>
				<p className="text-xs vc-muted">
					Space between the legend box&apos;s edge and its contents. Charts
					follow these unless they set their own in Legend → Box. A blank
					side is automatic: {LEGEND_AUTO_PADDING.outside} px beside the
					chart, {LEGEND_AUTO_PADDING.inside} px inside the plot.
				</p>
				{LEGEND_SIDES.map((side) => {
					const px = theme.legendPadding?.[side]
					return (
						<UiNumberInput
							key={side}
							label={SIDE_LABEL[side]}
							labelClassName={THEME_LABEL_CLASS}
							value={px ?? null}
							onChange={(v) =>
								set("legendPadding", withLegendPadding(theme.legendPadding, side, v))
							}
							onClear={() =>
								set("legendPadding", withLegendPadding(theme.legendPadding, side, null))
							}
							placeholder="auto"
							stepBase={legendAutoPadding(seed.position)}
							min={0}
							step={1}
							clamp
							suffix="px"
							inputClassName="w-20"
						/>
					)
				})}
			</Section>
			<Section title="Swatch color">
				<p className="text-xs vc-muted">
					Default fill and outline for length / angle / area / opacity
					legend swatches when they render alongside a gradient (no hue
					color to inherit). The outline applies to the area (size)
					swatch. Stroke is the color a legend line or outline takes when
					no color encoding speaks for it: the shape legend&apos;s glyph
					outlines, and a thickness, part or interval legend&apos;s lines
					whose color varies by another variable. Per-visual overrides
					live in Legend.
				</p>
				<ColorInput
					label="Fill"
					value={theme.legendSwatchColor}
					onChange={(v) => set("legendSwatchColor", v)}
				/>
				<ColorInput
					label="Outline"
					value={theme.legendSwatchStroke}
					onChange={(v) => set("legendSwatchStroke", v)}
				/>
				{/* Optional: empty is the dark stroke legends have always
				    drawn (`resolveLegendNeutralStroke`). */}
				<UiColorInput
					label="Stroke"
					labelClassName={THEME_LABEL_CLASS}
					showPalettePicker={false}
					value={theme.legendNeutralStroke ?? null}
					placeholder={DEFAULT_LEGEND_NEUTRAL_STROKE.toUpperCase()}
					onChange={(c) => set("legendNeutralStroke", c)}
					onClear={() => set("legendNeutralStroke", undefined)}
				/>
			</Section>
			<Section title="Legend swatches">
				<p className="text-xs vc-muted">
					What the discrete swatches of a color, saturation, brightness,
					pattern, opacity, or rug legend start as. A shape encoding keeps
					its own glyphs. Legend&apos;s Swatches groups override
					these per visual.
				</p>
				{/* Chips start on the label's row and wrap under the control
				    column, like the editor's Legend → Swatch shape row. */}
				<div className="flex items-start gap-2">
					<span className={`${THEME_LABEL_CLASS} shrink-0 pt-1 text-sm`}>
						Swatch shape
					</span>
					<SwatchShapePicker
						value={theme.legendSwatchShape}
						onChange={(shape) => set("legendSwatchShape", shape)}
					/>
				</div>
				<NumberInput
					label="Swatch size"
					value={theme.legendSwatchSize}
					min={3}
					max={20}
					step={1}
					suffix="px"
					onChange={(v) => set("legendSwatchSize", v)}
				/>
				<NumberInput
					label="Outline thickness"
					value={theme.legendSwatchOutlineWidth}
					min={0}
					max={10}
					step={0.5}
					suffix="px"
					onChange={(v) => set("legendSwatchOutlineWidth", v)}
				/>
				<div className="flex flex-col gap-1.5">
					<span className="text-sm vc-text">Outline color</span>
					<Radio
						label="Automatic (follows the marks&apos; outline)"
						checked={theme.legendSwatchOutlineColor === null}
						onChange={() => set("legendSwatchOutlineColor", null)}
					/>
					<Radio
						label="Custom color"
						checked={theme.legendSwatchOutlineColor !== null}
						onChange={() =>
							set(
								"legendSwatchOutlineColor",
								theme.legendSwatchOutlineColor ?? "#cccccc"
							)
						}
					/>
					{theme.legendSwatchOutlineColor !== null && (
						<ColorInput
							label="Color"
							value={theme.legendSwatchOutlineColor}
							onChange={(v) => set("legendSwatchOutlineColor", v)}
						/>
					)}
				</div>
			</Section>
			<Section title="Gradient legend">
				<p className="text-xs vc-muted">
					How a quantitative color legend draws. The style is copied into new
					charts; the bar&apos;s look follows this theme on every chart that
					hasn&apos;t set its own in Legend.
				</p>
				<SelectInput
					label="Gradient legend style"
					value={seed.gradientLegendStyle ?? "bar"}
					options={GRADIENT_STYLE_OPTIONS}
					onChange={(v) =>
						set("legendGradientStyle", v === "swatches" ? "swatches" : "bar")
					}
				/>
				{/* Blank = auto (8rem minimum vertical, full legend width
				 *  horizontal) — not one fixed px value, so clear-to-null. */}
				<UiNumberInput
					label="Bar length"
					labelClassName={THEME_LABEL_CLASS}
					value={bar.length}
					placeholder="Auto"
					stepBase={128}
					min={0}
					step={1}
					suffix="px"
					onChange={(v) => set("legendGradientBarLength", Math.max(0, v))}
					onClear={() => set("legendGradientBarLength", null)}
					inputClassName="w-20"
				/>
				<NumberInput
					label="Bar thickness"
					value={bar.thickness}
					min={0}
					max={100}
					step={1}
					suffix="px"
					onChange={(v) => set("legendGradientBarThickness", Math.max(0, v))}
				/>
				<NumberInput
					label="Corner radius"
					value={bar.radius}
					min={0}
					max={50}
					step={1}
					suffix="px"
					onChange={(v) => set("legendGradientBarRadius", Math.max(0, v))}
				/>
				<NumberInput
					label="Border thickness"
					value={bar.borderWidth}
					min={0}
					max={10}
					step={0.5}
					suffix="px"
					onChange={(v) => set("legendGradientBarBorderWidth", Math.max(0, v))}
				/>
				{bar.borderWidth > 0 && (
					<ColorInput
						label="Border color"
						value={bar.borderColor}
						onChange={(v) => set("legendGradientBarBorderColor", v)}
					/>
				)}
				<NumberInput
					label="Tick length"
					value={bar.tickLength}
					min={0}
					max={20}
					step={1}
					suffix="px"
					onChange={(v) => set("legendGradientBarTickLength", Math.max(0, v))}
				/>
				{bar.tickLength > 0 && (
					<>
						<NumberInput
							label="Tick thickness"
							value={bar.tickThickness}
							min={0}
							max={10}
							step={0.5}
							suffix="px"
							onChange={(v) =>
								set("legendGradientBarTickThickness", Math.max(0, v))
							}
						/>
						<ColorInput
							label="Tick color"
							value={bar.tickColor}
							onChange={(v) => set("legendGradientBarTickColor", v)}
						/>
					</>
				)}
				<AlignmentRow
					label="Align break labels"
					value={bar.labelAlign ?? autoLabelAlign}
					onChange={(a) => set("legendGradientBarLabelAlign", a)}
				/>
			</Section>
		</SectionGroup>
	)
}
