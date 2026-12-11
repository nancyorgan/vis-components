import { useAtom, useAtomValue } from "jotai"
import {
	DEFAULT_ANGLE,
	DEFAULT_ANGLE_CONFIG,
	DEFAULT_DONUT_HOLE_RADIUS,
	DEFAULT_LENGTH_CONFIG,
	type AngleConfig,
	type LengthConfig,
} from "../../../lib/channelConfig"
import {
	isBarModeId,
	isComboModeId,
	isPieModeId,
} from "../../../lib/chartModes/families"
import { useChartModeDef } from "../../../store/useChartModeDef"
import { angleConfigFromTheme, valueChanged } from "../../../lib/themeConfig"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
} from "../../../store/atoms"
import { useCurrentTheme } from "../../../store/useCurrentTheme"
import { useCurrentDatasetView } from "../../../store/useCurrentDatasetView"
import { effectiveType } from "../../../lib/fieldType"
import { angleCategories, angleLevelDegrees } from "../../../lib/scales"
import { LevelValueRows } from "./LevelValueRows"

import { CollapsibleSubsection } from "../../../../../components/ui/CollapsibleSubsection"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { NumberInput } from "../../../../../components/ui/NumberInput"
import { ResetLink } from "../../../../../components/ui/ResetLink"
import { Segmented } from "../../../../../components/ui/Segmented"
import { SidebarJumpText, channelJump } from "../../../../../components/ui/SidebarJumpLink"
import { combine as c } from "../../../../../lib/cls"
import { useDrawnParts } from "../../../store/usePartsContext"
import { TickFormatControl, ordinalSuffix } from "./AxisOptionsPanel"
import { sizeJumpId } from "./SizeThicknessSections"

