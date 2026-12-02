/** The Interval channel: what a chart's intervals draw, on which axis, and
 * how far they reach.
 *
 * An interval is a span on the MEASURE axis at each mark's category. It
 * comes in one of two stored shapes (`lib/intervalEncoding.ts` keeps them
 * exclusive):
 *  - a single ± variable, `encodings.interval`: the measure position plus
 *    and minus its value (Y ± V), so it needs a mapped measure position;
 *  - "Two variables…": ordered From / To pairs in
 *    `channelConfigs.interval.pairs`, each a span from one variable's value
 *    to another's. Pairs need no measure position: `x + interval` alone
 *    draws floating ranges.
 *
 * Which axis is the measure (`intervalMeasureAxis`): with both positions
 * mapped, the quantitative one (y first); with one mapped, the other one —
 * the interval supplies its values. The mapped position is then the
 * category axis.
 *
 * How the intervals draw (`IntervalDrawAs`): a band along each line while
 * Connection is mapped, else the stored Draw-as pick when it fits, else
 * error bars (both positions mapped) or bars. The order of the pairs sets
 * each one's ROLE (`intervalRoles`): the first is a box's body, the inner
 * band, the thick error bar or the open–close ticks. A pair keeps the role
 * of its stored position while it draws nothing, so the ones after it
 * never move up.
 *
 * Only a mode that declares `canvas.intervals` draws them (scatter); in any
 * other mode they are inert, and `intervalInertReason` says why. Pure: no
 * store, no React. */

import {
	MAX_INTERVALS,
	type ChannelConfigs,
	type IntervalDrawAs,
	type IntervalPair,
} from "./channelConfig"
import type {
	ChartModeCanvasTraits,
	ChartModeDef,
	FieldTypeLookup,
} from "./chartModes/types"
import { parseNumericCell } from "./scales"
import type { Encodings, FieldType, Theme } from "./types"

export type { IntervalDrawAs, StoredIntervalDrawAs } from "./channelConfig"

/** A position axis an interval can run along. */
export type IntervalAxis = "x" | "y"

/** One interval that draws, resolved from storage:
 *  - `pair`: from `from`'s value to `to`'s, in that order. `index` is the
 *    pair's position in `channelConfigs.interval.pairs`.
 *  - `plusMinus`: `around` (the measure position's field) ± `amount`. */
export type IntervalSpec =
	| { kind: "pair"; index: number; from: string; to: string }
	| { kind: "plusMinus"; index: 0; around: string; amount: string }

/** What one interval is in the drawing its Draw as makes (`intervalRoles`):
 *  - `single`: the interval on its own (one error bar with caps, one band,
 *    each bar or segment);
 *  - `thick` / `thin`: error bars from two or more intervals — the first a
 *    thick bar with no caps, the rest thin bars with caps;
 *  - `body` / `whiskers`: a box's body and its whiskers;
 *  - `openClose` / `line`: ticks — the first interval's From ticks left and
 *    To ticks right, the second is the line between;
 *  - `innerBand` / `outerBand`: nested bands, the first innermost;
 *  - `unused`: drawn by nothing (a box's or the ticks' third interval). */
export type IntervalRole =
	| "single"
	| "thick"
	| "thin"
	| "body"
	| "whiskers"
	| "openClose"
	| "line"
	| "innerBand"
	| "outerBand"
	| "unused"

/** Everything a renderer and the Interval panel need about a chart's
 * intervals — non-null only when they draw (`resolveIntervalPlan`). */
