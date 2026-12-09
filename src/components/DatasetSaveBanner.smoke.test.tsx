import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { buildDataset } from "../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../testSupport/localStorageShim"
import {
	startRealDatasetServer,
	type RealDatasetServer,
} from "../testSupport/realDatasetServer"
import { TestProvider, type TestStore } from "../testSupport/TestProvider"
import { localStorageAdapter } from "../contexts/chartBuilder/lib/storage/adapter"
import { createHttpStorageAdapter } from "../contexts/chartBuilder/lib/storage/httpAdapter"
import { setStorageAdapter } from "../contexts/chartBuilder/lib/storage/registry"
import type { Dataset, DatasetVersion } from "../contexts/chartBuilder/lib/types"
import {
	datasetSaveProblemsAtom,
	loadedDatasetsAtom,
	mutateDatasetBodyAtom,
	type DatasetSaveProblem,
} from "../contexts/chartBuilder/store/atoms"
import { DatasetSaveBanner, datasetSaveBannerText } from "./DatasetSaveBanner"
import { staleBuildText } from "./StaleBuildBanner"

const version = (id: string): DatasetVersion => ({
	id,
	filename: `${id}.csv`,
	rows: [{ a: id }],
	createdAt: 0,
	scoped: true,
})

const dataset = (id: string, name: string): Dataset =>
	buildDataset({ id, name, fields: [], versions: [version("v1")] })

let store: TestStore | null = null
let server: RealDatasetServer | null = null

const mount = (setup?: (s: TestStore) => void) =>
	render(
		<TestProvider
			initializeState={(s) => {
				store = s
				setup?.(s)
			}}
		>
			<DatasetSaveBanner />
		</TestProvider>
	)

afterEach(async () => {
	cleanup()
	store = null
	setStorageAdapter(localStorageAdapter)
	await server?.close()
	server = null
})

