import { cleanup, render, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import type { Visual } from "../lib/types"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentDrawnVersionIdAtom,
	currentTemplateIdAtom,
	currentVisualNameAtom,
	loadedDatasetsAtom,
	newVisualFolderIdAtom,
	previewVersionIdAtom,
	visualsAtom,
} from "../store/atoms"
import { bindDatasetToDraft } from "../store/bindDatasetToDraft"
import { VisualLoaderForExisting, VisualLoaderForNew } from "./VisualLoader"

/** The editor routes' template entry points: `/editor/new?templateId=`
 *  starts a pending draft from the template (snapping a `?datasetId=` onto
 *  it through `bindDatasetToDraft`), and a template's own id on
 *  `/editor/$visualId` redirects there instead of opening it as a chart. */

let params: Record<string, string> = {}
let search: Record<string, string | undefined> = {}
const navigate = vi.fn()
vi.mock("@tanstack/react-router", () => ({
	useParams: () => params,
	useSearch: () => search,
	useNavigate: () => navigate,
}))
vi.mock("./EditorLayout", () => ({ EditorLayout: () => null }))
vi.mock("../store/bindDatasetToDraft", async (importActual) => {
	const actual =
		await importActual<typeof import("../store/bindDatasetToDraft")>()
	return { bindDatasetToDraft: vi.fn(actual.bindDatasetToDraft) }
})

afterEach(() => {
	cleanup()
	navigate.mockReset()
	vi.mocked(bindDatasetToDraft).mockClear()
	params = {}
	search = {}
})

const TEMPLATE = {
	id: "t-1",
	name: "Quarterly layout",
	folderId: null,
	datasetId: null,
	createdAtVersionId: null,
	thumbnail: null,
	createdAt: 1,
	updatedAt: 1,
	fieldTypeOverrides: {},
	template: { sourceFields: [], formatMemory: {} },
} as unknown as Visual

const FRESH = buildDataset({
	id: "ds-fresh",
	fields: [{ name: "Area", inferredType: "categorical" }],
	rows: [{ Area: "North" }],
})

// v1: created with the data set; v2, v3: added since (by visuals, or the
// Data tab), so a visual without a list of its own holds neither.
const VERSIONED = buildDataset({
	id: "ds-versioned",
	fields: [{ name: "Area", inferredType: "categorical" }],
	versions: [
		{ id: "v1", filename: "a.csv", rows: [{ Area: "North" }], createdAt: 1 },
		{ id: "v2", filename: "a.csv", rows: [{ Area: "South" }], createdAt: 2, scoped: true },
		{ id: "v3", filename: "a.csv", rows: [{ Area: "East" }], createdAt: 3, scoped: true },
	],
})

// Versions stored before visuals kept lists: none scoped.
const LEGACY = buildDataset({
	id: "ds-legacy",
	fields: [{ name: "Area", inferredType: "categorical" }],
	versions: [
		{ id: "l1", filename: "a.csv", rows: [{ Area: "North" }], createdAt: 1 },
		{ id: "l2", filename: "a.csv", rows: [{ Area: "South" }], createdAt: 2 },
	],
})

const mount = (ui: React.ReactNode) => {
	installInMemoryLocalStorage()
	const captured: { store?: TestStore } = {}
	render(
		<TestProvider
			initializeState={(s) => {
				s.set(visualsAtom, [TEMPLATE])
				s.set(loadedDatasetsAtom, {
					[FRESH.id]: FRESH,
					[VERSIONED.id]: VERSIONED,
					[LEGACY.id]: LEGACY,
				})
				captured.store = s
			}}
		>
			{ui}
		</TestProvider>
	)
	return captured.store!
}