export type IntervalPlan = {
	/** The measure axis the intervals run along. */
	axis: IntervalAxis
	/** The other axis: where each interval sits. */
	categoryAxis: IntervalAxis
	/** The field on the category axis. */
	categoryField: string
	/** The quantitative field mapped on the measure axis; null when the
	 *  measure axis has no field (pairs only: the intervals give it its
	 *  values, `intervalExtent`). */
	measureField: string | null
	/** The Connection field: one band per value. Null = no series. */
	seriesField: string | null
	/** How the intervals draw. */
	drawAs: IntervalDrawAs
	/** The Draw-as choices that fit (`intervalDrawAsOptions`); one or none
	 *  means the panel hides the control. */
	options: IntervalDrawAs[]
	/** The intervals that draw — complete ones only (a pair's two sides, or
	 *  the ± variable, quantitative variables), in stored order, at most
	 *  `MAX_INTERVALS`. */
	specs: IntervalSpec[]
	/** Each spec's role, by its STORED slot (`IntervalSpec.index`), parallel
	 *  to `specs` (`intervalRoles`). */
	roles: IntervalRole[]
	/** Every variable the stored pairs name, drawn or not (`intervalFieldNames`;
	 *  none for the ± variable): a label showing one whose interval draws
	 *  nothing has no mark to sit at (`intervalLabelAnchor`). */
	pairFields: string[]
	/** Box: the points are not drawn; the measure position draws as the
	 *  box's median line instead. */
	hidesPoints: boolean
}

/** Why a mapped interval draws nothing (`intervalInertReason`):
 *  - `unsupportedChart`: the chart type doesn't draw intervals;
 *  - `noPosition`: neither X nor Y position is mapped;
 *  - `noQuantitativeAxis`: both positions are mapped and neither is
 *    quantitative, so there is no measure axis;
 *  - `singleNeedsMeasure`: a single ± variable with no measure position
 *    to sit around;
 *  - `singleNotQuantitative`: the single ± variable is no longer a
 *    quantitative variable (its type was changed after it was picked, or
 *    its field is gone) — as a pair's side that stopped qualifying, it
 *    draws nothing while the stored pick is kept as it is;
 *  - `incomplete`: "Two variables…" with no pair that has both sides, each
 *    a quantitative variable (a side whose type was changed later, or
 *    whose field is gone, counts as missing). */
export type IntervalInertReason =
	| "unsupportedChart"
	| "noPosition"
	| "noQuantitativeAxis"
	| "singleNeedsMeasure"
	| "singleNotQuantitative"
	| "incomplete"

/** A computed tooltip row — structurally `TooltipField` (HoverTooltip),
 * which lib may not import: printed in `formatAs`'s format and shown while
 * `shownWith` is checked in the Tooltip panel. */
export type IntervalTooltipField = {
	name: string
	value: unknown
	formatAs?: string
	shownWith?: string
}

/** How much thicker a thick error bar is than the Interval line thickness. */
export const INTERVAL_THICK_STROKE_FACTOR = 2.5

/** The Interval fill's untouched opacity on a BAND: translucent, so nested
 * bands read darker where they overlap. The Opacity menu shows it as the
 * Interval fill's level (`intervalFillDefaultOpacity`). */
export const INTERVAL_BAND_OPACITY = 0.3

/** The Interval line's untouched thickness for the kinds that are strokes
 * (error bars, a segment, ticks) — the line segments' default, what they
 * drew at before the Interval line had a thickness of its own. */
export const INTERVAL_STROKE_DEFAULT_WIDTH = 3

/** The Interval line's untouched thickness where it outlines a body (a
 * box's strokes, a bar's outline). */
export const INTERVAL_OUTLINE_DEFAULT_WIDTH = 1

/** The Draw-as kinds that draw a BODY — what the Interval fill styles: a
 * band, a bar, a box. */
export const intervalDrawsFill = (drawAs: IntervalDrawAs | null | undefined): boolean =>
	drawAs === "band" || drawAs === "bars" || drawAs === "box"

/** The Draw-as kinds that draw a STROKE — what the Interval line styles:
 * error bars, a segment's line, ticks, a box's outline, whiskers and median,
 * a bar's outline. A band draws none. */
export const intervalDrawsLine = (drawAs: IntervalDrawAs | null | undefined): boolean =>
	drawAs === "errorBars" ||
	drawAs === "segment" ||
	drawAs === "ticks" ||
	drawAs === "box" ||
	drawAs === "bars"

/** The Interval fill's opacity when it has none of its own: a band's
 * `INTERVAL_BAND_OPACITY`, any other body's 1. One stored default could not
 * say both, so it is resolved here, from what draws, and the Opacity menu
 * shows the answer as the level. */
export const intervalFillDefaultOpacity = (drawAs: IntervalDrawAs | null | undefined): number =>
	drawAs === "band" ? INTERVAL_BAND_OPACITY : 1

