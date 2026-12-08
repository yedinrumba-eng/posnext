// @vitest-environment jsdom
import { enableAutoUnmount, shallowMount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { reactive, ref } from "vue"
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
// Spec 073h: scans enter without the focus on the search box. Events are real KeyboardEvents on elements inside document.body.
const mk = (c, x = {}) => ({ item_code: c, item_name: `Product ${c}`, rate: 1.99, uom: "Nos", stock_uom: "Nos", item_uoms: [], item_group: "G", is_stock_item: 1, ...x })
const CODES = ["1001", "1002", "1003", "1004", "1005"]
let store, cart, w, queue, button, outside
const later = (ms = 300) => vi.advanceTimersByTimeAsync(ms)
const input = () => w.get("#item-search").element
const key = (target, k) => {
	const event = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })
	target.dispatchEvent(event)
	return event
}
// What the scanner does: every character is a keydown on the focused element; in the search box the text grows too.
const typeChars = (target, code) => {
	for (const ch of code) {
		key(target, ch)
		if (target === input()) {
			target.value += ch
			target.dispatchEvent(new Event("input", { bubbles: true }))
		}
	}
}
const scanOn = (target, code) => { typeChars(target, code); return key(target, "Enter") }
const tap = async (c) => { const k = w.findAll(".group.relative.bg-white").find((n) => n.text().includes(`Product ${c}`)); await k.trigger("click"); await later(50) }
const ok = async (i, item) => { net.barcode[i].resolve(item); await later(0) }
const qty = () => Object.fromEntries(cart.map((l) => [l.item_code, l.quantity]))
const addLine = (item) => {
	const l = cart.find((x) => x.item_code === item.item_code)
	if (l) l.quantity++; else cart.push({ item_code: item.item_code, quantity: 1 })
}
const build = (scanQueue) => shallowMount(ItemsSelector, { attachTo: document.body, props: { cartItems: cart, currency: "USD", scanQueue, onItemSelected: addLine }, global: { mocks: { __: tr } } })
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
	w = build(queue)
	button = document.createElement("button"); document.body.appendChild(button)
	outside = document.createElement("input"); document.body.appendChild(outside)
})
afterEach(() => { vi.useRealTimers(); button.remove(); outside.remove(); document.querySelectorAll(".fixed.inset-0").forEach((n) => n.remove()) })
describe("scans without the focus on the search box", () => {
	it("S1 focus on body, five codes in a row", async () => {
		CODES.forEach((c) => { const enter = scanOn(document.body, c); expect(enter.defaultPrevented).toBe(true) })
		await later(0)
		expect(net.barcode.map((b) => b.code)).toEqual([CODES[0]])
		for (let i = 0; i < CODES.length; i++) await ok(i, mk(CODES[i]))
		expect(cart.map((l) => l.item_code)).toEqual(CODES)
		expect(qty()).toEqual({ 1001: 1, 1002: 1, 1003: 1, 1004: 1, 1005: 1 })
		expect(queue.notices).toEqual([])
	})
	it("S2 a touched product and then five codes: all six are in the cart", async () => {
		store.allItems = [mk("2000")]; await later(50)
		await tap("2000")
		CODES.forEach((c) => scanOn(document.body, c))
		await later(0)
		for (let i = 0; i < CODES.length; i++) await ok(i, mk(CODES[i]))
		expect(qty()).toEqual({ 2000: 1, 1001: 1, 1002: 1, 1003: 1, 1004: 1, 1005: 1 })
	})
	it("S3 focus on a button: the code enters once and the button never sees the Enter", async () => {
		const onButton = vi.fn()
		button.addEventListener("keydown", onButton)
		const enter = scanOn(button, "1001")
		expect(enter.defaultPrevented).toBe(true)
		expect(onButton.mock.calls.filter(([event]) => event.key === "Enter")).toHaveLength(0)
		await later(0)
		await ok(0, mk("1001"))
		expect(qty()).toEqual({ 1001: 1 })
		expect(net.barcode).toHaveLength(1)
	})
	it("S4 from the search box to a button with auto-add: one code, and still one after 600 ms", async () => {
		await w.get('[aria-label="Enable auto-add"]').trigger("click")
		typeChars(input(), "10")
		typeChars(button, "01")
		expect(input().value).toBe("")
		key(button, "Enter")
		await later(0)
		expect(net.barcode.map((b) => b.code)).toEqual(["1001"])
		await later(600)
		expect(net.barcode.map((b) => b.code)).toEqual(["1001"])
		await ok(0, mk("1001"))
		expect(qty()).toEqual({ 1001: 1 })
	})
	it("S5 from a button to the search box: the whole code enters once", async () => {
		typeChars(button, "10")
		typeChars(input(), "01")
		const enter = key(input(), "Enter")
		expect(enter.defaultPrevented).toBe(true)
		await later(0)
		expect(net.barcode.map((b) => b.code)).toEqual(["1001"])
		expect(input().value).toBe("")
		await ok(0, mk("1001"))
		expect(qty()).toEqual({ 1001: 1 })
	})
	it("S6 another input keeps its keys", async () => {
		const enter = scanOn(outside, "1001")
		expect(enter.defaultPrevented).toBe(false)
		await later(0)
		expect(net.barcode).toHaveLength(0)
		expect(queue.notices).toEqual([])
	})
	it("S7 a window is open and the focus is on its button: nothing enters, the code is in the red notice and a toast", async () => {
		const layer = document.createElement("div"); layer.className = "fixed inset-0"
		const inside = document.createElement("button"); layer.appendChild(inside); document.body.appendChild(layer)
		const onInside = vi.fn()
		inside.addEventListener("keydown", onInside)
		const enter = scanOn(inside, "1001")
		expect(enter.defaultPrevented).toBe(true)
		expect(onInside.mock.calls.filter(([event]) => event.key === "Enter")).toHaveLength(0)
		await later(0)
		expect(net.barcode).toHaveLength(0)
		expect(cart).toHaveLength(0)
		expect(queue.notices).toEqual(["Not added to the cart: 1001"])
		expect(net.warnings).toEqual(["Not added to the cart: 1001"])
	})
	it("S8 once unmounted the listener is gone", async () => {
		w.unmount()
		const enter = scanOn(document.body, "1001")
		expect(enter.defaultPrevented).toBe(false)
		await later(0)
		expect(net.barcode).toHaveLength(0)
	})
	it("S9 digits without Enter are an unfinished code", () => {
		typeChars(document.body, "1001")
		expect(w.vm.scanUnfinished()).toBe(true)
	})
	it("S10 a code typed whole in the search box with a double Enter enters once", async () => {
		typeChars(input(), "1001")
		key(input(), "Enter"); key(input(), "Enter")
		await later(0)
		expect(net.barcode.map((b) => b.code)).toEqual(["1001"])
		await ok(0, mk("1001"))
		expect(qty()).toEqual({ 1001: 1 })
	})
	it("S11 enqueue gets the auto-add state: false and then true", async () => {
		w.unmount()
		const fake = { pending: 0, notices: [], enqueue: vi.fn(), touched: vi.fn(), clear: vi.fn(), dismiss: vi.fn() }
		w = build(fake)
		scanOn(document.body, "1001")
		await w.get('[aria-label="Enable auto-add"]').trigger("click")
		scanOn(document.body, "1002")
		expect(fake.enqueue.mock.calls).toEqual([["1001", false], ["1002", true]])
	})
})
