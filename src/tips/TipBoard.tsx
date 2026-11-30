import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

import { INFO_TIPS_TOGGLE_ATTR } from "./infoTips"
import { Button } from "../components/ui/Button"
import { MARKER_SIZE, layoutMarkers, markerOffsetFor, type Rect } from "./bubbleLayout"
import {
	SAVED_MARKER_OFFSETS,
	isArranging,
	markerOffsetsFile,
	readMarkerDraft,
	setArranging,
	writeMarkerDraft,
	type MarkerOffset,
} from "./markerArrange"
import { TipBubble, rectOf } from "./TipBubble"
import { findAnchor, menuOpen, openDialog, targetRect } from "./tipDom"
import { tipsForView, type BoardTip } from "./tipEngine"
import { TIP_MOMENTS, type TipPage } from "./tips"

/** How often to look for anchors that came into view or went away. */
const POLL_MS = 200
/** Arranging: a press that moves this far is a drag, not a click. */
const DRAG_PX = 3

type Drag = {
	anchor: string
	x: number
	y: number
	/** Where the marker and its control were when the drag began. */
	spot: { top: number; left: number }
	rect: Rect
	moved: boolean
}

type Found = { tip: BoardTip; el: Element }

const sameFound = (a: readonly Found[], b: readonly Found[]) =>
	a.length === b.length &&
	a.every((f, i) => {
		const g = b[i]
		return (
			g !== undefined &&
			f.el === g.el &&
			f.tip.anchor === g.tip.anchor &&
			f.tip.bodies.length === g.tip.bodies.length &&
			f.tip.bodies.every((body, k) => body === g.tip.bodies[k])
		)
	})

const rectKey = (r: Rect) =>
	`${Math.round(r.top)},${Math.round(r.left)},${Math.round(r.width)},${Math.round(r.height)}`

/**
 * Info tips on "all" (header toggle): a small "?" marker on every control
 * in the current view that has a helper tip. Clicking a marker opens that
 * tip's bubble, one at a time; clicking it again, the bubble's check or
 * Escape closes it. Only anchors already on screen get a marker; the
 * markers follow scrolling and pick up controls as they come into view.
 * Steps aside while a menu is open.
 *
 * On the dev server, with `?tips=arrange` the markers can also be dragged to a better spot
 * and the new placements copied out (markerArrange.ts).
 */
