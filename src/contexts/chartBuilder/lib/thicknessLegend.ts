/** The legend a thickness "Vary by" draws — "Encodings get legends".
 *
 * Every stroke whose thickness can differ from mark to mark (Size → its
 * section's "Vary by", `sizeSections` with `varyBy`) decodes in the legend
 * once it varies:
 *  - the marks' own **outline** (`shape.outlineWidthField` /
 *    `outlineWidthByValue`, or the derived "Interval ends" —
 *    `outlineWidthMeasureSource`), legend key `outlineWidth`;
 *  - line **segments** (`length.segmentThicknessField`), key
 *    `segmentWidth`;
 *  - the connecting **line** (`connection.thicknessField`, or — saved
 *    before that key — a populated `thicknessByValue` keyed by the
 *    Connection variable), key `lineWidth`;
 *  - the **Interval line** is the intervals' part, so its thickness is one
 *    more member of the interval legend (`lib/intervalLegend`, key
 *    `intervalLine`); its levels are read here (`intervalLineWidthLevels`).
 *
 * WHEN IT COUNTS (`thicknessVaries`): only a real encoding. A "Vary by"
 * counts once two of its levels draw at different thicknesses AND some level
 * draws at a thickness other than its untouched one. A level's thickness is
 * what the marks draw: its own entry, else the single thickness. Its
 * untouched thickness is the single one — but under "Intervals" a thick
 * error bar's is 2.5 × it (`intervalLevelDefaultWidth`), so error bars
 * varied by Intervals and never edited draw no legend, as they draw no
 * differently. So one thickness, a "Vary by" just picked (seeded at the
 * single value), or levels all edited to the same value add nothing — the
 * rule the pattern / dash legends follow ("counts once some level draws
 * one").
 *
 * The swatches draw every level at its TRUE thickness, however thick: no
 * cap, no scaling. The row grows to fit the stroke, and the legend's width
 * estimate budgets for it (`legendSections`). Pure: no store, no React. */

import {
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_FILL,
	DEFAULT_SEGMENT_THICKNESS,
	DEFAULT_SHAPE_CONFIG,
	type ChannelConfigs,
	type IntervalDrawAs,
	type ShapeConfig,
} from "./channelConfig"
import { MIN_LINE_THICKNESS, resolveConnectionThickness } from "./connectionThickness"
import { dashArrayFor, sanitizeCustomDasharray } from "./dashPatterns"
import { INTERVAL_ENDS_KEY } from "./intervalEnds"
import { resolveIntervalLineWidth, type IntervalPlan, type IntervalThicknessTheme } from "./intervals"
import { intervalLevelDefaultWidth, intervalLevels } from "./intervalsVariable"
import { connectionStrokeLinecap } from "./lineEndTicks"
import type { SizeSection } from "./markParts"
import { segmentStrokeLinecap } from "./segmentStroke"
import type { Encodings } from "./types"

/** The strokes a thickness legend section decodes (the Interval line's is
 *  the interval legend's). */
export type ThicknessStroke = "outline" | "segment" | "line"

/** The key a stroke's thickness answers to: its "Legends shown" box, legend
 *  title and title font — the Size row's "Vary by" (`lib/legend/entryKeys`;
 *  `outlineWidth`, `segmentWidth`, `lineWidth` before 2026-12-09). */
export const THICKNESS_LEGEND_KEYS = {
	outline: "thickness:outline",
	segment: "thickness:segment",
	line: "thickness:line",
} as const
export type ThicknessLegendKey = (typeof THICKNESS_LEGEND_KEYS)[ThicknessStroke]

/** The strokes in the menus' one order (`PART_ORDER`: the marks' outline,
 *  a segment, then the line). */
export const THICKNESS_STROKES: readonly ThicknessStroke[] = ["outline", "segment", "line"]

/** The Size section a stroke's thickness is set in. */
const SIZE_KIND: Record<ThicknessStroke, SizeSection["kind"]> = {
	outline: "outline",
	segment: "segment",
	line: "line",
}

/** One level of a thickness "Vary by": the thickness it draws at, and the
 *  one it would draw at untouched. */
