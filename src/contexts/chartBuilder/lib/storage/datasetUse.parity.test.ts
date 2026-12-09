import { describe, expect, it } from "vitest"

import {
	heldVersionIds,
	type UseInstance,
	type UseVisual,
} from "../../../../../server/src/datasetUse.js"
import {
	datasetVersionUsage,
	isVersionUnused,
	type UsageVisual,
} from "../../../library/lib/versionUsage"
import type { EmbedInstance, TemplateMeta } from "../types"

/** The server's "in use" (`server/src/datasetUse.ts`) against the browser's
 *  (`library/lib/versionUsage.ts`, over `lib/visualDataVersions.ts`).
 *
 *  The browser offers to delete only what it thinks nothing holds; the
 *  server refuses (423) what IT thinks something holds. If the server ever
 *  held LESS than the browser, a version a chart still draws could be
 *  deleted by a tab whose idea of the library is out of date. So, over a
 *  few hundred small random libraries: every version the browser calls held
 *  (leaving out the editor's draft, which only the browser can see) the
 *  server holds too. The server may hold more, never less. */

/** A small seeded generator (mulberry32), so a failing case can be replayed. */
const seeded = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const DATASET = "ds-1"
const TEMPLATE: TemplateMeta = { sourceFields: [], formatMemory: {} as TemplateMeta["formatMemory"] }

type Library = {
	versions: { id: string; scoped?: boolean }[]
	visuals: UsageVisual[]
	instances: Record<string, EmbedInstance>
}

const library = (seed: number): Library => {
	const random = seeded(seed)
	const chance = (p: number) => random() < p
	const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T
	const count = (max: number) => Math.floor(random() * (max + 1))

	// 1–5 versions, scoped (added to one chart) or not (the data set's own),
	// with `scoped` sometimes spelled out false and sometimes left off.
	const versions = Array.from({ length: 1 + count(4) }, (_, i) => {
		const id = `v${i}`
		if (chance(0.5)) return { id, scoped: true }
		return chance(0.5) ? { id, scoped: false } : { id }
	})
	const ids = versions.map((v) => v.id)
	// Ids a list or pin can name besides the data set's: a version deleted
	// since, and another data set's.
	const named = [...ids, "gone", "other-ds-version"]

	const visuals = Array.from({ length: count(4) }, (_, i): UsageVisual => {
		const roll = random()
		// No list (saved before lists), an empty one, or a list — possibly
		// naming versions the data set no longer has, possibly twice.
		const dataVersionIds =
			roll < 0.3
				? undefined
				: roll < 0.4
					? []
					: Array.from({ length: 1 + count(3) }, () => pick(named))
		return {
			id: `vs-${i}`,
			name: `Chart ${i}`,
			datasetId: chance(0.85) ? DATASET : chance(0.5) ? "ds-other" : null,
			...(dataVersionIds !== undefined ? { dataVersionIds } : {}),
			...(chance(0.3) ? { dataVersionId: pick(named) } : {}),
			...(chance(0.25) ? { deletedAt: 1 } : chance(0.1) ? { deletedAt: null } : {}),
			...(chance(0.15) ? { template: TEMPLATE } : {}),
		}
	})

	const instances: Record<string, EmbedInstance> = {}
	for (let i = 0; i < count(3); i++) {
		// Pinned or "latest" (null); published, never published, or half a
		// record (an interrupted first publish).
		const published = random()
		instances[`ei-${i}`] = {
			id: `ei-${i}`,
			visualId: chance(0.7) ? `vs-${count(3)}` : "vs-gone",
			versionId: chance(0.3) ? null : pick(named),
			createdAt: 0,
			lastExportedAt: 0,
			...(published < 0.6 ? { publishId: `p-${i}` } : {}),
			...(published < 0.45 || published > 0.85 ? { publishedUrls: { full: "x" } } : {}),
		}
	}
	return { versions, visuals, instances }
}

/** The versions the browser calls held, the editor's draft left out. */
const clientHeld = ({ versions, visuals, instances }: Library): Set<string> => {
	const dataset = { id: DATASET, versions, latestVersionId: versions.at(-1)?.id ?? "" }
	const usage = datasetVersionUsage(dataset, visuals, instances, null)
	return new Set(versions.map((v) => v.id).filter((id) => !isVersionUnused(usage.get(id))))
}

/** The versions the server holds, judged from the same rows as stored. With
 *  `metaStored` false the data set's metadata is missing (an interrupted
 *  save), so which versions are scoped is unknown to it. */
const serverHeld = (
	{ versions, visuals, instances }: Library,
	metaStored: boolean
): Set<string> =>
	heldVersionIds(
		DATASET,
		metaStored ? versions : null,
		versions.map((v) => v.id),
		visuals as readonly UseVisual[],
		Object.values(instances) as readonly UseInstance[]
	)

const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1)

describe("the server's 'in use' never holds less than the browser's", () => {
	it.each([
		["with the data set's metadata stored", true],
		["with its metadata missing", false],
	] as const)("%s", (_, metaStored) => {
		let held = 0
		for (const seed of SEEDS) {
			const lib = library(seed)
			const client = clientHeld(lib)
			const server = serverHeld(lib, metaStored)
			held += client.size
			const missing = [...client].filter((id) => !server.has(id))
			expect({ seed, missing }).toEqual({ seed, missing: [] })
		}
		// The libraries are not all trivially empty.
		expect(held).toBeGreaterThan(SEEDS.length)
	})

	it("holds exactly what the browser does when the metadata is stored", () => {
		// Not required (the server may hold more), but true today: a case
		// where it holds more is worth knowing about before it ships.
		for (const seed of SEEDS) {
			const lib = library(seed)
			const extra = [...serverHeld(lib, true)].filter((id) => !clientHeld(lib).has(id))
			expect({ seed, extra }).toEqual({ seed, extra: [] })
		}
	})
})
