import { useMemo } from "react"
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
import { useAestheticScales } from "../../../../store/useAestheticScales"
import { usePartsContext } from "../../../../store/usePartsContext"
import { useBandVaryBy, useIntervalsVariable } from "../../../../store/useIntervalsVariable"
import {
	INTERVALS_KEY,
	INTERVALS_OPTION_VALUE,
	withIntervalsPartPicked,
	withoutIntervalsPart,
} from "../../../../lib/intervalsVariable"
import { bodyPatternPreview, type BodyPreview } from "../../../viz/scatter/bodyPatternPreview"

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
	/** The fill its chips preview on where no body resolves one (no data
	 *  set, a level no body holds): the part's single (render-side) color.
	 *  Every body the chart draws previews on its own fill instead
	 *  (`bodyPatternPreview`). */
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
 *  default pattern + ink + scale when it varies by nothing. Each level's
 *  chips preview on the fill its bodies draw (one color per level when the
 *  part follows the Color variable and the pattern varies by it too), with
 *  the ink the chart pairs on it (`bodyPatternPreview`); the default row on
 *  the first body's. */
const BodyFillSection = ({ p, target }: { p: PatternPanel; target: BodyTarget }) => {
	const { cfg, configs, setConfigs, theme, dataset, patternFieldMapped } = p
	// The body's own "Vary by": absent = Auto (the Pattern variable, like the
	// points), null = none (one default pattern), a name = that variable's
	// levels. Its level list comes from the field itself, since the Pattern
	// channel may map something else.
	const varyBy = cfg[target.varyByKey]
	const ownLevels = useUniqueValuesForField(typeof varyBy === "string" ? varyBy : null)
	// The Interval fill varies by "Intervals" too (lib/intervalsVariable): its
	// levels are the intervals that draw a body, keyed by slot, named from the
	// data. A band's body varies only by what is constant along its series.
	const intervals = useIntervalsVariable()
	const intervalsTarget = target.kind === "intervalFill"
	const intervalsPicked = intervalsTarget && intervals.picked("fillPattern")
	const intervalsActive = intervalsTarget && intervals.active("fillPattern")
	const intervalsOption = intervalsTarget ? intervals.option("fillPattern") : null
	const band = useBandVaryBy(target.kind === "intervalFill")
	const bandPart = intervalsTarget && band.band
	const intervalLevelList = intervals.levels("fillPattern")
	const ownShown =
		bandPart && typeof varyBy === "string" && ownLevels
			? (() => {
					const drawn = band.drawnLevels(varyBy)
					return drawn ? { ...ownLevels, values: ownLevels.values.filter((v) => drawn.includes(v)) } : ownLevels
				})()
			: ownLevels
	const levels = intervalsActive
		? {
				values: intervalLevelList.map((l) => l.key),
				labels: intervalLevelList.map((l) => l.label),
				type: "categorical" as const,
			}
		: varyBy === undefined
			? p.fieldValues
			: varyBy === null
				? null
				: ownShown
	const fieldMapped = varyBy === undefined ? patternFieldMapped : levels !== null
	const render = useAtomValue(renderChannelConfigsAtom)
	const tile = target.tile(render, configs, theme)
	// The variable the levels belong to: the body's own, else the Pattern
	// variable's (Auto).
	const levelField = intervalsActive
		? INTERVALS_KEY
		: typeof varyBy === "string"
			? varyBy
			: (p.encodings.pattern?.field ?? null)
	const aestheticScales = useAestheticScales()
	const { interval, overlay } = usePartsContext()
	const previews = useMemo(
		() =>
			bodyPatternPreview({
				kind: target.kind,
				rows: dataset?.rows ?? [],
				channelConfigs: render,
				aestheticScales,
				interval,
				overlay,
			}),
		[target.kind, dataset, render, aestheticScales, interval, overlay]
	)
	const fallback: BodyPreview = {
		tile,
		categoryInk: p.pairedInkForTile(tile),
		defaultInk: p.pairedInkForTile(tile),
	}
	/** What a level's chips preview: its first body's tile and paired ink;
	 *  the part's single color where no body holds the level. */
	const levelPreview = (v: string): BodyPreview =>
		(levelField ? previews?.forLevel(levelField, v) : null) ?? fallback
	const defaultPreview = previews?.first ?? fallback
	const state = fillTargetState(cfg, p.updateCfg, target.keys)
	// Any explicit Vary by (a variable OR "none") is a deviation from Auto.
	const changed = varyBy !== undefined || targetSubsectionChanged(state, fieldMapped)
	/** Write the body's Vary by; `undefined` (Auto) drops the key. Picking
	 *  Intervals is its own pick (`withIntervalsPartPicked`); anything else
	 *  drops it. */
	const setVaryBy = (next: string | null | undefined) =>
		setConfigs((prevConfigs) => {
			if (intervalsTarget && next === INTERVALS_OPTION_VALUE)
				return withIntervalsPartPicked(prevConfigs, "fillPattern", { plan: interval, theme })
			const prev = intervalsTarget ? withoutIntervalsPart(prevConfigs, "fillPattern") : prevConfigs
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
					value={
						intervalsPicked
							? INTERVALS_OPTION_VALUE
							: varyBy === undefined
								? BODY_VARY_AUTO
								: (varyBy ?? "")
					}
					options={[
						{ value: BODY_VARY_AUTO, label: "Auto" },
						{ value: "", label: "— none —" },
						...(dataset?.fields ?? [])
							.filter((f) => !bandPart || band.canVary(f.name, typeof varyBy === "string" ? varyBy : null))
							.map((f) => ({
								value: f.name,
								label: f.name,
							})),
						...(intervalsOption ? [intervalsOption] : []),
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
				{intervalsTarget && intervals.note("fillPattern") && (
					<p className="vc-help">{intervals.note("fillPattern")}</p>
				)}
				{bandPart && typeof varyBy === "string" && band.note(varyBy) && (
					<p className="vc-help">{band.note(varyBy)}</p>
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
									ariaName={intervalsActive ? levels.labels?.[i] : undefined}
									preview={levelPreview(v)}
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
								{ tile: defaultPreview.tile, ink: defaultPreview.defaultInk }
							)}
						/>
						{state.defaultIdx !== null && (
							<ColorRow
								label="Ink color"
								value={state.defaultInk ?? defaultPreview.defaultInk}
								onChange={(c) => state.setDefaultInk(c)}
								onClear={() => state.setDefaultInk(null)}
								clearLabel="reset"
								placeholder={defaultPreview.defaultInk}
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
