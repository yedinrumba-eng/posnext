import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 085b. The real cart store: after every route, which extras are left, under which dish,
// with which quantity, and the total on screen against the sum of the lines.
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({
		submit: vi.fn(async () => ({})),
		reload: vi.fn(),
		data: null,
		error: null,
	}),
}))
vi.mock("@/utils/offline", () => ({
	isOffline: () => false,
	getSetting: vi.fn(async () => null),
	setSetting: vi.fn(async () => undefined),
}))
vi.mock("@/stores/serialNumber", () => ({
	useSerialNumberStore: () => ({ returnSerials: vi.fn() }),
}))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}))
vi.mock("@/stores/posOffers", () => ({
	usePOSOffersStore: () => ({
		hasFetched: false,
		ensureOffersFetched: async () => {},
		updateCartSnapshot: () => {},
		checkOfferEligibility: () => ({ eligible: true }),
		allEligibleOffers: [],
		autoEligibleOffers: [],
	}),
}))

import { lineKey } from "@/utils/itemOptions"
import { usePOSCartStore } from "./posCart"

const catalog = (item_code, rate, uom = "Nos") => ({
	item_code,
	item_name: item_code,
	rate,
	price_list_rate: rate,
	uom,
	stock_uom: "Nos",
	item_uoms: [],
})
const DISH = catalog("DISH-A", 10)
const EXTRA_A = catalog("EXTRA-A", 2)
const EXTRA_B = catalog("EXTRA-B", 1.5)

const addons = (...codes) => JSON.stringify({ x: codes, d: [], n: "" })
const marked = (...codes) => (codes.length ? { korvex_addons: addons(...codes) } : {})
const dishWith = (codes, dish = DISH) => ({ ...dish, ...marked(...codes) })
const keyOf = (...codes) => lineKey(marked(...codes))

const shape = (cart) =>
	cart.invoiceItems.map((line) => [line.item_code, line.quantity, line.korvex_extra_of ?? null])

function expectTotals(cart, expected) {
	const sum = cart.invoiceItems.reduce(
		(total, line) => total + line.quantity * line.price_list_rate,
		0,
	)
	expect(sum).toBeCloseTo(expected, 2)
	expect(cart.subtotal).toBeCloseTo(sum, 2)
	expect(cart.grandTotal).toBeCloseTo(sum, 2)
}

// Two blocks of the same dish: first with EXTRA-A, then with EXTRA-B
function twoDishes() {
	const cart = usePOSCartStore()
	cart.addDish(dishWith(["EXTRA-A"]), [EXTRA_A])
	cart.addDish(dishWith(["EXTRA-B"]), [EXTRA_B])
	return cart
}

beforeEach(() => {
	vi.useFakeTimers()
	globalThis.__ = (text) => text
	setActivePinia(createPinia())
})

afterEach(() => {
	vi.useRealTimers()
})

describe("cart store: the block of a dish", () => {
	it("P1: addDish, a new dish and the same dish again", () => {
		const cart = usePOSCartStore()
		cart.addDish(dishWith(["EXTRA-A"]), [EXTRA_A])
		expect(shape(cart)).toEqual([
			["DISH-A", 1, null],
			["EXTRA-A", 1, "DISH-A"],
		])
		expectTotals(cart, 12)

		cart.addDish(dishWith(["EXTRA-A"]), [EXTRA_A])
		expect(shape(cart)).toEqual([
			["DISH-A", 2, null],
			["EXTRA-A", 2, "DISH-A"],
		])
		expectTotals(cart, 24)
	})

	it("P2: a change into a twin that is after the line", () => {
		const cart = twoDishes()
		cart.changeItemChoices("DISH-A", "Nos", keyOf("EXTRA-A"), marked("EXTRA-B"), [EXTRA_B])
		expect(shape(cart)).toEqual([
			["DISH-A", 2, null],
			["EXTRA-B", 2, "DISH-A"],
		])
		expectTotals(cart, 23)
	})

	it("P3: a change into a twin that is before the line", () => {
		const cart = twoDishes()
		cart.changeItemChoices("DISH-A", "Nos", keyOf("EXTRA-B"), marked("EXTRA-A"), [EXTRA_A])
		expect(shape(cart)).toEqual([
			["DISH-A", 2, null],
			["EXTRA-A", 2, "DISH-A"],
		])
		expectTotals(cart, 24)
	})

	it("P4: taking every extra out into a plain twin, and the other way", () => {
		const cart = usePOSCartStore()
		cart.addDish(dishWith(["EXTRA-A"]), [EXTRA_A])
		cart.addDish(DISH, [])
		cart.changeItemChoices("DISH-A", "Nos", keyOf("EXTRA-A"), {}, [])
		expect(shape(cart)).toEqual([["DISH-A", 2, null]])
		expectTotals(cart, 20)

		cart.clearCart()
		cart.addDish(DISH, [])
		cart.addDish(dishWith(["EXTRA-A"]), [EXTRA_A])
		cart.changeItemChoices("DISH-A", "Nos", "", marked("EXTRA-A"), [EXTRA_A])
		expect(shape(cart)).toEqual([
			["DISH-A", 2, null],
			["EXTRA-A", 2, "DISH-A"],
		])
		expectTotals(cart, 24)
	})

	it("P5: updateItemDetails with a new quantity moves the extras of that dish only", async () => {
		const cart = twoDishes()
		await cart.updateItemDetails("DISH-A", { quantity: 3 }, "Nos", keyOf("EXTRA-A"))
		expect(shape(cart)).toEqual([
			["DISH-A", 3, null],
			["EXTRA-A", 3, "DISH-A"],
			["DISH-A", 1, null],
			["EXTRA-B", 1, "DISH-A"],
		])
		expectTotals(cart, 47.5)
	})

	it("P6: changeItemUOM into a line that has the unit leaves one block", async () => {
		const cart = usePOSCartStore()
		cart.addDish(dishWith(["EXTRA-A"]), [EXTRA_A])
		cart.addDish(dishWith(["EXTRA-A"], catalog("DISH-A", 50, "Box")), [EXTRA_A])
		expect(shape(cart)).toHaveLength(4)

		await cart.changeItemUOM("DISH-A", "Box", "Nos", keyOf("EXTRA-A"))
		expect(shape(cart)).toEqual([
			["DISH-A", 2, null],
			["EXTRA-A", 2, "DISH-A"],
		])
		expect(cart.invoiceItems[0].uom).toBe("Box")
		expectTotals(cart, 104)
	})

	it("P7: changeItemUOM without a twin keeps the block and reprices the dish", async () => {
		const cart = twoDishes()
		cart.getItemDetailsResource.submit = vi.fn(async () => ({ price_list_rate: 50 }))
		await cart.changeItemUOM("DISH-A", "Box", "Nos", keyOf("EXTRA-A"))
		expect(shape(cart)).toEqual([
			["DISH-A", 1, null],
			["EXTRA-A", 1, "DISH-A"],
			["DISH-A", 1, null],
			["EXTRA-B", 1, "DISH-A"],
		])
		expectTotals(cart, 63.5)
	})

	it("P8: removing a dish takes its extras and leaves the other block", () => {
		const cart = twoDishes()
		cart.removeItem("DISH-A", "Nos", keyOf("EXTRA-A"))
		expect(shape(cart)).toEqual([
			["DISH-A", 1, null],
			["EXTRA-B", 1, "DISH-A"],
		])
		expectTotals(cart, 11.5)
	})
})
