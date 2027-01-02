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
		getCachedPaymentMethods: async () => [
			{ mode_of_payment: "Cash", type: "Cash", default: 1 },
			{ mode_of_payment: "Card", type: "Bank" },
		],
	},
}))

import PaymentDialog from "./PaymentDialog.vue"

// Spec 098. Two buttons to finish a sale: with or without receipt.
enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const PAIR = ["pay-with-receipt", "pay-without-receipt"]
const MOBILE_PAIR = ["pay-with-receipt-mobile", "pay-without-receipt-mobile"]

async function reopen(w) {
	await w.setProps({ modelValue: false })
	await w.setProps({ modelValue: true })
}

async function mountDialog(props = {}) {
	const w = mount(PaymentDialog, {
		props: { modelValue: false, posProfile: "P1", isOffline: true, grandTotal: 10, ...props },
		global: { mocks: { __: tr } },
	})
	await flushPromises()
	await w.setProps({ modelValue: true })
	return w
}

const buttons = (w, label) => w.findAll("button").filter((b) => b.text() === label)
const get = (w, id) => w.find(`[data-test="${id}"]`)
const sent = (w) => (w.emitted("payment-completed") ?? []).map(([data]) => data)
const singles = (w) => [...buttons(w, "Complete Payment"), ...buttons(w, "Partial Payment")]

// A cash amount typed on the keypad (Cash is the method selected on opening)
async function payAmount(w, ...digits) {
	for (const digit of digits) await buttons(w, digit)[0].trigger("click")
	await buttons(w, "Add")
		.find((b) => b.attributes("disabled") === undefined)
		.trigger("click")
}

// 10 covers the total of these tests
const payAll = (w) => payAmount(w, "1", "0")

function expectNoPair(w) {
	for (const id of [...PAIR, ...MOBILE_PAIR]) expect(get(w, id).exists(), id).toBe(false)
}

describe("PaymentDialog receipt choice", () => {
	it("C1 without the prop there is one button and no print_receipt", async () => {
		const w = await mountDialog()
		// the phone button comes first in the page, then the desktop one
		for (const index of [0, 1]) {
			await reopen(w)
			await payAll(w)
			expectNoPair(w)
			expect(singles(w)).toHaveLength(2)
			await singles(w)[index].trigger("click")
			await singles(w)[index].trigger("click")
		}
		expect(sent(w)).toHaveLength(2)
		for (const data of sent(w)) expect(data).not.toHaveProperty("print_receipt")
	})

	it("C2 each button says whether a receipt is wanted", async () => {
		const w = await mountDialog({ receiptChoice: true })
		for (const id of [...PAIR, ...MOBILE_PAIR]) {
			await reopen(w)
			await payAll(w)
			expect(singles(w)).toHaveLength(0)
			await get(w, id).trigger("click")
		}
		expect(sent(w).map((data) => data.print_receipt)).toEqual([true, false, true, false])
		expect(get(w, "pay-with-receipt").text()).toBe("Complete Payment with receipt")
		expect(get(w, "pay-without-receipt").text()).toBe("Complete Payment without receipt")
		expect(get(w, "pay-with-receipt-mobile").text()).toBe("Complete Payment with receipt")
		expect(get(w, "pay-without-receipt-mobile").text()).toBe("Complete Payment without receipt")
	})

	it("C3 one opening sends one sale, and the next opening sends again", async () => {
		const w = await mountDialog({ receiptChoice: true, allowCreditSale: true })
		await payAll(w)
		for (const id of ["pay-with-receipt", "pay-with-receipt", "pay-without-receipt-mobile"]) {
			await get(w, id).trigger("click")
		}
		expect(sent(w).map((data) => data.print_receipt)).toEqual([true])

		await reopen(w)
		await payAll(w)
		await get(w, "pay-without-receipt").trigger("click")
		expect(sent(w).map((data) => data.print_receipt)).toEqual([true, false])

		await reopen(w)
		await buttons(w, "Pay on Account")[0].trigger("click")
		await buttons(w, "Pay on Account")[0].trigger("click")
		await payAll(w)
		await get(w, "pay-with-receipt").trigger("click")
		expect(sent(w)).toHaveLength(3)
		expect(sent(w)[2].is_credit_sale).toBe(true)
	})

	it("C4 Sales Order, credit sale and an incomplete partial payment keep one button", async () => {
		const order = await mountDialog({ receiptChoice: true, targetDoctype: "Sales Order" })
		await payAll(order)
		expectNoPair(order)
		await singles(order)[0].trigger("click")
		expect(sent(order)[0]).not.toHaveProperty("print_receipt")

		const credit = await mountDialog({ receiptChoice: true, allowCreditSale: true })
		await buttons(credit, "Pay on Account")[0].trigger("click")
		expect(sent(credit)[0]).not.toHaveProperty("print_receipt")

		const partial = await mountDialog({ receiptChoice: true, allowPartialPayment: true })
		expectNoPair(partial)
		await payAmount(partial, "5")
		expectNoPair(partial)
		await buttons(partial, "Partial Payment")[0].trigger("click")
		expect(sent(partial)[0].is_partial_payment).toBe(true)
		expect(sent(partial)[0]).not.toHaveProperty("print_receipt")
		await reopen(partial)
		await payAll(partial)
		for (const id of [...PAIR, ...MOBILE_PAIR]) expect(get(partial, id).exists(), id).toBe(true)
	})

	it("C5 both wait for the total, also at zero, and with receipt comes first", async () => {
		const w = await mountDialog({ receiptChoice: true })
		const disabled = () => PAIR.map((id) => get(w, id).attributes("disabled") !== undefined)
		expect(disabled()).toEqual([true, true])
		await payAmount(w, "5")
		expect(disabled()).toEqual([true, true])
		for (const id of MOBILE_PAIR) expect(get(w, id).exists(), id).toBe(false)
		await payAll(w)
		expect(disabled()).toEqual([false, false])

		const order = w.findAll("[data-test^='pay-with']").map((b) => b.attributes("data-test"))
		expect(order).toEqual([...MOBILE_PAIR, ...PAIR])
		for (const id of order) {
			expect(get(w, id).attributes("type")).toBe("button")
			expect(get(w, id).attributes("tabindex")).toBeUndefined()
		}

		const free = await mountDialog({ receiptChoice: true, grandTotal: 0 })
		for (const id of PAIR) expect(get(free, id).attributes("disabled")).toBeDefined()
		for (const id of MOBILE_PAIR) expect(get(free, id).exists(), id).toBe(false)
		await payAmount(free, "5")
		await get(free, "pay-without-receipt").trigger("click")
		expect(sent(free)[0].print_receipt).toBe(false)
		expect(sent(free)[0].payments[0].type).toBe("Cash")
	})
})