export type ThicknessLevel = { level: string; width: number; untouched: number }

/** THE rule: a thickness "Vary by" draws a legend once two levels differ and
 *  some level is not at its untouched thickness. */
export const thicknessVaries = (levels: readonly ThicknessLevel[]): boolean => {
	const first = levels[0]
	if (!first || levels.length < 2) return false
	return levels.some((l) => l.width !== first.width) && levels.some((l) => l.width !== l.untouched)
}

/** A stroke whose thickness varies by a variable, by the rule above. */
export type ThicknessLegendMember = {
	stroke: ThicknessStroke
	/** The variable: its name, or Interval ends' in-memory key. */
	field: string
	/** Its levels in the order the Size section lists them. */
	levels: string[]
	/** Each level's drawn thickness (px), keyed as the marks key it. */
	widths: Record<string, number>
}

const toMember = (
	stroke: ThicknessStroke,
	field: string,
	levels: readonly ThicknessLevel[]
): ThicknessLegendMember | null =>
	thicknessVaries(levels)
		? {
				stroke,
				field,
				levels: levels.map((l) => l.level),
				widths: Object.fromEntries(levels.map((l) => [l.level, l.width])),
			}
		: null

/** Each level at its thickness: its own entry (floored at 0, as the marks
 *  draw it — `resolveConnectionThickness`), else the single one. */
const levelWidths = (
	levels: readonly string[],
	single: number,
	byValue: Record<string, number> | undefined
): ThicknessLevel[] =>
	levels.map((level) => {
		const own = byValue?.[level]
		return {
			level,
			width: own === undefined ? single : Math.max(MIN_LINE_THICKNESS, own),
			untouched: single,
		}
	})

/** The variable the connecting line's thickness varies by, as the Size
 *  section reads it: `thicknessField` when it names a variable of the data,
 *  else — a chart saved before that key — the Connection variable while
 *  `thicknessByValue` holds levels. */
export const lineThicknessField = (
	connection: ChannelConfigs["connection"],
	connectionField: string | null,
	hasField: (name: string) => boolean
): string | null => {
	const stored = connection?.thicknessField ?? null
	if (stored) return hasField(stored) ? stored : null
	return Object.keys(connection?.thicknessByValue ?? {}).length > 0 ? connectionField : null
}

/** Every stroke of the chart whose thickness varies by a variable (the rule
 *  above), in the menus' order: those the Size menu offers a "Vary by" for
 *  on this chart (`sizeSections`), read from the RENDER configs. */
export const thicknessLegendMembers = (args: {
	/** The Size menu's thickness sections for the chart. */
	sizeSections: ReadonlyArray<Pick<SizeSection, "kind" | "varyBy">>
	configs: ChannelConfigs
	encodings: Pick<Encodings, "connection">
	hasField: (name: string) => boolean
	/** A variable's levels in the Size section's order (its pinned order,
	 *  else smart-sorted — `fieldLevels`). */
	levelsOf: (name: string) => string[]
	/** Interval ends' levels while a Segment draws (`intervalEndLevels`). */
	endLevels: readonly string[]
}): ThicknessLegendMember[] => {
	const { sizeSections, configs, encodings, hasField, levelsOf, endLevels } = args
	const offered = (stroke: ThicknessStroke) =>
		sizeSections.some((s) => s.kind === SIZE_KIND[stroke] && s.varyBy)
	const out: ThicknessLegendMember[] = []
	const push = (m: ThicknessLegendMember | null) => {
		if (m) out.push(m)
	}
	if (offered("outline")) {
		const shape = configs.shape
		const single = shape?.outlineWidth ?? DEFAULT_SHAPE_CONFIG.outlineWidth
		const byValue = shape?.outlineWidthByValue
		if (shape?.outlineWidthMeasureSource === "intervalEnds") {
			// Each end takes its variable's thickness (`intervalEndView`).
			if (endLevels.length > 0)
				push(toMember("outline", INTERVAL_ENDS_KEY, levelWidths(endLevels, single, byValue)))
		} else {
			const field = shape?.outlineWidthField ?? null
			if (field && hasField(field) && byValue)
				push(toMember("outline", field, levelWidths(levelsOf(field), single, byValue)))
		}
	}
	if (offered("segment")) {
		const length = configs.length
		const single = length?.segmentThickness ?? DEFAULT_SEGMENT_THICKNESS
		const field = length?.segmentThicknessField ?? null
		if (field && hasField(field))
			push(toMember("segment", field, levelWidths(levelsOf(field), single, length?.segmentThicknessByValue)))
	}
	if (offered("line")) {
		const connection = configs.connection
		const single = connection?.thickness ?? DEFAULT_CONNECTION_CONFIG.thickness
		const field = lineThicknessField(connection, encodings.connection?.field ?? null, hasField)
		if (field) push(toMember("line", field, levelWidths(levelsOf(field), single, connection?.thicknessByValue)))
	}
	return out
}

