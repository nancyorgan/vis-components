/** The variables a chart part's own "Vary by"s name — its color, opacity,
 *  saturation and brightness slots — which its marks carry for hover
 *  highlighting (a legend entry of one lights the part's marks).
 *
 *  Pure. */

import type { ChannelConfigs, ColorSlotKey, ModulationSlotKey, OpacitySlotKey } from "./channelConfig"

/** The parts with slots of their own. */
export type PartFamily =
	| "ownOutline"
	| "line"
	| "polygonFill"
	| "areaPointFill"
	| "areaPointOutline"
	| "comboPointFill"
	| "geoPointFill"
	| "geoPointStroke"
	| "stem"
	| "regressionStroke"
	| "regressionCiFill"
	| "violinFill"
	| "violinStroke"
	| "rug"
	| "densityCurveFill"
	| "densityCurveStroke"

/** A family's slot key in each menu (null = that menu keeps none). */
export const PART_FAMILY_SLOTS: Record<
	PartFamily,
	{ color: ColorSlotKey | null; opacity: OpacitySlotKey | null; modulation: ModulationSlotKey | null }
> = {
	ownOutline: { color: null, opacity: "border", modulation: "outline" },
	line: { color: "line", opacity: "line", modulation: "line" },
	polygonFill: { color: "polygonFill", opacity: "polygonFill", modulation: "polygonFill" },
	areaPointFill: { color: "areaPointFill", opacity: "areaPointFill", modulation: "areaPointFill" },
	areaPointOutline: { color: null, opacity: "areaPointOutline", modulation: "areaPointOutline" },
	comboPointFill: { color: "comboPointFill", opacity: "comboPointFill", modulation: "comboPointFill" },
	geoPointFill: { color: "geoPointFill", opacity: "geoPointFill", modulation: "geoPointFill" },
	geoPointStroke: { color: "geoPointStroke", opacity: "geoPointStroke", modulation: "geoPointStroke" },
	stem: { color: "stem", opacity: "stem", modulation: "stem" },
	regressionStroke: { color: "regressionStroke", opacity: "regressionStroke", modulation: "regressionStroke" },
	regressionCiFill: { color: "regressionCiFill", opacity: "regressionCiFill", modulation: "regressionCiFill" },
	violinFill: { color: "violinFill", opacity: "violinFill", modulation: "violinFill" },
	violinStroke: { color: "violinStroke", opacity: "violinStroke", modulation: "violinStroke" },
	rug: { color: "rug", opacity: "rug", modulation: "rug" },
	densityCurveFill: { color: "densityCurveFill", opacity: "densityCurveFill", modulation: "densityCurveFill" },
	densityCurveStroke: { color: "densityCurveStroke", opacity: "densityCurveStroke", modulation: "densityCurveStroke" },
}

/** The variables the families' slots vary by. */
export const partSlotFields = (configs: ChannelConfigs, families: readonly PartFamily[]): string[] => {
	const out = new Set<string>()
	for (const family of families) {
		const keys = PART_FAMILY_SLOTS[family]
		const add = (f: string | null | undefined) => {
			if (f) out.add(f)
		}
		if (keys.color) add(configs.colorSlots?.[keys.color]?.field)
		if (keys.opacity) add(configs.opacitySlots?.[keys.opacity]?.field)
		if (keys.modulation) {
			add(configs.saturationSlots?.[keys.modulation]?.field)
			add(configs.brightnessSlots?.[keys.modulation]?.field)
		}
	}
	return [...out]
}
