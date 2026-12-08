// The channel/field-type name unions live in `lib/channelNames.ts` so the
// channel registry can import them without importing this module — otherwise
// `types.ts` and `channels.ts` form an import cycle. Re-exported here because
// this module is the barrel everything else imports them from.
import type { EncodingChannel, FieldType } from "./channelNames"
import type { FieldFilter } from "./columnFilter"
import type { LegendSwatchShape } from "./labelsConfig"
export type { EncodingChannel, FieldType }
import type { AppUser } from "../../../lib/currentUser"

// Re-exported from the channel registry so there's one source of truth.
// Adding a new channel is a single entry in `lib/channels.ts`.
export { ALL_ENCODING_CHANNELS } from "./channels"

import { CHANNELS, type ChannelDef } from "./channels"

export const ENCODING_CHANNEL_LABELS: Record<EncodingChannel, string> =
	Object.fromEntries(
		(Object.values(CHANNELS) as ChannelDef[]).map((c) => [c.id, c.label])
	) as Record<EncodingChannel, string>

export type Field = {
	name: string
	inferredType: FieldType
	/** Former names this field has answered to — populated when the user
	 * renames a variable in the Fields panel (newest rename last). Stored
	 * rows are NEVER rewritten on rename: per-version rows keep their
	 * original column keys, and `resolveDatasetView` remaps any of these
	 * aliases to `name` at view time. Upload compatibility (`diffFields`)
	 * matches a candidate column against `name` OR any entry here, so a
	 * later upload using either the old or the new header still lands on
	 * this field. Optional and additive — datasets saved before renames
	 * existed load unchanged, and an absent list means "never renamed". */
	sourceNames?: string[]
	/** Display-format hint derived at VIEW time (see
	 * `applyDollarConversionToView` / `applyPercentConversionToView`):
	 * "dollar" marks a quantitative column whose raw cells were
	 * dollar-formatted ("$1,234.56"), "percent" one whose raw cells were
	 * percent-formatted ("14%", stored in the view as the fraction "0.14").
	 * Either cues the render-side default formatting for axes / labels /
	 * legends (see `formatHintDefaults.ts`). Never set on stored dataset
	 * fields — it exists only on the derived `DatasetView`, so it never
	 * feeds content hashes or version compat. */
	formatHint?: "dollar" | "percent"
	/** Original cell text for the cells this column's dollar/comma or
	 * percent conversion rewrote, keyed by the converted numeric string
	 * ("1234.56" -> "$1,234.56", "0.14" -> "14%"). Lets the data tray show
	 * the column exactly as it was imported while every consumer downstream
	 * still reads plain numbers. Only populated for converted cells — a
	 * plain "500" in a dollar column has no entry and displays unchanged.
	 * VIEW-time only, like `formatHint`. */
	displayCells?: Record<string, string>
	/** Marks a column minted by a per-visual derived variable (see
	 * lib/derivedVariables.ts) so the Fields panel and data tray can badge it
	 * and route edits to the derived-variable editor. Like `formatHint`, this
	 * is VIEW-time only — never set on stored dataset fields, never feeds
	 * content hashes or version compat. */
	derived?: boolean
}

/** A CSV the user has dropped/selected but not yet committed — sits in state
 * while the upload prompt decides whether to create a new Dataset or append
 * a new version to an existing one. */
export type ParsedUpload = {
	filename: string
	fields: Field[]
	rows: Array<Record<string, string>>
}

/** How a version was computed from the one it was made from (`editedFrom`)
 * when it wasn't edited by hand: the wide→long reshape it applied and / or
 * the derived variables it added, recomputed or removed. Absent on imported
 * and hand-edited versions. Recorded so the version list can say what
 * happened and the tray's ƒ marker can reopen a derived variable's
 * definition (see `lib/versionTransforms.ts`). */
export type VersionTransform = {
	/** A wide→long reshape (melt) — `lib/reshape.ts`. */
	reshape?: ReshapeConfig
	/** A long→wide reshape (pivot) — `lib/pivot.ts`. Optional and additive
	 * (no storage version bump); a version records one or the other. */
	pivot?: PivotConfig
	added?: DerivedVariable[]
	recomputed?: DerivedVariable[]
	removed?: string[]
	/** Column filters (`lib/columnFilter.ts`) — the Edit dialog's header
	 * filters, saved as a version of their own: its rows are the source
	 * version's that every filter keeps. Optional and additive (no storage
	 * version bump); a version that records this records nothing else. An
	 * EMPTY list is the version made by taking a filtered version's filters
	 * off again: the full rows of the version it was filtered from. */
	filter?: FieldFilter[]
	/** Names of the derived variables (or the reshape, as
	 * `REPLAY_RESHAPE_LABEL`) a fresh import could NOT re-apply when this
	 * chain was replayed onto it (`lib/versionReplay.ts`) — the inputs were
	 * missing, typically a column a hand edit had added. Recorded on the
	 * last version the replay made, so the trail says what was left out. */
	skipped?: string[]
}

/** A single snapshot of a data set: an upload or a paste, or a version made
 * from an earlier one — a hand edit, a reshape, a derived variable. The
 * columns + types are shared by every version that has no `fields` of its
 * own (uploads are checked against them), so `fields` lives on Dataset, not
 * on each version; only a version whose shape a later change left behind
 * carries its own list. */
export type DatasetVersion = {
	id: string // "dv-<ts>-<rand>"
	filename: string // original filename for this upload
	rows: Array<Record<string, string>>
	createdAt: number
	note?: string // optional changelog note from the upload prompt
	/** Field CURRENT name → the row key carrying that field's values in THIS
	 * version. Written at append time only for the ambiguous case where upload
	 * matching bound a renamed field to its FORMER-name column while a
	 * same-named column was also present (the type tiebreak in `diffFields` —
	 * see `versionKeyAliases`); without this, the current-name key would
	 * shadow the matched column at view time. Absent on almost every version;
	 * `resolveDatasetView` prefers it over the generic former-name scan. */
	keyAliases?: Record<string, string>
	/** The id of the version IN THIS DATASET this one was made from: by a hand
	 * edit (the data tray's Edit dialog), a reshape or a derived variable —
	 * `transform` says which; absent there means a hand edit. Absent on every
	 * imported version — an upload or a paste. The data table outlines the
	 * cells a hand edit changed against the nearest version that wasn't one
	 * (follow this through hand-edited versions only), see
	 * `lib/datasetEdits.ts`. Optional and additive, like `keyAliases`: no
	 * storage version bump. */
	editedFrom?: string
	/** What computed this version from `editedFrom` (a reshape, derived
	 * variables). Absent on imported and hand-edited versions. */
	transform?: VersionTransform
	/** This version's columns, when they differ from the data set's.
	 * `Dataset.fields` describes the latest version and every version without
	 * a list of its own; a change that alters the table's shape — a reshape,
	 * a derived variable added or removed, a hand edit that drops a column —
	 * leaves the versions before it with the list they had here, so an older
	 * version still previews as its own table (`lib/versionFields.ts`).
	 * Optional and additive: no storage version bump. */
	fields?: Field[]
	/** This version belongs only to the visuals that LIST it
	 * (`Visual.dataVersionIds`): a visual with no list of its own never holds
	 * it. Set on every version appended to a data set — adding data to one
	 * visual never changes another — and absent on the versions a data set
	 * is created with and on every version stored before visuals kept lists,
	 * which is what keeps those visuals drawing what they drew
	 * (`lib/visualDataVersions.ts`). Optional and additive: no storage
	 * version bump. */
	scoped?: true
	/** The version of ANOTHER data set this imported version's rows were
	 * copied from, when a visual took it from the data library ("Add from
	 * the data library", `store/addLibraryData.ts`): its rows are that
	 * version's view, joined to this data set the way an uploaded file is.
	 * Lets a second pick of the same version reuse this copy, and the
	 * version lists say where it came from. Absent on every other version.
	 * Optional and additive: no storage version bump; never published. */
	importedFrom?: { datasetId: string; versionId: string }
}

