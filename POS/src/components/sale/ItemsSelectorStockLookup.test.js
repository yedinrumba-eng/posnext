// @vitest-environment jsdom
import { enableAutoUnmount, shallowMount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 073h: the stock badge and the info icon open Stock Lookup only for who may read Warehouse.
const mocks = vi.hoisted(() => ({ store: null, enforce: false, showError: null }))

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
		},
		clearSearch() {
			store.searchTerm = ""
		},
		searchByBarcode: vi.fn(),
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
			shouldEnforceStockValidation: () => mocks.enforce,
		}),
	}
})
vi.mock("@/composables/useStock", () => ({
	useStock: () => ({ getStockStatus: () => ({ color: "", textColor: "" }) }),
}))
vi.mock("@/composables/useToast", () => {
	mocks.showError = vi.fn()
	return { useToast: () => ({ showError: mocks.showError, showWarning: vi.fn() }) }
})
vi.mock("@/utils/currency", () => ({ formatCurrency: (amount) => String(amount) }))
vi.mock("@/components/common/LazyImage.vue", () => ({ default: { template: "<span />" } }))
vi.mock("@/components/sale/WarehouseAvailabilityDialog.vue", () => ({
	default: {
		props: ["modelValue", "itemCode", "itemName", "uom", "company"],
		emits: ["update:modelValue"],
		template: "<span />",
	},
}))

import WarehouseAvailabilityDialog from "@/components/sale/WarehouseAvailabilityDialog.vue"
import ItemsSelector from "./ItemsSelector.vue"

enableAutoUnmount(afterEach)

const translate = (text, replace) =>
	replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n]) : text
globalThis.__ = translate

const TITLE = '[title="Check availability in other warehouses"]'
const item = (qty) => ({
	item_code: "ITEM-1",
	item_name: "Item 1",
	rate: 1.99,
	stock_uom: "Nos",
	is_stock_item: 1,
	actual_qty: qty,
})

const later = (ms) => vi.advanceTimersByTimeAsync(ms)

async function mountSelector(props = {}, qty = 5, list = false) {
	mocks.store.filteredItems = [item(qty)]
	const scanQueue = { pending: 0, notices: [], enqueue: vi.fn(), touched: vi.fn(), clear: vi.fn(), dismiss: vi.fn() }
	const wrapper = shallowMount(ItemsSelector, {
		props: { posProfile: "P1", cartItems: [], currency: "USD", scanQueue, ...props },
		global: { mocks: { __: translate } },
	})
	if (list) await wrapper.get('[aria-label="Switch to list view"]').trigger("click")
	await later(0)
	return wrapper
}

const gridBadge = (w) => w.get('div[class*="-top-1.5"]')
const listBadge = (w) => w.get("tbody div.select-none")
const dialogOpen = (w) => {
	const dialog = w.findComponent(WarehouseAvailabilityDialog)
	return dialog.exists() && dialog.props("modelValue") === true
}

// A press held for 600 ms and released, then the click the browser sends.
async function holdAndClick(w, badge, target) {
	await badge.trigger("pointerdown")
	await later(600)
	await badge.trigger("pointerup")
	await target.trigger("click")
	await later(50)
}

beforeEach(() => {
	vi.useFakeTimers({
		toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "Date"],
	})
	mocks.enforce = false
	mocks.showError.mockReset()
	mocks.store.searchTerm = ""
	vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
	vi.useRealTimers()
})

describe("Stock Lookup only with permission", () => {
	it("L1 grid without the prop: no title, no icon, a held badge adds the item and opens nothing", async () => {
		const w = await mountSelector({}, 0)
		expect(w.find(TITLE).exists()).toBe(false)
		expect(w.findAll("div.absolute.inset-0[title]")).toHaveLength(0)
		await holdAndClick(w, gridBadge(w), w.get(".group.relative.bg-white"))
		expect(w.emitted("item-selected") || []).toHaveLength(1)
		expect(dialogOpen(w)).toBe(false)
	})

	it("L2 list with the prop false: no title, a held badge adds the item and opens nothing", async () => {
		const w = await mountSelector({ canLookupStock: false }, 5, true)
		expect(w.find(TITLE).exists()).toBe(false)
		await holdAndClick(w, listBadge(w), w.get("tbody tr.group"))
		expect(w.emitted("item-selected") || []).toHaveLength(1)
		expect(dialogOpen(w)).toBe(false)
	})

	it("L3 an item at zero: with stock validation the touch shows the error, without it the item is selected", async () => {
		mocks.enforce = true
		const blocked = await mountSelector({}, 0)
		const badge = gridBadge(blocked)
		await badge.trigger("pointerdown")
		await badge.trigger("pointerup")
		await blocked.get(".group.relative.bg-white").trigger("click")
		await later(50)
		expect(mocks.showError).toHaveBeenCalledTimes(1)
		expect(blocked.emitted("item-selected") || []).toHaveLength(0)
		blocked.unmount()

		mocks.enforce = false
		const free = await mountSelector({}, 0)
		const freeBadge = gridBadge(free)
		await freeBadge.trigger("pointerdown")
		await freeBadge.trigger("pointerup")
		await free.get(".group.relative.bg-white").trigger("click")
		await later(50)
		expect(free.emitted("item-selected") || []).toHaveLength(1)
		expect(dialogOpen(free)).toBe(false)
	})

	it("L4 with permission the grid badge, the info icon and the list badge open the window", async () => {
		const grid = await mountSelector({ canLookupStock: true }, 0)
		await grid.get(TITLE).trigger("pointerdown")
		await later(600)
		expect(dialogOpen(grid)).toBe(true)
		grid.unmount()

		const icon = await mountSelector({ canLookupStock: true }, 0)
		await icon.get("div.absolute.inset-0[title]").trigger("pointerdown")
		await later(600)
		expect(dialogOpen(icon)).toBe(true)
		icon.unmount()

		const list = await mountSelector({ canLookupStock: true }, 5, true)
		await list.get(`tbody ${TITLE}`).trigger("pointerdown")
		await later(600)
		expect(dialogOpen(list)).toBe(true)
	})
})
