import { hcl, lab, rgb } from "d3-color"

/* Accessibility check — the pure half of the editor's "Accessibility check"
 * toggle (APPLICATION.md, "Accessibility preview and check"). Color math
 * (WCAG 2 / APCA text contrast, color-vision-deficiency simulation, CIE ΔE)
 * plus the rule evaluation over a mode-agnostic input the overlay collects
 * from the rendered chart and the editor state. Nothing here touches the
 * DOM. */

// ---------------------------------------------------------------------------
// Color math
// ---------------------------------------------------------------------------

type Rgb = { r: number; g: number; b: number }

/** Parse any CSS color d3-color understands into 0–255 sRGB channels
 *  (alpha dropped). Null when unparseable. */
export const parseColor = (c: string): Rgb | null => {
	const p = rgb(c)
	if (!p || Number.isNaN(p.r) || Number.isNaN(p.g) || Number.isNaN(p.b)) {
		return null
	}
	return { r: p.r, g: p.g, b: p.b }
}

/** The alpha of a CSS color (rgba / #rrggbbaa / transparent); 1 when opaque
 *  or unparseable. */
export const colorAlpha = (c: string): number => {
	const p = rgb(c)
	return p && Number.isFinite(p.opacity) ? p.opacity : 1
}

const toHex = ({ r, g, b }: Rgb): string => rgb(r, g, b).formatHex()