/** A data set is a named, versioned collection of CSV uploads sharing the same
 * column shape. Each visual holds its own list of its versions and draws one
 * of them (`lib/visualDataVersions.ts`); iframes pin to specific versions via
 * URL params. */
export type Dataset = {
	id: string // stable across versions
	name: string // user-editable, defaults to first filename
	/** The latest version's columns, shared by every version that carries no
	 * `fields` of its own (uploads are checked against this list). */
	fields: Field[]
	versions: DatasetVersion[] // ordered oldest → newest
	/** The most recently appended version — by whichever visual appended it.
	 * NOT what a visual draws: that is `visualVersionId` over the visual's own
	 * list (`lib/visualDataVersions.ts`). */
	latestVersionId: string
	createdAt: number // first-version timestamp
	/** Optional cached content hash (see datasetDedupe.datasetContentHash). Lets
	 *  upload-time dedup compare in O(1) without rehashing the whole store.
	 *  Optional/derivable: absent on legacy data, backfilled by the dedup
	 *  coordinator and set on every new/append write. */
	contentHash?: string
	/** The data set (and the version of it) this one was copied from, on data
	 * sets forked off imported data by the first change — a hand edit, a
	 * reshape, a derived variable — back when a change forked a copy. Every
	 * change now appends a version to the data set it was made in
	 * (`store/commitDatasetVersion.ts`), so nothing new carries it; the
	 * library's Data tab still draws those older copies' lineage from it
	 * (`library/lib/dataLineage.ts`). Optional and additive: no storage
	 * version bump; a copy made before it was recorded is matched to its
	 * source by its first version instead. */
	derivedFrom?: { datasetId: string; versionId: string }
}

/** One version's descriptor with the rows removed. `rowCount` keeps the
 * things the UI actually asked rows for — version pickers, "N rows" labels —
 * answerable without them. */
export type DatasetVersionMeta = Omit<DatasetVersion, "rows"> & {
	rowCount: number
	/** About how big the version's rows are as a CSV file, in bytes
	 * (`approxCsvBytes`). Absent on metadata stored before it was derived;
	 * the Data tab then measures the rows itself. */
	byteSize?: number
}

/** A Dataset with every row stripped out — kilobytes for a whole library,
 * where the bodies can be hundreds of megabytes.
 *
 * This is what the app loads at boot. Rows arrive per dataset, on demand,
 * when a visualization actually needs to draw (see `datasetBodyAtom`).
 * Everything outside the chart pipeline — the library grid, the header, sort
 * and filter, the version badge, dedupe — reads only what's here.
 *
 * Derive it with `datasetMetaFrom()`; never hand-build one, or `rowCount`
 * drifts from the body it describes. */
export type DatasetMeta = Omit<Dataset, "versions"> & {
	versions: DatasetVersionMeta[]
}

/** A flattened view of a Dataset at a specific version, suitable for
 * rendering. Returned by `resolveDatasetView()` and consumed by the chart
 * canvas, encoding shelves, and panels. */
export type DatasetView = {
	id: string // dataset id
	name: string // dataset name
	filename: string // current version's filename (for display)
	fields: Field[] // the resolved version's columns (its own, else the dataset's)
	rows: Array<Record<string, string>> // current version's rows
	createdAt: number // dataset's first-version timestamp
	versionId: string // current version id
	/** 1-based position among the versions counted: the visual's own list
	 * when the resolver was given one (the editor), else the data set's
	 * versions array. */
	versionIndex: number
	/** How many versions are counted (same scope as `versionIndex`). */
	totalVersions: number
	/** The last of the versions counted (same scope as `versionIndex`). */
	isLatest: boolean
	versionCreatedAt: number
	versionNote?: string
}

/** A single channel mapping. `field` names the dataset column driving the
 *  channel (null = unmapped).
 *
 *  `measureSource` is the DERIVED-value escape hatch: instead of a dataset
 *  field, the channel varies by a quantity the renderer computes. It's
 *  mutually exclusive with `field` (the sidebar clears one when the other is
 *  set), so a channel never carries both at once. Optional and absent by
 *  default, so existing saved encodings are unaffected. Sources by mode:
 *
 *  Histograms — `hue` (Fill color) and `opacity` (Fill opacity):
 *   - "count": rows per bin.
 *   - "density": the bin's share of the total (matches the measure mode).
 *
 *  Packed circles — values derived from the hierarchy, so they never need
 *  denormalized Root/Depth columns in the data:
 *   - "rootGroup" (`hue` only): each circle's OUTERMOST ancestor group —
 *     categorical, colored through the normal palette machinery.
 *   - "depth" (`saturation` / `brightness` / `opacity`): the circle's
 *     nesting level (1 = top-level), through the channel's normal
 *     quantitative min→max range.
 *
 *  Hexbins — `hue` (Fill color) only:
 *   - "hexCount": points-per-hexagon when both x and y are quantitative.
 *     Deliberately distinct from the histogram's "count" so detection and
 *     fallback logic can never confuse the two.
 *
 *  Intervals drawn as Segment — `hue` (Color), `shape` and `area` (Size):
 *   - "intervalEnds": the variable each END of a segment shows (its pair's
 *     From or To variable), categorical; only the end glyphs vary by it
 *     (`lib/intervalEnds.ts`). */
export type Encoding = {
	field: string | null
	measureSource?:
		| "count"
		| "density"
		| "rootGroup"
		| "depth"
		| "hexCount"
		| "intervalEnds"
}
export type Encodings = Record<EncodingChannel, Encoding>

export const emptyEncodings = (): Encodings => ({
	x: { field: null },
	y: { field: null },
	r: { field: null },
	length: { field: null },
	angle: { field: null },
	area: { field: null },
	saturation: { field: null },
	hue: { field: null },
	outlineHue: { field: null },
	brightness: { field: null },
	opacity: { field: null },
	shape: { field: null },
	pattern: { field: null },
	connection: { field: null },
	// The Interval row's single ± variable (Y ± V). Its "Two variables…"
	// pairs live in `channelConfigs.interval.pairs` (`lib/intervalEncoding.ts`).
	interval: { field: null },
	facet: { field: null },
	facetRow: { field: null },
	facetCol: { field: null },
	// `text` is a LEGACY channel kept for back-compat with visuals saved
	// before the Data Labels system existed. Since the rebuild it's hidden
	// from the main encoding shelf (see HIDDEN_FROM_MAIN_SHELF in
	// `EncodingShelves.tsx`) — new visuals drive labels through the
	// `DataLabelsEncodings` atom + the dedicated "Data Labels" sidebar
	// section instead. The renderer still honors `encodings.text.field`
	// when a saved visual carries it so old work continues to display.
	text: { field: null },
})

