// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { createCSRFAwareRequest } from "./csrf"

function httpError(status, message = "request failed") {
	return Object.assign(new Error(message), { response: { status } })
}

describe("createCSRFAwareRequest onAuthError (spec 073l)", () => {
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("C1 a 403 calls onAuthError once and rethrows the same error", async () => {
		const error = httpError(403)
		const onAuthError = vi.fn()
		const request = createCSRFAwareRequest(vi.fn().mockRejectedValue(error), {
			silent: true,
			onAuthError,
		})
		await expect(request()).rejects.toBe(error)
		expect(onAuthError).toHaveBeenCalledTimes(1)
		expect(onAuthError).toHaveBeenCalledWith(error)
	})

	it("C2 a 401 calls onAuthError once and rethrows the same error", async () => {
		const error = httpError(401)
		const onAuthError = vi.fn()
		const request = createCSRFAwareRequest(vi.fn().mockRejectedValue(error), {
			silent: true,
			onAuthError,
		})
		await expect(request()).rejects.toBe(error)
		expect(onAuthError).toHaveBeenCalledTimes(1)
	})

	it("C3 500, 417 and errors without a response do not call onAuthError", async () => {
		const onAuthError = vi.fn()
		for (const error of [httpError(500), httpError(417), new TypeError("Failed to fetch")]) {
			const request = createCSRFAwareRequest(vi.fn().mockRejectedValue(error), {
				silent: true,
				onAuthError,
			})
			await expect(request()).rejects.toBe(error)
		}
		expect(onAuthError).not.toHaveBeenCalled()
	})

	it("C4 without the option it just rethrows", async () => {
		const error = httpError(403)
		const request = createCSRFAwareRequest(vi.fn().mockRejectedValue(error), { silent: true })
		await expect(request()).rejects.toBe(error)
	})

	it("C5 an onAuthError that throws still surfaces the original error", async () => {
		const error = httpError(403)
		const onAuthError = vi.fn(() => {
			throw new Error("callback exploded")
		})
		const request = createCSRFAwareRequest(vi.fn().mockRejectedValue(error), {
			silent: true,
			onAuthError,
		})
		await expect(request()).rejects.toBe(error)
		expect(onAuthError).toHaveBeenCalledTimes(1)
	})

	it("C6 a CSRFTokenError refreshes the token and retries once", async () => {
		const fakeFetch = vi.fn().mockResolvedValue(
			new Response('{"message":{"csrf_token":"token-for-the-retry-0123456789"}}', {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		)
		vi.stubGlobal("fetch", fakeFetch)
		const original = vi
			.fn()
			.mockRejectedValueOnce({ exc_type: "CSRFTokenError" })
			.mockResolvedValueOnce("sale saved")
		const onAuthError = vi.fn()
		const request = createCSRFAwareRequest(original, { silent: true, onAuthError })
		await expect(request()).resolves.toBe("sale saved")
		expect(original).toHaveBeenCalledTimes(2)
		expect(fakeFetch).toHaveBeenCalledTimes(1)
		expect(onAuthError).not.toHaveBeenCalled()
	})
})
