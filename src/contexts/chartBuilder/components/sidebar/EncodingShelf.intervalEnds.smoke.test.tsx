import { act, cleanup, fireEvent, render, within } from "@testing-library/react"
import { useAtomValue } from "jotai"
import { afterEach, describe, expect, it } from "vitest"

import { buildDataset as buildDatasetFixture } from "../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { TestProvider } from "../../../../testSupport/TestProvider"
import type { ChannelConfigs } from "../../lib/channelConfig"
import { INTERVAL_ENDS_OPTION_VALUE } from "../../lib/intervalEnds"
import { emptyEncodings, type Dataset, type EncodingChannel, type Encodings } from "../../lib/types"
import { currentChannelConfigsAtom, currentEncodingsAtom } from "../../store/atoms"

import { EncodingShelf } from "./EncodingShelf"

/** "Interval ends": while the intervals draw as Segment, the Color, Shape
 *  and Size rows offer a derived entry whose levels are the variables at
 *  the segments' ends. Picking it stores a structured marker; its panels
 *  then list one pick per variable, as a categorical variable's levels.
 *  When no Segment draws it stays listed, so it shows and can be cleared. */

const DATASET_ID = "ds-interval-ends"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: DATASET_ID,
		name: "waits",
		filename: "waits.csv",
		fields: [
			{ name: "clinic", inferredType: "categorical" },
			{ name: "w19", inferredType: "quantitative" },
			{ name: "w24", inferredType: "quantitative" },
		],
		rows: Array.from({ length: 3 }, (_, i) => ({
			clinic: `C${i}`,
			w19: String(20 + i),
			w24: String(30 - i),
		})),
	})

const PAIR = [{ from: "w19", to: "w24" }]
const SEGMENT: ChannelConfigs = { interval: { pairs: PAIR, drawAs: "segment" } }
const BARS: ChannelConfigs = { interval: { pairs: PAIR, drawAs: "bars" } }
const ENDS = { field: null, measureSource: "intervalEnds" as const }
/** A measure position: the points draw beside bars (with nothing on the
 *  measure axis only a Segment's ends are points). */
const MEASURE = { y: { field: "w19" } }

const seed = (encodings: Partial<Encodings>, configs: ChannelConfigs) => {
	const store = installInMemoryLocalStorage()
	/* eslint-disable @vc/use-wrapped-json-functions */
	store.set("vis-components:datasets", JSON.stringify({ [DATASET_ID]: buildDataset() }))
	store.set("vis-components:currentDatasetId", JSON.stringify(DATASET_ID))
	store.set("vis-components:previewVersionId", JSON.stringify(null))
	store.set(
		"vis-components:currentEncodings",
		JSON.stringify({ ...emptyEncodings(), x: { field: "clinic" }, ...encodings })
	)
	store.set("vis-components:currentChannelConfigs", JSON.stringify(configs))
	/* eslint-enable @vc/use-wrapped-json-functions */
}

/** The stored encodings and the stored per-level picks. */
const Probe = () => {
	const enc = useAtomValue(currentEncodingsAtom)
	const cfg = useAtomValue(currentChannelConfigsAtom)
	/* eslint-disable @vc/use-wrapped-json-functions */
	return (
		<>
			<div data-testid="hue">{JSON.stringify(enc.hue)}</div>
			<div data-testid="shape">{JSON.stringify(enc.shape)}</div>
			<div data-testid="colors">
				{JSON.stringify(cfg.hue?.kind === "categorical" ? cfg.hue.colors : null)}
			</div>
			<div data-testid="glyphs">{JSON.stringify(cfg.shape?.overrides ?? null)}</div>
			<div data-testid="sizes">{JSON.stringify(cfg.area?.overrides ?? null)}</div>
			<div data-testid="outlineHue">{JSON.stringify(enc.outlineHue)}</div>
			<div data-testid="outlineColors">
				{JSON.stringify(cfg.outlineHue?.kind === "categorical" ? cfg.outlineHue.colors : null)}
			</div>
			<div data-testid="outlineWidth">
				{JSON.stringify({
					source: cfg.shape?.outlineWidthMeasureSource ?? null,
					field: cfg.shape?.outlineWidthField ?? null,
					byValue: cfg.shape?.outlineWidthByValue ?? null,
				})}
			</div>
			<div data-testid="border">{JSON.stringify(cfg.opacitySlots?.border ?? null)}</div>
			<div data-testid="outlineSat">{JSON.stringify(cfg.saturationSlots?.outline ?? null)}</div>
			<div data-testid="opacity">{JSON.stringify(enc.opacity)}</div>
		</>
	)
	/* eslint-enable @vc/use-wrapped-json-functions */
}

