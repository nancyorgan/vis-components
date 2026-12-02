import { act, cleanup, fireEvent, render, within } from "@testing-library/react"
import { useAtomValue } from "jotai"
import { afterEach, describe, expect, it } from "vitest"

import { buildDataset } from "../../../../testSupport/fixtures"
import {
	DAILY_PRICES_CLOSE_PENDING_CSV,
	DAILY_PRICES_CSV,
	DAILY_PRICES_OUT_OF_ORDER_CSV,
	DAILY_PRICES_UNNAMED_CSV,
	MONTHLY_WAITS_CSV,
	SERVICE_LINES_CSV,
	SERVICE_LINES_OUT_OF_ORDER_CSV,
	SERVICE_LINES_UNNAMED_CSV,
	SITE_FORECASTS_TWO_CENTERS_CSV,
	YEARLY_PROJECTION_CSV,
	YEARLY_PROJECTION_OUT_OF_ORDER_CSV,
} from "../../../../testSupport/intervalSummaryFixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { TestProvider } from "../../../../testSupport/TestProvider"
import { inferFields } from "../../lib/datasetFromRows"
import { parseCsvText } from "../../lib/parseCsv"
import { emptyEncodings } from "../../lib/types"
import { currentChannelConfigsAtom, currentEncodingsAtom } from "../../store/atoms"

import { QuickStartIconBar } from "./QuickStartIconBar"

/** The quick-start bar on summarised data: the four interval-only buttons
 *  (Range bars, Error bars, Line with band, Candlestick chart) are greyed
 *  out with their reason until the data holds a summary they draw; the
 *  Violin / box and Dumbbell buttons draw a summary on their first click
 *  when the data holds one, and cycle on to their ordinary variations. */

const DATASET_ID = "ds-quickstart-intervals"
const NEW_BUTTONS = ["Range bars", "Error bars", "Line with band", "Candlestick chart"] as const

// Two measures that cross: no name gives a role and no order holds (sales
// / profit / units would: values alone light a button too).
const PLAIN_CSV = `region,product,sales,target
North,a,100,110
South,b,120,115
East,c,140,150
West,d,90,85
`

const seed = (csv: string) => {
	const { fieldNames, rows } = parseCsvText(csv)
	const store = installInMemoryLocalStorage()
	/* eslint-disable @vc/use-wrapped-json-functions */
	store.set(
		"vis-components:datasets",
		JSON.stringify({
			[DATASET_ID]: buildDataset({ id: DATASET_ID, name: "summary", fields: inferFields(fieldNames, rows), rows }),
		})
	)
	store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
	store.set("vis-components:previewVersionId", JSON.stringify(null))
	store.set("vis-components:currentEncodings", JSON.stringify(emptyEncodings()))
	store.set("vis-components:currentChannelConfigs", JSON.stringify({}))
	/* eslint-enable @vc/use-wrapped-json-functions */
}

/** What the scaffold left in the store: the mapped channels (a derived
 *  marker shown by name), each interval pair, and the Draw as. */
const Probe = () => {
	const enc = useAtomValue(currentEncodingsAtom)
	const cfg = useAtomValue(currentChannelConfigsAtom)
	const mapped = Object.entries(enc)
		.flatMap(([ch, e]) => (e?.field ? [`${ch}=${e.field}`] : e?.measureSource ? [`${ch}=<${e.measureSource}>`] : []))
		.sort()
		.join(" ")
	const pairs = (cfg.interval?.pairs ?? []).map((p) => `${p.from}→${p.to}`).join(", ")
	const overlay = cfg.y?.distributionOverlay
	return (
		<>
			<div data-testid="mapped">{mapped}</div>
			<div data-testid="pairs">{pairs}</div>
			<div data-testid="drawAs">{cfg.interval?.drawAs ?? ""}</div>
			<div data-testid="overlay">
				{overlay?.showDensityViolin ? "violin" : overlay?.showBoxPlot ? "box" : ""}
			</div>
		</>
	)
}

