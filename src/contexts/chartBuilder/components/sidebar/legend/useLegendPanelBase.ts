import { useEffect, useMemo } from "react"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { withIntervalEndsFields } from "../../../lib/intervalEnds"
import { useIntervalPlan } from "../../../store/useIntervalPlan"
import { densityCurveGroupField, densityCurveOn } from "../../../lib/colorSlots"
import { effectiveType } from "../../../lib/fieldType"
import { HEXBIN_COUNT_LABEL, hexbinEligible, hexbinSourceOf } from "../../../lib/hexbinMeasure"
import { resolveHistogramMeasure } from "../../../lib/histogramMeasure"
import { histogramMeasureColorDomain } from "../../../lib/histogramMeasureColor"
import {
	DEFAULT_LEGEND_CONFIG,
	LEGEND_CHANNELS,
	LEGEND_FRIENDLY_NAME,
	legendOwnConfig,
	orderLegends,
	QUANTITATIVE_LEGEND_CHANNELS,
	resolveLegendHidden,
	resolveGradientBarStyle,
	type LegendChannel,
	type LegendChannelConfig,
	type LegendConfig,
	type QuantitativeLegendChannel,
} from "../../../lib/labelsConfig"
import { legendHiddenPatch, legendOrderPatch, legendOwnPatch } from "../../../lib/legendEdits"
import { colorLegendDrawn, sectionLeadKey, sectionLegendKeys } from "../../../lib/legendSections"
import { isHierarchyModeId, packedSourceOf } from "../../../lib/packedMeasure"
import { drawnParts, drawsLayers, isLayered } from "../../../lib/markParts"
import { outlineRingsPoints } from "../../../lib/partLegend"
import { explainLegendCustomization, legendConfigFromTheme, type LegendDotGroup } from "../../../lib/themeConfig"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	currentLabelsAtom,
	currentLegendConfigAtom,
	legendSizeProbeWantedAtom,
} from "../../../store/atoms"
import { renderChannelConfigsAtom } from "../../../store/renderConfigs"
import { useChartModeDef } from "../../../store/useChartModeDef"
import { useCurrentDatasetView } from "../../../store/useCurrentDatasetView"
import { useCurrentTheme } from "../../../store/useCurrentTheme"
import { useIntervalLegend } from "../../../store/useIntervalLegend"
import { useLegendAutomaticGroups, useLegendPlan } from "../../../store/useLegendPlan"
import { usePartLegend } from "../../../store/usePartLegend"
import { usePartsContext } from "../../../store/usePartsContext"
import { useThicknessLegend } from "../../../store/useThicknessLegend"

/** One "Legends shown" row: a legend as the chart draws it with nothing
 *  hidden, and the legend keys it shows. */
export type ShownRow = {
	/** The row's lead key: its first part. */
	key: LegendChannel
	/** The parts' names, "·"-joined ("Color · Shape"). */
	label: string
	/** A combined legend's several parts, else one. */
	parts: { key: LegendChannel; label: string }[]
}

/** What every Legend subsection reads: the legend config merged over its
 *  defaults, the theme baselines the reset links return to, and which legend
 *  channels are mapped, visible and quantitative in the current chart. */
