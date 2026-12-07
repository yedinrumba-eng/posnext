import { describe, expect, it } from "vitest"
import { hasUomChoice, shownUom } from "./uomChoice"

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

// Spec 073e: "Nos" is the default count unit; it is only worth showing when there is something else.
describe("shownUom", () => {
	const scannedNos = { uom: "Nos", stock_uom: "Nos", item_uoms: [{ uom: "Nos", conversion_factor: 1.0 }] }

	it("is empty for Nos with no other unit, by grid or scan, and without unit or item", () => {
		expect(shownUom({ uom: "Nos", stock_uom: "Nos", item_uoms: [] })).toBe("")
		expect(shownUom(scannedNos)).toBe("")
		expect(shownUom({ stock_uom: "Nos" })).toBe("")
		expect(shownUom({ item_uoms: [] })).toBe("")
		expect(shownUom({})).toBe("")
		expect(shownUom(null)).toBe("")
		expect(shownUom(undefined)).toBe("")
	})

	it("shows Pound, by grid or scan, also with only the stock unit", () => {
		expect(shownUom({ uom: "Pound", stock_uom: "Pound", item_uoms: [] })).toBe("Pound")
		expect(
			shownUom({
				uom: "Pound",
				stock_uom: "Pound",
				item_uoms: [{ uom: "Pound", conversion_factor: 1.0 }],
			}),
		).toBe("Pound")
		expect(shownUom({ stock_uom: "Pound" })).toBe("Pound")
	})

	it("shows Nos when there is another unit, and the line unit when it is Box", () => {
		expect(
			shownUom({
				uom: "Nos",
				stock_uom: "Nos",
				item_uoms: [
					{ uom: "Nos", conversion_factor: 1.0 },
					{ uom: "Box", conversion_factor: 12 },
				],
			}),
		).toBe("Nos")
		expect(shownUom({ uom: "Box", stock_uom: "Nos", item_uoms: [] })).toBe("Box")
	})

	it("only hides the raw value Nos, not nos or Unidades", () => {
		expect(shownUom({ uom: "nos", stock_uom: "nos", item_uoms: [] })).toBe("nos")
		expect(shownUom({ uom: "Unidades", stock_uom: "Unidades", item_uoms: [] })).toBe("Unidades")
	})
})
