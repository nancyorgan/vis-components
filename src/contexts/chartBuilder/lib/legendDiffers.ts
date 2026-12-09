/** Which parts of a chart's mark look different from level to level of a
 *  legend's variable. A swatch copies only those (`lib/legendSwatch`, the
 *  layer pass in `lib/legendSections`): a part drawn the same for every
 *  level — a dumbbell's connector, a lollipop's stem, points in one fixed
 *  color — says nothing about the levels, so it stays out of the legend. The
 *  form a legend needs for its own encoding (Color's patch or glyph, the
 *  Shape glyph, a thickness legend's line) always stays. Pure. */

import type { ChannelConfigs } from "./channelConfig"
import type { Encodings } from "./types"

export type DiffersContext = {
	/** RENDER configs. */
	configs: ChannelConfigs
	encodings: Pick<
		Encodings,
		"hue" | "outlineHue" | "shape" | "area" | "opacity" | "saturation" | "brightness" | "pattern" | "connection"
	>
}

const hasKeys = (map: Record<string, unknown> | undefined | null): boolean =>
	!!map && Object.keys(map).length > 0

/** The chart's connecting Line — a line chart's, a radar's outline, an area
 *  chart's edge — varies by `field`: its color, thickness, dash, opacity or
 *  shading. `followsColor`: left untouched it takes each series' Color (an
 *  area chart's layers, a radar's polygons); a line chart's untouched Line
 *  is one color. */
export const lineDiffersBy = (field: string, ctx: DiffersContext & { followsColor: boolean }): boolean => {
	const { configs, encodings } = ctx
	const connection = configs.connection
	const slot = configs.colorSlots?.line
	const hue = encodings.hue?.field ?? null
	if (slot) {
		if (slot.field === field) return true
	} else if (ctx.followsColor && !connection?.strokeColor) {
		// Untouched, it takes each series' Color — unless one Line color is
		// set. A radar's Line follows its polygons' fill, which follows Color.
		const polygon = configs.colorSlots?.polygonFill
		if (polygon ? polygon.field === field : hue === field) return true
	}
	// Per-series picks and palettes: keyed by Color's value on a chart whose
	// Line follows Color, by the series elsewhere.
	const keyedBy = ctx.followsColor ? hue : (encodings.connection?.field ?? null)
	if (keyedBy === field && ((connection?.linePalette?.length ?? 0) > 0 || hasKeys(connection?.lineColors)))
		return true
	if (connection?.thicknessField === field && hasKeys(connection.thicknessByValue)) return true
	// Pattern dashes the lines.
	if (encodings.pattern?.field === field) return true
	return (
		configs.opacitySlots?.line?.field === field ||
		configs.saturationSlots?.line?.field === field ||
		configs.brightnessSlots?.line?.field === field
	)
}

/** The points vary by `field`: their fill, ring, glyph, size, opacity or
 *  shading. A chart of point marks (a line chart's, a radar's): the points
 *  ARE the marks, styled by the channels. An area chart's points have parts
 *  of their own: the Point fill (left untouched, its Line's color — varying
 *  where the Line does, `lineDiffers`), the Point outline (Outline color),
 *  Shape and Size. */
export const pointsDifferBy = (
	field: string,
	ctx: DiffersContext & { marks: "marks" | "area"; lineDiffers: boolean }
): boolean => {
	const { configs, encodings } = ctx
	if (encodings.shape?.field === field || encodings.area?.field === field || encodings.outlineHue?.field === field)
		return true
	if (configs.shape?.outlineWidthField === field && hasKeys(configs.shape.outlineWidthByValue)) return true
	if (ctx.marks === "marks")
		return [encodings.hue, encodings.opacity, encodings.saturation, encodings.brightness, encodings.pattern].some(
			(e) => e?.field === field
		)
	const fill = configs.colorSlots?.areaPointFill
	if (fill ? fill.field === field : ctx.lineDiffers) return true
	return (["areaPointFill", "areaPointOutline"] as const).some(
		(k) =>
			configs.opacitySlots?.[k]?.field === field ||
			configs.saturationSlots?.[k]?.field === field ||
			configs.brightnessSlots?.[k]?.field === field
	)
}

/** A lollipop's stems take each level's Color on `field`: their own color
 *  follows Color's variable there. */
export const stemsFollowColorOn = (field: string, ctx: DiffersContext): boolean => {
	const slot = ctx.configs.colorSlots?.stem
	return !!slot && slot.field === field && ctx.encodings.hue?.field === field
}
