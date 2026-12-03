/* eslint-disable @vc/use-wrapped-json-functions -- parsing server responses and published pages in the test process, not app data */
/** "Each visualization keeps its own list of data versions" in SERVER MODE,
 *  with real published links (APPLICATION.md §2.4, §14 "Export & embed":
 *  "On **Publish**…", "Publishing and republishing.", §14 "Trash").
 *
 *  Each test starts its own self-host server (`server/dist/main.js`, the six
 *  required env vars, no auth mode, listening on 127.0.0.1 only) over fresh
 *  temp directories, plus a dumb static server over its publish directory —
 *  the public side of the 0016 contract. The app under test is the BUILD the
 *  self-host server serves from `dist/`, not Vite: run `pnpm build` after
 *  changing `src/`. Both servers take OS-assigned free ports, so this spec
 *  never touches the harness's Vite port; everything is stopped and the temp
 *  directories removed when the test ends. Without the build artifacts the
 *  whole file skips (like `published-embed.spec.ts`). Run alone with
 *  `pnpm playwright test e2e/per-visual-data-server.spec.ts` (the default
 *  config still starts or reuses its Vite server, which this spec ignores).
 *
 *  Server mode differs from the browser-local specs in what "stored" means:
 *  saves go over HTTP, so what the server holds is read back from its API
 *  (never from localStorage), there is no seeded example library, and data
 *  set bodies load lazily. A full reload (and, in 1, a second browser with
 *  nothing cached) proves the state came back from the server.
 *
 *  1. Isolation survives the server: a copy's own version, then its removal.
 *  2. A "latest" published link follows the chart's own data only.
 *  3. A pin is respected through an accepted offer; the mismatch is stated
 *     in the Publish tab, the header and the library; moving the pin keeps
 *     the URLs.
 *  4. Latest → pinned on a published link keeps the link.
 *  5. Empty trash with its data set checked, in server mode. */

import { spawn, type ChildProcess } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { extname, join, normalize, sep } from "node:path"
import { fileURLToPath } from "node:url"

import { test as base, expect, type Browser, type Locator, type Page } from "@playwright/test"

import {
	A_LABELS,
	B_LABELS,
	C_LABELS,
	FILE_A,
	FILE_B,
	FILE_C,
	badge,
	csv,
	encodings,
	expectChartDraws,
	expectVersionList,
	goToDataTab,
	goToLibrary,
	libraryCard,
	note,
	offerDialog,
	offerItem,
	offerRow,
	openFromLibrary,
	removeVersion,
	trackErrors,
	uploadAsVersion,
	type CsvFile,
	type StoredVisual,
} from "./perVisualDataHelpers"

// ---------------------------------------------------------------------------
// Build artifacts
// ---------------------------------------------------------------------------

const repoRoot = fileURLToPath(new URL("..", import.meta.url))
const serverMain = join(repoRoot, "server", "dist", "main.js")
const appIndex = join(repoRoot, "dist", "index.html")
const runtimeTemplate = join(repoRoot, "dist", "embed-runtime.html")
const buildMissing = !existsSync(serverMain) || !existsSync(appIndex) || !existsSync(runtimeTemplate)
const SKIP_REASON =
	"needs build artifacts — run `pnpm build` first (dist/index.html, dist/embed-runtime.html, server/dist/main.js)"

/** The newest file under `dir` (mtime), to tell a build older than its
 *  sources. Cheap: src/ is a few thousand files. */
const newestMtime = (dir: string): number => {
	let newest = 0
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name)
		const mtime = entry.isDirectory() ? newestMtime(path) : statSync(path).mtimeMs
		if (mtime > newest) newest = mtime
	}
	return newest
}

// ---------------------------------------------------------------------------
// The servers
// ---------------------------------------------------------------------------

const HOST = "127.0.0.1"

/** The dumb static server over the publish dir — the stand-in for
 *  `python3 -m http.server` in the 0016 contract. no-cache, as README asks. */
const serveStatic = (dir: string): Promise<{ server: Server; port: number }> =>
	new Promise((resolve, reject) => {
		const types: Record<string, string> = {
			".html": "text/html; charset=utf-8",
			".png": "image/png",
			".svg": "image/svg+xml",
			".js": "text/javascript; charset=utf-8",
			".css": "text/css; charset=utf-8",
			".xml": "application/xml",
		}
		const server = createServer((req, res) => {
			const path = normalize(join(dir, decodeURIComponent((req.url ?? "/").split("?")[0])))
			if (!path.startsWith(dir + sep) || !existsSync(path) || !statSync(path).isFile()) {
				res.writeHead(404)
				res.end()
				return
			}
			res.writeHead(200, {
				"content-type": types[extname(path)] ?? "application/octet-stream",
				"cache-control": "no-cache",
			})
			res.end(readFileSync(path))
		})
		server.on("error", reject)
		server.listen(0, HOST, () => {
			resolve({ server, port: (server.address() as AddressInfo).port })
		})
	})

/** An OS-assigned free port (the vis server's config wants a number). */
const freePort = (): Promise<number> =>
	new Promise((resolve, reject) => {
		const probe = createServer()
		probe.on("error", reject)
		probe.listen(0, HOST, () => {
			const port = (probe.address() as AddressInfo).port
			probe.close(() => resolve(port))
		})
	})

const SERVER_READY_MS = 20_000

/** Servers this worker started and hasn't stopped: killed if the worker
 *  exits before a fixture's teardown ran, so no run leaves one behind. */
const liveServers = new Set<ChildProcess>()
process.once("exit", () => {
	for (const child of liveServers) child.kill("SIGKILL")
})

type Dirs = { db: string; data: string; publish: string }

const startVisServer = (dirs: Dirs, publishBaseUrl: string, log: { text: string }) =>
	freePort().then(
		(port) =>
			new Promise<{ child: ChildProcess; port: number }>((resolve, reject) => {
				const child = spawn(process.execPath, [serverMain], {
					cwd: repoRoot,
					env: {
						...process.env,
						VIS_BASE_URL: `http://${HOST}:${port}`,
						VIS_DB_DIR: dirs.db,
						VIS_DATA_DIR: dirs.data,
						VIS_PORT: String(port),
						VIS_PUBLISH_DIR: dirs.publish,
						VIS_PUBLISH_BASE_URL: publishBaseUrl,
						VIS_HOST: HOST,
						// No auth mode: nobody is identified.
						VIS_AUTH_MODE: "",
					},
					stdio: ["ignore", "pipe", "pipe"],
				})
				liveServers.add(child)
				child.once("exit", () => liveServers.delete(child))
				const collect = (chunk: Buffer) => {
					log.text += chunk.toString()
				}
				child.stdout?.on("data", collect)
				child.stderr?.on("data", collect)
				let settled = false
				const fail = (error: Error) => {
					if (settled) return
					settled = true
					reject(error)
				}
				child.on("error", fail)
				child.once("exit", (code) => fail(new Error(`server exited early (${code}): ${log.text}`)))
				// Ready = answering /alive, not a log line's wording.
				const deadline = Date.now() + SERVER_READY_MS
				const poll = async () => {
					if (settled) return
					try {
						if ((await fetch(`http://${HOST}:${port}/alive`)).ok) {
							settled = true
							resolve({ child, port })
							return
						}
					} catch {
						// Not listening yet.
					}
					if (Date.now() > deadline) {
						child.kill("SIGKILL")
						fail(new Error(`server not answering on port ${port} after ${SERVER_READY_MS} ms: ${log.text}`))
						return
					}
					setTimeout(() => void poll(), 100)
				}
				void poll()
			})
	)

