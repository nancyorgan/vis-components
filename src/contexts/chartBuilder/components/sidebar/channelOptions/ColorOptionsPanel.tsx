import { useEffect, useMemo } from "react"
import { useAtom, useAtomValue } from "jotai"
import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	DEFAULT_CONNECTION_CONFIG,
	type HueConfig,
	type PaletteName,
} from "../../../lib/channelConfig"
import { channelAccepts } from "../../../lib/channels"
import { useVaryByFieldFilter } from "../../../store/useVaryByFieldFilter"
import { areaBodyAutoFill } from "../../../lib/colorSlotDefaults"
import { FOLLOW_LABEL } from "../../../lib/colorSlots"
import {
	GRADIENT_INTERPOLATIONS,
	type GradientInterpolation,
} from "../../../lib/colorInterpolate"
import { effectiveType } from "../../../lib/fieldType"
import {
	MEASURE_OPTION_VALUE,
	resolveHistogramMeasure,
} from "../../../lib/histogramMeasure"
import { resolveHierarchyIdField } from "../../../lib/buildHierarchy"
import { DEFAULT_HEXBIN_BIN_COUNT } from "../../../lib/hexbins"
import {
	HEXBIN_MEASURE_OPTION_VALUE,
	hexbinDerivedOptions,
	hexbinSourceForOptionValue,
	hexbinSourceOf,
} from "../../../lib/hexbinMeasure"
import {
	flowNodeNames,
	resolveFlowEndpoints,
} from "../../../lib/buildFlowGraph"
import {
	PACKED_MEASURE_OPTION_VALUE,
	hierarchyDepthLevels,
	isFlowModeId,
	isHierarchyModeId,
	packedDerivedOptions,
	packedSourceForOptionValue,
	packedSourceOf,
	topLevelGroupNames,
} from "../../../lib/packedMeasure"
import { useChartModeDef } from "../../../store/useChartModeDef"
import { useIntervalEnds } from "../../../store/useIntervalEnds"
import {
	INTERVAL_ENDS_LABEL,
	INTERVAL_ENDS_OPTION_VALUE,
	intervalEndsLapsedHelp,
	intervalEndsSourceForOptionValue,
	intervalEndsSourceOf,
	withIntervalEndsPicked,
} from "../../../lib/intervalEnds"
import {
	buildQuantHueConfigFromTheme,
	resolveGradientToConfig,
} from "../../../lib/hueDefaults"
import { pickHuePalette } from "../../../lib/paletteEdits"
import { keepLineFollowingColor, withLineFollowingColor } from "../../../lib/lineFollowsColor"
import { seedHueChannel, seedQuantHue } from "../../../lib/seedColorSlot"
import { resolveCategoricalPalette } from "../../../lib/themeConfig"
import { rgb as d3Rgb } from "d3-color"
import { StackModeRow } from "./StackModeRow"
import { ColorRulesEditor, markRuleHelp } from "../ColorRulesEditor"
import { preserveStackMode } from "../../../lib/stackMode"
import {
	CATEGORICAL_HUE_PALETTE,
	DIVERGING_PRESET_PALETTES,
	PALETTE_INTERPOLATORS,
	autoDivergingMid,
	parseValue,
} from "../../../lib/scales"
import type { CustomHueStop } from "../../../lib/channelConfig"
import type { FieldType } from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	type AtomValueType,
	type SetterOrUpdater,
	themeAtom,
} from "../../../store/atoms"
import { orderedLevels } from "../../../lib/smartSort"
import { uniqueFieldValues } from "../../../lib/uniqueFieldValues"
import { linkedCategoryColors } from "../../../lib/linkedHueColors"
import { adoptKeptAreaLine, dropKeptAreaLine, keptAreaLineColors } from "../../../lib/areaLineEdits"
import { useColorLink } from "../../../store/useColorLink"
import { useCurrentDatasetView } from "../../../store/useCurrentDatasetView"
import { useCurrentTheme } from "../../../store/useCurrentTheme"

import { ColorInput } from "../../../../../components/ui/ColorInput"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { NumberInput } from "../../../../../components/ui/NumberInput"
import { ResetLink } from "../../../../../components/ui/ResetLink"
import { SelectInput } from "../../../../../components/ui/SelectInput"
import { Select } from "../../../../../components/ui/Select"
import { IconButton } from "../../../../../components/ui/IconButton"

/** Sequential (single-progression) d3 presets — render with Low + High
 * swatches in the panel; edits transition to `customLinear`. */
const LINEAR_PRESETS: PaletteName[] = [
	"viridis",
	"plasma",
	"inferno",
	"magma",
	"blues",
]

/** Diverging d3 presets — render with Low + Mid + High swatches; edits
 * transition to `customDiverging` so the mid stop survives. The list
 * itself lives in lib/scales so the scale builder can center these on 0. */
const DIVERGING_PRESETS = DIVERGING_PRESET_PALETTES

const isDivergingPreset = (palette: string): boolean =>
	(DIVERGING_PRESETS as readonly string[]).includes(palette)

/** Numeric [min, max] of a quantitative field — feeds the gradient
 * editor's stop-value placeholders so the "auto" boxes show the values
 * the scale actually uses. Returns null for non-quantitative fields
 * (temporal stop boxes would show raw epoch numbers) and when nothing
 * parses. Memoized on `rows` identity (stable per dataset version). */
export const useQuantFieldExtent = (
	rows: readonly Record<string, unknown>[] | undefined,
	fieldName: string | null | undefined,
	type: FieldType | null | undefined,
): [number, number] | null =>
	useMemo(() => {
		if (!rows || !fieldName || type !== "quantitative") return null
		let lo = Infinity
		let hi = -Infinity
		for (const row of rows) {
			const v = parseValue(row[fieldName], "quantitative")
			if (typeof v !== "number") continue
			if (v < lo) lo = v
			if (v > hi) hi = v
		}
		return lo <= hi ? [lo, hi] : null
	}, [rows, fieldName, type])

const effectiveFieldType = (
	inferred: FieldType | undefined,
	override: FieldType | undefined,
): FieldType => override ?? inferred ?? "categorical"

/** Per-category color rows: a swatch (ColorInput) + palette-picker button +
 *  truncated value label + per-value reset. Shared by the fill-hue panel and
 *  the outline-hue panel so both stay in lockstep. The default color for each
 *  value cycles `scheme`; `colors` holds explicit per-value overrides. */
export const CategoricalSwatchList = ({
	values,
	labels,
	shown,
	scheme,
	colors,
	onSetColor,
	onResetColor,
	labelPrefix,
	order,
	orderType = "categorical",
	defaults,
}: {
	values: string[]
	/** Display names parallel to `values` (by discovery index) where a level's
	 *  stored key is not its name — the derived "Intervals" ("0" reads
	 *  "ci_low – ci_high"). Storage keys always use `values`. */
	labels?: string[]
	/** Only these levels get a row (a band draws only its series' first
	 *  rows' levels); every level keeps its palette position. Absent = all. */
	shown?: ReadonlySet<string>
	scheme: readonly string[]
	colors: Record<string, string>
	/** Per-value defaults that beat the `scheme` cycle — the palette
	 *  positions inherited from the Color mapping (`linkedCategoryColors`). */
	defaults?: Record<string, string>
	onSetColor: (value: string, color: string) => void
	onResetColor: (value: string) => void
	/** a11y label stem, e.g. "Color" → "Color for X" / "Pick palette color for X". */
	labelPrefix: string
	/** User-pinned field level order (from the Fields reorder UI). Reorders the
	 *  ROWS only; each value's palette slot stays keyed to its discovery index
	 *  so the swatch keeps matching the drawn mark. Omit for derived/override
	 *  sources with no backing field → discovery order. */
	order?: readonly string[]
	orderType?: FieldType
}) => (
	<div className="flex flex-col gap-1.5">
		{orderedLevels(values, orderType, order).map(({ value: v, index: i }) => {
			if (shown && !shown.has(v)) return null
			const defaultColor =
				defaults?.[v] ?? scheme[i % scheme.length] ?? CATEGORICAL_HUE_PALETTE[0]
			const active = colors[v] ?? defaultColor
			const isOverridden = colors[v] !== undefined
			const name = labels?.[i] ?? v
			return (
				<div key={v} className="flex items-center gap-2 text-sm">
					{/* Category name acts as the row's label column (w-24, matching
					 *  the dropdowns above) so the hex input + swatch line up with
					 *  the dropdown controls. Long names truncate with a tooltip. */}
					<span
						className="w-24 flex-shrink-0 truncate vc-text"
					>
						{name}
					</span>
					<ColorInput
						label={`${labelPrefix} for ${name}`}
						labelClassName="sr-only"
						value={active}
						onChange={(color) => onSetColor(v, color)}
						className="contents"
						palette={scheme}
						pickerLabel={`Pick palette ${labelPrefix.toLowerCase()} for ${name}`}
					/>
					{isOverridden && (
						<ResetLink onClick={() => onResetColor(v)} />
					)}
				</div>
			)
		})}
	</div>
)

