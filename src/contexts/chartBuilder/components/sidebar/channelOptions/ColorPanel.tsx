import { intervalEndsSourceOf } from "../../../lib/intervalEnds"
import { useNotInEffectNote } from "../../../store/notInEffect"
import { useSlotVaryByFilter } from "../../../store/useSlotVaryByFilter"
import { useAtom, useAtomValue } from "jotai"
import {
	DEFAULT_CATEGORICAL_HUE_CONFIG,
	type ChannelConfigs,
	type ColorSlotConfig,
} from "../../../lib/channelConfig"
import {
	colorSlotEdited,
	legacySlotColor,
	type ColorSlotDef,
} from "../../../lib/colorSlots"
import { colorSections, partPaletteKind } from "../../../lib/markParts"
import { clearLegacyRadarLine, legacyRadarLineSlot } from "../../../lib/radarLineSlot"
import { defaultColorSlot, isDefaultColorSlot } from "../../../lib/colorSlotDefaults"
import { effectiveType } from "../../../lib/fieldType"
import { CATEGORICAL_HUE_PALETTE } from "../../../lib/scales"
import { pickSlotPalette } from "../../../lib/paletteEdits"
import { seedColorSlot, type SlotPaletteKind } from "../../../lib/seedColorSlot"
import type { FieldType } from "../../../lib/types"
import { uniqueFieldValues } from "../../../lib/uniqueFieldValues"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
} from "../../../store/atoms"
import { linkedCategoryColors } from "../../../lib/linkedHueColors"
import { useColorLink } from "../../../store/useColorLink"
import { useCurrentDatasetView } from "../../../store/useCurrentDatasetView"
import { useCurrentTheme } from "../../../store/useCurrentTheme"
import { usePartsContext } from "../../../store/usePartsContext"
import { useIntervalPlan } from "../../../store/useIntervalPlan"
import { useBandVaryBy, useIntervalsVariable } from "../../../store/useIntervalsVariable"
import { withIntervalsPartPicked, withoutIntervalsPart } from "../../../lib/intervalsVariable"

import {
	explainChannelCustomization,
	resolveFillPalettePick,
	valueChanged,
} from "../../../lib/themeConfig"

import { CollapsibleSubsection } from "../../../../../components/ui/CollapsibleSubsection"
import { ColorInput } from "../../../../../components/ui/ColorInput"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { ResetLink } from "../../../../../components/ui/ResetLink"
import { PLAIN_ROWS } from "../../../../../components/ui/rowGroup"
import { SelectInput } from "../../../../../components/ui/SelectInput"
import { SidebarJumpText, channelJump } from "../../../../../components/ui/SidebarJumpLink"

import {
	AreaRadarOutlinePanel,
	CategoricalSwatchList,
	ColorOptionsPanel,
	QuantitativePanel,
	useQuantFieldExtent,
} from "./ColorOptionsPanel"
import { OutlineColorRow } from "./OutlineColorPanel"
import { sizeJumpId } from "./SizeThicknessSections"
import { ColorRulesEditor, markRuleHelp } from "../ColorRulesEditor"

/** The unified Color menu. Houses every color target as a subheader, scoped to
 * the current chart type:
 *   - Fill  — the primary color encoding (variable mapped via the Color shelf
 *             row); reuses the full hue palette/gradient editor.
 *   - Outline — the independent `outlineHue` color encoding.
 *   - Generic color slots (Line / Rug / Interval Fill+Line / Violin-Box
 *     Fill+Outline / Stem / Polygon Fill / Radar Spine) — each an
 *     independent optional color encoding.
 * Every subheader follows the same shape: None (single color) by default, or
 * map a variable → pick a palette → adjust per-level colors (categorical) or a
 * gradient (quantitative). Data labels are intentionally excluded — they keep
 * their own color controls in the Data Labels panel. */
