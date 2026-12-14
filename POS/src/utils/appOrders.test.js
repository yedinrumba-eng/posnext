import { describe, expect, it } from "vitest"
import {
	appStatusText,
	appTotalMismatch,
	appTotalNotice,
	cartPlan,
	daysOld,
	fulfillmentText,
	isShownMethod,
	paymentText,
	pickDefaultMethod,
	registerPriceMatches,
	syncWarningText,
	visiblePaymentMethods,
} from "./appOrders"

// Spec 031a4. Pure rules of the app orders in the POS.
const METHODS = [
	{ mode_of_payment: "Cash" },
	{ mode_of_payment: "Card (Driver)" },
	{ mode_of_payment: "Card" },
]

describe("visiblePaymentMethods", () => {
	it("B1: hides Card (Driver) unless the cart comes from a delivery order", () => {
		const none = visiblePaymentMethods(METHODS, "Card (Driver)", null)
		expect(none.map((m) => m.mode_of_payment)).toEqual(["Cash", "Card"])
		const pickup = visiblePaymentMethods(METHODS, "Card (Driver)", { fulfillment: "pickup" })
		expect(pickup.map((m) => m.mode_of_payment)).toEqual(["Cash", "Card"])
		const delivery = visiblePaymentMethods(METHODS, "Card (Driver)", { fulfillment: "delivery" })
		expect(delivery).toEqual(METHODS)
	})
	it("B2: without driverCardMode the methods do not change", () => {
		expect(visiblePaymentMethods(METHODS, null, null)).toEqual(METHODS)
		expect(visiblePaymentMethods(METHODS, null, { fulfillment: "pickup" })).toEqual(METHODS)
	})
})

describe("appTotalMismatch", () => {
	it("B3: 32.49 minus 0.50 against 3199 cents is fine, 3200 is a mismatch", () => {
		expect(appTotalMismatch(32.49, 0.5, 3199)).toBe(false)
		expect(appTotalMismatch(32.49, 0.5, 3200)).toBe(true)
	})
	it("is false when the app total is not an integer", () => {
		expect(appTotalMismatch(10, 0, null)).toBe(false)
		expect(appTotalMismatch(10, 0, undefined)).toBe(false)
		expect(appTotalMismatch(10, 0, 10.5)).toBe(false)
		expect(appTotalMismatch(10, 0, "1000")).toBe(false)
	})
})

describe("cartPlan", () => {
	const lines = [
		{ line_no: 2, product_id: "B", qty: 3 },
		{ line_no: 1, product_id: "A", qty: 1 },
	]
	it("orders lines by line_no", () => {
		const plan = cartPlan(lines, 0, "DELIVERY")
		expect(plan.entries).toEqual([
			{ code: "A", qty: 1, kind: "line" },
			{ code: "B", qty: 3, kind: "line" },
		])
		expect(plan.missingFee).toBe(false)
	})
	it("B4: delivery 0 has no fee line; delivery 300 without item is missingFee", () => {
		expect(cartPlan(lines, 0, null).entries.some((e) => e.kind === "fee")).toBe(false)
		const noItem = cartPlan(lines, 300, null)
		expect(noItem.missingFee).toBe(true)
		expect(noItem.entries.some((e) => e.kind === "fee")).toBe(false)
	})
	it("D-031a.10: delivery with item adds one fee line, qty 1, at the end", () => {
		const plan = cartPlan(lines, 300, "DELIVERY")
		expect(plan.entries[plan.entries.length - 1]).toEqual({ code: "DELIVERY", qty: 1, kind: "fee" })
		expect(plan.missingFee).toBe(false)
	})
	it("does not mutate the input", () => {
		const copy = JSON.parse(JSON.stringify(lines))
		cartPlan(lines, 0, null)
		expect(lines).toEqual(copy)
	})
})

describe("daysOld", () => {
	it("counts whole days", () => {
		expect(daysOld("2026-11-20", "2026-11-23")).toBe(3)
		expect(daysOld("2026-11-23", "2026-11-23")).toBe(0)
		expect(daysOld("2026-10-31", "2026-11-02")).toBe(2)
	})
	it("invalid or negative is 0", () => {
		expect(daysOld("nope", "2026-11-23")).toBe(0)
		expect(daysOld(null, "2026-11-23")).toBe(0)
		expect(daysOld("2026-11-25", "2026-11-23")).toBe(0)
	})
})

describe("texts", () => {
	it("fulfillmentText", () => {
		expect(fulfillmentText("delivery")).toBe("Delivery")
		expect(fulfillmentText("pickup")).toBe("Pickup")
		expect(fulfillmentText("x")).toBe("Unknown")
	})
	it("paymentText", () => {
		expect(paymentText("cash")).toBe("Pays cash")
		expect(paymentText("terminal")).toBe("Pays by card")
		expect(paymentText("online_card")).toBe("Paid online")
		expect(paymentText("x")).toBe("Payment not known")
	})
	it("syncWarningText", () => {
		expect(syncWarningText({ ok: true })).toBeNull()
		expect(syncWarningText({ ok: false, stopped: 1 })).toBe("App orders stopped syncing. Tell the owner.")
		expect(syncWarningText({ ok: false, stopped: 0 })).toBe(
			"App orders are not up to date. Tell the owner if this stays.",
		)
		expect(syncWarningText(null)).toBe("App orders are not up to date. Tell the owner if this stays.")
	})
})

