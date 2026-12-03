import { describe, expect, it } from "vitest"
import {
	versionLabel,
	versionLabelParts,
	visualEntryLabelParts,
	visualEntryName,
} from "./versionLabel"

const pasted = { filename: "Pasted data" }
const edited = { filename: "Edited data", editedFrom: "v1" }
const copied = {
	filename: "b1.csv",
	importedFrom: { datasetId: "ds-budget", versionId: "b1" },
}
const names = (id: string) => (id === "ds-budget" ? "budget" : undefined)

describe("versionLabelParts", () => {
	it("is the number, then the file name of an imported version", () => {
		expect(versionLabelParts(pasted, { number: 2 })).toEqual({
			name: "v2 · Pasted data",
			tail: "",
		})
	})

	it("says what made a version in place of its file name", () => {
		expect(versionLabelParts(edited, { number: 3 }).name).toBe("v3 · edited by hand")
		expect(versionLabelParts(copied, { number: 1, datasetName: names }).name).toBe(
			"v1 · from “budget”"
		)
		// Its source gone (or no names given): read as any import.
		expect(versionLabelParts(copied, { number: 1 }).name).toBe("v1 · b1.csv")
	})

	it("puts the date, then latest last, in the tail", () => {
		expect(
			versionLabelParts(pasted, { number: 2, date: "Dec 2, 2026, 9:25 AM", latest: true })
		).toEqual({ name: "v2 · Pasted data", tail: " · Dec 2, 2026, 9:25 AM · latest" })
		expect(versionLabelParts(pasted, { number: 2, latest: true }).tail).toBe(" · latest")
		expect(versionLabelParts(pasted, { number: 2, date: "today" }).tail).toBe(" · today")
	})

	it("leaves the number out when asked", () => {
		expect(versionLabelParts(edited, { number: null }).name).toBe("edited by hand")
		expect(versionLabelParts(pasted, { number: null }).name).toBe("Pasted data")
	})
})

describe("versionLabel", () => {
	it("joins the parts on one line", () => {
		expect(versionLabel(pasted, { number: 2, latest: true })).toBe(
			"v2 · Pasted data · latest"
		)
		expect(versionLabel(pasted, { number: 1 })).toBe("v1 · Pasted data")
		expect(versionLabel(copied, { number: 4, datasetName: names, date: "Jan 1", latest: true })).toBe(
			"v4 · from “budget” · Jan 1 · latest"
		)
	})
})

describe("visualEntryLabelParts", () => {
	it("leads with the file name of an imported entry, then its place in the visual's list", () => {
		expect(visualEntryLabelParts(pasted, { position: 2, count: 3 })).toEqual({
			name: "Pasted data",
			detail: "2 of 3",
		})
	})

	it("leads with what made an entry in place of its file name", () => {
		expect(visualEntryLabelParts(edited, { position: 1, count: 2 }).name).toBe(
			"edited by hand"
		)
		expect(
			visualEntryLabelParts(copied, { position: 1, count: 2, datasetName: names }).name
		).toBe("from “budget”")
		expect(visualEntryLabelParts(copied, { position: 1, count: 2 }).name).toBe("b1.csv")
	})

	it("puts latest on the last entry, then the date, then the note", () => {
		expect(
			visualEntryLabelParts(pasted, {
				position: 3,
				count: 3,
				date: "Dec 2, 2026, 9:25 AM",
				note: "checked",
			}).detail
		).toBe("3 of 3 · latest · Dec 2, 2026, 9:25 AM · checked")
		expect(visualEntryLabelParts(pasted, { position: 2, count: 3, date: "today" }).detail).toBe(
			"2 of 3 · today"
		)
		// An empty note adds nothing.
		expect(visualEntryLabelParts(pasted, { position: 1, count: 1, note: "" }).detail).toBe(
			"1 of 1 · latest"
		)
	})
})

describe("visualEntryName", () => {
	it("quotes the entry's name and adds its place in the list", () => {
		expect(visualEntryName({ filename: "harvest-c.csv" }, { position: 2, count: 3 })).toBe(
			"“harvest-c.csv” (2 of 3)"
		)
		expect(visualEntryName(edited, { position: 3, count: 3 })).toBe(
			"“edited by hand” (3 of 3)"
		)
	})

	it("nests quotes inside the name as single quotes", () => {
		expect(visualEntryName(copied, { position: 1, count: 2, datasetName: names })).toBe(
			"“from ‘budget’” (1 of 2)"
		)
	})
})
