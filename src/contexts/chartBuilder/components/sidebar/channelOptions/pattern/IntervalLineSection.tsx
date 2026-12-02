import {
	DEFAULT_DASH_RANGE,
	type LineDashPattern,
	type PatternConfig,
} from "../../../../lib/channelConfig"
import { channelAccepts } from "../../../../lib/channels"
import { DASH_CYCLE } from "../../../../lib/dashPatterns"
import { intervalLineDashPattern } from "../../../../lib/intervalLineDash"
import {
	intervalLineDashField,
	intervalLineDashInEffect,
	intervalLineDashVaries,
	withIntervalLineDashVaryBy,
} from "../../../../lib/intervalLineStyle"
import { orderedLevels } from "../../../../lib/smartSort"
import { patternConfigFromTheme, valueChanged } from "../../../../lib/themeConfig"

import { CollapsibleSubsection } from "../../../../../../components/ui/CollapsibleSubsection"
import { LABEL_COL, LabeledChipRow } from "../../../../../../components/ui/LabeledField"
import { SelectInput } from "../../../../../../components/ui/SelectInput"

import { useIntervalPlan } from "../../../../store/useIntervalPlan"
import { useIntervalsVariable } from "../../../../store/useIntervalsVariable"
import {
	INTERVALS_KEY,
	INTERVALS_OPTION_VALUE,
	withIntervalsPartPicked,
	withoutIntervalsPart,
} from "../../../../lib/intervalsVariable"

import { DashStylePicker, IntervalDashRangeRows } from "../dashControls"
import { useUniqueValuesForField } from "../useUniqueValuesForChannel"

import { IntervalGapFillRow } from "./dashRows"
import type { PatternPanel } from "./usePatternPanel"

/** The "Vary by" value standing for Auto (follow the Pattern variable) — the
 *  stored key is absent then, so the select needs a sentinel, as the Interval
 *  fill's does. */
const VARY_AUTO = "__auto__"

type DashPick = { pattern: LineDashPattern; customDasharray: string | null }

/** The "Interval line" card: the dash of the intervals' strokes — error
 *  bars, a Segment's line, the Ticks' line, a box's outline, whiskers and
 *  median, a bar's outline (`lib/intervalLineDash`; the short caps and the
 *  open / close ticks stay solid). Listed while the intervals draw a stroke
 *  (`patternMenu`), in both panel forms: its own Vary by decides what it
 *  lists, like the Interval fill's. Auto (absent) follows the Pattern
 *  variable, none (null) is one dash for every mark, a variable gives each
 *  of its levels a dash. A level with no pick draws solid. Every pick is
 *  sparse on the pattern config (`intervalLine*`). Once a dash can draw
 *  (`intervalLineDashInEffect`) the connecting line's two follow-on options
 *  follow it, on the interval config: "Apply pattern to range" under the
 *  one dash (none while the dash varies by something — the variable says
 *  where each dash applies), a window over the marks' positions along the
 *  category axis; and "Fill dash gaps" with its gap colors. */
