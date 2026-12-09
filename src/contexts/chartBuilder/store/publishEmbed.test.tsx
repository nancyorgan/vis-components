import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ReactNode } from "react"

import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { DEFAULT_HEIGHT, DEFAULT_WIDTH } from "../lib/exportImage"
import { SYSTEM_LIGHT_THEME } from "../lib/systemThemes"
import { labelsFromTheme } from "../lib/themeConfig"
import { type EmbedInstance, emptyEncodings, type Visual } from "../lib/types"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { getStorageAdapter } from "../lib/storage/registry"
import type { Dataset } from "../lib/types"
import {
	embedInstancesAtom,
	exportSizesAtom,
	loadedDatasetsAtom,
	visualsAtom,
} from "./atoms"
import {
	embedPictureFailuresAtom,
	type PublishCapture,
	publishSizeFor,
	usePublishEmbed,
} from "./publishEmbed"

/** The linked picture is a best-effort second step of a publish: success
 *  adds `image` to the recorded urls; a failed capture or upload still
 *  records the HTML publish, without a stale `image` from before. It
 *  renders through the export pipeline (`renderExport`), mocked here. */

const PNG_BLOB = new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" })

const render = vi.fn<(...args: unknown[]) => Promise<Blob>>()
vi.mock("../lib/exportImage", async (importOriginal) => ({
	...(await importOriginal<typeof import("../lib/exportImage")>()),
	renderExport: (...args: unknown[]) => render(...args),
}))

/** Stand-ins for the capture sources: the dialog's preview iframe, and the
 *  off-screen embed `withOffscreenEmbed` would boot (mocked: it hands the
 *  callback this frame at once and reports the size it was asked for). */
const PREVIEW = { preview: true } as unknown as HTMLIFrameElement
const OFFSCREEN = { offscreen: true } as unknown as HTMLIFrameElement
const offscreen = vi.fn<
	(
		visualId: string,
		versionId: string | null,
		size: { width: number; height: number },
		run: (iframe: HTMLIFrameElement) => Promise<unknown>
	) => Promise<unknown>
>()
vi.mock("../lib/offscreenEmbed", () => ({
	withOffscreenEmbed: (
		visualId: string,
		versionId: string | null,
		size: { width: number; height: number },
		run: (iframe: HTMLIFrameElement) => Promise<unknown>
	) => offscreen(visualId, versionId, size, run),
}))

const publishHtml = vi.fn()
const publishImage = vi.fn<(id: string, png: File) => Promise<string>>()
const publishVector = vi.fn<(id: string, svg: File) => Promise<string>>()
vi.mock("../lib/embedPublish", async (importOriginal) => ({
	...(await importOriginal<typeof import("../lib/embedPublish")>()),
	collectEmbedFonts: async () => [],
	publishEmbedRequest: (...args: unknown[]) => publishHtml(...args),
	publishEmbedImageRequest: (id: string, png: File) => publishImage(id, png),
	publishEmbedVectorRequest: (id: string, svg: File) => publishVector(id, svg),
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
	labelsConfig: labelsFromTheme(SYSTEM_LIGHT_THEME),
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
}

const HTML_URLS = { full: "https://x/embeds/p/index.html" }
const IMAGE_URL = "https://x/embeds/p/image.png"
const VECTOR_URL = "https://x/embeds/p/image.svg"

beforeEach(() => {
	installInMemoryLocalStorage()
	document.body.innerHTML = ""
	render.mockReset()
	offscreen.mockReset().mockImplementation((_v, _ver, _size, run) => run(OFFSCREEN))
	publishHtml.mockReset().mockResolvedValue(HTML_URLS)
	publishImage.mockReset().mockResolvedValue(IMAGE_URL)
	publishVector.mockReset().mockResolvedValue(VECTOR_URL)
})

const setup = () => {
	let store!: TestStore
	const wrapper = ({ children }: { children: ReactNode }) => (
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(visualsAtom, [VISUAL])
			}}
		>
			{children}
		</TestProvider>
	)
	const { result } = renderHook(() => usePublishEmbed(), { wrapper })
	const publish = (capture?: PublishCapture) =>
		act(() =>
			result.current({ visualId: "dv-1", versionId: null, split: false, capture })
		)
	const recordedUrls = () =>
		Object.values(store.get(embedInstancesAtom)).find((i) => i.visualId === "dv-1")
			?.publishedUrls
	return { publish, recordedUrls, store }
}

