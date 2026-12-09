import { useAtomValue } from "jotai"
import { useStaleBuild } from "../contexts/chartBuilder/lib/storage/staleBuild"
import {
	datasetIndexAtom,
	datasetSaveProblemsAtom,
} from "../contexts/chartBuilder/store/atoms"
import { nameList } from "./DatasetSaveBanner"
import { Button } from "./ui/Button"

/** What the banner says about unsaved work. The editor draft lives in
 *  localStorage, so a reload picks it back up; a data set change this build
 *  could not save lives only in this tab's memory, so it is named as the
 *  exception (`DatasetSaveBanner` leaves those to this banner). Exported for
 *  the test. */
export const staleBuildText = (lost: readonly (string | undefined)[]): string => {
	const intro =
		"A newer version of this app has been deployed, so this tab can no longer save."
	if (lost.length === 0) {
		return `${intro} Reload to keep working — your unsaved changes are kept.`
	}
	const one = lost.length === 1
	const known = lost.every((n): n is string => n !== undefined)
	const sets = known
		? `the data set${one ? "" : "s"} ${nameList(lost)}`
		: one
			? "a data set"
			: `${lost.length} data sets`
	return (
		`${intro} Reload to keep working — your unsaved changes are kept, except your last ` +
		`change${one ? "" : "s"} to ${sets}: make ${one ? "it" : "them"} again after reloading.`
	)
}

/** Shown once the server has refused a write from this build as behind its
 *  content schema (a deploy landed while this tab was open). Saving is off
 *  until the page reloads; the editor draft lives in localStorage, so a
 *  reload picks the unsaved work back up, except a data set change refused
 *  this way, which the banner names. */
export const StaleBuildBanner = () => {
	const stale = useStaleBuild()
	const problems = useAtomValue(datasetSaveProblemsAtom)
	const index = useAtomValue(datasetIndexAtom)
	if (!stale) return null
	const lost = Object.entries(problems)
		.filter(([, p]) => p.kind === "error" && p.reason === "stale")
		.map(([id]) => index[id]?.name)
	return (
		<div
			role="alert"
			className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
		>
			<span>{staleBuildText(lost)}</span>
			<Button compact onClick={() => window.location.reload()}>
				Reload
			</Button>
		</div>
	)
}
