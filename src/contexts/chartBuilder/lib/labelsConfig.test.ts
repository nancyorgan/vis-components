import { describe, expect, it } from "vitest"

import { ptToPx } from "./fontUnit"

import {
	chartTitlePrefixOf,
	DEFAULT_BASE_FONT_CONFIG,
	DEFAULT_GRADIENT_BAR_BORDER_COLOR,
	DEFAULT_GRADIENT_BAR_RADIUS,
	DEFAULT_GRADIENT_BAR_THICKNESS,
	DEFAULT_GRADIENT_BAR_TICK_COLOR,
	DEFAULT_LABELS_CONFIG,
	DEFAULT_LEGEND_CONFIG,
	facetTitleColorOf,
	withFacetTitleColorDefaults,
	hasChartTitle,
	fontWeightDisplayName,
	fontWeightOptionsFor,
	layerFacetOverride,
	legendChannelHiddenByDefault,
	legendSwatchOutlineColor,
	legendSwatchOutlineWidth,
	legendSwatchShape,
	resolveLegendSwatchOutlineColor,
	resolveLegendSwatchOutlineWidth,
	resolveLegendSwatchShape,
	resolveLegendSwatchSize,
	legendSwatchSize,
	migrateLabelsConfig,
	titlePlacementOf,
	titlePlacementPatch,
	titleWrapOf,
	titleWrapPatch,
	inheritedLegendPadding,
	resolveLegendHidden,
	resolveLegendPadding,
	resolveGradientBarStyle,
	withLegendPadding,
	resolveLegendTextFont,
	resolveTitleFont,
	resolveTitlePrefixFont,
	shownLegendTitle,
	visibleLabels,
	hasTooltipBoxOverride,
	resolveTooltipBox,
} from "./labelsConfig"

/** Migration regressions on this code path are silent — the user clicks
 *  alignment buttons in a fresh session, sees them work, then reloads
 *  the visual and the alignment is gone. These tests guard against that
 *  by asserting newly-added LabelsConfig fields round-trip through the
 *  migrate function. */
describe("migrateLabelsConfig", () => {
	it("preserves titleWraps when present, and defaults it to none", () => {
		const out = migrateLabelsConfig({
			...DEFAULT_LABELS_CONFIG,
			titleWraps: { facetTitle: 14, facetRowTitle: 8 },
		})
		expect(out.titleWraps).toEqual({ facetTitle: 14, facetRowTitle: 8 })
		const { titleWraps: _dropped, ...older } = DEFAULT_LABELS_CONFIG
		expect(migrateLabelsConfig(older).titleWraps).toEqual({})
	})

	it("preserves titleAlignments when present on the saved config", () => {
		const out = migrateLabelsConfig({
			title: "My chart",
			subtitle: "",
			xAxisTitle: "",
			yAxisTitle: "",
			legendTitles: {},
			fontOverrides: {},
			titleAlignments: { title: "left", xAxisTitle: "right" },
		})
		expect(out.titleAlignments).toEqual({
			title: "left",
			xAxisTitle: "right",
		})
	})

	it("preserves yAxisTitleHorizontal when present", () => {
		const out = migrateLabelsConfig({
			title: "",
			subtitle: "",
			xAxisTitle: "",
			yAxisTitle: "",
			legendTitles: {},
			fontOverrides: {},
			yAxisTitleHorizontal: true,
		})
		expect(out.yAxisTitleHorizontal).toBe(true)
	})

	it("preserves titleOffsets when present (e.g. facet panel title offset)", () => {
		// Regression: the export/embed path re-hydrates through this migration,
		// so a dropped titleOffsets made offsets vanish in the export preview
		// while the live editor (which never re-migrates) still showed them.
		const out = migrateLabelsConfig({
			title: "",
			subtitle: "",
			xAxisTitle: "",
			yAxisTitle: "",
			legendTitles: {},
			fontOverrides: {},
			titleOffsets: {
				facetPanelTitle: { x: 12, y: -8 },
				facetTitle: { x: 0, y: 4 },
			},
		})
		expect(out.titleOffsets).toEqual({
			facetPanelTitle: { x: 12, y: -8 },
			facetTitle: { x: 0, y: 4 },
		})
	})

	it("preserves titleAngles (facet-title Orientation) through migration", () => {
		const out = migrateLabelsConfig({
			title: "",
			subtitle: "",
			xAxisTitle: "",
			yAxisTitle: "",
			legendTitles: {},
			fontOverrides: {},
			titleAngles: { facetTitle: 90 },
		} as unknown as Parameters<typeof migrateLabelsConfig>[0])
		expect(out.titleAngles).toEqual({ facetTitle: 90 })
		// Its neighbours in the same "newer fields" group DO survive — the drop
		// is specific to titleAngles, not a whole-group regression.
		expect(out.titleAlignments).toEqual({})
		expect(out.titleOffsets).toEqual({})
		expect(out.titleVerticalAlignments).toEqual({})
	})

	it("preserves the Color-by-facet checkbox + per-value colors through migration", () => {
		const out = migrateLabelsConfig({
			title: "",
			subtitle: "",
			xAxisTitle: "",
			yAxisTitle: "",
			legendTitles: {},
			fontOverrides: {},
			facetTitleColorByValue: true,
			facetTitleColors: { East: "#ff0000", West: "#0000ff" },
		})
		expect(out.facetTitleColorByValue).toBe(true)
		expect(out.facetTitleColors).toEqual({
			East: "#ff0000",
			West: "#0000ff",
		})
	})

	it("defaults newer fields to safe values when absent (older saved visuals)", () => {
		// Simulates a visual saved BEFORE titleAlignments / yAxisTitleHorizontal
		// existed — migrate should fill in safe defaults, not leave them
		// undefined and crash downstream readers.
		const out = migrateLabelsConfig({
			title: "Legacy",
			subtitle: "",
			xAxisTitle: "",
			yAxisTitle: "",
			legendTitles: {},
			fontOverrides: {},
		})
		expect(out.titleAlignments).toEqual({})
		expect(out.yAxisTitleHorizontal).toBe(false)
		expect(out.titleOffsets).toEqual({})
		expect(out.facetTitleColorByValue).toBe(false)
		expect(out.facetTitleColors).toEqual({})
	})

	it("returns the full DEFAULT_LABELS_CONFIG shape on null input", () => {
		const out = migrateLabelsConfig(null)
		expect(out.title).toBe("")
		expect(out.titleAlignments).toBeDefined()
		expect(out.yAxisTitleHorizontal).toBe(false)
	})
})

