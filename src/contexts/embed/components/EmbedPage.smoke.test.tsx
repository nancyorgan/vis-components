import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../../chartBuilder/lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../../chartBuilder/lib/labelsConfig"
import { emptyEncodings, type Visual } from "../../chartBuilder/lib/types"
import {
	currentDrawnVersionIdAtom,
	currentVisualVersionIdsAtom,
	loadedDatasetsAtom,
	visualsAtom,
} from "../../chartBuilder/store/atoms"
import { EmbedPage } from "./EmbedPage"

/** The in-app embed route (export preview, thumbnail capture, the publish's
 *  off-screen pictures) draws what the visual draws: its own pick from its
 *  own list of data versions. `?v=` draws that version instead — one the
 *  visual no longer lists joins its list for the render — and nothing here
 *  ever writes the visual back. */

let search: Record<string, string | undefined> = {}
vi.mock("@tanstack/react-router", () => ({
	useParams: () => ({ visualId: "vis-a" }),
	useSearch: () => search,
}))
// The chart itself is not under test here: which version it is handed is.
vi.mock("../../chartBuilder/components/viz/ChartCanvas", () => ({
	ChartCanvas: () => <div data-testid="chart" />,
	ChartBody: () => <div data-testid="chart" />,
}))
vi.mock("../../chartBuilder/components/viz/Legend", () => ({
	Legend: () => <div data-testid="legend" />,
}))

// v1: the data set was created with it. v2: another visual's addition.
// v3: this visual's own addition.
const DATASET = buildDataset({
	id: "ds-1",
	name: "sales",
	fields: [{ name: "a", inferredType: "quantitative" }],
	versions: [
		{ id: "v1", filename: "sales.csv", rows: [{ a: "1" }], createdAt: 1 },
		{ id: "v2", filename: "sales.csv", rows: [{ a: "2" }], createdAt: 2, scoped: true },
		{ id: "v3", filename: "sales.csv", rows: [{ a: "3" }], createdAt: 3, scoped: true },
	],
})

const VISUAL: Visual = {
	id: "vis-a",
	name: "Sales",
	folderId: null,
	datasetId: "ds-1",
	createdAtVersionId: "v1",
	// Holds v1 and v3, and draws v1 — not its last entry.
	dataVersionIds: ["v1", "v3"],
	dataVersionId: "v1",
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: DEFAULT_LABELS_CONFIG,
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
}

const mount = (): TestStore => {
	let store!: TestStore
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(visualsAtom, [VISUAL])
				s.set(loadedDatasetsAtom, { [DATASET.id]: DATASET })
			}}
		>
			<EmbedPage />
		</TestProvider>
	)
	return store
}

beforeEach(() => installInMemoryLocalStorage())
afterEach(() => {
	cleanup()
	search = {}
})

describe("EmbedPage data version", () => {
	it("with no ?v= draws the visual's saved pick, not its last entry", async () => {
		const store = mount()
		await screen.findByTestId("chart")
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v1")
		expect(store.get(currentVisualVersionIdsAtom)).toEqual(["v1", "v3"])
	})

	it("?v= of an entry the visual lists draws that entry", async () => {
		search = { v: "v3" }
		const store = mount()
		await screen.findByTestId("chart")
		await waitFor(() => expect(store.get(currentDrawnVersionIdAtom)).toBe("v3"))
		expect(store.get(currentVisualVersionIdsAtom)).toEqual(["v1", "v3"])
	})

	it("?v= of a version the visual doesn't list still renders that version", async () => {
		search = { v: "v2" }
		const store = mount()
		await screen.findByTestId("chart")
		await waitFor(() => expect(store.get(currentDrawnVersionIdAtom)).toBe("v2"))
		expect(store.get(currentVisualVersionIdsAtom)).toEqual(["v1", "v3", "v2"])
		// For this render only: the saved visual is not written back.
		expect(store.get(visualsAtom)).toEqual([VISUAL])
	})

	it("?v= of a version the data set no longer has says so", async () => {
		search = { v: "v-gone" }
		mount()
		expect(
			await screen.findByText("This embed is pinned to a version that no longer exists.")
		).toBeTruthy()
	})
})
