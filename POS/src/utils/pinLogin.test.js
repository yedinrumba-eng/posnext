import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import {
	PIN_CASHIERS_URL,
	PIN_LENGTH,
	PIN_LOGIN_URL,
	nextPinDigits,
	parsePinMessage,
	pinMessage,
	postPin,
} from "./pinLogin"

const fake = (text, replace) =>
	replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n]) : text

function okResponse(message, status = 200) {
	return {
		ok: status >= 200 && status < 300,
		status,
		json: async () => ({ message }),
	}
}

function statusResponse(status) {
	return { ok: false, status, json: async () => ({}) }
}

describe("pin login helpers", () => {
	it("060a: posts JSON with cashier and pin_secret to the same origin", async () => {
		const fetchImpl = vi.fn().mockResolvedValue(okResponse({ ok: true, code: "ok" }))
		const outcome = await postPin(
			PIN_LOGIN_URL,
			{ cashier: "CASH-1", pin_secret: "000000" },
			{ fetchImpl, isOnline: () => true },
		)
		expect(outcome.kind).toBe("ok")
		expect(fetchImpl).toHaveBeenCalledTimes(1)
		const [url, init] = fetchImpl.mock.calls[0]
		expect(url).toBe(PIN_LOGIN_URL)
		expect(url).not.toContain("?")
		expect(init.method).toBe("POST")
		expect(init.credentials).toBe("same-origin")
		expect(init.cache).toBe("no-store")
		expect(init.redirect).toBe("error")
		expect(init.headers["Content-Type"]).toBe("application/json")
		expect(JSON.parse(init.body)).toEqual({ cashier: "CASH-1", pin_secret: "000000" })
		expect(Object.keys(JSON.parse(init.body)).sort()).toEqual(["cashier", "pin_secret"])
		expect(init.signal).toBeInstanceOf(AbortSignal)
	})

	it("060a: offline does not call fetch", async () => {
		const fetchImpl = vi.fn()
		const outcome = await postPin(PIN_CASHIERS_URL, {}, { fetchImpl, isOnline: () => false })
		expect(outcome).toEqual({ kind: "offline" })
		expect(fetchImpl).not.toHaveBeenCalled()
	})

	it("060a: network error and timeout read as offline", async () => {
		const rejecting = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))
		expect(await postPin(PIN_CASHIERS_URL, {}, { fetchImpl: rejecting, isOnline: () => true })).toEqual({
			kind: "offline",
		})
		const hanging = vi.fn(
			(_url, init) =>
				new Promise((_resolve, reject) => {
					init.signal.addEventListener("abort", () => {
						const error = new Error("aborted")
						error.name = "AbortError"
						reject(error)
					})
				}),
		)
		const outcome = await postPin(
			PIN_CASHIERS_URL,
			{},
			{ fetchImpl: hanging, isOnline: () => true, timeoutMs: 5 },
		)
		expect(outcome).toEqual({ kind: "offline" })
		expect(hanging).toHaveBeenCalledTimes(1)
	})

	it("060a: HTTP errors map to refused, rate_limited and server_error", async () => {
		const expected = {
			401: "refused",
			403: "refused",
			429: "rate_limited",
			404: "server_error",
			500: "server_error",
			502: "server_error",
		}
		for (const [status, kind] of Object.entries(expected)) {
			const fetchImpl = vi.fn().mockResolvedValue(statusResponse(Number(status)))
			const outcome = await postPin(PIN_LOGIN_URL, {}, { fetchImpl, isOnline: () => true })
			expect(outcome).toEqual({ kind })
		}
	})

	it("060a: malformed 200 reads as server_error", async () => {
		const run = (response) =>
			postPin(
				PIN_LOGIN_URL,
				{},
				{ fetchImpl: vi.fn().mockResolvedValue(response), isOnline: () => true },
			)
		const broken = {
			ok: true,
			status: 200,
			json: async () => {
				throw new SyntaxError("Unexpected token")
			},
		}
		expect(await run(broken)).toEqual({ kind: "server_error" })
		expect(await run(okResponse(null))).toEqual({ kind: "server_error" })
		expect(await run(okResponse("text"))).toEqual({ kind: "server_error" })
		expect(await run(okResponse({ ok: "yes", code: "ok" }))).toEqual({ kind: "server_error" })
		expect(await run(okResponse({ ok: false, code: 5 }))).toEqual({ kind: "server_error" })
		expect(await run(okResponse({ ok: false, code: "brand_new" }))).toEqual({
			kind: "server_error",
		})
		expect(await run(okResponse({ ok: true, code: "disabled" }))).toEqual({
			kind: "server_error",
		})
		expect(await run(okResponse({ ok: false, code: "ok" }))).toEqual({ kind: "server_error" })
	})

	it("060a: every server code maps to its kind", () => {
		for (const code of [
			"disabled",
			"cross_site",
			"session_active",
			"device_invalid",
			"not_allowed",
		]) {
			expect(parsePinMessage({ ok: false, code })).toEqual({ kind: code })
		}
		expect(parsePinMessage({ ok: false, code: "device_locked", device: "Front" })).toEqual({
			kind: "device_locked",
			device: "Front",
		})
		expect(parsePinMessage({ ok: false, code: "device_locked" })).toEqual({
			kind: "device_locked",
			device: "",
		})
		expect(parsePinMessage({ ok: false, code: "bad_pin", attempts_left: 3 })).toEqual({
			kind: "bad_pin",
			attemptsLeft: 3,
		})
		expect(parsePinMessage({ ok: false, code: "cashier_locked", retry_after: 900 })).toEqual({
			kind: "cashier_locked",
			retryAfter: 900,
		})
		expect(
			parsePinMessage({
				ok: true,
				code: "ok",
				device: "Front",
				cashiers: [{ id: "C1", name: "Ana" }],
			}),
		).toEqual({ kind: "ok", device: "Front", cashiers: [{ id: "C1", name: "Ana" }] })
		expect(parsePinMessage({ ok: true, code: "ok" })).toEqual({
			kind: "ok",
			device: "",
			cashiers: [],
		})
	})

	it("060a: cashier list keeps only valid rows", () => {
		const outcome = parsePinMessage({
			ok: true,
			code: "ok",
			device: "Front",
			cashiers: [
				{ id: "C1", name: "Ana", extra: "x" },
				{ id: "", name: "No id" },
				{ id: "C2", name: "   " },
				{ id: 7, name: "Number id" },
				{ id: "C3", name: null },
				null,
				"text",
				{ id: "C4" },
				{ id: "C5", name: "Luis" },
			],
		})
		expect(outcome.cashiers).toEqual([
			{ id: "C1", name: "Ana" },
			{ id: "C5", name: "Luis" },
		])
		expect(parsePinMessage({ ok: true, code: "ok", cashiers: "nope" }).cashiers).toEqual([])
	})

	it("060a: attempts_left and retry_after are validated", () => {
		const attempts = (value) =>
			parsePinMessage({ ok: false, code: "bad_pin", attempts_left: value }).attemptsLeft
		const retry = (value) =>
			parsePinMessage({ ok: false, code: "cashier_locked", retry_after: value }).retryAfter
		expect(attempts(3)).toBe(3)
		expect(attempts("3")).toBeNull()
		expect(attempts(0)).toBeNull()
		expect(attempts(2.5)).toBeNull()
		expect(attempts(undefined)).toBeNull()
		expect(retry(3)).toBe(3)
		expect(retry("3")).toBeNull()
		expect(retry(0)).toBeNull()
		expect(retry(2.5)).toBeNull()
		expect(retry(undefined)).toBeNull()
	})

	it("060a: lockout text by duration", () => {
		const text = (retryAfter) => pinMessage({ kind: "cashier_locked", retryAfter }, fake)
		expect(text(60)).toBe("Too many wrong PINs. Try again in 1 minute.")
		expect(text(900)).toBe("Too many wrong PINs. Try again in 15 minutes.")
		expect(text(3600)).toBe("Too many wrong PINs. Try again in 60 minutes.")
		expect(text(3601)).toBe("Too many wrong PINs. Try again in 2 hours.")
		expect(text(86400)).toBe("Too many wrong PINs. Try again in 24 hours.")
		expect(text(null)).toBe("Too many wrong PINs. Try again later.")
		expect(pinMessage({ kind: "bad_pin", attemptsLeft: 3 }, fake)).toBe(
			"Wrong PIN. 3 attempts left.",
		)
		expect(pinMessage({ kind: "bad_pin", attemptsLeft: 1 }, fake)).toBe(
			"Wrong PIN. 1 attempt left.",
		)
		expect(pinMessage({ kind: "bad_pin", attemptsLeft: null }, fake)).toBe("Wrong PIN.")
	})

	it("060a: every failure kind has a message, ok and disabled have none", () => {
		const kinds = [
			"offline",
			"rate_limited",
			"refused",
			"server_error",
			"cross_site",
			"session_active",
			"device_invalid",
			"device_locked",
			"not_allowed",
			"bad_pin",
			"cashier_locked",
		]
		const seen = new Set()
		for (const kind of kinds) {
			const message = pinMessage({ kind, attemptsLeft: null, retryAfter: null }, fake)
			expect(typeof message).toBe("string")
			expect(message.length).toBeGreaterThan(0)
			seen.add(message)
		}
		expect(seen.size).toBe(kinds.length)
		expect(pinMessage({ kind: "ok" }, fake)).toBe("")
		expect(pinMessage({ kind: "disabled" }, fake)).toBe("")
	})

	it("060a: keypad digits", () => {
		expect(PIN_LENGTH).toBe(6)
		expect(nextPinDigits("", "1")).toBe("1")
		expect(nextPinDigits("12", "0")).toBe("120")
		expect(nextPinDigits("12345", "6")).toBe("123456")
		expect(nextPinDigits("123456", "7")).toBe("123456")
		expect(nextPinDigits("123", "back")).toBe("12")
		expect(nextPinDigits("", "back")).toBe("")
		expect(nextPinDigits("123", "clear")).toBe("")
		expect(nextPinDigits("123", "x")).toBe("123")
		expect(nextPinDigits("123", "10")).toBe("123")
		expect(nextPinDigits("123", undefined)).toBe("123")
	})

	it("060a: PIN never stored, logged or sent as pin", () => {
		const files = ["pinLogin.js", "../components/PinPad.vue"].map((name) =>
			readFileSync(new URL(name, import.meta.url), "utf8"),
		)
		for (const source of files) {
			expect(source).not.toMatch(
				/localStorage|sessionStorage|indexedDB|console\.|logger|document\.cookie|<input/,
			)
			expect(source).not.toContain(["korvex", "pos", "device"].join("_"))
			expect(source).not.toMatch(/\bpin\s*:/)
		}
		// The login card is dark: light-page Tailwind colors made the pad invisible.
		for (const name of ["text-gray-900", "text-blue-700", "bg-gray-900"]) {
			expect(files[1]).not.toContain(name)
		}
	})
})
