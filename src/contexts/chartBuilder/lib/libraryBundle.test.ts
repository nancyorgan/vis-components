import { afterEach, describe, expect, it, vi } from "vitest"
import { stringifyJsonDangerous } from "../../../lib/json"
import { createHttpStorageAdapter } from "./storage/httpAdapter"
import type { SeedBundle } from "./exampleSeed"
import {
	buildBundleFromSource,
	mergeBundleIntoLibrary,
	parseLibraryBundle,
	type BundleSource,
	type LibraryCollections,
} from "./libraryBundle"
import type { Dataset, Folder, SavedTheme, Visual } from "./types"
import { visualHoldsNoData } from "./visualDataVersions"

/* --------------------------------- fixtures ------------------------------ */

const vis = (over: Partial<Visual> & { id: string }): Visual =>
	({
		name: `Visual ${over.id}`,
		folderId: null,
		datasetId: null,
		createdAtVersionId: null,
		thumbnail: null,
		createdAt: 1,
		updatedAt: 1,
		...over,
	}) as unknown as Visual

const folder = (id: string, name: string, parentId: string | null): Folder => ({
	id,
	name,
	parentId,
	createdAt: 1,
})

const ds = (over: Partial<Dataset> & { id: string }): Dataset => ({
	name: "iris",
	fields: [{ name: "a", inferredType: "quantitative" }],
	versions: [
		{ id: "dv-1", filename: "iris.csv", rows: [{ a: "1" }], createdAt: 1 },
	],
	latestVersionId: "dv-1",
	createdAt: 1,
	...over,
})

const theme = (id: string, isSystem = false): SavedTheme =>
	({ id, name: `Theme ${id}`, isSystem }) as unknown as SavedTheme

/** A theme whose NAME is what matters — the merge matches on it, so ids
 *  deliberately differ between the two sides. */
const named = (id: string, name: string, isSystem = false): SavedTheme =>
	({ id, name, isSystem }) as unknown as SavedTheme

const bundle = (over: Partial<SeedBundle> = {}): SeedBundle => ({
	exportedAt: "2026-08-24T00:00:00.000Z",
	visuals: [],
	folders: [],
	datasets: {},
	themes: [],
	userDefaultThemeId: null,
	...over,
})

const library = (over: Partial<LibraryCollections> = {}): LibraryCollections => ({
	visuals: [],
	folders: [],
	datasets: {},
	themes: [],
	userDefaultThemeId: null,
	...over,
})

/** Deterministic id minting so assertions can name the generated ids. */
const counter = () => {
	let n = 0
	return (prefix: string) => `${prefix}-new-${++n}`
}

const merge = (b: SeedBundle, existing: LibraryCollections) =>
	mergeBundleIntoLibrary(b, existing, { newId: counter(), now: 500 })

/* --------------------------------- parsing ------------------------------- */