describe("VisualLoader template entry points", () => {
	it("redirects a template's own id to a new draft from it", async () => {
		params = { visualId: "t-1" }
		mount(<VisualLoaderForExisting />)
		await waitFor(() =>
			expect(navigate).toHaveBeenCalledWith({
				to: "/editor/new",
				search: { templateId: "t-1" },
				replace: true,
			})
		)
	})

	it("applies the template, the picked folder + name, and snaps ?datasetId", async () => {
		search = {
			templateId: "t-1",
			datasetId: "ds-fresh",
			folderId: "fl-work",
			name: " Q4 sales ",
		}
		const store = mount(<VisualLoaderForNew />)
		await waitFor(() =>
			expect(bindDatasetToDraft).toHaveBeenCalledWith(
				expect.any(Function),
				expect.any(Function),
				"ds-fresh",
				FRESH,
				null
			)
		)
		expect(navigate).not.toHaveBeenCalled()
		expect(store.get(currentTemplateIdAtom)).toBe("t-1")
		expect(store.get(currentDatasetIdAtom)).toBe("ds-fresh")
		expect(store.get(newVisualFolderIdAtom)).toBe("fl-work")
		expect(store.get(currentVisualNameAtom)).toBe("Q4 sales")
	})

	it("with ?versionId, snaps onto that version and starts the draft on it", async () => {
		search = { templateId: "t-1", datasetId: "ds-versioned", versionId: "v3" }
		const store = mount(<VisualLoaderForNew />)
		await waitFor(() =>
			expect(bindDatasetToDraft).toHaveBeenCalledWith(
				expect.any(Function),
				expect.any(Function),
				"ds-versioned",
				VERSIONED,
				"v3"
			)
		)
		expect(store.get(currentTemplateIdAtom)).toBe("t-1")
		expect(store.get(currentDatasetIdAtom)).toBe("ds-versioned")
		// The bind leaves the draft with no list; the start version follows it.
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v3")
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", "v3"])
	})

	it("a template without ?datasetId stays pending, named after the template", async () => {
		search = { templateId: "t-1" }
		const store = mount(<VisualLoaderForNew />)
		await waitFor(() => expect(store.get(currentTemplateIdAtom)).toBe("t-1"))
		expect(store.get(currentVisualNameAtom)).toBe("Quarterly layout")
		expect(store.get(currentDatasetIdAtom)).toBeNull()
		expect(bindDatasetToDraft).not.toHaveBeenCalled()
	})

	it("sends an unknown template id back to the library", async () => {
		search = { templateId: "t-missing", datasetId: "ds-fresh" }
		const store = mount(<VisualLoaderForNew />)
		await waitFor(() =>
			expect(navigate).toHaveBeenCalledWith({ to: "/", replace: true })
		)
		expect(bindDatasetToDraft).not.toHaveBeenCalled()
		expect(store.get(currentTemplateIdAtom)).toBeNull()
	})

	it("without a template, ?datasetId binds directly as before", async () => {
		search = { datasetId: "ds-fresh" }
		const store = mount(<VisualLoaderForNew />)
		await waitFor(() => expect(store.get(currentDatasetIdAtom)).toBe("ds-fresh"))
		expect(bindDatasetToDraft).not.toHaveBeenCalled()
	})
})

/** `/editor/new?datasetId=…&versionId=…` (the Data tab's preview, showing
 *  one version): the new visual starts on that version. */
describe("VisualLoaderForNew start version", () => {
	it("puts a version past the no-list default on the draft's list and draws it", async () => {
		search = { datasetId: "ds-versioned", versionId: "v3" }
		const store = mount(<VisualLoaderForNew />)
		await waitFor(() => expect(store.get(currentDrawnVersionIdAtom)).toBe("v3"))
		expect(store.get(currentDatasetIdAtom)).toBe("ds-versioned")
		expect(store.get(currentDataVersionIdsAtom)).toEqual(["v1", "v3"])
	})

	it("leaves the draft without a list when the version is the one it would draw anyway", async () => {
		search = { datasetId: "ds-versioned", versionId: "v1" }
		const store = mount(<VisualLoaderForNew />)
		await waitFor(() => expect(store.get(currentDatasetIdAtom)).toBe("ds-versioned"))
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v1")
		expect(store.get(currentDataVersionIdsAtom)).toBeNull()
		expect(store.get(previewVersionIdAtom)).toBeNull()
	})

	it("picks an older version a list-less visual already holds, without a list", async () => {
		search = { datasetId: "ds-legacy", versionId: "l1" }
		const store = mount(<VisualLoaderForNew />)
		await waitFor(() => expect(store.get(currentDrawnVersionIdAtom)).toBe("l1"))
		expect(store.get(currentDataVersionIdsAtom)).toBeNull()
		expect(store.get(previewVersionIdAtom)).toBe("l1")
	})

	it("ignores a version id the data set doesn't have", async () => {
		search = { datasetId: "ds-versioned", versionId: "v-elsewhere" }
		const store = mount(<VisualLoaderForNew />)
		await waitFor(() => expect(store.get(currentDatasetIdAtom)).toBe("ds-versioned"))
		expect(store.get(currentDrawnVersionIdAtom)).toBe("v1")
		expect(store.get(currentDataVersionIdsAtom)).toBeNull()
	})
})
