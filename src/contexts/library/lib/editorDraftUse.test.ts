import { describe, expect, it } from "vitest"

import type { Visual } from "../../chartBuilder/lib/types"
import { editorDraftDatasetId, editorDraftUse } from "./editorDraftUse"

type V = Pick<Visual, "id" | "template" | "deletedAt">
const live: V = { id: "A" }
const trashed: V = { id: "T", deletedAt: 5 }
const template: V = { id: "Tpl", template: { sourceFields: [], formatMemory: {} } }
const VISUALS = [live, trashed, template]

/** The one rule for when the editor's persisted draft counts as a user of
 *  its data set (and of the versions on its list). */
describe("editorDraftUse", () => {
	it("an unsaved draft with a data set counts on its own", () => {
		const draft = { visualId: null, datasetId: "ds" }
		expect(editorDraftUse(draft, [])).toEqual({ kind: "unsaved", datasetId: "ds" })
		expect(editorDraftDatasetId(draft, [])).toBe("ds")
	})

	it("a draft with no data set counts for nothing", () => {
		expect(editorDraftUse({ visualId: null, datasetId: null }, VISUALS)).toBeNull()
		expect(editorDraftUse({ visualId: "A", datasetId: null }, VISUALS)).toBeNull()
		expect(editorDraftUse(null, VISUALS)).toBeNull()
		expect(editorDraftDatasetId(null, VISUALS)).toBeNull()
	})

	it("the draft of a saved visual that exists adds no user of its own", () => {
		const draft = { visualId: "A", datasetId: "ds" }
		expect(editorDraftUse(draft, VISUALS)).toEqual({
			kind: "saved",
			datasetId: "ds",
			visual: live,
		})
		expect(editorDraftDatasetId(draft, VISUALS)).toBeNull()
		// In the Trash it still exists, and still counts through the visual.
		expect(editorDraftUse({ visualId: "T", datasetId: "ds" }, VISUALS)).toEqual({
			kind: "saved",
			datasetId: "ds",
			visual: trashed,
		})
	})

	it("the draft of a visual that is gone, or being purged, counts for nothing", () => {
		// Purged elsewhere: no longer in the list.
		expect(editorDraftUse({ visualId: "gone", datasetId: "ds" }, VISUALS)).toBeNull()
		expect(editorDraftDatasetId({ visualId: "gone", datasetId: "ds" }, VISUALS)).toBeNull()
		// Being purged: the caller passes the visuals that will remain.
		const remaining = VISUALS.filter((v) => v.id !== "A")
		expect(editorDraftUse({ visualId: "A", datasetId: "ds" }, remaining)).toBeNull()
		// A template row is no visual holding data.
		expect(editorDraftUse({ visualId: "Tpl", datasetId: "ds" }, VISUALS)).toBeNull()
	})
})