// ---------------------------------------------------------------------------
// Angle
// ---------------------------------------------------------------------------
export const AngleOptionsPanel = () => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const encodings = useAtomValue(currentEncodingsAtom)
	const theme = useCurrentTheme()
	const fieldMapped = !!encodings.angle?.field

	const currentAngle = configs.defaultAngle ?? DEFAULT_ANGLE
	// The unmapped Angle turns every mark by one amount — which only point
	// glyphs (not a Segment's ends) and line segments do.
	const parts = useDrawnParts()
	const marksTurn = parts.turns
	// The theme's angle defaults — used both as the live fallback and as the
	// "reset" target / "is this default?" reference, so the panel's notion of
	// default matches the "changed" dot's baseline (which is theme-derived).
	const themeAngle = angleConfigFromTheme(theme)
	const cfg = configs.angle ?? themeAngle
	// A category on Angle: its levels in rank order (`angleCategories`).
	const dataset = useCurrentDatasetView()
	const fieldOverrides = useAtomValue(currentFieldOverridesAtom)
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const angleField = encodings.angle?.field ?? null
	const angleLevels =
		dataset && angleField
			? angleCategories(
					dataset.rows.map((r) => r[angleField]),
					effectiveType(dataset, angleField, fieldOverrides),
					levelOrders[angleField]
				)
			: null

	// A polar mode that draws its angle axis (radar — declared as
	// `canvas.polarAxes.angle`) owns the perimeter spokes + labels around
	// the dial, so when the chart resolves to one AND both r + angle are
	// mapped, surface the Spokes / Spoke Labels sections below the Angle
	// Extent section.
	const modeDef = useChartModeDef()
	const modeId = modeDef.id
	const isRadarMode = modeDef.canvas.polarAxes?.angle === true
	const showRadarAxisControls = isRadarMode && fieldMapped

	// Pie/Donut toggle lives in the Angle panel for the three pie modes
	// (the only modes PiePlot renders). The donut hole is a percentage of
	// the pie radius: 0 → solid pie, >0 → donut. The toggle's "Donut"
	// state is derived from that value rather than a separate boolean, so
	// there's a single source of truth (matches the Line/Area toggle's
	// non-redundant design).
	const isPieMode = isPieModeId(modeId)
	const holeRadius = cfg.donutHoleRadius ?? 0
	const isDonut = holeRadius > 0

	const updateCfg = (next: Partial<AngleConfig>) => {
		// Seed from the THEME's full angle config (which carries the radar-axis
		// fields) so the stored slice matches the "changed" dot's baseline —
		// otherwise resetting min/max can't clear the dot (the extra default
		// fields the panel writes aren't in the baseline).
		setConfigs((prev) => ({
			...prev,
			angle: { ...angleConfigFromTheme(theme), ...prev.angle, ...next },
		}))
	}

	if (fieldMapped) {
		const extentChanged =
			valueChanged(cfg.minAngle, themeAngle.minAngle) ||
			valueChanged(cfg.maxAngle, themeAngle.maxAngle)
		const extent = (
			<AngleExtentControls
				cfg={cfg}
				themeAngle={themeAngle}
				updateCfg={updateCfg}
			/>
		)
		// Mark-rotation angle (scatter etc.): a category gets one angle per
		// level, as Size gives one size per level (Nancy, 2026-12-10); a
		// number the extent range. A lone section needs no header.
		if (!isRadarMode && !isPieMode) {
			return (
				<div className="vc-option-panel">
					{angleLevels ? (
						<LevelValueRows
							title="Angle per category"
							levels={angleLevels}
							spreadFor={(level) =>
								angleLevelDegrees(angleLevels.indexOf(level), angleLevels.length, cfg.minAngle, cfg.maxAngle, cfg.levelSpread)
							}
							overrides={cfg.overrides ?? {}}
							setOverride={(level, deg) => {
								const { [level]: _gone, ...rest } = cfg.overrides ?? {}
								updateCfg({ overrides: deg === null ? rest : { ...rest, [level]: deg } })
							}}
							min={-360}
							max={360}
							step={5}
							suffix="°"
						/>
					) : (
						extent
					)}
				</div>
			)
		}
		// Polar modes (radar, pies) group the controls under collapsible
		// subsections so the panel opens as a compact list of headers.
		return (
			<div className="vc-option-panel">
				{isPieMode && (
					<PieDonutControls
						isDonut={isDonut}
						holeRadius={holeRadius}
						updateCfg={updateCfg}
					/>
				)}
				<CollapsibleSubsection title="Angle extent" changed={extentChanged}>
					{extent}
				</CollapsibleSubsection>
				{showRadarAxisControls && (
					<>
						<RadarSpokesSection
							cfg={cfg}
							themeAngle={themeAngle}
							updateCfg={updateCfg}
						/>
						<RadarSpokeLabelsSection
							cfg={cfg}
							themeAngle={themeAngle}
							updateCfg={updateCfg}
						/>
					</>
				)}
			</div>
		)
	}

	if (!marksTurn)
		return (
			<div className="vc-option-panel">
				<p className="vc-help">
					This chart&apos;s marks don&apos;t turn, so there is no angle to set.
				</p>
			</div>
		)

	return (
		<div className="vc-option-panel">
			<div className="flex items-center gap-2">
				<NumberInput
					label="Angle"
					labelClassName={LABEL_COL}
					value={currentAngle}
					min={-360}
					max={360}
					step={5}
					onChange={(n) =>
						setConfigs((prev) => ({
							...prev,
							defaultAngle: n,
						}))
					}
					inputClassName="w-20"
					suffix="°"
				/>
				{currentAngle !== 0 && (
					<ResetLink
						onClick={() =>
							setConfigs((prev) => ({
								...prev,
								defaultAngle: 0,
							}))
						}
					/>
				)}
			</div>
		</div>
	)
}

/** Min / Max sweep bounds (degrees). Shared by the flat mark-rotation layout
 *  and the polar modes' "Angle Extent" subsection so the rows are identical
 *  either way. */
const AngleExtentControls = ({
	cfg,
	themeAngle,
	updateCfg,
}: {
	cfg: AngleConfig
	themeAngle: AngleConfig
	updateCfg: (next: Partial<AngleConfig>) => void
}) => (
	<>
		<div className="flex items-center gap-2">
			<NumberInput
				label="Min"
				labelClassName={LABEL_COL}
				value={cfg.minAngle}
				min={-360}
				max={360}
				step={5}
				onChange={(minAngle) => updateCfg({ minAngle })}
				inputClassName="w-20"
				suffix="°"
			/>
			{cfg.minAngle !== themeAngle.minAngle && (
				<ResetLink
					onClick={() => updateCfg({ minAngle: themeAngle.minAngle })}
					underline
				/>
			)}
		</div>
		<div className="flex items-center gap-2">
			<NumberInput
				label="Max"
				labelClassName={LABEL_COL}
				value={cfg.maxAngle}
				min={-360}
				max={360}
				step={5}
				onChange={(maxAngle) => updateCfg({ maxAngle })}
				inputClassName="w-20"
				suffix="°"
			/>
			{cfg.maxAngle !== themeAngle.maxAngle && (
				<ResetLink
					onClick={() => updateCfg({ maxAngle: themeAngle.maxAngle })}
					underline
				/>
			)}
		</div>
	</>
)

