/** "Interval ends": the derived variable a dumbbell's ends vary by.
 *
 * While a chart's intervals draw as Segment, each segment has two ends — the
 * point at its pair's From value and the one at its To value. Everything that
 * can vary a point by a variable then offers one more entry, "Interval ends",
 * whose LEVELS are the variables at the ends: one pair `wait_2019 →
 * wait_2024` gives the levels "wait_2019" and "wait_2024", in From-then-To
 * order; two or three pairs give every distinct variable in pair order:
 *  - the encoding rows a point reads (`INTERVAL_ENDS_CHANNELS`): Color, the
 *    Point outline's color, Opacity, Size, Shape, Saturation, Brightness;
 *  - the point outline's own "Vary by"s (`INTERVAL_ENDS_PARTS`): its
 *    opacity, saturation, brightness and thickness.
 * It behaves as a categorical variable — a palette and a color per level, a
 * glyph, opacity or level per level, a size per level (by rank, as an
 * ordinal) — but styles ONLY the segments' end glyphs: the segment's line
 * stays the Interval line, and the chart's other marks draw as if the row
 * were unmapped.
 *
 * Stored as a structured marker, `measureSource: "intervalEnds"` — on the
 * channel's encoding, or on the part's slot (`outlineWidthMeasureSource` on
 * the shape config) — with the field null, never as a field name; per-level
 * picks are keyed by the level (the variable's name), exactly as a
 * categorical variable's levels are. While no Segment draws, the selection is
 * kept — the control still shows it so it can be cleared — and the ends draw
 * as if it were unmapped.
 *
 * Pure: no store, no React (programs import it through `chartSpec`). */

import {
	DEFAULT_OPACITY_CATEGORICAL,
	DEFAULT_SATURATION_CONFIG,
	DEFAULT_SHAPE_CONFIG,
	type ChannelConfigs,
} from "./channelConfig"
import type { IntervalPlan } from "./intervals"
import { OPACITY_SLOT_DEFS } from "./opacitySlots"
import { seedHueChannel, seedOutlineHueChannel } from "./seedColorSlot"
import { shapeConfigFromTheme } from "./themeConfig"
import { thicknessByLevel } from "./thicknessVaryBy"
import type { Encoding, EncodingChannel, Encodings, FieldType, Theme } from "./types"

export type IntervalEndsSource = "intervalEnds"

/** The stored marker: `encodings[channel].measureSource`. */
export const INTERVAL_ENDS_SOURCE: IntervalEndsSource = "intervalEnds"

/** Reserved `<select>` option value — prefixed so it can't collide with a
 * column name; onChange handlers compare against it BEFORE treating the
 * value as a field name (as `HEXBIN_MEASURE_OPTION_VALUE`). */
export const INTERVAL_ENDS_OPTION_VALUE = "__interval_ends__"

/** The entry's name in the dropdowns, and its legend's default title. */
export const INTERVAL_ENDS_LABEL = "Interval ends"

/** The in-memory key an end's stand-in row carries its level under
 * (`intervalEndRow`), which the end scales read and the legend's hover
 * publishes. The leading NUL keeps it apart from every column name, so a
 * row without it (a point, a line) reads a legend hover on it as "not
 * mine". Never stored. */
export const INTERVAL_ENDS_KEY = "\u0000intervalEnds"

/** The encoding channels that offer the entry: every one a Segment end's
 * point reads — Color (its fill), the Point outline's color, Opacity, Size,
 * Shape, Saturation and Brightness (the fill's). Pattern, Angle and Length
 * don't: the ends draw no pattern tile, no rotation and no segment. */
export const INTERVAL_ENDS_CHANNELS = [
	"hue",
	"outlineHue",
	"opacity",
	"area",
	"shape",
	"saturation",
	"brightness",
] as const
export type IntervalEndsChannel = (typeof INTERVAL_ENDS_CHANNELS)[number]

/** The point outline's own "Vary by"s that offer the entry — parts, not
 * encoding rows: its opacity (`opacitySlots.border`), saturation and
 * brightness (`saturationSlots.outline` / `brightnessSlots.outline`) and
 * thickness (`shape.outlineWidth…`). */
