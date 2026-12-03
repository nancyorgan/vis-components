import { renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { ReactNode } from "react"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { resolveDatasetView } from "../lib/resolveDatasetVersion"
import { SYSTEM_LIGHT_THEME } from "../lib/systemThemes"
import { labelsFromTheme } from "../lib/themeConfig"
import {
	emptyEncodings,
	type Dataset,
	type DatasetView,
	type Field,
	type Visual,
} from "../lib/types"
import { visualVersionId } from "../lib/visualDataVersions"
import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"

import {
	currentDatasetIdAtom,
	currentDerivedVariablesAtom,
	currentEncodingsAtom,
	currentFieldOverridesAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	visualsAtom,
	currentDataVersionIdsAtom,
} from "./atoms"
import { currentDatasetViewAtom } from "./useCurrentDatasetView"
import { EDIT_PLAN_OPTIONS, useSaveEditedData } from "./useEditDataset"

/** The Edit dialog's save, at the store level: every edit APPENDS a version
 *  to the bound data set for the open visual — imported data included; no
 *  data set is forked — what the new version keeps, and how renames ripple
 *  through the draft atoms, the derived variables and sibling visuals. The
 *  dialog's own smoke test covers the happy paths through the UI; this one
 *  pins the edges. */

beforeEach(() => {
	installInMemoryLocalStorage()
})
afterEach(() => {
	// nothing to restore: each test builds its own provider
})

const ID = "ds-edit-hook"

const FIELDS: Field[] = [
	{ name: "city", inferredType: "categorical" },
	{ name: "sales", inferredType: "quantitative" },
]

const ROWS_V1 = [
	{ city: "Lima", sales: "10" },
	{ city: "Quito", sales: "20" },
]
const ROWS_V2 = [
	{ city: "Lima", sales: "11" },
	{ city: "Quito", sales: "21" },
]

const twoVersions = (): Dataset =>
	buildDataset({
		id: ID,
		name: "sales",
		fields: FIELDS,
		versions: [
			{
				id: "v1",
				filename: "sales-jan.csv",
				rows: ROWS_V1,
				createdAt: 100,
				note: "January",
			},
			{ id: "v2", filename: "sales-feb.csv", rows: ROWS_V2, createdAt: 200 },
		],
	})

const visual = (id: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name: id,
	folderId: null,
	datasetId: null,
	createdAtVersionId: null,
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: labelsFromTheme(SYSTEM_LIGHT_THEME),
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
	...over,
})

const setup = (dataset: Dataset | null, init?: (s: TestStore) => void) => {
	let store: TestStore | null = null
	const wrapper = ({ children }: { children: ReactNode }) => (
		<TestProvider
			initializeState={(s) => {
				store = s
				if (dataset) {
					s.set(loadedDatasetsAtom, { [dataset.id]: dataset })
					s.set(currentDatasetIdAtom, dataset.id)
				}
				s.set(previewVersionIdAtom, null)
				init?.(s)
			}}
		>
			{children}
		</TestProvider>
	)
	const { result } = renderHook(() => useSaveEditedData(), { wrapper })
	return { save: result.current, store: store! }
}

/** A version of `dataset` as a view, as the Data tab (or a reopened
 *  filtered version) hands it to the save. */
const viewOf = (dataset: Dataset, versionId: string): DatasetView =>
	resolveDatasetView(dataset, versionId)!

/** The bound data set — always the one the editor started on: an edit
 *  never moves the editor to another data set. */
const bound = (store: TestStore) => {
	expect(store.get(currentDatasetIdAtom)).toBe(ID)
	return store.get(loadedDatasetsAtom)[ID]!
}

