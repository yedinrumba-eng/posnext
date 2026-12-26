import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 092b. The quantity offers in the cart. The resources are faked by url.
const { resources } = vi.hoisted(() => ({ resources: {} }))
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: (options) => {
		const resource = {
			submit: vi.fn(async () => ({ name: "INV-1" })),
			reload: vi.fn(),
			data: null,
			error: null,
		}
		resources[options.url] = resource
		return resource
	},
}))
vi.mock("@/utils/offline", () => ({
	isOffline: () => false,
	getSetting: vi.fn(async () => null),
	setSetting: vi.fn(async () => undefined),
}))
vi.mock("@/stores/serialNumber", () => ({
	useSerialNumberStore: () => ({ returnSerials: vi.fn() }),
}))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}))
vi.mock("@/stores/posOffers", () => ({
	usePOSOffersStore: () => ({
		hasFetched: false,
		ensureOffersFetched: async () => {},
		updateCartSnapshot: () => {},
		checkOfferEligibility: () => ({ eligible: true }),
		allEligibleOffers: [],
		autoEligibleOffers: [],
	}),
}))

import { usePOSCartStore } from "@/stores/posCart"
import { appTotalNotice } from "@/utils/appOrders"
import { snapExemption } from "@/utils/snapExemption"
import { useInvoice } from "./useInvoice"

const UPDATE = "pos_next.api.invoices.update_invoice"
const NOW = "2026-01-15T14:30:00.000Z"

const catalog = (item_code, rate = 0.79, snap_eligible = 1) => ({
	item_code,
	item_name: item_code,
	rate,
	price_list_rate: rate,
	uom: "Unit",
	stock_uom: "Unit",
	item_uoms: [],
	snap_eligible,
})
const A = catalog("CHIP-A")
const B = catalog("CHIP-B")
const C = catalog("CHIP-C")
const OTHER = catalog("OTHER-A", 1.25, 0)

const offer = (name, price_cents) => ({
	name,
	title: `3 for ${price_cents}`,
	size: 3,
	price_cents,
	unit_cents: 79,
	valid_from: null,
	valid_upto: null,
	codes: ["CHIP-A", "CHIP-B", "CHIP-C"],
})
const OFFER_S = offer("OFFER-S", 200)
const OFFER_N = offer("OFFER-N", 225)

const cents = (value) => Math.round(value * 100)
// What travels: the JSON text of the request, so keys left undefined do not count
const sent = () => JSON.parse(JSON.stringify(resources[UPDATE].submit.mock.calls.at(-1)[0].data))
const claimOf = (data) => JSON.parse(data.korvex_offer_claim)
const rows = (items) => items.map((row) => [row.item_code, row.qty, row.rate, row.korvex_offer ?? null])
const sumOf = (items) => items.reduce((sum, row) => sum + cents(row.rate) * (row.qty ?? row.quantity), 0)
const amounts = (lines) => lines.map((line) => [line.item_code, line.quantity, cents(line.amount)])

function expectPlain(line) {
	for (const field of ["offer_pieces", "offer_title", "offer_saving"]) {
		expect(line).not.toHaveProperty(field)
	}
}

// Subtotal minus discount is the total, and the total is the sum of what is sent
async function expectTotal(invoice, total) {
	expect(invoice.grandTotal.value).toBe(total / 100)
	expect(cents(invoice.subtotal.value - invoice.totalDiscount.value)).toBe(total)
	await invoice.saveDraft()
	const data = sent()
	expect(sumOf(data.items)).toBe(total)
	for (const row of data.items) expect(row.rate).toBe(cents(row.rate) / 100)
	return data
}

function register(list = [OFFER_S]) {
	const invoice = useInvoice()
	invoice.setQuantityOffers(list)
	return invoice
}

beforeEach(() => {
	for (const url of Object.keys(resources)) delete resources[url]
	vi.useFakeTimers()
	vi.setSystemTime(Date.parse(NOW))
	globalThis.__ = (text) => text
	setActivePinia(createPinia())
})

afterEach(() => {
	vi.useRealTimers()
})

