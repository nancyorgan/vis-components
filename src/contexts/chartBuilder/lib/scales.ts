import { extent } from "d3-array"
import { hsl } from "d3-color"
import {
	type scaleBand,
	scaleDiverging,
	scaleLinear,
	scaleOrdinal,
	scalePoint,
	scalePow,
	scaleSequential,
	scaleSqrt,
	scaleTime,
} from "d3-scale"
import {
	interpolateBlues,
	interpolateBrBG,
	interpolateInferno,
	interpolateMagma,
	interpolatePiYG,
	interpolatePlasma,
	interpolatePRGn,
	interpolatePuOr,
	interpolateRdBu,
	interpolateRdYlBu,
	interpolateSpectral,
	interpolateViridis,
} from "d3-scale-chromatic"

// RColorBrewer Set3 — 12-color qualitative palette.
export const CATEGORICAL_HUE_PALETTE: readonly string[] = [
	"#8DD3C7",
	"#FFFFB3",
	"#BEBADA",
	"#FB8072",
	"#80B1D3",
	"#FDB462",
	"#B3DE69",
	"#FCCDE5",
	"#D9D9D9",
	"#BC80BD",
	"#CCEBC5",
	"#FFED6F",
]
import {
	symbol,
	symbolCircle,
	symbolCross,
	symbolDiamond,
	symbolSquare,
	symbolStar,
	symbolTriangle,
	type CanvasPath_D3Shape,
} from "d3-shape"

import type {
	AreaConfig,
	BrightnessConfig,
	HueConfig,
	OpacityConfig,
	PaletteName,
	PatternConfig,
	SaturationConfig,
	ShapeConfig,
} from "./channelConfig"
import {
	DEFAULT_AREA_CONFIG,
	DEFAULT_BRIGHTNESS_CONFIG,
	DEFAULT_OPACITY_QUANTITATIVE,
	DEFAULT_SATURATION_CONFIG,
} from "./channelConfig"
import { gradientInterpolator } from "./colorInterpolate"
import { parseLocalDate } from "./localDate"
import { applyLevelOrder } from "./smartSort"
import type { FieldType } from "./types"

export const PALETTE_INTERPOLATORS: Record<PaletteName, (t: number) => string> = {
	viridis: interpolateViridis,
	plasma: interpolatePlasma,
	inferno: interpolateInferno,
	magma: interpolateMagma,
	blues: interpolateBlues,
	BrBG: interpolateBrBG,
	PiYG: interpolatePiYG,
	PRGn: interpolatePRGn,
	PuOr: interpolatePuOr,
	RdBu: interpolateRdBu,
	RdYlBu: interpolateRdYlBu,
	Spectral: interpolateSpectral,
}

/** Diverging d3 presets — three-anchor palettes whose midpoint is a
 * meaningful neutral. When the data spans 0 these center at 0 (via
 * scaleDiverging); the hue panel renders them with Low/Mid/High rows. */
export const DIVERGING_PRESET_PALETTES: readonly PaletteName[] = [
	"BrBG",
	"PiYG",
	"PRGn",
	"PuOr",
	"RdBu",
	"RdYlBu",
	"Spectral",
]

/** Auto midpoint for a diverging scale over [lo, hi]: 0 when the data
 * spans it (the conventional diverging center), else the domain midpoint. */
export const autoDivergingMid = (lo: number, hi: number): number =>
	lo < 0 && hi > 0 ? 0 : (lo + hi) / 2

export type ParsedValue = number | Date | string | null

export const parseValue = (raw: unknown, type: FieldType): ParsedValue => {
	if (raw === undefined || raw === null) return null
	const s = String(raw)
	if (s.trim() === "") return null
	if (type === "quantitative") {
		const n = Number(s)
		return Number.isFinite(n) ? n : null
	}
	if (type === "temporal") {
		// A NUMBER is epoch ms — the unit every computed temporal value in the
		// app carries (annotation coordinates, domain pins, custom breaks). Data
		// cells are always strings (`rows: Record<string, string>`), so a bare
		// year never arrives here as a number. Stringifying first would make
		// `new Date("1577836800000")`, an Invalid Date, and drop the value.
		// Cells read on the LOCAL clock (`parseLocalDate`), the one the time
		// scale, its `nice()`, the ticks and the pins all use — plain
		// `new Date("2020-01-01")` is UTC midnight, the evening before here.
		const d = typeof raw === "number" ? new Date(raw) : new Date(parseLocalDate(s))
		return Number.isNaN(d.getTime()) ? null : d
	}
	// ordinal: try numeric, else string
	if (type === "ordinal") {
		const n = Number(s)
		return Number.isFinite(n) ? n : s
	}
	return s
}

/** Numeric coercion for aggregators. Returns null for missing / blank /
 * non-numeric cells — unlike bare `Number()`, where `Number("")`,
 * `Number("  ")`, and `Number(null)` are all 0, silently turning blank
 * cells into legitimate-looking zeros in sums and means. */
export const parseNumericCell = (raw: unknown): number | null => {
	const v = parseValue(raw, "quantitative")
	return typeof v === "number" ? v : null
}

const isNumericOrdinal = (vals: ParsedValue[]) =>
	vals.every((v) => typeof v === "number")

export type PositionScale =
	| ReturnType<typeof scaleLinear<number, number>>
	| ReturnType<typeof scaleTime<number, number>>
	| ReturnType<typeof scalePoint<string>>
	| ReturnType<typeof scaleBand<string>>