export const ColorOptionsPanel = ({
	/** Hide the in-panel "Vary by" field selector. Area / filled-radar set the
	 * color field via the Color shelf row (it's the series), so the duplicate
	 * selector here is redundant. */
	hideVaryBy = false,
}: {
	hideVaryBy?: boolean
} = {}) => {
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const [encodings, setEncodings] = useAtom(currentEncodingsAtom)
	const [configs, setRawConfigs] = useAtom(currentChannelConfigsAtom)
	const theme = useCurrentTheme()

	const dataset = useCurrentDatasetView()
	const hueFieldName = encodings.hue?.field ?? null
	// Derived sources: Fill can vary by a computed quantity instead of a
	// field — the histogram bins' Count / Density (quantitative), or packed
	// circles' Top-level group (categorical). Mutually exclusive with
	// `field` (the setter below clears one when the other is set).
	const measureSource = encodings.hue?.measureSource ?? null
	const histSource =
		measureSource === "count" || measureSource === "density"
			? measureSource
			: null
	const packedSource = packedSourceOf(encodings.hue)
	const rootGroupActive = packedSource === "rootGroup"
	// Hexbin "Point count" — quantitative, colors through the gradient.
	const hexSource = hexbinSourceOf(encodings.hue)
	const histMeasure = dataset
		? resolveHistogramMeasure(
				encodings,
				(n) => effectiveType(dataset, n, overrides),
				configs,
			)
		: null
	const modeDef = useChartModeDef()
	// Flow diagrams color by NODE over the source∪target UNION domain (see
	// useFlowScaffold) — palette slots assign by position in that union, not
	// by position in the hue column's own values. Swatch rows must list the
	// same union in the same order, or the hex shown for a category drifts
	// from the drawn arc/ribbon color.
	const flowNodeValues = (() => {
		if (!isFlowModeId(modeDef.id) || !dataset || !hueFieldName) return null
		const { sourceField, targetField } = resolveFlowEndpoints(
			encodings,
			configs.connection,
			dataset
		)
		if (!sourceField || !targetField) return null
		if (hueFieldName !== sourceField && hueFieldName !== targetField) {
			return null
		}
		return flowNodeNames(dataset.rows, sourceField, targetField)
	})()
	const packedOptions = packedDerivedOptions(
		"hue",
		isHierarchyModeId(modeDef.id),
		!!encodings.connection?.field
	)
	const hexbinOptions = hexbinDerivedOptions(
		"hue",
		encodings,
		dataset ? (n) => effectiveType(dataset, n, overrides) : undefined
	)
	// "Interval ends" — the ends of intervals drawn as Segment, one color per
	// variable at an end (lib/intervalEnds). Kept while no Segment draws, as a
	// selection that changes nothing.
	const intervalEnds = useIntervalEnds()
	const endsSource = intervalEndsSourceOf(encodings.hue)
	const endsOptions = intervalEnds.options("hue")
	const endsActive = intervalEnds.active("hue")
	const endsLapsed = intervalEnds.lapsed("hue")
	const field = dataset?.fields.find((f) => f.name === hueFieldName)
	const type = hueFieldName
		? effectiveFieldType(field?.inferredType, overrides[hueFieldName])
		: "categorical"
	// Lines follow Color: a change made here to Color's own palette or
	// gradient carries a Line slot that was following Color along with it
	// (`lib/lineFollowsColor.ts`), so the lines keep their points' colors.
	const setConfigs: SetterOrUpdater<AtomValueType<typeof currentChannelConfigsAtom>> = (
		action
	) =>
		setRawConfigs((prev) =>
			keepLineFollowingColor(
				prev,
				typeof action === "function" ? action(prev) : action,
				hueFieldName,
				type,
				theme
			)
		)
	// Count / Density are quantitative scales; both packed derived sources
	// color through the palette machinery (Top-level group = categorical,
	// Nesting depth = ORDINAL — discrete levels, not a gradient).
	const isQuantitative =
		!!histSource ||
		!!hexSource ||
		type === "quantitative" ||
		type === "temporal"

	// Determine if quantitative hue config needs initialization from theme —
	// when a quantitative field OR a quantitative measure source is selected.
	const needsQuantInit =
		(!!hueFieldName || !!histSource || !!hexSource) &&
		isQuantitative &&
		configs.hue?.kind !== "quantitative"

	// Data extent for the gradient editor's stop-value placeholders. Only
	// direct quantitative field mappings — derived measures (hex/histogram
	// counts) compute their domains at render time, so those keep "auto".
	const hueDataExtent = useQuantFieldExtent(dataset?.rows, hueFieldName, type)

	// All hooks MUST be above this line — no early returns before hooks.
	useEffect(() => {
		if (!needsQuantInit) return
		setConfigs((prev) => seedQuantHue(prev, theme))
	}, [needsQuantInit]) // eslint-disable-line react-hooks/exhaustive-deps

	const update = (next: HueConfig) => {
		setConfigs((prev) => ({
			...prev,
			hue: preserveStackMode(prev.hue, next),
		}))
	}

	// "Vary by" selector — two-way bound to the TOP-LEVEL `hue` encoding (the
	// same field the shelf shows), so changing it here changes the shelf and
	// vice-versa. Mirrors the color slots / Outline subsections. The
	// `needsQuantInit` effect above seeds the gradient config when a
	// quantitative field is picked; the categorical panel is defensive about a
	// stale config, so just writing the field is enough.
	const canVary = useVaryByFieldFilter()
	const eligible = (dataset?.fields ?? []).filter(
		(f) =>
			channelAccepts("hue", overrides[f.name] ?? f.inferredType) &&
			canVary(f.name, encodings.hue?.field ?? null),
	)
	const varyByOptions = [
		{ value: "", label: "— none —" },
		...eligible.map((f) => ({ value: f.name, label: f.name })),
		// Histograms add ONE measure option matching the current measure mode
		// (Count or Density) — never both, so the dropdown can't disagree with
		// the measure axis.
		...(histMeasure
			? [
					{
						value: MEASURE_OPTION_VALUE[histMeasure.mode],
						label: histMeasure.mode === "density" ? "Density" : "Count",
					},
				]
			: []),
		// Packed circles add the hierarchy-derived options (Top-level group /
		// Nesting depth) — same list the encoding shelf's dropdown shows.
		...packedOptions.map(({ value, label }) => ({ value, label })),
		// Hexbins add "Point count" when x and y are both quantitative —
		// same list the encoding shelf's dropdown shows. Gating-lost
		// fallback: keep the selected option listed so the user can clear it.
		...hexbinOptions.map(({ value, label }) => ({ value, label })),
		...(hexSource && hexbinOptions.length === 0
			? [{ value: HEXBIN_MEASURE_OPTION_VALUE, label: "Point count" }]
			: []),
		// Interval ends, as the shelf offers it — kept listed after it lapses.
		...endsOptions,
		...(endsSource && endsOptions.length === 0
			? [{ value: INTERVAL_ENDS_OPTION_VALUE, label: INTERVAL_ENDS_LABEL }]
			: []),
	]
	const setHueField = (value: string) => {
		if (intervalEndsSourceForOptionValue(value)) {
			const next = withIntervalEndsPicked({ encodings, configs }, "hue", theme)
			setEncodings(next.encodings)
			setRawConfigs(next.configs)
			return
		}
		// A derived source picked → clear the field (mutually exclusive).
		if (
			value === MEASURE_OPTION_VALUE.count ||
			value === MEASURE_OPTION_VALUE.density
		) {
			const next = value === MEASURE_OPTION_VALUE.density ? "density" : "count"
			setEncodings((prev) => ({
				...prev,
				hue: { ...prev.hue, field: null, measureSource: next },
			}))
			return
		}
		const packed = packedSourceForOptionValue(value)
		if (packed) {
			setEncodings((prev) => ({
				...prev,
				hue: { ...prev.hue, field: null, measureSource: packed },
			}))
			return
		}
		const hexbin = hexbinSourceForOptionValue(value)
		if (hexbin) {
			setEncodings((prev) => ({
				...prev,
				hue: { ...prev.hue, field: null, measureSource: hexbin },
			}))
			return
		}
		// A field (or "— none —") → clear any measure source.
		setEncodings((prev) => ({
			...prev,
			hue: {
				...prev.hue,
				field: value === "" ? null : value,
				measureSource: undefined,
			},
		}))
		// As the Color shelf pick does: seed the Color scale for the field's
		// kind, and on a line chart the lines follow the new Color variable.
		if (value !== "" && dataset) {
			const t = effectiveType(dataset, value, overrides)
			const next = { ...encodings, hue: { field: value } }
			const previous = { hueField: hueFieldName, configs }
			setRawConfigs((prev) =>
				withLineFollowingColor(seedHueChannel(prev, t, theme), next, t, theme, previous)
			)
		}
	}

	const varyByValue = histSource
		? MEASURE_OPTION_VALUE[histSource]
		: packedSource
			? PACKED_MEASURE_OPTION_VALUE[packedSource]
			: hexSource
				? HEXBIN_MEASURE_OPTION_VALUE
				: endsSource
					? INTERVAL_ENDS_OPTION_VALUE
					: (hueFieldName ?? "")
	const varyBy = (
		<SelectInput
			label="Vary by"
			labelClassName={LABEL_COL}
			value={varyByValue}
			options={varyByOptions}
			onChange={setHueField}
			disabled={!dataset}
			selectClassName="flex-1"
		/>
	)

	// Conditional fill rules (`fillColorRules`) — the same "+ Add color rule"
	// editor Outline and Line carry. Offered with or without a variable
	// mapped: an implicit rule (`> 0`) tests the mapped value (a derived
	// source's value for Count / Density / Nesting depth), a `{Variable}`
	// rule tests the mark's rows either way. Hidden where the renderer draws
	// no rule-aware fill: hexbins (cells carry no rows) and flow diagrams
	// (nodes are colored by name over the endpoint union).
	const rulesApply = !hexSource && !isFlowModeId(modeDef.id)
	const fillRules = (palette: readonly string[] | undefined) =>
		rulesApply ? (
			<ColorRulesEditor
				rules={configs.fillColorRules ?? []}
				onChange={(fillColorRules) =>
					setConfigs((prev) => ({ ...prev, fillColorRules }))
				}
				defaultColor={configs.defaultFill ?? theme.defaultFill}
				palette={palette}
				ruleLabel="fill"
				help={markRuleHelp(
					"fill",
					varyByValue === ""
						? null
						: (varyByOptions.find((o) => o.value === varyByValue)?.label ??
								varyByValue)
				)}
			/>
		) : null

	// --- SINGLE COLOR (no field and no measure source mapped) ---
	// An Interval ends pick with no Segment drawing changes nothing: the
	// marks take the single color, which is what this shows, and says why.
	if (!dataset || (!hueFieldName && (!measureSource || endsLapsed))) {
		const currentFill = configs.defaultFill ?? theme.defaultFill
		// An area chart's body, left on the theme's color, draws the theme's
		// FILL color for it (a pale body under the line): the swatch shows
		// what is drawn. A color picked here is stored and drawn as picked.
		const autoFill = areaBodyAutoFill(modeDef, encodings, configs, theme)
		// On-palette shortcut beside the open-ended picker: the chart's picked
		// categorical palette when one is stored, else the theme default.
		const singleColorScheme =
			theme.categoricalPalettes.find(
				(p) =>
					p.id ===
					(configs.categoricalPaletteId ?? theme.defaultCategoricalPaletteId),
			)?.colors ??
			configs.categoricalPalette ??
			CATEGORICAL_HUE_PALETTE
		return (
			<div className="flex flex-col gap-2">
				{!hideVaryBy && varyBy}
				{endsLapsed && <p className="vc-help">{intervalEndsLapsedHelp("hue")}</p>}
				<div className="flex flex-wrap items-center gap-2">
					<ColorInput
						label="Color"
						labelClassName={LABEL_COL}
						value={autoFill ?? currentFill}
						onChange={(defaultFill) =>
							setConfigs((prev) => ({ ...prev, defaultFill }))
						}
						palette={singleColorScheme}
						pickerLabel="Pick palette color"
					/>
					{currentFill !== theme.defaultFill && (
						<ResetLink
							onClick={() =>
								setConfigs((prev) => ({
									...prev,
									defaultFill: theme.defaultFill,
								}))
							}
						/>
					)}
				</div>
				{fillRules(singleColorScheme)}
			</div>
		)
	}

	// Stack-mode toggle is hosted by `StackModeRow`, which gates on its
	// channel being the highest-precedence MAPPED color channel (hue
	// always wins precedence when mapped) and on the chart mode
	// supporting stacking. The shared component lets non-hue panels
	// (Pattern, etc.) reuse the same control when they own layout.
	// --- FIELD MAPPED ---
	// Fill only. For area / filled-radar the OUTLINE color is a separate sibling
	// subheader (`AreaRadarOutlinePanel`, rendered by ColorPanel), not nested
	// here — so the Color menu reads "Fill" / "Outline" as peers.
	return (
		<div className="flex flex-col gap-3">
			{!hideVaryBy && varyBy}
			{/* The measure source colors a single slice per bin (no grouping
			    field), so stacking is N/A — only show the stack toggle for a
			    real field mapping. */}
			{!measureSource && <StackModeRow channel="hue" />}
			{hexSource ? (
				<>
					<QuantitativePanel
						hueConfig={configs.hue}
						theme={theme}
						update={update}
					/>
					<NumberInput
						label="Bins"
						labelClassName={LABEL_COL}
						value={configs.hexbin?.binCount ?? DEFAULT_HEXBIN_BIN_COUNT}
						onChange={(binCount) =>
							setConfigs((prev) => ({
								...prev,
								hexbin: { ...prev.hexbin, binCount },
							}))
						}
						min={2}
						max={100}
						step={1}
						clamp
						changed={
							configs.hexbin?.binCount != null &&
							configs.hexbin.binCount !== DEFAULT_HEXBIN_BIN_COUNT
						}
					/>
					<p className="vc-help">
						Each hexagon is colored by the number of points inside it.
					</p>
				</>
			) : histSource ? (
				<>
					<QuantitativePanel
						hueConfig={configs.hue}
						theme={theme}
						update={update}
					/>
					<p className="vc-help">
						Each bin is colored by its{" "}
						{histSource === "density" ? "density" : "count"}.
					</p>
				</>
			) : packedSource === "depth" ? (
				<>
					<CategoricalPanel
						dataset={dataset}
						hueFieldName={null}
						valuesOverride={hierarchyDepthLevels(
							dataset.rows,
							encodings.connection?.field ?? "",
							resolveHierarchyIdField(
								configs.connection?.hierarchyIdField,
								dataset.rows,
								dataset.fields.map((f) => f.name),
								encodings.connection?.field ?? "",
								encodings.area?.field ?? null
							),
							encodings.area?.field ?? null
						)}
						type="ordinal"
						configs={configs}
						theme={theme}
						setConfigs={setConfigs}
						update={update}
					/>
					<p className="vc-help">
						Circles are colored by nesting level (1 = outermost), derived
						from the hierarchy, no extra column needed.
					</p>
				</>
			) : endsActive ? (
				<>
					<CategoricalPanel
						dataset={dataset}
						hueFieldName={null}
						valuesOverride={intervalEnds.levels}
						type="categorical"
						configs={configs}
						theme={theme}
						setConfigs={setConfigs}
						update={update}
					/>
					<p className="vc-help">
						Each end of a segment takes the color of the variable it shows. The
						segment&apos;s line is the Interval line.
					</p>
				</>
			) : rootGroupActive ? (
				<>
					<CategoricalPanel
						dataset={dataset}
						hueFieldName={null}
						valuesOverride={topLevelGroupNames(
							dataset.rows,
							encodings.connection?.field ?? "",
							resolveHierarchyIdField(
								configs.connection?.hierarchyIdField,
								dataset.rows,
								dataset.fields.map((f) => f.name),
								encodings.connection?.field ?? "",
								encodings.area?.field ?? null
							),
							encodings.area?.field ?? null
						)}
						type="categorical"
						configs={configs}
						theme={theme}
						setConfigs={setConfigs}
						update={update}
					/>
					<p className="vc-help">
						Every circle takes its outermost group&apos;s color, derived
						from the hierarchy, no extra column needed. Vary Saturation,
						Brightness, or Opacity by Nesting depth to distinguish levels.
					</p>
				</>
			) : isQuantitative ? (
				<QuantitativePanel
					hueConfig={configs.hue}
					theme={theme}
					update={update}
					dataExtent={hueDataExtent}
				/>
			) : (
				<CategoricalPanel
					dataset={dataset}
					hueFieldName={hueFieldName}
					valuesOverride={flowNodeValues ?? undefined}
					type={type}
					configs={configs}
					theme={theme}
					setConfigs={setConfigs}
					update={update}
				/>
			)}
			{fillRules(
				// The categorical palette in use (a picked scheme, else the
				// theme default); gradients have no swatch list to offer.
				isQuantitative
					? undefined
					: (configs.categoricalPalette ??
							theme.categoricalPalettes.find(
								(p) => p.id === theme.defaultCategoricalPaletteId
							)?.colors)
			)}
		</div>
	)
}

