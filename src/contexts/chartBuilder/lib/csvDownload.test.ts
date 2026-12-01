import { describe, expect, it } from "vitest"
import { downloadCsvText, escapeFormulaCell, FORMULA_START } from "./csvDownload"
import { inferFieldType, isNumericCell, isTemporalCell } from "./inferFieldType"
import { parseCsvText } from "./parseCsv"

/** Cells a spreadsheet would run as a formula, and the upload reads as text. */
const FORMULAS = [
	"=SUM(A1:A9)",
	'=HYPERLINK("http://example.com/x","click")',
	"+cmd|' /C calc'!A0",
	"-2+3+cmd|' /C calc'!A0",
	"@SUM(1+1)*cmd|' /C calc'!A0",
	"\t=1+1",
	"\r=1+1",
	// papaparse's own default pattern (`/^[=+\-@\t\r].*$/`, no `s` flag)
	// misses a formula with a line break in it; ours doesn't.
	"=1+1\nsecond line",
	// Text that only LOOKS numeric up front.
	"-12 units",
	"+/-",
	"-",
	"--",
	"- 5",
	"-Infinity",
	"-1e400",
]

/** Every numeric shape the upload accepts that starts with a formula
 *  character: plain (`Number()`), comma-grouped and dollar
 *  (`parseDollarCell`), percent (`parsePercentCell`). */
const NUMBERS = [
	"-12",
	"+3.5",
	"-0",
	"-.5",
	"+.5",
	"-5.",
	"-1e5",
	"+1E-3",
	"-1.5e+10",
	"-1,234",
	"-1,234.5",
	"+1,234,567.89",
	"-$5",
	"$-5",
	"+$5",
	"-$1,234.56",
	"-$ 5",
	"-12%",
	"+3.5%",
	"-.5%",
	"-1e2%",
	"-12 %",
	// Number() skips leading white space, tabs and carriage returns too.
	"\t-12",
	"\t42",
	"\r7",
	"\t0x1F",
]

describe("escapeFormulaCell", () => {
	it.each(FORMULAS)("quote-prefixes the formula %j", (cell) => {
		expect(FORMULA_START.test(cell)).toBe(true)
		expect(isNumericCell(cell)).toBe(false)
		expect(escapeFormulaCell(cell)).toBe(`'${cell}`)
	})

	it.each(NUMBERS)("leaves the number %j as is", (cell) => {
		// The upload reads it as a number: on its own it types a column
		// quantitative.
		expect(isNumericCell(cell)).toBe(true)
		expect(inferFieldType([cell])).toBe("quantitative")
		expect(escapeFormulaCell(cell)).toBe(cell)
	})

	it("leaves a date the upload reads as one, even after a tab", () => {
		expect(isTemporalCell("\t2024-01-01")).toBe(true)
		expect(escapeFormulaCell("\t2024-01-01")).toBe("\t2024-01-01")
	})

	it.each(["\t", "\r", "\t \t", "\r\n"])(
		"leaves the blank cell %j blank (the upload's missing value)",
		(cell) => {
			expect(escapeFormulaCell(cell)).toBe(cell)
		}
	)

	it("leaves cells that don't start a formula alone", () => {
		for (const cell of ["", "Lima", "12", "$5", "(1,234)", "a=b", "x-1", "it's"])
			expect(escapeFormulaCell(cell)).toBe(cell)
	})

	it("never escapes a cell into a number", () => {
		// The escaped cell reads as text, so a text column stays text.
		for (const cell of FORMULAS) expect(isNumericCell(escapeFormulaCell(cell))).toBe(false)
	})
})

describe("downloadCsvText", () => {
	it("escapes header and data cells, quoting where needed", () => {
		expect(
			downloadCsvText(
				["=label", "value"],
				[
					["=SUM(A1)", "-12"],
					["=SUM(A1,B1)", "-$1,234.56"],
					["@x", "-12%"],
				]
			)
		).toBe(
			[
				"'=label,value",
				"'=SUM(A1),-12",
				`"'=SUM(A1,B1)","-$1,234.56"`,
				"'@x,-12%",
			].join("\n")
		)
	})

	it("round-trips numbers as numbers and formulas as quoted text", () => {
		const fields = ["name", "change", "dollars", "share"]
		const rows = [
			["=HYPERLINK(1)", "-12", "-$5", "-12%"],
			["+evil", "+3.5", "$1,234", "4%"],
			["Lima", "-1,234.5", "-$1,234.56", ""],
			["Quito", "-1e5", "+$5", "-.5%"],
		]
		const parsed = parseCsvText(downloadCsvText(fields, rows))
		expect(parsed.fieldNames).toEqual(fields)
		const column = (name: string) => parsed.rows.map((r) => r[name] ?? "")
		expect(column("change")).toEqual(["-12", "+3.5", "-1,234.5", "-1e5"])
		expect(column("dollars")).toEqual(["-$5", "$1,234", "-$1,234.56", "+$5"])
		expect(column("share")).toEqual(["-12%", "4%", "", "-.5%"])
		for (const name of ["change", "dollars", "share"])
			expect(inferFieldType(column(name)), name).toBe("quantitative")
		// Escaped cells come back with their quote; the upload doesn't strip it.
		expect(column("name")).toEqual(["'=HYPERLINK(1)", "'+evil", "Lima", "Quito"])
	})
})