/** "Color by facet" gates at LOOKUP time: stored colors survive an unchecked
 *  box (so re-checking restores the picks) but must not paint anything. */
describe("facetTitleColorOf", () => {
	it("returns the per-value color only while the checkbox is on", () => {
		const colors = { East: "#ff0000" }
		expect(
			facetTitleColorOf(
				{ facetTitleColorByValue: true, facetTitleColors: colors },
				"East"
			)
		).toBe("#ff0000")
		expect(
			facetTitleColorOf(
				{ facetTitleColorByValue: false, facetTitleColors: colors },
				"East"
			)
		).toBeUndefined()
		expect(
			facetTitleColorOf({ facetTitleColors: colors }, "East")
		).toBeUndefined()
	})

	it("returns undefined for unmapped values and null keys", () => {
		const labels = {
			facetTitleColorByValue: true,
			facetTitleColors: { East: "#ff0000" },
		}
		expect(facetTitleColorOf(labels, "West")).toBeUndefined()
		expect(facetTitleColorOf(labels, null)).toBeUndefined()
		expect(facetTitleColorOf(labels, undefined)).toBeUndefined()
	})
})

/** Linked defaults (marks' colors when the facet variable is the Color
 *  variable) sit UNDER the stored picks and stay behind the checkbox. */
describe("withFacetTitleColorDefaults", () => {
	it("lays defaults under stored picks; the checkbox still gates", () => {
		const labels = {
			facetTitleColorByValue: true,
			facetTitleColors: { East: "#ff0000" },
		}
		const merged = withFacetTitleColorDefaults(labels, {
			East: "#111111",
			West: "#222222",
		})
		expect(facetTitleColorOf(merged, "East")).toBe("#ff0000")
		expect(facetTitleColorOf(merged, "West")).toBe("#222222")
		expect(
			facetTitleColorOf(
				withFacetTitleColorDefaults({ facetTitleColors: {} }, { West: "#222222" }),
				"West"
			)
		).toBeUndefined()
	})

	it("returns the same object when there are no defaults", () => {
		const labels = { facetTitleColors: { East: "#ff0000" } }
		expect(withFacetTitleColorDefaults(labels, {})).toBe(labels)
	})
})

/** The grid-mode column / row facet-title strips layer their per-strip
 *  override on top of the shared `facetTitle` override. The merge has to keep
 *  the shared baseline for any sub-setting the strip hasn't touched — and a
 *  field "reset" surfaces as an explicit `undefined`, which must fall back to
 *  the baseline rather than blanking it. */
describe("layerFacetOverride", () => {
	it("returns undefined when neither side has anything set", () => {
		expect(layerFacetOverride(undefined, undefined)).toBeUndefined()
		expect(layerFacetOverride({}, {})).toBeUndefined()
	})

	it("uses the shared baseline when the strip has no override", () => {
		expect(layerFacetOverride({ weight: 700, size: 16 }, undefined)).toEqual({
			weight: 700,
			size: 16,
		})
	})

	it("layers strip overrides on top of the shared baseline", () => {
		expect(
			layerFacetOverride({ weight: 700, size: 16 }, { size: 20, italic: true })
		).toEqual({ weight: 700, size: 20, italic: true })
	})

	it("treats an explicitly-undefined strip field as 'inherit the baseline'", () => {
		// A field-level reset in the font editor emits `{ ...value, size: undefined }`.
		// That must not wipe the shared baseline's size.
		expect(
			layerFacetOverride({ size: 16, weight: 700 }, { size: undefined })
		).toEqual({ size: 16, weight: 700 })
	})
})

/** The Bold toggle was replaced by a numeric font-weight control. Visuals
 *  saved with the old boolean `bold` flag must keep their bold look by
 *  translating `bold: true` → `weight: 700` on load — in both the base font
 *  and any per-label override — while `bold: false` / absent leaves the
 *  weight unset so the slot keeps its default. */
describe("migrateLabelsConfig bold → weight", () => {
	it("translates a legacy bold base-font flag to weight 700", () => {
		const out = migrateLabelsConfig({
			title: "",
			subtitle: "",
			xAxisTitle: "",
			yAxisTitle: "",
			legendTitles: {},
			fontOverrides: {},
			baseFont: {
				titles: {
					family: "system-ui",
					primarySize: 20,
					subtitleSize: 14,
					secondarySize: 13,
					color: "#111",
					bold: true,
				},
				text: { family: "system-ui", size: 12, color: "#444", bold: false },
			},
		} as unknown as Parameters<typeof migrateLabelsConfig>[0])
		expect(out.baseFont.titles.weight).toBe(700)
		expect((out.baseFont.titles as Record<string, unknown>).bold).toBeUndefined()
		// bold: false leaves weight unset (inherits the slot default).
		expect(out.baseFont.text.weight).toBeUndefined()
	})

	it("translates a legacy bold per-label override to weight 700", () => {
		const out = migrateLabelsConfig({
			title: "",
			subtitle: "",
			xAxisTitle: "",
			yAxisTitle: "",
			legendTitles: {},
			fontOverrides: { title: { bold: true, size: 30 } },
		} as unknown as Parameters<typeof migrateLabelsConfig>[0])
		expect(out.fontOverrides.title).toEqual({ weight: 700, size: 30 })
	})
})

/** Mode-default legend visibility: flow / hierarchy modes declare
 *  `areaHiddenByDefault`, and the resolver folds it into the sparse
 *  `LegendConfig.hidden` map WITHOUT clobbering an explicit user choice.
 *  The Legend renderer and the sidebar panel both read through this, so a
 *  regression here desyncs the chart from its own "Legends shown" toggles. */
