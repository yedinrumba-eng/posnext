import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ref } from "vue"
import { SCAN_TIMEOUT_MS, createScanQueue } from "./scanQueue"

// Spec 073g: scanned codes are searched one at a time, in order, and the ones that do not enter are written down.
const tr = (text, replace) => (replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n]) : text)
globalThis.__ = tr

// Shape of a real scan answer (spec 073g, "Muestras reales").
const mk = (code) => ({
	item_code: code,
	item_name: `Product ${code}`,
	rate: 0.0,
	price_list_rate: 1.99,
	uom: "Nos",
	stock_uom: "Nos",
	is_stock_item: null,
	item_uoms: [{ uom: "Nos", conversion_factor: 1.0 }],
})
const UNKNOWN = "999999999994"
const NOT_FOUND = (code) => `Item Not Found: No item found with barcode: ${code}`
const NOT_ADDED = (code) => `Not added to the cart: ${code}`

function make({ search, cache, add } = {}) {
	const h = { searches: [], cart: {}, order: [], calls: [], blocked: ref(false) }
	const defaultAdd = (item) => {
		h.cart[item.item_code] = (h.cart[item.item_code] || 0) + 1
		h.order.push(item.item_code)
	}
	h.queue = createScanQueue({
		search:
			search ??
			((code) => new Promise((resolve, reject) => h.searches.push({ code, resolve, reject }))),
		searchCache: cache ?? (async () => []),
		add: (item, autoAdd) => {
			h.calls.push(item.item_code)
			return add ? add(item, autoAdd, h, defaultAdd) : defaultAdd(item)
		},
		quantity: (code) => h.cart[code] || 0,
		isBlocked: () => h.blocked.value,
	})
	return h
}

const settle = () => vi.advanceTimersByTimeAsync(0)
const answer = async (h, index, item) => {
	h.searches[index].resolve(item)
	await settle()
}
const fail = async (h, index) => {
	h.searches[index].reject(new Error("server"))
	await settle()
}

beforeEach(() => {
	vi.useFakeTimers()
})
afterEach(() => {
	vi.useRealTimers()
})