describe("usePublishEmbed linked pictures", () => {
	it("captures the preview at the dialog's size, 2× and opaque, and records both urls", async () => {
		render.mockResolvedValue(PNG_BLOB)
		const { publish, recordedUrls } = setup()
		await publish({ source: PREVIEW, width: 1100, height: 700 })
		expect(render).toHaveBeenCalledWith(PREVIEW, "png", 1100, 700, 2, { opaqueBackground: true })
		expect(render).toHaveBeenCalledWith(PREVIEW, "svg", 1100, 700, 1)
		expect(offscreen).not.toHaveBeenCalled()
		const [, png] = publishImage.mock.calls[0]
		expect(png.name).toBe("image.png")
		expect(png.type).toBe("image/png")
		expect(recordedUrls()).toEqual({ ...HTML_URLS, image: IMAGE_URL, vector: VECTOR_URL })
	})

	it("without a preview, boots an off-screen embed at the visual's publish size", async () => {
		render.mockResolvedValue(PNG_BLOB)
		const { publish, recordedUrls, store } = setup()
		store.set(exportSizesAtom, { "dv-1": { width: 900, height: 600, aspectLocked: true } })
		await publish()
		expect(offscreen).toHaveBeenCalledWith("dv-1", null, { width: 900, height: 600 }, expect.any(Function))
		expect(render).toHaveBeenCalledWith(OFFSCREEN, "png", 900, 600, 2, { opaqueBackground: true })
		expect(recordedUrls()).toEqual({ ...HTML_URLS, image: IMAGE_URL, vector: VECTOR_URL })
	})

	it("remembers the size a publish went out at as the visual's export size", async () => {
		render.mockResolvedValue(PNG_BLOB)
		const { publish, store } = setup()
		await publish({ source: PREVIEW, width: 1100, height: 700 })
		expect(store.get(exportSizesAtom)["dv-1"]).toEqual({ width: 1100, height: 700, aspectLocked: false })
	})

	it("a republish whose upload fails records the HTML urls without the old image", async () => {
		render.mockResolvedValue(PNG_BLOB)
		const { publish, recordedUrls } = setup()
		await publish()
		expect(recordedUrls()?.image).toBe(IMAGE_URL)
		publishImage.mockRejectedValue(new Error("HTTP 500"))
		await publish()
		expect(recordedUrls()).toEqual({ ...HTML_URLS, vector: VECTOR_URL })
	})

	it("a capture that never settles still records the publish, with no upload", async () => {
		render.mockRejectedValue(new Error("Couldn't capture the chart"))
		const { publish, recordedUrls } = setup()
		await publish()
		expect(publishImage).not.toHaveBeenCalled()
		expect(recordedUrls()).toEqual(HTML_URLS)
	})
})

describe("publishSizeFor", () => {
	const visual = (canvasSize?: { enabled: boolean; width: number; height: number }) =>
		({ id: "dv-1", channelConfigs: { ...EMPTY_CHANNEL_CONFIGS, ...(canvasSize ? { canvasSize } : {}) } }) as Parameters<typeof publishSizeFor>[0]

	it("prefers the remembered export size, then the fixed canvas, then the default", () => {
		expect(publishSizeFor(visual({ enabled: true, width: 500, height: 400 }), { "dv-1": { width: 900, height: 600, aspectLocked: false } })).toEqual({ width: 900, height: 600 })
		expect(publishSizeFor(visual({ enabled: true, width: 500, height: 400 }), {})).toEqual({ width: 500, height: 400 })
		expect(publishSizeFor(visual({ enabled: false, width: 500, height: 400 }), {})).toEqual({ width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT })
	})
})

