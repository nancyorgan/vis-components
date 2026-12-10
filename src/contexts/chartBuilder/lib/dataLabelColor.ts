/** The data labels' text color at a value of their Color variable, as the
 *  labels layer draws it (`DataLabelsLayer`): their own palette and
 *  per-level picks, linked to the chart's Color where the variable is
 *  Color's too. A legend of the labels' color reads it.
 *
 *  Pure. */

import type { ChannelConfigs, DataLabelsConfig } from "./channelConfig"
import { labelHueScaleParts, resolveLabelFill } from "./dataLabelsStyle"
import { colorLinkSource, linkedCategoryColors, withLinkedColors } from "./linkedHueColors"
import { applyHueScale, makeHueScale } from "./scales"
import type { Encodings, FieldType } from "./types"

export const dataLabelColorResolver = (args: {
	cfg: DataLabelsConfig
	/** RENDER configs. */
	configs: ChannelConfigs
	/** The labels' Color variable, its values and type. */
	field: string
	values: readonly unknown[]
	type: FieldType
	chartEncodings: Pick<Encodings, "hue">
	/** The chart's Color variable's type (null = none). */
	chartHueType: FieldType | null
}): ((v: unknown) => string) => {
	const { cfg, configs, field, values, type, chartEncodings, chartHueType } = args
	const link = chartHueType && chartEncodings.hue?.field ? colorLinkSource(chartEncodings, configs, chartHueType) : null
	const { hueConfig, customPalette } = labelHueScaleParts(cfg, type, configs)
	const scale = hueConfig
		? makeHueScale(
				[...values],
				type,
				withLinkedColors(hueConfig, linkedCategoryColors(link, field, customPalette)),
				customPalette
			)
		: null
	return (v) => resolveLabelFill(cfg, v, scale ? applyHueScale(scale, v, type) : null, undefined)
}
