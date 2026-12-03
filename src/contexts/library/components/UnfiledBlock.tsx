/** The block of items in no folder that ends both library rails — the
 *  visuals' (`FolderTree`) and the Data tab's (`DataFolderTree`) — and the
 *  one rule they share for it. The block is ONE click target: a click
 *  anywhere in it shows the items in no folder (`?folder=unfiled`), the
 *  empty part of an item's row included. Only a control keeps its click —
 *  an item's name (the one thing that opens it there), a chevron, a pencil,
 *  a rename box — and so does a click a row has already taken for itself
 *  (a cmd/ctrl- or shift-click selecting visuals prevents its default). Rows
 *  in the block take no hover highlight of their own, since the block's
 *  tint is the one; an item's name is sized to its text and underlines on
 *  hover instead. */

/** The block: it stretches over the rail's leftover space and tints on
 *  hover, with a faint dotted outline (inset, so nothing shifts) showing
 *  the extent of the target. */
export const UNFILED_BLOCK =
	"mt-3 min-h-8 shrink-0 grow rounded -outline-offset-1 hover:bg-stone-100 hover:outline-1 hover:outline-dotted hover:outline-stone-300 dark:hover:bg-stone-800 dark:hover:outline-stone-600"

/** An item's name in the block: sized to its text, so the rest of the row
 *  falls through to the block, and underlined on hover. */
export const UNFILED_NAME = "min-w-0 truncate text-left hover:underline"

/** Whether a click inside the block is the block's own ("show the items in
 *  no folder"): not on a control, and not one a row already handled. */
export const isUnfiledBlockClick = (e: React.MouseEvent): boolean =>
	!e.defaultPrevented &&
	!(e.target instanceof Element && e.target.closest("a, button, input"))

/** The block's first line while it lists anything: a quiet caption, not a
 *  row — no chevron, no hover, not a control, not focusable. A click on it
 *  is a click on the block. Indented to the items' names (a row's 4px pad,
 *  16px chevron gutter and 4px gap), like a folder's "Empty folder". */
export const UnfiledCaption = () => (
	<p className="py-0.5 pl-6 text-xs select-none vc-muted" data-unfiled-caption>
		Not in a folder
	</p>
)