const mount = async (csv: string) => {
	seed(csv)
	const { container } = render(
		<TestProvider>
			<QuickStartIconBar />
			<Probe />
		</TestProvider>
	)
	// Datasets hydrate asynchronously — settle a tick before asserting.
	await act(async () => {
		await new Promise((r) => setTimeout(r, 50))
	})
	return within(container)
}

const button = (q: ReturnType<typeof within>, label: string) => q.getByRole("button", { name: label })
const unavailable = (q: ReturnType<typeof within>, label: string) =>
	button(q, label).getAttribute("aria-disabled") === "true"
const text = (q: ReturnType<typeof within>, id: string) => q.getByTestId(id).textContent

afterEach(() => {
	cleanup()
})

describe("QuickStartIconBar — the interval-only buttons", () => {
	it("are greyed out on plain data, each with its reason in the tooltip's words", async () => {
		const q = await mount(PLAIN_CSV)
		for (const label of NEW_BUTTONS) expect(unavailable(q, label), label).toBe(true)
		const candle = button(q, "Candlestick chart")
		const reason = q.getByText((_, el) => el?.id === candle.getAttribute("aria-describedby"))
		expect(reason.textContent).toBe(
			"Candlestick chart unavailable: Needs open, high, low and close columns, one row per date."
		)
		fireEvent.mouseEnter(button(q, "Error bars"))
		expect(document.querySelector(".vc-tooltip")?.textContent).toMatch(/^Error bars unavailable: Needs a center column/)
		// A click on a greyed-out button does nothing.
		fireEvent.click(candle)
		expect(text(q, "mapped")).toBe("")
		// The rest of the bar is as before.
		expect(unavailable(q, "Bar chart")).toBe(false)
		expect(unavailable(q, "Violin / box plot")).toBe(false)
	})

	it("light up only for the data they draw", async () => {
		const expected: Array<[string, readonly string[]]> = [
			[MONTHLY_WAITS_CSV, ["Line with band"]],
			[SERVICE_LINES_CSV, ["Range bars", "Error bars"]],
			[DAILY_PRICES_CSV, ["Candlestick chart"]],
			[YEARLY_PROJECTION_CSV, ["Error bars", "Line with band"]],
			// Rows out of order grey nothing out: the names are enough.
			[SERVICE_LINES_OUT_OF_ORDER_CSV, ["Range bars", "Error bars"]],
			[DAILY_PRICES_OUT_OF_ORDER_CSV, ["Candlestick chart"]],
			[YEARLY_PROJECTION_OUT_OF_ORDER_CSV, ["Error bars", "Line with band"]],
			// A part that can't be used leaves the rest: low / high without
			// their candlestick, the limits without a tied center.
			[DAILY_PRICES_CLOSE_PENDING_CSV, ["Range bars"]],
			[SITE_FORECASTS_TWO_CENTERS_CSV, ["Range bars"]],
			// Names no rule knows: the values alone light the button.
			[SERVICE_LINES_UNNAMED_CSV, ["Error bars"]],
			[DAILY_PRICES_UNNAMED_CSV, ["Candlestick chart"]],
		]
		for (const [csv, enabled] of expected) {
			const q = await mount(csv)
			for (const label of NEW_BUTTONS)
				expect(unavailable(q, label), `${csv.slice(0, 20)} → ${label}`).toBe(!enabled.includes(label))
			cleanup()
		}
	})

	it("Error bars: the CI around the mean, one point per service line", async () => {
		const q = await mount(SERVICE_LINES_CSV)
		fireEvent.click(button(q, "Error bars"))
		expect(text(q, "mapped")).toBe("x=service_line y=los_mean")
		expect(text(q, "pairs")).toBe("ci_low→ci_high")
		expect(text(q, "drawAs")).toBe("")
		expect(button(q, "Error bars").getAttribute("data-last-used")).toBe("true")
		// The next click is the horizontal twin.
		fireEvent.click(button(q, "Error bars"))
		expect(text(q, "mapped")).toBe("x=los_mean y=service_line")
	})

	it("Range bars: the low–high pair alone", async () => {
		const q = await mount(SERVICE_LINES_CSV)
		fireEvent.click(button(q, "Range bars"))
		expect(text(q, "mapped")).toBe("x=service_line")
		expect(text(q, "pairs")).toBe("rate_low→rate_high")
	})

	it("Line with band: a line per region along month, the bands nested inner first", async () => {
		const q = await mount(MONTHLY_WAITS_CSV)
		fireEvent.click(button(q, "Line with band"))
		expect(text(q, "mapped")).toBe("connection=region hue=region x=month y=median_days")
		expect(text(q, "pairs")).toBe("p25→p75, p10→p90")
	})

	it("Range bars from the low / high of prices with no usable close", async () => {
		const q = await mount(DAILY_PRICES_CLOSE_PENDING_CSV)
		fireEvent.click(button(q, "Range bars"))
		expect(text(q, "mapped")).toBe("x=date")
		expect(text(q, "pairs")).toBe("low→high")
	})

	it("Error bars from the values alone: the estimate between its bands", async () => {
		const q = await mount(SERVICE_LINES_UNNAMED_CSV)
		fireEvent.click(button(q, "Error bars"))
		expect(text(q, "mapped")).toBe("x=servicio y=estimacion")
		expect(text(q, "pairs")).toBe("banda_inf→banda_sup")
	})

	it("Candlestick chart: candlestick (Box, Color = direction), then OHLC (Ticks)", async () => {
		const q = await mount(DAILY_PRICES_CSV)
		fireEvent.click(button(q, "Candlestick chart"))
		expect(text(q, "mapped")).toBe("hue=direction x=date")
		expect(text(q, "pairs")).toBe("open→close, low→high")
		expect(text(q, "drawAs")).toBe("box")
		fireEvent.click(button(q, "Candlestick chart"))
		expect(text(q, "mapped")).toBe("x=date")
		expect(text(q, "drawAs")).toBe("ticks")
	})
})

