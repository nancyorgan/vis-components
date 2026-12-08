import {
	NARROW_LAYOUT_QUERY,
	mediaQueryMatches,
} from "../../../lib/useMediaQuery"
import { atom, type Atom, type Getter, type PrimitiveAtom, type Setter } from "jotai"
import { selectAtom } from "jotai/utils"
import {
	type AnnotationsConfig,
} from "../lib/annotationsConfig"
import { type CaptionConfig } from "../lib/captionConfig"
import { type DataTableConfig } from "../lib/dataTableConfig"
import { type ContrastAlgorithm } from "../lib/accessibilityCheck"
import { type AccessibilityConfig } from "../lib/accessibilityConfig"
import { type CanvasZoom } from "../lib/canvasZoom"
import {
	type ChannelConfigs,
	type DataLabelsConfig,
} from "../lib/channelConfig"
import {
	type LabelsConfig,
	type LegendConfig,
	type TooltipConfig,
	visibleLabels,
} from "../lib/labelsConfig"
import { type MapConfig } from "../lib/mapConfig"
import { type DerivedVariablesConfig } from "../lib/derivedVariables"
import { type ReshapeConfig } from "../lib/reshape"
import {
	loadCurrentAnnotations,
	loadCurrentCaption,
	loadCurrentChannelConfigs,
	loadCurrentDataTable,
	loadCurrentAccessibility,
	loadCurrentDataLabelsConfig,
	loadCurrentDataLabelsEncodings,
	loadCurrentDatasetId,
	loadCurrentDataVersionIds,
	loadCurrentEncodings,
	loadCurrentDerivedVariables,
	loadCurrentFieldLevelOrders,
	loadCurrentFieldLevelOrderSpecs,
	loadCurrentFieldOrder,
	loadCurrentFieldOverrides,
	loadCurrentLabels,
	loadCurrentLegend,
	loadCurrentMapConfig,
	loadCurrentReshapeConfig,
	loadCurrentTooltip,
	loadCurrentVisualId,
	loadCurrentVisualName,
	loadDatasets,
	loadDrawerHeight,
	loadEmbedInstances,
	loadContrastAlgorithm,
	loadExportSizes,
	loadInfoTipsMode,
	saveInfoTipsMode,
	watchInfoTipsMode,
	loadExportUnit,
	loadFolders,
	loadLibraryCollapsedFolders,
	loadEditorSidebarHidden,
	loadLibraryRailCollapsed,
	loadLibraryStockDataHidden,
	loadLibraryStockHidden,
	loadLibrarySidebarWidth,
	loadPreviewVersionId,
	loadSectionTints,
	loadSidebarCollapsed,
	loadSidebarWidth,
	loadTheme,
	loadThemes,
	loadUserDefaultThemeId,
	loadUserFonts,
	loadVisuals,
	mergeThumbnails,
	saveCurrentAnnotations,
	saveCurrentCaption,
	saveCurrentChannelConfigs,
	saveCurrentDataTable,
	saveCurrentAccessibility,
	saveCurrentDataLabelsConfig,
	saveCurrentDataLabelsEncodings,
	saveCurrentDatasetId,
	saveCurrentDataVersionIds,
	saveCurrentEncodings,
	saveCurrentFieldLevelOrders,
	saveCurrentFieldLevelOrderSpecs,
	saveCurrentFieldOrder,
	saveCurrentFieldOverrides,
	saveCurrentLabels,
	saveCurrentLegend,
	saveCurrentMapConfig,
	saveCurrentDerivedVariables,
	saveCurrentReshapeConfig,
	saveCurrentTooltip,
	saveCurrentVisualId,
	loadRepublishOnSaveVisuals,
	saveRepublishOnSaveVisuals,
	loadKeptPublishedPins,
	saveKeptPublishedPins,
	saveCurrentVisualName,
	saveDrawerHeight,
	saveContrastAlgorithm,
	saveExportSizes,
	saveExportUnit,
	saveLibraryCollapsedFolders,
	saveEditorSidebarHidden,
	saveLibraryRailCollapsed,
	saveLibraryStockDataHidden,
	saveLibraryStockHidden,
	watchContrastAlgorithm,
	watchLibraryCollapsedFolders,
	watchLibraryRailCollapsed,
	watchLibraryStockDataHidden,
	watchLibraryStockHidden,
	saveLibrarySidebarWidth,
	savePreviewVersionId,
	saveSectionTints,
	saveSidebarCollapsed,
	saveSidebarWidth,
	saveTheme,
	watchSectionTints,
	type ExportSize,
	type ExportUnit,
} from "../lib/storage"
import type { InfoTipsMode } from "../../../tips/infoTips"
import type { SectionTints } from "../lib/sectionTints"
import { datasetIndexFrom } from "../lib/datasetMeta"
import { resolveVersionIdFromMeta } from "../lib/resolveDatasetVersion"
import {
	visualVersionId,
	visualVersionIds,
	type DatasetVersionsRef,
} from "../lib/visualDataVersions"
import { isTemplatePending } from "../lib/templates/pending"
import { isTrashed } from "../lib/visualTrash"
import type { RebindUnmatched } from "../lib/templates/rebind"
import { idbAvailable } from "../lib/storage/idb"
import {
	overlayThemes,
	seedUserDefaultThemeId,
	stripSeedVisuals,
} from "../lib/exampleOverlay"
import type { UserFont } from "../lib/fontLibrary"
import type { DatasetDeleteOutcome, StorageContentAdapter } from "../lib/storage/adapter"
import {
	DatasetConflictError,
	DatasetGoneError,
	DatasetInUseError,
	DatasetUncheckedError,
	ServerRefusedError,
	saveOutcomesOf,
	type DatasetSaveOutcome,
	type DatasetSaveOutcomes,
} from "../lib/storage/datasetConflict"
import { getStorageAdapter } from "../lib/storage/registry"
import { StaleBuildError } from "../lib/storage/staleBuild"
import {
	LIGHT_THEME_BASE,
	SYSTEM_LIGHT_THEME,
	SYSTEM_THEMES,
	normalizeSavedThemes,
	themeOf,
} from "../lib/systemThemes"
import {
	type DataLabelsEncodings,
	type Dataset,
	type DatasetMeta,
	type EmbedInstance,
	type EncodingChannel,
	type Encodings,
	type FieldLevelOrderSpec,
	type FieldType,
	type Folder,
	type ParsedUpload,
	type SavedTheme,
	type Theme,
	type Visual,
} from "../lib/types"

/** The functional-update half of a Jotai setter — same shape Recoil's
 * `SetterOrUpdater` had, kept as a local alias so prop types read cleanly. */
export type SetterOrUpdater<T> = (update: T | ((prev: T) => T)) => void

/** Sentinel for "no write has happened in this store yet" — distinguishes the
 * pre-bootstrap state from every legitimate atom value (including null). */
const UNSET = Symbol("visComponents:unset")
type Unset = typeof UNSET

const resolveUpdate = <T>(update: T | ((prev: T) => T), prev: T): T =>
	typeof update === "function" ? (update as (prev: T) => T)(prev) : update

/** Persisted atom: the first read in a store lazily bootstraps from `load()`
 * (Jotai caches the read until the first write, so `load` runs once per
 * store), and every write saves through `save`. This mirrors the old Recoil
 * `persistEffect` — storage is read on first `get`, not at module load, so
 * tests that seed localStorage before mounting keep working.
 *
 * `watch` (optional) opts a device-local UI preference into cross-tab sync:
 * while mounted, another tab's write re-reads storage, so this tab's next
 * write starts from the current value rather than clobbering it. Never pass
 * it for draft atoms — two tabs can be editing two different visuals. */
const persistedAtom = <T>(
	load: () => T,
	save: (v: T) => void,
	watch?: (onChange: () => void) => () => void
) => {
	const base = atom<T | Unset>(UNSET)
	if (watch) base.onMount = (setSelf) => watch(() => setSelf(load()))
	return atom(
		(get) => {
			const v = get(base)
			return v === UNSET ? load() : v
		},
		(get, set, update: T | ((prev: T) => T)) => {
			const raw = get(base)
			const next = resolveUpdate(update, raw === UNSET ? load() : raw)
			set(base, next)
			save(next)
		}
	)
}

/** Content atom: persisted through the swappable `StorageContentAdapter`
 * rather than a fixed storage function, so a hosted build can back it with a
 * server (see lib/storage/adapter.ts).
 *  - `bootstrap` is the SYNCHRONOUS first-paint read from the local cache —
 *    identical to `persistedAtom`'s `load`, so first render stays instant and
 *    tests that seed localStorage keep working.
 *  - Writes go through `save(adapter, next)`. The local adapter writes
 *    synchronously, so write timing is unchanged.
 *  - `onMount` fetches the authoritative copy via `remoteLoad` ONLY when the
 *    adapter reports `remoteLoad` (a backend). The default local adapter skips
 *    it, so behaviour is byte-identical to the pre-adapter build. The
 *    `touched` guard (mirroring `datasetsAtom`) prevents an in-flight load
 *    from clobbering a write the user made first. */
const contentAtomParts = <T>(
	bootstrap: () => T,
	remoteLoad: (adapter: StorageContentAdapter) => Promise<T>,
	save: (adapter: StorageContentAdapter, value: T) => Promise<void>
) => {
	const base = atom<{ value: T | Unset; touched: boolean; fromStore: boolean }>({
		value: UNSET,
		touched: false,
		fromStore: false,
	})
	base.onMount = (setSelf) => {
		const adapter = getStorageAdapter()
		if (!adapter.capabilities.remoteLoad) return
		void remoteLoad(adapter).then((value) => {
			setSelf((prev) => (prev.touched ? prev : { ...prev, value, fromStore: true }))
		})
	}
	const content = atom(
		(get) => {
			const s = get(base)
			return s.value === UNSET ? bootstrap() : s.value
		},
		(get, set, update: T | ((prev: T) => T)) => {
			const s = get(base)
			const next = resolveUpdate(
				update,
				s.value === UNSET ? bootstrap() : s.value
			)
			set(base, { ...s, value: next, touched: true })
			// Returned, not awaited: callers that care whether the write landed
			// (a bundle import reporting success) await the `set`; everyone else
			// ignores it, exactly as before.
			return save(getStorageAdapter(), next)
		}
	)
	/** True once what `content` holds came from the store: browser-local
	 *  from the first read; on a server, once the load landed before any
	 *  write (a write first keeps the bootstrap, and this stays false). */
	const readFromStore = atom(
		(get) => get(base).fromStore || !getStorageAdapter().capabilities.remoteLoad
	)
	return { content, readFromStore }
}

const contentAtom = <T>(
	bootstrap: () => T,
	remoteLoad: (adapter: StorageContentAdapter) => Promise<T>,
	save: (adapter: StorageContentAdapter, value: T) => Promise<void>
) => contentAtomParts(bootstrap, remoteLoad, save).content

/** Visuals persist to localStorage, but their thumbnails live in IndexedDB
 * (inline PNG data URLs are what used to blow the shared ~5MB quota and get
 * previews stripped). The base atom's `onMount`:
 *  1. Leaves the synchronous bootstrap to the lazy first read, so the first
 *     render is instant — thumbnail-less on post-migration stores, inline on
 *     legacy.
 *  2. Asynchronously merges thumbnails in from IndexedDB. Unlike the datasets
 *     atom, no userTouched guard: the merge only fills entries that are
 *     currently null, so it can't clobber a save that raced ahead of it.
 *  3. One-time migration: a bootstrap that still carries inline thumbnails
 *     (pre-IndexedDB) is re-saved once, which strips the localStorage copy
 *     and seeds the IndexedDB side-table. */
/** Resolved once the thumbnails have landed — merged from the IndexedDB
 *  side-table in local mode, delivered inline with the visuals in server
 *  mode, or (no IndexedDB at all) never coming. Until then every local-mode
 *  visual reads `thumbnail: null`, which the library's automatic preview
 *  refresh would otherwise take for "every preview is missing" and set about
 *  re-rendering. A failed side-table read leaves it pending on purpose: the
 *  previews exist, this session just can't see them. */
let markThumbnailsHydrated: () => void = () => {}
const thumbnailsHydrated = new Promise<void>((resolve) => {
	markThumbnailsHydrated = resolve
})

const visualsListAtom = atom<Visual[] | Unset>(UNSET)
/** True once the server's visuals list has landed in this store. */
const visualsFromStoreAtom = atom(false)
/** The visuals list, with the load's own write marking it as the store's. */
const visualsBaseAtom = atom(
	(get) => get(visualsListAtom),
	(
		_get,
		set,
		update: Visual[] | Unset | ((prev: Visual[] | Unset) => Visual[] | Unset),
		fromStore = false
	) => {
		set(visualsListAtom, update)
		if (fromStore) set(visualsFromStoreAtom, true)
	}
)
visualsBaseAtom.onMount = (setSelf) => {
	const adapter = getStorageAdapter()
	// Hosted build: the backend is authoritative and carries thumbnails inline,
	// so skip the local IndexedDB merge and load straight from the adapter.
	if (adapter.capabilities.remoteLoad) {
		void adapter
			.loadVisuals()
			.then((visuals) => {
				setSelf(() => visuals, true)
				markThumbnailsHydrated()
			})
			.catch((error) => {
				// eslint-disable-next-line no-console
				console.error("[vis-components] visuals failed to load:", error)
				// Settle on the bootstrap rather than staying UNSET forever:
				// `visualsHydratedAtom` gates the deep-link not-found redirect,
				// and a permanently un-hydrated list would leave that page stuck.
				setSelf((prev) => (prev === UNSET ? loadVisuals() : prev))
			})
		return
	}
	if (!idbAvailable()) {
		markThumbnailsHydrated()
		return
	}
	const boot = loadVisuals()
	// Ephemeral seed examples always carry their thumbnail inline (it's served
	// from the bundle, never from the side-table), so they must not be read as
	// the legacy pre-IndexedDB shape — that would fire the migration re-save on
	// every single boot.
	const legacyInline = stripSeedVisuals(boot).some((v) => v.thumbnail !== null)
	void adapter.loadThumbnails().then((thumbnails) => {
		let merged: Visual[] = boot
		setSelf((prev) => {
			merged = mergeThumbnails(prev === UNSET ? boot : prev, thumbnails)
			return merged
		})
		// Writing the base atom directly bypasses the saving write above, so
		// trigger the migration save explicitly. Only needed once — afterwards
		// the localStorage blob never carries inline thumbnails again.
		if (legacyInline) void adapter.saveVisuals(merged)
		markThumbnailsHydrated()
	})
}

