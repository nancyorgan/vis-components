import { useId } from "react"
import {
	MENU_HINT,
	MENU_ITEM,
	MENU_ITEM_DIVIDED,
	MENU_ITEM_UNAVAILABLE_FADED,
	MENU_ITEM_UNAVAILABLE_FADED_DIVIDED,
	MENU_TITLE,
} from "./menuStyles"

/** A split-button menu item (title line + hint line) that may be
 *  unavailable for now: the header's "New from template…" and the data set
 *  window's "Combine with a template", both waiting on a first template.
 *
 *  While `unavailableReason` is set the WHOLE item fades, with the
 *  not-allowed cursor and no hover; the button is `aria-disabled` (not
 *  `disabled`), so it stays focusable and in the menu's keyboard order;
 *  activating it does nothing — `onSelect` is not called, so the menu stays
 *  open; and its second line is the reason instead of the hint, tied to the
 *  button with `aria-describedby`. The button is then named by its title
 *  alone, so the reason is read once (as the description), not twice. */
export const GatedMenuItem = ({
	title,
	hint,
	unavailableReason,
	divided = false,
	onSelect,
}: {
	title: string
	hint: string
	/** Why the item can't run now; null = it can. */
	unavailableReason: string | null
	/** A hairline above the item. */
	divided?: boolean
	/** Runs only while available; closing the menu is the caller's. */
	onSelect: () => void
}) => {
	const titleId = useId()
	const hintId = useId()
	const unavailable = unavailableReason !== null
	return (
		<button
			type="button"
			role="menuitem"
			// Focusable while unavailable, so the reason can be read.
			aria-disabled={unavailable || undefined}
			aria-labelledby={unavailable ? titleId : undefined}
			aria-describedby={unavailable ? hintId : undefined}
			className={
				unavailable
					? divided
						? MENU_ITEM_UNAVAILABLE_FADED_DIVIDED
						: MENU_ITEM_UNAVAILABLE_FADED
					: divided
						? MENU_ITEM_DIVIDED
						: MENU_ITEM
			}
			onClick={() => {
				if (!unavailable) onSelect()
			}}
		>
			<div id={titleId} className={MENU_TITLE}>
				{title}
			</div>
			<div id={hintId} className={MENU_HINT}>
				{unavailableReason ?? hint}
			</div>
		</button>
	)
}

/** The reason both template-start items give before a template exists. */
export const NO_TEMPLATES_REASON =
	"No templates yet. Save one from the editor's Save menu."
