/** EVERY SETTING A STOCK EXAMPLE HOLDS IS IN EFFECT. The bundled examples
 *  are curated: each pick in them draws. A rule that marks one "not in
 *  effect" (`lib/legend/canShow`) is a rule that's wrong about a real
 *  chart — as a facet-blind series rule was about "Lines by State and
 *  Region", whose "Regional Average" line repeats in every region's panel
 *  (its lines all drew black). Drawn through the embed runtime, so each
 *  example's derived variables and reshape are worked out as the chart
 *  sees them. */
import { cleanup, render, waitFor } from "@testing-library/react"
import { Provider } from "jotai"
import { afterEach, describe, expect, it } from "vitest"

import { clearExampleOverlay } from "../contexts/chartBuilder/lib/exampleOverlay"
import type { Dataset, SavedTheme, Visual } from "../contexts/chartBuilder/lib/types"
import { notInEffectAtom } from "../contexts/chartBuilder/store/notInEffect"
import examples from "../seed/examples.json"
import { installInMemoryLocalStorage } from "../testSupport/localStorageShim"
import { bootEmbedRuntime } from "./boot"
import { EmbedRoot } from "./EmbedRoot"
import { buildPublicEmbedPayload } from "./payload"

const library = examples as unknown as { visuals: Visual[]; datasets: Record<string, Dataset>; themes: SavedTheme[] }

afterEach(() => {
	cleanup()
	clearExampleOverlay()
})

describe("a stock example's settings are all in effect", () => {
	for (const visual of library.visuals) {
		it(visual.name, async () => {
			installInMemoryLocalStorage()
			const dataset = library.datasets[visual.datasetId ?? ""]
			expect(dataset, "its data set").toBeDefined()
			const theme = library.themes.find((t) => t.id === visual.themeId) ?? null
			const payload = buildPublicEmbedPayload({ visual, dataset: dataset as Dataset, theme, fonts: [] })
			const store = bootEmbedRuntime(payload)
			const { container } = render(
				<Provider store={store}>
					<div style={{ width: 800, height: 600 }}>
						<EmbedRoot part="full" visualId={payload.visual.id} />
					</div>
				</Provider>
			)
			await waitFor(() => expect(container.querySelector("svg")).not.toBeNull(), { timeout: 5000 })
			expect(store.get(notInEffectAtom)).toEqual({ shelf: {}, picks: {} })
		}, 30_000)
	}
})
