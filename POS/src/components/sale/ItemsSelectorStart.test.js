// @vitest-environment jsdom
import { enableAutoUnmount, shallowMount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"

// Spec 095: the selector never picks a category by itself, not even in kiosk mode.
const mocks = vi.hoisted(() => ({ store: null }))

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
		setSearchTerm: vi.fn(),
		clearSearch: vi.fn(),
		searchByBarcode: vi.fn(),
		setSelectedItemGroup: vi.fn((group) => {
			store.selectedItemGroup = group
		}),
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
			kioskMode: ref(true),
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
	useToast: () => ({ showError: vi.fn(), showWarning: vi.fn() }),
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

const GROUPS = [{ item_group: "Group A" }, { item_group: "Group B" }]
const ITEMS = Array.from({ length: 1700 }, (_, index) => ({
	item_code: `ITEM-${index + 1}`,
	item_name: `Item ${index + 1}`,
	rate: 1.99,
	stock_uom: "Nos",
	is_stock_item: 1,
	actual_qty: 5,
}))

function mountSelector() {
	const scanQueue = { pending: 0, notices: [], enqueue: vi.fn(), touched: vi.fn(), clear: vi.fn(), dismiss: vi.fn() }
	return shallowMount(ItemsSelector, {
		props: { posProfile: "P1", cartItems: [], currency: "USD", scanQueue },
		global: { mocks: { __: translate } },
	})
}

const tab = (w, label) => w.findAll("button").find((b) => b.text() === label)

beforeEach(() => {
	mocks.store.filteredItems = ITEMS
	mocks.store.itemGroups = []
	mocks.store.selectedItemGroup = null
	mocks.store.setSelectedItemGroup.mockClear()
})

describe("the register opens on All Items", () => {
	it("I3 when the categories arrive after the items, All Items stays marked", async () => {
		const w = mountSelector()
		await nextTick()
		mocks.store.itemGroups = GROUPS
		await nextTick()
		await nextTick()

		expect(tab(w, "Group A")).toBeDefined()
		expect(mocks.store.setSelectedItemGroup).not.toHaveBeenCalled()
		expect(tab(w, "All Items").classes()).toContain("bg-blue-50")
		expect(w.findAll(".group.relative.bg-white")).toHaveLength(20)
	})

	it("I4 mounting again keeps the category the cashier picked", async () => {
		mocks.store.itemGroups = GROUPS
		const first = mountSelector()
		await tab(first, "Group A").trigger("click")
		first.unmount()
		mocks.store.setSelectedItemGroup.mockClear()

		const second = mountSelector()
		await nextTick()

		expect(mocks.store.setSelectedItemGroup).not.toHaveBeenCalled()
		expect(mocks.store.selectedItemGroup).toBe("Group A")
		expect(tab(second, "Group A").classes()).toContain("bg-blue-50")
	})
})
