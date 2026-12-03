import { renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import type { ReactNode } from "react"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import type { DerivedVariable } from "../lib/derivedVariables"
import { SYSTEM_LIGHT_THEME } from "../lib/systemThemes"
import { labelsFromTheme } from "../lib/themeConfig"
import {
	emptyEncodings,
	type Dataset,
	type EmbedInstance,
	type Visual,
} from "../lib/types"
import {
	DOUBLE,
	LONG,
	LONG_ROWS,
	NOTES,
	REPLAY_FIXTURE_RESHAPE,
	WIDE,
	WIDE_ROWS,
	double,
	tagged,
} from "../lib/versionReplay.fixtures"
import { visualVersionId } from "../lib/visualDataVersions"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"

import { useAppendImportVersion } from "./appendImportVersion"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentVisualIdAtom,
	embedInstancesAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
	visualsAtom,
} from "./atoms"
import {
	dataOfferAtom,
	useAcceptDataOffer,
	useOfferNewDataToOtherVisuals,
} from "./dataOffer"
import { useSaveDerivedVariable } from "./useMaterializeVersion"

/** Offering new data to the other visualizations on a data set, at the store
 *  level: an upload in one visual is offered to the others that can take it
 *  — a visual whose chain can't be re-applied isn't — accepting re-does an
 *  accepting visual's reshape over the file as versions it alone holds and
 *  draws, and changes nothing else: not its other saved fields, not its
 *  published copies, not the visuals left unchecked. A derived variable is
 *  never offered. */

beforeEach(() => {
	installInMemoryLocalStorage()
})

const ID = "ds-offer"

/** v1 the wide import; v2 a reshape of it (made for "reshaped"); v3 a hand
 *  edit adding Notes and v4 a variable reading Notes (made for "stuck"). */
const dataset = (): Dataset => ({
	id: ID,
	name: "sales",
	fields: [...LONG, NOTES, { name: "Tagged", inferredType: "categorical" }],
	versions: [
		{ id: "v1", filename: "2024.csv", rows: WIDE_ROWS, createdAt: 1, fields: WIDE },
		{
			id: "v2",
			filename: "Reshaped data",
			rows: LONG_ROWS,
			createdAt: 2,
			editedFrom: "v1",
			transform: { reshape: REPLAY_FIXTURE_RESHAPE },
			fields: LONG,
			scoped: true,
		},
		{
			id: "v3",
			filename: "Edited data",
			rows: LONG_ROWS.map((r, i) => ({ ...r, Notes: i === 0 ? "a" : "b" })),
			createdAt: 3,
			editedFrom: "v2",
			fields: [...LONG, NOTES],
			scoped: true,
		},
		{
			id: "v4",
			filename: "Derived data",
			rows: LONG_ROWS.map((r, i) => ({
				...r,
				Notes: i === 0 ? "a" : "b",
				Tagged: i === 0 ? "a!" : "b!",
			})),
			createdAt: 4,
			editedFrom: "v3",
			transform: { added: [tagged] },
			scoped: true,
		},
	],
	latestVersionId: "v4",
	createdAt: 1,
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

const OPEN = visual("vs-open", { name: "Open", dataVersionIds: ["v1"] })
const RESHAPED = visual("vs-reshaped", {
	name: "Reshaped",
	dataVersionIds: ["v1", "v2"],
	updatedAt: 7,
	updatedBy: { id: "jane", name: "Jane" },
})
/** A duplicate of "Reshaped": the same chain, so accepting both re-does
 *  the reshape once. */
const TWIN = visual("vs-twin", { name: "Twin", dataVersionIds: ["v1", "v2"] })
/** No list of its own: holds the unscoped import, the version "Open" drew. */
const LEGACY = visual("vs-legacy", { name: "Legacy" })
/** Its chain reads a column a hand edit added: can't be re-applied. */
const STUCK = visual("vs-stuck", { name: "Stuck", dataVersionIds: ["v1", "v2", "v3", "v4"] })

const PUBLISHED: Record<string, EmbedInstance> = {
	"ei-pin": {
		id: "ei-pin",
		visualId: "vs-reshaped",
		versionId: "v2",
		createdAt: 1,
		lastExportedAt: 1,
		publishId: "pub-pin",
		publishedUrls: { full: "https://example.test/pin" },
		publishedVersionId: "v2",
	},
	"ei-latest": {
		id: "ei-latest",
		visualId: "vs-reshaped",
		versionId: null,
		createdAt: 1,
		lastExportedAt: 1,
		publishId: "pub-latest",
		publishedUrls: { full: "https://example.test/latest" },
		publishedVersionId: "v2",
	},
}

const FRESH = {
	filename: "2025.csv",
	fields: WIDE,
	rows: [{ Year: "2025", Jan: "10", Feb: "20" }],
}

const setup = (visuals: Visual[] = [OPEN, RESHAPED, TWIN, LEGACY, STUCK]) => {
	let store: TestStore | null = null
	const wrapper = ({ children }: { children: ReactNode }) => (
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(loadedDatasetsAtom, { [ID]: dataset() })
				s.set(visualsAtom, visuals)
				s.set(embedInstancesAtom, PUBLISHED)
				// The editor has "Open" open, drawing the wide import.
				s.set(currentVisualIdAtom, OPEN.id)
				s.set(currentDatasetIdAtom, ID)
				s.set(currentDataVersionIdsAtom, ["v1"])
				s.set(previewVersionIdAtom, null)
			}}
		>
			{children}
		</TestProvider>
	)
	const { result } = renderHook(
		() => ({
			append: useAppendImportVersion(),
			offer: useOfferNewDataToOtherVisuals(),
			accept: useAcceptDataOffer(),
			saveDerived: useSaveDerivedVariable(),
		}),
		{ wrapper }
	)
	return { ...result.current, store: store! }
}

