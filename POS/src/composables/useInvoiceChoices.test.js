import { describe, expect, it, vi } from "vitest"

vi.mock("frappe-ui", () => ({
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), data: null, error: null }),
}))
vi.mock("@/utils/offline", () => ({
	isOffline: () => false,
	getSetting: vi.fn(async () => null),
	setSetting: vi.fn(async () => undefined),
}))
vi.mock("@/stores/serialNumber", () => ({
	useSerialNumberStore: () => ({ returnSerials: vi.fn() }),
}))

import { useInvoice } from "./useInvoice"

// Spec 083b. Two lines of the same dish with different choices are two lines in every cart route.
const KEY_A = JSON.stringify([{ group: "meat-1", choice: "beef" }])
const KEY_B = JSON.stringify([{ group: "meat-1", choice: "chicken" }])

const dish = {
	item_code: "DISH-A",
	item_name: "Dish A",
	rate: 10,
	price_list_rate: 10,
	uom: "Nos",
	stock_uom: "Nos",
	item_uoms: [],
}
const dishA = { ...dish, korvex_choices: KEY_A, korvex_choices_text: "Beef" }
const dishB = { ...dish, korvex_choices: KEY_B, korvex_choices_text: "Chicken" }

function lineWith(invoice, key) {
	return invoice.invoiceItems.value.find((line) => (line.korvex_choices || "") === key)
}

describe("cart lines keep their item options", () => {
	it("C1: the same choice sums the quantity and another choice is another line", () => {
		const invoice = useInvoice()
		invoice.addItem(dishA)
		invoice.addItem(dishA)
		expect(invoice.invoiceItems.value).toHaveLength(1)
		expect(invoice.invoiceItems.value[0].quantity).toBe(2)

		invoice.addItem(dishB)
		expect(invoice.invoiceItems.value).toHaveLength(2)
		expect(lineWith(invoice, KEY_A).quantity).toBe(2)
		expect(lineWith(invoice, KEY_B).quantity).toBe(1)
		expect(lineWith(invoice, KEY_A).korvex_choices_text).toBe("Beef")
		expect(lineWith(invoice, KEY_B).korvex_choices_text).toBe("Chicken")
		expect(invoice.subtotal.value).toBeCloseTo(30, 2)
	})

	it("C2: a dish without a choice does not mix with one that has it, and carries no fields", () => {
		const invoice = useInvoice()
		invoice.addItem(dish)
		invoice.addItem(dishA)
		expect(invoice.invoiceItems.value).toHaveLength(2)
		const plain = lineWith(invoice, "")
		expect(plain).not.toHaveProperty("korvex_choices")
		expect(plain).not.toHaveProperty("korvex_choices_text")
		expect(lineWith(invoice, KEY_A).korvex_choices_text).toBe("Beef")

		invoice.addItem(dish)
		expect(invoice.invoiceItems.value).toHaveLength(2)
		expect(lineWith(invoice, "").quantity).toBe(2)
		expect(lineWith(invoice, KEY_A).quantity).toBe(1)
	})

	it("C3: changing the quantity of one line leaves the other alone and the total matches", () => {
		const invoice = useInvoice()
		invoice.addItem(dishA)
		invoice.addItem(dishB)
		invoice.updateItemQuantity("DISH-A", 3, null, KEY_A)
		expect(lineWith(invoice, KEY_A).quantity).toBe(3)
		expect(lineWith(invoice, KEY_B).quantity).toBe(1)
		expect(invoice.subtotal.value).toBeCloseTo(40, 2)
		expect(invoice.grandTotal.value).toBeCloseTo(40, 2)

		invoice.updateItemQuantity("DISH-A", 2, null, KEY_B)
		expect(lineWith(invoice, KEY_A).quantity).toBe(3)
		expect(lineWith(invoice, KEY_B).quantity).toBe(2)
		expect(invoice.subtotal.value).toBeCloseTo(50, 2)
		expect(invoice.grandTotal.value).toBeCloseTo(50, 2)
	})

	it("C4: removing one line leaves the others and the subtotal matches", () => {
		const invoice = useInvoice()
		invoice.addItem(dish)
		invoice.addItem(dishA)
		invoice.addItem(dishB)
		expect(invoice.subtotal.value).toBeCloseTo(30, 2)

		invoice.removeItem("DISH-A", null, KEY_A)
		expect(invoice.invoiceItems.value).toHaveLength(2)
		expect(lineWith(invoice, KEY_A)).toBeUndefined()
		expect(lineWith(invoice, "")).toBeDefined()
		expect(lineWith(invoice, KEY_B)).toBeDefined()
		expect(invoice.subtotal.value).toBeCloseTo(20, 2)

		// the empty key removes only the line without a choice
		invoice.removeItem("DISH-A", null, "")
		expect(invoice.invoiceItems.value).toHaveLength(1)
		expect(lineWith(invoice, KEY_B)).toBeDefined()
		expect(invoice.subtotal.value).toBeCloseTo(10, 2)
		expect(invoice.grandTotal.value).toBeCloseTo(10, 2)
	})

	it("C5: with the key null the functions behave as before", () => {
		const invoice = useInvoice()
		invoice.addItem(dish)
		invoice.updateItemQuantity("DISH-A", 4)
		expect(invoice.invoiceItems.value[0].quantity).toBe(4)
		expect(invoice.grandTotal.value).toBeCloseTo(40, 2)
		expect(invoice.invoiceItems.value[0]).not.toHaveProperty("korvex_choices")
		invoice.removeItem("DISH-A")
		expect(invoice.invoiceItems.value).toHaveLength(0)
		expect(invoice.subtotal.value).toBeCloseTo(0, 2)

		// null means any line of the code: the first one is the one that changes
		const two = useInvoice()
		two.addItem(dishA)
		two.addItem(dishB)
		two.updateItemQuantity("DISH-A", 5)
		expect(lineWith(two, KEY_A).quantity).toBe(5)
		expect(lineWith(two, KEY_B).quantity).toBe(1)
	})

	it("C6: adding a saved line again keeps both fields", () => {
		const first = useInvoice()
		first.addItem(dishA)
		const saved = JSON.parse(JSON.stringify(first.invoiceItems.value[0]))
		expect(saved.korvex_choices).toBe(KEY_A)

		const second = useInvoice()
		second.addItem(saved, saved.quantity)
		expect(second.invoiceItems.value).toHaveLength(1)
		expect(second.invoiceItems.value[0].korvex_choices).toBe(KEY_A)
		expect(second.invoiceItems.value[0].korvex_choices_text).toBe("Beef")

		// and the same saved line again is the same line
		second.addItem(saved, 1)
		expect(second.invoiceItems.value).toHaveLength(1)
		expect(second.invoiceItems.value[0].quantity).toBe(2)
	})
})
