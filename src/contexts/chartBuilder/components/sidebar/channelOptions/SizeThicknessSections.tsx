import { useSlotVaryByFilter } from "../../../store/useSlotVaryByFilter"
import { useNotInEffectNote } from "../../../store/notInEffect"
import { useMemo } from "react"
import { useAtom, useAtomValue } from "jotai"

import {
	DEFAULT_DENSITY_CURVE_WIDTH,
	DEFAULT_LENGTH_CONFIG,
	DEFAULT_REGRESSION_CONFIG,
	DEFAULT_SEGMENT_THICKNESS,
	DEFAULT_SHAPE_CONFIG,
	type ConnectionConfig,
	type LengthConfig,
	type RegressionConfig,
	type ShapeConfig,
} from "../../../lib/channelConfig"
import { MIN_LINE_THICKNESS } from "../../../lib/connectionThickness"
import { OUTLINE_THICKNESS_MAX, OVERLAY_LINE_THICKNESS_MAX } from "../../../lib/thicknessRanges"
import { effectiveType } from "../../../lib/fieldType"
import { intervalLineDefaultWidth } from "../../../lib/intervals"
import { intervalLineWidthVaryBy } from "../../../lib/intervalLineStyle"
import { sizeSections, type SizeSection } from "../../../lib/markParts"
import {
	axisConfigFromTheme,
	connectionConfigFromTheme,
	shapeConfigFromTheme,
	valueChanged,
} from "../../../lib/themeConfig"
import {
	DEFAULT_LINE_THICKNESS_RANGE,
	DEFAULT_OUTLINE_THICKNESS_RANGE,
	fieldLevels,
	thicknessVaryByPick,
} from "../../../lib/thicknessVaryBy"
import type { ThicknessRange } from "../../../lib/channelConfig"
import type { FieldType } from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
} from "../../../store/atoms"
import { useCurrentDatasetView } from "../../../store/useCurrentDatasetView"
import { useCurrentTheme } from "../../../store/useCurrentTheme"
import { useDrawnParts, usePartsContext } from "../../../store/usePartsContext"
import { useVaryByFieldFilter } from "../../../store/useVaryByFieldFilter"
import { useIntervalEnds } from "../../../store/useIntervalEnds"
import { useIntervalPlan } from "../../../store/useIntervalPlan"
import { useIntervalsVariable } from "../../../store/useIntervalsVariable"
import {
	intervalLevelDefaultWidth,
	withIntervalsPartPicked,
	withoutIntervalsPart,
} from "../../../lib/intervalsVariable"
import {
	INTERVAL_ENDS_LABEL,
	INTERVAL_ENDS_OPTION_VALUE,
	intervalEndsLapsedHelp,
	intervalEndsPartLapsed,
	intervalEndsPartSourceOf,
	withIntervalEndsPartPicked,
	withoutIntervalEndsPart,
} from "../../../lib/intervalEnds"

import { CollapsibleSubsection } from "../../../../../components/ui/CollapsibleSubsection"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { NumberInput } from "../../../../../components/ui/NumberInput"
import { ResetLink } from "../../../../../components/ui/ResetLink"
import { SelectInput } from "../../../../../components/ui/SelectInput"

/** The Size row's thickness sections: one per stroke the chart draws
 *  (`sizeSections`, lib/markParts). Every thickness lives here — the
 *  marks' outline, the connecting line, stems, line segments, the
 *  intervals' line, the violin / box strokes, the regression line — so "how
 *  thick is it?" has one place
 *  to look, beside "how big is it?". Each section is the same control: a
 *  single value, or, where the stroke can differ from mark to mark, a
 *  "Vary by" variable with one value per level. */

/** The jump target of a thickness section, for links from the panels the
 *  thickness used to live in (`channelJump("area", sizeJumpId("line"))`). */
export const sizeJumpId = (kind: SizeSection["kind"]): string => `size:${kind}`

/** Variable types a thickness "Vary by" offers: discrete levels only — a
 *  quantitative column would list one row per distinct number. */
