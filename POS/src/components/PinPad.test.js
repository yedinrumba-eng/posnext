// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
	pinSignedIn: vi.fn(),
	postPin: vi.fn(),
	sessionUser: vi.fn(),
}))

vi.mock("@/utils/pinLogin", async (importOriginal) => ({
	...(await importOriginal()),
	postPin: mocks.postPin,
}))

vi.mock("@/data/session", () => ({
	pinSignedIn: mocks.pinSignedIn,
	sessionUser: mocks.sessionUser,
}))

import { PIN_LOGIN_URL } from "@/utils/pinLogin"
import { PIN_TIMEOUT_MS } from "@/utils/pinLogin"
import PinPad from "./PinPad.vue"

enableAutoUnmount(afterEach)

const CASHIERS = [
	{ id: "C1", name: "Ana" },
	{ id: "C2", name: "Luis" },
]

function mountPad(props = {}) {
	return mount(PinPad, {
		props: { device: "Front", cashiers: CASHIERS, ...props },
		global: {
			config: {
				globalProperties: {
					__: (text, replace) =>
						replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n]) : text,
				},
			},
		},
	})
}

async function choose(wrapper, id = "C1") {
	await wrapper.get(`button[data-cashier-id="${id}"]`).trigger("click")
}

async function press(wrapper, keys) {
	for (const key of keys) {
		await wrapper.get(`[data-key="${key}"]`).trigger("click")
	}
}

function deferred() {
	let resolve
	const promise = new Promise((resolvePromise) => {
		resolve = resolvePromise
	})
	return { promise, resolve }
}