// ---------------------------------------------------------------------------
// Categorical sub-component (no hooks of its own — safe to render conditionally)
// ---------------------------------------------------------------------------

const CategoricalPanel = ({
	dataset,
	hueFieldName,
	valuesOverride,
	type,
	configs,
	theme,
	setConfigs,
	update,
}: {
	dataset: {
		rows: Array<Record<string, string>>
		fields: Array<{ name: string }>
	}
	/** Null only when `valuesOverride` supplies the category list (the
	 * derived "Top-level group" source has no backing field). */
	hueFieldName: string | null
	/** Category list for DERIVED sources (packed circles' top-level group
	 * names) — the per-value override grid and palette cycling key on
	 * these instead of a field's values. */
	valuesOverride?: string[]
	type: FieldType
	configs: AtomValueType<typeof currentChannelConfigsAtom>
	theme: AtomValueType<typeof themeAtom>
	setConfigs: SetterOrUpdater<AtomValueType<typeof currentChannelConfigsAtom>>
	update: (next: HueConfig) => void
}) => {
	const cfg =
		configs.hue?.kind === "categorical"
			? configs.hue
			: DEFAULT_CATEGORICAL_HUE_CONFIG
	const uniqueValues =
		valuesOverride ??
		(hueFieldName ? uniqueFieldValues(dataset.rows, hueFieldName, { type }) : [])
	// Ordinal hue values read from the theme's ordinal palette list first
	// (sequential / ordered ramps read as ordered), but the categorical
	// palettes are OFFERED too — an ordered variable with few levels (e.g.
	// packed circles' nesting depth) often wants distinct hues rather than
	// a ramp. The chosen palette's colors are snapshotted into
	// `ordinalPalette` either way, so the renderer doesn't care which list
	// it came from. Categorical fields use the categorical list alone.
	// The per-value override grid is the same for both.
	const isOrdinal = type === "ordinal"
	const palettesForType = isOrdinal
		? [...theme.ordinalPalettes, ...theme.categoricalPalettes]
		: theme.categoricalPalettes
	const currentPaletteId = isOrdinal
		? (configs.ordinalPaletteId ?? theme.defaultOrdinalPaletteId)
		: (configs.categoricalPaletteId ?? theme.defaultCategoricalPaletteId)
	const resolvedPalette = palettesForType.find((p) => p.id === currentPaletteId)
	const scheme =
		resolvedPalette?.colors ??
		(isOrdinal ? configs.ordinalPalette : configs.categoricalPalette) ??
		CATEGORICAL_HUE_PALETTE

	// Derived sources (packed-circles group names via `valuesOverride`) have no
	// backing field, so there's no pinned order to follow — discovery order.
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const levelOrder =
		valuesOverride || !hueFieldName ? undefined : levelOrders[hueFieldName]

	const setColor = (value: string, color: string) => {
		update({ ...cfg, colors: { ...cfg.colors, [value]: color } })
	}
	const resetColor = (value: string) => {
		const { [value]: _removed, ...rest } = cfg.colors
		update({ ...cfg, colors: rest })
	}
	const changePalette = (paletteId: string) =>
		setConfigs((prev) => pickHuePalette(prev, theme, paletteId, type))
	const FillPaletteDropdown = palettesForType.length > 1 && (
		<SelectInput
			label="Palette"
			labelClassName={LABEL_COL}
			value={currentPaletteId}
			options={palettesForType.map((p) => ({
				value: p.id,
				label: p.name,
			}))}
			onChange={(id) => changePalette(id)}
			selectClassName="flex-1"
		/>
	)

	const FillSwatches = (
		<CategoricalSwatchList
			values={uniqueValues}
			scheme={scheme}
			colors={cfg.colors}
			onSetColor={setColor}
			onResetColor={resetColor}
			labelPrefix="Color"
			order={levelOrder}
			orderType={type}
		/>
	)

	// Fill controls only. The OUTLINE editor for area / filled-radar lives in a
	// sibling "Outline" subheader (`AreaRadarOutlinePanel`, rendered by
	// ColorPanel) so the two read as peers — not Outline nested under Fill.
	return (
		<div className="flex flex-col gap-3">
			{FillPaletteDropdown}
			{FillSwatches}
		</div>
	)
}