/** The Interval line's thickness by level while it varies by a variable — a
 *  real one (`field`), or Intervals (`field` null) — as its marks draw it.
 *  A real variable's level is the row's thickness (`intervalLineWidthResolver`:
 *  its own, else the single one — a thick error bar draws 2.5 × it);
 *  Intervals' level is the interval's own (`intervalStrokeWidth`): its
 *  stored thickness, else its untouched one, the 2.5 × included. Empty while
 *  it varies by nothing. */
export const intervalLineWidthLevels = (args: {
	plan: Pick<IntervalPlan, "drawAs" | "specs" | "roles">
	shape:
		| Pick<
				ShapeConfig,
				| "intervalLineWidth"
				| "intervalLineWidthField"
				| "intervalLineWidthByValue"
				| "intervalLineWidthMeasureSource"
		  >
		| undefined
	byIntervals: boolean
	levelsOf: (name: string) => string[]
	/** The theme's thickness defaults (`intervalLineDefaultWidth`). */
	theme: IntervalThicknessTheme | null | undefined
}): { field: string | null; levels: ThicknessLevel[] } | null => {
	const { plan, shape, byIntervals, levelsOf, theme } = args
	const drawAs: IntervalDrawAs = plan.drawAs
	if (byIntervals)
		return {
			field: null,
			levels: intervalLevels(plan, "line").map((l) => {
				const untouched = intervalLevelDefaultWidth(shape, drawAs, l.role, theme)
				const own = shape?.intervalLineWidthByValue?.[l.key]
				return { level: l.key, width: own ?? untouched, untouched }
			}),
		}
	const field = shape?.intervalLineWidthField ?? null
	const byValue = shape?.intervalLineWidthByValue
	if (!field || !byValue) return null
	const single = resolveIntervalLineWidth(shape, drawAs, theme)
	return {
		field,
		levels: levelsOf(field).map((level) => ({
			level,
			width: resolveConnectionThickness({
				groupKey: null,
				thickness: single,
				byValue,
				field,
				row: { [field]: level },
			}),
			untouched: single,
		})),
	}
}

/** The radius (px) a glyph swatch draws at under an outline of up to
 *  `widest` px: the swatch's own radius, grown so the fill still shows
 *  inside the thickest outline (a centered stroke covers half its width of
 *  the fill). Every entry of a section takes the same radius, so only the
 *  outline differs between them. */
export const outlineSwatchRadius = (radius: number, widest: number): number =>
	Math.max(radius, Math.ceil(widest * 0.75))

/** How a stand-alone thickness section paints its swatches (a section on a
 *  variable another legend shows draws in that legend's colors instead).
 *  A part whose color is ONE color for every mark draws in it; a part whose
 *  color varies by another variable draws in the neutral color — a color
 *  there would claim a meaning it doesn't have. The neutral color is what
 *  every legend with no color encoding draws in: for a FILL the swatch
 *  color a Size, Length or Opacity legend's swatches take
 *  (`legendSwatchColor`), for a STROKE the dark stroke the Shape legend's
 *  glyphs take (`resolveLegendNeutralStroke`) — so a thin line still shows
 *  on a light legend. The legend's "Swatch color" (`auxLegendSwatchColor`)
 *  overrides both. */
