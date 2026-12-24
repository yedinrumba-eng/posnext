import { matchesLine } from "@/utils/itemOptions"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 090b. The server and the storage are faked; the cart is the small part of the cart store
// the flow uses.
const { callGet } = vi.hoisted(() => ({ callGet: vi.fn() }))
vi.mock("@/utils/apiWrapper", () => ({ callGet, call: vi.fn() }))

const memory = new Map()
vi.stubGlobal("localStorage", {
	getItem: (key) => (memory.has(key) ? memory.get(key) : null),
	setItem: (key, value) => memory.set(key, String(value)),
	removeItem: (key) => memory.delete(key),
})

const { createAgeCheckFlow, useAgeCheckStore } = await import("./ageCheck")

const METHOD = "korvexcio.retail.age_check.get_age_check_setup"
const COPY = "korvexcio_age_check:P1"
const OFF = { enabled: false, minimum_age: 0, groups: [], item_codes: [] }
const ON = { enabled: true, minimum_age: 21, groups: ["Beer"], item_codes: ["SPECIAL-A"] }
const START = Date.parse("2026-12-24T12:00:00Z")

const beer = { item_code: "BEER-A", item_group: "Beer", uom: "Nos", quantity: 1 }
const beerBox = { item_code: "BEER-A", item_group: "Beer", uom: "Box", quantity: 1 }
const special = { item_code: "SPECIAL-A", item_group: "Food", uom: "Nos", korvex_choices: "key-1" }
const bread = { item_code: "BREAD-A", item_group: "Food", uom: "Nos", quantity: 1 }

const httpError = (status) => Object.assign(new Error("request failed"), { response: { status } })

function fresh() {
	setActivePinia(createPinia())
	return useAgeCheckStore()
}

async function loaded(answer = ON) {
	const store = fresh()
	callGet.mockResolvedValueOnce(answer)
	await store.load("P1", false)
	return store
}

async function make(lines) {
	const store = await loaded()
	const cart = {
		targetDoctype: "Sales Invoice",
		invoiceItems: lines.map((line) => ({ ...line })),
		ageClaim: null,
		appOrder: null,
		get isEmpty() {
			return this.invoiceItems.length === 0
		},
	}
	cart.setAgeClaim = vi.fn((value) => {
		cart.ageClaim = value
	})
	cart.removeItem = vi.fn((itemCode, uom, key) => {
		const index = cart.invoiceItems.findIndex((line) => matchesLine(line, itemCode, uom, key))
		if (index !== -1) cart.invoiceItems.splice(index, 1)
	})
	const h = { store, cart, user: "cashier@example.com" }
	h.openPayment = vi.fn()
	h.closePayment = vi.fn()
	h.flow = createAgeCheckFlow({
		store,
		cart,
		currentUser: () => h.user,
		now: () => START,
		openPayment: h.openPayment,
		closePayment: h.closePayment,
	})
	return h
}

beforeEach(() => {
	memory.clear()
	callGet.mockReset()
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(START)
})

afterEach(() => {
	vi.useRealTimers()
})

