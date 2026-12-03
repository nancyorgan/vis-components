import { min } from "d3-array"
import {
	createContext,
	useCallback,
	useContext,
	useLayoutEffect,
	useMemo,
	useState,
	type ReactNode,
} from "react"
import { useFacetPanelKey } from "./FacetPanelContext"

/** Pies in a faceted chart shrink TOGETHER for their data labels (see
 *  `lib/pieLabelFit.ts`): each panel works out how far its own labels need
 *  its pie to shrink, and every panel draws at the smallest of those, so
 *  small multiples stay the same size (and "Size panels by unit" keeps its
 *  proportions). Only panels that need to shrink report, so a chart whose
 *  labels fit never touches this state. */
type PieLabelFit = {
	shared: number
	report: (panelKey: string, ratio: number | null) => void
}

const PieLabelFitContext = createContext<PieLabelFit | null>(null)

const NO_RATIOS: ReadonlyMap<string, number> = new Map()

export const PieLabelFitProvider = ({ children }: { children: ReactNode }) => {
	const [ratios, setRatios] = useState(NO_RATIOS)
	const report = useCallback((panelKey: string, ratio: number | null) => {
		setRatios((prev) => {
			if (ratio === null ? !prev.has(panelKey) : prev.get(panelKey) === ratio)
				return prev
			const next = new Map(prev)
			if (ratio === null) next.delete(panelKey)
			else next.set(panelKey, ratio)
			return next
		})
	}, [])
	const shared = Math.min(1, min(ratios.values()) ?? 1)
	const value = useMemo(() => ({ shared, report }), [shared, report])
	return (
		<PieLabelFitContext.Provider value={value}>
			{children}
		</PieLabelFitContext.Provider>
	)
}

/** The ratio this panel's pies draw at: its own, or the smallest any panel
 *  of the chart asked for. Outside a PlotCanvas (previews, bare mounts) the
 *  panel's own. */
export const useSharedPieLabelFit = (own: number): number => {
	const report = useContext(PieLabelFitContext)?.report
	const shared = useContext(PieLabelFitContext)?.shared
	const panelKey = useFacetPanelKey()
	// Rounded so a sub-pixel wobble between renders is not a new value.
	const asked = own < 1 ? Math.round(own * 1000) / 1000 : null
	useLayoutEffect(() => {
		if (!report || panelKey === null) return
		report(panelKey, asked)
	}, [report, panelKey, asked])
	useLayoutEffect(() => {
		if (!report || panelKey === null) return
		return () => report(panelKey, null)
	}, [report, panelKey])
	return shared === undefined || panelKey === null ? own : Math.min(own, shared)
}