/** Which way a position scale's DATA order runs on screen: +1 when its
 *  start — the first category in display order, the smallest number, the
 *  earliest date — sits at the smaller pixel (left, or top), -1 when it
 *  sits at the larger. Categories run down a Y axis (+1); numbers and
 *  dates run up it (-1). */
export const scaleDataDirection = (scale: PositionScale): 1 | -1 => {
	const range = scale.range()
	const pixels = (range[range.length - 1] ?? 0) - (range[0] ?? 0)
	const domain = scale.domain() as unknown[]
	// A point / band scale's domain IS its display order; a continuous one's
	// runs from its first value to its last.
	const ordered = typeof (scale as { step?: unknown }).step === "function"
	const values = ordered ? 1 : Number(domain[domain.length - 1]) - Number(domain[0])
	return pixels * (values < 0 ? -1 : 1) < 0 ? -1 : 1
}

/** Inset a pixel range by `inset` on BOTH ends, inward regardless of
 *  direction (a y-axis range is reversed: top-to-bottom, so r0 > r1). */
const insetRangeInward = (
	range: [number, number],
	inset: number
): [number, number] => {
	const [r0, r1] = range
	return r0 > r1 ? [r0 - inset, r1 + inset] : [r0 + inset, r1 - inset]
}

/** Numeric-ordinal axes use a linear scale (so positions still reflect
 *  magnitude), but like categorical axes they should leave a little
 *  breathing room before the first value and after the last instead of
 *  butting them against the plot edges. Inset the range by half a step
 *  (`R / 2N`) — matching the outer padding a `scalePoint` with
 *  `padding(0.5)` gives a categorical axis of N values, so numeric-ordinal
 *  and categorical axes pad identically. */
const insetNumericOrdinalRange = (
	range: [number, number],
	distinctCount: number
): [number, number] => {
	if (distinctCount < 2) return range
	const halfStep = Math.abs(range[1] - range[0]) / (2 * distinctCount)
	return insetRangeInward(range, halfStep)
}

export const makePositionScale = (
	rawValues: unknown[],
	type: FieldType,
	range: [number, number],
	pinnedOrder?: readonly string[]
): PositionScale => {
	if (type === "quantitative") {
		const nums = rawValues
			.map((v) => parseValue(v, "quantitative"))
			.filter((v): v is number => typeof v === "number")
		const [lo = 0, hi = 1] = extent(nums) as [number, number]
		return scaleLinear().domain([lo, hi]).range(range).nice()
	}
	if (type === "temporal") {
		const dates = rawValues
			.map((v) => parseValue(v, "temporal"))
			.filter((v): v is Date => v instanceof Date)
		const [lo = new Date(0), hi = new Date(1)] = extent(dates) as [Date, Date]
		return scaleTime().domain([lo, hi]).range(range).nice()
	}
	if (type === "ordinal") {
		const parsed = rawValues
			.map((v) => parseValue(v, "ordinal"))
			.filter((v) => v !== null) as Array<number | string>
		if (isNumericOrdinal(parsed)) {
			const nums = parsed as number[]
			const [lo = 0, hi = 1] = extent(nums) as [number, number]
			const insetRange = insetNumericOrdinalRange(range, new Set(nums).size)
			return scaleLinear().domain([lo, hi]).range(insetRange).nice()
		}
		// Honor the user's pinned ordering; fall back to smart-sort.
		const uniqueStrings = applyLevelOrder(
			[...new Set(parsed.map(String))],
			"ordinal",
			pinnedOrder
		)
		return buildCategoricalScale(uniqueStrings, range)
	}
	// categorical — pinned order wins; otherwise discovery order.
	const uniqueStrings = applyLevelOrder(
		[
			...new Set(
				rawValues
					.map((v) => parseValue(v, "categorical"))
					.filter((v): v is string => typeof v === "string")
			),
		],
		"categorical",
		pinnedOrder
	)
	return buildCategoricalScale(uniqueStrings, range)
}

/** Replace a position scale's domain with user-supplied bounds. Valid for
 * quantitative (or numeric-ordinal) scales — which use scaleLinear under the
 * hood — and temporal scales (scaleTime), whose domain is a [Date, Date] pair;
 * for temporal axes the bounds arrive as epoch milliseconds and get wrapped
 * back into Dates. Categorical / string-ordinal axes return unchanged. When
 * only one of min/max is set, the other is preserved. `nice()` is
 * intentionally NOT re-applied: user-set bounds should be respected exactly.
 * Used by ScatterPlot and HexbinPlot (whose data-space binning replicates
 * the same domain math — see lib/hexbins.ts). */
export const overrideLinearDomain = (
	scale: PositionScale,
	type: FieldType,
	min: number | undefined,
	max: number | undefined
): PositionScale => {
	if (min === undefined && max === undefined) return scale
	if (type === "temporal") {
		const timeScale = scale as { domain: (d?: [Date, Date]) => unknown }
		const [loCur, hiCur] = (timeScale.domain as () => [Date, Date])()
		timeScale.domain([
			min === undefined ? loCur : new Date(min),
			max === undefined ? hiCur : new Date(max),
		])
		return scale
	}
	if (type !== "quantitative" && type !== "ordinal") return scale
	const linear = scale as { domain: (d?: [number, number]) => unknown }
	const [loCur, hiCur] = (linear.domain as () => [number, number])()
	linear.domain([min ?? loCur, max ?? hiCur])
	return scale
}

