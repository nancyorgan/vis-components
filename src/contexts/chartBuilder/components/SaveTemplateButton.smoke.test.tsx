import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { SYSTEM_LIGHT_THEME } from "../lib/systemThemes"
import { labelsFromTheme } from "../lib/themeConfig"
import { emptyEncodings, type Visual } from "../lib/types"
import {
	currentDatasetIdAtom,
	currentTemplateIdAtom,
	currentVisualIdAtom,
	visualsAtom,
} from "../store/atoms"
import { SaveTemplateButton } from "./SaveTemplateButton"

/** The Save menu's two template actions: "Save as new template" (the
 *  dialog, its name guard, the hook args) and "Save changes to this
 *  template" (offered only for a live template with data attached; opens
 *  the update dialog). The menu items themselves are EditorActions'. */

const saveTemplate = vi.fn<(args: unknown) => Promise<string>>()
vi.mock("../store/useSaveTemplate", () => ({
	useSaveTemplate: () => saveTemplate,
}))
// The update dialog's diff is its own test; here it just needs one section
// so the push button exists.
vi.mock("../store/useTemplateDiff", () => ({
	useTemplateDiff: () => () => ({
		diff: {
			mapping: {},
			sections: [{ id: "legend", label: "Legend", changes: ["Position"], formats: [] }],
		},
		changedSinceStart: false,
	}),
}))

const row = (id: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name: id,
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
	...over,
})

const VISUAL = row("dv-1", { name: "Sales" })
const TEMPLATE = row("tpl-1", {
	name: "Quarterly",
	template: { sourceFields: [], formatMemory: {} },
})

const NEW = "Save as new template"
const CHANGES = "Save changes to this template"

const renderButton = (
	visuals: Visual[],
	templateId: string | null = null,
	{ visualId = "dv-1" as string | null, datasetId = "ds-1" as string | null } = {}
) =>
	render(
		<TestProvider
			initializeState={(store: TestStore) => {
				store.set(visualsAtom, visuals)
				store.set(currentVisualIdAtom, visualId)
				store.set(currentDatasetIdAtom, datasetId)
				store.set(currentTemplateIdAtom, templateId)
			}}
		>
			<SaveTemplateButton
				visualId="dv-1"
				trigger={({ openNew, openUpdate }) => (
					<>
						<button type="button" onClick={openNew}>
							{NEW}
						</button>
						{openUpdate && (
							<button type="button" onClick={openUpdate}>
								{CHANGES}
							</button>
						)}
					</>
				)}
			/>
		</TestProvider>
	)

beforeEach(() => {
	installInMemoryLocalStorage()
	saveTemplate.mockReset()
	saveTemplate.mockResolvedValue("tpl-new")
})
afterEach(cleanup)

describe("Save menu template actions", () => {
	it("opens the dialog prefilled from the visual's name", () => {
		renderButton([VISUAL])
		fireEvent.click(screen.getByRole("button", { name: NEW }))
		expect(screen.getByRole("dialog").textContent).toContain("Save as new template")
		expect((screen.getByLabelText("Template name") as HTMLInputElement).value).toBe(
			"Sales template"
		)
		expect(screen.queryByRole("button", { name: /Update template/ })).toBeNull()
	})

	it("saves a new template with the name and folder, then confirms", async () => {
		renderButton([VISUAL])
		fireEvent.click(screen.getByRole("button", { name: NEW }))
		fireEvent.change(screen.getByLabelText("Template name"), {
			target: { value: "  My template " },
		})
		fireEvent.click(screen.getByRole("button", { name: "Save template" }))
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
		expect(saveTemplate).toHaveBeenCalledWith({
			kind: "new",
			name: "My template",
			folderId: null,
		})
		expect(screen.getByRole("status").textContent).toBe("Saved as template")
	})

	it("blocks a name another visual already has", () => {
		renderButton([VISUAL])
		fireEvent.click(screen.getByRole("button", { name: NEW }))
		fireEvent.change(screen.getByLabelText("Template name"), {
			target: { value: "sales" },
		})
		const save = screen.getByRole("button", { name: "Save template" })
		expect((save as HTMLButtonElement).disabled).toBe(true)
	})

	it("saves a NEW template even when the visual is tied to one, with no update action in the dialog", async () => {
		renderButton([VISUAL, TEMPLATE], "tpl-1")
		fireEvent.click(screen.getByRole("button", { name: NEW }))
		expect(screen.queryByRole("button", { name: /Update template/ })).toBeNull()
		fireEvent.click(screen.getByRole("button", { name: "Save template" }))
		await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1))
		expect(saveTemplate).toHaveBeenCalledWith({
			kind: "new",
			name: "Sales template",
			folderId: null,
		})
	})

	it("offers Save changes only for a live template, opening the update dialog", async () => {
		renderButton([VISUAL, TEMPLATE], "tpl-1")
		fireEvent.click(screen.getByRole("button", { name: CHANGES }))
		// Straight to the section picker; no name dialog.
		expect(screen.queryByLabelText("Template name")).toBeNull()
		expect(screen.getByRole("dialog").textContent).toContain('Update template "Quarterly"')
		expect(screen.getByRole("checkbox", { name: "Legend" })).toBeTruthy()
		fireEvent.click(screen.getByRole("button", { name: "Update template" }))
		await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(1))
		expect(saveTemplate.mock.calls[0][0]).toMatchObject({
			kind: "update",
			templateId: "tpl-1",
		})
		await waitFor(() =>
			expect(screen.getByRole("status").textContent).toBe("Template updated")
		)
	})

	it("has no Save changes without a template, for a trashed one, or before the draft has data", () => {
		renderButton([VISUAL])
		expect(screen.queryByRole("button", { name: CHANGES })).toBeNull()
		cleanup()
		renderButton([VISUAL, { ...TEMPLATE, deletedAt: 5 }], "tpl-1")
		expect(screen.queryByRole("button", { name: CHANGES })).toBeNull()
		cleanup()
		// A row that is no longer a template.
		renderButton([VISUAL, { ...TEMPLATE, template: undefined }], "tpl-1")
		expect(screen.queryByRole("button", { name: CHANGES })).toBeNull()
		cleanup()
		// Started from the template, no data set yet (template pending).
		renderButton([TEMPLATE], "tpl-1", { visualId: null, datasetId: null })
		expect(screen.queryByRole("button", { name: CHANGES })).toBeNull()
	})

	it("shows a failed update in the dialog and keeps it open", async () => {
		saveTemplate.mockRejectedValue(new Error("That template no longer exists."))
		renderButton([VISUAL, TEMPLATE], "tpl-1")
		fireEvent.click(screen.getByRole("button", { name: CHANGES }))
		fireEvent.click(screen.getByRole("button", { name: "Update template" }))
		await waitFor(() =>
			expect(screen.getByRole("alert").textContent).toBe(
				"That template no longer exists."
			)
		)
		expect(screen.getByRole("dialog")).toBeTruthy()
	})
})
