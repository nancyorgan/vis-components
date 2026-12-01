/** The security headers on every response the server sends: the app's
 *  pages (the HTML shell and every route it answers for, /embed/ included),
 *  static files, JSON, empty answers, errors and /alive.
 *
 *  `setSecurityHeaders` runs once, first thing in the request handler
 *  (`createHandler` in routes.ts), and uses `setHeader`, so every later
 *  `writeHead` (the helpers in http.ts, `serveStatic`, the dataset streams,
 *  the visual ETag answers) goes out with them: Node merges headers set this
 *  way into the ones `writeHead` is handed. A new response path needs
 *  nothing of its own.
 *
 *  Nothing in front of the server adds, strips or rewrites response headers,
 *  so this file is the one place they come from. Published embeds are served
 *  by a separate static server from the publish folder and are not covered. */

import type { ServerResponse } from "node:http"

/** false: the policy is sent as Content-Security-Policy-Report-Only, so the
 *  browser only reports (in its console) what the policy would block.
 *  true: it is enforced. Flip it once a report-only run on staging is clean;
 *  `securityHeaders.test.ts` asserts the report-only header on purpose, so
 *  the flip updates that assertion in the same change. */
export const ENFORCE_CONTENT_SECURITY_POLICY = false

/** The policy we want enforced, one directive per entry. */
const CONTENT_SECURITY_POLICY_DIRECTIVES: readonly string[] = [
	// Anything not named below: this origin only.
	"default-src 'self'",
	// Script files from this origin only: no inline script, no eval, no
	// outside script host. The single-file build (vite-plugin-singlefile)
	// puts the whole app in one inline <script type="module">, which this
	// blocks once enforced.
	"script-src 'self'",
	// The Google Fonts stylesheet, and inline styles: the build's inline
	// <style>, the <style> elements the chart renders (a keyframes rule, the
	// tooltip's custom CSS) and style attributes in a tooltip template.
	"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
	// Font files from Google's font host. Library fonts are registered from
	// stored bytes (`new FontFace(name, bytes)`), which no directive governs.
	"font-src 'self' https://fonts.gstatic.com",
	// Pictures held as data (thumbnails, image annotations, patterns,
	// glyphs, the favicon, CSS icons) and blob: URLs (a chart rasterized for
	// export, an uploaded glyph read back).
	"img-src 'self' data: blob:",
	// fetch(): this server's /api and the ZIP-boundary file, and Google Fonts,
	// which the font library looks up and downloads by script.
	"connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com",
	// The editor frames its own /embed/ route (export preview, thumbnail
	// capture). No blob: or data: frames.
	"frame-src 'self'",
	// Only this origin may frame these pages (clickjacking).
	"frame-ancestors 'self'",
	// No plugin content.
	"object-src 'none'",
	// No <base>: a stray one would re-point every relative URL.
	"base-uri 'none'",
	// Forms submit only to this origin (the optional "Log out" form posts to
	// a same-origin path).
	"form-action 'self'",
]

export const CONTENT_SECURITY_POLICY = CONTENT_SECURITY_POLICY_DIRECTIVES.join("; ")

/** The header the policy travels in: enforced or report-only. */
export const CONTENT_SECURITY_POLICY_HEADER = ENFORCE_CONTENT_SECURITY_POLICY
	? "content-security-policy"
	: "content-security-policy-report-only"

/** Every response's security headers, by lower-case name.
 *  - nosniff: a response is only ever read as the type it is labelled, so
 *    a JSON body or an uploaded file can't be run as script or styles.
 *  - same-origin referrer: requests to this server keep the full address;
 *    nothing goes to another origin (Google Fonts, a link out of the app, the
 *    publish host), so neither this deployment's host name nor a visual's id
 *    in the editor's address leaves it. */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
	"x-content-type-options": "nosniff",
	"referrer-policy": "same-origin",
	[CONTENT_SECURITY_POLICY_HEADER]: CONTENT_SECURITY_POLICY,
}

/** Put `SECURITY_HEADERS` on `res` before anything is written. */
export const setSecurityHeaders = (res: ServerResponse): void => {
	for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
		res.setHeader(name, value)
	}
}
