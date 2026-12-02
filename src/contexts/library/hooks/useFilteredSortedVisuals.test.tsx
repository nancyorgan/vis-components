import { renderHook } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { EMPTY_CHANNEL_CONFIGS } from "../../chartBuilder/lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../../chartBuilder/lib/labelsConfig"
import { emptyEncodings, type Visual } from "../../chartBuilder/lib/types"
import type { LibraryKind } from "../lib/libraryKind"
import {
	useFilteredSortedLandingRows,
	useFilteredSortedVisuals,
} from "./useFilteredSortedVisuals"

const mkVisual = (id: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name: id,
	folderId: null,
	datasetId: null,
	createdAtVersionId: null,
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: DEFAULT_LABELS_CONFIG,
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
	...over,
})

const visuals = [
	mkVisual("chart"),
	mkVisual("tpl", { template: { sourceFields: [], formatMemory: {} } }),
]

const base = {
	visuals,
	datasets: {},
	folders: [],
	folderId: null,
	datasetName: null,
	query: "",
	sort: "name:asc",
}

const gridIds = (kind: LibraryKind | undefined) =>
	renderHook(() => useFilteredSortedVisuals({ ...base, kind })).result.current.map(
		(d) => d.visual.id
	)

const tableIds = (kind: LibraryKind | undefined) =>
	renderHook(() =>
		useFilteredSortedLandingRows({ ...base, instances: {}, kind })
	).result.current.map((r) => r.visual.id)

describe("kind filter", () => {
	it("absent lists ordinary visuals only", () => {
		expect(gridIds(undefined)).toEqual(["chart"])
		expect(tableIds(undefined)).toEqual(["chart"])
	})
	it("templates lists templates only", () => {
		expect(gridIds("templates")).toEqual(["tpl"])
		expect(tableIds("templates")).toEqual(["tpl"])
	})
})

describe("version count", () => {
	it("counts the versions each visual holds, not every version of its data set", () => {
		const dataset = {
			id: "ds-1",
			name: "sales",
			fields: [],
			versions: [
				{ id: "v1", filename: "sales.csv", createdAt: 1 },
				// Visual B's own additions.
				{ id: "v2", filename: "sales.csv", createdAt: 2, scoped: true as const },
				{ id: "v3", filename: "sales.csv", createdAt: 3, scoped: true as const },
			],
			latestVersionId: "v3",
			createdAt: 1,
		}
		const rows = renderHook(() =>
			useFilteredSortedVisuals({
				...base,
				visuals: [
					mkVisual("a", { datasetId: "ds-1" }),
					mkVisual("b", { datasetId: "ds-1", dataVersionIds: ["v1", "v2", "v3"] }),
				],
				datasets: { "ds-1": dataset },
			})
		).result.current
		const count = (id: string) =>
			rows.find((d) => d.visual.id === id)?.visualVersionCount
		expect(count("a")).toBe(1)
		expect(count("b")).toBe(3)
	})
})
