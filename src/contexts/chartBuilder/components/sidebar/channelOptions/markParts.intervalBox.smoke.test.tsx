import { cleanup, render } from "@testing-library/react"
import { createElement } from "react"
import { afterEach, describe, expect, it } from "vitest"

import { buildDataset as buildDatasetFixture } from "../../../../../testSupport/fixtures"
import { installInMemoryLocalStorage } from "../../../../../testSupport/localStorageShim"
import { TestProvider, type TestStore } from "../../../../../testSupport/TestProvider"
import {
	EMPTY_CHANNEL_CONFIGS,
	type ChannelConfigs,
	type StoredIntervalDrawAs,
} from "../../../lib/channelConfig"
import { emptyEncodings, type EncodingChannel, type Encodings } from "../../../lib/types"
import {
	currentChannelConfigsAtom,
	currentDatasetIdAtom,
	currentEncodingsAtom,
	currentFieldLevelOrdersAtom,
	currentFieldOverridesAtom,
	loadedDatasetsAtom,
	previewVersionIdAtom,
} from "../../../store/atoms"

import { CHANNEL_PANELS } from "./channelPanels"

/** Intervals drawn as a Box hide the points (each box's median line stands
 *  in for them), so the menus that style points offer nothing for them —
 *  only the Violin / box parts that style the boxes. Every other Draw as
 *  keeps the points, and their sections. */

const ID = "ds-interval-box-parts"

const ENC: Encodings = { ...emptyEncodings(), x: { field: "svc" }, y: { field: "median" } }

const mount = (channel: EncodingChannel, drawAs: StoredIntervalDrawAs) => {
	installInMemoryLocalStorage()
	const dataset = buildDatasetFixture({
		id: ID,
		name: "summary",
		filename: "summary.csv",
		fields: [
			{ name: "svc", inferredType: "categorical" },
			{ name: "median", inferredType: "quantitative" },
			{ name: "q1", inferredType: "quantitative" },
			{ name: "q3", inferredType: "quantitative" },
		],
		rows: [
			{ svc: "A", median: "4", q1: "3", q3: "6" },
			{ svc: "B", median: "3", q1: "2", q3: "4" },
		],
	})
	const configs: ChannelConfigs = {
		...EMPTY_CHANNEL_CONFIGS,
		interval: { pairs: [{ from: "q1", to: "q3" }], drawAs },
	}
	const init = (snap: TestStore) => {
		snap.set(loadedDatasetsAtom, { [ID]: dataset })
		snap.set(currentDatasetIdAtom, ID)
		snap.set(previewVersionIdAtom, null)
		snap.set(currentEncodingsAtom, ENC)
		snap.set(currentChannelConfigsAtom, configs)
		snap.set(currentFieldOverridesAtom, {})
		snap.set(currentFieldLevelOrdersAtom, {})
	}
	return render(
		<TestProvider initializeState={init}>{createElement(CHANNEL_PANELS[channel])}</TestProvider>
	).container
}

/** The panel's subsection titles, in order (an unlabeled disclosure — a
 *  palette picker's — is not a subsection). */
const sections = (c: HTMLElement): string[] =>
	[...c.querySelectorAll("button[aria-expanded]")]
		.map((b) => b.textContent?.trim() ?? "")
		.filter((t) => t !== "")

afterEach(cleanup)

describe("menus while intervals draw as a Box", () => {
	const BOX_PARTS = ["Violin / box fill", "Violin / box outline"]

	it("Color, Opacity and Saturation list only the Violin / box parts", () => {
		for (const channel of ["hue", "opacity", "saturation"] as const) {
			expect(sections(mount(channel, "box")), channel).toEqual(BOX_PARTS)
			cleanup()
		}
	})

	it("Size has no point size and no point outline, only the box's outline", () => {
		const c = mount("area", "box")
		expect(sections(c)).toEqual(["Violin / box outline"])
		expect(c.textContent).toContain("This chart draws no points")
	})

	it("Shape has no glyph to pick", () => {
		expect(mount("shape", "box").textContent).toContain("no shape to pick")
	})

	it("Connection offers no stems (no points to run them from), but still says what mapping it does", () => {
		const c = mount("connection", "box")
		expect(sections(c)).not.toContain("Connect points to axis")
		expect(c.textContent).toContain("Map a variable to Connection")
	})

	it("Bars keep the points' parts", () => {
		expect(sections(mount("hue", "bars"))).toEqual(["Point fill", "Point outline"])
		cleanup()
		expect(sections(mount("area", "bars"))).toContain("Point")
	})
})
