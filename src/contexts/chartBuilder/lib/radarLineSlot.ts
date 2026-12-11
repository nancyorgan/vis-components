import { fieldsConstantPerSeries } from "./bandVaryBy"
import type { ChannelConfigs, ColorSlotConfig, ConnectionConfig } from "./channelConfig"
import { DEFAULT_CATEGORICAL_HUE_CONFIG } from "./channelConfig"
import { FOLLOW_LABEL } from "./colorSlots"
import { facetPanelFields } from "./facetEncoding"
import type { ColorInherit } from "./partTargets"
import { modulateColor } from "./scales"
import type { Encodings } from "./types"

/** The radar Connection line's "inherit" option: an UNCONFIGURED Line color
 *  slot strokes each polygon with its own fill (the `resolveConnectionStroke`
 *  fallback), so the Vary by leads with this instead of scatter's plain
 *  single-color default. */
export const RADAR_LINE_INHERIT: ColorInherit = {
	label: FOLLOW_LABEL,
	help: "Each polygon's outline takes its series' color — or the polygon's, once the polygon has a color of its own.",
	// The polygon's body once it is drawn with a color of its own (a stored
	// Polygon fill), else the series' points — on Auto the body takes the
	// theme's FILL palette while the outline keeps Color's (RadarPlot's
	// `bodyOnAuto`), so following the body there drew the legend's outline
	// in the fill palette.
	of: ({ configs }) =>
		configs.connection?.fillPolygon === true && configs.colorSlots?.polygonFill != null ? "body" : "ownFill",
}

/** Which of the marks' shadings (Saturation, Brightness) reach a radar
 *  series' outline, and its body on Auto. */
export type SeriesShading = { saturation: boolean; brightness: boolean }
export const ALL_SHADING: SeriesShading = { saturation: true, brightness: true }

/** One outline can show one shade. A shading whose variable stays the same
 *  along each series reaches the series' outline and body; one that changes
 *  along a series (sex, on series by group) stays on the points, and the
 *  outline and body take the series' color without it (Nancy, 2026-12-10:
 *  they used to take whatever shade the series' first point had). Decided
 *  over the WHOLE data set's rows, so every panel of a faceted chart — and
 *  the legend — agree; a series counts once per panel (each panel draws
 *  its own). The renderer (RadarPlot) and the legend's drawn
 *  model both ask this. A shading by a derived variable (no column) is
 *  taken to change along a series. */
export const radarSeriesShading = (args: {
	seriesField: string | null
	encodings: Pick<Encodings, "saturation" | "brightness"> & Partial<Pick<Encodings, "facet" | "facetRow" | "facetCol">>
	rows: ReadonlyArray<Record<string, unknown>>
}): SeriesShading => {
	const { seriesField, encodings, rows } = args
	if (!seriesField) return ALL_SHADING
	const fields = [encodings.saturation?.field, encodings.brightness?.field].filter((f): f is string => !!f)
	const constant = fields.length > 0 ? fieldsConstantPerSeries(rows, seriesField, fields, facetPanelFields(encodings)) : new Set<string>()
	const reaches = (e: Encodings["saturation"] | undefined): boolean =>
		e?.field ? constant.has(e.field) : !e?.measureSource
	return { saturation: reaches(encodings.saturation), brightness: reaches(encodings.brightness) }
}

/** A series' colors as its outline and body take them: its representative
 *  point's, with only the shading that reaches the series. */
export const seriesColors = <A extends { fill: string; preModulationHue: string; satUnit: number | null; briUnit: number | null }>(
	aes: A,
	reach: SeriesShading
): A => {
	const satUnit = reach.saturation ? aes.satUnit : null
	const briUnit = reach.brightness ? aes.briUnit : null
	if (satUnit === aes.satUnit && briUnit === aes.briUnit) return aes
	const fill = satUnit === null && briUnit === null ? aes.preModulationHue : modulateColor(aes.preModulationHue, satUnit, briUnit)
	return { ...aes, fill, satUnit, briUnit }
}

/** The outline state the old radar Outline editor stored on the CONNECTION
 *  config — a single color (`strokeColor`), a separate line palette
 *  (`linePaletteId` / `linePalette`) and per-series colors (`lineColors`) —
 *  read as the Line color slot that draws the same, so the Connection line's
 *  Vary by shows what the chart draws before the user touches it. The
 *  renderer reads those fields only while the slot is unset, so this is
 *  display (and the first edit's seed) only. `undefined` = none stored: the
 *  polygons match their fill. Series are keyed by the connection field (the
 *  renderer's group key). */
export const legacyRadarLineSlot = (
	configs: ChannelConfigs,
	connectionField: string | null,
	singleColorFallback: string
): ColorSlotConfig | undefined => {
	const c = configs.connection
	if (!c) return undefined
	const lineColors = c.lineColors ?? {}
	const hasPerSeries = Object.keys(lineColors).length > 0
	const palette = c.linePalette && c.linePalette.length > 0 ? c.linePalette : null
	if ((hasPerSeries || palette) && connectionField) {
		return {
			field: connectionField,
			singleColor: c.strokeColor ?? singleColorFallback,
			hue: { ...DEFAULT_CATEGORICAL_HUE_CONFIG, colors: { ...lineColors } },
			paletteId: palette ? (c.linePaletteId ?? null) : (configs.categoricalPaletteId ?? null),
			palette: palette ? [...palette] : (configs.categoricalPalette ?? null),
		}
	}
	if (c.strokeColor != null) return { field: null, singleColor: c.strokeColor }
	return undefined
}

/** Clear that old outline state once the Line color slot takes over, so the
 *  two can never disagree (and the old fields stop lighting the Color dot). */
export const clearLegacyRadarLine = (configs: ChannelConfigs): ChannelConfigs => {
	const c = configs.connection
	if (
		!c ||
		(c.strokeColor == null &&
			c.linePaletteId == null &&
			(c.linePalette ?? null) === null &&
			Object.keys(c.lineColors ?? {}).length === 0)
	) {
		return configs
	}
	const next: ConnectionConfig = {
		...c,
		strokeColor: null,
		linePaletteId: null,
		linePalette: null,
		lineColors: {},
	}
	return { ...configs, connection: next }
}
