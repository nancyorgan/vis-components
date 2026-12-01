/** Body-size limits. The server enforces its own caps on what arrives over
 *  the wire and never trusts the client's checks.
 *
 *  Every body arrives uncompressed: a request with any Content-Encoding
 *  but identity is refused with 415 before it is read (http.ts
 *  `readBody`), so each cap below is the most bytes the server will hold
 *  for that body. */

/** The client-side hard reject for a dataset upload's SOURCE FILE
 *  (DATASET_REJECT_BYTES in src/contexts/chartBuilder/lib/datasetLimits.ts;
 *  a test there keeps the two in step). The server never sees the source
 *  file, only the JSON the client builds from it, so it does not apply this
 *  number itself: its ceiling is DATASET_BODY_CAP_BYTES below. */
export const DATASET_REJECT_BYTES = 100 * 1024 * 1024

/** Cap on a dataset PUT body. It has to clear the JSON expansion of the
 *  100 MB source-file rule, not the 100 MB itself: the wire body is an array
 *  of row objects that repeats every column name on every row, which runs
 *  ~1.5-5x the source CSV for realistic tables. 512 MiB covers a 100 MB
 *  upload at ~5x and is also where Chrome's longest JS string sits
 *  (2^29 - 24 characters), so a browser can't serialize an ASCII body much
 *  past it to begin with. It is headroom, not a second user-facing
 *  threshold. The server never decodes this body to text (it gzips the
 *  bytes for storage), so the string ceiling that bounds the publish cap
 *  below does not bind here. */
export const DATASET_BODY_CAP_BYTES = 512 * 1024 * 1024

/** Cap on every non-dataset body (visuals with inline thumbnails included). */
export const JSON_BODY_CAP_BYTES = 10 * 1024 * 1024

/** Cap on a multipart thumbnail upload (PUT /api/visuals/:id/thumbnail).
 *  A library thumbnail is rasterized at a 480px longest edge and lands
 *  around 15 KB; 2 MB is two orders of magnitude of headroom, and still
 *  small enough that a confused client can't park megabytes of PNG in the
 *  visuals table. */
export const THUMBNAIL_BODY_CAP_BYTES = 2 * 1024 * 1024

/** Cap on an embed publish body: 512 MiB less 24 bytes, which is V8's
 *  longest string (`buffer.constants.MAX_STRING_LENGTH` on 64-bit Node, a
 *  server test pins it). The server has to hold the body as one string to
 *  parse it, and N bytes of UTF-8 decode to at most N characters, so any body
 *  under this cap decodes. The 640 MB cap this replaced did not: a body past
 *  ~512 MiB failed to decode and was answered as a bad body. A payload
 *  carries one dataset version plus fonts and, for ZCTA maps, a topology, so
 *  this sits at dataset parity rather than above it: a data set at the very
 *  top of DATASET_BODY_CAP_BYTES may be too large to publish, while one
 *  within the 100 MB source rule (at most ~500 MB of JSON) leaves room for
 *  the rest. A body under the cap whose finished page would still pass the
 *  string limit is a 413 as well (routes.ts `publishEmbed`). */
export const EMBED_BODY_CAP_BYTES = 512 * 1024 * 1024 - 24

/** Cap on a multipart embed picture upload (PUT /api/embeds/:id/image).
 *  The picture is rasterized at export resolution for slides, so it runs far
 *  larger than a library thumbnail — a few MB for a big high-DPI chart. 32 MB
 *  is generous headroom for that while still bounding what one request can
 *  park in the public dir. */
export const EMBED_IMAGE_BODY_CAP_BYTES = 32 * 1024 * 1024

/** Large-body admission (bodyGate.ts), for the dataset and publish routes.
 *  A body over the threshold waits until the bytes of large bodies in flight,
 *  its own included, fit the budget. The threshold sits above
 *  JSON_BODY_CAP_BYTES, so a dataset or version small enough to be an
 *  ordinary save never waits behind a big upload; the other routes don't go
 *  through the gate at all. */
export const LARGE_BODY_THRESHOLD_BYTES = 16 * 1024 * 1024

/** The budget: one cap's worth of large bodies at a time. A body is held and
 *  copied several times over (the publish path peaks at about 3x its body,
 *  measured: ~1.6 GiB for a 511 MiB publish), and the deployment's pod has
 *  4 GiB with a ~2.2 GiB Node heap, so two near-cap publishes at once would
 *  not fit. Smaller bodies share it: two 200 MiB uploads run together. A body
 *  larger than the budget is let in when nothing else large is in flight. */
export const LARGE_BODY_BUDGET_BYTES = 512 * 1024 * 1024