const saved = (store: TestStore, id: string) =>
	store.get(visualsAtom).find((v) => v.id === id)!

/** Upload the fresh file into "Open" and offer it, as the Add data dialog
 *  does: the raw import, with the version "Open" drew before. */
const uploadAndOffer = async (h: ReturnType<typeof setup>) => {
	const added = await h.append(ID, FRESH)
	if (!added.ok) throw new Error(added.error)
	const offered = h.offer({
		datasetId: ID,
		versionId: added.importedVersionId,
		kind: "import",
		fromVersionId: "v1",
	})
	return { importedId: added.importedVersionId, offered }
}

describe("offerNewDataToOtherVisuals", () => {
	it("offers an upload to the other visuals that can take it, never the one it was made in", async () => {
		const h = setup()
		const { importedId, offered } = await uploadAndOffer(h)
		expect(offered).toBe(3)
		const offer = h.store.get(dataOfferAtom)!
		expect(offer).toMatchObject({
			datasetId: ID,
			datasetName: "sales",
			versionId: importedId,
			kind: "import",
		})
		expect(offer.rows).toEqual([
			{
				visualId: "vs-legacy",
				name: "Legacy",
				folderPath: "",
				relation: "same",
				publish: { latest: false, pinned: false },
				reapplies: [],
				keepsShowing: null,
			},
			{
				visualId: "vs-reshaped",
				name: "Reshaped",
				folderPath: "",
				relation: "earlier",
				publish: { latest: true, pinned: true },
				reapplies: ["reshape (wide → long)"],
				keepsShowing: null,
			},
			{
				visualId: "vs-twin",
				name: "Twin",
				folderPath: "",
				relation: "earlier",
				publish: { latest: false, pinned: false },
				reapplies: ["reshape (wide → long)"],
				keepsShowing: null,
			},
		])
		// "Stuck" can't have its variable re-applied: not offered. Offering
		// changes no visual.
		expect(h.store.get(visualsAtom)).toEqual([OPEN, RESHAPED, TWIN, LEGACY, STUCK])
	})

	it("shows nothing when no other visual can take it", async () => {
		const h = setup([OPEN, STUCK])
		const { offered } = await uploadAndOffer(h)
		expect(offered).toBe(0)
		expect(h.store.get(dataOfferAtom)).toBeNull()
	})

	it("offers nothing for a derived variable", async () => {
		const h = setup()
		const growth: DerivedVariable = {
			id: "dv-growth",
			name: "Growth",
			kind: "math",
			math: { formula: "{Jan} + {Feb}" },
		}
		const result = await h.saveDerived(growth, null)
		if (!result.ok) throw new Error(result.error)
		// The derived-variable save never offers…
		expect(h.store.get(dataOfferAtom)).toBeNull()
		// …and its version isn't new data any other visual could take.
		expect(
			h.offer({ datasetId: ID, versionId: result.versionId, kind: "edit" })
		).toBe(0)
		expect(h.store.get(dataOfferAtom)).toBeNull()
	})
})

