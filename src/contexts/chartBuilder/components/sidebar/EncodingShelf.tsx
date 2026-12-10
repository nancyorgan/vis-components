import { useEffect, useMemo, useRef, useState } from "react"
import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { channelAccepts, channelsConflictIn, conflictsFor } from "../../lib/channels"
import { effectiveType } from "../../lib/fieldType"
import { buildQuantHueConfigFromTheme } from "../../lib/hueDefaults"
import { withAreaFillFollowingColor } from "../../lib/connectionEdits"
import { withLineFollowingColor } from "../../lib/lineFollowsColor"
import { seedHueChannel } from "../../lib/seedColorSlot"
import {
	HEXBIN_COUNT_LABEL,
	HEXBIN_MEASURE_OPTION_VALUE,
	hexbinDerivedOptions,
	hexbinSourceForOptionValue,
	hexbinSourceOf,
} from "../../lib/hexbinMeasure"
import {
	PACKED_DERIVED_LABELS,
	PACKED_MEASURE_OPTION_VALUE,
	packedDerivedOptions,
	packedSourceForOptionValue,
	packedSourceOf,
} from "../../lib/packedMeasure"
import { isHierarchyModeId } from "../../lib/chartModes/families"
import {
	FACET_PAIR_OPTION_VALUE,
	facetPairMapped,
	withFacetPairEntered,
	withSingleFacet,
} from "../../lib/facetEncoding"
import {
	INTERVAL_PAIR_OPTION_VALUE,
	intervalPairsMapped,
	withIntervalPairsEntered,
	withSingleInterval,
} from "../../lib/intervalEncoding"
import {
	INTERVAL_ENDS_LABEL,
	INTERVAL_ENDS_OPTION_VALUE,
	intervalEndsOptions,
	intervalEndsSourceForOptionValue,
	intervalEndsSourceOf,
	isIntervalEndsChannel,
	withIntervalEndsPicked,
} from "../../lib/intervalEnds"
import { intervalSingleOptions } from "../../lib/intervals"
import { offeredTargets } from "../../lib/markParts"
import { useChartModeDef } from "../../store/useChartModeDef"
import { useIntervalPlan } from "../../store/useIntervalPlan"
import { useComputedOverlay, useComputedOverlayHost } from "../../store/usePartsContext"
import { usePureDensityCurve } from "../../store/usePureDensityCurve"
import {
	channelHasCustomization,
	explainChannelCustomization,
} from "../../lib/themeConfig"
import type { EncodingChannel } from "../../lib/types"
import { ENCODING_CHANNEL_LABELS } from "../../lib/types"
import {
	currentChannelConfigsAtom,
	currentEncodingsAtom,
	currentFieldOverridesAtom,
	facetPairOpenAtom,
	quickStartStateAtom,
	sidebarJumpTargetAtom,
} from "../../store/atoms"
import { useCurrentDatasetView } from "../../store/useCurrentDatasetView"
import { useCurrentTheme } from "../../store/useCurrentTheme"
import { Disclosure } from "@headlessui/react"

import { RowChevron } from "../../../../components/ui/Chevron"
import { LABEL_COL, LabelSpacer } from "../../../../components/ui/LabeledField"
import { notInEffectText } from "../../lib/legend/canShow"
import { notInEffectAtom, shelfOfferedAtom } from "../../store/notInEffect"
import { SelectInput } from "../../../../components/ui/SelectInput"
import { encodingRowId } from "../../../../components/ui/SidebarJumpLink"
import { ChannelOptionsPanel } from "./channelOptions/ChannelOptionsPanel"
import { Button } from "../../../../components/ui/Button"

type Props = {
	channel: EncodingChannel
}

// X, Y, and R only show their options panel when a field is mapped — axis
// formatting (rings, ticks, labels) doesn't make sense without data. All
// other channels always show the disclosure so the user can configure
// defaults (fill, shape, radius, etc.) even before mapping a variable.
const FIELD_REQUIRED_CHANNELS = new Set<EncodingChannel>(["x", "y", "r"])

/** "Length", "Length and Shape", "X, Y, and Shape" — channel labels joined
 *  for prose. */
