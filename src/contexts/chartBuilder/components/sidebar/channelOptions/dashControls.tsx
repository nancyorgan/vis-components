import { useState } from "react"
import { useAtom, useAtomValue } from "jotai"

import {
	DEFAULT_DASH_RANGE,
	DEFAULT_REGRESSION_CONFIG,
	type DashRangeConfig,
	type LineDashPattern,
	type RegressionConfig,
} from "../../../lib/channelConfig"
import { DASH_CYCLE } from "../../../lib/dashPatterns"
import { withIntervalLineSettings } from "../../../lib/intervalLineStyle"
import {
	axisConfigFromTheme,
	connectionConfigFromTheme,
	valueChanged,
} from "../../../lib/themeConfig"
import {
	currentChannelConfigsAtom,
	currentThemeIdAtom,
	themeAtom,
	themesAtom,
} from "../../../store/atoms"

import { CollapsibleSubsection } from "../../../../../components/ui/CollapsibleSubsection"
import { ResetLink } from "../../../../../components/ui/ResetLink"
import { PLAIN_ROWS } from "../../../../../components/ui/rowGroup"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { Checkbox } from "../../../../../components/ui/Checkbox"

import { LineDashGlyph, swatchChipClass } from "./glyphShared"
import { Input } from "../../../../../components/ui/Input"

/** The None / dash swatches / "+" (custom) button row every single-choice dash
 *  picker shares (the Pattern panel's default + per-category Line dash rows,
 *  regression line, annotation borders + lines). The states are mutually
 *  exclusive: picking a swatch clears any custom dasharray, and "+" opens
 *  the dasharray text box, which stays open while empty via the "custom
 *  open" flag — local state by default, or the caller's via `customOpen` +
 *  `onCustomOpenChange` when a reset link outside the row has to close it.
 *  `pattern: "solid"` doubles as None; a non-null `customDasharray` wins
 *  over `pattern` at render time. `onReset` puts a "reset" link at the end
 *  of the swatches — beside the setting, on its line — while it is
 *  `changed`. `showBlank` adds the range-mode "Blank"
 *  swatch (`pattern: "blank"`). `ariaContext` names the owning control in
 *  the buttons' aria-labels (e.g. "regression line" → "No dash for
 *  regression line" / "Regression line dash dotted"). */
export const DashStylePicker = ({
	pattern,
	customDasharray,
	onChange,
	ariaContext,
	customOpen: customOpenProp,
	onCustomOpenChange,
	showBlank = false,
	changed = false,
	onReset,
}: {
	pattern: LineDashPattern
	customDasharray: string | null
	onChange: (next: {
		pattern: LineDashPattern
		customDasharray: string | null
	}) => void
	ariaContext: string
	/** Controlled "Custom box open" flag (see above). Omit for local state. */
	customOpen?: boolean
	onCustomOpenChange?: (open: boolean) => void
	/** Offers "Blank" after the dash swatches. */
	showBlank?: boolean
	/** The dash differs from its default. */
	changed?: boolean
	/** Put the dash back to its default. */
	onReset?: () => void
}) => {
	const [localCustomOpen, setLocalCustomOpen] = useState(false)
	const customOpen = customOpenProp ?? localCustomOpen
	const setCustomOpen = (open: boolean) => {
		setLocalCustomOpen(open)
		onCustomOpenChange?.(open)
	}
	const customActive = customOpen || !!customDasharray
	const isNone = pattern === "solid" && !customActive
	const isBlank = pattern === "blank" && !customActive
	const activeIdx = DASH_CYCLE.indexOf(pattern)
	const capped = ariaContext.charAt(0).toUpperCase() + ariaContext.slice(1)
	const pick = (style: LineDashPattern) => {
		setCustomOpen(false)
		onChange({ pattern: style, customDasharray: null })
	}
	return (
		<div className="flex flex-col gap-1">
			<div className="flex flex-wrap items-center gap-1">
				<button
					type="button"
					onClick={() => pick("solid")}
					aria-pressed={isNone}
					aria-label={`No dash for ${ariaContext}`}
					className={swatchChipClass(isNone, "px-2 text-sm")}
				>
					None
				</button>
				{DASH_CYCLE.map((style) => {
					const idx = DASH_CYCLE.indexOf(style)
					const selected = !customActive && idx === activeIdx
					return (
						<button
							key={style}
							type="button"
							onClick={() => pick(style)}
							aria-pressed={selected}
							aria-label={`${capped} dash ${style}`}
							className={swatchChipClass(selected, "w-7")}
						>
							<LineDashGlyph idx={idx} selected={selected} />
						</button>
					)
				})}
				{showBlank && (
					<button
						type="button"
						onClick={() => pick("blank")}
						aria-pressed={isBlank}
						aria-label={`${capped} dash blank`}
						className={swatchChipClass(isBlank, "px-2 text-sm")}
					>
						Blank
					</button>
				)}
				<button
					type="button"
					onClick={() => setCustomOpen(true)}
					aria-pressed={customActive}
					aria-label={`Custom dash for ${ariaContext}`}
					title="Custom dash"
					className={swatchChipClass(customActive, "w-7")}
				>
					+
				</button>
				{changed && onReset && (
					<ResetLink
						ariaLabel={`Reset ${ariaContext} dash`}
						className="ml-1"
						onClick={() => {
							setCustomOpen(false)
							onReset()
						}}
					/>
				)}
			</div>
			{customActive && (
				<CustomDashInput
					value={customDasharray ?? ""}
					onChange={(raw) =>
						onChange({
							pattern,
							customDasharray: raw === "" ? null : raw,
						})
					}
				/>
			)}
		</div>
	)
}

