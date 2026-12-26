import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Static checks (the vitest environment is node, there is no DOM), spec 091.
const sale = readFileSync(fileURLToPath(new URL("./POSSale.vue", import.meta.url)), "utf8").replace(
	/\r\n/g,
	"\n",
)

// Body of `function NAME(`: from its opening brace to the first closing brace at column 0.
function body(name) {
	const start = sale.search(new RegExp(`function ${name}\\(`))
	if (start === -1) throw new Error(`function ${name} not found`)
	const open = sale.indexOf("{", start)
	return sale.slice(open + 1, sale.indexOf("\n}", open))
}

describe("the register keeps a customer on the cart", () => {
	it("S1 opening a shift asks for it after the shift is set and before the settings load", () => {
		const opened = body("handleShiftOpened")
		const shiftSet = opened.indexOf("cartStore.posOpeningShift =")
		const ensure = opened.indexOf("cartStore.ensureDefaultCustomer()")
		const settings = opened.indexOf("posSettingsStore.loadSettings(")

		expect(shiftSet).not.toBe(-1)
		expect(settings).not.toBe(-1)
		expect(ensure).toBeGreaterThan(shiftSet)
		expect(ensure).toBeLessThan(settings)
	})

	it("S2 loading the page keeps a picked customer", () => {
		expect(sale.split("await cartStore.ensureDefaultCustomer();")).toHaveLength(2)
		expect(sale).not.toContain("cartStore.setDefaultCustomer")
	})

	it("S3 both warnings and the offline sale still use the profile customer", () => {
		expect(sale.split("if (!customerValue && !shiftStore.profileCustomer)")).toHaveLength(3)
		expect(sale.split('__("Please select a customer before proceeding")')).toHaveLength(3)

		const from = sale.indexOf("if (offlineStore.isOffline) {")
		expect(from).not.toBe(-1)
		const offline = sale.slice(from, sale.indexOf("saveInvoiceOffline(invoiceData)", from))
		expect(offline).toContain("customer: customerValue || shiftStore.profileCustomer")
	})
})