/** Construct a scalePoint for a categorical (or string-ordinal) axis.
 *  `padding(0.5)` puts the first/last values half a step in from the range
 *  edges (two categories at the quarter points, a lone category centered)
 *  on every axis, faceted or not — see APPLICATION.md §15.11 for why the
 *  fixed-pixel edge anchoring faceted charts briefly used was dropped. */
const buildCategoricalScale = (
	domain: string[],
	range: [number, number]
): PositionScale =>
	scalePoint<string>().domain(domain).range(range).padding(0.5)

export const applyPositionScale = (
	scale: PositionScale,
	raw: unknown,
	type: FieldType
): number | null => {
	const v = parseValue(raw, type)
	if (v === null) return null
	if (
		type === "quantitative" ||
		(type === "ordinal" && typeof v === "number")
	) {
		const linScale = scale as ReturnType<typeof scaleLinear<number, number>>
		return linScale(v as number)
	}
	if (type === "temporal" && v instanceof Date) {
		const timeScale = scale as ReturnType<typeof scaleTime<number, number>>
		return timeScale(v)
	}
	const pointScale = scale as ReturnType<typeof scalePoint<string>>
	const out = pointScale(String(v))
	return out === undefined ? null : out
}

// Area → radius. Quantitative and NUMERIC-ordinal fields drive a continuous
// scalePow (√value keeps circle AREA ∝ value; see `AreaConfig.sizeBy`). A
// NON-numeric ordinal (e.g. low/medium/high) has no meaningful magnitude, so
// instead of coercing every category to 0 and collapsing all marks to the
// default size, it maps each distinct category to a discrete radius — spread
// evenly across [minRadius, maxRadius] through the same area/diameter
// transform, with optional per-category overrides.
export type AreaScale =
	| { kind: "numeric"; scale: ReturnType<typeof scaleSqrt<number, number>> }
	| { kind: "ordinal"; radiusFor: (raw: unknown) => number | null }

/** Distinct categories of a NON-numeric ordinal, in rank order — the exact
 *  order `makeAreaScale` spreads them across the radius range. The user's
 *  pinned level order (Fields reorder) wins; otherwise first-seen order.
 *  Returns null when the values are empty or all-numeric (those size
 *  continuously from the value, not by category rank). Shared by the area
 *  size legend and the sidebar per-category editor so both agree on which
 *  categories exist and in what order. */
export const ordinalAreaCategories = (
	rawValues: unknown[],
	pinnedOrder?: readonly string[],
): string[] | null => {
	const parsed = rawValues
		.map((v) => parseValue(v, "ordinal"))
		.filter((v) => v !== null) as Array<number | string>
	if (parsed.length === 0) return null
	if (parsed.every((v) => typeof v === "number")) return null
	const discovered = [...new Set(parsed.map(String))]
	// Only a USER pin re-ranks; without one keep first-seen order (never
	// smart-sort — an ordinal's data order is its rank until the user says otherwise).
	return pinnedOrder && pinnedOrder.length > 0
		? applyLevelOrder(discovered, "ordinal", pinnedOrder)
		: discovered
}

export const makeAreaScale = (
	rawValues: unknown[],
	type: FieldType,
	config: AreaConfig = DEFAULT_AREA_CONFIG,
	domainOverride?: [number, number],
	clamp = true,
	/** User-pinned level order for the field (Fields reorder). Re-ranks a
	 *  non-numeric ordinal: first pinned level → minRadius, last → maxRadius. */
	pinnedOrder?: readonly string[],
): AreaScale => {
	if (type === "ordinal") {
		const unique = ordinalAreaCategories(rawValues, pinnedOrder)
		if (unique) {
			// A non-numeric ordinal has no magnitude, only rank order, so the
			// area/diameter (√ vs. linear) distinction is meaningless — spread
			// the categories at EVEN radius steps across [minRadius, maxRadius]
			// (first → min, last → max), matching how the length/angle channels
			// handle ordinals. Rank follows the pinned order when the user has
			// reordered the field's levels. Per-category overrides win.
			const n = Math.max(1, unique.length - 1)
			const { minRadius, maxRadius } = config
			const overrides = config.overrides ?? {}
			return {
				kind: "ordinal",
				radiusFor: (raw) => {
					const v = parseValue(raw, "ordinal")
					if (v === null) return null
					const key = String(v)
					if (overrides[key] !== undefined) return overrides[key]
					const idx = unique.indexOf(key)
					return idx === -1
						? null
						: minRadius + (idx / n) * (maxRadius - minRadius)
				},
			}
		}
	}

	const nums = rawValues
		.map((v) => parseValue(v, type === "ordinal" ? "ordinal" : "quantitative"))
		.filter((v): v is number => typeof v === "number")
	const [dataLo = 0, dataHi = 1] = extent(nums) as [number, number]
	const [lo, hi] = domainOverride ?? [dataLo, dataHi]
	// Exponent 0.5 (√, the scaleSqrt default) keeps circle AREA proportional
	// to the value; "diameter" mode drives the radius linearly instead —
	// perceptually exaggerated, but legible on narrow-range data. See
	// `AreaConfig.sizeBy`.
	return {
		kind: "numeric",
		scale: scalePow()
			.exponent(config.sizeBy === "diameter" ? 1 : 0.5)
			.domain([lo, hi])
			.range([config.minRadius, config.maxRadius])
			.clamp(clamp),
	}
}

