import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildDataset } from "../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider } from "../../../testSupport/TestProvider"
import type { Dataset, DatasetVersion } from "../../chartBuilder/lib/types"
import { dataFoldersAtom, loadedDatasetsAtom } from "../../chartBuilder/store/atoms"
import { trashDatasets } from "../lib/dataTrash"
import { validateSearch, type LibrarySearch } from "../routes"
import { DataLibrary } from "./DataLibrary"

/** The Data tab keeps the open data set (and the version shown) in the URL
 *  (`?open=`, `?version=`), so the browser's Back from a visual opened out
 *  of the window comes back to it. */

const router = vi.hoisted(() => ({
	search: {} as Record<string, unknown>,
	navigate: vi.fn(),
}))
vi.mock("@tanstack/react-router", () => ({
	useSearch: () => router.search,
	useNavigate: () => router.navigate,
	Link: ({ children }: React.PropsWithChildren) => <>{children}</>,
}))
// routes.tsx builds a real route off the app's root; only its search
// validator is under test here, so stand the router and page in.
vi.mock("../../../routes/router", () => ({
	rootRoute: {},
	createRoute: (opts: unknown) => opts,
}))
vi.mock("./LibraryPage", () => ({ LibraryPage: () => null }))
vi.mock("../../chartBuilder/components/drawer/EditDataModal", () => ({
	EditDataBody: () => <div role="grid" />,
}))

const version = (id: string): DatasetVersion => ({
	id,
	filename: `${id}.csv`,
	rows: [{ city: id, sales: "1" }],
	createdAt: Number(id.replace(/\D/g, "")) || 1,
})

const FIELDS = [
	{ name: "city", inferredType: "categorical" as const },
	{ name: "sales", inferredType: "quantitative" as const },
]

const sales = (): Dataset =>
	buildDataset({
		id: "ds",
		name: "sales",
		fields: FIELDS,
		versions: [version("v1"), version("v2")],
	})

/** A copy of `sales`: its window carries a "Made from sales" link. */
const copy = (): Dataset => ({
	...buildDataset({
		id: "ds-copy",
		name: "sales (edited)",
		fields: FIELDS,
		versions: [version("c1")],
		createdAt: 5,
	}),
	derivedFrom: { datasetId: "ds", versionId: "v1" },
})

const mount = (search: LibrarySearch, { trashed = false } = {}) => {
	router.search = search
	render(
		<TestProvider
			initializeState={(s) => {
				s.set(loadedDatasetsAtom, { ds: sales(), "ds-copy": copy() })
				if (trashed) s.set(dataFoldersAtom, trashDatasets([], ["ds"]))
			}}
		>
			<DataLibrary />
		</TestProvider>
	)
}

type NavigateArg = {
	search: (prev: LibrarySearch) => LibrarySearch
	replace?: boolean
}
const lastNavigate = (): NavigateArg =>
	router.navigate.mock.calls.at(-1)![0] as NavigateArg

beforeEach(() => {
	installInMemoryLocalStorage()
	router.navigate.mockReset()
})
afterEach(cleanup)

describe("the Data tab's open data set lives in the URL", () => {
	it("?open= opens the window on that data set, at its latest version", () => {
		mount({ kind: "data", open: "ds" })
		const dialog = screen.getByRole("dialog", { name: "sales" })
		const picker = within(dialog).getByLabelText("Version") as HTMLSelectElement
		expect(picker.value).toBe("v2")
		expect(router.navigate).not.toHaveBeenCalled()
	})

	it("?version= opens it on that version", () => {
		mount({ kind: "data", open: "ds", version: "v1" })
		const dialog = screen.getByRole("dialog", { name: "sales" })
		const picker = within(dialog).getByLabelText("Version") as HTMLSelectElement
		expect(picker.value).toBe("v1")
	})

	it("an unknown id shows the plain Data tab and is dropped from the URL", async () => {
		mount({ kind: "data", open: "nope", version: "v1" })
		expect(screen.queryByRole("dialog")).toBeNull()
		expect(screen.getByTestId("data-table")).toBeTruthy()
		await waitFor(() => expect(router.navigate).toHaveBeenCalled())
		const arg = lastNavigate()
		expect(arg.replace).toBe(true)
		expect(arg.search({ kind: "data", open: "nope", version: "v1" })).toEqual({
			kind: "data",
		})
	})

	it("a data set in the Data trash doesn't open", async () => {
		mount({ kind: "data", open: "ds" }, { trashed: true })
		expect(screen.queryByRole("dialog")).toBeNull()
		await waitFor(() => expect(router.navigate).toHaveBeenCalled())
		expect(lastNavigate().search({ kind: "data", open: "ds" })).toEqual({
			kind: "data",
		})
	})

	it("clicking a row writes ?open=, replacing the entry", () => {
		mount({ kind: "data" })
		expect(screen.queryByRole("dialog")).toBeNull()
		fireEvent.click(
			within(screen.getByTestId("data-table")).getByRole("button", { name: "sales" })
		)
		const arg = lastNavigate()
		expect(arg.replace).toBe(true)
		expect(arg.search({ kind: "data", q: "sa" })).toEqual({
			kind: "data",
			q: "sa",
			open: "ds",
		})
	})

	it("picking a version writes ?version=, replacing the entry", () => {
		mount({ kind: "data", open: "ds" })
		const dialog = screen.getByRole("dialog", { name: "sales" })
		fireEvent.change(within(dialog).getByLabelText("Version"), {
			target: { value: "v1" },
		})
		const arg = lastNavigate()
		expect(arg.replace).toBe(true)
		expect(arg.search({ kind: "data", open: "ds" })).toEqual({
			kind: "data",
			open: "ds",
			version: "v1",
		})
	})

	it("following Made from ADDS an entry, so Back returns to the data set it came from", () => {
		mount({ kind: "data", open: "ds-copy", version: "c1" })
		const dialog = screen.getByRole("dialog", { name: "sales (edited)" })
		fireEvent.click(within(dialog).getByRole("button", { name: "sales" }))
		const arg = lastNavigate()
		// A push: the entry left behind still names the copy and its version.
		expect(arg.replace).toBe(false)
		expect(arg.search({ kind: "data", open: "ds-copy", version: "c1" })).toEqual({
			kind: "data",
			open: "ds",
		})
	})

	it("closing the window clears both params, replacing the entry", () => {
		mount({ kind: "data", open: "ds", version: "v1" })
		const dialog = screen.getByRole("dialog", { name: "sales" })
		fireEvent.click(within(dialog).getByRole("button", { name: "Close" }))
		const arg = lastNavigate()
		expect(arg.replace).toBe(true)
		expect(arg.search({ kind: "data", open: "ds", version: "v1" })).toEqual({
			kind: "data",
		})
	})
})