const srgbToLinear = (c255: number): number => {
	const c = c255 / 255
	return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

const linearToSrgb = (l: number): number => {
	const c = Math.min(1, Math.max(0, l))
	const s = c <= 0.003_130_8 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055
	return Math.round(s * 255)
}

/** WCAG 2.x relative luminance. */
export const relativeLuminance = (hex: string): number => {
	const c = parseColor(hex)
	if (!c) return 0
	return (
		0.2126 * srgbToLinear(c.r) +
		0.7152 * srgbToLinear(c.g) +
		0.0722 * srgbToLinear(c.b)
	)
}

/** WCAG 2.x contrast ratio (1–21) between two opaque colors. */
export const contrastRatio = (fgHex: string, bgHex: string): number => {
	const a = relativeLuminance(fgHex)
	const b = relativeLuminance(bgHex)
	const [hi, lo] = a >= b ? [a, b] : [b, a]
	return (hi + 0.05) / (lo + 0.05)
}

/* APCA — Accessible Perceptual Contrast Algorithm (Myndex): the sRGB path
 * of the 0.0.98G-4g base algorithm with the W3 constants apca-w3 0.1.9
 * ships, written here from the published math (no code taken from it).
 * `apcaContrast` reproduces the published reference values to three
 * decimals (see the tests). */
const APCA = {
	trc: 2.4,
	rco: 0.212_672_9,
	gco: 0.715_152_2,
	bco: 0.072_175,
	normBg: 0.56,
	normTxt: 0.57,
	revTxt: 0.62,
	revBg: 0.65,
	blkThrs: 0.022,
	blkClmp: 1.414,
	scale: 1.14,
	offset: 0.027,
	loClip: 0.1,
	deltaYmin: 0.000_5,
} as const

/** APCA's estimated screen luminance Y of an sRGB color — a plain 2.4
 *  power curve by design, not WCAG's piecewise transfer. */
const apcaY = ({ r, g, b }: Rgb): number =>
	APCA.rco * (r / 255) ** APCA.trc +
	APCA.gco * (g / 255) ** APCA.trc +
	APCA.bco * (b / 255) ** APCA.trc

/** Soft clamp near black, standing in for screen flare and the eye's
 *  response there. */
const apcaClampBlack = (y: number): number =>
	y > APCA.blkThrs ? y : y + (APCA.blkThrs - y) ** APCA.blkClmp

/** APCA lightness contrast Lc of text on an opaque background. Signed:
 *  positive for dark text on light (about 0–106), negative for light text
 *  on dark (about 0 to −108); 0 when the pair is too close to matter. The
 *  check judges the magnitude. */
export const apcaContrast = (textHex: string, bgHex: string): number => {
	const t = parseColor(textHex)
	const b = parseColor(bgHex)
	if (!t || !b) return 0
	const yTxt = apcaClampBlack(apcaY(t))
	const yBg = apcaClampBlack(apcaY(b))
	if (Math.abs(yBg - yTxt) < APCA.deltaYmin) return 0
	if (yBg > yTxt) {
		const sapc = (yBg ** APCA.normBg - yTxt ** APCA.normTxt) * APCA.scale
		return sapc < APCA.loClip ? 0 : (sapc - APCA.offset) * 100
	}
	const sapc = (yBg ** APCA.revBg - yTxt ** APCA.revTxt) * APCA.scale
	return sapc > -APCA.loClip ? 0 : (sapc + APCA.offset) * 100
}

/** Source-over composite of `fg` at `alpha` onto an opaque `bg` (sRGB
 *  space, as browsers blend). Returns a hex color. */
export const compositeOver = (fg: string, alpha: number, bg: string): string => {
	const f = parseColor(fg)
	const b = parseColor(bg)
	if (!f) return b ? toHex(b) : "#ffffff"
	if (!b) return toHex(f)
	const a = Math.min(1, Math.max(0, alpha))
	return toHex({
		r: Math.round(f.r * a + b.r * (1 - a)),
		g: Math.round(f.g * a + b.g * (1 - a)),
		b: Math.round(f.b * a + b.b * (1 - a)),
	})
}

/** The check's two strictness levels, named by the contrast model: AA / AAA
 *  under WCAG 2, Lc 60 / Lc 75 under APCA. */
export type ContrastLevel = "AA" | "AAA"

/** WCAG "large text": at least 18pt, or at least 14pt bold. */
export const isLargeText = (sizePt: number, bold: boolean): boolean =>
	sizePt >= 18 || (bold && sizePt >= 14)

/** Minimum contrast ratio WCAG 1.4.3 (AA) / 1.4.6 (AAA) asks of text. */
export const requiredContrast = (level: ContrastLevel, large: boolean): number =>
	level === "AA" ? (large ? 3 : 4.5) : large ? 4.5 : 7

/** APCA's "larger, heavier text such as headlines": at least 36px, or at
 *  least 24px bold — the sizes its Lc 45 level is written for. */
export const isLargeTextApca = (sizePx: number, bold: boolean): boolean =>
	sizePx >= 36 || (bold && sizePx >= 24)

/** Minimum APCA Lc the check's two levels ask of text. The lower level is
 *  the guideline's minimum for content text — Lc 60, Lc 45 for large text
 *  — "what you might think of as AA"; the stricter one adds the Lc 15 it
 *  suggests where readability matters (Lc 75 / 60). APCA's font-size
 *  lookup table is not applied beyond the large-text cutoff: text size has
 *  its own rule. */
export const requiredContrastApca = (
	level: ContrastLevel,
	large: boolean
): number => (level === "AA" ? (large ? 45 : 60) : large ? 60 : 75)

export type VisionType = "protanopia" | "deuteranopia" | "tritanopia"

export const VISION_TYPES: readonly VisionType[] = [
	"protanopia",
	"deuteranopia",
	"tritanopia",
]

/** Machado, Oliveira & Fernandes (2009) dichromacy matrices at severity
 *  1.0, applied in linear RGB. */
type Mat3 = readonly [
	number, number, number,
	number, number, number,
	number, number, number,
]

const CVD_MATRICES: Record<VisionType, Mat3> = {
	protanopia: [
		0.152_286, 1.052_583, -0.204_868, 0.114_503, 0.786_281, 0.099_216,
		-0.003_882, -0.048_116, 1.051_998,
	],
	deuteranopia: [
		0.367_322, 0.860_646, -0.227_968, 0.280_085, 0.672_501, 0.047_413,
		-0.011_820, 0.042_940, 0.968_881,
	],
	tritanopia: [
		1.255_528, -0.076_749, -0.178_779, -0.078_411, 0.930_809, 0.147_602,
		0.004_733, 0.691_367, 0.303_9,
	],
}

/** How `hex` appears to someone with the given dichromacy. */
export const simulateCvd = (hex: string, type: VisionType): string => {
	const c = parseColor(hex)
	if (!c) return hex
	const r = srgbToLinear(c.r)
	const g = srgbToLinear(c.g)
	const b = srgbToLinear(c.b)
	const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = CVD_MATRICES[type]
	return toHex({
		r: linearToSrgb(m0 * r + m1 * g + m2 * b),
		g: linearToSrgb(m3 * r + m4 * g + m5 * b),
		b: linearToSrgb(m6 * r + m7 * g + m8 * b),
	})
}

const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

/** CIEDE2000 color difference (Sharma, Wu & Dalal 2005). ~1 is a just-
 *  noticeable difference; under ~10 two swatches start to read as "the
 *  same color" at chart-mark sizes. */
export const colorDistance = (a: string, b: string): number => {
	const A = lab(a)
	const B = lab(b)
	if ([A.l, A.a, A.b, B.l, B.a, B.b].some((n) => Number.isNaN(n))) return 0
	const C1 = Math.hypot(A.a, A.b)
	const C2 = Math.hypot(B.a, B.b)
	const Cm = (C1 + C2) / 2
	const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)))
	const a1 = (1 + G) * A.a
	const a2 = (1 + G) * B.a
	const c1 = Math.hypot(a1, A.b)
	const c2 = Math.hypot(a2, B.b)
	const hue = (x: number, y: number) => {
		if (x === 0 && y === 0) return 0
		const h = deg(Math.atan2(y, x))
		return h < 0 ? h + 360 : h
	}
	const h1 = hue(a1, A.b)
	const h2 = hue(a2, B.b)
	const dL = B.l - A.l
	const dC = c2 - c1
	let dh = 0
	if (c1 * c2 !== 0) {
		dh = h2 - h1
		if (dh > 180) dh -= 360
		else if (dh < -180) dh += 360
	}
	const dH = 2 * Math.sqrt(c1 * c2) * Math.sin(rad(dh / 2))
	const Lm = (A.l + B.l) / 2
	const cm = (c1 + c2) / 2
	let hm = h1 + h2
	if (c1 * c2 !== 0) {
		if (Math.abs(h1 - h2) > 180) hm = h1 + h2 < 360 ? hm + 360 : hm - 360
		hm /= 2
	}
	const T =
		1 -
		0.17 * Math.cos(rad(hm - 30)) +
		0.24 * Math.cos(rad(2 * hm)) +
		0.32 * Math.cos(rad(3 * hm + 6)) -
		0.2 * Math.cos(rad(4 * hm - 63))
	const dTheta = 30 * Math.exp(-(((hm - 275) / 25) ** 2))
	const Rc = 2 * Math.sqrt(cm ** 7 / (cm ** 7 + 25 ** 7))
	const Sl = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2)
	const Sc = 1 + 0.045 * cm
	const Sh = 1 + 0.015 * cm * T
	const Rt = -Math.sin(rad(2 * dTheta)) * Rc
	return Math.sqrt(
		(dL / Sl) ** 2 +
			(dC / Sc) ** 2 +
			(dH / Sh) ** 2 +
			Rt * (dC / Sc) * (dH / Sh)
	)
}

