// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Spec 099c2: the phone tickets that did not reach the kitchen, in the red band.
const impl = { get: vi.fn() }
vi.mock("@/utils/apiWrapper", () => ({
	call: async () => ({}),
	callGet: (method, params) => impl.get(method, params),
}))

import { usePhoneOrdersStore } from "@/stores/phoneOrders"
import KitchenBand from "./KitchenBand.vue"

enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr
beforeEach(() => {
	setActivePinia(createPinia())
	impl.get.mockReset()
})

const ticket = (over = {}) => ({
	request_id: "t1",
	ticket_no: 1,
	status: "Fallido",
	reason: "timeout",
	short_code: null,
	phone_order: "r1",
	order_short_code: "014",
	opened_at: "2027-01-01 11:05:00",
	opened_at_utc: "2027-01-01T16:05:00Z",
	...over,
})
const SERVER_ROW = {
	key: "INV-1",
	kind: "server",
	invoice: "INV-1",
	status: "Fallido",
	reason: "timeout",
	canRetry: true,
	canMarkTold: true,
}

// a charged order is not in the list, only its ticket in `kitchen`
async function phoneRows(kitchen) {
	impl.get.mockResolvedValue({ enabled: true, orders: [], kitchen })
	const store = usePhoneOrdersStore()
	await store.poll("P", false)
	return store.kitchenRows
}
const mountBand = (props) => mount(KitchenBand, { props, global: { mocks: { __: tr } } })
const buttons = (row) => row.findAll("button").map((b) => b.text())

describe("phone tickets in the kitchen band", () => {
	it("K1 the phone row stands next to the old ones", async () => {
		const rows = await phoneRows([
			ticket(),
			ticket({ request_id: "t2", order_short_code: null, status: "Pendiente" }),
		])
		const w = mountBand({
			rows: [SERVER_ROW, { key: "o1", kind: "offline" }, ...rows],
		})
		const items = w.findAll("li")
		expect(items).toHaveLength(4)
		expect(items[0].text()).toContain("INV-1")
		expect(items[1].text()).toBe("Offline sale: it goes to the kitchen when it syncs")
		expect(items[2].text()).toContain("Order to charge #014")
		expect(items[2].text()).toContain("No connection to the kitchen")
		expect(items[3].text()).toContain("Order to charge 11:05")
		await items[0].findAll("button")[0].trigger("click")
		expect(w.emitted("retry")).toEqual([["INV-1"]])
		expect(w.emitted("phone-retry")).toBeUndefined()
	})

	it("K2 a failed ticket of a charged order keeps Retry and Told the kitchen", async () => {
		const rows = await phoneRows([ticket()])
		expect(rows).toEqual([
			{
				key: "t1",
				kind: "phone",
				ticket: "t1",
				label: "#014",
				reason: "timeout",
				canRetry: true,
				canMarkTold: true,
			},
		])
		const w = mountBand({ rows })
		const row = w.get("li")
		expect(buttons(row)).toEqual(["Retry", "Told the kitchen"])
		for (const button of row.findAll("button")) await button.trigger("click")
		expect(w.emitted("phone-retry")).toEqual([["t1"]])
		expect(w.emitted("phone-told")).toEqual([["t1"]])
		expect(w.emitted("retry")).toBeUndefined()
		expect(w.emitted("told")).toBeUndefined()

		await w.setProps({ phoneBusy: ["t1"] })
		expect(row.findAll("button").every((b) => b.attributes("disabled") !== undefined)).toBe(true)
	})

	it("K3 an order conflict has no Retry", async () => {
		const rows = await phoneRows([ticket({ reason: "http_409_idempotency_conflict" })])
		const row = mountBand({ rows }).get("li")
		expect(buttons(row)).toEqual(["Told the kitchen"])
	})
})