export const applyAreaScale = (
	areaScale: AreaScale,
	raw: unknown,
	type: FieldType
): number | null => {
	if (areaScale.kind === "ordinal") return areaScale.radiusFor(raw)
	const v = parseValue(raw, type === "ordinal" ? "ordinal" : "quantitative")
	return typeof v === "number" ? areaScale.scale(v) : null
}

// Hue → color scale (categorical or quantitative)
export type HueScale =
	| {
			kind: "categorical"
			scale: ReturnType<typeof scaleOrdinal<string, string>>
	  }
	| {
			kind: "sequential"
			scale: ReturnType<typeof scaleSequential<string>>
	  }
	| {
			kind: "diverging"
			scale: ReturnType<typeof scaleDiverging<string>>
	  }
	| {
			kind: "linear"
			scale: ReturnType<typeof scaleLinear<string, string>>
	  }

/** Palette array driving the `outlineHue` categorical/ordinal scale. Outline
 *  keeps its OWN palette selection (`outlineCategoricalPalette` /
 *  `outlineOrdinalPalette`) so changing it never disturbs the fill-hue
 *  palette; falls back to the shared fill palette when the user hasn't picked
 *  an outline-specific one (the pre-picker default). */
export const outlinePaletteForHueType = (
	type: FieldType,
	configs: {
		categoricalPalette?: readonly string[]
		ordinalPalette?: readonly string[]
		outlineCategoricalPalette?: readonly string[]
		outlineOrdinalPalette?: readonly string[]
	},
): readonly string[] | undefined => {
	if (type === "ordinal") {
		return (
			configs.outlineOrdinalPalette ??
			configs.outlineCategoricalPalette ??
			configs.ordinalPalette ??
			configs.categoricalPalette
		)
	}
	return configs.outlineCategoricalPalette ?? configs.categoricalPalette
}

export const makeHueScale = (
	rawValues: unknown[],
	type: FieldType,
	config?: HueConfig,
	customPalette?: readonly string[],
	domainOverride?: [number, number],
	clamp = true,
): HueScale => {
	const isQuantitative = type === "quantitative" || type === "temporal"
	// Pull numeric domain for quantitative/temporal modes (needed whether or not
	// the user supplied anchor values).
	const temporalNums = (): number[] =>
		rawValues
			.map((v) => parseValue(v, "temporal"))
			.filter((v): v is Date => v instanceof Date)
			.map((d) => d.getTime())
	const quantitativeNums = (): number[] =>
		rawValues
			.map((v) => parseValue(v, "quantitative"))
			.filter((v): v is number => typeof v === "number")
	let nums: number[]
	if (!isQuantitative) nums = []
	else if (type === "temporal") nums = temporalNums()
	else nums = quantitativeNums()
	const [dataLoRaw = 0, dataHiRaw = 1] = isQuantitative
		? (extent(nums) as [number, number])
		: [0, 1]
	// Legend-breaks override the data extent for the scale's domain, so the
	// gradient bar visually spans the user-chosen range and marks get colors
	// from that scale. `clamp=true` keeps out-of-range data pinned to endpoints.
	const [dataLo, dataHi] = domainOverride ?? [dataLoRaw, dataHiRaw]

	if (isQuantitative) {
		// Quantitative: either a named palette or a custom domain-anchored scale.
		if (
			config?.kind === "quantitative" &&
			config.palette === "custom" &&
			config.customStops &&
			config.customStops.length >= 2
		) {
			// N-stop custom gradient. Each stop has an optional `value`; null
			// stops get auto-positioned (first → dataLo, last → dataHi,
			// middles spread evenly across the remaining indices).
			const stops = config.customStops
			const n = stops.length
			const domain = stops.map((s, i) => {
				if (s.value !== null && Number.isFinite(s.value)) return s.value
				if (i === 0) return dataLo
				if (i === n - 1) return dataHi
				return dataLo + ((dataHi - dataLo) * i) / (n - 1)
			})
			const range = stops.map((s) => s.color)
			return {
				kind: "linear",
				scale: scaleLinear<string, string>()
					.domain(domain)
					.range(range)
					.interpolate(gradientInterpolator(config.interpolation) as never)
					.clamp(clamp),
			}
		}
		if (
			config?.kind === "quantitative" &&
			(config.palette === "custom" ||
				config.palette === "customLinear" ||
				config.palette === "customDiverging")
		) {
			const lo = config.lowValue ?? dataLo
			const hi = config.highValue ?? dataHi
			const midV = config.midValue ?? autoDivergingMid(lo, hi)
			const hasMid = config.midColor !== null
			const domain = hasMid ? [lo, midV, hi] : [lo, hi]
			const range = hasMid
				? [config.lowColor, config.midColor as string, config.highColor]
				: [config.lowColor, config.highColor]
			return {
				kind: "linear",
				scale: scaleLinear<string, string>()
					.domain(domain)
					.range(range)
					.interpolate(gradientInterpolator(config.interpolation) as never)
					.clamp(clamp),
			}
		}
		const paletteName: PaletteName =
			config?.kind === "quantitative"
				? (config.palette as PaletteName)
				: "viridis"
		const interpolator =
			PALETTE_INTERPOLATORS[paletteName] ?? interpolateViridis
		// Diverging presets center on 0 when the data spans it — the palette's
		// neutral midpoint then marks the sign change, not the domain midpoint.
		if (
			DIVERGING_PRESET_PALETTES.includes(paletteName) &&
			dataLo < 0 &&
			dataHi > 0
		) {
			const divScale = scaleDiverging(interpolator)
				.domain([dataLo, 0, dataHi])
				.clamp(clamp)
			return { kind: "diverging", scale: divScale }
		}
		const seqScale = scaleSequential(interpolator).domain([dataLo, dataHi])
		// scaleSequential normalizes internally; `clamp(false)` lets t escape
		// [0,1] and produces extrapolated/out-of-gamut colors. Default keeps
		// the historical behavior (implicit clamp via t-normalization).
		if (!clamp) seqScale.clamp(false)
		return { kind: "sequential", scale: seqScale }
	}

	// Categorical
	const uniqueStrings = [
		...new Set(
			rawValues
				.map((v) => parseValue(v, type))
				.filter((v) => v !== null)
				.map(String)
		),
	]
	const scheme = customPalette ?? CATEGORICAL_HUE_PALETTE
	const baseRange = uniqueStrings.map((_, i) => scheme[i % scheme.length])
	// Apply per-value overrides on top of the default assignment.
	const overrides = config?.kind === "categorical" ? config.colors : undefined
	const finalRange = baseRange.map((c, i) => {
		const v = uniqueStrings[i]
		return overrides && overrides[v] ? overrides[v] : c
	})
	return {
		kind: "categorical",
		scale: scaleOrdinal<string, string>()
			.domain(uniqueStrings)
			.range(finalRange),
	}
}

