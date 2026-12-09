import {
	act,
	cleanup,
	fireEvent,
	render,
	renderHook,
	screen,
	waitFor,
	within,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../../chartBuilder/lib/channelConfig"
import { getStorageAdapter } from "../../chartBuilder/lib/storage/registry"
import { DEFAULT_LABELS_CONFIG } from "../../chartBuilder/lib/labelsConfig"
import {
	emptyEncodings,
	type Dataset,
	type DatasetVersion,
	type EmbedInstance,
	type Visual,
} from "../../chartBuilder/lib/types"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentVisualIdAtom,
	embedInstancesAtom,
	loadedDatasetsAtom,
	visualsAtom,
} from "../../chartBuilder/store/atoms"
import {
	DatasetGoneError,
	DatasetInUseError,
	DatasetUncheckedError,
} from "../../chartBuilder/lib/storage/datasetConflict"
import {
	useDeleteDatasetVersions,
	type DeleteVersionsResult,
} from "../hooks/useDatasetActions"
import { DataFolderTree } from "./DataFolderTree"
import { DataPreviewModal } from "./DataPreviewModal"
import { inUseText } from "./VersionUsage"

// Link as an anchor whose href spells out the target, so a test can read
// where a name goes.
vi.mock("@tanstack/react-router", () => ({
	Link: ({
		children,
		to,
		params,
		search,
		...rest
	}: React.PropsWithChildren<
		{
			to: string
			params?: Record<string, string>
			search?: Record<string, string>
		} & React.AnchorHTMLAttributes<HTMLAnchorElement>
	>) => {
		let href = to
		for (const [k, v] of Object.entries(params ?? {})) href = href.replace(`$${k}`, v)
		const qs = new URLSearchParams(search ?? {}).toString()
		return (
			<a {...rest} href={qs ? `${href}?${qs}` : href}>
				{children}
			</a>
		)
	},
	// The data set window's "Combine with a template".
	useNavigate: () => () => {},
}))
// The grid is the Edit-data dialog's body; these tests are about what sits
// above it.
vi.mock("../../chartBuilder/components/drawer/EditDataModal", () => ({
	EditDataBody: () => <div role="grid" />,
}))

const mkVisual = (id: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name: id,
	folderId: null,
	datasetId: "ds",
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

const version = (id: string, over: Partial<DatasetVersion> = {}): DatasetVersion => ({
	id,
	filename: `${id}.csv`,
	rows: [{ city: id, sales: "1" }],
	createdAt: Number(id.replace(/\D/g, "")) || 1,
	...over,
})

/** v1 came with the data set; the rest were appended by visuals. */
const dataset = (versions: DatasetVersion[] = [
	version("v1"),
	version("v2", { scoped: true }),
	version("v3", { scoped: true, editedFrom: "v2" }),
	version("v4", { scoped: true }),
]): Dataset =>
	buildDataset({
		id: "ds",
		name: "sales",
		fields: [
			{ name: "city", inferredType: "categorical" },
			{ name: "sales", inferredType: "quantitative" },
		],
		versions,
	})

const published = (id: string, versionId: string): EmbedInstance => ({
	id,
	visualId: "Alpha",
	versionId,
	createdAt: 1,
	lastExportedAt: 1,
	publishId: `pub-${id}`,
	publishedUrls: { full: "https://example.test/full.html" },
})

let store: TestStore | null = null
const mount = ({
	visuals = [],
	data = dataset(),
	versionId = null,
	setup,
}: {
	visuals?: Visual[]
	data?: Dataset
	versionId?: string | null
	setup?: (s: TestStore) => void
}) => {
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				s.set(visualsAtom, visuals)
				s.set(loadedDatasetsAtom, { [data.id]: data })
				setup?.(s)
			}}
		>
			<DataPreviewModal
				datasetId={data.id}
				versionId={versionId}
				onClose={() => {}}
				onOpenDataset={() => {}}
			/>
		</TestProvider>
	)
	return screen.getByRole("dialog")
}

