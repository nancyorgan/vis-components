import type { ThicknessRange } from "../lib/channelConfig"
import {
	DEFAULT_LINE_THICKNESS_RANGE,
	DEFAULT_OUTLINE_THICKNESS_RANGE,
	numericThicknessOf,
	type NumericThickness,
} from "../lib/thicknessVaryBy"
import { atom, useAtomValue } from "jotai"
import type {
	ChannelConfigs,
	ColorSlotKey,
	ModulationSlotKey,
	OpacitySlotKey,
} from "../lib/channelConfig"
import { withColorSlotDefaults } from "../lib/colorSlotDefaults"
import { COLOR_SLOT_REGISTRY } from "../lib/colorSlots"
import { MODULATION_SLOT_REGISTRY } from "../lib/modulationSlots"
import { OPACITY_SLOT_REGISTRY } from "../lib/opacitySlots"
import { effectiveType } from "../lib/fieldType"
import { linkColorConfigs } from "../lib/linkedHueColors"
import { resolveLegendDomain } from "../lib/legendBreaks"
import type { LegendConfig } from "../lib/labelsConfig"
import { buildThemeInkFallback, patternCategoriesFor, type ThemeInkFallback } from "../lib/patterns"
import {
	makeAngleScale,
	makeAreaScale,
	makeBrightnessScale,
	makeHueScale,
	makeLengthScale,
	makeOpacityScale,
	makeSaturationScale,
	makeShapeIndexer,
	outlinePaletteForHueType,
	type HueScale,
	type UnitScale,
} from "../lib/scales"
import type { DatasetView, Encodings, FieldType, Theme } from "../lib/types"

import {
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLegendConfigAtom,
} from "./atoms"
import { currentThemeAtom } from "./renderConfigs"
import { effectiveChannelConfigsAtom, effectiveEncodingsAtom } from "./notInEffect"
import { currentDatasetViewAtom } from "./useCurrentDatasetView"

export type AestheticFieldInfo = {
	name: string
	type: FieldType
}

/** Aesthetic scales for the current encodings, always built from the full
 * dataset rows. Each entry is `null` when the corresponding channel isn't
 * mapped. Callers destructure only what they need.
 *
 * The "full dataset" invariant is load-bearing: if a plot facets by the same
 * field that drives hue, each panel's filtered rows would produce a hue scale
 * with a single-value domain and every panel would render `palette[0]`. The
 * hook enforces this by reading `dataset.rows` itself — there is no way to
 * pass "filtered rows" in. */
export type AestheticScales = {
	hue: { scale: HueScale; field: AestheticFieldInfo } | null
	/** Color scale for mark *outline* (stroke) color, driven by the
	 * `outlineHue` channel. Independent of `hue` (which drives fill). */
	outlineHue: { scale: HueScale; field: AestheticFieldInfo } | null
	saturation: { scale: UnitScale; field: AestheticFieldInfo } | null
	brightness: { scale: UnitScale; field: AestheticFieldInfo } | null
	opacity: { scale: UnitScale; field: AestheticFieldInfo } | null
	area: {
		scale: ReturnType<typeof makeAreaScale>
		field: AestheticFieldInfo
	} | null
	shape: {
		idx: ReturnType<typeof makeShapeIndexer>
		field: AestheticFieldInfo
	} | null
	length: {
		scale: ReturnType<typeof makeLengthScale>
		field: AestheticFieldInfo
	} | null
	angle: {
		scale: ReturnType<typeof makeAngleScale>
		field: AestheticFieldInfo
	} | null
	pattern: { categories: string[]; field: AestheticFieldInfo } | null
	/** The violin / box body's OWN pattern categories when its "Vary by"
	 * names a variable (`PatternConfig.violinField`); null when it follows
	 * the Pattern variable or varies by nothing. Optional so fixture scales
	 * in tests don't have to supply it. */
	violinPattern?: { categories: string[]; field: AestheticFieldInfo } | null
	/** The intervals' bodies' OWN pattern categories when the Interval fill's
	 * "Vary by" names a variable (`PatternConfig.intervalField`); null when it
	 * follows the Pattern variable or varies by nothing. Optional like
	 * `violinPattern`. */
	intervalPattern?: { categories: string[]; field: AestheticFieldInfo } | null
	/** Color scales for the generic color slots (line / rug / violin / stem /
	 * spine). Each entry is present only when that slot maps a field; renderers
	 * fall back to the slot's single color (or a legacy field) otherwise. */
	colorSlots: Partial<
		Record<ColorSlotKey, { scale: HueScale; field: AestheticFieldInfo } | null>
	>
	/** Opacity scales for the per-part opacity slots (border / rug / line /
	 * violin / stem / spine). Each entry is present only when that slot maps a
	 * field; renderers fall back to the slot's static level otherwise. */
	opacitySlots: Partial<
		Record<OpacitySlotKey, { scale: UnitScale; field: AestheticFieldInfo } | null>
	>
	/** Saturation / brightness scales for the per-part modulation slots
	 * (outline / line). Present only when that slot maps a field; renderers
	 * fall back to the slot's static level (or no modulation) otherwise.
	 * Optional so fixture scales in tests don't have to supply them. */
	saturationSlots?: ModulationSlotScales
	brightnessSlots?: ModulationSlotScales
	/** A NUMBER on a thickness "Vary by" (a vector field's segments, a
	 *  point's outline, a line): its values' extent over the whole data
	 *  set, mapped onto the stored widths (`lib/thicknessVaryBy`). Null /
	 *  absent: none, or a category (per level). Optional so fixture scales
	 *  in tests don't have to supply it. */
	thickness?: { segment: NumericThickness | null; outline: NumericThickness | null; line?: NumericThickness | null }
	/** Cross-palette pattern-ink table for the current theme (hex → paired
	 * ink, see `buildThemeInkFallback`). Rides here because every pattern
	 * resolution site already receives the scales bundle; optional so tests
	 * building fixture scales don't have to supply one. */
	themeInkFallback?: ThemeInkFallback
}

