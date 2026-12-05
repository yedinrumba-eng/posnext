import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
	loadDefaultCountry,
	loadDefaultIsd,
	pickCountry,
	resolveDefaultCountry,
	resolveDefaultIsd,
} from "./defaultCountryCode"

const MAP = { "United States": "+1", Mexico: "+52" }
// Sorted by name, like the countries store: Canada comes before United States.
const COUNTRIES = [
	{ name: "Canada", code: "CA", isd: "+1" },
	{ name: "Mexico", code: "MX", isd: "+52" },
	{ name: "United States", code: "US", isd: "+1" },
]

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

	it("CreateCustomerDialog has no hardcoded country and resolves the country through loadDefaultCountry", () => {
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
		expect(body).toContain("await loadDefaultCountry(")
		expect(body).toContain("defaultCountryName.value = country")
		expect(body).toContain("if (isd && !selectedCountryCode.value) {")
		expect(body).toContain("selectedCountryName.value = country")
		expect(body).toContain("if (!isEditMode.value) updateMobileNumber()")
		expect(body).not.toContain("await territoriesResource.reload()")
		expect(body).not.toContain('selectedCountryCode.value = "')
		expect(dialog).not.toContain("c.isd === selectedCountryCode.value")
		expect(dialog).toContain(
			"pickCountry(selectedCountryCode.value, countriesStore.countries, [selectedCountryName.value, defaultCountryName.value])",
		)
		expect(dialog).toContain("selectedCountryName.value = country.name")
		expect(dialog).toContain("'bg-blue-50': currentCountry?.name === country.name")
		expect(dialog).toContain("watch(() => currentCountry.value?.name")
	})
})

describe("resolveDefaultCountry", () => {
	it("the profile country wins, then the company, else empty", () => {
		expect(resolveDefaultCountry("Mexico", "United States", MAP)).toBe("Mexico")
		for (const profile of ["", null, "Atlantis"]) {
			expect(resolveDefaultCountry(profile, "United States", MAP), String(profile)).toBe("United States")
		}
		expect(resolveDefaultCountry("Atlantis", "Narnia", MAP)).toBe("")
		expect(resolveDefaultCountry("", "", MAP)).toBe("")
		expect(resolveDefaultCountry("Mexico", "United States", undefined)).toBe("")
	})
})

describe("pickCountry", () => {
	it("picks the preferred country among those sharing the ISD code, else the first, else null", () => {
		expect(pickCountry("+1", COUNTRIES, ["United States"]).code).toBe("US")
		expect(pickCountry("+1", COUNTRIES, ["Canada", "United States"]).code).toBe("CA")
		expect(pickCountry("+1", COUNTRIES, ["", "United States"]).code).toBe("US")

		// Another ISD code: the preferred country is ignored.
		expect(pickCountry("+52", COUNTRIES, ["United States"]).code).toBe("MX")

		// No preferred country, or no match: first with the code, else null.
		expect(pickCountry("+1", COUNTRIES, []).code).toBe("CA")
		expect(pickCountry("+1", COUNTRIES, undefined).code).toBe("CA")
		expect(pickCountry("", COUNTRIES, ["United States"])).toBeNull()
		expect(pickCountry("+999", COUNTRIES, ["United States"])).toBeNull()
		expect(pickCountry("+1", undefined, [])).toBeNull()
	})
})

describe("loadDefaultCountry", () => {
	it("returns the country and its code, and empty values when nothing resolves", async () => {
		const resolved = await loadDefaultCountry({
			loadCountries: async () => {},
			loadOptions: [["Territory", () => Promise.reject(new Error("403"))]],
			loadProfileCountry: async () => "United States",
			getCompanyCountry: () => undefined,
			getIsdMap: () => MAP,
			onError: () => {},
		})
		expect(resolved).toEqual({ country: "United States", isd: "+1" })
		const unresolved = await loadDefaultCountry({
			loadCountries: async () => {},
			loadProfileCountry: async () => "Atlantis",
			getCompanyCountry: () => "Atlantis",
			getIsdMap: () => MAP,
			onError: () => {},
		})
		expect(unresolved).toEqual({ country: "", isd: "" })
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
