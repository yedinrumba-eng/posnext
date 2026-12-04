import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { resolveDefaultIsd } from "./defaultCountryCode"

const MAP = { "United States": "+1", Mexico: "+52" }

describe("resolveDefaultIsd", () => {
	it("the profile country wins", () => {
		expect(resolveDefaultIsd("Mexico", "United States", MAP)).toBe("+52")
	})

	it("falls back to the company when the profile country is empty, null or unknown", () => {
		for (const profile of ["", null, undefined, "Atlantis"]) {
			expect(resolveDefaultIsd(profile, "United States", MAP), String(profile)).toBe("+1")
		}
	})

	it("is empty when nothing resolves or the map is missing", () => {
		expect(resolveDefaultIsd("Atlantis", "Narnia", MAP)).toBe("")
		expect(resolveDefaultIsd("", "", MAP)).toBe("")
		expect(resolveDefaultIsd("Mexico", "United States", undefined)).toBe("")
		expect(resolveDefaultIsd("Mexico", "United States", null)).toBe("")
	})

	it("CreateCustomerDialog has no hardcoded country and waits for the countries", () => {
		const dialog = readFileSync(
			fileURLToPath(new URL("../components/sale/CreateCustomerDialog.vue", import.meta.url)),
			"utf8",
		).replace(/\r\n/g, "\n")
		expect(dialog).not.toContain('"+20"')
		expect(dialog).not.toContain("Egypt")
		expect(dialog).not.toContain('"eg"')
		const start = dialog.indexOf("const loadDialogData")
		expect(start).toBeGreaterThan(-1)
		const body = dialog.slice(start, dialog.indexOf("\n}\n", start))
		expect(body.indexOf("await countriesReady")).toBeGreaterThan(-1)
		expect(body.indexOf("await countriesReady")).toBeLessThan(body.indexOf("resolveDefaultIsd("))
		expect(body).toMatch(/countriesReady = [^\n]*\.catch\(/)
		expect(body).not.toContain('selectedCountryCode.value = "')
	})
})
