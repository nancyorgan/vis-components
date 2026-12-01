import { useAtom, useAtomValue, useSetAtom } from "jotai"

import { LABEL_COL } from "../../../../../components/ui/LabeledField"
import { SelectInput } from "../../../../../components/ui/SelectInput"
import { SidebarJumpText, channelJump } from "../../../../../components/ui/SidebarJumpLink"
import { Slider } from "../../../../../components/ui/Slider"
import { MAX_INTERVALS } from "../../../lib/channelConfig"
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
 *  have one (`intervalHasWidth`). While the interval draws nothing
 *  (`intervalInertReason`) both are hidden and the reason is said instead.
 *  No styling lives here: each kind is styled in the menus of the mark it
 *  resembles, and the help says where. */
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
				<SelectInput<IntervalDrawAs>
					label="Draw as"
					labelClassName={LABEL_COL}
					value={plan.drawAs}
					options={plan.options.map((o) => ({ value: o, label: INTERVAL_DRAW_AS_LABELS[o] }))}
					onChange={(next) => {
						// "band" is never among several options (Connection makes it
						// the only one), so every pick here is a storable one.
						if (next !== "band") setConfigs((prev) => withIntervalDrawAs(prev, next))
					}}
					changed={intervalDrawAsEdited(plan, configs)}
					selectClassName="min-w-0 flex-1"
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
			{pairMode && (
				<IntervalPairPickers plan={plan} dividerAbove={drawAsShown || widthShown} />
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

/** Where each kind is styled: the menus of the mark it resembles. */
const StyleHelp = ({ plan }: { plan: IntervalPlan }) => {
	const color = <SidebarJumpText target={channelJump("hue")}>Color</SidebarJumpText>
	const opacity = <SidebarJumpText target={channelJump("opacity")}>Opacity</SidebarJumpText>
	const pattern = <SidebarJumpText target={channelJump("pattern")}>Pattern</SidebarJumpText>
	const segment = (
		<SidebarJumpText target={channelJump("area", sizeJumpId("segment"))}>Size → Segment</SidebarJumpText>
	)
	switch (plan.drawAs) {
		case "band":
			return (
				<p className="vc-help">
					A band takes its points&apos; color under {color} (the theme&apos;s paler
					fill-palette twin, where it has one) at a fraction of their opacity
					under {opacity}, and a pattern under {pattern}.
				</p>
			)
		case "errorBars":
		case "ticks":
			return (
				<p className="vc-help">
					{plan.drawAs === "ticks" ? "Ticks" : "Error bars"} take the points&apos;
					color under {color} and {opacity}, and their thickness under {segment}.
				</p>
			)
		case "segment":
			return (
				<p className="vc-help">
					The segment takes the points&apos; color under {color} and {opacity} and
					its thickness under {segment}. Its ends are points, styled under{" "}
					<SidebarJumpText target={channelJump("shape")}>Shape</SidebarJumpText> and{" "}
					<SidebarJumpText target={channelJump("area")}>Size</SidebarJumpText>: hollow
					at From, filled at To.
				</p>
			)
		case "bars":
			return (
				<p className="vc-help">
					Bars take the points&apos; fill and outline under {color}, {opacity} and{" "}
					{pattern}, and the outline&apos;s thickness under{" "}
					<SidebarJumpText target={channelJump("area", sizeJumpId("outline"))}>
						Size → Point outline
					</SidebarJumpText>
					.
				</p>
			)
		case "box":
			return (
				<p className="vc-help">
					Set box colors under{" "}
					<SidebarJumpText target={channelJump("hue", "color:violinFill")}>
						Color → Violin / box fill
					</SidebarJumpText>{" "}
					and{" "}
					<SidebarJumpText target={channelJump("hue", "color:violinStroke")}>
						Violin / box outline
					</SidebarJumpText>
					, the outline thickness under{" "}
					<SidebarJumpText target={channelJump("area", sizeJumpId("violinOutline"))}>
						Size → Violin / box outline
					</SidebarJumpText>
					, and a fill pattern under {pattern}.
					{plan.measureField !== null &&
						` ${plan.measureField} draws as each box's median line.`}
				</p>
			)
	}
}