describe("an edit made from the library's Data tab", () => {
	it("appends a scoped version no visual holds, and leaves the editor alone", async () => {
		const other = buildDataset({
			id: "ds-in-editor",
			name: "other",
			fields: FIELDS,
			versions: [{ id: "o1", filename: "o.csv", rows: ROWS_V1, createdAt: 5 }],
		})
		const source = twoVersions()
		const { save, store } = setup(other, (s) => {
			s.set(loadedDatasetsAtom, { [other.id]: other, [source.id]: source })
		})
		const result = await save("city,sales\nLima,99\nQuito,20", {
			source: viewOf(source, "v1"),
			detached: true,
		})
		if (!result.ok) throw new Error(result.error)
		// The editor still holds what it held, with no list of its own.
		expect(store.get(currentDatasetIdAtom)).toBe(other.id)
		expect(store.get(currentDataVersionIdsAtom)).toBeNull()
		// No data set is made: the edit joins the one it was made from.
		expect(Object.keys(store.get(loadedDatasetsAtom)).sort()).toEqual(
			[ID, other.id].sort()
		)
		const ds = store.get(loadedDatasetsAtom)[ID]!
		expect(result).toEqual({
			ok: true,
			datasetId: ID,
			versionId: ds.versions[2]!.id,
			editedVersionId: ds.versions[2]!.id,
		})
		expect(ds.versions[2]).toMatchObject({
			filename: "Edited data",
			editedFrom: "v1",
			scoped: true,
			rows: [
				{ city: "Lima", sales: "99" },
				{ city: "Quito", sales: "20" },
			],
		})
		// Scoped and on no list: a visual with no list of its own doesn't
		// pick it up.
		expect(visualVersionId({}, ds)).toBe("v2")
	})

	it("leaves the editor's list alone even when it holds the same data set", async () => {
		const { save, store } = setup(twoVersions(), (s) =>
			s.set(currentDataVersionIdsAtom, ["v1", "v2"])
		)
		const result = await save("city,sales\nLima,99\nQuito,21", {
			source: viewOf(twoVersions(), "v2"),
			detached: true,
		})
		expect(result.ok).toBe(true)
		expect(bound(store).versions).toHaveLength(3)
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", "v2"])
		expect(store.get(currentDatasetViewAtom)?.versionId).toBe("v2")
	})
})

describe("plan options", () => {
	it("drops a deleted column and pins every matched type", () => {
		expect(EDIT_PLAN_OPTIONS).toEqual({ keepDropped: false, keepTypes: true })
	})
})

describe("refusals", () => {
	it("needs a loaded data set and parseable text", async () => {
		const none = setup(null)
		expect(await none.save("city,sales\nLima,1")).toEqual({
			ok: false,
			error: "No data set is loaded.",
		})
		const { save, store } = setup(twoVersions())
		const bad = await save("city,sales\n")
		expect(bad.ok).toBe(false)
		if (!bad.ok) expect(bad.error).toContain("at least one data row")
		// Nothing moved.
		expect(bound(store)).toEqual(twoVersions())
		expect(Object.keys(store.get(loadedDatasetsAtom))).toEqual([ID])
	})
})

