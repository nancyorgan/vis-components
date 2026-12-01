// Section-tint scale generator + contrast audit (no deps).
//
// Each tint's brand-50…1100 scale is the electric-indigo scale (the app's
// brand purple, tailwind.theme.css) hue-rotated in OKLCH to the tint's key
// hue, with every step's WCAG relative luminance held equal to the indigo
// step's (OKLab L solved by bisection; chroma = indigo chroma × the tint's
// chroma factor, clamped to the sRGB gamut). A few steps are then anchored
// on Nancy's picks (see ANCHORS) and the result is checked: luminance must
// fall step by step, and every pairing the sidebar draws is measured.
//
// Its output is the [data-vc-tint] block in src/styles/vis-components.css;
// after retuning a color here, paste the CSS it prints over that block.
//
// Run: node scripts/section-tints.mjs          → table + CSS block
//      node scripts/section-tints.mjs --json   → raw scales

// ---------------------------------------------------------------- color math
const hexToRgb = (hex) => {
	const h = hex.replace("#", "")
	const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h
	return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) / 255)
}
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
const rgbToHex = (rgb) =>
	"#" +
	rgb
		.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0"))
		.join("")
const lum = (hex) => {
	const [r, g, b] = hexToRgb(hex).map(toLin)
	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
	const la = lum(a)
	const lb = lum(b)
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
const linToOklab = ([r, g, b]) => {
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
	]
}
const oklabToLin = ([L, a, b]) => {
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
	]
}
const hexToOklch = (hex) => {
	const [L, a, b] = linToOklab(hexToRgb(hex).map(toLin))
	return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360]
}
const oklchToLin = ([L, C, h]) => {
	const r = (h * Math.PI) / 180
	return oklabToLin([L, C * Math.cos(r), C * Math.sin(r)])
}
const inGamut = (lin) => lin.every((c) => c >= -1e-6 && c <= 1 + 1e-6)
const linLum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const linToHex = (lin) => rgbToHex(lin.map((c) => toGam(Math.min(1, Math.max(0, c)))))

/** OKLab L at which (C, h) reaches WCAG luminance Y. */
const solveL = (C, h, Y) => {
	let lo = 0
	let hi = 1
	for (let i = 0; i < 60; i++) {
		const mid = (lo + hi) / 2
		if (linLum(oklchToLin([mid, C, h])) < Y) lo = mid
		else hi = mid
	}
	return (lo + hi) / 2
}
/** Hue h at luminance Y with the most chroma ≤ C0 that stays in sRGB. */
const matchLum = (Y, C0, h) => {
	const at = (C) => oklchToLin([solveL(C, h, Y), C, h])
	if (inGamut(at(C0))) return linToHex(at(C0))
	let lo = 0
	let hi = C0
	for (let i = 0; i < 50; i++) {
		const mid = (lo + hi) / 2
		if (inGamut(at(mid))) lo = mid
		else hi = mid
	}
	return linToHex(at(lo))
}
/** Same hue, nudged in OKLab L until `fg` reaches `target` contrast on `bg`. */
const nudge = (fg, bg, target, dir /* -1 darker, +1 lighter */) => {
	let [L, C, h] = hexToOklch(fg)
	let hex = fg
	while (contrast(hex, bg) < target && L > 0 && L < 1) {
		L += dir * 0.002
		const lin = oklchToLin([L, C, h])
		let c = C
		let l2 = lin
		while (!inGamut(l2) && c > 0) {
			c -= 0.002
			l2 = oklchToLin([L, c, h])
		}
		hex = linToHex(l2)
	}
	return hex
}
/** CSS color-mix(in srgb, a p, b) — p is a's share (0..1). */
const mixSrgb = (a, b, p) => {
	const A = hexToRgb(a)
	const B = hexToRgb(b)
	return rgbToHex(A.map((c, i) => c * p + B[i] * (1 - p)))
}
/** a at alpha `al` composited over opaque bg. */
const over = (a, al, bg) => mixSrgb(a, bg, al)

// ------------------------------------------------------------------- inputs
const STEPS = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950", "1000", "1100"]
const INDIGO = {
	50: "#f4f3ff", 100: "#e6e9fe", 200: "#d6daff", 300: "#afb4fd", 400: "#848bfd",
	500: "#4d5bff", 600: "#3443f7", 700: "#2335e3", 800: "#1b2bbf", 900: "#15229c",
	950: "#08156a", 1000: "#060e4c", 1100: "#050632",
}
// Surfaces the sidebar draws on.
const SIDEBAR = "#fafafa" // --color-vc-sidebar
const WHITE = "#ffffff"
const BLACK = "#000000"
const STONE_100 = "#f3f5f7"
const STONE_400 = "#bfbcb9" // .dark .vc-help
const STONE_600 = "#666462" // .vc-muted
const DARK_SIDEBAR = "#1a1817" // stone-900, the app's dark surface (.vc-faint note)
// Purple's dark panel: stone-800 @ 50% (rgb 41 37 36) over the dark surface.
const PURPLE_DARK_PANEL = over("#292524", 0.5, DARK_SIDEBAR)

