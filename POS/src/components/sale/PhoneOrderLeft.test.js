// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

// Spec 099d: "It left" and "Print slip again" in the list of phone orders.
vi.mock("@/utils/offline", () => ({ isOffline: () => false }))
vi.mock("frappe-ui", () => ({
	Dialog: {
		props: ["modelValue"],
		template: '<div v-if="modelValue"><slot name="body-content" /></div>',
	},
}))

import PhoneOrdersDialog from "./PhoneOrdersDialog.vue"

enableAutoUnmount(afterEach)
const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

const order = (over = {}) => ({
	request_id: "r1",
	fulfillment: "delivery",
	customer_name: "X",
	quoted_cents: 1250,
	opened_at: "2027-01-01 11:05:00",
	opened_at_utc: "2027-01-01T16:05:00Z",
	left_at: null,
	tickets: [],
	...over,
})
const at = (w, name) => w.find(`[data-test="phone-${name}"]`)

describe("phone delivery out", () => {
	it("M1 a delivery has It left or Print slip again; a pick up has neither", async () => {
		const out = order({ request_id: "r2", left_at: "2027-01-01 11:40:00", opened_at: "2027-01-01 11:06:00" })
		const pickup = order({ request_id: "r3", fulfillment: "pickup", opened_at: "2027-01-01 11:07:00" })
		const w = mount(PhoneOrdersDialog, {
			props: { show: true, orders: [order(), out, pickup] },
			global: { mocks: { __: tr } },
		})
		const rows = w.findAll('[data-test="phone-order"]')
		expect(at(rows[0], "leave").text()).toBe("It left")
		expect(at(rows[0], "reprint").exists()).toBe(false)
		expect(at(rows[1], "reprint").text()).toBe("Print slip again")
		expect(at(rows[1], "leave").exists()).toBe(false)
		expect(at(rows[2], "leave").exists()).toBe(false)
		expect(at(rows[2], "reprint").exists()).toBe(false)
		for (const button of [at(rows[0], "leave"), at(rows[1], "reprint")]) {
			expect(button.classes()).toContain("min-h-[48px]")
		}

		await at(rows[0], "leave").trigger("click")
		await at(rows[1], "reprint").trigger("click")
		expect(w.emitted("left")).toEqual([[order()]])
		expect(w.emitted("reprint")).toEqual([[out]])

		// they work without internet, and stop while that order has a call in flight
		await w.setProps({ offline: true })
		expect(at(rows[0], "leave").attributes("disabled")).toBeUndefined()
		expect(at(rows[1], "reprint").attributes("disabled")).toBeUndefined()
		await w.setProps({ busy: ["r1"] })
		expect(at(rows[0], "leave").attributes("disabled")).toBeDefined()
		expect(at(rows[1], "reprint").attributes("disabled")).toBeUndefined()
	})
})
