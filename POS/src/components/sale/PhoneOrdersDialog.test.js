// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount, shallowMount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { h } from "vue"

// Spec 099c2. `call` (POST) and `callGet` (GET) are faked.
const impl = { post: vi.fn(), get: vi.fn() }
vi.mock("@/utils/apiWrapper", () => ({
	call: (method, params) => impl.post(method, params),
	callGet: (method, params) => impl.get(method, params),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false }))
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }))
vi.mock("frappe-ui", () => ({
	FeatherIcon: { template: "<i/>" },
	createResource: () => ({ reload: () => {} }),
	Dialog: {
		props: ["modelValue", "options"],
		template:
			'<div v-if="modelValue" class="dialog"><h2>{{ options && options.title }}</h2><slot name="body-content" /></div>',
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

import { usePhoneOrdersStore } from "@/stores/phoneOrders"
import InvoiceCart from "./InvoiceCart.vue"
import PhoneOrdersDialog from "./PhoneOrdersDialog.vue"

enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr
beforeEach(() => {
	setActivePinia(createPinia())
	impl.post.mockReset()
	impl.get.mockReset()
})
afterEach(() => vi.useRealTimers())

const order = (over = {}) => ({
	request_id: "r1",
	fulfillment: "pickup",
	customer_name: "X",
	items_summary: "2 x Product A",
	quoted_cents: 1250,
	opened_at: "2027-01-01 11:05:00",
	opened_at_utc: "2027-01-01T16:05:00Z",
	left_at: null,
	old: false,
	tickets: [{ request_id: "r1", ticket_no: 1, status: "Enviado", short_code: "014", items: [] }],
	...over,
})
const list = (orders) => ({
	enabled: true,
	max_age_hours: 12,
	delivery_min_cents: 0,
	orders,
	kitchen: [],
})

const mountDialog = (props = {}) =>
	mount(PhoneOrdersDialog, {
		props: { show: true, orders: [order()], maxAgeHours: 12, ...props },
		global: { mocks: { __: tr } },
	})
const mountCart = (props = {}) =>
	shallowMount(InvoiceCart, { props: { items: [], ...props }, global: { mocks: { __: tr } } })
const all = (w, name) => w.findAll(`[data-test="phone-${name}"]`)
const at = (w, name) => w.find(`[data-test="phone-${name}"]`)
const tap = (w, name) => at(w, name).trigger("click")
const disabled = (w, name) => at(w, name).attributes("disabled") !== undefined
const cartAccess = (w) => w.find('button[title="Orders to charge"]')

describe("open phone orders", () => {
	it("L1 off and without orders: no access on the cart, no kitchen rows", async () => {
		impl.get.mockResolvedValue({ ...list([]), enabled: false })
		const store = usePhoneOrdersStore()
		await store.poll("P", false)
		expect(cartAccess(mountCart()).exists()).toBe(false)
		expect(store.kitchenRows).toEqual([])
	})

	it("L2 off with open orders keeps the access and the list; with none both go", async () => {
		const store = usePhoneOrdersStore()
		store.enabled = false
		store.orders = [order(), order({ request_id: "r2" })]
		const cart = mountCart()
		expect(cartAccess(cart).text()).toContain("2")
		await cartAccess(cart).trigger("click")
		expect(cart.emitted("show-phone-orders")).toEqual([[]])
		expect(all(mountDialog({ orders: store.orders }), "order")).toHaveLength(2)

		store.orders = []
		await flushPromises()
		expect(cartAccess(cart).exists()).toBe(false)
		expect(at(mountDialog({ orders: [] }), "empty").text()).toBe("No orders to charge.")
	})

	it("L3 oldest first, with numbers, name, hour, time since, items, total and alerts", () => {
		vi.useFakeTimers({ toFake: ["Date"] })
		vi.setSystemTime(new Date("2027-01-01T16:30:00Z"))
		const two = order({
			tickets: [
				{ request_id: "r1", status: "Fallido", short_code: "014" },
				{ request_id: "t2", status: "Avisado", short_code: "021" },
			],
		})
		const older = order({
			request_id: "r0",
			customer_name: "",
			old: true,
			opened_at: "2027-01-01 09:00:00",
			opened_at_utc: "2027-01-01T14:00:00Z",
			tickets: [{ request_id: "r0", status: "Pendiente", short_code: null }],
		})
		const rows = all(mountDialog({ orders: [two, older] }), "order")
		expect(rows.map((row) => at(row, "number").text())).toEqual(["No number yet", "#014 + #021"])
		expect(at(rows[0], "time").text()).toContain("09:00")
		expect(at(rows[0], "time").text()).toContain("2 hours ago")
		expect(at(rows[0], "old").text()).toBe("Open for more than 12 hours. Charge it or void it.")
		expect(rows[0].classes()).toContain("border-red-500")
		expect(at(rows[0], "name").exists()).toBe(false)
		expect(at(rows[1], "time").text()).toContain("25 minutes ago")
		expect(at(rows[1], "name").text()).toBe("X")
		expect(at(rows[1], "summary").text()).toBe("2 x Product A")
		expect(at(rows[1], "total").text()).toContain("12.50")
		expect(at(rows[1], "failed").text()).toBe("Did not reach the kitchen")
		expect(at(rows[1], "told").text()).toBe("Told in person")
		expect(at(rows[1], "old").exists()).toBe(false)
	})

	it("L4 without internet the last list stays, with its warning, and nothing can be voided", () => {
		const w = mountDialog({ offline: true })
		expect(at(w, "offline").text()).toBe("No internet. The list may be old.")
		expect(all(w, "order")).toHaveLength(1)
		expect(all(w, "void").every((b) => b.attributes("disabled") !== undefined)).toBe(true)
	})

	it("L5 thirty orders scroll inside the window", () => {
		const orders = Array.from({ length: 30 }, (_, i) => order({ request_id: `r${i}` }))
		const w = mountDialog({ orders })
		expect(all(w, "order")).toHaveLength(30)
		expect(at(w, "list").classes()).toEqual(expect.arrayContaining(["max-h-96", "overflow-y-auto"]))
	})

	it("L6 delivery has its tag, and the hour once it left; pick up has none", () => {
		const delivery = order({ fulfillment: "delivery" })
		const out = order({ request_id: "r2", fulfillment: "delivery", left_at: "2027-01-01 11:40:00" })
		const rows = all(mountDialog({ orders: [delivery, out, order({ request_id: "r3" })] }), "order")
		expect(at(rows[0], "delivery-tag").text()).toBe("By delivery")
		expect(at(rows[0], "out").exists()).toBe(false)
		expect(at(rows[1], "out").text()).toBe("Out since 11:40")
		expect(at(rows[2], "delivery-tag").exists()).toBe(false)
		expect(at(rows[2], "out").exists()).toBe(false)
	})
})

// The dialog wired to the real store, as the register does
async function register(orders = [order()]) {
	impl.get.mockResolvedValueOnce(list(orders))
	const store = usePhoneOrdersStore()
	await store.poll("P", false)
	const page = {
		setup: () => () =>
			h(PhoneOrdersDialog, {
				show: true,
				orders: store.orders,
				busy: store.busy,
				onVoid: async ({ order: id, reason, foodMade, done }) =>
					done(await store.voidOrder(id, reason, foodMade)),
			}),
	}
	return { store, w: mount(page, { global: { mocks: { __: tr } } }) }
}
async function fill(w, answer) {
	await tap(w, "void")
	await at(w, "reason").setValue("No show")
	if (answer) await tap(w, answer)
}
const NOT_OPEN = "That order was already charged or voided."
const FAILED = "Could not void it. Try again."

describe("how each order is handed over", () => {
	it("L9 each of the three has its tag; only delivery leaves; an unknown one keeps its row", () => {
		const orders = ["in_store", "pickup", "delivery", "other"].map((fulfillment, i) =>
			order({ request_id: `r${i}`, fulfillment, opened_at: `2027-01-01 11:0${i}:00` }),
		)
		const rows = all(mountDialog({ orders }), "order")
		const tags = ["in-store-tag", "pickup-tag", "delivery-tag"]
		const shown = rows.map((row) => tags.filter((tag) => at(row, tag).exists()))
		expect(shown).toEqual([["in-store-tag"], ["pickup-tag"], ["delivery-tag"], []])
		expect(at(rows[0], "in-store-tag").text()).toBe("In the store")
		expect(at(rows[1], "pickup-tag").text()).toBe("Pick up")
		expect(at(rows[2], "delivery-tag").text()).toBe("By delivery")
		expect(rows.map((row) => at(row, "leave").exists())).toEqual([false, false, true, false])
		expect(rows.every((row) => at(row, "charge").exists())).toBe(true)
	})
})

describe("void a phone order", () => {
	it("V0 a reason the server refuses says how to write it", async () => {
		const { w } = await register()
		impl.post.mockResolvedValue({ status: "no_reason" })
		impl.get.mockResolvedValue(list([order()]))
		await fill(w, "yes")
		await tap(w, "confirm")
		await flushPromises()
		expect(at(w, "error").text()).toBe("Write the reason in words, without phone numbers.")
	})

	it("V1 the red button needs three characters and an answer", async () => {
		const w = mountDialog()
		expect(disabled(w, "void")).toBe(false)
		await tap(w, "void")
		expect(at(w, "list").exists()).toBe(false)
		expect(at(w, "which").text()).toContain("#014")
		expect(at(w, "reason").attributes("maxlength")).toBe("80")
		expect(disabled(w, "confirm")).toBe(true)
		await at(w, "reason").setValue("  a b  ")
		await tap(w, "no")
		expect(disabled(w, "confirm")).toBe(true)
		await at(w, "reason").setValue("abc")
		expect(disabled(w, "confirm")).toBe(false)
		await w.setProps({ offline: true })
		expect(disabled(w, "confirm")).toBe(true)
		await w.setProps({ offline: false, busy: ["r1"] })
		expect(disabled(w, "confirm")).toBe(true)
		await tap(w, "back")
		expect(at(w, "list").exists()).toBe(true)

		// nothing comes marked
		await w.setProps({ busy: [] })
		await tap(w, "void")
		await at(w, "reason").setValue("abc")
		expect(disabled(w, "confirm")).toBe(true)
	})

	it("V2 the body says if the food was made, and each answer has its text", async () => {
		const table = [
			["no", false, "Order voided. Tell the kitchen in person not to make it."],
			["yes", true, "Order voided. The loss was written down."],
		]
		for (const [answer, foodMade, text] of table) {
			setActivePinia(createPinia())
			impl.post.mockReset()
			const { w } = await register()
			impl.post.mockResolvedValue({ status: "ok" })
			impl.get.mockResolvedValue(list([]))
			await fill(w, answer)
			await tap(w, "confirm")
			await flushPromises()
			expect(impl.post.mock.calls).toEqual([
				[
					"korvexcio.bodega.phone_order_api.void_phone_order",
					{ pos_profile: "P", order: "r1", reason: "No show", food_made: foodMade },
				],
			])
			expect(at(w, "notice").text()).toBe(text)
			expect(at(w, "empty").exists()).toBe(true)
		}
	})

	it("V3 charged by another register: it says so, goes back and the list is read again", async () => {
		const { w } = await register()
		impl.post.mockResolvedValue({ status: "not_open" })
		impl.get.mockResolvedValue(list([]))
		await fill(w, "no")
		await tap(w, "confirm")
		await flushPromises()
		expect(at(w, "notice").text()).toBe(NOT_OPEN)
		expect(at(w, "empty").exists()).toBe(true)
		expect(impl.get).toHaveBeenCalledTimes(2)
	})

	it("V4 two taps make one call", async () => {
		const { w } = await register()
		let answer
		impl.post.mockReturnValue(new Promise((resolve) => (answer = resolve)))
		await fill(w, "no")
		tap(w, "confirm")
		await tap(w, "confirm")
		await tap(w, "confirm")
		expect(impl.post).toHaveBeenCalledTimes(1)
		expect(disabled(w, "confirm")).toBe(true)
		expect(disabled(w, "back")).toBe(true)
		answer({ status: "ok" })
		await flushPromises()
	})

	it("V5 a network drop keeps what was written; a lost answer does not say it failed", async () => {
		const { w } = await register()
		impl.post.mockRejectedValue(new Error("offline"))
		impl.get.mockRejectedValue(new Error("offline"))
		await fill(w, "yes")
		await tap(w, "confirm")
		await flushPromises()
		expect(at(w, "error").text()).toBe(FAILED)
		expect(at(w, "reason").element.value).toBe("No show")
		expect(at(w, "yes").attributes("aria-pressed")).toBe("true")
		expect(disabled(w, "confirm")).toBe(false)

		// the server did void it: the list read after the drop does not have it
		impl.get.mockResolvedValue(list([]))
		await tap(w, "confirm")
		await flushPromises()
		expect(at(w, "notice").text()).toBe(NOT_OPEN)
		expect(at(w, "error").exists()).toBe(false)
	})

	it("V6 an order that left asks only for the reason and counts the food as made", async () => {
		const { w } = await register([
			order({ fulfillment: "delivery", left_at: "2027-01-01 11:40:00" }),
		])
		impl.post.mockResolvedValue({ status: "ok" })
		impl.get.mockResolvedValue(list([]))
		await fill(w)
		expect(at(w, "yes").exists()).toBe(false)
		expect(at(w, "no").exists()).toBe(false)
		expect(at(w, "left").text()).toBe("It already left: the food counts as made.")
		await tap(w, "confirm")
		await flushPromises()
		expect(impl.post.mock.calls[0][1].food_made).toBe(true)
		expect(at(w, "notice").text()).toBe(
			"Order voided. The loss was written down. Put the store items back on the shelf.",
		)
	})
})