// Nancy's picks (light) + the sketch's dark guesses (to be measured).
const TINTS = {
	purple: { key: "#4433ff", panel: "#ebedff", ink: "#4433ff", darkKey: null, darkPanel: PURPLE_DARK_PANEL },
	blue: { key: "#038dff", panel: "#e1eeff", ink: "#0060e6", darkKey: "#74b0ff", darkPanel: "#19283f" },
	green: { key: "#00a66e", panel: "#daf5e8", ink: "#00784f", darkKey: "#4fd6a0", darkPanel: "#15302a" },
	orange: { key: "#e86a00", panel: "#ffeedd", ink: "#ad4e00", darkKey: "#ffa24d", darkPanel: "#3a2614" },
	pink: { key: "#e0007a", panel: "#ffe4f2", ink: "#c9006e", darkKey: "#ff7cc4", darkPanel: "#3a1c2d" },
	maroon: { key: "#9b1c3c", panel: "#f7e3e7", ink: "#9b1c3c", darkKey: "#f08aa0", darkPanel: "#3a1a22" },
	black: { key: "#292524", panel: "#e9e7e5", ink: "#292524", darkKey: "#f5f5f4", darkPanel: "#3d3835" },
}

// --------------------------------------------------------------- the scales
const indigoLch = Object.fromEntries(STEPS.map((s) => [s, hexToOklch(INDIGO[s])]))
const indigoY = Object.fromEntries(STEPS.map((s) => [s, lum(INDIGO[s])]))

/** Indigo step whose luminance is nearest the key's. */
const nearestStep = (hex) =>
	STEPS.reduce((best, s) =>
		Math.abs(indigoY[s] - lum(hex)) < Math.abs(indigoY[best] - lum(hex)) ? s : best
	)

/** Luminance-matched, hue-rotated scale. `hue` is a number or a function
 *  of the step's luminance. */
const matched = (hue, factor, Yof = (s) => indigoY[s]) =>
	Object.fromEntries(
		STEPS.map((s) => [
			s,
			matchLum(Yof(s), indigoLch[s][1] * factor, typeof hue === "function" ? hue(Yof(s)) : hue),
		])
	)

/** Hue that slides from the key's (at the key's luminance and lighter) to
 *  the ink's (at the ink's luminance and darker) — only blue's two picks
 *  differ by more than a degree (252.8° → 260.1°), and holding the key's
 *  greener hue starved the dark steps of chroma. */
const hueRamp = (key, ink) => {
	const [, , hk] = hexToOklch(key)
	const [, , hi] = hexToOklch(ink)
	const Yk = lum(key)
	const Yi = lum(ink)
	const d = ((hi - hk + 540) % 360) - 180
	return (Y) => {
		if (Y >= Yk || Yk === Yi) return hk
		if (Y <= Yi) return (hk + d + 360) % 360
		return (hk + d * ((Yk - Y) / (Yk - Yi)) + 360) % 360
	}
}

/** Geometric luminance steps from Ya (exclusive) down to Yb over n steps. */
const geo = (Ya, Yb, n) => Array.from({ length: n }, (_, i) => Ya * (Yb / Ya) ** ((i + 1) / (n + 1)))