export const ColorPanel = () => {
	const encodings = useAtomValue(currentEncodingsAtom)
	const configs = useAtomValue(currentChannelConfigsAtom)
	// PURE density curve (standalone "Density" display, marks suppressed) → the
	// mark Fill / Outline groups have nothing to style and are hidden; the
	// Density Curve slots take over. Histogram + curve keeps them (bars render).
	// Intervals drawn as a Box suppress the marks too: the Interval fill and
	// Interval line style the boxes (and every other Draw as's marks).
	// Which subsections this chart shows, their titles and their order are
	// decided in one place for every menu (lib/markParts).
	const sections = colorSections(usePartsContext())

	// Subsection dots — reuse the SAME change data the top-level Color dot uses
	// (so they can't disagree). The hue registry labels map to the subheaders.
	const theme = useCurrentTheme()
	const hueChanged = new Set(
		explainChannelCustomization("hue", configs, theme, !!encodings.hue?.field)
	)
	const fillChanged =
		hueChanged.has("default fill") ||
		hueChanged.has("fill scale edits") ||
		hueChanged.has("fill color rules") ||
		hueChanged.has("palette pick")
	const outlineAreaChanged = hueChanged.has("outline color")
	const outlineScatterChanged =
		valueChanged(configs.shape?.outlineColor, theme.outlineColor) ||
		valueChanged(configs.shape?.outlineWidth, theme.outlineWidth) ||
		explainChannelCustomization(
			"outlineHue",
			configs,
			theme,
			// Interval ends counts as a variable here (its per-level colors).
			!!encodings.outlineHue?.field || intervalEndsSourceOf(encodings.outlineHue)
		).length > 0

	return (
		<div className="vc-option-panel">
			{sections.map((section) => {
				switch (section.kind) {
					// The area modes color the layer OUTLINE per layer by the same
					// hue field as the fill (linked), via `connection`-based
					// palettes — the dedicated `AreaRadarOutlinePanel`.
					case "areaLine":
						return (
							<CollapsibleSubsection
								key="areaLine"
								title={section.title}
								changed={outlineAreaChanged}
							>
								<AreaRadarOutlinePanel />
							</CollapsibleSubsection>
						)
					case "fill":
						return (
							<CollapsibleSubsection
								key="fill"
								title={section.title}
								defaultOpen
								changed={fillChanged}
							>
								<ColorOptionsPanel hideVaryBy={section.hideVaryBy} />
							</CollapsibleSubsection>
						)
					// The marks' own outline (independent field): the same control
					// for a scatter's points and for the points on an area chart.
					case "outline":
						return (
							<CollapsibleSubsection
								key="outline"
								title={section.title}
								changed={outlineScatterChanged}
							>
								<OutlineColorRow />
							</CollapsibleSubsection>
						)
					case "slot": {
						const { def, radarLine } = section
						return (
							<ColorSlotSubsection
								key={def.key}
								def={def}
								paletteKind={partPaletteKind(section.part)}
								// Radar polygons saved with the old Outline editor's
								// palette / per-series / single color show (and seed
								// from) that state until the slot takes over; the first
								// edit clears it.
								legacyCfg={
									radarLine
										? legacyRadarLineSlot(
												configs,
												encodings.connection?.field ?? null,
												configs.defaultFill ?? theme.defaultFill
											)
										: undefined
								}
								transformWrite={radarLine ? clearLegacyRadarLine : undefined}
								// The regression line's other properties live with their
								// kind: its thickness under Size, its dash under Pattern.
								extra={
									def.key === "regressionStroke" ? (
										<RegressionLineElsewhere />
									) : undefined
								}
								extraChanged={radarLine ? outlineAreaChanged : false}
							/>
						)
					}
				}
			})}
		</div>
	)
}

/** Where the rest of the regression line's styling is, from the Color
 *  panel's "Regression line" subheader: each property lives in the menu
 *  for its kind. */
