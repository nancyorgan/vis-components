/** Classes for the dropdown menus that hang off a split button (the
 *  header's "New visualization", the editor's "Save"): one item per row,
 *  a title line and a hint line, hairlines between items. */
export const MENU_ITEM =
	"block w-full px-3 py-2 text-left text-sm hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-stone-700"
export const MENU_ITEM_DIVIDED = `${MENU_ITEM} border-t border-stone-200 dark:border-stone-700`
export const MENU_TITLE = "vc-heading font-medium"
export const MENU_HINT = "text-sm vc-muted"
/** A destructive item's title (delete, move to trash): the danger text
 *  color on an ordinary item — never a red fill. */
export const MENU_TITLE_DANGER = "font-medium text-red-700 dark:text-red-300"
/** An item whose action is unavailable right now. The button is
 *  `aria-disabled` (not `disabled`: it stays focusable so the reason can be
 *  read), takes no hover, dims only its title (`opacity-60` on the title)
 *  and says why in its `MENU_HINT` line at full strength. */
export const MENU_ITEM_UNAVAILABLE =
	"block w-full cursor-not-allowed px-3 py-2 text-left text-sm"
export const MENU_ITEM_UNAVAILABLE_DIVIDED = `${MENU_ITEM_UNAVAILABLE} border-t border-stone-200 dark:border-stone-700`
/** An unavailable item that keeps the look of a `disabled` `MENU_ITEM`:
 *  the WHOLE item fades (title and reason together), with the not-allowed
 *  cursor and no hover. Unlike `MENU_ITEM_UNAVAILABLE`, which dims only its
 *  title and leaves the reason at full strength; like it, the button is
 *  `aria-disabled` (not `disabled`), so it stays focusable and in the
 *  menu's keyboard order, and its reason line is tied to it with
 *  `aria-describedby`. The focus ring is drawn inset: the panel clips
 *  anything outside the item. */
export const MENU_ITEM_UNAVAILABLE_FADED =
	"block w-full cursor-not-allowed px-3 py-2 text-left text-sm opacity-60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-vc-brand-text dark:focus-visible:outline-brand-300"
export const MENU_ITEM_UNAVAILABLE_FADED_DIVIDED = `${MENU_ITEM_UNAVAILABLE_FADED} border-t border-stone-200 dark:border-stone-700`
/** The menu's floating panel, anchored under the split button's right edge. */
export const MENU_PANEL =
	"absolute top-full right-0 z-20 mt-1 w-64 overflow-hidden rounded-md border border-stone-200 bg-white shadow-lg dark:border-stone-700 dark:bg-stone-800"