/** The theme's Interval line thickness defaults (Settings → Themes →
 * Intervals): a stroke's and an outline's. `null` / `undefined` (no theme
 * at hand, or a theme without them) = the built-in 3 / 1 px. */
export type IntervalThicknessTheme = Pick<Theme, "intervalLineThickness" | "intervalOutlineThickness">

/** The Interval line's thickness when it has none of its own
 * (`ShapeConfig.intervalLineWidth` absent): where it is a stroke (error
 * bars, a segment, ticks) the theme's `intervalLineThickness`, else 3 px;
 * where it outlines a box or a bar the theme's `intervalOutlineThickness`,
 * else 1 px. THE default every reader takes — the marks, the Size panel's
 * value and reset, a "Vary by"'s seed, the legends — so `theme` is
 * required (pass `null` only where no theme exists). */
export const intervalLineDefaultWidth = (
	drawAs: IntervalDrawAs | null | undefined,
	theme: IntervalThicknessTheme | null | undefined
): number =>
	drawAs === "box" || drawAs === "bars"
		? (theme?.intervalOutlineThickness ?? INTERVAL_OUTLINE_DEFAULT_WIDTH)
		: (theme?.intervalLineThickness ?? INTERVAL_STROKE_DEFAULT_WIDTH)

/** The Interval line's thickness: its own, else the Draw-as default
 * (`intervalLineDefaultWidth`, the theme's where it sets one). */
export const resolveIntervalLineWidth = (
	shape: { intervalLineWidth?: number } | undefined,
	drawAs: IntervalDrawAs | null | undefined,
	theme: IntervalThicknessTheme | null | undefined
): number => shape?.intervalLineWidth ?? intervalLineDefaultWidth(drawAs, theme)

export const INTERVAL_DRAW_AS_LABELS: Record<IntervalDrawAs, string> = {
	band: "Band",
	errorBars: "Error bars",
	box: "Box",
	bars: "Bars",
	segment: "Segment",
	ticks: "Ticks",
}

/** Each role's name in the Interval panel ("Interval 1 · Box"). `single`
 * has none: an interval on its own needs no role name. */
export const INTERVAL_ROLE_LABELS: Record<IntervalRole, string> = {
	single: "",
	thick: "Thick bar",
	thin: "Thin bar",
	body: "Box",
	whiskers: "Whiskers",
	openClose: "Ticks",
	line: "Line",
	innerBand: "Inner band",
	outerBand: "Outer band",
	unused: "Not drawn",
}

export const INTERVAL_INERT_HELP: Record<IntervalInertReason, string> = {
	unsupportedChart:
		"Intervals draw on point and line charts. This chart type doesn't draw them.",
	noPosition:
		"Map X or Y position first: an interval spans the measure axis at each mark.",
	noQuantitativeAxis:
		"An interval runs along a quantitative axis. Map a quantitative variable to X or Y position, or leave one of them empty for the interval to fill.",
	singleNeedsMeasure:
		"One variable draws the measure position plus and minus its value, so map the measure to X or Y position. To draw from one variable to another, pick Two variables… instead.",
	singleNotQuantitative:
		"Pick a quantitative variable to draw the interval. The variable picked isn't quantitative.",
	incomplete: "Pick both variables of an interval to draw it. Both must be quantitative.",
}

type IntervalEncodings = Pick<Encodings, "x" | "y" | "connection" | "interval">
type IntervalConfigs = Pick<ChannelConfigs, "interval">

/** Only quantitative variables can be an interval's values. */
export const isIntervalVariable = (t: FieldType | undefined): boolean =>
	t === "quantitative"

/** The axis an interval runs along: with both positions mapped, y when y
 * is quantitative, else x when x is, else none; with one mapped, the
 * other (the interval supplies its values); with none, none. */
export const intervalMeasureAxis = (
	enc: Pick<Encodings, "x" | "y">,
	getType: FieldTypeLookup
): IntervalAxis | null => {
	const x = enc.x?.field ?? null
	const y = enc.y?.field ?? null
	if (x && y) {
		if (isIntervalVariable(getType(y))) return "y"
		if (isIntervalVariable(getType(x))) return "x"
		return null
	}
	if (x) return "y"
	if (y) return "x"
	return null
}