/** SIGTERM (the server drains for up to 10 s), then SIGKILL. */
const stopVisServer = (child: ChildProcess): Promise<void> =>
	new Promise((resolve) => {
		child.removeAllListeners("exit")
		if (child.exitCode !== null || child.signalCode !== null) {
			liveServers.delete(child)
			resolve()
			return
		}
		const timer = setTimeout(() => child.kill("SIGKILL"), 12_000)
		child.once("exit", () => {
			clearTimeout(timer)
			liveServers.delete(child)
			resolve()
		})
		child.kill("SIGTERM")
	})

type VisServer = {
	/** The app, served by the self-host server (server mode). */
	appUrl: string
	/** VIS_PUBLISH_BASE_URL: the static server over the publish dir. */
	publishBaseUrl: string
	publishDir: string
	/** GET `/api/<path>` as JSON. */
	api: <T>(path: string) => Promise<T>
}

const test = base.extend<{ vis: VisServer }>({
	// The fixture's hand-over callback is conventionally named `use`, which
	// the React hooks lint rule mistakes for the React hook of that name
	// (as in e2e/sweep/harness.ts): here it is `provide`.
	// eslint-disable-next-line no-empty-pattern -- Playwright reads the fixture's dependencies from this pattern
	vis: async ({}, provide, testInfo) => {
		const root = mkdtempSync(join(tmpdir(), "vis-e2e-pvd-server-"))
		const dirs: Dirs = { db: join(root, "db"), data: join(root, "data"), publish: join(root, "publish") }
		for (const dir of Object.values(dirs)) mkdirSync(dir)
		const log = { text: "" }
		let statics: { server: Server; port: number } | null = null
		let child: ChildProcess | null = null
		try {
			statics = await serveStatic(dirs.publish)
			const publishBaseUrl = `http://${HOST}:${statics.port}`
			const started = await startVisServer(dirs, publishBaseUrl, log)
			child = started.child
			const appUrl = `http://${HOST}:${started.port}`
			const config = (await (await fetch(`${appUrl}/api/config`)).json()) as { v: number; baseUrl: string }
			expect(config, "the boot probe's shape (server mode)").toEqual({ v: 1, baseUrl: appUrl })
			await provide({
				appUrl,
				publishBaseUrl,
				publishDir: dirs.publish,
				api: async <T>(path: string): Promise<T> => {
					const response = await fetch(`${appUrl}/api/${path}`)
					if (!response.ok) throw new Error(`GET /api/${path}: ${response.status}`)
					return (await response.json()) as T
				},
			})
		} finally {
			if (child) await stopVisServer(child)
			if (statics) {
				statics.server.closeAllConnections()
				await new Promise<void>((resolve) => statics!.server.close(() => resolve()))
			}
			if (testInfo.status !== testInfo.expectedStatus) {
				await testInfo.attach("vis-server.log", { body: log.text, contentType: "text/plain" })
			}
			rmSync(root, { recursive: true, force: true })
		}
	},
	// Relative navigation (`page.goto("/editor/new")`) goes to THIS test's
	// server, so the shared UI helpers work unchanged.
	baseURL: async ({ vis }, provide) => {
		await provide(vis.appUrl)
	},
})

// The list reporter doesn't print a skip's reason, so say it once here too.
if (buildMissing) console.warn(`[per-visual-data-server] all tests skipped: ${SKIP_REASON}`)
test.skip(buildMissing, SKIP_REASON)

test.beforeAll(() => {
	if (buildMissing) return
	const built = statSync(appIndex).mtimeMs
	const sources = newestMtime(join(repoRoot, "src"))
	if (sources > built) {
		console.warn(
			`[per-visual-data-server] dist/ is OLDER than src/ (built ${new Date(built).toISOString()}, newest source ${new Date(sources).toISOString()}): this spec tests the build, so run \`pnpm build\` first.`
		)
	}
})

// ---------------------------------------------------------------------------
// What the server holds
// ---------------------------------------------------------------------------

type ServerVisual = StoredVisual & { deletedAt?: number | null }

type ServerLink = {
	id: string
	visualId: string
	versionId: string | null
	publishId?: string
	publishedAt?: number
	publishedVersionId?: string | null
	publishedUrls?: { full?: string; chart?: string; legend?: string; image?: string; vector?: string }
}

const serverVisuals = (vis: VisServer) => vis.api<ServerVisual[]>("visuals?thumbnails=0")

/** The live (not trashed) server visual named `name`. */
const serverVisual = async (vis: VisServer, name: string): Promise<ServerVisual | undefined> =>
	(await serverVisuals(vis)).find((v) => v.name === name && !v.deletedAt)

/** Polls the server until its visual named `name` passes `check`; resolves
 *  to it. */
const waitForServer = async (
	vis: VisServer,
	name: string,
	check: (v: ServerVisual | undefined) => boolean,
	what: string
): Promise<ServerVisual> => {
	let last: ServerVisual | undefined
	await expect
		.poll(
			async () => {
				last = await serverVisual(vis, name)
				return check(last)
			},
			{ message: `the server should hold ${what} for "${name}"`, timeout: 30_000 }
		)
		.toBe(true)
	return last!
}

const listLength = (n: number) => (v: ServerVisual | undefined) =>
	v !== undefined && (v.dataVersionIds?.length ?? 0) === n

/** The visual's PUBLISHED links on the server (a publish record with urls). */
const serverLinks = async (vis: VisServer, visualId: string): Promise<ServerLink[]> =>
	Object.values(await vis.api<Record<string, ServerLink>>("embed-instances")).filter(
		(l) => l.visualId === visualId && l.publishId !== undefined && l.publishedUrls !== undefined
	)

/** The visual's one published link, once the server holds it with
 *  `check` true. */