/** The header's More menu, opened. */
const openMore = (dialog: HTMLElement) => {
	fireEvent.click(within(dialog).getByRole("button", { name: "More" }))
	return within(dialog).getByRole("menu")
}

/** A More menu item by its label (its reason, if any, is its description). */
const menuItem = (dialog: HTMLElement, name: string | RegExp) =>
	within(openMore(dialog)).getByRole("menuitem", { name }) as HTMLButtonElement

const deleteItem = (dialog: HTMLElement) => menuItem(dialog, "Delete this version…")

/** What an unavailable menu item says about why. */
const reasonOf = (item: HTMLElement) =>
	document.getElementById(item.getAttribute("aria-describedby") ?? "")?.textContent ?? null

/** The usage block's cards: each holder's link, or the draft's card. */
const cards = (dialog: HTMLElement) =>
	[...within(dialog).getByTestId("version-usage").querySelectorAll("li")] as HTMLElement[]

const PNG = "data:image/png;base64,iVBORw0KGgo="

beforeEach(() => {
	installInMemoryLocalStorage()
	store = null
})
afterEach(cleanup)

describe("the data preview names who uses the version shown", () => {
	const visuals = [
		mkVisual("Alpha", { dataVersionIds: ["v1", "v2"], dataVersionId: "v1", thumbnail: PNG }),
		// Saved before lists: holds v1, the one unscoped version.
		mkVisual("Beta"),
		mkVisual("Gamma", { dataVersionIds: ["v3"] }),
		mkVisual("Gone", { dataVersionIds: ["v1"], deletedAt: 5 }),
	]

	it("a card per chart holding it — thumbnail and name, a link — with the trash and the other versions apart", () => {
		const dialog = mount({ visuals, versionId: "v1" })
		const usage = within(dialog).getByTestId("version-usage")
		expect(within(usage).getByRole("list", { name: "Used by" })).toBeTruthy()
		const [alpha, beta] = cards(dialog)
		// The one drawing it first; each card is the link that opens it.
		expect(alpha!.textContent).toBe("Alpha")
		expect(alpha!.querySelector("a")!.getAttribute("href")).toBe("/editor/Alpha")
		expect(alpha!.querySelector("img")!.getAttribute("src")).toBe(PNG)
		// No thumbnail yet: the placeholder, never a capture.
		expect(beta!.querySelector("a")!.getAttribute("href")).toBe("/editor/Beta")
		expect(beta!.querySelector("img")).toBeNull()
		expect(beta!.textContent).toBe("No previewBeta")
		// The name is the link's text in full (truncated by CSS only), and
		// nothing hangs a hover label on it.
		expect(within(usage).getByRole("link", { name: "Beta" })).toBeTruthy()
		expect(beta!.querySelector("[title]")).toBeNull()
		expect(usage.textContent).toContain("(and 1 in the Trash)")
		expect(usage.textContent).toContain("Other versions are used by Gamma.")
		expect(within(usage).getByText("Gamma").getAttribute("href")).toBe("/editor/Gamma")
		// Held, so it stays — and the menu says why, in plain text.
		const item = deleteItem(dialog)
		expect(item.getAttribute("aria-disabled")).toBe("true")
		expect(item.hasAttribute("title")).toBe(false)
		expect(reasonOf(item)).toBe("Held by 2 visualizations and 1 in the Trash.")
		fireEvent.click(item)
		expect(dialog.textContent).not.toContain("for good?")
	})

	it("says when nothing holds it", () => {
		const dialog = mount({ visuals, versionId: "v4" })
		expect(within(dialog).getByTestId("version-usage").textContent).toBe(
			"Not used by any visualization.Other versions are used by Alpha, Beta and Gamma."
		)
		const item = deleteItem(dialog)
		expect(item.getAttribute("aria-disabled")).toBeNull()
		expect(reasonOf(item)).toBeNull()
	})

	it("shows four cards, then +N more opens the rest in place", () => {
		const many = ["Eve", "Ann", "Dan", "Bob", "Cat", "Fay"].map((n) => mkVisual(n))
		const dialog = mount({ visuals: many, versionId: "v1" })
		expect(cards(dialog).map((c) => c.textContent?.replace("No preview", ""))).toEqual([
			"Ann",
			"Bob",
			"Cat",
			"Dan",
		])
		const more = within(dialog).getByRole("button", { name: "+2 more" })
		expect(more.getAttribute("aria-expanded")).toBe("false")
		fireEvent.click(more)
		expect(cards(dialog)).toHaveLength(6)
		const fewer = within(dialog).getByRole("button", { name: "Show fewer" })
		expect(fewer.getAttribute("aria-expanded")).toBe("true")
		fireEvent.click(fewer)
		expect(cards(dialog)).toHaveLength(4)
	})

	it("a version only the Trash holds says so, and stays", () => {
		const dialog = mount({
			visuals: [mkVisual("Gone", { dataVersionIds: ["v2"], deletedAt: 5 })],
			versionId: "v2",
		})
		expect(dialog.textContent).toContain(
			"Only a visualization in the Trash holds this version."
		)
		expect(cards(dialog)).toHaveLength(0)
		expect(reasonOf(deleteItem(dialog))).toBe("Held by 1 visualization in the Trash.")
	})

	it("the editor's unsaved draft holds what is on its list: a card with no link", () => {
		const dialog = mount({
			versionId: "v2",
			setup: (s) => {
				s.set(currentVisualIdAtom, null)
				s.set(currentDatasetIdAtom, "ds")
				s.set(currentDataVersionIdsAtom, ["v2"])
			},
		})
		const [draft] = cards(dialog)
		expect(draft!.textContent).toBe("No previewAn unsaved visualization in the editor")
		expect(draft!.querySelector("a")).toBeNull()
		expect(reasonOf(deleteItem(dialog))).toBe(
			"Held by the unsaved visualization in the editor."
		)
	})

	it("the draft of a deleted visual, left in the editor, holds nothing", () => {
		const dialog = mount({
			versionId: "v2",
			setup: (s) => {
				s.set(currentVisualIdAtom, "vs-purged")
				s.set(currentDatasetIdAtom, "ds")
				s.set(currentDataVersionIdsAtom, ["v2"])
			},
		})
		expect(cards(dialog)).toHaveLength(0)
		expect(dialog.textContent).not.toContain("unsaved visualization")
		expect(deleteItem(dialog).getAttribute("aria-disabled")).toBeNull()
	})

	it("a published copy pinned to it keeps it", () => {
		const dialog = mount({
			versionId: "v4",
			setup: (s) => s.set(embedInstancesAtom, { p: published("p", "v4") }),
		})
		expect(reasonOf(deleteItem(dialog))).toBe("A published copy is pinned to it.")
	})

	it("offers no version delete for a data set's only version", () => {
		const dialog = mount({ data: dataset([version("v1")]) })
		const menu = openMore(dialog)
		expect(within(menu).queryByRole("menuitem", { name: /Delete/ })).toBeNull()
		expect(within(menu).getByRole("menuitem", { name: "Move data set to trash" })).toBeTruthy()
		expect(dialog.textContent).toContain("Not used by any visualization.")
	})
})