/** Arriving on an open data set (Back, a reload, a link, "Made from")
 *  brings its row into view in the rail; picking one here doesn't. */
describe("the rail follows the open data set only on arrival", () => {
	const scrolled = vi.fn<(this: Element) => void>()
	beforeEach(() => {
		scrolled.mockClear()
		Element.prototype.scrollIntoView = function (this: Element) {
			scrolled.call(this)
		}
	})
	const railRow = (id: string) =>
		screen.getByTestId("data-folder-tree").querySelector(`[data-dataset-row="${id}"]`)
	/** In the unfiled block only a row's name opens the data set. */
	const clickRail = (id: string) =>
		fireEvent.click([...railRow(id)!.querySelectorAll("button")].at(-1)!)
	/** The URL catching up with a navigate: the router is mocked, so render
	 *  again with the search the last navigate asked for. */
	const follow = (view: ReturnType<typeof render>, from: LibrarySearch) => {
		router.search = lastNavigate().search(from)
		view.rerender(tree())
	}
	const tree = () => (
		<TestProvider
			initializeState={(s) => {
				s.set(loadedDatasetsAtom, { ds: sales(), "ds-copy": copy() })
			}}
		>
			<DataLibrary />
		</TestProvider>
	)
	const arrive = (search: LibrarySearch) => {
		router.search = search
		return render(tree())
	}

	it("arriving with ?open= shows its row", () => {
		arrive({ kind: "data", open: "ds" })
		expect(scrolled.mock.contexts).toEqual([railRow("ds")])
	})

	it("a click on a row of the list moves nothing", () => {
		const view = arrive({ kind: "data" })
		fireEvent.click(
			within(screen.getByTestId("data-table")).getByRole("button", { name: "sales" })
		)
		follow(view, { kind: "data" })
		expect(screen.getByRole("dialog", { name: "sales" })).toBeTruthy()
		expect(scrolled).not.toHaveBeenCalled()
	})

	it("a click on a row of the rail moves nothing, nor does picking a version", () => {
		const view = arrive({ kind: "data" })
		clickRail("ds")
		follow(view, { kind: "data" })
		fireEvent.change(
			within(screen.getByRole("dialog", { name: "sales" })).getByLabelText("Version"),
			{ target: { value: "v1" } }
		)
		follow(view, { kind: "data", open: "ds" })
		expect(router.search).toEqual({ kind: "data", open: "ds", version: "v1" })
		expect(scrolled).not.toHaveBeenCalled()
	})

	it("following Made from shows the row of the data set it leads to", () => {
		const view = arrive({ kind: "data" })
		clickRail("ds-copy")
		follow(view, { kind: "data" })
		expect(scrolled).not.toHaveBeenCalled()
		const dialog = screen.getByRole("dialog", { name: "sales (edited)" })
		fireEvent.click(within(dialog).getByRole("button", { name: "sales" }))
		follow(view, { kind: "data", open: "ds-copy" })
		expect(scrolled.mock.contexts).toEqual([railRow("ds")])
	})
})

describe("the library route's search", () => {
	it("keeps open and version on the Data tab only", () => {
		expect(validateSearch({ kind: "data", open: "ds", version: "v1" })).toEqual({
			kind: "data",
			open: "ds",
			version: "v1",
		})
		expect(validateSearch({ open: "ds", version: "v1" })).toEqual({})
		expect(validateSearch({ kind: "data", version: "v1" })).toEqual({ kind: "data" })
		expect(validateSearch({ kind: "data", open: 3 })).toEqual({ kind: "data" })
	})
})
