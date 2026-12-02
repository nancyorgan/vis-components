import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"

import {
	DAILY_PRICES_CLOSE_PENDING_CSV,
	DAILY_PRICES_CSV,
	DAILY_PRICES_OUT_OF_ORDER_CSV,
	DAILY_PRICES_UNNAMED_CSV,
	MONTHLY_WAITS_CSV,
	SERVICE_LINES_CSV,
	SERVICE_LINES_OUT_OF_ORDER_CSV,
	SERVICE_LINES_UNNAMED_CSV,
	SITE_FORECASTS_TWO_CENTERS_CSV,
	YEARLY_PROJECTION_CSV,
	YEARLY_PROJECTION_OUT_OF_ORDER_CSV,
} from "../src/testSupport/intervalSummaryFixtures"
import {
	blockingIssues,
	buildIndexHtml,
	collectIssues,
	isIgnorableConsoleError,
	slug,
	waitForDatasetReady,
	type ScaffoldResult,
} from "./autogen-helpers"

/** Quick start on ALREADY-SUMMARISED data. Each of the four synthetic
 *  example files (`src/testSupport/intervalSummaryFixtures.ts`, uploaded as
 *  CSVs under their own names) is loaded fresh, and each button that draws
 *  its summary is clicked once. Asserts, per click:
 *   - the layout checks `autogen.spec.ts` asserts (`blockingIssues`), and no
 *     console errors;
 *   - the Interval panel's role headings ("Interval 1 · Box", "Interval 2 ·
 *     Whiskers") and each pair's From / To — the pairs in the right slots.
 *  And per file: the interval-only buttons that don't fit are greyed out
 *  (aria-disabled), as the Map icon is on data with no geography. Three of
 *  the files come again with rows out of order (a low above its high, a
 *  close above the high, …): names are enough, so the same buttons light
 *  up, the same pairs land in the same slots, and the broken rows draw as
 *  they are without an error. Four more: a part of a summary that can't be
 *  used leaves the rest offered (low / high with no usable close, limits
 *  whose two centers tie), and names no rule knows are found from the
 *  values alone (Spanish column names).
 *  Results land in `e2e/screenshots/autogen-intervals/index.html`. */

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const SCREENSHOT_DIR = path.resolve(__dirname, "screenshots/autogen-intervals")

const INTERVAL_ONLY = ["Range bars", "Error bars", "Line with band", "Candlestick chart"] as const

type Click = {
	button: string
	/** Each pair's panel heading and From → To, in slot order. */
	intervals: Array<[heading: string, from: string, to: string]>
}

type SummaryFile = { name: string; csv: string; enabled: readonly string[]; clicks: Click[] }

const CLEAN_FILES: SummaryFile[] = [
	{
		name: "1-monthly-waits-by-region.csv",
		csv: MONTHLY_WAITS_CSV,
		enabled: ["Line with band"],
		clicks: [
			{
				button: "Line with band",
				intervals: [
					["Interval 1 · Inner band", "p25", "p75"],
					["Interval 2 · Outer band", "p10", "p90"],
				],
			},
		],
	},
	{
		name: "2-service-line-summary.csv",
		csv: SERVICE_LINES_CSV,
		enabled: ["Range bars", "Error bars"],
		clicks: [
			{
				button: "Violin / box plot",
				intervals: [
					["Interval 1 · Box", "los_q1", "los_q3"],
					["Interval 2 · Whiskers", "los_min", "los_max"],
				],
			},
			{ button: "Dumbbell chart", intervals: [["Interval 1", "wait_2019", "wait_2024"]] },
			{ button: "Error bars", intervals: [["Interval 1", "ci_low", "ci_high"]] },
			{ button: "Range bars", intervals: [["Interval 1", "rate_low", "rate_high"]] },
		],
	},
	{
		name: "3-daily-prices.csv",
		csv: DAILY_PRICES_CSV,
		enabled: ["Candlestick chart"],
		clicks: [
			{
				button: "Candlestick chart",
				intervals: [
					["Interval 1 · Box", "open", "close"],
					["Interval 2 · Whiskers", "low", "high"],
				],
			},
		],
	},
	{
		name: "4-yearly-projection.csv",
		csv: YEARLY_PROJECTION_CSV,
		enabled: ["Error bars", "Line with band"],
		clicks: [
			{
				button: "Violin / box plot",
				intervals: [
					["Interval 1 · Box", "p25", "p75"],
					["Interval 2 · Whiskers", "p10", "p90"],
				],
			},
			{
				button: "Error bars",
				intervals: [
					["Interval 1 · Thick bar", "p25", "p75"],
					["Interval 2 · Thin bar", "p10", "p90"],
				],
			},
			{
				button: "Line with band",
				intervals: [
					["Interval 1 · Inner band", "p25", "p75"],
					["Interval 2 · Outer band", "p10", "p90"],
				],
			},
		],
	},
]

/** The out-of-order copies: each behaves exactly like its clean file. */
const OUT_OF_ORDER: Array<[name: string, csv: string, like: string]> = [
	["5-service-line-summary-out-of-order.csv", SERVICE_LINES_OUT_OF_ORDER_CSV, "2-service-line-summary.csv"],
	["6-daily-prices-out-of-order.csv", DAILY_PRICES_OUT_OF_ORDER_CSV, "3-daily-prices.csv"],
	["7-yearly-projection-out-of-order.csv", YEARLY_PROJECTION_OUT_OF_ORDER_CSV, "4-yearly-projection.csv"],
]

