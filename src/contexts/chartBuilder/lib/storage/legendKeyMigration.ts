/** One legend key per "Vary by" (2026-12-09): the visuals v20 → v21 step
 *  (with the legend draft's v5 → v6 and the labels draft's v1 → v2), which
 *  also runs on every intake beside `structureVisualKeys` — it is
 *  context-free and idempotent, so an export, a seed or a draft saved
 *  before it is rekeyed when it arrives. Its own module so the storage
 *  migrations and the intake pass can both import it. Frozen per the
 *  migrations' conventions. */

const recordOrNull = (v: unknown): Record<string, unknown> | null =>
	typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null

/** The legend keys before one key per "Vary by" (2026-12-09) and the
 *  entries each became: a part's key covered its every look, an interval
 *  side's its every property, a stroke's thickness its own. Frozen here per
 *  this file's conventions (`lib/legend/entryKeys` holds the live copy). */
const V21_LEGEND_KEYS: Record<string, readonly string[]> = (() => {
	const looks = (t: string) => [`color:${t}`, `opacity:${t}`, `saturation:${t}`, `brightness:${t}`]
	return {
		partLine: looks("line"),
		partBody: looks("polygonFill"),
		partStem: looks("stem"),
		partRegressionLine: looks("regressionStroke"),
		partRegressionBand: looks("regressionCiFill"),
		partViolinOutline: looks("violinStroke"),
		partViolinFill: [...looks("violinFill"), "pattern:violinFill"],
		partPointFill: [...looks("areaPointFill"), ...looks("comboPointFill"), ...looks("geoPointFill")],
		partPointOutline: [
			"opacity:areaPointOutline",
			"saturation:areaPointOutline",
			"brightness:areaPointOutline",
			...looks("geoPointStroke"),
		],
		partMarkOutline: ["opacity:border", "saturation:outline", "brightness:outline"],
		intervalFill: [...looks("intervalFill"), "pattern:intervalFill"],
		intervalLine: [...looks("intervalLine"), "dash:intervalLine", "thickness:intervalLine"],
		outlineWidth: ["thickness:outline"],
		segmentWidth: ["thickness:segment"],
		lineWidth: ["thickness:line"],
		rug: ["color:rug"],
		partRug: ["opacity:rug", "saturation:rug", "brightness:rug"],
		densityCurve: ["color:densityCurveFill", "color:densityCurveStroke"],
		partDensityFill: ["opacity:densityCurveFill", "saturation:densityCurveFill", "brightness:densityCurveFill"],
		partDensityOutline: ["opacity:densityCurveStroke", "saturation:densityCurveStroke", "brightness:densityCurveStroke"],
		dataLabelColor: ["label:color"],
	}
})()

/** A map keyed by legend key, rekeyed: each old key's value copied to
 *  each of its entries where the entry has none of its own, the old key
 *  dropped (plus `extra` entries for a key, the area chart's ring). The
 *  same reference when it holds no old key. */
const rekeyLegendMap = (
	map: unknown,
	prefix = "",
	extra: Record<string, readonly string[]> = {}
): unknown => {
	const m = recordOrNull(map)
	if (!m) return map
	const old = Object.keys(m).filter((k) => k.startsWith(prefix) && k.slice(prefix.length) in V21_LEGEND_KEYS)
	if (old.length === 0) return map
	const next: Record<string, unknown> = { ...m }
	for (const k of old) {
		const bare = k.slice(prefix.length)
		for (const entry of [...(V21_LEGEND_KEYS[bare] ?? []), ...(extra[bare] ?? [])])
			if (!(`${prefix}${entry}` in next)) next[`${prefix}${entry}`] = m[k]
		delete next[k]
	}
	return next
}