const VARY_BY_TYPES: ReadonlySet<FieldType> = new Set<FieldType>(["categorical", "ordinal"])
/** A segment's and a point outline's "Vary by" also take a NUMBER: its values
 *  span a range of widths (Nancy's parked request, 2026-12-09: a vector
 *  field's segments, a scatter's rings). */
const VARY_BY_TYPES_WITH_NUMBERS: ReadonlySet<FieldType> = new Set<FieldType>(["categorical", "ordinal", "quantitative"])

/** One stroke's thickness, wherever it is stored. */
type ThicknessModel = {
	/** The stroke, for the per-level inputs' accessible names ("Line
	 *  thickness for East") and the reset link. */
	noun: string
	value: number
	/** What the reset link returns the single value to. */
	resetTo: number
	changed: boolean
	min: number
	max?: number
	/** Snap typed values into [min, max] instead of ignoring them. */
	clamp?: boolean
	set: (n: number) => void
	/** Back to the default, where that is "follow another part" and not a
	 *  number to write (a dot map's regions follow its points). Absent =
	 *  `set(resetTo)`. */
	reset?: () => void
	/** Present where the stroke's storage can hold one value per level of a
	 *  variable. Whether "Vary by" is OFFERED is the section's
	 *  (`SizeSection.varyBy`): a line can vary, an area chart's edge too. */
	varyBy?: {
		/** The variable in effect (null = one thickness). */
		field: string | null
		/** A derived entry offered after the variables ("Interval ends"), and
		 *  whether it is the pick (`varies`: in effect now; `note`: kept but
		 *  changing nothing, and why). */
		derived?: {
			option: { value: string; label: string } | null
			picked: boolean
			varies: boolean
			note: string | null
			pick: () => void
		}
		/** The variables offered. */
		fields: string[]
		levels: string[]
		/** A level's name where its stored key is not (Intervals: "0" reads
		 *  "ci_low – ci_high"). Absent = the key. */
		labelOf?: (level: string) => string
		/** What a level draws with no thickness of its own, shown and reset
		 *  to (Intervals: a thick error bar's 2.5 ×). Absent = the single. */
		levelDefault?: (level: string) => number
		/** A level's reset, where it drops the level's own thickness rather
		 *  than writing the default (Intervals stores only edits). Absent =
		 *  `setFor(level, default)`. */
		resetFor?: (level: string) => void
		byValue: Record<string, number>
		pick: (field: string | null) => void
		setFor: (level: string, n: number) => void
		/** Why the pick is not in effect on this chart (`notInEffectAtom`),
		 *  or null. */
		offNote?: string | null
		/** A NUMBER picked: the widths its lowest and highest values draw at
		 *  (no per-level rows). */
		numeric?: {
			range: ThicknessRange
			set: (range: ThicknessRange) => void
			reset: () => void
			changed: boolean
		}
	}
}

const rangeIs = (a: ThicknessRange, b: ThicknessRange) => a.min === b.min && a.max === b.max

/** Field types and levels of the data set being charted. */
const useFieldLevels = () => {
	const dataset = useCurrentDatasetView()
	const fieldOverrides = useAtomValue(currentFieldOverridesAtom)
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const typeOf = (name: string): FieldType =>
		dataset ? effectiveType(dataset, name, fieldOverrides) : "categorical"
	return {
		has: (name: string): boolean => !!dataset?.fields.some((f) => f.name === name),
		names: (dataset?.fields ?? []).map((f) => f.name),
		typeOf,
		// Distinct levels in the Fields panel's pinned order, parsed through
		// the effective type so the keys match what the renderers key on.
		levelsOf: (name: string): string[] =>
			dataset ? fieldLevels(dataset.rows, name, typeOf(name), levelOrders[name]) : [],
	}
}

/** The connecting line's thickness (`connection.thickness`). The stems
 *  follow it until they are given one of their own.
 *
 *  The "Vary by" position is DERIVED: `thicknessField` names the variable
 *  when one was picked; visuals saved before it existed carry only a
 *  populated `thicknessByValue`, which means "vary by the connection
 *  field". A stored field that is gone from the data set draws as a single
 *  thickness, so it reads that way. */