export type ModulationSlotScales = Partial<
	Record<ModulationSlotKey, { scale: UnitScale; field: AestheticFieldInfo } | null>
>

const NULL_SCALES: AestheticScales = {
	hue: null,
	outlineHue: null,
	saturation: null,
	brightness: null,
	opacity: null,
	area: null,
	shape: null,
	length: null,
	angle: null,
	pattern: null,
	colorSlots: {},
	opacitySlots: {},
}

/** The current theme's pattern-ink table, rebuilt only when the theme
 *  changes (the atom form of `useThemeInkFallback`). */
const themeInkFallbackAtom = atom((get) => buildThemeInkFallback(get(currentThemeAtom)))

/** THE aesthetic scales, read once from the store: the canvas, the legend
 *  and the legend's planner (which asks whether a "Vary by"'s levels draw
 *  differently) all read this value, so they can't disagree. */
export const aestheticScalesAtom = atom(
	(get): AestheticScales =>
		buildAestheticScales({
			// As the chart draws them: picks not in effect taken out.
			encodings: get(effectiveEncodingsAtom),
			overrides: get(currentFieldOverridesAtom),
			channelConfigs: get(effectiveChannelConfigsAtom),
			legendCfg: get(currentLegendConfigAtom),
			// Pinned level orders re-rank ordinal SIZE: the first pinned level
			// draws smallest, the last largest — so a Fields reorder moves the
			// marks, the legend, and the sidebar spread defaults together.
			levelOrders: get(currentFieldLevelOrdersAtom),
			dataset: get(currentDatasetViewAtom),
			themeInkFallback: get(themeInkFallbackAtom),
			theme: get(currentThemeAtom),
		})
)

export const useAestheticScales = (): AestheticScales => useAtomValue(aestheticScalesAtom)

type ScaleInputs = {
	encodings: Encodings
	overrides: Record<string, FieldType>
	channelConfigs: ChannelConfigs
	legendCfg: LegendConfig
	levelOrders: Record<string, string[]>
	dataset: DatasetView | undefined
	themeInkFallback: ThemeInkFallback
	theme: Theme
}