/** ΔE2000 below which two categorical colors count as confusable. */
export const CONFUSABLE_DELTA_E = 10

export type ConfusablePair = {
	/** Indexes into the input color list (i < j). */
	i: number
	j: number
	/** "normal" when the colors are too close as-is; otherwise every
	 *  simulated vision type under which they collapse. */
	visions: Array<"normal" | VisionType>
	/** The smallest ΔE2000 across the visions listed. */
	distance: number
}

/** Color pairs that are too close to tell apart — as-is, or under any of
 *  the three dichromacy simulations. A pair already too close as-is is
 *  reported once as "normal" (simulations can only make it worse). */
export const findConfusablePairs = (
	colors: readonly string[],
	threshold = CONFUSABLE_DELTA_E
): ConfusablePair[] => {
	// Per color, its look under each vision type (VISION_TYPES order).
	const sims = colors.map((c) => VISION_TYPES.map((v) => simulateCvd(c, v)))
	const out: ConfusablePair[] = []
	colors.forEach((a, i) => {
		colors.forEach((b, j) => {
			if (j <= i) return
			const normal = colorDistance(a, b)
			if (normal < threshold) {
				out.push({ i, j, visions: ["normal"], distance: normal })
				return
			}
			const visions: VisionType[] = []
			let distance = Number.POSITIVE_INFINITY
			VISION_TYPES.forEach((v, k) => {
				const sa = sims[i]?.[k]
				const sb = sims[j]?.[k]
				if (sa === undefined || sb === undefined) return
				const d = colorDistance(sa, sb)
				if (d < threshold) {
					visions.push(v)
					distance = Math.min(distance, d)
				}
			})
			if (visions.length > 0) out.push({ i, j, visions, distance })
		})
	})
	return out.sort((p, q) => p.distance - q.distance)
}

/** Hue family of a color for the red–green check: "red", "green" or null
 *  (anything else, or too gray to read as a hue). */
export const hueFamily = (hex: string): "red" | "green" | null => {
	const h = hcl(hex)
	if (Number.isNaN(h.h) || !(h.c >= 20)) return null
	const deg360 = ((h.h % 360) + 360) % 360
	if (deg360 <= 50 || deg360 >= 340) return "red"
	if (deg360 >= 95 && deg360 <= 185) return "green"
	return null
}

/** True when an ordered palette runs from red to green (either way): its
 *  two ends are a red and a green — the classic stoplight / RdYlGn scale
 *  whose ends collapse toward the same muddy yellow-brown for the ~8% of
 *  men with red-green color blindness. */
export const isRedGreenRamp = (lo: string, hi: string): boolean => {
	const a = hueFamily(lo)
	const b = hueFamily(hi)
	return (a === "red" && b === "green") || (a === "green" && b === "red")
}

// ---------------------------------------------------------------------------
// Rule evaluation
// ---------------------------------------------------------------------------

export type Box = { x: number; y: number; width: number; height: number }

export type AccessibilityTarget = {
	kind: "svg" | "html"
	/** Key into the overlay's live-element map, so a highlight follows the
	 *  element if the view scrolls. */
	id?: string
	/** In canvas coordinates (px from the chart viewport's top-left, as
	 *  laid out when the check ran). */
	bbox: Box
}

export type FindingLevel = "fail" | "fail-aaa" | "advisory"

export type AccessibilityRule =
	| "text-contrast"
	| "palette-distinguishable"
	| "color-only"
	| "red-green-ramp"
	| "small-text"
	| "faint-marks"
	| "hover-only"
	| "missing-titles"
	| "description"