describe("resolveLegendHidden", () => {
	it("hides the area legend by default when the mode says so", () => {
		expect(resolveLegendHidden({}, { areaHiddenByDefault: true })).toEqual({
			"label:color": true,
			area: true,
		})
	})

	it("hides the data labels' Color legend in every chart (Nancy, 2026-12-11), else only what's stored", () => {
		expect(resolveLegendHidden({ hue: true }, {})).toEqual({ hue: true, "label:color": true })
		expect(resolveLegendHidden({ hue: true }, { areaHiddenByDefault: false })).toEqual({
			hue: true,
			"label:color": true,
		})
		// Already decided: the map as it is.
		const decided = { hue: true, "label:color": false }
		expect(resolveLegendHidden(decided, {})).toBe(decided)
	})

	it("respects an explicit user choice over the mode default", () => {
		// The user re-checked "Size" in a flow mode: stored `area: false`
		// must survive resolution (that's the whole point of storing false).
		expect(
			resolveLegendHidden({ area: false, "label:color": false }, { areaHiddenByDefault: true })
		).toEqual({ area: false, "label:color": false })
		expect(
			resolveLegendHidden({ area: true, "label:color": false }, { areaHiddenByDefault: true })
		).toEqual({ area: true, "label:color": false })
	})

	it("reports the per-channel default so the sidebar can keep the stored map sparse", () => {
		expect(legendChannelHiddenByDefault("area", { areaHiddenByDefault: true })).toBe(
			true
		)
		expect(legendChannelHiddenByDefault("area", {})).toBe(false)
		expect(legendChannelHiddenByDefault("hue", { areaHiddenByDefault: true })).toBe(
			false
		)
	})
})

describe("legendSwatchShape / legendSwatchSize", () => {
	it("resolves per-channel entries for every swatch-shape channel", () => {
		const cfg = {
			swatchShapes: {
				hue: 1,
				pattern: 2,
				opacity: "line",
				saturation: 3,
				brightness: 4,
				rug: "line",
			},
			swatchSizes: { pattern: 9 },
		} as const
		expect(legendSwatchShape(cfg, "pattern")).toBe(2)
		expect(legendSwatchShape(cfg, "opacity")).toBe("line")
		expect(legendSwatchShape(cfg, "saturation")).toBe(3)
		expect(legendSwatchShape(cfg, "brightness")).toBe(4)
		expect(legendSwatchSize(cfg, "pattern")).toBe(9)
	})

	it("untouched channels resolve to the default (null shape / null size)", () => {
		expect(legendSwatchShape({}, "pattern")).toBe(null)
		expect(legendSwatchShape({}, "saturation")).toBe(null)
		expect(legendSwatchSize({}, "opacity")).toBe(null)
	})

	it("hue — and only hue — falls back to the legacy global fields", () => {
		const legacy = { hueLegendSwatchShape: 5, hueLegendSwatchSize: 12 }
		expect(legendSwatchShape(legacy, "hue")).toBe(5)
		expect(legendSwatchSize(legacy, "hue")).toBe(12)
		expect(legendSwatchShape(legacy, "pattern")).toBe(null)
		expect(legendSwatchSize(legacy, "brightness")).toBe(null)
		// A per-channel hue entry supersedes the legacy global.
		expect(
			legendSwatchShape({ ...legacy, swatchShapes: { hue: 0 } }, "hue")
		).toBe(0)
	})
})

describe("legendSwatchOutlineColor / legendSwatchOutlineWidth", () => {
	it("per-channel entries win; unset resolves to null/none", () => {
		const cfg = {
			swatchOutlineColors: { pattern: "#ff0000" },
			swatchOutlineWidths: { pattern: 2 },
		}
		expect(legendSwatchOutlineColor(cfg, "pattern")).toBe("#ff0000")
		expect(legendSwatchOutlineWidth(cfg, "pattern")).toBe(2)
		expect(legendSwatchOutlineColor(cfg, "opacity")).toBe(null)
		expect(legendSwatchOutlineWidth(cfg, "opacity")).toBe(null)
	})

	it("legacy GLOBAL color/width fall back for EVERY channel (pre-per-section visuals)", () => {
		const legacy = { swatchOutlineColor: "#00ff00", swatchOutlineWidth: 3 }
		for (const ch of ["hue", "pattern", "opacity", "saturation", "rug"] as const) {
			expect(legendSwatchOutlineColor(legacy, ch)).toBe("#00ff00")
			expect(legendSwatchOutlineWidth(legacy, ch)).toBe(3)
		}
	})

	it("an explicit per-channel null/0 overrides a set global (reset-to-auto / hide)", () => {
		const cfg = {
			swatchOutlineColor: "#00ff00",
			swatchOutlineWidth: 3,
			swatchOutlineColors: { pattern: null },
			swatchOutlineWidths: { pattern: 0 },
		}
		expect(legendSwatchOutlineColor(cfg, "pattern")).toBe(null)
		expect(legendSwatchOutlineWidth(cfg, "pattern")).toBe(0)
		// Other channels keep the global.
		expect(legendSwatchOutlineColor(cfg, "opacity")).toBe("#00ff00")
		expect(legendSwatchOutlineWidth(cfg, "opacity")).toBe(3)
	})
})

/** The single source of truth for EVERY Weight picker (builder panels and the
 *  theme editor), so all pickers for one family must offer the same list. Two
 *  silent-drift risks it guards: a family whose picker offers a weight the
 *  loaded font can't render (DM Sans clamps 800/900 to 700 — the user picks
 *  "Black" and nothing changes), and a stored weight vanishing from its own
 *  picker after a family switch (blank select, and re-saving loses the value).
 *
 *  NOTE the legacy `bold` flag is NOT this function's business — the
 *  boolean → numeric-weight rule lives in the two *config* builders
 *  (`labelsFromTheme` in themeConfig.ts and `migrateLabelsConfig` here), each
 *  covered by its own tests. By the time a weight reaches this function it is
 *  already numeric, and the function only decides which numbers to OFFER. */