// Spec 031a4a. The preselected method must come from the methods that are shown.
describe("pickDefaultMethod / isShownMethod", () => {
	it("the visible default wins over the first one", () => {
		const methods = [
			{ mode_of_payment: "Cash" },
			{ mode_of_payment: "Card", default: 1 },
		]
		expect(pickDefaultMethod(methods)).toBe(methods[1])
	})
	it("B7: with Card (Driver) as profile default and already filtered, the first left is picked", () => {
		const shown = visiblePaymentMethods(
			[
				{ mode_of_payment: "Cash" },
				{ mode_of_payment: "Card (Driver)", default: 1 },
				{ mode_of_payment: "Card" },
			],
			"Card (Driver)",
			null,
		)
		expect(pickDefaultMethod(shown)).toEqual({ mode_of_payment: "Cash" })
	})
	it("empty or not an array gives null; isShownMethod is true only for a listed method", () => {
		expect(pickDefaultMethod([])).toBeNull()
		expect(pickDefaultMethod(null)).toBeNull()
		expect(isShownMethod(METHODS, { mode_of_payment: "Cash" })).toBe(true)
		expect(isShownMethod(METHODS, { mode_of_payment: "Zelle" })).toBe(false)
		expect(isShownMethod(METHODS, null)).toBe(false)
		expect(isShownMethod(null, { mode_of_payment: "Cash" })).toBe(false)
	})
})

// Spec 082. Weight lines, the payment notice and the status words.
describe("spec 082 rules", () => {
	it("P1: cartPlan lines carry unitCents as the server sent it; the fee line does not", () => {
		const plan = cartPlan(
			[
				{ line_no: 1, product_id: "A", qty: 2, unit_cents: 1199 },
				{ line_no: 2, product_id: "B", qty: 1 },
			],
			300,
			"DELIVERY",
		)
		expect(plan.entries[0]).toEqual({ code: "A", qty: 2, kind: "line", unitCents: 1199 })
		expect(plan.entries[1].unitCents).toBeUndefined()
		expect(plan.entries[2]).toEqual({ code: "DELIVERY", qty: 1, kind: "fee" })
		expect(plan.entries[2]).not.toHaveProperty("unitCents")
	})
	it("P2: registerPriceMatches is true only for a positive integer equal to the price in cents", () => {
		expect(registerPriceMatches({ price_list_rate: 11.99 }, 1199)).toBe(true)
		expect(registerPriceMatches({ price_list_rate: 4.35 }, 435)).toBe(true)
		expect(registerPriceMatches({ rate: 11.99 }, 1199)).toBe(true)
		expect(registerPriceMatches({ price_list_rate: 1 }, 1199)).toBe(false)
		for (const bad of [0, null, undefined, "1199", 1199.5]) {
			expect(registerPriceMatches({ price_list_rate: 11.99 }, bad)).toBe(false)
		}
		expect(registerPriceMatches({}, 1199)).toBe(false)
		expect(registerPriceMatches({ price_list_rate: 0 }, 0)).toBe(false)
		expect(registerPriceMatches(null, 1199)).toBe(false)
		expect(registerPriceMatches(undefined, 1199)).toBe(false)
	})
	it("P3: appTotalNotice is missing, register or null", () => {
		expect(appTotalNotice(13.23, 0, 2522, ["WEIGHT-A"])).toBe("missing")
		expect(appTotalNotice(13.23, 0, 2522, [])).toBe("register")
		expect(appTotalNotice(25.22, 0, 2522, ["WEIGHT-A"])).toBeNull()
	})
	it("P4: appStatusText gives words for the six states and Unknown for the rest", () => {
		expect(appStatusText("new")).toBe("New")
		expect(appStatusText("received")).toBe("Received")
		expect(appStatusText("preparing")).toBe("Preparing")
		expect(appStatusText("ready")).toBe("Ready")
		expect(appStatusText("out_for_delivery")).toBe("Out for delivery")
		expect(appStatusText("completed")).toBe("Done in the app, not charged here yet")
		expect(appStatusText("x")).toBe("Unknown")
		expect(appStatusText(null)).toBe("Unknown")
	})

	// Spec 083b. The choices of the app line travel with the plan entry.
	it("P5: cartPlan lines carry choices as the server sent them; the fee line does not", () => {
		const plan = cartPlan(
			[
				{ line_no: 1, product_id: "A", qty: 1, choices: { "meat-1": "beef" } },
				{ line_no: 2, product_id: "B", qty: 1 },
			],
			300,
			"DELIVERY",
		)
		expect(plan.entries[0].choices).toEqual({ "meat-1": "beef" })
		expect(plan.entries[1].choices).toBeUndefined()
		expect(plan.entries[2]).not.toHaveProperty("choices")
		expect(plan.entries[2]).toEqual({ code: "DELIVERY", qty: 1, kind: "fee" })
	})
})