/** The quantitative field mapped on the measure axis, if any — what a
 * single ± variable sits around. */
export const intervalMeasureField = (
	enc: Pick<Encodings, "x" | "y">,
	getType: FieldTypeLookup
): string | null => {
	const axis = intervalMeasureAxis(enc, getType)
	const field = axis ? (enc[axis]?.field ?? null) : null
	return field && isIntervalVariable(getType(field)) ? field : null
}

/** The variables the single ± row offers: quantitative ones other than the
 * two positions — none while no measure position is mapped. A ± amount is a
 * distance along the measure axis, so neither the measure itself nor the
 * category position's variable (a scatter's X, which the intervals are laid
 * out along) can be one. Only the list: one stored earlier keeps drawing and
 * stays listed (EncodingShelf), and "Two variables…" still offers both. */
export const intervalSingleOptions = (
	fields: ReadonlyArray<{ name: string; type: FieldType }>,
	enc: Encodings,
	getType: FieldTypeLookup
): string[] => {
	const measure = intervalMeasureField(enc, getType)
	if (!measure) return []
	const axis = intervalMeasureAxis(enc, getType)
	const category = axis ? (enc[axis === "x" ? "y" : "x"]?.field ?? null) : null
	return fields
		.filter((f) => isIntervalVariable(f.type) && f.name !== measure && f.name !== category)
		.map((f) => f.name)
}

/** The variables a pair's From / To pickers offer: every quantitative one. */
export const intervalPairOptions = (
	fields: ReadonlyArray<{ name: string; type: FieldType }>
): string[] => fields.filter((f) => isIntervalVariable(f.type)).map((f) => f.name)

/** The stored pairs, or none. */
const storedPairs = (cfg: IntervalConfigs): readonly IntervalPair[] => cfg.interval?.pairs ?? []

const isComplete = (p: IntervalPair): p is IntervalPair & { from: string; to: string } =>
	!!p.from && !!p.to

/** Pairs win over the single variable while any is stored (the row then
 * reads "Two variables…"); the two are kept exclusive on write anyway. */
const usesPairs = (cfg: IntervalConfigs): boolean => storedPairs(cfg).length > 0

const singleField = (enc: Pick<Encodings, "interval">, cfg: IntervalConfigs): string | null =>
	usesPairs(cfg) ? null : (enc.interval?.field ?? null)

/** The Draw-as choices for: a Connection line or not, a single ± variable
 * or not, and the stored slots (positions in `pairs`) whose pair draws.
 * Segment needs any pair; Ticks needs the FIRST TWO — its open / close
 * ticks are the first slot and its high–low line the second, so with
 * either one missing the drawing is not OHLC. */
const drawAsOptionsFor = (
	connected: boolean,
	plusMinus: boolean,
	slots: readonly number[]
): IntervalDrawAs[] => {
	if (connected) return ["band"]
	const out: IntervalDrawAs[] = ["errorBars", "box", "bars"]
	if (!plusMinus && slots.length >= 1) out.push("segment")
	if (!plusMinus && slots.includes(0) && slots.includes(1)) out.push("ticks")
	return out
}

/** The stored slots whose pair is complete, from storage alone. */
const completeSlots = (cfg: IntervalConfigs): number[] => {
	const out: number[] = []
	storedPairs(cfg).forEach((p, index) => {
		if (isComplete(p)) out.push(index)
	})
	return out
}

/** The Draw-as choices that fit the chart's intervals: only a band while
 * Connection is mapped; else error bars, box and bars, plus Segment with a
 * pair (not the ± variable) and Ticks with the first two pairs. */
export const intervalDrawAsOptions = (enc: IntervalEncodings, cfg: IntervalConfigs): IntervalDrawAs[] =>
	drawAsOptionsFor(!!enc.connection?.field, singleField(enc, cfg) !== null, completeSlots(cfg))

/** The auto default, the one place it is decided: a band along each line
 * with Connection, error bars with both positions mapped, else bars. */
