import { describe, expect, it } from "vitest"

import {
	clearEmbedPublish,
	instanceForPin,
	isPinMismatchKept,
	managedPublishedLink,
	markEmbedExported,
	pinMismatchOf,
	publishedInstancesOf,
	publishedLinksOf,
	recordEmbedPublish,
	recordEmbedPublishOn,
	removeInstancesForVisual,
	trustedPublishedUrls,
	upsertEmbedInstance,
	withKeptPin,
} from "./embedInstances"
import type { EmbedInstance } from "./types"

const mkInstance = (overrides: Partial<EmbedInstance>): EmbedInstance => ({
	id: "ei-default",
	visualId: "v1",
	versionId: null,
	createdAt: 1000,
	lastExportedAt: 1000,
	...overrides,
})

describe("upsertEmbedInstance", () => {
	it("inserts a new instance when none exists for the (visualId, versionId) pair", () => {
		const result = upsertEmbedInstance({}, "v1", null, 1000, () => "ei-1")
		expect(Object.keys(result)).toEqual(["ei-1"])
		expect(result["ei-1"]).toMatchObject({
			id: "ei-1",
			visualId: "v1",
			versionId: null,
			createdAt: 1000,
			lastExportedAt: 1000,
		})
	})

	it("bumps lastExportedAt on an existing instance instead of duplicating", () => {
		const initial = {
			"ei-existing": mkInstance({
				id: "ei-existing",
				visualId: "v1",
				versionId: "dv-3",
				createdAt: 500,
				lastExportedAt: 500,
			}),
		}
		const result = upsertEmbedInstance(
			initial,
			"v1",
			"dv-3",
			1234,
			() => "ei-new"
		)
		expect(Object.keys(result)).toEqual(["ei-existing"])
		expect(result["ei-existing"]!.lastExportedAt).toBe(1234)
		expect(result["ei-existing"]!.createdAt).toBe(500)
	})

	it("treats Live (versionId=null) and pinned versions as distinct instances", () => {
		const initial = {
			"ei-live": mkInstance({
				id: "ei-live",
				visualId: "v1",
				versionId: null,
			}),
		}
		const result = upsertEmbedInstance(
			initial,
			"v1",
			"dv-3",
			2000,
			() => "ei-pinned"
		)
		expect(Object.keys(result).sort()).toEqual(["ei-live", "ei-pinned"])
	})

	it("treats different pinned versions as distinct instances", () => {
		const initial = {
			"ei-v3": mkInstance({ id: "ei-v3", visualId: "v1", versionId: "dv-3" }),
		}
		const result = upsertEmbedInstance(
			initial,
			"v1",
			"dv-4",
			2000,
			() => "ei-v4"
		)
		expect(Object.keys(result).sort()).toEqual(["ei-v3", "ei-v4"])
	})

	it("treats different visuals as distinct even on the same version id", () => {
		const initial = {
			"ei-a": mkInstance({ id: "ei-a", visualId: "v1", versionId: "dv-1" }),
		}
		const result = upsertEmbedInstance(
			initial,
			"v2",
			"dv-1",
			2000,
			() => "ei-b"
		)
		expect(Object.keys(result).sort()).toEqual(["ei-a", "ei-b"])
	})
})

describe("removeInstancesForVisual", () => {
	it("drops every instance belonging to the given visual", () => {
		const instances = {
			a: mkInstance({ id: "a", visualId: "v1" }),
			b: mkInstance({ id: "b", visualId: "v1" }),
			c: mkInstance({ id: "c", visualId: "v2" }),
		}
		const result = removeInstancesForVisual(instances, "v1")
		expect(Object.keys(result)).toEqual(["c"])
	})

	it("is a no-op when no instances match", () => {
		const instances = { a: mkInstance({ id: "a", visualId: "v1" }) }
		expect(removeInstancesForVisual(instances, "v999")).toEqual(instances)
	})
})

