import { backgroundPaint, type BackgroundFill } from "../../lib/backgroundFill"

/** The "Theme default" radio's label for a background (Aesthetics → Chart
 *  background, Legend → Box → Background): the words, then a swatch of the
 *  theme's color at its opacity, or "(transparent)" when it paints
 *  nothing. */
export const ThemeDefaultBackgroundLabel = ({ fill }: { fill: BackgroundFill }) => (
	<span className="inline-flex items-center gap-2">
		Theme default
		{fill.opacity > 0 ? (
			<span
				aria-hidden
				className="inline-block h-4 w-8 rounded border border-stone-300 dark:border-stone-700"
				style={{ backgroundColor: backgroundPaint(fill) }}
			/>
		) : (
			<span className="vc-muted">(transparent)</span>
		)}
	</span>
)