const joinChannelLabels = (channels: readonly EncodingChannel[]): string => {
	const labels = channels.map((c) => ENCODING_CHANNEL_LABELS[c])
	if (labels.length <= 1) return labels[0] ?? ""
	if (labels.length === 2) return `${labels[0]} and ${labels[1]}`
	return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`
}

export const EncodingShelf = ({ channel }: Props) => {
	const overrides = useAtomValue(currentFieldOverridesAtom)
	const [encodings, setEncodings] = useAtom(currentEncodingsAtom)
	const [configs, setConfigs] = useAtom(currentChannelConfigsAtom)
	// The badge baseline below must match the theme the configs were seeded
	// from, or channels the user never touched light up as "changed".
	const theme = useCurrentTheme()
	const setQuickStartState = useSetAtom(quickStartStateAtom)
	const [pendingConflict, setPendingConflict] = useState<string | null>(null)
	// The Facet row is ONE encoding over three stored channels: a field maps
	// the wrap channel (`facet`); "Two variables…" hands the Row / Column
	// pickers at the top of the Facet options panel `facetRow` /
	// `facetCol` (lib/facetEncoding). The pair stays open while either side
	// is mapped — and, through this atom, from the moment it's chosen until
	// a side is picked or the dropdown leaves it, so an empty pair doesn't
	// snap back to the single picker.
	const [facetPairOpen, setFacetPairOpen] = useAtom(facetPairOpenAtom)
	const setJumpTarget = useSetAtom(sidebarJumpTargetAtom)

	// A manual channel edit means the current encoding state is no longer a
	// pristine scaffold — clear the flag so the next quick-start icon click
	// prompts before overwriting the user's work.
	const clearScaffoldFlag = () => {
		setQuickStartState((prev) =>
			prev.lastSetByScaffold ? { ...prev, lastSetByScaffold: false } : prev
		)
	}

	const dataset = useCurrentDatasetView()
	// Defensive: stale local state (e.g. a visualization saved before a new channel
	// was added) may not have every channel key in `encodings`. Fall back to
	// `null` rather than crashing on `.field`.
	const value = encodings[channel]?.field ?? null
	// An empty pair yields to a wrap variable mapped from elsewhere (a
	// quick-start scaffold, a template) — the dropdown then shows the field.
	const facetPair =
		channel === "facet" &&
		(facetPairMapped(encodings) || (facetPairOpen && !value))
	// The Interval row is ONE encoding over two stored shapes: a variable
	// maps the single ± variable (`interval`), "Two variables…" stores
	// ordered From / To pairs in `channelConfigs.interval` and opens the
	// row's panel to pick them (lib/intervalEncoding). Storage can say "pair
	// chosen, nothing picked" (one empty pair), so no transient atom is
	// needed; the row reads "Two variables…" while any pair is stored.
	const intervalPairs = channel === "interval" && intervalPairsMapped(configs)
	// The chart's intervals: an X / Y row with no variable that is their
	// measure axis still draws (ticks, format, range), so it gets a panel.
	const { plan: intervalPlan } = useIntervalPlan()
	// Packed-circles derived variables ("Top-level group" / "Nesting depth")
	// appear right in this dropdown alongside dataset fields. They live in
	// `measureSource` (mutually exclusive with `field` — assigning a field
	// below replaces the whole channel slice, clearing them).
	const modeDef = useChartModeDef()
	const derivedSource = packedSourceOf(encodings[channel])
	const derivedOptions = packedDerivedOptions(
		channel,
		isHierarchyModeId(modeDef.id),
		!!encodings.connection?.field
	)
	// Hexbin derived variable ("Point count") — offered on hue whenever x
	// and y are both quantitative (scatter or hexbin mode); picking it is
	// what switches the chart into hexbin mode.
	const hexbinSource = hexbinSourceOf(encodings[channel])
	const hexbinOptions = hexbinDerivedOptions(
		channel,
		encodings,
		dataset ? (n) => effectiveType(dataset, n, overrides) : undefined
	)
	// "Interval ends" — offered on Color, Shape and Size while the intervals
	// draw as Segment; it styles the segments' two end glyphs by the variable
	// each end shows (lib/intervalEnds).
	const intervalEndsSource = intervalEndsSourceOf(encodings[channel])
	const intervalEndsOpts = intervalEndsOptions(channel, intervalPlan)
	// While it varies the ends, the row's per-level settings count as a
	// mapped variable's do (its changed dot).
	const variesBy = !!value || (intervalEndsSource && intervalEndsOpts.length > 0)

	// Field options are filtered by the channel's `accepts` type rule (e.g.
	// pattern accepts categorical+ordinal, not quantitative), and leave out
	// a variable the chart could never show on this channel given the rest
	// of the shelf (`shelfOfferedAtom`, lib/legend/canShow; Nancy,
	// 2026-12-10): an area point's Shape by one that changes within the
	// point, a flow's Saturation by one that names no node. The one already
	// picked stays listed. No other chart-mode-specific filtering: a
	// previous version trimmed Hue to the strip-plot category-axis field
	// when a violin/box overlay was on, and any reassignment that makes an
	// inert or unusual chart is the renderer's to handle.
	const shelfOffers = useAtomValue(shelfOfferedAtom)
	const constrainedEligible = (dataset?.fields ?? []).filter(
		(f) => channelAccepts(channel, overrides[f.name] ?? f.inferredType) && shelfOffers(channel, f.name, value)
	)
	// The Interval row's one exception, by what a single variable MEANS
	// rather than by chart type: it is "that amount either side of the
	// measure value", so the quantitative variables are listed only while
	// a quantitative measure position is mapped, and never the measure
	// itself nor the other position's variable (`intervalSingleOptions`).
	// "Two variables…" is always offered.
	const eligibleNames =
		channel === "interval"
			? dataset
				? intervalSingleOptions(
						dataset.fields.map((f) => ({
							name: f.name,
							type: overrides[f.name] ?? f.inferredType,
						})),
						encodings,
						(n) => effectiveType(dataset, n, overrides)
					)
				: []
			: constrainedEligible.map((f) => f.name)

	// Generic conflict detection. For any pair declared via `conflictsWith` in
	// CHANNELS, list the OTHER channels currently conflicting with THIS one
	// that have a field mapped. Length has a wrinkle: it counts as "active"
	// when either a field is mapped OR `configs.defaultLength` is set (the
	// fallback set via the panel that keeps marks rendering as line segments).
	const conflictingActiveChannels = useMemo<EncodingChannel[]>(() => {
		return conflictsFor(channel).filter((other) => {
			if (other === "length") {
				if (encodings.length?.field)
					return channelsConflictIn(channel, other, encodings, configs)
				// Segments from the fallback length alone: no area chart.
				return configs.defaultLength != null
			}
			// Size and Length coexist on an area chart (Size sizes the layers'
			// points), and Size / Shape with Length on a combo (its marks are
			// points), so neither shadows nor clears the other there.
			return (
				!!encodings[other]?.field &&
				channelsConflictIn(channel, other, encodings, configs)
			)
		})
	}, [channel, encodings, configs])

	const hasConflictBlock = conflictingActiveChannels.length > 0

	const onChange = (fieldName: string) => {
		// A derived variable picked → store the source, clear the field. No
		// conflict dialog: derived variables are hierarchy lookups, not field
		// mappings, and the four channels that offer them declare no
		// conflicts.
		const derived = packedSourceForOptionValue(fieldName)
		if (derived) {
			setEncodings((prev) => ({
				...prev,
				[channel]: { field: null, measureSource: derived },
			}))
			clearScaffoldFlag()
			// Hue: both derived sources color through the palette machinery
			// (Top-level group = categorical, Nesting depth = ordinal), so a
			// leftover quantitative gradient config must be dropped (mirrors
			// the categorical-field branch below). Stash it first — remapping
			// a quantitative source later restores the user's gradient instead
			// of re-seeding from the theme.
			if (channel === "hue") {
				setConfigs((prev) =>
					prev.hue?.kind === "quantitative"
						? {
								...prev,
								hue: prev.hueCategoricalStash,
								hueQuantStash: prev.hue,
							}
						: prev
				)
			}
			return
		}
		// Hexbin "Point count" picked → store the source, clear the field.
		const hexbin = hexbinSourceForOptionValue(fieldName)
		if (hexbin) {
			setEncodings((prev) => ({
				...prev,
				[channel]: { field: null, measureSource: hexbin },
			}))
			clearScaffoldFlag()
			// Point count is QUANTITATIVE: restore a stashed gradient (or seed
			// the theme default) so the chart doesn't render viridis until the
			// Color panel lazy-inits (mirrors the quantitative-field branch
			// below). Opposite of the packed branch above, which DROPS the
			// quant config.
			if (channel === "hue") {
				setConfigs((prev) =>
					prev.hue?.kind === "quantitative"
						? prev
						: {
								...prev,
								hue: prev.hueQuantStash ?? buildQuantHueConfigFromTheme(theme),
								...(prev.hue?.kind === "categorical"
									? { hueCategoricalStash: prev.hue }
									: {}),
							}
				)
			}
			return
		}
		// "Interval ends" picked → the marker, the field cleared; Color's
		// scale becomes categorical (the same lib call a chart spec makes).
		if (intervalEndsSourceForOptionValue(fieldName) && isIntervalEndsChannel(channel)) {
			const next = withIntervalEndsPicked({ encodings, configs }, channel, theme)
			setEncodings(next.encodings)
			setConfigs(next.configs)
			clearScaffoldFlag()
			return
		}
		const newField = fieldName === "" ? null : fieldName
		if (channel === "facet") {
			if (fieldName === FACET_PAIR_OPTION_VALUE) {
				setEncodings((prev) => withFacetPairEntered(prev))
				setFacetPairOpen(true)
				// The pickers live in the options panel — open it so the next
				// step is in view (same path a sidebar jump link takes).
				setJumpTarget({ section: "Encodings", channel: "facet" })
			} else {
				setEncodings((prev) => withSingleFacet(prev, newField))
				setFacetPairOpen(false)
			}
			clearScaffoldFlag()
			return
		}
		if (channel === "interval") {
			// Both slices change together (the ± variable and the pairs are
			// exclusive), from this render's snapshot, in one undo step.
			const draft = { encodings, configs }
			const pair = fieldName === INTERVAL_PAIR_OPTION_VALUE
			const next = pair ? withIntervalPairsEntered(draft) : withSingleInterval(draft, newField)
			setEncodings(next.encodings)
			setConfigs(next.configs)
			// The From / To pickers live in the options panel — open it so the
			// next step is in view (same path a sidebar jump link takes).
			if (pair) setJumpTarget({ section: "Encodings", channel: "interval" })
			clearScaffoldFlag()
			return
		}
		// Clearing never conflicts — only assigning a non-null field triggers
		// the override dialog.
		if (newField && hasConflictBlock) {
			setPendingConflict(newField)
			return
		}
		setEncodings((prev) => ({
			...prev,
			[channel]: { field: newField },
		}))
		clearScaffoldFlag()
		// Unselecting length should fully restore shape mode. The fallback
		// `defaultLength` (set via the panel when no field was mapped) would
		// otherwise keep marks rendering as line segments — surprising, since
		// the user just turned the encoding off.
		if (channel === "length" && newField === null) {
			setConfigs((prev) => ({ ...prev, defaultLength: null }))
		}
		// Mapping a quantitative/temporal field to hue should immediately
		// flip the hue config to the user's theme-default gradient — without
		// this, the chart renders viridis until the user expands the Hue
		// options panel (which lazy-init'd the config). Switching back to a
		// categorical/ordinal field also has to drop the quant config so the
		// renderer doesn't confuse the two. Each kind switch STASHES the
		// outgoing config and restores a matching stash on the way back, so a
		// picked gradient (or categorical color overrides) survives an
		// encoding round-trip instead of re-seeding from the theme.
		if (channel === "hue" && newField && dataset) {
			const t = effectiveType(dataset, newField, overrides)
			setConfigs((prev) => seedHueChannel(prev, t, theme))
		}
		// Lines follow Color: mapping Color on a line chart (or Connection
		// while Color is mapped) sets Color > Line > Vary by to the Color
		// variable, unless a line color was already chosen; lines that still
		// follow the previous Color variable move to the new one. The same lib
		// call the chart spec makes (`lib/lineFollowsColor.ts`). `configs` is
		// the render's snapshot: the Color mapping before this pick re-seeded it.
		if ((channel === "hue" || channel === "connection") && newField && dataset) {
			const next = { ...encodings, [channel]: { field: newField } }
			const hueField = next.hue?.field
			const hueType = hueField ? effectiveType(dataset, hueField, overrides) : null
			const previous = { hueField: encodings.hue?.field ?? null, configs }
			// …and a filled area's bodies follow the theme's fill palette: a
			// Color variable picked AFTER the area was filled gets the palettes
			// it would have had if it had been there at the time.
			setConfigs((prev) =>
				withAreaFillFollowingColor(
					withLineFollowingColor(prev, next, hueType, theme, previous),
					next,
					hueType,
					theme,
					(name) => effectiveType(dataset, name, overrides)
				)
			)
		}
	}

	const confirmOverride = () => {
		if (!pendingConflict) return
		setEncodings((prev) => {
			const next = { ...prev }
			for (const other of conflictingActiveChannels) {
				next[other] = { field: null }
			}
			next[channel] = { field: pendingConflict }
			return next
		})
		// Special case: clearing length also requires clearing defaultLength,
		// otherwise marks keep rendering as line segments after the override.
		if (conflictingActiveChannels.includes("length")) {
			setConfigs((prev) => ({ ...prev, defaultLength: null }))
		}
		clearScaffoldFlag()
		setPendingConflict(null)
	}

	const cancelOverride = () => {
		setPendingConflict(null)
	}

	// Build the conflict-override message based on which encodings would be
	// cleared if the user confirms.
	const conflictMessage = useMemo(() => {
		if (!pendingConflict) return ""
		if (conflictingActiveChannels.length === 0) return ""
		const list = joinChannelLabels(conflictingActiveChannels)
		const verb = conflictingActiveChannels.length === 1 ? "is" : "are"
		const pronoun = conflictingActiveChannels.length === 1 ? "it" : "them"
		return `${list} ${verb} currently mapped. ${ENCODING_CHANNEL_LABELS[channel]} will override ${pronoun}.`
	}, [pendingConflict, conflictingActiveChannels, channel])
	// X / Y over a mapped R position (a radar) usually means the user wants to
	// place several radars side by side, the way pies sit at x / y positions.
	// Radars don't position that way — facets arrange them — so say so.
	const conflictHint =
		(channel === "x" || channel === "y") && conflictingActiveChannels.includes("r")
			? " To arrange charts, use a facet."
			: ""

	// For bars/areas the measure (`length`) renders on whichever position
	// axis the orientation puts it on — so the user needs to be able to
	// open that axis's options panel (tick count, format, etc.) even
	// though no field is mapped to `x` or `y` directly. The corresponding
	// `channelConfigs.x`/`channelConfigs.y` is what the renderer reads
	// when drawing that axis, so the panel's edits flow through.
	const lengthMapped = !!encodings.length?.field
	const isImpliedMeasureAxis =
		lengthMapped &&
		((channel === "y" && !!encodings.x?.field) ||
			(channel === "x" && !!encodings.y?.field))
	// Histogram measure axis: when the OPPOSITE position axis is an active
	// histogram, this (field-less) axis is the derived count / density axis —
	// it still has meaningful settings (tick format e.g. "%", scale range,
	// spine, gridlines), so it gets an options panel too.
	const otherPos = channel === "x" ? "y" : channel === "y" ? "x" : null
	const isHistogramMeasureAxis =
		otherPos !== null &&
		!value &&
		!!encodings[otherPos]?.field &&
		configs[otherPos]?.histogram?.enabled === true
	// Interval measure axis: `x + interval` draws a y axis no variable is
	// mapped to — the intervals give it its values — so it has ticks, a
	// format and a range to set too.
	const isIntervalMeasureAxis =
		otherPos !== null && !value && intervalPlan?.axis === channel
	// The options toggle, clicked by `ChannelJumpOpener` when a sidebar jump
	// link targets this row (headless Disclosure has no controlled `open`).
	const toggleRef = useRef<HTMLButtonElement>(null)
	const hasPanel =
		!FIELD_REQUIRED_CHANNELS.has(channel) ||
		Boolean(value) ||
		isImpliedMeasureAxis ||
		isHistogramMeasureAxis ||
		isIntervalMeasureAxis

	// Compare the channel's slice of `configs` against a freshly-built
	// theme baseline so we can mark the disclosure with a "changed" badge
	// the moment the user has tuned anything inside the options panel.
	// Only the per-part targets this chart's menus show count: one left
	// behind by another chart type is drawn by nothing and cleared by no
	// control, so it must not light the dot (lib/markParts).
	const pureDensityCurve = usePureDensityCurve()
	const overlay = useComputedOverlay()
	const offered = useMemo(
		() =>
			offeredTargets({
				modeDef,
				encodings,
				configs,
				pureDensityCurve,
				interval: intervalPlan,
				overlay,
			}),
		[modeDef, encodings, configs, pureDensityCurve, intervalPlan, overlay]
	)
	// The Interval row's Draw as and Width count only while they apply to
	// what the chart draws; the X / Y row the intervals run along leaves
	// their Width (its box width scale) to the Interval row.
	const dotInterval =
		channel === "interval" || channel === "x" || channel === "y" ? intervalPlan : undefined
	// An X / Y row ignores a violin / box switch stored where none can draw
	// (a leftover on the category axis — lib/computedOverlay).
	const overlayHost = useComputedOverlayHost()
	const dotOverlayHost = channel === "x" || channel === "y" ? overlayHost : undefined
	const hasCustomization = useMemo(
		() =>
			channelHasCustomization(
				channel,
				configs,
				theme,
				variesBy,
				encodings.hue?.field ?? null,
				offered,
				dotInterval,
				dotOverlayHost
			),
		[channel, configs, theme, variesBy, encodings.hue?.field, offered, dotInterval, dotOverlayHost]
	)

	// DEV-only diagnostic: when a "changed" dot is lit, log exactly which config
	// field diverges from the theme baseline, so a phantom/leftover dot can be
	// traced to its field. Uses console.log (visible at the default console
	// level, unlike console.debug). Stripped from production builds.
	useEffect(() => {
		const isDev =
			(import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true
		if (isDev && hasCustomization) {
			const why = explainChannelCustomization(
				channel,
				configs,
				theme,
				variesBy,
				encodings.hue?.field ?? null,
				offered,
				dotInterval,
				dotOverlayHost
			)
			// eslint-disable-next-line no-console
			console.log(
				`[changed-dot] ${ENCODING_CHANNEL_LABELS[channel]} (${channel}):`,
				why.length ? why : "(special-cased, see helper)"
			)
		}
	}, [hasCustomization, channel, configs, theme, variesBy, encodings.hue?.field, offered, dotInterval, dotOverlayHost])

	// Once a field is selected, render the variable name in the section
	// accent color (matching `AsideSection` titles) and bold so the user
	// can scan a long encoding list and immediately see which channels
	// are in use without expanding each disclosure.
	const selectClass = `min-w-0 flex-1 ${
		value || derivedSource || hexbinSource || intervalEndsSource || facetPair || intervalPairs
			? "text-vc-section-header font-semibold"
			: "vc-text"
	}`

	const fieldOptions = [
		{ value: "", label: "— none —" },
		...eligibleNames.map((name) => ({ value: name, label: name })),
		// An Interval variable can outlive its gating (the measure position
		// was unmapped, its type changed, or it is mapped to a position).
		// Keep it listed so the select displays it and the user can clear
		// it, as with the derived variables below.
		...(channel === "interval" && !intervalPairs && value && !eligibleNames.includes(value)
			? [{ value, label: value }]
			: []),
		...(channel === "facet"
			? [{ value: FACET_PAIR_OPTION_VALUE, label: "Two variables…" }]
			: []),
		...(channel === "interval"
			? [{ value: INTERVAL_PAIR_OPTION_VALUE, label: "Two variables…" }]
			: []),
		...derivedOptions.map(({ value: v, label }) => ({ value: v, label })),
		// A derived selection can outlive its gating (e.g. connection was
		// unmapped, dropping the chart out of packed mode). Keep the selected
		// option listed so the select displays it and the user can clear it.
		...(derivedSource && derivedOptions.length === 0
			? [
					{
						value: PACKED_MEASURE_OPTION_VALUE[derivedSource],
						label: PACKED_DERIVED_LABELS[derivedSource],
					},
				]
			: []),
		...hexbinOptions.map(({ value: v, label }) => ({ value: v, label })),
		// Same gating-lost fallback as the packed sources above: keep the
		// selected "Point count" listed (e.g. after y was unmapped) so the
		// select displays it and the user can clear it.
		...(hexbinSource && hexbinOptions.length === 0
			? [{ value: HEXBIN_MEASURE_OPTION_VALUE, label: HEXBIN_COUNT_LABEL }]
			: []),
		...intervalEndsOpts,
		// Same gating-lost fallback: a selected "Interval ends" stays listed
		// after the intervals stop drawing as Segment, so it shows and can be
		// cleared (the ends draw as if the row were unmapped meanwhile).
		...(intervalEndsSource && intervalEndsOpts.length === 0
			? [{ value: INTERVAL_ENDS_OPTION_VALUE, label: INTERVAL_ENDS_LABEL }]
			: []),
	]

	// When a conflicting channel is currently mapped AND this channel has no
	// field, visually de-emphasize the row to signal it's being shadowed. The
	// dropdown stays clickable so the user can still pick a new value (which
	// pops the confirmation dialog) or remain at "— none —".
	// Exception: a row whose OPTIONS still style something the chart draws
	// stays live despite the conflict — the dialog still guards mapping a
	// field. The Size row carries the point size wherever points are drawn
	// and the thickness of every stroke (a bar's outline, a line, the
	// segments Length turns a scatter's marks into), and the Shape row the
	// glyph wherever glyphs are drawn. Only a row with nothing left to
	// style is shadowed.
	const optionsApplyDespiteConflict =
		(channel === "shape" && offered.parts.glyphs) ||
		(channel === "area" && (offered.parts.points || offered.size.size > 0))
	const blockedByConflict =
		hasConflictBlock && !value && !optionsApplyDespiteConflict
	// "In use by X and Y" for the shadowed row's tooltip and options hint.
	const shadowedBy = joinChannelLabels(conflictingActiveChannels)
	// The dim is capped at 90% opacity: the row's stone-600 label composited
	// at 0.9 over the #fafafa sidebar is 4.52:1 (0.85 would be 4.05:1, under
	// AA). That alone reads as barely dimmed, so the label also goes italic —
	// a cue that isn't color-only — and the row carries a tooltip saying why.
	// A variable the chart can't show — picked before the rest of the shelf
	// made it so — stays on the shelf but is NOT IN EFFECT: the row reads like
	// a shadowed one and says why, and no legend is drawn for it
	// (`notInEffectAtom`; the chart and the legend draw as if it were
	// unset). E.g. Saturation on a flow by a variable naming no node, Shape
	// on an area chart by one that changes within a layer.
	const notInEffect = useAtomValue(notInEffectAtom).shelf[channel]
	const offText = notInEffect && value ? notInEffectText(notInEffect, value) : null
	const inert = blockedByConflict || !!offText
	const rowOpacity = inert ? "opacity-90" : ""

	const row = (
		<div
			className={`flex flex-col gap-1 ${rowOpacity}`}
		>
			<SelectInput
				label={ENCODING_CHANNEL_LABELS[channel]}
				labelClassName={inert ? `${LABEL_COL} italic` : LABEL_COL}
				value={
					facetPair
						? FACET_PAIR_OPTION_VALUE
						: intervalPairs
							? INTERVAL_PAIR_OPTION_VALUE
							: derivedSource
								? PACKED_MEASURE_OPTION_VALUE[derivedSource]
								: hexbinSource
									? HEXBIN_MEASURE_OPTION_VALUE
									: intervalEndsSource
										? INTERVAL_ENDS_OPTION_VALUE
										: (value ?? "")
				}
				options={fieldOptions}
				onChange={(next) => onChange(next)}
				disabled={!dataset}
				selectClassName={selectClass}
			/>
			{offText && (
				<div className="flex gap-2">
					<LabelSpacer />
					<p className="vc-help min-w-0 flex-1" data-not-in-effect>
						{offText}
					</p>
				</div>
			)}
			{pendingConflict && (
				<div
					role="alert"
					className="flex flex-col gap-1.5 rounded border border-amber-300 bg-amber-50 p-2 dark:border-amber-700 dark:bg-amber-900/30"
				>
					<div className="text-sm text-amber-800 dark:text-amber-300">
						{conflictMessage} Proceed?{conflictHint}
					</div>
					<div className="flex gap-2">
						<Button compact
							onClick={confirmOverride}
						>
							Yes
						</Button>
						<Button compact
							onClick={cancelOverride}
						>
							No, skip
						</Button>
					</div>
				</div>
			)}
		</div>
	)

	// No options panel → no chevron, but keep the chevron's column as an
	// empty spacer so this row's dropdown ends where the others do instead
	// of stretching into the gap.
	if (!hasPanel)
		return (
			<div className="flex items-center gap-1">
				<div className="min-w-0 flex-1">{row}</div>
				<div
					className="h-6 w-6 flex-shrink-0 pointer-coarse:h-9 pointer-coarse:w-9"
					aria-hidden="true"
				/>
			</div>
		)

	return (
		<Disclosure
			as="div"
			id={encodingRowId(channel)}
			data-tip={`shelf-${channel}`}
			className="vc-jump-target flex flex-col gap-1"
		>
			{({ open }) => (
				<>
					<ChannelJumpOpener
						channel={channel}
						open={open}
						buttonRef={toggleRef}
					/>
					<div className="flex items-center gap-1">
						<div className="min-w-0 flex-1">{row}</div>
						<Disclosure.Button
							ref={toggleRef}
							className="relative flex h-6 w-6 flex-shrink-0 items-center justify-center rounded hover:bg-stone-200 pointer-coarse:h-9 pointer-coarse:w-9 dark:hover:bg-stone-700"
							aria-label={`Toggle options for ${ENCODING_CHANNEL_LABELS[channel]}`}
							data-tip="encoding-options"
						>
							<RowChevron open={open} />
							{hasCustomization && (
								<span
									className="absolute top-0 right-0 h-1.5 w-1.5 rounded-full bg-stone-900 dark:bg-white"
									aria-hidden="true"
									data-tip="customized-dot"
								/>
							)}
						</Disclosure.Button>
					</div>
					<Disclosure.Panel
						// When the row is shadowed by a conflicting channel, its
						// options aren't in effect — gray them out (and make them
						// inert) to match the de-emphasized row above, rather than
						// presenting live-looking controls that do nothing.
						// Same 90% cap as the row (brand helper text on the panel
						// stays 4.88:1), plus a plain-words hint so "not in effect"
						// doesn't rest on the dim alone.
						className={inert ? "pointer-events-none opacity-90" : undefined}
					>
						{blockedByConflict && (
							<p className="vc-help mb-1">
								Not in effect while {shadowedBy}{" "}
								{conflictingActiveChannels.length === 1 ? "is" : "are"} mapped.
							</p>
						)}
						<ChannelOptionsPanel channel={channel} />
					</Disclosure.Panel>
				</>
			)}
		</Disclosure>
	)
}

/** Opens this row's options when a sidebar jump link names its channel.
 *  With no subsection named the row is the destination: scroll to it and
 *  clear the target. With one named, the target is left for the matching
 *  `CollapsibleSubsection` in the now-mounted panel to consume. */
const ChannelJumpOpener = ({
	channel,
	open,
	buttonRef,
}: {
	channel: EncodingChannel
	open: boolean
	buttonRef: React.RefObject<HTMLButtonElement | null>
}) => {
	const [target, setTarget] = useAtom(sidebarJumpTargetAtom)
	const hit = target?.channel === channel ? target : null
	useEffect(() => {
		if (!hit) return
		if (!open) buttonRef.current?.click()
		if (hit.subsection) return
		setTarget(null)
		document
			.getElementById(encodingRowId(channel))
			?.scrollIntoView?.({ block: "start", behavior: "smooth" })
	}, [hit, open, channel, buttonRef, setTarget])
	return null
}