describe("deleting stored versions", () => {
	it("asks from the menu, under the header, then deletes the version shown and moves the latest", async () => {
		const dialog = mount({
			visuals: [mkVisual("Alpha", { dataVersionIds: ["v1", "v2", "v3"] })],
			versionId: "v4",
		})
		fireEvent.click(deleteItem(dialog))
		// The menu closes; the question sits in the panel, focus on Cancel.
		expect(within(dialog).queryByRole("menu")).toBeNull()
		const question = within(dialog)
			.getByText(/Delete this version for good\?/)
			.closest(".vc-notice-warning") as HTMLElement
		expect(question.textContent).toContain(
			"Delete this version for good? No visualization holds it. This can't be undone."
		)
		expect(document.activeElement).toBe(
			within(question).getByRole("button", { name: "Cancel" })
		)
		// Nothing goes until it is confirmed.
		expect(store!.get(loadedDatasetsAtom).ds.versions).toHaveLength(4)
		fireEvent.click(within(question).getByRole("button", { name: "Delete version" }))
		await waitFor(() =>
			expect(store!.get(loadedDatasetsAtom).ds.versions.map((v) => v.id)).toEqual([
				"v1",
				"v2",
				"v3",
			])
		)
		expect(store!.get(loadedDatasetsAtom).ds.latestVersionId).toBe("v3")
		expect(await within(dialog).findByText("Deleted 1 version.")).toBeTruthy()
		// The preview falls back to the (new) latest.
		expect((within(dialog).getByLabelText("Version") as HTMLSelectElement).value).toBe(
			"v3"
		)
	})

	it("Cancel deletes nothing", () => {
		const dialog = mount({ versionId: "v4", visuals: [mkVisual("Alpha")] })
		fireEvent.click(deleteItem(dialog))
		fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
		expect(dialog.textContent).not.toContain("for good?")
		expect(store!.get(loadedDatasetsAtom).ds.versions).toHaveLength(4)
	})

	it("warns that versions made from it lose their source", () => {
		const dialog = mount({
			visuals: [mkVisual("Alpha", { dataVersionIds: ["v1", "v3"] })],
			versionId: "v2",
		})
		fireEvent.click(deleteItem(dialog))
		expect(dialog.textContent).toContain(
			"This can't be undone. A version made from it (v3) loses its source."
		)
	})

	it("deletes every version nothing holds at once", async () => {
		const dialog = mount({
			visuals: [mkVisual("Alpha", { dataVersionIds: ["v1", "v3"] })],
			versionId: "v1",
		})
		fireEvent.click(menuItem(dialog, "Delete unused versions (2)…"))
		expect(dialog.textContent).toContain(
			"Delete 2 versions for good? No visualization holds them. This can't be undone. A version made from them (v3) loses its source."
		)
		fireEvent.click(within(dialog).getByRole("button", { name: "Delete 2 versions" }))
		await waitFor(() =>
			expect(store!.get(loadedDatasetsAtom).ds.versions.map((v) => v.id)).toEqual([
				"v1",
				"v3",
			])
		)
		expect(store!.get(loadedDatasetsAtom).ds.latestVersionId).toBe("v3")
	})

	it("with every version in use, the bulk item stays and says why", () => {
		const dialog = mount({
			visuals: [mkVisual("Alpha", { dataVersionIds: ["v1", "v2", "v3", "v4"] })],
			versionId: "v1",
		})
		const item = menuItem(dialog, "Delete unused versions…")
		expect(item.getAttribute("aria-disabled")).toBe("true")
		expect(reasonOf(item)).toBe("Every version is in use.")
	})

	it("always keeps one version", async () => {
		const dialog = mount({ versionId: "v1" })
		fireEvent.click(menuItem(dialog, "Delete all but the latest…"))
		expect(dialog.textContent).toContain(
			"Delete 3 versions for good? No visualization holds them. This can't be undone. The latest version stays."
		)
		fireEvent.click(within(dialog).getByRole("button", { name: "Delete 3 versions" }))
		await waitFor(() =>
			expect(store!.get(loadedDatasetsAtom).ds.versions.map((v) => v.id)).toEqual([
				"v4",
			])
		)
		// One version left: nothing more to delete.
		expect(
			within(openMore(dialog)).queryByRole("menuitem", { name: /Delete/ })
		).toBeNull()
	})

	it("a version taken up while the question is open is no longer asked about", () => {
		const dialog = mount({ visuals: [mkVisual("Alpha")], versionId: "v4" })
		fireEvent.click(deleteItem(dialog))
		expect(dialog.textContent).toContain("for good?")
		act(() => {
			void store!.set(visualsAtom, [
				mkVisual("Alpha"),
				mkVisual("Late", { dataVersionIds: ["v4"] }),
			])
		})
		expect(dialog.textContent).not.toContain("for good?")
		expect(deleteItem(dialog).getAttribute("aria-disabled")).toBe("true")
	})

	it("checks every guard again when it runs", async () => {
		const save = vi.spyOn(getStorageAdapter(), "saveDatasets")
		const { result } = renderHook(() => useDeleteDatasetVersions(), {
			wrapper: ({ children }) => (
				<TestProvider
					initializeState={(s) => {
						store = s
						s.set(visualsAtom, [mkVisual("Late", { dataVersionIds: ["v1", "v4"] })])
						s.set(loadedDatasetsAtom, { ds: dataset() })
						s.set(embedInstancesAtom, { p: published("p", "v2") })
					}}
				>
					{children}
				</TestProvider>
			),
		})
		let deleted: DeleteVersionsResult | null = null
		await act(async () => {
			deleted = await result.current("ds", ["v1", "v2", "v3", "v4"])
		})
		// v1 and v4 are held, v2 is pinned: only v3 goes.
		expect(deleted).toEqual({ outcome: "deleted", ids: ["v3"] })
		expect(store!.get(loadedDatasetsAtom).ds.versions.map((v) => v.id)).toEqual([
			"v1",
			"v2",
			"v4",
		])
		// Handed to the storage layer without it: that save is what deletes
		// the version's stored rows (IndexedDB key / server DELETE — see
		// storage.datasets.test.ts and httpAdapter.test.ts).
		const saved = save.mock.calls.at(-1)![0] as Record<string, Dataset>
		expect(saved.ds!.versions.map((v) => v.id)).toEqual(["v1", "v2", "v4"])
		save.mockRestore()
	})

	it("says so when the store refuses because something uses a version now", async () => {
		const dialog = mount({ visuals: [mkVisual("Alpha")], versionId: "v4" })
		// A chart this tab never loaded (another person's, saved since) uses
		// it: the store knows, the panel cannot.
		const save = vi
			.spyOn(getStorageAdapter(), "saveDatasets")
			.mockRejectedValueOnce(new DatasetInUseError())
		fireEvent.click(deleteItem(dialog))
		fireEvent.click(within(dialog).getByRole("button", { name: "Delete version" }))
		const warning = await within(dialog).findByText(
			"Nothing was deleted: a visualization or a published copy started using this version. Reload the page to see what uses it."
		)
		expect(warning.classList.contains("vc-notice-warning")).toBe(true)
		expect(document.activeElement).toBe(warning)
		expect(within(dialog).queryByText(/^Deleted/)).toBeNull()
		save.mockRestore()
	})

	it("says so when the server could not check what uses a version, and what to do", async () => {
		const dialog = mount({ visuals: [mkVisual("Alpha")], versionId: "v4" })
		// The data set's list of versions is not stored, and a chart with no
		// list of its own is on it: nothing is known to use the version, but
		// the store cannot check.
		const save = vi
			.spyOn(getStorageAdapter(), "saveDatasets")
			.mockRejectedValueOnce(new DatasetUncheckedError(undefined, ["v4"]))
		fireEvent.click(deleteItem(dialog))
		fireEvent.click(within(dialog).getByRole("button", { name: "Delete version" }))
		const warning = await within(dialog).findByText(
			"Nothing was deleted: the server could not check what uses this data set's versions right now. Reload the page and try again."
		)
		expect(warning.classList.contains("vc-notice-warning")).toBe(true)
		expect(within(dialog).queryByText(/started using/)).toBeNull()
		save.mockRestore()
	})

	it("points to the page's Try again when the delete could not be saved", async () => {
		const dialog = mount({
			visuals: [mkVisual("Alpha", { dataVersionIds: ["v1", "v3"] })],
			versionId: "v1",
		})
		const save = vi
			.spyOn(getStorageAdapter(), "saveDatasets")
			.mockRejectedValueOnce(new Error("offline"))
		fireEvent.click(menuItem(dialog, "Delete unused versions (2)…"))
		fireEvent.click(within(dialog).getByRole("button", { name: "Delete 2 versions" }))
		const error = await within(dialog).findByText(
			"The delete was not saved. Use Try again at the top of the page."
		)
		expect(error.classList.contains("vc-notice-error")).toBe(true)
		save.mockRestore()
	})

	it("says so when someone else deleted the data set meanwhile, not to try again", async () => {
		const dialog = mount({
			visuals: [mkVisual("Alpha", { dataVersionIds: ["v1", "v3"] })],
			versionId: "v1",
		})
		const save = vi
			.spyOn(getStorageAdapter(), "saveDatasets")
			.mockRejectedValueOnce(new DatasetGoneError("ds"))
		fireEvent.click(menuItem(dialog, "Delete unused versions (2)…"))
		fireEvent.click(within(dialog).getByRole("button", { name: "Delete 2 versions" }))
		await within(dialog).findByText(
			"Nothing was deleted here: someone else deleted this data set."
		)
		expect(within(dialog).queryByText(/Use Try again/)).toBeNull()
		save.mockRestore()
	})

	it("names more than one version in the refusal", () => {
		expect(inUseText(2)).toBe(
			"Nothing was deleted: a visualization or a published copy started using one of these versions. Reload the page to see what uses it."
		)
	})
})