/** The regression line's dash settings, what they are compared against,
 *  and how to change them. */
const useRegressionDash = (): {
	reg: RegressionConfig
	/** A dash is picked, so the range rows have something to act on. */
	dashPicked: boolean
	/** The dash or its range differs from the theme's (the section's dot). */
	changed: boolean
	/** The dash itself differs from the theme's. */
	dashChanged: boolean
	update: (next: Partial<RegressionConfig>) => void
	/** Put the dash back to the theme's. */
	resetDash: () => void
} => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	// Live theme (settings edits appear immediately) — same lookup as the
	// Color panel's regression width control.
	const storedTheme = useAtomValue(themeAtom)
	const allThemes = useAtomValue(themesAtom)
	const currentThemeId = useAtomValue(currentThemeIdAtom)
	const theme = allThemes.find((t) => t.id === currentThemeId) ?? storedTheme
	const base: RegressionConfig =
		axisConfigFromTheme(theme, "x").regression ?? DEFAULT_REGRESSION_CONFIG
	const reg: RegressionConfig = { ...base, ...configs.x?.regression }
	const update = (next: Partial<RegressionConfig>) =>
		setConfigs((prev) => ({
			...prev,
			x: {
				...axisConfigFromTheme(theme, "x"),
				...prev.x,
				regression: { ...base, ...prev.x?.regression, ...next },
			},
		}))
	// The range windows a dash: with a solid line there is nothing for it to
	// act on, so the rows show (and count as an edit) only once a dash is
	// picked — the same rule as the connecting line's (`lineDashInEffect`).
	const dashPicked = reg.lineStyle !== "solid" || !!reg.customDasharray
	const dashChanged =
		valueChanged(reg.lineStyle, base.lineStyle) ||
		valueChanged(reg.customDasharray, base.customDasharray)
	const changed =
		dashChanged ||
		(dashPicked &&
			valueChanged(
				{ ...DEFAULT_DASH_RANGE, ...reg.dashRange },
				{ ...DEFAULT_DASH_RANGE, ...base.dashRange }
			))
	const resetDash = () =>
		update({ lineStyle: base.lineStyle, customDasharray: base.customDasharray })
	return { reg, dashPicked, changed, dashChanged, update, resetDash }
}

/** Dash pattern for the scatter regression-line overlay: the same
 *  None / dash swatches / Custom row per-category lines get, but a single
 *  choice for the one overlay line (per-group fits share it). Writes
 *  `configs.x.regression.lineStyle` / `.customDasharray` — regression
 *  styling stays on the x-axis config with the rest of the regression
 *  settings, so the pattern channel's own config is untouched. Gated on
 *  scatter mode with the regression line enabled. */
export const RegressionDashSubsection = () => {
	const { reg, dashPicked, changed, dashChanged, update, resetDash } = useRegressionDash()
	return (
		<CollapsibleSubsection
			title="Regression line"
			changed={changed}
			jumpId="pattern:regression"
		>
			<div className="flex flex-col gap-1 text-sm">
				<DashStylePicker
					pattern={reg.lineStyle}
					customDasharray={reg.customDasharray ?? null}
					onChange={({ pattern, customDasharray }) =>
						update({ lineStyle: pattern, customDasharray })
					}
					ariaContext="regression line"
					changed={dashChanged}
					onReset={resetDash}
				/>
				{dashPicked && (
					<DashRangeRows
						range={{ ...DEFAULT_DASH_RANGE, ...reg.dashRange }}
						onChange={(next) =>
							update({
								dashRange: { ...DEFAULT_DASH_RANGE, ...reg.dashRange, ...next },
							})
						}
					/>
				)}
			</div>
		</CollapsibleSubsection>
	)
}

