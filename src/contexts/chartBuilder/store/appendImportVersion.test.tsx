import { renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import type { ReactNode } from "react"
import { resolveDatasetView } from "../lib/resolveDatasetVersion"
import type { Dataset } from "../lib/types"
import { WIDE, WIDE_ROWS, chainDataset } from "../lib/versionReplay.fixtures"
import { visualVersionIds } from "../lib/visualDataVersions"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"

import { findIdenticalImport, useAppendImportVersion } from "./appendImportVersion"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "./atoms"
import {
	currentDatasetViewAtom,
	currentRawDatasetViewAtom,
	materializedDerivedAtom,
} from "./useCurrentDatasetView"

/** Uploading a fresh file into a working copy, at the store level: the
 *  import lands as a version, the chain's reshape and derived variables are
 *  re-done over it one version per step, the hand edit's column and the
 *  variable that read it are left out and named, and the editor follows the
 *  data set to the re-applied latest. */

beforeEach(() => {
	installInMemoryLocalStorage()
})

/** The editor bound to `dataset`, drawing `pick` (null = the last entry of
 *  its list) from `list` (null = no list of its own). */
const setup = (
	dataset: Dataset,
	pick: string | null = null,
	list: string[] | null = null
) => {
	let store: TestStore | null = null
	const wrapper = ({ children }: { children: ReactNode }) => (
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(loadedDatasetsAtom, { [dataset.id]: dataset })
				s.set(currentDatasetIdAtom, dataset.id)
				s.set(currentDataVersionIdsAtom, list)
				s.set(previewVersionIdAtom, pick)
			}}
		>
			{children}
		</TestProvider>
	)
	const { result } = renderHook(() => useAppendImportVersion(), { wrapper })
	return { append: result.current, store: store! }
}

const FRESH = {
	filename: "2025.csv",
	fields: [
		{ name: "Year", inferredType: "categorical" as const },
		{ name: "Jan", inferredType: "quantitative" as const },
		{ name: "Feb", inferredType: "quantitative" as const },
		{ name: "Mar", inferredType: "quantitative" as const },
	],
	rows: [{ Year: "2025", Jan: "10", Feb: "20", Mar: "30" }],
}

const names = (fields: ReadonlyArray<{ name: string }>) => fields.map((f) => f.name)