export const useLegendPanelBase = () => {
	const [cfg, setCfg] = useAtom(currentLegendConfigAtom)
	const storedEncodings = useAtomValue(currentEncodingsAtom)
	// "Interval ends" reads as one more variable wherever it varies a
	// Segment's ends — its in-memory key as the field — so the panel lists,
	// groups and titles its legend as the Legend draws it (legendSections).
	const { plan: intervalPlan } = useIntervalPlan()
	const encodings = useMemo(
		() => withIntervalEndsFields(storedEncodings, intervalPlan),
		[storedEncodings, intervalPlan]
	)
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const levelOrders = useAtomValue(currentFieldLevelOrdersAtom)
	const dataset = useCurrentDatasetView()
	const theme = useCurrentTheme()
	const configs = useAtomValue(currentChannelConfigsAtom)
	// What the Legend actually plans from: an untouched density-curve fill
	// varies by the Color variable there (`withColorSlotDefaults`), so the
	// curve's legend section exists without a stored slot.
	const renderConfigs = useAtomValue(renderChannelConfigsAtom)
	const labels = useAtomValue(currentLabelsAtom)
	const merged: LegendConfig = { ...DEFAULT_LEGEND_CONFIG, ...cfg }
	// The config a fresh chart on this theme is seeded with — the baseline
	// the reset links below return to (same baseline as the dots).
	const themeLegend = legendConfigFromTheme(theme)
	// Gradient bar: the visual's entries are null until edited and follow
	// the theme live, so `themeBar` (theme → built-in) is what an unset
	// field shows and `bar` is what renders.
	const themeBar = resolveGradientBarStyle(DEFAULT_LEGEND_CONFIG, theme)
	const bar = resolveGradientBarStyle(merged, theme)
	// Sparse against the theme: picking the theme's own value drops the
	// entry, so the dot clears and a later theme edit flows through.
	const barValue = <T>(next: T, themeValue: T): T | null =>
		next === themeValue ? null : next
	// Per-subsection "changed" dots: a group lights when a setting it owns
	// differs from the theme baseline. Compared against the raw `cfg` (not
	// `merged`) so an absent field falls back to the default without dotting.
	const changedGroups = explainLegendCustomization(cfg, theme)
	const groupChanged = (g: LegendDotGroup): boolean => changedGroups.has(g)

	// Histogram Fill color / opacity can vary by the bins' DERIVED measure
	// (Count / Density) with no backing field. The legend renders a synthetic
	// quantitative section for it (see Legend.tsx), so this panel must treat
	// such a channel like a mapped quantitative one — otherwise the gradient
	// style toggle / break-format editor never surface. Gated on the histogram
	// actually being active so we don't offer controls for a section that
	// wouldn't render.
	const histMeasure = dataset
		? resolveHistogramMeasure(
				encodings,
				(n) => effectiveType(dataset, n, overrides),
				configs
			)
		: null
	const binMeasure = (source: string | undefined) => source === "count" || source === "density"
	const hueBinMeasureActive = !!histMeasure && binMeasure(encodings.hue?.measureSource)
	// A hexbin's Fill color varies by "Point count" — a measure with no
	// backing field, like the bins' Count: the same synthetic gradient
	// section (legendSections), so the same controls. Gated as the section
	// is, on x and y both quantitative.
	const hueHexMeasureActive =
		!!dataset &&
		hexbinSourceOf(encodings.hue) !== null &&
		hexbinEligible(encodings, (n) => effectiveType(dataset, n, overrides))
	const hueMeasureActive = hueBinMeasureActive || hueHexMeasureActive
	const opacityMeasureActive = !!histMeasure && binMeasure(encodings.opacity?.measureSource)
	// [0, max] domain for the measure legend, matching the bars + Legend.tsx
	// (shared seam — faceted charts top out at the largest per-panel bin).
	const measureDomain =
		histMeasure && dataset
			? histogramMeasureColorDomain(
					dataset,
					encodings,
					configs,
					overrides,
					levelOrders
				)
			: null
	const measureLabel = histMeasure?.mode === "density" ? "Density" : "Count"

	// Hue field type drives whether the gradient-style toggle is shown at
	// all (only meaningful for a quantitative/temporal hue legend). A hue
	// measure source is always quantitative (count / density numbers).
	const hueField = encodings.hue?.field ?? null
	const hueType = hueMeasureActive
		? "quantitative"
		: hueField && dataset
			? effectiveType(dataset, hueField, overrides)
			: undefined

	const update = (next: Partial<LegendConfig>) => setCfg({ ...merged, ...next })
	const setProbeWanted = useSetAtom(legendSizeProbeWantedAtom)
	useEffect(() => {
		setProbeWanted(true)
		return () => setProbeWanted(false)
	}, [setProbeWanted])
	const modeDef = useChartModeDef()
	// EFFECTIVE per-channel visibility for every read below: the raw sparse
	// map plus the mode's default-hidden channels (e.g. Size starts off in
	// flow / hierarchy modes). Reads use `effHidden`; writes keep spreading
	// `merged.hidden` so mode defaults never get baked into the saved visual
	// (which would light the "changed" dot on a fresh chart).
	const effHidden = resolveLegendHidden(merged.hidden, modeDef.legend)
	// Tree modes (packed circles / treemap / sunburst): Fill color varied by
	// a DERIVED source (Top-level group / Nesting depth) has no field but
	// renders a discrete Color legend (legendSections' derived-hue section),
	// so its "Legends shown" toggle must surface too. Gated like the section:
	// a mapped connection, or there is no tree to derive from.
	const hueDerivedActive =
		isHierarchyModeId(modeDef.id) &&
		packedSourceOf(encodings.hue) !== null &&
		!!encodings.connection?.field

	const setHidden = (channel: LegendChannel, hidden: boolean) =>
		update(legendHiddenPatch(merged, channel, hidden, modeDef.legend))
	// A combined legend's own box: every part it shows, in one write.
	const setPartsHidden = (channels: readonly LegendChannel[], hidden: boolean) => {
		let next: Pick<LegendConfig, "hidden"> = merged
		for (const ch of channels) next = legendHiddenPatch(next, ch, hidden, modeDef.legend)
		update(next)
	}

	// The legend's sections as the Legend draws them (`useLegendPlan`): the
	// slot legends folded into another legend on their field (a rug / density
	// curve colored exactly like the Color legend — mirrored so the panel
	// doesn't offer swatch controls for a section that isn't drawn), and the
	// mark legends (interval, thickness, part) — each section of its own gets
	// a swatch subsection, and one folded into or drawn through another is
	// named in that one's.
	const legendPlan = useLegendPlan()
	const automaticGroups = useLegendAutomaticGroups()
	const legendSections = legendPlan?.sections ?? []
	const coalescedSlots: readonly LegendChannel[] = legendPlan?.coalescedSlots ?? []

	// Color's legend draws only while something draws in Color's colors
	// (`colorLegendDrawn` — the marks, or a part left following Color) or a
	// part's own color folds into it (the plan then carries its section):
	// with none, its toggle would switch a legend that doesn't exist. One the
	// user switched off keeps its toggle, so it can be switched back on.
	const partsCtx = usePartsContext()
	// An area chart, a filled radar: its points are styled by Shape and Size
	// (and a radar's by Outline color) alone.
	const layered = drawsLayers(modeDef, encodings, renderConfigs)
	const drawn = useMemo(() => drawnParts({ ...partsCtx, configs: renderConfigs }), [partsCtx, renderConfigs])
	const pointsDrawn = drawn.points
	const colorDrawn = useMemo(
		() =>
			colorLegendDrawn({ ...partsCtx, configs: renderConfigs }, configs) ||
			(legendPlan?.sections ?? []).some(
				(s) =>
					(s.kind === "single" && s.channel === "hue") ||
					(s.kind === "combined" && s.channels.includes("hue"))
			),
		[partsCtx, renderConfigs, configs, legendPlan]
	)

	// Only surface toggles for channels that are actually mapped AND
	// meaningful in the current chart mode (e.g. length is hidden in bar
	// charts because it's the measure axis — surfacing the toggle would
	// imply the user could turn on a section that doesn't exist).
	const mappedLegendChannels = LEGEND_CHANNELS.filter((ch) => {
		// A measure source (Count/Density) counts as "mapped" for hue / opacity
		// even though it has no field — as does a hierarchy-derived hue.
		// So does any channel the tree modes vary by Top-level group /
		// Nesting depth (legendSections' derived sections).
		const derivedMapped =
			(ch === "saturation" || ch === "brightness" || ch === "opacity" || ch === "pattern") &&
			isHierarchyModeId(modeDef.id) &&
			!!encodings.connection?.field &&
			packedSourceOf(encodings[ch]) !== null
		const measureMapped =
			(ch === "hue" && (hueMeasureActive || hueDerivedActive)) ||
			(ch === "opacity" && opacityMeasureActive) ||
			derivedMapped
		if (!encodings[ch]?.field && !measureMapped) return false
		if (ch === "hue" && !colorDrawn && !effHidden.hue) return false
		if (ch === "length" && modeDef.legend.hideLengthInThisMode) return false
		if (ch === "angle" && modeDef.legend.hideAngleInThisMode) return false
		// An area chart's Outline color rings its points: its legend is the
		// Point outline's (a part legend), so its own toggle would do nothing.
		if (ch === "outlineHue" && outlineRingsPoints(modeDef.canvas)) return false
		// Its Shape and Size style only the points: with none drawn they draw
		// nothing, and have no legend (legendSections' layer pass).
		if ((ch === "shape" || ch === "area") && layered && !pointsDrawn) return false
		if (ch === "outlineHue" && layered && !isLayered(modeDef) && !pointsDrawn) return false
		return true
	})

	// The rug color slot is a legend channel too (its own "Legends shown"
	// toggle), but it's slot-mapped rather than encoding-mapped — surfaced only
	// when a rug is actually drawn and colored by a field.
	const rugVisible = (c: (typeof configs)["x"]): boolean =>
		c?.histogram?.showRug === true &&
		(c?.histogram?.enabled === true ||
			c?.distributionOverlay?.showDensityCurve === true)
	const rugLegendMapped =
		!!configs.colorSlots?.rug?.field &&
		(rugVisible(configs.x) || rugVisible(configs.y))

	// A density curve grouped by a field gets its own "Density Curve" legend
	// (its categories), with a hide toggle — same pattern as the rug.
	const densityCurveLegendMapped =
		!!densityCurveGroupField(renderConfigs) && densityCurveOn(configs)

	// The intervals' parts draw a legend while one varies by a variable
	// (lib/intervalLegend): one "Legends shown" toggle per part, as the rug's.
	const intervalLegend = useIntervalLegend()
	const intervalLegendMapped = intervalLegend.mapped
	// A stroke's thickness varying by a variable draws a legend too
	// (lib/thicknessLegend): one "Legends shown" toggle per stroke.
	const thicknessLegend = useThicknessLegend()
	// A part's color / opacity / saturation / brightness varying by a
	// variable draws a legend too (lib/partLegend): one toggle per part.
	const partLegend = usePartLegend()

	// When every mapped legend channel is hidden via the "Legends shown"
	// toggles, the legend won't render at all — so the position / border /
	// background controls below have nothing to act on. Collapse the
	// "Position and arrangement" section in that case to avoid implying the user
	// is configuring something visible.
	const anyLegendVisible =
		mappedLegendChannels.some((ch) => !effHidden[ch]) ||
		(rugLegendMapped && !effHidden.rug) ||
		(densityCurveLegendMapped && !effHidden.densityCurve) ||
		intervalLegend.sections.length > 0 ||
		thicknessLegend.sections.length > 0 ||
		partLegend.mapped.some(({ key }) => !effHidden[key])

	// The "Legends shown" rows — one per legend the chart draws, holding the
	// legend keys it shows (`parts`: a combined legend's several, else one)
	// — in the order the legends draw: the automatic one
	// (`automaticGroups`, planned with nothing hidden, so a switched-off
	// legend or part keeps its row and place), or the arrows' (`order`). A
	// listed key no legend groups follows as a row of its own.
	const listedRows: { key: LegendChannel; label: string }[] = [
		...mappedLegendChannels.map((key) => ({ key, label: LEGEND_FRIENDLY_NAME[key] })),
		...(rugLegendMapped ? [{ key: "rug" as const, label: LEGEND_FRIENDLY_NAME.rug }] : []),
		...(densityCurveLegendMapped
			? [{ key: "densityCurve" as const, label: LEGEND_FRIENDLY_NAME.densityCurve }]
			: []),
		...intervalLegendMapped.map((key) => ({ key, label: LEGEND_FRIENDLY_NAME[key] })),
		...thicknessLegend.mapped,
		...partLegend.mapped,
	]
	const rowLabels = new Map(listedRows.map((r) => [r.key, r.label]))
	const naturalShownRows: ShownRow[] = []
	{
		const claimed = new Set<LegendChannel>()
		const addRow = (keys: readonly LegendChannel[]) => {
			const parts = keys.flatMap((key) => {
				const label = rowLabels.get(key)
				if (label === undefined || claimed.has(key)) return []
				claimed.add(key)
				return [{ key, label }]
			})
			const lead = parts[0]
			if (!lead) return
			naturalShownRows.push({
				key: lead.key,
				label: parts.map((p) => p.label).join(" · "),
				parts,
			})
		}
		for (const keys of automaticGroups) addRow(keys)
		for (const r of listedRows) addRow([r.key])
	}
	const rowKeys = (r: ShownRow) => r.parts.map((p) => p.key)
	const shownRows = orderLegends(naturalShownRows, merged.order, rowKeys)
	const moveShownRow = (index: number, dir: -1 | 1) =>
		update(
			legendOrderPatch(
				shownRows.map(rowKeys),
				naturalShownRows.flatMap(rowKeys),
				index,
				dir
			)
		)

	// "Format legends separately": each drawn legend is a box of its own,
	// with its own "Position and arrangement" and "Box" settings — the
	// shared ones laid under its entry (`legendOwnConfig`). Named as its
	// "Legends shown" rows are.
	const separate = merged.separate === true
	const legendBoxes = legendSections.map((s) => {
		const key = sectionLeadKey(s)
		const names = sectionLegendKeys(s)
			.map((k) => rowLabels.get(k))
			.filter((n): n is string => n !== undefined)
		return {
			key,
			title: names.length > 0 ? names.join(" · ") : LEGEND_FRIENDLY_NAME[key],
			own: merged.perLegend?.[key] ?? {},
			merged: legendOwnConfig(merged, key),
			update: (next: Partial<LegendConfig>) => update(legendOwnPatch(merged, key, next)),
		}
	})

	// Quantitative-legend channels that are mapped to a quant/temporal/
	// ordinal-numeric field AND not user-hidden via the "Legends shown"
	// toggles. Hidden channels drop their break/format editor so the
	// sidebar isn't crowded with controls for things that don't render.
	const quantLegendChannels = QUANTITATIVE_LEGEND_CHANNELS.filter((ch) => {
		if (!mappedLegendChannels.includes(ch)) return false
		if (effHidden[ch as LegendChannel]) return false
		const field = encodings[ch]?.field
		if (!field || !dataset) return false
		const t = effectiveType(dataset, field, overrides)
		return t === "quantitative" || t === "temporal" || t === "ordinal"
	})

	// Group the quant channels by the field they encode. Channels that
	// share a field get ONE editor whose edits fan out to every channel in
	// the group — so a user typing breakpoints for the Color legend on
	// `silliness_score` doesn't have to retype them on the Length and
	// Angle legends.
	const quantChannelGroups: { field: string; channels: QuantitativeLegendChannel[] }[] = []
	{
		const seenFields = new Map<string, number>()
		for (const ch of quantLegendChannels) {
			const f = encodings[ch]?.field
			if (!f) continue
			const existingIdx = seenFields.get(f)
			if (existingIdx !== undefined) {
				quantChannelGroups[existingIdx].channels.push(ch)
			} else {
				seenFields.set(f, quantChannelGroups.length)
				quantChannelGroups.push({ field: f, channels: [ch] })
			}
		}
	}

	const updateChannelGroup = (
		channels: QuantitativeLegendChannel[],
		next: LegendChannelConfig,
	) => {
		const nextChannels = { ...(merged.channels ?? {}) }
		for (const ch of channels) nextChannels[ch] = next
		update({ channels: nextChannels })
	}

	// Break / format editors for the measure legend(s). These have no field, so
	// they're built from the [0, max] measure domain rather than `quantChannelGroups`.
	// Editing writes `channels.hue` / `channels.opacity`, which the synthetic
	// measure section in Legend.tsx reads — so breaks / number format apply.
	const measureFormatGroups: {
		channel: "hue" | "opacity"
		label: string
		values: unknown[]
	}[] = []
	if (measureDomain && measureDomain.max > 0) {
		if (hueBinMeasureActive && !effHidden.hue)
			measureFormatGroups.push({
				channel: "hue",
				label: measureLabel,
				values: [measureDomain.min, measureDomain.max],
			})
		if (opacityMeasureActive && !effHidden.opacity)
			measureFormatGroups.push({
				channel: "opacity",
				label: measureLabel,
				values: [measureDomain.min, measureDomain.max],
			})
	}
	// The hexbin's Point count: its [0, max] is the drawn section's own (the
	// plan bins the points exactly as the renderer does).
	if (hueHexMeasureActive) {
		const hexSection = legendSections.find(
			(s) => s.kind === "single" && s.channel === "hue" && s.field === HEXBIN_COUNT_LABEL
		)
		if (hexSection?.kind === "single")
			measureFormatGroups.push({
				channel: "hue",
				label: HEXBIN_COUNT_LABEL,
				values: hexSection.values,
			})
	}

	return {
		merged,
		update,
		theme,
		themeLegend,
		themeBar,
		bar,
		barValue,
		groupChanged,
		encodings,
		overrides,
		levelOrders,
		dataset,
		configs,
		renderConfigs,
		labels,
		modeDef,
		effHidden,
		setHidden,
		setPartsHidden,
		shownRows,
		moveShownRow,
		separate,
		legendBoxes,
		mappedLegendChannels,
		rugLegendMapped,
		densityCurveLegendMapped,
		intervalLegendMapped,
		intervalLegendSections: intervalLegend.sections,
		intervalLegendFields: intervalLegend.fields,
		thicknessLegendMapped: thicknessLegend.mapped,
		thicknessLegendFields: thicknessLegend.fields,
		partLegendMapped: partLegend.mapped,
		partLegendFields: partLegend.fields,
		coalescedSlots,
		legendSections,
		anyLegendVisible,
		quantChannelGroups,
		updateChannelGroup,
		measureFormatGroups,
		hueMeasureActive,
		opacityMeasureActive,
		hueDerivedActive,
		drawn,
		hueField,
		hueType,
	}
}

export type LegendPanelBase = ReturnType<typeof useLegendPanelBase>
