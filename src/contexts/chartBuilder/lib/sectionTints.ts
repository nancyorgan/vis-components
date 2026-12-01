/** The person's own color for an editor sidebar section (Legend, Caption,
 *  …): press and hold a section's name, or open its context menu, and pick
 *  one (`components/ui/SectionColorPicker`). Purple is the app's brand and
 *  every section's default, so it is never stored — a section with no entry
 *  is purple. The choice belongs to the person, not the visual: device-local
 *  (`sectionTintsAtom`, localStorage `vis-components:sectionTints`), never
 *  saved with a visual, never in undo, never sent to the server.
 *
 *  `AsideSection` puts the stored id on its wrapper as `data-vc-tint`, and
 *  the `[data-vc-tint]` rules in vis-components.css recolor everything
 *  inside. The picker's chips read `--vc-tint-swatch-<id>` from the same
 *  file. */

/** Every color the picker offers, in the picker's order. */
export const SECTION_COLORS = [
	{ id: "purple", name: "Purple" },
	{ id: "blue", name: "Bright blue" },
	{ id: "green", name: "Emerald" },
	{ id: "orange", name: "Orange" },
	{ id: "pink", name: "Hot pink" },
	{ id: "maroon", name: "Maroon" },
	{ id: "black", name: "Black" },
] as const

/** A color in the picker, purple (the default) included. */
export type SectionColor = (typeof SECTION_COLORS)[number]["id"]

/** A color that is stored and set as `data-vc-tint`: anything but purple. */
export type SectionTintId = Exclude<SectionColor, "purple">

/** Stored choices, keyed by the section's title exactly as
 *  `sidebarCollapsedAtom` is. A missing title is purple. */
export type SectionTints = Readonly<Record<string, SectionTintId>>

const TINT_IDS: ReadonlySet<string> = new Set(
	SECTION_COLORS.map((c) => c.id).filter((id) => id !== "purple")
)

export const isSectionTintId = (v: unknown): v is SectionTintId =>
	typeof v === "string" && TINT_IDS.has(v)

/** What was stored, kept only where it names a known tint. Anything else —
 *  not an object, an unknown or retired id, "purple", a non-string — reads
 *  as purple (dropped), so a hand-edited or older value can't break the
 *  sidebar. */
export const sanitizeSectionTints = (raw: unknown): SectionTints => {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {}
	const out: Record<string, SectionTintId> = {}
	for (const [title, id] of Object.entries(raw)) {
		if (isSectionTintId(id)) out[title] = id
	}
	return out
}

/** The section's color: its stored tint, else purple. */
export const sectionColorOf = (
	tints: SectionTints,
	title: string
): SectionColor => {
	const id = Object.hasOwn(tints, title) ? tints[title] : undefined
	return isSectionTintId(id) ? id : "purple"
}

/** `tints` with `title` set to `color`. Purple removes the entry rather than
 *  storing it. Returns `tints` itself when nothing changes. */
export const withSectionColor = (
	tints: SectionTints,
	title: string,
	color: SectionColor
): SectionTints => {
	if (sectionColorOf(tints, title) === color) return tints
	const next: Record<string, SectionTintId> = { ...tints }
	if (color === "purple") delete next[title]
	else next[title] = color
	return next
}

/** CSS color for a color's picker chip (defined in vis-components.css). */
export const sectionColorSwatch = (color: SectionColor): string =>
	`var(--vc-tint-swatch-${color})`