/** Outline (line-stroke) color editor for AREA and filled-RADAR charts.
 *  ColorPanel renders this in its OWN "Outline" subheader, a sibling of "Fill"
 *  (not nested under it). The outline is colored per layer/polygon by the SAME
 *  hue field as the fill (one layer = one hue value), so there is no
 *  independent "Vary by" — fill and outline are linked. The user picks a
 *  palette (default "Match fill", which inherits each layer's fill color;
 *  "Single color" strokes every layer uniformly) plus optional per-value
 *  overrides. Storage lives on `connection.linePalette` / `connection.lineColors`
 *  / `connection.strokeColor`, which AreaPlot/RadarPlot already read. Renders
 *  nothing unless a categorical/ordinal hue field is mapped (the per-value grid
 *  only makes sense then — mirrors the Fill swatch editor). */
/** Sentinel dropdown value for the area/radar outline "Single color" mode.
 *  Never stored — the mode is derived from `connection.strokeColor`. */
const SINGLE_OUTLINE_COLOR = "__single__"

export const AreaRadarOutlinePanel = () => {
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const encodings = useAtomValue(currentEncodingsAtom)
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const theme = useCurrentTheme()
	const dataset = useCurrentDatasetView()
	const colorLink = useColorLink()

	const hueFieldName = encodings.hue?.field ?? null
	const field = dataset?.fields.find((f) => f.name === hueFieldName)
	const type = hueFieldName
		? effectiveFieldType(field?.inferredType, overrides[hueFieldName])
		: "categorical"
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const levelOrder = hueFieldName ? levelOrders[hueFieldName] : undefined
	// One line color says what the lines are: a Line item kept from a line
	// chart (`areaLineEdits`) goes.
	const setStrokeColor = (strokeColor: string | null) =>
		setConfigs((prevConfigs) => {
			const prev = dropKeptAreaLine(prevConfigs)
			return {
				...prev,
				connection: {
					...(prev.connection ?? DEFAULT_CONNECTION_CONFIG),
					strokeColor,
					// Per-layer outline overrides (a separate line palette / per-value
					// colors) out-rank `strokeColor` in the renderer. Without a
					// categorical hue they're vestigial — left over from a hue that was
					// mapped, given an outline palette, then unmapped — so a single
					// color set here would silently do nothing. Clear them so the
					// single color is authoritative.
					linePaletteId: null,
					linePalette: null,
					lineColors: {},
				},
			}
		})

	// Per-value outline colors only make sense over discrete categories — same
	// gate as the fill swatch grid. Without a discrete hue field (no field, or a
	// quantitative/temporal one) there are no per-layer categories to color, so
	// fall back to a single outline color that applies to every layer's stroke —
	// mirroring the Fill subheader's single-color swatch. `connection.strokeColor`
	// is `null` by default, which inherits each layer's fill ("reset" returns to it); a
	// concrete value overrides every stroke uniformly.
	const hasCategoricalHue =
		!!dataset &&
		!!hueFieldName &&
		type !== "quantitative" &&
		type !== "temporal"
	if (!hasCategoricalHue) {
		const defaultFill = configs.defaultFill ?? theme.defaultFill
		const strokeColor = configs.connection?.strokeColor ?? null
		return (
			<div className="flex flex-wrap items-center gap-2">
				<ColorInput
					label="Color"
					labelClassName={LABEL_COL}
					value={strokeColor ?? defaultFill}
					onChange={(c) => setStrokeColor(c)}
				/>
				{strokeColor !== null && (
					<ResetLink onClick={() => setStrokeColor(null)} />
				)}
			</div>
		)
	}

	const cfg =
		configs.hue?.kind === "categorical"
			? configs.hue
			: DEFAULT_CATEGORICAL_HUE_CONFIG
	const uniqueValues = uniqueFieldValues(dataset.rows, hueFieldName, { type })
	const isOrdinal = type === "ordinal"
	const palettesForType = isOrdinal
		? theme.ordinalPalettes
		: theme.categoricalPalettes
	const currentPaletteId = isOrdinal
		? (configs.ordinalPaletteId ?? theme.defaultOrdinalPaletteId)
		: (configs.categoricalPaletteId ?? theme.defaultCategoricalPaletteId)
	const resolvedPalette = palettesForType.find((p) => p.id === currentPaletteId)
	const scheme =
		resolvedPalette?.colors ??
		(isOrdinal ? configs.ordinalPalette : configs.categoricalPalette) ??
		CATEGORICAL_HUE_PALETTE

	const lineColors = configs.connection?.lineColors ?? {}
	// A Line item kept from a line chart still colors the edges
	// (`areaLineEdits`): the rows show what it draws, and the first edit
	// turns it into the rows' own picks, so every row stays editable.
	const keptOf = (c: typeof configs) =>
		keptAreaLineColors({ configs: c, encodings, hueType: type, rows: dataset.rows })
	const kept = keptOf(configs)
	const adopt = (c: typeof configs) => adoptKeptAreaLine(c, keptOf(c))
	const setLineColor = (value: string, color: string) =>
		setConfigs((prevConfigs) => {
			const prev = adopt(prevConfigs)
			return {
				...prev,
				connection: {
					...(prev.connection ?? DEFAULT_CONNECTION_CONFIG),
					lineColors: { ...(prev.connection?.lineColors ?? {}), [value]: color },
				},
			}
		})
	const resetLineColor = (value: string) =>
		setConfigs((prevConfigs) => {
			const prev = adopt(prevConfigs)
			const current = prev.connection?.lineColors ?? {}
			const { [value]: _removed, ...rest } = current
			return {
				...prev,
				connection: prev.connection
					? { ...prev.connection, lineColors: rest }
					: prev.connection,
			}
		})

	// "Match fill" (default) clears the line palette so each outline inherits its
	// layer's fill color; "Single color" strokes every layer with one uniform
	// color (`connection.strokeColor`, which the renderer already ranks below
	// per-value overrides and above the fill); a named palette colors the
	// outlines from it instead. The dropdown value is DERIVED — a set
	// `strokeColor` means single-color mode, so no extra mode field is stored.
	const strokeColor = configs.connection?.strokeColor ?? null
	const isSingleColor = strokeColor !== null
	const linkedLineDefaults = linkedCategoryColors(
		colorLink,
		hueFieldName,
		configs.connection?.linePalette
	)
	const linePaletteOptions = [
		// Untouched, each line takes its layer's fill color.
		{ value: "", label: FOLLOW_LABEL },
		// "— none —" = one uniform color, the convention every Vary-by /
		// palette dropdown uses for its single-color choice.
		{ value: SINGLE_OUTLINE_COLOR, label: "— none —" },
		...theme.categoricalPalettes.map((p) => ({ value: p.id, label: p.name })),
	]
	const paletteValue = isSingleColor
		? SINGLE_OUTLINE_COLOR
		: (configs.connection?.linePaletteId ?? "")
	// Seed the single color from the same fallback the no-hue swatch displays,
	// so switching modes starts from a familiar color. Per-value overrides
	// out-rank `strokeColor` in the renderer, so entering single-color mode
	// CLEARS them (same as the no-hue branch) — otherwise levels left over from
	// a palette pick would silently override the single color — and the
	// per-value rows are hidden while in this mode.
	const singleColorSeed = configs.defaultFill ?? theme.defaultFill
	// A palette (or one color) picked says what the lines are: a kept Line
	// item goes.
	const changeLinePalette = (id: string) =>
		setConfigs((prevConfigs) => {
			const prev = dropKeptAreaLine(prevConfigs)
			const single = id === SINGLE_OUTLINE_COLOR
			const pal =
				id && !single
					? (theme.categoricalPalettes.find((p) => p.id === id) ?? null)
					: null
			return {
				...prev,
				connection: {
					...(prev.connection ?? DEFAULT_CONNECTION_CONFIG),
					strokeColor: single
						? (prev.connection?.strokeColor ?? singleColorSeed)
						: null,
					linePaletteId: single ? null : id || null,
					linePalette: pal?.colors ?? null,
					...(single ? { lineColors: {} } : {}),
				},
			}
		})
	const setSingleColor = (color: string) =>
		setConfigs((prevConfigs) => {
			const prev = dropKeptAreaLine(prevConfigs)
			return {
				...prev,
				connection: {
					...(prev.connection ?? DEFAULT_CONNECTION_CONFIG),
					strokeColor: color,
				},
			}
		})

	return (
		<div className="flex flex-col gap-1.5">
			<SelectInput
				label="Palette"
				labelClassName={LABEL_COL}
				value={paletteValue}
				options={linePaletteOptions}
				onChange={changeLinePalette}
				selectClassName="flex-1"
			/>
			{isSingleColor && (
				<div className="flex flex-wrap items-center gap-2">
					<ColorInput
						label="Color"
						labelClassName={LABEL_COL}
						value={strokeColor}
						onChange={setSingleColor}
						palette={scheme}
						pickerLabel="Pick palette outline color"
					/>
					{/* The one outline color starts as the series color: its reset
					    goes back to that. */}
					{(strokeColor ?? singleColorSeed).toLowerCase() !==
						singleColorSeed.toLowerCase() && (
						<ResetLink
							ariaLabel="Reset outline color"
							onClick={() => setSingleColor(singleColorSeed)}
						/>
					)}
				</div>
			)}
			{!isSingleColor && orderedLevels(uniqueValues, type, levelOrder).map(({ value: v, index: i }) => {
				const linePaletteColors = configs.connection?.linePalette ?? null
				// A picked line palette takes each layer's palette position from
				// its fill pick — the same seeding the renderer draws.
				const paletteLineColor = linePaletteColors
					? (linkedLineDefaults[v] ??
						linePaletteColors[i % linePaletteColors.length] ??
						null)
					: null
				const fillDefault = cfg.colors[v] ?? scheme[i % scheme.length]
				// A kept Line item's color is what the chart draws: shown, and
				// resettable to the line palette's.
				const lineColor = kept?.[v] ?? lineColors[v] ?? paletteLineColor ?? fillDefault
				const isOverridden = kept?.[v] !== undefined || lineColors[v] !== undefined
				return (
					<div key={v} className="flex items-center gap-2 text-sm">
						{/* Category name is the row's label column, same as the Fill
						 *  rows (CategoricalSwatchList), so the hex input + swatch
						 *  line up under the Palette dropdown. */}
						<span
							className="w-24 flex-shrink-0 truncate vc-text"
						>
							{v}
						</span>
						<ColorInput
							label={`Line color for ${v}`}
							labelClassName="sr-only"
							value={lineColor}
							onChange={(color) => setLineColor(v, color)}
							className="contents"
							palette={linePaletteColors ?? scheme}
							pickerLabel={`Pick palette line color for ${v}`}
						/>
						{isOverridden && (
							<ResetLink onClick={() => resetLineColor(v)} />
						)}
					</div>
				)
			})}
		</div>
	)
}

