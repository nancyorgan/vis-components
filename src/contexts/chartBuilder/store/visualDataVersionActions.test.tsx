import { act, cleanup, renderHook } from "@testing-library/react"
import { useAtomCallback } from "jotai/utils"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { duplicateVisual } from "../lib/duplicateVisual"
import { SYSTEM_LIGHT_THEME } from "../lib/systemThemes"
import { labelsFromTheme } from "../lib/themeConfig"
import { emptyEncodings, type Dataset, type Field, type Visual } from "../lib/types"
import { visualVersionId } from "../lib/visualDataVersions"

import { useAppendImportVersion } from "./appendImportVersion"
import { bindDatasetToDraft } from "./bindDatasetToDraft"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentDrawnVersionIdAtom,
	currentVisualIdAtom,
	currentVisualVersionIdsAtom,
	datasetIndexAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	visualsAtom,
} from "./atoms"
import { COALESCE_MS, useEditorHistory, useRedo, useUndo } from "./editorHistory"
import { useLoadVisual, useSaveVisual } from "./saveVisual"
import {
	currentDatasetStatusAtom,
	currentRawDatasetViewAtom,
} from "./useCurrentDatasetView"
import { useSaveEditedData } from "./useEditDataset"
import {
	useAddDataVersionsToVisual,
	useRemoveDataVersionFromVisual,
} from "./visualDataVersionActions"

/** Each visual keeps its own list of the data versions it holds, at the
 *  store level: adding data while one visual is open (a duplicate included)
 *  never changes another, removing an entry never touches the data set, and
 *  both save, load and undo with the visual. */

beforeEach(() => {
	installInMemoryLocalStorage()
})
afterEach(() => {
	cleanup()
	vi.restoreAllMocks()
})

const FIELDS: Field[] = [
	{ name: "city", inferredType: "categorical" },
	{ name: "sales", inferredType: "quantitative" },
]
const ID = "ds-shared"

/** One imported version, as a fresh upload creates it (unscoped). */
const shared = (): Dataset =>
	buildDataset({
		id: ID,
		name: "sales",
		fields: FIELDS,
		versions: [
			{
				id: "v1",
				filename: "2024.csv",
				rows: [{ city: "Lima", sales: "10" }],
				createdAt: 1,
			},
		],
	})

const visual = (id: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name: id,
	folderId: null,
	datasetId: ID,
	createdAtVersionId: "v1",
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: labelsFromTheme(SYSTEM_LIGHT_THEME),
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
	...over,
})

const UPLOAD_2025 = {
	filename: "2025.csv",
	fields: FIELDS,
	rows: [{ city: "Lima", sales: "12" }],
}

const mount = (seed: (s: TestStore) => void) => {
	const captured: { store?: TestStore } = {}
	const { result } = renderHook(
		() => {
			useEditorHistory()
			return {
				load: useLoadVisual(),
				save: useSaveVisual(),
				append: useAppendImportVersion(),
				remove: useRemoveDataVersionFromVisual(),
				add: useAddDataVersionsToVisual(),
				saveEdited: useSaveEditedData(),
				bind: useAtomCallback((get, set, id: string, body: Dataset | null) =>
					bindDatasetToDraft(get, set, id, body)
				),
				undo: useUndo(),
				redo: useRedo(),
			}
		},
		{
			wrapper: ({ children }: { children: ReactNode }) => (
				<TestProvider
					initializeState={(s) => {
						captured.store = s
						s.set(currentVisualIdAtom, null)
						s.set(currentDatasetIdAtom, null)
						s.set(currentDataVersionIdsAtom, null)
						s.set(previewVersionIdAtom, null)
						seed(s)
					}}
				>
					{children}
				</TestProvider>
			),
		}
	)
	return { result, store: captured.store! }
}

const saved = (store: TestStore, id: string) =>
	store.get(visualsAtom).find((v) => v.id === id)!
const drawnBy = (store: TestStore, id: string) =>
	visualVersionId(saved(store, id), store.get(datasetIndexAtom)[ID])

