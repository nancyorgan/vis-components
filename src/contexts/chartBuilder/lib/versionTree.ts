/** A data set's versions as a tree by parent, for the two places that list
 *  them under their data set: the Data tab's rail (`DataFolderTree`) and the
 *  "Pick from the data library" tree (`LibraryDataTree`).
 *
 *  A version is either NEW DATA (an upload, a paste, a pick from the data
 *  library: no `editedFrom`) or a CHANGE made to an earlier version (a
 *  reshape, a derived variable, a filter, a hand edit: `editedFrom` names
 *  it). New data lists at the top level, oldest first; a change lists under
 *  the version it was made from, in stored order — so a file shows its
 *  reshape beneath it and the derived variable beneath that, and two
 *  visualizations' separate changes to one file read as sibling branches.
 *
 *  Works on metadata alone (no rows), and never loses a version: one whose
 *  parent is gone (a deleted version leaves `editedFrom` dangling) or that
 *  names itself lists at the top level, and so does the first version, in
 *  stored order, of a loop that hand-edited or bundled data closed. */

type TreeVersion = { id: string; editedFrom?: string }

export type VersionTreeRow<V> = {
	version: V
	/** The version's place in its data set, from 1 — the number its label
	 *  carries ("v3 · …"). Stored order, NOT its place in the tree, so the
	 *  numbers under one file need not be consecutive. */
	number: number
	/** 0 for a top-level row, 1 for a version made from one, and so on. */
	depth: number
	/** The row this one is drawn under — the version it was made from, with
	 *  its own number. Absent on a top-level row. What the indent shows,
	 *  for the rows to say to a screen reader (`versionMadeFromLabel`). */
	parent?: { version: V; number: number }
}

/** The versions as rows to draw top to bottom: each top-level version
 *  followed by everything made from it (depth first, children in stored
 *  order). Every stored version appears exactly once. */
export const versionTreeRows = <V extends TreeVersion>(
	versions: readonly V[]
): VersionTreeRow<V>[] => {
	// By place in the list, so two versions sharing an id (hand-edited data)
	// still each get a row; a parent id means the first version carrying it.
	const indexById = new Map<string, number>()
	versions.forEach((v, i) => {
		if (!indexById.has(v.id)) indexById.set(v.id, i)
	})
	const childrenOf = new Map<number, number[]>()
	const roots: number[] = []
	versions.forEach((v, i) => {
		const parent = v.editedFrom === undefined ? undefined : indexById.get(v.editedFrom)
		if (parent === undefined || parent === i) {
			roots.push(i)
			return
		}
		const siblings = childrenOf.get(parent)
		if (siblings) siblings.push(i)
		else childrenOf.set(parent, [i])
	})

	const rows: VersionTreeRow<V>[] = []
	const placed = new Set<number>()
	const place = (start: number) => {
		// A stack, not recursion: a chain can be as long as the history.
		const stack: Array<{ index: number; depth: number; parent?: number }> = [
			{ index: start, depth: 0 },
		]
		for (let top = stack.pop(); top !== undefined; top = stack.pop()) {
			const { index, depth, parent } = top
			if (placed.has(index)) continue
			placed.add(index)
			const row: VersionTreeRow<V> = { version: versions[index], number: index + 1, depth }
			if (parent !== undefined) {
				row.parent = { version: versions[parent], number: parent + 1 }
			}
			rows.push(row)
			const children = childrenOf.get(index) ?? []
			for (let c = children.length - 1; c >= 0; c--) {
				stack.push({ index: children[c], depth: depth + 1, parent: index })
			}
		}
	}
	roots.forEach(place)
	// What is left sits on a loop (or hangs off one), reachable from no
	// top-level version: its first version in stored order heads it.
	versions.forEach((_, i) => {
		if (!placed.has(i)) place(i)
	})
	return rows
}

/** How many levels a version row may indent under its data set's top-level
 *  versions. The rail and the picker are narrow and a chain can be long
 *  (file → reshape → derived variable → edit → edit…): past this depth a
 *  version stays in the same column as the one it was made from, so its
 *  label keeps its room. */
export const VERSION_INDENT_CAP = 3

/** The levels to indent a row at `depth` by ({@link VERSION_INDENT_CAP}). */
export const versionIndentLevels = (depth: number): number =>
	Math.min(depth, VERSION_INDENT_CAP)