const useLineThickness = (noun: string): ThicknessModel => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const encodings = useAtomValue(currentEncodingsAtom)
	const theme = useCurrentTheme()
	const fields = useFieldLevels()
	const lineOff = useNotInEffectNote("thickness:line")
	// Decision 12: a line is drawn one way, so its "Vary by" offers only
	// what stays the same along each line (and what's already picked).
	const perSeries = useSlotVaryByFilter("line", "thickness")

	const themeCfg = connectionConfigFromTheme(theme)
	const cfg: ConnectionConfig = { ...themeCfg, ...configs.connection }
	// Seed untouched fields from the THEME so the stored slice matches the
	// "changed" dot's baseline.
	const update = (next: Partial<ConnectionConfig>) =>
		setConfigs((prev) => ({
			...prev,
			connection: { ...connectionConfigFromTheme(theme), ...prev.connection, ...next },
		}))

	const connectionField = encodings.connection?.field ?? null
	const byValue = configs.connection?.thicknessByValue
	const stored = configs.connection?.thicknessField ?? null
	const field: string | null = stored
		? fields.has(stored)
			? stored
			: null
		: byValue && Object.keys(byValue).length > 0
			? connectionField
			: null
	const isNumber = field !== null && fields.typeOf(field) === "quantitative"
	const range = configs.connection?.thicknessRange ?? DEFAULT_LINE_THICKNESS_RANGE

	return {
		noun,
		value: cfg.thickness,
		resetTo: themeCfg.thickness,
		changed:
			valueChanged(configs.connection?.thickness, theme.connectionThickness) || field !== null,
		min: MIN_LINE_THICKNESS,
		// Negative typed input is ignored rather than snapped; 0 hides the
		// line (thickness is the switch).
		set: (n) => {
			if (n >= 0) update({ thickness: n })
		},
		varyBy: {
					field,
					offNote: lineOff(field),
					// A line's thickness is looked up off its first row, so any
					// variable constant along a line works — a number too, drawn
					// over a range of widths (Nancy, 2026-12-10).
					fields: fields.names.filter(
						(name) =>
							name === field ||
							(VARY_BY_TYPES_WITH_NUMBERS.has(fields.typeOf(name)) && perSeries(name, field))
					),
					levels: field && !isNumber ? fields.levelsOf(field) : [],
					byValue: byValue ?? {},
					numeric: isNumber
						? {
								range,
								set: (thicknessRange) => update({ thicknessRange }),
								reset: () => update({ thicknessRange: DEFAULT_LINE_THICKNESS_RANGE }),
								changed: !rangeIs(range, DEFAULT_LINE_THICKNESS_RANGE),
							}
						: undefined,
					// Picking a category SEEDS every level at the single value
					// (identical until one is edited), a number its range;
					// "— none —" clears both.
					pick: (next) => {
						if (next === null) {
							update({ thicknessField: null, thicknessByValue: {} })
							return
						}
						const seeded = thicknessVaryByPick({
							type: fields.typeOf(next),
							levels: () => fields.levelsOf(next),
							thickness: cfg.thickness,
							range: configs.connection?.thicknessRange,
							defaultRange: DEFAULT_LINE_THICKNESS_RANGE,
						})
						update({
							thicknessField: next,
							thicknessByValue: seeded.byValue,
							...(seeded.range ? { thicknessRange: seeded.range } : {}),
						})
					},
					setFor: (level, n) => {
						if (n >= 0) update({ thicknessByValue: { ...(byValue ?? {}), [level]: n } })
					},
				},
	}
}

/** Line segments' thickness (`length.segmentThickness`), single or by a
 *  variable. */
