import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 094b. The gift in the cart. The resources are faked by url.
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
const ZONE = "America/New_York"
// A Saturday noon in the zone of the server
const NOW = "2027-01-09T17:00:00.000Z"
// A Wednesday
const WEDNESDAY = "2027-01-13T17:00:00.000Z"
const DAY = 86400000

const catalog = (item_code, rate, snap_eligible = 0) => ({
	item_code,
	item_name: item_code,
	rate,
	price_list_rate: rate,
	uom: "Unit",
	stock_uom: "Unit",
	item_uoms: [],
	snap_eligible,
})
const FRY = catalog("FRY-A", 15)
const SODA = catalog("SODA-A", 4, 1)
const CHIP = catalog("CHIP-A", 0.79, 1)

const SAT = {
	name: "SAT",
	title: "Free soda",
	weekday: 6,
	min_cents: 3000,
	gift_cents: 400,
	triggers: ["FRY-A", "FRY-B"],
	gifts: ["SODA-A", "SODA-B"],
}
const CHIPS = {
	name: "OFFER-S",
	title: "3 for 200",
	size: 3,
	price_cents: 200,
	unit_cents: 79,
	valid_from: null,
	valid_upto: null,
	codes: ["CHIP-A"],
}
const APP_GIFT = {
	offer_id: "APP-GIFT",
	line_no: 2,
	product_id: "SODA-A",
	saving_cents: 400,
	trigger_product_ids: ["FRY-A"],
}

const source = (extra = {}) => ({ offers: [SAT], timeZone: ZONE, offsetMs: 0, order: null, ...extra })
const list = (extra = {}) => ({ offers: [SAT], timeZone: ZONE, offsetMs: 0, ...extra })

const cents = (value) => Math.round(value * 100)
// What travels: the JSON text of the request, so keys left undefined do not count
const sent = () => JSON.parse(JSON.stringify(resources[UPDATE].submit.mock.calls.at(-1)[0].data))
const claimOf = (data) => JSON.parse(data.korvex_gift_claim)
const claim = (offer, saving_cents, at = NOW) => ({ offer, at, saving_cents })
const rows = (items) => items.map((row) => [row.item_code, row.qty, row.rate, row.korvex_gift_offer ?? null])
const sumOf = (items) => items.reduce((sum, row) => sum + cents(row.rate) * (row.qty ?? row.quantity), 0)
const amounts = (lines) => lines.map((line) => [line.item_code, line.quantity, cents(line.amount)])
const lineOf = (lines, code) => lines.find((line) => line.item_code === code)

function expectPlain(lines) {
	for (const line of lines) {
		for (const field of ["gift_offer", "gift_title", "gift_saving"]) {
			expect(line).not.toHaveProperty(field)
		}
	}
}

// Subtotal minus discount is the total, and the total is the sum of what is sent
async function expectTotal(invoice, total) {
	expect(cents(invoice.grandTotal.value)).toBe(total)
	expect(cents(invoice.subtotal.value - invoice.totalDiscount.value)).toBe(total)
	await invoice.saveDraft()
	const data = sent()
	expect(sumOf(data.items)).toBe(total)
	return data
}

// The same for the real cart, without saving: what the screen shows and what would travel
function expectCart(cart, total) {
	expect(cents(cart.grandTotal)).toBe(total)
	expect(cents(cart.subtotal - cart.totalDiscount)).toBe(total)
	expect(sumOf(cart.offerRows())).toBe(total)
}

function register(extra) {
	const invoice = useInvoice()
	invoice.setGiftSource(source(extra))
	return invoice
}

