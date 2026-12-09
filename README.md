# vis-components

Embeddable, data-centric visualization components.

## Prerequisites

Node 24 (the current LTS; `.node-version` pins the major, and `engines` in
package.json enforces `>=22.16 <23 || >=24` — the self-host server uses the
built-in `node:sqlite`, which needs at least that). With fnm, from any
directory in the repo:

```
eval "$(fnm env --use-on-cd)" && fnm use 24
```

pnpm 10 (the exact version is pinned via `packageManager` in package.json;
`corepack enable` picks it up automatically).

## Run the editor locally

From the project directory:

```
pnpm install
pnpm dev
```

Editor: http://localhost:3002.

To develop against a running self-host server instead of browser-local
storage, point the dev server's `/api` proxy at it:
`VIS_DEV_API=http://localhost:<port> pnpm dev`.

To test embed publishing without a real server, `pnpm embed:dev` starts a
scratch self-host server, the static server for published files, the
embed-runtime watch build, and the editor on http://localhost:3010 in server
mode — all on gitignored `.embed-dev/` storage; Ctrl-C stops them together.

Run this way (or served as static files), everything you make is stored in
your own browser (localStorage + IndexedDB) — private to that browser, no
server required.

## Self-hosting (shared server)

The repo also ships a small self-host server for running the app as a shared
deployment: same UI, but visuals, folders, datasets, embed instances, and
themes are stored centrally (SQLite + a dataset directory) and shared by
everyone who uses that URL. It has zero runtime dependencies beyond Node
itself.

```
corepack enable
pnpm install --frozen-lockfile
pnpm build     # emits dist/ (frontend) and server/dist/ (server)

VIS_BASE_URL=https://charts.example.com \
VIS_DB_DIR=/var/lib/vis/db \
VIS_DATA_DIR=/var/lib/vis/data \
VIS_PORT=8080 \
VIS_PUBLISH_DIR=/var/lib/vis/publish \
VIS_PUBLISH_BASE_URL=https://embeds.example.com \
node server/dist/main.js
```

All six environment variables are required; the server refuses to start with
a one-line reason per missing/invalid value. `VIS_AUTH_MODE` and `VIS_HOST`
are the two optional variables.

