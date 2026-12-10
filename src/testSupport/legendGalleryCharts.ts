/** The legend gallery: charts built to put the LEGEND under strain, for the
 *  legend sweep (`e2e/sweep/legends.sweep.ts`) beside the sweep charts
 *  (`sweepCharts.ts`). Where the sweep charts map as many parts as a chart
 *  type can draw, these are charts a person would make — realistic data,
 *  two encodings on one variable, a number on a part, long labels, many
 *  levels, the legend below or inside, the dark theme — the shapes of
 *  Nancy's 2026-12-10 review notes (outlines, turned glyphs, a line
 *  colored along its length, an Outline color legend). */

import type { SweepChart } from "./sweepCharts"

const TRIANGLES = { channelConfigs: { defaultShape: 2 } }
const BOTTOM = { legendConfig: { position: "bottom" } }
const INSIDE = { legendConfig: { position: "inside" } }

const GALLERY: readonly SweepChart[] = [
	// ---- Angle (her survey chart) -----------------------------------------
	{
		id: "g-survey-angle-category",
		label: "Survey: Color and Angle on Rating, Shape on Day, Size on Number",
		dataset: "survey",
		encodings: { x: "level", y: "Facet", hue: "Rating", shape: "Day", angle: "Rating", area: "Number" },
	},
	{
		id: "g-survey-angle-number",
		label: "Survey: Angle on Number",
		dataset: "survey",
		encodings: { x: "level", y: "Facet", hue: "Rating", shape: "Day", angle: "Number" },
	},
	{
		id: "g-survey-angle-triangles",
		label: "Survey: triangles turned by Rating",
		dataset: "survey",
		encodings: { x: "level", y: "Facet", hue: "Rating", angle: "Rating" },
		settings: TRIANGLES,
	},
	// ---- Lines: rings, dashes, a number along the line ---------------------
	{
		id: "g-line-points-color",
		label: "Line chart by region, points on",
		dataset: "trend",
		variation: "Line chart",
		encodings: { x: "Month", y: "Sales", connection: "Region", hue: "Region" },
	},
	{
		id: "g-line-shape",
		label: "Line chart, Shape on Region",
		dataset: "trend",
		variation: "Line chart",
		encodings: { x: "Month", y: "Sales", connection: "Region", hue: "Region", shape: "Region" },
	},
	{
		id: "g-line-pattern",
		label: "Line chart, Pattern on Half",
		dataset: "trend",
		variation: "Line chart",
		encodings: { x: "Month", y: "Sales", connection: "Region", hue: "Region", pattern: "Half" },
	},
	{
		id: "g-line-gradient",
		label: "Line chart colored by Profit (a number along each line)",
		dataset: "trend",
		variation: "Line chart",
		encodings: { x: "Month", y: "Sales", connection: "Region", hue: "Profit" },
	},
	{
		id: "g-line-dates-bottom",
		label: "Line chart over dates, legend below",
		dataset: "trend",
		variation: "Line chart",
		encodings: { x: "Date", y: "Profit", connection: "Region", hue: "Region" },
		settings: BOTTOM,
	},
	// ---- Bars: outline color, numbers, long labels --------------------------
	{
		id: "g-bars-outline-color",
		label: "Bars with Outline color on Tier",
		dataset: "sales",
		variation: "Vertical grouped bars",
		encodings: { x: "Quarter", length: "Sales", hue: "Region", outlineHue: "Tier" },
	},
	{
		id: "g-bars-number-color",
		label: "Bars colored by Profit",
		dataset: "sales",
		encodings: { x: "Quarter", length: "Sales", hue: "Profit" },
	},
	{
		id: "g-bars-long-labels",
		label: "Horizontal bars, long product names on Color",
		dataset: "sales",
		variation: "Horizontal stacked bars",
		encodings: { y: "Region", length: "Units", hue: "Product" },
	},
	{
		id: "g-bars-pattern-inside",
		label: "Stacked bars, Pattern on Tier, legend inside",
		dataset: "sales",
		variation: "Vertical stacked bars",
		encodings: { x: "Quarter", length: "Sales", hue: "Region", pattern: "Tier" },
		settings: INSIDE,
	},
	// ---- Scatter: everything on one chart, many levels ----------------------
	{
		id: "g-scatter-four",
		label: "Scatter: Color, Shape, Size and Outline color",
		dataset: "people",
		variation: "Scatter",
		encodings: { x: "Height", y: "Weight", hue: "Group", shape: "Sex", area: "Age", outlineHue: "City" },
	},
	{
		id: "g-scatter-same-variable",
		label: "Scatter: Color, Shape and Size on Group",
		dataset: "people",
		variation: "Scatter",
		encodings: { x: "Height", y: "Weight", hue: "Group", shape: "Group" },
	},
	{
		id: "g-scatter-number-opacity",
		label: "Scatter: Color on Score, Opacity on Age",
		dataset: "people",
		variation: "Scatter",
		encodings: { x: "Height", y: "Weight", hue: "Score", opacity: "Age" },
	},
	{
		id: "g-scatter-many-levels-bottom",
		label: "Scatter: many cities on Color, legend below",
		dataset: "people",
		variation: "Scatter",
		encodings: { x: "Height", y: "Weight", hue: "City" },
		settings: BOTTOM,
	},
	// ---- Bodies: areas, cells, tiles, pies ----------------------------------
	{
		id: "g-area-points",
		label: "Stacked area by region",
		dataset: "trend",
		variation: "Stacked area",
		encodings: { x: "Month", length: "Sales", hue: "Region", connection: "Region" },
	},
	{
		id: "g-heatmap-shape",
		label: "Categorical heatmap with Shape",
		dataset: "matrix",
		variation: "Categorical tile heatmap",
		encodings: { x: "Day", y: "Slot", hue: "Level", shape: "Level" },
	},
	{
		id: "g-treemap-outline",
		label: "Treemap with Outline color",
		dataset: "tree",
		variation: "Treemap",
		encodings: { connection: "Item", area: "Size", hue: "Group", outlineHue: "Kind" },
	},
	{
		id: "g-pie-dark",
		label: "Pie by region, dark theme",
		dataset: "sales",
		variation: "Single pie",
		encodings: { angle: "Sales", hue: "Region" },
		themeId: "system-dark",
	},
	{
		id: "g-scatter-dark",
		label: "Scatter, dark theme",
		dataset: "people",
		variation: "Scatter",
		encodings: { x: "Height", y: "Weight", hue: "Group", shape: "Sex" },
		themeId: "system-dark",
	},
	{
		id: "g-box-color",
		label: "Box plot colored by group",
		dataset: "people",
		variation: "Box plot (vertical)",
		encodings: { x: "Group", y: "Height", hue: "Group" },
	},
	{
		id: "g-density-color",
		label: "Density curves by sex",
		dataset: "people",
		variation: "Density curve",
		encodings: { x: "Height", hue: "Sex" },
	},
]

/** As the editor makes them: none of the sweep-wide settings. */
export const LEGEND_GALLERY: readonly SweepChart[] = GALLERY.map((c) => ({ ...c, sweepDefaults: false as const }))