describe("usePublishEmbed picture failure reason", () => {
	const failureFor = (store: TestStore) => store.get(embedPictureFailuresAtom)["dv-1"]

	it("records why the upload failed, and clears it when a later publish lands the picture", async () => {
		render.mockResolvedValue(PNG_BLOB)
		const { publish, store } = setup()
		publishImage.mockRejectedValue(new Error("Publishing the picture failed (HTTP 403)."))
		await publish()
		expect(failureFor(store)).toEqual({ image: "Publishing the picture failed (HTTP 403)." })
		publishImage.mockResolvedValue(IMAGE_URL)
		await publish()
		expect(failureFor(store)).toBeUndefined()
	})

	it("a refused vector keeps the PNG url and names only the vector", async () => {
		render.mockResolvedValue(PNG_BLOB)
		const { publish, recordedUrls, store } = setup()
		publishVector.mockRejectedValue(new Error("Publishing the picture failed (HTTP 400)."))
		await publish()
		expect(recordedUrls()).toEqual({ ...HTML_URLS, image: IMAGE_URL })
		expect(failureFor(store)).toEqual({ vector: "Publishing the picture failed (HTTP 400)." })
		const [, svg] = publishVector.mock.calls[0]
		expect(svg.name).toBe("image.svg")
		expect(svg.type).toBe("image/svg+xml")
	})

	it("names a capture that never settled, for both formats", async () => {
		render.mockRejectedValue(new Error("Couldn't capture the chart"))
		const { publish, store } = setup()
		await publish()
		expect(failureFor(store)).toEqual({
			image: "Couldn't capture the chart",
			vector: "Couldn't capture the chart",
		})
	})
})

/** One publish link per chart: publishing a named link reuses its publish
 *  id (so its URLs) and SETS its pin, in place. */
describe("usePublishEmbed onto a named link", () => {
	const LINK: EmbedInstance = {
		id: "ei-link",
		visualId: "dv-1",
		versionId: null,
		createdAt: 1,
		lastExportedAt: 1,
		publishId: "pub-link",
		publishedAt: 5,
		publishedParts: ["full"],
		publishedUrls: { full: "https://x/embeds/pub-link/index.html" },
		publishedVersionId: null,
	}
	const setupWith = (instances: EmbedInstance[]) => {
		let store!: TestStore
		const { result } = renderHook(() => usePublishEmbed(), {
			wrapper: ({ children }: { children: ReactNode }) => (
				<TestProvider
					initializeState={(s) => {
						store = s
						s.set(visualsAtom, [VISUAL])
						s.set(embedInstancesAtom, Object.fromEntries(instances.map((i) => [i.id, i])))
					}}
				>
					{children}
				</TestProvider>
			),
		})
		return { publish: result.current, store }
	}

	it("switches a latest link to a pin keeping its publish id: same URLs, no second instance", async () => {
		render.mockResolvedValue(PNG_BLOB)
		const { publish, store } = setupWith([LINK])
		await act(() =>
			publish({ visualId: "dv-1", instanceId: "ei-link", versionId: "v1", split: false })
		)
		expect(publishHtml.mock.calls[0][0]).toBe("pub-link")
		const after = store.get(embedInstancesAtom)
		expect(Object.keys(after)).toEqual(["ei-link"])
		expect(after["ei-link"]).toMatchObject({ versionId: "v1", publishId: "pub-link" })
		expect(after["ei-link"].publishedAt).toBeGreaterThan(5)
	})

	it("publishes the named link even when another row sits on the same pin", async () => {
		render.mockResolvedValue(PNG_BLOB)
		const copied: EmbedInstance = { ...LINK, id: "ei-copied", versionId: "v1", publishId: undefined, publishedUrls: undefined, publishedAt: undefined, publishedParts: undefined }
		const { publish, store } = setupWith([LINK, copied])
		await act(() =>
			publish({ visualId: "dv-1", instanceId: "ei-link", versionId: "v1", split: false })
		)
		expect(publishHtml.mock.calls[0][0]).toBe("pub-link")
		const after = store.get(embedInstancesAtom)
		expect(after["ei-link"].versionId).toBe("v1")
		expect(after["ei-copied"].publishId).toBeUndefined()
	})

	it("refuses a link that no longer exists, publishing nothing", async () => {
		const { publish } = setupWith([LINK])
		await expect(
			act(() => publish({ visualId: "dv-1", instanceId: "ei-gone", versionId: null, split: false }))
		).rejects.toThrow("This published link no longer exists.")
		expect(publishHtml).not.toHaveBeenCalled()
	})
})

