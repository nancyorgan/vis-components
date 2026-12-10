import { useAtomValue } from "jotai"
import { useMemo } from "react"

import { legendView, type LegendView } from "../lib/legendView"
import { legendPlanOpenAtom, legendPlanSeparateAtom, legendPlanV2Atom, partsContextAtom } from "./legendPlan"

/** What the sidebar shows about the legends (`lib/legendView`), read off
 *  the plan the Legend draws from (`store/legendPlan`). */
export const useLegendView = (): LegendView => {
	const drawn = useAtomValue(legendPlanV2Atom)
	const open = useAtomValue(legendPlanOpenAtom)
	const separate = useAtomValue(legendPlanSeparateAtom)
	const parts = useAtomValue(partsContextAtom)
	return useMemo(() => legendView({ drawn, open, separate, parts }), [drawn, open, separate, parts])
}