/** What's left when a part can't be used, and what the values alone find. */
const PARTS_AND_VALUES: SummaryFile[] = [
	{
		name: "8-daily-prices-close-pending.csv",
		csv: DAILY_PRICES_CLOSE_PENDING_CSV,
		enabled: ["Range bars"],
		clicks: [{ button: "Range bars", intervals: [["Interval 1", "low", "high"]] }],
	},
	{
		name: "9-site-forecasts-two-centers.csv",
		csv: SITE_FORECASTS_TWO_CENTERS_CSV,
		enabled: ["Range bars"],
		clicks: [{ button: "Range bars", intervals: [["Interval 1", "lower", "upper"]] }],
	},
	{
		name: "10-service-lines-unnamed.csv",
		csv: SERVICE_LINES_UNNAMED_CSV,
		enabled: ["Error bars"],
		clicks: [{ button: "Error bars", intervals: [["Interval 1", "banda_inf", "banda_sup"]] }],
	},
	{
		name: "11-daily-prices-unnamed.csv",
		csv: DAILY_PRICES_UNNAMED_CSV,
		enabled: ["Candlestick chart"],
		clicks: [
			{
				button: "Candlestick chart",
				intervals: [
					["Interval 1 · Box", "apertura", "cierre"],
					["Interval 2 · Whiskers", "minimo", "maximo"],
				],
			},
		],
	},
]

const FILES: SummaryFile[] = [
	...CLEAN_FILES,
	...OUT_OF_ORDER.flatMap(([name, csv, like]) => {
		const clean = CLEAN_FILES.find((f) => f.name === like)
		return clean ? [{ ...clean, name, csv }] : []
	}),
	...PARTS_AND_VALUES,
]

const results: ScaffoldResult[] = []

test.beforeAll(() => {
	mkdirSync(SCREENSHOT_DIR, { recursive: true })
})

test.afterAll(() => {
	writeFileSync(
		path.join(SCREENSHOT_DIR, "index.html"),
		buildIndexHtml("Autogen on summarised data (interval readings)", results),
		"utf-8"
	)
})

const upload = async (page: Page, name: string, csv: string) => {
	await page.goto("/editor/new", { waitUntil: "domcontentloaded" })
	const input = 'input[type="file"][accept*="csv"]'
	await page.waitForSelector(input, { state: "attached", timeout: 10_000 })
	await page.setInputFiles(input, { name, mimeType: "text/csv", buffer: Buffer.from(csv, "utf-8") })
	await waitForDatasetReady(page)
}

const quickStart = (page: Page, label: string) => page.getByRole("button", { name: label, exact: true }).first()

/** The first autosave of a new visual (800 ms after the last change) moves
 *  `/editor/new` to `/editor/<id>`, and that route change mounts the editor
 *  afresh: an options panel opened before it closes again. Read the panel
 *  only once the move has landed, or the read races it. */
const waitForFirstSave = (page: Page) => page.waitForURL((url) => /^\/editor\/(?!new$)[^/]+$/.test(url.pathname))

/** The Interval panel's pairs as headed and picked, in slot order. */
const intervalGroups = async (page: Page): Promise<Array<[string, string, string]>> => {
	const encodings = page.locator("#aside-section-encodings")
	const toggle = encodings.getByRole("button", { name: "Toggle options for Interval" })
	if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click()
	const groups = encodings.locator('[role="group"]').filter({ has: page.locator(".vc-group-header", { hasText: /^Interval \d/ }) })
	await expect(groups.first()).toBeVisible()
	const out: Array<[string, string, string]> = []
	for (let i = 0; i < (await groups.count()); i++) {
		const g = groups.nth(i)
		out.push([
			((await g.locator(".vc-group-header").first().textContent()) ?? "").trim(),
			await g.getByLabel("From", { exact: true }).inputValue(),
			await g.getByLabel("To", { exact: true }).inputValue(),
		])
	}
	return out
}

for (const file of FILES) {
	test.describe(`autogen intervals · ${file.name}`, () => {
		test("only the interval-only buttons that fit are enabled", async ({ page }) => {
			await upload(page, file.name, file.csv)
			for (const label of INTERVAL_ONLY) {
				const disabled = (await quickStart(page, label).getAttribute("aria-disabled")) === "true"
				expect(disabled, `${file.name} → ${label}`).toBe(!file.enabled.includes(label))
			}
		})

		for (const click of file.clicks) {
			test(click.button, async ({ page }, info) => {
				const consoleErrors: string[] = []
				page.on("console", (msg) => {
					if (msg.type() !== "error") return
					const text = msg.text()
					if (!isIgnorableConsoleError(text)) consoleErrors.push(text)
				})
				const screenshotPath = path.join(
					info.project.name,
					slug(file.name.replace(/\.csv$/, "")),
					`${slug(click.button)}.png`
				)
				const fullScreenshotPath = path.join(SCREENSHOT_DIR, screenshotPath)
				mkdirSync(path.dirname(fullScreenshotPath), { recursive: true })

				await upload(page, file.name, file.csv)
				await quickStart(page, click.button).click()
				await waitForFirstSave(page)
				await page.waitForTimeout(600)
				await page.screenshot({ path: fullScreenshotPath, fullPage: false })
				const issues = await collectIssues(page)
				results.push({
					dataset: file.name,
					chartType: click.button,
					screenshotPath,
					skipped: false,
					issues,
					consoleErrors,
				})

				expect(await intervalGroups(page), "the pairs, in their slots, with their roles").toEqual(
					click.intervals
				)
				expect(consoleErrors, "no console errors during render").toEqual([])
				expect(
					blockingIssues(issues),
					`layout issues for ${file.name} / ${click.button} — see ${SCREENSHOT_DIR}/index.html`
				).toEqual([])
			})
		}
	})
}
