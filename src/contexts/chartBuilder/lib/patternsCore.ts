import { DEFAULT_PATTERN_SCALE, PATTERN_SCALE_MAX } from "./channelConfig"
import { CUSTOM_PATTERN_TILE_PX, isCustomPatternIdx } from "./customPatternSlots"

/** The pure half of `lib/patterns` (no React): the tiles' geometry (what a
 *  tile's side is at a Scale pick) and the ink lookup, for code outside the
 *  renderer — the segment pattern's context, a line's dash, the legend's
 *  model, a program. The palette (`PATTERN_PALETTE`) draws each tile from
 *  the entry of the same index. */

/** Spacing exponent for the dot and stripe patterns (see
 * `PatternTileSpec.spacingExponent`): at ×2 the marks are 2× and the
 * spacing ≈1.8×; at ×4, 4× and ≈3.25×. */
export const MARK_WEIGHTED_SPACING_EXPONENT = 0.85

export type PatternTileSpec = {
	id: string
	/** Tile side at ×1. */
	size: number
	/** How the tile — the SPACING between marks — grows with the Scale
	 * pick: `size × scale^spacingExponent`, while the marks themselves
	 * always grow by the full `scale`. 1 = pure zoom (crosshatch, checker:
	 * the whole texture magnifies uniformly). Below 1 the marks outgrow
	 * their spacing a little, so zoomed-in dots and stripes don't drift
	 * apart as fast as they swell. */
	spacingExponent: number
}

/** The built-in patterns' tiles, by palette index: dots, the diagonal
 *  stripe, the wave, the zig-zag, the crosshatch, the checker. */
export const PATTERN_TILES = [
	{ id: "vc-pat-dots", size: 10, spacingExponent: MARK_WEIGHTED_SPACING_EXPONENT },
	{ id: "vc-pat-diag", size: 10, spacingExponent: MARK_WEIGHTED_SPACING_EXPONENT },
	{ id: "vc-pat-wave", size: 10, spacingExponent: 1 },
	{ id: "vc-pat-zigzag", size: 10, spacingExponent: 1 },
	{ id: "vc-pat-cross", size: 10, spacingExponent: 1 },
	{ id: "vc-pat-checker", size: 10, spacingExponent: 1 },
] as const satisfies readonly PatternTileSpec[]

/** Smallest tile zoom the renderer will draw. The Pattern menu's Scale box
 * accepts 0 (see `PATTERN_SCALE_MIN`), but a zero-size `<pattern>` paints
 * nothing per the SVG spec — the mark would vanish — so 0 renders as the
 * finest step instead. */
export const PATTERN_SCALE_RENDER_MIN = 0.1

/** The tile zoom a stored scale actually renders at: absent / non-numeric →
 * ×1, otherwise clamped to [PATTERN_SCALE_RENDER_MIN, PATTERN_SCALE_MAX]. */
export const effectivePatternScale = (raw: number | null | undefined): number => {
	if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_PATTERN_SCALE
	return Math.min(PATTERN_SCALE_MAX, Math.max(PATTERN_SCALE_RENDER_MIN, raw))
}

/** A pattern's tile side (px) at a Scale pick. */
export const patternTileSide = (paletteIdx: number, scale?: number | null): number => {
	const s = effectivePatternScale(scale)
	// Custom (uploaded) patterns are a fixed grid that zooms uniformly.
	if (isCustomPatternIdx(paletteIdx)) {
		return Number((CUSTOM_PATTERN_TILE_PX * s).toFixed(3))
	}
	const def: PatternTileSpec = PATTERN_TILES[paletteIdx % PATTERN_TILES.length] ?? PATTERN_TILES[0]
	// Rounded so float noise (10 × 0.3) doesn't leak into the attribute.
	return Number((def.size * s ** def.spacingExponent).toFixed(3))
}

/** The ink a pattern draws in where nothing else says (near-black). */
export const DEFAULT_PATTERN_INK = "#0f172a"

/** Flattened hex → paired-ink lookup across ALL of a theme's palettes
 * (categorical + ordinal), for colors the ACTIVE palette lookup misses.
 * A mark whose hue is overridden with a swatch borrowed from another theme
 * palette (the palette popover's "other palettes" section) isn't in the
 * palette the hue scale used — without this table its pattern ink would
 * silently fall back to the default near-black even though the borrowed
 * swatch has a paired ink in Settings. Keys are lowercased; when the same
 * hex appears in several palettes the first palette (theme list order,
 * categorical before ordinal) wins. */
export type ThemeInkFallback = Readonly<Record<string, string>>

export const inkForHueColor = (
	hueColor: string,
	palette: readonly string[] | undefined,
	patternInks: ReadonlyArray<string | null> | undefined,
	/** Cross-palette fallback (see `buildThemeInkFallback`), consulted when
	 * the active palette has no paired ink for `hueColor` — a per-value hue
	 * override borrowed from another theme palette still finds its ink. */
	themeInkFallback?: ThemeInkFallback
): string | null => {
	const target = hueColor.toLowerCase()
	if (palette && patternInks && patternInks.length > 0) {
		const idx = palette.findIndex((c) => c.toLowerCase() === target)
		const paired = idx === -1 ? null : (patternInks[idx] ?? null)
		if (paired) return paired
	}
	return themeInkFallback?.[target] ?? null
}
