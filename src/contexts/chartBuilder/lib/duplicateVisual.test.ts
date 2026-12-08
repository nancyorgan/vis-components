import { describe, expect, it } from "vitest"

import { EMPTY_CHANNEL_CONFIGS } from "./channelConfig"
import { setCurrentUser } from "../../../lib/currentUser"
import { copyName, duplicateVisual } from "./duplicateVisual"
import { DEFAULT_LABELS_CONFIG } from "./labelsConfig"
import type { Visual } from "./types"
import { emptyEncodings } from "./types"

const mkVisual = (overrides: Partial<Visual> = {}): Visual => ({
	id: "vis-1",
	name: "Kinds of Cats",
	folderId: "fl-pets",
	datasetId: "ds-cats",
	createdAtVersionId: "dv-1",
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: DEFAULT_LABELS_CONFIG,
	thumbnail: "data:image/png;base64,abc",
	createdAt: 1,
	updatedAt: 2,
	...overrides,
})

describe("duplicateVisual", () => {
	it("gives the copy a fresh id, a (copy) name, and now-stamped timestamps", () => {
		const original = mkVisual()
		const copy = duplicateVisual(original, 999)

		expect(copy.id).not.toBe(original.id)
		expect(copy.id).toMatch(/^vs-/)
		expect(copy.name).toBe("Kinds of Cats (copy)")
		expect(copy.createdAt).toBe(999)
		expect(copy.updatedAt).toBe(999)
	})

	it("moves the thumbnail stamp with updatedAt so the copy doesn't read as stale", () => {
		const copy = duplicateVisual(mkVisual({ thumbnailAt: 2 }), 999)
		expect(copy.thumbnailAt).toBe(999)
	})

	it("leaves a never-stamped original's copy never-stamped", () => {
		const copy = duplicateVisual(mkVisual(), 999)
		expect(copy.thumbnailAt).toBeUndefined()
	})

	it("places the copy in the given folder, root included", () => {
		const original = mkVisual({ folderId: "f-a" })
		expect(duplicateVisual(original, 999, "f-b").folderId).toBe("f-b")
		expect(duplicateVisual(original, 999, null).folderId).toBeNull()
		expect(original.folderId).toBe("f-a")
	})

	it("takes the name it is given, and falls back to \"(copy)\" for a blank one", () => {
		const original = mkVisual()
		expect(duplicateVisual(original, 999, null, "  Mine  ").name).toBe("Mine")
		expect(duplicateVisual(original, 999, null, "  ").name).toBe(
			`${original.name} (copy)`
		)
	})

	it("copyName skips the copy names already taken", () => {
		const taken = [
			{ id: "1", name: "Sales (copy)" },
			{ id: "2", name: "sales (COPY 2)" },
		]
		expect(copyName("Sales")).toBe("Sales (copy)")
		expect(copyName("Sales", taken)).toBe("Sales (copy 3)")
	})

	it("preserves folder, dataset, version, thumbnail and all config", () => {
		const original = mkVisual()
		const copy = duplicateVisual(original, 999)

		expect(copy.folderId).toBe("fl-pets")
		expect(copy.datasetId).toBe("ds-cats")
		expect(copy.createdAtVersionId).toBe("dv-1")
		expect(copy.thumbnail).toBe("data:image/png;base64,abc")
		expect(copy.encodings).toEqual(original.encodings)
		expect(copy.channelConfigs).toEqual(original.channelConfigs)
	})

	it("deep-clones nested config so editing the copy can't mutate the original", () => {
		const original = mkVisual({
			fieldTypeOverrides: { sales: "quantitative" },
		})
		const copy = duplicateVisual(original, 999)

		copy.fieldTypeOverrides.sales = "categorical"
		expect(original.fieldTypeOverrides.sales).toBe("quantitative")
		expect(copy.encodings).not.toBe(original.encodings)
	})

	it("copies the visual's own data version list and pick as a separate list", () => {
		const original = mkVisual({ dataVersionIds: ["dv-1", "dv-2"], dataVersionId: "dv-1" })
		const copy = duplicateVisual(original, 999)
		expect(copy.dataVersionIds).toEqual(["dv-1", "dv-2"])
		expect(copy.dataVersionId).toBe("dv-1")
		// A different array: adding data to the copy can't reach the original.
		expect(copy.dataVersionIds).not.toBe(original.dataVersionIds)
		copy.dataVersionIds?.push("dv-3")
		expect(original.dataVersionIds).toEqual(["dv-1", "dv-2"])
		// A visual with no list copies as one with no list.
		expect(duplicateVisual(mkVisual(), 999)).not.toHaveProperty("dataVersionIds")
	})

	it("produces unique ids when duplicating in a tight loop", () => {
		const original = mkVisual()
		const ids = new Set(
			Array.from({ length: 50 }, () => duplicateVisual(original, 999).id)
		)
		expect(ids.size).toBe(50)
	})

	// Last: installing a user is one-way for this module instance.
	it("credits the copy to whoever made it, never the original's saver", () => {
		const original = mkVisual({ updatedBy: { id: "jane", name: "Jane Doe" } })
		expect(duplicateVisual(original, 999)).not.toHaveProperty("updatedBy")
		setCurrentUser({ id: "nancy", name: "Nancy Organ" })
		expect(duplicateVisual(original, 999).updatedBy).toEqual({
			id: "nancy",
			name: "Nancy Organ",
		})
	})
})
