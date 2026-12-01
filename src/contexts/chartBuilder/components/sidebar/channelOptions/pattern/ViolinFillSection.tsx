import { useAtomValue } from "jotai"

import {
	DEFAULT_FILL,
	type ChannelConfigs,
	type PatternConfig,
} from "../../../../lib/channelConfig"
import { PATTERN_PALETTE } from "../../../../lib/patterns"
import {
	INTERVAL_PATTERN_KEYS,
	VIOLIN_PATTERN_KEYS,
	type FillTargetPatternKeys,
} from "../../../../lib/resolveLayerColor"
import { orderedLevels } from "../../../../lib/smartSort"
import { patternConfigFromTheme } from "../../../../lib/themeConfig"
import type { Theme } from "../../../../lib/types"
import { renderChannelConfigsAtom } from "../../../../store/renderConfigs"

import { CollapsibleSubsection } from "../../../../../../components/ui/CollapsibleSubsection"
import { LABEL_COL } from "../../../../../../components/ui/LabeledField"
import { SelectInput } from "../../../../../../components/ui/SelectInput"

import { ColorRow, PatternGlyph } from "../glyphShared"
import { useUniqueValuesForField } from "../useUniqueValuesForChannel"

import { TargetCategory } from "./categories"
import { fillTargetState, targetSubsectionChanged } from "./fillTargetState"
import { ScaleRotateRows } from "./rows"
import { DefaultSwatchRow, targetDefaultRow } from "./swatchRows"
import type { PatternPanel } from "./usePatternPanel"

/** The body "Vary by" value standing for Auto (follow the Pattern variable)
 *  — a stored key is absent then, so the select needs a sentinel; same
 *  device as the Color panel's inherit option. */
const BODY_VARY_AUTO = "__auto__"

/** A body with pattern picks of its own beside the points': the violin /
 *  box overlay's body, or the intervals' bodies (a band, a bar, a box). */
type BodyTarget = {
	kind: "violinFill" | "intervalFill"
	title: string
	/** Where its picks are stored on the pattern config. */
	keys: FillTargetPatternKeys
	/** Its own "Vary by" on the pattern config. */
	varyByKey: "violinField" | "intervalField"
	/** The words the swatches are announced with. */
	noun: string
	/** The fill its chips preview on: the body's own (render-side) fill. */
	tile: (render: ChannelConfigs, configs: ChannelConfigs, theme: Theme) => string
}

const VIOLIN: BodyTarget = {
	kind: "violinFill",
	title: "Violin / box fill",
	keys: VIOLIN_PATTERN_KEYS,
	varyByKey: "violinField",
	noun: "violin / box",
	// The Violin / box fill slot's color — its render-side default included,
	// e.g. the fill-palette color analogous to the marks' — else the
	// overlay's legacy fill, else the theme's.
	tile: (render, configs, theme) => {
		const activeOverlay = [configs.x, configs.y]
			.map((c) => c?.distributionOverlay)
			.find((o) => o && (o.showBoxPlot || o.showDensityViolin))
		return (
			render.colorSlots?.violinFill?.singleColor ??
			activeOverlay?.fillColor ??
			theme.distributionOverlayFill
		)
	},
}

const INTERVAL: BodyTarget = {
	kind: "intervalFill",
	title: "Interval fill",
	keys: INTERVAL_PATTERN_KEYS,
	varyByKey: "intervalField",
	noun: "interval",
	// The Interval fill slot's color — its render-side default (the marks'
	// color's pale twin) included — else the marks' color.
	tile: (render, configs) =>
		render.colorSlots?.intervalFill?.singleColor ?? configs.defaultFill ?? DEFAULT_FILL,
}

/** A body's pattern subsection: a "Violin / box fill" or "Interval fill"
 *  card with its own picks, so a hatched box can sit under plain points, or
 *  stand alone with the points hidden. Listed exactly when the chart draws
 *  that body (`patternMenu`).
 *
 *  Rendered in BOTH panel forms (its own Vary by decides what it lists, not
 *  the Pattern channel): the selector, then per-level rows — the Pattern
 *  variable's levels under Auto, its own variable's otherwise — or the
 *  default pattern + ink + scale when it varies by nothing. A field-mapped
 *  fill varies per category; the chips show the single base color. */
