import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Spec 082. The draft keeps the app order link and what is missing. IndexedDB and toasts are faked.
const manager = {
	saveDraft: vi.fn(),
	updateDraft: vi.fn(),
	deleteDraft: vi.fn(),
	getDraftsCount: vi.fn(),
	getAllDrafts: vi.fn(),
}
vi.mock("@/utils/draftManager", () => ({
	saveDraft: (...args) => manager.saveDraft(...args),
	updateDraft: (...args) => manager.updateDraft(...args),
	deleteDraft: (...args) => manager.deleteDraft(...args),
	getDraftsCount: (...args) => manager.getDraftsCount(...args),
	getAllDrafts: (...args) => manager.getAllDrafts(...args),
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: vi.fn(),
		showWarning: vi.fn(),
	}),
}))

globalThis.__ = (text) => text

const { usePOSDraftsStore } = await import("./posDrafts")

const ITEMS = [{ item_code: "ITEM-A", qty: 1 }]
const LINK = {
	order_id: "o1",
	short_code: "A1",
	customer_ref: null,
	fulfillment: "pickup",
	total_cents: 1000,
	tip_cents: 0,
	lines_rev: 1,
}

beforeEach(() => {
	setActivePinia(createPinia())
	for (const fn of Object.values(manager)) fn.mockReset()
	manager.saveDraft.mockResolvedValue({ draft_id: "d1" })
	manager.updateDraft.mockResolvedValue({ draft_id: "d1" })
	manager.getAllDrafts.mockResolvedValue([])
})

describe("posDrafts store (082)", () => {
	it("H1: a new draft passes app_order and app_order_missing to saveDraft", async () => {
		const store = usePOSDraftsStore()
		await store.saveDraftInvoice(ITEMS, "CUST", "PROFILE", [], null, LINK, ["WEIGHT-A"])
		expect(manager.saveDraft).toHaveBeenCalledTimes(1)
		expect(manager.saveDraft.mock.calls[0][0]).toMatchObject({
			items: ITEMS,
			app_order: LINK,
			app_order_missing: ["WEIGHT-A"],
		})
	})

	it("H2: updating without an order writes null and [] so the old link is replaced", async () => {
		const store = usePOSDraftsStore()
		await store.saveDraftInvoice(ITEMS, "CUST", "PROFILE", [], "d1")
		expect(manager.updateDraft).toHaveBeenCalledTimes(1)
		expect(manager.updateDraft.mock.calls[0][0]).toBe("d1")
		const data = manager.updateDraft.mock.calls[0][1]
		expect(data.app_order).toBeNull()
		expect(data.app_order_missing).toEqual([])
	})

	it("H3: loadDraft returns the link and what is missing", async () => {
		const store = usePOSDraftsStore()
		const loaded = await store.loadDraft({
			items: ITEMS,
			customer: "CUST",
			applied_offers: [],
			app_order: LINK,
			app_order_missing: ["WEIGHT-A", "WEIGHT-B"],
		})
		expect(loaded.app_order).toEqual(LINK)
		expect(loaded.app_order_missing).toEqual(["WEIGHT-A", "WEIGHT-B"])
		expect(loaded.items).toEqual(ITEMS)
	})

	it("H4: a draft without a readable link loads without one", async () => {
		const store = usePOSDraftsStore()
		const old = await store.loadDraft({ items: ITEMS, customer: "CUST" })
		expect(old.app_order).toBeNull()
		expect(old.app_order_missing).toEqual([])
		for (const bad of ["x", [], {}, { order_id: "" }]) {
			const loaded = await store.loadDraft({
				items: ITEMS,
				customer: "CUST",
				app_order: bad,
				app_order_missing: ["WEIGHT-A"],
			})
			expect(loaded.app_order).toBeNull()
			expect(loaded.app_order_missing).toEqual([])
		}
		const text = await store.loadDraft({
			items: ITEMS,
			customer: "CUST",
			app_order: LINK,
			app_order_missing: "x",
		})
		expect(text.app_order).toEqual(LINK)
		expect(text.app_order_missing).toEqual([])
	})
})
