// @vitest-environment jsdom
import { enableAutoUnmount, mount, shallowMount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/utils/apiWrapper", () => ({ call: async () => ({}), callGet: async () => ({}) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false }))
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }))
vi.mock("frappe-ui", () => ({
	FeatherIcon: { template: "<i/>" },
	createResource: () => ({ reload: () => {} }),
	Dialog: {
		props: ["modelValue", "options"],
		template:
			'<div v-if="modelValue" class="dialog"><h2>{{ options && options.title }}</h2><slot name="body-header" /><slot name="body-content" /></div>',
	},
}))
vi.mock("@/stores/posCart", () => ({
	usePOSCartStore: () => ({ taxInclusive: false, targetDoctype: "Sales Invoice" }),
}))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ allowSalesOrder: false }) }))
vi.mock("@/stores/posOffers", () => ({
	usePOSOffersStore: () => ({ ensureOffersFetched: () => {} }),
}))
vi.mock("@/stores/customerSearch", () => ({
	useCustomerSearchStore: () => ({
		allCustomers: [],
		frequentCustomers: [],
		loadAllCustomers() {},
		loadCustomerHistory() {},
	}),
}))
vi.mock("@/composables/useFormatters", () => ({ useFormatters: () => ({ formatQuantity: String }) }))
vi.mock("./EditItemDialog.vue", () => ({ default: { template: "<i/>" } }))

import { canSendPhone } from "@/utils/phoneOrders"
import { Dialog } from "frappe-ui"
import InvoiceCart from "./InvoiceCart.vue"
import PhoneOrderSendDialog from "./PhoneOrderSendDialog.vue"

enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr
beforeEach(() => setActivePinia(createPinia()))

const ITEM = {
	item_code: "A",
	item_name: "Product A",
	quantity: 1,
	rate: 2,
	uom: "Nos",
	stock_uom: "Nos",
	item_uoms: [],
}
const OPEN_ORDER = {
	request_id: "r1",
	fulfillment: "delivery",
	order_type: "to_go",
	customer_name: "Ana",
	opened_at: "2027-01-01 13:05:00",
	tickets: [{ short_code: "014" }],
}
const NOTHING = "Nothing in this order is for the kitchen."

const mountCart = (props) =>
	shallowMount(InvoiceCart, { props: { items: [ITEM], ...props }, global: { mocks: { __: tr } } })
const mountDialog = (props = {}) =>
	mount(PhoneOrderSendDialog, {
		props: { show: true, total: 12.5, hasKitchen: true, ...props },
		global: { mocks: { __: tr } },
	})
const at = (w, name) => w.find(`[data-test="phone-${name}"]`)
const tap = (w, name) => at(w, name).trigger("click")
const disabled = (w, name) => at(w, name).attributes("disabled") !== undefined
const pressed = (w, name) => at(w, name).attributes("aria-pressed")

