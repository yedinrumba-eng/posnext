import { beforeEach, describe, expect, it, vi } from "vitest"

// Spec 085b. The extras of a dish follow it in every cart route. The resources are faked by url.
const { resources } = vi.hoisted(() => ({ resources: {} }))
vi.mock("frappe-ui", () => ({
	createResource: (options) => {
		const resource = {
			submit: vi.fn(async () => ({ name: "INV-1" })),
			reload: vi.fn(),
			data: null,
			error: null,
		}
		resources[options.url] = resource
		return resource
	},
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

const UPDATE = "pos_next.api.invoices.update_invoice"

const catalog = (item_code, rate) => ({
	item_code,
	item_name: item_code,
	rate,
	price_list_rate: rate,
	uom: "Nos",
	stock_uom: "Nos",
	item_uoms: [],
})
const DISH = catalog("DISH-A", 10)
const EXTRA_A = catalog("EXTRA-A", 2)
const EXTRA_B = catalog("EXTRA-B", 1.5)

const addons = (...codes) => JSON.stringify({ x: codes, d: [], n: "" })
const dishWith = (...codes) => ({ ...DISH, korvex_addons: addons(...codes) })

const shape = (invoice) =>
	invoice.invoiceItems.value.map((entry) => [
		entry.item_code,
		entry.quantity,
		entry.korvex_extra_of ?? null,
	])

// The total on screen is a running sum: it must match the lines after every change
function expectSubtotal(invoice, expected) {
	const sum = invoice.invoiceItems.value.reduce(
		(total, entry) => total + entry.quantity * entry.price_list_rate,
		0,
	)
	expect(sum).toBeCloseTo(expected, 2)
	expect(invoice.subtotal.value).toBeCloseTo(sum, 2)
}

// Adds the dish and hangs its extras under the line that just entered
function addWithExtras(invoice, dish, extraItems) {
	invoice.addItem(dish)
	invoice.setDishExtras(invoice.invoiceItems.value.at(-1), extraItems)
}

beforeEach(() => {
	for (const url of Object.keys(resources)) delete resources[url]
})

describe("cart lines keep their extras", () => {
	it("I1: two equal dishes with other extras are two blocks", () => {
		const invoice = useInvoice()
		addWithExtras(invoice, dishWith("EXTRA-A"), [EXTRA_A])
		expectSubtotal(invoice, 12)
		addWithExtras(invoice, dishWith("EXTRA-B"), [EXTRA_B])
		expect(shape(invoice)).toEqual([
			["DISH-A", 1, null],
			["EXTRA-A", 1, "DISH-A"],
			["DISH-A", 1, null],
			["EXTRA-B", 1, "DISH-A"],
		])
		expectSubtotal(invoice, 23.5)

		// the same dish with the same extras goes up together
		invoice.addItem(dishWith("EXTRA-A"))
		expect(shape(invoice)).toEqual([
			["DISH-A", 2, null],
			["EXTRA-A", 2, "DISH-A"],
			["DISH-A", 1, null],
			["EXTRA-B", 1, "DISH-A"],
		])
		expectSubtotal(invoice, 35.5)
		expect(invoice.grandTotal.value).toBeCloseTo(35.5, 2)
	})

	it("I2: a loose extra never joins a linked one of the same code", () => {
		const invoice = useInvoice()
		addWithExtras(invoice, dishWith("EXTRA-A"), [EXTRA_A])
		invoice.addItem(EXTRA_A)
		invoice.addItem(EXTRA_A)
		expect(shape(invoice)).toEqual([
			["DISH-A", 1, null],
			["EXTRA-A", 1, "DISH-A"],
			["EXTRA-A", 2, null],
		])
		expectSubtotal(invoice, 16)

		// a linked extra is always appended, never merged
		invoice.addItem({ ...EXTRA_A, korvex_extra_of: "DISH-A" })
		expect(shape(invoice)).toEqual([
			["DISH-A", 1, null],
			["EXTRA-A", 1, "DISH-A"],
			["EXTRA-A", 2, null],
			["EXTRA-A", 1, "DISH-A"],
		])
		expectSubtotal(invoice, 18)
	})

	it("I3: the quantity of an extra is the quantity of its dish", () => {
		const invoice = useInvoice()
		addWithExtras(invoice, dishWith("EXTRA-A"), [EXTRA_A])
		addWithExtras(invoice, dishWith("EXTRA-B"), [EXTRA_B])
		const key = `#${addons("EXTRA-A")}`

		invoice.updateItemQuantity("DISH-A", 3, null, key)
		expect(shape(invoice)).toEqual([
			["DISH-A", 3, null],
			["EXTRA-A", 3, "DISH-A"],
			["DISH-A", 1, null],
			["EXTRA-B", 1, "DISH-A"],
		])
		expectSubtotal(invoice, 47.5)
		expect(invoice.invoiceItems.value[1].amount).toBeCloseTo(6, 2)
		expect(invoice.grandTotal.value).toBeCloseTo(47.5, 2)

		invoice.updateItemQuantity("DISH-A", 2, null, key)
		expect(invoice.invoiceItems.value[1].quantity).toBe(2)
		expectSubtotal(invoice, 35.5)
		expect(invoice.grandTotal.value).toBeCloseTo(35.5, 2)
	})

	it("I4: removing a dish takes its extras and not those of its twin", () => {
		const invoice = useInvoice()
		addWithExtras(invoice, dishWith("EXTRA-A"), [EXTRA_A, EXTRA_B])
		addWithExtras(invoice, dishWith("EXTRA-B"), [EXTRA_B])
		expectSubtotal(invoice, 25)

		invoice.removeItem("DISH-A", null, `#${addons("EXTRA-A")}`)
		expect(shape(invoice)).toEqual([
			["DISH-A", 1, null],
			["EXTRA-B", 1, "DISH-A"],
		])
		expectSubtotal(invoice, 11.5)
		expect(invoice.grandTotal.value).toBeCloseTo(11.5, 2)

		invoice.removeItem("DISH-A", null, `#${addons("EXTRA-B")}`)
		expect(invoice.invoiceItems.value).toHaveLength(0)
		expectSubtotal(invoice, 0)
	})

	it("I5: setDishExtras changes, empties and puts back the block under the dish", () => {
		const invoice = useInvoice()
		invoice.addItem(dishWith("EXTRA-A"), 2)
		invoice.addItem(catalog("DISH-B", 5))
		const dish = invoice.invoiceItems.value[0]

		invoice.setDishExtras(dish, [EXTRA_A])
		expect(shape(invoice)).toEqual([
			["DISH-A", 2, null],
			["EXTRA-A", 2, "DISH-A"],
			["DISH-B", 1, null],
		])
		expectSubtotal(invoice, 29)

		invoice.setDishExtras(invoice.invoiceItems.value[0], [EXTRA_B])
		expect(shape(invoice)).toEqual([
			["DISH-A", 2, null],
			["EXTRA-B", 2, "DISH-A"],
			["DISH-B", 1, null],
		])
		expectSubtotal(invoice, 28)

		invoice.setDishExtras(invoice.invoiceItems.value[0], [])
		expect(shape(invoice)).toEqual([
			["DISH-A", 2, null],
			["DISH-B", 1, null],
		])
		expectSubtotal(invoice, 25)

		invoice.setDishExtras(invoice.invoiceItems.value[0], [EXTRA_A, EXTRA_B])
		expect(shape(invoice)).toEqual([
			["DISH-A", 2, null],
			["EXTRA-A", 2, "DISH-A"],
			["EXTRA-B", 2, "DISH-A"],
			["DISH-B", 1, null],
		])
		expectSubtotal(invoice, 32)
		expect(invoice.grandTotal.value).toBeCloseTo(32, 2)
	})

	it("I6: saved lines added again keep their fields and their place", () => {
		const choices = JSON.stringify([{ group: "side", choice: "rice" }])
		const first = useInvoice()
		first.addItem(
			{
				...dishWith("EXTRA-A"),
				korvex_choices: choices,
				korvex_choices_text: "Rice",
				korvex_line_note: "Toasted",
			},
			2,
		)
		first.setDishExtras(first.invoiceItems.value[0], [EXTRA_A])
		addWithExtras(first, dishWith("EXTRA-A"), [EXTRA_A])
		const saved = JSON.parse(JSON.stringify(first.invoiceItems.value))
		expect(saved).toHaveLength(4)

		const second = useInvoice()
		for (const entry of saved) second.addItem(entry, entry.quantity)
		expect(shape(second)).toEqual([
			["DISH-A", 2, null],
			["EXTRA-A", 2, "DISH-A"],
			["DISH-A", 1, null],
			["EXTRA-A", 1, "DISH-A"],
		])
		const dish = second.invoiceItems.value[0]
		expect(dish.korvex_addons).toBe(addons("EXTRA-A"))
		expect(dish.korvex_choices).toBe(choices)
		expect(dish.korvex_choices_text).toBe("Rice")
		expect(dish.korvex_line_note).toBe("Toasted")
		expectSubtotal(second, 36)
	})

	it("I7: the discount of the dish does not touch its extra", () => {
		const invoice = useInvoice()
		addWithExtras(invoice, dishWith("EXTRA-A"), [EXTRA_A])
		invoice.updateItemDiscount("DISH-A", 50)

		const extra = invoice.invoiceItems.value[1]
		expect(extra.discount_percentage).toBe(0)
		expect(extra.amount).toBeCloseTo(2, 2)
		expectSubtotal(invoice, 12)
		expect(invoice.totalDiscount.value).toBeCloseTo(5, 2)
		expect(invoice.grandTotal.value).toBeCloseTo(7, 2)

		invoice.updateItemQuantity("DISH-A", 2, null, `#${addons("EXTRA-A")}`)
		expect(extra.quantity).toBe(2)
		expect(extra.discount_percentage).toBe(0)
		expect(extra.amount).toBeCloseTo(4, 2)
		expectSubtotal(invoice, 24)
		expect(invoice.grandTotal.value).toBeCloseTo(14, 2)
	})

	// What travels: the JSON text of the request, so keys left undefined do not count
	function sentItems() {
		const [params] = resources[UPDATE].submit.mock.calls.at(-1)
		return JSON.parse(JSON.stringify(params.data.items))
	}

	function fillForSending(invoice) {
		invoice.addItem({ ...dishWith("EXTRA-A"), korvex_line_note: "Toasted" })
		invoice.setDishExtras(invoice.invoiceItems.value[0], [EXTRA_A])
		invoice.addItem(catalog("DISH-B", 5))
	}

	function expectWire(items) {
		expect(items.map((entry) => entry.item_code)).toEqual(["DISH-A", "EXTRA-A", "DISH-B"])
		const [dish, extra, plain] = items
		expect(dish.korvex_line_note).toBe("Toasted")
		expect(dish).not.toHaveProperty("korvex_extra_of")
		expect(extra.korvex_extra_of).toBe("DISH-A")
		expect(extra).not.toHaveProperty("korvex_line_note")
		expect(extra).not.toHaveProperty("korvex_choices")
		for (const key of ["korvex_choices", "korvex_line_note", "korvex_extra_of"]) {
			expect(plain).not.toHaveProperty(key)
		}
		for (const entry of items) {
			expect(entry).not.toHaveProperty("korvex_addons")
			expect(entry).not.toHaveProperty("korvex_choices_text")
		}
	}

	it("I8: submitInvoice sends the link and the note, never korvex_addons", async () => {
		const invoice = useInvoice()
		fillForSending(invoice)
		await invoice.submitInvoice()
		expectWire(sentItems())

		// without extras the line travels as before
		const plain = useInvoice()
		plain.addItem(DISH)
		await plain.submitInvoice()
		const [item] = sentItems()
		for (const key of ["korvex_addons", "korvex_line_note", "korvex_extra_of"]) {
			expect(item).not.toHaveProperty(key)
		}
	})

	it("I9: saveDraft sends the same fields", async () => {
		const invoice = useInvoice()
		fillForSending(invoice)
		await invoice.saveDraft()
		expectWire(sentItems())
	})
})