export type AccessibilityFinding = {
	id: string
	rule: AccessibilityRule
	level: FindingLevel
	message: string
	suggestion?: string
	targets: AccessibilityTarget[]
}

/** What kind of chart text a sample is — drives the wording and the fix. */
export type TextRole =
	| "tick label"
	| "data label"
	| "annotation"
	| "caption"
	| "title"
	| "legend text"
	| "facet title"
	| "text"

/** One painted color layer under a text sample, TOP first. The last entry
 *  should be opaque (the chart / page background); translucent layers are
 *  composited onto what's beneath them. */
export type BackgroundLayer = {
	color: string
	alpha: number
	/** What the layer is, for the message ("its bar", "the chart
	 *  background"). */
	label: string
}

export type TextSample = {
	id: string
	kind: "svg" | "html"
	text: string
	role: TextRole
	bbox: Box
	/** Text fill as painted (CSS color) and its effective opacity
	 *  (fill-opacity × every ancestor's opacity). */
	color: string
	alpha: number
	/** Under the text's center, top first. Empty = unknown → skipped. */
	background: BackgroundLayer[]
	/** Resolved font size in CSS px (the UI shows points: px × 0.75). */
	fontSizePx: number
	bold: boolean
}

export type AxisTitleState = "shown" | "hidden" | "empty"

export type HueLevel = {
	value: string
	color: string
	targets: AccessibilityTarget[]
}

export type AccessibilityInput = {
	texts: TextSample[]
	/** The color (hue) encoding, when mapped. `levels` are categorical /
	 *  ordinal levels in display order; `ends` are a gradient's or an
	 *  ordered palette's two end colors. */
	hue: null | {
		field: string
		discrete: boolean
		ordered: boolean
		levels: HueLevel[]
		ends: [string, string] | null
		targets: AccessibilityTarget[]
	}
	/** Which other encodings also tell the hue field's levels apart. */
	redundantEncoding: {
		shape: boolean
		pattern: boolean
		dataLabels: boolean
		position: boolean
	}
	/** Which channels could add that second cue to what the chart DRAWS —
	 *  what the advice may name: Shape only where point glyphs are drawn
	 *  (not under an interval Box, nor on a chart whose intervals draw
	 *  alone), Pattern where something takes a pattern. Absent = both
	 *  (callers that don't know the chart). */
	secondCues?: { shape: boolean; pattern: boolean }
	dataLabelsShown: boolean
	tooltipsEnabled: boolean
	marks: {
		/** Lowest resolved mark opacity. Null when ≥ the floor. */
		lowOpacity: { value: number } | null
		/** Thinnest line carrying data (px), when lines are drawn. */
		lineThicknessPx: number | null
		/** Mark outline width (px), only when the outline encodes data. */
		dataOutlineWidthPx: number | null
	}
	axes: { x: AxisTitleState | null; y: AxisTitleState | null }
	axisTitleTargets: { x: AccessibilityTarget[]; y: AccessibilityTarget[] }
	legends: Array<{ field: string; title: AxisTitleState }>
	plotTargets: AccessibilityTarget[]
	legendTargets: AccessibilityTarget[]
	/** The screen-reader description (Accessibility section). Null =
	 *  unknown → rule 9 skipped. */
	description: null | {
		/** No override stored: the text follows the title and subtitle. */
		automatic: boolean
		/** The authored chart title is non-empty (shown or not). */
		hasTitle: boolean
		/** The resolved description (`resolveChartDescription`). */
		text: string
		visualName: string
	}
}

export const SMALL_TEXT_ADVISORY_PT = 9
export const SMALL_TEXT_FAIL_PT = 7
export const FAINT_OPACITY = 0.4
export const THIN_STROKE_PX = 1
const PX_TO_PT = 0.75

const plural = (n: number, one: string, many = `${one}s`) =>
	n === 1 ? one : many
const quote = (s: string): string => {
	const t = s.trim()
	return `“${t.length > 40 ? `${t.slice(0, 39)}…` : t}”`
}

// ---------------------------------------------------------------------------
// Contrast models
// ---------------------------------------------------------------------------

/** Which contrast model text is measured with — the Settings →
 *  Accessibility preference. */
export type ContrastAlgorithm = "apca" | "wcag2"

export const CONTRAST_ALGORITHMS: readonly ContrastAlgorithm[] = ["apca", "wcag2"]

export const DEFAULT_CONTRAST_ALGORITHM: ContrastAlgorithm = "apca"

/** Everything rule 1 needs from a contrast model, so the two models share
 *  one rule and differ only in this table. */
export type ContrastModel = {
	/** Short name for the UI ("APCA", "WCAG 2"). */
	name: string
	/** Contrast of text on an opaque background, as a magnitude: a WCAG
	 *  ratio (1–21) or an APCA |Lc| (0–108). */
	measure: (textHex: string, bgHex: string) => number
	/** Text big enough for the model's lower bar. */
	isLarge: (fontSizePx: number, bold: boolean) => boolean
	/** The least contrast a level asks of (large) text. */
	required: (level: ContrastLevel, large: boolean) => number
	/** A level as the card names it ("AA", "Lc 60"). */
	levelLabel: (level: ContrastLevel) => string
}

