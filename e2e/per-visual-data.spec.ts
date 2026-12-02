/* eslint-disable no-restricted-globals, @vc/no-storage-outside-try, @vc/use-wrapped-json-functions -- storage probes run inside page.evaluate (browser context) */
import { expect, test, type Locator, type Page } from "@playwright/test"

/** Each visual holds its own data versions (APPLICATION.md §2.1 "When
 *  uploading INTO an existing visual…", §2.4 "Each visual holds its own
 *  versions"). Driven end to end through the real UI, starting from an
 *  empty browser — no seed script, so nothing rewrites storage between
 *  steps; every move between visuals is still in-app, as a user makes it:
 *
 *    1. A visual made from file A is duplicated in the library.
 *    2. File B is uploaded into the COPY as "a new data version for this
 *       visualization": the copy reads v2 of 2 and draws B.
 *    3. The ORIGINAL still holds one version and draws A (the bug this
 *       fixes: the upload used to reach every visual on the data set).
 *    4. The copy removes v2 (only from itself) and puts it back from the
 *       data library; the original is untouched throughout.
 *    5. The copy's pick of an older entry is saved: it reopens on it. */

const NAME = "Per-visual data e2e"
const COPY_NAME = `${NAME} (copy)`

const csv = (name: string, text: string) => ({
	name,
	mimeType: "text/csv",
	buffer: Buffer.from(text, "utf8"),
})

// Same columns and types; categories and magnitudes that can't be confused.
const FILE_A = csv("harvest-a.csv", "fruit,count\nApple,12\nBanana,18\nCherry,25\n")
const FILE_B = csv(
	"harvest-b.csv",
	"fruit,count\nDurian,410\nElderberry,520\nFig,630\nGuava,740\n"
)
const A_LABELS = ["Apple", "Banana", "Cherry"]
const B_LABELS = ["Durian", "Elderberry", "Fig", "Guava"]

type StoredVisual = {
	id: string
	name: string
	dataVersionIds?: string[]
	dataVersionId?: string
}

/** The visuals collection as the browser-local app persisted it (raw array
 *  or the versioned `{ _v, data }` envelope). */
const storedVisuals = (page: Page): Promise<StoredVisual[]> =>
	page.evaluate(() => {
		const raw = JSON.parse(localStorage.getItem("vis-components:visuals") ?? "[]")
		return (Array.isArray(raw) ? raw : (raw?.data ?? [])) as StoredVisual[]
	})

const storedByName = async (page: Page, name: string): Promise<StoredVisual | undefined> =>
	(await storedVisuals(page)).find((v) => v.name === name)

const chart = (page: Page) => page.locator("svg#vc-scatter-svg").first()

/** The chart draws every label of `shown` and none of `hidden`. */
const expectChartDraws = async (page: Page, shown: string[], hidden: string[]) => {
	const svg = chart(page)
	for (const label of shown) {
		await expect(svg.locator("text", { hasText: label }).first()).toBeVisible({
			timeout: 15_000,
		})
	}
	for (const label of hidden) {
		await expect(svg.locator("text", { hasText: label })).toHaveCount(0)
	}
}

/** The sidebar's data summary line ("3 rows · 2 fields · v1 · download
 *  data"), matched up to the version so "v1" can't match "v1 of 2". */
const dataSummary = (page: Page, text: string) =>
	page.getByText(new RegExp(`^${text} ·`))

const badge = (page: Page) => page.getByTestId("version-badge")
/** The badge's wrapper holds the badge and its popover. */
const badgeArea = (page: Page) => badge(page).locator("..")

const openBadge = async (page: Page) => {
	if ((await badge(page).getAttribute("aria-expanded")) !== "true") {
		await badge(page).click()
	}
	await expect(badge(page)).toHaveAttribute("aria-expanded", "true")
}

/** The popover row for entry `vN`. */
const versionRow = (page: Page, n: number): Locator =>
	badgeArea(page)
		.locator("li")
		.filter({ has: page.getByText(`v${n}`, { exact: true }) })

const pickVersion = async (page: Page, n: number) => {
	await openBadge(page)
	await versionRow(page, n).getByRole("button").first().click()
	await expect(badge(page)).toHaveAttribute("aria-expanded", "false")
}

/** Library card whose title is exactly `name` (not its "(copy)"). */
const libraryCard = (page: Page, name: string): Locator =>
	page
		.locator('li[data-tip="library-card"]')
		.filter({ has: page.getByText(name, { exact: true }) })

const goToLibrary = async (page: Page) => {
	await page.getByRole("banner").getByRole("link", { name: "Zafiro" }).click()
	await expect(page.getByRole("radio", { name: "Visuals" })).toBeVisible()
}

