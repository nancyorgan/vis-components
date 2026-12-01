import { useEffect, useRef, useState, type PropsWithChildren } from "react"
import { useAtom } from "jotai"
import {
	sectionTintsAtom,
	sidebarCollapsedAtom,
} from "../../contexts/chartBuilder/store/atoms"
import {
	sectionColorOf,
	withSectionColor,
} from "../../contexts/chartBuilder/lib/sectionTints"
import { combine as c } from "../../lib/cls"
import { SectionChevron } from "./Chevron"
import { SectionColorPicker } from "./SectionColorPicker"

// Local mirror of external-ui's ExplorerSuiteAsideSection. Wraps a sidebar
// section with a consistent h2 header (directly under the editor's h1) and
// content area. Collapsible by default — collapsed state is keyed by `title`
// and persists across reloads.
//
// The person can give a section a color of their own (lib/sectionTints.ts):
// pressing and holding a collapsible section's name — or opening its
// context menu (right-click, the Menu key, Shift+F10) — brings up the
// "Section color" popover. The stored pick goes on the wrapper as
// `data-vc-tint`, which the vis-components.css rules recolor the whole
// section from. A quick click still just opens / closes the section.
type Props = PropsWithChildren<{
	title: string
	right?: React.ReactNode
	className?: string
	/** Set to false to disable the collapse toggle. Defaults to true. */
	collapsible?: boolean
	/** Starting state for the first visit (before the user has toggled).
	 * Ignored on subsequent visits — the user's last toggle wins. */
	defaultCollapsed?: boolean
}>

/** How long a press on a section's name is held before its color picker
 *  opens, ms. The hold bar's `after:duration-[450ms]` below matches it. */
export const SECTION_COLOR_HOLD_MS = 450
/** A press that wanders farther than this (px) is a scroll or a drag, not a
 *  hold. */
const HOLD_SLOP_PX = 10

/** DOM id of an AsideSection's body: `aside-section-<slug of title>`. */
export const asideSectionId = (title: string): string =>
	`aside-section-${title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")}`

/** Press-and-hold on the header button. While the press is down the 2px bar
 *  under the name fills (`holding`); after `SECTION_COLOR_HOLD_MS` it calls
 *  `onHold`. Moving more than `HOLD_SLOP_PX`, leaving the button, releasing
 *  or the browser cancelling the pointer calls it off. A press that became a
 *  hold marks itself `held`, so the click its release produces is swallowed
 *  rather than also opening / closing the section. */
const useHoldGesture = (onHold: () => void) => {
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
	const start = useRef({ x: 0, y: 0 })
	/** A primary-button press is down on the button. */
	const pressing = useRef(false)
	/** The current press turned into a hold (or a context menu): eat its
	 *  click. Reset by the next press, key or blur. */
	const held = useRef(false)
	const [holding, setHolding] = useState(false)

	const stopTimer = () => {
		if (timer.current !== null) clearTimeout(timer.current)
		timer.current = null
		setHolding(false)
	}
	useEffect(
		() => () => {
			if (timer.current !== null) clearTimeout(timer.current)
		},
		[]
	)

	const onPointerDown = (e: React.PointerEvent) => {
		held.current = false
		if (e.button !== 0) return
		pressing.current = true
		start.current = { x: e.clientX, y: e.clientY }
		stopTimer()
		setHolding(true)
		timer.current = setTimeout(() => {
			timer.current = null
			held.current = true
			setHolding(false)
			onHold()
		}, SECTION_COLOR_HOLD_MS)
	}
	const onPointerMove = (e: React.PointerEvent) => {
		if (timer.current === null) return
		const moved = Math.hypot(
			e.clientX - start.current.x,
			e.clientY - start.current.y
		)
		if (moved > HOLD_SLOP_PX) stopTimer()
	}
	const onPointerEnd = () => {
		pressing.current = false
		stopTimer()
	}
	/** A context menu opened mid-press (Ctrl+click on a Mac, a long press on
	 *  Android) stands in for the hold: no toggle on release. */
	const claimPress = () => {
		if (!pressing.current) return
		stopTimer()
		held.current = true
	}
	/** True once if the click being handled ends a hold. */
	const takeHeld = () => {
		const h = held.current
		held.current = false
		return h
	}
	const reset = () => {
		held.current = false
	}

	return {
		holding,
		claimPress,
		takeHeld,
		reset,
		handlers: {
			onPointerDown,
			onPointerMove,
			onPointerUp: onPointerEnd,
			onPointerLeave: onPointerEnd,
			onPointerCancel: onPointerEnd,
		},
	}
}