export const applyHueScale = (
	hs: HueScale,
	raw: unknown,
	type: FieldType
): string | null => {
	const v = parseValue(raw, type)
	if (v === null) return null
	if (hs.kind === "sequential" || hs.kind === "diverging" || hs.kind === "linear") {
		const n = v instanceof Date ? v.getTime() : typeof v === "number" ? v : null
		return n === null ? null : hs.scale(n)
	}
	return hs.scale(String(v))
}

// Saturation / brightness: modulate a base color via HSL. Both channels now
// accept a config that determines the output HSL-component range; defaults
// preserve the earlier behavior (saturation 0.2–1.0, brightness 0.25–0.85).
export type UnitScale = (raw: unknown) => number | null

const makeUnitScaleInner = (
	rawValues: unknown[],
	type: FieldType,
	outRange: [number, number] = [0, 1],
	domainOverride?: [number, number],
	clamp = true,
): UnitScale => {
	if (type === "quantitative" || type === "temporal") {
		const nums =
			type === "temporal"
				? rawValues
						.map((v) => parseValue(v, "temporal"))
						.filter((v): v is Date => v instanceof Date)
						.map((d) => d.getTime())
				: rawValues
						.map((v) => parseValue(v, "quantitative"))
						.filter((v): v is number => typeof v === "number")
		const [dataLo = 0, dataHi = 1] = extent(nums) as [number, number]
		const [lo, hi] = domainOverride ?? [dataLo, dataHi]
		const s = scaleLinear().domain([lo, hi]).range(outRange).clamp(clamp)
		return (raw) => {
			const v = parseValue(raw, type)
			if (v === null) return null
			const n = v instanceof Date ? v.getTime() : (v as number)
			return typeof n === "number" ? s(n) : null
		}
	}
	if (type === "ordinal") {
		const parsed = rawValues
			.map((v) => parseValue(v, "ordinal"))
			.filter((v) => v !== null) as Array<number | string>
		const numericOrdinal = parsed.every((v) => typeof v === "number")
		if (numericOrdinal) {
			const nums = parsed as number[]
			const [lo = 0, hi = 1] = extent(nums) as [number, number]
			const s = scaleLinear().domain([lo, hi]).range(outRange).clamp(true)
			return (raw) => {
				const v = parseValue(raw, "ordinal")
				return typeof v === "number" ? s(v) : null
			}
		}
		const unique = [...new Set(parsed.map(String))]
		const n = Math.max(1, unique.length - 1)
		return (raw) => {
			const v = parseValue(raw, "ordinal")
			if (v === null) return null
			const idx = unique.indexOf(String(v))
			return idx === -1
				? null
				: outRange[0] + (idx / n) * (outRange[1] - outRange[0])
		}
	}
	// categorical: evenly spaced positions across outRange
	const unique = [
		...new Set(
			rawValues
				.map((v) => parseValue(v, "categorical"))
				.filter((v): v is string => typeof v === "string")
		),
	]
	const n = Math.max(1, unique.length - 1)
	return (raw) => {
		const v = parseValue(raw, "categorical")
		if (v === null) return null
		const idx = unique.indexOf(String(v))
		return idx === -1
			? null
			: outRange[0] + (idx / n) * (outRange[1] - outRange[0])
	}
}

