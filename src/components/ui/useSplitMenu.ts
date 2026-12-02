import { useEffect, useRef, useState, type KeyboardEvent } from "react"

/** A split button's dropdown (the editor's Save, the header's New
 *  visualization, the sidebar's Upload data): open state, the wrapper ref a
 *  pointer-down outside of closes it, and the wrapper's Escape handler,
 *  which closes it and hands focus back to the arrow segment (the element
 *  carrying `aria-haspopup="menu"`). Style the parts with `menuStyles.ts`. */
export const useSplitMenu = () => {
	const [open, setOpen] = useState(false)
	const ref = useRef<HTMLDivElement>(null)
	useEffect(() => {
		if (!open) return
		const onPointerDown = (e: PointerEvent) => {
			if (!ref.current?.contains(e.target as Node)) setOpen(false)
		}
		document.addEventListener("pointerdown", onPointerDown)
		return () => document.removeEventListener("pointerdown", onPointerDown)
	}, [open])
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key !== "Escape" || !open) return
		e.stopPropagation()
		setOpen(false)
		ref.current?.querySelector<HTMLElement>("[aria-haspopup=menu]")?.focus()
	}
	return { open, setOpen, ref, onKeyDown }
}
