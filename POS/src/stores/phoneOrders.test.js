import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Spec 099c. `call` (POST, JSON body) and `callGet` (GET) are faked.
const impl = { post: vi.fn(), get: vi.fn() }
vi.mock("@/utils/apiWrapper", () => ({
	call: (method, params) => impl.post(method, params),
	callGet: (method, params) => impl.get(method, params),
}))

const { usePhoneOrdersStore, SEND_TIMEOUT_MS } = await import("./phoneOrders")

const ORDER = { request_id: "r1", left_at: null, tickets: [{ short_code: "014" }] }
const LIST = {
	enabled: true,
	max_age_hours: 12,
	delivery_min_cents: 1000,
	orders: [ORDER],
	kitchen: [{ request_id: "t1" }],
}
const body = () => ({
	pos_profile: "P",
	lines: [{ item_code: "A", qty: 1, uom: "Nos" }],
	quoted_cents: 500,
})
// the POST errors carry `status`, the GET ones carry `response.status`
const httpError = (status) => Object.assign(new Error("boom"), { status })

beforeEach(() => {
	setActivePinia(createPinia())
	impl.post.mockReset()
	impl.get.mockReset()
})

describe("phoneOrders store", () => {
	it("S1: the list is read by GET, keeps what it had on a network error and turns off on 403 or 404", async () => {
		const store = usePhoneOrdersStore()
		await store.poll("P", true)
		await store.poll(undefined, false)
		expect(impl.get).not.toHaveBeenCalled()

		impl.get.mockResolvedValue(LIST)
		await store.poll("P", false)
		expect(impl.get).toHaveBeenLastCalledWith(
			"korvexcio.bodega.phone_order_api.get_phone_orders",
			{ pos_profile: "P" },
		)
		expect(store.enabled).toBe(true)
		expect(store.maxAgeHours).toBe(12)
		expect(store.deliveryMinCents).toBe(1000)
		expect(store.orders).toEqual([ORDER])
		expect(store.kitchen).toEqual([{ request_id: "t1" }])

		impl.get.mockRejectedValueOnce(new Error("offline"))
		await store.refreshNow("P", false)
		expect(store.enabled).toBe(true)
		expect(store.orders).toEqual([ORDER])

		// turned off: the money still to be charged stays listed
		impl.get.mockResolvedValueOnce({ ...LIST, enabled: false })
		await store.refreshNow("P", false)
		expect(store.enabled).toBe(false)
		expect(store.orders).toEqual([ORDER])

		for (const status of [403, 404]) {
			await store.refreshNow("P", false)
			impl.get.mockRejectedValueOnce({ response: { status } })
			await store.refreshNow("P", false)
			expect(store.enabled, String(status)).toBe(false)
			expect(store.orders).toEqual([])
			expect(store.kitchen).toEqual([])
		}
	})

	it("S2: two taps make one call", async () => {
		let answer
		impl.post.mockReturnValue(new Promise((resolve) => (answer = resolve)))
		const store = usePhoneOrdersStore()
		const first = store.send(body)
		await expect(store.send(body)).resolves.toEqual({ status: "busy" })
		expect(store.sending).toBe(true)
		answer({ status: "ok", order: ORDER })
		await expect(first).resolves.toEqual({ status: "ok", order: ORDER })
		expect(impl.post).toHaveBeenCalledTimes(1)
		expect(impl.post.mock.calls[0][0]).toBe(
			"korvexcio.bodega.phone_order_api.send_phone_order",
		)
		expect(store.sending).toBe(false)
		expect(store.pendingSend).toBeNull()
		expect(store.orders).toEqual([ORDER])
	})

	it("S3: after a network drop the same uuid and body travel again, whatever the cart says now", async () => {
		impl.post.mockRejectedValueOnce(new TypeError("Failed to fetch"))
		const store = usePhoneOrdersStore()
		await expect(store.send(body)).resolves.toEqual({ status: "unsure" })
		expect(store.pendingSend.unsure).toBe(true)
		const first = impl.post.mock.calls[0][1]
		expect(first.request_id).toMatch(/^[0-9a-f-]{36}$/)
		expect(first.quoted_cents).toBe(500)

		const build = vi.fn(() => ({ quoted_cents: 900 }))
		impl.post.mockResolvedValueOnce({ status: "ok", order: ORDER })
		await store.send(build)
		expect(build).not.toHaveBeenCalled()
		expect(impl.post.mock.calls[1][1]).toEqual(first)
		expect(store.pendingSend).toBeNull()
	})

	it("S4: a reason of the server drops the attempt and the next one has another uuid", async () => {
		impl.post.mockResolvedValue({ status: "below_minimum", missing_cents: 1 })
		const store = usePhoneOrdersStore()
		await expect(store.send(body)).resolves.toEqual({
			status: "below_minimum",
			missing_cents: 1,
		})
		expect(store.pendingSend).toBeNull()
		await store.send(body)
		expect(impl.post.mock.calls[1][1].request_id).not.toBe(
			impl.post.mock.calls[0][1].request_id,
		)
		expect(store.orders).toEqual([])
	})

	it("S5: after a reload the list shows the order that did arrive", async () => {
		impl.post.mockRejectedValue(new Error("offline"))
		await usePhoneOrdersStore().send(body)
		setActivePinia(createPinia())
		const store = usePhoneOrdersStore()
		expect(store.pendingSend).toBeNull()
		impl.get.mockResolvedValue(LIST)
		await store.poll("P", false)
		expect(store.orders).toEqual([ORDER])
	})

	it("S6: a list asked before a newer one, or before a send, is dropped", async () => {
		const answers = []
		impl.get.mockImplementation(() => new Promise((resolve) => answers.push(resolve)))
		const store = usePhoneOrdersStore()
		const old = store.poll("P", false)
		const fresh = store.poll("P", false)
		answers[1](LIST)
		await fresh
		answers[0]({ ...LIST, orders: [] })
		await old
		expect(store.orders).toEqual([ORDER])

		const before = store.poll("P", false)
		const added = { ...ORDER, request_id: "r2" }
		impl.post.mockResolvedValue({ status: "ok", order: added })
		await store.send(body)
		answers[2](LIST)
		await before
		expect(store.orders).toEqual([ORDER, added])

		// adding to an order replaces it in its place
		const grown = { ...ORDER, tickets: [...ORDER.tickets, { short_code: null }] }
		impl.post.mockResolvedValue({ status: "ok", order: grown })
		await store.send(body)
		expect(store.orders).toEqual([grown, added])
	})

	it("S7: 403 and 417 are refused, 408, 429 and 503 are not confirmed", async () => {
		const table = [
			[403, "refused"],
			[417, "refused"],
			[408, "unsure"],
			[429, "unsure"],
			[503, "unsure"],
		]
		for (const [status, expected] of table) {
			setActivePinia(createPinia())
			const store = usePhoneOrdersStore()
			impl.post.mockRejectedValueOnce(httpError(status))
			await expect(store.send(body), String(status)).resolves.toEqual({ status: expected })
			expect(store.pendingSend === null).toBe(expected === "refused")
			expect(store.sending).toBe(false)
		}
		// an answer without a status confirms nothing
		setActivePinia(createPinia())
		const store = usePhoneOrdersStore()
		impl.post.mockResolvedValueOnce(undefined)
		await expect(store.send(body)).resolves.toEqual({ status: "unsure" })
		expect(store.pendingSend.unsure).toBe(true)
	})

	it("S8: a 4xx on the retry of an unconfirmed send is settled by the list", async () => {
		const unconfirmed = async () => {
			setActivePinia(createPinia())
			impl.post.mockReset()
			impl.get.mockReset()
			impl.post.mockRejectedValueOnce(new Error("offline")).mockRejectedValue(httpError(403))
			const store = usePhoneOrdersStore()
			await store.send(body)
			return { store, id: store.pendingSend.payload.request_id }
		}

		// it did arrive: a ticket with that uuid is listed
		let { store, id } = await unconfirmed()
		const arrived = { ...ORDER, tickets: [{ short_code: "014", request_id: id }] }
		impl.get.mockResolvedValue({ ...LIST, orders: [arrived] })
		await expect(store.send(body)).resolves.toEqual({ status: "ok", order: arrived })
		expect(impl.get.mock.calls[0][1]).toEqual({ pos_profile: "P" })
		expect(store.pendingSend).toBeNull()
		expect(store.orders).toEqual([arrived])

		// the list was read and it is not there
		;({ store } = await unconfirmed())
		impl.get.mockResolvedValue(LIST)
		await expect(store.send(body)).resolves.toEqual({ status: "refused" })
		expect(store.pendingSend).toBeNull()

		// the list could not be read: still not confirmed, with the same uuid
		const failures = [401, 403, 404, 503].map((status) => ({ response: { status } }))
		for (const failure of [...failures, new Error("offline")]) {
			;({ store, id } = await unconfirmed())
			impl.get.mockRejectedValue(failure)
			await expect(store.send(body)).resolves.toEqual({ status: "unsure" })
			expect(store.pendingSend.unsure).toBe(true)
			expect(store.pendingSend.payload.request_id).toBe(id)
		}
	})

	it("S9: a send without an answer is given up at the limit and a late answer is ignored", async () => {
		vi.useFakeTimers()
		try {
			expect(SEND_TIMEOUT_MS).toBe(20000)
			let answer
			impl.post.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
			const store = usePhoneOrdersStore()
			const first = store.send(body)
			await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS - 1)
			expect(store.sending).toBe(true)
			await vi.advanceTimersByTimeAsync(1)
			await expect(first).resolves.toEqual({ status: "unsure" })
			expect(store.sending).toBe(false)
			answer({ status: "ok", order: ORDER })
			await vi.advanceTimersByTimeAsync(0)
			expect(store.orders).toEqual([])
			expect(store.pendingSend.unsure).toBe(true)

			// the limit covers the read of the list too
			impl.post.mockRejectedValueOnce(httpError(403))
			impl.get.mockReturnValueOnce(new Promise(() => {}))
			const second = store.send(body)
			await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS)
			await expect(second).resolves.toEqual({ status: "unsure" })
			expect(store.sending).toBe(false)
		} finally {
			vi.useRealTimers()
		}
	})

	// Spec 099c2
	const listed = async () => {
		impl.get.mockResolvedValue(LIST)
		const store = usePhoneOrdersStore()
		await store.poll("P", false)
		return store
	}

	it("S10: retry and told make one call each, read the list again and never throw", async () => {
		const store = await listed()
		const methods = [
			["retry", "retry_phone_ticket"],
			["markTold", "told_phone_ticket"],
		]
		for (const [action, method] of methods) {
			impl.post.mockReset()
			impl.get.mockClear()
			let answer
			impl.post.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
			const first = store[action]("t1")
			await expect(store[action]("t1")).resolves.toEqual({ status: "busy" })
			expect(store.busy).toEqual(["t1"])
			answer({ status: "ok" })
			await expect(first).resolves.toEqual({ status: "ok" })
			expect(impl.post.mock.calls).toEqual([
				[`korvexcio.bodega.phone_order_api.${method}`, { pos_profile: "P", ticket: "t1" }],
			])
			expect(impl.get).toHaveBeenCalledTimes(1)
			expect(store.busy).toEqual([])

			impl.post.mockRejectedValueOnce(httpError(503))
			await expect(store[action]("t1")).resolves.toEqual({ status: "failed" })
			expect(store.busy).toEqual([])
		}
	})

	it("S11: voidOrder sends a real boolean and what it says matches the list", async () => {
		let store = await listed()
		impl.post.mockResolvedValueOnce({ status: "ok" })
		// the list cannot be read afterwards: the voided order still goes
		impl.get.mockRejectedValue(new Error("offline"))
		await expect(store.voidOrder("r1", "No show", false)).resolves.toEqual({ status: "ok" })
		expect(impl.post.mock.calls[0]).toEqual([
			"korvexcio.bodega.phone_order_api.void_phone_order",
			{ pos_profile: "P", order: "r1", reason: "No show", food_made: false },
		])
		expect(store.orders).toEqual([])

		setActivePinia(createPinia())
		store = await listed()
		impl.post.mockRejectedValue(new Error("offline"))
		await expect(store.voidOrder("r1", "No show", true)).resolves.toEqual({ status: "failed" })
		expect(store.orders).toEqual([ORDER])
		impl.get.mockResolvedValue({ ...LIST, orders: [] })
		await expect(store.voidOrder("r1", "No show", true)).resolves.toEqual({
			status: "failed",
			gone: true,
		})
		expect(store.busy).toEqual([])
	})

	it("S12: a void without an answer is given up at the limit", async () => {
		vi.useFakeTimers()
		try {
			const store = await listed()
			impl.post.mockReturnValue(new Promise(() => {}))
			const voided = store.voidOrder("r1", "No show", false)
			await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS)
			await expect(voided).resolves.toEqual({ status: "failed" })
			expect(store.busy).toEqual([])
		} finally {
			vi.useRealTimers()
		}
	})

	// Spec 099d
	const LEFT = { ...ORDER, left_at: "2027-01-01 18:20:00" }

	it("M2: two taps make one call, and ok puts the order of the server in the list", async () => {
		const store = await listed()
		impl.get.mockClear()
		let answer
		impl.post.mockReturnValue(new Promise((resolve) => (answer = resolve)))
		const first = store.markLeft("r1")
		await expect(store.markLeft("r1")).resolves.toEqual({ status: "busy" })
		expect(store.busy).toEqual(["r1"])
		answer({ status: "ok", order: LEFT })
		await expect(first).resolves.toEqual({ status: "ok", order: LEFT })
		expect(impl.post.mock.calls).toEqual([
			["korvexcio.bodega.phone_order_api.mark_phone_order_left", { pos_profile: "P", order: "r1" }],
		])
		expect(store.orders).toEqual([LEFT])
		expect(impl.get).not.toHaveBeenCalled()
		expect(store.busy).toEqual([])
	})

	it("M4: a lost answer is failed; the second tap shows the time the server kept", async () => {
		const store = await listed()
		for (const failure of [new Error("offline"), httpError(403), httpError(503)]) {
			impl.post.mockRejectedValueOnce(failure)
			await expect(store.markLeft("r1")).resolves.toEqual({ status: "failed" })
			expect(store.orders).toEqual([ORDER])
			expect(store.busy).toEqual([])
		}
		for (const answer of [{ status: "failed" }, { status: "ok" }, undefined]) {
			impl.post.mockResolvedValueOnce(answer)
			await expect(store.markLeft("r1")).resolves.toEqual({ status: "failed" })
		}
		impl.post.mockResolvedValueOnce({ status: "ok", order: LEFT })
		await store.markLeft("r1")
		expect(store.orders[0].left_at).toBe("2027-01-01 18:20:00")

		vi.useFakeTimers()
		try {
			impl.post.mockReturnValueOnce(new Promise(() => {}))
			const silent = store.markLeft("r1")
			await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS)
			await expect(silent).resolves.toEqual({ status: "failed" })
			expect(store.busy).toEqual([])
		} finally {
			vi.useRealTimers()
		}
	})

	it("M5: a reason of the server comes back and the list is read again", async () => {
		for (const status of ["not_open", "not_delivery"]) {
			setActivePinia(createPinia())
			const store = await listed()
			impl.get.mockClear()
			impl.get.mockResolvedValue({ ...LIST, orders: [] })
			impl.post.mockResolvedValueOnce({ status })
			await expect(store.markLeft("r1")).resolves.toEqual({ status })
			expect(impl.get).toHaveBeenCalledTimes(1)
			expect(store.orders).toEqual([])
		}
	})
})
