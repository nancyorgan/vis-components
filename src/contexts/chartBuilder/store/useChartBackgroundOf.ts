import type { CSSProperties } from "react"
import { useAtomValue } from "jotai"
import { backgroundPaint, resolveChartBackground } from "../lib/backgroundFill"
import type { Visual } from "../lib/types"
import { themeAtom, themesAtom } from "./atoms"

/** For the library's cards and previews: a visual's chart background as an
 *  inline style, the way its canvas paints it — its Custom, else its
 *  theme's, looked up as the editor does on open (the visual's theme in the
 *  list, else the current theme). `undefined` when nothing is painted, so
 *  the card keeps its own surface. The thumbnail is captured transparent
 *  and sits on this. */
export const useChartBackgroundOf = () => {
	const themes = useAtomValue(themesAtom)
	const fallback = useAtomValue(themeAtom)
	return (
		visual: Pick<Visual, "channelConfigs" | "themeId"> | null | undefined
	): CSSProperties | undefined => {
		if (!visual) return undefined
		const theme = themes.find((t) => t.id === visual.themeId) ?? fallback
		const bg = resolveChartBackground(visual.channelConfigs, theme)
		return bg.opacity > 0 ? { backgroundColor: backgroundPaint(bg) } : undefined
	}
}
