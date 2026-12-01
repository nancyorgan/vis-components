/** Puts back one browser rule happy-dom (20 and later) breaks: a click on a
 *  button, link or other control INSIDE a `<label>` does not toggle the
 *  label's checkbox. The HTML spec makes a label's activation do nothing
 *  for clicks on its interactive descendants, and browsers follow it.
 *  happy-dom activates the label for a click on any descendant, and does it
 *  while the click is still bubbling, before React's root listener can call
 *  `preventDefault` — so an edit button that sits in a checkbox's label
 *  (ReshapePanel's ƒ marker) would tick the box in tests and never in a
 *  browser.
 *
 *  Only that rule is restored: a click on plain text inside a label still
 *  activates it, as in a browser. `vitest.setup.ts` installs this once per
 *  test file. */

/** Interactive content, as the HTML spec lists it. */
const INTERACTIVE =
	'a[href], audio[controls], button, details, embed, iframe, img[usemap], input:not([type="hidden"]), label, select, textarea, video[controls]'

export const installLabelActivationFix = (): void => {
	const proto = HTMLLabelElement.prototype
	// happy-dom's own override: dispatch to the label, then activate it.
	const dispatchAndActivate = proto.dispatchEvent
	// What that override calls first (`super.dispatchEvent`): dispatch alone.
	const dispatchOnly = (Object.getPrototypeOf(proto) as HTMLElement).dispatchEvent
	proto.dispatchEvent = function (this: HTMLLabelElement, event: Event): boolean {
		const target = event.target
		if (event.type === "click" && target instanceof Element && target !== this) {
			const interactive = target.closest(INTERACTIVE)
			if (
				interactive !== null &&
				interactive !== this &&
				interactive !== this.control &&
				this.contains(interactive)
			) {
				return dispatchOnly.call(this, event)
			}
		}
		return dispatchAndActivate.call(this, event)
	}
}