/** Encodings for the Data Labels layer. The labels render on top of the
 * main visualization — `x`/`y` decide where each label sits, `hue` colors
 * them, and `size` scales their font size. `value` is the field whose
 * row value gets rendered as the label's text. Mapping no fields hides
 * the layer entirely.
 *
 * `angle`/`r` are the polar position channels — the panel swaps the `x`/`y`
 * rows for these when the chart is a pie. They mirror `x`/`y`: mapping them
 * gates the layer on. The actual placement still comes from slice geometry,
 * nudged by `polarLabelAngle` / `polarLabelRadius` in the config.
 *
 * An unset position slot INHERITS the chart's own encoding of that channel
 * (`resolveDataLabelPositions`; renderers read `renderDataLabelsEncodingsAtom`).
 * `none: true` records the user picking "— none —", which an unset slot
 * can't express. Optional so saved visuals load unchanged. */
export type DataLabelsEncodings = {
	x: { field: string | null; none?: boolean }
	y: { field: string | null; none?: boolean }
	angle: { field: string | null; none?: boolean }
	/** Retired: the R position row was dropped from the Data Labels shelf
	 * (pie labels sit at the wedge midpoint; the Distance nudge moves them
	 * radially, so a mapped field had nothing to drive). Kept optional so
	 * visuals saved with the slot load unchanged; nothing reads it. */
	r?: { field: string | null; none?: boolean }
	/** `measureSource` (tree layouts only — packed circles / treemap /
	 * sunburst): label color varies by a hierarchy-derived value instead
	 * of a dataset column — "rootGroup" (the node's outermost ancestor,
	 * categorical) or "depth" (nesting level, ordinal). Mutually exclusive
	 * with `field` (the panel writes one and clears the other), mirroring
	 * the main shelf's derived variables. Optional so saved visuals from
	 * before the option load unchanged. */
	hue: { field: string | null; measureSource?: "rootGroup" | "depth" }
	/** Size supports only "depth" — root-group is categorical, and a font
	 * size needs an ordered value. Top level renders BIGGEST (sizeMax),
	 * the deepest level smallest (sizeMin); swap Min/Max to invert. */
	size: { field: string | null; measureSource?: "depth" }
	/** The label's text content.
	 *
	 * Single-field mode (`multiField` falsy): `field`'s row value is the
	 * label text. When `field` is unmapped, the label falls back to the `x`
	 * field's value (or `y`'s if x isn't mapped) so the user can scaffold
	 * position-only labels.
	 *
	 * Multi-field mode (`multiField === true`): the label combines several
	 * fields. `fields` is the ordered selection (A = fields[0], B =
	 * fields[1], …); the arrangement comes from `DataLabelsConfig.labelTemplate`
	 * (a string with `{Field}` tokens; empty = join the selected fields with
	 * ", ") and each field's number format from `DataLabelsConfig.fieldFormats`.
	 * `field` is null in this mode. Both are optional so visuals saved before
	 * the feature load unchanged (single-field).
	 *
	 * Flow diagrams (chord / sankey) always have a node name to show, so an
	 * unset Value there means "the source column" (the node names) and the
	 * panel shows it selected. `none: true` records the user picking
	 * "— none —" — no node labels — which an unset Value can't express.
	 * Only flows read it; elsewhere a null field already draws nothing. */
	value: {
		field: string | null
		multiField?: boolean
		fields?: string[]
		none?: boolean
	}
	/** Geo modes only — replaces the X/Y position rows on maps. The field
	 * whose values join to map regions; each label centers on its region's
	 * centroid. Independent of the map's own `connection` field AND of the
	 * map's geography level: the label level is auto-detected from THIS
	 * field's values, so a county choropleth can carry state-level labels
	 * (e.g. a state-average column repeated on county rows). Optional so
	 * visuals saved before the feature load unchanged. */
	geography?: { field: string | null }
}

export const emptyDataLabelsEncodings = (): DataLabelsEncodings => ({
	x: { field: null },
	y: { field: null },
	angle: { field: null },
	hue: { field: null },
	size: { field: null },
	value: { field: null },
	geography: { field: null },
})

import type { AnnotationsConfig } from "./annotationsConfig"
import type { CaptionConfig } from "./captionConfig"
import type {
	DataTableConfig,
	DataTableNumberAlign,
	DataTablePlacement,
} from "./dataTableConfig"
import type { AccessibilityConfig } from "./accessibilityConfig"
import type {
	CanvasMargins,
	ChannelConfigs,
	DataLabelsConfig,
	LineDashPattern,
} from "./channelConfig"
import type {
	LabelsConfig,
	LegendConfig,
	LegendPadding,
	TooltipConfig,
} from "./labelsConfig"
import type {
	DerivedVariable,
	DerivedVariablesConfig,
} from "./derivedVariables"
import type { MapConfig } from "./mapConfig"
import type { PivotConfig } from "./pivot"
import type { ReshapeConfig } from "./reshape"

/** The Fields panel's "Order by" picker settings for one categorical /
 * ordinal field: what the last computed level order was computed FROM.
 *
 * This is a record of the CONTROLS, not a rule the pipeline evaluates —
 * ordering stays one-shot (the computed order is pinned into
 * `fieldLevelOrders` and never recomputed when the data changes). Keeping
 * it lets the panel come back showing the choice instead of a blank picker.
 *
 * `by: "field"` always carries `byField`. `scopeField` without `scopeLevel`
 * is the half-picked scope the panel allows (it orders across all rows) —
 * both are kept so the controls restore exactly as the user left them. */
export type FieldLevelOrderSpec = {
	by: "alphabetical" | "field"
	byField?: string
	scopeField?: string
	scopeLevel?: string
	decreasing?: boolean
}

/** The kind of data a field holds, finer than `FieldType`: quantitative
 * splits by its view-time `formatHint` into dollar / percent / plain
 * number. Templates remember formats per kind (`TemplateMeta.formatMemory`)
 * so a date-x template still formats sensibly on number-x data. */
export type DataKind =
	| "dollar"
	| "percent"
	| "number"
	| "date"
	| "category"
	| "ordinal"

/** Names one format-bearing place in a visual (see
 * `lib/templates/formatSurfaces.ts`). Grammar:
 *   `axis:x` | `axis:y` | `axis:r` | `axis:angle` | `axis:chord`
 *   `legend:<quantitative legend channel>` (hue, outlineHue, area, …)
 *   `labels:value` (single-field data labels)
 *   `labels:value:<i>` (the i-th field of multi-field data labels)
 * A plain string so stored memory tolerates surfaces added later. */
export type FormatSurfaceKey = string

/** One field the template was built against — its name, effective type,
 * data kind, and any former names (for rename-aware matching). */
export type TemplateSourceField = {
	name: string
	type: FieldType
	kind: DataKind
	sourceNames?: string[]
}

/** What makes a visual row a template: the fields it was authored against
 * (used to snap its encodings onto a new data set) and, per format
 * surface, the format string last seen for each data kind. */
export type TemplateMeta = {
	sourceFields: TemplateSourceField[]
	formatMemory: Record<FormatSurfaceKey, Partial<Record<DataKind, string>>>
}

