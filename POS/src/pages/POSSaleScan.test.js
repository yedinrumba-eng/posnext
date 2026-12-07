import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// Static checks (the vitest environment is node, there is no DOM), spec 073d.
const read = (relative) =>
	readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8").replace(/\r\n/g, "\n")

// Body of `function NAME(`: from its opening brace to the first closing brace at column 0.
function body(source, name) {
	const start = source.search(new RegExp(`function ${name}\\(`))
	if (start === -1) throw new Error(`function ${name} not found`)
	const open = source.indexOf("{", start)
	return source.slice(open + 1, source.indexOf("\n}", open))
}

describe("a scanned item without another unit goes straight to the cart", () => {
	it("handleItemSelected asks for a unit only through hasUomChoice", () => {
		const sale = read("./POSSale.vue")
		expect(sale).toContain('import { hasUomChoice } from "@/utils/uomChoice";')
		const handler = body(sale, "handleItemSelected")
		expect(handler).toContain("if (hasUomChoice(item)) {")
		expect(handler).not.toContain("item_uoms")
		const order = [
			"item.has_variants",
			"hasUomChoice(item)",
			"item.has_batch_no || item.has_serial_no",
			"cartStore.addItem(item, 1, false, shiftStore.currentProfile)",
		].map((text) => handler.indexOf(text))
		expect(order.every((index) => index !== -1)).toBe(true)
		expect(order).toEqual([...order].sort((a, b) => a - b))
	})
})