describe("acceptDataOffer", () => {
	it("re-does an accepting visual's reshape over the upload, as versions it alone holds and draws", async () => {
		const h = setup()
		const { importedId } = await uploadAndOffer(h)
		const offer = h.store.get(dataOfferAtom)!
		const before = h.store.get(loadedDatasetsAtom)[ID]!.versions.length

		const result = await h.accept(offer, ["vs-reshaped"])
		expect(result).toEqual({ ok: true, updatedVisualIds: ["vs-reshaped"] })

		const ds = h.store.get(loadedDatasetsAtom)[ID]!
		// One version: the reshape re-done over the upload.
		expect(ds.versions).toHaveLength(before + 1)
		const reshaped = ds.versions.at(-1)!
		expect(reshaped).toMatchObject({
			filename: "Reshaped data",
			editedFrom: importedId,
			transform: { reshape: REPLAY_FIXTURE_RESHAPE },
			scoped: true,
			rows: [
				{ Year: "2025", month: "Jan", sales: "10" },
				{ Year: "2025", month: "Feb", sales: "20" },
			],
		})

		// Its saved record gains the upload and the reshape and draws the
		// reshape — and nothing else in it changes: no save is credited.
		const after = saved(h.store, "vs-reshaped")
		expect(after).toEqual({
			...RESHAPED,
			dataVersionIds: ["v1", "v2", importedId, reshaped.id],
		})
		expect(visualVersionId(after, ds)).toBe(reshaped.id)
		// A pin is always respected: the published copies are untouched, and
		// the pinned version is still on its list.
		expect(h.store.get(embedInstancesAtom)).toEqual(PUBLISHED)
		expect(after.dataVersionIds).toContain("v2")
		// Unchecked visuals and the open one are left alone.
		expect(saved(h.store, "vs-twin")).toEqual(TWIN)
		expect(saved(h.store, "vs-legacy")).toEqual(LEGACY)
		expect(saved(h.store, "vs-stuck")).toEqual(STUCK)
		expect(saved(h.store, "vs-open")).toEqual(OPEN)
	})

	it("hands the upload straight to a visual with nothing to re-do, and re-does a shared chain once", async () => {
		const h = setup()
		const { importedId } = await uploadAndOffer(h)
		const before = h.store.get(loadedDatasetsAtom)[ID]!.versions.length
		const result = await h.accept(h.store.get(dataOfferAtom)!, [
			"vs-legacy",
			"vs-reshaped",
			"vs-twin",
		])
		expect(result.ok && [...result.updatedVisualIds].sort()).toEqual([
			"vs-legacy",
			"vs-reshaped",
			"vs-twin",
		])
		const ds = h.store.get(loadedDatasetsAtom)[ID]!
		// The twins' reshape is re-done once and shared.
		expect(ds.versions).toHaveLength(before + 1)
		const reshaped = ds.versions.at(-1)!.id
		expect(saved(h.store, "vs-twin").dataVersionIds).toEqual(["v1", "v2", importedId, reshaped])
		expect(saved(h.store, "vs-reshaped").dataVersionIds).toEqual([
			"v1",
			"v2",
			importedId,
			reshaped,
		])
		// No list of its own: it gets one, holding the import it drew and the
		// upload, which it draws.
		const legacy = saved(h.store, "vs-legacy")
		expect(legacy.dataVersionIds).toEqual(["v1", importedId])
		expect(legacy.dataVersionId).toBeUndefined()
		expect(visualVersionId(legacy, ds)).toBe(importedId)
	})

	it("leaves out a chosen visual that can't take it (or isn't offered), changing nothing", async () => {
		const h = setup()
		await uploadAndOffer(h)
		const datasetBefore = h.store.get(loadedDatasetsAtom)[ID]
		const result = await h.accept(h.store.get(dataOfferAtom)!, ["vs-stuck", "vs-open"])
		expect(result).toEqual({ ok: true, updatedVisualIds: [] })
		expect(h.store.get(loadedDatasetsAtom)[ID]).toBe(datasetBefore)
		expect(h.store.get(visualsAtom)).toEqual([OPEN, RESHAPED, TWIN, LEGACY, STUCK])
	})

	it("offers a hand edit to a visual on the version edited, which simply takes it", async () => {
		const h = setup()
		// A hand edit of the reshaped table, made for "Open".
		const edited: Dataset = {
			...dataset(),
			versions: [
				...dataset().versions,
				{
					id: "e",
					filename: "Edited data",
					rows: LONG_ROWS.map((r) => ({ ...r, sales: "9" })),
					createdAt: 9,
					editedFrom: "v2",
					fields: LONG,
					scoped: true,
				},
			],
			latestVersionId: "e",
		}
		h.store.set(loadedDatasetsAtom, { [ID]: edited })
		expect(h.offer({ datasetId: ID, versionId: "e", kind: "edit" })).toBe(2)
		expect(h.store.get(dataOfferAtom)!.rows.map((r) => [r.visualId, r.relation])).toEqual([
			["vs-reshaped", "edited"],
			["vs-twin", "edited"],
		])
		const result = await h.accept(h.store.get(dataOfferAtom)!, ["vs-twin"])
		expect(result).toEqual({ ok: true, updatedVisualIds: ["vs-twin"] })
		// Nothing to re-do: no version is stored.
		expect(h.store.get(loadedDatasetsAtom)[ID]).toBe(edited)
		expect(saved(h.store, "vs-twin").dataVersionIds).toEqual(["v1", "v2", "e"])
	})
})

