// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils"
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { defineComponent, h } from "vue"

const mocks = vi.hoisted(() => ({
	clearCart: vi.fn(),
	ensureCSRFToken: vi.fn(),
	filterQueue: vi.fn(),
	queue: { rows: [] },
	replace: vi.fn(),
	resetAllDialogs: vi.fn(),
	resetUser: vi.fn(),
	sessionUser: vi.fn(),
	showWarning: vi.fn(),
	sync: { isOffline: false },
}))

vi.mock("@/router", () => ({
	default: { replace: mocks.replace },
}))

vi.mock("@/data/session", async () => {
	const { reactive } = await import("vue")
	return {
		session: reactive({ user: "a@x" }),
		sessionUser: mocks.sessionUser,
	}
})

vi.mock("@/data/user", () => ({
	userResource: { reset: mocks.resetUser },
}))

vi.mock("@/utils/csrf", () => ({
	ensureCSRFToken: mocks.ensureCSRFToken,
}))

vi.mock("@/utils/offline/db", () => ({
	db: { invoice_queue: { filter: mocks.filterQueue } },
}))

vi.mock("@/stores/posSync", () => ({
	usePOSSyncStore: () => mocks.sync,
}))

vi.mock("@/stores/posCart", () => ({
	usePOSCartStore: () => ({ clearCart: mocks.clearCart }),
}))

vi.mock("@/stores/posUI", () => ({
	usePOSUIStore: () => ({ resetAllDialogs: mocks.resetAllDialogs }),
}))

vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showWarning: mocks.showWarning }),
}))

import { session } from "@/data/session"
import {
	ACTIVITY_EVENTS,
	IDLE_KEY,
	IDLE_LIMIT_MS,
	IDLE_TICK_MS,
	LOGOUT_URL,
	PIN_REGISTER_KEY,
	QUEUE_READ_TIMEOUT_MS,
	confirmServerLogout,
	isPinRegister,
	rememberPinRegister,
	switchBlock,
	switchMessage,
	withTimeout,
} from "@/utils/pinRegister"
import { PIN_TIMEOUT_MS } from "@/utils/pinLogin"
import { useCashierSwitch } from "./useCashierSwitch"

globalThis.__ = (text) => text

enableAutoUnmount(afterEach)

const K30 = "No connection. Switching cashier needs a connection."
const K31 = "Offline sales are not synced yet. Sync them before switching cashier."
const K32 = "Could not sign out on the server. Check the connection and try again."
const K33 = "Could not read the offline sales on this register. Reload the page and try again."
const ELEVEN_MINUTES = 11 * 60000

function memoryStorage(initial = {}) {
	const data = new Map(Object.entries(initial))
	return {
		getItem: (key) => (data.has(key) ? data.get(key) : null),
		setItem: (key, value) => {
			data.set(key, String(value))
		},
		removeItem: (key) => {
			data.delete(key)
		},
	}
}

function throwingStorage() {
	const boom = () => {
		throw new Error("storage blocked")
	}
	return { getItem: boom, setItem: boom, removeItem: boom }
}

function markedStorage(extra = {}) {
	return memoryStorage({ [PIN_REGISTER_KEY]: "1", ...extra })
}

function okFetch() {
	return vi.fn().mockResolvedValue({ ok: true, status: 200 })
}

function queueFromRows() {
	mocks.filterQueue.mockImplementation((predicate) => ({
		toArray: async () => mocks.queue.rows.filter(predicate),
	}))
}

function mountSwitch(options) {
	let api
	const Probe = defineComponent({
		setup() {
			api = useCashierSwitch(options)
			return () => h("div")
		},
	})
	const wrapper = mount(Probe)
	return { wrapper, api }
}

function deferred() {
	let resolve
	const promise = new Promise((resolvePromise) => {
		resolve = resolvePromise
	})
	return { promise, resolve }
}

async function settle() {
	for (let i = 0; i < 20; i += 1) {
		await Promise.resolve()
	}
}

function setVisibility(state) {
	Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
}