const RegressionLineElsewhere = () => (
	<div className={PLAIN_ROWS}>
		<p className="vc-help">
			Set the thickness under{" "}
			<SidebarJumpText target={channelJump("area", sizeJumpId("regressionLine"))}>Size → Regression line</SidebarJumpText>
			{" "}and the dash pattern under{" "}
			<SidebarJumpText target={channelJump("pattern", "pattern:regression")}>Pattern → Regression line</SidebarJumpText>.
		</p>
	</div>
)

/** Sentinel option value for `ColorSlotControls`' "inherit" entry — an
 *  UNCONFIGURED slot (no stored config), which downstream renderers resolve
 *  to their base color chain (e.g. a data-label segment following the
 *  layer's main Color mapping). Distinct from `""` ("— none —", a stored
 *  `field: null` config). */
const SLOT_INHERIT_VALUE = "__inherit__"

/** A derived variable a slot's "Vary by" offers after the fields — the
 *  intervals' parts' "Intervals" (`lib/intervalsVariable`): its entry, whether
 *  it is the pick and varies now, its levels (stored keys and names), and why
 *  a kept pick changes nothing (`note`). */
export type SlotDerivedVaryBy = {
	option: { value: string; label: string } | null
	picked: boolean
	active: boolean
	note: string | null
	levels: { values: string[]; labels: string[] }
	pick: () => void
	/** Drop the pick before another "Vary by" is written. */
	unpick: () => void
}

/** The uniform "None + single color | map a variable → palette → per-level /
 * gradient" control, decoupled from where the slot config is stored. Reused
 * for the mark color slots (below) AND the per-variable data-label colors, so
 * both share one mental model. `updateSlot` owns persistence (merging a
 * partial into wherever the slot lives); this component only reads `slotCfg`
 * and emits partial updates. `defaultColor` is the single-color reset target;
 * `labelPrefix` labels the per-value swatches.
 *
 * `inheritLabel` (with `clearSlot`) adds an "inherit" option ABOVE "— none
 * —": an undefined `slotCfg` displays as inheriting (matching how
 * renderers treat a missing slot — they fall through to the base color
 * chain), and picking it clears the stored slot via `clearSlot`. Callers
 * whose base chain is just a single color shouldn't pass it — there,
 * "— none —" (the single color) already describes the fallback truthfully. */
