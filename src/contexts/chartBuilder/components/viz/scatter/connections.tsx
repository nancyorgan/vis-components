import { max, min } from "d3-array"
import { buildLinePath } from "../../../lib/linePath"
import {
	DEFAULT_CONNECTION_CONFIG,
	type ChannelConfigs,
	type ColorSlotConfig,
} from "../../../lib/channelConfig"
import { resolveConnectionStroke } from "../../../lib/connectionStroke"
import { resolveConnectionThickness } from "../../../lib/connectionThickness"
import { fnv1a } from "../../../lib/stringHash"
import type { NumericThickness } from "../../../lib/thicknessVaryBy"
import { splitIntoValueRuns } from "../../../lib/dashPatterns"
import { partAttrs } from "../../../lib/legend/partTags"
import { resolveLineStyle } from "../../../lib/lineStyle"
import type { ThemeInkFallback } from "../../../lib/patterns"
import { sortByDrawOrder } from "../../../lib/drawOrder"
import { resolveSlotColor } from "../../../lib/resolveLayerColor"
import { applyPositionScale, type PositionScale } from "../../../lib/scales"
import { splitPolylineAtRange } from "../../../lib/dashRange"
import { lineEndTicks, resolveLineEndTickLength } from "../../../lib/lineEndTicks"
import type { DatasetView, Encodings, FieldType } from "../../../lib/types"
import { uniqueValues } from "../../../lib/uniqueFieldValues"
import type { AestheticScales } from "../../../store/useAestheticScales"
import {
	rowHighlight,
	type LegendHighlight,
} from "../../../store/useLegendHighlight"
import { clientToSvgLocal } from "../svgLocalPoint"
import type { HoverState, Mark } from "./types"

/** Group marks by connection-field value and draw one polyline per group.
 * Min 2-point groups only; points sorted by cx (by cy where the caller
 * orders the line along Y — see `along`); stroke resolves through the
 * shared `resolveConnectionStroke` chain (per-value override → line palette
 * → global stroke override → theme connection color, with the Line color
 * slot owning the color when configured).
 *
 * Each line can carry a per-group dash pattern. Non-solid dashes render
 * via TWO stacked polylines: an "alternate" (gap-filling) underlay drawn
 * solid in the alternate color, and the dashed top line drawn in the
 * usual line color. The visual result is alternating two-color dashes —
 * the user's stated requirement for distinguishing line groups beyond
 * color alone. */
/** Stroke props shared by a connection line whether it renders as a
 *  `<polyline>` (straight) or a `<path>` (smoothed) — see `renderLine`. */
type LineVisualProps = {
	fill?: "none"
	stroke?: string
	strokeWidth?: number
	strokeLinecap?: "round" | "butt" | "square"
	strokeLinejoin?: "round"
	strokeDasharray?: string
	opacity?: number
	/** `vc-line-hit`, on the invisible hover-hit overlay only — lets tests
	 *  (and any styling) tell hit strokes apart from visible lines. */
	className?: string
	/** Set on the invisible hover-hit overlay so its (transparent) stroke
	 *  still captures pointer events; visible lines never set this. */
	pointerEvents?: "stroke"
	onMouseMove?: (e: React.MouseEvent<SVGGraphicsElement>) => void
	onMouseEnter?: () => void
	onMouseLeave?: () => void
	/** The part this stroke paints (`partAttrs`), on a line drawn in the
	 *  Line's own color only — not the gap underlay or the hit overlay. */
	"data-vc-part"?: string
}

/** The mark closest (straight-line pixel distance) to a pointer position in
 *  the marks' own coordinate space; `null` when the position is unknown or
 *  the list is empty. Linear scan — a line's point count is small next to
 *  mousemove's cost, and nearest-by-distance isn't monotone in `cx`, so a
 *  binary search over the cx-sorted list wouldn't be exact anyway. */
export const nearestMark = (
	marks: readonly Mark[],
	local: [number, number] | null
): Mark | null => {
	if (!local) return null
	const [px, py] = local
	let best: Mark | null = null
	let bestD = Infinity
	for (const m of marks) {
		const d = (m.cx - px) ** 2 + (m.cy - py) ** 2
		if (d < bestD) {
			bestD = d
			best = m
		}
	}
	return best
}