const build = (id) => {
	const t = TINTS[id]
	const [, keyC, keyH] = hexToOklch(t.key)
	const near = nearestStep(t.key)
	// Vivid picks keep the indigo's chroma (gamut permitting); the muted
	// ones (maroon, black) scale it down by how much less chroma the key
	// has than the indigo step at the key's luminance.
	const factor = Math.min(1, keyC / indigoLch[near][1])
	const ramp = hueRamp(t.key, t.ink)
	const light = matched(ramp, factor)
	const notes = [`hue ${keyH.toFixed(1)}°, chroma ×${factor.toFixed(3)} (key nearest indigo-${near})`]

	let dark = null // per-step overrides that apply under .dark only
	let ink = t.ink
	let darkKey = t.darkKey
	let darkInk = t.darkKey

	// Purple's row is the reference: what the app draws today. Its section
	// header / group headers have no dark variant, so in dark they stay #4433ff.
	if (id === "purple") return { id, light: { ...INDIGO }, dark, ink, darkKey: t.key, darkInk: t.key, factor, notes }

	// Text inside a tinted panel: the helper shade, nudged darker only if
	// it measures under 4.5:1 on the panel fill.
	if (contrast(ink, t.panel) < 4.5) {
		const before = ink
		ink = nudge(ink, t.panel, 4.5, -1)
		notes.push(`ink ${before} → ${ink} (was ${contrast(before, t.panel).toFixed(2)}:1 on panel)`)
	}

	if (id !== "black") {
		// 500 = the white-text fill (buttons, toggle-on). Vivid picks anchor
		// it on the ink (AA with white); maroon's key is already dark enough.
		light[500] = id === "maroon" ? t.key : ink
		if (id === "maroon") {
			// The key sits at indigo-700's luminance, so 600…950 are re-spaced
			// geometrically below it, and 400 lifts to the lowest luminance
			// that still reads as dark-mode link text (≥ 4.5:1 on stone-900).
			const Ys = geo(lum(t.key), indigoY[1000], 5)
			;["600", "700", "800", "900", "950"].forEach((s, i) => {
				light[s] = matchLum(Ys[i], indigoLch[s][1] * factor, keyH)
			})
			const Y400 = 4.6 * (lum(DARK_SIDEBAR) + 0.05) - 0.05
			light[400] = matchLum(Math.max(Y400, Math.sqrt(lum(t.darkKey) * lum(t.key))), indigoLch[400][1] * factor, keyH)
			// Dark mode fills buttons / toggle-on with 600 (500 on the top
			// bevel): the re-spaced near-black maroon all but vanished on the
			// dark sidebar (1.8:1), so .dark lifts 500…700 back to the
			// luminance-matched steps — the same weight purple's fills have.
			const m = matched(keyH, factor)
			dark = { 500: m[500], 600: m[600], 700: m[700] }
			notes.push(`dark 500/600/700 lifted to matched ${m[500]} ${m[600]} ${m[700]}`)
		}
		// 300 = the dark-mode key (chevron, links, focus ring in dark use
		// brand-300), nudged lighter until it holds 4.5:1 on BOTH dark
		// surfaces.
		let dk = darkKey
		dk = nudge(dk, DARK_SIDEBAR, 4.5, +1)
		dk = nudge(dk, t.darkPanel, 4.5, +1)
		if (dk !== darkKey) notes.push(`dark key ${darkKey} → ${dk}`)
		darkKey = dk
		darkInk = dk
		light[300] = dk
	} else {
		// Black: neutral (stone-hued) scale. Light mode anchors the fills on
		// the near-black key so a "selected" toggle / primary button is a
		// solid black chip against white off-state toggles; 400 (the
		// button's top bevel) sits a short step above it. Dark mode can't
		// use near-black fills on a near-black sidebar, so .dark re-points
		// the whole scale to the luminance-matched neutrals, with the top
		// steps lifted to the near-white dark key.
		const neutral = { ...light }
		light[500] = t.key
		const Yk = lum(t.key)
		const below = geo(Yk, 0.0008, 6)
		;["600", "700", "800", "900", "950", "1000"].forEach((s, i) => {
			light[s] = matchLum(below[i], indigoLch[s][1] * factor, keyH)
		})
		light[1100] = "#000000"
		// Bevel: same ratio to 500 as purple's 400:500 (≈1.6).
		const bevel = contrast(INDIGO[400], INDIGO[500])
		light[400] = matchLum(bevel * (Yk + 0.05) - 0.05, indigoLch[400][1] * factor, keyH)
		dark = { ...neutral }
		darkKey = "#e7e5e4"
		darkInk = darkKey
		dark[300] = darkKey
		dark[200] = "#f5f5f4"
		dark[100] = "#fafaf9"
		dark[50] = "#ffffff"
		notes.push(`dark key ${t.darkKey} → ${darkKey} (= dark 300; 200 keeps ${t.darkKey})`)
	}
	return { id, light, dark, ink, darkKey, darkInk, factor, notes }
}

const RESULTS = Object.fromEntries(Object.keys(TINTS).map((id) => [id, build(id)]))

// ------------------------------------------------------------------- checks
const monotonic = (scale) => {
	const bad = []
	for (let i = 1; i < STEPS.length; i++)
		if (!(lum(scale[STEPS[i]]) < lum(scale[STEPS[i - 1]])))
			bad.push(`${STEPS[i - 1]}→${STEPS[i]}`)
	return bad
}

const fmt = (x) => x.toFixed(2)
const flag = (x, min) => (x >= min ? fmt(x) : `${fmt(x)}✗`)

