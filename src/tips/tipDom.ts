/**
 * DOM lookups shared by the paced tips (TipHost) and the Info tips board
 * (TipBoard): which page this is, which dialog is open, and whether an
 * anchor is actually on screen.
 */
import type { Rect } from "./bubbleLayout"
import type { TipPage } from "./tips"

export const pageFor = (pathname: string): TipPage | null =>
	pathname === "/"
		? "library"
		: pathname.startsWith("/editor/")
			? "editor"
			: pathname.startsWith("/settings")
				? "settings"
				: null

/** Hidden from the eye: `visibility: hidden`, or faded out by itself or
 *  an ancestor (hover-only controls sit at opacity 0 until hovered). */
const invisible = (el: Element): boolean => {
	if (window.getComputedStyle(el).visibility === "hidden") return true
	for (let n: Element | null = el; n && n !== document.body; n = n.parentElement)
		if (window.getComputedStyle(n).opacity === "0") return true
	return false
}

/** Actually in view right now: the center of what shows of it
 *  (`targetRect`: a tall table shows only what its scroll box lets
 *  through) is inside the window and not covered by something else. */
const inView = (el: Element): boolean => {
	const r = targetRect(el)
	const x = r.left + r.width / 2
	const y = r.top + r.height / 2
	if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false
	// A tip bubble itself doesn't count as covering it.
	const hit = document
		.elementsFromPoint(x, y)
		.find((e) => !e.closest("[data-tip-bubble]"))
	return hit !== undefined && (hit === el || el.contains(hit))
}

/** The first rendered element carrying `data-tip="<anchor>"`. With
 *  `onScreen` it must already be in view (first-sight tips explain what
 *  the person is looking at, so they never scroll to find it). */
export const findAnchor = (anchor: string, onScreen = false): Element | null => {
	for (const el of document.querySelectorAll(`[data-tip="${anchor}"]`)) {
		const r = el.getBoundingClientRect()
		if (r.width > 0 && r.height > 0 && !invisible(el) && (!onScreen || inView(el)))
			return el
	}
	return null
}

/** The open dialog's tip name (Modal `tipDialog`), "other" for an
 *  unnamed one, or null when no dialog is open. */
export const openDialog = (): string | null => {
	const modal = document.querySelector('[aria-modal="true"]')
	if (modal) return modal.getAttribute("data-tip-dialog") ?? "other"
	return document.querySelector("dialog[open]") ? "other" : null
}

/** An open menu has the person's attention; tips stay out of its way. */
export const menuOpen = (): boolean => document.querySelector('[role="menu"]') !== null

// ── What a tip points at ──────────────────────────────────────────────
//
// The pink ring and the "?" marker go round what the person SEES, which
// is often smaller than the element's own box: a section heading is a
// full-width button with a few words at its left end, and a tall table
// shows only the part its scroll box lets through.

/** Elements that draw themselves, whatever their CSS says. */
const DRAWN = new Set(["IMG", "SVG", "CANVAS", "VIDEO", "IFRAME", "INPUT", "SELECT", "TEXTAREA"])
/** Past this many children an element is taken whole (a table, a list). */
const MAX_CHILDREN = 20
const MAX_DEPTH = 6
/** Only empty space of at least this much (px, per axis) is drawn in:
 *  a button's ordinary padding stays inside the ring. */
const SLACK = 40
/** Breathing room kept round the content on a drawn-in axis. */
const PAD = 4

const clear = (color: string) =>
	color === "transparent" || /^rgba\(.*,\s*0\)$/.test(color) || /\/\s*0\)$/.test(color)

/** Whether `el` paints a box of its own (fill, border or shadow). Judged
 *  once per element: a hover or pressed fill coming and going must not
 *  make the ring jump. */
const boxed = new WeakMap<Element, boolean>()
const paintsBox = (el: Element): boolean => {
	const known = boxed.get(el)
	if (known !== undefined) return known
	const cs = window.getComputedStyle(el)
	const border = (["Top", "Right", "Bottom", "Left"] as const).some(
		(side) =>
			cs[`border${side}Style`] !== "none" &&
			parseFloat(cs[`border${side}Width`]) > 0 &&
			!clear(cs[`border${side}Color`])
	)
	const is =
		DRAWN.has(el.tagName.toUpperCase()) ||
		border ||
		!clear(cs.backgroundColor) ||
		cs.backgroundImage !== "none" ||
		cs.boxShadow !== "none"
	boxed.set(el, is)
	return is
}

type Edges = { top: number; left: number; right: number; bottom: number }

const grown = (into: Edges | null, r: { top: number; left: number; right: number; bottom: number }): Edges =>
	into
		? {
				top: Math.min(into.top, r.top),
				left: Math.min(into.left, r.left),
				right: Math.max(into.right, r.right),
				bottom: Math.max(into.bottom, r.bottom),
			}
		: { top: r.top, left: r.left, right: r.right, bottom: r.bottom }

/** The box round everything visible inside `el`: its own box if it
 *  paints one, else its text and its children's, the same way down. */
const inkOf = (el: Element, depth: number): Edges | null => {
	const r = el.getBoundingClientRect()
	if (r.width <= 0 || r.height <= 0) return null
	if (depth > 0) {
		const cs = window.getComputedStyle(el)
		if (cs.visibility === "hidden" || cs.opacity === "0") return null
	}
	if (paintsBox(el) || depth >= MAX_DEPTH || el.children.length > MAX_CHILDREN)
		return grown(null, r)
	let ink: Edges | null = null
	for (const node of el.childNodes) {
		if (node.nodeType === 1) {
			const child = inkOf(node as Element, depth + 1)
			if (child) ink = grown(ink, child)
		} else if (node.nodeType === 3 && node.textContent?.trim()) {
			const range = document.createRange()
			range.selectNodeContents(node)
			const t = range.getBoundingClientRect()
			if (t.width > 0 && t.height > 0) ink = grown(ink, t)
		}
	}
	return ink
}

/** The element's box drawn in to its visible content, on each axis
 *  where that's a good deal smaller; never bigger than the element. */
export const tightRect = (el: Element): Rect => {
	const r = el.getBoundingClientRect()
	const ink = inkOf(el, 0)
	let top = r.top
	let left = r.left
	let right = r.right
	let bottom = r.bottom
	if (ink) {
		if (r.width - (ink.right - ink.left) > SLACK) {
			left = Math.max(r.left, ink.left - PAD)
			right = Math.min(r.right, ink.right + PAD)
		}
		if (r.height - (ink.bottom - ink.top) > SLACK) {
			top = Math.max(r.top, ink.top - PAD)
			bottom = Math.min(r.bottom, ink.bottom + PAD)
		}
	}
	return { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

/** What a tip points at: the element's visible content (`tightRect`),
 *  cut off where a scrolling ancestor hides it. */
export const targetRect = (el: Element): Rect => {
	const t = tightRect(el)
	let top = t.top
	let left = t.left
	let right = t.left + t.width
	let bottom = t.top + t.height
	for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
		const cs = window.getComputedStyle(n)
		const clipY = cs.overflowY !== "visible"
		const clipX = cs.overflowX !== "visible"
		if (!clipX && !clipY) continue
		const c = n.getBoundingClientRect()
		if (clipY) {
			top = Math.max(top, c.top)
			bottom = Math.min(bottom, c.bottom)
		}
		if (clipX) {
			left = Math.max(left, c.left)
			right = Math.min(right, c.right)
		}
	}
	// Clipped away entirely (mid-scroll): the plain box, as before.
	if (right <= left || bottom <= top) return t
	return { top, left, width: right - left, height: bottom - top }
}
