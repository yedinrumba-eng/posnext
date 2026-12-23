import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { createScanQueue } from "@/utils/scanQueue"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { watch } from "vue"

// Spec 086b. The server is faked; the queue is the small part of the scan queue the flow uses.
const { call, callGet } = vi.hoisted(() => ({ call: vi.fn(), callGet: vi.fn() }))
vi.mock("@/utils/apiWrapper", () => ({ call, callGet }))

const { createQuickItemFlow, useQuickItemStore } = await import("./quickItem")

const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const CODE = "999999999994"
const SETUP = { enabled: true, groups: ["Group A"], max_price_cents: 5000, uom: "Nos" }
const READY = { status: "ready", item_code: "0999999999994", item_name: "Test", uom: "Nos" }
const NO_INTERNET = "No internet: a new product cannot be added now."
const NOT_SAVED = "The product was not saved. Tell the owner."

async function make() {
	callGet.mockResolvedValue(SETUP)
	const store = useQuickItemStore()
	await store.load("P1")
	const h = { offline: false, blocked: false, warnings: [] }
	h.queue = { pending: 0, missing: [CODE], forget: vi.fn(), enqueue: vi.fn() }
	h.refresh = vi.fn()
	h.store = store
	h.flow = createQuickItemFlow({
		store,
		queue: h.queue,
		isOffline: () => h.offline,
		isBlocked: () => h.blocked,
		warn: (text) => h.warnings.push(text),
		refresh: h.refresh,
	})
	return h
}

// A call that answers when the test says so
function later() {
	const pending = {}
	call.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				pending.resolve = resolve
			}),
	)
	return pending
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
	setActivePinia(createPinia())
	call.mockReset()
	callGet.mockReset()
})

afterEach(() => {
	vi.useRealTimers()
})

