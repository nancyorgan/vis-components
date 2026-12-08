/** An area chart's Line rows (Color → Line) and a KEPT Line item.
 *
 * The rows edit the Line's own storage: a line palette, per-level picks
 * (`connection.lineColors`) and one line color (`connection.strokeColor`).
 * A line chart stores its Line as a color item instead (`colorSlots.line`,
 * "Lines follow Color"), and that item survives a switch to an area chart,
 * where it still owns the edges (`resolveConnectionStroke`) — so the rows
 * showed colors the chart did not draw, and editing them changed nothing.
 *
 * The rows show what is drawn (`keptAreaLineColors`), and the first edit
 * ADOPTS the item (`adoptKeptAreaLine`): the colors it draws become per-
 * level picks, the item goes, and the edit applies on top — so nothing
 * changes until the edit, and every row stays editable (a reset goes back
 * to the line palette). Picking a palette or one line color drops the item
 * (`dropKeptAreaLine`): the pick says what the lines are. Pure. */

import {
	DEFAULT_CONNECTION_CONFIG,
	type ChannelConfigs,
} from "./channelConfig"
import { linkColorConfigs } from "./linkedHueColors"
import { applyHueScale, makeHueScale } from "./scales"
import { resolveRuleColor } from "./textColorRules"
import type { Encodings, FieldType } from "./types"
import { uniqueFieldValues } from "./uniqueFieldValues"

/** The color each level of the Color variable's line draws in while a Line
 *  item is kept, as the layers resolve it: the item's rules, its scale (on
 *  the Color variable, with Color's palette positions linked in, as the
 *  render configs do), else its one color. Null when no item is kept or
 *  nothing is on Color. `rows` are the data set's rows: the scale's domain
 *  is every value, as the chart's is. */
export const keptAreaLineColors = (args: {
	configs: ChannelConfigs
	encodings: Pick<Encodings, "hue" | "outlineHue" | "connection">
	hueType: FieldType
	rows: readonly Record<string, unknown>[]
}): Record<string, string> | null => {
	const { configs, encodings, hueType, rows } = args
	const hueField = encodings.hue?.field ?? null
	if (!configs.colorSlots?.line || !hueField) return null
	const slot = linkColorConfigs(configs, encodings, hueType).colorSlots?.line ?? configs.colorSlots.line
	const values = rows.map((r) => r[hueField])
	// Only a variable the layers are grouped by reaches the line's item: the
	// Color variable. Any other leaves it its rules and its one color.
	const onColor = slot.field === hueField
	const scale = onColor ? makeHueScale(values, hueType, slot.hue, slot.palette ?? undefined) : null
	const out: Record<string, string> = {}
	for (const level of uniqueFieldValues(rows, hueField, { type: hueType })) {
		const row = { [hueField]: level }
		out[level] =
			resolveRuleColor(slot.colorRules, onColor ? level : undefined, [row]) ??
			(scale ? applyHueScale(scale, level, hueType) : null) ??
			slot.singleColor
	}
	return out
}

/** The configs with the kept Line item gone: a palette or one line color
 *  was picked for the rows, and says what the lines are. Unchanged when no
 *  item is kept. */
export const dropKeptAreaLine = (configs: ChannelConfigs): ChannelConfigs => {
	if (!configs.colorSlots?.line) return configs
	const { line: _kept, ...colorSlots } = configs.colorSlots
	return { ...configs, colorSlots }
}

/** The configs with the kept Line item turned into the rows' own picks:
 *  each level's drawn color (`keptAreaLineColors`) as its line color, the
 *  item gone — the chart looks the same, and the rows now edit it. */
export const adoptKeptAreaLine = (
	configs: ChannelConfigs,
	drawn: Record<string, string> | null
): ChannelConfigs => {
	if (!configs.colorSlots?.line || !drawn) return configs
	const dropped = dropKeptAreaLine(configs)
	return {
		...dropped,
		connection: {
			...(dropped.connection ?? DEFAULT_CONNECTION_CONFIG),
			lineColors: { ...drawn },
		},
	}
}