describe("QuickStartIconBar — the reused buttons on summarised data", () => {
	it("Violin / box plot draws the box from the summary first, then cycles to its ordinary variations", async () => {
		const q = await mount(SERVICE_LINES_CSV)
		fireEvent.click(button(q, "Violin / box plot"))
		expect(text(q, "mapped")).toBe("hue=service_line x=service_line y=los_median")
		expect(text(q, "pairs")).toBe("los_q1→los_q3, los_min→los_max")
		expect(text(q, "drawAs")).toBe("box")
		fireEvent.click(button(q, "Violin / box plot"))
		expect(text(q, "mapped")).toBe("hue=service_line x=los_median y=service_line")
		// Third click: the computed violin, the summary's pairs gone.
		fireEvent.click(button(q, "Violin / box plot"))
		expect(text(q, "pairs")).toBe("")
		expect(text(q, "drawAs")).toBe("")
		expect(text(q, "overlay")).toBe("violin")
	})

	it("Dumbbell chart draws the two years as a Segment, ends on Color, then cycles to the ordinary dumbbell", async () => {
		const q = await mount(SERVICE_LINES_CSV)
		fireEvent.click(button(q, "Dumbbell chart"))
		expect(text(q, "mapped")).toBe("hue=<intervalEnds> y=service_line")
		expect(text(q, "pairs")).toBe("wait_2019→wait_2024")
		expect(text(q, "drawAs")).toBe("segment")
		fireEvent.click(button(q, "Dumbbell chart"))
		expect(text(q, "mapped")).toBe("hue=<intervalEnds> x=service_line")
		fireEvent.click(button(q, "Dumbbell chart"))
		expect(text(q, "pairs")).toBe("")
		expect(text(q, "mapped")).toMatch(/connection=/)
	})

	it("on data with no summary they stay their ordinary selves", async () => {
		const q = await mount(MONTHLY_WAITS_CSV)
		fireEvent.click(button(q, "Violin / box plot"))
		expect(text(q, "pairs")).toBe("")
		expect(text(q, "overlay")).toBe("violin")
	})
})