// The real cart with an app order in it
function appCart(order = { gift: APP_GIFT }, gifts = list(), total_cents = 3000) {
	const cart = usePOSCartStore()
	cart.setGiftList(gifts)
	cart.setCustomer("CUST-A")
	cart.setAppOrder({ order_id: "ORDER-1", total_cents, lines_rev: 3, ...order })
	return cart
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

describe("gift offers in the cart", () => {
	it("T1: the soda scanned first is free once the dishes reach the minimum", async () => {
		const invoice = register()
		invoice.addItem(SODA)
		expect(cents(invoice.grandTotal.value)).toBe(400)
		invoice.addItem(FRY)
		expect(cents(invoice.grandTotal.value)).toBe(1900)
		expect(invoice.giftClaimNow()).toBeNull()
		invoice.addItem(FRY)
		expect(cents(invoice.grandTotal.value)).toBe(3000)
		expect(cents(invoice.subtotal.value)).toBe(3400)
		expect(cents(invoice.totalDiscount.value)).toBe(400)

		const soda = invoice.invoiceItems.value[0]
		expect(cents(soda.amount)).toBe(0)
		expect(soda).toMatchObject({ rate: 4, price_list_rate: 4, discount_amount: 0, discount_percentage: 0 })
		expect(soda).toMatchObject({ gift_offer: "SAT", gift_title: "Free soda", gift_saving: 4 })

		const data = await expectTotal(invoice, 3000)
		expect(rows(data.items)).toEqual([
			["SODA-A", 1, 0, "SAT"],
			["FRY-A", 2, 15, null],
		])
		expect(data.items[0]).toMatchObject({ price_list_rate: 4, discount_percentage: 0, discount_amount: 0 })
		expect(claimOf(data)).toEqual(claim("SAT", 400))
		expect(invoice.giftClaimNow()).toBe(data.korvex_gift_claim)
		expect(sumOf(invoice.offerRows())).toBe(3000)

		// two and three sodas: one is free, the cart keeps one line
		for (const [quantity, total, amount] of [
			[2, 3400, 400],
			[3, 3800, 800],
		]) {
			invoice.updateItemQuantity("SODA-A", quantity)
			expect(invoice.invoiceItems.value).toHaveLength(2)
			expect(cents(invoice.invoiceItems.value[0].amount)).toBe(amount)
			const more = await expectTotal(invoice, total)
			expect(rows(more.items)).toEqual([
				["SODA-A", 1, 0, "SAT"],
				["SODA-A", quantity - 1, 4, null],
				["FRY-A", 2, 15, null],
			])
			expect(claimOf(more)).toEqual(claim("SAT", 400))
		}
	})

	it("T2: below the minimum the soda goes back to its price at once", async () => {
		const invoice = register()
		invoice.addItem(FRY, 2)
		invoice.addItem(SODA)
		await expectTotal(invoice, 3000)

		const back = async (total) => {
			expectPlain(invoice.invoiceItems.value)
			expect(cents(lineOf(invoice.invoiceItems.value, "SODA-A")?.amount ?? 0)).toBe(400)
			expect(invoice.giftClaimNow()).toBeNull()
			const data = await expectTotal(invoice, total)
			expect(data).not.toHaveProperty("korvex_gift_claim")
			for (const row of data.items) expect(row).not.toHaveProperty("korvex_gift_offer")
		}

		invoice.updateItemQuantity("FRY-A", 1)
		await back(1900)
		invoice.updateItemQuantity("FRY-A", 2)
		await expectTotal(invoice, 3000)

		// a discount on the dish leaves 27.00 of dishes
		invoice.updateItemDiscount("FRY-A", 10)
		await back(3100)
		invoice.updateItemDiscount("FRY-A", 0)
		await expectTotal(invoice, 3000)

		invoice.removeItem("FRY-A")
		await back(400)
	})

	it("T3: the day is the one of the last calculation, with the corrected clock", async () => {
		// Saturday 23:59 in the zone of the server
		const late = "2027-01-10T04:59:00.000Z"
		vi.setSystemTime(Date.parse(late))
		const invoice = register()
		invoice.addItem(FRY, 2)
		invoice.addItem(SODA)
		await expectTotal(invoice, 3000)

		// the payment window is open when midnight passes
		invoice.holdGift(true)
		vi.setSystemTime(Date.parse("2027-01-10T05:01:00.000Z"))
		invoice.rebuildIncrementalCache()
		const data = await expectTotal(invoice, 3000)
		expect(claimOf(data)).toEqual(claim("SAT", 400, late))

		// closed and about to be opened again: the gift leaves before the total is shown
		invoice.holdGift(false)
		invoice.refreshGift()
		expectPlain(invoice.invoiceItems.value)
		expect(await expectTotal(invoice, 3400)).not.toHaveProperty("korvex_gift_claim")

		// a device three days ahead sells the Saturday of the server
		vi.setSystemTime(Date.parse(NOW) + 3 * DAY)
		invoice.setGiftSource(source({ offsetMs: -3 * DAY }))
		const corrected = await expectTotal(invoice, 3000)
		expect(claimOf(corrected)).toEqual(claim("SAT", 400))
	})

	it("T4: a queued sale loads back into one line and is calculated again", async () => {
		const first = register()
		first.addItem(FRY, 2)
		first.addItem(SODA, 3)
		const held = JSON.stringify(first.invoiceItems.value)
		expect(JSON.parse(held)[1].gift_offer).toBe("SAT")
		const queued = JSON.parse(JSON.stringify(first.offerRows()))
		expect(queued.map((row) => [row.item_code, row.quantity, cents(row.price_list_rate)])).toEqual([
			["FRY-A", 2, 1500],
			["SODA-A", 1, 400],
			["SODA-A", 2, 400],
		])

		// as the page edits it: one addItem per row
		const edited = useInvoice()
		for (const row of queued) edited.addItem(row, row.quantity)
		const lines = edited.invoiceItems.value
		expect(amounts(lines)).toEqual([
			["FRY-A", 2, 3000],
			["SODA-A", 3, 1200],
		])
		expect(lines[1]).toMatchObject({ rate: 4, price_list_rate: 4 })
		expect(lines[1]).not.toHaveProperty("korvex_gift_offer")
		const plain = await expectTotal(edited, 4200)
		for (const row of plain.items) expect(row).not.toHaveProperty("korvex_gift_offer")

		edited.setGiftSource(source())
		const data = await expectTotal(edited, 3800)
		expect(claimOf(data)).toEqual(claim("SAT", 400))

		// a saved cart with marks, and the gift is gone
		const off = useInvoice()
		off.invoiceItems.value = JSON.parse(held)
		off.rebuildIncrementalCache()
		expectPlain(off.invoiceItems.value)
		expect(await expectTotal(off, 4200)).not.toHaveProperty("korvex_gift_claim")
	})

	it("T5: the quantity offer and the gift travel together", async () => {
		const invoice = useInvoice()
		invoice.setQuantityOffers([CHIPS])
		invoice.setGiftSource(source())
		invoice.addItem(FRY, 2)
		invoice.addItem(SODA)
		invoice.addItem(CHIP, 3)

		expect(cents(invoice.subtotal.value)).toBe(3637)
		expect(cents(invoice.totalDiscount.value)).toBe(437)
		const data = await expectTotal(invoice, 3200)
		expect(rows(data.items)).toEqual([
			["FRY-A", 2, 15, null],
			["SODA-A", 1, 0, "SAT"],
			["CHIP-A", 2, 0.67, null],
			["CHIP-A", 1, 0.66, null],
		])
		expect(data.items.slice(2).map((row) => row.korvex_offer)).toEqual(["OFFER-S", "OFFER-S"])
		expect(claimOf(data)).toEqual(claim("SAT", 400))
		expect(JSON.parse(data.korvex_offer_claim)).toEqual({ offers: ["OFFER-S"], at: NOW, saving_cents: 37 })
	})

	it("T6: the EBT cap does not count the free unit", async () => {
		const invoice = register()
		invoice.addItem(FRY, 2)
		invoice.addItem(SODA, 2)
		await expectTotal(invoice, 3400)

		// the same lines the payment window reads
		const lines = invoice.invoiceItems.value.map((item) => ({
			net: item.amount,
			taxRate: item.tax_rate,
			snapEligible: !!item.snap_eligible,
		}))
		const paying = (ebtPaid) => snapExemption({ lines, ebtPaid, method: invoice.roundingMethod.value })
		expect(paying(4).ebtCap).toBe(4)
		expect(paying(4).overLimit).toBe(false)
		expect(paying(4).ebtDue).toBe(0)
		expect(paying(4.01).overLimit).toBe(true)
	})

	it("T7: an app order with a gift takes it at the price of this register", async () => {
		// a Wednesday: the order decides, not the day
		vi.setSystemTime(Date.parse(WEDNESDAY))
		const cart = appCart()
		cart.addItem(FRY, 2, true)
		cart.addItem({ ...SODA, rate: 4.25, price_list_rate: 4.25 }, 1, true)

		expectCart(cart, 3000)
		expect(cents(cart.subtotal)).toBe(3425)
		expect(cents(cart.totalDiscount)).toBe(425)
		expect(cents(lineOf(cart.invoiceItems, "SODA-A").amount)).toBe(0)
		expect(lineOf(cart.invoiceItems, "SODA-A").gift_title).toBe("")
		const notice = (appTotal) => appTotalNotice(cart.subtotal, cart.totalDiscount, appTotal, [])
		expect(notice(3000)).toBeNull()
		expect(notice(3400)).toBe("register")

		await cart.submitInvoice()
		const data = sent()
		expect(data.bodega_order_id).toBe("ORDER-1")
		expect(data.bodega_lines_rev).toBe(3)
		expect(claimOf(data)).toEqual(claim("APP-GIFT", 425, WEDNESDAY))
		expect(rows(data.items)).toEqual([
			["FRY-A", 2, 15, null],
			["SODA-A", 1, 0, "APP-GIFT"],
		])
		expect(sumOf(data.items)).toBe(3000)
	})

	it("T8: without its dish the soda of an app order is charged", async () => {
		// the list of the register is empty: what the order promised still counts
		const none = { offers: [], timeZone: ZONE, offsetMs: 0 }
		const other = catalog("FRY-B", 30)
		const declared = (cart) => expect(JSON.parse(cart.giftClaimNow())).toEqual(claim("APP-GIFT", 400))
		const charged = (cart, total) => {
			expectCart(cart, total)
			expectPlain(cart.invoiceItems)
			expect(cart.giftClaimNow()).toBeNull()
		}

		const cart = appCart({ gift: APP_GIFT }, none)
		cart.addItem(FRY, 2, true)
		cart.addItem(SODA, 2, true)
		expectCart(cart, 3400)
		declared(cart)

		cart.removeItem("FRY-A")
		charged(cart, 800)
		// a dish that does not give the gift
		cart.addItem(other, 1, true)
		charged(cart, 3800)
		// its dish is back, and so is the gift
		cart.addItem(FRY, 1, true)
		expectCart(cart, 4900)
		declared(cart)

		// without the soda there is nothing to declare
		cart.removeItem("SODA-A")
		charged(cart, 4500)
		await cart.submitInvoice()
		expect(sent()).not.toHaveProperty("korvex_gift_claim")
		for (const row of sent().items) expect(row).not.toHaveProperty("korvex_gift_offer")

		// two dishes give it: one of them is enough
		setActivePinia(createPinia())
		const two = appCart({ gift: { ...APP_GIFT, trigger_product_ids: ["FRY-A", "FRY-B"] } }, none)
		two.addItem(FRY, 1, true)
		two.addItem(other, 1, true)
		two.addItem(SODA, 1, true)
		expectCart(two, 4500)
		two.removeItem("FRY-A")
		expectCart(two, 3000)
		declared(two)
		two.removeItem("FRY-B")
		charged(two, 400)
	})

	it("T9: an app order without a gift gets none; the counter sale does again", () => {
		for (const order of [{}, { gift: null }]) {
			setActivePinia(createPinia())
			const cart = appCart(order)
			cart.addItem(FRY, 2, true)
			cart.addItem(SODA, 1, true)
			expectCart(cart, 3400)
			expectPlain(cart.invoiceItems)
			expect(cart.giftClaimNow()).toBeNull()

			cart.clearCart()
			cart.addItem(FRY, 2, true)
			cart.addItem(SODA, 1, true)
			expectCart(cart, 3000)
			expect(JSON.parse(cart.giftClaimNow())).toEqual(claim("SAT", 400))
		}
	})

	it("T10: a Sales Order or a price with tax included take no gift and no claim", async () => {
		const cart = appCart()
		cart.addItem(FRY, 2, true)
		cart.addItem(SODA, 1, true)

		const none = () => {
			expectCart(cart, 3400)
			expectPlain(cart.invoiceItems)
			expect(cart.giftClaimNow()).toBeNull()
		}
		const gift = (offer) => {
			expectCart(cart, 3000)
			expect(JSON.parse(cart.giftClaimNow())).toEqual(claim(offer, 400))
		}

		// with the app order, then at the counter
		for (const offer of ["APP-GIFT", "SAT"]) {
			if (offer === "SAT") cart.setAppOrder(null)
			gift(offer)
			cart.setTaxInclusive(true)
			none()
			cart.setTaxInclusive(false)
			gift(offer)
			cart.setTargetDoctype("Sales Order")
			none()
			cart.setTargetDoctype("Sales Invoice")
			gift(offer)
		}

		cart.setTargetDoctype("Sales Order")
		await cart.submitInvoice()
		const data = sent()
		expect(data).not.toHaveProperty("korvex_gift_claim")
		for (const row of data.items) expect(row).not.toHaveProperty("korvex_gift_offer")
		expect(sumOf(data.items)).toBe(3400)
	})

	it("T11: a rejected sale stays in the cart as it was", async () => {
		const invoice = register()
		invoice.addItem(FRY, 2)
		invoice.addItem(SODA, 2)
		const before = JSON.stringify(invoice.invoiceItems.value)

		resources[UPDATE].submit.mockRejectedValueOnce(new Error("The offers changed"))
		await expect(invoice.submitInvoice()).rejects.toThrow("The offers changed")
		expect(claimOf(sent())).toEqual(claim("SAT", 400))
		expect(sumOf(sent().items)).toBe(3400)
		expect(JSON.stringify(invoice.invoiceItems.value)).toBe(before)

		const data = await expectTotal(invoice, 3400)
		expect(claimOf(data)).toEqual(claim("SAT", 400))
	})
})