describe("fontWeightOptionsFor", () => {
	const values = (family?: string | null, current?: number | null) =>
		fontWeightOptionsFor(family, current).map((o) => o.value)

	it("a known family returns exactly its per-family weight list", () => {
		// Variable fonts: the full 100–900 ramp.
		expect(values("system-ui, sans-serif")).toEqual([
			100, 200, 300, 400, 500, 600, 700, 800, 900,
		])
		expect(values("Inter, system-ui, sans-serif")).toEqual([
			100, 200, 300, 400, 500, 600, 700, 800, 900,
		])
		// Static fonts that only ship regular + bold.
		expect(values("Georgia, 'Times New Roman', serif")).toEqual([400, 700])
		expect(values("ui-monospace, SFMono-Regular, Menlo, monospace")).toEqual([
			400, 700,
		])
		// DM Sans is loaded as a variable font at wght 300–700; 800/900 would
		// silently clamp, so they must not be offered.
		expect(values("'DM Sans', ui-sans-serif, sans-serif")).toEqual([
			300, 400, 500, 600, 700,
		])
		// DM Mono only ships 300/400/500.
		expect(values("'DM Mono', ui-monospace, monospace")).toEqual([300, 400, 500])
	})

	it("an unknown / missing family falls back to the safe middle range", () => {
		// Older saved configs carry custom stacks we don't recognize; the
		// fallback keeps a usable picker instead of an empty one.
		const FALLBACK = [300, 400, 500, 600, 700]
		expect(values("Comic Sans MS, cursive")).toEqual(FALLBACK)
		expect(values(undefined)).toEqual(FALLBACK)
		expect(values(null)).toEqual(FALLBACK)
		expect(values("")).toEqual(FALLBACK)
	})

	it("a stored weight outside the family's range is added, in sorted position", () => {
		// Saved 900 on Inter, then switched the family to DM Sans: without this
		// the select renders blank and the stored value is lost on next save.
		expect(values("'DM Sans', ui-sans-serif, sans-serif", 900)).toEqual([
			300, 400, 500, 600, 700, 900,
		])
		expect(values("Georgia, 'Times New Roman', serif", 500)).toEqual([
			400, 500, 700,
		])
		expect(values("Comic Sans MS, cursive", 100)).toEqual([
			100, 300, 400, 500, 600, 700,
		])
	})

	it("a stored weight already in the family's range is not duplicated", () => {
		expect(values("'DM Sans', ui-sans-serif, sans-serif", 700)).toEqual([
			300, 400, 500, 600, 700,
		])
		// null / undefined `current` means "nothing stored" — no extra entry.
		expect(values("Georgia, 'Times New Roman', serif", null)).toEqual([400, 700])
		expect(values("Georgia, 'Times New Roman', serif", undefined)).toEqual([
			400, 700,
		])
	})

	it("labels canonical weights by name, and off-ramp weights as bare 'Weight'", () => {
		expect(fontWeightOptionsFor("Georgia, 'Times New Roman', serif")).toEqual([
			{ value: 400, label: "Regular (400)" },
			{ value: 700, label: "Bold (700)" },
		])
		// A non-canonical stored weight (e.g. a variable-font 450) has no name.
		const opts = fontWeightOptionsFor("Georgia, 'Times New Roman', serif", 450)
		expect(opts.map((o) => o.label)).toEqual([
			"Regular (400)",
			"Weight (450)",
			"Bold (700)",
		])
		// Documenting a divergence rather than asserting it's right: the option
		// list says "Weight" for an unnamed value while the display-name helper
		// says the bare number. Both are only reachable via off-ramp weights.
		expect(fontWeightDisplayName(450)).toBe("450")
		expect(fontWeightDisplayName(700)).toBe("Bold")
	})

	it("never mutates the shared per-family list (the source-of-truth arrays)", () => {
		// The append path must copy — mutating would leak the stray weight into
		// every OTHER picker for that family for the rest of the session.
		fontWeightOptionsFor("'DM Mono', ui-monospace, monospace", 900)
		expect(values("'DM Mono', ui-monospace, monospace")).toEqual([300, 400, 500])
	})

	it("resolves user-library stacks through the extra table, built-ins first", () => {
		const extra = {
			"'Lora', Georgia, serif": [400, 500, 600, 700],
			// A (hypothetical) collision with a built-in stack must lose to it.
			"Georgia, 'Times New Roman', serif": [100],
		}
		expect(
			fontWeightOptionsFor("'Lora', Georgia, serif", null, extra).map(
				(o) => o.value
			)
		).toEqual([400, 500, 600, 700])
		expect(
			fontWeightOptionsFor(
				"Georgia, 'Times New Roman', serif",
				null,
				extra
			).map((o) => o.value)
		).toEqual([400, 700])
	})
})

// ── resolveTitleFont: axis-title (secondary) slot ───────────────────────────
// The theme's "Axis title" section writes per-slot family / color / style
// into `baseFont.titles.secondary*`. Only the secondary slot (axis + facet
// titles) reads them; every other tier keeps following the shared values.
describe("resolveTitleFont secondary slot", () => {
	const base = {
		...DEFAULT_BASE_FONT_CONFIG,
		titles: {
			...DEFAULT_BASE_FONT_CONFIG.titles,
			family: "Inter, system-ui, sans-serif",
			color: "#111111",
			italic: false,
			underline: false,
			secondaryFamily: "Georgia, 'Times New Roman', serif",
			secondaryColor: "#aa0000",
			secondaryItalic: true,
			secondaryUnderline: true,
		},
	}

	it("axis titles take the per-slot family / color / style", () => {
		const f = resolveTitleFont(base, "secondary", undefined)
		expect(f.family).toBe("Georgia, 'Times New Roman', serif")
		expect(f.color).toBe("#aa0000")
		expect(f.italic).toBe(true)
		expect(f.underline).toBe(true)
	})

	it("other tiers ignore the secondary slot", () => {
		for (const slot of ["primary", "subtitle", "legend"] as const) {
			const f = resolveTitleFont(base, slot, undefined)
			expect(f.family).toBe("Inter, system-ui, sans-serif")
			expect(f.color).toBe("#111111")
			expect(f.italic).toBe(false)
			expect(f.underline).toBe(false)
		}
	})

	it("unset secondary fields fall back to the shared title values", () => {
		const f = resolveTitleFont(
			{
				...base,
				titles: { ...base.titles, secondaryFamily: undefined,
					secondaryColor: undefined, secondaryItalic: undefined,
					secondaryUnderline: undefined, italic: true },
			},
			"secondary",
			undefined
		)
		expect(f.family).toBe("Inter, system-ui, sans-serif")
		expect(f.color).toBe("#111111")
		expect(f.italic).toBe(true)
		expect(f.underline).toBe(false)
	})

	it("per-visual overrides still win over the slot", () => {
		const f = resolveTitleFont(base, "secondary", {
			family: "Arial, sans-serif",
			color: "#00ff00",
			italic: false,
		})
		expect(f.family).toBe("Arial, sans-serif")
		expect(f.color).toBe("#00ff00")
		expect(f.italic).toBe(false)
		expect(f.underline).toBe(true)
	})
})

