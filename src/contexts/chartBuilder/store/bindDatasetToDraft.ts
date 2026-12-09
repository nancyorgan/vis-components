import type { Getter, Setter } from "jotai"
import { DEFAULT_DERIVED_VARIABLES_CONFIG } from "../lib/derivedVariables"
import { applyCellConversions } from "../lib/materializeTransforms"
import { DEFAULT_RESHAPE_CONFIG } from "../lib/reshape"
import { resolveDatasetView } from "../lib/resolveDatasetVersion"
import { rebindTemplate } from "../lib/templates/rebind"
import { emptyEncodings, type Dataset, type Field } from "../lib/types"
import {
	newVisualStartVersionId,
	visualVersionIds,
	type DatasetVersionsRef,
} from "../lib/visualDataVersions"
import { isTemplate } from "../lib/visualTrash"

import {
	currentChannelConfigsAtom,
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentDerivedVariablesAtom,
	currentEncodingsAtom,
	currentFieldOverridesAtom,
	currentReshapeConfigAtom,
	currentTemplateIdAtom,
	datasetIndexAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	templatePendingAtom,
	templateRebindNoticeAtom,
	visualsAtom,
} from "./atoms"
import { readFieldConfigs, writeFieldConfigs } from "./useRenameField"

/** The fields a fresh data set shows at the version the new draft starts
 * on — `versionId` when the data set has it (the Data tab's data set
 * window, the header's "keep this data set"), else the version a new
 * visual starts on (`newVisualStartVersionId`: the last version that isn't
 * `scoped`, else the data set's latest) —
 * with the view-time cell conversions applied so dollar / percent columns
 * carry their `formatHint` (the data kind the snap matches on). No live
 * reshape or derived stage: a data set just attached has none, and columns
 * a version baked in come through as ordinary fields. */
const startViewFields = (body: Dataset, versionId: string | null): Field[] => {
	const startId =
		versionId !== null && body.versions.some((v) => v.id === versionId)
			? versionId
			: newVisualStartVersionId(body)
	return applyCellConversions(resolveDatasetView(body, startId), {})?.fields ?? []
}

/** Bind a data set to the open draft — THE one place a template snap
 * happens. When the draft is a pending template draft
 * (`templatePendingAtom`, evaluated BEFORE the binding changes it) and the
 * data set's body is at hand, the template's field references are rebound
 * onto the new fields (`rebindTemplate`) and the banner notice is set.
 * The new fields are those of `startVersionId` when the draft is about to
 * start on a particular version (versions of one data set can differ in
 * their columns); the caller still puts the draft on that version, since
 * this bind leaves it with no list. The one exception: with no version to
 * start on and a data set that has no unscoped version, a draft with no
 * list would hold nothing, so the bind puts the data set's latest version
 * on the draft's own list — the user attaching the data set chose it;
 * nothing is substituted later for a saved visual.
 * Otherwise the draft's data-bound state is wiped as a data set change
 * always has: empty encodings, no type overrides, no reshape or derived
 * variables.
 *
 * Everything happens in this one synchronous call, binding included, so
 * the undo stack (which restarts on the dataset id) takes the post-snap
 * draft as its baseline. */
export const bindDatasetToDraft = (
	get: Getter,
	set: Setter,
	datasetId: string,
	body: Dataset | null,
	startVersionId: string | null = null
): void => {
	const pending = get(templatePendingAtom)
	const templateId = get(currentTemplateIdAtom)
	const template = pending
		? get(visualsAtom).find((v) => v.id === templateId)
		: undefined
	if (body && template && isTemplate(template) && template.template) {
		const configs = readFieldConfigs(get)
		const result = rebindTemplate(
			configs,
			template.template.sourceFields,
			startViewFields(body, startVersionId),
			template.template.formatMemory
		)
		writeFieldConfigs(set, configs, result.configs)
		set(templateRebindNoticeAtom, {
			mapping: result.mapping,
			unmatched: result.unmatched,
		})
	} else {
		set(currentEncodingsAtom, emptyEncodings())
		// The Interval row's From / To pairs name the old data set's
		// variables, like the encodings just emptied.
		set(currentChannelConfigsAtom, (configs) => {
			if (!configs.interval) return configs
			const { interval: _old, ...rest } = configs
			return rest
		})
		set(currentFieldOverridesAtom, {})
		set(currentReshapeConfigAtom, DEFAULT_RESHAPE_CONFIG)
		set(currentDerivedVariablesAtom, DEFAULT_DERIVED_VARIABLES_CONFIG)
	}
	set(currentDatasetIdAtom, datasetId)
	// A different data set: no list of its own (it holds the versions the
	// data set isn't keeping for other visuals) and draws the last of them.
	const known: DatasetVersionsRef | undefined =
		body ?? get(datasetIndexAtom)[datasetId] ?? get(loadedDatasetsAtom)[datasetId]
	const startsOnGivenVersion =
		startVersionId !== null &&
		(known?.versions.some((v) => v.id === startVersionId) ?? true)
	const seed =
		!startsOnGivenVersion && known && visualVersionIds({}, known).length === 0
			? newVisualStartVersionId(known)
			: undefined
	set(currentDataVersionIdsAtom, seed === undefined ? null : [seed])
	set(previewVersionIdAtom, null)
}