describe("every edit appends a version for this visual", () => {
	it("is made from the version SHOWN, scoped, on this visual's list and drawn — no new data set", async () => {
		const { save, store } = setup(twoVersions(), (s) => {
			s.set(currentDataVersionIdsAtom, ["v1", "v2"])
			s.set(previewVersionIdAtom, "v1")
		})
		const result = await save("city,sales\nLima,10\nQuito,99")
		const ds = bound(store)
		expect(Object.keys(store.get(loadedDatasetsAtom))).toEqual([ID])
		expect(ds.versions).toHaveLength(3)
		const edited = ds.versions[2]!
		expect(result).toEqual({
			ok: true,
			datasetId: ID,
			versionId: edited.id,
			editedVersionId: edited.id,
		})
		expect(edited).toMatchObject({
			filename: "Edited data",
			editedFrom: "v1",
			scoped: true,
			rows: [
				{ city: "Lima", sales: "10" },
				{ city: "Quito", sales: "99" },
			],
		})
		expect(edited.transform).toBeUndefined()
		expect(ds.latestVersionId).toBe(edited.id)
		expect(ds.name).toBe("sales")
		// The stored versions are untouched.
		expect(ds.versions[0]).toEqual(twoVersions().versions[0])
		expect(ds.versions[1]).toEqual(twoVersions().versions[1])
		// This visual's list gains it and draws it.
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", "v2", edited.id])
		expect(store.get(previewVersionIdAtom)).toBeNull()
		expect(store.get(currentDatasetViewAtom)?.versionId).toBe(edited.id)
	})

	it("gives a visual with no list of its own a list", async () => {
		const { save, store } = setup(twoVersions())
		expect((await save("city,sales\nLima,1\nQuito,21")).ok).toBe(true)
		const ds = bound(store)
		expect(ds.versions[2]!.editedFrom).toBe("v2")
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", "v2", ds.versions[2]!.id])
	})

	it("keeps the derived variables and renames their {Field} tokens along with the header", async () => {
		const { save, store } = setup(twoVersions(), (s) => {
			s.set(currentEncodingsAtom, {
				...emptyEncodings(),
				y: { field: "sales" },
			})
			s.set(currentFieldOverridesAtom, { sales: "categorical" })
			s.set(currentDerivedVariablesAtom, {
				variables: [
					{
						id: "dv1",
						name: "double",
						kind: "math",
						math: { formula: "{sales} * 2" },
					},
				],
			})
		})
		const result = await save("city,revenue\nLima,11\nQuito,21")
		expect(result.ok).toBe(true)
		expect(store.get(currentEncodingsAtom).y.field).toBe("revenue")
		expect(store.get(currentFieldOverridesAtom)).toEqual({
			revenue: "categorical",
		})
		expect(
			store.get(currentDerivedVariablesAtom).variables[0]!.math!.formula
		).toBe("{revenue} * 2")
		// The view of the new version still computes the derived column.
		const view = store.get(currentDatasetViewAtom)!
		expect(view.fields.map((f) => f.name)).toEqual([
			"city",
			"revenue",
			"double",
		])
		expect(view.rows[0]!.double).toBe("22")
	})

	it("a rename reaches a sibling that doesn't hold the new version, which still reads its own versions", async () => {
		const { save, store } = setup(twoVersions(), (s) =>
			s.set(visualsAtom, [
				visual("sibling", {
					datasetId: ID,
					dataVersionIds: ["v1"],
					encodings: { ...emptyEncodings(), x: { field: "sales" } },
				}),
			])
		)
		expect((await save("city,revenue\nLima,11\nQuito,21")).ok).toBe(true)
		const ds = bound(store)
		const [sibling] = store.get(visualsAtom)
		// The rename is a property of the shared field list: the sibling's
		// encodings follow it, and its list is its own.
		expect(sibling!.encodings.x.field).toBe("revenue")
		expect(sibling!.dataVersionIds).toEqual(["v1"])
		expect(visualVersionId(sibling!, ds)).toBe("v1")
		// v1's rows keep their old key and answer to the new name.
		const v1 = resolveDatasetView(ds, "v1")!
		expect(v1.fields.map((f) => f.name)).toEqual(["city", "revenue"])
		expect(v1.rows.map((r) => r.revenue)).toEqual(["10", "20"])
		expect(ds.versions[0]!.rows).toBe(ROWS_V1)
	})

	it("a renamed field pinned to its former-name column still reads it in the version edited", async () => {
		const pinned: Dataset = buildDataset({
			id: ID,
			name: "sales",
			fields: [
				{ name: "city", inferredType: "categorical" },
				{
					name: "sales",
					inferredType: "quantitative",
					sourceNames: ["amount"],
				},
			],
			versions: [
				{
					id: "v1",
					filename: "sales.csv",
					// The upload carried BOTH names; the tiebreak bound the field to
					// the former-name column and pinned it.
					rows: [{ city: "Lima", amount: "10", sales: "x" }],
					createdAt: 0,
					keyAliases: { sales: "amount" },
				},
			],
		})
		const { save, store } = setup(pinned)
		expect((await save("city,revenue\nLima,12")).ok).toBe(true)
		const ds = bound(store)
		expect(ds.fields[1]).toEqual({
			name: "revenue",
			inferredType: "quantitative",
			sourceNames: ["amount", "sales"],
		})
		expect(resolveDatasetView(ds, "v1")!.rows[0]!.revenue).toBe("10")
		expect(store.get(currentDatasetViewAtom)!.rows[0]!.revenue).toBe("12")
	})

	it("drops a deleted column from the new version; the versions before keep it", async () => {
		const { save, store } = setup(twoVersions())
		expect((await save("city\nLima!\nQuito")).ok).toBe(true)
		const ds = bound(store)
		expect(ds.fields.map((f) => f.name)).toEqual(["city"])
		expect(ds.versions[0]!.fields?.map((f) => f.name)).toEqual(["city", "sales"])
		expect(ds.versions[1]!.fields?.map((f) => f.name)).toEqual(["city", "sales"])
		expect(store.get(currentDatasetViewAtom)!.rows[0]).toEqual({ city: "Lima!" })
		expect(resolveDatasetView(ds, "v2")!.rows[0]).toEqual(ROWS_V2[0])
	})

	it("reads a column swapped for another as a rename (the in-place header bias)", async () => {
		const { save, store } = setup(twoVersions())
		expect((await save("city,note\nLima,a\nQuito,b")).ok).toBe(true)
		const ds = bound(store)
		expect(ds.fields.map((f) => f.name)).toEqual(["city", "note"])
		expect(ds.fields[1]!.sourceNames).toEqual(["sales"])
	})

	it("pins a quantitative field's type even when the edit puts text in it", async () => {
		const { save, store } = setup(twoVersions())
		expect((await save("city,sales\nLima,n/a\nQuito,21")).ok).toBe(true)
		expect(bound(store).fields[1]!.inferredType).toBe("quantitative")
	})

	it("renames the header on sibling visuals bound to the data set, not on others", async () => {
		const { save, store } = setup(twoVersions(), (s) =>
			s.set(visualsAtom, [
				visual("sibling", {
					datasetId: ID,
					encodings: { ...emptyEncodings(), x: { field: "sales" } },
				}),
				visual("other", {
					datasetId: "ds-other",
					encodings: { ...emptyEncodings(), x: { field: "sales" } },
				}),
			])
		)
		expect((await save("city,revenue\nLima,11\nQuito,21")).ok).toBe(true)
		const [sibling, other] = store.get(visualsAtom)
		expect(sibling!.encodings.x.field).toBe("revenue")
		expect(other!.encodings.x.field).toBe("sales")
		expect(bound(store).fields[1]).toEqual({
			name: "revenue",
			inferredType: "quantitative",
			sourceNames: ["sales"],
		})
	})
})