const ROWS: EncodingChannel[] = ["hue", "opacity", "area", "shape", "saturation", "brightness", "pattern", "angle"]
const LABEL: Partial<Record<EncodingChannel, string>> = {
	hue: "Color",
	opacity: "Opacity",
	area: "Size",
	shape: "Shape",
	saturation: "Saturation",
	brightness: "Brightness",
	pattern: "Pattern",
	angle: "Angle",
}

const mount = async () => {
	const { container } = render(
		<TestProvider>
			{ROWS.map((ch) => (
				<EncodingShelf key={ch} channel={ch} />
			))}
			<Probe />
		</TestProvider>
	)
	await act(async () => {
		await new Promise((r) => setTimeout(r, 50))
	})
	return within(container)
}
type Q = Awaited<ReturnType<typeof mount>>

const select = (q: Q, ch: EncodingChannel) => q.getByLabelText(LABEL[ch] ?? ch) as HTMLSelectElement
const labelsOf = (s: HTMLSelectElement) => Array.from(s.options).map((o) => o.textContent)
const open = (q: Q, ch: EncodingChannel) =>
	fireEvent.click(q.getByRole("button", { name: `Toggle options for ${LABEL[ch]}` }))
const stored = (q: Q, id: string) => JSON.parse(q.getByTestId(id).textContent ?? "null")
/** An open panel's subsection, opened. */
const subsection = (q: Q, title: string) => {
	const button = q.getAllByRole("button", { name: new RegExp(`^${title}`) })[0] as HTMLElement
	if (button.getAttribute("aria-expanded") !== "true") fireEvent.click(button)
	return within(button.closest(".vc-jump-target") as HTMLElement)
}
const varyBy = (sub: ReturnType<typeof within>) => sub.getByLabelText("Vary by") as HTMLSelectElement

afterEach(cleanup)