describe("age check store", () => {
	it("R1 a line is restricted by its code or its group, letter by letter, and never when off", async () => {
		const store = await loaded()
		expect(callGet).toHaveBeenCalledWith(METHOD, { pos_profile: "P1" })
		expect(store.setup).toEqual(ON)
		expect(store.isRestricted(special)).toBe(true)
		expect(store.isRestricted(beer)).toBe(true)
		expect(store.isRestricted(bread)).toBe(false)
		expect(store.isRestricted({ item_code: "special-a", item_group: "beer" })).toBe(false)
		expect(store.isRestricted({ item_code: "BREAD-A" })).toBe(false)

		const off = await loaded({ enabled: false })
		expect(off.setup).toEqual(OFF)
		expect(off.isRestricted(beer)).toBe(false)
		expect(off.isRestricted(special)).toBe(false)
	})

	it("R2 the copy is per profile, serves without internet and is ignored when broken", async () => {
		await loaded()
		expect(memory.has(COPY)).toBe(true)
		callGet.mockClear()

		const store = fresh()
		await store.load("P1", true)
		expect(store.setup).toEqual(ON)
		await store.load("P2", true)
		expect(store.setup).toEqual(OFF)
		await store.load("", false)
		expect(store.setup).toEqual(OFF)
		expect(callGet).not.toHaveBeenCalled()

		memory.set("korvexcio_age_check:P3", "{")
		await store.load("P3", true)
		expect(store.setup).toEqual(OFF)
		memory.set("korvexcio_age_check:P4", JSON.stringify({ ...ON, minimum_age: 0 }))
		await store.load("P4", true)
		expect(store.setup).toEqual(OFF)
	})

	it("R3 errors and bad answers keep what there was; enabled false turns off and drops the copy", async () => {
		const store = await loaded()
		const copy = memory.get(COPY)
		const errors = [new TypeError("Failed to fetch"), httpError(404), httpError(500)]
		for (const error of errors) {
			callGet.mockRejectedValueOnce(error)
			await store.load("P1", false)
			expect(store.setup, error.message).toEqual(ON)
		}
		const answers = [
			null,
			{},
			{ ...ON, enabled: "yes" },
			{ enabled: true },
			{ ...ON, minimum_age: 0 },
			{ ...ON, minimum_age: 100 },
			{ ...ON, minimum_age: 21.5 },
			{ ...ON, minimum_age: "21" },
			{ ...ON, minimum_age: true },
			{ ...ON, groups: "Beer" },
			{ ...ON, groups: [1] },
			{ ...ON, item_codes: undefined },
			{ ...ON, item_codes: [null] },
		]
		for (const answer of answers) {
			callGet.mockResolvedValueOnce(answer)
			await store.load("P1", false)
			expect(store.setup, JSON.stringify(answer)).toEqual(ON)
			expect(memory.get(COPY)).toBe(copy)
		}

		callGet.mockResolvedValueOnce({ enabled: false })
		await store.load("P1", false)
		expect(store.setup).toEqual(OFF)
		expect(memory.has(COPY)).toBe(false)
	})

	it("R4 poll asks again after 10 minutes, keeps the setup meanwhile and retries a lost call", async () => {
		const idle = fresh()
		await idle.poll(false)
		expect(callGet).not.toHaveBeenCalled()

		const store = await loaded()
		const later = () => vi.setSystemTime(Date.now() + 600001)
		vi.setSystemTime(START + 599000)
		await store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(1)

		vi.setSystemTime(START + 600001)
		await store.poll(true)
		expect(callGet).toHaveBeenCalledTimes(1)
		let answer
		callGet.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					answer = resolve
				}),
		)
		const asking = store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(2)
		expect(store.setup).toEqual(ON)
		answer({ ...ON, minimum_age: 18 })
		await asking
		expect(store.setup.minimum_age).toBe(18)

		// a 404 is an answer: it waits 10 minutes
		later()
		callGet.mockRejectedValueOnce(httpError(404))
		await store.poll(false)
		await store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(3)

		// a network error is not: the next step asks
		later()
		callGet.mockRejectedValueOnce(new TypeError("Failed to fetch"))
		await store.poll(false)
		callGet.mockResolvedValueOnce(ON)
		await store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(5)
		expect(store.setup).toEqual(ON)
	})

	it("R5 a late answer for another profile is ignored", async () => {
		const store = fresh()
		let first
		callGet.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					first = resolve
				}),
		)
		const loading = store.load("P1", false)
		callGet.mockResolvedValueOnce({ ...ON, minimum_age: 18 })
		await store.load("P2", false)
		first(ON)
		await loading
		expect(store.setup).toEqual({ ...ON, minimum_age: 18 })
	})

	it("R6 poll sends nothing while a request is pending, per profile, and a failure frees it", async () => {
		const answers = []
		const hold = () =>
			callGet.mockImplementationOnce(
				() =>
					new Promise((resolve, reject) => {
						answers.push({ resolve, reject })
					}),
			)
		const later = () => vi.setSystemTime(Date.now() + 600001)
		const store = await loaded()

		later()
		hold()
		const first = store.poll(false)
		await store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(2)

		// another profile asks at once, and the old answer does not free its request
		hold()
		const loading = store.load("P2", false)
		expect(callGet).toHaveBeenCalledTimes(3)
		answers[0].resolve(ON)
		await first
		await store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(3)

		// a request that fails frees the flag
		answers[1].reject(new TypeError("Failed to fetch"))
		await loading
		callGet.mockResolvedValueOnce(ON)
		await store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(4)
	})

	it("R7 a request older than 60 s does not block, and its late answer does not win", async () => {
		const answers = []
		const hold = () =>
			callGet.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						answers.push(resolve)
					}),
			)
		const store = await loaded()

		vi.setSystemTime(START + 600001)
		hold()
		const lost = store.poll(false)
		vi.setSystemTime(START + 660001)
		await store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(2)

		vi.setSystemTime(START + 660002)
		hold()
		const next = store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(3)
		answers[1]({ ...ON, minimum_age: 18 })
		await next
		answers[0](ON)
		await lost
		expect(store.setup.minimum_age).toBe(18)
		expect(JSON.parse(memory.get(COPY)).minimum_age).toBe(18)
	})
})

