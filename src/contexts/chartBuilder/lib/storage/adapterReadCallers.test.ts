import { expect, it } from "vitest"

/** Every non-test source file, as text. */
const sources = import.meta.glob<string>("/src/**/*.{ts,tsx}", {
	query: "?raw",
	import: "default",
	eager: true,
})

/** The files allowed to call an adapter's whole-collection `load*` methods.
 *  What those answer becomes the baseline the next save is compared against,
 *  so a caller that does not put the answer into the store makes that save
 *  delete or overwrite other people's work. Everything else reads
 *  `adapter.snapshot`. Adding a file here needs the same care. */
const STORE_READERS = [
	// The atoms: the answer IS what the session holds.
	"/src/contexts/chartBuilder/store/atoms.ts",
	// Boot seeding, before the atoms mount: reads, then saves through the
	// adapter itself.
	"/src/contexts/chartBuilder/lib/exampleSeed.ts",
	// The adapters' own definitions and internal first loads.
	"/src/contexts/chartBuilder/lib/storage/adapter.ts",
	"/src/contexts/chartBuilder/lib/storage/httpAdapter.ts",
]

it("only the store reads whole collections through the adapter's load methods", () => {
	const callers = Object.entries(sources)
		.filter(([path]) => !/\.test\.tsx?$/.test(path) && !path.includes("/testSupport/"))
		.filter(([, text]) =>
			/(adapter|getStorageAdapter\(\))\s*\.\s*load(Visuals|Folders|Themes|EmbedInstances)\s*\(/.test(
				text
			)
		)
		.map(([path]) => path)
		.sort()
	expect(callers.filter((path) => !STORE_READERS.includes(path))).toEqual([])
	// The pattern still finds the callers it is meant to police.
	expect(callers).toContain("/src/contexts/chartBuilder/store/atoms.ts")
})