const thumbnailsHydratedBaseAtom = atom(false)
thumbnailsHydratedBaseAtom.onMount = (setSelf) => {
	void thumbnailsHydrated.then(() => {
		setSelf(true)
	})
}

/** True once a visual's `thumbnail: null` really means "no preview" (see
 *  `thumbnailsHydrated`). Reading it also subscribes `visualsBaseAtom`, whose
 *  mount is what loads the thumbnails in the first place. */
export const thumbnailsHydratedAtom = atom((get) => {
	get(visualsBaseAtom)
	return get(thumbnailsHydratedBaseAtom)
})

export const visualsAtom = atom(
	(get) => {
		const v = get(visualsBaseAtom)
		return v === UNSET ? loadVisuals() : v
	},
	(get, set, update: Visual[] | ((prev: Visual[]) => Visual[])) => {
		const raw = get(visualsBaseAtom)
		const next = resolveUpdate(update, raw === UNSET ? loadVisuals() : raw)
		set(visualsBaseAtom, next)
		// Returned so a caller that must know the write landed can await it
		// (see `contentAtom`); ordinary callers ignore it.
		return getStorageAdapter().saveVisuals(next)
	}
)

/** Put a copy of one visual that the storage adapter just read from the
 * store (`StorageContentAdapter.refreshVisual`) into the list WITHOUT a
 * save: it is what the store holds, and the adapter has already taken it as
 * its diff baseline. Replaces by id only while the in-memory row is still
 * `replaces` — a row changed in the meantime is newer than the read. */
export const adoptStoredVisualAtom = atom(
	null,
	(get, set, { replaces, visual }: { replaces: Visual; visual: Visual }) => {
		const raw = get(visualsBaseAtom)
		const prev = raw === UNSET ? loadVisuals() : raw
		if (!prev.includes(replaces)) return false
		set(
			visualsBaseAtom,
			prev.map((v) => (v === replaces ? visual : v))
		)
		return true
	}
)

/** True once the visuals list is authoritative. Local mode bootstraps
 * synchronously from localStorage, so it is hydrated from the first read.
 * Server mode starts UNSET and fills in when the base atom's `onMount`
 * fetch resolves — until then `visualsAtom` reads as an empty list that
 * says nothing about what exists. Anything that treats "id not in the
 * list" as "no such visual" (deep links, embeds) must wait for this, or a
 * cold server-mode load of /editor/$visualId bounces to the library
 * before the fetch lands. Reading this atom also subscribes
 * `visualsBaseAtom`, which is what kicks off that fetch. */
export const visualsHydratedAtom = atom((get) => {
	const v = get(visualsBaseAtom)
	return v !== UNSET || !getStorageAdapter().capabilities.remoteLoad
})

/** True once the visuals list is what the store holds: browser-local from
 * the first read; on a server, once its list has landed. Stricter than
 * `visualsHydratedAtom`, which is also true when the server's list could
 * not be read and the list fell back to this browser's copy: anything that
 * reads "no visual has this id" as "no such visual exists" anywhere (a
 * published link whose visual is gone) must wait for this. */
export const visualsReadFromStoreAtom = atom((get) => {
	get(visualsBaseAtom)
	return get(visualsFromStoreAtom) || !getStorageAdapter().capabilities.remoteLoad
})

/** The visuals the user sees: everything not in the Trash. Every listing
 * (library grid/table, folder tree, filters, name-collision checks, bundle
 * export) reads this. Id lookups, reference sweeps and writes stay on
 * `visualsAtom`, which holds trashed visuals too — a trashed visual still
 * owns its data set and embeds until it is purged. */
export const liveVisualsAtom = atom((get) =>
	get(visualsAtom).filter((v) => !isTrashed(v))
)

/** What the Trash panel lists, newest deletion first. */
export const trashedVisualsAtom = atom((get) =>
	get(visualsAtom)
		.filter((v) => isTrashed(v))
		.sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
)

/** Every stored folder, of both kinds. Nothing outside this file reads it:
 * the library's two trees each see their own kind through the views below. */
const allFoldersAtom = contentAtom<Folder[]>(
	loadFolders,
	(adapter) => adapter.loadFolders(),
	(adapter, folders) => adapter.saveFolders(folders)
)

/** One kind's folders as a list of its own: reads filter the shared store,
 * writes replace that kind's folders and leave the other kind's alone. The
 * write hands back the store's save promise, like any content atom. */
const foldersOfKind = (mine: (folder: Folder) => boolean) =>
	atom(
		(get) => get(allFoldersAtom).filter(mine),
		(get, set, update: Folder[] | ((prev: Folder[]) => Folder[])) => {
			const all = get(allFoldersAtom)
			const next = resolveUpdate(update, all.filter(mine))
			return set(allFoldersAtom, [
				...next,
				...all.filter((f) => !mine(f) && !next.some((n) => n.id === f.id)),
			])
		}
	)

/** The folders visuals and templates are filed in. */
export const foldersAtom = foldersOfKind((f) => f.kind !== "data")

/** The folders of the library's Data tab: named by the user, holding data
 * sets (`Folder.datasetIds`). A separate tree from the visuals' folders. */
export const dataFoldersAtom = foldersOfKind((f) => f.kind === "data")

/** Datasets are split in two, because a library's row data can run to
 * hundreds of megabytes and almost nothing needs it.
 *
 *  - `datasetIndexAtom` — row-free metadata for EVERY dataset. This is what
 *    boots, and it is the authoritative list of which datasets exist. The
 *    library grid, the header, sort/filter, and the version badge read only
 *    this.
 *  - `loadedDatasetsAtom` — the bodies actually pulled into memory so far,
 *    which is normally just the one a visualization is drawing. NOT the whole
 *    store: never infer "this dataset was deleted" from its absence here.
 *
 * Deletion is therefore explicit (`deleteDatasetsAtom`) rather than implied
 * by a dataset missing from a whole-map save. With lazy bodies, an implicit
 * whole-collection diff would read every un-loaded dataset as deleted and
 * destroy the library on the next save. */
/** Synchronous localStorage bootstrap of the legacy dataset blob (plus the
 * ephemeral seed overlay). Cached per store — `loadDatasets()` parses the
 * whole blob and builds a fresh object every call, so reading it from atom
 * getters directly would re-parse on every recompute and hand consumers an
 * unstable identity. One-shot per store is exactly right: the blob is
 * read-only after the one-time split, and in-session writes flow through
 * `loadedDatasetsBaseAtom`, which wins in every merge below.
 *
 * Empty in server mode: there the server is the store, and nothing ever
 * clears a leftover browser-local blob on the same origin (dual-mode dev,
 * or history predating the IndexedDB move) — merging it resurrected ghost
 * datasets in every read, and the first save then uploaded them to the
 * server. The ephemeral seed overlay is browser-local-only too, so nothing
 * legitimate is lost by skipping the read. */
const bootDatasetsAtom = atom(() =>
	getStorageAdapter().capabilities.remoteLoad ? {} : loadDatasets()
)

const datasetIndexBaseAtom = atom<{
	value: Record<string, DatasetMeta> | Unset
	touched: boolean
	/** True once the authoritative async index read has resolved (or was
	 * never needed — sync environments). Until then, an id missing from the
	 * index means "unknown yet", NOT "not split" or "deleted", and nothing
	 * may act on its absence. */
	ready: boolean
}>({ value: UNSET, touched: false, ready: false })
datasetIndexBaseAtom.onMount = (setSelf) => {
	const adapter = getStorageAdapter()
	// No async source to wait for (SSR / happy-dom tests without a remote
	// adapter): the synchronous bootstrap IS the store, so the index is ready
	// immediately.
	if (!adapter.capabilities.remoteLoad && !idbAvailable()) {
		setSelf((prev) => (prev.ready ? prev : { ...prev, ready: true }))
		return
	}
	void adapter
		.loadDatasetIndex()
		.then((index) => {
			setSelf((prev) =>
				prev.touched ? { ...prev, ready: true } : { ...prev, value: index, ready: true }
			)
		})
		.catch((error) => {
			// eslint-disable-next-line no-console
			console.error("[vis-components] dataset index failed to load:", error)
			// Ready-with-bootstrap beats waiting forever: the ensure path may
			// fall back to whole-body reads, which is slow but correct.
			setSelf((prev) => ({ ...prev, ready: true }))
		})
}

/** True once the dataset index is authoritative. The ensure path refuses to
 * fetch anything before this: acting on a not-yet-loaded index is what used
 * to download the entire upload history on every cold open. */
export const datasetIndexReadyAtom = atom((get) => get(datasetIndexBaseAtom).ready)

/** Dataset bodies held in memory. Written by the upload/version flows and
 * filled in by `ensureDatasetLoadedAtom`; every write persists. Upsert-only —
 * removing an id here just drops it from the cache, it does not delete
 * anything. */
const loadedDatasetsBaseAtom = atom<Record<string, Dataset>>({})

/** Ids deleted this session that the read-only bootstrap blob still contains.
 * `bootDatasetsAtom` is a cached derived read with no setter, so deletion
 * records a tombstone here instead; every boot merge filters through them.
 * Without this, a deleted dataset resurfaced in the next merged read and the
 * next functional write copied it back into the base map and re-persisted it
 * — the explicit deletion silently undone. */
const deletedBootIdsAtom = atom<ReadonlySet<string>>(new Set<string>())

/** The bootstrap blob minus this session's deletions. */
const liveBootDatasetsAtom = atom((get) => {
	const boot = get(bootDatasetsAtom)
	const deleted = get(deletedBootIdsAtom)
	if (deleted.size === 0 || Object.keys(boot).length === 0) return boot
	return Object.fromEntries(
		Object.entries(boot).filter(([id]) => !deleted.has(id))
	)
})

export const datasetIndexAtom = atom(
	(get) => {
		const s = get(datasetIndexBaseAtom)
		const stored =
			s.value === UNSET ? datasetIndexFrom(get(liveBootDatasetsAtom)) : s.value
		// A body in memory is by definition a dataset that exists, and its
		// metadata is fresher than anything stored — an in-flight upload is
		// visible in the library before its write lands. Deriving rather than
		// mirroring on write also means the two can never disagree.
		const loaded = get(loadedDatasetsBaseAtom)
		return Object.keys(loaded).length === 0
			? stored
			: { ...stored, ...datasetIndexFrom(loaded) }
	},
	(
		get,
		set,
		update:
			| Record<string, DatasetMeta>
			| ((prev: Record<string, DatasetMeta>) => Record<string, DatasetMeta>)
	) => {
		const s = get(datasetIndexBaseAtom)
		const next = resolveUpdate(
			update,
			s.value === UNSET ? datasetIndexFrom(get(liveBootDatasetsAtom)) : s.value
		)
		set(datasetIndexBaseAtom, { ...s, value: next, touched: true })
	}
)

export const loadedDatasetsAtom = atom(
	(get) => {
		const loaded = get(loadedDatasetsBaseAtom)
		// Synchronous fallback to the localStorage copy, mirroring every other
		// persisted atom. Covers environments with no IndexedDB to lazily load
		// FROM — SSR, the happy-dom tests, privacy modes — and a store that
		// hasn't been split into per-dataset keys yet. Lazily-loaded bodies win.
		const boot = get(liveBootDatasetsAtom)
		return Object.keys(boot).length === 0 ? loaded : { ...boot, ...loaded }
	},
	(
		get,
		set,
		update:
			| Record<string, Dataset>
			| ((prev: Record<string, Dataset>) => Record<string, Dataset>)
	): Promise<void> => {
		// prev must be the same merged value the getter reports — resolving
		// against the bare base atom would hand functional updates an empty
		// record in bootstrap-only environments and silently drop datasets.
		// Reading our own atom guarantees the two can never drift.
		const prev = get(loadedDatasetsAtom)
		const next = resolveUpdate(update, prev)
		set(loadedDatasetsBaseAtom, next)
		// Returned so a caller that must know the write landed can await it
		// (see `contentAtom`); ordinary callers ignore it. `prev` tells the
		// store which copy each changed data set was changed from.
		return getStorageAdapter().saveDatasets(next, prev)
	}
)

/** The full body of one dataset: from memory when this session already holds
 * it, else fetched from the adapter. Read-only — the caller decides what (if
 * anything) to write back. The ONE way to get a body outside the ensure/render
 * path; hand-rolled copies of this lookup drifted into divergent error and
 * concurrency rules. Throws when the store cannot answer. */
export const getDatasetBody = (
	get: Getter,
	id: string
): Promise<Dataset | null> => {
	const inMemory = get(loadedDatasetsAtom)[id]
	return inMemory ? Promise.resolve(inMemory) : getStorageAdapter().loadDataset(id)
}

/** A change to one data set's body. It may be run AGAIN, on a newer copy of
 * the data set than the first time: when the server refuses the save because
 * someone else saved the data set meanwhile, the change is made anew on what
 * the server holds (see `mutateDatasetBodyAtom`). So it must work from the
 * data set it is handed, never from one read earlier, and a version it adds
 * must get the same id on every run — mint ids outside it, or remember them
 * across runs. The copy it is handed the second time may ALREADY hold what
 * it added the first time (a save can be refused after its body was stored);
 * `applyDatasetChange` is what keeps that from being stored twice. */
export type DatasetMutation = (d: Dataset) => Dataset

/** Run one change on a data set — the ONE place a `DatasetMutation` is
 * called. A version id the result lists more than once is kept once, at its
 * first place: that is a change being made again on a copy that already
 * holds the version it adds, and a version is stored once. (The server
 * refuses metadata that lists an id twice, so a path that skipped this
 * would fail loudly rather than store the repeat.) */
export const applyDatasetChange = (d: Dataset, change: DatasetMutation): Dataset => {
	const next = change(d)
	const seen = new Set<string>()
	const versions = next.versions.filter((v) => {
		if (seen.has(v.id)) return false
		seen.add(v.id)
		return true
	})
	return versions.length === next.versions.length ? next : { ...next, versions }
}

