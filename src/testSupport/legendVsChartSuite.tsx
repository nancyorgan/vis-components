/* eslint-disable @vc/use-wrapped-json-functions -- a test: the ledger is plain JSON on disk */
import { cleanup } from "@testing-library/react"
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { afterAll, afterEach, describe, expect, it } from "vitest"

import type { ModelPart } from "../contexts/chartBuilder/lib/legend/partTags"
import type { Visual } from "../contexts/chartBuilder/lib/types"
import { useLegendPanelModel } from "../contexts/chartBuilder/components/sidebar/legend/useLegendPanelModel"
import {
	CHARTS,
	casesOf,
	color,
	compose,
	composeBase,
	legendHtml,
	mountCanvas,
	paintOf,
	patternInks,
	LIGHT,
	readChart,
	withLegend,
	type Chart,
	type ChartPaint,
	type MatrixTheme,
} from "./legendMatrix"

/** THE LEGEND AGAINST THE CHART. A legend decodes what the chart DREW, so
 *  this test mounts the whole canvas (chart and legend together) for a
 *  matrix of charts × "Vary by"s and checks the legend against what the
 *  chart painted. What the chart painted is read from the `data-vc-part`
 *  tags every renderer puts on its marks (`lib/legend/partTags`).
 *
 *  The rules (APPLICATION.md §8, Nancy's model, 2026-12-09): visual
 *  elements get a "Vary by" so they can vary by a variable; what varies
 *  gets a legend to decode it; what doesn't vary needs none; things on one
 *  variable may combine into one legend; any of them may be hidden.
 *
 *  Checks, each named in the ledger:
 *  - `chart-threw`: the chart or legend threw while drawing.
 *  - `untagged`: the chart painted no tagged mark (the test can't see it).
 *  - `swatch-part-not-drawn` (rule 1): a composite swatch draws a part the
 *    chart did not paint (an area patch on a chart that drew only lines;
 *    a line across a swatch where no line was drawn).
 *  - `swatch-color-not-drawn` (rule 2): a swatch color that tells levels
 *    apart is not a color the chart painted (for a composite swatch: not
 *    the color that part painted). Not held where two legends decode a
 *    part together (rule 7): the Color legend draws it unshaded, and the
 *    Saturation or Brightness legend shades the neutral.
 *  - `undecoded` (rule 3): a part painted in several colors that no single
 *    legend shows.
 *  - `decodes-nothing` (rule 3): a legend whose levels all look the same.
 *  - `one-variable-twice` (rule 4): with combining on, two legends carry
 *    the same title (one variable, two legends).
 *  - `no-box` (rule 5): a legend is drawn with no "Legends shown" box.
 *  - `hide-does-nothing` (rule 6): ticking a "Legends shown" box off leaves
 *    the legend unchanged.
 *
 *  Not checked: position and stacking (happy-dom does no layout), shape and
 *  size decoding (glyph paths differ by size on the chart), whether a
 *  gradient's colors match the chart's (only that a ramp isn't one color
 *  where the chart paints several: \`flat-ramp\`), and maps (their geometry loads asynchronously).
 *
 *  A test file runs the matrix on one theme (`MatrixTheme`; one worker
 *  can't hold two runs): the light theme, and one with a fill palette of
 *  its own, where the bodies on Auto take it.
 *
 *  THE LEDGER (`legendVsChart.ledger.json`; a theme other than the light
 *  one has its own, `legendVsChart.<theme id>.ledger.json`) lists today's
 *  known failures, keyed `chart › case › check › subject`. A failure not in
 *  it fails the test; so does an entry that no longer fails (take it out —
 *  the rebuild is working). To rewrite the ledgers from the code as it is:
 *  `LEGEND_LEDGER=write npx vitest run legendVsChart`. */
