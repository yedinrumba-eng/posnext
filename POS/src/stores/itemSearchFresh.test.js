import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Spec 086b: a product just priced at the register never stays on screen with its old price.
const net = vi.hoisted(() => ({ rows: [], cached: [] }))
vi.mock("@/utils/apiWrapper", () => ({ call: async () => net.rows }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false }))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		searchCachedItems: async () => [],
		cacheItems: async (items) => {
			net.cached.push(...items)
		},
	},
}))
vi.mock("@/utils/performanceConfig", () => ({ performanceConfig: { get: () => 50 } }))
vi.mock("frappe-ui", () => ({ createResource: () => ({ submit: async () => null, reload: () => {} }) }))
vi.mock("@/stores/stock", () => ({
	useStockStore: () => ({ init() {}, reserve() {}, update() {}, refresh() {}, getDisplayStock: () => 5, server: new Map() }),
}))
vi.mock("@/composables/useRealtimePosProfile", () => ({
	useRealtimePosProfile: () => ({ onPosProfileUpdate: () => () => {} }),
}))

import { useItemSearchStore } from "./itemSearch"

const row = (price) => ({ item_code: "A", item_name: "A", price_list_rate: price })
const prices = (items) => items.map((item) => item.price_list_rate)

describe("itemSearch addFreshItem", () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		net.rows = []
		net.cached = []
	})

	it("replaces the row that is already listed and always updates the offline copy", async () => {
		const store = useItemSearchStore()
		store.allItems = [row(0)]
		store.searchResults = [row(0)]
		expect(prices(store.filteredItems)).toEqual([0])
		net.rows = [row(2.5)]
		await store.addFreshItem("A")
		expect(prices(store.allItems)).toEqual([2.5])
		expect(prices(store.filteredItems)).toEqual([2.5])
		store.searchTerm = "a"
		expect(prices(store.filteredItems)).toEqual([2.5])
		expect(prices(net.cached)).toEqual([2.5])
	})
})