// ---------------------------------------------------------------------------
// Quantitative sub-component (no hooks — safe to render conditionally)
// ---------------------------------------------------------------------------

/** Build the panel's local QuantitativePanel cfg fallback. Thin wrapper
 * around the shared lib helper to keep the in-file references concise. */
const buildQuantConfigFromTheme = buildQuantHueConfigFromTheme

/** Convert d3-color "rgb(...)" output to a hex string the <input
 * type="color"> element accepts. d3 interpolators emit rgb-style; the
 * native picker insists on #rrggbb. */
const toHex = (rgbString: string): string => {
	const c = d3Rgb(rgbString)
	if (!c || Number.isNaN(c.r)) return "#000000"
	return c.formatHex()
}

/** Compact display form for an auto-computed stop value (placeholder
 * text in the little value boxes). 4 significant digits keeps long
 * fractions from overflowing the w-12 input. */
const fmtStopValue = (n: number): string =>
	Number.isFinite(n) ? String(Number(n.toPrecision(4))) : "Auto"

/** How many swatch rows to show for each linear preset. Sequential
 * palettes like viridis/plasma/inferno pass through several distinct
 * hues — surfacing only 2 endpoint swatches hides the interior colors
 * the user is actually picking the preset for. Five stops at t = 0,
 * 0.25, 0.5, 0.75, 1 captures the typical inflection points. Override
 * per-palette by adding an entry here. */
