import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { TestProvider } from "../../../testSupport/TestProvider"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { EMPTY_CHANNEL_CONFIGS } from "../../chartBuilder/lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../../chartBuilder/lib/labelsConfig"
import { type EmbedInstance, emptyEncodings, type Visual } from "../../chartBuilder/lib/types"
import { republishOnSaveVisualsAtom } from "../../chartBuilder/store/atoms"
import type { DecoratedRow } from "../hooks/useFilteredSortedVisuals"
import { VisualsTable } from "./VisualsTable"

/** Pin State column: a published pin of a visual THIS user set to
 *  "Republish on every save" on this browser reads "… · auto" (never
 *  "live" — that word is the latest-version pin here); the device-local
 *  flag alone, with nothing published, changes nothing. */

// The row's name is a router Link; an anchor stands in.
vi.mock("@tanstack/react-router", () => ({
	Link: ({
		children,
		...rest
	}: React.PropsWithChildren<Record<string, unknown>>) => (
		<a {...(rest as React.AnchorHTMLAttributes<HTMLAnchorElement>)}>{children}</a>
	),
}))

const VISUAL: Visual = {
	id: "dv-1",
	name: "Sales",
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
}

const INSTANCE: EmbedInstance = {
	id: "ei-1",
	visualId: "dv-1",
	versionId: null,
	createdAt: 1,
	lastExportedAt: 1,
	publishId: "pub-1",
	publishedAt: 2,
	publishedParts: ["full"],
	publishedUrls: { full: "https://example.test/embeds/pub-1/index.html" },
	publishedVersionId: null,
}

type InstanceRow = Extract<DecoratedRow, { kind: "instance" }>

const row = (published: boolean): InstanceRow => ({
	kind: "instance",
	visual: VISUAL,
	instance: INSTANCE,
	dataset: null,
	versionLabel: "latest",
	pinState: "live",
	publish: published
		? { publishedAt: 2, resolvedVersionLabel: null, behind: false, drawnVersionLabel: null }
		: null,
	folderName: "",
	folderPath: "",
	rowCreatedAt: 1,
	visualUpdatedAt: 1,
	datasetName: "",
})

const renderTable = (r: DecoratedRow, flagged: string[]) =>
	render(
		<TestProvider
			initializeState={(store) =>
				store.set(
					republishOnSaveVisualsAtom,
					Object.fromEntries(flagged.map((id) => [id, true as const]))
				)
			}
		>
			<VisualsTable
				rows={[r]}
				sortField="name"
				sortDir="asc"
				onSort={vi.fn()}
				selectedVisualIds={new Set()}
				onToggleVisual={vi.fn()}
				onSetVisualsSelected={vi.fn()}
				onToggleAllVisible={vi.fn()}
			/>
		</TestProvider>
	)

beforeEach(installInMemoryLocalStorage)
afterEach(cleanup)

describe("VisualsTable Pin State · auto", () => {
	it("appends · auto to a published pin of a visual flagged on this device", () => {
		renderTable(row(true), ["dv-1"])
		expect(screen.getByText("Published · latest · auto")).not.toBeNull()
	})

	it("says when a pinned embed's visual now draws another version", () => {
		const publish = { publishedAt: 2, resolvedVersionLabel: "v1", behind: false }
		const pinned: InstanceRow = {
			...row(true),
			versionLabel: "v1",
			pinState: "pinned",
			publish: { ...publish, drawnVersionLabel: "v3" },
		}
		renderTable(pinned, ["dv-1"])
		expect(screen.getByText("Published · chart draws v3 · auto")).toBeTruthy()
		cleanup()
		renderTable({ ...pinned, publish: { ...publish, drawnVersionLabel: null } }, [])
		expect(screen.getByText("Published")).toBeTruthy()
	})

	it("says a visual's data versions were deleted beside its data set's name", () => {
		const dataset = {
			id: "ds-1",
			name: "Quarterly",
			fields: [],
			versions: [{ id: "v1", filename: "q.csv", createdAt: 1, rowCount: 1 }],
			latestVersionId: "v1",
			createdAt: 1,
		}
		const unexported = (visual: Visual): DecoratedRow => ({
			kind: "unexported",
			visual,
			dataset,
			pinState: "unexported",
			folderName: "",
			folderPath: "",
			rowCreatedAt: 1,
			visualUpdatedAt: 1,
			datasetName: dataset.name,
		})
		renderTable(unexported({ ...VISUAL, datasetId: "ds-1", dataVersionIds: ["gone"] }), [])
		expect(screen.getByText("· data versions deleted")).toBeTruthy()
		cleanup()
		// A visual that holds a version says nothing more.
		renderTable(unexported({ ...VISUAL, datasetId: "ds-1", dataVersionIds: ["v1"] }), [])
		expect(screen.getByText("Quarterly")).toBeTruthy()
		expect(screen.queryByText(/data versions deleted/)).toBeNull()
	})

	it("leaves an unflagged visual, and an unpublished pin, alone", () => {
		renderTable(row(true), [])
		expect(screen.getByText("Published · latest")).toBeTruthy()
		cleanup()
		renderTable(row(false), ["dv-1"])
		expect(screen.getByText("Not published")).toBeTruthy()
		expect(screen.queryByText(/· auto/)).toBeNull()
	})
})