export const legendVsChartSuite = (mt: MatrixTheme = LIGHT) => {
	const LEDGER_PATH = resolve(
		process.cwd(),
		`src/contexts/chartBuilder/components/viz/legend/legendVsChart${mt === LIGHT ? "" : `.${mt.id}`}.ledger.json`
	)
	const WRITE = process.env.LEGEND_LEDGER === "write"
	const ONLY = process.env.LEGEND_ONLY ?? ""
	/** `LEGEND_DUMP=<case id>` (with `LEGEND_ONLY=<chart>`) writes that case's
	 *  legend and chart markup to `LEGEND_DUMP_OUT` (default: stdout). */
	const DUMP = process.env.LEGEND_DUMP ?? ""
	const ledger: Record<string, string> = existsSync(LEDGER_PATH)
		? (JSON.parse(readFileSync(LEDGER_PATH, "utf8")) as Record<string, string>)
		: {}
	const found: Record<string, string> = {}

	afterEach(cleanup)

	/** The "Legends shown" boxes the panel shows ticked: each row's parts that
	 *  are not hidden now (a box already off has nothing to hide). */
	const RowsProbe = () => {
		const m = useLegendPanelModel()
		const all = m.shownRows.flatMap((r) => r.parts.map((p) => p.key))
		const keys = all.filter((k) => !m.effHidden[k])
		return <div data-shown-keys={JSON.stringify(keys)} data-row-keys={JSON.stringify(all)} />
	}




	type SwatchEl = {
		kind: "patch" | "edge" | "point" | "rect" | "line" | "glyph" | "text"
		fill: string | null
		stroke: string | null
		/** The colors inside a pattern tile this element is filled with. */
		inks: string[]
		/** The chart part it stands for, and the one its stroke does (the
		 *  rebuilt swatch names them: `data-vc-swatch-part`). */
		part?: ModelPart
		strokePart?: ModelPart
		/** Drawn in the neutral: ink for what the legend decodes, ringed in
		 *  the theme's swatch stroke. */
		neutral?: boolean
	}

	/** The colors a pattern tile paints (its background and its ink). */

	type Swatch = { composite: boolean; els: SwatchEl[]; sig: string }
	/** `continuous`: a number's or a date's legend (its swatches sample the
	 *  scale at breaks: no painted mark need match one exactly). */
	/** `targets`: what a rebuilt legend decodes, `part.property` (none for
	 *  the old legend's sections). */
	type Section = {
		key: string
		title: string
		levels: string[]
		swatches: Swatch[]
		continuous: boolean
		targets: string[]
		/** A gradient bar's colors, as its CSS draws them. */
		ramp: string[]
		/** The swatches' turns (a glyph's `rotate(…)`, degrees). */
		turns: string[]
	}

	const readSwatch = (row: Element): Swatch => {
		const svg = row.querySelector(":scope > svg, :scope > * svg")
		if (!svg) {
			const span = row.querySelector("span[style]") as HTMLElement | null
			const fill = color(span?.style.backgroundColor)
			const stroke = color(span?.style.borderColor)
			return { composite: false, els: [{ kind: "rect", fill, stroke, inks: [] }], sig: `span:${fill}:${stroke}:${span?.getAttribute("style") ?? ""}` }
		}
		const composite = svg.hasAttribute("data-part-swatch") || !!svg.querySelector("[data-layer-patch],[data-layer-edge],[data-layer-point]")
		const els: SwatchEl[] = []
		for (const el of svg.querySelectorAll("rect,line,path,circle,polygon,polyline,ellipse,text")) {
			if (el.closest("defs") || el.closest("pattern")) continue
			const t = el.tagName.toLowerCase()
			const kind: SwatchEl["kind"] = el.hasAttribute("data-layer-patch")
				? "patch"
				: el.hasAttribute("data-layer-edge")
					? "edge"
					: el.closest("[data-layer-point]")
						? "point"
						: t === "rect"
							? "rect"
							: t === "line" || t === "polyline"
								? "line"
								: t === "text"
									? "text"
									: "glyph"
			const rawFill = paintOf(el, "fill")
			const tagged = el.closest("[data-vc-swatch-part]")
			const part = (tagged?.getAttribute("data-vc-swatch-part") ?? undefined) as ModelPart | undefined
			const strokePart = (tagged?.getAttribute("data-vc-swatch-stroke-part") ?? undefined) as ModelPart | undefined
			els.push({
				kind,
				fill: color(rawFill),
				stroke: color(paintOf(el, "stroke")),
				inks: patternInks(el, rawFill),
				...(part ? { part } : {}),
				...(strokePart ? { strokePart } : {}),
				...(el.closest("[data-vc-swatch-neutral]") ? { neutral: true } : {}),
			})
		}
		const sig = svg.outerHTML.replace(/id="[^"]*"/g, "").replace(/url\(#[^)]*\)/g, "url(#p)")
		return { composite, els, sig }
	}

	const readLegend = (container: Element): Section[] =>
		[...container.querySelectorAll("[data-legend-root] [data-legend-section-key]")].map((sec) => {
			const labels = [...sec.querySelectorAll("[data-legend-label]")]
			return {
				key: sec.getAttribute("data-legend-section-key") ?? "",
				continuous: sec.hasAttribute("data-legend-continuous"),
				targets: (sec.getAttribute("data-legend-targets") ?? "").split(" ").filter(Boolean),
				title: sec.querySelector("[data-legend-title]")?.textContent?.trim() ?? "",
				levels: labels.map((l) => l.getAttribute("data-legend-label") ?? ""),
				swatches: labels.map((l) => readSwatch(l.parentElement as Element)),
				turns: [...sec.querySelectorAll("[data-part-swatch] [transform*='rotate(']")].map((g) =>
					String(Math.round(Number(/rotate\(([-\d.e]+)/.exec(g.getAttribute("transform") ?? "")?.[1] ?? 0)))
				),
				ramp: [...sec.querySelectorAll<HTMLElement>("[style*='linear-gradient']")].flatMap((g) =>
					[...(g.getAttribute("style")?.match(/linear-gradient\(([^;]*)\)/)?.[1] ?? "").matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)].map(
						(m) => m[0].toLowerCase().replace(/\s+/g, "")
					)
				),
			}
		})

	// ---------------------------------------------------------------------------
	// The checks

	const LINE_PARTS_DRAWN: ModelPart[] = [
		"line",
		"stem",
		"intervalLine",
		"regressionLine",
		"segment",
		"rug",
		"densityOutline",
		"violinOutline",
		"ribbon",
	]
	/** The parts a composite swatch's element stands for. */
	const COMPOSITE_PARTS: Partial<Record<SwatchEl["kind"], { parts: ModelPart[]; paint: "fill" | "stroke" }>> = {
		patch: { parts: ["body"], paint: "fill" },
		edge: { parts: ["line"], paint: "stroke" },
		point: { parts: ["pointFill", "pointOutline"], paint: "fill" },
		line: { parts: LINE_PARTS_DRAWN, paint: "stroke" },
	}

	type Failure = { check: string; subject: string; message: string }

	const check = (chart: ChartPaint, sections: Section[]): Failure[] => {
		const out: Failure[] = []
		const drawn = (parts: ModelPart[]) => parts.some((p) => (chart.parts.get(p)?.size ?? 0) > 0 || chart.parts.has(p))
		const colorsOf = (parts: ModelPart[]) => new Set(parts.flatMap((p) => [...(chart.inks.get(p) ?? [])]))

		if (chart.parts.size === 0) out.push({ check: "untagged", subject: "chart", message: "the chart painted no tagged mark" })

		for (const s of sections) {
			const discrete = s.swatches.length > 0
			if (!discrete) continue
			const subject = s.title || s.key

			// Rule 1: a composite swatch draws only what the chart drew.
			for (const kind of ["patch", "edge", "point", "line"] as const) {
				const want = COMPOSITE_PARTS[kind]
				if (!want) continue
				const has = s.swatches.some((w) => w.composite && w.els.some((e) => e.kind === kind))
				if (has && !drawn(want.parts))
					out.push({
						check: "swatch-part-not-drawn",
						subject: `${subject}: ${kind}`,
						message: `the swatch draws a ${kind}; the chart painted none of ${want.parts.join("/")}`,
					})
			}

			// Rule 1, by the swatch's own part tags: every part it draws, the
			// chart drew.
			for (const p of new Set(s.swatches.flatMap((w) => w.els.flatMap((e) => [e.part, e.strokePart]))))
				if (p && !drawn([p]))
					out.push({ check: "swatch-part-not-drawn", subject: `${subject}: ${p}`, message: `the swatch draws ${p}; the chart painted none` })

			// Rule 2, a pattern's inks: a tile in the swatch is inked as that part's
			// tiles are on the chart.
			for (const w of s.swatches)
				for (const e of w.els) {
					if (!e.part || e.inks.length === 0) continue
					const pool = colorsOf([e.part])
					const missing = e.inks.filter((i) => !pool.has(i))
					// Only a tile on one of the chart's colors must carry the
					// chart's ink: a tile on the neutral (its color shows another
					// legend's variable) is rule 7's, not this.
					const bg = e.inks[0]
					if (missing.length > 0 && bg !== undefined && pool.has(bg))
						out.push({
							check: "swatch-ink-not-drawn",
							subject: `${subject}: ${e.part}`,
							message: `pattern inks ${[...new Set(missing)].join(", ")} are not inks ${e.part} paints on the chart`,
						})
				}

			// Rule 2: a color that tells the levels apart is one the chart painted.
			// A rebuilt swatch names each node's part: compare part by part (a
			// level may draw fewer parts — a node that sends no ribbon).
			const tagged = s.swatches.every((w) => w.els.length > 0 && w.els.every((e) => e.part))
			// Rule 7: a part another legend shades (Saturation, Brightness on
			// another variable) draws unshaded here — its fill is the color's
			// identity, which no shaded mark paints exactly.
			const shadedElsewhere = (part: ModelPart) =>
				sections.some(
					(o) => o !== s && (o.targets.includes(`${part}.saturation`) || o.targets.includes(`${part}.brightness`))
				)
			// And the other way: a legend that only shades a part whose color
			// another legend shows draws the shades on the neutral (Nancy,
			// 2026-12-09), a color no mark paints.
			const coloredElsewhere = (part: ModelPart) =>
				!s.targets.includes(`${part}.color`) && sections.some((o) => o !== s && o.targets.includes(`${part}.color`))
			if (s.swatches.length >= 2 && !s.continuous && tagged) {
				const partsHere = new Set(s.swatches.flatMap((w) => w.els.map((e) => e.part)))
				for (const part of partsHere) {
					if (!part) continue
					for (const paint of ["fill", "stroke"] as const) {
						const els = s.swatches.map((w) => w.els.find((e) => e.part === part)).filter((e): e is SwatchEl => !!e)
						const vals = els.map((e) => e[paint])
						if (new Set(vals).size < 2) continue
						const own = paint === "stroke" ? (els[0]?.strokePart ?? part) : part
						if (shadedElsewhere(own) || coloredElsewhere(own)) continue
						const pool = colorsOf([own])
						const missing = vals.filter((v): v is string => !!v && v !== "pattern" && !pool.has(v))
						if (missing.length > 0)
							out.push({
								check: "swatch-color-not-drawn",
								subject: `${subject}: ${own} ${paint}`,
								message: `swatch ${paint}s ${[...new Set(missing)].join(", ")} are not painted on the chart by ${own}`,
							})
					}
				}
			} else if (s.swatches.length >= 2 && !s.continuous) {
				const n = s.swatches.reduce((m, w) => Math.min(m, w.els.length), Number.POSITIVE_INFINITY)
				for (let i = 0; i < n; i++) {
					for (const paint of ["fill", "stroke"] as const) {
						const vals = s.swatches.map((w) => w.els[i]?.[paint] ?? null)
						if (new Set(vals).size < 2) continue
						const el = s.swatches[0]?.els[i]
						const comp = s.swatches[0]?.composite ? el && COMPOSITE_PARTS[el.kind] : undefined
						// A tagged element is held to its own part's paint.
						const own = paint === "stroke" ? (el?.strokePart ?? el?.part) : el?.part
						const pool = own ? colorsOf([own]) : comp && paint === comp.paint ? colorsOf(comp.parts) : chart.all
						const missing = vals.filter((v): v is string => !!v && v !== "pattern" && !pool.has(v))
						if (missing.length > 0)
							out.push({
								check: "swatch-color-not-drawn",
								subject: `${subject}: ${el?.kind ?? "?"} ${paint}`,
								message: `swatch ${paint}s ${[...new Set(missing)].join(", ")} are not painted on the chart${comp ? ` by ${comp.parts.join("/")}` : ""}`,
							})
					}
				}
			}

			// Rule 3: a legend tells its levels apart. A Saturation legend whose
			// color shows another variable shades the gray neutral, which
			// Saturation can't change (Nancy, 2026-12-09: Brightness is the one
			// that reads on a neutral).
			const saturationOnly = s.targets.length > 0 && s.targets.every((t) => t.endsWith(".saturation"))
			if (s.swatches.length >= 2 && !saturationOnly && new Set(s.swatches.map((w) => w.sig)).size === 1)
				out.push({ check: "decodes-nothing", subject, message: `all ${s.swatches.length} swatches look the same` })
		}

		// A gradient bar drawn in ONE color while the chart paints its part in
		// several (2026-12-10: the hexbin's Point count ramp was flat).
		for (const s of sections) {
			if (s.ramp.length < 2 || new Set(s.ramp).size > 1) continue
			for (const t of s.targets) {
				const [part, property] = t.split(".") as [ModelPart, string]
				if (property !== "color") continue
				const painted = [...(chart.parts.get(part) ?? [])].filter((c) => c !== "pattern")
				if (painted.length >= 2)
					out.push({
						check: "flat-ramp",
						subject: part,
						message: `the ${s.title} ramp is one color (${s.ramp[0]}); the chart paints ${part} in ${painted.length}`,
					})
			}
		}

		// The outline is part of the mark (Nancy's review, 2026-12-10): a fill
		// the chart rings in one color is ringed so in the legend, unless this
		// legend decodes the ring. A fill in the neutral (its color shows
		// another variable) is ringed in the theme's swatch stroke, never a
		// border the marks don't have (2026-12-10: dark rings on Size, Opacity
		// and Pattern swatches over white-ringed marks).
		const swatchRing = color(mt.theme.legendSwatchStroke ?? "#ffffff")
		for (const [fill, ring] of [
			["pointFill", "pointOutline"],
			["markFill", "markOutline"],
		] as const) {
			const rings = [...(chart.parts.get(ring) ?? [])]
			const chartRing = rings.length === 1 ? rings[0] : undefined
			for (const s of sections) {
				if (s.targets.some((t) => t.startsWith(`${ring}.`))) continue
				const wrong = new Set<string>()
				for (const w of s.swatches)
					for (const e of w.els) {
						if (e.part !== fill || e.fill === null) continue
						const want = e.neutral ? swatchRing : chartRing
						if (want !== undefined && want !== null && (e.stroke ?? "none") !== want) wrong.add(e.stroke ?? "none")
					}
				if (wrong.size > 0)
					out.push({
						check: "outline",
						subject: fill,
						message: `the chart rings ${fill} ${chartRing ?? "in several colors"} (a neutral fill: ${swatchRing}); the ${s.title} swatches ${[...wrong].join(", ")}`,
					})
			}
		}

		// A legend that decodes a turn turns its swatches where the chart turns
		// its marks (2026-12-10: Angle's swatches were drawn unturned).
		for (const s of sections) {
			if (s.swatches.length < 2) continue
			for (const t of s.targets) {
				const [part, property] = t.split(".") as [ModelPart, string]
				if (property !== "angle" || (chart.turns.get(part)?.size ?? 0) < 2) continue
				if (new Set(s.turns).size < 2)
					out.push({
						check: "unturned",
						subject: part,
						message: `the chart turns ${part} ${chart.turns.get(part)?.size} ways; the ${s.title} swatches show ${new Set(s.turns).size}`,
					})
			}
		}

		// Rule 3, the chart's side: a part painted in several colors is decoded.
		// A continuous color (a gradient bar, or stops sampled along a number's
		// scale) shows samples of the colors, not each one painted: skipped.
		const numeric = (l: string) => l.trim() !== "" && !Number.isNaN(Number(l.replace(/[,%$\s]/g, "")))
		const continuous = sections.some(
			(s) => s.continuous || s.swatches.length === 0 || (s.key.includes("hue") && s.levels.every(numeric))
		)
		if (!continuous) {
			const shown = sections.map((s) => new Set(s.swatches.flatMap((w) => w.els.flatMap((e) => [e.fill, e.stroke, ...e.inks]))))
			for (const [part, colors] of chart.parts) {
				const real = [...colors].filter((c) => c !== "pattern")
				if (real.length < 2) continue
				// Shaded by one legend and colored by another: the two decode it
				// together, never one alone.
				if (sections.some((o) => o.targets.includes(`${part}.saturation`) || o.targets.includes(`${part}.brightness`)))
					continue
				// One color may be a constant the part also paints (a parent
				// node's wash, a no-data fill): the legend explains the rest.
				const explains = (set: Set<string | null>) => real.filter((c) => !set.has(c)).length <= (real.length > 2 ? 1 : 0)
				if (!shown.some(explains))
					out.push({
						check: "undecoded",
						subject: part,
						message: `${part} is painted in ${real.length} colors (${real.slice(0, 6).join(", ")}); no legend shows them all`,
					})
			}
		}

		// Rule 4: with combining on, one legend per variable.
		const titles = sections.map((s) => s.title).filter(Boolean)
		for (const t of new Set(titles))
			if (titles.filter((x) => x === t).length > 1)
				out.push({ check: "one-variable-twice", subject: t, message: `${titles.filter((x) => x === t).length} legends are titled "${t}"` })

		return out
	}

	const dump = (id: string, visual: Visual, container: Element) => {
		const out = process.env.LEGEND_DUMP_OUT ?? "/dev/stdout"
		const chart = [...container.querySelectorAll("svg")].filter((x) => !x.closest("[data-legend-root]"))
		appendFileSync(out, `ENCODINGS ${id}: ${JSON.stringify(visual.encodings)}\n`)
		appendFileSync(out, `LEGEND ${id}: ${container.querySelector("[data-legend-root]")?.innerHTML ?? "(none)"}\n`)
		appendFileSync(out, `CHART ${id}: ${chart.map((x) => x.outerHTML).join("\n")}\n`)
	}

	// ---------------------------------------------------------------------------

	const runChart = (chart: Chart): { failures: Record<string, string>; composed: number } => {
		const failures: Record<string, string> = {}
		let composed = 0
		const cases = casesOf(chart)
		const base = composeBase(chart, mt)
		if (!base.visual) throw new Error(`${chart.id} does not build: ${base.problems}`)
		for (const c of cases) {
			// A "Vary by" the chart refuses (no Shape on a pie) is no case.
			const { visual } = compose(base.visual, c, mt)
			if (!visual) continue
			composed++
			const container = mountCanvas(visual, <RowsProbe />, mt)
			const paint = readChart(container)
			const sections = readLegend(container)
			const shownKeys = JSON.parse(container.querySelector("[data-shown-keys]")?.getAttribute("data-shown-keys") ?? "[]") as string[]
			const rowKeys = JSON.parse(container.querySelector("[data-row-keys]")?.getAttribute("data-row-keys") ?? "[]") as string[]
			const threw = container.querySelector("[data-render-error]")?.getAttribute("data-render-error")
			if (DUMP === c.id) dump(c.id, visual, container)
			cleanup()
			const add = (f: Failure) => {
				failures[`${chart.id} › ${c.id} › ${f.check} › ${f.subject}`] = f.message
			}
			if (threw) add({ check: "chart-threw", subject: "chart", message: threw.split("\n")[0] ?? threw })
			for (const f of check(paint, sections)) add(f)
			// Rule 5: every legend drawn has its "Legends shown" box.
			for (const sec of sections)
				if (!rowKeys.includes(sec.key))
					add({ check: "no-box", subject: sec.title || sec.key, message: `the legend "${sec.key}" is drawn with no "Legends shown" box` })

			// Rule 6: every "Legends shown" box hides something.
			if (shownKeys.length > 0) {
				const before = legendHtml(visual, mt)
				const hidden0 = (visual.legendConfig as { hidden?: Record<string, boolean> } | undefined)?.hidden ?? {}
				for (const key of shownKeys) {
					const after = legendHtml(withLegend(visual, { hidden: { ...hidden0, [key]: true } }), mt)
					if (after === before) add({ check: "hide-does-nothing", subject: key, message: `unticking "${key}" leaves the legend as it was` })
				}
			}
		}
		return { failures, composed }
	}

	describe(mt === LIGHT ? "the legend against the chart" : `the legend against the chart (${mt.id})`, () => {
		afterAll(() => {
			if (!WRITE || ONLY) return
			const sorted = Object.fromEntries(Object.entries(found).sort(([a], [b]) => a.localeCompare(b)))
			writeFileSync(LEDGER_PATH, `${JSON.stringify(sorted, null, "\t")}\n`)
		})

		for (const chart of CHARTS) {
			if (ONLY && !chart.id.includes(ONLY)) continue
			it(chart.id, { timeout: 300_000 }, () => {
				const { failures, composed } = runChart(chart)
				Object.assign(found, failures)
				// The chart is in the matrix: its base and at least one Vary by build.
				expect(composed, `${chart.id}: too few cases build`).toBeGreaterThanOrEqual(2)
				if (WRITE) return
				const prefix = `${chart.id} › `
				const known = Object.keys(ledger).filter((k) => k.startsWith(prefix))
				const fresh = Object.keys(failures).filter((k) => !(k in ledger))
				const fixed = known.filter((k) => !(k in failures))
				expect(
					{ newFailures: fresh.map((k) => `${k}: ${failures[k]}`), noLongerFailing: fixed },
					"new failures break a legend rule; entries that no longer fail come out of legendVsChart.ledger.json"
				).toEqual({ newFailures: [], noLongerFailing: [] })
			})
		}
	})
}
