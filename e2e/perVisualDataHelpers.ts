/* eslint-disable no-restricted-globals, @vc/no-storage-outside-try -- storage probes run inside page.evaluate (browser context) */
import { expect, test, type Locator, type Page } from "@playwright/test"

/** Helpers shared by `per-visual-data.spec.ts` and
 *  `per-visual-data-scenarios.spec.ts`: "each visualization keeps its own
 *  list of data versions", driven end to end through the real UI from an
 *  empty browser. */

export const csv = (name: string, text: string) => ({
	name,
	mimeType: "text/csv",
	buffer: Buffer.from(text, "utf8"),
})
export type CsvFile = ReturnType<typeof csv>

// Same columns and types; categories and magnitudes that can't be confused.
export const FILE_A = csv("harvest-a.csv", "fruit,count\nApple,12\nBanana,18\nCherry,25\n")
export const FILE_B = csv(
	"harvest-b.csv",
	"fruit,count\nDurian,410\nElderberry,520\nFig,630\nGuava,740\n"
)
export const FILE_C = csv("harvest-c.csv", "fruit,count\nKiwi,33\nLime,44\nMango,55\n")
export const A_LABELS = ["Apple", "Banana", "Cherry"]
export const B_LABELS = ["Durian", "Elderberry", "Fig", "Guava"]
export const C_LABELS = ["Kiwi", "Lime", "Mango"]

export type StoredVisual = {
	id: string
	name: string
	datasetId?: string | null
	dataVersionIds?: string[]
	dataVersionId?: string | null
	templateId?: string
	template?: unknown
}

/** The visuals collection as the browser-local app persisted it (raw array
 *  or the versioned `{ _v, data }` envelope). */
export const storedVisuals = (page: Page): Promise<StoredVisual[]> =>
	page.evaluate(() => {
		const raw = JSON.parse(localStorage.getItem("vis-components:visuals") ?? "[]")
		return (Array.isArray(raw) ? raw : (raw?.data ?? [])) as StoredVisual[]
	})

export const storedByName = async (
	page: Page,
	name: string
): Promise<StoredVisual | undefined> =>
	(await storedVisuals(page)).find((v) => v.name === name)

/** The stored visual named `name`; fails the test when there is none. */
export const storedOrFail = async (page: Page, name: string): Promise<StoredVisual> => {
	const stored = await storedByName(page, name)
	if (!stored) throw new Error(`no stored visual named "${name}"`)
	return stored
}

/** The data set ids in the Data trash, as the folders collection persisted
 *  it (the Data tab lists everything else). */
export const storedDataTrash = (page: Page): Promise<string[]> =>
	page.evaluate(() => {
		const raw = JSON.parse(localStorage.getItem("vis-components:folders") ?? "[]")
		const folders = (Array.isArray(raw) ? raw : (raw?.data ?? [])) as {
			id: string
			datasetIds?: string[]
		}[]
		return folders.find((f) => f.id === "data-trash")?.datasetIds ?? []
	})

export const chart = (page: Page) => page.locator("svg#vc-scatter-svg").first()

/** The chart draws every label of `shown` and none of `hidden`. */
export const expectChartDraws = async (page: Page, shown: string[], hidden: string[]) => {
	const svg = chart(page)
	for (const label of shown) {
		await expect(svg.locator("text", { hasText: label }).first()).toBeVisible({
			timeout: 20_000,
		})
	}
	for (const label of hidden) {
		await expect(svg.locator("text", { hasText: label })).toHaveCount(0)
	}
}

/** The header chip: "harvest-a v2 of 2 · latest". */
export const badge = (page: Page) => page.getByTestId("version-badge")
/** The badge's wrapper holds the badge and its popover. */
export const badgeArea = (page: Page) => badge(page).locator("..")

export const openBadge = async (page: Page) => {
	if ((await badge(page).getAttribute("aria-expanded")) !== "true") {
		await badge(page).click()
	}
	await expect(badge(page)).toHaveAttribute("aria-expanded", "true")
}

export const closeBadge = async (page: Page) => {
	if ((await badge(page).getAttribute("aria-expanded")) === "true") {
		await badge(page).click()
	}
	await expect(badge(page)).toHaveAttribute("aria-expanded", "false")
}

/** A popover row's second line, "n of N" first (then " · latest" on the
 *  last entry, then " · <time>"), for the entry at position `n` of the open
 *  visual's list. Its first line is the entry's name. */
