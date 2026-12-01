import { cleanup, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { buildDataset } from "../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../../testSupport/TestProvider"
import { emptyEncodings, type Encodings } from "../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	loadedDatasetsAtom,
} from "../../store/atoms"
import { useAccessibilityState } from "./useAccessibilityState"

beforeEach(() => {
	installInMemoryLocalStorage()
})

afterEach(cleanup)

const DATA = buildDataset({
	id: "ds-rates",
	fields: [
		{ name: "payer", inferredType: "categorical" },
		{ name: "rate_low", inferredType: "quantitative" },
		{ name: "rate_high", inferredType: "quantitative" },
	],
	rows: [
		{ payer: "A", rate_low: "18", rate_high: "31" },
		{ payer: "B", rate_low: "22", rate_high: "27" },
	],
})

const axesOf = (seed: (s: TestStore) => void) => {
	const { result } = renderHook(() => useAccessibilityState(), {
		wrapper: ({ children }: { children: ReactNode }) => (
			<TestProvider
				initializeState={(s) => {
					s.set(loadedDatasetsAtom, { [DATA.id]: DATA })
					s.set(currentDatasetIdAtom, DATA.id)
					s.set(currentChannelConfigsAtom, {})
					seed(s)
				}}
			>
				{children}
			</TestProvider>
		),
	})
	return result.current?.axes
}

const enc = (over: Partial<Encodings>): Encodings => ({ ...emptyEncodings(), ...over })

describe("useAccessibilityState — axis titles", () => {
	it("an interval's measure axis with no field counts as titled (the renderer titles it by the intervals' variables)", () => {
		const axes = axesOf((s) => {
			s.set(currentEncodingsAtom, enc({ x: { field: "payer" } }))
			s.set(currentChannelConfigsAtom, {
				interval: { pairs: [{ from: "rate_low", to: "rate_high" }] },
			})
		})
		expect(axes).toEqual({ x: "shown", y: "shown" })
	})

	it("the same chart with no interval drawing still reports the empty Y axis", () => {
		const axes = axesOf((s) => {
			s.set(currentEncodingsAtom, enc({ x: { field: "payer" } }))
			// A pair still missing a side draws nothing, so nothing titles Y.
			s.set(currentChannelConfigsAtom, {
				interval: { pairs: [{ from: "rate_low", to: null }] },
			})
		})
		expect(axes).toEqual({ x: "shown", y: "empty" })
	})
})