// Per-value overrides win for categorical / ordinal fields (set in the
// sidebar's per-category editor, and by the packed-circles derived panels);
// an unset value keeps the even min→max spread. Quantitative / temporal
// fields modulate continuously and ignore overrides entirely.
const withModulationOverrides = (
	base: UnitScale,
	type: FieldType,
	overrides: Record<string, number> | undefined
): UnitScale => {
	if (
		!overrides ||
		Object.keys(overrides).length === 0 ||
		type === "quantitative" ||
		type === "temporal"
	)
		return base
	return (raw) => {
		const v = parseValue(raw, type)
		if (v === null) return null
		const o = overrides[String(v)]
		return o !== undefined ? o : base(raw)
	}
}

export const makeSaturationScale = (
	rawValues: unknown[],
	type: FieldType,
	config: SaturationConfig = DEFAULT_SATURATION_CONFIG
): UnitScale =>
	withModulationOverrides(
		makeUnitScaleInner(rawValues, type, [config.min, config.max]),
		type,
		config.overrides
	)

export const makeBrightnessScale = (
	rawValues: unknown[],
	type: FieldType,
	config: BrightnessConfig = DEFAULT_BRIGHTNESS_CONFIG
): UnitScale =>
	withModulationOverrides(
		makeUnitScaleInner(rawValues, type, [config.min, config.max]),
		type,
		config.overrides
	)

// Opacity — quantitative scales to [min, max] (default 0.2–1); categorical /
// ordinal reads each category's override (default 1 if unset).
export const makeOpacityScale = (
	rawValues: unknown[],
	type: FieldType,
	config?: OpacityConfig,
	domainOverride?: [number, number],
	clamp = true,
): UnitScale => {
	const isQuantitative = type === "quantitative" || type === "temporal"
	if (isQuantitative) {
		const effective =
			config?.kind === "quantitative" ? config : DEFAULT_OPACITY_QUANTITATIVE
		return makeUnitScaleInner(
			rawValues,
			type,
			[effective.min, effective.max],
			domainOverride,
			clamp,
		)
	}
	// Categorical / ordinal: distribute opacity across the same default
	// range as quantitative (0.2 → 1.0) so mapping any field type to
	// opacity produces a visible effect. Per-category overrides win.
	// Without this, every category collapsed to opacity=1 unless the
	// user explicitly set an override — making the encoding feel
	// "broken" the moment a non-numeric field was dropped on it.
	const overrides = config?.kind === "categorical" ? config.overrides : {}
	const fallbackScale = makeUnitScaleInner(rawValues, type, [
		DEFAULT_OPACITY_QUANTITATIVE.min,
		DEFAULT_OPACITY_QUANTITATIVE.max,
	])
	return (raw) => {
		const v = parseValue(raw, type)
		if (v === null) return null
		const str = String(v)
		if (overrides[str] !== undefined) return overrides[str]
		return fallbackScale(raw)
	}
}

/** The level at which saturation / brightness leave the base color ALONE.
 *  Levels are anchored, not absolute: `MODULATION_ANCHOR` is the palette
 *  color itself, below it pulls the HSL component toward 0 (gray / black),
 *  above it toward 1 (full saturation / white). */
export const MODULATION_ANCHOR = 0.5

/** Anchored adjustment of one HSL component. Linear on each side of the
 *  anchor, so the level reads as a dial from "none" (0) through "as the
 *  palette has it" (0.5) to "all the way" (1).
 *
 *  Why anchored rather than absolute: the old behavior ASSIGNED the level
 *  onto the component (`c.l = briOut`), which overwrote the palette color's
 *  own lightness. Every swatch has a different lightness (the bundled
 *  palette spans 0.62–0.90), so with hue also mapped there was NO level
 *  that reproduced the palette — and some swatches sat outside the default
 *  range entirely, so they were unreachable at any level. Anchoring gives
 *  one level, the same for every hue, that means "the real color", which
 *  is also what makes the hue legend's un-modulated swatch honest. */
const anchoredComponent = (base: number, level: number): number => {
	const v = Math.max(0, Math.min(1, level))
	return v < MODULATION_ANCHOR
		? base * (v / MODULATION_ANCHOR)
		: base + (1 - base) * ((v - MODULATION_ANCHOR) / (1 - MODULATION_ANCHOR))
}

// Modulate a base color using saturation/brightness scale outputs, each read
// as an anchored level (see `anchoredComponent`).
export const modulateColor = (
	base: string,
	satOut: number | null,
	briOut: number | null
): string => {
	// A level sitting exactly ON the anchor is a no-op, so return the base
	// string untouched rather than round-tripping it through HSL — the
	// anchor must yield the palette's EXACT hex, not one off by a rounding
	// step, or "0.5 is the real color" stops being literally true.
	const satActive = satOut !== null && satOut !== MODULATION_ANCHOR
	const briActive = briOut !== null && briOut !== MODULATION_ANCHOR
	if (!satActive && !briActive) return base
	const c = hsl(base)
	if (satActive) c.s = anchoredComponent(c.s, satOut)
	if (briActive) c.l = anchoredComponent(c.l, briOut)
	return c.formatHex()
}

// Shape: ordered palette of d3 symbol types. Index 0 is the default (circle).
// All shapes are filled — the user customizes hollow / outline-only looks
// via the per-shape fill / outline color controls (set fill to "none" for
// an outlined-only mark, or pair a light fill with a dark stroke).
// Append only: a shape's palette index is what saved visuals, themes and
// legend swatch choices store. Custom glyphs live at a FIXED base well
// past the palette (`CUSTOM_GLYPH_BASE` in lib/customGlyphs), so growing
// this list never collides with them.
export const SHAPE_PALETTE = [
	symbolCircle,
	symbolSquare,
	symbolTriangle,
	symbolDiamond,
	symbolCross,
	symbolStar,
]