const fmtLc = (lc: number): string => `Lc ${Math.floor(lc)}`

export const CONTRAST_MODELS: Record<ContrastAlgorithm, ContrastModel> = {
	apca: {
		name: "APCA",
		measure: (text, bg) => Math.abs(apcaContrast(text, bg)),
		isLarge: isLargeTextApca,
		required: requiredContrastApca,
		levelLabel: (level) => fmtLc(requiredContrastApca(level, false)),
	},
	wcag2: {
		name: "WCAG 2",
		measure: contrastRatio,
		isLarge: (fontSizePx, bold) => isLargeText(fontSizePx * PX_TO_PT, bold),
		required: requiredContrast,
		levelLabel: (level) => level,
	},
}

const ROLE_FIX: Record<TextRole, string> = {
	"tick label": "Change the tick label color under the axis options.",
	"data label":
		"Change the data label color, or give the labels a background, under Data labels.",
	annotation: "Change the annotation's text color, or its box fill.",
	caption: "Change the caption color under Titles.",
	title: "Change the title color under Titles.",
	"legend text": "Change the legend text color under Legend.",
	"facet title": "Change the facet title color under Titles.",
	text: "Change this text's color in the sidebar.",
}

const ROLE_SIZE_FIX: Record<TextRole, string> = {
	"tick label": "Raise the tick label size under the axis options.",
	"data label": "Raise the data label size under Data labels.",
	annotation: "Raise the annotation's font size.",
	caption: "Raise the caption size under Titles.",
	title: "Raise the title size under Titles.",
	"legend text": "Raise the legend text size under Legend.",
	"facet title": "Raise the facet title size under Titles.",
	text: "Raise this text's size in the sidebar.",
}

const effectiveBackground = (layers: BackgroundLayer[]): string | null => {
	const base = layers.at(-1)
	if (!base) return null
	// Composite bottom-up; the bottom layer is treated as opaque.
	let bg = compositeOver(base.color, 1, "#ffffff")
	for (const l of layers.slice(0, -1).reverse()) {
		bg = compositeOver(l.color, l.alpha, bg)
	}
	return bg
}

const textTarget = (t: TextSample): AccessibilityTarget => ({
	kind: t.kind,
	id: t.id,
	bbox: t.bbox,
})

const roleNoun = (role: TextRole, n: number): string =>
	n === 1 ? role : role === "text" ? "texts" : `${role}s`

/** Text whose glyphs ignore their fill — emoji and other pictographs
 *  paint in their own colors, so a contrast ratio from the fill is
 *  meaningless. Needs at least one letter or digit to be measured. */
const hasMeasurableGlyphs = (s: string): boolean => /[\p{L}\p{N}]/u.test(s)

/** Rule 1 — text contrast, measured with `model`, grouped by role,
 *  background and level so twelve failing tick labels make one finding
 *  (quoting the worst offender) with twelve targets. */
const textContrastFindings = (
	texts: TextSample[],
	level: ContrastLevel,
	model: ContrastModel
): AccessibilityFinding[] => {
	type Group = {
		role: TextRole
		bgLabel: string
		/** The group's lowest contrast, in the model's unit. */
		value: number
		aaaOnly: boolean
		items: TextSample[]
	}
	const groups = new Map<string, Group>()
	for (const t of texts) {
		if (!hasMeasurableGlyphs(t.text) || t.alpha <= 0) continue
		const bg = effectiveBackground(t.background)
		if (!bg) continue
		const fg = compositeOver(t.color, t.alpha, bg)
		const value = model.measure(fg, bg)
		const large = model.isLarge(t.fontSizePx, t.bold)
		let aaaOnly: boolean
		if (value < model.required("AA", large)) aaaOnly = false
		else if (level === "AAA" && value < model.required("AAA", large)) aaaOnly = true
		else continue
		const bgLabel = t.background[0]?.label ?? "its background"
		const key = [t.role, bgLabel, aaaOnly].join("\u0000")
		const g = groups.get(key)
		if (!g) {
			groups.set(key, { role: t.role, bgLabel, value, aaaOnly, items: [t] })
		} else {
			g.items.push(t)
			// Lead with the worst offender.
			if (value < g.value) {
				g.value = value
				g.items.unshift(g.items.pop() as TextSample)
			}
		}
	}
	return [...groups.values()].map((g, n) => {
		const count = g.items.length
		const worst = quote(g.items[0]?.text ?? "")
		const who =
			count === 1
				? `The ${g.role} ${worst} is`
				: `${count} ${roleNoun(g.role, count)} are`
		// "the mark behind it" → "… behind them" for a group.
		const against = count === 1 ? g.bgLabel : g.bgLabel.replace(/\bit$/, "them").replace(/^its /, "their ")
		return {
			id: `text-contrast-${n}`,
			rule: "text-contrast",
			level: g.aaaOnly ? "fail-aaa" : "fail",
			message: `${who} too low contrast against ${against}`,
			suggestion: ROLE_FIX[g.role],
			targets: g.items.map(textTarget),
		}
	})
}

