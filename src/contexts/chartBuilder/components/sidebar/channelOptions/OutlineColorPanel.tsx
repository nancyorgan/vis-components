import { useAtom, useAtomValue } from "jotai"
import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	type HueConfig,
	type ShapeConfig,
} from "../../../lib/channelConfig"
import { channelAccepts } from "../../../lib/channels"
import { effectiveType } from "../../../lib/fieldType"
import { seedOutlineHueChannel } from "../../../lib/seedColorSlot"
import { shapeConfigFromTheme } from "../../../lib/themeConfig"
import {
	CATEGORICAL_HUE_PALETTE,
	outlinePaletteForHueType,
} from "../../../lib/scales"
import type { FieldType } from "../../../lib/types"
import { uniqueFieldValues } from "../../../lib/uniqueFieldValues"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	type AtomValueType,
	themeAtom,
} from "../../../store/atoms"
import { linkedCategoryColors } from "../../../lib/linkedHueColors"
import { useColorLink } from "../../../store/useColorLink"
import { useCurrentTheme } from "../../../store/useCurrentTheme"
import { useCurrentDatasetView } from "../../../store/useCurrentDatasetView"
import { useVaryByFieldFilter } from "../../../store/useVaryByFieldFilter"
import { useIntervalEnds } from "../../../store/useIntervalEnds"
import {
	INTERVAL_ENDS_LABEL,
	INTERVAL_ENDS_OPTION_VALUE,
	intervalEndsLapsedHelp,
	intervalEndsSourceForOptionValue,
	intervalEndsSourceOf,
	withIntervalEndsPicked,
} from "../../../lib/intervalEnds"

import { ColorInput } from "../../../../../components/ui/ColorInput"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { ResetLink } from "../../../../../components/ui/ResetLink"
import { SelectInput } from "../../../../../components/ui/SelectInput"
import {
	CategoricalSwatchList,
	QuantitativePanel,
	useQuantFieldExtent,
} from "./ColorOptionsPanel"
import { ColorRulesEditor, markRuleHelp } from "../ColorRulesEditor"

/** Field-mapping state for the `outlineHue` channel, shared by the
 *  standalone dropdown (registry panel) and the combined `OutlineColorRow`
 *  used in the Shape panel. Mirrors EncodingShelf's hue field-mapping
 *  logic: mapping a quantitative/temporal field seeds the theme-default
 *  gradient immediately; mapping a discrete field drops any leftover
 *  quantitative config so the renderer doesn't confuse the two. */
const useOutlineHueField = () => {
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const [encodings, setEncodings] = useAtom(currentEncodingsAtom)
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const theme = useCurrentTheme()
	const dataset = useCurrentDatasetView()
	// "Interval ends" — each end of a Segment takes its variable's outline
	// color (lib/intervalEnds); kept listed after it lapses.
	const intervalEnds = useIntervalEnds()
	const endsSource = intervalEndsSourceOf(encodings.outlineHue)
	const endsOptions = intervalEnds.options("outlineHue")

	const value = encodings.outlineHue?.field ?? null
	const canVary = useVaryByFieldFilter()
	const eligible = (dataset?.fields ?? []).filter(
		(f) =>
			channelAccepts("outlineHue", overrides[f.name] ?? f.inferredType) &&
			canVary(f.name, value),
	)
	const fieldOptions = [
		{ value: "", label: "— none —" },
		...eligible.map((f) => ({ value: f.name, label: f.name })),
		...endsOptions,
		...(endsSource && endsOptions.length === 0
			? [{ value: INTERVAL_ENDS_OPTION_VALUE, label: INTERVAL_ENDS_LABEL }]
			: []),
	]

	const onChange = (fieldName: string) => {
		if (intervalEndsSourceForOptionValue(fieldName)) {
			const next = withIntervalEndsPicked({ encodings, configs }, "outlineHue", theme)
			setEncodings(next.encodings)
			setConfigs(next.configs)
			return
		}
		const newField = fieldName === "" ? null : fieldName
		setEncodings((prev) => ({ ...prev, outlineHue: { field: newField } }))
		if (newField && dataset) {
			const t = effectiveType(dataset, newField, overrides)
			setConfigs((prev) => seedOutlineHueChannel(prev, t, theme))
		}
	}

	return {
		value: endsSource ? INTERVAL_ENDS_OPTION_VALUE : (value ?? ""),
		field: value,
		endsActive: intervalEnds.active("outlineHue"),
		endsLapsed: intervalEnds.lapsed("outlineHue"),
		levels: intervalEnds.levels,
		fieldOptions,
		onChange,
		disabled: !dataset,
	}
}

/** Field-selector for the `outlineHue` channel. Standalone form used by the
 *  channel-panel registry; the Shape panel uses `OutlineColorRow` instead,
 *  which folds this dropdown into the same row as the fallback color. */