const autoDrawAs = (connected: boolean, bothPositions: boolean): IntervalDrawAs =>
	connected ? "band" : bothPositions ? "errorBars" : "bars"

/** The pick when it fits `options`, else the auto default. */
const pickDrawAs = (
	enc: Pick<Encodings, "x" | "y">,
	cfg: IntervalConfigs,
	options: readonly IntervalDrawAs[]
): IntervalDrawAs => {
	if (options.length === 1 && options[0] === "band") return "band"
	const stored = cfg.interval?.drawAs
	if (stored && options.includes(stored)) return stored
	return autoDrawAs(false, !!enc.x?.field && !!enc.y?.field)
}

/** What a resolved plan's intervals draw as with no Draw-as pick stored —
 * what the Interval panel's Draw as shows untouched. A plan's measure
 * field is set exactly when both positions are mapped. */
export const intervalAutoDrawAs = (
	plan: Pick<IntervalPlan, "seriesField" | "measureField">
): IntervalDrawAs => autoDrawAs(plan.seriesField !== null, plan.measureField !== null)

/** The chart's own points draw beside its intervals — the question every
 * menu that styles points asks (`drawnParts`, lib/markParts). Not under a
 * Box: each box's median line stands in for them (`hidesPoints`). Nor with
 * nothing on the measure axis (`x + interval`, `measureField` null): a point
 * needs a value on each axis, so the chart draws the intervals alone —
 * except a Segment, whose two ends ARE points, drawn at its From and To
 * (the interval layer's, styled by every point menu). The renderer is not
 * asked: it already draws no point in either case. */
export const intervalKeepsPoints = (plan: Pick<IntervalPlan, "drawAs" | "measureField">): boolean =>
	plan.drawAs === "segment" || (plan.drawAs !== "box" && plan.measureField !== null)

/** The Draw-as kinds the Interval panel's Width sizes (the measure axis's
 * box width scale): the error bars' caps, a box, a bar, the ticks. A band
 * and a segment have no width. */
export const intervalHasWidth = (drawAs: IntervalDrawAs): boolean =>
	drawAs === "errorBars" || drawAs === "box" || drawAs === "bars" || drawAs === "ticks"

/** The Interval panel's Draw as is set off its untouched value: a stored
 * pick that draws and differs from `intervalAutoDrawAs`. False while the
 * control is hidden (no plan: nothing draws; one option: Connection makes
 * it a band). The panel's changed label and the row's dot both read it. */
export const intervalDrawAsEdited = (
	plan: IntervalPlan | null,
	cfg: IntervalConfigs
): boolean =>
	plan !== null &&
	plan.options.length > 1 &&
	cfg.interval?.drawAs === plan.drawAs &&
	plan.drawAs !== intervalAutoDrawAs(plan)

/** How the chart's intervals draw, from storage alone (no field types):
 * null while there is no interval (no ± variable, no complete pair) or no
 * position mapped, or a ± variable has both positions to sit between. */
export const resolveIntervalDrawAs = (enc: IntervalEncodings, cfg: IntervalConfigs): IntervalDrawAs | null => {
	const x = !!enc.x?.field
	const y = !!enc.y?.field
	if (!x && !y) return null
	const single = singleField(enc, cfg)
	if (single !== null) {
		// The ± variable sits around a measure POSITION, so it needs both.
		if (!x || !y) return null
	} else if (!storedPairs(cfg).some(isComplete)) return null
	return pickDrawAs(enc, cfg, intervalDrawAsOptions(enc, cfg))
}

/** The menus' gate (the Interval fill / line targets, where the field types
 * aren't known): what the chart's intervals draw as, or null when none draw.
 * Type-free, so it can't see a missing quantitative axis; a mode that
 * doesn't draw intervals never does. */
export const intervalDrawn = (
	canvas: Pick<ChartModeCanvasTraits, "intervals">,
	enc: IntervalEncodings,
	cfg: IntervalConfigs
): IntervalDrawAs | null => (canvas.intervals === true ? resolveIntervalDrawAs(enc, cfg) : null)

