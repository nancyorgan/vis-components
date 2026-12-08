import type { ReactNode } from "react"

/** The library's tabs row, the same on every tab: the Visuals / Templates /
 *  Data tabs on the hairline at the left, that tab's own controls (search,
 *  filter, upload, Grid | Table) at the right. When the pane is too narrow
 *  for both, the controls wrap ABOVE the tabs rather than below, so the
 *  tabs' underline stays on the hairline. `flex-wrap-reverse` swaps the
 *  cross axis, so `items-start` here is the BOTTOM of each line. */
export const LibraryTabsRow = ({
	tabs,
	children,
}: {
	tabs: ReactNode
	children: ReactNode
}) => (
	<div className="mb-6 flex flex-wrap-reverse items-start gap-3 border-b border-stone-200 dark:border-stone-700">
		{tabs}
		<div className="mb-1.5 flex w-full flex-wrap items-center justify-end gap-3 sm:ml-auto sm:w-auto">
			{children}
		</div>
	</div>
)