describe("usePublishEmbed \"latest\" is the visual's own", () => {
	/** v1 came with the data set; v2 (another visual's) is the data set's
	 *  latest; v3 is this visual's. Both are scoped. */
	const DATASET: Dataset = {
		id: "ds-1",
		name: "sales",
		fields: [{ name: "x", inferredType: "quantitative" }],
		versions: [
			{ id: "v1", filename: "a.csv", rows: [{ x: "1" }], createdAt: 1 },
			{ id: "v3", filename: "c.csv", rows: [{ x: "3" }], createdAt: 2, scoped: true },
			{ id: "v2", filename: "b.csv", rows: [{ x: "2" }], createdAt: 3, scoped: true },
		],
		latestVersionId: "v2",
		createdAt: 1,
	}

	it("publishes the version the saved visual draws, not the data set's latest", async () => {
		render.mockResolvedValue(PNG_BLOB)
		const load = vi
			.spyOn(getStorageAdapter(), "loadDatasetVersion")
			.mockImplementation(async (_id, versionId) =>
				DATASET.versions.find((v) => v.id === versionId)?.rows ?? null
			)
		let store!: TestStore
		const { result } = renderHook(() => usePublishEmbed(), {
			wrapper: ({ children }: { children: ReactNode }) => (
				<TestProvider
					initializeState={(s) => {
						store = s
						s.set(loadedDatasetsAtom, { "ds-1": DATASET })
						s.set(visualsAtom, [
							{ ...VISUAL, datasetId: "ds-1", dataVersionIds: ["v1", "v3"] },
						])
					}}
				>
					{children}
				</TestProvider>
			),
		})
		await act(() => result.current({ visualId: "dv-1", versionId: null, split: false }))
		expect(load).toHaveBeenCalledWith("ds-1", "v3")
		expect(offscreen).toHaveBeenCalledWith("dv-1", "v3", expect.anything(), expect.any(Function))
		const instance = Object.values(store.get(embedInstancesAtom))[0]
		expect(instance).toMatchObject({ versionId: null, publishedVersionId: "v3" })
		load.mockRestore()
	})

	const setupOn = (
		visual: Partial<Visual>,
		instances: EmbedInstance[] = [],
		dataset: Dataset = DATASET
	) => {
		let store!: TestStore
		const { result } = renderHook(() => usePublishEmbed(), {
			wrapper: ({ children }: { children: ReactNode }) => (
				<TestProvider
					initializeState={(s) => {
						store = s
						s.set(loadedDatasetsAtom, { "ds-1": dataset })
						s.set(visualsAtom, [{ ...VISUAL, datasetId: "ds-1", ...visual }])
						s.set(embedInstancesAtom, Object.fromEntries(instances.map((i) => [i.id, i])))
					}}
				>
					{children}
				</TestProvider>
			),
		})
		return { publish: result.current, store }
	}

	it("refuses a visual whose listed versions were all deleted: no request, never the data set's latest", async () => {
		const load = vi.spyOn(getStorageAdapter(), "loadDatasetVersion")
		const LINK: EmbedInstance = {
			id: "ei-link",
			visualId: "dv-1",
			versionId: null,
			createdAt: 1,
			lastExportedAt: 1,
			publishId: "pub-link",
			publishedAt: 5,
			publishedParts: ["full"],
			publishedUrls: { full: "https://x/embeds/pub-link/index.html" },
			publishedVersionId: "v-gone",
		}
		const { publish, store } = setupOn({ dataVersionIds: ["v-gone"] }, [LINK])
		// The republish of its existing public link (what autosave runs).
		await expect(
			act(() =>
				publish({ visualId: "dv-1", instanceId: "ei-link", versionId: null, split: false })
			)
		).rejects.toThrow("data versions were deleted")
		expect(publishHtml).not.toHaveBeenCalled()
		expect(publishImage).not.toHaveBeenCalled()
		expect(load).not.toHaveBeenCalled()
		expect(offscreen).not.toHaveBeenCalled()
		// The link is as it was: still the old snapshot.
		expect(store.get(embedInstancesAtom)["ei-link"]).toEqual(LINK)
		load.mockRestore()
	})

	it("refuses a visual with no list when every version is another visual's", async () => {
		const { publish } = setupOn({}, [], {
			...DATASET,
			versions: DATASET.versions.filter((v) => v.scoped),
		})
		await expect(
			act(() => publish({ visualId: "dv-1", versionId: null, split: false }))
		).rejects.toThrow("data versions were deleted")
		expect(publishHtml).not.toHaveBeenCalled()
	})
})
