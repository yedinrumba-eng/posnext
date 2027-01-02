import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 099c3. The phone order in the cart. The resources are faked by url.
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

const UPDATE = "pos_next.api.invoices.update_invoice"
// A Saturday noon in the zone of the server, and that same night past midnight
const SATURDAY = "2027-01-09T17:00:00.000Z"
const SUNDAY = "2027-01-10T06:00:00.000Z"
const FRIDAY = "2027-01-08T17:00:00.000Z"

const catalog = (item_code, rate) => ({
	item_code,
	item_name: item_code,
	rate,
	price_list_rate: rate,
	uom: "Unit",
	stock_uom: "Unit",
	item_uoms: [],
})
const FRY = catalog("FRY-A", 15)
const SODA = catalog("SODA-A", 4)
const GIFTS = {
	offers: [
		{
			name: "SAT",
			title: "Free soda",
			weekday: 6,
			min_cents: 3000,
			gift_cents: 400,
			triggers: ["FRY-A"],
			gifts: ["SODA-A"],
		},
	],
	timeZone: "America/New_York",
	offsetMs: 0,
}

const order = (opened_at_utc) => ({ request_id: "uuid-1", opened_at_utc, tickets: [] })
const cents = (value) => Math.round(value * 100)
const sent = () => JSON.parse(JSON.stringify(resources[UPDATE].submit.mock.calls.at(-1)[0].data))

// The cart as the charger leaves it: the lines first, then the link
function loaded(opened_at_utc) {
	const cart = usePOSCartStore()
	cart.setGiftList(GIFTS)
	cart.setCustomer("CUST-A")
	cart.addItem(FRY, 2, true)
	cart.addItem(SODA, 1, true)
	cart.setPhoneOrder(order(opened_at_utc))
	return cart
}

beforeEach(() => {
	for (const url of Object.keys(resources)) delete resources[url]
	vi.useFakeTimers()
	vi.setSystemTime(Date.parse(SUNDAY))
	globalThis.__ = (text) => text
	setActivePinia(createPinia())
})

afterEach(() => {
	vi.useRealTimers()
})

describe("the gift of a phone order", () => {
	it("R1: the hour of the call decides, and an empty cart goes back to today", () => {
		const cart = loaded(SATURDAY)
		expect(cents(cart.grandTotal)).toBe(3000)
		expect(JSON.parse(cart.giftClaimNow())).toEqual({ offer: "SAT", at: SATURDAY, saving_cents: 400 })

		// asked the day before: no new gift, even when it is charged on the day of the gift
		cart.clearCart()
		expect(cart.phoneOrder).toBeNull()
		vi.setSystemTime(Date.parse(SATURDAY))
		const early = loaded(FRIDAY)
		expect(cents(early.grandTotal)).toBe(3400)
		expect(early.giftClaimNow()).toBeNull()

		// an hour that cannot be used counts as today
		early.setPhoneOrder(order("no date"))
		expect(cents(early.grandTotal)).toBe(3000)

		early.clearCart()
		early.addItem(FRY, 2, true)
		early.addItem(SODA, 1, true)
		expect(JSON.parse(early.giftClaimNow()).at).toBe(SATURDAY)
	})
})

describe("the link of a phone order", () => {
	it("R2: it travels with a Sales Invoice, stays after a refusal and goes with the sale", async () => {
		const cart = loaded(SATURDAY)
		resources[UPDATE].submit.mockRejectedValueOnce(new Error("already charged"))
		await expect(cart.submitInvoice()).rejects.toThrow("already charged")
		expect(sent().korvex_phone_order).toBe("uuid-1")
		expect(cart.phoneOrder?.request_id).toBe("uuid-1")

		await cart.submitInvoice()
		expect(sent().korvex_phone_order).toBe("uuid-1")
		expect(cart.phoneOrder).toBeNull()

		cart.setCustomer("CUST-A")
		cart.addItem(FRY, 1, true)
		await cart.submitInvoice()
		expect(sent()).not.toHaveProperty("korvex_phone_order")
	})

	it("R3: a phone order is never a Sales Order", async () => {
		const cart = loaded(SATURDAY)
		cart.setTargetDoctype("Sales Order")
		expect(cart.targetDoctype).toBe("Sales Invoice")
		await cart.submitInvoice()
		expect(sent().korvex_phone_order).toBe("uuid-1")

		// without one the switch works; one that gets in anyway brings the cart back
		cart.setTargetDoctype("Sales Order")
		expect(cart.targetDoctype).toBe("Sales Order")
		cart.setPhoneOrder(order(SATURDAY))
		expect(cart.targetDoctype).toBe("Sales Invoice")
	})
})