const waitForLink = async (
	vis: VisServer,
	visualId: string,
	check: (l: ServerLink) => boolean,
	what: string
): Promise<ServerLink> => {
	let last: ServerLink[] = []
	await expect
		.poll(
			async () => {
				last = await serverLinks(vis, visualId)
				return last.length === 1 && check(last[0])
			},
			{ message: `the server should hold ${what}`, timeout: 90_000 }
		)
		.toBe(true)
	return last[0]
}

const serverDataTrash = async (vis: VisServer): Promise<string[]> => {
	const folders = await vis.api<{ id: string; datasetIds?: string[] }[]>("folders")
	return folders.find((f) => f.id === "data-trash")?.datasetIds ?? []
}

// ---------------------------------------------------------------------------
// What a published page holds
// ---------------------------------------------------------------------------

type EmbedDocument = {
	v: number
	part: string
	payload: { dataset: { versions: { rows: Record<string, unknown>[] }[] } }
}

/** The published page at `url`, as served by the static server, and the
 *  fruit values its frozen payload draws. */
const publishedPage = async (url: string): Promise<{ html: string; fruits: string[] }> => {
	const response = await fetch(url)
	expect(response.status, `GET ${url}`).toBe(200)
	const html = await response.text()
	const match = /<script type="application\/json" id="embed-payload">([\s\S]*?)<\/script>/.exec(html)
	if (!match) throw new Error(`no embed payload in the page at ${url}`)
	const doc = JSON.parse(match[1]) as EmbedDocument
	const fruits = doc.payload.dataset.versions.flatMap((v) => v.rows.map((r) => String(r.fruit)))
	return { html, fruits }
}

/** The published page draws exactly `labels`. */
const expectPublishedShows = async (url: string, labels: string[], why: string) => {
	const { fruits } = await publishedPage(url)
	expect([...fruits].sort(), `the published page at ${url} ${why}`).toEqual([...labels].sort())
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** The picture at `url` answers, and is what it says it is. Resolves to
 *  its bytes. */
const fetchPicture = async (url: string, kind: "png" | "svg"): Promise<Buffer> => {
	await expect
		.poll(async () => (await fetch(url)).status, { message: `GET ${url}`, timeout: 60_000 })
		.toBe(200)
	const bytes = Buffer.from(await (await fetch(url)).arrayBuffer())
	if (kind === "png") {
		expect(bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE), `${url} is a PNG`).toBe(true)
	} else {
		expect(bytes.toString("utf8"), `${url} is an SVG document`).toMatch(/<svg[\s>]/)
	}
	return bytes
}

/** The SVG picture names every label of `shown` and none of `hidden`, when
 *  it carries its text as text. Returns false (and notes it) when the
 *  picture carries no readable labels at all. */
const svgPictureShows = (svg: string, shown: string[], hidden: string[], what: string): boolean => {
	const readable = [...shown, ...hidden].some((label) => svg.includes(`>${label}<`))
	if (!readable) {
		note("svg picture", `${what}: the SVG carries no label as text; its content was not compared`)
		return false
	}
	for (const label of shown) expect(svg, `${what}: the SVG picture shows ${label}`).toContain(`>${label}<`)
	for (const label of hidden) expect(svg, `${what}: the SVG picture doesn't show ${label}`).not.toContain(`>${label}<`)
	return true
}

/** The published page, loaded in a browser tab of its own, draws `shown`
 *  and none of `hidden` (the embed's own render of its frozen payload). */
const expectPublishedRenders = async (page: Page, url: string, shown: string[], hidden: string[]) => {
	const tab = await page.context().newPage()
	try {
		await tab.goto(url)
		for (const label of shown) {
			await expect(tab.locator("svg text", { hasText: label }).first()).toBeVisible({ timeout: 30_000 })
		}
		for (const label of hidden) {
			await expect(tab.locator("svg text", { hasText: label })).toHaveCount(0)
		}
	} finally {
		await tab.close()
	}
}

// ---------------------------------------------------------------------------
// The editor and library, server mode
// ---------------------------------------------------------------------------

/** A new visual made from `file` (fruit on X, count as length), named
 *  `name`; resolves once the SERVER holds it, to its id. */
const makeServerVisual = async (
	page: Page,
	vis: VisServer,
	name: string,
	file: CsvFile,
	labels: string[]
): Promise<string> => {
	await page.goto("/editor/new", { waitUntil: "domcontentloaded" })
	const fileInput = page.locator('input[type="file"][accept*="csv"]')
	await fileInput.waitFor({ state: "attached", timeout: 30_000 })
	await fileInput.setInputFiles(file)
	const enc = encodings(page)
	await enc.getByLabel("X position", { exact: true }).selectOption("fruit")
	await enc.getByLabel("Length", { exact: true }).selectOption("count")
	await expectChartDraws(page, labels, [])
	await page.getByLabel("Visualization title").fill(name)
	await expect(page).toHaveURL(/\/editor\/vs-/, { timeout: 30_000 })
	const saved = await waitForServer(vis, name, (v) => Boolean(v?.datasetId), "the new visual and its data set")
	await expect(page).toHaveURL(new RegExp(`/editor/${saved.id}$`))
	await expect(badge(page)).toContainText("v1 of 1")
	return saved.id
}

/** Duplicate `name` in the library; resolves once the server holds the
 *  copy, to its id. */
