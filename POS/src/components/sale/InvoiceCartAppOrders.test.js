// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { enableAutoUnmount, shallowMount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
vi.mock("@/utils/apiWrapper", () => ({ call: async () => ({}), callGet: async () => ({}) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false }))
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }))
vi.mock("frappe-ui", () => ({
	FeatherIcon: { template: "<i/>" },
	createResource: () => ({ reload: () => {} }),
}))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => ({ taxInclusive: false, targetDoctype: "Sales Invoice" }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ allowSalesOrder: false }) }))
vi.mock("@/stores/posOffers", () => ({ usePOSOffersStore: () => ({ ensureOffersFetched: () => {} }) }))
vi.mock("@/stores/customerSearch", () => ({
	useCustomerSearchStore: () => ({ allCustomers: [], frequentCustomers: [], loadAllCustomers() {}, loadCustomerHistory() {} }),
}))
vi.mock("@/composables/useFormatters", () => ({ useFormatters: () => ({ formatQuantity: String }) }))
vi.mock("@/utils/currency", () => ({ formatCurrency: String }))
vi.mock("./EditItemDialog.vue", () => ({ default: { template: "<i/>" } }))
import { useAppOrdersStore } from "@/stores/appOrders"
import InvoiceCart from "./InvoiceCart.vue"

enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const CUSTOMER = { name: "C1", customer_name: "Walk-in" }
const ITEM = { item_code: "A", item_name: "Product A", quantity: 1, rate: 2, uom: "Nos", stock_uom: "Nos", item_uoms: [] }
let appOrders

const mountCart = (props = {}) =>
	shallowMount(InvoiceCart, { props: { items: [], allowReturn: true, ...props }, global: { mocks: { __: tr } } })
const createButton = (w) => w.findAll("button").find((b) => b.text() === "Create Customer")
const appButton = (w) => w.find('button[title="App orders"]')
const badge = (w) => appButton(w).find(".bg-purple-600")

beforeEach(() => {
	setActivePinia(createPinia())
	appOrders = useAppOrdersStore()
})

describe("app orders button on the empty cart", () => {
	it("off: Create Customer stays and still emits create-customer", async () => {
		appOrders.toChargeTotal = 3
		const w = mountCart()
		expect(appButton(w).exists()).toBe(false)
		await createButton(w).trigger("click")
		expect(w.emitted("create-customer")).toEqual([[""]])
		expect(w.emitted("show-app-orders")).toBeUndefined()
	})

	it("on: App orders takes its place and emits show-app-orders once", async () => {
		appOrders.enabled = true
		const w = mountCart()
		expect(createButton(w)).toBeUndefined()
		expect(appButton(w).text()).toBe("App orders")
		await appButton(w).trigger("click")
		expect(w.emitted("show-app-orders")).toEqual([[]])
		expect(w.emitted("create-customer")).toBeUndefined()
	})

	it("has no badge with 0 orders to charge", () => {
		appOrders.enabled = true
		const w = mountCart()
		expect(appButton(w).exists()).toBe(true)
		expect(badge(w).exists()).toBe(false)
	})

	it("shows the number of orders to charge, out of the flow of the icon and the text", () => {
		appOrders.enabled = true
		appOrders.toChargeTotal = 3
		const w = mountCart()
		expect(badge(w).text()).toBe("3")
		expect(badge(w).classes()).toContain("absolute")
		expect(appButton(w).classes()).toContain("relative")
	})

	it("on: the create customer button of the header stays", async () => {
		appOrders.enabled = true
		const w = mountCart({ customer: CUSTOMER })
		await w.get('button[title="Create new customer"]').trigger("click")
		expect(w.emitted("create-customer")).toEqual([[""]])
	})

	it.each([false, true])("with items in the cart neither button shows (enabled: %s)", (enabled) => {
		appOrders.enabled = enabled
		appOrders.toChargeTotal = 3
		const w = mountCart({ items: [ITEM] })
		expect(w.text()).toContain("Product A")
		expect(createButton(w)).toBeUndefined()
		expect(appButton(w).exists()).toBe(false)
	})

	it("POSSale opens the same dialog as the menu", () => {
		const sale = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../pages/POSSale.vue"), "utf8")
		const cart = sale.slice(sale.indexOf("<InvoiceCart"), sale.indexOf("/>", sale.indexOf("<InvoiceCart")))
		expect(cart).toContain('@show-app-orders="uiStore.showAppOrdersDialog = true"')
	})
})
