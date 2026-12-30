import { describe, expect, it } from "vitest"
import { createAppOrderCharger } from "./appOrderCharge"

// Spec 094b. The gift of an app order travels with the order in the cart.
const GIFT = {
	offer_id: "APP-GIFT",
	line_no: 2,
	product_id: "SODA-A",
	saving_cents: 400,
	trigger_product_ids: ["FRY-A"],
}

const ORDER = {
	order_id: "o1",
	short_code: "A1",
	fulfillment: "pickup",
	total_cents: 3000,
	tip_cents: 0,
	delivery_cents: 0,
	chargeable: true,
	lines: [
		{ line_no: 1, product_id: "FRY-A", qty: 2 },
		{ line_no: 2, product_id: "SODA-A", qty: 1 },
	],
}

// What setAppOrder gets on each of its two paths: lines charged, or only the delivery fee
async function linked(extra) {
	const results = []
	for (const path of ["charged", "fee_only"]) {
		const feeOnly = path === "fee_only"
		const seen = []
		const charger = createAppOrderCharger({
			isCartEmpty: () => true,
			loadOrder: async () => ({
				...ORDER,
				...(feeOnly ? { fulfillment: "delivery", delivery_cents: 300 } : {}),
				...extra,
			}),
			refresh: async () => {},
			deliveryFeeItem: () => "DELIVERY",
			resolveItem: async (code) => (feeOnly && code !== "DELIVERY" ? null : { item_code: code }),
			addItem: () => {},
			setAppOrder: (value) => seen.push(value),
			setMissing: () => {},
			setUnresolved: () => {},
		})
		expect(await charger.charge("o1")).toBe(path)
		expect(seen).toHaveLength(1)
		results.push([path, seen[0]])
	}
	return results
}

describe("the gift of an app order", () => {
	it("O1: the gift reaches the cart whole on both paths", async () => {
		for (const [path, value] of await linked({ gift: { ...GIFT } })) {
			expect(value.gift, path).toEqual(GIFT)
			expect(value.order_id, path).toBe("o1")
		}
	})

	it("O2: without a gift, or with a broken one, there is no key", async () => {
		const broken = [
			{},
			{ gift: undefined },
			{ gift: null },
			{ gift: "SODA-A" },
			{ gift: {} },
			{ gift: { ...GIFT, offer_id: "" } },
			{ gift: { ...GIFT, offer_id: 7 } },
			{ gift: { ...GIFT, offer_id: undefined } },
			{ gift: { ...GIFT, product_id: "" } },
			{ gift: { ...GIFT, product_id: 7 } },
			{ gift: { ...GIFT, product_id: undefined } },
			{ gift: { ...GIFT, trigger_product_ids: undefined } },
			{ gift: { ...GIFT, trigger_product_ids: null } },
			{ gift: { ...GIFT, trigger_product_ids: "FRY-A" } },
			{ gift: { ...GIFT, trigger_product_ids: [] } },
			{ gift: { ...GIFT, trigger_product_ids: [""] } },
			{ gift: { ...GIFT, trigger_product_ids: [7] } },
			{ gift: { ...GIFT, trigger_product_ids: ["FRY-A", ""] } },
		]
		for (const extra of broken) {
			for (const [path, value] of await linked(extra)) {
				expect(value, `${path} ${JSON.stringify(extra)}`).not.toHaveProperty("gift")
			}
		}
	})
})