/** Rule 5 — small text. */
const smallTextFindings = (texts: TextSample[]): AccessibilityFinding[] => {
	const groups = new Map<string, { role: TextRole; fail: boolean; items: TextSample[] }>()
	for (const t of texts) {
		if (!t.text.trim() || t.fontSizePx <= 0) continue
		const pt = t.fontSizePx * PX_TO_PT
		if (pt >= SMALL_TEXT_ADVISORY_PT) continue
		const fail = pt < SMALL_TEXT_FAIL_PT
		const key = `${t.role}\u0000${fail}`
		const g = groups.get(key)
		if (g) g.items.push(t)
		else groups.set(key, { role: t.role, fail, items: [t] })
	}
	return [...groups.values()].map((g, n) => {
		const count = g.items.length
		const who =
			count === 1
				? `The ${g.role} ${quote(g.items[0]?.text ?? "")} is`
				: `${count} ${roleNoun(g.role, count)} are`
		return {
			id: `small-text-${n}`,
			rule: "small-text",
			level: g.fail ? "fail" : "advisory",
			message: `${who} too small`,
			suggestion: ROLE_SIZE_FIX[g.role],
			targets: g.items.map(textTarget),
		}
	})
}

/** Most confusable-pair findings listed individually; the rest fold into
 *  one summary finding so a 12-color palette doesn't bury everything else. */
const MAX_PAIR_FINDINGS = 6

const paletteFindings = (
	hue: NonNullable<AccessibilityInput["hue"]>,
	input: Pick<AccessibilityInput, "secondCues">
): AccessibilityFinding[] => {
	if (!hue.discrete || hue.levels.length < 2) return []
	const pairs = findConfusablePairs(hue.levels.map((l) => l.color))
	const shown = pairs.slice(0, MAX_PAIR_FINDINGS)
	const findings: AccessibilityFinding[] = shown.flatMap((p, n) => {
		const a = hue.levels[p.i]
		const b = hue.levels[p.j]
		if (!a || !b) return []
		const asIs = p.visions[0] === "normal"
		const finding: AccessibilityFinding = {
			id: `palette-${n}`,
			rule: "palette-distinguishable",
			level: "advisory",
			message: asIs
				? `The ${hue.field} colors for ${quote(a.value)} and ${quote(b.value)} are too similar`
				: `The ${hue.field} colors for ${quote(a.value)} and ${quote(b.value)} aren't colorblind friendly`,
			suggestion:
				cueChannels(input).length > 0
					? `Pick a more distinct color for one of them in the Color options, or also map the field to ${cueChannels(input).join(" or ")}.`
					: "Pick a more distinct color for one of them in the Color options.",
			targets: [...a.targets, ...b.targets],
		}
		return [finding]
	})
	const rest = pairs.length - shown.length
	if (rest > 0) {
		findings.push({
			id: "palette-more",
			rule: "palette-distinguishable",
			level: "advisory",
			message: `${rest} more ${plural(rest, "pair")} of ${hue.field} colors aren't colorblind friendly`,
			suggestion: `With this many levels, color alone can't stay distinct; consider ${joinOr([
				"fewer levels",
				...cueChannels(input),
				"direct data labels",
			])}.`,
			targets: hue.targets,
		})
	}
	return findings
}

/** The channels that can add a second cue on this chart, in the order the
 *  advice names them (`AccessibilityInput.secondCues`). */
const cueChannels = (input: Pick<AccessibilityInput, "secondCues">): string[] => {
	const cues = input.secondCues ?? { shape: true, pattern: true }
	return [...(cues.pattern ? ["Pattern"] : []), ...(cues.shape ? ["Shape"] : [])]
}

/** "a", "a or b", "a, b, or c". */
const joinOr = (items: readonly string[]): string =>
	items.length <= 2 ? items.join(" or ") : `${items.slice(0, -1).join(", ")}, or ${items.at(-1)}`

/** Whether the chart mode's `canvas.shapeRole` draws the Shape channel as
 *  per-mark glyphs. Only then can a Shape mapping tell color levels apart:
 *  cell modes (bars, tiles, hexbins) read only the outline width, outline
 *  modes (wedges, regions, layout shapes) draw no glyph, areas ignore it. */
export const shapeDrawsGlyphs = (
	shapeRole: "glyph" | "cell" | "outline" | "none"
): boolean => shapeRole === "glyph"

