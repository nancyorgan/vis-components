import { expect, test, type Page } from "@playwright/test"

import { SINGLE_PANEL, seedFixtureScript } from "./seed"

// The header's Info tips toggle (src/tips/InfoTipsToggle.tsx) steps
// paced → all → paced → off. "All" (src/tips/TipBoard.tsx) puts a "?"
// marker on every control in the view that has a helper tip; clicking a
// marker opens that tip's bubble, one at a time. "Off" hides every
// helper bubble, and the setting survives a reload.

const bubbles = (page: Page) => page.getByTestId("info-tip")
const markers = (page: Page) => page.getByTestId("info-tip-marker")

test.describe("Info tips board", () => {
	test("landing page: markers only, a click opens one tip at a time", async ({ page }) => {
		await page.goto("/")
		const toggle = page.locator("[data-info-tips-toggle]")
		await expect(toggle).toHaveAttribute("data-mode", "paced")
		await expect(markers(page)).toHaveCount(0)

		await toggle.click()
		await expect(toggle).toHaveAttribute("data-mode", "all")
		await expect(markers(page).first()).toBeVisible()
		expect(await markers(page).count()).toBeGreaterThanOrEqual(3)
		// Nothing but the markers until one is clicked.
		await expect(bubbles(page)).toHaveCount(0)

		const first = markers(page).nth(0)
		const second = markers(page).nth(1)
		await first.click()
		await expect(bubbles(page)).toHaveCount(1)
		await expect(first).toHaveAttribute("aria-expanded", "true")
		const firstText = await bubbles(page).innerText()

		// Another marker swaps the bubble; still just one.
		await second.click()
		await expect(bubbles(page)).toHaveCount(1)
		await expect(first).toHaveAttribute("aria-expanded", "false")
		await expect(bubbles(page)).not.toHaveText(firstText)

		// The check closes it and the marker stays.
		const n = await markers(page).count()
		await bubbles(page).getByRole("button", { name: "OK" }).click()
		await expect(bubbles(page)).toHaveCount(0)
		await expect(markers(page)).toHaveCount(n)

		// The same marker again, and Escape, close it too.
		await first.click()
		await expect(bubbles(page)).toHaveCount(1)
		await first.click()
		await expect(bubbles(page)).toHaveCount(0)
		await first.click()
		await expect(bubbles(page)).toHaveCount(1)
		await page.keyboard.press("Escape")
		await expect(bubbles(page)).toHaveCount(0)

		await toggle.click()
		await expect(toggle).toHaveAttribute("data-mode", "paced")
		await expect(markers(page)).toHaveCount(0)
	})

	test("third click turns every tip off, and it stays off after a reload", async ({ page }) => {
		// `?tips=fast` lets the paced tips run under automation (this tab).
		await page.goto("/?tips=fast")
		const toggle = page.locator("[data-info-tips-toggle]")
		const pacedTip = page.getByRole("dialog", { name: "Tip" })
		await expect(pacedTip).toBeVisible()

		await toggle.click()
		await expect(toggle).toHaveAttribute("data-mode", "all")
		await expect(markers(page).first()).toBeVisible()
		await expect(pacedTip).toHaveCount(0)

		await toggle.click()
		await expect(toggle).toHaveAttribute("data-mode", "paced")
		await expect(markers(page)).toHaveCount(0)
		await expect(pacedTip).toBeVisible()

		await toggle.click()
		await expect(toggle).toHaveAttribute("data-mode", "off")
		await expect(page.getByRole("button", { name: "Info tips off" })).toBeVisible()
		await expect(pacedTip).toHaveCount(0)
		await expect(markers(page)).toHaveCount(0)

		await page.reload()
		await expect(toggle).toHaveAttribute("data-mode", "off")
		// Long enough for a paced tip to have shown (settle + poll).
		await page.waitForTimeout(1500)
		await expect(pacedTip).toHaveCount(0)

		await toggle.click()
		await expect(toggle).toHaveAttribute("data-mode", "paced")
		await expect(pacedTip).toBeVisible()
	})

	test("editor: page tips, then only the open dialog's", async ({ page }) => {
		await page.addInitScript(seedFixtureScript(SINGLE_PANEL))
		await page.goto(`/editor/${SINGLE_PANEL.visualId}`)
		await page.locator("svg#vc-scatter-svg").first().waitFor({ timeout: 20_000 })

		await page.getByRole("button", { name: "Info tips", exact: true }).click()
		await expect(markers(page).first()).toBeVisible()
		expect(await markers(page).count()).toBeGreaterThanOrEqual(5)
		await expect(bubbles(page)).toHaveCount(0)
		const pageAnchors = await markers(page).evaluateAll((els) =>
			els.map((e) => e.getAttribute("data-anchor"))
		)

		// A full-width section heading is marked at the end of its words,
		// not at the far side of the sidebar.
		const heading = await page.locator('[data-tip="section-fields"]').boundingBox()
		const dataMarker = await page
			.locator('[data-testid="info-tip-marker"][data-anchor="section-fields"]')
			.boundingBox()
		expect(heading?.width).toBeGreaterThan(300)
		expect(dataMarker?.x).toBeLessThan((heading?.x ?? 0) + 120)

		await page.getByRole("button", { name: "Publish", exact: true }).click()
		const dialog = page.getByRole("dialog", { name: /Export/ })
		await expect(dialog).toBeVisible()
		// The dialog's own markers replace the page's.
		await expect
			.poll(async () => {
				const now = await markers(page).evaluateAll((els) =>
					els.map((e) => e.getAttribute("data-anchor"))
				)
				return now.length > 0 && now.every((a) => !pageAnchors.includes(a))
			})
			.toBe(true)
		// Each opens its tip over the dialog, which stays open.
		const texts: string[] = []
		for (const m of await markers(page).all()) {
			await m.click()
			await expect(bubbles(page)).toHaveCount(1)
			texts.push(await bubbles(page).innerText())
		}
		expect(texts.join("\n")).toContain("Publish puts the chart online")
		await expect(dialog).toBeVisible()
	})

	test("an open menu clears the markers until it closes", async ({ page }) => {
		await page.goto("/")
		await page.getByRole("button", { name: "Info tips", exact: true }).click()
		await expect(markers(page).first()).toBeVisible()
		await page.locator('[data-tip="new-visual-menu"]').click()
		await expect(page.getByRole("menu")).toBeVisible()
		await expect(markers(page)).toHaveCount(0)
		await page.keyboard.press("Escape")
		await expect(page.getByRole("menu")).toHaveCount(0)
		await expect(markers(page).first()).toBeVisible()
	})

	// Dev server only (which is what this suite runs against).
	test("?tips=arrange: a marker drags to a new spot and stays there", async ({ page }) => {
		await page.goto("/?tips=arrange")
		await expect(page.locator("[data-info-tips-toggle]")).toHaveAttribute("data-mode", "all")
		const bar = page.getByTestId("info-tip-arrange")
		await expect(bar).toBeVisible()
		const first = markers(page).nth(0)
		const from = await first.boundingBox()
		expect(from).not.toBeNull()
		if (!from) return

		await page.mouse.move(from.x + 10, from.y + 10)
		await page.mouse.down()
		await page.mouse.move(from.x + 40, from.y + 50, { steps: 5 })
		await page.mouse.up()
		// A drag moves the marker and doesn't open its tip.
		await expect(bubbles(page)).toHaveCount(0)
		await expect.poll(async () => (await first.boundingBox())?.x).toBeCloseTo(from.x + 30, 0)
		await expect.poll(async () => (await first.boundingBox())?.y).toBeCloseTo(from.y + 40, 0)

		// Kept across a reload while arranging; a plain click still opens.
		await page.reload()
		await expect.poll(async () => (await first.boundingBox())?.x).toBeCloseTo(from.x + 30, 0)
		await first.click()
		await expect(bubbles(page)).toHaveCount(1)

		await bar.getByRole("button", { name: "Undo my moves" }).click()
		await expect.poll(async () => (await first.boundingBox())?.x).toBeCloseTo(from.x, 0)
		await bar.getByRole("button", { name: "Done" }).click()
		await expect(bar).toHaveCount(0)
		await expect(markers(page).first()).toBeVisible()
	})
})