const PIE_DONUT_SEGMENTS = [
	{ key: "pie", label: "Pie" },
	{ key: "donut", label: "Donut" },
] as const

/** The Round / Square cap choices of a stroke with plain ends — Length's
 *  segments, and the Interval line (IntervalOptionsPanel). */
export const LINE_CAP_SEGMENTS = [
	{ key: "round", label: "Round" },
	{ key: "square", label: "Square" },
] as const

/** Pie ↔ Donut toggle plus the donut hole-radius input, styled to match
 *  the Line/Area "Chart type" toggle in ConnectionOptionsPanel. "Donut"
 *  sets the hole to a sensible default; "Pie" zeroes it. The hole-radius
 *  input only shows in donut mode and is a percentage of the pie radius. */
const PieDonutControls = ({
	isDonut,
	holeRadius,
	updateCfg,
}: {
	isDonut: boolean
	holeRadius: number
	updateCfg: (next: Partial<AngleConfig>) => void
}) => {
	return (
		<>
			<div className="flex items-center gap-2 text-sm">
				<span className={`shrink-0 ${LABEL_COL}`}>Chart type</span>
				<Segmented
					ariaLabel="Chart type"
					value={isDonut ? "donut" : "pie"}
					segments={PIE_DONUT_SEGMENTS}
					onChange={(kind) =>
						updateCfg({
							donutHoleRadius: kind === "donut" ? DEFAULT_DONUT_HOLE_RADIUS : 0,
						})
					}
				/>
			</div>
			{isDonut && (
				<div className="flex items-center gap-2">
					<NumberInput
						label="Hole radius"
						labelClassName={LABEL_COL}
						value={holeRadius}
						min={5}
						max={90}
						step={5}
						clamp
						onChange={(n) => updateCfg({ donutHoleRadius: n })}
						inputClassName="w-16"
						suffix="%"
					/>
					{holeRadius !== DEFAULT_DONUT_HOLE_RADIUS && (
						<ResetLink
							onClick={() =>
								updateCfg({ donutHoleRadius: DEFAULT_DONUT_HOLE_RADIUS })
							}
							underline
						/>
					)}
				</div>
			)}
		</>
	)
}

/** Radar "Spokes" subsection — the number of spokes (quantitative /
 *  temporal angle only). Their line styling (color, thickness, opacity) is
 *  the R position menu's Spine section. Only mounted when the active mode
 *  resolves to radar AND a field is mapped to angle. */
const RadarSpokesSection = ({
	cfg,
	themeAngle,
	updateCfg,
}: {
	cfg: AngleConfig
	themeAngle: AngleConfig
	updateCfg: (next: Partial<AngleConfig>) => void
}) => {
	const defaultTickCount = themeAngle.tickCount ?? DEFAULT_ANGLE_CONFIG.tickCount ?? 6
	const tickCount = cfg.tickCount ?? defaultTickCount
	const changed = valueChanged(cfg.tickCount, themeAngle.tickCount)

	return (
		<CollapsibleSubsection title="Spokes" changed={changed}>
			<div className="flex items-center gap-2">
				<NumberInput
					label="Spokes"
					labelClassName={LABEL_COL}
					value={tickCount}
					min={2}
					max={36}
					step={1}
					clamp
					onChange={(n) => updateCfg({ tickCount: n })}
					inputClassName="w-16"
				/>
				{tickCount !== defaultTickCount && (
					<ResetLink
						onClick={() => updateCfg({ tickCount: defaultTickCount })}
						underline
					/>
				)}
			</div>
			<p className="vc-help">
				Style the spokes under{" "}
				<SidebarJumpText target={channelJump("r", "r:spine")}>R position → Spine</SidebarJumpText>.
			</p>
		</CollapsibleSubsection>
	)
}

/** Radar "Spoke Labels" subsection — the perimeter labels at each spoke:
 *  rotation, number / date format, label stride (every Nth spoke), and
 *  radial distance from the chart. */
