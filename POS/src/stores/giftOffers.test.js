import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 094b. The server and the storage are faked.
const { callGet } = vi.hoisted(() => ({ callGet: vi.fn() }))
vi.mock("@/utils/apiWrapper", () => ({ callGet, call: vi.fn() }))

const memory = new Map()
vi.stubGlobal("localStorage", {
	getItem: (key) => (memory.has(key) ? memory.get(key) : null),
	setItem: (key, value) => memory.set(key, String(value)),
	removeItem: (key) => memory.delete(key),
})

const { weekdayIn } = await import("@/utils/giftOffers")
const { useGiftOffersStore } = await import("./giftOffers")

const METHOD = "korvexcio.retail.gift_offers.get_gift_offers"
const PREFIX = "korvexcio_gift_offers:"
const ZONE = "America/New_York"
const NOW = "2027-01-09T17:00:00Z"
const START = Date.parse(NOW)
const DAY = 86400000
const EMPTY = { offers: [], timeZone: null, offsetMs: 0 }

const offer = (name, gift_cents = 400) => ({
	name,
	title: `Free soda ${name}`,
	weekday: 6,
	min_cents: 3000,
	gift_cents,
	triggers: ["FRY-A"],
	gifts: ["SODA-A"],
})
const FIRST = offer("GIFT-S")
const SECOND = offer("GIFT-N", 425)

const answer = (list, server_now = NOW) => ({ offers: list, time_zone: ZONE, server_now })
const gifts = (list, offsetMs = 0) => ({ offers: list, timeZone: ZONE, offsetMs })
const httpError = (status) => Object.assign(new Error("request failed"), { response: { status } })

function fresh() {
	setActivePinia(createPinia())
	return useGiftOffersStore()
}

async function loaded(profile = "P1", list = [FIRST]) {
	const store = fresh()
	callGet.mockResolvedValueOnce(answer(list))
	await store.load(profile, false)
	return store
}

// What a register without network reads for a profile
async function offline(profile) {
	const store = fresh()
	await store.load(profile, true)
	return store.gifts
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

describe("gift offers store", () => {
	it("L1: without network the copy gives the list, the zone and the difference", async () => {
		const store = fresh()
		expect(store.gifts).toEqual(EMPTY)
		await store.load("P1", true)
		expect(store.gifts).toEqual(EMPTY)
		await store.load("", false)
		expect(store.gifts).toEqual(EMPTY)
		await store.poll(false)
		expect(callGet).not.toHaveBeenCalled()

		memory.set(`${PREFIX}P1`, "{")
		expect(await offline("P1")).toEqual(EMPTY)

		memory.set(`${PREFIX}P1`, JSON.stringify({ offers: [FIRST], time_zone: ZONE, offset_ms: -5000 }))
		expect(await offline("P1")).toEqual(gifts([FIRST], -5000))
		expect(callGet).not.toHaveBeenCalled()
	})

	it("L2: a device clock three days ahead is corrected with the server hour", async () => {
		const device = START + 3 * DAY
		vi.setSystemTime(device)
		const answers = []
		const store = fresh()
		hold(answers)
		const loading = store.load("P1", false)
		// the difference is taken when the answer arrives
		vi.setSystemTime(device + 5000)
		answers[0](answer([FIRST]))
		await loading

		expect(callGet).toHaveBeenCalledWith(METHOD, { pos_profile: "P1" })
		expect(store.gifts).toEqual(gifts([FIRST], -3 * DAY - 5000))
		// Saturday of the server, not Tuesday of the device
		expect(weekdayIn(store.gifts.timeZone, Date.now() + store.gifts.offsetMs)).toBe(6)
		expect(JSON.parse(memory.get(`${PREFIX}P1`))).toEqual({
			offers: [FIRST],
			time_zone: ZONE,
			offset_ms: -3 * DAY - 5000,
		})
	})

	it("L3: a late answer is dropped", async () => {
		// of another profile
		const answers = []
		const store = fresh()
		hold(answers)
		const loading = store.load("P1", false)
		callGet.mockResolvedValueOnce(answer([SECOND]))
		await store.load("P2", false)
		answers[0](answer([FIRST]))
		await loading
		expect(store.gifts).toEqual(gifts([SECOND]))
		expect((await offline("P2")).offers).toEqual([SECOND])

		// of an older request of the same profile, taken as lost after 60 s
		const same = await loaded("P1")
		vi.setSystemTime(START + 600001)
		hold(answers)
		const lost = same.poll(false)
		vi.setSystemTime(START + 660002)
		callGet.mockResolvedValueOnce(answer([SECOND]))
		await same.poll(false)
		answers[1](answer([FIRST]))
		await lost
		expect(same.gifts.offers).toEqual([SECOND])
		expect((await offline("P1")).offers).toEqual([SECOND])
	})

	it("L4: a 404 or a strange answer keeps what there was", async () => {
		const store = await loaded()
		const errors = [new TypeError("Failed to fetch"), httpError(404), httpError(500)]
		for (const error of errors) {
			callGet.mockRejectedValueOnce(error)
			await expect(store.load("P1", false)).resolves.toBeUndefined()
			expect(store.gifts, error.message).toEqual(gifts([FIRST]))
		}
		const strange = [
			null,
			{},
			[],
			"text",
			{ offers: "x" },
			{ offers: [], time_zone: "Nowhere/City", server_now: NOW },
			{ offers: [], time_zone: ZONE, server_now: "soon" },
		]
		for (const raw of strange) {
			callGet.mockResolvedValueOnce(raw)
			await store.load("P1", false)
			expect(store.gifts, JSON.stringify(raw)).toEqual(gifts([FIRST]))
		}
		expect(await offline("P1")).toEqual(gifts([FIRST]))

		// an old server without the method: no gift
		const old = fresh()
		callGet.mockRejectedValueOnce(httpError(404))
		await old.load("P9", false)
		expect(old.gifts).toEqual(EMPTY)
	})

	it("L5: the copy is kept for each profile and asked again after 10 minutes", async () => {
		await loaded("P1")
		await loaded("P2", [SECOND])
		callGet.mockClear()
		expect((await offline("P1")).offers).toEqual([FIRST])
		expect((await offline("P2")).offers).toEqual([SECOND])
		expect(await offline("P3")).toEqual(EMPTY)
		expect(callGet).not.toHaveBeenCalled()

		// an empty list is an answer: the gift that was turned off does not come back
		await loaded("P1", [])
		expect((await offline("P1")).offers).toEqual([])

		const store = await loaded("P1")
		callGet.mockClear()
		callGet.mockResolvedValue(answer([SECOND], "2027-01-09T17:10:00.001Z"))
		vi.setSystemTime(START + 599000)
		await store.poll(false)
		vi.setSystemTime(START + 600001)
		await store.poll(true)
		expect(callGet).not.toHaveBeenCalled()
		await store.poll(false)
		expect(callGet).toHaveBeenCalledTimes(1)
		expect(store.gifts).toEqual(gifts([SECOND]))
	})
})