describe("send to kitchen, pay later", () => {
	it("D1 off: the cart keeps its buttons and has no send button", async () => {
		const labels = (w) => w.findAll("button").map((b) => b.text())
		const off = mountCart({})
		expect(off.find('[data-test="send-to-kitchen"]').exists()).toBe(false)
		expect(labels(off)).toContain("Checkout")
		expect(labels(off)).toContain("Hold")

		const on = mountCart({ showSendToKitchen: true })
		expect(labels(on).filter((text) => text !== "Send to kitchen, pay later")).toEqual(labels(off))
		const button = on.get('[data-test="send-to-kitchen"]')
		expect(button.attributes("type")).toBe("button")
		expect(button.classes()).toContain("min-h-[48px]")
		expect(button.classes()).not.toContain("truncate")
		await button.trigger("click")
		expect(on.emitted("send-to-kitchen")).toEqual([[]])
		expect(on.emitted("proceed-to-payment")).toBeUndefined()
	})

	it("D2 a new order says the total and emits what was chosen, for pick up and delivery", async () => {
		const w = mountDialog()
		expect(at(w, "total").text()).toContain("12.50")
		expect(pressed(w, "pickup")).toBe("false")
		expect(pressed(w, "delivery")).toBe("false")
		expect(at(w, "to-go").exists()).toBe(false)
		expect(at(w, "add").exists()).toBe(false)
		expect(at(w, "name").attributes("maxlength")).toBe("40")
		expect(at(w, "name").attributes("autocomplete")).toBe("off")
		expect(disabled(w, "send")).toBe(true)

		await tap(w, "pickup")
		expect(pressed(w, "to-go")).toBe("true")
		await tap(w, "dine-in")
		await at(w, "name").setValue(" Ana ")
		await tap(w, "send")
		await tap(w, "delivery")
		expect(at(w, "to-go").exists()).toBe(false)
		expect(at(w, "dine-in").exists()).toBe(false)
		await tap(w, "send")
		expect(w.emitted("send")).toEqual([
			[{ fulfillment: "pickup", order_type: "dine_in", customer_name: "Ana", add_to: null }],
			[{ fulfillment: "delivery", order_type: "to_go", customer_name: "Ana", add_to: null }],
		])

		// closed and opened again, it starts empty
		await w.setProps({ show: false })
		await w.setProps({ show: true })
		expect(at(w, "name").element.value).toBe("")
		expect(disabled(w, "send")).toBe(true)
	})

	it("D10 in the store comes first, asks to go or dine in, and has no delivery minimum", async () => {
		const w = mountDialog({ deliveryMinCents: 1000, deliveryShortCents: 1 })
		const ids = w.findAll("button").map((b) => b.attributes("data-test"))
		expect(ids.indexOf("phone-in-store")).toBeLessThan(ids.indexOf("phone-pickup"))
		expect(ids.indexOf("phone-pickup")).toBeLessThan(ids.indexOf("phone-delivery"))
		expect(at(w, "in-store").text()).toBe("In the store")
		expect(at(w, "in-store").classes()).toContain("min-h-[48px]")
		expect(pressed(w, "in-store")).toBe("false")

		await tap(w, "in-store")
		expect(at(w, "minimum").exists()).toBe(false)
		expect(pressed(w, "to-go")).toBe("true")
		await tap(w, "send")
		await tap(w, "dine-in")
		await tap(w, "send")
		expect(w.emitted("send")).toEqual([
			[{ fulfillment: "in_store", order_type: "to_go", customer_name: "", add_to: null }],
			[{ fulfillment: "in_store", order_type: "dine_in", customer_name: "", add_to: null }],
		])
	})

	it("D3 adding to an order takes its values and asks nothing else", async () => {
		const w = mountDialog({ openOrders: [OPEN_ORDER], deliveryShortCents: 100 })
		await tap(w, "add")
		expect(at(w, "open-order").text()).toBe("#014 · Ana · 13:05")
		for (const name of ["pickup", "delivery", "to-go", "name", "minimum"]) {
			expect(at(w, name).exists(), name).toBe(false)
		}
		expect(disabled(w, "send")).toBe(true)
		await tap(w, "open-order")
		await tap(w, "send")
		expect(w.emitted("send")).toEqual([
			[{ fulfillment: "delivery", order_type: "to_go", customer_name: "", add_to: "r1" }],
		])
	})

	it("D4 not confirmed: the same attempt shows locked and Try again, also after closing", async () => {
		const w = mountDialog({ openOrders: [OPEN_ORDER] })
		await tap(w, "pickup")
		await at(w, "name").setValue("Ana")
		await w.setProps({ unsure: true })
		await w.setProps({ show: false })
		// the cart changed meanwhile: nothing for the kitchen now
		await w.setProps({ show: true, hasKitchen: false })
		expect(at(w, "unsure").text()).toBe(
			"We could not confirm that it arrived. Try again: it will not go out twice.",
		)
		expect(at(w, "name").element.value).toBe("Ana")
		expect(pressed(w, "pickup")).toBe("true")
		for (const name of ["new", "add", "pickup", "delivery", "to-go", "dine-in", "name"]) {
			expect(disabled(w, name), name).toBe(true)
		}
		expect(at(w, "send").text()).toBe("Try again")
		expect(disabled(w, "send")).toBe(false)
		await tap(w, "send")
		expect(w.emitted("send")).toHaveLength(1)
		await tap(w, "cancel")
		expect(w.emitted("update:show")).toEqual([[false]])
		await w.setProps({ busy: true })
		expect(disabled(w, "send")).toBe(true)
	})

	it("D5 without internet it says so and sends nothing", async () => {
		const w = mountDialog()
		await tap(w, "pickup")
		await w.setProps({ offline: true })
		expect(at(w, "offline").text()).toContain("No internet.")
		expect(disabled(w, "send")).toBe(true)
		await tap(w, "send")
		expect(w.emitted("send")).toBeUndefined()
		await w.setProps({ offline: false, error: "Orders to charge are turned off." })
		expect(at(w, "error").text()).toBe("Orders to charge are turned off.")
	})

	it("D6 with nothing for the kitchen only an open order can be chosen", async () => {
		const w = mountDialog({ hasKitchen: false, openOrders: [OPEN_ORDER] })
		expect(disabled(w, "new")).toBe(true)
		expect(at(w, "no-kitchen").text()).toBe(NOTHING)
		expect(at(w, "pickup").exists()).toBe(false)
		expect(disabled(w, "send")).toBe(true)
		await tap(w, "open-order")
		expect(disabled(w, "send")).toBe(false)
	})

	it("D7 below the delivery minimum only pick up can be sent", async () => {
		const w = mountDialog({ deliveryMinCents: 1000, deliveryShortCents: 1 })
		expect(at(w, "minimum").exists()).toBe(false)
		await tap(w, "delivery")
		expect(at(w, "minimum").text()).toContain("10.00")
		expect(at(w, "minimum").text()).toContain("0.01")
		expect(disabled(w, "send")).toBe(true)
		await tap(w, "pickup")
		expect(at(w, "minimum").exists()).toBe(false)
		expect(disabled(w, "send")).toBe(false)
		await tap(w, "delivery")
		await w.setProps({ deliveryShortCents: 0 })
		expect(at(w, "minimum").exists()).toBe(false)
		expect(disabled(w, "send")).toBe(false)
	})

	it("D8 an empty cart with a send not confirmed still has the button", async () => {
		const empty = {
			enabled: true,
			items: [],
			groups: [],
			targetDoctype: "Sales Invoice",
			orders: [],
		}
		expect(canSendPhone(empty)).toBe(false)
		expect(canSendPhone({ ...empty, unsure: true })).toBe(true)
		expect(canSendPhone({ ...empty, unsure: true, enabled: false })).toBe(true)

		const w = mountCart({ items: [], showSendToKitchen: true })
		await w.get('[data-test="send-to-kitchen"]').trigger("click")
		expect(w.emitted("send-to-kitchen")).toEqual([[]])
	})

	it("D9 while sending the window cannot be closed; not confirmed it can", async () => {
		const w = mountDialog({ busy: true })
		// Escape and the X of the dialog arrive this way
		const escape = () => w.findComponent(Dialog).vm.$emit("update:modelValue", false)
		expect(disabled(w, "cancel")).toBe(true)
		await tap(w, "cancel")
		escape()
		expect(w.emitted("update:show")).toBeUndefined()

		await w.setProps({ busy: false, unsure: true })
		expect(disabled(w, "cancel")).toBe(false)
		await tap(w, "cancel")
		escape()
		expect(w.emitted("update:show")).toEqual([[false], [false]])
	})
})
