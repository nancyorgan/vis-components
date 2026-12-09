import {
	chordDirected,
	ribbon,
	type Chord,
	type ChordGroup,
	type ChordSubgroup,
} from "d3-chord"
import { arc } from "d3-shape"

import { flowEdgeKey, type FlowEdge } from "../../lib/buildFlowGraph"
import {
	DEFAULT_SPINE_CONFIG,
	DEFAULT_TICKMARK_CONFIG,
} from "../../lib/channelConfig"
import { resolveTickFontSizePx } from "../../lib/fontUnit"
import type { ChartRendererBaseProps } from "../../lib/chartRendererProps"
import {
	chordAxisStep,
	chordAxisTicks,
	chordTickFormatter,
	type ChordAxisTick,
} from "../../lib/chordAxis"
import { fontStyleAttrs } from "../../lib/labelsConfig"
import { partAttrs } from "../../lib/legend/partTags"
import { chordAxisConfigFromTheme } from "../../lib/themeConfig"
import {} from "../../store/atoms"
import { useCurrentTheme } from "../../store/useCurrentTheme"

import { DataLabelsLayer, type DataLabelAnchor } from "./DataLabelsLayer"
import { Plot, type PlotContext } from "./Plot"
import { useFlowScaffold } from "./useFlowScaffold"
import { hierarchyLabelWidth } from "./useHierarchyScaffold"

type ChordPlotProps = ChartRendererBaseProps

/** Radial thickness of the node group arcs, the ring's angular padding
 * between groups (radians), and the smallest share of its room the ring
 * gives up to node labels (it shrinks to fit them, but never below this). */
const ARC_THICKNESS = 12
const PAD_ANGLE = 0.02
const MIN_RING_SHARE = 0.5

/** Gap between the ring (or the tick marks' outer end) and the text that
 * follows it — tick labels sit this far past the marks, node labels this far
 * past whatever is outermost. */
const TEXT_GAP = 4

/** SVG arc along a circle of radius `r` from chord-angle `a0` to `a1`
 * (radians, 0 at 12 o'clock, clockwise) — the axis "spine" drawn along a
 * group's outer edge. Chord angles increase clockwise on screen, so the
 * sweep flag is 1. */