describe("scanQueue", () => {
	it("Q1 five codes are searched one at a time, in order, and pending goes from 5 to 0", async () => {
		const h = make()
		const codes = ["1001", "1002", "1003", "1004", "1005"]
		codes.forEach((code) => h.queue.enqueue(code, false))
		await settle()
		expect(h.queue.pending).toBe(5)
		expect(h.searches.map((s) => s.code)).toEqual(["1001"])
		for (let i = 0; i < codes.length; i++) {
			expect(h.searches).toHaveLength(i + 1)
			expect(h.queue.pending).toBe(5 - i)
			await answer(h, i, mk(codes[i]))
		}
		expect(h.order).toEqual(codes)
		expect(h.queue.pending).toBe(0)
		expect(h.queue.notices).toEqual([])
	})

	it("Q2 the same code twice enters twice", async () => {
		const h = make()
		h.queue.enqueue("1001", false)
		h.queue.enqueue("1001", false)
		await settle()
		await answer(h, 0, mk("1001"))
		await answer(h, 1, mk("1001"))
		expect(h.cart).toEqual({ 1001: 2 })
		expect(h.queue.notices).toEqual([])
	})

	it("Q3 an unknown code between two good ones leaves its notice until dismiss", async () => {
		const h = make()
		;["1001", UNKNOWN, "1002"].forEach((code) => h.queue.enqueue(code, false))
		await settle()
		await answer(h, 0, mk("1001"))
		await answer(h, 1, null)
		await answer(h, 2, mk("1002"))
		expect(h.cart).toEqual({ 1001: 1, 1002: 1 })
		expect(h.order).toEqual(["1001", "1002"])
		expect(h.queue.notices).toEqual([NOT_FOUND(UNKNOWN)])
		await vi.advanceTimersByTimeAsync(60000)
		expect(h.queue.notices).toEqual([NOT_FOUND(UNKNOWN)])
		h.queue.dismiss()
		expect(h.queue.notices).toEqual([])
	})

	it("Q4 a hung search with an empty cache gives a notice at the limit, the next code goes on and the late answer adds nothing", async () => {
		const h = make()
		h.queue.enqueue("1001", false)
		h.queue.enqueue("1002", false)
		await settle()
		await vi.advanceTimersByTimeAsync(SCAN_TIMEOUT_MS - 1)
		expect(h.queue.notices).toEqual([])
		expect(h.searches).toHaveLength(1)
		await vi.advanceTimersByTimeAsync(1)
		expect(h.queue.notices).toEqual([NOT_FOUND("1001")])
		expect(h.searches.map((s) => s.code)).toEqual(["1001", "1002"])
		await answer(h, 0, mk("1001"))
		expect(h.calls).toEqual([])
		await answer(h, 1, mk("1002"))
		expect(h.order).toEqual(["1002"])
		expect(h.queue.notices).toEqual([NOT_FOUND("1001")])
	})

	it("Q5 a hung search with one match in the cache adds it once and the late answer does not add again", async () => {
		const h = make({ cache: async () => [mk("1001")] })
		h.queue.enqueue("1001", false)
		await settle()
		await vi.advanceTimersByTimeAsync(SCAN_TIMEOUT_MS)
		expect(h.cart).toEqual({ 1001: 1 })
		await answer(h, 0, mk("1001"))
		expect(h.cart).toEqual({ 1001: 1 })
		expect(h.calls).toEqual(["1001"])
		expect(h.queue.notices).toEqual([])
	})

	it("Q6 a server error with one match in the cache adds it", async () => {
		const h = make({ cache: async () => [mk("1001")] })
		h.queue.enqueue("1001", false)
		await settle()
		await fail(h, 0)
		expect(h.cart).toEqual({ 1001: 1 })
		expect(h.queue.notices).toEqual([])
	})

	it("Q7 the cache serves only exactly one exact match", async () => {
		const cases = [
			{ name: "no result", list: [], added: false },
			{ name: "two that match", list: [mk("1001"), { ...mk("0001001"), barcode: "1001" }], added: false },
			{ name: "one that only contains the code", list: [mk("991001")], added: false },
			{ name: "three and one matches", list: [mk("991001"), mk("1001"), mk("21001")], added: true },
		]
		for (const { name, list, added } of cases) {
			const h = make({ search: () => null, cache: async () => list })
			h.queue.enqueue("1001", false)
			await settle()
			expect(h.order, name).toEqual(added ? ["1001"] : [])
			expect(h.queue.notices, name).toEqual(added ? [] : [NOT_FOUND("1001")])
		}
	})

	it("Q8 a failing cache and a hung cache give a notice and the queue goes on", async () => {
		const h = make({
			search: () => null,
			cache: (code) => {
				if (code === "1001") return Promise.reject(new Error("cache"))
				if (code === "1002") return new Promise(() => {})
				return Promise.resolve([mk(code)])
			},
		})
		;["1001", "1002", "1003"].forEach((code) => h.queue.enqueue(code, false))
		await settle()
		expect(h.queue.notices).toEqual([NOT_FOUND("1001")])
		await vi.advanceTimersByTimeAsync(SCAN_TIMEOUT_MS)
		expect(h.queue.notices).toEqual([NOT_FOUND("1001"), NOT_FOUND("1002")])
		expect(h.order).toEqual(["1003"])
		expect(h.queue.pending).toBe(0)
	})

	it("Q9 a search that answers null goes to the cache", async () => {
		const asked = []
		const h = make({
			search: (code) => {
				asked.push(code)
				return null
			},
			cache: async () => [mk("1001")],
		})
		h.queue.enqueue("1001", false)
		await settle()
		expect(asked).toEqual(["1001"])
		expect(h.cart).toEqual({ 1001: 1 })
	})

	it("Q10 an add that opens a window makes the next code wait, without a notice", async () => {
		const h = make({
			add: (item, autoAdd, h2, defaultAdd) => {
				if (item.item_code === "1001") h2.blocked.value = true
				else defaultAdd(item)
			},
		})
		h.queue.enqueue("1001", false)
		h.queue.enqueue("1002", false)
		await settle()
		await answer(h, 0, mk("1001"))
		expect(h.calls).toEqual(["1001"])
		expect(h.queue.notices).toEqual([])
		await answer(h, 1, mk("1002"))
		expect(h.calls).toEqual(["1001"])
		h.blocked.value = false
		await settle()
		expect(h.calls).toEqual(["1001", "1002"])
		expect(h.cart).toEqual({ 1002: 1 })
		expect(h.queue.notices).toEqual([])
		expect(h.queue.pending).toBe(0)
	})

	it("Q11 a window opened during the search makes the product wait", async () => {
		const h = make()
		h.queue.enqueue("1001", false)
		await settle()
		h.blocked.value = true
		await answer(h, 0, mk("1001"))
		expect(h.calls).toEqual([])
		expect(h.queue.pending).toBe(1)
		h.blocked.value = false
		await settle()
		expect(h.calls).toEqual(["1001"])
		expect(h.queue.pending).toBe(0)
		expect(h.queue.notices).toEqual([])
	})

	it("Q12 a touch cancels only one scan of that product, with a notice", async () => {
		const h = make()
		;["1001", "1001", "1002"].forEach((code) => h.queue.enqueue(code, false))
		const touch = { itemCode: "1001", used: false }
		h.queue.touched(touch)
		await settle()
		await answer(h, 0, mk("1001"))
		expect(touch.used).toBe(true)
		expect(h.calls).toEqual([])
		expect(h.queue.notices).toEqual([
			"Product 1001 was already added by touch. The scan did not add it again.",
		])
		await answer(h, 1, mk("1001"))
		await answer(h, 2, mk("1002"))
		expect(h.cart).toEqual({ 1001: 1, 1002: 1 })
		expect(h.queue.notices).toHaveLength(1)
	})

	it("Q13 clear leaves every pending code in the notices and the next scan does not wait", async () => {
		const h = make()
		;["1001", "1002", "1003"].forEach((code) => h.queue.enqueue(code, false))
		await settle()
		h.queue.clear()
		expect(h.queue.pending).toBe(0)
		expect(h.queue.notices).toEqual([NOT_ADDED("1001"), NOT_ADDED("1002"), NOT_ADDED("1003")])
		await answer(h, 0, mk("1001"))
		expect(h.calls).toEqual([])
		expect(h.searches).toHaveLength(1)
		h.queue.enqueue("1004", false)
		await settle()
		expect(h.searches.map((s) => s.code)).toEqual(["1001", "1004"])
		await answer(h, 1, mk("1004"))
		expect(h.order).toEqual(["1004"])
		expect(h.queue.notices).toHaveLength(3)
		expect(h.queue.pending).toBe(0)
	})

	it("Q14 an add that does not raise the quantity, and an add that throws, leave a notice and the next code enters", async () => {
		const h = make({
			add: (item, autoAdd, h2, defaultAdd) => {
				if (item.item_code === "1001") return
				if (item.item_code === "1002") throw new Error("Insufficient Stock")
				defaultAdd(item)
			},
		})
		;["1001", "1002", "1003"].forEach((code) => h.queue.enqueue(code, false))
		await settle()
		await answer(h, 0, mk("1001"))
		await answer(h, 1, mk("1002"))
		await answer(h, 2, mk("1003"))
		expect(h.queue.notices).toEqual([NOT_ADDED("1001"), NOT_ADDED("1002")])
		expect(h.cart).toEqual({ 1003: 1 })
		expect(h.queue.pending).toBe(0)
	})

	it("Q15 a hold keeps a found product waiting even when no window is open, and clear leaves it in the notices", async () => {
		const h = make()
		h.queue.hold()
		h.queue.enqueue("1001", false)
		await settle()
		await answer(h, 0, mk("1001"))
		expect(h.calls).toEqual([])
		expect(h.queue.pending).toBe(1)
		h.blocked.value = true
		await settle()
		h.blocked.value = false
		await settle()
		expect(h.calls).toEqual([])
		expect(h.queue.pending).toBe(1)
		h.queue.clear()
		expect(h.queue.pending).toBe(0)
		expect(h.queue.notices).toEqual([NOT_ADDED("1001")])
		await settle()
		expect(h.calls).toEqual([])
		expect(h.cart).toEqual({})
		expect(h.queue.notices).toEqual([NOT_ADDED("1001")])
	})

	it("Q16 with two holds, releasing the first one twice does not release the second; releasing both enters 1", async () => {
		const h = make()
		const first = h.queue.hold()
		const second = h.queue.hold()
		h.queue.enqueue("1001", false)
		await settle()
		await answer(h, 0, mk("1001"))
		first()
		first()
		await settle()
		expect(h.calls).toEqual([])
		expect(h.queue.pending).toBe(1)
		second()
		await settle()
		expect(h.calls).toEqual(["1001"])
		expect(h.cart).toEqual({ 1001: 1 })
		expect(h.queue.pending).toBe(0)
		expect(h.queue.notices).toEqual([])
	})
})