// ── resolveTitleFont: legend section title slot ─────────────────────────────
// The theme's "Legend text" section writes per-slot color / size / style into
// `baseFont.titles.legend*`. Only the legend slot reads them; size falls back
// to the axis-title (secondary) size when unset.
describe("resolveTitleFont legend slot", () => {
	const base = {
		...DEFAULT_BASE_FONT_CONFIG,
		titles: {
			...DEFAULT_BASE_FONT_CONFIG.titles,
			color: "#111111",
			secondarySize: 13,
			italic: false,
			underline: false,
			legendColor: "#0000aa",
			legendSize: 11,
			legendItalic: true,
			legendUnderline: true,
		},
	}

	it("legend titles take the per-slot color / size / style", () => {
		const f = resolveTitleFont(base, "legend", undefined)
		expect(f.color).toBe("#0000aa")
		expect(f.size).toBe(resolveTitleFont(base, "legend", { size: 11 }).size)
		expect(f.italic).toBe(true)
		expect(f.underline).toBe(true)
	})

	it("other tiers ignore the legend slot", () => {
		for (const slot of ["primary", "subtitle", "secondary"] as const) {
			const f = resolveTitleFont(base, slot, undefined)
			expect(f.color).toBe("#111111")
			expect(f.italic).toBe(false)
			expect(f.underline).toBe(false)
		}
		expect(resolveTitleFont(base, "secondary", undefined).size).toBe(
			resolveTitleFont(base, "secondary", { size: 13 }).size
		)
	})

	it("unset legend fields fall back to the shared values and secondary size", () => {
		const f = resolveTitleFont(
			{
				...base,
				titles: { ...base.titles, legendColor: undefined,
					legendSize: undefined, legendItalic: undefined,
					legendUnderline: undefined, italic: true },
			},
			"legend",
			undefined
		)
		expect(f.color).toBe("#111111")
		expect(f.size).toBe(resolveTitleFont(base, "secondary", undefined).size)
		expect(f.italic).toBe(true)
		expect(f.underline).toBe(false)
	})

	it("per-visual overrides still win over the slot", () => {
		const f = resolveTitleFont(base, "legend", {
			color: "#00ff00",
			size: 20,
			italic: false,
		})
		expect(f.color).toBe("#00ff00")
		expect(f.size).toBe(resolveTitleFont(base, "primary", { size: 20 }).size)
		expect(f.italic).toBe(false)
		expect(f.underline).toBe(true)
	})
})

/** Legend ENTRY labels (not the section titles above them): the shared body
 *  text font, then the theme's "Legend text" slot, then the per-visual
 *  override the Legend panel's "Legend text" subsection writes. */
describe("resolveLegendTextFont", () => {
	const base = {
		...DEFAULT_BASE_FONT_CONFIG,
		text: {
			...DEFAULT_BASE_FONT_CONFIG.text,
			family: "Shared, sans-serif",
			size: 12,
			color: "#111111",
			weight: 400,
			legendFamily: "Theme, sans-serif",
			legendSize: 10,
			legendColor: "#0000aa",
			legendWeight: 600,
		},
	}

	it("falls back to the theme's legend slot when there is no override", () => {
		const f = resolveLegendTextFont(base)
		expect(f.family).toBe("Theme, sans-serif")
		expect(f.color).toBe("#0000aa")
		expect(f.weight).toBe(600)
		// Size is configured in points and returned in px.
		expect(f.size).toBe(ptToPx(10))
	})

	it("the per-visual override wins field by field", () => {
		const f = resolveLegendTextFont(base, {
			family: "Visual, serif",
			size: 18,
			underline: true,
		})
		expect(f.family).toBe("Visual, serif")
		expect(f.size).toBe(ptToPx(18))
		expect(f.underline).toBe(true)
		// Untouched fields still come from the theme's legend slot.
		expect(f.color).toBe("#0000aa")
		expect(f.weight).toBe(600)
	})

	it("an empty override is the same as none", () => {
		expect(resolveLegendTextFont(base, {})).toEqual(resolveLegendTextFont(base))
	})

	it("with no legend slot on the theme it follows the shared text font", () => {
		const shared = {
			...base,
			text: {
				...base.text,
				legendFamily: undefined,
				legendSize: undefined,
				legendColor: undefined,
				legendWeight: undefined,
			},
		}
		const f = resolveLegendTextFont(shared)
		expect(f.family).toBe("Shared, sans-serif")
		expect(f.color).toBe("#111111")
		expect(f.weight).toBe(400)
		expect(f.size).toBe(ptToPx(12))
	})
	it("italic / underline: visual, then the theme's legend slot, then shared", () => {
		const shared = {
			...base,
			text: { ...base.text, italic: true, underline: false },
		}
		// Shared only.
		expect(resolveLegendTextFont(shared).italic).toBe(true)
		expect(resolveLegendTextFont(shared).underline).toBe(false)
		// The theme's legend slot beats the shared font.
		const slot = {
			...shared,
			text: { ...shared.text, legendItalic: false, legendUnderline: true },
		}
		expect(resolveLegendTextFont(slot).italic).toBe(false)
		expect(resolveLegendTextFont(slot).underline).toBe(true)
		// The visual beats both.
		const f = resolveLegendTextFont(slot, { italic: true, underline: false })
		expect(f.italic).toBe(true)
		expect(f.underline).toBe(false)
		// Nothing set anywhere = upright, no underline.
		expect(resolveLegendTextFont(base).italic).toBe(false)
		expect(resolveLegendTextFont(base).underline).toBe(false)
	})
})