const positionLine = (page: Page, n: number) =>
	page.getByText(new RegExp(`^${n} of \\d+( · |$)`))

/** The popover row for the entry at position `n` (from 1) of the open
 *  visual's list, found by its "n of N" line. */
export const versionRow = (page: Page, n: number): Locator =>
	badgeArea(page).locator("li").filter({ has: positionLine(page, n) })

/** That row's "n of N · …" line. */
export const versionRowDetail = (page: Page, n: number): Locator =>
	versionRow(page, n).locator(positionLine(page, n))

/** Draw entry `n` of the open visual's list. */
export const pickVersion = async (page: Page, n: number) => {
	await openBadge(page)
	await versionRow(page, n).getByRole("button").first().click()
	await expect(badge(page)).toHaveAttribute("aria-expanded", "false")
}

/** Take entry `n` off the open visual's list with its row's Remove (on
 *  every row while more than one remains, the drawn entry included); the
 *  browser confirm is accepted. Resolves to the confirm's text. */
export const removeVersion = async (page: Page, n: number): Promise<string> => {
	await openBadge(page)
	const confirmMessage = new Promise<string>((resolve) => {
		page.once("dialog", (d) => {
			resolve(d.message())
			void d.accept()
		})
	})
	await versionRow(page, n).getByRole("button", { name: "Remove", exact: true }).click()
	return confirmMessage
}

/** The open visual's version list reads exactly `names`, position 1 first:
 *  each row's first line is the entry's name (what made it, else its file
 *  name), and the last row reads "N of N · latest". */
export const expectVersionList = async (page: Page, names: string[]) => {
	await openBadge(page)
	await expect(badgeArea(page).locator("li")).toHaveCount(names.length)
	for (const [i, name] of names.entries()) {
		await expect(versionRow(page, i + 1).getByText(name, { exact: true })).toBeVisible()
	}
	await expect(versionRowDetail(page, names.length)).toHaveText(
		new RegExp(`^${names.length} of ${names.length} · latest( · |$)`)
	)
	await closeBadge(page)
}

/** Library card whose title is exactly `name` (not its "(copy)"). */
export const libraryCard = (page: Page, name: string): Locator =>
	page
		.locator('li[data-tip="library-card"]')
		.filter({ has: page.getByText(name, { exact: true }) })

export const goToLibrary = async (page: Page) => {
	await page.getByRole("banner").getByRole("link", { name: "Zafiro" }).click()
	await expect(page.getByRole("radio", { name: "Visuals" })).toBeVisible()
}

export const goToDataTab = async (page: Page) => {
	await goToLibrary(page)
	await page.getByRole("radio", { name: "Data", exact: true }).click()
	await expect(page.getByTestId("data-folder-tree")).toBeVisible()
}

export const openFromLibrary = async (page: Page, name: string, visualId: string) => {
	await goToLibrary(page)
	const card = libraryCard(page, name)
	await expect(card).toHaveCount(1)
	await card.getByRole("link").click()
	await expect(page).toHaveURL(new RegExp(`/editor/${visualId}$`))
	await expect(page.getByLabel("Visualization title")).toHaveValue(name)
	await expect(badge(page)).toBeVisible({ timeout: 20_000 })
}

/** Resolves once the autosave has written `check` into the stored visual. */
export const waitForStored = async (
	page: Page,
	name: string,
	check: (v: StoredVisual | undefined) => boolean,
	what: string
) => {
	await expect
		.poll(async () => check(await storedByName(page, name)), {
			message: `autosave should persist ${what} for "${name}"`,
			timeout: 20_000,
		})
		.toBe(true)
}

export const listLength = (n: number) => (v: StoredVisual | undefined) =>
	(v?.dataVersionIds?.length ?? 0) === n

export const encodings = (page: Page) => page.locator('[id="aside-section-encodings"]')

/** A new visual made from `file` (fruit on X, `lengthField` — count unless
 *  given — as length), named `name` and saved; the chart draws `labels`
 *  and none of `hidden`. Resolves to its id. */