// Returns an SVG path `d` string for the given shape index and circle-equivalent radius.
export const symbolPath = (shapeIdx: number, radius: number): string => {
	const type = SHAPE_PALETTE[shapeIdx % SHAPE_PALETTE.length]
	const area = Math.PI * radius * radius
	return symbol().type(type).size(area)() ?? ""
}

/** Ratio of each palette symbol's bounding half-extent to its circle-
 * equivalent radius, measured once from the symbol's own draw calls so it
 * tracks d3's geometry exactly. d3 sizes symbols by AREA, so pointed
 * shapes reach past the radius: star ≈1.67×, diamond ≈1.65×, triangle
 * ≈1.56×, cross ≈1.19×; the square sits inside it (≈0.89×). */
const SYMBOL_EXTENT_FACTORS: readonly number[] = SHAPE_PALETTE.map((type) => {
	let max = 0
	const track = (x: number, y: number) => {
		max = Math.max(max, Math.abs(x), Math.abs(y))
	}
	const unsupported = (method: string) => () => {
		throw new Error(`symbolExtent: a palette symbol draws with ${method}`)
	}
	const recorder: CanvasPath_D3Shape = {
		moveTo: track,
		lineTo: track,
		closePath: () => {},
		arc: (x, y, r) => {
			track(x - r, y - r)
			track(x + r, y + r)
		},
		rect: (x, y, w, h) => {
			track(x, y)
			track(x + w, y + h)
		},
		arcTo: unsupported("arcTo"),
		bezierCurveTo: unsupported("bezierCurveTo"),
		ellipse: unsupported("ellipse"),
		quadraticCurveTo: unsupported("quadraticCurveTo"),
	}
	// Unit circle-equivalent radius → size (area) π.
	type.draw(recorder, Math.PI)
	return max
})

/** Farthest any point of `symbolPath(shapeIdx, radius)` lies from the
 * symbol's center along either axis — the half-side of the smallest
 * centered square that shows the whole symbol. Equals `radius` for the
 * circle alone. */
export const symbolExtent = (shapeIdx: number, radius: number): number =>
	radius * (SYMBOL_EXTENT_FACTORS[shapeIdx % SHAPE_PALETTE.length] ?? 1)

/** The shape a mapped Shape variable's level takes when the user hasn't
 * picked one: the built-in symbols in turn by the level's discovery-order
 * index, cycling past the last (the seventh level is a circle again).
 * Custom glyphs never join the cycle; they are picks only. The ONE rule
 * behind both the drawn glyph (`makeShapeIndexer`: every mark and legend
 * swatch) and the glyph the Shape panel's per-level picker shows selected. */
export const defaultShapeIndex = (levelIndex: number): number =>
	Math.max(0, levelIndex) % SHAPE_PALETTE.length

/** A level's shape index: the user's per-level pick (`ShapeConfig.overrides`,
 * a built-in or a custom glyph's index), else `defaultShapeIndex`. */
export const shapeIndexForLevel = (
	value: string,
	levelIndex: number,
	overrides: Readonly<Record<string, number>> | undefined
): number => {
	const pick = overrides?.[value]
	return typeof pick === "number" ? pick : defaultShapeIndex(levelIndex)
}

// For a shape encoding: given all raw values + their type, return a lookup from
// raw value → shape palette index (`shapeIndexForLevel` over the values'
// discovery order). A blank cell, or an unpicked value outside the domain,
// draws the circle.
export const makeShapeIndexer = (
	rawValues: unknown[],
	type: FieldType,
	config?: ShapeConfig
): ((raw: unknown) => number) => {
	const levelIndex = new Map<string, number>()
	for (const raw of rawValues) {
		const v = parseValue(raw, type)
		if (v === null) continue
		const str = String(v)
		if (!levelIndex.has(str)) levelIndex.set(str, levelIndex.size)
	}
	return (raw) => {
		const v = parseValue(raw, type)
		if (v === null) return 0
		const str = String(v)
		return shapeIndexForLevel(str, levelIndex.get(str) ?? 0, config?.overrides)
	}
}

// Re-export config types used by scales consumers.
export type { PatternConfig }

/**
 * Estimate the maximum number of tick marks that are "meaningful" given the
 * data granularity — i.e. the smallest step between consecutive unique values
 * in the domain. Returns a finite positive integer (at least 2).
 */
export const maxMeaningfulTicks = (
	rawValues: unknown[],
	type: FieldType
): number => {
	if (type === "categorical" || type === "ordinal") {
		const unique = [
			...new Set(
				rawValues
					.map((v) => parseValue(v, type))
					.filter((v) => v !== null)
					.map(String)
			),
		]
		return Math.max(2, unique.length)
	}
	const nums: number[] =
		type === "temporal"
			? rawValues
					.map((v) => parseValue(v, "temporal"))
					.filter((v): v is Date => v instanceof Date)
					.map((d) => d.getTime())
			: rawValues
					.map((v) => parseValue(v, "quantitative"))
					.filter((v): v is number => typeof v === "number")
	if (nums.length < 2) return 12
	const unique = [...new Set(nums)].sort((a, b) => a - b)
	if (unique.length < 2) return 12
	const range = unique[unique.length - 1] - unique[0]
	if (range <= 0) return 2
	let minStep = Infinity
	for (let i = 1; i < unique.length; i++) {
		const step = unique[i] - unique[i - 1]
		if (step > 0 && step < minStep) minStep = step
	}
	if (!Number.isFinite(minStep) || minStep <= 0) return 12
	return Math.max(2, Math.floor(range / minStep) + 1)
}