/** The gradient bar follows the theme LIVE: a visual's `gradientBar*` is
 *  null until edited, so each field chains visual → theme → built-in. */
describe("resolveGradientBarStyle", () => {
	const theme = {
		legendGradientBarLength: 200,
		legendGradientBarThickness: 20,
		legendGradientBarRadius: 0,
		legendGradientBarBorderWidth: 1,
		legendGradientBarBorderColor: "#111111",
		legendGradientBarTickLength: 4,
		legendGradientBarTickThickness: 2,
		legendGradientBarTickColor: "#222222",
		legendGradientBarLabelAlign: "right" as const,
	}

	it("built-in defaults with no theme value and no visual value", () => {
		expect(resolveGradientBarStyle(DEFAULT_LEGEND_CONFIG, {})).toEqual({
			length: null,
			thickness: DEFAULT_GRADIENT_BAR_THICKNESS,
			radius: DEFAULT_GRADIENT_BAR_RADIUS,
			borderWidth: 0,
			borderColor: DEFAULT_GRADIENT_BAR_BORDER_COLOR,
			tickLength: 0,
			tickThickness: 1,
			tickColor: DEFAULT_GRADIENT_BAR_TICK_COLOR,
			labelAlign: null,
		})
	})

	it("the theme fills every field the visual leaves null", () => {
		expect(resolveGradientBarStyle(DEFAULT_LEGEND_CONFIG, theme)).toEqual({
			length: 200,
			thickness: 20,
			radius: 0,
			borderWidth: 1,
			borderColor: "#111111",
			tickLength: 4,
			tickThickness: 2,
			tickColor: "#222222",
			labelAlign: "right",
		})
	})

	it("the visual wins field by field", () => {
		const s = resolveGradientBarStyle(
			{
				...DEFAULT_LEGEND_CONFIG,
				gradientBarLength: 90,
				gradientBarThickness: 6,
				gradientBarTickColor: "#333333",
				gradientBarLabelAlign: "center",
			},
			theme
		)
		expect(s.length).toBe(90)
		expect(s.thickness).toBe(6)
		expect(s.tickColor).toBe("#333333")
		expect(s.labelAlign).toBe("center")
		// Untouched fields still follow the theme.
		expect(s.radius).toBe(0)
		expect(s.borderColor).toBe("#111111")
	})

	it("length null is auto: falls to the theme, and a null theme length stays auto", () => {
		expect(
			resolveGradientBarStyle(DEFAULT_LEGEND_CONFIG, {
				legendGradientBarLength: null,
			}).length
		).toBeNull()
		expect(
			resolveGradientBarStyle(
				{ ...DEFAULT_LEGEND_CONFIG, gradientBarLength: null },
				{ legendGradientBarLength: 150 }
			).length
		).toBe(150)
	})

	it("clamps negative thickness / border width from either source to 0", () => {
		const s = resolveGradientBarStyle(
			{ ...DEFAULT_LEGEND_CONFIG, gradientBarBorderWidth: -2 },
			{ legendGradientBarThickness: -5 }
		)
		expect(s.thickness).toBe(0)
		expect(s.borderWidth).toBe(0)
	})
})

describe("title prefix", () => {
	it("migrateLabelsConfig carries titlePrefix through (export / embed re-hydration)", () => {
		const out = migrateLabelsConfig({
			...DEFAULT_LABELS_CONFIG,
			titlePrefix: { enabled: true, text: "FIGURE 5.", font: { weight: 700 } },
		})
		expect(out.titlePrefix).toEqual({
			enabled: true,
			text: "FIGURE 5.",
			font: { weight: 700 },
		})
		// Sparse: a visual without one doesn't gain the key.
		expect("titlePrefix" in migrateLabelsConfig({ ...DEFAULT_LABELS_CONFIG })).toBe(
			false
		)
	})

	it("chartTitlePrefixOf gates on the checkbox AND non-blank text", () => {
		const base = { ...DEFAULT_LABELS_CONFIG }
		expect(chartTitlePrefixOf(base)).toBeNull()
		expect(
			chartTitlePrefixOf({
				...base,
				titlePrefix: { enabled: false, text: "FIGURE 5." },
			})
		).toBeNull()
		expect(
			chartTitlePrefixOf({ ...base, titlePrefix: { enabled: true, text: "   " } })
		).toBeNull()
		expect(
			chartTitlePrefixOf({
				...base,
				titlePrefix: { enabled: true, text: " FIGURE 5. " },
			})
		).toBe("FIGURE 5.")
	})

	it("hasChartTitle is true for typed text OR an active prefix", () => {
		const base = { ...DEFAULT_LABELS_CONFIG }
		expect(hasChartTitle(base)).toBe(false)
		expect(hasChartTitle({ ...base, title: "T" })).toBe(true)
		expect(
			hasChartTitle({ ...base, titlePrefix: { enabled: true, text: "FIGURE 5." } })
		).toBe(true)
		expect(
			hasChartTitle({ ...base, titlePrefix: { enabled: false, text: "FIGURE 5." } })
		).toBe(false)
	})

	it("resolveTitlePrefixFont layers over the RESOLVED title font, pt → px", () => {
		const titles = DEFAULT_BASE_FONT_CONFIG.titles
		const titleFont = resolveTitleFont(DEFAULT_BASE_FONT_CONFIG, "primary", {
			color: "#123456",
			weight: 300,
		})
		// Untouched prefix = the title's effective font, override included.
		expect(resolveTitlePrefixFont(titleFont, titles, undefined)).toEqual(titleFont)
		const out = resolveTitlePrefixFont(titleFont, titles, {
			weight: 700,
			size: 10,
			italic: true,
		})
		expect(out.weight).toBe(700)
		expect(out.size).toBe(ptToPx(10))
		expect(out.italic).toBe(true)
		expect(out.color).toBe("#123456")
		expect(out.family).toBe(titleFont.family)
	})

	it("resolveTitlePrefixFont: visual override > theme prefix slot > title font", () => {
		const titleFont = resolveTitleFont(DEFAULT_BASE_FONT_CONFIG, "primary", {
			color: "#123456",
		})
		const themed = {
			...DEFAULT_BASE_FONT_CONFIG.titles,
			prefixWeight: 700,
			prefixSize: 9,
			prefixColor: "#aa00aa",
			prefixUnderline: true,
		}
		// Theme prefix slot wins over the title's font…
		const fromTheme = resolveTitlePrefixFont(titleFont, themed, undefined)
		expect(fromTheme.weight).toBe(700)
		expect(fromTheme.size).toBe(ptToPx(9))
		expect(fromTheme.color).toBe("#aa00aa")
		expect(fromTheme.underline).toBe(true)
		expect(fromTheme.family).toBe(titleFont.family)
		// …and the visual's prefix override wins over the theme.
		const overridden = resolveTitlePrefixFont(titleFont, themed, {
			weight: 400,
			color: "#000000",
		})
		expect(overridden.weight).toBe(400)
		expect(overridden.color).toBe("#000000")
		expect(overridden.size).toBe(ptToPx(9))
	})
})

