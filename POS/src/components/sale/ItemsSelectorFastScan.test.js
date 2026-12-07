// @vitest-environment jsdom
import { enableAutoUnmount, shallowMount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick, reactive, ref } from "vue"
const net = vi.hoisted(() => ({ barcode: [], items: [], cache: {}, warnings: [] }))
vi.mock("@/utils/apiWrapper", () => ({
	call: (method, args) => method === "pos_next.api.items.get_items" && args?.search_term
		? new Promise((resolve, reject) => net.items.push({ term: args.search_term, resolve, reject }))
		: Promise.resolve({}),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false }))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: {
		searchCachedItems: (term) => Promise.resolve(net.cache[term] || []),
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
import { offlineWorker } from "@/utils/offline/workerClient"
import { createScanQueue } from "@/utils/scanQueue"
import ItemsSelector from "./ItemsSelector.vue"
enableAutoUnmount(afterEach)
const tr = (t, r) => (r ? t.replace(/{(\d+)}/g, (_, n) => r[n]) : t)
globalThis.__ = tr
const mk = (c, x = {}) => ({ item_code: c, item_name: `Product ${c}`, rate: 1.99, uom: "Nos", stock_uom: "Nos", item_uoms: [], item_group: "G", is_stock_item: 1, ...x })
const CODES = ["1001", "1002", "1003", "1004", "1005"]
const UNKNOWN = "999999999994"
let store, cart, w, queue
const later = (ms = 300) => vi.advanceTimersByTimeAsync(ms)
const input = () => w.get("#item-search").element
// What the scanner does: every character is a keydown, the text grows in the box, an input event; no await between them.
const typeChars = (code) => {
	const el = input()
	for (const ch of code) {
		el.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true }))
		el.value += ch
		el.dispatchEvent(new Event("input", { bubbles: true }))
	}
}
const pressEnter = () => input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
const scan = (code) => { typeChars(code); pressEnter() }
const tap = async (c) => { const k = w.findAll(".group.relative.bg-white").find((n) => n.text().includes(`Product ${c}`)); await k.trigger("click"); await later(50) }
const nf = async (i) => { net.barcode[i].reject(new Error("nf")); await later(0) }
const ok = async (i, item) => { net.barcode[i].resolve(item); await later(0) }
const qty = () => Object.fromEntries(cart.map((l) => [l.item_code, l.quantity]))
const alertBox = () => w.find('[role="alert"]')
const addLine = (item) => {
	const l = cart.find((x) => x.item_code === item.item_code)
	if (l) l.quantity++; else cart.push({ item_code: item.item_code, quantity: 1 })
}
beforeEach(async () => {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "Date"] })
	net.barcode.length = net.items.length = net.warnings.length = 0; net.cache = {}
	vi.spyOn(console, "error").mockImplementation(() => {})
	setActivePinia(createPinia()); store = useItemSearchStore(); await store.setPosProfile("P1", false)
	cart = reactive([])
	const blocked = ref(false)
	queue = createScanQueue({
		search: (code) => store.searchByBarcode(code),
		searchCache: (code) => offlineWorker.searchCachedItems(code, 500),
		add: (item) => addLine(item),
		quantity: (code) => cart.reduce((sum, l) => (l.item_code === code ? sum + l.quantity : sum), 0),
		isBlocked: () => blocked.value,
	})
	w = shallowMount(ItemsSelector, { props: { cartItems: cart, currency: "USD", scanQueue: queue, onItemSelected: addLine }, global: { mocks: { __: tr } } })
})
afterEach(() => vi.useRealTimers())
describe("back-to-back scans", () => {
	it("F1 five codes without pause, auto-add off", async () => {
		CODES.forEach((c) => { scan(c); expect(input().value).toBe("") })
		await later(0)
		expect(net.barcode.map((b) => b.code)).toEqual([CODES[0]])
		for (let i = 0; i < CODES.length; i++) await ok(i, mk(CODES[i]))
		expect(cart.map((l) => l.item_code)).toEqual(CODES)
		expect(qty()).toEqual({ 1001: 1, 1002: 1, 1003: 1, 1004: 1, 1005: 1 })
		expect(queue.pending).toBe(0)
		expect(alertBox().exists()).toBe(false)
	})
	it("F2 five codes without pause, auto-add on", async () => {
		await w.get('[aria-label="Enable auto-add"]').trigger("click")
		CODES.forEach((c) => { scan(c); expect(input().value).toBe("") })
		await later(0)
		for (let i = 0; i < CODES.length; i++) await ok(i, mk(CODES[i]))
		expect(cart.map((l) => l.item_code)).toEqual(CODES)
		expect(queue.pending).toBe(0)
		expect(alertBox().exists()).toBe(false)
	})
	it("F3 the same code scanned twice enters twice", async () => {
		scan("1001"); scan("1001"); await later(0)
		await ok(0, mk("1001")); await ok(1, mk("1001"))
		expect(qty()).toEqual({ 1001: 2 })
	})
	it("F4 one scan that sends two Enter enters once", async () => {
		typeChars("1001"); pressEnter(); pressEnter(); await later(0)
		expect(net.barcode).toHaveLength(1)
		await ok(0, mk("1001"))
		expect(qty()).toEqual({ 1001: 1 })
	})
	it("F5 an unknown code between two good ones, auto-add off", async () => {
		scan("1001"); scan(UNKNOWN); scan("1002"); await later(0)
		await ok(0, mk("1001")); await nf(1); await ok(2, mk("1002"))
		expect(qty()).toEqual({ 1001: 1, 1002: 1 })
		await nextTick()
		expect(alertBox().exists()).toBe(true)
		expect(alertBox().text()).toContain(UNKNOWN)
		await later(10000)
		expect(alertBox().text()).toContain(UNKNOWN)
		await alertBox().get("button").trigger("click")
		expect(alertBox().exists()).toBe(false)
		expect(net.warnings).toEqual([])
	})
	it("F6 an unknown code between two good ones, auto-add on", async () => {
		await w.get('[aria-label="Enable auto-add"]').trigger("click")
		scan("1001"); scan(UNKNOWN); scan("1002"); await later(0)
		await ok(0, mk("1001")); await nf(1); await ok(2, mk("1002"))
		expect(qty()).toEqual({ 1001: 1, 1002: 1 })
		await nextTick()
		expect(alertBox().exists()).toBe(true)
		expect(alertBox().text()).toContain(UNKNOWN)
		await later(10000)
		expect(alertBox().text()).toContain(UNKNOWN)
		await alertBox().get("button").trigger("click")
		expect(alertBox().exists()).toBe(false)
		expect(net.warnings).toEqual([])
	})
	it("F7 an answer in the middle of the next code does not erase what is typed", async () => {
		scan("1001"); typeChars("10"); await later(0)
		await ok(0, mk("1001"))
		expect(qty()).toEqual({ 1001: 1 })
		expect(input().value).toBe("10")
		expect(store.searchTerm).toBe("10")
		typeChars("02"); pressEnter(); await later(0)
		expect(net.barcode.map((b) => b.code)).toEqual(["1001", "1002"])
		await ok(1, mk("1002"))
		expect(qty()).toEqual({ 1001: 1, 1002: 1 })
	})
	it("F8 a touch while the code is in the queue cancels one scan, the next scan adds", async () => {
		scan("1001"); await later(0)
		store.allItems = [mk("1001")]; await later(50)
		await tap("1001")
		expect(qty()).toEqual({ 1001: 1 })
		await ok(0, mk("1001"))
		expect(qty()).toEqual({ 1001: 1 })
		await nextTick()
		expect(alertBox().text()).toContain("Product 1001 was already added by touch. The scan did not add it again.")
		scan("1001"); await later(0)
		await ok(1, mk("1001"))
		expect(qty()).toEqual({ 1001: 2 })
	})
	it("F9 auto-add without Enter: after 500 ms one unit enters, the box is empty and a later Enter does nothing", async () => {
		await w.get('[aria-label="Enable auto-add"]').trigger("click")
		typeChars("1001")
		await later(499)
		expect(net.barcode).toHaveLength(0)
		await later(1)
		expect(net.barcode.map((b) => b.code)).toEqual(["1001"])
		expect(input().value).toBe("")
		pressEnter(); await later(0)
		expect(net.barcode).toHaveLength(1)
		await ok(0, mk("1001"))
		expect(qty()).toEqual({ 1001: 1 })
	})
	it("F10 digits that are only contained in another code give a notice", async () => {
		net.cache = { 12345: [mk("9912345")] }
		scan("12345"); await later(0); await nf(0)
		expect(qty()).toEqual({})
		await nextTick()
		expect(alertBox().exists()).toBe(true)
		expect(alertBox().text()).toContain("12345")
	})
	it("F11 leading zeros still enter through the cache", async () => {
		net.cache = { 73390055493: [mk("0073390055493")] }
		scan("73390055493"); await later(0); await nf(0)
		expect(qty()).toEqual({ "0073390055493": 1 })
	})
	it("F12 a name plus Enter does not use the queue and the text stays until the answer", async () => {
		typeChars("prod"); pressEnter(); await later(0)
		expect(queue.pending).toBe(0)
		expect(net.barcode.map((b) => b.code)).toEqual(["prod"])
		expect(input().value).toBe("prod")
		expect(store.searchTerm).toBe("prod")
		await ok(0, mk("A"))
		expect(qty()).toEqual({ A: 1 })
		expect(store.searchTerm).toBe("")
	})
})
