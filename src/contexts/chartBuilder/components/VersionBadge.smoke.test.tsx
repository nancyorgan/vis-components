import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider } from "../../../testSupport/TestProvider"
import type { Dataset, EmbedInstance } from "../lib/types"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentVisualIdAtom,
	embedInstancesAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "../store/atoms"
import type { TestStore } from "../../../testSupport/TestProvider"

import { formatVersionTime } from "./AddFromDataLibraryModal"
import { VersionBadge } from "./VersionBadge"

/** The version badge after a hand edit: it reads the edited copy's version
 *  count, and the popover tags hand-edited versions. */

afterEach(() => {
	cleanup()
	vi.unstubAllGlobals()
})

const ID = "ds-badge-edited"

const dataset = (): Dataset =>
	buildDataset({
		id: ID,
		name: "sales (edited)",
		fields: [{ name: "a", inferredType: "quantitative" }],
		versions: [
			{ id: "v1", filename: "sales.csv", rows: [{ a: "1" }], createdAt: 0 },
			{
				id: "v2",
				filename: "Edited data",
				rows: [{ a: "2" }],
				createdAt: 1,
				editedFrom: "v1",
			},
		],
	})

/** A working copy made by computation: reshaped, then given a column. */
const computed = (): Dataset =>
	buildDataset({
		id: ID,
		name: "sales (reshaped)",
		fields: [
			{ name: "k", inferredType: "categorical" },
			{ name: "v", inferredType: "quantitative" },
			{ name: "double", inferredType: "quantitative" },
		],
		versions: [
			{
				id: "v1",
				filename: "sales.csv",
				rows: [{ a: "1" }],
				createdAt: 0,
				fields: [{ name: "a", inferredType: "quantitative" }],
			},
			{
				id: "v2",
				filename: "Reshaped data",
				rows: [{ k: "a", v: "1" }],
				createdAt: 1,
				editedFrom: "v1",
				fields: [
					{ name: "k", inferredType: "categorical" },
					{ name: "v", inferredType: "quantitative" },
				],
				transform: {
					reshape: { idFields: [], meltFields: ["a"], variableName: "k", valueName: "v" },
				},
			},
			{
				id: "v3",
				filename: "Derived data",
				rows: [{ k: "a", v: "1", double: "2" }],
				createdAt: 2,
				editedFrom: "v2",
				transform: {
					added: [{ id: "d", name: "double", kind: "math", math: { formula: "{v} * 2" } }],
				},
			},
		],
	})

const mount = (
	build: () => Dataset = dataset,
	previewVersionId: string | null = null,
	extra?: (s: TestStore) => void
) => {
	const storage = installInMemoryLocalStorage()
	/* eslint-disable @vc/use-wrapped-json-functions */
	storage.set("vis-components:datasets", JSON.stringify({ [ID]: build() }))
	storage.set("vis-components:currentDatasetId", JSON.stringify(ID))
	/* eslint-enable @vc/use-wrapped-json-functions */
	let store: TestStore | null = null
	const utils = render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(loadedDatasetsAtom, { [ID]: build() })
				s.set(currentDatasetIdAtom, ID)
				s.set(currentDataVersionIdsAtom, null)
				s.set(previewVersionIdAtom, previewVersionId)
				extra?.(s)
			}}
		>
			<VersionBadge />
		</TestProvider>
	)
	return { ...utils, store: store! }
}

/** Data set rows of the popover, newest entry first. */
const rows = () => [...document.querySelectorAll("li")]

const buttonIn = (li: Element | undefined, label: string): HTMLButtonElement => {
	const btn = Array.from(li?.querySelectorAll("button") ?? []).find(
		(b) => b.textContent?.trim() === label
	)
	if (!btn) throw new Error(`no ${label} button`)
	return btn
}

/** A row's label, as its pick button (the row's first button) shows it:
 *  the bold name line, then the muted detail line. */
const rowLabel = (li: Element | undefined): [string, string] => {
	const lines = li?.querySelector("button")?.children
	return [lines?.[0]?.textContent ?? "", lines?.[1]?.textContent ?? ""]
}

/** The popover header's line for the entry in use. */
const inUseLine = () =>
	screen.getByTestId("version-badge").parentElement?.querySelector(".text-xs")
		?.textContent

