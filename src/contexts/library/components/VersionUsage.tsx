import {
	Fragment,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
	type ReactNode,
} from "react"
import { useAtomValue } from "jotai"
import { Button } from "../../../components/ui/Button"
import { dependentVersionNumbers } from "../../chartBuilder/lib/deleteDatasetVersions"
import type { DatasetMeta } from "../../chartBuilder/lib/types"
import { visualsAtom } from "../../chartBuilder/store/atoms"
import { useDeleteDatasetVersions } from "../hooks/useDatasetActions"
import {
	deletableVersionIds,
	versionDeleteBlock,
	type UsageVisual,
	type VersionUse,
} from "../lib/versionUsage"
import { OpenVisualLink } from "./OpenVisualLink"
import { VisualThumbnail } from "./VisualThumbnail"

/** The Data tab preview's word on who uses the version shown, and its
 *  cleanup: deleting a version nothing holds for good, one at a time or all
 *  of them at once (`lib/versionUsage.ts` decides what may go). */

const LINK = "underline hover:text-stone-900 dark:hover:text-white"

/** A quiet action that shows a word — the preview's More,
 *  the "+N more" here: brand-purple text, no fill. The one filled button in
 *  the preview's header is New visualization. */
export const TEXT_ACTION =
	"inline-flex shrink-0 items-center gap-1 rounded px-1 py-1 text-sm font-medium whitespace-nowrap text-vc-brand-text vc-focus-ring hover:underline dark:text-vc-electric-indigo-300"

/** Up to three names in full; past that the first two "and N more". */
const MAX_NAMES = 3

/** Cards before "+N more". */
const MAX_CARDS = 4

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** "A", "A and B", "A, B and C", "A, B and 3 more" — each visual a link
 *  that opens it; `extra` (plain text) joins the end. */
const NameList = ({
	visuals,
	extra,
}: {
	visuals: readonly UsageVisual[]
	extra?: string
}) => {
	const items: Array<{ key: string; node: ReactNode }> = visuals.map((v) => ({
		key: v.id,
		node: (
			<OpenVisualLink visual={v} className={LINK}>
				{v.name}
			</OpenVisualLink>
		),
	}))
	if (extra) items.push({ key: "extra", node: extra })
	const shown =
		items.length > MAX_NAMES
			? [...items.slice(0, 2), { key: "more", node: `${items.length - 2} more` }]
			: items
	return (
		<>
			{shown.map(({ key, node }, i) => (
				<Fragment key={key}>
					{i === 0 ? "" : i === shown.length - 1 ? " and " : ", "}
					{node}
				</Fragment>
			))}
		</>
	)
}

const UNSAVED = "an unsaved visualization in the editor"
const UNSAVED_CARD = "An unsaved visualization in the editor"

/** A card: the visual's library thumbnail with its name beside it, one
 *  line, truncated by CSS only (the full name is the link's text, so a
 *  screen reader reads all of it). */
const CARD = "flex min-w-0 max-w-52 items-center gap-2 rounded-card p-1 pr-2"
const CARD_THUMB = "h-11 w-16 min-w-10 rounded-card"
const CARD_NAME = "min-w-0 truncate text-xs vc-text"

/** "Used by" and a card per visualization holding the version — the ones
 *  drawing it first — each the link that opens it; the editor's unsaved
 *  draft is a card too, with no link. Four, then "+N more" opens the rest
 *  in place; collapsed, the cards keep to one line. */
