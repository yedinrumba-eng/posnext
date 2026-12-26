import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 091. The real cart and shift stores. The server is faked: `calls` keeps every request.
const server = vi.hoisted(() => ({ calls: [], reject: false, hold: null }))
const toast = vi.hoisted(() => ({
	showSuccess: vi.fn(),
	showError: vi.fn(),
	showWarning: vi.fn(),
}))
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: ({ url = "" } = {}) => ({
		submit: vi.fn(async (params) => {
			server.calls.push({ url, params })
			if (url.endsWith(".submit_invoice") && server.reject) throw new Error("Server is down")
			if (url.endsWith(".get_default_customer")) {
				if (server.hold) await server.hold
				return {
					customer: "CUST-DEFAULT",
					customer_name: "Default Buyer",
					customer_group: "Individual",
				}
			}
			return { name: "INV-1" }
		}),
		reload: vi.fn(),
		fetch: vi.fn(),
		data: null,
		error: null,
	}),
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => toast,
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

import { shiftState } from "@/composables/useShift"
import { usePOSCartStore } from "./posCart"

const DISH = {
	item_code: "DISH-A",
	item_name: "DISH-A",
	rate: 12,
	price_list_rate: 12,
	uom: "Nos",
	stock_uom: "Nos",
	item_uoms: [],
}

const requests = (method) => server.calls.filter((c) => c.url.endsWith(`.${method}`))
const sentInvoices = () => requests("update_invoice").map((c) => c.params.data)

function openShift(profileCustomer = "CUST-DEFAULT") {
	shiftState.value = {
		pos_opening_shift: { name: "SHIFT-1" },
		pos_profile: { name: "PROFILE-A", customer: profileCustomer },
		company: null,
		isOpen: true,
	}
}

function openRegister() {
	const cart = usePOSCartStore()
	cart.posProfile = "PROFILE-A"
	cart.posOpeningShift = "SHIFT-1"
	return cart
}

beforeEach(() => {
	vi.useFakeTimers()
	globalThis.__ = (text) => text
	setActivePinia(createPinia())
	server.calls.length = 0
	server.reject = false
	server.hold = null
	toast.showWarning.mockClear()
	openShift()
})

afterEach(() => {
	vi.useRealTimers()
})

describe("cart store: a sale without a customer in the cart", () => {
	it("C1: it goes out with the profile customer and no warning", async () => {
		const cart = openRegister()
		cart.addItem(DISH)

		await cart.submitInvoice()

		expect(sentInvoices()).toMatchObject([{ customer: "CUST-DEFAULT" }])
		expect(requests("submit_invoice")).toHaveLength(1)
		expect(toast.showWarning).not.toHaveBeenCalled()
	})

	it("C2: the customer the cashier picked wins, as object or as text", async () => {
		const cart = openRegister()
		cart.addItem(DISH)
		cart.setCustomer({ name: "CUST-A", customer_name: "Buyer A" })
		await cart.submitInvoice()
		// Let the reset after the sale finish before picking again
		await vi.advanceTimersByTimeAsync(0)

		cart.addItem(DISH)
		cart.setCustomer("CUST-B")
		await cart.submitInvoice()

		expect(sentInvoices()).toMatchObject([{ customer: "CUST-A" }, { customer: "CUST-B" }])
	})

	it("C3: with no customer at all it warns and sends nothing", async () => {
		openShift(null)
		const cart = openRegister()
		cart.addItem(DISH)

		await cart.submitInvoice()

		expect(toast.showWarning).toHaveBeenCalledWith("Please select a customer")
		expect(requests("update_invoice")).toHaveLength(0)
		expect(requests("submit_invoice")).toHaveLength(0)
	})

	it("C4: an app order keeps its id and lines revision", async () => {
		const cart = openRegister()
		cart.addItem(DISH)
		cart.setAppOrder({ order_id: "ORDER-1", lines_rev: 3 })

		await cart.submitInvoice()

		expect(sentInvoices()).toMatchObject([
			{ customer: "CUST-DEFAULT", bodega_order_id: "ORDER-1", bodega_lines_rev: 3 },
		])
	})

	it("C5: a rejected charge leaves the cart as it was and the retry works", async () => {
		const cart = openRegister()
		cart.addItem(DISH)
		server.reject = true

		await expect(cart.submitInvoice()).rejects.toThrow("Server is down")
		expect(cart.customer).toBe(null)
		expect(cart.invoiceItems).toHaveLength(1)
		expect(cart.grandTotal).toBeCloseTo(12, 2)

		server.reject = false
		await cart.submitInvoice()
		expect(sentInvoices()).toHaveLength(2)
		expect(sentInvoices()[1].customer).toBe("CUST-DEFAULT")
	})
})

describe("cart store: the default customer when a shift opens", () => {
	it("C6: an empty cart, or lines without a customer, get the profile customer", async () => {
		const cart = openRegister()
		expect(cart.ensureDefaultCustomer).toBeTypeOf("function")

		// Empty cart: asked even if a customer was left in it
		cart.setCustomer({ name: "CUST-A" })
		await cart.ensureDefaultCustomer()
		expect(cart.customer).toMatchObject({ name: "CUST-DEFAULT" })

		cart.addItem(DISH)
		cart.setCustomer(null)
		await cart.ensureDefaultCustomer()
		expect(cart.customer).toMatchObject({ name: "CUST-DEFAULT" })
		expect(cart.invoiceItems).toHaveLength(1)
	})

	it("C7: lines with a picked customer stay as they are and nothing is asked", async () => {
		const cart = openRegister()
		expect(cart.ensureDefaultCustomer).toBeTypeOf("function")
		cart.addItem(DISH)
		cart.setCustomer({ name: "CUST-A" })

		await cart.ensureDefaultCustomer()

		expect(cart.customer).toMatchObject({ name: "CUST-A" })
		expect(requests("get_default_customer")).toHaveLength(0)
	})

	it("C8: a customer picked while the default is on its way is kept", async () => {
		const cart = openRegister()
		let release
		server.hold = new Promise((resolve) => {
			release = resolve
		})

		const pending = cart.setDefaultCustomer()
		cart.setCustomer({ name: "CUST-A" })
		release()
		await pending

		expect(requests("get_default_customer")).toHaveLength(1)
		expect(cart.customer).toMatchObject({ name: "CUST-A" })
	})
})