describe("VersionBadge with a hand-edited version", () => {
	it("counts the copy's versions and leads the edited one's row with what made it", () => {
		mount()
		const badge = screen.getByTestId("version-badge")
		expect(badge.textContent).toContain("sales (edited)")
		expect(badge.textContent).toContain("v2 of 2 · latest")

		fireEvent.click(badge)
		expect(rows()).toHaveLength(2)
		expect(rowLabel(rows()[0])).toEqual([
			"edited by hand",
			`2 of 2 · latest · ${formatVersionTime(1)}`,
		])
		expect(rowLabel(rows()[1])).toEqual(["sales.csv", `1 of 2 · ${formatVersionTime(0)}`])
		expect(rows()[1]?.textContent).not.toContain("edited by hand")
	})

	it("leads reshaped and derived versions' rows with what made them", () => {
		mount(computed)
		const badge = screen.getByTestId("version-badge")
		expect(badge.textContent).toContain("v3 of 3 · latest")
		fireEvent.click(badge)
		expect(rows().map((li) => rowLabel(li)[0])).toEqual([
			"added “double”",
			"reshaped (wide → long)",
			"sales.csv",
		])
		expect(rowLabel(rows()[2])[1]).toBe(`1 of 3 · ${formatVersionTime(0)}`)
		// The header names the entry in use the same way, in the same order.
		expect(inUseLine()).toBe(`added “double” · 3 of 3 · latest · ${formatVersionTime(2)}`)
	})
})

/** A data set three visuals share: v1 it was created with (unscoped), v2
 *  another visual added (scoped, on that visual's list only), v3 this
 *  visual added (scoped, on this visual's list). */
const shared = (): Dataset =>
	buildDataset({
		id: ID,
		name: "sales",
		fields: [{ name: "a", inferredType: "quantitative" }],
		versions: [
			{ id: "v1", filename: "2024.csv", rows: [{ a: "1" }], createdAt: 0 },
			{
				id: "v2",
				filename: "theirs.csv",
				rows: [{ a: "2" }],
				createdAt: 1,
				scoped: true,
				note: "Added by the other chart",
			},
			{ id: "v3", filename: "2025.csv", rows: [{ a: "3" }], createdAt: 2, scoped: true },
		],
	})

const mountShared = (
	previewVersionId: string | null = null,
	extra?: (s: TestStore) => void
) =>
	mount(shared, previewVersionId, (s) => {
		s.set(currentDataVersionIdsAtom, ["v1", "v3"])
		extra?.(s)
	})

describe("VersionBadge lists the visual's own entries", () => {
	it("counts and numbers within the visual's list, not the data set", () => {
		mountShared()
		const badge = screen.getByTestId("version-badge")
		expect(badge.textContent).toContain("v2 of 2 · latest")
		fireEvent.click(badge)
		expect(rows()).toHaveLength(2)
		// v3 of the data set is this visual's second entry: the row leads
		// with its file name, its place in the list after it.
		expect(rowLabel(rows()[0])).toEqual([
			"2025.csv",
			`2 of 2 · latest · ${formatVersionTime(2)}`,
		])
		expect(rowLabel(rows()[1])).toEqual(["2024.csv", `1 of 2 · ${formatVersionTime(0)}`])
		expect(inUseLine()).toBe(`2025.csv · 2 of 2 · latest · ${formatVersionTime(2)}`)
		expect(document.body.textContent).not.toContain("theirs.csv")
	})

	it("the header's line ends with the note of the entry in use", () => {
		mount(shared, "v2", (s) => s.set(currentDataVersionIdsAtom, ["v1", "v2", "v3"]))
		fireEvent.click(screen.getByTestId("version-badge"))
		expect(inUseLine()).toBe(
			`theirs.csv · 2 of 3 · ${formatVersionTime(1)} · Added by the other chart`
		)
	})

	it("a visual with no list holds only the unscoped versions", () => {
		mount(shared)
		expect(screen.getByTestId("version-badge").textContent).toContain("v1 of 1 · latest")
	})

	it("picking a row sets the visual's pick, and the last entry clears it", () => {
		const { store } = mountShared()
		fireEvent.click(screen.getByTestId("version-badge"))
		// The row's first button is the pick.
		const pick = rows()[1]?.querySelector("button")
		if (!pick) throw new Error("no pick button")
		fireEvent.click(pick)
		expect(store.get(previewVersionIdAtom)).toBe("v1")
		const badge = screen.getByTestId("version-badge")
		expect(badge.textContent).toContain("v1 of 2")
		expect(badge.textContent).not.toContain("latest")
		fireEvent.click(badge)
		fireEvent.click(screen.getByRole("button", { name: "← Back to latest" }))
		expect(store.get(previewVersionIdAtom)).toBeNull()
	})
})