export const INTERVAL_ENDS_PARTS = [
	"outlineOpacity",
	"outlineSaturation",
	"outlineBrightness",
	"outlineWidth",
] as const
export type IntervalEndsPart = (typeof INTERVAL_ENDS_PARTS)[number]

export const isIntervalEndsChannel = (channel: EncodingChannel): channel is IntervalEndsChannel =>
	(INTERVAL_ENDS_CHANNELS as readonly string[]).includes(channel)

const isIntervalEndsPart = (what: string): what is IntervalEndsPart =>
	(INTERVAL_ENDS_PARTS as readonly string[]).includes(what)

/** Whether the encoding holds the Interval ends marker. */
export const intervalEndsSourceOf = (encoding: Encoding | undefined): boolean =>
	encoding?.measureSource === INTERVAL_ENDS_SOURCE

/** Reverse lookup: the source for the reserved option value, or null when
 * the value is a field name / empty. */
export const intervalEndsSourceForOptionValue = (value: string): IntervalEndsSource | null =>
	value === INTERVAL_ENDS_OPTION_VALUE ? INTERVAL_ENDS_SOURCE : null

/** The levels — the variables at the segments' ends, each once, From then
 * To, pair by pair in stored order. None unless the intervals draw as
 * Segment: only a segment has ends to style. */
export const intervalEndLevels = (
	plan: Pick<IntervalPlan, "drawAs" | "specs"> | null | undefined
): string[] => {
	if (!plan || plan.drawAs !== "segment") return []
	const out: string[] = []
	for (const spec of plan.specs) {
		if (spec.kind !== "pair") continue
		for (const name of [spec.from, spec.to]) if (!out.includes(name)) out.push(name)
	}
	return out
}

/** The dropdown entry a channel offers, while the intervals draw as
 * Segment. One list for the encoding shelf and the panels' "Vary by"s. */
export const intervalEndsOptions = (
	channel: EncodingChannel | IntervalEndsPart,
	plan: Pick<IntervalPlan, "drawAs" | "specs"> | null | undefined
): Array<{ value: string; label: string }> =>
	(isIntervalEndsPart(channel) || isIntervalEndsChannel(channel as EncodingChannel)) &&
	intervalEndLevels(plan).length > 0
		? [{ value: INTERVAL_ENDS_OPTION_VALUE, label: INTERVAL_ENDS_LABEL }]
		: []

/** The channels whose end glyphs vary by Interval ends now: picked, and a
 * Segment draws. */
export const intervalEndsChannels = (
	encodings: Partial<Pick<Encodings, IntervalEndsChannel>>,
	plan: Pick<IntervalPlan, "drawAs" | "specs"> | null | undefined
): IntervalEndsChannel[] =>
	intervalEndLevels(plan).length === 0
		? []
		: INTERVAL_ENDS_CHANNELS.filter((ch) => intervalEndsSourceOf(encodings[ch]))

/** Picked, but no Segment draws: the selection is kept and changes nothing. */
export const intervalEndsLapsed = (
	encodings: Partial<Pick<Encodings, IntervalEndsChannel>>,
	channel: IntervalEndsChannel,
	plan: Pick<IntervalPlan, "drawAs" | "specs"> | null | undefined
): boolean => intervalEndsSourceOf(encodings[channel]) && intervalEndLevels(plan).length === 0

/** A saturation / brightness range when no theme is at hand to seed one. */
const DEFAULT_MODULATION_RANGE = { min: DEFAULT_SATURATION_CONFIG.min, max: DEFAULT_SATURATION_CONFIG.max }

const LAPSED_VERB: Record<IntervalEndsChannel | IntervalEndsPart, string> = {
	hue: "colors",
	outlineHue: "colors the outline of",
	opacity: "sets the opacity of",
	area: "sizes",
	shape: "shapes",
	saturation: "sets the saturation of",
	brightness: "sets the brightness of",
	outlineOpacity: "sets the outline opacity of",
	outlineSaturation: "sets the outline saturation of",
	outlineBrightness: "sets the outline brightness of",
	outlineWidth: "sets the outline thickness of",
}