const UsedByCards = ({
	holders,
	unsavedDraft,
	trashed,
}: {
	holders: readonly UsageVisual[]
	unsavedDraft: boolean
	trashed: number
}) => {
	// The thumbnails ride on the full visual rows.
	const visuals = useAtomValue(visualsAtom)
	const byId = useMemo(() => new Map(visuals.map((v) => [v.id, v])), [visuals])
	const [expanded, setExpanded] = useState(false)
	const labelId = useId()
	const listId = useId()
	const cards: Array<{ key: string; node: ReactNode }> = holders.map((v) => ({
		key: v.id,
		node: (
			<OpenVisualLink
				visual={v}
				draggable={false}
				className={`${CARD} vc-focus-ring hover:bg-stone-100 dark:hover:bg-stone-800`}
			>
				<VisualThumbnail visual={byId.get(v.id) ?? null} className={CARD_THUMB} />
				<span className={CARD_NAME}>{v.name}</span>
			</OpenVisualLink>
		),
	}))
	if (unsavedDraft)
		cards.push({
			key: "unsaved-draft",
			node: (
				<div className={CARD} data-unsaved-draft>
					<VisualThumbnail visual={null} className={CARD_THUMB} />
					<span className={CARD_NAME}>{UNSAVED_CARD}</span>
				</div>
			),
		})
	const more = cards.length - MAX_CARDS
	const shown = expanded || more <= 0 ? cards : cards.slice(0, MAX_CARDS)
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
			<span id={labelId} className="shrink-0 vc-text">
				Used by
			</span>
			<ul
				id={listId}
				aria-labelledby={labelId}
				className={`flex max-w-full min-w-0 items-center gap-1 ${
					expanded ? "flex-wrap" : "overflow-hidden"
				}`}
			>
				{shown.map(({ key, node }) => (
					<li key={key} className="flex min-w-0">
						{node}
					</li>
				))}
			</ul>
			{more > 0 && (
				<button
					type="button"
					className={TEXT_ACTION}
					aria-expanded={expanded}
					aria-controls={listId}
					onClick={() => setExpanded((v) => !v)}
				>
					{expanded ? "Show fewer" : `+${more} more`}
				</button>
			)}
			{trashed > 0 && <span className="vc-muted">(and {trashed} in the Trash)</span>}
		</div>
	)
}

/** Who uses the version shown — a card per visualization (`UsedByCards`),
 *  or one muted line when none does — and a quieter line naming the
 *  visualizations that hold only the data set's OTHER versions. Nothing
 *  until the visuals list is authoritative: before then "no visualization
 *  holds it" would be a guess. */
export const VersionUsageLines = ({
	usage,
	versionId,
	ready,
}: {
	usage: ReadonlyMap<string, VersionUse>
	versionId: string
	ready: boolean
}) => {
	const use = usage.get(versionId)
	if (!use || !ready) return null
	const mine = new Set(use.holders.map((v) => v.id))
	const others = new Map<string, UsageVisual>()
	let draftElsewhere = false
	for (const [id, other] of usage) {
		if (id === versionId) continue
		for (const v of other.holders) if (!mine.has(v.id)) others.set(v.id, v)
		if (other.unsavedDraft && !use.unsavedDraft) draftElsewhere = true
	}
	const otherVisuals = [...others.values()].sort((a, b) =>
		a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })
	)
	const trashed = use.trashed.length
	return (
		<div className="flex min-w-0 flex-col gap-1 text-sm" data-testid="version-usage">
			{use.holders.length > 0 || use.unsavedDraft ? (
				<UsedByCards
					// A fresh "+N more" per version shown.
					key={versionId}
					holders={use.holders}
					unsavedDraft={use.unsavedDraft}
					trashed={trashed}
				/>
			) : trashed > 0 ? (
				<p className="vc-muted">
					{trashed === 1
						? "Only a visualization in the Trash holds this version."
						: `Only ${trashed} visualizations in the Trash hold this version.`}
				</p>
			) : (
				<p className="vc-muted">Not used by any visualization.</p>
			)}
			{(otherVisuals.length > 0 || draftElsewhere) && (
				<p className="vc-muted">
					Other versions are used by{" "}
					<NameList
						visuals={otherVisuals}
						extra={draftElsewhere ? UNSAVED : undefined}
					/>
					.
				</p>
			)}
		</div>
	)
}

/** What the confirmation asks for. */
type Pending =
	| { kind: "one"; ids: string[] }
	| { kind: "unused"; ids: string[]; keptLatest: boolean }

const madeFromSentence = (numbers: number[], from: "it" | "them"): string => {
	if (numbers.length === 0) return ""
	const list = numbers.map((n) => `v${n}`).join(", ")
	return numbers.length === 1
		? ` A version made from ${from} (${list}) loses its source.`
		: ` Versions made from ${from} (${list}) lose their source.`
}

/** One of the cleanup's actions, for the preview's More menu: what it says,
 *  and why it can't run now (null = it can). */