export const IntervalLineSection = ({ p }: { p: PatternPanel }) => {
	const { cfg, setConfigs, theme, dataset, overrides, patternFieldMapped } = p
	const varyBy = cfg.intervalLineField
	// "Intervals" (lib/intervalsVariable): a dash per interval that draws a
	// line, keyed by its slot and named from the data.
	const intervals = useIntervalsVariable()
	const { plan } = useIntervalPlan()
	const intervalsPicked = intervals.picked("lineDash")
	const intervalsActive = intervals.active("lineDash")
	const intervalsOption = intervals.option("lineDash")
	const intervalLevelList = intervals.levels("lineDash")
	const field = intervalsActive
		? INTERVALS_KEY
		: intervalLineDashField(cfg, p.encodings.pattern?.field ?? null)
	const ownLevels = useUniqueValuesForField(typeof varyBy === "string" ? varyBy : null)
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
				: ownLevels
	const dashOverrides = cfg.intervalLineDashOverrides ?? {}
	const customOverrides = cfg.intervalLineCustomDashOverrides ?? {}
	const defaultDash: LineDashPattern = cfg.intervalLineDash ?? "solid"
	const defaultCustom = cfg.customIntervalLineDash ?? null
	const defaultChanged = defaultDash !== "solid" || defaultCustom !== null
	// The dash's follow-on options (on the interval config): offered, and
	// counted as edits, once a dash can draw; the range only while the dash
	// varies by nothing.
	const varies = intervalLineDashVaries(cfg, patternFieldMapped)
	const inEffect = intervalLineDashInEffect(cfg, varies)
	const interval = p.configs.interval
	const followOnChanged =
		inEffect &&
		(interval?.dashGapFill === true ||
			(interval?.dashGapColor ?? null) !== null ||
			Object.keys(interval?.dashAlternateColors ?? {}).length > 0 ||
			(!varies &&
				valueChanged({ ...DEFAULT_DASH_RANGE, ...interval?.dashRange }, DEFAULT_DASH_RANGE)))
	const changed =
		varyBy !== undefined ||
		followOnChanged ||
		(field === null
			? defaultChanged
			: Object.keys(dashOverrides).length > 0 || Object.keys(customOverrides).length > 0)

	/** Write the pattern config from the theme's, like every Pattern write. */
	const write = (next: (prev: PatternConfig) => PatternConfig) =>
		setConfigs((prev) => ({
			...prev,
			pattern: next({ ...patternConfigFromTheme(theme), ...prev.pattern }),
		}))
	const setDefault = ({ pattern, customDasharray }: DashPick) =>
		write(({ intervalLineDash: _dash, customIntervalLineDash: _custom, ...rest }) => ({
			...rest,
			...(pattern !== "solid" ? { intervalLineDash: pattern } : {}),
			...(customDasharray !== null ? { customIntervalLineDash: customDasharray } : {}),
		}))
	/** One level's pick; None (solid, the default) and no custom dash drop
	 *  its keys. */
	const setLevel = (level: string, { pattern, customDasharray }: DashPick) =>
		write((prev) => {
			const { [level]: _dash, ...dashes } = prev.intervalLineDashOverrides ?? {}
			const { [level]: _custom, ...customs } = prev.intervalLineCustomDashOverrides ?? {}
			const idx = DASH_CYCLE.indexOf(pattern)
			return {
				...prev,
				intervalLineDashOverrides: idx >= 0 ? { ...dashes, [level]: idx } : dashes,
				intervalLineCustomDashOverrides:
					customDasharray !== null ? { ...customs, [level]: customDasharray } : customs,
			}
		})

	if (!p.offers("intervalLineDash")) return null
	// The variables a Pattern can vary by, and the one picked even if its
	// type has changed since, so it shows.
	const eligible = (dataset?.fields ?? []).filter(
		(f) => f.name === varyBy || channelAccepts("pattern", overrides[f.name] ?? f.inferredType)
	)
	return (
		<CollapsibleSubsection
			title="Interval line"
			defaultOpen
			changed={changed}
			jumpId="pattern:intervalLine"
		>
			<div className="flex flex-col gap-3">
				<SelectInput
					label="Vary by"
					labelClassName={LABEL_COL}
					value={
						intervalsPicked ? INTERVALS_OPTION_VALUE : varyBy === undefined ? VARY_AUTO : (varyBy ?? "")
					}
					options={[
						{ value: VARY_AUTO, label: "Auto" },
						{ value: "", label: "— none —" },
						...eligible.map((f) => ({ value: f.name, label: f.name })),
						...(intervalsOption ? [intervalsOption] : []),
					]}
					onChange={(v) =>
						v === INTERVALS_OPTION_VALUE
							? setConfigs((prev) => withIntervalsPartPicked(prev, "lineDash", { plan, theme }))
							: setConfigs((prev) => {
									const dropped = withoutIntervalsPart(prev, "lineDash")
									return {
										...dropped,
										pattern: withIntervalLineDashVaryBy(
											{ ...patternConfigFromTheme(theme), ...dropped.pattern },
											v === VARY_AUTO ? undefined : v === "" ? null : v
										),
									}
								})
					}
					disabled={!dataset}
					selectClassName="flex-1"
				/>
				{intervals.note("lineDash") && <p className="vc-help">{intervals.note("lineDash")}</p>}
				{varyBy === undefined && (
					<p className="vc-help">
						{patternFieldMapped
							? "The Pattern variable, as for the points."
							: "No Pattern variable is mapped, so one dash draws every interval."}
					</p>
				)}
				{field !== null && levels ? (
					<div className="flex flex-col gap-4">
						{orderedLevels(levels.values, levels.type, levels.order).map(({ value: v, index: i }) => {
							const custom = customOverrides[v] ?? null
							return (
								<LabeledChipRow key={v} label={levels.labels?.[i] ?? v}>
									<DashStylePicker
										pattern={intervalLineDashPattern(dashOverrides[v])}
										customDasharray={custom}
										onChange={(next) => setLevel(v, next)}
										ariaContext={`interval line for ${intervalsActive ? (levels.labels?.[i] ?? v) : v}`}
										changed={dashOverrides[v] !== undefined || custom !== null}
										onReset={() => setLevel(v, { pattern: "solid", customDasharray: null })}
									/>
								</LabeledChipRow>
							)
						})}
					</div>
				) : (
					<div className="flex flex-col gap-1 text-sm">
						<DashStylePicker
							pattern={defaultDash}
							customDasharray={defaultCustom}
							onChange={setDefault}
							ariaContext="interval line"
							changed={defaultChanged}
							onReset={() => setDefault({ pattern: "solid", customDasharray: null })}
						/>
					</div>
				)}
				{inEffect && !varies && <IntervalDashRangeRows />}
				{inEffect && <IntervalGapFillRow p={p} />}
			</div>
		</CollapsibleSubsection>
	)
}
