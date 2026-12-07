import { describe, expect, it } from "vitest"
import { hasUomChoice } from "./uomChoice"

// Spec 073d: the scan puts the stock unit in item_uoms, the grid leaves it out.
describe("hasUomChoice", () => {
	it("is false when item_uoms only holds the stock unit, whatever item.uom says", () => {
		const scanned = {
			uom: "Nos",
			stock_uom: "Nos",
			item_uoms: [{ uom: "Nos", conversion_factor: 1.0 }],
		}
		expect(hasUomChoice(scanned)).toBe(false)
		expect(hasUomChoice({ ...scanned, uom: "Box" })).toBe(false)
	})

	it("is true when there is a unit other than the stock one", () => {
		expect(
			hasUomChoice({
				stock_uom: "Nos",
				item_uoms: [
					{ uom: "Nos", conversion_factor: 1.0 },
					{ uom: "Box", conversion_factor: 12 },
				],
			}),
		).toBe(true)
		expect(
			hasUomChoice({ stock_uom: "Nos", item_uoms: [{ uom: "Box", conversion_factor: 12 }] }),
		).toBe(true)
	})

	it("is false without item or without a usable item_uoms", () => {
		expect(hasUomChoice(null)).toBe(false)
		expect(hasUomChoice(undefined)).toBe(false)
		expect(hasUomChoice({ stock_uom: "Nos" })).toBe(false)
		expect(hasUomChoice({ stock_uom: "Nos", item_uoms: null })).toBe(false)
		expect(hasUomChoice({ stock_uom: "Nos", item_uoms: "Box" })).toBe(false)
		expect(hasUomChoice({ stock_uom: "Nos", item_uoms: [] })).toBe(false)
	})

	it("ignores empty rows and asks when there is no stock unit to compare", () => {
		expect(
			hasUomChoice({ stock_uom: "Nos", item_uoms: [null, {}, { uom: "" }, { uom: null }] }),
		).toBe(false)
		expect(hasUomChoice({ item_uoms: [{ uom: "Nos", conversion_factor: 1.0 }] })).toBe(true)
	})
})