const LINEAR_PRESET_STOP_COUNT: Record<string, number> = {
	viridis: 5,
	plasma: 5,
	inferno: 5,
	magma: 5,
	blues: 3,
}

/** Sample a preset interpolator at evenly-spaced t values. Returns hex
 * colors suitable for `<input type="color">` swatches. */
const samplePresetStops = (palette: string, count: number): string[] => {
	const interp =
		PALETTE_INTERPOLATORS[palette as keyof typeof PALETTE_INTERPOLATORS]
	if (!interp) return []
	if (count === 1) return [toHex(interp(0.5))]
	return Array.from({ length: count }, (_, i) => toHex(interp(i / (count - 1))))
}

/** Sample the preset's endpoint + midpoint colors for diverging
 * presets. Linear presets get N stops via `samplePresetStops` instead;
 * this helper just covers the diverging case. */
const presetEndpoints = (
	palette: string,
): { low: string; mid: string; high: string } | null => {
	const interp =
		PALETTE_INTERPOLATORS[palette as keyof typeof PALETTE_INTERPOLATORS]
	if (!interp || !isDivergingPreset(palette)) return null
	return {
		low: toHex(interp(0)),
		mid: toHex(interp(0.5)),
		high: toHex(interp(1)),
	}
}

type PaletteMode = "preset" | "customLinear" | "customDiverging" | "custom"