describe("filters", () => {
	const noQuito = [
		{ field: "city", filter: { kind: "values" as const, excluded: ["Quito"] } },
	]
	const SHOWN = "city,sales\nLima,11\nQuito,21"

	it("saves filters alone as one filtered version, offering no new data", async () => {
		const { save, store } = setup(twoVersions())
		const result = await save(SHOWN, { filters: noQuito, edited: false })
		const ds = bound(store)
		expect(ds.versions).toHaveLength(3)
		const filtered = ds.versions[2]!
		expect(result).toEqual({ ok: true, datasetId: ID, versionId: filtered.id })
		expect(filtered).toMatchObject({
			filename: "Filtered data",
			editedFrom: "v2",
			transform: { filter: noQuito },
			rows: [{ city: "Lima", sales: "11" }],
			scoped: true,
		})
		expect(ds.latestVersionId).toBe(filtered.id)
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", "v2", filtered.id])
		expect(store.get(currentDatasetViewAtom)?.rows).toHaveLength(1)
	})

	it("saves hand edits over every row, then the filters as a version on top", async () => {
		const { save, store } = setup(twoVersions())
		const result = await save("city,sales\nLima,99\nQuito,21", {
			filters: noQuito,
			edited: true,
		})
		const ds = bound(store)
		expect(ds.versions).toHaveLength(4)
		const [, , edited, filtered] = ds.versions
		expect(edited).toMatchObject({
			filename: "Edited data",
			editedFrom: "v2",
			rows: [
				{ city: "Lima", sales: "99" },
				{ city: "Quito", sales: "21" },
			],
		})
		expect(edited!.transform).toBeUndefined()
		expect(filtered).toMatchObject({
			filename: "Filtered data",
			editedFrom: edited!.id,
			rows: [{ city: "Lima", sales: "99" }],
		})
		expect(ds.latestVersionId).toBe(filtered!.id)
		// The hand edit is the new data; the filter on top is this visual's.
		expect(result).toEqual({
			ok: true,
			datasetId: ID,
			versionId: filtered!.id,
			editedVersionId: edited!.id,
		})
		expect(store.get(currentDataVersionIdsAtom)).toEqual([
			"v1",
			"v2",
			edited!.id,
			filtered!.id,
		])
		expect(store.get(currentDatasetViewAtom)?.versionId).toBe(filtered!.id)
	})

	it("a filtered version reopened over its source saves onto THIS visual's list", async () => {
		const withFilter = (): Dataset =>
			buildDataset({
				id: ID,
				name: "sales",
				fields: FIELDS,
				versions: [
					{ id: "v1", filename: "sales.csv", rows: ROWS_V1, createdAt: 0 },
					{
						id: "v2",
						filename: "Filtered data",
						rows: [ROWS_V1[0]!],
						createdAt: 1,
						editedFrom: "v1",
						transform: { filter: noQuito },
						scoped: true,
					},
				],
			})
		const { save, store } = setup(withFilter(), (s) =>
			s.set(currentDataVersionIdsAtom, ["v1", "v2"])
		)
		// The dialog reopens v2 over v1's rows with its filter set; a cell
		// edit keeps the filter.
		const result = await save("city,sales\nLima,15\nQuito,20", {
			source: viewOf(withFilter(), "v1"),
			filters: noQuito,
			edited: true,
		})
		expect(result.ok).toBe(true)
		const ds = bound(store)
		const [, , edited, filtered] = ds.versions
		expect(edited).toMatchObject({ editedFrom: "v1", scoped: true })
		expect(filtered).toMatchObject({ editedFrom: edited!.id, scoped: true })
		expect(store.get(currentDataVersionIdsAtom)).toEqual([
			"v1",
			"v2",
			edited!.id,
			filtered!.id,
		])
		expect(store.get(currentDatasetViewAtom)?.rows).toEqual([{ city: "Lima", sales: "15" }])
	})

	it("refuses a save with neither edits nor filters", async () => {
		const { save } = setup(twoVersions())
		expect(await save(SHOWN, { edited: false })).toEqual({
			ok: false,
			error: "Nothing has changed.",
		})
	})
})
