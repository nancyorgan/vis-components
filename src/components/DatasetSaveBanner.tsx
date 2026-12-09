import { useState } from "react"
import { useAtomValue, useSetAtom } from "jotai"
import {
	datasetIndexAtom,
	datasetSaveProblemsAtom,
	dismissDeletedDatasetProblemsAtom,
	retryDatasetSaveAtom,
	type DatasetSaveProblem,
} from "../contexts/chartBuilder/store/atoms"
import { Button } from "./ui/Button"

/** "“A”", "“A” and “B”", "“A”, “B” and “C”". */
export const nameList = (names: readonly string[]): string => {
	const quoted = names.map((n) => `“${n}”`)
	return quoted.length <= 1
		? (quoted[0] ?? "")
		: `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}`
}

/** The problems this banner speaks for. A save refused because this build
 *  is behind the server's is `StaleBuildBanner`'s to explain (it asks for
 *  the reload), so it is left out here; Try again could not help it. */
export const bannerProblems = (
	problems: Readonly<Record<string, DatasetSaveProblem>>
): Record<string, DatasetSaveProblem> =>
	Object.fromEntries(
		Object.entries(problems).filter(([, p]) => !(p.kind === "error" && p.reason === "stale"))
	)

/** One group of data sets the banner says one sentence about. */
type Group =
	| "conflict"
	| "unreachable"
	| "refused"
	| "unknown"
	| "unreachable-partly"
	| "refused-partly"
	| "unknown-partly"
	| "deleted"

const groupOf = (problem: DatasetSaveProblem): Group | null => {
	if (problem.kind === "conflict" || problem.kind === "deleted") return problem.kind
	if (problem.reason === "stale") return null
	return problem.bodyStored ? `${problem.reason}-partly` : problem.reason
}

const GROUP_ORDER: readonly Group[] = [
	"conflict",
	"unreachable",
	"refused",
	"unknown",
	"unreachable-partly",
	"refused-partly",
	"unknown-partly",
	"deleted",
]

/** Whether a reload loses the change: true unless it is stored already (its
 *  body landed) or was dropped (the data set was deleted). */
const lostOnReload = (problem: DatasetSaveProblem): boolean =>
	problem.kind === "conflict" || (problem.kind === "error" && !problem.bodyStored)

/** One sentence per kind of problem, naming the data sets it hit, then what
 *  a reload would cost, said only of the changes it would lose. Exported
 *  for the test. */
export const datasetSaveBannerText = (
	problems: Readonly<Record<string, DatasetSaveProblem>>,
	nameOf: (id: string) => string | undefined
): string => {
	const shown = bannerProblems(problems)
	const ids = Object.keys(shown)
	const named = (hit: readonly string[]) => {
		const names = hit.map((id) => {
			const problem = shown[id]
			return problem?.kind === "deleted" ? problem.name : nameOf(id)
		})
		const one = hit.length === 1
		if (names.every((n): n is string => n !== undefined)) {
			return `the data set${one ? "" : "s"} ${nameList(names)}`
		}
		return one ? "a data set" : `${hit.length} data sets`
	}
	const sentences: string[] = []
	for (const group of GROUP_ORDER) {
		const hit = ids.filter((id) => {
			const problem = shown[id]
			return problem !== undefined && groupOf(problem) === group
		})
		if (hit.length === 0) continue
		const one = hit.length === 1
		const what = named(hit)
		const change = `Your last change${one ? "" : "s"} to ${what}`
		const was = one ? "was" : "were"
		const it = one ? "it" : "them"
		switch (group) {
			case "conflict":
				sentences.push(
					`${change} ${was} not saved because someone else was saving ${it} at the same time.`
				)
				break
			case "unreachable":
				sentences.push(`${change} ${was} not saved because the server could not be reached.`)
				break
			case "refused":
				sentences.push(`${change} ${was} not saved because the server refused ${it}.`)
				break
			case "unknown":
				sentences.push(`${change} could not be saved.`)
				break
			case "unreachable-partly":
				sentences.push(
					`${change} ${was} saved, but saving did not finish because the server could not be reached.`
				)
				break
			case "refused-partly":
				sentences.push(
					`${change} ${was} saved, but saving did not finish because the server refused part of it.`
				)
				break
			case "unknown-partly":
				sentences.push(`${change} ${was} saved, but saving did not finish.`)
				break
			case "deleted": {
				const sets = what.charAt(0).toUpperCase() + what.slice(1)
				sentences.push(
					`${sets} ${was} deleted by someone else, so your last change${one ? "" : "s"} to ${it} ${was} not saved.`
				)
				break
			}
		}
	}
	const lost = ids.filter((id) => {
		const problem = shown[id]
		return problem !== undefined && lostOnReload(problem)
	})
	if (lost.length > 0) {
		sentences.push(
			lost.length === ids.length
				? `${lost.length === 1 ? "It" : "They"} will be lost if you reload the page.`
				: `Your change${lost.length === 1 ? "" : "s"} to ${named(lost)} will be lost if you reload the page.`
		)
	}
	return sentences.join(" ")
}

/** Shown while a change to a data set is in this tab's memory but not saved
 *  (`datasetSaveProblemsAtom`): someone else kept saving the same data set,
 *  or the save failed (the server could not be reached, or refused it), or
 *  only part of a save landed; and when someone else deleted a data set
 *  this tab had changed. The chart on screen draws the unsaved data, so a
 *  reload would lose it. "Try again" reads what is stored and makes the
 *  change again on it (`retryDatasetSaveAtom`); a data set leaves the banner
 *  once a save of it lands. A deleted one can only be dismissed. Sits with
 *  `StaleBuildBanner`, same shape; a save refused because this build is
 *  behind is that banner's to say. */
export const DatasetSaveBanner = () => {
	const problems = useAtomValue(datasetSaveProblemsAtom)
	const index = useAtomValue(datasetIndexAtom)
	const retry = useSetAtom(retryDatasetSaveAtom)
	const dismiss = useSetAtom(dismissDeletedDatasetProblemsAtom)
	const [busy, setBusy] = useState(false)
	const shown = bannerProblems(problems)
	const ids = Object.keys(shown)
	if (ids.length === 0) return null
	const retryable = ids.filter((id) => shown[id]?.kind !== "deleted")
	const deleted = ids.length > retryable.length
	const tryAgain = async () => {
		setBusy(true)
		try {
			// A failure leaves its data set flagged, so the banner stays.
			await Promise.allSettled(retryable.map((id) => retry(id)))
		} finally {
			setBusy(false)
		}
	}
	return (
		<div
			role="alert"
			className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
		>
			<span>{datasetSaveBannerText(shown, (id) => index[id]?.name)}</span>
			{retryable.length > 0 && (
				<Button compact disabled={busy} onClick={() => void tryAgain()}>
					{busy ? "Saving…" : "Try again"}
				</Button>
			)}
			{deleted && (
				<Button compact onClick={() => dismiss()}>
					Dismiss
				</Button>
			)}
		</div>
	)
}
