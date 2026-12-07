import { describe, expect, it, vi } from "vitest"

vi.mock("frappe-ui", () => ({
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), data: null, error: null }),
}))
vi.mock("@/utils/offline", () => ({
	isOffline: () => false,
	getSetting: vi.fn(async () => null),
	setSetting: vi.fn(async () => undefined),
}))
vi.mock("@/stores/serialNumber", () => ({
	useSerialNumberStore: () => ({ returnSerials: vi.fn() }),
}))

import { snapExemption } from "@/utils/snapExemption"
import { useInvoice } from "./useInvoice"

// Spec 073d: what search_by_barcode returns (no snap_eligible) against what the grid gives.
const scanned = {
	item_code: "ITEM-1",
	rate: 0.0,
	price_list_rate: 1.99,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1.0,
	item_uoms: [{ uom: "Nos", conversion_factor: 1.0 }],
	item_tax_rate: "{}",
	item_tax_template: null,
}
const gridCard = {
	item_code: "ITEM-1",
	rate: 1.99,
	price_list_rate: 1.99,
	uom: "Nos",
	stock_uom: "Nos",
	item_uoms: [],
	snap_eligible: 1,
}

function ebt(line) {
	return snapExemption({
		lines: [{ net: line.amount, taxRate: line.tax_rate, snapEligible: !!line.snap_eligible }],
		ebtPaid: 1.99,
		method: "Commercial Rounding",
	})
}

describe("scanned item in the cart", () => {
	it("charges the price list rate when rate is 0", () => {
		const invoice = useInvoice()
		invoice.addItem(scanned)
		expect(invoice.invoiceItems.value).toHaveLength(1)
		const line = invoice.invoiceItems.value[0]
		expect(line.rate).toBe(1.99)
		expect(line.price_list_rate).toBe(1.99)
		expect(line.amount).toBe(1.99)
		expect(invoice.grandTotal.value).toBeCloseTo(1.99, 2)
	})

	it("scan plus grid tap, in either order, is one line with quantity 2", () => {
		for (const order of [
			[scanned, gridCard],
			[gridCard, scanned],
		]) {
			const invoice = useInvoice()
			for (const entry of order) invoice.addItem(entry)
			expect(invoice.invoiceItems.value).toHaveLength(1)
			expect(invoice.invoiceItems.value[0].quantity).toBe(2)
			expect(invoice.grandTotal.value).toBeCloseTo(3.98, 2)
		}
	})

	it("without the SNAP flag the EBT cap is 0 and EBT is blocked; with it the cap is the price", () => {
		const without = useInvoice()
		without.addItem(scanned)
		expect(ebt(without.invoiceItems.value[0])).toMatchObject({ ebtCap: 0, overLimit: true })

		const withFlag = useInvoice()
		withFlag.addItem({ ...scanned, snap_eligible: 1 })
		expect(ebt(withFlag.invoiceItems.value[0])).toMatchObject({ ebtCap: 1.99, overLimit: false })
	})
})
