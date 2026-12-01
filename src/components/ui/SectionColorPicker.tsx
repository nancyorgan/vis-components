import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import {
	SECTION_COLORS,
	sectionColorSwatch,
	type SectionColor,
} from "../../contexts/chartBuilder/lib/sectionTints"

/** Gap between the section's name and the popover, px. */
const GAP = 8
/** Keep the popover this far inside the viewport edges, px. */
const MARGIN = 8

const clamp = (n: number, lo: number, hi: number) =>
	Math.min(hi, Math.max(lo, n))

/** The "Section color" popover: one round chip per color
 *  (lib/sectionTints.ts), the section's current one ringed. Picking a chip
 *  calls `onPick` and closes.
 *
 *  Rendered into a portal and positioned `fixed` under the section's name,
 *  like ColorPickerPopover: the sidebar scrolls (it would clip an absolute
 *  popover on the last section), and outside the section's `data-vc-tint`
 *  wrapper the popover keeps the neutral surface and purple focus ring
 *  rather than the section's re-pointed brand colors. Below the name when
 *  there's room, else above; follows the sidebar's scroll. At phone width
 *  the caption wraps onto its own line above the chips rather than pushing
 *  the popover past the screen edge.
 *
 *  Closes on a press outside it, Escape (focus goes back to the name), Tab
 *  past either end, or focus leaving. Opened from the keyboard
 *  (`focusOnOpen`), focus lands on the current color's chip; the arrow
 *  keys, Home / End and Tab move between chips. */
