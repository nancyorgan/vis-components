import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react"
import { combine as c } from "../../../../lib/cls"
import {
	addColumn,
	addRow,
	applySort,
	clearRect,
	columnFilter,
	columnValues,
	columnWidths,
	deleteColumns,
	deleteRows,
	freshColumnName,
	inRect,
	makeChangedLookup,
	nextSort,
	normalizeRange,
	parseClipboardBlock,
	pasteBlock,
	rectToTsv,
	renameColumn,
	setCell,
	setColumnFilter,
	type CellRange,
	type CellRef,
	type Grid,
} from "../../lib/editGrid"
import type { ColumnFilter } from "../../lib/columnFilter"
import { ColumnFilterPopover, FILTER_POPOVER_WIDTH } from "./ColumnFilterPopover"

/** The Edit dialog's table of cells. Spreadsheet manners, deliberately the
 *  plain ones: click a cell to select it, drag (or Shift+click, or
 *  Shift+arrows) for a range, click a row number or a column name for the
 *  whole row or column; double-click, Enter or just typing edits the cell;
 *  ⌘C / ⌘X / ⌘V move tab-separated blocks to and from the clipboard, so a
 *  block pastes straight in from a spreadsheet; Delete blanks the
 *  selection; a right-click deletes what it was made on — the selected
 *  values from a cell, whole rows from a row number, whole columns from a
 *  column name; ⌘Z / ⇧⌘Z undo and redo. A column's sort control reorders
 *  what is SHOWN only (`lib/editGrid.ts`), ascending then descending in
 *  turn, and leaves the view where it is. A column's filter icon opens its
 *  filter (`ColumnFilterPopover`) and is colored while the column has one;
 *  filtered-out rows leave the table but not the data being edited — the
 *  dialog saves the filters as a version of their own. A double-click on a column name
 *  renames it (a new column comes in as "Column N" with its name box open). Rows render through a window
 *  (`ROW_HEIGHT` each) so a large data set opens instantly.
 *
 *  Keyboard events land on a visually hidden textarea (`proxy`) that holds
 *  focus whenever cells are selected and none is being edited: that is
 *  what makes the browser's native copy / cut / paste events fire for the
 *  selection without a text selection on the page. */

export const ROW_HEIGHT = 28
const HEADER_HEIGHT = 32
const GUTTER_WIDTH = 48
/** The "+" column past the last header, which adds a column. */
const ADD_WIDTH = 32
/** Room for the delete menu so it never opens off the right edge. */
const MENU_WIDTH = 176
const OVERSCAN = 12

const FilterGlyph = ({ filled }: { filled: boolean }) => (
	<svg
		viewBox="0 0 16 16"
		width="12"
		height="12"
		aria-hidden="true"
		fill={filled ? "currentColor" : "none"}
		stroke="currentColor"
		strokeWidth="1.5"
		strokeLinejoin="round"
	>
		<path d="M2 3h12L9.5 8.5V13l-3-1.5v-3L2 3z" />
	</svg>
)

/** A plain undo stack over whole grids. Every change the grid commits is one
 *  undo step (one cell, one paste, one sort). */
export const useGridHistory = (seed: Grid) => {
	const [state, setState] = useState<{ grid: Grid; past: Grid[]; future: Grid[] }>(
		() => ({ grid: seed, past: [], future: [] })
	)
	const commit = useCallback((next: Grid | ((grid: Grid) => Grid)) => {
		setState((s) => {
			const grid = typeof next === "function" ? next(s.grid) : next
			if (grid === s.grid) return s
			return { grid, past: [...s.past, s.grid], future: [] }
		})
	}, [])
	const undo = useCallback(() => {
		setState((s) => {
			const grid = s.past.at(-1)
			if (!grid) return s
			return { grid, past: s.past.slice(0, -1), future: [s.grid, ...s.future] }
		})
	}, [])
	const redo = useCallback(() => {
		setState((s) => {
			const [grid, ...future] = s.future
			if (!grid) return s
			return { grid, past: [...s.past, s.grid], future }
		})
	}, [])
	return {
		grid: state.grid,
		commit,
		undo,
		redo,
		canUndo: state.past.length > 0,
		canRedo: state.future.length > 0,
	}
}

type Editing =
	| { kind: "cell"; pos: number; col: number; value: string }
	| { kind: "header"; col: number; value: string }

type DragMode = "cells" | "rows" | "cols"

/** Which way the view may scroll to bring the focus cell into view. */
type Reveal = { rows: boolean; cols: boolean }
const REVEAL_CELL: Reveal = { rows: true, cols: true }
const REVEAL_ROW: Reveal = { rows: true, cols: false }
const REVEAL_COLUMN: Reveal = { rows: false, cols: true }
const REVEAL_NOTHING: Reveal = { rows: false, cols: false }

/** What the right-click menu can delete. */
type MenuItem = "values" | "rows" | "cols"

const TOOL_BUTTON =
	"text-sm transition-colors hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-inherit dark:hover:text-white vc-muted"