export type CleanupAction = {
	key: string
	label: string
	reason: string | null
	onSelect: () => void
}

export type VersionCleanup = {
	/** Empty for a data set with one version: it always keeps one. */
	actions: CleanupAction[]
	notice: {
		asked: Pending | null
		message: string
		busy: boolean
		status: string | null
		/** The store kept the versions (see `inUseText`). */
		warning: string | null
		error: string | null
		/** Counts finished deletes (done or failed), so the notice can
		 *  take focus after each one, the same words twice included. */
		outcome: number
		cancel: () => void
		confirm: () => void
	}
}

const DELETING = "Deleting…"

/** When the store refused a delete because something uses a version now:
 *  a chart or published copy this tab did not load (another person's, or
 *  one saved after the page loaded), so the panel cannot show it until a
 *  reload. */
export const inUseText = (count: number): string =>
	`Nothing was deleted: a visualization or a published copy started using ${
		count === 1 ? "this version" : "one of these versions"
	}. Reload the page to see what uses it.`

/** When the store could not check what uses the versions: the data set's
 *  list of versions is not stored (a save was cut off), and a
 *  visualization with no list of its own is on it. A reload repairs the
 *  list. */
const UNCHECKED =
	"Nothing was deleted: the server could not check what uses this data set's versions right now. Reload the page and try again."

/** When the delete was made here but not saved; the page's banner
 *  (`DatasetSaveBanner`) offers to try again. */
const NOT_SAVED = "The delete was not saved. Use Try again at the top of the page."

/** When someone else deleted the whole data set while this delete was on
 *  its way: nothing is left to delete from. */
const GONE = "Nothing was deleted here: someone else deleted this data set."

/** Delete the version shown for good, or every version nothing holds — as
 *  menu actions (`actions`) whose confirmation, outcome and error show in
 *  the panel (`VersionCleanupNotice`). Each asks first; the guards are
 *  checked again when it runs (`useDeleteDatasetVersions`). An action that
 *  can't run says why; none is offered for a data set with one version. */
export const useVersionCleanup = ({
	meta,
	versionId,
	usage,
	ready,
}: {
	meta: DatasetMeta
	versionId: string
	usage: ReadonlyMap<string, VersionUse>
	/** The visuals list is authoritative (see `useDatasetVersionUsage`). */
	ready: boolean
}): VersionCleanup => {
	const deleteVersions = useDeleteDatasetVersions()
	const [pending, setPending] = useState<Pending | null>(null)
	const [busy, setBusy] = useState(false)
	const [status, setStatus] = useState<string | null>(null)
	const [warning, setWarning] = useState<string | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [outcome, setOutcome] = useState(0)

	const total = meta.versions.length
	const block = ready
		? versionDeleteBlock(usage.get(versionId), total)
		: "Checking which visualizations hold it…"
	const unused = ready ? deletableVersionIds(meta, usage) : null
	// The bulk action, unless it would only repeat "Delete this version".
	const showUnused =
		unused !== null &&
		(unused.ids.length > 1 ||
			(unused.ids.length === 1 && unused.ids[0] !== versionId))
	// A "this version" question lapses when the picker shows another one, or
	// something takes the version up meanwhile.
	const asked =
		pending?.kind === "one" && (pending.ids[0] !== versionId || block !== null)
			? null
			: pending

	const ask = (next: Pending) => {
		setPending(next)
		setStatus(null)
		setWarning(null)
		setError(null)
	}
	const run = async (ids: string[]) => {
		setBusy(true)
		try {
			const result = await deleteVersions(meta.id, ids)
			if (result.outcome === "in-use") setWarning(inUseText(ids.length))
			else if (result.outcome === "unchecked") setWarning(UNCHECKED)
			else if (result.outcome === "not-saved") setError(NOT_SAVED)
			else if (result.outcome === "gone") setWarning(GONE)
			else
				setStatus(
					result.ids.length === 0
						? "Nothing was deleted: it's in use now."
						: `Deleted ${plural(result.ids.length, "version")}.`
				)
		} catch {
			setError(
				"Couldn't load this data set to delete from it. Check your connection and try again."
			)
		} finally {
			setBusy(false)
			setPending(null)
			setOutcome((n) => n + 1)
		}
	}

	const actions: CleanupAction[] = []
	if (total > 1) {
		actions.push({
			key: "this-version",
			label: "Delete this version…",
			reason: block ?? (busy ? DELETING : null),
			onSelect: () => ask({ kind: "one", ids: [versionId] }),
		})
		if (showUnused && unused) {
			actions.push({
				key: "unused-versions",
				label: unused.keptLatest
					? "Delete all but the latest…"
					: `Delete unused versions (${unused.ids.length})…`,
				reason: busy ? DELETING : null,
				onSelect: () =>
					ask({ kind: "unused", ids: unused.ids, keptLatest: unused.keptLatest }),
			})
		} else if (unused === null || unused.ids.length === 0) {
			actions.push({
				key: "unused-versions",
				label: "Delete unused versions…",
				reason:
					unused === null
						? "Checking which visualizations hold them…"
						: "Every version is in use.",
				onSelect: () => {},
			})
		}
	}

	let message = ""
	if (asked?.kind === "one") {
		message =
			"Delete this version for good? No visualization holds it. This can't be undone." +
			madeFromSentence(dependentVersionNumbers(meta.versions, asked.ids), "it")
	} else if (asked) {
		const n = asked.ids.length
		message =
			`Delete ${plural(n, "version")} for good? No visualization holds ${n === 1 ? "it" : "them"}. This can't be undone.` +
			(asked.keptLatest ? " The latest version stays." : "") +
			madeFromSentence(
				dependentVersionNumbers(meta.versions, asked.ids),
				n === 1 ? "it" : "them"
			)
	}

	return {
		actions,
		notice: {
			asked,
			message,
			busy,
			status,
			warning,
			error,
			outcome,
			cancel: () => setPending(null),
			confirm: () => {
				if (asked) void run(asked.ids)
			},
		},
	}
}