export type Visual = {
	id: string
	name: string
	folderId: string | null // null = root level
	datasetId: string | null
	/** The dataset version this visualization drew when it was first saved.
	 * Informational/audit only — what the visual draws is `dataVersionIds` /
	 * `dataVersionId`, and iframes pin via the URL `?v=` param. May be null
	 * for visuals migrated from the pre-versioning data model when
	 * ambiguous. */
	createdAtVersionId: string | null
	/** The versions of `datasetId` this visual holds, by id, oldest entry
	 * first. Data is stored once, in the data set; each visual keeps its own
	 * list, so adding or removing data in one visual never changes another,
	 * a duplicate included. Absent = a visual saved before lists existed (or
	 * that never changed its data): it holds every version of its data set
	 * that isn't `scoped`. Read it only through `lib/visualDataVersions.ts`.
	 * Sparse, so no storage version bump (same precedent as `templateId`). */
	dataVersionIds?: string[]
	/** The entry of `dataVersionIds` this visual draws. Absent, or not an
	 * entry of its list = the last entry. Sparse, like `dataVersionIds`. */
	dataVersionId?: string
	fieldTypeOverrides: Record<string, FieldType>
	encodings: Encodings
	channelConfigs: ChannelConfigs
	labelsConfig: LabelsConfig
	/** Per-visual legend layout (position, orientation, border, hidden
	 * channels). Optional for back-compat with visuals saved before this
	 * field existed — falls back to DEFAULT_LEGEND_CONFIG on load. */
	legendConfig?: LegendConfig
	/** Per-visual tooltip config (enabled, visible fields, custom HTML/CSS).
	 * Same back-compat treatment as `legendConfig`. */
	tooltipConfig?: TooltipConfig
	/** Per-visual map config (coordinate system, projection, geography level,
	 * focus region / custom viewport, no-data fill). Optional for back-compat
	 * with visuals saved before maps existed — falls back to DEFAULT_MAP_CONFIG
	 * on load. Without this the map state (e.g. Geographic on) wouldn't persist
	 * per visual and would reset to "No map" when reopened. */
	mapConfig?: MapConfig
	/** Per-visual wide→long reshape (melt) of the bound dataset — ID columns,
	 * combined columns, and the two new column names. Applied when the view
	 * is resolved, so the stored dataset rows stay wide. Optional for
	 * back-compat with visuals saved before reshape existed — falls back to
	 * DEFAULT_RESHAPE_CONFIG on load. */
	reshapeConfig?: ReshapeConfig
	/** Per-visual derived variables — computed columns (math / combine text /
	 * if-else) applied when the view is resolved, so the stored dataset rows
	 * are never rewritten and new data versions recompute through the same
	 * definitions. Optional for back-compat with visuals saved before derived
	 * variables existed — falls back to DEFAULT_DERIVED_VARIABLES_CONFIG on
	 * load. */
	derivedVariablesConfig?: DerivedVariablesConfig
	/** Per-visual Data Labels encodings — which fields drive the label
	 * layer's x, y, hue, size, text. Optional for back-compat. */
	dataLabelsEncodings?: DataLabelsEncodings
	/** Per-visual Data Labels appearance + offsets + scale knobs. Optional
	 * for back-compat. */
	dataLabelsConfig?: DataLabelsConfig
	/** Saved-theme ID this visual was last themed under. Informational —
	 * tells the editor which entry in `themesAtom` to highlight in the
	 * "Theme" dropdown. The actual theme values that were applied are
	 * snapshotted into `channelConfigs` / `labelsConfig` at the moment
	 * the user picks the theme, so editing the saved theme later does
	 * NOT silently re-theme the visual. Absent or `null` = no recorded
	 * theme (the default theme); a stored row may carry an explicit null. */
	themeId?: string | null
	/** Per-field user-pinned ordering of categorical / ordinal levels.
	 * Maps field name → ordered list of level values. The chart pipeline
	 * (aggregateStacks, makePositionScale) consults this when present and
	 * falls back to smart-sort otherwise. Optional for back-compat with
	 * visuals saved before this feature shipped. */
	fieldLevelOrders?: Record<string, string[]>
	/** What the Fields panel's "Order by" picker was set to when each pinned
	 * order was computed, keyed by field name. Purely a memory of the
	 * controls — the ORDER itself lives in `fieldLevelOrders` and stays
	 * one-shot (never recomputed from this) — so reopening a field's
	 * chevron shows what it was ordered by and lets the user adjust one
	 * knob instead of starting over. Cleared whenever the order is changed
	 * by hand (arrows, drag, reverse, reset). Optional for back-compat with
	 * visuals saved before the picker remembered anything. */
	fieldLevelOrderSpecs?: Record<string, FieldLevelOrderSpec>
	/** The visual's column order (Fields panel / data tray drag), by name —
	 * applied last in the view chain, so it covers reshape and derived
	 * columns too. Optional: absent = the data set's own order. */
	fieldOrder?: string[]
	/** Per-visual rectangle annotations (shaded regions / highlight boxes
	 * overlaid on the plot). Optional for back-compat with visuals saved
	 * before annotations existed — falls back to DEFAULT_ANNOTATIONS_CONFIG
	 * on load. */
	annotationsConfig?: AnnotationsConfig
	/** Per-visual caption — a free-floating text box rendered below the
	 * x-axis title. Optional for back-compat with visuals saved before
	 * captions existed; falls back to DEFAULT_CAPTION_CONFIG on load. */
	captionConfig?: CaptionConfig
	/** Per-visual data table — an optional HTML table rendered under the
	 * chart (editor, in-app embed, published embed; image exports only when
	 * the Export modal's "Include data table" is checked).
	 * Optional for back-compat: absent reads as the disabled default via
	 * `migrateDataTableConfig`, so no storage version bump. */
	dataTableConfig?: DataTableConfig
	/** Per-visual screen-reader description. Optional for back-compat:
	 * absent reads as `{ description: null }` (follow the title and
	 * subtitle) via `migrateAccessibilityConfig`, so no storage version
	 * bump. */
	accessibilityConfig?: AccessibilityConfig
	thumbnail: string | null
	/** When `thumbnail` was captured (epoch ms). Stamped only by a capture
	 * that actually produced a picture — a save whose capture came back
	 * null keeps the old thumbnail AND the old stamp, so the stamp falling
	 * behind `updatedAt` (or behind the data set's latest version) is how
	 * the library knows a preview is stale and re-renders it. Absent on
	 * visuals saved before the stamp existed, which reads as "never
	 * verified". Sparse, so no storage version bump. */
	thumbnailAt?: number
	createdAt: number
	updatedAt: number
	/** Who made the save `updatedAt` records, on a server that identifies
	 * its users. Stamped by a real save only — a folder move or trash keeps
	 * the previous saver — and the server overwrites the client's claim with
	 * the requesting user. Absent in local mode and on visuals saved before
	 * accounts. Sparse, so no storage version bump. */
	updatedBy?: AppUser
	/** When the visual was moved to the Trash (epoch ms). Absent or `null`
	 * = live (a stored row may carry an explicit null; `isTrashed` is the
	 * one reading of it).
	 * A trashed visual keeps its row, thumbnail, embeds and data set until
	 * the user purges it from the Trash; the library lists only live visuals
	 * (`liveVisualsAtom`) while id lookups and reference sweeps see all of
	 * them. Sparse, so no storage version bump. */
	deletedAt?: number | null
	/** Present = this row is a TEMPLATE, not a chart: it has no data set
	 * (`datasetId` null), is never rendered as a chart, and starting a new
	 * visual from it snaps its encodings onto a data set by field kind
	 * (`lib/templates/`). Lives in the normal library folders beside
	 * visuals. Sparse, so no storage version bump (same precedent as
	 * `thumbnailAt` / `deletedAt`). */
	template?: TemplateMeta
	/** The template this visual was started from (a visual row id), so
	 * the Save menu can offer "Save changes to this template". Informational: a
	 * template since deleted or trashed just stops being offered. Sparse,
	 * so no storage version bump. */
	templateId?: string
}