/** The role of each interval that draws under `drawAs` (see
 * `IntervalRole`), from its STORED slot — its position in
 * `channelConfigs.interval.pairs` (`IntervalSpec.index`), not its position
 * among the ones that draw. A pair that doesn't draw (a side missing or no
 * longer quantitative) keeps its slot and simply draws nothing, so the
 * pairs after it never move up a role: with a box's first pair broken the
 * second stays the whiskers, and the box draws no body. The one thing the
 * count decides: an error bar or a band drawn ALONE is `single` (a bar with
 * caps, one band) whatever its slot. */
export const intervalRoles = (drawAs: IntervalDrawAs, slots: readonly number[]): IntervalRole[] => {
	const alone = slots.length === 1
	return slots.map((slot): IntervalRole => {
		switch (drawAs) {
			case "errorBars":
				return alone ? "single" : slot === 0 ? "thick" : "thin"
			case "band":
				return alone ? "single" : slot === 0 ? "innerBand" : "outerBand"
			case "box":
				return slot === 0 ? "body" : slot === 1 ? "whiskers" : "unused"
			case "ticks":
				return slot === 0 ? "openClose" : slot === 1 ? "line" : "unused"
			default:
				return "single"
		}
	})
}

/** Why the chart's mapped interval draws nothing, or null when it draws
 * (or nothing is mapped on Interval). THE answer to "does this interval
 * draw": `resolveIntervalPlan` is null exactly when this is non-null, and
 * everything that keys off the intervals drawing (the parts listed in the
 * menus, legends, label bounds, tooltip rows, changed dots, the measure
 * axis's domain) reads the plan. A variable that stopped being quantitative
 * — the ± variable, or a pair's side (`pairSpecs`) — draws nothing;
 * without a type lookup the types can't be told and it is not vetoed. */
export const intervalInertReason = (
	mode: Pick<ChartModeDef, "canvas">,
	enc: Encodings,
	cfg: ChannelConfigs,
	getType: FieldTypeLookup | undefined
): IntervalInertReason | null => {
	const single = singleField(enc, cfg)
	if (single === null && !usesPairs(cfg)) return null
	if (mode.canvas.intervals !== true) return "unsupportedChart"
	if (!enc.x?.field && !enc.y?.field) return "noPosition"
	const typeOf: FieldTypeLookup = getType ?? (() => undefined)
	const axis = intervalMeasureAxis(enc, typeOf)
	if (!axis) return "noQuantitativeAxis"
	if (single !== null) {
		if (!intervalMeasureField(enc, typeOf)) return "singleNeedsMeasure"
		return getType && !isIntervalVariable(getType(single)) ? "singleNotQuantitative" : null
	}
	return pairSpecs(cfg, axis, getType).length > 0 ? null : "incomplete"
}

/** The pairs that draw on `axis`, in stored order, at most
 * `MAX_INTERVALS`: complete ones whose sides are both quantitative
 * variables. A side whose type was changed since it was picked, or that
 * names no field any more, leaves its pair undrawn, like a missing side —
 * the stored pair itself is kept as is. Without a type lookup the types
 * can't be told, and only completeness counts. A pair naming the other axis
 * draws nothing. */
const pairSpecs = (
	cfg: IntervalConfigs,
	axis: IntervalAxis,
	getType: FieldTypeLookup | undefined
): IntervalSpec[] => {
	const quantitative = (field: string): boolean => !getType || isIntervalVariable(getType(field))
	const out: IntervalSpec[] = []
	storedPairs(cfg).forEach((p, index) => {
		if (out.length >= MAX_INTERVALS || !isComplete(p)) return
		if (p.axis !== undefined && p.axis !== axis) return
		if (!quantitative(p.from) || !quantitative(p.to)) return
		out.push({ kind: "pair", index, from: p.from, to: p.to })
	})
	return out
}

/** Everything about the chart's intervals that draw, or null when none do
 * (nothing mapped on Interval, or `intervalInertReason` says why not). */
