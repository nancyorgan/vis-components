import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import type { KeptPublishedPins } from "../lib/embedInstances"
import { localStorageAdapter } from "../lib/storage/adapter"
import { setStorageAdapter } from "../lib/storage/registry"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { SYSTEM_LIGHT_THEME } from "../lib/systemThemes"
import { labelsFromTheme } from "../lib/themeConfig"
import { type Dataset, type EmbedInstance, emptyEncodings, type Visual } from "../lib/types"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentTemplateIdAtom,
	currentVisualIdAtom,
	embedInstancesAtom,
	keptPublishedPinsAtom,
	loadedDatasetsAtom,
	republishOnSaveVisualsAtom,
	visualsAtom,
} from "../store/atoms"
import { exportModalAtom, republishStateAtom } from "../store/republishVisual"
import { pinnedCopyNoteText, SaveBar } from "./SaveBar"

/** The header's republish STATUS (the Republish action itself is in the
 *  Publish button's menu — EditorActions' test): the "Republishes on save"
 *  chip and the last result, only for a PUBLISHED visual in SERVER mode. */

// The action group and version chip have their own tests and their own
// router / dataset needs; the header's republish slot is what's under test.
vi.mock("./EditorActions", () => ({ EditorActions: () => null }))
vi.mock("./VersionBadge", () => ({ VersionBadge: () => null }))

const VISUAL: Visual = {
	id: "dv-1",
	name: "Sales",
	folderId: null,
	datasetId: null,
	createdAtVersionId: null,
	fieldTypeOverrides: {},
	encodings: emptyEncodings(),
	channelConfigs: EMPTY_CHANNEL_CONFIGS,
	labelsConfig: labelsFromTheme(SYSTEM_LIGHT_THEME),
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
}