export type Folder = {
	id: string
	name: string
	parentId: string | null // null = root level
	createdAt: number
	/** Hand-placed position among siblings, ascending. Absent = never
	 * hand-placed; those sort after the placed ones, alphabetically. Folders
	 * are deliberately unversioned, so this stays optional forever: an
	 * absent field reads as "unordered", exactly like every folder saved
	 * before manual ordering existed. */
	sortIndex?: number
	/** "data" = a folder of the library's Data tab: it holds data sets
	 * (`datasetIds`), not visuals, and has a tree of its own. Absent = an
	 * ordinary folder of visuals. The two kinds share this one store and
	 * never mix: `foldersAtom` reads only the visuals' folders,
	 * `dataFoldersAtom` only these. */
	kind?: "data"
	/** A data folder's members. Membership lives on the folder, not on the
	 * data set, so filing a data set never rewrites its (possibly huge)
	 * body. A data set is in at most one folder. */
	datasetIds?: string[]
	/** On the Data tab's trash folder only (`library/lib/dataTrash.ts`):
	 * trashed data set id → the folder it was in, so Restore can put it
	 * back. No entry = it was in no folder. */
	trashedFrom?: Record<string, string>
}

/** A lightweight record of an embed code the user has copied. The landing
 * page derives its rows from these: one row per instance, plus a
 * "not-yet-embedded" placeholder for Visuals with zero instances.
 *
 * Deduped per `(visualId, versionId)` — re-copying the same embed updates
 * `lastExportedAt` but does not create a duplicate. `versionId === null`
 * encodes the "Live" (always-latest) variant. */
export type EmbedInstance = {
	id: string // "ei-<ts>-<rand>"
	visualId: string
	versionId: string | null
	createdAt: number
	lastExportedAt: number
	/** Published-embed record (the 0016 contract) — set on first publish.
	 * All optional: rows from before publishing existed (whose copied
	 * app-served snippet URLs are dead) simply have no publish state.
	 * `publishId` is a UUID minted at first publish, deliberately decoupled
	 * from internal ids (published paths are public and enumeration-resistant
	 * only by id entropy). Republishing reuses it, so URLs stay stable. */
	publishId?: string
	publishedAt?: number
	publishedParts?: Array<"full" | "chart" | "legend">
	/** `image` is the linked-picture PNG; absent when that step of the
	 * publish failed (optional, so no version bump). */
	publishedUrls?: {
		full?: string
		chart?: string
		legend?: string
		/** The PNG picture (`image.png`). */
		image?: string
		/** The SVG picture (`image.svg`). */
		vector?: string
	}
	/** What the embed actually drew at publish time. For a pinned instance
	 * this equals `versionId`; for a "latest" instance it records which
	 * version "latest" resolved to — the landing page compares it against
	 * the dataset's current latest to flag a published embed as behind. */
	publishedVersionId?: string | null
}

// Named palette types — stored in the theme, selectable per chart.
export type SavedCategoricalPalette = {
	id: string
	name: string
	colors: string[]
	/** Optional per-color pattern-ink default. Same length as `colors` when
	 * present; missing entries (`undefined`/empty) fall back to the theme's
	 * global `patternInkColor`. Lets users say "this shade of blue → that
	 * shade of darker blue for the pattern overlay". */
	patternInks?: Array<string | null>
}

export type SavedLinearGradient = {
	id: string
	name: string
	low: string
	high: string
}

export type SavedDivergingGradient = {
	id: string
	name: string
	low: string
	mid: string
	high: string
}

/** User-level aesthetic theme. Applied as defaults when creating new
 * visualizations so users don't have to reconfigure every chart from scratch. */