const useSegmentThickness = (noun: string): ThicknessModel => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const fields = useFieldLevels()
	const length = configs.length ?? DEFAULT_LENGTH_CONFIG
	const thickness = length.segmentThickness ?? DEFAULT_SEGMENT_THICKNESS
	const update = (next: Partial<LengthConfig>) =>
		setConfigs((prev) => ({
			...prev,
			length: { ...(prev.length ?? DEFAULT_LENGTH_CONFIG), ...next },
		}))
	const stored = length.segmentThicknessField ?? null
	const field = stored && fields.has(stored) ? stored : null
	const isNumber = field !== null && fields.typeOf(field) === "quantitative"
	const range = length.segmentThicknessRange ?? DEFAULT_LINE_THICKNESS_RANGE
	return {
		noun,
		value: thickness,
		resetTo: DEFAULT_SEGMENT_THICKNESS,
		changed: thickness !== DEFAULT_SEGMENT_THICKNESS || !!field,
		min: MIN_LINE_THICKNESS,
		// Negative typed input is ignored; 0 hides the segments.
		set: (n) => {
			if (n >= 0) update({ segmentThickness: n })
		},
		varyBy: {
			field,
			fields: fields.names.filter((name) => VARY_BY_TYPES_WITH_NUMBERS.has(fields.typeOf(name))),
			levels: field && !isNumber ? fields.levelsOf(field) : [],
			byValue: length.segmentThicknessByValue ?? {},
			numeric: isNumber
				? {
						range,
						set: (segmentThicknessRange) => update({ segmentThicknessRange }),
						reset: () => update({ segmentThicknessRange: DEFAULT_LINE_THICKNESS_RANGE }),
						changed: !rangeIs(range, DEFAULT_LINE_THICKNESS_RANGE),
					}
				: undefined,
			pick: (next) => {
				if (next === null) {
					update({ segmentThicknessField: null, segmentThicknessByValue: {} })
					return
				}
				const seeded = thicknessVaryByPick({
					type: fields.typeOf(next),
					levels: () => fields.levelsOf(next),
					thickness,
					range: length.segmentThicknessRange,
					defaultRange: DEFAULT_LINE_THICKNESS_RANGE,
				})
				update({
					segmentThicknessField: next,
					segmentThicknessByValue: seeded.byValue,
					...(seeded.range ? { segmentThicknessRange: seeded.range } : {}),
				})
			},
			setFor: (level, n) => {
				if (n >= 0)
					update({
						segmentThicknessByValue: { ...(length.segmentThicknessByValue ?? {}), [level]: n },
					})
			},
		},
	}
}

/** The shape slice, seeded from the theme like the Shape panel's writes. */
const useShapeConfig = () => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const theme = useCurrentTheme()
	const cfg: ShapeConfig = { ...shapeConfigFromTheme(theme), ...configs.shape }
	const update = (next: Partial<ShapeConfig>) =>
		setConfigs((prev) => ({
			...prev,
			shape: { ...shapeConfigFromTheme(theme), ...prev.shape, ...next },
		}))
	return { cfg, update, theme }
}

/** The marks' own outline (`shape.outlineWidth`): a point's ring, a bar's,
 *  slice's, cell's, region's or node's outline. It can vary by a variable
 *  (`outlineWidthField` / `outlineWidthByValue`): each mark takes its
 *  level's thickness, a mark built from many rows reading its first. On a
 *  flow diagram only the endpoint columns have a value per node, so only
 *  they are offered (`useVaryByFieldFilter`). */
