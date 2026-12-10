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

/** An old legend key (own keys only: a saved map's keys are data). */
const isV20Key = (key: string): boolean => Object.hasOwn(V21_LEGEND_KEYS, key)

/** A map keyed by legend key, rekeyed: each old key's value copied to
 *  each of its entries where the entry has none of its own, the old key
 *  dropped. The same reference when it holds no old key. */
const rekeyLegendMap = (map: unknown, prefix = ""): unknown => {
	const m = recordOrNull(map)
	if (!m) return map
	const old = Object.keys(m).filter((k) => k.startsWith(prefix) && isV20Key(k.slice(prefix.length)))
	if (old.length === 0) return map
	const next: Record<string, unknown> = { ...m }
	for (const k of old) {
		const bare = k.slice(prefix.length)
		for (const entry of V21_LEGEND_KEYS[bare] ?? [])
			if (!Object.hasOwn(next, `${prefix}${entry}`)) next[`${prefix}${entry}`] = m[k]
		delete next[k]
	}
	return next
}

/** The legend order with each old key replaced by its entries, in place. */
const rekeyLegendOrder = (order: unknown): unknown => {
	if (!Array.isArray(order) || !order.some((k) => typeof k === "string" && isV20Key(k))) return order
	const out: unknown[] = []
	for (const k of order) {
		const entries = typeof k === "string" && isV20Key(k) ? V21_LEGEND_KEYS[k] : undefined
		for (const e of entries ?? [k]) if (!out.includes(e)) out.push(e)
	}
	return out
}

/** The legend config's keys (v20 → v21): what is hidden, the legend order,
 *  each legend's own box and swatch settings. Idempotent: a config with no
 *  old key comes back as is (same reference).
 *
 *  An area chart's Outline color keeps its own key (`outlineHue`): on the
 *  deployed builds it drew a legend of its own, and `partPointOutline`
 *  covered only the points' outline shading (which the v16 step hid on
 *  every chart that hid a legend). Only branch builds of 2026-12-08/09
 *  folded the ring into the point outline; copying the old key onto
 *  `outlineHue` would hide a legend those saved charts show. */
export const entryLegendKeys = (raw: unknown): unknown => {
	const cfg = recordOrNull(raw)
	if (!cfg) return raw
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
		const v = rekeyLegendMap(cfg[key])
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
export const entryLegendTitleKeys = (raw: unknown): unknown => {
	const cfg = recordOrNull(raw)
	if (!cfg) return raw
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
		const v = rekeyLegendMap(cfg[key], prefix)
		if (v !== cfg[key]) {
			next[key] = v
			changed = true
		}
	}
	return changed ? next : raw
}

/** The v20 → v21 step over a whole visual: its legend config's and its
 *  labels' legend keys. Context-free and idempotent, so it also runs on
 *  every intake (`structureVisualKeys`) for exports, seeds and drafts saved
 *  before it. The same reference when nothing moves. */
export const entryLegendKeysInVisual = <T>(visual: T): T => {
	const vis = recordOrNull(visual)
	if (!vis) return visual
	const legendConfig = entryLegendKeys(vis.legendConfig)
	const labelsConfig = entryLegendTitleKeys(vis.labelsConfig)
	if (legendConfig === vis.legendConfig && labelsConfig === vis.labelsConfig) return visual
	return { ...vis, legendConfig, labelsConfig } as T
}