describe("appendImportVersion", () => {
	it("appends the import and replays the chain over it, skipping the hand edit's reader", async () => {
		const { append, store } = setup(chainDataset(), "v5")
		const result = await append("ds-chain", FRESH)
		expect(result).toMatchObject({ ok: true, replayed: 2, skipped: ["Tagged"] })

		const ds = store.get(loadedDatasetsAtom)["ds-chain"]!
		expect(ds.versions).toHaveLength(8)
		const [raw, reshaped, derived] = ds.versions.slice(5)
		// The raw upload: an import (no editedFrom), keeping its own wide
		// columns — the root's plus the net-new one.
		expect(raw).toMatchObject({ filename: "2025.csv", rows: FRESH.rows })
		expect(raw!.editedFrom).toBeUndefined()
		expect(names(raw!.fields!)).toEqual(["Year", "Jan", "Feb", "Mar"])
		// The reshape, re-done: melted rows, the transform recorded.
		expect(reshaped).toMatchObject({
			filename: "Reshaped data",
			editedFrom: raw!.id,
			transform: { reshape: { meltFields: ["Jan", "Feb"] } },
		})
		expect(reshaped!.rows).toEqual([
			{ Year: "2025", month: "Jan", sales: "10" },
			{ Year: "2025", month: "Feb", sales: "20" },
		])
		expect(names(reshaped!.fields!)).toEqual(["Year", "month", "sales"])
		// The derived variable, re-done over the fresh melt; the one that
		// read the hand-added column is named as left out.
		expect(derived).toMatchObject({
			filename: "Derived data",
			editedFrom: reshaped!.id,
			transform: { skipped: ["Tagged"] },
		})
		expect(derived!.transform?.added?.map((v) => v.name)).toEqual(["Double"])
		expect(derived!.rows.map((r) => r.Double)).toEqual(["20", "40"])
		expect(derived!.fields).toBeUndefined()
		expect(ds.latestVersionId).toBe(derived!.id)
		expect(names(ds.fields)).toEqual(["Year", "month", "sales", "Double"])
		// The versions before the import keep the columns they had.
		expect(names(ds.versions[4]!.fields!)).toEqual([
			"Year",
			"month",
			"sales",
			"Notes",
			"Double",
			"Tagged",
		])

		// The editor follows: latest, re-applied table, ƒ on the column.
		expect(store.get(previewVersionIdAtom)).toBeNull()
		const view = store.get(currentDatasetViewAtom)!
		expect(view.versionId).toBe(derived!.id)
		expect(names(view.fields)).toEqual(["Year", "month", "sales", "Double"])
		expect([...store.get(materializedDerivedAtom).keys()]).toEqual(["Double"])
	})

	it("rejects an upload missing a root column, against the root's columns", async () => {
		const { append, store } = setup(chainDataset())
		const result = await append("ds-chain", {
			...FRESH,
			fields: FRESH.fields.filter((f) => f.name !== "Feb"),
		})
		expect(result).toEqual({
			ok: false,
			error: "Cannot add as a new version: missing column: `Feb`.",
		})
		expect(store.get(loadedDatasetsAtom)["ds-chain"]!.versions).toHaveLength(5)
	})

	it("simply appends to a data set of plain imports", async () => {
		const plain: Dataset = {
			...chainDataset(),
			id: "ds-plain",
			fields: chainDataset().versions[0]!.fields!,
			versions: [{ ...chainDataset().versions[0]!, fields: undefined }],
			latestVersionId: "v1",
		}
		const { append, store } = setup(plain)
		const result = await append("ds-plain", FRESH)
		expect(result).toMatchObject({ ok: true, replayed: 0, skipped: [] })
		const ds = store.get(loadedDatasetsAtom)["ds-plain"]!
		expect(ds.versions).toHaveLength(2)
		expect(ds.latestVersionId).toBe(ds.versions[1]!.id)
		expect(names(ds.fields)).toEqual(["Year", "Jan", "Feb", "Mar"])
	})

	it("re-does the chain of the version the visual draws, not the data set's latest", async () => {
		// The visual draws the import itself (v1): nothing to re-do, even
		// though the data set's latest (v5) is a reshaped, derived table.
		const { append, store } = setup(chainDataset(), "v1")
		const result = await append("ds-chain", FRESH)
		expect(result).toMatchObject({ ok: true, replayed: 0, skipped: [] })
		const ds = store.get(loadedDatasetsAtom)["ds-chain"]!
		expect(ds.versions).toHaveLength(6)
		expect(names(store.get(currentDatasetViewAtom)!.fields)).toEqual([
			"Year",
			"Jan",
			"Feb",
			"Mar",
		])
	})

	it("scopes every version it makes and lists them on the open visual only", async () => {
		const { append, store } = setup(chainDataset(), "v5")
		await append("ds-chain", FRESH)
		const ds = store.get(loadedDatasetsAtom)["ds-chain"]!
		const made = ds.versions.slice(5)
		expect(made.map((v) => v.scoped)).toEqual([true, true, true])
		// The older versions are untouched: still unscoped.
		expect(ds.versions.slice(0, 5).every((v) => v.scoped === undefined)).toBe(true)
		// The open visual's legacy list is materialized, then gains the three.
		expect(store.get(currentDataVersionIdsAtom)).toEqual([
			"v1",
			"v2",
			"v3",
			"v4",
			"v5",
			...made.map((v) => v.id),
		])
		expect(store.get(previewVersionIdAtom)).toBeNull()
		expect(store.get(currentRawDatasetViewAtom)).toMatchObject({
			versionId: made[2]!.id,
			versionIndex: 8,
			totalVersions: 8,
			isLatest: true,
		})
		// Any other visual on the data set — no list of its own — still holds
		// exactly what it held.
		expect(visualVersionIds({}, ds)).toEqual(["v1", "v2", "v3", "v4", "v5"])
	})

	it("appends after the visual's own list, keeping its order", async () => {
		const { append, store } = setup(chainDataset(), null, ["v1", "v3"])
		const result = await append("ds-chain", { ...FRESH, filename: "again.csv" })
		expect(result.ok).toBe(true)
		const ds = store.get(loadedDatasetsAtom)["ds-chain"]!
		const list = store.get(currentDataVersionIdsAtom)!
		// v3 is a hand edit with no steps of its own below it but the melt:
		// the chain re-does the melt over the import.
		expect(list.slice(0, 2)).toEqual(["v1", "v3"])
		expect(list.slice(2)).toEqual(ds.versions.slice(5).map((v) => v.id))
	})

	describe("an exact copy of an import already held", () => {
		/** v1 came with the data set; v2 — another visual's upload — is
		 *  scoped. Each is a plain import. */
		const twoImports = (): Dataset => ({
			id: "ds-imports",
			name: "sales",
			fields: WIDE,
			versions: [
				{ id: "v1", filename: "2024.csv", rows: WIDE_ROWS, createdAt: 1 },
				{
					id: "v2",
					filename: "2025.csv",
					rows: [{ Year: "2025", Jan: "5", Feb: "6" }],
					createdAt: 2,
					scoped: true,
				},
			],
			latestVersionId: "v2",
			createdAt: 1,
		})
		const copyOfV2 = {
			filename: "2025.csv",
			fields: WIDE,
			rows: [{ Feb: "6", Jan: "5", Year: "2025" }],
		}

		it("is found by file name, columns and rows", () => {
			expect(findIdenticalImport(twoImports(), copyOfV2)?.id).toBe("v2")
			expect(findIdenticalImport(twoImports(), { ...copyOfV2, filename: "x.csv" })).toBeUndefined()
			expect(
				findIdenticalImport(twoImports(), { ...copyOfV2, rows: [{ Year: "2025", Jan: "5", Feb: "7" }] })
			).toBeUndefined()
			expect(
				findIdenticalImport(twoImports(), { ...copyOfV2, fields: [...WIDE].reverse() })
			).toBeUndefined()
		})

		it("is put on the visual's list and drawn instead of stored twice", async () => {
			const { append, store } = setup(twoImports())
			// No list of its own: the visual holds v1 only (v2 is another's).
			expect(store.get(currentRawDatasetViewAtom)?.versionId).toBe("v1")
			const result = await append("ds-imports", copyOfV2)
			expect(result).toEqual({
				ok: true,
				importedVersionId: "v2",
				replayed: 0,
				skipped: [],
				reused: true,
			})
			const ds = store.get(loadedDatasetsAtom)["ds-imports"]!
			expect(ds.versions.map((v) => v.id)).toEqual(["v1", "v2"])
			expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", "v2"])
			expect(store.get(currentRawDatasetViewAtom)?.versionId).toBe("v2")
		})

		it("draws the copy already on the list without adding it again", async () => {
			const { append, store } = setup(twoImports(), null, ["v2", "v1"])
			const result = await append("ds-imports", copyOfV2)
			expect(result).toMatchObject({ ok: true, reused: true, importedVersionId: "v2" })
			expect(store.get(currentDataVersionIdsAtom)).toEqual(["v2", "v1"])
			expect(store.get(previewVersionIdAtom)).toBe("v2")
			expect(store.get(currentRawDatasetViewAtom)?.versionId).toBe("v2")
		})

		it("is not reused when the chain has steps to re-do", async () => {
			const { append, store } = setup(chainDataset(), "v5")
			const result = await append("ds-chain", {
				filename: "2024.csv",
				fields: WIDE,
				rows: WIDE_ROWS,
			})
			expect(result).toMatchObject({ ok: true, replayed: 2 })
			expect(result).not.toHaveProperty("reused")
			expect(store.get(loadedDatasetsAtom)["ds-chain"]!.versions).toHaveLength(8)
		})
	})

	it("keeps each visual's versions described by their own columns when appends interleave", async () => {
		// Visual Y adds a file with a net-new column; then visual X (no list
		// of its own) adds a file WITHOUT it. Y's version must still read as
		// its own four columns, X's as three — neither borrows the other's.
		const base: Dataset = {
			id: "ds-mix",
			name: "sales",
			fields: WIDE,
			versions: [{ id: "v1", filename: "2024.csv", rows: WIDE_ROWS, createdAt: 1 }],
			latestVersionId: "v1",
			createdAt: 1,
		}
		const { append, store } = setup(base)
		// Y's upload (Y draws v1 and holds only v1, like X, until now).
		const fromY = await append("ds-mix", FRESH)
		expect(fromY.ok).toBe(true)
		const yList = store.get(currentDataVersionIdsAtom)!
		const yVersion = yList.at(-1)!

		// Switch the editor to visual X: no list of its own.
		store.set(currentDataVersionIdsAtom, null)
		store.set(previewVersionIdAtom, null)
		const fromX = await append("ds-mix", {
			filename: "2026.csv",
			fields: WIDE,
			rows: [{ Year: "2026", Jan: "7", Feb: "8" }],
		})
		expect(fromX.ok).toBe(true)
		const ds = store.get(loadedDatasetsAtom)["ds-mix"]!
		const xVersion = store.get(currentDataVersionIdsAtom)!.at(-1)!
		expect(ds.latestVersionId).toBe(xVersion)

		const yView = resolveDatasetView(ds, yVersion, yList)!
		expect(names(yView.fields)).toEqual(["Year", "Jan", "Feb", "Mar"])
		expect(yView.rows).toEqual(FRESH.rows)
		const xView = store.get(currentRawDatasetViewAtom)!
		expect(xView.versionId).toBe(xVersion)
		expect(names(xView.fields)).toEqual(["Year", "Jan", "Feb"])
		// v1, which both hold, keeps its own three columns too.
		expect(names(resolveDatasetView(ds, "v1", yList)!.fields)).toEqual(["Year", "Jan", "Feb"])
		// And X's list never gained Y's version, nor Y's X's.
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", xVersion])
		expect(yList).toEqual(["v1", yVersion])
	})
})
