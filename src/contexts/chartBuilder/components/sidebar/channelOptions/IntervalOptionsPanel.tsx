import { useAtom, useAtomValue, useSetAtom } from "jotai"

import { combine as c } from "../../../../../lib/cls"
import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { Segmented } from "../../../../../components/ui/Segmented"
import { SidebarJumpText, channelJump } from "../../../../../components/ui/SidebarJumpLink"
import { Slider } from "../../../../../components/ui/Slider"
import { MAX_INTERVALS } from "../../../lib/channelConfig"
import { intervalLineCapShown, withIntervalLineSettings } from "../../../lib/intervalLineStyle"
import {
	intervalPairsMapped,
	withIntervalDrawAs,
	withIntervalPairAdded,
	withIntervalWidth,
} from "../../../lib/intervalEncoding"
import {
	INTERVAL_DRAW_AS_LABELS,
	INTERVAL_INERT_HELP,
	intervalDrawAsEdited,
	intervalDrawsFill,
	intervalDrawsLine,
	intervalHasWidth,
	type IntervalDrawAs,
	type IntervalPlan,
} from "../../../lib/intervals"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	quickStartStateAtom,
} from "../../../store/atoms"
import { useCurrentTheme } from "../../../store/useCurrentTheme"
import { useIntervalPlan } from "../../../store/useIntervalPlan"
import { LINE_CAP_SEGMENTS } from "./AngleLengthPanel"
import { IntervalPairPickers } from "./IntervalPairPickers"
import { sizeJumpId } from "./SizeThicknessSections"

/** The Interval row's options panel. What it shows follows the row's two
 *  stored shapes (`lib/intervalEncoding`):
 *   - nothing mapped: a line on what the row does;
 *   - a single ± variable: Draw as and Width, and what the interval spans;
 *   - "Two variables…": Draw as and Width, then one group per From / To
 *     pair and "+ Add interval" (up to `MAX_INTERVALS`).
 *  Draw as shows only when more than one choice fits (`plan.options`; a
 *  Connection makes every interval a band), Width only for the kinds that
 *  have one (`intervalHasWidth`), and Line cap — the Interval line's ends,
 *  its own, as Length's and Connection's caps sit in their panels — only
 *  for the kinds whose ends are free (`intervalLineCapShown`: error bars,
 *  ticks). While the interval draws nothing (`intervalInertReason`) all
 *  are hidden and the reason is said instead. The rest of the styling is
 *  not here: the intervals' two parts, Interval fill and Interval line,
 *  are items of the Color, Opacity, Saturation, Brightness, Pattern and
 *  Size menus, and the help links to them. */
export const IntervalOptionsPanel = () => {
	const encodings = useAtomValue(currentEncodingsAtom)
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	const setQuickStartState = useSetAtom(quickStartStateAtom)
	const theme = useCurrentTheme()
	const { plan, inert } = useIntervalPlan()

	const pairMode = intervalPairsMapped(configs)
	const single = pairMode ? null : (encodings.interval?.field ?? null)
	if (!pairMode && !single)
		return (
			<div className="vc-option-panel vc-help">
				Pick a variable to draw the measure position plus and minus its value
				at each mark (listed once X or Y position maps a quantitative
				variable), or Two variables… to draw each interval from one
				variable&apos;s value to another&apos;s.
			</div>
		)

	const pairCount = configs.interval?.pairs?.length ?? 0
	const drawAsShown = plan !== null && plan.options.length > 1
	const widthShown = plan !== null && intervalHasWidth(plan.drawAs)
	// The Interval line's ends: only where they are free (error bars, ticks).
	const capShown = plan !== null && intervalLineCapShown(plan.drawAs)
	const lineCap = configs.interval?.lineCap ?? "round"
	const widthScale =
		plan !== null ? (configs[plan.axis]?.distributionOverlay?.boxWidthScale ?? 1) : 1
	// The fat side of a box is across the measure axis: wider on a vertical
	// one, taller on a horizontal one (as the axis panel's Box width says).
	const widthLabel = plan?.axis === "x" ? "Height" : "Width"
	const setWidth = (scale: number) => {
		if (plan) setConfigs((prev) => withIntervalWidth(prev, plan.axis, scale, theme))
	}
	const addPair = () => {
		setConfigs((prev) => withIntervalPairAdded(prev))
		setQuickStartState((prev) =>
			prev.lastSetByScaffold ? { ...prev, lastSetByScaffold: false } : prev
		)
	}

	return (
		<div className="vc-option-panel">
			{plan !== null && drawAsShown && (
				<DrawAsToggle
					plan={plan}
					changed={intervalDrawAsEdited(plan, configs)}
					onChange={(next) => {
						// "band" is never among several options (Connection makes it
						// the only one), so every pick here is a storable one.
						if (next !== "band") setConfigs((prev) => withIntervalDrawAs(prev, next))
					}}
				/>
			)}
			{widthShown && (
				<Slider
					label={widthLabel}
					value={widthScale}
					min={0.25}
					max={3}
					step={0.25}
					suffix="×"
					changed={widthScale !== 1}
					onChange={setWidth}
					onReset={() => setWidth(1)}
					resetLabel={`Reset ${widthLabel.toLowerCase()}`}
				/>
			)}
			{capShown && (
				<div className="flex items-center gap-2 text-sm">
					<span
						className={c(
							"shrink-0",
							LABEL_COL,
							lineCap !== "round" && "font-semibold !text-vc-section-header"
						)}
					>
						Line cap
					</span>
					<Segmented
						ariaLabel="Line cap"
						value={lineCap}
						segments={LINE_CAP_SEGMENTS}
						onChange={(next) => setConfigs((prev) => withIntervalLineSettings(prev, { lineCap: next }))}
					/>
				</div>
			)}
			{pairMode && (
				<IntervalPairPickers plan={plan} dividerAbove={drawAsShown || widthShown || capShown} />
			)}
			{pairMode && pairCount < MAX_INTERVALS && (
				<button
					type="button"
					onClick={addPair}
					className="self-end text-xs text-blue-600 hover:underline dark:text-blue-400"
				>
					+ Add interval
				</button>
			)}
			{inert !== null ? (
				<p className="vc-help">{INTERVAL_INERT_HELP[inert]}</p>
			) : (
				plan !== null && (
					<>
						<p className="vc-help">{spanHelp(plan)}</p>
						<StyleHelp plan={plan} />
					</>
				)
			)}
		</div>
	)
}