describe("VersionBadge Remove", () => {
	it("is on every row, the drawn one included, and on none with one entry", () => {
		mountShared()
		fireEvent.click(screen.getByTestId("version-badge"))
		// Always shown, not revealed on hover.
		for (const li of rows()) expect(buttonIn(li, "Remove").className).not.toMatch(/opacity-0/)
		cleanup()

		mount(shared)
		fireEvent.click(screen.getByTestId("version-badge"))
		expect(rows()).toHaveLength(1)
		expect(() => buttonIn(rows()[0], "Remove")).toThrow()
	})

	it("takes the entry off this visual's list and leaves the data set's versions", () => {
		const confirm = vi.fn(() => true)
		vi.stubGlobal("confirm", confirm)
		const { store } = mountShared()
		fireEvent.click(screen.getByTestId("version-badge"))
		fireEvent.click(buttonIn(rows()[1], "Remove"))
		expect(confirm).toHaveBeenLastCalledWith(
			"Remove “2024.csv” (1 of 2) from this visualization? Other visualizations are not affected, and the data stays in the data library."
		)
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v3"])
		expect(store.get(loadedDatasetsAtom)[ID]!.versions.map((v) => v.id)).toEqual([
			"v1",
			"v2",
			"v3",
		])
		// One entry left: nothing to remove.
		expect(rows()).toHaveLength(1)
		expect(() => buttonIn(rows()[0], "Remove")).toThrow()
	})

	it("removing the entry shown draws the last one remaining, and the confirm names it", () => {
		const confirm = vi.fn(() => true)
		vi.stubGlobal("confirm", confirm)
		const { store } = mountShared()
		fireEvent.click(screen.getByTestId("version-badge"))
		// The drawn entry is the last (v3 of the data set, 2 of 2 here).
		fireEvent.click(buttonIn(rows()[0], "Remove"))
		expect(confirm).toHaveBeenLastCalledWith(
			"Remove “2025.csv” (2 of 2) from this visualization? It is the version shown; the visualization will show “2024.csv” (1 of 2) instead. Other visualizations are not affected, and the data stays in the data library."
		)
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1"])
		expect(store.get(previewVersionIdAtom)).toBeNull()
		expect(screen.getByTestId("version-badge").textContent).toContain("v1 of 1 · latest")
		expect(rows()).toHaveLength(1)
		expect(rowLabel(rows()[0])[0]).toBe("2024.csv")
	})

	it("removing a picked entry that is shown lands on the last entry", () => {
		const confirm = vi.fn(() => true)
		vi.stubGlobal("confirm", confirm)
		const { store } = mount(shared, "v1", (s) =>
			s.set(currentDataVersionIdsAtom, ["v1", "v2", "v3"])
		)
		expect(screen.getByTestId("version-badge").textContent).toContain("v1 of 3")
		fireEvent.click(screen.getByTestId("version-badge"))
		fireEvent.click(buttonIn(rows()[2], "Remove"))
		expect(confirm).toHaveBeenLastCalledWith(
			"Remove “2024.csv” (1 of 3) from this visualization? It is the version shown; the visualization will show “2025.csv” (3 of 3) instead. Other visualizations are not affected, and the data stays in the data library."
		)
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v2", "v3"])
		expect(store.get(previewVersionIdAtom)).toBeNull()
		expect(screen.getByTestId("version-badge").textContent).toContain("v2 of 2 · latest")
	})

	it("does nothing when the confirm is declined", () => {
		vi.stubGlobal("confirm", vi.fn(() => false))
		const { store } = mountShared()
		fireEvent.click(screen.getByTestId("version-badge"))
		fireEvent.click(buttonIn(rows()[1], "Remove"))
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", "v3"])
	})

	it("warns when a published copy of this visualization is pinned to that version", () => {
		const confirm = vi.fn(() => false)
		vi.stubGlobal("confirm", confirm)
		const pinned = (id: string, visualId: string, versionId: string | null): EmbedInstance => ({
			id,
			visualId,
			versionId,
			createdAt: 0,
			lastExportedAt: 0,
			publishId: `pub-${id}`,
			publishedUrls: { full: `https://example.test/embeds/pub-${id}/index.html` },
		})
		mountShared(null, (s) => {
			s.set(currentVisualIdAtom, "vis-1")
			s.set(embedInstancesAtom, {
				a: pinned("a", "vis-1", "v1"),
				// Another visual's pin, and this visual's live copy, don't count.
				b: pinned("b", "vis-2", "v3"),
				c: pinned("c", "vis-1", null),
			})
		})
		fireEvent.click(screen.getByTestId("version-badge"))
		fireEvent.click(buttonIn(rows()[1], "Remove"))
		expect(confirm).toHaveBeenLastCalledWith(
			"Remove “2024.csv” (1 of 2) from this visualization? Other visualizations are not affected, and the data stays in the data library. A published copy of this visualization is pinned to this version and stays published as it is."
		)
	})
})

