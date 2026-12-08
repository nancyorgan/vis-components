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
written) if the stored visual changed since. A data set works the same way
(`GET /api/datasets/<id>` and every body `PUT` answer an `ETag`; the body
`PUT` and the `meta` `PUT` take `If-Match`), and the editor always saves data
sets that way, so two people adding versions to one data set both keep
theirs. The server has no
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
