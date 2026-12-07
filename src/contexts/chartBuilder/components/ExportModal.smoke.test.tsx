import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { localStorageAdapter } from "../lib/storage/adapter"
import { setStorageAdapter } from "../lib/storage/registry"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { SYSTEM_LIGHT_THEME } from "../lib/systemThemes"
import { labelsFromTheme } from "../lib/themeConfig"
import { type EmbedInstance, emptyEncodings, type Visual } from "../lib/types"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentVisualIdAtom,
	embedInstancesAtom,
	keptPublishedPinsAtom,
	loadedDatasetsAtom,
	republishOnSaveVisualsAtom,
	visualsAtom,
} from "../store/atoms"
import { ExportModal } from "./ExportModal"

// The publish itself (payload, pictures, server) has its own test; here it
// only records what the Publish tab asked for.
const publish = vi.fn(async (_args: unknown) => ({}))
vi.mock("../store/publishEmbed", async (importOriginal) => ({
	...(await importOriginal<typeof import("../store/publishEmbed")>()),
	usePublishEmbed: () => publish,
}))

/** The Export modal's two tabs — Save image and Publish — and which
 *  tab an open lands on. The template items and the Zafiro bundle download
 *  live in the editor's Save menu (EditorActions' test). */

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

beforeEach(() => {
	installInMemoryLocalStorage()
	// The Export image tab's preview iframe would fetch the embed route.
	;(
		window as unknown as {
			happyDOM: { settings: { disableIframePageLoading: boolean } }
		}
	).happyDOM.settings.disableIframePageLoading = true
})
afterEach(cleanup)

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

const renderModal = (
	open: boolean,
	instances: EmbedInstance[] = [],
	initialTab: "download" | "publish" = "download"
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
			}}
		>
			<ExportModal open={open} onClose={vi.fn()} visualId="dv-1" initialTab={initialTab} />
		</TestProvider>
	)

describe("Export modal tabs", () => {
	it("offers Save image and Publish, with the figure size controls on the open tab", () => {
		renderModal(true)
		expect(screen.getByRole("tab", { name: "Save image" })).toBeTruthy()
		expect(screen.getByRole("tab", { name: "Publish" })).toBeTruthy()
		expect(screen.getByLabelText("Width (px)")).toBeTruthy()
		expect(screen.getByRole("button", { name: "Download PNG" })).toBeTruthy()
		expect(screen.queryByRole("button", { name: /Save as (new )?template/ })).toBeNull()
		expect(screen.queryByRole("button", { name: /Download bundle|Download JSON/ })).toBeNull()
	})
})

/** Browser-local sessions (this test env) render the Publish pane as a
 *  "requires the self-host server" notice, so that text is the Publish
 *  pane's fingerprint here. */
const EMBED_PANE_TEXT = /Publishing embeds requires the self-host server/

describe("Export modal opening tab", () => {
	it("opens on Save image when its opener asks for it, even for a published visual", () => {
		renderModal(true, [PUBLISHED], "download")
		expect(screen.queryByText(EMBED_PANE_TEXT)).toBeNull()
	})

	it("opens on Publish when its opener asks for it", () => {
		renderModal(true, [], "publish")
		expect(screen.getByText(EMBED_PANE_TEXT)).toBeTruthy()
	})
})

/** Publish tab, server mode: "Republish automatically whenever I save" is
 *  this user's per-visual, per-browser flag (`republishOnSaveVisualsAtom`,
 *  never the shared instances), offered under Settings once the visual has
 *  a published pin. */
