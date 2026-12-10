/** Legend sweep: open every sweep chart and every legend-gallery chart in the
 *  editor, in a real browser, and look at the legend beside the chart.
 *
 *  For each chart it saves a screenshot of the chart with its legend, and
 *  measures what a person would notice by eye:
 *    1. outline — a swatch's ring differs from the ring the chart draws on
 *       that part (where the legend doesn't decode the ring itself);
 *    2. clipped — a swatch's ink runs past its box;
 *    3. truncated — a legend label is cut short;
 *    4. overlap — an outside legend covers the plot.
 *  It asserts nothing: the findings are read from the report.
 *
 *  Run:   pnpm exec playwright test -c playwright.sweep.config.ts legends
 *         SWEEP_CHARTS=g-line-shape,line   limit to some charts
 *  Output (LEGEND_SWEEP_OUT, else e2e/screenshots/sweep/legends/):
 *         <chart>.png, <chart>.json, and index.html (a contact sheet). */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { LEGEND_GALLERY } from "../../src/testSupport/legendGalleryCharts"
import { SWEEP_CHARTS, type SweepChart } from "../../src/testSupport/sweepCharts"
import { CHART_SVG, openEditor, prepareChart, test, toJson } from "./harness"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT = process.env.LEGEND_SWEEP_OUT ?? path.resolve(HERE, "../screenshots/sweep/legends")
const ONLY = process.env.SWEEP_CHARTS?.split(",")
const CHARTS: SweepChart[] = [...LEGEND_GALLERY, ...SWEEP_CHARTS].filter((c) => !ONLY || ONLY.includes(c.id))

type Finding = { check: "outline" | "clipped" | "truncated" | "overlap"; detail: string }

/** Runs in the page: the findings, and the box to photograph. */
const inspect = (chartSelector: string) => {
	const findings: Array<{ check: string; detail: string }> = []
	const svg = document.querySelector(chartSelector)
	const legend = document.querySelector("[data-legend-root]")
	const color = (raw: string | null): string | null => {
		if (!raw) return null
		const s = raw.trim().toLowerCase()
		if (s === "" || s === "none" || s === "transparent" || s.startsWith("url(")) return null
		const probe = document.createElement("span")
		probe.style.color = s
		document.body.appendChild(probe)
		const c = window.getComputedStyle(probe).color
		probe.remove()
		return c
	}
	const ringOf = (el: Element): string => {
		const style = window.getComputedStyle(el)
		const width = Number(el.getAttribute("stroke-width") ?? style.strokeWidth ?? 0)
		const stroke = color(el.getAttribute("stroke") ?? style.stroke)
		return !stroke || !(width > 0) ? "none" : `${stroke} ${Math.round(width * 10) / 10}`
	}
	// 1. outline: per part pair, the chart's rings vs the swatches' rings.
	const PAIRS: Array<[string, string]> = [
		["pointFill", "pointOutline"],
		["markFill", "markOutline"],
	]
	if (svg && legend) {
		for (const [fill, ring] of PAIRS) {
			const drawn = [...svg.querySelectorAll(`[data-vc-part~="${ring}"]`)].map(ringOf)
			const chartRings = new Set(drawn)
			const want = [...chartRings][0]
			if (drawn.length === 0 || chartRings.size !== 1 || want === undefined) continue
			for (const section of legend.querySelectorAll("[data-legend-section-key]")) {
				const targets = section.getAttribute("data-legend-targets") ?? ""
				if (targets.includes(`${ring}.`)) continue
				const title = section.querySelector("[data-legend-title]")?.textContent?.trim() ?? "?"
				// A neutral fill takes the neutral stroke by design (ink for what
				// the legend decodes; the chart's ring is chosen against its plot).
				const glyphs = [...section.querySelectorAll(`[data-vc-swatch-part="${fill}"]:not([data-vc-swatch-neutral])`)]
				const got = new Set(
					glyphs.map((g) => {
						const leaf = g.matches("path,rect,circle,polygon") ? g : g.querySelector("path,rect,circle,polygon")
						return leaf ? ringOf(leaf) : "none"
					})
				)
				const wrong = [...got].filter((r) => r !== want)
				if (glyphs.length > 0 && wrong.length > 0)
					findings.push({ check: "outline", detail: `${title}: chart ${ring} is "${want}", swatches show "${wrong.join(", ")}"` })
			}
		}
	}
	// 2. clipped: a swatch's ink past its own box.
	for (const sw of document.querySelectorAll<SVGSVGElement>("[data-legend-root] svg[data-part-swatch]")) {
		const box = sw.getBoundingClientRect()
		for (const ink of sw.querySelectorAll<SVGGraphicsElement>("path,rect,circle,line,polygon,polyline")) {
			const r = ink.getBoundingClientRect()
			if (r.width === 0 && r.height === 0) continue
			if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) {
				const title = sw.closest("[data-legend-section-key]")?.querySelector("[data-legend-title]")?.textContent?.trim() ?? "?"
				findings.push({ check: "clipped", detail: `${title}: a swatch's ${ink.tagName} runs past its box` })
				break
			}
		}
	}
	// 3. truncated labels.
	for (const label of document.querySelectorAll<HTMLElement>("[data-legend-root] .truncate")) {
		if (label.scrollWidth > label.clientWidth + 1) findings.push({ check: "truncated", detail: `"${label.textContent}" is cut short` })
	}
	// 4. an outside legend over the plot.
	const plot = document.querySelector(`${chartSelector} [data-canvas-clip] rect, ${chartSelector} clipPath rect`)
	if (legend && plot && !legend.closest("[data-legend-inside]")) {
		const a = legend.getBoundingClientRect()
		const b = plot.getBoundingClientRect()
		const overlapW = Math.min(a.right, b.right) - Math.max(a.left, b.left)
		const overlapH = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
		if (overlapW > 4 && overlapH > 4) findings.push({ check: "overlap", detail: `legend covers ${Math.round(overlapW)}×${Math.round(overlapH)} px of the plot` })
	}
	const boxes = [svg, legend].filter((e): e is Element => !!e).map((e) => e.getBoundingClientRect())
	const left = Math.min(...boxes.map((b) => b.left))
	const top = Math.min(...boxes.map((b) => b.top))
	const right = Math.max(...boxes.map((b) => b.right))
	const bottom = Math.max(...boxes.map((b) => b.bottom))
	return { findings, clip: { x: Math.max(0, left - 8), y: Math.max(0, top - 8), width: right - left + 16, height: bottom - top + 16 } }
}

