import { describe, expect, it, vi } from "vitest"

import { datasetIndexFrom } from "./datasetMeta"
import {
	STORED_COPY_LOAD_CAP,
	describeStoredCopy,
	findStoredCopy,
	isStoredCopy,
	storedCopyCandidates,
	type StoredCopyRef,
	type UploadedTable,
} from "./storedCopy"
import type { Dataset, DatasetMeta, DatasetVersion, Field } from "./types"

/** Is an upload already in the data library? The matcher narrows on the
 *  index, reads only a few versions, and confirms cell for cell. */

const FIELDS: Field[] = [
	{ name: "region", inferredType: "categorical" },
	{ name: "sales", inferredType: "quantitative" },
]
const ROWS = [
	{ region: "North", sales: "10" },
	{ region: "South", sales: "20" },
	{ region: "West", sales: "30" },
]
const upload = (
	rows: Array<Record<string, string>> = ROWS,
	fields: Field[] = FIELDS
): UploadedTable => ({ fields, rows: rows.map((r) => ({ ...r })) })

const dataset = (
	id: string,
	over: Partial<Dataset> = {},
	versions?: DatasetVersion[]
): Dataset => {
	const vs = versions ?? [
		{ id: `${id}-v1`, filename: "survey.csv", rows: ROWS.map((r) => ({ ...r })), createdAt: 1 },
	]
	return {
		id,
		name: id,
		fields: FIELDS,
		versions: vs,
		latestVersionId: vs.at(-1)!.id,
		createdAt: 1,
		...over,
	}
}

/** Readers over `bodies` with nothing in memory, counting store reads. */
const readers = (bodies: Record<string, Dataset>, inMemory: string[] = []) => {
	const rowsOf = ({ datasetId, versionId }: StoredCopyRef) =>
		bodies[datasetId]?.versions.find((v) => v.id === versionId)?.rows
	const loadRows = vi.fn(async (ref: StoredCopyRef) => rowsOf(ref) ?? null)
	return {
		loadRows,
		rowsInMemory: (ref: StoredCopyRef) =>
			inMemory.includes(ref.datasetId) ? rowsOf(ref) : undefined,
	}
}

const find = (
	bodies: Record<string, Dataset>,
	table: UploadedTable,
	opts: { trashed?: string[]; inMemory?: string[]; index?: Record<string, DatasetMeta> } = {}
) => {
	const io = readers(bodies, opts.inMemory)
	return {
		io,
		result: findStoredCopy(opts.index ?? datasetIndexFrom(bodies), table, {
			...io,
			trashedIds: new Set(opts.trashed ?? []),
		}),
	}
}