describe("age check flow", () => {
	it("L1 the payment opens without a restricted line or when off; with one, the window opens", async () => {
		const plain = await make([bread])
		plain.flow.requestPayment()
		expect(plain.openPayment).toHaveBeenCalledTimes(1)
		expect(plain.flow.open.value).toBe(false)

		const h = await make([bread, beer])
		h.flow.requestPayment()
		expect(h.flow.open.value).toBe(true)
		expect(h.openPayment).not.toHaveBeenCalled()

		const off = await make([beer])
		callGet.mockResolvedValueOnce({ enabled: false })
		await off.store.load("P1", false)
		off.flow.requestPayment()
		expect(off.openPayment).toHaveBeenCalledTimes(1)
		expect(off.flow.open.value).toBe(false)
	})

	it("L2 confirm saves the user and the time and opens the payment once", async () => {
		const h = await make([beer])
		h.flow.confirm()
		expect(h.cart.setAgeClaim).not.toHaveBeenCalled()
		expect(h.openPayment).not.toHaveBeenCalled()

		h.flow.requestPayment()
		h.flow.confirm()
		h.flow.confirm()
		expect(h.cart.ageClaim).toEqual({
			user: "cashier@example.com",
			at: "2026-12-24T12:00:00.000Z",
		})
		expect(h.cart.setAgeClaim).toHaveBeenCalledTimes(1)
		expect(h.openPayment).toHaveBeenCalledTimes(1)
		expect(h.flow.open.value).toBe(false)
	})

	it("L3 remove takes out every restricted line and opens the payment only if something is left", async () => {
		const h = await make([beer, bread, beerBox, special])
		h.flow.remove()
		expect(h.cart.removeItem).not.toHaveBeenCalled()

		h.flow.requestPayment()
		h.flow.remove()
		expect(h.cart.removeItem.mock.calls).toEqual([
			["BEER-A", "Nos", ""],
			["BEER-A", "Box", ""],
			["SPECIAL-A", "Nos", "key-1"],
		])
		expect(h.cart.invoiceItems.map((line) => line.item_code)).toEqual(["BREAD-A"])
		expect(h.flow.open.value).toBe(false)
		expect(h.openPayment).toHaveBeenCalledTimes(1)
		expect(h.cart.ageClaim).toBe(null)

		const only = await make([beer])
		only.flow.requestPayment()
		only.flow.remove()
		expect(only.cart.invoiceItems).toEqual([])
		expect(only.flow.open.value).toBe(false)
		expect(only.openPayment).not.toHaveBeenCalled()
	})

	it("L4 an app order loses nothing, and a Sales Order is not asked", async () => {
		const h = await make([beer, bread])
		h.cart.appOrder = { order_id: "ORDER-1" }
		h.flow.requestPayment()
		h.flow.remove()
		expect(h.flow.open.value).toBe(false)
		expect(h.cart.removeItem).not.toHaveBeenCalled()
		expect(h.cart.invoiceItems).toHaveLength(2)
		expect(h.openPayment).not.toHaveBeenCalled()

		const order = await make([beer])
		order.cart.targetDoctype = "Sales Order"
		order.flow.requestPayment()
		expect(order.flow.open.value).toBe(false)
		expect(order.openPayment).toHaveBeenCalledTimes(1)
	})

	it("L5 one confirmation covers the whole sale, but not another user", async () => {
		const h = await make([beer])
		h.flow.requestPayment()
		h.flow.confirm()
		h.cart.invoiceItems.push({ ...special })
		h.flow.requestPayment()
		expect(h.flow.open.value).toBe(false)
		expect(h.openPayment).toHaveBeenCalledTimes(2)

		h.user = "other@example.com"
		h.flow.requestPayment()
		expect(h.flow.open.value).toBe(true)
		expect(h.openPayment).toHaveBeenCalledTimes(2)
	})

	it("L6 completing an unconfirmed payment closes it and asks first", async () => {
		const plain = await make([bread])
		expect(plain.flow.stopCompletion()).toBe(false)
		expect(plain.closePayment).not.toHaveBeenCalled()

		const h = await make([beer])
		expect(h.flow.stopCompletion()).toBe(true)
		expect(h.closePayment).toHaveBeenCalledTimes(1)
		expect(h.flow.open.value).toBe(true)

		h.flow.close()
		expect(h.flow.open.value).toBe(false)
		expect(h.cart.setAgeClaim).not.toHaveBeenCalled()
		expect(h.cart.removeItem).not.toHaveBeenCalled()

		h.flow.requestPayment()
		h.flow.confirm()
		expect(h.flow.stopCompletion()).toBe(false)
		expect(h.closePayment).toHaveBeenCalledTimes(1)
		expect(h.flow.open.value).toBe(false)
	})

	it("L7 confirming after the key was turned off opens the payment and stores nothing", async () => {
		const h = await make([beer])
		h.flow.requestPayment()
		callGet.mockResolvedValueOnce({ enabled: false })
		await h.store.load("P1", false)
		h.flow.confirm()
		expect(h.cart.setAgeClaim).not.toHaveBeenCalled()
		expect(h.cart.ageClaim).toBe(null)
		expect(h.flow.open.value).toBe(false)
		expect(h.openPayment).toHaveBeenCalledTimes(1)

		// an emptied cart has nothing to charge
		const empty = await make([beer])
		empty.flow.requestPayment()
		empty.cart.invoiceItems.splice(0)
		empty.flow.confirm()
		expect(empty.cart.setAgeClaim).not.toHaveBeenCalled()
		expect(empty.flow.open.value).toBe(false)
		expect(empty.openPayment).not.toHaveBeenCalled()
	})

	it("L8 a removal that fails closes the window, shows its error and opens no payment", async () => {
		const h = await make([beer, bread])
		h.cart.removeItem.mockImplementation(() => {
			throw new Error("removal failed")
		})
		h.flow.requestPayment()
		expect(() => h.flow.remove()).toThrow("removal failed")
		expect(h.flow.open.value).toBe(false)
		expect(h.openPayment).not.toHaveBeenCalled()
	})

	it("L9 the confirmation goes away with the last restricted line, so the next one asks", async () => {
		const h = await make([beer, bread])
		h.flow.requestPayment()
		h.flow.confirm()
		h.flow.dropStaleClaim()
		expect(h.cart.ageClaim).not.toBe(null)

		h.cart.invoiceItems.splice(0, 1)
		h.flow.dropStaleClaim()
		expect(h.cart.ageClaim).toBe(null)

		h.cart.invoiceItems.push({ ...beer })
		h.flow.requestPayment()
		expect(h.flow.open.value).toBe(true)
		expect(h.openPayment).toHaveBeenCalledTimes(1)
	})
})