export const renderConnectionLines = (
	marks: Mark[],
	encodings: Encodings,
	channelConfigs: ChannelConfigs,
	/** Each line's opacity, from the Line opacity target (absolute). Called
	 *  with the line's representative row — the same first-row convention as
	 *  its color and thickness — so "Vary by" a field gives each line its own
	 *  level; with no field mapped every line gets the one level. */
	lineOpacity: (row: Record<string, unknown>) => number,
	/** Line color slot scale (present only when "vary by" a field). */
	lineSlot: AestheticScales["colorSlots"]["line"],
	/** Theme default single color for lines — used in single-color mode or when
	 *  no per-value override / slot field applies (a real color, not the fill). */
	connectionColor: string,
	/** X scale + field type, for resolving the dash-range From/To values
	 *  ("Apply pattern to range") to pixel boundaries. */
	xScale: PositionScale,
	xType: FieldType,
	/** Active dataset — lets the "Draw order" setting rank the SERIES paint
	 *  order the same way it ranks overlapping points. */
	dataset: DatasetView | undefined,
	/** User-defined category order for the draw-order field (if any), so
	 *  series rank by legend order rather than alphabetically. */
	drawOrderLevels: readonly string[] | undefined,
	/** The hue field's type — picks the palette whose paired pattern inks
	 *  the dash-gap color resolves from (ordinal hue fields render from the
	 *  ordinal palette; see `inkPaletteForHue`). */
	hueType: FieldType | undefined,
	/** Cross-palette ink table (`AestheticScales.themeInkFallback`) so lines
	 *  colored with swatches borrowed from other theme palettes still find
	 *  their paired dash-gap ink. */
	themeInkFallback?: ThemeInkFallback,
	/** Tooltip hook: when provided, each line group gets an invisible wide
	 *  hit stroke. Pointing anywhere along it snaps the tooltip to the
	 *  NEAREST point of that same line (full-row tooltip, exactly as if the
	 *  marker itself were hovered), so the user doesn't have to land on a
	 *  marker — and a closer point on a different line never steals the
	 *  hover. Omitted = lines stay non-interactive (export/thumbnail
	 *  captures). */
	setHovered?: (h: HoverState | null) => void,
	/** Legend / mark-hover highlight. A line recedes with its series when
	 *  another one is hovered — fade only, since a line's color comes from
	 *  its own independent Line color slot (same reasoning as the stems). */
	highlight: LegendHighlight | null = null,
	/** Publish the hovered LINE's series to the highlight atom, so pointing
	 *  at a line highlights it exactly like pointing at one of its points.
	 *  On a line chart the line IS the mark the user aims for — the points
	 *  are often small or sampled away entirely. */
	publishHover?: (row: Record<string, unknown>) => void,
	/** Which marks actually DRAW a point (by mark `i`), from the "Show
	 *  points" sampling — `null` = every point draws. Only consulted when
	 *  `pointsOnly` is on. */
	markedIndices?: ReadonlySet<number> | null,
	/** Tooltips → "Show tooltips only at points". When on, the full-row
	 *  tooltip is reserved for the stretches of line where a point is
	 *  actually drawn; everywhere else the hover reports the line's
	 *  connection value alone (and nothing at all when that variable isn't
	 *  among the Fields shown). */
	pointsOnly = false,
	/** Line saturation / brightness (`slotModulationResolver("line", …)`),
	 *  applied to each line's resolved stroke off its representative row.
	 *  Omitted = no modulation. */
	modulateLine: (color: string, row: Record<string, unknown>) => string = (
		color
	) => color,
	/** The COLOR encoding's pre-modulation color for a row (null when hue is
	 *  unmapped). The dash-gap ink pairs on it, so gaps match the pattern
	 *  inks bars/areas draw for the same category — the line's own stroke
	 *  may come from the line palette / Line color slot instead. */
	hueColorFor: (row: Record<string, unknown>) => string | null = () => null,
	/** The axis each line runs along, with its scale and type: the points
	 *  join in order of their position on it, and "Apply pattern to range"
	 *  windows along it. Omitted = X (`xScale` / `xType`), left to right. Y
	 *  only where an interval band orders the line down a Y category axis
	 *  (`lineOrderAxis`), so the line and its band agree. */
	along?: { axis: "x" | "y"; scale: PositionScale; type: FieldType },
	/** A NUMBER on the line thickness's "Vary by"
	 *  (`AestheticScales.thickness.line`). */
	thicknessNumber?: NumericThickness | null
) => {
	const connectionField = encodings.connection?.field ?? null
	if (!connectionField) return null
	const cfg = {
		...DEFAULT_CONNECTION_CONFIG,
		...channelConfigs.connection,
	}
	const orderAxis = along?.axis ?? "x"
	const positionOf = (m: Mark): number => (orderAxis === "x" ? m.cx : m.cy)
	// "Apply pattern to range": resolve From/To to pixel boundaries once —
	// raw axis values parsed like value-mode annotation coordinates. A value
	// that doesn't parse = unbounded on that side; neither parsing = the
	// range is inert (dash the whole line, same as off).
	const dashRange = cfg.dashRange
	const rangeScale = along?.scale ?? xScale
	const rangeType = along?.type ?? xType
	const rangeBoundaryPx = (v: number | string | null): number | null =>
		v === null || v === "" ? null : applyPositionScale(rangeScale, v, rangeType)
	const rangeMinPx = dashRange?.enabled ? rangeBoundaryPx(dashRange.min) : null
	const rangeMaxPx = dashRange?.enabled ? rangeBoundaryPx(dashRange.max) : null
	const rangeActive =
		dashRange?.enabled === true && (rangeMinPx !== null || rangeMaxPx !== null)
	// Per-line thickness overrides (keyed by the Vary-by field's value off the
	// series' representative row, else by connection group value). Empty /
	// absent → every line uses the single `cfg.thickness`, byte-identical to
	// before. Resolved per group inside the flatMap below.
	const thicknessByValue = cfg.thicknessByValue
	// Pattern encoding on line charts drives the LINE DASH STYLE. When the
	// pattern field varies WITHIN a connection group (e.g. a known-vs-
	// projected column on a series that spans both), the polyline splits
	// into runs of constant pattern value and each run renders with its own
	// category's dash — see `splitIntoValueRuns`. Point-fill patterns are
	// tracked SEPARATELY in `pattern.overrides` and resolved in the point
	// render loop; the two effects don't share storage.
	const patternField = encodings.pattern?.field ?? null
	const patternValues = patternField
		? uniqueValues(
				marks.map((m) => m.row[patternField]),
				{ skipBlank: false }
			)
		: []
	// The panel's gap swatches key the gap colors by HUE value (the color
	// encoding's categories); each line samples its hue value from its first
	// row. The connection-group key is tried second for saved visuals keyed
	// the old way.
	const hueField = encodings.hue?.field ?? null
	// The Line's style — cap, smoothing, dash, gap color — by the rules every
	// chart's line shares (`lib/lineStyle`).
	const line = resolveLineStyle({
		channelConfigs,
		patternField,
		patternDomain: patternValues,
		hueField,
		hueType,
		themeInkFallback,
	})
	// "square" and "tick" end flush at the data position; "tick" then adds a
	// perpendicular mark centered on each open end (`withTicks` below).
	const strokeCap = line.cap
	const tickCap = line.tickCap
	// Line smoothing: 0 (default) keeps the plain straight-segment <polyline>
	// so existing visuals + tests render byte-identically; > 0 swaps in a
	// cardinal-spline <path> through the same points. `renderLine` picks the
	// right element so every solid/dashed/range branch below stays uniform.
	const smoothing = line.smoothing
	const renderLine = (
		key: string,
		points: Array<{ x: number; y: number }>,
		props: LineVisualProps
	): React.ReactElement =>
		smoothing > 0 ? (
			<path key={key} d={buildLinePath(points, smoothing)} {...props} />
		) : (
			<polyline
				key={key}
				points={points.map((p) => `${p.x},${p.y}`).join(" ")}
				{...props}
			/>
		)
	const lineColors = cfg.lineColors
	// A line's own stored dash (legacy data, no control writes it), keyed by
	// its connection value.
	const dashPatterns = cfg.dashPatterns ?? {}
	// Whether dash gaps get the alternate-color underlay (connected
	// two-color line) or stay empty (truly dashed).
	const gapFill = line.gapFill
	const groups = new Map<string, Mark[]>()
	marks.forEach((m) => {
		const raw = m.row[connectionField]
		if (raw === undefined || raw === null) return
		const key = String(raw)
		if (key === "") return
		const list = groups.get(key) ?? []
		list.push(m)
		groups.set(key, list)
	})
	// Line-palette index by the group's position in encounter order —
	// counted over ALL groups (including <2-point ones the filter below
	// drops) so a group keeps its palette color as points come and go.
	// Mirrors RadarPlot's groupIdx counting.
	const groupKeys = [...groups.keys()]
	// Series paint order. Palette indices count over `groupKeys` (encounter
	// order) so a line keeps its color regardless of paint order, but WHICH
	// line draws on top follows the Aesthetics "Draw order" setting — ranking
	// each series by its representative row (its connection value and any
	// field constant within the series). Later in the array = painted last =
	// on top, matching the point-mark sort. No setting → encounter order.
	const orderedEntries = sortByDrawOrder(
		[...groups.entries()],
		([, groupMarks]) => groupMarks[0]?.row ?? {},
		channelConfigs.drawOrder,
		dataset,
		drawOrderLevels
	)
	// Invisible hover-hit overlays, one per line group. Collected during the
	// same pass that builds the visible segments and appended AFTER all of
	// them (in the same paint order), so at a crossing the hover goes to the
	// line drawn on top — and the visible strokes never sit above a hit line
	// to swallow its events. Points render in a later <g>, so hovering a
	// marker directly still wins.
	const hitLines: React.ReactElement[] = []
	const lines = orderedEntries
		.filter(([, groupMarks]) => groupMarks.length >= 2)
		.flatMap(([groupValue, groupMarks]) => {
			const sorted = [...groupMarks].sort((a, b) => positionOf(a) - positionOf(b))
			const ptObjs = sorted.map((m) => ({ x: m.cx, y: m.cy }))
			const lineThickness = resolveConnectionThickness({
				groupKey: groupValue,
				thickness: cfg.thickness,
				byValue: thicknessByValue,
				// "Vary by" a non-connection field resolves off the series'
				// representative row — the same first-row convention the line
				// color slot (`slotRow` below) uses.
				field: cfg.thicknessField ?? null,
				row: sorted[0]?.row ?? { [connectionField]: groupValue },
				numeric: thicknessNumber,
			})
			if (setHovered) {
				// Fallback tooltip fields, used only when the pointer can't be
				// mapped into the line's coordinate space (no screen CTM — test
				// DOMs): the connection value plus every dataset field whose
				// value is constant across the series. Per-point fields (x/y)
				// vary, so they drop out — a line spans many rows and showing one
				// arbitrary row would mislead. Computed lazily and cached.
				let cachedFields: HoverState["fields"] = undefined
				/** The line's identity alone — what a bare stretch of line
				 * reports under "Show tooltips only at points". Paired with
				 * `seriesOnly` so the tooltip renders NOTHING when this one
				 * field isn't among the Fields shown. */
				const seriesHover = (
					e: React.MouseEvent<SVGGraphicsElement>
				): HoverState => ({
					i: null,
					row: sorted[0]?.row ?? {},
					clientX: e.clientX,
					clientY: e.clientY,
					fields: [{ name: connectionField, value: groupValue }],
					seriesOnly: true,
				})
				const tooltipFields = (): NonNullable<HoverState["fields"]> => {
					if (cachedFields) return cachedFields
					const rows = sorted.map((m) => m.row)
					const constant = (dataset?.fields ?? [])
						.map((f) => ({ name: f.name, value: rows[0]?.[f.name] }))
						.filter(
							({ name, value }) =>
								value !== undefined &&
								value !== null &&
								value !== "" &&
								rows.every((r) => r[name] === value)
						)
					cachedFields = constant.some((f) => f.name === connectionField)
						? constant
						: [{ name: connectionField, value: groupValue }, ...constant]
					return cachedFields
				}
				hitLines.push(
					renderLine(`conn-${groupValue}-hit`, ptObjs, {
						className: "vc-line-hit",
						fill: "none",
						stroke: "transparent",
						// Generous hit target — a 1–2px stroke is unhoverable.
						strokeWidth: Math.max(lineThickness + 8, 12),
						strokeLinecap: strokeCap,
						strokeLinejoin: "round",
						pointerEvents: "stroke",
						// The highlight publishes ONCE on enter; the tooltip
						// tracks the pointer on move (below).
						onMouseEnter: () => publishHover?.(sorted[0]?.row ?? {}),
						// mousemove (not enter) so the snap re-evaluates as the
						// pointer travels along the line instead of sticking at
						// the entry point. The search is restricted to THIS line's
						// points: the line under the pointer is the series the user
						// is reading, so its nearest point wins even when a point
						// on a neighboring line is geometrically closer.
						onMouseMove: (e) => {
							const nearest = nearestMark(
								sorted,
								clientToSvgLocal(e.currentTarget, e.clientX, e.clientY)
							)
							// "Only at points": the snap target has to be a point
							// the user can SEE. The nearest point of this line is
							// where the pointer is reading from, so when that point
							// was sampled away the pointer is over bare line.
							if (
								pointsOnly &&
								nearest &&
								markedIndices &&
								!markedIndices.has(nearest.i)
							) {
								setHovered(seriesHover(e))
								return
							}
							setHovered(
								nearest
									? {
											i: nearest.i,
											row: nearest.row,
											clientX: e.clientX,
											clientY: e.clientY,
										}
									: // No screen CTM (test DOMs): the pointer can't be
										// placed along the line, so this is a line-level
										// hover either way.
										pointsOnly
										? seriesHover(e)
										: {
												i: null,
												row: sorted[0]?.row ?? {},
												clientX: e.clientX,
												clientY: e.clientY,
												fields: tooltipFields(),
											}
							)
						},
						onMouseLeave: () => setHovered(null),
					})
				)
			}
			// Line color: the shared connection-stroke chain. The Line color
			// slot owns it when configured — "vary by" a field runs the scale
			// per group, "single color" returns the slot's color. The legacy
			// fallback chain runs per-value override → theme line palette →
			// global stroke override → theme connection color (a real single
			// color, NOT the point fill).
			const slotRow = sorted[0]?.row ?? { [connectionField]: groupValue }
			const seriesOpacity = lineOpacity(slotRow)
			const strokeAt = (row: Record<string, unknown>, rows: ReadonlyArray<Record<string, unknown>>) =>
				resolveConnectionStroke({
					groupKey: groupValue,
					lineColors,
					linePalette: cfg.linePalette ?? null,
					paletteIdx: groupKeys.indexOf(groupValue),
					strokeColor: cfg.strokeColor ?? null,
					fallback: connectionColor,
					lineSlotCfg: channelConfigs.colorSlots?.line,
					lineSlot,
					slotRow: row,
					slotRows: rows,
				})
			// `{Variable}` line-color rules test every row the line joins.
			const baseStroke = strokeAt(slotRow, sorted.map((m) => m.row))
			const seriesStroke = modulateLine(baseStroke, slotRow)
			// A line colored by a NUMBER that changes along it (Nancy,
			// 2026-12-10: "a gradient"): the stroke runs along the line's axis
			// through each point's own color, so every branch below — dashes,
			// ranges, pattern runs, end ticks — inherits it. A line whose
			// points share one color stays solid.
			const along = ((): { def: React.ReactElement; stroke: string } | null => {
				if (!channelConfigs.colorSlots?.line?.field || lineSlot?.field.type !== "quantitative") return null
				const first = sorted[0]
				const last = sorted[sorted.length - 1]
				if (!first || !last) return null
				const colors = sorted.map((m) => modulateLine(strokeAt(m.row, [m.row]), m.row))
				const lo = positionOf(first)
				const hi = positionOf(last)
				if (!(hi > lo) || new Set(colors).size < 2) return null
				const id = `vc-line-along-${fnv1a(`${groupValue}|${orderAxis}|${lo}|${hi}|${colors.join(",")}`)}`
				return {
					stroke: `url(#${id})`,
					def: (
						<defs key={`conn-${groupValue}-along`}>
							<linearGradient
								id={id}
								gradientUnits="userSpaceOnUse"
								x1={orderAxis === "x" ? lo : 0}
								x2={orderAxis === "x" ? hi : 0}
								y1={orderAxis === "y" ? lo : 0}
								y2={orderAxis === "y" ? hi : 0}
							>
								{sorted.map((m, i) => (
									<stop key={m.i} offset={(positionOf(m) - lo) / (hi - lo)} stopColor={colors[i]} />
								))}
							</linearGradient>
						</defs>
					),
				}
			})()
			const stroke = along?.stroke ?? seriesStroke
			const withAlong = (els: React.ReactElement[]): React.ReactElement[] => (along ? [along.def, ...els] : els)
			// Dash-gap ink key: the color encoding's pre-modulation color for
			// this series (first-row convention, like the stroke).
			const gapHueColor = hueField ? hueColorFor(slotRow) : null
			// Legend / mark-hover highlight for this SERIES, resolved off its
			// representative row — the same first-row convention `stroke` and
			// the dash-gap hue sampling already use (the hovered field is a
			// series-level attribute in practice). The matched line takes the
			// same treatment as its points: recolored to the highlight fill,
			// outlined-and-thickened when outline is on, and faded when it's
			// another series. Mirrors AreaPlot's `effStroke` / `effThickness`
			// so a line and an area edge highlight identically.
			const mh = rowHighlight(
				highlight,
				sorted[0]?.row ?? { [connectionField]: groupValue }
			)
			const effStroke = mh.outline ?? mh.fill ?? stroke
			const effThickness = mh.outline
				? Math.max(lineThickness, mh.outlineWidth)
				: lineThickness
			// Folded into the shared `lineProps` so every branch below —
			// solid, dashed, the gap-fill underlay, per-pattern runs, range
			// segments — inherits it, and nothing changes when nothing is
			// hovered.
			const lineProps = {
				fill: "none",
				strokeWidth: effThickness,
				strokeLinecap: strokeCap,
				strokeLinejoin: "round",
				opacity: seriesOpacity * mh.opacityMul,
			} as const
			// "Tick" line cap: one perpendicular <line> centered on each open
			// end of the whole polyline (NOT per dash run / range segment —
			// those are interior joins), in the line's own stroke, thickness
			// and highlight treatment, drawn flush-ended so the T is crisp.
			const withTicks = (els: React.ReactElement[]): React.ReactElement[] => {
				if (!tickCap || els.length === 0) return els
				const len = resolveLineEndTickLength(cfg, effThickness)
				return [
					...els,
					...lineEndTicks(ptObjs, len).map((t, i) => (
						<line
							// eslint-disable-next-line react/no-array-index-key -- at most two ticks per line (first / last end); index is stable per render
							key={`conn-${groupValue}-tick-${i}`}
							/* `vc-line-end-tick` is a marker for tests / user CSS,
							   not styling — there is deliberately no CSS rule. */
							className="vc-line-end-tick"
							{...partAttrs("line")}
							x1={t.x1}
							y1={t.y1}
							x2={t.x2}
							y2={t.y2}
							stroke={effStroke}
							strokeWidth={effThickness}
							strokeLinecap="butt"
							opacity={seriesOpacity * mh.opacityMul}
							pointerEvents="none"
						/>
					)),
				]
			}
			// One segment of this group's line. Solid: a single polyline.
			// Non-solid: a dashed top line, stacked on an underlay (the
			// palette-paired gap color, solid, same thickness) when `gapFill`
			// is on so the gaps between dashes show as the paired color and
			// the line reads as one connected two-color line; with `gapFill`
			// off the gaps stay empty (truly dashed). `blank` = the segment is
			// ALL gap: no top line at all, just the underlay when `gapFill` is
			// on (nothing otherwise) — the range window's "Blank" pick.
			const renderSegment = (
				keyBase: string,
				pts: Array<{ x: number; y: number }>,
				dashArray: string | null,
				patternValue: string | null = null,
				blank = false
			): React.ReactElement[] => {
				if (pts.length < 2) return []
				if (dashArray === null && !blank) {
					return [renderLine(keyBase, pts, { stroke: effStroke, ...lineProps, ...partAttrs("line") })]
				}
				const els: React.ReactElement[] = []
				if (gapFill) {
					const hueValueRaw = hueField ? sorted[0]?.row[hueField] : null
					els.push(
						renderLine(`${keyBase}-bg`, pts, {
							stroke: line.gapColor({
								// Pair on PRE-modulation colors (hue first, then the
								// stroke) so the palette ink lookup can hit.
								overrideKeys: [
									hueValueRaw === null || hueValueRaw === undefined
										? null
										: String(hueValueRaw),
									groupValue,
								],
								patternValue,
								hueColor: gapHueColor,
								lineColor: baseStroke,
							}),
							...lineProps,
						})
					)
				}
				if (dashArray !== null) {
					els.push(
						renderLine(keyBase, pts, {
							stroke: effStroke,
							strokeDasharray: dashArray,
							...lineProps,
							...partAttrs("line"),
						})
					)
				}
				return els
			}
			// Pattern encoding mapped: split the line into runs of constant
			// pattern value; each run renders with its category's dash.
			// Dash precedence per run: per-line override (legacy data, no UI,
			// kept for back-compat) > Pattern encoding (custom dasharray >
			// swatch override > DASH_CYCLE auto-cycle) > global default.
			// "Apply pattern to range" is IGNORED here — the pattern variable
			// already says where each dash applies, and the two windows would
			// conflict (the panel hides the range rows in this state too).
			if (patternField) {
				const runs = splitIntoValueRuns(sorted, (m) => {
					const raw = m.row[patternField]
					return raw === undefined || raw === null ? null : String(raw)
				})
				return withAlong(withTicks(runs.flatMap((run, ri) => {
					const { dashArray } = line.dashFor({
						patternValue: run.value,
						override: dashPatterns[groupValue],
					})
					return renderSegment(
						runs.length === 1
							? `conn-${groupValue}`
							: `conn-${groupValue}-r${ri}`,
						run.items.map((m) => ({ x: m.cx, y: m.cy })),
						dashArray,
						run.value
					)
				})))
			}
			// No pattern encoding: one dash for the whole line (per-line
			// override > global default, custom dasharray included).
			const { dashArray, blank } = line.dashFor({
				patternValue: null,
				override: dashPatterns[groupValue],
			})
			// "Apply pattern to range": dash only within [From, To] — the
			// parts outside render solid (known vs forecast). Boundary
			// points are interpolated so the segments meet exactly; the
			// alternate-color underlay only backs the dashed segment. A
			// "Blank" pick draws no line inside the window at all — a true
			// gap, or the gap-color underlay alone when `gapFill` is on.
			if ((dashArray !== null || blank) && rangeActive) {
				const segs = splitPolylineAtRange(
					sorted.map((m) => ({ x: m.cx, y: m.cy })),
					rangeMinPx,
					rangeMaxPx,
					orderAxis
				)
				return withAlong(withTicks([
					...renderSegment(`conn-${groupValue}-pre`, segs.before, null),
					...renderSegment(`conn-${groupValue}-post`, segs.after, null),
					...renderSegment(
						`conn-${groupValue}-in`,
						segs.inside,
						dashArray,
						null,
						blank
					),
				]))
			}
			return withAlong(withTicks(renderSegment(`conn-${groupValue}`, ptObjs, dashArray)))
		})
	return (
		<g>
			{lines}
			{hitLines}
		</g>
	)
}