/** What the intervals span: the ± variable around the measure, or each
 *  pair along the measure axis. */
const spanHelp = (plan: IntervalPlan): string => {
	const spec = plan.specs[0]
	if (spec?.kind === "plusMinus")
		return `Runs from ${spec.around} minus ${spec.amount} to ${spec.around} plus ${spec.amount}.`
	return `Each interval runs from its From variable to its To variable along the ${plan.axis.toUpperCase()} axis.`
}

/** Draw as: the segmented toggle over the kinds that fit (`plan.options`).
 *  Up to five don't fit beside a label, so the label sits on its own line
 *  in the row-label style and the toggle spans the panel under it, one line
 *  of buttons sharing the width. */
const DrawAsToggle = ({
	plan,
	changed,
	onChange,
}: {
	plan: IntervalPlan
	changed: boolean
	onChange: (next: IntervalDrawAs) => void
}) => (
	<div className="flex flex-col gap-1 text-sm">
		<span className={c("vc-text", changed && "font-semibold !text-vc-section-header")}>
			Draw as
		</span>
		<Segmented<IntervalDrawAs>
			ariaLabel="Draw as"
			value={plan.drawAs}
			segments={plan.options.map((o) => ({ key: o, label: INTERVAL_DRAW_AS_LABELS[o] }))}
			onChange={onChange}
			fullWidth
		/>
	</div>
)

/** Where the intervals are styled: their two parts, Interval fill (the
 *  bodies) and Interval line (the strokes), are items of the menus that
 *  style parts — linked here for the ones this Draw as draws. */
const StyleHelp = ({ plan }: { plan: IntervalPlan }) => {
	const fill = intervalDrawsFill(plan.drawAs)
	const line = intervalDrawsLine(plan.drawAs)
	const item = (
		channel: "hue" | "opacity" | "pattern" | "area",
		menu: string,
		part: "intervalFill" | "intervalLine"
	) => (
		<SidebarJumpText
			target={channelJump(
				channel,
				channel === "hue"
					? `color:${part}`
					: channel === "opacity"
						? `opacity:${part}`
						: channel === "pattern"
							? `pattern:${part}`
							: sizeJumpId("intervalLine")
			)}
		>
			{menu} → {part === "intervalFill" ? "Interval fill" : "Interval line"}
		</SidebarJumpText>
	)
	const fillItems = (
		<>
			{item("hue", "Color", "intervalFill")}, {item("opacity", "Opacity", "intervalFill")} and{" "}
			{item("pattern", "Pattern", "intervalFill")}
		</>
	)
	const lineItems = (
		<>
			{item("hue", "Color", "intervalLine")}, {item("opacity", "Opacity", "intervalLine")},{" "}
			{item("pattern", "Pattern", "intervalLine")} and {item("area", "Size", "intervalLine")}
		</>
	)
	const bodies =
		plan.drawAs === "band" ? "bands" : plan.drawAs === "box" ? "boxes" : "bars"
	const strokes =
		plan.drawAs === "box"
			? "their outlines, whiskers and median lines"
			: plan.drawAs === "bars"
				? "their outlines"
				: plan.drawAs === "ticks"
					? "the ticks"
					: plan.drawAs === "segment"
						? "the segment's line"
						: "the error bars"
	return (
		<p className="vc-help">
			{fill && (
				<>
					Style the {bodies} under {fillItems}
				</>
			)}
			{fill && line && <>, and {strokes} under {lineItems}.</>}
			{fill && !line && "."}
			{!fill && line && (
				<>
					Style {strokes} under {lineItems}.
				</>
			)}{" "}
			Saturation and Brightness list the same {fill && line ? "items" : "item"}.
			{plan.drawAs === "segment" && (
				<>
					{" "}
					The segment&apos;s ends are points, styled under{" "}
					<SidebarJumpText target={channelJump("hue")}>Color</SidebarJumpText>,{" "}
					<SidebarJumpText target={channelJump("shape")}>Shape</SidebarJumpText>,{" "}
					<SidebarJumpText target={channelJump("area")}>Size</SidebarJumpText> and the
					other point menus, their outline included; vary them by Interval ends there to
					give each end the look of its variable.
				</>
			)}
			{plan.drawAs === "box" &&
				plan.measureField !== null &&
				` ${plan.measureField} draws as each box's median line.`}
		</p>
	)
}