export const ColorSlotControls = ({
	labelPrefix,
	slotCfg,
	defaultColor,
	acceptsFieldMapping = true,
	inheritLabel,
	inheritHelp,
	clearSlot,
	defaultField,
	paletteKind = "categorical",
	updateSlot,
	derived,
	canVary,
	drawnLevels,
	levelNote,
}: {
	labelPrefix: string
	slotCfg: ColorSlotConfig | undefined
	defaultColor: string
	acceptsFieldMapping?: boolean
	inheritLabel?: string
	/** Help prose shown while inheriting; nothing is shown when omitted. */
	inheritHelp?: React.ReactNode
	clearSlot?: () => void
	/** The variable the UNTOUCHED slot already varies by (a Color-following
	 *  slot's default, see `defaultColorSlot`). Picking it again calls
	 *  `clearSlot`, returning to that live default instead of storing a copy. */
	defaultField?: string | null
	/** Which theme palette the slot seeds and its single-color swatch's
	 *  picker leads with. Data-label slots color TEXT, so they pass `"text"`;
	 *  filled bodies (violin / box, density-curve fill) pass `"fill"`; mark
	 *  slots keep the default categorical palette. */
	paletteKind?: SlotPaletteKind
	updateSlot: (partial: Partial<ColorSlotConfig>) => void
	/** A derived variable listed after the fields ("Intervals"). */
	derived?: SlotDerivedVaryBy
	/** Which variables can vary the part (a band: those with one value per
	 *  series); the current pick always stays listed. Absent = all. */
	canVary?: (name: string, current: string | null) => boolean
	/** The levels a picked variable can show, or null = all of them. */
	drawnLevels?: (field: string) => string[] | null
	/** Why a picked variable shows only some levels. */
	levelNote?: (field: string) => string | null
}) => {
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const theme = useCurrentTheme()
	const dataset = useCurrentDatasetView()

	const field = slotCfg?.field ?? null
	const singleColor = slotCfg?.singleColor ?? defaultColor
	// An unconfigured slot inherits the caller's base color chain when the
	// caller exposes that as an explicit option; otherwise it displays as
	// "— none —" (the two are behaviorally identical without a scale).
	const inheriting = inheritLabel !== undefined && slotCfg === undefined
	// The selector is the same one on every part. A part with no data to
	// vary by (a dot map's regions) still gets it when it can FOLLOW another
	// part: its two choices are then the follow option and the single color,
	// so the untouched state reads as what it is.
	const showSelect = acceptsFieldMapping || inheritLabel !== undefined
	const fieldOptions = [
		...(inheritLabel !== undefined
			? [{ value: SLOT_INHERIT_VALUE, label: inheritLabel }]
			: []),
		{ value: "", label: "— none —" },
		...(acceptsFieldMapping
			? (dataset?.fields ?? [])
					.filter((f) => !canVary || canVary(f.name, field))
					.map((f) => ({ value: f.name, label: f.name }))
			: []),
		...(acceptsFieldMapping && derived?.option ? [derived.option] : []),
	]

	const setField = (fieldName: string) => {
		if (derived?.option && fieldName === derived.option.value) {
			derived.pick()
			return
		}
		if (derived?.picked) derived.unpick()
		if (
			fieldName === SLOT_INHERIT_VALUE ||
			(defaultField && fieldName === defaultField && clearSlot)
		) {
			clearSlot?.()
			return
		}
		if (fieldName === "" || !dataset) {
			updateSlot({ field: null })
			return
		}
		updateSlot(
			seedColorSlot(
				fieldName,
				effectiveType(dataset, fieldName, overrides),
				theme,
				paletteKind
			)
		)
	}

	const fieldType = dataset && field ? effectiveType(dataset, field, overrides) : null
	const isQuant = fieldType === "quantitative" || fieldType === "temporal"
	const dataExtent = useQuantFieldExtent(dataset?.rows, field, fieldType)

	return (
		<div className="flex flex-col gap-2">
			{showSelect ? (
				<SelectInput
					label="Vary by"
					labelClassName={LABEL_COL}
					value={
						inheriting
							? SLOT_INHERIT_VALUE
							: derived?.picked && derived.option
								? derived.option.value
								: (field ?? "")
					}
					options={fieldOptions}
					onChange={setField}
					disabled={!dataset}
					selectClassName="flex-1"
				/>
			) : null}
			{derived?.note && <p className="vc-help">{derived.note}</p>}
			{field !== null && levelNote?.(field) && <p className="vc-help">{levelNote(field)}</p>}
			{inheriting && showSelect ? (
				inheritHelp ? <p className="vc-help">{inheritHelp}</p> : null
			) : derived?.active ? (
				<SlotCategoricalControls
					labelPrefix={labelPrefix}
					slotCfg={slotCfg}
					fieldName={null}
					fieldType="categorical"
					dataset={dataset}
					updateSlot={updateSlot}
					levels={derived.levels}
				/>
			) : field === null || !acceptsFieldMapping ? (
				<div className="flex flex-wrap items-center gap-2">
					<ColorInput
						label="Color"
						labelClassName={LABEL_COL}
						value={singleColor}
						onChange={(c) => updateSlot({ singleColor: c })}
						palette={
							paletteKind === "text"
								? undefined
								: paletteKind === "fill"
									? resolveFillPalettePick(theme).colors
									: (theme.categoricalPalettes.find(
											(p) => p.id === theme.defaultCategoricalPaletteId,
										)?.colors ?? CATEGORICAL_HUE_PALETTE)
						}
						paletteKind={paletteKind === "text" ? "text" : "categorical"}
						pickerLabel={`Pick palette color for ${labelPrefix}`}
					/>
					{singleColor !== defaultColor && (
						<ResetLink onClick={() => updateSlot({ singleColor: defaultColor })} />
					)}
				</div>
			) : isQuant ? (
				<QuantitativePanel
					hueConfig={slotCfg?.hue}
					theme={theme}
					update={(next) => updateSlot({ hue: next })}
					dataExtent={dataExtent}
				/>
			) : (
				<SlotCategoricalControls
					labelPrefix={labelPrefix}
					slotCfg={slotCfg}
					fieldName={field}
					fieldType={fieldType ?? "categorical"}
					dataset={dataset}
					updateSlot={updateSlot}
					shown={(() => {
						const drawn = drawnLevels?.(field)
						return drawn ? new Set(drawn) : undefined
					})()}
				/>
			)}
		</div>
	)
}

