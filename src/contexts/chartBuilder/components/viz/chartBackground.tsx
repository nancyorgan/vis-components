import { createContext, useContext, type CSSProperties, type ReactNode } from "react"
import { useAtomValue } from "jotai"
import { backgroundPaint } from "../../lib/backgroundFill"
import { chartBackgroundAtom } from "../../store/renderConfigs"

/** True below an element that already paints the chart background. */
const PaintedContext = createContext(false)

/** The chart background (Aesthetics → Chart background, else the theme's)
 *  as the inline style of the OUTERMOST chart element that renders: the
 *  canvas frame, a legend layout, the chart body or the plot, whichever
 *  this tree starts at (an embed's chart part starts lower than the
 *  editor). Below one that painted it, none: a translucent background
 *  stacked on itself would darken. Wrap what the element renders in
 *  `ChartBackgroundPainted`. */
export const useChartBgStyle = (): CSSProperties | undefined => {
	const painted = useContext(PaintedContext)
	const bg = useAtomValue(chartBackgroundAtom)
	return painted || bg.opacity <= 0 ? undefined : { backgroundColor: backgroundPaint(bg) }
}

/** The children of an element that painted the chart background
 *  (`style` from `useChartBgStyle`); with none, a plain fragment. */
export const ChartBackgroundPainted = ({
	style,
	children,
}: {
	style: CSSProperties | undefined
	children: ReactNode
}) =>
	style ? <PaintedContext.Provider value>{children}</PaintedContext.Provider> : <>{children}</>