const useOutlineThickness = (noun: string): ThicknessModel => {
	const { cfg, update, theme } = useShapeConfig()
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const fields = useFieldLevels()
	const ringOff = useNotInEffectNote("thickness:pointOutline")
	const canVary = useVaryByFieldFilter()
	// "Interval ends": each end of a Segment takes its variable's outline
	// thickness (lib/intervalEnds); kept listed after it lapses.
	const { plan: intervalPlan } = useIntervalPlan()
	const intervalEnds = useIntervalEnds()
	const endsPicked = intervalEndsPartSourceOf(configs, "outlineWidth")
	const endsVaries = endsPicked && intervalEnds.levels.length > 0
	const endsOption = intervalEnds.options("outlineWidth")[0] ?? null
	const stored = cfg.outlineWidthField ?? null
	const field = stored && fields.has(stored) ? stored : null
	const byValue = cfg.outlineWidthByValue ?? {}
	const isNumber = field !== null && fields.typeOf(field) === "quantitative"
	const range = cfg.outlineWidthRange ?? DEFAULT_OUTLINE_THICKNESS_RANGE
	return {
		noun,
		value: cfg.outlineWidth,
		resetTo: theme.outlineWidth,
		changed: valueChanged(cfg.outlineWidth, theme.outlineWidth) || field !== null || endsPicked,
		min: 0,
		max: OUTLINE_THICKNESS_MAX,
		clamp: true,
		set: (outlineWidth) => update({ outlineWidth }),
		varyBy: {
			field,
			offNote: ringOff(field),
			derived: {
				option:
					endsOption ??
					(endsPicked ? { value: INTERVAL_ENDS_OPTION_VALUE, label: INTERVAL_ENDS_LABEL } : null),
				picked: endsPicked,
				varies: endsVaries,
				note: intervalEndsPartLapsed(configs, "outlineWidth", intervalPlan)
					? intervalEndsLapsedHelp("outlineWidth")
					: null,
				pick: () =>
					setConfigs((prev) =>
						withIntervalEndsPartPicked(prev, "outlineWidth", { levels: intervalEnds.levels, theme })
					),
			},
			fields: fields.names.filter(
				(name) => VARY_BY_TYPES_WITH_NUMBERS.has(fields.typeOf(name)) && canVary(name, field)
			),
			levels: endsVaries ? intervalEnds.levels : field && !isNumber ? fields.levelsOf(field) : [],
			byValue,
			numeric: isNumber
				? {
						range,
						set: (outlineWidthRange) => update({ outlineWidthRange }),
						reset: () => update({ outlineWidthRange: DEFAULT_OUTLINE_THICKNESS_RANGE }),
						changed: !rangeIs(range, DEFAULT_OUTLINE_THICKNESS_RANGE),
					}
				: undefined,
			pick: (next) => {
				if (endsPicked) setConfigs((prev) => withoutIntervalEndsPart(prev, "outlineWidth"))
				if (next === null) {
					update({ outlineWidthField: null, outlineWidthByValue: {} })
					return
				}
				const seeded = thicknessVaryByPick({
					type: fields.typeOf(next),
					levels: () => fields.levelsOf(next),
					thickness: cfg.outlineWidth,
					range: cfg.outlineWidthRange,
					defaultRange: DEFAULT_OUTLINE_THICKNESS_RANGE,
				})
				update({
					outlineWidthField: next,
					outlineWidthByValue: seeded.byValue,
					...(seeded.range ? { outlineWidthRange: seeded.range } : {}),
				})
			},
			setFor: (level, n) => update({ outlineWidthByValue: { ...byValue, [level]: n } }),
		},
	}
}

/** The violin / box overlay's strokes (`shape.distributionOutlineWidth`),
 *  independent of the marks' own outline. */
const useViolinOutlineThickness = (noun: string): ThicknessModel => {
	const { cfg, update } = useShapeConfig()
	const dflt = DEFAULT_SHAPE_CONFIG.distributionOutlineWidth ?? 1
	return {
		noun,
		value: cfg.distributionOutlineWidth ?? dflt,
		resetTo: dflt,
		changed: valueChanged(cfg.distributionOutlineWidth, DEFAULT_SHAPE_CONFIG.distributionOutlineWidth),
		min: 0,
		max: OUTLINE_THICKNESS_MAX,
		clamp: true,
		set: (distributionOutlineWidth) => update({ distributionOutlineWidth }),
	}
}

/** The intervals' Interval line (`shape.intervalLineWidth`): error bars,
 *  a segment's line, ticks, a box's or a bar's outline. Untouched it draws
 *  at its Draw as's default (`intervalLineDefaultWidth`: the theme's
 *  Interval line / outline thickness, else 3 px for the strokes and 1 px
 *  for an outline), shown as the value; a value here is the
 *  intervals' own, kept across Draw as, and reset goes back to the default.
 *  Each interval mark is one row, so it can vary by a variable
 *  (`intervalLineWidthField` / `intervalLineWidthByValue`), each mark taking
 *  its row's level's thickness (`intervalLineWidthResolver`); picking one
 *  seeds every level at the value shown (`intervalLineWidthVaryBy`, the
 *  settings patch's pick too). */
