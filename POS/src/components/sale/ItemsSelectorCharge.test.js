// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, shallowMount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { reactive } from "vue"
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
vi.mock("@/stores/posSettings", async () => {
	const { ref } = await import("vue")
	return { usePOSSettingsStore: () => ({ kioskMode: ref(false), hideItemSearch: ref(false), shouldEnforceStockValidation: () => false }) }
})
vi.mock("@/composables/useStock", () => ({ useStock: () => ({ getStockStatus: () => ({}) }) }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showError: () => {}, showWarning: (m) => net.warnings.push(m) }) }))
vi.mock("@/utils/currency", () => ({ formatCurrency: String }))
vi.mock("@/components/common/LazyImage.vue", () => ({ default: { template: "<i/>" } }))
vi.mock("@/components/sale/WarehouseAvailabilityDialog.vue", () => ({ default: { template: "<i/>" } }))
import { useItemSearchStore } from "@/stores/itemSearch"
import ItemsSelector from "./ItemsSelector.vue"
enableAutoUnmount(afterEach)
const tr = (t, r) => (r ? t.replace(/{(\d+)}/g, (_, n) => r[n]) : t)
globalThis.__ = tr
const mk = (c, x = {}) => ({ item_code: c, item_name: `Product ${c}`, rate: 1.99, uom: "Nos", stock_uom: "Nos", item_uoms: [], item_group: "G", is_stock_item: 1, ...x })
const A = mk("A"), B = mk("B")
let store, cart, w, refuse
const later = (ms = 300) => vi.advanceTimersByTimeAsync(ms)
const type = async (c) => { await w.get("#item-search").setValue(c) }
const enter = async () => { await w.get("#item-search").trigger("keydown", { key: "Enter" }) }
const scan = async (c) => { await type(c); await enter() }
const search = async (c, found) => { await type(c); await later(); net.items.at(-1).resolve(found); await later(0) }
const tap = async (c) => { const k = w.findAll(".group.relative.bg-white").find((n) => n.text().includes(`Product ${c}`)); await k.trigger("click"); await later(50) }
const nf = async (i) => { net.barcode[i].reject(new Error("nf")); await later(0) }
const ok = async (i, item) => { net.barcode[i].resolve(item); await later(0) }
const qty = () => Object.fromEntries(cart.map((l) => [l.item_code, l.quantity]))
beforeEach(async () => {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "Date"] })
	net.barcode.length = net.items.length = net.warnings.length = 0; net.cache = {}; net.cacheAnswers = null; refuse = false
	vi.spyOn(console, "error").mockImplementation(() => {})
	setActivePinia(createPinia()); store = useItemSearchStore(); await store.setPosProfile("P1", false)
	cart = reactive([])
	w = shallowMount(ItemsSelector, { props: { cartItems: cart, currency: "USD", onItemSelected: (item) => {
		if (refuse) return
		const l = cart.find((x) => x.item_code === item.item_code); if (l) l.quantity++; else cart.push({ item_code: item.item_code, quantity: 1 })
	} }, global: { mocks: { __: tr } } })
})
afterEach(() => vi.useRealTimers())
describe("fallback", () => {
	it("C1 unknown after late text answer", async () => {
		net.cache = { A: [A] }; await scan("A"); await later(); await ok(0, A); net.items[0].resolve([A]); await later(0)
		await scan("B"); await nf(1); expect(qty()).toEqual({ A: 1 }); expect(net.warnings).toHaveLength(1); expect(net.warnings[0]).toContain("B")
	})
	it("C2 Enter before text search of B", async () => {
		await search("A", [A]); await scan("B"); await nf(0); expect(qty()).toEqual({}); expect(net.warnings).toHaveLength(1)
	})
	it("C3 one product list, box emptied", async () => {
		store.allItems = [A]; await scan("B"); await w.get("#item-search").trigger("click"); await nf(0); expect(qty()).toEqual({}); expect(net.warnings).toHaveLength(1)
	})
	it("C4 box changed to A", async () => {
		await scan("B"); await search("A", [A]); await nf(0); expect(qty()).toEqual({}); expect(net.warnings[0]).toContain("B"); expect(store.searchTerm).toBe("A")
	})
	it("C10 auto-add keeps the new text", async () => {
		await w.get('[aria-label="Enable auto-add"]').trigger("click"); await scan("B"); await type("A1"); await nf(0); expect(qty()).toEqual({}); expect(net.warnings).toHaveLength(1); expect(store.searchTerm).toBe("A1")
	})
	it("C5 digits contained", async () => {
		await search("12345", [mk("9912345")]); await enter(); await nf(0); expect(qty()).toEqual({}); expect(net.warnings).toHaveLength(1)
	})
	it("C6 leading zeros", async () => { await search("73390055493", [mk("0073390055493")]); await enter(); await nf(0); expect(qty()).toEqual({ "0073390055493": 1 }) })
	it("C7 name", async () => { await search("prod", [A]); await enter(); await nf(0); expect(qty()).toEqual({ A: 1 }); expect(store.searchTerm).toBe(""); expect(net.warnings).toEqual([]) })
	it("C8 offline", async () => { net.cache = { prod: [A] }; await type("prod"); await later(); net.items[0].reject(new Error("off")); await later(0); await enter(); await nf(0); expect(qty()).toEqual({ A: 1 }) })
	it("C9 unsettled", async () => {
		net.cache = { prod: [A] }; await type("prod"); await later(); await enter(); await nf(0); expect(qty()).toEqual({}); expect(net.warnings).toHaveLength(1); expect(store.searchTerm).toBe("prod")
		net.items[0].resolve([A]); await later(0); await enter(); await nf(1); expect(qty()).toEqual({ A: 1 })
	})
})
describe("touch", () => {
	const show = async (c, list) => { net.cache = { [c]: list }; await scan(c); await later() }
	it("T1", async () => { await show("A", [A]); await tap("A"); expect(qty()).toEqual({ A: 1 }); await ok(0, A); expect(qty()).toEqual({ A: 1 }); expect(net.warnings).toHaveLength(1); expect(net.warnings[0]).toContain("Product A"); expect(store.searchTerm).toBe("")
		await scan("A"); await ok(1, A); expect(qty()).toEqual({ A: 2 }) })
	it("T2 other product", async () => { await show("A", [A, B]); await tap("B"); await ok(0, A); expect(qty()).toEqual({ A: 1, B: 1 }); expect(net.warnings).toEqual([]) })
	it("T3 tap refused", async () => { await show("A", [A]); refuse = true; await tap("A"); refuse = false; await ok(0, A); expect(qty()).toEqual({ A: 1 }); expect(net.warnings).toEqual([]) })
	it("T4 tap before", async () => { await search("A", [A]); await tap("A"); await enter(); await ok(0, A); expect(qty()).toEqual({ A: 2 }); expect(net.warnings).toEqual([]) })
	it("T5 two codes one tap", async () => { await show("A", [A]); await type("A2"); net.cache = { A2: [A] }; await enter(); await later(); await tap("A"); await ok(0, A); await ok(1, A); expect(qty()).toEqual({ A: 2 }); expect(net.warnings).toHaveLength(1) })
	it("T6 badge", async () => { await show("A", [A]); const b = w.get('[title="Check availability in other warehouses"]'); await b.trigger("pointerdown"); await b.trigger("pointerup"); await later(50); await ok(0, A); expect(qty()).toEqual({ A: 1 }); expect(net.warnings).toHaveLength(1) })
	it("T6b long press", async () => { await show("A", [A]); const b = w.get('[title="Check availability in other warehouses"]'); await b.trigger("pointerdown"); await later(600); await b.trigger("pointerup"); await ok(0, A); expect(qty()).toEqual({ A: 1 }); expect(net.warnings).toEqual([]) })
	it("T7 fallback", async () => { await show("A", [A]); net.items[0].resolve([A]); await later(0); await tap("A"); await nf(0); expect(qty()).toEqual({ A: 1 }); expect(net.warnings).toHaveLength(1) })
})