describe("recordEmbedPublish", () => {
	const publish = {
		publishId: "01234567-89ab-4cde-8f01-23456789abcd",
		publishedAt: 5000,
		publishedParts: ["full" as const],
		publishedUrls: { full: "https://embeds.example.com/embeds/x/index.html" },
		publishedVersionId: "dv-2",
	}

	it("creates the instance and stamps the publish fields", () => {
		const result = recordEmbedPublish({}, "v1", null, publish, 5000, () => "ei-p")
		expect(result["ei-p"].publishId).toBe(publish.publishId)
		expect(result["ei-p"].publishedUrls).toEqual(publish.publishedUrls)
		expect(result["ei-p"].publishedVersionId).toBe("dv-2")
		expect(result["ei-p"].versionId).toBeNull()
	})

	it("republish updates the existing instance in place", () => {
		const first = recordEmbedPublish({}, "v1", null, publish, 5000, () => "ei-p")
		const second = recordEmbedPublish(
			first,
			"v1",
			null,
			{ ...publish, publishedAt: 9000, publishedVersionId: "dv-3" },
			9000
		)
		expect(Object.keys(second)).toEqual(["ei-p"])
		expect(second["ei-p"].publishedAt).toBe(9000)
		expect(second["ei-p"].publishedVersionId).toBe("dv-3")
	})

	it("stores the linked-picture url, and a republish without it drops it", () => {
		const image = "https://embeds.example.com/embeds/x/image.png"
		const first = recordEmbedPublish(
			{},
			"v1",
			null,
			{ ...publish, publishedUrls: { ...publish.publishedUrls, image } },
			5000,
			() => "ei-p"
		)
		expect(first["ei-p"].publishedUrls?.image).toBe(image)
		const second = recordEmbedPublish(first, "v1", null, publish, 9000)
		expect(second["ei-p"].publishedUrls).toEqual(publish.publishedUrls)
		expect(second["ei-p"].publishedUrls?.image).toBeUndefined()
	})
})

describe("clearEmbedPublish", () => {
	it("strips every publish field but keeps the row", () => {
		const published = recordEmbedPublish(
			{},
			"v1",
			"dv-1",
			{
				publishId: "01234567-89ab-4cde-8f01-23456789abcd",
				publishedAt: 5000,
				publishedParts: ["full"],
				publishedUrls: { full: "https://x/index.html" },
				publishedVersionId: "dv-1",
			},
			5000,
			() => "ei-p"
		)
		const cleared = clearEmbedPublish(published, "ei-p")
		expect(cleared["ei-p"].publishId).toBeUndefined()
		expect(cleared["ei-p"].publishedUrls).toBeUndefined()
		expect(cleared["ei-p"].publishedAt).toBeUndefined()
		expect(cleared["ei-p"].visualId).toBe("v1")
	})

	it("is a no-op for an unknown instance", () => {
		expect(clearEmbedPublish({}, "nope")).toEqual({})
	})
})

describe("publishedInstancesOf", () => {
	it("lists only this visual's published rows", () => {
		const published = mkInstance({
			id: "ei-p",
			publishId: "pub",
			publishedAt: 5,
			publishedParts: ["full"],
			publishedUrls: { full: "https://x/pub/index.html" },
			publishedVersionId: null,
		})
		const other = mkInstance({ id: "ei-o", visualId: "v2", publishId: "p2", publishedUrls: {} })
		const copied = mkInstance({ id: "ei-c", versionId: "ver-2" })
		const all = { "ei-p": published, "ei-o": other, "ei-c": copied }
		expect(publishedInstancesOf(all, "v1").map((i) => i.id)).toEqual(["ei-p"])
	})
})

/** One publish link per chart: a link's pin ("latest" or a version) is a
 *  setting changed IN PLACE, by id, keeping its publish id and URLs. */