/** Draw a per-point stem from each mark to an axis line — the primitive
 *  behind lollipop charts. This is a DERIVED per-point mark, not the
 *  connection-group polyline: it needs no connection field and ignores
 *  grouping. The stem lands on the axis line itself (the plot-area edge),
 *  so it reads as a lollipop regardless of whether the value axis starts
 *  at zero — or, in the custom modes, on a user-typed data-value line
 *  (`axisStemCustomX` / `axisStemCustomY`) that needn't be an axis at
 *  all. Stem color matches each point's fill; thickness reuses the
 *  connection `thickness`. Rendered before the points so dots sit on top. */
export const renderAxisStems = (
	marks: Mark[],
	channelConfigs: ChannelConfigs,
	xScale: PositionScale,
	yScale: PositionScale,
	stemSlot: AestheticScales["colorSlots"]["stem"],
	stemSlotCfg: ColorSlotConfig | undefined,
	/** Per-row stem opacity from the Stem opacity slot. */
	stemOpacity: (row: Record<string, unknown>) => number,
	/** Theme default single color for stems (used when the slot is in
	 *  single-color mode or unconfigured) — a real color, not the point fill. */
	connectionColor: string,
	/** Legend / mark-hover highlight. A stem is part of its point's mark, so
	 *  it takes the same treatment: recolored with the point when recolor is
	 *  on, thickened when outline is on, faded when another series is
	 *  hovered. A recolored dot on an un-recolored stem reads as a bug. */
	highlight: LegendHighlight | null = null,
	/** The stems' own Saturation / Brightness, applied to their color. */
	shade: (color: string, row: Record<string, unknown>) => string = (color) => color
) => {
	const cfg = { ...DEFAULT_CONNECTION_CONFIG, ...channelConfigs.connection }
	const stem = cfg.axisStem ?? "none"
	if (stem === "none") return null
	// The stems' own thickness; the line's until one is set.
	const thickness = cfg.stemThickness ?? cfg.thickness
	// The axis line sits at the plot-area edge: the x-axis along the bottom
	// (largest y pixel), the y-axis along the left (smallest x pixel).
	// Reading the edge off the scale's range keeps us agnostic to range
	// direction (the y-scale's range is inverted top-to-bottom).
	const baselineY = max(yScale.range()) as number
	const baselineX = min(xScale.range()) as number
	// Custom-threshold stems land on a DATA value instead of the plot edge —
	// e.g. stems from y = 1 on a ratio chart whose axis still sits at 0. The
	// typed value runs through the position scale as a quantitative; the
	// landing pixel clamps to the plot area so an off-domain threshold can't
	// draw past the panel. A value the scale can't place (categorical axis)
	// falls back to the edge, matching the plain axis-stem look.
	const clampToRange = (px: number, range: number[]): number =>
		Math.min(Math.max(px, min(range) as number), max(range) as number)
	const customPx = (scale: PositionScale, value: number | null): number | null => {
		const px = applyPositionScale(scale, value ?? 0, "quantitative")
		return px !== null && Number.isFinite(px)
			? clampToRange(px, scale.range() as number[])
			: null
	}
	const customY =
		stem === "custom-y" ? customPx(yScale, cfg.axisStemCustomY ?? null) : null
	const customX =
		stem === "custom-x" ? customPx(xScale, cfg.axisStemCustomX ?? null) : null
	// Stem color comes from the Color → Stem slot (single color or a field
	// through a palette). With no slot configured, stems draw the theme
	// connection color — a real single color matching the swatch — NOT the
	// point fill.
	const colorFor = (m: Mark): string =>
		shade(
			stemSlotCfg
				? resolveSlotColor(stemSlot, stemSlotCfg, m.row, connectionColor)
				: connectionColor,
			m.row
		)
	const stems = marks.map((m) => {
		// Vertical stems (to a horizontal line): x-axis edge or custom y.
		// Horizontal stems (to a vertical line): y-axis edge or custom x.
		const [x2, y2] =
			stem === "x-axis" || stem === "custom-y"
				? [m.cx, customY ?? baselineY]
				: [customX ?? baselineX, m.cy]
		const mh = rowHighlight(highlight, m.row)
		return (
			<line
				key={`stem-${m.i}`}
				/* `vc-axis-stem` is a marker for tests / user CSS, not styling —
				   there is deliberately no CSS rule for it. */
				className="vc-axis-stem"
				{...partAttrs("stem")}
				x1={m.cx}
				y1={m.cy}
				x2={x2}
				y2={y2}
				stroke={mh.outline ?? mh.fill ?? colorFor(m)}
				strokeWidth={
					mh.outline ? Math.max(thickness, mh.outlineWidth) : thickness
				}
				strokeLinecap="round"
				opacity={stemOpacity(m.row) * mh.opacityMul}
			/>
		)
	})
	return <g>{stems}</g>
}