/** Whether a Pattern mapping on the color field actually draws distinct
 *  patterns for its levels. On a drawn line (`connectionRole` "line" with a
 *  Connection field) — and on scatter line segments in dash mode
 *  (`segmentDash`, see `resolveSegmentPatternContext`) — Pattern becomes
 *  the DASH, read from `dashOverrides` (a custom dasharray counts as a
 *  dash); everywhere else it is the mark's fill pattern, from `overrides`.
 *  A level set to "none" draws plain — two or more such levels can't be
 *  told apart by pattern. */
export const patternDistinguishesLevels = ({
	levels,
	connectionRole,
	connectionMapped,
	segmentDash = false,
	overrides,
	dashOverrides,
	customDashOverrides,
	defaultToNone = false,
}: {
	levels: readonly string[]
	connectionRole: "line" | "layer" | "polygon" | "key" | "none"
	connectionMapped: boolean
	segmentDash?: boolean
	overrides?: Readonly<Record<string, number | "none">>
	dashOverrides?: Readonly<Record<string, number | "none">>
	customDashOverrides?: Readonly<Record<string, string>>
	/** A level with no pick draws plain (a fill target's picks — the
	 *  intervals' bodies — rather than the points' auto-cycled ones). */
	defaultToNone?: boolean
}): boolean => {
	if (levels.length < 2) return false
	const dash = (connectionRole === "line" && connectionMapped) || segmentDash
	const map = dash ? dashOverrides : overrides
	const plain = levels.filter((v) =>
		defaultToNone
			? typeof map?.[v] !== "number"
			: map?.[v] === "none" && !(dash && customDashOverrides?.[v]?.trim())
	)
	return plain.length < 2
}

/** Contrast between two adjacent marks that WCAG (G183, 1.4.1) accepts as
 *  a cue beyond hue: at 3:1 the levels still separate in grayscale. */
export const LIGHTNESS_CUE_CONTRAST = 3

/** True when every pair of colors differs by at least 3:1 in luminance
 *  contrast — they'd still read apart in the black-and-white preview, so
 *  hue isn't the only cue. */
export const lightnessDistinguishes = (colors: readonly string[]): boolean =>
	colors.every((a, i) =>
		colors.every(
			(b, j) => j <= i || contrastRatio(a, b) >= LIGHTNESS_CUE_CONTRAST
		)
	)

const colorOnlyFindings = (input: AccessibilityInput): AccessibilityFinding[] => {
	const { hue, redundantEncoding: r } = input
	if (!hue || !hue.discrete || hue.levels.length < 2) return []
	if (r.shape || r.pattern || r.dataLabels || r.position) return []
	if (lightnessDistinguishes(hue.levels.map((l) => l.color))) return []
	return [
		{
			id: "color-only",
			rule: "color-only",
			level: "advisory",
			message: `Color is the only thing that tells the ${hue.levels.length} ${hue.field} levels apart`,
			// Only the channels that can act on what is drawn: no Shape where
			// no point glyph draws (an interval Box, a candlestick).
			suggestion:
				cueChannels(input).length > 0
					? `Also map the field to ${cueChannels(input).join(" or ")}, or label the marks directly with data labels.`
					: "Label the marks directly with data labels.",
			targets: hue.targets,
		},
	]
}

const redGreenFindings = (input: AccessibilityInput): AccessibilityFinding[] => {
	const { hue } = input
	if (!hue?.ordered || !hue.ends) return []
	const [lo, hi] = hue.ends
	if (!isRedGreenRamp(lo, hi)) return []
	return [
		{
			id: "red-green-ramp",
			rule: "red-green-ramp",
			level: "advisory",
			message: `The ${hue.field} color scale isn't colorblind friendly`,
			suggestion: "Use a palette that runs light-to-dark.",
			targets: hue.targets,
		},
	]
}

const faintMarkFindings = (input: AccessibilityInput): AccessibilityFinding[] => {
	const out: AccessibilityFinding[] = []
	const { lowOpacity, lineThicknessPx, dataOutlineWidthPx } = input.marks
	if (lowOpacity && lowOpacity.value < FAINT_OPACITY) {
		out.push({
			id: "faint-opacity",
			rule: "faint-marks",
			level: "advisory",
			message: "Some marks may be too faint to see",
			suggestion: `Keep data marks at ${Math.round(FAINT_OPACITY * 100)}% opacity or more.`,
			targets: input.plotTargets,
		})
	}
	if (lineThicknessPx !== null && lineThicknessPx < THIN_STROKE_PX) {
		out.push({
			id: "thin-lines",
			rule: "faint-marks",
			level: "advisory",
			message: "Data lines are too thin for low vision readers",
			suggestion: "Raise the line thickness to at least 1px in the line options.",
			targets: input.plotTargets,
		})
	}
	if (dataOutlineWidthPx !== null && dataOutlineWidthPx > 0 && dataOutlineWidthPx < THIN_STROKE_PX) {
		out.push({
			id: "thin-outlines",
			rule: "faint-marks",
			level: "advisory",
			message: "Mark outlines vary by color but are too thin for low vision readers",
			suggestion: "Raise the outline width to at least 1px in the Shape options.",
			targets: input.plotTargets,
		})
	}
	return out
}

