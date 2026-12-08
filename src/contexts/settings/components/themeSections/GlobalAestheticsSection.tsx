import { Checkbox } from "../../../../components/ui/Checkbox"
import { panelBorderFromTheme } from "../../../chartBuilder/lib/themeConfig"
import {
	ColorInput,
	NumberInput,
	Section,
	SectionGroup,
} from "./controls"
import type { ThemeSectionProps } from "./types"
import {
	themeChartBackground,
	type BackgroundFill,
} from "../../../chartBuilder/lib/backgroundFill"

/** The panel border a new chart gets: a closed rectangle around every plot
 *  panel, independent of the axis spines. */
const PanelBorderRows = ({ theme, set }: ThemeSectionProps) => {
	const b = panelBorderFromTheme(theme)
	return (
		<div className="flex flex-col gap-1.5">
			<Checkbox
				label="Draw panel border"
				checked={b.enabled}
				onChange={(v) => set("panelBorderEnabled", v)}
			/>
			{b.enabled && (
				<>
					<NumberInput
						label="Border thickness"
						value={b.width}
						onChange={(v) => set("panelBorderWidth", v)}
						min={0}
						max={20}
						step={0.5}
						suffix="px"
					/>
					<ColorInput
						label="Line color"
						value={b.color}
						onChange={(v) => set("panelBorderColor", v)}
					/>
				</>
			)}
		</div>
	)
}

export const GlobalAestheticsSection = (props: ThemeSectionProps) => {
	const { theme, set, isReadOnly } = props
	// One color at one opacity. A theme with no color (older themes'
	// "Transparent") shows white at 0; an edit writes both.
	const bg = themeChartBackground(theme)
	const setBg = (next: Partial<BackgroundFill>) => {
		const v = { ...bg, ...next }
		set("chartBackgroundColor", v.color)
		set("chartBackgroundOpacity", v.opacity)
	}
	return (
		<SectionGroup title="Global aesthetics" isReadOnly={isReadOnly}>
			<Section title="Backgrounds">
				<p className="text-xs vc-muted">
					The chart&apos;s background. Every chart whose Aesthetics → Chart
					background is &quot;Theme default&quot; follows these. Opacity 0
					leaves it transparent, so the host page shows through.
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
			</Section>
			<Section title="Panel border">
				<PanelBorderRows {...props} />
			</Section>
		</SectionGroup>
	)
}
