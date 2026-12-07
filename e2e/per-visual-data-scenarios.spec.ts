/* eslint-disable @vc/use-wrapped-json-functions -- logging stored version lists in the test process */
import { expect, test, type Locator, type Page } from "@playwright/test"
import {
	A_LABELS,
	B_LABELS,
	C_LABELS,
	FILE_A,
	FILE_B,
	FILE_C,
	badge,
	badgeArea,
	csv,
	duplicateInLibrary,
	encodings,
	expectChartDraws,
	expectVersionList,
	goToDataTab,
	goToLibrary,
	libraryCard,
	listLength,
	makeVisual,
	note,
	offerDialog,
	offerItem,
	offerRow,
	openBadge,
	openFromLibrary,
	openLibraryPicker,
	pickVersion,
	removeVersion,
	storedByName,
	storedDataTrash,
	storedOrFail,
	trackErrors,
	uploadAsVersion,
	waitForStored,
	type StoredVisual,
} from "./perVisualDataHelpers"

/** User scenarios for "each visualization keeps its own list of data
 *  versions" (APPLICATION.md §2.4 "Each visual holds its own versions",
 *  "New data is offered to the other visualizations", §2.4a, §2.5, §14
 *  "Trash"), driven end to end through the real UI from an empty browser,
 *  as `per-visual-data.spec.ts` is (the helpers both share are in
 *  `perVisualDataHelpers.ts`).
 *
 *  1. Original + copy, the full walk over files A, B, C, D: what each
 *     holds, the same file stored once, removing from one never touches
 *     the other (the entry drawn included), a version nobody holds stays
 *     stored and comes back.
 *  2. The offer accepted for a visual drawing an older entry by its pick:
 *     the new data joins its list and it keeps its pick.
 *  3. The offer accepted for a visual with its own derived variable: the
 *     variable is made again over the new data.
 *  4. Two visuals from one template on one data set go their own ways; the
 *     template's source is untouched; a template holds no data.
 *  5. Leaving the editor right after adding a version keeps it.
 *  6. Empty trash asks about the data sets only the purged visuals used.
 *  7. A single row's Delete forever names the data set it left unused and
 *     moves it to the Data trash only when asked.
 *  8. The offer accepted for a copy reshaped wide → long: the reshape is
 *     made again over the new wide file, and the copy draws it long.
 *  9. A hand edit of the reshaped copy's long table is not offered to the
 *     original, which draws the wide table (a duplicate of the copy, the
 *     control, is).
 * 10. Applying a reshape is never offered; the original keeps its wide
 *     version alone. */

const FILE_D = csv("harvest-d.csv", "fruit,count\nNectarine,61\nOlive,72\nPapaya,83\n")
const D_LABELS = ["Nectarine", "Olive", "Papaya"]

/** The offer is up and names `names`, each unchecked; leave them all. */
const declineOffer = async (page: Page, names: string[]) => {
	await expect(offerDialog(page)).toBeVisible()
	for (const name of names) await expect(offerRow(page, name)).not.toBeChecked()
	await offerDialog(page).getByRole("button", { name: "Leave them as they are", exact: true }).click()
	await expect(offerDialog(page)).toHaveCount(0)
}

/** The offer is up; check `names` and accept. */
const acceptOffer = async (page: Page, names: string[]) => {
	await expect(offerDialog(page)).toBeVisible()
	for (const name of names) {
		await expect(offerRow(page, name)).not.toBeChecked()
		await offerRow(page, name).check()
	}
	await offerDialog(page).getByRole("button", { name: "Update checked", exact: true }).click()
	await expect(offerDialog(page)).toHaveCount(0)
}

/** After an add whose badge has already updated: the offer, which is put up
 *  synchronously as the add's dialog closes, is NOT shown (no other visual
 *  qualifies). Soft, so a stray offer is reported and dismissed and the walk
 *  goes on. */
const expectNoOffer = async (page: Page, why: string) => {
	const shown = await offerDialog(page).isVisible()
	expect.soft(shown, `no "Update other visualizations?" expected: ${why}`).toBe(false)
	if (shown) {
		test.info().annotations.push({
			type: "unexpected offer",
			description: `${why}: ${await offerDialog(page).innerText()}`,
		})
		await offerDialog(page)
			.getByRole("button", { name: "Leave them as they are", exact: true })
			.click()
		await expect(offerDialog(page)).toHaveCount(0)
	}
}

/** The version rows the Data tab's rail lists under data set `name`. */
const railVersionRows = (page: Page, name: string) =>
	page
		.getByTestId("data-folder-tree")
		.locator("[data-dataset-row]")
		.filter({ has: page.getByText(name, { exact: true }) })
		.locator("..")
		.locator("[data-version-row]")

const dataTableRows = (page: Page, name: string) =>
	page
		.getByTestId("data-table")
		.locator("tr[data-dataset-id]")
		.filter({ has: page.getByText(name, { exact: true }) })

// ---------------------------------------------------------------------------

