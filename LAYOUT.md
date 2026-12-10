# Layout Algorithm

How the chart layout works, end-to-end. Sibling to APPLICATION.md — that
doc describes WHAT the editor does, this one describes HOW the layout
math works under the hood. If the implementation diverges from this doc,
the doc wins (and we update either it or the code).

Scope: this doc covers **cartesian** layout; polar chrome (`POLAR_MARGIN`
in plotLayout.ts) and map projection sizing are not covered here.

---

## 1. Architecture

**One pure solver** ([facetLayoutSolver.ts](src/contexts/chartBuilder/lib/facetLayoutSolver.ts))
emits a typed spec for every rectangle on the canvas. **One renderer**
([PlotCanvas.tsx](src/contexts/chartBuilder/components/viz/PlotCanvas.tsx))
consumes the spec and draws everything in a single SVG. Single-panel is
the `rows=1, cols=1` case — no separate code path.

Coordinate model: SVG-native. `(0,0)` at top-left, y grows downward.
The canvas is the SVG viewport. Everything is positioned in canvas
coordinates.

---

## 2. The reservation cascade

**One budget (implemented 2026-11-13).** In fit mode the canvas IS the
container. Everything around the plot asks for room — the title bands, a
title pushed away from the plot, data labels, annotations, the caption,
the tick labels — and the plot gets what is left, down to nothing (there
is deliberately no minimum plot size). When the asks exceed the container
there is no plot left to take from, so the asks themselves give way, in
this order, per axis:

1. **The soft reserves**, scaled together: whatever a side asked for beyond
   its fixed bands — a title offset's grow, the data-label / annotation /
   caption margins (`extra*Margin`), the x-tick overhang. Two over-large
   asks on opposite sides share the room in proportion.
2. **The tick-label floors** (`leftFloor` / `bottomFloor` and the interior
   chrome of un-shared axes), scaled until the grid's edge chrome fits.

The title bands and the base cell margins are never cut. A container too
small even for those — the 0×0 first render, a sliver of a panel — is left
exactly as it was asked for and keeps the canvas minimum (§9); it is the
one case where a fit-mode canvas may exceed its container.

So in fit mode nothing scrolls, the plot never leaves the canvas, and a
title pushed far away squeezes the chart to nothing and then simply
stops. The titles themselves stay on the page through §8's keep-in-view.
The step runs only when the asks do not fit, so every other layout is
solved exactly as before. It is skipped, per axis, where growing or
overlapping is the point: scroll mode ("Allow scrolling", `minPanelPx >
0`), a pixel-precise panel size (§10b) and a negative gap (ridgeline,
§10). It replaces what used to be a patchwork: only the data-label
reserves were scaled to fit (`clampLabelReserves`, still there and now
redundant), and every other reserve grew the canvas through the canvas
minimum once the plot was gone.

(`grantAxis` in `solveOnce`. The need on an axis is its two outer
reserves + the grid's edge chrome + the positive gaps; the chrome between
neighbouring plots lives inside the gap and is not part of it — see §10.)

```
Canvas
├─ Outer reserves (around the whole grid)
│  ├─ top:    chartTitle + subtitle + topGrow + extraTopMargin
│  │            (chartTitle / subtitle = titleBand / subtitleBand: the
│  │             font-derived single-line reserve + 1.2em per extra line
│  │             of a multi-line title — titles grow UP, see §7;
│  │             topGrow = max(titleAwayGrow, subtitleAwayGrow) =
│  │             max(0, -chartTitle.offsetY) / -subtitle.offsetY;
│  │             extraTopMargin = annotation spill above the canvas)
│  ├─ bottom: bottomGrow + extraBottomMargin
│  │            (bottomGrow = max(0, xTitle.offsetY) — shrinks plot to give
│  │             x-title-offset its "title stays, graph shrinks" effect;
│  │             extraBottomMargin = caption band + annotation spill below)
│  ├─ left:   leftGrow + extraLeftMargin
│  │            (leftGrow = max(0, -yTitle.offsetX);
│  │             extraLeftMargin = data-label overflow for right-aligned labels
│  │                               + annotation spill past the left edge)
│  └─ right:  max(extraRightMargin, xTickRightOverhang)
│               extraRightMargin = data-label overflow for left-aligned labels
│                                  with positive xOffset
│                                  + annotation spill past the right edge
│               xTickRightOverhang = half-width of the rightmost x-tick label
│                                    that spills past inner.x1 on a CONTINUOUS
│                                    x-axis (see §5); 0 for band axes
│
│  Annotation reserves (plotCanvas/annotationReserve.ts) keep every
│  annotation inside the canvas: PlotCanvas solves once, lays every
│  unclipped annotation out against the solved panels (the SAME
│  `layoutPanelAnnotations` the renderer draws from, stroke half-width
│  and a line's arrowhead included, + ANNOTATION_RESERVE_PAD_PX), measures how far the outermost
│  edge spills past each canvas edge, and re-solves with that spill added
│  to the four extra margins. A percent coordinate is a FRACTION of the
│  plot the reserve shrinks (x = 130% sits 30% of the plot past its edge),
│  so the spill is a function of the reserve and `solveWithAnnotationReserves`
│  root-finds it per side: the plain step (reserve += spill) overshoots
│  and brackets the root, then regula falsi (Illinois-damped) lands on the
│  piecewise-affine fixed point — typically 3 solves, capped at 1 + 8.
│  A visual with no annotations costs exactly one solve. Left/right spill
│  rides the data-label pair through `clampLabelReserves`, so in fit mode
│  an annotation wider than the viewport clips there like an over-wide
│  label; top/bottom add to the title band / caption band. Only value-mode
│  annotations on a multi-panel chart clip to their panel (and so never
│  reserve) — see APPLICATION.md §11.
│
│  The data-label reserves are UNCAPPED at the source (dataLabelReserve.ts
│  canvas-measures EVERY distinct rendered label with the label font and
│  keeps the widest — never "longest by character count", since
│  "9.0% Medicare Traditional" out-counts but under-measures
│  "46.8% Employer-Sponsored" — plus a LABEL_RESERVE_PAD_PX (4) breathing
│  pad on the overflowing side; a label with "Wrap text" on is split the
│  way the layer splits it and its widest LINE is the candidate, so a
│  wrapped label never reserves its unwrapped width): a long
│  end-of-line label compresses the plot as far as needed, the way a wide
│  legend does, so it stays in the viewport — down to a zero-width plot,
│  with NO floor (an oversized legend collapses the chart the same way).
│  In FIT mode (minPanelPx 0, no pixel override — a fixed aspect ratio
│  shadows to this) `clampLabelReserves` scales the left+right pair down
│  proportionally to the container's remaining width, so the reserve can
│  never grow the canvas and emit a scroll in a never-scroll mode; a label
│  wider than the viewport then clips. Scroll mode and pixel overrides
│  grow the canvas instead, so the reserves pass through whole.
│  PlotCanvas re-measures (tick labels + this reserve) when the document's
│  webfonts finish loading (`useFontsVersion`), since a first-paint measure
│  against the fallback face under-reserves for a wider webfont.
│
├─ Inner grid = canvas - outer reserves
│  ├─ Distributed across cols by colWeights[c] (= max xWeight in col c,
│  │    OR 1 under shareY + categoryCount, OR 1 under !proportionalSizing)
│  └─ Distributed across rows by rowWeights[r] (= max yWeight in row r,
│       OR 1 under !proportionalSizing — shareX does NOT collapse rows)
│
└─ Per-cell chrome (subtracted from each cell to get inner plot rect)
   ├─ top:    facetLabelBand (FACET_LABEL_HEIGHT_PX = 20, + 1.2em per extra
   │            line of the tallest multi-line panel label — §7)
   │            Only under Placement "Top". A Left / Right placement
   │            (`FacetLabelInput.side`) reserves NO top band and instead
   │            adds `facetSideWidth` to the cell's left / right chrome at
   │            its OUTER edge (outside the y chrome): the same single-line
   │            band for a vertical title (+ 1.2em per extra line, stacking
   │            outward), or the widest title + 2·FACET_SIDE_BAND_PAD for an
   │            upright one (`FacetLabelInput.width`, caller-measured).
   │          + BASE_MARGIN.top (16)
   ├─ bottom: BASE_MARGIN.bottom (64) + bottomFloor
   │            For interior rows under shareX: SHARED_INTERIOR_AXIS_RESERVE (4)
   ├─ left:   BASE_MARGIN.left (76) + leftFloor
   │            For interior cols under shareY: SHARED_INTERIOR_AXIS_RESERVE (4)
   └─ right:  BASE_MARGIN.right (24)
```

`bottomFloor` comes from `estimateExtraBottomMargin` (§5).
`leftFloor` comes from `estimateExtraLeftMargin` PLUS a `requiredLeftFloor`
that ensures the y-title has room from the canvas edge.