describe("Export modal Publish tab: Republish on every save", () => {
	const LABEL = "Republish automatically whenever I save (this browser only)"
	const openSettings = () => fireEvent.click(screen.getByRole("button", { name: /^Data version settings/ }))

	const renderServerMode = (instances: EmbedInstance[]) => {
		setStorageAdapter({ ...localStorageAdapter, capabilities: { remoteLoad: true } })
		let store!: TestStore
		render(
			<TestProvider
				initializeState={(s) => {
					store = s
					s.set(visualsAtom, [VISUAL])
					s.set(currentVisualIdAtom, "dv-1")
					s.set(
						embedInstancesAtom,
						Object.fromEntries(instances.map((i) => [i.id, i]))
					)
				}}
			>
				<ExportModal open onClose={vi.fn()} visualId="dv-1" initialTab="publish" />
			</TestProvider>
		)
		return store
	}

	afterEach(() => setStorageAdapter(localStorageAdapter))

	it("offers the checkbox once a pin is published and toggles this visual's device-local flag", () => {
		const store = renderServerMode([PUBLISHED])
		openSettings()
		const box = screen.getByRole("checkbox", { name: LABEL }) as HTMLInputElement
		expect(box.checked).toBe(false)
		fireEvent.click(box)
		expect(store.get(republishOnSaveVisualsAtom)).toEqual({ "dv-1": true })
		// Never written onto the shared instance.
		expect("republishOnSave" in store.get(embedInstancesAtom)["ei-1"]).toBe(false)
		expect((screen.getByRole("checkbox", { name: LABEL }) as HTMLInputElement).checked).toBe(true)
		fireEvent.click(screen.getByRole("checkbox", { name: LABEL }))
		expect(store.get(republishOnSaveVisualsAtom)).toEqual({})
	})

	it("shows the checkbox for a published link that is pinned", () => {
		renderServerMode([{ ...PUBLISHED, versionId: "v1", publishedVersionId: "v1" }])
		openSettings()
		expect(screen.getByRole("checkbox", { name: LABEL })).toBeTruthy()
	})

	it("does not exist before the pin is published", () => {
		// Open on the Publish tab by hand: an unpublished visual lands on
		// Download.
		renderServerMode([{ ...PUBLISHED, publishId: undefined, publishedUrls: undefined }])
		fireEvent.click(screen.getByRole("tab", { name: "Publish" }))
		expect(screen.getByRole("status").textContent).toBe("Not published yet")
		expect(screen.getByRole("button", { name: /^Publish$/ })).toBeTruthy()
		openSettings()
		expect(screen.queryByRole("checkbox", { name: LABEL })).toBeNull()
	})
})

/** The Publish tab's data version settings count versions within the
 *  VISUAL's own list (`visualDataVersions`), never the data set's: a
 *  version another visual added is not one of this visual's. */
