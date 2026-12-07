import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
const net = vi.hoisted(() => ({ barcode: [], items: [], cache: {}, cacheAnswers: null, warnings: [] }))
vi.mock("@/utils/apiWrapper", () => ({
	call: (method, args) => method === "pos_next.api.items.get_items" && args?.search_term
		? new Promise((resolve, reject) => net.items.push({ term: args.search_term, resolve, reject }))
		: Promise.resolve({}),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false }))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		searchCachedItems: (term) => net.cacheAnswers
			? new Promise((resolve) => net.cacheAnswers.push({ term, resolve }))
			: Promise.resolve(net.cache[term] || []),
		cacheItems: async () => {},
	},
}))
vi.mock("@/utils/performanceConfig", () => ({ performanceConfig: { get: (key) => (key === "searchDebounce" ? 300 : 50) } }))
vi.mock("frappe-ui", () => ({
	createResource: (options) => ({
		submit: (params) => options.url.endsWith("search_by_barcode")
			? new Promise((resolve, reject) => net.barcode.push({ code: params.barcode, resolve, reject }))
			: Promise.resolve(null),
		reload: () => {},
	}),
}))
vi.mock("@/stores/stock", () => ({ useStockStore: () => ({ init() {}, reserve() {}, update() {}, refresh() {}, getDisplayStock: () => 5, server: new Map() }) }))
vi.mock("@/composables/useRealtimePosProfile", () => ({ useRealtimePosProfile: () => ({ onPosProfileUpdate: () => () => {} }) }))
import { useItemSearchStore } from "./itemSearch"
const A = { item_code: "A", item_name: "A" }, B = { item_code: "B", item_name: "B" }
const codes = (s) => s.searchResults.map((i) => i.item_code)
let store
const debounce = () => vi.advanceTimersByTimeAsync(300)
const flush = () => vi.advanceTimersByTimeAsync(0)
beforeEach(() => {
	vi.useFakeTimers(); net.items.length = 0; net.cache = {}; net.cacheAnswers = null
	setActivePinia(createPinia()); store = useItemSearchStore(); vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => vi.useRealTimers())
describe("itemSearch", () => {
	it("late server answer after clearSearch is dropped", async () => {
		store.setSearchTerm("A"); await debounce(); store.clearSearch(); net.items[0].resolve([A]); await flush()
		expect(codes(store)).toEqual([])
	})
	it("late cache answer after clearSearch is dropped", async () => {
		net.cacheAnswers = []; store.setSearchTerm("A"); await debounce(); store.clearSearch(); net.cacheAnswers[0].resolve([A]); await flush()
		expect(codes(store)).toEqual([]); expect(net.items).toHaveLength(0)
	})
	it("late cache fallback after a server error is dropped", async () => {
		net.cacheAnswers = []; store.setSearchTerm("A"); await debounce(); net.cacheAnswers[0].resolve([]); await flush(); net.items[0].reject(new Error("x")); await flush()
		store.clearSearch(); net.cacheAnswers[1].resolve([A]); await flush()
		expect(codes(store)).toEqual([])
	})
	it("late answer for A does not replace B", async () => {
		store.setSearchTerm("A"); await debounce(); store.setSearchTerm("B"); await debounce()
		net.items[0].resolve([A]); await flush(); expect(codes(store)).toEqual([]); expect(store.searching).toBe(true)
		net.items[1].resolve([B]); await flush(); expect(codes(store)).toEqual(["B"]); expect(store.searching).toBe(false)
	})
	it("emptying the box cancels pending search", async () => {
		store.setSearchTerm("A"); store.setSearchTerm(""); await debounce(); await flush(); expect(net.items).toHaveLength(0)
	})
	it("server error for B does not leave A", async () => {
		store.setSearchTerm("A"); await debounce(); net.items[0].resolve([A]); await flush()
		net.cache = { B: [] }; store.setSearchTerm("B"); await debounce(); net.items[1].reject(new Error("x")); await flush()
		expect(codes(store)).toEqual([])
	})
	it("settled term", async () => {
		net.cache = { " A ": [A], A: [A] }; store.setSearchTerm(" A "); expect(store.searchSettledTerm).toBe(null); await debounce(); expect(codes(store)).toEqual(["A"]); expect(store.searchSettledTerm).toBe(null)
		net.items[0].resolve([A]); await flush(); expect(store.searchSettledTerm).toBe("A")
		store.setSearchTerm("B"); expect(store.searchSettledTerm).toBe(null); await debounce(); net.items[1].reject(new Error("off")); await flush(); expect(store.searchSettledTerm).toBe("B")
		store.clearSearch(); expect(store.searchSettledTerm).toBe(null)
	})
	it("changing group restarts the search: late answer of the old group dropped", async () => {
		store.setSearchTerm("A"); await debounce(); store.setSelectedItemGroup("G"); net.items[0].resolve([A]); await flush(); expect(codes(store)).toEqual([])
	})
})