const useIntervalLineThickness = (noun: string): ThicknessModel => {
	const { cfg, update, theme } = useShapeConfig()
	const [, setConfigs] = useAtom(currentChannelConfigsAtom)
	const fields = useFieldLevels()
	const plan = usePartsContext().interval
	const drawAs = plan?.drawAs ?? null
	const own = cfg.intervalLineWidth
	const auto = intervalLineDefaultWidth(drawAs, theme)
	const stored = cfg.intervalLineWidthField ?? null
	const field = stored && fields.has(stored) ? stored : null
	const byValue = cfg.intervalLineWidthByValue ?? {}
	// "Intervals" (lib/intervalsVariable): a thickness per interval, which
	// replaces the role factor — a thick error bar's 2.5 × is its level's
	// untouched thickness, shown and reset to here.
	const intervals = useIntervalsVariable()
	const intervalsPicked = intervals.picked("lineWidth")
	const intervalsActive = intervals.active("lineWidth")
	const intervalLevelList = intervals.levels("lineWidth")
	const levelOf = (key: string) => intervalLevelList.find((l) => l.key === key)
	return {
		noun,
		value: own ?? auto,
		resetTo: auto,
		changed: own !== undefined || field !== null || intervalsPicked,
		min: 0,
		max: OVERLAY_LINE_THICKNESS_MAX,
		clamp: true,
		set: (intervalLineWidth) => update({ intervalLineWidth }),
		reset: () => update({ intervalLineWidth: undefined }),
		varyBy: {
			field,
			derived: {
				option: intervals.option("lineWidth"),
				picked: intervalsPicked,
				varies: intervalsActive,
				note: intervals.note("lineWidth"),
				pick: () =>
					setConfigs((prev) => withIntervalsPartPicked(prev, "lineWidth", { plan, theme })),
			},
			fields: fields.names.filter(
				(name) => name === field || VARY_BY_TYPES.has(fields.typeOf(name))
			),
			levels: intervalsActive ? intervalLevelList.map((l) => l.key) : field ? fields.levelsOf(field) : [],
			labelOf: intervalsActive ? (key) => levelOf(key)?.label ?? key : undefined,
			levelDefault: intervalsActive
				? (key) => intervalLevelDefaultWidth(cfg, drawAs, levelOf(key)?.role ?? "single", theme)
				: undefined,
			resetFor: intervalsActive
				? (key) => {
						const { [key]: _removed, ...rest } = byValue
						update({ intervalLineWidthByValue: rest })
					}
				: undefined,
			byValue,
			pick: (next) => {
				if (intervalsPicked) setConfigs((prev) => withoutIntervalsPart(prev, "lineWidth"))
				update(intervalLineWidthVaryBy(cfg, next, next ? fields.levelsOf(next) : [], drawAs, theme, next ? fields.typeOf(next) : null))
			},
			setFor: (level, n) => update({ intervalLineWidthByValue: { ...byValue, [level]: n } }),
		},
	}
}

/** The regression line (`x.regression.strokeWidth`; the fit is y-on-x, so
 *  only the x axis carries it). */
const useRegressionThickness = (noun: string): ThicknessModel => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const theme = useCurrentTheme()
	const themeRegression: RegressionConfig =
		axisConfigFromTheme(theme, "x").regression ?? DEFAULT_REGRESSION_CONFIG
	const regression: RegressionConfig = { ...themeRegression, ...configs.x?.regression }
	return {
		noun,
		value: regression.strokeWidth,
		resetTo: themeRegression.strokeWidth,
		changed: valueChanged(configs.x?.regression?.strokeWidth, themeRegression.strokeWidth),
		min: 0,
		max: OVERLAY_LINE_THICKNESS_MAX,
		clamp: true,
		// The same theme-seeding merge the X-axis panel uses, so untouched
		// fields keep matching the changed-dot baseline.
		set: (strokeWidth) =>
			setConfigs((prev) => ({
				...prev,
				x: {
					...axisConfigFromTheme(theme, "x"),
					...prev.x,
					regression: { ...regression, strokeWidth },
				},
			})),
	}
}

/** A dot map's regions (`shape.regionOutlineWidth`). Untouched, they
 *  draw at the points' outline thickness, as they always have; a value
 *  here sets them apart, and reset goes back to following the points. */