const OutlineColorFieldDropdown = () => {
	const { value, fieldOptions, onChange, disabled } = useOutlineHueField()
	return (
		<SelectInput
			label="Vary by"
			labelClassName={LABEL_COL}
			value={value}
			options={fieldOptions}
			onChange={onChange}
			disabled={disabled}
			selectClassName="flex-1"
		/>
	)
}

/** Combined outline-color control, modeled on the Data Labels "Color" row:
 *  the universal outline color swatch sits beside a "vary by" variable
 *  dropdown, and a chevron opens a submenu with the palette / per-value
 *  color editor (when a variable is mapped) plus conditional color rules.
 *  Lives in the Shape panel; the universal swatch is the fallback the
 *  scale, rules, and per-category overrides all layer on top of. */
export const OutlineColorRow = () => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const { value, field, endsActive, endsLapsed, levels, fieldOptions, onChange, disabled } =
		useOutlineHueField()
	const theme = useCurrentTheme()
	const cfg: ShapeConfig = { ...shapeConfigFromTheme(theme), ...configs.shape }
	const defaultColor = theme.outlineColor

	// Seed untouched fields from the THEME (not built-in DEFAULT_SHAPE_CONFIG) so
	// the stored slice matches the "changed" dot's theme baseline — otherwise a
	// scatter outline edit would also light a phantom Shape dot.
	const updateShape = (next: Partial<ShapeConfig>) =>
		setConfigs((prev) => ({
			...prev,
			shape: { ...shapeConfigFromTheme(theme), ...prev.shape, ...next },
		}))

	// Outline's own picked palette → fill palette → theme default, same
	// precedence the outline scale uses when a field IS mapped. Offered by
	// the single-color swatch and each rule's color picker.
	const outlinePalette =
		outlinePaletteForHueType("categorical", configs) ??
		theme.categoricalPalettes.find(
			(p) => p.id === theme.defaultCategoricalPaletteId
		)?.colors ??
		CATEGORICAL_HUE_PALETTE

	// Same shape as the color slots (Line / Rug / …): a "Vary by" selector, then
	// a single-color swatch (with reset) when unmapped, or the palette / gradient
	// editor when a field is mapped. "— none —" (no field) = the single color.

	return (
		<div className="flex flex-col gap-2">
			<SelectInput
				label="Vary by"
				labelClassName={LABEL_COL}
				value={value}
				options={fieldOptions}
				onChange={onChange}
				disabled={disabled}
				selectClassName="flex-1"
			/>
			{endsLapsed && <p className="vc-help">{intervalEndsLapsedHelp("outlineHue")}</p>}
			{endsActive ? (
				<OutlineCategoricalControls
					values={levels}
					fieldName={null}
					type="categorical"
					theme={theme}
				/>
			) : field === null ? (
				<div className="flex flex-wrap items-center gap-2">
					<ColorInput
						label="Color"
						labelClassName={LABEL_COL}
						value={cfg.outlineColor}
						onChange={(outlineColor) => updateShape({ outlineColor })}
						changed={cfg.outlineColor !== defaultColor}
						palette={outlinePalette}
						pickerLabel="Pick palette outline color"
					/>
					{cfg.outlineColor !== defaultColor && (
						<ResetLink onClick={() => updateShape({ outlineColor: defaultColor })} />
					)}
				</div>
			) : (
				<OutlineColorScaleControls />
			)}
			{/* Conditional outline rules — the same "+ Add color rule" editor
			 *  Fill and Line use. Offered with or without a variable mapped: an
			 *  implicit rule (`> 0`) needs the mapped value, a `{Variable}` rule
			 *  tests the mark's rows either way. */}
			<ColorRulesEditor
				rules={cfg.outlineColorRules ?? []}
				onChange={(outlineColorRules) => updateShape({ outlineColorRules })}
				defaultColor={cfg.outlineColor}
				palette={outlinePalette}
				ruleLabel="outline"
				help={markRuleHelp("outline", endsActive || endsLapsed ? INTERVAL_ENDS_LABEL : field)}
			/>
		</div>
	)
}

/** Palette / gradient editor for the mapped `outlineHue` field. Renders
 *  nothing when no field is mapped (the dropdown above is the only control
 *  in that case). Quantitative fields reuse the shared `QuantitativePanel`;
 *  discrete fields get a per-category swatch editor that mirrors the hue
 *  panel's, but stays self-contained so it never touches hue's shared
 *  palette slots (`categoricalPaletteId`, etc.). */
