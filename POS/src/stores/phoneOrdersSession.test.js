import { endSession, onSessionEnd } from "@/utils/sessionEnd"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Spec 099c3, round 1. The end of a session and the retry over an order that is not open any more.
const get = vi.fn()
const post = vi.fn()
vi.mock("@/utils/apiWrapper", () => ({
	call: (...args) => post(...args),
	callGet: (...args) => get(...args),
}))

import { usePhoneOrdersStore } from "./phoneOrders"

const order = (request_id, over = {}) => ({ request_id, status: "Open", tickets: [], ...over })
const list = (...ids) => ({
	enabled: true,
	max_age_hours: 12,
	delivery_min_cents: 500,
	orders: ids.map((id) => order(id)),
	kitchen: [{ request_id: "t1", status: "Fallido" }],
})
const ids = (store) => store.orders.map((entry) => entry.request_id)
const deferred = () => {
	let done
	const promise = new Promise((resolve) => (done = resolve))
	return { promise, done }
}

function expectEmpty(store) {
	expect(store.enabled).toBe(false)
	expect(store.maxAgeHours).toBe(0)
	expect(store.deliveryMinCents).toBe(0)
	expect(store.orders).toEqual([])
	expect(store.kitchen).toEqual([])
	expect(store.pendingSend).toBeNull()
	expect(store.sending).toBe(false)
	expect(store.busy).toEqual([])
}

beforeEach(() => {
	setActivePinia(createPinia())
	get.mockReset()
	post.mockReset()
})

describe("the session of the cashier ends", () => {
	it("S1: nothing stays, and no late answer fills it again", async () => {
		const store = usePhoneOrdersStore()
		get.mockResolvedValue(list("a"))
		await store.refreshNow("P", false)

		const read = deferred()
		const sent = deferred()
		const left = deferred()
		get.mockReturnValueOnce(read.promise)
		post.mockReturnValueOnce(sent.promise).mockReturnValueOnce(left.promise)
		const reading = store.refreshNow("P", false)
		const sending = store.send(() => ({ pos_profile: "P" }))
		const leaving = store.markLeft("a")

		endSession()
		expectEmpty(store)
		read.done(list("a"))
		sent.done({ status: "ok", order: order("b") })
		left.done({ status: "ok", order: order("a") })
		await reading
		expect(await sending).toEqual({ status: "busy" })
		await leaving
		expectEmpty(store)
	})

	it("S2: a send or a void that fails late asks nothing and keeps nothing", async () => {
		const store = usePhoneOrdersStore()
		get.mockResolvedValue(list("a"))
		await store.refreshNow("P", false)
		const sent = deferred()
		const voided = deferred()
		post.mockReturnValueOnce(sent.promise).mockReturnValueOnce(voided.promise)
		const sending = store.send(() => ({ pos_profile: "P" }))
		const voiding = store.voidOrder("a", "no show", false)

		endSession()
		get.mockClear()
		sent.done(Promise.reject(new Error("network")))
		voided.done({ status: "ok" })
		expect(await sending).toEqual({ status: "busy" })
		await voiding
		expect(get).not.toHaveBeenCalled()
		expectEmpty(store)
	})

	it("S3: sign out and cashier switch both end it", () => {
		const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8")
		expect(read("../composables/useCashierSwitch.js")).toMatch(/cart\.clearCart\(\)\s+endSession\(\)/)
		expect(read("../data/session.js").match(/^\t+endSession\(\)/gm)).toHaveLength(2)
	})
})

describe("the id-check settings of the register", () => {
	const settings = (over) => ({ ...list("a"), ...over })
	const read = async (store, answer) => {
		get.mockResolvedValue(answer)
		await store.refreshNow("P", false)
		return [store.idCheckGroups, store.idCheckAge]
	}

	it("S7: kept as sent; missing or malformed gives no group and 21", async () => {
		const store = usePhoneOrdersStore()
		const good = settings({ id_check_groups: ["Group A"], id_check_age: 18 })
		expect(await read(store, good)).toEqual([["Group A"], 18])
		expect(await read(store, list("a"))).toEqual([[], 21])
		for (const id_check_groups of ["Group A", ["Group A", 1], null, {}]) {
			expect((await read(store, settings({ id_check_groups })))[0]).toEqual([])
		}
		for (const id_check_age of [17, 100, 20.5, "30", null]) {
			expect((await read(store, settings({ id_check_age })))[1]).toBe(21)
		}
		expect(await read(store, settings({ id_check_age: 99 }))).toEqual([[], 99])
	})

	it("S8: a 403, a 404 and the end of the session drop them", async () => {
		const store = usePhoneOrdersStore()
		const good = settings({ id_check_groups: ["Group A"], id_check_age: 30 })
		for (const status of [403, 404]) {
			await read(store, good)
			get.mockRejectedValue(Object.assign(new Error("off"), { response: { status } }))
			await store.refreshNow("P", false)
			expect([store.idCheckGroups, store.idCheckAge]).toEqual([[], 21])
		}
		await read(store, good)
		endSession()
		expect([store.idCheckGroups, store.idCheckAge]).toEqual([[], 21])
	})
})

describe("every end of a session", () => {
	it("S5: a dead session ends it before going to Login", () => {
		const main = readFileSync(fileURLToPath(new URL("../main.js", import.meta.url)), "utf8")
		const start = main.indexOf("goToLogin: async () => {")
		const body = main.slice(start, main.indexOf("getCartItems", start))
		expect(body).toContain("endSession()")
		expect(body.indexOf("endSession()")).toBeLessThan(body.indexOf("router.replace("))
	})

	it("S6: a cleaner that throws stops neither the others nor the caller", () => {
		const after = vi.fn()
		const console_ = ["log", "warn", "error"].map((name) => vi.spyOn(console, name))
		onSessionEnd("test-broken", () => {
			throw new Error("private")
		})
		onSessionEnd("test-after", after)
		expect(() => endSession()).not.toThrow()
		expect(after).toHaveBeenCalledTimes(1)
		for (const spy of console_) {
			expect(spy).not.toHaveBeenCalled()
			spy.mockRestore()
		}
		onSessionEnd("test-broken", () => {})
		onSessionEnd("test-after", () => {})
	})
})

describe("a retry over an order that is not open any more", () => {
	it("S4: the charged or voided order does not come back to the list", async () => {
		const store = usePhoneOrdersStore()
		for (const status of ["Charged", "Voided"]) {
			get.mockResolvedValue(list("a"))
			await store.refreshNow("P", false)
			post.mockResolvedValue({ status: "ok", order: order("a", { status }) })
			expect((await store.send(() => ({}))).status).toBe("ok")
			expect(ids(store)).toEqual([])
		}
	})
})
