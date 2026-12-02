/** What the interval marks are styled through while a part varies by
 * "Intervals" (`lib/intervalsVariable`).
 *
 * Every interval mark is drawn from its row's stand-in (`intervalRow`),
 * which carries its interval's level under `INTERVALS_KEY`. This is the
 * chart's own scales and render configs with every part varying by
 * Intervals swapped for one over the levels: the scales are built from the
 * level keys alone (no data rows) — the same domain the legend and the
 * panels list — and the part's config names the in-memory key as its field
 * so the ordinary resolvers (`resolveSlotColor`, `resolveSlotOpacity`, the
 * modulation and pattern resolvers, the dash and thickness resolvers) read
 * the stand-in row. A part that lapsed (fewer than two intervals draw it)
 * is left as it is stored, drawing as unmapped. Never stored. Pure. */

import type { AestheticScales } from "../store/useAestheticScales"

import type { ChannelConfigs } from "./channelConfig"
import type { IntervalPlan } from "./intervals"
import {
	INTERVALS_KEY,
	intervalsActiveParts,
	intervalsPartLevels,
	type IntervalsPart,
} from "./intervalsVariable"
import { patternCategoriesFor } from "./patterns"
import {
	makeBrightnessScale,
	makeHueScale,
	makeOpacityScale,
	makeSaturationScale,
	type UnitScale,
} from "./scales"

export type IntervalsView = {
	scales: AestheticScales
	configs: ChannelConfigs
	/** The parts varying by Intervals now. */
	active: ReadonlySet<IntervalsPart>
}

const FIELD = { name: INTERVALS_KEY, type: "categorical" as const }

/** The scales and render configs the interval marks draw with; the chart's
 * own (the same objects) when no part varies by Intervals. */
export const intervalsView = (args: {
	plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles"> | null
	channelConfigs: ChannelConfigs
	base: AestheticScales
}): IntervalsView => {
	const { plan, channelConfigs: cfg, base } = args
	const parts = intervalsActiveParts(cfg, plan)
	if (parts.length === 0) return { scales: base, configs: cfg, active: new Set() }
	const on = (part: IntervalsPart) => parts.includes(part)
	const keys = (part: IntervalsPart): string[] => intervalsPartLevels(plan, part).map((l) => l.key)
	const unit = (scale: UnitScale) => ({ scale, field: FIELD })

	const scales: AestheticScales = {
		...base,
		colorSlots: { ...base.colorSlots },
		opacitySlots: { ...base.opacitySlots },
		saturationSlots: { ...base.saturationSlots },
		brightnessSlots: { ...base.brightnessSlots },
	}
	let configs: ChannelConfigs = cfg
	for (const [part, key] of [
		["fillColor", "intervalFill"],
		["lineColor", "intervalLine"],
	] as const) {
		const slot = cfg.colorSlots?.[key]
		if (!on(part) || !slot) continue
		scales.colorSlots[key] = {
			scale: makeHueScale(keys(part), "categorical", slot.hue, slot.palette ?? undefined),
			field: FIELD,
		}
		configs = { ...configs, colorSlots: { ...configs.colorSlots, [key]: { ...slot, field: INTERVALS_KEY } } }
	}
	for (const [part, key] of [
		["fillOpacity", "intervalFill"],
		["lineOpacity", "intervalLine"],
	] as const) {
		const slot = cfg.opacitySlots?.[key]
		if (!on(part) || !slot) continue
		scales.opacitySlots[key] = unit(makeOpacityScale(keys(part), "categorical", slot.opacity) as UnitScale)
		configs = { ...configs, opacitySlots: { ...configs.opacitySlots, [key]: { ...slot, field: INTERVALS_KEY } } }
	}
	for (const [part, map, key] of [
		["fillSaturation", "saturationSlots", "intervalFill"],
		["lineSaturation", "saturationSlots", "intervalLine"],
		["fillBrightness", "brightnessSlots", "intervalFill"],
		["lineBrightness", "brightnessSlots", "intervalLine"],
	] as const) {
		const slot = cfg[map]?.[key]
		if (!on(part) || !slot) continue
		const make = map === "saturationSlots" ? makeSaturationScale : makeBrightnessScale
		const target = map === "saturationSlots" ? scales.saturationSlots : scales.brightnessSlots
		if (target) target[key] = unit(make(keys(part), "categorical", slot.range) as UnitScale)
		configs = { ...configs, [map]: { ...configs[map], [key]: { ...slot, field: INTERVALS_KEY } } }
	}
	if (on("fillPattern")) {
		scales.intervalPattern = {
			categories: patternCategoriesFor(keys("fillPattern"), "categorical"),
			field: FIELD,
		}
		configs = {
			...configs,
			pattern: { ...configs.pattern, intervalField: INTERVALS_KEY } as ChannelConfigs["pattern"],
		}
	}
	if (on("lineDash"))
		configs = {
			...configs,
			pattern: { ...configs.pattern, intervalLineField: INTERVALS_KEY } as ChannelConfigs["pattern"],
		}
	if (on("lineWidth") && configs.shape)
		configs = { ...configs, shape: { ...configs.shape, intervalLineWidthField: INTERVALS_KEY } }
	return { scales, configs, active: new Set(parts) }
}
