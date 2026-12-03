import { afterEach, describe, expect, it } from "vitest"
import {
	clearStockFolders,
	setStockFolders,
} from "../../chartBuilder/lib/stockFolders"
import type { Folder, Visual } from "../../chartBuilder/lib/types"
import {
	DATA_TRASH_FOLDER_ID,
	datasetUseCounts,
	datasetsFreedByPurge,
	restoreDatasets,
	trashDatasets,
	trashedDatasetIds,
	untrashDatasets,
} from "./dataTrash"

const mine: Folder = {
	id: "fl-data",
	name: "Mine",
	parentId: null,
	createdAt: 1,
	kind: "data",
	datasetIds: ["a", "b"],
}

describe("the data trash", () => {
	it("restores a data set to the folder it came from, or to none when that is gone", () => {
		const other: Folder = { ...mine, id: "fl-other", datasetIds: ["c"] }
		const trashed = trashDatasets([mine, other], ["a", "c", "loose"])
		const back = restoreDatasets(trashed, ["a", "loose"])
		expect(back.folders[0].datasetIds).toEqual(["b", "a"])
		expect(back.restoredTo.get("a")?.id).toBe("fl-data")
		expect(back.restoredTo.get("loose")).toBeNull()
		expect(back.folderGone).toEqual([])
		expect(trashedDatasetIds(back.folders)).toEqual(["c"])
		// Its folder deleted while it sat in the trash.
		const gone = restoreDatasets(
			back.folders.filter((f) => f.id !== "fl-other"),
			["c"]
		)
		expect(gone.restoredTo.get("c")).toBeNull()
		expect(gone.folderGone).toEqual(["c"])
		expect(trashedDatasetIds(gone.folders)).toEqual([])
	})

	it("takes a data set out of its folder, and out of the trash again", () => {
		const trashed = trashDatasets([mine], ["a"])
		expect(trashed.map((f) => [f.id, f.datasetIds])).toEqual([
			["fl-data", ["b"]],
			[DATA_TRASH_FOLDER_ID, ["a"]],
		])
		expect(trashedDatasetIds(trashed)).toEqual(["a"])
		// A second trip reuses the one trash.
		const more = trashDatasets(trashed, ["b"])
		expect(more).toHaveLength(2)
		expect(trashedDatasetIds(more)).toEqual(["a", "b"])
		const restored = untrashDatasets(more, ["a"])
		expect(trashedDatasetIds(restored)).toEqual(["b"])
		expect(restored[0].datasetIds).toEqual([])
	})

	it("does nothing with nothing to trash", () => {
		const folders = [mine]
		expect(trashDatasets(folders, [])).toBe(folders)
		expect(trashedDatasetIds(folders)).toEqual([])
	})
})

type V = Pick<Visual, "id" | "datasetId" | "folderId" | "deletedAt">
const v = (id: string, datasetId: string | null, folderId: string | null = null): V => ({
	id,
	datasetId,
	folderId,
})

const unsavedDraft = (datasetId: string | null) => ({ visualId: null, datasetId })
const draftOf = (visualId: string, datasetId: string) => ({ visualId, datasetId })

describe("datasetUseCounts", () => {
	it("counts every visual on a data set, and an unsaved draft's data set once more", () => {
		const counts = datasetUseCounts(
			[v("a", "ds-1"), v("b", "ds-1"), v("c", null), v("d", "ds-2")],
			unsavedDraft("ds-2")
		)
		expect([...counts]).toEqual([
			["ds-1", 2],
			["ds-2", 2],
		])
		expect(datasetUseCounts([], null).size).toBe(0)
		expect(datasetUseCounts([], unsavedDraft(null)).size).toBe(0)
	})

	it("never counts a saved visual twice for its draft", () => {
		const counts = datasetUseCounts([v("a", "ds-1")], draftOf("a", "ds-1"))
		expect([...counts]).toEqual([["ds-1", 1]])
		// In the Trash, it is still the visual that counts, once.
		const inTrash: V = { ...v("a", "ds-1"), deletedAt: 5 }
		const trashed = datasetUseCounts([inTrash], draftOf("a", "ds-1"))
		expect([...trashed]).toEqual([["ds-1", 1]])
	})

	it("counts nothing for the draft of a visual that is gone", () => {
		expect(datasetUseCounts([v("b", "ds-2")], draftOf("purged", "ds-1")).has("ds-1")).toBe(
			false
		)
	})
})