/** A promise settled from outside: what a caller waiting on one change
 * follows. */
type Outcome = {
	promise: Promise<void>
	resolve: () => void
	reject: (error: unknown) => void
}

const newOutcome = (): Outcome => {
	let resolve: () => void = () => undefined
	let reject: (error: unknown) => void = () => undefined
	const promise = new Promise<void>((res, rej) => {
		resolve = res
		reject = rej
	})
	// Followed by callers that ask; never an unhandled rejection otherwise.
	promise.catch(() => undefined)
	return { promise, resolve, reject }
}

/** One change made in memory whose save has not landed. */
type UnsavedChange = {
	change: DatasetMutation
	/** Every version id the change took out, on any of its runs: what a
	 * store's refusal to delete data in use (`DatasetInUseError`) is matched
	 * against, so only the change that removes a refused version is taken
	 * back. */
	removes: Set<string>
	/** Resolved when the change is stored; rejected when it is not going to
	 * be. A change whose save failed stays in memory, unsaved and flagged,
	 * and a later save can still store it: it then gets a fresh outcome for
	 * whoever waits next (the user's "Try again"). */
	outcome: Outcome
}

const unsavedChange = (change: DatasetMutation): UnsavedChange => ({
	change,
	removes: new Set(),
	outcome: newOutcome(),
})

/** `applyDatasetChange`, noting which versions the change took out. */
const applyUnsavedChange = (d: Dataset, unsaved: UnsavedChange): Dataset => {
	const next = applyDatasetChange(d, unsaved.change)
	const kept = new Set(next.versions.map((v) => v.id))
	for (const v of d.versions) if (!kept.has(v.id)) unsaved.removes.add(v.id)
	return next
}

/** Why a save failed, as far as this tab can tell: the server could not be
 * reached (`unreachable`), it answered with an error (`refused`), this
 * build is behind the server's and may not write until the page reloads
 * (`stale`; `StaleBuildBanner` says so), or none of those (`unknown`). */
export type DatasetSaveFailure = "unreachable" | "refused" | "stale" | "unknown"

export const datasetSaveFailureOf = (error: unknown): DatasetSaveFailure => {
	if (error instanceof StaleBuildError) return "stale"
	if (error instanceof ServerRefusedError) return "refused"
	// What `fetch` rejects with when no answer came back at all.
	if (error instanceof TypeError) return "unreachable"
	return "unknown"
}

/** A change to a data set this session could not get saved.
 *  - `conflict`: other people kept saving the data set and this session's
 *    change could not be made on their copy in time.
 *  - `error`: the save, or the read before a catch-up, failed (`reason`).
 *    `bodyStored` when the change itself is stored (its body landed) and
 *    only a later step of the save failed: a reload then keeps it.
 *  - `deleted`: someone else deleted the data set, so the change was
 *    dropped and the data set left this tab; `name` is what it was called. */
export type DatasetSaveProblem =
	| { kind: "conflict" }
	| { kind: "error"; reason: DatasetSaveFailure; bodyStored?: boolean }
	| { kind: "deleted"; name: string }

/** Data sets holding a change that is in this session's memory but NOT
 * saved, by id, and data sets whose change was dropped because someone else
 * deleted them. Shown to the user (`DatasetSaveBanner`), because the chart
 * on screen draws the unsaved data and a reload would lose it. An entry is
 * dropped when a later save of that data set lands, when a catch-up leaves
 * memory holding the store's copy with nothing to make again, when the data
 * set is deleted from this tab, and (`deleted`) when the user dismisses it. */
export const datasetSaveProblemsAtom = atom<Readonly<Record<string, DatasetSaveProblem>>>({})

/** The banner's Dismiss: forget the `deleted` entries, which nothing can
 * retry. */
export const dismissDeletedDatasetProblemsAtom = atom(null, (_get, set) => {
	set(datasetSaveProblemsAtom, (prev) =>
		Object.values(prev).some((p) => p.kind === "deleted")
			? Object.fromEntries(Object.entries(prev).filter(([, p]) => p.kind !== "deleted"))
			: prev
	)
})

const setDatasetSaveProblem = (
	set: Setter,
	id: string,
	problem: DatasetSaveProblem | null
): void => {
	set(datasetSaveProblemsAtom, (prev) => {
		if (problem === null) {
			if (!(id in prev)) return prev
			const { [id]: _gone, ...rest } = prev
			return rest
		}
		return { ...prev, [id]: problem }
	})
}

/** One data set's changes on a shared store. */
type DatasetChanges = {
	/** The end of the queue of turns (`inDatasetTurn`). Never rejects. */
	tail: Promise<void>
	/** The changes made in memory whose save has not landed, oldest first:
	 * what a catch-up makes again on the server's copy. A change leaves
	 * this list once a copy holding it is stored, or once that copy's body
	 * landed (the rest of that save is the adapter's to finish). The copy
	 * in memory always holds every one of them. */
	unsaved: UnsavedChange[]
	/** Counts catch-ups. A save refused in an earlier round was already
	 * answered by the catch-up that followed it. */
	round: number
	/** Catch-ups since the user's last change that ended refused again. */
	refusals: number
	/** A data set this tab created (`addNewDatasetsAtom`) that no answer has
	 * shown to be stored yet. Only a guess: a first save whose answer never
	 * came may have landed, and someone else may store the same id (a
	 * bundle imported in two tabs). While it holds, trying again means
	 * saving the copy again. Any answer that shows the data set stored — a
	 * save landing, a refusal (428, 412, 423), a body stored before a later
	 * step failed — ends it, and from then on a refusal is caught up like
	 * any other: the server's copy is read and the unsaved changes are made
	 * again on it. */
	unstored: boolean
}

/** Per store, by data set id. A holder, not state: nothing renders from it. */
const datasetChangesAtom = atom(() => new Map<string, DatasetChanges>())

const datasetChangesFor = (get: Getter, id: string): DatasetChanges => {
	const all = get(datasetChangesAtom)
	let changes = all.get(id)
	if (!changes) {
		changes = { tail: Promise.resolve(), unsaved: [], round: 0, refusals: 0, unstored: false }
		all.set(id, changes)
	}
	return changes
}

/** `stored` are in the store now: no longer unsaved, and whoever waits on
 * them hears so. */
const changesStored = (changes: DatasetChanges, stored: readonly UnsavedChange[]): void => {
	if (stored.length === 0) return
	const done = new Set(stored)
	changes.unsaved = changes.unsaved.filter((c) => !done.has(c))
	for (const c of stored) c.outcome.resolve()
}

/** `failed` are not going to be stored by the save that carried them. They
 * stay in memory, unsaved; whoever waits on them hears now, and whoever
 * waits next waits on a later save. */
const changesFailed = (failed: readonly UnsavedChange[], error: unknown): void => {
	for (const c of failed) {
		c.outcome.reject(error)
		c.outcome = newOutcome()
	}
}

/** Run `work` after every earlier turn of this data set. A turn is short —
 * read what the server holds, change the copy in memory, START the save —
 * and never waits for an upload, so changes still apply at once; what turns
 * rule out is a change being made on a copy that a catch-up is replacing. */
const inDatasetTurn = <T>(
	changes: DatasetChanges,
	work: () => Promise<T>
): Promise<T> => {
	const run = changes.tail.then(work)
	changes.tail = run.then(
		() => undefined,
		() => undefined
	)
	return run
}

/** How many times in a row a change is made again after a refused save
 * before giving up. Each one means somebody else saved the same data set in
 * the seconds between this session's read and its write. */
const MAX_DATASET_CATCH_UPS = 3

/** Each data set's catch-up round as of now. One save sends every data set
 * in memory that is not stored, so its answer can concern several; each is
 * judged against its own round at the time the save was asked for. */
const roundsNow = (get: Getter): ReadonlyMap<string, number> =>
	new Map([...get(datasetChangesAtom)].map(([other, c]) => [other, c.round] as const))

/** Each data set's unsaved changes as of now: what a save asked for now
 *  carries of each, since the copy in memory holds every one of them. A
 *  change made later is not this save's, whatever its answer says. */
const unsavedNow = (get: Getter): ReadonlyMap<string, readonly UnsavedChange[]> =>
	new Map([...get(datasetChangesAtom)].map(([other, c]) => [other, [...c.unsaved]] as const))

/** Every data set this session holds a change to (or has flagged) whose copy
 * in memory is now stored whole (`isDatasetSaved`: it is the stored body,
 * and no part of its save is left to write): its unsaved changes are
 * stored, because memory holds every one of them (each change is made on
 * memory, and a read that replaces memory has them made again on the copy
 * read, `mutateDatasetBodyAtom`, `catchUpDataset`), and its flag goes.
 * Every save sends each copy in memory that is not stored (`saveDatasets`),
 * so a copy whose own save failed can land on a later save of another data
 * set; this is where that is noticed. */
const settleStoredDatasets = (get: Getter, set: Setter): void => {
	const adapter = getStorageAdapter()
	if (!adapter.isDatasetSaved) return
	const memory = get(loadedDatasetsAtom)
	const problems = get(datasetSaveProblemsAtom)
	const ids = new Set([...get(datasetChangesAtom).keys(), ...Object.keys(problems)])
	for (const id of ids) {
		const held = memory[id]
		if (!held || !adapter.isDatasetSaved(held)) continue
		const changes = datasetChangesFor(get, id)
		changesStored(changes, [...changes.unsaved])
		changes.unstored = false
		changes.refusals = 0
		if (problems[id]?.kind !== "deleted") setDatasetSaveProblem(set, id, null)
	}
}

/** The answers a rejected save gives when the adapter attached none: the
 * error is taken as the answer for `ids`. */
const fallbackOutcomes = (ids: readonly string[], error: unknown): DatasetSaveOutcomes => {
	if (error instanceof DatasetConflictError) {
		return Object.fromEntries(error.datasetIds.map((id) => [id, { kind: "conflict" } as const]))
	}
	const outcome: DatasetSaveOutcome =
		error instanceof DatasetInUseError
			? {
					kind: "in-use",
					versionIds: error.versionIds,
					...(error instanceof DatasetUncheckedError ? { unchecked: true } : {}),
				}
			: { kind: "failed", error, bodyStored: false }
	return Object.fromEntries(ids.map((id) => [id, outcome]))
}

/** What follows one data set's answer to a save. `carried` is the
 * changes of this data set the copy that save sent held: every one unsaved
 * when the save was asked for. */
const followDatasetOutcome = async (
	get: Getter,
	set: Setter,
	id: string,
	outcome: DatasetSaveOutcome,
	round: number,
	carried: readonly UnsavedChange[]
): Promise<void> => {
	const changes = datasetChangesFor(get, id)
	const stillUnsaved = (): UnsavedChange[] => carried.filter((c) => changes.unsaved.includes(c))
	// Every answer but a failure before any body landed shows the data set
	// is stored: a refusal of a save that named no copy (428) means someone
	// stored it, maybe this tab on a try whose answer was lost. From here a
	// refusal is caught up by reading the server's copy, never by sending
	// this one again.
	if (outcome.kind !== "failed" || outcome.bodyStored) changes.unstored = false
	// The body of the copy this save sent landed, and something after it
	// did not: every change that copy held is stored. None is made again —
	// made on a later copy (someone else's save, made from this body), it
	// would undo what they changed since. What is left is the save's rows
	// and metadata, which the adapter finishes when the stored body is
	// still this one, and which a later save wrote when it is not.
	const landed =
		(outcome.kind === "failed" || outcome.kind === "conflict") && outcome.bodyStored === true
	switch (outcome.kind) {
		case "stored":
			return
		case "conflict":
			if (landed) changesStored(changes, stillUnsaved())
			void catchUpDataset(get, set, id, round).catch(() => undefined)
			return
		case "in-use": {
			// Take back only what was refused. With no version named, any
			// removal this save carried may be the one.
			const refused = new Set(outcome.versionIds)
			const dropped = stillUnsaved().filter((c) =>
				refused.size === 0
					? c.removes.size > 0
					: [...c.removes].some((versionId) => refused.has(versionId))
			)
			changes.unsaved = changes.unsaved.filter((c) => !dropped.includes(c))
			void catchUpDataset(get, set, id, round, { undo: true }).catch(() => undefined)
			// Their callers hear once memory is the store's copy again with
			// the rest made on it: after that catch-up's turn. (The queue of
			// turns never rejects, and no turn waits on a save.)
			await changes.tail
			const error = outcome.unchecked
				? new DatasetUncheckedError(undefined, outcome.versionIds)
				: new DatasetInUseError(undefined, outcome.versionIds)
			for (const c of dropped) c.outcome.reject(error)
			return
		}
		case "failed":
			// eslint-disable-next-line no-console
			console.error(`[vis-components] data set ${id} failed to save:`, outcome.error)
			setDatasetSaveProblem(set, id, {
				kind: "error",
				reason: datasetSaveFailureOf(outcome.error),
				...(outcome.bodyStored ? { bodyStored: true } : {}),
			})
			if (landed) changesStored(changes, stillUnsaved())
			else changesFailed(stillUnsaved(), outcome.error)
			return
	}
}

/** Follow a save of `loadedDatasetsAtom` to its end: every data set it
 * answered for gets its own follow-up (`followDatasetOutcome`), so a
 * refusal or failure of one never leaves another's callers waiting or its
 * failure unshown. `own` is the data set whose change asked for the save. */