export const TipBoard = ({
	page,
	pathname,
	hasData,
	hasChart,
}: {
	page: TipPage
	pathname: string
	hasData: boolean
	hasChart: boolean
}) => {
	const [found, setFound] = useState<Found[]>([])
	const [paused, setPaused] = useState(false)
	/** The anchor whose tip is open. */
	const [open, setOpen] = useState<string | null>(null)
	const [spots, setSpots] = useState<ReadonlyMap<string, { top: number; left: number }>>(
		() => new Map()
	)

	// Arranging (`?tips=arrange`): this browser's dragged placements, over
	// the shipped ones.
	const [arrangeOn, setArrangingState] = useState(isArranging)
	// Dev server only; the constant lets a deployed build drop the code.
	const arranging = import.meta.env.DEV && arrangeOn
	const [draft, setDraft] = useState<Record<string, MarkerOffset>>(() =>
		isArranging() ? readMarkerDraft() : {}
	)
	const [copied, setCopied] = useState<"yes" | "failed" | null>(null)
	const drag = useRef<Drag | null>(null)
	const justDragged = useRef(false)
	const offsets = arranging ? { ...SAVED_MARKER_OFFSETS, ...draft } : SAVED_MARKER_OFFSETS
	const offsetsKey = arranging ? markerOffsetsFile(SAVED_MARKER_OFFSETS, draft) : ""
	const offsetsRef = useRef(offsets)
	useLayoutEffect(() => {
		offsetsRef.current = offsets
	})

	// Which tips have their anchor on screen right now.
	useEffect(() => {
		const check = () => {
			setPaused(menuOpen())
			const tips = tipsForView(TIP_MOMENTS, {
				page,
				pathname,
				dialog: openDialog(),
				hasData,
				hasChart,
			})
			const next = tips.flatMap((tip) => {
				const el = findAnchor(tip.anchor, true)
				return el ? [{ tip, el }] : []
			})
			setFound((prev) => (sameFound(prev, next) ? prev : next))
			// A tip whose control went away closes.
			setOpen((o) => (o !== null && next.some((f) => f.tip.anchor === o) ? o : null))
		}
		check()
		const id = window.setInterval(check, POLL_MS)
		return () => window.clearInterval(id)
	}, [page, pathname, hasData, hasChart])

	// The markers ride along with their anchors (a scroll, a tray resizing).
	useLayoutEffect(() => {
		if (paused || found.length === 0) return
		const toggle = document.querySelector(`[${INFO_TIPS_TOGGLE_ATTR}]`)
		const header = toggle?.closest("header") ?? null
		let frame = 0
		let last = ""
		const tick = () => {
			frame = window.requestAnimationFrame(tick)
			// A control scrolled partly under the header keeps its marker
			// below it (a dialog sits over the header, so not there).
			const floor = header && openDialog() === null ? rectOf(header).top + rectOf(header).height : 0
			const items = found.map((f) => ({
				anchor: targetRect(f.el),
				minTop: header?.contains(f.el) ? 0 : floor,
				offset: offsetsRef.current[f.tip.anchor],
			}))
			const vw = window.innerWidth
			const vh = window.innerHeight
			const key = [vw, vh, ...items.map((it) => `${rectKey(it.anchor)}/${it.minTop}`)].join(";")
			if (key === last) return
			last = key
			const placed = layoutMarkers(items, vw, vh)
			setSpots(
				new Map(
					found.flatMap((f, i) => {
						const spot = placed[i]
						return spot ? [[f.tip.anchor, spot] as const] : []
					})
				)
			)
		}
		tick()
		return () => window.cancelAnimationFrame(frame)
	}, [found, paused, offsetsKey])

	// Escape closes the open tip (a dialog's own Escape comes first).
	useEffect(() => {
		if (open === null) return
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || document.querySelector('[aria-modal="true"]')) return
			setOpen(null)
		}
		window.addEventListener("keydown", onKey)
		return () => window.removeEventListener("keydown", onKey)
	}, [open])

	const dragHandlers = (anchor: string) => ({
		onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
			const el = found.find((f) => f.tip.anchor === anchor)?.el
			const spot = spots.get(anchor)
			if (e.button !== 0 || !el || !spot) return
			justDragged.current = false
			drag.current = {
				anchor,
				x: e.clientX,
				y: e.clientY,
				spot,
				rect: targetRect(el),
				moved: false,
			}
			e.currentTarget.setPointerCapture(e.pointerId)
		},
		onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
			const d = drag.current
			if (!d || d.anchor !== anchor) return
			const dx = e.clientX - d.x
			const dy = e.clientY - d.y
			if (!d.moved && Math.hypot(dx, dy) < DRAG_PX) return
			d.moved = true
			setCopied(null)
			setDraft((prev) => {
				const next = {
					...prev,
					[anchor]: markerOffsetFor(d.rect, {
						top: d.spot.top + dy,
						left: d.spot.left + dx,
					}),
				}
				writeMarkerDraft(next)
				return next
			})
		},
		onPointerUp: () => {
			justDragged.current = drag.current?.moved ?? false
			drag.current = null
		},
		onPointerCancel: () => {
			drag.current = null
		},
	})

	const arrangeBar = import.meta.env.DEV && arranging
		? createPortal(
				<div
					role="region"
					aria-label="Arrange info tips"
					data-testid="info-tip-arrange"
					className="fixed bottom-3 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-3 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm shadow-lg vc-text dark:border-stone-600 dark:bg-stone-800"
				>
					<span>
						Drag any ? to move it.
						{copied === "yes" && " Copied."}
						{copied === "failed" && " Couldn't copy."}
					</span>
					<Button
						compact
						onClick={() => {
							const text = markerOffsetsFile(SAVED_MARKER_OFFSETS, draft)
							window.navigator.clipboard.writeText(text).then(
								() => setCopied("yes"),
								() => setCopied("failed")
							)
						}}
					>
						Copy positions
					</Button>
					<Button
						compact
						onClick={() => {
							setCopied(null)
							setDraft({})
							writeMarkerDraft({})
						}}
					>
						Undo my moves
					</Button>
					<Button
						compact
						onClick={() => {
							setArranging(false)
							setArrangingState(false)
						}}
					>
						Done
					</Button>
				</div>,
				document.body
			)
		: null

	if (paused || found.length === 0) return arrangeBar
	const opened = found.find((f) => f.tip.anchor === open)
	return createPortal(
		<div role="region" aria-label="Info tips">
			{found.map(({ tip }) => {
				const spot = spots.get(tip.anchor)
				if (!spot) return null
				const isOpen = tip.anchor === open
				return (
					<button
						key={tip.anchor}
						type="button"
						// Counts as part of the tips, not as something covering
						// the control (tipDom `inView`).
						data-tip-bubble
						data-testid="info-tip-marker"
						data-anchor={tip.anchor}
						title="Info tip"
						aria-label="Info tip"
						aria-expanded={isOpen}
						onClick={() => {
							// The click that ends a drag isn't a click.
							if (justDragged.current) {
								justDragged.current = false
								return
							}
							setOpen(isOpen ? null : tip.anchor)
						}}
						{...(import.meta.env.DEV && arranging ? dragHandlers(tip.anchor) : {})}
						className={`vc-toggle-on fixed z-[60] flex items-center justify-center rounded-full border text-xs leading-none font-bold shadow-md ring-2 ring-white dark:ring-stone-900 ${
							arranging ? "cursor-grab touch-none active:cursor-grabbing" : ""
						}`}
						style={{
							top: Math.round(spot.top),
							left: Math.round(spot.left),
							width: MARKER_SIZE,
							height: MARKER_SIZE,
						}}
					>
						?
					</button>
				)
			})}
			{opened && (
				<TipBubble
					key={opened.tip.anchor}
					bodies={opened.tip.bodies}
					placement={opened.tip.placement}
					anchor={opened.el}
					onNext={() => setOpen(null)}
					label="Info tip"
					testId="info-tip"
				/>
			)}
			{arrangeBar}
		</div>,
		document.body
	)
}
