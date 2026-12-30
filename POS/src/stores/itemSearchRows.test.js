import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Spec 095 (S095.3): a cart change only builds new rows for the items whose stock changed.
const net = vi.hoisted(() => ({ rows: [] }))
vi.mock("@/utils/apiWrapper", () => ({ call: async () => net.rows }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false }))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		searchCachedItems: async () => [],
		cacheItems: async () => {},
	},
}))
vi.mock("@/utils/performanceConfig", () => ({ performanceConfig: { get: () => 50 } }))
vi.mock("frappe-ui", () => ({ createResource: () => ({ submit: async () => null, reload: () => {} }) }))
vi.mock("@/composables/useRealtimePosProfile", () => ({
	useRealtimePosProfile: () => ({ onPosProfileUpdate: () => () => {} }),
}))

import { useItemSearchStore } from "./itemSearch"

const item = (code, group, qty, price = 1) => ({
	item_code: code,
	item_name: `Test ${code}`,
	item_group: group,
	actual_qty: qty,
	price_list_rate: price,
})

const codes = (rows) => rows.map((row) => row.item_code)
const stock = (rows) => rows.map((row) => [row.item_code, row.actual_qty, row.stock_qty, row.original_stock])
const byCode = (rows, code) => rows.find((row) => row.item_code === code)

describe("itemSearch filteredItems rows", () => {
	let store

	beforeEach(() => {
		setActivePinia(createPinia())
		net.rows = []
		store = useItemSearchStore()
		// The real way in: it also registers the server stock
		store.stockStore.init([item("A", "Group A", 10), item("B", "Group A", 5), item("C", "Group B", 8)])
		store.allItems = [item("A", "Group A", 10), item("B", "Group A", 5), item("C", "Group B", 8)]
	})

	it("R1: a cart change keeps the row of the items it does not touch", () => {
		const before = store.filteredItems

		store.setCartItems([{ item_code: "B", quantity: 2 }])
		const after = store.filteredItems

		expect(after).not.toBe(before)
		expect(byCode(after, "A")).toBe(byCode(before, "A"))
		expect(byCode(after, "C")).toBe(byCode(before, "C"))
		expect(byCode(after, "B")).not.toBe(byCode(before, "B"))
		expect(stock(after)).toEqual([
			["A", 10, 10, 10],
			["B", 3, 3, 5],
			["C", 8, 8, 8],
		])

		store.setCartItems([])
		expect(byCode(store.filteredItems, "B").actual_qty).toBe(5)
		expect(byCode(store.filteredItems, "A")).toBe(byCode(before, "A"))
	})

	it("R2: a replaced item shows its new row at once, and a new item joins the list", async () => {
		expect(byCode(store.filteredItems, "A").price_list_rate).toBe(1)

		net.rows = [item("A", "Group A", 10, 2.5)]
		await store.addFreshItem("A")
		expect(byCode(store.filteredItems, "A").price_list_rate).toBe(2.5)

		net.rows = [item("D", "Group B", 4)]
		await store.addFreshItem("D")
		expect(codes(store.filteredItems)).toEqual(["A", "B", "C", "D"])
		expect(byCode(store.filteredItems, "D").actual_qty).toBe(4)
	})

	it("R3: server stock, search and group changes show the right rows and stock", () => {
		store.setCartItems([{ item_code: "A", quantity: 1 }])
		expect(byCode(store.filteredItems, "A").actual_qty).toBe(9)

		store.applyStockUpdates([{ item_code: "A", actual_qty: 20 }])
		expect(stock(store.filteredItems)[0]).toEqual(["A", 19, 19, 20])

		store.searchResults = [item("B", "Group A", 5)]
		store.searchTerm = "test b"
		expect(stock(store.filteredItems)).toEqual([["B", 5, 5, 5]])

		store.searchTerm = ""
		store.setSelectedItemGroup("Group B")
		expect(stock(store.filteredItems)).toEqual([["C", 8, 8, 8]])

		store.setSelectedItemGroup(null)
		expect(stock(store.filteredItems)).toEqual([
			["A", 19, 19, 20],
			["B", 5, 5, 5],
			["C", 8, 8, 8],
		])
	})

	it("R4: sorting by quantity still follows the cart", () => {
		store.setSortFilter("quantity")
		expect(codes(store.filteredItems)).toEqual(["B", "C", "A"])

		store.setCartItems([{ item_code: "A", quantity: 9 }])
		expect(codes(store.filteredItems)).toEqual(["A", "B", "C"])

		store.setCartItems([])
		expect(codes(store.filteredItems)).toEqual(["B", "C", "A"])

		store.clearSortFilter()
		expect(codes(store.filteredItems)).toEqual(["A", "B", "C"])
	})
})
