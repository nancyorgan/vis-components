import { GlyphMark, stripNudge } from "../../../lib/customGlyphs"
import {
	EDGE_OVERHANG,
	SEGMENT_LENGTH,
	STEM_LENGTH,
	SWATCH_RECT_ROUNDING,
	swatchGeometry,
	type LegendSwatchSpec,
	type SwatchLayer,
} from "../../../lib/legend/swatchSpec"
import { PatternTile } from "../../../lib/patternDefs"

/** A flow node's bar width in a swatch. */
const FLOW_NODE_W = 5

/** THE swatch drawer of the rebuilt legend (`lib/legend/swatchSpec`): each
 *  layer the composition decided, placed by the one geometry
 *  (`swatchGeometry`) the box's size estimate also reads. Every node names
 *  the chart part it stands for (`data-vc-swatch-part`; an outline drawn
 *  as a fill's stroke, `data-vc-swatch-stroke-part`), so a test can hold
 *  each one to what that part painted on the chart. */
export const LegendSwatch = ({ spec }: { spec: LegendSwatchSpec }) => {
	const g = swatchGeometry(spec)
	const patterns = spec.layers.flatMap((l) =>
		(l.kind === "patch" || l.kind === "glyph") && l.pattern ? [l.pattern] : []
	)
	const strokeAttrs = (l: Extract<SwatchLayer, { kind: "patch" | "glyph" }>) =>
		l.stroke
			? {
					stroke: l.stroke.color,
					strokeWidth: l.stroke.width,
					strokeOpacity: l.stroke.opacity,
					...(l.stroke.dash ? { strokeDasharray: l.stroke.dash } : {}),
					"data-vc-swatch-stroke-part": l.stroke.part,
				}
			: { stroke: "none" }
	const lineEnds = (l: Extract<SwatchLayer, { kind: "line" }>) => {
		if (l.place === "top") {
			const { x, y, w } = g.body
			return { x1: x - EDGE_OVERHANG, y1: y, x2: x + w + EDGE_OVERHANG, y2: y }
		}
		if (l.place === "stem") {
			const y = g.glyphAt.y
			return { x1: g.glyphAt.x, y1: y, x2: g.glyphAt.x, y2: Math.min(g.h - 1, y + STEM_LENGTH + 4) }
		}
		if (l.length !== undefined || l.angle !== undefined) {
			// A segment at its own length and turn, centered (y runs down).
			const half = (l.length ?? SEGMENT_LENGTH) / 2
			const a = l.angle ?? 0
			const cx = g.markW / 2
			const dx = half * Math.cos(a)
			const dy = half * Math.sin(a)
			return { x1: cx - dx, y1: g.midY + dy, x2: cx + dx, y2: g.midY - dy }
		}
		// A set Line length: that run, centered.
		if (spec.lineLength !== undefined) {
			const half = spec.lineLength / 2
			return { x1: g.markW / 2 - half, y1: g.midY, x2: g.markW / 2 + half, y2: g.midY }
		}
		// A round cap reaches half the stroke past each end.
		const inset = l.cap === "round" ? l.width / 2 + 1 : 1
		return { x1: inset, y1: g.midY, x2: g.markW - inset, y2: g.midY }
	}
	return (
		<svg
			width={g.w}
			height={g.h}
			viewBox={`0 0 ${g.w} ${g.h}`}
			aria-hidden="true"
			className="flex-shrink-0"
			data-part-swatch=""
		>
			{patterns.length > 0 && (
				<defs>
					{patterns.map((p) => (
						<PatternTile
							key={p.id}
							id={p.id}
							paletteIdx={p.def.paletteIdx}
							bgColor={p.def.bgColor}
							inkColor={p.def.inkColor}
							scale={p.def.scale}
							rotation={p.def.rotation}
						/>
					))}
				</defs>
			)}
			{spec.layers.map((l, i) => {
				const key = `${l.kind}:${l.part}:${i}`
				switch (l.kind) {
					case "patch": {
						// A flow's node: a narrow bar at the left; its ribbon: a band
						// flowing out of it, a little thinner.
						const box =
							l.flow === "node"
								? { x: g.body.x, y: g.body.y, w: FLOW_NODE_W, h: g.body.h }
								: l.flow === "ribbon"
									? { x: g.body.x + FLOW_NODE_W, y: g.body.y + 2, w: g.body.w - FLOW_NODE_W, h: g.body.h - 4 }
									: g.body
						// The rounded rectangle; a flow's bar and band, and an area's
						// body under its line, keep the chart's square corners.
						const plain = l.flow === undefined && !spec.layers.some((x) => x.kind === "line" && x.place === "top")
						return (
							<rect
								key={key}
								data-vc-swatch-part={l.part}
								data-vc-swatch-neutral={l.neutral ? "" : undefined}
								x={box.x}
								y={box.y}
								width={box.w}
								height={box.h}
								rx={plain ? SWATCH_RECT_ROUNDING * Math.min(box.w, box.h) : 1}
								// A level's turn (Angle), about the rectangle's center.
								transform={
									l.angle !== undefined
										? `rotate(${(l.angle * 180) / Math.PI} ${box.x + box.w / 2} ${box.y + box.h / 2})`
										: undefined
								}
								fill={l.pattern ? `url(#${l.pattern.id})` : l.fill}
								fillOpacity={l.fillOpacity}
								{...strokeAttrs(l)}
							/>
						)
					}
					case "line":
						return (
							<g key={key}>
								{/* "Fill dash gaps": the dash over a solid line in the
								    gap color, as the chart draws it. */}
								{l.gap !== undefined && l.dash !== null && (
									<line
										data-vc-swatch-gap={l.part}
										{...lineEnds(l)}
										stroke={l.gap}
										strokeOpacity={l.opacity}
										strokeWidth={l.width}
										strokeLinecap={l.cap}
									/>
								)}
								<line
									data-vc-swatch-part={l.part}
									// A segment at its own length and turn: what it shows.
									data-vc-swatch-segment={
										l.length !== undefined || l.angle !== undefined
											? `${Math.round(l.length ?? SEGMENT_LENGTH)}@${Math.round(((l.angle ?? 0) * 180) / Math.PI)}`
											: undefined
									}
									{...lineEnds(l)}
									stroke={l.stroke}
									strokeOpacity={l.opacity}
									strokeWidth={l.width}
									strokeDasharray={l.dash ?? undefined}
									strokeLinecap={l.cap}
								/>
							</g>
						)
					case "glyph":
						return (
							<g
								key={key}
								// Turned as the chart turns its marks (Angle on the points).
								transform={`translate(${g.glyphAt.x}, ${g.glyphAt.y})${l.angle !== undefined ? ` rotate(${(l.angle * 180) / Math.PI})` : ""}`}
								data-vc-swatch-part={l.part}
								data-vc-swatch-stroke-part={l.stroke?.part}
								data-vc-swatch-neutral={l.neutral ? "" : undefined}
							>
								<GlyphMark
									glyph={stripNudge(l.glyph)}
									r={l.r}
									fill={l.pattern ? `url(#${l.pattern.id})` : l.fill}
									fillOpacity={l.fillOpacity}
									stroke={l.stroke?.color ?? "none"}
									strokeWidth={l.stroke ? l.stroke.width : 0}
									strokeOpacity={l.stroke?.opacity}
								/>
							</g>
						)
					case "tick":
						return (
							<line
								key={key}
								data-vc-swatch-part={l.part}
								x1={g.alone ? g.w / 2 : g.markW + 4}
								y1={2}
								x2={g.alone ? g.w / 2 : g.markW + 4}
								y2={g.h - 2}
								stroke={l.stroke}
								strokeOpacity={l.opacity}
								strokeWidth={1.5}
							/>
						)
					case "text":
						return (
							<text
								key={key}
								data-vc-swatch-part={l.part}
								x={g.alone ? g.w / 2 : g.w - 11}
								y={g.midY}
								textAnchor="middle"
								dominantBaseline="central"
								fill={l.color}
								fillOpacity={l.opacity}
								fontSize={11}
								fontWeight={700}
							>
								Aa
							</text>
						)
				}
			})}
		</svg>
	)
}