| Variable | Meaning |
|---|---|
| `VIS_BASE_URL` | Absolute origin the app is reached at (behind any proxies). Reported to the client at boot (`/api/config`); never derived from incoming requests. |
| `VIS_DB_DIR` | Directory for the SQLite database. Initialized when empty; malformed state fails startup. |
| `VIS_DATA_DIR` | Directory for dataset files (one gzipped JSON file per dataset). |
| `VIS_PORT` | Port to listen on. Plain HTTP — put TLS termination in front. |
| `VIS_PUBLISH_DIR` | Directory published embeds are written into. Serve it publicly with a separate dumb static file server (e.g. `python3 -m http.server`); everything in it is fully public, and published embeds keep working with the app server off. The server also keeps the embeds' shared charting app here, under `runtime/`, as files named by a hash of their contents (`embed-<hash>.js`/`.css`, each with a pre-compressed `.gz`); it never changes or deletes one, so the static server can cache those names for a long time (`Cache-Control: public, max-age=31536000, immutable`) while everything else is served fresh. |
| `VIS_PUBLISH_BASE_URL` | Public base URL that static server serves `VIS_PUBLISH_DIR` at — a file at `$VIS_PUBLISH_DIR/<path>` must be reachable at `$VIS_PUBLISH_BASE_URL/<path>`. |
| `VIS_AUTH_MODE` | Optional. Unset, empty or `none`: nobody is identified and identity headers are ignored (today's behavior). `header`: a sign-in proxy in front of the server names the person on every request — `X-Forwarded-User` (stable account id, compared and never shown) and `X-Forwarded-Email` (display name; `X-Forwarded-Preferred-Username` when there is no email) — and presence, "Saved by" and `/api/config`'s `user` switch on. In `header` mode a request without `X-Forwarded-User` gets a plain 401, except `GET /alive`; the proxy must set these headers itself and replace any a client sent. Any other value fails startup. |
| `VIS_HOST` | Optional. The interface to listen on, e.g. `127.0.0.1` for a server only this machine should reach (the `pnpm embed:dev` loop sets it). Unset or empty: every interface, which a container behind a proxy needs. |

Each published embed's folder also holds `image.png`, a picture of the chart
that is rewritten on every republish (so it can be linked into a slide deck
and refresh on open). The static server must serve `.png` as `image/png`, and
should send `Cache-Control: no-cache` for everything under `embeds/` — a
cached picture or page defeats that refresh.

Operational notes: `GET /alive` answers 200 for liveness probes; logs go to
stdout/stderr; SIGTERM drains in-flight requests and closes the database
cleanly; run exactly one replica (SQLite is embedded). The same build served
without the server behaves exactly like the local editor — the frontend
detects the server at boot via `GET /api/config`. Users on the same server
share one library; edits are last-write-wins per item, except that a visual
can be saved conditionally: `GET /api/visuals/<id>` answers it with an `ETag`,
and a `PUT` carrying that tag in `If-Match` is refused with 412 (nothing
written) if the stored visual changed since. Data sets are stricter: every
write or delete of a stored data set must carry `If-Match` (428 without it,
412 with an old tag), and the server refuses (423) to delete a version or a
data set that a stored chart or a published copy uses, so two people adding
versions to one data set both keep theirs ("Programs and MCP clients",
below; APPLICATION.md §2.4b has the rules and the tests). The server has no
accounts of its own. Run it behind a sign-in proxy with `VIS_AUTH_MODE=header`
(above), or run the handler (`createHandler` in `server/src/routes.ts`) from
your own code and pass an `identify(req) → { id, name } | null` hook; either
way the editor then shows who else has the same visual open and the top bar
says who saved last. There is no sign-out: behind single sign-on it would sign
the person straight back in. When a sign-in lapses, the API answers 401 and
the app shows a banner asking for a reload. Without either, identity stays
off. Dataset uploads warn
above 25 MB and are rejected above 100 MB (browser performance is the real
constraint). Note: Node prints an `ExperimentalWarning` for `node:sqlite` on
startup; it's expected.

Every response the server sends (the app's pages, static files, JSON,
errors) carries `X-Content-Type-Options: nosniff`, `Referrer-Policy:
same-origin` and a Content Security Policy, so a proxy in front need not add
them. The policy is sent as `Content-Security-Policy-Report-Only` for now:
the browser console lists what it would block and nothing is blocked.
`server/src/securityHeaders.ts` holds the policy and the one switch that
enforces it. Published embeds come from their own static server and don't
get these headers from this one.

### The publish folder is public

Everything under `VIS_PUBLISH_DIR` is on the public internet, with no
sign-in, and can be copied by crawlers, caches and archives for good. So the
rule for what goes there is default deny: nothing unless a published embed
needs it to draw its chart, and every field has a reason to be there.

- `server/src/publicEmbed.ts` is the one definition of what a published page
  may hold: allowlists of fields, picked one by one. A stored record is
  never passed through whole. Not published: who saved a visual, its
  folder, library ids, file names, timestamps, thumbnails.
- The publish route validates every request against those lists and
  answers 400 for any other field, so a script calling the API gets the same
  boundary as the editor.
- Publishing a new field takes an edit to the list and to the expected list
  in `publicEmbed.test.ts`. The typecheck fails until every field of a
  stored visual, data set, version, column and theme is classified as
  public or private (`src/embedRuntime/payload.ts`).
- The shared app under `runtime/` is app code only: no build-time
  environment values beyond the app version and build date.
- A data set is published with only the columns its chart shows: drawn,
  labelled, listed in its data table, or readable on hover
  (`src/contexts/chartBuilder/lib/embedColumns.ts`). The default tooltip
  lists every column of the hovered row, so a chart keeps every column
  until its author unchecks variables in the Tooltip panel; the Publish tab
  says which columns will be public. A reshape or a derived variable the
  visual applies live is worked out before publishing, so the page holds
  the finished table: no formula, no reshape settings, and no column that
  only fed them. The editor does this, not the server:
  an embed published before this existed, or by a program that sends more,
  carries the columns it was sent until it is republished from the editor.
- `node scripts/scan-embed.mjs <url | file | publish dir>` checks published
  pages against the lists.

## Programs and MCP clients

This repo ships no MCP server. A program that makes charts (an MCP server, a
script, an agent's tool) lives outside it and works the way the editor does:
it builds the saved chart with the editor's own chart code, then stores it
through the self-host server's existing HTTP API.

If you are building or running such a client:

- Build against a pinned commit of this repo and import the chart code from
  `src/`. The modules meant for this are the `files` list in
  `tsconfig.purelib.json`; `pnpm typecheck` keeps them free of React and
  browser types, so they run in plain Node.
- Write through the same routes the editor uses, with the same headers. A
  server refuses writes from a client built on an older data format until
  the client is rebuilt on a newer commit; reading still works.
- Take chart pictures and files from the embed page (APPLICATION.md,
  "Export mode").

Changes to this repo reach a client only when it moves its pin.

### Writing data sets

A data set is shared by every chart drawn from it, so the server checks
every write to one. A client pinned before these checks must re-pin and
follow this. The rules, and the tests that cover them, are in
APPLICATION.md §2.4b.

- **Every write or delete of a stored data set carries `If-Match`**: the
  `ETag` of the stored body the change was made from. That is the body
  `PUT`, the `meta` `PUT`, each `PUT` and `DELETE` under
  `versions/<vid>`, and `DELETE /api/datasets/<id>`. Without the header:
  428. With a tag that is no longer the stored body's: 412. Nothing is
  written before either. Only a strong tag matches; `*` and `W/"…"`
  never do. A data set that is not stored yet takes no `If-Match`: its
  body `PUT` creates it (428 if someone stored that id meanwhile).
- **The tag** comes from `GET /api/datasets/<id>` (the `ETag` header,
  `"<time>-<bytes>"`), and every body `PUT` answers with the new body's
  tag. Nothing else changes it: not metadata or version writes, not a
  refused request. To delete a data set you have not read, `GET
  /api/dataset-tags` answers every data set's tag without reading any
  file: `{ "<id>": "\"<tag>\"", … }` (a server from before it answers
  404; then name no tag, and the delete is refused). The read also says
  whether the body's metadata is stored: `x-vis-dataset-meta: stored` or
  `missing`.
- **Save with `writeDatasetTriplet`**
  (`src/contexts/chartBuilder/lib/storage/datasetTriplet.ts`, in the
  `tsconfig.purelib.json` list), which sends the requests in the order
  the server relies on:

  ```ts
  writeDatasetTriplet(
    request,      // (method, collection, id, body?, headers?) => Promise<{ etag } | etag | null | void>
    dataset,      // the whole data set after your change
    serialized,   // its JSON text (stringifyJsonDangerous from src/lib/json.ts)
    {
      baseTag,          // the tag of the body you read; omit for a new data set
      priorVersionIds,  // the version ids of the body you read
      written,          // optional Map of rows already sent; omit to send every version's rows
      onBodyStored,     // optional (tag) => void, called once the body has landed
    }
  ): Promise<string | null> // the new body's tag: the next save's baseTag
  ```

  Each save gets a save id of its own: 32 hex digits, random, minted by
  the triplet (`newSaveId`) and never reused. The order: (1) `DELETE`
  each version in `priorVersionIds` that `dataset` no longer has, under
  `baseTag`, each with `x-vis-save: <save id>`, six at a time; (2) `PUT`
  the body under `baseTag` with `x-vis-versions-managed: 1` and, when
  step 1 removed any, `x-vis-save: <save id>` and
  `x-vis-removal-count: <how many versions step 1 removed>`; (3) `PUT`
  each version's rows under the tag step 2 answered, six at a time; (4)
  `PUT` the metadata under that tag, last. A version `DELETE` deletes
  nothing: the server checks that nothing uses the version and accepts
  its removal at that tag, as part of that save. The body `PUT` that
  names the save has those removals checked again (a chart may have
  taken a version up in between); a body is checked only against its own
  save's removals, never anyone else's. However many versions a save
  removes, its body `PUT` carries those two short headers. A save's
  removals are used once, by the first body `PUT` that names the save,
  and lapse ten minutes after its first `DELETE`; a body whose count the
  server cannot match (no removals held for that save, or fewer than
  counted: lapsed, or lost in a restart; or held for another data set
  or tag) is refused with 412. A version `DELETE` without `x-vis-save`
  is refused with 400. The rows of a removed version are deleted only
  by the metadata `PUT` at the tag the body answered. Deletes go first
  because the server may refuse one, and a refusal must stop the save
  before the body is replaced.
- **Your `request`** sends to `/api/<collection>/<encodeURIComponent(id)>`
  (the triplet passes sub-paths such as `datasets/<id>/versions` as the
  collection) with the headers it is given, as they are, adds
  `x-vis-content-version` (`contentVersionHeader(collection)` from
  `lib/storage/contentVersionHeader.ts`), throws on any status that is
  not 2xx, and resolves `{ etag }`: the response's `ETag` with any `W/`
  prefix removed (a bare string is taken as the `ETag`). One that
  resolves no tag cannot save a stored data set: the version rows and
  metadata after the body would name no copy and be refused. One that
  drops the save headers cannot have a removal checked: its body is
  then stored unchecked, and the server only keeps a held version's
  rows when the metadata drops it.
- **423 means in use.** The server refuses to remove a version that a
  stored chart (Trash included) lists or, for a chart with no list of
  its own, holds as an unscoped version, or that a published copy is
  pinned to; and refuses to delete a data set any stored chart is on, or
  one of whose versions a published copy is pinned to. A version
  refusal answers `{ "error": "…", "versionIds": ["<vid>"] }`, from the
  version `DELETE` (step 1) or, when a chart took the version up after
  that `DELETE` was accepted, from the body `PUT` (step 2). The triplet
  lets every version delete answer before it throws the first refusal,
  so record the refused ids in your `request` if you need all of them.
  Either way nothing was written, no rows were deleted, and the tag did
  not move. Don't send the same removal again: drop it, and make the
  rest of your change on the copy you hold (or `GET` it again) as a new
  save, with a new save id, since the refused body used up its save's
  removals. A 423 only ever names a version your own save asked to
  remove.
- **424: the server cannot check.** The data set's metadata is missing
  (a save was cut off after its body), so the server cannot list its
  versions or tell which are scoped. On a version `DELETE` (or the body
  `PUT` that re-checks one) when a chart with no list of its own is on
  the data set: `{ "error": "…", "versionIds": ["<vid>"] }` — nothing is
  known to use the version, but the removal cannot be checked. On a
  data set `DELETE`: the server cannot tell whether a published copy is
  pinned to one of its versions. Nothing was deleted either way.
  Reading the library index repairs the metadata (as the editor's boot
  does: read the body, `PUT` its version rows and metadata under its
  tag); then ask again.
- **412 or 428: read again and make the change again.** `GET` the data
  set, apply your change to what comes back, and save with the new
  `baseTag` and `priorVersionIds` (the body `PUT`'s 412 for removals the
  server no longer holds is the same: the save's `DELETE`s go again,
  under a new save id). If an earlier try of this change had its body
  land (see the next point), the change is stored already: don't make
  it again on the copy you read, or you undo whatever someone changed
  since. Otherwise the copy you read may still already hold a version
  you added (a body whose answer you never got may have landed): don't
  add it twice; metadata that lists a version id twice is refused with
  400.
- **A failure after the body landed** (a dropped connection at step 3 or
  4): `onBodyStored` has given you the new tag, and that body — your
  change — is stored. Finish the save: `PUT` the version rows and the
  metadata under that tag (`putChangedVersionsVia`, `putDatasetMeta`);
  a 412 there means someone has written a body over yours, made from
  it, and their save writes its own metadata: you are done. Or make a
  further change with that tag as `baseTag` and that body's version ids
  as `priorVersionIds`. If the body `PUT`'s own answer was lost, or was
  a 412 that may be a proxy's retry of a body that landed, `GET` the
  data set: when the body is yours (its text is what you sent) and
  `x-vis-dataset-meta` says `missing`, finish it the same way.
- **Versions you add** carry no `scoped` flag, so every chart with no
  list of its own picks them up and no chart with a list does
  (APPLICATION.md §2.4).

A worked sequence: add version `v3` to data set `ds-1` and drop `v2`,
with a fresh `written` map. Every write also carries
`x-vis-content-version` and, with a body, `content-type:
application/json`. The save id is this save's own; a save that removes
nothing sends neither save header.

```
GET    /api/datasets/ds-1                → 200, ETag: "2026-12-08T10:00:00.000Z-5120"
                                           (versions v1, v2)
DELETE /api/datasets/ds-1/versions/v2    If-Match: "2026-12-08T10:00:00.000Z-5120"
                                         x-vis-save: 9f86d081884c7d659a2feaa0c55ad015
                                         → 204: removal accepted for this save, nothing deleted yet
                                           (423: v2 is in use; 424: the server cannot check;
                                           stop, keep v2)
PUT    /api/datasets/ds-1                If-Match: "2026-12-08T10:00:00.000Z-5120"
                                         x-vis-versions-managed: 1
                                         x-vis-save: 9f86d081884c7d659a2feaa0c55ad015
                                         x-vis-removal-count: 1
                                         → 204, ETag: "2026-12-08T10:00:04.211Z-5302"
                                           (423: v2 was taken up since; nothing written;
                                           make the change again without it;
                                           412: read again, start over with a new save id)
PUT    /api/datasets/ds-1/versions/v1    If-Match: "2026-12-08T10:00:04.211Z-5302" → 204
PUT    /api/datasets/ds-1/versions/v3    If-Match: "2026-12-08T10:00:04.211Z-5302" → 204
PUT    /api/datasets/ds-1/meta           If-Match: "2026-12-08T10:00:04.211Z-5302" → 204
                                           (v2's rows are deleted now)
```

Removing 600 versions is 600 `DELETE`s, each with the same
`x-vis-save`, and one body `PUT` with `x-vis-removal-count: 600`.

A 412 or 428 before the body landed: `GET` again and start over from
the new copy, which may already hold `v3` (a body whose answer was lost
may have landed). After it landed: see "A failure after the body
landed".

## Verifying changes

```
pnpm typecheck   # tsc --noEmit (also runs as the first step of `build`)
pnpm lint        # eslint
pnpm test        # unit + component tests (vitest)
pnpm test:watch  # vitest in watch mode
pnpm test:coverage # same suite with the CI coverage floor enforced
pnpm test:e2e    # Playwright end-to-end suite (~12 min; starts its own server)
pnpm build       # typecheck + production bundle + self-host server
pnpm build:static # typecheck + production bundle only (browser-local mode)
pnpm embed:dev   # local embed-publishing loop (scratch server + static publish server + editor on :3010)
pnpm preview     # serve the production bundle locally (dev-grade, not for deployment)
```

`build` is gated on `typecheck`, so type errors fail the build rather than
accumulating silently. CI (`.github/workflows/ci.yml`) runs `typecheck`,
`lint`, `test:coverage`, and `build`, plus the e2e suite as a separate job, on
pushes to `main` and on pull requests.

## Docs

[APPLICATION.md](APPLICATION.md) is the behavioral source of truth for how the
editor works; [LAYOUT.md](LAYOUT.md) documents the layout math.

## License

Licensed under the [O'Saasy License](LICENSE) — free to use, copy, modify, and
redistribute, except as a competing hosted/SaaS offering of the software
itself. Bundled open-source dependencies are credited in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