const followDatasetSave = (
	get: Getter,
	set: Setter,
	saving: Promise<void>,
	rounds: ReadonlyMap<string, number>,
	ids: readonly string[],
	own: { id: string; applied: Dataset | undefined; carried: readonly UnsavedChange[] } | null
): void => {
	const carriedNow = unsavedNow(get)
	void saving
		.then(
			() => null,
			(error: unknown) => error
		)
		.then(async (error) => {
			const adapter = getStorageAdapter()
			if (error === null && !adapter.isDatasetSaved) {
				// Browser-local: one writer, and the write IS the store, so a
				// save that resolved stored everything it was asked to.
				for (const id of ids) {
					const changes = datasetChangesFor(get, id)
					changesStored(changes, [...changes.unsaved])
					changes.unstored = false
					setDatasetSaveProblem(set, id, null)
				}
				return
			}
			if (own) {
				const changes = datasetChangesFor(get, own.id)
				// `applied`, not what memory holds now: a change made since is
				// not this save's, but the ones this save carried are stored.
				if (own.applied && adapter.isDatasetSaved?.(own.applied)) {
					changesStored(
						changes,
						own.carried.filter((c) => changes.unsaved.includes(c))
					)
					changes.refusals = 0
					changes.unstored = false
					setDatasetSaveProblem(set, own.id, null)
				}
			}
			settleStoredDatasets(get, set)
			if (error === null) {
				// Every data set this save was asked for is stored now, even if
				// memory has moved on since.
				for (const id of ids) datasetChangesFor(get, id).unstored = false
				return
			}
			const outcomes = saveOutcomesOf(error) ?? fallbackOutcomes(ids, error)
			await Promise.all(
				Object.entries(outcomes).map(([id, outcome]) =>
					followDatasetOutcome(
						get,
						set,
						id,
						outcome,
						rounds.get(id) ?? 0,
						own?.id === id ? own.carried : (carriedNow.get(id) ?? [])
					)
				)
			)
		})
}

/** Put `next` in memory as data set `id`, save it, and follow the save.
 *
 * The copy in memory holds every unsaved change, so this save carries all
 * of them: when the store holds it, every one is stored. When the store
 * refused it as made from an older copy, a catch-up makes them again on
 * the store's copy. When it refused to remove data something still uses
 * (`DatasetInUseError`), only the changes that remove a refused version are
 * taken back — out of memory, their callers rejected with that error — and
 * the rest are made again on the store's copy, so a removal nobody holds,
 * queued beside a refused one, still goes. Any other failure flags the data
 * set (`datasetSaveProblemsAtom`) and rejects the carried changes' callers.
 * The save also sends any other data set whose copy in memory is not
 * stored; each of those gets the same follow-up from its own answer.
 *
 * Resolves when every change it carried is stored (by this save or by a
 * catch-up that made it again); rejects when one of them is not going to
 * be. Callers that only need the change in memory ignore the promise. */
const saveDatasetChange = (
	get: Getter,
	set: Setter,
	id: string,
	changes: DatasetChanges,
	next: (held: Dataset | undefined) => Dataset
): Promise<void> => {
	const rounds = roundsNow(get)
	const saving = set(loadedDatasetsAtom, (prev) => ({ ...prev, [id]: next(prev[id]) }))
	const applied = get(loadedDatasetsAtom)[id]
	const carried = [...changes.unsaved]
	const outcome = Promise.all(carried.map((c) => c.outcome.promise)).then(() => undefined)
	outcome.catch(() => undefined)
	followDatasetSave(get, set, saving, rounds, [id], { id, applied, carried })
	return outcome
}

/** The creation of a data set, as a change: it keeps whatever copy it is
 * made on. Recorded with a new data set (`addNewDatasetsAtom`) so the
 * creation is answered like any change: stored once the store holds a copy
 * of the data set, whether this tab's own save put it there or a catch-up
 * finds it already stored (a first save whose answer was lost, or the same
 * bundle imported in another tab). It never adds or removes anything, so
 * made again on the store's copy it leaves that copy as it is. */
const createdDataset: DatasetMutation = (d) => d

/** Put data sets that are new to the store into memory and save them: the
 * one way an upload, a copy or an import adds a data set. A first save that
 * fails is shown (`datasetSaveProblemsAtom`), never only logged: the new
 * data set is in this tab's memory alone, and a reload would lose it. The
 * banner's Try again saves it again (`retryDatasetSaveAtom`); once any
 * answer shows the store holds the data set, the store's copy is read
 * instead (`DatasetChanges.unstored`). Resolves when every one is stored
 * (by this tab or found stored); rejects when one is not going to be, for a
 * caller that reports it (an import). */
export const addNewDatasetsAtom = atom(
	null,
	(get, set, datasets: readonly Dataset[]): Promise<void> => {
		if (datasets.length === 0) return Promise.resolve()
		const ids = datasets.map((d) => d.id)
		const created: Promise<void>[] = []
		for (const id of ids) {
			const changes = datasetChangesFor(get, id)
			changes.unstored = true
			const creation = unsavedChange(createdDataset)
			changes.unsaved.push(creation)
			created.push(creation.outcome.promise)
		}
		const rounds = roundsNow(get)
		const saving = set(loadedDatasetsAtom, (prev) => ({
			...prev,
			...Object.fromEntries(datasets.map((d) => [d.id, d])),
		}))
		saving.catch(() => undefined)
		followDatasetSave(get, set, saving, rounds, ids, null)
		const outcome = Promise.all(created).then(() => undefined)
		outcome.catch(() => undefined)
		return outcome
	}
)

/** Forget data sets in this tab once they are gone from the store: their
 * index entries, bodies, rows and load states. What a delete does after
 * the store has deleted them, and what a catch-up does when it finds
 * someone else deleted one. */
const forgetDatasets = (get: Getter, set: Setter, ids: readonly string[]): void => {
	if (ids.length === 0) return
	const doomed = new Set(ids)
	// The bootstrap blob is read-only, so ids it holds are tombstoned —
	// without this the boot merge resurfaced the dataset and the next
	// write re-persisted it.
	const boot = get(bootDatasetsAtom)
	const bootDoomed = ids.filter((id) => id in boot)
	if (bootDoomed.length > 0) {
		set(deletedBootIdsAtom, (prev) => {
			const next = new Set(prev)
			for (const id of bootDoomed) next.add(id)
			return next
		})
	}
	set(ensureLoadedBodiesAtom, (prev) => {
		if (!ids.some((id) => prev.has(id))) return prev
		const next = new Map(prev)
		for (const id of ids) next.delete(id)
		return next
	})
	set(datasetIndexAtom, (prev) =>
		Object.fromEntries(Object.entries(prev).filter(([id]) => !doomed.has(id)))
	)
	set(loadedDatasetsBaseAtom, (prev) =>
		Object.fromEntries(Object.entries(prev).filter(([id]) => !doomed.has(id)))
	)
	set(datasetLoadStatesAtom, (prev) =>
		Object.fromEntries(Object.entries(prev).filter(([id]) => !doomed.has(id)))
	)
	set(loadedVersionRowsBaseAtom, (prev) =>
		Object.fromEntries(
			Object.entries(prev).filter(([key]) => !doomed.has(datasetIdOfRowsKey(key)))
		)
	)
}

/** Someone else deleted data set `id` while this tab held a change to it.
 * The change cannot be saved (there is nothing to save it into, and putting
 * the data set back would undo their delete), so it is dropped, its callers
 * hear why, the data set leaves this tab as a delete would take it, and the
 * banner says so until dismissed. */
const datasetDeletedElsewhere = (
	get: Getter,
	set: Setter,
	id: string,
	changes: DatasetChanges,
	error: DatasetGoneError
): void => {
	const name = get(datasetIndexAtom)[id]?.name ?? get(loadedDatasetsAtom)[id]?.name ?? id
	const dropped = changes.unsaved
	changes.unsaved = []
	for (const c of dropped) c.outcome.reject(error)
	forgetDatasets(get, set, [id])
	setDatasetSaveProblem(set, id, { kind: "deleted", name })
}

/** The store refused this session's save of data set `id` because someone
 * else saved it first. Read what the store holds now and make this
 * session's unsaved changes again on that copy, so both people's work is
 * kept: for a data set that is two charts each adding their own version.
 * A change whose body landed is not unsaved (`followDatasetOutcome`), so
 * it is never made again here: on someone else's later copy it would undo
 * what they changed since.
 *
 * Resolves when the changes that were unsaved are stored (or another
 * catch-up of the same round answers for them); rejects when they are not
 * going to be, with the data set flagged in `datasetSaveProblemsAtom`.
 * `undo`: the store refused to remove data in use, and the changes that
 * removed it were dropped; the store's copy replaces the one in memory even
 * when nothing is left to make again, and the round does not count as a
 * refusal. A data set this tab created that no answer has shown stored yet
 * (`unstored`) is saved again instead; once one does, it is caught up like
 * any other. When the store's copy is this tab's own body with its rows or
 * metadata not written, and nothing is left to make again, the save is
 * finished. */
const catchUpDataset = (
	get: Getter,
	set: Setter,
	id: string,
	refusedInRound: number,
	{ undo = false }: { undo?: boolean } = {}
): Promise<void> => {
	const changes = datasetChangesFor(get, id)
	if (refusedInRound < changes.round) return Promise.resolve()
	// Claimed before the turn starts: every other save of this round that
	// comes back refused is answered by this one catch-up.
	changes.round += 1
	// The turn ends once the save is STARTED. Its outcome is followed
	// outside the turn: it can itself need another catch-up, which takes
	// the next turn.
	return inDatasetTurn(changes, async (): Promise<{ saved: Promise<void> } | null> => {
		const adapter = getStorageAdapter()
		if (!adapter.refreshDataset && !changes.unstored) return null
		const held = get(loadedDatasetsAtom)[id]
		if (!held) {
			// Nothing of it in memory, so nothing unsaved to show.
			if (get(datasetSaveProblemsAtom)[id]?.kind !== "deleted") {
				setDatasetSaveProblem(set, id, null)
			}
			return null
		}
		if (adapter.isDatasetSaved?.(held)) {
			// The copy in memory holds every unsaved change, and the store
			// holds that copy: a save landed before its answer was read.
			changesStored(changes, [...changes.unsaved])
			changes.unstored = false
			setDatasetSaveProblem(set, id, null)
			return null
		}
		if (!undo && changes.refusals >= MAX_DATASET_CATCH_UPS) {
			setDatasetSaveProblem(set, id, { kind: "conflict" })
			const error = new Error(
				`data set ${id} kept changing on the server; this session's changes to it are not saved`
			)
			changesFailed(changes.unsaved, error)
			throw error
		}
		if (!undo) changes.refusals += 1
		if (changes.unstored) {
			// No answer has shown it stored: the copy in memory may be the
			// only one. Send it again. If the store turns out to hold it
			// already (428), that answer ends `unstored` and the catch-up it
			// starts reads the store's copy; the changes it carried are
			// answered then.
			const saving = set(loadedDatasetsAtom, (prev) => ({ ...prev }))
			saving.catch(() => undefined)
			const carried = [...changes.unsaved]
			const outcome = Promise.all(carried.map((c) => c.outcome.promise)).then(() => undefined)
			outcome.catch(() => undefined)
			followDatasetSave(get, set, saving, roundsNow(get), [id], {
				id,
				applied: held,
				carried,
			})
			return { saved: outcome }
		}
		if (!adapter.refreshDataset) return null
		let current: Dataset
		try {
			current = await adapter.refreshDataset(held, { force: true })
		} catch (error) {
			if (error instanceof DatasetGoneError) {
				datasetDeletedElsewhere(get, set, id, changes, error)
			} else {
				// A flag that said the change is stored (its body landed)
				// still says so when nothing unsaved has been made since:
				// a read that failed stores nothing and loses nothing.
				const before = get(datasetSaveProblemsAtom)[id]
				const stillStored =
					before?.kind === "error" && before.bodyStored === true && changes.unsaved.length === 0
				setDatasetSaveProblem(set, id, {
					kind: "error",
					reason: datasetSaveFailureOf(error),
					...(stillStored ? { bodyStored: true } : {}),
				})
				changesFailed(changes.unsaved, error)
			}
			throw error
		}
		// The store's copy first, by itself: it is saved, so this sends
		// nothing, and the changes made again below are then changes FROM
		// it, which is what their save names.
		set(loadedDatasetsBaseAtom, (prev) => ({ ...prev, [id]: current }))
		const again = [...changes.unsaved]
		if (again.length === 0) {
			if (adapter.isDatasetSaved?.(current) === false) {
				// The store's body is this tab's own, and the rest of that save
				// (its rows, its metadata) never landed: nothing to make again,
				// but the save is finished, or the data set stays flagged.
				const saving = set(loadedDatasetsAtom, (prev) => ({ ...prev, [id]: prev[id] ?? current }))
				saving.catch(() => undefined)
				followDatasetSave(get, set, saving, roundsNow(get), [id], {
					id,
					applied: current,
					carried: [],
				})
				return { saved: saving }
			}
			// Memory is the store's copy and nothing is left to make again
			// (a refused removal was taken back, say): nothing is unsaved, so
			// the flag goes, or the banner would ask to try again forever.
			setDatasetSaveProblem(set, id, null)
			return null
		}
		return {
			saved: saveDatasetChange(get, set, id, changes, (prev) =>
				again.reduce(applyUnsavedChange, prev ?? current)
			),
		}
	})
		.then((started) => started?.saved)
		.catch((error: unknown) => {
			// eslint-disable-next-line no-console
			console.error(`[vis-components] could not catch data set ${id} up:`, error)
			throw error
		})
}

/** Try once more to save a data set flagged in `datasetSaveProblemsAtom`:
 * read the store's copy and make this session's unsaved changes on it (or,
 * for a new data set no answer has shown stored, save it again; a 428 then
 * shows it stored, and its copy is read). The flag goes once memory holds
 * what the store holds whole, even when nothing was left to make again; a
 * read that fails leaves it. Nothing to try for one someone else deleted. */
export const retryDatasetSaveAtom = atom(null, (get, set, id: string): Promise<void> => {
	if (get(datasetSaveProblemsAtom)[id]?.kind === "deleted") return Promise.resolve()
	const changes = datasetChangesFor(get, id)
	changes.refusals = 0
	return catchUpDataset(get, set, id, changes.round)
})

/** Apply `mutate` to a dataset's full body, loading it first when this
 * session holds only the lazy per-version rows. The freshly-read body is only
 * the fallback: `prev` wins inside the write, because a concurrent edit that
 * landed during the await is newer than our read. Resolves false when the
 * dataset can't be found; rejects when the load fails.
 *
 * On a shared store (an adapter with `refreshDataset`) the copy in memory can
 * be hours behind what other people have saved, and a data set is shared by
 * every chart drawn from it. So the change is made on the store's current
 * copy: it is read again first when it has moved on, and if someone else's
 * save still lands between that read and this save, the store refuses ours
 * and the change is made again on theirs (`catchUpDataset`). `mutate` can
 * therefore run more than once — see `DatasetMutation`. Resolves once the
 * change is in memory, as before; the save and any catch-up follow. */