export const QuantitativePanel = ({
	hueConfig,
	theme,
	update,
	dataExtent,
}: {
	/** The color-scale config this editor reads/writes. Hue passes
	 * `configs.hue`; the outline-color channel passes `configs.outlineHue`.
	 * Both are `HueConfig`-shaped, so the editor is channel-agnostic. */
	hueConfig: HueConfig | undefined
	theme: AtomValueType<typeof themeAtom>
	update: (next: HueConfig) => void
	/** Numeric [min, max] of the driving field (see `useQuantFieldExtent`).
	 * When provided, the stop-value boxes show the computed auto values
	 * (data min / diverging mid / data max) instead of the word "auto".
	 * Omit when no cheap extent exists (hexbin / histogram measures). */
	dataExtent?: [number, number] | null
}) => {
	const cfg =
		hueConfig?.kind === "quantitative"
			? hueConfig
			: buildQuantConfigFromTheme(theme)

	const paletteMode: PaletteMode =
		cfg.palette === "custom"
			? "custom"
			: cfg.palette === "customLinear"
				? "customLinear"
				: cfg.palette === "customDiverging"
					? "customDiverging"
					: "preset"

	const updateQ = (
		patch: Partial<Extract<HueConfig, { kind: "quantitative" }>>,
	) => {
		update({ ...cfg, ...patch })
	}

	// Track which gradient ID is active — either a preset name, a saved
	// gradient ID, or "custom". Prefer the explicit `sourcePaletteId`
	// (set on dropdown pick) over color-matching, so a user who edited a
	// preset's swatches still sees that preset's name in the dropdown.
	const activeGradientId = (() => {
		if (cfg.sourcePaletteId) return cfg.sourcePaletteId
		if (cfg.palette === "custom") return "custom"
		if (cfg.palette === "customLinear" || cfg.palette === "customDiverging") {
			for (const g of theme.linearGradients) {
				if (cfg.lowColor === g.low && cfg.highColor === g.high && !cfg.midColor)
					return g.id
			}
			for (const g of theme.divergingGradients) {
				if (
					cfg.lowColor === g.low &&
					cfg.midColor === g.mid &&
					cfg.highColor === g.high
				)
					return g.id
			}
			return cfg.palette
		}
		return cfg.palette
	})()

	const onPaletteChange = (value: string) => {
		if (value === "custom") {
			// Seed `customStops` with a clean 2-stop white→black baseline.
			// Users add more steps via the + button below.
			updateQ({
				palette: "custom",
				customStops: [
					{ color: "#ffffff", value: null },
					{ color: "#000000", value: null },
				],
				sourcePaletteId: "custom",
			})
		} else {
			const resolved = resolveGradientToConfig(value, theme)
			update(resolved)
		}
	}

	/** Restore the whole palette to its originating defaults — used only
	 * by manual-stops mode, where a per-row reset has no stable target
	 * (stop count varies). Re-resolves from `sourcePaletteId` (the
	 * dropdown's last pick) so an edited viridis goes back to viridis,
	 * and a from-scratch Custom goes back to the white→black baseline. */
	const resetColors = () => {
		const sourceId = cfg.sourcePaletteId ?? cfg.palette
		if (sourceId === "custom") {
			updateQ({
				palette: "custom",
				customStops: [
					{ color: "#ffffff", value: null },
					{ color: "#000000", value: null },
				],
				sourcePaletteId: "custom",
			})
			return
		}
		const resolved = resolveGradientToConfig(sourceId, theme)
		update(resolved)
	}

	// Per-row reset targets for the Low/Mid/High editors: the colors the
	// current palette originally shipped with. Diverging d3 presets sample
	// their interpolator; saved theme gradients re-resolve from the theme.
	const sourceRowDefaults = ((): {
		low: string
		mid: string | null
		high: string
	} | null => {
		if (paletteMode !== "customLinear" && paletteMode !== "customDiverging")
			return null
		const sourceId = cfg.sourcePaletteId ?? cfg.palette
		const preset = presetEndpoints(sourceId)
		if (preset) return preset
		const resolved = resolveGradientToConfig(sourceId, theme)
		if (
			resolved.palette === "customLinear" ||
			resolved.palette === "customDiverging"
		)
			return {
				low: resolved.lowColor,
				mid: resolved.midColor,
				high: resolved.highColor,
			}
		return null
	})()

	/** "reset" link for one Low/Mid/High row — rendered only when that row
	 * differs from its palette default (edited color or pinned value). */
	const stopResetLink = (
		row: "low" | "mid" | "high",
		color: string,
		value: number | null,
	): React.ReactNode => {
		if (!sourceRowDefaults) return undefined
		const defColor =
			row === "mid" ? (sourceRowDefaults.mid ?? "#ffffff") : sourceRowDefaults[row]
		if (color.toLowerCase() === defColor.toLowerCase() && value === null)
			return undefined
		const patch =
			row === "low"
				? { lowColor: defColor, lowValue: null }
				: row === "mid"
					? { midColor: defColor, midValue: null }
					: { highColor: defColor, highValue: null }
		return <ResetLink onClick={() => updateQ(patch)} underline />
	}

	// Auto stop-value placeholders: the values the scale actually uses when
	// a box is left empty — data min / diverging mid / data max. Mid honors
	// explicitly pinned endpoints, mirroring makeHueScale's resolution.
	const ext = dataExtent ?? null
	const lowPlaceholder = ext ? fmtStopValue(ext[0]) : undefined
	const highPlaceholder = ext ? fmtStopValue(ext[1]) : undefined
	const effLo = cfg.lowValue ?? ext?.[0]
	const effHi = cfg.highValue ?? ext?.[1]
	const midPlaceholder =
		effLo !== undefined && effHi !== undefined
			? fmtStopValue(autoDivergingMid(effLo, effHi))
			: undefined

	// Colors the palette-icon popover beside each stop swatch offers —
	// the theme's default categorical palette (its chevron expands the
	// theme's other palettes), so gradient stops can borrow theme colors
	// without the open-ended picker. Mirrors the single-color swatches.
	const stopPickerPalette = resolveCategoricalPalette(theme).colors

	// Preset endpoint colors — used to seed swatches when a preset is
	// active. Diverging presets get Low/Mid/High (and transition to
	// `customDiverging` on edit, preserving the mid stop). Linear presets
	// get N "Step 1..N" rows (sampled from the interpolator) and
	// transition to `custom` with `customStops` populated so the user's
	// edit lives in a true N-stop gradient.
	const presetColors =
		paletteMode === "preset" && isDivergingPreset(cfg.palette)
			? presetEndpoints(cfg.palette)
			: null
	const linearPresetStops =
		paletteMode === "preset" && !isDivergingPreset(cfg.palette)
			? samplePresetStops(
					cfg.palette,
					LINEAR_PRESET_STOP_COUNT[cfg.palette] ?? 5,
				)
			: null

	return (
		<div className="flex flex-col gap-2">
			{/* The Palette row. A hand-built gradient (manual stops) is one
			 *  setting — its rows come and go, so no row has a default of its
			 *  own to go back to — and its reset sits here, beside the choice it
			 *  undoes. Every other mode has per-row reset links; presets are
			 *  pristine by definition. */}
			<div className="flex items-center gap-2 text-sm">
				<label className="flex min-w-0 flex-1 items-center gap-2">
					<span className={LABEL_COL}>Palette</span>
					<Select
						value={activeGradientId}
						onChange={(e) => onPaletteChange(e.target.value)}
						className="min-w-0 flex-1"
					>
						<optgroup label="Linear presets">
							{LINEAR_PRESETS.map((p) => (
								<option key={p} value={p}>
									{p}
								</option>
							))}
						</optgroup>
						<optgroup label="Diverging presets">
							{DIVERGING_PRESETS.map((p) => (
								<option key={p} value={p}>
									{p}
								</option>
							))}
						</optgroup>
						{theme.linearGradients.length > 0 && (
							<optgroup label="Linear gradients">
								{theme.linearGradients.map((g) => (
									<option key={g.id} value={g.id}>
										{g.name}
									</option>
								))}
							</optgroup>
						)}
						{theme.divergingGradients.length > 0 && (
							<optgroup label="Diverging gradients">
								{theme.divergingGradients.map((g) => (
									<option key={g.id} value={g.id}>
										{g.name}
									</option>
								))}
							</optgroup>
						)}
						<optgroup label="Manual">
							<option value="custom">Custom (manual stops)</option>
						</optgroup>
					</Select>
				</label>
				{paletteMode === "custom" && (
					<ResetLink onClick={resetColors} />
				)}
			</div>
			{/* Blend-space picker — the color space the scale interpolates
			 *  through between stops. Custom gradients only: presets are
			 *  continuous baked ramps with every in-between color already
			 *  specified, so there's nothing for the option to control
			 *  (editing a preset transitions to a custom gradient, at which
			 *  point this row appears). */}
			{paletteMode !== "preset" && (
				<label className="flex items-center gap-2 text-sm">
					<span className={LABEL_COL}>Interpolation</span>
					<Select
						value={cfg.interpolation ?? "rgb"}
						onChange={(e) =>
							updateQ({
								interpolation: e.target.value as GradientInterpolation,
							})
						}
						className="flex-1"
					>
						{GRADIENT_INTERPOLATIONS.map((o) => (
							<option key={o.id} value={o.id}>
								{o.label}
							</option>
						))}
					</Select>
				</label>
			)}
			{/* Linear preset mode: N rows sampled from the interpolator,
			 *  labeled Step 1..N. Editing any color or value transitions
			 *  to `palette: "custom"` with `customStops` pre-populated, so
			 *  the chart follows the user's edits AND they can add more
			 *  stops from there. */}
			{paletteMode === "preset" && linearPresetStops && (
				<>
					{linearPresetStops.map((c, i) => (
						<CustomStopRow
							key={`linear-${i}`} // eslint-disable-line react/no-array-index-key -- positional swatches
							label={`Step ${i + 1}`}
							color={c}
							value={null}
							palette={stopPickerPalette}
							placeholder={
								ext
									? fmtStopValue(
											ext[0] +
												((ext[1] - ext[0]) * i) /
													(linearPresetStops.length - 1 || 1),
										)
									: undefined
							}
							onColor={(newColor) => {
								const next = linearPresetStops.map((color, j) => ({
									color: j === i ? newColor : color,
									value: null,
								}))
								updateQ({ palette: "custom", customStops: next })
							}}
							onValue={(v) => {
								const next = linearPresetStops.map((color, j) => ({
									color,
									value: j === i ? v : null,
								}))
								updateQ({ palette: "custom", customStops: next })
							}}
						/>
					))}
					<div className="vc-help">
						Editing transitions to a custom gradient with all{" "}
						{linearPresetStops.length} stops in place.
					</div>
				</>
			)}

			{/* Diverging preset mode: Low + Mid + High (mid sampled at
			 *  t = 0.5). Editing any swatch transitions to `customDiverging`
			 *  so the mid stop survives. */}
			{paletteMode === "preset" && presetColors && (
				<>
					{/* Rows read High → Low top-to-bottom, matching a vertical
					 *  gradient legend (high values on top). */}
					<CustomStopRow
						label="High"
						color={presetColors.high}
						value={null}
						placeholder={highPlaceholder}
						palette={stopPickerPalette}
						onColor={(c) =>
							updateQ({
								palette: "customDiverging",
								lowColor: presetColors.low,
								midColor: presetColors.mid,
								highColor: c,
							})
						}
						onValue={(v) =>
							updateQ({
								palette: "customDiverging",
								lowColor: presetColors.low,
								midColor: presetColors.mid,
								highColor: presetColors.high,
								highValue: v,
							})
						}
					/>
					<CustomStopRow
						label="Mid"
						color={presetColors.mid}
						value={null}
						placeholder={midPlaceholder}
						palette={stopPickerPalette}
						onColor={(c) =>
							updateQ({
								palette: "customDiverging",
								lowColor: presetColors.low,
								midColor: c,
								highColor: presetColors.high,
							})
						}
						onValue={(v) =>
							updateQ({
								palette: "customDiverging",
								lowColor: presetColors.low,
								midColor: presetColors.mid,
								midValue: v,
								highColor: presetColors.high,
							})
						}
					/>
					<CustomStopRow
						label="Low"
						color={presetColors.low}
						value={null}
						placeholder={lowPlaceholder}
						palette={stopPickerPalette}
						onColor={(c) =>
							updateQ({
								palette: "customDiverging",
								lowColor: c,
								midColor: presetColors.mid,
								highColor: presetColors.high,
							})
						}
						onValue={(v) =>
							updateQ({
								palette: "customDiverging",
								lowColor: presetColors.low,
								lowValue: v,
								midColor: presetColors.mid,
								highColor: presetColors.high,
							})
						}
					/>
				</>
			)}

			{/* Saved linear gradient: just Low + High. No `+ add midpoint`
			 *  button — linear gradients are 2-stop by definition. */}
			{paletteMode === "customLinear" && (
				<>
					{/* High row first — see the diverging block above. */}
					<CustomStopRow
						label="High"
						color={cfg.highColor}
						value={cfg.highValue}
						placeholder={highPlaceholder}
						palette={stopPickerPalette}
						onColor={(c) => updateQ({ highColor: c })}
						onValue={(v) => updateQ({ highValue: v })}
						trailing={stopResetLink("high", cfg.highColor, cfg.highValue)}
					/>
					<CustomStopRow
						label="Low"
						color={cfg.lowColor}
						value={cfg.lowValue}
						placeholder={lowPlaceholder}
						palette={stopPickerPalette}
						onColor={(c) => updateQ({ lowColor: c })}
						onValue={(v) => updateQ({ lowValue: v })}
						trailing={stopResetLink("low", cfg.lowColor, cfg.lowValue)}
					/>
				</>
			)}

			{/* Saved diverging gradient: Low + Mid + High. Mid stays put —
			 *  diverging gradients are 3-stop by definition, so no `remove`
			 *  button on the mid row. */}
			{paletteMode === "customDiverging" && (
				<>
					{/* High row first — see the diverging-preset block above. */}
					<CustomStopRow
						label="High"
						color={cfg.highColor}
						value={cfg.highValue}
						placeholder={highPlaceholder}
						palette={stopPickerPalette}
						onColor={(c) => updateQ({ highColor: c })}
						onValue={(v) => updateQ({ highValue: v })}
						trailing={stopResetLink("high", cfg.highColor, cfg.highValue)}
					/>
					<CustomStopRow
						label="Mid"
						color={cfg.midColor ?? "#ffffff"}
						value={cfg.midValue}
						placeholder={midPlaceholder}
						palette={stopPickerPalette}
						onColor={(c) => updateQ({ midColor: c })}
						onValue={(v) => updateQ({ midValue: v })}
						trailing={stopResetLink(
							"mid",
							cfg.midColor ?? "#ffffff",
							cfg.midValue,
						)}
					/>
					<CustomStopRow
						label="Low"
						color={cfg.lowColor}
						value={cfg.lowValue}
						placeholder={lowPlaceholder}
						palette={stopPickerPalette}
						onColor={(c) => updateQ({ lowColor: c })}
						onValue={(v) => updateQ({ lowValue: v })}
						trailing={stopResetLink("low", cfg.lowColor, cfg.lowValue)}
					/>
				</>
			)}

			{/* Free-form Custom (manual stops): N stops, defaulting to two
			 *  white→black anchors. User adds more via `+ Add step`.
			 *  Stops are labeled Step 1 .. Step N in order. */}
			{paletteMode === "custom" && (
				<CustomStopsList
					cfg={cfg}
					updateQ={updateQ}
					dataExtent={ext}
					palette={stopPickerPalette}
				/>
			)}
		</div>
	)
}