const duplicateOnServer = async (page: Page, vis: VisServer, name: string): Promise<string> => {
	await goToLibrary(page)
	const card = libraryCard(page, name)
	await expect(card).toHaveCount(1)
	await card.hover()
	await card.getByRole("button", { name: `Duplicate ${name}`, exact: true }).click()
	const dialog = page.getByRole("dialog").filter({ hasText: "Duplicate 1 visualization" })
	await dialog.getByRole("button", { name: "Duplicate", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	const copyName = `${name} (copy)`
	await expect(libraryCard(page, copyName)).toHaveCount(1)
	return (await waitForServer(vis, copyName, (v) => v !== undefined, "the duplicate")).id
}

const declineOffer = async (page: Page, names: string[]) => {
	await expect(offerDialog(page)).toBeVisible()
	for (const name of names) await expect(offerRow(page, name)).not.toBeChecked()
	await offerDialog(page).getByRole("button", { name: "Leave them as they are", exact: true }).click()
	await expect(offerDialog(page)).toHaveCount(0)
}

const acceptOffer = async (page: Page, names: string[]) => {
	await expect(offerDialog(page)).toBeVisible()
	for (const name of names) {
		await expect(offerRow(page, name)).not.toBeChecked()
		await offerRow(page, name).check()
	}
	await offerDialog(page).getByRole("button", { name: "Update checked", exact: true }).click()
	await expect(offerDialog(page)).toHaveCount(0)
}

/** A full reload of the open page: everything comes back from the server. */
const reloadFromServer = async (page: Page) => {
	await page.reload({ waitUntil: "domcontentloaded" })
}

/** `run` in a second browser with nothing cached (no localStorage, no
 *  IndexedDB): what it sees, it got from the server. */
const inFreshBrowser = async (browser: Browser, vis: VisServer, run: (page: Page) => Promise<void>) => {
	const context = await browser.newContext({ baseURL: vis.appUrl, viewport: { width: 1280, height: 800 } })
	try {
		const fresh = await context.newPage()
		const checkErrors = trackErrors(fresh)
		await run(fresh)
		checkErrors()
	} finally {
		await context.close()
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

/** The library in Table view; the Pin state cell of visual `name`'s row
 *  (one row per published link, or one "Not published" row). */
const libraryPinStates = async (page: Page, name: string): Promise<Locator> => {
	await goToLibrary(page)
	const table = page.getByRole("radio", { name: "Table view" })
	if ((await table.getAttribute("aria-checked")) !== "true") await table.click()
	const rows = page.locator("tr").filter({ has: page.getByRole("checkbox", { name: `Select ${name}`, exact: true }) })
	await expect(rows.first()).toBeVisible({ timeout: 30_000 })
	return rows
}

// --- The Publish tab --------------------------------------------------------

const exportDialog = (page: Page) => page.getByRole("dialog", { name: "Export this visualization" })

/** The header's Publish button (the main segment of the split button). */
const headerPublish = (page: Page) => page.locator('button[data-tip="export"]')

const openPublishTab = async (page: Page): Promise<Locator> => {
	await headerPublish(page).click()
	const dialog = exportDialog(page)
	await expect(dialog).toBeVisible()
	await expect(dialog.getByRole("tab", { name: "Publish" })).toHaveAttribute("aria-selected", "true")
	return dialog
}

const closeExport = async (page: Page) => {
	await page.keyboard.press("Escape")
	await expect(exportDialog(page)).toHaveCount(0)
}

/** The Publish tab's state line ("Not published yet" / "Published · …"). */
const stateLine = (dialog: Locator) =>
	dialog.getByRole("status").filter({ hasText: /^(Not published yet|Published)/ })

const openDataSettings = async (dialog: Locator) => {
	const toggle = dialog.getByRole("button", { name: "Data version settings" })
	if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click()
	await expect(toggle).toHaveAttribute("aria-expanded", "true")
}

type LinkUrls = { page: string; svg: string; png: string }

/** The managed link's public URLs as the tab hands them out: the SVG and
 *  PNG picture links (Slides & documents), and the iframe snippet's src and
 *  "Open published page in new tab" (Web page), which must agree. */
const tabUrls = async (dialog: Locator): Promise<LinkUrls> => {
	const destinations = dialog.getByRole("radiogroup", { name: "Link destination" })
	await destinations.getByRole("radio", { name: "Slides & documents" }).click()
	const svg = await dialog.getByLabel("SVG", { exact: true }).inputValue()
	const png = await dialog.getByLabel("PNG", { exact: true }).inputValue()
	await destinations.getByRole("radio", { name: "Web page" }).click()
	const snippet = await dialog.getByLabel("Iframe", { exact: true }).inputValue()
	const src = /src="([^"]+)"/.exec(snippet)?.[1] ?? ""
	const href = (await dialog.getByRole("link", { name: "Open published page in new tab" }).getAttribute("href")) ?? ""
	expect(href, "the snippet and the open link name one page").toBe(src)
	await destinations.getByRole("radio", { name: "Slides & documents" }).click()
	return { page: src, svg, png }
}

/** Press the tab's Publish / Republish (or another button that publishes
 *  the managed link) and wait for the server to hold the publish: a
 *  `publishedAt` past `before`, with `check` true. */
const publishAndWait = async (
	vis: VisServer,
	visualId: string,
	press: () => Promise<void>,
	check: (l: ServerLink) => boolean,
	what: string
): Promise<ServerLink> => {
	const before = (await serverLinks(vis, visualId))[0]?.publishedAt ?? 0
	await press()
	return waitForLink(vis, visualId, (l) => (l.publishedAt ?? 0) > before && check(l), what)
}

/** The tab is idle again (its button reads Republish, enabled). */
const expectTabIdle = async (dialog: Locator) => {
	await expect(dialog.getByRole("button", { name: "Republish", exact: true })).toBeEnabled({ timeout: 90_000 })
}

/** "Dec 3" — the short date the Publish tab names a version by. */
const SHORT_DATE = String.raw`[A-Z][a-z]{2} \d{1,2}`
/** "Dec 3, 7:16 AM" — when a link was last published. */
const PUBLISHED_AT = String.raw`[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s?[AP]M`

// ---------------------------------------------------------------------------

test.describe("per-visual data, server mode", () => {
	test("1. isolation survives the server: a copy's own version, then its removal", async ({
		page,
		vis,
		browser,
	}) => {
		test.setTimeout(300_000)
		const checkErrors = trackErrors(page)
		const ORIG = "Server isolation"
		const COPY = `${ORIG} (copy)`
		let origId = ""
		let copyId = ""
		let aId = ""
		let bId = ""

		await test.step("original on A (saved over HTTP), duplicated in the library", async () => {
			origId = await makeServerVisual(page, vis, ORIG, FILE_A, A_LABELS)
			copyId = await duplicateOnServer(page, vis, ORIG)
			expect(copyId).not.toBe(origId)
		})

		await test.step("B into the copy as a new version, offer declined", async () => {
			await openFromLibrary(page, COPY, copyId)
			await expect(badge(page)).toContainText("v1 of 1")
			await uploadAsVersion(page, FILE_B)
			await declineOffer(page, [ORIG])
			await expect(badge(page)).toContainText("v2 of 2 · latest")
			await expectChartDraws(page, B_LABELS, A_LABELS)
			const copy = await waitForServer(vis, COPY, listLength(2), "the copy's A, B")
			;[aId, bId] = copy.dataVersionIds!
			const orig = (await serverVisual(vis, ORIG))!
			note(
				"server after B into the copy",
				`copy dataVersionIds=${JSON.stringify(copy.dataVersionIds)} dataVersionId=${JSON.stringify(copy.dataVersionId)}; original dataVersionIds=${JSON.stringify(orig.dataVersionIds)} dataVersionId=${JSON.stringify(orig.dataVersionId)}`
			)
			expect(orig.datasetId).toBe(copy.datasetId)
			expect(orig.dataVersionIds ?? [aId], "the original holds only A").toEqual([aId])
		})

		await test.step("after a full reload: the copy holds A, B and draws B", async () => {
			await reloadFromServer(page)
			await expect(page).toHaveURL(new RegExp(`/editor/${copyId}$`))
			await expect(badge(page)).toContainText("v2 of 2 · latest", { timeout: 30_000 })
			await expectChartDraws(page, B_LABELS, A_LABELS)
			await expectVersionList(page, ["harvest-a.csv", "harvest-b.csv"])
		})

		await test.step("…and the original holds only A and draws A", async () => {
			await openFromLibrary(page, ORIG, origId)
			await expect(badge(page)).toContainText("v1 of 1")
			await expectChartDraws(page, A_LABELS, B_LABELS)
			await expectVersionList(page, ["harvest-a.csv"])
		})

		await test.step("a second browser with nothing cached sees the same", async () => {
			await inFreshBrowser(browser, vis, async (fresh) => {
				await fresh.goto(`/editor/${copyId}`, { waitUntil: "domcontentloaded" })
				await expect(badge(fresh)).toContainText("v2 of 2 · latest", { timeout: 30_000 })
				await expectChartDraws(fresh, B_LABELS, A_LABELS)
				await fresh.goto(`/editor/${origId}`, { waitUntil: "domcontentloaded" })
				await expect(badge(fresh)).toContainText("v1 of 1", { timeout: 30_000 })
				await expectChartDraws(fresh, A_LABELS, B_LABELS)
			})
		})

		await test.step("B off the copy (the entry drawn): the copy lands on A", async () => {
			await openFromLibrary(page, COPY, copyId)
			await expect(badge(page)).toContainText("v2 of 2 · latest")
			expect(await removeVersion(page, 2)).toBe(
				"Remove “harvest-b.csv” (2 of 2) from this visualization? It is the version shown; the visualization will show “harvest-a.csv” (1 of 2) instead. Other visualizations are not affected, and the data stays in the data library."
			)
			await expect(badge(page)).toContainText("v1 of 1")
			await expectChartDraws(page, A_LABELS, B_LABELS)
			const copy = await waitForServer(vis, COPY, listLength(1), "the copy's list without B")
			expect(copy.dataVersionIds).toEqual([aId])
		})

		await test.step("after a full reload: B is gone from the copy's list", async () => {
			await reloadFromServer(page)
			await expect(badge(page)).toContainText("v1 of 1", { timeout: 30_000 })
			await expectVersionList(page, ["harvest-a.csv"])
			await expectChartDraws(page, A_LABELS, B_LABELS)
		})

		await test.step("the Data tab still lists B for the data set, marked unused", async () => {
			await goToDataTab(page)
			const rows = railVersionRows(page, "harvest-a")
			await expect(rows).toHaveCount(2, { timeout: 30_000 })
			await expect(rows.nth(0)).toHaveText("v1 · harvest-a.csv")
			await expect(rows.nth(1)).toHaveText("v2 · harvest-b.csv · unused")
			await expect(page.getByTestId("data-folder-tree").locator(`[data-version-row="${bId}"]`)).toHaveCount(1)
		})

		checkErrors()
	})

	test("2. a published “latest” link follows the chart's own data only", async ({ page, vis, browser }) => {
		test.setTimeout(360_000)
		const checkErrors = trackErrors(page)
		const ORIG = "Server latest"
		const COPY = `${ORIG} (copy)`
		let origId = ""
		let copyId = ""
		let urls: LinkUrls = { page: "", svg: "", png: "" }
		let link: ServerLink | null = null

		await test.step("original on A, and its duplicate", async () => {
			origId = await makeServerVisual(page, vis, ORIG, FILE_A, A_LABELS)
			copyId = await duplicateOnServer(page, vis, ORIG)
		})

		await test.step("Publish the original (default: Latest at publish)", async () => {
			await openFromLibrary(page, ORIG, origId)
			const dialog = await openPublishTab(page)
			await expect(stateLine(dialog)).toHaveText("Not published yet")
			await openDataSettings(dialog)
			await expect(dialog.getByRole("radio", { name: /^Latest at publish/ })).toBeChecked()
			link = await publishAndWait(
				vis,
				origId,
				() => dialog.getByRole("button", { name: "Publish", exact: true }).click(),
				(l) => l.versionId === null,
				"the original's first publish, set to latest"
			)
			await expectTabIdle(dialog)
			await expect(stateLine(dialog)).toHaveText(new RegExp(`^Published · latest data · ${PUBLISHED_AT}$`))
			urls = await tabUrls(dialog)
			note("published urls", JSON.stringify(urls))
			expect(urls.page).toBe(`${vis.publishBaseUrl}/embeds/${link.publishId}/index.html`)
			expect(urls.png).toBe(`${vis.publishBaseUrl}/embeds/${link.publishId}/image.png`)
			expect(urls.svg).toBe(`${vis.publishBaseUrl}/embeds/${link.publishId}/image.svg`)
			expect(link.publishedUrls?.full).toBe(urls.page)
			await closeExport(page)
		})

		await test.step("the page and both pictures answer; the page shows A", async () => {
			await expectPublishedShows(urls.page, A_LABELS, "shows A after the first publish")
			await fetchPicture(urls.png, "png")
			const svg = (await fetchPicture(urls.svg, "svg")).toString("utf8")
			svgPictureShows(svg, A_LABELS, [...B_LABELS, ...C_LABELS], "after the first publish")
			await expectPublishedRenders(page, urls.page, A_LABELS, C_LABELS)
		})

		await test.step("C into the COPY only (offer declined); nothing republished", async () => {
			await openFromLibrary(page, COPY, copyId)
			await uploadAsVersion(page, FILE_C)
			await expect(offerDialog(page)).toBeVisible()
			note("offer row for the published original", await offerItem(page, ORIG).innerText())
			await expect(offerItem(page, ORIG)).toContainText("published · its next republish will show the new data")
			await declineOffer(page, [ORIG])
			await expect(badge(page)).toContainText("v2 of 2 · latest")
			await expectChartDraws(page, C_LABELS, A_LABELS)
			await waitForServer(vis, COPY, listLength(2), "the copy's A, C")
			// The published copy is a frozen snapshot: still A.
			await expectPublishedShows(urls.page, A_LABELS, "still shows A after C reached the copy")
		})

		await test.step("Republish the original from the header's Publish menu: still A, not C", async () => {
			await openFromLibrary(page, ORIG, origId)
			await expect(badge(page)).toContainText("v1 of 1")
			await expectChartDraws(page, A_LABELS, C_LABELS)
			const pagePath = join(vis.publishDir, "embeds", link!.publishId!, "index.html")
			const writtenBefore = statSync(pagePath).mtimeMs
			const republished = await publishAndWait(
				vis,
				origId,
				async () => {
					await page.getByRole("button", { name: "More ways to publish" }).click()
					await page.getByRole("menuitem", { name: /^Republish/ }).click()
				},
				(l) => l.id === link!.id,
				"the header menu's republish"
			)
			await expect(page.getByRole("status").filter({ hasText: /^Republished · / })).toBeVisible({ timeout: 90_000 })
			expect(republished.publishId).toBe(link!.publishId)
			expect(republished.publishedUrls?.full).toBe(urls.page)
			expect(republished.versionId).toBeNull()
			expect(statSync(pagePath).mtimeMs, "the page file was rewritten").toBeGreaterThan(writtenBefore)
			await expectPublishedShows(urls.page, A_LABELS, "shows the original's own latest (A), not the copy's C")
			const svg = (await fetchPicture(urls.svg, "svg")).toString("utf8")
			svgPictureShows(svg, A_LABELS, C_LABELS, "after the header republish")
			await expectPublishedRenders(page, urls.page, A_LABELS, C_LABELS)
		})

		await test.step("the library's Pin state for the original is not “behind”", async () => {
			const expectNotBehind = async (p: Page, where: string) => {
				const rows = await libraryPinStates(p, ORIG)
				await expect(rows).toHaveCount(1)
				note(`original's library row (${where})`, await rows.first().innerText())
				await expect(rows.first()).toContainText("Published · latest")
				await expect(rows.first()).not.toContainText("behind")
				const copyRows = await libraryPinStates(p, COPY)
				await expect(copyRows.first()).toContainText("Not published")
			}
			await expectNotBehind(page, "this session")
			await inFreshBrowser(browser, vis, async (fresh) => {
				await fresh.goto("/", { waitUntil: "domcontentloaded" })
				await expectNotBehind(fresh, "a fresh browser")
			})
		})

		checkErrors()
	})

	test("3. a pin is respected through an accepted offer, and the mismatch is stated", async ({
		page,
		vis,
		browser,
	}) => {
		test.setTimeout(420_000)
		const checkErrors = trackErrors(page)
		const PINNED = "Server pinned"
		const OTHER = `${PINNED} (copy)`
		let pinnedId = ""
		let otherId = ""
		let aId = ""
		let bId = ""
		let urls: LinkUrls = { page: "", svg: "", png: "" }
		let link: ServerLink | null = null
		let pngOfA: Buffer = Buffer.alloc(0)

		await test.step("a visual on A and its duplicate", async () => {
			pinnedId = await makeServerVisual(page, vis, PINNED, FILE_A, A_LABELS)
			otherId = await duplicateOnServer(page, vis, PINNED)
		})

		await test.step("Publish it PINNED to its current version (A)", async () => {
			await openFromLibrary(page, PINNED, pinnedId)
			const dialog = await openPublishTab(page)
			await expect(stateLine(dialog)).toHaveText("Not published yet")
			await openDataSettings(dialog)
			const pin = dialog.getByRole("radio", { name: new RegExp(`^Pin to current version \\(v1, ${SHORT_DATE}, \\d{4}\\)`) })
			await pin.check()
			await expect(pin).toBeChecked()
			// Before the first publish the choice is the first publish's.
			await expect(stateLine(dialog)).toHaveText("Not published yet")
			link = await publishAndWait(
				vis,
				pinnedId,
				() => dialog.getByRole("button", { name: "Publish", exact: true }).click(),
				(l) => l.versionId !== null,
				"the pinned publish"
			)
			await expectTabIdle(dialog)
			aId = link.versionId!
			await expect(stateLine(dialog)).toHaveText(
				new RegExp(`^Published · pinned to v1, ${SHORT_DATE} · ${PUBLISHED_AT}$`)
			)
			urls = await tabUrls(dialog)
			note("pinned link urls", JSON.stringify(urls))
			await closeExport(page)
			await expectPublishedShows(urls.page, A_LABELS, "shows A, its pin")
			pngOfA = await fetchPicture(urls.png, "png")
			const svg = (await fetchPicture(urls.svg, "svg")).toString("utf8")
			svgPictureShows(svg, A_LABELS, B_LABELS, "pinned to A")
		})

		await test.step("B into the other visual, the offer ACCEPTED for the pinned one", async () => {
			await openFromLibrary(page, OTHER, otherId)
			await uploadAsVersion(page, FILE_B)
			await expect(offerDialog(page)).toBeVisible()
			note("offer row for the pinned visual", await offerItem(page, PINNED).innerText())
			await expect(offerItem(page, PINNED)).toContainText("published, pinned: the published copy will not change")
			await acceptOffer(page, [PINNED])
			await expect(badge(page)).toContainText("v2 of 2 · latest")
			await expectChartDraws(page, B_LABELS, A_LABELS)
			const pinned = await waitForServer(vis, PINNED, listLength(2), "the accepted B on the pinned visual")
			bId = pinned.dataVersionIds![1]
			expect(pinned.dataVersionIds![0]).toBe(aId)
			// Accepting never touches the visual's published link.
			const [still] = await serverLinks(vis, pinnedId)
			expect(still.versionId).toBe(aId)
			expect(still.publishedAt).toBe(link!.publishedAt)
		})

		await test.step("the pinned visual's editor draws B; its published page still shows A", async () => {
			await openFromLibrary(page, PINNED, pinnedId)
			await expect(badge(page)).toContainText("v2 of 2 · latest")
			await expectChartDraws(page, B_LABELS, A_LABELS)
			await expectPublishedShows(urls.page, A_LABELS, "still shows A: it is pinned")
			await expectPublishedRenders(page, urls.page, A_LABELS, B_LABELS)
			const svg = (await fetchPicture(urls.svg, "svg")).toString("utf8")
			svgPictureShows(svg, A_LABELS, B_LABELS, "pinned, after the accepted offer")
			expect((await fetchPicture(urls.png, "png")).equals(pngOfA), "the PNG is untouched").toBe(true)
		})

		const pinnedNote = (p: Page) =>
			p.getByRole("button", { name: "Published copy is pinned to v1", exact: true })

		await test.step("the header says the published copy is pinned to v1 (also after a full reload)", async () => {
			await expect(pinnedNote(page)).toBeVisible({ timeout: 30_000 })
			await reloadFromServer(page)
			await expect(badge(page)).toContainText("v2 of 2 · latest", { timeout: 30_000 })
			await expectChartDraws(page, B_LABELS, A_LABELS)
			await expect(pinnedNote(page)).toBeVisible({ timeout: 30_000 })
		})

		/** The pinned link, as the Publish tab shows it while the chart draws B. */
		const expectMismatchStated = async (dialog: Locator) => {
			await expect(dialog.getByRole("tab", { name: "Publish" })).toHaveAttribute("aria-selected", "true")
			await expect(stateLine(dialog)).toHaveText(
				new RegExp(`^Published · pinned to v1, ${SHORT_DATE} · ${PUBLISHED_AT}$`)
			)
			const mismatch = dialog.locator("[data-pin-mismatch]")
			await expect(mismatch).toBeVisible()
			await expect(mismatch.locator("p")).toHaveText(
				"This visualization now draws v2. The published copy still shows v1 because it is pinned."
			)
			await expect(mismatch.getByRole("button", { name: "Keep v1 published", exact: true })).toBeVisible()
			await expect(mismatch.getByRole("button", { name: "Move the pin to v2", exact: true })).toBeVisible()
			// The URLs the tab hands out are the pinned link's.
			expect(await tabUrls(dialog)).toEqual(urls)
		}

		await test.step("the header's Publish button opens the tab on the pinned link, with the note and both buttons", async () => {
			const dialog = await openPublishTab(page)
			await expectMismatchStated(dialog)
			await closeExport(page)
		})

		await test.step("the library's Pin state reads “Published · chart draws v2” (also in a fresh browser)", async () => {
			const rows = await libraryPinStates(page, PINNED)
			await expect(rows).toHaveCount(1)
			note("pinned visual's library row", await rows.first().innerText())
			await expect(rows.first()).toContainText("Published · chart draws v2")
			await inFreshBrowser(browser, vis, async (fresh) => {
				await fresh.goto("/", { waitUntil: "domcontentloaded" })
				const freshRows = await libraryPinStates(fresh, PINNED)
				await expect(freshRows).toHaveCount(1)
				await expect(freshRows.first()).toContainText("Published · chart draws v2")
			})
		})

		await test.step("the header note opens the Publish tab on the same link", async () => {
			await openFromLibrary(page, PINNED, pinnedId)
			await pinnedNote(page).click()
			const dialog = exportDialog(page)
			await expect(dialog).toBeVisible()
			await expectMismatchStated(dialog)
		})

		await test.step("“Move the pin to v2”: the SAME URLs now serve B", async () => {
			const dialog = exportDialog(page)
			const pagePath = join(vis.publishDir, "embeds", link!.publishId!, "index.html")
			const writtenBefore = statSync(pagePath).mtimeMs
			const moved = await publishAndWait(
				vis,
				pinnedId,
				() =>
					dialog
						.locator("[data-pin-mismatch]")
						.getByRole("button", { name: "Move the pin to v2", exact: true })
						.click(),
				(l) => l.versionId === bId,
				"the pin moved to B"
			)
			await expectTabIdle(dialog)
			expect(moved.id).toBe(link!.id)
			expect(moved.publishId).toBe(link!.publishId)
			expect(moved.publishedUrls?.full).toBe(urls.page)
			await expect(stateLine(dialog)).toHaveText(
				new RegExp(`^Published · pinned to v2, ${SHORT_DATE} · ${PUBLISHED_AT}$`)
			)
			await expect(dialog.locator("[data-pin-mismatch]")).toHaveCount(0)
			const after = await tabUrls(dialog)
			expect(after, "same URL strings before and after the move").toEqual(urls)
			expect(statSync(pagePath).mtimeMs, "the page file was rewritten in place").toBeGreaterThan(writtenBefore)
			await expectPublishedShows(urls.page, B_LABELS, "serves B at the same URL after the move")
			// The pictures are replaced at the same URLs (the record is written
			// only after both uploads, so no wait is needed here).
			expect((await fetchPicture(urls.png, "png")).equals(pngOfA), "the PNG was replaced").toBe(false)
			const svg = (await fetchPicture(urls.svg, "svg")).toString("utf8")
			svgPictureShows(svg, B_LABELS, A_LABELS, "after moving the pin")
			await expectPublishedRenders(page, urls.page, B_LABELS, A_LABELS)
			await closeExport(page)
			await expect(page.getByRole("button", { name: /^Published cop(y is|ies are) pinned to/ })).toHaveCount(0)
		})

		await test.step("after a full reload the pin is on v2 and nothing says otherwise", async () => {
			await reloadFromServer(page)
			await expect(badge(page)).toContainText("v2 of 2 · latest", { timeout: 30_000 })
			await expect(page.getByRole("button", { name: /^Published cop(y is|ies are) pinned to/ })).toHaveCount(0)
			const dialog = await openPublishTab(page)
			await expect(stateLine(dialog)).toHaveText(
				new RegExp(`^Published · pinned to v2, ${SHORT_DATE} · ${PUBLISHED_AT}$`)
			)
			await expect(dialog.locator("[data-pin-mismatch]")).toHaveCount(0)
			expect(await tabUrls(dialog)).toEqual(urls)
			await closeExport(page)
			expect(await serverLinks(vis, pinnedId), "still one published link").toHaveLength(1)
		})

		await test.step("the library no longer says the chart draws another version", async () => {
			const rows = await libraryPinStates(page, PINNED)
			await expect(rows).toHaveCount(1)
			await expect(rows.first()).toContainText("Published")
			await expect(rows.first()).not.toContainText("chart draws")
		})

		checkErrors()
	})

	test("4. changing latest → pinned keeps the link and its URLs", async ({ page, vis }) => {
		test.setTimeout(300_000)
		const checkErrors = trackErrors(page)
		const NAME = "Server link setting"
		let id = ""
		let urls: LinkUrls = { page: "", svg: "", png: "" }
		let link: ServerLink | null = null

		await test.step("a visual on A, published set to latest", async () => {
			id = await makeServerVisual(page, vis, NAME, FILE_A, A_LABELS)
			const dialog = await openPublishTab(page)
			link = await publishAndWait(
				vis,
				id,
				() => dialog.getByRole("button", { name: "Publish", exact: true }).click(),
				(l) => l.versionId === null,
				"the first publish, set to latest"
			)
			await expectTabIdle(dialog)
			await expect(stateLine(dialog)).toHaveText(new RegExp(`^Published · latest data · ${PUBLISHED_AT}$`))
			urls = await tabUrls(dialog)
		})

		await test.step("“Pin to current version” is staged: the state line says what Republish will do", async () => {
			const dialog = exportDialog(page)
			await openDataSettings(dialog)
			await expect(dialog.getByRole("radio", { name: /^Latest at publish/ })).toBeChecked()
			await dialog.getByRole("radio", { name: new RegExp(`^Pin to current version \\(v1, ${SHORT_DATE}, \\d{4}\\)`) }).check()
			await expect(stateLine(dialog)).toHaveText(
				new RegExp(`^Published · latest data · Republish to pin it to v1, ${SHORT_DATE}$`)
			)
			// Staged, not applied: the server's link is still set to latest.
			const [still] = await serverLinks(vis, id)
			expect(still.versionId).toBeNull()
		})

		await test.step("Republish: same link, same URLs, now pinned", async () => {
			const dialog = exportDialog(page)
			const pinned = await publishAndWait(
				vis,
				id,
				() => dialog.getByRole("button", { name: "Republish", exact: true }).click(),
				(l) => l.versionId !== null,
				"the link pinned in place"
			)
			await expectTabIdle(dialog)
			expect(pinned.id).toBe(link!.id)
			expect(pinned.publishId).toBe(link!.publishId)
			expect(pinned.publishedUrls).toEqual(link!.publishedUrls)
			const stored = (await serverVisual(vis, NAME))!
			expect(pinned.versionId).toBe(stored.dataVersionIds?.[0] ?? pinned.versionId)
			await expect(stateLine(dialog)).toHaveText(
				new RegExp(`^Published · pinned to v1, ${SHORT_DATE} · ${PUBLISHED_AT}$`)
			)
			// The link's own pin is the version drawn: its radio names it.
			await expect(
				dialog.getByRole("radio", { name: new RegExp(`^Pinned to v1, ${SHORT_DATE}, \\d{4} — republishing keeps this data`) })
			).toBeChecked()
			expect(await tabUrls(dialog), "identical public URLs").toEqual(urls)
			await expectPublishedShows(urls.page, A_LABELS, "shows A, pinned")
			await fetchPicture(urls.png, "png")
			await fetchPicture(urls.svg, "svg")
			await closeExport(page)
		})

		await test.step("reopened, the tab opens on the pinned link (not “Not published yet”)", async () => {
			const dialog = await openPublishTab(page)
			await expect(stateLine(dialog)).toHaveText(
				new RegExp(`^Published · pinned to v1, ${SHORT_DATE} · ${PUBLISHED_AT}$`)
			)
			expect(await tabUrls(dialog)).toEqual(urls)
			await closeExport(page)
		})

		await test.step("…and again after a full reload", async () => {
			await reloadFromServer(page)
			await expect(badge(page)).toContainText("v1 of 1", { timeout: 30_000 })
			const dialog = await openPublishTab(page)
			await expect(stateLine(dialog)).toHaveText(
				new RegExp(`^Published · pinned to v1, ${SHORT_DATE} · ${PUBLISHED_AT}$`)
			)
			expect(await tabUrls(dialog)).toEqual(urls)
			await closeExport(page)
			expect(await serverLinks(vis, id), "still one published link").toHaveLength(1)
		})

		checkErrors()
	})

	test("5. Empty trash with the data set checked, server mode: Data trash, then restored", async ({ page, vis }) => {
		test.setTimeout(240_000)
		const checkErrors = trackErrors(page)
		const NAME = "Server trash solo"
		const DATA = "server-trash-solo"
		let datasetId = ""

		await test.step("a visual on its own data set, trashed from the library", async () => {
			await makeServerVisual(page, vis, NAME, csv(`${DATA}.csv`, "fruit,count\nQuince,5\nRaisin,6\n"), [
				"Quince",
				"Raisin",
			])
			datasetId = (await serverVisual(vis, NAME))!.datasetId!
			// An empty editor, so the editor's draft holds no data set.
			await goToLibrary(page)
			await page.locator('button[data-tip="new-visual"]').click()
			await expect(page).toHaveURL(/\/editor\/new/)
			await expect(page.getByRole("button", { name: "Upload CSV…" })).toBeVisible()
			await goToLibrary(page)
			const card = libraryCard(page, NAME)
			await expect(card).toHaveCount(1)
			await card.hover()
			await card.getByRole("button", { name: `Move ${NAME} to trash`, exact: true }).click()
			await expect(libraryCard(page, NAME)).toHaveCount(0)
			await expect
				.poll(async () => (await serverVisuals(vis)).find((v) => v.name === NAME)?.deletedAt ?? null, {
					message: "the server should hold the visual as trashed",
					timeout: 30_000,
				})
				.not.toBeNull()
		})

		await test.step("Empty trash with “Also move this data set to the Data trash” CHECKED", async () => {
			await page.getByRole("button", { name: /^Open trash, / }).click()
			const trash = page.getByRole("dialog", { name: /^Trash · / })
			await expect(trash).toBeVisible()
			await trash.getByRole("button", { name: "Empty trash…", exact: true }).click()
			const freed = trash.getByTestId("trash-freed-datasets")
			await expect(freed).toContainText("1 data set is used only by the visualization being deleted:")
			await expect(freed).toContainText(DATA)
			const box = freed.getByRole("checkbox", { name: "Also move this data set to the Data trash" })
			await expect(box).not.toBeChecked()
			await box.check()
			await trash.getByRole("button", { name: "Yes, empty the trash", exact: true }).click()
			await expect(trash).toHaveCount(0)
			await expect
				.poll(async () => (await serverVisuals(vis)).some((v) => v.name === NAME), {
					message: "the server should no longer hold the purged visual",
					timeout: 30_000,
				})
				.toBe(false)
			await expect
				.poll(() => serverDataTrash(vis), { message: "the server's Data trash should hold the data set", timeout: 30_000 })
				.toContain(datasetId)
		})

		await test.step("after a full reload: in the Data trash, not the Data tab's list", async () => {
			await reloadFromServer(page)
			await goToDataTab(page)
			await expect(page.getByTestId("data-table")).toBeVisible({ timeout: 30_000 })
			await expect(dataTableRows(page, DATA)).toHaveCount(0)
			await page.getByRole("button", { name: "Open trash, 1 data set" }).click()
			const dataTrash = page.getByRole("dialog", { name: "Trash · 1 data set" })
			await expect(dataTrash).toBeVisible()
			const item = dataTrash.locator("li").filter({ hasText: DATA })
			await expect(item).toHaveCount(1)
			await item.getByRole("button", { name: "Restore", exact: true }).click()
			const emptied = page.getByRole("dialog", { name: "Trash", exact: true })
			await expect(emptied.getByRole("status")).toHaveText(`Restored “${DATA}” to Not in a folder.`)
			await page.keyboard.press("Escape")
			await expect(emptied).toHaveCount(0)
			await expect(dataTableRows(page, DATA)).toHaveCount(1)
			await expect
				.poll(() => serverDataTrash(vis), { message: "the server's Data trash should be empty again", timeout: 30_000 })
				.not.toContain(datasetId)
		})

		await test.step("after another reload it is still back in the Data tab", async () => {
			await reloadFromServer(page)
			await goToDataTab(page)
			await expect(dataTableRows(page, DATA)).toHaveCount(1, { timeout: 30_000 })
			await expect(page.getByRole("button", { name: /^Open trash, 1 data set/ })).toHaveCount(0)
		})

		checkErrors()
	})
})