/** The cleanup's question (Cancel / Delete), its outcome, warning and error, in
 *  the panel under the preview's header. Opening a question moves focus to
 *  its Cancel, so a keyboard user who chose it from the menu lands there;
 *  a finished delete moves it to the outcome line — not the grid, which
 *  redraws for the version shown next and would otherwise take it (and eat
 *  the first Escape clearing its selection) — so one Escape closes the
 *  window. */
export const VersionCleanupNotice = ({ cleanup }: { cleanup: VersionCleanup }) => {
	const { asked, message, busy, status, warning, error, outcome, cancel, confirm } =
		cleanup.notice
	const cancelRef = useRef<HTMLButtonElement>(null)
	const outcomeRef = useRef<HTMLParagraphElement>(null)
	const askedKey = asked ? `${asked.kind}:${asked.ids.join(",")}` : null
	useEffect(() => {
		if (askedKey !== null) cancelRef.current?.focus()
	}, [askedKey])
	useEffect(() => {
		if (outcome > 0) outcomeRef.current?.focus()
	}, [outcome])
	if (!asked && status === null && warning === null && error === null) return null
	return (
		<div className="flex flex-col gap-2">
			{asked && (
				<div className="vc-notice-warning flex flex-col gap-2 px-3 py-2">
					<p>{message}</p>
					<div className="flex justify-end gap-2">
						<Button ref={cancelRef} compact disabled={busy} onClick={cancel}>
							Cancel
						</Button>
						<Button compact danger disabled={busy} onClick={confirm}>
							{busy
								? DELETING
								: asked.kind === "one"
									? "Delete version"
									: `Delete ${plural(asked.ids.length, "version")}`}
						</Button>
					</div>
				</div>
			)}
			{status !== null && (
				<p
					ref={outcomeRef}
					role="status"
					tabIndex={-1}
					className="text-sm outline-none vc-muted"
				>
					{status}
				</p>
			)}
			{warning !== null && (
				<p ref={outcomeRef} tabIndex={-1} className="vc-notice-warning outline-none">
					{warning}
				</p>
			)}
			{error !== null && (
				<p ref={outcomeRef} tabIndex={-1} className="vc-notice-error outline-none">
					{error}
				</p>
			)}
		</div>
	)
}
