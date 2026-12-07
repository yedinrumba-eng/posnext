/**
 * True when the cashier has a real unit to pick for this item (spec 073d).
 *
 * The barcode scan puts the stock unit in `item_uoms`, the grid leaves it out, so the stock unit
 * alone is no choice. Empty rows are ignored. An item without `stock_uom` has no base unit to
 * compare with, so any row with a unit counts (D-073d.1). `item.uom` is not looked at (D-073d.2).
 *
 * @param {{stock_uom?: string, item_uoms?: Array<{uom?: string}|null>}|null|undefined} item
 * @returns {boolean}
 */
export function hasUomChoice(item) {
	if (!item || !Array.isArray(item.item_uoms)) return false
	return item.item_uoms.some((row) => row && row.uom && row.uom !== item.stock_uom)
}

/**
 * The unit to print next to an item, or "" when it is the default "Nos" with nothing else to
 * choose (spec 073e). Only the raw value "Nos" is hidden. Display only: the unit of the sale is
 * not touched.
 *
 * @param {{uom?: string, stock_uom?: string, item_uoms?: Array<{uom?: string}|null>}|null|undefined} item
 * @returns {string}
 */
export function shownUom(item) {
	const unit = item?.uom || item?.stock_uom || "Nos"
	return unit === "Nos" && !hasUomChoice(item) ? "" : unit
}