/** The legend order with each old key replaced by its entries, in place. */
const rekeyLegendOrder = (order: unknown): unknown => {
	if (!Array.isArray(order) || !order.some((k) => typeof k === "string" && k in V21_LEGEND_KEYS)) return order
	const out: unknown[] = []
	for (const k of order) {
		const entries = typeof k === "string" ? V21_LEGEND_KEYS[k] : undefined
		for (const e of entries ?? [k]) if (!out.includes(e)) out.push(e)
	}
	return out
}

/** The legend config's keys (v20 → v21): what is hidden, the legend order,
 *  each legend's own box and swatch settings. `ring` = the visual is an
 *  area chart, whose old Point outline key also stood for its Outline
 *  color ring (`outlineHue` now). Idempotent: a config with no old key
 *  comes back as is (same reference). */
export const entryLegendKeys = (raw: unknown, ring = false): unknown => {
	const cfg = recordOrNull(raw)
	if (!cfg) return raw
	const extra: Record<string, readonly string[]> = ring ? { partPointOutline: ["outlineHue"] } : {}
	const next: Record<string, unknown> = { ...cfg }
	let changed = false
	for (const key of [
		"hidden",
		"perLegend",
		"swatchShapes",
		"swatchSizes",
		"swatchColors",
		"swatchOutlineColors",
		"swatchOutlineWidths",
	]) {
		const v = rekeyLegendMap(cfg[key], "", key === "hidden" ? extra : {})
		if (v !== cfg[key]) {
			next[key] = v
			changed = true
		}
	}
	const order = rekeyLegendOrder(cfg.order)
	if (order !== cfg.order) {
		next.order = order
		changed = true
	}
	return changed ? next : raw
}

/** The labels config's legend keys (v1 → v2): the titles, and every map
 *  keyed by a `legend:<key>` font key. Idempotent; same reference when
 *  nothing moves. */
export const entryLegendTitleKeys = (raw: unknown, ring = false): unknown => {
	const cfg = recordOrNull(raw)
	if (!cfg) return raw
	const extra: Record<string, readonly string[]> = ring ? { partPointOutline: ["outlineHue"] } : {}
	const next: Record<string, unknown> = { ...cfg }
	let changed = false
	const maps: [string, string][] = [
		["legendTitles", ""],
		["fontOverrides", "legend:"],
		["hiddenTitles", "legend:"],
		["titleAlignments", "legend:"],
		["titleVerticalAlignments", "legend:"],
		["titleAngles", "legend:"],
		["titlePlacements", "legend:"],
		["titleWraps", "legend:"],
		["titleOffsets", "legend:"],
	]
	for (const [key, prefix] of maps) {
		const v = rekeyLegendMap(cfg[key], prefix, extra)
		if (v !== cfg[key]) {
			next[key] = v
			changed = true
		}
	}
	return changed ? next : raw
}

/** An area chart (Length and Connection mapped, not both X and Y — the
 *  bar + line combo): its Point outline key also stood for the ring. */
const looksLikeAreaChart = (vis: Record<string, unknown>): boolean => {
	const encodings = recordOrNull(vis.encodings)
	const mapped = (channel: string): boolean => {
		const field = recordOrNull(encodings?.[channel])?.field
		return typeof field === "string" && field !== ""
	}
	return mapped("length") && mapped("connection") && !(mapped("x") && mapped("y"))
}

/** The v20 → v21 step over a whole visual: its legend config's and its
 *  labels' legend keys. Context-free and idempotent, so it also runs on
 *  every intake (`structureVisualKeys`) for exports, seeds and drafts saved
 *  before it. The same reference when nothing moves. */
export const entryLegendKeysInVisual = <T>(visual: T): T => {
	const vis = recordOrNull(visual)
	if (!vis) return visual
	const ring = looksLikeAreaChart(vis)
	const legendConfig = entryLegendKeys(vis.legendConfig, ring)
	const labelsConfig = entryLegendTitleKeys(vis.labelsConfig, ring)
	if (legendConfig === vis.legendConfig && labelsConfig === vis.labelsConfig) return visual
	return { ...vis, legendConfig, labelsConfig } as T
}
