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
		expect(w.find("h4").text()).toBe("#002 · XX-0101-002 · Pickup · Ready")
	})

	it("D2: null, missing or empty ref looks like before", () => {
		const w = mountRows([
			row({ order_id: "o3", short_code: "003", fulfillment: "delivery", customer_ref: null }),
			row({ order_id: "o4", short_code: "004", fulfillment: "delivery" }),
			row({ order_id: "o5", short_code: "005", fulfillment: "delivery", customer_ref: "" }),
		])
		expect(w.findAll("h4").map((h) => h.text())).toEqual([
			"#003 · Delivery · Ready",
			"#004 · Delivery · Ready",
			"#005 · Delivery · Ready",
		])
	})

	it("D3: markup in the ref comes out as text, not as an element", () => {
		const w = mountRows([row({ customer_ref: "<b>XX</b>" })])
		expect(w.find("h4 b").exists()).toBe(false)
		expect(w.find("h4").text()).toContain("<b>XX</b>")
	})

	// Spec 082: the cashier reads words, not the raw status
	it("D4: completed and out_for_delivery come out as words", () => {
		const w = mountRows([
			row({ order_id: "o6", short_code: "006", status: "completed" }),
			row({ order_id: "o7", short_code: "007", fulfillment: "delivery", status: "out_for_delivery" }),
		])
		expect(w.findAll("h4").map((h) => h.text())).toEqual([
			"#006 · Pickup · Done in the app, not charged here yet",
			"#007 · Delivery · Out for delivery",
		])
	})
})
