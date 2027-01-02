import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it, vi } from "vitest"
import { createPhoneOrderCharger, resolvePhoneItem } from "./phoneOrderCharge"

// Spec 099c3, round 1. Only an answer that says so means the item is not sold.
const item = (over = {}) => ({ item_code: "DISH", ...over })
const refusal = (...messages) => Object.assign(new Error("x"), { exc_type: "ValidationError", messages })

const online = (search) => resolvePhoneItem("DISH", { offline: false, search, read: vi.fn() })
const offline = (read) => resolvePhoneItem("DISH", { offline: true, search: vi.fn(), read })

// the charger over the real lookup: what `answers` throws or returns for each code
async function chargeOf(codes, answers) {
	const order = { request_id: "r1", tickets: [{ items: codes.map((code) => ({ item_code: code, qty: 1 })) }] }
	const deps = {
		isCartEmpty: () => true,
		loadOrder: async () => order,
		resolveItem: (code) =>
			resolvePhoneItem(code, { offline: false, search: async (value) => answers(value) }),
		addBlock: vi.fn(),
		setPhoneOrder: vi.fn(),
		setMissing: vi.fn(),
	}
	return { outcome: await createPhoneOrderCharger(deps).charge(order), ...deps }
}
const switchedOff = (off) => (code) => {
	if (code === off) throw refusal("Error searching by barcode: x")
	return item({ item_code: code })
}

describe("resolvePhoneItem", () => {
	it("N1: a refusal of the application is final; anything else is a failed load", async () => {
		expect(await online(async () => item())).toEqual(item())
		for (const text of ["Not Found", "No encontrado", "Error searching by barcode: x"]) {
			expect(await online(async () => Promise.reject(refusal(text)))).toBeNull()
		}
		for (const error of [
			Object.assign(new Error("502"), { messages: ["Internal Server Error"] }),
			Object.assign(new Error("403"), { exc_type: "PermissionError" }),
			new TypeError("Failed to fetch"),
		]) {
			await expect(online(async () => Promise.reject(error))).rejects.toBe(error)
		}
		await expect(online(async () => undefined)).rejects.toThrow()
	})

	it("N2: another item answering is a missing item, online and offline", async () => {
		expect(await online(async () => item({ item_code: "OTHER" }))).toBeNull()
		expect(await offline(async () => item({ item_code: "dish" }))).toBeNull()
	})

	it("N6: a switched off dish between two does not block the order", async () => {
		const { outcome, addBlock, setPhoneOrder, setMissing } = await chargeOf(
			["DISH", "OFF", "SODA"],
			switchedOff("OFF"),
		)
		expect(outcome).toBe("loaded")
		expect(addBlock.mock.calls.map(([added]) => added.item_code)).toEqual(["DISH", "SODA"])
		expect(setPhoneOrder).toHaveBeenCalledTimes(1)
		expect(setMissing).toHaveBeenLastCalledWith(["OFF"])
	})

	it("N7: an order of one switched off dish resolves nothing", async () => {
		const { outcome, addBlock, setPhoneOrder } = await chargeOf(["OFF"], switchedOff("OFF"))
		expect(outcome).toBe("nothing_resolved")
		expect(addBlock).not.toHaveBeenCalled()
		expect(setPhoneOrder).not.toHaveBeenCalled()
	})

	it("N3: offline the cache is read by code; a failed read is not a missing item", async () => {
		const read = vi.fn(async () => item())
		expect(await offline(read)).toEqual(item())
		expect(read).toHaveBeenCalledWith("DISH")
		expect(await offline(async () => undefined)).toBeNull()
		expect(await offline(async () => item({ disabled: 1 }))).toBeNull()
		await expect(offline(async () => null)).rejects.toThrow()
		expect(await offline(async () => item({ has_batch_no: 1 }))).toBeNull()
	})

	it("N4: one failed lookup loads nothing", async () => {
		const addBlock = vi.fn()
		const setPhoneOrder = vi.fn()
		const order = {
			request_id: "r1",
			tickets: [{ items: [{ item_code: "DISH", qty: 1 }, { item_code: "SODA", qty: 1 }] }],
		}
		const charger = createPhoneOrderCharger({
			isCartEmpty: () => true,
			loadOrder: async () => order,
			resolveItem: async (code) => {
				if (code === "SODA") throw new Error("502")
				return item()
			},
			addBlock,
			setPhoneOrder,
			setMissing: vi.fn(),
		})
		expect(await charger.charge(order)).toBe("timeout")
		expect(addBlock).not.toHaveBeenCalled()
		expect(setPhoneOrder).not.toHaveBeenCalled()
		expect(charger.busy.value).toBe(false)
	})

	it("N5: nothing resolved never says to add by hand", () => {
		const page = readFileSync(
			fileURLToPath(new URL("../pages/POSSale.vue", import.meta.url)),
			"utf8",
		)
		const start = page.indexOf("async function handleChargePhoneOrder(")
		const handler = page.slice(start, page.indexOf("function handlePutBack(", start))
		expect(handler).toContain(
			"This order could not be loaded: {0}. Do not add it by hand: the kitchen would get it again. Try again or tell the owner.",
		)
		expect(handler).not.toContain("Add them by hand")
	})
})