describe("findStoredCopy", () => {
	it("finds the same rows under another data set name", async () => {
		const bodies = { a: dataset("a", { name: "survey-2025" }) }
		const { result } = find(bodies, upload())
		expect(await result).toMatchObject({ datasetId: "a", versionId: "a-v1" })
	})

	it("finds the import in a data set that has gained versions since", async () => {
		const a = dataset("a", {}, [
			{ id: "a-v1", filename: "survey.csv", rows: ROWS.map((r) => ({ ...r })), createdAt: 1 },
			{
				id: "a-v2",
				filename: "survey.csv",
				rows: [{ region: "North", sales: "11" }, ...ROWS.slice(1)],
				createdAt: 2,
				editedFrom: "a-v1",
			},
		])
		const { result } = find({ a }, upload())
		expect(await result).toMatchObject({ datasetId: "a", versionId: "a-v1" })
	})

	it("never offers a version the app made (a hand edit, a reshape, a derived variable)", async () => {
		const a = dataset("a", {}, [
			{ id: "a-v1", filename: "old.csv", rows: [{ region: "x", sales: "1" }], createdAt: 1 },
			{
				id: "a-v2",
				filename: "old.csv",
				rows: ROWS.map((r) => ({ ...r })),
				createdAt: 2,
				editedFrom: "a-v1",
			},
		])
		const { result, io } = find({ a }, upload())
		expect(await result).toBeNull()
		expect(io.loadRows).not.toHaveBeenCalled()
	})

	it("is no match when one cell differs", async () => {
		const bodies = { a: dataset("a") }
		const changed = [ROWS[0]!, { region: "South", sales: "21" }, ROWS[2]!]
		expect(await find(bodies, upload(changed)).result).toBeNull()
	})

	it("is no match when the columns come in another order", async () => {
		const bodies = { a: dataset("a") }
		const swapped = upload(ROWS, [FIELDS[1]!, FIELDS[0]!])
		const { result, io } = find(bodies, swapped)
		expect(await result).toBeNull()
		// Told apart on the index: no rows were read for it.
		expect(io.loadRows).not.toHaveBeenCalled()
	})

	it("is no match when the row count or a column name differs, without reading rows", async () => {
		const bodies = { a: dataset("a") }
		const fewer = find(bodies, upload(ROWS.slice(0, 2)))
		expect(await fewer.result).toBeNull()
		expect(fewer.io.loadRows).not.toHaveBeenCalled()
		const renamed = find(
			bodies,
			upload(
				ROWS.map((r) => ({ area: r.region, sales: r.sales })),
				[{ name: "area", inferredType: "categorical" }, FIELDS[1]!]
			)
		)
		expect(await renamed.result).toBeNull()
		expect(renamed.io.loadRows).not.toHaveBeenCalled()
	})

	it("rules a version out by its stored size before reading it", async () => {
		// Same shape, same row count, different cell text length.
		const other = ROWS.map((r) => ({ ...r, region: `${r.region}ern` }))
		const bodies = { a: dataset("a", {}, [
			{ id: "a-v1", filename: "f.csv", rows: other, createdAt: 1 },
		]) }
		const { result, io } = find(bodies, upload())
		expect(await result).toBeNull()
		expect(io.loadRows).not.toHaveBeenCalled()
	})

	it("ignores column types, which are the app's reading and not the file", async () => {
		const bodies = {
			a: dataset("a", {
				fields: [FIELDS[0]!, { name: "sales", inferredType: "categorical" }],
			}),
		}
		expect(await find(bodies, upload()).result).toMatchObject({ datasetId: "a" })
	})

	it("still matches the file after its column was renamed in the app", async () => {
		// Stored rows keep the file's header; the field remembers it.
		const bodies = {
			a: dataset("a", {
				fields: [
					{ name: "Area", inferredType: "categorical", sourceNames: ["region"] },
					FIELDS[1]!,
				],
			}),
		}
		expect(await find(bodies, upload()).result).toMatchObject({ datasetId: "a" })
		// The same table typed out under the new name is another file.
		const underNewName = upload(
			ROWS.map((r) => ({ Area: r.region, sales: r.sales })),
			[{ name: "Area", inferredType: "categorical" }, FIELDS[1]!]
		)
		expect(await find(bodies, underNewName).result).toBeNull()
		expect(isStoredCopy(bodies.a.fields, bodies.a.versions[0]!.rows, underNewName)).toBe(false)
	})

	it("reads a version's own column list when the data set's has moved on", async () => {
		const a = dataset(
			"a",
			{ fields: [...FIELDS, { name: "extra", inferredType: "categorical" }] },
			[
				{
					id: "a-v1",
					filename: "survey.csv",
					rows: ROWS.map((r) => ({ ...r })),
					createdAt: 1,
					fields: FIELDS,
				},
				{
					id: "a-v2",
					filename: "more.csv",
					rows: ROWS.map((r) => ({ ...r, extra: "y" })),
					createdAt: 2,
					scoped: true,
				},
			]
		)
		expect(await find({ a }, upload()).result).toMatchObject({ versionId: "a-v1" })
	})

	it("offers a data set in the library over one in the trash, however old", async () => {
		const bodies = {
			old: dataset("old", { createdAt: 1 }),
			live: dataset("live", { createdAt: 9 }),
		}
		const { result, io } = find(bodies, upload(), { trashed: ["old"] })
		expect(await result).toMatchObject({ datasetId: "live", trashed: false })
		// The first one confirmed is offered: the trashed one was never read.
		expect(io.loadRows).toHaveBeenCalledTimes(1)
	})

	it("offers a trashed data set only when nothing in the library matches", async () => {
		const bodies = { old: dataset("old") }
		const { result } = find(bodies, upload(), { trashed: ["old"] })
		expect(await result).toMatchObject({ datasetId: "old", trashed: true })
	})

	it("offers the oldest data set among several that match", async () => {
		const bodies = {
			b: dataset("b", { createdAt: 5 }),
			a: dataset("a", { createdAt: 2 }),
			c: dataset("c", { createdAt: 8 }),
		}
		expect(await find(bodies, upload()).result).toMatchObject({ datasetId: "a" })
	})

	it("offers an uploaded version before a copy another data set took from the library", async () => {
		const bodies = {
			copy: dataset("copy", { createdAt: 1 }, [
				{
					id: "copy-v1",
					filename: "survey.csv",
					rows: ROWS.map((r) => ({ ...r })),
					createdAt: 1,
					importedFrom: { datasetId: "src", versionId: "src-v1" },
				},
			]),
			src: dataset("src", { createdAt: 5 }),
		}
		expect(await find(bodies, upload()).result).toMatchObject({ datasetId: "src" })
	})

	it(`reads at most ${STORED_COPY_LOAD_CAP} versions from the store for one upload`, async () => {
		// Ten look-alikes on the index (old metadata: no size on record), none
		// of them the upload.
		const bodies: Record<string, Dataset> = {}
		for (let i = 0; i < 10; i++) {
			bodies[`d${i}`] = dataset(`d${i}`, { createdAt: i }, [
				{
					id: `d${i}-v1`,
					filename: "f.csv",
					rows: ROWS.map((r) => ({ ...r, sales: String(i) })),
					createdAt: 1,
				},
			])
		}
		const index = Object.fromEntries(
			Object.entries(datasetIndexFrom(bodies)).map(([id, meta]) => [
				id,
				{
					...meta,
					versions: meta.versions.map(({ byteSize: _size, ...v }) => v),
				},
			])
		)
		expect(storedCopyCandidates(index, upload())).toHaveLength(10)
		const { result, io } = find(bodies, upload(), { index })
		expect(await result).toBeNull()
		expect(io.loadRows).toHaveBeenCalledTimes(STORED_COPY_LOAD_CAP)
	})

	it("still compares versions already in memory once the reads are used up", async () => {
		const bodies: Record<string, Dataset> = {}
		for (let i = 0; i < 5; i++) {
			bodies[`d${i}`] = dataset(`d${i}`, { createdAt: i }, [
				{
					id: `d${i}-v1`,
					filename: "f.csv",
					rows: ROWS.map((r) => ({ ...r, sales: "99" })),
					createdAt: 1,
				},
			])
		}
		bodies.same = dataset("same", { createdAt: 50 })
		const index = Object.fromEntries(
			Object.entries(datasetIndexFrom(bodies)).map(([id, meta]) => [
				id,
				{ ...meta, versions: meta.versions.map(({ byteSize: _size, ...v }) => v) },
			])
		)
		const { result, io } = find(bodies, upload(), { index, inMemory: ["same"] })
		expect(await result).toMatchObject({ datasetId: "same" })
		expect(io.loadRows).toHaveBeenCalledTimes(STORED_COPY_LOAD_CAP)
	})

	it("passes over a version that can't be read", async () => {
		const bodies = { a: dataset("a", { createdAt: 1 }), b: dataset("b", { createdAt: 2 }) }
		const loadRows = vi.fn(async (ref: StoredCopyRef) => {
			if (ref.datasetId === "a") throw new Error("offline")
			return bodies.b.versions[0]!.rows
		})
		const result = await findStoredCopy(datasetIndexFrom(bodies), upload(), {
			loadRows,
			rowsInMemory: () => undefined,
		})
		expect(result).toMatchObject({ datasetId: "b" })
		const none = await findStoredCopy(datasetIndexFrom({ a: bodies.a }), upload(), {
			loadRows,
			rowsInMemory: () => undefined,
		})
		expect(none).toBeNull()
	})

	it("never names a copy on the index alone", async () => {
		// The index says a's version looks the same; its rows say otherwise.
		const bodies = { a: dataset("a") }
		const index = datasetIndexFrom(bodies)
		const result = await findStoredCopy(index, upload(), {
			rowsInMemory: () => undefined,
			loadRows: async () => ROWS.map((r) => ({ ...r, sales: "00" })),
		})
		expect(result).toBeNull()
	})
})