for (const chart of CHARTS) {
	test(`legends · ${chart.id}`, async ({ page }) => {
		mkdirSync(OUT, { recursive: true })
		const prepared = await prepareChart(page, chart)
		await page.addInitScript(prepared.initScript)
		await openEditor(page, prepared)
		const { findings, clip } = (await page.evaluate(inspect, CHART_SVG)) as { findings: Finding[]; clip: { x: number; y: number; width: number; height: number } }
		await page.screenshot({ path: path.join(OUT, `${chart.id}.png`), clip })
		// LEGEND_SWEEP_HTML=1: the legend's and the chart's markup too, to read.
		if (process.env.LEGEND_SWEEP_HTML)
			writeFileSync(
				path.join(OUT, `${chart.id}.html`),
				await page.evaluate(
					(sel) => `${document.querySelector("[data-legend-root]")?.outerHTML ?? ""}\n${document.querySelector(sel)?.outerHTML ?? ""}`,
					CHART_SVG
				)
			)
		writeFileSync(path.join(OUT, `${chart.id}.json`), `${toJson({ id: chart.id, label: chart.label, findings })}\n`)
	})
}

/** Contact sheet: run after the sweep (`node e2e/sweep/legends.sweep.ts` is
 *  not runnable; the teardown is the report script) — written here by the
 *  last test to finish, from whatever results are on disk. */
test.afterAll(() => {
	let entries: Array<{ id: string; label: string; findings: Finding[] }>
	try {
		entries = readdirSync(OUT)
			.filter((f) => f.endsWith(".json"))
			.map((f) => JSON.parse(readFileSync(path.join(OUT, f), "utf8")) as { id: string; label: string; findings: Finding[] })
	} catch {
		return
	}
	const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)
	const cards = entries
		.sort((a, b) => b.findings.length - a.findings.length || a.id.localeCompare(b.id))
		.map(
			(e) =>
				`<figure><figcaption><b>${esc(e.id)}</b> ${esc(e.label)}${e.findings.map((f) => `<div class="f">${esc(f.check)}: ${esc(f.detail)}</div>`).join("")}</figcaption><img src="${esc(e.id)}.png" loading="lazy" alt=""></figure>`
		)
		.join("\n")
	writeFileSync(
		path.join(OUT, "index.html"),
		`<!doctype html><meta charset="utf-8"><title>Legend sweep</title><style>body{font:13px system-ui;margin:16px}figure{display:inline-block;vertical-align:top;margin:8px;max-width:640px;border:1px solid #ddd;padding:8px}img{max-width:100%}.f{color:#a40}</style>\n${cards}\n`
	)
})