export const mutateDatasetBodyAtom = atom(
	null,
	async (
		get,
		set,
		id: string,
		mutate: DatasetMutation,
		/** `stored`: resolve only once the store holds the change, and reject
		 *  when it is not going to (see `saveDatasetChange`) — for a change
		 *  the store may refuse outright, like deleting versions. Rejects with
		 *  `DatasetInUseError` only when a version THIS change removes is in
		 *  use; another change's refused removal, saved alongside, is not
		 *  this one's. Browser-local, the write is the store, so this changes
		 *  nothing there. */
		{ stored = false }: { stored?: boolean } = {}
	): Promise<boolean> => {
		const adapter = getStorageAdapter()
		const refresh = adapter.refreshDataset?.bind(adapter)
		if (!refresh) {
			const body = await getDatasetBody(get, id)
			if (!body) return false
			const saving = set(loadedDatasetsAtom, (prev) => ({
				...prev,
				[id]: applyDatasetChange(prev[id] ?? body, mutate),
			}))
			if (stored) await saving
			return true
		}
		const changes = datasetChangesFor(get, id)
		const pending = unsavedChange(mutate)
		// Taken now: a failed save gives the change a fresh outcome for
		// whoever waits next, and this caller must hear the first.
		const outcome = pending.outcome.promise
		const found = await inDatasetTurn(changes, async () => {
			const held = get(loadedDatasetsAtom)[id]
			let body: Dataset | null
			/** Unsaved changes the copy read does not hold, to make again. */
			let again: UnsavedChange[] = []
			if (held) {
				// Asked before the read, which may replace `held`: whether the
				// changes it holds are in the store.
				const heldStored = adapter.isDatasetSaved?.(held) === true
				body = await refresh(held)
				const current = body
				if (current !== held) {
					// What the store holds now. Straight into the base atom:
					// it is already saved, so there is nothing to send.
					set(loadedDatasetsBaseAtom, (prev) => ({ ...prev, [id]: current }))
					// `held` was not stored (a copy whose origin was unknown, a
					// new data set whose first answer was lost): the changes it
					// held are not in the copy read. They are made again on it,
					// never taken as stored.
					if (!heldStored) again = [...changes.unsaved]
				}
			} else {
				body = await getDatasetBody(get, id)
				const read = body
				if (read) {
					// Into memory as read, before the change: the change is
					// then a change FROM this copy, which is what its save
					// names. Already stored, so this sends nothing.
					set(loadedDatasetsBaseAtom, (prev) => (prev[id] ? prev : { ...prev, [id]: read }))
				}
			}
			if (!body) return false
			const base = body
			if (again.length === 0 && adapter.isDatasetSaved?.(get(loadedDatasetsAtom)[id] ?? base)) {
				// The copy in memory is stored and holds every unsaved change
				// (memory always does), so every one of them is stored.
				changesStored(changes, [...changes.unsaved])
			}
			changes.refusals = 0
			changes.unsaved.push(pending)
			void saveDatasetChange(get, set, id, changes, (prev) =>
				[...again, pending].reduce(applyUnsavedChange, prev ?? base)
			)
			return true
		})
		if (!found) return false
		if (stored) await outcome
		return true
	}
)

/** Terminal failure states of a dataset load, per dataset id. Absence means
 * "fine so far" — in-flight tracking lives in `datasetLoadsInFlightAtom`,
 * and success needs no entry because the resolved view itself is the
 * evidence. `missing` = the store answered and the dataset isn't there;
 * `error` = the read itself failed (network, server) and may work on retry. */
export type DatasetLoadState = "missing" | "error"

export const datasetLoadStatesAtom = atom<Record<string, DatasetLoadState>>({})

/** Load requests currently running, keyed by `versionRowsKey` (or dataset id
 * for whole-body loads). Per-store — module scope would leak between test
 * stores and embed iframes and permanently block their fetches. */
const datasetLoadsInFlightAtom = atom<ReadonlySet<string>>(new Set<string>())

/** Rows of individual dataset versions, keyed by `<datasetId>:<versionId>`.
 * A chart draws exactly one version, so this is what the render path loads —
 * a dataset with a long upload history costs one version, not all of them. */
const loadedVersionRowsBaseAtom = atom<
	Record<string, Array<Record<string, string>>>
>({})

export const versionRowsKey = (datasetId: string, versionId: string): string =>
	`${datasetId}:${versionId}`

const datasetIdOfRowsKey = (key: string): string =>
	key.slice(0, key.lastIndexOf(":"))

export const loadedVersionRowsAtom = atom((get) =>
	get(loadedVersionRowsBaseAtom)
)

/** Most-recently-ensured dataset ids, newest first — the basis for evicting
 * everything else below. */
const datasetLoadRecencyAtom = atom<readonly string[]>([])

/** Whole bodies that the ensure path itself loaded, by id. Only these are
 * eviction candidates, and only while the body in the store IS the loaded
 * object — a body the user has since edited (new identity) may hold work a
 * failed save hasn't persisted, so it is never evicted. */
const ensureLoadedBodiesAtom = atom<ReadonlyMap<string, Dataset>>(
	new Map<string, Dataset>()
)

/** How many datasets' lazily-loaded rows stay in memory. Without a bound the
 * caches only ever grew, so a long session switching between visuals
 * converged right back on the full-corpus footprint lazy loading exists to
 * avoid. Refetch on switch-back is cheap and idempotent (this same ensure
 * path). */
const LOADED_DATASET_CACHE_SIZE = 4

/** Bump `id` to the front of the recency list and drop the lazily-loaded
 * rows and bodies of every dataset that fell off it. */
const evictColdDatasets = (
	get: Getter,
	set: Setter,
	id: string
): void => {
	const recency = get(datasetLoadRecencyAtom)
	if (recency[0] !== id) {
		set(datasetLoadRecencyAtom, [
			id,
			...recency.filter((r) => r !== id),
		].slice(0, LOADED_DATASET_CACHE_SIZE))
	}
	const keep = new Set(get(datasetLoadRecencyAtom))

	const rows = get(loadedVersionRowsBaseAtom)
	if (Object.keys(rows).some((key) => !keep.has(datasetIdOfRowsKey(key)))) {
		set(loadedVersionRowsBaseAtom, (prev) =>
			Object.fromEntries(
				Object.entries(prev).filter(([key]) => keep.has(datasetIdOfRowsKey(key)))
			)
		)
	}

	const ensureLoaded = get(ensureLoadedBodiesAtom)
	const bodies = get(loadedDatasetsBaseAtom)
	const evictIds = [...ensureLoaded].filter(
		([bodyId, body]) => !keep.has(bodyId) && bodies[bodyId] === body
	)
	if (evictIds.length > 0) {
		const doomed = new Set(evictIds.map(([bodyId]) => bodyId))
		set(loadedDatasetsBaseAtom, (prev) =>
			Object.fromEntries(
				Object.entries(prev).filter(([bodyId]) => !doomed.has(bodyId))
			)
		)
		set(ensureLoadedBodiesAtom, (prev) => {
			const next = new Map(prev)
			for (const bodyId of doomed) next.delete(bodyId)
			return next
		})
	}
}

/** Pull in the rows a visualization is about to draw — one version of one
 * dataset — if they aren't already in memory. Idempotent per version per
 * session; a previous failure is cleared and retried. Write-only action.
 *
 * Which version to fetch is answered from metadata alone, so nothing is
 * transferred to find out what to transfer. Refuses to run before the index
 * is ready: before then, an id the index doesn't know might simply not have
 * arrived yet, and the whole-body fallback would download the entire upload
 * history — on exactly the cold-open paths (editor refresh, embeds, capture
 * iframes) this design exists to make cheap. `useEnsureCurrentDatasetLoaded`
 * re-fires when readiness flips. */
export const ensureDatasetLoadedAtom = atom(
	null,
	(get, set, id: string | null) => {
		if (!id) return
		// Every ensure — cache hit or not — refreshes the recency list and
		// drops the datasets that fell off it, so the caches stay bounded.
		evictColdDatasets(get, set, id)
		// A whole body already in memory (a fresh upload, an import, a seeded
		// example) serves the render path directly — no fetch of any kind.
		if (get(loadedDatasetsBaseAtom)[id] || get(liveBootDatasetsAtom)[id]) return
		if (!get(datasetIndexBaseAtom).ready) return

		const meta = get(datasetIndexAtom)[id]
		// No usable metadata: the index is authoritative and doesn't know this
		// dataset (or knows it un-hydrated). The whole-body read is the honest
		// cost here, and it is also what reports a dataset as missing. The
		// version is the one the open visual draws — from its own list — when
		// this is its data set.
		const inEditor = get(currentDatasetIdAtom) === id
		const held = inEditor ? get(currentVisualVersionIdsAtom) : []
		// The open visual holds none of the versions the index lists: it
		// draws nothing, so there is nothing to fetch. Asked with its empty
		// list, the resolver below reads "no list of its own" and would
		// fetch the last unscoped version's rows, which are never shown.
		if (inEditor && meta && meta.versions.length > 0 && held.length === 0) return
		const versionId = resolveVersionIdFromMeta(
			meta,
			inEditor ? get(currentDrawnVersionIdAtom) : null,
			held
		)
		const key = versionId ? versionRowsKey(id, versionId) : id
		if (versionId && get(loadedVersionRowsBaseAtom)[key]) return
		const inFlight = get(datasetLoadsInFlightAtom)
		if (inFlight.has(key)) return
		set(datasetLoadsInFlightAtom, new Set(inFlight).add(key))

		// A stale terminal state must not survive into this attempt — entering
		// here IS the retry path (dataset/version switch, remount).
		if (get(datasetLoadStatesAtom)[id]) {
			set(datasetLoadStatesAtom, ({ [id]: _stale, ...rest }) => rest)
		}

		const load = async (): Promise<boolean> => {
			if (versionId) {
				const rows = await getStorageAdapter().loadDatasetVersion(id, versionId)
				if (rows) {
					set(loadedVersionRowsBaseAtom, (prev) => ({ ...prev, [key]: rows }))
					return true
				}
				// Fall through to the whole body. The version id came from the
				// index metadata, so the store refusing it means the entry has
				// drifted from the body — a stale index, not a deleted dataset.
				// The body is the authoritative record: with it in memory the
				// view resolves a version that exists (and the storage layer
				// repairs the index entry), instead of reporting the dataset
				// deleted.
			}
			const dataset = await getStorageAdapter().loadDataset(id)
			if (!dataset) return false
			// Straight to the base atom: this is a read completing, not an
			// edit, and routing it through the saving setter would write the
			// dataset back out again on every open.
			set(loadedDatasetsBaseAtom, (prev) => ({ ...prev, [id]: dataset }))
			// Recorded as evictable: this body came FROM storage, so dropping
			// it later loses nothing (an edit replaces the identity and takes
			// it off the eviction list).
			set(ensureLoadedBodiesAtom, (prev) => new Map(prev).set(id, dataset))
			return true
		}

		void load()
			.then((found) => {
				if (!found) {
					set(datasetLoadStatesAtom, (prev) => ({ ...prev, [id]: "missing" }))
				}
			})
			.catch((error) => {
				// eslint-disable-next-line no-console
				console.error(`[vis-components] dataset ${id} failed to load:`, error)
				set(datasetLoadStatesAtom, (prev) => ({ ...prev, [id]: "error" }))
			})
			.finally(() => {
				set(datasetLoadsInFlightAtom, (prev) => {
					const next = new Set(prev)
					next.delete(key)
					return next
				})
			})
	}
)

/** Pull in the rows of one specific version of a dataset — not the one the
 * view draws, which `ensureDatasetLoadedAtom` owns, but another the editor
 * needs beside it: the base of a hand-edit chain the data table outlines
 * changes against (see `useEditedCells`). A whole body in memory already
 * holds every version, so nothing is fetched; otherwise the rows land in the
 * per-version cache under the usual key, where the recency eviction treats
 * them as the dataset's. Idempotent per version; a failure is logged and
 * leaves nothing outlined. */
export const ensureVersionRowsLoadedAtom = atom(
	null,
	(get, set, datasetId: string, versionId: string) => {
		if (get(loadedDatasetsBaseAtom)[datasetId] || get(liveBootDatasetsAtom)[datasetId])
			return
		const key = versionRowsKey(datasetId, versionId)
		if (get(loadedVersionRowsBaseAtom)[key]) return
		const inFlight = get(datasetLoadsInFlightAtom)
		if (inFlight.has(key)) return
		set(datasetLoadsInFlightAtom, new Set(inFlight).add(key))
		void getStorageAdapter()
			.loadDatasetVersion(datasetId, versionId)
			.then((rows) => {
				if (rows) set(loadedVersionRowsBaseAtom, (prev) => ({ ...prev, [key]: rows }))
			})
			.catch((error) => {
				// eslint-disable-next-line no-console
				console.error(
					`[vis-components] dataset ${datasetId} version ${versionId} failed to load:`,
					error
				)
			})
			.finally(() => {
				set(datasetLoadsInFlightAtom, (prev) => {
					const next = new Set(prev)
					next.delete(key)
					return next
				})
			})
	}
)

/** Delete datasets outright — the only path that removes them from storage.
 * Explicit because absence from `loadedDatasetsAtom` means "not loaded", not
 * "deleted". Waits for the store's answer and forgets only the data sets it
 * deleted: a shared store may keep some (in use, or changed since this tab
 * read them) or not be reached, and a data set it kept stays in this tab as
 * it was. Resolves with every data set's outcome; never rejects. */
export const deleteDatasetsAtom = atom(
	null,
	async (
		get,
		set,
		requested: readonly string[]
	): Promise<Record<string, DatasetDeleteOutcome>> => {
		if (requested.length === 0) return {}
		let answers: Readonly<Record<string, DatasetDeleteOutcome>>
		try {
			answers = await getStorageAdapter().deleteDatasets(requested)
		} catch (error) {
			// eslint-disable-next-line no-console
			console.error("[vis-components] data sets could not be deleted:", error)
			answers = {}
		}
		const outcomes: Record<string, DatasetDeleteOutcome> = {}
		for (const id of requested) outcomes[id] = answers[id] ?? "failed"
		const ids = requested.filter((id) => outcomes[id] === "deleted")
		if (ids.length === 0) return outcomes
		forgetDatasets(get, set, ids)
		// Nothing of a deleted data set is left to save.
		for (const id of ids) setDatasetSaveProblem(set, id, null)
		return outcomes
	}
)

