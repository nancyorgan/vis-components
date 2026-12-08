import { IconButton } from "../../../components/ui/IconButton"

/** The eye on a stock shelf's row (Stock Examples in the visuals' tree,
 *  Stock Data Sets in the Data tab's): whether the "All …" listing includes
 *  the shelf's contents. Shown on hover like the other row buttons, and all
 *  the time while closed — the crossed eye is then the only sign of why the
 *  listing leaves them out. A click toggles and selects nothing. The tree
 *  row's hover group is passed in (`group-hover:` / `group-hover/row:`),
 *  since the two trees name theirs differently. */
export const StockEyeButton = ({
	hidden,
	onToggle,
	listing,
	revealClass,
}: {
	hidden: boolean
	onToggle: () => void
	/** The listing the shelf drops out of: "All visualizations", "All data sets". */
	listing: string
	/** The row's hover/focus reveal utilities. */
	revealClass: string
}) => (
	<IconButton
		quiet
		onClick={(e) => {
			e.stopPropagation()
			onToggle()
		}}
		className={`p-1 ${revealClass} ${hidden ? "opacity-100" : "opacity-0"}`}
		title={hidden ? `Show in ${listing}` : `Hide from ${listing}`}
		aria-pressed={hidden}
	>
		<svg
			viewBox="0 0 16 16"
			width={12}
			height={12}
			fill="none"
			stroke="currentColor"
			strokeWidth={1.5}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" />
			<circle cx={8} cy={8} r={2} />
			{hidden && <path d="M2.5 13.5l11-11" />}
		</svg>
	</IconButton>
)
