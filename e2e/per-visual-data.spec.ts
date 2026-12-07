/* eslint-disable @vc/use-wrapped-json-functions -- comparing and logging stored version lists in the test process */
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
	expectChartDraws,
	goToDataTab,
	goToLibrary,
	libraryCard,
	listLength,
	makeVisual,
	offerDialog,
	offerRow,
	openBadge,
	openFromLibrary,
	openLibraryPicker,
	pickVersion,
	removeVersion,
	storedByName,
	trackErrors,
	uploadAsVersion,
	versionRow,
	versionRowDetail,
	waitForStored,
	type CsvFile,
} from "./perVisualDataHelpers"

/** Each visual holds its own data versions (APPLICATION.md §2.1 "When
 *  uploading INTO an existing visual…", §2.4 "Each visual holds its own
 *  versions"). Driven end to end through the real UI, starting from an
 *  empty browser — no seed script, so nothing rewrites storage between
 *  steps; every move between visuals is still in-app, as a user makes it.
 *  The helpers are shared with `per-visual-data-scenarios.spec.ts`
 *  (`perVisualDataHelpers.ts`).
 *
 *  1. A duplicate keeps its own versions: file B uploaded into the copy
 *     reaches only the copy (the other visual on the data set is offered it
 *     and the offer is declined); the copy removes and re-adds a version.
 *  2. The offer accepted: the other visual takes the new file and draws it.
 *  3. A hand edit is a version of the visual's own (no new data set), and
 *     the declined offer leaves the other visual as it was.
 *  4. "Pick from the data library…" takes another, column-compatible data
 *     set into a visual as a version named by its origin; one whose
 *     columns don't fit says why and offers a new visualization instead.
 *  5. The Data tab names a version no visualization holds and deletes it.
 *  6. With no data in the editor the picker is the library tree alone, and
 *     "Use this data" binds the editor to the data set picked (no copy).
 *  7. The Data tab rail's unfiled block is one click target: the empty part
 *     of a data set's row there filters the list to the data sets in no
 *     folder and opens nothing; only the data set's name opens it.
 *  8. The same for the Visuals tab rail: the empty part of a visual's row
 *     in its unfiled block shows the visuals in no folder; only the
 *     visual's name opens it in the editor.
 *
 *  The version badge's popover names each entry first (what made it, else
 *  its file name) with its place in the visual's list ("2 of 3 · latest")
 *  on the line below; the rows are found by that "N of …" line.
 *
 *  The picker's tree starts "Not in a folder" collapsed when it offers more
 *  than eight data sets and isn't alone in the tree (a local
 *  `src/seed/examples.local.json` adds dozens), so the picks below open it,
 *  or search, rather than assume either. */

const NAME = "Per-visual data e2e"
const COPY_NAME = `${NAME} (copy)`

// Different columns: can't join a visual made from file A.
const FILE_ORCHARDS = csv(
	"orchard-sizes.csv",
	"orchard,acres,state\nHillside,40,WA\nRiverbend,65,OR\n"
)

/** The sidebar's data summary line ("3 rows · 2 fields · v1 · download
 *  data"), matched up to the version so "v1" can't match "v1 of 2". */
const dataSummary = (page: Page, text: string) =>
	page.getByText(new RegExp(`^${text} ·`))

/** A new visual made from file A (fruit on X, count as length), named
 *  `name` and saved. Resolves to its id. */
const makeVisualFromA = (page: Page, name: string): Promise<string> =>
	makeVisual(page, name, FILE_A, A_LABELS, B_LABELS)

/** The Data tab's "Upload data set": with no data folder of the user's the
 *  files go straight into "Not in a folder"; with one, the folder picker
 *  asks (starting on the folder being looked at) and is confirmed as is.
 *  `names` are the data sets' names (the file names without ".csv"). */
const uploadInDataTab = async (
	page: Page,
	files: CsvFile[],
	names: string[],
	where = "Not in a folder"
) => {
	await page.getByLabel("CSV files to upload").setInputFiles(files)
	if (where !== "Not in a folder") {
		const target = page.getByRole("dialog", { name: /^Upload / })
		await target.getByRole("button", { name: "Upload", exact: true }).click()
		await expect(target).toHaveCount(0)
	}
	for (const name of names) {
		await expect(page.getByText(`Uploaded “${name}” to ${where}.`)).toBeVisible()
	}
}

/** Open a group row of the picker's tree (a folder, "Not in a folder", the
 *  stock shelf) whichever way it started. */
const openPickerGroup = async (picker: Locator, label: string) => {
	const row = picker
		.getByTestId("library-data-list")
		.getByRole("button", { name: label, exact: true })
	await expect(row).toHaveAttribute("aria-expanded", /true|false/)
	if ((await row.getAttribute("aria-expanded")) === "false") await row.click()
	await expect(row).toHaveAttribute("aria-expanded", "true")
}