describe("theme-default swatch resolvers", () => {
	const theme = {
		legendSwatchShape: 2,
		legendSwatchSize: 8,
		legendSwatchOutlineColor: "#abcdef",
		legendSwatchOutlineWidth: 1.5,
	}

	it("an untouched section renders the theme's shape / size / outline", () => {
		expect(resolveLegendSwatchShape({}, theme, "hue")).toBe(2)
		expect(resolveLegendSwatchSize({}, theme, "pattern")).toBe(8)
		expect(resolveLegendSwatchOutlineWidth({}, theme, "opacity")).toBe(1.5)
		expect(resolveLegendSwatchOutlineColor({}, theme, "hue", "#111111")).toBe(
			"#abcdef"
		)
	})

	it("a visual's own choice wins, and \"rect\" pins the rectangle", () => {
		const cfg = {
			swatchShapes: { hue: "rect", pattern: "line" },
			swatchSizes: { hue: 4 },
			swatchOutlineWidths: { hue: 0 },
			swatchOutlineColors: { hue: "#ff0000" },
		} as const
		expect(resolveLegendSwatchShape(cfg, theme, "hue")).toBe(null)
		expect(resolveLegendSwatchShape(cfg, theme, "pattern")).toBe("line")
		expect(resolveLegendSwatchSize(cfg, theme, "hue")).toBe(4)
		// Explicit 0 = no outline even when the theme draws one.
		expect(resolveLegendSwatchOutlineWidth(cfg, theme, "hue")).toBe(0)
		expect(
			resolveLegendSwatchOutlineColor(cfg, theme, "hue", "#111111")
		).toBe("#ff0000")
	})

	it("a theme without an outline color hands back the caller's auto chain", () => {
		const noColor = { ...theme, legendSwatchOutlineColor: null }
		expect(
			resolveLegendSwatchOutlineColor({}, noColor, "hue", "#111111")
		).toBe("#111111")
	})

	it("a legacy null shape entry follows the theme (it meant the rectangle only while that was the sole default)", () => {
		expect(
			resolveLegendSwatchShape({ swatchShapes: { hue: null } }, theme, "hue")
		).toBe(2)
		expect(
			resolveLegendSwatchShape({ hueLegendSwatchShape: null }, theme, "hue")
		).toBe(2)
	})
})

/** "Titles shown" unchecks blank the drawn title (the "" no-title-no-space
 * state) without touching the stored text; legend titles blank only at the
 * header so same-field legend grouping (driven by title text) is unchanged. */
describe("visibleLabels / shownLegendTitle", () => {
	const { hiddenTitles: _fresh, ...shown } = DEFAULT_LABELS_CONFIG
	const typed = {
		...shown,
		title: "Sales",
		subtitle: "By region",
		xAxisTitle: "Month",
		yAxisTitle: "Revenue",
		legendTitles: { hue: "Region" },
		titlePrefix: { enabled: true, text: "FIGURE 1." },
	}

	it("returns the same object when nothing is hidden", () => {
		expect(visibleLabels(typed)).toBe(typed)
		expect(visibleLabels({ ...typed, hiddenTitles: {} })).toEqual({
			...typed,
			hiddenTitles: {},
		})
	})

	it("blanks each hidden title, and a hidden chart title drops its prefix", () => {
		const out = visibleLabels({
			...typed,
			hiddenTitles: { title: true, xAxisTitle: true },
		})
		expect(out.title).toBe("")
		expect(out.titlePrefix).toBeUndefined()
		expect(hasChartTitle(out)).toBe(false)
		expect(out.xAxisTitle).toBe("")
		expect(out.subtitle).toBe("By region")
		expect(out.yAxisTitle).toBe("Revenue")
		// Legend text is left for the header-level helper.
		expect(out.legendTitles).toEqual({ hue: "Region" })
	})

	it("hides an untouched axis title too (would otherwise fall back to the field)", () => {
		const { xAxisTitle: _x, ...untouched } = typed
		const out = visibleLabels({ ...untouched, hiddenTitles: { xAxisTitle: true } })
		expect(out.xAxisTitle).toBe("")
	})

	it("shownLegendTitle blanks a hidden legend and keeps the three-state value otherwise", () => {
		const labels = { ...typed, hiddenTitles: { "legend:hue": true as const } }
		expect(shownLegendTitle(labels, "hue")).toBe("")
		expect(shownLegendTitle(labels, "shape")).toBeUndefined()
		expect(shownLegendTitle(typed, "hue")).toBe("Region")
	})

	it("migrateLabelsConfig carries hiddenTitles, and stays sparse when absent", () => {
		expect(
			migrateLabelsConfig({ ...typed, hiddenTitles: { subtitle: true } })
				.hiddenTitles
		).toEqual({ subtitle: true })
		expect("hiddenTitles" in migrateLabelsConfig(typed)).toBe(false)
	})
})