describe("the rail", () => {
	it("marks the versions no visualization holds", () => {
		render(
			<TestProvider
				initializeState={(s) => {
					s.set(visualsAtom, [mkVisual("Alpha", { dataVersionIds: ["v1", "v3"] })])
					s.set(loadedDatasetsAtom, { ds: dataset() })
				}}
			>
				<DataFolderTree
					selectedFolderId={null}
					onSelect={() => {}}
					onOpenDataset={() => {}}
					openDatasetId={null}
				/>
			</TestProvider>
		)
		const rows = [
			...screen.getByTestId("data-folder-tree").querySelectorAll("[data-version-row]"),
		]
		expect(rows.map((r) => r.textContent)).toEqual([
			"v1 · v1.csv",
			"v2 · v2.csv · unused",
			"v3 · edited by hand",
			"v4 · v4.csv · unused",
		])
		const v2 = rows[1]!.querySelector("button")!
		expect(v2.className).toContain("vc-faint")
		expect(rows[0]!.querySelector("button")!.className).toContain("vc-muted")
	})

	it("names a version copied from another data set, as the version badge does", () => {
		const budget = buildDataset({
			id: "ds-budget",
			name: "budget",
			fields: dataset().fields,
			versions: [version("b1")],
		})
		render(
			<TestProvider
				initializeState={(s) => {
					s.set(visualsAtom, [mkVisual("Alpha", { dataVersionIds: ["v1", "v2"] })])
					s.set(loadedDatasetsAtom, {
						ds: dataset([
							version("v1"),
							version("v2", {
								filename: "b1.csv",
								scoped: true,
								importedFrom: { datasetId: "ds-budget", versionId: "b1" },
							}),
						]),
						"ds-budget": budget,
					})
				}}
			>
				<DataFolderTree
					selectedFolderId={null}
					onSelect={() => {}}
					onOpenDataset={() => {}}
					openDatasetId={null}
				/>
			</TestProvider>
		)
		const rows = [
			...screen.getByTestId("data-folder-tree").querySelectorAll("[data-version-row]"),
		]
		expect(rows.map((r) => r.textContent)).toEqual(["v1 · v1.csv", "v2 · from “budget”"])
		// The rail's own look: a row that opens is bold purple.
		const header = screen.getByRole("button", { name: "sales" })
		expect(header.className).toContain("font-bold")
	})
})