/** A visual that DELIBERATELY picked an older entry — the amber "v1 of 2" —
 *  keeps its pick when it accepts: the new data joins its list, and it keeps
 *  drawing the entry it picked. One following its newest data moves on. */
describe("acceptDataOffer — a visual that picked an older version", () => {
	/** Picked the wide import over its reshape. */
	const PICKED = visual("vs-picked", {
		name: "Picked",
		dataVersionIds: ["v1", "v2"],
		dataVersionId: "v1",
		updatedAt: 7,
	})
	/** Its pick IS its last entry: it follows its newest data. */
	const FOLLOWING = visual("vs-following", {
		name: "Following",
		dataVersionIds: ["v1", "v2"],
		dataVersionId: "v2",
	})

	it("adds the new data to its list and keeps drawing the entry it picked", async () => {
		const h = setup([OPEN, PICKED, FOLLOWING])
		const { importedId, offered } = await uploadAndOffer(h)
		expect(offered).toBe(2)
		const rows = h.store.get(dataOfferAtom)!.rows
		expect(rows.map((r) => [r.visualId, r.keepsShowing])).toEqual([
			["vs-following", null],
			// Named as its list will read once the upload joins it.
			["vs-picked", "“2024.csv” (1 of 3)"],
		])

		const result = await h.accept(h.store.get(dataOfferAtom)!, [
			"vs-picked",
			"vs-following",
		])
		expect(result.ok && [...result.updatedVisualIds].sort()).toEqual([
			"vs-following",
			"vs-picked",
		])
		const ds = h.store.get(loadedDatasetsAtom)[ID]!

		// The upload joins its list; its pick — and everything else — stays.
		const picked = saved(h.store, "vs-picked")
		expect(picked).toEqual({ ...PICKED, dataVersionIds: ["v1", "v2", importedId] })
		expect(picked.dataVersionId).toBe("v1")
		expect(visualVersionId(picked, ds)).toBe("v1")

		// Following its newest data: it takes the upload, its reshape re-done,
		// and draws it; its pick of the old last entry is cleared.
		const reshaped = ds.versions.at(-1)!
		expect(reshaped.editedFrom).toBe(importedId)
		const following = saved(h.store, "vs-following")
		expect(following.dataVersionIds).toEqual(["v1", "v2", importedId, reshaped.id])
		expect(following.dataVersionId).toBeUndefined()
		expect(visualVersionId(following, ds)).toBe(reshaped.id)
		expect(saved(h.store, "vs-open")).toEqual(OPEN)
	})

	it("adds the replayed versions too, a derived step re-done, and keeps the pick", async () => {
		// Picked its derived variable ("Double", over the reshape) — not its
		// last entry; and a fresh wide file, added in "Open".
		const DERIVED = visual("vs-derived", {
			name: "Derived",
			dataVersionIds: ["v1", "v2", "d", "v3"],
			dataVersionId: "d",
		})
		const h = setup([OPEN, DERIVED])
		const base = dataset()
		const withFresh: Dataset = {
			...base,
			versions: [
				...base.versions,
				{
					id: "d",
					filename: "Derived data",
					rows: LONG_ROWS.map((r) => ({ ...r, Double: String(Number(r.sales) * 2) })),
					createdAt: 5,
					editedFrom: "v2",
					transform: { added: [double] },
					fields: [...LONG, DOUBLE],
					scoped: true,
				},
				{ id: "n", ...FRESH, createdAt: 6, scoped: true },
			],
			latestVersionId: "n",
		}
		h.store.set(loadedDatasetsAtom, { [ID]: withFresh })
		expect(h.offer({ datasetId: ID, versionId: "n", kind: "import", fromVersionId: "v1" })).toBe(1)
		expect(h.store.get(dataOfferAtom)!.rows).toMatchObject([
			{
				visualId: "vs-derived",
				reapplies: ["reshape (wide → long)", "“Double”"],
				// 3 of its 7 entries once the file and the two re-done steps join.
				keepsShowing: "“added ‘Double’” (3 of 7)",
			},
		])

		const result = await h.accept(h.store.get(dataOfferAtom)!, ["vs-derived"])
		expect(result).toEqual({ ok: true, updatedVisualIds: ["vs-derived"] })
		const ds = h.store.get(loadedDatasetsAtom)[ID]!
		// Two versions: the reshape and the variable re-done over the file.
		expect(ds.versions).toHaveLength(withFresh.versions.length + 2)
		const [reshaped, doubled] = ds.versions.slice(-2)
		expect(reshaped).toMatchObject({ editedFrom: "n", transform: { reshape: REPLAY_FIXTURE_RESHAPE } })
		expect(doubled).toMatchObject({ editedFrom: reshaped!.id, scoped: true })
		expect(doubled!.transform?.added?.map((v) => v.name)).toEqual(["Double"])

		const after = saved(h.store, "vs-derived")
		expect(after).toEqual({
			...DERIVED,
			dataVersionIds: ["v1", "v2", "d", "v3", "n", reshaped!.id, doubled!.id],
		})
		expect(visualVersionId(after, ds)).toBe("d")
	})
})