/** N-step custom gradient editor. Uses `cfg.customStops` as the source of
 * truth and supports inserting / removing stops. Each row is labelled
 * Step 1 .. Step N. The first and last stops can't be deleted (they
 * anchor the gradient at the data endpoints); intermediate stops show a
 * remove button. */
const CustomStopsList = ({
	cfg,
	updateQ,
	dataExtent,
	palette,
}: {
	cfg: Extract<HueConfig, { kind: "quantitative" }>
	updateQ: (
		patch: Partial<Extract<HueConfig, { kind: "quantitative" }>>,
	) => void
	dataExtent?: [number, number] | null
	/** Passed through to each row's palette popover (see StopRowProps). */
	palette?: readonly string[]
}) => {
	const stops: CustomHueStop[] =
		cfg.customStops && cfg.customStops.length >= 2
			? cfg.customStops
			: [
					{ color: "#ffffff", value: null },
					{ color: "#000000", value: null },
				]

	const setStops = (next: CustomHueStop[]) => updateQ({ customStops: next })

	const updateAt = (idx: number, patch: Partial<CustomHueStop>) =>
		setStops(stops.map((s, i) => (i === idx ? { ...s, ...patch } : s)))

	const removeAt = (idx: number) => setStops(stops.filter((_, i) => i !== idx))

	// Auto position for stop i — mirrors makeHueScale's custom-stops math:
	// first → data min, last → data max, middles spread evenly by index.
	const stopPlaceholder = (i: number): string | undefined => {
		if (!dataExtent) return undefined
		const [lo, hi] = dataExtent
		const v =
			i === 0
				? lo
				: i === stops.length - 1
					? hi
					: lo + ((hi - lo) * i) / (stops.length - 1)
		return fmtStopValue(v)
	}

	const addStop = () => {
		// Insert before the last stop so the new step lands "in the middle"
		// of the gradient rather than at the end (the last stop is the
		// gradient's high anchor — bumping it would surprise users).
		const last = stops[stops.length - 1]
		const beforeLast = stops[stops.length - 2]
		const interpColor = (a: string, b: string): string => {
			const ca = d3Rgb(a)
			const cb = d3Rgb(b)
			if (!ca || !cb) return "#888888"
			return d3Rgb(
				(ca.r + cb.r) / 2,
				(ca.g + cb.g) / 2,
				(ca.b + cb.b) / 2,
			).formatHex()
		}
		const newStop: CustomHueStop = {
			color: interpColor(beforeLast.color, last.color),
			value: null,
		}
		setStops([...stops.slice(0, -1), newStop, last])
	}

	return (
		<>
			{stops.map((s, i) => (
				<CustomStopRow
					key={i} // eslint-disable-line react/no-array-index-key -- stable as long as user doesn't reorder
					label={`Step ${i + 1}`}
					color={s.color}
					value={s.value}
					placeholder={stopPlaceholder(i)}
					palette={palette}
					onColor={(c) => updateAt(i, { color: c })}
					onValue={(v) => updateAt(i, { value: v })}
					trailing={
						// Anchor stops (first + last) define the gradient's
						// endpoints; removing one would silently re-anchor to
						// the next stop in line. Block that surprise — the user
						// can still drag the color toward white/black if they
						// want a near-invisible anchor.
						i !== 0 && i !== stops.length - 1 ? (
							<IconButton
								onClick={() => removeAt(i)}
								className="px-1"
								aria-label={`Remove step ${i + 1}`}
							>
								×
							</IconButton>
						) : undefined
					}
				/>
			))}
			<button
				type="button"
				onClick={addStop}
				className="self-end text-xs text-blue-600 hover:underline dark:text-blue-400"
			>
				+ Add step
			</button>
			<div className="vc-help">
				Grey values auto-position evenly between the anchor stops — type
				to override.
			</div>
		</>
	)
}

// ---------------------------------------------------------------------------
// Custom stop row
// ---------------------------------------------------------------------------

type StopRowProps = {
	label: string
	color: string
	value: number | null
	onColor: (c: string) => void
	onValue: (v: number | null) => void
	/** Shown greyed in the value box while it's empty ("auto"). Callers
	 * pass the computed auto value (data min/mid/max) when they know it. */
	placeholder?: string
	/** Colors offered by the palette-icon popover beside the
	 * swatch (the theme's default categorical palette; the popover's
	 * chevron expands the theme's other palettes). Omit to hide it. */
	palette?: readonly string[]
	trailing?: React.ReactNode
}

const CustomStopRow = ({
	label,
	color,
	value,
	onColor,
	onValue,
	placeholder,
	palette,
	trailing,
}: StopRowProps) => {
	return (
		<div className="flex items-center gap-2 text-sm">
			{/* `contents` dissolves the ColorInput wrapper so the label, hex
			 *  input, and swatch sit directly in this row's flex flow. */}
			<ColorInput
				label={label}
				labelClassName={LABEL_COL}
				value={color}
				onChange={onColor}
				className="contents"
				palette={palette}
			/>
			{/* Stays a raw, spinner-less input (the row is too tight for the
			 *  NumberInput's ▲▼ column). A blank field commits `null` ("auto" —
			 *  position the stop evenly / use the data extent). Arrow keys on a
			 *  blank field step from the displayed auto placeholder instead of
			 *  the native jump to 0/1. No visible label of its own, so an
			 *  aria-label carries the association. w-11 so the whole row
			 *  (label column + hex box + swatch + palette icon + this box) fits
			 *  the sidebar at its minimum width: at w-12 it ran 4px over and the
			 *  squeeze came out of the hex box, pulling this row's swatch off
			 *  the column every other color row (and the color-rule rows under
			 *  it, ColorRulesEditor) lines up on. */}
			<input
				type="number"
				value={value ?? ""}
				onChange={(e) =>
					onValue(e.target.value === "" ? null : Number(e.target.value))
				}
				onKeyDown={(e) => {
					if (value != null) return
					if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
					const base = Number(placeholder)
					if (placeholder === undefined || !Number.isFinite(base)) return
					e.preventDefault()
					onValue(base + (e.key === "ArrowUp" ? 1 : -1))
				}}
				placeholder={placeholder ?? "Auto"}
				aria-label={`${label} stop value`}
				className="no-spinner w-11 min-w-0 flex-shrink rounded border border-stone-300 bg-white px-0.5 py-0.5 text-center text-xs dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
			/>
			{trailing}
		</div>
	)
}
