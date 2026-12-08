import type { ChannelConfigs } from "./channelConfig"
import type { Theme } from "./types"

/** A background drawn as one color at one opacity (0 = transparent): the
 * chart's (Aesthetics → Chart background) and the legend box's (Legend →
 * Box → Background). Each is "Theme default" — nothing stored, the theme's
 * color and opacity followed LIVE — or "Custom", one of these stored on the
 * visual. Pure; the panels, the renderers and a settings patch all read
 * through the functions here. */
export type BackgroundFill = { color: string; opacity: number }

/** Nothing painted. */
export const NO_BACKGROUND: BackgroundFill = { color: "#ffffff", opacity: 0 }

const opacity01 = (v: number | undefined): number =>
	v != null && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1

/** A theme's background color and opacity as one fill. A `null` color (an
 * older theme's "Transparent") reads as white at opacity 0. */
export const themeBackgroundFill = (
	color: string | null,
	opacity: number | undefined,
): BackgroundFill => (color === null ? NO_BACKGROUND : { color, opacity: opacity01(opacity) })

/** The fill drawn: the visual's Custom pick, else the theme's (absent or
 * `null` — "Theme default"). A partial pick (a program's patch with no
 * theme to complete it) takes the theme's color and draws opaque. */
export const resolveBackgroundFill = (
	custom: Partial<BackgroundFill> | null | undefined,
	theme: BackgroundFill,
): BackgroundFill =>
	custom
		? {
				color: typeof custom.color === "string" ? custom.color : theme.color,
				opacity: opacity01(custom.opacity),
			}
		: theme

const hexRgb = (color: string): [number, number, number] | null => {
	const m = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(color.trim())
	if (!m) return null
	const hex = m[1].length === 3 ? m[1].replace(/./g, (d) => d + d) : m[1]
	return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
}

/** A fill as one CSS paint: `transparent` at opacity 0, the color itself
 * when opaque, else an `rgba()` (a hex color; anything else draws
 * opaque). One paint string, so exports and the accessibility check read
 * the opacity off the computed style. */
export const backgroundPaint = (bg: BackgroundFill): string => {
	if (bg.opacity <= 0) return "transparent"
	if (bg.opacity >= 1) return bg.color
	const rgb = hexRgb(bg.color)
	return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${bg.opacity})` : bg.color
}

/** The fill as an opaque hex over white: what text drawn on it is matched
 * against. A transparent canvas reads as white, as the page under it
 * usually is. */
export const backgroundOverWhite = (bg: BackgroundFill): string => {
	if (bg.opacity <= 0) return "#ffffff"
	const rgb = hexRgb(bg.color)
	if (!rgb) return bg.color
	if (bg.opacity >= 1) return bg.color
	const mix = (c: number) =>
		Math.round(255 + (c - 255) * bg.opacity)
			.toString(16)
			.padStart(2, "0")
	return `#${mix(rgb[0])}${mix(rgb[1])}${mix(rgb[2])}`
}

/** Where "Custom" starts when picked: the theme's look, so nothing jumps —
 * except a fully transparent theme starts opaque, so the pick shows. */
export const customBackgroundSeed = (theme: BackgroundFill): BackgroundFill => ({
	color: theme.color,
	opacity: theme.opacity > 0 ? theme.opacity : 1,
})

/** A Custom fill as it is stored: the sent color and/or opacity over the
 * visual's current Custom, else over where Custom starts
 * (`customBackgroundSeed`). The panels and a settings patch
 * (`settingEffects`) both write through this. */
export const withCustomBackground = (
	current: Partial<BackgroundFill> | null | undefined,
	sent: Partial<BackgroundFill>,
	theme: BackgroundFill,
): BackgroundFill => {
	const seed = customBackgroundSeed(theme)
	return {
		color: sent.color ?? current?.color ?? seed.color,
		opacity: sent.opacity ?? current?.opacity ?? seed.opacity,
	}
}

/** The theme fields the chart background falls back to. */
export type ChartBackgroundThemeDefaults = Pick<
	Theme,
	"chartBackgroundColor" | "chartBackgroundOpacity"
>

/** The theme's chart background (Settings → Themes → Global aesthetics). */
export const themeChartBackground = (theme: ChartBackgroundThemeDefaults): BackgroundFill =>
	themeBackgroundFill(theme.chartBackgroundColor, theme.chartBackgroundOpacity)

/** The background a chart's canvas paints: its Custom, else its theme's. */
export const resolveChartBackground = (
	configs: Pick<ChannelConfigs, "background"> | null | undefined,
	theme: ChartBackgroundThemeDefaults,
): BackgroundFill => resolveBackgroundFill(configs?.background, themeChartBackground(theme))
