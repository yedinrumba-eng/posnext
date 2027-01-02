import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Spec 099c3. The list of phone orders against the queued sales and the cashier of the register.
const get = vi.fn()
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(), callGet: (...args) => get(...args) }))

import { usePhoneOrdersStore } from "./phoneOrders"

const order = (request_id) => ({ request_id, customer_name: "X", tickets: [] })
const list = (...ids) => ({ enabled: true, orders: ids.map(order), kitchen: [] })
const sale = (id, over = {}) => ({ data: { korvex_phone_order: id }, ...over })
const ids = (store) => store.orders.map((entry) => entry.request_id)

beforeEach(() => {
	setActivePinia(createPinia())
	get.mockReset()
})

describe("a phone order charged without internet", () => {
	it("Q1: it leaves the list while its sale is queued, failed or not, also after a reload", async () => {
		const store = usePhoneOrdersStore()
		// the queue is read before the list, as after a reload
		await store.followQueue([sale("a", { sync_failed: true }), { data: {} }], "P", true)
		get.mockResolvedValue(list("a", "b"))
		await store.refreshNow("P", false)
		expect(ids(store)).toEqual(["b"])
		expect(store.find("a")?.request_id).toBe("a")
	})

	it("Q2: queued now, hidden at once; deleted or opened to edit, back even without internet", async () => {
		const store = usePhoneOrdersStore()
		get.mockResolvedValue(list("a", "b"))
		await store.refreshNow("P", false)
		store.followQueue([sale("a")], "P", true)
		expect(ids(store)).toEqual(["b"])
		await store.followQueue([], "P", true)
		expect(ids(store)).toEqual(["a", "b"])
	})

	it("Q3: once synced the list of the server decides, and it is read before showing it", async () => {
		const store = usePhoneOrdersStore()
		get.mockResolvedValue(list("a", "b"))
		await store.refreshNow("P", false)
		await store.followQueue([sale("a")], "P", true)

		let answer
		get.mockReturnValue(new Promise((done) => (answer = done)))
		const synced = store.followQueue([], "P", false)
		expect(ids(store)).toEqual(["b"])
		answer(list("b"))
		await synced
		expect(ids(store)).toEqual(["b"])
		expect(store.find("a")).toBeNull()
	})
})

describe("another POS Profile on the register", () => {
	it("Q4: the list of the one before is dropped, also an answer that arrives late", async () => {
		const store = usePhoneOrdersStore()
		get.mockResolvedValue(list("a"))
		await store.refreshNow("P1", false)

		let late
		get.mockReturnValueOnce(new Promise((done) => (late = done)))
		const old = store.refreshNow("P1", false)
		get.mockRejectedValue(new Error("offline"))
		await store.refreshNow("P2", false)
		expect(store.orders).toEqual([])
		late(list("a"))
		await old
		expect(store.orders).toEqual([])
	})
})
