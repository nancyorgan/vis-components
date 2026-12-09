/** The Pattern menu's sections: which parts of a chart it styles, what each
 *  is titled, and in what order — decided here, once, like the other menus'
 *  sections in `lib/markParts`. The panel renders what this returns.
 *
 *  Pattern is the one menu whose meaning depends on the chart: a fill
 *  pattern on marks that are bodies, a dash on a line, both on a line with
 *  points. Pure: no store, no React. */

import { intervalDrawsFill, intervalDrawsLine, intervalKeepsPoints } from "./intervals"
import {
	drawnParts,
	inPartOrder,
	isLayered,
	ownParts,
	type PartId,
	type PartsContext,
} from "./markParts"
import { LINE_TITLE, markPartTitles, partTitle } from "./markPartTitles"
import { regressionOn } from "./partTargets"
import { resolveSegmentPatternContext, type SegmentPatternContext } from "./segmentPattern"

/** How the Pattern menu reads the chart — what a "pattern" IS there:
 *  - `fill`: no line drawn. Pattern is the marks' fill pattern (bars,
 *    slices, points, an area with no Connection).
 *  - `compound`: a line with points on it. Pattern drives both the Line's
 *    dash and the fill of the marks, each in its own section.
 *  - `dashOnly`: a line with its points hidden ("Show points: No points").
 *    Pattern is the Line's dash; only bodies are left to fill.
 *  - `segmentDash`: thin line segments (Length on a scatter, no
 *    Connection). Pattern is the segments' dash. */
export type PatternMode = "fill" | "compound" | "dashOnly" | "segmentDash"

/** One part the Pattern menu styles. */
export type PatternSection = {
	part: PartId
	/** What its picks are:
	 *  - `fill`: the fill pattern of the marks themselves (the Pattern
	 *    encoding's own picks) — on an area chart, the body's;
	 *  - `lineDash`: the Line's dash, with its range and gap fill;
	 *  - `segmentDash`: the dash of thin line segments;
	 *  - `pointOutlineDash`: the dash of the ring around a radar's points;
	 *  - `polygonFill`, `areaPointFill`, `intervalFill`, `violinFill`: a
	 *    second filled part with picks of its own (`pattern.polygon*` /
	 *    `areaPoint*` / `interval*` / `violin*`);
	 *  - `intervalLineDash`: the intervals' strokes' dash, with its own
	 *    "Vary by" (`pattern.intervalLine*`);
	 *  - `regressionDash`: the regression line's dash. */
	kind:
		| "fill"
		| "lineDash"
		| "segmentDash"
		| "pointOutlineDash"
		| "polygonFill"
		| "areaPointFill"
		| "intervalFill"
		| "intervalLineDash"
		| "violinFill"
		| "regressionDash"
	title: string
	/** The section sits under its title. False where it is the menu's one
	 *  kind of control and is listed bare, with no header. */
	titled: boolean
}

/** The Pattern menu for a chart: how it reads Pattern, and its sections in
 *  the order it shows them. */
export type PatternMenu = {
	mode: PatternMode
	sections: PatternSection[]
	/** The segments' pattern state, while line segments draw and no line
	 *  owns the dash (the "Segments" toggle: dash or fill); else null. */
	segments: SegmentPatternContext | null
}

/** The points on a chart whose marks are not points (an area chart's), and
 *  the ring around a radar's. */
const POINT_FILL_TITLE = partTitle("point", "fill")
const POINT_OUTLINE_TITLE = partTitle("point", "outline")
const POLYGON_FILL_TITLE = "Polygon fill"
const VIOLIN_FILL_TITLE = "Violin / box fill"
const INTERVAL_FILL_TITLE = "Interval fill"
const INTERVAL_LINE_TITLE = "Interval line"
const REGRESSION_LINE_TITLE = "Regression line"

/** The Pattern menu's sections. The panel renders what this returns; like
 *  the other menus' `*Sections`, it is the one place that decides which
 *  parts the menu offers for a chart and what each is titled.
 *
 *  `patternMapped`: a variable drives Pattern — a field on the Pattern row,
 *  or a hierarchy's derived source. It changes which form the menu takes
 *  (per-category rows), never which parts it styles.
 *
 *  The sections are in `PART_ORDER`, like every menu's. */