test("1. original and copy: A, B, C, D added and removed one visual at a time", async ({
	page,
}) => {
	test.setTimeout(420_000)
	const checkErrors = trackErrors(page)
	const ORIG = "Walk original"
	const COPY = `${ORIG} (copy)`
	let origId = ""
	let copyId = ""

	await test.step("original and its duplicate both start on A", async () => {
		origId = await makeVisual(page, ORIG, FILE_A, A_LABELS)
		copyId = await duplicateInLibrary(page, ORIG)
		await openFromLibrary(page, COPY, copyId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectChartDraws(page, A_LABELS, B_LABELS)
	})

	await test.step("B into the copy only (offer declined)", async () => {
		await uploadAsVersion(page, FILE_B)
		await declineOffer(page, [ORIG])
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectChartDraws(page, B_LABELS, A_LABELS)
		await waitForStored(page, COPY, listLength(2), "the copy's A, B")
	})

	await test.step("C into the original (offer declined)", async () => {
		await openFromLibrary(page, ORIG, origId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectChartDraws(page, A_LABELS, B_LABELS)
		await uploadAsVersion(page, FILE_C)
		await declineOffer(page, [COPY])
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectChartDraws(page, C_LABELS, A_LABELS)
		await waitForStored(page, ORIG, listLength(2), "the original's A, C")
	})

	await test.step("the same C file into the copy is stored once", async () => {
		await openFromLibrary(page, COPY, copyId)
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await uploadAsVersion(page, FILE_C)
		await expect(badge(page)).toContainText("v3 of 3 · latest")
		// The original already holds C, so nobody is left to offer it to.
		await expectNoOffer(page, "the original already holds C")
		await expect(
			page.getByRole("status").filter({
				hasText:
					"This file is already stored; it was added to this visualization without storing it again.",
			})
		).toBeVisible()
		await expectChartDraws(page, C_LABELS, B_LABELS)
		await waitForStored(page, COPY, listLength(3), "the copy's A, B, C")
		const orig = (await storedByName(page, ORIG))!
		const copy = (await storedByName(page, COPY))!
		// One stored C, on both lists.
		expect(copy.dataVersionIds![2]).toBe(orig.dataVersionIds![1])
	})

	await test.step("the Data tab lists one C version, not two", async () => {
		await goToDataTab(page)
		const rows = railVersionRows(page, "harvest-a")
		await expect(rows).toHaveCount(3)
		await expect(rows.filter({ hasText: "harvest-c.csv" })).toHaveCount(1)
		await expect(rows.nth(0)).toHaveText("v1 · harvest-a.csv")
		await expect(rows.nth(1)).toHaveText("v2 · harvest-b.csv")
		await expect(rows.nth(2)).toHaveText("v3 · harvest-c.csv")
		await expect(dataTableRows(page, "harvest-a")).toHaveCount(1)
	})

	await test.step("D into the original (declined), then the same D into the copy", async () => {
		await openFromLibrary(page, ORIG, origId)
		await uploadAsVersion(page, FILE_D)
		await declineOffer(page, [COPY])
		await expect(badge(page)).toContainText("v3 of 3 · latest")
		await expectChartDraws(page, D_LABELS, C_LABELS)
		await waitForStored(page, ORIG, listLength(3), "the original's A, C, D")

		await openFromLibrary(page, COPY, copyId)
		await uploadAsVersion(page, FILE_D)
		await expect(badge(page)).toContainText("v4 of 4 · latest")
		await expectNoOffer(page, "the original already holds D")
		await expectChartDraws(page, D_LABELS, C_LABELS)
		await waitForStored(page, COPY, listLength(4), "the copy's A, B, C, D")
	})

	await test.step("the original holds A, C, D; the copy A, B, C, D", async () => {
		await expect(badge(page)).toContainText("v4 of 4 · latest")
		await expectVersionList(page, ["harvest-a.csv", "harvest-b.csv", "harvest-c.csv", "harvest-d.csv"])

		await openFromLibrary(page, ORIG, origId)
		await expect(badge(page)).toContainText("v3 of 3 · latest")
		await expectVersionList(page, ["harvest-a.csv", "harvest-c.csv", "harvest-d.csv"])
		await expect(badgeArea(page)).not.toContainText("harvest-b.csv")

		await goToDataTab(page)
		const rows = railVersionRows(page, "harvest-a")
		await expect(rows).toHaveCount(4)
		await expect(rows.nth(3)).toHaveText("v4 · harvest-d.csv")
		await expect(rows.filter({ hasText: "harvest-c.csv" })).toHaveCount(1)
		await expect(rows.filter({ hasText: "harvest-d.csv" })).toHaveCount(1)
	})

	await test.step("C off the original: the copy still holds C and draws it", async () => {
		await openFromLibrary(page, ORIG, origId)
		// Not the entry drawn (D is): the chart stays on D.
		expect(await removeVersion(page, 2)).toBe(
			"Remove “harvest-c.csv” (2 of 3) from this visualization? Other visualizations are not affected, and the data stays in the data library."
		)
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectVersionList(page, ["harvest-a.csv", "harvest-d.csv"])
		await expectChartDraws(page, D_LABELS, C_LABELS)
		await waitForStored(page, ORIG, listLength(2), "the original's A, D")

		await openFromLibrary(page, COPY, copyId)
		await expect(badge(page)).toContainText("v4 of 4 · latest")
		await expectVersionList(page, ["harvest-a.csv", "harvest-b.csv", "harvest-c.csv", "harvest-d.csv"])
		await pickVersion(page, 3)
		await expect(badge(page)).toContainText("v3 of 4")
		await expect(badge(page)).toHaveClass(/amber/)
		await expectChartDraws(page, C_LABELS, D_LABELS)
	})

	await test.step("C off the copy too, while it is drawn: the copy lands on D; the original is unaffected", async () => {
		// Remove is on every row, the drawn entry included: no need to go
		// back to the latest first. The confirm says where the chart lands —
		// the last entry remaining — naming both as the list does now.
		expect(await removeVersion(page, 3)).toBe(
			"Remove “harvest-c.csv” (3 of 4) from this visualization? It is the version shown; the visualization will show “harvest-d.csv” (4 of 4) instead. Other visualizations are not affected, and the data stays in the data library."
		)
		await expect(badge(page)).toContainText("v3 of 3 · latest")
		await expect(badge(page)).not.toHaveClass(/amber/)
		await expectVersionList(page, ["harvest-a.csv", "harvest-b.csv", "harvest-d.csv"])
		await expectChartDraws(page, D_LABELS, C_LABELS)
		await waitForStored(page, COPY, listLength(3), "the copy's A, B, D")
		// Its pick of C went with it: it follows its last entry, the D both
		// visuals hold.
		const copy = await storedOrFail(page, COPY)
		const orig = await storedOrFail(page, ORIG)
		expect(copy.dataVersionId ?? null).toBeNull()
		expect(copy.dataVersionIds?.[2]).toBe(orig.dataVersionIds?.[1])

		await openFromLibrary(page, ORIG, origId)
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectVersionList(page, ["harvest-a.csv", "harvest-d.csv"])
		await expectChartDraws(page, D_LABELS, C_LABELS)
	})

	await test.step("C is still stored, unused, in the Data tab", async () => {
		await goToDataTab(page)
		const rows = railVersionRows(page, "harvest-a")
		await expect(rows).toHaveCount(4)
		await expect(rows.nth(2)).toHaveText("v3 · harvest-c.csv · unused")
	})

	await test.step("C comes back to each with “Add from the data library…”", async () => {
		for (const [name, id, before, after] of [
			[ORIG, origId, ["harvest-a.csv", "harvest-d.csv"], 3],
			[COPY, copyId, ["harvest-a.csv", "harvest-b.csv", "harvest-d.csv"], 4],
		] as const) {
			await openFromLibrary(page, name, id)
			await openBadge(page)
			await badgeArea(page).getByRole("button", { name: "Add from the data library…" }).click()
			const picker = page.getByRole("dialog").filter({ hasText: "Add from the data library" })
			const c = picker.getByRole("checkbox", { name: /harvest-c\.csv/ })
			await expect(c).toBeVisible()
			await c.check()
			await picker.getByRole("button", { name: "Add", exact: true }).click()
			await expect(picker).toHaveCount(0)
			// Versions checked under "This visualization's data" are never offered.
			await expect(badge(page)).toContainText(`v${after} of ${after} · latest`)
			await expectNoOffer(page, "a version taken back from this visualization's data")
			await expectVersionList(page, [...before, "harvest-c.csv"])
			await expectChartDraws(page, C_LABELS, D_LABELS)
			await waitForStored(page, name, listLength(after), `${name}'s list with C back`)
		}
		await goToDataTab(page)
		const rows = railVersionRows(page, "harvest-a")
		await expect(rows).toHaveCount(4)
		await expect(rows.nth(2)).toHaveText("v3 · harvest-c.csv")
	})

	checkErrors()
})

test("2. accepting the offer for a visual that picked an older version", async ({ page }) => {
	test.setTimeout(300_000)
	const checkErrors = trackErrors(page)
	const ORIG = "Pinned original"
	const COPY = `${ORIG} (copy)`
	let v1Id = ""
	let bId = ""
	let cId = ""

	const origId = await makeVisual(page, ORIG, FILE_A, A_LABELS)
	const copyId = await duplicateInLibrary(page, ORIG)

	await test.step("the original takes B, then picks v1 (amber “v1 of 2”)", async () => {
		await openFromLibrary(page, ORIG, origId)
		await uploadAsVersion(page, FILE_B)
		await declineOffer(page, [COPY])
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await waitForStored(page, ORIG, listLength(2), "the original's A, B")
		;[v1Id, bId] = (await storedByName(page, ORIG))!.dataVersionIds!

		await pickVersion(page, 1)
		await expect(badge(page)).toContainText("v1 of 2")
		await expect(badge(page)).not.toContainText("latest")
		await expect(badge(page)).toHaveClass(/amber/)
		await expectChartDraws(page, A_LABELS, B_LABELS)
		await waitForStored(page, ORIG, (v) => v?.dataVersionId === v1Id, "the pick of v1")
	})

	await test.step("C into the copy, accepted for the original", async () => {
		await openFromLibrary(page, COPY, copyId)
		await expect(badge(page)).toContainText("v1 of 1")
		await uploadAsVersion(page, FILE_C)
		await expect(offerDialog(page)).toBeVisible()
		note("offer row for the picked original", await offerItem(page, ORIG).innerText())
		// It deliberately picked an older entry, so the row says the new data
		// joins its list and it keeps showing that entry — named as its list
		// will read once C is added (it holds 2, gains 1) — in place of
		// which version it draws relative to the change.
		await expect(offerItem(page, ORIG)).toContainText(
			"has picked an older version · the new data is added, and it keeps showing “harvest-a.csv” (1 of 3)"
		)
		await expect(offerItem(page, ORIG)).not.toContainText("on the version this one showed before")
		await acceptOffer(page, [ORIG])
		// The copy draws its own C, as before the offer.
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectChartDraws(page, C_LABELS, A_LABELS)
		await waitForStored(page, ORIG, listLength(3), "the accepted C on the original")
		await waitForStored(page, COPY, listLength(2), "the copy's own A, C")
		cId = (await storedByName(page, COPY))!.dataVersionIds![1]
	})

	await test.step("the original holds A, B, C and keeps drawing its pick, A", async () => {
		const stored = (await storedByName(page, ORIG))!
		note(
			"original after accept (stored)",
			`dataVersionIds=${JSON.stringify(stored.dataVersionIds)} dataVersionId=${JSON.stringify(stored.dataVersionId)} (v1=${v1Id}, C=${cId})`
		)
		// APPLICATION.md §2.4: C joins its list, and its saved pick stays.
		expect(stored.dataVersionIds).toEqual([v1Id, bId, cId])
		expect(stored.dataVersionId).toBe(v1Id)

		await openFromLibrary(page, ORIG, origId)
		await expect(badge(page)).toContainText("v1 of 3")
		await expect(badge(page)).not.toContainText("latest")
		await expect(badge(page)).toHaveClass(/amber/)
		await expectVersionList(page, ["harvest-a.csv", "harvest-b.csv", "harvest-c.csv"])
		await expectChartDraws(page, A_LABELS, [...B_LABELS, ...C_LABELS])
	})

	await test.step("the copy is unchanged: its own A, C, drawing C", async () => {
		const copy = (await storedByName(page, COPY))!
		expect(copy.dataVersionIds).toEqual([v1Id, cId])
		expect(copy.dataVersionId ?? null).toBeNull()
		await openFromLibrary(page, COPY, copyId)
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectVersionList(page, ["harvest-a.csv", "harvest-c.csv"])
		await expectChartDraws(page, C_LABELS, [...A_LABELS, ...B_LABELS])
	})

	checkErrors()
})

test("3. accepting the offer re-makes the other visual's derived variable over the new data", async ({
	page,
}) => {
	test.setTimeout(300_000)
	const checkErrors = trackErrors(page)
	const ORIG = "Derived original"
	const COPY = `${ORIG} (copy)`

	const origId = await makeVisual(page, ORIG, FILE_A, A_LABELS)
	const copyId = await duplicateInLibrary(page, ORIG)
	const table = page.locator("table").filter({ has: page.getByRole("button", { name: "New derived variable" }) })

	const openTray = async () => {
		const expand = page.getByRole("button", { name: "Expand", exact: true })
		if (await expand.isVisible()) await expand.click()
		await expect(page.getByRole("button", { name: "New derived variable" })).toBeVisible()
	}

	await test.step("the copy gets a derived variable “bumped” = {count} + 1", async () => {
		await openFromLibrary(page, COPY, copyId)
		await openTray()
		await page.getByRole("button", { name: "New derived variable" }).click()
		const modal = page.getByRole("dialog", { name: "New derived variable" })
		await expect(modal).toBeVisible()
		await modal.getByLabel("Name", { exact: true }).fill("bumped")
		await modal.getByRole("radio", { name: "Math", exact: true }).check()
		await modal.getByLabel("Formula").fill("{count} + 1")
		await modal.getByRole("button", { name: "Save", exact: true }).click()
		await expect(modal).toHaveCount(0)
		// A derived variable is never offered.
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectNoOffer(page, "a derived variable is never offered")
		await expectVersionList(page, ["harvest-a.csv", "added “bumped”"])
		await expect(table.getByRole("columnheader").filter({ hasText: "bumped" })).toHaveCount(1)
		await expect(table.getByText("13", { exact: true }).first()).toBeVisible()
		await expect(table.getByText("26", { exact: true }).first()).toBeVisible()
		await waitForStored(page, COPY, listLength(2), "the copy's derived version")
	})

	await test.step("B into the original, accepted for the copy (“Will re-apply”)", async () => {
		await openFromLibrary(page, ORIG, origId)
		await uploadAsVersion(page, FILE_B)
		await expect(offerDialog(page)).toBeVisible()
		note("offer row for the copy with its own variable", await offerItem(page, COPY).innerText())
		await expect(offerItem(page, COPY)).toContainText("Will re-apply: “bumped”.")
		await acceptOffer(page, [COPY])
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectChartDraws(page, B_LABELS, A_LABELS)
		// The original has no variable of its own.
		await openTray()
		await expect(table.getByRole("columnheader").filter({ hasText: "bumped" })).toHaveCount(0)
		await waitForStored(page, COPY, listLength(4), "the copy's accepted B and its re-made variable")
	})

	await test.step("the copy draws B with “bumped” made again over it", async () => {
		await openFromLibrary(page, COPY, copyId)
		await expect(badge(page)).toContainText("v4 of 4 · latest")
		await expectVersionList(page, [
			"harvest-a.csv",
			"added “bumped”",
			"harvest-b.csv",
			"added “bumped”",
		])
		await expectChartDraws(page, B_LABELS, A_LABELS)
		await openTray()
		await expect(table.getByRole("columnheader").filter({ hasText: "bumped" })).toHaveCount(1)
		for (const value of ["411", "521", "631", "741"]) {
			await expect(table.getByText(value, { exact: true }).first()).toBeVisible()
		}
	})

	checkErrors()
})

test("4. visuals from one template on one data set go their own ways; templates hold no data", async ({
	page,
}) => {
	test.setTimeout(420_000)
	const checkErrors = trackErrors(page)
	const SOURCE = "Template source"
	const TEMPLATE = "Harvest layout"
	const ONE = "From template one"
	const TWO = "From template two"
	const THREE = "From template three"
	let sourceBefore: StoredVisual | undefined
	let oneId = ""
	let twoId = ""
	let sharedDatasetId = ""

	const startFromTemplate = async (name: string) => {
		await page.getByRole("button", { name: "More ways to start" }).click()
		await page.getByRole("menuitem", { name: /New from template/ }).click()
		const picker = page.getByRole("dialog").filter({ hasText: "New from template" })
		await expect(picker).toBeVisible()
		const useCurrent = picker.getByRole("checkbox", { name: /Use the current data set/ })
		if ((await useCurrent.count()) > 0) await expect(useCurrent).not.toBeChecked()
		await picker.getByText(TEMPLATE, { exact: true }).dblclick()
		const nameStep = page.getByRole("dialog").filter({ hasText: `New from template: ${TEMPLATE}` })
		await expect(nameStep).toBeVisible()
		await nameStep.getByLabel("Name", { exact: true }).fill(name)
		await nameStep.getByRole("button", { name: "Start", exact: true }).click()
		await expect(page).toHaveURL(/\/editor\/new\?.*templateId=/)
		// Pending: the design, no data, nothing to save yet.
		await expect(page.getByRole("button", { name: "Save visualization" })).toBeDisabled()
		await expect(badge(page)).toHaveCount(0)
	}

	await test.step("build a chart and save it as a template", async () => {
		await makeVisual(page, SOURCE, FILE_A, A_LABELS)
		await encodings(page).getByLabel("Color", { exact: true }).selectOption("fruit")
		await waitForStored(
			page,
			SOURCE,
			(v) => (v as { encodings?: { hue?: { field?: string } } } | undefined)?.encodings?.hue?.field === "fruit",
			"the color encoding"
		)
		await page.getByRole("button", { name: "More ways to save" }).click()
		await page.getByRole("menuitem", { name: /Save as new template/ }).click()
		await page.getByLabel("Template name").fill(TEMPLATE)
		await page.getByRole("button", { name: "Save template" }).click()
		await expect(page.getByRole("status").filter({ hasText: "Saved as template" })).toBeVisible()
		await page.keyboard.press("Escape")
		await waitForStored(page, TEMPLATE, (v) => v?.template !== undefined, "the template")
		sourceBefore = await storedByName(page, SOURCE)
	})

	await test.step("first visual from the template: upload file A", async () => {
		await startFromTemplate(ONE)
		await page.locator('input[type="file"][accept*="csv"]').setInputFiles(FILE_A)
		await expect(page.getByRole("status").filter({ hasText: "Template applied" })).toBeVisible()
		await expect(page).toHaveURL(/\/editor\/vs-/, { timeout: 20_000 })
		await waitForStored(page, ONE, (v) => Boolean(v?.datasetId), "the first template visual")
		const one = (await storedByName(page, ONE))!
		oneId = one.id
		sharedDatasetId = one.datasetId!
		note(
			"first template visual's data set",
			sharedDatasetId === sourceBefore?.datasetId
				? "uploading file A again bound it to the template SOURCE's data set (same-file dedupe): source, one and two all share one data set"
				: "uploading file A made a data set of its own (not the source's)"
		)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectChartDraws(page, A_LABELS, B_LABELS)
	})

	await test.step("second visual from the template: pick that data set from the library", async () => {
		await startFromTemplate(TWO)
		const picker = await openLibraryPicker(page)
		await expect(picker).toContainText("Pick a data set to make this visualization with.")
		await picker.getByLabel("Search data sets").fill("harvest-a")
		const row = picker.locator(`[data-dataset-row="${sharedDatasetId}"]`)
		await expect(row).toHaveCount(1)
		await row.getByRole("button").last().click()
		await expect(picker.getByTestId("library-pick-outcome")).toContainText("This visualization will use “harvest-a”")
		note("template-pending pick outcome", await picker.getByTestId("library-pick-outcome").innerText())
		await picker.getByRole("button", { name: "Use this data", exact: true }).click()
		await expect(picker).toHaveCount(0)
		await expect(offerDialog(page)).toHaveCount(0)
		await expect(badge(page)).toContainText("v1 of 1")
		await expect(page).toHaveURL(/\/editor\/vs-/, { timeout: 20_000 })
		await waitForStored(page, TWO, (v) => v?.datasetId === sharedDatasetId, "the second template visual on the shared data set")
		twoId = (await storedByName(page, TWO))!.id
		await expectChartDraws(page, A_LABELS, B_LABELS)
	})

	await test.step("B into the second only (offer declined)", async () => {
		await uploadAsVersion(page, FILE_B)
		await expect(offerDialog(page)).toBeVisible()
		note("offer when the second template visual adds B", await offerDialog(page).innerText())
		// File A uploaded into the first template visual was the same file the
		// source was made from, so it bound to the source's data set: all three
		// visuals share it, and both others are offered B, unchecked.
		await expect(offerDialog(page)).toContainText("2 other visualizations use data from “harvest-a”.")
		await declineOffer(page, [ONE, SOURCE])
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectChartDraws(page, B_LABELS, A_LABELS)
		await waitForStored(page, TWO, listLength(2), "the second's A, B")
	})

	await test.step("the first is unchanged and still has the template's design", async () => {
		await openFromLibrary(page, ONE, oneId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectVersionList(page, ["harvest-a.csv"])
		await expectChartDraws(page, A_LABELS, B_LABELS)
		const enc = encodings(page)
		await expect(enc.getByLabel("X position", { exact: true })).toHaveValue("fruit")
		await expect(enc.getByLabel("Length", { exact: true })).toHaveValue("count")
		await expect(enc.getByLabel("Color", { exact: true })).toHaveValue("fruit")
		const one = (await storedByName(page, ONE))!
		expect(one.dataVersionIds?.length ?? 1).toBe(1)
	})

	await test.step("the template's source is untouched", async () => {
		const sourceNow = (await storedByName(page, SOURCE))!
		expect(sourceNow.datasetId).toBe(sourceBefore!.datasetId)
		expect(sourceNow.dataVersionIds ?? null).toEqual(sourceBefore!.dataVersionIds ?? null)
		expect(sourceNow.dataVersionId ?? null).toEqual(sourceBefore!.dataVersionId ?? null)
		await openFromLibrary(page, SOURCE, sourceNow.id)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectVersionList(page, ["harvest-a.csv"])
		await expectChartDraws(page, A_LABELS, B_LABELS)
	})

	await test.step("“Save changes to this template” from the second carries no data into the template", async () => {
		await openFromLibrary(page, TWO, twoId)
		await encodings(page).getByLabel("Color", { exact: true }).selectOption("count")
		await page.getByRole("button", { name: "More ways to save" }).click()
		await page.getByRole("menuitem", { name: /Save changes to this template/ }).click()
		const dialog = page.getByRole("dialog").filter({ hasText: `Update template "${TEMPLATE}"` })
		await expect(dialog).toBeVisible()
		await dialog.getByRole("button", { name: "Update template" }).click()
		await expect(dialog).toHaveCount(0)
		await expect(page.getByRole("status").filter({ hasText: "Template updated" })).toBeVisible()
		const template = (await storedByName(page, TEMPLATE))!
		note(
			"template row after Save changes to this template",
			`datasetId=${JSON.stringify(template.datasetId)} dataVersionIds=${JSON.stringify(template.dataVersionIds)} dataVersionId=${JSON.stringify(template.dataVersionId)}`
		)
		expect(template.datasetId ?? null).toBeNull()
		expect(template.dataVersionIds ?? null).toBeNull()
		expect(template.dataVersionId ?? null).toBeNull()
	})

	await test.step("a third visual from the updated template starts with no data", async () => {
		await startFromTemplate(THREE)
		await expect(page.getByRole("button", { name: "Upload CSV…" })).toBeVisible()
		await expect(page.getByText(/rows · \d+ fields/)).toHaveCount(0)
		const picker = await openLibraryPicker(page)
		await expect(picker).toContainText("Pick a data set to make this visualization with.")
		await expect(picker.getByRole("checkbox")).toHaveCount(0)
		// Nothing picked and no data to add: the footer's button reads Close.
		await picker.getByRole("button", { name: "Close", exact: true }).click()
		await expect(picker).toHaveCount(0)
		expect(await storedByName(page, THREE)).toBeUndefined()
	})

	checkErrors()
})

test("5. a version added just before leaving the editor survives", async ({ page }) => {
	test.setTimeout(180_000)
	const checkErrors = trackErrors(page)
	const NAME = "Leave fast"

	const id = await makeVisual(page, NAME, FILE_A, A_LABELS)
	await uploadAsVersion(page, FILE_B)
	// No wait: straight to the library.
	await page.getByRole("banner").getByRole("link", { name: "Zafiro" }).click()
	await expect(page.getByRole("radio", { name: "Visuals" })).toBeVisible()

	await openFromLibrary(page, NAME, id)
	await expect(badge(page)).toContainText("v2 of 2 · latest")
	await expectVersionList(page, ["harvest-a.csv", "harvest-b.csv"])
	await expectChartDraws(page, B_LABELS, A_LABELS)

	await waitForStored(page, NAME, listLength(2), "the version added before leaving")
	await page.reload({ waitUntil: "domcontentloaded" })
	await expect(badge(page)).toContainText("v2 of 2 · latest", { timeout: 20_000 })
	await expectChartDraws(page, B_LABELS, A_LABELS)

	checkErrors()
})

// --- 6. Empty trash -----------------------------------------------------

const trashFile = (stem: string, rows: string) => csv(`${stem}.csv`, `fruit,count\n${rows}`)

const trashVisual = async (page: Page, name: string) => {
	await goToLibrary(page)
	const card = libraryCard(page, name)
	await expect(card).toHaveCount(1)
	await card.hover()
	await card.getByRole("button", { name: `Move ${name} to trash`, exact: true }).click()
	await expect(libraryCard(page, name)).toHaveCount(0)
}

const openVisualsTrash = async (page: Page): Promise<Locator> => {
	await page.getByRole("button", { name: /^Open trash, / }).click()
	const trash = page.getByRole("dialog", { name: /^Trash · / })
	await expect(trash).toBeVisible()
	await trash.getByRole("button", { name: "Empty trash…", exact: true }).click()
	return trash
}

/** A fresh, empty editor and back: the editor no longer holds any data set. */
const leaveEditorEmpty = async (page: Page) => {
	await goToLibrary(page)
	await page.locator('button[data-tip="new-visual"]').click()
	await expect(page).toHaveURL(/\/editor\/new/)
	await expect(page.getByRole("button", { name: "Upload CSV…" })).toBeVisible()
	await goToLibrary(page)
}

// The path a user naturally takes: the editor's draft atoms persist across
// the trip to the library and still name the visual just left and its data
// set. A draft of a saved visual is no user of its own (`editorDraftUse`),
// so the offer appears; the purge starts the draft over, so afterwards the
// Data tab shows the data set as unused and free to trash (it once said "An
// unsaved visualization in the editor" and refused). 6b and 6c open an empty
// editor first.
test("6a. Empty trash offers the data set of a visualization trashed straight after editing it", async ({
	page,
}) => {
	test.setTimeout(180_000)
	const checkErrors = trackErrors(page)
	const NAME = "Trash one"

	await makeVisual(page, NAME, trashFile("trash-one", "Quince,5\nRaisin,6\n"), ["Quince", "Raisin"])
	// As a user would: from the editor straight to the library, trash it.
	await trashVisual(page, NAME)
	const trash = await openVisualsTrash(page)
	const freed = trash.getByTestId("trash-freed-datasets")
	await expect(freed).toBeVisible()
	await expect(freed).toContainText("1 data set is used only by the visualization being deleted:")
	await expect(freed).toContainText("trash-one")
	const box = freed.getByRole("checkbox", { name: "Also move this data set to the Data trash" })
	await expect(box).not.toBeChecked()
	await trash.getByRole("button", { name: "Yes, empty the trash", exact: true }).click()
	await expect(trash).toHaveCount(0)

	await goToDataTab(page)
	await expect(dataTableRows(page, "trash-one")).toHaveCount(1)

	// Its window: used by nothing (no "unsaved visualization in the editor"),
	// and Move to trash is on and works.
	await dataTableRows(page, "trash-one").getByText("trash-one", { exact: true }).click()
	const preview = page.getByRole("dialog", { name: "trash-one", exact: true })
	await expect(preview).toBeVisible()
	const usage = preview.getByTestId("version-usage")
	await expect(usage).toContainText("Not used by any visualization.")
	await expect(usage).not.toContainText("unsaved visualization")
	await preview.getByRole("button", { name: "More", exact: true }).click()
	const trashItem = preview.getByRole("menuitem", { name: "Move data set to trash" })
	await expect(trashItem).not.toHaveAttribute("aria-disabled", "true")
	await expect(preview).not.toContainText("The editor is using this data set.")
	await trashItem.click()
	await expect(preview).toHaveCount(0)
	await expect(dataTableRows(page, "trash-one")).toHaveCount(0)
	await expect(page.getByRole("button", { name: "Open trash, 1 data set" })).toBeVisible()

	checkErrors()
})

test("6b. Empty trash: unchecked keeps the data set, checked moves it to the Data trash", async ({
	page,
}) => {
	test.setTimeout(240_000)
	const checkErrors = trackErrors(page)

	await test.step("unchecked: the data set stays in the Data tab", async () => {
		await makeVisual(page, "Trash kept", trashFile("trash-kept", "Quince,5\nRaisin,6\n"), ["Quince"])
		await leaveEditorEmpty(page)
		await trashVisual(page, "Trash kept")
		const trash = await openVisualsTrash(page)
		const freed = trash.getByTestId("trash-freed-datasets")
		await expect(freed).toContainText("trash-kept")
		await expect(
			freed.getByRole("checkbox", { name: "Also move this data set to the Data trash" })
		).not.toBeChecked()
		await trash.getByRole("button", { name: "Yes, empty the trash", exact: true }).click()
		await expect(trash).toHaveCount(0)
		await goToDataTab(page)
		await expect(dataTableRows(page, "trash-kept")).toHaveCount(1)
	})

	await test.step("checked: the data set goes to the Data trash and can be restored", async () => {
		await makeVisual(page, "Trash gone", trashFile("trash-gone", "Salak,7\nTamarind,8\n"), ["Salak"])
		await leaveEditorEmpty(page)
		await trashVisual(page, "Trash gone")
		const trash = await openVisualsTrash(page)
		const freed = trash.getByTestId("trash-freed-datasets")
		await expect(freed).toContainText("trash-gone")
		await expect(freed).not.toContainText("trash-kept")
		await freed.getByRole("checkbox", { name: "Also move this data set to the Data trash" }).check()
		await trash.getByRole("button", { name: "Yes, empty the trash", exact: true }).click()
		await expect(trash).toHaveCount(0)

		await goToDataTab(page)
		await expect(dataTableRows(page, "trash-gone")).toHaveCount(0)
		await expect(dataTableRows(page, "trash-kept")).toHaveCount(1)
		await page.getByRole("button", { name: "Open trash, 1 data set" }).click()
		const dataTrash = page.getByRole("dialog", { name: "Trash · 1 data set" })
		await expect(dataTrash).toBeVisible()
		const item = dataTrash.locator("li").filter({ hasText: "trash-gone" })
		await expect(item).toHaveCount(1)
		await item.getByRole("button", { name: "Restore", exact: true }).click()
		// Emptied, the panel is titled "Trash".
		const emptied = page.getByRole("dialog", { name: "Trash", exact: true })
		await expect(emptied.getByRole("status")).toHaveText("Restored “trash-gone” to Not in a folder.")
		await page.keyboard.press("Escape")
		await expect(emptied).toHaveCount(0)
		await expect(dataTableRows(page, "trash-gone")).toHaveCount(1)
	})

	checkErrors()
})

test("6c. Empty trash never lists a data set a live visualization still uses", async ({ page }) => {
	test.setTimeout(240_000)
	const checkErrors = trackErrors(page)
	const SHARED = "Trash shared"
	const SOLO = "Trash solo"

	await makeVisual(page, SHARED, trashFile("trash-shared", "Ugli,9\nVanilla,10\n"), ["Ugli"])
	await duplicateInLibrary(page, SHARED)
	await makeVisual(page, SOLO, trashFile("trash-solo", "Wolfberry,11\nYuzu,12\n"), ["Yuzu"])
	await leaveEditorEmpty(page)

	await trashVisual(page, SHARED)
	await trashVisual(page, SOLO)
	const trash = await openVisualsTrash(page)
	const freed = trash.getByTestId("trash-freed-datasets")
	// The solo data set is offered (the control); the shared one, whose copy
	// stays live, never is.
	await expect(freed).toContainText("1 data set is used only by the visualizations being deleted:")
	await expect(freed).toContainText("trash-solo")
	await expect(freed).not.toContainText("trash-shared")
	await trash.getByRole("button", { name: "Yes, empty the trash", exact: true }).click()
	await expect(trash).toHaveCount(0)

	await goToDataTab(page)
	await expect(dataTableRows(page, "trash-shared")).toHaveCount(1)
	await expect(dataTableRows(page, "trash-solo")).toHaveCount(1)

	checkErrors()
})

// --- 7. Delete forever, one row --------------------------------------------

test("7. Delete forever names the data set it left unused and moves it to the Data trash only when asked", async ({
	page,
}) => {
	test.setTimeout(180_000)
	const checkErrors = trackErrors(page)
	const NAME = "Trash note"
	const DATA = "trash-note"

	await makeVisual(page, NAME, trashFile(DATA, "Ackee,13\nBilberry,14\n"), ["Ackee", "Bilberry"])
	const datasetId = (await storedOrFail(page, NAME)).datasetId
	expect(datasetId, "the visual's own data set").toBeTruthy()
	await leaveEditorEmpty(page)
	await trashVisual(page, NAME)

	await page.getByRole("button", { name: /^Open trash, / }).click()
	// "Trash · 1 visualization", then — emptied — "Trash".
	const trash = page.getByRole("dialog", { name: /^Trash( · |$)/ })
	await expect(trash).toBeVisible()
	const deletedNote = trash.getByTestId("trash-deleted-note")
	const move = deletedNote.getByRole("button", { name: "Move it to the Data trash", exact: true })

	await test.step("Delete forever on its row: the note names the data set it left unused", async () => {
		const row = trash.locator("li").filter({ hasText: NAME })
		await expect(row).toHaveCount(1)
		await row.getByRole("button", { name: "Delete forever", exact: true }).click()
		await expect(row).toHaveCount(0)
		await expect(deletedNote).toContainText(
			`Deleted “${NAME}”. “${DATA}” is no longer used by any visualization.`
		)
		await expect(move).toBeVisible()
		// Nothing moved without the press: the data set is still in the
		// Data tab (not in the Data trash).
		await waitForStored(page, NAME, (v) => v === undefined, "the purge")
		expect(await storedDataTrash(page)).not.toContain(datasetId)
	})

	await test.step("“Move it to the Data trash” moves it", async () => {
		await move.click()
		await expect(deletedNote).toHaveText("Moved to the Data trash. It can be restored from the Data tab.")
		await expect(move).toHaveCount(0)
		await expect.poll(() => storedDataTrash(page)).toContain(datasetId)
		await page.keyboard.press("Escape")
		await expect(trash).toHaveCount(0)
	})

	await test.step("the Data tab no longer lists it; the Data trash does", async () => {
		await goToDataTab(page)
		await expect(dataTableRows(page, DATA)).toHaveCount(0)
		await page.getByRole("button", { name: "Open trash, 1 data set" }).click()
		const dataTrash = page.getByRole("dialog", { name: "Trash · 1 data set" })
		await expect(dataTrash).toBeVisible()
		await expect(dataTrash.locator("li").filter({ hasText: DATA })).toHaveCount(1)
		await page.keyboard.press("Escape")
		await expect(dataTrash).toHaveCount(0)
	})

	checkErrors()
})

// --- 8–10. A copy reshaped wide → long ---------------------------------------

/** Wide: a column per year. The second file has the same columns, other
 *  fruit, and numbers an order of magnitude apart. */
const WIDE_A_ROWS = [
	["Apple", "12", "15"],
	["Banana", "18", "21"],
	["Cherry", "25", "28"],
]
const WIDE_B_ROWS = [
	["Durian", "410", "415"],
	["Elderberry", "520", "525"],
	["Fig", "630", "635"],
	["Guava", "740", "745"],
]
const WIDE_HEADERS = ["fruit", "2023", "2024"]
const wideCsv = (name: string, rows: string[][]) =>
	csv(name, `${WIDE_HEADERS.join(",")}\n${rows.map((r) => r.join(",")).join("\n")}\n`)
const WIDE_A = wideCsv("yields-wide-a.csv", WIDE_A_ROWS)
const WIDE_B = wideCsv("yields-wide-b.csv", WIDE_B_ROWS)

/** The reshape the copy is given: fruit kept, 2023 and 2024 combined into
 *  year / tons. */
const LONG_HEADERS = ["fruit", "year", "tons"]
const melted = (rows: string[][]) =>
	rows.flatMap(([fruit, y2023, y2024]) => [
		[fruit, "2023", y2023],
		[fruit, "2024", y2024],
	])
/** How the version list names a version a reshape made (by hand or
 *  re-done over new data). */
const RESHAPED_ENTRY = "reshaped (wide → long)"

const encodingField = (v: StoredVisual | undefined, channel: string): string | undefined =>
	(v as { encodings?: Record<string, { field?: string } | undefined> } | undefined)?.encodings?.[
		channel
	]?.field

/** The tray's data table (its header ends with the "+" new-variable
 *  column). */
const trayTable = (page: Page) =>
	page.locator("table").filter({ has: page.getByRole("button", { name: "New derived variable" }) })

const expandTray = async (page: Page) => {
	const expand = page.getByRole("button", { name: "Expand", exact: true })
	if (await expand.isVisible()) await expand.click()
	await expect(page.getByRole("button", { name: "New derived variable" })).toBeVisible()
}

/** The tray's table reads exactly `headers` and `rows`, in order. */
const expectTrayTable = async (page: Page, headers: string[], rows: string[][]) => {
	await expandTray(page)
	const table = trayTable(page)
	await expect(table.locator("thead th")).toHaveText([...headers, "+"])
	await expect
		.poll(
			() =>
				table.locator("tbody tr").evaluateAll((trs) =>
					trs.map((tr) =>
						// The last cell is the filler under "+".
						Array.from(tr.querySelectorAll("td"))
							.slice(0, -1)
							.map((td) => td.textContent?.trim() ?? "")
					)
				),
			{ message: "the data table's rows", timeout: 20_000 }
		)
		.toEqual(rows)
}

/** The sidebar's "N rows · N fields · vX of Y" line. */
const dataSummary = (page: Page, text: string) => page.getByText(new RegExp(`^${text} ·`))

/** One titled block of the Reshape panel ("ID columns", "Combine"). */
const reshapeGroup = (panel: Locator, title: string) =>
	panel
		.locator(".vc-divider-group")
		.filter({ has: panel.page().locator(".vc-group-header", { hasText: new RegExp(`^${title}$`) }) })

/** Edit one cell of the open visual's version shown and save it as a new
 *  version. */
const editCell = async (page: Page, from: string, to: string) => {
	await page.locator('button[data-tip="edit-data"]').click()
	const editor = page.getByRole("dialog", { name: "Edit data" })
	await expect(editor).toBeVisible()
	await editor.getByRole("gridcell").filter({ hasText: new RegExp(`^${from}$`) }).dblclick()
	const cell = editor.getByLabel("Cell value")
	await cell.fill(to)
	await cell.press("Enter")
	await expect(editor.getByRole("status")).toContainText("1 cell changed")
	await editor.getByRole("button", { name: "Save new version", exact: true }).click()
	await expect(editor).toHaveCount(0)
}

/** The original on the wide file A (fruit on X, 2023 as length) and its
 *  duplicate, reshaped wide → long in the tray and re-encoded on the long
 *  columns (fruit on X, tons as length, year as color). Asserts on the way
 *  that applying the reshape puts up no offer. Leaves the copy open. */
const makeReshapedCopy = async (
	page: Page,
	orig: string
): Promise<{ origId: string; copyId: string }> => {
	const copy = `${orig} (copy)`
	let origId = ""
	let copyId = ""

	await test.step("the original draws the wide table; its duplicate starts on it too", async () => {
		origId = await makeVisual(page, orig, WIDE_A, A_LABELS, B_LABELS, "2023")
		copyId = await duplicateInLibrary(page, orig)
		await openFromLibrary(page, copy, copyId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectChartDraws(page, A_LABELS, B_LABELS)
		await expectTrayTable(page, WIDE_HEADERS, WIDE_A_ROWS)
	})

	await test.step("the copy is reshaped wide → long: a version of its own, never offered", async () => {
		await page.locator('button[data-tip="reshape-data"]').click()
		const panel = page
			.locator(".vc-option-panel")
			.filter({ has: page.getByRole("button", { name: "Apply reshape", exact: true }) })
		await expect(panel).toBeVisible()
		await expect(panel).toContainText("Reshaping adds a new version to this visualization.")
		await reshapeGroup(panel, "ID columns").getByRole("checkbox", { name: "fruit", exact: true }).check()
		const combine = reshapeGroup(panel, "Combine")
		await combine.getByRole("checkbox", { name: "2023", exact: true }).check()
		await combine.getByRole("checkbox", { name: "2024", exact: true }).check()
		await panel.getByLabel("Combined variable name", { exact: true }).fill("year")
		await panel.getByLabel("Value variable name", { exact: true }).fill("tons")
		await expect(panel).toContainText("3 rows × 3 columns → 6 rows × 3 columns.")
		await panel.getByRole("button", { name: "Apply reshape", exact: true }).click()
		await expect(panel).toHaveCount(0)
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		// A reshape is never offered (APPLICATION.md §2.1b, §2.4). Nothing
		// offers asynchronously: an offer is put up in the same update that
		// lands the version, so with the version drawn it would be up by now.
		await expect(offerDialog(page)).toHaveCount(0)
		await expectVersionList(page, [WIDE_A.name, RESHAPED_ENTRY])
		await expectTrayTable(page, LONG_HEADERS, melted(WIDE_A_ROWS))
		await expect(dataSummary(page, "6 rows · 3 fields · v2 of 2")).toBeVisible()
		await waitForStored(page, copy, listLength(2), "the copy's reshaped version")
	})

	await test.step("the copy's encodings move onto the long columns", async () => {
		const enc = encodings(page)
		await enc.getByLabel("Length", { exact: true }).selectOption("tons")
		await enc.getByLabel("Color", { exact: true }).selectOption("year")
		await expectChartDraws(page, A_LABELS, B_LABELS)
		await waitForStored(
			page,
			copy,
			(v) =>
				encodingField(v, "x") === "fruit" &&
				encodingField(v, "length") === "tons" &&
				encodingField(v, "hue") === "year",
			"the copy's long encodings"
		)
	})

	return { origId, copyId }
}

test("8. accepting the offer re-does a reshaped copy's reshape over the new wide file", async ({
	page,
}) => {
	test.setTimeout(300_000)
	const checkErrors = trackErrors(page)
	const ORIG = "Wide original"
	const COPY = `${ORIG} (copy)`

	const { origId, copyId } = await makeReshapedCopy(page, ORIG)

	await test.step("the second wide file into the original, accepted for the copy (“Will re-apply”)", async () => {
		await openFromLibrary(page, ORIG, origId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectChartDraws(page, A_LABELS, B_LABELS)
		await uploadAsVersion(page, WIDE_B)
		await expect(offerDialog(page)).toBeVisible()
		note("offer row for the reshaped copy", await offerItem(page, COPY).innerText())
		await expect(offerItem(page, COPY)).toContainText("Will re-apply: reshape (wide → long).")
		await acceptOffer(page, [COPY])
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await waitForStored(page, ORIG, listLength(2), "the original's two wide versions")
		await waitForStored(page, COPY, listLength(4), "the copy's accepted file and its re-done reshape")
	})

	await test.step("the original holds the two wide versions and draws the new one, unreshaped", async () => {
		await expectVersionList(page, [WIDE_A.name, WIDE_B.name])
		await expectChartDraws(page, B_LABELS, A_LABELS)
		await expectTrayTable(page, WIDE_HEADERS, WIDE_B_ROWS)
		await expect(dataSummary(page, "4 rows · 3 fields · v2 of 2")).toBeVisible()
		await expect(encodings(page).getByLabel("Length", { exact: true })).toHaveValue("2023")
	})

	await test.step("the copy gained the raw file and a re-reshaped version, and draws it long", async () => {
		const orig = await storedOrFail(page, ORIG)
		const copy = await storedOrFail(page, COPY)
		note(
			"stored lists after accept",
			`original=${JSON.stringify(orig.dataVersionIds)} copy=${JSON.stringify(copy.dataVersionIds)} copy pick=${JSON.stringify(copy.dataVersionId)}`
		)
		// One stored copy of each wide file, on both lists; the two reshaped
		// versions are the copy's alone. The copy follows its newest entry.
		expect(copy.dataVersionIds?.[0]).toBe(orig.dataVersionIds?.[0])
		expect(copy.dataVersionIds?.[2]).toBe(orig.dataVersionIds?.[1])
		expect(orig.dataVersionIds).not.toContain(copy.dataVersionIds?.[1])
		expect(orig.dataVersionIds).not.toContain(copy.dataVersionIds?.[3])
		expect(copy.dataVersionId ?? null).toBeNull()

		await openFromLibrary(page, COPY, copyId)
		await expect(badge(page)).toContainText("v4 of 4 · latest")
		await expect(badge(page)).not.toHaveClass(/amber/)
		await expectVersionList(page, [WIDE_A.name, RESHAPED_ENTRY, WIDE_B.name, RESHAPED_ENTRY])
		await expectTrayTable(page, LONG_HEADERS, melted(WIDE_B_ROWS))
		await expect(dataSummary(page, "8 rows · 3 fields · v4 of 4")).toBeVisible()
		// Its encodings survived the new data and still draw.
		const enc = encodings(page)
		await expect(enc.getByLabel("X position", { exact: true })).toHaveValue("fruit")
		await expect(enc.getByLabel("Length", { exact: true })).toHaveValue("tons")
		await expect(enc.getByLabel("Color", { exact: true })).toHaveValue("year")
		await expectChartDraws(page, B_LABELS, A_LABELS)
	})

	await test.step("the Data tab's rail draws each reshape under the file it was made from", async () => {
		await goToDataTab(page)
		const rows = railVersionRows(page, "yields-wide-a")
		await expect(rows).toHaveText([
			`v1 · ${WIDE_A.name}`,
			`v2 · ${RESHAPED_ENTRY}`,
			`v3 · ${WIDE_B.name}`,
			`v4 · ${RESHAPED_ENTRY}`,
		])
		expect(await rows.evaluateAll((els) => els.map((el) => el.getAttribute("data-depth")))).toEqual(
			["0", "1", "0", "1"]
		)
		// Indented, not just marked: a reshape starts to the right of its file.
		const left = await rows.evaluateAll((els) =>
			els.map((el) => el.querySelector("button")!.getBoundingClientRect().left)
		)
		expect(left[1]).toBeGreaterThan(left[0])
		expect(left[3]).toBeGreaterThan(left[2])
		expect(left[2]).toBe(left[0])
	})

	checkErrors()
})

test("9. a hand edit of a reshaped copy's long table is not offered to the original on the wide table", async ({
	page,
}) => {
	test.setTimeout(300_000)
	const checkErrors = trackErrors(page)
	const ORIG = "Long edit original"
	const COPY = `${ORIG} (copy)`
	const TWIN = `${COPY} (copy)`

	const { origId, copyId } = await makeReshapedCopy(page, ORIG)
	const editedOnce = melted(WIDE_A_ROWS).map((r) => (r[2] === "12" ? [r[0], r[1], "99"] : r))

	await test.step("a cell of the copy's long table edited: no offer, the original can't take it", async () => {
		await editCell(page, "12", "99")
		await expect(badge(page)).toContainText("v3 of 3 · latest")
		// The only other visual draws the wide import; a long-shaped edit
		// starts from the reshape, which its chain doesn't have, so nobody
		// qualifies and no dialog is shown (an offer would be up by now: it is
		// set as the Edit dialog closes).
		await expect(offerDialog(page)).toHaveCount(0)
		await expectVersionList(page, [WIDE_A.name, RESHAPED_ENTRY, "edited by hand"])
		await expectTrayTable(page, LONG_HEADERS, editedOnce)
		await waitForStored(page, COPY, listLength(3), "the copy's hand-edited version")
	})

	await test.step("the original is untouched: its one wide version", async () => {
		const orig = await storedOrFail(page, ORIG)
		expect(orig.dataVersionIds?.length ?? 1).toBe(1)
		await openFromLibrary(page, ORIG, origId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectVersionList(page, [WIDE_A.name])
		await expectTrayTable(page, WIDE_HEADERS, WIDE_A_ROWS)
		await expectChartDraws(page, A_LABELS, B_LABELS)
	})

	await test.step("control: a duplicate of the copy IS offered the next edit; the original still is not", async () => {
		await duplicateInLibrary(page, COPY)
		await openFromLibrary(page, COPY, copyId)
		await expect(badge(page)).toContainText("v3 of 3 · latest")
		await editCell(page, "15", "77")
		await expect(badge(page)).toContainText("v4 of 4 · latest")
		await expect(offerDialog(page)).toBeVisible()
		note("offer after the second long edit", await offerDialog(page).innerText())
		await expect(offerDialog(page)).toContainText(
			"1 other visualization uses data from “yields-wide-a”."
		)
		await expect(offerItem(page, TWIN)).toContainText("on the version you edited")
		await expect(offerItem(page, ORIG)).toHaveCount(0)
		await declineOffer(page, [TWIN])
	})

	checkErrors()
})

test("10. applying a reshape is never offered; the original keeps its wide version alone", async ({
	page,
}) => {
	test.setTimeout(240_000)
	const checkErrors = trackErrors(page)
	const ORIG = "Reshape quiet original"
	const COPY = `${ORIG} (copy)`

	// The no-offer check is made right after Apply, inside the setup.
	const { origId } = await makeReshapedCopy(page, ORIG)

	await test.step("the reshaped version joined the copy's list only", async () => {
		const orig = await storedOrFail(page, ORIG)
		const copy = await storedOrFail(page, COPY)
		expect(orig.dataVersionIds?.length ?? 1).toBe(1)
		expect(copy.dataVersionIds).toHaveLength(2)
		expect(copy.datasetId).toBe(orig.datasetId)
		expect(orig.dataVersionIds ?? []).not.toContain(copy.dataVersionIds?.[1])

		await openFromLibrary(page, ORIG, origId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expect(offerDialog(page)).toHaveCount(0)
		await expectVersionList(page, [WIDE_A.name])
		await expectTrayTable(page, WIDE_HEADERS, WIDE_A_ROWS)
		await expect(encodings(page).getByLabel("Length", { exact: true })).toHaveValue("2023")
		await expectChartDraws(page, A_LABELS, B_LABELS)
	})

	checkErrors()
})