export const resolveIntervalPlan = (
	mode: Pick<ChartModeDef, "canvas">,
	enc: Encodings,
	cfg: ChannelConfigs,
	getType: FieldTypeLookup | undefined
): IntervalPlan | null => {
	if (intervalInertReason(mode, enc, cfg, getType) !== null) return null
	const single = singleField(enc, cfg)
	if (single === null && !usesPairs(cfg)) return null
	const typeOf: FieldTypeLookup = getType ?? (() => undefined)
	const axis = intervalMeasureAxis(enc, typeOf)
	if (!axis) return null
	const categoryAxis: IntervalAxis = axis === "x" ? "y" : "x"
	const categoryField = enc[categoryAxis]?.field ?? null
	if (!categoryField) return null
	const measureField = intervalMeasureField(enc, typeOf)
	const specs: IntervalSpec[] =
		single !== null && measureField
			? [{ kind: "plusMinus", index: 0, around: measureField, amount: single }]
			: pairSpecs(cfg, axis, getType)
	if (specs.length === 0) return null
	const seriesField = enc.connection?.field ?? null
	const slots = specs.map((s) => s.index)
	const options = drawAsOptionsFor(!!seriesField, single !== null, single !== null ? [] : slots)
	const drawAs = pickDrawAs(enc, cfg, options)
	return {
		axis,
		categoryAxis,
		categoryField,
		measureField,
		seriesField,
		drawAs,
		options,
		specs,
		roles: intervalRoles(drawAs, slots),
		pairFields: single !== null ? [] : intervalFieldNames(enc, cfg),
		hidesPoints: drawAs === "box",
	}
}

/** One row's interval, From and To in the stored order (never sorted); a
 * ± interval runs from `around − |amount|` to `around + |amount|`. Null
 * when a cell is blank or not a number. */
export const intervalBounds = (
	row: Readonly<Record<string, unknown>>,
	spec: IntervalSpec
): { from: number; to: number } | null => {
	if (spec.kind === "pair") {
		const from = parseNumericCell(row[spec.from])
		const to = parseNumericCell(row[spec.to])
		return from === null || to === null ? null : { from, to }
	}
	const around = parseNumericCell(row[spec.around])
	const amount = parseNumericCell(row[spec.amount])
	if (around === null || amount === null) return null
	const reach = Math.abs(amount)
	return { from: around - reach, to: around + reach }
}

/** How many digits a number carries after the decimal point, as written
 * (its shortest round-trip form, exponent notation included: 1.5e-7
 * carries 8). */
const decimalPlaces = (n: number): number => {
	if (!Number.isFinite(n)) return 0
	const [mantissa = "", exp = "0"] = String(n).toLowerCase().split("e")
	const dot = mantissa.indexOf(".")
	const own = dot === -1 ? 0 : mantissa.length - dot - 1
	return Math.max(0, own - Number(exp))
}

/** One row's interval as it is SHOWN — a label, a tooltip row: its bounds
 * at the precision its inputs carry. A ± bound is a sum, and a sum of
 * decimals drifts (4.9 − 0.6 is 4.300000000000001), so each is rounded to
 * the larger of the two operands' decimal places; a pair's ends are cells
 * already. The geometry keeps `intervalBounds`. */
export const intervalBoundsForDisplay = (
	row: Readonly<Record<string, unknown>>,
	spec: IntervalSpec
): { from: number; to: number } | null => {
	const b = intervalBounds(row, spec)
	if (!b || spec.kind === "pair") return b
	const places = Math.min(
		100,
		Math.max(
			decimalPlaces(parseNumericCell(row[spec.around]) ?? 0),
			decimalPlaces(parseNumericCell(row[spec.amount]) ?? 0)
		)
	)
	const round = (v: number): number => Number(v.toFixed(places))
	return { from: round(b.from), to: round(b.to) }
}

/** The lowest and highest value any of the rows' intervals reach — what
 * the measure axis's domain must cover. Null when no row has one. A plain
 * loop: a data set can hold more rows than a call's argument list. */
export const intervalExtent = (
	rows: ReadonlyArray<Record<string, unknown>>,
	plan: Pick<IntervalPlan, "specs">
): { min: number; max: number } | null => {
	let min = Number.POSITIVE_INFINITY
	let max = Number.NEGATIVE_INFINITY
	for (const row of rows) {
		for (const spec of plan.specs) {
			const b = intervalBounds(row, spec)
			if (!b) continue
			const lo = b.from < b.to ? b.from : b.to
			const hi = b.from < b.to ? b.to : b.from
			if (lo < min) min = lo
			if (hi > max) max = hi
		}
	}
	return min <= max ? { min, max } : null
}