const RadarSpokeLabelsSection = ({
	cfg,
	themeAngle,
	updateCfg,
}: {
	cfg: AngleConfig
	themeAngle: AngleConfig
	updateCfg: (next: Partial<AngleConfig>) => void
}) => {
	const defaultLabelAngle = themeAngle.tickLabelAngle ?? 0
	const tickLabelAngle = cfg.tickLabelAngle ?? defaultLabelAngle
	const defaultEvery = themeAngle.tickLabelEvery ?? 1
	const labelEvery = cfg.tickLabelEvery ?? defaultEvery
	const defaultDistance = themeAngle.tickLabelDistance ?? 0
	const labelDistance = cfg.tickLabelDistance ?? defaultDistance
	const formatChanged = valueChanged(cfg.customFormat, themeAngle.customFormat)
	const changed =
		valueChanged(cfg.tickLabelAngle, themeAngle.tickLabelAngle) ||
		formatChanged ||
		valueChanged(cfg.tickLabelEvery, themeAngle.tickLabelEvery) ||
		valueChanged(cfg.tickLabelDistance, themeAngle.tickLabelDistance)

	return (
		<CollapsibleSubsection title="Spoke labels" changed={changed}>
			<div className="flex items-center gap-2">
				<NumberInput
					label="Label angle"
					labelClassName={LABEL_COL}
					value={tickLabelAngle}
					min={-90}
					max={90}
					step={1}
					clamp
					onChange={(n) => updateCfg({ tickLabelAngle: n })}
					inputClassName="w-20"
					suffix="°"
				/>
				{tickLabelAngle !== defaultLabelAngle && (
					<ResetLink
						onClick={() => updateCfg({ tickLabelAngle: defaultLabelAngle })}
						underline
					/>
				)}
			</div>
			<TickFormatControl
				value={cfg.customFormat ?? ""}
				changed={formatChanged}
				onChange={(customFormat) => updateCfg({ customFormat })}
			/>
			<div className="flex items-center gap-2 text-sm">
				<NumberInput
					label="Label every"
					labelClassName={LABEL_COL}
					value={labelEvery}
					min={1}
					max={36}
					step={1}
					clamp
					onChange={(tickLabelEvery) => updateCfg({ tickLabelEvery })}
					inputClassName="w-20"
				/>
				<span className="text-sm vc-muted">
					{labelEvery > 1 ? `${ordinalSuffix(labelEvery)} spoke` : "spoke"}
				</span>
				{labelEvery !== defaultEvery && (
					<ResetLink
						onClick={() => updateCfg({ tickLabelEvery: defaultEvery })}
						underline
					/>
				)}
			</div>
			<div className="flex items-center gap-2">
				<NumberInput
					label="Distance"
					labelClassName={LABEL_COL}
					value={labelDistance}
					min={-200}
					max={200}
					step={1}
					onChange={(tickLabelDistance) => updateCfg({ tickLabelDistance })}
					inputClassName="w-20"
					suffix="px"
				/>
				{labelDistance !== defaultDistance && (
					<ResetLink
						onClick={() => updateCfg({ tickLabelDistance: defaultDistance })}
						underline
					/>
				)}
			</div>
		</CollapsibleSubsection>
	)
}

/** Bar charts' gap-between-bars knob, in PIXELS; bar width is whatever
 *  remains of each category slot, so one input controls both. Auto (null)
 *  is the proportional 15%-of-slot gap — not a fixed px value — so this is
 *  a clear-to-null input (`onClear`), mirroring the panel's default-length
 *  input below. */
const BarGapControl = ({
	barGapPx,
	onChange,
}: {
	barGapPx: number | null
	onChange: (next: number | null) => void
}) => (
	<>
		<div className="flex items-center gap-2">
			<NumberInput
				label="Bar gap"
				labelClassName={LABEL_COL}
				min={0}
				step={1}
				value={barGapPx}
				placeholder="Auto"
				onChange={(next) => onChange(Math.max(0, next))}
				onClear={() => onChange(null)}
				suffix="px"
			/>
			{barGapPx !== null && (
				<ResetLink
					onClick={() => onChange(null)}
					underline
				/>
			)}
		</div>
	</>
)

/** The two readings of `x + y + length` (`LengthConfig.render`). */
const DRAW_AS_SEGMENTS = [
	{ key: "segments", label: "Segments" },
	{ key: "bars", label: "Bars" },
] as const

