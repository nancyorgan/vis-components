import { useLayoutEffect, useRef, useState, type ReactNode } from "react"

import type { FontConfig, GradientBarStyle } from "../../../lib/labelsConfig"
import type { LegendContent } from "../../../lib/legend/content"
import { isContinuous } from "../../../lib/legend/levels"
import { swatchSpecSize } from "../../../lib/legend/swatchSpec"
import { LegendSwatch } from "./LegendSwatch"
import { EntryHoverWrap, GradientBarRamp, SwatchCell, renderEntryList } from "./swatches"

export type PlannedLegendSectionProps = {
	content: LegendContent
	textFont: { size: number; weight?: number; italic?: boolean; underline?: boolean }
	/** How each entry's label aligns in its row (Legend text → Align); null
	 *  keeps the label hugging its text beside the swatch. */
	entryTextAlign: "left" | "center" | "right" | null
	titleFont: FontConfig
	titleAlignment: "left" | "center" | "right"
	/** The title's x / y nudge (px), drawn as a transform. */
	titleOffset?: { x?: number; y?: number }
	/** How entries flow: stacked rows, or one row. */
	orientation: "vertical" | "horizontal"
	/** A lone legend's entries wrapped into this many columns. */
	entryColumns: number
	/** ≥2 legends stacked: the entries pin to the box's left edge, so every
	 *  legend's swatches share one column (`--vc-legend-swatch-col`). */
	alignEntriesStart: boolean
	gradientBarStyle: GradientBarStyle
}

/** The shelf channels main's plain color legend drew. */
const PLAIN_COLOR_KEYS: ReadonlySet<string> = new Set(["hue", "outlineHue", "saturation", "brightness"])

/** One legend: its title, then its levels (each its swatch and label) or
 *  its gradient bar, as `lib/legend/content` planned them. */
export const PlannedLegendSection = ({
	content,
	textFont,
	entryTextAlign,
	titleFont,
	titleAlignment,
	titleOffset,
	orientation,
	entryColumns,
	alignEntriesStart,
	gradientBarStyle,
}: PlannedLegendSectionProps) => {
	const { legend, type, title, highlightField, body } = content
	// A LEFT-aligned title lines up with the entry LABELS, not the swatches:
	// it is indented to where the first label starts, measured from the
	// drawn entries so every swatch width and the shared column stay exact.
	// A legend with no swatch column (a gradient bar) measures none.
	const entriesRef = useRef<HTMLDivElement | null>(null)
	const [titleIndent, setTitleIndent] = useState(0)
	const swatchKey =
		body.kind === "list" ? body.entries.map((e) => swatchSpecSize(e.spec).w).join(",") : "bar"
	useLayoutEffect(() => {
		if (titleAlignment !== "left") return
		const el = entriesRef.current
		if (!el) return
		const label = el.querySelector(".vc-swatch-cell")?.nextElementSibling
		setTitleIndent(
			label
				? Math.max(0, Math.round(label.getBoundingClientRect().left - el.getBoundingClientRect().left))
				: 0
		)
	}, [titleAlignment, swatchKey, orientation, entryColumns, alignEntriesStart])
	// A plain color legend of a column (Color, Outline color, Saturation or
	// Brightness alone) starts its title at the swatch, as main's color
	// legend drew it; every other legend (a hierarchy's top-level group too)
	// lines its title up with the labels, as main's did (Nancy, 2026-12-11:
	// saved charts unchanged).
	const plainColor = legend.variable.kind === "field" && legend.entries.every((e) => PLAIN_COLOR_KEYS.has(e.key))
	// Children hug their width, so the alignment also places the entries
	// under a wider title.
	const alignItems = titleAlignment === "left" ? "flex-start" : titleAlignment === "right" ? "flex-end" : "center"
	const oneRow = orientation === "horizontal" && entryColumns <= 1

	let entries: ReactNode
	if (body.kind === "gradient")
		entries = (
			<GradientBarRamp
				stops={body.stops}
				cssStops={body.cssStops}
				orientation={orientation}
				barStyle={gradientBarStyle}
			/>
		)
	else {
		const widths = body.entries.map((e) => swatchSpecSize(e.spec).w)
		// Swatches of different widths center in the widest one's column.
		const col = new Set(widths).size > 1 ? widths.reduce((m, w) => Math.max(m, w), 0) : null
		const rows = body.entries.map(({ level, spec }) =>
			oneRow ? (
				<EntryHoverWrap key={level.key} field={highlightField} value={level.key}>
					<div className="vc-legend-hentry flex flex-shrink-0 items-center gap-1.5">
						<SwatchCell>
							<LegendSwatch spec={spec} />
						</SwatchCell>
						<span className="vc-legend-label whitespace-nowrap" data-legend-label={level.label}>
							{level.label}
						</span>
					</div>
				</EntryHoverWrap>
			) : (
				<EntryHoverWrap key={level.key} field={highlightField} value={level.key}>
					<div className="flex items-center gap-2">
						<SwatchCell minWidth={col}>
							<LegendSwatch spec={spec} />
						</SwatchCell>
						<span className="min-w-0 truncate" data-legend-label={level.label}>
							{level.label}
						</span>
					</div>
				</EntryHoverWrap>
			)
		)
		entries = oneRow ? (
			<div className="flex flex-row flex-nowrap items-center gap-3">{rows}</div>
		) : (
			renderEntryList(rows, entryColumns)
		)
	}

	return (
		// data-legend-section-key: the key the legend's own settings live
		// under; data-legend-entries / -targets: what it decodes (the
		// legend-versus-chart test reads them).
		<div
			className="flex flex-col gap-2.5"
			style={{ alignItems }}
			data-legend-section-key={legend.entries[0]?.key ?? legend.titleKey}
			data-legend-entries={legend.entries.map((e) => e.key).join(" ")}
			data-legend-continuous={isContinuous(type) ? "" : undefined}
			data-legend-targets={legend.entries.flatMap((e) => e.targets.map((t) => `${t.part}.${t.property}`)).join(" ")}
		>
			{title !== "" && (
				// data-legend-title: the Legend measures these to lift a
				// top-anchored box by the height wrapped titles add.
				<div
					data-legend-title
					className="font-medium"
					style={{
						fontSize: titleFont.size,
						fontFamily: titleFont.family,
						color: titleFont.color,
						textAlign: titleAlignment,
						whiteSpace: "pre-line",
						paddingLeft: titleAlignment === "left" && !plainColor && titleIndent > 0 ? titleIndent : undefined,
						fontWeight: titleFont.weight ?? undefined,
						fontStyle: titleFont.italic ? "italic" : undefined,
						textDecoration: titleFont.underline ? "underline" : undefined,
						transform:
							titleOffset && (titleOffset.x || titleOffset.y)
								? `translate(${titleOffset.x ?? 0}px, ${titleOffset.y ?? 0}px)`
								: undefined,
					}}
				>
					{title}
				</div>
			)}
			<div
				ref={entriesRef}
				className={entryTextAlign ? "vc-legend-entries vc-legend-text-align" : "vc-legend-entries"}
				style={{
					fontSize: textFont.size,
					fontWeight: textFont.weight ?? undefined,
					fontStyle: textFont.italic ? "italic" : undefined,
					textDecoration: textFont.underline ? "underline" : undefined,
					textAlign: entryTextAlign ?? undefined,
					alignSelf: alignEntriesStart ? "flex-start" : undefined,
				}}
			>
				{entries}
			</div>
		</div>
	)
}
