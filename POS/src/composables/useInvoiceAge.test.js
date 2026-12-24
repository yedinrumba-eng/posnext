import { beforeEach, describe, expect, it, vi } from "vitest"

// Spec 090b. The server is faked: `sent` keeps every invoice that left the register.
const server = vi.hoisted(() => ({ sent: [], fail: false }))
vi.mock("frappe-ui", () => ({
	createResource: ({ url }) => ({
		submit: vi.fn(async (params) => {
			if (url.endsWith(".update_invoice")) server.sent.push(params.data)
			if (url.endsWith(".submit_invoice") && server.fail) throw new Error("Server is down")
			return { name: "INV-1" }
		}),
		reload: vi.fn(),
		data: null,
		error: null,
	}),
}))
vi.mock("@/utils/offline", () => ({
	isOffline: () => false,
	getSetting: vi.fn(async () => null),
	setSetting: vi.fn(async () => undefined),
}))
vi.mock("@/stores/serialNumber", () => ({
	useSerialNumberStore: () => ({ returnSerials: vi.fn() }),
}))

import { useInvoice } from "./useInvoice"

const beer = {
	item_code: "BEER-A",
	item_name: "Test Lager",
	rate: 3,
	price_list_rate: 3,
	uom: "Nos",
	stock_uom: "Nos",
	item_uoms: [],
}
const CLAIM = { user: "cashier@example.com", at: "2026-12-24T12:00:00.000Z" }

beforeEach(() => {
	server.sent.length = 0
	server.fail = false
})

describe("the age confirmation travels with the sale", () => {
	it("I1 a Sales Invoice carries it; without it, or on a Sales Order, the key is not there", async () => {
		const invoice = useInvoice()
		invoice.addItem(beer)
		await invoice.submitInvoice()
		expect(server.sent[0]).not.toHaveProperty("korvex_age_claim")

		invoice.addItem(beer)
		invoice.ageClaim.value = { ...CLAIM }
		await invoice.submitInvoice()
		expect(server.sent[1].korvex_age_claim).toBe(JSON.stringify(CLAIM))

		invoice.addItem(beer)
		invoice.ageClaim.value = { ...CLAIM }
		await invoice.submitInvoice("Sales Order")
		expect(server.sent[2]).not.toHaveProperty("korvex_age_claim")
	})

	it("I2 a failed charge keeps it, a done sale and an emptied cart drop it", async () => {
		const invoice = useInvoice()
		invoice.addItem(beer)
		invoice.ageClaim.value = { ...CLAIM }
		server.fail = true
		await expect(invoice.submitInvoice()).rejects.toThrow("Server is down")
		expect(invoice.ageClaim.value).toEqual(CLAIM)

		server.fail = false
		await invoice.submitInvoice()
		expect(server.sent[1].korvex_age_claim).toBe(JSON.stringify(CLAIM))
		expect(invoice.ageClaim.value).toBe(null)

		invoice.ageClaim.value = { ...CLAIM }
		await invoice.clearCart()
		expect(invoice.ageClaim.value).toBe(null)
	})
})