/** Length → "Draw as": with BOTH positions and Length mapped the chart can
 *  be the line-segment scatter (default) or a bar + marks combo — Length as
 *  bars on the measure axis, the other position variable as marks on that
 *  same axis (a line when Connection is mapped). Shown only for that
 *  signature: plain bars and lone segments have one reading. */
const DrawAsControl = ({
	value,
	onChange,
}: {
	value: "segments" | "bars"
	onChange: (next: "segments" | "bars") => void
}) => (
	<>
		<div className="flex items-center gap-2 text-sm">
			<span
				className={c(
					"shrink-0",
					LABEL_COL,
					value === "bars" && "font-semibold !text-vc-section-header"
				)}
			>
				Draw as
			</span>
			<Segmented
				ariaLabel="Draw length as"
				value={value}
				segments={DRAW_AS_SEGMENTS}
				onChange={onChange}
			/>
		</div>
		{value === "segments" && (
			<p className="vc-help">
				Each point draws as a line segment of that length. Choose Bars for a
				bar chart with the other position variable as a line or points over
				it.
			</p>
		)}
	</>
)

// ---------------------------------------------------------------------------
// Length
// ---------------------------------------------------------------------------
export const LengthOptionsPanel = () => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const encodings = useAtomValue(currentEncodingsAtom)
	const fieldMapped = !!encodings.length?.field

	const currentLength = configs.defaultLength ?? null
	const cfg = configs.length ?? DEFAULT_LENGTH_CONFIG
	const setRender = (render: "segments" | "bars") =>
		setConfigs((prev) => ({
			...prev,
			length: {
				...(prev.length ?? DEFAULT_LENGTH_CONFIG),
				// Segments is the default: store it as absent so an untouched
				// chart stays byte-identical.
				render: render === "bars" ? "bars" : undefined,
			},
		}))

	// What length MEANS here is a declared mode trait (`canvas.lengthRole`),
	// branched on BEFORE the field check: a histogram is a bar mode with no
	// length field mapped, and used to fall through to the scatter-style
	// "default length" control — inert there (only scatter marks read it)
	// and captioned for line segments.
	const modeDef = useChartModeDef()
	const { lengthRole } = modeDef.canvas
	// A pure density curve draws no marks for a length to turn into segments.
	const parts = useDrawnParts()
	// Bar charts get the band-gap knob: pixels of each category slot left as
	// gap between bars (bar width is the remainder, so one value controls
	// both). Bars only — areas have no band scale to pad — and only with a
	// length field: a bar mode WITHOUT one is a histogram, whose bins abut
	// by design (BarPlot forces zero padding), so the knob would be inert.
	const showBarGap = isBarModeId(modeDef.id) && fieldMapped
	// "Draw as" applies to the one signature with two readings: both
	// positions + Length (no angle / r). Offered on the segment scatter that
	// signature renders by default, and on the combo it turns into.
	const comboSignature =
		fieldMapped &&
		!!encodings.x?.field &&
		!!encodings.y?.field &&
		!encodings.angle?.field &&
		!encodings.r?.field
	const showDrawAs =
		isComboModeId(modeDef.id) || (comboSignature && lengthRole === "mark")
	const drawAs = (
		<DrawAsControl
			value={cfg.render === "bars" ? "bars" : "segments"}
			onChange={setRender}
		/>
	)

	if (lengthRole === "none" || (lengthRole === "mark" && !parts.marks)) {
		return (
			<div className="vc-option-panel">
				<div className="vc-help">This chart type doesn&apos;t draw length.</div>
			</div>
		)
	}

	if (lengthRole === "measure") {
		// A histogram (bar mode, no length field) offers neither control:
		// render nothing rather than an empty panel.
		if (!showDrawAs && !showBarGap) return null
		return (
			<div className="vc-option-panel">
				{showDrawAs && drawAs}
				{showBarGap && (
					<BarGapControl
						barGapPx={configs.length?.barGapPx ?? null}
						onChange={(barGapPx) =>
							setConfigs((prev) => ({
								...prev,
								length: {
									...(prev.length ?? DEFAULT_LENGTH_CONFIG),
									barGapPx,
								},
							}))
						}
					/>
				)}
			</div>
		)
	}

	if (fieldMapped) {
		return (
			<div className="vc-option-panel">
				{showDrawAs && drawAs}
				<div className="flex items-center gap-2">
					<NumberInput
						label="Min"
						labelClassName={LABEL_COL}
						value={cfg.minLength}
						min={1}
						max={200}
						step={1}
						onChange={(n) =>
							setConfigs((prev) => ({
								...prev,
								length: {
									...(prev.length ?? DEFAULT_LENGTH_CONFIG),
									minLength: n,
								},
							}))
						}
						inputClassName="w-20"
						suffix="px"
					/>
					{cfg.minLength !== DEFAULT_LENGTH_CONFIG.minLength && (
						<ResetLink
							onClick={() =>
								setConfigs((prev) => ({
									...prev,
									length: {
										...(prev.length ?? DEFAULT_LENGTH_CONFIG),
										minLength: DEFAULT_LENGTH_CONFIG.minLength,
									},
								}))
							}
							underline
						/>
					)}
				</div>
				<div className="flex items-center gap-2">
					<NumberInput
						label="Max"
						labelClassName={LABEL_COL}
						value={cfg.maxLength}
						min={1}
						max={200}
						step={1}
						onChange={(n) =>
							setConfigs((prev) => ({
								...prev,
								length: {
									...(prev.length ?? DEFAULT_LENGTH_CONFIG),
									maxLength: n,
								},
							}))
						}
						inputClassName="w-20"
						suffix="px"
					/>
					{cfg.maxLength !== DEFAULT_LENGTH_CONFIG.maxLength && (
						<ResetLink
							onClick={() =>
								setConfigs((prev) => ({
									...prev,
									length: {
										...(prev.length ?? DEFAULT_LENGTH_CONFIG),
										maxLength: DEFAULT_LENGTH_CONFIG.maxLength,
									},
								}))
							}
							underline
						/>
					)}
				</div>
				<div className="text-sm vc-muted">
					Defaults: {DEFAULT_LENGTH_CONFIG.minLength}px –{" "}
					{DEFAULT_LENGTH_CONFIG.maxLength}px
				</div>
				<SegmentPropertiesSection />
			</div>
		)
	}

	return (
		<div className="vc-option-panel">
			<div className="flex items-center gap-2">
				<NumberInput
					label="Length"
					labelClassName={LABEL_COL}
					changed={currentLength !== null}
					min={2}
					max={200}
					step={1}
					value={currentLength}
					placeholder="—"
					onChange={(defaultLength) =>
						setConfigs((prev) => ({ ...prev, defaultLength }))
					}
					onClear={() => setConfigs((prev) => ({ ...prev, defaultLength: null }))}
					suffix="px"
				/>
				{currentLength !== null && (
					<ResetLink
						ariaLabel="Reset length"
						onClick={() =>
							setConfigs((prev) => ({
								...prev,
								defaultLength: null,
							}))
						}
					/>
				)}
			</div>
			<div className="vc-help">
				Set a length to render all marks as line segments. Clear to use shapes.
			</div>
			{currentLength !== null && <SegmentPropertiesSection />}
		</div>
	)
}