describe("a duplicate's data is its own", () => {
	it("adding data in the copy leaves the original drawing what it drew; removing an entry keeps it in the data set", async () => {
		const original = visual("vs-original")
		const copy = duplicateVisual(original, 2)
		const { result, store } = mount((s) => {
			s.set(loadedDatasetsAtom, { [ID]: shared() })
			s.set(visualsAtom, [original, copy])
		})
		// The copy carries no list, exactly like the original.
		expect(copy.dataVersionIds).toBeUndefined()

		// Open the copy and add a file as a new data version.
		await act(async () => {
			expect(await result.current.load(copy.id)).toBe(true)
		})
		let appended: Awaited<ReturnType<typeof result.current.append>> | undefined
		await act(async () => {
			appended = await result.current.append(ID, UPLOAD_2025)
		})
		expect(appended?.ok).toBe(true)
		const newId = appended?.ok ? appended.importedVersionId : ""
		await act(async () => {
			await result.current.save()
		})

		const ds = store.get(loadedDatasetsAtom)[ID]!
		expect(ds.versions.map((v) => v.id)).toEqual(["v1", newId])
		expect(ds.versions[1]!.scoped).toBe(true)
		// The copy draws the new version; the original still draws v1.
		expect(saved(store, copy.id).dataVersionIds).toEqual(["v1", newId])
		expect(drawnBy(store, copy.id)).toBe(newId)
		expect(saved(store, original.id)).toEqual(original)
		expect(drawnBy(store, original.id)).toBe("v1")

		// Take v1 off the copy's list: the data set keeps it, and the
		// original — which still draws it — is untouched.
		act(() => {
			expect(result.current.remove("v1")).toEqual({ ok: true, dataVersionIds: [newId] })
		})
		await act(async () => {
			await result.current.save()
		})
		expect(store.get(loadedDatasetsAtom)[ID]!.versions.map((v) => v.id)).toEqual([
			"v1",
			newId,
		])
		expect(saved(store, copy.id).dataVersionIds).toEqual([newId])
		expect(drawnBy(store, copy.id)).toBe(newId)
		expect(saved(store, original.id)).toEqual(original)
		expect(drawnBy(store, original.id)).toBe("v1")

		// Reopening the original: it holds v1 only.
		await act(async () => {
			await result.current.load(original.id)
		})
		expect(store.get(currentDataVersionIdsAtom)).toBeNull()
		expect(store.get(currentVisualVersionIdsAtom)).toEqual(["v1"])
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v1")
		expect(store.get(currentRawDatasetViewAtom)).toMatchObject({
			versionId: "v1",
			versionIndex: 1,
			totalVersions: 1,
			isLatest: true,
		})
	})

	it("a hand edit appended in the copy is the copy's alone", async () => {
		// A working copy (already holds a hand edit): an edit APPENDS.
		const working = buildDataset({
			id: ID,
			name: "sales (edited)",
			fields: FIELDS,
			versions: [
				{ id: "v1", filename: "2024.csv", rows: [{ city: "Lima", sales: "10" }], createdAt: 1 },
				{
					id: "v2",
					filename: "Edited data",
					rows: [{ city: "Lima", sales: "11" }],
					createdAt: 2,
					editedFrom: "v1",
				},
			],
		})
		const original = visual("vs-original")
		const copy = duplicateVisual(original, 2)
		const { result, store } = mount((s) => {
			s.set(loadedDatasetsAtom, { [ID]: working })
			s.set(visualsAtom, [original, copy])
		})
		await act(async () => {
			await result.current.load(copy.id)
		})
		let edited: Awaited<ReturnType<typeof result.current.saveEdited>> | undefined
		await act(async () => {
			edited = await result.current.saveEdited("city,sales\nLima,99")
		})
		expect(edited).toMatchObject({ ok: true, datasetId: ID })
		const v3 = edited?.ok ? edited.versionId : ""
		await act(async () => {
			await result.current.save()
		})
		const ds = store.get(loadedDatasetsAtom)[ID]!
		expect(ds.versions.find((v) => v.id === v3)?.scoped).toBe(true)
		expect(saved(store, copy.id).dataVersionIds).toEqual(["v1", "v2", v3])
		expect(drawnBy(store, copy.id)).toBe(v3)
		expect(drawnBy(store, original.id)).toBe("v2")
	})
})

