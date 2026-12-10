/** The Legend panel's sparse setters: a value equal to the theme's or the
 * mode's default is stored as "unset", so a fresh chart stays silent. */

import {
	DEFAULT_LEGEND_CONFIG,
	LEGEND_OWN_FIELDS,
	legendChannelHiddenByDefault,
	type LegendChannel,
	type FontConfig,
	type LegendConfig,
	type LegendOwnConfig,
	type LegendDefaultTraits,
	type LegendPreset,
	type LegendSwatchShapeChoice,
	type SwatchForm,
	type SwatchElementSettings,
	type SwatchGroupKey,
	type SwatchShapeChannel,
} from "./labelsConfig"
import type { Theme } from "./types"

export const legendHiddenPatch = (
	cfg: Pick<LegendConfig, "hidden">,
	channel: LegendChannel,
	hidden: boolean,
	traits: LegendDefaultTraits
): Pick<LegendConfig, "hidden"> => {
	const next = { ...cfg.hidden, [channel]: hidden }
	if (hidden === legendChannelHiddenByDefault(channel, traits)) delete next[channel]
	return { hidden: next }
}

/** The legacy swatch fields (read-only fallbacks, `lib/legendSwatch`) that
 *  could show through a section's absent entry for `prop` — the panel knows
 *  exactly (`SwatchSetting.legacy`); a settings patch, with no section to
 *  ask, assumes any that is set does. */
export const legacySwatchFieldSet = (
	cfg: Partial<LegendConfig>,
	ch: SwatchShapeChannel,
	prop: "shape" | "size" | "color" | "outlineWidth" | "outlineColor"
): boolean => {
	switch (prop) {
		case "shape":
			return (ch === "area" || ch === "angle" || ch === "length") && cfg.auxLegendSwatchShape != null
		case "size":
			return ch !== "shape" && cfg.swatchSizes?.shape != null
		case "color":
			return cfg.auxLegendSwatchColor != null || cfg.shapeLegendFillColor != null
		case "outlineWidth":
			return (
				cfg.swatchOutlineWidth != null || cfg.shapeLegendStrokeWidth != null || cfg.auxLegendSwatchStrokeWidth != null
			)
		case "outlineColor":
			return cfg.swatchOutlineColor != null || cfg.shapeLegendStrokeColor != null || cfg.auxLegendSwatchStroke != null
	}
}

/** One per-section entry, sparse: the section's default (`auto`) is stored
 *  as absent — or as an explicit `null` ("the default") where a legacy
 *  field would otherwise show through. */
const sparseEntry = <T,>(
	map: Partial<Record<SwatchShapeChannel, T | null>> | undefined,
	ch: SwatchShapeChannel,
	value: T | null,
	auto: T | null | undefined,
	legacy: boolean
): Partial<Record<SwatchShapeChannel, T | null>> => {
	const next = { ...map }
	if (value === null || (auto !== undefined && value === auto)) {
		if (legacy) next[ch] = null
		else delete next[ch]
	} else next[ch] = value
	return next
}

export const swatchShapePatch = (
	cfg: Pick<LegendConfig, "swatchShapes" | "hueLegendSwatchShape"> & Partial<LegendConfig>,
	ch: SwatchShapeChannel,
	shape: LegendSwatchShapeChoice | null,
	theme: Pick<Theme, "legendSwatchShape">,
	/** The section's own default when it isn't the theme's — a glyph
	 *  section starts from the marks' shape, a mark legend from its mark's
	 *  own form (`lib/legendSwatch`). */
	auto?: SwatchForm,
	legacy: boolean = legacySwatchFieldSet(cfg, ch, "shape")
): Partial<LegendConfig> => {
	const next = { ...cfg.swatchShapes }
	if (shape === (auto !== undefined ? auto : theme.legendSwatchShape)) {
		if (legacy && ch !== "hue") next[ch] = null
		else delete next[ch]
	} else next[ch] = shape === null ? "rect" : shape
	return {
		swatchShapes: next,
		...(ch === "hue" && cfg.hueLegendSwatchShape != null ? { hueLegendSwatchShape: null } : {}),
	}
}

export const swatchSizePatch = (
	cfg: Pick<LegendConfig, "swatchSizes" | "hueLegendSwatchSize"> & Partial<LegendConfig>,
	ch: SwatchShapeChannel,
	size: number | null,
	theme: Pick<Theme, "legendSwatchSize">,
	legacy: boolean = legacySwatchFieldSet(cfg, ch, "size")
): Partial<LegendConfig> => ({
	swatchSizes: sparseEntry(cfg.swatchSizes, ch, size, theme.legendSwatchSize, legacy),
	...(ch === "hue" && cfg.hueLegendSwatchSize != null ? { hueLegendSwatchSize: null } : {}),
})