describe("useCashierSwitch", () => {
	beforeEach(() => {
		vi.resetAllMocks()
		mocks.sync = { isOffline: false }
		mocks.queue.rows = []
		queueFromRows()
		mocks.sessionUser.mockReturnValue(null)
		session.user = "a@x"
		window.csrf_token = undefined
	})

	afterEach(() => {
		vi.useRealTimers()
		vi.restoreAllMocks()
		delete document.visibilityState
		window.csrf_token = undefined
	})

	it("060e: register mark follows the probe", () => {
		const storage = memoryStorage()
		rememberPinRegister("ok", storage)
		expect(storage.getItem(PIN_REGISTER_KEY)).toBe("1")
		expect(isPinRegister(storage)).toBe(true)

		rememberPinRegister("disabled", storage)
		expect(storage.getItem(PIN_REGISTER_KEY)).toBeNull()
		expect(isPinRegister(storage)).toBe(false)

		rememberPinRegister("device_locked", storage)
		expect(storage.getItem(PIN_REGISTER_KEY)).toBe("1")
		for (const kind of ["offline", "rate_limited", "server_error", "cross_site"]) {
			rememberPinRegister(kind, storage)
			expect(storage.getItem(PIN_REGISTER_KEY)).toBe("1")
		}

		rememberPinRegister("device_invalid", storage)
		expect(storage.getItem(PIN_REGISTER_KEY)).toBeNull()
		for (const kind of ["offline", "rate_limited", "server_error", "cross_site"]) {
			rememberPinRegister(kind, storage)
			expect(storage.getItem(PIN_REGISTER_KEY)).toBeNull()
		}

		expect(isPinRegister(memoryStorage({ [PIN_REGISTER_KEY]: "yes" }))).toBe(false)
		expect(() => rememberPinRegister("ok", throwingStorage())).not.toThrow()
		expect(() => rememberPinRegister("disabled", throwingStorage())).not.toThrow()
		expect(() => rememberPinRegister("ok", null)).not.toThrow()
		expect(isPinRegister(throwingStorage())).toBe(false)
		expect(isPinRegister(null)).toBe(false)
	})

	it("060e: switch blocks offline or with unsynced sales", () => {
		expect(switchBlock(false, [])).toBeNull()
		expect(switchBlock(true, [])).toBe("offline")
		expect(switchBlock(undefined, [])).toBe("offline")
		expect(switchBlock(false, [{}])).toBe("queue")
		expect(switchBlock(false, null)).toBe("queue_unreadable")
	})

	it("060e: server logout counts only a 2xx answer", async () => {
		const json = vi.fn()
		const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200, json })
		expect(await confirmServerLogout({ fetchImpl, csrfToken: "test-only-token" })).toBe(true)
		expect(json).not.toHaveBeenCalled()
		expect(LOGOUT_URL).toBe("/api/method/logout")
		const [url, init] = fetchImpl.mock.calls[0]
		expect(url).toBe(LOGOUT_URL)
		expect(init.method).toBe("POST")
		expect(init.credentials).toBe("same-origin")
		expect(init.cache).toBe("no-store")
		expect(init.redirect).toBe("error")
		expect(init.signal).toBeInstanceOf(AbortSignal)
		expect(init.headers).toEqual({
			Accept: "application/json",
			"X-Frappe-CSRF-Token": "test-only-token",
		})

		for (const status of [400, 403, 500]) {
			const failing = vi.fn().mockResolvedValue({ ok: false, status })
			expect(await confirmServerLogout({ fetchImpl: failing, csrfToken: "test-only-token" })).toBe(
				false,
			)
		}

		const rejecting = vi.fn().mockRejectedValue(new TypeError("network down"))
		expect(await confirmServerLogout({ fetchImpl: rejecting })).toBe(false)

		const hanging = vi.fn(
			(_url, options) =>
				new Promise((_resolve, reject) => {
					options.signal.addEventListener("abort", () => reject(new Error("aborted")))
				}),
		)
		expect(await confirmServerLogout({ fetchImpl: hanging, timeoutMs: 5 })).toBe(false)

		for (const csrfToken of ["{{ csrf_token }}", "", undefined, 42]) {
			const plain = okFetch()
			expect(await confirmServerLogout({ fetchImpl: plain, csrfToken })).toBe(true)
			expect(plain.mock.calls[0][1].headers).toEqual({ Accept: "application/json" })
		}
	})

	it("060e: messages for each blocked result", () => {
		const translate = (text) => text
		expect(switchMessage("offline", translate)).toBe(K30)
		expect(switchMessage("queue", translate)).toBe(K31)
		expect(switchMessage("logout_failed", translate)).toBe(K32)
		expect(switchMessage("queue_unreadable", translate)).toBe(K33)
		for (const result of ["switched", "off", "busy", undefined]) {
			expect(switchMessage(result, translate)).toBe("")
		}
	})

	it("060e: without the mark nothing is wired", async () => {
		const addListener = vi.spyOn(window, "addEventListener")
		const addDocumentListener = vi.spyOn(document, "addEventListener")
		const startTimer = vi.spyOn(globalThis, "setInterval")
		const fetchImpl = vi.fn()
		const { api } = mountSwitch({ storage: memoryStorage(), fetchImpl })

		expect(api.pinRegister).toBe(false)
		const activity = addListener.mock.calls.filter(([type]) => ACTIVITY_EVENTS.includes(type))
		expect(activity).toHaveLength(0)
		const visibility = addDocumentListener.mock.calls.filter(
			([type]) => type === "visibilitychange",
		)
		expect(visibility).toHaveLength(0)
		expect(startTimer.mock.calls.filter((call) => call[1] === IDLE_TICK_MS)).toHaveLength(0)

		expect(await api.switchCashier("manual")).toBe("off")
		expect(await api.switchCashier("idle")).toBe("off")
		expect(fetchImpl).not.toHaveBeenCalled()
		expect(mocks.filterQueue).not.toHaveBeenCalled()
		expect(mocks.replace).not.toHaveBeenCalled()
		expect(mocks.showWarning).not.toHaveBeenCalled()
	})

	it("060e: manual switch signs out and goes to the PIN screen", async () => {
		const order = []
		mocks.filterQueue.mockImplementation((predicate) => ({
			toArray: async () => {
				order.push("queue")
				return mocks.queue.rows.filter(predicate)
			},
		}))
		mocks.ensureCSRFToken.mockImplementation(async () => {
			order.push("csrf")
			window.csrf_token = "test-only-token"
		})
		const fetchImpl = vi.fn(async () => {
			order.push("fetch")
			return { ok: true, status: 200 }
		})
		mocks.clearCart.mockImplementation(() => order.push("cart"))
		mocks.resetAllDialogs.mockImplementation(() => order.push("dialogs"))
		mocks.resetUser.mockImplementation(() => order.push("user"))
		mocks.replace.mockImplementation(async () => {
			order.push(session.user === null ? "route" : "route-with-user")
		})
		mocks.queue.rows = [{ synced: true }]
		const { api } = mountSwitch({ storage: markedStorage(), fetchImpl })
		expect(api.pinRegister).toBe(true)

		expect(await api.switchCashier("manual")).toBe("switched")
		expect(order).toEqual(["queue", "csrf", "fetch", "cart", "dialogs", "user", "route"])
		expect(mocks.ensureCSRFToken).toHaveBeenCalledWith({ silent: true })
		expect(fetchImpl.mock.calls[0][1].headers["X-Frappe-CSRF-Token"]).toBe("test-only-token")
		expect(mocks.replace).toHaveBeenCalledWith({ name: "Login" })
		expect(session.user).toBeNull()
		expect(mocks.showWarning).not.toHaveBeenCalled()
		expect(api.switching.value).toBe(false)

		session.user = "a@x"
		mocks.ensureCSRFToken.mockRejectedValueOnce(new Error("csrf down"))
		expect(await api.switchCashier("manual")).toBe("switched")
		expect(fetchImpl).toHaveBeenCalledTimes(2)
	})

	it("060e: offline or queued sales keep the session and warn", async () => {
		const fetchImpl = okFetch()
		const { api } = mountSwitch({ storage: markedStorage(), fetchImpl })

		mocks.sync.isOffline = true
		expect(await api.switchCashier("manual")).toBe("offline")
		expect(mocks.showWarning).toHaveBeenLastCalledWith(K30)

		mocks.sync.isOffline = false
		mocks.queue.rows = [{ synced: true }, { synced: false, sync_failed: true }]
		expect(await api.switchCashier("manual")).toBe("queue")
		expect(mocks.showWarning).toHaveBeenLastCalledWith(K31)

		expect(mocks.showWarning).toHaveBeenCalledTimes(2)
		expect(fetchImpl).not.toHaveBeenCalled()
		expect(mocks.clearCart).not.toHaveBeenCalled()
		expect(mocks.replace).not.toHaveBeenCalled()
		expect(session.user).toBe("a@x")
		expect(api.switching.value).toBe(false)
	})

	it("060e: unconfirmed logout keeps the session", async () => {
		const failing = vi.fn().mockResolvedValue({ ok: false, status: 500 })
		const first = mountSwitch({ storage: markedStorage(), fetchImpl: failing })
		expect(await first.api.switchCashier("manual")).toBe("logout_failed")
		expect(mocks.showWarning).toHaveBeenLastCalledWith(K32)

		mocks.sessionUser.mockReturnValue("a@x")
		const second = mountSwitch({ storage: markedStorage(), fetchImpl: okFetch() })
		expect(await second.api.switchCashier("manual")).toBe("logout_failed")
		expect(mocks.showWarning).toHaveBeenLastCalledWith(K32)

		expect(mocks.showWarning).toHaveBeenCalledTimes(2)
		expect(mocks.clearCart).not.toHaveBeenCalled()
		expect(mocks.resetAllDialogs).not.toHaveBeenCalled()
		expect(mocks.resetUser).not.toHaveBeenCalled()
		expect(mocks.replace).not.toHaveBeenCalled()
		expect(session.user).toBe("a@x")
	})

	it("060e: a second click while switching is ignored", async () => {
		const pending = deferred()
		const fetchImpl = vi.fn(() => pending.promise)
		const { api } = mountSwitch({ storage: markedStorage(), fetchImpl })

		const first = api.switchCashier("manual")
		await flushPromises()
		expect(fetchImpl).toHaveBeenCalledTimes(1)
		expect(api.switching.value).toBe(true)
		expect(await api.switchCashier("manual")).toBe("busy")

		pending.resolve({ ok: true, status: 200 })
		expect(await first).toBe("switched")
		expect(fetchImpl).toHaveBeenCalledTimes(1)
		expect(api.switching.value).toBe(false)
	})

	it("060e: ten idle minutes switch and activity resets the clock", async () => {
		vi.useFakeTimers()
		expect(IDLE_LIMIT_MS).toBe(600000)

		const quiet = okFetch()
		const idle = mountSwitch({ storage: markedStorage(), fetchImpl: quiet })
		await vi.advanceTimersByTimeAsync(599000)
		await settle()
		expect(quiet).not.toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(1000)
		await settle()
		expect(quiet).toHaveBeenCalledTimes(1)
		expect(mocks.replace).toHaveBeenCalledWith({ name: "Login" })
		expect(mocks.showWarning).not.toHaveBeenCalled()
		idle.wrapper.unmount()

		mocks.replace.mockClear()
		session.user = "a@x"
		const touched = okFetch()
		mountSwitch({ storage: markedStorage(), fetchImpl: touched })
		await vi.advanceTimersByTimeAsync(300000)
		window.dispatchEvent(new Event("pointerdown"))
		await vi.advanceTimersByTimeAsync(599000)
		await settle()
		expect(touched).not.toHaveBeenCalled()
		expect(mocks.replace).not.toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(1000)
		await settle()
		expect(touched).toHaveBeenCalledTimes(1)
		expect(mocks.replace).toHaveBeenCalledWith({ name: "Login" })
	})

	it("060e: idle lock waits for connection and an empty queue", async () => {
		vi.useFakeTimers()
		const fetchImpl = okFetch()
		mocks.sync.isOffline = true
		mountSwitch({ storage: markedStorage(), fetchImpl })

		await vi.advanceTimersByTimeAsync(IDLE_LIMIT_MS)
		await settle()
		expect(mocks.filterQueue).toHaveBeenCalled()
		expect(fetchImpl).not.toHaveBeenCalled()

		mocks.sync.isOffline = false
		mocks.queue.rows = [{ synced: false }]
		await vi.advanceTimersByTimeAsync(IDLE_TICK_MS)
		await settle()
		expect(fetchImpl).not.toHaveBeenCalled()
		expect(mocks.replace).not.toHaveBeenCalled()
		expect(mocks.showWarning).not.toHaveBeenCalled()

		mocks.queue.rows = []
		await vi.advanceTimersByTimeAsync(IDLE_TICK_MS)
		await settle()
		expect(fetchImpl).toHaveBeenCalledTimes(1)
		expect(mocks.replace).toHaveBeenCalledWith({ name: "Login" })
		expect(mocks.showWarning).not.toHaveBeenCalled()
	})

	it("060e: unmount removes the timer and listeners", () => {
		const addListener = vi.spyOn(window, "addEventListener")
		const removeListener = vi.spyOn(window, "removeEventListener")
		const addDocumentListener = vi.spyOn(document, "addEventListener")
		const removeDocumentListener = vi.spyOn(document, "removeEventListener")
		const startTimer = vi.spyOn(globalThis, "setInterval")
		const stopTimer = vi.spyOn(globalThis, "clearInterval")
		const { wrapper } = mountSwitch({ storage: markedStorage(), fetchImpl: okFetch() })

		const added = addListener.mock.calls.filter(([type]) => ACTIVITY_EVENTS.includes(type))
		expect(added.map(([type]) => type)).toEqual(ACTIVITY_EVENTS)
		for (const call of added) {
			expect(call[2]).toEqual({ capture: true, passive: true })
		}
		const visible = addDocumentListener.mock.calls.filter(([type]) => type === "visibilitychange")
		expect(visible).toHaveLength(1)
		const timerIndex = startTimer.mock.calls.findIndex((call) => call[1] === IDLE_TICK_MS)
		expect(timerIndex).toBeGreaterThanOrEqual(0)
		const timerId = startTimer.mock.results[timerIndex].value

		wrapper.unmount()
		const removed = removeListener.mock.calls.filter(([type]) => ACTIVITY_EVENTS.includes(type))
		expect(removed).toHaveLength(ACTIVITY_EVENTS.length)
		for (const [type, handler] of added) {
			expect(removed).toContainEqual([type, handler, { capture: true }])
		}
		const removedVisible = removeDocumentListener.mock.calls.filter(
			([type]) => type === "visibilitychange",
		)
		expect(removedVisible).toHaveLength(1)
		expect(removedVisible[0][1]).toBe(visible[0][1])
		expect(stopTimer).toHaveBeenCalledWith(timerId)
	})

	it("060e: POSSale wires the switch only in PIN mode", () => {
		const here = dirname(fileURLToPath(import.meta.url))
		const source = readFileSync(resolve(here, "../pages/POSSale.vue"), "utf8")
		expect(source).toContain("useCashierSwitch()")
		expect(source).toContain("data-switch-cashier")
		expect(source).toContain('v-if="isPinRegisterMode"')
		expect(source.split("session.logout.submit()").length - 1).toBe(2)
	})

	it("060e: queue read fails closed and ignores the store", async () => {
		const loadPendingInvoices = vi.fn().mockResolvedValue(undefined)
		mocks.sync = { isOffline: false, pendingInvoicesList: [], loadPendingInvoices }
		const fetchImpl = okFetch()
		const { api } = mountSwitch({ storage: markedStorage(), fetchImpl })

		const closed = new Error("Database has been closed")
		closed.name = "DatabaseClosedError"
		mocks.filterQueue.mockImplementationOnce(() => ({
			toArray: () => Promise.reject(closed),
		}))
		expect(await api.switchCashier("manual")).toBe("queue_unreadable")
		expect(mocks.showWarning).toHaveBeenLastCalledWith(K33)

		mocks.queue.rows = [{ synced: false }]
		expect(await api.switchCashier("manual")).toBe("queue")

		expect(fetchImpl).not.toHaveBeenCalled()
		expect(loadPendingInvoices).not.toHaveBeenCalled()
		expect(mocks.replace).not.toHaveBeenCalled()
		expect(session.user).toBe("a@x")
	})

	it("060e: a touch after ten idle minutes switches instead of resetting", async () => {
		// The idle tick stays a real interval: the clock moves 11 minutes and no tick runs.
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })

		const late = okFetch()
		const first = mountSwitch({ storage: markedStorage(), fetchImpl: late })
		vi.advanceTimersByTime(ELEVEN_MINUTES)
		expect(late).not.toHaveBeenCalled()
		window.dispatchEvent(new Event("pointerdown"))
		await settle()
		expect(late).toHaveBeenCalledTimes(1)
		expect(mocks.replace).toHaveBeenCalledWith({ name: "Login" })
		first.wrapper.unmount()

		mocks.replace.mockClear()
		session.user = "a@x"
		mocks.sync.isOffline = true
		const storage = markedStorage()
		const offline = okFetch()
		mountSwitch({ storage, fetchImpl: offline })
		vi.advanceTimersByTime(ELEVEN_MINUTES)
		window.dispatchEvent(new Event("pointerdown"))
		await settle()
		expect(offline).not.toHaveBeenCalled()
		expect(mocks.replace).not.toHaveBeenCalled()
		expect(mocks.showWarning).not.toHaveBeenCalled()
		expect(session.user).toBe("a@x")
		expect(storage.getItem(IDLE_KEY)).toBe(String(Date.now()))

		const reads = mocks.filterQueue.mock.calls.length
		window.dispatchEvent(new Event("pointerdown"))
		await settle()
		expect(mocks.filterQueue.mock.calls.length).toBe(reads)
	})

	it("060e: the idle clock survives a remount and is checked when the tab comes back", async () => {
		// The idle tick stays a real interval: the clock moves 11 minutes and no tick runs.
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })

		const stale = okFetch()
		const old = markedStorage({ [IDLE_KEY]: String(Date.now() - ELEVEN_MINUTES) })
		const remounted = mountSwitch({ storage: old, fetchImpl: stale })
		await settle()
		expect(stale).toHaveBeenCalledTimes(1)
		expect(mocks.replace).toHaveBeenCalledWith({ name: "Login" })
		remounted.wrapper.unmount()

		mocks.replace.mockClear()
		session.user = "a@x"
		const storage = markedStorage({ [IDLE_KEY]: String(Date.now()) })
		const back = okFetch()
		mountSwitch({ storage, fetchImpl: back })
		await settle()
		expect(back).not.toHaveBeenCalled()
		vi.advanceTimersByTime(ELEVEN_MINUTES)

		setVisibility("hidden")
		document.dispatchEvent(new Event("visibilitychange"))
		await settle()
		expect(back).not.toHaveBeenCalled()

		setVisibility("visible")
		document.dispatchEvent(new Event("visibilitychange"))
		await settle()
		expect(back).toHaveBeenCalledTimes(1)
		expect(mocks.replace).toHaveBeenCalledWith({ name: "Login" })
	})

	it("060e: only a confirmed logout clears the idle clock", async () => {
		const stamp = String(Date.now())
		const confirmed = markedStorage({ [IDLE_KEY]: stamp })
		const ok = mountSwitch({ storage: confirmed, fetchImpl: okFetch() })
		expect(await ok.api.switchCashier("manual")).toBe("switched")
		expect(confirmed.getItem(IDLE_KEY)).toBeNull()

		session.user = "a@x"
		const refused = markedStorage({ [IDLE_KEY]: stamp })
		const failing = vi.fn().mockResolvedValue({ ok: false, status: 500 })
		const kept = mountSwitch({ storage: refused, fetchImpl: failing })
		expect(await kept.api.switchCashier("manual")).toBe("logout_failed")
		expect(refused.getItem(IDLE_KEY)).toBe(stamp)

		mocks.sessionUser.mockReturnValue("a@x")
		const alive = markedStorage({ [IDLE_KEY]: stamp })
		const single = okFetch()
		const live = mountSwitch({ storage: alive, fetchImpl: single })
		expect(await live.api.switchCashier("manual")).toBe("logout_failed")
		expect(alive.getItem(IDLE_KEY)).toBe(stamp)
		expect(single).toHaveBeenCalledTimes(1)
	})

	it("060f: a queue read that never answers fails closed", async () => {
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
		expect(QUEUE_READ_TIMEOUT_MS).toBe(5000)
		mocks.filterQueue.mockImplementation(() => ({ toArray: () => new Promise(() => {}) }))
		const fetchImpl = okFetch()
		const { api } = mountSwitch({ storage: markedStorage(), fetchImpl })

		const pending = api.switchCashier("manual")
		await vi.advanceTimersByTimeAsync(QUEUE_READ_TIMEOUT_MS)
		expect(await pending).toBe("queue_unreadable")
		expect(mocks.showWarning).toHaveBeenLastCalledWith(K33)
		expect(K33).not.toBe(K31)
		expect(fetchImpl).not.toHaveBeenCalled()
	})

	it("060f: a future or broken idle mark at mount", async () => {
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
		const ahead = okFetch()
		const future = mountSwitch({
			storage: markedStorage({ [IDLE_KEY]: String(Date.now() + 60000) }),
			fetchImpl: ahead,
		})
		await flushPromises()
		expect(ahead).toHaveBeenCalledTimes(1)
		future.wrapper.unmount()

		for (const broken of ["abc", "-5"]) {
			session.user = "a@x"
			const storage = markedStorage({ [IDLE_KEY]: broken })
			const fetchImpl = okFetch()
			const probe = mountSwitch({ storage, fetchImpl })
			await flushPromises()
			expect(fetchImpl).not.toHaveBeenCalled()
			expect(storage.getItem(IDLE_KEY)).toBe(String(Date.now()))
			probe.wrapper.unmount()
		}
	})

	it("060f: a future idle mark on tab return counts as expired", async () => {
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
		const storage = markedStorage({ [IDLE_KEY]: String(Date.now()) })
		const ahead = okFetch()
		const future = mountSwitch({ storage, fetchImpl: ahead })
		await flushPromises()
		expect(ahead).not.toHaveBeenCalled()
		storage.setItem(IDLE_KEY, String(Date.now() + 60000))
		setVisibility("visible")
		document.dispatchEvent(new Event("visibilitychange"))
		await flushPromises()
		expect(ahead).toHaveBeenCalledTimes(1)
		future.wrapper.unmount()

		for (const broken of ["abc", "-5"]) {
			session.user = "a@x"
			const brokenStorage = markedStorage({ [IDLE_KEY]: String(Date.now()) })
			const quiet = okFetch()
			const probe = mountSwitch({ storage: brokenStorage, fetchImpl: quiet })
			await flushPromises()
			brokenStorage.setItem(IDLE_KEY, broken)
			document.dispatchEvent(new Event("visibilitychange"))
			await flushPromises()
			expect(quiet).not.toHaveBeenCalled()
			probe.wrapper.unmount()
		}
	})

	it("060f: input does not reach the sale while switching", async () => {
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
		const button = document.createElement("button")
		const onPointer = vi.fn()
		const onKey = vi.fn()
		button.addEventListener("pointerdown", onPointer)
		button.addEventListener("keydown", onKey)
		document.body.appendChild(button)
		try {
			const pending = deferred()
			const fetchImpl = vi.fn(() => pending.promise)
			const first = mountSwitch({ storage: markedStorage(), fetchImpl })
			const switching = first.api.switchCashier("manual")
			await flushPromises()
			expect(fetchImpl).toHaveBeenCalledTimes(1)
			button.dispatchEvent(new Event("pointerdown", { bubbles: true }))
			button.dispatchEvent(new Event("keydown", { bubbles: true }))
			expect(onPointer).not.toHaveBeenCalled()
			expect(onKey).not.toHaveBeenCalled()

			pending.resolve({ ok: false, status: 500 })
			expect(await switching).toBe("logout_failed")
			button.dispatchEvent(new Event("pointerdown", { bubbles: true }))
			expect(onPointer).toHaveBeenCalledTimes(1)
			first.wrapper.unmount()

			const late = okFetch()
			mountSwitch({ storage: markedStorage(), fetchImpl: late })
			vi.advanceTimersByTime(ELEVEN_MINUTES)
			button.dispatchEvent(new Event("pointerdown", { bubbles: true }))
			expect(onPointer).toHaveBeenCalledTimes(1)
			await flushPromises()
			expect(late).toHaveBeenCalledTimes(1)
		} finally {
			button.remove()
		}
	})

	it("060f: a stale CSRF token gets one forced refresh", async () => {
		const retried = vi
			.fn()
			.mockResolvedValueOnce({ ok: false, status: 400 })
			.mockResolvedValueOnce({ ok: true, status: 200 })
		const first = mountSwitch({ storage: markedStorage(), fetchImpl: retried })
		expect(await first.api.switchCashier("manual")).toBe("switched")
		expect(retried).toHaveBeenCalledTimes(2)
		expect(mocks.ensureCSRFToken.mock.calls).toEqual([
			[{ silent: true }],
			[{ forceRefresh: true, silent: true }],
		])
		first.wrapper.unmount()

		session.user = "a@x"
		const refused = vi.fn().mockResolvedValue({ ok: false, status: 400 })
		const second = mountSwitch({ storage: markedStorage(), fetchImpl: refused })
		expect(await second.api.switchCashier("manual")).toBe("logout_failed")
		expect(refused).toHaveBeenCalledTimes(2)
		expect(mocks.showWarning).toHaveBeenLastCalledWith(K32)
		second.wrapper.unmount()

		session.user = "a@x"
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
		mocks.ensureCSRFToken.mockImplementation(() => new Promise(() => {}))
		const hung = okFetch()
		const third = mountSwitch({ storage: markedStorage(), fetchImpl: hung })
		const pending = third.api.switchCashier("manual")
		await flushPromises()
		expect(hung).not.toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(PIN_TIMEOUT_MS)
		expect(await pending).toBe("switched")
		expect(hung).toHaveBeenCalledTimes(1)
	})

	it("060f: withTimeout returns null when the promise is late", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
		expect(await withTimeout(Promise.resolve("on time"), 1000)).toBe("on time")
		const late = withTimeout(new Promise(() => {}), 1000)
		await vi.advanceTimersByTimeAsync(1000)
		expect(await late).toBeNull()
		await expect(withTimeout(Promise.reject(new Error("boom")), 1000)).rejects.toThrow("boom")
		expect(await withTimeout("plain", 1000)).toBe("plain")
		expect(vi.getTimerCount()).toBe(0)
	})

	it("060f: POSSale blocks input while switching", () => {
		const here = dirname(fileURLToPath(import.meta.url))
		const source = readFileSync(resolve(here, "../pages/POSSale.vue"), "utf8")
		expect(source.split("session.logout.loading || cashierSwitching").length - 1).toBe(7)
		expect(source.split("session.logout.loading").length - 1).toBe(7)
		expect(source).toContain(':disable-outside-click-to-close="cashierSwitching"')
		expect(source).toContain('<Teleport to="body">')
		expect(source).toContain("data-switch-overlay")
		expect(source).toContain('v-if="cashierSwitching"')
	})
})
