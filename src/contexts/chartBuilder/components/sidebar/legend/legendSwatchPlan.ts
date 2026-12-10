import {
	resolveRampLegendStyle,
	RAMP_LEGEND_CHANNELS,
	type RampLegendChannel,
	type LegendChannel,
	type SwatchGroupKey,
} from "../../../lib/labelsConfig"
import type { LegendContent } from "../../../lib/legend/content"
import { isContinuous } from "../../../lib/legend/levels"
import type { LegendSwatchSpec } from "../../../lib/legend/swatchSpec"
import type { LegendSwatchSettings, SwatchSetting } from "../../../lib/legend/swatchSettings"
import { type LegendPanelBase } from "./useLegendPanelBase"

/** One drawn legend's Swatch entry: its swatch settings per element
 *  (`lib/legend/swatchSettings`, read off the content the Legend draws),
 *  its name as its "Legends shown" row names it, each element's default
 *  color (its placeholder), and the variable whose break rows it holds. */
export type SwatchEntryPlan = {
	key: string
	title: string
	content: LegendContent
	swatch: LegendSwatchSettings
	/** An element's color with nothing set, as the legend draws it. */
	autoColor: (group: SwatchGroupKey) => string
	/** A quantitative legend drawing discrete swatches keeps its break
	 *  rows here ("Swatches"), not under Label format. */
	breaksField: string | null
}

/** A ramp legend drawn as a bar: its bar color is its swatch color. */
export type RampBarSwatch = {
	key: string
	group: SwatchGroupKey
	color: SwatchSetting<string | null>
	auto: string
}

/** The color an element draws in a swatch: a patch's fill, a point's, a
 *  line's stroke, the label's text. */
export const elementColor = (spec: LegendSwatchSpec | undefined, group: SwatchGroupKey): string | null => {
	for (const l of spec?.layers ?? []) {
		if (group === "patch" && l.kind === "patch" && l.fill !== "none") return l.fill
		if (group === "point" && l.kind === "glyph") return l.fill
		if (group === "line" && (l.kind === "line" || l.kind === "tick")) return l.stroke
		if (group === "label" && l.kind === "text") return l.color
	}
	return null
}

/** A ramp channel a legend draws alone: one Opacity, Saturation or
 *  Brightness "Vary by" on a number. */
const rampOf = (c: LegendContent): RampLegendChannel | null => {
	const only = c.legend.entries.length === 1 ? c.legend.entries[0] : undefined
	if (!only || !isContinuous(c.type)) return null
	const kind = only.key.includes(":") ? only.key.slice(0, only.key.indexOf(":")) : only.key
	return (RAMP_LEGEND_CHANNELS as readonly string[]).includes(kind) ? (kind as RampLegendChannel) : null
}

/** The Legend panel's swatch-side reads: every drawn legend's Swatch entry,
 *  and what Label format and Gradient legend style need — which continuous
 *  legends can draw as a bar, which keep their breaks under Swatch. Pure:
 *  everything comes from the base model. */
export const planLegendSwatches = (base: LegendPanelBase) => {
	const { merged, update, drawnKeys, combineOffered, contents, legendBoxes, quantChannelGroups, hueType } = base

	const showGradientLegendStyle = drawnKeys.has("hue") && (hueType === "quantitative" || hueType === "temporal")
	const combineLegendSections = merged.combineSameVariable !== false
	// Lone continuous Saturation / Brightness / Opacity legends (a part's
	// own too): like Color, each can draw as a gradient bar or as swatches
	// (resolveRampLegendStyle — the same chain the plan draws with).
	const rampChannels = RAMP_LEGEND_CHANNELS.filter((ch) => contents.some((c) => rampOf(c) === ch))
	const derivedRamp = (ch: RampLegendChannel) =>
		contents.some((c) => rampOf(c) === ch && c.legend.variable.kind === "derived")
	const rampStyleOf = (ch: RampLegendChannel) => resolveRampLegendStyle(merged, ch, derivedRamp(ch))
	const setRampStyle = (ch: RampLegendChannel, style: "bar" | "swatches") => {
		const next = { ...merged.gradientLegendStyles }
		// Sparse: the legend's historical look is stored as unset.
		if (style === resolveRampLegendStyle({}, ch, derivedRamp(ch))) delete next[ch]
		else next[ch] = style
		update({ gradientLegendStyles: next })
	}
	const rampBarChannels = rampChannels.filter((ch) => rampStyleOf(ch) === "bar")
	// The legends drawing a gradient bar, by their own key — where "Align
	// break labels" shows under each legend while legends are formatted
	// separately. Any → the shared bar settings apply.
	const gradientBarKeys: LegendChannel[] = contents.flatMap((c, i) =>
		c.body.kind === "gradient" ? [legendBoxes[i]?.key ?? (c.legend.titleKey as LegendChannel)] : []
	)
	const anyGradientBar = gradientBarKeys.length > 0

	// A variable's breaks are one editor for every legend on it: they move
	// under Swatch only while none of those draws a gradient bar, and only
	// into the first entry on it.
	const quantFieldOf = (c: LegendContent): string | null =>
		c.legend.variable.kind === "field" &&
		isContinuous(c.type) &&
		quantChannelGroups.some((g) => g.field === (c.legend.variable.kind === "field" ? c.legend.variable.name : ""))
			? c.legend.variable.name
			: null
	const barFields = new Set(
		contents.flatMap((c) => {
			const field = quantFieldOf(c)
			return field && c.body.kind === "gradient" ? [field] : []
		})
	)
	const breaksClaimed = new Set<string>()
	// The drawn legends with discrete swatches and something to set, in the
	// order they draw — each named as its "Legends shown" row is.
	const swatchEntries: SwatchEntryPlan[] = contents.flatMap((content, i) => {
		if (content.body.kind !== "list") return []
		const field = quantFieldOf(content)
		const breaksField = field && !barFields.has(field) && !breaksClaimed.has(field) ? field : null
		if (!content.swatch.anyOffered && !breaksField) return []
		if (breaksField) breaksClaimed.add(breaksField)
		return [
			{
				key: content.swatch.key,
				title: legendBoxes[i]?.title ?? content.swatch.key,
				content,
				swatch: content.swatch,
				autoColor: (group: SwatchGroupKey) => elementColor(content.autoSpec, group) ?? "#000000",
				breaksField,
			},
		]
	})
	// Quantitative legends that draw discrete swatches keep their break rows
	// (swatch count + custom breaks) in their Swatch entry; Label format then
	// keeps only the number format for them. Gradient bars keep theirs there.
	const swatchBreakFields = new Set<string>(swatchEntries.flatMap((e) => (e.breaksField ? [e.breaksField] : [])))
	const breaksSet = (field: string | null | undefined): boolean =>
		!!field &&
		(quantChannelGroups
			.find((g) => g.field === field)
			?.channels.some((c) => (merged.channels?.[c]?.breaks?.length ?? 0) > 0) ??
			false)
	// The ramps drawn as bars: their "Bar color" is their swatch color.
	const rampBarSwatches: RampBarSwatch[] = contents.flatMap((c) => {
		const ch = rampOf(c)
		if (!ch || c.body.kind !== "gradient" || !rampBarChannels.includes(ch)) return []
		const lead = c.swatch.elements.find((e) => e.lead && e.color)
		return lead?.color ? [{ key: c.swatch.key, group: lead.group, color: lead.color, auto: c.autoBarColor ?? "#000000" }] : []
	})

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
		// The combine toggle only makes sense when some variable has two or
		// more legends drawn uncombined (`legendView`).
		sharedVariableExists: combineOffered,
	}
}