const rows = []
for (const [id, r] of Object.entries(RESULTS)) {
	const t = TINTS[id]
	const L = r.light
	const D = { ...L, ...(r.dark ?? {}) }
	const darkPanel = t.darkPanel
	const hoverOffBg = mixSrgb(r.ink, WHITE, 0.12) // .vc-toggle-off:hover on a panel (white off bg)
	const darkOffBg = over(r.darkInk ?? r.darkKey, 0.18, darkPanel) // .dark .vc-toggle-off in a panel
	rows.push({
		id,
		// light
		"key/sidebar": contrast(t.key, SIDEBAR),
		"ink/panel": contrast(r.ink, t.panel),
		"ink/off-hover": contrast(r.ink, hoverOffBg),
		"muted/panel": contrast(STONE_600, t.panel),
		"white/500": contrast(WHITE, L[500]),
		"white/500hov": contrast(WHITE, mixSrgb(BLACK, L[500], 0.1)),
		"white/600": contrast(WHITE, L[600]),
		"500/100": contrast(L[500], L[100]),
		"500/sidebar": contrast(L[500], SIDEBAR),
		// dark
		"dkey/dsidebar": contrast(r.darkKey, DARK_SIDEBAR),
		"dink/dpanel": contrast(r.darkInk ?? r.darkKey, darkPanel),
		"200/doff": contrast(D[200], darkOffBg),
		"300/dpanel": contrast(D[300], darkPanel),
		"400/dsidebar": contrast(D[400], DARK_SIDEBAR),
		"white/d500": contrast(WHITE, D[500]),
		"white/d600": contrast(WHITE, D[600]),
		"st100/d600": contrast(STONE_100, D[600]),
		"st400/dpanel": contrast(STONE_400, darkPanel),
		"d600/dsidebar": contrast(D[600], DARK_SIDEBAR),
		"dpanel/dsidebar": contrast(darkPanel, DARK_SIDEBAR),
	})
}

if (process.argv.includes("--json")) {
	console.log(JSON.stringify(RESULTS, null, 2))
	process.exit(0)
}

const MIN = {
	"key/sidebar": 3, "ink/panel": 4.5, "ink/off-hover": 4.5, "muted/panel": 4.5,
	"white/500": 4.5, "white/500hov": 4.5, "white/600": 4.5, "500/100": 4.5, "500/sidebar": 4.5,
	"dkey/dsidebar": 4.5, "dink/dpanel": 4.5, "200/doff": 4.5, "300/dpanel": 4.5, "400/dsidebar": 4.5,
	"white/d500": 4.5, "white/d600": 4.5, "st100/d600": 4.5, "st400/dpanel": 4.5, "d600/dsidebar": 0, "dpanel/dsidebar": 0,
}
const cols = Object.keys(MIN)
console.log("Contrast (✗ = under the bar: 3:1 for the key as a glyph/border, 4.5:1 for text)\n")
const lightCols = cols.slice(0, 9)
const darkCols = cols.slice(9)
const table = (cs) => {
	console.log("tint    " + cs.map((c) => c.padStart(14)).join(""))
	for (const r of rows) console.log(r.id.padEnd(8) + cs.map((c) => flag(r[c], MIN[c]).padStart(14)).join(""))
	console.log()
}
console.log("LIGHT (sidebar #fafafa)")
table(lightCols)
console.log(`DARK (surface stone-900 ${DARK_SIDEBAR})`)
table(darkCols)

for (const r of Object.values(RESULTS)) {
	const mono = monotonic(r.light)
	const monoD = r.dark ? monotonic({ ...r.light, ...r.dark }) : []
	console.log(
		`${r.id}: ${r.notes.join("; ")}` +
			(mono.length ? ` | light NOT monotonic at ${mono}` : " | light monotonic") +
			(r.dark ? (monoD.length ? ` | dark NOT monotonic at ${monoD}` : " | dark monotonic") : "")
	)
}
console.log()

// ---------------------------------------------------------------------- CSS
const css = []
for (const [id, r] of Object.entries(RESULTS)) {
	if (id === "purple") continue
	const t = TINTS[id]
	css.push(`\t[data-vc-tint="${id}"] {`)
	css.push(`\t\t--vc-tint-key: ${t.key};`)
	css.push(`\t\t--vc-tint-ink: ${r.ink};`)
	css.push(`\t\t--color-vc-option-panel: ${t.panel};`)
	for (const s of STEPS) css.push(`\t\t--color-brand-${s}: ${r.light[s]};`)
	css.push(`\t}`)
	css.push(`\t.dark [data-vc-tint="${id}"] {`)
	css.push(`\t\t--vc-tint-key: ${r.darkKey};`)
	css.push(`\t\t--vc-tint-ink: ${r.darkInk};`)
	css.push(`\t\t--color-vc-option-panel-dark: ${t.darkPanel};`)
	if (r.dark)
		for (const s of STEPS)
			if (s in r.dark) css.push(`\t\t--color-brand-${s}: ${r.dark[s]};`)
	css.push(`\t}`)
}
console.log(css.join("\n"))