const embedInstancesParts = contentAtomParts<Record<string, EmbedInstance>>(
	loadEmbedInstances,
	(adapter) => adapter.loadEmbedInstances(),
	(adapter, instances) => adapter.saveEmbedInstances(instances)
)

/** Every published link (and copied-snippet row) of every visual. Keyed by
 * the instance's own id, never by its pin: a link's pin (`versionId`) is a
 * setting changed in place (`recordEmbedPublishOn`), so two instances may
 * share one — see lib/embedInstances.ts. */
export const embedInstancesAtom = embedInstancesParts.content

/** True once `embedInstancesAtom` holds the store's records, not this
 * browser's bootstrap copy (see `contentAtomParts`). */
export const embedInstancesReadFromStoreAtom = embedInstancesParts.readFromStore

/** Last-exported dimensions per visual id — the Export modal restores these
 * on open so a figure comes back at the size it was exported at last time. */
export const exportSizesAtom = persistedAtom<Record<string, ExportSize>>(
	loadExportSizes,
	saveExportSizes
)

/** Unit the Export modal's dimension inputs display in (px / in / cm).
 * Persists on change so the picked unit is the default next export. */
export const exportUnitAtom = persistedAtom<ExportUnit>(
	loadExportUnit,
	saveExportUnit
)

/** Extract the value type `T` from a Jotai atom (`Atom<T>`).
 *  Use to type a prop that holds an atom's *value*, not the atom itself:
 *  `configs: AtomValueType<typeof currentChannelConfigsAtom>`. Pairs with
 *  `SetterOrUpdater<AtomValueType<typeof atom>>` for the setter half of a
 *  `useAtom` tuple. Replaces the broken
 *  `ReturnType<typeof useAtomValue<typeof atom>>` idiom, which resolved to
 *  the atom type itself (the generic arg was being set to the atom, not its
 *  value), so every `.field` access on it failed to typecheck. */
export type AtomValueType<A> = A extends Atom<infer T> ? T : never

export const currentVisualIdAtom = persistedAtom<string | null>(
	loadCurrentVisualId,
	saveCurrentVisualId
)

/** Where a NOT-yet-saved visual will land in the library (null = root).
 *  Set from `/editor/new?folderId=…` — the header's "New with this data
 *  set" / "New with a new data set" items ask for a destination — and read
 *  by the first save only; after that the stored visual's `folderId` is the
 *  truth (the library's Move keeps editing it). In-memory: a reload of
 *  /editor/new re-reads the search param. Not an undo step (it's where the
 *  visual files, not what it draws), so deliberately NOT in `DRAFT_ATOMS`. */
export const newVisualFolderIdAtom = atom<string | null>(null)

/** The template the editor's draft was started from (or the visual's
 *  remembered `templateId` once saved). Deliberately in-memory, NOT a
 *  persisted `current*` atom: `/editor/new?templateId=…` always re-reads the
 *  route, and a saved visual carries it on the row. In `DRAFT_ATOMS`, since
 *  it is saved with the visual. */
export const currentTemplateIdAtom = atom<string | null>(null)

/** What the last template snap did — which template field went to which new
 *  field, and the encoding slots that found nothing. Feeds the dismissible
 *  banner above the chart; null = no banner. In-memory only. */
export const templateRebindNoticeAtom = atom<{
	mapping: Record<string, string | null>
	unmatched: RebindUnmatched[]
} | null>(null)

/** True when the visual open in the editor has at least one PUBLISHED embed
 *  instance — the same test the Export modal's Embed tab uses (a publish id
 *  AND public urls). A copied-but-never-published instance does NOT count:
 *  its snippet urls are dead under the publish contract, so editing it
 *  affects nothing public. Drives the purple viewport frame. */
export const currentVisualPublishedAtom = atom((get) => {
	const visualId = get(currentVisualIdAtom)
	if (visualId === null) return false
	return Object.values(get(embedInstancesAtom)).some(
		(i) =>
			i.visualId === visualId &&
			i.publishId !== undefined &&
			i.publishedUrls !== undefined
	)
})

/** Visuals set to "Republish on every save" — THIS user's choice on THIS
 *  browser (device-local), keyed by visual id and sparse. Per visual, not per pin: every published pin of the visual
 *  republishes on this user's autosaves (`useAutoSave`). Not stored on the
 *  shared embed instances, so it never decides what another editor's saves
 *  do. Read one visual with `republishOnSaveFor`, write with
 *  `withRepublishOnSave`. */
export const republishOnSaveVisualsAtom = persistedAtom<Record<string, true>>(
	loadRepublishOnSaveVisuals,
	saveRepublishOnSaveVisuals
)
/** Published links whose pin THIS user chose to keep while the visual draws
 *  another version (`KeptPublishedPins`, device-local): quiets the Publish
 *  tab's and the header's pin note for that pair until either changes. */
export const keptPublishedPinsAtom = persistedAtom(
	loadKeptPublishedPins,
	saveKeptPublishedPins
)
export const republishOnSaveFor = (
	visuals: Record<string, true>,
	visualId: string | null
): boolean => visualId !== null && visuals[visualId] === true
export const withRepublishOnSave = (
	visuals: Record<string, true>,
	visualId: string,
	on: boolean
): Record<string, true> => {
	if (on) return visuals[visualId] === true ? visuals : { ...visuals, [visualId]: true }
	if (visuals[visualId] !== true) return visuals
	const { [visualId]: _off, ...rest } = visuals
	return rest
}

export const currentEncodingsAtom = persistedAtom<Encodings>(
	loadCurrentEncodings,
	saveCurrentEncodings
)

export const currentDatasetIdAtom = persistedAtom<string | null>(
	loadCurrentDatasetId,
	saveCurrentDatasetId
)

/** The draft was started from a template and has no data yet: not saved,
 *  Save disabled, and the next data set attached snaps the template's
 *  encodings onto it (`bindDatasetToDraft`). */
export const templatePendingAtom = atom((get) =>
	isTemplatePending(
		{
			templateId: get(currentTemplateIdAtom),
			visualId: get(currentVisualIdAtom),
			datasetId: get(currentDatasetIdAtom),
		},
		get(visualsAtom)
	)
)

/** The open visual's list of the data versions it holds — saved as
 * `Visual.dataVersionIds` (`lib/visualDataVersions.ts`). Null = no list of
 * its own (a visual saved before lists existed, or one that never changed
 * its data): it holds every version of its data set that isn't `scoped`.
 * A draft atom: saved with the visual, loaded from it, in the undo history.
 * Raw — it may name versions the data set no longer has; read
 * {@link currentVisualVersionIdsAtom} for the list as it resolves. Reset to
 * null whenever a DIFFERENT data set is bound. Change it through the store
 * actions (`store/visualDataVersionActions.ts`), not by hand. */
export const currentDataVersionIdsAtom = persistedAtom<string[] | null>(
	loadCurrentDataVersionIds,
	saveCurrentDataVersionIds
)

/** The entry of the open visual's list it DRAWS — saved as
 * `Visual.dataVersionId`. Null = the last entry of its list; a pick that
 * isn't an entry of the list reads as null too. A draft atom: saved with the
 * visual, loaded from it, in the undo history; reset to null whenever a
 * different data set is bound. (Named for the session-only "preview this
 * version" it once was.) What the editor actually draws is
 * {@link currentDrawnVersionIdAtom}, which applies the rule. */
export const previewVersionIdAtom = persistedAtom<string | null>(
	loadPreviewVersionId,
	savePreviewVersionId
)

/** The bound data set's versions as the rule reads them: its index entry,
 * else (a body only this session holds) its body. */
const currentDatasetVersionsAtom = atom(
	(get): DatasetVersionsRef | undefined => {
		const id = get(currentDatasetIdAtom)
		if (!id) return undefined
		return get(datasetIndexAtom)[id] ?? get(loadedDatasetsAtom)[id]
	}
)

const NO_VERSION_IDS: readonly string[] = []

const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
	a === b || (a.length === b.length && a.every((id, i) => b[i] === id))

/** The versions the open visual holds, as they resolve: its own list minus
 * versions its data set no longer has, or — with no list — every version
 * that isn't `scoped` (`visualVersionIds`). Oldest entry first; what the
 * version badge lists. Empty when no data set is bound (or it isn't known
 * yet). Keeps its identity while the ids stay the same. */
export const currentVisualVersionIdsAtom: Atom<readonly string[]> = selectAtom(
	atom((get): readonly string[] => {
		const dataset = get(currentDatasetVersionsAtom)
		if (!dataset) return NO_VERSION_IDS
		return visualVersionIds(
			{ dataVersionIds: get(currentDataVersionIdsAtom) },
			dataset
		)
	}),
	(ids) => ids,
	sameIds
)

/** THE version the editor draws: `visualVersionId` over the open visual's
 * list and pick and its data set — the pick when it is an entry of the
 * list, else the list's last entry. Everything in the editor that asks
 * "which version" reads this (the views, the row fetch, the replay head of
 * an upload, the base of a new version). Null when no data set is bound or
 * it isn't known yet. */
export const currentDrawnVersionIdAtom = atom((get): string | null => {
	const dataset = get(currentDatasetVersionsAtom)
	if (!dataset) return null
	return (
		visualVersionId(
			{
				dataVersionIds: get(currentDataVersionIdsAtom),
				dataVersionId: get(previewVersionIdAtom),
			},
			dataset
		) ?? null
	)
})

/** A CSV upload awaiting the user's decision (new data set vs. new version of
 * an existing one). Set by the sidebar Upload button and by the data-drawer
 * drag-and-drop. Consumed by the shared upload-prompt modal in DataUpload. */
export const pendingUploadAtom = atom<ParsedUpload | null>(null)

/** The Paste data dialog (`drawer/PasteDataModal.tsx`): null = closed; a
 * string = open, its text box starting with that text ("" for an empty
 * box). One dialog, mounted by the data tray, with three ways in: the
 * tray header's button, a tabular paste that lands on the page outside
 * any text box (pre-filled with the clipboard), and the sidebar upload
 * button's menu. Session-only. */
export const pasteDataDialogAtom = atom<string | null>(null)

/** An advisory note about the upload that just landed — a big file, or a
 * column too wide to chart quickly (`lib/datasetLimits.ts`). Deliberately
 * NOT component state: the "start a new visualization" path navigates, which
 * remounts the sidebar, and a note held in DataUpload vanished before it
 * could be read. Deliberately NOT persisted either — it belongs to the
 * upload that just happened, not to the next session. Rendered by
 * `UploadNoticeModal` from RootLayout, above the router outlet, and cleared
 * only when the user dismisses it. */
export const uploadNoticeAtom = atom<string | null>(null)

export const currentFieldOverridesAtom = persistedAtom<
	Record<string, FieldType>
>(loadCurrentFieldOverrides, saveCurrentFieldOverrides)

/** Per-field user-pinned ordering of categorical / ordinal levels. Maps
 * field name → array of level values in the desired axis order. The chart
 * pipeline (aggregateStacks, makePositionScale) consults this when present
 * and falls back to smart-sort otherwise. Levels NOT listed in the
 * override appear after the listed ones in their natural smart-sort
 * order — so users can pin only the levels they care about. */
export const currentFieldLevelOrdersAtom = persistedAtom<
	Record<string, string[]>
>(loadCurrentFieldLevelOrders, saveCurrentFieldLevelOrders)

/** What the Fields panel's "Order by" picker was set to for each field whose
 * levels carry a computed order, so reopening the field's chevron shows the
 * choice instead of a blank picker. A memory of the CONTROLS only: ordering
 * stays one-shot — nothing re-derives `currentFieldLevelOrdersAtom` from
 * this — and any hand reorder (arrows, drag, reverse, reset) drops the
 * entry, since the pinned order is no longer the computed one. */
export const currentFieldLevelOrderSpecsAtom = persistedAtom<
	Record<string, FieldLevelOrderSpec>
>(loadCurrentFieldLevelOrderSpecs, saveCurrentFieldLevelOrderSpecs)

/** The visual's column order, by name: the Fields panel's and the data
 * tray's drag reorder. Applied as the LAST stage of the view chain
 * (`currentDatasetViewAtom`), so it places the reshape's minted columns and
 * live derived columns too; a column it doesn't name keeps its place after
 * the ones it does. Empty = the data set's own order. */
export const currentFieldOrderAtom = persistedAtom<string[]>(
	loadCurrentFieldOrder,
	saveCurrentFieldOrder
)

export const drawerHeightAtom = persistedAtom<number>(
	loadDrawerHeight,
	saveDrawerHeight
)

export const sidebarWidthAtom = persistedAtom<number>(
	loadSidebarWidth,
	saveSidebarWidth
)

/** Whether the editor's left menu is collapsed away entirely (wide layout;
 * the chart then takes the full width). Kept apart from its width. */
export const editorSidebarHiddenAtom = persistedAtom<boolean>(
	loadEditorSidebarHidden,
	saveEditorSidebarHidden
)

/** Width of the landing page's folder sidebar (px). Separate from the
 * editor's sidebarWidthAtom — the two panels are resized independently. */
export const librarySidebarWidthAtom = persistedAtom<number>(
	loadLibrarySidebarWidth,
	saveLibrarySidebarWidth
)

/** Whether the library's folder rail is collapsed away entirely. Kept apart
 * from its width so re-opening restores the dragged size. */
export const libraryRailCollapsedAtom = persistedAtom<boolean>(
	loadLibraryRailCollapsed,
	saveLibraryRailCollapsed,
	watchLibraryRailCollapsed
)

/** Collapsed state for named sidebar sections, keyed by the section's title
 * string. Missing key = expanded. Persisted across reloads. */
export const sidebarCollapsedAtom = persistedAtom<Record<string, boolean>>(
	loadSidebarCollapsed,
	saveSidebarCollapsed
)