export type Theme = {
	// Mark defaults
	defaultFill: string
	defaultRadius: number
	defaultOpacity: number
	defaultShape: number
	outlineColor: string
	outlineWidth: number
	// Font
	titleFontFamily: string
	titleFontColor: string
	titlePrimarySize: number
	titleSubtitleSize: number
	titleSecondarySize: number
	/** Theme-level bold / italic / underline defaults for title-style
	 * text (chart title, subtitle, axis titles, legend section titles).
	 * Per-visual `labelsConfig.baseFont.titles` and per-label overrides
	 * inherit these unless the user explicitly toggles them off / on. */
	titleFontBold?: boolean
	titleFontItalic?: boolean
	titleFontUnderline?: boolean
	/** Numeric title font weight. Wins over the legacy `titleFontBold` flag
	 * when set; themes saved before the Weight picker existed carry only the
	 * boolean. Doubles as the fallback for the three per-slot weights below,
	 * which refine individual title tiers when set. */
	titleFontWeight?: number
	subtitleFontWeight?: number
	/** Axis titles + facet titles (the `secondary` title tier). */
	axisTitleFontWeight?: number
	/** Legend section titles. */
	legendTitleFontWeight?: number
	/** Per-slot font families for the subtitle / axis / legend section
	 * titles. Unset falls back to the shared `titleFontFamily`. */
	subtitleFontFamily?: string
	axisTitleFontFamily?: string
	legendTitleFontFamily?: string
	/** Axis + facet title color / italic / underline. Unset falls back to
	 * the Main title's `titleFontColor` / `titleFontItalic` /
	 * `titleFontUnderline`. */
	axisTitleFontColor?: string
	axisTitleFontItalic?: boolean
	axisTitleFontUnderline?: boolean
	/** Legend section title color / size / italic / underline. Unset falls
	 * back to the Main title color / style and the Axis title size
	 * (`titleSecondarySize`). */
	legendTitleFontColor?: string
	legendTitleFontSize?: number
	legendTitleFontItalic?: boolean
	legendTitleFontUnderline?: boolean
	/** Chart-title PREFIX ("FIGURE 5.") defaults — the Labels panel's "Add
	 * prefix" run. Unset falls back to whatever the chart title renders with
	 * (Main title theme fields, or the visual's own title override), so a
	 * theme that only sets `titlePrefixFontWeight: 700` gets a bold prefix in
	 * the title's family / color / size. */
	titlePrefixFontFamily?: string
	titlePrefixFontColor?: string
	titlePrefixFontSize?: number
	titlePrefixFontWeight?: number
	titlePrefixFontItalic?: boolean
	titlePrefixFontUnderline?: boolean
	/** Default alignments for the chart title / subtitle / legend section
	 * titles. Unset = "center". Per-visual alignment edits override these. */
	titleAlignment?: "left" | "center" | "right"
	subtitleAlignment?: "left" | "center" | "right"
	legendTitleAlignment?: "left" | "center" | "right"
	/** Legend entry-label font overrides. Unset falls back to the shared
	 * text font (axis tick labels), which legend labels historically shared. */
	legendTextFontFamily?: string
	legendTextFontSize?: number
	legendTextFontWeight?: number
	legendTextColor?: string
	/** Legend entry-label italic / underline. Unset falls back to the shared
	 * text font's (`textFontItalic` / `textFontUnderline`). */
	legendTextFontItalic?: boolean
	legendTextFontUnderline?: boolean
	textFontFamily: string
	textFontSize: number
	textFontColor: string
	/** Theme-level bold / italic / underline defaults for body-style
	 * text (axis tick labels, legend swatch labels). */
	textFontBold?: boolean
	textFontItalic?: boolean
	textFontUnderline?: boolean
	/** Numeric text font weight. Wins over the legacy `textFontBold` flag
	 * when set. */
	textFontWeight?: number
	// Named palettes
	categoricalPalettes: SavedCategoricalPalette[]
	/** Discrete palettes applied when a user maps an ORDINAL field to hue.
	 *  Separate list from `categoricalPalettes` so themes can supply
	 *  sequential palettes (lighter→darker) that read as ordered rather
	 *  than as the arbitrary categories the categorical palettes target. */
	ordinalPalettes: SavedCategoricalPalette[]
	linearGradients: SavedLinearGradient[]
	divergingGradients: SavedDivergingGradient[]
	// Which palette/gradient is the default (by ID, or a preset name like "viridis")
	defaultCategoricalPaletteId: string
	/** Default ordinal palette ID. Mirrors `defaultCategoricalPaletteId`
	 *  but targets the `ordinalPalettes` list. */
	defaultOrdinalPaletteId: string
	/** Default palette used to color text labels per category. `null` means
	 * "no palette" — text falls back to the single color in `textEncodingColor`.
	 * Otherwise one of the `categoricalPalettes` IDs. */
	defaultTextPaletteId: string | null
	/** Default palette for FILLED secondary bodies that follow the Color
	 * variable — the violin / box body and the density-curve fill. Typically
	 * lighter tints of the default categorical palette, so a body reads as a
	 * pale version of its marks. Unset (absent / `null`) = those bodies use
	 * the default categorical palette. One of the `categoricalPalettes` IDs. */
	defaultFillPaletteId?: string | null
	defaultGradientPalette: string // preset name, or ID of a saved linear/diverging
	// Legacy single-palette field (kept for back-compat on load, mapped to
	// `categoricalPalettes`). The old custom gradient fields are migrated in
	// `migrateTheme` (store/atoms.ts) and no longer exist on the type.
	categoricalPalette?: string[]
	// Pattern defaults
	patternInkColor: string
	/** Tile color under a pattern on marks with no hue mapping; `null` = the
	 * mark's own fill (new visuals seed `pattern.backgroundColor` from it). */
	patternBackgroundColor: string | null
	// Gridline defaults. Count is intentionally omitted — it defaults to
	// "one gridline per axis tick" and is adjusted per-visualization only.
	// `gridlineColor` / `gridlineThickness` are the LEGACY shared fields;
	// the per-axis fields below take precedence when set so users can
	// style x, y, and r gridlines independently. Old themes that only
	// carry the shared values still render correctly via the fallback.
	// `r` is radar's radial axis (concentric rings).
	gridlineColor: string
	gridlineThickness: number
	xGridlineColor?: string
	xGridlineThickness?: number
	yGridlineColor?: string
	yGridlineThickness?: number
	rGridlineColor?: string
	rGridlineThickness?: number
	// Tickmark defaults
	tickmarkColor: string
	tickmarkThickness: number
	tickmarkLength: number
	// Axis spine defaults (the single line drawn along each axis).
	// `spineColor` / `spineThickness` are the LEGACY shared fields; the
	// per-axis fields below take precedence when set so users can style the
	// x, y, and polar spines independently. Old themes that only carry the
	// shared values still render correctly via the fallback. "Polar" is the
	// polar-family spine: radar spokes / perimeter and the chord ring arc.
	spineColor: string
	spineThickness: number
	xSpineColor?: string
	xSpineThickness?: number
	ySpineColor?: string
	ySpineThickness?: number
	polarSpineColor?: string
	polarSpineThickness?: number
	// Text encoding defaults — used as the starting point for the `text`
	// channel's font/color when a user maps a field to it. Per-chart edits
	// in the sidebar override these.
	textEncodingFontFamily: string
	textEncodingFontSize: number
	textEncodingFontWeight: number
	textEncodingColor: string
	// Data label defaults — seed the Data Labels layer's font when a chart
	// is created or re-themed. Optional: themes saved before these fields
	// existed fall back to the built-in defaults (11pt / 500 / plain).
	dataLabelsFontSize?: number
	dataLabelsFontWeight?: number
	dataLabelsFontFamily?: string
	/** Default single-color for data labels (the fallback when no palette /
	 * gradient / per-value override applies). */
	dataLabelsColor?: string
	dataLabelsItalic?: boolean
	dataLabelsUnderline?: boolean
	// Caption defaults — seed the Caption panel's text styling (font family /
	// color / size / weight / alignment) when a chart is created or re-themed.
	// All optional: an unset family / color follows the Axis text font, and
	// unset size / weight / alignment keep the built-in caption defaults
	// (13pt / 400 / left), so themes saved before these fields existed look
	// exactly as they did.
	captionFontFamily?: string
	captionFontColor?: string
	captionFontSize?: number
	captionFontWeight?: number
	captionAlignment?: "left" | "center" | "right"
	/** Caption style + box defaults. Seeded like the font fields above; unset
	 * keeps the built-in caption defaults (upright, no underline, 8px padding,
	 * transparent background, no border). */
	captionItalic?: boolean
	captionUnderline?: boolean
	captionPadding?: number
	captionBackgroundColor?: string
	captionBackgroundOpacity?: number
	captionBorderEnabled?: boolean
	captionBorderColor?: string
	captionBorderWidth?: number
	captionBorderRadius?: number
	// Annotation defaults — seed the style of NEWLY ADDED annotations (the
	// sidebar's rectangles / circles / lines / text). Existing annotations keep
	// the style they were authored with. All optional: themes saved before
	// these fields existed fall back to the built-in seed values. Fill +
	// border apply to rectangles AND circles; the `annotationText*` font
	// fields are shared by the rectangle's inner label and text annotations
	// (circles have no text); the `annotationTextBox*` fields style the box
	// behind a text annotation, which is deliberately separate so a text
	// label can default to no background while shapes default to a fill. An
	// unset border color follows the fill color (the historical seed tied
	// them together).
	annotationFillColor?: string
	annotationFillOpacity?: number
	annotationBorderColor?: string
	annotationBorderThickness?: number
	annotationBorderOpacity?: number
	annotationBorderDash?: LineDashPattern
	/** Custom SVG dasharray for the border (the dash picker's Custom choice).
	 * When set it wins over `annotationBorderDash`. */
	annotationBorderDasharray?: string | null
	annotationTextFontFamily?: string
	/** Points, like every other theme font size (converted via lib/fontUnit
	 * at render time). */
	annotationTextFontSize?: number
	annotationTextColor?: string
	annotationTextFontWeight?: number
	annotationTextAlign?: "left" | "center" | "right"
	/** Inner padding between the box edge and its text, in px — the
	 * rectangle's inner label and, for text annotations, how far the
	 * auto-sized background box extends past the text. */
	annotationTextPadding?: number
	// Text-annotation box defaults — the background drawn behind a
	// free-standing text label. Separate from the shape fill/border above so
	// a text annotation can default to "plain text, no box".
	annotationTextBoxFillColor?: string
	annotationTextBoxFillOpacity?: number
	annotationTextBoxBorderColor?: string
	annotationTextBoxBorderThickness?: number
	annotationTextBoxBorderOpacity?: number
	annotationTextBoxBorderDash?: LineDashPattern
	/** Custom SVG dasharray for the text-annotation box border — wins over
	 * `annotationTextBoxBorderDash` when set. */
	annotationTextBoxBorderDasharray?: string | null
	/** Rounded-corner radius of the text-annotation box, in px. */
	annotationTextBoxCornerRadius?: number
	annotationLineColor?: string
	annotationLineThickness?: number
	annotationLineOpacity?: number
	annotationLineDash?: LineDashPattern
	/** Custom SVG dasharray for line annotations — wins over
	 * `annotationLineDash` when set. */
	annotationLineDasharray?: string | null
	// Map defaults — seed the leader lines that connect a map's data labels
	// back to their region centroids ("Draw leader lines" in the Data Labels
	// panel). Optional: themes saved before these fields existed fall back
	// to the built-in defaults (#999999 / 1px).
	mapLeaderLineColor?: string
	mapLeaderLineThickness?: number
	/** Fill for map regions with no data (and the world backdrop), plus the
	 * ink of the optional no-data pattern. Seeded into `MapConfig`; unset
	 * keeps the built-in stone-200 / stone-400. */
	mapNoDataFill?: string
	mapNoDataPatternInk?: string
	// Distribution overlay defaults — stroke + fill used by the violin /
	// box-plot overlays when first enabled on a chart's value axis.
	distributionOverlayStroke: string
	distributionOverlayFill: string
	// Regression overlay defaults — line stroke + confidence-band fill used
	// by the scatter regression line when first enabled.
	regressionStroke: string
	regressionCiFill: string
	/** Interval defaults (Settings → Themes → Distribution, regression and
	 * intervals → Intervals): the single colors of the Interval line (error
	 * bars and their caps, a Segment's line, the Ticks, a box's or a bar's
	 * outline) and the Interval fill (a band, a bar, a box) — what they draw
	 * with nothing on Color, and what a "Vary by" falls back to, like the
	 * violin / box overlay's stroke and fill above. Read LIVE through
	 * `defaultColorSlot` (lib/colorSlotDefaults), never seeded. Optional:
	 * absent = derived from the marks' color, as before the fields existed —
	 * the line in that color, the fill in its pale version
	 * (`intervalAutoColors`). */
	intervalLineColor?: string
	intervalFillColor?: string
	/** The Interval line's thickness (px) when the chart sets none of its own
	 * (Size → Interval line; same theme section as the colors above): where
	 * it is a STROKE — error bars and their caps, a Segment's line, the
	 * Ticks — and where it OUTLINES a body — a box's strokes, a bar's
	 * outline. Two fields, because the two start apart (3 px and 1 px). A
	 * thick error bar's 2.5 × and a box median's 1.5 × scale from it, and a
	 * "Vary by" seeds every level at it. Read LIVE through
	 * `intervalLineDefaultWidth` (lib/intervals), never seeded. Optional:
	 * absent = 3 / 1, as before the fields existed. */
	intervalLineThickness?: number
	intervalOutlineThickness?: number
	// Connection-line default — initial line thickness when a connection
	// encoding is first mapped (line/area chart strokes).
	connectionThickness: number
	/** Default single color for connection lines + lollipop stems (scatter).
	 * Used as the "single color" default for the Line / Stem color slots so a
	 * freshly-added connection draws one consistent color instead of inheriting
	 * the fill/hue color. */
	connectionColor: string
	// Aesthetic-channel range defaults — used to seed each channel's
	// `{min, max}` config when the user first maps a field to it.
	lengthMin: number
	lengthMax: number
	angleMin: number
	angleMax: number
	areaMin: number
	areaMax: number
	saturationMin: number
	saturationMax: number
	brightnessMin: number
	brightnessMax: number
	/** The chart background's color and opacity (0 = transparent: the host
	 * page shows through), followed LIVE by every chart whose Aesthetics →
	 * Chart background is "Theme default" (`themeChartBackground`). A
	 * `null` color (older themes' "Transparent") reads as white at
	 * opacity 0. */
	chartBackgroundColor: string | null
	chartBackgroundOpacity: number
	/** Panel border defaults (Global aesthetics → Panel border), seeded into
	 * `ChannelConfigs.panelBorder` when a chart is created or re-themed.
	 * Unset keeps the built-in off / 1px / the theme's x-spine color. */
	panelBorderEnabled?: boolean
	panelBorderWidth?: number
	panelBorderColor?: string
	/** The legend box's background color and opacity (0 = transparent),
	 * followed LIVE by every chart whose Legend → Box → Background is
	 * "Theme default" (`themeLegendBackground`). A `null` color (older
	 * themes' "Transparent") reads as white at opacity 0. */
	legendBackgroundColor: string | null
	legendBackgroundOpacity: number
	/** Legend layout + box defaults, seeded into `LegendConfig` when a chart
	 * is created or re-themed. Unset keeps the built-in right / vertical /
	 * no border (`#e2e8f0`, 6px corners) / gradient "bar". */
	legendPosition?: LegendConfig["position"]
	legendOrientation?: LegendConfig["orientation"]
	legendShowBorder?: boolean
	legendBorderColor?: string
	legendBorderRadius?: number
	legendGradientStyle?: LegendConfig["gradientLegendStyle"]
	/** Legend box margins (Settings → Themes → Legend → Box), px, sparse per
	 * side. LIVE, not seeded: a chart's `LegendConfig.padding` stays sparse,
	 * and each side it hasn't set falls back to this, then to the automatic
	 * 12 px inside / 16 px outside (`resolveLegendPadding`). Absent = no
	 * theme default. */
	legendPadding?: LegendPadding
	/** Gradient-bar defaults. Unlike the fields above these follow the theme
	 * LIVE: the visual's `gradientBar*` entries are null until edited, and
	 * `resolveGradientBarStyle` falls back visual → theme → built-in. */
	legendGradientBarLength?: number | null
	legendGradientBarThickness?: number
	legendGradientBarRadius?: number
	legendGradientBarBorderWidth?: number
	legendGradientBarBorderColor?: string
	legendGradientBarTickLength?: number
	legendGradientBarTickThickness?: number
	legendGradientBarTickColor?: string
	legendGradientBarLabelAlign?: "left" | "center" | "right" | null
	/** Color used for length / angle / area / opacity legend swatches when
	 * they render as a STANDALONE section (no hue gradient to inherit
	 * from). Per-visual override lives in `LegendConfig.auxLegendSwatchColor`
	 * — that field's null value falls back to this theme default. */
	legendSwatchColor: string
	/** Default OUTLINE color for the area / size legend swatch (a filled
	 * circle). Per-visual override lives in `LegendConfig.auxLegendSwatchStroke`
	 * — that field's null value falls back to this theme default. Historical
	 * look is a white outline. */
	legendSwatchStroke: string
	/** The color a legend STROKE draws in when no color encoding speaks for
	 * it: the standalone Shape legend's glyph outlines, and a thickness,
	 * part or interval legend's line or outline whose color varies by
	 * another variable (`resolveLegendNeutralStroke`, lib/labelsConfig).
	 * Neutral FILLS keep `legendSwatchColor`. Per-visual overrides:
	 * `LegendConfig.shapeLegendStrokeColor` for the Shape legend,
	 * `auxLegendSwatchColor` for the others. Optional: absent = the dark
	 * #1f2937 the Shape legend has always drawn. */
	legendNeutralStroke?: string
	/** Default glyph for the discrete swatches of a legend section (color,
	 * outline color, saturation, brightness, pattern, opacity, rug):
	 * `null` = rounded rectangle, a `SHAPE_PALETTE` index = that symbol,
	 * `"line"` = a short line segment. Inert where a shape encoding keys
	 * the swatches — those glyphs ARE the encoding. Per-visual override:
	 * `LegendConfig.swatchShapes` (an absent entry follows this). */
	legendSwatchShape: LegendSwatchShape
	/** Default swatch size (px, radius-like; 5 is the historical look) for
	 * every swatch-drawing legend section, shape glyphs included. Per-visual
	 * override: `LegendConfig.swatchSizes`. */
	legendSwatchSize: number
	/** Default outline color drawn around legend swatches when
	 * `legendSwatchOutlineWidth` is above 0. `null` = automatic: sections
	 * whose swatches stand in for marks take the marks' outline color,
	 * aux-painted sections (opacity / saturation / brightness) take
	 * `legendSwatchStroke`. Per-visual override:
	 * `LegendConfig.swatchOutlineColors`. */
	legendSwatchOutlineColor: string | null
	/** Default outline width (px) around legend swatches; `0` = no outline.
	 * Per-visual override: `LegendConfig.swatchOutlineWidths`. */
	legendSwatchOutlineWidth: number
	/** Settings → Themes → Tooltips: the box every hover tooltip renders in.
	 * Per-visual overrides live in `TooltipConfig.tooltip*` (an absent entry
	 * follows the theme; `resolveTooltipBox` in labelsConfig.ts is the one
	 * chain the renderer, the sidebar, and the Custom CSS seed read). */
	/** Cap on tooltip width (px) before its text wraps. */
	tooltipMaxWidth: number
	/** Corner radius (px). */
	tooltipCornerRadius: number
	/** Outline (1px border) color. `null` = Auto: follows the light / dark UI. */
	tooltipOutlineColor: string | null
	/** Background fill. `null` = Auto: white in the light UI, dark stone in
	 * the dark UI. A set color also flips the text ink to black / white. */
	tooltipBackgroundColor: string | null
	/** Background opacity 0–1; text stays opaque. */
	tooltipBackgroundOpacity: number
	/** Drop-shadow size (px, the blur; it also sits the shadow half that far
	 * below the box). `0` = no shadow. */
	tooltipShadowSize: number
	/** Shadow color. */
	tooltipShadowColor: string
	/** Shadow opacity 0–1. */
	tooltipShadowOpacity: number
	/** Settings → Themes → Tooltips → Hover: tooltip on/off and the hover /
	 * legend-highlight look, seeded into `TooltipConfig` when a chart is
	 * created or re-themed (unlike the box above, which follows live). Unset
	 * keeps the built-in defaults (`DEFAULT_TOOLTIP_CONFIG`). */
	tooltipEnabled?: boolean
	tooltipPointsOnly?: boolean
	hoverEnabled?: boolean
	hoverLegendHighlight?: boolean
	hoverRecolor?: boolean
	hoverHighlightColor?: string
	hoverOutline?: boolean
	hoverOutlineColor?: string
	hoverOutlineWidth?: number
	hoverFade?: boolean
	hoverFadeAmount?: number
	/** Settings → Themes → Data tables: the look of the optional HTML table
	 * under the chart. Per-visual overrides live in `DataTableConfig` (a null
	 * there follows these; `resolveDataTableStyle` in dataTableConfig.ts is
	 * the one chain). */
	/** `null` = the theme's base text family (`textFontFamily`). */
	dataTableFontFamily: string | null
	/** POINTS. `null` = the theme's base text size (`textFontSize`). */
	dataTableFontSize: number | null
	/** `null` = the theme's base text weight (`textFontWeight`). */
	dataTableFontWeight: number | null
	/** `null` = the theme's base text color (`textFontColor`). */
	dataTableTextColor: string | null
	/** "Format first column like other columns". When false, the first
	 * column's body cells take the font below; each `null` = the table
	 * text's. */
	dataTableFirstColumnLikeOthers: boolean
	dataTableFirstColumnFontFamily: string | null
	dataTableFirstColumnFontSize: number | null
	dataTableFirstColumnFontWeight: number | null
	dataTableFirstColumnColor: string | null
	/** Header row fill. `null` = none (the header reads from its rule and
	 * weight alone). */
	dataTableHeaderBackground: string | null
	/** `null` = the table's text color. */
	dataTableHeaderTextColor: string | null
	/** Header row font. `null` family / size = the table text's. */
	dataTableHeaderFontFamily: string | null
	dataTableHeaderFontSize: number | null
	dataTableHeaderFontWeight: number
	/** The rule under the header row. `null` color = the row border color;
	 * width in px, 0 = no rule. */
	dataTableHeaderBorderColor: string | null
	dataTableHeaderBorderWidth: number
	/** Row rules. `null` = a soft (22%) tint of the table's text color. */
	dataTableBorderColor: string | null
	/** Alternate-row fill on/off. */
	dataTableStriped: boolean
	/** `null` = a 4% tint of the table's text color. */
	dataTableStripeColor: string | null
	/** Alignment of numeric columns. */
	dataTableNumberAlign: DataTableNumberAlign
	/** Title above the table. `null` family / size / color = the table
	 * text's. */
	dataTableTitleFontFamily: string | null
	dataTableTitleFontSize: number | null
	dataTableTitleColor: string | null
	dataTableTitleFontWeight: number
	dataTableTitleAlign: DataTableNumberAlign
	/** Caption below the table. `null` family / size / color / weight = the
	 * table text's. */
	dataTableCaptionFontFamily: string | null
	dataTableCaptionFontSize: number | null
	dataTableCaptionColor: string | null
	dataTableCaptionFontWeight: number | null
	dataTableCaptionAlign: DataTableNumberAlign
	/** Data-table behavior defaults, seeded into `DataTableConfig` when a
	 * chart is created or re-themed (the style fields above follow live).
	 * Unset keeps the built-in off / below / 10 rows / download on.
	 * `dataTableMaxRows: null` means "All" — distinct from unset. */
	dataTableEnabled?: boolean
	dataTablePlacement?: DataTablePlacement
	dataTableMaxRows?: number | null
	dataTableShowDownload?: boolean
	/** Settings → Themes → Exporting: default fixed-canvas margins (px,
	 * sparse per side — an absent side is auto). A visual with a canvas
	 * size inherits each side it hasn't set itself
	 * (`CanvasSizeConfig.margins`); see `resolveCanvasMargins`. Optional:
	 * themes saved before this field existed set no defaults. */
	exportCanvasMargins?: CanvasMargins
	/** Size (px) a visual's canvas starts at the first time "Set canvas
	 * size" is turned on (`canvasSizeToggled`). Not seeded into new charts —
	 * charts still start unsized. Absent = 1000 × 600. */
	exportCanvasWidth?: number
	exportCanvasHeight?: number
	/** Unit the theme sheet's margin + size inputs display in (px-truth
	 * stays in `exportCanvasMargins` / `exportCanvasWidth|Height`), and the
	 * unit a visual's canvas starts in when "Set canvas size" is first
	 * turned on (`canvasSizeToggled`). Absent = px. */
	exportMarginUnit?: "px" | "in"
}

/** Identity attached to a saved theme so the editor can list them, set
 * defaults, and reference them per-visual.
 *
 * `isSystem` marks the two themes bundled with the app (System Light /
 * System Dark). They can't be deleted — the bootstrap re-adds them — but
 * they ARE editable, like any other managed theme, once the administrator
 * gate has been passed.
 *
 * `managed` puts the theme in Settings → Themes' "Managed Themes" folder:
 * a shared, team-wide theme that only an administrator should change.
 * Absent means "inherit from `isSystem`", so the bundled themes are
 * managed out of the box and every theme saved before this field existed
 * stays custom. Read it through `isManagedTheme`, never bare. */
export type SavedThemeMeta = {
	id: string
	name: string
	isSystem: boolean
	managed?: boolean
}

/** A user-saveable theme combines a SavedThemeMeta with the underlying
 * `Theme` knobs. The user can have many of these. */
export type SavedTheme = SavedThemeMeta & Theme