const openFromLibrary = async (page: Page, name: string, visualId: string) => {
	await goToLibrary(page)
	const card = libraryCard(page, name)
	await expect(card).toHaveCount(1)
	await card.getByRole("link").click()
	await expect(page).toHaveURL(new RegExp(`/editor/${visualId}$`))
	await expect(page.getByLabel("Visualization title")).toHaveValue(name)
	await expect(badge(page)).toBeVisible({ timeout: 15_000 })
}

/** Resolves once the autosave has written `check` into the stored visual. */
const waitForStored = async (
	page: Page,
	name: string,
	check: (v: StoredVisual | undefined) => boolean,
	what: string
) => {
	await expect
		.poll(async () => check(await storedByName(page, name)), {
			message: `autosave should persist ${what} for "${name}"`,
			timeout: 10_000,
		})
		.toBe(true)
}

test("each visual keeps its own data versions, a duplicate included", async ({ page }) => {
	test.setTimeout(180_000)

	const pageErrors: string[] = []
	const consoleErrors: string[] = []
	page.on("pageerror", (e) => pageErrors.push(e.message))
	page.on("console", (m) => {
		if (m.type() === "error") consoleErrors.push(m.text())
	})

	let originalId = ""
	let copyId = ""
	let v1Id = ""
	let v2Id = ""

	await test.step("1. make a visual from file A and let it save", async () => {
		await page.goto("/editor/new", { waitUntil: "domcontentloaded" })
		const fileInput = page.locator('input[type="file"][accept*="csv"]')
		await fileInput.waitFor({ state: "attached" })
		await fileInput.setInputFiles(FILE_A)

		const enc = page.locator('[id="aside-section-encodings"]')
		await enc.getByLabel("X position", { exact: true }).selectOption("fruit")
		await enc.getByLabel("Length", { exact: true }).selectOption("count")
		await expectChartDraws(page, A_LABELS, B_LABELS)

		await page.getByLabel("Visualization title").fill(NAME)
		await expect(page).toHaveURL(/\/editor\/vs-/, { timeout: 15_000 })
		await waitForStored(page, NAME, (v) => v !== undefined, "the new visual")
		originalId = (await storedByName(page, NAME))!.id
		await expect(page).toHaveURL(new RegExp(`/editor/${originalId}$`))

		await expect(badge(page)).toContainText("v1 of 1")
		await expect(dataSummary(page, "3 rows · 2 fields · v1")).toBeVisible()
	})

	await test.step("2. duplicate it in the library and open the copy", async () => {
		await goToLibrary(page)
		const card = libraryCard(page, NAME)
		await expect(card).toHaveCount(1)
		await card.hover()
		await card.getByRole("button", { name: `Duplicate ${NAME}`, exact: true }).click()
		const dialog = page.getByRole("dialog").filter({ hasText: "Duplicate 1 visualization" })
		await dialog.getByRole("button", { name: "Duplicate", exact: true }).click()
		await expect(dialog).toHaveCount(0)
		await expect(libraryCard(page, COPY_NAME)).toHaveCount(1)
		await waitForStored(page, COPY_NAME, (v) => v !== undefined, "the duplicate")
		copyId = (await storedByName(page, COPY_NAME))!.id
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

		// The popover lists the one entry only.
		await openBadge(page)
		await expect(versionRow(page, 1)).toHaveCount(1)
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

	await test.step("5. in the copy: pick v1, remove v2, add it back from the library", async () => {
		await openFromLibrary(page, COPY_NAME, copyId)
		await expect(badge(page)).toContainText("v2 of 2 · latest")
		await expectChartDraws(page, B_LABELS, A_LABELS)

		await pickVersion(page, 1)
		await expect(badge(page)).toContainText("v1 of 2")
		await expect(badge(page)).not.toContainText("latest")
		await expectChartDraws(page, A_LABELS, B_LABELS)

		// Remove v2 (hover reveals the link; accept the confirm).
		await openBadge(page)
		const row2 = versionRow(page, 2)
		await row2.hover()
		const confirmMessage = new Promise<string>((resolve) => {
			page.once("dialog", (d) => {
				resolve(d.message())
				void d.accept()
			})
		})
		await row2.getByRole("button", { name: "Remove", exact: true }).click()
		expect(await confirmMessage).toBe(
			"Remove v2 from this visualization? Other visualizations are not affected, and the data stays in the data library."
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
		await full.getByRole("button", { name: "Close", exact: true }).last().click()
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

	if (consoleErrors.length > 0) {
		console.log(`console errors during the run:\n${consoleErrors.join("\n")}`)
	}
	expect(pageErrors, "uncaught page errors").toEqual([])
})
