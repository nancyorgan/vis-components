import { Provider } from "jotai"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { App } from "./App"
import {
	applyExampleSeed,
	installEphemeralExamples,
	type SeedBundle,
} from "./contexts/chartBuilder/lib/exampleSeed"
import { runDatasetStoreCleanup } from "./contexts/chartBuilder/lib/datasetSweep"
import { createHttpStorageAdapter } from "./contexts/chartBuilder/lib/storage/httpAdapter"
import { setStorageAdapter } from "./contexts/chartBuilder/lib/storage/registry"
import { setStockFolders } from "./contexts/chartBuilder/lib/stockFolders"
import { setSignOutUrl } from "./lib/signOutUrl"
import { setCurrentUser } from "./lib/currentUser"
import { probeServerMode } from "./lib/serverMode"
import publicSeed from "./seed/examples.json"

import "./global.css"

// Optional private library: a gitignored `src/seed/examples.local.json` (a
// developer's own charts, shared with colleagues out-of-band). It ADDS to
// the committed public seed; it never replaces it, so the Stock Examples
// shelf is the shipped examples in every build, exactly as the public site
// shows them. `import.meta.glob` resolves to an empty object when the file
// is absent, so the public repo, which ships only the public seed, still
// builds.
const localSeed = Object.values(
	import.meta.glob<{ default: unknown }>("./seed/examples.local.json", {
		eager: true,
	})
)[0]?.default

// Cast through unknown: the storage layer tolerates (and migrates) loose
// visual shapes at runtime, so a hand-tweaked or older seed export must not
// fail the build on a structural mismatch.
const stockSeed = publicSeed as unknown as SeedBundle
const privateSeed = localSeed as SeedBundle | undefined

// Each is delivered its own way. The PUBLIC examples are a sandbox —
// overlaid in memory, editable, reset on every reload. The private library
// is somebody's real work handed to colleagues, so it keeps the
// persist-once behaviour it has always had (into its own folders; a folder
// it shares with the shelf's id is adopted by the overlay as the user's).

const root = document.querySelector("#root")
if (!root) throw new Error("Root element #root not found")

// Boot order, all pre-mount because the persisted atoms bootstrap lazily on
// their first read:
//  1. Probe for server mode (the same artifact runs served-by-the-self-host-
//     server or fully browser-local; /api/config answering with the expected
//     shape is the difference). In server mode, install the HTTP storage
//     adapter — this must precede render, atoms capture the adapter on mount —
//     and the server-supplied base URL for outward-facing links. Then the
//     examples: the PUBLIC seed is the same in-memory sandbox as in local
//     mode (the HTTP adapter overlays it on every read and strips it from
//     every write — see lib/exampleOverlay.ts), so every account on the
//     server sees the examples and none can save over the shipped ones
//     without duplicating first; a private override persists once through
//     the adapter, into SQL, like any other work. The dataset cleanup is
//     skipped — it only touches browser-local storage, which server mode
//     doesn't read.
//  2. Local mode: the library must be settled before the root mounts, because
//     every persisted atom bootstraps lazily on its first read. `finally` (and
//     the swallow-all inside both seed paths) guarantees a bad seed — or a
//     probe gone wrong — can't block first paint.
//     The public seed installs as an in-memory OVERLAY (editable sandbox, no
//     writes, reset every reload) in every build; a private
//     `examples.local.json`, where present, also hydrates storage once, as
//     it always has. The checked-in public seed may
//     be empty, in which case both paths no-op and a fresh clone opens to a
//     blank library.
//     The one-shot dataset cleanup (duplicate collapse + orphan removal) also
//     runs pre-mount: the datasets atom's onMount load must see the post-
//     cleanup store, or its in-memory copy would resurrect removed datasets on
//     the next save. It runs BEFORE the overlay (which it must never see —
//     seed datasets are not orphans to collect, and not the store's to
//     rewrite) and AFTER a persisted seed (so seeded datasets are judged
//     against the seeded visuals that reference them). All of them swallow
//     their own errors.
const bootstrapStorage = async (): Promise<void> => {
	// The stock-examples shelf is the PUBLIC seed's folder: a private
	// library may share its id, and the shelf's pin, read-only row and name
	// are the app's, not the library's (lib/stockFolders.ts).
	setStockFolders((publicSeed as unknown as SeedBundle).folders ?? [])
	const serverConfig = await probeServerMode()
	if (serverConfig) {
		if (serverConfig.signOutUrl) setSignOutUrl(serverConfig.signOutUrl)
		if (serverConfig.user) setCurrentUser(serverConfig.user)
		setStorageAdapter(createHttpStorageAdapter())
		if (privateSeed) await applyExampleSeed(privateSeed)
		await installEphemeralExamples(stockSeed, [])
		return
	}
	// The private library persists first, so the cleanup judges its data
	// sets against the visuals that use them; the overlay comes last, since
	// the cleanup must never see it.
	if (privateSeed) await applyExampleSeed(privateSeed)
	await runDatasetStoreCleanup()
	await installEphemeralExamples(stockSeed)
}

void bootstrapStorage().finally(() => {
	createRoot(root).render(
		<StrictMode>
			<Provider>
				<App />
			</Provider>
		</StrictMode>
	)
})
