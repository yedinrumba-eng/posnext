// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, shallowMount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { reactive, ref } from "vue"

// Spec 073d: a second Enter for the same code while the server is still answering is ignored.
const mocks = vi.hoisted(() => ({ store: null, searchByBarcode: vi.fn(), showWarning: vi.fn() }))

vi.mock("@/stores/itemSearch", async () => {
	const { reactive, ref } = await import("vue")
	const store = reactive({
		filteredItems: ref([]),
		searchTerm: ref(""),
		searchSettledTerm: ref(null),
		selectedItemGroup: ref(null),
		itemGroups: ref([]),
		loading: ref(false),
		loadingMore: ref(false),
		hasMore: ref(false),
		cacheSyncing: ref(false),
		cacheStats: ref({}),
		sortBy: ref("name"),
		sortOrder: ref("asc"),
		setSearchTerm(value) {
			store.searchTerm = value
			store.searchSettledTerm = value
		},
		clearSearch() {
			store.searchTerm = ""
		},
		searchByBarcode: (...args) => mocks.searchByBarcode(...args),
		setSelectedItemGroup: vi.fn(),
		setCartItems: vi.fn(),
		setPosProfile: vi.fn(),
		loadMoreItems: vi.fn(),
		cleanup: vi.fn(),
		clearSortFilter: vi.fn(),
		setSortFilter: vi.fn(),
	})
	mocks.store = store
	return { useItemSearchStore: () => store }
})
vi.mock("@/stores/posSettings", async () => {
	const { ref } = await import("vue")
	return {
		usePOSSettingsStore: () => ({
			kioskMode: ref(false),
			hideItemSearch: ref(false),
			company: "C1",
			shouldEnforceStockValidation: () => false,
		}),
	}
})
vi.mock("@/composables/useStock", () => ({
	useStock: () => ({ getStockStatus: () => ({ color: "", textColor: "" }) }),
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showError: vi.fn(), showWarning: mocks.showWarning }),
}))
vi.mock("@/utils/currency", () => ({ formatCurrency: (amount) => String(amount) }))
vi.mock("@/components/common/LazyImage.vue", () => ({ default: { template: "<span />" } }))
vi.mock("@/components/sale/WarehouseAvailabilityDialog.vue", () => ({
	default: { template: "<span />" },
}))

import ItemsSelector from "./ItemsSelector.vue"

enableAutoUnmount(afterEach)

const translate = (text, replace) =>
	replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n]) : text
globalThis.__ = translate

const ITEM = { item_code: "ITEM-1", item_name: "Item 1", rate: 1.99, stock_uom: "Nos" }

let pending
let consoleError

function fakeQueue() {
	return {
		pending: 0,
		notices: [],
		enqueue: vi.fn(),
		touched: vi.fn(),
		clear: vi.fn(),
		dismiss: vi.fn(),
	}
}

function mountSelector(scanQueue = fakeQueue()) {
	return shallowMount(ItemsSelector, {
		props: { posProfile: "P1", cartItems: [], currency: "USD", scanQueue },
		global: { mocks: { __: translate } },
	})
}

// A scan is the code typed into the search box followed by Enter.
async function scan(wrapper, code) {
	const input = wrapper.get("#item-search")
	await input.setValue(code)
	await input.trigger("keydown", { key: "Enter" })
}

async function enter(wrapper) {
	await wrapper.get("#item-search").trigger("keydown", { key: "Enter" })
}

const selected = (wrapper) => wrapper.emitted("item-selected") || []

beforeEach(() => {
	pending = []
	mocks.searchByBarcode.mockReset()
	mocks.searchByBarcode.mockImplementation(
		() =>
			new Promise((resolve, reject) => {
				pending.push({ resolve, reject })
			}),
	)
	mocks.showWarning.mockReset()
	mocks.store.searchTerm = ""
	mocks.store.filteredItems = []
	consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
	consoleError.mockRestore()
})

describe("barcode search ignores the same code while it is in flight", () => {
	it("a double Enter searches once and adds one unit, and a later Enter adds nothing", async () => {
		const wrapper = mountSelector()
		await scan(wrapper, "ABC")
		await enter(wrapper)
		expect(mocks.searchByBarcode).toHaveBeenCalledTimes(1)
		pending[0].resolve(ITEM)
		await flushPromises()
		expect(selected(wrapper)).toHaveLength(1)
		expect(mocks.store.searchTerm).toBe("")
		await enter(wrapper)
		await flushPromises()
		expect(mocks.searchByBarcode).toHaveBeenCalledTimes(1)
		expect(selected(wrapper)).toHaveLength(1)
	})

	it("a double Enter with a failed search adds one unit through filteredItems", async () => {
		const wrapper = mountSelector()
		mocks.store.filteredItems = [ITEM]
		await scan(wrapper, "ABC")
		await enter(wrapper)
		pending.forEach((entry) => entry.reject(new Error("offline")))
		await flushPromises()
		expect(selected(wrapper)).toHaveLength(1)
	})

	it("the same code scanned twice, each with its answer, adds two", async () => {
		const wrapper = mountSelector()
		await scan(wrapper, "A")
		pending[0].resolve(ITEM)
		await flushPromises()
		await scan(wrapper, "A")
		pending[1].resolve(ITEM)
		await flushPromises()
		expect(mocks.searchByBarcode).toHaveBeenCalledTimes(2)
		expect(selected(wrapper)).toHaveLength(2)
	})

	it("after a failed search the same code can be scanned again", async () => {
		const wrapper = mountSelector()
		await scan(wrapper, "A")
		pending[0].reject(new Error("offline"))
		await flushPromises()
		expect(selected(wrapper)).toHaveLength(0)
		await enter(wrapper)
		expect(mocks.searchByBarcode).toHaveBeenCalledTimes(2)
		pending[1].resolve(ITEM)
		await flushPromises()
		expect(selected(wrapper)).toHaveLength(1)
	})

	it("a different code while the first is in flight is searched too", async () => {
		const wrapper = mountSelector()
		await scan(wrapper, "A")
		await scan(wrapper, "AA")
		expect(mocks.searchByBarcode).toHaveBeenCalledTimes(2)
		expect(mocks.searchByBarcode.mock.calls.map((call) => call[0])).toEqual(["A", "AA"])
	})

	it("spec 073g: five digit codes without pause leave the box empty after each Enter and reach the queue in order", () => {
		const queue = fakeQueue()
		const wrapper = mountSelector(queue)
		const el = wrapper.get("#item-search").element
		const codes = ["1001", "1002", "1003", "1004", "1005"]
		for (const code of codes) {
			for (const ch of code) {
				el.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true }))
				el.value += ch
				el.dispatchEvent(new Event("input", { bubbles: true }))
			}
			el.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
			)
			expect(el.value).toBe("")
		}
		expect(queue.enqueue.mock.calls).toEqual(codes.map((code) => [code, false]))
		expect(mocks.searchByBarcode).not.toHaveBeenCalled()
	})
})
