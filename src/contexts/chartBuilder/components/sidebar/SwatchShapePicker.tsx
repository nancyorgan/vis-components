import { SWATCH_RECT_ROUNDING } from "../../lib/legend/swatchSpec"
import { CHIP_INK } from "../../lib/previewInk"
import type { SwatchForm } from "../../lib/labelsConfig"
import { SHAPE_PALETTE, symbolPath } from "../../lib/scales"

import { shapeName, swatchChipClass } from "./channelOptions/glyphShared"

const PREVIEW_SIZE = 20

/** Every form a legend swatch can take: the rounded rectangle, a line
 *  segment, "Aa" (text — offered only to a text legend, the data labels'
 *  color), then the shape palette. */
const SWATCH_SHAPE_OPTIONS: SwatchForm[] = [
	null,
	"line",
	"text",
	...SHAPE_PALETTE.map((_, i) => i),
]

const swatchShapeName = (shape: SwatchForm): string =>
	shape === null
		? "Rectangle"
		: shape === "line"
			? "Line segment"
			: shape === "text"
				? "Text"
				: shapeName(shape)

/** Preview glyph for the swatch shape picker. `null` renders the default
 *  rounded rectangle, `"line"` a short line segment, otherwise the matching
 *  `SHAPE_PALETTE` symbol. */
const SwatchShapeGlyph = ({
	idx,
	selected,
}: {
	idx: SwatchForm
	selected: boolean
}) => {
	const fill = selected ? "currentColor" : CHIP_INK
	if (idx === null) {
		return (
			<svg
				width={PREVIEW_SIZE}
				height={PREVIEW_SIZE}
				viewBox={`0 0 ${PREVIEW_SIZE} ${PREVIEW_SIZE}`}
				aria-hidden="true"
			>
				<rect
					x={4}
					y={6}
					width={12}
					height={8}
					rx={SWATCH_RECT_ROUNDING * 8}
					fill={fill}
					fillOpacity={0.9}
				/>
			</svg>
		)
	}
	if (idx === "text") {
		return (
			<svg
				width={PREVIEW_SIZE}
				height={PREVIEW_SIZE}
				viewBox={`0 0 ${PREVIEW_SIZE} ${PREVIEW_SIZE}`}
				aria-hidden="true"
			>
				<text
					x={PREVIEW_SIZE / 2}
					y={PREVIEW_SIZE / 2}
					textAnchor="middle"
					dominantBaseline="central"
					fill={fill}
					fillOpacity={0.9}
					fontSize={11}
					fontWeight={700}
				>
					Aa
				</text>
			</svg>
		)
	}
	if (idx === "line") {
		return (
			<svg
				width={PREVIEW_SIZE}
				height={PREVIEW_SIZE}
				viewBox={`0 0 ${PREVIEW_SIZE} ${PREVIEW_SIZE}`}
				aria-hidden="true"
			>
				<line
					x1={3}
					y1={PREVIEW_SIZE / 2}
					x2={PREVIEW_SIZE - 3}
					y2={PREVIEW_SIZE / 2}
					stroke={fill}
					strokeOpacity={0.9}
					strokeWidth={2.5}
					strokeLinecap="round"
				/>
			</svg>
		)
	}
	return (
		<svg
			width={PREVIEW_SIZE}
			height={PREVIEW_SIZE}
			viewBox={`${-PREVIEW_SIZE / 2} ${-PREVIEW_SIZE / 2} ${PREVIEW_SIZE} ${PREVIEW_SIZE}`}
			aria-hidden="true"
		>
			<path d={symbolPath(idx, 5)} fill={fill} fillOpacity={0.9} />
		</svg>
	)
}

/** The row of glyph buttons that picks a legend swatch shape — shared by
 *  the Legend panel (per-section, per-visual) and the theme editor (the
 *  default every section starts from). Gray toggles, like every glyph
 *  swatch picker. `defaultShape` marks the default in the button label so
 *  the per-visual picker says what "back to default" means: the theme's,
 *  or — for a legend whose swatch draws a mark — the mark's own form
 *  (`defaultNote`). */
export const SwatchShapePicker = <T extends SwatchForm>({
	value,
	onChange,
	defaultShape,
	defaultNote = "theme default",
	options = "all",
}: {
	value: T
	onChange: (shape: T) => void
	defaultShape?: SwatchForm
	defaultNote?: string
	/** Which shapes to offer (legendSwatchControls' `shapeOptions`):
	 *  "glyphs" for swatches the data sizes or rotates (Size / Angle), which
	 *  a rectangle or line can't show; "noRect" where the swatch is always a
	 *  glyph or a line (Outline-color glyphs, line-chart dash swatches);
	 *  "withText" every shape plus "Aa", for a text legend; "filled" the
	 *  rectangle and glyphs, for a swatch whose pattern tiles tell its levels
	 *  apart (a line would drop them). Text is offered nowhere else, so `T`
	 *  holds it only where "withText" is passed. */
	options?: "all" | "glyphs" | "noRect" | "withText" | "filled"
}) => (
	<div className="flex flex-wrap gap-1">
		{SWATCH_SHAPE_OPTIONS.filter((o) =>
			o === "text"
				? options === "withText"
				: options === "glyphs"
					? typeof o === "number"
					: options === "filled"
						? o !== "line"
						: options === "noRect"
						? o !== null
						: true
		).map((opt) => {
			const selected = value === opt
			const name = swatchShapeName(opt)
			const isDefault = defaultShape !== undefined && opt === defaultShape
			const label = isDefault ? `${name} (${defaultNote})` : name
			return (
				<button
					key={opt === null ? "rect" : String(opt)}
					type="button"
					onClick={() => onChange(opt as T)}
					aria-pressed={selected}
					aria-label={label}
					className={swatchChipClass(selected, "w-7")}
				>
					<SwatchShapeGlyph idx={opt} selected={selected} />
				</button>
			)
		})}
	</div>
)