export const swatchOutlineWidthPatch = (
	cfg: Pick<LegendConfig, "swatchOutlineWidths" | "swatchOutlineWidth"> & Partial<LegendConfig>,
	ch: SwatchShapeChannel,
	width: number | null,
	theme: Pick<Theme, "legendSwatchOutlineWidth">,
	/** The section's auto width when it isn't the theme's
	 *  (`lib/legendSwatch`); `null` / omitted = the theme's. */
	auto?: number | null,
	legacy: boolean = legacySwatchFieldSet(cfg, ch, "outlineWidth")
): Pick<LegendConfig, "swatchOutlineWidths"> => ({
	swatchOutlineWidths: sparseEntry(cfg.swatchOutlineWidths, ch, width, auto ?? theme.legendSwatchOutlineWidth, legacy),
})

/** A legend's "Swatch color": `null` = its default (`lib/legendSwatch`). */
export const swatchColorPatch = (
	cfg: Pick<LegendConfig, "swatchColors"> & Partial<LegendConfig>,
	ch: SwatchShapeChannel,
	color: string | null,
	/** The section's default; omitted = keep any color as sent. */
	auto?: string,
	legacy: boolean = legacySwatchFieldSet(cfg, ch, "color")
): Pick<LegendConfig, "swatchColors"> => ({
	swatchColors: sparseEntry(cfg.swatchColors, ch, color, auto, legacy),
})

/** A legend's swatch "Outline color": `null` = its default. */
export const swatchOutlineColorPatch = (
	cfg: Pick<LegendConfig, "swatchOutlineColors"> & Partial<LegendConfig>,
	ch: SwatchShapeChannel,
	color: string | null,
	auto?: string,
	legacy: boolean = legacySwatchFieldSet(cfg, ch, "outlineColor")
): Pick<LegendConfig, "swatchOutlineColors"> => ({
	swatchOutlineColors: sparseEntry(cfg.swatchOutlineColors, ch, color, auto, legacy),
})

/** Where a preset legend sits, as the X / Y the floating layout would need
 * to put its top-left corner there: fractions of the plot, (0, 0) its
 * bottom-left and (1, 1) its top-right. All four numbers are in one pixel
 * space (the page's). `null` while there is no plot to measure against. */
export const legendPlacedCoords = (
	box: { left: number; top: number },
	plot: { left: number; top: number; width: number; height: number },
): { x: number; y: number } | null => {
	if (!(plot.width > 0) || !(plot.height > 0)) return null
	const round = (n: number) => Math.round(n * 1000) / 1000
	return {
		x: round((box.left - plot.left) / plot.width),
		y: round((plot.top + plot.height - box.top) / plot.height),
	}
}

/** Picking a Position: the legend goes to that preset, and any typed X / Y
 * is dropped — the pick is the new starting point. */
export const legendStartPatch = (preset: LegendPreset): Partial<LegendConfig> => ({
	position: preset,
	insideFrom: undefined,
	insideSeed: undefined,
	insideX: DEFAULT_LEGEND_CONFIG.insideX,
	insideY: DEFAULT_LEGEND_CONFIG.insideY,
})

type LegendPlacement = Pick<
	LegendConfig,
	"position" | "insideX" | "insideY" | "insideFrom" | "insideSeed"
>

/** Typing an X or a Y. On a preset legend the first one floats it
 * (`position: "inside"`), starting from `placed` — where the preset has
 * it now, as measured by the render — so the other coordinate keeps the
 * legend where it was. With nothing measured (`placed` null: a settings
 * patch, a hidden legend) the other coordinate is the floating default.
 * Landing back on the starting spot returns the legend to the preset. */
export const legendCoordinatePatch = (
	cfg: LegendPlacement,
	axis: "x" | "y",
	value: number,
	placed: { x: number; y: number } | null,
): Partial<LegendConfig> => {
	const typed: Partial<LegendConfig> = axis === "x" ? { insideX: value } : { insideY: value }
	if (cfg.position === "inside") {
		// Stepped back onto the starting spot: that IS the preset.
		const seed = cfg.insideSeed
		const x = axis === "x" ? value : cfg.insideX
		const y = axis === "y" ? value : cfg.insideY
		if (seed && cfg.insideFrom && x === seed.x && y === seed.y) return legendStartPatch(cfg.insideFrom)
		return typed
	}
	// The number it already shows: nothing to move.
	if (placed && value === (axis === "x" ? placed.x : placed.y)) return {}
	return {
		position: "inside",
		insideFrom: cfg.position,
		insideSeed: placed ?? undefined,
		insideX: placed ? placed.x : DEFAULT_LEGEND_CONFIG.insideX,
		insideY: placed ? placed.y : DEFAULT_LEGEND_CONFIG.insideY,
		...typed,
	}
}

/** Has this coordinate been moved off where the legend started? Drives the
 * row's reset link. Never on a preset legend. */
export const legendCoordinateChanged = (cfg: LegendPlacement, axis: "x" | "y"): boolean => {
	if (cfg.position !== "inside") return false
	if (cfg.insideSeed)
		return axis === "x" ? cfg.insideX !== cfg.insideSeed.x : cfg.insideY !== cfg.insideSeed.y
	return axis === "x" ? cfg.insideX != null : cfg.insideY !== DEFAULT_LEGEND_CONFIG.insideY
}

