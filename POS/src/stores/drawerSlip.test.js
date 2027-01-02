import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Spec 098. The server is faked.
const { callGet } = vi.hoisted(() => ({ callGet: vi.fn() }))
vi.mock("@/utils/apiWrapper", () => ({ callGet }))

const { useDrawerSlipStore } = await import("./drawerSlip")

const OFF = { enabled: false, mark: false }
const httpError = (status) => Object.assign(new Error("http"), { response: { status } })

beforeEach(() => {
	setActivePinia(createPinia())
	callGet.mockReset()
})

describe("drawer slip store", () => {
	it("K1 the server turns the slip and the line on", async () => {
		const store = useDrawerSlipStore()
		expect(store.setup).toEqual(OFF)
		callGet.mockResolvedValueOnce({ enabled: true, mark: false })
		await store.load("P1")
		expect(callGet).toHaveBeenCalledWith("korvexcio.retail.drawer_slip.get_drawer_slip_setup", {
			pos_profile: "P1",
		})
		expect(store.setup).toEqual({ enabled: true, mark: false })
		callGet.mockResolvedValueOnce({ enabled: true, mark: true })
		await store.load("P1")
		expect(store.setup).toEqual({ enabled: true, mark: true })
	})

	it("K2 off, a strange answer and a missing method stay off and never throw", async () => {
		const store = useDrawerSlipStore()
		for (const answer of [
			{ enabled: false },
			null,
			{},
			{ enabled: 1 },
			{ enabled: "true", mark: true },
		]) {
			callGet.mockResolvedValueOnce({ enabled: true, mark: true })
			await store.load("P1")
			callGet.mockResolvedValueOnce(answer)
			await store.load("P1")
			expect(store.setup, JSON.stringify(answer)).toEqual(OFF)
		}
		callGet.mockResolvedValueOnce({ enabled: true, mark: "yes" })
		await store.load("P1")
		expect(store.setup).toEqual({ enabled: true, mark: false })
		callGet.mockRejectedValueOnce(httpError(404))
		await expect(store.load("P1")).resolves.toBeUndefined()
		expect(store.setup).toEqual(OFF)
		callGet.mockClear()
		await store.load("")
		expect(callGet).not.toHaveBeenCalled()
		expect(store.setup).toEqual(OFF)
	})

	it("K3 without an answer retry asks again, after an answer it does not", async () => {
		const store = useDrawerSlipStore()
		for (const error of [new Error("network"), httpError(408), httpError(429), httpError(503)]) {
			callGet.mockReset()
			callGet.mockRejectedValueOnce(error)
			await store.load("P1")
			callGet.mockResolvedValueOnce({ enabled: true })
			await store.retry()
			expect(callGet).toHaveBeenCalledTimes(2)
			expect(store.setup).toEqual({ enabled: true, mark: false })
			await store.retry()
			expect(callGet).toHaveBeenCalledTimes(2)
		}
		callGet.mockReset()
		callGet.mockRejectedValueOnce(httpError(404))
		await store.load("P1")
		await store.retry()
		expect(callGet).toHaveBeenCalledTimes(1)
	})

	it("K4 the answer for an earlier profile is thrown away", async () => {
		const store = useDrawerSlipStore()
		let answer
		callGet.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					answer = resolve
				}),
		)
		const first = store.load("P1")
		callGet.mockResolvedValueOnce({ enabled: false })
		await store.load("P2")
		answer({ enabled: true, mark: true })
		await first
		expect(store.setup).toEqual(OFF)
	})
})
