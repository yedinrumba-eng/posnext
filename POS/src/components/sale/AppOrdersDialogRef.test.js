// @vitest-environment jsdom
import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
vi.mock("frappe-ui", () => ({
	Dialog: { props: ["modelValue", "options"], template: '<div><slot name="body-content" /></div>' },
}))
vi.mock("@/utils/currency", () => ({ formatCurrency: String }))
import AppOrdersDialog from "./AppOrdersDialog.vue"

const tr = (text, values) => (values ? text.replace(/{(\d+)}/g, (_, n) => values[n]) : text)
globalThis.__ = tr

// Spec 078p. The row shows the customer ref when the server sends one. Refs are made up.
const row = (extra) => ({
	order_id: "o1",
	short_code: "002",
	fulfillment: "pickup",
	status: "ready",
	service_day: "2026-01-01",
	total_cents: 1000,
	payment: "cash",
	tip_cents: 0,
	...extra,
})
const mountRows = (toCharge) =>
	mount(AppOrdersDialog, {
		props: { modelValue: true, cartEmpty: true, today: "2026-01-01", toCharge },
		global: { mocks: { __: tr } },
	})

describe("AppOrdersDialog rows (078p)", () => {
	it("D1: a pickup row with a ref shows it after the short code", () => {
		const w = mountRows([row({ customer_ref: "XX-0101-002" })])
		expect(w.find("h4").text()).toBe("#002 · XX-0101-002 · Pickup · ready")
	})

	it("D2: null, missing or empty ref looks like before", () => {
		const w = mountRows([
			row({ order_id: "o3", short_code: "003", fulfillment: "delivery", customer_ref: null }),
			row({ order_id: "o4", short_code: "004", fulfillment: "delivery" }),
			row({ order_id: "o5", short_code: "005", fulfillment: "delivery", customer_ref: "" }),
		])
		expect(w.findAll("h4").map((h) => h.text())).toEqual([
			"#003 · Delivery · ready",
			"#004 · Delivery · ready",
			"#005 · Delivery · ready",
		])
	})

	it("D3: markup in the ref comes out as text, not as an element", () => {
		const w = mountRows([row({ customer_ref: "<b>XX</b>" })])
		expect(w.find("h4 b").exists()).toBe(false)
		expect(w.find("h4").text()).toContain("<b>XX</b>")
	})
})
