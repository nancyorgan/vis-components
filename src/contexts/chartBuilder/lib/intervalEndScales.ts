/** What a Segment's end glyphs are styled through (`lib/intervalEnds`).
 *
 * The ends go through the same per-row point pipeline as every point
 * (`resolveMarkAesthetics`, `pointStyleResolver`, the outline's width and
 * opacity resolvers), each with a stand-in row that carries its level under
 * `INTERVAL_ENDS_KEY`. This is the chart's own scales and render configs
 * with every encoding row and point-outline part that varies by Interval
 * ends swapped for one over the levels: the scales are built from the levels
 * alone (no data rows), the same domain the legend and the panels list, and
 * a part's slot names the in-memory key as its field so its resolver reads
 * the stand-in row. Never stored. A row or part mapped to a real variable
 * keeps its own, which reads the stand-in row's values as it reads the
 * row's. Pure. */

import type { AestheticScales } from "../store/useAestheticScales"

import type { ChannelConfigs } from "./channelConfig"
import {
	INTERVAL_ENDS_KEY,
	intervalEndsChannels,
	intervalEndsParts,
	intervalEndsType,
	type IntervalEndsChannel,
} from "./intervalEnds"
import type { IntervalPlan } from "./intervals"
import {
	makeAreaScale,
	makeBrightnessScale,
	makeHueScale,
	makeOpacityScale,
	makeSaturationScale,
	makeShapeIndexer,
	outlinePaletteForHueType,
	type UnitScale,
} from "./scales"
import type { Encodings } from "./types"

export type IntervalEndView = { scales: AestheticScales; configs: ChannelConfigs }

/** The scales and render configs the ends draw with; the chart's own
 * (the same objects) when nothing varies by Interval ends or no Segment
 * draws. */
export const intervalEndView = (args: {
	plan: Pick<IntervalPlan, "drawAs" | "specs"> | null
	levels: readonly string[]
	encodings: Partial<Pick<Encodings, IntervalEndsChannel>>
	channelConfigs: ChannelConfigs
	base: AestheticScales
}): IntervalEndView => {
	const { plan, levels, encodings, channelConfigs: cfg, base } = args
	const channels = intervalEndsChannels(encodings, plan)
	const parts = intervalEndsParts(cfg, plan)
	if ((channels.length === 0 && parts.length === 0) || levels.length === 0)
		return { scales: base, configs: cfg }
	const values = [...levels]
	const field = (ch: IntervalEndsChannel) => ({ name: INTERVAL_ENDS_KEY, type: intervalEndsType(ch) })
	const on = (ch: IntervalEndsChannel) => channels.includes(ch)
	const unit = (scale: UnitScale) => ({
		scale,
		field: { name: INTERVAL_ENDS_KEY, type: "categorical" as const },
	})
	const scales: AestheticScales = {
		...base,
		hue: on("hue")
			? {
					scale: makeHueScale(values, "categorical", cfg.hue, cfg.categoricalPalette),
					field: field("hue"),
				}
			: base.hue,
		outlineHue: on("outlineHue")
			? {
					scale: makeHueScale(
						values,
						"categorical",
						cfg.outlineHue,
						outlinePaletteForHueType("categorical", cfg)
					),
					field: field("outlineHue"),
				}
			: base.outlineHue,
		opacity: on("opacity") ? unit(makeOpacityScale(values, "categorical", cfg.opacity)) : base.opacity,
		saturation: on("saturation")
			? unit(makeSaturationScale(values, "categorical", cfg.saturation))
			: base.saturation,
		brightness: on("brightness")
			? unit(makeBrightnessScale(values, "categorical", cfg.brightness))
			: base.brightness,
		shape: on("shape")
			? { idx: makeShapeIndexer(values, "categorical", cfg.shape), field: field("shape") }
			: base.shape,
		area: on("area")
			? { scale: makeAreaScale(values, intervalEndsType("area"), cfg.area), field: field("area") }
			: base.area,
		opacitySlots: parts.includes("outlineOpacity")
			? {
					...base.opacitySlots,
					border: unit(makeOpacityScale(values, "categorical", cfg.opacitySlots?.border?.opacity)),
				}
			: base.opacitySlots,
		saturationSlots: parts.includes("outlineSaturation")
			? {
					...base.saturationSlots,
					outline: unit(makeSaturationScale(values, "categorical", cfg.saturationSlots?.outline?.range)),
				}
			: base.saturationSlots,
		brightnessSlots: parts.includes("outlineBrightness")
			? {
					...base.brightnessSlots,
					outline: unit(makeBrightnessScale(values, "categorical", cfg.brightnessSlots?.outline?.range)),
				}
			: base.brightnessSlots,
	}
	// A part's resolver reads its slot's field off the row: the ends' slots
	// name the key their stand-in rows carry.
	let configs = cfg
	if (parts.includes("outlineOpacity") && cfg.opacitySlots?.border)
		configs = {
			...configs,
			opacitySlots: { ...configs.opacitySlots, border: { ...cfg.opacitySlots.border, field: INTERVAL_ENDS_KEY } },
		}
	if (parts.includes("outlineSaturation") && cfg.saturationSlots?.outline)
		configs = {
			...configs,
			saturationSlots: {
				...configs.saturationSlots,
				outline: { ...cfg.saturationSlots.outline, field: INTERVAL_ENDS_KEY },
			},
		}
	if (parts.includes("outlineBrightness") && cfg.brightnessSlots?.outline)
		configs = {
			...configs,
			brightnessSlots: {
				...configs.brightnessSlots,
				outline: { ...cfg.brightnessSlots.outline, field: INTERVAL_ENDS_KEY },
			},
		}
	if (parts.includes("outlineWidth") && cfg.shape)
		configs = {
			...configs,
			shape: {
				...cfg.shape,
				outlineWidthField: INTERVAL_ENDS_KEY,
				outlineWidthByValue: cfg.shape.outlineWidthByValue ?? {},
			},
		}
	return { scales, configs }
}
