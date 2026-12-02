/** Announce that the user finished something worth counting — created a
 *  visual, exported an image, published an embed — as a DOM event on
 *  `window`. The editor itself does nothing with it and sends it nowhere:
 *  it exists so that whoever hosts the editor can listen and keep their own
 *  count, with their own tools, without the editor knowing about any of
 *  them. With no listener (the default) this is a no-op.
 *
 *    window.addEventListener("vis-components:usage", (e) => {
 *      const { name, kind } = e.detail   // "export", "png"
 *    })
 *
 *  The detail is deliberately tiny: WHAT happened and, where it matters,
 *  one fixed word about how (an image format). Never a name, an id, a
 *  value or anything else the user typed or uploaded — a listener is host
 *  code, but what is announced here should be safe to count anywhere. */

export const USAGE_EVENT = "vis-components:usage"

export type UsageDetail =
	/** A new visual was saved for the first time. */
	| { name: "visual-created" }
	/** An image file was written from the Export dialog. */
	| { name: "export"; kind: "png" | "jpeg" | "svg" | "pdf" }
	/** An embed was published for the first time (republishing is not
	 *  announced). */
	| { name: "publish" }

export const announceUsage = (detail: UsageDetail): void => {
	try {
		window.dispatchEvent(new CustomEvent<UsageDetail>(USAGE_EVENT, { detail }))
	} catch {
		// Counting is never worth an error in the thing being counted.
	}
}