describe("isStoredCopy", () => {
	it("is false when the stored rows carry a column the upload lacks", () => {
		const stored = ROWS.map((r) => ({ ...r, extra: "" }))
		expect(isStoredCopy(FIELDS, stored, upload())).toBe(false)
	})

	it("compares a large table without trouble", () => {
		const rows = Array.from({ length: 300_000 }, (_, i) => ({
			region: `r${i % 50}`,
			sales: String(i),
		}))
		const same = rows.map((r) => ({ ...r }))
		expect(isStoredCopy(FIELDS, rows, { fields: FIELDS, rows: same })).toBe(true)
		same[299_999] = { region: "r49", sales: "x" }
		expect(isStoredCopy(FIELDS, rows, { fields: FIELDS, rows: same })).toBe(false)
	})
})

describe("describeStoredCopy", () => {
	it("names the data set alone when it holds one version", () => {
		const meta = datasetIndexFrom({ a: dataset("a", { name: "survey-2025" }) }).a!
		expect(describeStoredCopy(meta, "a-v1")).toBe("“survey-2025”")
	})

	it("names the version too when the data set holds several", () => {
		const a = dataset("a", { name: "survey-2025" }, [
			{ id: "a-v1", filename: "survey.csv", rows: ROWS, createdAt: 1 },
			{ id: "a-v2", filename: "survey.csv", rows: ROWS, createdAt: 2, editedFrom: "a-v1" },
		])
		const meta = datasetIndexFrom({ a }).a!
		expect(describeStoredCopy(meta, "a-v1")).toBe("“survey-2025” (v1 · survey.csv)")
	})
})
