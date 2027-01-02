import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Spec 099c3. The charger with fake deps; H5 runs it on the real cart, resources faked by url.
const { resources } = vi.hoisted(() => ({ resources: {} }))
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: (options) => {
		const resource = {
			submit: vi.fn(async () => ({ name: "INV-1" })),
			reload: vi.fn(),
			data: null,
			error: null,
		}
		resources[options.url] = resource
		return resource
	},
}))
vi.mock("@/utils/offline", () => ({
	isOffline: () => false,
	getSetting: vi.fn(async () => null),
	setSetting: vi.fn(async () => undefined),
}))
vi.mock("@/stores/serialNumber", () => ({
	useSerialNumberStore: () => ({ returnSerials: vi.fn() }),
}))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}))
vi.mock("@/stores/posOffers", () => ({
	usePOSOffersStore: () => ({
		hasFetched: false,
		ensureOffersFetched: async () => {},
		updateCartSnapshot: () => {},
		checkOfferEligibility: () => ({ eligible: true }),
		allEligibleOffers: [],
		autoEligibleOffers: [],
	}),
}))

import { usePOSCartStore } from "@/stores/posCart"
import { CHARGE_TIMEOUT_MS } from "./appOrderCharge"
import { callTime, createPhoneOrderCharger, phonePlan } from "./phoneOrderCharge"
import { phoneLines } from "./phoneOrders"

const CHOICES = '[{"group":"a","choice":"b"}]'

const line = (item_code, qty, over = {}) => ({
	item_code,
	item_name: `Name ${item_code}`,
	item_group: "Kitchen",
	qty,
	uom: "Nos",
	korvex_choices: null,
	korvex_choices_text: null,
	korvex_line_note: null,
	korvex_extra_of: null,
	...over,
})
const extra = (item_code, qty, dish = "DISH") => line(item_code, qty, { korvex_extra_of: dish })
const ordered = (...tickets) => ({
	request_id: "r1",
	opened_at_utc: "2027-01-01T16:05:00Z",
	tickets: tickets.map((items, i) => ({ request_id: `t${i}`, status: "Enviado", items })),
})

const catalog = (item_code, rate = 5) => ({
	item_code,
	item_name: `Name ${item_code}`,
	item_group: "Kitchen",
	rate,
	price_list_rate: rate,
	uom: "Nos",
	stock_uom: "Nos",
	item_uoms: [],
})

function setup(order, overrides = {}, options = undefined) {
	const log = []
	const state = { empty: true }
	const deps = {
		isCartEmpty: () => state.empty,
		loadOrder: async () => order,
		resolveItem: async (code) => catalog(code),
		addBlock: (item, extraItems, qty) =>
			log.push(["addBlock", item.item_code, qty, extraItems.map((entry) => entry.item_code)]),
		setPhoneOrder: (value) => log.push(["setPhoneOrder", value.request_id]),
		setMissing: (names) => log.push(["setMissing", names]),
		...overrides,
	}
	return { charger: createPhoneOrderCharger(deps, options), log, state }
}

const named = (log, name) => log.filter((entry) => entry[0] === name)

beforeEach(() => {
	for (const url of Object.keys(resources)) delete resources[url]
	globalThis.__ = (text) => text
	setActivePinia(createPinia())
})