/** Length → "Segment properties": the cap of the line segments a scatter
 *  draws when Length is mapped (or a default length is set). Their
 *  THICKNESS is under Size → Segment, with every other thickness. */
const SegmentPropertiesSection = () => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const length = configs.length ?? DEFAULT_LENGTH_CONFIG
	const lineCap = length.segmentLineCap ?? "round"
	const updateLength = (next: Partial<LengthConfig>) =>
		setConfigs((prev) => ({
			...prev,
			length: { ...(prev.length ?? DEFAULT_LENGTH_CONFIG), ...next },
		}))

	const lineCapChanged = lineCap !== "round"

	return (
		<CollapsibleSubsection
			title="Segment properties"
			changed={lineCapChanged}
		>
			<div className="flex flex-col gap-2">
				<div className="flex items-center gap-2 text-sm">
					<span
						className={c(
							"shrink-0",
							LABEL_COL,
							lineCapChanged && "font-semibold !text-vc-section-header"
						)}
					>
						Line cap
					</span>
					<Segmented
						ariaLabel="Line cap"
						value={lineCap}
						segments={LINE_CAP_SEGMENTS}
						onChange={(segmentLineCap) => updateLength({ segmentLineCap })}
					/>
				</div>
				<p className="vc-help">
					Set the segment thickness under{" "}
					<SidebarJumpText target={channelJump("area", sizeJumpId("segment"))}>Size → Segment</SidebarJumpText>.
				</p>
			</div>
		</CollapsibleSubsection>
	)
}