/** What a control says while its Interval ends pick changes nothing. */
export const intervalEndsLapsedHelp = (what: IntervalEndsChannel | IntervalEndsPart): string =>
	`Interval ends ${LAPSED_VERB[what]} the two ends of each segment. It changes nothing until the intervals draw as Segment (Interval → Draw as).`

/** How a channel reads the levels: as a categorical variable (distinct
 * hues, glyphs cycling, levels spread evenly); Size as an ordinal one, the
 * first level smallest, since sizes need an order and the ends have one. */
export const intervalEndsType = (channel: IntervalEndsChannel): FieldType =>
	channel === "area" ? "ordinal" : "categorical"

// ---------------------------------------------------------------------------
// The point outline's own "Vary by"s
// ---------------------------------------------------------------------------

/** Whether a point part's own "Vary by" holds the Interval ends marker. */
export const intervalEndsPartSourceOf = (configs: ChannelConfigs, part: IntervalEndsPart): boolean => {
	switch (part) {
		case "outlineOpacity":
			return configs.opacitySlots?.border?.measureSource === INTERVAL_ENDS_SOURCE
		case "outlineSaturation":
			return configs.saturationSlots?.outline?.measureSource === INTERVAL_ENDS_SOURCE
		case "outlineBrightness":
			return configs.brightnessSlots?.outline?.measureSource === INTERVAL_ENDS_SOURCE
		case "outlineWidth":
			return configs.shape?.outlineWidthMeasureSource === INTERVAL_ENDS_SOURCE
	}
}

/** The parts whose end glyphs vary by Interval ends now: picked, and a
 * Segment draws. */
export const intervalEndsParts = (
	configs: ChannelConfigs,
	plan: Pick<IntervalPlan, "drawAs" | "specs"> | null | undefined
): IntervalEndsPart[] =>
	intervalEndLevels(plan).length === 0
		? []
		: INTERVAL_ENDS_PARTS.filter((part) => intervalEndsPartSourceOf(configs, part))

/** Picked on a part, but no Segment draws: kept, changing nothing. */
export const intervalEndsPartLapsed = (
	configs: ChannelConfigs,
	part: IntervalEndsPart,
	plan: Pick<IntervalPlan, "drawAs" | "specs"> | null | undefined
): boolean => intervalEndsPartSourceOf(configs, part) && intervalEndLevels(plan).length === 0

/** The pick on a part's own "Vary by": the marker set and the field cleared
 * (one choice), seeded as the menu seeds a categorical variable there — the
 * categorical opacity scale, the theme's saturation / brightness range, one
 * thickness per level (`levels`, the end levels) at the single thickness.
 * The ONE function the panels and a settings patch run. */
export const withIntervalEndsPartPicked = (
	configs: ChannelConfigs,
	part: IntervalEndsPart,
	opts: { levels: readonly string[]; theme?: Theme }
): ChannelConfigs => {
	const { levels, theme } = opts
	if (part === "outlineOpacity") {
		const existing = configs.opacitySlots?.border
		return {
			...configs,
			opacitySlots: {
				...configs.opacitySlots,
				border: {
					...existing,
					field: null,
					level: existing?.level ?? OPACITY_SLOT_DEFS.border.defaultLevel,
					opacity: DEFAULT_OPACITY_CATEGORICAL,
					measureSource: INTERVAL_ENDS_SOURCE,
				},
			},
		}
	}
	if (part === "outlineSaturation" || part === "outlineBrightness") {
		const channel = part === "outlineSaturation" ? "saturation" : "brightness"
		const map = part === "outlineSaturation" ? "saturationSlots" : "brightnessSlots"
		const existing = configs[map]?.outline
		return {
			...configs,
			[map]: {
				...configs[map],
				outline: {
					...existing,
					field: null,
					level: existing?.level ?? null,
					range: theme
						? { min: theme[`${channel}Min`], max: theme[`${channel}Max`] }
						: (existing?.range ?? DEFAULT_MODULATION_RANGE),
					measureSource: INTERVAL_ENDS_SOURCE,
				},
			},
		}
	}
	const shape = { ...(theme ? shapeConfigFromTheme(theme) : DEFAULT_SHAPE_CONFIG), ...configs.shape }
	return {
		...configs,
		shape: {
			...shape,
			outlineWidthField: null,
			outlineWidthMeasureSource: INTERVAL_ENDS_SOURCE,
			outlineWidthByValue: thicknessByLevel(levels, shape.outlineWidth),
		},
	}
}