/** Pick data set `name` (its latest version) in the picker's tree. */
const pickInLibrary = async (picker: Locator, name: string) => {
	const row = picker
		.getByTestId("library-data-list")
		.getByRole("button", { name, exact: true })
	await row.click()
	await expect(row).toHaveAttribute("aria-current", "true")
}

test("each visual keeps its own data versions, a duplicate included", async ({ page }) => {
	test.setTimeout(180_000)
	const checkErrors = trackErrors(page)

	let originalId = ""
	let copyId = ""
	let v1Id = ""
	let v2Id = ""

	await test.step("1. make a visual from file A and let it save", async () => {
		originalId = await makeVisualFromA(page, NAME)
		await expect(dataSummary(page, "3 rows · 2 fields · v1")).toBeVisible()
	})

	await test.step("2. duplicate it in the library and open the copy", async () => {
		copyId = await duplicateInLibrary(page, NAME)
		expect(copyId).not.toBe(originalId)

		await openFromLibrary(page, COPY_NAME, copyId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectChartDraws(page, A_LABELS, B_LABELS)
	})

	await test.step("3. upload file B into the copy as a new data version", async () => {
		await page.locator('input[type="file"][accept*="csv"]').setInputFiles(FILE_B)
		const dialog = page.getByRole("dialog").filter({ hasText: "Add data" })
		await expect(dialog).toBeVisible()
		await expect(dialog).toContainText("harvest-b.csv · 4 rows · 2 fields")
		const addVersion = dialog.getByRole("radio", {
			name: /Add as a new data version for this visualization/,
		})
		await addVersion.check()
		await expect(dialog).toContainText(
			"Adds it to this visualization only. Other visualizations that use harvest-a don’t change."
		)
		await dialog.getByRole("button", { name: "Add version", exact: true }).click()
		await expect(dialog).toHaveCount(0)

		// The original shares the data set, so it is offered the new file —
		// unchecked. Leave it as it is.
		await expect(offerDialog(page)).toBeVisible()
		await expect(offerRow(page, NAME)).not.toBeChecked()
		await offerDialog(page)
			.getByRole("button", { name: "Leave them as they are", exact: true })
			.click()
		await expect(offerDialog(page)).toHaveCount(0)

		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expect(dataSummary(page, "4 rows · 2 fields · v2 of 2")).toBeVisible()
		await expectChartDraws(page, B_LABELS, A_LABELS)

		await waitForStored(
			page,
			COPY_NAME,
			(v) => (v?.dataVersionIds?.length ?? 0) === 2,
			"the copy's two-entry version list"
		)
		const copy = (await storedByName(page, COPY_NAME))!
		;[v1Id, v2Id] = copy.dataVersionIds!
	})

	await test.step("4. the original still holds one version and draws A", async () => {
		await openFromLibrary(page, NAME, originalId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expect(badge(page)).not.toContainText("of 2")
		await expect(dataSummary(page, "3 rows · 2 fields · v1")).toBeVisible()
		await expectChartDraws(page, A_LABELS, B_LABELS)

		// The popover lists the one entry only, and offers no Remove on it
		// (a visual always holds at least one version).
		await openBadge(page)
		await expect(versionRow(page, 1)).toHaveCount(1)
		await expect(versionRowDetail(page, 1)).toHaveText(/^1 of 1 · latest · /)
		await expect(versionRow(page, 1).getByText("harvest-a.csv", { exact: true })).toBeVisible()
		await expect(versionRow(page, 1).getByRole("button", { name: "Remove" })).toHaveCount(0)
		await expect(versionRow(page, 2)).toHaveCount(0)
		await expect(badgeArea(page)).not.toContainText("harvest-b.csv")
		await badge(page).click()

		// B is still in the data library: the upload menu's picker offers it
		// to the original as data another visualization added. Cancel.
		await page.getByRole("button", { name: "More ways to add data" }).click()
		await page.getByRole("menuitem", { name: /Pick from the data library/ }).click()
		const picker = page.getByRole("dialog").filter({ hasText: "Add from the data library" })
		await expect(picker.getByRole("checkbox", { name: /harvest-b\.csv/ })).toBeVisible()
		await picker.getByRole("button", { name: "Cancel", exact: true }).click()
		await expect(picker).toHaveCount(0)

		const original = await storedByName(page, NAME)
		expect(original?.dataVersionIds ?? [v1Id]).toEqual([v1Id])
	})

	await test.step("5. in the copy: pick A (1 of 2), remove B (2 of 2), add it back from the library", async () => {
		await openFromLibrary(page, COPY_NAME, copyId)
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectChartDraws(page, B_LABELS, A_LABELS)

		await pickVersion(page, 1)
		await expect(badge(page)).toContainText("v1 of 2")
		await expect(badge(page)).not.toContainText("latest")
		await expectChartDraws(page, A_LABELS, B_LABELS)

		// Each row: its name, then its place in the list; Remove on both,
		// the drawn entry included.
		await openBadge(page)
		await expect(versionRow(page, 2).getByText("harvest-b.csv", { exact: true })).toBeVisible()
		await expect(versionRowDetail(page, 2)).toHaveText(/^2 of 2 · latest · /)
		await expect(versionRowDetail(page, 1)).toHaveText(/^1 of 2 · /)
		await expect(versionRowDetail(page, 1)).not.toContainText("latest")
		for (const n of [1, 2]) {
			await expect(
				versionRow(page, n).getByRole("button", { name: "Remove", exact: true })
			).toBeVisible()
		}

		// Not the entry drawn: the chart stays on A.
		expect(await removeVersion(page, 2)).toBe(
			"Remove “harvest-b.csv” (2 of 2) from this visualization? Other visualizations are not affected, and the data stays in the data library."
		)
		await expect(badge(page)).toContainText("v1 of 1")
		await expect(versionRow(page, 2)).toHaveCount(0)
		await expect(badgeArea(page)).not.toContainText("harvest-b.csv")
		await expectChartDraws(page, A_LABELS, B_LABELS)

		// Put it back through the badge footer's picker.
		await openBadge(page)
		await badgeArea(page).getByRole("button", { name: "Add from the data library…" }).click()
		const picker = page.getByRole("dialog").filter({ hasText: "Add from the data library" })
		await expect(picker).toContainText(
			"Data stored for “harvest-a” that this visualization doesn’t hold"
		)
		const removed = picker.getByRole("checkbox", { name: /harvest-b\.csv/ })
		await expect(removed).toBeVisible()
		await removed.check()
		await picker.getByRole("button", { name: "Add", exact: true }).click()
		await expect(picker).toHaveCount(0)

		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectChartDraws(page, B_LABELS, A_LABELS)
		await waitForStored(
			page,
			COPY_NAME,
			(v) =>
				JSON.stringify(v?.dataVersionIds) === JSON.stringify([v1Id, v2Id]) &&
				(v?.dataVersionId === undefined || v.dataVersionId === v2Id),
			"the restored list drawing v2"
		)

		// Nothing left to add: the upload menu's picker says so.
		await page.getByRole("button", { name: "More ways to add data" }).click()
		await page.getByRole("menuitem", { name: /Pick from the data library/ }).click()
		const full = page.getByRole("dialog").filter({ hasText: "Add from the data library" })
		await expect(full).toContainText(
			"This visualization already holds all the data stored for “harvest-a”."
		)
		await full.getByRole("button", { name: "Close", exact: true }).click()
		await expect(full).toHaveCount(0)
	})

	await test.step("6. the original is still one version, still A", async () => {
		await openFromLibrary(page, NAME, originalId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectChartDraws(page, A_LABELS, B_LABELS)
		const original = await storedByName(page, NAME)
		expect(original?.dataVersionIds ?? [v1Id]).toEqual([v1Id])
	})

	await test.step("7. the copy's pick of the older entry is saved", async () => {
		await openFromLibrary(page, COPY_NAME, copyId)
		await expect(badge(page)).toContainText("v2 of 2 · latest")

		await pickVersion(page, 1)
		await expect(badge(page)).toContainText("v1 of 2")
		await expectChartDraws(page, A_LABELS, B_LABELS)
		await waitForStored(page, COPY_NAME, (v) => v?.dataVersionId === v1Id, "the pick of v1")

		await openFromLibrary(page, COPY_NAME, copyId)
		await expect(badge(page)).toContainText("v1 of 2")
		await expect(badge(page)).not.toContainText("latest")
		await expect(badge(page)).toHaveClass(/amber/)
		await expectChartDraws(page, A_LABELS, B_LABELS)

		// Nor did any of this reach the original.
		await openFromLibrary(page, NAME, originalId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectChartDraws(page, A_LABELS, B_LABELS)
	})

	checkErrors()
})

test("the offer accepted: the other visual takes the new file and draws it", async ({
	page,
}) => {
	test.setTimeout(120_000)
	const checkErrors = trackErrors(page)

	const originalId = await makeVisualFromA(page, NAME)
	const copyId = await duplicateInLibrary(page, NAME)
	await openFromLibrary(page, COPY_NAME, copyId)

	await test.step("upload B into the copy and give it to the original too", async () => {
		await uploadAsVersion(page, FILE_B)
		const offer = offerDialog(page)
		await expect(offer).toBeVisible()
		await expect(offer).toContainText(
			"1 other visualization uses data from “harvest-a”. It stays as it is unless you check it."
		)
		await expect(offer).toContainText("on the version this one showed before")
		const update = offer.getByRole("button", { name: "Update checked", exact: true })
		await expect(update).toBeDisabled()
		await offerRow(page, NAME).check()
		await update.click()
		await expect(offer).toHaveCount(0)

		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectChartDraws(page, B_LABELS, A_LABELS)
		await waitForStored(
			page,
			NAME,
			(v) => (v?.dataVersionIds?.length ?? 0) === 2,
			"the original's accepted second version"
		)
		await waitForStored(
			page,
			COPY_NAME,
			(v) => (v?.dataVersionIds?.length ?? 0) === 2,
			"the copy's own second version"
		)
	})

	await test.step("the original now holds two versions and draws B", async () => {
		await openFromLibrary(page, NAME, originalId)
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expect(dataSummary(page, "4 rows · 2 fields · v2 of 2")).toBeVisible()
		await expectChartDraws(page, B_LABELS, A_LABELS)
		// Both visuals list the same stored versions: nothing was copied.
		const original = (await storedByName(page, NAME))!
		const copy = (await storedByName(page, COPY_NAME))!
		expect(original.dataVersionIds).toEqual(copy.dataVersionIds)
	})

	checkErrors()
})

test("a hand edit is the visual's own version, and a declined offer changes nothing", async ({
	page,
}) => {
	test.setTimeout(120_000)
	const checkErrors = trackErrors(page)

	const originalId = await makeVisualFromA(page, NAME)
	const copyId = await duplicateInLibrary(page, NAME)
	await openFromLibrary(page, COPY_NAME, copyId)
	await expect(badge(page).locator("span").first()).toHaveText("harvest-a")

	await test.step("edit one cell in the copy and save it as a new version", async () => {
		await page.locator('button[data-tip="edit-data"]').click()
		const editor = page.getByRole("dialog", { name: "Edit data" })
		await expect(editor).toBeVisible()
		await expect(editor).toContainText("Saving adds a new version to this visualization.")
		await editor.getByRole("gridcell").filter({ hasText: /^Apple$/ }).dblclick()
		const cell = editor.getByLabel("Cell value")
		await cell.fill("Apricot")
		await cell.press("Enter")
		await expect(editor.getByRole("status")).toContainText("1 cell changed")
		await editor.getByRole("button", { name: "Save new version", exact: true }).click()
		await expect(editor).toHaveCount(0)
	})

	await test.step("the offer names the original; leave it as it is", async () => {
		const offer = offerDialog(page)
		await expect(offer).toBeVisible()
		await expect(offer).toContainText("on the version you edited")
		await expect(offerRow(page, NAME)).not.toBeChecked()
		await offer.getByRole("button", { name: "Leave them as they are", exact: true }).click()
		await expect(offer).toHaveCount(0)
	})

	await test.step("the copy draws the edit, on the same data set", async () => {
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expect(badge(page).locator("span").first()).toHaveText("harvest-a")
		await expectChartDraws(page, ["Apricot", "Banana", "Cherry"], ["Apple"])
		await openBadge(page)
		await expect(versionRow(page, 2).getByText("edited by hand", { exact: true })).toBeVisible()
		await badge(page).click()
		await waitForStored(
			page,
			COPY_NAME,
			(v) => (v?.dataVersionIds?.length ?? 0) === 2,
			"the copy's edited version"
		)
	})

	await test.step("the Data tab still lists one data set for it", async () => {
		await goToDataTab(page)
		const rows = page.getByTestId("data-table").locator("tr[data-dataset-id]")
		await expect(rows.filter({ hasText: "harvest-a" })).toHaveCount(1)
		// By name: the stock examples ship a data set of their own called
		// "play-survey (edited)", so a bare "edited" matches that one.
		await expect(rows.filter({ hasText: "harvest-a (edited)" })).toHaveCount(0)
	})

	await test.step("the original is unchanged", async () => {
		await openFromLibrary(page, NAME, originalId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectChartDraws(page, A_LABELS, ["Apricot"])
		const original = await storedByName(page, NAME)
		expect(original?.dataVersionIds?.length ?? 1).toBe(1)
	})

	checkErrors()
})

test("a data set from the whole library joins a visual as a version labelled with its origin", async ({
	page,
}) => {
	test.setTimeout(120_000)
	const checkErrors = trackErrors(page)

	const visualId = await makeVisualFromA(page, NAME)

	await test.step("put two more data sets in the library from the Data tab", async () => {
		await goToDataTab(page)
		await uploadInDataTab(page, [FILE_C, FILE_ORCHARDS], ["harvest-c", "orchard-sizes"])
	})

	await openFromLibrary(page, NAME, visualId)
	const picker = await openLibraryPicker(page)
	await expect(picker.getByRole("heading", { name: "The whole library" })).toBeVisible()
	await openPickerGroup(picker, "Not in a folder")

	await test.step("a data set whose columns don't fit says why", async () => {
		await pickInLibrary(picker, "orchard-sizes")
		await expect(picker.getByTestId("library-pick-facts")).toHaveText("2 rows × 3 columns")
		const outcome = picker.getByTestId("library-pick-outcome")
		await expect(outcome).toContainText("Can’t add it to this visualization:")
		await expect(outcome).toContainText("missing columns:")
		await expect(outcome).toContainText("“fruit”")
		await expect(
			picker.getByRole("button", { name: "Start a new visualization with it" })
		).toHaveCount(1)
		await expect(picker.getByRole("button", { name: "Add", exact: true })).toHaveCount(0)
	})

	await test.step("a compatible one is added as a version from that data set", async () => {
		await pickInLibrary(picker, "harvest-c")
		await expect(picker.getByTestId("library-pick-facts")).toHaveText("3 rows × 2 columns")
		await expect(picker.getByTestId("library-pick-outcome")).toContainText(
			"Adds it to this visualization as a new data version"
		)
		await picker.getByRole("button", { name: "Add", exact: true }).click()
		await expect(picker).toHaveCount(0)
		// The offer, if any, is put up as the picker closes. This is the only
		// visual on harvest-a, so there should be no one to offer it to; if
		// it is shown anyway, leave the others as they are.
		if (await offerDialog(page).isVisible()) {
			test.info().annotations.push({
				type: "note",
				description: "“Update other visualizations?” appeared with no other visual on the data set",
			})
			await offerDialog(page)
				.getByRole("button", { name: "Leave them as they are", exact: true })
				.click()
			await expect(offerDialog(page)).toHaveCount(0)
		}

		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expect(badge(page).locator("span").first()).toHaveText("harvest-a")
		await expectChartDraws(page, C_LABELS, A_LABELS)
		// Named by its origin; an entry with an origin no longer shows its
		// file name.
		await openBadge(page)
		await expect(versionRow(page, 2).getByText("from “harvest-c”", { exact: true })).toBeVisible()
		await expect(versionRow(page, 2)).not.toContainText("harvest-c.csv")
		await expect(versionRowDetail(page, 2)).toHaveText(/^2 of 2 · latest · /)
		await badge(page).click()
	})

	checkErrors()
})

test("the Data tab deletes a version no visualization holds", async ({ page }) => {
	test.setTimeout(120_000)
	const checkErrors = trackErrors(page)

	const visualId = await makeVisualFromA(page, NAME)

	await test.step("the only visual on the data set takes B and lets go of A", async () => {
		await uploadAsVersion(page, FILE_B)
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		expect(await removeVersion(page, 1)).toContain(
			"Remove “harvest-a.csv” (1 of 2) from this visualization?"
		)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectChartDraws(page, B_LABELS, A_LABELS)
		await waitForStored(
			page,
			NAME,
			(v) => (v?.dataVersionIds?.length ?? 0) === 1,
			"the one-entry list"
		)
	})

	// harvest-a's own rows (the stock examples' data sets list theirs too):
	// its row's wrapper holds its version rows.
	const versionRows = page
		.getByTestId("data-folder-tree")
		.locator("[data-dataset-row]")
		.filter({ hasText: "harvest-a" })
		.locator("..")
		.locator("[data-version-row]")

	await test.step("the rail marks the version nothing holds", async () => {
		await goToDataTab(page)
		await expect(versionRows).toHaveCount(2)
		await expect(versionRows.nth(0)).toHaveText("v1 · harvest-a.csv · unused")
		await expect(versionRows.nth(1)).toHaveText("v2 · harvest-b.csv")
	})

	// The data set's window: no title bar, named by the data set.
	const preview = page.getByRole("dialog", { name: "harvest-a", exact: true })
	const usage = preview.getByTestId("version-usage")

	await test.step("its window says so and deletes it", async () => {
		// Among the data sets in no folder, only a version's label opens it.
		await versionRows.nth(0).getByRole("button").click()
		await expect(preview).toBeVisible()
		await expect(preview.getByLabel("Version", { exact: true })).toHaveValue(
			(await versionRows.nth(0).getAttribute("data-version-row"))!
		)
		await expect(usage).toContainText("Not used by any visualization.")
		await expect(usage).toContainText(`Other versions are used by ${NAME}.`)

		await preview.getByRole("button", { name: "More", exact: true }).click()
		const deleteItem = preview.getByRole("menuitem", { name: "Delete this version…" })
		await expect(deleteItem).not.toHaveAttribute("aria-disabled", "true")
		await deleteItem.click()
		await expect(preview).toContainText(
			"Delete this version for good? No visualization holds it. This can't be undone."
		)
		await preview.getByRole("button", { name: "Delete version", exact: true }).click()
		const outcome = preview.getByRole("status").filter({ hasText: "Deleted 1 version." })
		await expect(outcome).toBeVisible()
		// It takes focus, so one Escape closes the window (not the grid,
		// which redraws on the version left).
		await expect(outcome).toBeFocused()
		// One version left: the window shows it, held by the visual.
		await expect(
			usage.getByRole("list", { name: "Used by" }).getByRole("link", { name: NAME, exact: true })
		).toBeVisible()
	})

	await test.step("the version is gone from the rail; the visual still draws B", async () => {
		await page.keyboard.press("Escape")
		await expect(preview).toHaveCount(0)
		await expect(versionRows).toHaveCount(0)
		await expect(page.getByTestId("data-folder-tree")).not.toContainText("harvest-a.csv")
		await openFromLibrary(page, NAME, visualId)
		await expect(badge(page)).toContainText("v1 of 1")
		await expectChartDraws(page, B_LABELS, A_LABELS)
	})

	checkErrors()
})

test("Back from a visual opened out of a data set's window returns to the window", async ({
	page,
}) => {
	test.setTimeout(120_000)
	const checkErrors = trackErrors(page)

	await makeVisualFromA(page, NAME)
	await uploadAsVersion(page, FILE_B)
	await expect(badge(page)).toContainText("v2 of 2 · latest")
	await waitForStored(page, NAME, listLength(2), "the two-entry list")

	const versionRows = page
		.getByTestId("data-folder-tree")
		.locator("[data-dataset-row]")
		.filter({ hasText: "harvest-a" })
		.locator("..")
		.locator("[data-version-row]")
	const preview = page.getByRole("dialog", { name: "harvest-a", exact: true })
	const picker = preview.getByLabel("Version", { exact: true })
	let v1 = ""

	await test.step("open the data set on its first version; the URL names both", async () => {
		// Enough data folders that the unfiled data sets sit below the
		// rail's fold.
		await page.evaluate(() => {
			// eslint-disable-next-line no-restricted-globals, @vc/no-storage-outside-try -- seeding the store in the browser context
			const stored = localStorage.getItem("vis-components:folders")
			const raw = JSON.parse(stored ?? "[]") as unknown
			const list = (Array.isArray(raw) ? raw : (raw as { data: unknown[] }).data) as unknown[]
			for (let i = 0; i < 40; i++) {
				list.push({
					id: `fl-e2e-${i}`,
					name: `Folder ${i}`,
					parentId: null,
					createdAt: i,
					kind: "data",
					datasetIds: [],
				})
			}
			// eslint-disable-next-line no-restricted-globals, @vc/no-storage-outside-try -- as above
			localStorage.setItem("vis-components:folders", JSON.stringify(raw))
		})
		await page.reload()
		await expect(badge(page)).toBeVisible({ timeout: 20_000 })
		await goToDataTab(page)
		v1 = (await versionRows.nth(0).getAttribute("data-version-row"))!
		await versionRows.nth(0).getByRole("button").click()
		await expect(preview).toBeVisible()
		await expect(picker).toHaveValue(v1)
		await expect(page).toHaveURL(/[?&]open=/)
		expect(new URL(page.url()).searchParams.get("version")).toBe(v1)
	})

	await test.step("a Used by card opens the visual; Back reopens the window as it was", async () => {
		await preview
			.getByTestId("version-usage")
			.getByRole("list", { name: "Used by" })
			.getByRole("link", { name: NAME, exact: true })
			.click()
		await expect(page).toHaveURL(/\/editor\//)
		await expect(badge(page)).toBeVisible()
		await page.goBack()
		await expect(preview).toBeVisible()
		await expect(picker).toHaveValue(v1)
		// The rail behind the window shows the open version's row again: the
		// page came back with the rail at its top, and the folders fill it
		// before the unfiled data sets.
		await expect(versionRows.nth(0)).toBeInViewport()
		expect(
			await page.getByTestId("data-folder-tree").evaluate((el) => el.scrollTop)
		).toBeGreaterThan(0)
	})

	await test.step("closing the window clears it from the URL", async () => {
		await preview.getByRole("button", { name: "Close", exact: true }).first().click()
		await expect(preview).toHaveCount(0)
		await expect(page).not.toHaveURL(/[?&]open=/)
		await expect(page.getByTestId("data-table")).toBeVisible()
	})

	checkErrors()
})

test("an empty editor picks a data set from the library and is bound to it", async ({
	page,
}) => {
	test.setTimeout(90_000)
	const checkErrors = trackErrors(page)
	const name = "Picked from the library e2e"

	await page.goto("/", { waitUntil: "domcontentloaded" })
	await goToDataTab(page)
	await uploadInDataTab(page, [FILE_C], ["harvest-c"])

	await test.step("New visualization, then the upload menu's picker", async () => {
		await page.locator('button[data-tip="new-visual"]').click()
		await expect(page).toHaveURL(/\/editor\/new/)
		await expect(page.getByRole("button", { name: "Upload CSV…" })).toBeVisible()
	})

	const picker = await openLibraryPicker(page)

	await test.step("the dialog is the library tree alone", async () => {
		await expect(picker).toContainText("Pick a data set to make this visualization with.")
		await expect(picker.locator('input[type="radio"]')).toHaveCount(0)
		await expect(picker.getByRole("checkbox")).toHaveCount(0)
		await expect(picker.getByRole("heading", { name: "The whole library" })).toHaveCount(0)
		await expect(picker.getByRole("button", { name: "Use this data", exact: true })).toBeDisabled()
	})

	await test.step("search, pick harvest-c and use it", async () => {
		await picker.getByLabel("Search data sets").fill("harvest-c")
		await pickInLibrary(picker, "harvest-c")
		await expect(picker.getByTestId("library-pick-facts")).toHaveText("3 rows × 2 columns")
		await expect(picker.getByTestId("library-pick-outcome")).toHaveText(
			"This visualization will use “harvest-c”."
		)
		await picker.getByRole("button", { name: "Use this data", exact: true }).click()
		await expect(picker).toHaveCount(0)
		await expect(offerDialog(page)).toHaveCount(0)
	})

	await test.step("the editor is bound to harvest-c and draws it", async () => {
		await expect(badge(page).locator("span").first()).toHaveText("harvest-c")
		await expect(badge(page)).toContainText("v1 of 1")
		await expect(dataSummary(page, "3 rows · 2 fields · v1")).toBeVisible()
		const enc = page.locator('[id="aside-section-encodings"]')
		await enc.getByLabel("X position", { exact: true }).selectOption("fruit")
		await enc.getByLabel("Length", { exact: true }).selectOption("count")
		await expectChartDraws(page, C_LABELS, A_LABELS)
		await page.getByLabel("Visualization title").fill(name)
		await expect(page).toHaveURL(/\/editor\/vs-/, { timeout: 15_000 })
		await waitForStored(page, name, (v) => v?.datasetId !== undefined, "the bound visual")
	})

	await test.step("the Data tab still lists one harvest-c: nothing was copied", async () => {
		await goToDataTab(page)
		const rows = page
			.getByTestId("data-table")
			.locator("tr[data-dataset-id]")
			.filter({ hasText: "harvest-c" })
		await expect(rows).toHaveCount(1)
		const datasetId = await rows.getAttribute("data-dataset-id")
		expect((await storedByName(page, name))?.datasetId).toBe(datasetId)
	})

	checkErrors()
})

test("the Data tab rail's unfiled block shows the data sets in no folder", async ({
	page,
}) => {
	test.setTimeout(60_000)
	const checkErrors = trackErrors(page)

	await page.goto("/", { waitUntil: "domcontentloaded" })
	await goToDataTab(page)
	await uploadInDataTab(page, [FILE_C], ["harvest-c"])
	await expect(page).not.toHaveURL(/folder=/)

	// harvest-c's row among the data sets in no folder, listed flat below
	// the folders under a quiet "Not in a folder" caption.
	const unfiled = page.getByTestId("data-folder-tree").locator("[data-unfiled-area]")
	const row = unfiled.locator("[data-dataset-row]").filter({ hasText: "harvest-c" })

	await test.step("the empty part of a row shows the unfiled list, opening nothing", async () => {
		await expect(unfiled.locator("[data-unfiled-caption]")).toHaveText("Not in a folder")
		await expect(unfiled.locator("[data-unfiled-caption]")).toHaveCount(1)
		await expect(row).toHaveCount(1)
		await row.scrollIntoViewIfNeeded()
		const box = (await row.boundingBox())!
		await row.click({ position: { x: box.width - 4, y: box.height / 2 } })
		await expect(page).toHaveURL(/[?&]folder=unfiled(&|$)/)
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Not in a folder")
		await expect(
			page.getByTestId("data-table").locator("tr[data-dataset-id]").filter({ hasText: "harvest-c" })
		).toHaveCount(1)
		await expect(page.getByRole("dialog")).toHaveCount(0)
	})

	await test.step("its name opens the data set", async () => {
		await row.getByText("harvest-c", { exact: true }).click()
		await expect(page.getByRole("dialog", { name: "harvest-c", exact: true })).toBeVisible()
	})

	checkErrors()
})

test("the Visuals tab rail's unfiled block shows the visualizations in no folder", async ({
	page,
}) => {
	test.setTimeout(90_000)
	const checkErrors = trackErrors(page)

	const visualId = await makeVisualFromA(page, NAME)
	await goToLibrary(page)
	await expect(page).not.toHaveURL(/folder=/)

	// The visual's row among those in no folder, listed flat below the
	// folders under a quiet "Not in a folder" caption.
	const unfiled = page.locator("[data-unfiled-area]")
	const row = unfiled.locator(`[data-visual-row="${NAME}"]`)
	const name = row.getByRole("link", { name: NAME, exact: true })

	await test.step("the empty part of the row shows the unfiled list, opening nothing", async () => {
		await expect(unfiled).toHaveCount(1)
		await expect(unfiled.locator("[data-unfiled-caption]")).toHaveText("Not in a folder")
		await expect(row).toHaveCount(1)
		await row.scrollIntoViewIfNeeded()
		// Between the end of the name (the link, sized to its text) and the
		// rename pencil at the row's right end.
		await row.hover()
		const rename = row.getByRole("button", { name: `Rename ${NAME}`, exact: true })
		await expect(rename).toBeVisible()
		const [rowBox, nameBox, renameBox] = await Promise.all([
			row.boundingBox(),
			name.boundingBox(),
			rename.boundingBox(),
		])
		if (!rowBox || !nameBox || !renameBox) throw new Error("the unfiled row isn't laid out")
		const nameEnd = nameBox.x + nameBox.width
		expect(renameBox.x - nameEnd, "room between the name and the pencil").toBeGreaterThan(20)
		await row.click({
			position: { x: (nameEnd + renameBox.x) / 2 - rowBox.x, y: rowBox.height / 2 },
		})
		await expect(page).toHaveURL(/[?&]folder=unfiled(&|$)/)
		await expect(page).not.toHaveURL(/\/editor\//)
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Not in a folder")
		await expect(libraryCard(page, NAME)).toHaveCount(1)
		// Nor did it start a rename.
		await expect(page.getByLabel(`New name for ${NAME}`)).toHaveCount(0)
	})

	await test.step("its name opens the visualization in the editor", async () => {
		await name.click()
		await expect(page).toHaveURL(new RegExp(`/editor/${visualId}$`))
		await expect(page.getByLabel("Visualization title")).toHaveValue(NAME)
	})

	checkErrors()
})

test("uploading a file the library already stores offers the stored data set instead of a copy", async ({
	page,
}) => {
	test.setTimeout(120_000)
	const checkErrors = trackErrors(page)
	const first = "Stored copy e2e"
	const second = "Stored copy e2e, second"
	const TALLY_ROWS = "fruit,count\nPlum,7\nQuince,9\nPear,11\n"
	const TALLY = csv("orchard-tally.csv", TALLY_ROWS)
	// The same file under another name.
	const TALLY_AGAIN = csv("tally-from-email.csv", TALLY_ROWS)
	const TALLY_LABELS = ["Plum", "Quince", "Pear"]

	await makeVisual(page, first, TALLY, TALLY_LABELS)

	await test.step("a hand edit gives the data set a second version", async () => {
		await page.locator('button[data-tip="edit-data"]').click()
		const editor = page.getByRole("dialog", { name: "Edit data" })
		await editor.getByRole("gridcell").filter({ hasText: /^Plum$/ }).dblclick()
		const cell = editor.getByLabel("Cell value")
		await cell.fill("Prune")
		await cell.press("Enter")
		await editor.getByRole("button", { name: "Save new version", exact: true }).click()
		await expect(editor).toHaveCount(0)
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await waitForStored(page, first, listLength(2), "the edited version")
	})

	await test.step("a new visualization, and the same file under another name", async () => {
		await goToLibrary(page)
		await page.locator('button[data-tip="new-visual"]').click()
		await expect(page).toHaveURL(/\/editor\/new/)
		await expect(page.getByRole("button", { name: "Upload CSV…" })).toBeVisible()
		await page.locator('input[type="file"][accept*="csv"]').setInputFiles(TALLY_AGAIN)
	})

	await test.step("the offer names the data set and the version; use it", async () => {
		const offer = page.getByRole("dialog", { name: "Already in the data library" })
		await expect(offer).toBeVisible()
		await expect(offer).toContainText(
			"This file is already in the data library as “orchard-tally” (v1 · orchard-tally.csv)."
		)
		await offer.getByRole("button", { name: "Use that data set", exact: true }).click()
		await expect(offer).toHaveCount(0)
	})

	await test.step("the editor is bound to the stored data set, at the file's version", async () => {
		await expect(badge(page).locator("span").first()).toHaveText("orchard-tally")
		await expect(dataSummary(page, "3 rows · 2 fields · v1")).toBeVisible()
		const enc = page.locator('[id="aside-section-encodings"]')
		await enc.getByLabel("X position", { exact: true }).selectOption("fruit")
		await enc.getByLabel("Length", { exact: true }).selectOption("count")
		// The file as uploaded, not the first visual's hand edit.
		await expectChartDraws(page, TALLY_LABELS, ["Prune"])
		await page.getByLabel("Visualization title").fill(second)
		await expect(page).toHaveURL(/\/editor\/vs-/, { timeout: 15_000 })
		await waitForStored(page, second, (v) => v?.datasetId !== undefined, "the second visual")
	})

	await test.step("the library still has one data set for the file", async () => {
		await goToDataTab(page)
		const rows = page.getByTestId("data-table").locator("tr[data-dataset-id]")
		await expect(rows.filter({ hasText: "orchard-tally" })).toHaveCount(1)
		await expect(rows.filter({ hasText: "tally-from-email" })).toHaveCount(0)
		const datasetId = await rows
			.filter({ hasText: "orchard-tally" })
			.getAttribute("data-dataset-id")
		expect((await storedByName(page, first))?.datasetId).toBe(datasetId)
		expect((await storedByName(page, second))?.datasetId).toBe(datasetId)
	})

	checkErrors()
})
