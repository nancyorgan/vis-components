import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react"
import { measureLegendTitleGrowth } from "./titleGrowth"

/** Changes to the growth allowed within one frame before it may only go
 *  down. A real change settles in one or two (wrap, then the lift's own
 *  re-measure); more than that in a frame is the flip described below. */
const FREE_CHANGES_PER_FRAME = 3

/** The legend's wrapped-title growth (`measureLegendTitleGrowth`),
 *  re-measured after every commit of the calling component: the titles'
 *  rendered height changes with text, fonts, fixed width and columns, so
 *  there is no dependency list that covers it. A layout effect, so the
 *  lift paints in the same frame as the wrap.
 *
 *  The measure can feed back on itself. A side legend that overflows its
 *  column by less than one title line scrolls; where scrollbars take room,
 *  the bar narrows the box and wraps a title; the lift for that wrap gives
 *  the line back, the legend fits, the bar goes, the title unwraps, the
 *  lift drops — and round again, synchronously, until React throws
 *  "Maximum update depth exceeded". Neither state agrees with its own
 *  measure, so after a few changes in one frame the growth may only
 *  shrink: it comes to rest on the smaller lift (the legend scrolls, as an
 *  overflowing legend does) instead of looping. */
export const useLegendTitleGrowth = (
	innerRef: RefObject<HTMLElement | null>,
	measure: (root: Element) => number = measureLegendTitleGrowth,
): number => {
	const [growth, setGrowth] = useState(0)
	const changes = useRef(0)
	const frame = useRef<number | null>(null)
	useEffect(
		() => () => {
			if (frame.current !== null) window.cancelAnimationFrame(frame.current)
		},
		[],
	)
	// eslint-disable-next-line react-hooks/exhaustive-deps -- measures the DOM after every commit
	useLayoutEffect(() => {
		const el = innerRef.current
		const next = el ? measure(el) : 0
		if (next === growth) return
		if (changes.current >= FREE_CHANGES_PER_FRAME && next > growth) return
		changes.current += 1
		// A frame callback never runs inside a synchronous run of commits, so
		// the count covers exactly one such run.
		frame.current ??= window.requestAnimationFrame(() => {
			frame.current = null
			changes.current = 0
		})
		setGrowth(next)
	})
	return growth
}