/** The person's own color for named sidebar sections, keyed by title like
 * `sidebarCollapsedAtom`; missing key = purple (lib/sectionTints.ts).
 * Device-local in both modes — not part of a visual, not in undo, never
 * sent to the server — and in step across tabs. */
export const sectionTintsAtom = persistedAtom<SectionTints>(
	loadSectionTints,
	saveSectionTints,
	watchSectionTints
)

/** Transient "jump here" request for the sidebar: a link elsewhere in the
 * sidebar (e.g. Legend text's "Edit legend titles →") sets it, the
 * `CollapsibleSubsection` whose `jumpId` matches `subsection` opens, scrolls
 * itself into view and clears it. Never persisted. See `useSidebarJump`
 * (components/ui/SidebarJumpLink). */
/** Where a sidebar jump link lands: an AsideSection, optionally an encoding
 *  row inside it (`channel` — the row's options disclosure opens) or a Data
 *  Labels shelf row (`labelChannel`, same), and optionally a
 *  `CollapsibleSubsection` by its `jumpId`. */
export type SidebarJumpTarget = {
	section: string
	channel?: EncodingChannel
	labelChannel?: Exclude<keyof DataLabelsEncodings, "r">
	subsection?: string
}
export const sidebarJumpTargetAtom = atom<SidebarJumpTarget | null>(null)

/** The Facet row's "Two variables…" pick, from the moment it's chosen
 *  until a side is mapped or the dropdown leaves it. Keeps the Facet
 *  panel's Row / Column pickers up while the pair is still
 *  empty (nothing stored yet says "pair"). Session UI state, not saved. */
export const facetPairOpenAtom = atom(false)

/** Which library folders are collapsed. Missing id = expanded. Persisted so
 * the tree keeps its shape across editor round-trips and reloads, and synced
 * across tabs so a stale library tab can't save its old set over a newer one. */
export const libraryCollapsedFoldersAtom = persistedAtom<ReadonlySet<string>>(
	loadLibraryCollapsedFolders,
	saveLibraryCollapsedFolders,
	watchLibraryCollapsedFolders
)

/** Whether "All visualizations" leaves the stock examples out, so a small
 * library isn't buried under them. Set by the eye on the stock shelf's row;
 * the shelf stays in the tree and selecting it still lists them. */
export const libraryStockHiddenAtom = persistedAtom<boolean>(
	loadLibraryStockHidden,
	saveLibraryStockHidden,
	watchLibraryStockHidden
)

/** The Data tab's own: whether "All data sets" leaves the stock data sets
 * out. Set by the eye on the Stock Data Sets shelf; selecting the shelf
 * still lists them. */
export const libraryStockDataHiddenAtom = persistedAtom<boolean>(
	loadLibraryStockDataHidden,
	saveLibraryStockDataHidden,
	watchLibraryStockDataHidden
)

/** The default theme — same object the "System (Light)" theme is built
 * from, so the fallback baseline and the bundled system theme can never
 * drift apart. Declared once in `lib/systemThemes.ts`. */
export const DEFAULT_THEME: Theme = LIGHT_THEME_BASE

/** Migrate old theme (single palette/gradient) to new multi-palette format. */
const migrateTheme = (raw: Record<string, unknown>): Theme => {
	const base = { ...DEFAULT_THEME, ...raw } as Theme

	// Migrate legacy categoricalPalette → categoricalPalettes array
	if (raw.categoricalPalette && !raw.categoricalPalettes) {
		const colors = raw.categoricalPalette as string[]
		base.categoricalPalettes = [{ id: "migrated", name: "My palette", colors }]
		base.defaultCategoricalPaletteId = "migrated"
	}

	// Migrate legacy customLinearGradient → linearGradients array
	if (raw.customLinearGradient && !raw.linearGradients) {
		const g = raw.customLinearGradient as { low: string; high: string }
		base.linearGradients = [
			{ id: "migrated-linear", name: "My gradient", low: g.low, high: g.high },
		]
		// If the default was "customLinear", point to the migrated gradient
		if (raw.defaultGradientPalette === "customLinear") {
			base.defaultGradientPalette = "migrated-linear"
		}
	}

	// Migrate legacy customDivergingGradient → divergingGradients array
	if (raw.customDivergingGradient && !raw.divergingGradients) {
		const g = raw.customDivergingGradient as {
			low: string
			mid: string
			high: string
		}
		base.divergingGradients = [
			{
				id: "migrated-diverging",
				name: "My diverging",
				low: g.low,
				mid: g.mid,
				high: g.high,
			},
		]
		if (raw.defaultGradientPalette === "customDiverging") {
			base.defaultGradientPalette = "migrated-diverging"
		}
	}

	return base
}

/** The legacy single theme — what a visual with no `themeId` renders with
 * (`useCurrentTheme`'s fallback). With no legacy blob to migrate it is the
 * COMPLETE System (Light) theme, optional styling included, so an un-themed
 * visual looks exactly like one that picked the system theme. */
export const themeAtom = persistedAtom<Theme>(() => {
	const raw = loadTheme()
	if (!raw) return themeOf(SYSTEM_LIGHT_THEME)
	return migrateTheme(raw as unknown as Record<string, unknown>)
}, saveTheme)