describe("quick item store", () => {
	it("S1 a strange answer, an error and a missing method never throw and add nothing", async () => {
		const store = useQuickItemStore()
		callGet.mockRejectedValueOnce(new Error("no such method"))
		await store.load("P1")
		expect(store.setup.enabled).toBe(false)
		for (const answer of [null, {}, { enabled: "yes" }, { enabled: true }]) {
			callGet.mockResolvedValueOnce(answer)
			await store.load("P1")
			expect(store.setup.enabled).toBe(false)
		}

		const h = await make()
		expect(h.store.setup).toEqual(SETUP)
		for (const answer of [null, {}, { status: 5 }]) {
			call.mockResolvedValueOnce(answer)
			expect(await h.store.lookup(CODE)).toEqual({ status: "unreachable" })
		}
		call.mockRejectedValueOnce(new Error("network"))
		expect(await h.store.create(CODE, "Test", "Group A", 100)).toEqual({ status: "unreachable" })

		vi.useFakeTimers()
		call.mockImplementationOnce(() => new Promise(() => {}))
		const slow = h.store.price("A", 100)
		await vi.advanceTimersByTimeAsync(8000)
		expect(await slow).toEqual({ status: "unreachable" })
		vi.useRealTimers()

		call.mockResolvedValueOnce({ status: "made_up_status" })
		await h.flow.openQuickItem(CODE, false)
		expect(h.flow.open.value).toBe(false)
		expect(h.queue.enqueue).not.toHaveBeenCalled()
		expect(h.warnings).toEqual([NOT_SAVED])
	})

	it("S2 a product that does exist is sold without opening the window", async () => {
		const h = await make()
		call.mockResolvedValueOnce(READY)
		await h.flow.openQuickItem(CODE, false)
		expect(call).toHaveBeenCalledWith("korvexcio.retail.quick_item.lookup_quick_item", {
			pos_profile: "P1",
			barcode: CODE,
		})
		expect(h.flow.open.value).toBe(false)
		expect(h.queue.forget).toHaveBeenCalledWith(CODE)
		expect(h.refresh).toHaveBeenCalledWith(READY.item_code)
		expect(h.queue.enqueue.mock.calls).toEqual([[READY.item_code, false]])
		expect(h.warnings).toEqual([])
	})

	it("S3 it does not open by itself with scans in the queue, and only once per code", async () => {
		const h = await make()
		h.queue.pending = 1
		h.flow.autoOpen()
		expect(call).not.toHaveBeenCalled()

		// something else starts while the server answers: the button stays, no window
		h.queue.pending = 0
		const answer = later()
		h.flow.autoOpen()
		h.blocked = true
		answer.resolve({ status: "missing" })
		await settle()
		expect(h.flow.open.value).toBe(false)
		h.blocked = false
		h.flow.autoOpen()
		expect(call).toHaveBeenCalledTimes(1)

		h.queue.missing.push("12345678")
		call.mockResolvedValueOnce({ status: "missing" })
		h.flow.autoOpen()
		await settle()
		expect(h.flow.open.value).toBe(true)
		expect(h.flow.mode.value).toBe("form")
		expect(h.flow.code.value).toBe("12345678")
	})

	it("S4 without internet it does not open, and saving keeps the window", async () => {
		const h = await make()
		h.offline = true
		h.flow.autoOpen()
		await h.flow.openQuickItem(CODE, false)
		expect(call).not.toHaveBeenCalled()
		expect(h.warnings).toEqual([NO_INTERNET])

		h.offline = false
		call.mockResolvedValueOnce({ status: "missing" })
		await h.flow.openQuickItem(CODE, false)
		h.offline = true
		await h.flow.saveQuickItem({ name: "Test", group: "Group A", cents: 100 })
		expect(call).toHaveBeenCalledTimes(1)
		expect(h.flow.open.value).toBe(true)
		expect(h.warnings).toEqual([NO_INTERNET, NO_INTERNET])
	})

	it("S5 a double tap and a retry send one call at a time", async () => {
		const h = await make()
		const lookup = later()
		const first = h.flow.openQuickItem(CODE, false)
		await h.flow.openQuickItem(CODE, false)
		expect(call).toHaveBeenCalledTimes(1)
		lookup.resolve({ status: "missing" })
		await first

		const save = later()
		const values = { name: "Test", group: "Group A", cents: 100 }
		const saving = h.flow.saveQuickItem(values)
		await h.flow.saveQuickItem(values)
		expect(call).toHaveBeenCalledTimes(2)
		save.resolve({ status: "unreachable" })
		await saving
		expect(h.flow.open.value).toBe(true)
		expect(h.flow.errorKey.value).toBe("Could not reach the server. Try again.")

		call.mockResolvedValueOnce({ ...READY, status: "created" })
		await h.flow.saveQuickItem(values)
		expect(call).toHaveBeenLastCalledWith("korvexcio.retail.quick_item.create_quick_item", {
			pos_profile: "P1",
			barcode: CODE,
			item_name: "Test",
			item_group: "Group A",
			price_cents: 100,
		})
		expect(h.flow.open.value).toBe(false)
		expect(h.queue.enqueue.mock.calls).toEqual([[READY.item_code, false]])
	})

	it("S6 emptying the cart closes the window and a late answer adds nothing", async () => {
		const h = await make()
		call.mockResolvedValueOnce({ status: "needs_price", item_code: "A", item_name: "A", uom: "Nos" })
		await h.flow.openQuickItem(CODE, false)
		expect(h.flow.mode.value).toBe("price")
		const save = later()
		const saving = h.flow.saveQuickItem({ name: "", group: "", cents: 100 })
		expect(call).toHaveBeenLastCalledWith("korvexcio.retail.quick_item.price_quick_item", {
			pos_profile: "P1",
			item_code: "A",
			price_cents: 100,
		})
		h.flow.reset()
		expect(h.flow.open.value).toBe(false)
		save.resolve({ status: "priced", item_code: "A" })
		await saving
		expect(h.queue.enqueue).not.toHaveBeenCalled()

		const lookup = later()
		const looking = h.flow.openQuickItem(CODE, false)
		h.flow.reset()
		lookup.resolve(READY)
		await looking
		expect(h.flow.open.value).toBe(false)
		expect(h.queue.enqueue).not.toHaveBeenCalled()
		expect(h.warnings).toEqual([])
	})

	it("S7 a code of the emptied cart does not open again, until it fails again", async () => {
		const h = await make()
		call.mockResolvedValueOnce({ status: "missing" })
		h.flow.autoOpen()
		await settle()
		expect(h.flow.open.value).toBe(true)

		h.flow.reset()
		// another scan goes into the queue and leaves it
		h.queue.pending = 1
		h.flow.autoOpen()
		h.queue.pending = 0
		h.flow.autoOpen()
		await settle()
		expect(call).toHaveBeenCalledTimes(1)
		expect(h.flow.open.value).toBe(false)
		expect(h.queue.enqueue).not.toHaveBeenCalled()
		expect(h.queue.missing).toEqual([])

		h.queue.missing.push(CODE)
		call.mockResolvedValueOnce({ status: "missing" })
		h.flow.autoOpen()
		await settle()
		expect(call).toHaveBeenCalledTimes(2)
		expect(h.flow.open.value).toBe(true)
		expect(h.flow.code.value).toBe(CODE)
	})

	it("S8 after a network cut, a code never enters the cart by itself (real queue)", async () => {
		const X = "7501000000017"
		const Y = "7501000000024"
		const items = {
			[X]: { item_code: "ITEM-X", item_name: "X" },
			"ITEM-X": { item_code: "ITEM-X", item_name: "X" },
			[Y]: { item_code: "ITEM-Y", item_name: "Y" },
		}
		// X is scanned again: it enters once. Y is scanned: only Y enters.
		for (const [second, expected] of [
			[X, ["ITEM-X"]],
			[Y, ["ITEM-Y"]],
		]) {
			setActivePinia(createPinia())
			call.mockReset()
			call.mockResolvedValue({ status: "ready", item_code: "ITEM-X", item_name: "X", uom: "Nos" })
			callGet.mockResolvedValue(SETUP)
			const store = useQuickItemStore()
			await store.load("P1")
			let offline = true
			const cart = []
			const queue = createScanQueue({
				search: (code) => (offline ? null : items[code]),
				searchCache: async () => [],
				add: (item) => cart.push(item.item_code),
				quantity: (itemCode) => cart.filter((entry) => entry === itemCode).length,
				isBlocked: () => false,
			})
			const flow = createQuickItemFlow({
				store,
				queue,
				isOffline: () => offline,
				isBlocked: () => false,
				warn: () => {},
				refresh: () => {},
			})
			// the same watch POSSale sets
			const stop = watch(
				[() => queue.missing.join("|"), () => queue.pending],
				() => flow.autoOpen(),
				{ flush: "post" },
			)

			queue.enqueue(X, false)
			await settle()
			expect(queue.missing).toEqual([X])

			offline = false
			queue.enqueue(second, false)
			await settle()
			await settle()
			expect(cart).toEqual(expected)
			expect(flow.open.value).toBe(false)
			// X stays as a button only while nobody has found it
			expect(queue.missing).toEqual(second === X ? [] : [X])
			expect(queue.notices).toHaveLength(1)
			stop()
		}
	})

	it("S9 a manual tap answered during a charge neither sells nor opens", async () => {
		const h = await make()
		for (const answer of [READY, { status: "missing" }]) {
			const lookup = later()
			const looking = h.flow.openQuickItem(CODE, false)
			h.blocked = true
			lookup.resolve(answer)
			await looking
			expect(h.flow.open.value).toBe(false)
			expect(h.queue.enqueue).not.toHaveBeenCalled()
			expect(h.queue.forget).not.toHaveBeenCalled()
			h.blocked = false
		}
		call.mockResolvedValueOnce(READY)
		await h.flow.openQuickItem(CODE, false)
		expect(h.queue.enqueue.mock.calls).toEqual([[READY.item_code, false]])
	})

	it("S10 a load lost on the network is asked again on reconnect, an answer is not", async () => {
		const store = useQuickItemStore()
		callGet.mockRejectedValueOnce(new TypeError("Failed to fetch"))
		await store.load("P1")
		expect(store.setup.enabled).toBe(false)
		callGet.mockResolvedValueOnce(SETUP)
		await store.retry()
		expect(store.setup).toEqual(SETUP)
		await store.retry()
		expect(callGet).toHaveBeenCalledTimes(2)

		// turned off, or a server without the method: that is an answer
		callGet.mockResolvedValueOnce({ enabled: false })
		await store.load("P1")
		await store.retry()
		const missing = Object.assign(new Error("Failed to get method"), { response: { status: 417 } })
		callGet.mockRejectedValueOnce(missing)
		await store.load("P1")
		await store.retry()
		expect(callGet).toHaveBeenCalledTimes(4)

		// a server that is down is not an answer
		callGet.mockRejectedValueOnce(Object.assign(new Error("Bad gateway"), { response: { status: 502 } }))
		await store.load("P1")
		callGet.mockResolvedValueOnce(SETUP)
		await store.retry()
		expect(store.setup.enabled).toBe(true)

		const sale = readFileSync(
			fileURLToPath(new URL("../pages/POSSale.vue", import.meta.url)),
			"utf8",
		)
		expect(sale).toMatch(/\(\) => offlineStore\.isOffline,\s*\(offline\) => \{\s*if \(!offline\) quickItem\.retry\(\);/)
	})

	it("S11 size_max reaches the setup only as a whole number above 0", async () => {
		const store = useQuickItemStore()
		callGet.mockResolvedValueOnce({ ...SETUP, size_max: 40 })
		await store.load("P1")
		expect(store.setup).toEqual({ ...SETUP, size_max: 40 })

		for (const extra of [{ size_max: "40" }, { size_max: 0 }, { size_max: -1 }, { size_max: 1.5 }, {}]) {
			callGet.mockResolvedValueOnce({ ...SETUP, ...extra })
			await store.load("P1")
			expect(store.setup, JSON.stringify(extra)).not.toHaveProperty("size_max")
			expect(store.setup.enabled).toBe(true)
		}

		const sale = readFileSync(
			fileURLToPath(new URL("../pages/POSSale.vue", import.meta.url)),
			"utf8",
		)
		expect(sale).toContain(':size-max="quickItem.setup.size_max"')
	})

	it("S12 the size goes in the call only when written, and its errors keep the window", async () => {
		const h = await make()
		call.mockResolvedValueOnce({ status: "missing" })
		await h.flow.openQuickItem(CODE, false)

		const values = { name: "Test", group: "Group A", cents: 100 }
		const sent = {
			pos_profile: "P1",
			barcode: CODE,
			item_name: "Test",
			item_group: "Group A",
			price_cents: 100,
		}
		call.mockResolvedValueOnce({ status: "bad_size" })
		await h.flow.saveQuickItem({ ...values, size: "12 oz" })
		expect(call).toHaveBeenLastCalledWith("korvexcio.retail.quick_item.create_quick_item", {
			...sent,
			item_size: "12 oz",
		})
		expect(h.flow.open.value).toBe(true)
		expect(h.flow.errorKey.value).toBe("Write a valid size, or leave it empty.")

		call.mockResolvedValueOnce({ status: "name_too_long" })
		await h.flow.saveQuickItem(values)
		expect(call.mock.calls.at(-1)[1]).toEqual(sent)
		expect(call.mock.calls.at(-1)[1]).not.toHaveProperty("item_size")
		expect(h.flow.open.value).toBe(true)
		expect(h.flow.errorKey.value).toBe(
			"The name and the size are too long together. Make them shorter.",
		)
		expect(h.queue.enqueue).not.toHaveBeenCalled()
		expect(h.warnings).toEqual([])
	})

	const SUGGEST = "korvexcio.retail.quick_item_suggest.suggest_quick_item"
	const MISSING = { status: "missing" }
	const OTHER = "12345678"

	// A register whose server also suggests
	async function makeSuggest() {
		const h = await make()
		callGet.mockResolvedValueOnce({ ...SETUP, suggest: true })
		await h.store.load("P1")
		return h
	}

	// Opens the form of `target`; the suggestion answers when the test says so
	async function openPending(h, target = CODE) {
		call.mockResolvedValueOnce(MISSING)
		const pending = later()
		// does not wait for the suggestion
		await h.flow.openQuickItem(target, false)
		expect(h.flow.open.value).toBe(true)
		expect(call).toHaveBeenLastCalledWith(SUGGEST, { pos_profile: "P1", barcode: target })
		return pending
	}

	it("S13 the window opens first, and only an answer of this opening enters", async () => {
		const store = useQuickItemStore()
		for (const extra of [{}, { suggest: false }, { suggest: "yes" }, { suggest: 1 }]) {
			callGet.mockResolvedValueOnce({ ...SETUP, ...extra })
			await store.load("P1")
			expect(store.setup, JSON.stringify(extra)).not.toHaveProperty("suggest")
			expect(store.setup.enabled).toBe(true)
		}

		const h = await makeSuggest()
		expect(h.store.setup.suggest).toBe(true)

		const first = await openPending(h)
		expect(h.flow.suggestion.value).toBe(null)
		first.resolve({ status: "ok", name: "Test Soda", size: "12 oz" })
		await settle()
		expect(h.flow.suggestion.value).toEqual({ name: "Test Soda", size: "12 oz" })

		// opening again starts without the last one, and the window was closed when the answer came
		h.flow.close()
		const closed = await openPending(h)
		expect(h.flow.suggestion.value).toBe(null)
		h.flow.close()
		closed.resolve({ status: "ok", name: "Closed", size: "" })
		await settle()
		expect(h.flow.suggestion.value).toBe(null)

		// the answer of another code
		const old = await openPending(h)
		h.flow.close()
		const other = await openPending(h, OTHER)
		old.resolve({ status: "ok", name: "Old", size: "" })
		await settle()
		expect(h.flow.suggestion.value).toBe(null)
		other.resolve({ status: "ok", name: "Other", size: "" })
		await settle()
		expect(h.flow.suggestion.value).toEqual({ name: "Other", size: "" })

		// the same code opened again: the answer of the first opening does not count
		h.flow.close()
		const before = await openPending(h)
		h.flow.close()
		const again = await openPending(h)
		before.resolve({ status: "ok", name: "Before", size: "" })
		await settle()
		expect(h.flow.suggestion.value).toBe(null)
		again.resolve({ status: "ok", name: "Again", size: "" })
		await settle()
		expect(h.flow.suggestion.value).toEqual({ name: "Again", size: "" })

		// saving does not wait for it either
		h.flow.close()
		const slow = await openPending(h)
		call.mockResolvedValueOnce({ ...READY, status: "created" })
		await h.flow.saveQuickItem({ name: "Test", group: "Group A", cents: 100 })
		expect(h.flow.open.value).toBe(false)
		expect(h.queue.enqueue.mock.calls).toEqual([[READY.item_code, false]])
		slow.resolve({ status: "ok", name: "Late", size: "" })
		await settle()
		expect(h.flow.suggestion.value).toBe(null)

		// price mode asks for none
		call.mockClear()
		call.mockResolvedValueOnce({ status: "needs_price", item_code: "A", item_name: "A", uom: "Nos" })
		await h.flow.openQuickItem(CODE, false)
		expect(h.flow.mode.value).toBe("price")
		h.flow.close()
		h.flow.onUnpriced({ kind: "price", found: { item_code: "A", item_name: "A", uom: "Nos" } }, CODE)
		await settle()
		expect(call).toHaveBeenCalledTimes(1)

		// neither does a server without it
		const plain = await make()
		call.mockClear()
		call.mockResolvedValueOnce(MISSING)
		await plain.flow.openQuickItem(CODE, false)
		await settle()
		expect(plain.flow.open.value).toBe(true)
		expect(call).toHaveBeenCalledTimes(1)

		const sale = readFileSync(
			fileURLToPath(new URL("../pages/POSSale.vue", import.meta.url)),
			"utf8",
		)
		expect(sale).toContain("suggestion: quickItemSuggestion")
		expect(sale).toContain(':suggestion="quickItemSuggestion"')
	})

	it("S14 restricted warns in the window; anything else, an error or 3 s does nothing", async () => {
		const BLOCKED = "This category cannot be added at the register."
		const h = await makeSuggest()

		const restricted = await openPending(h)
		restricted.resolve({ status: "restricted" })
		await settle()
		expect(h.flow.open.value).toBe(true)
		expect(h.flow.errorKey.value).toBe(BLOCKED)
		expect(h.flow.suggestion.value).toBe(null)

		// late, it does not mark the next window
		h.flow.close()
		const late = await openPending(h)
		h.flow.close()
		late.resolve({ status: "restricted" })
		await settle()
		expect(h.flow.errorKey.value).toBe("")

		const nothing = (label) => {
			expect(h.flow.open.value, label).toBe(true)
			expect(h.flow.suggestion.value, label).toBe(null)
			expect(h.flow.errorKey.value, label).toBe("")
			expect(h.warnings, label).toEqual([])
		}
		const answers = [
			null,
			{},
			{ status: "none" },
			{ status: "made_up_status", name: "Test" },
			{ status: "ok" },
			{ status: "ok", name: "" },
			{ status: "ok", name: 5 },
			{ status: "ok", name: "a".repeat(81) },
		]
		for (const answer of answers) {
			const pending = await openPending(h)
			pending.resolve(answer)
			await settle()
			nothing(JSON.stringify(answer))
			h.flow.close()
		}

		call.mockResolvedValueOnce(MISSING)
		call.mockRejectedValueOnce(new Error("network"))
		await h.flow.openQuickItem(CODE, false)
		await settle()
		expect(call).toHaveBeenLastCalledWith(SUGGEST, { pos_profile: "P1", barcode: CODE })
		nothing("error")
		h.flow.close()

		// 80 characters still enter, and a size that is not text is empty
		const longest = await openPending(h)
		longest.resolve({ status: "ok", name: "a".repeat(80), size: 12 })
		await settle()
		expect(h.flow.suggestion.value).toEqual({ name: "a".repeat(80), size: "" })
		h.flow.close()

		// 3 s, on a fake clock
		vi.useFakeTimers()
		const slow = await openPending(h)
		await vi.advanceTimersByTimeAsync(3000)
		slow.resolve({ status: "ok", name: "Too late", size: "" })
		await vi.advanceTimersByTimeAsync(0)
		nothing("after 3 s")

		let answered = false
		call.mockImplementationOnce(() => new Promise(() => {}))
		h.store.suggest(CODE).then(() => {
			answered = true
		})
		await vi.advanceTimersByTimeAsync(2999)
		expect(answered).toBe(false)
		await vi.advanceTimersByTimeAsync(1)
		expect(answered).toBe(true)
	})
})
