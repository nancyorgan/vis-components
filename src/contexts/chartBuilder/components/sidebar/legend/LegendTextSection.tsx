import { CollapsibleSubsection } from "../../../../../components/ui/CollapsibleSubsection"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { ResetLink } from "../../../../../components/ui/ResetLink"
import { SidebarJumpLink } from "../../../../../components/ui/SidebarJumpLink"
import {
	resolveGradientBarStyle,
	type FontConfig,
	type LabelAlignment,
	type LegendConfig,
	type LegendOwnConfig,
} from "../../../lib/labelsConfig"
import { AlignmentControl, FontEditor } from "../LabelsPanel"
import { type LegendPanelModel } from "./useLegendPanelModel"

/** What a legend's entry labels fall back to, field by field, where its own
 *  font leaves a field blank: the font editor's base values. */
type InheritedTextFont = {
	family: string
	color: string
	size: number
	weight: number
	italic: boolean
	underline: boolean
}

/** The settings under "Legend text" that light a legend's own changed dot
 *  while legends are formatted separately. */
const ownTextChanged = (own: LegendOwnConfig): boolean =>
	Object.keys(own.textFont ?? {}).length > 0 ||
	own.textAlign !== undefined ||
	own.gradientBarLabelAlign !== undefined

/** "Legend text" — the labels beside each swatch (alignment + font). While
 *  legends are formatted separately, one sub-heading per legend, each with
 *  the same controls for its own labels. */
export const LegendTextSection = ({ m }: { m: LegendPanelModel }) => {
	const {
		merged,
		update,
		theme,
		themeBar,
		barValue,
		groupChanged,
		labels,
		anyGradientBar,
		gradientBarKeys,
		separate,
		legendBoxes,
	} = m
	// "Legend text" — what the entry labels inherit when the per-visual
	// `textFont` leaves a field blank. Mirrors `resolveLegendTextFont`'s
	// fallback chain minus the override the editor itself writes, and stays
	// in POINTS (the font editor's unit; the resolver converts to px).
	const baseText = labels.baseFont.text
	const themeTextFont: InheritedTextFont = {
		family: baseText.legendFamily ?? baseText.family,
		color: baseText.legendColor ?? baseText.color,
		size: baseText.legendSize ?? baseText.size,
		// Entry labels render with no weight attribute when nothing sets one,
		// so the browser's 400 is what the user actually sees inherited.
		weight: baseText.legendWeight ?? baseText.weight ?? 400,
		italic: baseText.legendItalic ?? baseText.italic ?? false,
		underline: baseText.legendUnderline ?? baseText.underline ?? false,
	}
	// A legend formatted separately inherits the shared font where its own
	// leaves a field blank (`legendOwnConfig`), so that is its editor's base.
	const sharedTextFont: InheritedTextFont = { ...themeTextFont }
	for (const [k, v] of Object.entries(merged.textFont ?? {})) {
		if (v !== undefined) (sharedTextFont as Record<string, unknown>)[k] = v
	}
	// The break labels' alignment with nothing set on the chart: the theme's.
	const themeBreakLabelAlign = themeBar.labelAlign

	return (
		<CollapsibleSubsection title="Legend text" changed={groupChanged("text")}>
			{separate ? (
				legendBoxes.map((box) => (
					<CollapsibleSubsection
						key={box.key}
						title={box.title}
						changed={ownTextChanged(box.own)}
					>
						<LegendTextControls
							merged={box.merged}
							update={box.update}
							font={box.own.textFont ?? {}}
							inheritedFont={sharedTextFont}
							gradientBar={gradientBarKeys.includes(box.key)}
							theme={theme}
							themeBreakLabelAlign={themeBreakLabelAlign}
							barValue={barValue}
						/>
					</CollapsibleSubsection>
				))
			) : (
				<LegendTextControls
					merged={merged}
					update={update}
					font={merged.textFont ?? {}}
					inheritedFont={themeTextFont}
					gradientBar={anyGradientBar}
					theme={theme}
					themeBreakLabelAlign={themeBreakLabelAlign}
					barValue={barValue}
				/>
			)}
			{/* The legend section TITLES live in Titles → Legend titles;
			 *  jump there rather than explain it in prose. */}
			<SidebarJumpLink
				label="Edit legend titles →"
				target={{ section: "Titles", subsection: "legend-titles" }}
			/>
		</CollapsibleSubsection>
	)
}

