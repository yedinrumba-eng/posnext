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

// Spec 092b. The badge and the amount of a line with a quantity offer.
enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const TITLE = "3 for 2.00 (test chips of every flavour)"
const line = (item_code, extra = {}) => ({
	item_code,
	item_name: item_code,
	quantity: 3,
	rate: 0.79,
	price_list_rate: 0.79,
	amount: 2.37,
	uom: "Unit",
	stock_uom: "Unit",
	item_uoms: [],
	...extra,
})
const OFFERED = line("CHIP-A", {
	amount: 2,
	offer_title: TITLE,
	offer_saving: 0.37,
	offer_pieces: [
		{ qty: 2, unitCents: 67, offer: "OFFER-S" },
		{ qty: 1, unitCents: 66, offer: "OFFER-S" },
	],
})

const mountCart = (items) =>
	shallowMount(InvoiceCart, { props: { items }, global: { mocks: { __: tr } } })

beforeEach(() => {
	setActivePinia(createPinia())
})

describe("offer badge on the cart line", () => {
	it("C1: the line with an offer shows its title and the offer amount", () => {
		const w = mountCart([OFFERED, line("OTHER-A")])
		const badges = w.findAll('[data-test="offer-badge"]')
		expect(badges).toHaveLength(1)
		const badge = badges[0]
		expect(badge.text()).toBe(TITLE)
		expect(badge.classes()).toContain("truncate")
		expect(badge.classes().join(" ")).toContain("green")
		expect(badge.element.tagName).not.toBe("BUTTON")

		const shown = w.findAll('[data-test="block-amount"]').map((entry) => entry.text())
		expect(shown).toEqual(["2.00", "2.37"])
	})

	it("C2: without a saving there is no badge", () => {
		const w = mountCart([line("CHIP-A"), line("CHIP-B", { offer_saving: 0, offer_title: TITLE })])
		expect(w.find('[data-test="offer-badge"]').exists()).toBe(false)
		expect(w.text()).not.toContain(TITLE)
	})
})