describe("quantity offers in the cart", () => {
	it("U1: seven units of three flavours scanned one by one cost 4.79", async () => {
		const invoice = register()
		const totals = [79, 158, 200, 279, 358, 400, 479]
		for (const [i, item] of [A, A, A, B, B, C, C].entries()) {
			invoice.addItem(item)
			expect(invoice.grandTotal.value, `unit ${i + 1}`).toBe(totals[i] / 100)
		}
		expect(cents(invoice.subtotal.value)).toBe(553)
		expect(cents(invoice.totalDiscount.value)).toBe(74)

		// the cart keeps one line per item, at the normal price
		const lines = invoice.invoiceItems.value
		expect(amounts(lines)).toEqual([
			["CHIP-A", 3, 201],
			["CHIP-B", 2, 133],
			["CHIP-C", 2, 145],
		])
		for (const line of lines) {
			expect(line).toMatchObject({ rate: 0.79, discount_amount: 0, discount_percentage: 0 })
			expect(line.offer_title).toBe(OFFER_S.title)
		}
		expect(lines.map((line) => cents(line.offer_saving))).toEqual([36, 25, 13])

		const data = await expectTotal(invoice, 479)
		expect(rows(data.items)).toEqual([
			["CHIP-A", 3, 0.67, "OFFER-S"],
			["CHIP-B", 1, 0.67, "OFFER-S"],
			["CHIP-B", 1, 0.66, "OFFER-S"],
			["CHIP-C", 1, 0.66, "OFFER-S"],
			["CHIP-C", 1, 0.79, null],
		])
		for (const row of data.items) {
			expect(row).toMatchObject({ price_list_rate: 0.79, discount_percentage: 0, discount_amount: 0 })
		}
		expect(data.items.at(-1)).not.toHaveProperty("korvex_offer")
		expect(claimOf(data)).toEqual({ offers: ["OFFER-S"], at: NOW, saving_cents: 74 })
		expect(invoice.offerClaimNow()).toBe(data.korvex_offer_claim)
		expect(sumOf(invoice.offerRows())).toBe(479)

		// a Sales Order carries no claim
		await invoice.saveDraft("Sales Order")
		expect(sent()).not.toHaveProperty("korvex_offer_claim")
	})

	it("U2: another order and typed quantities give the same total", async () => {
		const invoice = useInvoice()
		invoice.addItem(B)
		invoice.addItem(C, 2)
		invoice.addItem(A)
		invoice.updateItemQuantity("CHIP-B", 2)
		invoice.updateItemQuantity("CHIP-A", 3)

		// without offers the sale is the one of today
		const plain = await expectTotal(invoice, 553)
		expect(plain).not.toHaveProperty("korvex_offer_claim")
		expect(plain.items).toHaveLength(3)

		// the list arrives with the cart full
		invoice.setQuantityOffers([OFFER_S])
		expect(amounts(invoice.invoiceItems.value)).toEqual([
			["CHIP-B", 2, 134],
			["CHIP-C", 2, 134],
			["CHIP-A", 3, 211],
		])
		const data = await expectTotal(invoice, 479)
		expect(claimOf(data).saving_cents).toBe(74)
	})

	it("U3: below the group, or with a discount, the normal price comes back at once", async () => {
		const invoice = register()
		invoice.addItem(A, 3)
		await expectTotal(invoice, 200)

		invoice.updateItemQuantity("CHIP-A", 2)
		expectPlain(invoice.invoiceItems.value[0])
		expect(cents(invoice.invoiceItems.value[0].amount)).toBe(158)
		expect(invoice.offerClaimNow()).toBeNull()
		expect(await expectTotal(invoice, 158)).not.toHaveProperty("korvex_offer_claim")

		invoice.updateItemQuantity("CHIP-A", 3)
		await expectTotal(invoice, 200)

		// a line with a discount leaves the offer
		invoice.updateItemDiscount("CHIP-A", 10)
		expectPlain(invoice.invoiceItems.value[0])
		await expectTotal(invoice, 213)
		invoice.updateItemDiscount("CHIP-A", 0)
		await expectTotal(invoice, 200)

		// removing a line breaks the group
		invoice.updateItemQuantity("CHIP-A", 2)
		invoice.addItem(B)
		await expectTotal(invoice, 200)
		invoice.removeItem("CHIP-B")
		expectPlain(invoice.invoiceItems.value[0])
		await expectTotal(invoice, 158)
	})

	it("U4: a held sale saved with another offer is charged with the list of now", async () => {
		const first = register()
		first.addItem(A, 3)
		const held = JSON.stringify(first.invoiceItems.value)
		expect(JSON.parse(held)[0].offer_pieces).toBeTruthy()
		const load = (invoice) => {
			invoice.invoiceItems.value = JSON.parse(held)
			invoice.rebuildIncrementalCache()
		}

		const changed = register([OFFER_N])
		load(changed)
		expect(changed.invoiceItems.value[0].offer_title).toBe(OFFER_N.title)
		const data = await expectTotal(changed, 225)
		expect(rows(data.items)).toEqual([["CHIP-A", 3, 0.75, "OFFER-N"]])
		expect(claimOf(data)).toEqual({ offers: ["OFFER-N"], at: NOW, saving_cents: 12 })

		// the offer is gone
		const off = register([])
		load(off)
		expectPlain(off.invoiceItems.value[0])
		expect(cents(off.invoiceItems.value[0].amount)).toBe(237)
		expect(await expectTotal(off, 237)).not.toHaveProperty("korvex_offer_claim")
	})

	it("U5: the split rows of a queued sale load back into one line", async () => {
		const first = register()
		first.addItem(A, 4)
		first.addItem(OTHER)
		const queued = JSON.parse(JSON.stringify(first.offerRows()))
		expect(queued.map((row) => [row.item_code, row.quantity])).toEqual([
			["CHIP-A", 2],
			["CHIP-A", 1],
			["CHIP-A", 1],
			["OTHER-A", 1],
		])

		// as the page edits it: one addItem per row
		const edited = useInvoice()
		for (const row of queued) edited.addItem(row, row.quantity)
		const lines = edited.invoiceItems.value
		expect(lines.map((line) => [line.item_code, line.quantity])).toEqual([
			["CHIP-A", 4],
			["OTHER-A", 1],
		])
		expect(lines[0]).toMatchObject({ rate: 0.79, price_list_rate: 0.79 })
		expect(lines[0]).not.toHaveProperty("korvex_offer")
		const plain = await expectTotal(edited, 441)
		for (const row of plain.items) expect(row).not.toHaveProperty("korvex_offer")

		edited.setQuantityOffers([OFFER_S])
		const data = await expectTotal(edited, 404)
		expect(claimOf(data).saving_cents).toBe(37)
	})

	it("U6: an app order takes the offer, and a Sales Order or a tax included price does not", async () => {
		const cart = usePOSCartStore()
		cart.setOfferList([OFFER_S])
		cart.setCustomer("CUST-A")
		cart.setAppOrder({ order_id: "ORDER-1", total_cents: 237, lines_rev: 3 })
		cart.addItem(A, 3, true)

		const notice = (appTotal) => appTotalNotice(cart.subtotal, cart.totalDiscount, appTotal, [])
		const check = (total) => {
			expect(cents(cart.grandTotal)).toBe(total)
			expect(cents(cart.subtotal - cart.totalDiscount)).toBe(total)
			expect(sumOf(cart.offerRows())).toBe(total)
		}
		check(200)
		expect(notice(237)).toBe("register")
		expect(notice(200)).toBeNull()

		cart.setTargetDoctype("Sales Order")
		check(237)
		expect(cart.offerClaimNow()).toBeNull()
		cart.setTargetDoctype("Sales Invoice")
		check(200)

		cart.setTaxInclusive(true)
		check(237)
		expect(cart.offerClaimNow()).toBeNull()
		cart.setTaxInclusive(false)
		check(200)

		await cart.submitInvoice()
		const data = sent()
		expect(data.bodega_order_id).toBe("ORDER-1")
		expect(data.bodega_lines_rev).toBe(3)
		expect(claimOf(data)).toEqual({ offers: ["OFFER-S"], at: NOW, saving_cents: 37 })
		expect(sumOf(data.items)).toBe(200)
	})

	it("U7: the EBT cap counts the offer price", async () => {
		const invoice = register()
		invoice.addItem(A, 3)
		invoice.addItem(OTHER)
		await expectTotal(invoice, 325)

		// the same lines the payment window reads
		const lines = invoice.invoiceItems.value.map((item) => ({
			net: item.amount,
			taxRate: item.tax_rate,
			snapEligible: !!item.snap_eligible,
		}))
		const paying = (ebtPaid) => snapExemption({ lines, ebtPaid, method: invoice.roundingMethod.value })
		expect(paying(2).ebtCap).toBe(2)
		expect(paying(2).overLimit).toBe(false)
		expect(paying(2).ebtDue).toBe(0)
		expect(paying(2.01).overLimit).toBe(true)
	})

	it("U8: a rejected sale stays in the cart and is charged with the new list", async () => {
		const invoice = register()
		invoice.addItem(A, 3)
		resources[UPDATE].submit.mockRejectedValueOnce(new Error("The offers changed"))
		await expect(invoice.submitInvoice()).rejects.toThrow("The offers changed")
		expect(claimOf(sent()).offers).toEqual(["OFFER-S"])
		expect(invoice.invoiceItems.value).toHaveLength(1)
		await expectTotal(invoice, 200)

		invoice.setQuantityOffers([OFFER_N])
		await expectTotal(invoice, 225)
		await invoice.submitInvoice()
		const data = sent()
		expect(claimOf(data)).toEqual({ offers: ["OFFER-N"], at: NOW, saving_cents: 12 })
		expect(rows(data.items)).toEqual([["CHIP-A", 3, 0.75, "OFFER-N"]])
		expect(invoice.invoiceItems.value).toEqual([])
	})
})
