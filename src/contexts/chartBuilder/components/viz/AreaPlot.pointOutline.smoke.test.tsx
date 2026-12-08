import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { buildDataset as buildDatasetFixture } from "../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { TestProvider } from "../../../../testSupport/TestProvider"
import { DEFAULT_LABELS_CONFIG } from "../../lib/labelsConfig"
import { emptyEncodings, type Dataset, type Encodings } from "../../lib/types"

import { ChartCanvas } from "./ChartCanvas"

/** Color → Point outline → "Vary by" on an area chart. The layers are not
 *  split by the outline variable, so its value is read off the layer. It
 *  used to be written as `undefined` over Color's value when both were on
 *  one variable: the ring never varied, and the Point fill (and a Line
 *  varying by the variable) fell back to its one color on every layer. */

const ID = "ds-area-point-outline"

const buildDataset = (): Dataset =>
	buildDatasetFixture({
		id: ID,
		name: "areas",
		filename: "areas.csv",
		fields: [
			{ name: "month", inferredType: "categorical" },
			{ name: "sales", inferredType: "quantitative" },
			{ name: "region", inferredType: "categorical" },
			{ name: "tier", inferredType: "categorical" },
		],
		rows: [
			{ month: "Jan", sales: "10", region: "north", tier: "gold" },
			{ month: "Feb", sales: "20", region: "north", tier: "gold" },
			{ month: "Jan", sales: "15", region: "south", tier: "silver" },
			{ month: "Feb", sales: "25", region: "south", tier: "silver" },
		],
	})

const AREA: Partial<Encodings> = {
	x: { field: "month" },
	length: { field: "sales" },
	connection: { field: "region" },
	hue: { field: "region" },
}

const categorical = (colors: Record<string, string>) => ({ kind: "categorical", colors, stackMode: "stack" })

const POINT_FILL = {
	areaPointFill: {
		field: "region",
		singleColor: "#000000",
		hue: categorical({ north: "#aa0000", south: "#00aa00" }),
	},
}

const mount = (configs: Record<string, unknown>, encodings: Partial<Encodings>) => {
	const store = installInMemoryLocalStorage()
	/* eslint-disable @vc/use-wrapped-json-functions */
	const set = (k: string, v: unknown) => store.set(k, JSON.stringify(v))
	set("vis-components:datasets", { [ID]: buildDataset() })
	set("vis-components:currentDatasetId", ID)
	set("vis-components:previewVersionId", null)
	set("vis-components:currentEncodings", { ...emptyEncodings(), ...AREA, ...encodings })
	set("vis-components:currentChannelConfigs", configs)
	set("vis-components:currentLabels", {
		_v: 1,
		data: { ...DEFAULT_LABELS_CONFIG, xAxisTitle: "", yAxisTitle: "" },
	})
	/* eslint-enable @vc/use-wrapped-json-functions */
	return render(
		<TestProvider>
			<div style={{ width: 800, height: 600 }}>
				<ChartCanvas />
			</div>
		</TestProvider>
	).container
}

const paints = (c: HTMLElement, attr: "fill" | "stroke"): string[] =>
	[...new Set([...c.querySelectorAll("[data-area-point]")].map((p) => (p.getAttribute(attr) ?? "").toLowerCase()))].sort()

describe("AreaPlot — Point outline varied by a variable", () => {
	it("on Color's variable: each layer's ring takes its level's color", () => {
		const c = mount(
			{ outlineHue: categorical({ north: "#000011", south: "#000022" }) },
			{ outlineHue: { field: "region" } }
		)
		expect(paints(c, "stroke")).toEqual(["#000011", "#000022"])
	})

	it("leaves the Point fill its own colors", () => {
		const c = mount(
			{ colorSlots: POINT_FILL, outlineHue: categorical({ north: "#000011", south: "#000022" }) },
			{ outlineHue: { field: "region" } }
		)
		expect(paints(c, "fill")).toEqual(["#00aa00", "#aa0000"])
		expect(paints(c, "stroke")).toEqual(["#000011", "#000022"])
	})

	it("on another variable: read off the layer's rows, the layers not split", () => {
		const c = mount(
			{ colorSlots: POINT_FILL, outlineHue: categorical({ gold: "#000033", silver: "#000044" }) },
			{ outlineHue: { field: "tier" } }
		)
		expect(c.querySelectorAll("[data-area-point]")).toHaveLength(4)
		expect(paints(c, "stroke")).toEqual(["#000033", "#000044"])
		expect(paints(c, "fill")).toEqual(["#00aa00", "#aa0000"])
	})
})
