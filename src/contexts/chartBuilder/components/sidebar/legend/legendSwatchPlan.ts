import {
	resolveRampLegendStyle,
	RAMP_LEGEND_CHANNELS,
	type RampLegendChannel,
	type LegendChannel,
} from "../../../lib/labelsConfig"
import { type SectionInfo } from "../../../lib/legendSections"
import { resolveSectionSwatch, swatchDrawContext, type SectionSwatch } from "../../../lib/legendSwatch"
import { type LegendPanelBase } from "./useLegendPanelBase"

/** One drawn legend's Swatch entry: the section, its swatch (every row, as
 *  the Legend draws it — `lib/legendSwatch`), its name as its "Legends
 *  shown" row names it, and the variable whose break rows it holds. */
export type SwatchEntryPlan = {
	key: string
	title: string
	section: SectionInfo
	swatch: SectionSwatch
	/** A quantitative legend drawing discrete swatches keeps its break
	 *  rows here ("Swatches"), not under Label format. */
	breaksField: string | null
}

/** The Legend panel's swatch-side reads: every drawn legend's Swatch entry
 *  (`lib/legendSwatch`, the resolver the Legend draws from), and what Label
 *  format and Gradient legend style need — which continuous legends can
 *  draw as a bar, which keep their breaks under Swatch. Pure: everything
 *  comes from the base model. */
export const planLegendSwatches = (base: LegendPanelBase) => {
	const {
		merged,
		update,
		theme,
		encodings,
		renderConfigs,
		modeDef,
		effHidden,
		drawnKeys,
		combineOffered,
		legendSections,
		legendBoxes,
		quantChannelGroups,
		opacityMeasureActive,
		hueType,
		drawn,
	} = base

	const showGradientLegendStyle =
		drawnKeys.has("hue") && (hueType === "quantitative" || hueType === "temporal")
	const combineLegendSections = merged.combineSameVariable !== false
	// Lone continuous Saturation / Brightness / Opacity legends (a drawn
	// legend holding no other channel, or the Count / Density opacity ramp):
	// like Color, each can draw as a gradient bar or as swatches
	// (resolveRampLegendStyle — the same chain Legend.tsx renders with).
	const opacityMeasureLegend =
		opacityMeasureActive && !encodings.opacity?.field && !effHidden.opacity
	const continuous = (t: string) => t === "quantitative" || t === "temporal"
	const drawnAlone = (ch: RampLegendChannel): boolean =>
		legendSections.some(
			(s) =>
				continuous(s.type) &&
				((s.kind === "single" && s.channel === ch) ||
					(s.kind === "combined" && s.channels.length === 1 && s.channels[0] === ch))
		)
	const rampChannels = RAMP_LEGEND_CHANNELS.filter(
		(ch) => (ch === "opacity" && opacityMeasureLegend) || drawnAlone(ch)
	)
	const rampStyleOf = (ch: RampLegendChannel) =>
		resolveRampLegendStyle(merged, ch, ch === "opacity" && opacityMeasureLegend)
	const setRampStyle = (ch: RampLegendChannel, style: "bar" | "swatches") => {
		const next = { ...merged.gradientLegendStyles }
		// Sparse: the legend's historical look is stored as unset.
		if (style === resolveRampLegendStyle({}, ch, ch === "opacity" && opacityMeasureLegend))
			delete next[ch]
		else next[ch] = style
		update({ gradientLegendStyles: next })
	}
	const rampBarChannels = rampChannels.filter((ch) => rampStyleOf(ch) === "bar")
	// The legends drawing a gradient bar, by lead key — where "Align break
	// labels" shows under each legend while legends are formatted
	// separately. Any → the shared bar settings apply.
	const gradientBarKeys: LegendChannel[] = [
		...(showGradientLegendStyle && (merged.gradientLegendStyle ?? "bar") === "bar"
			? (["hue"] as const)
			: []),
		...rampBarChannels,
	]
	const anyGradientBar = gradientBarKeys.length > 0

	// --- Swatch: every drawn legend's swatch, as the Legend draws it ---
	// One resolver for the panel and the Legend (lib/legendSwatch), in the
	// same context: an entry offers exactly the rows that change its legend.
	const swatchCtx = swatchDrawContext({ cfg: merged, theme, configs: renderConfigs, encodings, modeDef, drawn })
	const sectionSwatches = legendSections.map((section) => resolveSectionSwatch(section, swatchCtx))
	// A variable's breaks are one editor for every legend on it: they move
	// under Swatch only while none of those draws a gradient bar, and only
	// into the first entry on it.
	const quantFieldOf = (section: SectionInfo): string | null =>
		(section.kind === "combined" || section.kind === "single") &&
		(section.type === "quantitative" || section.type === "temporal") &&
		quantChannelGroups.some((g) => g.field === section.field)
			? section.field
			: null
	const barFields = new Set(
		legendSections.flatMap((section, i) => {
			const field = quantFieldOf(section)
			return field && !sectionSwatches[i]?.discrete ? [field] : []
		})
	)
	const breaksClaimed = new Set<string>()
	// The drawn legends with discrete swatches and something to set, in the
	// order they draw — each named as its "Legends shown" row is.
	const swatchEntries: SwatchEntryPlan[] = legendSections.flatMap((section, i) => {
		const swatch = sectionSwatches[i]
		if (!swatch?.discrete) return []
		const field = quantFieldOf(section)
		const breaksField = field && !barFields.has(field) && !breaksClaimed.has(field) ? field : null
		if (!swatch.anyOffered && !breaksField) return []
		if (breaksField) breaksClaimed.add(breaksField)
		return [{ key: swatch.key, title: legendBoxes[i]?.title ?? swatch.key, section, swatch, breaksField }]
	})
	// Quantitative legends that draw discrete swatches keep their break rows
	// (swatch count + custom breaks) in their Swatch entry; Label format then
	// keeps only the number format for them. Gradient bars keep theirs there.
	const swatchBreakFields = new Set<string>(
		swatchEntries.flatMap((e) => (e.breaksField ? [e.breaksField] : []))
	)
	const breaksSet = (field: string | null | undefined): boolean =>
		!!field &&
		(quantChannelGroups
			.find((g) => g.field === field)
			?.channels.some((c) => (merged.channels?.[c]?.breaks?.length ?? 0) > 0) ??
			false)
	// The ramps drawn as bars: their "Bar color" is their swatch color.
	const rampBarSwatches = legendSections.flatMap((section, i) => {
		const swatch = sectionSwatches[i]
		const ch: RampLegendChannel | null =
			section.type !== "quantitative" && section.type !== "temporal"
				? null
				: section.kind === "single" && section.channel === "opacity"
					? "opacity"
					: section.kind === "combined" &&
						  section.channels.length === 1 &&
						  (RAMP_LEGEND_CHANNELS as readonly string[]).includes(section.channels[0] ?? "")
						? (section.channels[0] as RampLegendChannel)
						: null
		return swatch && ch && rampBarChannels.includes(ch) && !swatch.discrete ? [swatch] : []
	})

	// The combine toggle only makes sense when some variable has two or
	// more legends drawn uncombined (`legendView`): otherwise there is
	// nothing to combine.
	const sharedVariableExists = combineOffered

	return {
		showGradientLegendStyle,
		combineLegendSections,
		rampChannels,
		rampStyleOf,
		setRampStyle,
		rampBarChannels,
		rampBarSwatches,
		gradientBarKeys,
		anyGradientBar,
		swatchEntries,
		swatchBreakFields,
		breaksSet,
		sharedVariableExists,
	}
}