/** The words a ± bound's name ends in, after the measure's name. */
export const INTERVAL_BOUND_WORD = { low: "low", high: "high" } as const

/** A ± interval's bound, named from the data: the measure variable's name
 * and "low" / "high" ("score low", "score high"). The tooltip rows and the
 * data labels' derived values (`lib/intervalLabels.ts`) share it. */
export const intervalBoundName = (measure: string, which: "low" | "high"): string =>
	`${measure} ${INTERVAL_BOUND_WORD[which]}`

/** The rows a hover adds for the row's ± interval: its two bounds, named
 * from the measure ("score low", "score high" — `intervalBoundName`), at
 * the precision their inputs carry (`intervalBoundsForDisplay`), printed in
 * the measure's format and shown with the ± variable. A bound
 * whose name a data set column already has (`datasetFieldNames`) is left
 * out: the column shows under that name. None for pairs — their From / To
 * variables are columns of the row already. */
export const intervalTooltipFields = (
	row: Readonly<Record<string, unknown>>,
	plan: IntervalPlan,
	datasetFieldNames: readonly string[] = []
): IntervalTooltipField[] => {
	const spec = plan.specs[0]
	if (!spec || spec.kind !== "plusMinus") return []
	const b = intervalBoundsForDisplay(row, spec)
	if (!b) return []
	const out: IntervalTooltipField[] = []
	for (const [which, value] of [
		["low", b.from],
		["high", b.to],
	] as const) {
		const name = intervalBoundName(spec.around, which)
		if (datasetFieldNames.includes(name)) continue
		out.push({ name, value, formatAs: spec.around, shownWith: spec.amount })
	}
	return out
}

/** The title a measure axis with no field shows when none is typed: the
 * pairs' distinct variables, comma-joined (display only, never stored).
 * The measure field itself when there is one. */
export const intervalAxisTitle = (plan: IntervalPlan): string => {
	if (plan.measureField) return plan.measureField
	const names: string[] = []
	for (const spec of plan.specs) {
		const own = spec.kind === "pair" ? [spec.from, spec.to] : [spec.around, spec.amount]
		for (const name of own) if (!names.includes(name)) names.push(name)
	}
	return names.join(", ")
}

/** Every variable the Interval row names — the ± variable, or the pairs'
 * picked sides in stored order, each once. Type-free: what a data table
 * lists and a format hint reads. */
export const intervalFieldNames = (enc: Pick<Encodings, "interval">, cfg: IntervalConfigs): string[] => {
	const single = singleField(enc, cfg)
	if (single !== null) return [single]
	const out: string[] = []
	for (const p of storedPairs(cfg))
		for (const name of [p.from, p.to]) if (name && !out.includes(name)) out.push(name)
	return out
}

/** The axis a Connection line is ordered along: its points join in order
 * of their position on it (smallest pixel first). X — left to right — on
 * every chart, except while intervals draw as a band on a chart whose
 * category axis is Y: the band runs down the categories (`bandSeries`), so
 * the line follows the same order and the two agree instead of the line
 * zigzagging across its band by its measure values. */
export const lineOrderAxis = (
	plan: Pick<IntervalPlan, "drawAs" | "categoryAxis"> | null
): IntervalAxis => (plan !== null && plan.drawAs === "band" && plan.categoryAxis === "y" ? "y" : "x")

/** The width of one category slot on a continuous (quantitative or
 * temporal) category axis: the smallest gap between two distinct mark
 * positions, in px — `fallbackPx` with fewer than two. */
export const intervalSlotStep = (positionsPx: readonly number[], fallbackPx: number): number => {
	const sorted = positionsPx.filter((p) => Number.isFinite(p)).sort((a, b) => a - b)
	let step = Number.POSITIVE_INFINITY
	for (let i = 1; i < sorted.length; i++) {
		const gap = sorted[i] - sorted[i - 1]
		if (gap > 0 && gap < step) step = gap
	}
	return Number.isFinite(step) ? step : fallbackPx
}
