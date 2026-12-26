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

// Spec 085b. The card of a dish with extras.
enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const line = (item_code, item_name, rate, extra = {}) => ({
	item_code,
	item_name,
	quantity: 2,
	rate,
	amount: rate * 2,
	uom: "Nos",
	stock_uom: "Nos",
	item_uoms: [],
	...extra,
})
const under = { korvex_extra_of: "DISH-A" }
const ITEMS = [
	line("DISH-A", "Dish A", 16),
	line("EXTRA-A", "Extra A", 2, under),
	line("EXTRA-B", "Extra B", 4, under),
]

beforeEach(() => {
	setActivePinia(createPinia())
})

const mountCart = (props) =>
	shallowMount(InvoiceCart, { props, global: { mocks: { __: tr } } })
const tapButtons = (w) => w.findAll('button[title="Tap to change"]')

describe("cart card of a dish with extras", () => {
	it("C1: an empty dish has one button after the price, only when the window would open", async () => {
		const items = [line("DISH-A", "Dish A", 16)]
		const w = mountCart({ items, opensOptions: () => true })
		expect(tapButtons(w)).toHaveLength(1)
		const button = w.find('[data-test="empty-options"]')
		expect(button.element).toBe(tapButtons(w)[0].element)
		expect(button.text()).toBe("Extras and details")
		for (const name of ["min-h-[44px]", "border", "border-blue-600", "text-sm", "text-blue-800"]) {
			expect(button.classes()).toContain(name)
		}
		// last thing of the left group of the quantity row, right after the price
		const price = button.element.previousElementSibling
		expect(price.textContent.trim()).toBe("16")
		const group = button.element.parentElement
		expect(group.lastElementChild).toBe(button.element)
		for (const name of ["flex-wrap", "min-w-0", "gap-y-0.5"]) {
			expect(group.classList.contains(name), name).toBe(true)
		}
		await button.trigger("click")
		expect(w.emitted("change-options")).toEqual([[items[0]]])

		const none = mountCart({ items, opensOptions: () => false })
		expect(tapButtons(none)).toHaveLength(0)
		expect(none.find('[data-test="empty-options"]').exists()).toBe(false)
		expect(none.find(".flex-wrap.min-w-0").exists()).toBe(false)
	})

	it("C2: with extras or a detail it is today's button and no empty one", () => {
		for (const items of [ITEMS, [line("DISH-A", "Dish A", 16, { korvex_line_note: "Toasted" })]]) {
			const w = mountCart({ items, opensOptions: () => true })
			expect(w.find('[data-test="empty-options"]').exists()).toBe(false)
			expect(tapButtons(w)).toHaveLength(1)
			expect(tapButtons(w)[0].classes()).toContain("w-full")
			expect(tapButtons(w)[0].text()).not.toContain("Extras and details")
			expect(w.find(".flex-wrap.min-w-0").exists()).toBe(false)
		}
	})

	it("C3: the bold amount adds the block, the unit price stays the one of the dish", () => {
		const w = shallowMount(InvoiceCart, { props: { items: ITEMS }, global: { mocks: { __: tr } } })
		const bold = w.findAll('[data-test="block-amount"]')
		expect(bold).toHaveLength(1)
		expect(bold[0].text()).toBe("44")
		// bold at sm and wider too, where the size class would take the weight back
		expect(bold[0].classes()).toContain("sm:font-bold")

		// each extra shows its own amount once
		const rows = w.findAll('button[title="Tap to change"] span.flex')
		expect(rows.map((row) => row.findAll("span").map((s) => s.text()))).toEqual([
			["Extra A x2", "4"],
			["Extra B x2", "8"],
		])
		const spans = w.findAll("span").map((s) => s.text())
		for (const amount of ["4", "8"]) expect(spans.filter((t) => t === amount)).toHaveLength(1)
		expect(spans.filter((t) => t === "16")).toHaveLength(1)
	})
})