const newThemeId = (): string =>
	`th-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Ensure the read-only system themes exist in the array, in case a user
 *  wiped them or an older save dropped them. Applies to BOTH the local
 *  bootstrap and a remote load — a backend's themes collection can be missing
 *  them just as easily, and readers assume they're present. */
const withSystemThemes = (themes: SavedTheme[]): SavedTheme[] => {
	const result = [...themes]
	if (!result.some((t) => t.id === "system-light")) result.unshift(SYSTEM_THEMES[0])
	if (!result.some((t) => t.id === "system-dark")) {
		const lightIdx = result.findIndex((t) => t.id === "system-light")
		result.splice(lightIdx + 1, 0, SYSTEM_THEMES[1])
	}
	return result
}

/** First-load migration: if the user has an old single-theme blob in
 * `localStorage`, wrap it as a user theme alongside the bundled system
 * themes so multi-theme UI sees both. Without this, returning users
 * would lose their customized theme on first launch of the multi-theme
 * build. */
const buildInitialThemes = (): SavedTheme[] => {
	const stored = loadThemes()
	if (stored && stored.length > 0) {
		// Backfill fields the stored themes predate (and refresh the read-only
		// system entries from the bundled copies) — readers take this atom's
		// entries as-is, so sparse persisted themes must be completed here.
		return withSystemThemes(normalizeSavedThemes(stored))
	}
	const legacy = loadTheme()
	if (legacy) {
		const migrated = migrateTheme(legacy as unknown as Record<string, unknown>)
		const userTheme: SavedTheme = {
			id: newThemeId(),
			name: "My theme",
			isSystem: false,
			...migrated,
		}
		return [...SYSTEM_THEMES, userTheme]
	}
	return [...SYSTEM_THEMES]
}

/** All saved themes (system + user-defined). Loaded eagerly so the
 * multi-theme UI in Settings and the editor sidebar always has a
 * stable list to render. */
export const themesAtom = contentAtom<SavedTheme[]>(
	// Themes the ephemeral example overlay contributes join the list here
	// rather than inside `loadThemes()`: that function's `null` return is what
	// tells `buildInitialThemes` a library has never been initialized, and an
	// overlay must not disguise a first run as an existing one.
	() => overlayThemes(buildInitialThemes()),
	// A hosted backend stores the raw saved-themes list. What's local-only is
	// the one-shot legacy single-`theme`-key upgrade inside
	// `buildInitialThemes` (a backend never held that key). Normalization and
	// the system-theme guarantee apply to BOTH paths — remote lists can be
	// just as sparse as local ones (they're the same JSON, synced) — and the
	// `_v` content migrations are handled a layer down, in httpAdapter.
	// Server mode joins the overlay's themes the same way, for the same
	// reason: the adapter keeps its null-for-empty answer so a hosted first
	// run still initializes.
	async (adapter) => {
		const stored = await adapter.loadThemes()
		return overlayThemes(
			stored ? withSystemThemes(normalizeSavedThemes(stored)) : buildInitialThemes()
		)
	},
	(adapter, themes) => adapter.saveThemes(themes)
)

/** The user's font library — Google Fonts added via Settings → Fonts.
 * Every Family picker appends these to the built-in FONT_FAMILY_OPTIONS
 * (useFontOptions.ts), and RootLayout registers their cached woff2 binaries
 * as FontFaces so charts render them everywhere, embeds included. */
export const userFontsAtom = contentAtom<UserFont[]>(
	loadUserFonts,
	(adapter) => adapter.loadUserFonts(),
	(adapter, fonts) => adapter.saveUserFonts(fonts)
)

/** Which theme is starred as the default applied to new visualizations.
 * `null` means no explicit pick, in which case `system-light` is used as
 * the implicit default. Browser-local builds keep this per-browser; in
 * server mode it is a SHARED, server-stored setting — everyone on the
 * server starts new visualizations from the same theme. */
export const userDefaultThemeIdAtom = contentAtom<string | null>(
	// A user pick wins; failing that the ephemeral examples' own default (so
	// the sandbox opens looking the way it shipped); failing that, system light.
	() =>
		loadUserDefaultThemeId() ?? seedUserDefaultThemeId() ?? SYSTEM_LIGHT_THEME.id,
	async (adapter) =>
		(await adapter.loadUserDefaultThemeId()) ??
		seedUserDefaultThemeId() ??
		SYSTEM_LIGHT_THEME.id,
	(adapter, id) => adapter.saveUserDefaultThemeId(id)
)

/** Which single managed theme the user has been granted edit access to,
 * after answering the administrator dialog for it.
 *
 * The honor-system half of managed themes: the app has no accounts, so the
 * gate is a dialog rather than an authorization check. Scoped to ONE theme
 * on purpose — a session-wide "unlocked" latch would let one "Yes,
 * proceed" quietly disarm the warning for every shared theme afterwards.
 * Deliberately NOT persisted, so a fresh tab re-locks. The two `isSystem`
 * themes are read-only regardless of what this holds. */
export const unlockedThemeIdAtom = atom<string | null>(null)

/** Which saved theme is applied to the visual currently being edited.
 * Persisted to the visual via {@link Visual.themeId}; the editor mirrors
 * the value here so the sidebar dropdown can read/write it without going
 * through the visuals atom. */
export const currentThemeIdAtom = atom<string | null>(null)

/** Data tray open/collapsed. Starts collapsed on a narrow (phone/tablet)
 * screen so opening a visual lands on the chart; see EditorLayout. */
export const drawerOpenAtom = atom<boolean>(
	!mediaQueryMatches(NARROW_LAYOUT_QUERY)
)

/** Whether the Reshape (wide→long) options panel is showing under Data.
 * Toggled by the data tray's "Reshape" button and the panel's own "Save and
 * close" button. Intentionally NOT persisted: this is transient menu
 * visibility — the reshape itself lives in `currentReshapeConfigAtom` and
 * applies whenever columns are combined, menu open or not. */
export const reshapePanelOpenAtom = atom<boolean>(false)

/** NARROW layouts only: whether the editor's left menu sheet is showing
 * over the chart (EditorLayout). Lives in an atom rather than layout state
 * so the data tray's Reshape button can open it — its options panel is
 * inside the sheet. Transient, like `reshapePanelOpenAtom`: every visit
 * starts with the sheet closed. Unused (never rendered) on wide layouts. */
export const editorSheetOpenAtom = atom<boolean>(false)

/** Black-and-white preview toggle. Wraps the chart canvas in `filter:
 * grayscale(1)` so the user can spot color-only encodings during an
 * accessibility pass. Intentionally NOT persisted: this is a transient
 * "what would this look like in B&W?" check, not a saved theme setting. */
export const blackAndWhiteModeAtom = atom<boolean>(false)

/** Accessibility check toggle (the header button beside the black-and-white
 * preview): while on, the editor inspects the rendered chart and lists what
 * may be inaccessible (AccessibilityCheckPanel). Transient like the B&W
 * preview — NOT persisted, never saved with a visual. */
export const accessibilityCheckAtom = atom<boolean>(false)

/** Which of the contrast model's two levels the accessibility check measures
 * text against: AA / AAA under WCAG 2, Lc 60 / Lc 75 under APCA. Transient,
 * resets to the lower level with the page. */
export const accessibilityCheckLevelAtom = atom<"AA" | "AAA">("AA")

/** The contrast model the accessibility check measures text with — the
 * Settings → Accessibility preference. Device-local (never saved with a
 * visual), and kept in step across tabs so an open editor picks up a change
 * made on the settings page in another one. */
export const contrastAlgorithmAtom = persistedAtom<ContrastAlgorithm>(
	loadContrastAlgorithm,
	saveContrastAlgorithm,
	watchContrastAlgorithm
)

/** The header's Info tips setting: paced helper tips, every tip at once,
 * or none (src/tips/infoTips.ts). Device-local and kept across sessions,
 * in step across tabs. */
export const infoTipsModeAtom = persistedAtom<InfoTipsMode>(
	loadInfoTipsMode,
	saveInfoTipsMode,
	watchInfoTipsMode
)

/** How many findings the open accessibility check currently lists — drives
 * the header button's count badge. Written only by AccessibilityCheckPanel;
 * 0 whenever the check is off. */
export const accessibilityFindingCountAtom = atom<number>(0)

/** Editor display zoom for a fixed canvas (the zoom controls over the gray
 * viewport). View-only and NOT persisted or saved with the visual: the
 * canvas lays out at its true size whatever this says. Reset to automatic
 * whenever a different visual opens (EditorLayout). */
export const fixedCanvasZoomAtom = atom<CanvasZoom>(null)

/** The categorical legend entry the pointer is currently hovering, used to
 * highlight matching marks and dim the rest (the "hover over legend to
 * highlight visual elements" option). `field` is the encoded field NAME and
 * `value` its stringified category. `node`, set only by a DIRECT mark hover
 * on a nested chart (packed circles / treemap / sunburst), is the hovered
 * node's key: those charts then emphasize that one node instead of its whole
 * series, while `field` / `value` still tell the legend which entry the node
 * belongs to. Intentionally NOT persisted:
 * transient pointer state, cleared on mouse-leave. `null` = nothing hovered. */
export const hoveredLegendEntryAtom = atom<{
	field: string
	value: string
	node?: string
} | null>(null)

export const currentVisualNameAtom = persistedAtom<string>(
	loadCurrentVisualName,
	saveCurrentVisualName
)

export const currentChannelConfigsAtom = persistedAtom<ChannelConfigs>(
	loadCurrentChannelConfigs,
	saveCurrentChannelConfigs
)

export const currentMapConfigAtom = persistedAtom<MapConfig>(
	loadCurrentMapConfig,
	saveCurrentMapConfig
)

/** Per-visual wide→long reshape (melt) of the bound dataset: which columns
 * are kept as IDs, which combine into the variable/value pair, and the two
 * new column names. Applied at view-resolution time (see
 * `currentDatasetViewAtom`); the stored dataset rows stay wide. */
export const currentReshapeConfigAtom = persistedAtom<ReshapeConfig>(
	loadCurrentReshapeConfig,
	saveCurrentReshapeConfig
)

/** Per-visual derived variables (math / combine text / if-else columns).
 * Applied as the LAST view stage (see `currentDatasetViewAtom`); the stored
 * dataset rows are never rewritten. */
export const currentDerivedVariablesAtom = persistedAtom<DerivedVariablesConfig>(
	loadCurrentDerivedVariables,
	saveCurrentDerivedVariables
)

/** Which derived variable the create/edit modal is showing. Transient and
 * intentionally NOT persisted (like `reshapePanelOpenAtom`): the modal is
 * menu state, the variables themselves live in
 * `currentDerivedVariablesAtom`. `null` = closed. */
export const derivedVariableEditorAtom = atom<
	null | { mode: "new" } | { mode: "edit"; id: string }
>(null)

export const currentLabelsAtom = persistedAtom<LabelsConfig>(
	loadCurrentLabels,
	saveCurrentLabels
)

/** The labels the chart DRAWS: `currentLabelsAtom` with every title
 * unchecked under "Titles shown" blanked (see `visibleLabels`). Renderers
 * read this; the sidebar edits `currentLabelsAtom` so hidden titles keep
 * their text for when they're re-checked. */
export const renderedLabelsAtom = atom((get) =>
	visibleLabels(get(currentLabelsAtom))
)

export const currentLegendConfigAtom = persistedAtom<LegendConfig>(
	loadCurrentLegend,
	saveCurrentLegend
)

export const currentTooltipConfigAtom = persistedAtom<TooltipConfig>(
	loadCurrentTooltip,
	saveCurrentTooltip
)

/** Per-visual Data Labels encoding (which dataset fields drive label x,
 * y, hue, size, text). Independent from `currentEncodingsAtom` so the
 * label layer can encode different fields than the main viz. */
export const currentDataLabelsEncodingsAtom =
	persistedAtom<DataLabelsEncodings>(
		loadCurrentDataLabelsEncodings,
		saveCurrentDataLabelsEncodings
	)

/** Per-visual Data Labels appearance + offsets + per-channel scale knobs
 * (color, font weight, x/y offset, size range, hue config). */
export const currentDataLabelsConfigAtom = persistedAtom<DataLabelsConfig>(
	loadCurrentDataLabelsConfig,
	saveCurrentDataLabelsConfig
)

/** Per-chart rectangle annotations (user-defined shaded regions or
 * highlight boxes overlaid on the plot). See `lib/annotationsConfig.ts`
 * for the data shape. */
export const currentAnnotationsAtom = persistedAtom<AnnotationsConfig>(
	loadCurrentAnnotations,
	saveCurrentAnnotations
)

/** Per-visual caption — a free-floating text box (long text) rendered inside
 * the plot SVG, defaulting to a centered position below the x-axis title. See
 * `lib/captionConfig.ts` for the data shape. */
export const currentCaptionConfigAtom = persistedAtom<CaptionConfig>(
	loadCurrentCaption,
	saveCurrentCaption
)

/** Per-visual data table — the optional HTML table rendered under the chart
 * (outside the layout solver and the fixed canvas). See
 * `lib/dataTableConfig.ts` for the data shape. */
export const currentDataTableConfigAtom = persistedAtom<DataTableConfig>(
	loadCurrentDataTable,
	saveCurrentDataTable
)

/** Per-visual screen-reader description (`description: null` = follow the
 * chart title + subtitle). See `lib/accessibilityConfig.ts`. */
export const currentAccessibilityConfigAtom =
	persistedAtom<AccessibilityConfig>(
		loadCurrentAccessibility,
		saveCurrentAccessibility
	)

export const saveStatusAtom = atom<"idle" | "saving">("idle")

/** Last rendered panel inner dimensions (in px). PlotCanvas writes this
 *  after each layout pass; the facet options sidebar reads it so the
 *  Panel width / Panel height inputs can step UP/DOWN from the current
 *  auto-sized value instead of jumping to 0/1 on the first arrow press.
 *  Null when no faceted chart is currently rendered. */
export const currentRenderedPanelInnerDimsAtom = atom<{
	widthPx: number
	heightPx: number
} | null>(null)

/** Inner-grid slack the fixed-aspect-ratio shrink freed, published by
 *  PlotCanvas after each layout pass (mirrors
 *  `currentRenderedPanelInnerDimsAtom`). ChartCanvas pulls edge legends
 *  inward by half of it so they hug the figure instead of the canvas
 *  edge. Always {0,0} when the ratio is off. */
export const currentRenderedFigureSlackAtom = atom<{
	x: number
	y: number
}>({ x: 0, y: 0 })

/** Where the solved plot sits inside its canvas, published by PlotCanvas
 *  after each layout pass: the distance (px) from each canvas edge to the
 *  plot — the union of every panel's plot rect, so a faceted grid counts as
 *  one. The legend aligns to this (its top edge to the plot's, its inside
 *  coordinates over the plot) instead of assuming the base margins, which
 *  stop being true the moment a tick label, a title or a facet strip grows
 *  one. `null` = no chart solved (the legend on its own in a split embed,
 *  an empty state): the legend then falls back to the base margins. */
export const currentRenderedPlotInsetsAtom = atom<{
	top: number
	right: number
	bottom: number
	left: number
} | null>(null)

/** The smallest chart area the chart still fits, published by PlotCanvas
 *  after each layout pass (`FacetLayoutSpec.fitFloor`): its title bands,
 *  base margins and panel gaps with everything soft given up. ChartCanvas
 *  keeps the chart area at least this large on the axis it shares with the
 *  legend, so a legend too big for the page gives way (it scrolls inside
 *  itself) before the chart is squeezed past the point where its canvas
 *  can no longer be its container. {0,0} = no floor (scroll mode, a pixel
 *  panel size, nothing solved yet). */
export const currentRenderedFitFloorAtom = atom<{
	width: number
	height: number
}>({ width: 0, height: 0 })

/** Counts PlotCanvas layout passes (bumped after every solve commits).
 *  ChartCanvas's CanvasMarginFrame measures the rendered ink on each bump
 *  — the only moment the DOM is guaranteed to reflect the latest spec —
 *  so a fixed-canvas margin can correct for the slack the layout left. */
export const currentRenderedLayoutVersionAtom = atom(0)

/** White space (px) the layout currently leaves between the fixed canvas
 *  edge and the nearest painted content on each side, measured by
 *  CanvasMarginFrame after each layout pass. The Aesthetics panel's
 *  margin inputs show it as the "auto" placeholder and step from it.
 *  Null when no fixed canvas is rendered (or nothing has been measured). */
export const currentRenderedCanvasSlackAtom = atom<{
	top: number
	right: number
	bottom: number
	left: number
} | null>(null)

/** Last rendered gradient-bar length (px along the bar's axis — height when
 *  the legend is stacked, width when horizontal). The legend's
 *  `GradientBarRamp` publishes it after each render so the Legend panel's
 *  "Bar length" input can show the auto size as its placeholder and step
 *  UP/DOWN from it instead of jumping to 0 on the first spinner press.
 *  Null until a gradient bar has rendered. */
export const currentRenderedGradientBarLengthAtom = atom<number | null>(null)

/** Rendered width (px) of the legend's inner box, published by `Legend`
 *  after each render, so the Legend panel's "Legend width" input can show
 *  the auto width as its placeholder and step from it on first interaction
 *  instead of jumping to 0. Null until a legend has rendered. */
export const currentRenderedLegendWidthAtom = atom<number | null>(null)

/** Natural (auto) height (px) of the legend's inner box — its height with
 *  the default entry-row spacing — published by `Legend` after each render
 *  for the "Legend height" input's placeholder / first-step start, like
 *  `currentRenderedLegendWidthAtom`. Null until a legend has rendered. */
export const currentRenderedLegendHeightAtom = atom<number | null>(null)

/** Smallest width / height (px) the legend box can shrink to before it stops
 *  changing — narrower, its content overflows (swatches and padding can't
 *  wrap); shorter, the entry rows hit their tightest spacing. Measured by
 *  `Legend` after each render; the Legend panel's width / height inputs use
 *  them as the stepper's `min`. Null until a legend has rendered. */
export const currentLegendMinWidthAtom = atom<number | null>(null)
export const currentLegendMinHeightAtom = atom<number | null>(null)

/** True while the Legend panel is mounted — the only consumer of the min
 *  width / height above. `Legend` runs those probes (a dozen synchronous
 *  reflows) only while it's set, so embeds, thumbnails and an editor with
 *  the panel closed never pay for them. */
export const legendSizeProbeWantedAtom = atom(false)

/** The angle (degrees) the x-axis RESOLVED for its tick labels while the
 *  stored `tickLabelAngle` is null (auto): -45 when the categorical
 *  auto-rotate kicked in, else 0. Published by `Axis` after each render so
 *  the X panel's Angle input can show it as its blank-field placeholder,
 *  step from it, and offer "set to 0" to pin the labels level. Only the
 *  front-pass x-axis of the current chart publishes; with several facet
 *  panels the last one rendered wins (they share a band estimate, so they
 *  agree in practice). Null until an x-axis has rendered. */
export const currentResolvedXTickLabelAngleAtom = atom<number | null>(null)

/** Effective top-left-anchored X of an AUTO (insideX = null) inside legend,
 *  published by ChartCanvas's InsideLegendLayout after each measure. The
 *  Legend panel's X input shows it as the placeholder so typing/stepping
 *  starts from where the auto upper-right placement actually put the legend
 *  instead of jumping it back to the left. Null until an auto inside legend
 *  has rendered. */
export const currentRenderedInsideAutoXAtom = atom<number | null>(null)

/** Where a PRESET legend (Right / Left / Top / Bottom) sits, as the X / Y
 *  that would put a floating legend's top-left corner on the same spot
 *  (`legendPlacedCoords`). Published by ChartCanvas after each layout. The
 *  Legend panel's X / Y inputs show it as their placeholders, and the first
 *  X or Y typed starts from it, so the legend moves from where it is. Null
 *  while the legend floats, is hidden, or no chart has been solved. */
export const currentRenderedLegendPlacedAtom = atom<{ x: number; y: number } | null>(null)

/** The measurements above, per legend box. The one shared box (`""`) is the
 *  atoms above; while legends are formatted separately each legend's box
 *  publishes its own under its lead key, and that legend's "Position and
 *  arrangement" controls read them. */
export type LegendBoxMeasures = {
	width: PrimitiveAtom<number | null>
	height: PrimitiveAtom<number | null>
	minWidth: PrimitiveAtom<number | null>
	minHeight: PrimitiveAtom<number | null>
	autoX: PrimitiveAtom<number | null>
	placed: PrimitiveAtom<{ x: number; y: number } | null>
}
const SHARED_LEGEND_BOX_MEASURES: LegendBoxMeasures = {
	width: currentRenderedLegendWidthAtom,
	height: currentRenderedLegendHeightAtom,
	minWidth: currentLegendMinWidthAtom,
	minHeight: currentLegendMinHeightAtom,
	autoX: currentRenderedInsideAutoXAtom,
	placed: currentRenderedLegendPlacedAtom,
}
const legendBoxMeasuresByKey = new Map<string, LegendBoxMeasures>()
export const legendBoxMeasures = (boxKey: string): LegendBoxMeasures => {
	if (boxKey === "") return SHARED_LEGEND_BOX_MEASURES
	let m = legendBoxMeasuresByKey.get(boxKey)
	if (!m) {
		m = {
			width: atom<number | null>(null),
			height: atom<number | null>(null),
			minWidth: atom<number | null>(null),
			minHeight: atom<number | null>(null),
			autoX: atom<number | null>(null),
			placed: atom<{ x: number; y: number } | null>(null),
		}
		legendBoxMeasuresByKey.set(boxKey, m)
	}
	return m
}

/** Last rendered caption box dimensions (in px) plus the canvas dims they
 *  were measured against. PlotCanvas writes this after each layout pass so the
 *  Caption panel's Width / Height inputs can step UP/DOWN from the current
 *  rendered size (converting to percent when that unit is selected) instead of
 *  jumping to 0/1 on the first arrow press. Null when no caption is rendered. */
export const currentRenderedCaptionBoxAtom = atom<{
	widthPx: number
	heightPx: number
	canvasWidth: number
	canvasHeight: number
} | null>(null)

/** Quick-start icon bar state. Tracks per-chart-type cycle position and a
 * "last set by scaffold" flag used to decide whether clicking another icon
 * needs a confirm prompt.
 *
 * Intentionally NOT persisted: each session starts at cycle position 0 for
 * every chart type, and the scaffold flag resets on reload. This keeps the
 * cycle predictable and avoids cross-session surprises. */
export type QuickStartState = {
	cyclePositions: Record<string, number>
	lastSetByScaffold: boolean
	/** The most recent scaffold: which button made it and the exact encodings
	 * object it wrote. The icon bar draws that button in brand purple only
	 * while `currentEncodingsAtom` still holds this same object, so the
	 * highlight drops on any hand edit of the encodings and on opening or
	 * starting another visual (both replace the object). */
	lastScaffold: { chartType: string; encodings: unknown } | null
}

const EMPTY_QUICK_START_STATE: QuickStartState = {
	cyclePositions: {},
	lastSetByScaffold: false,
	lastScaffold: null,
}

export const quickStartStateAtom = atom<QuickStartState>(
	EMPTY_QUICK_START_STATE
)
