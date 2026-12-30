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
vi.mock("@/utils/currency", () => ({ formatCurrency: (value) => Number(value).toFixed(2) }))
vi.mock("./EditItemDialog.vue", () => ({ default: { template: "<i/>" } }))
import InvoiceCart from "./InvoiceCart.vue"

// Spec 094b. The badge and the amount of a line with a free unit.
enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const TITLE = "Free soda (test gift with a long title)"
const line = (item_code, extra = {}) => ({
	item_code,
	item_name: item_code,
	quantity: 1,
	rate: 4,
	price_list_rate: 4,
	amount: 4,
	uom: "Unit",
	stock_uom: "Unit",
	item_uoms: [],
	...extra,
})
const gifted = (gift_title) =>
	line("SODA-A", { amount: 0, gift_offer: "GIFT-S", gift_title, gift_saving: 4 })

const mountCart = (items) =>
	shallowMount(InvoiceCart, { props: { items }, global: { mocks: { __: tr } } })
const shownAmounts = (w) => w.findAll('[data-test="block-amount"]').map((entry) => entry.text())

beforeEach(() => {
	setActivePinia(createPinia())
})

describe("gift badge on the cart line", () => {
	it("V1: a free line of one unit shows the title and 0.00", () => {
		const w = mountCart([gifted(TITLE), line("OTHER-A")])
		const badges = w.findAll('[data-test="gift-badge"]')
		expect(badges).toHaveLength(1)
		const badge = badges[0]
		expect(badge.text()).toBe(TITLE)
		expect(badge.classes()).toContain("truncate")
		expect(badge.classes().join(" ")).toContain("green")
		expect(badge.element.tagName).not.toBe("BUTTON")
		expect(shownAmounts(w)).toEqual(["0.00", "4.00"])
	})

	it("V2: a gift of an app order has no title and shows the fixed text", () => {
		const w = mountCart([gifted("")])
		expect(w.get('[data-test="gift-badge"]').text()).toBe("1 free with this order")
		expect(shownAmounts(w)).toEqual(["0.00"])
	})

	it("V3: without a gift there is no badge", () => {
		const w = mountCart([line("SODA-A"), line("SODA-B", { gift_saving: 0, gift_title: TITLE })])
		expect(w.find('[data-test="gift-badge"]').exists()).toBe(false)
		expect(w.text()).not.toContain(TITLE)
		expect(w.text()).not.toContain("1 free with this order")
	})
})