describe("recordEmbedPublishOn", () => {
	const URLS = { full: "https://x/embeds/pub-1/index.html", image: "https://x/embeds/pub-1/image.png" }
	const LINK = mkInstance({
		id: "ei-link",
		versionId: null,
		createdAt: 100,
		lastExportedAt: 100,
		publishId: "pub-1",
		publishedAt: 200,
		publishedParts: ["full"],
		publishedUrls: URLS,
		publishedVersionId: "dv-2",
	})
	const republish = (versionId: string | null) => ({
		publishId: "pub-1",
		publishedAt: 900,
		publishedParts: ["full" as const],
		publishedUrls: URLS,
		publishedVersionId: versionId ?? "dv-3",
	})

	it("pins a 'latest' link in place: same id, publish id and URLs, no second instance", () => {
		const after = recordEmbedPublishOn({ "ei-link": LINK }, LINK, "dv-1", republish("dv-1"), 900)
		expect(Object.keys(after)).toEqual(["ei-link"])
		expect(after["ei-link"]).toMatchObject({
			id: "ei-link",
			versionId: "dv-1",
			publishId: "pub-1",
			publishedUrls: URLS,
			publishedVersionId: "dv-1",
			publishedAt: 900,
			createdAt: 100,
			lastExportedAt: 900,
		})
	})

	it("switches a pinned link back to latest, and moves a pin, the same way", () => {
		const pinned = { ...LINK, versionId: "dv-1" }
		const latest = recordEmbedPublishOn({ "ei-link": pinned }, pinned, null, republish(null))
		expect(latest["ei-link"].versionId).toBeNull()
		expect(latest["ei-link"].publishId).toBe("pub-1")
		const moved = recordEmbedPublishOn({ "ei-link": pinned }, pinned, "dv-3", republish("dv-3"))
		expect(moved["ei-link"].versionId).toBe("dv-3")
		expect(Object.keys(moved)).toEqual(["ei-link"])
	})

	it("leaves another link of the same visual alone (legacy: several links)", () => {
		const other = { ...LINK, id: "ei-other", versionId: "dv-1", publishId: "pub-2" }
		const after = recordEmbedPublishOn(
			{ "ei-link": LINK, "ei-other": other },
			LINK,
			"dv-1",
			republish("dv-1")
		)
		expect(after["ei-other"]).toBe(other)
		expect(after["ei-link"].versionId).toBe("dv-1")
		// Two links may share a pin; both stay published.
		expect(publishedInstancesOf(after, "v1").map((i) => i.id).sort()).toEqual(["ei-link", "ei-other"])
	})

	it("writes the row back when it went missing mid-publish", () => {
		const after = recordEmbedPublishOn({}, LINK, null, republish(null))
		expect(after["ei-link"]).toMatchObject({ id: "ei-link", publishId: "pub-1", versionId: null })
	})
})

describe("instanceForPin", () => {
	it("prefers the published instance when a pin change left an old row on the same pin", () => {
		const copied = mkInstance({ id: "ei-copied", versionId: "dv-1" })
		const link = mkInstance({
			id: "ei-link",
			versionId: "dv-1",
			publishId: "pub",
			publishedUrls: { full: "https://x/embeds/pub/index.html" },
		})
		expect(instanceForPin({ "ei-copied": copied, "ei-link": link }, "v1", "dv-1")?.id).toBe("ei-link")
		expect(instanceForPin({ "ei-copied": copied }, "v1", "dv-1")?.id).toBe("ei-copied")
		expect(instanceForPin({ "ei-copied": copied }, "v1", null)).toBeUndefined()
	})
})

describe("markEmbedExported", () => {
	it("bumps one instance's lastExportedAt by id", () => {
		const a = mkInstance({ id: "a", lastExportedAt: 1 })
		expect(markEmbedExported({ a }, "a", 50).a.lastExportedAt).toBe(50)
		const same = { a }
		expect(markEmbedExported(same, "nope", 50)).toBe(same)
	})
})

describe("publishedLinksOf / managedPublishedLink", () => {
	const link = (id: string, createdAt: number, publishedAt: number, versionId: string | null) =>
		mkInstance({
			id,
			versionId,
			createdAt,
			publishId: `pub-${id}`,
			publishedAt,
			publishedUrls: { full: `https://x/embeds/pub-${id}/index.html` },
		})
	// A visual published before one link per chart: a latest link and a pin.
	const latest = link("latest", 1, 50, null)
	const pinned = link("pinned", 2, 90, "dv-1")
	const copied = mkInstance({ id: "copied", createdAt: 0, versionId: "dv-2" })
	const all = { pinned, latest, copied }

	it("lists a visual's published links oldest first, never a copied-only row", () => {
		expect(publishedLinksOf(all, "v1").map((l) => l.id)).toEqual(["latest", "pinned"])
	})

	it("manages the preferred link, else the one published most recently", () => {
		const links = publishedLinksOf(all, "v1")
		expect(managedPublishedLink(links)?.id).toBe("pinned")
		expect(managedPublishedLink(links, "latest")?.id).toBe("latest")
		expect(managedPublishedLink(links, "copied")?.id).toBe("pinned")
		expect(managedPublishedLink([])).toBeUndefined()
	})
})

