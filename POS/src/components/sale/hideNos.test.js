import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Static checks (the vitest environment is node, there is no DOM), spec 073e.
const read = (relative) =>
	readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8").replace(/\r\n/g, "\n")
const count = (source, text) => source.split(text).length - 1

describe("Nos is hidden when there is no other unit", () => {
	it("ItemsSelector prints the unit of the card and the list row through shownUom", () => {
		const selector = read("./ItemsSelector.vue")
		expect(selector).toContain('import { shownUom } from "@/utils/uomChoice"')
		expect(selector).toContain(
			'<span v-if="shownUom(item)" class="text-gray-400">/ {{ shownUom(item) }}</span>',
		)
		expect(selector).toContain(
			'<div class="text-xs sm:text-sm text-gray-500">{{ shownUom(item) }}</div>',
		)
		expect(selector).not.toContain("__('Nos', null, 'UOM')")
	})

	it("InvoiceCart hides the whole unit button, keeping its menu", () => {
		const cart = read("./InvoiceCart.vue")
		expect(cart).toContain('import { shownUom } from "@/utils/uomChoice";')
		expect(count(cart, '<div v-if="shownUom(item)" class="relative group/uom">')).toBe(1)
		expect(count(cart, 'class="relative group/uom"')).toBe(1)
		expect(cart).toContain('@click="toggleUomDropdown(item.item_code, item.uom)"')
		expect(cart).toContain('@click="selectUom(item, uomData.uom)"')
	})

	it("EditItemDialog hides the unit text and the unit selector, and still saves the unit", () => {
		const dialog = read("./EditItemDialog.vue")
		expect(dialog).toContain('import { shownUom } from "@/utils/uomChoice"')
		expect(dialog).toContain('<span v-if="priceUom"> / {{ priceUom }}</span>')
		expect(dialog).toMatch(/<!-- UOM Selector -->\s*<div v-if="shownUom\(localItem\)">/)
		expect(dialog).toContain("uom: localUom.value,")
		expect(dialog).not.toContain("/ {{ localItem.stock_uom")
	})
})