type HistoryProps = {
	undo: () => void
	redo: () => void
	canUndo: boolean
	canRedo: boolean
}

/** The grid's Undo / Redo. Above the grid by default; a host that shows
 *  them elsewhere (the Data tab preview's footer) passes
 *  `showHistory={false}` to the grid and renders these itself. */
export const GridHistoryButtons = ({ undo, redo, canUndo, canRedo }: HistoryProps) => (
	<>
		<button type="button" className={TOOL_BUTTON} onClick={undo} disabled={!canUndo}>
			Undo
		</button>
		<button type="button" className={TOOL_BUTTON} onClick={redo} disabled={!canRedo}>
			Redo
		</button>
	</>
)

type Props = HistoryProps & {
	grid: Grid
	/** The grid as opened, for the changed-cell outlines. */
	seed: Grid
	commit: (next: Grid | ((grid: Grid) => Grid)) => void
	/** Undo / Redo above the grid (default). The keyboard shortcuts work
	 *  either way. */
	showHistory?: boolean
}

export const EditDataGrid = ({
	grid,
	seed,
	commit,
	undo,
	redo,
	canUndo,
	canRedo,
	showHistory = true,
}: Props) => {
	const [rawSelection, setRawSelection] = useState<CellRange | null>(
		grid.order.length > 0 && grid.columns.length > 0
			? { anchor: { pos: 0, col: 0 }, focus: { pos: 0, col: 0 } }
			: null
	)
	// What the next change of selection (or the start of an edit) may scroll
	// to show its focus cell; the effect under "Windowing" reads it once.
	// Nothing else scrolls the view, so a change to the cells alone — a sort
	// above all — leaves it where the user put it.
	const reveal = useRef<Reveal | null>(null)
	/** Change the selection. A whole row, column or table is selected with
	 *  its FIRST cell as the focus, and does not scroll along the way it
	 *  runs: a column picked from its name keeps the rows in view. */
	const setSelection = (
		next: CellRange | null | ((prev: CellRange | null) => CellRange | null),
		show: Reveal = REVEAL_CELL
	) => {
		reveal.current = show
		setRawSelection(next)
	}
	const [editing, setEditingState] = useState<Editing | null>(null)
	// Mirrors `editing` for handlers that run in the same tick (a blur and a
	// keydown both trying to commit), so only one of them does.
	const editingRef = useRef<Editing | null>(null)
	const setEditing = (next: Editing | null) => {
		editingRef.current = next
		setEditingState(next)
	}
	const drag = useRef<DragMode | null>(null)
	// The right-click menu at a viewport point, and what it offers to delete.
	const [menu, setMenu] = useState<{
		x: number
		y: number
		items: MenuItem[]
	} | null>(null)
	// The column filter popover: which column (by key, so it survives the
	// columns changing around it) and where on screen.
	const [filterMenu, setFilterMenu] = useState<{
		key: number
		x: number
		y: number
	} | null>(null)
	const scrollLeft = useRef(0)
	const proxy = useRef<HTMLTextAreaElement>(null)
	const scroller = useRef<HTMLDivElement>(null)
	const [scrollTop, setScrollTop] = useState(0)
	const [viewportHeight, setViewportHeight] = useState(0)

	const rowCount = grid.order.length
	const colCount = grid.columns.length
	const lastPos = rowCount - 1
	const lastCol = colCount - 1
	const widths = useMemo(() => columnWidths(grid), [grid])
	const tableWidth = GUTTER_WIDTH + ADD_WIDTH + widths.reduce((a, b) => a + b, 0)
	const changed = useMemo(() => makeChangedLookup(seed), [seed])

	// A selection that outlives the rows or columns it covered (a delete,
	// an undo) is clamped rather than dropped, so the keyboard still has a
	// place to go.
	const selection = useMemo<CellRange | null>(() => {
		if (!rawSelection || rowCount === 0 || colCount === 0) return null
		const clamp = (ref: CellRef): CellRef => ({
			pos: Math.min(ref.pos, lastPos),
			col: Math.min(ref.col, lastCol),
		})
		return { anchor: clamp(rawSelection.anchor), focus: clamp(rawSelection.focus) }
	}, [rawSelection, rowCount, colCount, lastPos, lastCol])
	const rect = selection ? normalizeRange(selection) : null

	// --- Windowing ---------------------------------------------------------
	useLayoutEffect(() => {
		const el = scroller.current
		if (!el) return
		const measure = () => setViewportHeight(el.clientHeight)
		measure()
		const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null
		ro?.observe(el)
		return () => ro?.disconnect()
	}, [])
	// With no layout (tests), show a generous window rather than nothing.
	const visibleRows =
		viewportHeight > 0 ? Math.ceil(viewportHeight / ROW_HEIGHT) : 100
	const firstPos = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
	const endPos = Math.min(rowCount, firstPos + visibleRows + 2 * OVERSCAN)
	const topSpacer = firstPos * ROW_HEIGHT
	const bottomSpacer = (rowCount - endPos) * ROW_HEIGHT

	const focusProxy = () => {
		const el = proxy.current
		if (el && document.activeElement !== el) el.focus({ preventScroll: true })
	}

	// Bring the focus cell into view when the selection moves to it or an
	// edit starts in it — once per request (`reveal`), so the cells changing
	// under an unmoved selection scroll nothing.
	const focusCell = selection?.focus
	const editOpen = editing !== null
	useEffect(() => {
		const show = reveal.current
		reveal.current = null
		const el = scroller.current
		if (!el || !focusCell || !show) return
		const top = focusCell.pos * ROW_HEIGHT
		const bottom = top + ROW_HEIGHT
		const viewTop = el.scrollTop
		const viewBottom = viewTop + el.clientHeight - HEADER_HEIGHT
		if (show.rows && el.clientHeight > 0) {
			if (top < viewTop) el.scrollTop = top
			else if (bottom > viewBottom) el.scrollTop = bottom - el.clientHeight + HEADER_HEIGHT
		}
		const left = GUTTER_WIDTH + widths.slice(0, focusCell.col).reduce((a, b) => a + b, 0)
		const right = left + (widths[focusCell.col] ?? 0)
		if (show.cols && el.clientWidth > 0) {
			if (left - GUTTER_WIDTH < el.scrollLeft) el.scrollLeft = left - GUTTER_WIDTH
			else if (right > el.scrollLeft + el.clientWidth)
				el.scrollLeft = right - el.clientWidth
		}
	}, [focusCell, widths, editOpen])

	// --- Selection -----------------------------------------------------------
	const select = (cell: CellRef, extend: boolean) =>
		setSelection((prev) =>
			extend && prev ? { anchor: prev.anchor, focus: cell } : { anchor: cell, focus: cell }
		)
	// Whole rows and columns: the anchor sits at the far end and the focus
	// on the first cell, so the keyboard carries on from the start of the
	// row or the top of the column. Extending keeps the rows / columns whole.
	const selectRow = (pos: number, extend: boolean) =>
		setSelection(
			(prev) => ({
				anchor: { pos: extend && prev ? prev.anchor.pos : pos, col: lastCol },
				focus: { pos, col: 0 },
			}),
			REVEAL_ROW
		)
	const selectCol = (col: number, extend: boolean) =>
		setSelection(
			(prev) => ({
				anchor: { pos: lastPos, col: extend && prev ? prev.anchor.col : col },
				focus: { pos: 0, col },
			}),
			REVEAL_COLUMN
		)
	const moveFocus = (dPos: number, dCol: number, extend: boolean, jump = false) => {
		setSelection((prev) => {
			const from = prev?.focus ?? { pos: 0, col: 0 }
			const pos = jump
				? dPos < 0
					? 0
					: dPos > 0
						? lastPos
						: from.pos
				: Math.max(0, Math.min(lastPos, from.pos + dPos))
			const col = jump
				? dCol < 0
					? 0
					: dCol > 0
						? lastCol
						: from.col
				: Math.max(0, Math.min(lastCol, from.col + dCol))
			const next = { pos, col }
			return extend && prev ? { anchor: prev.anchor, focus: next } : { anchor: next, focus: next }
		})
	}

	useEffect(() => {
		const onUp = () => {
			drag.current = null
		}
		window.addEventListener("mouseup", onUp)
		return () => window.removeEventListener("mouseup", onUp)
	}, [])

	// --- Editing -------------------------------------------------------------
	const startEdit = (pos: number, col: number, value: string) => {
		// The cell may be scrolled out of view — and then, with the rows drawn
		// through a window, not drawn at all — so show it before its box opens.
		reveal.current = REVEAL_CELL
		setEditing({ kind: "cell", pos, col, value })
	}
	/** Commit whatever is being edited (cell or column name). Reads the ref
	 *  so a blur and a keydown in the same tick can't both commit. */
	const commitEdit = () => {
		const e = editingRef.current
		if (!e) return
		editingRef.current = null
		setEditing(null)
		if (e.kind === "cell") {
			commit((g) => setCell(g, e.pos, e.col, e.value))
			return
		}
		// A blank or unchanged name keeps the name the column had.
		const name = e.value.trim()
		if (name !== "" && name !== grid.columns[e.col]?.name)
			commit((g) => renameColumn(g, e.col, name))
	}
	const cancelEdit = () => {
		editingRef.current = null
		setEditing(null)
	}

	// --- Clipboard ------------------------------------------------------------
	const selectionTsv = () => (rect ? rectToTsv(grid, rect) : "")
	const onCopy = (e: React.ClipboardEvent) => {
		if (!rect) return
		e.clipboardData?.setData("text/plain", selectionTsv())
		e.preventDefault()
	}
	const onCut = (e: React.ClipboardEvent) => {
		if (!rect) return
		onCopy(e)
		commit((g) => clearRect(g, rect))
	}
	const onPaste = (e: React.ClipboardEvent) => {
		if (!rect) return
		const text = e.clipboardData?.getData("text/plain") ?? ""
		e.preventDefault()
		const block = parseClipboardBlock(text)
		const result = pasteBlock(grid, rect, block)
		if (result.grid === grid) return
		commit(result.grid)
		setSelection({
			anchor: { pos: result.rect.top, col: result.rect.left },
			focus: { pos: result.rect.bottom, col: result.rect.right },
		})
	}

	// --- Keys on the proxy (cells selected, nothing being edited) ---------------
	const onProxyKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
		const mod = e.metaKey || e.ctrlKey
		const key = e.key
		// Native copy / cut / paste fire after this; Safari only fires copy
		// when the focused box has a text selection, so give it one.
		if (mod && (key === "c" || key === "x" || key === "C" || key === "X")) {
			const el = e.currentTarget
			el.value = selectionTsv()
			el.select()
			return
		}
		if (mod && (key === "v" || key === "V")) return
		if (mod && (key === "z" || key === "Z")) {
			e.preventDefault()
			if (e.shiftKey) redo()
			else undo()
			return
		}
		if (mod && (key === "y" || key === "Y")) {
			e.preventDefault()
			redo()
			return
		}
		if (mod && (key === "a" || key === "A")) {
			e.preventDefault()
			if (rowCount > 0 && colCount > 0)
				setSelection(
					{ anchor: { pos: lastPos, col: lastCol }, focus: { pos: 0, col: 0 } },
					REVEAL_NOTHING
				)
			return
		}
		e.currentTarget.value = ""
		if (key === "ContextMenu" || (key === "F10" && e.shiftKey)) {
			e.preventDefault()
			openMenuAtFocus()
			return
		}
		// Shift+Space takes the selection's rows whole and Ctrl+Space its
		// columns (both: the table) — the keyboard's row number and column name.
		if (key === " " && rect && (e.shiftKey || e.ctrlKey) && !e.metaKey && !e.altKey) {
			e.preventDefault()
			const rows = e.shiftKey
			const cols = e.ctrlKey
			setSelection(
				{
					anchor: { pos: cols ? lastPos : rect.bottom, col: rows ? lastCol : rect.right },
					focus: { pos: cols ? 0 : rect.top, col: rows ? 0 : rect.left },
				},
				REVEAL_NOTHING
			)
			return
		}
		switch (key) {
			case "ArrowUp":
				e.preventDefault()
				moveFocus(-1, 0, e.shiftKey, mod)
				return
			case "ArrowDown":
				e.preventDefault()
				moveFocus(1, 0, e.shiftKey, mod)
				return
			case "ArrowLeft":
				e.preventDefault()
				moveFocus(0, -1, e.shiftKey, mod)
				return
			case "ArrowRight":
				e.preventDefault()
				moveFocus(0, 1, e.shiftKey, mod)
				return
			case "Tab":
				e.preventDefault()
				moveFocus(0, e.shiftKey ? -1 : 1, false)
				return
			case "Enter":
			case "F2":
				e.preventDefault()
				if (focusCell)
					startEdit(
						focusCell.pos,
						focusCell.col,
						grid.rows[grid.order[focusCell.pos] ?? -1]?.cells[focusCell.col] ?? ""
					)
				return
			case "Delete":
			case "Backspace":
				e.preventDefault()
				if (rect) commit((g) => clearRect(g, rect))
				return
			case "Escape":
				if (selection) {
					// Drop the selection; a second Escape closes the dialog.
					e.preventDefault()
					e.stopPropagation()
					setSelection(null)
				}
				return
			default:
				break
		}
		if (key.length === 1 && !mod && !e.altKey && focusCell) {
			// Typing over a cell starts editing it with what was typed.
			e.preventDefault()
			startEdit(focusCell.pos, focusCell.col, key)
		}
	}

	// --- Keys inside the cell editor ---------------------------------------
	const onEditorKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
		const ed = editingRef.current
		if (!ed) return
		if (e.key === "Escape") {
			e.preventDefault()
			e.stopPropagation() // not the dialog's Escape
			cancelEdit()
			focusProxy()
			return
		}
		if (ed.kind === "header") {
			if (e.key !== "Enter" && e.key !== "Tab") return
			e.preventDefault()
			commitEdit()
			focusProxy()
			return
		}
		if (e.key === "Enter" || e.key === "Tab" || e.key === "ArrowUp" || e.key === "ArrowDown") {
			e.preventDefault()
			commitEdit()
			focusProxy()
			if (e.key === "Tab") moveFocus(0, e.shiftKey ? -1 : 1, false)
			else if (e.key === "Enter") moveFocus(e.shiftKey ? -1 : 1, 0, false)
			else moveFocus(e.key === "ArrowUp" ? -1 : 1, 0, false)
		}
	}

	// --- Toolbar actions -----------------------------------------------------------
	/** Append a row and land on it — in the column the user clicked on the
	 *  blank line, or the first one from the "+" button. */
	const onAddRow = (col = 0) => {
		commitEdit()
		commit((g) => addRow(g))
		const pos = rowCount
		setSelection({ anchor: { pos, col }, focus: { pos, col } })
		focusProxy()
	}
	const onAddColumn = () => {
		commitEdit()
		const name = freshColumnName(grid)
		commit((g) => addColumn(g, name))
		// The new column comes in selected, its name open to be typed over.
		const col = colCount
		setSelection(
			{ anchor: { pos: rowCount - 1, col }, focus: { pos: 0, col } },
			REVEAL_COLUMN
		)
		setEditing({ kind: "header", col, value: name })
	}
	const onDeleteValues = () => {
		setMenu(null)
		if (!rect) return
		commitEdit()
		commit((g) => clearRect(g, rect))
		focusProxy()
	}
	const onDeleteRows = () => {
		setMenu(null)
		if (!rect) return
		commitEdit()
		commit((g) => deleteRows(g, rect.top, rect.bottom))
		setSelection(null)
		focusProxy()
	}
	const onDeleteColumns = () => {
		setMenu(null)
		if (!rect) return
		commitEdit()
		commit((g) => deleteColumns(g, rect.left, rect.right))
		setSelection(null)
		focusProxy()
	}

	// --- Column filters ------------------------------------------------------
	const filterCol = filterMenu
		? grid.columns.findIndex((column) => column.key === filterMenu.key)
		: -1
	const filterColumn = grid.columns[filterCol]
	const filterKind = filterColumn?.type
	// The categories a values filter lists; a conditions filter needs none.
	const filterValues = useMemo(
		() =>
			filterCol >= 0 && (filterKind === "categorical" || filterKind === "ordinal")
				? columnValues(grid, filterCol)
				: [],
		[grid, filterCol, filterKind]
	)
	const onFilterButton = (key: number) => (e: React.MouseEvent<HTMLButtonElement>) => {
		commitEdit()
		setMenu(null)
		if (filterMenu?.key === key) {
			setFilterMenu(null)
			return
		}
		const box = e.currentTarget.getBoundingClientRect()
		setFilterMenu({
			key,
			x: Math.max(8, Math.min(box.left, window.innerWidth - FILTER_POPOVER_WIDTH - 8)),
			y: box.bottom + 4,
		})
	}
	/** By column key: the popover applies once more as it closes, by which
	 *  time the columns may have moved. */
	const applyFilter = useCallback(
		(key: number, filter: ColumnFilter | null) =>
			commit((g) => {
				const col = g.columns.findIndex((column) => column.key === key)
				return col < 0 ? g : setColumnFilter(g, col, filter)
			}),
		[commit]
	)

	const selectedRows = rect ? rect.bottom - rect.top + 1 : 0
	const selectedCols = rect ? rect.right - rect.left + 1 : 0
	const selectedValues = selectedRows * selectedCols
	/** The selection runs the table's full width / full height. */
	const wholeRows = rect !== null && rect.left === 0 && rect.right === lastCol
	const wholeCols = rect !== null && rect.top === 0 && rect.bottom === lastPos

	// --- Delete menu -----------------------------------------------------------
	// The menu deletes what is highlighted, and what it offers follows where
	// the right-click landed: a cell offers the selected VALUES (the cells
	// are blanked, as the Delete key does), a row number whole ROWS, a column
	// name whole COLUMNS. A right-click outside the selection moves the
	// selection there first, and a row number or column name takes its row or
	// column whole unless whole rows / columns holding it are selected
	// already — so a row or a column is only ever deleted fully highlighted.
	const openMenuAt = (x: number, y: number, items: MenuItem[]) => {
		commitEdit()
		setMenu({
			x: Math.max(0, Math.min(x, window.innerWidth - MENU_WIDTH)),
			y: Math.max(0, Math.min(y, window.innerHeight - 32 * (items.length + 1))),
			items,
		})
	}
	const onRowContextMenu = (pos: number) => (e: React.MouseEvent) => {
		e.preventDefault()
		if (!rect || !wholeRows || pos < rect.top || pos > rect.bottom) selectRow(pos, false)
		openMenuAt(e.clientX, e.clientY, ["rows"])
	}
	const onColContextMenu = (col: number) => (e: React.MouseEvent) => {
		e.preventDefault()
		if (!rect || !wholeCols || col < rect.left || col > rect.right) selectCol(col, false)
		openMenuAt(e.clientX, e.clientY, ["cols"])
	}
	const onCellContextMenu = (pos: number, col: number) => (e: React.MouseEvent) => {
		e.preventDefault()
		if (!rect || !inRect(rect, pos, col)) select({ pos, col }, false)
		openMenuAt(e.clientX, e.clientY, ["values"])
	}
	/** The keyboard's way in (Shift+F10 / the Menu key): below the focus
	 *  cell. It has no row number or column name to land on, so it offers
	 *  the values, and rows / columns when the selection takes them whole
	 *  (Shift+Space / Ctrl+Space). */
	const openMenuAtFocus = () => {
		const el = scroller.current
		if (!el || !focusCell) return
		const box = el.getBoundingClientRect()
		const left =
			GUTTER_WIDTH + widths.slice(0, focusCell.col).reduce((a, b) => a + b, 0)
		const items: MenuItem[] = ["values"]
		if (wholeRows) items.push("rows")
		if (wholeCols) items.push("cols")
		openMenuAt(
			box.left + left - el.scrollLeft,
			box.top + HEADER_HEIGHT + (focusCell.pos + 1) * ROW_HEIGHT - el.scrollTop,
			items
		)
	}
	const menuActions: Record<MenuItem, { label: string; run: () => void }> = {
		values: {
			label: selectedValues !== 1 ? `Delete ${selectedValues} values` : "Delete value",
			run: onDeleteValues,
		},
		rows: {
			label: selectedRows !== 1 ? `Delete ${selectedRows} rows` : "Delete row",
			run: onDeleteRows,
		},
		cols: {
			label: selectedCols !== 1 ? `Delete ${selectedCols} columns` : "Delete column",
			run: onDeleteColumns,
		},
	}
	useEffect(() => {
		if (!menu) return
		const close = () => setMenu(null)
		// Any click outside the menu, or a resize, dismisses it.
		const onDown = (e: MouseEvent) => {
			if (!(e.target as HTMLElement).closest("[data-grid-menu]")) close()
		}
		window.addEventListener("mousedown", onDown)
		window.addEventListener("resize", close)
		return () => {
			window.removeEventListener("mousedown", onDown)
			window.removeEventListener("resize", close)
		}
	}, [menu])

	const menuItem =
		"block w-full px-3 py-1.5 text-left text-sm hover:bg-stone-100 focus:bg-stone-100 focus:outline-none dark:hover:bg-stone-700 dark:focus:bg-stone-700 vc-text"

	return (
		<div className="flex flex-col gap-2">
			{showHistory && (
				<div className="flex flex-wrap items-center gap-3">
					<GridHistoryButtons
						undo={undo}
						redo={redo}
						canUndo={canUndo}
						canRedo={canRedo}
					/>
				</div>
			)}
			<div className="relative">
				<textarea
					ref={proxy}
					aria-label="Selected cells"
					tabIndex={0}
					onKeyDown={onProxyKeyDown}
					onCopy={onCopy}
					onCut={onCut}
					onPaste={onPaste}
					// Pinned inside the grid's box, so focusing it never scrolls
					// the dialog, and transparent rather than display:none, so it
					// can hold focus.
					className="absolute top-0 left-0 h-px w-px resize-none opacity-0"
					// eslint-disable-next-line jsx-a11y/no-autofocus -- the grid is what the user opened this dialog to edit
					autoFocus
				/>
				<div
					ref={scroller}
					onScroll={(e) => {
						setScrollTop(e.currentTarget.scrollTop)
						setMenu(null)
						// The filter popover hangs off a column header: only a
						// sideways scroll moves it away. (Filtering shortens the
						// table, which can scroll it vertically by itself.)
						if (e.currentTarget.scrollLeft !== scrollLeft.current) {
							scrollLeft.current = e.currentTarget.scrollLeft
							setFilterMenu(null)
						}
					}}
					// Scroll anchoring would chase the spacer rows as the window
					// moves and re-scroll the box in a loop; the window math owns
					// the scroll position.
					style={{ overflowAnchor: "none" }}
					className="h-[52vh] min-h-[160px] overflow-auto rounded-sm border border-stone-200 select-none dark:border-stone-700"
				>
					<table
						role="grid"
						aria-label="Data to edit"
						data-tip="edit-grid"
						aria-rowcount={rowCount + 1}
						aria-colcount={colCount + 1}
						className="border-separate border-spacing-0 text-sm"
						style={{ tableLayout: "fixed", width: tableWidth }}
					>
						<colgroup>
							<col style={{ width: GUTTER_WIDTH }} />
							{widths.map((w, i) => (
								<col key={grid.columns[i]?.key ?? i} style={{ width: w }} />
							))}
							<col style={{ width: ADD_WIDTH }} />
						</colgroup>
						<thead>
							<tr role="row" style={{ height: HEADER_HEIGHT }}>
								<th
									scope="col"
									className="sticky top-0 left-0 z-[3] border-r border-b border-stone-200 bg-stone-100 dark:border-stone-700 dark:bg-stone-800"
								/>
								{grid.columns.map((column, col) => {
									const sorted = grid.sort?.col === col ? grid.sort.dir : null
									const filtered = columnFilter(grid, col) !== null
									const filterOpen = filterMenu?.key === column.key
									const whole = rect !== null && col >= rect.left && col <= rect.right
									const isEditing = editing?.kind === "header" && editing.col === col
									return (
										<th
											key={column.key}
											scope="col"
											role="columnheader"
											aria-sort={
												sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"
											}
											onContextMenu={onColContextMenu(col)}
											onMouseDown={(e) => {
												if (e.button !== 0 || isEditing) return
												if ((e.target as HTMLElement).closest("button")) return
												e.preventDefault()
												commitEdit()
												drag.current = "cols"
												selectCol(col, e.shiftKey)
												focusProxy()
											}}
											onMouseEnter={() => {
												if (drag.current === "cols") selectCol(col, true)
											}}
											onDoubleClick={(e) => {
												if (isEditing) return
												if ((e.target as HTMLElement).closest("button")) return
												commitEdit()
												setEditing({ kind: "header", col, value: column.name })
											}}
											className={c(
												"sticky top-0 z-[2] border-r border-b border-stone-200 bg-stone-100 px-2 text-left font-medium whitespace-nowrap text-stone-600 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300",
												whole && "bg-indigo-100 dark:bg-indigo-900/50"
											)}
										>
											<div className="flex items-center gap-1">
												{isEditing ? (
													<input
														aria-label="Column name"
														value={editing.value}
														onChange={(e) =>
															setEditing({ kind: "header", col, value: e.target.value })
														}
														onKeyDown={onEditorKeyDown}
														onBlur={commitEdit}
														onFocus={(e) => e.target.select()}
														className="vc-focus-ring min-w-0 flex-1 rounded border border-blue-400 bg-white px-1 py-0 font-medium select-text dark:bg-stone-900 vc-text"
														// eslint-disable-next-line jsx-a11y/no-autofocus -- the box replaces the name the user just double-clicked
														autoFocus
													/>
												) : (
													<span className="min-w-0 flex-1 truncate">{column.name}</span>
												)}
												<button
													type="button"
													// The app's hover label, on its usual slow reveal.
													title="Filter"
													aria-label={`Filter ${column.name}`}
													aria-haspopup="dialog"
													aria-expanded={filterOpen}
													data-grid-filter-toggle
													{...(filtered ? { "data-filtered": "true" } : {})}
													onClick={onFilterButton(column.key)}
													className={c(
														"flex-shrink-0 rounded-sm p-0.5 leading-none transition-colors",
														filtered || filterOpen
															? "text-vc-brand-text dark:text-vc-electric-indigo-300"
															: "text-stone-400 hover:text-stone-700 dark:text-stone-500 dark:hover:text-stone-200"
													)}
												>
													<FilterGlyph filled={filtered} />
												</button>
												<button
													type="button"
													aria-label={`Sort by ${column.name}`}
													onClick={() => {
														commitEdit()
														commit((g) => applySort(g, nextSort(g.sort, col)))
													}}
													className={c(
														"flex-shrink-0 px-0.5 text-xs leading-none",
														sorted
															? "text-vc-brand-text dark:text-vc-electric-indigo-300"
															: "text-stone-400 hover:text-stone-700 dark:text-stone-500 dark:hover:text-stone-200"
													)}
												>
													{sorted === "asc" ? "▲" : sorted === "desc" ? "▼" : "⇅"}
												</button>
											</div>
										</th>
									)
								})}
								<th
									scope="col"
									className="sticky top-0 z-[2] border-b border-stone-200 bg-stone-100 p-0 text-center dark:border-stone-700 dark:bg-stone-800"
								>
									<button
										type="button"
										onClick={onAddColumn}
										aria-label="Add column"
										data-tip="edit-add-column"
										title="Add column"
										className="h-full w-full text-base leading-none font-medium hover:text-brand-500 dark:hover:text-indigo-400 vc-muted"
									>
										+
									</button>
								</th>
							</tr>
						</thead>
						<tbody>
							{topSpacer > 0 && (
								<tr aria-hidden="true" style={{ height: topSpacer }}>
									<td colSpan={colCount + 2} />
								</tr>
							)}
							{grid.order.slice(firstPos, endPos).map((rowIndex, i) => {
								const pos = firstPos + i
								const row = grid.rows[rowIndex]
								if (!row) return null
								const wholeRow = rect !== null && pos >= rect.top && pos <= rect.bottom
								return (
									<tr key={row.key} role="row" aria-rowindex={pos + 2} style={{ height: ROW_HEIGHT }}>
										<th
											scope="row"
											onContextMenu={onRowContextMenu(pos)}
											onMouseDown={(e) => {
												if (e.button !== 0) return
												e.preventDefault()
												commitEdit()
												drag.current = "rows"
												selectRow(pos, e.shiftKey)
												focusProxy()
											}}
											onMouseEnter={() => {
												if (drag.current === "rows") selectRow(pos, true)
											}}
											className={c(
												"sticky left-0 z-[1] border-r border-b border-stone-200 bg-stone-100 px-1 text-center text-xs font-normal tabular-nums text-stone-500 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-400",
												wholeRow && "bg-indigo-100 dark:bg-indigo-900/50"
											)}
										>
											{pos + 1}
										</th>
										{grid.columns.map((column, col) => {
											const value = row.cells[col] ?? ""
											const selected = rect !== null && inRect(rect, pos, col)
											const isFocus = focusCell?.pos === pos && focusCell.col === col
											const isEditing =
												editing?.kind === "cell" && editing.pos === pos && editing.col === col
											const numeric =
												column.type === "quantitative" || column.type === "temporal"
											const isChanged = changed(grid, pos, col)
											return (
												<td
													key={column.key}
													role="gridcell"
													aria-selected={selected}
													aria-colindex={col + 2}
													{...(isChanged ? { "data-edited": "true" } : {})}
													onContextMenu={onCellContextMenu(pos, col)}
													onMouseDown={(e) => {
														if (e.button !== 0 || isEditing) return
														e.preventDefault()
														commitEdit()
														drag.current = "cells"
														select({ pos, col }, e.shiftKey)
														focusProxy()
													}}
													onMouseEnter={() => {
														if (drag.current === "cells") select({ pos, col }, true)
													}}
													onDoubleClick={() => {
														if (isEditing) return
														commitEdit()
														startEdit(pos, col, value)
													}}
													className={c(
														"border-r border-b border-stone-100 px-2 whitespace-nowrap text-stone-700 dark:border-stone-800 dark:text-stone-200",
														numeric ? "text-right font-mono tabular-nums" : "text-left",
														selected && "bg-indigo-100 dark:bg-indigo-900/50",
														isFocus && !isEditing && "vc-grid-focus",
														isChanged && "vc-edited-cell",
														!isEditing && "overflow-hidden text-ellipsis"
													)}
												>
													{isEditing ? (
														<input
															aria-label="Cell value"
															value={editing.value}
															onChange={(e) =>
																setEditing({ kind: "cell", pos, col, value: e.target.value })
															}
															onKeyDown={onEditorKeyDown}
															onBlur={commitEdit}
															className={c(
																"w-full bg-transparent outline-none select-text",
																numeric && "text-right font-mono tabular-nums"
															)}
															// eslint-disable-next-line jsx-a11y/no-autofocus -- the box replaces the cell the user just chose to edit
															autoFocus
														/>
													) : (
														value
													)}
												</td>
											)
										})}
										<td />
									</tr>
								)
							})}
							{bottomSpacer > 0 && (
								<tr aria-hidden="true" style={{ height: bottomSpacer }}>
									<td colSpan={colCount + 2} />
								</tr>
							)}
							{/* The blank line under the data: its "+" (or a click in
							  * any of its cells) adds a row and lands there. */}
							<tr role="row" aria-rowindex={rowCount + 2} style={{ height: ROW_HEIGHT }}>
								<th
									scope="row"
									className="sticky left-0 z-[1] border-r border-stone-200 bg-stone-100 p-0 text-center dark:border-stone-700 dark:bg-stone-800"
								>
									<button
										type="button"
										onClick={() => onAddRow()}
										aria-label="Add row"
										title="Add row"
										className="h-full w-full text-base leading-none font-medium hover:text-brand-500 dark:hover:text-indigo-400 vc-muted"
									>
										+
									</button>
								</th>
								{grid.columns.map((column, col) => (
									<td
										key={column.key}
										onMouseDown={(e) => {
											if (e.button !== 0) return
											e.preventDefault()
											onAddRow(col)
										}}
										className="cursor-cell border-r border-stone-100 bg-stone-50/60 dark:border-stone-800 dark:bg-stone-900/40"
									/>
								))}
								<td />
							</tr>
						</tbody>
					</table>
				</div>
				{filterMenu && filterColumn && (
					<ColumnFilterPopover
						key={filterMenu.key}
						name={filterColumn.name}
						type={filterColumn.type}
						format={filterColumn.format}
						filter={columnFilter(grid, filterCol)}
						values={filterValues}
						x={filterMenu.x}
						y={filterMenu.y}
						onApply={(filter) => applyFilter(filterMenu.key, filter)}
						onClose={() => {
							setFilterMenu(null)
							focusProxy()
						}}
					/>
				)}
				{menu && rect && (
					<div
						role="menu"
						aria-label="Selection"
						data-grid-menu
						tabIndex={-1}
						onKeyDown={(e) => {
							if (e.key === "Escape") {
								e.preventDefault()
								e.stopPropagation() // not the dialog's Escape
								setMenu(null)
								focusProxy()
							}
						}}
						style={{ position: "fixed", left: menu.x, top: menu.y, width: MENU_WIDTH }}
						className="z-30 rounded border border-stone-200 bg-white py-1 shadow-lg dark:border-stone-700 dark:bg-stone-800"
					>
						{menu.items.map((item, i) => (
							<button
								key={item}
								type="button"
								role="menuitem"
								onClick={menuActions[item].run}
								className={menuItem}
								// eslint-disable-next-line jsx-a11y/no-autofocus -- the menu the user just opened takes focus, as a native one does
								autoFocus={i === 0}
							>
								{menuActions[item].label}
							</button>
						))}
					</div>
				)}
			</div>
		</div>
	)
}
