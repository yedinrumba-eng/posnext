// @vitest-environment jsdom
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
import InvoiceCart from "./InvoiceCart.vue"

enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const line = (item_code, item_name) => ({
	item_code,
	item_name,
	quantity: 1,
	rate: 2,
	uom: "Nos",
	stock_uom: "Nos",
	item_uoms: [],
})
const ITEMS = [line("BREAD-A", "Test Bread"), line("BEER-A", "Test Lager")]

const mountCart = (props = {}) =>
	shallowMount(InvoiceCart, { props: { items: ITEMS, ...props }, global: { mocks: { __: tr } } })

beforeEach(() => {
	setActivePinia(createPinia())
})

describe("age badge on the cart line", () => {
	it("K1 only the restricted line shows the age, and without the props there is none", () => {
		const w = mountCart({ isAgeRestricted: (item) => item.item_code === "BEER-A", minimumAge: 21 })
		const badges = w.findAll('[data-test="age-badge"]')
		expect(badges).toHaveLength(1)
		const badge = badges[0]
		expect(badge.text()).toBe("21+")
		expect(badge.element.parentElement.textContent).toContain("Test Lager")
		expect(badge.element.parentElement.textContent).not.toContain("Test Bread")
		for (const name of ["text-[9px]", "font-bold", "flex-shrink-0"]) {
			expect(badge.classes()).toContain(name)
		}
		expect(badge.element.tagName).not.toBe("BUTTON")
		expect(badge.attributes("tabindex")).toBeUndefined()

		expect(mountCart().find('[data-test="age-badge"]').exists()).toBe(false)
	})
})
