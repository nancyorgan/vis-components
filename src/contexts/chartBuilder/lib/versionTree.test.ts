import { describe, expect, it } from "vitest"
import {
	VERSION_INDENT_CAP,
	versionIndentLevels,
	versionTreeRows,
} from "./versionTree"

type V = { id: string; editedFrom?: string }
const file = (id: string): V => ({ id })
const from = (id: string, editedFrom: string): V => ({ id, editedFrom })

/** Rows as "<depth>:<id>#<number>", top to bottom. */
const drawn = (versions: V[]) =>
	versionTreeRows(versions).map((r) => `${r.depth}:${r.version.id}#${r.number}`)

describe("versionTreeRows", () => {
	it("is empty for no versions and one top-level row for a single file", () => {
		expect(drawn([])).toEqual([])
		expect(drawn([file("a")])).toEqual(["0:a#1"])
	})

	it("names each nested row's parent with its number; a top-level row has none", () => {
		const rows = versionTreeRows([
			file("a"),
			from("reshape", "a"),
			file("b"),
			from("edit", "reshape"),
			from("orphan", "gone"),
		])
		expect(
			rows.map((r) => `${r.version.id}<${r.parent ? `${r.parent.version.id}#${r.parent.number}` : ""}`)
		).toEqual(["a<", "reshape<a#1", "edit<reshape#2", "b<", "orphan<"])
	})

	it("lists versions that are all new data flat, oldest first", () => {
		expect(drawn([file("a"), file("b"), file("c")])).toEqual(["0:a#1", "0:b#2", "0:c#3"])
	})

	it("nests a chain: each change under the version it was made from", () => {
		expect(
			drawn([file("a"), from("reshape", "a"), from("derived", "reshape"), from("edit", "derived")])
		).toEqual(["0:a#1", "1:reshape#2", "2:derived#3", "3:edit#4"])
	})

	it("draws two changes to one file as sibling branches, in stored order", () => {
		expect(
			drawn([
				file("a"),
				from("reshape", "a"),
				from("derived", "reshape"),
				from("edit", "a"),
				from("edit2", "edit"),
			])
		).toEqual(["0:a#1", "1:reshape#2", "2:derived#3", "1:edit#4", "2:edit2#5"])
	})

	it("puts a second file's re-applied steps under that file, keeping data-set-order numbers", () => {
		// a, its reshape and derived variable; then b arrives and the steps
		// are re-applied over it; then a hand edit of a.
		expect(
			drawn([
				file("a"),
				from("a-long", "a"),
				from("a-derived", "a-long"),
				file("b"),
				from("b-long", "b"),
				from("b-derived", "b-long"),
				from("a-edit", "a"),
			])
		).toEqual([
			"0:a#1",
			"1:a-long#2",
			"2:a-derived#3",
			"1:a-edit#7",
			"0:b#4",
			"1:b-long#5",
			"2:b-derived#6",
		])
	})

	it("lists a version whose parent is gone at the top level, in its stored place", () => {
		expect(
			drawn([file("a"), from("orphan", "deleted"), from("child", "orphan"), file("b")])
		).toEqual(["0:a#1", "0:orphan#2", "1:child#3", "0:b#4"])
	})

	it("lists a version that names itself at the top level", () => {
		expect(drawn([file("a"), from("self", "self"), from("child", "self")])).toEqual([
			"0:a#1",
			"0:self#2",
			"1:child#3",
		])
	})

	it("neither hangs on nor drops a loop: its first version heads it", () => {
		expect(drawn([file("a"), from("x", "z"), from("y", "x"), from("z", "y"), from("w", "y")])).toEqual([
			"0:a#1",
			"0:x#2",
			"1:y#3",
			"2:z#4",
			"2:w#5",
		])
		// Nothing but a loop.
		expect(drawn([from("p", "q"), from("q", "p")])).toEqual(["0:p#1", "1:q#2"])
	})

	it("works when a change is stored ahead of the version it was made from", () => {
		expect(drawn([from("edit", "a"), file("a")])).toEqual(["0:a#2", "1:edit#1"])
	})

	it("gives every stored version exactly one row, versions sharing an id included", () => {
		const versions = [
			file("a"),
			from("b", "a"),
			from("b", "a"),
			from("c", "b"),
			from("d", "gone"),
			from("e", "f"),
			from("f", "e"),
		]
		const rows = versionTreeRows(versions)
		expect(rows.map((r) => r.number).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7])
		rows.forEach((r) => expect(r.version).toBe(versions[r.number - 1]))
	})

	it("carries the version objects through untouched", () => {
		const a = { id: "a", filename: "a.csv" }
		expect(versionTreeRows([a])[0].version).toBe(a)
	})

	it("handles a very long chain without recursion", () => {
		const chain: V[] = [file("v0")]
		for (let i = 1; i < 20000; i++) chain.push(from(`v${i}`, `v${i - 1}`))
		const rows = versionTreeRows(chain)
		expect(rows).toHaveLength(20000)
		expect(rows.at(-1)!.depth).toBe(19999)
	})
})

describe("versionIndentLevels", () => {
	it("indents by depth up to the cap, then holds the column", () => {
		expect([0, 1, 2, 3, 4, 9].map(versionIndentLevels)).toEqual([
			0,
			1,
			2,
			VERSION_INDENT_CAP,
			VERSION_INDENT_CAP,
			VERSION_INDENT_CAP,
		])
	})
})