describe("PinPad", () => {
	beforeEach(() => {
		vi.resetAllMocks()
	})

	it("060a: lists cashiers and opens the keypad for the chosen one", async () => {
		const wrapper = mountPad()
		expect(wrapper.text()).toContain("Choose your name")
		expect(wrapper.text()).toContain("Register: Front")
		expect(wrapper.findAll("button[data-cashier-id]").map((b) => b.text())).toEqual([
			"Ana",
			"Luis",
		])
		expect(wrapper.get("a").attributes("href")).toBe("/login?redirect-to=%2Fpos")
		expect(wrapper.find("input").exists()).toBe(false)
		expect(wrapper.find("form").exists()).toBe(false)

		await choose(wrapper, "C2")
		expect(wrapper.text()).toContain("Luis")
		expect(wrapper.text()).toContain("Enter your PIN")
		expect(wrapper.findAll("[data-dot]")).toHaveLength(6)
		expect(wrapper.find("button[data-cashier-id]").exists()).toBe(false)

		const back = wrapper.findAll("button").find((b) => b.text() === "Back to the list")
		await back.trigger("click")
		expect(wrapper.findAll("button[data-cashier-id]")).toHaveLength(2)

		const empty = mountPad({ cashiers: [] })
		expect(empty.text()).toContain("No cashiers can use a PIN on this register. Ask the owner.")
	})

	it("060a: sixth digit sends cashier and pin_secret once and clears the dots", async () => {
		const pending = deferred()
		mocks.postPin.mockReturnValue(pending.promise)
		const wrapper = mountPad()
		await choose(wrapper)
		await press(wrapper, ["1", "2", "3", "4", "5"])
		expect(wrapper.findAll("[data-dot-filled]")).toHaveLength(5)
		expect(mocks.postPin).not.toHaveBeenCalled()

		await press(wrapper, ["6"])
		expect(wrapper.findAll("[data-dot-filled]")).toHaveLength(0)
		expect(mocks.postPin).toHaveBeenCalledTimes(1)
		expect(mocks.postPin).toHaveBeenCalledWith(PIN_LOGIN_URL, {
			cashier: "C1",
			pin_secret: "123456",
		})
		await press(wrapper, ["7"])
		expect(mocks.postPin).toHaveBeenCalledTimes(1)

		pending.resolve({ kind: "bad_pin", attemptsLeft: 2 })
		await flushPromises()
		expect(mocks.postPin).toHaveBeenCalledTimes(1)
	})

	it("060a: keypad is disabled while signing in", async () => {
		const pending = deferred()
		mocks.postPin.mockReturnValue(pending.promise)
		const wrapper = mountPad()
		await choose(wrapper)
		await press(wrapper, ["1", "1", "1", "1", "1", "1"])

		expect(wrapper.text()).toContain("Signing in...")
		for (const button of wrapper.findAll("button")) {
			expect(button.element.disabled).toBe(true)
		}

		pending.resolve({ kind: "bad_pin", attemptsLeft: 4 })
		await flushPromises()
		expect(wrapper.text()).not.toContain("Signing in...")
		for (const button of wrapper.findAll("button")) {
			expect(button.element.disabled).toBe(false)
		}
	})

	it("060a: wrong PIN and failed requests stay on the keypad", async () => {
		const wrapper = mountPad()
		await choose(wrapper)
		const cases = [
			[{ kind: "bad_pin", attemptsLeft: 3 }, "Wrong PIN. 3 attempts left."],
			[{ kind: "server_error" }, "The server had a problem. Try again in a moment."],
			[
				{ kind: "refused" },
				"Sign-in is not allowed from this network or at this hour. Ask the owner.",
			],
		]
		for (const [outcome, text] of cases) {
			mocks.postPin.mockResolvedValueOnce(outcome)
			await press(wrapper, ["0", "0", "0", "0", "0", "0"])
			await flushPromises()
			expect(wrapper.get('[role="alert"]').text()).toBe(text)
			expect(wrapper.find('[data-key="1"]').exists()).toBe(true)
			expect(wrapper.find("button[data-cashier-id]").exists()).toBe(false)
		}
		await press(wrapper, ["1"])
		expect(wrapper.find('[role="alert"]').exists()).toBe(false)
	})

	it("060a: locked cashier and not allowed go back to the list", async () => {
		const wrapper = mountPad()
		const cases = [
			[
				{ kind: "cashier_locked", retryAfter: 900 },
				"Too many wrong PINs. Try again in 15 minutes.",
			],
			[
				{ kind: "not_allowed" },
				"This cashier cannot sign in with a PIN here. Ask the owner.",
			],
		]
		for (const [outcome, text] of cases) {
			await choose(wrapper)
			mocks.postPin.mockResolvedValueOnce(outcome)
			await press(wrapper, ["0", "0", "0", "0", "0", "0"])
			await flushPromises()
			expect(wrapper.findAll("button[data-cashier-id]")).toHaveLength(2)
			expect(wrapper.get('[role="alert"]').text()).toBe(text)
		}
	})

	it("060a: success calls pinSignedIn and a missing user asks to reload", async () => {
		const wrapper = mountPad()
		await choose(wrapper)
		mocks.postPin.mockResolvedValue({ kind: "ok", device: "Front", cashiers: [] })
		mocks.pinSignedIn.mockResolvedValueOnce("ana@example.com")
		await press(wrapper, ["2", "2", "2", "2", "2", "2"])
		await flushPromises()
		expect(mocks.pinSignedIn).toHaveBeenCalledTimes(1)
		expect(wrapper.find('[role="alert"]').exists()).toBe(false)

		mocks.pinSignedIn.mockResolvedValueOnce(null)
		await press(wrapper, ["2", "2", "2", "2", "2", "2"])
		await flushPromises()
		expect(mocks.pinSignedIn).toHaveBeenCalledTimes(2)
		expect(wrapper.get('[role="alert"]').text()).toBe(
			"Someone is already signed in on this register. Reload the page.",
		)

		mocks.pinSignedIn.mockRejectedValueOnce(new Error("network down"))
		await press(wrapper, ["2", "2", "2", "2", "2", "2"])
		await flushPromises()
		expect(mocks.pinSignedIn).toHaveBeenCalledTimes(3)
		expect(wrapper.get('[role="alert"]').text()).toBe(
			"Someone is already signed in on this register. Reload the page.",
		)
		expect(wrapper.find('[data-key="1"]').exists()).toBe(true)
	})

	it("060a: server states fall back, re-check or ask to reload", async () => {
		for (const kind of ["disabled", "device_invalid"]) {
			const wrapper = mountPad()
			await choose(wrapper)
			mocks.postPin.mockResolvedValueOnce({ kind })
			await press(wrapper, ["0", "0", "0", "0", "0", "0"])
			await flushPromises()
			expect(wrapper.emitted("fallback")).toEqual([[{ kind }]])
		}

		const locked = mountPad({ initialOutcome: { kind: "device_locked", device: "Front" } })
		expect(locked.get('[role="alert"]').text()).toBe(
			"This register is locked after too many wrong PINs. Ask the owner to unlock it.",
		)
		expect(locked.find("button[data-cashier-id]").exists()).toBe(false)
		expect(locked.find("[data-key]").exists()).toBe(false)
		await locked.get("button").trigger("click")
		expect(locked.emitted("reprobe")).toHaveLength(1)

		const reload = vi.fn()
		const original = window.location
		Object.defineProperty(window, "location", {
			configurable: true,
			value: { ...original, reload },
		})
		try {
			const wrapper = mountPad()
			await choose(wrapper)
			mocks.postPin.mockResolvedValueOnce({ kind: "session_active" })
			await press(wrapper, ["0", "0", "0", "0", "0", "0"])
			await flushPromises()
			expect(wrapper.get('[role="alert"]').text()).toBe(
				"Someone is already signed in on this register. Reload the page.",
			)
			const button = wrapper.findAll("button").find((b) => b.text() === "Reload page")
			await button.trigger("click")
			expect(reload).toHaveBeenCalledTimes(1)
		} finally {
			Object.defineProperty(window, "location", { configurable: true, value: original })
		}
	})

	it("060a: the PIN is never stored or logged", async () => {
		const setItem = vi.spyOn(Storage.prototype, "setItem")
		const spies = ["log", "info", "warn", "error", "debug"].map((name) =>
			vi.spyOn(console, name).mockImplementation(() => {}),
		)
		try {
			const wrapper = mountPad()
			await choose(wrapper)
			mocks.postPin.mockResolvedValue({ kind: "bad_pin", attemptsLeft: 1 })
			await press(wrapper, ["9", "8", "7", "6", "5", "4"])
			await flushPromises()
			expect(setItem).not.toHaveBeenCalled()
			for (const spy of spies) {
				for (const call of spy.mock.calls) {
					expect(JSON.stringify(call)).not.toContain("987654")
				}
			}
			expect(wrapper.find("input").exists()).toBe(false)
			expect(wrapper.html()).not.toContain("987654")
		} finally {
			setItem.mockRestore()
			for (const spy of spies) spy.mockRestore()
		}
	})

	it("060e: a cut answer with a live session goes on like a sign-in", async () => {
		for (const kind of ["server_error", "offline"]) {
			const wrapper = mountPad()
			await choose(wrapper)
			mocks.postPin.mockResolvedValueOnce({ kind })
			mocks.pinSignedIn.mockResolvedValueOnce("a@x")
			await press(wrapper, ["3", "3", "3", "3", "3", "3"])
			await flushPromises()
			expect(wrapper.find('[role="alert"]').exists()).toBe(false)
			wrapper.unmount()
		}
		expect(mocks.pinSignedIn).toHaveBeenCalledTimes(2)
	})

	it("060e: a cut answer without a session keeps the message", async () => {
		const wrapper = mountPad()
		await choose(wrapper)
		mocks.postPin.mockResolvedValueOnce({ kind: "server_error" })
		mocks.pinSignedIn.mockResolvedValueOnce(null)
		await press(wrapper, ["4", "4", "4", "4", "4", "4"])
		await flushPromises()
		expect(wrapper.get('[role="alert"]').text()).toBe(
			"The server had a problem. Try again in a moment.",
		)

		mocks.postPin.mockResolvedValueOnce({ kind: "offline" })
		mocks.pinSignedIn.mockRejectedValueOnce(new Error("network down"))
		await press(wrapper, ["4", "4", "4", "4", "4", "4"])
		await flushPromises()
		expect(wrapper.get('[role="alert"]').text()).toBe(
			"No connection. Signing in needs a connection.",
		)
		expect(mocks.pinSignedIn).toHaveBeenCalledTimes(2)
		expect(wrapper.find('[data-key="1"]').exists()).toBe(true)
	})

	it("060e: locked register offers owner sign-in", () => {
		const locked = mountPad({ initialOutcome: { kind: "device_locked", device: "Front" } })
		const link = locked.get("a")
		expect(link.attributes("href")).toBe("/login?redirect-to=%2Fpos")
		expect(link.text()).toBe("Owner sign-in")
		expect(locked.find("[data-key]").exists()).toBe(false)
	})

	it("060e: a cut answer never adopts a session that was already there", async () => {
		mocks.sessionUser.mockReturnValue("a@x")
		mocks.pinSignedIn.mockResolvedValue("a@x")
		const wrapper = mountPad()
		await choose(wrapper)
		for (const kind of ["offline", "server_error"]) {
			mocks.postPin.mockResolvedValueOnce({ kind })
			await press(wrapper, ["5", "5", "5", "5", "5", "5"])
			await flushPromises()
			expect(wrapper.get('[role="alert"]').text()).toBe(
				"Someone is already signed in on this register. Reload the page.",
			)
			expect(wrapper.findAll("button").some((b) => b.text() === "Reload page")).toBe(true)
		}
		expect(mocks.postPin).toHaveBeenCalledTimes(2)
		expect(mocks.pinSignedIn).not.toHaveBeenCalled()
	})

	it("060f: device_locked from pin_login shows the locked register", async () => {
		const wrapper = mountPad()
		await choose(wrapper)
		mocks.postPin.mockResolvedValueOnce({ kind: "device_locked", device: "Front" })
		await press(wrapper, ["7", "7", "7", "7", "7", "7"])
		await flushPromises()
		expect(wrapper.get('[role="alert"]').text()).toBe(
			"This register is locked after too many wrong PINs. Ask the owner to unlock it.",
		)
		expect(wrapper.findAll("button").some((b) => b.text() === "Try again")).toBe(true)
		expect(wrapper.get("a").text()).toBe("Owner sign-in")
		expect(wrapper.find("[data-key]").exists()).toBe(false)
		expect(wrapper.find("button[data-cashier-id]").exists()).toBe(false)
	})

	it("060f: a sign-in check that never answers stops waiting", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
		try {
			mocks.pinSignedIn.mockImplementation(() => new Promise(() => {}))
			for (const [outcome, text] of [
				[{ kind: "server_error" }, "The server had a problem. Try again in a moment."],
				[
					{ kind: "ok", device: "Front", cashiers: [] },
					"Someone is already signed in on this register. Reload the page.",
				],
			]) {
				const wrapper = mountPad()
				await choose(wrapper)
				mocks.postPin.mockResolvedValueOnce(outcome)
				await press(wrapper, ["8", "8", "8", "8", "8", "8"])
				await flushPromises()
				expect(wrapper.text()).toContain("Signing in...")
				await vi.advanceTimersByTimeAsync(PIN_TIMEOUT_MS)
				await flushPromises()
				expect(wrapper.get('[role="alert"]').text()).toBe(
					text,
				)
				expect(wrapper.text()).not.toContain("Signing in...")
				for (const button of wrapper.findAll("button")) {
					expect(button.element.disabled).toBe(false)
				}
				wrapper.unmount()
			}
		} finally {
			vi.useRealTimers()
		}
	})

	it("060f: pin ok writes the idle mark and an unconfirmed session asks to reload", async () => {
		const KEY = "korvex_pin_last_activity"
		const K6 = "Someone is already signed in on this register. Reload the page."
		async function signIn(outcome) {
			localStorage.clear()
			const wrapper = mountPad()
			await choose(wrapper)
			mocks.postPin.mockResolvedValueOnce(outcome)
			await press(wrapper, ["1", "2", "1", "2", "1", "2"])
			await flushPromises()
			return wrapper
		}
		vi.useFakeTimers({ toFake: ["Date"] })
		vi.setSystemTime(1800000000000)
		try {
			mocks.pinSignedIn.mockResolvedValueOnce(null)
			const unconfirmed = await signIn({ kind: "ok", device: "Front", cashiers: [] })
			expect(localStorage.getItem(KEY)).toBe("1800000000000")
			expect(unconfirmed.get('[role="alert"]').text()).toBe(K6)
			expect(unconfirmed.findAll("button").some((b) => b.text() === "Reload page")).toBe(true)
			unconfirmed.unmount()

			mocks.pinSignedIn.mockRejectedValueOnce(new Error("network down"))
			const failed = await signIn({ kind: "ok", device: "Front", cashiers: [] })
			expect(failed.get('[role="alert"]').text()).toBe(K6)
			failed.unmount()

			mocks.sessionUser.mockReturnValue(null)
			for (const kind of ["offline", "server_error"]) {
				mocks.pinSignedIn.mockResolvedValueOnce(null)
				const wrapper = await signIn({ kind })
				expect(localStorage.getItem(KEY)).toBe("1800000000000")
				wrapper.unmount()
			}

			mocks.sessionUser.mockReturnValue("a@x")
			for (const kind of ["offline", "server_error"]) {
				const wrapper = await signIn({ kind })
				expect(localStorage.getItem(KEY)).toBeNull()
				wrapper.unmount()
			}

			mocks.sessionUser.mockReturnValue(null)
			const wrong = await signIn({ kind: "bad_pin", attemptsLeft: 2 })
			expect(localStorage.getItem(KEY)).toBeNull()
			wrong.unmount()
		} finally {
			localStorage.clear()
			vi.useRealTimers()
		}
	})
})