const useRegionOutlineThickness = (noun: string): ThicknessModel => {
	const { cfg, update } = useShapeConfig()
	const own = cfg.regionOutlineWidth
	return {
		noun,
		value: own ?? cfg.outlineWidth,
		resetTo: cfg.outlineWidth,
		changed: own !== undefined,
		min: 0,
		max: OUTLINE_THICKNESS_MAX,
		clamp: true,
		set: (regionOutlineWidth) => update({ regionOutlineWidth }),
		reset: () => update({ regionOutlineWidth: undefined }),
	}
}

/** The stems that connect marks to an axis (`connection.stemThickness`).
 *  Untouched they draw at the line's thickness, as they always have; a
 *  value here sets them apart, and reset goes back to following it. */
const useStemThickness = (noun: string): ThicknessModel => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const theme = useCurrentTheme()
	const cfg: ConnectionConfig = { ...connectionConfigFromTheme(theme), ...configs.connection }
	const update = (next: Partial<ConnectionConfig>) =>
		setConfigs((prev) => ({
			...prev,
			connection: { ...connectionConfigFromTheme(theme), ...prev.connection, ...next },
		}))
	const own = configs.connection?.stemThickness
	return {
		noun,
		value: own ?? cfg.thickness,
		resetTo: cfg.thickness,
		changed: own !== undefined,
		min: MIN_LINE_THICKNESS,
		set: (n) => {
			if (n >= 0) update({ stemThickness: n })
		},
		reset: () => update({ stemThickness: undefined }),
	}
}

/** The density curve's line (`shape.densityCurveOutlineWidth`). */
const useDensityCurveThickness = (noun: string): ThicknessModel => {
	const { cfg, update } = useShapeConfig()
	const value = cfg.densityCurveOutlineWidth ?? DEFAULT_DENSITY_CURVE_WIDTH
	return {
		noun,
		value,
		resetTo: DEFAULT_DENSITY_CURVE_WIDTH,
		changed: value !== DEFAULT_DENSITY_CURVE_WIDTH,
		min: 0,
		max: OVERLAY_LINE_THICKNESS_MAX,
		clamp: true,
		set: (densityCurveOutlineWidth) => update({ densityCurveOutlineWidth }),
	}
}

const THICKNESS_STORE: Record<SizeSection["kind"], (noun: string) => ThicknessModel> = {
	regionOutline: useRegionOutlineThickness,
	densityOutline: useDensityCurveThickness,
	outline: useOutlineThickness,
	line: useLineThickness,
	stem: useStemThickness,
	segment: useSegmentThickness,
	intervalLine: useIntervalLineThickness,
	violinOutline: useViolinOutlineThickness,
	regressionLine: useRegressionThickness,
}