/** What Empty trash's confirmation offers to move to the Data trash: the
 *  data sets the purge would leave with no visualization at all. */
describe("datasetsFreedByPurge", () => {
	afterEach(clearStockFolders)

	const freed = (
		purgedIds: string[],
		visuals: V[],
		over: Partial<Parameters<typeof datasetsFreedByPurge>[0]> = {}
	) =>
		datasetsFreedByPurge({
			purgedIds,
			visuals,
			editorDraft: null,
			datasetIds: ["ds-1", "ds-2", "ds-3"],
			dataFolders: [],
			visualFolders: [],
			...over,
		})

	it("offers a data set only the purged (trashed) visuals use, once", () => {
		expect(
			freed(["t1", "t2"], [v("t1", "ds-1"), v("t2", "ds-1"), v("live", "ds-2")])
		).toEqual(["ds-1"])
	})

	it("never offers a data set a live visual still uses", () => {
		expect(freed(["t1"], [v("t1", "ds-1"), v("live", "ds-1")])).toEqual([])
	})

	it("never offers a data set a trashed visual that stays in the Trash uses", () => {
		// Delete forever on one of two trashed visuals sharing a data set.
		expect(freed(["t1"], [v("t1", "ds-1"), v("t2", "ds-1")])).toEqual([])
	})

	it("keeps the purged visuals' order and skips visuals with no data", () => {
		expect(
			freed(["t1", "t2", "t3"], [v("t3", "ds-2"), v("t1", null), v("t2", "ds-1")])
		).toEqual(["ds-2", "ds-1"])
		expect(freed([], [v("t1", "ds-1")])).toEqual([])
	})

	it("never offers the data set an unsaved draft in the editor has bound", () => {
		expect(
			freed(["t1", "t2"], [v("t1", "ds-1"), v("t2", "ds-2")], {
				editorDraft: unsavedDraft("ds-1"),
			})
		).toEqual(["ds-2"])
	})

	it("offers the data set of a purged visual the editor's draft still belongs to", () => {
		// Trashed straight after editing it: the draft atoms still name it.
		expect(
			freed(["t1"], [v("t1", "ds-1"), v("live", "ds-2")], {
				editorDraft: draftOf("t1", "ds-1"),
			})
		).toEqual(["ds-1"])
		// The same for a draft of a visual deleted earlier, elsewhere.
		expect(
			freed(["t1"], [v("t1", "ds-1")], { editorDraft: draftOf("long-gone", "ds-1") })
		).toEqual(["ds-1"])
	})

	it("keeps a data set whose visual stays, whatever its draft says", () => {
		// Delete forever on t1 while the draft is t2's (in the Trash too).
		expect(
			freed(["t1"], [v("t1", "ds-1"), { ...v("t2", "ds-1"), deletedAt: 5 }], {
				editorDraft: draftOf("t2", "ds-1"),
			})
		).toEqual([])
	})

	it("never offers a stock data set", () => {
		setStockFolders([
			{ id: "fl-stock", name: "Examples", parentId: null, createdAt: 0 },
		])
		expect(
			freed(["t1", "t2"], [v("t1", "ds-1", "fl-stock"), v("t2", "ds-2", "fl-mine")], {
				visualFolders: [
					{ id: "fl-stock", name: "Examples", parentId: null, createdAt: 0 },
					{ id: "fl-mine", name: "Mine", parentId: null, createdAt: 1 },
				],
			})
		).toEqual(["ds-2"])
	})

	it("never offers a data set already in the Data trash, or one that is gone", () => {
		const dataFolders = trashDatasets([], ["ds-1"])
		expect(
			freed(
				["t1", "t2", "t3"],
				[v("t1", "ds-1"), v("t2", "ds-2"), v("t3", "ds-gone")],
				{ dataFolders }
			)
		).toEqual(["ds-2"])
	})
})
