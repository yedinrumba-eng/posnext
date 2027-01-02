// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("frappe-ui", () => ({
	Dialog: {
		props: ["modelValue", "options"],
		template: '<div v-if="modelValue"><slot name="body-content" /></div>',
	},
	createResource: () => ({ fetch: vi.fn() }),
	call: vi.fn(),
}))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({
		enableSalesPersons: false,
		allowAdditionalDiscount: false,
		usePercentageDiscount: false,
		snapTaxExemptModeOfPayment: "",
	}),
}))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => ({}) }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showWarning: vi.fn() }) }))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		getCachedPaymentMethods: async () => [{ mode_of_payment: "Cash", type: "Cash", default: 1 }],
	},
}))

import PaymentDialog from "./PaymentDialog.vue"

// Spec 099c3. The payment window of a phone order.
enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const line = (item_code, quantity) => ({
	item_code,
	item_name: `Name ${item_code}`,
	item_group: "Kitchen",
	quantity,
	rate: 5,
	price_list_rate: 5,
	amount: 5 * quantity,
})
const order = (over = {}) => ({
	request_id: "r1",
	quoted_cents: 1000,
	left_at: null,
	tickets: [{ status: "Enviado", items: [{ ...line("DISH", 2), qty: 2 }] }],
	...over,
})
const OUT = order({ left_at: "2027-01-01 11:40:00" })

async function mountDialog(props = {}) {
	const w = mount(PaymentDialog, {
		props: {
			modelValue: false,
			posProfile: "P1",
			isOffline: true,
			grandTotal: 10,
			items: [line("DISH", 2)],
			kitchenItemGroups: ["Kitchen"],
			phoneOrder: order(),
			...props,
		},
		global: { mocks: { __: tr } },
	})
	await flushPromises()
	await w.setProps({ modelValue: true })
	return w
}

const get = (w, name) => w.find(`[data-test="phone-${name}"]`)
const toGo = (w) => w.findAll("button").filter((b) => b.text() === "To go")

describe("PaymentDialog phone order", () => {
	it("without changes there is no notice, and To go / Dine in is not asked", async () => {
		const w = await mountDialog()
		for (const name of ["total-notice", "added", "removed"]) expect(get(w, name).exists()).toBe(false)
		expect(toGo(w)).toHaveLength(0)
		expect(toGo(await mountDialog({ phoneOrder: null })).length).toBeGreaterThan(0)
	})

	it("a new total says what was told; out with the same items it says what the slip said", async () => {
		const told = /The customer was told .*10\.00\. Today it is .*11\.00\. Charge .*11\.00\./
		const slip =
			/The bag slip said .*10\.00\. Today the system charges .*11\.00\. Charge .*11\.00: the shift will close .*1\.00 off\./

		expect(get(await mountDialog({ grandTotal: 11 }), "total-notice").text()).toMatch(told)
		expect(get(await mountDialog({ grandTotal: 11, phoneOrder: OUT }), "total-notice").text()).toMatch(slip)
		// cheaper today: the difference has no sign
		const cheaper = await mountDialog({ grandTotal: 9, phoneOrder: OUT })
		expect(get(cheaper, "total-notice").text()).not.toContain("-")
		// it left, but the items are not the same
		const fewer = await mountDialog({ grandTotal: 5, phoneOrder: OUT, items: [line("DISH", 1)] })
		expect(get(fewer, "total-notice").text()).toContain("The customer was told")
		expect(get(fewer, "removed").text()).toBe("Removed: Name DISH. Tell the kitchen in person.")
	})

	it("an order known only by its id has no notice and no kitchen question", async () => {
		const w = await mountDialog({ grandTotal: 15, phoneOrder: { request_id: "r1" } })
		for (const name of ["total-notice", "added", "removed"]) expect(get(w, name).exists()).toBe(false)
		expect(toGo(w)).toHaveLength(0)
	})

	it("a dish added is named as new for the kitchen", async () => {
		const w = await mountDialog({ grandTotal: 15, items: [line("DISH", 2), line("OTHER", 1)] })
		expect(get(w, "added").text()).toBe("New for the kitchen, it goes out when you charge: Name OTHER")
		expect(get(w, "removed").exists()).toBe(false)
	})
})
