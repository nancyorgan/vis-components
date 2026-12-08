import { combine as c } from "../../../lib/cls"
import { useChartBackgroundOf } from "../../chartBuilder/store/useChartBackgroundOf"
import { isInlineImage } from "../../../lib/storedUrls"
import type { Visual } from "../../chartBuilder/lib/types"

/** A visual's library preview in a small box (the Trash list, the Data
 *  tab's "Used by" cards): its captured thumbnail — `visual.thumbnail`,
 *  which the visuals list carries once the IndexedDB side-table has merged
 *  in — scaled to fit on the visual's own background, else "No preview"
 *  (also for a visual that doesn't exist yet: the editor's unsaved draft).
 *  Never captures one; the library's previews refresh themselves. Size,
 *  corner radius and flex behavior come from `className`. The box is
 *  decorative, hidden from screen readers (placeholder included): the
 *  visual's name sits beside it. */
export const VisualThumbnail = ({
	visual,
	className,
}: {
	visual: Pick<Visual, "thumbnail" | "channelConfigs" | "themeId"> | null
	className: string
}) => {
	const background = useChartBackgroundOf()(visual)
	return (
		<div
			aria-hidden="true"
			className={c(
				"flex items-center justify-center overflow-hidden border border-stone-200 bg-stone-50 dark:border-stone-700 dark:bg-stone-900",
				className
			)}
			style={background}
		>
			{visual && isInlineImage(visual.thumbnail) ? (
				<img
					src={visual.thumbnail}
					alt=""
					draggable={false}
					className="h-full w-full object-contain"
				/>
			) : (
				<span className="px-1 text-center text-xs leading-tight vc-faint">
					No preview
				</span>
			)}
		</div>
	)
}
