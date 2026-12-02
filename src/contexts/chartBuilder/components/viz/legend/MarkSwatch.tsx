import { GlyphMark, stripNudge } from "../../../lib/customGlyphs"
import { markBodySize, markSwatchScale, markSwatchSize, type MarkSwatchSpec } from "../../../lib/markSwatch"
import { PatternTile } from "../../../lib/patternDefs"

/** One mark legend entry's swatch (`lib/markSwatch`): a body, the lines
 *  across it, a rug's tick, a glyph on top, or "Aa" — the mark as it looks
 *  on the chart, or reshaped to the form the user picked. Strokes are
 *  centered on the edge they draw, as on the marks, at their true width;
 *  the box (`markSwatchSize`) grows to fit them. */
export const MarkSwatch = ({ spec }: { spec: MarkSwatchSpec }) => {
	const { w, h } = markSwatchSize(spec)
	const s = markSwatchScale(spec)
	const cx = w / 2
	const cy = h / 2
	const lines = spec.lines ?? []
	const gap = lines.length > 1 ? h / (lines.length + 1) : 0
	const body = markBodySize(spec)
	const bodyStroke = spec.body?.stroke ? (spec.body.strokeWidth ?? 1) : 0
	const patterns = [spec.body?.pattern, spec.glyph?.pattern].filter(
		(p): p is NonNullable<typeof p> => p !== undefined
	)
	const bodyRect = spec.body
		? { x: cx - body.w / 2, y: cy - body.h / 2, width: body.w, height: body.h, rx: 1 }
		: null
	return (
		<svg
			width={w}
			height={h}
			viewBox={`0 0 ${w} ${h}`}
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
			{spec.body && bodyRect && (
				<>
					<rect
						{...bodyRect}
						fill={spec.body.pattern ? `url(#${spec.body.pattern.id})` : spec.body.fill}
						fillOpacity={spec.body.fillOpacity}
						stroke={spec.body.gap && spec.body.dash ? spec.body.gap : (spec.body.stroke ?? "none")}
						strokeOpacity={spec.body.strokeOpacity}
						strokeWidth={spec.body.stroke ? bodyStroke : undefined}
						strokeDasharray={spec.body.gap ? undefined : (spec.body.dash ?? undefined)}
					/>
					{spec.body.gap && spec.body.dash && spec.body.stroke && (
						<rect
							{...bodyRect}
							fill="none"
							stroke={spec.body.stroke}
							strokeOpacity={spec.body.strokeOpacity}
							strokeWidth={bodyStroke}
							strokeDasharray={spec.body.dash}
						/>
					)}
				</>
			)}
			{spec.tick && (
				<line
					x1={cx}
					y1={2}
					x2={cx}
					y2={h - 2}
					stroke={spec.tick.stroke}
					strokeOpacity={spec.tick.opacity}
					strokeWidth={1.5}
				/>
			)}
			{lines.map((l, i) => {
				const cap = l.cap ?? "butt"
				// A round cap reaches half the stroke past the end: inset it.
				const inset = cap === "round" ? l.width / 2 + 1 : 0
				const y = lines.length > 1 ? gap * (i + 1) : cy
				const ends = { x1: inset, y1: y, x2: w - inset, y2: y }
				return (
					// eslint-disable-next-line react/no-array-index-key -- a fixed stack of strokes, never reordered
					<g key={i}>
						{l.gap && l.dash && (
							<line
								{...ends}
								stroke={l.gap}
								strokeOpacity={l.opacity}
								strokeWidth={l.width}
								strokeLinecap={cap}
							/>
						)}
						<line
							{...ends}
							stroke={l.stroke}
							strokeOpacity={l.opacity}
							strokeWidth={l.width}
							strokeDasharray={l.dash ?? undefined}
							strokeLinecap={cap}
						/>
					</g>
				)
			})}
			{spec.glyph && (
				<g transform={`translate(${cx}, ${cy})`}>
					<GlyphMark
						glyph={stripNudge(spec.glyph.glyph)}
						r={spec.glyph.r}
						fill={spec.glyph.pattern ? `url(#${spec.glyph.pattern.id})` : spec.glyph.fill}
						fillOpacity={spec.glyph.fillOpacity}
						stroke={spec.glyph.stroke ?? "none"}
						strokeWidth={spec.glyph.stroke ? (spec.glyph.strokeWidth ?? 1) : 0}
						strokeOpacity={spec.glyph.strokeOpacity}
						strokeDasharray={spec.glyph.dash ?? undefined}
					/>
				</g>
			)}
			{spec.text && (
				<text
					x={cx}
					y={cy}
					textAnchor="middle"
					dominantBaseline="central"
					fill={spec.text.color}
					fillOpacity={spec.text.opacity}
					fontSize={Math.round(12 * s)}
					fontWeight={700}
				>
					Aa
				</text>
			)}
		</svg>
	)
}
