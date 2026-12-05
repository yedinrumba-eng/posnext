import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { afterAll, describe, expect, it } from "vitest"
import { useFormatters } from "../composables/useFormatters"
import { formatTimeOfDay, parseDateOnly } from "./dateOnly"

const previousTZ = process.env.TZ
process.env.TZ = "America/New_York"

afterAll(() => {
	if (previousTZ === undefined) delete process.env.TZ
	else process.env.TZ = previousTZ
})

const read = (relative) =>
	readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8").replace(/\r\n/g, "\n")

describe("date-only values (spec 073b)", () => {
	it("a plain date is local midnight, not UTC midnight", () => {
		// Proves the zone applies: UTC midnight of Dec 3 is still Dec 2 in New York.
		expect(new Date("2026-12-03").getDate()).toBe(2)
		const parsed = parseDateOnly("2026-12-03")
		expect(parsed.getFullYear()).toBe(2026)
		expect(parsed.getMonth()).toBe(11)
		expect(parsed.getDate()).toBe(3)
		expect(parsed.getHours()).toBe(0)
	})

	it("anything else parses like new Date", () => {
		const withTime = "2026-12-03T10:15:00"
		expect(parseDateOnly(withTime).getTime()).toBe(new Date(withTime).getTime())
		const date = new Date(2026, 11, 3, 9, 30)
		expect(parseDateOnly(date).getTime()).toBe(new Date(date).getTime())
	})

	it("formatDate shows the day the invoice was made", () => {
		expect(useFormatters().formatDate("2026-12-03")).toBe("03/12/26")
	})

	it("history and return dialogs parse date-only values with parseDateOnly", () => {
		for (const file of ["../components/sale/InvoiceHistoryDialog.vue", "../components/sale/ReturnInvoiceDialog.vue"]) {
			const source = read(file)
			expect(source, file).toContain("parseDateOnly(")
			expect(source, file).not.toContain("new Date(date)")
			expect(source, file).not.toContain("new Date(dateStr)")
		}
	})

	it("formatTimeOfDay builds a 12-hour clock by hand", () => {
		const table = [
			["5:48:0.70655", "5:48 AM"],
			["17:05:09", "5:05 PM"],
			["00:00:00", "12:00 AM"],
			["12:30:00", "12:30 PM"],
			["23:59:59.999999", "11:59 PM"],
			["9:7", "9:07 AM"],
			["", ""],
			[null, ""],
			[undefined, ""],
			["25:00:00", ""],
			["5:60:00", ""],
			["abc", ""],
			["2026-12-03 05:48:00", ""],
		]
		for (const [input, expected] of table) {
			expect(formatTimeOfDay(input), String(input)).toBe(expected)
		}
	})

	it("history dialog shows the time through formatTimeOfDay", () => {
		const source = read("../components/sale/InvoiceHistoryDialog.vue")
		expect(source).toContain("formatTimeOfDay(time)")
		expect(source).not.toContain("`${dateStr} ${time}`")
	})
})