describe("createPhoneOrderCharger", () => {
	it("H1: a cart with something loads nothing, and a second tap is busy", async () => {
		const order = ordered([line("DISH", 1)])
		const full = setup(order)
		full.state.empty = false
		expect(await full.charger.charge(order)).toBe("cart_not_empty")
		expect(full.log).toEqual([])

		const { charger, log } = setup(order)
		const first = charger.charge(order)
		expect(charger.busy.value).toBe(true)
		expect(await charger.charge(order)).toBe("busy")
		expect(await first).toBe("loaded")
		expect(named(log, "addBlock")).toHaveLength(1)
		expect(charger.busy.value).toBe(false)
	})

	it("H2: the lines enter in order, then the link; a closed order or nothing resolved sets none", async () => {
		const order = ordered([line("DISH", 2)], [line("SODA", 1)])
		const { charger, log } = setup(order)
		expect(await charger.charge(order)).toBe("loaded")
		expect(log).toEqual([
			["setMissing", []],
			["addBlock", "DISH", 2, []],
			["addBlock", "SODA", 1, []],
			["setPhoneOrder", "r1"],
			["setMissing", []],
		])

		const closed = setup(order, { loadOrder: async () => null })
		expect(await closed.charger.charge(order)).toBe("not_open")
		expect(named(closed.log, "addBlock")).toEqual([])
		expect(named(closed.log, "setPhoneOrder")).toEqual([])

		const none = setup(order, { resolveItem: async () => null })
		expect(await none.charger.charge(order)).toBe("nothing_resolved")
		expect(named(none.log, "addBlock")).toEqual([])
		expect(named(none.log, "setPhoneOrder")).toEqual([])
		expect(none.log.at(-1)).toEqual(["setMissing", ["Name DISH", "Name SODA"]])
	})

	it("H3: the same dish with the same extra in two tickets is one line of two", async () => {
		const order = ordered([line("DISH", 1), extra("EXTRA", 1)], [line("DISH", 1), extra("EXTRA", 1)])
		expect(phonePlan(order)).toEqual([
			{
				code: "DISH",
				qty: 2,
				fields: { korvex_addons: '{"x":["EXTRA"],"d":[],"n":""}' },
				extras: ["EXTRA"],
			},
		])
		const { charger, log } = setup(order)
		await charger.charge(order)
		expect(named(log, "addBlock")).toEqual([["addBlock", "DISH", 2, ["EXTRA"]]])

		// another note, option or extra is another line
		const apart = ordered(
			[line("DISH", 1)],
			[line("DISH", 1, { korvex_line_note: "no salt" })],
			[line("DISH", 1, { korvex_choices: CHOICES })],
			[line("DISH", 1), extra("EXTRA", 1)],
		)
		expect(phonePlan(apart).map((entry) => entry.qty)).toEqual([1, 1, 1, 1])

		const cart = usePOSCartStore()
		const real = setup(order, {
			isCartEmpty: () => cart.isEmpty,
			resolveItem: async (code) => catalog(code, code === "DISH" ? 10 : 2),
			addBlock: (item, extraItems, qty) => cart.addPhoneBlock(item, extraItems, qty, {}),
		})
		await real.charger.charge(order)
		expect(cart.invoiceItems.map((row) => [row.item_code, row.quantity])).toEqual([
			["DISH", 2],
			["EXTRA", 2],
		])
		expect(cart.grandTotal).toBe(24)
	})

	it("H4: what is off since the call is named, and the rest is loaded", async () => {
		const order = ordered([line("DISH", 1), extra("EXTRA", 1), line("SODA", 1)])
		const { charger, log } = setup(order, {
			resolveItem: async (code) => {
				if (code === "SODA") throw new Error("disabled")
				return code === "EXTRA" ? null : catalog(code)
			},
		})
		expect(await charger.charge(order)).toBe("loaded")
		expect(named(log, "addBlock")).toEqual([["addBlock", "DISH", 1, []]])
		expect(log.at(-1)).toEqual(["setMissing", ["Name EXTRA", "Name SODA"]])
	})

	it("H5: option, note and extra travel again as they were", async () => {
		const order = ordered([
			line("DISH", 2, {
				korvex_choices: CHOICES,
				korvex_choices_text: "B",
				korvex_line_note: "no salt",
			}),
			extra("EXTRA", 2),
			line("SODA", 1),
		])
		const cart = usePOSCartStore()
		cart.setCustomer("CUST-A")
		const { charger } = setup(order, {
			isCartEmpty: () => cart.isEmpty,
			addBlock: (item, extraItems, qty) => cart.addPhoneBlock(item, extraItems, qty, {}),
		})
		await charger.charge(order)
		await cart.submitInvoice()
		const data = resources["pos_next.api.invoices.update_invoice"].submit.mock.calls.at(-1)[0].data
		const sent = data.items.map((row) => ({ ...row, quantity: row.qty }))
		expect(JSON.parse(JSON.stringify(phoneLines(sent)))).toEqual([
			{ item_code: "DISH", qty: 2, uom: "Nos", korvex_choices: CHOICES, korvex_line_note: "no salt" },
			{ item_code: "EXTRA", qty: 2, uom: "Nos", korvex_extra_of: "DISH" },
			{ item_code: "SODA", qty: 1, uom: "Nos" },
		])
	})

	it("H6: a lookup without an answer gives timeout and adds nothing", async () => {
		expect(CHARGE_TIMEOUT_MS).toBe(20000)
		const order = ordered([line("DISH", 1)])
		const { charger, log } = setup(
			order,
			{ resolveItem: () => new Promise(() => {}) },
			{ timeoutMs: 10 },
		)
		expect(await charger.charge(order)).toBe("timeout")
		expect(named(log, "addBlock")).toEqual([])
		expect(named(log, "setPhoneOrder")).toEqual([])
		expect(charger.busy.value).toBe(false)
	})

	it("H7: the hour of the call, only when it can be trusted", () => {
		const now = Date.parse("2027-01-30T12:00:00Z")
		const at = (opened_at_utc) => callTime({ opened_at_utc }, now)
		expect(at("2027-01-30T11:00:00Z")).toBe(Date.parse("2027-01-30T11:00:00Z"))
		expect(at("2027-01-01T12:00:00Z")).toBe(Date.parse("2027-01-01T12:00:00Z"))
		expect(at("2027-01-01T11:59:59Z")).toBeNull()
		expect(at("2027-01-30T12:00:01Z")).toBeNull()
		expect(at("no date")).toBeNull()
		expect(at(undefined)).toBeNull()
		expect(callTime(null, now)).toBeNull()
	})
})
