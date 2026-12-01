// Zafiro task pane — SPIKE. Insert a published Zafiro picture on a slide,
// keep every inserted picture current, and turn pasted Zafiro links into
// pictures.
//
// Office.js strategy (verified against learn.microsoft.com, 2026-11-03):
//
//   INSERT  = slide.shapes.addGeometricShape(rectangle, {left,top,width,height})
//             + shape.fill.setImage(base64) + lineFormat.visible = false,
//             then shape.tags.add("ZAFIRO_EMBED_ID", id) and shape.name.
//   REFRESH = shape.fill.setImage(newBase64) on the SAME shape — a one-call
//             swap that keeps left/top/width/height, z-order, name and tags.
//             Only the height is touched, and only if the republished
//             picture's aspect ratio changed (a picture fill stretches).
//
//   Why a rectangle with a picture fill rather than a real picture shape:
//   ShapeCollection.addPicture(base64) exists but is PREVIEW ONLY
//   (https://learn.microsoft.com/en-us/javascript/api/powerpoint/powerpoint.shapecollection
//   → "API set: PowerPointApi BETA (PREVIEW ONLY)"), so it can't be relied on.
//   ShapeFill.setImage(base64) is PowerPointApi 1.8 (Mac 16.96+, web, Win 2504+)
//   (https://learn.microsoft.com/en-us/javascript/api/powerpoint/powerpoint.shapefill).
//
//   FALLBACK (PowerPointApi < 1.8, >= 1.5): Office.context.document
//   .setSelectedDataAsync(base64, {coercionType: Image, imageLeft/Top/Width/
//   Height}) (ImageCoercion 1.1 — https://learn.microsoft.com/en-us/javascript/api/requirement-sets/common/image-coercion-requirement-sets,
//   options at https://learn.microsoft.com/en-us/javascript/api/office/office.setselecteddataoptions),
//   then context.presentation.getSelectedShapes() (PowerPointApi 1.5) to tag
//   the new picture. Refresh on this path = goToByIdAsync(slideId, Slide),
//   insert at the old geometry, delete the old shape (z-order NOT kept).
//   This path is written but UNTESTED — the dev machine has 1.10.
//
//   VECTOR (default when available): the published image.svg is inserted as
//   a native vector picture with setSelectedDataAsync(svgText, {coercionType:
//   XmlSvg, imageLeft/Top/Width/Height}) (ImageCoercion 1.2 —
//   https://learn.microsoft.com/en-us/javascript/api/requirement-sets/common/image-coercion-requirement-sets),
//   then tagged like the PNG path plus ZAFIRO_FORMAT=svg. A picture FILL
//   can't hold an SVG, so vector figures always refresh by re-insertion at
//   the old geometry + delete of the old shape (z-order not kept). The
//   format sticks per figure: a vector figure stays vector on refresh, a PNG
//   figure stays PNG. No image.svg (older publish, failed upload) → PNG, and
//   the status says so.
//
//   Coercion inserts at the CURRENT slide and returns nothing, so the new
//   shape is found by diffing the slide's shape ids before and after — never
//   by the selection, which the user can move mid-insert (tagging the wrong
//   shape and then deleting the old one is how a figure used to drop off
//   the refresh list). The old shape is deleted only once the new one is
//   tagged.
//
//   UNCHANGED PICTURES ARE SKIPPED: each figure carries ZAFIRO_HASH, a
//   fingerprint of the picture it holds; a refresh that fetches the same
//   bytes leaves the figure alone. So auto-refresh no longer re-inserts
//   every vector figure (and jumps to its slide) every 30 s — only when the
//   chart was republished. After any re-insert the user is returned to the
//   slide they were on.
//
//   One deck operation at a time: insert, refresh and link conversion all
//   run through `exclusive`, since each can move the selection.
//
//   THE FIGURE LIST: every tagged figure in the deck is a row — its slide
//   number, its chart's name (the <title> of the published page, see
//   Zafiro.fetchChartInfo) and how its last check went. What a check found
//   is remembered per slide + chart in `known`, so re-listing after an
//   insert doesn't forget it. A picture that 404s is "waiting" while the
//   chart's page is still published (a republish deletes the pictures until
//   the editor's uploads land) and "no longer published" once the page is
//   gone too. Chart names are other people's text: textContent only.
//
//   NEVER TWO COPIES OF ONE FIGURE: "insert the new picture, then delete the
//   old one" is two steps, and more than one copy of this add-in can be
//   working on a deck at once (two people with the deck open, or the add-in
//   installed twice), each replacing the same stale figure. So:
//   - a figure is re-read just before it is replaced: already replaced by
//     someone else → nothing is inserted;
//   - every refresh first removes stacked copies (same slide, same chart,
//     same place and width), keeping the copy that holds the current
//     picture — which also heals decks that already have a stack;
//   - a coercion insert that can't be found and tagged is taken back off
//     the slide rather than left behind untracked (an untracked picture
//     would be added again at every refresh).
//
//   Other sets used: tags add/getItemOrNullObject/delete 1.3; shape
//   left/top/width/height/name/type/lineFormat/textFrame 1.4; delete() 1.3;
//   getSelectedSlides/getSelectedShapes 1.5; Office.addin.setStartupBehavior
//   SharedRuntime 1.1 (https://learn.microsoft.com/en-us/javascript/api/office/office.addin).
//   Requirement-set table: https://learn.microsoft.com/en-us/javascript/api/requirement-sets/powerpoint/powerpoint-api-requirement-sets
/* global Office, PowerPoint, Zafiro */
;(function () {
	"use strict"

	const $ = (id) => document.getElementById(id)
	const els = {
		notice: $("notice"),
		env: $("env"),
		link: $("link"),
		insert: $("insert"),
		insertStatus: $("insert-status"),
		formatVector: $("format-vector"),
		formatPicture: $("format-picture"),
		formatHint: $("format-hint"),
		refresh: $("refresh"),
		summary: $("summary"),
		figures: $("figures"),
		autoRefresh: $("auto-refresh"),
		autoConvert: $("auto-convert"),
		convertStatus: $("convert-status"),
		log: $("log"),
		copyLog: $("copy-log"),
	}

	// Shown under Details, so a screenshot says which panel build it was.
	const BUILD = "2026-12-01"

	const PREFS = {
		autoRefresh: "zafiro.autoRefresh",
		autoConvert: "zafiro.autoConvert",
		vector: "zafiro.vector",
	}
	// Second tag on every figure: which picture it holds, "png" or "svg"
	// (absent on figures from before vector pictures = png).
	const FORMAT_TAG = "ZAFIRO_FORMAT"
	// Third tag: the fingerprint of the picture the figure holds (absent on
	// older figures, which are replaced once and tagged).
	const HASH_TAG = "ZAFIRO_HASH"
	const REFRESH_EVERY_MS = 30_000
	const CONVERT_POLL_MS = 2_000
	// The published picture carries its dpi in a pHYs chunk (96 × the raster
	// scale Zafiro captured at — 2 for a crisp projected picture). Placing it
	// at px * 72/dpi pt makes text the same point size on the slide as in the
	// app. An unstamped PNG is taken as 96 dpi (1 CSS px per px). The slide
	// size isn't exposed by the API sets we target; 960×540 pt is PowerPoint's
	// 16:9 default.
	const CSS_DPI = 96
	const ptPerPx = (img) => 72 / (img.dpi || CSS_DPI)
	const SLIDE_WIDTH_PT = 960
	const SLIDE_HEIGHT_PT = 540
	const SLIDE_MARGIN_PT = 24
	// Shape types that own a text frame; reading textFrame on an Image throws.
	const TEXT_TYPES = new Set(["TextBox", "GeometricShape", "Placeholder"])

	const api = { fillImage: false, selectedShapes: false, shared: false, svgCoercion: false }

	// ---- UI helpers ---------------------------------------------------------

	const log = (message) => {
		const line = `${new Date().toLocaleTimeString()}  ${message}`
		els.log.textContent = `${line}\n${els.log.textContent}`.split("\n").slice(0, 60).join("\n")
	}

	/** A status line; an empty message hides it. */
	const setStatus = (el, message, kind) => {
		el.textContent = message
		el.className = `status${kind ? ` ${kind}` : ""}`
		el.hidden = !message
	}

	const setSummary = (message, kind) => {
		els.summary.textContent = message
		els.summary.className = `hint${kind ? ` ${kind}` : ""}`
	}

	const clockTime = (date) => date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })

	const errorText = (error) => {
		if (!error) return "unknown error"
		const debug = error.debugInfo ? ` [${error.debugInfo.code || ""} ${error.debugInfo.errorLocation || ""}]` : ""
		return `${error.message || String(error)}${debug}`
	}

	// One deck operation at a time (see the header). `laneBusy` lets the 2 s
	// link scan skip a tick instead of queueing behind a refresh.
	let lane = Promise.resolve()
	let laneBusy = false
	const exclusive = (fn) => {
		const run = lane.then(async () => {
			laneBusy = true
			try {
				return await fn()
			} finally {
				laneBusy = false
			}
		})
		lane = run.catch(() => {})
		return run
	}

	const readPref = (key, fallback) => {
		try {
			const raw = localStorage.getItem(key)
			return raw === null ? fallback : raw === "1"
		} catch {
			return fallback
		}
	}
	const writePref = (key, value) => {
		try {
			localStorage.setItem(key, value ? "1" : "0")
		} catch {
			/* private mode etc. — the checkbox still works for this session */
		}
	}

	// ---- geometry -----------------------------------------------------------

	const aspect = (img) => (img.width && img.height ? img.height / img.width : 9 / 16)

	/** Natural size of the picture in points — ALWAYS 1:1, never shrunk to
	 *  fit, so point sizes match Zafiro. Centred on the slide; a figure larger
	 *  than the slide is pinned to the top-left margin instead and the status
	 *  line says so (size the canvas in Zafiro, Export → size, to fit). */
	const defaultGeometry = (img) => {
		const width = (img.width || 640) * ptPerPx(img)
		const height = (img.height || 360) * ptPerPx(img)
		const fits = fitsSlide({ width, height })
		return {
			left: fits ? (SLIDE_WIDTH_PT - width) / 2 : SLIDE_MARGIN_PT,
			top: fits ? (SLIDE_HEIGHT_PT - height) / 2 : SLIDE_MARGIN_PT,
			width,
			height,
		}
	}

	const fitsSlide = (g) =>
		g.width <= SLIDE_WIDTH_PT - 2 * SLIDE_MARGIN_PT && g.height <= SLIDE_HEIGHT_PT - 2 * SLIDE_MARGIN_PT

	const describeSize = (g) => `${(g.width / 72).toFixed(1)} × ${(g.height / 72).toFixed(1)} in`

	const shapeName = (id) => `Zafiro ${id}`

	/** Name and tag a figure's shape inside an open context (caller syncs):
	 *  its embed id, its picture format, and the picture's fingerprint. */
	const tagFigure = (shape, id, picture) => {
		shape.name = shapeName(id)
		shape.tags.add(Zafiro.TAG_KEY, id)
		shape.tags.add(FORMAT_TAG, picture.format)
		if (picture.hash) shape.tags.add(HASH_TAG, picture.hash)
	}

	// ---- which picture ------------------------------------------------------

	// The Vector | Picture choice for new figures.
	let vectorChoice = false
	const wantVector = () => vectorChoice && api.svgCoercion
	const showFormat = () => {
		els.formatVector.setAttribute("aria-pressed", String(wantVector()))
		els.formatPicture.setAttribute("aria-pressed", String(!wantVector()))
		els.formatVector.disabled = !api.svgCoercion
		els.formatHint.textContent = !api.svgCoercion
			? "This PowerPoint can only insert PNG pictures."
			: wantVector()
				? "Stays sharp at any size and in print. Drawn with this computer's fonts."
				: "A PNG picture: looks the same on every computer."
	}

	/** The picture to place for `id`, as the user's choice and the publish
	 *  allow: `{ format: "svg", text, … }` or `{ format: "png", base64, … }`,
	 *  plus `note` when the vector was wanted but the PNG had to stand in. */
	const fetchPicture = async (id, format) => {
		const vector = format ? format === "svg" : wantVector()
		if (vector) {
			try {
				return { format: "svg", ...(await Zafiro.fetchVector(id)) }
			} catch (error) {
				const why = error.status === 404 ? "no vector picture is published for it" : errorText(error)
				log(`vector ${id} unavailable (${why}); using the PNG`)
				return { format: "png", ...(await Zafiro.fetchImage(id)), note: `PNG instead of vector: ${why}.` }
			}
		}
		return { format: "png", ...(await Zafiro.fetchImage(id)) }
	}

	const formatLabel = (picture) => (picture.format === "svg" ? "vector" : "picture")

	// ---- placing a picture (preferred PNG path, PowerPointApi 1.8) -----------

	/** Add a picture-filled rectangle to `slide` inside an open context. The
	 *  caller syncs. PNG only — a fill can't hold an SVG. */
	const addPictureShape = (slide, id, img, geometry) => {
		const shape = slide.shapes.addGeometricShape(PowerPoint.GeometricShapeType.rectangle, geometry)
		shape.fill.setImage(img.base64)
		shape.lineFormat.visible = false
		tagFigure(shape, id, img)
		return shape
	}

	// ---- placing a picture by coercion (vector path; PNG fallback < 1.8) -----

	const setSelectedPicture = (picture, geometry) =>
		new Promise((resolve, reject) => {
			const svg = picture.format === "svg"
			Office.context.document.setSelectedDataAsync(
				svg ? picture.text : picture.base64,
				{
					coercionType: svg ? Office.CoercionType.XmlSvg : Office.CoercionType.Image,
					imageLeft: geometry.left,
					imageTop: geometry.top,
					imageWidth: geometry.width,
					imageHeight: geometry.height,
				},
				(result) => {
					if (result.status === Office.AsyncResultStatus.Failed) reject(result.error)
					else resolve()
				},
			)
		})

	/** Make `slideId` (a PowerPointApi id, "slideId#creationId") the current
	 *  slide, so a coercion insert lands on it. setSelectedSlides takes that
	 *  id form directly (PowerPointApi 1.5); the common-API goToByIdAsync
	 *  fallback wants only the numeric part — handing it the full id is "An
	 *  internal error has occurred". */
	const goToSlide = async (slideId) => {
		try {
			await PowerPoint.run(async (context) => {
				context.presentation.setSelectedSlides([slideId])
				await context.sync()
			})
			return
		} catch (error) {
			log(`setSelectedSlides failed (${errorText(error)}); trying goToByIdAsync`)
		}
		await new Promise((resolve, reject) => {
			Office.context.document.goToByIdAsync(String(slideId).split("#")[0], Office.GoToType.Slide, (result) => {
				if (result.status === Office.AsyncResultStatus.Failed) reject(result.error)
				else resolve()
			})
		})
	}

	/** The id of the slide the user is on. Throws when none is (e.g. the
	 *  slide sorter with nothing selected). */
	const currentSlideId = () =>
		PowerPoint.run(async (context) => {
			const slide = context.presentation.getSelectedSlides().getItemAt(0)
			slide.load("id")
			await context.sync()
			return slide.id
		})

	const shapeIdsOn = (slideId) =>
		PowerPoint.run(async (context) => {
			const shapes = context.presentation.slides.getItem(slideId).shapes
			shapes.load("items/id")
			await context.sync()
			return shapes.items.map((shape) => shape.id)
		})

	const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

	const deleteShape = (slideId, shapeId) =>
		PowerPoint.run(async (context) => {
			const shape = context.presentation.slides.getItem(slideId).shapes.getItemOrNullObject(shapeId)
			shape.load("id")
			await context.sync()
			if (shape.isNullObject) return
			shape.delete()
			await context.sync()
		})

	/** Best effort, after a coercion insert that couldn't be found on its
	 *  slide: the picture just inserted is the selection, wherever it landed.
	 *  Take it back off — but only a lone, untagged shape sitting exactly
	 *  where the picture was asked for. */
	const removeStrayInsert = async (geometry) => {
		try {
			await PowerPoint.run(async (context) => {
				const selected = context.presentation.getSelectedShapes()
				selected.load("items/id,items/left,items/top")
				await context.sync()
				if (selected.items.length !== 1) return
				const shape = selected.items[0]
				if (Math.abs(shape.left - geometry.left) > 1 || Math.abs(shape.top - geometry.top) > 1) return
				const tag = shape.tags.getItemOrNullObject(Zafiro.TAG_KEY)
				tag.load("value")
				await context.sync()
				if (!tag.isNullObject) return
				shape.delete()
				await context.sync()
				log("removed a picture that landed on the wrong slide")
			})
		} catch (error) {
			log(`couldn't remove a stray picture: ${errorText(error)}`)
		}
	}

	/** Coercion insert on the CURRENT slide (the caller has made `slideId`
	 *  current when it names one): coerce the picture in, then tag the shape
	 *  that wasn't on the slide before. Never the selection — see the header.
	 *  Throws, leaving any old figure in place and no untracked picture
	 *  behind, when the new shape can't be found and tagged. */
	const insertViaCoercion = async (id, picture, geometry, slideId) => {
		const target = await currentSlideId()
		// The switch to the figure's slide didn't take (a slide show, another
		// view): inserting now would drop the picture on whatever is showing.
		if (slideId && target !== slideId) {
			throw new Error("couldn't switch to the figure's slide; the figure was left as it was")
		}
		const before = new Set(await shapeIdsOn(target))
		await setSelectedPicture(picture, geometry)
		// Normally exactly one new shape; should the user have added a shape in
		// the same instant, the picture is the one at the geometry asked for.
		const offBy = (shape) => Math.abs(shape.left - geometry.left) + Math.abs(shape.top - geometry.top)
		// The new shape can take a moment to show up in the slide's shapes.
		let addedId = null
		for (let attempt = 0; attempt < 5 && !addedId; attempt += 1) {
			if (attempt > 0) await wait(250)
			addedId = await PowerPoint.run(async (context) => {
				const shapes = context.presentation.slides.getItem(target).shapes
				shapes.load("items/id,items/left,items/top")
				await context.sync()
				const added = shapes.items.filter((shape) => !before.has(shape.id))
				if (added.length === 0) return null
				return added.reduce((best, next) => (offBy(next) < offBy(best) ? next : best)).id
			})
		}
		if (!addedId) {
			await removeStrayInsert(geometry)
			throw new Error(
				"the new picture didn't land on its slide (another slide was selected mid-insert?); the figure was left as it was",
			)
		}
		try {
			await PowerPoint.run(async (context) => {
				tagFigure(context.presentation.slides.getItem(target).shapes.getItem(addedId), id, picture)
				await context.sync()
			})
		} catch (error) {
			// Untagged, it would never be refreshed or replaced: take it back.
			await deleteShape(target, addedId).catch(() => {})
			throw error
		}
	}

	/** Place `picture` for `id` on the current slide by whichever path fits
	 *  its format and this PowerPoint; `slideId` (optional) names the slide
	 *  — the fill path addresses it directly, the coercion path selects it
	 *  first. */
	const placePicture = async (id, picture, geometry, slideId) => {
		if (picture.format === "png" && api.fillImage) {
			await PowerPoint.run(async (context) => {
				const slide = slideId
					? context.presentation.slides.getItem(slideId)
					: context.presentation.getSelectedSlides().getItemAt(0)
				addPictureShape(slide, id, picture, geometry)
				await context.sync()
			})
			return
		}
		if (slideId) await goToSlide(slideId)
		await insertViaCoercion(id, picture, geometry, slideId)
	}

	// ---- Insert -------------------------------------------------------------

	const insertFromLink = async () => {
		const id = Zafiro.parseEmbedId(els.link.value)
		if (!id) {
			setStatus(els.insertStatus, "That doesn't look like a Zafiro link (no embed id in it).", "err")
			return
		}
		els.insert.disabled = true
		setStatus(els.insertStatus, "Fetching the picture…")
		try {
			const picture = await fetchPicture(id)
			const geometry = defaultGeometry(picture)
			await exclusive(async () => {
				const slideId = await currentSlideId().catch(() => null)
				await placePicture(id, picture, geometry)
				if (slideId) known.set(figureKey({ slideId, id }), { kind: "current" })
			})
			setStatus(
				els.insertStatus,
				`Inserted as ${formatLabel(picture)}, ${describeSize(geometry)}.` +
					(picture.note ? ` ${picture.note}` : "") +
					(fitsSlide(geometry)
						? ""
						: " That is larger than a 16:9 slide. To shrink it on the slide, drag a corner handle (text shrinks with it). To keep text at its Zafiro size, give the visual a smaller canvas in Zafiro — Aesthetics → Canvas size — and Republish."),
				"ok",
			)
			log(`insert ${id} ok (${picture.format}, ${Math.round(geometry.width)}×${Math.round(geometry.height)} pt)`)
			els.link.value = ""
			listFigures()
		} catch (error) {
			setStatus(els.insertStatus, `Insert failed: ${errorText(error)}`, "err")
			log(`insert ${id} FAILED: ${errorText(error)}`)
		} finally {
			els.insert.disabled = false
		}
	}

	// ---- Refresh ------------------------------------------------------------

	/** Every tagged figure in the deck, in slide order: { slideId,
	 *  slideNumber, shapeId, id, format, hash, geometry }; `format` is the
	 *  figure's picture format tag, "png"
	 *  when the figure predates it; `hash` its picture fingerprint, null when
	 *  it predates that. */
	const figuresOnSlide = async (context, slide, slideNumber) => {
		const shapes = slide.shapes
		shapes.load("items/id,items/left,items/top,items/width,items/height")
		await context.sync()
		const tags = shapes.items.map((shape) => shape.tags.getItemOrNullObject(Zafiro.TAG_KEY))
		const formats = shapes.items.map((shape) => shape.tags.getItemOrNullObject(FORMAT_TAG))
		const hashes = shapes.items.map((shape) => shape.tags.getItemOrNullObject(HASH_TAG))
		for (const tag of [...tags, ...formats, ...hashes]) tag.load("value")
		await context.sync()
		const figures = []
		shapes.items.forEach((shape, i) => {
			const tag = tags[i]
			if (tag.isNullObject) return
			const id = Zafiro.parseEmbedId(tag.value)
			if (!id) return
			const format = !formats[i].isNullObject && formats[i].value === "svg" ? "svg" : "png"
			figures.push({
				slideId: slide.id,
				slideNumber,
				shapeId: shape.id,
				id,
				format,
				hash: hashes[i].isNullObject ? null : hashes[i].value,
				geometry: { left: shape.left, top: shape.top, width: shape.width, height: shape.height },
			})
		})
		return figures
	}

	const collectFigures = () =>
		PowerPoint.run(async (context) => {
			const slides = context.presentation.slides
			slides.load("items/id")
			await context.sync()
			const figures = []
			for (const [slideIndex, slide] of slides.items.entries()) {
				for (const figure of await figuresOnSlide(context, slide, slideIndex + 1)) figures.push(figure)
			}
			return figures
		})

	// ---- stacked copies ------------------------------------------------------

	/** Two figures of one chart in the same place at the same width: one is
	 *  a leftover copy (see the header). Height is left out — a republish
	 *  with a new aspect ratio changes it. */
	const STACK_TOLERANCE_PT = 1
	const stacked = (a, b) =>
		a.slideId === b.slideId &&
		a.id === b.id &&
		["left", "top", "width"].every((side) => Math.abs(a.geometry[side] - b.geometry[side]) <= STACK_TOLERANCE_PT)

	/** Split `figures` (slide order, back to front within a slide) into the
	 *  ones to keep and the stacked copies to remove. Of a stack, the copy
	 *  holding the current picture stays (`currentHash(figure)`), the
	 *  front-most when several or none do — the same pick whoever runs it. */
	const splitStacks = (figures, currentHash) => {
		const stacks = []
		for (const figure of figures) {
			const stack = stacks.find((members) => stacked(members[0], figure))
			if (stack) stack.push(figure)
			else stacks.push([figure])
		}
		const keep = new Set()
		for (const members of stacks) {
			const fresh = members.filter((figure) => figure.hash && figure.hash === currentHash(figure))
			const pool = fresh.length > 0 ? fresh : members
			keep.add(pool[pool.length - 1])
		}
		return { kept: figures.filter((figure) => keep.has(figure)), extras: figures.filter((figure) => !keep.has(figure)) }
	}

	/** Remove the stacked copies among `figures`; → the figures that stay. */
	const removeStackedCopies = async (figures, currentHash) => {
		const { kept, extras } = splitStacks(figures, currentHash)
		for (const extra of extras) {
			try {
				await deleteShape(extra.slideId, extra.shapeId)
				log(`slide ${extra.slideNumber}, ${extra.id}: removed a stacked copy`)
			} catch (error) {
				log(`slide ${extra.slideNumber}, ${extra.id}: couldn't remove a stacked copy: ${errorText(error)}`)
			}
		}
		return kept
	}

	/** Just before a figure is replaced: is it still on its slide, and has
	 *  someone else's copy of the add-in already put the new picture there?
	 *  → "gone" | "replaced" | "stale". */
	const recheck = (figure, picture) =>
		PowerPoint.run(async (context) => {
			const slide = context.presentation.slides.getItem(figure.slideId)
			slide.load("id")
			const onSlide = await figuresOnSlide(context, slide, figure.slideNumber)
			if (!onSlide.some((other) => other.shapeId === figure.shapeId)) return "gone"
			const replaced = onSlide.some(
				(other) =>
					other.shapeId !== figure.shapeId && stacked(other, figure) && picture.hash && other.hash === picture.hash,
			)
			return replaced ? "replaced" : "stale"
		})

	/** Bring one figure up to date with `picture`. → "current" (same
	 *  picture, untouched), "swapped" (fill replaced in place) or
	 *  "reinserted" (new shape on the figure's slide, old one deleted — the
	 *  user's slide selection moved). */
	const refreshOne = async (figure, picture) => {
		if (picture.hash && figure.hash === picture.hash) return "current"
		const { geometry } = figure
		const wantHeight = geometry.width * aspect(picture)
		const aspectChanged = Math.abs(wantHeight - geometry.height) / Math.max(geometry.height, 1) > 0.01
		// A PNG figure on a PNG-capable fill: swap the fill in place (keeps
		// z-order, name, tags). Everything else — a vector figure, a PNG
		// standing in for a vector, no 1.8 — re-inserts at the old geometry
		// on that slide, then drops the old shape.
		if (figure.format === "png" && picture.format === "png" && api.fillImage) {
			await PowerPoint.run(async (context) => {
				const shape = context.presentation.slides.getItem(figure.slideId).shapes.getItem(figure.shapeId)
				shape.fill.setImage(picture.base64)
				if (aspectChanged) shape.height = wantHeight
				if (picture.hash) shape.tags.add(HASH_TAG, picture.hash)
				await context.sync()
			})
			return "swapped"
		}
		// Someone else's copy of the add-in may have replaced it since the
		// figures were listed (see the header): then nothing is inserted.
		const state = await recheck(figure, picture)
		if (state === "gone") return "current"
		if (state === "replaced") {
			await deleteShape(figure.slideId, figure.shapeId)
			return "swapped"
		}
		// placePicture throws if the new picture can't be placed AND tagged,
		// so the old figure is only deleted once its replacement is tracked.
		await placePicture(
			figure.id,
			picture,
			{ ...geometry, height: aspectChanged ? wantHeight : geometry.height },
			figure.slideId,
		)
		await deleteShape(figure.slideId, figure.shapeId)
		return "reinserted"
	}

	const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`

	// ---- the figure list ----------------------------------------------------

	/** What the last check found for a figure, by slide + chart:
	 *  { kind: "current" | "updated" | "waiting" | "gone" | "failed",
	 *    at?: Date (updated), detail?: string (failed) }.
	 *  No entry = not checked yet. */
	const known = new Map()
	const figureKey = (figure) => `${figure.slideId}:${figure.id}`
	/** Chart names by embed id, for this session; refetched after an update
	 *  (a republish can rename the chart). */
	const names = new Map()
	let lastChecked = null

	const fallbackName = (id) => `Chart ${id.slice(0, 8)}`

	const ROW = {
		current: { tone: "good", icon: "ok", state: () => "Up to date" },
		updated: { tone: "good", icon: "ok", state: (found) => `Updated ${clockTime(found.at)}` },
		waiting: {
			tone: "waiting",
			icon: "waiting",
			state: () => "Waiting for its picture",
			help: () =>
				"It was republished and its picture hasn't arrived yet. If this stays, publish it again in Zafiro.",
		},
		gone: {
			tone: "problem",
			icon: "problem",
			state: () => "No longer published",
			help: () => "Publish it again in Zafiro, or delete the figure from the slide.",
			goTo: true,
		},
		failed: {
			tone: "problem",
			icon: "problem",
			state: () => "Couldn't update",
			help: (found) => found.detail,
			goTo: true,
		},
	}

	const el = (tag, className, text) => {
		const node = document.createElement(tag)
		if (className) node.className = className
		if (text !== undefined) node.textContent = text
		return node
	}

	const icon = (name, label) => {
		const svg = $(`icon-${name}`).content.firstElementChild.cloneNode(true)
		svg.setAttribute("role", "img")
		svg.setAttribute("aria-label", label)
		return svg
	}

	const showSlide = (figure) =>
		exclusive(() => goToSlide(figure.slideId)).catch((error) =>
			log(`couldn't go to slide ${figure.slideNumber}: ${errorText(error)}`),
		)

	const figureRow = (figure) => {
		const found = known.get(figureKey(figure))
		const row = found ? ROW[found.kind] : null
		const item = el("li", `figure${row ? ` ${row.tone}` : ""}`)
		const head = el("div", "figure-head")
		const number = el("span", "slide-number", String(figure.slideNumber))
		number.setAttribute("aria-label", `Slide ${figure.slideNumber}`)
		const text = el("div", "grow")
		text.append(
			el("span", "figure-name", names.get(figure.id) || fallbackName(figure.id)),
			el("span", "hint figure-state", row ? row.state(found) : "Not checked yet"),
		)
		head.append(number, text)
		if (row) head.append(icon(row.icon, row.state(found)))
		item.append(head)
		if (row && row.help) item.append(el("span", "figure-help", row.help(found)))
		if (row && row.goTo) {
			const go = el("button", "link", `Go to slide ${figure.slideNumber}`)
			go.type = "button"
			go.addEventListener("click", () => showSlide(figure))
			item.append(go)
		}
		return item
	}

	const summarize = (figures) => {
		const total = figures.length
		if (total === 0) return ["No Zafiro figures in this deck yet."]
		const kinds = figures.map((figure) => (known.get(figureKey(figure)) || {}).kind)
		const count = (...wanted) => kinds.filter((kind) => wanted.includes(kind)).length
		const problems = count("gone", "failed")
		const waiting = count("waiting")
		const unchecked = count(undefined)
		const checked = lastChecked ? ` · checked ${clockTime(lastChecked)}` : ""
		if (problems > 0) return [`${problems} of ${total} couldn't update${checked}`, "err"]
		if (waiting > 0) return [`${waiting} of ${total} waiting for a picture${checked}`]
		if (unchecked === total) return [`${plural(total, "figure")} · not checked yet`]
		if (unchecked > 0) return [`${unchecked} of ${total} not checked yet${checked}`]
		return [`${total === 1 ? "Up to date" : `All ${total} up to date`}${checked}`]
	}

	const drawFigures = (figures) => {
		els.figures.replaceChildren(...figures.map(figureRow))
		els.figures.hidden = figures.length === 0
		setSummary(...summarize(figures))
	}

	/** Show `figures` as the list: at once with the names already known,
	 *  then again once the missing ones have been fetched. */
	let drawn = 0
	const showFigures = async (figures) => {
		const turn = ++drawn
		const live = new Set(figures.map(figureKey))
		for (const key of known.keys()) if (!live.has(key)) known.delete(key)
		drawFigures(figures)
		const missing = [...new Set(figures.map((figure) => figure.id))].filter((id) => !names.has(id))
		if (missing.length === 0) return
		await Promise.all(
			missing.map(async (id) => {
				const info = await Zafiro.fetchChartInfo(id)
				if (info.name) names.set(id, info.name)
			}),
		)
		if (turn === drawn) drawFigures(figures)
	}

	/** Re-list the deck's figures without checking their pictures (after an
	 *  insert or a converted link, and when the pane opens). */
	const listFigures = async () => {
		try {
			await showFigures(await collectFigures())
		} catch (error) {
			log(`listing figures failed: ${errorText(error)}`)
		}
	}

	/** Why a picture couldn't be fetched, as a `known` entry (see the header
	 *  for waiting vs gone). */
	const fetchProblem = async (id, error) => {
		if (error && error.status === 404) {
			const info = await Zafiro.fetchChartInfo(id)
			if (info.name) names.set(id, info.name)
			return { kind: info.published ? "waiting" : "gone" }
		}
		return { kind: "failed", detail: errorText(error) }
	}

	/** Record what a check found; a change of outcome gets a log line (a
	 *  figure that stays failed doesn't repeat every 30 s). */
	const record = (figure, found) => {
		const key = figureKey(figure)
		const before = known.get(key)
		if (found.kind !== "current" && found.kind !== "updated" && (!before || before.kind !== found.kind)) {
			log(`slide ${figure.slideNumber}, ${figure.id}: ${ROW[found.kind].state(found)}${found.detail ? ` — ${found.detail}` : ""}`)
		}
		// An unchanged figure keeps its "Updated 9:43" from earlier.
		if (found.kind === "current" && before && before.kind === "updated") return
		known.set(key, found)
	}

	let refreshing = false
	const refreshAll = (trigger) => {
		if (refreshing) return Promise.resolve()
		refreshing = true
		els.refresh.disabled = true
		return exclusive(() => refreshFigures(trigger)).finally(() => {
			refreshing = false
			els.refresh.disabled = false
		})
	}

	const refreshFigures = async (trigger) => {
		try {
			const listed = await collectFigures()
			let figures = listed
			if (figures.length === 0) {
				lastChecked = new Date()
				await showFigures(figures)
				return
			}
			if (trigger === "manual") setSummary(`Checking ${plural(figures.length, "figure")}…`)
			// One fetch per (id, format): a vector figure wants image.svg, a PNG
			// figure image.png; the format sticks to the figure.
			const wanted = [...new Set(figures.map((f) => `${f.format}:${f.id}`))]
			const pictures = new Map()
			const problems = new Map()
			for (const key of wanted) {
				const [format, id] = key.split(":")
				try {
					pictures.set(key, await fetchPicture(id, format))
				} catch (error) {
					problems.set(key, await fetchProblem(id, error))
				}
			}
			const currentHash = (figure) => (pictures.get(`${figure.format}:${figure.id}`) || {}).hash
			figures = await removeStackedCopies(listed, currentHash)
			// Where the user is, so a re-insert (which selects the figure's
			// slide) can hand the slide back afterwards.
			const home = await currentSlideId().catch(() => null)
			let updated = 0
			let current = 0
			let moved = false
			for (const figure of figures) {
				const key = `${figure.format}:${figure.id}`
				const picture = pictures.get(key)
				if (!picture) {
					record(figure, problems.get(key))
					continue
				}
				try {
					const outcome = await refreshOne(figure, picture)
					if (outcome === "current") {
						current += 1
						record(figure, { kind: "current" })
					} else {
						updated += 1
						record(figure, { kind: "updated", at: new Date() })
						names.delete(figure.id)
					}
					if (outcome === "reinserted") moved = true
				} catch (error) {
					record(figure, { kind: "failed", detail: errorText(error) })
				}
			}
			if (moved && home) {
				await goToSlide(home).catch((error) => log(`couldn't return to the slide you were on: ${errorText(error)}`))
			}
			lastChecked = new Date()
			await showFigures(figures)
			log(
				`refresh (${trigger}): ${updated} updated, ${current} current, ${figures.length - updated - current} failed`,
			)
		} catch (error) {
			setSummary(`Refresh failed: ${errorText(error)}`, "err")
			log(`refresh (${trigger}) FAILED: ${errorText(error)}`)
		}
	}

	let refreshTimer = null
	const setAutoRefresh = (on) => {
		writePref(PREFS.autoRefresh, on)
		if (refreshTimer) clearInterval(refreshTimer)
		refreshTimer = on ? setInterval(() => refreshAll("auto"), REFRESH_EVERY_MS) : null
		log(`auto-refresh ${on ? "on" : "off"}`)
	}

	// ---- Auto-convert pasted links -----------------------------------------

	/** The trimmed text must be ONLY a Zafiro link: one token, no other words,
	 *  and either a URL carrying an embed id or the bare id. */
	const linkOnly = (text) => {
		const trimmed = (text || "").trim()
		if (!trimmed || /\s/.test(trimmed)) return null
		const id = Zafiro.parseEmbedId(trimmed)
		if (!id) return null
		if (!/^https?:\/\//i.test(trimmed) && trimmed.toLowerCase() !== id) return null
		return id
	}

	/** Text shapes on the current slide whose whole text is a Zafiro link. */
	const findLinkShapes = () =>
		PowerPoint.run(async (context) => {
			const slide = context.presentation.getSelectedSlides().getItemAt(0)
			slide.load("id")
			const shapes = slide.shapes
			shapes.load("items/id,items/type,items/left,items/top,items/width,items/height")
			await context.sync()
			const textual = shapes.items.filter((shape) => TEXT_TYPES.has(shape.type))
			const frames = textual.map((shape) => shape.textFrame.load("hasText,textRange/text"))
			await context.sync()
			const found = []
			textual.forEach((shape, i) => {
				const frame = frames[i]
				if (!frame.hasText) return
				const id = linkOnly(frame.textRange.text)
				if (!id) return
				found.push({
					slideId: slide.id,
					shapeId: shape.id,
					id,
					geometry: { left: shape.left, top: shape.top, width: shape.width, height: shape.height },
				})
			})
			return found
		})

	let converting = false
	const convertLinksOnCurrentSlide = async () => {
		// A refresh or insert in flight: skip this tick (the scan repeats
		// every 2 s) rather than queue behind it.
		if (converting || laneBusy || !els.autoConvert.checked) return
		converting = true
		try {
			await exclusive(convertLinks)
		} finally {
			converting = false
		}
	}

	const convertLinks = async () => {
		try {
			const candidates = await findLinkShapes()
			for (const candidate of candidates) {
				const { id, geometry } = candidate
				try {
					const picture = await fetchPicture(id)
					const placed = { left: geometry.left, top: geometry.top, width: geometry.width, height: geometry.width * aspect(picture) }
					await placePicture(id, picture, placed, candidate.slideId)
					await PowerPoint.run(async (context) => {
						context.presentation.slides.getItem(candidate.slideId).shapes.getItem(candidate.shapeId).delete()
						await context.sync()
					})
					known.set(figureKey({ slideId: candidate.slideId, id }), { kind: "current" })
					// The new figure shows up in the list; only a stand-in PNG
					// needs words here.
					setStatus(els.convertStatus, picture.note || "")
					log(`convert ${id} ok (${picture.format})`)
					listFigures()
				} catch (error) {
					setStatus(els.convertStatus, `Couldn't convert a pasted link: ${errorText(error)}`, "err")
					log(`convert ${id} FAILED: ${errorText(error)}`)
				}
			}
		} catch (error) {
			// No slide selected (e.g. slide sorter) or a text frame we misjudged:
			// not worth a red status every 2 s, just a log line.
			log(`convert scan skipped: ${errorText(error)}`)
		}
	}

	let convertTimer = null
	let convertDebounce = null
	const onSelectionChanged = () => {
		clearTimeout(convertDebounce)
		convertDebounce = setTimeout(convertLinksOnCurrentSlide, 300)
	}
	const setAutoConvert = (on) => {
		writePref(PREFS.autoConvert, on)
		if (convertTimer) clearInterval(convertTimer)
		convertTimer = on ? setInterval(convertLinksOnCurrentSlide, CONVERT_POLL_MS) : null
		const doc = Office.context.document
		if (on) {
			doc.addHandlerAsync(Office.EventType.DocumentSelectionChanged, onSelectionChanged, (result) => {
				if (result.status === Office.AsyncResultStatus.Failed) log(`selection handler: ${errorText(result.error)}`)
			})
			convertLinksOnCurrentSlide()
		} else {
			doc.removeHandlerAsync(Office.EventType.DocumentSelectionChanged, { handler: onSelectionChanged }, () => {})
		}
		if (!on) setStatus(els.convertStatus, "")
		log(`auto-convert ${on ? "on" : "off"}`)
	}

	// ---- boot ---------------------------------------------------------------

	/** The add-in can't run here: say so at the top of the pane. */
	const cannotRun = (message) => {
		els.notice.textContent = message
		els.notice.hidden = false
		setSummary("")
	}

	const copyLog = async () => {
		const text = els.log.textContent
		try {
			await navigator.clipboard.writeText(text)
		} catch {
			// No clipboard permission in this webview: copy the selection.
			const range = document.createRange()
			range.selectNodeContents(els.log)
			const selection = window.getSelection()
			selection.removeAllRanges()
			selection.addRange(range)
			document.execCommand("copy")
			selection.removeAllRanges()
		}
		els.copyLog.textContent = "Copied"
		setTimeout(() => (els.copyLog.textContent = "Copy log"), 1500)
	}

	Office.onReady((info) => {
		els.copyLog.addEventListener("click", copyLog)
		if (info.host !== Office.HostType.PowerPoint) {
			cannotRun(`This add-in is for PowerPoint (host: ${info.host || "none"}).`)
			return
		}
		const req = Office.context.requirements
		api.fillImage = req.isSetSupported("PowerPointApi", "1.8")
		api.selectedShapes = req.isSetSupported("PowerPointApi", "1.5")
		api.shared = req.isSetSupported("SharedRuntime", "1.1")
		api.svgCoercion = req.isSetSupported("ImageCoercion", "1.2")
		if (!api.fillImage && !api.selectedShapes) {
			cannotRun("This PowerPoint is too old for Zafiro figures. Update PowerPoint and reopen this pane.")
			return
		}
		els.env.textContent = [
			`PowerPoint on ${info.platform}`,
			api.fillImage ? "picture-fill refresh (PowerPointApi 1.8)" : "re-insert refresh (PowerPointApi 1.5)",
			api.svgCoercion ? "vector pictures (ImageCoercion 1.2)" : "no vector pictures (ImageCoercion 1.2 missing)",
			api.shared ? "shared runtime" : "no shared runtime: watchers stop when the pane closes",
			`build ${BUILD}`,
		].join(" · ")

		els.insert.disabled = false
		els.refresh.disabled = false
		els.insert.addEventListener("click", insertFromLink)
		els.link.addEventListener("keydown", (event) => {
			if (event.key === "Enter") insertFromLink()
		})
		els.refresh.addEventListener("click", () => refreshAll("manual"))
		els.autoRefresh.addEventListener("change", () => setAutoRefresh(els.autoRefresh.checked))
		els.autoConvert.addEventListener("change", () => setAutoConvert(els.autoConvert.checked))

		vectorChoice = api.svgCoercion && readPref(PREFS.vector, true)
		showFormat()
		const chooseFormat = (vector) => {
			vectorChoice = vector
			writePref(PREFS.vector, vector)
			showFormat()
			log(`new figures insert as ${vector ? "vector" : "picture"}`)
		}
		els.formatVector.addEventListener("click", () => chooseFormat(true))
		els.formatPicture.addEventListener("click", () => chooseFormat(false))

		els.autoRefresh.checked = readPref(PREFS.autoRefresh, false)
		if (els.autoRefresh.checked) setAutoRefresh(true)
		els.autoConvert.checked = readPref(PREFS.autoConvert, true)
		if (els.autoConvert.checked) setAutoConvert(true)

		// The list fills in as the pane opens: checked straight away when
		// figures are kept current, otherwise listed and left alone until
		// Refresh is clicked.
		if (els.autoRefresh.checked) refreshAll("open")
		else listFigures()

		// Keep the shared runtime loading with the document so the watchers run
		// even before the pane is opened (SharedRuntime 1.1; feature-detected).
		if (api.shared && Office.addin && typeof Office.addin.setStartupBehavior === "function") {
			Office.addin
				.setStartupBehavior(Office.StartupBehavior.load)
				.then(() => log("startup behavior: load with document"))
				.catch((error) => log(`startup behavior not set: ${errorText(error)}`))
		}
	})
})()