/** The control every thickness section shows. */
const ThicknessControl = ({
	model,
	offerVaryBy,
}: {
	model: ThicknessModel
	offerVaryBy: boolean
}) => {
	const varyBy = offerVaryBy ? model.varyBy : undefined
	const derived = varyBy?.derived
	const single = (
		<div className="flex items-center gap-2 text-sm">
			<NumberInput
				label="Thickness"
				labelClassName={LABEL_COL}
				changed={model.changed}
				value={model.value}
				min={model.min}
				max={model.max}
				step={0.5}
				clamp={model.clamp}
				onChange={model.set}
				inputClassName="w-16"
				suffix="px"
			/>
			{(model.reset ? model.changed : model.value !== model.resetTo) && (
				<ResetLink
					ariaLabel={`Reset ${model.noun.toLowerCase()} thickness`}
					onClick={model.reset ?? (() => model.set(model.resetTo))}
				/>
			)}
		</div>
	)
	if (!varyBy) return single
	return (
		<div className="flex flex-col gap-2">
			<SelectInput
				label="Vary by"
				labelClassName={LABEL_COL}
				changed={varyBy.field !== null || !!derived?.picked}
				value={derived?.picked && derived.option ? derived.option.value : (varyBy.field ?? "")}
				options={[
					{ value: "", label: "— none —" },
					...varyBy.fields.map((name) => ({ value: name, label: name })),
					...(derived?.option ? [derived.option] : []),
				]}
				onChange={(next) =>
					derived?.option && next === derived.option.value
						? derived.pick()
						: varyBy.pick(next === "" ? null : next)
				}
				selectClassName="flex-1"
			/>
			{derived?.note && <p className="vc-help">{derived.note}</p>}
			{varyBy.offNote && (
				<p className="vc-help" data-not-in-effect>
					{varyBy.offNote}
				</p>
			)}
			{varyBy.field === null && !derived?.varies ? (
				single
			) : varyBy.numeric ? (
				// A number: its lowest value draws at the one width, its highest
				// at the other, linearly between.
				<div className="flex flex-col gap-1.5">
					{(["min", "max"] as const).map((end) => (
						<div key={end} className="flex items-center gap-2 text-sm">
							<NumberInput
								label={end === "min" ? "Min" : "Max"}
								labelClassName={LABEL_COL}
								changed={varyBy.numeric?.changed}
								value={varyBy.numeric?.range[end] ?? 0}
								min={model.min}
								max={model.max}
								step={0.5}
								clamp={model.clamp}
								onChange={(n) => {
									const r = varyBy.numeric?.range
									if (r && n >= 0) varyBy.numeric?.set({ ...r, [end]: n })
								}}
								inputClassName="w-16"
								suffix="px"
							/>
							{end === "max" && varyBy.numeric?.changed && (
								<ResetLink
									ariaLabel={`Reset ${model.noun.toLowerCase()} thickness range`}
									onClick={() => varyBy.numeric?.reset()}
								/>
							)}
						</div>
					))}
				</div>
			) : (
				<div className="flex flex-col gap-1.5">
					{varyBy.levels.map((level) => {
						const dflt = varyBy.levelDefault?.(level) ?? model.value
						const value = varyBy.byValue[level] ?? dflt
						const name = varyBy.labelOf?.(level) ?? level
						return (
							<div key={level} className="flex items-center gap-2 text-sm">
								<span className="w-24 shrink-0 truncate vc-text">
									{name}
								</span>
								<NumberInput
									label={`${model.noun} thickness for ${name}`}
									labelClassName="sr-only"
									value={value}
									min={model.min}
									max={model.max}
									step={0.5}
									clamp={model.clamp}
									onChange={(n) => varyBy.setFor(level, n)}
									inputClassName="w-16"
									suffix="px"
								/>
								{value !== dflt && (
									// Back to the level's default WITHOUT removing the key, so
									// a map saved before the field was stored stays populated
									// (its last key going would silently end "vary by").
									<ResetLink
										onClick={() =>
											varyBy.resetFor ? varyBy.resetFor(level) : varyBy.setFor(level, dflt)
										}
									/>
								)}
							</div>
						)
					})}
					{varyBy.levels.length === 0 && varyBy.field !== null && (
						<p className="vc-help">No {varyBy.field} values in the data yet.</p>
					)}
				</div>
			)}
		</div>
	)
}

const ThicknessSection = ({ section }: { section: SizeSection }) => {
	// One store per kind; a section's kind never changes (it is its key).
	const useThickness = THICKNESS_STORE[section.kind]
	const model = useThickness(section.title)
	const parts = useDrawnParts()
	return (
		<CollapsibleSubsection
			title={section.title}
			changed={model.changed}
			jumpId={sizeJumpId(section.kind)}
		>
			<ThicknessControl model={model} offerVaryBy={section.varyBy} />
			{section.kind === "stem" && !model.changed && parts.line && (
				<p className="vc-help">Following the line&apos;s thickness.</p>
			)}
			{section.kind === "regionOutline" && !model.changed && (
				<p className="vc-help">Following the points&apos; outline thickness.</p>
			)}
		</CollapsibleSubsection>
	)
}

/** The thickness sections of the chart being edited. Renders nothing when
 *  the chart draws no stroke with a thickness to set. */
export const SizeThicknessSections = () => {
	const ctx = usePartsContext()
	const sections = useMemo(() => sizeSections(ctx), [ctx])
	return (
		<>
			{sections.map((section) => (
				<ThicknessSection key={section.kind} section={section} />
			))}
		</>
	)
}