**Strip headers vs. per-panel facet-label bands.** Grid mode's
column/row header strips (`columnHeaders` / `rowHeaders`) are outer
bands at the grid edge (`columnHeaderHeight`, default 20;
`rowHeaderWidth`, default 80); the `facetLabelBand` above is per-cell
chrome. Facet-title "Wrap text" (`labelsConfig.titleWraps`) reaches the
solver as already-wrapped, `\n`-joined text (`wrapTitleText` in
`solverSpec.ts`), so no solver rule is special to it: the caller grows
`columnHeaderHeight` by 1.2em per extra line of the tallest column
title (each title centers in the band), measures `rowHeaderWidth` from
the widest wrapped LINE, and counts panel-label lines into
`FacetLabelInput.lines`. A strip's `StripHeaderRect.value` keeps the
unwrapped facet value for identity and "Color by facet". They are geometrically independent, and grid mode may combine
ONE surviving strip with per-panel facet-label bands under hide-empty
compaction (previously the two were never passed together). A strip
whose input is omitted reserves no width/height — a suppressed left
strip leaves no gap. Compacted grids stay dense (or wrap-ragged,
exactly like wrap mode's last row), so the per-cell math below is
unchanged.

### 2b. A pie makes room for its own data labels (2026-12-03)

A pie draws at 45 % of the smaller side of its panel. A data label
outside it — the default 100 % distance with the text hanging outward,
or further out — ran off the panel and was cut at the canvas edge, and
the only reserve was the cartesian one (half the widest label, left and
right, as if the labels sat on the outermost points of an x axis).

The labels now ask the pie, not the canvas (`lib/pieLabelFit.ts`,
`FittedPies` in PiePlot):

1. The Data Labels layer lays the labels out with the pie at its natural
   radius and reports the box each one covers (`useDataLabelExtents` —
   the same selection, wrapping, alignment, text background, text angle
   and overlap passes it draws with, measured in the label's font).
2. A label's anchor is the pie's center plus a multiple of the radius;
   its text is the same pixels at any radius. So each edge of each box is
   a line in the radius, and the largest radius that keeps every box in
   the panel's plot rect (less 4 px) is solved directly
   (`pieLabelFitRatio`).
3. The pie and its labels draw at that radius. Labels that already fit
   leave the pie exactly where it was.

The pie stays centered and shrinks to nothing (a 4 px floor), like the
plot beside any other oversized ask; "Wrap text" is how a long label
takes less room. Panels of a faceted chart share the smallest ratio
(`PieLabelFitProvider`), so small multiples stay one size and "Size
panels by unit" keeps its proportions. Pie modes no longer take the
cartesian left / right reserve (`computeDataLabelOverflow` returns
nothing for them).

---

## 3. Alignment by construction

The single most important invariant: **the inner plot rects across panels
are aligned by their spines, not their pixel widths**.

- `leftFloor` and `bottomFloor` are GLOBAL — computed as the MAX of every
  panel's needed extra margin. Every panel reserves the same chrome
  regardless of which has the longest labels.
- Same-row panels share `inner.y` and `inner.height` (always).
- Same-col panels share `inner.x` and `inner.width` (always under uniform
  sizing; varies under proportional + shareY=false).
- Result: tick marks line up across panels, gridlines line up across
  panels.

---

## 4. Share-axes semantics

| Flag | Effect on chrome | Effect on scale |
|---|---|---|
| `shareX=true` | Interior rows shrink their bottom chrome to `SHARED_INTERIOR_AXIS_RESERVE` (4px). Only bottom row draws x-axis labels/title. | All panels build their x-scale from the FULL dataset rows. Tick marks and gridlines at same x-value align horizontally across rows. |
| `shareY=true` | Interior cols shrink their left chrome to 4px. Only leftmost col draws y-axis labels/title. | All panels build their y-scale from the FULL dataset rows. Tick marks and gridlines at same y-value align vertically across cols. |
| `shareX=false` | All rows reserve FULL bottom chrome (`BASE_MARGIN.bottom + bottomFloor`) — they each need room to draw their own labels. Only bottom row draws the shared x-axis title (the title is a single rendered text per chart, never per-row), but all rows draw their own x-axis labels. | All panels uniquely build their x-scale from the data set rows that are subset by that panel. Tick marks and gridlines do not necessarily align horizontally across rows unless they are identical across panels.|
| `shareY=false` | All cols reserve FULL left chrome (`BASE_MARGIN.left + leftFloor`) — they each need room to draw their own labels. Only leftmost col draws the shared y-axis title, but all cols draw their own y-axis labels. | All panels uniquely build their y-scale from the dataset rows that are subset by that panel. Tick marks and gridlines do not necessarily align vertically across cols unless they are identical across panels.|

Default is `shareX = shareY = true` (per `channelConfig.ts`).

Mark renderers pick up the scale-sharing via `scalesRowsOverrideX` /
`scalesRowsOverrideY` props, which PlotCanvas sets to `dataset.rows`
(the full dataset) when the corresponding share flag is on.

---

## 5. Margin estimation

Four pure helpers in [estimateMargins.ts](src/contexts/chartBuilder/lib/estimateMargins.ts):
the two OUTER floors (`estimateExtraLeftMargin`,
`estimateExtraBottomMargin`) that size the edge row/column's chrome,
and the two INTERIOR-chrome helpers (`estimateInteriorBottomChrome`,
`estimateInteriorLeftChrome`) that size an un-shared interior
row/column's chrome.

**Units.** Every font size the solver and these estimators receive is
already **px**. Font sizes are stored in POINTS tool-wide and converted
exactly once, in the resolvers (`lib/fontUnit.ts`, 1pt = 4/3px) — see
APPLICATION.md §7. Nothing in this file converts, and nothing here
should: handing a raw pt config value to an estimator produces a margin
that is wrong by a factor of 4/3 (a 12pt label reserved as if it were
12px), which is the most likely cause of a "labels clip / too much
padding" bug in this code.

**`estimateExtraLeftMargin`** → extra px beyond `BASE_MARGIN.left (76)`:

```
labelPx = longestYLabel × charWidthFactor (0.55) × fontSize + 4
titlePx = if y-title-rotated:  fontSize + 24
          if y-title-horizontal: estimateLongestLineWidth(titleText) + 16
labelAreaAllowance = labelPx (rotated y-title) or max(labelPx, 40 + fontSize) (horizontal)
needed = labelAreaAllowance + titlePx + 24
extra = max(0, needed - 76)
```

**`estimateExtraBottomMargin`** → extra px beyond `BASE_MARGIN.bottom (64)`:

```
labelVerticalPx = labelWidth × |sin(angle)| + fontSize × 1.4 × |cos(angle)|
titlePx         = fontSize × 1.4 × lineCount + 6                (0 if no title)
titleLabelGap   = 25                                            (0 if no title)
tickReserve     = 10
needed = tickReserve + labelVerticalPx + titleLabelGap + titlePx + 8
extra  = max(0, needed - 64)
```

**Polar base margins.** The `- 76` / `- 64` above are the DEFAULT base each
floor sits atop; the solver passes the ACTUAL per-cell base via
`baseMarginPx`. Polar modes (`coordFamily: "polar"`) collapse the cell margins
to `POLAR_MARGIN` (top 4, right 8, bottom 8, left 8) — but `pies-y` and
`pies-x` still draw a real cartesian axis (categorical y / x band). For those,
the base handed to the estimator is `POLAR_MARGIN.left`/`.bottom` (8), so the
floor grows off 8 rather than the phantom 76/64 the polar path never
reserved. A true polar chart (pie / radar) has no cartesian tick labels, so
the estimator returns 0 and the collapsed 8px base stands.

The 1.4 line-height multiplier accounts for ascender + descender + leading.
The 25 `titleLabelGap` matches `TITLE_LABEL_GAP_PX` in the solver — without
it the title would clip ~2-5px past the canvas bottom (was Bug #8).

**Interior chrome (un-shared axes).** The two helpers above size the
chrome of the row/column that carries the shared axis TITLE. Interior
rows/cols under `shareX=false` / `shareY=false` draw their own ticks
and tick labels but no title, so they get their own pair:

```
estimateInteriorBottomChrome = tickReserve(10)
                             + labelWidth × |sin(angle)|
                             + fontSize × 1.4 × lineCount × |cos(angle)|
                             + 8                     (0 when no x labels)
estimateInteriorLeftChrome   = labelWidth + 24       (0 when no y labels)
```

These are ABSOLUTE chrome values, not deltas above a base — unlike the
`extra` the two outer helpers return. `facetLayoutSolver.cellMargins`
picks one of three regimes per side: the edge row/col that carries the
axis gets `cellMargin + floor`; an interior row/col with the axis
SHARED gets the flat `SHARED_INTERIOR_AXIS_RESERVE` (4px — spine only,
since it draws no ticks or labels); an interior row/col with the axis
UN-shared gets the interior-chrome estimate. So the 4px reserve and
these helpers are alternatives for the same slot, never additive.
The solver computes them **per row / per column** (max across the
panels in that row/col), not as one global max, so a wide-label panel
in one column doesn't inflate an unrelated column's chrome while
spines still line up within each column. `estimateInteriorLeftChrome`
deliberately reuses `estimateExtraLeftMargin`'s `labelW + 24` formula
minus the title term, so leftmost-column and interior-column chrome
match exactly when there is no y-title — which is what keeps the axes
aligned across all columns in that case.

All four helpers use the 0.55-char-width estimator (`charWidthFactor`) as a
fallback. Note its sibling `charWidthConservativeFactor` (0.6), also exported
from `estimateMargins.ts`: that one is a deliberate OVERestimate used only for
fit / overlap gating (data-label overlap nudging, hierarchy label fitting) and
never for layout reservation. **In
production, PlotCanvas pre-measures the longest label per axis via
`canvas.measureText` and passes the measured width to the solver, which
uses it in preference to the estimate** (Bug #7). The 0.55 estimate is
20-30% too wide for narrow fonts like DM Sans / Inter; measurement gives
exact pixel parity. When the axis sets an explicit d3-format spec
(`AxisConfig.customFormat`, e.g. `"$,"`), PlotCanvas formats the
representative min/max BEFORE measuring, so the reserve matches the
on-screen label (`"$140,000"`, not the raw `"140000"`).

**X-tick right overhang.** Unrotated x-tick labels are center-anchored on
their tick. On a continuous axis d3 lands the last tick at (or near) the
domain max — i.e. at `inner.x1` — so ~half the label width spills past the
plot's right edge into the `cellMargin.right` (BASE_MARGIN.right = 24) chrome.
A wide label like `"$140,000"` overruns 24px and clips its last character.
The solver's `xTickRightOverhang` (computed over bottom-row panels only)
reserves `max(0, rightExtent − cellMargin.right)` on the outer right, where
`rightExtent` is `w/2` unrotated, `0` for negative-angle (end-anchored,
leaning up-left away from the edge), and `w·|cos|` for positive-angle
(start-anchored) labels. It's a per-panel flag (`SolverPanelInput.
xAxisContinuous`) so band axes — whose edge ticks inset by half a step —
opt out and don't over-reserve.

**Interval measure axis.** An interval's measure axis (`lib/intervals`) samples its labels, and weighs "size by unit", over its field's extent joined with `intervalExtent`; with no field of its own (`x + interval`) it is still a continuous quantitative axis (`xAxisContinuous`, the facet range gates) — [solverPanelInputs.ts](src/contexts/chartBuilder/components/viz/plotCanvas/solverPanelInputs.ts), matching the renderer's `intervalMeasureRaw`. On a continuous category axis, interval kinds with a width (box, bars, ticks, error-bar caps) pull the renderer's range in by half a mark at each end (`insetIntervalCategoryScale`) so the end marks stay on the plot; the solver still reserves for the un-inset edge ticks, which only over-reserves by that half-mark.

---

## 6. Proportional sizing

Activated when `proportionalSizing=true` (UI: "Size row heights /
column widths by category count" or "… by unit range"; "panel heights /
panel widths" when there is a single row / column).

```
xWeight (per panel) = if proportionalSizingByUnit: drawn x-domain span
                      else:                        # x-categories
yWeight (per panel) = if proportionalSizingByUnit: drawn y-domain span
                      else:                        # y-categories

colWeights[c] = max(xWeight for panels in col c)
rowWeights[r] = max(yWeight for panels in row r)

innerWidths[c]  = availableInnerW × colWeights[c] / sum(colWeights)
innerHeights[r] = availableInnerH × rowWeights[r] / sum(rowWeights)

# per panel: shrink inside the cell when smaller than its strip's max
panel.inner.height = innerHeights[r] × yWeight / rowWeights[r]   # bottom-aligned
panel.inner.width  = innerWidths[c]  × xWeight / colWeights[c]   # left-aligned
```

### Per-panel sizing within a row / column

Cells stay a grid (one height per row, one width per column), but a
panel's plot rect is drawn only as tall as its own weight: a row takes
its tallest panel's height and every other panel in it shrinks inside
its cell, **bottom-aligned** so the row's x axes share a baseline.
Columns mirror it — narrower panels are **left-aligned** so y axes line
up. Because row heights are already distributed by `rowWeights`, one
px-per-unit (or per category) holds across the whole figure. A wrap
facet label follows its panel's shifted top edge. Under a shared axis
every panel in the group has the same weight, so nothing shrinks; a
pixel panel-dim override or a fixed aspect ratio skips the shrink.
Nothing downstream reads `cell` — everything draws into `inner`.

`proportionalWeightSource` flag distinguishes the two modes:

- `"categoryCount"` (default): weights are integer category counts.
- `"axisRange"` (by-unit): weights are quantitative ranges (can be sub-1
  fractional values, e.g. data range 0.01–0.25). The range is the span of
  the domain the axis DRAWS, not the raw data min–max: every renderer
  rounds the auto-fit ends outward with d3's `.nice()` (data 1.2k–32k
  draws 0–35k), and a user-pinned end — facet override, else the axis
  panel's Scale range — stays exact. Weighing the raw extent gave every
  panel a different px-per-unit, so one tick value sat at a different
  height in each panel.

### Share-axes × proportional interaction

When the user shares an axis, every panel builds its scale from the
FULL dataset rows (not just its own filtered subset — see §4 "Effect on
scale"). PlotCanvas **mirrors this for weight computation**: under
shareX, `xWeight` is computed from the full dataset's x-values per
panel — making every panel see the same `xWeight` — and so colWeights
become naturally uniform. Same for shareY → uniform rowWeights.

This means proportional sizing and share-axes "Just Work" together
without solver-side special cases. The solver is dumb about
share-axes for weight purposes; the smarts live in PlotCanvas where
the full dataset is in scope.

Practical consequences:
- shareX + proportional: x-spacing uniform across rows (because shared
  x-axis already guarantees that). xWeight uniform → cols same width.
- shareY + proportional: y-spacing uniform across cols. yWeight uniform
  → rows same height.
- shareX=false + proportional: per-panel `xWeight` varies → cols can
  vary in width by category count (or quant range under by-unit).
- shareY=false + proportional: per-panel `yWeight` varies → rows can
  vary, and panels within a row can differ (shorter ones shrink inside
  their cell, see above).
- The "1-col proportional tall stack" use case (default shareX=true,
  user wants varied row heights): shareX doesn't constrain yWeight,
  so per-panel y-category counts still drive different row heights.

### Weight floors

- For category count: `Math.max(1, count)` — a no-category panel still
  reserves 1 slot.
- For axis range: `Math.max(1e-9, range)` — only protects against
  divide-by-zero. The actual floor value doesn't matter because the
  solver distributes by ratio. A previous floor of 1 silently flattened
  sub-1 ranges into uniform widths.

---

## 7. Title positioning

```
chartTitle.y = titleReserve × 0.7 + titleLinesGrow + offsetY + titleAwayGrow
                                                              ^^^^^^^^^^^^^
                                                              cancels negative offsetY,
                                                              keeps title in view

subtitle.y   = titleBand + subtitleReserve × 0.75 + subtitleLinesGrow
               + offsetY + subtitleAwayGrow

xTitle.y     = plotBottom + xTitleGap + min(0, offsetY)
                                        ^^^^^^^^^^^^^^^
                                        positive offset absorbed by plot growth
                                        (negative still shifts title toward plot)

yTitle.x     = plotLeft - yTitleGap + offsetX
                                      (negative offsetX → leftGrow + canvas adjust)
```

**Multi-line titles grow up.** A chart title, subtitle or facet panel
label with line breaks (Shift+Enter) reserves one line step
(`TITLE_LINE_STEP_EM` = 1.2em) per extra line ON TOP of its single-line
band (`titleBand` / `subtitleBand` in plotLayout.ts; the facet band
grows for the tallest panel label via `FacetLabelInput.lines`, which
`buildSolverInput` counts over every panel's label text). The rect's
`y` is the BOTTOM line's baseline — the single line's natural spot
pushed down by exactly that added room (`titleLinesGrow` /
`subtitleLinesGrow`) — and the renderer stacks the earlier lines upward
from it (`TextRect.growUp` → `renderMultilineTspans({ growUp })`, a px
lift on the first tspan so a differently-sized prefix can't scale it).
So the bottom line keeps the single line's distance to whatever sits
below it (subtitle, plot, panel), every panel's label bottom-aligns in
the shared band whatever its own line count, and the extra lines take
their room from above: the plot shrinks in fit mode, the canvas grows
in scroll mode. `clampBaselineY` receives the lift as `extraAbove` so
the FIRST line is what stays inside the top buffer. The x / y axis
titles keep the first-line convention (their bands already size by
line count). `legendPlotInsets` (`lib/legendLayout`) mirrors the grown bands in its
`plotTopOffset`, so an outside legend still lands on the plot's top
edge under a two-line chart title — and a right / left legend whose
own section title wraps lifts by the extra height
(`measureLegendTitleGrowth` / `liftLegendBox`) so its entries and the
title's bottom line stay put.

The chart-title prefix ("FIGURE 5.") is NOT a solver concern: it renders
as a styled `<tspan>` in the title's first text chunk (only the prefix
tspan carries `x`/`dy`; the first title line's tspan has neither), so
the browser's `text-anchor` aligns prefix + title as one run at
`chartTitle.x`. The band's height is unchanged — the prefix rides the
first line — and `hasChartTitle` (text OR active prefix) is the single
presence check the solver spec, `ChartCanvas` and the render gate share.

**Chart titles stay in view horizontally.** The chart title and subtitle
keep their aligned anchor (left / center / right of the plot span) as
long as the text fits the FIGURE: the canvas plus `SolverInput.titleOverhang`,
the room past the canvas's left / right edge that the column beside a
left / right edge legend provides — blank above the plot's top edge,
where the legend starts. `ChartCanvasBody` MEASURES that room (flex row
width − chart area width, plus the chart area's own `CHART_PAD`; the
legend's sizing rules never enter, so fixed widths and multi-column
caps are covered) and hands it to PlotCanvas → `buildSolverInput`,
which also canvas-measures each title's widest line
(`measureTitleWidth`, the prefix run included) as
`SharedTitleInput.textWidth`. `clampTitleAnchorX` then slides the anchor
only as far as the text needs to keep `VIEWPORT_BUFFER_PX` from the
figure's edges, so alignment is untouched whenever the text fits where
it is; text wider than the whole figure keeps its anchor side in view
(a left-aligned title still starts at the buffer, a right-aligned one
still ends at it, a centered one centers on the figure). Unmeasured
text (no canvas API — the unit tests) is never moved, and scroll mode
ignores the overhang: its box clips at the container. The paint side:
the plot SVG is `overflow="visible"` (an attribute, so the clone that
`serializeEmbedCapture` nests in the exported figure keeps it),
everything but these two texts is wrapped in a `<g clip-path>` to the
SVG's own rect (`data-canvas-clip`) — the same clip the box used to
apply, so maps, over-wide labels and the rest behave exactly as before
— and the title / subtitle are drawn AFTER that group, so they may run
past the SVG into the legend column and still paint on top. Top /
bottom / inside legends and the split embed's chart part report no
overhang; there the titles can only slide within the canvas.

Where:

```
xTitleGap = TICK_LINE_PAD (6)
          + xLabelVerticalPx   ← uses real rotated extent: labelW × |sin| + fontSize × 1.4 × |cos|
          + TITLE_LABEL_GAP_PX (25)
          + xTitle.fontSize
          + max(0, xTickLabelDy)   ← tick-label "Adjust position" nudge toward the title

yTitleGap = max(24 + fontSize/2,
                longestYLabelPx
                + yLabelInset            ← yTickLength + 4: where Axes.tsx anchors the labels
                + TITLE_LABEL_GAP_PX (25)
                + (yTitleHorizontal ? 0 : fontSize/2))
                  ↑ rotated y-title's bbox-half-extent
          + max(0, -yTickLabelDx)  ← tick-label "Adjust position" nudge toward the title
```

`longestYLabelPx` comes from PlotCanvas's `canvas.measureText` measurement
when available; otherwise the 0.55-char-width estimate. The x-side folds a
longer-than-default tick mark in the same way the nudge is folded
(`max(0, xTickLength − 4)` on both `xTitleGap` and `bottomFloor`); a
shorter tick never pulls a title inward.

**What gets measured.** `buildSolverPanelInputs` samples, per panel, the
labels the axis will actually DRAW, not the raw column: the field each
axis reads comes from `axisFieldsFor(mode)` (vertical bars / areas draw
`length` on y, horizontal ones on x — reading `encodings.y` there sampled
nothing, measured 0px and let the y-title land on the tick labels), and a
continuous axis contributes its tick labels — d3's nice ticks at the axis
Count over the data extent, `count` even ticks when both Scale-range ends
are pinned, plus in-domain Custom breaks — run through the axis Format.
A DATE axis is sampled as dates: cells parse through `parseValue`
(epoch ms), the ticks are `scaleTime`'s (calendar-snapped even ticks when
both ends are pinned) and the labels come from the axis's ONE uniform
time format (`uniformTimeFormat`), so the solver measures "1949", not "-662688000000". Sampling
the raw ms numbers made the auto-rotate check see collisions the drawn
labels never had and reserve a rotated-label band under a level axis —
the blank strip between the tick labels and the x title on a line chart
with a pinned date range (October 2026).
The measure axis of bars / areas uses the renderer's extent rules: the
per-category STACK total under Stack mode (`computePanelMeasureMax`), a
negative floor only for `supportsNegativeMeasure` modes, and the per-bin
row count (or density share) for a histogram, which has no field at all.
A bar slice adds up ALL of its rows, so the row-based bound first sums
rows per slice (category + the field of every mapped stack channel,
`stackSliceFields`) and only then walks the leaves, exactly as
BarPlot's own bound walks its aggregated stacks. Until November 2026 it
took each row as a slice of its own, so an un-stacked bar that adds up
several rows was bounded by its tallest ROW: the solver sampled tick
labels narrower than the ones drawn, and a shared facet axis could stop
short of the bars.

The tick-label "Adjust position" nudge moves ONLY the tick labels (the
spine, tick marks, title, and gridlines stay put), so the labels' rendered
edge can shift toward the title. The gap formulas fold in the
toward-the-title component (`yTickLabelDx < 0` = labels left, toward the
y-title; `xTickLabelDy > 0` = labels down, toward the x-title) so the title
keeps `TITLE_LABEL_GAP_PX` from where the labels actually draw; the away
component is ignored — titles never chase labels inward. The x-side nudge
also grows `bottomFloor` (the `estimateExtraBottomMargin` result doesn't
know about it), so the pushed-down title still fits the canvas.

---

## 8. Asymmetric offset behavior (away from plot)

This is the trickiest part of the algorithm. Two cases diverged
intentionally:

### Chart title offset UP (toward away)

Per APPLICATION.md §6.4: canvas grows at the top; **plot moves DOWN** to
give the title room. Title's screen-y stays at its natural position
(the `titleAwayGrow` cancellation in the formula above keeps it there);
the plot's outer reserve grows.

### X-title offset DOWN (positive offsetY, away from plot)

Canvas matches container (no growth). `outerReserves.bottom =
bottomGrow = offsetY`, which subtracts from `inner.height` → plot's
bottom edge moves UP by `offsetY` → graph shrinks. The title's `y` is
computed as `plotBottom + xTitleGap + offsetY`; because `plotBottom`
moved up by `offsetY`, the `+ offsetY` exactly cancels the shift,
leaving the title at its natural screen position. Net: title stays
put, graph shrinks. Matches the user intent: "title is moving down,
but we're keeping the full display in the viewport."

### X-title offset UP (negative offsetY, toward plot)

Multi-phase, implemented June 2026:

- **Phase 1** (`|offsetY|` ≤ `extensionRoom`): `bottomGrow` becomes
  NEGATIVE (clamped at `-extensionRoom`), which makes `outerReserves.
  bottom` shrink → `inner.height` grows → the plot's bottom edge moves
  DOWN by `|offsetY|` toward the title. Title stays at its natural
  screen y.
- **Phase 2** (`|offsetY|` > `extensionRoom`): `bottomGrow` clamps at
  `-extensionRoom` (plot's bottom is at viewport-bottom minus the
  buffer). Excess offset moves the title UP via the
  `+ offsetY` term in `xTitle.y = plotBottom + xTitleGap + offsetY`.
  Title visually advances over the plot.
- **Phase 3** (title would clip viewport top): the solver detects the
  desired-title-y vs `VIEWPORT_BUFFER_PX + ascender`, computes the
  excess as `phase3TopGrowFromXTitle`, and adds it to
  `outerReserves.top`. Plot's top edge shifts DOWN, plot shrinks from
  top. Title is then clamped at the buffer by `clampBaselineY`. The
  user sees title at viewport top + buffer, plot below it with a
  proper gap — Phase 3 visual separation. Approximation: uses
  `containerHeight` instead of computed `canvasH` (exact for fit
  mode; slightly over-shrinks in scroll mode, acceptable).

`extensionRoom = max(0, BASE_MARGIN.bottom + bottomFloor − VIEWPORT_BUFFER_PX)`.
For a default chart with an x-title that's ~75 px past the natural
plot.bottom before Phase 2 kicks in.

### Y-title offset RIGHT (positive offsetX, toward plot)

Symmetric multi-phase, implemented June 2026:

- **Phase 1** (`offsetX` ≤ `leftExtensionRoom`): `leftGrow` becomes
  NEGATIVE → plot's left edge moves LEFT toward title. Title stays at
  natural screen x.
- **Phase 2**: `leftGrow` clamps at `-leftExtensionRoom`. Title moves
  RIGHT into / over the plot via the `+ offsetX` term.
- **Phase 3** (title would clip viewport right): `phase3RightGrowFromYTitle`
  computed similarly to x-title's top-grow, added to
  `outerReserves.right`. Plot's right edge shifts LEFT, plot shrinks
  from right. Title clamped at the right-side buffer.

`leftExtensionRoom = max(0, BASE_MARGIN.left + leftFloor − VIEWPORT_BUFFER_PX)`.
For a chart with a y-title that's ~66+ px past the natural plot.left.

### Chart title and subtitle

These titles sit at the canvas TOP, above the plot. Their multi-phase
treatment is asymmetric to the axis titles because the area ABOVE the
plot is already title chrome — there's no neutral chrome region to
"extend into" the way an axis title can extend the plot toward
itself. Behavior:

- **Negative offsetY** (away from plot, title moves up): `titleAwayGrow`
  / `subtitleAwayGrow` grow `outerReserves.top` → plot moves DOWN
  away from title. Title stays at natural screen-y. Standard since
  before May 2026.
- **Positive offsetY** (toward plot, title moves down): title shifts
  down freely, can overlap with the plot. `clampBaselineY` prevents
  it from clipping the canvas bottom (10 px buffer). No plot-shrink-
  from-bottom companion behavior — that would require adding to
  `bottomGrow` and intertwine with x-title's bottom-grow path
  (deferred; existing behavior is generally usable).
- **offsetX past the canvas edge** (2026-12-03): the title is anchored to
  the plot — its left edge, middle or right edge, by alignment — plus the
  offset, and is held on the canvas. The offset used to stop counting
  where the text reached the edge: the number kept going and nothing
  moved. Now the part the edge swallowed is asked for as room on that
  side (`titleSidewaysPush`, in the same second solve as the facet-title
  keep-in-view), so the plot ends up the set distance from the title —
  the sideways twin of a push up. Only an anchor that room can move
  asks: a left-aligned title pushed left follows the plot's left edge
  one for one; a centered one follows by half, so it asks for twice the
  shortfall; a title aligned to the FAR edge (right-aligned, pushed
  left) just stops. A title too long for the figure with no offset asks
  for nothing. The room is a soft reserve (§2): the plot shrinks to
  nothing and then the push stops. With a side legend the title first
  slides into the legend's band (`titleOverhang`), and asks only for
  what is left.
- **offsetX counts from where the title is drawn** (2026-12-07,
  `chartTitleX`): the title's resting spot is its anchor on the plot,
  slid only as far as keeps the text in view. The offset is added to
  THAT spot and the result held in view again. It used to be added to
  the raw anchor, so a title the clamp had already slid — a centered
  title wider than its plot beside a legend — spent the offset undoing
  the slide: the X box counted up and the title sat still.
- **A title too long for the figure** (wider than the canvas plus its
  overhang) cannot be kept in view, so holding it pinned it to one spot
  and the push it asked for shrank the plot on every step. It now moves
  by the offset as asked, as far as leaves 40 px of itself on the
  figure, and asks for no room.
- **Floating legend beside the plot**: the chart area is padded to make
  room for it (`computeInsideExtras`). That pad is passed as
  `titleOverhang` too, like the band over a left / right legend, so a
  title wider than the padded chart rests aligned to the plot and can
  slide over the blank band above the legend.
- **`TextRect.nudge`**: how far the offset actually moved the title /
  subtitle from its resting spot (x as above; y only for a toward-the-
  plot offset — a push away moves the plot, not the title). Canvas
  margins take it back out when they measure (§16).

### Y-title — left direction (away)

- **Negative offsetX** (title moves LEFT, away from plot): `leftGrow`
  adds to outer reserve's left → plot's left edge moves RIGHT →
  plot shrinks from left. Title stays at natural screen-x.

### A plot extended toward its title keeps its tick labels (2026-11-13)

Pulling an axis title toward the plot hands the plot the room the title
left: the x-title's `bottomGrow` and the y-title's `leftGrow` go negative
and the plot's edge moves out, up to `extensionRoom` / `leftExtensionRoom`.
That room used to be the axis chrome minus the viewport buffer, so the
plot's edge could reach the buffer — and the tick labels, which hang from
that edge wherever it goes, were cut off by 3–10 px (the browser layout
sweep found it on every cartesian chart past an offset of about 70). The
room is now the chrome minus the buffer AND the tick labels' band (the pad
to the labels, their own extent, and any nudge toward the title), so the
edge stops where the labels still fit. Small pulls are unchanged: one
pixel of plot per pixel of offset.

### Offset TOWARD the plot (overlap case)

No canvas/plot adjustment. Title moves into existing margin, may overlap
axes or chart. Intentional — user can deliberately place the title over
the chart if they want.

### Viewport buffer (implemented)

`VIEWPORT_BUFFER_PX = 10`. Every title's primary-axis screen position
is clamped at the end of the title-positioning math so its bounding
box stays at least 10px from the corresponding canvas edge:

- **Chart title / subtitle / x-title** — clamped via `clampBaselineY`,
  which accounts for the ascender (~`0.8 × fontSize` above baseline)
  and descender (~`0.2 × fontSize` below). Baseline-y is constrained to
  `[BUFFER + ascender, canvasH − BUFFER − descender]`.
- **Y-title rotated** — `clampRotatedTitleX` clamps `center.x` to
  `[BUFFER + fontSize/2, canvasW − BUFFER − fontSize/2]` so the
  ±fontSize/2-wide bbox doesn't clip the canvas left/right edge.
- **Y-title horizontal** — `clampHorizontalYTitleX` clamps `anchor.x`
  (text-anchor "end") to `[BUFFER + textWidth, canvasW − BUFFER]` so
  the leftmost rendered character can't fall off the canvas left
  edge.

Those hold each title ACROSS the direction its text runs. Each is also
held ALONG it (implemented 2026-11-13) — the direction "Adjust position"
slides an x-title sideways or a y-title up and down, where nothing used
to stop it and the title left the page:

- **X-title** — its anchor x stops where the text's far end reaches the
  buffer. The text's extent either side of the anchor follows from its
  alignment (`spanAround`: all of it after a left-aligned anchor, all of
  it before a right-aligned one, half each when centered) and its
  canvas-measured width.
- **Y-title rotated** — the same along y. Rotated −90° the text reads
  bottom-to-top, so what lies "after" the anchor is ABOVE it: a
  floor-anchored ("left") title has its whole length above its anchor.
- **Y-title upright** — its first-line baseline is held by an ascender
  above and, below, the descender plus one line step per further line,
  so every line of a wrapped title stays on the page.

One helper does all three (`keepSpanInView(pos, before, after, size)`):
`pos` moves only as far as it must, one pixel per pixel, and a span
longer than the room centers on the canvas — which is where the clamp
lands as the room closes, so nothing jumps on the way.

Every clamp above — across and along — is one primitive since
2026-11-15: `keepSpanWithin(pos, before, after, lo, hi, tooLong)`, "keep
the span `[pos − before, pos + after]` inside `[lo, hi]`".
`clampBaselineY`, `clampRotatedTitleX`, `clampHorizontalYTitleX`,
`clampHorizontalYTitleLeftX`, `clampTitleAnchorX` and `keepSpanInView`
are one-line views of it that differ only in what they pass: the text's
extent either side of the anchor, the bounds, and which end wins when
the span is longer than the room (a title's start, its end, or its
middle). Nothing moved: each keeps the numbers it had.

It needs the title's measured width (`SharedTitleInput.textWidth`), which
`buildSolverInput` now measures for the axis titles as it already did for
the chart title and subtitle. Unmeasured (0 — no canvas API) the anchor is
left as aligned. The same measured width now sizes an UPRIGHT y-title's
band (`estimateExtraLeftMargin`'s `yTitleWidthPx`) and places its block;
it used to be estimated from the character count, 10–20% off on common
fonts, so the band was too wide or too narrow by that much. A chart with
an upright y-title shifts by the difference.

The clamp is a no-op for normal layouts; it only kicks in when the
user offsets a title aggressively. No layout reflow happens when
clamping fires — the title just stays at the buffer position. (A
fully integrated response — where the plot also adjusts when the
title would clamp — is part of the multi-phase open follow-up below.)

### Facet-title keep-in-view (implemented 2026-11-10)

Facet titles get the integrated response the chart titles above do
not: `solveFacetLayout` is now `solveOnce` run once, then
`facetTitleOverflow` measures every facet title's drawn extent — the
per-panel labels (`FacetLabelInput.textWidth`, canvas-measured by
`buildSolverInput`, with the folded-in `offsetX/Y` and either the
structural ±90 of a side placement or the paint-time `angleDeg`) and
the column / row header strips (`SharedTitleInput.textWidth` /
`angleDeg`) — via `textExtent` (anchor-relative line box, rotated about
the anchor). Any ink past a canvas edge (flush is fine; there is no
buffer) adds its overshoot, rounded up, to that side's
`extraTop/Bottom/Left/RightMargin`, and `solveOnce` runs once more. The
edge row / column moves inward by exactly the overshoot, so one extra
pass clears it; the left / right additions share the data-label
reserve's fit-mode clamp. The title keeps its place relative to its
panel and the plot shrinks (fit) or the canvas grows (scroll) — the
asymmetric-offset contract of §8, now also covering a title nudged
sideways or rotated out of its band. The per-panel offsets moved INTO
the solver for this (`FacetPanel` draws `p.facetLabel` as-is); the
strip offsets already were.

One visible consequence: a toward-the-plot x-title offset under
`xAxisTop` (§17) with no chart title above used to pull the facet band
off the top of the canvas; the pass now gives that overshoot back, so
the plot extends by the remainder only.

---

## 9. Canvas sizing

```
minCanvasH = outerReserves.top + outerReserves.bottom + facetLabelHeight
           + BASE_MARGIN.top + BASE_MARGIN.bottom + 20
canvasH    = max(containerHeight, naturalHeight, minCanvasH)

minCanvasW = outerReserves.left + BASE_MARGIN.left + BASE_MARGIN.right + 20
canvasW    = max(containerWidth, naturalWidth, minCanvasW)
```

The canvas matches the container in fit mode. `outerReserves.bottom`
includes `bottomGrow` (from positive x-title offsetY), which subtracts
from `inner.height` — so the offset shrinks the plot rather than growing
the canvas. See §8.

Under the budget (§2: fit mode, no pixel panel size, gap ≥ 0) the
`minCanvas` terms above are 0: the minimum carries a 20 px "smallest
plot", which would re-grow the canvas — a scrollbar — the moment a reserve
squeezed the plot below that. They apply as written only when the
container is too small for the fixed chrome (the unmeasured first render),
and in scroll mode. For the same reason the grid-origin shift of §10
(`ridgelineTopGrow` / `ridgelineLeftGrow`) does not grow a budgeted
canvas: a cell can start before the grid origin there only when an
interior column's tick labels, with y axes not shared, are wider than
everything to their left — chrome overlapping its neighbours, not a
ridgeline.

`naturalHeight` / `naturalWidth` come from `estimateNaturalDims`: the
canvas size needed to honor `minPanelPx` (scroll-mode floor) AND the
per-panel weight max × `minPxPerCategory`. When `gapY < 0` (ridgeline),
the natural calc suppresses growth — user opted into overlap, so cells
compress to fit. Same idea for `gapX < 0`.

If `canvasH > containerHeight`, the renderer wraps the SVG in a scroll
container — but only when `minPanelPx > 0` (i.e. "Scroll" mode in the
Aesthetics panel). In "Fit" mode (default), the canvas matches the
container and cells compress.

---

## 10. Gaps are plot edge to plot edge; negative gap (ridgeline)

`gapX` / `gapY` are measured between neighbouring PLOT RECTS (inner
rects), not cells: 0 = the plots touch. The chrome between two
neighbours — the first cell's right / bottom margin plus the next one's
left / top (interior tick labels, the 4px shared spine reserve, wrap
panel titles) — sits inside the gap. `computeGridChrome` turns the user's
gap into per-boundary CELL gaps, `cellGapsY[r] = gapY − bottom(r) −
top(r+1)` (negative whenever the gap is narrower than that chrome), and
`cellOrigin` places cells with them. Panel sizing reserves chrome only on
the grid's outer edges (`edgeX` / `edgeY`): span = Σ inner + edge chrome
+ (n−1) × gap. (Until 2026-10-20 the gap ran cell edge to cell edge, so 0
still left the chrome between plots; visuals v8 shifted stored gaps by
+30 and stamps `facet.gapsFrom: "plot"`.)

**Two neighbours' text never shares space (2026-11-15).** With the chrome
inside the gap, a gap narrower than it overlaps it, and where BOTH plots
put text between them that drew text over text: with each panel drawing
its own x axis ("Share X axis: None", or an uneven wrap), the next row's
panel titles landed on this row's tick labels at the default gap of 60
(tick labels ≈ 40 px, title band + pad ≈ 44 px). So the plot-to-plot
distance at a boundary is the user's gap, widened to the two text bands
when both are there:

```
gapsY[r] = gapY                                  if gapY < 0, or either side has no text
         = max(gapY, text.bottom(r) + text.top(r+1))   otherwise
```

and the same across columns. "Text" is a margin that holds tick labels
(not the 4 px reserve of a shared interior axis) or a facet title band,
counted in full (`cellMargins` → `text`). `cellGaps`, the panel sizes
(`spanGapsX` / `spanGapsY`) and the budget of §2 all use the widened
distance, so the room comes out of the plots and the canvas stays the
container.

**Short last row (2026-12-02).** In a wrap whose last row is short, the
columns that end a row early draw their tick labels there, so two rows
carry the x axis. Both used to take the full axis chrome
(`cellMargin.bottom + bottomFloor`, which includes the shared title's
room), so the boundary under the upper one widened more than the others:
a 3 × 3 wrap of 7 panels had a larger gap above its last row than above
its second, under Share X axis "All panels" (105 vs 90 px at the default
gap) and, less visibly, under "None". Now only the row at the grid's edge
takes the full chrome. When more than one row carries the axis,
`cellMargins` gives the others the labels-only interior estimate
(`interiorBottomChromePerRow`): their own under an un-shared axis, and
under a SHARED axis the max across rows for EVERY other row, counted as
text whether or not the row draws labels. Every boundary then widens
alike and the row gaps are equal. A full grid is unchanged.

Everything else about the gap is unchanged, on purpose: with one kind of
text between two plots, or none, the gap is taken as given — a small gap
still closes the plots up, 0 still makes them touch (panel titles then
run over the plot above, tick labels over the plot below: the user's
call), and a negative gap overlaps by exactly that much even where text
meets text, because a ridgeline asks for it. The one place this is not
smooth is that last case: a layout with both tick labels and titles
between its rows steps when the gap crosses from 0 to negative.
[facetLayoutSolver.invariants.test.ts](src/contexts/chartBuilder/lib/facetLayoutSolver.invariants.test.ts)
checks the rule over the generated layouts (369 of 3,000 broke it before).

`gapY < 0` means plot rects overlap cumulatively in the vertical
direction. A negative gap pulls each successive plot BACK by `|gapY|`
per row, so by row N the plot starts `N × |gapY|` above where it would
at gap 0.

Same idea for `gapX < 0` across cols (rare but supported — true
ridgeline charts are usually 1-col, but `gapX < 0` does the analogous
left-shift across cols if you want it).

`naturalGridH = 0` is forced when `gapY < 0` so the natural-canvas
calculation doesn't over-grow assuming positive gaps stacked between
cells.

**Panel-size freeze at gap=0** (implemented May 2026 per user
feedback): once a gap turns negative, the panel SIZE no longer
inflates with further-negative gap values. In `computeInnerDimsArrays`
we use `Math.max(0, gap) × (n-1)` when distributing the inner space,
so cell heights/widths stay at their gap=0 (plots touching) values once
we cross into overlap territory. The negative gap then ONLY drives
cumulative cell-position overlap (in `cellOrigin`), without
inflating panels. Pre-fix, more-negative gaps would "give back" space
and visually inflate the panels — odd UX when dragging the gap slider.

**Canvas extends at top for extreme overlap** (implemented June 2026
per user feedback): at extreme negative gapY (e.g. ≤ -80 for a
4-row stack with cellHeight=64), the cumulative cell shift drives
upper rows above `y = 0`, where they clip off the canvas. The solver
now detects this by simulating the cell positions and computes
`ridgelineTopGrow = max(0, naturalGridOriginY − minCellY)`. The
grid origin shifts down by that amount, canvas height grows by the
same, and scroll wrapper triggers if canvas exceeds container. All
panels remain visible regardless of gapY. Note: the cumulative-
negative-gap math naturally REVERSES the panel-y order at extreme
overlap (last data row ends up at top of stack); this is inherent to
"cells shift cumulatively toward origin" semantics and is accepted
as the visual cost of unbounded ridgeline support.

**Row titles follow the ridge, not the rect** (Oct 2026, user-reported:
the titles bunched at the top of the stack while the ridges sat
lower). With overlapping rows, most of a row's plot rect is also the
rect of the ridges behind and in front of it, so a title aligned to
the full rect lands inside a neighbour's ridge. The only band that is
one row's alone is the slice between the previous ridge's baseline and
its own (`ridgeSlice` in the row-header placement — the baseline step,
cell height + gap). Top / middle / bottom align the title's line box
within that slice, and `verticalAnchor` follows the alignment so the
text is flush with the slice edge: **bottom** sits ON the baseline (the
classic ridgeline label), **top** hangs just under the ridge above,
**middle** (default) floats in the row's own lane. The first row
borrows the step below it so every row reads the same. Applies only
when the plot rects really overlap (step shorter than the rect); at
extreme overlap the rows reverse and the slice means nothing, so the
full-rect placement stays. `offsetY` still nudges from there.
---

## 10b. Pixel-precise panel-size overrides

In addition to the automatic distribution (proportional / equal-split)
and the ridgeline gap behavior, users can specify **exact pixel
dimensions** for every panel via the **Panel width** / **Panel height**
inputs in the Facet panel. When set:

- Every panel's `inner.width` (or `inner.height`) is fixed to the
  specified value, regardless of proportional weights or rows/cols.
- The canvas grows to honor the override even in "Fit" mode. If the
  resulting canvas exceeds the container, the renderer wraps the SVG
  in a scroll container. The floor is the grid the solver will really
  lay out — each row's / column's own chrome via `cellMargins` (an
  interior row under shareX carries the 4px spine reserve, not the
  full x-axis band) placed with the SIGNED cell gaps, measured from the grid
  origin to the farthest cell edge (`gridFarEdge`). A ridgeline's
  overlapped rows therefore pull the floor back instead of stacking as
  if the gap were 0; spill above / left of the origin at extreme
  overlap stays `ridgelineTopGrow`'s job (§10). The earlier
  `rows × (override + full chrome)` estimate grew the canvas to about
  twice a 4-row ridgeline — scrollbars plus a band of empty canvas
  under the last ridge (user-reported Oct 2026).
- Override wins over proportional sizing AND over equal-split.
- Blank / `null` falls back to automatic distribution.
- One exception: in the grid/share shapes where proportional sizing is
  *meaningful* (see `rowSizingMeaningful` / `colSizingMeaningful` in
  channelConfig.ts — the same predicate that decides whether the sidebar
  shows the sizing toggle) and the sizing mode is not "off", a stored
  panel dim is ignored at render time. The UI clears the pixel input in
  that state (`useClearPanelDimWhenSizing`), so this only matters for
  stale values on loaded visuals. Everywhere else — including the
  default share="all", where sizing collapses to uniform weights — the
  pixel override applies. UI visibility and runtime gating share the
  helper, so they can't drift apart again.

Flow:
1. UI: `panelWidth?: number | null` and `panelHeight?: number | null`
   on `FacetConfig` ([channelConfig.ts](src/contexts/chartBuilder/lib/channelConfig.ts)).
2. PlotCanvas passes them as `panelWidthOverride` / `panelHeightOverride`
   on `SolverInput`.
3. `computeInnerDimsArrays`: when an override is set, `innerWidths` (or
   `innerHeights`) is `new Array(n).fill(override)` instead of the
   weight-based distribution.
4. `estimateNaturalDims`: the override sets a floor for the natural
   grid dimension (the laid-out grid's far edge, above), so `canvasW` /
   `canvasH` grow → scroll wrapper appears when needed.
5. Scrollbar gutter (PlotCanvas): a canvas that overflows on ONE axis
   gets a scrollbar that, on a platform with classic scrollbars, takes
   its width out of the other axis — so a canvas solved to the full
   container width overflowed by exactly that width and grew a second,
   useless bar. PlotCanvas measures the bar once
   (`lib/scrollbarWidth.ts`; 0 for overlay scrollbars) and re-solves
   with the gutter taken out of the non-scrolling axis. The wrapper is
   sized to the container and scrolls each axis only when the SVG
   really overflows it.

Use cases:
- Matching a print / export specification ("each panel must be exactly
  400×300 px").
- Fine-tuning a chart's visual rhythm after the auto-distribution gets
  it close.
- Locking dimensions while iterating on other settings (e.g. data
  labels, annotations) so layout doesn't drift.

---

## 11. Quantitative label representation

For quant axes, PlotCanvas can't see d3's tick formatter at solve time
(scale is built later in the mark renderer). It passes a
`toPrecision(4)`-formatted min/max as the representative tick labels
for margin estimation — close enough to d3's "nice" tick widths, but
doesn't blow up on raw values like `148.50000000001` (Bug #6).

This only affects the MARGIN ESTIMATE — actual rendered tick labels are
whatever d3 picks at draw time.

### The x tick labels' angle is decided once (2026-11-13)

A categorical x axis rotates its tick labels to −45° on its own when
neighboring labels would collide (`lib/autoLabelAngle.ts`). That decision
is the **solver's**, made from the plot width it solved, and the axis
draws the angle the solver reports:

1. `buildSolverPanelInputs` marks a panel's angle as automatic
   (`SolverPanelInput.xAutoAngle`: its tick labels and their measured
   widths) when the axis is categorical, no angle is typed and "Wrap text"
   is off. An explicit angle — 0 included — is passed through as is, and a
   continuous axis is always level.
2. `solveFacetLayout` solves with automatic panels level, then checks each
   against the inner width that solve gave it. A panel whose labels collide
   is rotated and the layout is solved again with the room rotated labels
   need. Labels only ever go from level to rotated (rotating can narrow a
   plot a little, never widen it), so the loop ends after a pass or two and
   cannot flip back and forth.
3. Each solved panel carries `xLabelAngleDeg`. PlotCanvas provides it
   around the panel (`SolvedXTickAngleContext`) and the axis draws it.
   Outside the canvas — a renderer mounted alone in a test — the axis
   still decides for itself from its real tick positions.

Before, the angle was decided twice: by `buildSolverPanelInputs` from an
ESTIMATE of the plot width (the container less fixed margins, split by
columns), to reserve the room, and again by the axis from the real width,
to draw. Near the threshold the two disagreed, which showed as a blank
strip under level labels or as rotated labels running into the axis
title. The estimate also ran the collision check on a continuous axis's
sample ticks, reserving room for a rotation that axis never draws.

The solver's check spaces the labels evenly across the plot
(`width / count`); a band scale's padding makes the real spacing a percent
or two tighter. That only moves where the single decision falls by a
pixel or so — it can no longer make the reserve and the drawing disagree.

---

## 12. Title-offset symmetry — RESOLVED

All four titles now follow the "plot edge moves AWAY from title; title
stays at natural screen position" convention when the user offsets a
title AWAY from the plot:

- Chart title up (negative offsetY): `topGrow` adds to outer top
  reserve → plot top moves down → graph shrinks from top.
- Subtitle up: same via `subtitleAwayGrow`.
- X-title down (positive offsetY): `bottomGrow` adds to outer bottom
  reserve → plot bottom moves up → graph shrinks from bottom.
- Y-title left (negative offsetX): `leftGrow` adds to outer left
  reserve → plot left moves right → graph shrinks from left.

The "toward plot" direction for each is unchanged — title moves freely
into the plot area, can overlap chrome / marks.

The viewport-buffer clamping and the multi-phase toward-plot behavior
are implemented too — see §8 (June 2026).

---

## 13. Magic numbers worth flagging

These are constants in the solver / margin estimator that don't have
explicit justification in the doc but materially affect layout:

| Constant | Value | Where | Why |
|---|---|---|---|
| `BASE_MARGIN.top` | 16 | plotLayout.ts | Above plot, below facet label |
| `BASE_MARGIN.right` | 24 | plotLayout.ts | Right of plot |
| `BASE_MARGIN.bottom` | 64 | plotLayout.ts | Below plot — accommodates tick labels + some title room |
| `BASE_MARGIN.left` | 76 | plotLayout.ts | Left of plot — accommodates tick labels + some y-title room |
| `FACET_LABEL_HEIGHT_PX` | 20 | PlotCanvas.tsx | Per-panel facet-label band |
| `FACET_SIDE_BAND_PAD` | 8 | facetLayoutSolver.ts | Padding each side of an upright Left / Right facet-title band |
| `TITLE_RESERVE` | 36 | plotLayout.ts | Above chart, for chart title |
| `SUBTITLE_RESERVE` | 22 | plotLayout.ts | Below chart title, for subtitle |
| `SHARED_INTERIOR_AXIS_RESERVE` | 4 | facetLayoutSolver.ts | Interior row/col chrome under share-axes |
| `TITLE_LABEL_GAP_PX` | 25 | layoutMetrics.ts | Gap between tick labels and axis title |
| `TICK_LABEL_LINE_EM`, `AXIS_TITLE_LINE_EM` | 1.4 | layoutMetrics.ts | Line height of a tick label / an axis title, in ems |
| `X_TITLE_PAD_PX` | 6 | layoutMetrics.ts | Pad between a wrapped x-title's lines and the canvas edge |
| `TICK_RESERVE_PX` | 10 | layoutMetrics.ts | Floor kept for tick labels when the budget runs out |
| `X_TICK_LABEL_END_PAD_PX` | 8 | layoutMetrics.ts | Room past the last x tick label |
| `Y_TICK_CHROME_PAD_PX` | 24 | layoutMetrics.ts | Tick line + pad beside the y tick labels |
| `Y_TICK_LABEL_INSET_PX`, `X_TICK_LABEL_INSET_PX`, `X_TICK_LABEL_INSET_TOP_PX`, `X_TICK_LABEL_INSET_ROTATED_PX` | 4, 12, 8, 6 | layoutMetrics.ts | Where the axis draws its labels relative to the plot edge — the solver predicts with the same numbers the axis draws with |
| `TICK_LINE_PAD` | 6 | facetLayoutSolver.ts | Gap between plot edge and tick labels |

The `layoutMetrics.ts` rows are the numbers the solver, the margin
estimator (`estimateMargins.ts`) and the axis renderer (`Axes.tsx`) each
used to keep a copy of — a prediction only holds while it uses the number
the renderer draws with, so they are one export now (2026-11-15; a pure
move, no value changed).

| Constant | Value | Where | Why |
|---|---|---|---|
| `charWidthFactor` | 0.55 | estimateMargins.ts | Avg sans-serif px-per-char per fontSize unit |
| `charWidthConservativeFactor` | 0.6 | estimateMargins.ts | Deliberate OVERestimate for fit/overlap gating (data-label nudging, hierarchy label fitting) — not a layout-reservation number |
| `MIN_TITLE_X` | 12 + fontSize/2 | facetLayoutSolver.ts | Floor for y-title's distance from canvas left edge |
| `DEFAULT_MIN_PX_PER_CATEGORY` | 20 | facetLayoutSolver.ts | Scroll-mode floor: each category gets ≥20px |
| `DEFAULT_MIN_PANEL_PX` | 200 | facetLayoutSolver.ts | Scroll-mode floor: each panel gets ≥200px |
| `LABEL_RESERVE_PAD_PX` | 4 | dataLabelReserve.ts | Breathing pad on the overflowing side of the data-label edge reserve, so measureText's side-bearing/subpixel shortfall can't nibble the last glyph (§2) |
| `ANNOTATION_RESERVE_PAD_PX` | 2 | annotationReserve.ts | Breathing pad past an annotation's outermost edge (stroke half-width already counted) before it reserves canvas room (§2) |

---

## 14. Things I'm less sure about

- **`SHARED_INTERIOR_AXIS_RESERVE = 4px`** — magic number, no
  justification. Might be too thin (interior axis spines clip?) or too
  generous.
- **`fontSize/2` in yTitleGap formula** — compensates for rotated
  y-title's bbox half-extent when `text-anchor="middle"`. I think this
  is right but haven't proven it from first principles.
- **Shared interior reserve under `shareX + shareY` in 2×2** — top-left
  cell has full chrome on top + left; bottom-right cell has full chrome
  on bottom + right; the other two have full chrome on two adjacent
  sides + SHARED on the other two. Asymmetric but works in practice.
- **Quant range floor of `1e-9`** — protects divide-by-zero in
  `colWeightSum`. For mixed scales (millions vs 0.01) the proportional
  split could produce sub-pixel cells. There's no minimum-pixel-per-panel
  enforcement in fit mode.
- **Title alignment** — chart title / subtitle / x-title / y-title each
  have left/center/right alignment along the plot grid extent. Y-title's
  alignment options (top/center/bottom) map to its y position via a
  ternary in the title-position formula. Hasn't been stress-tested
  against the asymmetric offset behavior.

---

## 15. Fixed aspect ratio

The Aesthetics panel's "Fix aspect ratio" option pins every panel's
inner plot rect to a user-chosen shape. It reaches the solver as
`SolverInput.aspectRatio?: number | null` — the desired
**height / width** ratio (PlotCanvas computes it as Height ÷ Width from
`ChannelConfigs.aspectRatio`). `null` / `undefined` / `≤ 0` = off.

**Ratio wins.** At the top of `solveFacetLayout`, when the ratio is
active the input is shadowed once so every downstream reader sees a
neutralized configuration:

- `panelWidthOverride` / `panelHeightOverride` → `null` (§10b pixel
  overrides are bypassed),
- `proportionalSizing` → `false`, and
- `minPanelPx` → `0` (scroll-mode panel minimums are forced to fit
  mode — a shrunk-to-ratio panel can't honor them, and fit mode avoids
  a scroll wrapper over mostly blank canvas; the ratio never triggers
  scrolling).

A uniform per-panel shape can't coexist with differently sized panels
sharing row/col tracks, so the ratio simply takes precedence rather
than trying to reconcile.

**Shrink rule.** The solver first computes the uniform inner
width/height arrays exactly as it would with the ratio off (equal
split of the available grid space). Then, with `w` / `h` the resulting
per-panel inner dims and `r` the ratio:

```
w·r ≤ h  ?  heights := w·r  :  widths := h/r
```

i.e. the binding dimension keeps its solved size and the other
SHRINKS to match. Because the neutralized input guarantees uniform
arrays, constraining index 0 and filling the arrays is exact.

A zero dimension is not exempt. When a reserve squeezes one dimension
to nothing (a title pushed far from the plot, a wide data label), the
rule gives `0 × r` or `0 / r`: the other dimension follows it to
nothing. The shrink used to be skipped at zero, which left the other
dimension at full size, so the plot snapped between "full width, no
height" and a sliver one pixel later — 99 of the 440 one-pixel sweeps
in the invariant tests (§18) contained that jump.

**Never grows.** A dimension is only ever reduced — the ratio never
requests more space than the ratio-off solve produced, so it can't
force scroll mode or push chrome around.

**Leftover space.** The freed pixels are NOT redistributed to panels —
gaps and chrome keep their ratio-off sizes, and per-cell origins are
still cumulative sums of the SHRUNK cell dims — but the grid is
CENTERED in the freed space: the solver shifts the grid origin by half
the slack per axis, and strip headers follow the shift. The slack (the
space unused by the placed grid: the shrink plus any ridgeline
overlap, since the used extent is measured with signed gaps) is
exposed as `FacetLayoutSpec.figureSlack`. ChartCanvas consumes it via
`currentRenderedFigureSlackAtom`: edge legends are pulled toward the
figure by half the slack with a PAINT-ONLY `transform` (a real
negative margin would grow the flex-1 chart area and feed back into
the solve), so the `[figure][legend]` ensemble centers in the
viewport; inside-mode legends get slack-adjusted `insideExtras` so
they anchor to the figure's plot corners. Ratio off → `figureSlack`
is `{x: 0, y: 0}` and all of this is an exact no-op.

Applies per panel under faceting, and — unlike the §10b pixel
overrides, which are facet-only — to single-panel charts too. That's
the headline use: a 1:1 ratio gives equal-length axes, so hexbin cells
render as regular hexagons.

---

## 16. Canvas margins (fixed canvas size)

`CanvasSizeConfig.margins` (Aesthetics → Canvas size → Margins) is a
sparse `{top?, right?, bottom?, left?}` in px. A margin is the distance
from the canvas edge to the nearest PAINTED content on that side. It is
NOT a solver input: the solver's bands (`BASE_MARGIN`, `titleReserve`,
`TITLE_LABEL_GAP_PX`, the tick-label floors) and ChartCanvas's 12 px
`CHART_PAD` all leave slack that varies by side and by chart, so a
margin added on top of them could never mean "0 = flush". Instead it is
enforced OUTSIDE the solver by a measure → correct → re-solve loop.

**Theme defaults.** The sides a visual leaves blank inherit the theme's
Exporting defaults (`Theme.exportCanvasMargins`, px, sparse;
`exportMarginUnit` is display-only). `resolveCanvasMargins(theme,
visual)` in themeConfig.ts merges the two — visual side wins, then
theme, then auto — and ChartCanvas reads the theme through
`useCurrentTheme()` so a theme-sheet edit re-solves open charts.

**Frame.** With a fixed canvas, `ChartCanvas` wraps its usual layout
(edge-legend flex row/column or the inside-legend overlay) in
`CanvasMarginFrame`: a `relative` W×H frame (carrying the background
color) holding an `absolute` chart box whose per-side inset is

```
inset(side) = margin[side] set ? margin[side] − correction[side] : 0
```

**Measurement** ([inkExtent.ts](src/contexts/chartBuilder/lib/inkExtent.ts)).
After every committed solve PlotCanvas bumps
`currentRenderedLayoutVersionAtom`; the frame's layout effect then
walks the box's DOM and unions the client rects of everything that
paints, converted to the box's layout px (CSS transforms undone) and
clamped to the box:

- SVG leaves count when they paint: a visible fill, or a visible stroke
  with a positive width (the rect grows by half the stroke). The
  transparent `vc-line-hit` strokes and `fill="none"` hover rects don't.
  `defs` / `clipPath` / `mask` / `pattern` / gradients are skipped. A
  group with `clip-path="url(#id)"` contributes its geometry
  INTERSECTED with the clip's `<rect>` (area layers, the regression
  layer and panel-clipped annotations all clip to a plain rect), so a
  pinned-range area never pulls the frame toward off-plot geometry.
- Hidden subtrees (`display:none`, `visibility:hidden`, opacity 0) are
  skipped.
- Text that "Adjust position" moved counts where the LAYOUT drew it: the
  chart title and subtitle carry `data-ink-nudge-x` / `-y` (SVG px, from
  `TextRect.nudge`, §8) and the measurement takes that distance back
  out. A margin holds the chart as laid out and a nudge moves the title
  from there. Counting the nudged rect made the frame pull a nudged
  title straight back to the margin: the X box counted up, the box
  twitched through its correction passes, and the title did not move.
- HTML text nodes count by their Range rect; an element's background /
  border counts only inside `[data-legend-root]` — the chart's own
  wrappers carry the canvas background, which is not content. Tooltips
  portal to `document.body` and never count.

`slack[side]` is the gap between the box edge and that ink.

**Correction.** `nextMarginCorrection` sets `correction[side] =
slack[side]` for every SET side (auto sides stay 0). The box edge then
moves outward by exactly the slack the layout left, the chart re-solves
at the new box size, the frame re-measures on the next bump, and a side
is settled once `|slack − correction| ≤ 0.5 px` — normally the second
pass, since the slack is a property of the chrome, not of the box size.
`MARGIN_MAX_PASSES` (4) self-induced passes cap a layout that flips with
the box size (a tick label appearing / disappearing). The frame measures
ONLY on layout bumps, never on its own correction render or on a margin
edit: at that moment the SVG is still the previous solve's size, and a
measurement would chase a bogus slack first.

With no side set the frame still measures and publishes
`currentRenderedCanvasSlackAtom`, which the sidebar shows as each
input's "auto" placeholder (so stepping starts from the on-screen white
space). Scroll mode is unaffected: ink past the box clamps to 0 slack,
so a set margin is simply the inset.

A 0 margin leaves only the font's own line box: SVG text measures by
its ascent/descent box, so ≈ 3–5 px of internal leading remains above a
20 px title's cap height.

**Where.** Editor fixed canvas, image export (the export iframe renders
the same `ChartCanvas` from the same config) and published embeds.
Thumbnails serialize the SVG alone and are unaffected.

---

## 17. Axis sides (x on top, y on the right)

`AxisConfig.side` ("Side" in each axis panel's Spine section) moves an
axis to the opposite plot edge. `solverSpec.ts` resolves it through
`axisFlipped` into two `SolverInput` flags, `xAxisTop` and `yAxisRight`;
everything in the solver stays named for the DEFAULT edges and swaps at
the few points where a side is materialized.

**What stays put.** `cellMargin.bottom` / `.left` are still the axis-side
BASES and `.top` / `.right` the far-side pads; `bottomFloor` / `leftFloor`
and the interior chrome arrays are still the x / y axis MAGNITUDES
(`estimateGlobalFloors` is side-agnostic). Gridlines, data positions,
the facet label band, the header strips, the caption band and the
data-label / annotation reserves don't move.

**What swaps.**

- `computeEdgePositions` finds the panel nearest the axis's edge per
  column / row (`xAxisRowPerCol`, `yAxisColPerRow`: top-most instead of
  bottom-most, rightmost instead of leftmost) — these drive both the
  per-row / per-col full-chrome sets and `showXTicks` / `showYTicks`.
- `cellMargins` lands the x chrome on the cell's TOP (below the facet
  label band: `facetLabelHeight + xChrome`) and the pad
  (`BASE_MARGIN.top`) on the bottom; the y chrome on the RIGHT and the
  pad (`BASE_MARGIN.right`) on the left.
- The title gaps are sized from the axis-edge row / column's labels
  (`xAxisRow`, `yAxisCol`). The toward-the-title nudge component flips:
  `max(0, +yTickLabelDx)` on the right, `max(0, -xTickLabelDy)` on top.
  A top x-title's own extent term is its DESCENDER (0.25 × fontSize)
  rather than the ascender, since the baseline now sits above the labels:
  `xTitleGap = TICK_LINE_PAD + labels + TITLE_LABEL_GAP_PX + 0.25·fontSize
  + nudge`, and `xTitle.y = plotTop − xTitleGap + offsetY` with `growUp`
  (extra lines stack upward, `clampBaselineY` keeps the first line in
  view). The right y-title is `plotRight + yTitleGap + offsetX`, still
  rotated −90° (so "left" still starts at the panel floor); the upright
  variant's box starts at that x and extends rightward
  (`horizontalYTitleAnchorXFromLeft`, `clampHorizontalYTitleLeftX`).
- §8 offsets keep screen coordinates; only "away" changes direction:
  `xTitleAway = xAxisTop ? −offsetY : offsetY`, `yTitleAway = yAxisRight ?
  offsetX : −offsetX`. The grow (which may go negative down to the chrome's
  extension room) lands on the title's own edge (`xTitleTopGrow`,
  `yTitleRightGrow`), and the phase-3 "opposite edge" check mirrors
  (bottom grow for a top x-title clamped at the bottom buffer, left grow
  for a right y-title clamped at the left buffer). The title's own side is
  never `max`ed against the overhang, so the negative grow survives.
- The continuous x-tick overhang reserve (§5) goes to whichever side
  carries the far pad: the right by default, the LEFT under `yAxisRight`
  (the y chrome covers the other side). A rotated label's one-sided
  extent follows the renderer's flipped anchors on a top axis.
- `yTitleOutsideRowStrip` is false for a right-side y axis: the title
  stays beside its own labels on the right and the row strip keeps the
  left.

**Renderer.** `Axes.tsx` reads the same `side`: spine / tick origin at
`inner.y0` (top) or `inner.x1` (right), ticks extend away from the plot,
top labels hang above the axis with an alphabetic baseline (wrapped
labels grow up), right labels anchor `start`, rotated top labels flip
their anchor, and `naturalWrapAlignFor(channel, angle, flipped)` keeps
the Align control's default in step. The opposing-spine gridline
suppression tracks the opposing axis's side.

---

## 18. Invariants, and where they are checked

The layout makes three promises, whatever is being positioned:

1. **Nothing leaves the page.** Titles, tick labels, the legend and the
   plot stay inside the area they may use.
2. **Fit mode never scrolls.** With "Allow scrolling" off the canvas is the
   container; the plot gets whatever room is left, possibly none. With it
   on, the canvas grows instead.
3. **No jumps.** A small change in a position, a size or a text length
   moves things a small amount.

Single-example tests cannot show these hold, because the failures live in
combinations (a title offset with a long tick label on a small canvas).
They are checked by sweeps instead:

- [facetLayoutSolver.invariants.test.ts](src/contexts/chartBuilder/lib/facetLayoutSolver.invariants.test.ts)
  solves thousands of generated fit-mode layouts and counts how many break
  each rule; steps every continuous input one pixel at a time and counts
  the sweeps that contain a jump; and pins a snapshot of untouched layouts.
- [computeInsideExtras.invariants.test.ts](src/contexts/chartBuilder/components/viz/computeInsideExtras.invariants.test.ts)
  sweeps the inside-legend reservation over positions and legend sizes.
- `e2e/sweep/layout.sweep.ts` (`pnpm run test:sweep -- layout`) types every
  position control across its range in the running editor and measures the
  page after each step.

Each rule in the unit sweeps carries a **ceiling**: the number of cases
that break it today, asserted exactly. A count that goes up is a
regression. A count that goes down means a fix landed, and the ceiling is
lowered to match so the gain cannot be lost. The target for every ceiling
is 0. Where a ceiling is not 0, the comment beside it says what is
responsible.

The untouched-layout snapshot is the other half: a change meant to affect
only pushed-to-the-limit layouts must leave it byte-identical.

Where the ceilings stand (3,000 generated fit-mode layouts):

| Rule | Start | Now | What moved it |
|---|---|---|---|
| The chart title and subtitle stay on the canvas | 0 | 0 | |
| The x-axis title stays on the canvas | 300 | 0 | kept in view sideways (§8) |
| The y-axis title stays on the canvas | 344 | 0 | kept in view along the axis; upright y-title clamp given the title's own width (§8) |
| One-pixel sweeps with a jump, fixed aspect ratio | 99 of 440 | 0 | the ratio shrink no longer skips a zero-size plot (§15) |
| One-pixel sweeps with a jump, no aspect ratio | 0 | 0 | |
| Inside legend: the five rules of its reservation | all broken | 0 | reservation rewritten, legend clamped in view (APPLICATION.md §8) |
| Every plot rect is inside the canvas | 76 | 0 | one budget: the tick-label floors are the last thing scaled (§2) |
| Fit mode never scrolls | 252 | 0 | one budget: every reserve draws from it (§2, §9) |

Every ceiling is at 0. Direct examples of each rule sit beside the sweeps:
[facetLayoutSolver.budget.test.ts](src/contexts/chartBuilder/lib/facetLayoutSolver.budget.test.ts)
and
[facetLayoutSolver.titleKeepInView.test.ts](src/contexts/chartBuilder/lib/facetLayoutSolver.titleKeepInView.test.ts).

The browser layout sweep (`pnpm run test:sweep -- layout`: 8 charts, 104
position controls typed across their range) is the same check in the
running editor. At the start it found 25 controls that pushed something
off the page, 1 that raised a scrollbar in fit mode and 4 with a jump.

### The legend asks from the same budget

The legend is HTML beside the canvas (CSS flex), not part of the solve,
but it shares the page with the chart along one axis — its height when
placed on top or bottom, its width at a side — and the same rule holds
there: the chart takes what the legend leaves, down to the smallest area
it still fits, and past that **the legend is what gives way**.

- The solver reports that smallest area as `FacetLayoutSpec.fitFloor`:
  per axis, the title bands, base margins and panel gaps with every soft
  reserve given up and the tick labels at nothing — exactly the point
  below which the budget (§2) can no longer make the canvas the container.
  It is 0 on an axis that does not fit the container to begin with (scroll
  mode, a pixel panel size, a negative gap), and it does not depend on how
  much room there is, so holding the chart to it cannot feed back into the
  solve.
- PlotCanvas publishes it (`currentRenderedFitFloorAtom`); ChartCanvas
  gives the chart area that much as a `min-height` (top / bottom legend)
  or `min-width` (side legend), plus the area's own pad.
- The outside legend may shrink (`min-h-0` / `min-w-0`) and scrolls
  inside itself. It used to be `flex-shrink-0`, with its overflow hidden
  on top / bottom: a legend taller than the page (several sections stacked
  in one column) pushed the plot hundreds of pixels off the page and
  raised a scrollbar.
- An inside legend is capped at the canvas height less its edge buffers
  and scrolls inside itself past that; its position clamp could otherwise
  only keep its top in view.

A legend that fits is untouched by all of this: nothing shrinks and
nothing is capped until the legend and the chart's floor together exceed
the page.

### The legend lines up with the solved plot (2026-11-15)

Where the legend sits is defined against the plot: a side legend's top
edge on the plot's top edge, a top legend's right edge on the plot's
right edge, a bottom legend under the plot's middle, an inside legend's
X / Y as fractions of the plot. The legend used to work out where the
plot was on its own — the base margins plus its own copy of the
title-band rule — and that is the plot's position only while nothing has
grown a margin. With long tick labels, a nudged axis title or a facet
strip the plot is elsewhere, and the legend sat beside where it used to
be (on a chart with 170 px of y tick labels: a bottom legend 85 px off
center, an inside legend's corner 170 px from the plot's).

- PlotCanvas publishes the solved plot's distance from each canvas edge
  (`plotInsetsOf` → `currentRenderedPlotInsetsAtom`): the union of every
  panel's plot rect, so a faceted grid is one plot. Each panel's `<g>`
  also carries its rect as `data-inner-left / -top / -right / -bottom`.
- `layoutLegendBox` (`lib/legendLayout`) takes those insets (`plotInsets`) for all four
  placements and for the inside legend's `calc()`s. With no chart solved
  — the legend alone in a split embed — it falls back to the base margins
  and title bands, as before.
- The inside legend's reservation (`computeInsideExtras`) is computed
  over the same plot. It pads the chart, so it must not depend on what
  the pad changes: it is given the plot's MARGINS (the insets without a
  fixed aspect ratio's centering slack), which padding does not move. The
  slack is only ever added to the legend's own mapping.

None of this feeds back into the solve: a side legend's top pad changes
its height, not the chart's width; a top or bottom legend's margin moves
it sideways; and the plot's margins do not depend on the container's
size.

### The caption asks from the same budget, and stays on the canvas

The caption is drawn inside the SVG, in a band the solver reserves at the
bottom (`extraBottomMargin`). Two things were loose:

- **Its position was not part of the layout.** "Adjust position" moved
  the box by the offset and nothing else; pushed down or sideways it left
  the canvas, the SVG grew to hold it and the chart scrolled. Now a push
  DOWN is room, not movement — the caption already sits at the bottom
  edge, so the offset is added to the band it asks for
  (`captionReservePx`) and the plot gives way, like an x-axis title
  pushed away from the plot. A push up or sideways moves it until what it
  DRAWS reaches a canvas edge and stops there (`positionCaptionBox`; an
  invisible box counts only its text ink, `captionDrawnBox`). The SVG is
  always exactly the solved canvas.
- **It was measured at one size and drawn at another.** The band was
  sized from the caption wrapped to the CONTAINER's width, then the
  caption was drawn wrapped to the CANVAS's. In fit mode those are the
  same; with scrolling or pixel panel sizes the canvas is wider, the
  caption wraps to fewer lines, and the band was too tall. The solve now
  measures the caption against the canvas it produced and, if the room
  differs, solves once more (the canvas width does not depend on the
  bottom reserve, so one pass settles it).

Still outside the solver: the data-label reserve subtracts the cartesian
base margin on its own (radar included; pies fit their labels inside
their panel, §2b) and is cached on a hand-kept input list. That is the remaining layout work.