/** A part's Interval ends pick undone — the marker dropped — as picking
 * "— none —" or a variable there undoes it (the caller then writes its own
 * pick). Same object when the part holds none. */
export const withoutIntervalEndsPart = (
	configs: ChannelConfigs,
	part: IntervalEndsPart
): ChannelConfigs => {
	if (!intervalEndsPartSourceOf(configs, part)) return configs
	const drop = <T extends { measureSource?: unknown }>(slot: T): T => {
		const { measureSource: _source, ...rest } = slot
		return rest as T
	}
	if (part === "outlineOpacity" && configs.opacitySlots?.border)
		return { ...configs, opacitySlots: { ...configs.opacitySlots, border: drop(configs.opacitySlots.border) } }
	if (part === "outlineSaturation" && configs.saturationSlots?.outline)
		return {
			...configs,
			saturationSlots: { ...configs.saturationSlots, outline: drop(configs.saturationSlots.outline) },
		}
	if (part === "outlineBrightness" && configs.brightnessSlots?.outline)
		return {
			...configs,
			brightnessSlots: { ...configs.brightnessSlots, outline: drop(configs.brightnessSlots.outline) },
		}
	if (part === "outlineWidth" && configs.shape) {
		const { outlineWidthMeasureSource: _source, ...shape } = configs.shape
		return { ...configs, shape }
	}
	return configs
}

/** An end's stand-in row: the row's own values plus its end's level under
 * `INTERVAL_ENDS_KEY`, so the per-row point pipeline styles each end. */
export const intervalEndRow = (
	row: Readonly<Record<string, unknown>>,
	level: string
): Record<string, unknown> => ({ ...row, [INTERVAL_ENDS_KEY]: level })

/** The encodings as the legend reads them: each channel varying by Interval
 * ends now carries `INTERVAL_ENDS_KEY` as its field, so channels on it group
 * into one legend the way channels sharing a variable do. View only — never
 * stored. Same object when nothing varies by it. */
export const withIntervalEndsFields = <E extends Partial<Pick<Encodings, IntervalEndsChannel>>>(
	encodings: E,
	plan: Pick<IntervalPlan, "drawAs" | "specs"> | null | undefined
): E => {
	const channels = intervalEndsChannels(encodings, plan)
	if (channels.length === 0) return encodings
	const out = { ...encodings }
	for (const ch of channels) out[ch] = { ...encodings[ch], field: INTERVAL_ENDS_KEY } as E[typeof ch]
	return out
}

/** The pick: the channel varies by Interval ends (the field cleared — one
 * choice), and a color's scale becomes a categorical one, as the shelf
 * leaves it for a categorical variable (Color: a gradient left by a
 * quantitative variable is stashed; the Outline color: a leftover gradient
 * dropped). The ONE function the shelf, the panels' "Vary by"s and a chart
 * spec run. */
export const withIntervalEndsPicked = <D extends { encodings: Encodings; configs: ChannelConfigs }>(
	draft: D,
	channel: IntervalEndsChannel,
	theme: Theme
): D => ({
	...draft,
	encodings: {
		...draft.encodings,
		[channel]: { field: null, measureSource: INTERVAL_ENDS_SOURCE },
	},
	configs:
		channel === "hue"
			? seedHueChannel(draft.configs, "categorical", theme)
			: channel === "outlineHue"
				? seedOutlineHueChannel(draft.configs, "categorical", theme)
				: draft.configs,
})