// Length: quantitative/ordinal → scale to pixel length. Used when the mark
// becomes a line segment.
const LENGTH_RANGE: [number, number] = [4, 40]

export const makeLengthScale = (
	rawValues: unknown[],
	type: FieldType,
	config?: { minLength: number; maxLength: number },
	domainOverride?: [number, number],
	clamp = true,
): ((raw: unknown) => number | null) => {
	const range: [number, number] = config
		? [config.minLength, config.maxLength]
		: LENGTH_RANGE
	if (type === "quantitative" || type === "temporal") {
		const nums =
			type === "temporal"
				? rawValues
						.map((v) => parseValue(v, "temporal"))
						.filter((v): v is Date => v instanceof Date)
						.map((d) => d.getTime())
				: rawValues
						.map((v) => parseValue(v, "quantitative"))
						.filter((v): v is number => typeof v === "number")
		const [dataLo = 0, dataHi = 1] = extent(nums) as [number, number]
		const [lo, hi] = domainOverride ?? [dataLo, dataHi]
		const s = scaleLinear().domain([lo, hi]).range(range).clamp(clamp)
		return (raw) => {
			const v = parseValue(raw, type)
			if (v === null) return null
			const n = v instanceof Date ? v.getTime() : (v as number)
			return typeof n === "number" ? s(n) : null
		}
	}
	// ordinal / categorical: distribute evenly across the length range
	const unit = makeUnitScaleInner(rawValues, type)
	return (raw) => {
		const u = unit(raw)
		return u === null ? null : range[0] + u * (range[1] - range[0])
	}
}

/** A category's levels on Angle, in rank order: the user's pinned order
 *  (Fields reorder), else first seen — as Size ranks an ordinal
 *  (`ordinalAreaCategories`). Null for a number, a date or a numeric
 *  ordinal, which turn by value. */
export const angleCategories = (
	rawValues: unknown[],
	type: FieldType,
	pinnedOrder?: readonly string[],
): string[] | null => {
	if (type === "quantitative" || type === "temporal") return null
	const parsed = rawValues.map((v) => parseValue(v, type)).filter((v) => v !== null) as Array<number | string>
	if (parsed.length === 0) return null
	if (type === "ordinal" && parsed.every((v) => typeof v === "number")) return null
	const discovered = [...new Set(parsed.map(String))]
	return pinnedOrder && pinnedOrder.length > 0 ? applyLevelOrder(discovered, type, pinnedOrder) : discovered
}

/** Where a category's level turns (degrees) with no angle of its own:
 *  evenly from Min toward Max in rank order. Over a full turn (Max − Min
 *  ≥ 360°) the levels stop one step short of Max, so the last never
 *  points where the first does (−180° and 180° are one direction) — but
 *  where `spread` is "ends" (a chart saved before, `AngleConfig.levelSpread`):
 *  the first at Min and the last at Max. */
export const angleLevelDegrees = (
	idx: number,
	n: number,
	minDeg: number,
	maxDeg: number,
	spread?: "ends"
): number => {
	if (n <= 1) return minDeg
	const span = maxDeg - minDeg
	const steps = spread !== "ends" && Math.abs(span) >= 360 ? n : n - 1
	return minDeg + (idx / steps) * span
}

// Angle: radians output. Config accepts degrees (-180 to 180 default). A
// number turns by value from Min to Max (a full turn's ends ARE one
// direction, as for a wind's bearing); a category's levels spread
// (`angleLevelDegrees`), each with its own angle where one is set
// (`overrides`, degrees: the Angle panel's per-category rows).
export const makeAngleScale = (
	rawValues: unknown[],
	type: FieldType,
	config?: { minAngle: number; maxAngle: number; overrides?: Record<string, number>; levelSpread?: "ends" },
	domainOverride?: [number, number],
	clamp = true,
	/** User-pinned level order for the field (Fields reorder). */
	pinnedOrder?: readonly string[],
): ((raw: unknown) => number | null) => {
	const minDeg = config ? config.minAngle : 0
	const maxDeg = config ? config.maxAngle : 360
	const categories = angleCategories(rawValues, type, pinnedOrder)
	if (categories) {
		const overrides = config?.overrides ?? {}
		return (raw) => {
			const v = parseValue(raw, type)
			if (v === null) return null
			const key = String(v)
			const idx = categories.indexOf(key)
			const deg =
				overrides[key] ??
				(idx === -1 ? null : angleLevelDegrees(idx, categories.length, minDeg, maxDeg, config?.levelSpread))
			return deg === null ? null : (deg * Math.PI) / 180
		}
	}
	const minRad = (minDeg * Math.PI) / 180
	const maxRad = (maxDeg * Math.PI) / 180
	const unit = makeUnitScaleInner(rawValues, type, [0, 1], domainOverride, clamp)
	return (raw) => {
		const u = unit(raw)
		return u === null ? null : minRad + u * (maxRad - minRad)
	}
}
