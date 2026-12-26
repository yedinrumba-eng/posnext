import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 092b. The server and the storage are faked.
const { callGet } = vi.hoisted(() => ({ callGet: vi.fn() }))
vi.mock("@/utils/apiWrapper", () => ({ callGet, call: vi.fn() }))

const memory = new Map()
vi.stubGlobal("localStorage", {
	getItem: (key) => (memory.has(key) ? memory.get(key) : null),
	setItem: (key, value) => memory.set(key, String(value)),
	removeItem: (key) => memory.delete(key),
})

const { useQuantityOffersStore } = await import("./quantityOffers")

const METHOD = "korvexcio.retail.quantity_offers.get_quantity_offers"
const PREFIX = "korvexcio_quantity_offers:"
const START = Date.parse("2026-01-15T12:00:00Z")

const offer = (name, price_cents = 200) => ({
	name,
	title: `3 for ${price_cents}`,
	size: 3,
	price_cents,
	unit_cents: 79,
	valid_from: null,
	valid_upto: null,
	codes: ["CHIP-A", "CHIP-B"],
})
const FIRST = offer("OFFER-S")
const SECOND = offer("OFFER-N", 225)

const httpError = (status) => Object.assign(new Error("request failed"), { response: { status } })

function fresh() {
	setActivePinia(createPinia())
	return useQuantityOffersStore()
}

async function loaded(profile = "P1", list = [FIRST]) {
	const store = fresh()
	callGet.mockResolvedValueOnce({ offers: list })
	await store.load(profile, false)
	return store
}

// What a register without network reads for a profile
async function offlineList(profile) {
	const store = fresh()
	await store.load(profile, true)
	return store.offers
}

const hold = (answers) =>
	callGet.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				answers.push(resolve)
			}),
	)

beforeEach(() => {
	memory.clear()
	callGet.mockReset()
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(START)
})

afterEach(() => {
	vi.useRealTimers()
})

describe("quantity offers store", () => {
	it("S1: without network and without a copy the list is empty", async () => {
		const store = fresh()
		expect(store.offers).toEqual([])
		await store.load("P1", true)
		expect(store.offers).toEqual([])
		await store.load("", false)
		expect(store.offers).toEqual([])
		await store.poll(false)
		expect(callGet).not.toHaveBeenCalled()

		memory.set(`${PREFIX}P1`, "{")
		expect(await offlineList("P1")).toEqual([])
	})

	it("S2: the copy is kept for each profile", async () => {
		const store = await loaded("P1")
		expect(callGet).toHaveBeenCalledWith(METHOD, { pos_profile: "P1" })
		expect(store.offers).toEqual([FIRST])
		expect(memory.has(`${PREFIX}P1`)).toBe(true)
		await loaded("P2", [SECOND])
		callGet.mockClear()

		expect(await offlineList("P1")).toEqual([FIRST])
		expect(await offlineList("P2")).toEqual([SECOND])
		expect(await offlineList("P3")).toEqual([])
		expect(callGet).not.toHaveBeenCalled()

		// an empty list is an answer: the offers that were turned off do not come back
		await loaded("P1", [])
		expect(await offlineList("P1")).toEqual([])
	})

	it("S3: poll takes the new list after 10 minutes", async () => {
		const store = await loaded()
		callGet.mockResolvedValue({ offers: [SECOND] })

		vi.setSystemTime(START + 599000)
		await store.poll(false)
		vi.setSystemTime(START + 600001)
		await store.poll(true)
		expect(callGet).toHaveBeenCalledTimes(1)
		expect(store.offers).toEqual([FIRST])

		await store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(2)
		expect(store.offers).toEqual([SECOND])
		expect(await offlineList("P1")).toEqual([SECOND])
	})

	it("S4: a late answer is dropped", async () => {
		// of another profile
		const answers = []
		const store = fresh()
		hold(answers)
		const loading = store.load("P1", false)
		callGet.mockResolvedValueOnce({ offers: [SECOND] })
		await store.load("P2", false)
		answers[0]({ offers: [FIRST] })
		await loading
		expect(store.offers).toEqual([SECOND])
		expect(await offlineList("P2")).toEqual([SECOND])

		// of an older request of the same profile, taken as lost after 60 s
		const same = await loaded("P1")
		vi.setSystemTime(START + 600001)
		hold(answers)
		const lost = same.poll(false)
		vi.setSystemTime(START + 660002)
		callGet.mockResolvedValueOnce({ offers: [SECOND] })
		await same.poll(false)
		answers[1]({ offers: [FIRST] })
		await lost
		expect(same.offers).toEqual([SECOND])
		expect(await offlineList("P1")).toEqual([SECOND])
	})

	it("S5: an error or a strange answer keeps what there was", async () => {
		const store = await loaded()
		const errors = [new TypeError("Failed to fetch"), httpError(404), httpError(500)]
		for (const error of errors) {
			callGet.mockRejectedValueOnce(error)
			await expect(store.load("P1", false)).resolves.toBeUndefined()
			expect(store.offers, error.message).toEqual([FIRST])
		}
		for (const answer of [null, {}, [], "text", { offers: "x" }]) {
			callGet.mockResolvedValueOnce(answer)
			await store.load("P1", false)
			expect(store.offers, JSON.stringify(answer)).toEqual([FIRST])
		}
		expect(await offlineList("P1")).toEqual([FIRST])
	})
})