describe("EncodingShelf — Interval ends", () => {
	it("every row a point reads offers it, last, only while the intervals draw as Segment", async () => {
		seed({}, SEGMENT)
		const q = await mount()
		for (const ch of ["hue", "opacity", "shape", "area", "saturation", "brightness"] as const)
			expect(labelsOf(select(q, ch)).at(-1)).toBe("Interval ends")
		// The ends draw no pattern tile and no rotation.
		expect(labelsOf(select(q, "pattern"))).not.toContain("Interval ends")
		expect(labelsOf(select(q, "angle"))).not.toContain("Interval ends")
		cleanup()
		seed({}, BARS)
		const bars = await mount()
		for (const ch of ROWS) expect(labelsOf(select(bars, ch))).not.toContain("Interval ends")
	})

	it("picking it stores the marker, not a field; a variable or none replaces it", async () => {
		seed({}, SEGMENT)
		const q = await mount()
		fireEvent.change(select(q, "hue"), { target: { value: INTERVAL_ENDS_OPTION_VALUE } })
		expect(stored(q, "hue")).toEqual({ field: null, measureSource: "intervalEnds" })
		expect(select(q, "hue").value).toBe(INTERVAL_ENDS_OPTION_VALUE)
		fireEvent.change(select(q, "hue"), { target: { value: "clinic" } })
		expect(stored(q, "hue")).toEqual({ field: "clinic" })
		fireEvent.change(select(q, "shape"), { target: { value: INTERVAL_ENDS_OPTION_VALUE } })
		fireEvent.change(select(q, "shape"), { target: { value: "" } })
		expect(stored(q, "shape")).toEqual({ field: null })
	})

	it("stays listed when no Segment draws, so it shows and can be cleared — and says why", async () => {
		seed({ hue: ENDS, ...MEASURE }, BARS)
		const q = await mount()
		const hue = select(q, "hue")
		expect(labelsOf(hue)).toContain("Interval ends")
		expect(hue.value).toBe(INTERVAL_ENDS_OPTION_VALUE)
		open(q, "hue")
		expect(q.getAllByText(/changes nothing until the intervals draw as Segment/).length).toBeGreaterThan(0)
		fireEvent.change(hue, { target: { value: "" } })
		expect(stored(q, "hue")).toEqual({ field: null })
	})

	it("Color: a color per variable at an end, keyed by its name", async () => {
		seed({ hue: ENDS }, SEGMENT)
		const q = await mount()
		open(q, "hue")
		expect(q.getByLabelText("Color for w19 hex")).toBeTruthy()
		fireEvent.change(q.getByLabelText("Color for w24 hex"), { target: { value: "#ABCDEF" } })
		expect(stored(q, "colors")).toEqual({ w24: "#ABCDEF" })
	})

	it("Shape: a glyph per variable at an end", async () => {
		seed({ shape: ENDS }, SEGMENT)
		const q = await mount()
		open(q, "shape")
		expect(q.getByRole("button", { name: "Circle for w19" }).getAttribute("aria-pressed")).toBe("true")
		fireEvent.click(q.getByRole("button", { name: "Square for w24" }))
		expect(stored(q, "glyphs")).toEqual({ w24: 1 })
	})

	it("Size: a size per variable at an end", async () => {
		seed({ area: ENDS }, SEGMENT)
		const q = await mount()
		open(q, "area")
		expect(q.getByText("Size per category")).toBeTruthy()
		fireEvent.change(q.getByLabelText("w24"), { target: { value: "15" } })
		expect(stored(q, "sizes")).toEqual({ w24: 15 })
	})

	it("Color → Point outline: its own Vary by, a color per variable", async () => {
		seed({}, SEGMENT)
		const q = await mount()
		open(q, "hue")
		const outline = subsection(q, "Point outline")
		expect(labelsOf(varyBy(outline)).at(-1)).toBe("Interval ends")
		fireEvent.change(varyBy(outline), { target: { value: INTERVAL_ENDS_OPTION_VALUE } })
		expect(stored(q, "outlineHue")).toEqual({ field: null, measureSource: "intervalEnds" })
		fireEvent.change(q.getByLabelText("Outline color for w24 hex"), { target: { value: "#ABCDEF" } })
		expect(stored(q, "outlineColors")).toEqual({ w24: "#ABCDEF" })
		fireEvent.change(varyBy(outline), { target: { value: "" } })
		expect(stored(q, "outlineHue")).toEqual({ field: null })
	})

	it("Size → Point outline: a thickness per variable", async () => {
		seed({}, SEGMENT)
		const q = await mount()
		open(q, "area")
		const outline = subsection(q, "Point outline")
		fireEvent.change(varyBy(outline), { target: { value: INTERVAL_ENDS_OPTION_VALUE } })
		expect(stored(q, "outlineWidth")).toMatchObject({ source: "intervalEnds", field: null })
		fireEvent.change(outline.getByLabelText(/thickness for w24$/), { target: { value: "4" } })
		expect(stored(q, "outlineWidth").byValue.w24).toBe(4)
		// A variable replaces it.
		fireEvent.change(varyBy(outline), { target: { value: "clinic" } })
		expect(stored(q, "outlineWidth")).toMatchObject({ source: null, field: "clinic" })
	})

	it("Opacity: the fill and the Point outline, each an opacity per variable", async () => {
		seed({}, SEGMENT)
		const q = await mount()
		fireEvent.change(select(q, "opacity"), { target: { value: INTERVAL_ENDS_OPTION_VALUE } })
		expect(stored(q, "opacity")).toEqual({ field: null, measureSource: "intervalEnds" })
		open(q, "opacity")
		// The fill's per-variable levels.
		expect(q.getAllByText("w19").length).toBeGreaterThan(0)
		const outline = subsection(q, "Point outline")
		fireEvent.change(varyBy(outline), { target: { value: INTERVAL_ENDS_OPTION_VALUE } })
		expect(stored(q, "border")).toMatchObject({
			field: null,
			measureSource: "intervalEnds",
			opacity: { kind: "categorical" },
		})
		expect(outline.getAllByText("w24").length).toBeGreaterThan(0)
	})

	it("Saturation → Point outline: a level per variable", async () => {
		seed({}, SEGMENT)
		const q = await mount()
		open(q, "saturation")
		const outline = subsection(q, "Point outline")
		fireEvent.change(varyBy(outline), { target: { value: INTERVAL_ENDS_OPTION_VALUE } })
		expect(stored(q, "outlineSat")).toMatchObject({ field: null, measureSource: "intervalEnds" })
		expect(outline.getByText("Saturation per category")).toBeTruthy()
	})

	it("a part's pick stays listed while no Segment draws, and says why", async () => {
		seed(
			MEASURE,
			{
				...BARS,
				shape: {
					overrides: {},
					outlineColor: "#ffffff",
					outlineWidth: 1,
					outlineWidthMeasureSource: "intervalEnds",
				},
			}
		)
		const q = await mount()
		open(q, "area")
		const outline = subsection(q, "Point outline")
		expect(varyBy(outline).value).toBe(INTERVAL_ENDS_OPTION_VALUE)
		expect(outline.getByText(/outline thickness of the two ends/)).toBeTruthy()
		fireEvent.change(varyBy(outline), { target: { value: "" } })
		expect(stored(q, "outlineWidth")).toMatchObject({ source: null, field: null })
	})
})