describe("resolveTooltipBox", () => {
	const theme = {
		tooltipMaxWidth: 240,
		tooltipCornerRadius: 6,
		tooltipOutlineColor: null,
		tooltipBackgroundColor: "#222222",
		tooltipBackgroundOpacity: 1,
		tooltipShadowSize: 12,
		tooltipShadowColor: "#000000",
		tooltipShadowOpacity: 0.15,
	}

	it("an absent entry follows the theme", () => {
		expect(resolveTooltipBox({}, theme)).toEqual({
			maxWidth: 240,
			cornerRadius: 6,
			outlineColor: null,
			backgroundColor: "#222222",
			backgroundOpacity: 1,
			shadowSize: 12,
			shadowColor: "#000000",
			shadowOpacity: 0.15,
		})
		expect(hasTooltipBoxOverride({})).toBe(false)
	})

	it("a present entry pins the visual; null is an explicit Auto over a theme color", () => {
		const box = resolveTooltipBox(
			{ tooltipMaxWidth: 300, tooltipBackgroundColor: null, tooltipShadowSize: 0 },
			theme
		)
		expect(box.maxWidth).toBe(300)
		expect(box.backgroundColor).toBeNull()
		expect(box.shadowSize).toBe(0)
		expect(box.cornerRadius).toBe(6)
		expect(hasTooltipBoxOverride({ tooltipBackgroundColor: null })).toBe(true)
	})
})

describe("titleWrapPatch / titleWrapOf", () => {
	it("stores the line length while wrapping is on and no entry while off", () => {
		const on = titleWrapPatch({ titleWraps: {} }, "facetTitle", 20)
		expect(on.titleWraps).toEqual({ facetTitle: 20 })
		expect(titleWrapOf(on, "facetTitle")).toBe(20)
		expect(titleWrapOf(on, "facetRowTitle")).toBeNull()
		const off = titleWrapPatch(on, "facetTitle", null)
		expect(off.titleWraps).toEqual({})
		expect(titleWrapOf(off, "facetTitle")).toBeNull()
		expect(titleWrapOf({}, "facetTitle")).toBeNull()
	})

	it("keeps the length a whole number of at least one character", () => {
		expect(titleWrapPatch({}, "facetTitle", 12.7).titleWraps).toEqual({ facetTitle: 12 })
		expect(titleWrapPatch({}, "facetTitle", 0).titleWraps).toEqual({ facetTitle: 1 })
		expect(titleWrapPatch({}, "facetTitle", -4).titleWraps).toEqual({ facetTitle: 1 })
		expect(titleWrapPatch({}, "facetTitle", NaN).titleWraps).toEqual({})
	})
})

describe("titlePlacementPatch / titlePlacementOf", () => {
	it("stores a side placement sparsely and deletes the entry for top", () => {
		const left = titlePlacementPatch({ titlePlacements: {} }, "facetTitle", { side: "left" })
		expect(left.titlePlacements).toEqual({ facetTitle: { side: "left" } })
		expect(titlePlacementOf(left, "facetTitle")).toEqual({ side: "left" })
		const back = titlePlacementPatch(left, "facetTitle", { side: "top" })
		expect(back.titlePlacements).toEqual({})
		expect(titlePlacementOf(back, "facetTitle")).toEqual({ side: "top" })
	})

	it("keeps `horizontal` only when on, so off and absent save the same", () => {
		const off = titlePlacementPatch({ titlePlacements: {} }, "facetTitle", {
			side: "right",
			horizontal: false,
		})
		expect(off.titlePlacements).toEqual({ facetTitle: { side: "right" } })
		const on = titlePlacementPatch(off, "facetTitle", { side: "right", horizontal: true })
		expect(on.titlePlacements).toEqual({ facetTitle: { side: "right", horizontal: true } })
	})

	it("other slots are untouched", () => {
		const next = titlePlacementPatch(
			{ titlePlacements: { facetPanelTitle: { side: "left" } } },
			"facetTitle",
			{ side: "right" },
		)
		expect(next.titlePlacements).toEqual({
			facetPanelTitle: { side: "left" },
			facetTitle: { side: "right" },
		})
	})

	it("migration seeds an empty map for older visuals", () => {
		const migrated = migrateLabelsConfig({ ...DEFAULT_LABELS_CONFIG, titlePlacements: undefined } as never)
		expect(migrated.titlePlacements).toEqual({})
	})
})

describe("legend box padding (Box → Margins)", () => {
	it("resolves absent sides to the position's automatic amount", () => {
		expect(resolveLegendPadding({ position: "right" })).toEqual({
			top: 16,
			right: 16,
			bottom: 16,
			left: 16,
		})
		expect(resolveLegendPadding({ position: "inside", padding: { top: 4 } })).toEqual({
			top: 4,
			right: 12,
			bottom: 12,
			left: 12,
		})
		// 0 is a real value (flush), not "automatic"; negatives floor at 0.
		expect(resolveLegendPadding({ position: "top", padding: { left: 0, right: -5 } })).toMatchObject({
			left: 0,
			right: 0,
		})
	})

	it("an unset side follows the theme's margin live; the chart's own side wins", () => {
		expect(
			resolveLegendPadding({ position: "right", padding: { left: 30 } }, { left: 2, top: 6 }),
		).toEqual({ top: 6, right: 16, bottom: 16, left: 30 })
		expect(inheritedLegendPadding("inside", { top: 6 }, "top")).toBe(6)
		expect(inheritedLegendPadding("inside", { top: 6 }, "left")).toBe(12)
		expect(inheritedLegendPadding("bottom", undefined, "left")).toBe(16)
	})

	it("keeps the record sparse: a cleared side is deleted, an empty record dropped", () => {
		const one = withLegendPadding(undefined, "left", 20)
		expect(one).toEqual({ left: 20 })
		const two = withLegendPadding(one, "top", 0)
		expect(two).toEqual({ left: 20, top: 0 })
		expect(withLegendPadding(two, "left", null)).toEqual({ top: 0 })
		expect(withLegendPadding({ top: 0 }, "top", null)).toBeUndefined()
		expect(withLegendPadding(undefined, "bottom", -3)).toEqual({ bottom: 0 })
	})
})