/** One color-slot subheader: `ColorSlotControls` writing to
 * `channelConfigs.colorSlots[def.key]`. `extra` renders slot-specific controls
 * beneath the uniform block (e.g. the regression line's width); `extraChanged`
 * folds their deviation into the subheader dot. */
const ColorSlotSubsection = ({
	def,
	paletteKind,
	extra,
	extraChanged = false,
	legacyCfg,
	transformWrite = (c) => c,
}: {
	def: ColorSlotDef
	/** The theme palette the part seeds and leads with, by its kind
	 *  (`partPaletteKind`): the fill palette for a body under a line or
	 *  points, Color's palette for a line, an outline or a point. */
	paletteKind: SlotPaletteKind
	extra?: React.ReactNode
	extraChanged?: boolean
	/** What an UNSTORED slot draws through older config fields (the radar
	 *  outline's connection palette), shown and seeded from until the first
	 *  edit. */
	legacyCfg?: ColorSlotConfig
	/** Applied to every write — clears those older fields once the slot owns
	 *  the color. */
	transformWrite?: (configs: ChannelConfigs) => ChannelConfigs
}) => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const theme = useCurrentTheme()
	const encodings = useAtomValue(currentEncodingsAtom)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const dataset = useCurrentDatasetView()

	const storedCfg = configs.colorSlots?.[def.key]
	// An untouched Color-following slot (violin / box, density-curve fill)
	// varies by the Color variable — shown as exactly that, the same config
	// the renderer derives (`withColorSlotDefaults`), never persisted.
	const hueField = encodings.hue?.field ?? null
	const hueType =
		dataset && hueField ? effectiveType(dataset, hueField, overrides) : null
	const dflt = defaultColorSlot(def.key, encodings, configs, hueType, theme)
	// A part with an "Auto" entry shows Auto while untouched — its help line
	// says what Auto follows — rather than the palette Auto resolves to
	// (which the renderer derives the same way).
	const showsAuto = def.inherit !== undefined
	const derivedCfg = storedCfg ? undefined : showsAuto ? legacyCfg : (dflt ?? legacyCfg)
	const slotCfg = storedCfg ?? derivedCfg
	// The variable the untouched slot varies by, touched or not: re-picking
	// it returns to the live default.
	const defaultField = showsAuto ? null : (dflt?.field ?? null)
	// The single-color default for this slot: a Color-following fill's
	// single-color default (the fill-palette color analogous to the marks'),
	// else the legacy value it superseded, else the theme default for this
	// target. `reset` returns to this.
	const defaultColor =
		(dflt && dflt.field === null ? dflt.singleColor : undefined) ??
		legacySlotColor(def.key, configs) ??
		def.themeColor(theme)
	const singleColor = slotCfg?.singleColor ?? defaultColor

	// Merge a partial slot update, always carrying a concrete `singleColor` and
	// `field` so the stored slot is well-formed once created.
	const updateSlot = (partial: Partial<ColorSlotConfig>) =>
		setConfigs((prev) => {
			// The first edit of an untouched Color-following slot starts from
			// the default it displays (field + palette), so a swatch tweak
			// doesn't drop the Vary by.
			const existing = prev.colorSlots?.[def.key] ?? derivedCfg
			const base: ColorSlotConfig = {
				field: existing?.field ?? null,
				singleColor: existing?.singleColor ?? singleColor,
				...existing,
			}
			const next = { ...base, ...partial }
			// An edit that lands back on the Color-following default (a Reset,
			// "— none —" with no Color variable) stores nothing, so the slot
			// keeps tracking the live default.
			if (isDefaultColorSlot(next, dflt)) {
				const { [def.key]: _removed, ...rest } = prev.colorSlots ?? {}
				return transformWrite({ ...prev, colorSlots: rest })
			}
			return transformWrite({
				...prev,
				colorSlots: { ...prev.colorSlots, [def.key]: next },
			})
		})

	// Inherit-capable slots (regression, combo points) render the Color mapping's
	// colors while UNCONFIGURED, so they lead with an explicit "Automatic"
	// option; picking it deletes the stored slot, returning to that state.
	const clearSlot = () =>
		setConfigs((prev) => {
			if (!prev.colorSlots?.[def.key]) return transformWrite(prev)
			const { [def.key]: _removed, ...rest } = prev.colorSlots
			return transformWrite({ ...prev, colorSlots: rest })
		})

	// This slot deviates when it has a field mapped, a picked palette, or a
	// single color moved off the slot's default — shared with the top-level
	// Color dot so they can't drift.
	const slotChanged = colorSlotEdited(def.key, storedCfg, configs, theme, hueField)

	// The intervals' parts also vary by "Intervals" (lib/intervalsVariable),
	// and a band's body only by what is constant along its series.
	const intervalsPart =
		def.key === "intervalFill" ? "fillColor" : def.key === "intervalLine" ? "lineColor" : null
	const intervals = useIntervalsVariable()
	const band = useBandVaryBy(def.key === "intervalFill")
	const { plan: intervalPlan } = useIntervalPlan()
	const derived: SlotDerivedVaryBy | undefined = intervalsPart
		? {
				option: intervals.option(intervalsPart),
				picked: intervals.picked(intervalsPart),
				active: intervals.active(intervalsPart),
				note: intervals.note(intervalsPart),
				levels: {
					values: intervals.levels(intervalsPart).map((l) => l.key),
					labels: intervals.levels(intervalsPart).map((l) => l.label),
				},
				pick: () =>
					setConfigs((prev) =>
						transformWrite(
							withIntervalsPartPicked(prev, intervalsPart, {
								plan: intervalPlan,
								theme,
								singleColor,
							})
						)
					),
				unpick: () => setConfigs((prev) => transformWrite(withoutIntervalsPart(prev, intervalsPart))),
			}
		: undefined
	const bandPart = def.key === "intervalFill" && band.band
	// Decision 12: a part drawn one look per series (a line, an area's points)
	// offers only variables constant along each series.
	const perSeries = useSlotVaryByFilter(def.key)
	// A pick kept from another chart type that this one can't show.
	const offNote = useNotInEffectNote(`color:${def.key}`)

	return (
		<CollapsibleSubsection
			title={def.label}
			changed={slotChanged || extraChanged}
			jumpId={`color:${def.key}`}
		>
			<ColorSlotControls
				labelPrefix={def.label}
				slotCfg={slotCfg}
				defaultColor={defaultColor}
				acceptsFieldMapping={def.acceptsFieldMapping}
				inheritLabel={def.inherit?.label}
				inheritHelp={def.inherit?.help}
				clearSlot={def.inherit || defaultField ? clearSlot : undefined}
				defaultField={defaultField}
				paletteKind={paletteKind}
				updateSlot={updateSlot}
				derived={derived}
				canVary={bandPart ? band.canVary : perSeries}
				drawnLevels={bandPart ? band.drawnLevels : undefined}
				levelNote={bandPart ? band.note : offNote}
			/>
			{/* Conditional line-color rules — the same "+ Add color rule" editor
			 *  Fill and Outline carry. Stored on the slot (`colorRules`), so the
			 *  first touch writes a well-formed slot and the slot owns the stroke
			 *  from then on (see `resolveConnectionStroke`). */}
			{def.key === "line" && (
				<ColorRulesEditor
					rules={slotCfg?.colorRules ?? []}
					onChange={(colorRules) => updateSlot({ colorRules })}
					defaultColor={singleColor}
					ruleLabel="line"
					help={markRuleHelp("line", slotCfg?.field ?? null)}
				/>
			)}
			{extra}
		</CollapsibleSubsection>
	)
}