describe("parseLibraryBundle", () => {
	it("rejects text that isn't JSON", () => {
		const result = parseLibraryBundle("not json {")
		expect(result.ok).toBe(false)
		if (!result.ok) expect(result.error).toMatch(/valid JSON/)
	})

	it("rejects a JSON value that isn't an object", () => {
		expect(parseLibraryBundle("[1,2,3]").ok).toBe(false)
		expect(parseLibraryBundle('"hello"').ok).toBe(false)
		expect(parseLibraryBundle("null").ok).toBe(false)
	})

	it("rejects a malformed visual rather than importing it", () => {
		const result = parseLibraryBundle(
			stringifyJsonDangerous({ visuals: [{ id: "v1", name: "ok" }, { name: "no id" }] })
		)
		expect(result.ok).toBe(false)
		if (!result.ok) expect(result.error).toMatch(/#2/)
	})

	it("rejects a malformed folder", () => {
		const result = parseLibraryBundle(
			stringifyJsonDangerous({
				visuals: [{ id: "v1", name: "ok" }],
				folders: [{ id: "f1", name: "A", parentId: 7 }],
			})
		)
		expect(result.ok).toBe(false)
	})

	it("rejects a data set missing its versions", () => {
		const result = parseLibraryBundle(
			stringifyJsonDangerous({
				visuals: [{ id: "v1", name: "ok" }],
				datasets: { "ds-1": { id: "ds-1", name: "iris", fields: [] } },
			})
		)
		expect(result.ok).toBe(false)
		if (!result.ok) {
			expect(result.problems.some((p) => /ds-1.*versions/.test(p))).toBe(true)
		}
	})

	it("rejects a bundle with nothing in it", () => {
		expect(parseLibraryBundle(stringifyJsonDangerous({ visuals: [] })).ok).toBe(
			false
		)
	})

	it("accepts a well-formed bundle and defaults the optional keys", () => {
		const result = parseLibraryBundle(
			stringifyJsonDangerous({ visuals: [{ id: "v1", name: "ok" }] })
		)
		expect(result.ok).toBe(true)
		if (!result.ok) return
		expect(result.bundle.visuals).toHaveLength(1)
		expect(result.bundle.folders).toEqual([])
		expect(result.bundle.datasets).toEqual({})
		expect(result.bundle.themes).toEqual([])
		expect(result.bundle.exportedAt).toBeNull()
		expect(result.bundle.userDefaultThemeId).toBeNull()
	})

	it("round-trips a bundle produced by the exporter", () => {
		const source = bundle({ visuals: [vis({ id: "v1" })] })
		const result = parseLibraryBundle(stringifyJsonDangerous(source as never))
		expect(result.ok).toBe(true)
		if (result.ok) expect(result.bundle.exportedAt).toBe(source.exportedAt)
	})

	/* --- strict identity + reference checks (hand-authored bundles) -------- */

	const problemsOf = (value: unknown): string[] => {
		const result = parseLibraryBundle(stringifyJsonDangerous(value as never))
		return result.ok ? [] : result.problems
	}

	/** The minimal bundle an external tool authors: one visual, its data. */
	const minimal = () => ({
		visuals: [
			{
				id: "vs-chart-1",
				name: "My chart",
				folderId: null,
				datasetId: "ds-data-1",
				createdAtVersionId: "dv-data-1",
			},
		],
		datasets: {
			"ds-data-1": {
				id: "ds-data-1",
				name: "My data",
				fields: [
					{ name: "month", inferredType: "temporal" },
					{ name: "sales", inferredType: "quantitative" },
				],
				versions: [
					{
						id: "dv-data-1",
						filename: "my-data.csv",
						createdAt: 0,
						rows: [{ month: "2026-01", sales: "1200" }],
					},
				],
				latestVersionId: "dv-data-1",
				createdAt: 0,
			},
		},
		folders: [],
	})

	it("accepts the minimal hand-authored bundle", () => {
		expect(problemsOf(minimal())).toEqual([])
	})

	it("rejects an empty id, naming the visual by position and name", () => {
		const b = minimal()
		b.visuals[0]!.id = ""
		const problems = problemsOf(b)
		expect(problems).toHaveLength(1)
		expect(problems[0]).toBe('visualization #1 ("My chart") has no id')
	})

	it("rejects an id the server would refuse, quoting the rule", () => {
		const b = minimal()
		b.visuals[0]!.id = "my chart.v1"
		const [problem] = problemsOf(b)
		expect(problem).toMatch(/invalid id "my chart.v1"/)
		expect(problem).toMatch(/letters, digits/)
	})

	it("rejects a visual whose data set isn't in the file", () => {
		const b = minimal()
		b.visuals[0]!.datasetId = "ds-elsewhere"
		const [problem] = problemsOf(b)
		expect(problem).toMatch(/points at data set "ds-elsewhere", which isn't in the file/)
	})

	it("tolerates a version pin the visual's data set doesn't have (audit-only; the merge drops it)", () => {
		// Builds before 2026-10-26 kept the pin across a fork onto a new data
		// set, so real exports carry a pin from the data set the visual LEFT.
		const b = minimal()
		b.visuals[0]!.createdAtVersionId = "dv-nope"
		expect(problemsOf(b)).toEqual([])
	})

	it("still rejects a malformed version pin", () => {
		const b = minimal()
		;(b.visuals[0] as { createdAtVersionId: unknown }).createdAtVersionId = 42
		const [problem] = problemsOf(b)
		expect(problem).toMatch(/malformed createdAtVersionId/)
	})

	it("tolerates a version list naming versions the data set doesn't have (the merge drops them)", () => {
		const b = minimal()
		Object.assign(b.visuals[0]!, { dataVersionIds: ["dv-data-1", "dv-nope"], dataVersionId: "dv-nope" })
		expect(problemsOf(b)).toEqual([])
	})

	it("rejects a malformed version list or pick", () => {
		const list = minimal()
		Object.assign(list.visuals[0]!, { dataVersionIds: "dv-data-1" })
		expect(problemsOf(list)[0]).toMatch(/malformed dataVersionIds/)
		const ids = minimal()
		Object.assign(ids.visuals[0]!, { dataVersionIds: ["dv-data-1", 7] })
		expect(problemsOf(ids)[0]).toMatch(/malformed dataVersionIds/)
		const pick = minimal()
		Object.assign(pick.visuals[0]!, { dataVersionId: 7 })
		expect(problemsOf(pick)[0]).toMatch(/malformed dataVersionId\b/)
	})

	it("rejects a folder reference and a parent that aren't in the file", () => {
		const b = minimal()
		;(b.visuals[0] as { folderId: string | null }).folderId = "fl-missing"
		;(b.folders as unknown[]).push({ id: "fl-a", name: "A", parentId: "fl-root" })
		const problems = problemsOf(b)
		expect(problems).toContain(
			'folder #1 ("A") points at parent folder "fl-root", which isn\'t in the file'
		)
		expect(problems).toContain(
			'visualization #1 ("My chart") points at folder "fl-missing", which isn\'t in the file'
		)
	})

	it("rejects a data set whose latest-version pointer, key or field types are off", () => {
		const b = minimal()
		const d = b.datasets["ds-data-1"]!
		d.latestVersionId = "dv-other"
		d.fields[1]!.inferredType = "number"
		;(b.datasets as Record<string, unknown>)["ds-renamed"] = {
			...d,
			latestVersionId: "dv-data-1",
		}
		const problems = problemsOf(b)
		expect(problems).toContain(
			'data set "ds-data-1" ("My data") names "dv-other" as its latest version, which it doesn\'t have'
		)
		expect(
			problems.some((p) => /variable "sales" has an unknown type "number"/.test(p))
		).toBe(true)
		expect(
			problems.some((p) => /stored under key "ds-renamed" but its id is "ds-data-1"/.test(p))
		).toBe(true)
	})

	it("rejects a numeric cell and names the row and column", () => {
		const b = minimal()
		;(b.datasets["ds-data-1"]!.versions[0]!.rows as unknown[]).push({
			month: "2026-02",
			sales: 1300,
		})
		const [problem] = problemsOf(b)
		expect(problem).toMatch(/version "dv-data-1" row #2 has a non-text value for "sales"/)
	})

	it("collects every problem and headlines the count", () => {
		const b = minimal()
		b.visuals[0]!.id = ""
		b.visuals[0]!.datasetId = "ds-elsewhere"
		const result = parseLibraryBundle(stringifyJsonDangerous(b as never))
		expect(result.ok).toBe(false)
		if (result.ok) return
		expect(result.error).toBe("the file has 2 problems")
		expect(result.problems).toHaveLength(2)
	})

	it("truncates a very long problem list", () => {
		const b = minimal()
		for (let i = 0; i < 40; i++) {
			;(b.visuals as unknown[]).push({ id: "", name: `v${i}` })
		}
		const problems = problemsOf(b)
		expect(problems).toHaveLength(31)
		expect(problems[30]).toBe("…and 10 more")
	})
})

/* --------------------------------- folders ------------------------------- */

describe("mergeBundleIntoLibrary — folders", () => {
	it("reuses an existing folder with the same path and creates the missing child", () => {
		const existing = library({ folders: [folder("fl-a", "Work", null)] })
		const result = merge(
			bundle({
				folders: [
					folder("in-1", "Work", null),
					folder("in-2", "2026", "in-1"),
				],
				visuals: [vis({ id: "v1", folderId: "in-2" })],
			}),
			existing
		)
		expect(result.added.folders).toBe(1)
		// "Work" matched the local folder; only "2026" was created, under it.
		const created = result.folders.find((f) => f.name === "2026")
		expect(created?.id).toBe("fl-new-1")
		expect(created?.parentId).toBe("fl-a")
		expect(result.visuals[0]?.folderId).toBe("fl-new-1")
	})

	it("recreates a whole nested chain when nothing matches", () => {
		const result = merge(
			bundle({
				folders: [
					folder("in-2", "Drafts", "in-1"),
					folder("in-1", "Q3", null),
				],
				visuals: [vis({ id: "v1", folderId: "in-2" })],
			}),
			library()
		)
		expect(result.added.folders).toBe(2)
		const q3 = result.folders.find((f) => f.name === "Q3")
		const drafts = result.folders.find((f) => f.name === "Drafts")
		expect(q3?.parentId).toBeNull()
		expect(drafts?.parentId).toBe(q3?.id)
		expect(result.visuals[0]?.folderId).toBe(drafts?.id)
	})

	it("does not confuse same-named folders at different depths", () => {
		const existing = library({
			folders: [folder("fl-a", "Charts", null)],
		})
		const result = merge(
			bundle({
				folders: [
					folder("in-1", "Work", null),
					folder("in-2", "Charts", "in-1"),
				],
				visuals: [vis({ id: "v1", folderId: "in-2" })],
			}),
			existing
		)
		// The nested "Work ▸ Charts" is NOT the root-level "Charts".
		expect(result.added.folders).toBe(2)
		expect(result.visuals[0]?.folderId).not.toBe("fl-a")
	})

	it("drops a visual to the root when its folder reference is dangling", () => {
		const result = merge(
			bundle({ visuals: [vis({ id: "v1", folderId: "nope" })] }),
			library()
		)
		expect(result.visuals[0]?.folderId).toBeNull()
	})

	it("survives a cyclic folder chain without hanging", () => {
		const result = merge(
			bundle({
				folders: [folder("a", "A", "b"), folder("b", "B", "a")],
				visuals: [vis({ id: "v1", folderId: "a" })],
			}),
			library()
		)
		expect(result.added.folders).toBe(0)
		expect(result.visuals[0]?.folderId).toBeNull()
	})

	describe("with a destination folder", () => {
		const into = (b: SeedBundle, existing: LibraryCollections, dest: string | null) =>
			mergeBundleIntoLibrary(b, existing, {
				newId: counter(),
				now: 500,
				destinationFolderId: dest,
			})

		it("files a folderless visual in the destination instead of the root", () => {
			const existing = library({ folders: [folder("fl-q3", "Q3", null)] })
			const result = into(bundle({ visuals: [vis({ id: "v1" })] }), existing, "fl-q3")
			expect(result.visuals[0]?.folderId).toBe("fl-q3")
			expect(result.added.folders).toBe(0)
		})

		it("nests an incoming folder chain under the destination and matches beneath it", () => {
			// The recipient has a root-level "Drafts" AND "Q3 ▸ Drafts"; importing
			// into Q3 must pick the nested one, and create "2026" under it.
			const existing = library({
				folders: [
					folder("fl-q3", "Q3", null),
					folder("fl-drafts-root", "Drafts", null),
					folder("fl-drafts-q3", "Drafts", "fl-q3"),
				],
			})
			const result = into(
				bundle({
					folders: [folder("in-1", "Drafts", null), folder("in-2", "2026", "in-1")],
					visuals: [
						vis({ id: "v-drafts", folderId: "in-1" }),
						vis({ id: "v-2026", folderId: "in-2" }),
					],
				}),
				existing,
				"fl-q3"
			)
			expect(result.added.folders).toBe(1)
			const created = result.folders.find((f) => f.name === "2026")
			expect(created?.parentId).toBe("fl-drafts-q3")
			expect(result.visuals.find((v) => v.id === "v-drafts")?.folderId).toBe(
				"fl-drafts-q3"
			)
			expect(result.visuals.find((v) => v.id === "v-2026")?.folderId).toBe(
				created?.id
			)
		})

		it("creates a top-level incoming folder as a child of the destination", () => {
			const existing = library({ folders: [folder("fl-q3", "Q3", null)] })
			const result = into(
				bundle({
					folders: [folder("in-1", "Work", null)],
					visuals: [vis({ id: "v1", folderId: "in-1" })],
				}),
				existing,
				"fl-q3"
			)
			const created = result.folders.find((f) => f.name === "Work")
			expect(created?.parentId).toBe("fl-q3")
			expect(result.visuals[0]?.folderId).toBe(created?.id)
		})

		it("treats a destination the library no longer has as the root", () => {
			const result = into(bundle({ visuals: [vis({ id: "v1" })] }), library(), "gone")
			expect(result.visuals[0]?.folderId).toBeNull()
		})

		it("a dangling incoming folder reference also falls back to the destination", () => {
			const existing = library({ folders: [folder("fl-q3", "Q3", null)] })
			const result = into(
				bundle({ visuals: [vis({ id: "v1", folderId: "nope" })] }),
				existing,
				"fl-q3"
			)
			expect(result.visuals[0]?.folderId).toBe("fl-q3")
		})
	})
})

/* --------------------------------- visuals ------------------------------- */

describe("mergeBundleIntoLibrary — visuals", () => {
	it("adds without touching existing work and keeps free incoming ids", () => {
		const mine = vis({ id: "v-mine", name: "Mine" })
		const result = merge(bundle({ visuals: [vis({ id: "v1" })] }), library({ visuals: [mine] }))
		expect(result.visuals).toHaveLength(2)
		expect(result.visuals[0]).toBe(mine)
		expect(result.visuals[1]?.id).toBe("v1")
		expect(result.added.visuals).toBe(1)
	})

	it("mints a fresh id when the incoming id is already taken", () => {
		const mine = vis({ id: "v1", name: "Mine" })
		const result = merge(
			bundle({ visuals: [vis({ id: "v1", name: "Theirs" })] }),
			library({ visuals: [mine] })
		)
		expect(result.visuals[0]?.name).toBe("Mine")
		expect(result.visuals[1]?.id).toBe("vs-new-1")
		expect(result.visuals[1]?.name).toBe("Theirs")
	})

	it("re-keys duplicate ids inside the bundle itself", () => {
		const result = merge(
			bundle({ visuals: [vis({ id: "v1" }), vis({ id: "v1" })] }),
			library()
		)
		expect(result.visuals.map((v) => v.id)).toEqual(["v1", "vs-new-1"])
	})

	it("nulls a datasetId the bundle doesn't carry", () => {
		const result = merge(
			bundle({ visuals: [vis({ id: "v1", datasetId: "ds-elsewhere" })] }),
			library({ datasets: { "ds-elsewhere": ds({ id: "ds-elsewhere" }) } })
		)
		expect(result.visuals[0]?.datasetId).toBeNull()
		expect(result.visuals[0]?.createdAtVersionId).toBeNull()
	})

	it("drops a version pin the visual's data set doesn't carry, keeping the data set", () => {
		const result = merge(
			bundle({
				datasets: { "ds-2": ds({ id: "ds-2", name: "cars" }) },
				visuals: [vis({ id: "v1", datasetId: "ds-2", createdAtVersionId: "dv-stale" })],
			}),
			library()
		)
		expect(result.visuals[0]?.datasetId).toBe("ds-2")
		expect(result.visuals[0]?.createdAtVersionId).toBeNull()
		expect(result.added.visuals).toBe(1)
	})

	it("keeps a version pin the data set does carry", () => {
		const result = merge(
			bundle({
				datasets: { "ds-2": ds({ id: "ds-2", name: "cars" }) },
				visuals: [vis({ id: "v1", datasetId: "ds-2", createdAtVersionId: "dv-1" })],
			}),
			library()
		)
		expect(result.visuals[0]?.createdAtVersionId).toBe("dv-1")
	})

	/** Two versions, the second appended by one visual (scoped). */
	const twoVersions = (id: string, prefix: string) =>
		ds({
			id,
			name: "cars",
			versions: [
				{ id: `${prefix}-1`, filename: "cars.csv", rows: [{ a: "1" }], createdAt: 1 },
				{
					id: `${prefix}-2`,
					filename: "cars-2025.csv",
					rows: [{ a: "2" }],
					createdAt: 2,
					scoped: true,
				},
			],
			latestVersionId: `${prefix}-2`,
		})

	it("carries a visual's own version list and pick, and the data set's scoped flags", () => {
		const result = merge(
			bundle({
				datasets: { "ds-2": twoVersions("ds-2", "dv") },
				visuals: [
					vis({ id: "copy", datasetId: "ds-2", dataVersionIds: ["dv-1", "dv-2"], dataVersionId: "dv-1" }),
					vis({ id: "orig", datasetId: "ds-2" }),
				],
			}),
			library()
		)
		expect(result.visuals[0]).toMatchObject({ dataVersionIds: ["dv-1", "dv-2"], dataVersionId: "dv-1" })
		expect(result.visuals[1]).not.toHaveProperty("dataVersionIds")
		expect(result.visuals[1]).not.toHaveProperty("dataVersionId")
		expect(result.datasets["ds-2"]?.versions[1]?.scoped).toBe(true)
	})

	it("drops listed versions the data set doesn't carry, and a pick left off the list; a visual left with none holds nothing", () => {
		const result = merge(
			bundle({
				datasets: { "ds-2": twoVersions("ds-2", "dv") },
				visuals: [
					vis({ id: "a", datasetId: "ds-2", dataVersionIds: ["dv-1", "dv-stale"], dataVersionId: "dv-stale" }),
					vis({ id: "b", datasetId: "ds-2", dataVersionIds: ["dv-stale"], dataVersionId: "dv-stale" }),
					vis({ id: "c", dataVersionIds: ["dv-1"], dataVersionId: "dv-1" }),
				],
			}),
			library()
		)
		expect(result.visuals[0]?.dataVersionIds).toEqual(["dv-1"])
		expect(result.visuals[0]).not.toHaveProperty("dataVersionId")
		// None of its versions came along: it keeps its list and holds
		// nothing, never the data set's unscoped dv-1 in their place.
		expect(result.visuals[1]?.dataVersionIds).toEqual(["dv-stale"])
		expect(result.visuals[1]).not.toHaveProperty("dataVersionId")
		expect(visualHoldsNoData(result.visuals[1]!, result.datasets["ds-2"])).toBe(true)
		// No data set: no versions at all.
		expect(result.visuals[2]).not.toHaveProperty("dataVersionIds")
		expect(result.visuals[2]).not.toHaveProperty("dataVersionId")
	})
})

/* -------------------------------- data sets ------------------------------ */

describe("mergeBundleIntoLibrary — legends hidden before every Vary by had one", () => {
	const hiddenAfter = (exportedAt: string | null) => {
		const v = vis({ id: "a", legendConfig: { hidden: { hue: true } } } as Partial<Visual> & {
			id: string
		})
		const out = merge(bundle({ exportedAt, visuals: [v] }), library())
		return (out.visuals[0]!.legendConfig as { hidden: Record<string, boolean> }).hidden
	}

	it("keeps the new sections hidden for an export from before them", () => {
		expect(hiddenAfter("2026-11-20T00:00:00.000Z").dataLabelColor).toBe(true)
	})

	it("leaves a later export as saved: an absent key means shown", () => {
		expect(hiddenAfter("2026-12-10T00:00:00.000Z")).toEqual({ hue: true })
		expect(hiddenAfter(null)).toEqual({ hue: true })
	})
})

describe("mergeBundleIntoLibrary — legend background copied from the theme", () => {
	const legendAfter = (backgroundColor: string | null) => {
		const v = vis({ id: "a", legendConfig: { backgroundColor, columns: 2 } } as unknown as Partial<Visual> & {
			id: string
		})
		// Any export date: the step is idempotent, so it runs on every import.
		const out = merge(bundle({ exportedAt: "2026-12-03T02:01:33.137Z", visuals: [v] }), library())
		return out.visuals[0]!.legendConfig as Record<string, unknown>
	}

	it("a white copy becomes Theme default; transparent stays see-through; another color stays Custom", () => {
		// (An export this old keeps its swatches' old start too: the pin.)
		expect(legendAfter("#ffffff")).toEqual({ columns: 2, swatchStart: "theme" })
		// Its theme unknown: it keeps what it drew (Nancy, 2026-12-10).
		expect(legendAfter(null)).toEqual({ columns: 2, background: { color: "#ffffff", opacity: 0 }, swatchStart: "theme" })
		expect(legendAfter("#EFEFEF")).toEqual({
			columns: 2,
			background: { color: "#EFEFEF", opacity: 1 },
			swatchStart: "theme",
		})
	})

	it("a transparent copy on a theme the bundle carries: Theme default where that theme draws no box", () => {
		const on = (legendBackgroundColor: string | null) => {
			const v = vis({ id: "a", themeId: "th-b", legendConfig: { backgroundColor: null } } as unknown as Partial<Visual> & { id: string })
			const theme = { id: "th-b", name: "B", legendBackgroundColor } as unknown as SavedTheme
			const out = merge(bundle({ exportedAt: "2026-12-03T02:01:33.137Z", visuals: [v], themes: [theme] }), library())
			return (out.visuals[0]!.legendConfig as Record<string, unknown>).background
		}
		expect(on(null)).toBeUndefined()
		expect(on("#ffffff")).toEqual({ color: "#ffffff", opacity: 0 })
	})
})

describe("mergeBundleIntoLibrary — where swatches start", () => {
	const startAfter = (exportedAt: string | null) => {
		const v = vis({ id: "a", legendConfig: { columns: 2 } } as unknown as Partial<Visual> & { id: string })
		const out = merge(bundle({ exportedAt, visuals: [v] }), library())
		return (out.visuals[0]!.legendConfig as Record<string, unknown>).swatchStart
	}

	it("an export from before swatches started as the chart's mark keeps the old rule", () => {
		expect(startAfter("2026-12-03T02:01:33.137Z")).toBe("theme")
	})

	it("one exported since, or with no stamp, takes the current rule", () => {
		expect(startAfter("2026-12-11T00:00:00.000Z")).toBeUndefined()
		expect(startAfter(null)).toBeUndefined()
	})

	it("a visual an older build wrote keeps the old rule, whenever it was exported", () => {
		// Such a build stored the backgrounds as theme copies; it can still
		// export after the stamp until this one replaces it.
		const pinOf = (v: Record<string, unknown>, exportedAt: string | null) => {
			const out = merge(bundle({ exportedAt, visuals: [vis({ id: "a", ...v } as never)] }), library())
			return (out.visuals[0]!.legendConfig as Record<string, unknown>).swatchStart
		}
		expect(pinOf({ legendConfig: { backgroundColor: null } }, "2026-12-11T00:00:00.000Z")).toBe("theme")
		expect(pinOf({ legendConfig: {}, channelConfigs: { backgroundColor: "#ffffff" } }, null)).toBe("theme")
		expect(pinOf({ legendConfig: { background: { color: "#eeeeee", opacity: 1 } } }, "2026-12-11T00:00:00.000Z")).toBeUndefined()
	})
})

describe("mergeBundleIntoLibrary — Angle's spread", () => {
	it("a chart made before the rebuild keeps its category spread; a later one takes today's", () => {
		const spreadOf = (exportedAt: string, legendConfig: Record<string, unknown>) => {
			const v = vis({
				id: "a",
				encodings: { angle: { field: "rating" } },
				channelConfigs: { angle: { minAngle: -180, maxAngle: 180 } },
				legendConfig,
			} as never)
			const out = merge(bundle({ exportedAt, visuals: [v] }), library())
			return (out.visuals[0]!.channelConfigs as { angle?: { levelSpread?: string } }).angle?.levelSpread
		}
		expect(spreadOf("2026-12-03T02:01:33.137Z", {})).toBe("ends")
		// Exported later, but written by an older build (its theme-copied background).
		expect(spreadOf("2026-12-11T00:00:00.000Z", { backgroundColor: "#ffffff" })).toBe("ends")
		expect(spreadOf("2026-12-11T00:00:00.000Z", {})).toBeUndefined()
	})
})

describe("mergeBundleIntoLibrary — data sets", () => {
	it("dedupes byte-identical data and repoints the visual, versions included", () => {
		const existing = library({ datasets: { "ds-mine": ds({ id: "ds-mine" }) } })
		const incoming = ds({
			id: "ds-theirs",
			versions: [
				{ id: "dv-theirs", filename: "iris.csv", rows: [{ a: "1" }], createdAt: 9 },
			],
			latestVersionId: "dv-theirs",
		})
		const result = merge(
			bundle({
				datasets: { "ds-theirs": incoming },
				visuals: [
					vis({ id: "v1", datasetId: "ds-theirs", createdAtVersionId: "dv-theirs" }),
				],
			}),
			existing
		)
		expect(Object.keys(result.datasets)).toEqual(["ds-mine"])
		expect(result.added.datasets).toBe(0)
		expect(result.visuals[0]?.datasetId).toBe("ds-mine")
		expect(result.visuals[0]?.createdAtVersionId).toBe("dv-1")
	})

	it("remaps a visual's own version list and pick onto the deduped data set", () => {
		const twoVersions = (id: string, prefix: string) =>
			ds({
				id,
				versions: [
					{ id: `${prefix}-1`, filename: "iris.csv", rows: [{ a: "1" }], createdAt: 1 },
					{ id: `${prefix}-2`, filename: "iris-2.csv", rows: [{ a: "2" }], createdAt: 2, scoped: true },
				],
				latestVersionId: `${prefix}-2`,
			})
		const result = merge(
			bundle({
				datasets: { "ds-theirs": twoVersions("ds-theirs", "theirs") },
				visuals: [
					vis({
						id: "v1",
						datasetId: "ds-theirs",
						dataVersionIds: ["theirs-2", "theirs-1"],
						dataVersionId: "theirs-2",
					}),
				],
			}),
			library({ datasets: { "ds-mine": twoVersions("ds-mine", "mine") } })
		)
		expect(Object.keys(result.datasets)).toEqual(["ds-mine"])
		expect(result.visuals[0]).toMatchObject({
			datasetId: "ds-mine",
			dataVersionIds: ["mine-2", "mine-1"],
			dataVersionId: "mine-2",
		})
	})

	it("adds a genuinely new data set under its own id", () => {
		const result = merge(
			bundle({
				datasets: { "ds-2": ds({ id: "ds-2", name: "cars" }) },
				visuals: [vis({ id: "v1", datasetId: "ds-2" })],
			}),
			library({ datasets: { "ds-1": ds({ id: "ds-1" }) } })
		)
		expect(Object.keys(result.datasets).sort()).toEqual(["ds-1", "ds-2"])
		expect(result.added.datasets).toBe(1)
		expect(result.visuals[0]?.datasetId).toBe("ds-2")
	})

	it("mints a fresh id when the same id holds different data", () => {
		const result = merge(
			bundle({
				datasets: { "ds-1": ds({ id: "ds-1", name: "cars" }) },
				visuals: [vis({ id: "v1", datasetId: "ds-1" })],
			}),
			library({ datasets: { "ds-1": ds({ id: "ds-1", name: "iris" }) } })
		)
		expect(result.datasets["ds-1"]?.name).toBe("iris")
		expect(result.datasets["ds-new-1"]?.name).toBe("cars")
		expect(result.visuals[0]?.datasetId).toBe("ds-new-1")
	})

	it("importing the same bundle twice duplicates visuals but not data", () => {
		const b = bundle({
			datasets: { "ds-1": ds({ id: "ds-1" }) },
			visuals: [vis({ id: "v1", datasetId: "ds-1" })],
			folders: [],
		})
		const once = merge(b, library())
		const twice = merge(b, once)
		expect(Object.keys(twice.datasets)).toEqual(["ds-1"])
		expect(twice.added.datasets).toBe(0)
		expect(twice.visuals).toHaveLength(2)
		// Both copies still point at the one stored data set.
		expect(twice.visuals.map((v) => v.datasetId)).toEqual(["ds-1", "ds-1"])
	})
})

/* --------------------------------- themes -------------------------------- */

describe("mergeBundleIntoLibrary — themes", () => {
	it("skips ids that already exist locally and ignores system themes", () => {
		const mine = theme("th-1")
		const system = theme("system-light", true)
		const result = merge(
			bundle({
				themes: [
					theme("th-1"), // same id as a local theme — must not overwrite
					theme("system-light", true),
					theme("th-2"),
				],
			}),
			library({ themes: [system, mine] })
		)
		expect(result.themes.slice(0, 2)).toEqual([system, mine])
		expect(result.themes).toHaveLength(3)
		expect(result.themes[2]?.id).toBe("th-2")
		expect(result.themes[2]?.isSystem).toBe(false)
		expect(result.added.themes).toBe(1)
		expect(result.reusedThemes).toBe(1)
	})

	it("reuses a same-named theme instead of importing a second copy", () => {
		const result = merge(
			bundle({
				visuals: [vis({ id: "v1", themeId: "th-theirs" })],
				themes: [named("th-theirs", " brand  ")],
				userDefaultThemeId: "th-theirs",
			}),
			library({ themes: [named("th-mine", "Brand")], userDefaultThemeId: null })
		)
		// One "Brand" in the library, and the imported visual points at it.
		expect(result.themes.map((t) => t.id)).toEqual(["th-mine"])
		expect(result.added.themes).toBe(0)
		expect(result.reusedThemes).toBe(1)
		expect(result.visuals[0]?.themeId).toBe("th-mine")
		// The default-theme pointer follows the same remap.
		expect(result.userDefaultThemeId).toBe("th-mine")
	})

	it("still imports a user theme that shares a system theme's name", () => {
		const result = merge(
			bundle({ themes: [named("th-1", "Light")] }),
			library({ themes: [named("system-light", "Light", true)] })
		)
		expect(result.themes.map((t) => t.id)).toEqual(["system-light", "th-1"])
		expect(result.added.themes).toBe(1)
		expect(result.reusedThemes).toBe(0)
	})

	it("collapses same-named themes carried twice inside one bundle", () => {
		const result = merge(
			bundle({
				visuals: [vis({ id: "v1", themeId: "th-b" })],
				themes: [named("th-a", "Brand"), named("th-b", "brand")],
			}),
			library()
		)
		expect(result.themes.map((t) => t.id)).toEqual(["th-a"])
		expect(result.reusedThemes).toBe(1)
		expect(result.visuals[0]?.themeId).toBe("th-a")
	})

	it("leaves a themeId alone when its theme didn't travel with the bundle", () => {
		const result = merge(
			bundle({ visuals: [vis({ id: "v1", themeId: "system-dark" })] }),
			library()
		)
		expect(result.visuals[0]?.themeId).toBe("system-dark")
	})

	it("keeps a local default-theme pick and only adopts one when there is none", () => {
		const kept = merge(
			bundle({ themes: [theme("th-2")], userDefaultThemeId: "th-2" }),
			library({ themes: [theme("th-1")], userDefaultThemeId: "th-1" })
		)
		expect(kept.userDefaultThemeId).toBe("th-1")

		const adopted = merge(
			bundle({ themes: [theme("th-2")], userDefaultThemeId: "th-2" }),
			library({ userDefaultThemeId: null })
		)
		expect(adopted.userDefaultThemeId).toBe("th-2")
	})

	it("never adopts a default pointing at a theme that didn't come along", () => {
		const result = merge(
			bundle({ visuals: [vis({ id: "v1" })], userDefaultThemeId: "th-gone" }),
			library({ userDefaultThemeId: null })
		)
		expect(result.userDefaultThemeId).toBeNull()
	})
})

/* ------------------------------ subset export ---------------------------- */

const source = (over: Partial<BundleSource> = {}): BundleSource => ({
	visuals: [],
	folders: [],
	datasets: {},
	themes: [],
	userDefaultThemeId: null,
	thumbnails: {},
	...over,
})

describe("buildBundleFromSource", () => {
	it("keeps only the asked-for visuals plus what they need", () => {
		const result = buildBundleFromSource(
			source({
				visuals: [
					vis({ id: "v1", datasetId: "ds-1", folderId: "fl-child", themeId: "th-1" }),
					vis({ id: "v2", datasetId: "ds-2", folderId: "fl-other" }),
				],
				folders: [
					folder("fl-root", "Work", null),
					folder("fl-child", "2026", "fl-root"),
					folder("fl-other", "Elsewhere", null),
				],
				datasets: { "ds-1": ds({ id: "ds-1" }), "ds-2": ds({ id: "ds-2" }) },
				themes: [theme("th-1"), theme("th-2"), theme("system-light", true)],
				thumbnails: { v1: "data:image/png;base64,AAA", v2: "data:x" },
			}),
			["v1"],
			"stamp"
		)
		expect(result.visuals.map((v) => v.id)).toEqual(["v1"])
		expect(result.visuals[0]?.thumbnail).toBe("data:image/png;base64,AAA")
		expect(Object.keys(result.datasets)).toEqual(["ds-1"])
		// The whole ancestry chain travels, so nesting survives the import.
		expect(result.folders.map((f) => f.id)).toEqual(["fl-root", "fl-child"])
		expect(result.themes.map((t) => t.id)).toEqual(["th-1"])
		expect(result.exportedAt).toBe("stamp")
	})

	it("carries no themes when the visuals reference none", () => {
		const result = buildBundleFromSource(
			source({ visuals: [vis({ id: "v1" })], themes: [theme("th-1")] }),
			["v1"]
		)
		expect(result.themes).toEqual([])
		expect(result.folders).toEqual([])
		expect(result.userDefaultThemeId).toBeNull()
	})

	it("only carries the default-theme pointer when that theme is included", () => {
		const included = buildBundleFromSource(
			source({
				visuals: [vis({ id: "v1", themeId: "th-1" })],
				themes: [theme("th-1")],
				userDefaultThemeId: "th-1",
			}),
			["v1"]
		)
		expect(included.userDefaultThemeId).toBe("th-1")

		const excluded = buildBundleFromSource(
			source({
				visuals: [vis({ id: "v1" })],
				themes: [theme("th-1")],
				userDefaultThemeId: "th-1",
			}),
			["v1"]
		)
		expect(excluded.userDefaultThemeId).toBeNull()
	})

	it("ignores ids that aren't in the library", () => {
		const result = buildBundleFromSource(
			source({ visuals: [vis({ id: "v1" })] }),
			["v1", "ghost"]
		)
		expect(result.visuals.map((v) => v.id)).toEqual(["v1"])
	})
})

/* --------------------------- export → import loop ------------------------ */

describe("export then import", () => {
	it("lands a subset bundle in a fresh library with its folder nesting intact", () => {
		const exported = buildBundleFromSource(
			source({
				visuals: [vis({ id: "v1", datasetId: "ds-1", folderId: "fl-child" })],
				folders: [
					folder("fl-root", "Work", null),
					folder("fl-child", "2026", "fl-root"),
				],
				datasets: { "ds-1": ds({ id: "ds-1" }) },
				thumbnails: { v1: "data:png" },
			}),
			["v1"]
		)
		const parsed = parseLibraryBundle(stringifyJsonDangerous(exported as never))
		expect(parsed.ok).toBe(true)
		if (!parsed.ok) return
		const result = merge(parsed.bundle, library())
		expect(result.added).toEqual({
			visuals: 1,
			datasets: 1,
			folders: 2,
			themes: 0,
		})
		const child = result.folders.find((f) => f.name === "2026")
		const root = result.folders.find((f) => f.name === "Work")
		expect(child?.parentId).toBe(root?.id)
		expect(result.visuals[0]?.folderId).toBe(child?.id)
		expect(result.visuals[0]?.thumbnail).toBe("data:png")
	})
})

/* -------------------------------- templates ------------------------------ */

describe("templates in bundles", () => {
	const tplMeta = {
		sourceFields: [{ name: "Sales", type: "quantitative", kind: "dollar" }],
		formatMemory: { "axis:y": { dollar: "$,.0f" } },
	} as unknown as NonNullable<Visual["template"]>

	it("exports a data-less template without a dataset lookup", () => {
		const result = buildBundleFromSource(
			source({
				visuals: [vis({ id: "tpl-1", datasetId: null, template: tplMeta })],
			}),
			["tpl-1"]
		)
		expect(result.visuals.map((v) => v.id)).toEqual(["tpl-1"])
		expect(result.datasets).toEqual({})
	})

	it("round-trips a template and remaps a visual's templateId through a re-minted id", () => {
		const exported = buildBundleFromSource(
			source({
				visuals: [
					vis({ id: "tpl-1", datasetId: null, template: tplMeta }),
					vis({ id: "v1", datasetId: "ds-1", templateId: "tpl-1" }),
					vis({ id: "v2", templateId: "tpl-gone" }),
				],
				datasets: { "ds-1": ds({ id: "ds-1" }) },
			}),
			["tpl-1", "v1", "v2"]
		)
		const parsed = parseLibraryBundle(stringifyJsonDangerous(exported as never))
		expect(parsed.ok).toBe(true)
		if (!parsed.ok) return
		// The recipient already has a "tpl-1", so the template's id is re-minted.
		const result = merge(
			parsed.bundle,
			library({ visuals: [vis({ id: "tpl-1", name: "Mine" })] })
		)
		const tpl = result.visuals.find((v) => v.template !== undefined)
		expect(tpl?.id).toBe("vs-new-1")
		expect(tpl?.datasetId).toBeNull()
		expect(tpl?.template).toEqual(tplMeta)
		const v1 = result.visuals.find((v) => v.name === "Visual v1")
		expect(v1?.templateId).toBe("vs-new-1")
		// A template that didn't travel keeps its id (informational link).
		const v2 = result.visuals.find((v) => v.name === "Visual v2")
		expect(v2?.templateId).toBe("tpl-gone")
		// Rows stay sparse: no templateId key where there was none.
		expect("templateId" in (tpl ?? {})).toBe(false)
	})
})

/* ------------------------------ server mode ------------------------------ */

describe("server mode", () => {
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("saving the merged collections transmits ONLY the imported items", async () => {
		const mine = vis({ id: "v-mine", folderId: "fl-mine" })
		const myFolder = folder("fl-mine", "Work", null)
		const serverState: Record<string, unknown> = {
			"/api/visuals": [mine],
			"/api/folders": [myFolder],
		}
		const fetchMock = vi.fn(async (path: string, init?: RequestInit) =>
			init?.method
				? ({ ok: true, status: 204 } as unknown as Response)
				: ({
						ok: true,
						status: 200,
						json: async () => serverState[path] ?? [],
					} as unknown as Response)
		)
		vi.stubGlobal("fetch", fetchMock)

		const adapter = createHttpStorageAdapter()
		const existing = library({
			visuals: await adapter.loadVisuals(),
			folders: await adapter.loadFolders(),
		})

		const merged = merge(
			bundle({
				folders: [folder("in-1", "Work", null), folder("in-2", "Q3", "in-1")],
				visuals: [vis({ id: "v-theirs", folderId: "in-2" })],
			}),
			existing
		)

		fetchMock.mockClear()
		await adapter.saveFolders(merged.folders)
		await adapter.saveVisuals(merged.visuals)
		const requests = fetchMock.mock.calls.map(
			([path, init]) => `${(init as RequestInit | undefined)?.method} ${path}`
		)
		// The recipient's own visual and folder are untouched (no PUT, no
		// DELETE); "Work" matched theirs, so only "Q3" and the new visual go.
		expect(requests.sort()).toEqual([
			"PUT /api/folders/fl-new-1",
			"PUT /api/visuals/v-theirs",
		])
	})
})
