import { act, cleanup, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { emptyEncodings } from "../lib/types"

import {
	currentChannelConfigsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldOverridesAtom,
	loadedDatasetsAtom,
} from "./atoms"
import { useIntervalPlan } from "./useIntervalPlan"

beforeEach(() => {
	installInMemoryLocalStorage()
})

afterEach(cleanup)

const DATA = buildDataset({
	id: "ds-ohlc",
	fields: [
		{ name: "Day", inferredType: "categorical" },
		{ name: "Open", inferredType: "quantitative" },
		{ name: "Close", inferredType: "quantitative" },
		{ name: "Price", inferredType: "quantitative" },
		{ name: "Spread", inferredType: "quantitative" },
	],
	rows: [{ Day: "Mon", Open: "10", Close: "12", Price: "11", Spread: "1" }],
})

const mount = (seed: (store: TestStore) => void) => {
	const captured: { store?: TestStore } = {}
	const { result } = renderHook(() => useIntervalPlan(), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<TestProvider
				initializeState={(s) => {
					captured.store = s
					s.set(loadedDatasetsAtom, { [DATA.id]: DATA })
					s.set(currentDatasetIdAtom, DATA.id)
					s.set(currentEncodingsAtom, emptyEncodings())
					s.set(currentChannelConfigsAtom, {})
					seed(s)
				}}
			>
				{children}
			</TestProvider>
		),
	})
	return { result, store: captured.store! }
}

describe("useIntervalPlan", () => {
	it("nothing on Interval: no plan, no reason; the options still list what would fit", () => {
		const { result } = mount((s) => s.set(currentEncodingsAtom, { ...emptyEncodings(), x: { field: "Day" } }))
		expect(result.current).toEqual({ plan: null, inert: null, options: ["errorBars", "box", "bars"] })
	})

	it("resolves the plan with the data set's types, and follows the atoms", () => {
		const { result, store } = mount((s) => {
			s.set(currentEncodingsAtom, { ...emptyEncodings(), x: { field: "Day" } })
			s.set(currentChannelConfigsAtom, { interval: { pairs: [{ from: "Open", to: "Close" }] } })
		})
		expect(result.current.plan).toMatchObject({ axis: "y", categoryField: "Day", measureField: null, drawAs: "bars" })
		expect(result.current.inert).toBeNull()
		expect(result.current.options).toEqual(["errorBars", "box", "bars", "segment"])
		// Day read as a number: still the category axis (only one position).
		act(() => store.set(currentFieldOverridesAtom, { Day: "quantitative" }))
		expect(result.current.plan?.axis).toBe("y")
	})

	it("says why a mapped interval draws nothing", () => {
		const { result } = mount((s) =>
			s.set(currentEncodingsAtom, { ...emptyEncodings(), x: { field: "Day" }, interval: { field: "Spread" } })
		)
		expect(result.current.plan).toBeNull()
		expect(result.current.inert).toBe("singleNeedsMeasure")
	})

	it("Y ± V around the measure position", () => {
		const { result } = mount((s) =>
			s.set(currentEncodingsAtom, {
				...emptyEncodings(),
				x: { field: "Day" },
				y: { field: "Price" },
				interval: { field: "Spread" },
			})
		)
		expect(result.current.plan?.specs).toEqual([{ kind: "plusMinus", index: 0, around: "Price", amount: "Spread" }])
		expect(result.current.plan?.drawAs).toBe("errorBars")
	})
})
