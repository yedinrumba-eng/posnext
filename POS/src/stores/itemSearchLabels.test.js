import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
const net = vi.hoisted(() => ({ items: [], cache: {}, cached: [], cacheThrows: false, stock: new Map() }))
vi.mock("@/utils/apiWrapper", () => ({
	call: (method, args) => method === "pos_next.api.items.get_items" && args?.search_term
		? new Promise((resolve, reject) => net.items.push({ term: args.search_term, resolve, reject }))
		: Promise.resolve({}),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false }))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		searchCachedItems: (term) => net.cacheThrows
			? Promise.reject(new Error("cache"))
			: Promise.resolve(net.cache[term] || []),
		cacheItems: async (items) => { net.cached.push(items) },
	},
}))
vi.mock("@/utils/performanceConfig", () => ({ performanceConfig: { get: (key) => (key === "searchDebounce" ? 300 : 50) } }))
vi.mock("frappe-ui", () => ({
	createResource: () => ({ submit: () => Promise.resolve(null), reload: () => {} }),
}))
vi.mock("@/stores/stock", () => ({ useStockStore: () => ({ init() {}, reserve() {}, update() {}, refresh() {}, getDisplayStock: () => 5, server: net.stock }) }))
vi.mock("@/composables/useRealtimePosProfile", () => ({ useRealtimePosProfile: () => ({ onPosProfileUpdate: () => () => {} }) }))
import { useItemSearchStore } from "./itemSearch"

// Spec 084. The search also finds the dishes by the name they have in the language of the register.
const DICTIONARY = { "Plato A:POS Item": "Dish A", "Plato B:POS Item": "Dish B" }
const makeItems = () => [
	{ item_code: "P1", item_name: "Plato A", item_group: "Group A", actual_qty: 9 },
	{ item_code: "P2", item_name: "Plato B", item_group: "Group A", actual_qty: 7 },
	{ item_code: "P3", item_name: "Plato C", item_group: "Group A", actual_qty: 3 },
]
const S1 = { item_code: "S1", item_name: "Other S1" }
const codes = (s) => s.searchResults.map((i) => i.item_code)
let store
const debounce = () => vi.advanceTimersByTimeAsync(300)
const flush = () => vi.advanceTimersByTimeAsync(0)

// Types the term, lets the cache answer, and gives the server answer
async function search(term, serverList) {
	net.items.length = 0
	store.setSearchTerm(term)
	await debounce()
	net.items[0].resolve(serverList)
	await flush()
	return codes(store)
}

beforeEach(() => {
	vi.useFakeTimers()
	net.items.length = 0
	net.cache = {}
	net.cached = []
	net.cacheThrows = false
	net.stock = new Map()
	globalThis.translatedMessages = DICTIONARY
	setActivePinia(createPinia())
	store = useItemSearchStore()
	store.allItems = makeItems()
	vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
	vi.useRealTimers()
	delete globalThis.translatedMessages
})

describe("itemSearch with names in the register language", () => {
	it("Q1: a dish that neither the cache nor the server has still comes out", async () => {
		expect(await search("dish a", [])).toEqual(["P1"])
	})

	it("Q2: it goes first, never repeated, and the cache only receives what the server gave", async () => {
		// the cache already has P1 under its stored name, plus one more
		net.cache = { "dish a": [{ item_code: "C1", item_name: "Cached C1" }, { item_code: "P1", item_name: "Plato A" }] }
		store.setSearchTerm("dish a")
		await debounce()
		expect([...codes(store)].sort()).toEqual(["C1", "P1"])

		net.items[0].resolve([S1])
		await flush()
		expect(codes(store)).toEqual(["P1", "S1"])
		expect(net.cached.map((list) => list.map((i) => i.item_code))).toEqual([["S1"]])
	})

	it("Q3: when the server fails it still comes out, from the fallback with or without a working cache", async () => {
		store.setSearchTerm("dish a")
		await debounce()
		net.items[0].reject(new Error("server"))
		await flush()
		expect(codes(store)).toEqual(["P1"])

		// the cache fails too: the last fallback also carries it
		net.cacheThrows = true
		store.clearSearch()
		store.setSearchTerm("dish a")
		await debounce()
		await flush()
		expect(codes(store)).toEqual(["P1"])
	})

	it("Q4: without a dictionary, or with an empty one, the results are the ones of today", async () => {
		delete globalThis.translatedMessages
		expect(await search("dish a", [S1])).toEqual(["S1"])
		expect(await search("dish a", [])).toEqual([])

		globalThis.translatedMessages = {}
		expect(await search("dish a", [S1])).toEqual(["S1"])
		expect(await search("dish a", [])).toEqual([])
	})

	it("Q5: the copy keeps the stored name and carries the live stock without touching the original", async () => {
		net.stock.set("P1", { qty: 4 })
		const original = store.allItems[0]
		expect(await search("dish", [])).toEqual(["P1", "P2"])
		const [first, second] = store.searchResults
		expect(first).not.toBe(original)
		expect(first.item_name).toBe("Plato A")
		expect(first.item_group).toBe("Group A")
		expect(first.actual_qty).toBe(4)
		// no live row for it: it keeps what it had
		expect(second.item_name).toBe("Plato B")
		expect(second.actual_qty).toBe(7)
		expect(original.actual_qty).toBe(9)
	})
})