export const AsideSection = ({
	title,
	right,
	className,
	children,
	collapsible = true,
	defaultCollapsed = false,
}: Props) => {
	const [collapsedMap, setCollapsedMap] = useAtom(sidebarCollapsedAtom)
	const stored = collapsedMap[title]
	const collapsed = collapsible ? (stored ?? defaultCollapsed) : false
	const toggle = () =>
		setCollapsedMap((prev) => ({ ...prev, [title]: !collapsed }))

	const [tints, setTints] = useAtom(sectionTintsAtom)
	const color = sectionColorOf(tints, title)
	// How the picker was opened: a keyboard opening moves focus into it.
	const [picker, setPicker] = useState<"pointer" | "keyboard" | null>(null)
	const headerRef = useRef<HTMLButtonElement>(null)
	const hold = useHoldGesture(() => setPicker("pointer"))
	/** A pointer press on the header since the last click / key / context
	 *  menu — tells a right-click's context menu from the keyboard's. */
	const pointerPressed = useRef(false)

	const onHeaderPointerDown = (e: React.PointerEvent) => {
		pointerPressed.current = true
		hold.handlers.onPointerDown(e)
	}
	const onHeaderClick = () => {
		pointerPressed.current = false
		if (hold.takeHeld()) return
		setPicker(null)
		toggle()
	}
	const onHeaderKeyDown = () => {
		pointerPressed.current = false
		hold.reset()
	}
	const onHeaderContextMenu = (e: React.MouseEvent) => {
		e.preventDefault()
		const viaPointer = pointerPressed.current
		pointerPressed.current = false
		hold.claimPress()
		setPicker(viaPointer ? "pointer" : "keyboard")
	}

	// Slugged: raw titles carry spaces and "&" ("Aesthetics & Theme"), which
	// make an invalid IDREF for aria-controls. Stable so e2e can find a body.
	const bodyId = asideSectionId(title)
	// Helper-tip anchor (src/tips/tips.ts): `section-<slug>`.
	const tipAnchor = bodyId.replace(/^aside-section-/, "section-")
	const headingClass =
		"text-vc-section-header flex items-center gap-1.5 text-base font-semibold tracking-wider uppercase"

	return (
		// Tighter rhythm below `lg` (phones, tablets in portrait): a column of
		// collapsed sections otherwise spends most of a small screen on gaps.
		//
		// Both bottom paddings exist for an OPEN section: the header row's
		// separates the heading from its body, the wrapper's separates the body
		// from the divider below. A collapsed section has no body, so it drops
		// both and the heading sits the same distance (the stack's gap) from
		// the divider below as from the one above.
		<div
			data-vc-tint={color === "purple" ? undefined : color}
			className={c(
				"flex flex-col",
				!collapsed && "pb-1.5 lg:pb-3",
				className
			)}
		>
			<div
				className={c(
					"mx-3 flex items-center justify-between",
					!collapsed && "pb-1 lg:pb-2"
				)}
			>
				{collapsible ? (
					// The heading wraps the toggle (not the other way round) so
					// assistive tech still exposes the section title as a heading.
					<h2 className="flex flex-1" data-tip={tipAnchor}>
						<button
							ref={headerRef}
							type="button"
							onClick={onHeaderClick}
							onKeyDown={onHeaderKeyDown}
							onContextMenu={onHeaderContextMenu}
							{...hold.handlers}
							onPointerDown={onHeaderPointerDown}
							onBlur={hold.reset}
							className={c(
								headingClass,
								"relative flex-1 text-left hover:opacity-80 pointer-coarse:py-1.5",
								// A long press must not select the name or
								// raise the iOS callout.
								"touch-manipulation select-none [-webkit-touch-callout:none]",
								// The hold bar: 2px under the name, in its color,
								// filling left to right over the hold. Reduced
								// motion fades it in at full width instead.
								"after:pointer-events-none after:absolute after:inset-x-0 after:bottom-[-3px] after:h-0.5 after:origin-left after:rounded-full after:bg-current after:content-[''] motion-reduce:after:scale-x-100",
								hold.holding
									? "after:scale-x-100 after:transition-[scale,opacity] after:duration-[450ms] after:ease-linear motion-reduce:after:opacity-100"
									: "after:scale-x-0 motion-reduce:after:opacity-0"
							)}
							aria-expanded={!collapsed}
							aria-controls={bodyId}
						>
							<SectionChevron open={!collapsed} />
							{title}
						</button>
					</h2>
				) : (
					<h2 className={headingClass} data-tip={tipAnchor}>
						{title}
					</h2>
				)}
				{right}
			</div>
			{picker && (
				<SectionColorPicker
					anchorRef={headerRef}
					title={title}
					current={color}
					focusOnOpen={picker === "keyboard"}
					onPick={(next) =>
						setTints((prev) => withSectionColor(prev, title, next))
					}
					onClose={() => setPicker(null)}
				/>
			)}
			{!collapsed && (
				<div id={bodyId} className="vc-jump-target relative px-3">
					{children}
				</div>
			)}
		</div>
	)
}