describe("Export modal Publish tab: data version settings", () => {
	const openSettings = () =>
		fireEvent.click(screen.getByRole("button", { name: /^Data version settings/ }))
	afterEach(() => setStorageAdapter(localStorageAdapter))

	it("labels the current version by its place in the visual's list", () => {
		setStorageAdapter({ ...localStorageAdapter, capabilities: { remoteLoad: true } })
		// v1: created with the data set; v2: another visual's; v3: this one's.
		const dataset = buildDataset({
			id: "ds-1",
			name: "sales",
			fields: [{ name: "a", inferredType: "quantitative" }],
			versions: [
				{ id: "v1", filename: "sales.csv", rows: [{ a: "1" }], createdAt: 1 },
				{ id: "v2", filename: "sales.csv", rows: [{ a: "2" }], createdAt: 2, scoped: true },
				{ id: "v3", filename: "sales.csv", rows: [{ a: "3" }], createdAt: 3, scoped: true },
			],
		})
		render(
			<TestProvider
				initializeState={(s) => {
					s.set(visualsAtom, [
						{ ...VISUAL, datasetId: "ds-1", dataVersionIds: ["v1", "v3"] },
					])
					s.set(currentVisualIdAtom, "dv-1")
					s.set(loadedDatasetsAtom, { "ds-1": dataset })
					s.set(currentDatasetIdAtom, "ds-1")
					s.set(currentDataVersionIdsAtom, ["v1", "v3"])
				}}
			>
				<ExportModal open onClose={vi.fn()} visualId="dv-1" initialTab="publish" />
			</TestProvider>
		)
		fireEvent.click(screen.getByRole("tab", { name: "Publish" }))
		openSettings()
		expect(screen.getByText(/^Pin to current version \(v2 of 2, /)).toBeTruthy()
		expect(
			screen.getByText(/each republish takes the data this visualization is drawing/)
		).toBeTruthy()
	})
})

/** One publish link per chart. The tab opens on the chart's published link
 *  and ITS data setting; changing the setting stages it, and Republish
 *  applies it to the SAME link (its id, so its URLs). A pin the visual no
 *  longer draws is stated, with both ways out. A visual published before
 *  this may have several links: a chooser picks the one the tab manages. */
describe("Export modal Publish tab: the chart's published link", () => {
	// v1 came with the data set; the visual added v2 and draws it.
	const DATASET = buildDataset({
		id: "ds-1",
		name: "sales",
		fields: [{ name: "a", inferredType: "quantitative" }],
		versions: [
			{ id: "v1", filename: "sales.csv", rows: [{ a: "1" }], createdAt: Date.UTC(2026, 10, 9, 12) },
			{ id: "v2", filename: "sales.csv", rows: [{ a: "2" }], createdAt: Date.UTC(2026, 11, 1, 12), scoped: true },
			// Stored, but not on this visual's list.
			{ id: "v3", filename: "sales.csv", rows: [{ a: "3" }], createdAt: Date.UTC(2026, 11, 2, 12), scoped: true },
		],
	})
	const PINNED: EmbedInstance = { ...PUBLISHED, versionId: "v1", publishedVersionId: "v1", publishedAt: 20 }
	const LATEST: EmbedInstance = {
		...PUBLISHED,
		id: "ei-latest",
		publishId: "pub-latest",
		publishedUrls: { full: "https://example.test/embeds/pub-latest/index.html" },
		publishedAt: 10,
	}

	const renderLinks = (instances: EmbedInstance[], initialLinkId: string | null = null) => {
		setStorageAdapter({ ...localStorageAdapter, capabilities: { remoteLoad: true } })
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
				}}
			>
				<ExportModal
					open
					onClose={vi.fn()}
					visualId="dv-1"
					initialTab="publish"
					initialLinkId={initialLinkId}
				/>
			</TestProvider>
		)
		return store
	}
	const status = () => screen.getByRole("status").textContent ?? ""
	const openSettings = () =>
		fireEvent.click(screen.getByRole("button", { name: /^Data version settings/ }))
	const radio = (name: RegExp) => screen.getByRole("radio", { name }) as HTMLInputElement
	const click = (name: RegExp | string) =>
		act(async () => {
			fireEvent.click(screen.getByRole("button", { name }))
		})

	beforeEach(() => publish.mockClear())
	afterEach(() => setStorageAdapter(localStorageAdapter))

	it("opens on the pinned published link and its setting, never 'Not published yet'", () => {
		renderLinks([PINNED])
		expect(status()).toMatch(/^Published · pinned to v1, Nov 9 · /)
		expect(screen.getByRole("button", { name: "Republish" })).toBeTruthy()
		openSettings()
		expect(radio(/^Pinned to v1 of 2, Nov 9, 2026/).checked).toBe(true)
		expect(radio(/^Latest at publish/).checked).toBe(false)
		expect(radio(/^Pin to current version \(v2 of 2, Dec 1, 2026\)/).checked).toBe(false)
	})

	it("a link pinned to the version drawn reads 'Pinned to …', with no second pin option", () => {
		renderLinks([{ ...PINNED, versionId: "v2", publishedVersionId: "v2" }])
		openSettings()
		expect(radio(/^Pinned to v2 of 2/).checked).toBe(true)
		expect(screen.queryByRole("radio", { name: /^Pin to current version/ })).toBeNull()
		expect(screen.queryByText(/now draws/)).toBeNull()
	})

	it("stages a setting change, and Republish applies it to the same link", async () => {
		renderLinks([PINNED])
		openSettings()
		fireEvent.click(radio(/^Latest at publish/))
		expect(status()).toBe(
			"Published · pinned to v1, Nov 9 · Republish to switch to the data this visualization is drawing"
		)
		// Nothing changes until Republish.
		expect(publish).not.toHaveBeenCalled()
		await click("Republish")
		expect(publish).toHaveBeenCalledTimes(1)
		expect(publish.mock.calls[0][0]).toMatchObject({
			visualId: "dv-1",
			instanceId: "ei-1",
			versionId: null,
			split: false,
		})
	})

	it("stages a pin to the version drawn on a 'latest' link", async () => {
		renderLinks([{ ...PUBLISHED, publishedVersionId: "v2" }])
		expect(status()).toMatch(/^Published · latest data · /)
		openSettings()
		fireEvent.click(radio(/^Pin to current version \(v2 of 2/))
		expect(status()).toBe("Published · latest data · Republish to pin it to v2, Dec 1")
		await click("Republish")
		expect(publish.mock.calls[0][0]).toMatchObject({ instanceId: "ei-1", versionId: "v2" })
	})

	it("states a pin the visual no longer draws; Keep quiets it on this browser", async () => {
		const store = renderLinks([PINNED])
		expect(
			screen.getByText(
				"This visualization now draws v2. The published copy still shows v1 because it is pinned."
			)
		).toBeTruthy()
		await click("Keep v1 published")
		expect(screen.queryByText(/now draws/)).toBeNull()
		expect(store.get(keptPublishedPinsAtom)).toEqual({ "ei-1": { pinned: "v1", drawn: "v2" } })
		// Never written onto the shared instance.
		expect(store.get(embedInstancesAtom)["ei-1"].versionId).toBe("v1")
		expect(publish).not.toHaveBeenCalled()
	})

	it("Move the pin republishes the same link pinned to the version drawn", async () => {
		renderLinks([PINNED])
		await click("Move the pin to v2")
		expect(publish).toHaveBeenCalledTimes(1)
		expect(publish.mock.calls[0][0]).toMatchObject({ instanceId: "ei-1", versionId: "v2" })
	})

	it("names a pin the visual no longer lists, and one the data set lost", () => {
		renderLinks([{ ...PINNED, versionId: "v3", publishedVersionId: "v3" }])
		expect(status()).toMatch(/^Published · pinned to a version this visualization no longer holds · /)
		expect(
			screen.getByText(
				"This visualization now draws v2. The published copy still shows a version this visualization no longer holds because it is pinned."
			)
		).toBeTruthy()
		expect(screen.getByRole("button", { name: "Keep that version published" })).toBeTruthy()
		cleanup()
		renderLinks([{ ...PINNED, versionId: "v-gone", publishedVersionId: "v-gone" }])
		expect(status()).toMatch(/^Published · pinned to a deleted version · /)
		expect(screen.getByText(/is pinned to a version that is no longer in the data set/)).toBeTruthy()
		expect(screen.getByRole("button", { name: "Move the pin to v2" })).toBeTruthy()
	})

	it("before a first publish, the radio chooses the first publish's setting", async () => {
		renderLinks([])
		expect(status()).toBe("Not published yet")
		openSettings()
		fireEvent.click(radio(/^Pin to current version \(v2 of 2/))
		expect(status()).toBe("Not published yet")
		await click("Publish")
		const args = publish.mock.calls[0][0] as Record<string, unknown>
		expect(args).toMatchObject({ visualId: "dv-1", versionId: "v2" })
		expect("instanceId" in args).toBe(false)
	})

	it("with several published links (legacy), a chooser picks the one the tab manages", async () => {
		renderLinks([LATEST, PINNED])
		expect(screen.getByText("This visualization has 2 published links")).toBeTruthy()
		// Opens on the one published most recently.
		expect(status()).toMatch(/^Published · pinned to v1, Nov 9 · /)
		fireEvent.click(radio(/^Latest data · published /))
		expect(status()).toMatch(/^Published · latest data · /)
		expect(screen.queryByText(/now draws/)).toBeNull()
		await click("Republish")
		expect(publish.mock.calls[0][0]).toMatchObject({ instanceId: "ei-latest", versionId: null })
	})

	it("opens on the link its opener names, and shows no chooser for one link", () => {
		renderLinks([LATEST, PINNED], "ei-latest")
		expect(status()).toMatch(/^Published · latest data · /)
		cleanup()
		renderLinks([PINNED])
		expect(screen.queryByText(/published links$/)).toBeNull()
	})
})
