import { act, cleanup, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installInMemoryLocalStorage } from "../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../testSupport/TestProvider"
import { EMPTY_CHANNEL_CONFIGS } from "../lib/channelConfig"
import { DEFAULT_LABELS_CONFIG } from "../lib/labelsConfig"
import { UNTITLED_VISUAL_NAME } from "../lib/nameUniqueness"
import { emptyEncodings, type Encodings, type Visual } from "../lib/types"
import {
	currentDataVersionIdsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentVisualIdAtom,
	currentVisualNameAtom,
	previewVersionIdAtom,
	visualsAtom,
} from "./atoms"
import { usePurgeVisuals, useTrashVisuals } from "./useDeleteVisuals"

beforeEach(() => {
	installInMemoryLocalStorage()
})
afterEach(cleanup)

const visual = (id: string, over: Partial<Visual> = {}): Visual => ({
	id,
	name: id,
	folderId: null,
	datasetId: `ds-${id}`,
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

const ENCODINGS: Encodings = {
	...emptyEncodings(),
	x: { field: "fruit" },
	length: { field: "count" },
}

/** The editor's draft as it is left behind on the way to the library: a
 *  draft of `visualId` (null = never saved) bound to `datasetId`. */
const leaveDraft = (s: TestStore, visualId: string | null, datasetId: string) => {
	s.set(currentVisualIdAtom, visualId)
	s.set(currentVisualNameAtom, visualId ?? "Unsaved")
	s.set(currentDatasetIdAtom, datasetId)
	s.set(currentDataVersionIdsAtom, ["v1", "v2"])
	s.set(previewVersionIdAtom, "v1")
	s.set(currentEncodingsAtom, ENCODINGS)
}

const renderInStore = <T,>(hook: () => T, seed: (s: TestStore) => void) => {
	const captured: { store?: TestStore } = {}
	const { result } = renderHook(hook, {
		wrapper: ({ children }: { children: ReactNode }) => (
			<TestProvider
				initializeState={(s) => {
					captured.store = s
					seed(s)
				}}
			>
				{children}
			</TestProvider>
		),
	})
	return { result, store: captured.store! }
}

const draftOf = (store: TestStore) => ({
	visualId: store.get(currentVisualIdAtom),
	name: store.get(currentVisualNameAtom),
	datasetId: store.get(currentDatasetIdAtom),
	versionIds: store.get(currentDataVersionIdsAtom),
	pick: store.get(previewVersionIdAtom),
	encodings: store.get(currentEncodingsAtom),
})

describe("usePurgeVisuals and the editor's draft", () => {
	it("starts the draft over when its visual is deleted for good", async () => {
		const { result, store } = renderInStore(() => usePurgeVisuals(), (s) => {
			s.set(visualsAtom, [visual("A", { deletedAt: 5 }), visual("B")])
			leaveDraft(s, "A", "ds-A")
		})
		await act(async () => {
			await result.current(["A"])
		})
		expect(store.get(visualsAtom).map((v) => v.id)).toEqual(["B"])
		// As "New visualization" leaves it: no visual, no data set, no list.
		expect(draftOf(store)).toEqual({
			visualId: null,
			name: UNTITLED_VISUAL_NAME,
			datasetId: null,
			versionIds: null,
			pick: null,
			encodings: emptyEncodings(),
		})
	})

	it("leaves the draft of a visual that stays alone", async () => {
		const { result, store } = renderInStore(() => usePurgeVisuals(), (s) => {
			s.set(visualsAtom, [visual("A", { deletedAt: 5 }), visual("B")])
			leaveDraft(s, "B", "ds-B")
		})
		const before = draftOf(store)
		await act(async () => {
			await result.current(["A"])
		})
		expect(draftOf(store)).toEqual(before)
		expect(before.visualId).toBe("B")
	})

	it("leaves an unsaved draft alone", async () => {
		const { result, store } = renderInStore(() => usePurgeVisuals(), (s) => {
			s.set(visualsAtom, [visual("A", { deletedAt: 5 })])
			leaveDraft(s, null, "ds-A")
		})
		const before = draftOf(store)
		await act(async () => {
			await result.current(["A"])
		})
		expect(draftOf(store)).toEqual(before)
		expect(before.datasetId).toBe("ds-A")
	})
})

describe("useTrashVisuals and the editor's draft", () => {
	it("keeps the draft of a visual moved to the Trash (Restore brings it back whole)", () => {
		const { result, store } = renderInStore(() => useTrashVisuals(), (s) => {
			s.set(visualsAtom, [visual("A")])
			leaveDraft(s, "A", "ds-A")
		})
		const before = draftOf(store)
		act(() => {
			result.current(["A"])
		})
		expect(store.get(visualsAtom)[0]!.deletedAt).toEqual(expect.any(Number))
		expect(draftOf(store)).toEqual(before)
	})
})
