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
	replace: vi.fn(),
	resetAllDialogs: vi.fn(),
	resetUser: vi.fn(),
	sessionUser: vi.fn(),
	showWarning: vi.fn(),
	sync: { isOffline: false, pendingInvoicesList: [], loadPendingInvoices: vi.fn() },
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
	IDLE_LIMIT_MS,
	IDLE_TICK_MS,
	LOGOUT_URL,
	PIN_REGISTER_KEY,
	confirmServerLogout,
	isPinRegister,
	rememberPinRegister,
	switchBlock,
	switchMessage,
} from "@/utils/pinRegister"
import { useCashierSwitch } from "./useCashierSwitch"

globalThis.__ = (text) => text

enableAutoUnmount(afterEach)

const K30 = "No connection. Switching cashier needs a connection."
const K31 = "Offline sales are not synced yet. Sync them before switching cashier."
const K32 = "Could not sign out on the server. Check the connection and try again."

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

function markedStorage() {
	return memoryStorage({ [PIN_REGISTER_KEY]: "1" })
}

function okFetch() {
	return vi.fn().mockResolvedValue({ ok: true, status: 200 })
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

describe("useCashierSwitch", () => {
	beforeEach(() => {
		vi.resetAllMocks()
		mocks.sync.isOffline = false
		mocks.sync.pendingInvoicesList = []
		mocks.sessionUser.mockReturnValue(null)
		session.user = "a@x"
		window.csrf_token = undefined
	})

	afterEach(() => {
		vi.useRealTimers()
		vi.restoreAllMocks()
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
		expect(switchBlock(false, null)).toBe("queue")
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
		for (const result of ["switched", "off", "busy", undefined]) {
			expect(switchMessage(result, translate)).toBe("")
		}
	})

	it("060e: without the mark nothing is wired", async () => {
		const addListener = vi.spyOn(window, "addEventListener")
		const startTimer = vi.spyOn(globalThis, "setInterval")
		const fetchImpl = vi.fn()
		const { api } = mountSwitch({ storage: memoryStorage(), fetchImpl })

		expect(api.pinRegister).toBe(false)
		const activity = addListener.mock.calls.filter(([type]) => ACTIVITY_EVENTS.includes(type))
		expect(activity).toHaveLength(0)
		expect(startTimer.mock.calls.filter((call) => call[1] === IDLE_TICK_MS)).toHaveLength(0)

		expect(await api.switchCashier("manual")).toBe("off")
		expect(await api.switchCashier("idle")).toBe("off")
		expect(fetchImpl).not.toHaveBeenCalled()
		expect(mocks.sync.loadPendingInvoices).not.toHaveBeenCalled()
		expect(mocks.replace).not.toHaveBeenCalled()
		expect(mocks.showWarning).not.toHaveBeenCalled()
	})

	it("060e: manual switch signs out and goes to the PIN screen", async () => {
		const order = []
		mocks.sync.loadPendingInvoices.mockImplementation(async () => {
			order.push("queue")
		})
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
		mocks.sync.loadPendingInvoices.mockImplementation(async () => {
			mocks.sync.pendingInvoicesList = [{ synced: false, sync_failed: true }]
		})
		expect(await api.switchCashier("manual")).toBe("queue")
		expect(mocks.showWarning).toHaveBeenLastCalledWith(K31)

		mocks.sync.pendingInvoicesList = []
		mocks.sync.loadPendingInvoices.mockRejectedValue(new Error("indexeddb down"))
		expect(await api.switchCashier("manual")).toBe("queue")
		expect(mocks.showWarning).toHaveBeenLastCalledWith(K31)

		expect(mocks.showWarning).toHaveBeenCalledTimes(3)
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
		expect(mocks.sync.loadPendingInvoices).toHaveBeenCalled()
		expect(fetchImpl).not.toHaveBeenCalled()

		mocks.sync.isOffline = false
		mocks.sync.pendingInvoicesList = [{ synced: false }]
		await vi.advanceTimersByTimeAsync(IDLE_TICK_MS)
		await settle()
		expect(fetchImpl).not.toHaveBeenCalled()
		expect(mocks.replace).not.toHaveBeenCalled()
		expect(mocks.showWarning).not.toHaveBeenCalled()

		mocks.sync.pendingInvoicesList = []
		await vi.advanceTimersByTimeAsync(IDLE_TICK_MS)
		await settle()
		expect(fetchImpl).toHaveBeenCalledTimes(1)
		expect(mocks.replace).toHaveBeenCalledWith({ name: "Login" })
		expect(mocks.showWarning).not.toHaveBeenCalled()
	})

	it("060e: unmount removes the timer and listeners", () => {
		const addListener = vi.spyOn(window, "addEventListener")
		const removeListener = vi.spyOn(window, "removeEventListener")
		const startTimer = vi.spyOn(globalThis, "setInterval")
		const stopTimer = vi.spyOn(globalThis, "clearInterval")
		const { wrapper } = mountSwitch({ storage: markedStorage(), fetchImpl: okFetch() })

		const added = addListener.mock.calls.filter(([type]) => ACTIVITY_EVENTS.includes(type))
		expect(added.map(([type]) => type)).toEqual(ACTIVITY_EVENTS)
		for (const call of added) {
			expect(call[2]).toEqual({ capture: true, passive: true })
		}
		const timerIndex = startTimer.mock.calls.findIndex((call) => call[1] === IDLE_TICK_MS)
		expect(timerIndex).toBeGreaterThanOrEqual(0)
		const timerId = startTimer.mock.results[timerIndex].value

		wrapper.unmount()
		const removed = removeListener.mock.calls.filter(([type]) => ACTIVITY_EVENTS.includes(type))
		expect(removed).toHaveLength(ACTIVITY_EVENTS.length)
		for (const [type, handler] of added) {
			expect(removed).toContainEqual([type, handler, { capture: true }])
		}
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
})