export const makeVisual = async (
	page: Page,
	name: string,
	file: CsvFile,
	labels: string[],
	hidden: string[] = [],
	lengthField = "count"
): Promise<string> => {
	await page.goto("/editor/new", { waitUntil: "domcontentloaded" })
	const fileInput = page.locator('input[type="file"][accept*="csv"]')
	await fileInput.waitFor({ state: "attached" })
	await fileInput.setInputFiles(file)

	const enc = encodings(page)
	await enc.getByLabel("X position", { exact: true }).selectOption("fruit")
	await enc.getByLabel("Length", { exact: true }).selectOption(lengthField)
	await expectChartDraws(page, labels, hidden)

	await page.getByLabel("Visualization title").fill(name)
	await expect(page).toHaveURL(/\/editor\/vs-/, { timeout: 20_000 })
	await waitForStored(page, name, (v) => v !== undefined, "the new visual")
	const { id } = await storedOrFail(page, name)
	await expect(page).toHaveURL(new RegExp(`/editor/${id}$`))
	await expect(badge(page)).toContainText("v1 of 1")
	return id
}

/** Duplicate visual `name` from its library card, through the Duplicate
 *  dialog, until the copy's card shows. Resolves to the copy's name. The
 *  one place the specs drive that dialog (browser-local and server mode). */
export const duplicateFromCard = async (page: Page, name: string): Promise<string> => {
	await goToLibrary(page)
	const card = libraryCard(page, name)
	await expect(card).toHaveCount(1)
	await card.hover()
	await card.getByRole("button", { name: `Duplicate ${name}`, exact: true }).click()
	// One visual's Duplicate dialog is titled by its name (and asks for the
	// copy's name, starting at "<name> (copy)").
	const dialog = page.getByRole("dialog").filter({ hasText: `Duplicate ${name}` })
	await dialog.getByRole("button", { name: "Duplicate", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	const copyName = `${name} (copy)`
	await expect(libraryCard(page, copyName)).toHaveCount(1)
	return copyName
}

/** Duplicate visual `name` in the library. Resolves to the copy's id. */
export const duplicateInLibrary = async (page: Page, name: string): Promise<string> => {
	const copyName = await duplicateFromCard(page, name)
	await waitForStored(page, copyName, (v) => v !== undefined, "the duplicate")
	return (await storedOrFail(page, copyName)).id
}

/** Upload `file` into the open visual as "a new data version for this
 *  visualization" and confirm. */
export const uploadAsVersion = async (page: Page, file: CsvFile) => {
	await page.locator('input[type="file"][accept*="csv"]').setInputFiles(file)
	const dialog = page.getByRole("dialog").filter({ hasText: "Add data" })
	await expect(dialog).toBeVisible()
	await dialog
		.getByRole("radio", { name: /Add as a new data version for this visualization/ })
		.check()
	await dialog.getByRole("button", { name: "Add version", exact: true }).click()
	await expect(dialog).toHaveCount(0)
}

/** "Update other visualizations?" — offered after new data reaches a
 *  visual that shares its data set with others. */
export const offerDialog = (page: Page) =>
	page.getByRole("dialog", { name: "Update other visualizations?" })

/** The offer's row for the visual named exactly `name`. */
export const offerItem = (page: Page, name: string) =>
	offerDialog(page)
		.locator("li")
		.filter({ has: page.getByText(name, { exact: true }) })

/** That row's checkbox (unchecked when the offer opens). */
export const offerRow = (page: Page, name: string) => offerItem(page, name).getByRole("checkbox")

/** "Add from the data library", opened from the upload button's menu. */
export const openLibraryPicker = async (page: Page): Promise<Locator> => {
	await page.getByRole("button", { name: "More ways to add data" }).click()
	await page.getByRole("menuitem", { name: /Pick from the data library/ }).click()
	const picker = page.getByRole("dialog", { name: "Add from the data library" })
	await expect(picker).toBeVisible()
	await expect(picker.getByTestId("library-data-list")).toBeVisible()
	return picker
}

/** Uncaught page errors (asserted empty at the end); console errors are
 *  only logged. */
export const trackErrors = (page: Page) => {
	const pageErrors: string[] = []
	const consoleErrors: string[] = []
	page.on("pageerror", (e) => pageErrors.push(e.message))
	page.on("console", (m) => {
		if (m.type() === "error") consoleErrors.push(m.text())
	})
	return () => {
		if (consoleErrors.length > 0) {
			console.log(`console errors during the run:\n${consoleErrors.join("\n")}`)
		}
		expect(pageErrors, "uncaught page errors").toEqual([])
	}
}

/** A note on the test's report (and the log). */
export const note = (type: string, description: string) => {
	test.info().annotations.push({ type, description })
	console.log(`[${type}] ${description}`)
}