export const SectionColorPicker = ({
	anchorRef,
	title,
	current,
	onPick,
	onClose,
	focusOnOpen,
}: {
	/** The section's header button the popover hangs off. */
	anchorRef: React.RefObject<HTMLElement>
	/** The section's title — names the group ("Legend section color"). */
	title: string
	current: SectionColor
	onPick: (color: SectionColor) => void
	onClose: () => void
	/** Opened from the keyboard: move focus to the current color's chip. */
	focusOnOpen: boolean
}) => {
	const popoverRef = useRef<HTMLDivElement>(null)
	const chipRefs = useRef<(HTMLButtonElement | null)[]>([])

	// ----- placement --------------------------------------------------------
	const [pos, setPos] = useState({ top: 0, left: 0 })
	const place = () => {
		const anchor = anchorRef.current
		const popover = popoverRef.current
		if (!anchor || !popover) return
		const r = anchor.getBoundingClientRect()
		const w = popover.offsetWidth
		const h = popover.offsetHeight
		// The part of the page actually on screen. On a phone whose page runs
		// wider than the screen, the layout viewport (what `fixed` and
		// `innerHeight` go by) grows past it, so measure the visual one.
		const vv = window.visualViewport
		const viewLeft = vv?.offsetLeft ?? 0
		const viewTop = vv?.offsetTop ?? 0
		const vw = vv?.width ?? document.documentElement.clientWidth
		const vh = vv?.height ?? window.innerHeight
		const minLeft = viewLeft + MARGIN
		const left = clamp(r.left, minLeft, Math.max(minLeft, viewLeft + vw - w - MARGIN))
		let top = r.bottom + GAP
		if (top + h > viewTop + vh - MARGIN) top = r.top - GAP - h
		if (top < viewTop + MARGIN) top = viewTop + MARGIN
		setPos((p) => (p.top === top && p.left === left ? p : { top, left }))
	}
	// Before first paint, so the popover never flashes at (0, 0).
	// eslint-disable-next-line react-hooks/exhaustive-deps -- place reads refs only
	useLayoutEffect(place, [])
	useEffect(() => {
		// `scroll` doesn't bubble; capture catches the sidebar scrolling the
		// name away, and the popover follows it.
		document.addEventListener("scroll", place, true)
		window.addEventListener("resize", place)
		return () => {
			document.removeEventListener("scroll", place, true)
			window.removeEventListener("resize", place)
		}
	})

	// ----- closing ----------------------------------------------------------
	const closeToAnchor = () => {
		anchorRef.current?.focus({ preventScroll: true })
		onClose()
	}
	useEffect(() => {
		// A press anywhere else closes — the section's own name included, so
		// a click there closes the popover and opens / closes the section as
		// usual (and a new hold re-opens it).
		const onPointerDown = (e: PointerEvent) => {
			if (popoverRef.current?.contains(e.target as Node)) return
			onClose()
		}
		// Document-level so Escape works wherever focus is (a pointer user's
		// focus stays on the name). Capture + stopPropagation keeps the same
		// key from also closing a dialog that might host the sidebar.
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return
			e.stopPropagation()
			closeToAnchor()
		}
		document.addEventListener("pointerdown", onPointerDown, true)
		document.addEventListener("keydown", onKeyDown, true)
		return () => {
			document.removeEventListener("pointerdown", onPointerDown, true)
			document.removeEventListener("keydown", onKeyDown, true)
		}
	})
	const closeIfFocusLeft = (e: React.FocusEvent) => {
		const next = e.relatedTarget as Node | null
		if (
			next &&
			(popoverRef.current?.contains(next) || anchorRef.current?.contains(next))
		)
			return
		onClose()
	}

	// ----- focus + keys -----------------------------------------------------
	const currentIndex = Math.max(
		0,
		SECTION_COLORS.findIndex((c) => c.id === current)
	)
	useEffect(() => {
		if (focusOnOpen)
			chipRefs.current[currentIndex]?.focus({ preventScroll: true })
		// Only when the popover opens (or turns into a keyboard one) — not
		// on every pick.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [focusOnOpen])
	const focusChip = (i: number) => {
		const n = SECTION_COLORS.length
		chipRefs.current[(i + n) % n]?.focus({ preventScroll: true })
	}
	const onChipKeyDown = (e: React.KeyboardEvent, i: number) => {
		const last = SECTION_COLORS.length - 1
		switch (e.key) {
			case "ArrowRight":
			case "ArrowDown":
				focusChip(i + 1)
				break
			case "ArrowLeft":
			case "ArrowUp":
				focusChip(i - 1)
				break
			case "Home":
				focusChip(0)
				break
			case "End":
				focusChip(last)
				break
			case "Tab":
				if (e.shiftKey && i === 0) {
					// Back off the first chip: to the section's name, which
					// the popover hangs off.
					e.preventDefault()
					closeToAnchor()
				} else if (!e.shiftKey && i === last) {
					// On past the last chip: hand focus to the name and let
					// the browser's own Tab carry on to whatever follows it.
					closeToAnchor()
				}
				return
			default:
				return
		}
		e.preventDefault()
	}

	const pick = (color: SectionColor) => {
		// A keyboard pick would otherwise drop focus on <body> as the
		// popover unmounts.
		const focusInside = popoverRef.current?.contains(document.activeElement)
		onPick(color)
		if (focusInside) anchorRef.current?.focus({ preventScroll: true })
		onClose()
	}

	return createPortal(
		<div
			ref={popoverRef}
			role="group"
			aria-label={`${title} section color`}
			style={{ position: "fixed", top: pos.top, left: pos.left, zIndex: 50 }}
			className="flex w-max max-w-[calc(100vw-1rem)] flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-md border border-stone-200 bg-white px-2.5 py-2 shadow-lg transition-[opacity,translate] duration-150 ease-out starting:-translate-y-1 starting:opacity-0 motion-reduce:transition-none dark:border-stone-700 dark:bg-stone-800"
		>
			{/* The group's label already says it; this is for the eye. */}
			<span aria-hidden className="vc-muted text-xs font-medium whitespace-nowrap">
				Section color
			</span>
			<div className="flex gap-2">
				{SECTION_COLORS.map((color, i) => (
					<button
						key={color.id}
						ref={(el) => {
							chipRefs.current[i] = el
						}}
						type="button"
						aria-label={color.name}
						aria-pressed={color.id === current}
						title={color.name}
						onClick={() => pick(color.id)}
						onKeyDown={(e) => onChipKeyDown(e, i)}
						onBlur={closeIfFocusLeft}
						className="h-[22px] w-[22px] flex-shrink-0 cursor-pointer rounded-full ring-offset-2 ring-offset-white hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-[5px] focus-visible:outline-vc-brand-text aria-pressed:ring-2 aria-pressed:ring-stone-900 motion-safe:transition-transform motion-reduce:hover:scale-100 dark:ring-offset-stone-800 dark:focus-visible:outline-brand-300 dark:aria-pressed:ring-white"
						style={{ background: sectionColorSwatch(color.id) }}
					/>
				))}
			</div>
		</div>,
		document.body
	)
}