describe("DatasetSaveBanner", () => {
	it("stays out of the way while every change to the data is saved", () => {
		installInMemoryLocalStorage()
		mount()
		expect(screen.queryByRole("alert")).toBeNull()
	})

	it("names the data set, says why the change was not saved, and what a reload costs", () => {
		installInMemoryLocalStorage()
		mount((s) => {
			void s.set(loadedDatasetsAtom, { a: dataset("a", "Sales") })
			s.set(datasetSaveProblemsAtom, { a: { kind: "conflict" } })
		})
		expect(screen.getByRole("alert").textContent).toContain(
			"Your last change to the data set “Sales” was not saved because someone else was saving it at the same time. It will be lost if you reload the page."
		)
		expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy()
		act(() => store!.set(datasetSaveProblemsAtom, {}))
		expect(screen.queryByRole("alert")).toBeNull()
	})

	it("one sentence per reason, every data set named", () => {
		const names: Record<string, string> = { a: "Sales", b: "Costs", c: "Staff" }
		const problems: Record<string, DatasetSaveProblem> = {
			a: { kind: "error", reason: "unreachable" },
			b: { kind: "conflict" },
			c: { kind: "error", reason: "unreachable" },
		}
		expect(datasetSaveBannerText(problems, (id) => names[id])).toBe(
			"Your last change to the data set “Costs” was not saved because someone else was saving it at the same time. " +
				"Your last changes to the data sets “Sales” and “Staff” were not saved because the server could not be reached. " +
				"They will be lost if you reload the page."
		)
		// A data set this tab cannot name is counted instead.
		expect(
			datasetSaveBannerText({ x: { kind: "error", reason: "unreachable" } }, () => undefined)
		).toBe(
			"Your last change to a data set was not saved because the server could not be reached. It will be lost if you reload the page."
		)
	})

	it("says what it can tell about why, and claims no reason it cannot", () => {
		const name = () => "Sales"
		expect(datasetSaveBannerText({ a: { kind: "error", reason: "refused" } }, name)).toBe(
			"Your last change to the data set “Sales” was not saved because the server refused it. It will be lost if you reload the page."
		)
		expect(datasetSaveBannerText({ a: { kind: "error", reason: "unknown" } }, name)).toBe(
			"Your last change to the data set “Sales” could not be saved. It will be lost if you reload the page."
		)
		// Refused because this tab's build is behind: the reload banner says
		// that, so this one says nothing.
		expect(datasetSaveBannerText({ a: { kind: "error", reason: "stale" } }, name)).toBe("")
	})

	it("says a reload loses a change only when the change is not stored", () => {
		const names: Record<string, string> = { a: "Sales", b: "Costs" }
		// The body landed, the rows or metadata did not: the change is stored.
		expect(
			datasetSaveBannerText(
				{ a: { kind: "error", reason: "unreachable", bodyStored: true } },
				(id) => names[id]
			)
		).toBe(
			"Your last change to the data set “Sales” was saved, but saving did not finish because the server could not be reached."
		)
		expect(
			datasetSaveBannerText(
				{
					a: { kind: "error", reason: "unreachable", bodyStored: true },
					b: { kind: "conflict" },
				},
				(id) => names[id]
			)
		).toBe(
			"Your last change to the data set “Costs” was not saved because someone else was saving it at the same time. " +
				"Your last change to the data set “Sales” was saved, but saving did not finish because the server could not be reached. " +
				"Your change to the data set “Costs” will be lost if you reload the page."
		)
	})

	it("says when someone else deleted the data set, offers only Dismiss, and goes when dismissed", () => {
		installInMemoryLocalStorage()
		mount((s) => {
			s.set(datasetSaveProblemsAtom, { a: { kind: "deleted", name: "Sales" } })
		})
		expect(screen.getByRole("alert").textContent).toContain(
			"The data set “Sales” was deleted by someone else, so your last change to it was not saved."
		)
		expect(screen.getByRole("alert").textContent).not.toContain("reload")
		expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
		fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
		expect(screen.queryByRole("alert")).toBeNull()
	})

	it("leaves a save refused as this tab being out of date to the reload banner, which names it", () => {
		installInMemoryLocalStorage()
		mount((s) => {
			void s.set(loadedDatasetsAtom, { a: dataset("a", "Sales") })
			s.set(datasetSaveProblemsAtom, { a: { kind: "error", reason: "stale" } })
		})
		expect(screen.queryByRole("alert")).toBeNull()
		expect(staleBuildText(["Sales"])).toBe(
			"A newer version of this app has been deployed, so this tab can no longer save. " +
				"Reload to keep working — your unsaved changes are kept, except your last change to the data set “Sales”: make it again after reloading."
		)
		expect(staleBuildText([])).toContain("your unsaved changes are kept.")
	})

	it("Try again saves the change once the server answers, and the banner goes", async () => {
		installInMemoryLocalStorage()
		server = await startRealDatasetServer()
		await createHttpStorageAdapter().saveDatasets({ ds: dataset("ds", "Sales") })
		setStorageAdapter(createHttpStorageAdapter())
		mount()

		// The server cannot be reached for writes: the change stays in memory only.
		let down = true
		server.hooks.before = (method) => {
			if (down && method !== "GET") throw new TypeError("Failed to fetch")
		}
		await act(async () => {
			await store!
				.set(
					mutateDatasetBodyAtom,
					"ds",
					(d) => ({ ...d, versions: [...d.versions, version("v2")], latestVersionId: "v2" }),
					{ stored: true }
				)
				.catch(() => undefined)
		})
		const alert = await screen.findByRole("alert")
		expect(alert.textContent).toContain(
			"Your last change to the data set “Sales” was not saved because the server could not be reached."
		)

		// Still down: the attempt fails and the banner stays.
		fireEvent.click(screen.getByRole("button", { name: "Try again" }))
		expect((screen.getByRole("button", { name: "Saving…" }) as HTMLButtonElement).disabled).toBe(
			true
		)
		await screen.findByRole("button", { name: "Try again" })
		expect(screen.getByRole("alert")).toBeTruthy()

		// Back up: the change is saved and the banner goes.
		down = false
		fireEvent.click(screen.getByRole("button", { name: "Try again" }))
		await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
		expect((await server.body("ds"))?.versions.map((v) => v.id)).toEqual(["v1", "v2"])
	})
})