const OutlineColorScaleControls = () => {
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const encodings = useAtomValue(currentEncodingsAtom)
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const theme = useCurrentTheme()
	const dataset = useCurrentDatasetView()

	const fieldName = encodings.outlineHue?.field ?? null
	const type =
		dataset && fieldName ? effectiveType(dataset, fieldName, overrides) : null
	// Hook — must run before the early return below.
	const dataExtent = useQuantFieldExtent(dataset?.rows, fieldName, type)
	if (!dataset || !fieldName || !type) return null

	const isQuantitative = type === "quantitative" || type === "temporal"

	const update = (next: HueConfig) =>
		setConfigs((prev) => ({ ...prev, outlineHue: next }))

	if (isQuantitative) {
		return (
			<div className="flex flex-col gap-2">
				<QuantitativePanel
					hueConfig={configs.outlineHue}
					theme={theme}
					update={update}
					dataExtent={dataExtent}
				/>
			</div>
		)
	}

	return (
		<OutlineCategoricalControls
			values={uniqueFieldValues(dataset.rows, fieldName, { type })}
			fieldName={fieldName}
			type={type}
			theme={theme}
		/>
	)
}

const OutlineCategoricalControls = ({
	values,
	fieldName,
	type,
	theme,
}: {
	/** The categories, one swatch each: a variable's values, or the Interval
	 *  ends levels (`fieldName` null — no column, no pinned order, nothing
	 *  linked to Color). */
	values: string[]
	fieldName: string | null
	type: FieldType
	theme: AtomValueType<typeof themeAtom>
}) => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const levelOrder = fieldName ? levelOrders[fieldName] : undefined
	const colorLink = useColorLink()

	const cfg =
		configs.outlineHue?.kind === "categorical"
			? configs.outlineHue
			: DEFAULT_CATEGORICAL_HUE_CONFIG
	// Ordinal outline fields read the theme's ordinal (sequential) palettes;
	// categorical fields read the categorical palettes — same split as fill hue.
	const isOrdinal = type === "ordinal"
	const palettesForType = isOrdinal
		? theme.ordinalPalettes
		: theme.categoricalPalettes
	// Show outline's OWN palette selection; fall back to the fill palette id so
	// the dropdown reflects the palette actually in effect before any pick.
	const currentPaletteId = isOrdinal
		? (configs.outlineOrdinalPaletteId ??
			configs.ordinalPaletteId ??
			theme.defaultOrdinalPaletteId)
		: (configs.outlineCategoricalPaletteId ??
			configs.categoricalPaletteId ??
			theme.defaultCategoricalPaletteId)
	// Default outline color per category cycles outline's own palette (falling
	// back to the fill palette when none is picked), matching `makeHueScale` in
	// the renderer. Per-value overrides live in `outlineHue.colors`.
	const scheme =
		outlinePaletteForHueType(type, configs) ?? CATEGORICAL_HUE_PALETTE

	const update = (next: HueConfig) =>
		setConfigs((prev) => ({ ...prev, outlineHue: next }))
	const setColor = (value: string, color: string) =>
		update({ ...cfg, colors: { ...cfg.colors, [value]: color } })
	const resetColor = (value: string) => {
		const { [value]: _removed, ...rest } = cfg.colors
		update({ ...cfg, colors: rest })
	}
	// Switching palette clears the per-value overrides (keyed to the old
	// palette's slots) and writes outline's OWN palette slot — never the fill's,
	// so the fill hue is left untouched.
	const changePalette = (paletteId: string) => {
		const pal = palettesForType.find((p) => p.id === paletteId)
		const colors = [...(pal?.colors ?? CATEGORICAL_HUE_PALETTE)]
		setConfigs((prev) => ({
			...prev,
			outlineHue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: {} },
			...(isOrdinal
				? { outlineOrdinalPaletteId: paletteId, outlineOrdinalPalette: colors }
				: {
						outlineCategoricalPaletteId: paletteId,
						outlineCategoricalPalette: colors,
					}),
		}))
	}
	return (
		<div className="flex flex-col gap-3">
			{palettesForType.length > 1 && (
				<SelectInput
					label="Palette"
					labelClassName={LABEL_COL}
					value={currentPaletteId}
					options={palettesForType.map((p) => ({
						value: p.id,
						label: p.name,
					}))}
					onChange={changePalette}
					selectClassName="flex-1"
				/>
			)}
			<CategoricalSwatchList
				values={values}
				scheme={scheme}
				colors={cfg.colors}
				defaults={fieldName ? linkedCategoryColors(colorLink, fieldName, scheme) : undefined}
				onSetColor={setColor}
				onResetColor={resetColor}
				labelPrefix="Outline color"
				order={levelOrder}
				orderType={type}
			/>
		</div>
	)
}

/** Standalone panel used by the channel-panel registry. The channel is
 *  hidden from the main shelf and configured inside the Shape panel, so this
 *  is rarely shown — but the registry requires a total mapping, and this
 *  keeps the channel self-sufficient (dropdown + scale controls) if it is. */
export const OutlineColorOptionsPanel = () => (
	<div className="vc-option-panel">
		<OutlineColorFieldDropdown />
		<OutlineColorScaleControls />
	</div>
)