const hoverOnlyFindings = (input: AccessibilityInput): AccessibilityFinding[] =>
	input.tooltipsEnabled && !input.dataLabelsShown
		? [
				{
					id: "hover-only",
					rule: "hover-only",
					level: "advisory",
					message:
						"Exact values are only shown in hover tooltips, which keyboard and screen-reader users can't reach",
					suggestion:
						"Show the key values as data labels, or share the data table alongside the chart.",
					targets: input.plotTargets,
				},
			]
		: []

const titleFindings = (input: AccessibilityInput): AccessibilityFinding[] => {
	const out: AccessibilityFinding[] = []
	for (const axis of ["x", "y"] as const) {
		const state = input.axes[axis]
		if (state === null || state === "shown") continue
		const name = axis.toUpperCase()
		out.push({
			id: `axis-title-${axis}`,
			rule: "missing-titles",
			level: "advisory",
			message:
				state === "hidden"
					? `The ${name} axis title is hidden`
					: `The ${name} axis has no title`,
			suggestion:
				state === "hidden"
					? `Re-check the ${name} axis title under Titles → Titles shown.`
					: `Type ${axis === "x" ? "an" : "a"} ${name} axis title under Titles.`,
			targets: input.axisTitleTargets[axis].length
				? input.axisTitleTargets[axis]
				: input.plotTargets,
		})
	}
	input.legends.forEach((l, n) => {
		if (l.title === "shown") return
		out.push({
			id: `legend-title-${n}`,
			rule: "missing-titles",
			level: "advisory",
			message:
				l.title === "hidden"
					? `The legend for ${l.field} has its title hidden`
					: `The legend for ${l.field} has no title`,
			suggestion:
				l.title === "hidden"
					? "Re-check its title under Titles → Titles shown."
					: "Type a legend title under Legend.",
			targets: input.legendTargets,
		})
	})
	return out
}

/** Rule 9 — the screen-reader description. Fail when it says nothing
 *  (empty, or only the visual's name on an untitled chart); Advisory while
 *  it is still the automatic copy of the title. */
const descriptionFindings = (
	input: AccessibilityInput
): AccessibilityFinding[] => {
	const d = input.description
	if (!d) return []
	const text = d.text.trim()
	const justName =
		!d.hasTitle && text !== "" && text === d.visualName.trim()
	if (text === "" || justName) {
		return [
			{
				id: "description-missing",
				rule: "description",
				level: "fail",
				message:
					text === ""
						? "The chart has no screen-reader description"
						: `The screen-reader description is only the visual's name (${quote(text)}), so screen-reader users can't tell what the chart shows`,
				suggestion:
					text === ""
						? "Write a description under Accessibility, or give the chart a title under Titles."
						: "Write a description under Accessibility, or give the chart a title.",
				targets: input.plotTargets,
			},
		]
	}
	if (d.automatic && d.hasTitle) {
		return [
			{
				id: "description-automatic",
				rule: "description",
				level: "advisory",
				message:
					"The screen-reader description is the chart title; write a sentence that states the takeaway, under Accessibility",
				targets: input.plotTargets,
			},
		]
	}
	return []
}

const LEVEL_ORDER: Record<FindingLevel, number> = {
	fail: 0,
	"fail-aaa": 1,
	advisory: 2,
}

/** Every finding for the collected input, text contrast measured with the
 *  chosen model at the chosen level, ordered Fails → stricter-level-only
 *  fails → Advisories. */
export const evaluateAccessibility = (
	input: AccessibilityInput,
	level: ContrastLevel,
	algorithm: ContrastAlgorithm
): AccessibilityFinding[] => {
	const findings = [
		...textContrastFindings(input.texts, level, CONTRAST_MODELS[algorithm]),
		...smallTextFindings(input.texts),
		...(input.hue ? paletteFindings(input.hue, input) : []),
		...colorOnlyFindings(input),
		...redGreenFindings(input),
		...faintMarkFindings(input),
		...hoverOnlyFindings(input),
		...titleFindings(input),
		...descriptionFindings(input),
	]
	return findings
		.map((f, i) => ({ f, i }))
		.sort((a, b) => LEVEL_ORDER[a.f.level] - LEVEL_ORDER[b.f.level] || a.i - b.i)
		.map(({ f }) => f)
}

/** An input with nothing in it — the starting point for tests and for the
 *  overlay before the first collection. */
export const emptyAccessibilityInput = (): AccessibilityInput => ({
	texts: [],
	hue: null,
	redundantEncoding: { shape: false, pattern: false, dataLabels: false, position: false },
	dataLabelsShown: false,
	tooltipsEnabled: false,
	marks: { lowOpacity: null, lineThicknessPx: null, dataOutlineWidthPx: null },
	axes: { x: null, y: null },
	axisTitleTargets: { x: [], y: [] },
	legends: [],
	plotTargets: [],
	legendTargets: [],
	description: null,
})
