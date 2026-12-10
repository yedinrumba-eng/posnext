// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
	SESSION_PROBE_URL,
	createSessionGuard,
	probeSession,
} from "./sessionGuard"

const JSON_HEADERS = { "Content-Type": "application/json" }

// Real bodies sampled from jaeldeli on 10/12/2026 (spec 073l, Muestras reales)
const EXPIRED_401 = '{"session_expired":1,"exc_type":"SessionExpired"}'
const FORBIDDEN_403 =
	'{"exc_type":"PermissionError","_server_messages":"You are not permitted to access this resource. Login to access"}'

function reply(body, status = 200, headers = JSON_HEADERS) {
	return new Response(body, { status, headers })
}

function probeWith(response, extra = {}) {
	const fetchImpl = vi.fn().mockResolvedValue(response)
	return probeSession({ fetchImpl, hostname: "pos.example.com", ...extra })
}

describe("probeSession (spec 073l)", () => {
	beforeEach(() => {
		vi.useFakeTimers()
	})
	afterEach(() => {
		vi.useRealTimers()
	})

	it("G1 200 with a user is alive", async () => {
		const result = await probeWith(reply('{"message":"cajero@example.com"}'))
		expect(result).toBe("alive")
	})

	it("G2 401 SessionExpired is expired", async () => {
		expect(await probeWith(reply(EXPIRED_401, 401))).toBe("expired")
	})

	it("G3 403 PermissionError JSON is expired", async () => {
		expect(await probeWith(reply(FORBIDDEN_403, 403))).toBe("expired")
	})

	it("G4 200 Guest is expired", async () => {
		expect(await probeWith(reply('{"message":"Guest"}'))).toBe("expired")
	})

	it("G5 anything that is not a real JSON no-session answer is unknown", async () => {
		const rejects = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))
		expect(await probeSession({ fetchImpl: rejects, hostname: "h" })).toBe("unknown")

		const hang = vi.fn(
			(_url, init) =>
				new Promise((_resolve, reject) => {
					init.signal.addEventListener("abort", () =>
						reject(new DOMException("aborted", "AbortError")),
					)
				}),
		)
		const pending = probeSession({ fetchImpl: hang, hostname: "h" })
		await vi.advanceTimersByTimeAsync(10000)
		expect(await pending).toBe("unknown")
		expect(vi.getTimerCount()).toBe(0)

		expect(await probeWith(reply('{"exc_type":"ServerError"}', 500))).toBe("unknown")
		expect(await probeWith(reply(FORBIDDEN_403, 500))).toBe("unknown")
		expect(
			await probeWith(reply("<html>Bad Gateway</html>", 502, { "Content-Type": "text/html" })),
		).toBe("unknown")
		expect(
			await probeWith(reply(FORBIDDEN_403, 403, { "Content-Type": "text/html" })),
		).toBe("unknown")
		expect(await probeWith(reply('{"exc_type":"ValidationError"}', 403))).toBe("unknown")
		expect(await probeWith(reply("not json at all", 200))).toBe("unknown")
		expect(
			await probeWith(reply("plain text", 200, { "Content-Type": "text/plain" })),
		).toBe("unknown")
	})

	it("G6 sends a GET to the probe url with no-store, credentials and a signal", async () => {
		const fetchImpl = vi.fn().mockResolvedValue(reply('{"message":"cajero@example.com"}'))
		await probeSession({ fetchImpl, hostname: "pos.example.com" })
		expect(fetchImpl).toHaveBeenCalledTimes(1)
		const [url, init] = fetchImpl.mock.calls[0]
		expect(url).toBe(SESSION_PROBE_URL)
		expect(url).toBe("/api/method/frappe.auth.get_logged_user")
		expect(init.method).toBe("GET")
		expect(init.cache).toBe("no-store")
		expect(init.credentials).toBe("include")
		expect(init.headers["X-Frappe-Site-Name"]).toBe("pos.example.com")
		expect(init.signal).toBeInstanceOf(AbortSignal)
	})
})

describe("createSessionGuard (spec 073l)", () => {
	function makeGuard(overrides = {}) {
		const state = { loggedIn: true, time: 0 }
		const deps = {
			probe: vi.fn().mockResolvedValue("alive"),
			isLoggedIn: () => state.loggedIn,
			onExpired: vi.fn().mockResolvedValue(undefined),
			now: () => state.time,
			...overrides,
		}
		return { guard: createSessionGuard(deps), deps, state }
	}

	it("G7 without a login it skips and never probes", async () => {
		const { guard, deps, state } = makeGuard()
		state.loggedIn = false
		expect(await guard.suspect("api")).toBe("skipped")
		expect(deps.probe).not.toHaveBeenCalled()
		expect(deps.onExpired).not.toHaveBeenCalled()
	})

	it("G8 onExpired runs once and only when the probe says expired", async () => {
		for (const verdict of ["alive", "unknown"]) {
			const { guard, deps } = makeGuard({ probe: vi.fn().mockResolvedValue(verdict) })
			expect(await guard.suspect("api")).toBe(verdict)
			expect(deps.onExpired).not.toHaveBeenCalled()
		}
		const { guard, deps } = makeGuard({ probe: vi.fn().mockResolvedValue("expired") })
		expect(await guard.suspect("api")).toBe("expired")
		expect(deps.onExpired).toHaveBeenCalledTimes(1)
	})

	it("G9 one probe at a time and at most one per minute", async () => {
		const { guard, deps, state } = makeGuard()
		const first = guard.suspect("api")
		const second = guard.suspect("api")
		expect(await first).toBe("alive")
		expect(await second).toBe("alive")
		expect(deps.probe).toHaveBeenCalledTimes(1)

		state.time = 59000
		expect(await guard.suspect("api")).toBe("skipped")
		expect(deps.probe).toHaveBeenCalledTimes(1)

		state.time = 60000
		expect(await guard.suspect("api")).toBe("alive")
		expect(deps.probe).toHaveBeenCalledTimes(2)
	})

	it("G10 a logout during the probe does not call onExpired", async () => {
		const { guard, deps, state } = makeGuard({
			probe: vi.fn(async () => {
				state.loggedIn = false
				return "expired"
			}),
		})
		await guard.suspect("api")
		expect(deps.onExpired).not.toHaveBeenCalled()
	})

	it("G12 a probe that throws resolves unknown", async () => {
		const { guard, deps } = makeGuard({
			probe: vi.fn().mockRejectedValue(new Error("probe blew up")),
		})
		expect(await guard.suspect("api")).toBe("unknown")
		expect(deps.onExpired).not.toHaveBeenCalled()
	})

	it("G11 an onExpired that throws still resolves expired", async () => {
		const { guard, deps } = makeGuard({
			probe: vi.fn().mockResolvedValue("expired"),
			onExpired: vi.fn().mockRejectedValue(new Error("boom")),
		})
		expect(await guard.suspect("api")).toBe("expired")
		expect(deps.onExpired).toHaveBeenCalledTimes(1)
	})
})
