import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { loadDefaultIsd, resolveDefaultIsd } from "./defaultCountryCode"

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

	it("CreateCustomerDialog has no hardcoded country and resolves the code through loadDefaultIsd", () => {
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
		expect(body).toContain("await loadDefaultIsd(")
		expect(body).toContain("if (isd && !selectedCountryCode.value) {")
		expect(body).toContain("if (!isEditMode.value) updateMobileNumber()")
		expect(body).not.toContain("await territoriesResource.reload()")
		expect(body).not.toContain('selectedCountryCode.value = "')
	})
})

describe("loadDefaultIsd", () => {
	it("still resolves the code when the option loaders reject or throw (cashier 403)", async () => {
		const errors = []
		const isd = await loadDefaultIsd({
			loadCountries: async () => {},
			loadOptions: [
				["Territory", () => Promise.reject(new Error("403"))],
				[
					"Customer Group",
					() => {
						throw new Error("403")
					},
				],
			],
			loadProfileCountry: async () => "United States",
			getCompanyCountry: () => undefined,
			getIsdMap: () => ({ "United States": "+1" }),
			onError: (label) => errors.push(label),
		})
		expect(isd).toBe("+1")
		expect(errors.sort()).toEqual(["Customer Group", "Territory"])
	})

	it("starts the countries first and waits for them before resolving", async () => {
		const calls = []
		let map = {}
		const isd = await loadDefaultIsd({
			loadCountries: () => {
				calls.push("countries")
				return new Promise((resolve) =>
					setTimeout(() => {
						map = { "United States": "+1" }
						resolve()
					}, 20),
				)
			},
			loadOptions: [["Territory", async () => calls.push("Territory")]],
			loadProfileCountry: null,
			getCompanyCountry: () => "United States",
			getIsdMap: () => map,
			onError: () => {},
		})
		expect(isd).toBe("+1")
		expect(calls).toEqual(["countries", "Territory"])
	})

	it("falls back to the company when the profile fails and gives empty when countries fail", async () => {
		const base = {
			loadOptions: [],
			getCompanyCountry: () => "United States",
			onError: () => {},
		}
		const profileDown = await loadDefaultIsd({
			...base,
			loadCountries: async () => {},
			loadProfileCountry: () => Promise.reject(new Error("down")),
			getIsdMap: () => MAP,
		})
		expect(profileDown).toBe("+1")
		const countriesDown = await loadDefaultIsd({
			...base,
			loadCountries: () => Promise.reject(new Error("down")),
			loadProfileCountry: async () => "United States",
			getIsdMap: () => ({}),
		})
		expect(countriesDown).toBe("")
	})
})
