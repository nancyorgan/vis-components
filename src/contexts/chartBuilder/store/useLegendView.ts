import { useAtomValue } from "jotai"
import { useMemo } from "react"

import { legendView, type LegendView } from "../lib/legendView"
import {
	legendSectionsAtom,
	legendSectionsOpenAtom,
	legendSectionsOpenSeparateAtom,
	legendSectionsSeparateAtom,
	partsContextAtom,
} from "./legendPlan"

/** What the sidebar shows about the legends (`lib/legendView`), read off
 *  the plan the Legend draws from (`store/legendPlan`). */
export const useLegendView = (): LegendView => {
	const drawn = useAtomValue(legendSectionsAtom)
	const open = useAtomValue(legendSectionsOpenAtom)
	const openSeparate = useAtomValue(legendSectionsOpenSeparateAtom)
	const separate = useAtomValue(legendSectionsSeparateAtom)
	const parts = useAtomValue(partsContextAtom)
	return useMemo(
		() => legendView({ drawn, open, openSeparate, separate, parts }),
		[drawn, open, openSeparate, separate, parts]
	)
}