describe("VersionBadge Add from the data library", () => {
	it("lists the versions the visual doesn't hold and adds the ones checked", () => {
		const { store } = mountShared()
		fireEvent.click(screen.getByTestId("version-badge"))
		fireEvent.click(screen.getByRole("button", { name: "Add from the data library…" }))
		const dialog = screen.getByRole("dialog")
		expect(dialog.textContent).toContain(
			"Data stored for “sales” that this visualization doesn’t hold"
		)
		// Only v2: labelled by its file name, date and note, with no number.
		const boxes = dialog.querySelectorAll('input[type="checkbox"]')
		expect(boxes).toHaveLength(1)
		expect(dialog.textContent).toContain("theirs.csv")
		expect(dialog.textContent).toContain("Added by the other chart")
		const add = screen.getByRole("button", { name: "Add" }) as HTMLButtonElement
		expect(add.disabled).toBe(true)
		fireEvent.click(screen.getByLabelText(/theirs\.csv/))
		expect(add.disabled).toBe(false)
		fireEvent.click(add)
		expect(screen.queryByRole("dialog")).toBeNull()
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", "v3", "v2"])
		// It draws what was just added: the new last entry.
		expect(screen.getByTestId("version-badge").textContent).toContain("v3 of 3 · latest")
	})

	it("says so when the visual already holds everything", () => {
		mount(shared, null, (s) => s.set(currentDataVersionIdsAtom, ["v1", "v2", "v3"]))
		fireEvent.click(screen.getByTestId("version-badge"))
		fireEvent.click(screen.getByRole("button", { name: "Add from the data library…" }))
		expect(screen.getByRole("dialog").textContent).toContain(
			"This visualization already holds all the data stored for “sales”."
		)
		expect(screen.queryByRole("button", { name: "Add" })).toBeNull()
	})
})

describe("VersionBadge export list of changes", () => {
	it("sits at the bottom of the popover and downloads a CSV of the versions", async () => {
		const blobs: Blob[] = []
		vi.stubGlobal("URL", {
			...URL,
			createObjectURL: (b: Blob) => {
				blobs.push(b)
				return "blob:test"
			},
			revokeObjectURL: () => {},
		})
		const click = vi
			.spyOn(HTMLAnchorElement.prototype, "click")
			.mockImplementation(() => {})
		mount(computed)
		fireEvent.click(screen.getByTestId("version-badge"))
		const link = screen.getByRole("button", { name: "Export list of changes" })
		// Last thing in the popover, after the version list and its "Add
		// from the data library…" link.
		expect(link.previousElementSibling?.textContent).toBe("Add from the data library…")
		expect(link.previousElementSibling?.previousElementSibling?.tagName).toBe("UL")
		expect(link.nextElementSibling).toBeNull()
		fireEvent.click(link)
		await vi.waitFor(() => expect(click).toHaveBeenCalled())
		const anchor = click.mock.contexts[0] as HTMLAnchorElement
		expect(anchor.download).toBe("sales-reshaped-versions.csv")
		const text = await blobs[0]?.text()
		const lines = text?.split("\n") ?? []
		// Led by the UTF-8 byte-order mark, so Excel reads the quotes and
		// symbols in the Change column instead of garbling them.
		expect(lines[0]).toBe(
			"﻿Data set,Version,Date,Type,Change,Made from,File,Note,Rows,Columns,Latest"
		)
		expect(lines).toHaveLength(4)
		expect(lines[3]).toContain("v3")
		expect(lines[3]).toContain("Derived data")
		click.mockRestore()
	})
})