const PUBLISHED: EmbedInstance = {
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

const renderBar = (
	instances: EmbedInstance[],
	flagged: string[] = [],
	republishState?: { busy: boolean; pending: boolean; error: string | null; lastAt: number | null }
) =>
	render(
		<TestProvider
			initializeState={(store) => {
				store.set(visualsAtom, [VISUAL])
				store.set(currentVisualIdAtom, "dv-1")
				store.set(
					embedInstancesAtom,
					Object.fromEntries(instances.map((i) => [i.id, i]))
				)
				store.set(
					republishOnSaveVisualsAtom,
					Object.fromEntries(flagged.map((id) => [id, true as const]))
				)
				if (republishState) store.set(republishStateAtom, republishState)
			}}
		>
			<SaveBar />
		</TestProvider>
	)

const serverMode = () =>
	setStorageAdapter({ ...localStorageAdapter, capabilities: { remoteLoad: true } })

beforeEach(installInMemoryLocalStorage)
afterEach(() => {
	cleanup()
	setStorageAdapter(localStorageAdapter)
})

describe("SaveBar republish status", () => {
	it("has no Republish button of its own", () => {
		serverMode()
		renderBar([PUBLISHED])
		expect(screen.queryByRole("button", { name: "Republish" })).toBeNull()
	})

	it("wears the Republishes-on-save chip only when this user flagged the visual", () => {
		serverMode()
		renderBar([PUBLISHED])
		expect(screen.queryByText("Republishes on save")).toBeNull()
		cleanup()
		renderBar([PUBLISHED], ["dv-1"])
		expect(screen.getByText("Republishes on save")).toBeTruthy()
	})

	it("reports a running pass, then its result or error", () => {
		serverMode()
		renderBar([PUBLISHED], [], { busy: true, pending: false, error: null, lastAt: null })
		expect(screen.getByText("Publishing…")).toBeTruthy()
		cleanup()
		renderBar([PUBLISHED], [], { busy: false, pending: false, error: null, lastAt: Date.now() })
		expect(screen.getByText(/^Republished · /)).toBeTruthy()
		cleanup()
		renderBar([PUBLISHED], [], { busy: false, pending: false, error: "Server said no", lastAt: null })
		expect(screen.getByText("Server said no")).toBeTruthy()
	})

	it("stays hidden in a browser-local session, even for a published visual", () => {
		renderBar([PUBLISHED], ["dv-1"])
		expect(screen.queryByText("Republishes on save")).toBeNull()
	})

	it("stays hidden in server mode when nothing is published", () => {
		serverMode()
		renderBar([{ ...PUBLISHED, publishId: undefined, publishedUrls: undefined }], ["dv-1"])
		expect(screen.queryByText("Republishes on save")).toBeNull()
	})
})

/** A published link pinned to a version other than the one the visual
 *  draws: the status slot says so, quietly, and opens the Publish tab on
 *  that link. A pin this user chose to keep (Publish tab) stays quiet. */
/** Updating a template is in the Save menu ("Save changes to this
 *  template", EditorActions' test): the bar itself carries no template
 *  button, even for a visual tied to a live template. */
describe("SaveBar and templates", () => {
	it("shows no template button for a visual tied to a live template", () => {
		render(
			<TestProvider
				initializeState={(store) => {
					store.set(visualsAtom, [
						VISUAL,
						{
							...VISUAL,
							id: "tpl-1",
							name: "Quarterly",
							template: { sourceFields: [], formatMemory: {} },
						},
					])
					store.set(currentVisualIdAtom, "dv-1")
					store.set(currentDatasetIdAtom, "ds-1")
					store.set(currentTemplateIdAtom, "tpl-1")
				}}
			>
				<SaveBar />
			</TestProvider>
		)
		expect(screen.queryByRole("button", { name: /template/i })).toBeNull()
	})
})

describe("SaveBar pinned-copy note", () => {
	// v1 came with the data set; the visual added v2 and draws it.
	const DATASET: Dataset = {
		id: "ds-1",
		name: "sales",
		fields: [{ name: "a", inferredType: "quantitative" }],
		versions: [
			{ id: "v1", filename: "a.csv", rows: [], createdAt: 1 },
			{ id: "v2", filename: "b.csv", rows: [], createdAt: 2, scoped: true },
		],
		latestVersionId: "v2",
		createdAt: 1,
	}
	const PINNED: EmbedInstance = { ...PUBLISHED, versionId: "v1", publishedVersionId: "v1" }

	const renderPinned = (instances: EmbedInstance[], kept: KeptPublishedPins = {}) => {
		serverMode()
		let store!: TestStore
		render(
			<TestProvider
				initializeState={(s) => {
					store = s
					s.set(visualsAtom, [{ ...VISUAL, datasetId: "ds-1", dataVersionIds: ["v1", "v2"] }])
					s.set(currentVisualIdAtom, "dv-1")
					s.set(loadedDatasetsAtom, { "ds-1": DATASET })
					s.set(currentDatasetIdAtom, "ds-1")
					s.set(currentDataVersionIdsAtom, ["v1", "v2"])
					s.set(embedInstancesAtom, Object.fromEntries(instances.map((i) => [i.id, i])))
					s.set(keptPublishedPinsAtom, kept)
				}}
			>
				<SaveBar />
			</TestProvider>
		)
		return store
	}

	it("says the published copy is pinned, and opens the Publish tab on that link", () => {
		const store = renderPinned([PINNED])
		fireEvent.click(screen.getByRole("button", { name: "Published copy is pinned to v1" }))
		expect(store.get(exportModalAtom)).toEqual({ tab: "publish", linkId: "ei-1" })
	})

	it("says nothing for a pin the visual draws, a latest link, or a kept pin", () => {
		renderPinned([{ ...PINNED, versionId: "v2" }])
		expect(screen.queryByText(/^Published cop/)).toBeNull()
		cleanup()
		renderPinned([PUBLISHED])
		expect(screen.queryByText(/^Published cop/)).toBeNull()
		cleanup()
		renderPinned([PINNED], { "ei-1": { pinned: "v1", drawn: "v2" } })
		expect(screen.queryByText(/^Published cop/)).toBeNull()
	})
})

describe("pinnedCopyNoteText", () => {
	const mismatch = (pinnedPosition: number | null, pinDeleted = false) => ({
		pinnedVersionId: "p",
		drawnVersionId: "d",
		pinnedPosition,
		drawnPosition: 3,
		pinDeleted,
	})
	const link = (id: string) => ({ ...PUBLISHED, id })

	it("names each open pin once; several links read as copies", () => {
		expect(pinnedCopyNoteText([])).toBeNull()
		expect(
			pinnedCopyNoteText([{ link: link("a"), mismatch: mismatch(null), kept: false }])
		).toBe("Published copy is pinned to an unlisted version")
		expect(
			pinnedCopyNoteText([{ link: link("a"), mismatch: mismatch(null, true), kept: false }])
		).toBe("Published copy is pinned to a deleted version")
		expect(
			pinnedCopyNoteText([
				{ link: link("a"), mismatch: mismatch(1), kept: false },
				{ link: link("b"), mismatch: mismatch(2), kept: false },
				{ link: link("c"), mismatch: mismatch(2), kept: false },
				{ link: link("d"), mismatch: mismatch(1), kept: true },
				{ link: link("e"), mismatch: null, kept: false },
			])
		).toBe("Published copies are pinned to v1, v2")
	})
})