/** Resetting (or clearing) an X or a Y: back to where the legend started.
 * Once neither coordinate differs from the start, the legend returns to
 * the preset itself. An old "Custom coordinates" legend has no start on
 * record and resets to the floating defaults, as it always did. */
export const legendCoordinateResetPatch = (
	cfg: LegendPlacement,
	axis: "x" | "y",
): Partial<LegendConfig> => {
	if (cfg.position !== "inside") return {}
	const seed = cfg.insideSeed
	if (!seed)
		return axis === "x"
			? { insideX: DEFAULT_LEGEND_CONFIG.insideX }
			: { insideY: DEFAULT_LEGEND_CONFIG.insideY }
	const other = axis === "x" ? cfg.insideY === seed.y : cfg.insideX === seed.x
	if (other && cfg.insideFrom) return legendStartPatch(cfg.insideFrom)
	return axis === "x" ? { insideX: seed.x } : { insideY: seed.y }
}

/** A "Legends shown" arrow: move the legend at `index` of `shown` (the rows
 * as listed now, first to last, each the legend keys its row holds — a
 * combined legend's parts move together) one place up (`-1`) or down (`1`).
 * Every listed key is stored in its row's new place, so every listed legend
 * keeps the place it shows and the parts of a combined legend stay side by
 * side when legends stop combining; landing back on the automatic order
 * (`natural`, the keys first to last) stores nothing. */
export const legendOrderPatch = (
	shown: readonly (readonly LegendChannel[])[],
	natural: readonly LegendChannel[],
	index: number,
	dir: -1 | 1,
): Pick<LegendConfig, "order"> => {
	const to = index + dir
	if (index < 0 || index >= shown.length || to < 0 || to >= shown.length) return {}
	const rows = shown.slice()
	const moved = rows[index]
	const other = rows[to]
	if (moved === undefined || other === undefined) return {}
	rows[index] = other
	rows[to] = moved
	const next = rows.flatMap((keys) => keys.slice())
	const automatic = next.length === natural.length && next.every((k, i) => k === natural[i])
	return { order: automatic ? undefined : next }
}

/** A change to ONE legend's own position, arrangement, box or text while
 * legends are formatted separately: merged into that legend's entry
 * (`LegendConfig.perLegend`), only the fields a legend can own. A cleared
 * margins record is kept as an empty one — the legend's margins are then
 * automatic, not the shared ones. A text font is the legend's own fields
 * (`legendOwnConfig` lays them over the shared font): sent with none, it
 * drops, and the legend follows the shared font. */
export const legendOwnPatch = (
	cfg: Pick<LegendConfig, "perLegend">,
	key: LegendChannel,
	patch: Partial<LegendConfig>,
): Pick<LegendConfig, "perLegend"> => {
	const own: LegendOwnConfig = { ...cfg.perLegend?.[key] }
	const sent = patch as Record<string, unknown>
	for (const f of LEGEND_OWN_FIELDS) {
		if (!(f in patch)) continue
		if (f === "padding") own.padding = patch.padding ?? {}
		else if (f === "textFont") {
			// Only set fields: one written as `undefined` would hide the
			// shared font's value under it.
			const font = Object.fromEntries(
				Object.entries(patch.textFont ?? {}).filter(([, v]) => v !== undefined),
			) as Partial<FontConfig>
			if (Object.keys(font).length > 0) own.textFont = font
			else delete own.textFont
		}
		else if (sent[f] === undefined) delete own[f]
		else (own as Record<string, unknown>)[f] = sent[f]
	}
	return { perLegend: { ...cfg.perLegend, [key]: own } }
}

/** One swatch element's setting (`LegendConfig.swatchGroups`, keyed by the
 *  legend's own key — `lib/legend/swatchSettings`): `null` = its default.
 *  Picking the default drops the entry — or stores `null` where an older
 *  value (`legacy`) would show through. Empty records are dropped. */
export const swatchGroupPatch = <P extends keyof SwatchElementSettings>(
	cfg: Pick<LegendConfig, "swatchGroups">,
	key: string,
	group: SwatchGroupKey,
	prop: P,
	value: SwatchElementSettings[P] | null,
	opts: { auto?: SwatchElementSettings[P] | null; legacy?: boolean } = {}
): Pick<LegendConfig, "swatchGroups"> => {
	const groups = { ...cfg.swatchGroups }
	const record = { ...groups[key] }
	const element: SwatchElementSettings = { ...record[group] }
	const isDefault = value === null || value === undefined || (opts.auto !== undefined && value === opts.auto)
	if (isDefault) {
		if (opts.legacy) element[prop] = null as SwatchElementSettings[P]
		else delete element[prop]
	} else element[prop] = value as SwatchElementSettings[P]
	if (Object.keys(element).length > 0) record[group] = element
	else delete record[group]
	if (Object.keys(record).length > 0) groups[key] = record
	else delete groups[key]
	return { swatchGroups: groups }
}