/** Per-category palette + swatch editor for a categorically-mapped slot.
 * Mirrors the outline panel's categorical control but writes the slot's own
 * `palette` (scheme) and `hue.colors` (per-value overrides). */
const SlotCategoricalControls = ({
	labelPrefix,
	slotCfg,
	fieldName,
	fieldType,
	dataset,
	updateSlot,
	levels,
	shown,
}: {
	labelPrefix: string
	slotCfg: ColorSlotConfig | undefined
	/** The variable the levels belong to; null for a derived one. */
	fieldName: string | null
	fieldType: string
	dataset: ReturnType<typeof useCurrentDatasetView>
	updateSlot: (partial: Partial<ColorSlotConfig>) => void
	/** The levels to list in place of the variable's own: a derived
	 *  variable's (keys and names). */
	levels?: { values: string[]; labels: string[] }
	/** Only these of the variable's levels get a row (a band draws only its
	 *  series' first rows'). Absent = all. */
	shown?: ReadonlySet<string>
}) => {
	const theme = useCurrentTheme()
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const levelOrder = fieldName ? levelOrders[fieldName] : undefined
	const colorLink = useColorLink()

	const isOrdinal = fieldType === "ordinal"
	const palettes = isOrdinal ? theme.ordinalPalettes : theme.categoricalPalettes
	const scheme =
		slotCfg?.palette && slotCfg.palette.length > 0
			? slotCfg.palette
			: CATEGORICAL_HUE_PALETTE
	const catCfg =
		slotCfg?.hue?.kind === "categorical" ? slotCfg.hue : DEFAULT_CATEGORICAL_HUE_CONFIG

	// A level list given (a derived variable, a band's drawn levels) wins.
	const uniqueValues =
		levels?.values ??
		(fieldName
			? uniqueFieldValues(dataset?.rows ?? [], fieldName, { type: fieldType as FieldType })
			: [])

	const changePalette = (paletteId: string) =>
		updateSlot(pickSlotPalette(theme, paletteId, fieldType as FieldType))
	const setColor = (value: string, color: string) =>
		updateSlot({ hue: { ...catCfg, colors: { ...catCfg.colors, [value]: color } } })
	const resetColor = (value: string) => {
		const { [value]: _removed, ...rest } = catCfg.colors
		updateSlot({ hue: { ...catCfg, colors: rest } })
	}

	return (
		<div className="flex flex-col gap-3">
			{palettes.length > 1 && (
				<SelectInput
					label="Palette"
					labelClassName={LABEL_COL}
					value={slotCfg?.paletteId ?? palettes[0]?.id ?? ""}
					options={palettes.map((p) => ({ value: p.id, label: p.name }))}
					onChange={changePalette}
					selectClassName="flex-1"
				/>
			)}
			<CategoricalSwatchList
				values={uniqueValues}
				labels={levels?.labels}
				shown={shown}
				scheme={scheme}
				colors={catCfg.colors}
				defaults={fieldName ? linkedCategoryColors(colorLink, fieldName, scheme) : undefined}
				onSetColor={setColor}
				onResetColor={resetColor}
				labelPrefix={labelPrefix}
				order={levelOrder}
				orderType={isOrdinal ? "ordinal" : "categorical"}
			/>
		</div>
	)
}