export const patternMenu = (ctx: PartsContext, patternMapped: boolean): PatternMenu => {
	const { modeDef, encodings, configs } = ctx
	const { canvas } = modeDef
	const titles = markPartTitles(modeDef, configs, encodings)
	const own = ownParts(modeDef)
	const layered = isLayered(modeDef)
	// Intervals drawn as a Box hide the marks — points or segments — and
	// draw a box per row in their place (each box's median line stands in
	// for them), and with nothing on the measure axis the intervals draw
	// alone (a Segment's ends aside): the marks' own fill or dash picks have
	// nothing to pattern, and the bodies take the Interval fill's.
	const marksHidden = ctx.interval !== null && !intervalKeepsPoints(ctx.interval)
	// Connection draws a line except where it is a KEY — a map's region
	// join, a tree's parent, a flow's source. There the marks take fill
	// patterns only. (Nor while the intervals draw alone: a line joins the
	// marks.)
	const lineDrawn =
		!!encodings.connection?.field &&
		!(canvas.coordFamily === "geo" || canvas.connectionRole === "key") &&
		!marksHidden
	const pointsHidden = (configs.connection?.pointSampling ?? "all") === "none"
	// With a line drawn the line owns the dash; segments are asked about
	// only without one (and only while they draw).
	const segments =
		lineDrawn || marksHidden
			? null
			: resolveSegmentPatternContext({
					lengthRole: canvas.lengthRole,
					encodings,
					channelConfigs: configs,
					patternMapped,
				})
	const mode: PatternMode =
		segments?.mode === "dash"
			? "segmentDash"
			: !lineDrawn
				? "fill"
				: pointsHidden
					? "dashOnly"
					: "compound"

	const isPolygon = canvas.connectionRole === "polygon"
	// A filled radar's polygons have a body to pattern, apart from their
	// points.
	const polygonFilled = isPolygon && lineDrawn && configs.connection?.fillPolygon === true
	// An area chart's body is what the base fill picks pattern; an unfilled
	// area has none (`drawnParts().body`). Its points, while they draw, are a
	// part of their own.
	const parts = drawnParts(ctx)
	const areaFilled = layered && parts.body
	const areaPoints = layered && lineDrawn && !pointsHidden
	// The violin / box body: listed exactly when the chart draws the
	// computed overlay — the one gate every Violin / box item shares
	// (`violinOverlayDrawn`, through `drawnParts`). A switch left on where
	// nothing draws it (a bar chart, the category axis) lists nothing, and
	// neither does an interval Box: its body is the Interval fill.
	const violin = parts.violin
	// A Segment's ends drawn alone (nothing on the measure axis) take no
	// pattern tile: the marks' own picks have nothing to fill.
	const endsOnly = parts.endsOnly
	// The intervals' bodies — a band, bars, boxes — whatever they draw as,
	// with picks of their own.
	const intervalFill = intervalDrawsFill(ctx.interval?.drawAs)
	// The intervals' strokes — every Draw as but a band — take a dash of
	// their own.
	const intervalLine = intervalDrawsLine(ctx.interval?.drawAs)
	const baseFillTitle = layered ? partTitle("area", "fill") : titles.fill

	const out: PatternSection[] = []
	const add = (
		part: PartId,
		kind: PatternSection["kind"],
		title: string,
		titled = true
	): void => {
		out.push({ part, kind, title, titled })
	}
	/** The parts with picks of their own beside the marks' — the bodies and
	 *  the intervals' strokes — in the menus' order (`inPartOrder` sorts them
	 *  among the rest). */
	const addBodies = (): void => {
		if (intervalFill) add("intervalFill", "intervalFill", INTERVAL_FILL_TITLE)
		if (intervalLine) add("intervalLine", "intervalLineDash", INTERVAL_LINE_TITLE)
		if (violin) add("violinFill", "violinFill", VIOLIN_FILL_TITLE)
	}
	switch (mode) {
		case "compound":
			add("line", "lineDash", LINE_TITLE)
			if (!layered || areaFilled) add(own.fill, "fill", baseFillTitle)
			if (isPolygon) add("pointOutline", "pointOutlineDash", POINT_OUTLINE_TITLE)
			if (polygonFilled) add("body", "polygonFill", POLYGON_FILL_TITLE)
			if (areaPoints) add("pointFill", "areaPointFill", POINT_FILL_TITLE)
			addBodies()
			break
		case "dashOnly":
			// One kind of control once a variable is mapped (a dash per
			// category), so the list goes bare.
			add("line", "lineDash", LINE_TITLE, !patternMapped)
			if (polygonFilled) add("body", "polygonFill", POLYGON_FILL_TITLE)
			// No points, but a filled area still has a body to pattern.
			if (areaFilled) add("body", "fill", baseFillTitle)
			addBodies()
			break
		case "segmentDash":
			add(own.fill, "segmentDash", titles.fill, false)
			addBodies()
			break
		case "fill":
			// Beside the Interval fill, the Interval line or the Violin / box
			// fill the marks' own picks get a header too, so they read as
			// peers; alone they are listed bare.
			if (!marksHidden && !endsOnly)
				add(own.fill, "fill", titles.fill, violin || intervalFill || intervalLine)
			addBodies()
			break
	}
	// The regression line's dash, where the other menus list the line.
	if (canvas.statOverlays && regressionOn(configs))
		add("regressionLine", "regressionDash", REGRESSION_LINE_TITLE)
	return { mode, sections: inPartOrder(out), segments }
}