/** The controls for one legend's labels: the shared ones, or one legend's
 *  own. `font` is the font the editor writes (the shared font, or the
 *  legend's own fields); `inheritedFont` is what a blank field shows. */
const LegendTextControls = ({
	merged,
	update,
	font,
	inheritedFont,
	gradientBar,
	theme,
	themeBreakLabelAlign,
	barValue,
}: {
	merged: LegendConfig
	update: (next: Partial<LegendConfig>) => void
	font: Partial<FontConfig>
	inheritedFont: InheritedTextFont
	/** A gradient bar draws here, so its break labels' alignment shows. */
	gradientBar: boolean
	theme: LegendPanelModel["theme"]
	themeBreakLabelAlign: LabelAlignment | null
	barValue: LegendPanelModel["barValue"]
}) => {
	// The bar's break labels with no visual or theme alignment: centered
	// under a horizontal bar, left beside a vertical one.
	const breakLabelAlignAuto: LabelAlignment =
		merged.orientation === "horizontal" ? "center" : "left"
	const breakLabelAlign = resolveGradientBarStyle(merged, theme).labelAlign
	// Left IS the historical layout (labels hug their swatches), so picking it
	// clears the setting rather than storing a redundant value — keeps the
	// config sparse and the subsection's dot honest.
	const setTextAlign = (a: LabelAlignment) =>
		update({ textAlign: a === "left" ? null : a })
	// The font editor clears a field by writing it back as `undefined`, which
	// still counts as a key — and a key is what the "changed" dot reads. Drop
	// them so clearing every field really does read as untouched.
	const setTextFont = (next: Partial<FontConfig>) => {
		const clean: Partial<FontConfig> = {}
		for (const [k, v] of Object.entries(next)) {
			if (v !== undefined) (clean as Record<string, unknown>)[k] = v
		}
		update({ textFont: clean })
	}

	return (
		<>
			{/* Align leads, matching the Labels panel's title rows
			 *  (Align, then Family / Color / Size / Weight / Style). */}
			<div className="flex items-center gap-2 text-sm">
				<span className={LABEL_COL}>Align</span>
				<AlignmentControl
					value={merged.textAlign ?? "left"}
					onChange={setTextAlign}
				/>
				{merged.textAlign != null && (
					<ResetLink onClick={() => update({ textAlign: null })} />
				)}
			</div>
			{/* The gradient bar's break labels align on their own —
			 *  only while a bar-style gradient legend shows. */}
			{gradientBar && (
				<div className="flex flex-col gap-1">
					<div className="flex items-center gap-2 text-sm">
						<span className={LABEL_COL}>Align break labels</span>
						<AlignmentControl
							value={breakLabelAlign ?? breakLabelAlignAuto}
							onChange={(gradientBarLabelAlign) =>
								update({
									gradientBarLabelAlign: barValue(
										gradientBarLabelAlign,
										themeBreakLabelAlign ?? breakLabelAlignAuto
									),
								})
							}
						/>
					</div>
				</div>
			)}
			<FontEditor
				value={font}
				onChange={setTextFont}
				showResetFields
				baseFamily={inheritedFont.family}
				baseColor={inheritedFont.color}
				baseSize={inheritedFont.size}
				baseWeight={inheritedFont.weight}
				baseItalic={inheritedFont.italic}
				baseUnderline={inheritedFont.underline}
			/>
		</>
	)
}
