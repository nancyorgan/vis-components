/** A legend key's name in the sidebar: a shelf channel's ("Color"), a part's
 *  "Vary by" as its menu titles the part and what varies ("Line color",
 *  "Violin / box fill pattern", "Outline thickness"). Generic — the parts
 *  as the menus title them on no chart in particular; the Legend panel
 *  names each for the chart at hand (`lib/legendView`). */

import { LEGEND_FRIENDLY_NAME, type EncodingLegendChannel } from "../labelsConfig"
import { PART_TARGETS } from "../partTargets"
import { isLegacyLegendKey, isLegendEntryKey, LEGACY_LEGEND_KEYS } from "./entryKeys"

const PROPERTY_WORD: Record<string, string> = {
	color: "color",
	opacity: "opacity",
	saturation: "saturation",
	brightness: "brightness",
	thickness: "thickness",
	pattern: "pattern",
	dash: "dash",
}

const STROKE_NAME: Record<string, string> = {
	outline: "Outline",
	segment: "Segment",
	line: "Line",
	intervalLine: "Interval line",
}

/** A key's name: a shelf channel's, a part's "Vary by", an old key's (named
 *  for its first entry's part). Unknown keys come back as they are. */
export const legendKeyName = (key: string): string => {
	if (key in LEGEND_FRIENDLY_NAME) return LEGEND_FRIENDLY_NAME[key as EncodingLegendChannel]
	if (key === "label:color") return "Data label color"
	if (isLegendEntryKey(key)) {
		const [kind = "", target = ""] = key.split(":")
		if (kind === "thickness") return `${STROKE_NAME[target] ?? target} thickness`
		const label = PART_TARGETS.find((t) => t.key === target)?.label ?? target
		return `${label} ${PROPERTY_WORD[kind] ?? kind}`
	}
	if (isLegacyLegendKey(key)) {
		const first = LEGACY_LEGEND_KEYS[key][0]
		return first ? legendKeyName(first).replace(/ (color|opacity|saturation|brightness)$/, "") : key
	}
	return key
}