describe("removeDataVersionFromVisual", () => {
	const twoListed = (s: TestStore) => {
		s.set(loadedDatasetsAtom, {
			[ID]: {
				...shared(),
				versions: [
					...shared().versions,
					{ id: "v2", filename: "2025.csv", rows: [], createdAt: 2, scoped: true },
				],
				latestVersionId: "v2",
			},
		})
		s.set(currentDatasetIdAtom, ID)
		s.set(currentDataVersionIdsAtom, ["v1", "v2"])
	}

	it("refuses the only entry and an id not listed", () => {
		const { result, store } = mount(twoListed)
		act(() => {
			expect(result.current.remove("nope")).toEqual({ ok: false, reason: "absent" })
		})
		act(() => {
			expect(result.current.remove("v1")).toEqual({ ok: true, dataVersionIds: ["v2"] })
		})
		// The only entry (the one drawn) stays: a visual always holds one.
		act(() => {
			expect(result.current.remove("v2")).toEqual({ ok: false, reason: "last" })
		})
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v2"])
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v2")
	})

	it("removes the entry drawn and draws the last remaining entry", () => {
		const threeListed = (s: TestStore) => {
			twoListed(s)
			s.set(loadedDatasetsAtom, {
				[ID]: {
					...shared(),
					versions: [
						...shared().versions,
						{ id: "v2", filename: "2025.csv", rows: [], createdAt: 2, scoped: true },
						{ id: "v3", filename: "2026.csv", rows: [], createdAt: 3, scoped: true },
					],
					latestVersionId: "v3",
				},
			})
			s.set(currentDataVersionIdsAtom, ["v1", "v2", "v3"])
		}
		// The last entry drawn: the one before it is the new last.
		const last = mount(threeListed)
		expect(last.store.get(currentDrawnVersionIdAtom)).toBe("v3")
		act(() => {
			expect(last.result.current.remove("v3")).toEqual({
				ok: true,
				dataVersionIds: ["v1", "v2"],
			})
		})
		expect(last.store.get(currentDrawnVersionIdAtom)).toBe("v2")
		expect(last.store.get(previewVersionIdAtom)).toBeNull()
		cleanup()

		// A picked entry drawn: it falls back to the last entry too.
		const picked = mount((s) => {
			threeListed(s)
			s.set(previewVersionIdAtom, "v1")
		})
		act(() => {
			expect(picked.result.current.remove("v1")).toEqual({
				ok: true,
				dataVersionIds: ["v2", "v3"],
			})
		})
		expect(picked.store.get(currentDrawnVersionIdAtom)).toBe("v3")
		expect(picked.store.get(previewVersionIdAtom)).toBeNull()
		// The data set is untouched.
		expect(picked.store.get(loadedDatasetsAtom)[ID]!.versions.map((v) => v.id)).toEqual([
			"v1",
			"v2",
			"v3",
		])
	})

	it("needs a bound data set", () => {
		const { result } = mount(() => {})
		act(() => {
			expect(result.current.remove("v1")).toEqual({ ok: false, reason: "no-data" })
		})
	})

	it("keeps drawing the picked entry", () => {
		const { result, store } = mount((s) => {
			twoListed(s)
			s.set(previewVersionIdAtom, "v1")
		})
		act(() => {
			expect(result.current.remove("v2")).toEqual({ ok: true, dataVersionIds: ["v1"] })
		})
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v1")
		// The data set is untouched.
		expect(store.get(loadedDatasetsAtom)[ID]!.versions.map((v) => v.id)).toEqual(["v1", "v2"])
	})
})

describe("addDataVersionsToVisual", () => {
	/** v2 is another visual's (scoped); the open visual has no list. */
	const seed = (s: TestStore) => {
		s.set(loadedDatasetsAtom, {
			[ID]: {
				...shared(),
				versions: [
					...shared().versions,
					{ id: "v2", filename: "2025.csv", rows: [], createdAt: 2, scoped: true },
				],
				latestVersionId: "v2",
			},
		})
		s.set(currentDatasetIdAtom, ID)
	}

	it("puts an existing version on the list, keeping what is drawn unless told", () => {
		const { result, store } = mount(seed)
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v1")
		act(() => {
			expect(result.current.add(["v2"])).toEqual({ ok: true, dataVersionIds: ["v1", "v2"] })
		})
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v1")
		act(() => {
			result.current.add(["v2"], "v2")
		})
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v2")
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", "v2"])
	})

	it("puts a removed entry back and draws the last on request", () => {
		const { result, store } = mount((s) => {
			seed(s)
			s.set(currentDataVersionIdsAtom, ["v2"])
		})
		act(() => {
			result.current.add(["v1"], "last")
		})
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v2", "v1"])
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v1")
	})

	it("refuses ids that aren't versions of the bound data set", () => {
		const { result, store } = mount(seed)
		act(() => {
			expect(result.current.add(["elsewhere"])).toEqual({ ok: false, reason: "unknown" })
		})
		expect(store.get(currentDataVersionIdsAtom)).toBeNull()
	})
})

