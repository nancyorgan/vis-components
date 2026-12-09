import { densityCurveGroupField } from "../../../lib/colorSlots"
import { effectiveType } from "../../../lib/fieldType"
import {
	resolveRampLegendStyle,
	RAMP_LEGEND_CHANNELS,
	type RampLegendChannel,
	type EncodingLegendChannel,
	type LegendChannel,
} from "../../../lib/labelsConfig"
import { type SectionInfo } from "../../../lib/legendSections"
import { resolveSectionSwatch, swatchDrawContext, type SectionSwatch } from "../../../lib/legendSwatch"
import { type SwatchMember } from "../../../lib/legendSwatchControls"
import { hierarchyHighlightField, isHierarchyModeId, packedSourceOf } from "../../../lib/packedMeasure"
import { type LegendPanelBase } from "./useLegendPanelBase"

// Group channels that can lead a swatch-drawing section, in the
// renderer's GROUP_CHANNELS order.
const swatchGroupChannels = [
	"hue",
	"outlineHue",
	"saturation",
	"brightness",
	"pattern",
	"opacity",
] as const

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
		overrides,
		dataset,
		configs,
		renderConfigs,
		modeDef,
		effHidden,
		mappedLegendChannels,
		rugLegendMapped,
		densityCurveLegendMapped,
		intervalLegendFields,
		thicknessLegendFields,
		partLegendFields,
		legendSections,
		legendBoxes,
		quantChannelGroups,
		opacityMeasureActive,
		hueType,
		drawn,
	} = base

	const showGradientLegendStyle =
		mappedLegendChannels.includes("hue") &&
		!effHidden.hue &&
		(hueType === "quantitative" || hueType === "temporal")
	const showShapeSwatch =
		mappedLegendChannels.includes("shape") && !effHidden.shape
	const combineLegendSections = merged.combineSameVariable !== false
	// The VARIABLE a channel's legend section is on: its field, or — in the
	// tree modes — the derived source it varies by (Top-level group / Nesting
	// depth), which has no field but draws a section like any (legendSections'
	// derived sections). The derived key is the hover sentinel: it can't
	// collide with a column name.
	const derivedVariables = isHierarchyModeId(modeDef.id) && !!encodings.connection?.field
	const variableOf = (ch: SwatchMember): string | null => {
		const enc = encodings[ch as keyof typeof encodings]
		if (enc?.field) return enc.field
		const source =
			derivedVariables && (swatchGroupChannels as readonly string[]).includes(ch)
				? packedSourceOf(enc)
				: null
		return source ? hierarchyHighlightField(source) : null
	}
	// Every channel the renderer folds into the section on `field` that
	// `lead` leads, in the renderer's GROUP_CHANNELS order.
	const sectionMembersOf = (
		field: string | null | undefined,
		lead: SwatchMember
	): SwatchMember[] => {
		if (!field || !combineLegendSections) return [lead]
		const order: SwatchMember[] = [
			...swatchGroupChannels,
			"shape",
			"length",
			"angle",
			"area",
		]
		return order.filter(
			(c) =>
				c === lead ||
				(mappedLegendChannels.includes(c as EncodingLegendChannel) &&
					!effHidden[c as LegendChannel] &&
					variableOf(c) === field &&
					(c !== "shape" || showShapeSwatch))
		)
	}
	const isQuantField = (field: string | null | undefined): boolean => {
		if (!field || !dataset) return false
		const t = effectiveType(dataset, field, overrides)
		return t === "quantitative" || t === "temporal"
	}
	// Lone continuous Saturation / Brightness / Opacity legends (a field no
	// other legend channel shares, or the Count / Density opacity ramp): like
	// Color, each can draw as a gradient bar or as swatches
	// (resolveRampLegendStyle — the same chain Legend.tsx renders with).
	const opacityMeasureLegend =
		opacityMeasureActive && !encodings.opacity?.field && !effHidden.opacity
	const rampChannels = RAMP_LEGEND_CHANNELS.filter((ch) => {
		if (ch === "opacity" && opacityMeasureLegend) return true
		if (!mappedLegendChannels.includes(ch) || effHidden[ch]) return false
		const f = encodings[ch]?.field
		return isQuantField(f) && sectionMembersOf(f, ch).length === 1
	})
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

	// The combine toggle only makes sense when ≥2 legend channels actually
	// share a field; otherwise there's nothing to combine. The rug and
	// density-curve slot legends count too — they fold into a same-field
	// Color legend (or into each other) under the same toggle.
	const sharedVariableExists = (() => {
		const byField = new Map<string, number>()
		const count = (f: string | null | undefined) => {
			if (f) byField.set(f, (byField.get(f) ?? 0) + 1)
		}
		for (const ch of mappedLegendChannels) {
			if (effHidden[ch as LegendChannel]) continue
			count(encodings[ch]?.field)
		}
		if (rugLegendMapped && !effHidden.rug) count(configs.colorSlots?.rug?.field)
		if (densityCurveLegendMapped && !effHidden.densityCurve) {
			count(densityCurveGroupField(renderConfigs))
		}
		// The mark legends count like channels: once per legend — each
		// interval part (lib/intervalLegend), each stroke's thickness
		// (lib/thicknessLegend), each part's look (lib/partLegend) — on its
		// variable. With another legend on that variable they fold into it or
		// draw through its swatches under this toggle; two on one variable
		// (the Interval fill and line, say) are one section until it is off.
		for (const f of intervalLegendFields) count(f)
		for (const f of thicknessLegendFields) count(f)
		for (const f of partLegendFields) count(f)
		for (const n of byField.values()) if (n >= 2) return true
		return false
	})()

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