describe("pinMismatchOf", () => {
	// v1 the data set came with; v2 this visual added; v3 another visual's.
	const dataset = {
		versions: [{ id: "dv-1" }, { id: "dv-2", scoped: true }, { id: "dv-3", scoped: true }],
		latestVersionId: "dv-3",
	}
	const visual = { dataVersionIds: ["dv-1", "dv-2"] }

	it("is null for a latest link, a pin the visual draws, and an unknown data set", () => {
		expect(pinMismatchOf({ versionId: null }, visual, dataset)).toBeNull()
		expect(pinMismatchOf({ versionId: "dv-2" }, visual, dataset)).toBeNull()
		expect(pinMismatchOf({ versionId: "dv-1" }, visual, null)).toBeNull()
	})

	it("states a pin to another version of the visual's list, by place in that list", () => {
		expect(pinMismatchOf({ versionId: "dv-1" }, visual, dataset)).toEqual({
			pinnedVersionId: "dv-1",
			drawnVersionId: "dv-2",
			pinnedPosition: 1,
			drawnPosition: 2,
			pinDeleted: false,
		})
		// Drawing the older entry: the pin to the newer one is the mismatch.
		expect(
			pinMismatchOf({ versionId: "dv-2" }, { ...visual, dataVersionId: "dv-1" }, dataset)
		).toMatchObject({ pinnedPosition: 2, drawnPosition: 1 })
	})

	it("an unlisted pin has no place; a pin the data set lost is deleted", () => {
		expect(pinMismatchOf({ versionId: "dv-3" }, visual, dataset)).toMatchObject({
			pinnedPosition: null,
			pinDeleted: false,
		})
		expect(pinMismatchOf({ versionId: "dv-gone" }, visual, dataset)).toMatchObject({
			pinnedPosition: null,
			pinDeleted: true,
		})
	})
})

describe("kept pins", () => {
	const pair = { pinnedVersionId: "dv-1", drawnVersionId: "dv-2" }

	it("remembers a kept mismatch until the drawn version or the pin changes", () => {
		const kept = withKeptPin({}, "ei-1", pair)
		expect(kept).toEqual({ "ei-1": { pinned: "dv-1", drawn: "dv-2" } })
		expect(isPinMismatchKept(kept, "ei-1", pair)).toBe(true)
		expect(isPinMismatchKept(kept, "ei-1", { ...pair, drawnVersionId: "dv-3" })).toBe(false)
		expect(isPinMismatchKept(kept, "ei-1", { ...pair, pinnedVersionId: "dv-0" })).toBe(false)
		expect(isPinMismatchKept(kept, "ei-2", pair)).toBe(false)
		expect(withKeptPin(kept, "ei-1", pair)).toBe(kept)
	})
})

describe("trustedPublishedUrls", () => {
	const publishId = "3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5b"
	const root = `https://embeds.example.com/embeds/${publishId}`
	const instance = (publishedUrls: Record<string, unknown>) =>
		({
			id: "ei-1",
			visualId: "v1",
			versionId: null,
			createdAt: 1,
			lastExportedAt: 1,
			publishId,
			publishedUrls,
		}) as unknown as Parameters<typeof trustedPublishedUrls>[0]

	it("keeps the links a publish makes", () => {
		const urls = {
			full: `${root}/index.html`,
			chart: `${root}/chart.html`,
			legend: `${root}/legend.html`,
			image: `${root}/image.png`,
			vector: `${root}/image.svg`,
		}
		expect(trustedPublishedUrls(instance(urls))).toEqual(urls)
		// A publish host served under a path, or over http on a dev machine.
		const local = { full: `http://localhost:8098/pub/embeds/${publishId}/index.html` }
		expect(trustedPublishedUrls(instance(local))).toEqual(local)
	})

	it("drops a link that is anything else", () => {
		const other = "11111111-2222-4333-8444-555555555555"
		expect(
			trustedPublishedUrls(
				instance({
					full: "javascript:alert(1)",
					chart: `https://embeds.example.com/embeds/${other}/chart.html`,
					legend: `${root}/index.html`,
					image: `${root}/image.png" onload="alert(1)`,
					vector: `${root}/image.svg?next=https://evil.example`,
				})
			)
		).toEqual({})
		expect(trustedPublishedUrls(instance({ full: 7, image: "not a url" }))).toEqual({})
		expect(
			trustedPublishedUrls({ ...instance({ full: `${root}/index.html` }), publishId: undefined })
		).toEqual({})
	})
})