describe("undo", () => {
	it("puts back the list an append or a removal changed", async () => {
		vi.spyOn(Date, "now").mockReturnValue(100_000)
		const later = () => {
			const now = Date.now() + COALESCE_MS + 1
			vi.spyOn(Date, "now").mockReturnValue(now)
		}
		const { result, store } = mount((s) => {
			s.set(loadedDatasetsAtom, { [ID]: shared() })
			s.set(currentDatasetIdAtom, ID)
		})
		later()
		let newId = ""
		await act(async () => {
			const r = await result.current.append(ID, UPLOAD_2025)
			newId = r.ok ? r.importedVersionId : ""
		})
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", newId])
		later()
		act(() => {
			result.current.remove("v1")
		})
		expect(store.get(currentDataVersionIdsAtom)).toEqual([newId])

		act(() => {
			result.current.undo()
		})
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", newId])
		act(() => {
			result.current.undo()
		})
		// Back to no list of its own: drawing v1 again. The appended version
		// stays in the data set; the visual simply doesn't hold it.
		expect(store.get(currentDataVersionIdsAtom)).toBeNull()
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v1")
		expect(store.get(loadedDatasetsAtom)[ID]!.versions).toHaveLength(2)
		act(() => {
			result.current.redo()
		})
		expect(store.get(currentDrawnVersionIdAtom)).toBe(newId)
	})

	it("puts back the entry drawn", () => {
		vi.spyOn(Date, "now").mockReturnValue(100_000)
		const { result, store } = mount((s) => {
			s.set(loadedDatasetsAtom, { [ID]: shared() })
			s.set(currentDatasetIdAtom, ID)
			s.set(currentDataVersionIdsAtom, ["v1"])
		})
		vi.spyOn(Date, "now").mockReturnValue(100_000 + COALESCE_MS + 1)
		act(() => {
			store.set(previewVersionIdAtom, "v1")
		})
		act(() => {
			result.current.undo()
		})
		expect(store.get(previewVersionIdAtom)).toBeNull()
	})
})

describe("binding another data set", () => {
	it("starts the visual over with no list of its own, drawing that data set's last unscoped version", () => {
		const other: Dataset = buildDataset({
			id: "ds-other",
			name: "other",
			fields: FIELDS,
			versions: [
				{ id: "o1", filename: "o.csv", rows: [], createdAt: 1 },
				{ id: "o2", filename: "o2.csv", rows: [], createdAt: 2, scoped: true },
			],
		})
		const { result, store } = mount((s) => {
			s.set(loadedDatasetsAtom, { [ID]: shared(), "ds-other": other })
			s.set(currentDatasetIdAtom, ID)
			s.set(currentDataVersionIdsAtom, ["v1"])
			s.set(previewVersionIdAtom, "v1")
		})
		act(() => {
			result.current.bind("ds-other", other)
		})
		expect(store.get(currentDataVersionIdsAtom)).toBeNull()
		expect(store.get(previewVersionIdAtom)).toBeNull()
		// o2 is another visual's: not the data set's latest for this one.
		expect(store.get(currentDrawnVersionIdAtom)).toBe("o1")
	})
})

/** Data is never substituted: a visual holds its own versions or nothing. */
describe("a visual whose data versions were deleted", () => {
	/** v1 came with the data set; o1 is another visual's (scoped) and the
	 *  data set's latest. */
	const withOther = (): Dataset => {
		const base = shared()
		return {
			...base,
			versions: [
				...base.versions,
				{
					id: "o1",
					filename: "other.csv",
					rows: [{ city: "Quito", sales: "99" }],
					createdAt: 2,
					scoped: true,
				},
			],
			latestVersionId: "o1",
		}
	}

	it("draws nothing — not the unscoped versions, not the data set's latest — until a version is added", async () => {
		const { result, store } = mount((s) => {
			s.set(loadedDatasetsAtom, { [ID]: withOther() })
			s.set(visualsAtom, [visual("A", { dataVersionIds: ["gone"] })])
		})
		await act(async () => {
			await result.current.load("A")
		})
		expect(store.get(currentVisualVersionIdsAtom)).toEqual([])
		expect(store.get(currentDrawnVersionIdAtom)).toBeNull()
		expect(store.get(currentRawDatasetViewAtom)).toBeUndefined()
		expect(store.get(currentDatasetStatusAtom)).toBe("no-versions")

		// The recovery: a version from the data library joins its list.
		act(() => {
			result.current.add(["v1"], "v1")
		})
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1"])
		expect(store.get(currentRawDatasetViewAtom)?.versionId).toBe("v1")
		expect(store.get(currentDatasetStatusAtom)).toBe("ready")
	})

	it("a new draft bound to a data set with only scoped versions takes its latest onto its own list", () => {
		const onlyScoped: Dataset = {
			...withOther(),
			versions: withOther().versions.filter((v) => v.id === "o1"),
		}
		const { result, store } = mount((s) => {
			s.set(loadedDatasetsAtom, { [ID]: onlyScoped })
		})
		act(() => {
			result.current.bind(ID, onlyScoped)
		})
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["o1"])
		expect(store.get(currentDrawnVersionIdAtom)).toBe("o1")
		// With unscoped versions the draft keeps no list, as before.
		act(() => {
			result.current.bind(ID, withOther())
		})
		expect(store.get(currentDataVersionIdsAtom)).toBeNull()
	})
})