/** "Apply pattern to range" rows: gate a line's dash to a [From, To] window
 *  along the axis the line runs along — dash inside, solid outside (the
 *  known-vs-forecast look). Shared by the connection Line-dash sections
 *  (writes `connection.dashRange`), the Regression line subheader (writes
 *  `x.regression.dashRange`) and the Interval line card (writes
 *  `interval.dashRange`, a window over the marks' category positions).
 *  From/To are raw text inputs, not NumberInput: time axes take date
 *  strings, a category axis its names, and clearing must yield null (the
 *  clear-to-null convention). */
const DashRangeRows = ({
	range,
	onChange,
}: {
	range: DashRangeConfig
	onChange: (next: Partial<DashRangeConfig>) => void
}) => (
	// No divider: these rows follow the dash row, which is a single row.
	<div className={PLAIN_ROWS}>
		<Checkbox
			label="Apply pattern to range"
			checked={range.enabled}
			onChange={(enabled) => onChange({ enabled })}
		/>
		{range.enabled && (
			<>
				{(
					[
						["min", "From"],
						["max", "To"],
					] as const
				).map(([key, label]) => (
					<div key={key} className="flex items-center gap-2 text-sm">
						<span className={`shrink-0 ${LABEL_COL}`}>
							{label}
						</span>
						<Input
							type="text"
							value={String(range[key] ?? "")}
							onChange={(e) =>
								onChange({
									[key]: e.target.value === "" ? null : e.target.value,
								})
							}
							aria-label={`Pattern range ${label.toLowerCase()}`}
							className="w-24 font-mono"
						/>
					</div>
				))}
			</>
		)}
	</div>
)

/** DashRangeRows wired to `configs.connection.dashRange` — the window every
 *  connection polyline and area line-mode edge shares. Theme-seeded merge on
 *  write so untouched connection fields keep matching the changed-dot
 *  baseline (mirrors ConnectionOptionsPanel's updateCfg). */
export const ConnectionDashRangeRows = () => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const storedTheme = useAtomValue(themeAtom)
	const allThemes = useAtomValue(themesAtom)
	const currentThemeId = useAtomValue(currentThemeIdAtom)
	const theme = allThemes.find((t) => t.id === currentThemeId) ?? storedTheme
	const range: DashRangeConfig = {
		...DEFAULT_DASH_RANGE,
		...configs.connection?.dashRange,
	}
	const onChange = (next: Partial<DashRangeConfig>) =>
		setConfigs((prev) => ({
			...prev,
			connection: {
				...connectionConfigFromTheme(theme),
				...prev.connection,
				dashRange: { ...range, ...next },
				// A "Blank" dash pick only exists inside the range window (its
				// swatch hides with the rows) — turning the range off retires
				// it back to solid so no invisible pick lingers in the config.
				...(next.enabled === false &&
				prev.connection?.defaultDashPattern === "blank"
					? { defaultDashPattern: "solid" as const }
					: {}),
			},
		}))
	return <DashRangeRows range={range} onChange={onChange} />
}

/** DashRangeRows wired to the Interval line's own window
 *  (`interval.dashRange`): the interval marks whose position along the
 *  category axis falls in [From, To] take the dash, the rest draw solid
 *  (`intervalLineDashWindow`). Written sparsely, as a settings patch writes
 *  it (`withIntervalLineSettings`). */
export const IntervalDashRangeRows = () => {
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const range: DashRangeConfig = { ...DEFAULT_DASH_RANGE, ...configs.interval?.dashRange }
	const onChange = (next: Partial<DashRangeConfig>) =>
		setConfigs((prev) =>
			withIntervalLineSettings(prev, {
				dashRange: { ...DEFAULT_DASH_RANGE, ...prev.interval?.dashRange, ...next },
			})
		)
	return <DashRangeRows range={range} onChange={onChange} />
}

/** Per-category custom-dasharray text input. Empty string clears the
 *  override (caller falls back to the built-in DASH_CYCLE selection).
 *  The placeholder `"2,2"` prompts the user with the expected format;
 *  see `sanitizeCustomDasharray` in `lib/dashPatterns.ts` for parsing. */
export const CustomDashInput = ({
	value,
	onChange,
}: {
	value: string
	onChange: (raw: string) => void
}) => (
	<Input
		type="text"
		value={value}
		placeholder="2,2"
		// eslint-disable-next-line jsx-a11y/no-autofocus -- box only mounts on an explicit "+" (custom dash) click, so focusing it is the expected next action
		autoFocus
		aria-label="Custom dash pattern"
		onChange={(e) => onChange(e.target.value)}
		className="w-24 font-mono"
	/>
)