const spineArcPath = (r: number, a0: number, a1: number): string => {
	const x0 = Math.sin(a0) * r
	const y0 = -Math.cos(a0) * r
	const x1 = Math.sin(a1) * r
	const y1 = -Math.cos(a1) * r
	const large = a1 - a0 > Math.PI ? 1 : 0
	return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`
}

/**
 * Chord renderer: the flow encoding signature rendered as a ring of node
 * arcs joined by ribbons (d3 `chordDirected` — each directed flow keeps
 * its own ribbon, where plain `chord()` would merge the two directions
 * of a node pair). Cycles and self-loops render natively — the FULL edge
 * list draws, no cycle-breaking (that's sankey-only). Ribbons take their
 * SOURCE node's color. Graph building, node/edge styling, and tooltips
 * come from `useFlowScaffold`; canvas traits stay cartesian — the
 * renderer owns its own polar geometry, like the sunburst renderer does.
 */
export const ChordPlot = (props: ChordPlotProps = {}) => {
	const scaffold = useFlowScaffold(props)
	const {
		nodes,
		edges,
		tickFont,
		labelFontSizePx,
	} = scaffold

	// The ring's value axis (Connection panel → Show axis, chord only).
	// Tickmark / spine pieces seed from the THEME the same way the x / y
	// axes do (`chordAxisConfigFromTheme` is also the panel's fallback, so
	// what draws and what the panel displays can't drift); unset tick-label
	// fields inherit the base text font.
	const theme = useCurrentTheme()
	const axisCfg = {
		...chordAxisConfigFromTheme(theme),
		...scaffold.channelConfigs.connection?.chordAxis,
	}
	const axisOn = axisCfg.enabled
	const axisTickmarks = axisCfg.tickmarks ?? DEFAULT_TICKMARK_CONFIG
	const axisSpine = axisCfg.spine ?? DEFAULT_SPINE_CONFIG
	const axisLabelFont = {
		family: axisCfg.tickLabelFont?.family ?? tickFont.family,
		size: resolveTickFontSizePx(axisCfg.tickLabelFont?.size, tickFont.size),
		color: axisCfg.tickLabelFont?.color ?? tickFont.color,
		...fontStyleAttrs({
			weight: axisCfg.tickLabelFont?.weight ?? tickFont.weight,
			italic: axisCfg.tickLabelFont?.italic ?? tickFont.italic,
			underline: axisCfg.tickLabelFont?.underline ?? tickFont.underline,
		}),
	}

	if (!scaffold.ready) return null

	const marksBody = (ctx: PlotContext) => {
		const { inner } = ctx
		const w = Math.max(inner.x1 - inner.x0, 1)
		const h = Math.max(inner.y1 - inner.y0, 1)
		const cx = inner.x0 + w / 2
		const cy = inner.y0 + h / 2

		// Square flow matrix over the node union — one cell per directed
		// pair, self-loops on the diagonal. Negative weights clamp to 0
		// (d3 misbehaves on negative values, mirroring sunburst's clamp).
		// Built BEFORE the radius: the chord layout is radius-independent,
		// and the axis's tick labels (which depend on the group angles)
		// feed the gutter the radius must reserve.
		const indexOf = new Map(nodes.map((name, i) => [name, i]))
		const matrix = nodes.map(() => nodes.map(() => 0))
		const edgeByKey = new Map<string, FlowEdge>()
		for (const edge of edges) {
			const s = indexOf.get(edge.source)
			const t = indexOf.get(edge.target)
			if (s === undefined || t === undefined) continue
			matrix[s][t] += Math.max(edge.value, 0)
			edgeByKey.set(flowEdgeKey(edge.source, edge.target), edge)
		}

		const chords = chordDirected()
			.padAngle(PAD_ANGLE)
			.sortSubgroups((a, b) => b - a)(matrix)

		// Axis ticks per group (empty when the axis is off or there's no
		// flow to graduate). One shared step across every group so the ring
		// reads as a single scale.
		const total = matrix.reduce(
			(sum, row) => sum + row.reduce((s, v) => s + v, 0),
			0
		)
		const step = chordAxisStep(total, axisCfg.tickCount)
		const formatLabel =
			step !== null ? chordTickFormatter(axisCfg.customFormat, step) : null
		const ticksByIndex = new Map<number, ChordAxisTick[]>(
			axisOn && step !== null && formatLabel
				? chords.groups.map((g) => [
						g.index,
						chordAxisTicks(g, step, axisCfg.labelEvery, formatLabel),
					])
				: []
		)
		// Radial room the axis needs beyond the ring: tick marks plus the
		// deepest tick label. Radial labels run outward along the tick, so
		// width IS radial extent; upright ("vertical") labels keep their
		// screen orientation, so the depth is the label box's projection onto
		// the tick's direction — full width at 3 / 9 o'clock, just the line
		// height at 12 / 6.
		const verticalLabels = axisCfg.verticalLabels === true
		const labelRadialDepth = (tick: ChordAxisTick, width: number) =>
			verticalLabels
				? Math.abs(Math.sin(tick.angle)) * width +
					Math.abs(Math.cos(tick.angle)) * axisLabelFont.size
				: width
		let maxTickLabelDepth = 0
		for (const ticks of ticksByIndex.values()) {
			for (const t of ticks) {
				if (t.label === null) continue
				maxTickLabelDepth = Math.max(
					maxTickLabelDepth,
					labelRadialDepth(t, hierarchyLabelWidth(t.label, axisLabelFont.size))
				)
			}
		}
		const axisExtent = axisOn
			? axisTickmarks.length +
				(maxTickLabelDepth > 0 ? TEXT_GAP + maxTickLabelDepth : 0)
			: 0

		// Node labels are measured BEFORE the radius so the ring leaves room
		// for them. A label reads horizontally away from its anchor (just
		// outside the ring / axis at the node's mid-angle), so it reaches
		// |sin θ|·r + its width across and |cos θ|·r + half a line up or down
		// from the center; the ring takes the largest radius at which every
		// label fits at its own angle.
		const labeler = scaffold.makeNodeLabeler(edges, "ring")
		const labelInset = axisExtent + TEXT_GAP
		const halfW = w / 2
		const halfH = h / 2
		const room = Math.min(halfW, halfH) - axisExtent
		let radius = room - TEXT_GAP
		for (const g of chords.groups) {
			const width = labeler.widthFor(nodes[g.index])
			if (width <= 0) continue
			const mid = (g.startAngle + g.endAngle) / 2
			const sin = Math.abs(Math.sin(mid))
			const cos = Math.abs(Math.cos(mid))
			if (sin > 1e-6) {
				radius = Math.min(radius, (halfW - width - TEXT_GAP) / sin - labelInset)
			}
			if (cos > 1e-6) {
				radius = Math.min(
					radius,
					(halfH - labelFontSizePx / 2 - TEXT_GAP) / cos - labelInset
				)
			}
		}
		// Very long names would collapse the ring: it stops shrinking at half
		// its room, and past that the longest labels run over the edge rather
		// than disappear.
		radius = Math.max(radius, room * MIN_RING_SHARE)
		// Degenerate-panel guard: below this the ring's inner radius goes
		// negative and d3-path THROWS ("negative radius") — reachable via
		// the first pre-solver layout pass, thumbnail renders, and sliver
		// facet panels. Draw nothing; the next sized pass draws the ring.
		// (Sankey's analogue is its extent clamp.)
		if (radius <= ARC_THICKNESS) return null

		const arcGen = arc<ChordGroup>()
			.innerRadius(radius - ARC_THICKNESS)
			.outerRadius(radius)
		const ribbonGen = ribbon<Chord, ChordSubgroup>().radius(
			radius - ARC_THICKNESS
		)

		const groupArcs: React.ReactNode[] = []
		// Node labels go through the shared Data Labels layer (chord draws the
		// full edge list, so totals follow every edge). They clear whatever
		// is outermost — the ring itself, or the axis's tick labels.
		const labelFor = labeler.anchorFor
		const groupLabels: DataLabelAnchor[] = []
		const axisMarks: React.ReactNode[] = []
		for (const group of chords.groups) {
			const name = nodes[group.index]
			const path = arcGen(group)
			if (!path) continue
			// Legend-hover highlight: this node's own emphasis / fade (its
			// ribbons follow via `edgeStyleFor`'s opacity).
			const mh = scaffold.nodeHighlight(name)
			const outline = scaffold.nodeOutlineFor(name)
			groupArcs.push(
				<path
					key={`arc-${name}`}
					{...partAttrs("markFill", "markOutline")}
					d={path}
					transform={`translate(${cx}, ${cy})`}
					data-kind="chord-arc"
					data-node={name}
					fill={mh.fill ?? scaffold.nodeFillFor(name)}
					fillOpacity={scaffold.nodeOpacity * mh.opacityMul}
					stroke={mh.outline ?? outline.stroke}
					strokeOpacity={mh.outline ? undefined : outline.strokeOpacity}
					strokeWidth={
						mh.outline ? Math.max(outline.strokeWidth, mh.outlineWidth) : outline.strokeWidth
					}
					onMouseEnter={scaffold.hoverNode(name, group.value)}
				/>
			)

			// Axis: a spine arc along the group's outer edge, tick marks
			// radiating from it, and radial labels on the labeled ticks.
			if (axisOn) {
				if (axisSpine.thickness > 0) {
					axisMarks.push(
						<path
							key={`axis-spine-${name}`}
							d={spineArcPath(radius, group.startAngle, group.endAngle)}
							transform={`translate(${cx}, ${cy})`}
							data-kind="chord-axis-spine"
							data-node={name}
							fill="none"
							stroke={axisSpine.color}
							strokeWidth={axisSpine.thickness}
							strokeOpacity={axisSpine.opacity}
							pointerEvents="none"
						/>
					)
				}
				for (const tick of ticksByIndex.get(group.index) ?? []) {
					// rotate(deg) points this group's local +x axis outward at
					// the tick's angle (chord angle 0 = 12 o'clock → -90°).
					const deg = (tick.angle * 180) / Math.PI - 90
					const flip = tick.angle > Math.PI
					const labelStart = radius + axisTickmarks.length + TEXT_GAP
					axisMarks.push(
						<g
							key={`axis-tick-${name}-${tick.value}`}
							transform={`translate(${cx}, ${cy}) rotate(${deg})`}
							data-kind="chord-axis-tick"
							data-node={name}
							pointerEvents="none"
						>
							<line
								x1={radius}
								x2={radius + axisTickmarks.length}
								stroke={axisTickmarks.color}
								strokeWidth={axisTickmarks.thickness}
							/>
							{tick.label !== null && verticalLabels && (
								// "Make all tick labels vertical": undo the group's
								// rotation so the text stays upright on screen, and
								// center the label box just past the tick — pushed
								// out by half its projection onto the tick direction
								// so its near edge (or corner) clears the tick end at
								// every angle.
								<text
									transform={`translate(${
										labelStart +
										labelRadialDepth(
											tick,
											hierarchyLabelWidth(tick.label, axisLabelFont.size)
										) /
											2
									}, 0) rotate(${-deg})`}
									data-orientation="vertical"
									fill={axisLabelFont.color}
									fontFamily={axisLabelFont.family}
									fontSize={axisLabelFont.size}
									fontWeight={axisLabelFont.fontWeight}
									fontStyle={axisLabelFont.fontStyle}
									textDecoration={axisLabelFont.textDecoration}
									textAnchor="middle"
									dominantBaseline="middle"
								>
									{tick.label}
								</text>
							)}
							{tick.label !== null && !verticalLabels && (
								// Labels read outward along the tick; past 6
								// o'clock they flip 180° in place so they never
								// render upside-down (the d3 chord convention).
								<text
									transform={`translate(${labelStart}, 0)${
										flip ? " rotate(180)" : ""
									}`}
									data-orientation="radial"
									fill={axisLabelFont.color}
									fontFamily={axisLabelFont.family}
									fontSize={axisLabelFont.size}
									fontWeight={axisLabelFont.fontWeight}
									fontStyle={axisLabelFont.fontStyle}
									textDecoration={axisLabelFont.textDecoration}
									textAnchor={flip ? "end" : "start"}
									dominantBaseline="middle"
								>
									{tick.label}
								</text>
							)}
						</g>
					)
				}
			}

			// Label outside the ring (and outside the axis when shown) at the
			// group's mid-angle, reading away from the center by default.
			const midAngle = (group.startAngle + group.endAngle) / 2
			const labelRadius = radius + labelInset
			const anchor = labelFor(
				name,
				{
					cx: cx + Math.sin(midAngle) * labelRadius,
					cy: cy - Math.cos(midAngle) * labelRadius,
					side: midAngle > Math.PI ? "right" : "left",
				},
				mh.opacityMul
			)
			if (anchor) groupLabels.push(anchor)
		}

		const ribbons: React.ReactNode[] = []
		for (const chord of chords) {
			const source = nodes[chord.source.index]
			const target = nodes[chord.target.index]
			const edge = edgeByKey.get(flowEdgeKey(source, target))
			// The typings' first overload returns void (canvas-context mode);
			// with no context the generator returns the path string.
			const path = ribbonGen(chord) as unknown as string | null
			if (!edge || !path) continue
			const style = scaffold.edgeStyleFor(edge)
			// A ribbon's outline follows its source node's, as its fill does.
			const ribbonOutline = scaffold.nodeOutlineFor(source)
			ribbons.push(
				<path
					key={`ribbon-${flowEdgeKey(source, target)}`}
					{...partAttrs("ribbon")}
					d={path}
					transform={`translate(${cx}, ${cy})`}
					data-kind="chord-ribbon"
					data-source={source}
					data-target={target}
					fill={style.fill}
					fillOpacity={style.opacity}
					stroke={ribbonOutline.stroke}
					strokeOpacity={ribbonOutline.strokeOpacity}
					strokeWidth={ribbonOutline.strokeWidth}
					onMouseEnter={scaffold.hoverEdge(edge)}
				/>
			)
		}

		return (
			<g onMouseLeave={scaffold.clearHover}>
				{ribbons}
				{groupArcs}
				{axisMarks}
				<DataLabelsLayer
					rows={[]}
					xScale={null}
					yScale={null}
					xType={null}
					yType={null}
					positionGate="layout"
					anchors={groupLabels}
				/>
			</g>
		)
	}

	return (
		<Plot
			inner={props.inner}
			coord={scaffold.coord}
			tooltip={scaffold.tooltip}
			patternDefs={scaffold.patternDefs}
		>
			{marksBody}
		</Plot>
	)
}