const BodyFillSection = ({ p, target }: { p: PatternPanel; target: BodyTarget }) => {
	const { cfg, configs, setConfigs, theme, dataset, patternFieldMapped } = p
	// The body's own "Vary by": absent = Auto (the Pattern variable, like the
	// points), null = none (one default pattern), a name = that variable's
	// levels. Its level list comes from the field itself, since the Pattern
	// channel may map something else.
	const varyBy = cfg[target.varyByKey]
	const ownLevels = useUniqueValuesForField(typeof varyBy === "string" ? varyBy : null)
	const levels = varyBy === undefined ? p.fieldValues : varyBy === null ? null : ownLevels
	const fieldMapped = varyBy === undefined ? patternFieldMapped : levels !== null
	const tile = target.tile(useAtomValue(renderChannelConfigsAtom), configs, theme)
	const state = fillTargetState(cfg, p.updateCfg, target.keys)
	// Any explicit Vary by (a variable OR "none") is a deviation from Auto.
	const changed = varyBy !== undefined || targetSubsectionChanged(state, fieldMapped)
	/** Write the body's Vary by; `undefined` (Auto) drops the key. */
	const setVaryBy = (next: string | null | undefined) =>
		setConfigs((prev) => {
			const merged: PatternConfig = { ...patternConfigFromTheme(theme), ...prev.pattern }
			const { [target.varyByKey]: _removed, ...rest } = merged
			return {
				...prev,
				pattern: next === undefined ? rest : { ...rest, [target.varyByKey]: next },
			}
		})

	if (!p.offers(target.kind)) return null
	return (
		<CollapsibleSubsection
			title={target.title}
			defaultOpen
			changed={changed}
			jumpId={`pattern:${target.kind}`}
		>
			<div className="flex flex-col gap-3">
				<SelectInput
					label="Vary by"
					labelClassName={LABEL_COL}
					value={varyBy === undefined ? BODY_VARY_AUTO : (varyBy ?? "")}
					options={[
						{ value: BODY_VARY_AUTO, label: "Auto" },
						{ value: "", label: "— none —" },
						...(dataset?.fields ?? []).map((f) => ({
							value: f.name,
							label: f.name,
						})),
					]}
					onChange={(v) => setVaryBy(v === BODY_VARY_AUTO ? undefined : v === "" ? null : v)}
					disabled={!dataset}
					selectClassName="flex-1"
				/>
				{varyBy === undefined && (
					<p className="vc-help">
						{patternFieldMapped
							? "The Pattern variable, as for the points."
							: "No Pattern variable is mapped, so one pattern fills every body."}
					</p>
				)}
				{fieldMapped && levels ? (
					<div className="flex flex-col gap-4">
						{orderedLevels(levels.values, levels.type, levels.order).map(
							({ value: v, index: i }) => (
								<TargetCategory
									key={v}
									p={p}
									t={state}
									aria={{
										kind: `${target.noun} pattern`,
										context: target.title.toLowerCase(),
									}}
									v={v}
									i={i}
									display={levels.labels?.[i]}
									preview={{ tile }}
								/>
							)
						)}
					</div>
				) : (
					<>
						<DefaultSwatchRow
							p={p}
							label={null}
							palette={PATTERN_PALETTE}
							Glyph={PatternGlyph}
							showNone
							target={targetDefaultRow(
								p,
								state,
								`${target.noun[0]?.toUpperCase()}${target.noun.slice(1)} pattern option`,
								tile
							)}
						/>
						{state.defaultIdx !== null && (
							<ColorRow
								label="Ink color"
								value={state.defaultInk ?? p.pairedInkForTile(tile)}
								onChange={(c) => state.setDefaultInk(c)}
								onClear={() => state.setDefaultInk(null)}
								clearLabel="reset"
								placeholder={p.pairedInkForTile(tile)}
							/>
						)}
						{state.defaultIdx !== null && (
							<ScaleRotateRows
								context={target.title.toLowerCase()}
								labelClassName={LABEL_COL}
								value={state.defaultScale}
								onChange={(n) => state.setDefaultScale(n)}
								onClear={() => state.setDefaultScale(null)}
								rotation={state.defaultRotation}
								onRotationChange={(n) => state.setDefaultRotation(n)}
								onRotationClear={() => state.setDefaultRotation(null)}
							/>
						)}
					</>
				)}
			</div>
		</CollapsibleSubsection>
	)
}

/** Violin / box overlay: the body (what the Color panel's "Violin / box
 *  fill" slot colors) is its own pattern target, like the radar polygon. */
export const ViolinFillSection = ({ p }: { p: PatternPanel }) => (
	<BodyFillSection p={p} target={VIOLIN} />
)

/** Intervals: their bodies — a band, bars, boxes (what the Color panel's
 *  "Interval fill" slot colors) — are a pattern target of their own,
 *  whatever the intervals draw as. */
export const IntervalFillSection = ({ p }: { p: PatternPanel }) => (
	<BodyFillSection p={p} target={INTERVAL} />
)