export type ThicknessSwatchPaint = {
	/** The marks' fill, behind an outline. */
	fill: string
	/** The marks' outline color. */
	outline: string
	/** The connecting line's color and dash (null = solid). */
	line: string
	lineDash: string | null
	lineCap: "round" | "butt"
	/** The segments' color (they draw in the marks' fill) and cap. */
	segment: string
	segmentCap: "round" | "butt"
	/** The neutral stroke color, for a line whose color varies by another
	 *  variable (an interval section's, too). */
	neutralStroke: string
	/** Which of the paints above are the neutral color (a part whose color
	 *  varies by another variable), for the sidebar's "Swatch color" row. */
	neutral: ThicknessPaintNeutral
}

/** Which paints of a mark legend section's swatches draw in the neutral
 *  color: a FILL (the swatch color) and / or a STROKE (the dark legend
 *  stroke) — what the sidebar's "Swatch color" row edits, and which
 *  default it shows. */
export type NeutralPaints = { fill: boolean; stroke: boolean }

/** Which of a thickness swatch's paints draw in the neutral color: the
 *  marks' fill (and the segments, which draw in it) while Color or a fill
 *  rule varies it, the marks' outline while Outline color or an outline
 *  rule does, the line while its color varies by anything. */
export type ThicknessPaintNeutral = { fill: boolean; outline: boolean; line: boolean }

export const thicknessPaintNeutral = (args: {
	configs: ChannelConfigs
	encodings: Pick<Encodings, "hue" | "outlineHue">
}): ThicknessPaintNeutral => {
	const { configs, encodings } = args
	const hueVaries = !!encodings.hue?.field || !!encodings.hue?.measureSource
	const fillUniform = !hueVaries && (configs.fillColorRules?.length ?? 0) === 0
	const outlineUniform =
		!encodings.outlineHue?.field && (configs.shape?.outlineColorRules?.length ?? 0) === 0
	const connection = configs.connection
	const lineSlot = configs.colorSlots?.line
	const lineUniform =
		!hueVaries &&
		!lineSlot?.field &&
		!lineSlot?.measureSource &&
		(lineSlot?.colorRules?.length ?? 0) === 0 &&
		Object.keys(connection?.lineColors ?? {}).length === 0 &&
		(connection?.linePalette?.length ?? 0) === 0
	return { fill: !fillUniform, outline: !outlineUniform, line: !lineUniform }
}

export const thicknessSwatchPaint = (args: {
	configs: ChannelConfigs
	encodings: Pick<Encodings, "hue" | "outlineHue" | "pattern">
	/** What an untouched line draws in: the theme's line color on a line
	 *  chart, the series fill on a radar or an area chart. */
	lineFallback: string
	/** The legend's neutral color for a fill (the swatch color) and for a
	 *  stroke (the dark legend stroke), each with the visual's "Swatch
	 *  color" folded in. */
	neutralFill: string
	neutralStroke: string
}): ThicknessSwatchPaint => {
	const { configs, encodings, lineFallback, neutralFill, neutralStroke } = args
	const neutral = thicknessPaintNeutral({ configs, encodings })
	const fillUniform = !neutral.fill
	const fill = fillUniform ? (configs.defaultFill ?? DEFAULT_FILL) : neutralFill
	const outline = !neutral.outline
		? (configs.shape?.outlineColor ?? DEFAULT_SHAPE_CONFIG.outlineColor)
		: neutralStroke
	const connection = configs.connection
	const lineSlot = configs.colorSlots?.line
	const lineUniform = !neutral.line
	const line = lineUniform
		? (lineSlot?.singleColor ?? connection?.strokeColor ?? lineFallback)
		: neutralStroke
	// One dash for every line while no Pattern variable dashes them apart.
	const lineDash = encodings.pattern?.field
		? null
		: ((connection?.customDashPattern ? sanitizeCustomDasharray(connection.customDashPattern) : null) ??
			dashArrayFor(connection?.defaultDashPattern ?? "solid"))
	return {
		fill,
		outline,
		line,
		lineDash,
		lineCap: connectionStrokeLinecap(connection?.lineCap),
		segment: fillUniform ? fill : neutralStroke,
		segmentCap: segmentStrokeLinecap(configs.length),
		neutralStroke,
		neutral,
	}
}