const buildAestheticScales = ({
	encodings,
	overrides,
	channelConfigs,
	legendCfg,
	levelOrders,
	dataset,
	themeInkFallback,
	theme,
}: ScaleInputs): AestheticScales => {
	if (!dataset) return NULL_SCALES
	const rows = dataset.rows
	// The chart's color/size encoding has to honor the user's chosen
	// break domain too — not just the legend display — so the legend
	// labels match what the marks actually look like. Pull each
	// channel's domain + clamp setting once and feed it into each
	// scale builder below.
	const legendChannelCfgs = legendCfg.channels ?? {}
	// A thickness "Vary by" on a number: its widths over the data set.
	const numericThickness = (
		field: string | null | undefined,
		range: ThicknessRange | undefined,
		fallback: ThicknessRange
	): NumericThickness | null =>
		field && effectiveType(dataset, field, overrides) === "quantitative"
			? numericThicknessOf(rows, field, range ?? fallback)
			: null

	const build = (channel: keyof AestheticScales) => {
		// Every key of AestheticScales is also a valid EncodingChannel
		// (hue/saturation/brightness/opacity/area/shape/length/angle/pattern).
		// Defensive optional chaining tolerates stale persisted encodings
		// missing newly-added channel keys.
		const field = encodings[channel as keyof Encodings]?.field ?? null
		if (!field) return null
		const type = effectiveType(dataset, field, overrides)
		const values = rows.map((r) => r[field])
		return { field: { name: field, type } as AestheticFieldInfo, values }
	}

	// Color slots store their field INSIDE the slot config (not in
	// `encodings`), so build them from `channelConfigs.colorSlots` rather
	// than `build()`. Same full-dataset invariant: read `rows` directly.
	const buildSlot = (key: ColorSlotKey, slots: ChannelConfigs["colorSlots"]) => {
		const field = slots?.[key]?.field ?? null
		if (!field) return null
		const type = effectiveType(dataset, field, overrides)
		return {
			field: { name: field, type } as AestheticFieldInfo,
			values: rows.map((r) => r[field]),
		}
	}

	const hue = build("hue")
	const outlineHue = build("outlineHue")
	const saturation = build("saturation")
	const brightness = build("brightness")
	const opacity = build("opacity")
	const area = build("area")
	const shape = build("shape")
	const length = build("length")
	const angle = build("angle")
	const pattern = build("pattern")
	// The violin / box body's and the interval bodies' own pattern
	// variables live on the pattern config (`violinField`,
	// `intervalField`), not in `encodings` — same shape as a color slot's
	// field. Only a NAME builds a scale; absent / null don't.
	const bodyPattern = (field: string | null | undefined) => {
		if (typeof field !== "string" || !field) return null
		const type = effectiveType(dataset, field, overrides)
		return {
			categories: patternCategoriesFor(
				rows.map((r) => r[field]),
				type
			),
			field: { name: field, type } as AestheticFieldInfo,
		}
	}

	const hueLegendCfg = legendChannelCfgs.hue
	const hueDomain = hue
		? (resolveLegendDomain(hue.values, hue.field.type, hueLegendCfg) ??
			undefined)
		: undefined
	const opacityLegendCfg = legendChannelCfgs.opacity
	const opacityDomain = opacity
		? (resolveLegendDomain(
				opacity.values,
				opacity.field.type,
				opacityLegendCfg,
			) ?? undefined)
		: undefined
	const areaLegendCfg = legendChannelCfgs.area
	const areaDomain = area
		? (resolveLegendDomain(area.values, area.field.type, areaLegendCfg) ??
			undefined)
		: undefined
	const lengthLegendCfg = legendChannelCfgs.length
	const lengthDomain = length
		? (resolveLegendDomain(
				length.values,
				length.field.type,
				lengthLegendCfg,
			) ?? undefined)
		: undefined
	const angleLegendCfg = legendChannelCfgs.angle
	const angleDomain = angle
		? (resolveLegendDomain(angle.values, angle.field.type, angleLegendCfg) ??
			undefined)
		: undefined

	// Secondary color encodings varying by the Color variable inherit its
	// per-value palette positions — the same seeding the render configs
	// apply (`linkColorConfigs`).
	// An untouched violin / box or density-curve fill slot varies by the
	// Color variable (`withColorSlotDefaults`) — the same render-side
	// default `renderChannelConfigsAtom` applies.
	const slotConfigs = hue
		? withColorSlotDefaults(channelConfigs, encodings, hue.field.type, theme)
		: channelConfigs
	const linked = hue
		? linkColorConfigs(slotConfigs, encodings, hue.field.type)
		: channelConfigs
	const colorSlots: AestheticScales["colorSlots"] = {}
	for (const def of COLOR_SLOT_REGISTRY) {
		const built = buildSlot(def.key, slotConfigs.colorSlots)
		if (!built) continue
		const slotCfg = slotConfigs.colorSlots?.[def.key]
		// Only some slots are legend candidates (line/rug/violin*); the cast
		// tolerates non-candidate keys (stem/spine), which simply have no
		// per-channel break config.
		const slotLegendCfg =
			legendChannelCfgs[def.key as keyof typeof legendChannelCfgs]
		const slotDomain =
			resolveLegendDomain(built.values, built.field.type, slotLegendCfg) ??
			undefined
		colorSlots[def.key] = {
			scale: makeHueScale(
				built.values,
				built.field.type,
				linked.colorSlots?.[def.key]?.hue,
				slotCfg?.palette ?? undefined,
				slotDomain
			),
			field: built.field,
		}
	}

	// Opacity slots store their field inside the slot config (like color
	// slots). Build an opacity scale per mapped slot; renderers fall back to
	// the slot's static level when there's no scale.
	const opacitySlotsScales: AestheticScales["opacitySlots"] = {}
	for (const def of OPACITY_SLOT_REGISTRY) {
		const field = channelConfigs.opacitySlots?.[def.key]?.field ?? null
		if (!field) continue
		const type = effectiveType(dataset, field, overrides)
		opacitySlotsScales[def.key] = {
			scale: makeOpacityScale(
				rows.map((r) => r[field]),
				type,
				channelConfigs.opacitySlots?.[def.key]?.opacity
			) as UnitScale,
			field: { name: field, type },
		}
	}

	// Saturation / brightness slots, same shape: a scale per mapped slot.
	const buildModulationSlots = (
		key: "saturationSlots" | "brightnessSlots"
	): ModulationSlotScales => {
		const out: ModulationSlotScales = {}
		const makeScale =
			key === "saturationSlots" ? makeSaturationScale : makeBrightnessScale
		for (const def of MODULATION_SLOT_REGISTRY) {
			const slotCfg = channelConfigs[key]?.[def.key]
			const field = slotCfg?.field ?? null
			if (!field) continue
			const type = effectiveType(dataset, field, overrides)
			out[def.key] = {
				scale: makeScale(
					rows.map((r) => r[field]),
					type,
					slotCfg?.range
				),
				field: { name: field, type },
			}
		}
		return out
	}

	return {
		hue: hue
			? {
					scale: makeHueScale(
						hue.values,
						hue.field.type,
						channelConfigs.hue,
						// Pick the ordinal palette for ordinal hue fields so
						// theme-supplied sequential palettes drive the
						// rendering; fall back to the categorical palette
						// when no ordinal palette is configured.
						hue.field.type === "ordinal"
							? (channelConfigs.ordinalPalette ??
								channelConfigs.categoricalPalette)
							: channelConfigs.categoricalPalette,
						hueDomain,
					),
					field: hue.field,
				}
			: null,
		outlineHue: outlineHue
			? {
					scale: makeHueScale(
						outlineHue.values,
						outlineHue.field.type,
						linked.outlineHue,
						outlinePaletteForHueType(outlineHue.field.type, channelConfigs),
					),
					field: outlineHue.field,
				}
			: null,
		saturation: saturation
			? {
					scale: makeSaturationScale(
						saturation.values,
						saturation.field.type,
						channelConfigs.saturation
					) as UnitScale,
					field: saturation.field,
				}
			: null,
		brightness: brightness
			? {
					scale: makeBrightnessScale(
						brightness.values,
						brightness.field.type,
						channelConfigs.brightness
					) as UnitScale,
					field: brightness.field,
				}
			: null,
		opacity: opacity
			? {
					scale: makeOpacityScale(
						opacity.values,
						opacity.field.type,
						channelConfigs.opacity,
						opacityDomain,
					) as UnitScale,
					field: opacity.field,
				}
			: null,
		area: area
			? {
					scale: makeAreaScale(
						area.values,
						area.field.type,
						channelConfigs.area,
						areaDomain,
						true,
						levelOrders[area.field.name],
					),
					field: area.field,
				}
			: null,
		shape: shape
			? {
					idx: makeShapeIndexer(
						shape.values,
						shape.field.type,
						channelConfigs.shape
					),
					field: shape.field,
				}
			: null,
		length: length
			? {
					scale: makeLengthScale(
						length.values,
						length.field.type,
						channelConfigs.length,
						lengthDomain,
					),
					field: length.field,
				}
			: null,
		angle: angle
			? {
					scale: makeAngleScale(
						angle.values,
						angle.field.type,
						channelConfigs.angle,
						angleDomain,
						true,
						levelOrders[angle.field.name],
					),
					field: angle.field,
				}
			: null,
		pattern: pattern
			? {
					categories: patternCategoriesFor(
						pattern.values,
						pattern.field.type
					),
					field: pattern.field,
				}
			: null,
		violinPattern: bodyPattern(channelConfigs.pattern?.violinField),
		intervalPattern: bodyPattern(channelConfigs.pattern?.intervalField),
		colorSlots,
		opacitySlots: opacitySlotsScales,
		saturationSlots: buildModulationSlots("saturationSlots"),
		brightnessSlots: buildModulationSlots("brightnessSlots"),
		thickness: {
			segment: numericThickness(channelConfigs.length?.segmentThicknessField, channelConfigs.length?.segmentThicknessRange, DEFAULT_LINE_THICKNESS_RANGE),
			outline: numericThickness(channelConfigs.shape?.outlineWidthField, channelConfigs.shape?.outlineWidthRange, DEFAULT_OUTLINE_THICKNESS_RANGE),
			line: numericThickness(channelConfigs.connection?.thicknessField, channelConfigs.connection?.thicknessRange, DEFAULT_LINE_THICKNESS_RANGE),
		},
		themeInkFallback,
	}
}
